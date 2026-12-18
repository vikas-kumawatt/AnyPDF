/**
 * Error codes the UI maps to messages (P1-20). Messages here are for developers, never shown, and
 * never contain a user's file name (packs hold only our own public files).
 */
export type PackErrorCode =
  /** The manifest is not valid JSON or breaks the schema (`manifest.ts`). */
  | 'invalid-manifest'
  /** A request failed, returned a non-2xx status or was redirected. */
  | 'network'
  /** A URL would leave the site's origin. Packs are same-origin only (Development.md §1 rule 4). */
  | 'cross-origin'
  /** A chunk or file did not match its size or sha256. */
  | 'integrity'
  /** The caller's AbortSignal fired. */
  | 'aborted'
  /** Not enough storage for the pack, before or during the download. */
  | 'quota-exceeded'
  /** `file()` or `verify()` on a pack that isn't installed, or a name it doesn't contain. */
  | 'not-installed'
  /** No Cache Storage (insecure context, some private modes) or no WebCrypto. */
  | 'unsupported';

export class PackError extends Error {
  readonly code: PackErrorCode;

  constructor(code: PackErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'PackError';
    this.code = code;
  }
}

/** Maps anything thrown inside the manager to a PackError, keeping one that already is. */
export function toPackError(error: unknown, signal?: AbortSignal): PackError {
  if (error instanceof PackError) return error;
  if (signal?.aborted) return new PackError('aborted', 'pack download aborted', { cause: error });
  const name = error instanceof Error ? error.name : '';
  if (name === 'AbortError')
    return new PackError('aborted', 'pack download aborted', { cause: error });
  if (name === 'QuotaExceededError')
    return new PackError('quota-exceeded', 'no room for the pack', { cause: error });
  if (error instanceof TypeError)
    return new PackError('network', 'pack request failed', { cause: error });
  return new PackError('network', 'pack install failed', { cause: error });
}
