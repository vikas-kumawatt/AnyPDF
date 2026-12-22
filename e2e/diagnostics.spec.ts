import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { settle } from './lib/settle.ts';

/**
 * P1-23: the diagnostics panel on /dev/diagnostics/, against the built site under the production
 * headers. The origin's storage is filled with file names first (OPFS, Cache Storage, IndexedDB,
 * localStorage, the tab's diagnostics log) and the page is opened with one in its URL; neither the
 * report on screen nor what "Copy diagnostics" copies may contain any of them. The unit test
 * (apps/web/src/features/diagnostics/diagnostics.test.ts) seeds every collector directly. All names
 * are invented.
 */
const NAMES = [
  'Quarterly Zebra Report 2026.pdf',
  'C:\\Users\\Pelican\\Documents\\zebraledger-taxes.pdf',
  'Übersicht-Zebra.pdf',
  '報告書ゼブラ.pdf',
  'تقرير-زيبرا.pdf',
  '🦓 zebra.pdf',
];
const URL_NAME = 'zebra-in-the-url.pdf';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function seedStorage(page: Page): Promise<void> {
  await page.goto('/dev/diagnostics/');
  await page.evaluate(async (names) => {
    // OPFS (missing in WebKit's ephemeral contexts: then there is nothing to seed).
    try {
      const root = await navigator.storage.getDirectory();
      for (const name of names) {
        const safe = name.replace(/[\\/]/g, '_');
        const handle = await root.getFileHandle(safe, { create: true });
        if ('createWritable' in handle) {
          const writable = await handle.createWritable();
          await writable.write(name);
          await writable.close();
        }
      }
    } catch {
      // Unavailable here.
    }
    for (const name of names) {
      const cache = await caches.open(`anypdf-pack-${name}@1`);
      await cache.put(`/packs/${encodeURIComponent(name)}`, new Response(name));
      localStorage.setItem(`anypdf.recent.${name}`, name);
      await new Promise<void>((resolve) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => {
          request.result.close();
          resolve();
        };
        request.onerror = () => {
          resolve();
        };
      });
    }
    // The tab's diagnostics log, written as if a bug had put names in every field.
    sessionStorage.setItem(
      'anypdf.diagnostics',
      JSON.stringify({
        errors: names.map((n) => ({ source: 'engine', code: n, at: Date.now() })),
        jobs: names.map((n) => ({ pool: n, op: n, outcome: n, waitMs: 1, runMs: 2 })),
      }),
    );
  }, NAMES);
}

async function open(page: Page): Promise<void> {
  await page.goto(`/dev/diagnostics/?file=${encodeURIComponent(URL_NAME)}#${URL_NAME}`);
  await expect(page.locator('.diagnostics[data-ready="true"]')).toBeVisible();
}

function expectNoNames(text: string): void {
  const lower = text.toLowerCase();
  expect(lower).not.toContain('zebra');
  expect(text).not.toMatch(/[\\/]|\.pdf\b/i);
  expect(text).toMatch(/^[\x20-\x7e\n]*$/);
  for (const name of [...NAMES, URL_NAME]) expect(text).not.toContain(name);
}

test.describe('diagnostics panel', () => {
  test('neither the report nor the copied text holds a file name', async ({
    page,
    context,
    browserName,
  }) => {
    await seedStorage(page);
    if (browserName === 'chromium') {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    }
    await open(page);
    const report = page.locator('[data-diagnostics-report]');
    const shown = (await report.textContent()) ?? '';
    expect(shown).toContain('AnyPDF diagnostics (schema 1)');
    expect(shown).toMatch(/^app\.commit: (?:[0-9a-f]{12}|unknown)$/m);
    expect(shown).toMatch(/^engine\.pdfium: \d/m);
    const family = { chromium: 'chrome', firefox: 'firefox', webkit: 'safari' }[browserName];
    expect(shown).toMatch(new RegExp(`^browser: ${family} \\d+ `, 'm'));
    expect(shown).toContain('error.engine.unknown-code: 6x');
    expectNoNames(shown);

    await page.getByRole('button', { name: 'Copy diagnostics' }).click();
    const status = page.getByRole('status');
    await expect(status).toBeVisible();
    if (browserName === 'chromium') {
      await expect(status).toContainText('Copied.');
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toBe(shown);
      expectNoNames(copied);
    }
  });

  test('when the clipboard refuses, the report is selected for copying by hand', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) },
      });
    });
    await open(page);
    await page.getByRole('button', { name: 'Copy diagnostics' }).click();
    await expect(page.getByRole('status')).toContainText('Couldn’t copy automatically.');
    const selected = await page.evaluate(() => getSelection()?.toString() ?? '');
    expect(selected).toBe(await page.locator('[data-diagnostics-report]').textContent());
    await expect(page.locator('[data-diagnostics-report]')).toBeFocused();
  });

  test('clearing the log removes recorded errors', async ({ page }) => {
    await page.goto('/dev/diagnostics/');
    await page.evaluate(() => {
      sessionStorage.setItem(
        'anypdf.diagnostics',
        JSON.stringify({ errors: [{ source: 'engine', code: 'out-of-memory', at: 0 }], jobs: [] }),
      );
    });
    await settle(page);
    await open(page);
    const report = page.locator('[data-diagnostics-report]');
    await expect(report).toContainText('error.engine.out-of-memory: 1x');
    await page.getByRole('button', { name: 'Clear recorded errors' }).click();
    await expect(report).toContainText('errors: none');
    expect(await page.evaluate(() => sessionStorage.getItem('anypdf.diagnostics'))).toBeNull();
  });

  test('is noindex, sends nothing, and is axe clean', async ({ page }) => {
    const requests: string[] = [];
    const response = await page.goto('/dev/diagnostics/');
    expect(response?.headers()['x-robots-tag']).toBe('noindex');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('.diagnostics[data-ready="true"]')).toBeVisible();
    // Let what the page starts after load finish first, so only the clicks' requests are seen.
    await settle(page);
    page.on('request', (r) => requests.push(r.method() + ' ' + new URL(r.url()).pathname));
    await page.getByRole('button', { name: 'Refresh' }).click();
    await page.getByRole('button', { name: 'Copy diagnostics' }).click();
    await expect(page.getByRole('status')).toBeVisible();
    // Collecting reads only the pack caches; it never makes a request.
    expect(requests).toEqual([]);
    const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(
      violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    ).toEqual([]);
  });
});
