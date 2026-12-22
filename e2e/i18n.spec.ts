import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { settle, settleScreen } from './lib/settle.ts';
import { TOOL_IDS, localeBySegment, pseudoLocales, publicLocales, toolSlug } from './locales.ts';

/**
 * P1-19 acceptance (PLAT-07): switching language keeps the current page; the pseudo-locales en-XA
 * (40% longer, accented) and ar-XB (right-to-left) render without overflow. The e2e build includes
 * the pseudo-locales (ANYPDF_PSEUDO_LOCALES=1 in playwright.config.ts). "Literal strings fail CI" is
 * covered by ESLint (eslint.config.js) and its test in packages/i18n/scripts/lint.test.ts.
 */
const EN = localeBySegment('en');

/** Every page kind, as a path after /{locale}/ (tool pages get each locale's slug). */
function routesFor(segment: string): string[] {
  const locale = localeBySegment(segment);
  return [
    '',
    ...TOOL_IDS.map((id) => `${toolSlug(locale, id)}/`),
    'guides/make-a-pdf-small-enough-to-email/',
    'privacy/',
    'about/',
    'faq/',
    'benchmarks/',
    'licenses/',
    'workspace/',
    'viewer/',
    'workflows/',
    'settings/',
  ].map((r) => `/${segment}/${r}`);
}

/** The header switcher's links: locale segment → href. */
async function switcherLinks(page: Page): Promise<Map<string, string>> {
  const links = page.locator('[data-language-switcher="header"] a[data-locale-link]');
  const out = new Map<string, string>();
  for (const a of await links.all()) {
    out.set((await a.getAttribute('data-locale-link')) ?? '', (await a.getAttribute('href')) ?? '');
  }
  return out;
}

