import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { settle } from './lib/settle.ts';

import { compileTailwind } from '../packages/tokens/test/compile-tailwind';

// P1-26 acceptance: changing `font.family.serif` or `color.action` in one source file changes the
// whole app. Each variant copies the token sources, edits one file and rebuilds the tokens. Then:
// 1. the fixture page (packages/tokens/test/fixtures/app.html) is compiled with Tailwind and checked;
// 2. the real Astro app (apps/web) is built against the variant tokens and its pages are checked
//    against the app the e2e web server serves (built from the committed tokens).

const repo = resolve(import.meta.dirname, '..');
const tokensDir = join(repo, 'packages/tokens');
const webDir = join(repo, 'apps/web');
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

/** Builds one variant's tokens into `<work>/<name>/build` and returns that directory. */
function buildTokens(work: string, name: string): string {
  const src = join(work, name, 'src');
  const out = join(work, name, 'build');
  cpSync(join(tokensDir, 'src'), src, { recursive: true });
  for (const edit of variants[name] ?? []) edit(src);
  execFileSync(process.execPath, [
    join(tokensDir, 'scripts/build.mjs'),
    '--src',
    src,
    '--out',
    out,
  ]);
  return out;
}

type Probe = { font: string; bg: string; color: string; size: string };

/** Computed font, background, colour and size of every element matching `selector`, by `key`. */
async function probe(page: Page, selector: string, key: string): Promise<Record<string, Probe>> {
  return page.locator(selector).evaluateAll(
    (elements, attr): Record<string, Probe> =>
      Object.fromEntries(
        elements.map((el): [string, Probe] => {
          const s = getComputedStyle(el);
          return [
            el.getAttribute(attr) ?? '',
            { font: s.fontFamily, bg: s.backgroundColor, color: s.color, size: s.fontSize },
          ];
        }),
      ),
    key,
  );
}

/** The probe of the first element matching `selector`. */
async function probeOne(page: Page, selector: string): Promise<Probe> {
  return page
    .locator(selector)
    .first()
    .evaluate((el): Probe => {
      const s = getComputedStyle(el);
      return { font: s.fontFamily, bg: s.backgroundColor, color: s.color, size: s.fontSize };
    });
}

