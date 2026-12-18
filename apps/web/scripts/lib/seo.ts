/**
 * SEO checks and generated files for the built site (P1-29, PRD §6.7), run by scripts/seo.ts after
 * `astro build`. Pure functions over HTML strings, so they are unit-tested (seo.test.ts).
 *
 * - `readPage()` pulls what matters for SEO out of one page: lang, robots, canonical, hreflang links
 *   and JSON-LD blocks.
 * - `validateSite()` checks every page: app and developer routes are noindex; every indexable page is
 *   self-canonical, has a description and a complete, reciprocal hreflang cluster with x-default;
 *   every JSON-LD block is valid for its type.
 * - `sitemaps()` writes one sitemap per locale (plus one for `/`) and the index, from the indexable
 *   pages themselves, so a page can't be built without being listed or listed without being built.
 * - `redirectRules()` turns packages/i18n/redirects.json into Cloudflare `_redirects` rules.
 *
 * P1-32's `seo:check` adds title and description lengths and uniqueness, orphan pages and links.
 */

export interface AlternateLink {
  readonly hreflang: string;
  readonly href: string;
}

export interface PageSeo {
  /** Site path: `/en/merge-pdf/`, `/`, or `/en/404.html` for a file that isn't an index page. */
  readonly path: string;
  readonly lang: string | undefined;
  readonly noindex: boolean;
  readonly description: string | undefined;
  readonly canonical: string | undefined;
  readonly alternates: readonly AlternateLink[];
  /** Raw bodies of `<script type="application/ld+json">`. */
  readonly jsonLd: readonly string[];
}

