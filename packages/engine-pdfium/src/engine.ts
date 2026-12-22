/**
 * The PDFium adapter (P1-10): the `loader`, `renderer` and `text` roles of @anypdf/engine-api over
 * the vendored PDFium WASM (ADR-0002). One adapter wraps one WASM instance, which is single-threaded:
 * the P1-08 job system runs one adapter per worker and pools workers (architecture §4.3).
 *
 * What the P0-03 spike asked of this adapter (docs/spikes/P0-03-engine-spikes.md §2):
 * - Every document is opened with the form-fill environment, and pages are drawn with
 *   `FPDF_FFLDraw`, so NeedAppearances field values are visible.
 * - Fallback fonts are registered on demand ({@link PdfiumEngine.registerFallbackFont}); the caller
 *   loads them from font packs (this package makes no network calls).
 * - Text never contains C0 control characters (text-runs.ts).
 * - Pixels leave the WASM heap in one copy into a buffer the caller owns and can transfer.
 *
 * Every method rejects asynchronously with an EngineError. After a WASM trap the instance is
 * unusable: every later call rejects with `engine-crashed`, and the job system replaces the worker.
 */
import {
  EngineError,
  normaliseRotation,
  sourceBytes,
  throwIfAborted,
  toEngineError,
  type EngineAdapter,
  type EngineErrorCode,
  type Loader,
  type OpenOptions,
  type OperationOptions,
  type OutlineItem,
  type PageInfo,
  type PageText,
  type PdfHandle,
  type PdfSource,
  type RawImage,
  type Rect,
  type Renderer,
  type RenderOptions,
  type Rgba,
  type Rotation,
  type TextExtractor,
} from '@anypdf/engine-api';
import { rectToView, viewSize, type PageBox } from './geometry';
import {
  FPDF_ANNOT,
  FPDF_ERR,
  FPDF_PAGEOBJ,
  FPDF_REVERSE_BYTE_ORDER,
  PDFACTION_GOTO,
  type PdfiumModule,
} from './module';
import { buildPageText, isDroppedCodePoint, type RawChar } from './text-runs';

export const PDFIUM_ENGINE_ID = 'pdfium';
/** Upstream runtime and version, from wasm/manifest.json. */
export const PDFIUM_VERSION = '@embedpdf/engine-runtime-wasm32 3.6.0';
/** SPDX of what the adapter ships with the WASM (wasm/manifest.json `licence.spdx`). */
export const PDFIUM_LICENCE =
  'Apache-2.0 AND BSD-3-Clause AND FTL AND IJG AND Zlib AND libpng-2.0 AND BSD-2-Clause AND MIT AND libtiff';

/**
 * Default pixel cap per render: 2^25 px (about 33.5 MP, 128 MiB of RGBA in the heap plus the same
 * again for the copy handed out). A3 at 300 DPI is 17.5 MP; a 200 × 200 inch page at 300 DPI
 * (memory.md, P0-03) would be 3.6 GP and is refused.
 */
export const DEFAULT_MAX_PIXELS = 2 ** 25;

export interface PdfiumEngineOptions {
  /**
   * Creates the WASM module. In a worker: the default export of the `embedpdf.browser.js` glue
   * served from `/engines/` (or loaded from a pack), called with `locateFile` or `wasmBinary`. In
   * Node tests: `instantiatePdfiumForNode()` from `@anypdf/engine-pdfium/testing`.
   */
  readonly instantiate: () => Promise<PdfiumModule>;
  /** Largest render in pixels. Default {@link DEFAULT_MAX_PIXELS}. */
  readonly maxPixels?: number;
}

