/** Table structure metric: cell-level F1 over (row, column, normalised text) triples. */
import { normalizeText } from './text.ts';

export interface CellScore {
  precision: number;
  recall: number;
  f1: number;
}

const cells = (t: readonly (readonly string[])[]) => {
  const out = new Map<string, number>();
  t.forEach((row, r) => {
    row.forEach((c, k) => {
      const text = normalizeText(c);
      if (!text) return;
      const key = `${String(r)}\u0000${String(k)}\u0000${text}`;
      out.set(key, (out.get(key) ?? 0) + 1);
    });
  });
  return out;
};

/**
 * A hypothesis cell counts when the same text is at the same row and column. Empty cells are
 * ignored (merged cells are usually exported as one filled cell plus empty ones).
 */
export function cellF1(
  reference: readonly (readonly string[])[],
  hypothesis: readonly (readonly string[])[],
): CellScore {
  const r = cells(reference);
  const h = cells(hypothesis);
  let tp = 0;
  let nr = 0;
  let nh = 0;
  for (const v of r.values()) nr += v;
  for (const [k, v] of h) {
    nh += v;
    tp += Math.min(v, r.get(k) ?? 0);
  }
  const precision = nh ? tp / nh : nr ? 0 : 1;
  const recall = nr ? tp / nr : 1;
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return { precision, recall, f1 };
}
