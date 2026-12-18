/**
 * The result preview (PRD R-C2, design.md §4.2): the first page of a PDF output, rendered by the
 * PDFium pool (ADR-0002) at thumbnail size and turned into a `blob:` image URL (the CSP allows
 * `img-src blob:`). The caller revokes the URL. Rejects if PDFium is unavailable; the result panel
 * then shows no picture.
 */
import type { JobScheduler } from '@anypdf/jobs';
import type { OutputPreview } from '@anypdf/tool-kit/react';
import type { AppPools } from '../jobs/scheduler.ts';

/** Width of the preview picture in CSS pixels; rendered at twice that for sharp screens. */
const PREVIEW_WIDTH = 160;
let nextKey = 1;

export async function renderPreview(
  jobs: JobScheduler<AppPools>,
  pdf: Blob,
  signal: AbortSignal,
): Promise<OutputPreview> {
  const doc = { key: `preview-${String(nextKey++)}`, source: pdf };
  const opened = await jobs.run('pdfium', 'open', [doc], { signal, affinity: doc.key });
  const page = opened.pages[0];
  if (page === undefined) throw new Error('No pages');
  const sideways = page.rotation === 90 || page.rotation === 270;
  const viewWidth = sideways ? page.height : page.width;
  const scale = (PREVIEW_WIDTH * 2) / viewWidth;
  const image = await jobs.run('pdfium', 'render', [doc, 0, { scale }], {
    signal,
    affinity: doc.key,
  });
  void jobs
    .run('pdfium', 'close', [doc.key], { affinity: doc.key, priority: 'batch' })
    .catch(() => undefined);

  // ImageData needs rows packed tightly; PDFium's stride may be wider.
  const rowBytes = image.width * 4;
  let pixels = image.data;
  if (image.stride !== rowBytes) {
    pixels = new Uint8ClampedArray(rowBytes * image.height);
    for (let y = 0; y < image.height; y++) {
      pixels.set(image.data.subarray(y * image.stride, y * image.stride + rowBytes), y * rowBytes);
    }
  }
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('No 2D canvas');
  context.putImageData(
    new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, image.width, image.height),
    0,
    0,
  );
  const png = await canvas.convertToBlob({ type: 'image/png' });
  return {
    src: URL.createObjectURL(png),
    width: image.width,
    height: image.height,
    pageCount: opened.pageCount,
  };
}
