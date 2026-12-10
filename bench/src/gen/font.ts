/**
 * Embedded fonts for the PDF writer: shaping and subsetting with fontkit (MIT), written to PDF as
 * Type0 / CIDFontType2 with Identity-H encoding, a CIDToGIDMap stream and a ToUnicode CMap.
 */
import { readFileSync } from 'node:fs';
import * as fontkit from 'fontkit';
import { assertFontsReady, fontPath, type FontKey } from '../corpus/fonts.ts';
import type { PdfDoc, Ref } from './pdf.ts';
import { bstr, flateStream, n, type Dict } from './pdf.ts';
import { latin1 } from './util.ts';

interface FkGlyph {
  id: number;
  codePoints: number[];
  advanceWidth: number;
}
interface FkRun {
  glyphs: FkGlyph[];
  positions: { xAdvance: number; xOffset: number; yOffset: number }[];
}
interface FkSubset {
  includeGlyph(g: FkGlyph | number): number;
  encode(): Uint8Array;
}
interface FkFont {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  postscriptName: string;
  layout(
    text: string,
    features?: string[],
    script?: string,
    language?: string,
    direction?: string,
  ): FkRun;
  createSubset(): FkSubset;
  namedVariations?: Record<string, Record<string, number>>;
  getVariation(name: string): FkFont;
}

const cache = new Map<FontKey, FkFont>();
const PS_NAME = new WeakMap<FkFont, string>();
function load(key: FontKey): FkFont {
  let f = cache.get(key);
  if (!f) {
    assertFontsReady([key]); // a clear "run `pnpm bench:fonts`" error, even for a spec marked fonts: false
    f = fontkit.create(readFileSync(fontPath(key))) as FkFont;
    // Noto Sans Hebrew and the CJK fonts are variable fonts whose default instance is Thin
    // (wght 100); text set in them should use the Regular instance like the other fonts.
    // fontkit keeps the default instance's PostScript name, so the instance name is set here.
    if (!f.postscriptName.endsWith('-Regular') && f.namedVariations?.['Regular']) {
      const family = f.postscriptName.replace(/-[^-]*$/, '');
      f = f.getVariation('Regular');
      PS_NAME.set(f, `${family}-Regular`);
    }
    cache.set(key, f);
  }
  return f;
}

export interface Shaped {
  /** Hex string of 2-byte CIDs, ready for a `<…> Tj`. */
  hex: string;
  /** Advance width in text-space units per 1 pt of font size. */
  width: number;
}

let subsetCounter = 0;

/** One embedded font subset inside one PDF document. */
export class EmbeddedFont {
  readonly key: FontKey;
  readonly font: FkFont;
  readonly ref: Ref;
  private subset: FkSubset;
  private cidUnicode = new Map<number, string>();
  private cidWidth = new Map<number, number>();
  /** CID per (subset glyph, text): one glyph can stand for different text (shared shapes). */
  private cidOf = new Map<string, number>();
  private cidGid: number[] = [0];
  readonly tag: string;

  constructor(doc: PdfDoc, key: FontKey) {
    this.key = key;
    this.font = load(key);
    this.ref = doc.alloc();
    this.subset = this.font.createSubset();
    // Six upper-case letters, deterministic per document order.
    subsetCounter++;
    let t = '';
    let v = subsetCounter;
    for (let i = 0; i < 6; i++) {
      t += String.fromCharCode(65 + (v % 26));
      v = Math.floor(v / 26) + 7 * (i + 1);
    }
    this.tag = t;
  }

  static resetTags() {
    subsetCounter = 0;
  }

  /** Shape a run (no line breaking). `rtl` reverses into visual order, as PDF needs. */
  shape(text: string, rtl = false): Shaped {
    const run = this.font.layout(text, undefined, undefined, undefined, rtl ? 'rtl' : 'ltr');
    let hexStr = '';
    let w = 0;
    run.glyphs.forEach((g, i) => {
      const gid = this.subset.includeGlyph(g);
      const text = String.fromCodePoint(...g.codePoints);
      const k = `${String(gid)}:${text}`;
      let cid = this.cidOf.get(k);
      if (cid === undefined) {
        cid = this.cidGid.length;
        this.cidGid.push(gid);
        this.cidOf.set(k, cid);
        if (text) this.cidUnicode.set(cid, text);
      }
      const adv = run.positions[i]?.xAdvance ?? g.advanceWidth;
      this.cidWidth.set(cid, Math.round((g.advanceWidth * 1000) / this.font.unitsPerEm));
      hexStr += cid.toString(16).padStart(4, '0');
      w += adv / this.font.unitsPerEm;
      // GPOS adjustments differing from the advance are ignored: fine for a synthetic corpus.
    });
    return { hex: hexStr.toUpperCase(), width: w };
  }

