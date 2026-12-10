// @ts-check
// Smoke test for OpenJPEG: lossless PGM -> JP2 -> PGM round trip must give back the same pixels.
import { check, load, pgm, run } from './lib.mjs';

const enc = await load('opj_compress.mjs');
const dec = await load('opj_decompress.mjs');
const { bytes, pixels } = pgm(64, 48);

enc.m.FS.writeFile('/in.pgm', bytes);
run(enc, ['-i', '/in.pgm', '-o', '/out.jp2']);
const jp2 = enc.m.FS.readFile('/out.jp2');
check(jp2.length > 0 && jp2[4] === 0x6a && jp2[5] === 0x50, 'JP2 signature box');

dec.m.FS.writeFile('/in.jp2', jp2);
run(dec, ['-i', '/in.jp2', '-o', '/back.pgm']);
const back = dec.m.FS.readFile('/back.pgm');
const tail = back.subarray(back.length - pixels.length);
check(
  tail.length === pixels.length && tail.every((v, i) => v === pixels[i]),
  'lossless round trip',
);
console.log(`openjpeg smoke: ok (${String(jp2.length)} byte JP2)`);
