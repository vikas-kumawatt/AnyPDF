import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

/**
 * P1-05 acceptance: the Astro dev server sends the same security headers as production, with only the
 * documented dev relaxations (apps/web/scripts/lib/dev-headers.ts, DEV_CSP_RELAXATIONS), and the
 * pages work under them: no CSP or Trusted Types violation, Vite's hot-update socket connects, and
 * islands hydrate. The origin guard covers these pages too, with the dev server as the app's origin.
 * Production headers come from the e2e web server (the built site with dist/_headers).
 * One dev server per worker; Chromium only, because the check is about the server, not the browser.
 */
test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'Checks the server; one browser is enough',
);
// One worker runs the whole file, so one dev server on one port.
test.describe.configure({ mode: 'serial' });

const repo = resolve(import.meta.dirname, '..');
const DEV_PORT = Number(process.env['E2E_DEV_PORT'] ?? 4399);
const devOrigin = `http://127.0.0.1:${String(DEV_PORT)}`;

let server: ChildProcess | undefined;
let cache = '';

test.beforeAll(async () => {
  test.setTimeout(120_000);
  cache = mkdtempSync(join(tmpdir(), 'anypdf-dev-e2e-'));
  const child = spawn(
    process.execPath,
    [join(repo, 'e2e/lib/dev-server.ts'), String(DEV_PORT), cache],
    { cwd: join(repo, 'apps/web'), stdio: ['ignore', 'pipe', 'pipe'] },
  );
  server = child;
  let stderr = '';
  child.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
  await new Promise<void>((ready, fail) => {
    child.stdout.on('data', (d: Buffer) => {
      if (d.toString().includes('ready ')) ready();
    });
    child.on('exit', (code) => {
      fail(new Error(`dev server exited (${String(code)}): ${stderr}`));
    });
  });
});

test.afterAll(() => {
  server?.kill('SIGTERM');
  rmSync(cache, { recursive: true, force: true });
});

test.use({
  allowedOrigins: async ({}, use) => {
    await use([devOrigin]);
  },
});

const directives = (csp: string) =>
  new Map(
    csp.split(';').map((p) => {
      const [name = '', ...sources] = p.trim().split(/\s+/);
      return [name, sources] as const;
    }),
  );

/** Security headers by name; Cache-Control and the transport headers aren't security headers. */
function securityHeaders(all: Record<string, string>): Record<string, string> {
  const names = [
    'cross-origin-opener-policy',
    'cross-origin-embedder-policy',
    'cross-origin-resource-policy',
    'content-security-policy',
    'referrer-policy',
    'permissions-policy',
    'x-content-type-options',
    'x-frame-options',
    'x-robots-tag',
  ];
  return Object.fromEntries(names.filter((n) => n in all).map((n) => [n, all[n] ?? '']));
}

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

for (const path of ['/en/', '/en/merge-pdf/', '/en/workspace/', '/dev/ui/']) {
  test(`${path}: same security headers as production, apart from the dev relaxations`, async ({
    request,
    baseURL,
  }) => {
    // `request` is Node-side (APIRequestContext), outside the browser and the guard.
    const dev = securityHeaders((await request.get(devOrigin + path)).headers());
    const prod = securityHeaders((await request.get(`${baseURL ?? ''}${path}`)).headers());
    expect(Object.keys(dev).sort()).toEqual(Object.keys(prod).sort());
    for (const name of Object.keys(prod)) {
      if (name !== 'content-security-policy') expect(dev[name], name).toBe(prod[name]);
    }
    const devCsp = directives(dev['content-security-policy'] ?? '');
    const prodCsp = directives(prod['content-security-policy'] ?? '');
    expect([...devCsp.keys()]).toEqual([...prodCsp.keys()]);
    for (const [name, sources] of prodCsp) {
      const devSources = devCsp.get(name) ?? [];
      if (name === 'style-src') {
        expect(devSources, name).toEqual(["'self'", "'unsafe-inline'"]);
      } else if (name === 'script-src') {
        // Same non-hash sources; hashes differ because dev pages carry dev-only inline scripts.
        const plain = (s: string[]) => s.filter((x) => !x.startsWith("'sha256-"));
        expect(plain(devSources), name).toEqual(plain(sources));
      } else {
        expect(devSources, name).toEqual(sources);
      }
    }
  });
}

test('dev pages run under the dev CSP: islands hydrate, hot updates connect, no violation', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const problems = await watchForProblems(page);
  const connected = page.waitForEvent('console', (m) => m.text().includes('[vite] connected'));
  const socket = page.waitForEvent('websocket');
  await page.goto(`${devOrigin}/en/workspace/`);
  await expect(page.locator('[data-app-route="workspace"]')).toBeVisible({ timeout: 60_000 });
  expect(new URL((await socket).url()).host).toBe(new URL(devOrigin).host);
  await connected;
  await page.goto(`${devOrigin}/en/merge-pdf/`);
  await page.waitForLoadState('networkidle');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(problems).toEqual([]);
});
