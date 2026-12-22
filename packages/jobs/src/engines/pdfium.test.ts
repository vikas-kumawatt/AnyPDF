import { readFile } from 'node:fs/promises';
import {
  createNodePdfiumEngine,
  pdfiumBuildAvailable,
  PDFIUM_MISSING_MESSAGE,
} from '@anypdf/engine-pdfium/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { JobScheduler } from '../scheduler';
import { createFakeWorker } from '../testing/fake-worker';
import {
  createPdfiumHandlers,
  isImageOnlyPage,
  samplePages,
  type DocumentRef,
  type PdfiumHandlers,
} from './pdfium';

const CORPUS = new URL('../../../../bench/corpus/files/', import.meta.url);
const required = process.env['CI'] !== undefined || process.env['ANYPDF_REQUIRE_WASM'] === '1';
const available = pdfiumBuildAvailable();
if (!available && required) throw new Error(PDFIUM_MISSING_MESSAGE);

const corpus = async (file: string): Promise<Blob> =>
  new Blob([await readFile(new URL(file, CORPUS))], { type: 'application/pdf' });

describe.skipIf(!available)('PDFium jobs (Node build, MessagePort workers)', () => {
  const jobs = new JobScheduler<{ pdfium: PdfiumHandlers }>({
    pdfium: {
      size: 2,
      createWorker: () =>
        createFakeWorker(async () => createPdfiumHandlers(await createNodePdfiumEngine(), 2)),
    },
  });
  afterAll(() => {
    jobs.dispose();
  });

  it('opens, renders and reads text through the scheduler', async () => {
    const doc: DocumentRef = { key: 'text-1', source: await corpus('text/report-en-1p.pdf') };
    const opened = await jobs.run('pdfium', 'open', [doc], { affinity: doc.key });
    expect(opened.pageCount).toBeGreaterThan(0);
    expect(opened.pages).toHaveLength(opened.pageCount);
    const image = await jobs.run('pdfium', 'render', [doc, 0, { scale: 0.5 }], {
      affinity: doc.key,
    });
    expect(image.width).toBe(Math.round((opened.pages[0]?.width ?? 0) * 0.5));
    expect(image.data.byteLength).toBe(image.stride * image.height);
    const text = await jobs.run('pdfium', 'text', [doc, 0], { affinity: doc.key });
    expect(text.text.length).toBeGreaterThan(0);
  });

  it('reads the outline and flags unloadable pages', async () => {
    const doc: DocumentRef = {
      key: 'outline-1',
      source: await corpus('structure/outline-named-dests.pdf'),
    };
    const outline = await jobs.run('pdfium', 'outline', [doc], { affinity: doc.key });
    expect(outline.map((i) => i.pageIndex)).toEqual([0, 1, 2]);
    const damaged: DocumentRef = {
      key: 'damaged-1',
      source: await corpus('damaged/page-count-wrong.pdf'),
    };
    const opened = await jobs.run('pdfium', 'open', [damaged]);
    expect(opened.pages.filter((p) => p.damaged === true)).toHaveLength(7);
  });

  it('keeps the classified error code of the engine', async () => {
    const locked: DocumentRef = {
      key: 'enc-1',
      source: await corpus('encrypted/aes-256-user-password.pdf'),
    };
    await expect(jobs.run('pdfium', 'open', [locked])).rejects.toMatchObject({
      code: 'password-required',
    });
    const junk: DocumentRef = { key: 'junk', source: new Blob(['<html></html>']) };
    await expect(jobs.run('pdfium', 'open', [junk])).rejects.toMatchObject({ code: 'not-a-pdf' });
  });

  it('closes documents in every worker by broadcast', async () => {
    const doc: DocumentRef = { key: 'text-2', source: await corpus('text/report-en-1p.pdf') };
    await jobs.warm('pdfium');
    await Promise.all([jobs.run('pdfium', 'open', [doc]), jobs.run('pdfium', 'open', [doc])]);
    const closed = await jobs.broadcast('pdfium', 'close', ['text-2']);
    expect(closed.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(closed.some((r) => r.status === 'fulfilled' && r.value)).toBe(true);
  });

  // Smart drop's scan check (P1-14) on synthetic corpus files: scans with and without an OCR layer,
  // born-digital text, vector drawings, photos placed with text, a mixed file and locked files.
  const profile = async (file: string) =>
    jobs.run('pdfium', 'profile', [{ key: `profile-${file}`, source: await corpus(file) }]);

  it.each([
    ['scanned/en-clean-300-bw.pdf', 1, 1],
    ['scanned/en-colour-jpeg.pdf', 1, 1],
    ['scanned/en-camera-photo.pdf', 1, 1],
    ['scanned/ja-clean-300-bw.pdf', 1, 1],
    ['scanned/en-multipage-5.pdf', 5, 5],
    ['scanned/mixed-born-digital-and-scan.pdf', 3, 1],
    ['scanned/en-already-ocrd.pdf', 1, 0],
    ['text/report-en-1p.pdf', 1, 0],
    ['text/vector-graphics.pdf', undefined, 0],
    ['images-in-pdf/jpeg-photos-q95.pdf', undefined, undefined],
  ])('profiles %s (sampled %s, image-only %s)', async (file, sampled, imageOnly) => {
    const p = await profile(file);
    expect(p.sampled).toBe(Math.min(p.pageCount, 6));
    if (sampled !== undefined) expect(p.sampled).toBe(sampled);
    if (imageOnly !== undefined) expect(p.imageOnly).toBe(imageOnly);
    expect(p.encrypted).toBe(false);
  });

  it('profiles an owner-password file as encrypted and rejects a locked one', async () => {
    expect((await profile('encrypted/aes-256-owner-only-restricted.pdf')).encrypted).toBe(true);
    await expect(profile('encrypted/aes-256-user-password.pdf')).rejects.toMatchObject({
      code: 'password-required',
    });
  });
});

describe('scan heuristic', () => {
  it('needs images over half the page and no text layer', () => {
    const page = { textChars: 0, images: 1, imageCoverage: 0.98, paths: 0 };
    expect(isImageOnlyPage(page)).toBe(true);
    expect(isImageOnlyPage({ ...page, textChars: 1 })).toBe(false);
    expect(isImageOnlyPage({ ...page, imageCoverage: 0.3 })).toBe(false);
    expect(isImageOnlyPage({ ...page, images: 0, imageCoverage: 0, paths: 900 })).toBe(false);
  });

  it('samples the first pages, then spreads the rest to the last page', () => {
    expect(samplePages(0)).toEqual([]);
    expect(samplePages(4)).toEqual([0, 1, 2, 3]);
    expect(samplePages(10)).toEqual([0, 1, 2, 4, 7, 9]);
    expect(samplePages(1000)).toEqual([0, 1, 2, 334, 667, 999]);
  });
});
