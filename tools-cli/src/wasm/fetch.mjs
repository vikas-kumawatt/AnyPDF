// @ts-check
/**
 * `pnpm wasm:fetch`: gets the published, prebuilt engine artifacts listed in wasm/manifest.json,
 * checks every chunk and file against its sha256, and puts them in `wasm/dist/<engine>/`.
 * Sources, in order: the local cache (by input hash), then `--from <dir|url>`, then the release
 * URL in `publish.baseUrl`.
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { sha256 } from './hash.mjs';
import { assetName, inputHash, joinChunks, recipeDigests, releaseBaseUrl } from './manifest.mjs';
import { runSmoke } from './build.mjs';
import { download } from './sources.mjs';

/**
 * @typedef {import('./manifest.mjs').Manifest} Manifest
 * @typedef {{
 *   cacheDir: string, distDir: string, from: string | null, smoke: boolean,
 *   log: (msg: string) => void,
 * }} FetchOptions
 * @typedef {'cached' | 'downloaded' | 'unpublished'} FetchResult
 */

/**
 * Reads one asset from a directory (`<dir>/<tag>/<asset>`) or over HTTPS.
 * @param {string} base directory or URL prefix ending in "/" @param {string} asset @param {string} tmp
 * @returns {Promise<Uint8Array>}
 */
async function getAsset(base, asset, tmp) {
  if (/^https?:\/\//.test(base)) {
    const dest = join(tmp, asset);
    download(new URL(encodeURIComponent(asset), base).href, dest);
    return new Uint8Array(await readFile(dest));
  }
  return new Uint8Array(await readFile(join(base, asset)));
}

/**
 * The base an artifact's assets are read from.
 * @param {Manifest} m @param {string} tag @param {string | null} from
 */
export function assetBase(m, tag, from) {
  if (from === null) return releaseBaseUrl(m, tag);
  if (/^https?:\/\//.test(from)) return `${from.replace(/\/?$/, '/')}${tag}/`;
  return join(resolve(from), tag);
}

/**
 * @param {Manifest} m @param {string} name @param {FetchOptions} opts
 * @returns {Promise<FetchResult>}
 */
export async function fetchEngine(m, name, opts) {
  const e = m.engines[name];
  if (e === undefined)
    throw new Error(`unknown engine "${name}". Known: ${Object.keys(m.engines).join(', ')}`);
  const log = (/** @type {string} */ msg) => {
    opts.log(`[${name}] ${msg}`);
  };
  const a = e.artifact;
  if (a === null) {
    log(`no published artifact yet; build it with "pnpm wasm:build ${name}"`);
    return 'unpublished';
  }

  // A recipe or pin change after publishing makes the published artifact stale.
  const builder =
    a.builder === 'vendored'
      ? { kind: /** @type {const} */ ('vendored'), id: 'copy' }
      : dockerBuilderId(m, a.toolchain);
  const current = inputHash({ name, engine: e, ...(await recipeDigests(e.build.recipe)), builder });
  if (current !== a.inputHash) {
    throw new Error(
      `${name}: the published artifact (${a.inputHash.slice(0, 12)}) was built from different inputs than the manifest and recipe now describe (${current.slice(0, 12)}). Rebuild and re-record it: pnpm wasm:build ${name} --record`,
    );
  }

  const cacheEntry = join(opts.cacheDir, 'builds', name, a.inputHash);
  const dist = join(opts.distDir, name);
  /** @type {FetchResult} */
  let result = 'cached';
  if (!(await cacheMatches(cacheEntry, a.files))) {
    const base = assetBase(m, a.tag, opts.from);
    log(`fetch ${a.tag} from ${base}`);
    const tmp = await mkdtemp(join(tmpdir(), `anypdf-fetch-${name}-`));
    const staged = `${cacheEntry}.tmp-${String(process.pid)}`;
    try {
      await rm(staged, { recursive: true, force: true });
      for (const f of a.files) {
        /** @type {Uint8Array} */
        let data;
        if (f.chunks === undefined) {
          data = await getAsset(base, assetName(f.name), tmp);
          if (data.byteLength !== f.size || sha256(data) !== f.sha256)
            throw new Error(`${f.name}: sha256 mismatch`);
        } else {
          const parts = [];
          for (const c of f.chunks) parts.push(await getAsset(base, c.name, tmp));
          data = joinChunks(f, parts);
        }
        await mkdir(dirname(join(staged, f.name)), { recursive: true });
        await writeFile(join(staged, f.name), data);
      }
      await rm(cacheEntry, { recursive: true, force: true });
      await mkdir(dirname(cacheEntry), { recursive: true });
      await rename(staged, cacheEntry);
    } finally {
      await rm(tmp, { recursive: true, force: true });
      await rm(staged, { recursive: true, force: true });
    }
    result = 'downloaded';
  }
  await rm(dist, { recursive: true, force: true });
  await cp(cacheEntry, dist, { recursive: true });
  log(`${result}: ${String(a.files.length)} files verified (sha256) in ${dist}`);
  if (opts.smoke) runSmoke(name, dist, log);
  return result;
}

/** @param {Manifest} m @param {string} toolchain */
function dockerBuilderId(m, toolchain) {
  const tc = m.toolchains[toolchain];
  if (tc === undefined) throw new Error(`unknown toolchain ${toolchain}`);
  return { kind: /** @type {const} */ ('docker'), id: `${tc.image}@${tc.digest}` };
}

/**
 * True when every artifact file is in the cache entry with the right sha256.
 * @param {string} dir @param {import('./manifest.mjs').ArtifactFile[]} files
 */
async function cacheMatches(dir, files) {
  for (const f of files) {
    const p = join(dir, f.name);
    if (!existsSync(p)) return false;
    if (sha256(new Uint8Array(await readFile(p))) !== f.sha256) return false;
  }
  return true;
}
