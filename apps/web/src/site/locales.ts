import {
  LOCALES,
  PSEUDO_LOCALES,
  PUBLIC_LOCALES,
  SOURCE_LOCALE,
  findLocaleBySegment,
  getLocaleByCode,
  type LocaleInfo,
} from '@anypdf/i18n';

/**
 * Locales for routing. The list itself is `packages/i18n/locales.json` (ADR-0008 §3 point 2); this
 * module only decides which of them the site builds. This file is safe to import from islands.
 */
export { LOCALES, type LocaleInfo };

export const DEFAULT_LOCALE: LocaleInfo = getLocaleByCode(SOURCE_LOCALE);

/**
 * True when the build includes the pseudo-locales `en-XA` and `ar-XB` (`ANYPDF_PSEUDO_LOCALES=1`).
 * The e2e build sets it (playwright.config.ts); production builds never do. Read at build time only:
 * in the browser it is always false.
 */
export function pseudoLocalesEnabled(): boolean {
  return typeof process !== 'undefined' && process.env['ANYPDF_PSEUDO_LOCALES'] === '1';
}

/** The locales this build renders pages for, in switcher order. */
export function siteLocales(): readonly LocaleInfo[] {
  return pseudoLocalesEnabled() ? [...PUBLIC_LOCALES, ...PSEUDO_LOCALES] : PUBLIC_LOCALES;
}

export function isLocaleSegment(value: string): boolean {
  return findLocaleBySegment(value) !== undefined;
}

export function getLocale(segment: string): LocaleInfo {
  const found = findLocaleBySegment(segment);
  if (!found) throw new Error(`Unknown locale segment: ${segment}`);
  return found;
}

/** `getStaticPaths()` helper for pages under `src/pages/[locale]/`: the locale is passed as a prop. */
export function localeStaticPaths(): {
  params: { locale: string };
  props: { locale: LocaleInfo };
}[] {
  return siteLocales().map((locale) => ({ params: { locale: locale.segment }, props: { locale } }));
}
