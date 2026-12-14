import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

import { compileTailwind } from '../packages/tokens/test/compile-tailwind';

// P1-26 acceptance: changing `font.family.serif` or `color.action` in one source file changes the
// whole app. Until the Astro app exists (P1-01), a fixture page stands in for it. Each variant
// copies the token sources, edits one file, rebuilds and renders the fixture.

const tokensDir = resolve(import.meta.dirname, '../packages/tokens');
const fixtures = join(tokensDir, 'test/fixtures');
const html = readFileSync(join(fixtures, 'app.html'), 'utf8');

type Edit = (src: string) => void;

/** Sets one token's `$value` in one source file. */
function setToken(file: string, path: string, value: unknown): Edit {
  return (src) => {
    const target = join(src, file);
    const json = JSON.parse(readFileSync(target, 'utf8')) as Record<string, unknown>;
    let node = json;
    for (const key of path.split('.')) node = node[key] as Record<string, unknown>;
    node['$value'] = value;
    writeFileSync(target, JSON.stringify(json));
  };
}

const variants: Record<string, Edit[]> = {
  original: [],
  serif: [setToken('primitive.json', 'font.family.serif', ['Test Serif', 'serif'])],
  action: [setToken('themes/light.json', 'color.action', '{color.gray.700}')],
};

const css: Record<string, string> = {};
let work = '';

test.beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), 'anypdf-tokens-e2e-'));
  for (const [name, edits] of Object.entries(variants)) {
    const src = join(work, name, 'src');
    const out = join(work, name, 'build');
    cpSync(join(tokensDir, 'src'), src, { recursive: true });
    for (const edit of edits) edit(src);
    execFileSync(process.execPath, [
      join(tokensDir, 'scripts/build.mjs'),
      '--src',
      src,
      '--out',
      out,
    ]);
    const sheet = `@import 'tailwindcss';\n@import './tokens.css';\n@import './theme.css';\n${readFileSync(join(fixtures, 'app.css'), 'utf8')}`;
    css[name] = await compileTailwind(sheet, html, out);
  }
});

test.afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

async function render(page: Page, variant: string) {
  await page.setContent(html.replace('</body>', `<style>${css[variant] ?? ''}</style></body>`));
  type Probe = { font: string; bg: string; color: string; size: string };
  return page.locator('[data-probe]').evaluateAll((elements): Record<string, Probe> =>
    Object.fromEntries(
      elements.map((el): [string, Probe] => {
        const s = getComputedStyle(el);
        return [
          el.getAttribute('data-probe') ?? '',
          { font: s.fontFamily, bg: s.backgroundColor, color: s.color, size: s.fontSize },
        ];
      }),
    ),
  );
}

test('the fixture is styled by the tokens', async ({ page }) => {
  const p = await render(page, 'original');
  expect(p['h1']?.font).toContain('Playfair Display');
  expect(p['body']?.font).toContain('Instrument Sans');
  expect(p['button']?.bg).toBe('rgb(0, 0, 0)');
  expect(p['dark-button']?.bg).toBe('rgb(255, 255, 255)');
  expect(p['ar-h2']?.font).toMatch(/^"?Noto Naskh Arabic"?, "?Playfair Display/);
  expect(p['ar-body']?.font).toMatch(/^"?Noto Sans Arabic/);
});

test('changing font.family.serif in primitive.json changes every heading, in every locale', async ({
  page,
}) => {
  const before = await render(page, 'original');
  const after = await render(page, 'serif');
  for (const probe of ['h1', 'h2', 'h3', 'ar-h2']) {
    expect(after[probe]?.font, probe).toContain('Test Serif');
    expect(after[probe]?.font, probe).not.toContain('Playfair Display');
  }
  // Body text and colours are untouched.
  for (const probe of ['body', 'button', 'ar-body']) expect(after[probe]).toEqual(before[probe]);
});

test('changing color.action in themes/light.json changes every action surface in light only', async ({
  page,
}) => {
  const before = await render(page, 'original');
  const after = await render(page, 'action');
  // gray.700 = #4A4A4A
  expect(after['button']?.bg).toBe('rgb(74, 74, 74)');
  expect(after['badge']?.bg).toBe('rgb(74, 74, 74)');
  // The dark theme maps color.action separately; fonts are untouched.
  expect(after['dark-button']).toEqual(before['dark-button']);
  for (const probe of ['h1', 'body', 'card']) expect(after[probe]).toEqual(before[probe]);
});
