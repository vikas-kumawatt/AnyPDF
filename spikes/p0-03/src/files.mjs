// P0-03(a): the 50 corpus files for the PDFium vs pdf.js comparison, spread as ADR-0002 §6 asks
// (text-heavy, scans, forms, CJK/Arabic/Hebrew/Devanagari, a 1,000-page file, damaged, encrypted),
// plus the full damaged and encrypted subsets for the robustness row.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const MANIFEST = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../bench/corpus/manifest.json', import.meta.url)),
    'utf8',
  ),
);
const byId = new Map(MANIFEST.entries.map((e) => [e.id, e]));

export const SELECTION = {
  text: [
    'text-report-en',
    'text-two-column',
    'text-standard14-fonts',
    'text-type3-font',
    'text-vector-graphics',
    'text-rotated-pages',
    'text-mixed-page-sizes',
    'text-huge-page',
    'text-pdf-2-0',
    'text-letter-size',
  ],
  scripts: [
    'multilingual-ar',
    'multilingual-he',
    'multilingual-hi',
    'multilingual-ja',
    'multilingual-zh-hans',
    'multilingual-ko',
    'multilingual-bidi-mixed',
    'multilingual-all-scripts',
    'multilingual-ja-non-embedded',
    'tables-rtl-arabic',
    'tables-cjk',
    'tagged-chromium-ja',
  ],
  scanned: [
    'scanned-en-clean-300-bw',
    'scanned-en-clean-300-gray',
    'scanned-en-colour-jpeg',
    'scanned-en-camera-photo',
    'scanned-zh-hans-clean-300-bw',
    'scanned-en-multipage-5',
  ],
  forms: [
    'forms-acroform-empty-with-appearances',
    'forms-acroform-filled',
    'forms-acroform-need-appearances',
    'forms-field-flags',
    'forms-signature-field-empty',
    'forms-xfa-hybrid',
  ],
  images: ['images-cmyk', 'images-soft-mask-alpha', 'images-16-bit'],
  structure: ['structure-annotations', 'structure-optional-content', 'structure-links'],
  large: ['large-1000-pages'],
  damaged: [
    'damaged-bad-startxref',
    'damaged-truncated-half',
    'damaged-page-tree-cycle',
    'damaged-decompression-bomb',
    'damaged-corrupt-flate-stream',
  ],
  encrypted: [
    'encrypted-aes-256-user-password',
    'encrypted-rc4-40-user-password',
    'encrypted-aes-256-unicode-password',
    'encrypted-unknown-security-handler',
  ],
};

export function entry(id) {
  const e = byId.get(id);
  if (!e) throw new Error(`unknown corpus id ${id}`);
  return e;
}

export const FIFTY = Object.entries(SELECTION).flatMap(([set, ids]) =>
  ids.map((id) => ({ set, ...entry(id) })),
);
if (FIFTY.length !== 50) throw new Error(`selection has ${FIFTY.length} files, want 50`);

export const ROBUSTNESS = MANIFEST.entries.filter(
  (e) => e.category === 'damaged' || e.category === 'encrypted',
);

/** Pages to render per file: up to the first three, and first/middle/last for long files. */
export function pagesFor(e) {
  const n = e.expect?.pages ?? 3;
  return n > 10 ? [0, Math.floor(n / 2), n - 1] : [0, 1, 2].filter((p) => p < n);
}
