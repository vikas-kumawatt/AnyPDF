/**
 * The app's job scheduler (P1-08): which pools exist, which worker each runs and where its engine
 * comes from. Tool islands (P1-13) and the viewer (P1-15) call `createAppScheduler()` once and share
 * it. Nothing imports this module yet, so it adds nothing to any page until then.
 *
 * - `pdfium`: render, text and page info (ADR-0002), one single-threaded PDFium per worker,
 *   `hardwareConcurrency - 1` workers. The engine is served under /engines/ with a content hash
 *   (scripts/lib/engines.ts), not bundled.
 * - `qpdf`: StructureOps (P1-12), only when the caller passes its runtime: qpdf isn't served by the
 *   build yet; the pack manager (P1-07) will provide the glue URL and the compiled module.
 *   `graceMs: 0` because a qpdf call can only be stopped by terminating its worker.
 *
 * - `tools`: every framework tool's `run()` and the ZIP builder (P1-13, `src/tools/tools.worker.ts`),
 *   with pdf-lib bundled in. Two workers at most: a tool job holds whole files in memory.
 *
 * Workers are created through the Trusted Types policy (`createModuleWorker`), with their URLs from
 * Vite's `?worker&url`, so the CSP's `require-trusted-types-for 'script'` holds.
 *
 * Every finished job's record (pool, operation, outcome code, timings; never arguments) goes to the
 * tab's diagnostics log (P1-23, src/features/diagnostics/app.ts).
 */
import { createModuleWorker, defaultPoolSize, JobScheduler, type PoolSpec } from '@anypdf/jobs';
import type { PdfiumHandlers, PdfiumWorkerConfig } from '@anypdf/jobs/engines/pdfium';
import type { QpdfHandlers, QpdfWorkerConfig } from '@anypdf/jobs/engines/qpdf';
import pdfiumWorkerUrl from '@anypdf/jobs/workers/pdfium?worker&url';
import qpdfWorkerUrl from '@anypdf/jobs/workers/qpdf?worker&url';
import type { ToolHandlers } from '@anypdf/tool-kit/worker';
import toolsWorkerUrl from '../tools/tools.worker.ts?worker&url';
import { engines } from 'virtual:anypdf/engines';
import { appDiagnosticsLog } from '../features/diagnostics/app-log.ts';

export type AppPools = { pdfium: PdfiumHandlers; qpdf: QpdfHandlers; tools: ToolHandlers };

export interface AppSchedulerOptions {
  /** PDFium workers. Default `hardwareConcurrency - 1`. */
  readonly pdfiumWorkers?: number;
  /** qpdf workers. Default 1: qpdf jobs hold whole files in memory (three copies, P1-12). */
  readonly qpdfWorkers?: number;
  /** Tools workers. Default `min(2, hardwareConcurrency - 1)`. */
  readonly toolsWorkers?: number;
  /** The qpdf glue URL and compiled module (from the pack manager, P1-07). */
  readonly qpdf?: () => QpdfWorkerConfig | Promise<QpdfWorkerConfig>;
}

/**
 * The app's qpdf runtime. None yet: qpdf has no published build, and the pack manager (P1-07) will
 * hand it over (still-open.md "qpdf: hand the qpdf pool its runtime from the engine pack").
 * TODO(P1-07): set it from the installed qpdf pack.
 */
const APP_QPDF: AppSchedulerOptions['qpdf'] = undefined;

/**
 * Whether the app's scheduler can run qpdf jobs (encrypt, repair). Screens offer "Keep this password
 * on the result" (P1-21) and "Repair a copy" (P1-20) only when it can.
 */
export function appHasQpdf(): boolean {
  return APP_QPDF !== undefined;
}

export function createAppScheduler(options: AppSchedulerOptions = {}): JobScheduler<AppPools> {
  const pdfium: PoolSpec = {
    size: options.pdfiumWorkers ?? defaultPoolSize(),
    createWorker: () => createModuleWorker(pdfiumWorkerUrl, 'pdfium'),
    init: (): PdfiumWorkerConfig => ({
      glueUrl: engines.pdfium.glue,
      wasmUrl: engines.pdfium.wasm,
    }),
  };
  const qpdfConfig = options.qpdf ?? APP_QPDF;
  const qpdf: PoolSpec = {
    size: options.qpdfWorkers ?? 1,
    graceMs: 0,
    createWorker: () => createModuleWorker(qpdfWorkerUrl, 'qpdf'),
    init: () => {
      if (qpdfConfig === undefined)
        throw new Error('No qpdf runtime: install the qpdf pack (P1-07)');
      return qpdfConfig();
    },
  };
  const tools: PoolSpec = {
    size: options.toolsWorkers ?? Math.min(2, defaultPoolSize()),
    createWorker: () => createModuleWorker(toolsWorkerUrl, 'tools'),
  };
  return new JobScheduler<AppPools>(
    { pdfium, qpdf, tools },
    {
      onJobSettled: (record) => {
        appDiagnosticsLog().recordJob(record);
      },
    },
  );
}
