/**
 * PDFium jobs (ADR-0002 §3 point 4: a pool of single-threaded PDFium workers). Each worker holds one
 * PDFium instance and keeps the documents it opened, by the caller's key, so rendering page after
 * page of one file doesn't load it again. Pass `affinity: ref.key` with each job to send it to a
 * worker that has the file open.
 *
 * Documents are passed as a {@link DocumentRef} with every job, so any worker of the pool can
 * serve any job. Pass the source as a `Blob`/`File` (an OPFS file): it crosses to the worker without
 * a copy, and the worker reads it into its WASM heap once.
 */
import {
  EngineError,
  type Loader,
  type OutlineItem,
  type PageInfo,
  type PageText,
  type PdfHandle,
  type PdfSource,
  type RawImage,
  type Renderer,
  type RenderOptions,
  type TextExtractor,
} from '@anypdf/engine-api';
import type {
  PageContent,
  PdfiumEngine,
  PdfiumModule,
  PdfiumModuleFactory,
} from '@anypdf/engine-pdfium';
import type { JobContext } from '../types';

/** What the PDFium pool's `init()` returns: where the worker loads the engine from. */
export interface PdfiumWorkerConfig {
  /** Same-origin URL of the `embedpdf.browser.js` glue (content-hashed, under `/engines/`). */
  readonly glueUrl: string;
  /** Same-origin URL of `embedpdf.wasm`. */
  readonly wasmUrl: string;
  /** Documents each worker keeps open; the least recently used is closed beyond it. Default 4. */
  readonly maxOpenDocuments?: number;
  /** Largest render in pixels (engine-pdfium `maxPixels`). */
  readonly maxPixels?: number;
}

/** A document as jobs see it. */
export interface DocumentRef {
  /**
   * Identifies this exact content (for example the storage file id plus version). A worker reuses
   * the document it opened under the same key, so never reuse a key for different bytes.
   */
  readonly key: string;
  readonly source: PdfSource;
  readonly password?: string;
}

export interface OpenedDocument {
  readonly pageCount: number;
  readonly encrypted: boolean;
  readonly pages: readonly PageInfo[];
}

/** Render options that can cross the worker boundary (the signal and callback are the job's). */
export type RenderJobOptions = Omit<RenderOptions, 'signal' | 'onProgress'>;

/** Image types `renderBlob` can encode (OffscreenCanvas `convertToBlob`). */
export type EncodedImageType = 'image/png' | 'image/jpeg';

/**
 * RGBA pixels as `ImageData`, without a copy when rows are packed (PDFium's 32-bit bitmaps are).
 * Needs a browser worker: `ImageData` doesn't exist in Node.
 */
export function toImageData(image: RawImage): ImageData {
  const row = image.width * 4;
  let data = image.data;
  if (image.stride !== row) {
    data = new Uint8ClampedArray(row * image.height);
    for (let y = 0; y < image.height; y++) {
      data.set(image.data.subarray(y * image.stride, y * image.stride + row), y * row);
    }
  }
  return new ImageData(data as Uint8ClampedArray<ArrayBuffer>, image.width, image.height);
}

/**
 * What a quick look at a PDF found (`profile`, P1-14 smart drop). Nothing is rendered: each sampled
 * page's objects and text layer are counted (`PdfiumEngine.pageContent`).
 */
export interface PdfProfile {
  readonly pageCount: number;
  /** Opened, but encrypted (an owner password restricts it). */
  readonly encrypted: boolean;
  /** Pages looked at (see {@link samplePages}). */
  readonly sampled: number;
  /** Sampled pages that look scanned (see {@link isImageOnlyPage}). */
  readonly imageOnly: number;
}

/**
 * A page that is a picture of a page: images cover at least half of it and it has no text layer
 * at all, visible or invisible. A scan that was already OCR'd has an invisible text layer and is
 * not image-only; neither is a page of vector drawings (no images) or one whose text was turned
 * into outlines (paths, no images).
 */
