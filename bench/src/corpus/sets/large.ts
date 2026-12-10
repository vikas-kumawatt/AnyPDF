/**
 * Large files for the performance targets (PRD §6.1): 1,000-page (committed), 2,500 and 10,000
 * pages, and a ~100 MB image-heavy file. The big ones are built on demand with
 * `pnpm bench:corpus --large` and are not committed. They use no compression at all, so their
 * bytes do not depend on the zlib version and the manifest sha256 stays valid on any machine.
 */
import { A4, drawImage, rawImage } from '../../gen/doc.ts';
import { photoLike } from '../../gen/image.ts';
import { sentence } from '../../gen/text.ts';
import type { Spec } from '../types.ts';
import { gen, pdf } from './common.ts';

const G = gen('large.ts');

function textPages(id: string, count: number, compress: boolean, tree: 'flat' | 'deep') {
  return pdf(
    id,
    (b, rng) => {
      const f = b.standard('Helvetica');
      for (let i = 1; i <= count; i++) {
        const p = b.addPage(...A4);
        p.compress = compress;
        const head = `Page ${String(i)} of ${String(count)}`;
        b.text(p, f, 16, 72, 780, head);
        p.truth.push(head);
        for (let l = 0; l < 8; l++) {
          const t = sentence(rng);
          b.text(p, f, 10, 72, 740 - l * 16, t);
          p.truth.push(t);
        }
      }
    },
    { pageTree: tree, title: `${String(count)} pages` },
  );
}

export function largeSpecs(): Spec[] {
  // Standard 14 fonts only: `pnpm bench:corpus --large --only large` needs no font download.
  const base = { category: 'large' as const, generator: G, lang: ['en'], fonts: false as const };
  return [
    {
      ...base,
      id: 'large-1000-pages',
      file: 'large/1000-pages.pdf',
      purposes: ['open', 'render', 'perf', 'extract-text', 'lossless'],
      tags: ['1000-pages', 'balanced-page-tree', 'perf-first-page', 'perf-thumbnails'],
      description:
        '1,000 text pages in a balanced page tree (fan-out 10). Committed: the PRD §6.1 "first page of a 1,000-page PDF" file.',
      expect: { opens: true, pages: 1000 },
      build: () => textPages('large-1000-pages', 1000, true, 'deep'),
    },
    {
      ...base,
      id: 'large-2500-pages',
      file: 'large/2500-pages.pdf',
      storage: 'generated',
      purposes: ['open', 'render', 'perf'],
      tags: ['2500-pages', 'flat-page-tree', 'uncompressed', 'on-demand'],
      description:
        '2,500 uncompressed text pages in one flat Kids array. Built on demand (`pnpm bench:corpus --large`).',
      expect: { opens: true, pages: 2500 },
      build: () => textPages('large-2500-pages', 2500, false, 'flat'),
    },
    {
      ...base,
      id: 'large-10000-pages',
      file: 'large/10000-pages.pdf',
      storage: 'generated',
      purposes: ['open', 'perf'],
      tags: [
        '10000-pages',
        'max-supported-pages',
        'balanced-page-tree',
        'uncompressed',
        'on-demand',
      ],
      description: '10,000 uncompressed text pages (the PRD §6.1 maximum). Built on demand.',
      expect: { opens: true, pages: 10000 },
      build: () => textPages('large-10000-pages', 10000, false, 'deep'),
    },
    {
      ...base,
      id: 'large-image-heavy-100mb',
      file: 'large/image-heavy-100mb.pdf',
      storage: 'generated',
      purposes: ['compress', 'perf', 'open'],
      tags: ['image-heavy', 'uncompressed-images', '100mb', 'perf-compress', 'on-demand'],
      description:
        '20 pages, each a 1,600 x 1,100 uncompressed RGB photo-like image (about 106 MB): the PRD §6.1 "compress a 100 MB image-heavy PDF" file. Built on demand.',
      expect: { opens: true, pages: 20 },
      build: () =>
        pdf(
          'large-image-heavy-100mb',
          (b, rng) => {
            const f = b.standard('Helvetica');
            for (let i = 1; i <= 20; i++) {
              const p = b.addPage(...A4);
              p.compress = false;
              const r = photoLike(rng, 1600, 1100, 4);
              drawImage(
                p,
                b.image(p, rawImage(b.doc, r.w, r.h, r.data, 'DeviceRGB', {}, false)),
                40,
                300,
                515,
                354,
              );
              b.text(p, f, 12, 40, 270, `Photo page ${String(i)}`);
              p.truth.push(`Photo page ${String(i)}`);
            }
            return { images: 20 };
          },
          { title: 'image-heavy 100 MB' },
        ),
    },
  ];
}
