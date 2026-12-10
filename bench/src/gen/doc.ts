/**
 * Page-level helpers on top of the PDF object writer: pages, fonts, text flow with line
 * breaking (LTR, RTL and CJK), images, and ground-truth text per page.
 */
import { EmbeddedFont, standardFont } from './font.ts';
import type { FontKey } from '../corpus/fonts.ts';
import {
  PdfDoc,
  Ref,
  Stream,
  bstr,
  flateStream,
  fmtNum,
  n,
  s,
  type Dict,
  type SaveOptions,
  type SaveResult,
  type Val,
} from './pdf.ts';
import { latin1, sha256, utf8 } from './util.ts';

export const A4: [number, number] = [595.28, 841.89];
export const LETTER: [number, number] = [612, 792];

export const FIXED_DATE = 'D:20261201000000Z';

export class Page {
  readonly ref: Ref;
  readonly width: number;
  readonly height: number;
  readonly dict: Dict;
  readonly ops: string[] = [];
  readonly fonts: Dict = {};
  readonly xobjects: Dict = {};
  readonly extg: Dict = {};
  readonly properties: Dict = {};
  readonly shadings: Dict = {};
  readonly annots: Ref[] = [];
  /** Ground truth: the logical text of the page, in reading order. */
  truth: string[] = [];
  /** Ground truth that comes after the body in reading order (footers). */
  tail: string[] = [];
  compress = true;

  constructor(ref: Ref, width: number, height: number, dict: Dict) {
    this.ref = ref;
    this.width = width;
    this.height = height;
    this.dict = dict;
  }

  op(...lines: string[]) {
    this.ops.push(...lines);
  }
}

/** A font usable on pages: either embedded (shaped) or a standard-14 font (Latin-1 text). */
export interface FontHandle {
  name: string;
  embedded: EmbeddedFont | undefined;
  ref: Ref;
}

export class DocBuilder {
  readonly doc = new PdfDoc();
  readonly pagesRef: Ref;
  readonly catalog: Dict;
  readonly catalogRef: Ref;
  readonly pages: Page[] = [];
  private fontList: FontHandle[] = [];
  private imgCount = 0;

  constructor() {
    EmbeddedFont.resetTags();
    this.pagesRef = this.doc.alloc();
    this.catalogRef = this.doc.alloc();
    this.catalog = { Type: n('Catalog'), Pages: this.pagesRef };
  }

  embed(key: FontKey): FontHandle {
    const ef = new EmbeddedFont(this.doc, key);
    const h = { name: `F${String(this.fontList.length + 1)}`, embedded: ef, ref: ef.ref };
    this.fontList.push(h);
    return h;
  }

  standard(base: string): FontHandle {
    const ref = this.doc.add(standardFont(base));
    const h = { name: `F${String(this.fontList.length + 1)}`, embedded: undefined, ref };
    this.fontList.push(h);
    return h;
  }

  addPage(width: number, height: number, extra: Dict = {}): Page {
    const ref = this.doc.alloc();
    const p = new Page(ref, width, height, {
      Type: n('Page'),
      Parent: this.pagesRef,
      MediaBox: [0, 0, width, height],
      ...extra,
    });
    this.pages.push(p);
    return p;
  }

  /** Registers an image XObject; returns its resource name for `Do`. */
  image(page: Page, ref: Ref): string {
    const name = `Im${String(++this.imgCount)}`;
    page.xobjects[name] = ref;
    return name;
  }

  useFont(page: Page, f: FontHandle) {
    page.fonts[f.name] = f.ref;
  }

