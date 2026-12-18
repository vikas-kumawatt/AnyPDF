import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Page } from '@playwright/test';
import { expect, test as guarded } from './fixtures.ts';
import { OriginGuard } from './lib/origin-guard.ts';
import { build, type Rolldown } from 'vite';

/**
 * P1-06 acceptance: "Clear all data" leaves OPFS, IndexedDB and caches empty (ADR-0004 §3.6).
 * The storage package is bundled with Vite and served from localhost (a secure context, so OPFS,
 * Cache Storage and service workers exist), under the production CSP and Trusted Types.
 * Every byte written here is synthetic; no file name is logged.
 *
 * WebKit has OPFS only in a persistent session: in Playwright's default (ephemeral) context,
 * `navigator.storage.getDirectory()` rejects with `UnknownError`, in the page and in workers
 * (WebKit 26.6, 2026-12-18). So in WebKit the OPFS tests run in a persistent context, and the last
 * test checks the memory fallback in an ephemeral one (elsewhere with `getDirectory` made to reject).
 */

/**
 * In WebKit, `context` (and so `page`) is a persistent context with its own profile folder and its
 * own origin guard (e2e/fixtures.ts guards only the default context). Elsewhere it is the default.
 */
const test = guarded.extend({
  context: async ({ context, browserName, playwright, allowedOrigins }, use) => {
    if (browserName !== 'webkit') {
      await use(context);
      return;
    }
    const profile = await mkdtemp(join(tmpdir(), 'anypdf-webkit-'));
    const persistent = await playwright.webkit.launchPersistentContext(profile);
    const guard = await OriginGuard.attach(persistent, allowedOrigins);
    try {
      await use(persistent);
    } finally {
      await persistent.close();
      await rm(profile, { recursive: true, force: true });
    }
    expect(guard.violations, guard.report()).toEqual([]);
  },
});

const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; require-trusted-types-for 'script'";

const HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>storage</title>' +
  '<script type="module" src="/harness.js"></script></head><body></body></html>';

// A do-nothing service worker, only so clear-all has a registration to remove.
const SW = "self.addEventListener('install', () => self.skipWaiting());";

let server: Server;
let origin: string;

test.beforeAll(async () => {
  const output = (await build({
    configFile: false,
    logLevel: 'silent',
    worker: { format: 'es' },
    build: {
      write: false,
      minify: false,
      lib: {
        entry: fileURLToPath(new URL('./storage/harness.ts', import.meta.url)),
        formats: ['es'],
        fileName: 'harness',
      },
    },
  })) as Rolldown.RolldownOutput[] | Rolldown.RolldownOutput;
  // The harness and the storage worker bundle (`?worker&url`), by served path.
  const scripts = new Map<string, string | Uint8Array>();
  for (const out of (Array.isArray(output) ? output : [output]).flatMap((o) => o.output)) {
    scripts.set(`/${out.fileName}`, out.type === 'chunk' ? out.code : out.source);
  }
  if (!scripts.has('/harness.js')) throw new Error('harness bundle missing');

  server = createServer((req, res) => {
    const headers = { 'Content-Security-Policy': CSP, 'Cache-Control': 'no-store' };
    const script = scripts.get(req.url ?? '');
    if (script !== undefined) {
      res.writeHead(200, { ...headers, 'Content-Type': 'text/javascript' }).end(script);
    } else if (req.url === '/sw.js') {
      res.writeHead(200, { ...headers, 'Content-Type': 'text/javascript' }).end(SW);
    } else if (req.url === '/' || req.url?.startsWith('/?')) {
      res.writeHead(200, { ...headers, 'Content-Type': 'text/html' }).end(HTML);
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://localhost:${String((server.address() as AddressInfo).port)}`;
});

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

// The harness server is the app for these tests: the origin guard (e2e/fixtures.ts) allows only it.
test.use({
  allowedOrigins: async ({}, use) => {
    await use([origin]);
  },
});

async function load(page: Page): Promise<void> {
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => 'anypdfStorage' in window);
}

/** What is actually in each store, read with the raw browser APIs, not the package. */
async function inventory(page: Page) {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const opfs: string[] = [];
    for await (const name of root.keys()) opfs.push(name);
    const databases = (await indexedDB.databases()).map((d) => d.name ?? '');
    const cacheNames = await caches.keys();
    const workers = (await navigator.serviceWorker.getRegistrations()).length;
    return { opfs, databases, caches: cacheNames, workers, local: localStorage.length };
  });
}

