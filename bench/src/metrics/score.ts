/** Composite scores used by the PRD quality targets (PRD.md, "Quality targets"). */

/**
 * PDF→DOCX fidelity score, 0..1 (PRD target ≥ 0.90 on the office-like set). Weights are a
 * proposal for v0 and are versioned with the corpus; change them only with a memory.md entry.
 */
export const FIDELITY_WEIGHTS = { text: 0.4, order: 0.2, tables: 0.25, images: 0.15 } as const;

export interface FidelityParts {
  /** 1 − CER, clamped to 0..1. */
  text: number;
  /** readingOrder() score. */
  order: number;
  /** Mean table cell F1; undefined when the document has no tables. */
  tables?: number;
  /** Share of expected images present (capped at 1); undefined when there are none. */
  images?: number;
}

/** Weighted mean of the parts present (absent parts' weights are spread over the others). */
export function fidelity(p: FidelityParts): number {
  const parts: [number, number][] = [
    [FIDELITY_WEIGHTS.text, clamp01(p.text)],
    [FIDELITY_WEIGHTS.order, clamp01(p.order)],
  ];
  if (p.tables !== undefined) parts.push([FIDELITY_WEIGHTS.tables, clamp01(p.tables)]);
  if (p.images !== undefined) parts.push([FIDELITY_WEIGHTS.images, clamp01(p.images)]);
  const w = parts.reduce((a, [k]) => a + k, 0);
  return parts.reduce((a, [k, v]) => a + k * v, 0) / w;
}

export const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Output size / input size (lower is better); reduction = 1 − ratio. */
export function compressionRatio(
  inputBytes: number,
  outputBytes: number,
): { ratio: number; reduction: number } {
  const ratio = inputBytes > 0 ? outputBytes / inputBytes : 1;
  return { ratio, reduction: 1 - ratio };
}

/**
 * Redaction leakage: how many secret strings can still be found in the output bytes, as
 * Latin-1/UTF-8 text or UTF-16BE (the two ways PDF strings commonly store them). Text inside
 * compressed streams is not inflated here; adapters must return decompressed text too (see
 * harness tasks), because a leak inside a Flate stream is still a leak.
 */
export function leakage(secrets: readonly string[], haystacks: readonly string[]): string[] {
  return secrets.filter((s) => haystacks.some((h) => h.includes(s)));
}

/** Nearest-rank percentile of a list of numbers (p in 0..100). */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[i] ?? 0;
}
