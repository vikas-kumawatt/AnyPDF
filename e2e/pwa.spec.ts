import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Page } from '@playwright/test';
import { expect, test as guarded } from './fixtures.ts';
import { settle } from './lib/settle.ts';

/**
 * P1-04 acceptance: the app installs (manifest and service worker meet Chromium's installability
 * checks) and works with the network off after the first load (ADR-0009).
 * Each test serves its own copy of dist/ with scripts/serve.ts (production _headers, so the CSP and
 * Trusted Types apply), so it can stop the server to go offline, or change sw.js to publish a new
 * version, without touching the shared preview server.
 */

const ROOT = join(import.meta.dirname, '..');
const DIST = join(ROOT, 'apps', 'web', 'dist');

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => {
        resolve(typeof address === 'object' && address ? address.port : 0);
      });
    });
  });
}

interface Site {
  origin: string;
  dir: string;
  stop(): Promise<void>;
}

async function serveCopy(): Promise<Site> {
  const dir = mkdtempSync(join(tmpdir(), 'anypdf-pwa-'));
  cpSync(DIST, dir, { recursive: true });
  const port = await freePort();
  const child: ChildProcess = spawn(
    process.execPath,
    [join(ROOT, 'apps', 'web', 'scripts', 'serve.ts'), String(port), dir],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.stdout?.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('preview:')) resolve();
    });
  });
  let stopped = false;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    dir,
    async stop() {
      if (stopped) return;
      stopped = true;
      await new Promise<void>((resolve) => {
        child.once('exit', () => {
          resolve();
        });
        child.kill();
      });
    },
  };
}

/** CSP and Trusted Types violations, console errors and uncaught errors on a page. */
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

/** Waits until a service worker controls the page, and returns what it cached. */
async function whenControlled(page: Page) {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return {
      scope: reg.scope,
      script: reg.active?.scriptURL ?? '',
      caches: await caches.keys(),
    };
  });
}

/** Waits until the runtime cache holds a URL (the first page is cached by a message to the worker). */
async function waitForCached(page: Page, cache: string, path: string): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        async ([name, url]) => (await (await caches.open(name)).match(url)) !== undefined,
        [cache, path] as const,
      ),
    )
    .toBe(true);
}

let site: Site;

/**
 * Each test gets its own copy of the site on a free port. The origin guard (P1-05) must allow that
 * origin, so the server is a fixture that `allowedOrigins` depends on: a beforeEach hook would run
 * after the guard was already set up with the default origin.
 */
const test = guarded.extend<{ site: Site }>({
  site: [
    async ({}, use) => {
      site = await serveCopy();
      await use(site);
      await site.stop();
      rmSync(site.dir, { recursive: true, force: true });
    },
    { auto: true },
  ],
  allowedOrigins: async ({ site: served }, use) => {
    await use([served.origin]);
  },
});

