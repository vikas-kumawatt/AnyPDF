import { readFile } from 'node:fs/promises';
import {
  createNodePdfiumEngine,
  pdfiumBuildAvailable,
  PDFIUM_MISSING_MESSAGE,
} from '@anypdf/engine-pdfium/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { JobScheduler } from '../scheduler';
import { createFakeWorker } from '../testing/fake-worker';
import { createPdfiumHandlers, type DocumentRef, type PdfiumHandlers } from './pdfium';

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
});
