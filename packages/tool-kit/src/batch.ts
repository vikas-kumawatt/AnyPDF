/**
 * Batch mode (P1-22, PRD AUTO-01 and R-C4, ORG-22): one tool with one set of options over N files,
 * each file its own run (`runTool`) through the job queue's `batch` priority, with a per-file
 * status report, cancel and retry per file or for all, and a ZIP of every output under
 * duplicate-safe names (memory.md quick rule 8).
 *
 * Memory stays flat however many files there are: inputs are the person's `File`s (read by the
 * worker, never copied here), at most `concurrency` runs are in flight, and with a working folder
 * each output is written to OPFS by the tools worker and comes back as a disk-backed `File`; the ZIP
 * is streamed into the same folder (`ToolJobs.zip` with a key). Without OPFS (Playwright's ephemeral
 * WebKit, some private modes) outputs stay in memory, as in a single run; `memoryBytes` says how
 * much.
 *
 * Which tools: those whose manifest says `batchable` and that take a single file (`inputs.min <= 1`,
 * checked by `defineTool`): per-file tools such as Rotate. Many-to-one tools such as Merge are not
 * batch tools; they already take N files in one run.
 *
 * Plain TypeScript with a subscribe/snapshot store (for React's `useSyncExternalStore`), no React.
 */
import { classifyError, isCancellation, type JobProgress } from '@anypdf/jobs';
import { acceptsFile, type ToolManifest } from './manifest';
import { uniqueNames } from './naming';
import type { OptionsOf, OptionsSchema } from './options';
import { runTool, zipOutputs, type NamedOutput, type ToolJobs } from './runner';
import type { PasswordProvider } from './passwords';
import type { ToolWarning } from './worker';

/**
 * - `queued`: waiting for a free slot.
 * - `running`: its run is in the worker.
 * - `done`: outputs ready.
 * - `failed`: the run failed; `error` says why (describe it with `describeError`, `@anypdf/errors`).
 * - `needs-password`: the file needs a password and none was given: the prompt was cancelled, or
 *   the batch has no `passwords` provider. `retry` asks again.
 * - `skipped`: never run: a file type the tool doesn't read, or removed from the queue.
 * - `cancelled`: stopped by the person before it finished.
 */
export type BatchStatus =
  'queued' | 'running' | 'done' | 'failed' | 'needs-password' | 'skipped' | 'cancelled';

export const BATCH_STATUSES = [
  'queued',
  'running',
  'done',
  'failed',
  'needs-password',
  'skipped',
  'cancelled',
] as const satisfies readonly BatchStatus[];

export type SkipReason = 'wrong-type' | 'removed';

export interface BatchItem {
  /** Position in the batch, from 0; stable for the life of the batch. */
  readonly id: number;
  readonly file: File;
  readonly status: BatchStatus;
  readonly progress?: JobProgress | undefined;
  /** Why it failed (`failed`, `needs-password`): the thrown value, for `describeError`. */
  readonly error?: unknown;
  readonly skipReason?: SkipReason | undefined;
  /** Outputs with their final names in the batch (unique across every file, in file order). */
  readonly outputs: readonly NamedOutput[];
  /** Warnings of its run; `input` is always 0 (the item's own file). */
  readonly warnings: readonly ToolWarning[];
  /** How many runs were started for it (retries included). */
  readonly attempts: number;
}

export interface BatchSnapshot {
  readonly items: readonly BatchItem[];
  readonly counts: Readonly<Record<BatchStatus, number>>;
  /** Every output of every finished file, in file order, under unique names. */
  readonly outputs: readonly NamedOutput[];
  /** True while anything is queued or running. */
  readonly active: boolean;
  /** Bytes of outputs held in memory (0 when every output is in the working folder). */
  readonly memoryBytes: number;
}

export interface BatchConfig {
  /** Runs in flight at once. Default 2, the tools pool's size (`createAppScheduler`). */
  readonly concurrency?: number;
  /** The output name pattern; undefined = the tool's default. */
  readonly pattern?: string | undefined;
  /**
   * Write outputs to the worker's working folder (needs `jobs.discard`). Default true. The prefix of
   * every key is this batch's own, so `dispose()` removes exactly its files.
   */
  readonly spill?: boolean;
  /**
   * Asks for the password of a file that needs one (P1-21; `usePasswordPrompt` in React). Each file
   * is asked for on its own, while the other runs go on. Without it such files end `needs-password`.
   */
  readonly passwords?: PasswordProvider | undefined;
  /** For tests: the batch's key prefix (A–Z, a–z, 0–9, `_`, `-`; at least 8). */
  readonly key?: string;
}

