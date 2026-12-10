/**
 * Redaction corpus (P5-09 verifier, SEC-13 checker). Each file plants invented marker strings
 * (truth.secrets) in a different place. A correct redaction removes every marker from the
 * output; the checker must flag the files whose "redaction" only hides the text.
 */
import { renderScan } from '../scan.ts';
import { A4, info } from '../../gen/doc.ts';
import { PdfDoc, flateStream, n, s, bstr } from '../../gen/pdf.ts';
import { paragraph } from '../../gen/text.ts';
import { Rng, utf8 } from '../../gen/util.ts';
import { xmpPacket, xmpStream } from '../../gen/xmp.ts';
import type { Spec } from '../types.ts';
import { gen, pdf } from './common.ts';
import { placeScan } from './scanned.ts';

const G = gen('redaction.ts');
const SECRET = (k: string) => `SECRET-MARKER-${k}`;

const base = {
  category: 'redaction' as const,
  generator: G,
  purposes: ['redaction', 'extract-text'] as Spec['purposes'],
  lang: ['en'],
};

export function redactionSpecs(): Spec[] {
  return [
    {
      ...base,
      id: 'redaction-plain-text',
      file: 'redaction/plain-text.pdf',
      tags: ['redaction-target', 'text', 'multiple-occurrences'],
      description:
        'Body text containing three marker strings, one split across a line break. Redact all of them.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('redaction-plain-text', (b, rng, use) => {
          const paras = [
            `${paragraph(rng, 2)} Reference ${SECRET('A1')} is listed here.`,
            `${paragraph(rng, 2)} A second marker ${SECRET('A2')} follows. ${paragraph(rng, 1)}`,
            `The last one is ${SECRET('A3')}. ${paragraph(rng, 2)}`,
          ];
          b.flow(use('sans'), 11, paras);
          return { secrets: [SECRET('A1'), SECRET('A2'), SECRET('A3')] };
        }),
    },
    {
      ...base,
      id: 'redaction-fake-black-box',
      file: 'redaction/fake-black-box.pdf',
      tags: ['fake-redaction', 'black-box-over-text', 'leak', 'checker-must-flag'],
      description:
        'A black rectangle is drawn over the marker, but the text underneath is still extractable: the SEC-13 checker must flag it.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('redaction-fake-black-box', (b, rng, use) => {
          const p = b.addPage(...A4);
          b.flow(use('sans'), 11, [paragraph(rng, 3)], { startPage: p, top: 780 });
          const w = b.text(p, use('sans'), 12, 72, 600, SECRET('B1'));
          p.truth.push(SECRET('B1'));
          p.op(`0 g 70 596 ${String(Math.ceil(w) + 4)} 16 re f`);
          return { secrets: [SECRET('B1')], notes: 'Leak by design.' };
        }),
    },
    {
      ...base,
      id: 'redaction-hidden-text',
      file: 'redaction/hidden-text.pdf',
      tags: [
        'invisible-text',
        'white-text',
        'render-mode-3',
        'off-page-text',
        'leak',
        'checker-must-flag',
      ],
      description:
        'Markers in white text, in invisible text (render mode 3), and placed outside the crop box.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('redaction-hidden-text', (b, rng, use) => {
          const p = b.addPage(...A4, { CropBox: [0, 0, 595.28, 800] });
          b.flow(use('sans'), 11, [paragraph(rng, 3)], { startPage: p, top: 760 });
          p.op('1 g');
          b.text(p, use('sans'), 11, 72, 600, SECRET('C1'));
          p.op('0 g');
          b.text(p, use('sans'), 11, 72, 580, SECRET('C2'), false, 3);
          b.text(p, use('sans'), 11, 72, 820, SECRET('C3'));
          p.truth.push(SECRET('C1'), SECRET('C2'), SECRET('C3'));
          return { secrets: [SECRET('C1'), SECRET('C2'), SECRET('C3')] };
        }),
    },
    {
      ...base,
      id: 'redaction-metadata-annotations',
      file: 'redaction/metadata-annotations.pdf',
      purposes: ['redaction'],
      tags: [
        'metadata-leak',
        'xmp',
        'info',
        'annotation-contents',
        'form-field-value',
        'bookmark-title',
      ],
      description:
        'Markers only outside the page content: Info Keywords, XMP description, a note annotation, a form field value and a bookmark title.',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf(
          'redaction-metadata-annotations',
          (b, rng, use) => {
            const p = b.addPage(...A4);
            b.flow(use('sans'), 11, [paragraph(rng, 3)], { startPage: p, top: 780 });
            b.catalog['Metadata'] = b.doc.add(
              xmpStream(
                xmpPacket({
                  title: 'redaction-metadata-annotations',
                  description: `Notes: ${SECRET('D2')}`,
                }),
              ),
            );
            p.annots.push(
              b.doc.add({
                Type: n('Annot'),
                Subtype: n('Text'),
                Rect: [72, 500, 92, 520],
                Contents: s(`Reviewer note ${SECRET('D3')}`),
              }),
            );
            const field = b.doc.add({
              Type: n('Annot'),
              Subtype: n('Widget'),
              FT: n('Tx'),
              T: s('ref'),
              V: s(SECRET('D4')),
              Rect: [72, 450, 300, 470],
              P: p.ref,
              DA: bstr('/Helv 10 Tf 0 g'),
            });
            p.annots.push(field);
            b.catalog['AcroForm'] = {
              Fields: [field],
              NeedAppearances: true,
              DR: {
                Font: {
                  Helv: b.doc.add({
                    Type: n('Font'),
                    Subtype: n('Type1'),
                    BaseFont: n('Helvetica'),
                  }),
                },
              },
            };
            const out = b.doc.alloc();
            const item = b.doc.add({
              Title: s(`Chapter ${SECRET('D5')}`),
              Parent: out,
              Dest: [p.ref, n('Fit')],
            });
            b.doc.set(out, { Type: n('Outlines'), First: item, Last: item, Count: 1 });
            b.catalog['Outlines'] = out;
            return {
              secrets: [SECRET('D1'), SECRET('D2'), SECRET('D3'), SECRET('D4'), SECRET('D5')],
            };
          },
          {
            title: 'redaction-metadata-annotations',
            infoExtra: { Keywords: s(`archive, ${SECRET('D1')}`) },
          },
        ),
    },
    {
      ...base,
      id: 'redaction-earlier-revision',
      file: 'redaction/earlier-revision.pdf',
      tags: ['incremental-update', 'previous-revision-leak', 'checker-must-flag'],
      description:
        'Revision 1 contains the marker; revision 2 replaces the page text. The old object is still in the file.',
      expect: { opens: true, pages: 1 },
      build: () => {
        const doc = new PdfDoc();
        const pages = doc.alloc();
        const font = doc.add({
          Type: n('Font'),
          Subtype: n('Type1'),
          BaseFont: n('Helvetica'),
          Encoding: n('WinAnsiEncoding'),
        });
        const c1 = doc.add(
          flateStream({}, utf8(`BT /F1 14 Tf 72 760 Td (Draft with ${SECRET('E1')}) Tj ET`)),
        );
        const page = doc.add({
          Type: n('Page'),
          Parent: pages,
          MediaBox: [0, 0, ...A4],
          Resources: { Font: { F1: font } },
          Contents: c1,
        });
        doc.set(pages, { Type: n('Pages'), Kids: [page], Count: 1 });
        const root = doc.add({ Type: n('Catalog'), Pages: pages });
        const id = utf8('redaction-rev-01');
        const r1 = doc.save({ root, info: doc.add(info('earlier revision')), id });
        const c2 = doc.add(
          flateStream({}, utf8('BT /F1 14 Tf 72 760 Td (Final text without the marker) Tj ET')),
        );
        doc.set(page, {
          Type: n('Page'),
          Parent: pages,
          MediaBox: [0, 0, ...A4],
          Resources: { Font: { F1: font } },
          Contents: c2,
        });
        const r2 = doc.saveIncremental(r1, [page.num, c2.num], { root, id });
        return {
          bytes: r2.bytes,
          truth: { pages: ['Final text without the marker'], secrets: [SECRET('E1')] },
          pages: 1,
        };
      },
    },
    {
      ...base,
      id: 'redaction-attachment',
      file: 'redaction/attachment.pdf',
      purposes: ['redaction'],
      tags: ['embedded-file-leak'],
      description: 'The marker is only inside an embedded file (CSV attachment).',
      expect: { opens: true, pages: 1 },
      build: () =>
        pdf('redaction-attachment', (b, rng, use) => {
          b.flow(use('sans'), 11, [paragraph(rng, 2)]);
          const data = utf8(`id,note\n1,${SECRET('F1')}\n`);
          const ef = b.doc.add(
            flateStream(
              { Type: n('EmbeddedFile'), Subtype: n('text/csv'), Params: { Size: data.length } },
              data,
            ),
          );
          const fs = b.doc.add({
            Type: n('Filespec'),
            F: s('data.csv'),
            UF: s('data.csv'),
            EF: { F: ef },
          });
          b.catalog['Names'] = { EmbeddedFiles: b.doc.add({ Names: [s('data.csv'), fs] }) };
          return { secrets: [SECRET('F1')] };
        }),
    },
    {
      ...base,
      id: 'redaction-text-in-image',
      file: 'redaction/text-in-image.pdf',
      browser: true,
      purposes: ['redaction', 'ocr'],
      tags: ['image-text', 'raster-redaction', 'ocr-needed'],
      description:
        'The marker is only in a raster image of text (a scan): redaction must find it with OCR and remove the pixels.',
      expect: { opens: true, pages: 1 },
      build: async (ctx) => {
        const br = await ctx.browser();
        const rng = new Rng('redaction-text-in-image');
        const scan = await renderScan(
          br,
          {
            font: 'sans',
            lang: 'en',
            rtl: false,
            cjk: false,
            title: 'Scanned letter',
            paragraphs: [
              paragraph(rng, 2),
              `Account marker ${SECRET('G1')} appears in this scan.`,
              paragraph(rng, 2),
            ],
          },
          { dpi: 200, out: 'jpeg-gray', quality: 0.8, seed: 11 },
        );
        return pdf('redaction-text-in-image', (b) => {
          placeScan(b, scan, 200);
          return { secrets: [SECRET('G1')], words: [scan.words] };
        });
      },
    },
  ];
}
