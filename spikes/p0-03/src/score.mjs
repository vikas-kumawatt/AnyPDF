// P0-03(a): scores the pixels and text boxes that run-browser.mjs uploaded.
//   Row 4: SSIM and pixel diff of PDFium vs pdf.js at 150 DPI. Pages under 0.98 are also compared
//          with poppler's pdftoppm (local spot-check tool only, never a dependency: GPL) and a
//          side-by-side PNG is written to .cache/review/ for inspection by eye.
//   Row 7: IoU of pdf.js text-layer spans vs the union of PDFium char boxes for the same text.
// Writes results/fidelity.json and results/text-layer.json.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { pixelDiff, ssim, toGray } from '../../../bench/src/metrics/image.ts';
import { entry } from './files.mjs';

const SPIKE = fileURLToPath(new URL('..', import.meta.url));
const REPO = join(SPIKE, '..', '..');
const UP = join(SPIKE, '.cache/uploads');
const REVIEW = join(SPIKE, '.cache/review');
const browser = JSON.parse(readFileSync(join(SPIKE, 'results/browser.json'), 'utf8'));

function readRgba(path) {
  const buf = readFileSync(path);
  const nl = buf.indexOf(10);
  const [w, h] = buf.subarray(0, nl).toString().split(' ').map(Number);
  return toGray(w, h, new Uint8Array(buf.subarray(nl + 1)), 4);
}
function readPgm(path) {
  const buf = readFileSync(path);
  // P5\n<w> <h>\n255\n
  let o = 0;
  const tok = [];
  while (tok.length < 4) {
    while (buf[o] === 0x20 || buf[o] === 0x0a) o++;
    let s = '';
    while (buf[o] !== 0x20 && buf[o] !== 0x0a) s += String.fromCharCode(buf[o++]);
    tok.push(s);
  }
  o++;
  return { w: Number(tok[1]), h: Number(tok[2]), data: new Uint8Array(buf.subarray(o)) };
}
function crop(g, w, h) {
  if (g.w === w && g.h === h) return g;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) out.set(g.data.subarray(y * g.w, y * g.w + w), y * w);
  return { w, h, data: out };
}
function compare(a, b) {
  const w = Math.min(a.w, b.w);
  const h = Math.min(a.h, b.h);
  const A = crop(a, w, h);
  const B = crop(b, w, h);
  const d = pixelDiff(A, B, 32);
  return {
    ssim: ssim(A, B),
    diffPct: (100 * d.differing) / (w * h),
    sizeDelta: [a.w - b.w, a.h - b.h],
  };
}

// Grey PNG writer for the review images.
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function png(g) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(g.w, 0);
  ihdr.writeUInt32BE(g.h, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((g.w + 1) * g.h);
  for (let y = 0; y < g.h; y++) raw.set(g.data.subarray(y * g.w, (y + 1) * g.w), y * (g.w + 1) + 1);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
/** Three images side by side at half size: PDFium | pdf.js | poppler. */
function sideBySide(imgs) {
  const half = imgs.map((g) => {
    const w = g.w >> 1;
    const h = g.h >> 1;
    const d = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) d[y * w + x] = g.data[2 * y * g.w + 2 * x];
    return { w, h, data: d };
  });
  const W = half.reduce((s, g) => s + g.w + 8, 0);
  const H = Math.max(...half.map((g) => g.h));
  const out = new Uint8Array(W * H).fill(128);
  let x0 = 0;
  for (const g of half) {
    for (let y = 0; y < g.h; y++) out.set(g.data.subarray(y * g.w, (y + 1) * g.w), y * W + x0);
    x0 += g.w + 8;
  }
  return { w: W, h: H, data: out };
}

// ---- row 4 --------------------------------------------------------------------------------
rmSync(REVIEW, { recursive: true, force: true });
mkdirSync(REVIEW, { recursive: true });
const fidelity = [];
for (const row of browser.render ?? []) {
  const e = entry(row.id);
  const n = Math.max(row.pdfium150?.pages ?? 0, row.pdfjs150?.pages ?? 0);
  if (!row.pdfium150?.ok || !row.pdfjs150?.ok) {
    fidelity.push({
      id: row.id,
      set: row.set,
      notRendered: { pdfium: row.pdfium150?.error ?? null, pdfjs: row.pdfjs150?.error ?? null },
    });
    continue;
  }
  for (const p of row.pages.filter((p) => p < n)) {
    const fa = join(UP, 'render', row.id, `pdfium-p${p}.rgba`);
    const fb = join(UP, 'render', row.id, `pdfjs-p${p}.rgba`);
    if (!existsSync(fa) || !existsSync(fb)) {
      fidelity.push({
        id: row.id,
        set: row.set,
        page: p,
        missing: [existsSync(fa) ? null : 'pdfium', existsSync(fb) ? null : 'pdfjs'].filter(
          Boolean,
        ),
      });
      continue;
    }
    const a = readRgba(fa);
    const b = readRgba(fb);
    const r = { id: row.id, set: row.set, page: p, ...compare(a, b) };
    if (r.ssim < 0.98) {
      const out = join(SPIKE, '.cache/poppler', `${row.id}-p${p}`);
      mkdirSync(join(SPIKE, '.cache/poppler'), { recursive: true });
      const args = ['-r', '150', '-gray', '-f', String(p + 1), '-l', String(p + 1), '-singlefile'];
      if (e.expect?.userPassword) args.push('-upw', e.expect.userPassword);
      try {
        execFileSync('pdftoppm', [...args, join(REPO, 'bench/corpus/files', e.file), out], {
          stdio: 'pipe',
        });
        const ref = readPgm(`${out}.pgm`);
        r.pdfiumVsPoppler = compare(a, ref).ssim;
        r.pdfjsVsPoppler = compare(b, ref).ssim;
        const w = Math.min(a.w, b.w, ref.w);
        const h = Math.min(a.h, b.h, ref.h);
        writeFileSync(
          join(REVIEW, `${row.id}-p${p}.png`),
          png(sideBySide([crop(a, w, h), crop(b, w, h), crop(ref, w, h)])),
        );
      } catch (err) {
        r.popplerError = String(err.stderr ?? err).slice(0, 200);
      }
      const A = r.pdfiumVsPoppler ?? 0;
      const B = r.pdfjsVsPoppler ?? 0;
      r.auto =
        A >= 0.98 && B >= 0.98
          ? 'both acceptable'
          : A - B > 0.02
            ? 'pdf.js differs'
            : B - A > 0.02
              ? 'PDFium differs'
              : 'both differ from reference';
    }
    fidelity.push(r);
  }
}
writeFileSync(join(SPIKE, 'results/fidelity.json'), JSON.stringify(fidelity, null, 1) + '\n');