interface Entry {
  id: number;
  file: File;
  status: BatchStatus;
  progress: JobProgress | undefined;
  error: unknown;
  skipReason: SkipReason | undefined;
  outputs: readonly NamedOutput[];
  warnings: readonly ToolWarning[];
  attempts: number;
  controller: AbortController | undefined;
}

const SETTLED: ReadonlySet<BatchStatus> = new Set([
  'done',
  'failed',
  'needs-password',
  'skipped',
  'cancelled',
]);
/** Statuses `retry` accepts. */
const RETRYABLE: ReadonlySet<BatchStatus> = new Set(['failed', 'needs-password', 'cancelled']);

function randomKey(): string {
  return `batch-${crypto.randomUUID()}`;
}

export class Batch<S extends OptionsSchema = OptionsSchema> {
  readonly manifest: ToolManifest<S>;
  readonly #jobs: ToolJobs;
  readonly #options: OptionsOf<S>;
  readonly #concurrency: number;
  readonly #pattern: string | undefined;
  readonly #passwords: PasswordProvider | undefined;
  readonly #key: string | undefined;
  readonly #entries: Entry[] = [];
  readonly #listeners = new Set<() => void>();
  #snapshot: BatchSnapshot;
  #running = 0;
  #disposed = false;
  #idle: (() => void)[] = [];

  constructor(
    jobs: ToolJobs,
    manifest: ToolManifest<S>,
    options: OptionsOf<S>,
    config: BatchConfig = {},
  ) {
    if (!manifest.batchable || manifest.inputs.min > 1) {
      throw new Error(`Tool ${manifest.id} is not a batch tool`);
    }
    const key = config.key ?? randomKey();
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw new Error('Invalid batch key');
    this.manifest = manifest;
    this.#jobs = jobs;
    this.#options = options;
    this.#concurrency = Math.max(1, Math.floor(config.concurrency ?? 2));
    this.#pattern = config.pattern;
    this.#passwords = config.passwords;
    this.#key = (config.spill ?? true) && jobs.discard !== undefined ? key : undefined;
    this.#snapshot = this.#build();
  }

