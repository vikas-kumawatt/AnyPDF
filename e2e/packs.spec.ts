import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test as guarded } from './fixtures.ts';
import { isAllowed } from './lib/origin-guard.ts';
import { usePersistentWebKit } from './lib/persistent-webkit.ts';
import { settle } from './lib/settle.ts';

/**
 * P1-07 acceptance: "a test pack installs, works offline and uninstalls". Runs against the built site
 * served by the preview server (apps/web/scripts/serve.ts, production _headers and CSP), on
 * /dev/packs/ with the synthetic test pack the build writes to dist/packs/dev-test/
 * (apps/web/scripts/lib/test-pack.ts). Checks Cache Storage with the raw browser API, not the package.
 */

/**
 * In WebKit, `context` (and so `page`) is a persistent context (e2e/lib/persistent-webkit.ts): in
 * Playwright's default ephemeral WebKit context, Cache Storage entries are dropped when the page
 * reloads unless the site's service worker happens to be running, so "still installed after a
 * reload" passed or failed by a race with the worker's activation. A person's Safari keeps them.
 */
const test = guarded.extend({
  context: async (
    { context, browserName, playwright, allowedOrigins, baseURL, serviceWorkers },
    use,
  ) => {
    if (browserName !== 'webkit') {
      await use(context);
      return;
    }
    await usePersistentWebKit(
      (dir, options) => playwright.webkit.launchPersistentContext(dir, options),
      baseURL === undefined ? { serviceWorkers } : { baseURL, serviceWorkers },
      allowedOrigins,
      use,
    );
  },
});

const PACK = '/packs/dev-test/';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function open(page: Page): Promise<void> {
  await page.goto('/dev/packs/');
  await expect(page.locator('.dev-packs[data-ready="true"]')).toBeVisible();
}

/**
 * The pack caches (`anypdf-pack-*`). The service worker (P1-04) adds its own precache on every page
 * load, which the pack manager must leave alone, so only pack caches are compared here.
 */
function cacheNames(page: Page): Promise<string[]> {
  return page.evaluate(async () =>
    (await caches.keys()).filter((name) => name.startsWith('anypdf-pack-')),
  );
}

async function manifestVersion(page: Page): Promise<string> {
  const response = await page.request.get(`${PACK}manifest.json`);
  return ((await response.json()) as { version: string }).version;
}

