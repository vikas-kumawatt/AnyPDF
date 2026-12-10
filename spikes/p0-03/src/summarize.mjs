// P0-03: turn results/*.json into the markdown tables quoted in docs/spikes/P0-03-engine-spikes.md.
// Writes results/summary.md. Throwaway spike code.
//   node spikes/p0-03/src/summarize.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SPIKE = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (f) => JSON.parse(readFileSync(join(SPIKE, 'results', f), 'utf8'));
const q = (a, p) => {
  const s = [...a].sort((x, y) => x - y);
  if (!s.length) return NaN;
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};
const med = (a) => q(a, 0.5);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const f = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '–');
const MB = (b) => (b / 1e6).toFixed(2);
const out = [];
const table = (head, rows) => {
  out.push(`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`);
  for (const r of rows) out.push(`| ${r.join(' | ')} |`);
  out.push('');
};

const b = load('browser.json');

// Row 1
out.push('## Row 1: time to first page, 1,000-page file (5 cold runs, ms)', '');
const ttfpKeys = Object.keys(b.ttfp);
table(
  [
    'engine',
    'total median',
    'total max',
    'worker+WASM',
    'instantiate',
    'OPFS read',
    'open',
    'first render',
  ],
  ttfpKeys.map((k) => {
    const r = b.ttfp[k].filter((x) => x.ok);
    const m = (key) => f(med(r.map((x) => x[key]).filter((x) => x != null)));
    return [
      k,
      m('totalMs'),
      f(Math.max(...r.map((x) => x.totalMs))),
      m('workerAndWasmMs'),
      m('wasmInstantiateMs'),
      m('readOpfsMs'),
      m('openMs'),
      m('firstRenderMs'),
    ];
  }),
);

// Row 2
out.push('## Row 2: render time per page (ms), all sampled pages of the 50 files', '');
const variants = ['pdfium150', 'pdfium300', 'pdfjs150', 'pdfjs300', 'pdfjsWorker150'];
const times = (v, filter = () => true) =>
  b.render.filter(filter).flatMap((r) => (r[v]?.ok ? r[v].times : []));
const raster = (v) => b.render.flatMap((r) => (r[v]?.ok && r[v].rasterMs ? r[v].rasterMs : []));
table(
  ['variant', 'pages', 'median', 'p95', 'max', 'PDFium raster only: median', 'p95'],
  variants.map((v) => {
    const t = times(v);
    const ra = raster(v);
    return [
      v,
      t.length,
      f(med(t), 1),
      f(q(t, 0.95), 1),
      f(Math.max(...t), 0),
      ra.length ? f(med(ra), 1) : '–',
      ra.length ? f(q(ra, 0.95), 1) : '–',
    ];
  }),
);
out.push('By set (median ms, PDFium 150 / pdf.js 150 / PDFium 300 / pdf.js 300):', '');
const sets = [...new Set(b.render.map((r) => r.set))];
table(
  ['set', 'files', 'PDFium 150', 'pdf.js 150', 'PDFium 300', 'pdf.js 300'],
  sets.map((s) => {
    const fl = (r) => r.set === s;
    return [
      s,
      b.render.filter(fl).length,
      ...['pdfium150', 'pdfjs150', 'pdfium300', 'pdfjs300'].map((v) => f(med(times(v, fl)), 1)),
    ];
  }),
);
const failed = b.render.flatMap((r) =>
  variants.filter((v) => r[v] && !r[v].ok).map((v) => `${r.id} ${v}: ${r[v].error}`),
);
out.push(`Variants that did not render: ${failed.length ? failed.join('; ') : 'none'}`, '');

// Row 3
out.push('## Row 3: thumbnail throughput, 1,000-page file (pages/s)', '');
table(
  ['mode', 'crossOriginIsolated', 'engine', 'config', 'pages/s', 'first 24 (ms)'],
  b.thumbs.map((t) => [
    t.mode,
    t.crossOriginIsolated,
    t.engine,
    t.workers != null ? `${t.workers} worker(s)` : `workerRendering ${t.workerRendering}`,
    f(t.pagesPerSec),
    f(t.first24Ms),
  ]),
);