test.describe('fixture page', () => {
  const css: Record<string, string> = {};
  let work = '';

  test.beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), 'anypdf-tokens-e2e-'));
    for (const name of Object.keys(variants)) {
      const out = buildTokens(work, name);
      const sheet = `@import 'tailwindcss';\n@import './tokens.css';\n@import './theme.css';\n${readFileSync(join(fixtures, 'app.css'), 'utf8')}`;
      css[name] = await compileTailwind(sheet, html, out);
    }
  });

  test.afterAll(() => {
    rmSync(work, { recursive: true, force: true });
  });

  async function render(page: Page, variant: string) {
    await page.setContent(html.replace('</body>', `<style>${css[variant] ?? ''}</style></body>`));
    return probe(page, '[data-probe]', 'data-probe');
  }

  test('the fixture is styled by the tokens', async ({ page }) => {
    const p = await render(page, 'original');
    expect(p['h1']?.font).toContain('AnyPDF Display');
    expect(p['body']?.font).toContain('Instrument Sans');
    expect(p['button']?.bg).toBe('rgb(0, 0, 0)');
    expect(p['dark-button']?.bg).toBe('rgb(255, 255, 255)');
    expect(p['ar-h2']?.font).toMatch(/^"?Noto Naskh Arabic"?, "?AnyPDF Display/);
    expect(p['ar-body']?.font).toMatch(/^"?Noto Sans Arabic/);
  });

  test('changing font.family.serif in primitive.json changes every heading, in every locale', async ({
    page,
  }) => {
    const before = await render(page, 'original');
    const after = await render(page, 'serif');
    for (const probe of ['h1', 'h2', 'h3', 'ar-h2']) {
      expect(after[probe]?.font, probe).toContain('Test Serif');
      expect(after[probe]?.font, probe).not.toContain('AnyPDF Display');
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
});

test.describe('built app (apps/web)', () => {
  // One build per variant per worker; the tests share them.
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  const VARIANT_ORIGIN = 'http://tokens-variant.test';
  // Variant builds are served from disk through page.route() on this made-up origin, so the origin
  // guard (e2e/fixtures.ts) allows it next to the app.
  test.use({
    allowedOrigins: async ({ baseURL }, use) => {
      await use([new URL(baseURL ?? '').origin, VARIANT_ORIGIN]);
    },
  });
  const TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
  };
  const dists: Record<string, string> = {};
  let work = '';

  /** Builds apps/web against a variant's tokens into a temporary folder (e2e/lib/build-app.ts). */
  function buildApp(name: string, tokensOut: string): string {
    const outDir = join(work, name, 'dist');
    execFileSync(
      process.execPath,
      [join(repo, 'e2e/lib/build-app.ts'), tokensOut, outDir, join(work, name, 'cache')],
      { cwd: webDir, stdio: ['ignore', 'ignore', 'pipe'] },
    );
    return outDir;
  }

  test.beforeAll(() => {
    // Astro moves its prerender output from apps/web/.astro/ into outDir with rename(), which fails
    // across filesystems (EXDEV), as with /tmp in a CI container job: build inside the checkout.
    const cache = join(repo, 'node_modules/.cache');
    mkdirSync(cache, { recursive: true });
    work = mkdtempSync(join(cache, 'anypdf-tokens-app-e2e-'));
    for (const name of ['serif', 'action']) dists[name] = buildApp(name, buildTokens(work, name));
  });

  test.afterAll(() => {
    rmSync(work, { recursive: true, force: true });
  });

  /** Opens `path` from the served app (`original`) or from a variant build, served from disk. */
  async function open(page: Page, variant: string, path: string) {
    const dist = dists[variant];
    if (!dist) {
      await page.goto(path);
      // snapshot() opens page after page: none may start mid-load (e2e/lib/settle.ts).
      await settle(page);
      return;
    }
    await page.route(`${VARIANT_ORIGIN}/**`, async (route) => {
      const pathname = decodeURIComponent(new URL(route.request().url()).pathname);
      let file = join(dist, pathname);
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
      if (!file.startsWith(dist) || !existsSync(file)) return route.fulfill({ status: 404 });
      return route.fulfill({
        body: readFileSync(file),
        contentType: TYPES[extname(file)] ?? 'application/octet-stream',
      });
    });
    await page.goto(`${VARIANT_ORIGIN}${path}`);
    await settle(page);
  }

  /** What the font and action edits can reach on the site pages and on /dev/tokens/. */
  async function snapshot(page: Page, variant: string) {
    await open(page, variant, '/en/merge-pdf/');
    const h1 = await probeOne(page, 'main h1');
    const lead = await probeOne(page, 'main .lead');
    await open(page, variant, '/ar/merge-pdf/');
    const arH1 = await probeOne(page, 'main h1');
    await open(page, variant, '/dev/tokens/');
    const roles = await probe(page, '[data-role-probe]', 'data-role-probe');
    const action = await probe(
      page,
      '[data-token-row="color.action"] .token-preview, [data-token-row="button.bg"] .token-preview',
      'data-token',
    );
    // `section[…]`: since P1-02, <html> carries data-theme too, so an unscoped selector matches both.
    const light = await probe(
      page,
      'section[data-theme="light"] [data-theme-token] .token-preview',
      'data-token',
    );
    const dark = await probe(
      page,
      'section[data-theme="dark"] [data-theme-token] .token-preview',
      'data-token',
    );
    const serifValue = await page
      .locator('[data-token-row="font.family.serif"] td')
      .nth(1)
      .textContent();
    return { h1, lead, arH1, roles, action, light, dark, serifValue };
  }

  test('the served app is styled by the committed tokens', async ({ page }) => {
    const s = await snapshot(page, 'original');
    expect(s.h1.font).toContain('AnyPDF Display');
    expect(s.lead.font).toContain('Instrument Sans');
    expect(s.arH1.font).toMatch(/^"?Noto Naskh Arabic"?, "?AnyPDF Display/);
    expect(s.action['color.action']?.bg).toBe('rgb(0, 0, 0)');
    expect(s.serifValue).toContain('AnyPDF Display');
    // Every token on /dev/tokens/ has a row and a live preview.
    const { tokens } = (await import(pathToFileURL(join(tokensDir, 'build/tokens.ts')).href)) as {
      tokens: Record<string, unknown>;
    };
    await expect(page.locator('[data-token-row]')).toHaveCount(Object.keys(tokens).length);
    await expect(page.locator('main [data-token-row] [data-token]')).toHaveCount(
      Object.keys(tokens).length,
    );
  });

  test('changing font.family.serif changes every heading in the built app, in every locale', async ({
    page,
  }) => {
    const before = await snapshot(page, 'original');
    const after = await snapshot(page, 'serif');
    for (const [name, p] of [
      ['en h1', after.h1],
      ['ar h1', after.arH1],
      ['role h1', after.roles['h1']],
      ['role display', after.roles['display']],
    ] as const) {
      expect(p?.font, name).toContain('Test Serif');
      expect(p?.font, name).not.toContain('AnyPDF Display');
    }
    expect(after.serifValue).toContain('Test Serif');
    // Body text and every colour are untouched.
    expect(after.lead).toEqual(before.lead);
    expect(after.roles['body']).toEqual(before.roles['body']);
    expect(after.light).toEqual(before.light);
    expect(after.dark).toEqual(before.dark);
  });

  test('changing color.action changes the action surfaces in the built app, in light only', async ({
    page,
  }) => {
    const before = await snapshot(page, 'original');
    const after = await snapshot(page, 'action');
    // gray.700 = #4A4A4A; button.bg is a component token that refers to color.action.
    expect(after.action['color.action']?.bg).toBe('rgb(74, 74, 74)');
    expect(after.action['button.bg']?.bg).toBe('rgb(74, 74, 74)');
    expect(after.light['color.action']?.bg).toBe('rgb(74, 74, 74)');
    // The dark theme maps color.action separately; fonts and other colours are untouched.
    expect(after.dark).toEqual(before.dark);
    expect(after.h1).toEqual(before.h1);
    expect(after.lead).toEqual(before.lead);
    expect(after.light['color.bg']).toEqual(before.light['color.bg']);
    expect(after.light['color.text']).toEqual(before.light['color.text']);
  });
});
