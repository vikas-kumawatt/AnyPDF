/**
 * The saved language (P1-29, ADR-0008 §3 point 4): the locale segment of the last language link a
 * person picked (the header and footer switchers, or the root chooser), in localStorage. Written by
 * the delegated click listener in theme-boot.js, which runs on every page; read by root-boot.js,
 * which sends `/` to that locale. Nothing leaves the device, and "Clear all data" removes it with the
 * rest of localStorage. Settings → Language ("Follow browser" clears it) is P1-18.
 */
import boot from './root-boot.js?raw';
import { inlineBootScript } from './theme-script.ts';

/** localStorage key; theme-boot.js and root-boot.js have the same literal. Value: a URL segment. */
export const LOCALE_STORAGE_KEY = 'anypdf.locale';

/** The root page's inline script: same bytes on every build (one CSP hash). */
export const ROOT_BOOT_SCRIPT = inlineBootScript(boot);
