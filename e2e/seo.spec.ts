import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { settle } from './lib/settle.ts';
import { publicLocales } from './locales.ts';

/**
 * P1-29: the root language chooser, the saved language, and the files for crawlers. The build itself
 * validates canonicals, reciprocal hreflang clusters and JSON-LD on every page (apps/web/scripts/seo.ts);
 * these tests check what only a browser and the served site can show.
 */
const LOCALES = publicLocales();
const SAVED = 'anypdf.locale';

async function cspViolations(page: Page): Promise<string[]> {
  const found: string[] = [];
  page.on('pageerror', (e) => found.push(`pageerror: ${e.message}`));
  await page.exposeFunction('__violation', (v: string) => found.push(v));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __violation: (v: string) => void }).__violation(
        `${e.effectiveDirective} blocked ${e.blockedURI}`,
      );
    });
  });
  return found;
}

test.describe('root / without JavaScript (what a crawler that runs no script sees)', () => {
  test.use({ javaScriptEnabled: false });

  test('is a crawlable list of every locale, self-canonical, the x-default of the home cluster', async ({
    page,
  }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL('/');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('main nav a')).toHaveCount(await page.locator('main nav li').count());
    for (const l of LOCALES)
      await expect(page.locator(`main nav a[hreflang="${l.hreflang}"]`)).toHaveCount(1);
    await expect(page.locator('[data-root-suggest]:visible')).toHaveCount(0);
    expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toMatch(
      /^https:\/\/[^/]+\/$/,
    );
    const xDefault = await page.locator('link[hreflang="x-default"]').getAttribute('href');
    expect(xDefault).toMatch(/^https:\/\/[^/]+\/$/);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  });
});

test.describe('root / with JavaScript', () => {
  test.use({ locale: 'de-DE' });

  test('with no saved language it stays put and suggests the browser language', async ({
    page,
  }) => {
    const problems = await cspViolations(page);
    await page.goto('/');
    await expect(page.locator('[data-root-suggest="de"]')).toBeVisible();
    await expect(page.locator('[data-root-suggest]:visible')).toHaveCount(1);
    await expect(page).toHaveURL('/');
    expect(problems).toEqual([]);
  });

  test('picking a language saves it, and / then goes straight there', async ({ page }) => {
    const problems = await cspViolations(page);
    await page.goto('/');
    await settle(page);
    await page.locator('main nav a[hreflang="ja"]').click();
    await expect(page).toHaveURL('/ja/');
    expect(await page.evaluate((k) => localStorage.getItem(k), SAVED)).toBe('ja');
    await settle(page);
    await page.goto('/');
    await expect(page).toHaveURL('/ja/');
    expect(problems).toEqual([]);
  });

  test('the header language switcher saves the choice too', async ({ page }) => {
    await page.goto('/en/merge-pdf/');
    await settle(page);
    await page.locator('[data-language-switcher="header"] summary').click();
    await page.locator('[data-language-switcher="header"] a[data-locale-link="es"]').click();
    await expect(page).toHaveURL('/es/unir-pdf/');
    await settle(page);
    await page.goto('/');
    await expect(page).toHaveURL('/es/');
  });

  test('a saved value that is not a built locale is ignored', async ({ page }) => {
    await page.goto('/en/');
    await page.evaluate((k) => {
      localStorage.setItem(k, 'xx');
    }, SAVED);
    await settle(page);
    await page.goto('/');
    await expect(page).toHaveURL('/');
  });
});

test.describe('files for crawlers', () => {
  test('robots.txt disallows app routes and /dev/ and points at the sitemap index', async ({
    request,
  }) => {
    const res = await request.get('/robots.txt');
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain('Disallow: /dev/');
    for (const l of LOCALES) expect(body).toContain(`Disallow: /${l.segment}/workspace/`);
    expect(body).toMatch(/^Sitemap: https:\/\/\S+\/sitemap-index\.xml$/m);
  });

  test('the sitemap index lists one sitemap per locale, each listing only indexable pages', async ({
    request,
  }) => {
    const index = await (await request.get('/sitemap-index.xml')).text();
    for (const l of LOCALES) {
      expect(index).toContain(`/sitemap-${l.segment}.xml</loc>`);
      const res = await request.get(`/sitemap-${l.segment}.xml`);
      expect(res.status()).toBe(200);
      const body = await res.text();
      expect(body).toContain(`/${l.segment}/</loc>`);
      expect(body).not.toMatch(/\/(workspace|viewer|workflows|settings)\/|\/dev\//);
    }
    // Pseudo-locales (built for e2e) are noindex, so they have no sitemap.
    expect(index).not.toMatch(/sitemap-(en-xa|ar-xb)\.xml/);
  });

  test('llms.txt summarises the site', async ({ request }) => {
    const res = await request.get('/llms.txt');
    expect(res.status()).toBe(200);
    expect(await res.text()).toMatch(/^# AnyPDF\n\n> .+\n/);
  });

  test('every hreflang link of a tool page is a page that is served', async ({ page, request }) => {
    await page.goto('/de/pdf-zusammenfuegen/');
    const hrefs = await page
      .locator('link[rel="alternate"][hreflang]')
      .evaluateAll((links) => links.map((l) => new URL((l as HTMLLinkElement).href).pathname));
    expect(hrefs).toHaveLength(LOCALES.length + 1);
    for (const path of hrefs) expect((await request.get(path)).status(), path).toBe(200);
  });
});
