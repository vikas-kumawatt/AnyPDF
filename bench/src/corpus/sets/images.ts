/**
 * Raster and vector inputs for images → PDF. Pixels are procedural (bench/src/gen/image.ts).
 * JPEG and WebP are encoded by Chromium's canvas, so those files need the browser.
 * Known gaps: HEIC, AVIF and JPEG XL (no licence-clean encoder available here); see README.
 */
import { encodeWithCanvas } from '../browser.ts';
import {
  bmp,
  diagram,
  gif,
  ico,
  jpegWithOrientation,
  photoLike,
  png,
  quantise,
  tiff,
  toGray,
  withAlpha,
  type Raster,
} from '../../gen/image.ts';
import { Rng, utf8 } from '../../gen/util.ts';
import type { Built, BuildContext, Spec } from '../types.ts';
import { gen } from './common.ts';

const G = gen('images.ts');

function spec(
  id: string,
  ext: string,
  description: string,
  tags: string[],
  build: (rng: Rng, ctx: BuildContext) => Promise<Uint8Array> | Uint8Array,
  o: { browser?: boolean; pages?: number; notes?: string } = {},
): Spec {
  return {
    id,
    file: `images/${id.replace(/^img-/, '')}.${ext}`,
    category: 'images',
    purposes: ['images-to-pdf'],
    tags: [ext, ...tags],
    description,
    generator: G,
    ...(o.browser ? { browser: true } : {}),
    expect: { opens: true, ...(o.pages ? { pages: o.pages } : {}) },
    build: async (ctx): Promise<Built> => {
      const bytes = await build(new Rng(id), ctx);
      return {
        bytes,
        ...(o.pages ? { pages: o.pages } : {}),
        truth: { images: o.pages ?? 1, ...(o.notes ? { notes: o.notes } : {}) },
      };
    },
  };
}

const jpeg = async (ctx: BuildContext, r: Raster, q = 0.85) =>
  encodeWithCanvas(await ctx.browser(), r, 'image/jpeg', q);

