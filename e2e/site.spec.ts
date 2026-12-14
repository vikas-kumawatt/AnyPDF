import { expect, test, type Page } from '@playwright/test';

/**
 * P1-01 acceptance: the routes in design.md §3 render, and public pages show their content with
 * JavaScript disabled. Runs against the built site served with dist/_headers, so the production CSP
 * (script hashes, style-src 'self', Trusted Types) applies.
 *
 * TODO(P1-19): the locale list duplicates apps/web/src/site/locales.ts until packages/i18n exists.
 */
const LOCALES = [
  { segment: 'en', lang: 'en', dir: 'ltr' },
  { segment: 'es', lang: 'es', dir: 'ltr' },
  { segment: 'fr', lang: 'fr', dir: 'ltr' },
  { segment: 'de', lang: 'de', dir: 'ltr' },
  { segment: 'pt-br', lang: 'pt-BR', dir: 'ltr' },
  { segment: 'ar', lang: 'ar', dir: 'rtl' },
  { segment: 'hi', lang: 'hi', dir: 'ltr' },
  { segment: 'zh-hans', lang: 'zh-Hans', dir: 'ltr' },
  { segment: 'ja', lang: 'ja', dir: 'ltr' },
] as const;

/** One URL per public route kind in design.md §3 (sample entries, see placeholder-content.ts). */
const PUBLIC_ROUTES = [
  '',
  'merge-pdf/',
  'compress-pdf/',
  'convert/heic-to-pdf/',
  'guides/sample-guide/',
  'compare/sample-comparison/',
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
      for (const route of PUBLIC_ROUTES) {
        const url = `/${locale.segment}/${route}`;
        const response = await page.goto(url);
        expect(response?.status(), url).toBe(200);
        await expect(page.locator('html'), url).toHaveAttribute('lang', locale.lang);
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
    await expect(page.getByRole('heading', { level: 2 })).toHaveCount(3);
    await expect(page.locator('main section ol li')).toHaveCount(3);
    await expect(page.locator('[data-tool-id="ORG-01"]')).toHaveAttribute('data-state', 'static');
  });

  test('app routes carry a noscript message', async ({ page }) => {
    // Playwright disables script execution but Chromium still parses <noscript> as raw text, so its
    // content is never rendered here: check the markup instead of visibility.
    for (const route of APP_ROUTES) {
      await page.goto(`/en/${route}/`);
      expect(await page.locator('main noscript').textContent()).toContain('JavaScript');
    }
  });

  test('root page links to every locale', async ({ page }) => {
    await page.goto('/');
    for (const locale of LOCALES) {
      await expect(page.locator(`a[href="/${locale.segment}/"]`)).toHaveCount(1);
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
    for (const route of ['', 'privacy/', 'guides/sample-guide/']) await page.goto(`/en/${route}`);
    expect(scripts).toEqual([]);
  });

  for (const locale of [LOCALES[0], LOCALES[5]]) {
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
