/**
 * Measurement worker for scripts/measure-handoff.ts (not product code). Holds two PDFium instances:
 * the adapter, and a raw module for the spike's hand-off and for a one-copy variant with the same
 * drawing calls, so only the copy differs between those two.
 */
import type { PdfHandle } from '@anypdf/engine-api';
import { createPdfiumEngine } from '../src/engine';
import { FPDF_ANNOT, FPDF_REVERSE_BYTE_ORDER, type PdfiumModuleFactory } from '../src/module';

/** Narrows an optional role or value, failing the test if it is missing. */
function need<T>(value: T | undefined, what = 'value'): T {
  if (value === undefined) throw new Error(`missing ${what}`);
  return value;
}

type Mode = 'raster' | 'rows' | 'slice' | 'adapter';
interface Request {
  readonly id: number;
  readonly op: 'open' | 'render';
  readonly bytes?: ArrayBuffer;
  readonly doc?: number;
  readonly mode?: Mode;
  readonly scale?: number;
}

const glueUrl = '/pdfium/embedpdf.browser.js';
const { default: factory } = (await import(/* @vite-ignore */ glueUrl)) as {
  default: PdfiumModuleFactory;
};
const locateFile = (file: string): string => `/pdfium/${file}`;
const raw = await factory({ locateFile });
raw._FPDF_InitLibrary();
const engine = await createPdfiumEngine({ instantiate: () => factory({ locateFile }) });
const docs: { raw: number; handle: PdfHandle }[] = [];

function rawRender(doc: number, scale: number, copy: 'none' | 'rows' | 'slice') {
  const m = raw;
  const page = m._FPDF_LoadPage(doc, 0);
  const width = Math.round(m._FPDF_GetPageWidthF(page) * scale);
  const height = Math.round(m._FPDF_GetPageHeightF(page) * scale);
  const bitmap = m._FPDFBitmap_Create(width, height, 0);
  m._FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff);
  m._FPDF_RenderPageBitmap(
    bitmap,
    page,
    0,
    0,
    width,
    height,
    0,
    FPDF_ANNOT | FPDF_REVERSE_BYTE_ORDER,
  );
  const buffer = m._FPDFBitmap_GetBuffer(bitmap);
  const stride = m._FPDFBitmap_GetStride(bitmap);
  let data: Uint8ClampedArray | undefined;
  if (copy === 'rows') {
    // The P0-03 spike's hand-off (spikes/p0-03/src/pdfium.mjs): a zeroed array, then one row at a time.
    data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      data.set(
        m.HEAPU8.subarray(buffer + y * stride, buffer + y * stride + width * 4),
        y * width * 4,
      );
    }
  } else if (copy === 'slice') {
    data = new Uint8ClampedArray(m.HEAPU8.slice(buffer, buffer + stride * height).buffer);
  }
  m._FPDFBitmap_Destroy(bitmap);
  m._FPDF_ClosePage(page);
  return { width, height, data };
}

self.onmessage = async (event: MessageEvent<Request>) => {
  try {
    await handle(event.data);
  } catch (error) {
    postMessage({ id: event.data.id, error: String(error) });
  }
};

async function handle(data: Request): Promise<void> {
  const started = performance.now();
  if (data.op === 'open') {
    const bytes = new Uint8Array(data.bytes ?? new ArrayBuffer(0));
    const ptr = raw._malloc(bytes.length);
    raw.HEAPU8.set(bytes, ptr);
    const doc = raw._FPDF_LoadMemDocument64(ptr, bytes.length, 0);
    const handle = await need(engine.roles.loader).open(bytes);
    docs.push({ raw: doc, handle });
    postMessage({ id: data.id, doc: docs.length - 1 });
    return;
  }
  const entry = need(docs[data.doc ?? 0]);
  const scale = data.scale ?? 1;
  let image: { width: number; height: number; data?: Uint8ClampedArray | undefined };
  if (data.mode === 'adapter') {
    image = await need(engine.roles.renderer).renderPage(entry.handle, 0, { scale });
  } else {
    const copy = data.mode === 'raster' ? 'none' : data.mode === 'rows' ? 'rows' : 'slice';
    image = rawRender(entry.raw, scale, copy);
  }
  const workerMs = performance.now() - started;
  const transfer = image.data === undefined ? [] : [image.data.buffer];
  postMessage(
    { id: data.id, width: image.width, height: image.height, workerMs, pixels: image.data },
    transfer,
  );
}
postMessage({ ready: true });
