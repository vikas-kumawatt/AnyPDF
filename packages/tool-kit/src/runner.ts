/**
 * The main-thread runner: checks inputs and options against the manifest, sends the job to the
 * tools worker pool (`@anypdf/jobs`), and names the outputs (R-C10). It never touches file bytes:
 * `File`s go to the worker as they are, outputs come back as `Blob`s.
 *
 * Failures reject with an `EngineError`; the UI passes it to `describeError` (`@anypdf/errors`).
 * Batch mode (P1-22, `batch.ts`) calls `runTool` once per file with the same options, through the
 * job queue's `batch` priority; nothing here assumes a single run at a time.
 *
 * Encrypted inputs (P1-21, PRD R-C8): with a `passwords` provider, a run that fails because a file
 * needs a password asks for it and runs again; the password stays in this call's memory only. When
 * an input was encrypted, the result gets the same password back (through `jobs.encrypt`, qpdf) if
 * the person left "Keep this password on the result" ticked, and a warning says which happened.
 */
import { EngineError, type EncryptOptions } from '@anypdf/engine-api';
import type { JobOptions } from '@anypdf/jobs';
import { acceptsFile, type ToolManifest } from './manifest';
import { defaultPattern, outputName, uniqueNames } from './naming';
import { validateOptions, type OptionsOf, type OptionsSchema } from './options';
import {
  cancelledPasswordError,
  inputOf,
  isPasswordError,
  reasonFor,
  throwIfAborted,
  type PasswordAnswer,
  type PasswordProvider,
} from './passwords';
import type { ToolInput, ToolJobResult, ToolWarning } from './worker';
import type { ZipEntry } from './zip';

/**
 * How the runner reaches the tools worker pool. The app builds it from its scheduler:
 * `{ runTool: (…a) => jobs.run('tools', 'run', …), zip: (…) => jobs.run('tools', 'zip', …) }`.
 */
export interface ToolJobs {
  runTool(
    toolId: string,
    inputs: readonly ToolInput[],
    options: unknown,
    jobOptions: JobOptions,
    /** Write outputs to the worker's working folder under this key (batch mode). */
    spillKey?: string,
  ): Promise<ToolJobResult>;
  zip(entries: readonly ZipEntry[], jobOptions: JobOptions, spillKey?: string): Promise<Blob>;
  /** Removes working files whose keys start with `prefix`. Optional: without it nothing is spilled. */
  discard?(prefix: string): Promise<number>;
  /**
   * Encrypts a result (`StructureOps.encrypt`, qpdf, P1-12): `jobs.run('qpdf', 'encrypt', …)`.
   * Leave it out when no structure engine can be loaded: the runner then doesn't offer to keep a
   * password, and warns that the result has none.
   */
  readonly encrypt?: (
    source: Blob,
    options: Omit<EncryptOptions, 'signal' | 'onProgress'>,
    jobOptions: JobOptions,
  ) => Promise<Uint8Array>;
}

export type InputProblem =
  | { readonly code: 'too-few'; readonly min: number }
  | { readonly code: 'too-many'; readonly max: number }
  | { readonly code: 'wrong-type'; readonly names: readonly string[] };

/** Why these files can't be run yet, or undefined if they can. */
export function checkInputs(
  manifest: ToolManifest,
  files: readonly { name: string; type: string }[],
): InputProblem | undefined {
  const wrong = files.filter((f) => !acceptsFile(manifest.inputs, f)).map((f) => f.name);
  if (wrong.length > 0) return { code: 'wrong-type', names: wrong };
  if (files.length < manifest.inputs.min) return { code: 'too-few', min: manifest.inputs.min };
  const max = manifest.inputs.max;
  if (max !== undefined && files.length > max) return { code: 'too-many', max };
  return undefined;
}

export interface NamedOutput {
  readonly name: string;
  readonly blob: Blob;
  readonly type: string;
  readonly size: number;
  /** Set when the output lives in the worker's working folder (batch mode), not in memory. */
  readonly stored?: string;
}

export interface ToolResult {
  readonly toolId: string;
  readonly outputs: readonly NamedOutput[];
  readonly warnings: readonly ToolWarning[];
  /** Total size of the inputs, for "12.4 MB → 3.1 MB". */
  readonly inputBytes: number;
  readonly durationMs: number;
}

