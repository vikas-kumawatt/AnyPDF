/**
 * The qpdf engine adapter (P1-12): the `structure` role (check, encrypt/decrypt, linearise, repair)
 * and a structural `loader` (page count, crop box sizes, rotation, encryption; no rendering).
 *
 * Every operation writes the input into a fresh module instance, runs one qpdf command and reads
 * the output back (runtime.ts). Passwords travel only as `--password=` / `--user-password=` /
 * `--owner-password=` arguments of that call: they are never logged, never put into an error
 * message or issue (errors.ts `redact`), and never kept after the call returns.
 *
 * Cancellation: a qpdf call is synchronous WASM, so the signal is checked before and after it; a
 * hard stop mid-call is the job system's (P1-08), by terminating the worker.
 */
import {
  EngineError,
  sourceBytes,
  raceAbort,
  throwIfAborted,
  toEngineError,
  type CheckReport,
  type EncryptOptions,
  type EncryptionAlgorithm,
  type EngineAdapter,
  type Loader,
  type OpenOptions,
  type OperationOptions,
  type PageInfo,
  type PdfHandle,
  type PdfSource,
  type Permissions,
  type RepairResult,
  type StructureOps,
  type StructureOptions,
} from '@anypdf/engine-api';
import { ENGINE_ID, INPUT_PATH, OUTPUT_PATH, failureOf, issuesOf } from './errors';
import { parseQpdfJson } from './json';
import { QpdfCrash, runQpdf, type QpdfResult, type QpdfRuntime } from './runtime';
import { addMissingTrailerSize } from './trailer';

/** The qpdf release the adapter is written and tested against (wasm/manifest.json `engines.qpdf`). */
export const QPDF_VERSION = '12.4.3';

/** What the shipped module contains (wasm/manifest.json `engines.qpdf.licence.spdx`). */
const QPDF_LICENCE = 'Apache-2.0 AND Zlib AND IJG AND BSD-3-Clause';

/**
 * Algorithms qpdf writes without `--allow-weak-crypto`. RC4 is refused on purpose (qpdf calls it
 * weak crypto, and AnyPDF never creates weakly encrypted files); it can still be decrypted.
 */
const ALGORITHMS: readonly EncryptionAlgorithm[] = ['aes-256', 'aes-128'];

export interface QpdfEngineOptions {
  /**
   * Provides the qpdf module: the default export of `qpdf.mjs` and the compiled `qpdf.wasm`.
   * Called once, by {@link createQpdfEngine}. The app gets both from the engine pack (P1-07); tests
   * read them from `wasm/dist/qpdf/`. The adapter itself never fetches anything.
   */
  readonly load: () => Promise<QpdfRuntime>;
}

interface HandleState {
  readonly pages: readonly PageInfo[];
}

interface Run {
  readonly input: Uint8Array;
  readonly args: readonly string[];
  /** Passwords in `args`, redacted from anything the adapter reports. */
  readonly secrets: readonly string[];
  readonly passwordGiven: boolean;
  readonly operation: string;
  readonly signal: AbortSignal | undefined;
  readonly readOutput?: boolean;
}

