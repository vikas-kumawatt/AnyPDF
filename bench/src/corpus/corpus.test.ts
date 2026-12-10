/**
 * Corpus integrity: the committed manifest matches the files, meets the P0-07 size and coverage
 * goals, and passes the personal-data scan. Runs offline on committed files only.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FILES_DIR, TRUTH_DIR, readManifest } from './build.ts';
import { findPersonalData, scanForPersonalData } from './pii.ts';
import { ALL_SPECS } from './sets/index.ts';
import { CATEGORIES, PURPOSES } from './types.ts';
import { sha256 } from '../gen/util.ts';

const manifest = readManifest();
const committed = manifest.entries.filter((e) => e.storage === 'committed');

describe('manifest', () => {
  it('has at least 150 entries with unique ids and files', () => {
    expect(manifest.entries.length).toBeGreaterThanOrEqual(150);
    expect(new Set(manifest.entries.map((e) => e.id)).size).toBe(manifest.entries.length);
    expect(new Set(manifest.entries.map((e) => e.file)).size).toBe(manifest.entries.length);
  });

  it('lists exactly the generator specs', () => {
    expect(manifest.entries.map((e) => e.id).sort()).toEqual(ALL_SPECS.map((s) => s.id).sort());
  });

  it('covers every category and only known purposes', () => {
    for (const c of CATEGORIES) expect(manifest.counts[c] ?? 0, c).toBeGreaterThan(0);
    for (const e of manifest.entries) for (const p of e.purposes) expect(PURPOSES).toContain(p);
  });

  it('covers the nine v1.0 locales', () => {
    const langs = new Set(manifest.entries.flatMap((e) => e.lang ?? []));
    for (const l of ['en', 'es', 'fr', 'de', 'pt-BR', 'ar', 'hi', 'zh-Hans', 'ja'])
      expect(langs, l).toContain(l);
  });

  it('records synthetic provenance with no personal data and an allowed licence', () => {
    for (const e of manifest.entries) {
      expect(e.provenance.personalData).toBe('none');
      expect(e.provenance.origin).toBe('synthetic');
      expect(['Apache-2.0', 'Apache-2.0 AND OFL-1.1']).toContain(e.provenance.licence);
      expect(e.provenance.generator).toMatch(/^bench\/src\//);
      expect(
        existsSync(join(import.meta.dirname, '..', '..', '..', e.provenance.generator ?? '')),
      ).toBe(true);
    }
  });

  it('has every committed file with a matching sha256, and every truth file', () => {
    for (const e of committed) {
      const bytes = readFileSync(join(FILES_DIR, e.file));
      expect(bytes.length, e.id).toBe(e.bytes);
      expect(sha256(bytes), e.id).toBe(e.sha256);
      if (e.truth) expect(existsSync(join(TRUTH_DIR, e.truth)), e.id).toBe(true);
    }
  });

  it('keeps committed files small (large ones are generated on demand)', () => {
    for (const e of committed) expect(e.bytes, e.id).toBeLessThanOrEqual(2 * 1024 * 1024);
  });
});

describe('personal-data scan', () => {
  it('finds the patterns it looks for', () => {
    expect(findPersonalData('mail jane.doe@gmail.com')).toHaveLength(1);
    expect(findPersonalData('call 212-555-0199 or 415-867-5309')).toEqual([
      'phone-like number 415-867-5309',
    ]);
    expect(findPersonalData('SSN 123-45-6789')).toHaveLength(1);
    expect(findPersonalData('card 4111 1111 1111 1111')).toHaveLength(1);
    expect(findPersonalData('IBAN GB82 WEST 1234 5698 7654 32')).toHaveLength(1);
    expect(findPersonalData('the patient record')).toHaveLength(1);
  });

  it('accepts the corpus placeholders', () => {
    expect(
      findPersonalData('sample.person@example.org, 555-0100, 1 Example Street, Testville'),
    ).toEqual([]);
  });

  it('finds nothing in the committed corpus', () => {
    expect(scanForPersonalData(committed, FILES_DIR, TRUTH_DIR)).toEqual([]);
  });
});