export interface RunToolOptions {
  /** The output name pattern; undefined = the default (`{name}-{suffix}`). */
  readonly pattern?: string | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly onProgress?: JobOptions['onProgress'];
  /**
   * Asks the person for a file's password (P1-21). Without it, a file that needs one fails the run
   * with `password-required`.
   */
  readonly passwords?: PasswordProvider | undefined;
  /** Job priority; batch mode (P1-22) runs at `batch`, so previews and the viewer go first. Default `interactive`. */
  readonly priority?: JobOptions['priority'];
  /** Key prefix for writing outputs to the working folder instead of memory (batch mode). */
  readonly spillKey?: string | undefined;
  /** For tests: the clock used for `{date}` and the duration. */
  readonly now?: () => Date;
}

export async function runTool<S extends OptionsSchema>(
  jobs: ToolJobs,
  manifest: ToolManifest<S>,
  files: readonly File[],
  options: OptionsOf<S>,
  runOptions: RunToolOptions = {},
): Promise<ToolResult> {
  const problem = checkInputs(manifest, files);
  if (problem !== undefined) {
    throw new EngineError('invalid-argument', `Inputs not accepted: ${problem.code}`, {
      details: { problem: problem.code },
    });
  }
  const checked = validateOptions(manifest.options, options);
  if (!checked.ok) {
    throw new EngineError('invalid-argument', `Invalid options: ${checked.fields.join(', ')}`, {
      details: { fields: checked.fields.join(',') },
    });
  }
  const now = runOptions.now ?? (() => new Date());
  const started = now();
  const signal = runOptions.signal;
  const jobOptions: JobOptions = {
    priority: runOptions.priority ?? 'interactive',
    ...(signal === undefined ? {} : { signal }),
    ...(runOptions.onProgress === undefined ? {} : { onProgress: runOptions.onProgress }),
  };
  // Passwords the person entered in this run, by input index. Never leaves this call except to the
  // engine calls that need them (the tools worker and the encrypt job).
  const answers = new Map<number, PasswordAnswer>();
  const asked = new Map<number, number>();
  const inputs = (): ToolInput[] =>
    files.map((file, i) => {
      const password = answers.get(i)?.password;
      return {
        name: file.name,
        type: file.type,
        file,
        ...(password === undefined ? {} : { password }),
      };
    });
  let result: ToolJobResult;
  for (;;) {
    try {
      const spillKey = runOptions.spillKey;
      result =
        spillKey === undefined
          ? await jobs.runTool(manifest.id, inputs(), checked.value, jobOptions)
          : await jobs.runTool(manifest.id, inputs(), checked.value, jobOptions, spillKey);
      break;
    } catch (error) {
      const index = inputOf(error);
      const file = index === undefined ? undefined : files[index];
      const provider = runOptions.passwords;
      if (!isPasswordError(error) || index === undefined || file === undefined || !provider) {
        throw error;
      }
      throwIfAborted(signal);
      const attempt = asked.get(index) ?? 0;
      const answer = await provider({
        fileName: file.name,
        reason: reasonFor(error, answers.has(index)),
        attempt,
        canKeepOnResult: jobs.encrypt !== undefined,
        ...(signal === undefined ? {} : { signal }),
      });
      throwIfAborted(signal);
      if (answer === undefined) throw cancelledPasswordError(error);
      asked.set(index, attempt + 1);
      answers.set(index, answer);
    }
  }
  const protectedOutputs = await keepPasswords(jobs, manifest, result, answers, jobOptions);

  const numbered = manifest.outputs.cardinality === 'many';
  const pattern = runOptions.pattern ?? defaultPattern(numbered);
  const names = uniqueNames(
    result.outputs.map((output, i) =>
      outputName(pattern, {
        inputName:
          files[output.input ?? (manifest.outputs.cardinality === 'per-input' ? i : 0)]?.name ?? '',
        suffix: manifest.outputs.suffix,
        n: i + 1,
        type: output.type,
        extension: output.extension,
        date: started,
      }),
    ),
  );
  const outputs = protectedOutputs.outputs.map((output, i) => ({
    name: names[i] ?? '',
    blob: output.blob,
    type: output.type,
    size: output.blob.size,
    ...(output.stored === undefined ? {} : { stored: output.stored }),
  }));
  return {
    toolId: manifest.id,
    outputs,
    warnings: [...result.warnings, ...protectedOutputs.warnings],
    inputBytes: files.reduce((sum, f) => sum + f.size, 0),
    durationMs: now().getTime() - started.getTime(),
  };
}

