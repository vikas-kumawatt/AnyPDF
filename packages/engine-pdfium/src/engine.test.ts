/**
 * PDFium-specific checks beyond the shared contract: geometry against the rendered ink, regions,
 * byte order, form drawing, passwords across the encrypted set, font info, the pixel hand-off and
 * the crashed state. Corpus files only (synthetic, no personal data).
 */
import { EngineError, type PdfHandle, type RawImage, type Rect } from '@anypdf/engine-api';
import { expectEngineError, FIXTURES, readFixture } from '@anypdf/engine-api/contract';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPdfiumEngine, type PdfiumEngine } from './engine';
import {
  createNodePdfiumEngine,
  instantiatePdfiumForNode,
  PDFIUM_MISSING_MESSAGE,
  pdfiumBuildAvailable,
} from './testing';

/** Narrows an optional role or value, failing the test if it is missing. */
function need<T>(value: T | undefined, what = 'value'): T {
  if (value === undefined) throw new Error(`missing ${what}`);
  return value;
}

const CORPUS = new URL('../../../bench/corpus/', import.meta.url);
const corpusFile = async (file: string): Promise<Uint8Array> =>
  new Uint8Array(await readFile(new URL(`files/${file}`, CORPUS)));

/** Bounding box (in pixels) of pixels that are not near-white. */
function inkBox(image: RawImage): Rect | undefined {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const o = y * image.stride + x * 4;
      const d = image.data;
      if ((d[o] ?? 255) < 200 || (d[o + 1] ?? 255) < 200 || (d[o + 2] ?? 255) < 200) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x + 1);
        y1 = Math.max(y1, y + 1);
      }
    }
  }
  return x0 === Infinity ? undefined : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function contains(outer: Rect, inner: Rect, tolerance: number): boolean {
  return (
    inner.x >= outer.x - tolerance &&
    inner.y >= outer.y - tolerance &&
    inner.x + inner.width <= outer.x + outer.width + tolerance &&
    inner.y + inner.height <= outer.y + outer.height + tolerance
  );
}

