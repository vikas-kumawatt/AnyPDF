/**
 * The error classifier (architecture §6.2, PRD R-C11). Every failed job rejects with an
 * {@link EngineError}; `classifyError` says what kind of failure it is, what the user can do about
 * it and what the job system itself must do (restart the worker). The error panel (P1-20) maps
 * `kind` and `fix` to translated copy; nothing here is shown to users.
 */
import { EngineError, toEngineError, type EngineErrorCode } from '@anypdf/engine-api';

export type FailureKind =
  /** The user (or the app) cancelled the job. Not an error to show. */
  | 'cancelled'
  /** The file needs a password, or the one given was wrong. */
  | 'password'
  /** The file is not a PDF, is too damaged, or uses something the engine can't handle. */
  | 'input'
  /** The request is too big for one job (pixel cap, memory). */
  | 'resources'
  /** An engine is missing (pack not installed, offline, failed to load). */
  | 'environment'
  /** The engine crashed; its worker has been replaced. */
  | 'crash'
  /** A bug in AnyPDF. */
  | 'bug';

export type SuggestedFix =
  | 'none'
  | 'enter-password'
  | 'retry-password'
  /** Offer StructureOps.repair (qpdf) and reopen (still-open.md, P1-10). */
  | 'try-repair'
  | 'choose-another-file'
  /** Lower the scale or DPI, or split the work into smaller jobs. */
  | 'reduce-size'
  /** Close other tabs or files and retry. */
  | 'free-memory'
  | 'install-pack'
  | 'retry'
  | 'report';

export interface JobFailure {
  readonly error: EngineError;
  readonly code: EngineErrorCode;
  readonly kind: FailureKind;
  readonly fix: SuggestedFix;
  /** Running the same job again may succeed. */
  readonly retryable: boolean;
  /** The worker that ran the job must not be reused (the scheduler replaces it). */
  readonly restartWorker: boolean;
}

interface Rule {
  readonly kind: FailureKind;
  readonly fix: SuggestedFix;
  readonly retryable: boolean;
  readonly restartWorker: boolean;
}

const RULES: Readonly<Record<EngineErrorCode, Rule>> = {
  'not-a-pdf': {
    kind: 'input',
    fix: 'choose-another-file',
    retryable: false,
    restartWorker: false,
  },
  'damaged-file': { kind: 'input', fix: 'try-repair', retryable: false, restartWorker: false },
  'password-required': {
    kind: 'password',
    fix: 'enter-password',
    retryable: false,
    restartWorker: false,
  },
  'wrong-password': {
    kind: 'password',
    fix: 'retry-password',
    retryable: false,
    restartWorker: false,
  },
  'unsupported-feature': {
    kind: 'input',
    fix: 'choose-another-file',
    retryable: false,
    restartWorker: false,
  },
  // The heap may be fragmented or near its limit: a fresh worker gets a fresh heap.
  'out-of-memory': { kind: 'resources', fix: 'free-memory', retryable: true, restartWorker: true },
  'limit-exceeded': {
    kind: 'resources',
    fix: 'reduce-size',
    retryable: false,
    restartWorker: false,
  },
  aborted: { kind: 'cancelled', fix: 'none', retryable: false, restartWorker: false },
  'invalid-argument': { kind: 'bug', fix: 'report', retryable: false, restartWorker: false },
  'invalid-handle': { kind: 'bug', fix: 'report', retryable: false, restartWorker: false },
  'engine-unavailable': {
    kind: 'environment',
    fix: 'install-pack',
    retryable: true,
    restartWorker: false,
  },
  // After a WASM trap every later call on that instance fails (engine-pdfium README).
  'engine-crashed': { kind: 'crash', fix: 'retry', retryable: true, restartWorker: true },
  internal: { kind: 'bug', fix: 'report', retryable: false, restartWorker: false },
};

/** Classifies anything a job rejected with. Unknown errors become `internal` (a bug). */
export function classifyError(error: unknown): JobFailure {
  const engineError = toEngineError(error);
  const rule = RULES[engineError.code];
  return { error: engineError, code: engineError.code, ...rule };
}

/** True if the error means the job was cancelled (so the UI should say nothing). */
export function isCancellation(error: unknown): boolean {
  return error instanceof EngineError && error.code === 'aborted';
}

/** The `aborted` error a cancelled job rejects with. */
export function abortedError(reason?: unknown): EngineError {
  return new EngineError(
    'aborted',
    'The job was cancelled.',
    reason === undefined ? {} : { cause: reason },
  );
}
