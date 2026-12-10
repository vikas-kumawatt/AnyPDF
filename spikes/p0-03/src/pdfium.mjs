// P0-03 spike: a thin wrapper over the vendored PDFium WASM (@embedpdf/engine-runtime-wasm32 3.6.0)
// C API. Throwaway measurement code, not the P1-10 adapter. Works with both the Node and the
// browser glue: pass the instantiated Emscripten module.

const FPDF_ANNOT = 0x01;
const FPDF_REVERSE_BYTE_ORDER = 0x10; // RGBA instead of BGRA
const FPDF_ERRORS = ['success', 'unknown', 'file', 'format', 'password', 'security', 'page'];

export class Pdfium {
  /** @param {any} m instantiated Emscripten module */
  constructor(m) {
    this.m = m;
    m._FPDF_InitLibrary();
    this.f64 = m._malloc(32); // scratch for 4 doubles
  }

  /** Copies a JS string into the heap as UTF-8 (or 0 for none). Caller frees. */
  cstr(s) {
    if (s === undefined || s === null) return 0;
    const b = new TextEncoder().encode(s);
    const p = this.m._malloc(b.length + 1);
    this.m.HEAPU8.set(b, p);
    this.m.HEAPU8[p + b.length] = 0;
    return p;
  }

  lastError() {
    const e = this.m._FPDF_GetLastError();
    return FPDF_ERRORS[e] ?? `error-${e}`;
  }

  /** @param {Uint8Array} bytes @param {string} [password] */
  open(bytes, password) {
    const m = this.m;
    const ptr = m._malloc(Math.max(1, bytes.length));
    m.HEAPU8.set(bytes, ptr);
    const pw = this.cstr(password);
    const doc = m._FPDF_LoadMemDocument64(ptr, bytes.length, pw);
    if (pw) m._free(pw);
    if (!doc) {
      const error = this.lastError();
      m._free(ptr);
      return { ok: false, error };
    }
    return { ok: true, doc, ptr, pages: m._FPDF_GetPageCount(doc) };
  }

  close(h) {
    if (h.form) this.m._FPDFDOC_ExitFormFillEnvironment(h.form);
    this.m._FPDF_CloseDocument(h.doc);
    this.m._free(h.ptr);
  }

  /** Page size in points. */
  pageSize(h, i) {
    const page = this.m._FPDF_LoadPage(h.doc, i);
    if (!page) return null;
    const w = this.m._FPDF_GetPageWidthF(page);
    const ht = this.m._FPDF_GetPageHeightF(page);
    this.m._FPDF_ClosePage(page);
    return { w, h: ht };
  }

  /**
   * Renders page i at `scale` (1 = 72 DPI) to RGBA on white, with annotation appearances
   * (and form widgets through FPDF_FFLDraw when a form environment is open).
   */
  render(h, i, scale, maxPixels = 40e6) {
    const m = this.m;
    const page = m._FPDF_LoadPage(h.doc, i);
    if (!page) return { ok: false, error: this.lastError() };
    const area = m._FPDF_GetPageWidthF(page) * m._FPDF_GetPageHeightF(page);
    scale = Math.min(scale, Math.sqrt(maxPixels / area)); // same cap as the pdf.js path
    const w = Math.max(1, Math.round(m._FPDF_GetPageWidthF(page) * scale));
    const ht = Math.max(1, Math.round(m._FPDF_GetPageHeightF(page) * scale));
    const bmp = m._FPDFBitmap_Create(w, ht, 0);
    if (!bmp) {
      m._FPDF_ClosePage(page);
      return { ok: false, error: 'bitmap-alloc' };
    }
    if (h.form) m._FORM_OnAfterLoadPage(page, h.form);
    const t0 = performance.now();
    m._FPDFBitmap_FillRect(bmp, 0, 0, w, ht, 0xffffffff);
    m._FPDF_RenderPageBitmap(bmp, page, 0, 0, w, ht, 0, FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER);
    if (h.form)
      m._FPDF_FFLDraw(h.form, bmp, page, 0, 0, w, ht, 0, FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER);
    const rasterMs = performance.now() - t0; // rasterisation only, before the copy out of the WASM heap
    const buf = m._FPDFBitmap_GetBuffer(bmp);
    const stride = m._FPDFBitmap_GetStride(bmp);
    const rgba = new Uint8ClampedArray(w * ht * 4);
    for (let y = 0; y < ht; y++)
      rgba.set(m.HEAPU8.subarray(buf + y * stride, buf + y * stride + w * 4), y * w * 4);
    m._FPDFBitmap_Destroy(bmp);
    if (h.form) m._FORM_OnBeforeClosePage(page, h.form);
    m._FPDF_ClosePage(page);
    return { ok: true, w, h: ht, rgba, rasterMs };
  }

