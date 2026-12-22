import { PdfDoc, Stream, n } from '../../bench/src/gen/pdf.ts';

/**
 * A synthetic one-page PDF for batch tests (P1-22): a heading with its label and, when `imageBytes`
 * is set, an uncompressed grey image of about that many bytes drawn on the page (so the tool keeps
 * it and the output is as large as the input). Written with the benchmark corpus's own PDF writer
 * (`bench/src/gen/pdf.ts`); no personal data, the same bytes for the same arguments.
 */
export function syntheticPdf(label: string, imageBytes = 0): Uint8Array {
  const doc = new PdfDoc();
  const pages = doc.alloc();
  const font = doc.add({ Type: n('Font'), Subtype: n('Type1'), BaseFont: n('Helvetica') });
  const ops = [`BT /F1 18 Tf 72 780 Td (Batch test file ${label}) Tj ET`];
  const resources: Record<string, Record<string, ReturnType<PdfDoc['add']>>> = {
    Font: { F1: font },
  };
  if (imageBytes > 0) {
    const width = 1024;
    const height = Math.max(1, Math.round(imageBytes / width));
    const samples = new Uint8Array(width * height);
    for (let i = 0; i < samples.length; i++) samples[i] = (i * 31 + (i >> 10) * 7) % 251;
    const image = doc.add(
      new Stream(
        {
          Type: n('XObject'),
          Subtype: n('Image'),
          Width: width,
          Height: height,
          ColorSpace: n('DeviceGray'),
          BitsPerComponent: 8,
        },
        samples,
      ),
    );
    resources['XObject'] = { Im1: image };
    ops.push('q 451 0 0 600 72 72 cm /Im1 Do Q');
  }
  const content = doc.add(new Stream({}, new TextEncoder().encode(ops.join('\n'))));
  const page = doc.add({
    Type: n('Page'),
    Parent: pages,
    MediaBox: [0, 0, 595.28, 841.89],
    Resources: resources,
    Contents: content,
  });
  doc.set(pages, { Type: n('Pages'), Kids: [page], Count: 1 });
  const root = doc.add({ Type: n('Catalog'), Pages: pages });
  return doc.save({ root }).bytes;
}
