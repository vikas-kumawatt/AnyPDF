/**
 * The diagnostics log (P1-23): error codes and finished-job timings, nothing else.
 *
 * - Only codes from fixed lists are kept. An error's message, details and cause are never read,
 *   because they can carry a file name. An unknown code is stored as `unknown-code`.
 * - A job is kept as pool, operation, outcome code and two durations (`JobRecord` has no
 *   arguments). Pool and operation names are checked against the id shapes in `sanitize.ts`.
 * - Times are kept to the minute.
 * - It lives in `sessionStorage`: it survives moving between pages of the site (each page is a
 *   separate document) and is gone when the tab closes. Nothing is ever sent anywhere.
 */
import { ENGINE_ERROR_CODES, EngineError, type EngineErrorCode } from '@anypdf/engine-api';
import type { JobRecord } from '@anypdf/jobs';
import type { PackErrorCode, StorageErrorCode } from '@anypdf/storage';
import { oneOf, safeCount, safeId, safeOp } from './sanitize.ts';

/** Where an error came from. */
export const ERROR_SOURCES = ['engine', 'storage', 'pack', 'app'] as const;
export type ErrorSource = (typeof ERROR_SOURCES)[number];

// Records keyed by every code, so adding a code to either package fails the type check here.
const STORAGE_CODES: Readonly<Record<StorageErrorCode, true>> = {
  unsupported: true,
  'not-found': true,
  'quota-exceeded': true,
  busy: true,
  unknown: true,
};
const PACK_CODES: Readonly<Record<PackErrorCode, true>> = {
  'invalid-manifest': true,
  network: true,
  'cross-origin': true,
  integrity: true,
  aborted: true,
  'quota-exceeded': true,
  'not-installed': true,
  unsupported: true,
};
/** Errors that are not one of ours: an uncaught exception, a rejected promise. */
const APP_CODES = ['uncaught', 'unhandled-rejection'] as const;

export const KNOWN_CODES: Readonly<Record<ErrorSource, readonly string[]>> = {
  engine: ENGINE_ERROR_CODES,
  storage: Object.keys(STORAGE_CODES),
  pack: Object.keys(PACK_CODES),
  app: APP_CODES,
};

export const UNKNOWN_CODE = 'unknown-code';

export interface LoggedError {
  readonly source: ErrorSource;
  readonly code: string;
  /** Epoch ms, rounded down to the minute. */
  readonly at: number;
}

export interface LoggedJob {
  readonly pool: string;
  readonly op: string;
  /** `ok`, or an engine error code. */
  readonly outcome: string;
  readonly waitMs: number;
  readonly runMs: number;
  readonly at: number;
}

export interface DiagnosticsLogSnapshot {
  readonly errors: readonly LoggedError[];
  readonly jobs: readonly LoggedJob[];
}

/** The part of `Storage` the log uses. */
export type LogStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const LOG_STORAGE_KEY = 'anypdf.diagnostics';
const MAX_ERRORS = 200;
const MAX_JOBS = 100;
const MINUTE = 60_000;

function toMinute(ms: number): number {
  return Math.floor(ms / MINUTE) * MINUTE;
}

function cleanCode(source: ErrorSource, code: unknown): string {
  const known = oneOf(code, KNOWN_CODES[source]);
  return known === 'redacted' ? UNKNOWN_CODE : known;
}

function cleanOutcome(outcome: unknown): string {
  if (outcome === 'ok') return 'ok';
  return cleanCode('engine', outcome);
}

function cleanError(value: unknown): LoggedError | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const source = oneOf(v['source'], ERROR_SOURCES);
  const at = safeCount(v['at']);
  if (source === 'redacted' || at === null) return undefined;
  return { source, code: cleanCode(source, v['code']), at: toMinute(at) };
}

function cleanJob(value: unknown, at: number): LoggedJob | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as Record<string, unknown>;
  return {
    pool: safeId(v['pool']),
    op: safeOp(v['op']),
    outcome: cleanOutcome(v['outcome']),
    waitMs: Math.round(safeCount(v['waitMs']) ?? 0),
    runMs: Math.round(safeCount(v['runMs']) ?? 0),
    at: toMinute(safeCount(v['at']) ?? at),
  };
}

