import { PackError } from './errors';

/**
 * Pack manifest, schema 1 (architecture §7, ADR-0003 §7). Served at `/packs/<id>/manifest.json`
 * (`Cache-Control: no-cache`); the files it lists are served under `/packs/<id>/<version>/`
 * (immutable, so the version in the path is what makes a new release a new URL).
 *
 * `files` has the same shape as an artifact's `files` in `wasm/manifest.json` (written by
 * `pnpm wasm:build --record`, `planChunks` in tools-cli/src/wasm/manifest.mjs): a file of at most
 * 24 MiB is served whole at `<version>/<name>`; a larger one only as its chunks, each at
 * `<version>/<chunk name>` (`<name with / as __>.part000`, …). Every chunk and the joined file
 * carry a sha256, and the loader checks both.
 */
export interface PackManifest {
  schema: 1;
  /** Lowercase words joined by `-`: `office`, `ocr-eng`. The display name comes from i18n. */
  id: string;
  /** Part of every file URL. No `/` or `@`. */
  version: string;
  files: PackFile[];
  /** One entry per component in the pack (ADR-0003 §7). At least one. */
  licences: PackLicence[];
}

export interface PackChunk {
  name: string;
  size: number;
  sha256: string;
}

export interface PackFile {
  /** Path inside the pack (`soffice.wasm`, `licenses/LICENSE`). */
  name: string;
  /** Bytes of the whole file (after joining). */
  size: number;
  /** Lowercase hex sha256 of the whole file. */
  sha256: string;
  /** Present when the file is served in parts. */
  chunks?: PackChunk[];
}

/** ADR-0003 §7 "Pack metadata". Shown before the download and on the licences page. */
export interface PackLicence {
  /** Component name, as upstream spells it. Data, not a UI string. */
  name: string;
  version: string;
  /** SPDX expression. */
  spdx: string;
  copyright: string;
  sourceUrl: string;
  /** Upstream commit, or null when the source is a release archive or our own synthetic data. */
  sourceCommit: string | null;
  /** A file in this pack holding the licence and notice text. */
  noticeFile: string;
  /** True for MPL and LGPL components: `sourceOfferUrl` then links the source archive. */
  sourceOffer: boolean;
  sourceOfferUrl?: string;
  /** True if we patched the component. */
  modified: boolean;
  /** Models only: use restrictions, shown in the consent dialog before the download. */
  useRestrictions?: string;
  /** Models only: required attribution text. */
  attribution?: string;
}

/** Cloudflare Pages serves at most 25 MiB per file (memory.md 2026-12-09). */
export const PACK_MAX_SERVED_BYTES = 25 * 1024 * 1024;

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VERSION = /^[0-9A-Za-z][0-9A-Za-z._+-]*$/;
const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const SHA256 = /^[0-9a-f]{64}$/;
const MAX_NAME = 128;

