import { describe, expect, it } from 'vitest';
import { PackError } from './errors';
import {
  isSafePackPath,
  packDownloadSize,
  packManifestErrors,
  parsePackManifest,
  PACK_MAX_SERVED_BYTES,
} from './manifest';
import { buildPack, syntheticBytes } from './testing';

const MiB = 1024 * 1024;

function valid() {
  return buildPack(
    'test-pack',
    '1.0.0',
    { 'LICENSE.txt': syntheticBytes(100, 1), 'data/payload.bin': syntheticBytes(5000, 2) },
    2048,
  ).manifest;
}

describe('pack manifest', () => {
  it('accepts a valid manifest, chunked file included', () => {
    const m = valid();
    expect(packManifestErrors(m)).toEqual([]);
    expect(m.files[1]?.chunks?.map((c) => c.name)).toEqual([
      'data__payload.bin.part000',
      'data__payload.bin.part001',
      'data__payload.bin.part002',
    ]);
    expect(parsePackManifest(m, 'test-pack')).toBe(m);
    expect(packDownloadSize(m)).toBe(5100);
  });

  it('rejects unsafe paths', () => {
    for (const bad of ['', '../x', 'a/../b', '/abs', '.hidden', 'a//b', 'a?b', 'https://x', 'a\\b'])
      expect(isSafePackPath(bad)).toBe(false);
    for (const ok of ['soffice.wasm', 'licenses/LICENSE', 'a-b_c.d.e'])
      expect(isSafePackPath(ok)).toBe(true);
  });

  it('lists every problem', () => {
    const m = valid() as unknown as Record<string, unknown>;
    const files = m['files'] as Record<string, unknown>[];
    (files[0] as Record<string, unknown>)['name'] = '../escape';
    (files[1] as Record<string, unknown>)['sha256'] = 'ABC';
    m['id'] = 'Bad_ID';
    m['version'] = '1@2';
    const licence = (m['licences'] as Record<string, unknown>[])[0] as Record<string, unknown>;
    licence['sourceUrl'] = 'http://insecure.example';
    licence['sourceOffer'] = true;
    const errors = packManifestErrors(m);
    expect(errors).toEqual(
      expect.arrayContaining([
        'id: lowercase words joined by "-"',
        'version: letters, digits and . _ + - only',
        'files[0].name: not a safe relative path',
        'files[1].sha256: not lowercase hex sha256',
        'licences[0].sourceUrl: not an https URL',
        'licences[0].sourceOfferUrl: required when sourceOffer is true',
        'licences[0].noticeFile: not a file in this pack',
      ]),
    );
    expect(() => parsePackManifest(m)).toThrow(PackError);
  });

  it('enforces the 25 MiB per-file limit of the host', () => {
    const m = valid();
    const big = m.files[0];
    if (!big) throw new Error('fixture');
    big.size = PACK_MAX_SERVED_BYTES + 1;
    expect(packManifestErrors(m)).toContain('files[0]: over 25 MiB without chunks');

    const chunked = valid();
    const file = chunked.files[1];
    if (!file?.chunks?.[0]) throw new Error('fixture');
    file.chunks[0].size = 26 * MiB;
    expect(packManifestErrors(chunked)).toEqual(
      expect.arrayContaining(['files[1].chunks[0]: over 25 MiB']),
    );
  });

  it('rejects chunks that do not add up, duplicates and a wrong id', () => {
    const m = valid();
    const file = m.files[1];
    if (!file?.chunks?.[1] || !file.chunks[0]) throw new Error('fixture');
    file.chunks[1].name = file.chunks[0].name;
    file.size += 1;
    const errors = packManifestErrors(m);
    expect(errors).toContain('files[1].chunks[1].name: duplicate');
    expect(errors.some((e) => e.startsWith('files[1].chunks: sizes add up'))).toBe(true);
    expect(() => parsePackManifest(valid(), 'other')).toThrow(/expected other/);
  });

  it('requires the ADR-0003 §7 licence fields', () => {
    const m = valid() as unknown as Record<string, unknown>;
    m['licences'] = [];
    expect(packManifestErrors(m)).toContain('licences: at least one');
    const n = valid() as unknown as { licences: Record<string, unknown>[] };
    delete n.licences[0]?.['spdx'];
    delete n.licences[0]?.['modified'];
    expect(packManifestErrors(n)).toEqual(
      expect.arrayContaining(['licences[0].spdx: missing', 'licences[0].modified: not a boolean']),
    );
  });
});
