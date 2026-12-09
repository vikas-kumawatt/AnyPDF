import { expect, test } from '@playwright/test';

// Placeholder until the app exists (P1-01). Proves the e2e toolchain runs in every browser.
test('browser toolchain runs', async ({ page }) => {
  await page.setContent('<main><h1>AnyPDF</h1></main>');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('AnyPDF');
});