export interface PdfiumEngine extends EngineAdapter {
  /**
   * Registers a font (TrueType or OpenType bytes) as a fallback for characters that no font of the
   * page can draw, such as a non-embedded CJK font (P0-03 §2 row 4: drawn blank otherwise). The
   * bytes are copied into the WASM heap and kept until the engine is disposed. Register per script,
   * when a page needs it, because each font costs heap and about 0.15 s (P0-03).
   * Lower `tier` is tried first.
   */
  registerFallbackFont(font: Uint8Array, options?: { tier?: number }): Promise<void>;
  /**
   * What one page is made of, without rendering it: enough to tell a scanned page (a picture of a
   * page with no text layer) from a born-digital one (P1-14 smart drop). PDFium-only, not a role:
   * no other engine needs it yet.
   */
  pageContent(
    handle: PdfHandle,
    pageIndex: number,
    options?: OperationOptions,
  ): Promise<PageContent>;
}

/** A summary of one page's content objects and text layer (`PdfiumEngine.pageContent`). */
export interface PageContent {
  /**
   * Characters in the page's text layer, visible or not (an OCR layer is invisible text), leaving
   * out whitespace and characters PDFium generated itself.
   */
  readonly textChars: number;
  /** Image objects on the page, including those inside form XObjects. */
  readonly images: number;
  /**
   * Share of the page box covered by images (0–1): the sum of each image's bounds clipped to the
   * page, capped at 1. An image inside a form XObject counts with the form's bounds.
   */
  readonly imageCoverage: number;
  /** Vector path objects (drawings, rules, outlined text), including those inside form XObjects. */
  readonly paths: number;
}

interface OpenDocument {
  readonly handle: PdfHandle;
  readonly doc: number;
  readonly data: number;
  readonly formInfo: number;
  readonly form: number;
  infos: readonly PageInfo[] | undefined;
}

/** Size of FPDF_FORMFILLINFO version 2 on wasm32 is under 200 bytes; zeroed callbacks are allowed. */
const FORM_INFO_BYTES = 512;
const FONT_NAME_BYTES = 256;
const BOX_EPSILON = 1e-6;
/** Placeholder size for an unloadable first page (points). */
const LETTER = { width: 612, height: 792 } as const;
/**
 * Outline limits: a hostile file can make the bookmark tree cyclic or huge. Deeper levels and items
 * past the cap are dropped (PDFium's own sibling walk is not cycle-safe either; a visited set stops it).
 */
const OUTLINE_MAX_DEPTH = 32;
const OUTLINE_MAX_ITEMS = 10_000;
const OUTLINE_TITLE_BYTES = 2048;
/** Page objects `pageContent` visits at most, nested forms included (a hostile page can hold millions). */
const CONTENT_MAX_OBJECTS = 100_000;
/** Form XObjects nest at most this deep before `pageContent` stops descending. */
const CONTENT_MAX_DEPTH = 8;

let nextInstance = 1;

export async function createPdfiumEngine(options: PdfiumEngineOptions): Promise<PdfiumEngine> {
  let m: PdfiumModule;
  try {
    m = await options.instantiate();
    m._FPDF_InitLibrary();
  } catch (error) {
    throw new EngineError('engine-unavailable', 'The PDFium WASM module failed to load.', {
      engineId: PDFIUM_ENGINE_ID,
      cause: error,
    });
  }
  return new Adapter(m, options.maxPixels ?? DEFAULT_MAX_PIXELS);
}

class Adapter implements PdfiumEngine {
  readonly info = {
    id: PDFIUM_ENGINE_ID,
    version: PDFIUM_VERSION,
    licence: PDFIUM_LICENCE,
  };
  readonly roles: PdfiumEngine['roles'];

  private readonly m: PdfiumModule;
  private readonly maxPixels: number;
  private readonly instance = nextInstance++;
  private readonly docs = new Map<string, OpenDocument>();
  private readonly fonts: number[] = [];
  private nextHandle = 1;
  private state: 'ready' | 'crashed' | 'disposed' = 'ready';
  /** Scratch memory for out-parameters (FS_RECTF, font names). */
  private readonly scratch: number;

