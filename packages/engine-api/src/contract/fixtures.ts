/**
 * Benchmark-corpus files used by the contract suite (P0-07 corpus, all synthetic, no personal data).
 *
 * Page counts and passwords come from `bench/corpus/manifest.json` (`expect`); text comes from the
 * truth files; page sizes and rotations come from the generator specs named in `source`.
 * `fixtures.test.ts` checks this table against the manifest and truth, so it cannot drift silently.
 */
import { readFile } from 'node:fs/promises';
import type { Rotation } from '../types';

export interface CorpusFixture {
  /** Manifest entry id. */
  readonly id: string;
  /** Path under `bench/corpus/files/`. */
  readonly file: string;
  /** Expected page count, or undefined if the file must not open. */
  readonly pages?: number;
  readonly encrypted?: { readonly userPassword: string; readonly ownerPassword: string };
  /** Crop box sizes in points (before rotation), in page order. */
  readonly pageSizes?: readonly (readonly [number, number])[];
  readonly rotations?: readonly Rotation[];
  /** 0-based indexes of pages with nothing drawn on them. */
  readonly blankPages?: readonly number[];
  /** Where the sizes, rotations and blank pages come from. */
  readonly source?: string;
}

const A4 = [595.28, 841.89] as const;

export const FIXTURES = {
  /** One-page born-digital English report with an embedded font. Text truth available. */
  report: { id: 'text-report-en-1p', file: 'text/report-en-1p.pdf', pages: 1 },
  /** Six pages of different sizes. */
  mixedSizes: {
    id: 'text-mixed-page-sizes',
    file: 'text/mixed-page-sizes.pdf',
    pages: 6,
    pageSizes: [
      [595.28, 841.89],
      [612, 792],
      [841.89, 1190.55],
      [595.28, 419.53],
      [612, 1008],
      [226.77, 600],
    ],
    source: 'bench/src/corpus/sets/text.ts (text-mixed-page-sizes)',
  },
  /** /Rotate 0, 90, 180, 270, -90, then 0 with text drawn at 30°. All A4. */
  rotated: {
    id: 'text-rotated-pages',
    file: 'text/rotated-pages.pdf',
    pages: 6,
    pageSizes: Array.from({ length: 6 }, () => A4),
    rotations: [0, 90, 180, 270, 270, 0],
    source: 'bench/src/corpus/sets/text.ts (text-rotated-pages)',
  },
  /** Text on page 1; page 2 has an empty content stream, page 3 no /Contents. All A4. */
  blank: {
    id: 'text-blank-pages',
    file: 'text/blank-pages.pdf',
    pages: 3,
    pageSizes: [A4, A4, A4],
    blankPages: [1, 2],
    source: 'bench/src/corpus/sets/text.ts (text-blank-pages)',
  },
  /** AES-256 (R6) with a user password. */
  encrypted: {
    id: 'encrypted-aes-256-user-password',
    file: 'encrypted/aes-256-user-password.pdf',
    pages: 1,
    encrypted: { userPassword: 'bench-user', ownerPassword: 'bench-owner' },
  },
  /** startxref points 100 bytes before the real xref table: repairable. 3 pages (truth file). */
  damaged: { id: 'damaged-bad-startxref', file: 'damaged/bad-startxref.pdf', pages: 3 },
  /** An HTML file named .pdf. */
  notPdf: { id: 'damaged-not-a-pdf-html', file: 'damaged/not-a-pdf-html.pdf' },
  /** Zero bytes. */
  empty: { id: 'damaged-empty-file', file: 'damaged/empty-file.pdf' },
} as const satisfies Record<string, CorpusFixture>;

export type FixtureName = keyof typeof FIXTURES;

const CORPUS = new URL('../../../../bench/corpus/', import.meta.url);

/** Reads a fixture's bytes from the committed corpus. A fresh copy on every call. */
export async function readFixture(fixture: CorpusFixture): Promise<Uint8Array> {
  return new Uint8Array(await readFile(new URL(`files/${fixture.file}`, CORPUS)));
}

/** Per-page text from the fixture's truth file. */
export async function readTruthText(fixture: CorpusFixture): Promise<readonly string[]> {
  const truth = JSON.parse(await readFile(new URL(`truth/${fixture.id}.json`, CORPUS), 'utf8')) as {
    pages: string[];
  };
  return truth.pages;
}

/** Reads `bench/corpus/manifest.json` (for the fixture self-test). */
export async function readManifest(): Promise<{
  entries: { id: string; file: string; sha256: string; expect?: Record<string, unknown> }[];
}> {
  return JSON.parse(await readFile(new URL('manifest.json', CORPUS), 'utf8')) as Awaited<
    ReturnType<typeof readManifest>
  >;
}
