/**
 * P1-10 acceptance: "renders the corpus with no crashes". Every PDF in bench/corpus/manifest.json
 * that is on disk (the large on-demand files only if built) is opened with its user password, and
 * every page is measured, rendered and has its text extracted. A file may fail only as the manifest
 * expects, with the matching EngineError code, or as a known PDFium limitation listed below.
 *
 * WASM runs synchronously, so a hang cannot be interrupted in-process: it would stall the run until
 * the CI job times out (a failure, not a silent pass). Each file must also finish within
 * {@link FILE_BUDGET_MS}, which catches near-hangs.
 */
import { EngineError, type EngineErrorCode } from '@anypdf/engine-api';
import { expectEngineError } from '@anypdf/engine-api/contract';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PdfiumEngine } from './engine';
import { createNodePdfiumEngine, pdfiumBuildAvailable } from './testing';

/** Narrows an optional role or value, failing the test if it is missing. */
function need<T>(value: T | undefined, what = 'value'): T {
  if (value === undefined) throw new Error(`missing ${what}`);
  return value;
}

const CORPUS = new URL('../../../bench/corpus/', import.meta.url);
const FILE_BUDGET_MS = 10_000;
/** Render scale for the sweep: 0.5 (36 DPI) checks the drawing code without spending minutes. */
const SCALE = 0.5;

interface Entry {
  readonly id: string;
  readonly file: string;
  readonly format: string;
  readonly expect?: {
    readonly opens?: boolean;
    readonly errorClass?: string;
    readonly userPassword?: string;
    readonly pages?: number;
  };
}

/** Manifest error classes → the code the loader must give for a file that must not open. */
const EXPECTED_CODES: Record<string, readonly EngineErrorCode[]> = {
  'not-pdf': ['not-a-pdf'],
  damaged: ['damaged-file'],
  unsupported: ['unsupported-feature'],
};

/**
 * Files the manifest expects to open that PDFium cannot open, with the code it gives.
 * `damaged-garbage-before-header`: 1 KiB of junk before the header (manifest). PDFium gives a
 * format error; pdf.js and qpdf recover it (P0-03 §2 row 5). The others have no usable header, cross-reference table or
 * trailer. The repair path for all four is StructureOps (qpdf, P1-12), then open the repaired bytes.
 */
const KNOWN_OPEN_FAILURES: Readonly<Record<string, EngineErrorCode>> = {
  'damaged-garbage-before-header': 'damaged-file',
  'damaged-no-header': 'damaged-file',
  'damaged-objects-only-no-structure': 'damaged-file',
  'damaged-truncated-half': 'damaged-file',
};

/**
 * Pages PDFium cannot load in files that open: the page object is missing, or /Count is larger
 * than the page tree. They must reject with `damaged-file` while the other pages work.
 */
const KNOWN_BAD_PAGES: Readonly<Record<string, readonly number[]>> = {
  'damaged-missing-page-object': [1],
  // /Count says 10, the tree has 3 pages (manifest description): PDFium reports 10.
  'damaged-page-count-wrong': [3, 4, 5, 6, 7, 8, 9],
};

const manifest = JSON.parse(await readFile(new URL('manifest.json', CORPUS), 'utf8')) as {
  entries: Entry[];
};
const pdfs = manifest.entries.filter(
  (e) => e.format === 'pdf' && existsSync(new URL(`files/${e.file}`, CORPUS)),
);

describe.skipIf(!pdfiumBuildAvailable())('pdfium corpus sweep', () => {
  let engine: PdfiumEngine;
  const outcomes = {
    opened: 0,
    refused: 0,
    pages: 0,
    badPages: 0,
    capped: 0,
    slowestMs: 0,
    slowest: '',
  };

  beforeAll(async () => {
    engine = await createNodePdfiumEngine();
  });
  afterAll(async () => {
    await engine.dispose();
  });

  it('covers the committed corpus', () => {
    expect(pdfs.length).toBeGreaterThanOrEqual(150);
  });

  it.each(pdfs.map((e) => [e.id, e] as const))('%s', async (_id, entry) => {
    const started = performance.now();
    const loader = need(engine.roles.loader);
    const renderer = need(engine.roles.renderer);
    const text = need(engine.roles.text);
    const bytes = new Uint8Array(await readFile(new URL(`files/${entry.file}`, CORPUS)));
    const password = entry.expect?.userPassword;
    const opening = loader.open(bytes, password ? { password } : {});
    const known = KNOWN_OPEN_FAILURES[entry.id];

    if (entry.expect?.opens === false || known !== undefined) {
      const error = await opening.then(
        () => undefined,
        (e: unknown) => e,
      );
      expect(error, `${entry.id} should not open`).toBeInstanceOf(EngineError);
      const allowed =
        known === undefined ? EXPECTED_CODES[entry.expect?.errorClass ?? ''] : [known];
      expect(allowed, `${entry.id}: ${(error as EngineError).message}`).toContain(
        (error as EngineError).code,
      );
      outcomes.refused++;
      return;
    }

    const handle = await opening;
    try {
      outcomes.opened++;
      if (entry.expect?.pages !== undefined) expect(handle.pageCount).toBe(entry.expect.pages);
      const infos = await loader.pageInfos(handle);
      expect(infos).toHaveLength(handle.pageCount);
      const badPages = KNOWN_BAD_PAGES[entry.id] ?? [];
      for (const info of infos) {
        if (badPages.includes(info.index)) {
          await expectEngineError(
            renderer.renderPage(handle, info.index, { scale: SCALE }),
            'damaged-file',
          );
          await expectEngineError(text.pageText(handle, info.index), 'damaged-file');
          outcomes.badPages++;
          continue;
        }
        // A page too large for the pixel cap is drawn at the largest scale under it, as a viewer would.
        const pixels = info.width * info.height * SCALE * SCALE;
        const scale =
          pixels > renderer.capabilities.maxPixels
            ? Math.sqrt(renderer.capabilities.maxPixels / (info.width * info.height)) * 0.99
            : SCALE;
        if (scale !== SCALE) {
          await expectEngineError(
            renderer.renderPage(handle, info.index, { scale: SCALE }),
            'limit-exceeded',
          );
          outcomes.capped++;
        }
        const image = await renderer.renderPage(handle, info.index, { scale });
        expect(image.data.length).toBe(image.stride * image.height);
        const page = await text.pageText(handle, info.index);
        // eslint-disable-next-line no-control-regex -- C0 controls must never reach the text layer
        expect(page.text).not.toMatch(/[\u0000-\u0008\u000b-\u001f]/);
        outcomes.pages++;
      }
    } finally {
      await loader.close(handle);
    }
    const ms = performance.now() - started;
    if (ms > outcomes.slowestMs) Object.assign(outcomes, { slowestMs: ms, slowest: entry.id });
    expect(ms, `${entry.id} took ${ms.toFixed(0)} ms`).toBeLessThan(FILE_BUDGET_MS);
  });

  it('summary', () => {
    console.info(
      `pdfium corpus sweep: ${String(outcomes.opened)} opened, ${String(outcomes.refused)} refused as expected, ` +
        `${String(outcomes.pages)} pages rendered and extracted (${String(outcomes.capped)} at the pixel cap), ` +
        `${String(outcomes.badPages)} unloadable pages rejected; slowest ${outcomes.slowest} ` +
        `${outcomes.slowestMs.toFixed(0)} ms`,
    );
    expect(outcomes.opened + outcomes.refused).toBe(pdfs.length);
    expect(outcomes.badPages).toBe(Object.values(KNOWN_BAD_PAGES).flat().length);
  });
});
