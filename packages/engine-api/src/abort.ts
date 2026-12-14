/**
 * Cancellation helpers. Every engine operation takes an optional AbortSignal (architecture §6.2):
 * the job system (P1-08) aborts it on cancel, and adapters check it between pages and before
 * expensive steps. A hard cancel (terminating the worker) is the job system's job, not the adapter's.
 */
import { EngineError } from './errors';

/** Throws an `aborted` {@link EngineError} if the signal has been aborted. */
export function throwIfAborted(signal: AbortSignal | undefined, engineId?: string): void {
  if (signal?.aborted === true) {
    throw new EngineError('aborted', 'The operation was aborted.', {
      ...(engineId === undefined ? {} : { engineId }),
      cause: signal.reason,
    });
  }
}

/**
 * Settles with `promise`, or rejects with an `aborted` {@link EngineError} as soon as `signal` aborts.
 * The underlying work is not stopped: use this where the work is shared (an engine load) or
 * cannot be interrupted, and stop it by other means if it must not continue.
 */
export function raceAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
  engineId?: string,
): Promise<T> {
  if (signal === undefined) return promise;
  throwIfAborted(signal, engineId);
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      try {
        throwIfAborted(signal, engineId);
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