// ---- row 7 --------------------------------------------------------------------------------
const iou = (a, b) => {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return u > 0 ? inter / u : 0;
};
// 1-D overlap along one axis (0 = x, 1 = y), to tell a box-height convention apart from drift.
const iou1 = (a, b, ax) => {
  const lo = Math.max(a[ax], b[ax]);
  const hi = Math.min(a[ax + 2], b[ax + 2]);
  const u = Math.max(a[ax + 2], b[ax + 2]) - Math.min(a[ax], b[ax]);
  return u > 0 ? Math.max(0, hi - lo) / u : 0;
};
const norm = (s) => s.normalize('NFKC').replace(/\s+/g, '');
const textRows = [];
const textDir = join(UP, 'text');
for (const f of existsSync(textDir) ? readdirSync(textDir) : []) {
  const d = JSON.parse(readFileSync(join(textDir, f), 'utf8'));
  // PDFium chars that carry ink: drop whitespace, controls and zero boxes.
  const chars = [];
  for (let k = 0; k < d.pdfium.text.length; k++) {
    const c = d.pdfium.text[k];
    if (/[\s\u0000-\u001f]/.test(c)) continue;
    const loose = d.pdfium.loose.slice(k * 4, k * 4 + 4);
    const tight = d.pdfium.tight.slice(k * 4, k * 4 + 4);
    if (loose[2] - loose[0] <= 0 && tight[2] - tight[0] <= 0) continue;
    for (const n of c.normalize('NFKC')) chars.push({ c: n, loose, tight });
  }
  const P = chars.map((x) => x.c).join('');
  let cursor = 0;
  let matched = 0;
  let skipped = 0;
  const ious = [];
  const iousTight = [];
  const xs = [];
  const ys = [];
  const heightRatio = [];
  const centreDyEm = [];
  for (const it of d.items) {
    if (Math.abs(it.angle) > 0.01 || it.vertical) {
      skipped++;
      continue;
    }
    const s = norm(it.str);
    if (!s) continue;
    let k = P.indexOf(s, cursor);
    if (k < 0) k = P.indexOf(s);
    if (k < 0) continue;
    if (k >= cursor) cursor = k + s.length;
    matched++;
    const union = (key) =>
      chars
        .slice(k, k + s.length)
        .reduce(
          (u, x) => [
            Math.min(u[0], x[key][0]),
            Math.min(u[1], x[key][1]),
            Math.max(u[2], x[key][2]),
            Math.max(u[3], x[key][3]),
          ],
          [Infinity, Infinity, -Infinity, -Infinity],
        );
    const L = union('loose');
    ious.push(iou(it.box, L));
    iousTight.push(iou(it.box, union('tight')));
    xs.push(iou1(it.box, L, 0));
    ys.push(iou1(it.box, L, 1));
    const hL = L[3] - L[1];
    if (hL > 0) {
      heightRatio.push((it.box[3] - it.box[1]) / hL);
      centreDyEm.push((it.box[1] + it.box[3] - L[1] - L[3]) / 2 / hL);
    }
  }
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  const considered = d.items.length - skipped;
  textRows.push({
    id: f.replace(/\.json$/, ''),
    items: d.items.length,
    skippedRotatedOrVertical: skipped,
    matched,
    matchRate: considered ? matched / considered : NaN,
    meanIoULoose: mean(ious),
    meanIoUTight: mean(iousTight),
    shareLooseIoUAtLeast08: ious.length ? ious.filter((x) => x >= 0.8).length / ious.length : NaN,
    meanIoUx: mean(xs),
    meanIoUy: mean(ys),
    meanHeightRatioPdfjsOverPdfium: mean(heightRatio),
    meanCentreOffsetInPdfiumHeights: mean(centreDyEm),
    allLoose: ious,
    allX: xs,
    allY: ys,
    allH: heightRatio,
  });
}
writeFileSync(
  join(SPIKE, 'results/text-layer.json'),
  JSON.stringify(
    textRows.map(({ allLoose, allX, allY, allH, ...r }) => r),
    null,
    1,
  ) + '\n',
);
const allLoose = textRows.flatMap((r) => r.allLoose);
const m = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(3);
console.log(
  `fidelity: ${fidelity.length} pages; text-layer: ${textRows.length} files, ${allLoose.length} matched spans, mean loose IoU ${m(allLoose)}, x-IoU ${m(textRows.flatMap((r) => r.allX))}, y-IoU ${m(textRows.flatMap((r) => r.allY))}, height ratio pdf.js/PDFium ${m(textRows.flatMap((r) => r.allH))}`,
);
