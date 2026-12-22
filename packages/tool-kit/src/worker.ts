/**
 * The worker side of the tool framework (architecture §6.1: `run()` executes in a Worker). A tool's
 * `run.ts` exports `defineToolRun(manifest, run)`; the app's tools worker passes every tool module and
 * an `EngineRegistry` to `createToolHandlers` and exposes them with `exposeJobWorker`
 * (`@anypdf/jobs/worker`). Import this module only from worker code and tests: it pulls in engines.
 *
 * A run gets a {@link ToolContext}: engine roles through the registry (never a WASM package
 * directly, Development.md §5 step 2), the job's cancellation signal, progress, and `warn()` for
 * things the person should know about the output. It has no network access: the lint rule bans
 * `fetch` and the engines load from the same origin.
 */
import {
  EngineError,
  isEngineError,
  type AssemblyPart,
  type EngineRegistry,
  type PdfHandle,
  type RoleImplementations,
  type RoleKey,
} from '@anypdf/engine-api';
import type { JobContext, JobProgress } from '@anypdf/jobs';
import { acceptsFile, type ToolManifest } from './manifest';
import { validateOptions, type OptionsOf, type OptionsSchema } from './options';
import { zipBlobs, zipInto, zipStream, type ZipEntry, type ZipReader, type ZipWriter } from './zip';

/** One input file as a run sees it. `file` is the person's `File` (or an OPFS file): never copied to get here. */
export interface ToolInput {
  readonly name: string;
  readonly type: string;
  readonly file: Blob;
  /**
   * The password the person entered for this file (P1-21), only after the run asked for it. In
   * memory for this run only: pass it to engine calls through `ctx.openInput` and `ctx.part`, never
   * to a log, a warning, an error or progress.
   */
  readonly password?: string;
}

/** One output of a run. */
export interface ToolOutputData {
  readonly data: Uint8Array | Blob;
  readonly type: string;
  /** For `per-input` tools: the index of the input it comes from (its name is used for `{name}`). */
  readonly input?: number;
  /** Overrides the extension from `type`, with the dot. */
  readonly extension?: string;
}

/**
 * Something the person should know about one result, shown as a warning (code →
 * `app.tool.warnings.<code>`). `input` names the input it is about, if any.
 */
export interface ToolWarning {
  readonly code: string;
  readonly input?: number;
}

export interface ToolContext {
  /** Aborted when the person cancels. Check it between files and pages. */
  readonly signal: AbortSignal;
  /** `stage` is a machine id (`open`, `assemble`); the UI translates it. */
  progress(progress: JobProgress): void;
  /** An engine role from the registry, loaded on first use. Rejects with `engine-unavailable`. */
  role<R extends RoleKey>(role: R): Promise<RoleImplementations[R]>;
  warn(code: string, input?: number): void;
  /**
   * Opens input `index` with the `loader` role, with its password if the person gave one. Close the
   * handle with the loader's `close`. Use it for every input before working on it: an engine error
   * it raises names the input (`details.input`), so the runner can ask for that file's password
   * (`password-required`, `wrong-password`) and the error panel can say which file failed; and the
   * framework learns which inputs were encrypted, to keep or drop their password on the result.
   */
  openInput(index: number): Promise<PdfHandle>;
  /** An assembler part for input `index`: its file and, if the person gave one, its password. */
  part(index: number, part?: Omit<AssemblyPart, 'source' | 'password'>): AssemblyPart;
}

export interface ToolModule<S extends OptionsSchema = OptionsSchema> {
  readonly manifest: ToolManifest<S>;
  // Method syntax on purpose: a module for a specific schema must fit a list of any modules.
  run(
    context: ToolContext,
    inputs: readonly ToolInput[],
    options: OptionsOf<S>,
  ): Promise<readonly ToolOutputData[]>;
}

/** Pairs a manifest with its run function (a tool's `run.ts`). */
export function defineToolRun<S extends OptionsSchema>(
  manifest: ToolManifest<S>,
  run: ToolModule<S>['run'],
): ToolModule<S> {
  return { manifest, run };
}

/** What the `run` job returns to the main thread. */
export interface ToolJobResult {
  readonly outputs: readonly {
    readonly blob: Blob;
    readonly type: string;
    readonly input?: number;
    readonly extension?: string;
    /** The working-folder key the output was written to (see {@link SpillStore}), if it was. */
    readonly stored?: string;
  }[];
  readonly warnings: readonly ToolWarning[];
  /** Indexes of the inputs that were encrypted (seen by `ctx.openInput`), in input order. */
  readonly encrypted: readonly number[];
}

