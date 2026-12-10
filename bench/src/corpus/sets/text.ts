/** Born-digital text PDFs: reports, layouts, page geometry, fonts, vector graphics. */
import { A4, LETTER, type DocBuilder, type FontHandle, type Page } from '../../gen/doc.ts';
import type { Ref } from '../../gen/pdf.ts';
import { flateStream, fmtNum, n } from '../../gen/pdf.ts';
import { heading, paragraph, paragraphs } from '../../gen/text.ts';
import type { Rng } from '../../gen/util.ts';
import type { Spec } from '../types.ts';
import { gen, pdf } from './common.ts';

const G = gen('text.ts');

/** A report: title, headings and paragraphs, with page numbers in the footer. */
export function report(
  b: DocBuilder,
  rng: Rng,
  f: FontHandle,
  fb: FontHandle,
  sections: number,
  size: [number, number] = A4,
) {
  const title = b.addPage(size[0], size[1]);
  b.text(title, fb, 22, 56, size[1] - 120, 'Synthetic Archive Report');
  title.truth.push('Synthetic Archive Report');
  b.text(
    title,
    f,
    12,
    56,
    size[1] - 150,
    'Prepared by the benchmark generator. All content is invented.',
  );
  title.truth.push('Prepared by the benchmark generator. All content is invented.', '');
  let page: Page = title;
  let y = size[1] - 200;
  for (let sec = 1; sec <= sections; sec++) {
    const h = `${String(sec)}. ${heading(rng)}`;
    if (y < 120) {
      page = b.addPage(size[0], size[1]);
      y = size[1] - 72;
    }
    b.text(page, fb, 15, 56, y, h);
    page.truth.push(h);
    y -= 26;
    const used = b.flow(f, 10.5, paragraphs(rng, rng.int(2, 4)), {
      startPage: page,
      top: y,
      pageSize: size,
    });
    page = used[used.length - 1] ?? page;
    y = lastY(page) - 18;
  }
  b.pages.forEach((p, i) => {
    b.text(p, f, 9, p.width / 2 - 10, 30, `Page ${String(i + 1)}`);
    p.tail.push(`Page ${String(i + 1)}`);
  });
  return b.pages.length;
}

/** The y of the last text op on a page (from the `Td` operands), for continuing a flow. */
export function lastY(p: Page): number {
  for (let i = p.ops.length - 1; i >= 0; i--) {
    const m = / (-?[\d.]+) Td /.exec(p.ops[i] ?? '');
    if (m) return Number(m[1]);
  }
  return p.height - 72;
}

function twoColumns(b: DocBuilder, rng: Rng, f: FontHandle, fb: FontHandle) {
  const [W, H] = A4;
  const p = b.addPage(W, H);
  b.text(p, fb, 18, 56, H - 70, 'Two-column layout');
  p.truth.push('Two-column layout', '');
  const gap = 24;
  const colW = (W - 112 - gap) / 2;
  const lines: string[] = [];
  for (const para of paragraphs(rng, 9)) {
    lines.push(...b.breakLines(f, 10, para, colW, false, false), '');
  }
  let col = 0;
  let y = H - 110;
  for (const line of lines) {
    if (y < 60) {
      col++;
      y = H - 110;
      if (col > 1) break;
    }
    if (line) b.text(p, f, 10, 56 + col * (colW + gap), y, line);
    p.truth.push(line);
    y -= line ? 14 : 7;
  }
}

function standard14(b: DocBuilder, rng: Rng) {
  const p = b.addPage(...A4);
  const fonts = [
    'Helvetica',
    'Helvetica-Bold',
    'Times-Roman',
    'Times-Italic',
    'Courier',
    'Courier-BoldOblique',
  ];
  let y = A4[1] - 72;
  for (const base of fonts) {
    const f = b.standard(base);
    const line = `${base}: ${paragraph(rng, 1)}`.slice(0, 80);
    b.text(p, f, 11, 56, y, line);
    p.truth.push(line);
    y -= 22;
  }
  const sym = b.standard('Symbol');
  b.text(p, sym, 12, 56, y, 'abgd');
  p.truth.push('αβγδ');
}

