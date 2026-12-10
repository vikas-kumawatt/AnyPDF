/**
 * Tables with ground truth for table extraction (cell F1) and PDF to Word/Excel (ADR-0005
 * follow-up): ruled, unruled, zebra-shaded, merged header cells, multi-page, CJK and RTL.
 */
import { A4, type DocBuilder, type FontHandle, type Page } from '../../gen/doc.ts';
import { fmtNum } from '../../gen/pdf.ts';
import { paragraphs, tableData } from '../../gen/text.ts';
import type { Rng } from '../../gen/util.ts';
import type { Spec, Truth } from '../types.ts';
import { gen, pdf } from './common.ts';

const G = gen('tables.ts');

interface TableStyle {
  ruled: boolean;
  zebra?: boolean;
  outerOnly?: boolean;
  size?: number;
  rowH?: number;
  rtl?: boolean;
  /** Merge the first header cell across this many columns (drawn as one cell). */
  mergeHeader?: number;
  /** Font for numeric cells (left-to-right digits inside an RTL table). */
  numFont?: FontHandle;
}

/** Draws a table; returns the y below it. Numbers are right-aligned. */
export function drawTable(
  b: DocBuilder,
  p: Page,
  f: FontHandle,
  fb: FontHandle,
  x0: number,
  top: number,
  cells: string[][],
  st: TableStyle,
): number {
  const size = st.size ?? 10;
  const rowH = st.rowH ?? size * 2;
  const cols = cells[0]?.length ?? 0;
  const pad = 5;
  const isNum = (cell: string) => /^[\d.,%-]+$/.test(cell);
  const fontFor = (cell: string, ri: number) =>
    isNum(cell) && st.numFont ? st.numFont : ri === 0 ? fb : f;
  const rtlFor = (cell: string) => (st.rtl ?? false) && !isNum(cell);
  const colW = Array.from(
    { length: cols },
    (_, c) =>
      Math.max(
        ...cells.map((r, ri) =>
          b.measure(fontFor(r[c] ?? '', ri), size, r[c] ?? '', rtlFor(r[c] ?? '')),
        ),
        30,
      ) +
      2 * pad,
  );
  const width = colW.reduce((a, w) => a + w, 0);
  const xs = colW.reduce<number[]>((acc, w) => [...acc, (acc[acc.length - 1] ?? x0) + w], [x0]);
  cells.forEach((row, ri) => {
    const yTop = top - ri * rowH;
    if (st.zebra && ri > 0 && ri % 2 === 0)
      p.op(`0.9 g ${fmtNum(x0)} ${fmtNum(yTop - rowH)} ${fmtNum(width)} ${fmtNum(rowH)} re f 0 g`);
    row.forEach((cell, ci) => {
      if (ri === 0 && st.mergeHeader && ci > 0 && ci < st.mergeHeader) return;
      const font = fontFor(cell, ri);
      const w = b.measure(font, size, cell, rtlFor(cell));
      const cx = xs[ci] ?? x0;
      const cw =
        ri === 0 && st.mergeHeader && ci === 0 ? (xs[st.mergeHeader] ?? cx) - cx : (colW[ci] ?? 0);
      const x = isNum(cell) || st.rtl ? cx + cw - pad - w : cx + pad;
      b.text(p, font, size, x, yTop - rowH + (rowH - size) / 2 + 2, cell, rtlFor(cell));
    });
  });
  const bottom = top - cells.length * rowH;
  if (st.ruled) {
    p.op('0.6 w');
    for (let r = 0; r <= cells.length; r++) {
      if (st.outerOnly && r > 0 && r < cells.length && r !== 1) continue;
      const y = top - r * rowH;
      p.op(`${fmtNum(x0)} ${fmtNum(y)} m ${fmtNum(x0 + width)} ${fmtNum(y)} l S`);
    }
    xs.forEach((x, i) => {
      if (st.outerOnly && i > 0 && i < xs.length - 1) return;
      if (st.mergeHeader && i > 0 && i < st.mergeHeader) {
        p.op(`${fmtNum(x)} ${fmtNum(top - rowH)} m ${fmtNum(x)} ${fmtNum(bottom)} l S`);
      } else p.op(`${fmtNum(x)} ${fmtNum(top)} m ${fmtNum(x)} ${fmtNum(bottom)} l S`);
    });
  }
  for (const row of cells) p.truth.push(row.join(' '));
  return bottom;
}