describe.skipIf(!pdfiumBuildAvailable())('pdfium adapter', () => {
  let engine: PdfiumEngine;
  const loader = () => need(engine.roles.loader);
  const renderer = () => need(engine.roles.renderer);
  const text = () => need(engine.roles.text);

  async function withOpen<T>(
    bytes: Uint8Array,
    body: (h: PdfHandle) => Promise<T>,
    password?: string,
  ): Promise<T> {
    const handle = await loader().open(bytes, password === undefined ? {} : { password });
    try {
      return await body(handle);
    } finally {
      await loader().close(handle);
    }
  }

  beforeAll(async () => {
    engine = await createNodePdfiumEngine();
  });
  afterAll(async () => {
    await engine.dispose();
  });

  it('summarises page content: scans, OCR layers, text and photos (P1-14)', async () => {
    const content = (file: string, page = 0) =>
      corpusFile(file).then((bytes) => withOpen(bytes, (h) => engine.pageContent(h, page)));
    const scan = await content('scanned/en-clean-300-bw.pdf');
    expect(scan).toMatchObject({ textChars: 0, images: 1, paths: 0 });
    expect(scan.imageCoverage).toBeGreaterThan(0.95);
    // The same kind of scan with an invisible OCR text layer.
    const ocrd = await content('scanned/en-already-ocrd.pdf');
    expect(ocrd.textChars).toBeGreaterThan(500);
    expect(ocrd.imageCoverage).toBeGreaterThan(0.95);
    const text = await content('text/report-en-1p.pdf');
    expect(text).toMatchObject({ images: 0, imageCoverage: 0 });
    expect(text.textChars).toBeGreaterThan(100);
    // A photo placed on a page takes about a third of it.
    const photo = await content('images-in-pdf/flate-photo-rgb.pdf');
    expect(photo.images).toBe(1);
    expect(photo.imageCoverage).toBeGreaterThan(0.2);
    expect(photo.imageCoverage).toBeLessThan(0.5);
    await expectEngineError(content('text/report-en-1p.pdf', 99), 'invalid-argument');
  });

  it('puts the text boxes on the rendered ink for every /Rotate', async () => {
    const bytes = await readFixture(FIXTURES.rotated);
    await withOpen(bytes, async (h) => {
      for (const index of [0, 1, 2, 3, 4]) {
        const page = await text().pageText(h, index);
        expect(page.runs.length, `page ${String(index)}`).toBeGreaterThan(0);
        const runs = page.runs.map((r) => r.box);
        const union = runs.reduce((a, b) => ({
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          width: Math.max(a.x + a.width, b.x + b.width) - Math.min(a.x, b.x),
          height: Math.max(a.y + a.height, b.y + b.height) - Math.min(a.y, b.y),
        }));
        const ink = inkBox(await renderer().renderPage(h, index, { scale: 1 }));
        expect(ink, `ink on page ${String(index)}`).toBeDefined();
        // The ink lies inside the loose (line-height) boxes, and fills most of them.
        expect(
          contains(union, need(ink), 2),
          `page ${String(index)}: ${JSON.stringify({ union, ink })}`,
        ).toBe(true);
        expect(need(ink).width * need(ink).height).toBeGreaterThan(
          0.3 * union.width * union.height,
        );
      }
    });
  });

  it('renders a region exactly as the same crop of the whole page', async () => {
    await withOpen(await readFixture(FIXTURES.rotated), async (h) => {
      const scale = 2;
      const full = await renderer().renderPage(h, 1, { scale });
      const region = { x: 100, y: 50, width: 300, height: 200 };
      const part = await renderer().renderPage(h, 1, { scale, region });
      let different = 0;
      for (let y = 0; y < part.height; y++) {
        for (let x = 0; x < part.width; x++) {
          const a = y * part.stride + x * 4;
          const b = (y + region.y * scale) * full.stride + (x + region.x * scale) * 4;
          for (let c = 0; c < 4; c++) if (part.data[a + c] !== full.data[b + c]) different++;
        }
      }
      expect(different).toBe(0);
    });
  });

  it('writes RGBA, not BGRA, for the background and the ink', async () => {
    await withOpen(await readFixture(FIXTURES.blank), async (h) => {
      const image = await renderer().renderPage(h, 1, {
        scale: 0.1,
        background: { r: 200, g: 100, b: 10, a: 255 },
      });
      expect(Array.from(image.data.subarray(0, 4))).toEqual([200, 100, 10, 255]);
      const clear = await renderer().renderPage(h, 0, {
        scale: 0.5,
        background: { r: 0, g: 0, b: 0, a: 0 },
      });
      let opaque = 0;
      for (let i = 3; i < clear.data.length; i += 4) if ((clear.data[i] ?? 0) > 0) opaque++;
      expect(opaque, 'text is drawn on a transparent page').toBeGreaterThan(0);
      expect(opaque).toBeLessThan(clear.width * clear.height);
    });
  });

  it('hands off pixels in a buffer of their own that can be transferred', async () => {
    await withOpen(await readFixture(FIXTURES.report), async (h) => {
      const image = await renderer().renderPage(h, 0, { scale: 1 });
      expect(image.data.byteOffset).toBe(0);
      expect(image.data.buffer.byteLength).toBe(image.stride * image.height);
      const moved = structuredClone(image.data, { transfer: [image.data.buffer] });
      expect(image.data.byteLength, 'detached after transfer').toBe(0);
      expect(moved.byteLength).toBe(image.stride * image.height);
      // The engine keeps working: nothing it owns was transferred.
      expect((await renderer().renderPage(h, 0, { scale: 0.5 })).width).toBeGreaterThan(0);
    });
  });

  it('draws NeedAppearances field values through the form-fill environment', async () => {
    await withOpen(await corpusFile('forms/acroform-need-appearances.pdf'), async (h) => {
      const withForms = await renderer().renderPage(h, 0, { scale: 1 });
      const without = await renderer().renderPage(h, 0, { scale: 1, forms: false });
      let differ = 0;
      for (let i = 0; i < withForms.data.length; i++) {
        if (withForms.data[i] !== without.data[i]) differ++;
      }
      expect(differ, 'field values change the render').toBeGreaterThan(0);
    });
  });

  it('opens every encrypted corpus file with its user and owner passwords', async () => {
    const manifest = JSON.parse(await readFile(new URL('manifest.json', CORPUS), 'utf8')) as {
      entries: {
        id: string;
        file: string;
        expect?: {
          encrypted?: boolean;
          opens?: boolean;
          userPassword?: string;
          ownerPassword?: string;
          pages?: number;
        };
      }[];
    };
    const encrypted = manifest.entries.filter((e) => e.expect?.encrypted === true);
    expect(encrypted.length).toBeGreaterThanOrEqual(10);
    for (const entry of encrypted) {
      const bytes = await corpusFile(entry.file);
      const exp = entry.expect ?? {};
      if (exp.opens === false) {
        await expectEngineError(loader().open(bytes), 'unsupported-feature');
        continue;
      }
      for (const password of [exp.userPassword, exp.ownerPassword]) {
        if (password === undefined) continue;
        const handle = await withOpen(
          bytes,
          (h) => Promise.resolve(h),
          password === '' ? undefined : password,
        );
        expect(
          handle,
          `${entry.id} with ${password === exp.userPassword ? 'user' : 'owner'} password`,
        ).toMatchObject({
          encrypted: true,
          pageCount: exp.pages ?? 1,
        });
      }
      if (exp.userPassword !== '') {
        await expectEngineError(loader().open(bytes, { password: 'wrong' }), 'wrong-password');
      }
    }
  });

  it('reports font names without the subset tag, and font sizes', async () => {
    const page = await withOpen(await readFixture(FIXTURES.report), (h) => text().pageText(h, 0));
    const first = page.runs[0];
    expect(first?.fontName).toMatch(/^Noto/);
    expect(first?.fontSize).toBeGreaterThan(0);
    for (const run of page.runs) expect(run.fontName ?? '').not.toMatch(/^[A-Z]{6}\+/);
  });

  it('marks Arabic and Hebrew runs right-to-left', async () => {
    for (const file of ['multilingual/ar.pdf', 'multilingual/he.pdf']) {
      const page = await withOpen(await corpusFile(file), (h) => text().pageText(h, 0));
      expect(
        page.runs.some((r) => r.direction === 'rtl'),
        file,
      ).toBe(true);
    }
  });

  it('reads the outline: nesting, titles, explicit and named destinations', async () => {
    const doc = await loader().open(await corpusFile('structure/outline-named-dests.pdf'));
    const outline = need(await loader().outline?.(doc), 'outline');
    expect(outline.map((i) => [i.title, i.pageIndex])).toEqual([
      ['Chapter 1 (named destination)', 0],
      ['Chapter 2 (named destination)', 1],
      ['Chapter 3 (named destination)', 2],
    ]);
    expect(outline[1]?.children.map((i) => [i.title, i.pageIndex])).toEqual([
      ['Chapter 2.1', 2],
      ['Chapter 2.2', 3],
    ]);
    await loader().close(doc);
    const plain = await loader().open(await readFixture(FIXTURES.report));
    expect(await loader().outline?.(plain)).toEqual([]);
    await loader().close(plain);
  });

  it('flags pages it cannot load as damaged and keeps the others', async () => {
    const doc = await loader().open(await corpusFile('damaged/page-count-wrong.pdf'));
    const infos = await loader().pageInfos(doc);
    expect(infos.filter((p) => p.damaged).map((p) => p.index)).toEqual([3, 4, 5, 6, 7, 8, 9]);
    expect(infos.slice(0, 3).every((p) => p.damaged === undefined)).toBe(true);
    await expectEngineError(
      need(engine.roles.renderer).renderPage(doc, 3, { scale: 0.5 }),
      'damaged-file',
    );
    await loader().close(doc);
  });

  it('rejects everything with engine-crashed after a WASM trap', async () => {
    const real = await instantiatePdfiumForNode();
    const trapping = new Proxy(real, {
      get(target, key, receiver) {
        if (key === '_FPDF_RenderPageBitmap') {
          return () => {
            throw new WebAssembly.RuntimeError('unreachable');
          };
        }
        const value: unknown = Reflect.get(target, key, receiver);
        return typeof value === 'function'
          ? (value as (...a: unknown[]) => unknown).bind(target)
          : value;
      },
    });
    const crashing = await createPdfiumEngine({ instantiate: () => Promise.resolve(trapping) });
    const handle = await need(crashing.roles.loader).open(await readFixture(FIXTURES.report));
    await expectEngineError(
      need(crashing.roles.renderer).renderPage(handle, 0, { scale: 1 }),
      'engine-crashed',
    );
    await expectEngineError(need(crashing.roles.loader).pageInfos(handle), 'engine-crashed');
    await need(crashing.roles.loader).close(handle);
    await crashing.dispose();
  });

  it('reports a module that fails to load as engine-unavailable', async () => {
    const error = await createPdfiumEngine({
      instantiate: () => Promise.reject(new Error('no wasm')),
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EngineError);
    expect((error as EngineError).code).toBe('engine-unavailable');
  });

  it('rejects an empty fallback font, and calls after dispose', async () => {
    const other = await createNodePdfiumEngine();
    await expectEngineError(other.registerFallbackFont(new Uint8Array()), 'invalid-argument');
    await other.dispose();
    await expectEngineError(
      need(other.roles.loader).open(await readFixture(FIXTURES.report)),
      'engine-unavailable',
    );
  });
});

describe.skipIf(pdfiumBuildAvailable() || process.env['CI'] !== 'true')('pdfium build', () => {
  it('is present in CI', () => {
    throw new Error(PDFIUM_MISSING_MESSAGE);
  });
});