// Row 4
const fid = load('fidelity.json');
const scored = fid.filter((r) => r.ssim != null);
out.push('## Row 4: fidelity, PDFium vs pdf.js at 150 DPI', '');
out.push(
  `Pages scored ${scored.length}; mean SSIM ${f(mean(scored.map((r) => r.ssim)), 4)}; min ${f(Math.min(...scored.map((r) => r.ssim)), 4)}; below 0.98: ${scored.filter((r) => r.ssim < 0.98).length}; not rendered by either engine: ${
    fid
      .filter((r) => r.notRendered || r.missing)
      .map((r) => r.id)
      .join(', ') || 'none'
  }`,
  '',
);
table(
  ['set', 'pages', 'mean SSIM', 'min SSIM', 'mean pixel diff %', '< 0.98'],
  [...new Set(scored.map((r) => r.set))].map((s) => {
    const r = scored.filter((x) => x.set === s);
    return [
      s,
      r.length,
      f(mean(r.map((x) => x.ssim)), 4),
      f(Math.min(...r.map((x) => x.ssim)), 4),
      f(mean(r.map((x) => x.diffPct)), 2),
      r.filter((x) => x.ssim < 0.98).length,
    ];
  }),
);
const review = load('fidelity-review.json');
table(
  ['page', 'SSIM', 'viewed', 'class', 'why'],
  review.pages.map((p) => {
    const s = scored.find((x) => x.id === p.id && x.page === p.page);
    return [
      `${p.id} p${p.page + 1}`,
      f(s?.ssim, 4),
      p.viewed ? 'yes' : 'no (Inferred)',
      p.class,
      p.why.replace(/\|/g, '/'),
    ];
  }),
);

// Row 5
out.push('## Row 5: robustness (33 damaged and encrypted files, browser, 30 s limit)', '');
const outcomes = (e) => {
  const m = {};
  for (const r of b.robust) m[r[e].outcome] = (m[r[e].outcome] ?? 0) + 1;
  return Object.entries(m)
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');
};
table(
  ['engine', 'outcomes', 'max ms'],
  ['pdfium', 'pdfjs'].map((e) => [
    e,
    outcomes(e),
    f(Math.max(...b.robust.map((r) => r[e].ms ?? 0))),
  ]),
);
table(
  ['file', 'expected', 'PDFium', 'pdf.js'],
  b.robust.map((r) => [
    r.id,
    r.expect?.opens === false ? `fail: ${r.expect.errorClass}` : 'opens',
    `${r.pdfium.outcome}${r.pdfium.error ? ` (${r.pdfium.error})` : ''}`,
    `${r.pdfjs.outcome}${r.pdfjs.error ? ` (${String(r.pdfjs.error).slice(0, 40)})` : ''}`,
  ]),
);

// Row 6
out.push('## Row 6: text extraction (bench harness, Node, whole corpus)', '');
const benches = {
  'PDFium (controls filtered)': load('bench-pdfium.json'),
  'PDFium raw': load('bench-pdfium-raw.json'),
  'pdf.js': load('bench-pdfjs.json'),
};
table(
  ['adapter', 'task', 'files', 'ok', 'pass rate / score', 'mean CER', 'p50 ms', 'p95 ms'],
  Object.entries(benches).flatMap(([n, j]) =>
    j.summaries.map((s) => [
      n,
      s.task,
      s.files,
      s.ok,
      f(s.passRate ?? s.meanScore, 3),
      f(s.means?.cer, 4),
      f(s.msP50, 1),
      f(s.msP95, 1),
    ]),
  ),
);
const cerBy = (j, key) => {
  const m = {};
  for (const r of j.rows.filter((x) => x.task === 'extract-text' && x.metrics?.cer != null))
    (m[key(r)] ??= []).push(r.metrics.cer);
  return m;
};
const cat = (r) => r.category;
const [cp, cr, cj] = [
  benches['PDFium (controls filtered)'],
  benches['PDFium raw'],
  benches['pdf.js'],
].map((j) => cerBy(j, cat));
table(
  ['category', 'files', 'PDFium CER', 'PDFium raw CER', 'pdf.js CER'],
  Object.keys(cp).map((k) => [
    k,
    cp[k].length,
    f(mean(cp[k]), 4),
    f(mean(cr[k] ?? []), 4),
    f(mean(cj[k] ?? []), 4),
  ]),
);
const byId = (j) =>
  Object.fromEntries(
    j.rows.filter((x) => x.task === 'extract-text').map((r) => [r.id, r.metrics?.cer]),
  );