/** Draws a 24 MP scene in the page (sending raw pixels that size over CDP is too slow). */
async function largeJpeg(ctx: BuildContext, rng: Rng): Promise<Uint8Array> {
  const discs = Array.from({ length: 40 }, () => [
    rng.next(),
    rng.next(),
    rng.next(),
    rng.int(0, 255),
    rng.int(0, 255),
    rng.int(0, 255),
  ]);
  const b64 = await (
    await ctx.browser()
  ).evaluate<string>(
    '<!doctype html><title>large</title>',
    `(discs) => {
      const c = document.createElement('canvas'); c.width = 6000; c.height = 4000;
      const g = c.getContext('2d');
      const lg = g.createLinearGradient(0, 0, 6000, 4000); lg.addColorStop(0, '#d8d0c0'); lg.addColorStop(1, '#30405a');
      g.fillStyle = lg; g.fillRect(0, 0, 6000, 4000);
      for (const [x, y, r, cr, cg, cb] of discs) {
        const rg = g.createRadialGradient(x * 6000, y * 4000, 0, x * 6000, y * 4000, 200 + r * 900);
        rg.addColorStop(0, 'rgba(' + cr + ',' + cg + ',' + cb + ',0.8)'); rg.addColorStop(1, 'rgba(' + cr + ',' + cg + ',' + cb + ',0)');
        g.fillStyle = rg; g.fillRect(0, 0, 6000, 4000);
      }
      const url = c.toDataURL('image/jpeg', 0.7);
      return url.slice(url.indexOf(',') + 1);
    }`,
    discs,
  );
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

export function imagesSpecs(): Spec[] {
  return [
    spec(
      'img-photo-jpeg',
      'jpg',
      'Photo-like 1600×1200 baseline JPEG (sRGB, no EXIF).',
      ['photo'],
      (rng, ctx) => jpeg(ctx, photoLike(rng, 1600, 1200, 3)),
      { browser: true },
    ),
    spec(
      'img-exif-rotated-jpeg',
      'jpg',
      'Portrait scene stored landscape with EXIF Orientation 6 (rotate 90° clockwise to display).',
      ['exif-orientation'],
      async (rng, ctx) => jpegWithOrientation(await jpeg(ctx, diagram(rng, 800, 600)), 6),
      { browser: true, notes: 'Stored 800×600; displays as 600×800 after applying Orientation 6.' },
    ),
    spec(
      'img-large-jpeg',
      'jpg',
      'Large 6000×4000 (24 MP) JPEG for memory and downscaling tests.',
      ['large', 'perf'],
      async (rng, ctx) => largeJpeg(ctx, rng),
      { browser: true },
    ),
    spec(
      'img-webp',
      'webp',
      'Lossy WebP 1024×768 encoded by Chromium.',
      ['webp'],
      async (rng, ctx) =>
        encodeWithCanvas(await ctx.browser(), photoLike(rng, 1024, 768, 2), 'image/webp', 0.8),
      { browser: true },
    ),
    spec(
      'img-png-rgba',
      'png',
      'PNG with an alpha channel (transparent background must not turn black).',
      ['alpha', 'transparency'],
      (rng) => png(withAlpha(diagram(rng, 640, 480), rng)),
    ),
    spec('img-png-16bit', 'png', '16-bit per channel RGB PNG.', ['16-bit'], (rng) =>
      png(photoLike(rng, 512, 384, 2), { bitDepth: 16 }),
    ),
    spec(
      'img-png-palette',
      'png',
      'Palette (indexed) PNG with 216 colours and a tEXt chunk.',
      ['palette', 'indexed'],
      (rng) => {
        const q = quantise(diagram(rng, 600, 400));
        return png(q.indexed, { palette: q.palette, textChunk: 'Synthetic benchmark image' });
      },
    ),
    spec(
      'img-png-gray',
      'png',
      'Greyscale 8-bit PNG (scan-like document page).',
      ['greyscale'],
      (rng) => png(toGray(diagram(rng, 1240, 1754))),
    ),
    spec(
      'img-gif-animated',
      'gif',
      'Animated GIF with 4 frames (converters usually take the first frame).',
      ['animated', 'palette'],
      (rng) => {
        const frames = Array.from({ length: 4 }, () => quantise(diagram(rng, 320, 240)));
        return gif(
          frames.map((f) => f.indexed),
          frames[0]?.palette ?? new Uint8Array(768),
        );
      },
      {
        notes:
          'Four frames; the expected PDF has one page from frame 1 unless the converter documents otherwise.',
      },
    ),
    spec('img-bmp', 'bmp', '24-bit uncompressed BMP.', ['uncompressed'], (rng) =>
      bmp(diagram(rng, 640, 480)),
    ),
    spec('img-tiff', 'tif', 'Single-page uncompressed RGB TIFF.', ['tiff'], (rng) =>
      tiff([photoLike(rng, 800, 600, 2)]),
    ),
    spec(
      'img-tiff-multipage',
      'tif',
      'Three-page TIFF (each page should become a PDF page).',
      ['tiff', 'multipage'],
      (rng) => tiff([diagram(rng, 360, 480), diagram(rng, 360, 480), diagram(rng, 480, 360)]),
      { pages: 3 },
    ),
    spec('img-ico', 'ico', 'ICO containing one 64×64 PNG image.', ['icon'], (rng) =>
      ico(png(withAlpha(diagram(rng, 64, 64), rng)), 64, 64),
    ),
    spec(
      'img-svg',
      'svg',
      'SVG with shapes, a gradient and text (vector input).',
      ['vector', 'svg'],
      () =>
        utf8(
          `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#ddd"/><stop offset="1" stop-color="#555"/></linearGradient></defs><rect width="600" height="400" fill="url(#g)"/><circle cx="150" cy="200" r="90" fill="#222" opacity="0.6"/><rect x="300" y="110" width="220" height="180" rx="16" fill="#fff" stroke="#000" stroke-width="4"/><text x="410" y="210" font-family="sans-serif" font-size="28" text-anchor="middle">Test figure</text></svg>\n`,
        ),
    ),
  ];
}
