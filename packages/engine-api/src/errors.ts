/**
 * Typed engine errors (architecture §6.2, PRD R-C11).
 *
 * Every adapter rejects with an {@link EngineError}, never with a raw exception from the engine.
 * The job system (P1-08) passes the `code` across the worker boundary, and the error panel (P1-20)
 * maps each code to user-facing copy and a suggested fix. The `message` is for developers and logs
 * only: it is never shown to users, so it is not translated.
 */

/** Every error class an engine can report. P1-20 must have copy for each one. */
export const ENGINE_ERROR_CODES = [
  /** The input is empty or not a PDF at all (HTML, ZIP, an image with a .pdf name). */
  'not-a-pdf',
  /** The input looks like a PDF but is too damaged to open or process. */
  'damaged-file',
  /** The document is encrypted and no password was given. */
  'password-required',
  /** A password was given and it is neither the user nor the owner password. */
  'wrong-password',
  /** The document uses a feature this engine does not support (an unknown security handler, XFA-only forms). */
  'unsupported-feature',
  /** The engine ran out of memory (WASM heap limit). */
  'out-of-memory',
  /** A request exceeds a fixed limit, such as the pixel cap of one render. */
  'limit-exceeded',
  /** The operation was cancelled through its AbortSignal. */
  'aborted',
  /** The caller passed an invalid argument (a page index out of range, an empty part list). A bug, not a user error. */
  'invalid-argument',
  /** The document handle is closed or belongs to another engine. A bug, not a user error. */
  'invalid-handle',
  /** No engine provides the role, or its pack failed to load (not installed, offline, checksum mismatch). */
  'engine-unavailable',
  /** The engine trapped (WASM `unreachable`, abort). Its worker must be restarted before reuse. */
  'engine-crashed',
  /** Anything else. Always a bug to report. */
  'internal',
] as const;

export type EngineErrorCode = (typeof ENGINE_ERROR_CODES)[number];

/** Small, structured facts for logs and messages. Never file contents, passwords or personal data. */
export type EngineErrorDetails = Readonly<Record<string, string | number | boolean>>;

export interface EngineErrorOptions {
  /** Id of the engine that raised the error, if known. */
  readonly engineId?: string;
  readonly details?: EngineErrorDetails;
  readonly cause?: unknown;
}

export class EngineError extends Error {
  override readonly name = 'EngineError';
  readonly code: EngineErrorCode;
  readonly engineId: string | undefined;
  readonly details: EngineErrorDetails;

  constructor(code: EngineErrorCode, message: string, options: EngineErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.code = code;
    this.engineId = options.engineId;
    this.details = options.details ?? {};
  }

  /** A structured-clone-safe copy for postMessage (the class itself does not survive the boundary). */
  toJSON(): SerializedEngineError {
    return {
      name: 'EngineError',
      code: this.code,
      message: this.message,
      ...(this.engineId === undefined ? {} : { engineId: this.engineId }),
      details: this.details,
    };
  }

  /** Rebuilds an error sent with {@link EngineError.toJSON}. */
  static fromJSON(data: SerializedEngineError): EngineError {
    return new EngineError(isEngineErrorCode(data.code) ? data.code : 'internal', data.message, {
      ...(data.engineId === undefined ? {} : { engineId: data.engineId }),
      details: data.details,
    });
  }
}

export interface SerializedEngineError {
  readonly name: 'EngineError';
  readonly code: string;
  readonly message: string;
  readonly engineId?: string;
  readonly details: EngineErrorDetails;
}

export function isEngineErrorCode(value: unknown): value is EngineErrorCode {
  return typeof value === 'string' && (ENGINE_ERROR_CODES as readonly string[]).includes(value);
}

export function isEngineError(value: unknown, code?: EngineErrorCode): value is EngineError {
  return value instanceof EngineError && (code === undefined || value.code === code);
}

/**
 * Converts anything thrown inside an adapter into an {@link EngineError}.
 * Adapters should throw specific codes themselves; this is the safety net for the rest:
 * aborts, WASM traps and allocation failures. Unknown errors become `internal`.
 */
export function toEngineError(error: unknown, engineId?: string): EngineError {
  if (error instanceof EngineError) return error;
  const opts = { ...(engineId === undefined ? {} : { engineId }), cause: error };
  const name = error instanceof Error || isDomExceptionLike(error) ? error.name : '';
  const message = error instanceof Error ? error.message : String(error);
  if (name === 'AbortError' || name === 'TimeoutError') {
    return new EngineError('aborted', 'The operation was aborted.', opts);
  }
  if (
    (error instanceof RangeError && /memory|allocation|buffer/i.test(message)) ||
    /out of memory|cannot enlarge memory|allocation failed/i.test(message)
  ) {
    return new EngineError('out-of-memory', message, opts);
  }
  if (typeof WebAssembly !== 'undefined' && error instanceof WebAssembly.RuntimeError) {
    return new EngineError('engine-crashed', message, opts);
  }
  return new EngineError('internal', message, opts);
}

function isDomExceptionLike(value: unknown): value is { name: string } {
  return (
    typeof value === 'object' && value !== null && 'name' in value && typeof value.name === 'string'
  );
}