  constructor(m: PdfiumModule, maxPixels: number) {
    this.m = m;
    this.maxPixels = maxPixels;
    this.scratch = this.alloc(FONT_NAME_BYTES + 32);

    const loader: Loader = {
      capabilities: { repairsOnOpen: true, outline: true },
      open: (source, opts) => this.open(source, opts ?? {}),
      pageInfos: (handle, opts) => this.run(opts, () => this.pageInfos(this.resolve(handle))),
      outline: (handle, opts) => this.run(opts, () => this.outline(this.resolve(handle))),
      close: (handle) => this.close(handle),
    };
    const renderer: Renderer = {
      capabilities: {
        regions: true,
        annotations: true,
        forms: true,
        transparentBackground: true,
        maxPixels,
      },
      renderPage: (handle, pageIndex, opts) =>
        this.run(opts, () => this.render(this.resolve(handle), pageIndex, opts)),
    };
    const text: TextExtractor = {
      capabilities: { charBoxes: true, fontInfo: true },
      pageText: (handle, pageIndex, opts) =>
        this.run(opts, () => this.pageText(this.resolve(handle), pageIndex)),
    };
    this.roles = { loader, renderer, text };
  }

  // ------------------------------------------------------------------ plumbing

  private fail(code: EngineErrorCode, message: string, details?: EngineError['details']): never {
    throw new EngineError(code, message, {
      engineId: PDFIUM_ENGINE_ID,
      ...(details === undefined ? {} : { details }),
    });
  }

  /** Runs synchronous engine work asynchronously, with the abort, crash and error rules. */
  private run<T>(opts: OperationOptions | undefined, body: () => T): Promise<T> {
    return Promise.resolve().then(() => this.guard(opts?.signal, body));
  }

  private guard<T>(signal: AbortSignal | undefined, body: () => T): T {
    if (this.state === 'crashed') {
      this.fail('engine-crashed', 'The PDFium instance trapped earlier; restart its worker.');
    }
    if (this.state === 'disposed') this.fail('engine-unavailable', 'The engine was disposed.');
    throwIfAborted(signal, PDFIUM_ENGINE_ID);
    try {
      return body();
    } catch (error) {
      const engineError = toEngineError(error, PDFIUM_ENGINE_ID);
      if (engineError.code === 'engine-crashed') this.state = 'crashed';
      throw engineError;
    }
  }

  private alloc(size: number): number {
    const ptr = this.m._malloc(Math.max(1, size));
    if (ptr === 0) this.fail('out-of-memory', 'The PDFium heap is full.', { bytes: size });
    return ptr;
  }

  private resolve(handle: PdfHandle): OpenDocument {
    const doc = handle.engineId === PDFIUM_ENGINE_ID ? this.docs.get(handle.id) : undefined;
    return doc ?? this.fail('invalid-handle', 'The handle is closed or belongs to another engine.');
  }

