/**
 * WCAG 2.2 contrast over the semantic colour roles (P1-02 acceptance, design.md §2.5, ADR-0007 §3).
 * `CONTRAST_PAIRS` lists which foreground is drawn on which background and the ratio it needs; the
 * Vitest suite checks it against the token build in both themes, and `e2e/theme.spec.ts` checks the
 * values the built app actually resolves. P1-28's CI guards can reuse both.
 */

/** Text a user must read: WCAG 1.4.3, 4.5:1. */
export const BODY_TEXT = 4.5;
/** Large text (1.4.3) and UI component boundaries or focus indicators (1.4.11): 3:1. */
export const LARGE_OR_UI = 3;

export interface ContrastPair {
  /** Semantic colour role drawn on top (without the `color.` prefix). */
  fg: string;
  /** Semantic colour roles it may be drawn on. */
  on: readonly string[];
  min: number;
  why: string;
}

const SURFACES = ['bg', 'surface', 'surface-raised', 'surface-sunken'] as const;

export const CONTRAST_PAIRS: readonly ContrastPair[] = [
  {
    fg: 'text',
    on: [...SURFACES, 'action-subtle'],
    min: BODY_TEXT,
    why: 'primary text, also on secondary buttons and selected rows',
  },
  {
    fg: 'text-muted',
    on: [...SURFACES, 'action-subtle'],
    min: BODY_TEXT,
    why: 'secondary text',
  },
  { fg: 'text-subtle', on: SURFACES, min: LARGE_OR_UI, why: 'captions on large text only' },
  {
    fg: 'text-inverse',
    on: ['action', 'action-hover'],
    min: BODY_TEXT,
    why: 'primary button label, at rest and on hover',
  },
  {
    fg: 'border-strong',
    on: SURFACES,
    min: LARGE_OR_UI,
    why: 'input and drop-zone outlines identify the component',
  },
  { fg: 'focus-ring', on: SURFACES, min: LARGE_OR_UI, why: 'focus indicator' },
  {
    fg: 'action',
    on: SURFACES,
    min: LARGE_OR_UI,
    why: 'a primary button is identified by its fill',
  },
];

/**
 * Roles that are never the only thing that makes text or a control perceivable, so they have no
 * minimum: `border` draws dividers (decorative), `overlay-scrim` dims the page behind a dialog.
 */
export const EXEMPT_ROLES = ['border', 'overlay-scrim'] as const;

/** sRGB channels 0–255 from `#RGB`, `#RRGGBB`, or `rgb(r g b)` / `rgb(r, g, b)` (computed styles). */
export function parseColour(value: string): [number, number, number] {
  const v = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v)?.[1];
  if (hex) {
    const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/i.exec(v);
  if (rgb) {
    const alpha = rgb[4];
    if (alpha !== undefined && alpha !== '1' && alpha !== '100%') {
      throw new Error(`Contrast of a translucent colour depends on what is under it: ${v}`);
    }
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  }
  throw new Error(`Not an opaque sRGB colour: ${v}`);
}

/** WCAG 2.2 relative luminance. */
export function luminance(value: string): number {
  const [r, g, b] = parseColour(value).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.2 contrast ratio, 1–21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export interface ContrastResult {
  fg: string;
  bg: string;
  ratio: number;
  min: number;
}

/** Every pair in `CONTRAST_PAIRS`, measured with `colour(role)` (role without `color.`). */
export function measurePairs(colour: (role: string) => string): ContrastResult[] {
  return CONTRAST_PAIRS.flatMap((pair) =>
    pair.on.map((bg) => ({
      fg: pair.fg,
      bg,
      ratio: contrastRatio(colour(pair.fg), colour(bg)),
      min: pair.min,
    })),
  );
}

/** Readable failures, empty when every pair passes. */
export function failures(results: ContrastResult[]): string[] {
  return results
    .filter((r) => r.ratio < r.min)
    .map((r) => `${r.fg} on ${r.bg}: ${r.ratio.toFixed(2)}:1, needs ${String(r.min)}:1`);
}
