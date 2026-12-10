// P0-03 row 9: transfer sizes of every engine artifact (raw, gzip -9, brotli q11) and sha256.
// Writes results/sizes.json.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { REPO } from './node-engines.mjs';

const S = join(REPO, 'spikes/p0-03');
const NM = join(S, 'node_modules');
const D = join(REPO, 'wasm/dist');
const EH = process.env.QPDF_EH_DIST; // optional: the -fwasm-exceptions test build of qpdf

const groups = {
  'PDFium (@embedpdf/engine-runtime-wasm32 3.6.0)': [
    `${D}/pdfium/embedpdf.wasm`,
    `${D}/pdfium/embedpdf.browser.js`,
  ],
  'pdf.js core (pdf.min.mjs + pdf.worker.min.mjs)': [
    `${NM}/pdfjs-dist/build/pdf.min.mjs`,
    `${NM}/pdfjs-dist/build/pdf.worker.min.mjs`,
  ],
  'pdf.js renderer worker (optional)': [`${NM}/pdfjs-dist/build/pdf.renderer.min.mjs`],
  'pdf.js image decoders (openjpeg, jbig2, qcms WASM)': [
    'openjpeg.wasm',
    'jbig2.wasm',
    'qcms_bg.wasm',
  ].map((f) => `${NM}/pdfjs-dist/wasm/${f}`),
  'pdf.js cmaps (all, loaded per font)': readdirSync(`${NM}/pdfjs-dist/cmaps`)
    .filter((f) => f.endsWith('.bcmap'))
    .map((f) => `${NM}/pdfjs-dist/cmaps/${f}`),
  'pdf.js standard fonts (Foxit only, F2)': readdirSync(`${NM}/pdfjs-dist/standard_fonts`)
    .filter((f) => f.startsWith('Foxit'))
    .map((f) => `${NM}/pdfjs-dist/standard_fonts/${f}`),
  'pdf-lib (@cantoo/pdf-lib 2.11.1, esm.min)': [`${NM}/@cantoo/pdf-lib/dist/pdf-lib.esm.min.js`],
  'qpdf 12.4.3 (P0-12 build)': [`${D}/qpdf/qpdf.wasm`, `${D}/qpdf/qpdf.mjs`],
  ...(EH
    ? { 'qpdf 12.4.3 + -fwasm-exceptions (test build)': [`${EH}/qpdf.wasm`, `${EH}/qpdf.mjs`] }
    : {}),
  'OpenJPEG 2.5.4 (opj_compress + opj_decompress)': [
    'opj_compress.wasm',
    'opj_compress.mjs',
    'opj_decompress.wasm',
    'opj_decompress.mjs',
  ].map((f) => `${D}/openjpeg/${f}`),
  'MozJPEG 4.1.5 (cjpeg + jpegtran)': [
    'cjpeg.wasm',
    'cjpeg.mjs',
    'jpegtran.wasm',
    'jpegtran.mjs',
  ].map((f) => `${D}/mozjpeg/${f}`),
  'jbig2enc 0.32': [`${D}/jbig2enc/jbig2.wasm`, `${D}/jbig2enc/jbig2.mjs`],
  'Tesseract 5.5.5 (P0-12 CLI build)': [
    `${D}/tesseract/tesseract.wasm`,
    `${D}/tesseract/tesseract.mjs`,
  ],
  'tesseract.js 7.0.0 (tesseract.esm.min + worker.min)': [
    `${NM}/tesseract.js/dist/tesseract.esm.min.js`,
    `${NM}/tesseract.js/dist/worker.min.js`,
  ],
  'tesseract.js-core 6.1.2 (simd-lstm variant)': [
    `${NM}/tesseract.js-core/tesseract-core-simd-lstm.wasm`,
    `${NM}/tesseract.js-core/tesseract-core-simd-lstm.wasm.js`,
  ],
  'tessdata_fast eng': [join(S, '.cache/tessdata_fast/eng.traineddata')],
  'Noto Sans JP (variable, PDFium fallback)': [
    join(REPO, 'bench/.cache/fonts/notosansjp__NotoSansJP[wght].ttf'),
  ],
  'Noto Sans SC (variable, PDFium fallback)': [
    join(REPO, 'bench/.cache/fonts/notosanssc__NotoSansSC[wght].ttf'),
  ],
};

const out = {};
for (const [name, files] of Object.entries(groups)) {
  const g = { files: [], raw: 0, gzip: 0, brotli: 0 };
  for (const f of files) {
    if (!existsSync(f)) {
      g.files.push({ file: f, missing: true });
      continue;
    }
    const b = readFileSync(f);
    const gz = gzipSync(b, { level: 9 }).length;
    const br = brotliCompressSync(b, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 11,
        [constants.BROTLI_PARAM_SIZE_HINT]: b.length,
      },
    }).length;
    g.raw += b.length;
    g.gzip += gz;
    g.brotli += br;
    if (files.length <= 4)
      g.files.push({
        file: f.replace(REPO, '').replace(/^\//, ''),
        raw: b.length,
        sha256: createHash('sha256').update(b).digest('hex'),
      });
  }
  if (files.length > 4) g.files = `${files.length} files`;
  out[name] = g;
  console.log(
    name.padEnd(55),
    (g.raw / 1e6).toFixed(2),
    (g.gzip / 1e6).toFixed(2),
    (g.brotli / 1e6).toFixed(2),
    'MB',
  );
}
writeFileSync(join(S, 'results/sizes.json'), JSON.stringify(out, null, 1) + '\n');
