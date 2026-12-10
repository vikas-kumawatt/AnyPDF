/** Born-digital text in the 9 v1.0 locales and the v1.1 scripts, plus bidi and non-embedded CJK. */
import { A4, info } from '../../gen/doc.ts';
import { PdfDoc, bstr, flateStream, n } from '../../gen/pdf.ts';
import { LANG_INFO, PASSAGES, V11_LOCALES, V1_LOCALES, langParagraphs } from '../../gen/text.ts';
import { utf8 } from '../../gen/util.ts';
import type { Spec } from '../types.ts';
import { gen, pdf } from './common.ts';

const G = gen('multilingual.ts');

function langSpec(lang: string): Spec {
  const li = LANG_INFO[lang];
  if (!li) throw new Error(lang);
  const id = `multilingual-${lang.toLowerCase()}`;
  return {
    id,
    file: `multilingual/${lang}.pdf`,
    category: 'multilingual',
    generator: G,
    purposes: ['open', 'render', 'extract-text', 'pdf-to-docx', 'lossless'],
    tags: [
      'born-digital',
      'embedded-font',
      V1_LOCALES.includes(lang) ? 'v1.0-locale' : 'v1.1-locale',
      ...(li.rtl ? ['rtl'] : []),
      ...(li.cjk ? ['cjk'] : []),
      ...(li.script === 'Deva' ? ['complex-shaping', 'indic'] : []),
      ...(li.script === 'Arab' ? ['complex-shaping', 'joining'] : []),
    ],
    description: `${li.name} text over two pages, shaped with fontkit and set in an embedded ${li.font === 'sans' ? 'Noto Sans' : 'Noto'} subset with a ToUnicode map.`,
    lang: [lang],
    script: [li.script],
    expect: { opens: true },
    build: () =>
      pdf(
        id,
        (b, rng, use) => {
          const f = use(li.font);
          b.flow(f, 13, langParagraphs(lang, rng, 9, 4), { rtl: li.rtl, cjk: li.cjk });
          b.catalog['Lang'] = bstr(lang);
          return li.script === 'Deva' || li.script === 'Arab'
            ? {
                notes:
                  'Truth is logical order. Extractors that follow glyph order may reorder Devanagari vowel signs.',
              }
            : undefined;
        },
        { title: `${li.name} sample` },
      ),
  };
}

/** Right-to-left lines with embedded left-to-right runs (Latin words and digits). */
function bidiSpec(): Spec {
  return {
    id: 'multilingual-bidi-mixed',
    file: 'multilingual/bidi-mixed.pdf',
    category: 'multilingual',
    generator: G,
    purposes: ['render', 'extract-text', 'pdf-to-docx'],
    tags: ['rtl', 'bidi', 'mixed-direction', 'digits-in-rtl'],
    description:
      'Arabic and Hebrew lines that contain Latin words and numbers (visual order laid out by run).',
    lang: ['ar', 'he', 'en'],
    script: ['Arab', 'Hebr', 'Latn'],
    expect: { opens: true, pages: 1 },
    build: () =>
      pdf('multilingual-bidi-mixed', (b, _rng, use) => {
        const p = b.addPage(...A4);
        const lines: { font: 'arabic' | 'hebrew'; runs: [string, boolean][] }[] = [
          {
            font: 'arabic',
            runs: [
              ['يحتوي الملف على', true],
              [' PDF 2.0 ', false],
              ['وعدد الصفحات', true],
              [' 128', false],
            ],
          },
          {
            font: 'arabic',
            runs: [
              ['الإصدار', true],
              [' AnyPDF v1 ', false],
              ['جاهز للاختبار', true],
            ],
          },
          {
            font: 'hebrew',
            runs: [
              ['המסמך כולל', true],
              [' 42 ', false],
              ['עמודים בפורמט', true],
              [' A4', false],
            ],
          },
          {
            font: 'hebrew',
            runs: [
              ['קובץ', true],
              [' report-2026.pdf ', false],
              ['נשמר בארכיון', true],
            ],
          },
        ];
        let y = 760;
        for (const line of lines) {
          const rtlFont = use(line.font);
          const ltrFont = use('sans');
          // Visual order of an RTL paragraph: runs right to left.
          let x = A4[0] - 72;
          for (const [text, rtl] of line.runs) {
            const f = rtl ? rtlFont : ltrFont;
            const w = b.measure(f, 14, text, rtl);
            x -= w;
            b.text(p, f, 14, x, y, text, rtl);
          }
          p.truth.push(
            line.runs
              .map((r) => r[0])
              .join('')
              .replace(/ +/g, ' ')
              .trim(),
          );
          y -= 30;
        }
      }),
  };
}

