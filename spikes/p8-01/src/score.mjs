// P8-01 spike (d): DOCX -> PDF fidelity of the LibreOffice WASM build, scored with the P0-07
// bench metrics. For each DOCX of the corpus:
//   - text of the WASM PDF (PDFium) vs the corpus truth: CER, WER, reading order;
//   - the same for the native LibreOffice reference (src/native-ref.sh), for scale;
//   - SSIM of every page, WASM vs native, rendered by PDFium at 100 DPI (when page counts match).
// Inputs: .cache/wasm/<name>.pdf (written by run-browser.mjs), .cache/native/<name>.pdf.
// Writes results/fidelity.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ssim, toGray } from '../../../bench/src/metrics/image.ts';
import { cer, readingOrder, wer } from '../../../bench/src/metrics/text.ts';
import { Pdfium } from '../../p0-03/src/pdfium.mjs';

const SPIKE = fileURLToPath(new URL('..', import.meta.url));
const REPO = join(SPIKE, '..', '..');
const create = (await import(join(REPO, 'wasm/dist/pdfium/embedpdf.node.js'))).default;
const p = new Pdfium(await create());
const stripControls = (s) => s.replace(/[\u0000-\u0008\u000b-\u001f]/g, '');

const manifest = JSON.parse(readFileSync(join(REPO, 'bench/corpus/manifest.json'), 'utf8'));
const docx = manifest.entries.filter((e) => e.file.endsWith('.docx'));

function read(path) {
  if (!existsSync(path)) return null;
  const h = p.open(new Uint8Array(readFileSync(path)));
  if (!h.ok) return { error: h.error };
  const text = [];
  const gray = [];
  for (let i = 0; i < h.pages; i++) {
    text.push(stripControls((p.text(h, i, { boxes: false })?.text ?? '').replace(/\r\n/g, '\n')));
    const r = p.render(h, i, 100 / 72);
    gray.push(r.ok ? toGray(r.w, r.h, new Uint8Array(r.rgba.buffer), 4) : null);
  }
  p.close(h);
  return { pages: h.pages, text, gray };
}

const rows = [];
for (const e of docx) {
  const name = basename(e.file, '.docx');
  const truth = JSON.parse(readFileSync(join(REPO, 'bench/corpus/truth', `${e.id}.json`), 'utf8'));
  const ref = truth.pages.join('\n');
  const score = (d) =>
    d && !d.error
      ? {
          pages: d.pages,
          cer: cer(ref, d.text.join('\n')),
          wer: wer(ref, d.text.join('\n')),
          readingOrder: readingOrder(ref, d.text.join('\n')),
        }
      : { error: d?.error ?? 'missing' };
  const w = read(join(SPIKE, '.cache/wasm', `${name}.pdf`));
  const n = read(join(SPIKE, '.cache/native', `${name}.pdf`));
  const row = { id: e.id, wasm: score(w), native: score(n) };
  if (w?.gray && n?.gray && w.pages === n.pages) {
    row.ssimVsNative = w.gray.map((g, i) =>
      g && n.gray[i] && g.w === n.gray[i].w && g.h === n.gray[i].h
        ? +ssim(g, n.gray[i]).toFixed(4)
        : null,
    );
  } else if (w?.gray && n?.gray) {
    row.ssimVsNative = null;
    row.note = `page count differs: wasm ${w.pages}, native ${n.pages}`;
  }
  rows.push(row);
  console.log(e.id, JSON.stringify(row));
}
writeFileSync(
  join(SPIKE, 'results', 'fidelity.json'),
  JSON.stringify({ measured: new Date().toISOString(), label: 'Measured', rows }, null, 1) + '\n',
);