/** The ground-truth grid: a merged header cell is the text in the first cell, '' in the others. */
function truthCells(cells: string[][], mergeHeader?: number): string[][] {
  if (!mergeHeader) return cells;
  return cells.map((r, ri) =>
    ri === 0 ? r.map((c, ci) => (ci > 0 && ci < mergeHeader ? '' : c)) : r,
  );
}

function tableSpec(
  id: string,
  description: string,
  tags: string[],
  fill: (
    b: DocBuilder,
    rng: Rng,
    f: FontHandle,
    fb: FontHandle,
    use: (k: 'arabic' | 'sc' | 'sans' | 'serif') => FontHandle,
  ) => Truth['tables'],
  extra: Partial<Spec> = {},
): Spec {
  return {
    id: `tables-${id}`,
    file: `tables/${id}.pdf`,
    category: 'tables',
    generator: G,
    purposes: ['tables', 'pdf-to-docx', 'extract-text', 'render'],
    tags: ['born-digital', 'table', ...tags],
    description,
    lang: ['en'],
    expect: { opens: true },
    ...extra,
    build: () =>
      pdf(`tables-${id}`, (b, rng, use) => {
        const tables = fill(b, rng, use('sans'), use('serif'), use);
        return tables ? { tables } : undefined;
      }),
  };
}

