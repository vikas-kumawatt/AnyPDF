/**
 * Site-wide SEO settings (P1-29, PRD §6.7). Safe to import from Node scripts and astro.config.ts: no
 * Astro or Vite imports.
 */

/**
 * PLACEHOLDER (D-03): the production origin is not decided. `.invalid` is a reserved TLD (RFC 2606)
 * that can never resolve, so a build that ships with it is obviously wrong rather than silently
 * pointing at someone else's domain. Every absolute URL the site emits (canonical, hreflang, Open
 * Graph, JSON-LD, sitemaps, robots.txt, llms.txt) comes from this one value: change it here when the
 * domain is chosen. No trailing slash.
 */
export const SITE_ORIGIN = 'https://anypdf.invalid';

/** True while SITE_ORIGIN is still the placeholder; `scripts/seo.ts` warns on every build. */
export const SITE_ORIGIN_IS_PLACEHOLDER = SITE_ORIGIN.endsWith('.invalid');

/**
 * Whether the tools are free to use, which adds `offers` with price 0 to the WebApplication JSON-LD
 * (PRD §6.7). PRD §2 promises no limits beyond device memory; D-04 (monetisation) may add paid packs,
 * which would not change the core tools. Revisit when D-04 is decided.
 */
export const TOOLS_ARE_FREE: boolean = true;

/**
 * Site search URL for the WebSite `SearchAction` (PRD §6.7), as a template with
 * `{search_term_string}`. `undefined` until a search page exists: a SearchAction pointing at nothing
 * would be false structured data. Google stopped showing the sitelinks search box on 2024-11-21 and
 * ignores the markup without errors (Search Central blog, read 2026-12-18), so this is low priority.
 */
export const SITE_SEARCH_URL_TEMPLATE: string | undefined = undefined;

/** File name of the sitemap index at the site root (robots.txt points to it; scripts/seo.ts writes it). */
export const SITEMAP_INDEX = 'sitemap-index.xml';

/** Absolute URL for a site path (`/en/merge-pdf/`). */
export function absoluteUrl(path: string): string {
  return new URL(path, SITE_ORIGIN).href;
}