/** The password to put back on a result made from input `index`, if the person asked for it. */
function passwordToKeep(
  jobs: ToolJobs,
  answers: ReadonlyMap<number, PasswordAnswer>,
  index: number,
): string | undefined {
  const answer = answers.get(index);
  return jobs.encrypt !== undefined && answer?.keepOnResult === true ? answer.password : undefined;
}

/**
 * Re-encrypts the outputs made from encrypted inputs (P1-11 writes them decrypted) and says what
 * happened to each encrypted input's password:
 * - `encryption-kept`: the result opens with the same password (the person left the box ticked).
 * - `encryption-other-password`: several encrypted files went into one result, and it opens with
 *   another file's password (the first one kept), not this one's.
 * - `encryption-removed`: the result has no password (the person unticked the box, no structure
 *   engine is available, or the file opened without a password: owner-password-only files).
 * A failed encrypt fails the run: the person asked for a password, so an unprotected file is not
 * handed over in its place.
 */
async function keepPasswords(
  jobs: ToolJobs,
  manifest: ToolManifest,
  result: ToolJobResult,
  answers: ReadonlyMap<number, PasswordAnswer>,
  jobOptions: JobOptions,
): Promise<{ outputs: ToolJobResult['outputs']; warnings: ToolWarning[] }> {
  const encrypted = result.encrypted;
  if (encrypted.length === 0) return { outputs: result.outputs, warnings: [] };
  const perInput = manifest.outputs.cardinality === 'per-input';
  const warnings: ToolWarning[] = [];
  // One result from several files: the first encrypted file whose password is kept gives it.
  const shared = encrypted.find((i) => passwordToKeep(jobs, answers, i) !== undefined);
  const sharedPassword = shared === undefined ? undefined : passwordToKeep(jobs, answers, shared);
  for (const input of encrypted) {
    const own = passwordToKeep(jobs, answers, input);
    if (perInput)
      warnings.push({ code: own === undefined ? 'encryption-removed' : 'encryption-kept', input });
    else if (sharedPassword === undefined) warnings.push({ code: 'encryption-removed', input });
    else if (own === sharedPassword) warnings.push({ code: 'encryption-kept', input });
    else warnings.push({ code: 'encryption-other-password', input });
  }
  const encrypt = jobs.encrypt;
  if (encrypt === undefined) return { outputs: result.outputs, warnings };
  const outputs = [];
  for (const [i, output] of result.outputs.entries()) {
    const password = perInput ? passwordToKeep(jobs, answers, output.input ?? i) : sharedPassword;
    if (password === undefined || output.type !== 'application/pdf') {
      outputs.push(output);
      continue;
    }
    const bytes = await encrypt(
      output.blob,
      // The password the person typed opens the result, with every permission: AnyPDF knows only
      // that one password, not the original owner password or permissions.
      { algorithm: 'aes-256', userPassword: password, ownerPassword: password },
      jobOptions,
    );
    // The encrypted copy is in memory, so it has no working-folder key (`stored`) any more.
    outputs.push({
      blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: output.type }),
      type: output.type,
      ...(output.input === undefined ? {} : { input: output.input }),
      ...(output.extension === undefined ? {} : { extension: output.extension }),
    });
  }
  return { outputs, warnings };
}

/** A ZIP of the outputs, built in the worker; its name follows the first output (`report-merged.zip`). */
export async function zipOutputs(
  jobs: ToolJobs,
  outputs: readonly NamedOutput[],
  signal?: AbortSignal,
  /** Stream the ZIP into the worker's working folder under this key (batch mode). */
  spillKey?: string,
): Promise<{ name: string; blob: Blob }> {
  const entries = outputs.map((o) =>
    o.stored === undefined
      ? { name: o.name, blob: o.blob }
      : { name: o.name, blob: o.blob, stored: o.stored },
  );
  const jobOptions: JobOptions =
    signal === undefined ? { priority: 'interactive' } : { priority: 'interactive', signal };
  const blob =
    spillKey === undefined
      ? await jobs.zip(entries, jobOptions)
      : await jobs.zip(entries, jobOptions, spillKey);
  const first = outputs[0]?.name ?? 'files';
  const dot = first.lastIndexOf('.');
  return { name: `${dot > 0 ? first.slice(0, dot) : first}.zip`, blob };
}
