/**
 * The typed `seo` prop of BaseLayout and the `<head>` metadata built from it (P1-29, PRD §6.7,
 * Development.md §4.3). Build time only (imports alternates.ts, which holds every slug map).
 *
 * Rules:
 * - An indexable page needs a `route` and a description. Its canonical URL and hreflang cluster are
 *   generated from the route, never written by hand: canonical = the page in its own locale; the
 *   cluster = the page in every public locale plus `x-default` (§ hreflangCluster).
 * - A `noindex` page gets `<meta name="robots" content="noindex">` and no canonical or hreflang: a
 *   canonical on a page that asks not to be indexed sends mixed signals, and a cluster member that is
 *   noindex breaks reciprocity. App routes, /dev/, 404s and pseudo-locale pages are noindex.
 * - `scripts/lib/seo.ts` checks the built HTML: canonicals, reciprocal clusters, JSON-LD.
 */
import { PUBLIC_LOCALES, SOURCE_LOCALE, type LocaleInfo } from '@anypdf/i18n';
import { pathFor } from './alternates.ts';
import type { JsonLd } from './jsonld.ts';
import { isIndexable, type RouteRef } from './routes.ts';
import { absoluteUrl } from './site-config.ts';

/**
 * Open Graph image (P1-30 generates them per page and locale, cached by content hash). Until then
 * pages have none and the Twitter card is `summary`.
 */
export interface OgImage {
  /** Site path of the image (`/og/en/merge-pdf.png`). */
  readonly path: string;
  readonly width: number;
  readonly height: number;
  /** Localised alt text. */
  readonly alt: string;
}

interface SeoCommon {
  /** The page's own title, without the site name: BaseLayout adds `common.site.titleTemplate`. */
  readonly title: string;
  /** JSON-LD objects from src/site/jsonld.ts, each rendered in its own script element. */
  readonly jsonLd?: readonly JsonLd[];
  /** Hook for P1-30. */
  readonly ogImage?: OgImage | undefined;
  /** Open Graph type: `website` unless the page is an article (guides, P1-31). */
  readonly ogType?: 'website' | 'article';
}

/** A page search engines may index: needs a description (PRD §6.7: ≤ 155 characters, P1-32 checks). */
export interface IndexableSeo extends SeoCommon {
  readonly description: string;
  readonly noindex?: false;
}

/** A page that must not be indexed. A description is optional. */
export interface NoindexSeo extends SeoCommon {
  readonly description?: string;
  readonly noindex: true;
}

export type Seo = IndexableSeo | NoindexSeo;

export interface AlternateLink {
  readonly hreflang: string;
  readonly href: string;
}

/** Everything SeoHead.astro renders. */
export interface HeadMeta {
  readonly title: string;
  readonly description: string | undefined;
  readonly noindex: boolean;
  readonly canonical: string | undefined;
  readonly alternates: readonly AlternateLink[];
  readonly og: {
    readonly type: 'website' | 'article';
    readonly url: string | undefined;
    readonly locale: string;
    readonly localeAlternates: readonly string[];
    readonly image: (OgImage & { readonly url: string }) | undefined;
  };
  readonly twitterCard: 'summary' | 'summary_large_image';
  readonly jsonLd: readonly JsonLd[];
}

/** The root page `/`: the language chooser, and the `x-default` of the home cluster (ADR-0008 §3.4). */
export const ROOT_PATH = '/';

/** Open Graph wants `ll_CC` (`pt_BR`); a script subtag has no OG form, so `zh-Hans` becomes `zh`. */
export function ogLocale(code: string): string {
  const [lang = code, ...rest] = code.split('-');
  const region = rest.find((p) => /^[A-Za-z]{2}$/.test(p));
  return region === undefined ? lang : `${lang}_${region.toUpperCase()}`;
}

const isPublic = (locale: LocaleInfo): boolean =>
  PUBLIC_LOCALES.some((l) => l.code === locale.code);

/**
 * The hreflang cluster of a page: the same page in every public locale (pseudo-locales never), plus
 * `x-default`. For the home page `x-default` is the root language chooser; for every other page it is
 * the English page, because the chooser is not a version of that page (ADR-0008 §6 question 3).
 */
export function hreflangCluster(route: RouteRef): AlternateLink[] {
  const links = PUBLIC_LOCALES.map((l) => ({
    hreflang: l.hreflang,
    href: absoluteUrl(pathFor(route, l)),
  }));
  const source = PUBLIC_LOCALES.find((l) => l.code === SOURCE_LOCALE);
  if (!source) throw new Error(`source locale ${SOURCE_LOCALE} is not public`);
  const xDefault = route.kind === 'home' ? ROOT_PATH : pathFor(route, source);
  return [...links, { hreflang: 'x-default', href: absoluteUrl(xDefault) }];
}

/** The site-name title (`common.site.titleTemplate`) is applied by the caller, which owns `t`. */
export function headMeta(args: {
  locale: LocaleInfo;
  route: RouteRef | undefined;
  seo: Seo;
  fullTitle: string;
}): HeadMeta {
  const { locale, route, seo, fullTitle } = args;
  // Pseudo-locale pages (e2e builds only) are never indexed: they are not in any cluster.
  const noindex = seo.noindex === true || !isPublic(locale);
  let canonical: string | undefined;
  let alternates: AlternateLink[] = [];
  if (!noindex) {
    if (route === undefined) throw new Error(`indexable page "${seo.title}" needs a route`);
    const path = pathFor(route, locale);
    if (!isIndexable(path))
      throw new Error(`${path} is an app or developer route: its seo prop must set noindex: true`);
    canonical = absoluteUrl(path);
    alternates = hreflangCluster(route);
  }
  return headFrom({ seo, fullTitle, noindex, canonical, alternates, locale });
}

/** Head metadata for the root language chooser `/`, which has no locale of its own. */
export function rootHeadMeta(args: {
  locale: LocaleInfo;
  seo: IndexableSeo;
  fullTitle: string;
}): HeadMeta {
  return headFrom({
    ...args,
    noindex: false,
    canonical: absoluteUrl(ROOT_PATH),
    alternates: hreflangCluster({ kind: 'home' }),
  });
}

function headFrom(args: {
  seo: Seo;
  fullTitle: string;
  noindex: boolean;
  canonical: string | undefined;
  alternates: AlternateLink[];
  locale: LocaleInfo;
}): HeadMeta {
  const { seo, fullTitle, noindex, canonical, alternates, locale } = args;
  const image = seo.ogImage && { ...seo.ogImage, url: absoluteUrl(seo.ogImage.path) };
  const own = ogLocale(locale.code);
  return {
    title: fullTitle,
    description: seo.description,
    noindex,
    canonical,
    alternates,
    og: {
      type: seo.ogType ?? 'website',
      url: canonical,
      locale: own,
      localeAlternates: noindex
        ? []
        : [...new Set(PUBLIC_LOCALES.map((l) => ogLocale(l.code)))].filter((l) => l !== own),
      image,
    },
    twitterCard: image ? 'summary_large_image' : 'summary',
    jsonLd: seo.jsonLd ?? [],
  };
}
