/**
 * Page-range parsing for RangeInput (design.md §6): `1-5, 8, 10-`, `odd`, `even`, `last`, and `-3`
 * (from the first page). Keywords are localised; the English ones are always accepted too. Separators
 * are commas (also the Arabic `،`, the ideographic `、` and full-width `，`) or semicolons; dashes may
 * be `-`, `–`, `—`, `~` or `～`. Digits from other scripts (Arabic-Indic, Devanagari, full-width) count as digits.
 */
export interface RangeKeywords {
  odd: string;
  even: string;
  last: string;
}

export const ENGLISH_KEYWORDS: RangeKeywords = { odd: 'odd', even: 'even', last: 'last' };

export type RangeError =
  { kind: 'empty' } | { kind: 'invalid'; part: string } | { kind: 'outOfRange'; page: number };

export type RangeResult = { ok: true; pages: number[] } | { ok: false; error: RangeError };

/** Zero of each decimal-digit block we normalise (Unicode `Nd` runs start at these code points). */
const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966, 0x09e6, 0xff10];

function normaliseDigits(text: string): string {
  return text.replace(/\p{Nd}/gu, (ch) => {
    const cp = ch.codePointAt(0) ?? 0;
    const zero = DIGIT_ZEROS.find((z) => cp >= z && cp <= z + 9);
    return zero === undefined ? ch : String(cp - zero);
  });
}

/**
 * Parses `input` against a document of `count` pages. Pages come back sorted and without duplicates.
 * `last` stands for the page count; `10-` runs to the last page.
 */
export function parsePageRange(
  input: string,
  count: number,
  keywords: RangeKeywords = ENGLISH_KEYWORDS,
  locale = 'en',
): RangeResult {
  const fold = (s: string) => s.trim().toLocaleLowerCase(locale);
  const kw = (word: string, key: keyof RangeKeywords) =>
    word === fold(keywords[key]) || word === ENGLISH_KEYWORDS[key];
  const text = normaliseDigits(input);
  const parts = text
    .split(/[,،、，;]/u)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { ok: false, error: { kind: 'empty' } };

  const pages = new Set<number>();
  const page = (token: string, part: string): number | RangeError => {
    const word = fold(token);
    if (kw(word, 'last')) return count;
    if (!/^\d+$/.test(word)) return { kind: 'invalid', part };
    const n = Number(word);
    if (n < 1 || n > count) return { kind: 'outOfRange', page: n };
    return n;
  };

  for (const raw of parts) {
    const word = fold(raw);
    if (kw(word, 'odd') || kw(word, 'even')) {
      const start = kw(word, 'odd') ? 1 : 2;
      for (let n = start; n <= count; n += 2) pages.add(n);
      continue;
    }
    const m = /^(.*?)\s*[-–—~～]\s*(.*)$/u.exec(raw);
    if (!m) {
      const n = page(raw, raw);
      if (typeof n !== 'number') return { ok: false, error: n };
      pages.add(n);
      continue;
    }
    const [, a = '', b = ''] = m;
    const from = a ? page(a, raw) : 1;
    const to = b ? page(b, raw) : count;
    if (typeof from !== 'number') return { ok: false, error: from };
    if (typeof to !== 'number') return { ok: false, error: to };
    if (!a && !b) return { ok: false, error: { kind: 'invalid', part: raw } };
    const [lo, hi] = from <= to ? [from, to] : [to, from];
    for (let n = lo; n <= hi; n++) pages.add(n);
  }
  return { ok: true, pages: [...pages].sort((x, y) => x - y) };
}

/** Collapses sorted pages into runs: [1,2,3,5] → [[1,3],[5,5]]. */
export function toRuns(pages: readonly number[]): [number, number][] {
  const runs: [number, number][] = [];
  for (const p of pages) {
    const last = runs[runs.length - 1];
    if (last && p === last[1] + 1) last[1] = p;
    else runs.push([p, p]);
  }
  return runs;
}
