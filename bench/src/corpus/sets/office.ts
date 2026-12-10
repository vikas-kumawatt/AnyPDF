/**
 * DOCX, XLSX and PPTX inputs for the Office → PDF conversions, written by bench/src/gen/ooxml.ts.
 * Text truth is the document text in reading order, one entry per logical part.
 */
import { docx, pptx, xlsx, type Block, type CellV, type Sheet } from '../../gen/ooxml.ts';
import { diagram, photoLike, png } from '../../gen/image.ts';
import {
  heading,
  LANG_INFO,
  langParagraphs,
  paragraph,
  paragraphs,
  tableData,
} from '../../gen/text.ts';
import { Rng } from '../../gen/util.ts';
import type { Built, Purpose, Spec } from '../types.ts';
import { gen } from './common.ts';

const G = gen('office.ts');
const PURPOSES: Purpose[] = ['office-to-pdf'];

function blockText(blocks: Block[]): string {
  return blocks
    .map((b) =>
      b.t === 'h' || b.t === 'p' || b.t === 'li'
        ? b.text
        : b.t === 'table'
          ? b.cells.map((r) => r.join(' ')).join('\n')
          : '',
    )
    .filter(Boolean)
    .join('\n');
}

function wordDoc(
  id: string,
  description: string,
  tags: string[],
  make: (rng: Rng) => {
    blocks: Block[];
    header?: string;
    footer?: string;
    bidi?: boolean;
    footnote?: string;
    lang?: string;
  },
): Spec {
  return {
    id,
    file: `office/${id.replace(/^docx-/, '')}.docx`,
    category: 'office',
    purposes: PURPOSES,
    tags: ['docx', ...tags],
    description,
    generator: G,
    expect: { opens: true },
    build: (): Built => {
      const rng = new Rng(id);
      const m = make(rng);
      const { lang, ...rest } = m;
      const bytes = docx({ title: id, ...rest });
      const tables = m.blocks.flatMap((b) =>
        b.t === 'table' ? [{ page: 0, ruled: true, cells: b.cells }] : [],
      );
      return {
        bytes,
        truth: {
          pages: [blockText(m.blocks)],
          ...(tables.length ? { tables } : {}),
          notes: `Text in document order (page breaks not represented)${lang ? `; language ${lang}` : ''}.${m.footnote ? ` Footnote text: ${m.footnote}` : ''}`,
        },
      };
    },
  };
}

const img = (rng: Rng, w: number, h: number) => png(diagram(rng, w, h));

