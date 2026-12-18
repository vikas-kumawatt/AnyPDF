/**
 * `Intl` helpers (Development.md §4.2). Every number, size, date, list and plural shown to people goes
 * through these, never through string concatenation. Formatters are cached per locale and options, and
 * get the locale's pinned numbering system (`formattingLocale`), so Node and every browser agree.
 */
import { formattingLocale } from './locales.ts';

const cache = new Map<string, unknown>();

function cached<T>(
  kind: string,
  locale: string,
  options: object | undefined,
  make: (locale: string) => T,
): T {
  const key = `${kind}|${locale}|${JSON.stringify(options ?? {})}`;
  let f = cache.get(key) as T | undefined;
  if (f === undefined) {
    f = make(formattingLocale(locale));
    cache.set(key, f);
  }
  return f;
}

export function numberFormat(
  locale: string,
  options?: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  return cached('number', locale, options, (l) => new Intl.NumberFormat(l, options));
}

export function formatNumber(
  locale: string,
  value: number | bigint,
  options?: Intl.NumberFormatOptions,
): string {
  return numberFormat(locale, options).format(value);
}

/** 0.42 → "42%" (or the locale's form). */
export function formatPercent(
  locale: string,
  ratio: number,
  options?: Intl.NumberFormatOptions,
): string {
  return numberFormat(locale, { style: 'percent', maximumFractionDigits: 0, ...options }).format(
    ratio,
  );
}

const BYTE_UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;

/**
 * File sizes in decimal (SI) units: 1 kB = 1,000 bytes, matching the unit names `Intl` prints
 * (kB, MB, GB). One fraction digit from kB up, none for bytes.
 */
export function formatBytes(locale: string, bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0)
    throw new RangeError(`Invalid byte count: ${String(bytes)}`);
  let exponent = bytes < 1000 ? 0 : Math.floor(Math.log10(bytes) / 3);
  exponent = Math.min(exponent, BYTE_UNITS.length - 1);
  let value = bytes / 1000 ** exponent;
  // 999,950 bytes rounds to "1,000 kB": move up a unit instead.
  if (exponent < BYTE_UNITS.length - 1 && Math.round(value * 10) / 10 >= 1000) {
    exponent++;
    value = bytes / 1000 ** exponent;
  }
  return numberFormat(locale, {
    style: 'unit',
    unit: BYTE_UNITS[exponent],
    unitDisplay: 'short',
    maximumFractionDigits: exponent === 0 ? 0 : 1,
  }).format(value);
}

export function formatDate(
  locale: string,
  date: Date | number,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string {
  return cached('date', locale, options, (l) => new Intl.DateTimeFormat(l, options)).format(date);
}

export function formatList(
  locale: string,
  items: readonly string[],
  options: Intl.ListFormatOptions = { type: 'conjunction', style: 'long' },
): string {
  return cached('list', locale, options, (l) => new Intl.ListFormat(l, options)).format(items);
}

export function formatRelativeTime(
  locale: string,
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  options: Intl.RelativeTimeFormatOptions = { numeric: 'auto' },
): string {
  return cached('relative', locale, options, (l) => new Intl.RelativeTimeFormat(l, options)).format(
    value,
    unit,
  );
}

/** The plural category (`one`, `few`, `other`…) of a number in a locale. */
export function pluralCategory(
  locale: string,
  n: number,
  type: Intl.PluralRuleType = 'cardinal',
): Intl.LDMLPluralRule {
  return cached('plural', locale, { type }, (l) => new Intl.PluralRules(l, { type })).select(n);
}

/** Every plural category a locale uses (for `i18n:check`). */
export function pluralCategories(
  locale: string,
  type: Intl.PluralRuleType = 'cardinal',
): Intl.LDMLPluralRule[] {
  return cached('plural', locale, { type }, (l) => new Intl.PluralRules(l, { type }))
    .resolvedOptions()
    .pluralCategories.slice();
}

/** Sorts strings by the locale's collation (e.g. tool names in a list). */
export function compareStrings(locale: string): (a: string, b: string) => number {
  return cached('collator', locale, undefined, (l) => new Intl.Collator(l)).compare;
}
