// P0-03(a): drives the browser measurements (ADR-0002 §6 rows 1-5, 7, 8, 10, 12, 13) in the
// preinstalled Chromium through the repo's pinned Playwright, and writes results/browser.json.
// Rendered pixels go to .cache/uploads/ for src/score.mjs.
//
//   node spikes/p0-03/src/run-browser.mjs [--only ttfp,render,robust,text,thumbs,memory]
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { FIFTY, ROBUSTNESS, entry, pagesFor } from './files.mjs';
import { PROD_CSP, startServer } from './server.mjs';

const SPIKE = fileURLToPath(new URL('..', import.meta.url));
const REPO = join(SPIKE, '..', '..');
const OUT = join(SPIKE, 'results', 'browser.json');
const only = (
  process.argv.find((a) => a.startsWith('--only='))?.slice(7) ??
  'ttfp,render,robust,text,thumbs,memory'
).split(',');
const DPI150 = 150 / 72;
const DPI300 = 300 / 72;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const results = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
const save = () => {
  mkdirSync(join(SPIKE, 'results'), { recursive: true });
  writeFileSync(OUT, JSON.stringify(results, null, 1) + '\n');
};

/** Sum of resident memory of Chromium renderer processes (dedicated workers live in them). */
function rendererRss() {
  const out = execFileSync('ps', ['-eo', 'rss=,args='], { encoding: 'utf8' });
  return out
    .split('\n')
    .filter((l) => l.includes('--type=renderer'))
    .reduce((s, l) => s + Number(l.trim().split(/\s+/)[0]) * 1024, 0);
}

const servers = {
  prod: await startServer({ mode: 'prod' }),
  nocoi: await startServer({ mode: 'nocoi' }),
};
const browser = await chromium.launch();
const consoleLog = [];
let pageLoads = 0;

async function newPage(mode = 'prod') {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning' || /Refused|Trusted|CSP/.test(m.text()))
      consoleLog.push(
        `[${mode}] ${m.type()}: ${m.text()} @ ${m.location()?.url?.replace(/^https?:\/\/[^/]+/, '') ?? '?'}:${m.location()?.lineNumber ?? '?'}`.slice(
          0,
          400,
        ),
      );
  });
  page.on('pageerror', (e) => consoleLog.push(`[${mode}] pageerror: ${e.message}`.slice(0, 400)));
  page.on('crash', () => consoleLog.push(`[${mode}] PAGE CRASH`));
  pageLoads++;
  await page.goto(`${servers[mode].origin}/spike/index.html`);
  await page.waitForFunction(() => window.spikeReady === true, null, { timeout: 20000 });
  return { ctx, page };
}

const url = (e) => `/corpus/${e.file}`;
const pw = (e) => e.expect?.userPassword ?? undefined;

// ---- environment and artifact hashes -------------------------------------------------------
{
  const { ctx, page } = await newPage();
  results.environment = {
    date: new Date().toISOString(),
    browser: `Chromium ${browser.version()} (headless, Playwright 1.63.0)`,
    page: await page.evaluate(() => spike.env()),
    cspProbe: await page.evaluate(() => spike.cspProbe()),
    cpu: os.cpus()[0].model,
    cpus: os.cpus().length,
    memGiB: Math.round(os.totalmem() / 2 ** 30),
    os: `${os.type()} ${os.release()}`,
    node: process.version,
    csp: PROD_CSP,
    note: 'Cloud container (4 vCPU Xeon @ 2.10 GHz, 15 GiB). Not the PRD reference laptop; see the report.',
  };
  results.artifacts = Object.fromEntries(
    [
      'wasm/dist/pdfium/embedpdf.wasm',
      'wasm/dist/pdfium/embedpdf.browser.js',
      'spikes/p0-03/node_modules/pdfjs-dist/build/pdf.min.mjs',
      'spikes/p0-03/node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
      'spikes/p0-03/node_modules/pdfjs-dist/build/pdf.renderer.min.mjs',
    ].map((p) => [p, sha(join(REPO, p))]),
  );
  await ctx.close();
  save();
}

