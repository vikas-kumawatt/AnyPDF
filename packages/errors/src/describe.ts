import { isEngineErrorCode } from '@anypdf/engine-api';
import type { MessageKey } from '@anypdf/i18n';
import {
  PACK_ERROR_CODES,
  RULES,
  STORAGE_ERROR_CODES,
  copyKeys,
  type ErrorAction,
  type ErrorClass,
  type PackErrorCode,
  type StorageErrorCode,
} from './classes';

/**
 * What an error means for the person, as message keys (translate them with `t`). Built by
 * {@link describeError}; `ErrorPanel` in `@anypdf/ui` renders it.
 */
export interface ErrorDescription {
  readonly errorClass: ErrorClass;
  /** What happened, one short sentence. `ErrorPanel` adds the "Error:" prefix. */
  readonly title: MessageKey;
  /** Why it happened. */
  readonly why: MessageKey;
  /** What the person can do now. */
  readonly fix: MessageKey;
  /** Actions to offer, main suggested fix first (see `ERROR_ACTIONS`). */
  readonly actions: readonly ErrorAction[];
  /** A cancellation the person asked for: show nothing. */
  readonly silent: boolean;
  /** A fault in AnyPDF: offer a report. */
  readonly bug: boolean;
  /** Safe to log or put in a report. */
  readonly diagnostics: ErrorDiagnostics;
}

/**
 * What a report may contain (PRD §6.3): the class and the engine id. Never the error message, the
 * error details, a file name, a password or file contents.
 */
export interface ErrorDiagnostics {
  readonly errorClass: ErrorClass;
  readonly engineId?: string;
}

export interface DescribeContext {
  /**
   * Whether the browser is online. Turns a pack `network` failure into `pack/offline`.
   * Default: `navigator.onLine` where there is a `navigator`, else true.
   */
  readonly online?: boolean;
}

/** A browser feature AnyPDF needs is missing. Raise it from feature checks; maps to `browser/unsupported`. */
export class BrowserSupportError extends Error {
  override readonly name = 'BrowserSupportError';
  /** The missing feature, for logs only (`'WebAssembly'`, `'Worker'`, …). */
  readonly feature: string;

  constructor(feature: string) {
    super(`This browser lacks ${feature}.`);
    this.feature = feature;
  }
}

/** "Repair a copy" didn't produce a file the loader could open. Maps to `repair/failed`. */
export class RepairFailedError extends Error {
  override readonly name = 'RepairFailedError';
}

/**
 * A file AnyPDF can't take: not a PDF, an image or an office document (P1-16, file intake). Maps to
 * `intake/unsupported-type`. Carries only how many files were refused, never their names.
 */
export class UnsupportedFileError extends Error {
  override readonly name = 'UnsupportedFileError';
  readonly count: number;

  constructor(count: number) {
    super(`${String(count)} file(s) of a type AnyPDF can't open.`);
    this.count = count;
  }
}

/**
 * Which class an error belongs to. Works on the typed errors themselves and on their
 * structured-clone copies (a plain object with `name` and `code`), which is what crosses a worker
 * boundary. Anything else is `unknown`.
 */
export function classOf(error: unknown, context: DescribeContext = {}): ErrorClass {
  if (error instanceof BrowserSupportError) return 'browser/unsupported';
  if (error instanceof RepairFailedError) return 'repair/failed';
  if (error instanceof UnsupportedFileError) return 'intake/unsupported-type';
  if (typeof error !== 'object' || error === null) return 'unknown';
  const name = 'name' in error ? error.name : undefined;
  const code = 'code' in error ? error.code : undefined;
  if (name === 'BrowserSupportError') return 'browser/unsupported';
  if (name === 'RepairFailedError') return 'repair/failed';
  if (name === 'UnsupportedFileError') return 'intake/unsupported-type';
  if (name === 'EngineError' && isEngineErrorCode(code)) return `engine/${code}`;
  if (name === 'StorageError' && isStorageCode(code)) return `storage/${code}`;
  if (name === 'PackError' && isPackCode(code)) {
    if (code === 'network' && !isOnline(context)) return 'pack/offline';
    return `pack/${code}`;
  }
  // An abort that never went through an adapter (a fetch, a DOM API).
  if (name === 'AbortError') return 'engine/aborted';
  if (name === 'QuotaExceededError') return 'storage/quota-exceeded';
  // `openStorage()` falls back to memory when OPFS is missing, but IndexedDB (Dexie) has no
  // fallback, so its open failures reach the caller unwrapped. They aren't faults in AnyPDF.
  if (name === 'MissingAPIError') return 'browser/unsupported';
  if (name === 'OpenFailedError' || name === 'DatabaseClosedError') return 'storage/unknown';
  return 'unknown';
}

/**
 * Maps any thrown value to the copy and actions to show (PRD R-C11). Never throws, and never puts
 * the error's own message in front of the person.
 */
export function describeError(error: unknown, context: DescribeContext = {}): ErrorDescription {
  const errorClass = classOf(error, context);
  return describeClass(errorClass, engineIdOf(error));
}

/** The description of a class, without an error object (for previews and tests). */
export function describeClass(errorClass: ErrorClass, engineId?: string): ErrorDescription {
  const rule = RULES[errorClass];
  return {
    errorClass,
    ...copyKeys(rule.copy),
    actions: rule.actions,
    silent: rule.silent === true,
    bug: rule.bug === true,
    diagnostics: engineId === undefined ? { errorClass } : { errorClass, engineId },
  };
}

function engineIdOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('engineId' in error)) return undefined;
  const id = error.engineId;
  // Engine ids are short identifiers we chose (`pdfium`, `qpdf`); refuse anything else.
  return typeof id === 'string' && /^[a-z0-9-]{1,32}$/.test(id) ? id : undefined;
}

function isStorageCode(code: unknown): code is StorageErrorCode {
  return typeof code === 'string' && (STORAGE_ERROR_CODES as readonly string[]).includes(code);
}

function isPackCode(code: unknown): code is PackErrorCode {
  return typeof code === 'string' && (PACK_ERROR_CODES as readonly string[]).includes(code);
}

function isOnline(context: DescribeContext): boolean {
  if (context.online !== undefined) return context.online;
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}
