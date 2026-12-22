/**
 * AnyPDF service worker (P1-04, architecture §7, ADR-0009). Built by scripts/postbuild.ts into
 * dist/sw.js (one classic script, no importScripts), with the precache list from
 * scripts/lib/precache.ts injected as `self.__WB_MANIFEST`.
 *
 * - Precache (`anypdf-precache-…`): the app shell. Served cache first; a new deploy brings a new list.
 * - Pages the user opens: network first, kept in `anypdf-pages` for offline use.
 * - Script fonts (Arabic, Devanagari, CJK) aren't precached: cached on first use in `anypdf-fonts`.
 * - A navigation that fails offline and isn't cached gets the precached offline page of its locale.
 * - The page asks before a new version takes over (SKIP_WAITING after the user chooses "Reload").
 * - Shares (P1-16): the share target's POST is answered here; the files wait in their own cache
 *   until the viewer takes them (src/intake/share.ts).
 */
import { clientsClaim, setCacheNameDetails } from 'workbox-core';
import type { WorkboxPlugin } from 'workbox-core/types';
import { ExpirationPlugin } from 'workbox-expiration';
import {
  cleanupOutdatedCaches,
  getCacheKeyForURL,
  matchPrecache,
  precacheAndRoute,
  type PrecacheEntry,
} from 'workbox-precaching';
import { registerRoute, setCatchHandler } from 'workbox-routing';
import { CacheFirst, NetworkFirst, type Strategy } from 'workbox-strategies';
import {
  CACHE_PREFIX,
  FONTS_CACHE,
  FONTS_CACHE_MAX_ENTRIES,
  PAGES_CACHE,
  PAGES_CACHE_MAX_ENTRIES,
  PRECACHE_NAME,
  SHARE_TARGET_ACTION,
  SHARE_TARGET_FILES_FIELD,
  SW_MESSAGE,
  offlinePath,
} from '../pwa/config.ts';
import { SHARE_QUERY, keepShared } from '../intake/share.ts';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: (PrecacheEntry | string)[];
  /** Injected at build time (scripts/lib/sw-build.ts). */
  __ANYPDF_SW__: { defaultSegment: string; shareRedirect: string };
};

const CONFIG = self.__ANYPDF_SW__;

setCacheNameDetails({ prefix: CACHE_PREFIX, precache: PRECACHE_NAME });

// Query strings don't select a different file on a static host (/en/viewer/?source=file is the viewer).
precacheAndRoute(self.__WB_MANIFEST, { ignoreURLParametersMatching: [/.*/] });
cleanupOutdatedCaches();
// The first install takes control of open pages at once, so the fonts and pages they load next are
// cached. Later versions wait for the user (see the message handler).
clientsClaim();

/**
 * Workbox's ExpirationPlugin declares optional members that its WorkboxPlugin type marks as present
 * but undefined, which `exactOptionalPropertyTypes` rejects. Same object, narrower type.
 */
const expiration = (maxEntries: number): WorkboxPlugin =>
  new ExpirationPlugin({ maxEntries }) as unknown as WorkboxPlugin;

const pages = new NetworkFirst({
  cacheName: PAGES_CACHE,
  plugins: [expiration(PAGES_CACHE_MAX_ENTRIES)],
});
const fonts = new CacheFirst({
  cacheName: FONTS_CACHE,
  plugins: [expiration(FONTS_CACHE_MAX_ENTRIES)],
});

const sameOrigin = (url: URL): boolean => url.origin === self.location.origin;
const isFont = (url: URL): boolean =>
  sameOrigin(url) && /^\/_astro\/[^/]+\.woff2$/.test(url.pathname);

registerRoute(({ request, url }) => request.mode === 'navigate' && sameOrigin(url), pages);
registerRoute(({ url }) => isFont(url), fonts);

/**
 * The share target (P1-16): keeps the shared files (form field SHARE_TARGET_FILES_FIELD) as one batch
 * in the share cache and sends the page to the viewer with the batch id, which takes and removes
 * them. A share with no files (text or a link) lands on the empty viewer. Nothing leaves the device.
 */
async function share(request: Request): Promise<Response> {
  const target = new URL(CONFIG.shareRedirect, self.location.href);
  try {
    const form = await request.formData();
    const files = form
      .getAll(SHARE_TARGET_FILES_FIELD)
      .filter((v): v is File => typeof v !== 'string');
    const batch = await keepShared(
      self.caches,
      self.location.origin,
      files,
      crypto.randomUUID(),
      Date.now(),
    );
    if (batch !== undefined) target.searchParams.set(SHARE_QUERY, batch);
  } catch {
    // A body that isn't a form, or no space for the files: the viewer opens empty.
  }
  return Response.redirect(target.href, 303);
}

registerRoute(
  ({ url }) => sameOrigin(url) && url.pathname === SHARE_TARGET_ACTION,
  ({ request }) => share(request),
  'POST',
);

/** The offline page in the locale of the URL that failed (/{segment}/…), else the default locale's. */
async function offlineFallback(url: URL): Promise<Response> {
  const segment = url.pathname.split('/')[1] ?? '';
  const own = segment === '' ? undefined : await matchPrecache(offlinePath(segment));
  return own ?? (await matchPrecache(offlinePath(CONFIG.defaultSegment))) ?? Response.error();
}

setCatchHandler(async ({ request, url }) => {
  if (request.mode === 'navigate') return offlineFallback(url);
  return Response.error();
});

/** Caches a URL the page loaded before this worker controlled it, through the route it would use. */
async function cacheUrl(href: string, event: ExtendableMessageEvent): Promise<void> {
  const url = new URL(href, self.location.href);
  if (!sameOrigin(url) || getCacheKeyForURL(url.href)) return;
  let strategy: Strategy | undefined;
  if (isFont(url)) strategy = fonts;
  else if (url.pathname.endsWith('/')) strategy = pages;
  if (!strategy) return;
  try {
    await strategy.handle({
      event,
      request: new Request(url.href, { credentials: 'same-origin' }),
    });
  } catch {
    // Offline or gone: nothing to keep.
  }
}

self.addEventListener('message', (event) => {
  const data: unknown = event.data;
  if (typeof data !== 'object' || data === null) return;
  const { type, urls } = data as { type?: unknown; urls?: unknown };
  if (type === SW_MESSAGE.skipWaiting) {
    void self.skipWaiting();
  } else if (type === SW_MESSAGE.cacheUrls && Array.isArray(urls)) {
    const list = urls.filter((u): u is string => typeof u === 'string').slice(0, 100);
    event.waitUntil(Promise.all(list.map((u) => cacheUrl(u, event))));
  }
});
