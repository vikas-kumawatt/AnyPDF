/**
 * Shared PWA constants (P1-04, ADR-0009): read by the service worker, the web app manifest, the inline
 * registration script's build, the offline page and `pnpm size`. No DOM or Node APIs here.
 */
import { PRECACHE_PREFIX } from '@anypdf/storage/constants';

/** Served at the site root, so its scope is the whole origin. `_headers` sends it `no-cache`. */
export const SW_URL = '/sw.js';
export const SW_SCOPE = '/';

/** The web app manifest, built by src/pages/manifest.webmanifest.ts. */
export const MANIFEST_URL = '/manifest.webmanifest';

/** Name of the Trusted Types policy that turns `SW_URL` into a `TrustedScriptURL` (production CSP). */
export const SW_TRUSTED_TYPES_POLICY = 'anypdf-sw';

/**
 * Workbox cache names. The precache becomes `anypdf-precache-<scope>`, so it starts with
 * `PRECACHE_PREFIX` and "clear all data" keeps it by default (ADR-0004 §6 question 1).
 * The runtime caches hold pages the user visited and the script fonts they needed: clear-all deletes them.
 */
export const CACHE_PREFIX = 'anypdf';
export const PRECACHE_NAME = 'precache';
export const PAGES_CACHE = 'anypdf-pages';
export const FONTS_CACHE = 'anypdf-fonts';
/** Upper bounds for the runtime caches (least recently used entries go first). */
export const PAGES_CACHE_MAX_ENTRIES = 200;
export const FONTS_CACHE_MAX_ENTRIES = 60;
/** What Workbox names the precache, minus its `-<scope>` suffix. Must equal `PRECACHE_PREFIX` (pwa.test.ts). */
export const PRECACHE_CACHE_PREFIX = `${CACHE_PREFIX}-${PRECACHE_NAME}`;
export { PRECACHE_PREFIX };

/** Per-locale page shown for a navigation that fails offline and isn't cached. */
export const OFFLINE_ROUTE = 'offline';
export const offlinePath = (segment: string): string => `/${segment}/${OFFLINE_ROUTE}/`;

/**
 * `share_target` posts here (multipart). Cloudflare Pages can't take a POST, so the service worker
 * answers it: it keeps the files until the viewer takes them (P1-16, src/intake/share.ts).
 */
export const SHARE_TARGET_ACTION = '/share-target/';
/** Form field the share target uses for files. */
export const SHARE_TARGET_FILES_FIELD = 'files';

/**
 * `launch_handler.client_mode`: every "Open with" opens its own window on the viewer (P1-16). With
 * `focus-existing` the launch went to whatever page the open window showed, where a tool page or a
 * guide has no use for it, and `navigate-existing` would replace a page that may hold unsaved work.
 */
export const LAUNCH_CLIENT_MODE = 'navigate-new';

/** Messages the pages send to the service worker. */
export const SW_MESSAGE = {
  /** Activate the waiting worker now (the user chose "Reload" on the update notice). */
  skipWaiting: 'SKIP_WAITING',
  /** Cache these same-origin URLs: the first page and the fonts it loaded before the worker took over. */
  cacheUrls: 'CACHE_URLS',
} as const;

/** File types the installed app offers to open (`file_handlers`, architecture §7). */
export const FILE_HANDLER_ACCEPT: Readonly<Record<string, readonly string[]>> = {
  'application/pdf': ['.pdf'],
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
  'image/gif': ['.gif'],
  'image/tiff': ['.tif', '.tiff'],
  'image/bmp': ['.bmp'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx'],
  'application/vnd.oasis.opendocument.text': ['.odt'],
  'application/vnd.oasis.opendocument.spreadsheet': ['.ods'],
  'application/vnd.oasis.opendocument.presentation': ['.odp'],
};

/**
 * Where an OS "Open with" (`file_handlers`) or a share lands: the viewer in the default locale, with
 * `source` saying how the file came. The app shell's intake reads `launchQueue` or the share there
 * (P1-16), and the viewer moves to the language the person picked, if any.
 */
export const launchPath = (segment: string, source: 'file' | 'share'): string =>
  `/${segment}/viewer/?source=${source}`;
