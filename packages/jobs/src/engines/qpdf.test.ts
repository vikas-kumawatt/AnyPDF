import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createQpdfEngine, type QpdfModuleFactory } from '@anypdf/engine-qpdf';
import { afterAll, describe, expect, it } from 'vitest';
import { JobScheduler } from '../scheduler';
import { createFakeWorker } from '../testing/fake-worker';
import { createQpdfHandlers, type QpdfHandlers } from './qpdf';

// Same location and switch as packages/engine-qpdf/test/runtime.ts (needs `pnpm wasm:build qpdf`).
const DIST = new URL('../../../../wasm/dist/qpdf/', import.meta.url);
const CORPUS = new URL('../../../../bench/corpus/files/', import.meta.url);
const available = existsSync(new URL('qpdf.mjs', DIST)) && existsSync(new URL('qpdf.wasm', DIST));
if (!available && process.env['ANYPDF_REQUIRE_WASM'] === '1') {
  throw new Error('qpdf WASM missing: run `pnpm wasm:build qpdf`');
}

describe.skipIf(!available)('qpdf jobs (Node build, MessagePort workers)', () => {
  // Loaded on first use, not while the suite is collected: Vitest runs a skipped describe's body too,
  // and an eager import rejects (unhandled) when the binary isn't built.
  let loading: Promise<{ factory: QpdfModuleFactory; wasm: WebAssembly.Module }> | undefined;
  const runtime = () =>
    (loading ??= (async () => {
      const glue = (await import(pathToFileURL(new URL('qpdf.mjs', DIST).pathname).href)) as {
        default: QpdfModuleFactory;
      };
      const wasm = await WebAssembly.compile(await readFile(new URL('qpdf.wasm', DIST)));
      return { factory: glue.default, wasm };
    })());
  const jobs = new JobScheduler<{ qpdf: QpdfHandlers }>({
    qpdf: {
      size: 1,
      graceMs: 0,
      createWorker: () =>
        createFakeWorker(async () =>
          createQpdfHandlers((await createQpdfEngine({ load: runtime })).roles.structure),
        ),
    },
  });
  afterAll(() => {
    jobs.dispose();
  });

  it('encrypts and decrypts through the scheduler', async () => {
    const source = new Blob([await readFile(new URL('text/report-en-1p.pdf', CORPUS))]);
    const encrypted = await jobs.run('qpdf', 'encrypt', [
      source,
      { algorithm: 'aes-256', userPassword: 'u', ownerPassword: 'o' },
    ]);
    expect(new TextDecoder().decode(encrypted.subarray(0, 5))).toBe('%PDF-');
    const report = await jobs.run('qpdf', 'check', [encrypted, { password: 'u' }]);
    expect(report.ok).toBe(true);
    await expect(jobs.run('qpdf', 'decrypt', [encrypted, 'nope'])).rejects.toMatchObject({
      code: 'wrong-password',
    });
    const plain = await jobs.run('qpdf', 'decrypt', [encrypted, 'o']);
    expect(plain.byteLength).toBeGreaterThan(0);
  });
});
