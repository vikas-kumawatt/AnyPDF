// P0-03 spike: PDFium WASM in a dedicated module worker. Message protocol: { id, op, ...args }.
import createPdfium from '/pdfium/embedpdf.browser.js';
import { Pdfium } from '/spike/src/pdfium.mjs';

const t0 = performance.now();
const ready = createPdfium({ locateFile: (f) => `/pdfium/${f}` }).then((m) => {
  const p = new Pdfium(m);
  return { p, initMs: performance.now() - t0 };
});
const docs = new Map();
let nextDoc = 1;

self.addEventListener('securitypolicyviolation', (e) =>
  postMessage({ cspViolation: `${e.violatedDirective} ${e.blockedURI} (worker)` }),
);

async function readOpfs(name) {
  const root = await navigator.storage.getDirectory();
  const fh = await root.getFileHandle(name);
  const access = await fh.createSyncAccessHandle();
  const size = access.getSize();
  const bytes = new Uint8Array(size);
  access.read(bytes, { at: 0 });
  access.close();
  return bytes;
}

const ops = {
  async init() {
    const { initMs } = await ready;
    return { initMs };
  },
  async fonts({ urls }) {
    const { p } = await ready;
    const t = performance.now();
    let ok = 0;
    for (const u of urls)
      if (p.addFallbackFont(new Uint8Array(await (await fetch(u)).arrayBuffer()))) ok++;
    return { ok, ms: performance.now() - t };
  },
  async open({ bytes, opfs, password, forms = true }) {
    const { p } = await ready;
    const t = performance.now();
    const data = opfs ? await readOpfs(opfs) : new Uint8Array(bytes);
    const tRead = performance.now();
    const h = p.open(data, password);
    if (!h.ok) return { ok: false, error: h.error };
    if (forms) p.initForms(h);
    const id = nextDoc++;
    docs.set(id, h);
    return {
      ok: true,
      doc: id,
      pages: h.pages,
      readMs: tRead - t,
      openMs: performance.now() - tRead,
    };
  },
  async render({ doc, page, scale, wantPixels = true }) {
    const { p } = await ready;
    const r = p.render(docs.get(doc), page, scale);
    if (!r.ok) return r;
    const out = { ok: true, w: r.w, h: r.h, rasterMs: r.rasterMs };
    if (wantPixels) {
      out.rgba = r.rgba.buffer;
      out.transfer = [r.rgba.buffer];
    }
    return out;
  },
  async text({ doc, page }) {
    const { p } = await ready;
    const h = docs.get(doc);
    const size = p.pageSize(h, page);
    const t = p.text(h, page);
    return { ...t, size };
  },
  async close({ doc }) {
    const { p } = await ready;
    p.close(docs.get(doc));
    docs.delete(doc);
    return {};
  },
  async heap() {
    const { p } = await ready;
    return { heap: p.wasmHeapBytes() };
  },
};

self.onmessage = async ({ data }) => {
  try {
    const r = await ops[data.op](data);
    const transfer = r.transfer ?? [];
    delete r.transfer;
    postMessage({ id: data.id, ...r }, transfer);
  } catch (e) {
    postMessage({ id: data.id, ok: false, error: `exception: ${e?.message ?? e}` });
  }
};
