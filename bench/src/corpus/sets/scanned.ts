/**
 * Scanned (image-only) PDFs for OCR (OPT-09): clean and degraded English pages, one clean page
 * per language, multi-page, two-column, table, camera-photo-like, an already-OCR'd file and a
 * mixed born-digital/scanned file. Truth: page text, and word boxes in image pixels.
 */
import { renderScan, type Degrade, type ScanPage, type ScanText } from '../scan.ts';
import {
  A4,
  bitImage,
  drawImage,
  jpegImage,
  rawImage,
  type DocBuilder,
  type FontHandle,
} from '../../gen/doc.ts';
import { fmtNum } from '../../gen/pdf.ts';
import {
  LANG_INFO,
  V11_LOCALES,
  V1_LOCALES,
  langParagraphs,
  paragraphs,
  tableData,
} from '../../gen/text.ts';
import { Rng } from '../../gen/util.ts';
import type { BuildContext, Spec, Truth } from '../types.ts';
import { gen, pdf } from './common.ts';

const G = gen('scanned.ts');

/** Places a scan as a full-page image; optionally adds an invisible OCR-style text layer. */
export function placeScan(b: DocBuilder, s: ScanPage, dpi: number, ocrFont?: FontHandle) {
  const W = (s.w * 72) / dpi;
  const H = (s.h * 72) / dpi;
  const p = b.addPage(W, H);
  const ref =
    s.kind === 'bits'
      ? bitImage(b.doc, s.w, s.h, s.data)
      : s.kind === 'gray'
        ? rawImage(b.doc, s.w, s.h, s.data, 'DeviceGray')
        : jpegImage(b.doc, s.data).ref;
  drawImage(p, b.image(p, ref), 0, 0, W, H);
  if (ocrFont) {
    for (const w of s.words) {
      const [x0, y0, x1, y1] = w.box;
      const size = (((y1 - y0) * 72) / dpi) * 0.8;
      const width = ((x1 - x0) * 72) / dpi;
      const nat = b.measure(ocrFont, size, w.text);
      const tz = nat > 0 ? Math.min(400, Math.max(20, (width / nat) * 100)) : 100;
      b.useFont(p, ocrFont);
      const hexText = ocrFont.embedded?.shape(w.text).hex ?? '';
      const x = (x0 * 72) / dpi;
      const y = H - (y1 * 72) / dpi + size * 0.2;
      p.op(
        `BT 3 Tr ${fmtNum(tz)} Tz /${ocrFont.name} ${fmtNum(size)} Tf ${fmtNum(x)} ${fmtNum(y)} Td <${hexText}> Tj ET`,
      );
    }
  }
  p.truth.push(s.text);
  return p;
}

interface ScanCase {
  id: string;
  description: string;
  tags: string[];
  lang: string;
  degrade: Omit<Degrade, 'seed'>;
  pages?: number;
  columns?: 1 | 2;
  table?: boolean;
  ocrLayer?: boolean;
  purposes?: Spec['purposes'];
}

function textFor(lang: string, rng: Rng, c: ScanCase): ScanText {
  const li = LANG_INFO[lang];
  if (!li) throw new Error(lang);
  const paras =
    lang === 'en'
      ? paragraphs(rng, c.table ? 2 : c.columns === 2 ? 9 : 5)
      : langParagraphs(lang, rng, 4, 3);
  return {
    font: li.font,
    lang,
    rtl: li.rtl,
    cjk: li.cjk,
    title: lang === 'en' ? 'Synthetic scanned page' : undefined,
    paragraphs: paras,
    ...(c.table ? { table: tableData(rng, 8, 5) } : {}),
    columns: c.columns ?? 1,
  } as ScanText;
}

function scanSpec(c: ScanCase): Spec {
  const li = LANG_INFO[c.lang];
  return {
    id: `scanned-${c.id}`,
    file: `scanned/${c.id}.pdf`,
    category: 'scanned',
    generator: G,
    browser: true,
    purposes: c.purposes ?? ['ocr', 'ocr-alignment', 'render', 'compress'],
    tags: ['scanned', 'image-only', `${String(c.degrade.dpi)}-dpi`, c.degrade.out, ...c.tags],
    description: `${c.description} Rendered by Chromium from invented text, then degraded; word boxes in the truth file.`,
    lang: [c.lang],
    script: [li?.script ?? ''],
    expect: { opens: true, pages: c.pages ?? 1 },
    build: async (ctx: BuildContext) => {
      const br = await ctx.browser();
      const rng = new Rng(`scanned-${c.id}`);
      const scans: ScanPage[] = [];
      const tables: NonNullable<Truth['tables']> = [];
      for (let i = 0; i < (c.pages ?? 1); i++) {
        const st = textFor(c.lang, rng, c);
        if (st.table) tables.push({ page: i, ruled: true, cells: st.table });
        scans.push(await renderScan(br, st, { ...c.degrade, seed: rng.int(1, 1e9) }));
      }
      const built = pdf(`scanned-${c.id}`, (b, _r, use) => {
        const ocrFont = c.ocrLayer ? use(li?.font ?? 'sans') : undefined;
        scans.forEach((s) => placeScan(b, s, c.degrade.dpi, ocrFont));
        const extra: Truth = {
          words: scans.map((s) => s.words),
          notes: `Word boxes are [x0, y0, x1, y1] in pixels of the ${String(c.degrade.dpi)} DPI page image, origin top-left.`,
        };
        if (tables.length) extra.tables = tables;
        return extra;
      });
      return built;
    },
  };
}

