import { RESERVED_SEGMENTS as I18N_RESERVED } from '@anypdf/i18n/slugs';
import { OFFLINE_ROUTE } from '../pwa/config.ts';

/**
 * URL builders for the routes in design.md §3. Every URL is locale-prefixed and ends in a slash
 * (ADR-0008 §3 point 1, astro.config.ts trailingSlash 'always'). `locale` is the URL segment
 * (`LocaleInfo.segment`). Safe to import from islands: no catalogues or slug maps here; the
 * locale-aware `pathFor()` is in `alternates.ts`.
 */

/** App-only routes: noindex pages that mount the TanStack Router shell (ADR-0001 §3 point 3). */
export const APP_ROUTES = ['workspace', 'viewer', 'workflows', 'settings'] as const;
export type AppRoute = (typeof APP_ROUTES)[number];

/** Static information pages (design.md §3). */
export const INFO_PAGES = ['privacy', 'about', 'faq', 'benchmarks', 'licenses'] as const;
export type InfoPage = (typeof INFO_PAGES)[number];

/** First path segments under /{locale}/ that are not tool slugs; `i18n:check` rejects them as slugs. */
export const RESERVED_SEGMENTS: readonly string[] = I18N_RESERVED;

/** A page, independent of locale: what the language switcher (and P1-29's hreflang) maps across locales. */
export type RouteRef =
  | { readonly kind: 'home' }
  | { readonly kind: 'tool'; readonly toolId: string }
  | { readonly kind: 'convert'; readonly from: string; readonly to: string }
  | { readonly kind: 'guide'; readonly slug: string }
  | { readonly kind: 'compare'; readonly slug: string }
  | { readonly kind: 'app'; readonly route: AppRoute }
  | { readonly kind: 'info'; readonly page: InfoPage }
  | { readonly kind: 'notFound' };

export const homePath = (locale: string): string => `/${locale}/`;
export const toolPath = (locale: string, slug: string): string => `/${locale}/${slug}/`;
export const convertPath = (locale: string, from: string, to: string): string =>
  `/${locale}/convert/${from}-to-${to}/`;
/** Guide and comparison slugs are the English file names in every locale for now (still-open.md). */
export const guidePath = (locale: string, slug: string): string => `/${locale}/guides/${slug}/`;
export const comparePath = (locale: string, slug: string): string => `/${locale}/compare/${slug}/`;
export const appPath = (locale: string, route: AppRoute): string => `/${locale}/${route}/`;
export const infoPath = (locale: string, page: InfoPage): string => `/${locale}/${page}/`;

/** Every third-party licence and notice text in one file (ADR-0003 §7, P1-18): not localised. */
export const THIRD_PARTY_TEXT_PATH = '/third-party-licenses.txt';

/**
 * Developer pages: not localised, so they sit outside /{locale}/ under /dev/ (P1-26). They ship with the
 * site but are noindex (meta tag and an X-Robots-Tag rule in public/_headers) and never in a sitemap.
 * `dev` must never be a locale segment (routes.test.ts checks).
 */
export const DEV_PAGES = ['tokens', 'ui', 'packs', 'diagnostics'] as const;
export type DevPage = (typeof DEV_PAGES)[number];
export const DEV_PREFIX = '/dev/';
export const devPath = (page: DevPage): string => `${DEV_PREFIX}${page}/`;
/**
 * The component catalogue in one locale (P1-03): `/dev/ui/` in English, `/dev/ui/{segment}/` in every
 * other locale the build renders (the pseudo-locales `en-xa` and `ar-xb` included when they are built).
 */
export const devUiPath = (segment: string, source: string): string =>
  segment === source ? devPath('ui') : `${devPath('ui')}${segment}/`;

/** The offline fallback page the service worker serves (P1-04): noindex, like app routes. */
export const OFFLINE_SEGMENT = OFFLINE_ROUTE;

/**
 * Whether a URL path may be indexed and listed in a sitemap. App-only routes, the offline page and
 * developer pages may not (PRD §6.7). The sitemap and robots.txt generators (P1-29) must filter on this.
 */
export function isIndexable(path: string): boolean {
  if (path.startsWith(DEV_PREFIX)) return false;
  const [, , first] = path.split('/');
  return first !== OFFLINE_SEGMENT && !(APP_ROUTES as readonly string[]).includes(first ?? '');
}
