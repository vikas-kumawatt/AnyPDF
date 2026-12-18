import data from '../locales.json' with { type: 'json' };

/**
 * The locale registry (`locales.json`, ADR-0008 §3 point 2). Field meanings are documented in the
 * file's `$comment`. `validateLocales()` enforces the rules; `pnpm i18n:check` runs it.
 */
export type Direction = 'ltr' | 'rtl';
export type Wave = 'v1.0' | 'v1.1' | 'pseudo';
export type TranslationStatus = 'source' | 'complete' | 'pending' | 'generated';
export type SlugPolicy = 'localised' | 'english';

export interface LocaleInfo {
  /** BCP 47 tag: `<html lang>`, i18next language, `Intl` locale. */
  readonly code: string;
  /** `hreflang` value for P1-29's alternate links. */
  readonly hreflang: string;
  /** URL prefix: `code` in lowercase. */
  readonly segment: string;
  /** Name in the locale's own language and script. */
  readonly name: string;
  readonly englishName: string;
  readonly dir: Direction;
  /** ISO 15924 script code of the UI text. */
  readonly script: string;
  /**
   * Unicode numbering system (`Intl` `nu`, e.g. `latn`) for every number and date the UI prints.
   * Pinned because ICU defaults differ between Node (the build) and browsers, and a difference breaks
   * hydration. Use {@link formattingLocale}, never `code`, when creating an `Intl` formatter.
   */
  readonly numbering: string;
  readonly slugs: SlugPolicy;
  readonly wave: Wave;
  readonly translation: TranslationStatus;
}

interface LocalesFile {
  readonly sourceLocale: string;
  readonly locales: readonly LocaleInfo[];
}

const file = data as LocalesFile;

/** Every known locale, pseudo-locales included, in display order. */
export const LOCALES: readonly LocaleInfo[] = file.locales;

/** The source language. Every other locale falls back to it. */
export const SOURCE_LOCALE: string = file.sourceLocale;

/** Locales served on the public site (everything except the pseudo-locales). */
export const PUBLIC_LOCALES: readonly LocaleInfo[] = LOCALES.filter((l) => l.wave !== 'pseudo');

/** The pseudo-locales (`en-XA` long text, `ar-XB` right-to-left) used by visual and overflow tests. */
export const PSEUDO_LOCALES: readonly LocaleInfo[] = LOCALES.filter((l) => l.wave === 'pseudo');

export function findLocaleBySegment(segment: string): LocaleInfo | undefined {
  return LOCALES.find((l) => l.segment === segment);
}

export function findLocaleByCode(code: string): LocaleInfo | undefined {
  return LOCALES.find((l) => l.code === code);
}

export function getLocaleByCode(code: string): LocaleInfo {
  const found = findLocaleByCode(code);
  if (!found) throw new Error(`Unknown locale code: ${code}`);
  return found;
}

const formattingLocales = new Map<string, string>();

/**
 * The locale to give `Intl` (and intl-messageformat) for a locale code: the code with its pinned
 * numbering system, e.g. `ar` → `ar-u-nu-latn`, so the static HTML built in Node and the hydrated
 * island in any browser print the same digits. A code that isn't in the registry, or that already
 * names a numbering system, is returned as it is.
 */
export function formattingLocale(code: string): string {
  let result = formattingLocales.get(code);
  if (result === undefined) {
    const info = findLocaleByCode(code);
    const locale = new Intl.Locale(code);
    result =
      info === undefined || locale.numberingSystem !== undefined
        ? code
        : new Intl.Locale(code, { numberingSystem: info.numbering }).toString();
    formattingLocales.set(code, result);
  }
  return result;
}

const SEGMENT_PATTERN = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/;

/** Checks the registry's own rules. Returns a list of problems (empty when valid). */
export function validateLocales(locales: readonly LocaleInfo[], source: string): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const l of locales) {
    const where = `locales.json ${l.code}`;
    let canonical: string | undefined;
    try {
      canonical = Intl.getCanonicalLocales(l.code)[0];
    } catch {
      problems.push(`${where}: code is not a valid BCP 47 tag`);
    }
    if (canonical !== undefined && canonical !== l.code)
      problems.push(`${where}: code should be written ${canonical}`);
    if (l.segment !== l.code.toLowerCase())
      problems.push(`${where}: segment must be the code in lowercase (${l.code.toLowerCase()})`);
    if (!SEGMENT_PATTERN.test(l.segment)) problems.push(`${where}: segment has invalid characters`);
    if (l.hreflang !== l.code)
      problems.push(`${where}: hreflang must equal code (ADR-0008 §6 question 2)`);
    for (const key of new Set([l.code, l.segment])) {
      if (seen.has(key)) problems.push(`${where}: duplicate code or segment ${key}`);
      seen.add(key);
    }
    const dir: string = l.dir;
    if (dir !== 'ltr' && dir !== 'rtl') problems.push(`${where}: dir must be ltr or rtl`);
    if (!/^[A-Z][a-z]{3}$/.test(l.script)) problems.push(`${where}: script must be ISO 15924`);
    if (!Intl.supportedValuesOf('numberingSystem').includes(l.numbering))
      problems.push(`${where}: numbering must be an Intl numbering system (e.g. latn)`);
    if (l.name.trim() === '') problems.push(`${where}: name is empty`);
    if ((l.code === source) !== (l.translation === 'source'))
      problems.push(`${where}: only the source locale has translation "source"`);
    if ((l.wave === 'pseudo') !== (l.translation === 'generated'))
      problems.push(`${where}: pseudo-locales, and only they, have translation "generated"`);
    if (l.code === source && l.slugs !== 'localised')
      problems.push(`${where}: the source locale defines the slugs ("localised")`);
  }
  if (!locales.some((l) => l.code === source))
    problems.push(`locales.json: no entry for ${source}`);
  return problems;
}