export function isImageOnlyPage(content: PageContent): boolean {
  return content.textChars === 0 && content.imageCoverage >= IMAGE_ONLY_COVERAGE;
}

/** {@link isImageOnlyPage}: share of the page images must cover. */
export const IMAGE_ONLY_COVERAGE = 0.5;
/** Pages `profile` looks at by default: enough to catch a scan without walking a long file. */
export const PROFILE_SAMPLE_PAGES = 6;

/**
 * Which pages to look at in a document of `count` pages: the first three, then the rest spread
 * evenly over the remaining pages, the last page included, `max` in all.
 */
export function samplePages(count: number, max = PROFILE_SAMPLE_PAGES): number[] {
  if (count <= max) return Array.from({ length: count }, (_, i) => i);
  const head = Math.min(3, max);
  const pages = Array.from({ length: head }, (_, i) => i);
  const rest = max - head;
  for (let k = 1; k <= rest; k++) {
    pages.push(head - 1 + Math.round((k * (count - head)) / rest));
  }
  return [...new Set(pages)];
}

interface Cached {
  readonly handle: PdfHandle;
  readonly password: string | undefined;
}

/** Loads the glue from `config.glueUrl` (a same-origin module) and instantiates PDFium. */
export async function instantiatePdfium(config: PdfiumWorkerConfig): Promise<PdfiumModule> {
  // A runtime URL from the build (virtual:anypdf/engines), not a bundled module.
  const glue = (await import(/* @vite-ignore */ config.glueUrl)) as {
    default: PdfiumModuleFactory;
  };
  const wasmUrl = config.wasmUrl;
  return glue.default({ locateFile: () => wasmUrl });
}

