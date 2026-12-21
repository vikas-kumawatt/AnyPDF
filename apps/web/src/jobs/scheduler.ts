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
import { engines } from 'virtual:anypdf/engines';
import { appDiagnosticsLog } from '../features/diagnostics/app-log.ts';

export type AppPools = { pdfium: PdfiumHandlers; qpdf: QpdfHandlers };

export interface AppSchedulerOptions {
  /** PDFium workers. Default `hardwareConcurrency - 1`. */
  readonly pdfiumWorkers?: number;
  /** qpdf workers. Default 1: qpdf jobs hold whole files in memory (three copies, P1-12). */
  readonly qpdfWorkers?: number;
  /** The qpdf glue URL and compiled module (from the pack manager, P1-07). */
  readonly qpdf?: () => QpdfWorkerConfig | Promise<QpdfWorkerConfig>;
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
  const qpdfConfig = options.qpdf;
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
  return new JobScheduler<AppPools>(
    { pdfium, qpdf },
    {
      onJobSettled: (record) => {
        appDiagnosticsLog().recordJob(record);
      },
    },
  );
}
