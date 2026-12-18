import { describe, expect, it } from 'vitest';
import {
  pathOfFile,
  readPage,
  redirectRules,
  sitemaps,
  validateJsonLd,
  validateSite,
  type PageSeo,
} from './seo.ts';

const ORIGIN = 'https://example.invalid';
const rules = {
  origin: ORIGIN,
  isIndexable: (p: string) => !p.startsWith('/dev/') && !/^\/[^/]+\/workspace\//.test(p),
};

/** A minimal page with a cluster over `members` (paths keyed by hreflang). */
function page(
  path: string,
  lang: string,
  members: Record<string, string>,
  extra: Partial<PageSeo> = {},
): PageSeo {
  return {
    path,
    lang,
    noindex: false,
    description: 'd',
    canonical: `${ORIGIN}${path}`,
    alternates: Object.entries(members).map(([hreflang, p]) => ({
      hreflang,
      href: `${ORIGIN}${p}`,
    })),
    jsonLd: [],
    ...extra,
  };
}

const cluster = { en: '/en/a/', de: '/de/b/', 'x-default': '/en/a/' };

describe('pathOfFile', () => {
  it('maps dist files to site paths', () => {
    expect(pathOfFile('index.html')).toBe('/');
    expect(pathOfFile('en/merge-pdf/index.html')).toBe('/en/merge-pdf/');
    expect(pathOfFile('en/404.html')).toBe('/en/404.html');
  });
});

describe('readPage', () => {
  it('reads lang, robots, canonical, hreflang links and JSON-LD from <head>', () => {
    const html = `<!doctype html><html lang="de" dir="ltr"><head>
      <meta name="description" content="Ein &amp; zwei">
      <link rel="canonical" href="${ORIGIN}/de/b/">
      <link rel="alternate" hreflang="en" href="${ORIGIN}/en/a/">
      <link rel="alternate" hreflang="x-default" href="${ORIGIN}/en/a/">
      <link rel="icon" href="/favicon.svg">
      <script type="application/ld+json">{"a":1}</script>
      <script>boot()</script>
    </head><body><a rel="alternate" hreflang="fr" href="/fr/">x</a></body></html>`;
    const p = readPage('/de/b/', html);
    expect(p).toMatchObject({
      lang: 'de',
      noindex: false,
      description: 'Ein & zwei',
      canonical: `${ORIGIN}/de/b/`,
      jsonLd: ['{"a":1}'],
    });
    expect(p.alternates.map((a) => a.hreflang)).toEqual(['en', 'x-default']);
  });

  it('detects noindex', () => {
    expect(
      readPage('/x/', '<html><head><meta name="robots" content="noindex"></head></html>').noindex,
    ).toBe(true);
  });
});

describe('validateSite', () => {
  it('passes a reciprocal cluster', () => {
    const pages = [page('/en/a/', 'en', cluster), page('/de/b/', 'de', cluster)];
    expect(validateSite(pages, rules)).toEqual([]);
  });

  it('fails a cluster that is not reciprocal', () => {
    const pages = [
      page('/en/a/', 'en', cluster),
      page('/de/b/', 'de', { en: '/en/a/', de: '/de/b/', 'x-default': '/de/b/' }),
    ];
    expect(validateSite(pages, rules).join('\n')).toMatch(/not reciprocal/);
  });

  it('fails a link to a page that was not built, and a missing x-default', () => {
    const c = { en: '/en/a/', fr: '/fr/a/' };
    const problems = validateSite([page('/en/a/', 'en', c)], rules).join('\n');
    expect(problems).toMatch(/fr → .* is not a built page/);
    expect(problems).toMatch(/no x-default/);
  });

  it('fails a wrong canonical, a missing description and a mismatched hreflang', () => {
    const problems = validateSite(
      [
        page('/en/a/', 'de', cluster, { canonical: `${ORIGIN}/en/other/`, description: undefined }),
        page('/de/b/', 'de', cluster),
      ],
      rules,
    ).join('\n');
    expect(problems).toMatch(/canonical is/);
    expect(problems).toMatch(/no meta description/);
    expect(problems).toMatch(/hreflang en for itself, but <html lang="de">/);
  });

  it('requires noindex on app and developer routes, and no canonical or hreflang on noindex pages', () => {
    const problems = validateSite(
      [page('/en/workspace/', 'en', {}), page('/dev/ui/', 'en', cluster, { noindex: true })],
      rules,
    ).join('\n');
    expect(problems).toMatch(/\/en\/workspace\/: app or developer route without noindex/);
    expect(problems).toMatch(/\/dev\/ui\/: noindex page has a canonical/);
    expect(problems).toMatch(/\/dev\/ui\/: noindex page has hreflang/);
  });

  it('fails a cluster member that is noindex', () => {
    const pages = [
      page('/en/a/', 'en', cluster),
      page('/de/b/', 'de', {}, { noindex: true, canonical: undefined }),
    ];
    expect(validateSite(pages, rules).join('\n')).toMatch(/de → .* is noindex/);
  });
});

