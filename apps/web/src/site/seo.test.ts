import { PUBLIC_LOCALES, PSEUDO_LOCALES, getLocaleByCode } from '@anypdf/i18n';
import { describe, expect, it } from 'vitest';
import type { LocaleContent } from './content.ts';
import type { ToolContent } from './content-schema.ts';
import { robotsTxt, llmsTxt } from './crawl-files.ts';
import { organizationJsonLd, webApplicationJsonLd, webSiteJsonLd } from './jsonld.ts';
import { headMeta, hreflangCluster, ogLocale, rootHeadMeta } from './seo.ts';
import { SITE_ORIGIN } from './site-config.ts';

const en = getLocaleByCode('en');
const de = getLocaleByCode('de');
const url = (path: string) => `${SITE_ORIGIN}${path}`;

describe('hreflangCluster', () => {
  it('lists the page in every public locale, with localised slugs, plus x-default', () => {
    const cluster = hreflangCluster({ kind: 'tool', toolId: 'ORG-01' });
    expect(cluster).toHaveLength(PUBLIC_LOCALES.length + 1);
    expect(cluster).toContainEqual({ hreflang: 'de', href: url('/de/pdf-zusammenfuegen/') });
    expect(cluster).toContainEqual({ hreflang: 'es', href: url('/es/unir-pdf/') });
    expect(cluster).toContainEqual({ hreflang: 'pt-BR', href: url('/pt-br/merge-pdf/') });
    expect(cluster.at(-1)).toEqual({ hreflang: 'x-default', href: url('/en/merge-pdf/') });
  });

  it('never includes the pseudo-locales', () => {
    const langs = hreflangCluster({ kind: 'home' }).map((l) => l.hreflang);
    for (const pseudo of PSEUDO_LOCALES) expect(langs).not.toContain(pseudo.hreflang);
  });

  it('sends x-default of the home cluster to the root chooser', () => {
    expect(hreflangCluster({ kind: 'home' }).at(-1)).toEqual({
      hreflang: 'x-default',
      href: url('/'),
    });
  });

  it('is the same cluster from every member (reciprocal by construction)', () => {
    const route = { kind: 'info', page: 'privacy' } as const;
    const a = headMeta({
      locale: en,
      route,
      seo: { title: 't', description: 'd' },
      fullTitle: 't',
    });
    const b = headMeta({
      locale: de,
      route,
      seo: { title: 't', description: 'd' },
      fullTitle: 't',
    });
    expect(a.alternates).toEqual(b.alternates);
    expect(a.canonical).toBe(url('/en/privacy/'));
    expect(b.canonical).toBe(url('/de/privacy/'));
  });
});

describe('headMeta', () => {
  it('gives noindex pages no canonical and no hreflang', () => {
    const meta = headMeta({
      locale: en,
      route: { kind: 'app', route: 'workspace' },
      seo: { title: 'Workspace', noindex: true },
      fullTitle: 'Workspace · AnyPDF',
    });
    expect(meta.noindex).toBe(true);
    expect(meta.canonical).toBeUndefined();
    expect(meta.alternates).toEqual([]);
    expect(meta.og.localeAlternates).toEqual([]);
  });

  it('refuses an indexable app route or a page without a route', () => {
    expect(() =>
      headMeta({
        locale: en,
        route: { kind: 'app', route: 'settings' },
        seo: { title: 'S', description: 'd' },
        fullTitle: 'S',
      }),
    ).toThrow(/noindex: true/);
    expect(() =>
      headMeta({
        locale: en,
        route: undefined,
        seo: { title: 'X', description: 'd' },
        fullTitle: 'X',
      }),
    ).toThrow(/needs a route/);
  });

  it('makes pseudo-locale pages noindex', () => {
    const pseudo = PSEUDO_LOCALES[0];
    if (!pseudo) return;
    const meta = headMeta({
      locale: pseudo,
      route: { kind: 'home' },
      seo: { title: 'H', description: 'd' },
      fullTitle: 'H',
    });
    expect(meta.noindex).toBe(true);
  });

  it('switches the Twitter card when an OG image is given (P1-30 hook)', () => {
    const meta = headMeta({
      locale: en,
      route: { kind: 'home' },
      seo: {
        title: 'H',
        description: 'd',
        ogImage: { path: '/og/en/home.png', width: 1200, height: 630, alt: 'a' },
      },
      fullTitle: 'H',
    });
    expect(meta.twitterCard).toBe('summary_large_image');
    expect(meta.og.image?.url).toBe(url('/og/en/home.png'));
  });

  it('gives the root page a self canonical and the home cluster', () => {
    const meta = rootHeadMeta({
      locale: en,
      seo: { title: 'A', description: 'd' },
      fullTitle: 'A',
    });
    expect(meta.canonical).toBe(url('/'));
    expect(meta.alternates).toEqual(hreflangCluster({ kind: 'home' }));
  });
});

describe('ogLocale', () => {
  it('maps BCP 47 to the Open Graph ll_CC form', () => {
    expect(ogLocale('en')).toBe('en');
    expect(ogLocale('pt-BR')).toBe('pt_BR');
    expect(ogLocale('zh-Hans')).toBe('zh');
  });
});

describe('JSON-LD builders', () => {
  it('use absolute URLs on the site origin', () => {
    expect(organizationJsonLd('AnyPDF')).toMatchObject({
      '@type': 'Organization',
      url: url('/'),
      logo: url('/icon-512.png'),
    });
    expect(webSiteJsonLd('AnyPDF', '/de/', 'de')).toMatchObject({
      url: url('/de/'),
      inLanguage: 'de',
    });
    expect(
      webApplicationJsonLd({
        name: 'Merge PDF',
        description: 'd',
        path: '/en/merge-pdf/',
        inLanguage: 'en',
      }),
    ).toMatchObject({ url: url('/en/merge-pdf/'), offers: { price: '0' } });
  });

  it('add no SearchAction while the site has no search page', () => {
    expect(webSiteJsonLd('AnyPDF', '/')).not.toHaveProperty('potentialAction');
  });
});

describe('robots.txt and llms.txt', () => {
  it('robots.txt disallows /dev/ and every app route in every locale, and names the sitemap index', () => {
    const txt = robotsTxt(PUBLIC_LOCALES);
    expect(txt).toContain('Disallow: /dev/\n');
    for (const l of PUBLIC_LOCALES)
      for (const r of ['workspace', 'viewer', 'workflows', 'settings'])
        expect(txt).toContain(`Disallow: /${l.segment}/${r}/\n`);
    expect(txt).not.toMatch(/Disallow: \/\n/);
    expect(txt).toContain(`Sitemap: ${url('/sitemap-index.xml')}`);
  });

  it('llms.txt has a title, a summary and links to public pages only', () => {
    const merge = {
      tool: 'ORG-01',
      name: 'Merge PDF',
      lead: 'Combine PDFs.',
    } as unknown as ToolContent;
    const content: LocaleContent = {
      locale: en,
      tools: [{ key: 'ORG-01', entryId: 'en/ORG-01', data: merge, fallback: false }],
      formats: [],
      guides: [],
      faq: undefined,
      comparisons: [],
    };
    const txt = llmsTxt(content, PUBLIC_LOCALES);
    expect(txt.startsWith('# AnyPDF\n\n> ')).toBe(true);
    expect(txt).toContain(`- [Merge PDF](${url('/en/merge-pdf/')}): Combine PDFs.`);
    expect(txt).toContain(`(${url('/ja/')})`);
    expect(txt).not.toMatch(/workspace|settings|\/dev\//);
  });
});
