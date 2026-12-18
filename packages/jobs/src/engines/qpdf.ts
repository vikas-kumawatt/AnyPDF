/**
 * qpdf jobs (StructureOps, P1-12). A qpdf call is one synchronous WASM `callMain`, so a running job
 * can't check its signal: its pool must use `graceMs: 0`, so cancelling terminates the worker and
 * starts a fresh one (still-open.md, P1-12).
 *
 * The compiled `qpdf.wasm` comes from the caller in the pool's init config (from the engine pack,
 * P1-07), so a replacement worker only instantiates it: no download and no compile.
 */
import {
  EngineError,
  type CheckReport,
  type EncryptOptions,
  type PdfSource,
  type RepairResult,
  type StructureOps,
  type StructureOptions,
} from '@anypdf/engine-api';
import type { QpdfModuleFactory, QpdfRuntime } from '@anypdf/engine-qpdf';
import type { JobContext } from '../types';

/** What the qpdf pool's `init()` returns. */
export interface QpdfWorkerConfig {
  /** Same-origin URL of the `qpdf.mjs` glue. */
  readonly glueUrl: string;
  /** The compiled `qpdf.wasm`. Structured-cloneable, so every worker shares one compile. */
  readonly wasm: WebAssembly.Module;
}

/** Options that can cross the worker boundary. */
export type StructureJobOptions = Omit<StructureOptions, 'signal' | 'onProgress'>;
export type EncryptJobOptions = Omit<EncryptOptions, 'signal' | 'onProgress'>;

/** Loads the glue from `config.glueUrl` and pairs it with the compiled module. */
export async function loadQpdfRuntime(config: QpdfWorkerConfig): Promise<QpdfRuntime> {
  const glue = (await import(/* @vite-ignore */ config.glueUrl)) as {
    default: QpdfModuleFactory;
  };
  return { factory: glue.default, wasm: config.wasm };
}

function output(ctx: JobContext, bytes: Uint8Array): Uint8Array {
  return ctx.transfer(bytes, [bytes.buffer]);
}

/** The qpdf handlers over one adapter's `structure` role. */
export function createQpdfHandlers(structure: StructureOps | undefined) {
  if (structure === undefined) {
    throw new EngineError('engine-unavailable', 'The qpdf engine lacks the structure role.');
  }
  const s = structure;
  return {
    check(
      ctx: JobContext,
      source: PdfSource,
      options: StructureJobOptions = {},
    ): Promise<CheckReport> {
      ctx.progress({ stage: 'check' });
      return s.check(source, { ...options, signal: ctx.signal });
    },
    async encrypt(
      ctx: JobContext,
      source: PdfSource,
      options: EncryptJobOptions,
    ): Promise<Uint8Array> {
      ctx.progress({ stage: 'encrypt' });
      return output(ctx, await s.encrypt(source, { ...options, signal: ctx.signal }));
    },
    async decrypt(ctx: JobContext, source: PdfSource, password: string): Promise<Uint8Array> {
      ctx.progress({ stage: 'decrypt' });
      return output(ctx, await s.decrypt(source, password, { signal: ctx.signal }));
    },
    async linearize(
      ctx: JobContext,
      source: PdfSource,
      options: StructureJobOptions = {},
    ): Promise<Uint8Array> {
      ctx.progress({ stage: 'linearize' });
      return output(ctx, await s.linearize(source, { ...options, signal: ctx.signal }));
    },
    async repair(
      ctx: JobContext,
      source: PdfSource,
      options: StructureJobOptions = {},
    ): Promise<RepairResult> {
      ctx.progress({ stage: 'repair' });
      const result = await s.repair(source, { ...options, signal: ctx.signal });
      return ctx.transfer(result, [result.bytes.buffer]);
    },
  };
}

export type QpdfHandlers = ReturnType<typeof createQpdfHandlers>;