test.describe('PWA', () => {
  test('the manifest describes the installed app', async ({ request }) => {
    const response = await request.get(`${site.origin}/manifest.webmanifest`);
    expect(response.headers()['content-type']).toContain('application/manifest+json');
    expect(response.headers()['cache-control']).toBe('no-cache');
    const manifest = (await response.json()) as Record<string, unknown> & {
      icons: { src: string; sizes: string; purpose: string }[];
      file_handlers: { action: string; accept: Record<string, string[]> }[];
      share_target: { action: string; method: string; enctype: string };
    };
    expect(manifest).toMatchObject({
      id: '/',
      name: 'AnyPDF',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      launch_handler: { client_mode: 'navigate-new' },
    });
    expect(manifest.icons.map((i) => i.purpose)).toEqual(
      expect.arrayContaining(['any', 'maskable', 'monochrome']),
    );
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    for (const icon of manifest.icons) {
      expect((await request.get(`${site.origin}${icon.src}`)).status(), icon.src).toBe(200);
    }
    expect(manifest.file_handlers[0]?.accept['application/pdf']).toEqual(['.pdf']);
    expect(manifest.share_target).toMatchObject({
      action: '/share-target/',
      method: 'POST',
      enctype: 'multipart/form-data',
    });
    const sw = await request.get(`${site.origin}/sw.js`);
    expect(sw.headers()['cache-control']).toBe('no-cache, no-store, must-revalidate');
  });

  test('a public page with no script file registers the worker under the production CSP', async ({
    page,
  }) => {
    const problems = await watchForProblems(page);
    const scripts: string[] = [];
    page.on('request', (r) => {
      if (r.resourceType() === 'script') scripts.push(r.url());
    });
    await page.goto(`${site.origin}/en/privacy/`);
    const state = await whenControlled(page);
    expect(state.scope).toBe(`${site.origin}/`);
    expect(state.script).toBe(`${site.origin}/sw.js`);
    // Named so that "clear all data" keeps it (packages/storage PRECACHE_PREFIX, ADR-0004 §6).
    expect(state.caches.filter((c) => c.startsWith('anypdf-precache-'))).toHaveLength(1);
    expect(scripts).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('Chromium finds the app installable', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'installability is read through the DevTools protocol');
    await page.goto(`${site.origin}/en/`);
    await whenControlled(page);
    const cdp = await page.context().newCDPSession(page);
    const manifest = (await cdp.send('Page.getAppManifest')) as {
      url: string;
      errors: { message: string }[];
    };
    expect(manifest.url).toBe(`${site.origin}/manifest.webmanifest`);
    expect(manifest.errors).toEqual([]);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    expect(installabilityErrors).toEqual([]);
  });

  test('works with the network off after the first load', async ({ page }) => {
    const problems = await watchForProblems(page);
    // First load: a tool page, then one more page while the worker is in control.
    await page.goto(`${site.origin}/en/merge-pdf/`);
    await whenControlled(page);
    await waitForCached(page, 'anypdf-pages', '/en/merge-pdf/');
    await page.goto(`${site.origin}/ar/about/`);
    await waitForCached(page, 'anypdf-pages', '/ar/about/');
    // The Arabic page needed a script font: it is cached on first use.
    await expect
      .poll(() =>
        page.evaluate(async () =>
          (await (await caches.open('anypdf-fonts')).keys()).some((r) => r.url.includes('arabic')),
        ),
      )
      .toBe(true);

    await site.stop();

    // App routes are precached in every locale.
    await page.goto(`${site.origin}/de/workspace/`);
    await expect(page.locator('[data-app-shell="ready"]')).toBeVisible();
    // The workspace screen is a lazy chunk (P1-25): it must be precached too.
    await expect(page.locator('[data-workspace="ready"]')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    // Pages opened before still work, islands included. Page after page: e2e/lib/settle.ts.
    await settle(page);
    await page.goto(`${site.origin}/en/merge-pdf/`);
    await expect(page.locator('[data-tool-id="ORG-01"]')).toHaveAttribute('data-state', 'ready');
    await settle(page);
    await page.goto(`${site.origin}/ar/about/`);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    // A page never opened gets the offline page in its locale.
    await settle(page);
    await page.goto(`${site.origin}/fr/faq/`);
    await expect(page.locator('[data-offline-page]')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await settle(page);
    await page.goto(`${site.origin}/no-locale-here/`);
    await expect(page.locator('[data-offline-page]')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(problems.filter((p) => !p.includes('ERR_CONNECTION_REFUSED'))).toEqual([]);
  });

  test('a new version shows the update notice and applies on "Reload"', async ({ page }) => {
    const problems = await watchForProblems(page);
    await page.goto(`${site.origin}/en/workspace/`);
    await whenControlled(page);

    // Publish a new worker (any byte change is a new version) and let the page find it.
    appendFileSync(join(site.dir, 'sw.js'), '\n// next version\n');
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.ready).update();
    });
    const notice = page.getByText('A new version of AnyPDF is ready.');
    await expect(notice).toBeVisible();
    // The page keeps working on the old version until the user chooses.
    expect(
      await page.evaluate(async () => (await navigator.serviceWorker.ready).waiting !== null),
    ).toBe(true);

    await Promise.all([
      page.waitForEvent('load'),
      page.getByRole('button', { name: 'Reload' }).click(),
    ]);
    await whenControlled(page);
    expect(
      await page.evaluate(async () => (await navigator.serviceWorker.ready).waiting === null),
    ).toBe(true);
    await expect(page.getByText('A new version of AnyPDF is ready.')).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('the share target keeps the shared files for the viewer, which opens them (P1-16)', async ({
    page,
    site,
  }) => {
    const problems = await watchForProblems(page);
    await page.goto(`${site.origin}/en/`);
    await whenControlled(page);
    const pdf = readFileSync(join(ROOT, 'bench', 'corpus', 'files', 'text', 'report-en-1p.pdf'));
    // What the OS share sheet does: a multipart POST navigation to the share_target action, here
    // with a PDF and a file AnyPDF can't take.
    await Promise.all([
      page.waitForURL(/\/en\/viewer\/\?file=[0-9a-f-]{36}$/, { timeout: 15_000 }),
      page.evaluate((b64) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const form = document.createElement('form');
        form.method = 'post';
        form.enctype = 'multipart/form-data';
        form.action = '/share-target/';
        const input = document.createElement('input');
        input.type = 'file';
        input.name = 'files';
        const files = new DataTransfer();
        files.items.add(new File([bytes], 'shared report.pdf', { type: 'application/pdf' }));
        files.items.add(new File(['x'], 'notes.txt', { type: 'text/plain' }));
        input.files = files.files;
        form.append(input);
        document.body.append(form);
        form.submit();
      }, pdf.toString('base64')),
    ]);
    await expect(page.locator('.viewer[data-first-page="painted"]')).toBeAttached({
      timeout: 15_000,
    });
    await expect(page.locator('[data-error-class="intake/unsupported-type"]')).toBeVisible();
    await expect(page.getByText('Not added: notes.txt')).toBeVisible();
    // Taken and removed: nothing is left in the worker's share cache.
    expect(
      await page.evaluate(async () => (await (await caches.open('anypdf-share')).keys()).length),
    ).toBe(0);
    // A reload opens the stored copy, where there is OPFS (not Playwright's ephemeral WebKit).
    const persistent = await page.evaluate(() =>
      navigator.storage.getDirectory().then(
        () => true,
        () => false,
      ),
    );
    if (!persistent) {
      expect(problems).toEqual([]);
      return;
    }
    await page.reload();
    await expect(page.locator('.viewer[data-first-page="painted"]')).toBeAttached({
      timeout: 15_000,
    });
    expect(problems).toEqual([]);
  });

  test('a share with no files lands on the empty viewer', async ({ page, site }) => {
    await page.goto(`${site.origin}/en/`);
    await whenControlled(page);
    await Promise.all([
      page.waitForURL(`${site.origin}/en/viewer/?source=share`),
      page.evaluate(() => {
        const form = document.createElement('form');
        form.method = 'post';
        form.enctype = 'multipart/form-data';
        form.action = '/share-target/';
        const text = document.createElement('input');
        text.name = 'text';
        text.value = 'shared text';
        form.append(text);
        document.body.append(form);
        form.submit();
      }),
    ]);
    await expect(page.locator('[data-viewer="empty"]')).toBeVisible();
  });
});