  /** Adds files to the end of the batch. Files the tool can't read are `skipped` at once. */
  add(files: readonly File[]): void {
    for (const file of files) {
      const accepted = acceptsFile(this.manifest.inputs, file);
      this.#entries.push({
        id: this.#entries.length,
        file,
        status: accepted ? 'queued' : 'skipped',
        progress: undefined,
        error: undefined,
        skipReason: accepted ? undefined : 'wrong-type',
        outputs: [],
        warnings: [],
        attempts: 0,
        controller: undefined,
      });
    }
    this.#changed();
    this.#pump();
  }

  /** Stops one file: a queued one is never run, a running one is cancelled in its worker. */
  cancel(id: number): void {
    const entry = this.#entries[id];
    if (entry === undefined) return;
    if (entry.status === 'queued') {
      entry.status = 'cancelled';
      this.#changed();
      this.#settle();
    } else if (entry.status === 'running') {
      entry.controller?.abort();
    }
  }

  /** Stops every queued and running file. Finished files keep their outputs. */
  cancelAll(): void {
    for (const entry of this.#entries) {
      if (entry.status === 'queued') entry.status = 'cancelled';
    }
    for (const entry of this.#entries) {
      if (entry.status === 'running') entry.controller?.abort();
    }
    this.#changed();
    this.#settle();
  }

  /** Takes a queued file out of the batch without running it. */
  skip(id: number): void {
    const entry = this.#entries[id];
    if (entry?.status !== 'queued') return;
    entry.status = 'skipped';
    entry.skipReason = 'removed';
    this.#changed();
    this.#settle();
  }

  /** Queues a failed, cancelled or password-protected file again. */
  retry(id: number): void {
    const entry = this.#entries[id];
    if (entry === undefined || !RETRYABLE.has(entry.status)) return;
    entry.status = 'queued';
    entry.error = undefined;
    entry.progress = undefined;
    this.#changed();
    this.#pump();
  }

  /** Queues every failed file again (not cancelled or password-protected ones). */
  retryFailed(): void {
    let any = false;
    for (const entry of this.#entries) {
      if (entry.status !== 'failed') continue;
      entry.status = 'queued';
      entry.error = undefined;
      entry.progress = undefined;
      any = true;
    }
    if (!any) return;
    this.#changed();
    this.#pump();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  getSnapshot = (): BatchSnapshot => this.#snapshot;

  /** Resolves once nothing is queued or running. */
  settled(): Promise<void> {
    if (!this.#snapshot.active) return Promise.resolve();
    return new Promise((resolve) => this.#idle.push(resolve));
  }

  /**
   * A ZIP of every output, built in the tools worker (streamed into the working folder when the
   * batch spills). Named after the first output, like a single run's ZIP.
   */
  async zip(signal?: AbortSignal): Promise<{ name: string; blob: Blob }> {
    const outputs = this.#snapshot.outputs;
    if (outputs.length === 0) throw new Error('No outputs to put in a ZIP');
    return zipOutputs(
      this.#jobs,
      outputs,
      signal,
      this.#key === undefined ? undefined : `${this.#key}-zip-${crypto.randomUUID()}`,
    );
  }

  /**
   * Cancels what is still running and removes this batch's working files. Call it when the batch is
   * replaced or the page goes away; outputs (and ZIPs) from it can't be read afterwards.
   */
  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.cancelAll();
    this.#disposed = true;
    this.#listeners.clear();
    if (this.#key !== undefined) await this.#jobs.discard?.(this.#key).catch(() => 0);
  }

  #pump(): void {
    if (this.#disposed) return;
    while (this.#running < this.#concurrency) {
      const next = this.#entries.find((e) => e.status === 'queued');
      if (next === undefined) break;
      void this.#run(next);
    }
    this.#settle();
  }

  async #run(entry: Entry): Promise<void> {
    const controller = new AbortController();
    entry.controller = controller;
    entry.status = 'running';
    entry.progress = undefined;
    entry.attempts++;
    this.#running++;
    this.#changed();
    try {
      const result = await runTool(this.#jobs, this.manifest, [entry.file], this.#options, {
        pattern: this.#pattern,
        signal: controller.signal,
        passwords: this.#passwords,
        priority: 'batch',
        spillKey:
          this.#key === undefined
            ? undefined
            : `${this.#key}-${String(entry.id)}-${String(entry.attempts)}`,
        onProgress: (progress) => {
          if (entry.status !== 'running' || entry.controller !== controller) return;
          entry.progress = progress;
          this.#changed();
        },
      });
      if (this.#disposed) return;
      entry.status = 'done';
      entry.outputs = result.outputs;
      entry.warnings = result.warnings;
    } catch (error) {
      if (this.#disposed) return;
      if (isCancellation(error)) {
        entry.status = 'cancelled';
      } else if (classifyError(error).kind === 'password') {
        // The prompt was cancelled (runTool asked and got no password), or there is no provider.
        entry.status = 'needs-password';
        entry.error = error;
      } else {
        entry.status = 'failed';
        entry.error = error;
      }
    } finally {
      entry.controller = undefined;
      entry.progress = undefined;
      this.#running--;
      if (!this.#disposed) {
        this.#changed();
        this.#pump();
      }
    }
  }

  #settle(): void {
    if (this.#snapshot.active) return;
    const waiting = this.#idle;
    this.#idle = [];
    for (const resolve of waiting) resolve();
  }

  #changed(): void {
    this.#snapshot = this.#build();
    for (const listener of this.#listeners) listener();
  }

  #build(): BatchSnapshot {
    const counts = Object.fromEntries(BATCH_STATUSES.map((s) => [s, 0])) as Record<
      BatchStatus,
      number
    >;
    for (const entry of this.#entries) counts[entry.status]++;
    // Names are made unique over the whole batch in file order, so they don't depend on which
    // file finished first: the second `report.pdf` is always `report-rotated (2).pdf`.
    const finished = this.#entries.filter((e) => e.status === 'done');
    const names = uniqueNames(finished.flatMap((e) => e.outputs.map((o) => o.name)));
    const renamed = new Map<Entry, NamedOutput[]>();
    let at = 0;
    for (const entry of finished) {
      renamed.set(
        entry,
        entry.outputs.map((o) => ({ ...o, name: names[at++] ?? o.name })),
      );
    }
    const items: BatchItem[] = this.#entries.map((e) => ({
      id: e.id,
      file: e.file,
      status: e.status,
      progress: e.progress,
      error: e.error,
      skipReason: e.skipReason,
      outputs: renamed.get(e) ?? [],
      warnings: e.status === 'done' ? e.warnings : [],
      attempts: e.attempts,
    }));
    const outputs = items.flatMap((i) => i.outputs);
    return {
      items,
      counts,
      outputs,
      active: counts.queued + counts.running > 0,
      memoryBytes: outputs.reduce((sum, o) => sum + (o.stored === undefined ? o.size : 0), 0),
    };
  }
}

/** True for statuses that won't change unless the person acts (retry). */
export function isSettled(status: BatchStatus): boolean {
  return SETTLED.has(status);
}
