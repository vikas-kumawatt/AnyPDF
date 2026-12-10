/** Minimal ZIP writer and reader (APPNOTE 6.3), enough for OOXML, EPUB and the PII scan. */
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';
import { concat, utf8 } from './util.ts';

export interface ZipEntry {
  name: string;
  data: Uint8Array | string;
  /** Store without compression (required for the EPUB `mimetype` entry). */
  store?: boolean;
}

// Fixed timestamp 2026-12-01 00:00 (DOS format) for deterministic archives.
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 1;

export function zip(entries: ZipEntry[]): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = utf8(e.name);
    const raw = typeof e.data === 'string' ? utf8(e.data) : e.data;
    const comp = e.store ? raw : new Uint8Array(deflateRawSync(raw, { level: 9 }));
    const crc = crc32(raw) >>> 0;
    const method = e.store ? 0 : 8;
    const lh = new Uint8Array(30);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 names
    lv.setUint16(8, method, true);
    lv.setUint16(10, DOS_TIME, true);
    lv.setUint16(12, DOS_DATE, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, comp.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, name.length, true);
    locals.push(lh, name, comp);
    const ch = new Uint8Array(46);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, DOS_TIME, true);
    cv.setUint16(14, DOS_DATE, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, comp.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    centrals.push(ch, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = concat(centrals);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cd.length, true);
  ev.setUint32(16, offset, true);
  return concat([...locals, cd, end]);
}

/** Reads entries through the central directory. Throws on anything unusual. */
export function unzip(b: Uint8Array, maxEntryBytes = 64 * 1024 * 1024): Map<string, Uint8Array> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  const dec = new TextDecoder();
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('bad central directory');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    const ln = dv.getUint16(lho + 26, true);
    const lx = dv.getUint16(lho + 28, true);
    const data = b.subarray(lho + 30 + ln + lx, lho + 30 + ln + lx + csize);
    out.set(
      name,
      method === 0
        ? data
        : new Uint8Array(inflateRawSync(data, { maxOutputLength: maxEntryBytes })),
    );
    p += 46 + nlen + xlen + clen;
  }
  return out;
}
