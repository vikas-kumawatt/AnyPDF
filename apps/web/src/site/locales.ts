/**
 * TODO(P1-19): PLACEHOLDER. The real locale list is `packages/i18n/locales.json` (ADR-0008 §3 point 2,
 * architecture §6.11). This file only carries what routing needs until P1-19 lands; replace its
 * contents with an import of that file and keep the exported names.
 *
 * v1.0 locales (D-05). URL segments are lowercase (ADR-0008 §3 point 1); `lang` is the BCP 47 tag for
 * <html lang>. The segment ↔ tag mapping is provisional: P1-19 confirms it (ADR-0008 §6 question 2).
 */
export const LOCALES = [
  { segment: 'en', lang: 'en', dir: 'ltr' },
  { segment: 'es', lang: 'es', dir: 'ltr' },
  { segment: 'fr', lang: 'fr', dir: 'ltr' },
  { segment: 'de', lang: 'de', dir: 'ltr' },
  { segment: 'pt-br', lang: 'pt-BR', dir: 'ltr' },
  { segment: 'ar', lang: 'ar', dir: 'rtl' },
  { segment: 'hi', lang: 'hi', dir: 'ltr' },
  { segment: 'zh-hans', lang: 'zh-Hans', dir: 'ltr' },
  { segment: 'ja', lang: 'ja', dir: 'ltr' },
] as const;

export type Locale = (typeof LOCALES)[number];
export type LocaleSegment = Locale['segment'];

export const DEFAULT_LOCALE: LocaleSegment = 'en';

export function isLocaleSegment(value: string): value is LocaleSegment {
  return LOCALES.some((l) => l.segment === value);
}

export function getLocale(segment: string): Locale {
  const found = LOCALES.find((l) => l.segment === segment);
  if (!found) throw new Error(`Unknown locale segment: ${segment}`);
  return found;
}

/** `getStaticPaths()` helper for pages under `src/pages/[locale]/`. */
export function localeStaticPaths(): { params: { locale: LocaleSegment } }[] {
  return LOCALES.map((l) => ({ params: { locale: l.segment } }));
}
