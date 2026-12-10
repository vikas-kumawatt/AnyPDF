// P0-03: load the P0-12 WASM builds in Node for the structure, forms and codec spikes.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Pdfium } from './pdfium.mjs';

export const REPO = fileURLToPath(new URL('../../..', import.meta.url));
export const DIST = join(REPO, 'wasm/dist');
export const corpus = (file) =>
  new Uint8Array(readFileSync(join(REPO, 'bench/corpus/files', file)));

export async function loadPdfium() {
  const create = (await import(pathToFileURL(join(DIST, 'pdfium/embedpdf.node.js')).href)).default;
  return new Pdfium(await create());
}

/** An Emscripten command-line module: run(args) returns { rc, out, ms }. */
export async function loadCli(engine, file, dir = join(DIST, engine)) {
  const out = [];
  const t0 = performance.now();
  const mod = await (
    await import(pathToFileURL(join(dir, file)).href)
  ).default({
    print: (s) => out.push(s),
    printErr: (s) => out.push(s),
  });
  const instantiateMs = performance.now() - t0;
  return {
    m: mod,
    FS: mod.FS,
    instantiateMs,
    run(args) {
      out.length = 0;
      const t = performance.now();
      let rc;
      try {
        rc = mod.callMain([...args]); // callMain unshifts the program name into its argument
      } catch (e) {
        rc = typeof e?.status === 'number' ? e.status : -1;
        if (rc === -1) out.push(String(e));
      }
      return { rc, out: out.join('\n'), ms: performance.now() - t };
    },
  };
}

export const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor((s.length - 1) / 2)];
};
