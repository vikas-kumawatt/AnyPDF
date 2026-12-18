/**
 * JSON-LD builders for the site (P1-29, PRD §6.7). FAQPage, HowTo and BreadcrumbList come from
 * `@anypdf/ui/jsonld` (P1-03), next to the components whose visible content they must match; this
 * module adds the site-level types (WebApplication, Organization, WebSite) and re-exports the others,
 * so a page imports structured data from one place.
 *
 * Every builder returns a plain object with `@context`. BaseLayout renders each one in its own
 * `<script type="application/ld+json">` through `jsonLdScript()`, which escapes `<`. JSON data blocks
 * don't execute, so they need no CSP hash (scripts/lib/csp.ts `isExecutable`, ADR-0001).
 * `scripts/lib/seo.ts` validates every block in the built site.
 */
import type { JsonLd } from '@anypdf/ui/jsonld';
import { SITE_SEARCH_URL_TEMPLATE, TOOLS_ARE_FREE, absoluteUrl } from './site-config.ts';

export {
  breadcrumbJsonLd,
  faqJsonLd,
  howToJsonLd,
  jsonLdScript,
  type JsonLd,
} from '@anypdf/ui/jsonld';

const CONTEXT = 'https://schema.org';

/** The logo Organization markup points at: the 512 px app icon (placeholder brand, D-03). */
const LOGO_PATH = '/icon-512.png';

/** `Organization`: the publisher. One per site; on the root page and every locale home. */
export function organizationJsonLd(name: string): JsonLd {
  return {
    '@context': CONTEXT,
    '@type': 'Organization',
    name,
    url: absoluteUrl('/'),
    logo: absoluteUrl(LOGO_PATH),
  };
}

/**
 * `WebSite`: gives search engines the site name. `potentialAction` (SearchAction) only once a search
 * page exists (`SITE_SEARCH_URL_TEMPLATE`).
 */
export function webSiteJsonLd(name: string, homePath: string, inLanguage?: string): JsonLd {
  const data: JsonLd = {
    '@context': CONTEXT,
    '@type': 'WebSite',
    name,
    url: absoluteUrl(homePath),
  };
  if (inLanguage !== undefined) data['inLanguage'] = inLanguage;
  if (SITE_SEARCH_URL_TEMPLATE !== undefined) {
    data['potentialAction'] = {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: absoluteUrl(SITE_SEARCH_URL_TEMPLATE),
      },
      'query-input': 'required name=search_term_string',
    };
  }
  return data;
}

export interface WebApplicationInput {
  /** The tool's name, as in its H1. */
  readonly name: string;
  readonly description: string;
  /** Site path of the tool page. */
  readonly path: string;
  /** BCP 47 code of the page. */
  readonly inLanguage: string;
}

/**
 * `WebApplication` for a tool page. Runs in any modern browser, on the device (PRD §1), so
 * `operatingSystem` is "Any" and `browserRequirements` says what it needs.
 */
export function webApplicationJsonLd(input: WebApplicationInput): JsonLd {
  const data: JsonLd = {
    '@context': CONTEXT,
    '@type': 'WebApplication',
    name: input.name,
    description: input.description,
    url: absoluteUrl(input.path),
    inLanguage: input.inLanguage,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    browserRequirements: 'Requires JavaScript and WebAssembly.',
  };
  if (TOOLS_ARE_FREE) data['offers'] = { '@type': 'Offer', price: '0', priceCurrency: 'USD' };
  return data;
}