/** Adds the input index to an engine error (a new error: the original may be shared). */
function forInput(error: unknown, index: number): unknown {
  if (!isEngineError(error) || error.details['input'] !== undefined) return error;
  return new EngineError(error.code, error.message, {
    ...(error.engineId === undefined ? {} : { engineId: error.engineId }),
    details: { ...error.details, input: index },
    cause: error,
  });
}

/**
 * Where the worker puts outputs that should not stay in memory (batch mode, P1-22): the app passes
 * an OPFS working folder (`OpfsBlobStore.open({ dir: OPFS_TEMP_DIR })` from `@anypdf/storage`). A
 * `File` read back from it is backed by the disk, so the main thread can hold a hundred of them.
 */
export interface SpillStore {
  write(
    key: string,
    data: Blob | Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>,
  ): Promise<number>;
  read(key: string): Promise<File>;
  keys(): Promise<string[]>;
  remove(key: string): Promise<void>;
  /** Removes entries last written before this time (ms), left by a tab that closed mid-batch. */
  removeStale(before: number): Promise<number>;
  /** Synchronous piecewise reading and writing (OPFS sync access handles), where available. */
  openReader?(key: string): Promise<ZipReader | undefined>;
  openWriter?(key: string): Promise<ZipWriter | undefined>;
}

export interface ToolHandlerOptions {
  /** Opens the working folder. Rejecting (no OPFS here) means outputs stay in memory. */
  readonly spill?: () => Promise<SpillStore>;
}

/** Working files older than this are removed when a worker first opens the folder. */
const STALE_MS = 24 * 60 * 60 * 1000;

