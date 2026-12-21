import { EngineError, isEngineError } from '@anypdf/engine-api';
import { afterEach, describe, expect, it } from 'vitest';
import { classifyError } from './errors';
import { JobScheduler, type PoolSpec } from './scheduler';
import {
  createFakeWorker,
  testHandlers,
  type FakeWorker,
  type TestHandlers,
} from './testing/fake-worker';
import type { JobProgress } from './types';

type Pools = { test: TestHandlers };

let scheduler: JobScheduler<Pools> | undefined;
afterEach(() => {
  scheduler?.dispose();
  scheduler = undefined;
});

function setup(spec: Partial<PoolSpec> = {}): { jobs: JobScheduler<Pools>; workers: FakeWorker[] } {
  const workers: FakeWorker[] = [];
  const jobs = new JobScheduler<Pools>({
    test: {
      size: 3,
      createWorker: () => {
        const w = createFakeWorker(() => testHandlers());
        workers.push(w);
        return w;
      },
      ...spec,
    },
  });
  scheduler = jobs;
  return { jobs, workers };
}

async function rejection(promise: Promise<unknown>): Promise<EngineError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof EngineError) return error;
    throw error;
  }
  throw new Error('expected a rejection');
}

describe('JobScheduler', () => {
  it('runs a job on a worker and reports progress', async () => {
    const { jobs } = setup();
    const events: JobProgress[] = [];
    const result = await jobs.run('test', 'steps', [3], { onProgress: (p) => events.push(p) });
    expect(result).toBe(3);
    // Progress travels on its own channel; let the last events land.
    await new Promise((r) => setTimeout(r, 20));
    expect(events.map((e) => e.page)).toEqual([1, 2, 3]);
    expect(events[0]).toEqual({ stage: 'steps', page: 1, total: 3 });
  });

  it('runs three jobs at once on three workers', async () => {
    const { jobs } = setup({ size: 3 });
    const started = performance.now();
    const running = [1, 2, 3].map(() => jobs.run('test', 'sleep', [150]));
    await new Promise((r) => setTimeout(r, 60));
    expect(jobs.stats('test')).toMatchObject({ workers: 3, busy: 3, queued: 0 });
    const ids = await Promise.all(running);
    expect(new Set(ids).size).toBe(3);
    expect(performance.now() - started).toBeLessThan(400);
  });

  it('queues beyond the pool size and starts interactive jobs before batch jobs', async () => {
    const { jobs } = setup({ size: 1 });
    const order: string[] = [];
    const track = (name: string, p: Promise<unknown>) => p.then(() => order.push(name));
    const first = track('first', jobs.run('test', 'sleep', [40]));
    const a = track('batch-a', jobs.run('test', 'echo', ['a'], { priority: 'batch' }));
    const b = track('batch-b', jobs.run('test', 'echo', ['b'], { priority: 'batch' }));
    const c = track('interactive', jobs.run('test', 'echo', ['c']));
    expect(jobs.stats('test').queued).toBe(3);
    await Promise.all([first, a, b, c]);
    expect(order).toEqual(['first', 'interactive', 'batch-a', 'batch-b']);
  });

  it('drops a queued job when it is cancelled', async () => {
    const { jobs } = setup({ size: 1 });
    const blocker = jobs.run('test', 'sleep', [50]);
    const controller = new AbortController();
    const queued = jobs.run('test', 'echo', ['never'], { signal: controller.signal });
    controller.abort();
    const error = await rejection(queued);
    expect(error.code).toBe('aborted');
    expect(jobs.stats('test').queued).toBe(0);
    await blocker;
    expect(jobs.recentJobs().map((r) => r.outcome)).toEqual(['aborted', 'ok']);
  });

  it('rejects at once for a signal that is already aborted', async () => {
    const { jobs, workers } = setup();
    const error = await rejection(jobs.run('test', 'echo', [1], { signal: AbortSignal.abort() }));
    expect(error.code).toBe('aborted');
    expect(workers).toHaveLength(0);
  });

  it('cancels a cooperative job without replacing its worker', async () => {
    const { jobs } = setup({ size: 1, graceMs: 1_000 });
    const controller = new AbortController();
    const job = jobs.run('test', 'sleep', [10_000], { signal: controller.signal });
    await new Promise((r) => setTimeout(r, 30));
    const t0 = performance.now();
    controller.abort();
    expect((await rejection(job)).code).toBe('aborted');
    expect(performance.now() - t0).toBeLessThan(50);
    // The worker answers the abort itself and is reused.
    expect(await jobs.run('test', 'echo', ['next'])).toBe('next');
    expect(jobs.stats('test')).toMatchObject({ spawned: 1, terminated: 0 });
  });

  it('terminates and replaces a worker that ignores the abort after graceMs', async () => {
    const { jobs, workers } = setup({ size: 1, graceMs: 50 });
    const controller = new AbortController();
    const job = jobs.run('test', 'hang', [], { signal: controller.signal });
    await new Promise((r) => setTimeout(r, 30));
    const t0 = performance.now();
    controller.abort();
    expect((await rejection(job)).code).toBe('aborted');
    expect(performance.now() - t0).toBeLessThan(20);
    expect(workers[0]?.terminated).toBe(false);
    await new Promise((r) => setTimeout(r, 80));
    expect(workers[0]?.terminated).toBe(true);
    expect(jobs.stats('test')).toMatchObject({ workers: 1, spawned: 2, terminated: 1 });
    expect(await jobs.run('test', 'echo', ['after'])).toBe('after');
  });

  it('terminates at once when graceMs is 0', async () => {
    const { jobs, workers } = setup({ size: 1, graceMs: 0 });
    const controller = new AbortController();
    const job = jobs.run('test', 'hang', [], { signal: controller.signal });
    await new Promise((r) => setTimeout(r, 20));
    controller.abort('user');
    const error = await rejection(job);
    expect(error.code).toBe('aborted');
    expect(error.cause).toBe('user');
    expect(workers[0]?.terminated).toBe(true);
    expect(await jobs.run('test', 'whoami', [])).toBeTypeOf('number');
  });

  it('keeps the EngineError code across the boundary', async () => {
    const { jobs } = setup();
    const error = await rejection(jobs.run('test', 'fail', ['wrong-password']));
    expect(isEngineError(error, 'wrong-password')).toBe(true);
    expect(error.details).toEqual({ test: true });
    expect(classifyError(error)).toMatchObject({ kind: 'password', fix: 'retry-password' });
    expect((await rejection(jobs.run('test', 'throwPlain', []))).code).toBe('internal');
    expect((await rejection(jobs.run('test', 'nope' as 'echo', [1]))).code).toBe(
      'invalid-argument',
    );
  });

  it('replaces the worker after engine-crashed or out-of-memory', async () => {
    const { jobs, workers } = setup({ size: 1 });
    const before = await jobs.run('test', 'whoami', []);
    expect((await rejection(jobs.run('test', 'fail', ['engine-crashed']))).code).toBe(
      'engine-crashed',
    );
    expect(workers[0]?.terminated).toBe(true);
    const after = await jobs.run('test', 'whoami', []);
    expect(after).not.toBe(before);
    await rejection(jobs.run('test', 'fail', ['out-of-memory']));
    expect(jobs.stats('test')).toMatchObject({ spawned: 3, terminated: 2 });
    // Ordinary failures keep the worker.
    await rejection(jobs.run('test', 'fail', ['damaged-file']));
    expect(jobs.stats('test').terminated).toBe(2);
  });

  it('fails with engine-unavailable when a worker cannot start, and tries again next time', async () => {
    let calls = 0;
    let created = 0;
    const jobs = new JobScheduler<Pools>({
      test: {
        size: 1,
        init: () => ++calls,
        createWorker: () => {
          const attempt = ++created;
          return createFakeWorker(() => {
            if (attempt === 1) throw new Error('glue missing');
            return testHandlers();
          });
        },
      },
    });
    scheduler = jobs;
    const error = await rejection(jobs.run('test', 'echo', [1]));
    expect(error.code).toBe('engine-unavailable');
    expect(classifyError(error).fix).toBe('install-pack');
    // The init config is cached once it succeeded, and the worker was dropped.
    expect(jobs.stats('test').workers).toBe(0);
    expect(await jobs.run('test', 'echo', [2])).toBe(2);
    expect(calls).toBe(1);
  });

  it('fails with engine-unavailable when the worker cannot be created', async () => {
    const jobs = new JobScheduler<Pools>({
      test: {
        createWorker: () => {
          throw new TypeError('blocked by Trusted Types');
        },
      },
    });
    scheduler = jobs;
    expect((await rejection(jobs.run('test', 'echo', [1]))).code).toBe('engine-unavailable');
  });

  it('prefers a worker that ran the same affinity key', async () => {
    const { jobs } = setup({ size: 3 });
    await jobs.warm('test');
    const first = await jobs.run('test', 'whoami', [], { affinity: 'doc-1' });
    await jobs.run('test', 'whoami', [], { affinity: 'doc-2' });
    for (let i = 0; i < 3; i++) {
      expect(await jobs.run('test', 'whoami', [], { affinity: 'doc-1' })).toBe(first);
    }
  });

  it('broadcasts to every live worker', async () => {
    const { jobs } = setup({ size: 3 });
    expect(await jobs.warm('test')).toBe(3);
    const results = await jobs.broadcast('test', 'whoami', []);
    const ids = results.map((r) => (r.status === 'fulfilled' ? r.value : 0));
    expect(new Set(ids).size).toBe(3);
  });

  it('transfers buffers both ways', async () => {
    const { jobs } = setup();
    const input = new ArrayBuffer(1024);
    expect(await jobs.run('test', 'length', [input], { transfer: [input] })).toBe(1024);
    expect(input.byteLength).toBe(0);
    const out = await jobs.run('test', 'bytes', [2048]);
    expect(out.byteLength).toBe(2048);
    expect(out[0]).toBe(7);
  });

  it('rejects everything on dispose', async () => {
    const { jobs } = setup({ size: 1 });
    const running = jobs.run('test', 'hang', []);
    const queued = jobs.run('test', 'echo', [1]);
    await new Promise((r) => setTimeout(r, 20));
    jobs.dispose();
    expect((await rejection(running)).code).toBe('aborted');
    expect((await rejection(queued)).code).toBe('aborted');
    expect((await rejection(jobs.run('test', 'echo', [1]))).code).toBe('engine-unavailable');
  });

  it('records timings without arguments', async () => {
    const { jobs } = setup();
    await jobs.run('test', 'echo', ['secret-file-name.pdf']);
    const [record] = jobs.recentJobs();
    expect(record).toMatchObject({ pool: 'test', op: 'echo', outcome: 'ok' });
    expect(JSON.stringify(jobs.recentJobs())).not.toContain('secret');
  });

  it('passes each finished record to onJobSettled, and ignores a listener that throws', async () => {
    const seen: string[] = [];
    const jobs = new JobScheduler<Pools>(
      { test: { size: 1, createWorker: () => createFakeWorker(() => testHandlers()) } },
      {
        onJobSettled: (record) => {
          seen.push(`${record.op}:${record.outcome}`);
          throw new Error('listener failure');
        },
      },
    );
    scheduler = jobs;
    expect(await jobs.run('test', 'echo', [1])).toBe(1);
    expect((await rejection(jobs.run('test', 'fail', ['damaged-file']))).code).toBe('damaged-file');
    expect(seen).toEqual(['echo:ok', 'fail:damaged-file']);
  });

  it('rejects an unknown pool', () => {
    const { jobs } = setup();
    expect(() => jobs.stats('other' as 'test')).toThrow(EngineError);
  });
});
