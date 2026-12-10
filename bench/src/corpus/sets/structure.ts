/** Document structure: outlines, links, annotations, attachments, labels, layers, actions, xref forms. */
import { A4, info, type DocBuilder, type Page } from '../../gen/doc.ts';
import type { Ref } from '../../gen/pdf.ts';
import { PdfDoc, Stream, bstr, flateStream, n, s, type Dict } from '../../gen/pdf.ts';
import { paragraphs } from '../../gen/text.ts';
import { utf8 } from '../../gen/util.ts';
import { xmpPacket, xmpStream } from '../../gen/xmp.ts';
import type { Spec } from '../types.ts';
import { gen, pdf } from './common.ts';

const G = gen('structure.ts');

/** N pages each with a big title, for structure tests. */
function titledPages(
  b: DocBuilder,
  use: Parameters<Parameters<typeof pdf>[1]>[2],
  count: number,
  prefix = 'Section',
) {
  const pages: Page[] = [];
  for (let i = 1; i <= count; i++) {
    const p = b.addPage(...A4);
    const t = `${prefix} ${String(i)}`;
    b.text(p, use('sans'), 20, 72, 760, t);
    p.truth.push(t);
    pages.push(p);
  }
  return pages;
}

function outline(b: DocBuilder, pages: Page[]) {
  // Nested outline: 3 chapters, each with 2 children; mixed destination types and a named dest.
  const root = b.doc.alloc();
  const dests: Dict = {};
  const chapters: Ref[] = [];
  const mk = (title: string, dest: unknown, parent: Ref): Ref => {
    const r = b.doc.alloc();
    b.doc.set(r, { Title: s(title), Parent: parent, Dest: dest as Dict });
    return r;
  };
  const destTypes = (p: Page, k: number) =>
    k === 0
      ? [p.ref, n('XYZ'), 72, 780, 1.5]
      : k === 1
        ? [p.ref, n('Fit')]
        : k === 2
          ? [p.ref, n('FitH'), 700]
          : [p.ref, n('FitR'), 50, 500, 300, 800];
  for (let c = 0; c < 3; c++) {
    const cref = b.doc.alloc();
    const kids: Ref[] = [];
    for (let k = 0; k < 2; k++) {
      const pg = pages[(c * 2 + k) % pages.length] as Page;
      kids.push(mk(`Chapter ${String(c + 1)}.${String(k + 1)}`, destTypes(pg, (c + k) % 4), cref));
    }
    kids.forEach((k, i) => {
      const d = b.doc.get(k) as Dict;
      if (i > 0) d['Prev'] = kids[i - 1];
      if (i < kids.length - 1) d['Next'] = kids[i + 1];
    });
    const named = `chapter-${String(c + 1)}`;
    dests[named] = [(pages[c] as Page).ref, n('XYZ'), null, null, 0];
    b.doc.set(cref, {
      Title: s(`Chapter ${String(c + 1)} (named destination)`),
      Parent: root,
      Dest: bstr(named),
      First: kids[0],
      Last: kids[kids.length - 1],
      Count: c === 0 ? 2 : -2,
    });
    chapters.push(cref);
  }
  chapters.forEach((c, i) => {
    const d = b.doc.get(c) as Dict;
    if (i > 0) d['Prev'] = chapters[i - 1];
    if (i < chapters.length - 1) d['Next'] = chapters[i + 1];
  });
  b.doc.set(root, { Type: n('Outlines'), First: chapters[0], Last: chapters[2], Count: 5 });
  b.catalog['Outlines'] = root;
  b.catalog['PageMode'] = n('UseOutlines');
  const names = Object.keys(dests).sort();
  b.catalog['Names'] = {
    Dests: b.doc.add({ Names: names.flatMap((k) => [bstr(k), dests[k] as Dict]) }),
  };
}

