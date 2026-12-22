import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { settle, settleScreen, type SettleOptions } from './lib/settle.ts';
import { cssVarName, themes, tokens, type TokenName } from '../packages/tokens/build/tokens.ts';
import { failures, measurePairs, parseColour } from '../packages/tokens/test/contrast.ts';

/**
 * P1-02 acceptance (PLAT-06): light, dark and system themes. A theme switch changes only token
 * mappings; the contrast test passes in both themes; the choice persists. Also: no flash of the wrong
 * theme on load, the system setting is followed live, and pages work under the production CSP and
 * without JavaScript. Runs against the built site with dist/_headers (playwright.config.ts).
 */
const STORAGE_KEY = 'anypdf.theme';
const TOOL_PAGE = '/en/merge-pdf/';

/** Browsers respell colours (#FFFFFF → #fff); compare channels. */
function sameColour(a: string, b: string | number | undefined): void {
  expect(parseColour(a)).toEqual(parseColour(String(b)));
}

/** Loads a page and waits until islands have hydrated, so the DOM is settled. */
async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  // Islands, `client:idle` ones included, have hydrated once this returns (e2e/lib/settle.ts).
  await settle(page);
  // Settings (P1-18) fills in from storage after hydrating.
  if (url.endsWith('/settings/')) {
    await expect(page.locator('.settings-languages[data-ready="true"]')).toBeVisible();
    await expect(page.locator('[data-packs="ready"]')).toBeVisible();
    for (const [attr, pending] of [
      ['data-files-kept', 'checking'],
      ['data-persistence', 'checking'],
      ['data-storage-usage', 'unknown'],
    ] as const) {
      await expect(page.locator(`[${attr}]`)).not.toHaveAttribute(attr, pending);
    }
  }
}

/**
 * Emulates the system colour scheme so that it holds for the next page load. Playwright's Firefox
 * drops `colorScheme` emulation (`emulateMedia` and the context option alike) when a page navigates
 * from about:blank into a cross-origin-isolated document, as every AnyPDF page is (COOP + COEP):
 * the page then reports `prefers-color-scheme: light`. Seen in Firefox 155 with Playwright 1.63
 * (memory.md, 2026-12-18); a real browser takes the setting from the system, so the app is not
 * affected. Emulating once the page is on the site's origin carries over to later navigations, so a
 * fresh page first opens a small page of the site. An HTML page, not a text file: WebKit shows a
 * text file with an inline style, which the site's CSP reports as a violation.
 */
async function emulateScheme(
  page: Page,
  colorScheme: 'light' | 'dark',
  options: SettleOptions = {},
): Promise<void> {
  if (page.url() === 'about:blank') {
    await page.goto('/404.html');
    // The test's next goto must not start while this page still loads (e2e/lib/settle.ts).
    await settle(page, options);
  }
  await page.emulateMedia({ colorScheme });
}

/**
 * Changes the emulated system scheme on a loaded page and returns once the page has been told.
 * `emulateMedia` resolves before the page's media queries are re-evaluated: in WebKit (18 of 30
 * runs) and Firefox (20 of 30) an existing `MediaQueryList`, such as the theme boot script's, still
 * reports the old `matches` right after it, while a fresh `matchMedia()` already reports the new one.
 * Browsers re-evaluate media queries in their next rendering update and fire `change` then, and the
 * boot script re-applies the theme on that event (measured 2026-12-19). So wait for the event, on a
 * list made after the boot script's, whose listeners therefore run first, instead of reading the
 * theme straight away.
 */
async function changeSystemScheme(page: Page, colorScheme: 'light' | 'dark'): Promise<void> {
  await page.evaluate((s) => {
    const w = window as unknown as { __schemeSeen?: boolean };
    w.__schemeSeen = false;
    matchMedia(`(prefers-color-scheme: ${s})`).addEventListener(
      'change',
      () => {
        w.__schemeSeen = true;
      },
      { once: true },
    );
  }, colorScheme);
  await page.emulateMedia({ colorScheme });
  await page.waitForFunction(() => (window as unknown as { __schemeSeen?: boolean }).__schemeSeen);
}

const rootAttr = (page: Page, name: string) =>
  page.evaluate((n) => document.documentElement.getAttribute(n), name);

/** The header's theme switch; Settings (P1-18) has a second `[data-theme-control]`. */
const HEADER_THEME = '#theme-switcher-select';

async function choose(page: Page, pref: 'system' | 'light' | 'dark'): Promise<void> {
  await page.locator(HEADER_THEME).selectOption(pref);
}

