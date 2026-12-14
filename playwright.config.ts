import { defineConfig, devices } from '@playwright/test';

/**
 * E2E runs on Chromium, Firefox and WebKit in CI (Development.md §8).
 * Locally only browsers that are installed are used: set PW_BROWSERS=chromium to limit.
 */
const wanted = (process.env['PW_BROWSERS'] ?? 'chromium,firefox,webkit').split(',');

const all = [
  { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  { name: 'webkit', use: { ...devices['Desktop Safari'] } },
];

/** e2e runs against the built site (apps/web/dist) served with its production _headers (P1-01). */
const PORT = process.env['E2E_PORT'] ?? '4321';
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 2 : 0,
  // CI also writes playwright-report/, which the e2e job uploads when it fails (P0-06).
  reporter: process.env['CI']
    ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
    : 'list',
  use: { trace: 'off', baseURL },
  projects: all.filter((p) => wanted.includes(p.name)),
  webServer: {
    // Builds the site with the pseudo-locales en-XA and ar-XB (P1-19), then serves dist/ like
    // Cloudflare Pages (apps/web/scripts/serve.ts). Set E2E_SKIP_BUILD=1 to reuse an existing build;
    // it must have been built with ANYPDF_PSEUDO_LOCALES=1.
    command: process.env['E2E_SKIP_BUILD']
      ? `pnpm --filter @anypdf/web preview ${PORT}`
      : `ANYPDF_PSEUDO_LOCALES=1 pnpm build && pnpm --filter @anypdf/web preview ${PORT}`,
    url: `${baseURL}/en/`,
    reuseExistingServer: !process.env['CI'],
    timeout: 240_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
