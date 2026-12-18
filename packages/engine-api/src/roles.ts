/**
 * Engine roles (architecture §4.2). Tools never call a WASM library directly: they ask the
 * EngineRegistry for a role and call these interfaces, so an engine can be swapped per role
 * (ADR-0002 §3 point 3).
 *
 * Planned engines (ADR-0002, architecture §4.1):
 * - `loader`, `renderer`, `text`: PDFium (P1-10)
 * - `assembler`: pdf-lib (P1-11)
 * - `structure`: qpdf (P1-12)
 * - `ocr`, `converter`, `codec`: provisional shapes for later phases (P4, P7, P8); they may change
 *   when their first adapter lands, and they have no contract suite yet.
 *
 * Each role exposes `capabilities`: what this engine can do, so tools and the registry can decide
 * without trying. Capability flags describe the engine honestly, including what it loses (for
 * example pdf-lib writes encrypted inputs out decrypted, P0-03 spike (b)).
 *
 * Every method rejects only with an EngineError (see errors.ts).
 */
import type { OperationOptions, PdfSource, RawImage, Rect, Rgba, Rotation } from './types';

// ---------------------------------------------------------------- loader

/**
 * An open document. It belongs to the engine that opened it: pass it only to roles of the same
 * engine (`engineId`). Others reject it with `invalid-handle`, as does every role once it is closed.
 */
export interface PdfHandle {
  /** Unique among the open handles of this engine instance. */
  readonly id: string;
  readonly engineId: string;
  readonly pageCount: number;
  /** True if the file is encrypted, even when it opened with an empty user password. */
  readonly encrypted: boolean;
}

export interface OpenOptions extends OperationOptions {
  /** User or owner password. Ignored for documents that are not encrypted. */
  readonly password?: string;
}

/** Size and rotation of one page. Width and height are of the crop box, before `/Rotate`. */
export interface PageInfo {
  readonly index: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: Rotation;
  /**
   * True when the engine cannot load this page (a missing page object, `/Count` larger than the
   * page tree). Its size is then a placeholder, and rendering or reading it rejects with
   * `damaged-file`; viewers show a per-page error instead of a blank page. Absent means loadable.
   */
  readonly damaged?: true;
}

/** One bookmark of the document outline. */
export interface OutlineItem {
  /** The bookmark title, C0 controls removed. May be empty. */
  readonly title: string;
  /** 0-based page the bookmark goes to; absent when it has no destination in this document. */
  readonly pageIndex?: number;
  readonly children: readonly OutlineItem[];
}

export interface LoaderCapabilities {
  /** Opens damaged files by rebuilding the cross-reference table where possible. */
  readonly repairsOnOpen: boolean;
  /** `outline()` is implemented. Absent means false. */
  readonly outline?: boolean;
}

export interface Loader {
  readonly capabilities: LoaderCapabilities;
  /**
   * Opens a document. Rejects with `not-a-pdf`, `damaged-file`, `password-required`,
   * `wrong-password`, `unsupported-feature`, `out-of-memory` or `aborted`.
   */
  open(source: PdfSource, options?: OpenOptions): Promise<PdfHandle>;
  /** Page sizes and rotations, in page order. */
  pageInfos(handle: PdfHandle, options?: OperationOptions): Promise<readonly PageInfo[]>;
  /**
   * The document outline (bookmarks), in document order. An empty array when there is none.
   * Optional: engines without `capabilities.outline` leave it out.
   */
  outline?(handle: PdfHandle, options?: OperationOptions): Promise<readonly OutlineItem[]>;
  /** Frees the document's engine memory. Closing a closed handle does nothing. */
  close(handle: PdfHandle): Promise<void>;
}

// ---------------------------------------------------------------- renderer

export interface RenderOptions extends OperationOptions {
  /** Pixels per point. 1 renders at 72 DPI; `dpi / 72` for a DPI. Must be > 0. */
  readonly scale: number;
  /** Part of the page to render, in view space points. Default: the whole page. */
  readonly region?: Rect;
  /** Draw annotation appearances. Default true. */
  readonly annotations?: boolean;
  /** Draw form field appearances (PDFium: the form-fill environment, ADR-0002 §3 point 5). Default true. */
  readonly forms?: boolean;
  /** Paper colour under the page. Default opaque white. */
  readonly background?: Rgba;
}

export interface RendererCapabilities {
  readonly regions: boolean;
  readonly annotations: boolean;
  readonly forms: boolean;
  /** A background with alpha < 255 is honoured. */
  readonly transparentBackground: boolean;
  /**
   * Largest output (width × height pixels) one call may produce. Larger requests reject with
   * `limit-exceeded` instead of exhausting memory (memory.md: cap pixels per render).
   */
  readonly maxPixels: number;
}

export interface Renderer {
  readonly capabilities: RendererCapabilities;
  /**
   * Renders one page, rotation applied. The output is `round(w × scale)` × `round(h × scale)` pixels
   * (±1 for engine rounding), where w × h is the region, or the page in view space.
   */
  renderPage(handle: PdfHandle, pageIndex: number, options: RenderOptions): Promise<RawImage>;
}

// ---------------------------------------------------------------- text

export type TextDirection = 'ltr' | 'rtl' | 'ttb';

export interface TextRun {
  /** Never contains C0 control characters other than tab and newline (memory.md, P0-03). */
  readonly text: string;
  /** Bounding box in view space points. */
  readonly box: Rect;
  readonly direction: TextDirection;
  readonly fontName?: string;
  readonly fontSize?: number;
  /** One box per code point of `text`, when the engine has `charBoxes`. */
  readonly chars?: readonly Rect[];
}

