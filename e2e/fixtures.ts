import { test as base, expect } from '@playwright/test';
import { OriginGuard } from './lib/origin-guard.ts';

/**
 * The `test` every e2e spec uses (ESLint forbids importing `test` from '@playwright/test' in
 * `e2e/**`). It adds the zero cross-origin requests guard (P1-05, e2e/lib/origin-guard.ts) to the
 * browser context of every test: after the test body, the test fails if any request went to an
 * origin outside `allowedOrigins`.
 *
 * `allowedOrigins` defaults to the origin of `baseURL` (the built site, playwright.config.ts). A spec
 * that serves its own pages (a local server, a `page.route()` fake origin) replaces the list for its
 * tests, for example `test.use({ allowedOrigins: async ({}, use) => { await use([origin]); } })`.
 * Never add a third-party origin here: if the app needs one, the app is wrong (PRD §6.3).
 */
export interface GuardOptions {
  allowedOrigins: string[];
}

export const test = base.extend<GuardOptions>({
  allowedOrigins: [
    async ({ baseURL }, use) => {
      if (!baseURL) throw new Error('origin guard: baseURL is not set (playwright.config.ts)');
      await use([new URL(baseURL).origin]);
    },
    { option: true },
  ],

  // Wrapping `context` puts the guard on every test that opens a page, without each spec asking for
  // it. A context made by hand with `browser.newContext()` is not covered: attach one with `OriginGuard.attach()`.
  context: async ({ context, allowedOrigins }, use, testInfo) => {
    const guard = await OriginGuard.attach(context, allowedOrigins);
    await use(context);
    if (guard.violations.length > 0) {
      await testInfo.attach('cross-origin-requests', {
        body: JSON.stringify(guard.violations, null, 2),
        contentType: 'application/json',
      });
    }
    expect(guard.violations, guard.report()).toEqual([]);
  },
});

export { expect };
