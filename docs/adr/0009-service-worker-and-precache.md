# ADR-0009: Service worker, precache scope and update flow

- **Status:** Accepted (2026-12-16)
- **Task:** P1-04 · **Related requirements:** PLAT-01 (PRD §6), PRD §6.1 (precache ≤ 6 MB), PRD §6.3 (privacy, clear all data) · **Related ADRs:** [ADR-0001](0001-astro-static-site-with-react-islands.md) (CSP, Trusted Types, public pages ship no script file), [ADR-0004](0004-opfs-first-file-storage.md) (clear-all keeps the precache), [ADR-0007](0007-design-tokens-monochrome-fonts.md) (fonts)
- **Decided by:** Claude, under the P1-04 ticket, which asked for the precache decision to be recorded ([still-open.md](../../still-open.md) item "The offline copy of the app is at its budget")

**Labels.** **Verified** means checked against a named source or test. **Inferred** means reasoned, not yet tested.

---

## 1. Context

Architecture §7 asks for a Workbox service worker that precaches "the app shell and the core engines, roughly ≤ 6 MB compressed", an update prompt, and offline use after the first load. When P1-04 started, `pnpm size` counted all of `dist/_astro` as the precache: 6,081 of 6,144 KiB gzip, of which 5.9 MiB were the 28 self-hosted font files, mostly the Chinese and Japanese slices from P1-27 (**Verified**, `pnpm size` on `main` at c914e9b, 2026-12-16). Precaching everything would download every script's fonts to every visitor, and the next change to the app would break the budget.

Three more constraints:

