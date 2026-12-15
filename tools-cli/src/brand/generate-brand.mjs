#!/usr/bin/env node
// @ts-check
// Generates the placeholder brand assets (P0-09, decision D-03) into apps/web/public.
//
//   pnpm run brand                        # writes the assets
//   pnpm run brand -- --preview out.png   # also renders a light/dark contact sheet
//
// The wordmark and icon glyph are Playfair Display converted to SVG outlines, so no font file
// is shipped and the Reserved Font Name rule (OFL-1.1 §3, licence register F7) does not apply.
// The font is read from the unmodified google/fonts file, pinned by commit and sha256 below.
// Colours, font family and weights are the `brand.*` component tokens, read from the token build
// (packages/tokens/build/tokens.json, P1-26). PNG and ICO files are rasterised with Playwright's
// Chromium, which is already a dev dependency.
//
// Documentation: docs/brand/placeholder-brand.md

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { parseArgs } from 'node:util';

import { chromium } from '@playwright/test';
import opentype from 'opentype.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');

export const FONT = {
  file: 'PlayfairDisplay[wght].ttf',
  url: 'https://raw.githubusercontent.com/google/fonts/11798075/ofl/playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf',
  sha256: 'c40f2293766a503bc70cce9e512ef844a4ccb7cbcde792fe2ea31d191917d8d6',
};

const ICON_VIEWBOX = 512;

/** @typedef {import('opentype.js').Font} Font */
/** @typedef {{ height: number, cx: number, cy: number }} Fit */

/** The token build's resolved values (light theme, default locale), keyed by token path. */
export const TOKENS_JSON = join(repoRoot, 'packages/tokens/build/tokens.json');
export const FONT_MANIFEST = join(repoRoot, 'packages/tokens/fonts/manifest.json');

/** Brand content, not visual values: the name and the icon glyph. */
export const BRAND = { name: 'AnyPDF', glyph: 'A' };

/**
 * Returns a token's resolved value from the token build (`tokens.json`'s `tokens` map).
 * @param {unknown} build
 * @param {string} path
 * @returns {string | number}
 */
export function tokenValue(build, path) {
  const tokens = /** @type {{ tokens?: Record<string, unknown> }} */ (build).tokens ?? {};
  const value = tokens[path];
  if (value === undefined) throw new Error(`Unknown token: ${path}`);
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new Error(`Token is not a string or number: ${path}`);
  }
  return value;
}

/**
 * The upstream design name for a served family name. P1-27 serves Playfair Display subset and renamed
 * "AnyPDF Display" (OFL Reserved Font Name; packages/tokens/fonts/manifest.json `rename`), but the brand
 * is drawn from the unmodified upstream file, which keeps its own name.
 * @param {string} family
 * @returns {string}
 */
export function upstreamFamily(family) {
  /** @type {unknown} */
  const parsed = JSON.parse(readFileSync(FONT_MANIFEST, 'utf8'));
  const manifest = /** @type {{ families: { rename?: { from: string, to: string } }[] }} */ (
    parsed
  );
  const match = manifest.families.find((f) => f.rename?.to === family);
  return match?.rename ? match.rename.from : family;
}

/**
 * The first family of a CSS font stack: `'Playfair Display', Georgia, serif` → `Playfair Display`.
 * @param {string} stack
 */
export function primaryFamily(stack) {
  return (stack.split(',')[0] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2');
}

/** @param {unknown} tokens @param {string} path */
const str = (tokens, path) => String(tokenValue(tokens, path));
/** @param {unknown} tokens @param {string} path */
const num = (tokens, path) => Number(tokenValue(tokens, path));

/** Formats an SVG coordinate (2 decimals at most). @param {number} x */
const f = (x) => String(Math.round(x * 100) / 100);

/** @param {Buffer} buffer */
function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

/**
 * @param {string} fontPath
 * @returns {Font}
 */
function loadFont(fontPath) {
  if (!existsSync(fontPath)) {
    throw new Error(
      `Font not found at ${fontPath}.\nDownload the pinned, unmodified file first:\n` +
        `  mkdir -p "${dirname(fontPath)}" && curl -fsSL -o "${fontPath}" "${FONT.url}"`,
    );
  }
  const buffer = readFileSync(fontPath);
  const digest = sha256(buffer);
  if (digest !== FONT.sha256) {
    throw new Error(`Font sha256 mismatch: expected ${FONT.sha256}, got ${digest}`);
  }
  return opentype.parse(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
  );
}

/**
 * Outlines `text` at the given weight, scaled to the target ink height and centred on (cx, cy).
 * @param {Font} font
 * @param {string} text
 * @param {number} weight
 * @param {Fit} fit
 */
function outline(font, text, weight, fit) {
  const options = { kerning: true, variation: { wght: weight } };
  const unit = font.getPath(text, 0, 0, font.unitsPerEm, options).getBoundingBox();
  const inkWidth = unit.x2 - unit.x1;
  const inkHeight = unit.y2 - unit.y1;
  const scale = fit.height / inkHeight;
  const size = font.unitsPerEm * scale;
  const width = inkWidth * scale;
  const height = inkHeight * scale;
  const x = fit.cx - width / 2 - unit.x1 * scale;
  const y = fit.cy - height / 2 - unit.y1 * scale;
  const path = font.getPath(text, x, y, size, options);
  return { d: path.toPathData(2), width, height };
}

/** @param {string} viewBox @param {string} body @param {string} title */
function svg(viewBox, body, title) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${title}">` +
    `<title>${title}</title>${body}</svg>\n`
  );
}

