// @ts-check
/**
 * Hashing helpers for the WASM pipeline (P0-12): file and buffer sha256, a canonical JSON form
 * (so an input hash doesn't depend on key order), and a digest of a whole directory tree.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir, readFile, readlink } from 'node:fs/promises';
import { join } from 'node:path';

/** @param {string | Uint8Array} data */
export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

/** @param {string} path @returns {Promise<string>} */
export function sha256File(path) {
  return new Promise((/** @type {(hex: string) => void} */ resolvePromise, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => {
        resolvePromise(hash.digest('hex'));
      });
  });
}

/**
 * JSON with object keys sorted at every level. Arrays keep their order (flag order matters).
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * Digest of a directory tree that doesn't depend on the file system, tar or git version: one line
 * per file or symlink, sorted by POSIX path, `<type> <exec> <path> <sha256 of content or link target>`.
 * Directories are implied by their files, so empty directories don't count.
 * @param {string} root
 * @returns {Promise<string>}
 */
export async function treeDigest(root) {
  /** @type {{ path: string, line: string }[]} */
  const lines = [];
  /** @param {string} dir @param {string} prefix */
  async function walk(dir, prefix) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const abs = join(dir, entry.name);
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isSymbolicLink()) {
        lines.push({ path: rel, line: `l - ${rel} ${sha256(await readlink(abs))}` });
      } else if (entry.isDirectory()) {
        await walk(abs, rel);
      } else if (entry.isFile()) {
        const st = await lstat(abs);
        const exec = (st.mode & 0o111) !== 0 ? 'x' : '-';
        lines.push({ path: rel, line: `f ${exec} ${rel} ${sha256(await readFile(abs))}` });
      }
    }
  }
  await walk(root, '');
  lines.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return sha256(lines.map((l) => l.line).join('\n') + '\n');
}
