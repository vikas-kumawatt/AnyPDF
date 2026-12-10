// P0-03 spike: page-side measurement functions, called by src/run-browser.mjs through
// page.evaluate(). Runs under the production CSP, including require-trusted-types-for 'script',
// so every worker URL goes through a Trusted Types policy, as the product will have to do.
import * as pdfjs from '/pdfjs/build/pdf.min.mjs';

const violations = [];
// Probe eval from the page's own code (calls made through page.evaluate are exempt from CSP).
let evalAtLoad;
try {
  (0, eval)('1');
  evalAtLoad = 'allowed';
} catch (e) {
  evalAtLoad = `blocked (${e.name})`;
}
document.addEventListener('securitypolicyviolation', (e) =>
  violations.push(
    `${e.violatedDirective} ${e.blockedURI} ${e.sourceFile ?? ''}:${e.lineNumber ?? ''}`,
  ),
);

const policy = globalThis.trustedTypes
  ? trustedTypes.createPolicy('anypdf-spike-workers', {
      createScriptURL: (u) => {
        if (!/^\/(pdfjs\/build|spike)\//.test(u))
          throw new TypeError(`worker URL not allowed: ${u}`);
        return u;
      },
    })
  : { createScriptURL: (u) => u };
const worker = (url) => new Worker(policy.createScriptURL(url), { type: 'module' });

const PDFJS_OPTS = {
  isEvalSupported: false, // ADR-0006, CSP has no unsafe-eval
  enableXfa: false,
  useSystemFonts: false,
  cMapUrl: '/pdfjs/cmaps/',
  standardFontDataUrl: '/pdfjs-fonts/', // pdf.js standard fonts without LiberationSans (F2)
  wasmUrl: '/pdfjs/wasm/',
  iccUrl: '/pdfjs/iccs/',
  verbosity: 0,
};
let pdfjsReady = false;
function setupPdfjs({ workerRendering = false } = {}) {
  if (!pdfjsReady) {
    pdfjs.GlobalWorkerOptions.workerPort = worker('/pdfjs/build/pdf.worker.min.mjs');
    if (workerRendering)
      pdfjs.GlobalWorkerOptions.rendererPorts = [worker('/pdfjs/build/pdf.renderer.min.mjs')];
    pdfjsReady = true;
  }
}

/** A PDFium worker with a promise-based call(). */
function pdfiumWorker() {
  const w = worker('/spike/pdfium-worker.mjs');
  let seq = 0;
  const pending = new Map();
  w.onmessage = ({ data }) => {
    if (data.cspViolation) return violations.push(data.cspViolation);
    pending.get(data.id)?.(data);
    pending.delete(data.id);
  };
  w.onerror = (e) => {
    for (const r of pending.values()) r({ ok: false, error: `worker error: ${e.message}` });
    pending.clear();
  };
  return {
    w,
    call(op, args = {}, transfer = []) {
      const id = ++seq;
      return new Promise((res) => {
        pending.set(id, res);
        w.postMessage({ id, op, ...args }, transfer);
      });
    },
    terminate: () => w.terminate(),
  };
}

async function bytesOf(url) {
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
}

async function upload(path, w, h, rgba) {
  const head = new TextEncoder().encode(`${w} ${h}\n`);
  await fetch(`/upload/${path}`, { method: 'POST', body: new Blob([head, rgba]) });
}

function pdfjsPixels(canvas) {
  return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
}

async function pdfjsRender(doc, pageNo, scale, { readback = false } = {}) {
  const page = await doc.getPage(pageNo + 1);
  const unit = page.getViewport({ scale: 1 });
  scale = Math.min(scale, Math.sqrt(40e6 / (unit.width * unit.height))); // same cap as PDFium
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  await page.render({
    canvas,
    viewport: vp,
    annotationMode: pdfjs.AnnotationMode.ENABLE,
    background: 'white',
  }).promise;
  const out = { w: canvas.width, h: canvas.height };
  if (readback) out.rgba = pdfjsPixels(canvas);
  page.cleanup();
  return out;
}

async function pdfjsOpen(data, password, opts = {}) {
  setupPdfjs(opts);
  const task = pdfjs.getDocument({
    ...PDFJS_OPTS,
    data,
    password,
    disableWorkerRendering: !opts.workerRendering,
  });
  return { task, doc: await task.promise };
}

/** Bundled Noto fallbacks, registered with PDFium for non-embedded fonts (product configuration). */
const FALLBACK_FONTS = [
  'notosansjp__NotoSansJP[wght].ttf',
  'notosanssc__NotoSansSC[wght].ttf',
  'notosanskr__NotoSansKR[wght].ttf',
  'notosans__NotoSans[wdth,wght].ttf',
  'notosansarabic__NotoSansArabic[wdth,wght].ttf',
  'notosanshebrew__NotoSansHebrew[wdth,wght].ttf',
  'notosansdevanagari__NotoSansDevanagari[wdth,wght].ttf',
].map((f) => `/fonts/${encodeURIComponent(f)}`);

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN;
};

