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

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 2 : 0,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: { trace: 'off' },
  projects: all.filter((p) => wanted.includes(p.name)),
});
