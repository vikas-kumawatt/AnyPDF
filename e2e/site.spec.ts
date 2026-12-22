import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { settle, settleScreen } from './lib/settle.ts';
import { TOOL_IDS, publicLocales, toolSlug } from './locales.ts';

/**
 * P1-01 acceptance: the routes in design.md §3 render, and public pages show their content with
 * JavaScript disabled. Runs against the built site served with dist/_headers, so the production CSP
 * (script hashes, style-src 'self', Trusted Types) applies. Locales come from packages/i18n/locales.json.
 */
const LOCALES = publicLocales();

/**
 * One URL per public route kind in design.md §3 that has content (src/content/, P1-31; no format or
 * comparison pages exist yet). Tool pages use the English slugs here; locales with localised slugs
 * are covered in i18n.spec.ts.
 */
const PUBLIC_ROUTES = [
  '',
  'guides/make-a-pdf-small-enough-to-email/',
  'privacy/',
  'about/',
  'faq/',
  'benchmarks/',
  'licenses/',
];
const APP_ROUTES = ['workspace', 'viewer', 'workflows', 'settings'] as const;

/** Records CSP and Trusted Types violations, console errors and uncaught errors on a page. */
async function watchForProblems(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  await page.exposeFunction('__reportViolation', (v: string) => problems.push(`csp: ${v}`));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      const report = (window as unknown as { __reportViolation: (v: string) => void })
        .__reportViolation;
      report(`${e.effectiveDirective} blocked ${e.blockedURI} (${e.sample})`);
    });
  });
  return problems;
}

test.describe('public routes render with JavaScript disabled', () => {
  test.use({ javaScriptEnabled: false });

  for (const locale of LOCALES) {
    test(`${locale.segment}: every public route kind`, async ({ page }) => {
      const tools = TOOL_IDS.map((id) => `${toolSlug(locale, id)}/`);
      for (const route of [...PUBLIC_ROUTES, ...tools]) {
        const url = `/${locale.segment}/${route}`;
        const response = await page.goto(url);
        // Page after page: none may start mid-load (e2e/lib/settle.ts).
        await settle(page, { javaScriptEnabled: false });
        expect(response?.status(), url).toBe(200);
        await expect(page.locator('html'), url).toHaveAttribute('lang', locale.code);
        await expect(page.locator('html'), url).toHaveAttribute('dir', locale.dir);
        await expect(page.locator('h1'), url).toHaveCount(1);
        await expect(page.getByRole('heading', { level: 1 }), url).toBeVisible();
        await expect(page.locator('header nav a').first(), url).toBeVisible();
      }
    });
  }

  test('tool page: H1, lead and SEO sections are static HTML; the island shows its static state', async ({
    page,
  }) => {
    await page.goto('/en/merge-pdf/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Merge PDF');
    await expect(page.locator('main .lead')).toBeVisible();
    // From the content collection (P1-31): how it works, features, tips, FAQ, related tools, guides,
    // privacy; the FAQ answers are in the HTML and open without JavaScript (<details>).
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      'How it works',
      'Features',
      'Tips',
      'Questions and answers',
      'Related tools',
      'Guides',
      'Privacy',
    ]);
    await expect(page.locator('.ui-howto-step')).toHaveCount(3);
    await expect(page.locator('.ui-faq-item')).toHaveCount(5);
    await page.locator('.ui-faq-question').first().click();
    await expect(page.locator('.ui-faq-answer').first()).toBeVisible();
    const types = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((els) =>
        els.map((e) => (JSON.parse(e.textContent) as { '@type': string })['@type']),
      );
    expect(types).toEqual(
      expect.arrayContaining(['WebApplication', 'BreadcrumbList', 'HowTo', 'FAQPage']),
    );
    await expect(page.locator('[data-tool-id="ORG-01"]')).toHaveAttribute('data-state', 'static');
  });

  test('app routes carry a noscript message', async ({ page }) => {
    // Playwright disables script execution but Chromium still parses <noscript> as raw text, so its
    // content is never rendered here: check the markup instead of visibility.
    for (const route of APP_ROUTES) {
      await page.goto(`/en/${route}/`);
      await settle(page, { javaScriptEnabled: false });
      expect(await page.locator('main noscript').textContent()).toContain('JavaScript');
    }
  });

  test('root page links to every locale', async ({ page }) => {
    await page.goto('/');
    const list = page.locator('main nav');
    for (const locale of LOCALES) {
      await expect(list.locator(`a[href="/${locale.segment}/"]`)).toHaveCount(1);
    }
  });
});