window.spike = {
  violations,
  /** Negative control: the CSP and Trusted Types must actually be enforced on this page. */
  cspProbe() {
    const r = {};
    try {
      new Worker('/spike/pdfium-worker.mjs', { type: 'module' }).terminate();
      r.plainStringWorker = 'allowed';
    } catch (e) {
      r.plainStringWorker = `blocked (${e.name})`;
    }
    r.evalFromPageCode = evalAtLoad;
    return r;
  },
  env: () => ({
    ua: navigator.userAgent,
    hardwareConcurrency: navigator.hardwareConcurrency,
    crossOriginIsolated: globalThis.crossOriginIsolated,
    trustedTypes: !!globalThis.trustedTypes,
    deviceMemory: navigator.deviceMemory,
  }),

  async writeOpfs(name, url) {
    const data = await bytesOf(url);
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(name, { create: true });
    const ws = await fh.createWritable();
    await ws.write(data);
    await ws.close();
    return data.length;
  },

  /** Row 1: cold worker, file in OPFS, to the first page's pixels. */
  async ttfpPdfium(opfs, scale) {
    const t0 = performance.now();
    const pw = pdfiumWorker();
    const init = await pw.call('init');
    const tInit = performance.now();
    const o = await pw.call('open', { opfs });
    const tOpen = performance.now();
    const r = await pw.call('render', { doc: o.doc, page: 0, scale });
    const t1 = performance.now();
    pw.terminate();
    return {
      ok: o.ok && r.ok,
      totalMs: t1 - t0,
      workerAndWasmMs: tInit - t0,
      wasmInstantiateMs: init.initMs,
      readOpfsMs: o.readMs,
      openMs: o.openMs,
      firstRenderMs: t1 - tOpen,
      pages: o.pages,
    };
  },
  async ttfpPdfjs(opfs, scale, workerRendering) {
    const t0 = performance.now();
    const root = await navigator.storage.getDirectory();
    const file = await (await root.getFileHandle(opfs)).getFile();
    const data = new Uint8Array(await file.arrayBuffer());
    const tRead = performance.now();
    const { doc } = await pdfjsOpen(data, undefined, { workerRendering });
    const tOpen = performance.now();
    const page = await doc.getPage(1);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    await page.render({ canvas, viewport: vp, annotationMode: pdfjs.AnnotationMode.ENABLE })
      .promise;
    if (!workerRendering) pdfjsPixels(canvas);
    const t1 = performance.now();
    return {
      ok: true,
      totalMs: t1 - t0,
      readOpfsMs: tRead - t0,
      openMs: tOpen - tRead,
      firstRenderMs: t1 - tOpen,
      pages: doc.numPages,
    };
  },

  /** Rows 2 and 4: render pages, time each, optionally upload RGBA for scoring. */
  async renderSeries(
    engine,
    url,
    pages,
    scale,
    { password, uploadPrefix, workerRendering = false, repeat = 1 } = {},
  ) {
    const data = await bytesOf(url);
    const times = [];
    const sizes = [];
    const rasterMs = [];
    if (engine === 'pdfium') {
      const pw = pdfiumWorker();
      await pw.call('init');
      const fonts = await pw.call('fonts', { urls: FALLBACK_FONTS });
      const o = await pw.call('open', { bytes: data.buffer, password });
      if (!o.ok) return { ok: false, error: o.error };
      for (let rep = 0; rep < repeat; rep++)
        for (const p of pages.filter((p) => p < o.pages)) {
          const t = performance.now();
          const r = await pw.call('render', { doc: o.doc, page: p, scale, wantPixels: true });
          times.push(performance.now() - t);
          if (!r.ok) return { ok: false, error: r.error, page: p };
          sizes.push([r.w, r.h]);
          rasterMs.push(r.rasterMs);
          if (uploadPrefix && rep === 0)
            await upload(`${uploadPrefix}-p${p}.rgba`, r.w, r.h, new Uint8Array(r.rgba));
        }
      pw.terminate();
      return {
        ok: true,
        pages: o.pages,
        times,
        rasterMs,
        sizes,
        fontsMs: fonts.ms,
        fontsRegistered: fonts.ok,
      };
    }
    let task, doc;
    try {
      ({ task, doc } = await pdfjsOpen(data, password, { workerRendering }));
    } catch (e) {
      return { ok: false, error: `${e.name}: ${e.message}` };
    }
    for (let rep = 0; rep < repeat; rep++)
      for (const p of pages.filter((p) => p < doc.numPages)) {
        const t = performance.now();
        let r;
        try {
          r = await pdfjsRender(doc, p, scale, { readback: !workerRendering });
        } catch (e) {
          await task.destroy();
          return { ok: false, error: `${e.name}: ${e.message}`, page: p, times };
        }
        times.push(performance.now() - t);
        sizes.push([r.w, r.h]);
        if (uploadPrefix && rep === 0) await upload(`${uploadPrefix}-p${p}.rgba`, r.w, r.h, r.rgba);
      }
    const n = doc.numPages;
    await task.destroy();
    return { ok: true, pages: n, times, sizes };
  },

  /** Row 7: pdf.js text items (with the text-layer span geometry) and PDFium char boxes. */
  async textBoxes(url, pageNo, password) {
    const data = await bytesOf(url);
    const { task, doc } = await pdfjsOpen(data.slice(), password);
    const page = await doc.getPage(pageNo + 1);
    const tc = await page.getTextContent();
    const [x0, y0] = page.view;
    const items = tc.items
      .filter((it) => 'str' in it && it.str.trim())
      .map((it) => {
        const st = tc.styles[it.fontName];
        const ascent = st.ascent ? st.ascent : st.descent ? 1 + st.descent : 0.8;
        const fontHeight = Math.hypot(it.transform[2], it.transform[3]);
        const angle = Math.atan2(it.transform[1], it.transform[0]);
        const x = it.transform[4];
        const y = it.transform[5];
        // The pdf.js TextLayer span: from the baseline minus (1 - ascent) * height, height fontHeight.
        return {
          str: it.str,
          angle,
          box: [x, y - (1 - ascent) * fontHeight, x + it.width, y + ascent * fontHeight],
          vertical: st.vertical,
        };
      });
    await task.destroy();
    const pw = pdfiumWorker();
    const o = await pw.call('open', { bytes: data.buffer, password });
    const t = await pw.call('text', { doc: o.doc, page: pageNo });
    pw.terminate();
    return {
      view: [x0, y0],
      items,
      pdfium: { text: t.text, loose: Array.from(t.loose), tight: Array.from(t.tight) },
    };
  },

  /** Rows 3 and 10: thumbnail throughput with a pool of N PDFium workers, or pdf.js. */
  async thumbs(
    engine,
    url,
    { workers = 1, count = 200, width = 160, workerRendering = false, inflight = 4 } = {},
  ) {
    const data = await bytesOf(url);
    if (engine === 'pdfium') {
      const pool = [];
      for (let i = 0; i < workers; i++) {
        const pw = pdfiumWorker();
        const o = await pw.call('open', { bytes: data.slice().buffer });
        pool.push({ pw, doc: o.doc });
      }
      const scale = width / 612;
      let next = 0;
      const t0 = performance.now();
      let firstScreen = 0;
      await Promise.all(
        pool.map(async ({ pw, doc }) => {
          while (next < count) {
            const p = next++;
            await pw.call('render', { doc, page: p, scale, wantPixels: true });
            if (p === 23) firstScreen = performance.now() - t0;
          }
        }),
      );
      const ms = performance.now() - t0;
      for (const { pw } of pool) pw.terminate();
      return { pagesPerSec: (count * 1000) / ms, ms, first24Ms: firstScreen };
    }
    const { task, doc } = await pdfjsOpen(data, undefined, { workerRendering });
    const scale = width / 612;
    let next = 0;
    const t0 = performance.now();
    let firstScreen = 0;
    await Promise.all(
      Array.from({ length: inflight }, async () => {
        while (next < count) {
          const p = next++;
          await pdfjsRender(doc, p, scale, { readback: false });
          if (p === 23) firstScreen = performance.now() - t0;
        }
      }),
    );
    const ms = performance.now() - t0;
    await task.destroy();
    return { pagesPerSec: (count * 1000) / ms, ms, first24Ms: firstScreen };
  },

  /** Row 8: memory steps; the driver reads renderer-process RSS between them. */
  mem: {},
  async memPdfium(url, { pages = 20, scale = 150 / 72 } = {}) {
    const data = await bytesOf(url);
    const pw = pdfiumWorker();
    const o = await pw.call('open', { bytes: data.buffer });
    for (let p = 0; p < Math.min(pages, o.pages); p++)
      await pw.call('render', { doc: o.doc, page: p, scale, wantPixels: false });
    const { heap } = await pw.call('heap');
    this.mem.pw = pw;
    return { pages: o.pages, pdfiumWasmHeapBytes: heap };
  },
  async memPdfjs(url, { pages = 20, render = false, scale = 150 / 72 } = {}) {
    const data = await bytesOf(url);
    const { task, doc } = await pdfjsOpen(data, undefined);
    for (let p = 0; p < Math.min(pages, doc.numPages); p++) {
      if (render) await pdfjsRender(doc, p, scale);
      const page = await doc.getPage(p + 1);
      await page.getTextContent();
    }
    this.mem.task = task;
    return { pages: doc.numPages };
  },
  async memClose() {
    this.mem.pw?.terminate();
    await this.mem.task?.destroy();
    this.mem = {};
  },

  /** Row 5: open and render page 1 in a fresh worker/document, with a timeout. */
  async robust(engine, url, password, timeoutMs = 30000) {
    const data = await bytesOf(url);
    const t0 = performance.now();
    const timeout = new Promise((r) => setTimeout(() => r({ outcome: 'hang' }), timeoutMs));
    let pw, task;
    const work = (async () => {
      if (engine === 'pdfium') {
        pw = pdfiumWorker();
        const o = await pw.call('open', { bytes: data.buffer, password });
        if (!o.ok) return { outcome: 'error', error: o.error };
        if (o.pages === 0) return { outcome: 'opened-no-pages' };
        const r = await pw.call('render', { doc: o.doc, page: 0, scale: 1, wantPixels: false });
        return r.ok
          ? { outcome: 'rendered', pages: o.pages }
          : { outcome: 'error-render', error: r.error, pages: o.pages };
      }
      try {
        let doc;
        ({ task, doc } = await pdfjsOpen(data, password));
        if (doc.numPages === 0) return { outcome: 'opened-no-pages' };
        await pdfjsRender(doc, 0, 1);
        return { outcome: 'rendered', pages: doc.numPages };
      } catch (e) {
        return { outcome: 'error', error: `${e.name}: ${e.message}`.slice(0, 160) };
      }
    })();
    const r = await Promise.race([work, timeout]);
    pw?.terminate();
    task?.destroy();
    return { ...r, ms: performance.now() - t0 };
  },
  median,
};
window.spikeReady = true;
