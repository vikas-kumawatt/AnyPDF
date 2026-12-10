/**
 * A minimal, deterministic PDF object writer for the synthetic benchmark corpus.
 *
 * It is written from the PDF specification (ISO 32000-1/-2), not from any other library, and is
 * deliberately low level: generators decide every object, so they can produce unusual or broken
 * structures on purpose (xref streams, object streams, incremental updates, encryption, damage).
 * Dev tooling only; never part of the product.
 */
import { deflateSync } from 'node:zlib';
import { concat, latin1, utf8 } from './util.ts';
import type { Encryptor } from './pdf-crypt.ts';

export class Name {
  readonly v: string;
  constructor(v: string) {
    this.v = v;
  }
}
export class PStr {
  readonly bytes: Uint8Array;
  readonly hex: boolean;
  constructor(bytes: Uint8Array, hex = false) {
    this.bytes = bytes;
    this.hex = hex;
  }
}
export class Ref {
  readonly num: number;
  readonly gen: number;
  constructor(num: number, gen = 0) {
    this.num = num;
    this.gen = gen;
  }
}
/** Bytes written verbatim (used to write deliberately malformed syntax). */
export class Raw {
  readonly bytes: Uint8Array;
  constructor(s: string | Uint8Array) {
    this.bytes = typeof s === 'string' ? latin1(s) : s;
  }
}
export class Stream {
  dict: Dict;
  data: Uint8Array;
  /** When false, the /Length written is `lengthOverride` (for damaged files). */
  lengthOverride: number | undefined;
  constructor(dict: Dict, data: Uint8Array) {
    this.dict = dict;
    this.data = data;
    this.lengthOverride = undefined;
  }
}
export interface Dict {
  [key: string]: Val | undefined;
}
export type Val = number | boolean | null | Name | PStr | Ref | Raw | Val[] | Dict;

export const n = (v: string): Name => new Name(v);
export const ref = (num: number): Ref => new Ref(num);

/**
 * A text string: PDFDocEncoding-compatible Latin-1 when possible, otherwise UTF-16BE with BOM.
 */
export function s(text: string): PStr {
  if (/^[\x20-\x7e\n\r\t]*$/.test(text)) return new PStr(latin1(text));
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = 0xfe;
  out[1] = 0xff;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out[2 + i * 2] = c >> 8;
    out[3 + i * 2] = c & 0xff;
  }
  return new PStr(out);
}
/** A byte string (written as hex). */
export const hex = (b: Uint8Array): PStr => new PStr(b, true);
/** A byte string from Latin-1 text (written literally). */
export const bstr = (text: string): PStr => new PStr(latin1(text));

export function fmtNum(x: number): string {
  if (!Number.isFinite(x)) throw new Error(`non-finite number ${String(x)}`);
  if (Number.isInteger(x)) return String(x);
  const r = x.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  return r === '-0' ? '0' : r;
}

const DELIMS = new Set('()<>[]{}/%#'.split(''));
function nameBytes(v: string): string {
  let out = '/';
  for (const ch of utf8(v)) {
    const c = String.fromCharCode(ch);
    if (ch < 0x21 || ch > 0x7e || DELIMS.has(c)) out += '#' + ch.toString(16).padStart(2, '0');
    else out += c;
  }
  return out;
}

function literalString(b: Uint8Array): Uint8Array {
  const out: number[] = [0x28];
  for (const c of b) {
    if (c === 0x28 || c === 0x29 || c === 0x5c) out.push(0x5c, c);
    else if (c === 0x0d) out.push(0x5c, 0x72);
    else out.push(c);
  }
  out.push(0x29);
  return Uint8Array.from(out);
}

const toHex = (b: Uint8Array): string => Buffer.from(b).toString('hex').toUpperCase();

/** Serialises one value. `crypt` encrypts strings for object `num` (null: no encryption). */
export function serialize(v: Val, crypt: ((b: Uint8Array) => Uint8Array) | null): Uint8Array {
  const parts: Uint8Array[] = [];
  const walk = (x: Val): void => {
    if (x === null) parts.push(latin1('null'));
    else if (typeof x === 'number') parts.push(latin1(fmtNum(x)));
    else if (typeof x === 'boolean') parts.push(latin1(x ? 'true' : 'false'));
    else if (x instanceof Name) parts.push(latin1(nameBytes(x.v)));
    else if (x instanceof Ref) parts.push(latin1(`${String(x.num)} ${String(x.gen)} R`));
    else if (x instanceof Raw) parts.push(x.bytes);
    else if (x instanceof PStr) {
      const b = crypt ? crypt(x.bytes) : x.bytes;
      parts.push(x.hex || crypt ? latin1(`<${toHex(b)}>`) : literalString(b));
    } else if (Array.isArray(x)) {
      parts.push(latin1('['));
      x.forEach((e, i) => {
        if (i > 0) parts.push(latin1(' '));
        walk(e);
      });
      parts.push(latin1(']'));
    } else {
      parts.push(latin1('<<'));
      for (const [k, val] of Object.entries(x)) {
        if (val === undefined) continue;
        parts.push(latin1(nameBytes(k) + ' '));
        walk(val);
        parts.push(latin1('\n'));
      }
      parts.push(latin1('>>'));
    }
  };
  walk(v);
  return concat(parts);
}