function docxSpecs(): Spec[] {
  return [
    wordDoc(
      'docx-simple',
      'One page of plain paragraphs in the default style.',
      ['paragraphs'],
      (rng) => ({
        blocks: paragraphs(rng, 6).map((t) => ({ t: 'p', text: t })),
      }),
    ),
    wordDoc(
      'docx-headings-lists',
      'Heading levels 1 to 3, bulleted and numbered lists with nesting.',
      ['headings', 'lists', 'outline'],
      (rng) => ({
        blocks: [
          { t: 'h', level: 1, text: 'Archive procedures' },
          { t: 'p', text: paragraph(rng) },
          { t: 'h', level: 2, text: heading(rng) },
          { t: 'li', text: 'Check the labels on every box' },
          { t: 'li', text: 'Record the shelf position', level: 1 },
          { t: 'li', text: 'Return the keys to the front desk' },
          { t: 'h', level: 3, text: 'Numbered steps' },
          { t: 'li', text: 'Open the request form', numbered: true },
          { t: 'li', text: 'Fill in the box codes', numbered: true },
          { t: 'li', text: 'Use one line per box', numbered: true, level: 1 },
          { t: 'li', text: 'Sign and file the form', numbered: true },
          { t: 'h', level: 2, text: heading(rng) },
          { t: 'p', text: paragraph(rng) },
        ],
      }),
    ),
    wordDoc(
      'docx-tables',
      'Two ruled tables, the second with a merged header cell spanning two columns.',
      ['tables', 'merged-cells'],
      (rng) => ({
        blocks: [
          { t: 'h', level: 1, text: 'Quarterly counts' },
          { t: 'table', cells: tableData(rng, 6, 5) },
          { t: 'p', text: paragraph(rng, 2) },
          {
            t: 'table',
            cells: [['Stock levels', '', 'Note'], ...tableData(rng, 4, 3).slice(1)],
            mergeFirstHeader: 2,
          },
        ],
      }),
    ),
    wordDoc(
      'docx-images',
      'Paragraphs with two inline PNG diagrams that have alt text.',
      ['images', 'alt-text'],
      (rng) => ({
        blocks: [
          { t: 'h', level: 1, text: 'Floor plan sketches' },
          { t: 'p', text: paragraph(rng) },
          {
            t: 'img',
            png: img(rng, 320, 200),
            w: 320,
            h: 200,
            alt: 'Abstract diagram of grey shapes',
          },
          { t: 'p', text: paragraph(rng) },
          {
            t: 'img',
            png: png(photoLike(rng, 240, 160, 2)),
            w: 240,
            h: 160,
            alt: 'Soft colour gradient test image',
          },
        ],
      }),
    ),
    wordDoc(
      'docx-columns',
      'Two-column section layout with a page break and a second page.',
      ['multicolumn', 'page-break'],
      (rng) => ({
        blocks: [
          { t: 'cols', n: 2 },
          ...paragraphs(rng, 8).map((t): Block => ({ t: 'p', text: t })),
          { t: 'break' },
          ...paragraphs(rng, 4).map((t): Block => ({ t: 'p', text: t })),
        ],
      }),
    ),
    wordDoc(
      'docx-header-footer',
      'Header, footer with a PAGE field, and a footnote over three pages.',
      ['header', 'footer', 'fields', 'footnote'],
      (rng) => ({
        header: 'Example Paper Co. (fictional) internal note',
        footer: 'Page ',
        footnote: 'The counts were taken on a test day.',
        blocks: [
          ...paragraphs(rng, 5).map((t): Block => ({ t: 'p', text: t })),
          { t: 'break' },
          ...paragraphs(rng, 5).map((t): Block => ({ t: 'p', text: t })),
          { t: 'break' },
          ...paragraphs(rng, 3).map((t): Block => ({ t: 'p', text: t })),
        ],
      }),
    ),
    wordDoc(
      'docx-hyperlinks',
      'Paragraphs containing external hyperlinks to example.org.',
      ['hyperlinks'],
      (rng) => ({
        blocks: [
          { t: 'p', text: paragraph(rng, 2) },
          { t: 'p', text: 'Example link one', link: 'https://example.org/archive' },
          { t: 'p', text: paragraph(rng, 2) },
          { t: 'p', text: 'Example link two', link: 'https://example.org/help#boxes' },
        ],
      }),
    ),
    wordDoc(
      'docx-arabic-rtl',
      'Right-to-left Arabic document with a bidi section and RTL paragraphs.',
      ['rtl', 'bidi'],
      (rng) => ({
        bidi: true,
        lang: 'ar',
        blocks: langParagraphs('ar', rng, 4).map((t): Block => ({
          t: 'p',
          text: t,
          rtl: true,
          lang: 'ar-SA',
        })),
      }),
    ),
    wordDoc(
      'docx-cjk',
      'Simplified Chinese and Japanese paragraphs (east Asian fonts).',
      ['cjk'],
      (rng) => ({
        lang: 'zh-Hans, ja',
        blocks: [
          ...langParagraphs('zh-Hans', rng, 2).map((t): Block => ({
            t: 'p',
            text: t,
            lang: 'zh-CN',
          })),
          ...langParagraphs('ja', rng, 2).map((t): Block => ({ t: 'p', text: t, lang: 'ja-JP' })),
        ],
      }),
    ),
    wordDoc(
      'docx-hindi',
      'Devanagari (Hindi) paragraphs needing complex shaping.',
      ['devanagari', 'complex-shaping'],
      (rng) => ({
        lang: 'hi',
        blocks: langParagraphs('hi', rng, 3).map((t): Block => ({
          t: 'p',
          text: t,
          lang: 'hi-IN',
        })),
      }),
    ),
  ].map((s) => {
    const lang =
      s.id === 'docx-arabic-rtl'
        ? ['ar']
        : s.id === 'docx-cjk'
          ? ['zh-Hans', 'ja']
          : s.id === 'docx-hindi'
            ? ['hi']
            : ['en'];
    return { ...s, lang, script: lang.map((l) => LANG_INFO[l]?.script ?? 'Latn') };
  });
}