  measure(text: string, rtl = false): number {
    const run = this.font.layout(text, undefined, undefined, undefined, rtl ? 'rtl' : 'ltr');
    let w = 0;
    run.glyphs.forEach((g, i) => (w += run.positions[i]?.xAdvance ?? g.advanceWidth));
    return w / this.font.unitsPerEm;
  }

  get ascent(): number {
    return this.font.ascent / this.font.unitsPerEm;
  }

  /** Writes the font objects. Call once, after all text has been shaped. */
  finish(doc: PdfDoc): void {
    const upm = this.font.unitsPerEm;
    const sc = (v: number) => Math.round((v * 1000) / upm);
    const baseFont = `${this.tag}+${(PS_NAME.get(this.font) ?? this.font.postscriptName).replace(/[^A-Za-z0-9-]/g, '')}`;
    const fontFile = doc.add(flateStream({}, this.subset.encode()));
    const descriptor = doc.add({
      Type: n('FontDescriptor'),
      FontName: n(baseFont),
      Flags: 4,
      FontBBox: [
        sc(this.font.bbox.minX),
        sc(this.font.bbox.minY),
        sc(this.font.bbox.maxX),
        sc(this.font.bbox.maxY),
      ],
      ItalicAngle: 0,
      Ascent: sc(this.font.ascent),
      Descent: sc(this.font.descent),
      CapHeight: sc(this.font.capHeight || this.font.ascent),
      StemV: 80,
      FontFile2: fontFile,
      CIDSet: doc.add(flateStream({}, this.cidSet())),
    });
    const cids = [...this.cidWidth.keys()].sort((a, b) => a - b);
    const W: (number | number[])[] = [];
    for (const c of cids) W.push(c, [this.cidWidth.get(c) ?? 0]);
    const cidFont = doc.add({
      Type: n('Font'),
      Subtype: n('CIDFontType2'),
      BaseFont: n(baseFont),
      CIDSystemInfo: { Registry: bstr('Adobe'), Ordering: bstr('Identity'), Supplement: 0 },
      FontDescriptor: descriptor,
      DW: 1000,
      W,
      CIDToGIDMap: doc.add(flateStream({}, this.cidToGidMap())),
    });
    const toUnicode = doc.add(flateStream({}, latin1(this.toUnicodeCMap())));
    doc.set(this.ref, {
      Type: n('Font'),
      Subtype: n('Type0'),
      BaseFont: n(baseFont),
      Encoding: n('Identity-H'),
      DescendantFonts: [cidFont],
      ToUnicode: toUnicode,
    });
  }

  /** One bit per CID present (PDF/A-1 requires it for subset CIDFonts). */
  private cidSet(): Uint8Array {
    const out = new Uint8Array(Math.ceil(this.cidGid.length / 8));
    for (let c = 0; c < this.cidGid.length; c++)
      out[c >> 3] = (out[c >> 3] ?? 0) | (0x80 >> (c & 7));
    return out;
  }

  private cidToGidMap(): Uint8Array {
    const out = new Uint8Array(this.cidGid.length * 2);
    this.cidGid.forEach((gid, cid) => {
      out[cid * 2] = gid >> 8;
      out[cid * 2 + 1] = gid & 255;
    });
    return out;
  }

  private toUnicodeCMap(): string {
    const entries = [...this.cidUnicode].sort((a, b) => a[0] - b[0]);
    let body = '';
    for (let i = 0; i < entries.length; i += 100) {
      const chunk = entries.slice(i, i + 100);
      body += `${String(chunk.length)} beginbfchar\n`;
      for (const [cid, str] of chunk) {
        let u = '';
        for (let k = 0; k < str.length; k++) u += str.charCodeAt(k).toString(16).padStart(4, '0');
        body += `<${cid.toString(16).padStart(4, '0')}> <${u}>\n`;
      }
      body += 'endbfchar\n';
    }
    return (
      '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n' +
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n' +
      '/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n' +
      '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n' +
      body +
      'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n'
    );
  }
}

/** Standard 14 font dictionary (not embedded). */
export function standardFont(base: string, winAnsi = true): Dict {
  const d: Dict = { Type: n('Font'), Subtype: n('Type1'), BaseFont: n(base) };
  if (winAnsi && base !== 'Symbol' && base !== 'ZapfDingbats') d['Encoding'] = n('WinAnsiEncoding');
  return d;
}
