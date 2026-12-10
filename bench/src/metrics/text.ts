/** Text metrics: character and word error rates (Levenshtein) and a reading-order score. */

/** Unicode NFC, unified whitespace, no soft hyphens or zero-width characters. Case is kept. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFC')
    .replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Edit distance between two sequences (insertions, deletions and substitutions cost 1).
 * Ukkonen's banded algorithm with a doubling band: O(n·d) for distance d, so near-identical long
 * texts are cheap. Pass `max` to stop early: the result is then min(distance, max + 1).
 */
export function levenshtein<T>(a: readonly T[], b: readonly T[], max = Infinity): number {
  if (a.length < b.length) return levenshtein(b, a, max);
  let start = 0;
  while (start < b.length && a[start] === b[start]) start++;
  let ea = a.length;
  let eb = b.length;
  while (eb > start && a[ea - 1] === b[eb - 1]) {
    ea--;
    eb--;
  }
  const x = a.slice(start, ea);
  const y = b.slice(start, eb);
  if (y.length === 0) return Math.min(x.length, max + 1);
  const limit = Math.min(x.length, max);
  for (let band = Math.max(1, x.length - y.length); ; band *= 2) {
    const k = Math.min(band, limit);
    const d = banded(x, y, k);
    if (d <= k || k >= limit) return Math.min(d, max + 1);
  }
}

/** Levenshtein restricted to |i − j| ≤ k; returns k + 1 when the distance is larger. */
function banded<T>(a: readonly T[], b: readonly T[], k: number): number {
  const INF = k + 1;
  const n = a.length;
  const m = b.length;
  if (n - m > k) return INF;
  let prev = new Array<number>(m + 1).fill(INF);
  let cur = new Array<number>(m + 1).fill(INF);
  for (let j = 0; j <= Math.min(m, k); j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    const lo = Math.max(1, i - k);
    const hi = Math.min(m, i + k);
    cur.fill(INF, Math.max(0, lo - 1), Math.min(m, hi + 1) + 1);
    cur[0] = i <= k ? i : INF;
    let rowMin = cur[0];
    for (let j = lo; j <= hi; j++) {
      const sub = (prev[j - 1] ?? INF) + (a[i - 1] === b[j - 1] ? 0 : 1);
      const v = Math.min((prev[j] ?? INF) + 1, (cur[j - 1] ?? INF) + 1, sub);
      cur[j] = v > INF ? INF : v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > k) return INF;
    [prev, cur] = [cur, prev];
  }
  return Math.min(prev[m] ?? INF, INF);
}

/** Unicode code points (the usual CER unit; grapheme clusters would hide combining-mark errors). */
const chars = (s: string) => Array.from(normalizeText(s));
const words = (s: string) => normalizeText(s).split(' ').filter(Boolean);

/** Character error rate: edits / reference length. 0 is perfect; can exceed 1. */
export function cer(reference: string, hypothesis: string): number {
  const r = chars(reference);
  const h = chars(hypothesis);
  return r.length === 0 ? (h.length === 0 ? 0 : 1) : levenshtein(r, h) / r.length;
}

/** Joined-text CER beyond this many characters only looks at the start (see pageCer). */
export const JOINED_LIMIT = 200_000;

/**
 * CER over pages: when both sides have the same page count, distances are summed page by page
 * (much faster on long documents, and a page swap counts as an error); otherwise the joined text,
 * truncated to JOINED_LIMIT characters on both sides.
 */
export function pageCer(reference: readonly string[], hypothesis: readonly string[]): number {
  if (reference.length !== hypothesis.length || reference.length < 2) {
    // Keeps scoring time bounded when a long document comes back with the wrong page count.
    const cap = (s: string) => (s.length > JOINED_LIMIT ? s.slice(0, JOINED_LIMIT) : s);
    return cer(cap(reference.join('\n')), cap(hypothesis.join('\n')));
  }
  let edits = 0;
  let total = 0;
  reference.forEach((r, i) => {
    const rc = chars(r);
    edits += levenshtein(rc, chars(hypothesis[i] ?? ''));
    total += rc.length;
  });
  return total === 0 ? (hypothesis.some((h) => normalizeText(h)) ? 1 : 0) : edits / total;
}

/** Word error rate: word edits / reference word count. */
export function wer(reference: string, hypothesis: string): number {
  const r = words(reference);
  const h = words(hypothesis);
  return r.length === 0 ? (h.length === 0 ? 0 : 1) : levenshtein(r, h) / r.length;
}

/**
 * Reading order: each reference line is located in the hypothesis; the score is the share of
 * consecutive located lines that appear in increasing position, times the share located.
 * 1 = every line found, in order. Lines shorter than 8 characters are ignored (too ambiguous).
 */
export function readingOrder(reference: string, hypothesis: string): number {
  const hyp = normalizeText(hypothesis);
  const lines = reference
    .split('\n')
    .map(normalizeText)
    .filter((l) => l.length >= 8);
  if (lines.length === 0) return 1;
  const pos: number[] = [];
  let from = 0;
  for (const l of lines) {
    let p = hyp.indexOf(l, from);
    if (p < 0) p = hyp.indexOf(l);
    if (p >= 0) {
      pos.push(p);
      from = p + l.length;
    }
  }
  if (pos.length < 2) return pos.length / lines.length;
  let ordered = 0;
  for (let i = 1; i < pos.length; i++) if ((pos[i] ?? 0) > (pos[i - 1] ?? 0)) ordered++;
  return (ordered / (pos.length - 1)) * (pos.length / lines.length);
}