export async function createQpdfEngine(options: QpdfEngineOptions): Promise<EngineAdapter> {
  let runtime: QpdfRuntime | undefined;
  try {
    runtime = await options.load();
  } catch (error) {
    throw new EngineError('engine-unavailable', 'The qpdf module could not be loaded.', {
      engineId: ENGINE_ID,
      cause: error,
    });
  }

  const handles = new Map<string, HandleState>();
  let nextHandle = 1;

  function live(): QpdfRuntime {
    if (runtime === undefined) {
      throw new EngineError('engine-unavailable', 'The qpdf engine has been disposed.', {
        engineId: ENGINE_ID,
      });
    }
    return runtime;
  }

  /** Runs qpdf and returns its result whatever the exit code; maps traps to `engine-crashed`. */
  async function runRaw(r: Run): Promise<QpdfResult> {
    throwIfAborted(r.signal, ENGINE_ID);
    let result: QpdfResult;
    try {
      result = await runQpdf(live(), {
        args: r.args,
        files: { [INPUT_PATH]: r.input },
        ...(r.readOutput === true ? { read: [OUTPUT_PATH] } : {}),
      });
    } catch (error) {
      if (error instanceof QpdfCrash) {
        throw new EngineError('engine-crashed', `qpdf ${r.operation} trapped.`, {
          engineId: ENGINE_ID,
          details: { operation: r.operation },
        });
      }
      throw error;
    }
    throwIfAborted(r.signal, ENGINE_ID);
    return result;
  }

  function failure(result: QpdfResult, r: Run): EngineError {
    return failureOf(result, {
      input: r.input,
      passwordGiven: r.passwordGiven,
      secrets: r.secrets,
      operation: r.operation,
    });
  }

  /** Runs qpdf; returns the result for exit codes 0 and 3, throws the mapped error for 2. */
  async function run(r: Run): Promise<QpdfResult> {
    const result = await runRaw(r);
    if (result.exitCode === 0 || result.exitCode === 3) return result;
    throw failure(result, r);
  }

  function output(result: QpdfResult, operation: string): Uint8Array {
    const bytes = result.outputs.get(OUTPUT_PATH);
    if (bytes === undefined) {
      throw new EngineError('internal', `qpdf ${operation} exited without writing a file.`, {
        engineId: ENGINE_ID,
        details: { operation, exitCode: result.exitCode },
      });
    }
    return bytes;
  }

  /** Reads the source, honouring the signal while a Blob is read. */
  async function input(source: PdfSource, signal: AbortSignal | undefined): Promise<Uint8Array> {
    throwIfAborted(signal, ENGINE_ID);
    const bytes = await raceAbort(sourceBytes(source), signal, ENGINE_ID);
    if (bytes.byteLength === 0) {
      throw new EngineError('not-a-pdf', 'The input is empty.', { engineId: ENGINE_ID });
    }
    return bytes;
  }

  /** Every public method: async, and only ever rejects with an EngineError. */
  function guarded<A extends unknown[], T>(
    body: (...args: A) => Promise<T>,
  ): (...args: A) => Promise<T> {
    return async (...args: A) => {
      try {
        return await body(...args);
      } catch (error) {
        throw toEngineError(error, ENGINE_ID);
      }
    };
  }

  // ------------------------------------------------------------ loader

  const loader: Loader = {
    capabilities: { repairsOnOpen: true },

    open: guarded(async (source: PdfSource, opts: OpenOptions = {}): Promise<PdfHandle> => {
      const password = checkedPassword(opts.password);
      const bytes = await input(source, opts.signal);
      const result = await run({
        input: bytes,
        args: [
          '--json=2',
          '--json-key=pages',
          '--json-key=encrypt',
          '--json-key=qpdf',
          ...passwordArgs(password),
          INPUT_PATH,
        ],
        ...secretsOf(password),
        operation: 'open',
        signal: opts.signal,
      });
      const summary = parseSummary(result);
      const id = `${ENGINE_ID}-${String(nextHandle++)}`;
      handles.set(id, { pages: summary.pages ?? [] });
      return {
        id,
        engineId: ENGINE_ID,
        pageCount: summary.pageCount,
        encrypted: summary.encrypted,
      };
    }),

    pageInfos: guarded(
      (handle: PdfHandle, opts: OperationOptions = {}): Promise<readonly PageInfo[]> => {
        throwIfAborted(opts.signal, ENGINE_ID);
        return Promise.resolve(stateOf(handle).pages);
      },
    ),

    close: guarded((handle: PdfHandle): Promise<void> => {
      if (handle.engineId === ENGINE_ID) handles.delete(handle.id);
      return Promise.resolve();
    }),
  };

  function stateOf(handle: PdfHandle): HandleState {
    const state = handle.engineId === ENGINE_ID ? handles.get(handle.id) : undefined;
    if (state === undefined) {
      throw new EngineError(
        'invalid-handle',
        'The handle is closed or belongs to another engine.',
        {
          engineId: ENGINE_ID,
        },
      );
    }
    return state;
  }

  // ------------------------------------------------------------ structure

  const structure: StructureOps = {
    capabilities: { encryptionAlgorithms: ALGORITHMS, linearize: true, repair: true },

    check: guarded(async (source: PdfSource, opts: StructureOptions = {}): Promise<CheckReport> => {
      const password = checkedPassword(opts.password);
      const bytes = await input(source, opts.signal);
      const r: Run = {
        input: bytes,
        args: ['--check', ...passwordArgs(password), INPUT_PATH],
        ...secretsOf(password),
        operation: 'check',
        signal: opts.signal,
      };
      const result = await runRaw(r);
      const issues = issuesOf(result, r.secrets);
      if (result.exitCode === 0 || result.exitCode === 3) {
        return { ok: !issues.some((i) => i.severity === 'error'), issues };
      }
      // A damaged file is a finding, not a failure. Not a PDF, passwords and the rest still reject.
      const error = failure(result, r);
      if (error.code !== 'damaged-file') throw error;
      return { ok: false, issues: withError(issues, error.message) };
    }),

    encrypt: guarded(async (source: PdfSource, opts: EncryptOptions): Promise<Uint8Array> => {
      throwIfAborted(opts.signal, ENGINE_ID);
      if (!ALGORITHMS.includes(opts.algorithm)) {
        throw new EngineError(
          'unsupported-feature',
          `qpdf does not write ${opts.algorithm} encryption.`,
          { engineId: ENGINE_ID, details: { algorithm: opts.algorithm } },
        );
      }
      const password = checkedPassword(opts.password);
      const userPassword = checkedPassword(opts.userPassword) ?? '';
      const ownerPassword = checkedPassword(opts.ownerPassword) ?? '';
      if (ownerPassword === '') {
        // qpdf refuses this for AES-256 without --allow-insecure: anyone could remove the protection.
        throw new EngineError('invalid-argument', 'An owner password is required.', {
          engineId: ENGINE_ID,
        });
      }
      const bytes = await input(source, opts.signal);
      const result = await run({
        input: bytes,
        args: [
          ...passwordArgs(password),
          '--encrypt',
          `--user-password=${userPassword}`,
          `--owner-password=${ownerPassword}`,
          opts.algorithm === 'aes-256' ? '--bits=256' : '--bits=128',
          ...(opts.algorithm === 'aes-128' ? ['--use-aes=y'] : []),
          ...permissionArgs(opts.permissions),
          '--',
          INPUT_PATH,
          OUTPUT_PATH,
        ],
        secrets: [password ?? '', userPassword, ownerPassword],
        passwordGiven: password !== undefined,
        operation: 'encrypt',
        signal: opts.signal,
        readOutput: true,
      });
      return output(result, 'encrypt');
    }),

    decrypt: guarded(
      async (
        source: PdfSource,
        password: string,
        opts: OperationOptions = {},
      ): Promise<Uint8Array> => {
        const checked = checkedPassword(password);
        const bytes = await input(source, opts.signal);
        const result = await run({
          input: bytes,
          args: ['--decrypt', ...passwordArgs(checked), INPUT_PATH, OUTPUT_PATH],
          ...secretsOf(checked),
          operation: 'decrypt',
          signal: opts.signal,
          readOutput: true,
        });
        return output(result, 'decrypt');
      },
    ),

    linearize: guarded(
      async (source: PdfSource, opts: StructureOptions = {}): Promise<Uint8Array> => {
        const password = checkedPassword(opts.password);
        const bytes = await input(source, opts.signal);
        const result = await run({
          input: bytes,
          args: ['--linearize', ...passwordArgs(password), INPUT_PATH, OUTPUT_PATH],
          ...secretsOf(password),
          operation: 'linearize',
          signal: opts.signal,
          readOutput: true,
        });
        return output(result, 'linearize');
      },
    ),

    repair: guarded(
      async (source: PdfSource, opts: StructureOptions = {}): Promise<RepairResult> => {
        const password = checkedPassword(opts.password);
        const bytes = await input(source, opts.signal);
        const secrets = secretsOf(password);
        // Reading and rewriting is qpdf's repair: it rebuilds the cross-reference table and writes
        // a consistent file, keeping any encryption. Exit code 3 means it had to fix something.
        const result = await run({
          input: bytes,
          args: [...passwordArgs(password), INPUT_PATH, OUTPUT_PATH],
          ...secrets,
          operation: 'repair',
          signal: opts.signal,
          readOutput: true,
        });
        const issues = issuesOf(result, secrets.secrets);
        let repaired = output(result, 'repair');
        if (issues.some((i) => /unable to find trailer dictionary/.test(i.message))) {
          const fixed = addMissingTrailerSize(repaired);
          if (fixed !== undefined) {
            repaired = fixed;
            issues.push({
              severity: 'warning',
              message: 'Added the missing /Size to the rebuilt trailer.',
            });
          }
        }
        return { bytes: repaired, changed: result.exitCode === 3 || issues.length > 0, issues };
      },
    ),
  };

  return {
    info: { id: ENGINE_ID, version: `qpdf ${QPDF_VERSION} (WASM)`, licence: QPDF_LICENCE },
    roles: { loader, structure },
    dispose: () => {
      runtime = undefined;
      handles.clear();
      return Promise.resolve();
    },
  };
}