/** A Type 3 font whose glyphs are drawn with paths: renderer robustness. */
function type3(b: DocBuilder) {
  const p = b.addPage(...A4);
  const procs: Record<string, Ref> = {};
  const shapes: Record<string, string> = {
    square: '1000 0 0 0 800 800 d1 0 0 m 800 0 l 800 800 l 0 800 l h f',
    tri: '1000 0 0 0 800 800 d1 0 0 m 800 0 l 400 800 l h f',
    bar: '1000 0 0 0 800 800 d1 300 0 m 500 0 l 500 800 l 300 800 l h f',
  };
  for (const [k, v] of Object.entries(shapes)) {
    procs[k] = b.doc.add(flate(v));
  }
  const font = b.doc.add({
    Type: n('Font'),
    Subtype: n('Type3'),
    FontBBox: [0, 0, 800, 800],
    FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    CharProcs: procs,
    Encoding: { Type: n('Encoding'), Differences: [65, n('square'), n('tri'), n('bar')] },
    FirstChar: 65,
    LastChar: 67,
    Widths: [1000, 1000, 1000],
  });
  p.fonts['T3'] = font;
  p.op('BT /T3 36 Tf 72 700 Td (ABCABC) Tj ET');
  p.truth.push('ABCABC');
}

const flate = (ops: string) => flateStream({}, new TextEncoder().encode(ops));

function vectorGraphics(b: DocBuilder) {
  const p = b.addPage(...A4);
  p.extg['GS1'] = { Type: n('ExtGState'), ca: 0.5, CA: 0.5 };
  p.extg['GS2'] = { Type: n('ExtGState'), BM: n('Multiply'), ca: 0.8 };
  const sh = b.doc.add({
    ShadingType: 2,
    ColorSpace: n('DeviceRGB'),
    Coords: [100, 300, 500, 300],
    Function: { FunctionType: 2, Domain: [0, 1], C0: [0.1, 0.2, 0.8], C1: [0.9, 0.7, 0.1], N: 1 },
    Extend: [true, true],
  });
  p.shadings['Sh1'] = sh;
  p.op(
    '0.2 0.4 0.8 rg 72 600 200 150 re f',
    '/GS1 gs 0.9 0.1 0.1 rg 180 650 200 150 re f',
    '/GS2 gs 0.1 0.8 0.2 rg 120 560 120 120 re f',
    '1 0 0 RG 4 w [12 6] 0 d 72 520 m 300 520 l S',
    '0 0 0 RG 2 w [] 0 d 400 700 m 450 800 520 600 560 700 c S',
    '0 0 1 RG 3 w 1 J 1 j 380 520 m 430 560 l 480 520 l 530 560 l S',
    'q 72 250 450 200 re W n /Sh1 sh Q',
  );
}

