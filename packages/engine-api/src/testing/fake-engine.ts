/**
 * An in-memory fake engine for tests (P1-09). It fills the loader, renderer, text, assembler and
 * structure roles without parsing real PDFs:
 *
 * - Documents it writes are a small JSON payload between a `%PDF-` header and `%%EOF`.
 * - Real files are recognised only by sha256, from the `known` table the test gives it
 *   (built from the benchmark corpus truth), so it can run the contract suite on corpus fixtures.
 * - Anything else with a `%PDF-` header is "damaged"; anything without one is "not a PDF".
 *
 * It exists to prove the contract suite, and as a stand-in for engines in other packages' unit
 * tests. Its "encryption" is a flag checked on open, with no cryptography: never use it for data.
 */
import { throwIfAborted } from '../abort';
import type { EngineAdapter } from '../engine';
import { EngineError, isEngineError } from '../errors';
import type {
  AssemblyPart,
  CheckReport,
  EncryptOptions,
  Loader,
  OpenOptions,
  PageInfo,
  PageText,
  PdfHandle,
  RenderOptions,
  Renderer,
  RepairResult,
  StructureOps,
  StructureOptions,
  TextExtractor,
  TextRun,
  Assembler,
} from '../roles';
import {
  normaliseRotation,
  sourceBytes,
  type OperationOptions,
  type PdfSource,
  type RawImage,
  type Rect,
  type Rotation,
} from '../types';

export interface FakePage {
  readonly width: number;
  readonly height: number;
  readonly rotation: Rotation;
  readonly text: string;
}

export interface FakeDocument {
  readonly pages: readonly FakePage[];
  readonly encryption?: { readonly userPassword: string; readonly ownerPassword: string };
  /** Opens (the fake "repairs on open"), but `check` reports it and `repair` clears it. */
  readonly damaged?: boolean;
  readonly linearized?: boolean;
}

export interface FakeEngineOptions {
  /** Default `fake`. */
  readonly id?: string;
  /** Real files the fake recognises, by lowercase hex sha256 of their bytes. */
  readonly known?: ReadonlyMap<string, FakeDocument>;
  /** Renderer pixel cap. Default 2²⁴ (16 Mpx). */
  readonly maxPixels?: number;
}

const MAGIC = '%PDF-1.7\n%anypdf-fake-engine\n';
const EOF = '\n%%EOF\n';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Writes a document in the fake engine's format. */
export function serializeFakeDocument(doc: FakeDocument): Uint8Array {
  return encoder.encode(MAGIC + JSON.stringify(doc) + EOF);
}

/** Lowercase hex sha256, as used for the `known` table. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Removes C0 control characters except tab and newline (memory.md, P0-03). */
function stripControls(text: string): string {
  // eslint-disable-next-line no-control-regex -- removing control characters is the point
  return text.replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
}

