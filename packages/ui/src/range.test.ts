import { describe, expect, it } from 'vitest';
import { parsePageRange, toRuns } from './range.ts';

const ok = (
  input: string,
  count = 12,
  kw?: Parameters<typeof parsePageRange>[2],
  locale?: string,
) => {
  const r = parsePageRange(input, count, kw, locale);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.pages;
};

describe('parsePageRange', () => {
  it('reads pages, ranges and open ranges', () => {
    expect(ok('1-5, 8, 10-')).toEqual([1, 2, 3, 4, 5, 8, 10, 11, 12]);
    expect(ok('-3')).toEqual([1, 2, 3]);
    expect(ok('5-3')).toEqual([3, 4, 5]);
    expect(ok(' 2 , 2 ,2 ')).toEqual([2]);
  });

  it('reads the keywords odd, even and last', () => {
    expect(ok('odd', 5)).toEqual([1, 3, 5]);
    expect(ok('even', 5)).toEqual([2, 4]);
    expect(ok('last', 5)).toEqual([5]);
    expect(ok('3-last', 5)).toEqual([3, 4, 5]);
  });

  it('accepts localised keywords and always the English ones', () => {
    const es = { odd: 'impares', even: 'pares', last: 'última' };
    expect(ok('impares', 4, es, 'es')).toEqual([1, 3]);
    expect(ok('Última', 4, es, 'es')).toEqual([4]);
    expect(ok('even', 4, es, 'es')).toEqual([2, 4]);
  });

  it('accepts other separators, dashes and digit scripts', () => {
    expect(ok('1–2، 4')).toEqual([1, 2, 4]);
    expect(ok('١-٣')).toEqual([1, 2, 3]);
    expect(ok('२, ४')).toEqual([2, 4]);
    expect(ok('１～２')).toEqual([1, 2]);
  });

  it('reports what is wrong', () => {
    expect(parsePageRange('', 3)).toEqual({ ok: false, error: { kind: 'empty' } });
    expect(parsePageRange(' , ', 3)).toEqual({ ok: false, error: { kind: 'empty' } });
    expect(parsePageRange('1, abc', 3)).toEqual({
      ok: false,
      error: { kind: 'invalid', part: 'abc' },
    });
    expect(parsePageRange('-', 3)).toEqual({ ok: false, error: { kind: 'invalid', part: '-' } });
    expect(parsePageRange('2-9', 3)).toEqual({ ok: false, error: { kind: 'outOfRange', page: 9 } });
    expect(parsePageRange('0', 3)).toEqual({ ok: false, error: { kind: 'outOfRange', page: 0 } });
  });
});

describe('toRuns', () => {
  it('collapses consecutive pages', () => {
    expect(toRuns([1, 2, 3, 5, 7, 8])).toEqual([
      [1, 3],
      [5, 5],
      [7, 8],
    ]);
    expect(toRuns([])).toEqual([]);
  });
});