/** Puts something in every store the app uses, plus things the app didn't create. */
async function populate(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const s = await window.anypdfStorage.openStorage();
    const bytes = new Uint8Array(256 * 1024).map((_, i) => i % 251);
    const file = await s.files.put({ name: 'synthetic.pdf', type: 'application/pdf', data: bytes });
    await s.files.update(file.id, new Blob([bytes.slice(0, 1000)]), 'TEST-01');
    await s.db.settings.put({ key: 'theme', value: 'dark' });
    s.db.close();

    // An OPFS entry outside our folder, and a database we didn't create.
    const root = await navigator.storage.getDirectory();
    await root.getDirectoryHandle('stray', { create: true });
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('stray-db', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('x');
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
      req.onerror = () => {
        reject(new Error('open failed'));
      };
    });

    // A downloaded pack (P1-07) and the app precache (P1-04).
    const pack = await caches.open('anypdf-packs-ocr-eng');
    await pack.put('/packs/ocr-eng/eng.traineddata', new Response(new Uint8Array(64)));
    const pre = await caches.open(`${window.anypdfStorage.PRECACHE_PREFIX}-v2-test`);
    await pre.put('/index.html', new Response('<!doctype html>'));

    localStorage.setItem('anypdf:test', '1');
    // Under `require-trusted-types-for 'script'` register() needs a TrustedScriptURL (P1-04 too).
    interface TrustedTypes {
      createPolicy(
        name: string,
        rules: { createScriptURL: (url: string) => string },
      ): { createScriptURL(url: string): string };
    }
    const tt = (window as { trustedTypes?: TrustedTypes }).trustedTypes;
    const url = tt
      ? tt.createPolicy('test-sw', { createScriptURL: (u) => u }).createScriptURL('/sw.js')
      : '/sw.js';
    await navigator.serviceWorker.register(url);
    await navigator.serviceWorker.ready;
  });
}

