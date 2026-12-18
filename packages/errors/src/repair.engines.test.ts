/**
 * The repair flow on the real engines: PDFium (the product loader) rejects a damaged corpus file,
 * qpdf repairs a copy, PDFium opens the copy (still-open.md "PDFium: open what it can't through
 * qpdf repair"). Needs both WASM builds (`pnpm wasm:build pdfium`, `pnpm wasm:build qpdf`); skips
 * without them unless `ANYPDF_REQUIRE_WASM=1`. Synthetic corpus files only.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  isEngineError,
  type EngineAdapter,
  type Loader,
  type StructureOps,
} from '@anypdf/engine-api';
import { createNodePdfiumEngine, pdfiumBuildAvailable } from '@anypdf/engine-pdfium/testing';
import { createQpdfEngine, type QpdfModuleFactory } from '@anypdf/engine-qpdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeError } from './describe';
import { repairAndReopen } from './repair';

const QPDF_DIST = new URL('../../../wasm/dist/qpdf/', import.meta.url);
const CORPUS = new URL('../../../bench/corpus/files/damaged/', import.meta.url);
const available =
  pdfiumBuildAvailable() &&
  existsSync(new URL('qpdf.mjs', QPDF_DIST)) &&
  existsSync(new URL('qpdf.wasm', QPDF_DIST));
if (!available && process.env['ANYPDF_REQUIRE_WASM'] === '1')
  throw new Error('PDFium and qpdf WASM builds are required (ANYPDF_REQUIRE_WASM=1).');

async function loadQpdf() {
  const glue = (await import(
    pathToFileURL(fileURLToPath(new URL('qpdf.mjs', QPDF_DIST))).href
  )) as {
    default: QpdfModuleFactory;
  };
  const wasm = await WebAssembly.compile(await readFile(new URL('qpdf.wasm', QPDF_DIST)));
  return { factory: glue.default, wasm };
}

/** What the open flow ends with for each damaged file PDFium can't open on its own. */
const EXPECTED = {
  'garbage-before-header': { opens: true, pages: 3 },
  'objects-only-no-structure': { opens: true, pages: 3 },
  'no-header': { opens: false },
  'truncated-half': { opens: false },
} as const;

describe.runIf(available)('repairAndReopen with qpdf and PDFium', () => {
  let pdfium: EngineAdapter;
  let qpdf: EngineAdapter;
  let loader: Loader;
  let structure: StructureOps;

  beforeAll(async () => {
    pdfium = await createNodePdfiumEngine();
    qpdf = await createQpdfEngine({ load: loadQpdf });
    const { loader: l } = pdfium.roles;
    const { structure: st } = qpdf.roles;
    if (l === undefined || st === undefined) throw new Error('missing loader or structure role');
    loader = l;
    structure = st;
  });
  afterAll(async () => {
    await pdfium.dispose();
    await qpdf.dispose();
  });

  it.each(Object.entries(EXPECTED))('%s', async (id, expected) => {
    const bytes = new Uint8Array(await readFile(new URL(`${id}.pdf`, CORPUS)));
    const first = await loader.open(bytes).catch((e: unknown) => e);
    expect(isEngineError(first, 'damaged-file'), 'PDFium alone rejects it').toBe(true);
    expect(describeError(first).actions[0]).toBe('try-repair');

    const result = await repairAndReopen(bytes, {
      open: (s, o) => loader.open(s, o),
      repair: (s, o) => structure.repair(s, o),
    }).catch((e: unknown) => e);

    if (expected.opens) {
      if (result instanceof Error) throw result;
      const { handle, copy } = result as Awaited<ReturnType<typeof repairAndReopen<unknown>>>;
      expect(copy.changed).toBe(true);
      const pages = await loader.pageInfos(handle as never);
      expect(pages).toHaveLength(expected.pages);
      await loader.close(handle as never);
    } else {
      expect(describeError(result).errorClass).toBe('repair/failed');
    }
  });
});
