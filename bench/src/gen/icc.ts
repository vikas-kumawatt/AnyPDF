/**
 * A minimal ICC v2 RGB display profile approximating sRGB (D65 primaries adapted to D50, gamma
 * 2.2 curves), written from the ICC.1:2001-04 specification for PDF/A output intents. It is a
 * synthetic stand-in, not the IEC 61966-2-1 profile: good enough for "has a valid ICC output
 * intent" checks, and veraPDF results on it are recorded rather than assumed.
 */
import { concat } from './util.ts';

function s15f16(v: number): number[] {
  const x = Math.round(v * 65536) | 0;
  return [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
}
const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const ascii = (s: string) => Array.from(s).map((c) => c.charCodeAt(0));

function xyzTag(x: number, y: number, z: number): Uint8Array {
  return Uint8Array.from([...ascii('XYZ '), 0, 0, 0, 0, ...s15f16(x), ...s15f16(y), ...s15f16(z)]);
}
function curvTag(gamma: number): Uint8Array {
  const g = Math.round(gamma * 256);
  return Uint8Array.from([...ascii('curv'), 0, 0, 0, 0, ...u32(1), (g >> 8) & 255, g & 255, 0, 0]);
}
function descTag(text: string): Uint8Array {
  const t = [...ascii(text), 0];
  // textDescriptionType: ASCII part, empty Unicode part, empty ScriptCode part (67 bytes).
  const body = [
    ...ascii('desc'),
    0,
    0,
    0,
    0,
    ...u32(t.length),
    ...t,
    ...u32(0),
    ...u32(0),
    0,
    0,
    0,
    ...new Array<number>(67).fill(0),
  ];
  return Uint8Array.from(body);
}
function textTag(text: string): Uint8Array {
  return Uint8Array.from([...ascii('text'), 0, 0, 0, 0, ...ascii(text), 0]);
}

export function srgbLikeProfile(): Uint8Array {
  const tags: [string, Uint8Array][] = [
    ['desc', descTag('AnyPDF synthetic sRGB-like (gamma 2.2)')],
    ['cprt', textTag('No copyright, use freely. Generated for the AnyPDF benchmark corpus.')],
    ['wtpt', xyzTag(0.9642, 1.0, 0.8249)],
    ['rXYZ', xyzTag(0.4361, 0.2225, 0.0139)],
    ['gXYZ', xyzTag(0.3851, 0.7169, 0.0971)],
    ['bXYZ', xyzTag(0.1431, 0.0606, 0.7141)],
    ['rTRC', curvTag(2.2)],
    ['gTRC', curvTag(2.2)],
    ['bTRC', curvTag(2.2)],
  ];
  const tableSize = 4 + tags.length * 12;
  let offset = 128 + tableSize;
  const table: number[] = [...u32(tags.length)];
  const datas: Uint8Array[] = [];
  for (const [sig, data] of tags) {
    const padded = concat([data, new Uint8Array((4 - (data.length % 4)) % 4)]);
    table.push(...ascii(sig), ...u32(offset), ...u32(data.length));
    datas.push(padded);
    offset += padded.length;
  }
  const size = offset;
  const header = [
    ...u32(size),
    0,
    0,
    0,
    0, // preferred CMM: none
    2,
    0x10,
    0,
    0, // version 2.1.0
    ...ascii('mntr'),
    ...ascii('RGB '),
    ...ascii('XYZ '),
    0x07,
    0xea,
    0,
    12,
    0,
    1,
    0,
    0,
    0,
    0,
    0,
    0, // 2026-12-01 00:00:00
    ...ascii('acsp'),
    0,
    0,
    0,
    0, // primary platform
    0,
    0,
    0,
    0, // flags
    0,
    0,
    0,
    0, // manufacturer
    0,
    0,
    0,
    0, // model
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0, // attributes
    0,
    0,
    0,
    0, // rendering intent: perceptual
    ...s15f16(0.9642),
    ...s15f16(1.0),
    ...s15f16(0.8249), // PCS illuminant D50
    0,
    0,
    0,
    0, // creator
  ];
  const head = Uint8Array.from([...header, ...new Array<number>(128 - header.length).fill(0)]);
  return concat([head, Uint8Array.from(table), ...datas]);
}