/** `en/merge-pdf/index.html` → `/en/merge-pdf/`; `index.html` → `/`; `en/404.html` → `/en/404.html`. */
export function pathOfFile(file: string): string {
  if (file === 'index.html') return '/';
  if (file.endsWith('/index.html')) return `/${file.slice(0, -'index.html'.length)}`;
  return `/${file}`;
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&lt;': '<',
  '&gt;': '>',
};
const decode = (s: string): string =>
  s.replace(/&(?:amp|quot|lt|gt|#39|#x27);/g, (e) => ENTITIES[e] ?? e);

/** Attributes of one opening tag. Names lower-cased, values entity-decoded. */
export function attributes(tag: string): Map<string, string> {
  const out = new Map<string, string>();
  const body = tag.replace(/^<[\w:-]+/, '').replace(/\/?>$/, '');
  for (const m of body.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    out.set((m[1] ?? '').toLowerCase(), decode(m[2] ?? m[3] ?? m[4] ?? ''));
  }
  return out;
}

const tags = (html: string, name: string): Map<string, string>[] =>
  [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => attributes(m[0]));

export function readPage(path: string, html: string): PageSeo {
  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? '';
  const htmlTag = tags(html, 'html')[0];
  const links = tags(head, 'link');
  const metas = tags(head, 'meta');
  const robots = metas.find((m) => m.get('name') === 'robots')?.get('content') ?? '';
  const jsonLd = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].flatMap((m) =>
    attributes(`<script ${m[1] ?? ''}>`).get('type') === 'application/ld+json' ? [m[2] ?? ''] : [],
  );
  return {
    path,
    lang: htmlTag?.get('lang'),
    noindex: /\bnoindex\b/i.test(robots),
    description: metas.find((m) => m.get('name') === 'description')?.get('content'),
    canonical: links.find((l) => l.get('rel') === 'canonical')?.get('href'),
    alternates: links
      .filter((l) => l.get('rel') === 'alternate' && l.has('hreflang'))
      .map((l) => ({ hreflang: l.get('hreflang') ?? '', href: l.get('href') ?? '' })),
    jsonLd,
  };
}

export interface SiteRules {
  readonly origin: string;
  /** From src/site/routes.ts: false for app routes and /dev/. */
  readonly isIndexable: (path: string) => boolean;
}

const clusterKey = (links: readonly AlternateLink[]): string =>
  links
    .map((l) => `${l.hreflang.toLowerCase()} ${l.href}`)
    .sort()
    .join('\n');

/** Every SEO problem in the built site; empty when it passes. */
export function validateSite(pages: readonly PageSeo[], rules: SiteRules): string[] {
  const problems: string[] = [];
  const byUrl = new Map(pages.map((p) => [new URL(p.path, rules.origin).href, p]));
  for (const page of pages) {
    const at = page.path;
    if (!rules.isIndexable(page.path) && !page.noindex)
      problems.push(`${at}: app or developer route without noindex`);
    if (page.noindex) {
      if (page.canonical !== undefined) problems.push(`${at}: noindex page has a canonical link`);
      if (page.alternates.length > 0) problems.push(`${at}: noindex page has hreflang links`);
    } else {
      problems.push(...validateIndexable(page, byUrl, rules));
    }
    page.jsonLd.forEach((body, i) => {
      for (const p of validateJsonLd(body, rules.origin))
        problems.push(`${at}: JSON-LD #${String(i + 1)}: ${p}`);
    });
  }
  return problems;
}

function validateIndexable(page: PageSeo, byUrl: Map<string, PageSeo>, rules: SiteRules): string[] {
  const at = page.path;
  const problems: string[] = [];
  const self = new URL(page.path, rules.origin).href;
  if (page.canonical !== self)
    problems.push(`${at}: canonical is ${String(page.canonical)}, expected ${self}`);
  if (!page.description) problems.push(`${at}: no meta description`);
  const cluster = page.alternates;
  if (cluster.length === 0) return [...problems, `${at}: no hreflang links`];
  const langs = cluster.map((l) => l.hreflang.toLowerCase());
  if (new Set(langs).size !== langs.length) problems.push(`${at}: duplicate hreflang values`);
  if (!langs.includes('x-default')) problems.push(`${at}: no x-default hreflang`);
  const own = cluster.find((l) => l.href === self);
  if (!own) problems.push(`${at}: its own URL is not in its hreflang cluster`);
  else if (own.hreflang !== 'x-default' && own.hreflang.toLowerCase() !== page.lang?.toLowerCase())
    problems.push(
      `${at}: hreflang ${own.hreflang} for itself, but <html lang="${String(page.lang)}">`,
    );
  const key = clusterKey(cluster);
  for (const link of cluster) {
    if (!link.href.startsWith(`${rules.origin}/`)) {
      problems.push(`${at}: hreflang ${link.hreflang} points off-site: ${link.href}`);
      continue;
    }
    const target = byUrl.get(link.href);
    if (!target)
      problems.push(`${at}: hreflang ${link.hreflang} → ${link.href} is not a built page`);
    else if (target.noindex)
      problems.push(`${at}: hreflang ${link.hreflang} → ${link.href} is noindex`);
    else if (clusterKey(target.alternates) !== key)
      problems.push(
        `${at}: hreflang ${link.hreflang} → ${target.path} is not reciprocal (its cluster differs)`,
      );
  }
  return problems;
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const nonEmptyString = (v: unknown): boolean => typeof v === 'string' && v.trim() !== '';

/**
 * The properties each type we emit must have, after Google's structured-data docs (Inferred
 * summary, not a schema.org validator): BreadcrumbList, FAQPage, HowTo, Organization, WebSite,
 * WebApplication. Unknown types fail, so a new type gets rules here first.
 */
export function validateJsonLd(body: string, origin: string): string[] {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return ['not valid JSON'];
  }
  if (!isObject(data)) return ['not a JSON object'];
  const problems: string[] = [];
  const need = (obj: Json, keys: string[], where: string) => {
    for (const k of keys) if (!nonEmptyString(obj[k])) problems.push(`${where} has no ${k}`);
  };
  const onSite = (v: unknown, where: string) => {
    if (typeof v !== 'string' || !(v === `${origin}/` || v.startsWith(`${origin}/`)))
      problems.push(`${where} must be an absolute URL on ${origin}: ${String(v)}`);
  };
  const list = (v: unknown, where: string): Json[] => {
    if (!Array.isArray(v) || v.length === 0) {
      problems.push(`${where} must be a non-empty list`);
      return [];
    }
    return v.filter((x): x is Json => {
      if (!isObject(x)) problems.push(`${where} has a non-object entry`);
      return isObject(x);
    });
  };
  if (data['@context'] !== 'https://schema.org')
    problems.push('@context must be https://schema.org');
  const type = data['@type'];
  switch (type) {
    case 'WebApplication':
      need(data, ['name', 'description', 'applicationCategory', 'operatingSystem'], type);
      onSite(data['url'], `${type}.url`);
      if (data['offers'] !== undefined) {
        const offers = data['offers'];
        if (!isObject(offers) || offers['@type'] !== 'Offer')
          problems.push(`${type}.offers must be an Offer`);
        else need(offers, ['price', 'priceCurrency'], `${type}.offers`);
      }
      break;
    case 'Organization':
      need(data, ['name'], type);
      onSite(data['url'], `${type}.url`);
      onSite(data['logo'], `${type}.logo`);
      break;
    case 'WebSite':
      need(data, ['name'], type);
      onSite(data['url'], `${type}.url`);
      break;
    case 'BreadcrumbList':
      list(data['itemListElement'], `${type}.itemListElement`).forEach((item, i) => {
        const where = `${type} item ${String(i + 1)}`;
        if (item['@type'] !== 'ListItem') problems.push(`${where} must be a ListItem`);
        if (item['position'] !== i + 1)
          problems.push(`${where} has position ${String(item['position'])}`);
        need(item, ['name'], where);
        onSite(item['item'], `${where}.item`);
      });
      break;
    case 'FAQPage':
      list(data['mainEntity'], `${type}.mainEntity`).forEach((q, i) => {
        const where = `${type} question ${String(i + 1)}`;
        if (q['@type'] !== 'Question') problems.push(`${where} must be a Question`);
        need(q, ['name'], where);
        const a = q['acceptedAnswer'];
        if (!isObject(a) || a['@type'] !== 'Answer') problems.push(`${where} has no Answer`);
        else need(a, ['text'], `${where} answer`);
      });
      break;
    case 'HowTo':
      need(data, ['name'], type);
      list(data['step'], `${type}.step`).forEach((s, i) => {
        const where = `${type} step ${String(i + 1)}`;
        if (s['@type'] !== 'HowToStep') problems.push(`${where} must be a HowToStep`);
        need(s, ['text'], where);
      });
      break;
    default:
      problems.push(`unknown @type ${JSON.stringify(type)}: add its rules to scripts/lib/seo.ts`);
  }
  return problems;
}

/** The sitemaps protocol allows 50,000 URLs per file (sitemaps.org). */
export const MAX_SITEMAP_URLS = 50_000;

const xml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface SitemapFile {
  readonly name: string;
  readonly content: string;
}

/**
 * One sitemap per locale (`sitemap-en.xml`, grouped by the first path segment), `sitemap-root.xml`
 * for `/`, and `sitemap-index.xml` listing them. Only indexable pages. `lastmod` is optional per
 * path: P1-31 supplies it from content changes; a build date would change on every deploy and teach
 * crawlers to ignore it.
 */
export function sitemaps(
  pages: readonly PageSeo[],
  origin: string,
  indexName: string,
  lastmod: (path: string) => string | undefined = () => undefined,
): SitemapFile[] {
  const groups = new Map<string, string[]>();
  for (const p of pages) {
    if (p.noindex) continue;
    const group = p.path === '/' ? 'root' : (p.path.split('/')[1] ?? 'root');
    groups.set(group, [...(groups.get(group) ?? []), p.path]);
  }
  const files: SitemapFile[] = [];
  for (const [group, paths] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    if (paths.length > MAX_SITEMAP_URLS)
      throw new Error(
        `sitemap-${group}.xml would have ${String(paths.length)} URLs (max ${String(MAX_SITEMAP_URLS)})`,
      );
    const urls = paths.sort().map((path) => {
      const mod = lastmod(path);
      const loc = `<loc>${xml(new URL(path, origin).href)}</loc>`;
      return `  <url>${loc}${mod === undefined ? '' : `<lastmod>${xml(mod)}</lastmod>`}</url>`;
    });
    files.push({
      name: `sitemap-${group}.xml`,
      content: [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...urls,
        '</urlset>',
        '',
      ].join('\n'),
    });
  }
  const index = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...files.map(
      (f) => `  <sitemap><loc>${xml(new URL(`/${f.name}`, origin).href)}</loc></sitemap>`,
    ),
    '</sitemapindex>',
    '',
  ].join('\n');
  return [...files, { name: indexName, content: index }];
}