function sheetText(sheets: Sheet[]): string[] {
  return sheets.map((s) =>
    s.rows
      .map((r) =>
        r
          .map((c) =>
            c === null
              ? ''
              : typeof c === 'object'
                ? 'f' in c
                  ? String(c.v)
                  : 'date' in c
                    ? String(c.date)
                    : String(c.pct)
                : String(c),
          )
          .join(' ')
          .trim(),
      )
      .join('\n'),
  );
}

function sheetSpec(
  id: string,
  description: string,
  tags: string[],
  make: (rng: Rng) => Sheet[],
): Spec {
  return {
    id,
    file: `office/${id.replace(/^xlsx-/, 'sheet-')}.xlsx`,
    category: 'office',
    purposes: PURPOSES,
    tags: ['xlsx', ...tags],
    description,
    lang: ['en'],
    script: ['Latn'],
    generator: G,
    expect: { opens: true },
    build: (): Built => {
      const sheets = make(new Rng(id));
      return {
        bytes: xlsx(id, sheets),
        truth: {
          pages: sheetText(sheets),
          tables: sheets.map((s, i) => ({
            page: i,
            ruled: false,
            cells: s.rows.map((r) =>
              r.map((c) =>
                c === null
                  ? ''
                  : typeof c === 'object'
                    ? 'f' in c
                      ? String(c.v)
                      : 'date' in c
                        ? String(c.date)
                        : String(c.pct)
                    : String(c),
              ),
            ),
          })),
          notes:
            'One truth entry per sheet in raw cell values (dates are serial numbers, percentages fractions); a converter shows them formatted. Page = sheet index.',
        },
      };
    },
  };
}

const num = (rows: string[][]): CellV[][] =>
  rows.map((r, i) => r.map((c) => (i > 0 && /^\d+$/.test(c) ? Number(c) : c)));

function xlsxSpecs(): Spec[] {
  return [
    sheetSpec('xlsx-simple', 'One sheet, header row and 20 data rows.', ['single-sheet'], (rng) => [
      { name: 'Counts', rows: num(tableData(rng, 20, 5)), freezeHeader: true },
    ]),
    sheetSpec('xlsx-multi-sheet', 'Three sheets of different sizes.', ['multi-sheet'], (rng) => [
      { name: 'North', rows: num(tableData(rng, 8, 4)) },
      { name: 'South', rows: num(tableData(rng, 15, 6)) },
      {
        name: 'Summary',
        rows: [
          ['Sheet', 'Rows'],
          ['North', 8],
          ['South', 15],
        ],
      },
    ]),
    sheetSpec(
      'xlsx-formulas',
      'SUM and AVERAGE formulas with cached values, dates and percentages.',
      ['formulas', 'number-formats', 'dates'],
      (rng) => {
        const vals = Array.from({ length: 10 }, () => rng.int(1, 500));
        const rows: CellV[][] = [['Day', 'Date', 'Boxes', 'Share']];
        const total = vals.reduce((a, b) => a + b, 0);
        vals.forEach((v, i) =>
          rows.push([
            `Day ${String(i + 1)}`,
            { date: 46357 + i },
            v,
            { pct: Math.round((v / total) * 1000) / 1000 },
          ]),
        );
        rows.push(['Total', null, { f: 'SUM(C2:C11)', v: total }, null]);
        rows.push(['Average', null, { f: 'AVERAGE(C2:C11)', v: total / 10 }, null]);
        return [{ name: 'Daily', rows, colWidths: [12, 14, 10, 10] }];
      },
    ),
    sheetSpec(
      'xlsx-merged',
      'Merged title and group header cells over a table.',
      ['merged-cells'],
      (rng) => {
        const t = tableData(rng, 6, 4);
        return [
          {
            name: 'Merged',
            rows: [
              ['Stock report (fictional)', null, null, null],
              ['Identity', null, 'Figures', null],
              ...num(t),
            ],
            merges: ['A1:D1', 'A2:B2', 'C2:D2'],
          },
        ];
      },
    ),
    sheetSpec(
      'xlsx-wide',
      'Wide sheet (30 columns × 40 rows) that does not fit one page width.',
      ['wide', 'page-fit'],
      (rng) => {
        const rows: CellV[][] = [Array.from({ length: 30 }, (_, i) => `Col ${String(i + 1)}`)];
        for (let r = 0; r < 40; r++) rows.push(Array.from({ length: 30 }, () => rng.int(0, 99999)));
        return [{ name: 'Wide', rows }];
      },
    ),
  ];
}