// ---- row 1: time to first page, 1,000-page file, cold worker, file in OPFS --------------------
if (only.includes('ttfp')) {
  log('ttfp');
  const runs = { pdfium: [], pdfjsMain: [], pdfjsWorkerRender: [] };
  for (let i = 0; i < 5; i++) {
    for (const k of Object.keys(runs)) {
      const { ctx, page } = await newPage(); // fresh context: no HTTP cache, no code cache
      await page.evaluate(() => spike.writeOpfs('ttfp.pdf', '/corpus/large/1000-pages.pdf'));
      const r =
        k === 'pdfium'
          ? await page.evaluate((s) => spike.ttfpPdfium('ttfp.pdf', s), DPI150)
          : await page.evaluate(
              ([s, w]) => spike.ttfpPdfjs('ttfp.pdf', s, w),
              [DPI150, k === 'pdfjsWorkerRender'],
            );
      runs[k].push(r);
      await ctx.close();
    }
  }
  results.ttfp = runs;
  save();
}

// ---- rows 2 and 4: render time and pixels on the 50 files ----------------------------------
if (only.includes('render')) {
  rmSync(join(SPIKE, '.cache/uploads/render'), { recursive: true, force: true });
  const rows = [];
  for (const e of FIFTY) {
    const pages = pagesFor(e);
    const row = { id: e.id, set: e.set, pages };
    for (const engine of ['pdfium', 'pdfjs']) {
      const { ctx, page } = await newPage();
      for (const [label, scale, upload] of [
        ['150', DPI150, true],
        ['300', DPI300, false],
      ]) {
        const r = await page.evaluate(
          ([engine, u, pages, scale, opts]) => spike.renderSeries(engine, u, pages, scale, opts),
          [
            engine,
            url(e),
            pages,
            scale,
            { password: pw(e), uploadPrefix: upload ? `render/${e.id}/${engine}` : undefined },
          ],
        );
        row[`${engine}${label}`] = r;
      }
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage();
      row.pdfjsWorker150 = await page.evaluate(
        ([u, pages, scale, password]) =>
          spike.renderSeries('pdfjs', u, pages, scale, { password, workerRendering: true }),
        [url(e), pages, DPI150, pw(e)],
      );
      await ctx.close();
    }
    log(
      'render',
      e.id,
      ['pdfium150', 'pdfjs150', 'pdfjsWorker150']
        .map((k) => (row[k].ok ? row[k].times.map((t) => t.toFixed(0)).join('/') : row[k].error))
        .join(' | '),
    );
    rows.push(row);
  }
  results.render = rows;
  save();
}

// ---- row 5: robustness on every damaged and encrypted file ---------------------------------
if (only.includes('robust')) {
  const rows = [];
  for (const e of ROBUSTNESS) {
    const row = { id: e.id, expect: e.expect };
    for (const engine of ['pdfium', 'pdfjs']) {
      const { ctx, page } = await newPage();
      let crashed = false;
      page.on('crash', () => (crashed = true));
      try {
        row[engine] = await page.evaluate(
          ([engine, u, p]) => spike.robust(engine, u, p, 30000),
          [engine, url(e), pw(e)],
        );
      } catch (err) {
        row[engine] = {
          outcome: crashed ? 'tab-crash' : 'exception',
          error: String(err).slice(0, 200),
        };
      }
      await ctx.close();
    }
    log('robust', e.id, row.pdfium.outcome, row.pdfjs.outcome);
    rows.push(row);
  }
  results.robust = rows;
  save();
}

