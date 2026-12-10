// P0-03 bench adapter: vendored PDFium WASM (@embedpdf/engine-runtime-wasm32 3.6.0), open and
// extract-text. `RAW=1` keeps PDFium's raw text (no control-character filter).
import process from 'node:process';
import type { Adapter, TaskOutput } from '../../../bench/src/harness/types.ts';
// @ts-expect-error untyped spike module
import { Pdfium } from '../src/pdfium.mjs';
import { PDFIUM_DIST, classify, stripControls } from './common.ts';

const create = (
  (await import(`${PDFIUM_DIST}embedpdf.node.js`)) as { default: () => Promise<unknown> }
).default;
const raw = process.env['RAW'] === '1';
let p = new Pdfium(await create());

const adapter: Adapter = {
  name: raw ? 'pdfium-raw' : 'pdfium',
  version: '@embedpdf/engine-runtime-wasm32 3.6.0',
  description: raw
    ? 'PDFium WASM, FPDFText_GetText unfiltered'
    : 'PDFium WASM, FPDFText_GetText with C0 controls (unmapped CIDs) removed',
  tasks: ['open', 'extract-text'],
  run(task, { bytes, password }): TaskOutput {
    let h;
    try {
      h = p.open(bytes, password);
    } catch (e) {
      // A WASM trap leaves the module unusable: recreate it (counts as a crash in the report).
      void create().then((m) => (p = new Pdfium(m)));
      throw e;
    }
    if (!h.ok) {
      return task === 'open'
        ? { kind: 'open', ok: false, errorClass: classify(bytes, h.error) }
        : { kind: 'unsupported', reason: `open failed: ${h.error}` };
    }
    try {
      if (task === 'open') return { kind: 'open', ok: true, pages: h.pages };
      const pages: string[] = [];
      for (let i = 0; i < h.pages; i++) {
        const t = p.text(h, i, { boxes: false });
        const s = (t?.text ?? '').replace(/\r\n/g, '\n');
        pages.push(raw ? s : stripControls(s));
      }
      return { kind: 'text', pages };
    } finally {
      p.close(h);
    }
  },
};
export default adapter;
