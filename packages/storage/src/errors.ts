/** Error codes the UI maps to messages (P1-20). Messages here are for developers, never shown. */
export type StorageErrorCode = 'unsupported' | 'not-found' | 'quota-exceeded' | 'busy' | 'unknown';

export class StorageError extends Error {
  readonly code: StorageErrorCode;

  constructor(code: StorageErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'StorageError';
    this.code = code;
  }
}

/** Maps a DOMException from OPFS or IndexedDB to a StorageError code. */
export function toStorageError(error: unknown, fallback: string): StorageError {
  if (error instanceof StorageError) return error;
  const name = error instanceof Error ? error.name : '';
  const code: StorageErrorCode =
    name === 'QuotaExceededError'
      ? 'quota-exceeded'
      : name === 'NotFoundError'
        ? 'not-found'
        : name === 'NoModificationAllowedError' || name === 'InvalidStateError'
          ? 'busy'
          : name === 'SecurityError' || name === 'NotSupportedError'
            ? 'unsupported'
            : 'unknown';
  return new StorageError(code, fallback, { cause: error });
}