export function tablesSpecs(): Spec[] {
  return [
    tableSpec(
      'ruled-simple',
      'One fully ruled table, header plus 8 rows, 5 columns.',
      ['ruled'],
      (b, rng, f, fb) => {
        const p = b.addPage(...A4);
        const cells = tableData(rng, 8, 5);
        drawTable(b, p, f, fb, 60, 760, cells, { ruled: true });
        return [{ page: 0, ruled: true, cells }];
      },
    ),
    tableSpec(
      'unruled-aligned',
      'An unruled table: columns separated by whitespace only, numbers right-aligned.',
      ['unruled'],
      (b, rng, f, fb) => {
        const p = b.addPage(...A4);
        const cells = tableData(rng, 12, 6);
        drawTable(b, p, f, fb, 60, 760, cells, { ruled: false });
        return [{ page: 0, ruled: false, cells }];
      },
    ),
    tableSpec(
      'zebra-no-lines',
      'Alternate rows shaded grey with no rules (common in reports).',
      ['unruled', 'zebra', 'shaded-rows'],
      (b, rng, f, fb) => {
        const p = b.addPage(...A4);
        const cells = tableData(rng, 14, 5);
        drawTable(b, p, f, fb, 60, 760, cells, { ruled: false, zebra: true });
        return [{ page: 0, ruled: false, cells }];
      },
    ),
    tableSpec(
      'outer-border-only',
      'Only the outer border and the header rule are drawn.',
      ['partially-ruled'],
      (b, rng, f, fb) => {
        const p = b.addPage(...A4);
        const cells = tableData(rng, 10, 6);
        drawTable(b, p, f, fb, 60, 760, cells, { ruled: true, outerOnly: true });
        return [{ page: 0, ruled: true, cells }];
      },
    ),
    tableSpec(
      'merged-header',
      'A ruled table whose first header cell spans 3 columns.',
      ['ruled', 'merged-cells', 'colspan'],
      (b, rng, f, fb) => {
        const p = b.addPage(...A4);
        const cells = tableData(rng, 8, 6);
        const head = cells[0];
        if (head) head[0] = 'Item, site and quarter';
        drawTable(b, p, f, fb, 60, 760, cells, { ruled: true, mergeHeader: 3 });
        return [{ page: 0, ruled: true, cells: truthCells(cells, 3) }];
      },
    ),
    tableSpec(
      'two-tables-and-text',
      'Paragraphs with two tables between them (office-like).',
      ['ruled', 'unruled', 'mixed-content', 'office-like'],
      (b, rng, f, fb) => {
        const p = b.addPage(...A4);
        b.flow(f, 10.5, paragraphs(rng, 1), { startPage: p, top: 780 });
        const t1 = tableData(rng, 5, 4);
        const y = drawTable(b, p, f, fb, 60, 690, t1, { ruled: true });
        b.flow(f, 10.5, paragraphs(rng, 1), { startPage: p, top: y - 30 });
        const t2 = tableData(rng, 6, 5);
        drawTable(b, p, f, fb, 60, y - 130, t2, { ruled: false });
        return [
          { page: 0, ruled: true, cells: t1 },
          { page: 0, ruled: false, cells: t2 },
        ];
      },
    ),
    tableSpec(
      'multi-page-repeated-header',
      'A 70-row ruled table over 3 pages; the header row repeats on each page.',
      ['ruled', 'multi-page-table', 'repeated-header'],
      (b, rng, f, fb) => {
        const all = tableData(rng, 70, 5);
        const head = all[0] ?? [];
        const tables: NonNullable<Truth['tables']> = [];
        for (let i = 1, pg = 0; i < all.length; i += 32, pg++) {
          const p = b.addPage(...A4);
          const chunk = [head, ...all.slice(i, i + 32)];
          drawTable(b, p, f, fb, 60, 790, chunk, { ruled: true, rowH: 22 });
          tables.push({ page: pg, ruled: true, cells: chunk });
        }
        return tables;
      },
    ),
    tableSpec(
      'landscape-wide',
      'A wide 8-column table on a landscape page.',
      ['ruled', 'landscape', 'wide-table'],
      (b, rng, f, fb) => {
        const p = b.addPage(A4[1], A4[0]);
        const cells = tableData(rng, 12, 8);
        drawTable(b, p, f, fb, 40, 540, cells, { ruled: true });
        return [{ page: 0, ruled: true, cells }];
      },
    ),
    tableSpec(
      'cjk',
      'A ruled table with Simplified Chinese headers and cells.',
      ['ruled', 'cjk'],
      (b, rng, _f, _fb, use) => {
        const p = b.addPage(...A4);
        const sc = use('sc');
        const cells = [
          ['项目', '地点', '季度', '页数'],
          ...Array.from({ length: 8 }, () => [
            rng.pick(['文件夹', '标签', '信封', '纸张']),
            rng.pick(['北区', '南区', '东区']),
            `第${String(rng.int(1, 4))}季度`,
            String(rng.int(10, 999)),
          ]),
        ];
        drawTable(b, p, sc, sc, 60, 760, cells, { ruled: true });
        return [{ page: 0, ruled: true, cells }];
      },
      { lang: ['zh-Hans'], script: ['Hans'] },
    ),
    tableSpec(
      'rtl-arabic',
      'A ruled right-to-left table with Arabic text and Western digits.',
      ['ruled', 'rtl'],
      (b, rng, _f, _fb, use) => {
        const p = b.addPage(...A4);
        const ar = use('arabic');
        const cells = [
          ['البند', 'الموقع', 'العدد'],
          ...Array.from({ length: 7 }, () => [
            rng.pick(['ملفات', 'ملصقات', 'أظرف', 'ورق']),
            rng.pick(['الشمال', 'الجنوب', 'الشرق']),
            String(rng.int(10, 999)),
          ]),
        ];
        // Columns are laid out right to left: reverse each row for drawing, keep logical truth.
        const visual = cells.map((r) => [...r].reverse());
        drawTable(b, p, ar, ar, 60, 760, visual, { ruled: true, rtl: true, numFont: use('sans') });
        p.truth.splice(-cells.length, cells.length, ...cells.map((r) => r.join(' ')));
        return [{ page: 0, ruled: true, cells }];
      },
      { lang: ['ar'], script: ['Arab'] },
    ),
  ];
}
