import { readFileSync, existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { build, type Rolldown } from 'vite';

import { enginesVitePlugin, servedEngineFiles } from '../apps/web/scripts/lib/engines.ts';
import { headersFor, parseHeaders } from '../apps/web/scripts/lib/headers.ts';

/**
 * P1-08 acceptance: three concurrent jobs, cancel within 500 ms, no long tasks on the main thread.
 *
 * The job system is bundled with Vite exactly as the app wires it (apps/web/src/jobs/scheduler.ts,
 * workers from `?worker&url`, engines from `virtual:anypdf/engines`) and served from localhost with
 * the production headers of apps/web/public/_headers: CSP, Trusted Types, COOP/COEP. Every worker
 * is created through the Trusted Types policy. A test worker (e2e/jobs/test.worker.ts) has calls of
 * known length; the real PDFium build runs too, and qpdf when `pnpm wasm:build qpdf` has run.
 * All inputs are corpus files or synthetic bytes.
 */

const ROOT = new URL('../', import.meta.url);
const HEADERS = parseHeaders(readFileSync(new URL('apps/web/public/_headers', ROOT), 'utf8'));
const QPDF_DIST = new URL('wasm/dist/qpdf/', ROOT);
const QPDF_AVAILABLE =
  existsSync(new URL('qpdf.mjs', QPDF_DIST)) && existsSync(new URL('qpdf.wasm', QPDF_DIST));
const CANCEL_BUDGET_MS = 500;
const CORPUS_FILES = [
  'images-in-pdf/flate-photo-rgb.pdf',
  'text/report-en.pdf',
  'tables/merged-header.pdf',
] as const;

const HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>jobs</title>' +
  '<script type="module" src="/harness.js"></script></head><body></body></html>';

let server: Server;
let origin: string;

test.beforeAll(async () => {
  const output = (await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [enginesVitePlugin()],
    worker: { format: 'es' },
    build: {
      write: false,
      minify: false,
      target: 'es2023',
      lib: {
        entry: fileURLToPath(new URL('./jobs/harness.ts', import.meta.url)),
        formats: ['es'],
        fileName: 'harness',
      },
    },
  })) as Rolldown.RolldownOutput[] | Rolldown.RolldownOutput;
  const assets = new Map<string, { type: string; body: string | Uint8Array }>();
  for (const out of (Array.isArray(output) ? output : [output]).flatMap((o) => o.output)) {
    const body = out.type === 'chunk' ? out.code : out.source;
    assets.set(`/${out.fileName}`, { type: 'text/javascript', body });
  }
  if (!assets.has('/harness.js')) throw new Error('harness bundle missing');
  for (const file of servedEngineFiles()) {
    const type = file.url.endsWith('.wasm')
      ? 'application/wasm'
      : file.url.endsWith('.js')
        ? 'text/javascript'
        : 'text/plain';
    assets.set(file.url, { type, body: readFileSync(file.source) });
  }
  if (QPDF_AVAILABLE) {
    assets.set('/test-only/qpdf.mjs', {
      type: 'text/javascript',
      body: readFileSync(new URL('qpdf.mjs', QPDF_DIST)),
    });
    assets.set('/test-only/qpdf.wasm', {
      type: 'application/wasm',
      body: readFileSync(new URL('qpdf.wasm', QPDF_DIST)),
    });
  }
  for (const file of CORPUS_FILES) {
    assets.set(`/corpus/${file}`, {
      type: 'application/pdf',
      body: readFileSync(new URL(`bench/corpus/files/${file}`, ROOT)),
    });
  }
  assets.set('/', { type: 'text/html', body: HTML });

  server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0] ?? '/';
    const asset = assets.get(path);
    const headers = Object.fromEntries(headersFor(HEADERS, path === '/' ? '/en/' : path));
    if (asset === undefined) {
      res.writeHead(404, headers).end();
      return;
    }
    // headersFor() keys are lower-case: override with the same keys, or Node sends both values.
    res.writeHead(200, { ...headers, 'content-type': asset.type, 'cache-control': 'no-store' });
    res.end(asset.body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://localhost:${String((server.address() as AddressInfo).port)}`;
});

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function load(page: Page): Promise<void> {
  page.on('pageerror', (e) => {
    throw e;
  });
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => 'anypdfJobs' in window);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
}

/** Long tasks (> 50 ms) on the main thread since `since` (performance.now() time). */
function longTasksSince(page: Page, since: number) {
  return page.evaluate((t) => window.anypdfJobs.longTasks.filter((l) => l.start >= t), since);
}