/** A relative path of safe segments: no `..`, no leading `/` or `.`, no query, no scheme. */
export function isSafePackPath(name: string): boolean {
  if (name.length === 0 || name.length > MAX_NAME) return false;
  return name.split('/').every((s) => SEGMENT.test(s) && s !== '..');
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function checkFile(file: unknown, at: string, errors: string[], chunkNames: Set<string>): void {
  if (!isObject(file)) {
    errors.push(`${at}: not an object`);
    return;
  }
  if (typeof file['name'] !== 'string' || !isSafePackPath(file['name']))
    errors.push(`${at}.name: not a safe relative path`);
  if (!isSize(file['size'])) errors.push(`${at}.size: not a byte count`);
  if (typeof file['sha256'] !== 'string' || !SHA256.test(file['sha256']))
    errors.push(`${at}.sha256: not lowercase hex sha256`);
  const chunks = file['chunks'];
  if (chunks === undefined) {
    if (isSize(file['size']) && file['size'] > PACK_MAX_SERVED_BYTES)
      errors.push(`${at}: over 25 MiB without chunks`);
    return;
  }
  if (!Array.isArray(chunks) || chunks.length === 0) {
    errors.push(`${at}.chunks: not a non-empty array`);
    return;
  }
  let total = 0;
  chunks.forEach((chunk: unknown, i) => {
    const c = `${at}.chunks[${String(i)}]`;
    if (!isObject(chunk)) {
      errors.push(`${c}: not an object`);
      return;
    }
    const name = chunk['name'];
    if (typeof name !== 'string' || !SEGMENT.test(name) || name.length > MAX_NAME)
      errors.push(`${c}.name: not a safe file name`);
    else if (chunkNames.has(name)) errors.push(`${c}.name: duplicate`);
    else chunkNames.add(name);
    if (!isSize(chunk['size']) || chunk['size'] === 0) errors.push(`${c}.size: not a byte count`);
    else if (chunk['size'] > PACK_MAX_SERVED_BYTES) errors.push(`${c}: over 25 MiB`);
    else total += chunk['size'];
    if (typeof chunk['sha256'] !== 'string' || !SHA256.test(chunk['sha256']))
      errors.push(`${c}.sha256: not lowercase hex sha256`);
  });
  if (isSize(file['size']) && total !== file['size'])
    errors.push(`${at}.chunks: sizes add up to ${String(total)}, not ${String(file['size'])}`);
}

function checkLicence(licence: unknown, at: string, errors: string[], names: Set<string>): void {
  if (!isObject(licence)) {
    errors.push(`${at}: not an object`);
    return;
  }
  for (const key of ['name', 'version', 'spdx', 'copyright'] as const)
    if (!isText(licence[key])) errors.push(`${at}.${key}: missing`);
  if (!isHttpsUrl(licence['sourceUrl'])) errors.push(`${at}.sourceUrl: not an https URL`);
  if (licence['sourceCommit'] !== null && !isText(licence['sourceCommit']))
    errors.push(`${at}.sourceCommit: not a string or null`);
  const notice = licence['noticeFile'];
  if (typeof notice !== 'string' || !names.has(notice))
    errors.push(`${at}.noticeFile: not a file in this pack`);
  for (const key of ['sourceOffer', 'modified'] as const)
    if (typeof licence[key] !== 'boolean') errors.push(`${at}.${key}: not a boolean`);
  if (licence['sourceOffer'] === true && !isHttpsUrl(licence['sourceOfferUrl']))
    errors.push(`${at}.sourceOfferUrl: required when sourceOffer is true`);
  for (const key of ['useRestrictions', 'attribution'] as const)
    if (licence[key] !== undefined && !isText(licence[key])) errors.push(`${at}.${key}: not text`);
}

/** Every reason `value` is not a valid schema-1 manifest. Empty when it is. */
export function packManifestErrors(value: unknown): string[] {
  const errors: string[] = [];
  if (!isObject(value)) return ['manifest: not an object'];
  if (value['schema'] !== 1) errors.push('schema: must be 1');
  if (typeof value['id'] !== 'string' || !ID.test(value['id']) || value['id'].length > 64)
    errors.push('id: lowercase words joined by "-"');
  if (
    typeof value['version'] !== 'string' ||
    !VERSION.test(value['version']) ||
    value['version'].length > 64
  )
    errors.push('version: letters, digits and . _ + - only');

  const names = new Set<string>();
  const files = value['files'];
  if (!Array.isArray(files) || files.length === 0) {
    errors.push('files: not a non-empty array');
  } else {
    const chunkNames = new Set<string>();
    files.forEach((file: unknown, i) => {
      checkFile(file, `files[${String(i)}]`, errors, chunkNames);
      const name = isObject(file) ? file['name'] : undefined;
      if (typeof name === 'string') {
        if (names.has(name)) errors.push(`files[${String(i)}].name: duplicate`);
        names.add(name);
      }
    });
    // A chunk may not be served at the same URL as a whole file.
    for (const name of chunkNames)
      if (names.has(name)) errors.push(`chunk ${name}: same URL as a file`);
  }

  const licences = value['licences'];
  if (!Array.isArray(licences) || licences.length === 0) errors.push('licences: at least one');
  else
    licences.forEach((licence: unknown, i) => {
      checkLicence(licence, `licences[${String(i)}]`, errors, names);
    });
  return errors;
}

/** Validates a parsed manifest. Throws `PackError('invalid-manifest')` listing every problem. */
export function parsePackManifest(value: unknown, expectedId?: string): PackManifest {
  const errors = packManifestErrors(value);
  const manifest = value as PackManifest;
  if (errors.length === 0 && expectedId !== undefined && manifest.id !== expectedId)
    errors.push(`id: expected ${expectedId}, got ${manifest.id}`);
  if (errors.length > 0) throw new PackError('invalid-manifest', errors.join('; '));
  return manifest;
}

/** Bytes the download transfers (before any HTTP compression): the sum of the files. */
export function packDownloadSize(manifest: PackManifest): number {
  return manifest.files.reduce((sum, f) => sum + f.size, 0);
}