function annotations(b: DocBuilder, p: Page) {
  const ap = (w: number, h: number, ops: string) =>
    b.doc.add(
      flateStream({ Type: n('XObject'), Subtype: n('Form'), BBox: [0, 0, w, h] }, utf8(ops)),
    );
  const add = (d: Dict) => p.annots.push(b.doc.add({ Type: n('Annot'), P: p.ref, ...d }));
  add({
    Subtype: n('Text'),
    Rect: [72, 700, 92, 720],
    Contents: s('A sticky note (synthetic).'),
    Open: false,
    Name: n('Comment'),
  });
  add({
    Subtype: n('Highlight'),
    Rect: [70, 755, 300, 785],
    QuadPoints: [70, 785, 300, 785, 70, 755, 300, 755],
    C: [1, 1, 0],
    Contents: s('Highlighted heading'),
    AP: { N: ap(230, 30, '1 1 0 rg 0 0 230 30 re f') },
  });
  add({
    Subtype: n('Square'),
    Rect: [100, 500, 250, 600],
    C: [1, 0, 0],
    BS: { W: 2 },
    AP: { N: ap(150, 100, '1 0 0 RG 2 w 1 1 148 98 re S') },
  });
  add({
    Subtype: n('Ink'),
    Rect: [300, 500, 500, 600],
    InkList: [[310, 510, 350, 590, 400, 520, 490, 590]],
    C: [0, 0, 1],
    AP: { N: ap(200, 100, '0 0 1 RG 2 w 10 10 m 50 90 l 100 20 l 190 90 l S') },
  });
  add({
    Subtype: n('FreeText'),
    Rect: [72, 400, 400, 440],
    Contents: s('Free text annotation'),
    DA: bstr('/Helv 12 Tf 0 g'),
  });
  add({
    Subtype: n('Stamp'),
    Rect: [350, 650, 520, 700],
    Name: n('Draft'),
    Contents: s('Draft stamp'),
  });
  add({ Subtype: n('Line'), Rect: [72, 300, 500, 320], L: [72, 310, 500, 310], C: [0, 0.5, 0] });
  add({
    Subtype: n('Underline'),
    Rect: [70, 750, 300, 760],
    QuadPoints: [70, 760, 300, 760, 70, 750, 300, 750],
    C: [0, 0, 1],
  });
  add({
    Subtype: n('StrikeOut'),
    Rect: [70, 740, 300, 750],
    QuadPoints: [70, 750, 300, 750, 70, 740, 300, 740],
    C: [1, 0, 0],
  });
}

function attachment(b: DocBuilder, name: string, content: string, mime: string): Ref {
  const data = utf8(content);
  const ef = b.doc.add(
    flateStream(
      {
        Type: n('EmbeddedFile'),
        Subtype: n(mime),
        Params: { Size: data.length, ModDate: bstr('D:20261201000000Z') },
      },
      data,
    ),
  );
  return b.doc.add({
    Type: n('Filespec'),
    F: s(name),
    UF: s(name),
    EF: { F: ef },
    Desc: s('Synthetic attachment'),
  });
}

/** An object soup that is fine on disk but awkward: inherited attributes and content arrays. */
function inherited(): Uint8Array {
  const doc = new PdfDoc();
  const pages = doc.alloc();
  const font = doc.add({
    Type: n('Font'),
    Subtype: n('Type1'),
    BaseFont: n('Helvetica'),
    Encoding: n('WinAnsiEncoding'),
  });
  const c1 = doc.add(
    flateStream({}, utf8('BT /F1 18 Tf 72 760 Td (Resources inherited from the page tree) Tj ET')),
  );
  const c2a = doc.add(new Stream({}, utf8('BT /F1 18 Tf 72 760 Td (Content split ')));
  const c2b = doc.add(new Stream({}, utf8('across two streams) Tj ET')));
  const mid = doc.alloc();
  const p1 = doc.add({ Type: n('Page'), Parent: mid, Contents: c1 });
  const p2 = doc.add({ Type: n('Page'), Parent: mid, Contents: [c2a, c2b], Rotate: 90 });
  doc.set(mid, { Type: n('Pages'), Parent: pages, Kids: [p1, p2], Count: 2, Rotate: 0 });
  doc.set(pages, {
    Type: n('Pages'),
    Kids: [mid],
    Count: 2,
    MediaBox: [0, 0, 595.28, 841.89],
    Resources: { Font: { F1: font } },
  });
  const root = doc.add({ Type: n('Catalog'), Pages: pages });
  return doc.save({ root, info: doc.add(info('inherited')), id: utf8('inheritedinherit') }).bytes;
}

