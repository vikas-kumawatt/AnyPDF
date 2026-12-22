import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { expect, test } from './fixtures.ts';
import { settle } from './lib/settle.ts';

/**
 * P1-17 (VIEW-01): the viewer at /en/viewer/, against the built site with its production headers
 * (CSP, Trusted Types, COOP/COEP). Files come from the benchmark corpus (synthetic, no personal data)
 * through the viewer's file picker.
 *
 * Acceptance: "opens a 1,000-page file with the first page in ≤ 1 s and smooth scrolling". The
 * first page is timed between the viewer's own marks (`anypdf:viewer:open` when the file is chosen,
 * `anypdf:viewer:first-page` when its bitmap is on a canvas), cold (new page, new workers) each run.
 * Smooth scrolling: a scripted fling through the document, one step per animation frame, with frame
 * intervals and long tasks recorded; renders of pages that fly past must be cancelled.
 */

const corpus = (file: string) =>
  fileURLToPath(new URL(`../bench/corpus/files/${file}`, import.meta.url));
const LARGE = corpus('large/1000-pages.pdf');
const FIRST_PAGE_BUDGET_MS = 1000;
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** Records CSP and Trusted Types violations and uncaught errors. */
function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (/Content Security Policy|TrustedScript|Trusted Types/i.test(m.text())) {
      problems.push(`console: ${m.text()}`);
    }
  });
  return problems;
}

async function openViewer(page: Page): Promise<void> {
  await page.goto('/en/viewer/');
  await expect(page.locator('[data-viewer="empty"]')).toBeVisible();
}

/** Opens a corpus file from the picker and waits for its first page to be drawn. */
async function openFile(page: Page, file: string): Promise<void> {
  await page.locator('[data-viewer-input]').setInputFiles(file);
  await expect(page.locator('.viewer[data-first-page="painted"]')).toBeAttached({
    timeout: 15_000,
  });
}

function firstPageMs(page: Page): Promise<number> {
  return page.evaluate(() => {
    const open = performance.getEntriesByName('anypdf:viewer:open')[0];
    const first = performance.getEntriesByName('anypdf:viewer:first-page')[0];
    if (open === undefined || first === undefined) throw new Error('viewer marks missing');
    return first.startTime - open.startTime;
  });
}

interface Renders {
  started: number;
  done: number;
  cancelled: number;
  skipped: number;
}

function renders(page: Page): Promise<Renders> {
  return page.locator('.viewer').evaluate(async (el) => {
    await new Promise((r) => setTimeout(r, 300)); // the counters are written every 250 ms
    const [started = 0, done = 0, cancelled = 0, skipped = 0] = (
      el.getAttribute('data-renders') ?? ''
    )
      .split('/')
      .map(Number);
    return { started, done, cancelled, skipped };
  });
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const percentile = (xs: number[], p: number) =>
  [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))] ?? 0;

