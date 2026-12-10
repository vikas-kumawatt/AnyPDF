// @ts-check
// Smoke test for the qpdf module: version, --check, linearise + AES-256 encrypt, decrypt round trip,
// then C++ exception handling (repair, invalid input, --pages merge) in qpdf-exceptions.mjs.
import { check, load, run, tinyPdf } from './lib.mjs';

const qpdf = await load('qpdf.mjs');
check(run(qpdf, ['--version']).includes('version 12.4.3'), 'version is 12.4.3');

qpdf.m.FS.writeFile('/in.pdf', tinyPdf('AnyPDF smoke test'));
check(
  run(qpdf, ['--check', '/in.pdf']).includes('No syntax or stream encoding errors'),
  '--check passes',
);

run(qpdf, ['--linearize', '--encrypt', 'u', 'o', '256', '--', '/in.pdf', '/enc.pdf']);
check(
  run(qpdf, ['--show-encryption', '--password=u', '/enc.pdf']).includes('AESv3'),
  'AES-256 (AESv3) encryption',
);
check(
  run(qpdf, ['--check-linearization', '--password=u', '/enc.pdf']).includes(
    'no linearization errors',
  ),
  'linearized',
);

run(qpdf, ['--decrypt', '--password=o', '/enc.pdf', '/dec.pdf']);
check(
  run(qpdf, ['--show-encryption', '/dec.pdf']).includes('File is not encrypted'),
  'decrypt round trip',
);
console.log('qpdf smoke: ok');
await import('./qpdf-exceptions.mjs');
