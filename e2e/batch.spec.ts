import type { Page } from '@playwright/test';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { createPdfLibEngine } from '../packages/engine-pdflib/src/index.ts';
import { expect, test as guarded } from './fixtures.ts';
import { OriginGuard } from './lib/origin-guard.ts';
import { usePersistentWebKit } from './lib/persistent-webkit.ts';
import { syntheticPdf } from './lib/synthetic-pdf.ts';

/**
 * P1-22 acceptance (PRD AUTO-01, ORG-22): batch mode on Rotate PDF's real page, under the production
 * CSP. A 100-file batch completes with a per-file report (done, failed with the P1-20 message, needs
 * a password when its prompt is cancelled, skipped), duplicate names get suffixes in the ZIP, and
 * failed or locked files can be retried and a running batch cancelled. Inputs are generated synthetic PDFs (`e2e/lib/synthetic-pdf.ts`) plus
 * two corpus files; no personal data.
 *
 * WebKit runs in a persistent context (e2e/lib/persistent-webkit.ts), where it has OPFS: batch
 * outputs go to the OPFS working folder there as in every browser a person uses.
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
const corpus = (path: string) => ({
  name: path.split('/').pop() ?? path,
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

function watchForProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  return problems;
}

async function openRotate(page: Page): Promise<void> {
  await page.goto('/en/rotate-pdf/');
  await expect(page.locator('[data-tool-id="ORG-06"]')).toHaveAttribute('data-state', 'ready');
  await page.getByRole('switch', { name: 'Batch mode' }).click();
  await expect(page.getByRole('switch', { name: 'Batch mode' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
}

const fileInput = (page: Page) => page.locator('[data-tk-files] input[type="file"]');
const report = (page: Page) => page.locator('[data-tk-batch]');
const rows = (page: Page, status: string) =>
  report(page).locator(`[data-tk-batch-status="${status}"]`);

/**
 * How long a whole 100-file batch may take: about 1 s locally in Chromium (2 tools workers on 4
 * cores); the bound is for CI machines and WebKit's slower workers, not a retry.
 */
const BATCH_MS = 60_000;
/** The corpus's user password (`bench/src/corpus`), not a secret. */
const USER_PASSWORD = 'bench-user';
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Enter the password' });
const passwordField = (page: Page) => dialog(page).locator('[data-password-input]');