  private checkPage(doc: OpenDocument, pageIndex: number): void {
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= doc.handle.pageCount) {
      this.fail('invalid-argument', `Page index ${String(pageIndex)} is out of range.`);
    }
  }

  /** Loads a page with the form-fill hooks, runs `body`, and always closes it. */
  private withPage<T>(doc: OpenDocument, pageIndex: number, body: (page: number) => T): T {
    this.checkPage(doc, pageIndex);
    const page = this.m._FPDF_LoadPage(doc.doc, pageIndex);
    if (page === 0) {
      this.fail('damaged-file', `Page ${String(pageIndex)} could not be loaded.`, {
        pdfiumError: this.m._FPDF_GetLastError(),
      });
    }
    if (doc.form !== 0) this.m._FORM_OnAfterLoadPage(page, doc.form);
    try {
      return body(page);
    } finally {
      if (doc.form !== 0) this.m._FORM_OnBeforeClosePage(page, doc.form);
      this.m._FPDF_ClosePage(page);
    }
  }

  private pageGeometry(page: number): { box: PageBox; rotation: Rotation } {
    const rect = this.scratch;
    let box: PageBox;
    if (this.m._FPDF_GetPageBoundingBox(page, rect) !== 0) {
      const f = this.m.HEAPF32;
      const [left = 0, top = 0, right = 0, bottom = 0] = f.subarray(rect / 4, rect / 4 + 4);
      box = { left, bottom: Math.min(bottom, top), right, top: Math.max(bottom, top) };
    } else {
      // No box: fall back to the rotated size at the origin.
      box = {
        left: 0,
        bottom: 0,
        right: this.m._FPDF_GetPageWidthF(page),
        top: this.m._FPDF_GetPageHeightF(page),
      };
    }
    const rotation = normaliseRotation(this.m._FPDFPage_GetRotation(page) * 90) ?? 0;
    return { box, rotation };
  }

  // ------------------------------------------------------------------ loader

  private async open(source: PdfSource, opts: OpenOptions): Promise<PdfHandle> {
    this.guard(opts.signal, () => undefined);
    let bytes: Uint8Array;
    try {
      bytes = await sourceBytes(source);
    } catch (error) {
      throw toEngineError(error, PDFIUM_ENGINE_ID);
    }
    return this.guard(opts.signal, () => this.load(bytes, opts.password));
  }

  private load(bytes: Uint8Array, password: string | undefined): PdfHandle {
    if (bytes.length === 0) this.fail('not-a-pdf', 'The file is empty.');
    const m = this.m;
    // PDFium reads the file in place for the document's lifetime: copy it into the heap once
    // (architecture §4.3). The caller's bytes are never touched.
    const data = this.alloc(bytes.length);
    m.HEAPU8.set(bytes, data);
    let pw = 0;
    let pwBytes = 0;
    let doc: number;
    try {
      if (password !== undefined) {
        const encoded = new TextEncoder().encode(password);
        pwBytes = encoded.length + 1;
        pw = this.alloc(pwBytes);
        m.HEAPU8.set(encoded, pw);
        m.HEAPU8[pw + encoded.length] = 0;
      }
      doc = m._FPDF_LoadMemDocument64(data, bytes.length, pw);
      if (doc === 0) this.openFailed(m._FPDF_GetLastError(), bytes, password);
    } catch (error) {
      m._free(data);
      throw error;
    } finally {
      if (pw !== 0) {
        m.HEAPU8.fill(0, pw, pw + pwBytes); // don't leave the password in the heap
        m._free(pw);
      }
    }

    const pageCount = m._FPDF_GetPageCount(doc);
    const encrypted = m._FPDF_GetSecurityHandlerRevision(doc) !== -1;

    // Form-fill environment, with no callbacks and no JavaScript platform (ADR-0006: PDF
    // JavaScript is never executed). The struct must outlive the environment.
    const formInfo = this.alloc(FORM_INFO_BYTES);
    m.HEAPU8.fill(0, formInfo, formInfo + FORM_INFO_BYTES);
    m.HEAP32[formInfo / 4] = 2; // version
    const form = m._FPDFDOC_InitFormFillEnvironment(doc, formInfo);

    const handle: PdfHandle = {
      id: `${PDFIUM_ENGINE_ID}:${String(this.instance)}:${String(this.nextHandle++)}`,
      engineId: PDFIUM_ENGINE_ID,
      pageCount,
      encrypted,
    };
    this.docs.set(handle.id, { handle, doc, data, formInfo, form, infos: undefined });
    return handle;
  }

  private openFailed(code: number, bytes: Uint8Array, password: string | undefined): never {
    const details = { pdfiumError: code };
    switch (code) {
      case FPDF_ERR.password:
        return password === undefined
          ? this.fail('password-required', 'The document needs a password.', details)
          : this.fail('wrong-password', 'The password is wrong.', details);
      case FPDF_ERR.security:
        return this.fail('unsupported-feature', 'Unsupported security handler.', details);
      case FPDF_ERR.format:
      case FPDF_ERR.file:
        return looksLikePdf(bytes)
          ? this.fail('damaged-file', 'The PDF is too damaged to open.', details)
          : this.fail('not-a-pdf', 'No PDF header or objects.', details);
      default:
        return this.fail('internal', 'PDFium could not open the document.', details);
    }
  }

  private pageInfos(doc: OpenDocument): readonly PageInfo[] {
    if (doc.infos !== undefined) return doc.infos;
    const infos: PageInfo[] = [];
    for (let index = 0; index < doc.handle.pageCount; index++) {
      const page = this.m._FPDF_LoadPage(doc.doc, index);
      if (page === 0) {
        // A page that cannot be loaded (missing page object, /Count larger than the page tree)
        // must not hide the others: it takes the size of the page before it (US Letter for the
        // first), and rendering or reading it rejects with `damaged-file`.
        const before = infos[index - 1];
        infos.push({
          index,
          width: before?.width ?? LETTER.width,
          height: before?.height ?? LETTER.height,
          rotation: before?.rotation ?? 0,
          damaged: true,
        });
        continue;
      }
      try {
        const { box, rotation } = this.pageGeometry(page);
        infos.push({ index, width: box.right - box.left, height: box.top - box.bottom, rotation });
      } finally {
        this.m._FPDF_ClosePage(page);
      }
    }
    doc.infos = infos;
    return infos;
  }

  private outline(doc: OpenDocument): readonly OutlineItem[] {
    const m = this.m;
    const visited = new Set<number>();
    const title = this.alloc(OUTLINE_TITLE_BYTES);
    let count = 0;
    const children = (parent: number, depth: number): OutlineItem[] => {
      const items: OutlineItem[] = [];
      if (depth >= OUTLINE_MAX_DEPTH) return items;
      let bookmark = m._FPDFBookmark_GetFirstChild(doc.doc, parent);
      while (bookmark !== 0 && !visited.has(bookmark) && count < OUTLINE_MAX_ITEMS) {
        visited.add(bookmark);
        count++;
        const pageIndex = this.bookmarkPage(doc, bookmark);
        items.push({
          title: this.bookmarkTitle(bookmark, title),
          ...(pageIndex === undefined ? {} : { pageIndex }),
          children: children(bookmark, depth + 1),
        });
        bookmark = m._FPDFBookmark_GetNextSibling(doc.doc, bookmark);
      }
      return items;
    };
    try {
      return children(0, 0);
    } finally {
      m._free(title);
    }
  }

  private bookmarkTitle(bookmark: number, buffer: number): string {
    const m = this.m;
    const needed = m._FPDFBookmark_GetTitle(bookmark, buffer, OUTLINE_TITLE_BYTES);
    if (needed <= 2) return '';
    const bytes = m.HEAPU8.slice(buffer, buffer + Math.min(needed, OUTLINE_TITLE_BYTES) - 2);
    const text = new TextDecoder('utf-16le').decode(bytes.subarray(0, bytes.length & ~1));
    let out = '';
    for (const ch of text) {
      const cp = ch.codePointAt(0) ?? 0;
      if (cp === 0) break;
      out += isDroppedCodePoint(cp) || cp === 0x0a || cp === 0x09 ? ' ' : ch;
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  private bookmarkPage(doc: OpenDocument, bookmark: number): number | undefined {
    const m = this.m;
    let dest = m._FPDFBookmark_GetDest(doc.doc, bookmark);
    if (dest === 0) {
      const action = m._FPDFBookmark_GetAction(bookmark);
      if (action !== 0 && m._FPDFAction_GetType(action) === PDFACTION_GOTO) {
        dest = m._FPDFAction_GetDest(doc.doc, action);
      }
    }
    if (dest === 0) return undefined;
    const index = m._FPDFDest_GetDestPageIndex(doc.doc, dest);
    return index >= 0 && index < doc.handle.pageCount ? index : undefined;
  }

  private close(handle: PdfHandle): Promise<void> {
    return Promise.resolve().then(() => {
      const doc = handle.engineId === PDFIUM_ENGINE_ID ? this.docs.get(handle.id) : undefined;
      if (doc === undefined) return;
      this.docs.delete(handle.id);
      if (this.state !== 'ready') return; // A crashed heap is dropped with its worker.
      this.release(doc);
    });
  }

  private release(doc: OpenDocument): void {
    if (doc.form !== 0) this.m._FPDFDOC_ExitFormFillEnvironment(doc.form);
    this.m._FPDF_CloseDocument(doc.doc);
    this.m._free(doc.formInfo);
    this.m._free(doc.data);
  }

  // ------------------------------------------------------------------ renderer

  private render(doc: OpenDocument, pageIndex: number, opts: RenderOptions): RawImage {
    const { scale } = opts;
    if (!(scale > 0) || !Number.isFinite(scale))
      this.fail('invalid-argument', 'Scale must be > 0.');
    this.checkPage(doc, pageIndex);
    return this.withPage(doc, pageIndex, (page) => {
      const m = this.m;
      const view = { width: m._FPDF_GetPageWidthF(page), height: m._FPDF_GetPageHeightF(page) };
      const region = opts.region ?? { x: 0, y: 0, ...view };
      checkRegion(region, view, (message) => this.fail('invalid-argument', message));
      const width = Math.max(1, Math.round(region.width * scale));
      const height = Math.max(1, Math.round(region.height * scale));
      if (width * height > this.maxPixels) {
        this.fail('limit-exceeded', 'The render exceeds the pixel cap.', {
          pixels: width * height,
          maxPixels: this.maxPixels,
        });
      }

      // BGRA bitmap, rendered as RGBA (FPDF_REVERSE_BYTE_ORDER). FillRect ignores the flag and
      // writes BGRA, so the background is given with red and blue swapped.
      const bitmap = m._FPDFBitmap_Create(width, height, 1);
      if (bitmap === 0) this.fail('out-of-memory', 'No memory for the bitmap.', { width, height });
      try {
        m._FPDFBitmap_FillRect(bitmap, 0, 0, width, height, fillColour(opts.background));
        // The whole page is laid out at `scale` and shifted so the region lands at (0, 0); PDFium
        // clips to the bitmap. /Rotate is applied by PDFium (rotate argument 0 = as displayed).
        const startX = -Math.round(region.x * scale);
        const startY = -Math.round(region.y * scale);
        const sizeX = Math.max(1, Math.round(view.width * scale));
        const sizeY = Math.max(1, Math.round(view.height * scale));
        const flags = FPDF_REVERSE_BYTE_ORDER | (opts.annotations === false ? 0 : FPDF_ANNOT);
        m._FPDF_RenderPageBitmap(bitmap, page, startX, startY, sizeX, sizeY, 0, flags);
        // Form widgets are not drawn by FPDF_RenderPageBitmap; FPDF_FFLDraw draws them, including
        // NeedAppearances values (ADR-0002 §3 point 5).
        if (opts.forms !== false && doc.form !== 0) {
          m._FPDF_FFLDraw(doc.form, bitmap, page, startX, startY, sizeX, sizeY, 0, flags);
        }
        // The hand-off: one copy of the whole bitmap out of the heap into a buffer the caller owns
        // and can transfer (still-open.md "300 DPI pixel hand-off"; see README for measurements).
        const stride = m._FPDFBitmap_GetStride(bitmap);
        const buffer = m._FPDFBitmap_GetBuffer(bitmap);
        const pixels = m.HEAPU8.slice(buffer, buffer + stride * height);
        return {
          width,
          height,
          stride,
          format: 'rgba8',
          data: new Uint8ClampedArray(pixels.buffer),
        };
      } finally {
        m._FPDFBitmap_Destroy(bitmap);
      }
    });
  }

  // ------------------------------------------------------------------ text

  private pageText(doc: OpenDocument, pageIndex: number): PageText {
    this.checkPage(doc, pageIndex);
    return this.withPage(doc, pageIndex, (page) => {
      const m = this.m;
      const { box: pageBox, rotation } = this.pageGeometry(page);
      const view = viewSize(pageBox, rotation);
      const textPage = m._FPDFText_LoadPage(page);
      if (textPage === 0) this.fail('damaged-file', 'The page text could not be read.');
      try {
        const count = m._FPDFText_CountChars(textPage);
        const rect = this.scratch;
        const nameBuffer = this.scratch + 32;
        const fontNames = new Map<number, string | undefined>();
        const chars: RawChar[] = [];
        for (let i = 0; i < count; i++) {
          const codePoint = m._FPDFText_GetUnicode(textPage, i) >>> 0;
          const generated = m._FPDFText_IsGenerated(textPage, i) === 1;
          let box: Rect | undefined;
          if (!generated && m._FPDFText_GetLooseCharBox(textPage, i, rect) !== 0) {
            const f = m.HEAPF32;
            const [left = 0, top = 0, right = 0, bottom = 0] = f.subarray(rect / 4, rect / 4 + 4);
            if (right - left > BOX_EPSILON || Math.abs(top - bottom) > BOX_EPSILON) {
              box = rectToView(pageBox, rotation, {
                left: Math.min(left, right),
                right: Math.max(left, right),
                bottom: Math.min(bottom, top),
                top: Math.max(bottom, top),
              });
            }
          }
          let fontName: string | undefined;
          let fontSize: number | undefined;
          if (!generated) {
            const object = m._FPDFText_GetTextObject(textPage, i);
            if (fontNames.has(object)) {
              fontName = fontNames.get(object);
            } else {
              const length = m._FPDFText_GetFontInfo(textPage, i, nameBuffer, FONT_NAME_BYTES, 0);
              fontName =
                length > 1 && length <= FONT_NAME_BYTES ? m.UTF8ToString(nameBuffer) : undefined;
              fontNames.set(object, fontName);
            }
            fontSize = m._FPDFText_GetFontSize(textPage, i);
          }
          chars.push({ codePoint, generated, box, fontName, fontSize });
        }
        return buildPageText(chars, view);
      } finally {
        m._FPDFText_ClosePage(textPage);
      }
    });
  }

  // ------------------------------------------------------------------ extras

  pageContent(handle: PdfHandle, pageIndex: number, opts?: OperationOptions): Promise<PageContent> {
    return this.run(opts, () => {
      const doc = this.resolve(handle);
      return this.withPage(doc, pageIndex, (page) => this.summarise(page));
    });
  }

  private summarise(page: number): PageContent {
    const m = this.m;
    const { box } = this.pageGeometry(page);
    const pageArea = Math.max(BOX_EPSILON, (box.right - box.left) * (box.top - box.bottom));
    const rect = this.scratch;
    const bounds = (object: number): number => {
      if (m._FPDFPageObj_GetBounds(object, rect, rect + 4, rect + 8, rect + 12) === 0) return 0;
      const [left = 0, bottom = 0, right = 0, top = 0] = m.HEAPF32.subarray(rect / 4, rect / 4 + 4);
      const w = Math.min(right, box.right) - Math.max(left, box.left);
      const h = Math.min(top, box.top) - Math.max(bottom, box.bottom);
      return w > 0 && h > 0 ? w * h : 0;
    };
    let images = 0;
    let paths = 0;
    let covered = 0;
    let visited = 0;
    /** Counts the objects of a page (form 0) or form XObject; true if it holds an image. */
    const walk = (form: number, depth: number): boolean => {
      const count = form === 0 ? m._FPDFPage_CountObjects(page) : m._FPDFFormObj_CountObjects(form);
      let hasImage = false;
      for (let i = 0; i < count && visited < CONTENT_MAX_OBJECTS; i++) {
        visited++;
        const object =
          form === 0 ? m._FPDFPage_GetObject(page, i) : m._FPDFFormObj_GetObject(form, i);
        if (object === 0) continue;
        const type = m._FPDFPageObj_GetType(object);
        if (type === FPDF_PAGEOBJ.image) {
          images++;
          hasImage = true;
          if (form === 0) covered += bounds(object);
        } else if (type === FPDF_PAGEOBJ.path) {
          paths++;
        } else if (type === FPDF_PAGEOBJ.form && depth < CONTENT_MAX_DEPTH) {
          const inner = walk(object, depth + 1);
          if (inner && form === 0) covered += bounds(object);
          hasImage ||= inner;
        }
      }
      return hasImage;
    };
    walk(0, 0);

    let textChars = 0;
    const textPage = m._FPDFText_LoadPage(page);
    if (textPage !== 0) {
      try {
        const count = m._FPDFText_CountChars(textPage);
        for (let i = 0; i < count; i++) {
          if (m._FPDFText_IsGenerated(textPage, i) === 1) continue;
          const cp = m._FPDFText_GetUnicode(textPage, i) >>> 0;
          if (isDroppedCodePoint(cp) || /\s/u.test(String.fromCodePoint(cp))) continue;
          textChars++;
        }
      } finally {
        m._FPDFText_ClosePage(textPage);
      }
    }
    return { textChars, images, imageCoverage: Math.min(1, covered / pageArea), paths };
  }

  registerFallbackFont(font: Uint8Array, options: { tier?: number } = {}): Promise<void> {
    return this.run(undefined, () => {
      if (font.length === 0) this.fail('invalid-argument', 'The font is empty.');
      const ptr = this.alloc(font.length);
      this.m.HEAPU8.set(font, ptr);
      const id = this.m._EPDFFont_RegisterMemFont(0, 400, 0, ptr, font.length);
      if (id === 0 || this.m._EPDFFont_AddFallbackFont(id, options.tier ?? 0) === 0) {
        this.m._free(ptr);
        this.fail('invalid-argument', 'PDFium did not accept the font.');
      }
      this.fonts.push(ptr); // PDFium reads the font in place: kept until dispose.
    });
  }

  dispose(): Promise<void> {
    return Promise.resolve().then(() => {
      if (this.state === 'disposed') return;
      const wasReady = this.state === 'ready';
      this.state = 'disposed';
      if (!wasReady) {
        this.docs.clear();
        return;
      }
      for (const doc of this.docs.values()) this.release(doc);
      this.docs.clear();
      this.m._FPDF_DestroyLibrary();
      for (const ptr of this.fonts) this.m._free(ptr);
      this.m._free(this.scratch);
    });
  }
}

/**
 * Tells a damaged PDF from something else when PDFium reports a format error: a `%PDF-` header, or
 * an indirect object (`12 0 obj`), within the first 64 KiB. PDFium refuses a header after 1 KiB of
 * junk (corpus `damaged-garbage-before-header`); such a file still counts as a damaged PDF here.
 */
function looksLikePdf(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 65_536));
  return head.includes('%PDF-') || /\b\d+\s+\d+\s+obj\b/.test(head);
}

function checkRegion(
  region: Rect,
  view: { width: number; height: number },
  fail: (message: string) => never,
): void {
  const eps = 1e-3;
  const values = [region.x, region.y, region.width, region.height];
  if (
    values.some((v) => !Number.isFinite(v)) ||
    !(region.width > 0 && region.height > 0) ||
    region.x < -eps ||
    region.y < -eps ||
    region.x + region.width > view.width + eps ||
    region.y + region.height > view.height + eps
  ) {
    fail('The region is empty or outside the page.');
  }
}

/** 0xAARRGGBB with red and blue swapped, so FillRect's BGRA write reads back as RGBA. */
function fillColour(background: Rgba | undefined): number {
  const { r, g, b, a } = background ?? { r: 255, g: 255, b: 255, a: 255 };
  const c = (v: number): number => Math.min(255, Math.max(0, Math.round(v)));
  return ((c(a) << 24) | (c(b) << 16) | (c(g) << 8) | c(r)) >>> 0;
}
