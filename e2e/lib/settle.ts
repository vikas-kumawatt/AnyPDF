import type { Page } from '@playwright/test';

export interface SettleOptions {
  /** Pass `false` in tests that run with `javaScriptEnabled: false` (the helper can't read it). */
  readonly javaScriptEnabled?: boolean;
}

/**
 * Waits until the page has finished the work it starts after its `load` event, so the test can
 * navigate away (`goto`, `reload`, a link) or read the page without that work still running.
 * Use it between back-to-back navigations instead of `waitForLoadState('networkidle')`.
 *
 * What a page of this site starts after `load`, and what is waited for:
 * 1. **The service worker's first install** (P1-04, src/site/pwa-boot.js): on the first page of a
 *    context, the worker registers after `load`, precaches the app shell (about 130 files) and then
 *    claims the page. When the page has a registration, this waits until a worker is active and
 *    controls the page; on later pages that is already true and costs nothing. With
 *    `serviceWorkers: 'block'` there is no registration and nothing to wait for.
 * 2. **Islands that hydrate after `load`**: a `client:idle` island (the "new version" notice on app
 *    and tool pages) loads its modules once the browser is idle, and app screens load theirs in
 *    the `client:only` shell. Astro removes an island's `ssr` attribute once it has hydrated, and
 *    by then every module it imports statically has loaded: this waits until no island has it.
 * 3. **Fonts the page lays out late** (text in a closed `<details>`, such as the language switcher,
 *    is shaped after `load` in WebKit, and a hydrated island can show new text): two animation
 *    frames, then `document.fonts.ready`.
 *
 * Why (memory.md 2026-12-22 "WebKit back-to-back navigation"):
 * - Playwright's WebKit can fail a `goto` that starts while the previous page is still doing this
 *   ("WebKit encountered an internal error", "Frame load interrupted", or a hang); in the probes
 *   the failures fell on the navigations made while the first page's worker was still installing.
 * - Firefox's `networkidle` can never arrive when the new worker claims the page while the page's
 *   own requests are in flight (seen once in 300 fresh loads, page controlled, every request
 *   reported finished). Network idle also waits at least 500 ms on every page, which made loops
 *   over many pages run out of their time budget under CI load.
 *
 * Pages with JavaScript disabled: pass `{ javaScriptEnabled: false }` (the helper can't tell):
 * requestAnimationFrame never fires there and Firefox can't evaluate at all, so only
 * `document.fonts.ready` is awaited, and nothing in Firefox. Non-Latin pages (`/ar/`, `/hi/`,
 * `/ja/`, `/zh-hans/`) request their fonts after `load` in WebKit, with scripts or without.
 *
 * - Firefox reports an error ("A ServiceWorker intercepted the request and encountered an
 *   unexpected error") for a module request the navigation cuts off, which `watchForProblems`
 *   catches (theme.spec.ts on this branch, leaving `/en/workspace/` while the notice hydrated).
 *
 * App screens keep loading after their shell hydrates (a lazy screen chunk, then storage): before
 * leaving an app route, or to use its screen, wait for the screen's own ready marker as well
 * (`[data-workspace="ready"]`, `[data-settings="ready"]`, `[data-viewer="empty"]`,
 * `[data-tool-id][data-state="ready"]`, …). The helper can't know which screen a page shows.
 */
export async function settle(page: Page, options: SettleOptions = {}): Promise<void> {
  // After a click that navigates, `toHaveURL` passes at commit: the page may not have loaded yet.
  await page.waitForLoadState('load');
  if (options.javaScriptEnabled === false) {
    // Without page scripts there is no service worker, and only fonts are left after `load`. WebKit
    // has already matched them when `goto` returns (`document.fonts.status` is "loading"), so
    // `document.fonts.ready` covers the late requests. requestAnimationFrame never fires here, and
    // Firefox can't evaluate at all; it has no navigation failure to avoid either.
    if (page.context().browser()?.browserType().name() === 'firefox') return;
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    return;
  }
  await page.evaluate(async () => {
    const container = navigator.serviceWorker as ServiceWorkerContainer | undefined;
    const registration = await container?.getRegistration();
    // A function, so the check after the awaits below reads the current value.
    const controlled = () => container?.controller != null;
    if (container !== undefined && registration !== undefined && !controlled()) {
      // The first install: follow the worker until it is active (or failed and was dropped), then
      // until it claims this page (src/sw/sw.ts calls clientsClaim() on the first install).
      const worker = registration.installing ?? registration.waiting ?? registration.active;
      if (worker !== null) {
        await new Promise<void>((resolve) => {
          const check = () => {
            if (worker.state === 'activated' || worker.state === 'redundant') resolve();
          };
          worker.addEventListener('statechange', check);
          check();
        });
        if (worker.state === 'activated' && !controlled()) {
          await new Promise<void>((resolve) => {
            container.addEventListener(
              'controllerchange',
              () => {
                resolve();
              },
              { once: true },
            );
          });
        }
      }
    }
    await new Promise<void>((resolve) => {
      const hydrated = () => document.querySelector('astro-island[ssr]') === null;
      if (hydrated()) {
        resolve();
        return;
      }
      const observer = new MutationObserver(() => {
        if (!hydrated()) return;
        observer.disconnect();
        resolve();
      });
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributeFilter: ['ssr'],
      });
    });
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    });
    await document.fonts.ready;
  });
}

/**
 * What each app screen shows once its lazy chunk has loaded and it has read storage. The viewer's
 * Suspense fallback is an `<h1 data-app-route="viewer">`, so `[data-app-route="viewer"]` alone
 * matches before the screen exists, and the page then still moves when the screen renders.
 */
const SCREEN_READY = {
  workspace: '[data-workspace="ready"]',
  viewer: '[data-viewer="empty"], [data-viewer="ready"]',
  workflows: 'section[data-app-route="workflows"] h1',
  settings: '[data-settings="ready"]',
} as const;

/**
 * Waits until an app route's screen is ready (see `SCREEN_READY`) and the page has settled: use
 * it after opening an app route, before using its screen or leaving it.
 */
export async function settleScreen(page: Page, route: keyof typeof SCREEN_READY): Promise<void> {
  await page.locator(SCREEN_READY[route]).first().waitFor();
  await settle(page);
}