test.describe('pack manager', () => {
  test.beforeEach(async ({ page }) => {
    await open(page);
    expect(await cacheNames(page)).toEqual([]);
  });

  test('a test pack installs, works offline and uninstalls', async ({ page, context }) => {
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    const origin = new URL(page.url()).origin;
    const version = await manifestVersion(page);

    await page.getByRole('button', { name: 'Install the Test pack…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Download the Test pack?' });
    await expect(dialog).toBeVisible();
    // Consent first: the size and the licence are shown, and only the manifest has been fetched.
    await expect(dialog).toContainText('Download size');
    await expect(dialog).toContainText('AnyPDF test pack');
    await expect(dialog).toContainText('Apache-2.0');
    expect(requests.filter((u) => u.includes(PACK))).toEqual([`${origin}${PACK}manifest.json`]);

    await dialog.getByRole('button', { name: /^Download Test/ }).click();
    await expect(dialog).toContainText('Test is ready and works offline.');

    // Every pack request went to this site's /packs/ folder, chunks included.
    const packRequests = requests.filter((u) => u.includes(PACK));
    expect(packRequests.every((u) => u.startsWith(`${origin}${PACK}`))).toBe(true);
    expect(packRequests).toEqual(
      expect.arrayContaining([
        `${origin}${PACK}${version}/data__payload.bin.part000`,
        `${origin}${PACK}${version}/data__payload.bin.part002`,
        `${origin}${PACK}${version}/LICENSE.txt`,
      ]),
    );
    // WebKit also reports `blob:http://127.0.0.1:…/…` requests here; a blob URL carries its creator's
    // origin, so compare origins rather than URL prefixes.
    expect(requests.filter((u) => !isAllowed(u, [origin]))).toEqual([]);
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('[data-pack-status="installed"]')).toContainText(version);
    expect(await cacheNames(page)).toEqual([`anypdf-pack-dev-test@${version}`]);

    // Still installed after a reload.
    await settle(page);
    await page.reload();
    await expect(page.locator('[data-pack-status="installed"]')).toBeVisible();

    // Offline: every file is read from Cache Storage and re-hashed.
    await context.setOffline(true);
    const before = requests.length;
    await page.getByRole('button', { name: 'Read it from this device' }).click();
    await expect(page.locator('[data-pack-check="ok"]')).toContainText(
      '3 files were read from this device, and every checksum matches.',
    );
    expect(requests.slice(before).filter((u) => u.includes(PACK))).toEqual([]);
    const joined = await page.evaluate(
      async (key) => {
        const cache = await caches.open(key.cache);
        const response = await cache.match(
          `${location.origin}/packs/dev-test/${key.version}/data/payload.bin`,
        );
        return {
          size: (await response?.arrayBuffer())?.byteLength,
          type: response?.headers.get('content-type'),
        };
      },
      { cache: `anypdf-pack-dev-test@${version}`, version },
    );
    expect(joined).toEqual({ size: 160 * 1024 + 123, type: 'application/octet-stream' });

    // Uninstall (works offline too): nothing is left in Cache Storage.
    await page.getByRole('button', { name: 'Remove the Test pack' }).click();
    await expect(page.locator('[data-pack-status="none"]')).toBeVisible();
    expect(await cacheNames(page)).toEqual([]);
    await context.setOffline(false);
  });

  test.describe('with a faked or held chunk', () => {
    // `page.route` doesn't see requests that go through a service worker (Playwright documents this
    // and recommends `serviceWorkers: 'block'` with routing). The P1-04 worker claims the page when
    // it first activates, which can be mid-download: in WebKit the chunk then went to the network
    // through the worker's fetch event (it passes /packs/ through) and the real bytes arrived, so the
    // damaged-chunk test saw a good install and the held chunk was never held (measured: 7 of 8 runs
    // where the worker took over mid-download, 0 of 24 with the worker blocked). These tests are
    // about the pack manager, not the worker; downloading under the worker is the first test's job.
    test.use({ serviceWorkers: 'block' });

    test('a damaged chunk is rejected, nothing is kept, and a retry succeeds', async ({ page }) => {
      await page.route('**/packs/dev-test/*/data__payload.bin.part001', (route) =>
        route.fulfill({ status: 200, body: Buffer.alloc(65_536, 7) }),
      );
      await page.getByRole('button', { name: 'Install the Test pack…' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: /^Download Test/ }).click();
      await expect(dialog).toContainText('The Test pack arrived damaged, so it wasn’t kept.');
      expect(await cacheNames(page)).toEqual([]);

      await page.unroute('**/packs/dev-test/*/data__payload.bin.part001');
      await dialog.getByRole('button', { name: 'Try again' }).click();
      await expect(dialog).toContainText('Test is ready and works offline.');
      await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
      await page.getByRole('button', { name: 'Remove the Test pack' }).click();
      await expect(page.locator('[data-pack-status="none"]')).toBeVisible();
    });

    test('shows progress and cancels mid-download without leaving anything', async ({ page }) => {
      let release: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**/packs/dev-test/*/data__payload.bin.part001', async (route) => {
        await held;
        await route.continue().catch(() => undefined);
      });
      await page.getByRole('button', { name: 'Install the Test pack…' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: /^Download Test/ }).click();

      const bar = dialog.locator('progress');
      await expect(bar).toBeVisible();
      await expect
        .poll(() => bar.evaluate((el) => (el as HTMLProgressElement).value))
        .toBeGreaterThan(0);
      expect(await bar.evaluate((el) => (el as HTMLProgressElement).value)).toBeLessThan(1);
      await expect(dialog).toContainText(/ of /);

      await dialog.getByRole('button', { name: 'Cancel download' }).click();
      await expect(dialog).toBeHidden();
      release();
      await expect.poll(() => cacheNames(page)).toEqual([]);
      await expect(page.locator('[data-pack-status="none"]')).toBeVisible();
    });
  });

  test('is noindex, runs under the CSP, and the consent dialog is axe clean', async ({ page }) => {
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
        report(`${e.violatedDirective} ${e.blockedURI}`);
      });
    });
    const response = await page.goto('/dev/packs/');
    expect(response?.headers()['x-robots-tag']).toBe('noindex');
    expect(response?.headers()['content-security-policy']).toContain("connect-src 'self'");
    await expect(page.locator('.dev-packs[data-ready="true"]')).toBeVisible();
    const manifest = await page.request.get(`${PACK}manifest.json`);
    expect(manifest.headers()['cache-control']).toBe('no-cache');

    await page.getByRole('button', { name: 'Install the Test pack…' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => {
        document.documentElement.dataset['theme'] = t;
      }, theme);
      // Buttons fade their background (120 ms in WebKit, measured) while the text colour flips at
      // once; axe must read the settled colours, not a frame mid-fade (WebKit caught one).
      await page.evaluate(() =>
        Promise.allSettled(document.getAnimations().map((a) => a.finished)),
      );
      const { violations } = await new AxeBuilder({ page })
        .withTags(AXE_TAGS)
        .include('dialog')
        .analyze();
      expect(
        violations.map(
          (v) => `${theme} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await cacheNames(page)).toEqual([]);
    expect(problems).toEqual([]);
  });
});
