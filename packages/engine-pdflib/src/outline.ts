/**
 * Outline (bookmark) preservation for merged documents (P1-11). pdf-lib drops the outline on
 * merge (P0-03 spike (b): 9 → 0); this module reads each part's outline, points it at the copied
 * pages, and writes one outline for the output, the parts' outlines one after another.
 *
 * Rules:
 * - A destination is kept with its view parameters (fit mode, zoom); named destinations become
 *   explicit ones (destinations.ts).
 * - An item whose page is not in the part loses its destination. It is dropped, unless some of its
 *   children survive: then it stays as a heading without a destination.
 * - `/URI`, `/Named` and `/GoToR` actions are copied. Other actions (JavaScript, Launch, …) are
 *   dropped, and the item is treated as having no destination.
 * - Title, colour (`/C`), style flags (`/F`) and the open or closed state are kept.
 */
import type { PDFArray } from '@cantoo/pdf-lib';
import {
  PDFDict,
  PDFName,
  PDFNumber,
  PDFRef,
  type PDFContext,
  type PDFObject,
} from '@cantoo/pdf-lib';
import type { PageCopier } from './copy';
import type { DestinationResolver } from './destinations';

const N = {
  Outlines: PDFName.of('Outlines'),
  Type: PDFName.of('Type'),
  First: PDFName.of('First'),
  Last: PDFName.of('Last'),
  Next: PDFName.of('Next'),
  Prev: PDFName.of('Prev'),
  Parent: PDFName.of('Parent'),
  Count: PDFName.of('Count'),
  Title: PDFName.of('Title'),
  Dest: PDFName.of('Dest'),
  A: PDFName.of('A'),
  S: PDFName.of('S'),
  C: PDFName.of('C'),
  F: PDFName.of('F'),
};
const COPIED_ACTIONS = new Set(['URI', 'Named', 'GoToR']);

/** Most outline items read from one document; a guard against hostile files. */
const MAX_ITEMS = 100_000;
const MAX_DEPTH = 64;

export interface OutlineNode {
  readonly title: PDFObject;
  readonly dest?: PDFArray;
  readonly action?: PDFObject;
  readonly color?: PDFObject;
  readonly flags?: PDFObject;
  readonly open: boolean;
  readonly children: readonly OutlineNode[];
}

export interface OutlineSource {
  readonly context: PDFContext;
  readonly catalog: PDFDict;
  readonly resolver: DestinationResolver;
  readonly copier: PageCopier;
  /** Source page → the output page this part's bookmarks should open. */
  readonly targets: ReadonlyMap<PDFRef, PDFRef>;
}

/** Reads a part's outline, mapped into the output's context. Items are not yet registered. */
export function readOutline(source: OutlineSource, dest: PDFContext): OutlineNode[] {
  const root = source.catalog.lookupMaybe(N.Outlines, PDFDict);
  if (root === undefined) return [];
  const seen = new Set<PDFDict>();
  return readSiblings(source, dest, root.lookupMaybe(N.First, PDFDict), seen, 0);
}

function readSiblings(
  source: OutlineSource,
  dest: PDFContext,
  first: PDFDict | undefined,
  seen: Set<PDFDict>,
  depth: number,
): OutlineNode[] {
  const nodes: OutlineNode[] = [];
  if (depth > MAX_DEPTH) return nodes;
  for (
    let item = first;
    item !== undefined && !seen.has(item) && seen.size < MAX_ITEMS;
    item = item.lookupMaybe(N.Next, PDFDict)
  ) {
    seen.add(item);
    const children = readSiblings(
      source,
      dest,
      item.lookupMaybe(N.First, PDFDict),
      seen,
      depth + 1,
    );
    const target = mapDestination(source, dest, item);
    const action = target === undefined ? copiedAction(source, item) : undefined;
    if (target === undefined && action === undefined && children.length === 0) continue;
    const title = item.lookup(N.Title);
    const count = item.lookupMaybe(N.Count, PDFNumber)?.asNumber() ?? 0;
    const color = item.get(N.C);
    const flags = item.get(N.F);
    nodes.push({
      title: title === undefined ? dest.obj('') : source.copier.copy(title),
      ...(target === undefined ? {} : { dest: target }),
      ...(action === undefined ? {} : { action }),
      ...(color === undefined ? {} : { color: source.copier.copy(color) }),
      ...(flags === undefined ? {} : { flags: source.copier.copy(flags) }),
      open: count > 0,
      children,
    });
  }
  return nodes;
}

/** The item's destination as an explicit array on an output page, or undefined. */
export function mapDestination(
  source: Pick<OutlineSource, 'resolver' | 'targets'>,
  dest: PDFContext,
  dict: PDFDict,
): PDFArray | undefined {
  const explicit = source.resolver.resolve(source.resolver.targetOf(dict));
  const page = explicit?.get(0);
  const target = page instanceof PDFRef ? source.targets.get(page) : undefined;
  if (explicit === undefined || target === undefined) return undefined;
  const out = dest.obj([]);
  out.push(target);
  for (let i = 1; i < explicit.size(); i++) out.push(explicit.lookup(i)?.clone() ?? dest.obj(null));
  return out;
}

function copiedAction(source: OutlineSource, item: PDFDict): PDFObject | undefined {
  const action = item.lookupMaybe(N.A, PDFDict);
  const kind = action?.lookupMaybe(N.S, PDFName)?.decodeText();
  if (action === undefined || kind === undefined || !COPIED_ACTIONS.has(kind)) return undefined;
  return source.copier.copy(item.get(N.A) ?? action);
}

/** Writes the outline into `context` and returns the reference of its root, or undefined if empty. */
export function writeOutline(
  context: PDFContext,
  nodes: readonly OutlineNode[],
): PDFRef | undefined {
  if (nodes.length === 0) return undefined;
  const rootRef = context.nextRef();
  const root = context.obj({ Type: 'Outlines' });
  const visible = writeChildren(context, nodes, rootRef, root);
  root.set(N.Count, PDFNumber.of(visible));
  context.assign(rootRef, root);
  return rootRef;
}

/** Writes `nodes` under `parent`; returns how many items are visible below it when it is open. */
function writeChildren(
  context: PDFContext,
  nodes: readonly OutlineNode[],
  parentRef: PDFRef,
  parent: PDFDict,
): number {
  const refs = nodes.map(() => context.nextRef());
  let visible = 0;
  nodes.forEach((node, i) => {
    const ref = refs[i] as PDFRef;
    const dict = context.obj({});
    dict.set(N.Title, node.title);
    dict.set(N.Parent, parentRef);
    const prev = refs[i - 1];
    const next = refs[i + 1];
    if (prev !== undefined) dict.set(N.Prev, prev);
    if (next !== undefined) dict.set(N.Next, next);
    if (node.dest !== undefined) dict.set(N.Dest, node.dest);
    if (node.action !== undefined) dict.set(N.A, node.action);
    if (node.color !== undefined) dict.set(N.C, node.color);
    if (node.flags !== undefined) dict.set(N.F, node.flags);
    if (node.children.length > 0) {
      const below = writeChildren(context, node.children, ref, dict);
      dict.set(N.Count, PDFNumber.of(node.open ? below : -below));
      if (node.open) visible += below;
    }
    visible += 1;
    context.assign(ref, dict);
  });
  parent.set(N.First, refs[0] as PDFRef);
  parent.set(N.Last, refs[refs.length - 1] as PDFRef);
  return visible;
}
