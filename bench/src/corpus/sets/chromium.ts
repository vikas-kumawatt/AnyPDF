/**
 * PDFs printed by headless Chromium (Skia PDF backend) with tagging and an outline, as real
 * browser "Save as PDF" output looks. Different producer, real shaping (HarfBuzz) for every
 * script, structure tree from HTML semantics.
 */
import { fontFaceCss } from '../browser.ts';
import { LANG_INFO, PASSAGES, tableData } from '../../gen/text.ts';
import { Rng } from '../../gen/util.ts';
import type { Spec } from '../types.ts';
import { fontContains, gen } from './common.ts';

const G = gen('chromium.ts');

const HEAD: Record<string, [string, string, string]> = {
  en: ['Archive handbook', 'Daily routine', 'Inventory'],
  ar: ['دليل الأرشيف', 'الروتين اليومي', 'الجرد'],
  ja: ['書庫の手引き', '毎日の作業', '在庫'],
  hi: ['संग्रह पुस्तिका', 'दैनिक काम', 'सूची'],
};

function html(lang: string, rng: Rng): { html: string; text: string } {
  const li = LANG_INFO[lang];
  const h = HEAD[lang];
  if (!li || !h) throw new Error(lang);
  const ps = PASSAGES[lang] ?? [];
  const table = tableData(rng, 5, 4);
  const body = `<h1>${h[0]}</h1><p>${ps.slice(0, 3).join(li.cjk ? '' : ' ')}</p><h2>${h[1]}</h2><ul>${ps
    .slice(3, 6)
    .map((p) => `<li>${p}</li>`)
    .join(
      '',
    )}</ul><h2>${h[2]}</h2><table><thead><tr>${(table[0] ?? []).map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${table
    .slice(1)
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
    .join(
      '',
    )}</tbody></table><figure><svg role="img" aria-label="Grey bar chart (decorative test figure)" width="240" height="90"><rect x="0" y="40" width="40" height="50" fill="#888"/><rect x="60" y="20" width="40" height="70" fill="#444"/><rect x="120" y="5" width="40" height="85" fill="#bbb"/></svg><figcaption>${h[2]}</figcaption></figure>`;
  const doc = `<!doctype html><html lang="${lang}" dir="${li.rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${h[0]}</title><style>${fontFaceCss()}
body{font-family:"C-${li.font}","C-sans";font-size:12pt;line-height:1.5;}
table{border-collapse:collapse}th,td{border:1px solid #333;padding:3px 8px}</style></head><body>${body}</body></html>`;
  const text = [
    h[0],
    ps.slice(0, 3).join(li.cjk ? '' : ' '),
    h[1],
    ...ps.slice(3, 6),
    h[2],
    ...table.map((r) => r.join(' ')),
    h[2],
  ].join('\n');
  return { html: doc, text };
}

/**
 * Makes Skia output reproducible without moving bytes, so xref offsets stay valid. Print-time
 * dates become the corpus date. Structure IDs (`nodeNNNNNNNN`) come from renderer DOM node ids,
 * whose values and order vary between runs: they are renumbered by first use in a StructElem,
 * references follow, and the IDTree leaf is re-sorted and padded with spaces to its old length.
 */
function pinVolatile(b: Uint8Array): Uint8Array {
  let s = Buffer.from(b).toString('latin1');
  s = s.replace(/\(D:\d{14}([^)]*)\)/g, (_m, tz: string) => `(D:20261201000000${tz})`);
  const order = new Map<string, string>();
  for (const m of s.matchAll(/\/ID \(node(\d{8})\)/g)) {
    const old = m[1] ?? '';
    if (!order.has(old)) order.set(old, String(order.size + 1).padStart(8, '0'));
  }
  // One pass over every reference (/ID, /Headers, the IDTree), then re-sort the IDTree leaf.
  s = s.replace(/\(node(\d{8})\)/g, (_m, d: string) => `(node${order.get(d) ?? d})`);
  s = s.replace(
    /\/Limits \[\(node\d{8}\) \(node\d{8}\)\]\n\/Names \[((?:\(node\d{8}\) \d+ 0 R ?)+)\]/g,
    (whole, body: string) => {
      const pairs = [...body.matchAll(/\(node(\d{8})\) (\d+) 0 R/g)].map(
        (m) => [m[1] ?? '', m[2] ?? ''] as const,
      );
      pairs.sort((x, y) => (x[0] < y[0] ? -1 : 1));
      const first = pairs[0]?.[0] ?? '';
      const last = pairs[pairs.length - 1]?.[0] ?? '';
      const out = `/Limits [(node${first}) (node${last})]\n/Names [${pairs.map(([k, r]) => `(node${k}) ${r} 0 R`).join(' ')}]`;
      return out.padEnd(whole.length, ' ');
    },
  );
  return new Uint8Array(Buffer.from(s, 'latin1'));
}

export function chromiumSpecs(): Spec[] {
  return ['en', 'ar', 'ja', 'hi'].map((lang) => ({
    id: `tagged-chromium-${lang}`,
    file: `tagged-pdfa/chromium-tagged-${lang}.pdf`,
    category: 'tagged-pdfa' as const,
    generator: G,
    browser: true,
    purposes: ['accessibility', 'extract-text', 'render', 'pdf-to-docx', 'tables'],
    tags: [
      'tagged',
      'chromium-print',
      'skia-pdf',
      'outline-from-headings',
      'struct-tree',
      ...(LANG_INFO[lang]?.rtl ? ['rtl'] : []),
    ],
    description: `${LANG_INFO[lang]?.name ?? lang} page printed by headless Chromium with tagged: true and outline: true (headings, list, table, figure).`,
    lang: [lang],
    script: [LANG_INFO[lang]?.script ?? ''],
    expect: { opens: true },
    build: async (ctx) => {
      const br = await ctx.browser();
      const h = html(lang, new Rng(`tagged-chromium-${lang}`));
      const bytes = pinVolatile(await br.pdf(h.html, { tagged: true, outline: true }));
      const font = LANG_INFO[lang]?.font ?? 'sans';
      return {
        bytes,
        truth: {
          pages: [h.text],
          notes: 'Truth is the page text in DOM order; the table rows follow the cell order.',
        },
        contains: fontContains(font === 'sans' ? ['sans'] : [font, 'sans']),
      };
    },
  }));
}
