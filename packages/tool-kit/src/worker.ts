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
  type EngineRegistry,
  type RoleImplementations,
  type RoleKey,
} from '@anypdf/engine-api';
import type { JobContext, JobProgress } from '@anypdf/jobs';
import { acceptsFile, type ToolManifest } from './manifest';
import { validateOptions, type OptionsOf, type OptionsSchema } from './options';
import { zipBlobs, type ZipEntry } from './zip';

/** One input file as a run sees it. `file` is the person's `File` (or an OPFS file): never copied to get here. */
export interface ToolInput {
  readonly name: string;
  readonly type: string;
  readonly file: Blob;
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
  }[];
  readonly warnings: readonly ToolWarning[];
}

/** The tools worker's operations. Every tool shares them; `toolId` picks the tool. */
export function createToolHandlers(modules: readonly ToolModule[], engines: EngineRegistry) {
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
      const context: ToolContext = {
        signal: ctx.signal,
        progress: (progress) => {
          ctx.progress(progress);
        },
        role: (role) => engines.get(role, { signal: ctx.signal }),
        warn: (code, input) => {
          warnings.push(input === undefined ? { code } : { code, input });
        },
      };
      const produced = await tool.run(context, inputs, checked.value);
      ctx.signal.throwIfAborted();
      const outputs = produced.map((output) => ({
        blob:
          output.data instanceof Blob
            ? output.data
            : new Blob([output.data as Uint8Array<ArrayBuffer>], { type: output.type }),
        type: output.type,
        ...(output.input === undefined ? {} : { input: output.input }),
        ...(output.extension === undefined ? {} : { extension: output.extension }),
      }));
      return { outputs, warnings };
    },

    /** Builds a ZIP of outputs off the main thread (`zipBlobs`). */
    async zip(ctx: JobContext, entries: readonly ZipEntry[]): Promise<Blob> {
      ctx.progress({ stage: 'zip', page: 0, total: entries.length });
      return zipBlobs(entries, ctx.signal);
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
