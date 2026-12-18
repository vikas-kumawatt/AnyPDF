import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { OriginGuard, isAllowed, originOf } from './lib/origin-guard.ts';

/**
 * P1-05 acceptance: the zero cross-origin requests guard fails if any request leaves the origin.
 * Two local servers stand in for the app and for "somewhere else": they differ only by port, so they
 * are different origins and nothing leaves the machine. The harness pages have no CSP, so the
 * requests really start (under the app's CSP most of them would be blocked before the guard sees them).
 * 1. The guard records each kind of off-origin request: navigation, fetch, image, dedicated worker,
 *    service worker (Chromium only) and WebSocket; same-origin, data: and blob: URLs are not recorded.
 * 2. The fixture every spec uses fails a test that makes an off-origin request (`test.fail()`: these
 *    tests pass only because the guard fails them).
 */

const HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>guard</title></head><body></body></html>';
const WORKER =
  "onmessage = (e) => fetch(e.data, { mode: 'no-cors' }).catch(() => {}).then(() => postMessage('done'));";
const SW = [
  "self.addEventListener('install', () => self.skipWaiting());",
  "self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));",
  "self.addEventListener('message', (e) => e.waitUntil(fetch(e.data, { mode: 'no-cors' }).catch(() => {}).then(() => e.source.postMessage('done'))));",
].join('\n');

interface Servers {
  app: string;
  other: string;
  /** Paths the "other" origin was asked for, so a test can show the request really happened. */
  hits: string[];
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

const it = test.extend<object, { servers: Servers }>({
  servers: [
    async ({}, use) => {
      const hits: string[] = [];
      const app = createServer((req, res) => {
        const type = (t: string) => ({ 'Content-Type': t, 'Cache-Control': 'no-store' });
        if (req.url === '/worker.js') res.writeHead(200, type('text/javascript')).end(WORKER);
        else if (req.url === '/sw.js') res.writeHead(200, type('text/javascript')).end(SW);
        else if (req.url === '/data.txt') res.writeHead(200, type('text/plain')).end('same');
        else res.writeHead(200, type('text/html')).end(HTML);
      });
      const other = createServer((req, res) => {
        hits.push(req.url ?? '');
        res.writeHead(200, { 'Content-Type': 'text/html' }).end(HTML);
      });
      other.on('upgrade', (req, socket) => {
        hits.push(req.url ?? '');
        socket.destroy();
      });
      const servers = { app: await listen(app), other: await listen(other), hits };
      await use(servers);
      await Promise.all([app, other].map((s) => new Promise((resolve) => s.close(resolve))));
    },
    { scope: 'worker' },
  ],
  // The harness origin is "the app" for these tests.
  allowedOrigins: async ({ servers }, use) => {
    await use([servers.app]);
  },
});

/** Off-origin requests the harness can make, each run from a page on the app origin. */
const ACTIONS: Record<string, (page: Page, target: string) => Promise<unknown>> = {
  navigation: (page, target) => page.goto(target),
  fetch: (page, target) =>
    page.evaluate((url) => fetch(url, { mode: 'no-cors' }).catch(() => undefined), target),
  image: (page, target) =>
    page.evaluate(
      (url) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = img.onerror = resolve;
          img.src = url;
        }),
      target,
    ),
  'dedicated worker': (page, target) =>
    page.evaluate(
      (url) =>
        new Promise((resolve) => {
          const worker = new Worker('/worker.js');
          worker.onmessage = resolve;
          worker.postMessage(url);
        }),
      target,
    ),
  'service worker': (page, target) =>
    page.evaluate(async (url) => {
      const registration = await navigator.serviceWorker.register('/sw.js');
      const worker = registration.installing ?? registration.waiting ?? registration.active;
      if (!worker) throw new Error('no service worker');
      if (worker.state !== 'activated') {
        await new Promise<void>((resolve) => {
          worker.addEventListener('statechange', () => {
            if (worker.state === 'activated') resolve();
          });
        });
      }
      await new Promise((resolve) => {
        navigator.serviceWorker.addEventListener('message', resolve, { once: true });
        worker.postMessage(url);
      });
      await registration.unregister();
    }, target),
  websocket: (page, target) =>
    page.evaluate(
      (url) =>
        new Promise((resolve) => {
          const ws = new WebSocket(url.replace(/^http/, 'ws'));
          ws.onerror = ws.onclose = resolve;
        }),
      target,
    ),
};

