/**
 * Corpus integrity: the committed manifest matches the files, meets the P0-07 size and coverage
 * goals, and passes the personal-data scan. Runs offline on committed files only.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FILES_DIR, TRUTH_DIR, readManifest } from './build.ts';
import { checkImageStreams } from './image-streams.ts';
import { findPersonalData, scanForPersonalData } from './pii.ts';
import { ALL_SPECS } from './sets/index.ts';
import { CATEGORIES, PURPOSES } from './types.ts';
import { PdfDoc, Stream, flateStream, n } from '../gen/pdf.ts';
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

describe('image streams', () => {
  /** A one-object PDF holding the given image streams (no pages: only the image objects matter). */
  function withImages(...streams: Stream[]): Uint8Array {
    const doc = new PdfDoc();
    for (const st of streams) doc.add(st);
    const pages = doc.add({ Type: n('Pages'), Kids: [], Count: 0 });
    return doc.save({ root: doc.add({ Type: n('Catalog'), Pages: pages }) }).bytes;
  }
  const img = (w: number, h: number, cs: string, bpc: number) => ({
    Type: n('XObject'),
    Subtype: n('Image'),
    Width: w,
    Height: h,
    ColorSpace: n(cs),
    BitsPerComponent: bpc,
  });

  it('accepts exact lengths, with byte-padded rows', () => {
    const bytes = withImages(
      new Stream(img(600, 400, 'DeviceRGB', 16), new Uint8Array(1_440_000)),
      flateStream(img(3, 2, 'DeviceGray', 1), new Uint8Array(2)),
      flateStream(img(5, 5, 'DeviceCMYK', 8), new Uint8Array(100)),
    );
    expect(checkImageStreams(bytes)).toEqual([]);
  });

  it('finds short and long image data, raw and Flate', () => {
    const bytes = withImages(
      flateStream(img(600, 400, 'DeviceRGB', 16), new Uint8Array(1_050_000)),
      new Stream(img(10, 10, 'DeviceGray', 8), new Uint8Array(101)),
    );
    expect(checkImageStreams(bytes).map((p) => p.message)).toEqual([
      '600x400, 3 components at 16 bpc needs 1440000 bytes, has 1050000',
      '10x10, 1 components at 8 bpc needs 100 bytes, has 101',
    ]);
  });

  it('matches Width × Height × components × bpc / 8 in every committed PDF', () => {
    // Damaged files are broken on purpose; encrypted ones are skipped inside the check.
    const pdfs = committed.filter((e) => e.format === 'pdf' && e.category !== 'damaged');
    const problems = pdfs.flatMap((e) =>
      checkImageStreams(readFileSync(join(FILES_DIR, e.file))).map(
        (p) => `${e.id} ${p.object}: ${p.message}`,
      ),
    );
    expect(problems).toEqual([]);
  });
});