/** @param {Font} font @param {unknown} tokens */
function buildWordmark(font, tokens) {
  const name = BRAND.name;
  const weight = num(tokens, 'brand.wordmark.weight');
  const capHeight = 100;
  const pad = 8;
  const probe = outline(font, name, weight, { height: capHeight, cx: 0, cy: 0 });
  const w = Math.ceil(probe.width + pad * 2);
  const h = Math.ceil(probe.height + pad * 2);
  const { d } = outline(font, name, weight, { height: capHeight, cx: w / 2, cy: h / 2 });
  /** @param {string} fill */
  const make = (fill) => svg(`0 0 ${f(w)} ${f(h)}`, `<path fill="${fill}" d="${d}"/>`, name);
  return {
    'brand/wordmark.svg': make('currentColor'),
    'brand/wordmark-on-light.svg': make(str(tokens, 'brand.wordmark.on-light')),
    'brand/wordmark-on-dark.svg': make(str(tokens, 'brand.wordmark.on-dark')),
  };
}

/**
 * Icon variants, all on a 512 viewBox.
 * - `rounded`: rounded tile with a keyline, for favicons and general use.
 * - `square`: full-bleed opaque square (apple-touch, maskable). `safe` shrinks the glyph into the
 *   maskable safe zone (a centred circle with 40% radius).
 * - `knockout`: the rounded tile with the glyph cut out, for the manifest's "monochrome" purpose,
 *   which uses only the alpha channel.
 * @param {Font} font
 * @param {unknown} tokens
 * @param {'rounded' | 'square' | 'knockout'} variant
 * @param {{ safe?: boolean }} [options]
 */
function buildIcon(font, tokens, variant, { safe = false } = {}) {
  const name = BRAND.name;
  const tile = str(tokens, 'brand.icon.tile');
  const ink = str(tokens, 'brand.icon.ink');
  const keyline = str(tokens, 'brand.icon.keyline');
  const s = ICON_VIEWBOX;
  const glyphHeight = s * (safe ? 0.46 : 0.58);
  const { d } = outline(font, BRAND.glyph, num(tokens, 'brand.icon.weight'), {
    height: glyphHeight,
    cx: s / 2,
    cy: s / 2,
  });
  const radius = s * 0.22;
  const stroke = s / 64;
  const inset = stroke / 2;
  const roundedTile = `x="${f(inset)}" y="${f(inset)}" width="${f(s - stroke)}" height="${f(s - stroke)}" rx="${f(radius - inset)}"`;
  let body;
  if (variant === 'square') {
    body = `<rect width="${f(s)}" height="${f(s)}" fill="${tile}"/><path fill="${ink}" d="${d}"/>`;
  } else if (variant === 'knockout') {
    body =
      // Mask luminance is functional, not a brand colour: white keeps the tile, black cuts the glyph.
      `<mask id="glyph"><rect width="${f(s)}" height="${f(s)}" fill="white"/><path fill="black" d="${d}"/></mask>` +
      `<rect width="${f(s)}" height="${f(s)}" rx="${f(radius)}" fill="${tile}" mask="url(#glyph)"/>`;
  } else {
    body =
      `<rect ${roundedTile} fill="${tile}" stroke="${keyline}" stroke-width="${f(stroke)}"/>` +
      `<path fill="${ink}" d="${d}"/>`;
  }
  return svg(`0 0 ${f(s)} ${f(s)}`, body, name);
}

/**
 * Packs PNG images into an ICO container (PNG-in-ICO, supported by every current browser).
 * @param {{ size: number, data: Buffer }[]} pngs
 */
export function packIco(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries = [];
  let offset = 6 + 16 * pngs.length;
  for (const { size, data } of pngs) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(entry);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} svgText
 * @param {number} size
 */
