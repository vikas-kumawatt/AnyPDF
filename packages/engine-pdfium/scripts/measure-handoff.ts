/**
 * Measures the PDFium pixel hand-off in Chromium (still-open.md "PDFium: reduce the 300 DPI pixel
 * hand-off cost", P0-03 §2 row 2). Not product code and not part of `pnpm check`.
 *
 *   pnpm wasm:build pdfium
 *   pnpm --filter @anypdf/engine-pdfium measure:handoff [rounds]
 *
 * Bundles scripts/handoff-worker.ts (the adapter plus a raw module) and handoff-page.ts with Vite,
 * serves them and the PDFium build from localhost under the production CSP and Trusted Types, and
 * renders page 1 of every committed text, table, multilingual, image and form file at 150 and 300 DPI
 * in four ways:
 *   raster   draw only; nothing leaves the heap (the floor)
 *   rows     the spike's hand-off: a zeroed array, filled one row at a time, then transferred
 *   slice    the same drawing, then one copy of the whole bitmap, transferred
 *   adapter  renderPage() of this package (BGRA bitmap, form layer drawn, one copy), transferred
 * Times are request → pixels received on the main thread (and wrapped in an ImageData).
 */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build, type Rolldown } from 'vite';

const ROOT = new URL('../../../', import.meta.url);
const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; require-trusted-types-for 'script'; trusted-types anypdf-measure";
const CATEGORIES = ['text/', 'tables/', 'multilingual/', 'images-in-pdf/', 'forms/'];
const rounds = Number(process.argv[2] ?? '3');

async function bundle(entry: string): Promise<string> {
  const output = (await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      target: 'es2023',
      lib: {
        entry: fileURLToPath(new URL(entry, import.meta.url)),
        formats: ['es'],
        fileName: 'x',
      },
    },
  })) as Rolldown.RolldownOutput[] | Rolldown.RolldownOutput;
  const chunk = (Array.isArray(output) ? output : [output])
    .flatMap((o) => o.output)
    .find((o): o is Rolldown.OutputChunk => o.type === 'chunk');
  if (!chunk) throw new Error(`no bundle for ${entry}`);
  return chunk.code;
}

const manifest = JSON.parse(
  await readFile(new URL('bench/corpus/manifest.json', ROOT), 'utf8'),
) as {
  entries: { file: string; format: string; storage: string; expect?: { encrypted?: boolean } }[];
};
const files = manifest.entries
  .filter(
    (e) =>
      e.format === 'pdf' &&
      e.storage === 'committed' &&
      e.expect?.encrypted !== true &&
      // 200 × 200 inches: the raw module has no pixel cap (the adapter refuses it, limit-exceeded).
      !e.file.includes('huge-page') &&
      CATEGORIES.some((c) => e.file.startsWith(c)),
  )
  .map((e) => e.file);

const assets: Record<string, { type: string; body: string | Buffer }> = {
  '/': {
    type: 'text/html',
    body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>handoff</title><script type="module" src="/page.js"></script></head><body></body></html>',
  },
  '/page.js': { type: 'text/javascript', body: await bundle('./handoff-page.ts') },
  '/worker.js': { type: 'text/javascript', body: await bundle('./handoff-worker.ts') },
  '/pdfium/embedpdf.browser.js': {
    type: 'text/javascript',
    body: await readFile(new URL('wasm/dist/pdfium/embedpdf.browser.js', ROOT)),
  },
  '/pdfium/embedpdf.wasm': {
    type: 'application/wasm',
    body: await readFile(new URL('wasm/dist/pdfium/embedpdf.wasm', ROOT)),
  },
};
for (const file of files) {
  assets[`/corpus/${file}`] = {
    type: 'application/pdf',
    body: await readFile(new URL(`bench/corpus/files/${file}`, ROOT)),
  };
}

const server = createServer((req, res) => {
  const asset = assets[req.url ?? ''];
  if (asset === undefined) {
    res.writeHead(404).end();
    return;
  }
  res
    .writeHead(200, {
      'Content-Type': asset.type,
      'Content-Security-Policy': CSP,
      'Cache-Control': 'no-store',
    })
    .end(asset.body);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://localhost:${String((server.address() as AddressInfo).port)}`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => {
    console.error('page error:', e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console.error(`console: ${m.text()}`);
  });
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => 'measure' in window);
  const { results, violations } = await page.evaluate(
    async ({ files, rounds }) => {
      const buffers = await Promise.all(
        // eslint-disable-next-line no-restricted-globals -- same-origin test server, measurement only
        files.map(async (f) => (await fetch(`/corpus/${f}`)).arrayBuffer()),
      );
      const run = (window as unknown as { measure: (...a: unknown[]) => Promise<unknown> }).measure;
      return (await run(buffers, [150, 300], ['raster', 'rows', 'slice', 'adapter'], rounds)) as {
        results: Record<string, { e2e: number[]; worker: number[]; megapixels: number }>;
        violations: string[];
      };
    },
    { files, rounds },
  );

  const pct = (values: number[], p: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] ?? 0;
  };
  console.log(
    `Chromium ${browser.version()}, ${String(files.length)} files (page 1), ${String(rounds)} rounds; ` +
      'ms per page, median / p95',
  );
  console.log('mode@dpi        end to end         in worker       MP/page');
  for (const [key, r] of Object.entries(results)) {
    const fmt = (v: number[]): string =>
      `${pct(v, 0.5).toFixed(1).padStart(6)} / ${pct(v, 0.95).toFixed(1).padStart(6)}`;
    console.log(
      `${key.padEnd(14)} ${fmt(r.e2e)}   ${fmt(r.worker)}   ${(r.megapixels / r.e2e.length).toFixed(2)}`,
    );
  }
  console.log(`CSP / Trusted Types violations: ${String(violations.length)}`, violations);
} finally {
  await browser.close();
  server.close();
}
