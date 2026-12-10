/**
 * Tagged PDFs and PDF/A candidates. The PDF/A files are *intended* to conform (embedded fonts,
 * ICC output intent, XMP identification, matching Info/XMP); they have not been checked with
 * veraPDF yet (P0-03 / P10-03), so the manifest says "candidate". One file claims PDF/A but
 * breaks a rule on purpose (negative control).
 */
import { A4, type DocBuilder, type FontHandle, type Page } from '../../gen/doc.ts';
import { srgbLikeProfile } from '../../gen/icc.ts';
import type { Ref } from '../../gen/pdf.ts';
import { flateStream, n, s, bstr, fmtNum, type Dict } from '../../gen/pdf.ts';
import { paragraph } from '../../gen/text.ts';
import { utf8, type Rng } from '../../gen/util.ts';
import { xmpPacket, xmpStream } from '../../gen/xmp.ts';
import type { Spec } from '../types.ts';
import { gen, pdf } from './common.ts';

const G = gen('tagged.ts');

/** Builds a tagged page: H1, two P, a list, a table and a figure with alt text. */
function taggedContent(b: DocBuilder, rng: Rng, f: FontHandle, fb: FontHandle) {
  const p = b.addPage(...A4, { StructParents: 0, Tabs: n('S') });
  const docElem = b.doc.alloc();
  const kids: Ref[] = [];
  const parentTree: Ref[] = [];
  let mcid = 0;
  const elem = (type: string, parent: Ref, extra: Dict = {}): Ref => {
    const r = b.doc.alloc();
    b.doc.set(r, { Type: n('StructElem'), S: n(type), P: parent, Pg: p.ref, K: [], ...extra });
    return r;
  };
  const kidsOf = (r: Ref) => (b.doc.get(r) as Dict)['K'] as (number | Ref)[];
  const mark = (r: Ref, tag: string, draw: () => void) => {
    p.op(`/${tag} <</MCID ${String(mcid)}>> BDC`);
    draw();
    p.op('EMC');
    kidsOf(r).push(mcid);
    parentTree[mcid] = r;
    mcid++;
  };
  let y = 780;
  const line = (
    r: Ref,
    tag: string,
    font: FontHandle,
    size: number,
    x: number,
    t: string,
    gap: number,
  ) => {
    mark(r, tag, () => b.text(p, font, size, x, y, t));
    p.truth.push(t);
    y -= gap;
  };
  const h1 = elem('H1', docElem);
  kids.push(h1);
  line(h1, 'H1', fb, 22, 56, 'Tagged document sample', 34);
  for (let i = 0; i < 2; i++) {
    const para = elem('P', docElem);
    kids.push(para);
    for (const l of b.breakLines(f, 11, paragraph(rng, 3), 480, false, false))
      line(para, 'P', f, 11, 56, l, 16);
    y -= 8;
  }
  const list = elem('L', docElem, { A: { O: n('List'), ListNumbering: n('Disc') } });
  kids.push(list);
  for (const item of ['First list item', 'Second list item', 'Third list item']) {
    const li = elem('LI', list);
    kidsOf(list).push(li);
    const lbl = elem('Lbl', li);
    const body = elem('LBody', li);
    kidsOf(li).push(lbl, body);
    mark(lbl, 'Lbl', () => b.text(p, f, 11, 64, y, '•'));
    mark(body, 'LBody', () => b.text(p, f, 11, 78, y, item));
    p.truth.push(`• ${item}`);
    y -= 16;
  }
  y -= 10;
  const table = elem('Table', docElem);
  kids.push(table);
  const rows = [
    ['Item', 'Boxes'],
    ['Folders', '12'],
    ['Labels', '40'],
  ];
  rows.forEach((row, ri) => {
    const tr = elem('TR', table);
    kidsOf(table).push(tr);
    row.forEach((cell, ci) => {
      const td = elem(
        ri === 0 ? 'TH' : 'TD',
        tr,
        ri === 0 ? { A: { O: n('Table'), Scope: n('Column') } } : {},
      );
      kidsOf(tr).push(td);
      mark(td, ri === 0 ? 'TH' : 'TD', () =>
        b.text(p, ri === 0 ? fb : f, 11, 64 + ci * 120, y, cell),
      );
    });
    p.truth.push(row.join(' '));
    y -= 18;
  });
  y -= 20;
  const fig = elem('Figure', docElem, {
    Alt: s('A grey square next to a black circle (decorative test figure).'),
  });
  kids.push(fig);
  mark(fig, 'Figure', () => {
    p.op(`0.6 g 64 ${fmtNum(y - 80)} 80 80 re f`);
    p.op(
      `0 g 200 ${fmtNum(y - 40)} m 200 ${fmtNum(y - 18)} 218 ${fmtNum(y)} 240 ${fmtNum(y)} c 262 ${fmtNum(y)} 280 ${fmtNum(y - 18)} 280 ${fmtNum(y - 40)} c 280 ${fmtNum(y - 62)} 262 ${fmtNum(y - 80)} 240 ${fmtNum(y - 80)} c 218 ${fmtNum(y - 80)} 200 ${fmtNum(y - 62)} 200 ${fmtNum(y - 40)} c f`,
    );
  });
  p.op('/Artifact <</Type /Pagination /Subtype /Footer>> BDC');
  b.text(p, f, 9, 290, 30, '1');
  p.op('EMC');
  const root = b.doc.alloc();
  b.doc.set(docElem, { Type: n('StructElem'), S: n('Document'), P: root, K: kids });
  b.doc.set(root, {
    Type: n('StructTreeRoot'),
    K: [docElem],
    ParentTree: b.doc.add({ Nums: [0, parentTree] }),
    ParentTreeNextKey: 1,
    RoleMap: {},
  });
  b.catalog['StructTreeRoot'] = root;
  b.catalog['MarkInfo'] = { Marked: true };
  b.catalog['Lang'] = bstr('en-GB');
  b.catalog['ViewerPreferences'] = { DisplayDocTitle: true };
  return p;
}

