/**
 * The shared engine contract (P1-09) run against the PDFium adapter: loader, renderer and text.
 * Without the WASM build the suite is skipped locally and fails in CI (CI builds it first).
 */
import { describeEngineContract } from '@anypdf/engine-api/contract';
import { describe, it } from 'vitest';
import { createNodePdfiumEngine, PDFIUM_MISSING_MESSAGE, pdfiumBuildAvailable } from './testing';

if (pdfiumBuildAvailable()) {
  describeEngineContract({
    name: 'pdfium',
    roles: ['loader', 'renderer', 'text'],
    create: () => createNodePdfiumEngine(),
  });
} else {
  describe('engine contract: pdfium', () => {
    it.skipIf(process.env['CI'] !== 'true')('needs the PDFium build', () => {
      throw new Error(PDFIUM_MISSING_MESSAGE);
    });
  });
}
