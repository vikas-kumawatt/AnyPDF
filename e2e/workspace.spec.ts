import AxeBuilder from '@axe-core/playwright';
import type { BrowserContext, Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createPdfLibEngine } from '../packages/engine-pdflib/src/index.ts';
import { expect, test as guarded } from './fixtures.ts';
import { OriginGuard } from './lib/origin-guard.ts';
import { usePersistentWebKit } from './lib/persistent-webkit.ts';

/**
 * P1-25 acceptance on the built app (/en/workspace/): files added to the workspace survive a reload,
 * and deleting one leaves nothing of it in OPFS or IndexedDB (read with the raw browser APIs, not the
 * storage package). "Use in tool…" offers only the tools that read the file, and a tool run from it
 * leaves the stored file and its versions untouched; its result goes back as a new file. Every file here is synthetic; no file name is logged by the app.
 *
 * WebKit has OPFS only in a persistent session (memory.md, 2026-12-18), so there `context` is a
 * persistent context with its own origin guard (e2e/lib/persistent-webkit.ts). The service worker is
 * blocked: nothing here tests it, and it must not take the page over between steps.
 */
const test = guarded.extend({
  context: async ({ context, browserName, playwright, allowedOrigins, baseURL }, use) => {
    if (browserName !== 'webkit') {
      await use(context);
      return;
    }
    await usePersistentWebKit(
      (dir, options) => playwright.webkit.launchPersistentContext(dir, options),
      { serviceWorkers: 'block', ...(baseURL === undefined ? {} : { baseURL }) },
      allowedOrigins,
      use,
    );
  },
});

test.use({ serviceWorkers: 'block' });

const FIRST = { name: 'first-synthetic.pdf', mimeType: 'application/pdf' };
const SECOND = { name: 'second-synthetic.pdf', mimeType: 'application/pdf' };
const pdf = (text: string) => Buffer.from(`%PDF-1.7\n% ${text}\n%%EOF\n`);

async function openWorkspace(page: Page): Promise<void> {
  await page.goto('/en/workspace/');
  await expect(page.locator('[data-workspace="ready"]')).toBeVisible();
}

/** Reloads once the page is idle: WebKit can fail a navigation while fonts still load (memory.md, 2026-12-19). */
async function reload(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.reload();
  await expect(page.locator('[data-workspace="ready"]')).toBeVisible();
}

/** Clicks a button that opens the file chooser, and answers it. */
async function choose(
  page: Page,
  button: string,
  files: { name: string; mimeType: string; buffer: Buffer }[],
): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button, exact: true }).click();
  await (await chooser).setFiles(files);
}

async function expectMessage(page: Page, text: string): Promise<void> {
  await expect(page.locator('[data-workspace-message]')).toHaveText(text);
  await expect(page.locator('[data-workspace]')).not.toHaveAttribute('aria-busy', 'true');
}

/** The names in the tray, newest change first: assert the whole list, so a failure shows it. */
const names = (page: Page) => page.locator('.workspace-tray .ui-file-name');

const card = (page: Page, name: string) =>
  page.locator('.workspace-tray > li').filter({ hasText: name });

interface RawState {
  files: { id: string; name: string; size: number; blobKey: string; updatedAt: number }[];
  versions: { id: string; fileId: string; blobKey: string; size: number }[];
  opfs: string[];
}

/** What is in IndexedDB (`anypdf`) and in OPFS `files/`, read with the raw browser APIs. */
async function raw(page: Page): Promise<RawState> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('anypdf');
      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => {
        reject(new Error('open failed'));
      };
    });
    const all = <T>(store: string) =>
      new Promise<T[]>((resolve, reject) => {
        const request = db.transaction(store).objectStore(store).getAll();
        request.onsuccess = () => {
          resolve(request.result as T[]);
        };
        request.onerror = () => {
          reject(new Error('read failed'));
        };
      });
    const files = await all<RawState['files'][number]>('files');
    const versions = await all<RawState['versions'][number]>('versions');
    db.close();
    const opfs: string[] = [];
    const root = await navigator.storage.getDirectory();
    try {
      const dir = await root.getDirectoryHandle('files');
      for await (const name of dir.keys()) opfs.push(name);
    } catch {
      // No files folder yet: nothing stored.
    }
    return { files, versions, opfs };
  });
}