/** The tools worker's operations. Every tool shares them; `toolId` picks the tool. */
export function createToolHandlers(
  modules: readonly ToolModule[],
  engines: EngineRegistry,
  handlerOptions: ToolHandlerOptions = {},
) {
  let spillStore: Promise<SpillStore | undefined> | undefined;
  const spill = (): Promise<SpillStore | undefined> => {
    const open = handlerOptions.spill;
    if (open === undefined) return Promise.resolve(undefined);
    spillStore ??= open().then(
      async (store) => {
        await store.removeStale(Date.now() - STALE_MS).catch(() => 0);
        return store;
      },
      () => undefined,
    );
    return spillStore;
  };

  const byId = new Map<string, ToolModule>();
  for (const module of modules) {
    if (byId.has(module.manifest.id))
      throw new Error(`Tool ${module.manifest.id} registered twice`);
    byId.set(module.manifest.id, module);
  }
  const moduleOf = (toolId: string): ToolModule => {
    const module = byId.get(toolId);
    if (module === undefined) {
      throw new EngineError('invalid-argument', `No tool ${toolId} in this worker`);
    }
    return module;
  };

  return {
    /** Runs a tool. Inputs and options are checked again here: the worker trusts no caller. */
    async run(
      ctx: JobContext,
      toolId: string,
      inputs: readonly ToolInput[],
      options: unknown,
      /**
       * Write the outputs to the working folder under `<spillKey>-<n>` and return files backed by
       * it, instead of holding them in memory. Ignored where there is no working folder.
       */
      spillKey?: string,
    ): Promise<ToolJobResult> {
      const tool = moduleOf(toolId);
      const manifest = tool.manifest;
      const { min, max } = manifest.inputs;
      if (inputs.length < min || inputs.length > (max ?? Infinity)) {
        throw new EngineError(
          'invalid-argument',
          `${toolId} takes ${String(min)}–${String(max ?? '∞')} files`,
        );
      }
      if (!inputs.every((input) => acceptsFile(manifest.inputs, input))) {
        throw new EngineError(
          'invalid-argument',
          `${toolId} was given a file type it doesn't read`,
        );
      }
      const checked = validateOptions(manifest.options, options);
      if (!checked.ok) {
        throw new EngineError(
          'invalid-argument',
          `${toolId}: invalid options ${checked.fields.join(', ')}`,
        );
      }
      const warnings: ToolWarning[] = [];
      const encrypted = new Set<number>();
      const inputAt = (index: number): ToolInput => {
        const input = inputs[index];
        if (input === undefined)
          throw new EngineError('invalid-argument', `No input ${String(index)}`);
        return input;
      };
      const context: ToolContext = {
        signal: ctx.signal,
        progress: (progress) => {
          ctx.progress(progress);
        },
        role: (role) => engines.get(role, { signal: ctx.signal }),
        warn: (code, input) => {
          warnings.push(input === undefined ? { code } : { code, input });
        },
        openInput: async (index) => {
          const input = inputAt(index);
          try {
            const loader = await engines.get('loader', { signal: ctx.signal });
            const handle = await loader.open(input.file, {
              signal: ctx.signal,
              ...(input.password === undefined ? {} : { password: input.password }),
            });
            if (handle.encrypted) encrypted.add(index);
            return handle;
          } catch (error) {
            throw forInput(error, index);
          }
        },
        part: (index, part = {}) => {
          const input = inputAt(index);
          return {
            ...part,
            source: input.file,
            ...(input.password === undefined ? {} : { password: input.password }),
          };
        },
      };
      const produced = await tool.run(context, inputs, checked.value);
      ctx.signal.throwIfAborted();
      const store = spillKey === undefined ? undefined : await spill();
      const outputs: ToolJobResult['outputs'][number][] = [];
      for (const [i, output] of produced.entries()) {
        const extra = {
          ...(output.input === undefined ? {} : { input: output.input }),
          ...(output.extension === undefined ? {} : { extension: output.extension }),
        };
        const data = output.data as Blob | Uint8Array<ArrayBuffer>;
        if (store === undefined || spillKey === undefined) {
          const blob = data instanceof Blob ? data : new Blob([data], { type: output.type });
          outputs.push({ blob, type: output.type, ...extra });
          continue;
        }
        ctx.signal.throwIfAborted();
        const key = `${spillKey}-${String(i)}`;
        // Bytes are written as they are, never made into a Blob first: a Blob's copy would sit in
        // the browser's blob storage until this worker's next garbage collection.
        await store.write(key, data);
        const file = await store.read(key);
        outputs.push({
          // A typed view of the stored file, still backed by the disk.
          blob: file.type === output.type ? file : file.slice(0, file.size, output.type),
          type: output.type,
          stored: key,
          ...extra,
        });
      }
      return { outputs, warnings, encrypted: [...encrypted].sort((x, y) => x - y) };
    },

    /**
     * Builds a ZIP of outputs off the main thread. With `spillKey` and a working folder it is
     * streamed into the folder one chunk at a time (`zipStream`) and returned as a file backed by
     * it; otherwise it is built in memory (`zipBlobs`).
     */
    async zip(ctx: JobContext, entries: readonly ZipEntry[], spillKey?: string): Promise<Blob> {
      ctx.progress({ stage: 'zip', page: 0, total: entries.length });
      const store = spillKey === undefined ? undefined : await spill();
      if (store === undefined || spillKey === undefined) return zipBlobs(entries, ctx.signal);
      const keys = entries.map((e) => e.stored);
      const writer = keys.every((k) => k !== undefined)
        ? await store.openWriter?.(spillKey)
        : undefined;
      if (writer === undefined) {
        await store.write(spillKey, zipStream(entries, ctx.signal));
      } else {
        // Every entry is in the working folder: copy it piece by piece through sync handles.
        try {
          await zipInto(
            entries.map((entry, i) => ({
              name: entry.name,
              open: async () => {
                const reader = await store.openReader?.(keys[i] ?? '');
                if (reader === undefined) throw new Error('A stored output could not be read');
                return reader;
              },
            })),
            writer,
            ctx.signal,
          );
        } finally {
          writer.close();
        }
      }
      ctx.signal.throwIfAborted();
      const file = await store.read(spillKey);
      return file.slice(0, file.size, 'application/zip');
    },

    /** Removes working files whose keys start with `prefix` (a finished or abandoned batch). */
    async discard(_ctx: JobContext, prefix: string): Promise<number> {
      if (!/^[A-Za-z0-9_-]{8,}$/.test(prefix)) {
        throw new EngineError('invalid-argument', 'discard needs a batch key prefix');
      }
      const store = await spill();
      if (store === undefined) return 0;
      let removed = 0;
      for (const key of await store.keys()) {
        if (!key.startsWith(prefix)) continue;
        await store.remove(key).catch(() => undefined);
        removed++;
      }
      return removed;
    },

    /** Loads the engines a tool needs, so the first run doesn't wait for them. */
    async warm(ctx: JobContext, toolId: string): Promise<boolean> {
      const { manifest } = moduleOf(toolId);
      for (const role of manifest.capabilities) {
        if (engines.has(role)) await engines.get(role, { signal: ctx.signal });
      }
      return true;
    },
  };
}

export type ToolHandlers = ReturnType<typeof createToolHandlers>;