// Timing tests: tagged `@perf`, so they run in the `<browser>-perf` projects after every other test
// (playwright.config.ts), and serial, so parallel pages don't starve each other's main thread.
test.describe('viewer acceptance (1,000 pages)', { tag: '@perf' }, () => {
  test.describe.configure({ mode: 'serial' });

  test('shows the first page of a 1,000-page file in ≤ 1 s, cold, five times', async ({
    browser,
  }) => {
    test.slow();
    const times: number[] = [];
    for (let run = 0; run < 5; run++) {
      // A new context each run: new workers, the engine compiled again, nothing open.
      const context = await browser.newContext({ serviceWorkers: 'block' });
      const page = await context.newPage();
      const problems = watch(page);
      await openViewer(page);
      await openFile(page, LARGE);
      await expect(page.locator('.viewer')).toHaveAttribute('data-page-count', '1000');
      times.push(await firstPageMs(page));
      expect(problems).toEqual([]);
      await context.close();
    }
    const summary = `first page of 1,000: median ${median(times).toFixed(0)} ms, max ${Math.max(...times).toFixed(0)} ms (${times.map((t) => t.toFixed(0)).join(', ')})`;
    test.info().annotations.push({ type: 'measure', description: summary });
    console.log(summary);
    expect(Math.max(...times)).toBeLessThanOrEqual(FIRST_PAGE_BUDGET_MS);
  });

  test('scrolls through the 1,000-page file smoothly and cancels pages that fly past', async ({
    page,
    browserName,
  }) => {
    test.slow();
    // Long tasks can only be observed in Chromium: Firefox and WebKit have no `longtask` entry type,
    // so there the fling is judged by frame intervals alone.
    const longTasksObservable = await page.evaluate(() =>
      PerformanceObserver.supportedEntryTypes.includes('longtask'),
    );
    expect(longTasksObservable).toBe(browserName === 'chromium');
    const problems = watch(page);
    await openViewer(page);
    await openFile(page, LARGE);
    const before = await renders(page);
    // Fling: 400 frames, 2,000 CSS px per frame (about two pages a frame at fit width, 120,000 px/s
    // at 60 fps), recording frame intervals and long tasks on the main thread.
    const fling = await page.locator('.viewer-scroller').evaluate(async (el) => {
      const longTasks: number[] = [];
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) longTasks.push(entry.duration);
      });
      if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
        observer.observe({ type: 'longtask', buffered: false });
      }
      const frames: number[] = [];
      let last = performance.now();
      for (let i = 0; i < 400; i++) {
        el.scrollTop += 2000;
        const now = await new Promise<number>((r) => requestAnimationFrame(r));
        frames.push(now - last);
        last = now;
      }
      observer.disconnect();
      return { frames, longTasks, scrollTop: el.scrollTop };
    });
    const after = await renders(page);
    const passed = await page.locator('#viewer-page-number').inputValue();
    const p95 = percentile(fling.frames, 0.95);
    const summary = `fling over ${String(fling.frames.length)} frames: median frame ${median(fling.frames).toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, max ${Math.max(...fling.frames).toFixed(1)} ms; long tasks ${longTasksObservable ? `${String(fling.longTasks.length)} (max ${Math.max(0, ...fling.longTasks).toFixed(0)} ms)` : 'not observable in this browser'}; reached page ${passed}; renders started ${String(after.started - before.started)}, cancelled while running ${String(after.cancelled - before.cancelled)}, skipped before starting ${String(after.skipped - before.skipped)}`;
    test.info().annotations.push({ type: 'measure', description: summary });
    console.log(summary);
    expect(fling.scrollTop).toBeGreaterThan(600_000);
    // Frame budgets are not checked in WebKit: Playwright's WebKit on Linux paints in software and
    // can't scroll even an empty page at 30 fps (a plain 2,000,000 px gradient scroller: median
    // frame 37 ms, p95 43 ms, against 16.7 ms in Chromium; probe 2026-12-21), so its frame
    // intervals say nothing about the viewer. Its slower frames also leave each page on screen
    // long enough for its render to start, so the render count isn't compared either. Real Safari
    // is still to be measured (still-open.md).
    const framesMeaningful = browserName !== 'webkit';
    // Smooth: 95 % of frames within two display frames, no main-thread task over 100 ms.
    if (framesMeaningful) expect(p95).toBeLessThanOrEqual(34);
    expect(fling.longTasks.filter((d) => d > 100)).toEqual([]);
    // Pages that only fly past cost little: their requests are cancelled or never start, so far
    // fewer renders run than pages passed.
    const cancelled = after.cancelled - before.cancelled + (after.skipped - before.skipped);
    expect(cancelled).toBeGreaterThan(0);
    if (framesMeaningful) expect(after.started - before.started).toBeLessThan(Number(passed));
    // Where the fling stopped, the pages on screen are drawn within a second.
    await expect(page.locator('.viewer-page[data-state="painted"]').first()).toBeVisible();
    const current = Number(await page.locator('#viewer-page-number').inputValue());
    expect(current).toBeGreaterThan(100);
    await expect(page.locator(`.viewer-page[data-page="${String(current - 1)}"]`)).toHaveAttribute(
      'data-state',
      'painted',
      { timeout: 1000 },
    );
    // Jump to the last page by number.
    await page.locator('#viewer-page-number').fill('1000');
    await page.locator('#viewer-page-number').press('Enter');
    await expect(page.locator('.viewer-page[data-page="999"]')).toHaveAttribute(
      'data-state',
      'painted',
    );
    expect(problems).toEqual([]);
  });

  test('finds a phrase on page 500 of 1,000 and jumps to it', async ({ page }) => {
    await openViewer(page);
    await openFile(page, LARGE);
    await page.keyboard.press('Control+f');
    await page.getByRole('searchbox', { name: 'Find' }).fill('Page 500 of 1000');
    const status = page.locator('.viewer-find-status');
    await expect(status).toHaveText('Match 1 of 1', { timeout: 30_000 });
    await expect(page.locator('#viewer-page-number')).toHaveValue('500');
    await expect(
      page.locator('.viewer-page[data-page="499"] .viewer-match[data-current]'),
    ).toBeAttached();
  });
});