const EN: ScanCase[] = [
  {
    id: 'en-clean-300-bw',
    lang: 'en',
    description: 'Clean 300 DPI black-and-white page.',
    tags: ['clean', 'bitonal'],
    degrade: { dpi: 300, out: 'bits' },
  },
  {
    id: 'en-clean-300-gray',
    lang: 'en',
    description: 'Clean 300 DPI greyscale page (Flate).',
    tags: ['clean', 'greyscale'],
    degrade: { dpi: 300, out: 'gray' },
  },
  {
    id: 'en-colour-jpeg',
    lang: 'en',
    description: 'Colour scan on off-white paper, JPEG quality 0.8.',
    tags: ['colour', 'jpeg', 'tinted-paper'],
    degrade: { dpi: 300, out: 'jpeg-colour', quality: 0.8, noise: 6 },
  },
  {
    id: 'en-skew-2deg',
    lang: 'en',
    description: 'Skewed by 2 degrees, black and white.',
    tags: ['degraded', 'skew'],
    degrade: { dpi: 300, out: 'bits', angle: 2 },
  },
  {
    id: 'en-skew-minus-5deg',
    lang: 'en',
    description: 'Skewed by -5 degrees, greyscale JPEG.',
    tags: ['degraded', 'skew', 'jpeg'],
    degrade: { dpi: 300, out: 'jpeg-gray', angle: -5, quality: 0.75 },
  },
  {
    id: 'en-noisy',
    lang: 'en',
    description: 'Heavy noise and 1% speckle, greyscale JPEG.',
    tags: ['degraded', 'noise', 'speckle', 'jpeg'],
    degrade: { dpi: 300, out: 'jpeg-gray', noise: 45, speckle: 0.01, quality: 0.55 },
  },
  {
    id: 'en-low-150dpi',
    lang: 'en',
    description: 'Low resolution: 150 DPI black and white.',
    tags: ['degraded', 'low-resolution'],
    degrade: { dpi: 150, out: 'bits' },
  },
  {
    id: 'en-heavy-jpeg-q30',
    lang: 'en',
    description: 'Strong JPEG artefacts (quality 0.3), 200 DPI.',
    tags: ['degraded', 'jpeg-artefacts'],
    degrade: { dpi: 200, out: 'jpeg-gray', quality: 0.3 },
  },
  {
    id: 'en-blurred',
    lang: 'en',
    description: 'Out of focus (blur 1.6 px), greyscale JPEG.',
    tags: ['degraded', 'blur', 'jpeg'],
    degrade: { dpi: 300, out: 'jpeg-gray', blur: 1.6, quality: 0.8 },
  },
  {
    id: 'en-upside-down',
    lang: 'en',
    description: 'Scanned upside down (180 degrees): orientation detection.',
    tags: ['orientation', 'upside-down'],
    degrade: { dpi: 300, out: 'bits', angle: 180 },
  },
  {
    id: 'en-sideways-90',
    lang: 'en',
    description: 'Scanned sideways (90 degrees, landscape image): orientation detection.',
    tags: ['orientation', 'sideways'],
    degrade: { dpi: 200, out: 'bits', angle: 90 },
  },
  {
    id: 'en-multipage-5',
    lang: 'en',
    pages: 5,
    description: 'Five pages, black and white, 300 DPI.',
    tags: ['multi-page', 'bitonal'],
    degrade: { dpi: 300, out: 'bits' },
  },
  {
    id: 'en-two-column',
    lang: 'en',
    columns: 2,
    description: 'Two-column page, 300 DPI black and white (reading order).',
    tags: ['multi-column', 'reading-order'],
    degrade: { dpi: 300, out: 'bits' },
  },
  {
    id: 'en-table',
    lang: 'en',
    table: true,
    description: 'Paragraphs and a ruled table, greyscale 300 DPI.',
    tags: ['table', 'greyscale'],
    degrade: { dpi: 300, out: 'gray' },
    purposes: ['ocr', 'ocr-alignment', 'tables', 'pdf-to-docx'],
  },
  {
    id: 'en-camera-photo',
    lang: 'en',
    description:
      'Camera-capture look: 3 degree tilt, uneven lighting, noise, colour JPEG (Scan to PDF input).',
    tags: ['camera-capture', 'uneven-lighting', 'skew', 'colour'],
    degrade: {
      dpi: 200,
      out: 'jpeg-colour',
      angle: 3,
      shade: 0.35,
      noise: 14,
      quality: 0.7,
      tint: [240, 232, 214],
    },
  },
  {
    id: 'en-already-ocrd',
    lang: 'en',
    ocrLayer: true,
    description:
      'A scan that already has an invisible OCR text layer (render mode 3): OCR must detect it and skip or replace.',
    tags: ['ocr-text-layer', 'invisible-text', 'searchable-scan'],
    degrade: { dpi: 300, out: 'jpeg-gray', quality: 0.8 },
    purposes: ['ocr', 'extract-text', 'redaction', 'compress'],
  },
];

