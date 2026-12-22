/**
 * The packs this build serves under /packs/ (P1-07, P1-18). One list, read by the post-build step
 * that writes them to dist/packs/, by the third-party licences (ADR-0003 §7: every pack's licence
 * texts on the licences page and in /third-party-licenses.txt) and by Settings → Offline packs, which
 * offers each of them for download.
 *
 * Today that is only the synthetic developer test pack (scripts/lib/test-pack.ts). Real engine packs
 * need a build step that serves them (still-open.md, "Packs: a build step that serves real packs");
 * add each one here when it lands.
 */
import type { PackManifest } from '@anypdf/storage/packs';
import { buildTestPack } from './test-pack.ts';

export interface ServedPack {
  readonly manifest: PackManifest;
  /** Path relative to dist/packs/ → bytes; `manifest.json` included. */
  readonly served: ReadonlyMap<string, Uint8Array>;
}

export function servedPacks(): ServedPack[] {
  return [buildTestPack()];
}

/** A file of a served pack, joined from its chunks if it is served in parts. */
export function packFileBytes(pack: ServedPack, name: string): Uint8Array {
  const { id, version, files } = pack.manifest;
  const file = files.find((f) => f.name === name);
  if (file === undefined) throw new Error(`pack ${id}: no file ${name}`);
  const parts = file.chunks?.map((c) => c.name) ?? [name];
  const chunks = parts.map((p) => {
    const data = pack.served.get(`${id}/${version}/${p}`);
    if (data === undefined) throw new Error(`pack ${id}: ${p} is not served`);
    return data;
  });
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}
