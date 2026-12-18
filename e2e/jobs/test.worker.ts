// Test worker for e2e/jobs.spec.ts: stand-ins for engine calls whose timing is known.
import { EngineError } from '../../packages/engine-api/src/index';
import type { JobContext } from '../../packages/jobs/src/types';
import { exposeJobWorker } from '../../packages/jobs/src/worker';

const id = Math.random();

/** Busy-waits without yielding: the event loop (and so any abort message) is blocked. */
function spin(ms: number): void {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    // Synchronous, like one long WASM call.
  }
}

exposeJobWorker(() => ({
  whoami: (): number => id,
  /** Cooperative: 5 ms slices, checking the signal between them, like an adapter between pages. */
  async slices(ctx: JobContext, ms: number): Promise<number> {
    const start = performance.now();
    let page = 0;
    while (performance.now() - start < ms) {
      spin(5);
      await new Promise((r) => setTimeout(r, 0));
      if (ctx.signal.aborted) throw new EngineError('aborted', 'stopped between slices');
      ctx.progress({ stage: 'slices', page: ++page });
    }
    return id;
  },
  /** Not cooperative: one synchronous block, like a qpdf call. */
  spin(_ctx: JobContext, ms: number): number {
    spin(ms);
    return id;
  },
  /** Raises an uncaught error in the worker, outside the job. */
  crash(): Promise<never> {
    setTimeout(() => {
      throw new Error('uncaught in worker');
    }, 0);
    return new Promise<never>(() => undefined);
  },
}));
