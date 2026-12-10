#!/usr/bin/env node
// @ts-check
/**
 * WASM build pipeline (P0-12).
 *
 *   pnpm wasm:fetch [engine...] [--from <dir|url>] [--smoke]
 *       Prebuilt, published artifacts from wasm/manifest.json, sha256-checked, into wasm/dist/.
 *       --smoke also runs each engine's smoke test (wasm/smoke/<engine>.mjs).
 *   pnpm wasm:build [engine...] [--all] [--local] [--no-cache] [--verify-repro] [--record]
 *       Build from pinned sources in the pinned emsdk Docker image (or --local emsdk), then run the
 *       engine's smoke test. --record writes the artifact into the manifest and stages a release.
 *       With no engine names it builds every engine except heavy ones (LibreOffice); --all adds them.
 *   pnpm wasm:build --list
 *
 * Common options: --cache-dir <dir> (default $ANYPDF_WASM_CACHE or ~/.cache/anypdf/wasm),
 * --dist <dir> (default wasm/dist), --jobs <n> (build only), --keep-workdir (build only).
 */
import { cpus, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { buildEngine } from './build.mjs';
import { fetchEngine } from './fetch.mjs';
import { REPO_ROOT, loadManifest } from './manifest.mjs';
import { PinError } from './sources.mjs';

const FLAGS = new Set([
  '--smoke',
  '--all',
  '--local',
  '--no-cache',
  '--verify-repro',
  '--record',
  '--list',
  '--keep-workdir',
]);
const VALUED = new Set(['--from', '--cache-dir', '--dist', '--jobs', '--release-dir']);

/** @param {string[]} argv */
export function parseArgs(argv) {
  /** @type {string[]} */
  const engines = [];
  /** @type {Set<string>} */
  const flags = new Set();
  /** @type {Map<string, string>} */
  const values = new Map();
  for (let i = 0; i < argv.length; i++) {
    const a = /** @type {string} */ (argv[i]);
    if (a === '--') continue;
    if (FLAGS.has(a)) flags.add(a);
    else if (VALUED.has(a)) {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      values.set(a, v);
    } else if (a.startsWith('-')) throw new Error(`unknown option ${a}`);
    else engines.push(a);
  }
  return { engines, flags, values };
}

function defaultCacheDir() {
  const env = process.env['ANYPDF_WASM_CACHE'];
  if (env !== undefined && env !== '') return resolve(env);
  const xdg = process.env['XDG_CACHE_HOME'];
  return join(xdg !== undefined && xdg !== '' ? xdg : join(homedir(), '.cache'), 'anypdf', 'wasm');
}

/** @param {string[]} argv */
async function main(argv) {
  const [command, ...rest] = argv;
  const { engines, flags, values } = parseArgs(rest);
  const m = await loadManifest();
  const cacheDir = resolve(values.get('--cache-dir') ?? defaultCacheDir());
  const distDir = resolve(values.get('--dist') ?? join(REPO_ROOT, 'wasm/dist'));
  const log = (/** @type {string} */ msg) => {
    console.log(msg);
  };
  for (const name of engines) {
    if (m.engines[name] === undefined)
      throw new Error(`unknown engine "${name}". Known: ${Object.keys(m.engines).join(', ')}`);
  }

  if (command === 'fetch') {
    const names = engines.length > 0 ? engines : Object.keys(m.engines);
    const counts = { cached: 0, downloaded: 0, unpublished: 0 };
    for (const name of names) {
      counts[
        await fetchEngine(m, name, {
          cacheDir,
          distDir,
          from: values.get('--from') ?? null,
          smoke: flags.has('--smoke'),
          log,
        })
      ]++;
    }
    log(
      `wasm:fetch: ${String(counts.downloaded)} downloaded, ${String(counts.cached)} from cache, ${String(counts.unpublished)} not published yet`,
    );
    // Asking for a named engine that has nothing published is an error; the bare command only warns,
    // so `pnpm wasm:fetch` in a fresh clone doesn't fail before the first release exists.
    if (engines.length > 0 && counts.unpublished > 0) process.exitCode = 1;
    return;
  }

  if (command === 'build') {
    if (flags.has('--list')) {
      for (const [name, e] of Object.entries(m.engines)) {
        const tags = [
          e.kind,
          e.status,
          e.build.heavy === true ? 'heavy' : '',
          e.artifact === null ? 'unpublished' : `published ${e.artifact.tag}`,
        ];
        log(`${name.padEnd(12)} ${e.version.padEnd(12)} ${tags.filter(Boolean).join(', ')}`);
      }
      return;
    }
    const names =
      engines.length > 0
        ? engines
        : Object.entries(m.engines)
            .filter(([, e]) => flags.has('--all') || e.build.heavy !== true)
            .map(([n]) => n);
    const jobs = Number(values.get('--jobs') ?? String(cpus().length));
    if (!Number.isInteger(jobs) || jobs < 1) throw new Error('--jobs must be a positive integer');
    for (const name of names) {
      await buildEngine(m, name, {
        cacheDir,
        distDir,
        releaseDir: resolve(values.get('--release-dir') ?? join(REPO_ROOT, 'wasm/release')),
        local: flags.has('--local'),
        noCache: flags.has('--no-cache'),
        record: flags.has('--record'),
        verifyRepro: flags.has('--verify-repro'),
        keepWorkdir: flags.has('--keep-workdir'),
        jobs,
        log,
      });
    }
    return;
  }

  throw new Error(
    'usage: cli.mjs fetch|build [engine...] [options] (see the header of tools-cli/src/wasm/cli.mjs)',
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((/** @type {unknown} */ err) => {
    console.error(
      err instanceof PinError
        ? `pin: ${err.message}`
        : err instanceof Error
          ? err.message
          : String(err),
    );
    process.exitCode = 1;
  });
}
