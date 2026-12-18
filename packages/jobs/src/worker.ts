/**
 * The worker side of the job system: `exposeJobWorker(setup)` in a worker entry file. Import it only
 * from workers (`@anypdf/jobs/worker`).
 *
 * ```ts
 * // my.worker.ts
 * import { exposeJobWorker } from '@anypdf/jobs/worker';
 * exposeJobWorker(async (config: MyConfig) => ({
 *   async count(ctx, pages: number) { … ctx.progress({ stage: 'count', page, total }) … },
 * }));
 * ```
 *
 * Every handler error becomes an EngineError (`toEngineError`) and is sent with its code.
 */
import { EngineError, toEngineError } from '@anypdf/engine-api';
import { expose, transfer as comlinkTransfer, type Endpoint } from 'comlink';
import type { Envelope, JobWorkerApi } from './protocol';
import type { JobContext, JobHandlers, JobProgress } from './types';

export type JobWorkerSetup<Config, H extends JobHandlers> = (config: Config) => H | Promise<H>;

/** Builds the API object; exported for unit tests (`exposeJobWorker` is the product entry). */
export function createJobWorkerApi<Config, H extends JobHandlers>(
  setup: JobWorkerSetup<Config, H>,
): JobWorkerApi {
  let handlers: H | undefined;
  const controllers = new Map<number, AbortController>();

  return {
    async init(config) {
      try {
        handlers = await setup(config as Config);
        return { ok: true, value: null };
      } catch (error) {
        const engineError = toEngineError(error);
        // A setup that fails for a reason of its own (glue not found, compile error) means the
        // engine is not available here; keep the codes setup chose on purpose.
        const code = engineError.code === 'internal' ? 'engine-unavailable' : engineError.code;
        return {
          ok: false,
          error: new EngineError(code, engineError.message, {
            ...(engineError.engineId === undefined ? {} : { engineId: engineError.engineId }),
            details: engineError.details,
          }).toJSON(),
        };
      }
    },

    async run(id, op, args, onProgress) {
      const controller = new AbortController();
      controllers.set(id, controller);
      const transferables: Transferable[] = [];
      // Progress travels on its own channel (a Comlink proxy). The result waits for the events
      // still in flight, so the caller never gets progress after the job settled.
      const inFlight = new Set<Promise<unknown>>();
      const context: JobContext = {
        signal: controller.signal,
        progress(progress: JobProgress) {
          if (onProgress === undefined) return;
          // Not awaited here: a slow listener must not hold up the job.
          const sent = Promise.resolve(onProgress(progress)).catch(() => undefined);
          inFlight.add(sent);
          void sent.finally(() => inFlight.delete(sent));
        },
        transfer(value, list) {
          transferables.push(...list);
          return value;
        },
      };
      try {
        if (handlers === undefined) {
          throw new EngineError('engine-unavailable', 'The worker was not initialised.');
        }
        const handler = Object.hasOwn(handlers, op) ? handlers[op] : undefined;
        if (handler === undefined) {
          throw new EngineError('invalid-argument', `Unknown job operation: ${op}`);
        }
        const value: unknown = await handler(context, ...args);
        await Promise.all(inFlight);
        const envelope: Envelope = { ok: true, value };
        return transferables.length > 0 ? comlinkTransfer(envelope, transferables) : envelope;
      } catch (error) {
        return { ok: false, error: toEngineError(error).toJSON() };
      } finally {
        controllers.delete(id);
      }
    },

    abort(id) {
      controllers.get(id)?.abort();
    },
  };
}

/** Exposes the handlers `setup` returns to the job scheduler. Call once, at the top of a worker. */
export function exposeJobWorker<Config, H extends JobHandlers>(
  setup: JobWorkerSetup<Config, H>,
  endpoint?: Endpoint,
): void {
  expose(createJobWorkerApi(setup), endpoint);
}
