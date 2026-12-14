import { describe, expect, it } from 'vitest';
import { hasIsland, jsClosure, pageJsEntries, preloadedFonts, staticImports } from './size.ts';

describe('size helpers', () => {
  it('collects island and module-script URLs from a page', () => {
    const html =
      '<astro-island component-url="/_astro/A.js" renderer-url="/_astro/client.js"></astro-island><script type="module" src="/_astro/m.js"></script>';
    expect(pageJsEntries(html)).toEqual(['/_astro/A.js', '/_astro/client.js', '/_astro/m.js']);
    expect(hasIsland(html)).toBe(true);
    expect(hasIsland('<main></main>')).toBe(false);
  });

  it('finds static imports in minified chunks and ignores dynamic import()', () => {
    const code =
      'import{n as e}from"./a.js";import"./b.js";export{x}from"./c.js";import * as d from "./d.js";const l=()=>import("./lazy.js");';
    expect(staticImports(code).sort()).toEqual(['./a.js', './b.js', './c.js', './d.js']);
  });

  it('follows static imports transitively', () => {
    const files: Record<string, string> = {
      '/_astro/A.js': 'import"./r.js";import"./j.js";',
      '/_astro/r.js': 'import"./j.js";',
      '/_astro/j.js': 'const l=()=>import("./lazy.js")',
    };
    expect(jsClosure(['/_astro/A.js'], (u) => files[u] ?? '')).toEqual([
      '/_astro/A.js',
      '/_astro/j.js',
      '/_astro/r.js',
    ]);
  });

  it('lists preloaded fonts only', () => {
    const html =
      '<link rel="preload" as="font" href="/f.woff2" crossorigin><link rel="preload" as="image" href="/i.png"><link rel="stylesheet" href="/s.css">';
    expect(preloadedFonts(html)).toEqual(['/f.woff2']);
  });
});
