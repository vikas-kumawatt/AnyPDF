// P8-01 spike (d): raw, gzip -9 and brotli q11 sizes of every file in the LibreOffice WASM output,
// and the number of chunks each needs under Cloudflare Pages' 25 MiB per-file limit (chunkSize
// 24 MiB, as in wasm/README.md). Writes results/sizes.json.
//
//   node spikes/p8-01/src/sizes.mjs <dir with soffice.*>
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const dir = process.argv[2];
if (!dir) throw new Error('usage: sizes.mjs <dir>');
const SPIKE = fileURLToPath(new URL('..', import.meta.url));
const MiB = 1024 * 1024;
const CHUNK = 24 * MiB;

function* walk(d) {
  for (const n of readdirSync(d).sort()) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

const files = [];
for (const p of walk(dir)) {
  if (p.includes('/licenses/') || p.endsWith('build-info.json')) continue;
  const buf = readFileSync(p);
  const gz = gzipSync(buf, { level: 9 }).length;
  const br = brotliCompressSync(buf, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_LGWIN]: 24,
      [constants.BROTLI_PARAM_SIZE_HINT]: buf.length,
    },
  }).length;
  files.push({
    file: relative(dir, p),
    bytes: buf.length,
    gzip9: gz,
    brotli11: br,
    sha256: createHash('sha256').update(buf).digest('hex'),
    chunksRaw: Math.max(1, Math.ceil(buf.length / CHUNK)),
  });
  console.log(
    relative(dir, p),
    (buf.length / MiB).toFixed(2),
    'MiB raw',
    (br / MiB).toFixed(2),
    'MiB br',
  );
}
const sum = (k) => files.reduce((a, f) => a + f[k], 0);
const out = {
  measured: new Date().toISOString(),
  label: 'Measured',
  chunkSize: CHUNK,
  files,
  total: {
    bytes: sum('bytes'),
    gzip9: sum('gzip9'),
    brotli11: sum('brotli11'),
    chunksRaw: sum('chunksRaw'),
  },
};
writeFileSync(join(SPIKE, 'results', 'sizes.json'), JSON.stringify(out, null, 1) + '\n');
