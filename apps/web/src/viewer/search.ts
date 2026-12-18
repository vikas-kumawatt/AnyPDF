/**
 * Find in the viewer (P1-17): text from PDFium's runs (ADR-0002 §3 point 2), matched without case
 * or accents, with each match mapped back to character boxes for highlighting. Pure, no DOM.
 *
 * A page is indexed once: each run's code points are folded (NFKD, combining marks dropped,
 * lower-cased) one by one, so every UTF-16 unit of the folded text knows the run and character it
 * came from, even where folding changes the length (`ß` stays, `İ` becomes two units). Whitespace
 * collapses to one space, and runs are joined by a space, so a phrase across a line break matches.
 */
import type { PageText, Rect } from '@anypdf/engine-api';

export interface SearchIndex {
  /** Folded text. */
  readonly text: string;
  /** For each UTF-16 unit of `text`: run index, or -1 for a joining space. */
  readonly runOf: Int32Array;
  /** For each UTF-16 unit of `text`: code point index within the run. */
  readonly charOf: Int32Array;
}

export interface SearchMatch {
  readonly page: number;
  /** Boxes in view-space points; more than one when the match spans runs. */
  readonly rects: readonly Rect[];
}

const COMBINING = /\p{M}/gu;
const SPACE = /\s/u;

/** Folds a string for matching: compatibility decomposition, no combining marks, lower case. */
export function fold(text: string): string {
  return text.normalize('NFKD').replace(COMBINING, '').toLowerCase();
}

/** A query folded the way the index is, with runs of whitespace collapsed and trimmed. */
export function normaliseQuery(query: string): string {
  return fold(query).replace(/\s+/gu, ' ').trim();
}

export function buildIndex(page: PageText): SearchIndex {
  let text = '';
  const runs: number[] = [];
  const chars: number[] = [];
  const push = (s: string, run: number, char: number): void => {
    text += s;
    for (let k = 0; k < s.length; k++) {
      runs.push(run);
      chars.push(char);
    }
  };
  page.runs.forEach((run, r) => {
    if (text !== '' && !text.endsWith(' ')) push(' ', -1, -1);
    let c = 0;
    for (const ch of run.text) {
      if (SPACE.test(ch)) {
        if (!text.endsWith(' ')) push(' ', r, c);
      } else {
        push(fold(ch), r, c);
      }
      c++;
    }
  });
  return { text, runOf: Int32Array.from(runs), charOf: Int32Array.from(chars) };
}

/** Every non-overlapping match of `query` (already normalised) on one page, in reading order. */
export function findInPage(
  page: PageText,
  index: SearchIndex,
  pageIndex: number,
  query: string,
): SearchMatch[] {
  const matches: SearchMatch[] = [];
  if (query === '') return matches;
  let from = 0;
  for (;;) {
    const at = index.text.indexOf(query, from);
    if (at < 0) break;
    const rects = matchRects(page, index, at, at + query.length);
    if (rects.length > 0) matches.push({ page: pageIndex, rects });
    from = at + query.length;
  }
  return matches;
}

/** One box per run touched by [start, end): the union of the boxes of its matched characters. */
function matchRects(page: PageText, index: SearchIndex, start: number, end: number): Rect[] {
  const byRun = new Map<number, { lo: number; hi: number }>();
  for (let i = start; i < end; i++) {
    const run = index.runOf[i] ?? -1;
    const char = index.charOf[i] ?? -1;
    if (run < 0 || char < 0) continue;
    const span = byRun.get(run);
    if (span === undefined) byRun.set(run, { lo: char, hi: char });
    else {
      span.lo = Math.min(span.lo, char);
      span.hi = Math.max(span.hi, char);
    }
  }
  const rects: Rect[] = [];
  for (const [r, { lo, hi }] of byRun) {
    const run = page.runs[r];
    if (run === undefined) continue;
    const boxes = run.chars?.slice(lo, hi + 1) ?? [run.box];
    const rect = union(boxes.filter((b) => b.width > 0 || b.height > 0));
    if (rect !== undefined) rects.push(rect);
  }
  return rects;
}

function union(rects: readonly Rect[]): Rect | undefined {
  if (rects.length === 0) return undefined;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.width);
    y1 = Math.max(y1, r.y + r.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * What goes between run `i - 1` and run `i` in the text layer, so selection and copy read as the
 * page does: a line break when the run starts a new line, a space between words on one line, and
 * nothing when the earlier run already ends in whitespace. Lines are told apart by the vertical
 * overlap of the boxes (less than half the smaller height means a new line).
 */
export function runSeparators(page: PageText): ('\n' | ' ' | '')[] {
  return page.runs.map((run, i) => {
    const before = page.runs[i - 1];
    if (before === undefined) return '';
    const top = Math.max(before.box.y, run.box.y);
    const bottom = Math.min(before.box.y + before.box.height, run.box.y + run.box.height);
    const overlap = bottom - top;
    const minHeight = Math.min(before.box.height, run.box.height);
    if (overlap < minHeight / 2) return '\n';
    return /\s$/u.test(before.text) ? '' : ' ';
  });
}