/** A Flate-compressed stream. */
export function flateStream(dict: Dict, data: Uint8Array, level = 9): Stream {
  return new Stream(
    { ...dict, Filter: n('FlateDecode') },
    new Uint8Array(deflateSync(data, { level })),
  );
}

export interface SaveOptions {
  version?: string;
  root: Ref;
  info?: Ref;
  /** First ID element; the second is the same unless `id2` is given. */
  id?: Uint8Array;
  id2?: Uint8Array;
  xref?: 'table' | 'stream';
  /** Pack plain objects into object streams (requires xref: 'stream'). */
  objectStreams?: boolean;
  encrypt?: Encryptor;
  /** Write no binary-comment line after the header. */
  noBinaryComment?: boolean;
  trailerExtra?: Dict;
}

export interface SaveResult {
  bytes: Uint8Array;
  xrefOffset: number;
  size: number;
  offsets: Map<number, number>;
}

export class PdfDoc {
  private objs: (Val | Stream | undefined)[] = [undefined];

  alloc(): Ref {
    this.objs.push(undefined);
    return new Ref(this.objs.length - 1);
  }
  set(r: Ref, v: Val | Stream): Ref {
    this.objs[r.num] = v;
    return r;
  }
  add(v: Val | Stream): Ref {
    const r = this.alloc();
    this.objs[r.num] = v;
    return r;
  }
  get(r: Ref): Val | Stream | undefined {
    return this.objs[r.num];
  }
  get size(): number {
    return this.objs.length;
  }

  private encNum = -1;

  private objectBytes(num: number, v: Val | Stream, enc: Encryptor | undefined): Uint8Array {
    const exempt = num === this.encNum || (enc?.isExempt(num, v) ?? true);
    const crypt = enc && !exempt ? (b: Uint8Array) => enc.encrypt(num, 0, b) : null;
    if (v instanceof Stream) {
      const data = crypt ? crypt(v.data) : v.data;
      const dict: Dict = { ...v.dict, Length: v.lengthOverride ?? data.length };
      return concat([
        latin1(`${String(num)} 0 obj\n`),
        serialize(dict, crypt),
        latin1('\nstream\n'),
        data,
        latin1('\nendstream\nendobj\n'),
      ]);
    }
    return concat([latin1(`${String(num)} 0 obj\n`), serialize(v, crypt), latin1('\nendobj\n')]);
  }