test('files survive a reload; restore, rename and delete leave nothing of the file behind', async ({
  page,
}) => {
  test.slow();
  await openWorkspace(page);
  await expect(page.locator('[data-workspace]')).toHaveAttribute('data-storage', 'opfs');
  await expect(page.getByRole('heading', { name: 'No files yet' })).toBeVisible();

  await choose(page, 'Add files', [
    { ...FIRST, buffer: pdf('first, version one') },
    { ...SECOND, buffer: pdf('second') },
  ]);
  await expectMessage(page, '2 files added');
  await expect(page.locator('.workspace-tray > li')).toHaveCount(2);

  const original = pdf('first, version one').length;
  const replacement = pdf('first, version two, a little longer').length;
  await choose(page, `Add a new version of ${FIRST.name}`, [
    { ...FIRST, buffer: pdf('first, version two, a little longer') },
  ]);
  await expectMessage(page, 'New version added');

  // Reload keeps both files and the version.
  await reload(page);
  await expect(names(page)).toHaveText([FIRST.name, SECOND.name]);
  await expect(card(page, FIRST.name)).toContainText('1 earlier version');
  let state = await raw(page);
  const first = state.files.find((f) => f.name === FIRST.name);
  expect(first?.size).toBe(replacement);

  // Restore makes the first bytes current again and keeps the replaced ones as a version.
  await card(page, FIRST.name).locator('summary').click();
  await card(page, FIRST.name)
    .getByRole('button', { name: /^Restore the version from / })
    .click();
  await expectMessage(page, 'Version restored');
  state = await raw(page);
  expect(state.files.find((f) => f.id === first?.id)?.size).toBe(original);
  expect(state.versions.filter((v) => v.fileId === first?.id).map((v) => v.size)).toEqual([
    replacement,
  ]);

  // Rename changes the record only and survives a reload.
  await page.getByRole('button', { name: `Rename ${FIRST.name}` }).click();
  const field = page.getByRole('dialog').getByLabel('File name');
  await field.fill('renamed-synthetic.pdf');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expectMessage(page, 'File renamed');
  await reload(page);
  // Restore made the first file the newest; rename keeps its date.
  await expect(names(page)).toHaveText(['renamed-synthetic.pdf', SECOND.name]);

  // Delete: every key of the file goes, from IndexedDB and from OPFS; the other file stays whole.
  state = await raw(page);
  const target = state.files.find((f) => f.name === 'renamed-synthetic.pdf');
  const other = state.files.find((f) => f.name === SECOND.name);
  if (!target || !other) throw new Error('records missing');
  const targetKeys = [
    target.blobKey,
    ...state.versions.filter((v) => v.fileId === target.id).map((v) => v.blobKey),
  ];
  expect(targetKeys).toHaveLength(2);
  expect(state.opfs).toEqual(expect.arrayContaining(targetKeys));

  await page.getByRole('button', { name: 'Delete renamed-synthetic.pdf' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete file' }).click();
  await expectMessage(page, 'File deleted');

  state = await raw(page);
  expect(state.files.map((f) => f.id)).toEqual([other.id]);
  expect(state.versions.filter((v) => v.fileId === target.id)).toEqual([]);
  for (const key of targetKeys) expect(state.opfs).not.toContain(key);
  expect(state.opfs).toEqual([other.blobKey]);

  await reload(page);
  await expect(names(page)).toHaveText([SECOND.name]);
});

test('"Open" shows a stored file in the viewer, also after a reload', async ({ page }) => {
  // A real PDF this time (6 pages, synthetic, from the benchmark corpus): the viewer draws it.
  const outline = {
    name: 'outline-synthetic.pdf',
    mimeType: 'application/pdf',
    buffer: await readFile(
      fileURLToPath(
        new URL('../bench/corpus/files/structure/outline-named-dests.pdf', import.meta.url),
      ),
    ),
  };
  await openWorkspace(page);
  await choose(page, 'Add files', [outline]);
  await expectMessage(page, '1 file added');
  const id = await card(page, outline.name).getAttribute('data-file-id');
  if (id === null) throw new Error('no file id');

  await card(page, outline.name).getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page).toHaveURL(`/en/viewer/?file=${id}`);
  const viewer = page.locator('.viewer');
  await expect(viewer).toHaveAttribute('data-first-page', 'painted');
  await expect(viewer).toHaveAttribute('data-page-count', '6');

  // The viewer's URL is a deep link: a reload opens the same stored file.
  await page.waitForLoadState('networkidle');
  await page.reload();
  await expect(viewer).toHaveAttribute('data-first-page', 'painted');
  await expect(viewer).toHaveAttribute('data-page-count', '6');
});

test('where OPFS has no root, the workspace says files are kept in memory only', async ({
  browser,
  browserName,
  allowedOrigins,
  baseURL,
}) => {
  // A fresh default context: ephemeral in every browser. Only WebKit lacks OPFS there, so the
  // others get a getDirectory() that rejects the way WebKit's does (as in storage.spec.ts).
  const ephemeral: BrowserContext = await browser.newContext({
    serviceWorkers: 'block',
    ...(baseURL === undefined ? {} : { baseURL }),
  });
  const guard = await OriginGuard.attach(ephemeral, allowedOrigins);
  try {
    const page = await ephemeral.newPage();
    if (browserName !== 'webkit') {
      await page.addInitScript(() => {
        StorageManager.prototype.getDirectory = () =>
          Promise.reject(new DOMException('transient', 'UnknownError'));
      });
    }
    await openWorkspace(page);
    await expect(page.locator('[data-workspace]')).toHaveAttribute('data-storage', 'memory');
    await expect(page.getByText('Files won’t be kept after this tab closes.')).toBeVisible();

    await choose(page, 'Add files', [{ ...FIRST, buffer: pdf('kept in memory') }]);
    await expectMessage(page, '1 file added');
    await expect(page.locator('.workspace-tray > li')).toHaveCount(1);
    // A tool page is another document: it can't read files held in this page's memory.
    await expect(page.getByRole('button', { name: /^Use in tool/ })).toHaveCount(0);

    // As the notice says: a reload loses the file (its record is reconciled away).
    await reload(page);
    await expect(page.getByRole('heading', { name: 'No files yet' })).toBeVisible();
  } finally {
    await ephemeral.close();
  }
  expect(guard.violations, guard.report()).toEqual([]);
});

const corpus = (path: string) =>
  readFile(fileURLToPath(new URL(`../bench/corpus/files/${path}`, import.meta.url)));

test('"Use in tool…" lists only the tools that read the file, or says none can', async ({
  page,
}) => {
  await openWorkspace(page);
  await choose(page, 'Add files', [
    { ...FIRST, buffer: pdf('a pdf') },
    // An image: intake keeps it (P1-16 refuses types it can't take, such as plain text), but no
    // tool reads images yet.
    { name: 'photo-synthetic.png', mimeType: 'image/png', buffer: Buffer.from('not really a png') },
  ]);
  await expectMessage(page, '2 files added');
  const dialog = page.getByRole('dialog');

  await page.getByRole('button', { name: `Use in tool: ${FIRST.name}` }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('list', { name: 'Tools that can open this file' })).toBeVisible();
  await expect(dialog.locator('[data-use-tool]')).toHaveText(['Merge PDF', 'Rotate PDF']);
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .include('dialog')
    .analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Use in tool: photo-synthetic.png' }).click();
  await expect(dialog.locator('[data-tool-picker="empty"]')).toContainText(
    'No tool can open this file yet',
  );
  await expect(dialog.locator('[data-use-tool]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // Opening the picker hands nothing over.
  expect(await page.evaluate(() => sessionStorage.getItem('anypdf.handoff'))).toBeNull();
});

test('a tool run from the workspace leaves the file and its versions as they were; its result is saved as a new file', async ({
  page,
}) => {
  test.slow();
  // Real PDFs from the synthetic corpus: after the new version, the current bytes have 6 pages.
  const SOURCE = { name: 'source-synthetic.pdf', mimeType: 'application/pdf' };
  await openWorkspace(page);
  await choose(page, 'Add files', [{ ...SOURCE, buffer: await corpus('structure/links.pdf') }]);
  await expectMessage(page, '1 file added');
  await choose(page, `Add a new version of ${SOURCE.name}`, [
    { ...SOURCE, buffer: await corpus('structure/outline-named-dests.pdf') },
  ]);
  await expectMessage(page, 'New version added');
  const before = await raw(page);
  expect(before.files).toHaveLength(1);
  expect(before.versions).toHaveLength(1);

  await page.getByRole('button', { name: `Use in tool: ${SOURCE.name}` }).click();
  await page.waitForLoadState('networkidle');
  await page.getByRole('dialog').locator('[data-use-tool="ORG-06"]').click();

  // The tool's own localised page, with an in-memory copy of the current bytes.
  await expect(page).toHaveURL('/en/rotate-pdf/');
  await expect(page.locator('[data-tool-id="ORG-06"]')).toHaveAttribute('data-state', 'ready');
  await expect(
    page.getByText('Added 1 file from the workspace. The file there stays as it is.'),
  ).toBeVisible();
  await expect(page.locator('[data-tk-files] .ui-file-name')).toHaveText([SOURCE.name]);
  expect(await page.evaluate(() => sessionStorage.getItem('anypdf.handoff'))).toBeNull();
  expect(await raw(page)).toEqual(before);

  await page.getByRole('radio', { name: '90°' }).check();
  await page.locator('[data-tk-run]').click();
  const result = page.locator('[data-tk-result]');
  await expect(result.locator('[data-tk-output-name]')).toHaveText([
    'source-synthetic-rotated.pdf',
  ]);
  await expect(result.locator('[data-tk-pages]')).toHaveText('6 pages');
  // Running the tool changed nothing in storage.
  expect(await raw(page)).toEqual(before);

  await result.getByRole('button', { name: 'Save to workspace' }).click();
  await expect(
    page.getByText('Added 1 file to the workspace. The original is unchanged.'),
  ).toBeVisible();
  // Saved once: the button goes until the next run.
  await expect(result.getByRole('button', { name: 'Save to workspace' })).toHaveCount(0);

  const after = await raw(page);
  // The original record, its version and all their bytes are exactly as before.
  expect(after.files).toEqual(expect.arrayContaining(before.files));
  expect(after.versions).toEqual(before.versions);
  expect(after.opfs).toEqual(expect.arrayContaining(before.opfs));
  // One new file, with its own bytes, and no version.
  const added = after.files.filter((f) => !before.files.some((b) => b.id === f.id));
  expect(added.map((f) => f.name)).toEqual(['source-synthetic-rotated.pdf']);
  const [output] = added;
  if (output === undefined) throw new Error('no output record');
  expect(after.opfs).toHaveLength(before.opfs.length + 1);
  expect(after.opfs).toContain(output.blobKey);
  const bytes = await page.evaluate(async (key) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('files');
    const file = await (await dir.getFileHandle(key)).getFile();
    return Array.from(new Uint8Array(await file.arrayBuffer()));
  }, output.blobKey);
  const loader = createPdfLibEngine().roles.loader;
  if (loader === undefined) throw new Error('no loader');
  const handle = await loader.open(new Uint8Array(bytes));
  const pages = await loader.pageInfos(handle);
  await loader.close(handle);
  expect(pages).toHaveLength(6);
  expect(new Set(pages.map((p) => p.rotation))).toEqual(new Set([90]));

  // Back in the workspace: both files, the original still with its earlier version.
  await page.waitForLoadState('networkidle');
  await openWorkspace(page);
  await expect(names(page)).toHaveText(['source-synthetic-rotated.pdf', SOURCE.name]);
  await expect(card(page, SOURCE.name)).toContainText('1 earlier version');
});

test('an encrypted file run from the workspace goes through the password prompt; the stored file stays encrypted', async ({
  page,
}) => {
  // A synthetic corpus file whose user password is `bench-user` (bench/src/corpus).
  const LOCKED = { name: 'locked-synthetic.pdf', mimeType: 'application/pdf' };
  await openWorkspace(page);
  await choose(page, 'Add files', [
    { ...LOCKED, buffer: await corpus('encrypted/aes-256-user-password.pdf') },
  ]);
  await expectMessage(page, '1 file added');
  const before = await raw(page);

  await page.getByRole('button', { name: `Use in tool: ${LOCKED.name}` }).click();
  await page.waitForLoadState('networkidle');
  await page.getByRole('dialog').locator('[data-use-tool="ORG-06"]').click();
  await expect(page).toHaveURL('/en/rotate-pdf/');
  await expect(page.locator('[data-tk-files] .ui-file-name')).toHaveText([LOCKED.name]);

  // P1-21's prompt, as for a file added from the device.
  await page.locator('[data-tk-run]').click();
  const prompt = page.getByRole('dialog', { name: 'Enter the password' });
  await expect(prompt).toContainText(`${LOCKED.name} is protected with a password.`);
  await prompt.locator('[data-password-input]').fill('bench-user');
  await prompt.getByRole('button', { name: 'Unlock' }).click();
  await expect(prompt).toBeHidden();
  await expect(page.locator('[data-tk-result] [data-tk-output-name]')).toHaveText([
    'locked-synthetic-rotated.pdf',
  ]);

  // The stored file (still the encrypted bytes) and every record are as they were.
  expect(await raw(page)).toEqual(before);
});