// ---- row 7: text-layer alignment inputs ------------------------------------------------------
if (only.includes('text')) {
  rmSync(join(SPIKE, '.cache/uploads/text'), { recursive: true, force: true });
  mkdirSync(join(SPIKE, '.cache/uploads/text'), { recursive: true });
  const ids = FIFTY.filter(
    (e) => e.purposes.includes('extract-text') && e.expect?.opens !== false,
  ).map((e) => e.id);
  for (const id of ids) {
    const e = entry(id);
    const { ctx, page } = await newPage();
    try {
      const r = await page.evaluate(([u, p]) => spike.textBoxes(u, 0, p), [url(e), pw(e)]);
      writeFileSync(join(SPIKE, '.cache/uploads/text', `${id}.json`), JSON.stringify(r));
    } catch (err) {
      log('text failed', id, String(err).slice(0, 200));
    }
    await ctx.close();
  }
  results.textFiles = ids;
  save();
}

// ---- rows 3 and 10: thumbnail throughput, worker pool sizes, with and without isolation -----
if (only.includes('thumbs')) {
  const rows = [];
  for (const mode of ['prod', 'nocoi']) {
    for (const [engine, opts] of [
      ['pdfium', { workers: 1 }],
      ['pdfium', { workers: 2 }],
      ['pdfium', { workers: 3 }],
      ['pdfium', { workers: 4 }],
      ['pdfjs', { workerRendering: false }],
      ['pdfjs', { workerRendering: true }],
    ]) {
      const { ctx, page } = await newPage(mode);
      const coi = await page.evaluate(() => crossOriginIsolated);
      const r = await page.evaluate(
        ([engine, opts]) =>
          spike.thumbs(engine, '/corpus/large/1000-pages.pdf', { count: 200, ...opts }),
        [engine, opts],
      );
      rows.push({ mode, crossOriginIsolated: coi, engine, ...opts, ...r });
      log('thumbs', mode, engine, JSON.stringify(opts), r.pagesPerSec.toFixed(1));
      await ctx.close();
    }
  }
  results.thumbs = rows;
  save();
}

// ---- row 8: memory -------------------------------------------------------------------------
if (only.includes('memory')) {
  const rows = [];
  const files = [['large-1000-pages', 20]];
  if (existsSync(join(REPO, 'bench/corpus/files/large/image-heavy-100mb.pdf')))
    files.push(['large-image-heavy-100mb', 20]);
  for (const [id, pages] of files) {
    const e = entry(id);
    const { ctx, page } = await newPage();
    const settle = () => new Promise((r) => setTimeout(r, 1500));
    await settle();
    const base = rendererRss();
    const p1 = await page.evaluate(([u, n]) => spike.memPdfium(u, { pages: n }), [url(e), pages]);
    await settle();
    const withPdfium = rendererRss();
    await page.evaluate(([u, n]) => spike.memPdfjs(u, { pages: n }), [url(e), pages]);
    await settle();
    const withBoth = rendererRss();
    await page.evaluate(() => spike.memClose());
    await ctx.close();
    // pdf.js alone (rendering + text), for comparison.
    const { ctx: c2, page: p2 } = await newPage();
    await settle();
    const base2 = rendererRss();
    await p2.evaluate(([u, n]) => spike.memPdfjs(u, { pages: n, render: true }), [url(e), pages]);
    await settle();
    const pdfjsAlone = rendererRss();
    await c2.close();
    rows.push({
      id,
      fileBytes: e.bytes,
      pagesTouched: pages,
      pdfiumWasmHeapBytes: p1.pdfiumWasmHeapBytes,
      rssPdfiumDelta: withPdfium - base,
      rssSecondParserDelta: withBoth - withPdfium,
      rssPdfjsAloneDelta: pdfjsAlone - base2,
    });
    log('memory', JSON.stringify(rows.at(-1)));
  }
  results.memory = rows;
  save();
}

// Group identical messages so the record stays readable; the eval probe in harness.mjs adds one
// blocked-TrustedScript error per page load by design.
const grouped = new Map();
for (const m of consoleLog) grouped.set(m, (grouped.get(m) ?? 0) + 1);
results.console = {
  pageLoads,
  messages: [...grouped].map(([message, count]) => ({ count, message })),
};
save();
await browser.close();
for (const s of Object.values(servers)) s.server.close();
log('done', OUT);