function parseSummary(result: QpdfResult): ReturnType<typeof parseQpdfJson> {
  try {
    return parseQpdfJson(result.stdout);
  } catch (error) {
    // Never include the JSON itself: with an owner password it can hold the recovered user password.
    throw new EngineError('internal', 'qpdf printed JSON the adapter could not read.', {
      engineId: ENGINE_ID,
      cause: error instanceof Error ? new Error(error.message) : undefined,
    });
  }
}

function withError(
  issues: ReturnType<typeof issuesOf>,
  message: string,
): ReturnType<typeof issuesOf> {
  return issues.some((i) => i.severity === 'error')
    ? issues
    : [...issues, { severity: 'error', message }];
}

/** Rejects passwords qpdf cannot receive intact (a NUL ends a C string). */
function checkedPassword(password: string | undefined): string | undefined {
  if (password?.includes('\u0000') === true) {
    throw new EngineError('invalid-argument', 'A password cannot contain a NUL character.', {
      engineId: ENGINE_ID,
    });
  }
  return password;
}

function passwordArgs(password: string | undefined): string[] {
  return password === undefined || password === '' ? [] : [`--password=${password}`];
}

function secretsOf(password: string | undefined): {
  secrets: readonly string[];
  passwordGiven: boolean;
} {
  const given = password !== undefined && password !== '';
  return { secrets: given ? [password] : [], passwordGiven: given };
}

/** qpdf's restriction flags (qpdf manual, "Encryption"). Omitted permissions stay allowed. */
function permissionArgs(permissions: Permissions | undefined): string[] {
  if (permissions === undefined) return [];
  const args: string[] = [];
  if (permissions.print === false) args.push('--print=none');
  if (permissions.modify === false) args.push('--modify-other=n');
  if (permissions.copy === false) args.push('--extract=n');
  if (permissions.annotate === false) args.push('--annotate=n');
  if (permissions.fillForms === false) args.push('--form=n');
  if (permissions.assemble === false) args.push('--assemble=n');
  return args;
}