/** Two revisions: the second replaces page 1's content and adds a page and an annotation. */
function incremental(): { bytes: Uint8Array; pages: string[] } {
  const doc = new PdfDoc();
  const pages = doc.alloc();
  const font = doc.add({
    Type: n('Font'),
    Subtype: n('Type1'),
    BaseFont: n('Helvetica'),
    Encoding: n('WinAnsiEncoding'),
  });
  const c1 = doc.add(flateStream({}, utf8('BT /F1 18 Tf 72 760 Td (Revision one text) Tj ET')));
  const p1 = doc.add({
    Type: n('Page'),
    Parent: pages,
    MediaBox: [0, 0, 595.28, 841.89],
    Resources: { Font: { F1: font } },
    Contents: c1,
  });
  doc.set(pages, { Type: n('Pages'), Kids: [p1], Count: 1 });
  const root = doc.add({ Type: n('Catalog'), Pages: pages });
  const infoRef = doc.add(info('incremental update, revision 1'));
  const id = utf8('incrementalupdat');
  const r1 = doc.save({ root, info: infoRef, id });
  const c1b = doc.add(flateStream({}, utf8('BT /F1 18 Tf 72 760 Td (Revision two text) Tj ET')));
  const c2 = doc.add(
    flateStream({}, utf8('BT /F1 18 Tf 72 760 Td (Page added in revision two) Tj ET')),
  );
  const annot = doc.add({
    Type: n('Annot'),
    Subtype: n('Text'),
    Rect: [72, 700, 92, 720],
    Contents: s('Added in revision two'),
  });
  doc.set(p1, {
    Type: n('Page'),
    Parent: pages,
    MediaBox: [0, 0, 595.28, 841.89],
    Resources: { Font: { F1: font } },
    Contents: c1b,
    Annots: [annot],
  });
  const p2 = doc.add({
    Type: n('Page'),
    Parent: pages,
    MediaBox: [0, 0, 595.28, 841.89],
    Resources: { Font: { F1: font } },
    Contents: c2,
  });
  doc.set(pages, { Type: n('Pages'), Kids: [p1, p2], Count: 2 });
  doc.set(infoRef, info('incremental update, revision 2'));
  const r2 = doc.saveIncremental(
    r1,
    [p1.num, pages.num, infoRef.num, c1b.num, c2.num, annot.num, p2.num],
    {
      root,
      info: infoRef,
      id,
      id2: utf8('incrementalrev02'),
    },
  );
  return { bytes: r2.bytes, pages: ['Revision two text', 'Page added in revision two'] };
}

