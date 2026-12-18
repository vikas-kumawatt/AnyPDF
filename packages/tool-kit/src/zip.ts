/**
 * ZIP output (design.md §6 "Downloads": several outputs go into a ZIP). Runs in the tools worker, so
 * the main thread never holds the archive while it is built. Entries are stored, not deflated: PDFs
 * and images are already compressed, and storing is many times faster. Names are made unique first
 * (`uniqueNames`), so no entry overwrites another (memory.md quick rule 8).
 *
 * fflate (MIT, 0.8.4) builds the archive; its asynchronous API starts workers from blob URLs, which
 * the CSP and Trusted Types forbid, so only `zipSync` is used.
 */
import { zipSync, type Zippable } from 'fflate';
import { uniqueNames } from './naming';

export interface ZipEntry {
  readonly name: string;
  readonly blob: Blob;
}

/** Fixed timestamp for every entry, so the same outputs give the same archive bytes. */
const ZIP_EPOCH = new Date(1980, 0, 1);

export async function zipBlobs(entries: readonly ZipEntry[], signal?: AbortSignal): Promise<Blob> {
  const names = uniqueNames(entries.map((e) => e.name));
  const files: Zippable = {};
  for (const [i, entry] of entries.entries()) {
    signal?.throwIfAborted();
    files[names[i] ?? entry.name] = [
      new Uint8Array(await entry.blob.arrayBuffer()),
      { level: 0, mtime: ZIP_EPOCH },
    ];
  }
  signal?.throwIfAborted();
  const bytes = zipSync(files, { level: 0, mtime: ZIP_EPOCH });
  return new Blob([bytes], { type: 'application/zip' });
}