/** The PDFium handlers over one engine instance. */
export function createPdfiumHandlers(engine: PdfiumEngine, maxOpenDocuments = 4) {
  const roles = engine.roles;
  if (roles.loader === undefined || roles.renderer === undefined || roles.text === undefined) {
    throw new EngineError('engine-unavailable', 'The PDFium engine lacks a role.');
  }
  const loader: Loader = roles.loader;
  const renderer: Renderer = roles.renderer;
  const text: TextExtractor = roles.text;
  /** Insertion order is use order: the first entry is the least recently used. */
  const open = new Map<string, Cached>();

  async function document(ctx: JobContext, ref: DocumentRef): Promise<PdfHandle> {
    const cached = open.get(ref.key);
    if (cached !== undefined && cached.password === ref.password) {
      open.delete(ref.key);
      open.set(ref.key, cached);
      return cached.handle;
    }
    if (cached !== undefined) await forget(ref.key);
    ctx.progress({ stage: 'open' });
    const handle = await loader.open(ref.source, {
      signal: ctx.signal,
      ...(ref.password === undefined ? {} : { password: ref.password }),
    });
    open.set(ref.key, { handle, password: ref.password });
    while (open.size > maxOpenDocuments) {
      const oldest = open.keys().next().value;
      if (oldest === undefined) break;
      await forget(oldest);
    }
    return handle;
  }

  async function forget(key: string): Promise<boolean> {
    const cached = open.get(key);
    if (cached === undefined) return false;
    open.delete(key);
    await loader.close(cached.handle);
    return true;
  }

  return {
    /** Opens the document (or reuses it) and returns its page count and page sizes. */
    async open(ctx: JobContext, ref: DocumentRef): Promise<OpenedDocument> {
      const handle = await document(ctx, ref);
      const pages = await loader.pageInfos(handle, { signal: ctx.signal });
      return { pageCount: handle.pageCount, encrypted: handle.encrypted, pages };
    },

    /** Renders one page. The pixels are transferred to the caller, not copied. */
    async render(
      ctx: JobContext,
      ref: DocumentRef,
      pageIndex: number,
      options: RenderJobOptions,
    ): Promise<RawImage> {
      const handle = await document(ctx, ref);
      ctx.progress({ stage: 'render', page: 0, total: 1 });
      const image = await renderer.renderPage(handle, pageIndex, {
        ...options,
        signal: ctx.signal,
      });
      return ctx.transfer(image, [image.data.buffer]);
    },

    /**
     * Renders one page (or region) into an `ImageBitmap`, made here in the worker and transferred,
     * so the main thread only hands it to a `bitmaprenderer` canvas (no pixel copy on the main
     * thread; Development.md §10). Browser workers only.
     */
    async renderBitmap(
      ctx: JobContext,
      ref: DocumentRef,
      pageIndex: number,
      options: RenderJobOptions,
    ): Promise<ImageBitmap> {
      const handle = await document(ctx, ref);
      ctx.progress({ stage: 'render', page: 0, total: 1 });
      const image = await renderer.renderPage(handle, pageIndex, {
        ...options,
        signal: ctx.signal,
      });
      ctx.signal.throwIfAborted();
      const bitmap = await createImageBitmap(toImageData(image));
      return ctx.transfer(bitmap, [bitmap]);
    },

    /**
     * Renders one page and encodes it (PNG or JPEG) in the worker, for printing: a `Blob` crosses to
     * the main thread without a copy and costs far less memory than pixels. Browser workers only.
     */
    async renderBlob(
      ctx: JobContext,
      ref: DocumentRef,
      pageIndex: number,
      options: RenderJobOptions,
      type: EncodedImageType = 'image/jpeg',
      quality = 0.9,
    ): Promise<Blob> {
      const handle = await document(ctx, ref);
      const image = await renderer.renderPage(handle, pageIndex, {
        ...options,
        signal: ctx.signal,
      });
      ctx.signal.throwIfAborted();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const g = canvas.getContext('2d');
      if (g === null) throw new EngineError('engine-unavailable', 'No 2D canvas in this worker.');
      g.putImageData(toImageData(image), 0, 0);
      return canvas.convertToBlob({ type, quality });
    },

    /** The document outline (bookmarks). Empty when the file has none. */
    async outline(ctx: JobContext, ref: DocumentRef): Promise<readonly OutlineItem[]> {
      const handle = await document(ctx, ref);
      return loader.outline === undefined ? [] : loader.outline(handle, { signal: ctx.signal });
    },

    /** Text runs of one page, with boxes in view space. */
    async text(ctx: JobContext, ref: DocumentRef, pageIndex: number): Promise<PageText> {
      const handle = await document(ctx, ref);
      return text.pageText(handle, pageIndex, { signal: ctx.signal });
    },

    /**
     * A quick look at the document for smart drop (P1-14): page count, encryption, and how many of
     * the sampled pages look scanned. Pages that fail to load are skipped. Rejects like `open`
     * (`password-required` for a file with a user password).
     */
    async profile(
      ctx: JobContext,
      ref: DocumentRef,
      maxPages = PROFILE_SAMPLE_PAGES,
    ): Promise<PdfProfile> {
      const handle = await document(ctx, ref);
      const pages = samplePages(handle.pageCount, maxPages);
      let imageOnly = 0;
      let sampled = 0;
      for (const page of pages) {
        let content: PageContent;
        try {
          content = await engine.pageContent(handle, page, { signal: ctx.signal });
        } catch (error) {
          if (error instanceof EngineError && error.code === 'damaged-file') continue;
          throw error;
        }
        sampled++;
        if (isImageOnlyPage(content)) imageOnly++;
      }
      return { pageCount: handle.pageCount, encrypted: handle.encrypted, sampled, imageOnly };
    },

    /** Closes the document in this worker, if open. Broadcast it to reach every worker. */
    close(_ctx: JobContext, key: string): Promise<boolean> {
      return forget(key);
    },
  };
}

export type PdfiumHandlers = ReturnType<typeof createPdfiumHandlers>;
