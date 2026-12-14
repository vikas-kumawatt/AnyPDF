/**
 * Light, dark and system themes (P1-02, PLAT-06, design.md §2.4).
 * - The theme is only a token mapping: <html data-theme="light|dark"> selects a block in
 *   @anypdf/tokens' tokens.css. Nothing else in the app reads the theme.
 * - `THEME_BOOT_SCRIPT` (src/site/theme-boot.js) is inlined at the top of <head> on every page by
 *   BaseLayout. It resolves "system" with prefers-color-scheme and sets data-theme before first paint,
 *   persists the choice in localStorage (THEME_STORAGE_KEY) and wires ThemeSwitcher's <select>.
 * - Without JavaScript the page has no data-theme and tokens.css follows prefers-color-scheme; the
 *   switch stays hidden (base.css) because it couldn't work.
 * - "Clear all data" (packages/storage clearAllData) clears localStorage, which resets to "system".
 */
import boot from './theme-boot.js?raw';
import { inlineBootScript } from './theme-script.ts';

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/** localStorage key; theme-boot.js has the same literal. Absent means "system". */
export const THEME_STORAGE_KEY = 'anypdf.theme';

/** The boot script as inlined in <head>: the same bytes on every page (one CSP hash). */
export const THEME_BOOT_SCRIPT = inlineBootScript(boot);
