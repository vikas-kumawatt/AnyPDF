// @ts-check
// Smoke test for Tesseract: the module starts and reports its version. Recognition needs a
// traineddata pack (tessdata_fast/best, a separate lazy pack), so OCR itself is not exercised here.
import { check, load, run } from './lib.mjs';

const tesseract = await load('tesseract.mjs');
const version = run(tesseract, ['--version']);
check(version.includes('tesseract 5.5.5'), `version 5.5.5 (got ${version.split('\n')[0] ?? ''})`);
console.log('tesseract smoke: ok (version only; OCR needs a tessdata pack)');
