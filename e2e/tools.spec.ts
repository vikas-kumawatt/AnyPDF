import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createPdfLibEngine } from '../packages/engine-pdflib/src/index.ts';
import { unzipSync } from 'fflate';
import { expect, test as guarded } from './fixtures.ts';
import { usePersistentWebKit } from './lib/persistent-webkit.ts';
import { settle } from './lib/settle.ts';

/**
 * P1-13 acceptance: tools built only from a manifest work end to end on their real pages, under the
 * production CSP and Trusted Types: Merge PDF (ORG-01) and Rotate PDF (ORG-06), with the generated
 * options form, presets, output names, the result panel (preview, size, warnings), downloads (one
 * file, ZIP with duplicate-safe names, save to folder) and "Continue with…". Inputs are corpus files.
 */

/**
 * In WebKit, `context` (and so `page`) is a persistent context (e2e/lib/persistent-webkit.ts): in
 * Playwright's default ephemeral WebKit context OPFS has no root, so storage falls back to memory and
 * "Continue with…" can't carry files to the next page (the app then says so, as it should). A
 * person's Safari has OPFS.
 */
const test = guarded.extend({
  context: async ({ context, browserName, playwright, allowedOrigins, baseURL }, use) => {
    if (browserName !== 'webkit') {
      await use(context);
      return;
    }
    await usePersistentWebKit(
      (dir, options) => playwright.webkit.launchPersistentContext(dir, options),
      baseURL === undefined ? {} : { baseURL },
      allowedOrigins,
      use,
    );
  },
});

const CORPUS = new URL('../bench/corpus/files/', import.meta.url);
const pdf = (path: string, name = path.split('/').pop() ?? path) => ({
  name,
  mimeType: 'application/pdf',
  buffer: readFileSync(new URL(path, CORPUS)),
});
async function rotations(bytes: Uint8Array): Promise<number[]> {
  const loader = createPdfLibEngine().roles.loader;
  if (loader === undefined) throw new Error('no loader');
  const handle = await loader.open(bytes);
  const pages = await loader.pageInfos(handle);
  await loader.close(handle);
  return pages.map((p) => p.rotation);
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
      report(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  return problems;
}

async function openTool(page: Page, path: string, id: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator(`[data-tool-id="${id}"]`)).toHaveAttribute('data-state', 'ready');
}

const fileInput = (page: Page) => page.locator('[data-tk-files] input[type="file"]');
const result = (page: Page) => page.locator('[data-tk-result]');
/**
 * The preview and its page count arrive after the result panel, and push the buttons below them
 * down. Wait for them before clicking a button in the panel, or the click can land where the button
 * was (seen once in WebKit under load; cause inferred, still-open.md).
 */
async function settledResult(page: Page, pages: string): Promise<void> {
  await expect(result(page).locator('[data-tk-pages]')).toHaveText(pages);
}

async function downloadBytes(page: Page, click: () => Promise<void>) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  const path = await download.path();
  return { name: download.suggestedFilename(), bytes: new Uint8Array(readFileSync(path)) };
}

