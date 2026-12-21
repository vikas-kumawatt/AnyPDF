/**
 * The job scheduler (architecture §6.2): one pool of workers per engine kind, a priority queue per
 * pool, progress events, and cancellation through AbortSignal.
 *
 * Cancelling a running job:
 * 1. its promise rejects at once with an `aborted` EngineError;
 * 2. the worker's AbortSignal is aborted, so a handler that checks it between pages stops;
 * 3. if the worker hasn't answered within the pool's `graceMs`, it is terminated and a fresh one is
 *    started in its place. A synchronous WASM call (qpdf) can only be stopped this way, so its pool
 *    uses `graceMs: 0`.
 *
 * A worker is also replaced when a job fails with a code whose classification says so
 * (`engine-crashed`, `out-of-memory`) and when it raises an uncaught error.
 */
import { EngineError, toEngineError } from '@anypdf/engine-api';
import { proxy, transfer, wrap, type Endpoint, type Remote } from 'comlink';
import { abortedError, classifyError } from './errors';
import type { Envelope, JobWorkerApi } from './protocol';
import { JobQueue } from './queue';
import type {
  JobArgs,
  JobHandlers,
  JobOptions,
  JobPriority,
  JobProgress,
  JobRecord,
  JobResult,
  PoolStats,
} from './types';

/** A Worker, or anything that behaves like one (tests use a MessagePort pair). */
export interface WorkerLike extends Endpoint {
  terminate(): void;
}

export interface PoolSpec {
  /**
   * Creates one worker. In the app, use `createModuleWorker()` so the URL goes through the Trusted
   * Types policy.
   */
  createWorker(): WorkerLike;
  /**
   * The config each new worker's setup receives (engine URLs, a compiled WebAssembly.Module).
   * Called once per pool, on first use, and again only if it failed. Must be structured-cloneable.
   */
  init?(): unknown;
  /** Workers in this pool. Default {@link defaultPoolSize}. */
  readonly size?: number;
  /**
   * How long a cancelled job's worker may take to stop on its own before it is terminated and
   * replaced, in ms. Default 100. Use 0 for engines whose calls can't check the signal.
   */
  readonly graceMs?: number;
}

export interface SchedulerOptions {
  /** How many finished jobs {@link JobScheduler.recentJobs} keeps. Default 100. */
  readonly history?: number;
  /**
   * Called with each finished job's record, after it is added to {@link JobScheduler.recentJobs}
   * (the diagnostics log, P1-23). It must not throw; an error it throws is ignored.
   */
  readonly onJobSettled?: (record: JobRecord) => void;
}

/** `navigator.hardwareConcurrency - 1`, at least 1 (architecture §6.2). */
export function defaultPoolSize(): number {
  const cores = (globalThis as { navigator?: { hardwareConcurrency?: number } }).navigator
    ?.hardwareConcurrency;
  return Math.max(1, (typeof cores === 'number' && cores > 0 ? cores : 2) - 1);
}

const DEFAULT_GRACE_MS = 100;
const AFFINITY_KEYS = 8;

type SlotState = 'idle' | 'busy' | 'stopped';

interface Slot {
  readonly worker: WorkerLike;
  readonly remote: Remote<JobWorkerApi>;
  readonly ready: Promise<boolean>;
  initialised: boolean;
  initError: EngineError | undefined;
  state: SlotState;
  job: Job | undefined;
  graceTimer: ReturnType<typeof setTimeout> | undefined;
  readonly recent: string[];
}

interface Job {
  readonly id: number;
  readonly seq: number;
  readonly pool: Pool;
  readonly op: string;
  readonly args: readonly unknown[];
  readonly transfer: readonly Transferable[];
  readonly priority: JobPriority;
  readonly affinity: string | undefined;
  readonly pinned: Slot | undefined;
  readonly onProgress: ((progress: JobProgress) => void) | undefined;
  readonly submittedAt: number;
  startedAt: number | undefined;
  slot: Slot | undefined;
  settled: boolean;
  resolve(value: unknown): void;
  reject(error: EngineError): void;
}

interface Pool {
  readonly name: string;
  readonly spec: PoolSpec;
  readonly size: number;
  readonly graceMs: number;
  readonly queue: JobQueue<Job>;
  readonly slots: Set<Slot>;
  config: Promise<unknown> | undefined;
  spawned: number;
  terminated: number;
}

const now = (): number => globalThis.performance.now();

/** Read through a function so TypeScript doesn't keep a narrowing across an `await`. */
function stopped(slot: Slot): boolean {
  return slot.state === 'stopped';
}

/**
 * Runs jobs on pools of workers. `Pools` maps each pool name to the handlers its workers expose,
 * which types `run()`:
 *
 * ```ts
 * const jobs = new JobScheduler<{ pdfium: PdfiumHandlers }>({ pdfium: { createWorker, init } });
 * const image = await jobs.run('pdfium', 'render', [doc, 0, { scale: 2 }], { signal });
 * ```
 */