test.describe('with JavaScript', () => {
  test('tool island hydrates under the production CSP with no violations', async ({ page }) => {
    const problems = await watchForProblems(page);
    const response = await page.goto('/en/merge-pdf/');
    const csp = response?.headers()['content-security-policy'] ?? '';
    expect(csp).toMatch(/script-src 'self' 'wasm-unsafe-eval'( 'sha256-[A-Za-z0-9+/=]+')+;/);
    expect(csp).toMatch(/style-src 'self'( 'sha256-[A-Za-z0-9+/=]+')*;/);
    expect(csp).toContain("require-trusted-types-for 'script'");
    expect(csp).not.toContain('unsafe-inline');
    await expect(page.locator('[data-tool-id="ORG-01"]')).toHaveAttribute('data-state', 'ready');
    expect(problems).toEqual([]);
  });

  test('/dev/tokens/ is noindex and renders under the production CSP with no violations', async ({
    page,
  }) => {
    const problems = await watchForProblems(page);
    const response = await page.goto('/dev/tokens/');
    expect(response?.status()).toBe(200);
    expect(response?.headers()['x-robots-tag']).toBe('noindex');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Design tokens');
    // The per-token preview stylesheet loads (style-src 'self') and sets --preview.
    const preview = await page
      .locator('[data-token-row="color.action"] .token-preview')
      .evaluate((el) => getComputedStyle(el).getPropertyValue('--preview').trim());
    expect(preview).not.toBe('');
    expect(problems).toEqual([]);
  });

  test('public pages without islands load no JavaScript', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (r) => {
      if (r.resourceType() === 'script') scripts.push(r.url());
    });
    for (const route of ['', 'privacy/', 'guides/make-a-pdf-small-enough-to-email/']) {
      await page.goto(`/en/${route}`);
      // The next goto must not start mid-load (runs 51020625184, 51027669791; e2e/lib/settle.ts).
      await settle(page);
    }
    expect(scripts).toEqual([]);
  });

  for (const locale of LOCALES.filter((l) => l.segment === 'en' || l.segment === 'ar')) {
    test(`${locale.segment}: app routes mount the TanStack Router shell and navigate client-side`, async ({
      page,
    }) => {
      const problems = await watchForProblems(page);
      const response = await page.goto(`/${locale.segment}/workspace/`);
      expect(response?.headers()['x-robots-tag']).toBe('noindex');
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
      await expect(page.locator('[data-app-route="workspace"]')).toBeVisible();

      let documentRequests = 0;
      page.on('request', (r) => {
        if (r.resourceType() === 'document') documentRequests++;
      });
      for (const route of APP_ROUTES.slice(1)) {
        await page
          .locator('[data-app-shell] nav')
          .locator(`a[href="/${locale.segment}/${route}/"]`)
          .click();
        await expect(page).toHaveURL(`/${locale.segment}/${route}/`);
        await expect(page.locator(`[data-app-route="${route}"] h1`)).toBeVisible();
      }
      expect(documentRequests).toBe(0);
      expect(problems).toEqual([]);
    });
  }

  test('every app route loads directly (deep link or reload)', async ({ page }) => {
    for (const route of APP_ROUTES) {
      await page.goto(`/ja/${route}/`);
      await expect(page.locator(`[data-app-route="${route}"]`)).toBeVisible();
      // The page may still be loading the screen, installing the service worker or loading fonts:
      // the next navigation must not start before that ends (e2e/lib/settle.ts).
      await settleScreen(page, route);
    }
  });

  test('a directory URL without a trailing slash redirects to the slash form', async ({ page }) => {
    await page.goto('/en/merge-pdf');
    await expect(page).toHaveURL('/en/merge-pdf/');
  });

  test('unknown paths get the 404 page', async ({ page }) => {
    const response = await page.goto('/en/no-such-tool/');
    expect(response?.status()).toBe(404);
  });
});
