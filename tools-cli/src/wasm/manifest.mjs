// @ts-check
/**
 * The WASM manifest (`wasm/manifest.json`): what each engine is built from (pinned sources,
 * licence, toolchain, build arguments) and, once published, what the build produced (sha256 per
 * file and per chunk). Read by `pnpm wasm:build` and `pnpm wasm:fetch` (P0-12, ADR-0003 §7).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson, sha256, treeDigest } from './hash.mjs';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const MANIFEST_PATH = join(REPO_ROOT, 'wasm/manifest.json');

/**
 * @typedef {{ image: string, version: string, digest: string }} Toolchain
 * @typedef {{
 *   name: string, version: string, type: 'archive' | 'git' | 'npm', url: string,
 *   sha256?: string, ref?: string, commit?: string, treeSha256?: string, integrity?: string,
 *   spdx: string,
 * }} Source
 * @typedef {{ name: string, size: number, sha256: string }} Chunk
 * @typedef {{ name: string, size: number, sha256: string, chunks?: Chunk[] }} ArtifactFile
 * @typedef {{
 *   tag: string, inputHash: string, builder: 'docker' | 'vendored', toolchain: string, builtAt: string,
 *   files: ArtifactFile[],
 * }} Artifact
 * @typedef {{
 *   spdx: string, copyright: string, noticeFiles: string[], sourceOffer: boolean, modified: boolean,
 *   register: string, notes?: string,
 * }} Licence
 * @typedef {{
 *   recipe: string, sourceDateEpoch: number, outputs: string[], heavy?: boolean, network?: boolean,
 *   args?: Record<string, string[]>, vendor?: Record<string, string>,
 * }} Build
 * @typedef {{
 *   version: string, kind: 'source' | 'vendored', status: 'verified' | 'pipeline-only',
 *   toolchain?: string, description: string, sources: Source[], licence: Licence, build: Build,
 *   artifact: Artifact | null, notes?: string[],
 *   measuredBuild?: Record<string, unknown>,
 * }} Engine
 * @typedef {{
 *   version: 1, chunkSize: number, publish: { baseUrl: string, tag: string },
 *   toolchains: Record<string, Toolchain>, engines: Record<string, Engine>,
 * }} Manifest
 */

/** @param {string} [path] @returns {Promise<Manifest>} */
export async function loadManifest(path = MANIFEST_PATH) {
  const raw = /** @type {unknown} */ (JSON.parse(await readFile(path, 'utf8')));
  const manifest = /** @type {Manifest} */ (raw);
  const errors = validateManifest(manifest);
  if (errors.length > 0) {
    throw new Error(`Invalid ${path}:\n  - ${errors.join('\n  - ')}`);
  }
  return manifest;
}

/** @param {Manifest} manifest @param {string} [path] */
export async function saveManifest(manifest, path = MANIFEST_PATH) {
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`);
}

const HEX64 = /^[0-9a-f]{64}$/;
const HEX40 = /^[0-9a-f]{40}$/;
const ENGINE_NAME = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Structural checks. Empty pins are allowed here (the build reports the computed value so a person
 * can review and pin it); a pin that is present must be well formed. The file is hand-edited, so
 * enum-like fields are checked as plain strings rather than trusted to match the types.
 * @param {Manifest} m
 * @returns {string[]}
 */
export function validateManifest(m) {
  /** @type {string[]} */
  const errors = [];
  if (/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (m))['version'] !== 1)
    errors.push('version must be 1');
  if (!Number.isInteger(m.chunkSize) || m.chunkSize <= 0 || m.chunkSize > 25 * 1024 * 1024) {
    errors.push('chunkSize must be a positive integer of at most 25 MiB (Cloudflare Pages limit)');
  }
  if (!m.publish.baseUrl.includes('{tag}')) errors.push('publish.baseUrl must contain {tag}');
  for (const [id, tc] of Object.entries(m.toolchains)) {
    if (!/^sha256:[0-9a-f]{64}$/.test(tc.digest))
      errors.push(`toolchain ${id}: digest must be sha256:<64 hex>`);
  }
  for (const [name, e] of Object.entries(m.engines)) {
    const at = `engine ${name}`;
    if (!ENGINE_NAME.test(name)) errors.push(`${at}: name must be kebab-case`);
    const kind = /** @type {string} */ (e.kind);
    if (kind === 'source') {
      if (e.toolchain === undefined || m.toolchains[e.toolchain] === undefined) {
        errors.push(`${at}: toolchain must name an entry in toolchains`);
      }
    } else if (kind !== 'vendored') {
      errors.push(`${at}: kind must be source or vendored`);
    }
    if (e.sources.length === 0) errors.push(`${at}: needs at least one source`);
    const names = new Set();
    for (const s of e.sources) {
      const sat = `${at} source ${s.name}`;
      if (names.has(s.name)) errors.push(`${sat}: duplicate name`);
      names.add(s.name);
      if (!/^https:\/\//.test(s.url)) errors.push(`${sat}: url must be https`);
      if (s.spdx === '') errors.push(`${sat}: spdx is required`);
      const type = /** @type {string} */ (s.type);
      if (type === 'git') {
        if (s.commit === undefined || !HEX40.test(s.commit))
          errors.push(`${sat}: git sources need a full 40-hex commit`);
        if (s.treeSha256 !== undefined && s.treeSha256 !== '' && !HEX64.test(s.treeSha256)) {
          errors.push(`${sat}: treeSha256 must be 64 hex`);
        }
      } else if (type === 'archive' || type === 'npm') {
        if (s.sha256 !== undefined && s.sha256 !== '' && !HEX64.test(s.sha256))
          errors.push(`${sat}: sha256 must be 64 hex`);
        if (type === 'npm' && (s.integrity === undefined || !s.integrity.startsWith('sha512-'))) {
          errors.push(`${sat}: npm sources need the registry's sha512 integrity`);
        }
      } else {
        errors.push(`${sat}: type must be archive, git or npm`);
      }
    }
    if (e.licence.spdx === '' || e.licence.copyright === '')
      errors.push(`${at}: licence spdx and copyright are required`);
    if (e.build.outputs.length === 0)
      errors.push(`${at}: build.outputs must list the files the build produces`);
    if (e.artifact !== null) {
      if (!HEX64.test(e.artifact.inputHash))
        errors.push(`${at}: artifact.inputHash must be 64 hex`);
      for (const f of e.artifact.files) {
        if (!HEX64.test(f.sha256))
          errors.push(`${at}: artifact file ${f.name} sha256 must be 64 hex`);
        for (const c of f.chunks ?? []) {
          if (c.size > m.chunkSize) errors.push(`${at}: chunk ${c.name} is larger than chunkSize`);
        }
      }
    }
  }
  return errors;
}

