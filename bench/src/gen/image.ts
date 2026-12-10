/**
 * Procedural images and small encoders (PNG, BMP, TIFF, GIF, ICO) for the corpus, written from
 * the format specifications. Pixels are synthetic: gradients, shapes and noise, never photos.
 */
import { crc32, deflateSync } from 'node:zlib';
import { concat, latin1, type Rng } from './util.ts';

export interface Raster {
  w: number;
  h: number;
  /** Channels per pixel: 1 (grey), 3 (RGB) or 4 (RGBA). */
  c: 1 | 3 | 4;
  data: Uint8Array;
}

/** A "photo-like" RGB image: soft gradients, overlapping discs and sensor-like noise. */
export function photoLike(rng: Rng, w: number, h: number, noise = 6): Raster {
  const data = new Uint8Array(w * h * 3);
  const discs = Array.from({ length: 14 }, () => ({
    x: rng.next() * w,
    y: rng.next() * h,
    r: (0.05 + rng.next() * 0.25) * Math.min(w, h),
    col: [rng.int(0, 255), rng.int(0, 255), rng.int(0, 255)],
    a: 0.25 + rng.next() * 0.5,
  }));
  const c0 = [rng.int(40, 200), rng.int(40, 200), rng.int(40, 200)];
  const c1 = [rng.int(40, 200), rng.int(40, 200), rng.int(40, 200)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = (x / w + y / h) / 2;
      let r = (c0[0] as number) * (1 - t) + (c1[0] as number) * t;
      let g = (c0[1] as number) * (1 - t) + (c1[1] as number) * t;
      let b = (c0[2] as number) * (1 - t) + (c1[2] as number) * t;
      for (const d of discs) {
        const dist = Math.hypot(x - d.x, y - d.y);
        if (dist < d.r) {
          const k = d.a * (1 - (dist / d.r) ** 2);
          r = r * (1 - k) + (d.col[0] as number) * k;
          g = g * (1 - k) + (d.col[1] as number) * k;
          b = b * (1 - k) + (d.col[2] as number) * k;
        }
      }
      const i = (y * w + x) * 3;
      data[i] = clamp(r + rng.gauss() * noise);
      data[i + 1] = clamp(g + rng.gauss() * noise);
      data[i + 2] = clamp(b + rng.gauss() * noise);
    }
  }
  return { w, h, c: 3, data };
}

/** Flat-colour diagram (few colours, sharp edges): compresses well losslessly. */
export function diagram(rng: Rng, w: number, h: number): Raster {
  const data = new Uint8Array(w * h * 3).fill(255);
  const rects = Array.from({ length: 10 }, () => ({
    x: rng.int(0, w - 1),
    y: rng.int(0, h - 1),
    w: rng.int(w / 10, w / 3),
    h: rng.int(h / 10, h / 3),
    col: [rng.pick([0, 60, 120, 200]), rng.pick([0, 90, 160, 230]), rng.pick([0, 100, 180, 255])],
  }));
  for (const r of rects) {
    for (let y = r.y; y < Math.min(h, r.y + r.h); y++) {
      for (let x = r.x; x < Math.min(w, r.x + r.w); x++) {
        const i = (y * w + x) * 3;
        data[i] = r.col[0] as number;
        data[i + 1] = r.col[1] as number;
        data[i + 2] = r.col[2] as number;
      }
    }
  }
  return { w, h, c: 3, data };
}

export const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

export function toGray(r: Raster): Raster {
  if (r.c === 1) return r;
  const out = new Uint8Array(r.w * r.h);
  for (let i = 0; i < r.w * r.h; i++) {
    out[i] = clamp(
      0.299 * (r.data[i * r.c] as number) +
        0.587 * (r.data[i * r.c + 1] as number) +
        0.114 * (r.data[i * r.c + 2] as number),
    );
  }
  return { w: r.w, h: r.h, c: 1, data: out };
}

export function withAlpha(r: Raster, rng: Rng): Raster {
  const out = new Uint8Array(r.w * r.h * 4);
  const cx = r.w / 2;
  const cy = r.h / 2;
  for (let i = 0; i < r.w * r.h; i++) {
    const x = i % r.w;
    const y = Math.floor(i / r.w);
    out[i * 4] = r.data[i * r.c] as number;
    out[i * 4 + 1] = r.data[i * r.c + 1] as number;
    out[i * 4 + 2] = r.data[i * r.c + 2] as number;
    const d = Math.hypot((x - cx) / cx, (y - cy) / cy);
    out[i * 4 + 3] = clamp(255 * (1.1 - d) + rng.gauss() * 2);
  }
  return { w: r.w, h: r.h, c: 4, data: out };
}

