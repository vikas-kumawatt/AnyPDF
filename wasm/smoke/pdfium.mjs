// @ts-check
// Smoke test for the vendored PDFium build: open a synthetic one-page PDF from memory and count
// its pages through the C API.
import { check, instantiate, tinyPdf } from './lib.mjs';

/**
 * @typedef {{
 *   HEAPU8: Uint8Array,
 *   _malloc(size: number): number, _free(ptr: number): void,
 *   _FPDF_InitLibrary(): void, _FPDF_DestroyLibrary(): void, _FPDF_GetLastError(): number,
 *   _FPDF_LoadMemDocument(ptr: number, size: number, password: number): number,
 *   _FPDF_GetPageCount(doc: number): number, _FPDF_CloseDocument(doc: number): void,
 * }} PdfiumModule
 */
const pdfium = /** @type {PdfiumModule} */ (await instantiate('embedpdf.node.js'));
pdfium._FPDF_InitLibrary();
const pdf = tinyPdf('AnyPDF smoke test');
const ptr = pdfium._malloc(pdf.length);
pdfium.HEAPU8.set(pdf, ptr);
const doc = pdfium._FPDF_LoadMemDocument(ptr, pdf.length, 0);
check(doc !== 0, `document loads (FPDF_GetLastError ${String(pdfium._FPDF_GetLastError())})`);
const pages = pdfium._FPDF_GetPageCount(doc);
check(pages === 1, `1 page (got ${String(pages)})`);
pdfium._FPDF_CloseDocument(doc);
pdfium._free(ptr);
pdfium._FPDF_DestroyLibrary();
console.log('pdfium smoke: ok');
