import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Locale data for e2e, read from packages/i18n (locales.json and slugs/), so tests never keep their
 * own copy of the list.
 */
export interface E2ELocale {
  readonly code: string;
  readonly segment: string;
  readonly hreflang: string;
  readonly name: string;
  readonly dir: 'ltr' | 'rtl';
  readonly slugs: 'localised' | 'english';
  readonly wave: string;
}

const I18N = join(import.meta.dirname, '..', 'packages', 'i18n');

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

const all = (readJson(join(I18N, 'locales.json')) as { locales: E2ELocale[] }).locales;

/** The v1.0/v1.1 locales (the production build). */
export const publicLocales = (): E2ELocale[] => all.filter((l) => l.wave !== 'pseudo');

/** en-XA and ar-XB (the e2e build sets ANYPDF_PSEUDO_LOCALES=1). */
export const pseudoLocales = (): E2ELocale[] => all.filter((l) => l.wave === 'pseudo');

export const localeBySegment = (segment: string): E2ELocale => {
  const found = all.find((l) => l.segment === segment);
  if (!found) throw new Error(`no locale ${segment}`);
  return found;
};

const english = readJson(join(I18N, 'slugs', 'en.json')) as Record<string, string>;

/** A tool's slug in a locale (English unless the locale has its own). */
export function toolSlug(locale: E2ELocale, toolId: string): string {
  const file = join(I18N, 'slugs', `${locale.code}.json`);
  const own =
    locale.slugs === 'localised' && existsSync(file)
      ? (readJson(file) as Record<string, string>)
      : {};
  const slug = own[toolId] ?? english[toolId];
  if (!slug) throw new Error(`no slug for ${toolId}`);
  return slug;
}

export const TOOL_IDS = Object.keys(english);