/** Packs a grey raster into 1-bit rows (threshold 128; 1 = white, as DeviceGray 1-bit). */
export function toBits(g: Raster, threshold = 128): Uint8Array {
  const stride = Math.ceil(g.w / 8);
  const out = new Uint8Array(stride * g.h);
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      if ((g.data[y * g.w + x] as number) >= threshold) {
        const k = y * stride + (x >> 3);
        out[k] = (out[k] as number) | (0x80 >> (x & 7));
      }
    }
  }
  return out;
}

// ---- PNG ----
function chunk(type: string, data: Uint8Array): Uint8Array {
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, data.length);
  const td = concat([latin1(type), data]);
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32(td) >>> 0);
  return concat([len, td, crc]);
}

/** PNG encoder. bitDepth 16 duplicates each 8-bit sample; `palette` writes colour type 3. */
export function png(
  r: Raster,
  o: { bitDepth?: 8 | 16; palette?: Uint8Array; textChunk?: string } = {},
): Uint8Array {
  const depth = o.bitDepth ?? 8;
  const colourType = o.palette ? 3 : r.c === 1 ? 0 : r.c === 3 ? 2 : 6;
  const bpp = o.palette ? 1 : r.c * (depth / 8);
  const rows: Uint8Array[] = [];
  for (let y = 0; y < r.h; y++) {
    const row = new Uint8Array(1 + r.w * bpp);
    row[0] = 0;
    if (o.palette || depth === 8) row.set(r.data.subarray(y * r.w * r.c, (y + 1) * r.w * r.c), 1);
    else {
      for (let i = 0; i < r.w * r.c; i++) {
        const v = r.data[y * r.w * r.c + i] as number;
        row[1 + i * 2] = v;
        row[2 + i * 2] = v;
      }
    }
    rows.push(row);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, r.w);
  dv.setUint32(4, r.h);
  ihdr[8] = depth;
  ihdr[9] = colourType;
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr)];
  if (o.palette) parts.push(chunk('PLTE', o.palette));
  if (o.textChunk) parts.push(chunk('tEXt', latin1(`Comment\0${o.textChunk}`)));
  parts.push(
    chunk('IDAT', new Uint8Array(deflateSync(concat(rows), { level: 9 }))),
    chunk('IEND', new Uint8Array(0)),
  );
  return concat(parts);
}

/** Quantises RGB to a 6x6x6 palette (216 colours); returns indices and the PLTE bytes. */
export function quantise(r: Raster): { indexed: Raster; palette: Uint8Array } {
  const palette = new Uint8Array(216 * 3);
  for (let i = 0; i < 216; i++) {
    palette[i * 3] = Math.floor(i / 36) * 51;
    palette[i * 3 + 1] = (Math.floor(i / 6) % 6) * 51;
    palette[i * 3 + 2] = (i % 6) * 51;
  }
  const out = new Uint8Array(r.w * r.h);
  for (let i = 0; i < r.w * r.h; i++) {
    const q = (v: number) => Math.round(v / 51);
    out[i] =
      q(r.data[i * r.c] as number) * 36 +
      q(r.data[i * r.c + 1] as number) * 6 +
      q(r.data[i * r.c + 2] as number);
  }
  return { indexed: { w: r.w, h: r.h, c: 1, data: out }, palette };
}

// ---- BMP (24-bit, bottom-up) ----
export function bmp(r: Raster): Uint8Array {
  const stride = Math.ceil((r.w * 3) / 4) * 4;
  const size = 54 + stride * r.h;
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  out[0] = 0x42;
  out[1] = 0x4d;
  dv.setUint32(2, size, true);
  dv.setUint32(10, 54, true);
  dv.setUint32(14, 40, true);
  dv.setInt32(18, r.w, true);
  dv.setInt32(22, r.h, true);
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(34, stride * r.h, true);
  dv.setInt32(38, 2835, true);
  dv.setInt32(42, 2835, true);
  for (let y = 0; y < r.h; y++) {
    const row = 54 + (r.h - 1 - y) * stride;
    for (let x = 0; x < r.w; x++) {
      const i = (y * r.w + x) * r.c;
      out[row + x * 3] = r.data[i + (r.c === 1 ? 0 : 2)] as number;
      out[row + x * 3 + 1] = r.data[i + (r.c === 1 ? 0 : 1)] as number;
      out[row + x * 3 + 2] = r.data[i] as number;
    }
  }
  return out;
}