/** The source and code of anything thrown, without reading its message. */
export function errorCodeOf(error: unknown): { source: ErrorSource; code: string } {
  if (error instanceof EngineError) return { source: 'engine', code: error.code };
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    if (error.name === 'StorageError')
      return { source: 'storage', code: cleanCode('storage', code) };
    if (error.name === 'PackError') return { source: 'pack', code: cleanCode('pack', code) };
  }
  return { source: 'app', code: 'uncaught' };
}

export class DiagnosticsLog {
  readonly #storage: LogStorage | undefined;
  readonly #now: () => number;
  #errors: LoggedError[] = [];
  #jobs: LoggedJob[] = [];

  /** Without `storage` (or when it throws, as in some private modes) the log is in memory only. */
  constructor(options: { storage?: LogStorage | undefined; now?: () => number } = {}) {
    this.#storage = options.storage;
    this.#now = options.now ?? Date.now;
    this.#load();
  }

  /** Records an error code. `code` is checked against the source's list. */
  recordError(
    source: ErrorSource,
    code: EngineErrorCode | StorageErrorCode | PackErrorCode | (string & {}),
  ): void {
    this.#load();
    this.#errors.push({ source, code: cleanCode(source, code), at: toMinute(this.#now()) });
    if (this.#errors.length > MAX_ERRORS) this.#errors.splice(0, this.#errors.length - MAX_ERRORS);
    this.#save();
  }

  /** Records the code of anything thrown (an EngineError, StorageError or PackError). */
  recordFailure(error: unknown): void {
    const { source, code } = errorCodeOf(error);
    this.recordError(source, code);
  }

  /** Records a finished job (pass it as the scheduler's `onJobSettled`). */
  recordJob(record: JobRecord): void {
    const job = cleanJob(record, this.#now());
    if (!job) return;
    this.#load();
    this.#jobs.push(job);
    if (this.#jobs.length > MAX_JOBS) this.#jobs.splice(0, this.#jobs.length - MAX_JOBS);
    if (job.outcome !== 'ok' && job.outcome !== 'aborted') {
      this.#errors.push({ source: 'engine', code: job.outcome, at: job.at });
      if (this.#errors.length > MAX_ERRORS)
        this.#errors.splice(0, this.#errors.length - MAX_ERRORS);
    }
    this.#save();
  }

  snapshot(): DiagnosticsLogSnapshot {
    this.#load();
    return { errors: [...this.#errors], jobs: [...this.#jobs] };
  }

  clear(): void {
    this.#errors = [];
    this.#jobs = [];
    try {
      this.#storage?.removeItem(LOG_STORAGE_KEY);
    } catch {
      // Storage unavailable: the in-memory log is already empty.
    }
  }

  /** Re-reads storage, so another page's records (in this tab) are included. */
  #load(): void {
    let raw: string | null;
    try {
      raw = this.#storage?.getItem(LOG_STORAGE_KEY) ?? null;
    } catch {
      return;
    }
    if (raw === null) {
      // Cleared, or never written (another page of this tab may have cleared it).
      if (this.#storage !== undefined) {
        this.#errors = [];
        this.#jobs = [];
      }
      return;
    }
    try {
      const data = JSON.parse(raw) as { errors?: unknown; jobs?: unknown };
      const now = this.#now();
      this.#errors = (Array.isArray(data.errors) ? data.errors : [])
        .map(cleanError)
        .filter((e): e is LoggedError => e !== undefined)
        .slice(-MAX_ERRORS);
      this.#jobs = (Array.isArray(data.jobs) ? data.jobs : [])
        .map((j) => cleanJob(j, now))
        .filter((j): j is LoggedJob => j !== undefined)
        .slice(-MAX_JOBS);
    } catch {
      // Not ours or damaged: start again.
      this.#errors = [];
      this.#jobs = [];
    }
  }

  #save(): void {
    try {
      this.#storage?.setItem(
        LOG_STORAGE_KEY,
        JSON.stringify({ errors: this.#errors, jobs: this.#jobs }),
      );
    } catch {
      // Quota or a disabled storage: keep the in-memory copy.
    }
  }
}
