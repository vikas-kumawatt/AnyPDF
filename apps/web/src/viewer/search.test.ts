import type { PageText, TextRun } from '@anypdf/engine-api';
import { describe, expect, it } from 'vitest';
import { buildIndex, findInPage, fold, normaliseQuery, runSeparators } from './search.ts';

/** A run with one 10 × 12 pt box per code point, starting at (x, y). */
function run(text: string, x: number, y: number, direction: TextRun['direction'] = 'ltr'): TextRun {
  const chars = Array.from(text, (_, i) => ({ x: x + i * 10, y, width: 10, height: 12 }));
  return {
    text,
    direction,
    box: { x, y, width: chars.length * 10, height: 12 },
    chars,
  };
}

function page(...runs: TextRun[]): PageText {
  return { text: runs.map((r) => r.text).join('\n'), runs };
}

describe('viewer search', () => {
  it('folds case, accents and compatibility forms', () => {
    expect(fold('Café ÉTÉ')).toBe('cafe ete');
    expect(fold('ﬁle')).toBe('file');
    expect(normaliseQuery('  Hello \n  World ')).toBe('hello world');
  });

  it('finds every match and maps it to character boxes', () => {
    const p = page(run('The cat sat', 0, 0), run('on the mat.', 0, 20));
    const matches = findInPage(p, buildIndex(p), 4, 'the');
    expect(matches).toHaveLength(2);
    expect(matches[0]).toEqual({ page: 4, rects: [{ x: 0, y: 0, width: 30, height: 12 }] });
    expect(matches[1]?.rects).toEqual([{ x: 30, y: 20, width: 30, height: 12 }]);
    expect(findInPage(p, buildIndex(p), 0, 'dog')).toEqual([]);
    expect(findInPage(p, buildIndex(p), 0, '')).toEqual([]);
  });

  it('matches a phrase across runs with one box per run', () => {
    const p = page(run('end of', 0, 0), run('line here', 0, 20));
    const [match] = findInPage(p, buildIndex(p), 0, normaliseQuery('of LINE'));
    expect(match?.rects).toEqual([
      { x: 40, y: 0, width: 20, height: 12 },
      { x: 0, y: 20, width: 40, height: 12 },
    ]);
  });

  it('keeps boxes right when folding changes the length', () => {
    const p = page(run('ﬀ é', 0, 0));
    const index = buildIndex(p);
    expect(index.text).toBe('ff e');
    // 'é' is the third code point (index 2).
    expect(findInPage(p, index, 0, 'e')[0]?.rects).toEqual([
      { x: 20, y: 0, width: 10, height: 12 },
    ]);
    expect(findInPage(p, index, 0, 'f')[0]?.rects).toEqual([{ x: 0, y: 0, width: 10, height: 12 }]);
  });

  it('finds right-to-left and CJK text', () => {
    const p = page(run('مرحبا بالعالم', 0, 0, 'rtl'), run('日本語のテキスト', 0, 20));
    expect(findInPage(p, buildIndex(p), 0, 'بالعالم')).toHaveLength(1);
    expect(findInPage(p, buildIndex(p), 0, 'テキスト')[0]?.rects).toEqual([
      { x: 40, y: 20, width: 40, height: 12 },
    ]);
  });

  it('separates runs by line breaks and spaces for copy', () => {
    const p = page(run('One', 0, 0), run('two', 40, 1), run('three ', 0, 20), run('four', 70, 20));
    expect(runSeparators(p)).toEqual(['', ' ', '\n', '']);
  });
});
