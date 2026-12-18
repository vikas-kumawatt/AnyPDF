/**
 * The developer test pack (P1-07): a small synthetic pack the build writes to dist/packs/dev-test/,
 * so the pack manager can be exercised end to end against the real site (`/dev/packs/`,
 * e2e/packs.spec.ts). No engine and no third-party content: every byte is generated here.
 *
 * Layout, as every pack is served (architecture §7, packages/storage/src/packs/manifest.ts):
 *   packs/dev-test/manifest.json               no-cache (public/_headers)
 *   packs/dev-test/<version>/<file or chunk>   immutable; the version is derived from the content
 * Chunk names follow the WASM pipeline's `planChunks` (tools-cli/src/wasm/manifest.mjs):
 * `<path with / as __>.part000`, …. Real packs chunk at 24 MiB; this one at 64 KiB so a small file
 * still exercises joining.
 */
import { createHash } from 'node:crypto';
import type { PackFile, PackManifest } from '@anypdf/storage/packs';

export const TEST_PACK_ID = 'dev-test';
export const TEST_PACK_CHUNK_SIZE = 64 * 1024;

const sha256 = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

/** Deterministic pseudo-random bytes (xorshift32). */
function synthetic(size: number, seed: number): Uint8Array {
  const out = new Uint8Array(size);
  let x = seed;
  for (let i = 0; i < size; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = x & 0xff;
  }
  return out;
}

const NOTICE = `AnyPDF developer test pack

Synthetic data written by apps/web/scripts/lib/test-pack.ts to test the pack manager (P1-07).
It contains no third-party content. It is part of AnyPDF, licensed under the Apache License 2.0
(see LICENSE at https://github.com/vikas-kumawatt/AnyPDF).
`;

export interface TestPack {
  manifest: PackManifest;
  /** Path relative to dist/packs/ → bytes. The manifest is included. */
  served: Map<string, Uint8Array>;
}

export function buildTestPack(): TestPack {
  const contents: [string, Uint8Array][] = [
    ['LICENSE.txt', new TextEncoder().encode(NOTICE)],
    ['data/payload.bin', synthetic(160 * 1024 + 123, 0x2545f491)],
    [
      'data/table.json',
      new TextEncoder().encode(`${JSON.stringify({ synthetic: true, rows: 3 })}\n`),
    ],
  ];
  const files: PackFile[] = contents.map(([name, data]) => ({
    name,
    size: data.byteLength,
    sha256: sha256(data),
  }));
  const version = `1-${sha256(new TextEncoder().encode(files.map((f) => f.sha256).join(''))).slice(0, 12)}`;

  const served = new Map<string, Uint8Array>();
  contents.forEach(([name, data], i) => {
    const file = files[i] as PackFile;
    if (data.byteLength <= TEST_PACK_CHUNK_SIZE) {
      served.set(`${TEST_PACK_ID}/${version}/${name}`, data);
      return;
    }
    file.chunks = [];
    for (let offset = 0, n = 0; offset < data.byteLength; offset += TEST_PACK_CHUNK_SIZE, n++) {
      const part = data.subarray(offset, offset + TEST_PACK_CHUNK_SIZE);
      const partName = `${name.replaceAll('/', '__')}.part${String(n).padStart(3, '0')}`;
      file.chunks.push({ name: partName, size: part.byteLength, sha256: sha256(part) });
      served.set(`${TEST_PACK_ID}/${version}/${partName}`, part);
    }
  });

  const manifest: PackManifest = {
    schema: 1,
    id: TEST_PACK_ID,
    version,
    files,
    licences: [
      {
        name: 'AnyPDF test pack',
        version,
        spdx: 'Apache-2.0',
        copyright: 'AnyPDF contributors',
        sourceUrl: 'https://github.com/vikas-kumawatt/AnyPDF',
        sourceCommit: null,
        noticeFile: 'LICENSE.txt',
        sourceOffer: false,
        modified: false,
      },
    ],
  };
  served.set(
    `${TEST_PACK_ID}/manifest.json`,
    new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`),
  );
  return { manifest, served };
}
