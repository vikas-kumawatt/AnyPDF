/**
 * @anypdf/engine-pdfium: the PDFium adapter (P1-10, ADR-0002). Fills the `loader`, `renderer` and
 * `text` roles of @anypdf/engine-api.
 *
 * The WASM module is passed in (`instantiate`), so this package never fetches anything: in the
 * app, a worker (P1-08) loads the `embedpdf` glue and `.wasm` from the same-origin `/engines/` path
 * (architecture §7) and hands the factory here. Test-only entry point: `@anypdf/engine-pdfium/testing`.
 */
export {
  createPdfiumEngine,
  DEFAULT_MAX_PIXELS,
  PDFIUM_ENGINE_ID,
  PDFIUM_LICENCE,
  PDFIUM_VERSION,
  type PageContent,
  type PdfiumEngine,
  type PdfiumEngineOptions,
} from './engine';
export type { PdfiumModule, PdfiumModuleFactory, PdfiumModuleOptions } from './module';
