/**
 * Test-only: a "worker" made of a MessageChannel, with the job worker exposed on the other port in
 * the same thread. Good for scheduling, cancellation and error tests in Node; a real synchronous
 * hang (and so hard cancellation of WASM) is tested in a browser by e2e/jobs.spec.ts.
 */
import { EngineError, type EngineErrorCode } from '@anypdf/engine-api';
import type { WorkerLike } from '../scheduler';
import type { JobContext } from '../types';
import { exposeJobWorker, type JobWorkerSetup } from '../worker';
import type { JobHandlers } from '../types';

export interface FakeWorker extends WorkerLike {
  readonly terminated: boolean;
}

export function createFakeWorker<Config, H extends JobHandlers>(
  setup: JobWorkerSetup<Config, H>,
): FakeWorker {
  const { port1, port2 } = new MessageChannel();
  exposeJobWorker(setup, port2);
  let terminated = false;
  // defineProperty, not Object.assign: assign would copy the getter's current value.
  Object.defineProperty(port1, 'terminated', { get: () => terminated });
  return Object.assign(port1 as MessagePort & { readonly terminated: boolean }, {
    terminate() {
      terminated = true;
      port1.close();
      port2.close();
    },
  });
}

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new EngineError('aborted', 'aborted'));
      },
      { once: true },
    );
  });

let nextWorker = 1;

/** Handlers for scheduler tests. Each worker has its own `id`. */
export function testHandlers() {
  const id = nextWorker++;
  return {
    whoami: (): number => id,
    echo: <T>(_ctx: JobContext, value: T): T => value,
    /** Resolves after `ms`, or rejects as soon as the job's signal aborts. */
    async sleep(ctx: JobContext, ms: number): Promise<number> {
      await sleep(ms, ctx.signal);
      return id;
    },
    /** Never settles and ignores its signal: stands in for a synchronous WASM call. */
    hang: (): Promise<never> => new Promise<never>(() => undefined),
    fail(_ctx: JobContext, code: EngineErrorCode): never {
      throw new EngineError(code, `failed with ${code}`, { details: { test: true } });
    },
    throwPlain(): never {
      throw new RangeError('plain');
    },
    async steps(ctx: JobContext, total: number): Promise<number> {
      for (let page = 1; page <= total; page++) {
        await sleep(1, ctx.signal);
        ctx.progress({ stage: 'steps', page, total });
      }
      return total;
    },
    bytes(ctx: JobContext, size: number): Uint8Array {
      const out = new Uint8Array(size).fill(7);
      return ctx.transfer(out, [out.buffer]);
    },
    length: (_ctx: JobContext, data: ArrayBuffer): number => data.byteLength,
  };
}

export type TestHandlers = ReturnType<typeof testHandlers>;
