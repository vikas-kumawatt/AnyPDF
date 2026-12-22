import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createPdfLibEngine } from '../packages/engine-pdflib/src/index.ts';
import { expect, test } from './fixtures.ts';
import { settle } from './lib/settle.ts';

/**
 * P1-21 acceptance: encrypted inputs ask for their password (PRD R-C8), on the real pages under the
 * production CSP. A wrong password asks again with a clear message, Cancel leaves a "This PDF is
 * protected with a password" panel with "Enter password", several encrypted files are asked for
 * one after another, and the viewer opens an encrypted file. The last test checks that no password
 * typed in these flows reaches the console, an error, the diagnostics report or any storage.
 *
 * Batch (P1-22) and workflows (Phase 11) don't exist yet: they call the same provider per file
 * (`runTool(…, { passwords })`), which the unit tests drive with a fake batch
 * (packages/tool-kit/src/passwords.test.ts).
 *
 * The app has no qpdf runtime yet (P1-07), so the prompt says the result won't have a password and
 * the result warns; re-encryption is tested on the real engines in
 * apps/web/src/tools/tools.engines.test.ts. Corpus passwords are invented test values.
 */

const CORPUS = new URL('../bench/corpus/files/', import.meta.url);
const pdf = (path: string) => ({
  name: path.split('/').pop() ?? path,
  mimeType: 'application/pdf',
  buffer: readFileSync(new URL(path, CORPUS)),
});
const USER_PASSWORD = 'bench-user';
/** Typed as a wrong password; distinctive, so the leak check can't match it by accident. */
const WRONG = 'Wr0ng-e2e-Guess-7Q';

const fileInput = (page: Page) => page.locator('[data-tk-files] input[type="file"]');
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Enter the password' });
const passwordField = (page: Page) => dialog(page).locator('[data-password-input]');

async function openTool(page: Page, path: string, id: string): Promise<void> {
  await page.goto(path);
  await expect(page.locator(`[data-tool-id="${id}"]`)).toHaveAttribute('data-state', 'ready');
}

async function enter(page: Page, password: string): Promise<void> {
  await expect(passwordField(page)).toBeFocused();
  await passwordField(page).fill(password);
  await dialog(page).getByRole('button', { name: 'Unlock' }).click();
}