// The harness is served from its own local server (beforeAll above), so the origin guard (P1-05) must
// allow that origin instead of the site's. beforeAll runs before the per-test guard is set up.
test.use({
  allowedOrigins: async ({}, use) => {
    await use([origin]);
  },
});

test.describe('job system', () => {
  // One page at a time: these tests time the main thread, and three PDFium workers per page already
  // fill a 4-core machine. Parallel pages starve each other's main thread and show long tasks that
  // aren't the job system's.
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    await load(page);
  });

  test.afterEach(async ({ page }) => {
    expect(await page.evaluate(() => window.anypdfJobs.violations)).toEqual([]);
  });

  test('runs three jobs at once, each on its own worker', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const { JobScheduler, createModuleWorker, testWorkerUrl } = window.anypdfJobs;
      const jobs = new JobScheduler<{ test: Record<string, never> }>({
        test: { size: 3, createWorker: () => createModuleWorker(testWorkerUrl, 'test') },
      });
      const run = (op: string, args: unknown[]) =>
        jobs.run('test', op as never, args) as Promise<number>;
      await jobs.warm('test');
      const t0 = performance.now();
      const running = [run('spin', [400]), run('spin', [400]), run('spin', [400])];
      await new Promise((resolve) => setTimeout(resolve, 100));
      const during = jobs.stats('test');
      const ids = await Promise.all(running);
      const elapsed = performance.now() - t0;
      jobs.dispose();
      return { during, distinct: new Set(ids).size, elapsed, t0 };
    });
    expect(r.during).toMatchObject({ workers: 3, busy: 3, queued: 0 });
    expect(r.distinct).toBe(3);
    // In parallel: one job's time, not three (3 × 400 = 1,200 ms in series).
    expect(r.elapsed).toBeLessThan(900);
    expect(await longTasksSince(page, r.t0)).toEqual([]);
  });

  test('cancels a cooperative job within 500 ms and keeps its worker', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const { JobScheduler, createModuleWorker, testWorkerUrl } = window.anypdfJobs;
      const jobs = new JobScheduler<{ test: Record<string, never> }>({
        test: {
          size: 1,
          graceMs: 400,
          createWorker: () => createModuleWorker(testWorkerUrl, 'test'),
        },
      });
      const controller = new AbortController();
      const pages: number[] = [];
      const job = jobs.run('test', 'slices' as never, [10_000] as never, {
        signal: controller.signal,
        onProgress: (p) => pages.push(p.page ?? 0),
      }) as Promise<number>;
      await new Promise((resolve) => setTimeout(resolve, 300));
      const t0 = performance.now();
      controller.abort();
      const code = await job.then(
        () => 'resolved',
        (e: unknown) => (e as { code: string }).code,
      );
      const rejectedMs = performance.now() - t0;
      // The next job starts once the worker has stopped by itself.
      const next = (await jobs.run('test', 'whoami' as never, [] as never)) as number;
      const freedMs = performance.now() - t0;
      const stats = jobs.stats('test');
      jobs.dispose();
      return { code, rejectedMs, freedMs, stats, progressed: pages.length > 0, next, t0 };
    });
    expect(r.code).toBe('aborted');
    expect(r.progressed).toBe(true);
    expect(r.rejectedMs).toBeLessThan(CANCEL_BUDGET_MS);
    expect(r.freedMs).toBeLessThan(CANCEL_BUDGET_MS);
    expect(r.stats).toMatchObject({ spawned: 1, terminated: 0 });
    expect(await longTasksSince(page, r.t0)).toEqual([]);
  });

  test('cancels a job stuck in synchronous code within 500 ms: terminate and respawn', async ({
    page,
  }) => {
    const r = await page.evaluate(async () => {
      const { JobScheduler, createModuleWorker, testWorkerUrl } = window.anypdfJobs;
      const jobs = new JobScheduler<{ test: Record<string, never> }>({
        test: {
          size: 1,
          graceMs: 100,
          createWorker: () => createModuleWorker(testWorkerUrl, 'test'),
        },
      });
      const first = (await jobs.run('test', 'whoami' as never, [] as never)) as number;
      const controller = new AbortController();
      const job = jobs.run('test', 'spin' as never, [30_000] as never, {
        signal: controller.signal,
      });
      await new Promise((resolve) => setTimeout(resolve, 200));
      const t0 = performance.now();
      controller.abort();
      const code = await job.then(
        () => 'resolved',
        (e: unknown) => (e as { code: string }).code,
      );
      const rejectedMs = performance.now() - t0;
      const next = (await jobs.run('test', 'whoami' as never, [] as never)) as number;
      const freedMs = performance.now() - t0;
      const stats = jobs.stats('test');
      jobs.dispose();
      return { code, rejectedMs, freedMs, stats, replaced: next !== first, t0 };
    });
    expect(r.code).toBe('aborted');
    expect(r.rejectedMs).toBeLessThan(CANCEL_BUDGET_MS);
    // graceMs, then terminate, then a fresh worker answers.
    expect(r.freedMs).toBeLessThan(CANCEL_BUDGET_MS);
    expect(r.replaced).toBe(true);
    expect(r.stats).toMatchObject({ workers: 1, spawned: 2, terminated: 1 });
    expect(await longTasksSince(page, r.t0)).toEqual([]);
  });

  test('replaces a worker that crashes and reports engine-crashed', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const { JobScheduler, createModuleWorker, testWorkerUrl, classifyError } = window.anypdfJobs;
      const jobs = new JobScheduler<{ test: Record<string, never> }>({
        test: { size: 1, createWorker: () => createModuleWorker(testWorkerUrl, 'test') },
      });
      const failure = await jobs.run('test', 'crash' as never, [] as never).then(
        () => undefined,
        (e: unknown) => classifyError(e),
      );
      const after = await jobs.run('test', 'whoami' as never, [] as never);
      const stats = jobs.stats('test');
      jobs.dispose();
      return { code: failure?.code, kind: failure?.kind, after, stats };
    });
    expect(r).toMatchObject({ code: 'engine-crashed', kind: 'crash' });
    expect(typeof r.after).toBe('number');
    expect(r.stats.terminated).toBe(1);
  });

  test('refuses a worker script from another origin (Trusted Types policy)', async ({ page }) => {
    const message = await page.evaluate(() => {
      try {
        window.anypdfJobs.createModuleWorker('https://example.com/w.js');
        return 'created';
      } catch (e) {
        return (e as Error).name;
      }
    });
    expect(message).toBe('TypeError');
  });

  test('PDFium: three files render at once on three workers, then a cancel', async ({ page }) => {
    const r = await page.evaluate(
      async ({ files, budget }) => {
        const { createAppScheduler } = window.anypdfJobs;
        const jobs = createAppScheduler({ pdfiumWorkers: 3 });
        const docs = await Promise.all(
          files.map(async (file, i) => ({
            key: `doc-${String(i)}`,
            // eslint-disable-next-line no-restricted-globals -- same-origin test server
            source: await (await fetch(`/corpus/${file}`)).blob(),
          })),
        );
        const [first, second] = docs;
        if (first === undefined || second === undefined) throw new Error('corpus files missing');
        const warmStart = performance.now();
        await jobs.warm('pdfium');
        const warmMs = performance.now() - warmStart;

        const t0 = performance.now();
        const renders = docs.map((doc) =>
          jobs.run('pdfium', 'render', [doc, 0, { scale: 3 }], { affinity: doc.key }),
        );
        await new Promise((resolve) => setTimeout(resolve, 5));
        const during = jobs.stats('pdfium');
        const images = await Promise.all(renders);
        const parallelMs = performance.now() - t0;

        // Cancel a large render: one synchronous PDFium call, so it stops by terminate + respawn.
        const controller = new AbortController();
        const big = jobs.run('pdfium', 'render', [first, 0, { scale: 6 }], {
          signal: controller.signal,
          affinity: first.key,
        });
        await new Promise((resolve) => setTimeout(resolve, 30));
        const c0 = performance.now();
        controller.abort();
        const code = await big.then(
          () => 'resolved',
          (e: unknown) => (e as { code: string }).code,
        );
        const cancelMs = performance.now() - c0;
        // The pool still works afterwards (another worker, or the respawned one).
        const after = await jobs.run('pdfium', 'open', [second]);
        const stats = jobs.stats('pdfium');
        jobs.dispose();
        const t2 = performance.now();
        // Pixels are checked after the timed part, in a task of their own: scanning 50 MB here is
        // the test's own long task, not the job system's.
        await new Promise((resolve) => setTimeout(resolve, 0));
        return {
          t2,
          warmMs,
          during,
          parallelMs,
          sizes: images.map((i) => [i.width, i.height, i.data.byteLength === i.stride * i.height]),
          ink: images.map((i) => i.data.some((v, k) => k % 4 !== 3 && v < 128)),
          code,
          cancelMs,
          cancelBudget: budget,
          afterPages: after.pageCount,
          stats,
          t0,
        };
      },
      { files: [...CORPUS_FILES], budget: CANCEL_BUDGET_MS },
    );
    console.log(
      `PDFium: 3 workers ready in ${r.warmMs.toFixed(0)} ms; 3 renders at 216 DPI in ${r.parallelMs.toFixed(0)} ms; ` +
        `cancel rejected in ${r.cancelMs.toFixed(1)} ms; workers spawned ${String(r.stats.spawned)}, terminated ${String(r.stats.terminated)}`,
    );
    expect(r.during.busy).toBe(3);
    for (const [, , exact] of r.sizes) expect(exact).toBe(true);
    expect(r.ink).toEqual([true, true, true]);
    expect(r.code).toBe('aborted');
    expect(r.cancelMs).toBeLessThan(CANCEL_BUDGET_MS);
    expect(r.afterPages).toBeGreaterThan(0);
    const longTasks = await longTasksSince(page, r.t0);
    expect(longTasks.filter((l) => l.start < r.t2)).toEqual([]);
  });

  test('qpdf: cancelling a long encrypt terminates the worker within 500 ms', async ({ page }) => {
    test.skip(!QPDF_AVAILABLE, 'qpdf WASM not built: run `pnpm wasm:build qpdf` (needs Docker)');
    const r = await page.evaluate(async (budget) => {
      const { createAppScheduler } = window.anypdfJobs;
      const wasm = await WebAssembly.compileStreaming(
        // eslint-disable-next-line no-restricted-globals -- same-origin test server (the pack manager's job in the app)
        fetch('/test-only/qpdf.wasm'),
      );
      const jobs = createAppScheduler({ qpdf: () => ({ glueUrl: '/test-only/qpdf.mjs', wasm }) });

      // A synthetic one-page PDF with a 48 MB content stream of spaces: slow to encrypt, no content.
      const filler = new Uint8Array(48 * 1024 * 1024).fill(0x20);
      const enc = new TextEncoder();
      const parts: (Uint8Array | string)[] = [];
      const offsets: number[] = [];
      let at = 0;
      const add = (p: Uint8Array | string) => {
        parts.push(p);
        at += typeof p === 'string' ? enc.encode(p).length : p.length;
      };
      add('%PDF-1.7\n');
      offsets.push(at);
      add('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
      offsets.push(at);
      add('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
      offsets.push(at);
      add(
        '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>\nendobj\n',
      );
      offsets.push(at);
      add(`4 0 obj\n<< /Length ${String(filler.length)} >>\nstream\n`);
      add(filler);
      add('\nendstream\nendobj\n');
      const xref = at;
      add(
        `xref\n0 5\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}` +
          `trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`,
      );
      const big = new Blob(parts as BlobPart[], { type: 'application/pdf' });

      await jobs.warm('qpdf');
      const controller = new AbortController();
      const options = { algorithm: 'aes-256', userPassword: 'u', ownerPassword: 'o' } as const;
      const job = jobs.run('qpdf', 'encrypt', [big, options], { signal: controller.signal });
      await new Promise((resolve) => setTimeout(resolve, 300));
      const busy = jobs.stats('qpdf').busy;
      const t0 = performance.now();
      controller.abort();
      const code = await job.then(
        () => 'resolved',
        (e: unknown) => (e as { code: string }).code,
      );
      const rejectedMs = performance.now() - t0;
      const statsAfterCancel = jobs.stats('qpdf');

      // A fresh worker takes the next job; the compiled module is reused, so it starts quickly.
      const small = new Blob([parts[0] as string]);
      const next = await jobs.run('qpdf', 'check', [small]).then(
        () => 'ok',
        (e: unknown) => (e as { code: string }).code,
      );
      const freedMs = performance.now() - t0;
      jobs.dispose();
      return { busy, code, rejectedMs, freedMs, statsAfterCancel, next, budget, t0 };
    }, CANCEL_BUDGET_MS);
    console.log(
      `qpdf: cancel rejected in ${r.rejectedMs.toFixed(1)} ms; next job answered by a fresh worker ${r.freedMs.toFixed(0)} ms after the cancel`,
    );
    expect(r.busy).toBe(1);
    expect(r.code).toBe('aborted');
    expect(r.rejectedMs).toBeLessThan(CANCEL_BUDGET_MS);
    expect(r.statsAfterCancel).toMatchObject({ terminated: 1, spawned: 2 });
    // The truncated input is not a PDF; any classified answer proves the new worker runs.
    expect(['ok', 'not-a-pdf', 'damaged-file']).toContain(r.next);
    expect(r.freedMs).toBeLessThan(CANCEL_BUDGET_MS);
    expect(await longTasksSince(page, r.t0)).toEqual([]);
  });
});
