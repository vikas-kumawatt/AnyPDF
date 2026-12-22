/**
 * The part of the PDFium WASM module (vendored `@embedpdf/engine-runtime-wasm32`, wasm/manifest.json)
 * that this adapter calls. Pointers and handles are byte offsets into the WASM heap (wasm32, so
 * `size_t` is 32 bits). Booleans come back as 0 or 1.
 *
 * The heap views can be replaced when memory grows: read `HEAPU8` and friends again after any call
 * that may allocate, never keep them across calls.
 */
export interface PdfiumModule {
  readonly HEAPU8: Uint8Array;
  readonly HEAP32: Int32Array;
  readonly HEAPF32: Float32Array;

  _malloc(size: number): number;
  _free(ptr: number): void;

  _FPDF_InitLibrary(): void;
  _FPDF_DestroyLibrary(): void;
  _FPDF_GetLastError(): number;

  _FPDF_LoadMemDocument64(data: number, size: number, password: number): number;
  _FPDF_CloseDocument(doc: number): void;
  _FPDF_GetPageCount(doc: number): number;
  /** -1 if the document is not encrypted. */
  _FPDF_GetSecurityHandlerRevision(doc: number): number;

  _FPDF_LoadPage(doc: number, index: number): number;
  _FPDF_ClosePage(page: number): void;
  /** Width of the page in points with `/Rotate` applied (checked in P1-10). */
  _FPDF_GetPageWidthF(page: number): number;
  _FPDF_GetPageHeightF(page: number): number;
  /** FS_RECTF {left, top, right, bottom}: the media box intersected with the crop box. */
  _FPDF_GetPageBoundingBox(page: number, rect: number): number;
  /** 0–3: quarter turns clockwise. */
  _FPDFPage_GetRotation(page: number): number;

  _FPDFBitmap_Create(width: number, height: number, alpha: number): number;
  /** Colour is 0xAARRGGBB, written in BGRA byte order whatever the render flags. */
  _FPDFBitmap_FillRect(
    bitmap: number,
    left: number,
    top: number,
    width: number,
    height: number,
    color: number,
  ): number;
  _FPDFBitmap_GetBuffer(bitmap: number): number;
  _FPDFBitmap_GetStride(bitmap: number): number;
  _FPDFBitmap_Destroy(bitmap: number): void;
  _FPDF_RenderPageBitmap(
    bitmap: number,
    page: number,
    startX: number,
    startY: number,
    sizeX: number,
    sizeY: number,
    rotate: number,
    flags: number,
  ): void;

  _FPDFDOC_InitFormFillEnvironment(doc: number, formInfo: number): number;
  _FPDFDOC_ExitFormFillEnvironment(form: number): void;
  _FORM_OnAfterLoadPage(page: number, form: number): void;
  _FORM_OnBeforeClosePage(page: number, form: number): void;
  _FPDF_FFLDraw(
    form: number,
    bitmap: number,
    page: number,
    startX: number,
    startY: number,
    sizeX: number,
    sizeY: number,
    rotate: number,
    flags: number,
  ): void;

  _FPDFText_LoadPage(page: number): number;
  _FPDFText_ClosePage(textPage: number): void;
  _FPDFText_CountChars(textPage: number): number;
  /** A full code point (wchar_t is 32 bits in this build); read with `>>> 0`. */
  _FPDFText_GetUnicode(textPage: number, index: number): number;
  _FPDFText_IsGenerated(textPage: number, index: number): number;
  /** FS_RECTF {left, top, right, bottom} in page space; the line-height box. */
  _FPDFText_GetLooseCharBox(textPage: number, index: number, rect: number): number;
  _FPDFText_GetFontSize(textPage: number, index: number): number;
  /** Writes the font name as UTF-8; returns the length needed, including the NUL. */
  _FPDFText_GetFontInfo(
    textPage: number,
    index: number,
    buffer: number,
    length: number,
    flags: number,
  ): number;
  _FPDFText_GetTextObject(textPage: number, index: number): number;

  /** First child of `bookmark`, or the first top-level bookmark when `bookmark` is 0; 0 if none. */
  _FPDFBookmark_GetFirstChild(doc: number, bookmark: number): number;
  _FPDFBookmark_GetNextSibling(doc: number, bookmark: number): number;
  /** Writes the title as UTF-16LE with a NUL; returns the bytes needed, including the NUL. */
  _FPDFBookmark_GetTitle(bookmark: number, buffer: number, length: number): number;
  _FPDFBookmark_GetDest(doc: number, bookmark: number): number;
  _FPDFBookmark_GetAction(bookmark: number): number;
  /** PDFACTION_GOTO = 1. */
  _FPDFAction_GetType(action: number): number;
  _FPDFAction_GetDest(doc: number, action: number): number;
  /** -1 when the destination is not a page of this document. */
  _FPDFDest_GetDestPageIndex(doc: number, dest: number): number;

  // fpdf_edit.h: page objects, read only (P1-14 `pageContent`: is this page a scan?).
  _FPDFPage_CountObjects(page: number): number;
  _FPDFPage_GetObject(page: number, index: number): number;
  /** One of {@link FPDF_PAGEOBJ}. */
  _FPDFPageObj_GetType(object: number): number;
  /** Writes left, bottom, right, top (floats) to the four pointers, in page space; 0 on failure. */
  _FPDFPageObj_GetBounds(
    object: number,
    left: number,
    bottom: number,
    right: number,
    top: number,
  ): number;
  _FPDFFormObj_CountObjects(form: number): number;
  _FPDFFormObj_GetObject(form: number, index: number): number;

  /** EmbedPDF extension: registers font bytes (kept for the module's lifetime); returns a font id or 0. */
  _EPDFFont_RegisterMemFont(
    family: number,
    weight: number,
    italic: number,
    data: number,
    size: number,
  ): number;
  /** EmbedPDF extension: uses a registered font for characters no page font has. */
  _EPDFFont_AddFallbackFont(fontId: number, tier: number): number;

  UTF8ToString(ptr: number, maxBytes?: number): string;
}

/** Emscripten module options this adapter's callers may pass. */
export interface PdfiumModuleOptions {
  /** The `.wasm` bytes, when the caller has them (tests, a pack loaded from Cache Storage). */
  readonly wasmBinary?: ArrayBuffer | Uint8Array;
  /** Maps `embedpdf.wasm` to the URL to load it from (a same-origin `/engines/` path). */
  readonly locateFile?: (file: string) => string;
}

/** The default export of `embedpdf.browser.js` / `embedpdf.node.js`. */
export type PdfiumModuleFactory = (options?: PdfiumModuleOptions) => Promise<PdfiumModule>;

// fpdfview.h
export const FPDF_ANNOT = 0x01;
/** Write RGBA instead of BGRA. */
export const FPDF_REVERSE_BYTE_ORDER = 0x10;

/** FPDFPageObj_GetType values (fpdf_edit.h). */
export const FPDF_PAGEOBJ = { text: 1, path: 2, image: 3, shading: 4, form: 5 } as const;

/** FPDFAction_GetType: go to a destination in this document. */
export const PDFACTION_GOTO = 1;

/** FPDF_GetLastError codes (fpdfview.h). */
export const FPDF_ERR = {
  success: 0,
  unknown: 1,
  file: 2,
  format: 3,
  password: 4,
  security: 5,
  page: 6,
} as const;