test.describe('originOf / isAllowed', () => {
  test('classifies URLs', () => {
    const app = ['http://127.0.0.1:4321'];
    expect(isAllowed('http://127.0.0.1:4321/en/', app)).toBe(true);
    expect(isAllowed('ws://127.0.0.1:4321/hmr', app)).toBe(true);
    expect(isAllowed('blob:http://127.0.0.1:4321/0c6d0a3e', app)).toBe(true);
    expect(isAllowed('data:text/plain,hi', app)).toBe(true);
    expect(isAllowed('about:blank', app)).toBe(true);
    expect(isAllowed('http://localhost:4321/en/', app)).toBe(false);
    expect(isAllowed('http://127.0.0.1:4322/', app)).toBe(false);
    expect(isAllowed('https://127.0.0.1:4321/', app)).toBe(false);
    expect(isAllowed('https://fonts.example.com/a.woff2', app)).toBe(false);
    expect(isAllowed('blob:https://example.com/0c6d0a3e', app)).toBe(false);
    expect(originOf('wss://example.com/socket')).toBe('https://example.com');
  });
});

it.describe('the guard records every off-origin request', () => {
  for (const [kind, action] of Object.entries(ACTIONS)) {
    it(kind, async ({ browser, browserName, servers }) => {
      it.skip(
        kind === 'service worker' && browserName !== 'chromium',
        'Playwright reports service-worker requests in Chromium only',
      );
      const context = await browser.newContext();
      const guard = await OriginGuard.attach(context, [servers.app]);
      const page = await context.newPage();
      await page.goto(`${servers.app}/`);
      const path = `/${kind.replace(' ', '-')}-${String(Date.now())}`;
      await action(page, `${servers.other}${path}`);
      await context.close();
      expect(guard.violations.map((v) => v.url)).toContainEqual(
        expect.stringContaining(
          `${servers.other.replace(/^http/, kind === 'websocket' ? 'ws' : 'http')}${path}`,
        ),
      );
      // The request really left the page: the other origin saw it.
      expect(servers.hits).toContain(path);
    });
  }

  it('same-origin, data: and blob: requests are not recorded', async ({ browser, servers }) => {
    const context = await browser.newContext();
    const guard = await OriginGuard.attach(context, [servers.app]);
    const page = await context.newPage();
    await page.goto(`${servers.app}/`);
    await page.evaluate(async () => {
      await fetch('/data.txt');
      await fetch('data:text/plain,local');
      const url = URL.createObjectURL(new Blob(['local']));
      await new Promise((resolve) => {
        const img = new Image();
        img.onload = img.onerror = resolve;
        img.src = url;
      });
    });
    await context.close();
    expect(guard.violations).toEqual([]);
  });
});

it.describe('the fixture fails a test whose page leaves the origin', () => {
  // Each test below must fail, and only the guard can fail it: the bodies assert nothing that could.
  for (const kind of ['navigation', 'fetch', 'dedicated worker', 'websocket']) {
    it(`${kind} → test fails`, async ({ page, servers }) => {
      it.fail(true, 'The origin guard must fail this test');
      await page.goto(`${servers.app}/`);
      const action = ACTIONS[kind];
      if (!action) throw new Error(kind);
      await action(page, `${servers.other}/fixture-${kind.replace(' ', '-')}`);
    });
  }

  it('a page that stays on the origin passes', async ({ page, servers }) => {
    await page.goto(`${servers.app}/`);
    await page.evaluate(() => fetch('/data.txt').then((r) => r.text()));
  });
});
