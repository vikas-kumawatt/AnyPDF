/** Types of the corpus manifest (bench/corpus/manifest.json) and of the generator specs. */

export const CATEGORIES = [
  'text',
  'multilingual',
  'scanned',
  'forms',
  'encrypted',
  'damaged',
  'large',
  'tagged-pdfa',
  'tables',
  'images-in-pdf',
  'redaction',
  'structure',
  'office',
  'images',
  'other-inputs',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** What a file is used to measure. Harness tasks select files by purpose. */
export const PURPOSES = [
  'open',
  'render',
  'extract-text',
  'ocr',
  'ocr-alignment',
  'compress',
  'pdf-to-docx',
  'tables',
  'forms',
  'encryption',
  'repair',
  'pdfa',
  'accessibility',
  'redaction',
  'office-to-pdf',
  'images-to-pdf',
  'lossless',
  'perf',
  'fuzz-seed',
] as const;
export type Purpose = (typeof PURPOSES)[number];

export interface Expectation {
  /** Should a conforming reader open it (after the password, if any)? */
  opens: boolean;
  pages?: number;
  pdfVersion?: string;
  encrypted?: boolean;
  userPassword?: string;
  ownerPassword?: string;
  /** The defect, for damaged files; the harness checks the error class. */
  defect?: string;
  /** Error class a tool should report when it can't proceed. */
  errorClass?: 'wrong-password' | 'damaged' | 'unsupported' | 'not-pdf' | 'empty';
}

export interface Provenance {
  origin: 'synthetic' | 'public';
  /** Generator source file, relative to the repository root. */
  generator?: string;
  /** Tool that wrote the bytes, e.g. `anypdf-pdf-writer` or `chromium 140.0`. */
  tool: string;
  /** SPDX expression for the file itself. */
  licence: string;
  /** Third-party material inside the file (e.g. embedded font subsets). */
  contains?: string[];
  /** For downloaded files. */
  sourceUrl?: string;
  retrieved?: string;
  personalData: 'none';
}

export interface ManifestEntry {
  id: string;
  /** Path relative to bench/corpus/files. */
  file: string;
  format: string;
  category: Category;
  purposes: Purpose[];
  tags: string[];
  description: string;
  lang?: string[];
  script?: string[];
  expect?: Expectation;
  /** Ground truth, relative to bench/corpus/truth. */
  truth?: string;
  /** committed: in git. generated: built on demand by `pnpm bench:corpus --large` (deterministic). */
  storage: 'committed' | 'generated';
  bytes: number;
  sha256: string;
  provenance: Provenance;
}

export interface Manifest {
  $comment: string[];
  version: number;
  corpus: string;
  generated: string;
  counts: Record<string, number>;
  entries: ManifestEntry[];
}

/** Ground truth stored next to the corpus. All fields optional; metrics use what is there. */
export interface Truth {
  /** Logical text per page (reading order, lines joined by \n). */
  pages?: string[];
  /** Word boxes in image pixels (scans) or PDF points (born-digital), per page. */
  words?: { text: string; box: [number, number, number, number] }[][];
  /** Tables: page index, ruled or not, cells as a grid of strings. */
  tables?: { page: number; ruled: boolean; cells: string[][] }[];
  /** Strings that must not survive redaction (redaction set). */
  secrets?: string[];
  /** Form fields and their expected types and values. */
  fields?: { name: string; type: string; value?: string }[];
  images?: number;
  notes?: string;
}

export interface Built {
  bytes: Uint8Array;
  truth?: Truth;
  pages?: number;
  tool?: string;
  contains?: string[];
}

export interface Spec {
  id: string;
  file: string;
  category: Category;
  purposes: Purpose[];
  tags: string[];
  description: string;
  lang?: string[];
  script?: string[];
  expect?: Expectation;
  /** Large deterministic files are built on demand, not committed. */
  storage?: 'committed' | 'generated';
  /** Needs headless Chromium (output then depends on the Chromium version). */
  browser?: boolean;
  /** `false`: uses only the Standard 14 fonts, so it builds without `pnpm bench:fonts`. */
  fonts?: false;
  generator: string;
  build(ctx: BuildContext): Built | Promise<Built>;
}

export interface BrowserLike {
  /** Renders HTML in headless Chromium and returns PDF bytes. */
  pdf(
    html: string,
    o?: { tagged?: boolean; outline?: boolean; format?: string; landscape?: boolean },
  ): Promise<Uint8Array>;
  /** Runs a function in a blank page and returns its JSON result. */

  evaluate<T>(html: string, fn: string, arg?: unknown): Promise<T>;
  /** Screenshot of an HTML page at a device scale; `fn(scale)` runs first and its result is returned. */
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- as evaluate
  capture<T>(
    html: string,
    width: number,
    height: number,
    scale: number,
    fn?: string,
  ): Promise<{ png: Uint8Array; data: T }>;
  version: string;
}

export interface BuildContext {
  browser(): Promise<BrowserLike>;
}
