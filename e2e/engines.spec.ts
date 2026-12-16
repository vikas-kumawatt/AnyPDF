import { createHash } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { servedEngineFiles } from '../apps/web/scripts/lib/engines.ts';

/**
 * P1-08: the built site serves the core engines under /engines/ (architecture §7) with
 * content-hashed names, the right type and immutable caching, byte for byte what wasm/dist holds,
 * and the licence files that ship with them. Runs against the built site (dist + _headers), like
 * site.spec.ts. Loading the engine in a worker under the production CSP is in jobs.spec.ts.
 */
const FILES = servedEngineFiles();

test.describe('engines under /engines/', () => {
  // One browser is enough: this checks HTTP responses, not rendering.
  test.skip(({ browserName }) => browserName !== 'chromium', 'HTTP-only checks');

  for (const file of FILES) {
    test(`${file.engine} ${file.role}: ${file.url}`, async ({ request }) => {
      const res = await request.get(file.url);
      expect(res.status()).toBe(200);
      const headers = res.headers();
      expect(headers['cache-control']).toBe('public, max-age=31536000, immutable');
      expect(headers['cross-origin-resource-policy']).toBe('same-origin');
      const type = headers['content-type'] ?? '';
      if (file.role === 'wasm') expect(type).toBe('application/wasm');
      else if (file.role === 'glue') expect(type).toMatch(/^text\/javascript/);
      else expect(type).toMatch(/^text\/plain/);
      const body = await res.body();
      expect(createHash('sha256').update(body).digest('hex')).toBe(file.sha256);
      expect(file.url).toContain(file.sha256.slice(0, 16));
    });
  }

  test('unhashed engine names are not served', async ({ request }) => {
    for (const name of ['embedpdf.wasm', 'embedpdf.browser.js']) {
      expect((await request.get(`/engines/pdfium/${name}`)).status()).toBe(404);
    }
  });
});
