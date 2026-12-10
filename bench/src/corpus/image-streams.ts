/**
 * Checks that every uncompressed or plain-Flate image XObject in a PDF holds exactly
 * Width × Height × components × BitsPerComponent / 8 bytes of sample data (rows padded to a whole
 * byte, ISO 32000-1 §8.9.3). A short stream makes engines paint the missing rows black, as
 * `images-16-bit` did before P0-07's fix.
 *
 * Skipped, because their decoded length is not the sample length or cannot be read here:
 * DCT, JPX, JBIG2, CCITT and other filters; Flate with a predictor (DecodeParms); encrypted files.
 */
import { inflateSync } from 'node:zlib';
import { imageDataLength } from '../gen/doc.ts';

export interface ImageStreamProblem {
  object: string;
  message: string;
}

const DEVICE_COMPONENTS: Record<string, number> = {
  DeviceGray: 1,
  CalGray: 1,
  G: 1,
  DeviceRGB: 3,
  CalRGB: 3,
  RGB: 3,
  Lab: 3,
  DeviceCMYK: 4,
  CMYK: 4,
  Indexed: 1,
  I: 1,
  Separation: 1,
  Pattern: 1,
};

const intOf = (dict: string, key: string): number | undefined => {
  const m = new RegExp(`/${key}\\s+(\\d+)(?!\\s+\\d+\\s+R)`).exec(dict);
  return m ? Number(m[1]) : undefined;
};

/** Text of indirect object `num` (from "num gen obj" to "endobj" or "stream"). */
function objectText(src: string, num: string): string | undefined {
  const m = new RegExp(`(?:^|[\\r\\n\\s])${num}\\s+\\d+\\s+obj\\b`).exec(src);
  if (!m) return undefined;
  const start = m.index + m[0].length;
  const ends = [src.indexOf('endobj', start), src.indexOf('stream', start)].filter((i) => i >= 0);
  return src.slice(start, ends.length ? Math.min(...ends) : undefined);
}

/** Number of colour components of a /ColorSpace value, or undefined if it can't be told. */
function components(src: string, cs: string, depth = 0): number | undefined {
  if (depth > 4) return undefined;
  cs = cs.trim();
  const ref = /^(\d+)\s+\d+\s+R/.exec(cs);
  if (ref) {
    const obj = objectText(src, ref[1] ?? '');
    return obj === undefined ? undefined : components(src, obj, depth + 1);
  }
  const name = /^\/([A-Za-z]+)/.exec(cs);
  if (name) return DEVICE_COMPONENTS[name[1] ?? ''];
  const arr = /^\[\s*\/([A-Za-z]+)([\s\S]*)/.exec(cs);
  if (!arr) return undefined;
  const family = arr[1] ?? '';
  const rest = arr[2] ?? '';
  if (family === 'ICCBased') {
    const r = /^\s*(\d+)\s+\d+\s+R/.exec(rest);
    const obj = r ? objectText(src, r[1] ?? '') : undefined;
    return obj ? intOf(obj, 'N') : undefined;
  }
  if (family === 'DeviceN') {
    const names = /^\s*\[([^\]]*)\]/.exec(rest);
    return names ? (names[1]?.match(/\/[^\s/[\]]+/g) ?? []).length : undefined;
  }
  return DEVICE_COMPONENTS[family];
}

/** Value text of `/ColorSpace` in a dictionary (a name, a reference or a bracketed array). */
function colorSpaceValue(dict: string): string | undefined {
  const i = dict.indexOf('/ColorSpace');
  if (i < 0) return undefined;
  const v = dict.slice(i + '/ColorSpace'.length).trimStart();
  if (!v.startsWith('[')) return v;
  let level = 0;
  for (let j = 0; j < v.length; j++) {
    if (v[j] === '[') level++;
    else if (v[j] === ']' && --level === 0) return v.slice(0, j + 1);
  }
  return v;
}

export function checkImageStreams(bytes: Uint8Array): ImageStreamProblem[] {
  const buf = Buffer.from(bytes);
  const src = buf.toString('latin1');
  if (/\/Encrypt\s/.test(src)) return [];
  const problems: ImageStreamProblem[] = [];
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const s = src.indexOf('stream', m.index);
    const endobj = src.indexOf('endobj', m.index);
    if (s < 0 || (endobj >= 0 && endobj < s)) continue;
    const dict = src.slice(m.index + m[0].length, s);
    if (!/\/Subtype\s*\/Image\b/.test(dict)) continue;
    const object = `${m[1] ?? ''} ${m[2] ?? ''} obj`;
    const eol = src.startsWith('\r\n', s + 6) ? 2 : 1;
    const start = s + 6 + eol;
    const declared = intOf(dict, 'Length');
    const end = declared ?? src.indexOf('endstream', start) - start;
    re.lastIndex = start + Math.max(0, end);

    const filter = /\/Filter\s*(?:\[\s*)?\/([A-Za-z0-9]+)\s*\]?/.exec(dict)?.[1];
    const multiple = /\/Filter\s*\[\s*\/[A-Za-z0-9]+\s+\/[A-Za-z0-9]+/.test(dict);
    if ((filter && filter !== 'FlateDecode') || multiple || /\/DecodeParms\b/.test(dict)) continue;

    const w = intOf(dict, 'Width');
    const h = intOf(dict, 'Height');
    const mask = /\/ImageMask\s+true/.test(dict);
    const bpc = mask ? 1 : intOf(dict, 'BitsPerComponent');
    const csValue = colorSpaceValue(dict);
    const comps = mask ? 1 : csValue ? components(src, csValue) : undefined;
    if (w === undefined || h === undefined || bpc === undefined || comps === undefined) {
      problems.push({
        object,
        message: 'cannot read Width, Height, BitsPerComponent or ColorSpace',
      });
      continue;
    }
    let data: Buffer = buf.subarray(start, start + end);
    if (filter === 'FlateDecode') {
      try {
        data = inflateSync(data);
      } catch (e) {
        problems.push({ object, message: `Flate data does not inflate: ${(e as Error).message}` });
        continue;
      }
    } else if (declared === undefined) {
      // No direct /Length: drop the end-of-line before "endstream".
      while (data.length && (data.at(-1) === 0x0a || data.at(-1) === 0x0d))
        data = data.subarray(0, -1);
    }
    const want = imageDataLength(w, h, comps, bpc);
    if (data.length !== want)
      problems.push({
        object,
        message: `${String(w)}x${String(h)}, ${String(comps)} components at ${String(bpc)} bpc needs ${String(want)} bytes, has ${String(data.length)}`,
      });
  }
  return problems;
}
