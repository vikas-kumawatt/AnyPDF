/**
 * One open document in the viewer (P1-17): every engine call goes through the app's PDFium worker
 * pool (P1-08), with the document's key as affinity so the worker that has it open is preferred.
 * Text is cached per page (search and the text layer share it). Nothing here touches the DOM.
 */
import type { OutlineItem, PageInfo, PageText, PdfSource, Rect, Rgba } from '@anypdf/engine-api';
import type { DocumentRef } from '@anypdf/jobs/engines/pdfium';
import type { JobPriority, JobScheduler } from '@anypdf/jobs';
import type { AppPools } from '../jobs/scheduler.ts';

/** Counters the e2e reads from the viewer root (`data-*`), never shown to people. */
export interface RenderStats {
  /** Requests dropped before a job started: the page left the window during its delay. */
  skipped: number;
  started: number;
  done: number;
  cancelled: number;
  failed: number;
}

export interface RenderRequest {
  readonly page: number;
  /** Device pixels per point. */
  readonly scale: number;
  readonly region?: Rect;
  readonly priority: JobPriority;
  readonly signal: AbortSignal;
  readonly background?: Rgba;
}

let nextKey = 1;

export class ViewerSession {
  readonly ref: DocumentRef;
  readonly pages: readonly PageInfo[];
  readonly stats: RenderStats = { skipped: 0, started: 0, done: 0, cancelled: 0, failed: 0 };
  readonly #jobs: JobScheduler<AppPools>;
  readonly #text = new Map<number, Promise<PageText>>();
  #outline: Promise<readonly OutlineItem[]> | undefined;
  #closed = false;

  private constructor(jobs: JobScheduler<AppPools>, ref: DocumentRef, pages: readonly PageInfo[]) {
    this.#jobs = jobs;
    this.ref = ref;
    this.pages = pages;
  }

  /**
   * Opens `source` in a worker. `key` must identify these exact bytes (a stored file version).
   * `password` (P1-21) stays in this session's document reference, in memory only, so any worker of
   * the pool can open the file again; it goes when the session is closed.
   */
  static async open(
    jobs: JobScheduler<AppPools>,
    source: PdfSource,
    key = `viewer-${String(nextKey++)}-${String(Date.now())}`,
    signal?: AbortSignal,
    password?: string,
  ): Promise<ViewerSession> {
    const ref: DocumentRef = password === undefined ? { key, source } : { key, source, password };
    const opened = await jobs.run('pdfium', 'open', [ref], {
      affinity: key,
      priority: 'interactive',
      ...(signal === undefined ? {} : { signal }),
    });
    return new ViewerSession(jobs, ref, opened.pages);
  }

  get pageCount(): number {
    return this.pages.length;
  }

  /** Renders a page (or region) to an `ImageBitmap`. Rejects with `aborted` when cancelled. */
  async render(request: RenderRequest): Promise<ImageBitmap> {
    const { page, scale, region, priority, signal, background } = request;
    const options = {
      scale,
      ...(region === undefined ? {} : { region }),
      ...(background === undefined ? {} : { background }),
    };
    this.stats.started++;
    try {
      const bitmap = await this.#jobs.run('pdfium', 'renderBitmap', [this.ref, page, options], {
        affinity: this.ref.key,
        priority,
        signal,
      });
      this.stats.done++;
      return bitmap;
    } catch (error) {
      if (signal.aborted) this.stats.cancelled++;
      else this.stats.failed++;
      throw error;
    }
  }

  /** Renders and encodes a page as JPEG in the worker (printing). */
  renderBlob(page: number, scale: number, signal: AbortSignal): Promise<Blob> {
    return this.#jobs.run('pdfium', 'renderBlob', [this.ref, page, { scale }, 'image/jpeg', 0.9], {
      affinity: this.ref.key,
      priority: 'batch',
      signal,
    });
  }

  /** The page's text runs; cached. A failed read is forgotten so it can be tried again. */
  text(page: number, priority: JobPriority = 'batch'): Promise<PageText> {
    const cached = this.#text.get(page);
    if (cached !== undefined) return cached;
    const job = this.#jobs.run('pdfium', 'text', [this.ref, page], {
      affinity: this.ref.key,
      priority,
    });
    this.#text.set(page, job);
    job.catch(() => this.#text.delete(page));
    return job;
  }

  outline(): Promise<readonly OutlineItem[]> {
    this.#outline ??= this.#jobs.run('pdfium', 'outline', [this.ref], {
      affinity: this.ref.key,
      priority: 'batch',
    });
    return this.#outline;
  }

  /** Closes the document in every worker. */
  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    this.#text.clear();
    await this.#jobs.broadcast('pdfium', 'close', [this.ref.key]).catch(() => undefined);
  }
}