export function structureSpecs(): Spec[] {
  const base = { category: 'structure' as const, generator: G };
  return [
    {
      ...base,
      id: 'structure-outline-named-dests',
      file: 'structure/outline-named-dests.pdf',
      purposes: ['open', 'render', 'lossless'],
      tags: [
        'outline',
        'bookmarks',
        'named-destinations',
        'dest-xyz',
        'dest-fit',
        'dest-fith',
        'dest-fitr',
      ],
      description:
        'Six pages with a nested outline: XYZ (zoom 1.5), Fit, FitH and FitR destinations, and named destinations (preservation test for organize tools).',
      expect: { opens: true, pages: 6 },
      build: () =>
        pdf('structure-outline-named-dests', (b, _rng, use) => {
          outline(b, titledPages(b, use, 6));
        }),
    },
    {
      ...base,
      id: 'structure-links',
      file: 'structure/links.pdf',
      purposes: ['open', 'render', 'lossless', 'pdf-to-docx'],
      tags: ['link-annotation', 'uri-action', 'goto-action', 'internal-link'],
      description: 'Internal GoTo links between pages and URI links to reserved example domains.',
      expect: { opens: true, pages: 3 },
      build: () =>
        pdf('structure-links', (b, _rng, use) => {
          const pages = titledPages(b, use, 3, 'Linked page');
          pages.forEach((p, i) => {
            const target = pages[(i + 1) % pages.length] as Page;
            b.text(p, use('sans'), 12, 72, 700, 'Go to the next page');
            b.text(p, use('sans'), 12, 72, 660, 'https://www.example.org/anypdf-bench');
            p.truth.push('Go to the next page', 'https://www.example.org/anypdf-bench');
            p.annots.push(
              b.doc.add({
                Type: n('Annot'),
                Subtype: n('Link'),
                Rect: [70, 695, 200, 715],
                Border: [0, 0, 1],
                A: { S: n('GoTo'), D: [target.ref, n('Fit')] },
              }),
              b.doc.add({
                Type: n('Annot'),
                Subtype: n('Link'),
                Rect: [70, 655, 300, 675],
                Border: [0, 0, 0],
                A: { S: n('URI'), URI: bstr('https://www.example.org/anypdf-bench') },
              }),
            );
          });
        }),
    },
    {
      ...base,
      id: 'structure-annotations',
      file: 'structure/annotations.pdf',
      purposes: ['open', 'render', 'lossless'],
      tags: [
        'annotations',
        'text-note',
        'highlight',
        'square',
        'ink',
        'freetext',
        'stamp',
        'line',
        'underline',
        'strikeout',
        'appearance-streams',
      ],
      description:
        'Nine annotation types, some with appearance streams and some without (renderer must synthesise or skip).',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('structure-annotations', (b, _rng, use) => {
          const [p] = titledPages(b, use, 1, 'Annotated page');
          annotations(b, p as Page);
        }),
    },
    {
      ...base,
      id: 'structure-attachments',
      file: 'structure/attachments.pdf',
      purposes: ['open', 'lossless'],
      tags: ['embedded-files', 'file-attachment-annotation', 'portfolio-like'],
      description:
        'Document-level embedded files (CSV and XML, invented data) and a FileAttachment annotation.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('structure-attachments', (b, _rng, use) => {
          const [p] = titledPages(b, use, 1, 'Page with attachments');
          const csv = attachment(
            b,
            'inventory.csv',
            'item,boxes\nFolders,12\nLabels,40\n',
            'text/csv',
          );
          const xml = attachment(
            b,
            'notes.xml',
            '<?xml version="1.0"?><notes><note>Synthetic</note></notes>',
            'application/xml',
          );
          b.catalog['Names'] = {
            EmbeddedFiles: b.doc.add({ Names: [s('inventory.csv'), csv, s('notes.xml'), xml] }),
          };
          const fa = attachment(
            b,
            'readme.txt',
            'Attached through an annotation. Synthetic.',
            'text/plain',
          );
          (p as Page).annots.push(
            b.doc.add({
              Type: n('Annot'),
              Subtype: n('FileAttachment'),
              Rect: [72, 600, 92, 620],
              FS: fa,
              Name: n('Paperclip'),
              Contents: s('readme.txt'),
            }),
          );
        }),
    },
    {
      ...base,
      id: 'structure-page-labels',
      file: 'structure/page-labels.pdf',
      purposes: ['open', 'lossless'],
      tags: ['page-labels', 'roman-numerals', 'label-prefix'],
      description:
        'Page labels i-iii, then 1-4, then A-1, A-2 (preservation test for split and merge).',
      expect: { opens: true, pages: 9 },
      build: () =>
        pdf('structure-page-labels', (b, _rng, use) => {
          titledPages(b, use, 9, 'Physical page');
          b.catalog['PageLabels'] = {
            Nums: [0, { S: n('r') }, 3, { S: n('D') }, 7, { S: n('D'), P: s('A-') }],
          };
        }),
    },
    {
      ...base,
      id: 'structure-metadata-xmp',
      file: 'structure/metadata-xmp.pdf',
      purposes: ['open', 'lossless'],
      tags: ['info-dictionary', 'xmp', 'custom-metadata', 'unicode-metadata', 'viewer-preferences'],
      description:
        'Info dictionary with custom keys and Unicode values, an XMP packet, viewer preferences and page layout.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf(
          'structure-metadata-xmp',
          (b, _rng, use) => {
            titledPages(b, use, 1, 'Metadata test');
            b.catalog['Metadata'] = b.doc.add(
              xmpStream(xmpPacket({ title: 'Metadata test – ünïcödé – 元数据' })),
            );
            b.catalog['ViewerPreferences'] = {
              DisplayDocTitle: true,
              HideToolbar: false,
              FitWindow: true,
            };
            b.catalog['PageLayout'] = n('TwoColumnRight');
            b.catalog['Lang'] = s('en-GB');
          },
          {
            title: 'Metadata test – ünïcödé – 元数据',
          },
        ),
    },
    {
      ...base,
      id: 'structure-optional-content',
      file: 'structure/optional-content.pdf',
      purposes: ['open', 'render'],
      tags: ['optional-content', 'layers', 'ocg', 'hidden-layer'],
      description:
        'Two optional content groups (layers), one hidden by default; the hidden layer text must not render.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('structure-optional-content', (b, _rng, use) => {
          const p = b.addPage(...A4);
          const on = b.doc.add({ Type: n('OCG'), Name: s('Visible layer') });
          const off = b.doc.add({ Type: n('OCG'), Name: s('Hidden layer') });
          p.properties['oc1'] = on;
          p.properties['oc2'] = off;
          const f = use('sans');
          p.op('/OC /oc1 BDC');
          b.text(p, f, 18, 72, 760, 'Text in the visible layer');
          p.op('EMC', '/OC /oc2 BDC');
          b.text(p, f, 18, 72, 720, 'Text in the hidden layer');
          p.op('EMC');
          p.truth.push('Text in the visible layer');
          b.catalog['OCProperties'] = {
            OCGs: [on, off],
            D: { Order: [on, off], ON: [on], OFF: [off] },
          };
          return {
            notes:
              'The hidden-layer text exists in the content stream; renderers must not draw it.',
          };
        }),
    },
    {
      ...base,
      id: 'structure-javascript-actions',
      file: 'structure/javascript-actions.pdf',
      purposes: ['open', 'render'],
      tags: ['javascript', 'open-action', 'page-action', 'never-execute', 'adr-0006'],
      description:
        'OpenAction and page-open JavaScript (a harmless app.alert). AnyPDF must never run it (ADR-0006).',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('structure-javascript-actions', (b, _rng, use) => {
          const [p] = titledPages(b, use, 1, 'This file contains JavaScript that must not run');
          b.catalog['OpenAction'] = {
            S: n('JavaScript'),
            JS: s("app.alert('AnyPDF benchmark: this script must never run');"),
          };
          (p as Page).dict['AA'] = { O: { S: n('JavaScript'), JS: s('var x = 1;') } };
          b.catalog['Names'] = {
            JavaScript: b.doc.add({
              Names: [s('docscript'), { S: n('JavaScript'), JS: s('this.print();') }],
            }),
          };
          return { notes: 'Pass if no script runs and the page renders.' };
        }),
    },
    {
      ...base,
      id: 'structure-launch-submit-actions',
      file: 'structure/launch-submit-actions.pdf',
      purposes: ['open', 'render'],
      tags: ['launch-action', 'submitform-action', 'gotor-action', 'never-execute'],
      description:
        'Link annotations with Launch, GoToR and SubmitForm actions to example.org. None may be followed automatically.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('structure-launch-submit-actions', (b, _rng, use) => {
          const [p] = titledPages(b, use, 1, 'Actions that must not run');
          const link = (y: number, A: Dict) =>
            (p as Page).annots.push(
              b.doc.add({ Type: n('Annot'), Subtype: n('Link'), Rect: [72, y, 300, y + 20], A }),
            );
          link(700, { S: n('Launch'), F: s('calc.exe') });
          link(660, { S: n('GoToR'), F: s('other.pdf'), D: [0, n('Fit')] });
          link(620, {
            S: n('SubmitForm'),
            F: { FS: n('URL'), F: s('https://www.example.org/submit') },
          });
        }),
    },
    {
      ...base,
      id: 'structure-object-streams',
      file: 'structure/object-streams.pdf',
      purposes: ['open', 'render', 'extract-text', 'compress'],
      tags: ['object-streams', 'xref-stream', 'pdf-1.5'],
      description:
        'Cross-reference stream and object streams (compressed object syntax), 4 pages of text.',
      lang: ['en'],
      expect: { opens: true, pdfVersion: '1.5' },
      build: () =>
        pdf(
          'structure-object-streams',
          (b, rng, use) => void b.flow(use('sans'), 11, paragraphs(rng, 20)),
          {
            version: '1.5',
            xref: 'stream',
            objectStreams: true,
          },
        ),
    },
    {
      ...base,
      id: 'structure-incremental-update',
      file: 'structure/incremental-update.pdf',
      purposes: ['open', 'render', 'extract-text', 'lossless'],
      tags: ['incremental-update', 'multiple-revisions', 'prev-xref'],
      description:
        'Two revisions: revision 2 replaces page 1 text, adds a page and an annotation. The current text is revision 2.',
      expect: { opens: true, pages: 2 },
      build: () => {
        const r = incremental();
        return { bytes: r.bytes, truth: { pages: r.pages }, pages: 2 };
      },
    },
    {
      ...base,
      id: 'structure-inherited-attributes',
      file: 'structure/inherited-attributes.pdf',
      purposes: ['open', 'render', 'lossless'],
      tags: [
        'inherited-mediabox',
        'inherited-resources',
        'inherited-rotate',
        'content-array',
        'nested-page-tree',
      ],
      description:
        'MediaBox, Resources and Rotate inherited from Pages nodes; a page whose content is an array of two streams split mid-operator.',
      expect: { opens: true, pages: 2 },
      build: () => ({
        bytes: inherited(),
        truth: {
          pages: ['Resources inherited from the page tree', 'Content split across two streams'],
        },
        pages: 2,
      }),
    },
  ];
}
