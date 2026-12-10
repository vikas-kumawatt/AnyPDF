/**
 * Headless Chromium for the generators that need a real text renderer: scans (rasterised text
 * with word boxes), tagged PDFs from HTML, and JPEG/WebP encoding. Uses the Playwright that the
 * repository already pins. Fonts are loaded from bench/.cache/fonts through @font-face, so the
 * output never depends on system fonts.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser } from '@playwright/test';
import { FONT_FILES, fontPath, type FontKey } from './fonts.ts';
import type { BrowserLike } from './types.ts';
import { BENCH_DIR } from '../gen/util.ts';

const HTML_DIR = join(BENCH_DIR, '.cache', 'html');

/** @font-face rules for every corpus font, as family "C-<key>". */
export function fontFaceCss(): string {
  return (Object.keys(FONT_FILES) as FontKey[])
    .map(
      (k) =>
        `@font-face{font-family:"C-${k}";src:url("${pathToFileURL(fontPath(k)).href}");font-weight:100 900;}`,
    )
    .join('\n');
}

let counter = 0;

export async function launchBrowser(): Promise<BrowserLike & { close(): Promise<void> }> {
  const browser: Browser = await chromium.launch();
  mkdirSync(HTML_DIR, { recursive: true });
  const ctx = await browser.newContext({ deviceScaleFactor: 1 });

  const open = async (html: string) => {
    const file = join(HTML_DIR, `page-${String(++counter)}.html`);
    writeFileSync(file, html);
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    return page;
  };

  return {
    version: browser.version(),
    async pdf(html, o = {}) {
      const page = await open(html);
      const buf = await page.pdf({
        format: o.format ?? 'A4',
        landscape: o.landscape ?? false,
        printBackground: true,
        tagged: o.tagged ?? false,
        outline: o.outline ?? false,
        margin: { top: '20mm', bottom: '20mm', left: '18mm', right: '18mm' },
      });
      await page.close();
      return new Uint8Array(buf);
    },
    async evaluate<T>(html: string, fn: string, arg?: unknown): Promise<T> {
      const page = await open(html);
      // A string expression: the function source is generator code from this repository.
      const result: unknown = await page.evaluate(`(${fn})(${JSON.stringify(arg ?? null)})`);
      await page.close();
      return result as T;
    },
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- typed by the caller, like evaluate
    async capture<T>(html: string, width: number, height: number, scale: number, fn?: string) {
      const c = await browser.newContext({ deviceScaleFactor: scale, viewport: { width, height } });
      const file = join(HTML_DIR, `page-${String(++counter)}.html`);
      writeFileSync(file, html);
      const page = await c.newPage();
      await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready.then(() => true));
      const data = (fn ? await page.evaluate(`(${fn})(${String(scale)})`) : null) as T;
      const png = new Uint8Array(await page.screenshot({ type: 'png', fullPage: false }));
      await c.close();
      return { png, data };
    },
    async close() {
      await browser.close();
    },
  };
}

/** Encodes a raster with the browser's canvas encoder (image/jpeg, image/webp or image/png). */
export async function encodeWithCanvas(
  br: BrowserLike,
  r: { w: number; h: number; c: 1 | 3 | 4; data: Uint8Array },
  mime: string,
  quality: number,
): Promise<Uint8Array> {
  const rgba = new Uint8Array(r.w * r.h * 4);
  for (let i = 0; i < r.w * r.h; i++) {
    const g = r.c === 1;
    rgba[i * 4] = r.data[i * r.c] ?? 0;
    rgba[i * 4 + 1] = r.data[i * r.c + (g ? 0 : 1)] ?? 0;
    rgba[i * 4 + 2] = r.data[i * r.c + (g ? 0 : 2)] ?? 0;
    rgba[i * 4 + 3] = r.c === 4 ? (r.data[i * 4 + 3] ?? 255) : 255;
  }
  const b64 = await br.evaluate<string>(
    '<!doctype html><title>enc</title>',
    `async (a) => {
      const bin = atob(a.data); const px = new Uint8ClampedArray(bin.length);
      for (let i = 0; i < bin.length; i++) px[i] = bin.charCodeAt(i);
      const c = document.createElement('canvas'); c.width = a.w; c.height = a.h;
      c.getContext('2d').putImageData(new ImageData(px, a.w, a.h), 0, 0);
      const url = c.toDataURL(a.mime, a.q);
      if (!url.startsWith('data:' + a.mime)) throw new Error('encoder not supported: ' + a.mime);
      return url.slice(url.indexOf(',') + 1);
    }`,
    { data: Buffer.from(rgba).toString('base64'), w: r.w, h: r.h, mime, q: quality },
  );
  return new Uint8Array(Buffer.from(b64, 'base64'));
}
