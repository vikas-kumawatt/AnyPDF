import {
  TYPE,
  createLiteralElement,
  mapLiterals,
  parse,
  print,
  type MessageFormatElement,
} from './icu.ts';
import type { MessageTree } from './keys.ts';

/**
 * Pseudo-locales (design.md §9, Development.md §4.2), generated from English at load time so they
 * never go stale:
 * - `en-XA` (long): every letter accented, vowels doubled, and the message padded to at least 40%
 *   longer than English, inside `[` `]` so truncation is visible. Catches overflow and clipped text.
 * - `ar-XB` (rtl): every word wrapped in RIGHT-TO-LEFT OVERRIDE … POP DIRECTIONAL FORMATTING, so the
 *   Latin text reads mirrored in an `rtl` page. Catches physical left/right CSS and unflipped layouts.
 * ICU structure (arguments, plurals, selects, tags) is kept: only literal text changes.
 */
export type PseudoKind = 'long' | 'rtl';

// prettier-ignore
const ACCENTS: Readonly<Record<string, string>> = {
  a: 'à', b: 'ƀ', c: 'ç', d: 'ð', e: 'é', f: 'ƒ', g: 'ĝ', h: 'ĥ', i: 'î', j: 'ĵ', k: 'ķ', l: 'ļ', m: 'ṁ', n: 'ñ', o: 'ö', p: 'þ', q: 'ǫ', r: 'ŕ', s: 'š', t: 'ţ', u: 'û', v: 'ṽ', w: 'ŵ', x: 'ẋ', y: 'ý', z: 'ž', A: 'Å', B: 'ß', C: 'Ç', D: 'Ð', E: 'É', F: 'Ƒ', G: 'Ĝ', H: 'Ĥ', I: 'Î', J: 'Ĵ', K: 'Ķ', L: 'Ļ', M: 'Ṁ', N: 'Ñ', O: 'Ö', P: 'Þ', Q: 'Ǫ', R: 'Ŕ', S: 'Š', T: 'Ţ', U: 'Û', V: 'Ṽ', W: 'Ŵ', X: 'Ẋ', Y: 'Ý', Z: 'Ž',
};

const VOWELS = /[aeiouAEIOU]/;

/** At least this much longer than English (design.md §9: German runs 30–40% longer). */
export const PSEUDO_EXPANSION = 0.4;

function accent(text: string): string {
  let out = '';
  for (const ch of text) {
    const mapped = ACCENTS[ch] ?? ch;
    out += VOWELS.test(ch) ? mapped + mapped : mapped;
  }
  return out;
}

const RLO = '‮';
const PDF = '‬';

function codePoints(text: string): number {
  let n = 0;
  for (const char of text) if (char) n++;
  return n;
}

function literalLength(ast: readonly MessageFormatElement[]): number {
  let n = 0;
  for (const el of ast) {
    if (el.type === TYPE.literal) n += codePoints(el.value);
    else if (el.type === TYPE.tag) n += literalLength(el.children);
    // Arguments count as a short word; plural/select branches are measured on their own.
    else n += 4;
  }
  return n;
}

function pad(ast: MessageFormatElement[], original: number): MessageFormatElement[] {
  const grown = literalLength(ast);
  const wanted = Math.ceil(original * (1 + PSEUDO_EXPANSION));
  // Two characters are taken by the brackets below.
  const missing = wanted - grown - 2;
  const padding = missing > 1 ? ` ${'·'.repeat(missing - 1)}` : '';
  return [createLiteralElement('['), ...ast, createLiteralElement(`${padding}]`)];
}

/** Pseudo-localises one ICU message. */
export function pseudoMessage(message: string, kind: PseudoKind): string {
  const ast = parse(message);
  if (kind === 'rtl') {
    return print(mapLiterals(ast, (text) => text.replace(/\S+/g, (w) => `${RLO}${w}${PDF}`)));
  }
  return print(pad(mapLiterals(ast, accent), literalLength(ast)));
}

/** Pseudo-localises a whole message tree. */
export function pseudoTree(tree: MessageTree, kind: PseudoKind): MessageTree {
  const out: Record<string, string | MessageTree> = {};
  for (const [k, v] of Object.entries(tree))
    out[k] = typeof v === 'string' ? pseudoMessage(v, kind) : pseudoTree(v, kind);
  return out;
}

/** Which pseudo transform a locale code uses, if any. */
export function pseudoKindOf(code: string): PseudoKind | undefined {
  if (code === 'en-XA') return 'long';
  if (code === 'ar-XB') return 'rtl';
  return undefined;
}