describe('validateJsonLd', () => {
  const ld = (o: object) => JSON.stringify({ '@context': 'https://schema.org', ...o });

  it('accepts each type the site emits', () => {
    const ok = [
      ld({
        '@type': 'WebApplication',
        name: 'n',
        description: 'd',
        url: `${ORIGIN}/en/a/`,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Any',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      }),
      ld({ '@type': 'Organization', name: 'n', url: `${ORIGIN}/`, logo: `${ORIGIN}/i.png` }),
      ld({ '@type': 'WebSite', name: 'n', url: `${ORIGIN}/en/` }),
      ld({
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${ORIGIN}/en/` },
        ],
      }),
      ld({
        '@type': 'FAQPage',
        mainEntity: [
          { '@type': 'Question', name: 'q', acceptedAnswer: { '@type': 'Answer', text: 'a' } },
        ],
      }),
      ld({ '@type': 'HowTo', name: 'n', step: [{ '@type': 'HowToStep', text: 't' }] }),
    ];
    for (const body of ok) expect(validateJsonLd(body, ORIGIN), body).toEqual([]);
  });

  it('rejects bad JSON, unknown types, missing properties and off-site URLs', () => {
    expect(validateJsonLd('{', ORIGIN)).toEqual(['not valid JSON']);
    expect(validateJsonLd(ld({ '@type': 'Product' }), ORIGIN).join()).toMatch(/unknown @type/);
    expect(
      validateJsonLd(ld({ '@type': 'WebSite', url: 'https://other.example/' }), ORIGIN).join(),
    ).toMatch(/no name.*absolute URL/);
    expect(
      validateJsonLd(
        ld({
          '@type': 'BreadcrumbList',
          itemListElement: [{ '@type': 'ListItem', position: 2, name: 'x', item: '/en/' }],
        }),
        ORIGIN,
      ).join(),
    ).toMatch(/position 2.*absolute URL/);
    expect(validateJsonLd(JSON.stringify({ '@type': 'WebSite' }), ORIGIN).join()).toMatch(
      /@context/,
    );
  });
});

describe('sitemaps', () => {
  it('writes one sitemap per locale and one for /, indexable pages only, and an index', () => {
    const pages = [
      page('/', 'en', {}),
      page('/en/a/', 'en', cluster),
      page('/de/b/', 'de', cluster),
      page('/de/workspace/', 'de', {}, { noindex: true }),
    ];
    const files = sitemaps(pages, ORIGIN, 'sitemap-index.xml');
    expect(files.map((f) => f.name)).toEqual([
      'sitemap-de.xml',
      'sitemap-en.xml',
      'sitemap-root.xml',
      'sitemap-index.xml',
    ]);
    const de = files[0]?.content ?? '';
    expect(de).toContain(`<loc>${ORIGIN}/de/b/</loc>`);
    expect(de).not.toContain('workspace');
    expect(de).not.toContain('lastmod');
    expect(files.at(-1)?.content).toContain(`<loc>${ORIGIN}/sitemap-root.xml</loc>`);
  });

  it('adds lastmod when the content gives one (P1-31 hook)', () => {
    const files = sitemaps([page('/en/a/', 'en', cluster)], ORIGIN, 'i.xml', () => '2026-12-01');
    expect(files[0]?.content).toContain('<lastmod>2026-12-01</lastmod>');
  });
});

describe('redirectRules', () => {
  const built = new Set(['/es/unir-pdf/', '/en/merge-pdf/']);

  it('writes one 301 rule per redirect', () => {
    const out = redirectRules([{ from: '/es/combinar-pdf/', to: '/es/unir-pdf/' }], built);
    expect(out).toEqual({ lines: ['/es/combinar-pdf/ /es/unir-pdf/ 301'], problems: [] });
  });

  it('rejects targets that are not built, sources that are, chains and bad paths', () => {
    const { problems } = redirectRules(
      [
        { from: '/es/a/', to: '/es/missing/' },
        { from: '/en/merge-pdf/', to: '/es/unir-pdf/' },
        { from: '/es/b/', to: '/es/c/' },
        { from: '/es/c/', to: '/es/unir-pdf/' },
        { from: '/ES/X', to: '/es/unir-pdf/' },
      ],
      built,
    );
    const text = problems.join('\n');
    expect(text).toMatch(/"to" is not a built page/);
    expect(text).toMatch(/"from" is a built page/);
    expect(text).toMatch(/chain/);
    expect(text).toMatch(/lowercase site path/);
  });
});
