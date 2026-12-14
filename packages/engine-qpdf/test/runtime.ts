/**
 * Test-only: loads the qpdf module from `wasm/dist/qpdf/` (or `$ANYPDF_QPDF_DIST`), where
 * `pnpm wasm:build qpdf` (Docker) or, once published, `pnpm wasm:fetch qpdf` puts it. The binary is
 * not committed (wasm/README.md), so without it the WASM tests skip with a message, unless
 * `ANYPDF_REQUIRE_WASM=1` (set in CI's engine job) turns the skip into a failure.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { QpdfModuleFactory, QpdfRuntime } from '../src';

export const QPDF_DIST = resolve(
  process.env['ANYPDF_QPDF_DIST'] ??
    fileURLToPath(new URL('../../../wasm/dist/qpdf/', import.meta.url)),
);

export const QPDF_AVAILABLE =
  existsSync(join(QPDF_DIST, 'qpdf.mjs')) && existsSync(join(QPDF_DIST, 'qpdf.wasm'));

export const QPDF_REQUIRED = process.env['ANYPDF_REQUIRE_WASM'] === '1';

export const SKIP_MESSAGE = `qpdf WASM not found in ${QPDF_DIST}: build it with \`pnpm wasm:build qpdf\` (needs Docker) to run these tests`;

let compiled: Promise<QpdfRuntime> | undefined;

/** The factory and compiled module, shared by every engine in the test run. */
export function loadQpdfRuntime(): Promise<QpdfRuntime> {
  compiled ??= (async () => {
    const imported = (await import(pathToFileURL(join(QPDF_DIST, 'qpdf.mjs')).href)) as {
      default: QpdfModuleFactory;
    };
    const wasm = await WebAssembly.compile(await readFile(join(QPDF_DIST, 'qpdf.wasm')));
    return { factory: imported.default, wasm };
  })();
  return compiled;
}
