/**
 * The two preferences every page reads before it renders, as islands see them (P1-02, P1-29, P1-18).
 * No `?raw` boot script here, so Settings can import it without carrying the inline scripts.
 * theme-boot.js and root-boot.js hold the same key literals; keep them in step.
 *
 * - Theme: `anypdf.theme` is "light" or "dark"; absent means "system".
 * - Language: `anypdf.locale` is a locale's URL segment; absent means "follow the browser" (`/`
 *   suggests from navigator.languages instead of redirecting).
 *
 * Both live in localStorage, never leave the device, and "Clear all data" removes them.
 */
export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/** localStorage key; theme-boot.js has the same literal. Absent means "system". */
export const THEME_STORAGE_KEY = 'anypdf.theme';

/** localStorage key; theme-boot.js and root-boot.js have the same literal. Value: a URL segment. */
export const LOCALE_STORAGE_KEY = 'anypdf.locale';

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** The saved language's URL segment, or undefined when the browser's languages are followed. */
export function readLocalePreference(): string | undefined {
  try {
    const value = storage()?.getItem(LOCALE_STORAGE_KEY);
    return value !== null && value !== undefined && /^[a-z0-9-]+$/.test(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Saves a language (its URL segment), or follows the browser again with `undefined`. False when
 * storage is blocked: the choice then lasts for this page only.
 */
export function writeLocalePreference(segment: string | undefined): boolean {
  try {
    const s = storage();
    if (s === undefined) return false;
    if (segment === undefined) s.removeItem(LOCALE_STORAGE_KEY);
    else s.setItem(LOCALE_STORAGE_KEY, segment);
    return true;
  } catch {
    return false;
  }
}

/** The theme preference the boot script applied to this page. */
export function currentThemePreference(): ThemePreference {
  const value = document.documentElement.getAttribute('data-theme-preference');
  return value === 'light' || value === 'dark' ? value : 'system';
}
