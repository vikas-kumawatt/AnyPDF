/**
 * The `known` table that lets the fake engine "read" the contract fixtures: one FakeDocument per
 * corpus fixture, built from the fixture table and the corpus truth files. Node only (reads files).
 */
import { FIXTURES, readFixture, readTruthText, type CorpusFixture } from '../contract/fixtures';
import type { Rotation } from '../types';
import { sha256Hex, type FakeDocument } from './fake-engine';

const A4: readonly [number, number] = [595.28, 841.89];

export async function fakeCorpusDocuments(): Promise<Map<string, FakeDocument>> {
  const known = new Map<string, FakeDocument>();
  const fixtures: readonly CorpusFixture[] = Object.values(FIXTURES);
  for (const fixture of fixtures) {
    if (fixture.pages === undefined) continue; // files that must not open stay unknown
    const text = await readTruthText(fixture);
    const doc: FakeDocument = {
      pages: Array.from({ length: fixture.pages }, (_, i) => {
        const [width, height] = fixture.pageSizes?.[i] ?? A4;
        const rotation: Rotation = fixture.rotations?.[i] ?? 0;
        return { width, height, rotation, text: text[i] ?? '' };
      }),
      ...(fixture.encrypted === undefined ? {} : { encryption: fixture.encrypted }),
      ...(fixture === FIXTURES.damaged ? { damaged: true } : {}),
    };
    known.set(await sha256Hex(await readFixture(fixture)), doc);
  }
  return known;
}