/** CSP and Trusted Types violations, console errors and uncaught errors. */
async function watchForProblems(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  await page.exposeFunction('__reportViolation', (v: string) => problems.push(`csp: ${v}`));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __reportViolation: (v: string) => void }).__reportViolation(
        `${e.effectiveDirective} blocked ${e.blockedURI} (${e.sample})`,
      );
    });
  });
  return problems;
}

test.describe('theme state', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`system preference ${scheme}: data-theme is set while <head> is parsed, before any content`, async ({
      page,
    }) => {
      await emulateScheme(page, scheme);
      await page.addInitScript(() => {
        const w = window as unknown as { __firstTheme?: unknown };
        new MutationObserver((records, observer) => {
          for (const r of records) {
            if (r.attributeName !== 'data-theme') continue;
            w.__firstTheme = {
              theme: document.documentElement.getAttribute('data-theme'),
              body: document.querySelector('body') !== null,
              readyState: document.readyState,
            };
            observer.disconnect();
          }
        }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-theme'] });
      });
      await page.goto('/en/');
      const first = await page.evaluate(
        () => (window as unknown as { __firstTheme?: unknown }).__firstTheme,
      );
      expect(first).toEqual({ theme: scheme, body: false, readyState: 'loading' });
      await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'system');
      await expect(page.locator(HEADER_THEME)).toHaveValue('system');
    });
  }

  test('the choice persists across reloads, pages and app routes, and only in localStorage', async ({
    page,
  }) => {
    const problems = await watchForProblems(page);
    const requests: string[] = [];
    await emulateScheme(page, 'light');
    await open(page, TOOL_PAGE);
    page.on('request', (r) => requests.push(r.url()));

    await choose(page, 'dark');
    expect(await rootAttr(page, 'data-theme')).toBe('dark');
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBe('dark');
    expect(requests).toEqual([]); // choosing a theme fetches nothing

    await page.reload();
    expect(await rootAttr(page, 'data-theme')).toBe('dark');
    await expect(page.locator(HEADER_THEME)).toHaveValue('dark');

    for (const url of ['/en/privacy/', '/en/workspace/', '/de/']) {
      // Leave each page only once it has settled: a navigation that starts while the previous page
      // still loads can fail in WebKit or abort a request the service worker answers in Firefox
      // (memory.md, 2026-12-19 and 2026-12-20; e2e/lib/settle.ts).
      await settle(page);
      await page.goto(url);
      expect(await rootAttr(page, 'data-theme'), url).toBe('dark');
      // The workspace screen loads after the shell (a lazy chunk, then storage).
      if (url.endsWith('/workspace/')) await settleScreen(page, 'workspace');
    }

    await choose(page, 'light');
    await changeSystemScheme(page, 'dark');
    expect(await rootAttr(page, 'data-theme')).toBe('light'); // an explicit choice wins

    await choose(page, 'system');
    expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
    expect(await rootAttr(page, 'data-theme')).toBe('dark');
    expect(problems).toEqual([]);
  });

  test('"system" follows the operating system setting live', async ({ page }) => {
    await emulateScheme(page, 'light');
    await page.goto('/en/');
    expect(await rootAttr(page, 'data-theme')).toBe('light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('a change in one tab reaches the other open tabs', async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    for (const p of [a, b]) {
      await emulateScheme(p, 'light');
      await p.goto('/en/');
    }
    await choose(a, 'dark');
    await expect(b.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(b.locator(HEADER_THEME)).toHaveValue('dark');
  });

  test('an invalid stored value falls back to system', async ({ page }) => {
    await page.addInitScript((k) => {
      localStorage.setItem(k, 'purple');
    }, STORAGE_KEY);
    await emulateScheme(page, 'dark');
    await page.goto('/en/');
    expect(await rootAttr(page, 'data-theme')).toBe('dark');
    await expect(page.locator(HEADER_THEME)).toHaveValue('system');
  });

  test('the switch is a labelled select in the header', async ({ page }) => {
    await page.goto('/en/');
    const select = page.getByRole('combobox', { name: 'Theme' });
    await expect(select).toBeVisible();
    await expect(select.locator('option')).toHaveText(['System', 'Light', 'Dark']);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  for (const [scheme, bg] of [
    ['light', tokens['color.bg']],
    ['dark', themes.dark['color.bg']],
  ] as const) {
    test(`follows the system setting (${scheme}) and hides the switch`, async ({ page }) => {
      await emulateScheme(page, scheme, { javaScriptEnabled: false });
      await page.goto('/en/');
      expect(await rootAttr(page, 'data-theme')).toBeNull();
      const value = await page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim(),
      );
      sameColour(value, bg);
      await expect(page.locator('.theme-switcher')).toBeHidden();
    });
  }
});