export interface Redirect {
  readonly from: string;
  readonly to: string;
  /** 301 (default) or 308; slug renames are permanent (ADR-0008 §3 point 6). */
  readonly status?: 301 | 308;
  /** Why it exists, e.g. "ES slug for ORG-01 renamed in P1-33". Not written to _redirects. */
  readonly reason?: string;
}

/** Cloudflare Pages allows 2,000 static redirect rules (Inferred, ADR-0008 §4). */
export const MAX_STATIC_REDIRECTS = 2000;

const SITE_PATH = /^\/([a-z0-9-]+\/)*$/;

/**
 * Checks redirects.json against the built pages and returns the `_redirects` lines. Every `from` is a
 * slash-terminated path that is not itself a built page (it would never be reached); every `to` is a
 * built page; no chains, duplicates or loops; no splats or placeholders (static rules only).
 */
export function redirectRules(
  redirects: readonly Redirect[],
  builtPaths: ReadonlySet<string>,
): { lines: string[]; problems: string[] } {
  const problems: string[] = [];
  const froms = new Set<string>();
  for (const r of redirects) {
    const at = `redirect ${r.from} → ${r.to}`;
    for (const p of [r.from, r.to])
      if (!SITE_PATH.test(p))
        problems.push(`${at}: "${p}" must be a lowercase site path ending in /`);
    if (r.from === r.to) problems.push(`${at}: redirects to itself`);
    if (froms.has(r.from)) problems.push(`${at}: duplicate "from"`);
    froms.add(r.from);
    if (builtPaths.has(r.from))
      problems.push(`${at}: "from" is a built page, so the rule would hide it`);
    if (!builtPaths.has(r.to)) problems.push(`${at}: "to" is not a built page`);
    // redirects.json is not type-checked, so check the status at run time.
    const status: number | undefined = r.status;
    if (status !== undefined && status !== 301 && status !== 308)
      problems.push(`${at}: status must be 301 or 308`);
  }
  for (const r of redirects)
    if (froms.has(r.to))
      problems.push(`redirect ${r.from} → ${r.to}: chain, "${r.to}" is redirected too`);
  if (redirects.length > MAX_STATIC_REDIRECTS)
    problems.push(
      `${String(redirects.length)} redirects > Cloudflare's ${String(MAX_STATIC_REDIRECTS)} static rules`,
    );
  return { lines: redirects.map((r) => `${r.from} ${r.to} ${String(r.status ?? 301)}`), problems };
}
