// @ts-check
// Smoke test for MozJPEG: encode a PGM with cjpeg, then losslessly optimise it with jpegtran.
import { check, load, pgm, run } from './lib.mjs';

const cjpeg = await load('cjpeg.mjs');
const jpegtran = await load('jpegtran.mjs');
cjpeg.m.FS.writeFile('/in.pgm', pgm(96, 64).bytes);
run(cjpeg, ['-quality', '80', '-outfile', '/out.jpg', '/in.pgm']);
const jpg = cjpeg.m.FS.readFile('/out.jpg');
check(jpg[0] === 0xff && jpg[1] === 0xd8, 'JPEG SOI marker');

jpegtran.m.FS.writeFile('/in.jpg', jpg);
run(jpegtran, ['-copy', 'none', '-optimize', '-progressive', '-outfile', '/opt.jpg', '/in.jpg']);
const opt = jpegtran.m.FS.readFile('/opt.jpg');
check(
  opt[0] === 0xff && opt[1] === 0xd8 && opt.length <= jpg.length + 64,
  'jpegtran output is a JPEG',
);
console.log(`mozjpeg smoke: ok (${String(jpg.length)} -> ${String(opt.length)} bytes)`);
