/**
 * Test-only helpers: load the vendored PDFium build from `wasm/dist/pdfium/` in Node. Never import
 * from product code (uses `node:fs`). Build the WASM first with `pnpm wasm:build pdfium` (vendored:
 * downloads the pinned npm tarball and checks its sha256, no Docker) or `pnpm wasm:fetch pdfium`.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createPdfiumEngine, type PdfiumEngine, type PdfiumEngineOptions } from '../engine';
import type { PdfiumModule, PdfiumModuleFactory } from '../module';

/** `wasm/dist/pdfium/` in this repository. */
export const PDFIUM_DIST = new URL('../../../../wasm/dist/pdfium/', import.meta.url);

/** True if the PDFium build is present in `wasm/dist/pdfium/`. */
export function pdfiumBuildAvailable(): boolean {
  return (
    existsSync(new URL('embedpdf.node.js', PDFIUM_DIST)) &&
    existsSync(new URL('embedpdf.wasm', PDFIUM_DIST))
  );
}

export const PDFIUM_MISSING_MESSAGE =
  'The PDFium WASM build is missing: run `pnpm wasm:build pdfium` (or `pnpm wasm:fetch pdfium`).';

/** Instantiates the Node glue with the `.wasm` bytes read from disk. */
export async function instantiatePdfiumForNode(): Promise<PdfiumModule> {
  if (!pdfiumBuildAvailable()) throw new Error(PDFIUM_MISSING_MESSAGE);
  const glue = (await import(
    pathToFileURL(new URL('embedpdf.node.js', PDFIUM_DIST).pathname).href
  )) as {
    default: PdfiumModuleFactory;
  };
  const wasmBinary = await readFile(new URL('embedpdf.wasm', PDFIUM_DIST));
  return glue.default({ wasmBinary });
}

/** A PDFium adapter on the Node build. */
export function createNodePdfiumEngine(
  options: Omit<PdfiumEngineOptions, 'instantiate'> = {},
): Promise<PdfiumEngine> {
  return createPdfiumEngine({ ...options, instantiate: instantiatePdfiumForNode });
}
