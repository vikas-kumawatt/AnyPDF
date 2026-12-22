import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test as guarded } from './fixtures.ts';
import { usePersistentWebKit } from './lib/persistent-webkit.ts';
import { settle } from './lib/settle.ts';

/**
 * P1-18 acceptance: "every setting persists". Settings (/{locale}/settings/) on the built site under
 * the production CSP. Each setting is changed, the page is reloaded, and the setting is read back from
 * the page and from the browser's own storage (not from the app's code).
 *
 * In WebKit the packs and clear-all tests run in a persistent context (e2e/lib/persistent-webkit.ts):
 * Playwright's ephemeral WebKit has no OPFS and drops Cache Storage entries on reload (memory.md
 * 2026-12-18/19). The "files are not kept" test uses exactly that ephemeral context on purpose.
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

const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

async function openSettings(page: Page, segment = 'en'): Promise<void> {
  await page.goto(`/${segment}/settings/`);
  await expect(page.locator('[data-settings="ready"]')).toBeVisible();
  await expect(page.locator('.settings-languages[data-ready="true"]')).toBeVisible();
  await expect(page.locator('[data-files-kept]')).not.toHaveAttribute(
    'data-files-kept',
    'checking',
  );
  await expect(page.locator('[data-packs="ready"]')).toBeVisible();
  // Tests go on to other pages: none may start while this one still loads (e2e/lib/settle.ts).
  await settle(page);
}

/** Reloads once the page has settled (a navigation started mid-load can fail in WebKit, e2e/lib/settle.ts). */
async function reload(page: Page): Promise<void> {
  await settle(page);
  await page.reload();
}

function stored(page: Page, key: string): Promise<string | null> {
  return page.evaluate((k) => localStorage.getItem(k), key);
}

function packCaches(page: Page): Promise<string[]> {
  return page.evaluate(async () =>
    (await caches.keys()).filter((name) => name.startsWith('anypdf-pack-')),
  );
}