function slideSpec(
  id: string,
  description: string,
  tags: string[],
  make: (rng: Rng) => Parameters<typeof pptx>[1],
): Spec {
  return {
    id,
    file: `office/${id.replace(/^pptx-/, 'slides-')}.pptx`,
    category: 'office',
    purposes: PURPOSES,
    tags: ['pptx', ...tags],
    description,
    lang: ['en'],
    script: ['Latn'],
    generator: G,
    expect: { opens: true },
    build: (): Built => {
      const slides = make(new Rng(id));
      return {
        bytes: pptx(id, slides),
        pages: slides.length,
        truth: {
          pages: slides.map((s) =>
            [s.title, ...(s.bullets ?? []), ...(s.table ?? []).map((r) => r.join(' '))].join('\n'),
          ),
          ...(slides.some((s) => s.notes)
            ? {
                notes: `Speaker notes (not on the slide): ${slides
                  .map((s) => s.notes ?? '')
                  .filter(Boolean)
                  .join(' | ')}`,
              }
            : {}),
        },
      };
    },
  };
}

function pptxSpecs(): Spec[] {
  const bullets = (rng: Rng, n: number) =>
    Array.from({ length: n }, () => paragraph(rng, 1).replace(/\.$/, ''));
  return [
    slideSpec(
      'pptx-title-bullets',
      'Two slides: title slide and a bulleted list.',
      ['bullets'],
      (rng) => [
        { title: 'Archive review (fictional)' },
        { title: 'What we found', bullets: bullets(rng, 4) },
      ],
    ),
    slideSpec(
      'pptx-image-table',
      'A slide with bullets and a PNG picture, and a slide with a table.',
      ['images', 'tables', 'alt-text'],
      (rng) => [
        {
          title: 'Layout sketch',
          bullets: bullets(rng, 3),
          image: { png: img(rng, 400, 300), alt: 'Abstract diagram of grey shapes' },
        },
        { title: 'Counts by site', table: tableData(rng, 4, 4) },
      ],
    ),
    slideSpec(
      'pptx-notes',
      'Three slides with speaker notes (notes must not appear in a slide export).',
      ['speaker-notes'],
      (rng) => [
        { title: 'Agenda', bullets: bullets(rng, 3), notes: 'Welcome everyone and keep it short.' },
        { title: 'Findings', bullets: bullets(rng, 3), notes: 'Mention the toner shortage.' },
        { title: 'Next steps', bullets: bullets(rng, 2), notes: 'Ask for questions.' },
      ],
    ),
    slideSpec('pptx-many-slides', 'Twenty bulleted slides.', ['multi-slide'], (rng) =>
      Array.from({ length: 20 }, (_, i) => ({
        title: `Section ${String(i + 1)}: ${heading(rng)}`,
        bullets: bullets(rng, 3),
      })),
    ),
  ];
}

export function officeSpecs(): Spec[] {
  return [...docxSpecs(), ...xlsxSpecs(), ...pptxSpecs()];
}
