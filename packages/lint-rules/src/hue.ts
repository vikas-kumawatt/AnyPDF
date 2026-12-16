/**
 * Hue (monochrome) test (P1-28, ADR-0007 §3 points 4 and 6, design.md §2.5): every colour a UI token
 * resolves to, in every theme and locale, is a neutral grey (chroma ≈ 0), alpha allowed. Tokens
 * for user content (`output.*`, USER_CONTENT_TOKEN) are exempt: they are the defaults of the user's
 * own colour choices (annotation, watermark, text), not UI chrome.
 */
import { NAMED_COLOURS, USER_CONTENT_TOKEN } from './shared.ts';

/** Named colours whose sRGB channels are equal. Every other named colour has a hue. */
const NEUTRAL_NAMES = new Set([
  'black',
  'white',
  'gray',
  'grey',
  'silver',
  'gainsboro',
  'whitesmoke',
  'dimgray',
  'dimgrey',
  'darkgray',
  'darkgrey',
  'lightgray',
  'lightgrey',
]);

/** Largest channel spread (0–255) or chroma still counted as neutral: rounding only. */
const RGB_TOLERANCE = 1;
const CHROMA_TOLERANCE = 0.002;

export interface ColourLiteral {
  literal: string;
  neutral: boolean;
}

function numbers(args: string): number[] {
  return Array.from(args.matchAll(/[+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?%?/gi), (m) => {
    const v = m[0];
    return v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v);
  });
}

function neutralFunction(fn: string, args: string): boolean {
  const n = numbers(args.split('/')[0] ?? '');
  const [, b = 0, c = 0] = n;
  switch (fn) {
    case 'rgb':
    case 'rgba': {
      // rgb(r g b / a) or legacy rgba(r, g, b, a): the first three numbers, 0–255 or percentages.
      const channels = Array.from(
        (args.split('/')[0] ?? '').matchAll(/[+-]?(?:\d*\.)?\d+%?/g),
        (m) => (m[0].endsWith('%') ? Number(m[0].slice(0, -1)) * 2.55 : Number(m[0])),
      ).slice(0, 3);
      return Math.max(...channels) - Math.min(...channels) <= RGB_TOLERANCE;
    }
    case 'hsl':
    case 'hsla':
      // hsl(h s l): no saturation, or pure black or white.
      return b <= CHROMA_TOLERANCE || c <= 0 || c >= 1;
    case 'hwb':
      return b + c >= 1;
    case 'lab':
    case 'oklab':
      return Math.abs(b) <= CHROMA_TOLERANCE * 100 && Math.abs(c) <= CHROMA_TOLERANCE * 100;
    case 'lch':
      return b <= CHROMA_TOLERANCE * 100;
    case 'oklch':
      return b <= CHROMA_TOLERANCE;
    default:
      return false;
  }
}

/** Every colour literal in a CSS value, and whether it is a neutral grey. */
export function colourLiterals(value: string): ColourLiteral[] {
  const out: ColourLiteral[] = [];
  for (const m of value.matchAll(/(?<![\w-])#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![\w-])/gi)) {
    const hex = m[1] ?? '';
    const full = hex.length <= 4 ? hex.replace(/./g, (c) => c + c) : hex;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [
      number,
      number,
      number,
    ];
    out.push({ literal: m[0], neutral: Math.max(r, g, b) - Math.min(r, g, b) <= RGB_TOLERANCE });
  }
  for (const m of value.matchAll(
    /(?<![\w-])(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(([^()]*)\)/gi,
  )) {
    const fn = (m[1] ?? '').toLowerCase();
    const args = m[2] ?? '';
    // color(srgb r g b): channels 0–1.
    const neutral =
      fn === 'color'
        ? (() => {
            const [r = 0, g = 0, b = 0] = numbers(args.replace(/^\s*[\w-]+/, ''));
            return Math.max(r, g, b) - Math.min(r, g, b) <= CHROMA_TOLERANCE;
          })()
        : neutralFunction(fn, args);
    out.push({ literal: m[0], neutral });
  }
  for (const m of value.matchAll(/(?<![\w#-])[a-z]+(?![\w(-])/gi)) {
    const word = m[0].toLowerCase();
    if (NAMED_COLOURS.has(word)) out.push({ literal: m[0], neutral: NEUTRAL_NAMES.has(word) });
  }
  return out;
}

export type TokenSet = Record<string, string | number>;

/** `token: literal (where)` for every UI colour with a hue; empty when the UI is monochrome. */
export function hueFailures(sets: Record<string, TokenSet>): string[] {
  const bad: string[] = [];
  for (const [where, set] of Object.entries(sets)) {
    for (const [name, value] of Object.entries(set)) {
      if (typeof value !== 'string' || USER_CONTENT_TOKEN.test(name)) continue;
      for (const c of colourLiterals(value)) {
        if (!c.neutral) bad.push(`${name}: ${c.literal} (${where})`);
      }
    }
  }
  return bad;
}
