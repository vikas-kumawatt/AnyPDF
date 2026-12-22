/**
 * The main-thread runner: checks inputs and options against the manifest, sends the job to the
 * tools worker pool (`@anypdf/jobs`), and names the outputs (R-C10). It never touches file bytes:
 * `File`s go to the worker as they are, outputs come back as `Blob`s.
 *
 * Failures reject with an `EngineError`; the UI passes it to `classifyError` (`@anypdf/jobs`).
 * Batch mode (P1-22, `batch.ts`) calls `runTool` once per file with the same options, through the
 * job queue's `batch` priority; nothing here assumes a single run at a time.
 */
import { EngineError } from '@anypdf/engine-api';
import type { JobOptions, JobPriority } from '@anypdf/jobs';
import { acceptsFile, type ToolManifest } from './manifest';
import { defaultPattern, outputName, uniqueNames } from './naming';
import { validateOptions, type OptionsOf, type OptionsSchema } from './options';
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
  /** Default `interactive`; batch mode runs at `batch`, so previews and the viewer go first. */
  readonly priority?: JobPriority;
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
  const inputs: ToolInput[] = files.map((file) => ({ name: file.name, type: file.type, file }));
  const jobOptions: JobOptions = {
    priority: runOptions.priority ?? 'interactive',
    ...(runOptions.signal === undefined ? {} : { signal: runOptions.signal }),
    ...(runOptions.onProgress === undefined ? {} : { onProgress: runOptions.onProgress }),
  };
  const result =
    runOptions.spillKey === undefined
      ? await jobs.runTool(manifest.id, inputs, checked.value, jobOptions)
      : await jobs.runTool(manifest.id, inputs, checked.value, jobOptions, runOptions.spillKey);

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
  const outputs = result.outputs.map((output, i) => ({
    name: names[i] ?? '',
    blob: output.blob,
    type: output.type,
    size: output.blob.size,
    ...(output.stored === undefined ? {} : { stored: output.stored }),
  }));
  return {
    toolId: manifest.id,
    outputs,
    warnings: result.warnings,
    inputBytes: files.reduce((sum, f) => sum + f.size, 0),
    durationMs: now().getTime() - started.getTime(),
  };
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
