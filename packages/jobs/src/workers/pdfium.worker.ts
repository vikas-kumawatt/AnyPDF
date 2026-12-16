/**
 * Worker entry for the PDFium pool. Bundle it with Vite and create it through the Trusted Types
 * policy (`createModuleWorker`):
 *
 * ```ts
 * import pdfiumWorkerUrl from '@anypdf/jobs/workers/pdfium?worker&url';
 * createModuleWorker(pdfiumWorkerUrl, 'pdfium');
 * ```
 *
 * The engine itself is not bundled: `init` gets the URLs of the glue and `.wasm` served under
 * `/engines/` (architecture §7) and loads them here.
 */
import { createPdfiumEngine } from '@anypdf/engine-pdfium';
import {
  createPdfiumHandlers,
  instantiatePdfium,
  type PdfiumWorkerConfig,
} from '../engines/pdfium';
import { exposeJobWorker } from '../worker';

exposeJobWorker(async (config: PdfiumWorkerConfig) => {
  const engine = await createPdfiumEngine({
    instantiate: () => instantiatePdfium(config),
    ...(config.maxPixels === undefined ? {} : { maxPixels: config.maxPixels }),
  });
  return createPdfiumHandlers(engine, config.maxOpenDocuments);
});