/** Every element's box and computed style, keyed by its position in the document. */
async function snapshot(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('*')].map((el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const style: Record<string, string> = {};
      for (let i = 0; i < s.length; i++) {
        const name = s.item(i);
        style[name] = s.getPropertyValue(name);
      }
      // An element that isn't rendered, such as the language list inside the header's closed
      // <details>, has no box to compare: Chromium reads zeros or a laid-out box for it depending on
      // whether it has laid that subtree out yet (CI, fix/e2e-flakes-dec22).
      const box = el.checkVisibility() ? [r.x, r.y, r.width, r.height] : null;
      return { tag: el.tagName, box, style };
    }),
  );
}

/** A computed value with every colour replaced, so two values that differ only in colour compare equal. */
/**
 * Properties whose resolved value is a layout result, not a computed style: for a grid container,
 * `grid-template-*` reads back the used track sizes. The box comparison covers layout. Firefox reads
 * `none` for them inside a closed `<details>` until that subtree happens to be laid out, so the
 * value can change between two snapshots with nothing in between (P1-13's Advanced options).
 */
const LAYOUT_RESULTS = new Set(['grid-template-columns', 'grid-template-rows']);

const withoutColours = (v: string) =>
  v.replace(/(rgba?|oklch|oklab|lab|lch|color)\([^)]*\)|#[0-9a-f]{3,8}\b/gi, '<colour>');

test.describe('a theme switch changes only token mappings', () => {
  for (const url of ['/en/', TOOL_PAGE, '/en/settings/']) {
    test(`${url}: same boxes; only colours, color-scheme and theme custom properties differ`, async ({
      page,
    }) => {
      await emulateScheme(page, 'light');
      await open(page, url);
      await page.evaluate(() => document.fonts.ready);
      const light = await snapshot(page);
      await choose(page, 'dark');
      const dark = await snapshot(page);
      expect(dark.length).toBe(light.length);

      const themeVars = new Set(Object.keys(themes.dark).map((n) => cssVarName(n as TokenName)));
      const changedVars = new Set<string>();
      const unexpected: string[] = [];
      light.forEach((before, i) => {
        const after = dark[i];
        if (!after) return;
        expect(after.box, `${before.tag} #${String(i)} box`).toEqual(before.box);
        for (const [name, value] of Object.entries(before.style)) {
          const next = after.style[name] ?? '';
          if (next === value) continue;
          if (name.startsWith('--')) changedVars.add(name);
          else if (name === 'color-scheme' || LAYOUT_RESULTS.has(name)) continue;
          else if (withoutColours(next) !== withoutColours(value))
            unexpected.push(`${before.tag} ${name}: ${value} → ${next}`);
        }
      });
      expect(unexpected).toEqual([]);
      // Every custom property that changed is a theme token, and on :root every theme token changed.
      expect([...changedVars].filter((v) => !themeVars.has(v))).toEqual([]);
      expect([...themeVars].filter((v) => !changedVars.has(v))).toEqual([]);
    });
  }
});

test.describe('WCAG 2.2 AA contrast in the built app', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`${theme}: every semantic text and boundary pair passes`, async ({ page }) => {
      await page.addInitScript(
        ([k, v]) => {
          localStorage.setItem(k, v);
        },
        [STORAGE_KEY, theme] as const,
      );
      await page.goto('/en/');
      const roles = Object.keys(tokens)
        .filter((n) => /^color\.(?!gray\.|alpha\.)/.test(n))
        .map((n) => n.slice('color.'.length));
      const resolved = await page.evaluate((names) => {
        const s = getComputedStyle(document.documentElement);
        return Object.fromEntries(
          names.map((n) => {
            // Custom properties resolve var() but keep the token's spelling; let the browser
            // normalise the colour by painting it.
            const probe = document.createElement('i');
            probe.style.color = s.getPropertyValue(`--color-${n}`).trim();
            document.body.append(probe);
            const colour = getComputedStyle(probe).color;
            probe.remove();
            return [n, colour];
          }),
        );
      }, roles);
      const results = measurePairs((role) => resolved[role] ?? '');
      expect(results.length).toBeGreaterThan(20);
      expect(failures(results)).toEqual([]);
    });
  }
});

test('/dev/tokens/: a nested light section stays light inside a dark page', async ({ page }) => {
  await page.addInitScript((k) => {
    localStorage.setItem(k, 'dark');
  }, STORAGE_KEY);
  await page.goto('/dev/tokens/');
  const bg = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--color-bg').trim());
  expect(await rootAttr(page, 'data-theme')).toBe('dark');
  sameColour(await bg('section[data-theme="light"]'), tokens['color.bg']);
  sameColour(await bg('section[data-theme="dark"]'), themes.dark['color.bg']);
});
