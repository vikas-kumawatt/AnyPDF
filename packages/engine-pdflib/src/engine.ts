/**
 * The pdf-lib engine adapter (P1-11): `@cantoo/pdf-lib` 2.11.1 (MIT), pure JavaScript, no WASM.
 *
 * Roles:
 * - `assembler`: builds documents from pages of other documents, keeping each input's outline and
 *   AcroForm fields (pdf-lib alone drops both, P0-03 spike (b)).
 * - `loader`: opens documents (including AES and RC4 encrypted ones) for page count, sizes and
 *   rotation. PDFium (P1-10) is the main loader; this one lets the assembler be checked on its
 *   own and serves tools that only rearrange pages.
 *
 * Encryption is not preserved: pdf-lib writes decrypted output (P0-03 spike (b)). A tool that
 * merges an encrypted input re-encrypts the result through the `structure` role (qpdf, P1-12):
 * `loader.open(input).encrypted` tells it to. See README.
 */
import {
  normaliseRotation,
  sourceBytes,
  throwIfAborted,
  toEngineError,
  type Assembler,
  type AssemblyPart,
  type EngineAdapter,
  type Loader,
  type OpenOptions,
  type OperationOptions,
  type PageInfo,
  type PdfHandle,
  type PdfSource,
  type Rotation,
} from '@anypdf/engine-api';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFPage,
  PDFPageLeaf,
  type PDFRef,
  ParseSpeeds,
} from '@cantoo/pdf-lib';
import { writeAcroForm, type FormSource } from './acroform';
import { isAnnotation, PageCopier } from './copy';
import { DestinationResolver } from './destinations';
import { ENGINE_ID, engineError, loadError } from './errors';
import { mapDestination, readOutline, writeOutline, type OutlineNode } from './outline';

export const PDFLIB_VERSION = '@cantoo/pdf-lib 2.11.1';

const N = {
  Annots: PDFName.of('Annots'),
  Rotate: PDFName.of('Rotate'),
  Dest: PDFName.of('Dest'),
  A: PDFName.of('A'),
  D: PDFName.of('D'),
  S: PDFName.of('S'),
  Subtype: PDFName.of('Subtype'),
  Link: PDFName.of('Link'),
  Widget: PDFName.of('Widget'),
  Popup: PDFName.of('Popup'),
  P: PDFName.of('P'),
  Outlines: PDFName.of('Outlines'),
  Info: PDFName.of('Info'),
};

export interface LoadedDocument {
  readonly doc: PDFDocument;
  /** The input was encrypted (it has been decrypted in memory). */
  readonly encrypted: boolean;
}

/** Parses a PDF with pdf-lib, decrypting it with `password` (or an empty user password). */
export async function loadDocument(
  source: PdfSource,
  password: string | undefined,
  signal: AbortSignal | undefined,
): Promise<LoadedDocument> {
  throwIfAborted(signal, ENGINE_ID);
  let doc: PDFDocument;
  try {
    const bytes = await sourceBytes(source);
    throwIfAborted(signal, ENGINE_ID);
    if (bytes.byteLength === 0) throw engineError('not-a-pdf', 'The input is empty.');
    doc = await PDFDocument.load(bytes, {
      // An encrypted file with an empty user password opens without a prompt.
      password: password ?? '',
      parseSpeed: ParseSpeeds.Fastest,
      updateMetadata: false,
    });
    doc.getPageCount(); // walks the page tree now, so a broken tree fails as damaged-file
  } catch (error) {
    throw loadError(error);
  }
  throwIfAborted(signal, ENGINE_ID);
  // PDFParser sets isDecrypted when it decrypted the file with a key from the password.
  return { doc, encrypted: doc.isEncrypted || doc.context.isDecrypted };
}