export interface PageText {
  /** The page's text in reading order, lines separated by `\n`. */
  readonly text: string;
  readonly runs: readonly TextRun[];
}

export interface TextExtractorCapabilities {
  readonly charBoxes: boolean;
  readonly fontInfo: boolean;
}

export interface TextExtractor {
  readonly capabilities: TextExtractorCapabilities;
  pageText(handle: PdfHandle, pageIndex: number, options?: OperationOptions): Promise<PageText>;
}

// ---------------------------------------------------------------- assembler

/** Pages taken from one input document. */
export interface AssemblyPart {
  readonly source: PdfSource;
  readonly password?: string;
  /** 0-based page indexes, in output order; repeats allowed. Default: every page. */
  readonly pages?: readonly number[];
  /** Added to each page's existing rotation, through `/Rotate` (memory.md quick rule 6). */
  readonly rotate?: Rotation;
}

export interface AssemblerCapabilities {
  /**
   * The output keeps the inputs' bookmarks. Plain pdf-lib drops them (P0-03 spike (b)); the
   * `engine-pdflib` adapter rebuilds them (P1-11).
   */
  readonly preservesOutline: boolean;
  /** The output keeps the AcroForm field dictionary, so fields stay fillable. `engine-pdflib`: true (P1-11). */
  readonly preservesAcroForm: boolean;
  /** An encrypted input stays encrypted in the output. pdf-lib: false; re-encrypt through StructureOps. */
  readonly preservesEncryption: boolean;
}

export interface Assembler {
  readonly capabilities: AssemblerCapabilities;
  /**
   * Builds a new document from pages of the parts, in order. Rejects with `invalid-argument` for
   * no parts or a page index out of range, and with the loader codes for unreadable inputs.
   */
  createFrom(parts: readonly AssemblyPart[], options?: OperationOptions): Promise<Uint8Array>;
}

// ---------------------------------------------------------------- structure

export type EncryptionAlgorithm = 'aes-256' | 'aes-128' | 'rc4-128';

/** What a user who opens with the user password may do. Omitted entries are allowed. */
export interface Permissions {
  readonly print?: boolean;
  readonly modify?: boolean;
  readonly copy?: boolean;
  readonly annotate?: boolean;
  readonly fillForms?: boolean;
  readonly assemble?: boolean;
}

export interface EncryptOptions extends StructureOptions {
  readonly algorithm: EncryptionAlgorithm;
  /** May be empty: the file then opens without a prompt but keeps its permissions. */
  readonly userPassword: string;
  readonly ownerPassword: string;
  readonly permissions?: Permissions;
}

export interface StructureOptions extends OperationOptions {
  /** Password of an encrypted input. */
  readonly password?: string;
}

export interface StructureIssue {
  readonly severity: 'error' | 'warning';
  /** Engine text for logs; not shown to users. */
  readonly message: string;
}

export interface CheckReport {
  /** No errors were found. Warnings may still be present. */
  readonly ok: boolean;
  readonly issues: readonly StructureIssue[];
}

export interface RepairResult {
  readonly bytes: Uint8Array;
  /** The engine had to fix something. */
  readonly changed: boolean;
  readonly issues: readonly StructureIssue[];
}

export interface StructureOpsCapabilities {
  readonly encryptionAlgorithms: readonly EncryptionAlgorithm[];
  readonly linearize: boolean;
  readonly repair: boolean;
}

export interface StructureOps {
  readonly capabilities: StructureOpsCapabilities;
  /** Reports problems without throwing for a damaged PDF; rejects only for `not-a-pdf` and the like. */
  check(source: PdfSource, options?: StructureOptions): Promise<CheckReport>;
  encrypt(source: PdfSource, options: EncryptOptions): Promise<Uint8Array>;
  /** Removes encryption. Needs the user or owner password. */
  decrypt(source: PdfSource, password: string, options?: OperationOptions): Promise<Uint8Array>;
  linearize(source: PdfSource, options?: StructureOptions): Promise<Uint8Array>;
  repair(source: PdfSource, options?: StructureOptions): Promise<RepairResult>;
}

// ---------------------------------------------------------------- provisional roles

/** Provisional (P7). Shape may change with the tesseract.js adapter. */
export interface OcrEngine {
  readonly capabilities: { readonly languages: readonly string[] };
  recognize(image: RawImage, options: OcrOptions): Promise<OcrPage>;
}

export interface OcrOptions extends OperationOptions {
  /** Tesseract language codes, in priority order. */
  readonly languages: readonly string[];
}

export interface OcrPage {
  readonly words: readonly OcrWord[];
}

export interface OcrWord {
  readonly text: string;
  /** In image pixels. */
  readonly box: Rect;
  /** 0–1. */
  readonly confidence: number;
}

/** Provisional (P8). Converts between media types, e.g. DOCX → PDF through LibreOffice. */
export interface Converter {
  readonly capabilities: {
    readonly conversions: readonly { readonly from: string; readonly to: string }[];
  };
  convert(
    input: PdfSource,
    from: string,
    to: string,
    options?: OperationOptions,
  ): Promise<Uint8Array>;
}

/** Provisional (P4). Image decode and encode by media type. */
export interface ImageCodec {
  readonly capabilities: { readonly decode: readonly string[]; readonly encode: readonly string[] };
  decode(input: Uint8Array, mediaType: string, options?: OperationOptions): Promise<RawImage>;
  encode(image: RawImage, mediaType: string, options?: CodecEncodeOptions): Promise<Uint8Array>;
}

export interface CodecEncodeOptions extends OperationOptions {
  /** 0–1 where the codec has a quality setting. */
  readonly quality?: number;
}
