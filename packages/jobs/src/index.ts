/**
 * @anypdf/jobs: the job system (P1-08, architecture §6.2). Main-thread entry.
 *
 * - `JobScheduler`: pools of workers per engine kind, priority queue, progress, cancellation.
 * - `classifyError`: what a failure means and what to do about it (PRD R-C11, P1-20).
 * - `createModuleWorker`: workers through the Trusted Types policy (ADR-0001).
 *
 * Worker side: `@anypdf/jobs/worker` (`exposeJobWorker`). Engine workers:
 * `@anypdf/jobs/workers/pdfium` and `@anypdf/jobs/workers/qpdf`, with their handler types in
 * `@anypdf/jobs/engines/pdfium` and `@anypdf/jobs/engines/qpdf`.
 */
export * from './errors';
export * from './queue';
export {
  defaultPoolSize,
  JobScheduler,
  type PoolSpec,
  type SchedulerOptions,
  type WorkerLike,
} from './scheduler';
export * from './trusted-types';
export type * from './types';
