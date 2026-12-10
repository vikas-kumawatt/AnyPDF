/**
 * Plain-text and markup inputs for "anything → PDF": text encodings, code, Markdown, HTML, CSV,
 * JSON, XML, RTF, e-mail and EPUB. All content is invented; addresses use example.org.
 */
import {
  FAKE_PERSON,
  LANG_INFO,
  langParagraphs,
  paragraph,
  paragraphs,
  tableData,
} from '../../gen/text.ts';
import { Rng, utf8 } from '../../gen/util.ts';
import { zip } from '../../gen/zip.ts';
import type { Built, Spec } from '../types.ts';
import { gen } from './common.ts';

const G = gen('other-inputs.ts');

function spec(
  id: string,
  ext: string,
  description: string,
  tags: string[],
  make: (rng: Rng) => { bytes: Uint8Array; text: string; notes?: string },
  lang = ['en'],
): Spec {
  return {
    id,
    file: `other-inputs/${id.replace(/^in-/, '')}.${ext}`,
    category: 'other-inputs',
    purposes: ['office-to-pdf'],
    tags: [ext, ...tags],
    description,
    lang,
    script: lang.map((l) => LANG_INFO[l]?.script ?? 'Latn'),
    generator: G,
    expect: { opens: true },
    build: (): Built => {
      const m = make(new Rng(id));
      return { bytes: m.bytes, truth: { pages: [m.text], ...(m.notes ? { notes: m.notes } : {}) } };
    },
  };
}

const t = (text: string) => ({ bytes: utf8(text), text });