/** 97 synthetic files, ten of them all called `scan.pdf`, plus a password-protected, a damaged and a text file. */
function hundredFiles() {
  const files = [];
  for (let i = 0; i < 97; i++) {
    files.push({
      name: i % 10 === 0 ? 'scan.pdf' : `page-${String(i).padStart(3, '0')}.pdf`,
      mimeType: 'application/pdf',
      buffer: Buffer.from(syntheticPdf(String(i))),
    });
  }
  files.splice(40, 0, corpus('encrypted/aes-256-user-password.pdf'));
  files.splice(60, 0, corpus('damaged/not-a-pdf-html.pdf'));
  files.splice(80, 0, { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') });
  return files;
}

test('a 100-file batch completes with a per-file report and a ZIP with duplicate-safe names', async ({
  page,
}) => {
  test.slow(); // 100 files are generated, added, rotated and unzipped.
  const problems = watchForProblems(page);
  await openRotate(page);
  const files = hundredFiles();
  expect(files).toHaveLength(100);
  await fileInput(page).setInputFiles(files);
  await expect(page.locator('[data-file-count]')).toHaveText('100 files added');
  await page.getByRole('radio', { name: '180°' }).check();
  await page.locator('[data-tk-run]').click();

  // The encrypted file asks for its password (P1-21) while the other runs go on; Cancel leaves it
  // as "needs a password".
  await expect(dialog(page)).toContainText('aes-256-user-password.pdf is protected', {
    timeout: BATCH_MS,
  });
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(report(page)).toHaveAttribute('data-tk-batch-active', 'false', {
    timeout: BATCH_MS,
  });
  await expect(report(page).locator('[data-tk-batch-summary]')).toHaveText(
    '97 files done, 1 failed, 1 needs a password, and 1 skipped',
  );
  await expect(report(page).locator('tbody tr')).toHaveCount(100);
  await expect(rows(page, 'done')).toHaveCount(97);

  // Each problem file says what happened, in P1-20's words, on its own row.
  const row = (name: string) => report(page).locator('tbody tr', { hasText: name });
  await expect(row('aes-256-user-password.pdf')).toHaveAttribute(
    'data-tk-batch-status',
    'needs-password',
  );
  await expect(row('aes-256-user-password.pdf').locator('[data-tk-batch-detail]')).toHaveText(
    'This PDF is protected with a password',
  );
  await expect(row('not-a-pdf-html.pdf')).toHaveAttribute('data-tk-batch-status', 'failed');
  await expect(row('not-a-pdf-html.pdf').locator('[data-tk-batch-detail]')).not.toBeEmpty();
  await expect(row('notes.txt').locator('[data-tk-batch-detail]')).toHaveText(
    'This tool can’t read this type of file.',
  );

  // Duplicate names get suffixes, in file order, whichever file finished first.
  const names = await report(page).locator('[data-tk-output-name]').allTextContents();
  expect(names).toHaveLength(97);
  expect(names.filter((n) => n.startsWith('scan-rotated'))).toEqual([
    'scan-rotated.pdf',
    ...Array.from({ length: 9 }, (_, i) => `scan-rotated (${String(i + 2)}).pdf`),
  ]);
  expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(97);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    report(page).getByRole('button', { name: 'Download all 97 as ZIP' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('scan-rotated.zip');
  const entries = unzipSync(new Uint8Array(readFileSync(await download.path())));
  expect(Object.keys(entries)).toEqual(names);
  expect(new Set(await rotations(entries['scan-rotated (10).pdf'] ?? new Uint8Array()))).toEqual(
    new Set([180]),
  );
  expect(new Set(await rotations(entries['page-096-rotated.pdf'] ?? new Uint8Array()))).toEqual(
    new Set([180]),
  );

  // Trying the encrypted file again asks again; with its password it is rotated too.
  await row('aes-256-user-password.pdf')
    .getByRole('button', { name: 'Try aes-256-user-password.pdf again' })
    .click();
  await expect(passwordField(page)).toBeFocused();
  await passwordField(page).fill(USER_PASSWORD);
  await dialog(page).getByRole('button', { name: 'Unlock' }).click();
  await expect(row('aes-256-user-password.pdf')).toHaveAttribute('data-tk-batch-status', 'done');
  await expect(row('aes-256-user-password.pdf').locator('[data-tk-output-name]')).toHaveText(
    'aes-256-user-password-rotated.pdf',
  );

  // Retrying the failed file runs it again (and it fails again: it isn't a PDF).
  await report(page).getByRole('button', { name: 'Try 1 failed file again' }).click();
  await expect(report(page)).toHaveAttribute('data-tk-batch-active', 'false');
  await expect(row('not-a-pdf-html.pdf')).toHaveAttribute('data-tk-batch-status', 'failed');
  expect(problems).toEqual([]);
});

test('cancel all stops a running batch; finished files keep their outputs', async ({ page }) => {
  const problems = watchForProblems(page);
  await openRotate(page);
  await fileInput(page).setInputFiles(
    Array.from({ length: 100 }, (_, i) => ({
      name: `doc-${String(i)}.pdf`,
      mimeType: 'application/pdf',
      buffer: Buffer.from(syntheticPdf(String(i))),
    })),
  );
  await page.locator('[data-tk-run]').click();
  await report(page).locator('[data-tk-batch-cancel-all]').click();
  await expect(report(page)).toHaveAttribute('data-tk-batch-active', 'false');
  const cancelled = await rows(page, 'cancelled').count();
  const done = await rows(page, 'done').count();
  expect(cancelled).toBeGreaterThan(0);
  expect(cancelled + done).toBe(100);
  await expect(report(page).locator('[data-tk-output-name]')).toHaveCount(done);
  // A cancelled file can be tried again on its own.
  const first = report(page).locator('[data-tk-batch-status="cancelled"]').first();
  const name = (await first.locator('th').textContent()) ?? '';
  await first.getByRole('button', { name: `Try ${name} again` }).click();
  await expect(report(page).locator('tbody tr', { hasText: name })).toHaveAttribute(
    'data-tk-batch-status',
    'done',
  );
  expect(problems).toEqual([]);
});

/**
 * Memory of a Chromium instance, from /proc (Linux), in MiB: the proportional set size (PSS) of the
 * browser process started with `profile` (where Chromium keeps blob data held in memory), and of it
 * with every process under it (renderers and their workers included).
 */
function chromiumMemoryMiB(profile: string): { browser: number; total: number } {
  const parents = new Map<number, number>();
  let root: number | undefined;
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, 'utf8');
      parents.set(Number(entry), Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]));
      const cmd = readFileSync(`/proc/${entry}/cmdline`, 'utf8');
      if (cmd.includes(profile) && !cmd.includes('--type=')) root = Number(entry);
    } catch {
      // The process ended while we looked.
    }
  }
  if (root === undefined) throw new Error('Chromium browser process not found');
  const tree = new Set([root]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [pid, parent] of parents) {
      if (!tree.has(pid) && tree.has(parent)) {
        tree.add(pid);
        grew = true;
      }
    }
  }
  let kib = 0;
  let browserKib = 0;
  for (const pid of tree) {
    try {
      const rollup = readFileSync(`/proc/${String(pid)}/smaps_rollup`, 'utf8');
      const pss = Number(/^Pss:\s+(\d+)/m.exec(rollup)?.[1] ?? 0);
      kib += pss;
      if (pid === root) browserKib = pss;
    } catch {
      // The process ended while we looked.
    }
  }
  return { browser: Math.round(browserKib / 1024), total: Math.round(kib / 1024) };
}

