import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../testing/fake-engine';
import { FIXTURES, readFixture, readManifest, readTruthText, type CorpusFixture } from './fixtures';

// The fixture table must agree with the corpus manifest and truth files (memory.md: verify against the source).
describe('contract fixtures', async () => {
  const manifest = await readManifest();
  const fixtures: [string, CorpusFixture][] = Object.entries(FIXTURES);

  it.each(fixtures)('%s matches its manifest entry and file', async (_name, fixture) => {
    const entry = manifest.entries.find((e) => e.id === fixture.id);
    expect(entry, `no manifest entry ${fixture.id}`).toBeDefined();
    expect(entry?.file).toBe(fixture.file);
    expect(await sha256Hex(await readFixture(fixture))).toBe(entry?.sha256);
    const expected = entry?.expect ?? {};
    expect(expected['opens']).toBe(fixture.pages !== undefined);
    if (typeof expected['pages'] === 'number') expect(fixture.pages).toBe(expected['pages']);
    if (fixture.encrypted !== undefined) {
      expect(expected['encrypted']).toBe(true);
      expect(fixture.encrypted.userPassword).toBe(expected['userPassword']);
      expect(fixture.encrypted.ownerPassword).toBe(expected['ownerPassword']);
    }
    if (fixture.pages !== undefined) {
      expect((await readTruthText(fixture)).length, 'truth page count').toBe(fixture.pages);
    }
    for (const list of [fixture.pageSizes, fixture.rotations]) {
      if (list !== undefined) expect(list.length).toBe(fixture.pages);
    }
  });

  it('blank pages have empty truth text', async () => {
    const truth = await readTruthText(FIXTURES.blank);
    for (const i of FIXTURES.blank.blankPages) expect(truth[i]).toBe('');
    expect(truth[0]).not.toBe('');
  });
});