test.describe('storage package', () => {
  test.beforeEach(async ({ page }) => {
    await load(page);
  });

  test('keeps files in OPFS across a reload and reconciles orphans', async ({ page }) => {
    const id = await page.evaluate(async () => {
      const s = await window.anypdfStorage.openStorage();
      if (s.blobs.kind !== 'opfs') throw new Error('expected OPFS');
      const record = await s.files.put({ name: 'synthetic.pdf', data: new Uint8Array([1, 2, 3]) });
      // Simulate a crash between the two stores: a blob without a record.
      await s.blobs.write('orphan', new Uint8Array([9]));
      s.db.close();
      return record.id;
    });

    await page.reload();
    await page.waitForFunction(() => 'anypdfStorage' in window);
    const after = await page.evaluate(async (fileId) => {
      const s = await window.anypdfStorage.openStorage(); // runs reconcile()
      const file = await s.files.open(fileId);
      const bytes = [...new Uint8Array(await file.arrayBuffer())];
      const orphanLeft = await s.blobs.has('orphan');
      await s.clearAll({ includeOfflineApp: true });
      return { bytes, orphanLeft, persistent: s.files.persistent, name: file.name };
    }, id);
    expect(after).toEqual({
      bytes: [1, 2, 3],
      orphanLeft: false,
      persistent: true,
      name: 'synthetic.pdf',
    });
  });

  test('clear all with the offline app leaves OPFS, IndexedDB and caches empty', async ({
    page,
  }) => {
    await populate(page);
    const before = await inventory(page);
    expect(before.opfs.length).toBeGreaterThan(1);
    expect(before.databases).toEqual(expect.arrayContaining(['anypdf', 'stray-db']));
    expect(before.caches.length).toBe(2);
    expect(before.workers).toBe(1);

    const report = await page.evaluate(async () => {
      const s = await window.anypdfStorage.openStorage();
      return s.clearAll({ includeOfflineApp: true });
    });
    expect(report.complete).toBe(true);
    expect(report.serviceWorkersUnregistered).toBe(1);

    expect(await inventory(page)).toEqual({
      opfs: [],
      databases: [],
      caches: [],
      workers: 0,
      local: 0,
    });
  });

  test('clear all by default keeps only the offline app precache', async ({ page }) => {
    await populate(page);
    const report = await page.evaluate(() => window.anypdfStorage.clearAllData());
    expect(report.complete).toBe(true);
    expect(report.precacheKept).toEqual(['anypdf-precache-v2-test']);

    const after = await inventory(page);
    expect(after).toEqual({
      opfs: [],
      databases: [],
      caches: ['anypdf-precache-v2-test'],
      workers: 1,
      local: 0,
    });
    // Clean up for the next test in this context.
    await page.evaluate(() => window.anypdfStorage.clearAllData({ includeOfflineApp: true }));
  });

  test('another open tab does not block clearing the database', async ({ page, context }) => {
    const other = await context.newPage();
    await load(other);
    await other.evaluate(async () => {
      const s = await window.anypdfStorage.openStorage();
      await s.files.put({ name: 'synthetic.pdf', data: new Uint8Array([1]) });
      // Keep the connection open in this tab.
      (window as unknown as { held: unknown }).held = s;
    });

    const report = await page.evaluate(() =>
      window.anypdfStorage.clearAllData({ blockedTimeoutMs: 3_000 }),
    );
    expect(report.complete).toBe(true);
    expect((await inventory(page)).databases).toEqual([]);
    await other.close();
  });

  test('persistence and quota report sane values', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const s = window.anypdfStorage;
      const before = await s.getStorageEstimate();
      const storage = await s.openStorage();
      await storage.files.put({ name: 'synthetic.pdf', data: new Uint8Array(2 * 1024 * 1024) });
      const after = await s.getStorageEstimate();
      const persistence = await s.getPersistence();
      await storage.clearAll({ includeOfflineApp: true });
      return { before, after, persistence };
    });
    expect(result.after.quota).toBeGreaterThan(0);
    expect(result.after.usage).toBeGreaterThan(result.before.usage);
    expect(['ok', 'low', 'critical']).toContain(result.after.level);
    expect(['granted', 'denied']).toContain(result.persistence);
  });

  test('without createWritable (Safari before 26), writes go through the storage worker', async ({
    page,
  }) => {
    // Remove the main-thread write API before any script runs, as in Safari before 26 (Inferred).
    // Workers keep theirs, and createSyncAccessHandle exists only in workers anyway.
    await page.addInitScript(() => {
      delete (FileSystemFileHandle.prototype as { createWritable?: unknown }).createWritable;
    });
    await load(page);
    const result = await page.evaluate(async () => {
      const s = window.anypdfStorage;
      const canWriteHere = s.OpfsBlobStore.canWrite();
      const withoutWorker = (await s.openBlobStore()).kind;
      const storage = await s.openStorage({ blobWorker: s.blobWorker });
      const bytes = new Uint8Array(3 * 1024 * 1024).map((_, i) => i % 253);
      const fromBytes = await storage.files.put({ name: 'synthetic.pdf', data: bytes });
      const fromStream = await storage.files.put({
        name: 'synthetic-2.pdf',
        data: new Blob([bytes.slice(0, 4096)]).stream(),
      });
      const back = new Uint8Array(await (await storage.files.open(fromBytes.id)).arrayBuffer());
      const same = back.length === bytes.length && back.every((v, i) => v === bytes[i]);
      const streamed = (await storage.files.open(fromStream.id)).size;
      storage.db.close();
      return {
        canWriteHere,
        withoutWorker,
        kind: storage.blobs.kind,
        persistent: storage.files.persistent,
        same,
        streamed,
        id: fromBytes.id,
      };
    });
    expect(result).toMatchObject({
      canWriteHere: false,
      withoutWorker: 'memory',
      kind: 'opfs',
      persistent: true,
      same: true,
      streamed: 4096,
    });

    // The file is really in OPFS: it survives a reload.
    await load(page);
    const size = await page.evaluate(async (id) => {
      const storage = await window.anypdfStorage.openStorage({
        blobWorker: window.anypdfStorage.blobWorker,
      });
      const file = await storage.files.open(id);
      await storage.clearAll({ includeOfflineApp: true });
      return file.size;
    }, result.id);
    expect(size).toBe(3 * 1024 * 1024);
  });

  test('where OPFS has no root (WebKit ephemeral sessions), files fall back to memory', async ({
    browser,
    browserName,
    allowedOrigins,
  }) => {
    // A fresh default context: ephemeral in every browser. Only WebKit lacks OPFS there, so the
    // others are given a getDirectory() that rejects the way WebKit's does.
    const ephemeral = await browser.newContext();
    const guard = await OriginGuard.attach(ephemeral, allowedOrigins);
    const page = await ephemeral.newPage();
    if (browserName !== 'webkit') {
      await page.addInitScript(() => {
        StorageManager.prototype.getDirectory = () =>
          Promise.reject(new DOMException('transient', 'UnknownError'));
      });
    }
    await load(page);
    const result = await page.evaluate(async () => {
      const s = window.anypdfStorage;
      const opfsRoot = await navigator.storage.getDirectory().then(
        () => true,
        () => false,
      );
      const storage = await s.openStorage({ blobWorker: s.blobWorker });
      const record = await storage.files.put({
        name: 'synthetic.pdf',
        data: new Uint8Array([4, 5, 6]),
      });
      const bytes = [...new Uint8Array(await (await storage.files.open(record.id)).arrayBuffer())];
      const report = await storage.clearAll({ includeOfflineApp: true });
      return {
        opfsRoot,
        kind: storage.blobs.kind,
        persistent: storage.files.persistent,
        bytes,
        complete: report.complete,
      };
    });
    await ephemeral.close();
    expect(guard.violations, guard.report()).toEqual([]);
    // If a later WebKit gets OPFS in ephemeral sessions, this fails: drop the persistent context above.
    expect(result).toEqual({
      opfsRoot: false,
      kind: 'memory',
      persistent: false,
      bytes: [4, 5, 6],
      complete: true,
    });
  });
});