  /** Text of page i plus per-character boxes in PDF user space [l, b, r, t] (tight and loose). */
  text(h, i, { boxes = true } = {}) {
    const m = this.m;
    const page = m._FPDF_LoadPage(h.doc, i);
    if (!page) return null;
    const tp = m._FPDFText_LoadPage(page);
    const n = m._FPDFText_CountChars(tp);
    const buf = m._malloc((n + 1) * 2);
    m._FPDFText_GetText(tp, 0, n, buf);
    const text = n > 0 ? m.UTF16ToString(buf, n * 2) : '';
    m._free(buf);
    let tight, loose;
    if (boxes) {
      tight = new Float32Array(n * 4);
      loose = new Float32Array(n * 4);
      const d = this.f64;
      const fs = this.m._malloc(16); // FS_RECTF: left, top, right, bottom (floats)
      for (let k = 0; k < n; k++) {
        if (m._FPDFText_GetCharBox(tp, k, d, d + 8, d + 16, d + 24)) {
          const v = m.HEAPF64.subarray(d / 8, d / 8 + 4); // left, right, bottom, top
          tight.set([v[0], v[2], v[1], v[3]], k * 4);
        }
        if (m._FPDFText_GetLooseCharBox(tp, k, fs)) {
          const r = m.HEAPF32.subarray(fs / 4, fs / 4 + 4); // left, top, right, bottom
          loose.set([r[0], r[3], r[2], r[1]], k * 4);
        }
      }
      m._free(fs);
    }
    m._FPDFText_ClosePage(tp);
    m._FPDF_ClosePage(page);
    return { text, tight, loose };
  }

  /** Bytes of the document saved with FPDF_SaveAsCopy (flags 0 = full rewrite). */
  save(h) {
    const m = this.m;
    const chunks = [];
    // FPDF_FILEWRITE { int version; int (*WriteBlock)(FPDF_FILEWRITE*, const void*, unsigned long); }
    const fw = m._malloc(8);
    const cb = m.addFunction((_self, data, size) => {
      chunks.push(m.HEAPU8.slice(data, data + size));
      return 1;
    }, 'iiii');
    m.HEAP32[fw / 4] = 1;
    m.HEAP32[fw / 4 + 1] = cb;
    const ok = m._FPDF_SaveAsCopy(h.doc, fw, 0);
    m.removeFunction(cb);
    m._free(fw);
    if (!ok) return null;
    const total = chunks.reduce((a, c) => a + c.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const c of chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }

  /** Opens the form-fill environment (needed to fill fields and to draw widgets). */
  initForms(h) {
    const m = this.m;
    // FPDF_FORMFILLINFO version 2 is 35 pointers/ints; all callbacks null is accepted by PDFium.
    const info = m._malloc(256);
    m.HEAPU8.fill(0, info, info + 256);
    m.HEAP32[info / 4] = 2;
    h.formInfo = info;
    h.form = m._FPDFDOC_InitFormFillEnvironment(h.doc, info);
    return h.form;
  }

  /** Registers a font (bytes) as a fallback for characters no font of the page has (EmbedPDF API). */
  addFallbackFont(bytes, tier = 0) {
    const ptr = this.m._malloc(bytes.length);
    this.m.HEAPU8.set(bytes, ptr); // kept for the module's lifetime
    const id = this.m._EPDFFont_RegisterMemFont(0, 400, 0, ptr, bytes.length);
    return id && this.m._EPDFFont_AddFallbackFont(id, tier);
  }

  wasmHeapBytes() {
    return this.m.HEAPU8.length;
  }
}
