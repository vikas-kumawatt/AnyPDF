/** Helpers shared by the corpus sets. */
import type { FontKey } from '../fonts.ts';
import { FONT_FILES } from '../fonts.ts';
import type { Built, Spec, Truth } from '../types.ts';
import { DocBuilder, info, type FontHandle } from '../../gen/doc.ts';
import type { Dict, SaveOptions } from '../../gen/pdf.ts';
import { Rng } from '../../gen/util.ts';

export const FONT_LABEL: Record<FontKey, string> = {
  sans: 'Noto Sans',
  serif: 'Noto Serif',
  mono: 'Noto Sans Mono',
  arabic: 'Noto Sans Arabic',
  hebrew: 'Noto Sans Hebrew',
  devanagari: 'Noto Sans Devanagari',
  sc: 'Noto Sans SC',
  jp: 'Noto Sans JP',
  kr: 'Noto Sans KR',
};

export const fontContains = (keys: FontKey[]): string[] =>
  [...new Set(keys)].map(
    (k) =>
      `${FONT_LABEL[k]} subset (OFL-1.1, google/fonts ofl/${FONT_FILES[k].split('/')[0] ?? ''})`,
  );

export function gen(file: string): string {
  return `bench/src/corpus/sets/${file}`;
}

/** A PDF made with the DocBuilder; `fill` adds content and may return extra truth. */
export function pdf(
  rngSeed: string,
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- most fill callbacks return nothing
  fill: (b: DocBuilder, rng: Rng, use: (k: FontKey) => FontHandle) => Truth | undefined | void,
  save: Omit<SaveOptions, 'root' | 'info'> & {
    title?: string;
    pageTree?: 'flat' | 'deep';
    infoExtra?: Dict;
  } = {},
): Built {
  const b = new DocBuilder();
  const rng = new Rng(rngSeed);
  const used: FontKey[] = [];
  const handles = new Map<FontKey, FontHandle>();
  const use = (k: FontKey) => {
    let h = handles.get(k);
    if (!h) {
      h = b.embed(k);
      handles.set(k, h);
      used.push(k);
    }
    return h;
  };
  const extra = fill(b, rng, use) ?? {};
  const { title, infoExtra, ...rest } = save;
  const r = b.finish({ info: info(title ?? rngSeed, infoExtra), ...rest });
  const truth: Truth = { ...b.truth(), ...extra };
  return { bytes: r.bytes, truth, pages: b.pages.length, contains: fontContains(used) };
}

export type SpecList = Spec[];
