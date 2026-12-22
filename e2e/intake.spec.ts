import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { JSHandle, Page } from '@playwright/test';
import { expect, test as guarded } from './fixtures.ts';
import { usePersistentWebKit } from './lib/persistent-webkit.ts';
import { settle } from './lib/settle.ts';

/**
 * File intake (P1-16, PLAT-03): drop anywhere, paste, the file pickers, the File Handling API
 * (`launchQueue`, simulated: a real "Open with" needs an installed app and the OS) and the drop guard
 * of tool pages. The share target's POST through the service worker is in pwa.spec.ts. Files come
 * from the synthetic benchmark corpus or are made in the test; no personal data.
 *
 * WebKit runs in a persistent context: Playwright's ephemeral one has no OPFS, so files would only be
 * kept in memory (memory.md, 2026-12-19). The service worker is blocked: nothing here tests it (the
 * share target is in pwa.spec.ts), and `page.route` must see the island's scripts.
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

const corpus = (file: string) =>
  fileURLToPath(new URL(`../bench/corpus/files/${file}`, import.meta.url));
const PDF = corpus('text/report-en-1p.pdf');
const PDF_2 = corpus('structure/outline-named-dests.pdf');

interface Spec {
  readonly name: string;
  readonly type: string;
  /** A corpus file, or text for a made-up file. */
  readonly path?: string;
  readonly text?: string;
}

const pdf = (name: string, path = PDF): Spec => ({ name, type: 'application/pdf', path });
const TEXT: Spec = { name: 'notes.txt', type: 'text/plain', text: 'not a document' };
const IMAGE: Spec = { name: 'photo.png', type: 'image/png', text: 'not really a png' };

/** A DataTransfer in the page holding the files, as a drop or a paste would carry them. */
function transfer(page: Page, files: readonly Spec[]): Promise<JSHandle<DataTransfer>> {
  const payload = files.map((f) => ({
    name: f.name,
    type: f.type,
    b64: f.path === undefined ? undefined : readFileSync(f.path).toString('base64'),
    text: f.text,
  }));
  return page.evaluateHandle((list) => {
    const dt = new DataTransfer();
    for (const f of list) {
      const body =
        f.b64 === undefined ? (f.text ?? '') : Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
      dt.items.add(new File([body], f.name, { type: f.type }));
    }
    return dt;
  }, payload);
}

/** Drags the files over the page and drops them on `selector` (not on a drop zone). */
async function drop(page: Page, files: readonly Spec[], selector = 'h1'): Promise<void> {
  const dataTransfer = await transfer(page, files);
  await page.dispatchEvent(selector, 'dragenter', { dataTransfer });
  await page.dispatchEvent(selector, 'dragover', { dataTransfer });
  await page.dispatchEvent(selector, 'drop', { dataTransfer });
}

/**
 * Pastes the files with a synthetic `paste` event. Returns false where the engine drops the files
 * of a synthetic event (Firefox copies `clipboardData` into an empty transfer, 2026-12-22): a real
 * paste can't be scripted there.
 */
async function paste(page: Page, files: readonly Spec[]): Promise<boolean> {
  const dataTransfer = await transfer(page, files);
  return page.evaluate((clipboardData) => {
    let carried = false;
    const probe = (e: ClipboardEvent) => {
      carried = (e.clipboardData?.files.length ?? 0) > 0;
    };
    // Capture phase on window: runs before the app's listener.
    window.addEventListener('paste', probe, { capture: true, once: true });
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return carried;
  }, dataTransfer);
}

const painted = (page: Page) =>
  expect(page.locator('.viewer[data-first-page="painted"]')).toBeAttached({ timeout: 15_000 });

const FILE_URL = /\/en\/viewer\/\?file=[0-9a-f-]{36}$/;

async function openViewer(page: Page): Promise<void> {
  await page.goto('/en/viewer/');
  await expect(page.locator('[data-viewer="empty"]')).toBeVisible();
}

