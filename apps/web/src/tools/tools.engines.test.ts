/**
 * The password flow (P1-21) on the real engines, as the tools worker runs them: pdf-lib opens an
 * encrypted corpus file only with its password (after a wrong one), and qpdf (P1-12) puts the
 * password back on the result. Needs the qpdf WASM build (`pnpm wasm:build qpdf`); skips without
 * it unless `ANYPDF_REQUIRE_WASM=1` (CI's "Engine adapters on WASM" job). Synthetic corpus files
 * only; their passwords are the corpus's invented test values (bench/src/corpus/sets/encrypted.ts).
 */
import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EngineRegistry, type EngineAdapter, type StructureOps } from '@anypdf/engine-api';
import { createPdfLibEngine } from '@anypdf/engine-pdflib';
import { createQpdfEngine, type QpdfModuleFactory } from '@anypdf/engine-qpdf';
import type { JobContext, JobOptions } from '@anypdf/jobs';
import {
  runTool,
  type PasswordAnswer,
  type PasswordProvider,
  type ToolJobs,
} from '@anypdf/tool-kit';
import { createToolHandlers } from '@anypdf/tool-kit/worker';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { catalogue } from './manifests.ts';
import { TOOL_MODULES } from './modules.ts';

const QPDF_DIST = new URL('../../../../wasm/dist/qpdf/', import.meta.url);
const available =
  existsSync(new URL('qpdf.mjs', QPDF_DIST)) && existsSync(new URL('qpdf.wasm', QPDF_DIST));
if (!available && process.env['ANYPDF_REQUIRE_WASM'] === '1')
  throw new Error('The qpdf WASM build is required (ANYPDF_REQUIRE_WASM=1).');

const USER_PASSWORD = 'bench-user';

const corpus = (path: string) =>
  new File(
    [readFileSync(new URL(`../../../../bench/corpus/files/${path}`, import.meta.url))],
    path.split('/').pop() ?? path,
    { type: 'application/pdf' },
  );

async function loadQpdf() {
  const glue = (await import(
    pathToFileURL(fileURLToPath(new URL('qpdf.mjs', QPDF_DIST))).href
  )) as {
    default: QpdfModuleFactory;
  };
  const wasm = await WebAssembly.compile(await readFile(new URL('qpdf.wasm', QPDF_DIST)));
  return { factory: glue.default, wasm };
}

function scripted(answers: readonly PasswordAnswer[]): PasswordProvider {
  let next = 0;
  return () => Promise.resolve(answers[next++]);
}

/** Opens bytes with pdf-lib, with or without a password: the page count, or the error code. */
async function opens(blob: Blob, password?: string): Promise<number | string> {
  const loader = createPdfLibEngine().roles.loader;
  if (loader === undefined) throw new Error('no loader');
  try {
    const handle = await loader.open(
      new Uint8Array(await blob.arrayBuffer()),
      password === undefined ? {} : { password },
    );
    await loader.close(handle);
    return handle.pageCount;
  } catch (error) {
    return (error as { code: string }).code;
  }
}

describe.runIf(available)('tools with encrypted inputs on pdf-lib and qpdf', () => {
  let qpdf: EngineAdapter;
  let structure: StructureOps;
  let tools: ToolJobs;

  beforeAll(async () => {
    qpdf = await createQpdfEngine({ load: loadQpdf });
    const s = qpdf.roles.structure;
    if (s === undefined) throw new Error('qpdf lacks the structure role');
    structure = s;
    const engines = new EngineRegistry();
    engines.register({
      id: 'pdflib',
      roles: ['loader', 'assembler'],
      load: () => Promise.resolve(createPdfLibEngine()),
    });
    const handlers = createToolHandlers(TOOL_MODULES, engines);
    const ctx = (o: JobOptions): JobContext => ({
      signal: o.signal ?? new AbortController().signal,
      progress: () => undefined,
      transfer: (v) => v,
    });
    tools = {
      runTool: (id, inputs, options, o) => handlers.run(ctx(o), id, inputs, options),
      zip: (entries, o) => handlers.zip(ctx(o), entries),
      encrypt: async (source, options) =>
        structure.encrypt(new Uint8Array(await source.arrayBuffer()), options),
    };
  });

  afterAll(async () => {
    await qpdf.dispose();
  });

  it('Rotate: a wrong password, then the right one, and the result keeps it', async () => {
    const rotate = catalogue.get('ORG-06');
    if (rotate === undefined) throw new Error('ORG-06');
    const result = await runTool(
      tools,
      rotate,
      [corpus('encrypted/aes-256-user-password.pdf')],
      { angle: '90' },
      {
        passwords: scripted([
          { password: 'not-the-password' },
          { password: USER_PASSWORD, keepOnResult: true },
        ]),
      },
    );
    const out = result.outputs[0]?.blob ?? new Blob();
    expect(await opens(out)).toBe('password-required');
    expect(await opens(out, 'not-the-password')).toBe('wrong-password');
    expect(typeof (await opens(out, USER_PASSWORD))).toBe('number');
    expect(result.warnings).toEqual([{ code: 'encryption-kept', input: 0 }]);
  });

  it('Merge: two encrypted files (RC4 and AES), the result opens with the first one’s password', async () => {
    const merge = catalogue.get('ORG-01');
    if (merge === undefined) throw new Error('ORG-01');
    const files = [
      corpus('encrypted/rc4-128-user-password.pdf'),
      corpus('structure/links.pdf'),
      corpus('encrypted/aes-128-user-password.pdf'),
    ];
    const result = await runTool(
      tools,
      merge,
      files,
      {},
      {
        passwords: scripted([
          { password: USER_PASSWORD, keepOnResult: true },
          { password: USER_PASSWORD, keepOnResult: true },
        ]),
      },
    );
    const out = result.outputs[0]?.blob ?? new Blob();
    expect(await opens(out)).toBe('password-required');
    const pages = await opens(out, USER_PASSWORD);
    expect(pages).toBeGreaterThan(3);
    // Both files had the same password, so both are told the result keeps it.
    expect(result.warnings).toEqual([
      { code: 'encryption-kept', input: 0 },
      { code: 'encryption-kept', input: 2 },
    ]);
  });

  it('Merge with the box unticked: the result has no password, and the warning says so', async () => {
    const merge = catalogue.get('ORG-01');
    if (merge === undefined) throw new Error('ORG-01');
    const result = await runTool(
      tools,
      merge,
      [corpus('encrypted/aes-256-user-password.pdf'), corpus('structure/links.pdf')],
      {},
      { passwords: scripted([{ password: USER_PASSWORD, keepOnResult: false }]) },
    );
    expect(typeof (await opens(result.outputs[0]?.blob ?? new Blob()))).toBe('number');
    expect(result.warnings).toEqual([{ code: 'encryption-removed', input: 0 }]);
  });
});
