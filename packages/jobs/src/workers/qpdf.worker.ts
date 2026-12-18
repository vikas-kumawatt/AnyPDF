/**
 * Worker entry for the qpdf pool (`graceMs: 0`: a cancelled job's worker is terminated and
 * replaced). Created like the PDFium worker:
 *
 * ```ts
 * import qpdfWorkerUrl from '@anypdf/jobs/workers/qpdf?worker&url';
 * createModuleWorker(qpdfWorkerUrl, 'qpdf');
 * ```
 */
import { createQpdfEngine } from '@anypdf/engine-qpdf';
import { createQpdfHandlers, loadQpdfRuntime, type QpdfWorkerConfig } from '../engines/qpdf';
import { exposeJobWorker } from '../worker';

exposeJobWorker(async (config: QpdfWorkerConfig) => {
  const engine = await createQpdfEngine({ load: () => loadQpdfRuntime(config) });
  return createQpdfHandlers(engine.roles.structure);
});