  /** Text run at (x, y) baseline. Embedded fonts are shaped; standard fonts take Latin-1. */
  text(
    page: Page,
    f: FontHandle,
    size: number,
    x: number,
    y: number,
    str: string,
    rtl = false,
    mode = 0,
  ) {
    this.useFont(page, f);
    const tr = mode ? `${String(mode)} Tr ` : '';
    if (f.embedded) {
      const sh = f.embedded.shape(str, rtl);
      page.op(
        `BT ${tr}/${f.name} ${fmtNum(size)} Tf ${fmtNum(x)} ${fmtNum(y)} Td <${sh.hex}> Tj ET`,
      );
      return sh.width * size;
    }
    page.op(
      `BT ${tr}/${f.name} ${fmtNum(size)} Tf ${fmtNum(x)} ${fmtNum(y)} Td ${pdfLiteral(str)} Tj ET`,
    );
    return approxWidth(str) * size;
  }

  measure(f: FontHandle, size: number, str: string, rtl = false): number {
    return (f.embedded ? f.embedded.measure(str, rtl) : approxWidth(str)) * size;
  }

  /**
   * Flows paragraphs into a box, adding pages as needed. Returns the pages used.
   * `cjk` breaks between any two characters; `rtl` right-aligns and shapes right to left.
   */
  flow(
    f: FontHandle,
    size: number,
    paragraphs: string[],
    o: {
      pageSize?: [number, number];
      margin?: number;
      leading?: number;
      rtl?: boolean;
      cjk?: boolean;
      startPage?: Page;
      top?: number;
      header?: (p: Page, index: number) => void;
    } = {},
  ): Page[] {
    const [W, H] = o.pageSize ?? A4;
    const m = o.margin ?? 56;
    const lead = o.leading ?? size * 1.45;
    const used: Page[] = [];
    let page = o.startPage ?? this.newFlowPage(W, H, used, o.header);
    if (o.startPage) used.push(page);
    let y = o.top ?? page.height - m - size;
    const maxW = page.width - 2 * m;
    for (const para of paragraphs) {
      const lines = this.breakLines(f, size, para, maxW, o.rtl ?? false, o.cjk ?? false);
      for (const line of lines) {
        if (y < m) {
          page = this.newFlowPage(W, H, used, o.header);
          y = page.height - m - size;
        }
        const w = this.measure(f, size, line, o.rtl);
        const x = o.rtl ? page.width - m - w : m;
        this.text(page, f, size, x, y, line, o.rtl);
        page.truth.push(line);
        y -= lead;
      }
      page.truth.push('');
      y -= lead * 0.5;
    }
    return used;
  }

  private newFlowPage(W: number, H: number, used: Page[], header?: (p: Page, i: number) => void) {
    const p = this.addPage(W, H);
    used.push(p);
    header?.(p, this.pages.length);
    return p;
  }

