/**
 * What crosses the worker boundary. The worker exposes {@link JobWorkerApi} with Comlink; results
 * and errors travel in an envelope, because Comlink's own error transfer keeps only the message and
 * the EngineError `code` must survive (engine-api errors.ts).
 */
import type { SerializedEngineError } from '@anypdf/engine-api';
import type { JobProgress } from './types';

export type Envelope<T = unknown> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: SerializedEngineError };

export interface JobWorkerApi {
  /** Called once, before the first job, with the pool's init config. */
  init(config: unknown): Promise<Envelope<null>>;
  /** Runs one job. `onProgress` is a Comlink proxy, or undefined if the caller doesn't listen. */
  run(
    id: number,
    op: string,
    args: readonly unknown[],
    onProgress: ((progress: JobProgress) => unknown) | undefined,
  ): Promise<Envelope>;
  /** Aborts the job's signal. Delivered only when the worker's event loop is free. */
  abort(id: number): void;
}