export function createFakeEngine(options: FakeEngineOptions = {}): EngineAdapter {
  const id = options.id ?? 'fake';
  const known = options.known ?? new Map<string, FakeDocument>();
  const maxPixels = options.maxPixels ?? 2 ** 24;
  const open = new Map<string, FakeDocument>();
  let nextHandle = 1;

  const fail = (code: ConstructorParameters<typeof EngineError>[0], message: string): never => {
    throw new EngineError(code, message, { engineId: id });
  };

  async function parse(source: PdfSource): Promise<FakeDocument> {
    const bytes = await sourceBytes(source);
    const head = decoder.decode(bytes.subarray(0, 1024));
    if (bytes.length === 0 || !head.includes('%PDF-')) return fail('not-a-pdf', 'No %PDF- header.');
    if (head.startsWith(MAGIC)) {
      const text = decoder.decode(bytes);
      try {
        if (!text.endsWith(EOF)) throw new Error('truncated');
        return JSON.parse(text.slice(MAGIC.length, -EOF.length)) as FakeDocument;
      } catch {
        return fail('damaged-file', 'Unreadable fake document.');
      }
    }
    const doc = known.get(await sha256Hex(bytes));
    return (
      doc ??
      fail('damaged-file', 'Unknown file: the fake engine only reads its own and known files.')
    );
  }

  function unlock(doc: FakeDocument, password: string | undefined): FakeDocument {
    if (doc.encryption === undefined) return doc;
    const given = password ?? '';
    if (given === doc.encryption.userPassword || given === doc.encryption.ownerPassword) return doc;
    return fail(
      password === undefined ? 'password-required' : 'wrong-password',
      'Password check failed.',
    );
  }

  async function read(
    source: PdfSource,
    password: string | undefined,
    signal?: AbortSignal,
  ): Promise<FakeDocument> {
    throwIfAborted(signal, id);
    const doc = unlock(await parse(source), password);
    throwIfAborted(signal, id);
    return doc;
  }

  function resolve(handle: PdfHandle): FakeDocument {
    const doc = handle.engineId === id ? open.get(handle.id) : undefined;
    return doc ?? fail('invalid-handle', 'Handle is closed or belongs to another engine.');
  }

  function page(handle: PdfHandle, index: number): FakePage {
    const doc = resolve(handle);
    const p = Number.isInteger(index) ? doc.pages[index] : undefined;
    return p ?? fail('invalid-argument', `Page index ${String(index)} is out of range.`);
  }

  function viewSize(p: FakePage): { width: number; height: number } {
    return p.rotation === 90 || p.rotation === 270
      ? { width: p.height, height: p.width }
      : { width: p.width, height: p.height };
  }

  const loader: Loader = {
    capabilities: { repairsOnOpen: true },
    async open(source: PdfSource, opts: OpenOptions = {}): Promise<PdfHandle> {
      const doc = await read(source, opts.password, opts.signal);
      const handle: PdfHandle = {
        id: `${id}:${String(nextHandle++)}`,
        engineId: id,
        pageCount: doc.pages.length,
        encrypted: doc.encryption !== undefined,
      };
      open.set(handle.id, doc);
      return handle;
    },
    pageInfos(handle: PdfHandle, opts: OperationOptions = {}): Promise<readonly PageInfo[]> {
      return Promise.resolve().then(() => {
        throwIfAborted(opts.signal, id);
        return resolve(handle).pages.map((p, index) => ({
          index,
          width: p.width,
          height: p.height,
          rotation: p.rotation,
        }));
      });
    },
    close(handle: PdfHandle): Promise<void> {
      if (handle.engineId === id) open.delete(handle.id);
      return Promise.resolve();
    },
  };

  const renderer: Renderer = {
    capabilities: {
      regions: true,
      annotations: true,
      forms: true,
      transparentBackground: true,
      maxPixels,
    },
    renderPage(handle: PdfHandle, pageIndex: number, opts: RenderOptions): Promise<RawImage> {
      return Promise.resolve().then(() => {
        throwIfAborted(opts.signal, id);
        const p = page(handle, pageIndex);
        const view = viewSize(p);
        if (!(opts.scale > 0) || !Number.isFinite(opts.scale))
          fail('invalid-argument', 'Scale must be > 0.');
        const region: Rect = opts.region ?? { x: 0, y: 0, ...view };
        const eps = 1e-6;
        if (
          !(region.width > 0 && region.height > 0) ||
          region.x < -eps ||
          region.y < -eps ||
          region.x + region.width > view.width + eps ||
          region.y + region.height > view.height + eps
        ) {
          fail('invalid-argument', 'Region is empty or outside the page.');
        }
        const width = Math.max(1, Math.round(region.width * opts.scale));
        const height = Math.max(1, Math.round(region.height * opts.scale));
        if (width * height > maxPixels)
          fail('limit-exceeded', `Render of ${String(width * height)} px exceeds the cap.`);
        const bg = opts.background ?? { r: 255, g: 255, b: 255, a: 255 };
        const data = new Uint8ClampedArray(width * height * 4);
        // A "text band" across the top of non-blank pages, so blank and non-blank renders differ.
        const band = {
          x0: view.width * 0.1,
          x1: view.width * 0.9,
          y0: view.height * 0.1,
          y1: view.height * 0.2,
        };
        const inked = p.text.trim().length > 0;
        for (let y = 0; y < height; y++) {
          const py = region.y + (y + 0.5) / opts.scale;
          for (let x = 0; x < width; x++) {
            const px = region.x + (x + 0.5) / opts.scale;
            const ink = inked && px >= band.x0 && px <= band.x1 && py >= band.y0 && py <= band.y1;
            const o = (y * width + x) * 4;
            data[o] = ink ? 0 : bg.r;
            data[o + 1] = ink ? 0 : bg.g;
            data[o + 2] = ink ? 0 : bg.b;
            data[o + 3] = ink ? 255 : bg.a;
          }
        }
        return { width, height, stride: width * 4, format: 'rgba8', data };
      });
    },
  };

  const text: TextExtractor = {
    capabilities: { charBoxes: true, fontInfo: false },
    pageText(handle: PdfHandle, pageIndex: number, opts: OperationOptions = {}): Promise<PageText> {
      return Promise.resolve().then(() => {
        throwIfAborted(opts.signal, id);
        const p = page(handle, pageIndex);
        const view = viewSize(p);
        const clean = stripControls(p.text);
        const lines = clean.split('\n');
        const margin = Math.min(36, view.width / 10, view.height / 10);
        const lineHeight = Math.min(14, (view.height - 2 * margin) / Math.max(1, lines.length));
        const runs: TextRun[] = [];
        lines.forEach((line, i) => {
          const points = Array.from(line);
          if (points.length === 0) return;
          const charWidth = Math.min(6, (view.width - 2 * margin) / points.length);
          const y = margin + i * lineHeight;
          runs.push({
            text: line,
            box: { x: margin, y, width: charWidth * points.length, height: lineHeight },
            direction: 'ltr',
            chars: points.map((_, c) => ({
              x: margin + c * charWidth,
              y,
              width: charWidth,
              height: lineHeight,
            })),
          });
        });
        return { text: clean, runs };
      });
    },
  };

  const assembler: Assembler = {
    capabilities: { preservesOutline: false, preservesAcroForm: false, preservesEncryption: false },
    async createFrom(
      parts: readonly AssemblyPart[],
      opts: OperationOptions = {},
    ): Promise<Uint8Array> {
      throwIfAborted(opts.signal, id);
      if (parts.length === 0) fail('invalid-argument', 'No parts to assemble.');
      const pages: FakePage[] = [];
      for (const [n, part] of parts.entries()) {
        const doc = await read(part.source, part.password, opts.signal);
        const indexes = part.pages ?? doc.pages.map((_, i) => i);
        for (const i of indexes) {
          const p = Number.isInteger(i) ? doc.pages[i] : undefined;
          if (p === undefined)
            return fail(
              'invalid-argument',
              `Part ${String(n)}: page ${String(i)} is out of range.`,
            );
          pages.push({
            ...p,
            rotation: normaliseRotation(p.rotation + (part.rotate ?? 0)) ?? p.rotation,
          });
        }
        opts.onProgress?.({ done: n + 1, total: parts.length });
      }
      return serializeFakeDocument({ pages });
    },
  };

  const structure: StructureOps = {
    capabilities: { encryptionAlgorithms: ['aes-256', 'aes-128'], linearize: true, repair: true },
    async check(source: PdfSource, opts: StructureOptions = {}): Promise<CheckReport> {
      try {
        const doc = await read(source, opts.password, opts.signal);
        return doc.damaged === true
          ? {
              ok: false,
              issues: [{ severity: 'error', message: 'cross-reference table is damaged' }],
            }
          : { ok: true, issues: [] };
      } catch (error) {
        if (isEngineError(error, 'damaged-file')) {
          return { ok: false, issues: [{ severity: 'error', message: error.message }] };
        }
        throw error;
      }
    },
    async encrypt(source: PdfSource, opts: EncryptOptions): Promise<Uint8Array> {
      if (!structure.capabilities.encryptionAlgorithms.includes(opts.algorithm)) {
        fail('unsupported-feature', `Algorithm ${opts.algorithm} is not supported.`);
      }
      const doc = await read(source, opts.password, opts.signal);
      return serializeFakeDocument({
        ...doc,
        encryption: { userPassword: opts.userPassword, ownerPassword: opts.ownerPassword },
      });
    },
    async decrypt(
      source: PdfSource,
      password: string,
      opts: OperationOptions = {},
    ): Promise<Uint8Array> {
      const doc = await read(source, password, opts.signal);
      return serializeFakeDocument({
        pages: doc.pages,
        ...(doc.damaged === true ? { damaged: true } : {}),
      });
    },
    async linearize(source: PdfSource, opts: StructureOptions = {}): Promise<Uint8Array> {
      const doc = await read(source, opts.password, opts.signal);
      return serializeFakeDocument({ ...doc, linearized: true });
    },
    async repair(source: PdfSource, opts: StructureOptions = {}): Promise<RepairResult> {
      const { damaged, ...doc } = await read(source, opts.password, opts.signal);
      return {
        bytes: serializeFakeDocument(doc),
        changed: damaged === true,
        issues:
          damaged === true
            ? [{ severity: 'warning', message: 'rebuilt cross-reference table' }]
            : [],
      };
    },
  };

  return {
    info: { id, version: 'fake 0.0.0', licence: 'Apache-2.0' },
    roles: { loader, renderer, text, assembler, structure },
    dispose(): Promise<void> {
      open.clear();
      return Promise.resolve();
    },
  };
}
