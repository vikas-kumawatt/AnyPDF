/**
 * Copies pages, and only what they need, from one parsed document into another (P1-11).
 *
 * pdf-lib's own `copyPages` follows every reference it meets. A link or a form field that points
 * at a page outside the selection then drags that page (and, through its annotations, more pages)
 * into the output as unreachable objects, and those references end up pointing at copies nobody
 * shows. This copier knows which source pages are selected:
 *
 * - a reference to a selected page becomes the reference of its copy (its first occurrence);
 * - a reference to any other page becomes `null`;
 * - an annotation dictionary that sits on no selected page becomes `null`, so a field's `/Kids`
 *   never pulls in widgets from pages left out (the AcroForm builder prunes the nulls).
 *
 * One copier is used per source document for a whole assembly, so resources shared by several
 * pages (fonts, images) are copied once.
 */
import type { PDFObject } from '@cantoo/pdf-lib';
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNull,
  PDFPageLeaf,
  PDFRef,
  PDFStream,
  type PDFContext,
} from '@cantoo/pdf-lib';

const PARENT = PDFName.of('Parent');
const SUBTYPE = PDFName.of('Subtype');
const RECT = PDFName.of('Rect');
const ANNOTS = PDFName.of('Annots');

/** True for an annotation dictionary (`/Subtype` and `/Rect`; `/Type /Annot` is optional). */
export function isAnnotation(object: PDFObject | undefined): object is PDFDict {
  return (
    object instanceof PDFDict &&
    !(object instanceof PDFPageLeaf) &&
    object.has(SUBTYPE) &&
    object.has(RECT)
  );
}

export class PageCopier {
  /** Source reference → destination reference (or null), for everything copied so far. */
  private readonly mapped = new Map<PDFRef, PDFRef | typeof PDFNull>();
  /** Every page of the source; selected ones map to their preallocated destination reference. */
  private readonly pages: Map<PDFRef, PDFRef | undefined>;
  /** Annotations on the selected source pages. Others are not copied. */
  private readonly annotations = new Set<PDFRef>();

  private readonly src: PDFContext;
  private readonly dest: PDFContext;

  constructor(src: PDFContext, dest: PDFContext, pages: Map<PDFRef, PDFRef | undefined>) {
    this.src = src;
    this.dest = dest;
    this.pages = pages;
    for (const [srcRef, destRef] of pages) {
      if (destRef === undefined) continue;
      const annots = src.lookupMaybe(srcRef, PDFDict)?.lookupMaybe(ANNOTS, PDFArray);
      for (const item of annots?.asArray() ?? []) {
        if (item instanceof PDFRef) this.annotations.add(item);
      }
    }
  }

  /**
   * Copies the selected page `srcRef` into its preallocated reference. Inherited attributes
   * (resources, boxes, rotation) are written onto the copy, since it gets a new parent.
   */
  copyPage(srcRef: PDFRef): PDFPageLeaf {
    const destRef = this.pages.get(srcRef);
    const leaf = this.src.lookup(srcRef);
    if (destRef === undefined || !(leaf instanceof PDFPageLeaf)) {
      throw new Error('copyPage: not a selected page');
    }
    const flat = leaf.clone();
    for (const key of PDFPageLeaf.InheritableEntries) {
      const name = PDFName.of(key);
      const value = flat.getInheritableAttribute(name);
      if (value !== undefined && !flat.has(name)) flat.set(name, value);
    }
    flat.delete(PARENT);
    const copy = this.copyDict(flat);
    if (!(copy instanceof PDFPageLeaf)) throw new Error('copyPage: copy is not a page');
    this.dest.assign(destRef, copy);
    this.mapped.set(srcRef, destRef);
    return copy;
  }

  /** Copies any object (and what it references) into the destination. */
  copy<T extends PDFObject>(object: T): T {
    if (object instanceof PDFRef) return this.copyRef(object) as unknown as T;
    if (object instanceof PDFStream) return this.copyStream(object) as unknown as T;
    if (object instanceof PDFDict) return this.copyDict(object) as unknown as T;
    if (object instanceof PDFArray) return this.copyArray(object) as unknown as T;
    return object.clone() as T;
  }

  /** The destination reference of an object already copied, without copying it. */
  existing(ref: PDFRef): PDFRef | undefined {
    const value = this.mapped.get(ref);
    return value instanceof PDFRef ? value : undefined;
  }

  private copyRef(ref: PDFRef): PDFRef | typeof PDFNull {
    const known = this.mapped.get(ref);
    if (known !== undefined) return known;
    if (this.pages.has(ref)) {
      const destRef = this.pages.get(ref);
      return destRef ?? PDFNull;
    }
    const value = this.src.lookup(ref);
    if (value === undefined || (isAnnotation(value) && !this.annotations.has(ref))) {
      this.mapped.set(ref, PDFNull);
      return PDFNull;
    }
    const destRef = this.dest.nextRef();
    this.mapped.set(ref, destRef);
    this.dest.assign(destRef, this.copy(value));
    return destRef;
  }

  private copyDict(dict: PDFDict): PDFDict {
    const clone = dict.clone(this.dest);
    for (const [key, value] of dict.entries()) clone.set(key, this.copy(value));
    return clone;
  }

  private copyArray(array: PDFArray): PDFArray {
    const clone = array.clone(this.dest);
    for (let i = 0; i < array.size(); i++) clone.set(i, this.copy(array.get(i)));
    return clone;
  }

  private copyStream(stream: PDFStream): PDFStream {
    const clone = stream.clone(this.dest);
    for (const [key, value] of stream.dict.entries()) clone.dict.set(key, this.copy(value));
    return clone;
  }
}
