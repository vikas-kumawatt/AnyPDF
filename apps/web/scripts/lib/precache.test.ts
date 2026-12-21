import { describe, expect, it } from 'vitest';
import { PRECACHED_FONT, PRECACHED_HTML, allImports, precacheEntries, urlFor } from './precache.ts';

const island = (js: string) =>
  `<link rel="stylesheet" href="/_astro/page.css"><astro-island component-url="${js}" renderer-url="/_astro/client.js"></astro-island>`;

const DIST: Record<string, string> = {
  'index.html': '<main></main>',
  '404.html': '<main></main>',
  'en/index.html': '<link rel="stylesheet" href="/_astro/page.css">',
  'en/404.html': '<main></main>',
  'en/offline/index.html': '<link rel="stylesheet" href="/_astro/page.css">',
  'en/workspace/index.html': island('/_astro/AppShell.js'),
  'pt-br/viewer/index.html': island('/_astro/AppShell.js'),
  'en/merge-pdf/index.html': island('/_astro/ToolApp.js'),
  'en/privacy/index.html': '<main></main>',
  'dev/ui/index.html': island('/_astro/UiCatalogue.js'),
  '_astro/page.css': 'body{}',
  '_astro/client.js': 'import"./react.js";',
  '_astro/react.js': '',
  '_astro/AppShell.js':
    'import"./react.js";const l=()=>import("./lazy.js");const w=()=>import(`./Workspace.js`);',
  '_astro/lazy.js': '',
  '_astro/Workspace.js': 'import"./react.js";const u=`/_astro/blob-worker.js`;',
  '_astro/blob-worker.js': '',
  '_astro/ToolApp.js': 'import"./react.js";',
  '_astro/UiCatalogue.js': 'import"./react.js";import"./catalogue-only.js";',
  '_astro/catalogue-only.js': '',
  '_astro/instrument-sans-normal-latin.AbC1.woff2': 'f',
  '_astro/instrument-sans-normal-latin-ext.AbC2.woff2': 'f',
  '_astro/noto-sans-sc-normal-cjk-sc-1.AbC3.woff2': 'f',
  '_astro/noto-sans-arabic-normal-arabic.AbC4.woff2': 'f',
  'manifest.webmanifest': '{}',
  'icon-192.png': 'png',
  'favicon.ico': 'ico',
  'brand/wordmark.svg': 'svg',
  _headers: '',
  'sw.js': '',
};

const entries = precacheEntries(Object.keys(DIST).sort(), (f) => Buffer.from(DIST[f] ?? ''));
const urls = entries.map((e) => e.url);

describe('precache list', () => {
  it('holds the shell pages of every locale, not the other public pages', () => {
    expect(urls).toEqual(
      expect.arrayContaining(['/', '/en/', '/en/offline/', '/en/workspace/', '/pt-br/viewer/']),
    );
    for (const url of ['/en/merge-pdf/', '/en/privacy/', '/404.html', '/en/404.html', '/dev/ui/'])
      expect(urls).not.toContain(url);
  });

  it('holds the JS and CSS of every non-developer page, dynamic imports included', () => {
    expect(urls).toEqual(
      expect.arrayContaining([
        '/_astro/page.css',
        '/_astro/client.js',
        '/_astro/react.js',
        '/_astro/AppShell.js',
        '/_astro/lazy.js',
        '/_astro/ToolApp.js',
      ]),
    );
    expect(urls).not.toContain('/_astro/UiCatalogue.js');
    expect(urls).not.toContain('/_astro/catalogue-only.js');
  });

  it('holds the Latin font slices only', () => {
    expect(urls).toContain('/_astro/instrument-sans-normal-latin.AbC1.woff2');
    expect(urls).toContain('/_astro/instrument-sans-normal-latin-ext.AbC2.woff2');
    expect(urls.filter((u) => u.endsWith('.woff2'))).toHaveLength(2);
  });

  it('holds the root icons and manifest, never _headers, sw.js or brand sources', () => {
    expect(urls).toEqual(
      expect.arrayContaining(['/manifest.webmanifest', '/icon-192.png', '/favicon.ico']),
    );
    for (const url of ['/_headers', '/sw.js', '/brand/wordmark.svg'])
      expect(urls).not.toContain(url);
  });

  it('revisions only the files without a content hash, by content', () => {
    for (const e of entries) {
      if (e.url.startsWith('/_astro/')) expect(e.revision).toBeNull();
      else expect(e.revision).toMatch(/^[0-9a-f]{16}$/);
    }
    const again = precacheEntries(Object.keys(DIST), (f) =>
      Buffer.from(f === 'en/index.html' ? 'changed' : (DIST[f] ?? '')),
    );
    const rev = (list: typeof entries, url: string) => list.find((e) => e.url === url)?.revision;
    expect(rev(again, '/en/')).not.toBe(rev(entries, '/en/'));
    expect(rev(again, '/de/')).toBe(rev(entries, '/de/'));
  });

  it('is sorted by URL', () => {
    expect(urls).toEqual([...urls].sort());
  });
});

describe('precache helpers', () => {
  it('maps files to the URLs the browser asks for', () => {
    expect(urlFor('index.html')).toBe('/');
    expect(urlFor('en/workspace/index.html')).toBe('/en/workspace/');
    expect(urlFor('icon-192.png')).toBe('/icon-192.png');
  });

  it('matches locale segments, pseudo-locales included', () => {
    for (const f of ['zh-hans/index.html', 'en-xa/offline/index.html', 'ar-xb/settings/index.html'])
      expect(PRECACHED_HTML.test(f)).toBe(true);
    expect(PRECACHED_HTML.test('en/guides/index.html')).toBe(false);
  });

  it('tells Latin font slices from the rest', () => {
    expect(PRECACHED_FONT.test('_astro/playfair-display-italic-latin-ext.BT3B_nuh.woff2')).toBe(
      true,
    );
    expect(PRECACHED_FONT.test('_astro/noto-serif-jp-normal-cjk-ja-1.Vv9x-wNgq.woff2')).toBe(false);
    expect(PRECACHED_FONT.test('_astro/noto-sans-devanagari-normal-devanagari.B0iE.woff2')).toBe(
      false,
    );
  });

  it('finds static and dynamic imports', () => {
    expect(
      allImports('import"./a.js";const l=()=>import("./b.js");import("https://x/c.js")').sort(),
    ).toEqual(['./a.js', './b.js']);
  });

  it('follows backtick dynamic imports (Vite 8) and worker URLs, not template expressions', () => {
    expect(
      allImports(
        'const a=()=>import(`./lazy.js`);const w=`/_astro/blob-worker-Ab1.js`;import(`./${x}.js`)',
      ).sort(),
    ).toEqual(['./lazy.js', '/_astro/blob-worker-Ab1.js']);
  });

  it('precaches a lazy app chunk and the worker it names', () => {
    expect(urls).toContain('/_astro/Workspace.js');
    expect(urls).toContain('/_astro/blob-worker.js');
  });
});
