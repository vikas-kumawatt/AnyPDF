// @ts-check
// Smoke test for jbig2enc: symbol-mode encode of a synthetic bitonal page into PDF-ready segments.
import { check, load, pbm, run } from './lib.mjs';

const jbig2 = await load('jbig2.mjs');
const version = run(jbig2, ['--version']);
check(version.includes('0.32'), `version 0.32 (got ${version})`);
jbig2.m.FS.writeFile('/page.pbm', pbm(400, 300));
run(jbig2, ['-s', '-p', '-b', '/out', '/page.pbm']);
const sym = jbig2.m.FS.readFile('/out.sym');
const page = jbig2.m.FS.readFile('/out.0000');
check(sym.length > 0 && page.length > 0, 'symbol dictionary and page segments written');
console.log(`jbig2enc smoke: ok (${String(sym.length)} + ${String(page.length)} bytes)`);
