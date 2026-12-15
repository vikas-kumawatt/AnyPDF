import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PACKAGE_DIR, buildTokens } from '../scripts/build.mjs';
import { cssVar, cssVarName, locales, themes, tokens } from '../build/tokens.ts';
import { compileTailwind } from './compile-tailwind.ts';

const buildDir = join(PACKAGE_DIR, 'build');
let outDir = '';
let files: Record<string, string> = {};

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), 'anypdf-tokens-'));
  // fonts.css links the font files relative to the committed build/ folder.
  files = await buildTokens({ outDir, fontsUrlBase: '../fonts/files' });
});
afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

/** The declarations of one block in tokens.css, as a name → value map. */
function block(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  expect(start, `block ${selector}`).toBeGreaterThanOrEqual(0);
  const body = css.slice(start, css.indexOf('}', start));
  return new Map([...body.matchAll(/(--[\w-]+): ([^;]+);/g)].map((m) => [m[1] ?? '', m[2] ?? '']));
}

describe('token build', () => {
  it.each(['tokens.css', 'theme.css', 'tokens.ts', 'tokens.json', 'fonts.css'])(
    'committed build/%s is up to date (run `pnpm tokens:build`)',
    (name) => {
      expect(readFileSync(join(buildDir, name), 'utf8')).toBe(files[name]);
    },
  );

  it('keeps references as var() so themes and locales cascade', () => {
    const root = block(files['tokens.css'] ?? '', ':root');
    expect(root.get('--font-heading')).toBe('var(--font-family-serif)');
    expect(root.get('--button-bg')).toBe('var(--color-action)');
    expect(root.get('--font-family-serif')).toBe(
      "'Playfair Display', 'AnyPDF Serif Fallback', Georgia, serif",
    );
  });

  it('dark theme remaps every semantic colour and repeats the component tokens that use them', () => {
    const dark = block(files['tokens.css'] ?? '', '[data-theme="dark"]');
    const roles = Object.keys(tokens).filter((n) => /^color\.(?!gray\.|alpha\.)/.test(n));
    expect(roles.length).toBeGreaterThan(10);
    for (const role of roles) expect(dark.has(cssVarName(role as keyof typeof tokens))).toBe(true);
    expect(dark.get('--button-bg')).toBe('var(--color-action)');
    // Nothing but colours changes between themes: every dark override resolves to a colour.
    for (const [name, value] of Object.entries(themes.dark))
      expect(value, name).toMatch(/^(#[0-9a-f]{6}|rgb\(.+\))$/i);
  });

  it('light, dark and the system fallback declare the same tokens, so nested themes switch both ways', () => {
    const css = files['tokens.css'] ?? '';
    const light = block(css, '[data-theme="light"]');
    const dark = block(css, '[data-theme="dark"]');
    const system = block(
      css.slice(css.indexOf('@media (prefers-color-scheme: dark)')),
      ':root:not([data-theme])',
    );
    expect([...light.keys()].sort()).toEqual([...dark.keys()].sort());
    expect(system).toEqual(dark);
    const root = block(css, ':root');
    for (const [name, value] of light) expect(root.get(name), name).toBe(value);
    expect(css).toContain('[data-theme="light"] {\n  color-scheme: light;');
    expect(css).toContain('[data-theme="dark"] {\n  color-scheme: dark;');
    // Locale font overrides stay out of the theme blocks: a nested data-theme must not reset them.
    expect([...light.keys()].some((n) => n.startsWith('--font') || n.startsWith('--text-h'))).toBe(
      false,
    );
  });

  it('each locale overrides the heading and body fonts and everything that depends on them', () => {
    expect(Object.keys(locales).sort()).toEqual(['ar', 'he', 'hi', 'ja', 'ko', 'zh']);
    const ar = block(files['tokens.css'] ?? '', ':lang(ar)');
    expect(ar.get('--font-heading')).toBe("'Noto Naskh Arabic', var(--font-family-serif)");
    expect(ar.get('--text-h1-family')).toBe('var(--font-heading)');
    expect(locales.ja['font.body']).toBe(
      "'Noto Sans JP', 'Instrument Sans', 'AnyPDF Sans Fallback', ui-sans-serif, system-ui, sans-serif",
    );
  });

  it('cssVar and cssVarName follow the CSS names', () => {
    expect(cssVarName('color.text-muted')).toBe('--color-text-muted');
    expect(cssVar('text.h1.size')).toBe('var(--text-h1-size)');
    expect(tokens['font.size.2xl']).toMatch(/^clamp\(/);
  });
});

describe('Tailwind v4 theme', () => {
  const html =
    '<p class="bg-surface text-text-muted font-heading text-h1 p-4 md:p-8 rounded-md shadow-md z-modal ' +
    'bg-red-500 text-sm p-7 rounded-3xl font-serif shadow-xl"></p>';
  let css = '';
  beforeAll(async () => {
    css = await compileTailwind(
      `@import 'tailwindcss';\n@import './tokens.css';\n@import './theme.css';`,
      html,
      outDir,
    );
  });

  it('generates token utilities that read the custom properties', () => {
    expect(css).toMatch(/\.bg-surface \{\s*background-color: var\(--color-surface\);/);
    expect(css).toMatch(/\.text-text-muted \{\s*color: var\(--color-text-muted\);/);
    expect(css).toMatch(/\.font-heading \{\s*font-family: var\(--font-heading\);/);
    expect(css).toMatch(/\.p-4 \{\s*padding: var\(--space-4\);/);
    expect(css).toMatch(/@media \(width >= 1024px\) \{\s*\.md\\:p-8/);
    expect(css).toMatch(
      /\.text-h1 \{\s*font-family: var\(--text-h1-family\);\s*font-size: var\(--text-h1-size\);/,
    );
    expect(css).toMatch(/\.z-modal \{\s*z-index: var\(--z-modal\);/);
  });

  it('resets the default theme, so no un-tokened utility exists', () => {
    for (const cls of ['bg-red-500', 'text-sm', 'p-7', 'rounded-3xl', 'font-serif', 'shadow-xl']) {
      expect(css).not.toContain(`.${cls} {`);
    }
    // Tailwind's own theme values are not emitted.
    expect(css).not.toMatch(/--color-red-500:|--font-sans:|--spacing:/);
  });
});
