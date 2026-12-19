import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, type BrowserContext, type BrowserContextOptions } from '@playwright/test';
import { OriginGuard } from './origin-guard.ts';

/**
 * Runs `use` with a WebKit persistent context (its own profile folder, deleted afterwards) and its
 * own origin guard: `e2e/fixtures.ts` guards only the default context, not one made by hand.
 *
 * Why: Playwright's default WebKit context is ephemeral, and WebKit storage there does not behave
 * like the browser a person uses (WebKit 26.6 with Playwright 1.63, measured 2026-12-18/19):
 * - OPFS has no root: `navigator.storage.getDirectory()` rejects with `UnknownError` (storage.spec).
 * - Cache Storage entries written by a page are lost when the page reloads or navigates: the cache's
 *   name survives but `cache.keys()` is empty afterwards, even on a plain text page with no service
 *   worker. A live service worker of the origin keeps them, so a spec on the app's pages passed or
 *   failed depending on whether the P1-04 worker had activated yet (packs.spec). In a persistent
 *   context they survive every time.
 *
 * Persistent contexts don't take the project's `use` options, so pass the ones the spec relies on
 * (`baseURL`, `serviceWorkers`).
 */
export async function usePersistentWebKit(
  launch: (dir: string, options: BrowserContextOptions) => Promise<BrowserContext>,
  options: BrowserContextOptions,
  allowedOrigins: string[],
  use: (context: BrowserContext) => Promise<void>,
): Promise<void> {
  const profile = await mkdtemp(join(tmpdir(), 'anypdf-webkit-'));
  const context = await launch(profile, options);
  const guard = await OriginGuard.attach(context, allowedOrigins);
  try {
    await use(context);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
  expect(guard.violations, guard.report()).toEqual([]);
}
