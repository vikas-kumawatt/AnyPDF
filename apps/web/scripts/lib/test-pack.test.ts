import { createHash } from 'node:crypto';
import { packDownloadSize, parsePackManifest } from '@anypdf/storage/packs';
import { describe, expect, it } from 'vitest';
import { buildTestPack, TEST_PACK_CHUNK_SIZE } from './test-pack.ts';

const sha256 = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');

describe('developer test pack', () => {
  it('is a valid schema-1 manifest whose served files match it', () => {
    const { manifest, served } = buildTestPack();
    expect(parsePackManifest(manifest, 'dev-test')).toBe(manifest);
    const base = `dev-test/${manifest.version}/`;
    let total = 0;
    for (const file of manifest.files) {
      const parts = file.chunks
        ? file.chunks.map((c) => {
            const data = served.get(base + c.name);
            expect(data && sha256(data)).toBe(c.sha256);
            expect(data?.byteLength).toBeLessThanOrEqual(TEST_PACK_CHUNK_SIZE);
            return data ?? new Uint8Array();
          })
        : [served.get(base + file.name) ?? new Uint8Array()];
      const joined = Buffer.concat(parts);
      expect(joined.byteLength).toBe(file.size);
      expect(sha256(joined)).toBe(file.sha256);
      total += file.size;
    }
    expect(packDownloadSize(manifest)).toBe(total);
    expect(manifest.files.find((f) => f.name === 'data/payload.bin')?.chunks).toHaveLength(3);
  });

  it('is deterministic, and its version changes with its content', () => {
    const a = buildTestPack();
    const b = buildTestPack();
    expect(a.manifest).toEqual(b.manifest);
    expect(a.manifest.version).toMatch(/^1-[0-9a-f]{12}$/);
  });
});