const LANGS: ScanCase[] = [...V1_LOCALES.filter((l) => l !== 'en'), ...V11_LOCALES].map((lang) => ({
  id: `${lang.toLowerCase()}-clean-300-bw`,
  lang,
  description: `Clean 300 DPI black-and-white page in ${LANG_INFO[lang]?.name ?? lang}.`,
  tags: [
    'clean',
    'bitonal',
    V1_LOCALES.includes(lang) ? 'v1.0-locale' : 'v1.1-locale',
    ...(LANG_INFO[lang]?.rtl ? ['rtl'] : []),
    ...(LANG_INFO[lang]?.cjk ? ['cjk'] : []),
  ],
  degrade: { dpi: 300, out: 'bits' as const },
}));

const DEGRADED_SCRIPTS: ScanCase[] = [
  {
    id: 'ar-noisy-jpeg',
    lang: 'ar',
    description: 'Arabic page with noise and 2 degree skew, greyscale JPEG.',
    tags: ['degraded', 'rtl', 'noise', 'skew'],
    degrade: { dpi: 300, out: 'jpeg-gray', noise: 28, angle: 2, quality: 0.6 },
  },
  {
    id: 'hi-noisy-jpeg',
    lang: 'hi',
    description: 'Hindi (Devanagari) page with noise, greyscale JPEG.',
    tags: ['degraded', 'indic', 'noise'],
    degrade: { dpi: 300, out: 'jpeg-gray', noise: 28, quality: 0.6 },
  },
  {
    id: 'zh-hans-low-200dpi',
    lang: 'zh-Hans',
    description: 'Simplified Chinese at 200 DPI with blur, greyscale JPEG.',
    tags: ['degraded', 'cjk', 'low-resolution', 'blur'],
    degrade: { dpi: 200, out: 'jpeg-gray', blur: 0.8, quality: 0.7 },
  },
];

export function scannedSpecs(): Spec[] {
  const specs = [...EN, ...LANGS, ...DEGRADED_SCRIPTS].map(scanSpec);
  specs.push({
    id: 'scanned-mixed-born-digital-and-scan',
    file: 'scanned/mixed-born-digital-and-scan.pdf',
    category: 'scanned',
    generator: G,
    browser: true,
    purposes: ['ocr', 'extract-text', 'render'],
    tags: ['mixed', 'partially-scanned', 'page-detection'],
    description:
      'Page 1 is born-digital text, page 2 a scan, page 3 text again: OCR must only process page 2.',
    lang: ['en'],
    script: ['Latn'],
    expect: { opens: true, pages: 3 },
    build: async (ctx) => {
      const br = await ctx.browser();
      const rng = new Rng('scanned-mixed');
      const scan = await renderScan(
        br,
        {
          font: 'sans',
          lang: 'en',
          rtl: false,
          cjk: false,
          title: 'Scanned middle page',
          paragraphs: paragraphs(rng, 4),
        },
        { dpi: 300, out: 'bits', seed: 7 },
      );
      return pdf('scanned-mixed-born-digital-and-scan', (b, r, use) => {
        const p1 = b.addPage(...A4);
        b.flow(use('sans'), 11, paragraphs(r, 4), { startPage: p1 });
        placeScan(b, scan, 300);
        const p3 = b.addPage(...A4);
        b.flow(use('sans'), 11, paragraphs(r, 4), { startPage: p3 });
        return { words: [[], scan.words, []] };
      });
    },
  });
  return specs;
}
