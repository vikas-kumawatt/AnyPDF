import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

/**
 * P1-27 acceptance: self-hosted fonts (packages/tokens/fonts, ADR-0007 §3 point 5).
 * - No font request leaves the site, and every font the page asks for loads.
 * - Headings, body and each script render in the bundled font (Chromium reports the platform font).
 * - Swapping from the fallback to the web font causes no layout shift (CLS ≈ 0), measured with the
 *   font responses held back so the fallback faces really paint first. A control run without the
 *   mis-sized fallback faces must shift, so the measurement can fail. Both run at desktop and phone
 *   widths (a narrow column re-wraps more).
 * Font rendering checks need the Chrome DevTools Protocol, so this file runs in Chromium only.
 */
test.skip(({ browserName }) => browserName !== 'chromium', 'Uses the Chrome DevTools Protocol');

const FONT_DELAY_MS = 1_000;
/** "≈ 0": the swap may move text by a fraction of a pixel. Good CLS is < 0.1 (web.dev). */
const MAX_FONT_CLS = 0.005;

/** Renders the page with the font files held back, then returns the CLS once they have swapped in. */
async function fontSwapCls(
  page: Page,
  path: string,
  options: { breakFallbackFaces?: boolean } = {},
): Promise<number> {
  await page.route('**/*.woff2', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, FONT_DELAY_MS));
    await route.continue();
  });
  if (options.breakFallbackFaces) {
    // Control: mis-size the fallback faces, as a wrong metric in fonts/manifest.json would.
    await page.route('**/_astro/*.css', async (route) => {
      const response = await route.fetch();
      const css = (await response.text()).replace(/size-adjust:\s*[\d.]+%/g, 'size-adjust:60%');
      await route.fulfill({ response, body: css });
    });
  }
  await page.addInitScript(() => {
    const w = window as unknown as { __cls: number };
    w.__cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & {
        value: number;
        hadRecentInput: boolean;
      })[]) {
        if (!entry.hadRecentInput) w.__cls += entry.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready);
  // Let the swap lay out and the observer report it.
  await page.waitForTimeout(FONT_DELAY_MS + 500);
  const loaded = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
  );
  expect(loaded.join(','), 'the web fonts loaded before measuring').toMatch(/Instrument Sans/);
  return page.evaluate(() => (window as unknown as { __cls: number }).__cls);
}

/** The platform fonts Chromium used to draw the text of the first element matching `selector`. */
async function platformFonts(page: Page, selector: string): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  await cdp.detach();
  return fonts.map((f) => f.familyName);
}

test.describe('fonts', () => {
  for (const path of ['/en/', '/ar/', '/hi/', '/ja/', '/en/merge-pdf/']) {
    test(`${path}: every font is self-hosted and loads`, async ({ page, baseURL }) => {
      const origin = new URL(baseURL ?? '').origin;
      const fontRequests: string[] = [];
      const offSite: string[] = [];
      const failed: string[] = [];
      page.on('request', (r) => {
        if (new URL(r.url()).origin !== origin && !r.url().startsWith('data:'))
          offSite.push(r.url());
        if (r.resourceType() === 'font') fontRequests.push(r.url());
      });
      page.on('requestfailed', (r) => failed.push(r.url()));
      page.on('response', (r) => {
        if (r.status() >= 400) failed.push(`${String(r.status())} ${r.url()}`);
      });
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      expect(offSite, 'requests to third parties').toEqual([]);
      expect(failed).toEqual([]);
      expect(fontRequests.length).toBeGreaterThan(0);
      for (const url of fontRequests)
        expect(url).toMatch(new RegExp(`^${origin}/_astro/[^/]+\\.woff2$`));
      const errored = await page.evaluate(() =>
        [...document.fonts].filter((f) => f.status === 'error').map((f) => f.family),
      );
      expect(errored).toEqual([]);
    });
  }

  test('preloads only the critical faces, and uses them', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', (m) => {
      if (/preload/i.test(m.text())) warnings.push(m.text());
    });
    const preloads = async (path: string) => {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      return page
        .locator('link[rel="preload"][as="font"]')
        .evaluateAll((links) =>
          links.map((l) => (l as HTMLLinkElement).href.split('/').pop() ?? ''),
        );
    };
    expect(await preloads('/en/')).toEqual([
      expect.stringMatching(/^playfair-display-normal-latin\./),
      expect.stringMatching(/^instrument-sans-normal-latin\./),
    ]);
    // Arabic and Devanagari fonts are over the 60 KiB preload budget: they load on demand.
    expect(await preloads('/ar/')).toEqual([]);
    expect(await preloads('/zh-hans/')).toEqual([]);
    // Chromium warns when a preloaded resource goes unused.
    await page.waitForTimeout(3_500);
    expect(warnings).toEqual([]);
  });

  test('headings, body and each script render in the bundled fonts', async ({ page }) => {
    await page.goto('/en/');
    await page.evaluate(() => document.fonts.ready);
    expect(await platformFonts(page, 'h1')).toEqual(['AnyPDF Display']);
    expect(await platformFonts(page, 'main p')).toEqual(['Instrument Sans']);
    // The footer's language links carry lang=…, so the :lang() font tokens apply.
    const scripts: Record<string, string> = {
      ar: 'Noto Sans Arabic',
      hi: 'Noto Sans Devanagari',
      'zh-Hans': 'Noto Sans SC',
      ja: 'Noto Sans JP',
    };
    for (const [code, family] of Object.entries(scripts)) {
      const selector = `.site-footer a[lang="${code}"]`;
      // The footer text is laid out on load, so its script fonts are requested with the page.
      await page.evaluate(() => document.fonts.ready);
      // Chromium reports name ID 1, which in the variable CJK fonts is "Noto Sans SC Thin".
      expect((await platformFonts(page, selector)).join(), code).toMatch(
        new RegExp(`(^|,)${family}`),
      );
    }
    await page.goto('/ar/');
    await page.evaluate(() => document.fonts.ready);
    expect(await platformFonts(page, '.site-footer a[lang="ar"]')).toContain('Noto Sans Arabic');
  });

  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 360, height: 740 },
  ]) {
    test.describe(`${String(viewport.width)} px wide`, () => {
      test.use({ viewport });

      for (const path of [
        '/en/',
        '/en/merge-pdf/',
        '/en/guides/make-a-pdf-small-enough-to-email/',
        '/de/',
        '/en-xa/',
      ]) {
        test(`${path}: swapping in the web fonts causes no layout shift`, async ({ page }) => {
          const cls = await fontSwapCls(page, path);
          test.info().annotations.push({ type: 'CLS', description: cls.toFixed(5) });
          expect(cls).toBeLessThan(MAX_FONT_CLS);
        });
      }

      test('control: with mis-sized fallback faces the swap shifts the layout', async ({
        page,
      }) => {
        const cls = await fontSwapCls(page, '/en/guides/make-a-pdf-small-enough-to-email/', {
          breakFallbackFaces: true,
        });
        test.info().annotations.push({ type: 'CLS', description: cls.toFixed(5) });
        expect(cls).toBeGreaterThan(MAX_FONT_CLS);
      });
    });
  }
});