test.describe('file intake', () => {
  test('a PDF dropped anywhere on the viewer opens, and is kept in the workspace', async ({
    page,
  }) => {
    await openViewer(page);
    const overlay = page.locator('.ui-drop-overlay');
    const dataTransfer = await transfer(page, [pdf('dropped.pdf')]);
    await page.dispatchEvent('h1', 'dragenter', { dataTransfer });
    await expect(overlay).toHaveAttribute('data-active', '');
    await expect(overlay).toContainText('Drop to open');
    await page.dispatchEvent('h1', 'dragleave', { dataTransfer });
    await expect(overlay).not.toHaveAttribute('data-active', '');

    await drop(page, [pdf('dropped.pdf')]);
    await painted(page);
    await expect(page.getByRole('heading', { level: 1, name: 'dropped.pdf' })).toBeVisible();
    // The page didn't navigate to the file; the URL names the stored copy.
    await expect(page).toHaveURL(FILE_URL);
    await expect(overlay).not.toHaveAttribute('data-active', '');

    // WebKit can fail a navigation started mid-load (e2e/lib/settle.ts).
    await settle(page);
    await page.reload();
    await painted(page);
  });

  test('files dropped on another app route open in the viewer; the rest go to the workspace', async ({
    page,
  }) => {
    await page.goto('/en/settings/');
    await expect(page.locator('[data-app-route="settings"]')).toBeVisible();
    await drop(page, [TEXT, pdf('first.pdf'), pdf('second.pdf', PDF_2)]);
    await expect(page).toHaveURL(FILE_URL);
    await painted(page);
    await expect(page.getByRole('heading', { level: 1, name: 'first.pdf' })).toBeVisible();

    // The text file is refused with P1-20's error panel, naming it.
    const refused = page.locator('[data-error-class="intake/unsupported-type"]');
    await expect(refused).toContainText('AnyPDF can’t open this type of file');
    await expect(page.getByText('Not added: notes.txt')).toBeVisible();
    await expect(page.getByText('1 more file was added to your workspace.')).toBeVisible();

    await page.locator('[data-intake-workspace]').click();
    await expect(page).toHaveURL('/en/workspace/');
    const tray = page.locator('.workspace-tray > li');
    await expect(tray).toHaveCount(2);
    await expect(page.locator('.workspace-tray')).toContainText('first.pdf');
    await expect(page.locator('.workspace-tray')).toContainText('second.pdf');
  });

  test('a pasted PDF opens in the viewer; pasted text is left alone', async ({ page }) => {
    await openViewer(page);
    const textPaste = await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', 'hello');
      const event = new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(textPaste).toBe(false);
    test.skip(
      !(await paste(page, [pdf('pasted.pdf')])),
      'this engine drops the files of a synthetic paste',
    );
    await painted(page);
    await expect(page.getByRole('heading', { level: 1, name: 'pasted.pdf' })).toBeVisible();
  });

  test('an image goes to the workspace with a note that the viewer shows PDFs', async ({
    page,
  }) => {
    await openViewer(page);
    await drop(page, [IMAGE]);
    await expect(
      page.getByText('The file was added to your workspace. The viewer opens PDFs only.'),
    ).toBeVisible();
    await expect(page.locator('[data-viewer="empty"]')).toBeVisible();
  });

  test('an encrypted PDF dropped on the viewer asks for its password (P1-21)', async ({ page }) => {
    await openViewer(page);
    // The corpus file's documented test password, not a secret.
    await drop(page, [pdf('locked.pdf', corpus('encrypted/aes-128-user-password.pdf'))]);
    const dialog = page.getByRole('dialog', { name: 'Enter the password' });
    await expect(dialog).toContainText('locked.pdf is protected');
    await dialog.locator('[data-password-input]').fill('bench-user');
    await dialog.getByRole('button', { name: 'Unlock' }).click();
    await expect(dialog).toBeHidden();
    await painted(page);
  });

  test('the viewer picker goes through intake: unsupported files are refused', async ({ page }) => {
    await openViewer(page);
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Open a PDF…' }).click(),
    ]);
    await chooser.setFiles({
      name: 'setup.exe',
      mimeType: 'application/x-msdownload',
      buffer: Buffer.from('MZ'),
    });
    await expect(page.locator('[data-error-class="intake/unsupported-type"]')).toBeVisible();
    // "Choose another file" opens the picker again.
    const [again] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.locator('[data-error-action="choose-another-file"]').click(),
    ]);
    await again.setFiles(PDF);
    await painted(page);
    await expect(page.locator('[data-intake-refused]')).toHaveCount(0);
  });

  test('the workspace adds dropped files to the tray and refuses the rest', async ({ page }) => {
    await page.goto('/en/workspace/');
    await expect(page.locator('[data-workspace="ready"]')).toBeVisible();
    await drop(page, [pdf('tray.pdf'), TEXT], '.workspace-intro');
    await expect(page.locator('.workspace-tray > li')).toHaveCount(1);
    await expect(page.locator('.workspace-tray')).toContainText('tray.pdf');
    await expect(page.getByText('Not added: notes.txt')).toBeVisible();
    await expect(page).toHaveURL('/en/workspace/');
  });

  test('a tool page takes files dropped anywhere on it', async ({ page }) => {
    await page.goto('/en/merge-pdf/');
    await expect(page.locator('[data-tool-id="ORG-01"][data-state="ready"]')).toBeVisible();
    await drop(page, [pdf('a.pdf'), pdf('b.pdf', PDF_2)], '.lead');
    await expect(page.locator('[data-file-count]')).toHaveAttribute('data-file-count', '2');
    await expect(page).toHaveURL('/en/merge-pdf/');
  });

  test.describe('before the tool island hydrates', () => {
    test('a dropped file is kept by the guard and added once the island starts', async ({
      page,
    }) => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      // Hold the island's scripts so it can't hydrate yet.
      await page.route('**/_astro/*.js', async (route) => {
        await gate;
        await route.continue();
      });
      await page.goto('/en/merge-pdf/', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-tool-id="ORG-01"]')).toHaveAttribute('data-state', 'static');
      await drop(page, [pdf('early.pdf')], '.lead');
      expect(
        await page.evaluate(
          () => (window as unknown as { __anypdfEarlyDrops?: File[] }).__anypdfEarlyDrops?.length,
        ),
      ).toBe(1);
      await expect(page).toHaveURL('/en/merge-pdf/');

      release();
      await expect(page.locator('[data-tool-id="ORG-01"][data-state="ready"]')).toBeVisible();
      await expect(page.locator('[data-file-count]')).toHaveAttribute('data-file-count', '1');
    });
  });

  test.describe('"Open with" (launchQueue, simulated)', () => {
    test.beforeEach(async ({ page }) => {
      // What Chromium does for a file_handlers launch: a LaunchParams with file handles, delivered
      // to the consumer once one is set. The fake stands in for the browser's own launchQueue.
      await page.addInitScript(() => {
        let consumer: ((p: unknown) => void) | undefined;
        const queued: unknown[] = [];
        Object.defineProperty(window, 'launchQueue', {
          configurable: true,
          value: {
            setConsumer(c: (p: unknown) => void) {
              consumer = c;
              for (const p of queued.splice(0)) c(p);
            },
          },
        });
        (window as unknown as { __launch: (files: File[]) => void }).__launch = (files) => {
          const params = {
            files: files.map((f) => ({ kind: 'file', getFile: () => Promise.resolve(f) })),
          };
          if (consumer) consumer(params);
          else queued.push(params);
        };
      });
    });

    async function launch(page: Page, files: readonly Spec[]): Promise<void> {
      const dt = await transfer(page, files);
      await page.evaluate((data) => {
        (window as unknown as { __launch: (files: File[]) => void }).__launch(
          Array.from(data.files),
        );
      }, dt);
    }

    test('a launched PDF opens in the viewer', async ({ page }) => {
      await page.goto('/en/viewer/?source=file');
      await launch(page, [pdf('opened-with.pdf')]);
      await painted(page);
      await expect(page.getByRole('heading', { level: 1, name: 'opened-with.pdf' })).toBeVisible();
      await expect(page).toHaveURL(FILE_URL);
    });

    test('a launch moves to the language the person picked', async ({ page }) => {
      await page.goto('/en/');
      await page.evaluate(() => {
        localStorage.setItem('anypdf.locale', 'de');
      });
      await settle(page);
      await page.goto('/en/viewer/?source=file');
      await launch(page, [pdf('opened-with.pdf')]);
      await expect(page).toHaveURL(/\/de\/viewer\/\?file=[0-9a-f-]{36}$/);
      await painted(page);
    });
  });
});