function utf16le(s: string): Uint8Array {
  const out = new Uint8Array(2 + s.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out[2 + i * 2] = c & 255;
    out[3 + i * 2] = c >> 8;
  }
  return out;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** RTF escapes non-ASCII as \uN? (signed 16-bit). */
const rtfText = (s: string) =>
  Array.from(s)
    .map((ch) => {
      const c = ch.charCodeAt(0);
      if (ch === '\\' || ch === '{' || ch === '}') return `\\${ch}`;
      return c < 128 ? ch : `\\u${String(c > 32767 ? c - 65536 : c)}?`;
    })
    .join('');

function epub(rng: Rng): { bytes: Uint8Array; text: string } {
  const chapters = [1, 2, 3].map((i) => ({
    title: `Chapter ${String(i)}`,
    paras: paragraphs(rng, 4),
  }));
  const xhtml = (c: { title: string; paras: string[] }) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en" lang="en"><head><title>${c.title}</title></head><body><h1>${c.title}</h1>${c.paras.map((p) => `<p>${esc(p)}</p>`).join('')}</body></html>`;
  const opf = `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:uuid:00000000-0000-4000-8000-000000000007</dc:identifier><dc:title>Archive stories (fictional)</dc:title><dc:language>en</dc:language><dc:creator>AnyPDF benchmark generator</dc:creator><meta property="dcterms:modified">2026-12-01T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${chapters.map((_, i) => `<item id="c${String(i + 1)}" href="c${String(i + 1)}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${chapters.map((_, i) => `<itemref idref="c${String(i + 1)}"/>`).join('')}</spine></package>`;
  const nav = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${chapters.map((c, i) => `<li><a href="c${String(i + 1)}.xhtml">${c.title}</a></li>`).join('')}</ol></nav></body></html>`;
  const bytes = zip([
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    {
      name: 'META-INF/container.xml',
      data: '<?xml version="1.0"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    },
    { name: 'OEBPS/content.opf', data: opf },
    { name: 'OEBPS/nav.xhtml', data: nav },
    ...chapters.map((c, i) => ({ name: `OEBPS/c${String(i + 1)}.xhtml`, data: xhtml(c) })),
  ]);
  return { bytes, text: chapters.map((c) => [c.title, ...c.paras].join('\n')).join('\n') };
}

export function otherInputsSpecs(): Spec[] {
  return [
    spec(
      'in-text-utf8',
      'txt',
      'UTF-8 text with long lines, tabs and a few accented letters.',
      ['utf-8', 'plain-text'],
      (rng) =>
        t(`Archive notes\n\n${paragraphs(rng, 6).join('\n\n')}\n\nCafé\tcrème\tnaïve\tcoöperate\n`),
    ),
    spec(
      'in-text-utf16',
      'txt',
      'UTF-16LE text with a BOM, mixing English, Russian and Chinese.',
      ['utf-16', 'bom', 'plain-text'],
      (rng) => {
        const s =
          [
            paragraph(rng, 2),
            ...langParagraphs('ru', rng, 1),
            ...langParagraphs('zh-Hans', rng, 1),
          ].join('\r\n\r\n') + '\r\n';
        return { bytes: utf16le(s), text: s.replace(/\r\n/g, '\n') };
      },
      ['en', 'ru', 'zh-Hans'],
    ),
    spec(
      'in-log',
      'log',
      'Application log, 400 lines of fixed-width timestamps and levels (monospace input).',
      ['log', 'monospace'],
      (rng) => {
        const lines = Array.from({ length: 400 }, (_, i) => {
          const s = String(i % 60).padStart(2, '0');
          return `2026-12-01T10:${String(Math.floor(i / 60)).padStart(2, '0')}:${s}Z ${rng.pick(['INFO ', 'WARN ', 'DEBUG', 'ERROR'])} worker-${String(rng.int(1, 4))} ${paragraph(rng, 1)}`;
        });
        return t(lines.join('\n') + '\n');
      },
    ),
    spec(
      'in-source-ts',
      'ts',
      'TypeScript source file (code with indentation and long lines).',
      ['source-code', 'monospace'],
      () =>
        t(
          `/** Fictional example module for the benchmark corpus. */\nexport interface Box {\n  code: string;\n  shelf: number;\n  pages: number;\n}\n\nexport function totalPages(boxes: readonly Box[]): number {\n  return boxes.reduce((sum, b) => sum + b.pages, 0);\n}\n\nexport function byShelf(boxes: readonly Box[]): Map<number, Box[]> {\n  const out = new Map<number, Box[]>();\n  for (const b of boxes) {\n    const list = out.get(b.shelf) ?? [];\n    list.push(b);\n    out.set(b.shelf, list);\n  }\n  return out;\n}\n\nconst veryLongLine = 'This line is intentionally long so that a converter must either wrap it or let it run past the right margin of the page';\nexport default veryLongLine;\n`,
        ),
    ),
    spec(
      'in-markdown',
      'md',
      'Markdown with headings, lists, a table, code and a link.',
      ['markdown'],
      (rng) => {
        const tbl = tableData(rng, 3, 3);
        const md = `# Archive guide\n\n${paragraph(rng)}\n\n## Steps\n\n1. Open the request form\n2. Fill in the box codes\n   - one line per box\n3. File the form\n\n## Counts\n\n| ${(tbl[0] ?? []).join(' | ')} |\n| --- | --- | --- |\n${tbl
          .slice(1)
          .map((r) => `| ${r.join(' | ')} |`)
          .join(
            '\n',
          )}\n\n\`\`\`sh\nls -l boxes/\n\`\`\`\n\nSee [the example site](https://example.org/).\n`;
        return t(md);
      },
    ),
    spec(
      'in-html',
      'html',
      'HTML page with CSS, a table and a list (HTML → PDF).',
      ['html', 'css'],
      (rng) => {
        const tbl = tableData(rng, 4, 4);
        const ps = paragraphs(rng, 3);
        const html = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Archive page</title><style>body{font-family:sans-serif;margin:2em}table{border-collapse:collapse}td,th{border:1px solid #444;padding:4px}</style></head><body><h1>Archive page</h1>${ps.map((p) => `<p>${p}</p>`).join('')}<ul><li>First item</li><li>Second item</li></ul><table>${tbl.map((r, i) => `<tr>${r.map((c) => (i === 0 ? `<th>${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`).join('')}</table></body></html>\n`;
        return {
          bytes: utf8(html),
          text: [
            'Archive page',
            ...ps,
            'First item',
            'Second item',
            ...tbl.map((r) => r.join(' ')),
          ].join('\n'),
        };
      },
    ),
    spec(
      'in-csv',
      'csv',
      'CSV with a header, quoted fields containing commas, and 50 rows.',
      ['csv', 'tabular'],
      (rng) => {
        const rows = tableData(rng, 50, 6).map((r, i) =>
          i === 0 ? [...r, 'Comment'] : [...r, '"Moved, then counted"'],
        );
        return t(rows.map((r) => r.join(',')).join('\n') + '\n');
      },
    ),
    spec(
      'in-json',
      'json',
      'Pretty-printed JSON with nested objects and arrays.',
      ['json'],
      (rng) => {
        const data = {
          title: 'Archive inventory (fictional)',
          contact: FAKE_PERSON.email,
          sites: ['North', 'South'].map((s) => ({
            site: s,
            boxes: Array.from({ length: 5 }, () => ({
              code: `X-${String(rng.int(100, 999))}`,
              pages: rng.int(10, 900),
            })),
          })),
        };
        return t(JSON.stringify(data, null, 2) + '\n');
      },
    ),
    spec(
      'in-xml',
      'xml',
      'XML document with a processing instruction, attributes and CDATA.',
      ['xml'],
      (rng) => {
        const boxes = Array.from(
          { length: 8 },
          () =>
            `  <box code="X-${String(rng.int(100, 999))}" pages="${String(rng.int(10, 900))}"><note><![CDATA[${paragraph(rng, 1)}]]></note></box>`,
        );
        return t(
          `<?xml version="1.0" encoding="UTF-8"?>\n<inventory site="North">\n${boxes.join('\n')}\n</inventory>\n`,
        );
      },
    ),
    spec(
      'in-rtf',
      'rtf',
      'RTF with bold, italic, a font table and Unicode escapes.',
      ['rtf'],
      (rng) => {
        const p = paragraphs(rng, 3);
        const body = `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Noto Sans;}}\\f0\\fs22 {\\b Archive notes}\\par ${p.map((x) => rtfText(x)).join('\\par ')}\\par {\\i ${rtfText('Café — naïve — 文档')}}\\par}\n`;
        return {
          bytes: utf8(body),
          text: ['Archive notes', ...p, 'Café — naïve — 文档'].join('\n'),
        };
      },
    ),
    spec(
      'in-eml',
      'eml',
      'MIME e-mail (multipart/alternative, quoted-printable) between example.org addresses.',
      ['email', 'mime'],
      (rng) => {
        const p = paragraph(rng, 2);
        const eml = [
          `From: ${FAKE_PERSON.name} <${FAKE_PERSON.email}>`,
          'To: Sample Person B <sample.person.b@example.org>',
          'Subject: Archive boxes (test message)',
          'Date: Tue, 01 Dec 2026 10:00:00 +0000',
          'Message-ID: <bench-0001@example.org>',
          'MIME-Version: 1.0',
          'Content-Type: multipart/alternative; boundary="b1"',
          '',
          '--b1',
          'Content-Type: text/plain; charset=utf-8',
          'Content-Transfer-Encoding: quoted-printable',
          '',
          `Hello,=0A${p} Caf=C3=A9 opens at nine.`,
          '',
          '--b1',
          'Content-Type: text/html; charset=utf-8',
          '',
          `<p>Hello,</p><p>${p} Café opens at nine.</p>`,
          '--b1--',
          '',
        ].join('\r\n');
        return {
          bytes: utf8(eml),
          text: `Archive boxes (test message)\nHello,\n${p} Café opens at nine.`,
          notes: 'Addresses are RFC 2606 example.org; the person names are invented placeholders.',
        };
      },
    ),
    spec(
      'in-epub',
      'epub',
      'EPUB 3 with three chapters and a navigation document.',
      ['epub', 'ebook'],
      (rng) => epub(rng),
    ),
  ];
}
