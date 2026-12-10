/** Box metrics for OCR alignment. Boxes are [x0, y0, x1, y1] in one coordinate space. */
export type Box = readonly [number, number, number, number];

export function iou(a: Box, b: Box): number {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const area = (x: Box) => Math.max(0, x[2] - x[0]) * Math.max(0, x[3] - x[1]);
  const union = area(a) + area(b) - inter;
  return union <= 0 ? 0 : inter / union;
}

export interface BoxMatch {
  precision: number;
  recall: number;
  f1: number;
  /** Mean IoU over matched pairs (0 when none matched). */
  meanIoU: number;
  matched: number;
}

/**
 * Greedy one-to-one matching by IoU (best pairs first). A pair counts when IoU ≥ threshold and,
 * if both sides carry text, the texts are equal.
 */
export function matchBoxes(
  ref: readonly { box: Box; text?: string }[],
  hyp: readonly { box: Box; text?: string }[],
  threshold = 0.5,
): BoxMatch {
  const pairs: [number, number, number][] = [];
  ref.forEach((r, i) => {
    hyp.forEach((h, j) => {
      if (r.text !== undefined && h.text !== undefined && r.text !== h.text) return;
      const v = iou(r.box, h.box);
      if (v >= threshold) pairs.push([v, i, j]);
    });
  });
  pairs.sort((x, y) => y[0] - x[0]);
  const usedR = new Set<number>();
  const usedH = new Set<number>();
  let sum = 0;
  for (const [v, i, j] of pairs) {
    if (usedR.has(i) || usedH.has(j)) continue;
    usedR.add(i);
    usedH.add(j);
    sum += v;
  }
  const m = usedR.size;
  const precision = hyp.length ? m / hyp.length : ref.length ? 0 : 1;
  const recall = ref.length ? m / ref.length : 1;
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return { precision, recall, f1, meanIoU: m ? sum / m : 0, matched: m };
}
