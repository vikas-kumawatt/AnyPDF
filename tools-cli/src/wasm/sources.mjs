// @ts-check
/**
 * Downloads and verifies pinned engine sources into the local cache, and extracts them for a build.
 * Archives and npm tarballs are pinned by sha256 of the file; git sources by full commit plus a
 * tree digest (hash.mjs `treeDigest`) of `git archive` at that commit, because GitHub's on-the-fly
 * archive tarballs are not byte-stable (and codeload.github.com is blocked in Claude sessions).
 *
 * Network access goes through curl and git, which honour the usual proxy settings. This is build
 * tooling, not product code (Development.md §1 rule 4 applies to what we serve).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256File, treeDigest } from './hash.mjs';

/** @typedef {import('./manifest.mjs').Source} Source */

export class PinError extends Error {}

/**
 * @param {string} cmd @param {string[]} args @param {{ cwd?: string }} [opts]
 */
function run(cmd, args, opts = {}) {
  execFileSync(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'], ...opts });
}

/** @param {string} url @param {string} dest */
export function download(url, dest) {
  run('curl', [
    '--fail',
    '--location',
    '--silent',
    '--show-error',
    '--retry',
    '3',
    '--output',
    dest,
    url,
  ]);
}

/** File name for a source in the cache. */
function archiveName(/** @type {Source} */ s) {
  const base = s.url.split('/').pop() ?? 'source';
  return `${s.name}-${s.version}-${base}`.replace(/[^A-Za-z0-9._-]/g, '_');
}

/**
 * Makes sure a verified copy of the source is in `cacheDir/sources` and returns its path: the
 * archive file, or an extracted tree for git. Throws PinError (with the computed value) when the
 * manifest has no pin yet or the pin doesn't match.
 * @param {Source} s @param {string} cacheDir @param {(msg: string) => void} log
 * @returns {Promise<string>}
 */
export async function ensureSource(s, cacheDir, log) {
  const dir = join(cacheDir, 'sources');
  await mkdir(dir, { recursive: true });
  if (s.type === 'git') return ensureGit(s, dir, log);

  const path = join(dir, archiveName(s));
  if (!existsSync(path)) {
    log(`download ${s.url}`);
    const tmp = `${path}.partial`;
    download(s.url, tmp);
    await rename(tmp, path);
  }
  const actual = await sha256File(path);
  if (s.sha256 === undefined || s.sha256 === '') {
    throw new PinError(
      `${s.name}: no sha256 pin. Downloaded file has sha256 ${actual}; check it against upstream, then add it to wasm/manifest.json.`,
    );
  }
  if (actual !== s.sha256) {
    await rm(path, { force: true });
    throw new PinError(
      `${s.name}: sha256 mismatch for ${s.url}: expected ${s.sha256}, got ${actual}. The cached copy was deleted.`,
    );
  }
  if (s.type === 'npm' && s.integrity !== undefined) {
    const sri = `sha512-${createHash('sha512')
      .update(await readFile(path))
      .digest('base64')}`;
    if (sri !== s.integrity)
      throw new PinError(`${s.name}: npm integrity mismatch: expected ${s.integrity}, got ${sri}`);
  }
  return path;
}

/** @param {Source} s @param {string} dir @param {(msg: string) => void} log */
async function ensureGit(s, dir, log) {
  const commit = /** @type {string} */ (s.commit);
  const tree = join(dir, `git-${s.name}-${commit}`);
  if (!existsSync(tree)) {
    log(`git fetch ${s.url} ${commit}`);
    const tmp = await mkdtemp(join(dir, '.git-'));
    try {
      run('git', ['init', '--quiet', tmp]);
      run('git', ['-C', tmp, 'fetch', '--quiet', '--depth', '1', s.url, commit]);
      const head = execFileSync('git', ['-C', tmp, 'rev-parse', 'FETCH_HEAD^{commit}'], {
        encoding: 'utf8',
      }).trim();
      if (head !== commit) throw new PinError(`${s.name}: fetched ${head}, expected ${commit}`);
      const out = join(tmp, 'tree');
      await mkdir(out);
      run('git', ['-C', tmp, 'archive', '--format=tar', '--output', join(tmp, 'src.tar'), commit]);
      run('tar', ['-xf', join(tmp, 'src.tar'), '-C', out]);
      await rename(out, tree);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }
  const actual = await treeDigest(tree);
  if (s.treeSha256 === undefined || s.treeSha256 === '') {
    throw new PinError(
      `${s.name}: no treeSha256 pin. Commit ${commit} has tree digest ${actual}; review it, then add it to wasm/manifest.json.`,
    );
  }
  if (actual !== s.treeSha256) {
    await rm(tree, { recursive: true, force: true });
    throw new PinError(
      `${s.name}: tree digest mismatch at ${commit}: expected ${s.treeSha256}, got ${actual}. The cached tree was deleted.`,
    );
  }
  return tree;
}

/**
 * Extracts (or copies) a verified source into `dest`, dropping the archive's top-level folder.
 * @param {Source} s @param {string} cached @param {string} dest
 */
export async function stageSource(s, cached, dest) {
  await mkdir(dest, { recursive: true });
  if (s.type === 'git') {
    run('cp', ['-a', `${cached}/.`, dest]);
  } else {
    run('tar', ['-xf', cached, '-C', dest, '--strip-components=1']);
  }
}
