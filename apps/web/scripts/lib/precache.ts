import { createHash } from 'node:crypto';
import { pageJsEntries, resolveUrl, staticImports } from './size.ts';

/**
 * What the service worker precaches (P1-04, ADR-0009 §3). One function decides it, and both the
 * service-worker build (postbuild) and `pnpm size` use it, so the budget measures the real list.
 * Pure over the list of built files and a reader, so it can be unit-tested.
 *
 * The precache is the app shell, the same for every locale:
 * - HTML: `/`, every locale's home, app routes (workspace, viewer, workflows, settings) and offline
 *   page. Other public pages are cached when the user opens them.
 * - The JavaScript and CSS that any non-/dev/ page loads, with dynamic imports followed.
 * - Fonts: the Latin slices only (`latin`, `latin-ext`). Arabic, Devanagari and CJK fonts are cached
 *   the first time a page uses them (they are 95 % of the fonts' bytes).
 * - Root icons and the web app manifest.
 */

export interface PrecacheEntry {
  /** URL path as the browser requests it (`/en/workspace/`, not `.../index.html`). */
  url: string;
  /** null for content-hashed `_astro/` files; otherwise a hash of the content. */
  revision: string | null;
  /** The file in dist/ that answers the URL. */
  file: string;
}

const LOCALE = '[a-z]{2,3}(?:-[a-z0-9]+)*';
const APP_ROUTES = '(?:workspace|viewer|workflows|settings)';
/** HTML files in the precache, as paths in dist/. */
export const PRECACHED_HTML = new RegExp(
  `^(?:index\\.html|${LOCALE}/(?:index\\.html|(?:${APP_ROUTES}|offline)/index\\.html))$`,
);
/** Font slices in the precache. Every other slice is cached on first use. */
export const PRECACHED_FONT = /^_astro\/[^/]+-latin(?:-ext)?\.[\w-]+\.woff2$/;
/** Files at the dist root that belong to the shell: icons and the manifest. */
export const PRECACHED_ROOT_FILE = /^[^/]+\.(?:png|ico|svg|webmanifest)$/;
/** Developer pages never feed the precache (routes.ts DEV_PREFIX). */
export const DEV_PAGE = /^dev\//;

/**
 * Static and dynamic `import()` specifiers of a chunk, plus the worker scripts it names. Vite 8
 * (Rolldown) writes dynamic imports with backticks (import(`./chunk.js`)), and `?worker&url` becomes
 * a string literal `/_astro/name.js`; both must be followed, or the lazy chunk and the worker are
 * missing offline (P1-25: the workspace chunk wasn't precached).
 */
export function allImports(code: string): string[] {
  const out = new Set(staticImports(code));
  for (const m of code.matchAll(/\bimport\(\s*(["'`])([^"'`$]+)\1\s*\)/g)) {
    const spec = m[2] ?? '';
    if (spec.startsWith('.') || spec.startsWith('/')) out.add(spec);
  }
  for (const m of code.matchAll(/(["'`])(\/_astro\/[\w.-]+\.js)\1/g)) out.add(m[2] ?? '');
  return [...out];
}

/** `<link rel="stylesheet">` hrefs of a page. */
export function stylesheets(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*>/gi)]
    .map((m) => m[0])
    .filter((tag) => /rel="stylesheet"/i.test(tag))
    .map((tag) => /href="([^"]+)"/.exec(tag)?.[1] ?? '')
    .filter((href) => href.startsWith('/'));
}

/** The URL a file in dist/ is requested by: `a/index.html` → `/a/`, `index.html` → `/`. */
export function urlFor(file: string): string {
  if (file === 'index.html') return '/';
  return file.endsWith('/index.html') ? `/${file.slice(0, -'index.html'.length)}` : `/${file}`;
}

const toFile = (url: string): string => url.replace(/^\//, '');

/**
 * The precache list for a build. `files` are the paths in dist/ (as listFiles gives them); `read`
 * returns a file's bytes. Sorted by URL, so the service worker only changes when the shell does.
 */
export function precacheEntries(
  files: readonly string[],
  read: (file: string) => Buffer,
): PrecacheEntry[] {
  const present = new Set(files);
  const chosen = new Set<string>();

  for (const page of files.filter((f) => f.endsWith('.html') && !DEV_PAGE.test(f))) {
    const html = read(page).toString('utf8');
    if (PRECACHED_HTML.test(page)) chosen.add(page);
    for (const href of stylesheets(html)) chosen.add(toFile(href));
    const queue = pageJsEntries(html);
    const seen = new Set<string>();
    while (queue.length > 0) {
      const url = queue.pop() ?? '';
      if (seen.has(url) || !present.has(toFile(url))) continue;
      seen.add(url);
      chosen.add(toFile(url));
      for (const spec of allImports(read(toFile(url)).toString('utf8')))
        queue.push(resolveUrl(url, spec));
    }
  }
  for (const f of files) {
    if (PRECACHED_FONT.test(f) || PRECACHED_ROOT_FILE.test(f)) chosen.add(f);
  }

  return [...chosen]
    .filter((f) => present.has(f))
    .map((file) => ({
      file,
      url: urlFor(file),
      revision: file.startsWith('_astro/')
        ? null
        : createHash('sha256').update(read(file)).digest('hex').slice(0, 16),
    }))
    .sort((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0));
}
