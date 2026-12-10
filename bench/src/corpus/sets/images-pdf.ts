/**
 * Image-heavy PDFs for Compress (OPT-01), Extract images (CFP-14) and Greyscale (CFP-13):
 * JPEG and Flate photos, bitonal scans, duplicates, alpha masks, palettes, CMYK, 16-bit,
 * oversampled images and unused objects.
 */
import { encodeWithCanvas } from '../browser.ts';
import { A4, drawImage, jpegImage, rawImage, bitImage, info } from '../../gen/doc.ts';
import { diagram, photoLike, quantise, toBits, toGray, withAlpha } from '../../gen/image.ts';
import { PdfDoc, Stream, flateStream, n } from '../../gen/pdf.ts';
import { Rng, utf8 } from '../../gen/util.ts';
import type { Spec } from '../types.ts';
import { gen, pdf } from './common.ts';

const G = gen('images-pdf.ts');

const base = {
  category: 'images-in-pdf' as const,
  generator: G,
  purposes: ['compress', 'render', 'open'] as Spec['purposes'],
};

/** A label on every page so text survives compression (checked by "text stays extractable"). */
const LABEL = 'Image page';

export function imagesPdfSpecs(): Spec[] {
  return [
    {
      ...base,
      id: 'images-jpeg-photos-q95',
      file: 'images-in-pdf/jpeg-photos-q95.pdf',
      browser: true,
      purposes: ['compress', 'render', 'open', 'extract-text'],
      tags: ['jpeg', 'dctdecode', 'high-quality', 'recompress-candidate', 'photo-like'],
      description:
        'Four pages, each a 1200x900 photo-like JPEG at quality 0.95 (Chromium encoder) plus a text label.',
      expect: { opens: true, pages: 4 },
      build: async (ctx) => {
        const br = await ctx.browser();
        const rng = new Rng('images-jpeg-photos-q95');
        const jpegs: Uint8Array[] = [];
        for (let i = 0; i < 4; i++)
          jpegs.push(await encodeWithCanvas(br, photoLike(rng, 1200, 900, 3), 'image/jpeg', 0.95));
        return pdf('images-jpeg-photos-q95', (b, _r, use) => {
          jpegs.forEach((j, i) => {
            const p = b.addPage(...A4);
            const im = jpegImage(b.doc, j);
            drawImage(p, b.image(p, im.ref), 56, 300, 480, 360);
            b.text(p, use('sans'), 12, 56, 270, `${LABEL} ${String(i + 1)}`);
            p.truth.push(`${LABEL} ${String(i + 1)}`);
          });
          return { images: 4 };
        });
      },
    },
    {
      ...base,
      id: 'images-flate-photo-rgb',
      file: 'images-in-pdf/flate-photo-rgb.pdf',
      tags: ['flate', 'lossless-photo', 'jpeg-candidate', 'photo-like'],
      description:
        'A 1000x700 photo-like image stored losslessly with Flate (an ideal JPEG recompression candidate).',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('images-flate-photo-rgb', (b, rng) => {
          const p = b.addPage(...A4);
          const r = photoLike(rng, 1000, 700, 1);
          drawImage(
            p,
            b.image(p, rawImage(b.doc, r.w, r.h, r.data, 'DeviceRGB')),
            56,
            400,
            480,
            320,
          );
          return { images: 1 };
        }),
    },
    {
      ...base,
      id: 'images-bitonal-scan-flate',
      file: 'images-in-pdf/bitonal-flate.pdf',
      tags: ['bitonal', '1-bit', 'flate', 'jbig2-candidate', 'ccitt-candidate'],
      description:
        'Two pages of 1-bit 2480x3508 (300 DPI A4) diagrams stored with Flate: the JBIG2 / CCITT G4 candidate.',
      expect: { opens: true, pages: 2 },
      build: () =>
        pdf('images-bitonal-scan-flate', (b, rng) => {
          for (let i = 0; i < 2; i++) {
            const p = b.addPage(...A4);
            const g = toGray(diagram(rng, 2480, 3508));
            drawImage(p, b.image(p, bitImage(b.doc, g.w, g.h, toBits(g, 200))), 0, 0, A4[0], A4[1]);
          }
          return { images: 2 };
        }),
    },
    {
      ...base,
      id: 'images-duplicates',
      file: 'images-in-pdf/duplicates.pdf',
      tags: ['duplicate-images', 'deduplication', 'shared-xobject'],
      description:
        'One image XObject drawn on 6 pages, plus the same image bytes stored 6 more times as separate objects (dedup target).',
      expect: { opens: true, pages: 6 },
      build: () =>
        pdf('images-duplicates', (b, rng) => {
          const r = photoLike(rng, 400, 300, 1);
          const shared = rawImage(b.doc, r.w, r.h, r.data, 'DeviceRGB');
          for (let i = 0; i < 6; i++) {
            const p = b.addPage(...A4);
            drawImage(p, b.image(p, shared), 56, 500, 300, 200);
            drawImage(
              p,
              b.image(p, rawImage(b.doc, r.w, r.h, r.data, 'DeviceRGB')),
              56,
              200,
              300,
              200,
            );
          }
          return { images: 7, notes: '12 image placements, 7 image objects, 1 distinct image.' };
        }),
    },
    {
      ...base,
      id: 'images-soft-mask-alpha',
      file: 'images-in-pdf/soft-mask-alpha.pdf',
      tags: ['smask', 'alpha', 'transparency'],
      description: 'An RGB image with a soft mask (alpha) over a patterned background.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('images-soft-mask-alpha', (b, rng) => {
          const p = b.addPage(...A4);
          for (let i = 0; i < 20; i++)
            p.op(`${String(i % 2 ? 0.2 : 0.8)} g ${String(56 + i * 24)} 400 24 300 re f`);
          const rgba = withAlpha(photoLike(rng, 800, 600, 1), rng);
          const rgb = new Uint8Array(800 * 600 * 3);
          const a = new Uint8Array(800 * 600);
          for (let i = 0; i < 800 * 600; i++) {
            rgb.set(rgba.data.subarray(i * 4, i * 4 + 3), i * 3);
            a[i] = rgba.data[i * 4 + 3] ?? 0;
          }
          const mask = rawImage(b.doc, 800, 600, a, 'DeviceGray');
          drawImage(
            p,
            b.image(p, rawImage(b.doc, 800, 600, rgb, 'DeviceRGB', { SMask: mask })),
            56,
            380,
            480,
            360,
          );
          return { images: 1 };
        }),
    },
    {
      ...base,
      id: 'images-indexed-palette',
      file: 'images-in-pdf/indexed-palette.pdf',
      tags: ['indexed-colour', 'palette', 'diagram'],
      description: 'A diagram stored as an Indexed (216-colour) image.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('images-indexed-palette', (b, rng) => {
          const p = b.addPage(...A4);
          const { indexed, palette } = quantise(diagram(rng, 1200, 900));
          const ref = b.doc.add(
            flateStream(
              {
                Type: n('XObject'),
                Subtype: n('Image'),
                Width: 1200,
                Height: 900,
                BitsPerComponent: 8,
                ColorSpace: [n('Indexed'), n('DeviceRGB'), 215, b.doc.add(new Stream({}, palette))],
              },
              indexed.data,
            ),
          );
          drawImage(p, b.image(p, ref), 56, 400, 480, 360);
          return { images: 1 };
        }),
    },
    {
      ...base,
      id: 'images-cmyk',
      file: 'images-in-pdf/cmyk.pdf',
      purposes: ['compress', 'render', 'open'],
      tags: ['cmyk', 'devicecmyk', 'print-production', 'greyscale-input'],
      description: 'A DeviceCMYK image and CMYK vector fills (input for greyscale conversion).',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('images-cmyk', (b, rng) => {
          const p = b.addPage(...A4);
          const r = photoLike(rng, 800, 600, 1);
          const cmyk = new Uint8Array(800 * 600 * 4);
          for (let i = 0; i < 800 * 600; i++) {
            const R = (r.data[i * 3] as number) / 255;
            const Gc = (r.data[i * 3 + 1] as number) / 255;
            const B = (r.data[i * 3 + 2] as number) / 255;
            const k = 1 - Math.max(R, Gc, B);
            const d = 1 - k || 1;
            cmyk.set(
              [
                ((1 - R - k) / d) * 255,
                ((1 - Gc - k) / d) * 255,
                ((1 - B - k) / d) * 255,
                k * 255,
              ].map(Math.round),
              i * 4,
            );
          }
          drawImage(
            p,
            b.image(p, rawImage(b.doc, 800, 600, cmyk, 'DeviceCMYK')),
            56,
            400,
            480,
            360,
          );
          p.op(
            '0 0.8 0.9 0 k 56 200 150 100 re f',
            '0.9 0.1 0 0.1 k 230 200 150 100 re f',
            '0 0 0 1 k 404 200 130 100 re f',
          );
          return { images: 1 };
        }),
    },
    {
      ...base,
      id: 'images-16-bit',
      file: 'images-in-pdf/16-bit.pdf',
      tags: ['16-bit', 'high-bit-depth'],
      description: 'A 16 bits-per-component RGB image (PDF 1.5+).',
      expect: { opens: true, pages: 1, pdfVersion: '1.7' },
      build: () =>
        pdf('images-16-bit', (b, rng) => {
          const p = b.addPage(...A4);
          const r = photoLike(rng, 500, 350, 1);
          const d16 = new Uint8Array(r.data.length * 2);
          for (let i = 0; i < r.data.length; i++) {
            d16[i * 2] = r.data[i] as number;
            d16[i * 2 + 1] = (i * 37) & 255;
          }
          drawImage(
            p,
            b.image(p, rawImage(b.doc, 600, 400, d16, 'DeviceRGB', { BitsPerComponent: 16 })),
            56,
            400,
            480,
            320,
          );
          return { images: 1 };
        }),
    },
    {
      ...base,
      id: 'images-oversampled',
      file: 'images-in-pdf/oversampled.pdf',
      tags: ['oversampled', 'high-effective-dpi', 'downsample-candidate'],
      description:
        'A 2400x1600 image drawn into a 2 x 1.33 inch box (1200 effective DPI): the downsampling target.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('images-oversampled', (b, rng) => {
          const p = b.addPage(...A4);
          const r = photoLike(rng, 2400, 1600, 0);
          drawImage(
            p,
            b.image(p, rawImage(b.doc, r.w, r.h, r.data, 'DeviceRGB')),
            72,
            600,
            144,
            96,
          );
          return { images: 1 };
        }),
    },
    {
      ...base,
      id: 'images-many-small',
      file: 'images-in-pdf/many-small.pdf',
      tags: ['many-images', 'small-images', 'icons', 'min-size-filter'],
      description:
        '300 small 32x32 icon images on 3 pages (extract-images minimum-size filter, object count).',
      expect: { opens: true, pages: 3 },
      build: () =>
        pdf('images-many-small', (b, rng) => {
          for (let pg = 0; pg < 3; pg++) {
            const p = b.addPage(...A4);
            for (let i = 0; i < 100; i++) {
              const r = diagram(rng, 32, 32);
              drawImage(
                p,
                b.image(p, rawImage(b.doc, 32, 32, r.data, 'DeviceRGB')),
                40 + (i % 10) * 52,
                760 - Math.floor(i / 10) * 70,
                32,
                32,
              );
            }
          }
          return { images: 300 };
        }),
    },
    {
      ...base,
      id: 'images-unused-objects',
      file: 'images-in-pdf/unused-objects.pdf',
      tags: ['unused-objects', 'orphans', 'garbage-collect'],
      description:
        'A one-page file carrying three large images that nothing references (removal of unused objects).',
      expect: { opens: true, pages: 1 },
      build: () => {
        const doc = new PdfDoc();
        const rng = new Rng('images-unused-objects');
        const pages = doc.alloc();
        const font = doc.add({
          Type: n('Font'),
          Subtype: n('Type1'),
          BaseFont: n('Helvetica'),
          Encoding: n('WinAnsiEncoding'),
        });
        for (let i = 0; i < 3; i++) {
          const r = photoLike(rng, 500, 350, 1);
          rawImage(doc, r.w, r.h, r.data, 'DeviceRGB');
        }
        const c = doc.add(
          flateStream({}, utf8('BT /F1 18 Tf 72 760 Td (Only text is visible here) Tj ET')),
        );
        const page = doc.add({
          Type: n('Page'),
          Parent: pages,
          MediaBox: [0, 0, ...A4],
          Resources: { Font: { F1: font } },
          Contents: c,
        });
        doc.set(pages, { Type: n('Pages'), Kids: [page], Count: 1 });
        const root = doc.add({ Type: n('Catalog'), Pages: pages });
        return {
          bytes: doc.save({
            root,
            info: doc.add(info('unused objects')),
            id: utf8('unused-objects-1'),
          }).bytes,
          truth: { pages: ['Only text is visible here'], images: 0 },
          pages: 1,
        };
      },
    },
  ];
}