test('Merge PDF from its manifest: run, result panel, download, then continue with Rotate PDF', async ({
  page,
}) => {
  const problems = await watchForProblems(page);
  await openTool(page, '/en/merge-pdf/', 'ORG-01');

  // One file is not enough to merge: the run button waits for a second.
  await fileInput(page).setInputFiles([pdf('structure/links.pdf')]);
  await expect(page.locator('[data-file-count]')).toHaveText('1 file added');
  await expect(page.getByText('Add at least 2 files.')).toBeVisible();
  await expect(page.locator('[data-tk-run]')).toBeDisabled();
  await expect(page.getByText('This tool has no options.')).toBeVisible();

  await fileInput(page).setInputFiles([
    pdf('structure/outline-named-dests.pdf'),
    pdf('encrypted/aes-256-owner-only-restricted.pdf'),
  ]);
  await expect(page.locator('[data-file-count]')).toHaveText('3 files added');
  await page.locator('[data-tk-run]').click();

  await expect(result(page)).toBeVisible();
  await expect(result(page).getByRole('heading', { name: 'Result' })).toBeFocused();
  await expect(result(page).locator('[data-tk-output-name]')).toHaveText(['links-merged.pdf']);
  // Preview from the PDFium pool: the first page as a blob: image, and the page count.
  await expect(result(page).locator('[data-tk-preview] img')).toHaveAttribute('src', /^blob:/);
  await expect(result(page).locator('[data-tk-pages]')).toHaveText('10 pages');
  await expect(result(page).locator('.ui-size-badge')).toContainText(' to ');
  await expect(result(page).locator('[data-tk-preserves]')).toHaveText(
    'Kept: bookmarks, links, form fields, and document properties.',
  );
  await expect(result(page).locator('[data-tk-warnings]')).toContainText('Not kept: page labels');
  await expect(result(page).locator('[data-tk-warnings]')).toContainText(
    'aes-256-owner-only-restricted.pdf was password-protected. The result has no password.',
  );

  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .include('[data-tool-id]')
    .analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);

  const merged = await downloadBytes(page, () =>
    result(page).getByRole('button', { name: 'Download', exact: true }).click(),
  );
  expect(merged.name).toBe('links-merged.pdf');
  expect(await rotations(merged.bytes)).toHaveLength(10);

  // Continue with… hands the output to Rotate PDF's page through storage.
  await result(page).locator('[data-continue-to="ORG-06"]').click();
  await expect(page).toHaveURL('/en/rotate-pdf/');
  await expect(page.locator('[data-tool-id="ORG-06"]')).toHaveAttribute('data-state', 'ready');
  await expect(page.getByText('Added 1 file from Merge PDF.')).toBeVisible();
  await expect(page.locator('[data-tk-files] .ui-file-name')).toHaveText(['links-merged.pdf']);

  // The generated form: a segmented control for the angle.
  await page.getByRole('radio', { name: '180°' }).check();
  await page.locator('[data-tk-run]').click();
  await expect(result(page).locator('[data-tk-output-name]')).toHaveText([
    'links-merged-rotated.pdf',
  ]);
  await settledResult(page, '10 pages');
  const rotated = await downloadBytes(page, () =>
    result(page).getByRole('button', { name: 'Download', exact: true }).click(),
  );
  expect(rotated.name).toBe('links-merged-rotated.pdf');
  expect(new Set(await rotations(rotated.bytes))).toEqual(new Set([180]));
  // Storage holds nothing once the hand-off was taken.
  expect(await page.evaluate(() => sessionStorage.getItem('anypdf.handoff'))).toBeNull();
  expect(problems).toEqual([]);
});