async function rasterise(page, svgText, size) {
  await page.setViewportSize({ width: size, height: size });
  const src = `data:image/svg+xml;base64,${Buffer.from(svgText).toString('base64')}`;
  await page.setContent(
    `<html><body style="margin:0"><img src="${src}" width="${f(size)}" height="${f(size)}" style="display:block"></body></html>`,
  );
  await page.locator('img').evaluate((img) => /** @type {HTMLImageElement} */ (img).decode());
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {Record<string, string | Buffer>} files
 * @param {unknown} tokens
 * @param {string} out
 */
async function renderPreview(page, files, tokens, out) {
  const light = str(tokens, 'brand.preview.light-bg');
  const dark = str(tokens, 'brand.preview.dark-bg');
  /** @param {string} path */
  const base64 = (path) => {
    const data = files[path];
    if (data === undefined) throw new Error(`No generated file ${path}`);
    return Buffer.from(data).toString('base64');
  };
  /** @param {string} path @param {number} size */
  const img = (path, size) =>
    `<img src="data:${path.endsWith('.png') ? 'image/png' : 'image/svg+xml'};base64,${base64(path)}" height="${String(size)}">`;
  // The OS draws a "monochrome" icon from its alpha channel in a colour of its choosing; show it in the
  // panel's foreground colour.
  /** @param {string} path @param {number} size */
  const tinted = (path, size) =>
    `<div style="width:${String(size)}px;height:${String(size)}px;background:currentColor;mask:url(data:image/png;base64,${base64(path)}) center/contain no-repeat"></div>`;
  /** @param {string} bg @param {string} fg @param {string} wordmark */
  const panel = (bg, fg, wordmark) =>
    `<div style="background:${bg};color:${fg};padding:32px;display:flex;gap:24px;align-items:center">` +
    `${img(wordmark, 64)}${img('icon.svg', 128)}${img('icon-maskable-512.png', 128)}` +
    `${img('apple-touch-icon.png', 90)}${tinted('icon-monochrome-512.png', 64)}${img('icon-192.png', 48)}` +
    `${img('favicon.svg', 32)}${img('favicon.svg', 16)}</div>`;
  await page.setViewportSize({ width: 1000, height: 400 });
  await page.setContent(
    `<html><body style="margin:0">${panel(light, dark, 'brand/wordmark-on-light.svg')}${panel(dark, light, 'brand/wordmark-on-dark.svg')}</body></html>`,
  );
  await page.screenshot({ path: out, fullPage: true });
}

async function main() {
  const { values } = parseArgs({
    // pnpm forwards a literal '--' (pnpm run brand -- --preview x.png); drop it.
    args: process.argv.slice(2).filter((arg) => arg !== '--'),
    options: {
      font: { type: 'string', default: join(repoRoot, 'tools-cli/.cache/fonts', FONT.file) },
      out: { type: 'string', default: join(repoRoot, 'apps/web/public') },
      preview: { type: 'string' },
    },
  });
  /** @type {unknown} */
  const tokens = JSON.parse(readFileSync(TOKENS_JSON, 'utf8'));
  const family = upstreamFamily(primaryFamily(str(tokens, 'brand.wordmark.family')));
  const font = loadFont(resolve(values.font));
  const names = font.names.windows ?? font.names;
  const fontFamily = names['preferredFamily']?.['en'] ?? names['fontFamily']?.['en'];
  if (fontFamily !== family) {
    throw new Error(`Expected the ${family} font, got ${String(fontFamily)}`);
  }

  /** @type {Record<string, string | Buffer>} */
  const files = { ...buildWordmark(font, tokens) };
  const rounded = buildIcon(font, tokens, 'rounded');
  files['icon.svg'] = rounded;
  files['favicon.svg'] = rounded;

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });
    const square = buildIcon(font, tokens, 'square');
    const maskable = buildIcon(font, tokens, 'square', { safe: true });
    const knockout = buildIcon(font, tokens, 'knockout');
    files['icon-192.png'] = await rasterise(page, rounded, 192);
    files['icon-512.png'] = await rasterise(page, rounded, 512);
    files['icon-maskable-512.png'] = await rasterise(page, maskable, 512);
    files['icon-monochrome-512.png'] = await rasterise(page, knockout, 512);
    files['apple-touch-icon.png'] = await rasterise(page, square, 180);
    const icoSizes = [16, 32, 48];
    const icoPngs = [];
    for (const size of icoSizes) icoPngs.push({ size, data: await rasterise(page, rounded, size) });
    files['favicon.ico'] = packIco(icoPngs);

    for (const [path, data] of Object.entries(files)) {
      const target = join(values.out, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, data);
      console.log(`wrote ${target}`);
    }
    if (values.preview) {
      await renderPreview(page, files, tokens, resolve(values.preview));
      console.log(`wrote ${values.preview}`);
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
