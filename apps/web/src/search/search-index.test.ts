import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import {
  SearchIndex,
  normaliseSearchText,
  withinOneEdit,
  type SearchEntry,
} from './search-index.ts';

/**
 * The whole planned catalogue: every tool row of PRD §5 (ID, name, description), about 200 tools,
 * far more than Phase 1 publishes. Read from PRD.md so the test grows with the plan.
 */
function prdCatalogue(): SearchEntry[] {
  const prd = readFileSync(new URL('../../../../PRD.md', import.meta.url), 'utf8');
  const rows = [...prd.matchAll(/^\| ([A-Z]+-\d{2}) \| ([^|]+) \| ([^|]*) \|/gm)];
  return rows.map(([, id = '', name = '', description = '']) => ({
    id,
    title: name.trim(),
    keywords: [description.replace(/\*\*/g, '').trim()],
  }));
}

const tools = (titles: string[]): SearchEntry[] =>
  titles.map((title, i) => ({ id: `T-${String(i)}`, title }));

describe('normaliseSearchText', () => {
  it('drops accents, case and punctuation', () => {
    expect(normaliseSearchText('Fusionnér  les PDF !')).toBe('fusionner les pdf');
    expect(normaliseSearchText('Word→PDF')).toBe('word pdf');
    expect(normaliseSearchText('ＰＤＦ')).toBe('pdf');
  });

  it('lower-cases for the locale', () => {
    expect(normaliseSearchText('İZMİR', 'tr')).toBe('izmir');
  });
});

describe('withinOneEdit', () => {
  it('accepts one insertion, deletion, substitution or swap', () => {
    expect(withinOneEdit('merge', 'merge')).toBe(true);
    expect(withinOneEdit('merge', 'merg')).toBe(true);
    expect(withinOneEdit('merge', 'mergee')).toBe(true);
    expect(withinOneEdit('merge', 'marge')).toBe(true);
    expect(withinOneEdit('merge', 'mrege')).toBe(true);
    expect(withinOneEdit('merge', 'mrgee')).toBe(false);
    expect(withinOneEdit('merge', 'split')).toBe(false);
  });
});

describe('SearchIndex', () => {
  const index = new SearchIndex(
    tools(['Merge PDF', 'Split PDF', 'Rotate PDF', 'Compress PDF', 'Word to PDF', 'PDF to Word']),
    'en',
  );
  const ids = (q: string) => index.search(q).map((h) => h.entry.title);

  it('returns nothing for an empty or blank query', () => {
    expect(ids('')).toEqual([]);
    expect(ids('  ! ')).toEqual([]);
  });

  it('matches word prefixes, in any order, every token required', () => {
    expect(ids('mer')).toEqual(['Merge PDF']);
    expect(ids('pdf merge')).toEqual(['Merge PDF']);
    expect(ids('merge split')).toEqual([]);
  });

  it('puts a title starting with the query first, then keeps the given order', () => {
    expect(ids('pdf')).toEqual([
      'PDF to Word',
      'Merge PDF',
      'Split PDF',
      'Rotate PDF',
      'Compress PDF',
      'Word to PDF',
    ]);
    expect(ids('word')).toEqual(['Word to PDF', 'PDF to Word']);
  });

  it('forgives one typo in a title word of 4+ characters', () => {
    expect(ids('mrege')).toEqual(['Merge PDF']);
    expect(ids('comprss')).toEqual(['Compress PDF']);
    expect(ids('rotat')).toEqual(['Rotate PDF']);
    expect(ids('mrg')).toEqual([]);
  });

  it('ranks title matches above keyword matches', () => {
    const i = new SearchIndex(
      [
        { id: 'a', title: 'Compress PDF', keywords: ['make smaller', 'shrink'] },
        { id: 'b', title: 'Shrink pages', keywords: [] },
      ],
      'en',
    );
    expect(i.search('shrink').map((h) => h.entry.id)).toEqual(['b', 'a']);
    expect(i.search('smaller').map((h) => h.entry.id)).toEqual(['a']);
  });

  it('finds text in scripts written without spaces by substring', () => {
    const i = new SearchIndex(tools(['PDFを結合', 'PDFを分割']), 'ja');
    expect(i.search('結合').map((h) => h.entry.title)).toEqual(['PDFを結合']);
  });

  it('honours the limit', () => {
    expect(index.search('pdf', 2)).toHaveLength(2);
  });
});

describe('the whole planned catalogue (phase.md P1-14: search under 50 ms)', () => {
  const catalogue = prdCatalogue();

  it('reads every PRD §5 tool', () => {
    expect(catalogue.length).toBeGreaterThan(150);
    expect(catalogue.find((t) => t.id === 'OPT-09')?.title).toBe('OCR PDF');
  });

  it('finds tools by name and by description', () => {
    const index = new SearchIndex(catalogue, 'en');
    expect(index.search('ocr')[0]?.entry.id).toBe('OPT-09');
    expect(index.search('merge')[0]?.entry.id).toBe('ORG-01');
    expect(index.search('heic').map((h) => h.entry.id)).toContain('CTP-01');
  });

  it('builds the index and answers every keystroke of typical queries well under 50 ms', () => {
    const queries = ['c', 'co', 'com', 'comp', 'compr', 'compress', 'p', 'pd', 'pdf', 'pdf t'];
    queries.push('pdf to', 'pdf to w', 'word', 'image', 'ocr', 'xyzzy', 'sign', 'redact', 'mrege');
    // Warm up the JIT once, as a page that has already searched would be.
    new SearchIndex(catalogue, 'en').search('warm');
    const t0 = performance.now();
    const index = new SearchIndex(catalogue, 'en');
    const built = performance.now() - t0;
    let worst = 0;
    for (const q of queries) {
      const t = performance.now();
      index.search(q, 24);
      worst = Math.max(worst, performance.now() - t);
    }
    // The budget is for the whole keystroke (search + render) in the browser, which the e2e
    // measures on the home page; the search itself must leave nearly all of it to rendering.
    expect(built).toBeLessThan(50);
    expect(worst).toBeLessThan(5);
  });
});