function outputIntent(b: DocBuilder): Dict {
  const icc = b.doc.add(flateStream({ N: 3 }, srgbLikeProfile()));
  return {
    Type: n('OutputIntent'),
    S: n('GTS_PDFA1'),
    OutputConditionIdentifier: s('Custom'),
    Info: s('AnyPDF synthetic sRGB-like (gamma 2.2)'),
    DestOutputProfile: icc,
  };
}

interface PdfaCase {
  id: string;
  part: number;
  conformance: string;
  version: string;
  tagged?: boolean;
  attachment?: boolean;
  nonEmbeddedFont?: boolean;
  pdfua?: boolean;
  description: string;
  tags: string[];
}

const PDFA: PdfaCase[] = [
  {
    id: 'pdfa-1b-candidate',
    part: 1,
    conformance: 'B',
    version: '1.4',
    description:
      'Intended PDF/A-1b: PDF 1.4, embedded font subsets with CIDSet, ICC output intent, XMP, no transparency.',
    tags: ['pdfa', 'pdfa-1b'],
  },
  {
    id: 'pdfa-2b-candidate',
    part: 2,
    conformance: 'B',
    version: '1.7',
    description: 'Intended PDF/A-2b.',
    tags: ['pdfa', 'pdfa-2b'],
  },
  {
    id: 'pdfa-2u-candidate',
    part: 2,
    conformance: 'U',
    version: '1.7',
    description: 'Intended PDF/A-2u (every glyph has a Unicode mapping).',
    tags: ['pdfa', 'pdfa-2u'],
  },
  {
    id: 'pdfa-2a-tagged-candidate',
    part: 2,
    conformance: 'A',
    version: '1.7',
    tagged: true,
    description: 'Intended PDF/A-2a: tagged structure, language, alt text.',
    tags: ['pdfa', 'pdfa-2a', 'tagged'],
  },
  {
    id: 'pdfa-3b-attachment-candidate',
    part: 3,
    conformance: 'B',
    version: '1.7',
    attachment: true,
    description:
      'Intended PDF/A-3b with an associated XML file (AFRelationship /Data), as hybrid e-invoices use. The XML is invented.',
    tags: ['pdfa', 'pdfa-3b', 'associated-file', 'e-invoice-like'],
  },
  {
    id: 'pdfa-claim-non-embedded-font',
    part: 2,
    conformance: 'B',
    version: '1.7',
    nonEmbeddedFont: true,
    description:
      'Claims PDF/A-2b in XMP but uses a non-embedded Helvetica: a validator must fail it (negative control).',
    tags: ['pdfa', 'pdfa-claim-invalid', 'negative-control', 'non-embedded-font'],
  },
  {
    id: 'pdfua-1-tagged',
    part: 0,
    conformance: '',
    version: '1.7',
    tagged: true,
    pdfua: true,
    description:
      'Tagged document claiming PDF/UA-1 (title displayed, language, structure, alt text). Not checked with a PDF/UA validator yet.',
    tags: ['tagged', 'pdfua'],
  },
];

