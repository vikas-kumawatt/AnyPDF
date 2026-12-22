/**
 * What AnyPDF takes in (P1-16, PLAT-03): PDFs, images and office documents, the same list the
 * installed app offers the OS (`FILE_HANDLER_ACCEPT`, the manifest's `file_handlers`). Pure: no DOM.
 *
 * A file is judged by its MIME type, then its extension. Only a file with neither (some shares and
 * pastes) is sniffed, and then only its first bytes are read: never the whole file.
 */
import { FILE_HANDLER_ACCEPT } from '../pwa/config.ts';

export type FileKind = 'pdf' | 'image' | 'office';

/** The part of a `File` classification needs (tests pass plain objects). */
export interface FileLike {
  readonly name: string;
  readonly type: string;
  slice?(start?: number, end?: number): Blob;
}

const PDF_TYPE = 'application/pdf';

function kindOfType(type: string): FileKind {
  if (type === PDF_TYPE) return 'pdf';
  if (type.startsWith('image/')) return 'image';
  return 'office';
}

const BY_TYPE = new Map<string, FileKind>(
  Object.keys(FILE_HANDLER_ACCEPT).map((type) => [type, kindOfType(type)]),
);
const BY_EXTENSION = new Map<string, FileKind>(
  Object.entries(FILE_HANDLER_ACCEPT).flatMap(([type, exts]) =>
    exts.map((ext) => [ext, kindOfType(type)] as const),
  ),
);

/** `.pdf` from `report.final.PDF`; empty when there is no extension. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot).toLowerCase();
}

/**
 * The kind of a file from its type and name, or undefined if AnyPDF can't take it. Some systems
 * label PDFs `application/x-pdf` or `application/octet-stream`: the extension decides then.
 */
export function kindOf(file: FileLike): FileKind | undefined {
  const type = file.type.toLowerCase().split(';')[0]?.trim() ?? '';
  return BY_TYPE.get(type) ?? BY_EXTENSION.get(extensionOf(file.name));
}

/** True for a file with neither a known type nor an extension: worth sniffing. */
function unlabelled(file: FileLike): boolean {
  const type = file.type.toLowerCase();
  return (type === '' || type === 'application/octet-stream') && extensionOf(file.name) === '';
}

/** How far into a file the `%PDF-` header may start (PDF 2.0 §7.5.2 allows leading bytes). */
export const SNIFF_BYTES = 1024;

/** Reads at most {@link SNIFF_BYTES} bytes and looks for the PDF header. */
export async function looksLikePdf(file: FileLike): Promise<boolean> {
  if (file.slice === undefined) return false;
  const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
  const header = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  for (let i = 0; i + header.length <= head.length; i++) {
    if (header.every((b, j) => head[i + j] === b)) return true;
  }
  return false;
}

export interface Sorted<F extends FileLike> {
  /** Files AnyPDF takes, in the order they came, with their kind. */
  readonly accepted: readonly { readonly file: F; readonly kind: FileKind }[];
  /** Files it can't take. */
  readonly rejected: readonly F[];
}

/** Splits files into the ones AnyPDF takes and the rest. Sniffs only unlabelled files. */
export async function sortFiles<F extends FileLike>(files: readonly F[]): Promise<Sorted<F>> {
  const accepted: { file: F; kind: FileKind }[] = [];
  const rejected: F[] = [];
  for (const file of files) {
    let kind = kindOf(file);
    if (kind === undefined && unlabelled(file)) {
      kind = (await looksLikePdf(file).catch(() => false)) ? 'pdf' : undefined;
    }
    if (kind === undefined) rejected.push(file);
    else accepted.push({ file, kind });
  }
  return { accepted, rejected };
}
