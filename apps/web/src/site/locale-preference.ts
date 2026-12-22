/**
 * The saved language (P1-29, ADR-0008 §3 point 4): the locale segment of the last language link a
 * person picked (the header and footer switchers, or the root chooser), in localStorage. Written by
 * the delegated click listener in theme-boot.js, which runs on every page; read by root-boot.js,
 * which sends `/` to that locale. Nothing leaves the device, and "Clear all data" removes it with the
 * rest of localStorage. Settings → Language (P1-18, src/app/settings/) shows and changes it; "Follow browser" clears it.
 */
import boot from './root-boot.js?raw';
import { inlineBootScript } from './theme-script.ts';

export { LOCALE_STORAGE_KEY } from './preferences.ts';

/** The root page's inline script: same bytes on every build (one CSP hash). */
export const ROOT_BOOT_SCRIPT = inlineBootScript(boot);