test('Rotate PDF: presets and remembered options, naming pattern, ZIP with duplicate-safe names', async ({
  page,
}) => {
  const problems = await watchForProblems(page);
  await openTool(page, '/en/rotate-pdf/', 'ORG-06');

  // Options and a named preset survive a reload (R-C9).
  await page.getByRole('radio', { name: '270°' }).check();
  await page.getByRole('button', { name: 'Save preset' }).click();
  await page.getByLabel('Preset name').fill('Turn left');
  await page.getByRole('dialog').getByRole('button', { name: 'Save preset' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  // The name pattern (R-C10), under Advanced, with a live example.
  await page.getByText('Advanced').click();
  await page.getByLabel('Output file name').fill('{name}_{suffix}');
  await expect(page.locator('[data-tk-naming-example]')).toHaveText(
    'Example: document_rotated.pdf',
  );

  await fileInput(page).setInputFiles([pdf('structure/links.pdf'), pdf('structure/links.pdf')]);
  await page.locator('[data-tk-run]').click();
  await expect(result(page).locator('[data-tk-output-name]')).toHaveText([
    'links_rotated.pdf',
    'links_rotated (2).pdf',
  ]);
  await settledResult(page, '3 pages');
  const zip = await downloadBytes(page, () =>
    result(page).getByRole('button', { name: 'Download all 2 as ZIP' }).click(),
  );
  expect(zip.name).toBe('links_rotated.zip');
  const entries = unzipSync(zip.bytes);
  expect(Object.keys(entries)).toEqual(['links_rotated.pdf', 'links_rotated (2).pdf']);
  for (const bytes of Object.values(entries))
    expect(new Set(await rotations(bytes))).toEqual(new Set([270]));

  await settle(page);
  await page.reload();
  await expect(page.locator('[data-tool-id="ORG-06"]')).toHaveAttribute('data-state', 'ready');
  await expect(page.getByRole('radio', { name: '270°' })).toBeChecked();
  await page.getByText('Advanced').click();
  await expect(page.getByLabel('Output file name')).toHaveValue('{name}_{suffix}');
  await page.getByRole('radio', { name: '90°' }).check();
  await page.locator('[data-tk-presets] select').selectOption('Turn left');
  await expect(page.getByRole('radio', { name: '270°' })).toBeChecked();
  expect(problems).toEqual([]);
});

test('Save to folder writes every output without overwriting files already there', async ({
  page,
}) => {
  // A stand-in for the folder picker (it needs a person in a real browser): an in-memory folder
  // that already holds links-rotated.pdf.
  await page.addInitScript(() => {
    const written: Record<string, number> = { 'links-rotated.pdf': 1 };
    (window as unknown as { __folder: Record<string, number> }).__folder = written;
    (window as unknown as { showDirectoryPicker: () => Promise<unknown> }).showDirectoryPicker =
      () =>
        Promise.resolve({
          keys: async function* () {
            await Promise.resolve();
            yield* Object.keys(written);
          },
          getFileHandle: (name: string) =>
            Promise.resolve({
              createWritable: () =>
                Promise.resolve({
                  write: (blob: Blob) => {
                    written[name] = blob.size;
                    return Promise.resolve();
                  },
                  close: () => Promise.resolve(),
                }),
            }),
        });
  });
  await openTool(page, '/en/rotate-pdf/', 'ORG-06');
  await fileInput(page).setInputFiles([pdf('structure/links.pdf')]);
  await page.locator('[data-tk-run]').click();
  await settledResult(page, '3 pages');
  await result(page).getByRole('button', { name: 'Save to folder…' }).click();
  await expect(page.getByText('Saved 1 file to the folder.')).toBeVisible();
  const folder = await page.evaluate(
    () => (window as unknown as { __folder: Record<string, number> }).__folder,
  );
  expect(Object.keys(folder)).toEqual(['links-rotated.pdf', 'links-rotated (2).pdf']);
  expect(folder['links-rotated.pdf']).toBe(1);
});

test('a file that fails shows the error panel with its fix, not a raw exception', async ({
  page,
}) => {
  // Encrypted inputs ask for their password instead (e2e/passwords.spec.ts, P1-21).
  await openTool(page, '/en/rotate-pdf/', 'ORG-06');
  await fileInput(page).setInputFiles([pdf('damaged/not-a-pdf-html.pdf')]);
  await page.locator('[data-tk-run]').click();
  const panel = page.locator('[data-tk-error="engine/not-a-pdf"] [role="alert"]');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading')).toHaveText(/^Error: /);
  // Its one action: take the file out and pick another.
  const chooser = page.waitForEvent('filechooser');
  await panel.getByRole('button', { name: 'Choose another file' }).click();
  await (await chooser).setFiles([pdf('structure/links.pdf')]);
  await expect(page.locator('[data-file-count]')).toHaveText('1 file added');
  await expect(page.locator('[data-tk-error]')).toHaveCount(0);
});

test('a tool page without a manifest says the tool is not available yet', async ({ page }) => {
  await openTool(page, '/en/compress-pdf/', 'OPT-01');
  await expect(page.locator('[data-tool-unavailable]')).toBeVisible();
});