/**
 * Runs in a persistent Chromium profile, like a person's browser: Playwright's default context is
 * off the record, and there Chromium keeps OPFS in the browser process's memory, so outputs written
 * to the working folder would still count (measured 2026-12-22: +150 MiB for files 25 to 100).
 */
test('@perf memory stays flat over a 100-file batch of 3 MB files (Chromium)', async ({
  browserName,
  playwright,
  baseURL,
  allowedOrigins,
}, testInfo) => {
  test.skip(
    browserName !== 'chromium' || process.platform !== 'linux',
    'Memory is read per process from /proc',
  );
  test.slow();
  const dir = testInfo.outputPath('inputs');
  await mkdir(dir, { recursive: true });
  const paths = Array.from({ length: 100 }, (_, i) => {
    const path = join(dir, `big-${String(i).padStart(3, '0')}.pdf`);
    writeFileSync(path, syntheticPdf(String(i), 3 * 1024 * 1024));
    return path;
  });
  const profile = await mkdtemp(join(tmpdir(), 'anypdf-chromium-'));
  const context = await playwright.chromium.launchPersistentContext(profile, {
    ...(baseURL === undefined ? {} : { baseURL }),
    acceptDownloads: true,
  });
  const guard = await OriginGuard.attach(context, allowedOrigins);
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await openRotate(page);
    await fileInput(page).setInputFiles(paths);
    await expect(page.locator('[data-file-count]')).toHaveText('100 files added');

    const before = chromiumMemoryMiB(profile);
    await page.locator('[data-tk-run]').click();
    // Every 5 files from the 10th on, with the number of files really done at each sample.
    const samples: { done: number; browser: number; total: number }[] = [];
    for (let target = 10; target <= 100; target += 5) {
      await expect
        .poll(() => rows(page, 'done').count(), { timeout: BATCH_MS })
        .toBeGreaterThanOrEqual(target);
      const done = await rows(page, 'done').count();
      samples.push({ done, ...chromiumMemoryMiB(profile) });
    }
    await expect(report(page)).toHaveAttribute('data-tk-batch-active', 'false');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      report(page).getByRole('button', { name: 'Download all 100 as ZIP' }).click(),
    ]);
    // The ZIP is made (in the working folder) before the browser starts the download.
    const zipMade = chromiumMemoryMiB(profile);
    expect(statSync(await download.path()).size).toBeGreaterThan(300 * 1024 * 1024);
    const downloaded = chromiumMemoryMiB(profile);

    // Least-squares slope of the total against files done, in MiB per file, for the report only:
    // the workers' garbage collection swings single samples by about ±50 MiB.
    const n = samples.length;
    const mx = samples.reduce((a, p) => a + p.done, 0) / n;
    const my = samples.reduce((a, p) => a + p.total, 0) / n;
    const slope =
      samples.reduce((a, p) => a + (p.done - mx) * (p.total - my), 0) /
      samples.reduce((a, p) => a + (p.done - mx) ** 2, 0);
    const batchPeak = Math.max(...samples.map((p) => p.total));
    const browserPeak = Math.max(
      ...samples.map((p) => p.browser),
      zipMade.browser,
      downloaded.browser,
    );
    testInfo.annotations.push({
      type: 'memory',
      description: `Chromium PSS in MiB, browser process / all processes: ${String(before.browser)} / ${String(before.total)} with the files added; by files done ${samples
        .map((p) => `${String(p.done)}: ${String(p.browser)} / ${String(p.total)}`)
        .join(
          ', ',
        )}; ${String(zipMade.browser)} / ${String(zipMade.total)} with the 300 MB ZIP made; ${String(downloaded.browser)} / ${String(downloaded.total)} downloaded; slope of the total ${slope.toFixed(2)} MiB per file`,
    });
    // Each file adds 3 MB of output, and the ZIP 300 MB. Held in memory (the same build without the
    // working folder, 2026-12-22), they grew the browser process by about 2.6 MiB per file (158 to
    // 353 MiB from file 25 to 100) and the total by 580 MiB once the ZIP was made. Spilled (pinned
    // Playwright image, 5 runs): the browser process 2–9 MiB above where it started, the ZIP 68 MiB
    // below to 10 MiB above the batch's peak.
    expect(browserPeak - before.browser).toBeLessThan(32);
    expect(zipMade.total - batchPeak).toBeLessThan(100);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
  expect(guard.violations, guard.report()).toEqual([]);
});
