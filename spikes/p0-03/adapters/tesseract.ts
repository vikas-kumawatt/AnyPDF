// P0-03(e) bench adapter: tesseract.js 7.0.0 (core 6.1.2) with self-hosted tessdata_fast
// (commit 87416418), LSTM only. Scans are rasterised with PDFium at the scan's native DPI so the
// word boxes share the truth's pixel space. Never uses the default CDN paths.
import process from 'node:process';
import { createWorker, OEM } from 'tesseract.js';
import type { Adapter, TaskOutput } from '../../../bench/src/harness/types.ts';
// @ts-expect-error untyped spike module
import { Pdfium } from '../src/pdfium.mjs';
import { PDFIUM_DIST, SPIKE_DIR } from './common.ts';

const LANGS: Record<string, string> = {
  en: 'eng',
  de: 'deu',
  es: 'spa',
  fr: 'fra',
  'pt-BR': 'por',
  ru: 'rus',
  ar: 'ara',
  he: 'heb',
  hi: 'hin',
  ja: 'jpn',
  ko: 'kor',
  'zh-Hans': 'chi_sim',
};
const create = (
  (await import(`${PDFIUM_DIST}embedpdf.node.js`)) as { default: () => Promise<unknown> }
).default;
const p = new Pdfium(await create());
const workers = new Map<string, Awaited<ReturnType<typeof createWorker>>>();
export const timings: {
  id: string;
  lang: string;
  pages: number;
  ocrMs: number;
  rasterMs: number;
}[] = [];

async function workerFor(lang: string) {
  let w = workers.get(lang);
  if (!w) {
    w = await createWorker(lang, OEM.LSTM_ONLY, {
      langPath: `${SPIKE_DIR}.cache/tessdata_fast`,
      gzip: false,
      cacheMethod: 'none',
    });
    workers.set(lang, w);
  }
  return w;
}

/** Encodes RGBA as a binary PPM, which Leptonica reads without image libraries. */
function ppm(w: number, h: number, rgba: Uint8ClampedArray): Buffer {
  const head = Buffer.from(`P6\n${w} ${h}\n255\n`);
  const body = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    body[i * 3] = rgba[i * 4] ?? 0;
    body[i * 3 + 1] = rgba[i * 4 + 1] ?? 0;
    body[i * 3 + 2] = rgba[i * 4 + 2] ?? 0;
  }
  return Buffer.concat([head, body]);
}

const adapter: Adapter = {
  name: 'tesseract.js',
  version: 'tesseract.js 7.0.0, core 6.1.2, tessdata_fast 87416418',
  description: 'tesseract.js LSTM, PDFium rasterisation at the scan DPI',
  tasks: ['ocr'],
  async run(_task, { entry, bytes }): Promise<TaskOutput> {
    const lang = (entry.lang ?? ['en']).map((l) => LANGS[l] ?? 'eng').join('+');
    const dpi = Number(entry.tags.find((t) => /^\d+-dpi$/.test(t))?.split('-')[0] ?? 300);
    const w = await workerFor(lang);
    const h = p.open(bytes);
    if (!h.ok) return { kind: 'unsupported', reason: h.error };
    const pages: string[] = [];
    const words: { text: string; box: [number, number, number, number] }[][] = [];
    let ocrMs = 0;
    let rasterMs = 0;
    for (let i = 0; i < h.pages; i++) {
      const t0 = performance.now();
      const r = p.render(h, i, dpi / 72);
      const img = ppm(r.w, r.h, r.rgba);
      const t1 = performance.now();
      const { data } = await w.recognize(img, {}, { text: true, blocks: true });
      ocrMs += performance.now() - t1;
      rasterMs += t1 - t0;
      pages.push(data.text);
      const ws: { text: string; box: [number, number, number, number] }[] = [];
      for (const b of data.blocks ?? [])
        for (const para of b.paragraphs)
          for (const line of para.lines)
            for (const wd of line.words)
              ws.push({ text: wd.text, box: [wd.bbox.x0, wd.bbox.y0, wd.bbox.x1, wd.bbox.y1] });
      words.push(ws);
    }
    p.close(h);
    timings.push({ id: entry.id, lang, pages: h.pages, ocrMs, rasterMs });
    if (process.env['OCR_TIMINGS'])
      process.stderr.write(`${entry.id} ${lang} ${(ocrMs / h.pages).toFixed(0)} ms/page\n`);
    return { kind: 'text', pages, words };
  },
  async close() {
    for (const w of workers.values()) await w.terminate();
  },
};
export default adapter;