export function textSpecs(): Spec[] {
  const base = { category: 'text' as const, generator: G };
  return [
    {
      ...base,
      id: 'text-report-en',
      file: 'text/report-en.pdf',
      purposes: ['open', 'render', 'extract-text', 'pdf-to-docx', 'lossless', 'compress'],
      tags: ['born-digital', 'embedded-font', 'headings', 'page-numbers', 'office-like'],
      description:
        'Multi-page English report with headings, paragraphs and page numbers (embedded Noto Sans subset).',
      lang: ['en'],
      expect: { opens: true, pdfVersion: '1.7' },
      build: () =>
        pdf('text-report-en', (b, rng, use) => void report(b, rng, use('sans'), use('serif'), 30)),
    },
    {
      ...base,
      id: 'text-report-en-1p',
      file: 'text/report-en-1p.pdf',
      purposes: ['open', 'render', 'extract-text', 'lossless'],
      tags: ['born-digital', 'embedded-font', 'single-page'],
      description: 'One-page English report.',
      lang: ['en'],
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('text-report-en-1p', (b, rng, use) => {
          const p = b.addPage(...A4);
          b.text(p, use('serif'), 20, 56, 770, 'One-page summary');
          p.truth.push('One-page summary', '');
          b.flow(use('sans'), 11, paragraphs(rng, 4), { startPage: p, top: 730 });
        }),
    },
    {
      ...base,
      id: 'text-letter-size',
      file: 'text/letter-size.pdf',
      purposes: ['open', 'render', 'extract-text', 'lossless'],
      tags: ['born-digital', 'us-letter'],
      description: 'US Letter report, 3 sections.',
      lang: ['en'],
      expect: { opens: true },
      build: () =>
        pdf(
          'text-letter-size',
          (b, rng, use) => void report(b, rng, use('sans'), use('sans'), 3, LETTER),
        ),
    },
    {
      ...base,
      id: 'text-two-column',
      file: 'text/two-column.pdf',
      purposes: ['render', 'extract-text', 'pdf-to-docx'],
      tags: ['born-digital', 'multi-column', 'reading-order', 'office-like'],
      description: 'Two text columns on one page; truth is column 1 then column 2 (reading order).',
      lang: ['en'],
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('text-two-column', (b, rng, use) => {
          twoColumns(b, rng, use('sans'), use('serif'));
        }),
    },
    {
      ...base,
      id: 'text-standard14-fonts',
      file: 'text/standard14-fonts.pdf',
      purposes: ['open', 'render', 'extract-text'],
      tags: ['born-digital', 'non-embedded-font', 'standard-14', 'winansi'],
      description:
        'Standard 14 fonts (Helvetica, Times, Courier, Symbol), not embedded, WinAnsi encoding.',
      lang: ['en'],
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('text-standard14-fonts', (b, rng) => {
          standard14(b, rng);
        }),
    },
    {
      ...base,
      id: 'text-mixed-page-sizes',
      file: 'text/mixed-page-sizes.pdf',
      purposes: ['open', 'render', 'lossless'],
      tags: ['born-digital', 'mixed-page-sizes', 'landscape'],
      description:
        'Pages of different sizes: A4, Letter, A3, A5 landscape, Legal, a narrow receipt.',
      lang: ['en'],
      expect: { opens: true, pages: 6 },
      build: () =>
        pdf('text-mixed-page-sizes', (b, _rng, use) => {
          const sizes: [string, number, number][] = [
            ['A4 portrait', 595.28, 841.89],
            ['Letter portrait', 612, 792],
            ['A3 portrait', 841.89, 1190.55],
            ['A5 landscape', 595.28, 419.53],
            ['Legal portrait', 612, 1008],
            ['Receipt 80 mm', 226.77, 600],
          ];
          for (const [label, w, h] of sizes) {
            const p = b.addPage(w, h);
            b.text(p, use('sans'), 12, 20, h - 40, label);
            p.truth.push(label);
            p.op(`0.5 w 10 10 ${fmtNum(w - 20)} ${fmtNum(h - 20)} re S`);
          }
        }),
    },
    {
      ...base,
      id: 'text-rotated-pages',
      file: 'text/rotated-pages.pdf',
      purposes: ['open', 'render', 'lossless', 'extract-text'],
      tags: ['born-digital', 'rotate-attribute', 'rotated-text'],
      description:
        'Pages with /Rotate 0, 90, 180, 270, an inherited /Rotate, and one page with text drawn at 30 degrees.',
      lang: ['en'],
      expect: { opens: true, pages: 6 },
      build: () =>
        pdf('text-rotated-pages', (b, _rng, use) => {
          for (const r of [0, 90, 180, 270]) {
            const p = b.addPage(...A4, r ? { Rotate: r } : {});
            const t = `This page has /Rotate ${String(r)}`;
            b.text(p, use('sans'), 18, 72, 760, t);
            p.truth.push(t);
          }
          const p5 = b.addPage(...A4, { Rotate: -90 });
          b.text(p5, use('sans'), 18, 72, 760, 'Negative /Rotate -90');
          p5.truth.push('Negative /Rotate -90');
          const p6 = b.addPage(...A4);
          b.useFont(p6, use('sans'));
          const sh = use('sans').embedded?.shape('Text drawn at thirty degrees') ?? { hex: '' };
          p6.op(`BT /${use('sans').name} 16 Tf 0.866 0.5 -0.5 0.866 150 400 Tm <${sh.hex}> Tj ET`);
          p6.truth.push('Text drawn at thirty degrees');
        }),
    },
    {
      ...base,
      id: 'text-page-boxes',
      file: 'text/page-boxes.pdf',
      purposes: ['open', 'render', 'lossless'],
      tags: ['born-digital', 'cropbox', 'trimbox', 'bleedbox', 'mediabox-offset'],
      description:
        'CropBox, BleedBox and TrimBox smaller than the MediaBox, and a MediaBox not at the origin.',
      expect: { opens: true, pages: 2 },
      build: () =>
        pdf('text-page-boxes', (b, _rng, use) => {
          const p = b.addPage(...A4, {
            CropBox: [36, 36, 559, 806],
            BleedBox: [30, 30, 565, 812],
            TrimBox: [40, 40, 555, 802],
          });
          b.text(p, use('sans'), 14, 60, 760, 'Inside the crop box');
          b.text(p, use('sans'), 14, 5, 5, 'Outside crop');
          p.truth.push('Inside the crop box', 'Outside crop');
          const q = b.addPage(...A4, { MediaBox: [100, 100, 695, 941] });
          b.text(q, use('sans'), 14, 160, 880, 'MediaBox starts at 100,100');
          q.truth.push('MediaBox starts at 100,100');
        }),
    },
    {
      ...base,
      id: 'text-huge-page',
      file: 'text/huge-page.pdf',
      purposes: ['open', 'render', 'perf'],
      tags: ['born-digital', 'huge-page', 'max-page-size'],
      description:
        'A 14400 x 14400 pt page (200 in, the PDF 1.7 limit without UserUnit) and one with UserUnit 10.',
      expect: { opens: true, pages: 2 },
      build: () =>
        pdf('text-huge-page', (b, _rng, use) => {
          const p = b.addPage(14400, 14400);
          b.text(p, use('sans'), 400, 400, 13000, 'Huge page');
          p.truth.push('Huge page');
          p.op('20 w 200 200 14000 14000 re S');
          const q = b.addPage(1440, 1440, { UserUnit: 10 });
          b.text(q, use('sans'), 60, 100, 1300, 'UserUnit 10');
          q.truth.push('UserUnit 10');
        }),
    },
    {
      ...base,
      id: 'text-tiny-page',
      file: 'text/tiny-page.pdf',
      purposes: ['open', 'render'],
      tags: ['born-digital', 'tiny-page', 'min-page-size'],
      description: 'A 3 x 3 pt page (the minimum) and a business-card page.',
      expect: { opens: true, pages: 2 },
      build: () =>
        pdf('text-tiny-page', (b, _rng, use) => {
          const p = b.addPage(3, 3);
          p.op('0 0 3 3 re f');
          const q = b.addPage(252, 144);
          b.text(q, use('sans'), 12, 12, 110, 'Card-sized page');
          q.truth.push('Card-sized page');
        }),
    },
    {
      ...base,
      id: 'text-headers-footers',
      file: 'text/headers-footers.pdf',
      purposes: ['extract-text', 'pdf-to-docx'],
      tags: ['born-digital', 'running-header', 'running-footer', 'office-like'],
      description:
        'Six pages with a running header and footer that PDF to Word should detect as header/footer.',
      lang: ['en'],
      expect: { opens: true },
      build: () =>
        pdf('text-headers-footers', (b, rng, use) => {
          b.flow(use('sans'), 11, paragraphs(rng, 22), {
            margin: 72,
            header: (p, i) => {
              b.text(
                p,
                use('sans'),
                8,
                72,
                p.height - 40,
                'Example Paper Co. (fictional) - internal test file',
              );
              p.truth.push('Example Paper Co. (fictional) - internal test file');
              b.text(p, use('sans'), 8, 72, 36, `Footer - page ${String(i)}`);
              p.tail.push(`Footer - page ${String(i)}`);
            },
          });
        }),
    },
    {
      ...base,
      id: 'text-lists-headings',
      file: 'text/lists-headings.pdf',
      purposes: ['extract-text', 'pdf-to-docx', 'accessibility'],
      tags: [
        'born-digital',
        'headings',
        'bulleted-list',
        'numbered-list',
        'nested-list',
        'office-like',
      ],
      description:
        'Heading levels 1-3, bulleted, numbered and nested lists (untagged: structure only from layout).',
      lang: ['en'],
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('text-lists-headings', (b, rng, use) => {
          const p = b.addPage(...A4);
          const f = use('sans');
          const fb = use('serif');
          let y = 780;
          const put = (font: FontHandle, size: number, x: number, t: string, gap: number) => {
            b.text(p, font, size, x, y, t);
            p.truth.push(t);
            y -= gap;
          };
          put(fb, 22, 56, 'Heading level 1', 30);
          put(fb, 16, 56, 'Heading level 2', 24);
          for (let i = 0; i < 4; i++) put(f, 11, 72, `• ${paragraph(rng, 1)}`.slice(0, 90), 16);
          put(fb, 13, 56, 'Heading level 3', 20);
          for (let i = 1; i <= 4; i++)
            put(f, 11, 72, `${String(i)}. ${paragraph(rng, 1)}`.slice(0, 90), 16);
          put(f, 11, 90, 'a) nested item one', 16);
          put(f, 11, 90, 'b) nested item two', 16);
          put(f, 11, 72, '5. last numbered item', 16);
        }),
    },
    {
      ...base,
      id: 'text-type3-font',
      file: 'text/type3-font.pdf',
      purposes: ['open', 'render'],
      tags: ['born-digital', 'type3-font'],
      description: 'Text set in a Type 3 font whose glyphs are filled paths.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('text-type3-font', (b) => {
          type3(b);
        }),
    },
    {
      ...base,
      id: 'text-vector-graphics',
      file: 'text/vector-graphics.pdf',
      purposes: ['open', 'render', 'lossless'],
      tags: ['vector', 'transparency', 'blend-mode', 'dash', 'bezier', 'axial-shading', 'clipping'],
      description:
        'Filled and stroked paths, dashes, Bézier curves, constant alpha, Multiply blend, an axial shading in a clip.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('text-vector-graphics', (b) => {
          vectorGraphics(b);
        }),
    },
    {
      ...base,
      id: 'text-blank-pages',
      file: 'text/blank-pages.pdf',
      purposes: ['open', 'render', 'lossless'],
      tags: ['blank-page', 'no-contents'],
      description:
        'Three pages: text, an empty content stream, and a page with no /Contents at all.',
      expect: { opens: true, pages: 3 },
      build: () =>
        pdf('text-blank-pages', (b, _rng, use) => {
          const p = b.addPage(...A4);
          b.text(p, use('sans'), 14, 72, 760, 'Only the first page has text');
          p.truth.push('Only the first page has text');
          b.addPage(...A4);
          b.addPage(...A4);
        }),
    },
    {
      ...base,
      id: 'text-pdf-2-0',
      file: 'text/pdf-2-0.pdf',
      purposes: ['open', 'render', 'extract-text'],
      tags: ['pdf-2.0', 'xref-stream'],
      description: 'A PDF 2.0 file (header %PDF-2.0) with a cross-reference stream.',
      lang: ['en'],
      expect: { opens: true, pdfVersion: '2.0' },
      build: () =>
        pdf('text-pdf-2-0', (b, rng, use) => void b.flow(use('sans'), 11, paragraphs(rng, 5)), {
          version: '2.0',
          xref: 'stream',
        }),
    },
    {
      ...base,
      id: 'text-pdf-1-3-no-binary',
      file: 'text/pdf-1-3-ascii.pdf',
      purposes: ['open', 'render', 'extract-text'],
      tags: ['pdf-1.3', 'old-version', 'no-binary-comment', 'uncompressed'],
      description: 'An old-style PDF 1.3 with uncompressed content and no binary comment line.',
      lang: ['en'],
      expect: { opens: true, pdfVersion: '1.3' },
      build: () =>
        pdf(
          'text-pdf-1-3-no-binary',
          (b, rng) => {
            const f = b.standard('Helvetica');
            const pages = b.flow(f, 11, paragraphs(rng, 6));
            pages.forEach((p) => (p.compress = false));
          },
          { version: '1.3', noBinaryComment: true },
        ),
    },
  ];
}