/** Console lines and page errors of every kind, to search for passwords afterwards. */
function recordConsole(page: Page): string[] {
  const lines: string[] = [];
  page.on('console', (m) => lines.push(`${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => lines.push(`pageerror: ${e.name} ${e.message} ${e.stack ?? ''}`));
  return lines;
}

async function pageCount(bytes: Uint8Array, password?: string): Promise<number | string> {
  const loader = createPdfLibEngine().roles.loader;
  if (loader === undefined) throw new Error('no loader');
  try {
    const handle = await loader.open(bytes, password === undefined ? {} : { password });
    await loader.close(handle);
    return handle.pageCount;
  } catch (error) {
    return (error as { code: string }).code;
  }
}

test('a tool asks again after a wrong password, then runs with the right one', async ({ page }) => {
  await openTool(page, '/en/rotate-pdf/', 'ORG-06');
  await fileInput(page).setInputFiles([pdf('encrypted/aes-256-user-password.pdf')]);
  await page.locator('[data-tk-run]').click();

  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toContainText(
    'aes-256-user-password.pdf is protected with a password.',
  );
  // No structure engine in the app yet: the prompt says so before the run, not only after.
  await expect(dialog(page)).toContainText('The result will be saved without a password');
  await expect(dialog(page).locator('[data-password-keep]')).toHaveCount(0);
  await expect(passwordField(page)).toHaveAttribute('type', 'password');
  await expect(passwordField(page)).toHaveAttribute('autocomplete', 'off');

  // Submitting nothing asks for the password instead of running.
  await dialog(page).getByRole('button', { name: 'Unlock' }).click();
  await expect(dialog(page)).toContainText('Error: Enter the password.');

  await enter(page, WRONG);
  await expect(dialog(page)).toHaveAttribute('open', '');
  await expect(dialog(page).locator('[data-password-reason]')).toHaveAttribute(
    'data-password-reason',
    'wrong',
  );
  await expect(dialog(page)).toContainText(
    'Error: That password didn’t open aes-256-user-password.pdf.',
  );
  await expect(passwordField(page)).toHaveAttribute('aria-invalid', 'true');
  // The field was emptied for the next try.
  await expect(passwordField(page)).toHaveValue('');

  await enter(page, USER_PASSWORD);
  await expect(dialog(page)).toBeHidden();
  const result = page.locator('[data-tk-result]');
  await expect(result).toBeVisible();
  await expect(result.locator('[data-tk-warnings]')).toContainText(
    'aes-256-user-password.pdf was password-protected. The result has no password.',
  );
  await expect(result.locator('[data-tk-preview] img')).toHaveAttribute('src', /^blob:/);

  const download = page.waitForEvent('download');
  await result
    .getByRole('button', { name: /^Download/ })
    .first()
    .click();
  const path = await (await download).path();
  expect(await pageCount(new Uint8Array(readFileSync(path)))).toBeGreaterThan(0);
});

test('cancelling the prompt leaves "Enter password" and "Choose another file"', async ({
  page,
}) => {
  await openTool(page, '/en/rotate-pdf/', 'ORG-06');
  await fileInput(page).setInputFiles([pdf('encrypted/aes-256-user-password.pdf')]);
  await page.locator('[data-tk-run]').click();
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog(page)).toBeHidden();

  const panel = page.locator('[data-tk-error="engine/password-required"] [role="alert"]');
  await expect(panel).toContainText('This PDF is protected with a password');
  await expect(panel).toContainText('It is used on this device only and isn’t saved.');

  // "Enter password" asks again; Escape cancels like the button.
  await panel.getByRole('button', { name: 'Enter password' }).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(panel).toBeVisible();

  // "Choose another file" takes the file out and opens the picker.
  const chooser = page.waitForEvent('filechooser');
  await panel.getByRole('button', { name: 'Choose another file' }).click();
  await (await chooser).setFiles([pdf('structure/links.pdf')]);
  await expect(page.locator('[data-file-count]')).toHaveText('1 file added');
  await expect(page.locator('[data-tk-files]')).not.toContainText('aes-256-user-password.pdf');
  await expect(page.locator('[data-tk-error]')).toHaveCount(0);
});

test('several encrypted files in one run are asked for one after another', async ({ page }) => {
  await openTool(page, '/en/merge-pdf/', 'ORG-01');
  await fileInput(page).setInputFiles([
    pdf('encrypted/rc4-128-user-password.pdf'),
    pdf('structure/links.pdf'),
    pdf('encrypted/aes-128-user-password.pdf'),
  ]);
  await page.locator('[data-tk-run]').click();
  await expect(dialog(page)).toContainText('rc4-128-user-password.pdf is protected');
  await enter(page, USER_PASSWORD);
  await expect(dialog(page)).toContainText('aes-128-user-password.pdf is protected');
  await enter(page, USER_PASSWORD);

  const result = page.locator('[data-tk-result]');
  await expect(result.locator('[data-tk-output-name]')).toHaveText([
    'rc4-128-user-password-merged.pdf',
  ]);
  await expect(result.locator('[data-tk-pages]')).toHaveText(/\d+ pages/);
  await expect(result.locator('[data-tk-warnings]')).toContainText(
    'rc4-128-user-password.pdf was password-protected. The result has no password.',
  );
  await expect(result.locator('[data-tk-warnings]')).toContainText(
    'aes-128-user-password.pdf was password-protected. The result has no password.',
  );
});

test('the viewer opens an encrypted file after a wrong password, and Cancel offers it again', async ({
  page,
}) => {
  await page.goto('/en/viewer/');
  await page
    .locator('[data-viewer-input]')
    .setInputFiles(pdf('encrypted/aes-128-user-password.pdf'));
  await expect(dialog(page)).toContainText('aes-128-user-password.pdf is protected');
  // The viewer has no result: nothing is said about one.
  await expect(dialog(page)).not.toContainText('result');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();

  const panel = page.locator('[data-viewer="error"] [role="alert"]');
  await expect(panel).toContainText('This PDF is protected with a password');
  await panel.getByRole('button', { name: 'Enter password' }).click();
  await enter(page, WRONG);
  await expect(dialog(page)).toContainText('That password didn’t open');
  await enter(page, USER_PASSWORD);
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('[data-viewer="ready"]')).toBeVisible();
  // Pages render: the password reached the PDFium worker with the document.
  await expect(page.locator('[data-viewer="ready"] canvas').first()).toBeVisible();
});

test('no password reaches the console, errors, the diagnostics report or storage', async ({
  page,
}) => {
  const lines = recordConsole(page);
  // A tool: a wrong password, Cancel, then the right one.
  await openTool(page, '/en/rotate-pdf/', 'ORG-06');
  await fileInput(page).setInputFiles([pdf('encrypted/aes-256-user-password.pdf')]);
  await page.locator('[data-tk-run]').click();
  await enter(page, WRONG);
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await page.locator('[data-tk-error] [data-error-action="enter-password"]').click();
  await enter(page, USER_PASSWORD);
  await expect(page.locator('[data-tk-result]')).toBeVisible();
  // Nothing typed stays in the page: the field is empty once the dialog closes.
  await expect(page.locator('[data-password-input]')).toHaveValue('');
  const toolHtml = await page.content();

  // The viewer, in the same tab (one diagnostics log): wrong, then right.
  await settle(page);
  await page.goto('/en/viewer/');
  await page
    .locator('[data-viewer-input]')
    .setInputFiles(pdf('encrypted/aes-128-user-password.pdf'));
  await enter(page, WRONG);
  await enter(page, USER_PASSWORD);
  await expect(page.locator('[data-viewer="ready"]')).toBeVisible();
  const viewerHtml = await page.content();

  // The diagnostics report of this tab: it saw the failed password jobs, never the passwords.
  await settle(page);
  await page.goto('/dev/diagnostics/');
  await expect(page.locator('.diagnostics[data-ready="true"]')).toBeVisible();
  const report = (await page.locator('[data-diagnostics-report]').textContent()) ?? '';
  expect(report).toMatch(/password-required|wrong-password/);

  // Everything the origin stored: Web Storage, IndexedDB, Cache Storage and OPFS.
  const stored = await page.evaluate(async () => {
    const out: string[] = [];
    for (const area of [localStorage, sessionStorage]) {
      for (let i = 0; i < area.length; i++) {
        const key = area.key(i) ?? '';
        out.push(key, area.getItem(key) ?? '');
      }
    }
    for (const info of await indexedDB.databases()) {
      if (info.name === undefined) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(info.name ?? '');
        request.onsuccess = () => {
          resolve(request.result);
        };
        request.onerror = () => {
          reject(request.error ?? new Error('open failed'));
        };
      });
      for (const name of Array.from(db.objectStoreNames)) {
        const rows = await new Promise<unknown[]>((resolve) => {
          const request = db.transaction(name).objectStore(name).getAll();
          request.onsuccess = () => {
            resolve(request.result as unknown[]);
          };
          request.onerror = () => {
            resolve([]);
          };
        });
        out.push(name, JSON.stringify(rows));
      }
      db.close();
    }
    for (const name of await caches.keys()) {
      out.push(name);
      for (const request of await (await caches.open(name)).keys()) out.push(request.url);
    }
    try {
      const walk = async (dir: FileSystemDirectoryHandle): Promise<void> => {
        for await (const [name, handle] of dir as unknown as AsyncIterable<
          [string, FileSystemHandle]
        >) {
          out.push(name);
          if (handle.kind === 'directory') await walk(handle as FileSystemDirectoryHandle);
          else out.push(await (await (handle as FileSystemFileHandle).getFile()).text());
        }
      };
      await walk(await navigator.storage.getDirectory());
    } catch {
      // No OPFS here (WebKit's ephemeral contexts): nothing stored there.
    }
    return out.join('\n');
  });

  const haystacks = { console: lines.join('\n'), report, stored, toolHtml, viewerHtml };
  for (const [where, text] of Object.entries(haystacks)) {
    for (const secret of [WRONG, USER_PASSWORD]) {
      expect(text.includes(secret), `${secret} in ${where}`).toBe(false);
    }
  }
});
