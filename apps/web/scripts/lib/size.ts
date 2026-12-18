import { posix } from 'node:path';

/**
 * Size-budget helpers (Development.md §10, PRD §6.1). Pure functions over built files so they can be
 * unit-tested; scripts/size.ts applies them to dist/.
 */

export const KiB = 1024;

export const BUDGETS = {
  /** Public pages without an island: no JavaScript at all ("0 KB of JS to render content"). */
  publicPageJs: 0,
  /**
   * The one inline script a public page may carry: the theme boot script (P1-02), which sets
   * data-theme before first paint. Content renders without it (e2e/theme.spec.ts, JavaScript off).
   */
  themeBootScriptGzip: 1 * KiB,
  /** The other one: the service worker registration (P1-04, src/site/pwa-boot.js). */
  pwaBootScriptGzip: 1 * KiB,
  /** Tool island, before engines load. */
  toolIslandGzip: 150 * KiB,
  /** App-only routes (TanStack Router shell). */
  appRouteGzip: 350 * KiB,
  /** The offline copy: the service worker's precache list (scripts/lib/precache.ts) plus sw.js. */
  precacheGzip: 6 * 1024 * KiB,
  /** Cloudflare Pages serves no file over 25 MiB (memory.md quick rule 4). */
  servedFileBytes: 25 * 1024 * KiB,
  preloadedFontsPerPage: 2,
  preloadedFontBytes: 60 * KiB,
} as const;

const ATTR = (name: string) => new RegExp(`\\s${name}\\s*=\\s*"([^"]+)"`, 'gi');

/** Same-origin JS the page loads before or during hydration: module scripts and island URLs. */
export function pageJsEntries(html: string): string[] {
  const urls = new Set<string>();
  for (const m of html.matchAll(/<script\b[^>]*\ssrc\s*=\s*"([^"]+)"[^>]*>/gi))
    urls.add(m[1] ?? '');
  for (const name of ['component-url', 'renderer-url', 'before-hydration-url']) {
    for (const m of html.matchAll(ATTR(name))) urls.add(m[1] ?? '');
  }
  for (const m of html.matchAll(/<link\b[^>]*rel="modulepreload"[^>]*>/gi)) {
    const href = /href="([^"]+)"/.exec(m[0]);
    if (href?.[1]) urls.add(href[1]);
  }
  urls.delete('');
  return [...urls].sort();
}

/** True if the page has at least one Astro island. */
export function hasIsland(html: string): boolean {
  return /<astro-island\b/i.test(html);
}

/** Static (eager) imports of an ES module chunk. Dynamic import() is lazy and not counted. */
export function staticImports(code: string): string[] {
  const out = new Set<string>();
  const re = /(?:\bimport|\bexport)\s*(?:[\w*{}\s,$]+\s*from\s*)?["']([^"']+)["']/g;
  for (const m of code.matchAll(re)) {
    const spec = m[1] ?? '';
    if (spec.startsWith('.') || spec.startsWith('/')) out.add(spec);
  }
  return [...out];
}

/** Resolves an import specifier against the URL path of the importing chunk. */
export function resolveUrl(fromUrl: string, spec: string): string {
  return spec.startsWith('/') ? posix.normalize(spec) : posix.join(posix.dirname(fromUrl), spec);
}

/** All chunks reachable through static imports from the entry URLs (entries included). */
export function jsClosure(entries: string[], read: (url: string) => string): string[] {
  const seen = new Set<string>();
  const queue = [...entries];
  while (queue.length > 0) {
    const url = queue.pop() ?? '';
    if (seen.has(url)) continue;
    seen.add(url);
    for (const spec of staticImports(read(url))) queue.push(resolveUrl(url, spec));
  }
  return [...seen].sort();
}

/** `<link rel="preload" as="font">` hrefs. */
export function preloadedFonts(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*>/gi)]
    .map((m) => m[0])
    .filter((tag) => /rel="preload"/i.test(tag) && /as="font"/i.test(tag))
    .map((tag) => /href="([^"]+)"/.exec(tag)?.[1] ?? '')
    .filter((href) => href !== '');
}