test.describe('language switcher keeps the page', () => {
  test.use({ javaScriptEnabled: false });
  /** Before each navigation: the page must not still be loading (e2e/lib/settle.ts). */
  const settled = (page: Page) => settle(page, { javaScriptEnabled: false });

  test('tool page: localised slugs in both directions, without JavaScript', async ({ page }) => {
    await page.goto('/en/merge-pdf/');
    await settled(page);
    const header = page.locator('[data-language-switcher="header"]');
    await header.locator('summary').click();
    await header.locator('a[hreflang="de"]').click();
    await expect(page).toHaveURL('/de/pdf-zusammenfuegen/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await expect(page.locator('[data-tool-id="ORG-01"]')).toHaveCount(1);

    await settled(page);
    await page.locator('[data-language-switcher="footer"] a[hreflang="es"]').click();
    await expect(page).toHaveURL('/es/unir-pdf/');
    await settled(page);
    await page.locator('[data-language-switcher="footer"] a[hreflang="ar"]').click();
    await expect(page).toHaveURL('/ar/merge-pdf/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await settled(page);
    await page.locator('[data-language-switcher="footer"] a[hreflang="en"]').click();
    await expect(page).toHaveURL('/en/merge-pdf/');
  });

  test('every page kind links to itself in every locale, reciprocally', async ({ page }) => {
    // Visits every page kind and checks every locale's links: about 26 s alone in Chromium, over the
    // 30 s default under a full parallel run once P1-04 and P1-29 added to each page's head.
    test.slow();
    const locales = [...publicLocales(), ...pseudoLocales()];
    for (const from of routesFor(EN.segment)) {
      await page.goto(from);
      await settled(page);
      const links = await switcherLinks(page);
      expect([...links.keys()], from).toEqual(locales.map((l) => l.segment));
      expect(
        await page.locator('[data-language-switcher="footer"] a[data-locale-link]').count(),
      ).toBe(locales.length);
      expect(links.get('en'), from).toBe(from);
      for (const locale of locales) {
        const to = links.get(locale.segment) ?? '';
        expect(to, `${from} → ${locale.segment}`).toMatch(new RegExp(`^/${locale.segment}/`));
        const response = await page.goto(to);
        await settled(page);
        expect(response?.status(), to).toBe(200);
        await expect(page.locator('html'), to).toHaveAttribute('lang', locale.code);
        await expect(page.locator('html'), to).toHaveAttribute('dir', locale.dir);
        // The page in the other locale links back to where we started.
        expect((await switcherLinks(page)).get('en'), to).toBe(from);
        await expect(
          page.locator(`[data-language-switcher="header"] a[aria-current="true"]`),
          to,
        ).toHaveAttribute('hreflang', locale.hreflang);
      }
    }
  });

  test('a localised 404 page for each locale prefix', async ({ page }) => {
    for (const locale of publicLocales()) {
      const response = await page.goto(`/${locale.segment}/no-such-page/`);
      await settled(page);
      expect(response?.status()).toBe(404);
      await expect(page.locator('html')).toHaveAttribute('lang', locale.code);
    }
  });
});

test('app shell: after client-side navigation the switcher points at the current screen', async ({
  page,
}) => {
  await page.goto('/es/workspace/');
  await settleScreen(page, 'workspace');
  await page.locator('[data-app-shell] nav a[href="/es/viewer/"]').click();
  // The screen itself, not the viewer's loading fallback: the footer moves when the screen renders.
  await settleScreen(page, 'viewer');
  const links = await switcherLinks(page);
  expect(links.get('ja')).toBe('/ja/viewer/');
  expect(links.get('ar-xb')).toBe('/ar-xb/viewer/');
  await page.locator('[data-language-switcher="footer"] a[hreflang="ja"]').click();
  await expect(page).toHaveURL('/ja/viewer/');
  await expect(page.locator('[data-app-route="viewer"]')).toBeVisible();
});

test('the tool island formats ICU plurals with the page locale after hydration', async ({
  page,
}) => {
  await page.goto('/en/merge-pdf/');
  await expect(page.locator('[data-file-count]')).toHaveText('No files added');
  await settle(page);
  await page.goto('/en-xa/merge-pdf/');
  await expect(page.locator('[data-tool-id="ORG-01"]')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator('[data-file-count]')).toHaveText(/^\[.*\]$/);
});

/**
 * Overflow: the page must not scroll sideways, and no element may stick out of the viewport or be
 * clipped by its own box (text cut off in a fixed-width or overflow:hidden container).
 */
async function overflowProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth)
      problems.push(
        `page scrolls sideways: ${String(root.scrollWidth)} > ${String(root.clientWidth)}`,
      );
    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className}` : ''} "${(el.textContent || '').trim().slice(0, 40)}"`;
    for (const el of document.body.querySelectorAll('*')) {
      if (!(el instanceof HTMLElement) || el.closest('.visually-hidden')) continue;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.left < -1 || rect.right > root.clientWidth + 1)
        problems.push(`outside the viewport: ${describe(el)}`);
      // The breadcrumb's current page is cut with an ellipsis on purpose: the H1 below shows it in
      // full, and a trail that wraps moved the page when fonts swapped (base.css, P1-31).
      if (el.matches('.breadcrumb [aria-current="page"]')) continue;
      const clips = /hidden|clip|scroll|auto/.test(style.overflowX + style.overflowY);
      if (clips && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1))
        problems.push(`clipped: ${describe(el)}`);
    }
    return problems;
  });
}

for (const locale of pseudoLocales()) {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 360, height: 740 },
  ]) {
    test(`${locale.code} renders without overflow at ${String(viewport.width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      for (const url of routesFor(locale.segment)) {
        const response = await page.goto(url);
        expect(response?.status(), url).toBe(200);
        await expect(page.locator('html'), url).toHaveAttribute('dir', locale.dir);
        await expect(page.locator('h1'), url).toBeVisible();
        // Open the header switcher too: its list must fit as well.
        await page.locator('[data-language-switcher="header"] summary').click();
        expect(await overflowProblems(page), url).toEqual([]);
        // Not network idle: it waited at least 500 ms per page (over half of this loop's 30 s under
        // CI load) and can hang in Firefox (run 51041582800). See e2e/lib/settle.ts.
        await settle(page);
      }
    });
  }
}

test('pseudo-locales are really transformed (not English)', async ({ page }) => {
  await page.goto('/en-xa/');
  const h1 = (await page.locator('h1').textContent()) ?? '';
  expect(h1).toMatch(/^\[.+\]$/);
  expect(h1).not.toContain('PDF tools');
  await settle(page);
  await page.goto('/ar-xb/');
  expect(await page.locator('h1').textContent()).toContain('‮');
});
