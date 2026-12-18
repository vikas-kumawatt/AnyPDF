/**
 * Shared job types (architecture §6.2). Nothing here touches a worker, so it is safe to import from
 * both sides of the boundary.
 */

/**
 * Two classes of work: `interactive` jobs (a preview, the page on screen, a tool the user is
 * waiting for) always start before `batch` jobs (thumbnails far down the grid, batch mode P1-22).
 * Within a class, jobs start in the order they were submitted.
 */
export type JobPriority = 'interactive' | 'batch';

/**
 * Progress of a running job. `stage` is a machine id (`open`, `render`, `encrypt`, …), never text
 * for users: the UI maps it to translated copy (Development.md §4.2). Every other field is optional.
 */
export interface JobProgress {
  readonly stage: string;
  /** Pages (or other units) done so far. */
  readonly page?: number;
  readonly total?: number;
  /** Bytes of output written so far. */
  readonly bytesOut?: number;
}

/**
 * What a handler in a worker receives besides its arguments.
 */
export interface JobContext {
  /**
   * Aborted when the job is cancelled. Check it between pages; work that cannot check it (one
   * synchronous WASM call) is stopped by terminating the worker after the pool's grace period.
   */
  readonly signal: AbortSignal;
  /** Sends a progress event to the caller. Cheap, but don't call it more than a few hundred times a second. */
  progress(progress: JobProgress): void;
  /**
   * Marks buffers of the return value to be transferred instead of copied (a rendered bitmap, an
   * output file). Returns `value` unchanged. The handler must not touch the buffers afterwards.
   */
  transfer<T>(value: T, transferables: readonly Transferable[]): T;
}

/** A function a worker runs for one job. Arguments and result must be structured-cloneable. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each handler declares its own arguments
export type JobHandler = (context: JobContext, ...args: any[]) => unknown;

/** The operations one worker kind offers, by name. */
export type JobHandlers = Readonly<Record<string, JobHandler>>;

/** The arguments of an operation, without the context. */
export type JobArgs<H extends JobHandlers, Op extends keyof H> = H[Op] extends (
  context: JobContext,
  ...args: infer A
) => unknown
  ? A
  : never;

/** The resolved result of an operation. */
export type JobResult<H extends JobHandlers, Op extends keyof H> = Awaited<ReturnType<H[Op]>>;

export interface JobOptions {
  /** Default `interactive`. */
  readonly priority?: JobPriority;
  /**
   * Cancels the job. A queued job is dropped; a running job is told to stop and its promise rejects
   * at once with an `aborted` EngineError, whether or not the worker has stopped yet.
   */
  readonly signal?: AbortSignal;
  readonly onProgress?: (progress: JobProgress) => void;
  /**
   * Buffers among the arguments to transfer to the worker instead of copying. They are unusable in
   * the caller afterwards. Pass a `Blob`/`File` rather than bytes where you can: it is never copied.
   */
  readonly transfer?: readonly Transferable[];
  /**
   * Prefer a worker that ran a job with the same key recently (for example the id of an open file,
   * so PDFium doesn't load it again). A hint only: an idle worker is never left waiting for it.
   */
  readonly affinity?: string;
}

/** One finished job, for the diagnostics panel (architecture §9). Never file names or contents. */
export interface JobRecord {
  readonly pool: string;
  readonly op: string;
  /** `ok`, or the EngineError code it failed with (`aborted` for cancelled jobs). */
  readonly outcome: string;
  /** Milliseconds from submission to start. */
  readonly waitMs: number;
  /** Milliseconds from start to settlement (0 if it never started). */
  readonly runMs: number;
}

export interface PoolStats {
  /** Workers alive or starting. */
  readonly workers: number;
  readonly busy: number;
  readonly queued: number;
  /** Workers created since the scheduler started, including replacements. */
  readonly spawned: number;
  /** Workers terminated to stop a job or after a crash. */
  readonly terminated: number;
}