export function createPdfLibEngine(): EngineAdapter {
  let disposed = false;
  let nextId = 1;
  const open = new Map<string, PDFDocument>();

  const live = (): void => {
    if (disposed) throw engineError('engine-unavailable', 'The pdf-lib engine was disposed.');
  };
  const docOf = (handle: PdfHandle): PDFDocument => {
    const doc = handle.engineId === ENGINE_ID ? open.get(handle.id) : undefined;
    if (doc === undefined) throw engineError('invalid-handle', 'Unknown or closed handle.');
    return doc;
  };

  const loader: Loader = {
    capabilities: { repairsOnOpen: true },
    async open(source: PdfSource, options: OpenOptions = {}): Promise<PdfHandle> {
      live();
      const { doc, encrypted } = await loadDocument(source, options.password, options.signal);
      const id = `${ENGINE_ID}-${String(nextId++)}`;
      open.set(id, doc);
      return { id, engineId: ENGINE_ID, pageCount: doc.getPageCount(), encrypted };
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- rejects, never throws
    async pageInfos(handle: PdfHandle, options: OperationOptions = {}): Promise<PageInfo[]> {
      live();
      const doc = docOf(handle);
      throwIfAborted(options.signal, ENGINE_ID);
      return doc.getPages().map((page, index) => {
        const box = page.getCropBox();
        return {
          index,
          width: box.width,
          height: box.height,
          rotation: normaliseRotation(page.getRotation().angle) ?? 0,
        };
      });
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- rejects, never throws
    async close(handle: PdfHandle): Promise<void> {
      if (handle.engineId === ENGINE_ID) open.delete(handle.id);
    },
  };

  const assembler: Assembler = {
    capabilities: {
      preservesOutline: true,
      preservesAcroForm: true,
      preservesEncryption: false,
    },
    async createFrom(parts, options = {}) {
      live();
      return assemble(parts, options);
    },
  };

  return {
    info: { id: ENGINE_ID, version: PDFLIB_VERSION, licence: 'MIT' },
    roles: { loader, assembler },
    // eslint-disable-next-line @typescript-eslint/require-await -- interface is async
    async dispose() {
      disposed = true;
      open.clear();
    },
  };
}

// ---------------------------------------------------------------- assembly

interface Input {
  readonly doc: PDFDocument;
  readonly pageRefs: readonly PDFRef[];
  /** Selected source page → the reference of its first copy in the output. */
  readonly firstCopy: Map<PDFRef, PDFRef>;
  copier?: PageCopier;
  resolver?: DestinationResolver;
}

interface Slot {
  readonly input: number;
  readonly part: number;
  readonly page: number;
  readonly rotate: Rotation;
}

async function assemble(
  parts: readonly AssemblyPart[],
  options: OperationOptions,
): Promise<Uint8Array> {
  const { signal, onProgress } = options;
  throwIfAborted(signal, ENGINE_ID);
  if (parts.length === 0) throw engineError('invalid-argument', 'No parts to assemble.');

  // 1. Open each distinct input once (the same source object in two parts is one input).
  const inputs: Input[] = [];
  const inputOf = new Map<PdfSource, number>();
  const partInput: number[] = [];
  for (const part of parts) {
    let index = inputOf.get(part.source);
    if (index === undefined) {
      const { doc } = await loadDocument(part.source, part.password, signal);
      index = inputs.length;
      inputs.push({ doc, pageRefs: doc.getPages().map((p) => p.ref), firstCopy: new Map() });
      inputOf.set(part.source, index);
    }
    partInput.push(index);
  }

  // 2. The output page sequence.
  const slots: Slot[] = [];
  parts.forEach((part, p) => {
    const input = inputs[partInput[p] ?? 0] as Input;
    const count = input.pageRefs.length;
    const pages = part.pages ?? Array.from({ length: count }, (_, i) => i);
    for (const page of pages) {
      if (!Number.isInteger(page) || page < 0 || page >= count) {
        throw engineError('invalid-argument', `Page ${String(page)} is out of range.`);
      }
      slots.push({ input: partInput[p] ?? 0, part: p, page, rotate: part.rotate ?? 0 });
    }
  });
  if (slots.length === 0) throw engineError('invalid-argument', 'No pages selected.');

  try {
    return await build(inputs, parts.length, slots, signal, onProgress);
  } catch (error) {
    // The inputs opened, so a failure here is ours: internal, aborted or out-of-memory.
    throw toEngineError(error, ENGINE_ID);
  }
}

async function build(
  inputs: Input[],
  partCount: number,
  slots: readonly Slot[],
  signal: AbortSignal | undefined,
  onProgress: OperationOptions['onProgress'],
): Promise<Uint8Array> {
  const out = await PDFDocument.create({ updateMetadata: false });
  const context = out.context;

  // 3. Preallocate a reference for the first copy of each selected page.
  const slotRefs: PDFRef[] = [];
  const firstOccurrence: boolean[] = [];
  for (const slot of slots) {
    const input = inputs[slot.input] as Input;
    const srcRef = input.pageRefs[slot.page] as PDFRef;
    const existing = input.firstCopy.get(srcRef);
    if (existing === undefined) {
      const ref = context.nextRef();
      input.firstCopy.set(srcRef, ref);
      slotRefs.push(ref);
      firstOccurrence.push(true);
    } else {
      slotRefs.push(context.nextRef());
      firstOccurrence.push(false);
    }
  }

  // 4. One copier per input; links are resolved to explicit destinations first.
  for (const input of inputs) {
    const pages = new Map<PDFRef, PDFRef | undefined>();
    for (const ref of input.pageRefs) pages.set(ref, input.firstCopy.get(ref));
    input.copier = new PageCopier(input.doc.context, context, pages);
    input.resolver = new DestinationResolver(input.doc.context, input.doc.catalog);
    rewriteLinks(input);
  }

  // 5. Copy pages and build the page tree.
  const leaves: { leaf: PDFDict; source: number }[] = [];
  for (let i = 0; i < slots.length; i++) {
    if (i % 64 === 0) throwIfAborted(signal, ENGINE_ID);
    const slot = slots[i] as Slot;
    const input = inputs[slot.input] as Input;
    const srcRef = input.pageRefs[slot.page] as PDFRef;
    const srcRotation = normaliseRotation(input.doc.getPage(slot.page).getRotation().angle) ?? 0;
    const ref = slotRefs[i] as PDFRef;
    let leaf: PDFPageLeaf;
    if (firstOccurrence[i] === true) {
      leaf = (input.copier as PageCopier).copyPage(srcRef);
    } else {
      leaf = repeatPage(out, input.firstCopy.get(srcRef) as PDFRef, ref);
    }
    leaf.set(N.Rotate, PDFNumber.of((srcRotation + slot.rotate) % 360));
    out.addPage(PDFPage.of(leaf, ref, out));
    leaves.push({ leaf, source: slot.input });
    onProgress?.({ done: i + 1, total: slots.length });
  }

  // 6. Outline: each part's bookmarks, pointing at that part's own pages.
  const outline: OutlineNode[] = [];
  for (let p = 0; p < partCount; p++) {
    const partSlots = slots.map((s, i) => ({ s, i })).filter(({ s }) => s.part === p);
    const first = partSlots[0];
    if (first === undefined) continue;
    const input = inputs[first.s.input] as Input;
    const targets = new Map<PDFRef, PDFRef>();
    for (const { s, i } of partSlots) {
      const srcRef = input.pageRefs[s.page] as PDFRef;
      if (!targets.has(srcRef)) targets.set(srcRef, slotRefs[i] as PDFRef);
    }
    outline.push(
      ...readOutline(
        {
          context: input.doc.context,
          catalog: input.doc.catalog,
          resolver: input.resolver as DestinationResolver,
          copier: input.copier as PageCopier,
          targets,
        },
        context,
      ),
    );
  }
  const outlineRef = writeOutline(context, outline);
  if (outlineRef !== undefined) out.catalog.set(N.Outlines, outlineRef);

  // 7. AcroForm fields.
  const forms: FormSource[] = inputs.map((input) => ({
    catalog: input.doc.catalog,
    copier: input.copier as PageCopier,
  }));
  writeAcroForm(context, out.catalog, leaves, forms);

  // 8. Document information of the first input (title, author, …).
  const firstInput = inputs[slots[0]?.input ?? 0] as Input;
  const info = firstInput.doc.context.trailerInfo.Info;
  const infoDict = info === undefined ? undefined : firstInput.doc.context.lookup(info);
  if (infoDict instanceof PDFDict) {
    context.trailerInfo.Info = context.register((firstInput.copier as PageCopier).copy(infoDict));
  }

  throwIfAborted(signal, ENGINE_ID);
  return out.save({ useObjectStreams: true, objectsPerTick: Number.POSITIVE_INFINITY });
}

/**
 * Before copying, points the links on selected pages at explicit destinations (named ones would
 * dangle: the output has no name tree) and removes those whose target page is not selected.
 * Edits only the in-memory parse of the input.
 */
function rewriteLinks(input: Input): void {
  const resolver = input.resolver as DestinationResolver;
  const context = input.doc.context;
  for (const pageRef of input.firstCopy.keys()) {
    const annots = context.lookupMaybe(pageRef, PDFDict)?.lookupMaybe(N.Annots, PDFArray);
    for (const item of annots?.asArray() ?? []) {
      const annot = context.lookup(item);
      if (!(annot instanceof PDFDict) || annot.get(N.Subtype) !== N.Link) continue;
      if (resolver.targetOf(annot) === undefined) continue; // URI and other actions
      const dest = mapDestination({ resolver, targets: identityTargets(input) }, context, annot);
      annot.delete(N.A);
      if (dest === undefined) annot.delete(N.Dest);
      else annot.set(N.Dest, dest);
    }
  }
}

/** Selected source pages mapped to themselves: the copier then maps them to their copies. */
function identityTargets(input: Input): Map<PDFRef, PDFRef> {
  return new Map([...input.firstCopy.keys()].map((ref) => [ref, ref]));
}

/**
 * A page that appears again in the output: a new leaf sharing the first copy's content and
 * resources. Annotations are duplicated, except widgets (a field's widget can only be on one page,
 * so a repeated page shows its fields on the first occurrence only) and pop-ups.
 */
function repeatPage(out: PDFDocument, firstRef: PDFRef, ref: PDFRef): PDFPageLeaf {
  const context = out.context;
  const first = context.lookup(firstRef);
  if (!(first instanceof PDFPageLeaf)) throw new Error('repeatPage: first copy is not a page');
  const leaf = first.clone();
  const annots = first.lookupMaybe(N.Annots, PDFArray);
  if (annots !== undefined) {
    const copies = context.obj([]);
    for (const item of annots.asArray()) {
      const annot = context.lookup(item);
      if (!isAnnotation(annot)) continue;
      const subtype = annot.get(N.Subtype);
      if (subtype === N.Widget || subtype === N.Popup) continue;
      const copy = annot.clone(context);
      copy.delete(N.Popup);
      copy.set(N.P, ref);
      copies.push(context.register(copy));
    }
    leaf.set(N.Annots, copies);
  }
  context.assign(ref, leaf);
  return leaf;
}