export class JobScheduler<Pools extends Record<string, JobHandlers>> {
  readonly #pools = new Map<string, Pool>();
  readonly #history: JobRecord[] = [];
  readonly #historySize: number;
  readonly #onJobSettled: ((record: JobRecord) => void) | undefined;
  #nextId = 1;
  #disposed = false;

  constructor(specs: { readonly [P in keyof Pools]: PoolSpec }, options: SchedulerOptions = {}) {
    this.#historySize = options.history ?? 100;
    this.#onJobSettled = options.onJobSettled;
    for (const [name, spec] of Object.entries<PoolSpec>(specs)) {
      this.#pools.set(name, {
        name,
        spec,
        size: Math.max(1, Math.floor(spec.size ?? defaultPoolSize())),
        graceMs: Math.max(0, spec.graceMs ?? DEFAULT_GRACE_MS),
        queue: new JobQueue<Job>(),
        slots: new Set(),
        config: undefined,
        spawned: 0,
        terminated: 0,
      });
    }
  }

  /** Runs `op` on a worker of `pool`. Rejects only with an EngineError. */
  run<P extends keyof Pools & string, Op extends keyof Pools[P] & string>(
    pool: P,
    op: Op,
    args: JobArgs<Pools[P], Op>,
    options: JobOptions = {},
  ): Promise<JobResult<Pools[P], Op>> {
    return this.#submit<JobResult<Pools[P], Op>>(this.#pool(pool), op, args, options, undefined);
  }

  /**
   * Runs `op` once on every live worker of `pool` (for example to close a document each worker may
   * have open). Workers started later don't get it.
   */
  broadcast<P extends keyof Pools & string, Op extends keyof Pools[P] & string>(
    pool: P,
    op: Op,
    args: JobArgs<Pools[P], Op>,
    options: Omit<JobOptions, 'affinity' | 'transfer'> = {},
  ): Promise<PromiseSettledResult<JobResult<Pools[P], Op>>[]> {
    const p = this.#pool(pool);
    const live = [...p.slots].filter((s) => s.state !== 'stopped');
    return Promise.allSettled(
      live.map((slot) => this.#submit<JobResult<Pools[P], Op>>(p, op, args, options, slot)),
    );
  }

  /**
   * Starts workers ahead of need, up to `count` (default: the pool size). Resolves with the number
   * of workers that are ready.
   */
  async warm(pool: keyof Pools & string, count?: number): Promise<number> {
    const p = this.#pool(pool);
    const target = Math.min(p.size, count ?? p.size);
    while (this.#live(p).length < target) this.#spawn(p);
    const results = await Promise.all(this.#live(p).map((s) => s.ready));
    return results.filter(Boolean).length;
  }

  stats(pool: keyof Pools & string): PoolStats {
    const p = this.#pool(pool);
    const live = this.#live(p);
    return {
      workers: live.length,
      busy: live.filter((s) => s.state === 'busy').length,
      queued: p.queue.size,
      spawned: p.spawned,
      terminated: p.terminated,
    };
  }

  /** The most recent finished jobs, oldest first (diagnostics panel, architecture §9). */
  recentJobs(): readonly JobRecord[] {
    return [...this.#history];
  }

  /** Rejects every queued and running job with `aborted` and terminates every worker. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    for (const pool of this.#pools.values()) {
      for (const job of pool.queue.drain()) this.#settle(job, false, abortedError());
      for (const slot of [...pool.slots]) this.#terminate(slot, pool, abortedError(), false);
    }
  }

  // ------------------------------------------------------------------ internals

  #pool(name: string): Pool {
    const pool = this.#pools.get(name);
    if (pool === undefined) {
      throw new EngineError('invalid-argument', `No job pool named ${name}`);
    }
    return pool;
  }

  #live(pool: Pool): Slot[] {
    return [...pool.slots].filter((s) => s.state !== 'stopped');
  }

  #submit<T>(
    pool: Pool,
    op: string,
    args: readonly unknown[],
    options: JobOptions,
    pinned: Slot | undefined,
  ): Promise<T> {
    if (this.#disposed) {
      return Promise.reject(
        new EngineError('engine-unavailable', 'The job scheduler was disposed.'),
      );
    }
    const signal = options.signal;
    if (signal?.aborted === true) return Promise.reject(abortedError(signal.reason));

    return new Promise<T>((resolve, reject) => {
      const id = this.#nextId++;
      const onAbort = (): void => {
        this.#cancel(job, signal?.reason);
      };
      const job: Job = {
        id,
        seq: id,
        pool,
        op,
        args,
        transfer: options.transfer ?? [],
        priority: options.priority ?? 'interactive',
        affinity: options.affinity,
        pinned,
        onProgress: options.onProgress,
        submittedAt: now(),
        startedAt: undefined,
        slot: undefined,
        settled: false,
        resolve: (value) => {
          signal?.removeEventListener('abort', onAbort);
          resolve(value as T);
        },
        reject: (error) => {
          signal?.removeEventListener('abort', onAbort);
          reject(error);
        },
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      pool.queue.push(job);
      this.#pump(pool);
    });
  }

  /** Starts every queued job that has a worker to run on, in priority order. */
  #pump(pool: Pool): void {
    if (this.#disposed) return;
    for (const job of [...pool.queue]) {
      const slot = this.#pick(pool, job);
      if (slot === undefined) continue;
      pool.queue.remove(job);
      void this.#start(slot, job);
    }
  }

  #pick(pool: Pool, job: Job): Slot | undefined {
    if (job.pinned !== undefined) {
      if (job.pinned.state === 'stopped') {
        pool.queue.remove(job);
        this.#settle(job, false, abortedError());
        return undefined;
      }
      return job.pinned.state === 'idle' ? job.pinned : undefined;
    }
    const idle = this.#live(pool).filter((s) => s.state === 'idle');
    if (job.affinity !== undefined) {
      const warm = idle.find((s) => s.recent.includes(job.affinity ?? ''));
      if (warm !== undefined) return warm;
    }
    if (idle[0] !== undefined) return idle[0];
    return this.#live(pool).length < pool.size ? this.#spawn(pool) : undefined;
  }

  #spawn(pool: Pool): Slot {
    let worker: WorkerLike;
    try {
      worker = pool.spec.createWorker();
    } catch (error) {
      // A worker that can't even be created (blocked URL, Trusted Types refusal).
      return this.#deadSlot(pool, toEngineError(error));
    }
    pool.spawned++;
    const remote = wrap<JobWorkerApi>(worker);
    let failed: (error: EngineError) => void = () => undefined;
    const crashed = new Promise<EngineError>((resolve) => {
      failed = resolve;
    });
    const slot: Slot = {
      worker,
      remote,
      ready: Promise.resolve(false),
      initialised: false,
      initError: undefined,
      state: 'idle',
      job: undefined,
      graceTimer: undefined,
      recent: [],
    };
    const onError = (event: Event): void => {
      // Stop the browser from also reporting it as an uncaught error on the page.
      event.preventDefault();
      const error = new EngineError('engine-crashed', 'The worker raised an uncaught error.', {
        details: { pool: pool.name },
      });
      failed(error);
      if (slot.initialised && slot.state !== 'stopped') {
        this.#terminate(slot, pool, error, true);
      }
    };
    worker.addEventListener('error', onError);
    worker.addEventListener('messageerror', onError);

    (slot as { ready: Promise<boolean> }).ready = (async () => {
      const result = await Promise.race([
        this.#config(pool).then<Envelope<null>, Envelope<null>>(
          (config) => remote.init(config),
          (error: unknown): Envelope<null> => ({
            ok: false,
            error: new EngineError('engine-unavailable', toEngineError(error).message).toJSON(),
          }),
        ),
        crashed.then<Envelope<null>>((error) => ({
          ok: false,
          error: new EngineError('engine-unavailable', error.message, {
            details: { pool: pool.name },
          }).toJSON(),
        })),
      ]);
      if (result.ok) {
        slot.initialised = true;
        return true;
      }
      slot.initError = EngineError.fromJSON(result.error);
      // A worker started ahead of need (warm, replacement) that failed: drop it now rather than
      // fail the next job with it. A job waiting on it fails in #start.
      if (slot.job === undefined) this.#terminate(slot, pool, undefined, false);
      return false;
    })();
    pool.slots.add(slot);
    return slot;
  }

  /** A slot for a worker that failed to be created: its job fails with the creation error. */
  #deadSlot(pool: Pool, error: EngineError): Slot {
    const slot: Slot = {
      worker: { terminate: () => undefined } as unknown as WorkerLike,
      remote: undefined as unknown as Remote<JobWorkerApi>,
      ready: Promise.resolve(false),
      initialised: false,
      initError: new EngineError('engine-unavailable', error.message, {
        details: { pool: pool.name },
      }),
      state: 'idle',
      job: undefined,
      graceTimer: undefined,
      recent: [],
    };
    pool.slots.add(slot);
    return slot;
  }

  #config(pool: Pool): Promise<unknown> {
    if (pool.config === undefined) {
      const init = pool.spec.init?.bind(pool.spec);
      pool.config = Promise.resolve().then(() => init?.());
      // Don't cache a failure: the next worker asks again.
      pool.config.catch(() => {
        pool.config = undefined;
      });
    }
    return pool.config;
  }

  async #start(slot: Slot, job: Job): Promise<void> {
    const pool = job.pool;
    slot.state = 'busy';
    slot.job = job;
    job.slot = slot;
    job.startedAt = now();
    if (job.affinity !== undefined && !slot.recent.includes(job.affinity)) {
      slot.recent.unshift(job.affinity);
      slot.recent.length = Math.min(slot.recent.length, AFFINITY_KEYS);
    }

    const ready = await slot.ready;
    if (stopped(slot)) return;
    if (!ready) {
      this.#settle(
        job,
        false,
        slot.initError ?? new EngineError('engine-unavailable', 'The worker failed to start.'),
      );
      this.#terminate(slot, pool, undefined, false);
      return;
    }
    if (job.settled) {
      // Cancelled while the worker was starting: it never saw the job.
      this.#release(slot, pool);
      return;
    }

    let envelope: Envelope;
    try {
      const listener = job.onProgress;
      envelope = await slot.remote.run(
        job.id,
        job.op,
        job.transfer.length > 0 ? transfer(job.args, [...job.transfer]) : job.args,
        listener === undefined
          ? undefined
          : proxy((progress: JobProgress) => {
              if (!job.settled) listener(progress);
            }),
      );
    } catch (error) {
      // The call itself failed (an argument that can't be cloned, a closed port).
      envelope = { ok: false, error: toEngineError(error).toJSON() };
    }
    if (stopped(slot)) return;

    if (slot.graceTimer !== undefined) {
      clearTimeout(slot.graceTimer);
      slot.graceTimer = undefined;
    }
    if (envelope.ok) {
      this.#settle(job, true, envelope.value);
      this.#release(slot, pool);
      return;
    }
    const error = EngineError.fromJSON(envelope.error);
    this.#settle(job, false, error);
    if (classifyError(error).restartWorker) this.#terminate(slot, pool, undefined, true);
    else this.#release(slot, pool);
  }

  #release(slot: Slot, pool: Pool): void {
    slot.state = 'idle';
    slot.job = undefined;
    this.#pump(pool);
  }

  #cancel(job: Job, reason: unknown): void {
    if (job.settled) return;
    const pool = job.pool;
    const slot = job.slot;
    if (slot === undefined) {
      pool.queue.remove(job);
      this.#settle(job, false, abortedError(reason));
      return;
    }
    this.#settle(job, false, abortedError(reason));
    // Not started in the worker yet: #start releases the slot once the worker is ready.
    if (!slot.initialised || slot.job !== job || slot.state === 'stopped') return;
    try {
      slot.remote.abort(job.id).catch(() => undefined);
    } catch {
      // The port is closed; terminating below covers it.
    }
    if (pool.graceMs === 0) {
      this.#terminate(slot, pool, undefined, true);
      return;
    }
    slot.graceTimer = setTimeout(() => {
      slot.graceTimer = undefined;
      if (slot.job === job && slot.state === 'busy') this.#terminate(slot, pool, undefined, true);
    }, pool.graceMs);
  }

  /**
   * Terminates a worker. Its running job (if not settled) rejects with `error`; jobs pinned to it
   * are dropped. With `replace`, a fresh worker is started in its place so the pool stays warm.
   */
  #terminate(slot: Slot, pool: Pool, error: EngineError | undefined, replace: boolean): void {
    if (slot.state === 'stopped') return;
    const wasStarted = slot.initialised;
    slot.state = 'stopped';
    if (slot.graceTimer !== undefined) clearTimeout(slot.graceTimer);
    slot.worker.terminate();
    pool.slots.delete(slot);
    if (wasStarted) pool.terminated++;
    const job = slot.job;
    slot.job = undefined;
    if (job !== undefined && !job.settled) {
      this.#settle(
        job,
        false,
        error ??
          new EngineError('engine-crashed', 'The worker stopped.', {
            details: { pool: pool.name },
          }),
      );
    }
    if (replace && !this.#disposed && this.#live(pool).length < pool.size) this.#spawn(pool);
    this.#pump(pool);
  }

  #settle(job: Job, ok: boolean, value: unknown): void {
    if (job.settled) return;
    job.settled = true;
    const end = now();
    const started = job.startedAt;
    const record: JobRecord = {
      pool: job.pool.name,
      op: job.op,
      outcome: ok ? 'ok' : (value as EngineError).code,
      waitMs: (started ?? end) - job.submittedAt,
      runMs: started === undefined ? 0 : end - started,
    };
    this.#history.push(record);
    if (this.#history.length > this.#historySize) this.#history.shift();
    try {
      this.#onJobSettled?.(record);
    } catch {
      // A diagnostics listener must never change a job's outcome.
    }
    if (ok) job.resolve(value);
    else job.reject(value as EngineError);
  }
}