  save(o: SaveOptions): SaveResult {
    const enc = o.encrypt;
    const version = o.version ?? '1.7';
    const parts: Uint8Array[] = [latin1(`%PDF-${version}\n`)];
    if (!o.noBinaryComment) parts.push(Uint8Array.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    let pos = parts.reduce((a, p) => a + p.length, 0);
    const offsets = new Map<number, number>();
    const inObjStm = new Map<number, [number, number]>();
    const encRef = enc ? this.add(enc.dict()) : undefined;
    this.encNum = encRef?.num ?? -1;
    const id1 = o.id ?? new Uint8Array(16);
    const ids = [hex(id1), hex(o.id2 ?? id1)];

    const packable = (num: number, v: Val | Stream | undefined) =>
      o.objectStreams && v !== undefined && !(v instanceof Stream) && num !== encRef?.num;

    // Direct objects first.
    for (let num = 1; num < this.objs.length; num++) {
      const v = this.objs[num];
      if (v === undefined || packable(num, v)) continue;
      offsets.set(num, pos);
      const b = this.objectBytes(num, v, enc);
      parts.push(b);
      pos += b.length;
    }
    // Object streams (up to 100 objects each).
    if (o.objectStreams) {
      const nums = [...this.objs.keys()].filter((k) => k > 0 && packable(k, this.objs[k]));
      for (let i = 0; i < nums.length; i += 100) {
        const chunk = nums.slice(i, i + 100);
        const bodies = chunk.map((k) => serialize(this.objs[k] as Val, null));
        let header = '';
        let off = 0;
        const bodyParts: Uint8Array[] = [];
        chunk.forEach((k, j) => {
          header += `${String(k)} ${String(off)} `;
          const b = concat([bodies[j] as Uint8Array, latin1('\n')]);
          bodyParts.push(b);
          off += b.length;
        });
        const head = latin1(header + '\n');
        const stm = flateStream(
          { Type: n('ObjStm'), N: chunk.length, First: head.length },
          concat([head, ...bodyParts]),
        );
        const stmRef = this.add(stm);
        chunk.forEach((k, j) => inObjStm.set(k, [stmRef.num, j]));
        offsets.set(stmRef.num, pos);
        const b = this.objectBytes(stmRef.num, stm, enc);
        parts.push(b);
        pos += b.length;
      }
    }

    const size = this.objs.length + (o.xref === 'stream' ? 1 : 0);
    const trailer: Dict = {
      Size: size,
      Root: o.root,
      Info: o.info,
      Encrypt: encRef,
      ID: ids,
      ...o.trailerExtra,
    };
    const xrefOffset = pos;
    if (o.xref === 'stream') {
      const xrefNum = this.objs.length;
      offsets.set(xrefNum, pos);
      const rows: Uint8Array[] = [];
      for (let k = 0; k < size; k++) {
        const row = new Uint8Array(7);
        const dv = new DataView(row.buffer);
        const inStm = inObjStm.get(k);
        const off = offsets.get(k);
        if (inStm) {
          row[0] = 2;
          dv.setUint32(1, inStm[0]);
          dv.setUint16(5, inStm[1]);
        } else if (off !== undefined) {
          row[0] = 1;
          dv.setUint32(1, off);
        } else {
          row[0] = 0;
          dv.setUint16(5, k === 0 ? 65535 : 0);
        }
        rows.push(row);
      }
      const xs = flateStream({ ...trailer, Type: n('XRef'), W: [1, 4, 2] }, concat(rows));
      // The xref stream is never encrypted.
      parts.push(
        concat([
          latin1(`${String(xrefNum)} 0 obj\n`),
          serialize({ ...xs.dict, Length: xs.data.length }, null),
          latin1('\nstream\n'),
          xs.data,
          latin1('\nendstream\nendobj\n'),
        ]),
      );
      parts.push(latin1(`startxref\n${String(xrefOffset)}\n%%EOF\n`));
    } else {
      let x = `xref\n0 ${String(size)}\n0000000000 65535 f\r\n`;
      for (let k = 1; k < size; k++) {
        const off = offsets.get(k);
        x +=
          off === undefined
            ? '0000000000 00000 f\r\n'
            : `${String(off).padStart(10, '0')} 00000 n\r\n`;
      }
      parts.push(latin1(x + 'trailer\n'));
      parts.push(serialize(trailer, null));
      parts.push(latin1(`\nstartxref\n${String(xrefOffset)}\n%%EOF\n`));
    }
    return { bytes: concat(parts), xrefOffset, size, offsets };
  }

  /**
   * Appends an incremental update containing the given objects (new or replaced) to a saved
   * document, with a classic xref section and /Prev pointing at the previous one.
   */
  saveIncremental(prev: SaveResult, nums: number[], o: SaveOptions): SaveResult {
    const parts: Uint8Array[] = [prev.bytes];
    let pos = prev.bytes.length;
    const offsets = new Map<number, number>();
    for (const num of [...nums].sort((a, b) => a - b)) {
      const v = this.objs[num];
      if (v === undefined) throw new Error(`object ${String(num)} not set`);
      offsets.set(num, pos);
      const b = this.objectBytes(num, v, undefined);
      parts.push(b);
      pos += b.length;
    }
    const size = Math.max(prev.size, this.objs.length);
    let x = 'xref\n0 1\n0000000000 65535 f\r\n';
    for (const [num, off] of [...offsets].sort((a, b) => a[0] - b[0])) {
      x += `${String(num)} 1\n${String(off).padStart(10, '0')} 00000 n\r\n`;
    }
    const xrefOffset = pos;
    parts.push(latin1(x + 'trailer\n'));
    const id1 = o.id ?? new Uint8Array(16);
    parts.push(
      serialize(
        {
          Size: size,
          Root: o.root,
          Info: o.info,
          Prev: prev.xrefOffset,
          ID: [hex(id1), hex(o.id2 ?? id1)],
          ...o.trailerExtra,
        },
        null,
      ),
    );
    parts.push(latin1(`\nstartxref\n${String(xrefOffset)}\n%%EOF\n`));
    return { bytes: concat(parts), xrefOffset, size, offsets };
  }
}