const [ip, ir, ij] = [
  benches['PDFium (controls filtered)'],
  benches['PDFium raw'],
  benches['pdf.js'],
].map(byId);
const interesting = Object.keys(ip).filter((k) => (ip[k] ?? 0) > 0.02 || (ij[k] ?? 0) > 0.02);
table(
  ['file (CER > 0.02 in either)', 'PDFium', 'PDFium raw', 'pdf.js'],
  interesting.map((k) => [k, f(ip[k], 3), f(ir[k], 3), f(ij[k], 3)]),
);
const openFails = (j) => j.rows.filter((r) => r.task === 'open' && !r.pass).map((r) => r.id);
out.push(
  `Open failures: PDFium ${openFails(benches['PDFium (controls filtered)']).join(', ')}; pdf.js ${openFails(benches['pdf.js']).join(', ')}`,
  '',
);

// Row 7
const tl = load('text-layer.json');
out.push('## Row 7: text-layer alignment (pdf.js span vs union of PDFium loose char boxes)', '');
const w = (key) => {
  const r = tl.filter((x) => x.matched > 0);
  return r.reduce((s, x) => s + x[key] * x.matched, 0) / r.reduce((s, x) => s + x.matched, 0);
};
out.push(
  `Files ${tl.length}; matched spans ${tl.reduce((s, x) => s + x.matched, 0)} of ${tl.reduce((s, x) => s + x.items, 0)}; span-weighted means: IoU loose ${f(w('meanIoULoose'), 3)}, IoU tight ${f(w('meanIoUTight'), 3)}, x-only IoU ${f(w('meanIoUx'), 3)}, y-only IoU ${f(w('meanIoUy'), 3)}, height pdf.js/PDFium ${f(w('meanHeightRatioPdfjsOverPdfium'), 3)}`,
  '',
);
table(
  [
    'file',
    'matched/items',
    'IoU loose',
    'IoU tight',
    'x-IoU',
    'y-IoU',
    'height ratio',
    'centre offset (PDFium heights)',
  ],
  tl.map((r) => [
    r.id,
    `${r.matched}/${r.items}`,
    f(r.meanIoULoose, 3),
    f(r.meanIoUTight, 3),
    f(r.meanIoUx, 3),
    f(r.meanIoUy, 3),
    f(r.meanHeightRatioPdfjsOverPdfium, 3),
    f(r.meanCentreOffsetInPdfiumHeights, 3),
  ]),
);

// Row 8
out.push('## Row 8: memory (renderer-process RSS deltas and PDFium WASM heap, MB)', '');
table(
  [
    'file',
    'file size',
    'pages touched',
    'PDFium WASM heap',
    'RSS PDFium',
    'RSS + pdf.js (second parser)',
    'RSS pdf.js alone',
  ],
  b.memory.map((m) => [
    m.id,
    MB(m.fileBytes),
    m.pagesTouched,
    MB(m.pdfiumWasmHeapBytes),
    MB(m.rssPdfiumDelta),
    `+${MB(m.rssSecondParserDelta)}`,
    MB(m.rssPdfjsAloneDelta),
  ]),
);

// Row 9
out.push('## Row 9: sizes (MB, 10^6 bytes)', '');
const sz = load('sizes.json');
table(
  ['artifact', 'raw', 'gzip -9', 'brotli q11'],
  Object.entries(sz).map(([k, v]) => [k, MB(v.raw), MB(v.gzip), MB(v.brotli)]),
);
const sum = (names, key) => names.reduce((s, n) => s + sz[n][key], 0);
const core = [
  'PDFium (@embedpdf/engine-runtime-wasm32 3.6.0)',
  'pdf-lib (@cantoo/pdf-lib 2.11.1, esm.min)',
  'qpdf 12.4.3 + -fwasm-exceptions (test build)',
];
const withPdfjs = [
  ...core,
  'pdf.js core (pdf.min.mjs + pdf.worker.min.mjs)',
  'pdf.js image decoders (openjpeg, jbig2, qcms WASM)',
];
out.push(
  `Core (PDFium + pdf-lib + qpdf with exceptions): ${MB(sum(core, 'brotli'))} brotli / ${MB(sum(core, 'gzip'))} gzip. With pdf.js core + decoders: ${MB(sum(withPdfjs, 'brotli'))} brotli / ${MB(sum(withPdfjs, 'gzip'))} gzip.`,
  '',
);

out.push('## Row 13: console during the final run', '');
out.push(`Page loads: ${b.console.pageLoads}`, '');
table(
  ['count', 'message'],
  b.console.messages.map((m) => [m.count, m.message.replace(/\|/g, '/')]),
);
out.push(`CSP probe: ${JSON.stringify(b.environment.cspProbe)}`, '');

writeFileSync(
  join(SPIKE, 'results/summary.md'),
  `# P0-03 results summary (generated by src/summarize.mjs)\n\n${out.join('\n')}\n`,
);
console.log('wrote results/summary.md');
