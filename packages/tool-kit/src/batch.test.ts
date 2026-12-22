import { EngineError, EngineRegistry } from '@anypdf/engine-api';
import type { JobContext, JobOptions } from '@anypdf/jobs';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import { Batch } from './batch';
import { defineTool } from './manifest';
import type { ToolJobs } from './runner';
import { createToolHandlers, defineToolRun, type SpillStore } from './worker';

const manifest = defineTool({
  id: 'TST-22',
  category: 'organize',
  priority: 'P2',
  inputs: { accept: ['application/pdf'], extensions: ['.pdf'], min: 1, max: 1 },
  outputs: { types: ['application/pdf'], suffix: 'done', cardinality: 'per-input' },
  options: z.object({ mark: z._default(z.enum(['A', 'B']), 'A') }),
  capabilities: [],
  batchable: true,
  workflowable: false,
  preserves: [],
  drops: [],
});

/**
 * Holds files named `hold*` until released, fails `bad*`, wants the password `Zq7-unlock` for `locked*`
 * (naming the input, like `ctx.openInput`), else echoes with a mark.
 */
function tool(state: { running: number; peak: number; release: Set<() => void> }) {
  return defineToolRun(manifest, async (ctx, inputs, options) => {
    const input = inputs[0];
    if (input === undefined) return [];
    state.running++;
    state.peak = Math.max(state.peak, state.running);
    try {
      ctx.progress({ stage: 'write', page: 0, total: 1 });
      if (input.name.startsWith('hold')) {
        await new Promise<void>((resolve, reject) => {
          const done = () => {
            state.release.delete(done);
            resolve();
          };
          state.release.add(done);
          ctx.signal.addEventListener('abort', () => {
            state.release.delete(done);
            reject(new EngineError('aborted', 'cancelled'));
          });
        });
      }
      await Promise.resolve();
      if (input.name.startsWith('bad')) throw new EngineError('damaged-file', 'broken');
      if (input.name.startsWith('locked') && input.password !== 'Zq7-unlock') {
        const code = input.password === undefined ? 'password-required' : 'wrong-password';
        throw new EngineError(code, 'locked', { details: { input: 0 } });
      }
      if (input.name.startsWith('warn')) ctx.warn('encryption-removed', 0);
      const body = await input.file.text();
      return [
        {
          data: new TextEncoder().encode(`${options.mark}${body}`),
          type: 'application/pdf',
          input: 0,
        },
      ];
    } finally {
      state.running--;
    }
  });
}

/** An in-memory stand-in for the OPFS working folder. */
class MemorySpill implements SpillStore {
  readonly files = new Map<string, File>();
  readonly writes: string[] = [];
  async write(
    key: string,
    data: Blob | Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>,
  ): Promise<number> {
    this.writes.push(
      data instanceof Uint8Array ? 'bytes' : data instanceof Blob ? 'blob' : 'stream',
    );
    const blob =
      data instanceof Blob
        ? data
        : data instanceof Uint8Array
          ? new Blob([data])
          : await new Response(data).blob();
    this.files.set(key, new File([blob], key));
    return blob.size;
  }
  read(key: string): Promise<File> {
    const file = this.files.get(key);
    return file ? Promise.resolve(file) : Promise.reject(new Error('not found'));
  }
  keys(): Promise<string[]> {
    return Promise.resolve([...this.files.keys()]);
  }
  remove(key: string): Promise<void> {
    this.files.delete(key);
    return Promise.resolve();
  }
  removeStale(): Promise<number> {
    return Promise.resolve(0);
  }
  async openReader(key: string) {
    const bytes = new Uint8Array(await (await this.read(key)).arrayBuffer());
    return {
      size: bytes.length,
      read: (into: Uint8Array, at: number) => {
        const part = bytes.subarray(at, at + into.length);
        into.set(part);
        return part.length;
      },
      close: () => undefined,
    };
  }
  openWriter(key: string) {
    this.writes.push('sync');
    const parts: Uint8Array<ArrayBuffer>[] = [];
    return Promise.resolve({
      write: (data: Uint8Array) => {
        parts.push(data.slice());
        return data.length;
      },
      close: () => {
        this.files.set(key, new File(parts, key));
      },
    });
  }
}

function setup(options: { spill?: boolean } = {}) {
  const state = { running: 0, peak: 0, release: new Set<() => void>() };
  const spill = new MemorySpill();
  const handlers = createToolHandlers([tool(state)], new EngineRegistry(), {
    ...(options.spill === false ? {} : { spill: () => Promise.resolve(spill) }),
  });
  const priorities: string[] = [];
  const context = (o: JobOptions): JobContext => ({
    signal: o.signal ?? new AbortController().signal,
    progress: (p) => o.onProgress?.(p),
    transfer: (v) => v,
  });
  // Like the job system: a cancelled job rejects at once, whatever the worker is doing.
  const cancellable = <T>(o: JobOptions, work: Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      o.signal?.addEventListener('abort', () => {
        reject(new EngineError('aborted', 'cancelled'));
      });
      work.then(resolve, reject);
    });
  const jobs: ToolJobs = {
    runTool: (id, inputs, opts, o, key) => {
      priorities.push(o.priority ?? 'interactive');
      return cancellable(o, handlers.run(context(o), id, inputs, opts, key));
    },
    zip: (entries, o, key) => handlers.zip(context(o), entries, key),
    discard: (prefix) => handlers.discard(context({}), prefix),
  };
  const releaseAll = () => {
    for (const release of [...state.release]) release();
  };
  return { state, spill, jobs, priorities, releaseAll };
}