export function taggedSpecs(): Spec[] {
  const specs: Spec[] = [
    {
      id: 'tagged-structure-basic',
      file: 'tagged-pdfa/tagged-basic.pdf',
      category: 'tagged-pdfa',
      generator: G,
      purposes: ['accessibility', 'extract-text', 'pdf-to-docx', 'lossless'],
      tags: [
        'tagged',
        'struct-tree',
        'headings',
        'list',
        'table-tags',
        'figure-alt',
        'artifact',
        'lang',
      ],
      description:
        'A tagged page: H1, paragraphs, a list (L/LI/Lbl/LBody), a table (TH/TD), a figure with alt text and a footer artifact.',
      lang: ['en'],
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf(
          'tagged-structure-basic',
          (b, rng, use) => void taggedContent(b, rng, use('sans'), use('serif')),
          { title: 'Tagged document sample' },
        ),
    },
  ];
  for (const c of PDFA) {
    specs.push({
      id: `tagged-${c.id}`,
      file: `tagged-pdfa/${c.id}.pdf`,
      category: 'tagged-pdfa',
      generator: G,
      purposes: c.pdfua
        ? ['accessibility', 'render']
        : ['pdfa', 'render', ...(c.tagged ? (['accessibility'] as const) : [])],
      tags: c.tags,
      description: `${c.description} Not yet validated with veraPDF.`,
      lang: ['en'],
      expect: { opens: true, pdfVersion: c.version },
      build: () => {
        const title = `PDF/A sample ${c.id}`;
        return pdf(
          `tagged-${c.id}`,
          (b, rng, use) => {
            if (c.tagged) taggedContent(b, rng, use('sans'), use('serif'));
            else if (c.nonEmbeddedFont) {
              const p: Page = b.addPage(...A4);
              const helv = b.standard('Helvetica');
              b.text(p, helv, 14, 72, 760, 'This text uses a non-embedded font.');
              p.truth.push('This text uses a non-embedded font.');
            } else {
              b.flow(use('sans'), 11, [paragraph(rng, 5), paragraph(rng, 5)]);
            }
            b.catalog['OutputIntents'] = [b.doc.add(outputIntent(b))];
            const pdfa = c.part ? { part: c.part, conformance: c.conformance } : undefined;
            b.catalog['Metadata'] = b.doc.add(
              xmpStream(
                xmpPacket({ title, ...(pdfa ? { pdfa } : {}), ...(c.pdfua ? { pdfua: 1 } : {}) }),
              ),
            );
            if (c.attachment) {
              const xml = utf8(
                '<?xml version="1.0" encoding="UTF-8"?>\n<invoice><id>TEST-0001</id><seller>Example Paper Co. (fictional)</seller><total currency="EUR">0.00</total></invoice>\n',
              );
              const ef = b.doc.add(
                flateStream(
                  {
                    Type: n('EmbeddedFile'),
                    Subtype: n('text/xml'),
                    Params: { Size: xml.length, ModDate: bstr('D:20261201000000Z') },
                  },
                  xml,
                ),
              );
              const spec = b.doc.add({
                Type: n('Filespec'),
                F: s('invoice.xml'),
                UF: s('invoice.xml'),
                EF: { F: ef, UF: ef },
                Desc: s('Invented invoice data'),
                AFRelationship: n('Data'),
              });
              b.catalog['AF'] = [spec];
              b.catalog['Names'] = {
                EmbeddedFiles: b.doc.add({ Names: [s('invoice.xml'), spec] }),
              };
            }
            if (!c.tagged) b.catalog['Lang'] = bstr('en-GB');
          },
          { title, version: c.version },
        );
      },
    });
  }
  return specs;
}