/**
 * Everything that determines a build's output, hashed. Two builds with the same input hash must
 * produce the same files (the reproducibility check in `wasm:build --verify-repro` tests this).
 * @param {{
 *   name: string, engine: Engine, recipeDigest: string, commonDigest: string,
 *   builder: { kind: 'docker' | 'local' | 'vendored', id: string },
 * }} input
 */
export function inputHash({ name, engine, recipeDigest, commonDigest, builder }) {
  return sha256(
    canonicalJson({
      schema: 1,
      engine: name,
      version: engine.version,
      kind: engine.kind,
      sources: engine.sources.map((s) => ({
        name: s.name,
        type: s.type,
        sha256: s.sha256,
        commit: s.commit,
        treeSha256: s.treeSha256,
      })),
      build: { ...engine.build, heavy: undefined, network: undefined },
      recipeDigest,
      commonDigest,
      builder,
    }),
  );
}

/** @param {string} recipe @returns {Promise<{ recipeDigest: string, commonDigest: string }>} */
export async function recipeDigests(recipe) {
  return {
    recipeDigest: await treeDigest(join(REPO_ROOT, recipe)),
    commonDigest: await treeDigest(join(REPO_ROOT, 'wasm/common')),
  };
}

/** @param {Manifest} m @param {string} name @param {string} version @param {string} hash */
export function releaseTag(m, name, version, hash) {
  return m.publish.tag
    .replace('{engine}', name)
    .replace('{version}', version)
    .replace('{hash}', hash.slice(0, 12));
}

/** @param {Manifest} m @param {string} tag */
export function releaseBaseUrl(m, tag) {
  return m.publish.baseUrl.replace('{tag}', tag);
}

/**
 * Release assets are a flat list, so a file's path (`licenses/LICENSE`) becomes `licenses__LICENSE`.
 * @param {string} path
 */
export function assetName(path) {
  return path.replaceAll('/', '__');
}

/**
 * Splits a file into chunks no larger than `chunkSize` (Cloudflare Pages serves at most 25 MiB per
 * file). Small files get no chunks. `file.name` keeps the path; `parts` are named as assets.
 * @param {string} path @param {Uint8Array} data @param {number} chunkSize
 * @returns {{ file: ArtifactFile, parts: { name: string, data: Uint8Array }[] }}
 */
export function planChunks(path, data, chunkSize) {
  /** @type {ArtifactFile} */
  const file = { name: path, size: data.byteLength, sha256: sha256(data) };
  const name = assetName(path);
  if (data.byteLength <= chunkSize) return { file, parts: [{ name, data }] };
  /** @type {{ name: string, data: Uint8Array }[]} */
  const parts = [];
  file.chunks = [];
  for (let offset = 0, i = 0; offset < data.byteLength; offset += chunkSize, i++) {
    const part = data.subarray(offset, Math.min(offset + chunkSize, data.byteLength));
    const partName = `${name}.part${String(i).padStart(3, '0')}`;
    parts.push({ name: partName, data: part });
    file.chunks.push({ name: partName, size: part.byteLength, sha256: sha256(part) });
  }
  return { file, parts };
}

/**
 * Joins chunks, checking each chunk's sha256 and then the whole file's.
 * @param {ArtifactFile} file @param {Uint8Array[]} parts
 * @returns {Uint8Array}
 */
export function joinChunks(file, parts) {
  const chunks = file.chunks ?? [];
  if (chunks.length !== parts.length)
    throw new Error(
      `${file.name}: expected ${String(chunks.length)} chunks, got ${String(parts.length)}`,
    );
  chunks.forEach((c, i) => {
    const part = /** @type {Uint8Array} */ (parts[i]);
    if (part.byteLength !== c.size || sha256(part) !== c.sha256)
      throw new Error(`${c.name}: sha256 mismatch`);
  });
  const out = new Uint8Array(file.size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  if (offset !== file.size || sha256(out) !== file.sha256)
    throw new Error(`${file.name}: sha256 mismatch after joining chunks`);
  return out;
}