const pdf = (name: string, body = '%PDF') => new File([body], name, { type: 'application/pdf' });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Batch', () => {
  it('runs 100 files at bounded concurrency, with duplicate-safe names in file order', async () => {
    const { state, spill, jobs, priorities } = setup();
    const batch = new Batch(jobs, manifest, { mark: 'B' }, { concurrency: 3, key: 'batch-test-1' });
    // 100 synthetic files; every tenth is called report.pdf (or REPORT.pdf: names ignore case).
    const files = Array.from({ length: 100 }, (_, i) =>
      pdf(
        i % 10 === 0 ? (i % 20 === 0 ? 'report.pdf' : 'REPORT.pdf') : `f${String(i)}.pdf`,
        String(i),
      ),
    );
    batch.add(files);
    await batch.settled();
    const snap = batch.getSnapshot();
    expect(snap.counts.done).toBe(100);
    expect(snap.active).toBe(false);
    expect(state.peak).toBe(3);
    expect(new Set(priorities)).toEqual(new Set(['batch']));
    const names = snap.outputs.map((o) => o.name);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(100);
    expect(names.slice(0, 2)).toEqual(['report-done.pdf', 'f1-done.pdf']);
    expect(names[10]).toBe('REPORT-done (2).pdf');
    expect(names[20]).toBe('report-done (3).pdf');
    expect(names[90]).toBe('REPORT-done (10).pdf');
    expect(await snap.items[42]?.outputs[0]?.blob.text()).toBe('B42');
    // Every output was written to the working folder; none is held in memory.
    expect(snap.memoryBytes).toBe(0);
    expect(snap.outputs.every((o) => o.stored?.startsWith('batch-test-1-'))).toBe(true);
    expect(spill.files.size).toBe(100);
    // Outputs are written as bytes, never wrapped in a Blob first (browser blob storage).
    expect(new Set(spill.writes)).toEqual(new Set(['bytes']));

    const zip = await batch.zip();
    expect(zip.name).toBe('report-done.zip');
    const entries = unzipSync(new Uint8Array(await zip.blob.arrayBuffer()));
    expect(Object.keys(entries)).toEqual(names);
    expect(spill.files.size).toBe(101);
    // Every entry is stored, so the ZIP is copied through sync handles, not streamed.
    expect(spill.writes.at(-1)).toBe('sync');

    await batch.dispose();
    expect(spill.files.size).toBe(0);
  });

  it('reports each file: done, failed with its error, needs a password, skipped', async () => {
    const { jobs } = setup();
    const batch = new Batch(jobs, manifest, { mark: 'A' }, { key: 'batch-test-2' });
    batch.add([
      pdf('one.pdf'),
      pdf('bad.pdf'),
      pdf('locked.pdf'),
      new File(['x'], 'notes.txt', { type: 'text/plain' }),
      pdf('warn.pdf'),
    ]);
    await batch.settled();
    const items = batch.getSnapshot().items;
    expect(items.map((i) => i.status)).toEqual([
      'done',
      'failed',
      'needs-password',
      'skipped',
      'done',
    ]);
    expect((items[1]?.error as EngineError).code).toBe('damaged-file');
    expect((items[2]?.error as EngineError).code).toBe('password-required');
    expect(items[3]?.skipReason).toBe('wrong-type');
    expect(items[3]?.attempts).toBe(0);
    expect(items[4]?.warnings).toEqual([{ code: 'encryption-removed', input: 0 }]);
    expect(batch.getSnapshot().counts).toMatchObject({
      done: 2,
      failed: 1,
      'needs-password': 1,
      skipped: 1,
    });
  });

  it('asks for each locked file through the password provider; Cancel leaves it needs-password', async () => {
    const { jobs } = setup();
    const asked: string[] = [];
    let answers = ['Zq7-unlock', undefined, 'nope', 'Zq7-unlock'];
    const batch = new Batch(
      jobs,
      manifest,
      { mark: 'A' },
      {
        key: 'batch-test-locked',
        passwords: (request) => {
          asked.push(`${request.fileName}:${request.reason}`);
          const [password, ...rest] = answers;
          answers = rest;
          return Promise.resolve(password === undefined ? undefined : { password });
        },
      },
    );
    batch.add([pdf('locked-1.pdf', '1'), pdf('one.pdf'), pdf('locked-2.pdf', '2')]);
    await batch.settled();
    const items = batch.getSnapshot().items;
    expect(items.map((i) => i.status)).toEqual(['done', 'done', 'needs-password']);
    expect(await items[0]?.outputs[0]?.blob.text()).toBe('A1');
    // Trying again asks again: a wrong password, then the right one.
    batch.retry(2);
    await batch.settled();
    expect(batch.getSnapshot().items[2]?.status).toBe('done');
    expect(asked).toEqual([
      'locked-1.pdf:required',
      'locked-2.pdf:required',
      'locked-2.pdf:required',
      'locked-2.pdf:wrong',
    ]);
    // The password is in no snapshot.
    expect(JSON.stringify(batch.getSnapshot(), (_k, v: unknown) => v)).not.toContain('Zq7');
  });

  it('cancels one file or all, skips queued files, and retries', async () => {
    const { state, jobs, releaseAll } = setup();
    const batch = new Batch(jobs, manifest, { mark: 'A' }, { concurrency: 2, key: 'batch-test-3' });
    batch.add([
      pdf('hold-1.pdf'),
      pdf('hold-2.pdf'),
      pdf('hold-3.pdf'),
      pdf('hold-4.pdf'),
      pdf('five.pdf'),
    ]);
    await tick();
    expect(batch.getSnapshot().items.map((i) => i.status)).toEqual([
      'running',
      'running',
      'queued',
      'queued',
      'queued',
    ]);
    batch.skip(3);
    batch.cancel(0); // running
    batch.cancel(4); // queued
    await tick();
    expect(batch.getSnapshot().items.map((i) => i.status)).toEqual([
      'cancelled',
      'running',
      'running',
      'skipped',
      'cancelled',
    ]);
    expect(state.running).toBe(2);
    batch.cancelAll();
    await batch.settled();
    expect(batch.getSnapshot().items.map((i) => i.status)).toEqual([
      'cancelled',
      'cancelled',
      'cancelled',
      'skipped',
      'cancelled',
    ]);
    expect(batch.getSnapshot().outputs).toEqual([]);

    batch.retry(4);
    batch.retry(3); // skipped: not retryable
    await batch.settled();
    expect(batch.getSnapshot().items[4]?.status).toBe('done');
    expect(batch.getSnapshot().items[4]?.attempts).toBe(1); // cancelled before it ever ran
    expect(batch.getSnapshot().items[3]?.status).toBe('skipped');

    batch.retry(0);
    await tick();
    releaseAll();
    await batch.settled();
    expect(batch.getSnapshot().items[0]?.status).toBe('done');
    await batch.dispose();
  });

  it('retries every failed file at once', async () => {
    const { jobs } = setup();
    const batch = new Batch(jobs, manifest, { mark: 'A' }, { key: 'batch-test-4' });
    batch.add([pdf('bad-1.pdf'), pdf('ok.pdf'), pdf('bad-2.pdf'), pdf('locked.pdf')]);
    await batch.settled();
    batch.retryFailed();
    expect(batch.getSnapshot().counts.queued + batch.getSnapshot().counts.running).toBe(2);
    await batch.settled();
    expect(batch.getSnapshot().items.map((i) => i.attempts)).toEqual([2, 1, 2, 1]);
  });

  it('keeps outputs in memory when there is no working folder, and says how much', async () => {
    const { jobs } = setup({ spill: false });
    const batch = new Batch(jobs, manifest, { mark: 'A' }, { key: 'batch-test-5' });
    batch.add([pdf('a.pdf', '1234'), pdf('a.pdf', '56')]);
    await batch.settled();
    const snap = batch.getSnapshot();
    expect(snap.outputs.map((o) => [o.name, o.stored])).toEqual([
      ['a-done.pdf', undefined],
      ['a-done (2).pdf', undefined],
    ]);
    expect(snap.memoryBytes).toBe(5 + 3);
    const zip = await batch.zip();
    expect(Object.keys(unzipSync(new Uint8Array(await zip.blob.arrayBuffer())))).toEqual([
      'a-done.pdf',
      'a-done (2).pdf',
    ]);
  });

  it('notifies subscribers with a new snapshot on every change', async () => {
    const { jobs } = setup();
    const batch = new Batch(jobs, manifest, { mark: 'A' }, { key: 'batch-test-6' });
    const seen = new Set<unknown>();
    const stop = batch.subscribe(() => seen.add(batch.getSnapshot()));
    batch.add([pdf('a.pdf')]);
    await batch.settled();
    stop();
    expect(seen.size).toBeGreaterThanOrEqual(3); // queued, running, progress, done
  });

  it('refuses tools that are not batch tools', () => {
    const { jobs } = setup();
    expect(() => new Batch(jobs, { ...manifest, batchable: false }, { mark: 'A' })).toThrow(
      /not a batch tool/,
    );
    expect(() =>
      defineTool({ ...manifest, inputs: { ...manifest.inputs, min: 2, max: 5 } }),
    ).toThrow(/single file/);
  });
});
