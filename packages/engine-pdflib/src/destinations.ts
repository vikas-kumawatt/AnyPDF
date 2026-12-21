/**
 * Destination helpers (P1-11). A merged document has no name tree of its own, so named
 * destinations of each input are resolved to explicit ones (`[page /XYZ left top zoom]`) before
 * pages are copied. The view parameters (fit mode, zoom) are kept as they are (memory.md quick
 * rule 7).
 */
import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
  type PDFContext,
  type PDFObject,
} from '@cantoo/pdf-lib';

const NAMES = PDFName.of('Names');
const KIDS = PDFName.of('Kids');
const DESTS = PDFName.of('Dests');
const D = PDFName.of('D');
const S = PDFName.of('S');
const GOTO = PDFName.of('GoTo');
const DEST = PDFName.of('Dest');
const A = PDFName.of('A');

/** Most nodes a name tree walk visits; a guard against hostile files. */
const MAX_NAME_TREE_NODES = 100_000;

/** Resolves named destinations of one source document, reading its name tree once. */
export class DestinationResolver {
  private names: Map<string, PDFObject> | undefined;

  private readonly context: PDFContext;
  private readonly catalog: PDFDict;

  constructor(context: PDFContext, catalog: PDFDict) {
    this.context = context;
    this.catalog = catalog;
  }

  /**
   * The explicit destination array for `dest` (an array, a name, a string, or a dictionary
   * with `/D`), or undefined if it cannot be resolved. The array is the source's own object.
   */
  resolve(dest: PDFObject | undefined, depth = 0): PDFArray | undefined {
    if (dest === undefined || depth > 4) return undefined;
    const value = dest instanceof PDFRef ? this.context.lookup(dest) : dest;
    if (value instanceof PDFArray) return value.size() > 0 ? value : undefined;
    if (value instanceof PDFDict) return this.resolve(value.get(D), depth + 1);
    if (value instanceof PDFName) {
      const dests = this.catalog.lookupMaybe(DESTS, PDFDict);
      return this.resolve(dests?.get(value), depth + 1);
    }
    if (value instanceof PDFString || value instanceof PDFHexString) {
      return this.resolve(this.nameTree().get(key(value)), depth + 1);
    }
    return undefined;
  }

  /**
   * The destination an outline item or a link annotation goes to: its `/Dest`, or the `/D` of a
   * `/GoTo` action. Undefined if it has neither.
   */
  targetOf(dict: PDFDict): PDFObject | undefined {
    const dest = dict.get(DEST);
    if (dest !== undefined) return dest;
    const action = dict.lookupMaybe(A, PDFDict);
    if (action?.get(S) === GOTO) return action.get(D);
    return undefined;
  }

  private nameTree(): Map<string, PDFObject> {
    if (this.names !== undefined) return this.names;
    const names = new Map<string, PDFObject>();
    const root = this.catalog.lookupMaybe(NAMES, PDFDict)?.lookupMaybe(DESTS, PDFDict);
    const seen = new Set<PDFDict>();
    const stack: PDFDict[] = root === undefined ? [] : [root];
    while (stack.length > 0 && seen.size < MAX_NAME_TREE_NODES) {
      const node = stack.pop();
      if (node === undefined || seen.has(node)) continue;
      seen.add(node);
      const pairs = node.lookupMaybe(NAMES, PDFArray);
      if (pairs !== undefined) {
        for (let i = 0; i + 1 < pairs.size(); i += 2) {
          const name = pairs.lookup(i);
          if (name instanceof PDFString || name instanceof PDFHexString) {
            const k = key(name);
            if (!names.has(k)) names.set(k, pairs.get(i + 1));
          }
        }
      }
      for (const kid of node.lookupMaybe(KIDS, PDFArray)?.asArray() ?? []) {
        const child = this.context.lookup(kid);
        if (child instanceof PDFDict) stack.push(child);
      }
    }
    this.names = names;
    return names;
  }
}

/** Name tree keys compare as bytes. */
function key(value: PDFString | PDFHexString): string {
  return String.fromCharCode(...value.asBytes());
}
