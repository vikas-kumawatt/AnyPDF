import type { LocaleSegment } from './locales.ts';

/**
 * URL builders for the routes in design.md §3. Every URL is locale-prefixed and ends in a slash
 * (ADR-0008 §3 point 1, astro.config.ts trailingSlash 'always').
 */

/** App-only routes: noindex pages that mount the TanStack Router shell (ADR-0001 §3 point 3). */
export const APP_ROUTES = ['workspace', 'viewer', 'workflows', 'settings'] as const;
export type AppRoute = (typeof APP_ROUTES)[number];

/** Static information pages (design.md §3). */
export const INFO_PAGES = ['privacy', 'about', 'faq', 'benchmarks', 'licenses'] as const;
export type InfoPage = (typeof INFO_PAGES)[number];

/** First path segments under /{locale}/ that are not tool slugs. A tool slug must never use one. */
export const RESERVED_SEGMENTS: readonly string[] = [
  'convert',
  'guides',
  'compare',
  ...APP_ROUTES,
  ...INFO_PAGES,
];

export const homePath = (locale: LocaleSegment): string => `/${locale}/`;
export const toolPath = (locale: LocaleSegment, slug: string): string => `/${locale}/${slug}/`;
export const convertPath = (locale: LocaleSegment, from: string, to: string): string =>
  `/${locale}/convert/${from}-to-${to}/`;
export const guidePath = (locale: LocaleSegment, slug: string): string =>
  `/${locale}/guides/${slug}/`;
export const comparePath = (locale: LocaleSegment, slug: string): string =>
  `/${locale}/compare/${slug}/`;
export const appPath = (locale: LocaleSegment, route: AppRoute): string => `/${locale}/${route}/`;
export const infoPath = (locale: LocaleSegment, page: InfoPage): string => `/${locale}/${page}/`;

/**
 * Developer pages: not localised, so they sit outside /{locale}/ under /dev/ (P1-26). They ship with the
 * site but are noindex (meta tag and an X-Robots-Tag rule in public/_headers) and never in a sitemap.
 * `dev` must never be a locale segment (routes.test.ts checks).
 */
export const DEV_PAGES = ['tokens'] as const;
export type DevPage = (typeof DEV_PAGES)[number];
export const DEV_PREFIX = '/dev/';
export const devPath = (page: DevPage): string => `${DEV_PREFIX}${page}/`;

/**
 * Whether a URL path may be indexed and listed in a sitemap. App-only routes and developer pages may
 * not (PRD §6.7). The sitemap and robots.txt generators (P1-29) must filter on this.
 */
export function isIndexable(path: string): boolean {
  if (path.startsWith(DEV_PREFIX)) return false;
  const [, , first] = path.split('/');
  return !(APP_ROUTES as readonly string[]).includes(first ?? '');
}
