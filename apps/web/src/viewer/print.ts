/**
 * Printing from the viewer (P1-17). The screen shows only the pages near the scroll position, so
 * the browser can't print it as it is: every page is rendered in a worker at print resolution,
 * encoded as JPEG there (P1-08 `renderBlob`), and laid out one image per sheet in a print-only
 * container (`.viewer-print-root`, styles/viewer.css). Unloadable pages print as blank sheets.
 */
import { EngineError } from '@anypdf/engine-api';
import type { ViewerSession } from './session.ts';

/** 150 DPI: sharp text on paper at about a quarter of the pixels of 300 DPI. */
export const PRINT_DPI = 150;
/** Largest print image (pixels), so a poster-sized page can't exhaust memory. */
const MAX_PRINT_PIXELS = 2 ** 24;
/** Pages rendered at once (the pool decides how many really run). */
const CONCURRENCY = 4;

export interface PrintOptions {
  readonly signal: AbortSignal;
  readonly onProgress: (done: number, count: number) => void;
  /** Opens the print dialog; `window.print` by default. */
  readonly print?: () => void;
}

export async function printDocument(session: ViewerSession, options: PrintOptions): Promise<void> {
  const { signal, onProgress } = options;
  const count = session.pageCount;
  const root = document.createElement('div');
  root.className = 'viewer-print-root';
  const slots = Array.from({ length: count }, () => {
    const slot = document.createElement('div');
    slot.className = 'viewer-print-page';
    root.append(slot);
    return slot;
  });
  const urls: string[] = [];
  const cleanup = () => {
    root.remove();
    for (const url of urls) URL.revokeObjectURL(url);
  };
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < count) {
      const page = next++;
      const info = session.pages[page];
      if (info !== undefined && info.damaged !== true) {
        const scale = Math.min(
          PRINT_DPI / 72,
          Math.sqrt(MAX_PRINT_PIXELS / Math.max(1, info.width * info.height)),
        );
        try {
          const blob = await session.renderBlob(page, scale, signal);
          const url = URL.createObjectURL(blob);
          urls.push(url);
          const img = document.createElement('img');
          img.alt = '';
          img.src = url;
          slots[page]?.append(img);
        } catch (error) {
          if (signal.aborted) throw error;
          // A page that fails prints blank; the rest still print.
        }
      }
      done++;
      onProgress(done, count);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, count) }, worker));
    if (signal.aborted) throw new EngineError('aborted', 'Printing was cancelled.');
    document.body.append(root);
    await Promise.all(
      [...root.querySelectorAll('img')].map((img) => img.decode().catch(() => undefined)),
    );
  } catch (error) {
    cleanup();
    throw error;
  }
  window.addEventListener('afterprint', cleanup, { once: true });
  (
    options.print ??
    (() => {
      window.print();
    })
  )();
}