- **Public pages load no script file** ([Development.md §10](../../Development.md#10-performance-practices), `e2e/site.spec.ts`). Only small inline scripts allowed by CSP hash may run there. The first page a visitor opens is often a public page.
- **Production CSP** has `require-trusted-types-for 'script'`, so `navigator.serviceWorker.register()` needs a `TrustedScriptURL` ([still-open.md](../../still-open.md), from P1-06).
- **Clear all data** keeps caches whose names start with `anypdf-precache` and deletes every other cache ([ADR-0004 §6 question 1](0004-opfs-first-file-storage.md#6-open-questions)).

## 2. Options considered

### (a) Precache everything in `dist/_astro`
- Simple, and every script renders offline at once.
- 6 MiB on every first visit, almost all of it fonts most visitors never use; already at the budget. Rejected.

### (b) Per-locale precaches
- Each locale's pages and fonts in their own precache, chosen by the page that registers.
- Workbox's precache is one list per worker; several lists mean several workers or a custom precacher, and a user who switches language would download a second shell. Rejected as more machinery than the gain.

### (c) Precache the shared shell; cache pages and script fonts when used (chosen)
- One precache for every locale: the shell pages, the JS and CSS any page needs, and the Latin font slices. Everything locale- or page-specific is cached the first time it is used.

### Registration: (i) from the islands only, or (ii) from an inline script on every page (chosen)
- (i) keeps public pages script-free, but a visitor whose first page is public gets no offline app.
- (ii) adds one more inline script (one more CSP hash) to every page. Chosen: it is 0.5 KiB gzip, runs after `load`, and content still renders without it.

## 3. Decision

1. **Build.** `apps/web/scripts/postbuild.ts` bundles `apps/web/src/sw/sw.ts` with Vite into `dist/sw.js`: one classic script (IIFE), Workbox 7.4.1 modules (MIT) compiled in, no `importScripts`. The precache list is computed by `apps/web/scripts/lib/precache.ts` and injected as `self.__WB_MANIFEST`. We don't use `@vite-pwa/astro` or `workbox-build`: computing the list ourselves lets `pnpm size` measure exactly that list (point 6).
2. **Precache** (`anypdf-precache-<scope>`, Workbox `setCacheNameDetails({ prefix: 'anypdf', precache: 'precache' })`, so clear-all keeps it):
   - HTML: `/`, and for every built locale its home, the four app routes (workspace, viewer, workflows, settings) and the offline page;
   - the JavaScript (static and dynamic imports) and CSS of every page outside `/dev/`;
   - the Latin font slices only (`*-latin.*.woff2`, `*-latin-ext.*.woff2`);
   - the root icons, favicons and `manifest.webmanifest`.
   Content-hashed `_astro/` files have no revision; the others are revisioned by a hash of their content. The list is sorted, so `sw.js` changes only when the shell does. Query strings are ignored when matching it (`/en/viewer/?source=file` is the viewer).
   **Measured** on the production build (9 locales): 81 URLs, 880 KiB gzip with `sw.js`, of which fonts 254 KiB (**Verified**, `pnpm size`, 2026-12-16).
3. **Runtime caching** (deleted by clear-all, because which pages were opened is the user's own trace):
   - navigations: network first, kept in `anypdf-pages` (at most 200 entries);
   - other font slices (Arabic, Devanagari, CJK): cache first in `anypdf-fonts` (at most 60), filled the first time a page uses them;
   - on the first visit the worker is not in control yet, so once it is active the registration script sends it the page's URL and the fonts the page already loaded (`CACHE_URLS`), and it caches them through the same strategies. The first install calls `clientsClaim()`, so later requests from that page go through the worker too.
4. **Offline fallback.** A navigation that fails and isn't cached gets the precached `/{locale}/offline/` page of the URL's locale, or the default locale's. The page is noindex (meta tag, `_headers`, `isIndexable()`), and `offline` is a reserved slug segment.
5. **Registration and updates.**
   - `apps/web/src/site/pwa-boot.js` is inlined in `<head>` of every `BaseLayout` page (one CSP hash). After `load` it registers `/sw.js` with scope `/`, through a Trusted Types policy named `anypdf-sw` that only passes that URL. `pnpm size` allows it byte for byte, ≤ 1 KiB gzip.
   - A new worker waits. Pages with islands (app routes and tool pages) mount `PwaUpdate` (`client:idle`), which shows the `@anypdf/ui` toast "A new version of AnyPDF is ready." with a **Reload** action (new `action` option on `ToastOptions`). Reload waits until no job is running (`beginJob()` in `src/pwa/update.ts`), then sends `SKIP_WAITING` and reloads on `controllerchange`. Other tabs see the controller change and show the same notice instead of reloading.
   - Public pages have no script file, so they show no notice: there the new worker activates when every tab of the site is closed, which is the browser's default.
6. **Budget.** `pnpm size` sums the gzip size of every precached file plus `sw.js` against the 6 MiB budget (Development.md §10), and reports the fonts' share. `/dev/` pages are left out of the tool-island budget.
7. **Persistent storage.** `PwaUpdate` calls `requestPersistenceOnInstall()` from `packages/storage` at start-up, and, when the page runs as an installed app (`display-mode: standalone`) and persistence is not granted yet, asks once more: that covers an install made from a public page, where no module runs.
8. **Manifest.** `/manifest.webmanifest`, built by an Astro endpoint from the default locale's catalogue and the colour tokens: `id` and `scope` `/`, `start_url` `/`, `display: standalone`, icons (any, maskable, monochrome, SVG), `file_handlers` (PDF, images, Office and OpenDocument types) to the default locale's viewer, `share_target` (multipart POST to `/share-target/`, answered by the worker with a 303 to the viewer, because a static host can't take a POST), `launch_handler: navigate-new` (was `focus-existing` until P1-16, see §6). P1-16 opens the files: the app shell reads `launchQueue` on the viewer, and the worker keeps shared files in the `anypdf-share` cache until the viewer takes them (`src/intake/share.ts`). Pages also carry `<meta name="theme-color">` for light and dark from the tokens.

## 4. Consequences

**Good**
- The offline copy is 0.88 MiB instead of 6 MiB, and adding a script's fonts no longer moves the budget.
- `pnpm size` and the worker read the same list, so the budget can't drift from what is downloaded.
- Installability and offline use are tested in Chromium (`e2e/pwa.spec.ts`): Chromium reports no installability errors; with the server stopped, app routes in any locale, pages opened before (islands included) and the Arabic font load from cache, and an unopened page gets the offline page in its locale; a new `sw.js` shows the notice and Reload activates it; a share POST lands on the viewer. Lighthouse 11.7.1 (the last version with a PWA category) scores 100 on `/en/`, `/ar/workspace/` and `/zh-hans/merge-pdf/` (**Verified**, 2026-12-16, run by hand with the container's Chromium; not part of CI).

**Bad**
- **A page never opened online doesn't work offline**, tool pages included: it gets the offline page. Precaching every tool page in every locale would cost roughly 1,000 HTML files at v1.0 (**Inferred**).
- **Script fonts reach offline use only after a page has used them.** A visitor who installs from an English page and later opens a Japanese page offline sees system fonts (the fallback faces from ADR-0007 still apply).
- Every page carries a second inline script (0.5 KiB gzip) and one more CSP hash (six script hashes in the production build).
- Public pages can't show the update notice, so a visitor who only reads public pages gets the new version a session later.
- Precached HTML is served cache first, so a deploy reaches an open app once the new worker has installed and the user reloads (the point of the update notice).
- A single manifest in the default locale: the installed app's name and description are English, and `file_handlers`/`share_target` land on the English viewer; since P1-16 the viewer stores the files and moves to the language the person picked (`anypdf.locale`), when the storage is persistent.

## 5. Follow-ups
- **P1-08 / P1-07:** call `beginJob()` for every running job; add the core engines (`/engines/`) to `precacheEntries()` when the site serves them, and check the budget again.
- **P1-29:** `start_url` follows the root page decision (today `/` is the placeholder language list).
- **P1-05:** the Trusted Types policy names now in use include `anypdf-sw` (for a `trusted-types` directive).

## 6. Open questions
1. **Localised manifests.** One manifest per locale (`/{locale}/manifest.webmanifest` with a shared `id`) would give a localised app name and start URL. How Chromium treats several manifest URLs with one `id` is not checked (**Inferred** risk of update churn). Decide before P12-01 translates the UI.
2. **Precaching the current locale's tool pages.** Once tools exist, sending the current locale's tool URLs with `CACHE_URLS` would make every tool open offline at a cost of about 130 small HTML files per locale (**Inferred**). Decide with the first real tools (Phase 2).

## 6. Amendment (P1-16, 2026-12-22): `launch_handler` is `navigate-new`

With `focus-existing`, Chromium hands an "Open with" launch to the app window that is already open, whatever page it shows, and only that page's `launchQueue` consumer sees the files. Only the app routes and tool pages run script, and only the viewer is the launch's intended destination, so a file opened while the app showed the home page or a guide was lost, and on a tool page it would have joined that tool's files. `navigate-existing` would land on the viewer but replace a page that may hold a running job or unsaved work. `navigate-new` opens a window on the viewer for every launch: the file always opens, at the cost of one more window when the app is already open. Constant: `LAUNCH_CLIENT_MODE` in `src/pwa/config.ts`. Real "Open with" can't run in CI; the manual check is in still-open.md (**Inferred** until then).