function allScriptsSpec(): Spec {
  const langs = [...V1_LOCALES, ...V11_LOCALES];
  return {
    id: 'multilingual-all-scripts',
    file: 'multilingual/all-scripts.pdf',
    category: 'multilingual',
    generator: G,
    purposes: ['open', 'render', 'extract-text', 'ocr'],
    tags: ['multi-script', 'one-language-per-page', 'font-fallback'],
    description: `One page per language (${langs.join(', ')}), each with its own embedded font.`,
    lang: langs,
    script: [...new Set(langs.map((l) => LANG_INFO[l]?.script ?? ''))],
    expect: { opens: true, pages: langs.length },
    build: () =>
      pdf('multilingual-all-scripts', (b, rng, use) => {
        for (const lang of langs) {
          const li = LANG_INFO[lang];
          if (!li) continue;
          const p = b.addPage(...A4);
          b.flow(
            use(li.font),
            14,
            [
              (PASSAGES[lang] ?? []).slice(0, 3).join(li.cjk ? '' : ' '),
              ...langParagraphs(lang, rng, 2, 2),
            ],
            {
              startPage: p,
              rtl: li.rtl,
              cjk: li.cjk,
            },
          );
          // flow() may add a page if the text overflows; with this length it doesn't.
        }
      }),
  };
}

/**
 * CJK text in a non-embedded Adobe CJK font (STSong-Light / HeiseiMin-W3) with a UCS-2 CMap, as
 * older producers write it. Readers must substitute a font.
 */
function nonEmbeddedCjk(lang: 'zh-Hans' | 'ja'): Spec {
  const cfg =
    lang === 'zh-Hans'
      ? { base: 'STSong-Light', cmap: 'UniGB-UCS2-H', ordering: 'GB1', supplement: 4 }
      : { base: 'HeiseiMin-W3', cmap: 'UniJIS-UCS2-H', ordering: 'Japan1', supplement: 2 };
  const id = `multilingual-${lang.toLowerCase()}-non-embedded`;
  return {
    id,
    file: `multilingual/${lang}-non-embedded-font.pdf`,
    category: 'multilingual',
    generator: G,
    purposes: ['open', 'render', 'extract-text'],
    tags: ['cjk', 'non-embedded-font', 'predefined-cmap', 'font-substitution'],
    description: `${LANG_INFO[lang]?.name ?? lang} text in the non-embedded ${cfg.base} font with the ${cfg.cmap} CMap.`,
    lang: [lang],
    script: [LANG_INFO[lang]?.script ?? ''],
    expect: { opens: true, pages: 1 },
    build: () => {
      const doc = new PdfDoc();
      const pages = doc.alloc();
      const font = doc.add({
        Type: n('Font'),
        Subtype: n('Type0'),
        BaseFont: n(cfg.base),
        Encoding: n(cfg.cmap),
        DescendantFonts: [
          doc.add({
            Type: n('Font'),
            Subtype: n('CIDFontType0'),
            BaseFont: n(cfg.base),
            CIDSystemInfo: {
              Registry: bstr('Adobe'),
              Ordering: bstr(cfg.ordering),
              Supplement: cfg.supplement,
            },
            FontDescriptor: doc.add({
              Type: n('FontDescriptor'),
              FontName: n(cfg.base),
              Flags: 6,
              FontBBox: [-25, -254, 1000, 880],
              ItalicAngle: 0,
              Ascent: 880,
              Descent: -120,
              CapHeight: 880,
              StemV: 93,
            }),
            DW: 1000,
          }),
        ],
      });
      const lines = (PASSAGES[lang] ?? []).slice(0, 6);
      const ops = lines.map((l, i) => {
        const b = Buffer.alloc(l.length * 2);
        for (let k = 0; k < l.length; k++) b.writeUInt16BE(l.charCodeAt(k), k * 2);
        return `BT /F1 14 Tf 56 ${String(780 - i * 26)} Td <${b.toString('hex').toUpperCase()}> Tj ET`;
      });
      const content = doc.add(flateStream({}, utf8(ops.join('\n'))));
      const page = doc.add({
        Type: n('Page'),
        Parent: pages,
        MediaBox: [0, 0, ...A4],
        Resources: { Font: { F1: font } },
        Contents: content,
      });
      doc.set(pages, { Type: n('Pages'), Kids: [page], Count: 1 });
      const root = doc.add({ Type: n('Catalog'), Pages: pages, Lang: bstr(lang) });
      const bytes = doc.save({
        root,
        info: doc.add(info(`${cfg.base} sample`)),
        id: utf8(`${lang}-nonembedded`.padEnd(16, '0').slice(0, 16)),
      }).bytes;
      return { bytes, truth: { pages: [lines.join('\n')] }, pages: 1 };
    },
  };
}

export function multilingualSpecs(): Spec[] {
  return [
    ...[...V1_LOCALES, ...V11_LOCALES].map(langSpec),
    bidiSpec(),
    allScriptsSpec(),
    nonEmbeddedCjk('zh-Hans'),
    nonEmbeddedCjk('ja'),
  ];
}