  breakLines(f: FontHandle, size: number, para: string, maxW: number, rtl: boolean, cjk: boolean) {
    const tokens = cjk ? Array.from(para) : para.split(/ +/);
    const sep = cjk ? '' : ' ';
    const lines: string[] = [];
    let cur = '';
    for (const t of tokens) {
      const cand = cur ? cur + sep + t : t;
      if (cur && this.measure(f, size, cand, rtl) > maxW) {
        lines.push(cur);
        cur = t;
      } else cur = cand;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  /** Writes fonts, page contents and the page tree; returns the saved file. */
  finish(
    opts: Omit<SaveOptions, 'root' | 'info'> & { info?: Dict; pageTree?: 'flat' | 'deep' } = {},
  ): SaveResult {
    for (const f of this.fontList) f.embedded?.finish(this.doc);
    for (const p of this.pages) this.finishPage(p);
    this.writePageTree(opts.pageTree ?? 'flat');
    this.doc.set(this.catalogRef, this.catalog);
    const infoRef = opts.info === undefined ? undefined : this.doc.add(opts.info);
    const id =
      opts.id ??
      Uint8Array.from(
        Buffer.from(
          sha256(utf8(JSON.stringify(this.pages.map((p) => p.truth)))).slice(0, 32),
          'hex',
        ),
      );
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- removes the builder-only options
    const { info: _info, pageTree: _tree, ...save } = opts;
    return this.doc.save({
      ...save,
      root: this.catalogRef,
      ...(infoRef ? { info: infoRef } : {}),
      id,
    });
  }

  finishPage(p: Page) {
    const data = latin1(p.ops.join('\n'));
    const content = this.doc.add(p.compress ? flateStream({}, data) : new Stream({}, data));
    const res: Dict = {};
    if (Object.keys(p.fonts).length) res['Font'] = p.fonts;
    if (Object.keys(p.xobjects).length) res['XObject'] = p.xobjects;
    if (Object.keys(p.extg).length) res['ExtGState'] = p.extg;
    if (Object.keys(p.properties).length) res['Properties'] = p.properties;
    if (Object.keys(p.shadings).length) res['Shading'] = p.shadings;
    const dict: Dict = { ...p.dict, Resources: res, Contents: content };
    if (p.annots.length) dict['Annots'] = p.annots;
    this.doc.set(p.ref, dict);
  }

  private writePageTree(kind: 'flat' | 'deep') {
    if (kind === 'flat' || this.pages.length <= 10) {
      this.doc.set(this.pagesRef, {
        Type: n('Pages'),
        Kids: this.pages.map((p) => p.ref),
        Count: this.pages.length,
      });
      return;
    }
    // Balanced tree with fan-out 10, as large real-world files have.
    let level: { ref: Ref; count: number }[] = this.pages.map((p) => ({ ref: p.ref, count: 1 }));
    const parentOf = new Map<number, Ref>();
    while (level.length > 10) {
      const next: { ref: Ref; count: number }[] = [];
      for (let i = 0; i < level.length; i += 10) {
        const kids = level.slice(i, i + 10);
        const ref = this.doc.alloc();
        const count = kids.reduce((a, k) => a + k.count, 0);
        this.doc.set(ref, { Type: n('Pages'), Kids: kids.map((k) => k.ref), Count: count });
        kids.forEach((k) => parentOf.set(k.ref.num, ref));
        next.push({ ref, count });
      }
      level = next;
    }
    this.doc.set(this.pagesRef, {
      Type: n('Pages'),
      Kids: level.map((k) => k.ref),
      Count: this.pages.length,
    });
    level.forEach((k) => parentOf.set(k.ref.num, this.pagesRef));
    // Fix Parent links.
    for (const [num, parent] of parentOf) {
      const v = this.doc.get(new Ref(num));
      if (
        v &&
        !(v instanceof Stream) &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        !(v instanceof Ref)
      ) {
        (v as Dict)['Parent'] = parent;
      }
    }
  }

  truth(): { pages: string[] } {
    return {
      pages: this.pages.map((p) =>
        [...p.truth, ...p.tail]
          .join('\n')
          .replace(/\n{2,}/g, '\n\n')
          .trim(),
      ),
    };
  }
}

/** Info dictionary with fixed dates (deterministic output). */
export function info(title: string, extra: Dict = {}): Dict {
  return {
    Title: s(title),
    Author: s('AnyPDF benchmark generator'),
    Subject: s('Synthetic benchmark document. Contains no personal data.'),
    Creator: s('AnyPDF bench corpus generator (P0-07)'),
    Producer: s('AnyPDF bench pdf writer'),
    CreationDate: bstr(FIXED_DATE),
    ModDate: bstr(FIXED_DATE),
    ...extra,
  };
}

export function pdfLiteral(str: string): string {
  return '(' + str.replace(/[\\()]/g, (c) => '\\' + c) + ')';
}

/** Rough Helvetica-like average width per character (em), for standard-14 text placement. */
export function approxWidth(str: string): number {
  let w = 0;
  for (const ch of str) {
    if (ch === ' ') w += 0.278;
    else if (/[il.,;:'|!]/.test(ch)) w += 0.25;
    else if (/[mwMW]/.test(ch)) w += 0.85;
    else if (/[A-Z]/.test(ch)) w += 0.68;
    else w += 0.54;
  }
  return w;
}

const COMPONENTS = { DeviceGray: 1, DeviceRGB: 3, DeviceCMYK: 4 } as const;

/** Bytes of unfiltered image data: each row is padded to a whole byte (ISO 32000-1 §8.9.3). */
export function imageDataLength(w: number, h: number, components: number, bpc: number): number {
  return Math.ceil((w * components * bpc) / 8) * h;
}

/** Image XObject from raw samples (Flate unless `compress` is false). Throws if `samples` does
 * not hold exactly Width × Height × components × BitsPerComponent / 8 bytes (rows byte-padded). */
export function rawImage(
  doc: PdfDoc,
  w: number,
  h: number,
  samples: Uint8Array,
  colorSpace: 'DeviceGray' | 'DeviceRGB' | 'DeviceCMYK',
  extra: Dict = {},
  compress = true,
): Ref {
  const dict: Dict = {
    Type: n('XObject'),
    Subtype: n('Image'),
    Width: w,
    Height: h,
    ColorSpace: n(colorSpace),
    BitsPerComponent: 8,
    ...extra,
  };
  const bpc = typeof dict['BitsPerComponent'] === 'number' ? dict['BitsPerComponent'] : 8;
  const want = imageDataLength(w, h, COMPONENTS[colorSpace], bpc);
  if (samples.length !== want)
    throw new Error(
      `rawImage: ${String(w)}x${String(h)} ${colorSpace} at ${String(bpc)} bpc needs ${String(want)} bytes, got ${String(samples.length)}`,
    );
  return doc.add(compress ? flateStream(dict, samples, 6) : new Stream(dict, samples));
}

/** 1-bit image (0 = black unless Decode says otherwise). */
export function bitImage(
  doc: PdfDoc,
  w: number,
  h: number,
  packed: Uint8Array,
  extra: Dict = {},
): Ref {
  return doc.add(
    flateStream(
      {
        Type: n('XObject'),
        Subtype: n('Image'),
        Width: w,
        Height: h,
        ColorSpace: n('DeviceGray'),
        BitsPerComponent: 1,
        ...extra,
      },
      packed,
    ),
  );
}

/** JPEG image XObject (DCTDecode). Reads size and components from the SOF marker. */
export function jpegImage(
  doc: PdfDoc,
  jpeg: Uint8Array,
  extra: Dict = {},
): { ref: Ref; w: number; h: number } {
  const { w, h, comps } = jpegInfo(jpeg);
  const cs = comps === 1 ? 'DeviceGray' : comps === 4 ? 'DeviceCMYK' : 'DeviceRGB';
  const ref = doc.add(
    new Stream(
      {
        Type: n('XObject'),
        Subtype: n('Image'),
        Width: w,
        Height: h,
        ColorSpace: n(cs),
        BitsPerComponent: 8,
        Filter: n('DCTDecode'),
        ...extra,
      },
      jpeg,
    ),
  );
  return { ref, w, h };
}

export function jpegInfo(b: Uint8Array): { w: number; h: number; comps: number } {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) throw new Error('bad JPEG marker');
    const m = b[i + 1] as number;
    const len = ((b[i + 2] as number) << 8) | (b[i + 3] as number);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      const h = ((b[i + 5] as number) << 8) | (b[i + 6] as number);
      const w = ((b[i + 7] as number) << 8) | (b[i + 8] as number);
      return { w, h, comps: b[i + 9] as number };
    }
    i += 2 + len;
  }
  throw new Error('no SOF in JPEG');
}

/** Draws an image XObject scaled to (w, h) at (x, y). */
export function drawImage(page: Page, name: string, x: number, y: number, w: number, h: number) {
  page.op(`q ${fmtNum(w)} 0 0 ${fmtNum(h)} ${fmtNum(x)} ${fmtNum(y)} cm /${name} Do Q`);
}

export type { Val };
