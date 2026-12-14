/**
 * AcroForm preservation for merged documents (P1-11). pdf-lib copies the widget annotations with
 * their pages but not the document's `/AcroForm` field list, so PDFium sees no fields (P0-03 spike
 * (b): 0 fields readable). This module rebuilds `/AcroForm` for the output from the widgets on the
 * output pages:
 *
 * - Each widget is followed up its `/Parent` chain to its root field; roots are listed in page order.
 * - `/Kids` are pruned to what is on the output pages (the copier turned the rest into null).
 * - Two root fields from different inputs with the same name would become one field in a viewer
 *   (same fully qualified name), sharing one value. The later one is renamed `name_2`, `name_3`, …
 *   so each keeps its own value. JavaScript that refers to a renamed field by name will not follow.
 * - `/DR` resources are merged (the first input wins on a name clash), `/DA` and `/Q` come from the
 *   first input that has them, `/NeedAppearances` and `/SigFlags` are combined, and `/CO`
 *   (calculation order) keeps the fields that survived.
 * - `/XFA` is not copied: the output is a plain AcroForm (hybrid inputs keep their AcroForm side).
 */
import {
  PDFArray,
  PDFBool,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFString,
  type PDFContext,
  type PDFObject,
} from '@cantoo/pdf-lib';
import type { PageCopier } from './copy';

const N = {
  AcroForm: PDFName.of('AcroForm'),
  Fields: PDFName.of('Fields'),
  Kids: PDFName.of('Kids'),
  Parent: PDFName.of('Parent'),
  Subtype: PDFName.of('Subtype'),
  Widget: PDFName.of('Widget'),
  T: PDFName.of('T'),
  DA: PDFName.of('DA'),
  DR: PDFName.of('DR'),
  Q: PDFName.of('Q'),
  CO: PDFName.of('CO'),
  NeedAppearances: PDFName.of('NeedAppearances'),
  SigFlags: PDFName.of('SigFlags'),
  Annots: PDFName.of('Annots'),
};

const MAX_DEPTH = 32;

/** One input's form, with the copier that copied its pages. */
export interface FormSource {
  readonly catalog: PDFDict;
  readonly copier: PageCopier;
}

/**
 * Builds the output's `/AcroForm` from the widgets on `pages` (output page leaves, with their
 * source index), and sets it on `catalog`. Returns the number of root fields.
 */
export function writeAcroForm(
  context: PDFContext,
  catalog: PDFDict,
  pages: readonly { readonly leaf: PDFDict; readonly source: number }[],
  sources: readonly FormSource[],
): number {
  // Widgets on the output pages, and the root field of each, per input.
  const widgets = new Set<PDFRef>();
  for (const { leaf } of pages) {
    for (const item of leaf.lookupMaybe(N.Annots, PDFArray)?.asArray() ?? []) {
      if (item instanceof PDFRef && isWidget(context.lookup(item))) widgets.add(item);
    }
  }
  if (widgets.size === 0) return 0;

  const roots: { ref: PDFRef; source: number }[] = [];
  const rootSet = new Set<PDFRef>();
  for (const { leaf, source } of pages) {
    for (const item of leaf.lookupMaybe(N.Annots, PDFArray)?.asArray() ?? []) {
      if (!(item instanceof PDFRef) || !widgets.has(item)) continue;
      const root = rootOf(context, item);
      if (!rootSet.has(root)) {
        rootSet.add(root);
        roots.push({ ref: root, source });
      }
    }
  }

  const kept = new Set<PDFRef>();
  const fields: PDFRef[] = [];
  const owners = new Map<string, number>();
  for (const { ref, source } of roots) {
    if (!prune(context, ref, widgets, kept, 0)) continue;
    const dict = context.lookup(ref, PDFDict);
    const name = textOf(dict.lookup(N.T));
    if (name !== undefined) {
      const owner = owners.get(name);
      if (owner === undefined) {
        owners.set(name, source);
      } else if (owner !== source) {
        let n = 2;
        while (owners.has(`${name}_${String(n)}`)) n++;
        const renamed = `${name}_${String(n)}`;
        owners.set(renamed, source);
        dict.set(N.T, PDFHexString.fromText(renamed));
      }
    }
    fields.push(ref);
  }
  if (fields.length === 0) return 0;

  const form = context.obj({});
  form.set(N.Fields, context.obj(fields));
  const dr = context.obj({});
  const order: PDFRef[] = [];
  let needAppearances = false;
  let sigFlags = 0;
  for (const { catalog: srcCatalog, copier } of sources) {
    const src = srcCatalog.lookupMaybe(N.AcroForm, PDFDict);
    if (src === undefined) continue;
    for (const key of [N.DA, N.Q]) {
      const value = src.get(key);
      if (value !== undefined && !form.has(key)) form.set(key, copier.copy(value));
    }
    const srcDr = src.lookupMaybe(N.DR, PDFDict);
    if (srcDr !== undefined) mergeResources(context, dr, copier.copy(srcDr));
    if (src.lookupMaybe(N.NeedAppearances, PDFBool)?.asBoolean() === true) needAppearances = true;
    sigFlags |= src.lookupMaybe(N.SigFlags, PDFNumber)?.asNumber() ?? 0;
    for (const item of src.lookupMaybe(N.CO, PDFArray)?.asArray() ?? []) {
      const mapped = item instanceof PDFRef ? copier.existing(item) : undefined;
      if (mapped !== undefined && kept.has(mapped)) order.push(mapped);
    }
  }
  if (dr.entries().length > 0) form.set(N.DR, dr);
  if (needAppearances) form.set(N.NeedAppearances, PDFBool.True);
  if (sigFlags !== 0) form.set(N.SigFlags, PDFNumber.of(sigFlags));
  if (order.length > 0) form.set(N.CO, context.obj(order));
  catalog.set(N.AcroForm, context.register(form));
  return fields.length;
}