test.describe('settings', () => {
  test('language: a choice persists, opens Settings in it, and "Follow browser" forgets it', async ({
    page,
  }) => {
    await openSettings(page);
    await expect(page.getByRole('radio', { name: 'Follow browser' })).toBeChecked();

    await page.getByRole('radio', { name: 'Deutsch' }).check();
    await expect(page).toHaveURL('/de/settings/');
    await settle(page);
    await openSettings(page, 'de');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    expect(await stored(page, 'anypdf.locale')).toBe('de');
    await reload(page);
    await openSettings(page, 'de');
    await expect(page.getByRole('radio', { name: 'Deutsch' })).toBeChecked();

    // `/` goes to the saved language (P1-29)…
    await page.goto('/');
    await expect(page).toHaveURL('/de/');

    // …until "Follow browser" removes it: the page stays, `/` suggests again.
    await settle(page);
    await openSettings(page, 'de');
    await page.getByRole('radio', { name: 'Follow browser' }).check();
    expect(await stored(page, 'anypdf.locale')).toBeNull();
    await expect(page).toHaveURL('/de/settings/');
    await reload(page);
    await openSettings(page, 'de');
    await expect(page.getByRole('radio', { name: 'Follow browser' })).toBeChecked();
    await page.goto('/');
    await expect(page).toHaveURL('/');
  });

  test('theme: the Settings control and the header switch are one setting, and it persists', async ({
    page,
  }) => {
    await openSettings(page);
    const control = page.locator('select[data-settings-theme]');
    const header = page.locator('#theme-switcher-select');
    await expect(control).toHaveValue('system');

    await control.selectOption('dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(header).toHaveValue('dark');
    expect(await stored(page, 'anypdf.theme')).toBe('dark');

    await reload(page);
    await openSettings(page);
    await expect(control).toHaveValue('dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // A change in the header reaches the Settings control (the boot script sets every control).
    await header.selectOption('light');
    await expect(control).toHaveValue('light');
    await reload(page);
    await openSettings(page);
    await expect(control).toHaveValue('light');
  });

  test('storage: shows the quota, and asking for protection never blocks the page', async ({
    page,
  }) => {
    await openSettings(page);
    await expect(page.locator('[data-storage-usage-text]')).toContainText(/of about|doesn’t say/);
    await expect(page.locator('[data-files-kept="kept"]')).toBeVisible();
    const persistence = page.locator('[data-persistence]');
    await expect(persistence).not.toHaveAttribute('data-persistence', 'checking');

    const ask = page.locator('[data-persistence-ask]');
    if ((await persistence.getAttribute('data-persistence')) === 'denied') {
      await ask.click();
      // Firefox waits for the person's answer (no prompt shows headless), Chromium decides at once:
      // either way the state is shown and the page stays usable while it waits.
      await expect(persistence).toHaveAttribute('data-persistence', /^(asking|granted|refused)$/);
    }
    await page.locator('select[data-settings-theme]').selectOption('dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // The state after a reload is the browser's own answer, read with persisted().
    const persisted = await page.evaluate(() => navigator.storage.persisted());
    await reload(page);
    await openSettings(page);
    await expect(persistence).toHaveAttribute('data-persistence', persisted ? 'granted' : 'denied');
  });

  test('offline packs: a pack downloads after consent, stays after a reload, and is removed', async ({
    page,
  }) => {
    await openSettings(page);
    expect(await packCaches(page)).toEqual([]);
    const pack = page.locator('[data-pack="dev-test"]');
    await expect(pack).toHaveAttribute('data-pack-state', 'none');

    await pack.locator('[data-pack-download]').click();
    const dialog = page.getByRole('dialog', { name: 'Download the Developer test pack?' });
    await expect(dialog).toContainText('AnyPDF test pack');
    await expect(dialog).toContainText('Apache-2.0');
    await dialog.getByRole('button', { name: /^Download Developer test/ }).click();
    await expect(dialog).toContainText('Developer test is ready and works offline.');
    await expect(pack).toHaveAttribute('data-pack-state', 'installed');
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
    expect(await packCaches(page)).toHaveLength(1);

    await reload(page);
    await openSettings(page);
    await expect(pack).toHaveAttribute('data-pack-state', 'installed');
    await pack.locator('[data-pack-check]').click();
    await expect(page.locator('[data-pack-message="checkOk"]')).toBeVisible();

    await pack.locator('[data-pack-remove]').click();
    await expect(pack).toHaveAttribute('data-pack-state', 'none');
    expect(await packCaches(page)).toEqual([]);
    await reload(page);
    await openSettings(page);
    await expect(pack).toHaveAttribute('data-pack-state', 'none');
  });

  test('clear all data removes packs and settings, keeps the offline app by default', async ({
    page,
  }) => {
    await openSettings(page);
    await page.locator('select[data-settings-theme]').selectOption('dark');
    await page.evaluate(() => {
      localStorage.setItem('anypdf.locale', 'en');
    });
    const pack = page.locator('[data-pack="dev-test"]');
    await pack.locator('[data-pack-download]').click();
    const consent = page.getByRole('dialog', { name: 'Download the Developer test pack?' });
    await consent.getByRole('button', { name: /^Download Developer test/ }).click();
    await expect(consent).toContainText('Developer test is ready and works offline.');
    await consent.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(pack).toHaveAttribute('data-pack-state', 'installed');

    await page.locator('[data-clear-all]').click();
    const dialog = page.getByRole('dialog', { name: 'Clear all data?' });
    await expect(dialog).toContainText('every offline pack you downloaded');
    await expect(
      dialog.getByRole('checkbox', { name: 'Also remove the offline app' }),
    ).not.toBeChecked();
    await dialog.locator('[data-clear-confirm]').click();
    await expect(page.locator('[data-clear-result="complete"]')).toBeVisible();

    // Checked with the raw browser APIs.
    expect(await packCaches(page)).toEqual([]);
    expect(await stored(page, 'anypdf.theme')).toBeNull();
    expect(await stored(page, 'anypdf.locale')).toBeNull();
    await expect(page.locator('html')).toHaveAttribute('data-theme-preference', 'system');
    await expect(pack).toHaveAttribute('data-pack-state', 'none');
    await expect(page.getByRole('radio', { name: 'Follow browser' })).toBeChecked();

    await reload(page);
    await openSettings(page);
    await expect(page.locator('select[data-settings-theme]')).toHaveValue('system');
    await expect(pack).toHaveAttribute('data-pack-state', 'none');
  });

  for (const [segment, own] of [
    ['en', []],
    ['ja', ['cjk-ja']],
  ] as const) {
    test(`/${segment}/settings/: the language list downloads no other script's font`, async ({
      page,
    }) => {
      const scripts = new Set<string>();
      page.on('request', (r) => {
        const m = /-(arabic|devanagari|cjk-sc|cjk-ja)(?:-\d+)?\.[^./]+\.woff2$/.exec(r.url());
        if (r.resourceType() === 'font' && m?.[1]) scripts.add(m[1]);
      });
      // openSettings() settles: the fonts the page laid out have loaded (e2e/lib/settle.ts).
      await openSettings(page, segment);
      expect([...scripts].sort()).toEqual([...own]);
    });
  }

  test('is axe clean in light and dark', async ({ page }) => {
    await openSettings(page);
    for (const theme of ['light', 'dark']) {
      await page.locator('select[data-settings-theme]').selectOption(theme);
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
      // Scoped to the screen, as the viewer spec does: the app shell's own nav repeats the header's
      // "Main" landmark on every app route (landmark-unique; still-open.md, not this screen's).
      const results = await new AxeBuilder({ page })
        .withTags(AXE_TAGS)
        .include('[data-app-route="settings"]')
        .analyze();
      expect(results.violations, theme).toEqual([]);
    }
  });
});

// The default context on purpose: in Playwright's ephemeral WebKit there is no OPFS, as in Safari's
// private browsing (Inferred), and Settings must say files won't be kept.
guarded('storage: says whether files are kept after a reload', async ({ page, browserName }) => {
  await page.goto('/en/settings/');
  const kept = page.locator('[data-files-kept]');
  await expect(kept).not.toHaveAttribute('data-files-kept', 'checking');
  if (browserName === 'webkit') {
    await expect(kept).toHaveAttribute('data-files-kept', 'memory');
    await expect(kept).toContainText('Files won’t be kept after this tab closes.');
  } else {
    await expect(kept).toHaveAttribute('data-files-kept', 'kept');
  }
});