/**
 * Asking for persistence (`requestPersistence`, ADR-0004 §3.4). Chromium and WebKit decide without
 * asking. Firefox asks the person: in Playwright's Firefox, with nobody to answer, `persist()` stays
 * pending for good (Firefox 155, 2026-12-18; that a real Firefox shows a prompt there is Inferred).
 * Firefox's own test preferences answer the prompt, so in Firefox both answers are checked, each in
 * a browser launched with them. The app must never await this on a path that blocks the UI.
 */
test.describe('asking for persistence', () => {
  test('Chromium and WebKit decide without asking', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'Firefox asks: see the tests below');
    await load(page);
    const state = await page.evaluate(() => window.anypdfStorage.requestPersistence());
    expect(['granted', 'denied']).toContain(state);
    expect(await page.evaluate(() => window.anypdfStorage.getPersistence())).toBe(state);
  });

  for (const allow of [true, false]) {
    test(`Firefox: a prompt answered "${allow ? 'allow' : 'block'}" is reported`, async ({
      browserName,
      playwright,
    }) => {
      test.skip(browserName !== 'firefox', 'only Firefox asks');
      const browser = await playwright.firefox.launch({
        firefoxUserPrefs: {
          'dom.storageManager.prompt.testing': true,
          'dom.storageManager.prompt.testing.allow': allow,
        },
      });
      try {
        const context = await browser.newContext();
        const guard = await OriginGuard.attach(context, [origin]);
        const page = await context.newPage();
        await load(page);
        const state = await page.evaluate(() => window.anypdfStorage.requestPersistence());
        expect(state).toBe(allow ? 'granted' : 'denied');
        expect(await page.evaluate(() => window.anypdfStorage.getPersistence())).toBe(state);
        await context.close();
        expect(guard.violations, guard.report()).toEqual([]);
      } finally {
        await browser.close();
      }
    });
  }
});