function isWidget(value: PDFObject | undefined): value is PDFDict {
  return value instanceof PDFDict && value.get(N.Subtype) === N.Widget;
}

/** Follows `/Parent` up to the root field. */
function rootOf(context: PDFContext, ref: PDFRef): PDFRef {
  let current = ref;
  const seen = new Set<PDFRef>([ref]);
  for (let depth = 0; depth < MAX_DEPTH; depth++) {
    const parent = context.lookupMaybe(current, PDFDict)?.get(N.Parent);
    if (!(parent instanceof PDFRef) || seen.has(parent)) break;
    if (!(context.lookup(parent) instanceof PDFDict)) break;
    seen.add(parent);
    current = parent;
  }
  return current;
}

/**
 * Keeps a field if it is a widget on an output page, or if any of its kids is kept. Rewrites
 * `/Kids` to the kept ones. Records kept fields in `kept`.
 */
function prune(
  context: PDFContext,
  ref: PDFRef,
  widgets: ReadonlySet<PDFRef>,
  kept: Set<PDFRef>,
  depth: number,
): boolean {
  if (kept.has(ref)) return true;
  if (depth > MAX_DEPTH) return false;
  const dict = context.lookupMaybe(ref, PDFDict);
  if (dict === undefined) return false;
  const kids = dict.lookupMaybe(N.Kids, PDFArray);
  let keep: boolean;
  if (kids === undefined) {
    keep = widgets.has(ref);
  } else {
    const survivors = kids
      .asArray()
      .filter(
        (kid): kid is PDFRef =>
          kid instanceof PDFRef && prune(context, kid, widgets, kept, depth + 1),
      );
    dict.set(N.Kids, context.obj(survivors));
    keep = survivors.length > 0 || widgets.has(ref);
  }
  if (keep) kept.add(ref);
  return keep;
}

function textOf(value: PDFObject | undefined): string | undefined {
  return value instanceof PDFString || value instanceof PDFHexString
    ? value.decodeText()
    : undefined;
}

/** Adds the entries of `add` (sub-dictionaries such as `/Font`) that `into` does not have yet. */
function mergeResources(context: PDFContext, into: PDFDict, add: PDFDict): void {
  for (const [key, value] of add.entries()) {
    const existing = into.lookupMaybe(key, PDFDict);
    const incoming = context.lookup(value);
    if (existing !== undefined && incoming instanceof PDFDict) {
      for (const [name, entry] of incoming.entries()) {
        if (!existing.has(name)) existing.set(name, entry);
      }
    } else if (!into.has(key)) {
      into.set(key, incoming instanceof PDFDict ? incoming.clone(context) : value);
    }
  }
}