test.describe('viewer', () => {
  test('text layer: selection and copy give the page text', async ({
    page,
    context,
    browserName,
  }) => {
    // Playwright knows different clipboard permissions per browser: Chromium needs both, WebKit
    // knows only `clipboard-read`, and Firefox knows neither (its test profile already lets the
    // page read the clipboard). Probed with Playwright 1.63, 2026-12-21.
    const clipboard: Record<typeof browserName, string[]> = {
      chromium: ['clipboard-read', 'clipboard-write'],
      firefox: [],
      webkit: ['clipboard-read'],
    };
    await context.grantPermissions(clipboard[browserName]);
    await openViewer(page);
    await openFile(page, corpus('text/report-en-1p.pdf'));
    const layer = page.locator('.viewer-page[data-page="0"] [data-text-layer="ready"]');
    await expect(layer).toBeAttached();
    // Select the whole text layer of page 1 and copy it.
    const selected = await layer.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return selection?.toString() ?? '';
    });
    expect(selected).toContain('One-page summary');
    expect(selected).toContain('the imaginary library compared the average delivery time');
    // Lines are separated by line breaks, words by spaces.
    expect(selected).toMatch(/One-page summary\s*\n/);
    await page.keyboard.press('Control+c');
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain('One-page summary');
    // A dragged selection over the first line selects its words.
    const span = layer.locator('span').first();
    const box = await span.boundingBox();
    if (box === null) throw new Error('no span box');
    await page.mouse.move(box.x + 1, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    expect(await page.evaluate(() => getSelection()?.toString().trim())).toMatch(
      /^One-page summar/,
    );
  });

  for (const [file, query, page] of [
    // One word: PDFium breaks some Arabic words at joins into separate lines (still-open.md).
    ['multilingual/ar.pdf', 'الماسح', 1],
    ['multilingual/ja.pdf', '閲覧室', 1],
    ['multilingual/zh-Hans.pdf', '阅览室', 1],
  ] as const) {
    test(`finds text in ${file} (right-to-left and CJK)`, async ({ page: p }) => {
      await openViewer(p);
      await openFile(p, corpus(file));
      await p.keyboard.press('Control+f');
      await p.getByRole('searchbox', { name: 'Find' }).fill(query);
      await expect(p.locator('.viewer-find-status')).toHaveText(/^Match 1 of [\d,]+$/);
      expect(
        Number(await p.locator('.viewer-find-status').getAttribute('data-matches')),
      ).toBeGreaterThan(0);
      await expect(
        p.locator(`.viewer-page[data-page="${String(page - 1)}"] .viewer-match`).first(),
      ).toBeAttached();
      // The text layer holds the page's text in this script.
      await expect(
        p.locator(`.viewer-page[data-page="${String(page - 1)}"] [data-text-layer="ready"]`),
      ).toContainText(query.split(' ')[0] ?? query);
    });
  }

  test('find: next and previous, Escape closes', async ({ page }) => {
    await openViewer(page);
    await openFile(page, corpus('text/report-en.pdf'));
    await page.getByRole('button', { name: 'Find' }).click();
    const box = page.getByRole('searchbox', { name: 'Find' });
    await box.fill('the');
    const status = page.locator('.viewer-find-status');
    await expect(status).toHaveText(/^Match 1 of [\d,]+$/);
    await box.press('Enter');
    await expect(status).toHaveText(/^Match 2 of [\d,]+$/);
    await box.press('Shift+Enter');
    await expect(status).toHaveText(/^Match 1 of [\d,]+$/);
    await box.fill('no such words here');
    await expect(status).toHaveText('No matches');
    await box.press('Escape');
    await expect(box).toBeHidden();
  });

  test('outline: lists the bookmarks and goes to their pages', async ({ page }) => {
    await openViewer(page);
    await openFile(page, corpus('structure/outline-named-dests.pdf'));
    await page.getByRole('tab', { name: 'Outline' }).click();
    const outline = page.getByRole('navigation', { name: 'Outline' });
    await expect(outline.getByRole('button')).toHaveText([
      'Chapter 1 (named destination)',
      'Chapter 1.1',
      'Chapter 1.2',
      'Chapter 2 (named destination)',
      'Chapter 2.1',
      'Chapter 2.2',
      'Chapter 3 (named destination)',
      'Chapter 3.1',
      'Chapter 3.2',
    ]);
    // Zoom to fit the page so one page fills the window, then follow a bookmark to page 4.
    await page.locator('#viewer-zoom').selectOption('page');
    await outline.getByRole('button', { name: 'Chapter 2.2' }).click();
    await expect(page.locator('#viewer-page-number')).toHaveValue('4');
  });

  test('thumbnails: one per page, the current page marked, a click goes to it', async ({
    page,
  }) => {
    await openViewer(page);
    await openFile(page, corpus('structure/outline-named-dests.pdf'));
    const thumbs = page.locator('.viewer-thumb');
    await expect(thumbs.first()).toHaveAttribute('aria-current', 'page');
    await page.locator('#viewer-zoom').selectOption('page');
    await page.getByRole('button', { name: 'Go to page 5' }).click();
    await expect(page.locator('#viewer-page-number')).toHaveValue('5');
    await expect(page.getByRole('button', { name: 'Go to page 5' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('an unloadable page shows an error in place, the others render', async ({ page }) => {
    await openViewer(page);
    await openFile(page, corpus('damaged/page-count-wrong.pdf'));
    await expect(page.locator('.viewer')).toHaveAttribute('data-page-count', '10');
    await page.locator('#viewer-zoom').selectOption('page');
    await page.locator('#viewer-page-number').fill('4');
    await page.locator('#viewer-page-number').press('Enter');
    const broken = page.locator('.viewer-page[data-page="3"]');
    await expect(broken).toHaveAttribute('data-state', 'error');
    await expect(broken).toContainText("Error: Page 4 can't be shown");
    await expect(broken).toContainText('This part of the file is damaged or missing.');
    await page.locator('#viewer-page-number').fill('1');
    await page.locator('#viewer-page-number').press('Enter');
    await expect(page.locator('.viewer-page[data-page="0"]')).toHaveAttribute(
      'data-state',
      'painted',
    );
  });

  test('zoom: presets, + and -, fit; large zooms draw sharp tiles of the visible part', async ({
    page,
  }) => {
    await openViewer(page);
    await openFile(page, corpus('text/report-en-1p.pdf'));
    const zoom = page.locator('#viewer-zoom');
    await expect(zoom).toHaveValue('width');
    await zoom.selectOption('1');
    const width100 = await page
      .locator('.viewer-page[data-page="0"]')
      .evaluate((el) => el.getBoundingClientRect().width);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(zoom).toHaveValue('1.25');
    const width125 = await page
      .locator('.viewer-page[data-page="0"]')
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(width125 / width100).toBeCloseTo(1.25, 1);
    await page.locator('.viewer-scroller').focus();
    await page.keyboard.press('-');
    await expect(zoom).toHaveValue('1');
    // 300 % at a device pixel ratio of 1 is 288 DPI: drawn as a low-resolution base plus sharp
    // 512 px tiles of the part on screen (still-open.md "300 DPI hand-off"). Time until every tile
    // on screen is drawn.
    const tiled = await page.evaluate(async () => {
      const select = document.querySelector<HTMLSelectElement>('#viewer-zoom');
      if (select === null) throw new Error('no zoom select');
      const t0 = performance.now();
      select.value = '3';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      for (;;) {
        await new Promise((r) => requestAnimationFrame(r));
        const tiles = [...document.querySelectorAll('.viewer-page[data-page="0"] .viewer-tile')];
        if (tiles.length > 0 && tiles.every((t) => t.hasAttribute('data-painted'))) {
          return { ms: performance.now() - t0, tiles: tiles.length };
        }
        if (performance.now() - t0 > 10_000) throw new Error('tiles not drawn');
      }
    });
    const summary = `288 DPI: ${String(tiled.tiles)} tiles on screen sharp after ${tiled.ms.toFixed(0)} ms`;
    test.info().annotations.push({ type: 'measure', description: summary });
    console.log(summary);
    await zoom.selectOption('4');
    const tiles = page.locator('.viewer-page[data-page="0"] .viewer-tile');
    await expect(tiles.first()).toBeAttached();
    // Only the tiles on screen: a 400 % letter page is about 6 × 8 tiles of 512 px.
    expect(await tiles.count()).toBeLessThan(20);
  });

  test('night mode inverts the pages in grey and is remembered', async ({ page }) => {
    await openViewer(page);
    await openFile(page, corpus('text/report-en-1p.pdf'));
    const canvas = page.locator('.viewer-page[data-page="0"] .viewer-canvas');
    expect(await canvas.evaluate((el) => getComputedStyle(el).filter)).toBe('none');
    await page.getByRole('button', { name: 'Night mode' }).click();
    await expect(page.getByRole('button', { name: 'Night mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await canvas.evaluate((el) => getComputedStyle(el).filter)).toBe(
      'grayscale(1) invert(1)',
    );
    await settle(page);
    await page.reload();
    await openFile(page, corpus('text/report-en-1p.pdf'));
    await expect(page.locator('.viewer')).toHaveAttribute('data-night', '');
  });

  test('presentation mode: one page at a time, keys move, Escape leaves', async ({ page }) => {
    await openViewer(page);
    await openFile(page, corpus('structure/outline-named-dests.pdf'));
    await page.getByRole('button', { name: 'Present' }).click();
    const dialog = page.getByRole('dialog', { name: 'Presentation' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Page 1 of 6');
    await page.keyboard.press('ArrowRight');
    await expect(dialog).toContainText('Page 2 of 6');
    await page.keyboard.press('End');
    await expect(dialog).toContainText('Page 6 of 6');
    await expect(dialog.locator('canvas')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.locator('#viewer-page-number')).toHaveValue('6');
  });

  test('print: renders every page for the print sheet and opens the print dialog', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.print = () => {
        document.documentElement.dataset['printed'] = String(
          document.querySelectorAll('.viewer-print-root img').length,
        );
      };
    });
    await openViewer(page);
    await openFile(page, corpus('structure/outline-named-dests.pdf'));
    await page.getByRole('button', { name: 'Print' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-printed', '6');
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.viewer-print-root img').first()).toBeVisible();
    await expect(page.locator('.viewer')).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(page.locator('.viewer-print-root')).toHaveCount(0);
  });

  test('a file that is not a PDF shows an error with what to do', async ({ page }) => {
    await openViewer(page);
    await page.locator('[data-viewer-input]').setInputFiles(corpus('damaged/not-a-pdf-html.pdf'));
    const error = page.locator('[data-viewer="error"]');
    await expect(error).toHaveAttribute('data-error', 'not-a-pdf');
    await expect(error).toContainText("This isn't a PDF file.");
  });

  test('is axe clean: empty, with a document, find open, and in presentation', async ({ page }) => {
    const problems = watch(page);
    await openViewer(page);
    const scan = async () => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(AXE_TAGS)
        .include('.viewer-screen')
        .analyze();
      return violations.map(
        (v) => `${v.id} (${v.impact ?? ''}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      );
    };
    expect(await scan()).toEqual([]);
    await openFile(page, corpus('text/report-en-1p.pdf'));
    await expect(page.locator('[data-text-layer="ready"]').first()).toBeAttached();
    expect(await scan()).toEqual([]);
    await page.keyboard.press('Control+f');
    await page.getByRole('searchbox', { name: 'Find' }).fill('summary');
    await expect(page.locator('.viewer-find-status')).toHaveText(/^Match 1 of/);
    expect(await scan()).toEqual([]);
    await page.getByRole('button', { name: 'Present' }).click();
    await expect(page.getByRole('dialog', { name: 'Presentation' })).toBeVisible();
    expect(await scan()).toEqual([]);
    expect(problems).toEqual([]);
  });

  test('exposes the page text to assistive technology', async ({ page }) => {
    await openViewer(page);
    await openFile(page, corpus('text/report-en-1p.pdf'));
    await expect(page.locator('[data-text-layer="ready"]').first()).toBeAttached();
    const snapshot = await page.locator('.viewer-scroller').ariaSnapshot();
    expect(snapshot).toContain('region "Pages of the document"');
    expect(snapshot).toContain('group "Page 1 of 1"');
    expect(snapshot).toContain('One-page summary');
  });
});
