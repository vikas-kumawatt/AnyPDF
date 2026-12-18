/**
 * The service worker registration script (P1-04, src/site/pwa-boot.js), inlined in <head> of every page
 * by BaseLayout: the same bytes everywhere, so the CSP needs one more hash. Public pages load no script
 * file; this is the second of the two inline scripts they may carry (scripts/size.ts).
 */
import boot from './pwa-boot.js?raw';
import { inlineBootScript } from './theme-script.ts';

export const PWA_BOOT_SCRIPT = inlineBootScript(boot);
