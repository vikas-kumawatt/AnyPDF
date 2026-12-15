import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  TOKENS_JSON,
  packIco,
  primaryFamily,
  tokenValue,
  upstreamFamily,
} from './generate-brand.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '../../../apps/web/public');
const tokens: unknown = JSON.parse(readFileSync(TOKENS_JSON, 'utf8'));

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Width and height from a PNG's IHDR chunk. */
function pngSize(data: Buffer) {
  expect(data.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

describe('tokenValue (token build)', () => {
  it('reads resolved brand tokens and fails on unknown paths', () => {
    expect(tokenValue(tokens, 'brand.icon.tile')).toBe(tokenValue(tokens, 'color.gray.1000'));
    expect(tokenValue(tokens, 'brand.wordmark.weight')).toBe(
      tokenValue(tokens, 'font.weight.bold'),
    );
    expect(primaryFamily(String(tokenValue(tokens, 'brand.wordmark.family')))).toBe(
      'AnyPDF Display',
    );
    expect(upstreamFamily('AnyPDF Display')).toBe('Playfair Display');
    expect(upstreamFamily('Instrument Sans')).toBe('Instrument Sans');
    expect(() => tokenValue(tokens, 'color.gray.123')).toThrow(/Unknown token/);
  });
});

describe('primaryFamily', () => {
  it('returns the first family of a stack without quotes', () => {
    expect(primaryFamily("'Playfair Display', Georgia, serif")).toBe('Playfair Display');
    expect(primaryFamily('"Instrument Sans", sans-serif')).toBe('Instrument Sans');
    expect(primaryFamily('serif')).toBe('serif');
  });
});

describe('packIco', () => {
  it('writes a directory entry per image, pointing at its PNG data', () => {
    const a = Buffer.from('first');
    const b = Buffer.from('second!');
    const ico = packIco([
      { size: 16, data: a },
      { size: 256, data: b },
    ]);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBe(2);
    expect(ico.readUInt8(6)).toBe(16);
    expect(ico.readUInt8(6 + 16)).toBe(0); // 256 is stored as 0
    const offset = ico.readUInt32LE(6 + 16 + 12);
    expect(ico.subarray(offset, offset + b.length).equals(b)).toBe(true);
  });
});

describe('committed brand assets (apps/web/public)', () => {
  it.each([
    ['icon-192.png', 192],
    ['icon-512.png', 512],
    ['icon-maskable-512.png', 512],
    ['icon-monochrome-512.png', 512],
    ['apple-touch-icon.png', 180],
  ])('%s is a %i px square PNG', (file, size) => {
    expect(pngSize(readFileSync(join(publicDir, file)))).toEqual({ width: size, height: size });
  });

  it('favicon.ico holds 16, 32 and 48 px PNGs', () => {
    const ico = readFileSync(join(publicDir, 'favicon.ico'));
    const sizes = [];
    for (let i = 0; i < ico.readUInt16LE(4); i++) {
      const entry = 6 + 16 * i;
      const data = ico.subarray(
        ico.readUInt32LE(entry + 12),
        ico.readUInt32LE(entry + 12) + ico.readUInt32LE(entry + 8),
      );
      sizes.push(pngSize(data).width);
    }
    expect(sizes).toEqual([16, 32, 48]);
  });

  // Playfair Display has a Reserved Font Name (licence register F7): ship outlines, never text set
  // in the font or an embedded font file.
  it.each([
    'icon.svg',
    'favicon.svg',
    'brand/wordmark.svg',
    'brand/wordmark-on-light.svg',
    'brand/wordmark-on-dark.svg',
  ])('%s is outlines only', (file) => {
    const svg = readFileSync(join(publicDir, file), 'utf8');
    expect(svg).toMatch(/<path /);
    expect(svg).not.toMatch(/<text|font-family|@font-face|<font/i);
  });

  it('the currentColor wordmark follows the surrounding text colour', () => {
    expect(readFileSync(join(publicDir, 'brand/wordmark.svg'), 'utf8')).toContain(
      'fill="currentColor"',
    );
  });
});