// ---- TIFF (baseline, uncompressed, little-endian, one IFD per page) ----
export function tiff(pages: Raster[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const header = new Uint8Array(8);
  const hv = new DataView(header.buffer);
  header[0] = 0x49;
  header[1] = 0x49;
  hv.setUint16(2, 42, true);
  hv.setUint32(4, 8, true);
  parts.push(header);
  let offset = 8;
  pages.forEach((r, pi) => {
    const entries = 10;
    const ifdSize = 2 + entries * 12 + 4;
    const bpsOff = offset + ifdSize;
    const bpsSize = r.c === 3 ? 6 : 0;
    const dataOff = bpsOff + bpsSize;
    const dataLen = r.w * r.h * r.c;
    const next = pi === pages.length - 1 ? 0 : dataOff + dataLen + (dataLen % 2);
    const ifd = new Uint8Array(ifdSize + bpsSize);
    const v = new DataView(ifd.buffer);
    v.setUint16(0, entries, true);
    let p = 2;
    const tag = (t: number, type: number, count: number, value: number) => {
      v.setUint16(p, t, true);
      v.setUint16(p + 2, type, true);
      v.setUint32(p + 4, count, true);
      if (type === 3 && count === 1) v.setUint16(p + 8, value, true);
      else v.setUint32(p + 8, value, true);
      p += 12;
    };
    tag(256, 4, 1, r.w);
    tag(257, 4, 1, r.h);
    tag(258, 3, r.c, r.c === 3 ? bpsOff : 8);
    tag(259, 3, 1, 1);
    tag(262, 3, 1, r.c === 1 ? 1 : 2);
    tag(273, 4, 1, dataOff);
    tag(277, 3, 1, r.c);
    tag(278, 4, 1, r.h);
    tag(279, 4, 1, dataLen);
    tag(284, 3, 1, 1);
    v.setUint32(p, next, true);
    if (r.c === 3) {
      v.setUint16(ifdSize, 8, true);
      v.setUint16(ifdSize + 2, 8, true);
      v.setUint16(ifdSize + 4, 8, true);
    }
    parts.push(ifd, r.data.subarray(0, dataLen));
    if (dataLen % 2) parts.push(new Uint8Array(1));
    offset = next;
  });
  return concat(parts);
}

// ---- GIF (LZW with a clear code every 254 codes, so codes stay 9 bits; valid and simple) ----
export function gif(frames: Raster[], palette: Uint8Array): Uint8Array {
  const w = frames[0]?.w ?? 1;
  const h = frames[0]?.h ?? 1;
  const out: number[] = [...latin1('GIF89a')];
  out.push(w & 255, w >> 8, h & 255, h >> 8, 0xf7, 0, 0);
  for (let i = 0; i < 256 * 3; i++) out.push(palette[i] ?? 0);
  if (frames.length > 1) out.push(0x21, 0xff, 11, ...latin1('NETSCAPE2.0'), 3, 1, 0, 0, 0);
  for (const f of frames) {
    out.push(0x21, 0xf9, 4, 0, 50, 0, 0, 0);
    out.push(0x2c, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 0);
    out.push(8);
    const codes: number[] = [256];
    let n = 0;
    for (const px of f.data) {
      codes.push(px);
      if (++n === 254) {
        codes.push(256);
        n = 0;
      }
    }
    codes.push(257);
    const bytes: number[] = [];
    let acc = 0;
    let bits = 0;
    for (const c of codes) {
      acc |= c << bits;
      bits += 9;
      while (bits >= 8) {
        bytes.push(acc & 255);
        acc >>>= 8;
        bits -= 8;
      }
    }
    if (bits) bytes.push(acc & 255);
    for (let i = 0; i < bytes.length; i += 255) {
      const sub = bytes.slice(i, i + 255);
      out.push(sub.length, ...sub);
    }
    out.push(0);
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}

/** ICO with one PNG-encoded image. */
export function ico(pngBytes: Uint8Array, w: number, h: number): Uint8Array {
  const head = new Uint8Array(22);
  const v = new DataView(head.buffer);
  v.setUint16(2, 1, true);
  v.setUint16(4, 1, true);
  head[6] = w >= 256 ? 0 : w;
  head[7] = h >= 256 ? 0 : h;
  v.setUint16(10, 1, true);
  v.setUint16(12, 32, true);
  v.setUint32(14, pngBytes.length, true);
  v.setUint32(18, 22, true);
  return concat([head, pngBytes]);
}

/** Inserts an EXIF APP1 segment with only an Orientation tag after the JPEG SOI marker. */
export function jpegWithOrientation(jpeg: Uint8Array, orientation: number): Uint8Array {
  const tiffHdr = [
    0x4d,
    0x4d,
    0,
    42,
    0,
    0,
    0,
    8,
    0,
    1,
    1,
    0x12,
    0,
    3,
    0,
    0,
    0,
    1,
    0,
    orientation,
    0,
    0,
    0,
    0,
    0,
    0,
  ];
  const payload = [...latin1('Exif\0\0'), ...tiffHdr];
  const len = payload.length + 2;
  const app1 = Uint8Array.from([0xff, 0xe1, len >> 8, len & 255, ...payload]);
  return concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
}
