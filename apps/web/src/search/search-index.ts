/**
 * Instant search over a small, fixed list (P1-14 home search; shared with the command palette,
 * P1-15). Pure: no DOM, no storage, no network. Build one `SearchIndex` per page from the entries it
 * can show (tools with a published page, palette actions), then call `search()` on every keystroke.
 *
 * How it matches:
 * - Text is normalised once, at build time: lower case for the page's locale, Unicode
 *   compatibility form (NFKD), combining marks removed (so `fusionner` finds `Fusionnér`), and
 *   anything that is not a letter or a digit becomes a space.
 * - The query is normalised the same way and split into tokens. **Every token must match** the
 *   entry somewhere (AND), so `pdf merge` and `merge pdf` both find "Merge PDF".
 * - A token matches a field by word prefix (best), by substring (covers scripts written without
 *   spaces, such as Chinese and Japanese), or, for tokens of 4+ characters, by one typo
 *   (a single insertion, deletion, substitution or swap) against a word of the title.
 * - The title outweighs the keywords; a title that starts with the whole query comes first. Ties
 *   keep the order the entries were given in (the page's own order, such as category order).
 *
 * Cost: building normalises each string once. A search walks every entry's words: with the whole
 * PRD tool list (about 200 tools) it takes well under a millisecond in Node (`search-index.test.ts`
 * measures it against the 50 ms budget, phase.md P1-14). `limit` caps what a page renders, so the
 * render cost doesn't grow with the catalogue either.
 *
 * Limits: no stemming or synonyms (`compressing` finds `compress` by prefix, `shrink` doesn't find
 * `compress` unless an entry lists it as a keyword); one typo at most, and only in title words.
 */

export interface SearchEntry {
  /** Stable id (a tool ID, an action id). Returned untouched. */
  readonly id: string;
  /** What the entry is called on the page: matched first and weighted highest. */
  readonly title: string;
  /** Other words people may type: the slug, the English name, the category, a description. */
  readonly keywords?: readonly string[];
}

export interface SearchHit<E extends SearchEntry> {
  readonly entry: E;
  readonly score: number;
}

interface Indexed<E extends SearchEntry> {
  readonly entry: E;
  readonly order: number;
  /** Normalised title, and its words. */
  readonly title: string;
  readonly titleWords: readonly string[];
  /** Normalised keywords joined by spaces, and their words. */
  readonly keywords: string;
  readonly keywordWords: readonly string[];
}

const MARKS = /\p{M}+/gu;
const NOT_WORD = /[^\p{L}\p{N}]+/gu;

/** The form both entries and queries are compared in. */
export function normaliseSearchText(text: string, locale?: string): string {
  // Lower-case first: Turkish İ lower-cases to i only before NFKD splits off its dot.
  return text
    .toLocaleLowerCase(locale)
    .normalize('NFKD')
    .replace(MARKS, '')
    .replace(NOT_WORD, ' ')
    .trim();
}

function words(text: string): string[] {
  return text === '' ? [] : text.split(' ');
}

/** True if `a` and `b` differ by at most one edit (insert, delete, substitute, swap neighbours). */
export function withinOneEdit(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    // Substitution, or a swap of two neighbours.
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  // One insertion or deletion.
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

// Weights: a title word prefix beats a title substring beats keyword matches; a typo counts least.
const TITLE_PREFIX = 100;
const TITLE_SUBSTRING = 40;
const KEYWORD_PREFIX = 30;
const TITLE_TYPO = 20;
const KEYWORD_SUBSTRING = 10;
const WHOLE_TITLE_PREFIX = 50;
const MIN_TYPO_LENGTH = 4;

/** `token` is one edit away from the start of `word` (the person may still be typing it). */
function typoPrefix(word: string, token: string): boolean {
  const n = token.length;
  for (const len of [n - 1, n, n + 1]) {
    if (len <= word.length && withinOneEdit(word.slice(0, len), token)) return true;
  }
  return false;
}

function tokenScore(item: Indexed<SearchEntry>, token: string): number {
  if (item.titleWords.some((w) => w.startsWith(token))) return TITLE_PREFIX;
  if (item.title.includes(token)) return TITLE_SUBSTRING;
  if (item.keywordWords.some((w) => w.startsWith(token))) return KEYWORD_PREFIX;
  if (token.length >= MIN_TYPO_LENGTH && item.titleWords.some((w) => typoPrefix(w, token)))
    return TITLE_TYPO;
  if (item.keywords.includes(token)) return KEYWORD_SUBSTRING;
  return 0;
}

export class SearchIndex<E extends SearchEntry> {
  readonly #items: readonly Indexed<E>[];
  readonly #locale: string | undefined;

  /** `locale` is the page's language (lower-casing differs: Turkish İ/i). */
  constructor(entries: readonly E[], locale?: string) {
    this.#locale = locale;
    this.#items = entries.map((entry, order) => {
      const title = normaliseSearchText(entry.title, locale);
      const keywords = normaliseSearchText((entry.keywords ?? []).join(' '), locale);
      return {
        entry,
        order,
        title,
        titleWords: words(title),
        keywords,
        keywordWords: words(keywords),
      };
    });
  }

  get size(): number {
    return this.#items.length;
  }

  /**
   * Entries matching every token of `query`, best first, at most `limit`. An empty or blank query
   * returns nothing (the page shows its full list instead).
   */
  search(query: string, limit = Infinity): SearchHit<E>[] {
    const q = normaliseSearchText(query, this.#locale);
    const tokens = words(q);
    if (tokens.length === 0) return [];
    const hits: { entry: E; score: number; order: number }[] = [];
    for (const item of this.#items) {
      let score = 0;
      for (const token of tokens) {
        const s = tokenScore(item, token);
        if (s === 0) {
          score = 0;
          break;
        }
        score += s;
      }
      if (score === 0) continue;
      if (item.title.startsWith(q)) score += WHOLE_TITLE_PREFIX;
      hits.push({ entry: item.entry, score, order: item.order });
    }
    hits.sort((a, b) => b.score - a.score || a.order - b.order);
    return hits.slice(0, limit).map(({ entry, score }) => ({ entry, score }));
  }
}
