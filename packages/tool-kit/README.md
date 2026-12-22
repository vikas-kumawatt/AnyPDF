# @anypdf/tool-kit

The tool framework (task P1-13, [architecture §6.1](../../architecture.md#61-tool-framework)): a tool is a **manifest** (data plus a zod schema) and a **run function** that executes in a worker. Everything else (the options form, presets, output names, the run with progress and cancel, the result panel, downloads and "Continue with…") comes from the framework.

| Entry | For | Contents |
|---|---|---|
| `@anypdf/tool-kit` | main thread and Astro (no React, no engines) | `defineTool`, `ToolManifest`, options (`option`, `describeOptions`, `defaultOptions`, `coerceOptions`, `validateOptions`), naming (`outputName`, `uniqueNames`, `patternProblem`), `PresetStore`, `ToolCatalogue`, `runTool`, `zipOutputs`, downloads (`saveBlob`, `saveToFolder`, `canSaveToFolder`), hand-off (`handOff`, `handOffStored`, `receiveHandoff`) |
| `@anypdf/tool-kit/worker` | the tools worker and tests | `defineToolRun`, `createToolHandlers` (`run`, `zip`, `warm`), `ToolContext` |
| `@anypdf/tool-kit/react` | islands, inside `@anypdf/ui`'s `UiProvider` | `OptionsForm`, `PresetBar`, `NamingField`, `ResultPanel`, `RunProgress`, `RunError` |
| `@anypdf/tool-kit/tool-kit.css` | the tool page, after `@anypdf/ui/ui.css` | layout, tokens only |

## A tool

```
apps/web/src/tools/rotate-pdf/
  manifest.ts   # defineTool({ id: 'ORG-06', inputs, outputs, options: z.object(…), preserves, drops, … })
  run.ts        # defineToolRun(manifest, async (ctx, inputs, options) => outputs)
```

Then add the manifest to `apps/web/src/tools/manifests.ts`, the run module to `apps/web/src/tools/modules.ts`, the strings under `tools.<id>` in `packages/i18n/locales/en/tools.json` (`name`, `lead`, `action`, `options.<field>.label`, `.hint`, `.values.<value>`) and the slug in `packages/i18n/slugs/`. `pnpm new:tool` (P1-24) will write these files. `apps/web/src/tools/tools.test.ts` checks every manifest's strings exist and runs each tool on corpus files.

- **Options** are a zod/mini object (zod/mini costs about 6 KiB gzip on the page against 20 for classic zod). Every field needs a default. The form generator supports `boolean` (toggle, checkbox), `enum` (segmented up to 4 values, else select; or radio), `number` (min, max, step, integer; number box or slider) and `string` (max length). `option(schema, { widget, advanced, hint, unit })` adds hints. Anything else throws `OptionsSchemaError`: write a custom `Options.tsx` instead.
- **run** gets the inputs as `{ name, type, file }` (the person's `File`, never copied) and returns `{ data, type, input?, extension? }[]`. It reaches engines only through `ctx.role('assembler')` and friends, checks `ctx.signal`, reports `ctx.progress({ stage })` (a machine id, translated under `app.tool.stage.*`) and calls `ctx.warn(code, input)` for things the person should know (`app.tool.warnings.<code>`). The worker checks inputs and options again before running.
- **Engines load lazily in the tools worker** (`apps/web/src/tools/tools.worker.ts`). If a lazily loaded engine shares a module with the worker itself, that module must sit in the `worker-deps` chunk group in `apps/web/astro.config.ts`, not in the worker's entry: WebKit runs a worker's entry twice when its own chunk imports it (memory.md 2026-12-21). `pnpm build` fails if a chunk imports a worker entry.
- The architecture sketch had `run()` as an async generator inside the manifest. It is a plain async function in its own module instead: progress already travels through the job system (`ctx.progress`), and keeping `run` out of the manifest keeps engines out of page bundles.

## Behaviour

- **Output names (R-C10).** `{name}-{suffix}` by default (`report-merged.pdf`); `{name}-{suffix}-{n}` for tools with many outputs. The person can set a pattern with `{name}`, `{suffix}`, `{n}` and `{date}`; the extension always comes from the output type. Names are sanitised for every file system (no separators, no Windows-forbidden characters or device names, length capped) and made unique case-insensitively, so `a.pdf` twice gives `a.pdf` and `a (2).pdf` (memory.md quick rule 8). Save to folder also avoids names already in the folder.
- **Presets (R-C9).** `localStorage["anypdf.tool.<id>"]`: the last-used options and output pattern, and up to 20 named presets. Everything read back is checked against the current schema field by field, so an older tool version's settings fall back to defaults instead of breaking. Storage errors are ignored. "Clear all data" removes them.
- **Downloads.** One output downloads directly; several go into a ZIP built in the tools worker (fflate `zipSync`, entries stored, fixed timestamps; fflate's async API starts blob-URL workers, which the CSP forbids). "Save to folder…" uses the File System Access API where it exists (Chromium).
- **Continue with…** Tools whose manifest accepts one of this tool's output types. The outputs go to OPFS through `@anypdf/storage`, a record of their ids goes to `sessionStorage` (this tab), and the next tool page takes them and removes them from storage. A record older than 10 minutes or meant for another tool is discarded with its files.
- **Use in tool… (workspace).** `ToolCatalogue.toolsFor(file)` lists the tools that read a file (MIME type, then extension, as `checkInputs` decides). `handOffStored` records the ids of files that are already stored and belong to the workspace, with `keep`: the tool page reads in-memory copies and leaves the stored files and their versions alone, and a discarded record removes nothing. `receiveHandoff` returns `kept: true` for these; the page then offers **Save to workspace** (`ResultPanel`'s `onSaveToWorkspace`), which adds the outputs as new files, never as versions of an input (a run can have several inputs and outputs, and the workspace file must stay as it was).
- **Errors.** Runs reject with an `EngineError`; the UI shows `classifyError(...).kind` in the error panel. `TODO(P1-20)`: per-code messages and actions. `TODO(P1-21)`: the password prompt for `password` failures.
- **Hooks for later tickets.** Batch (P1-22) calls `runTool` per file with `priority: 'batch'` (`manifest.batchable`). The home page (P1-14) and the footer site map (P1-31) read `ToolCatalogue.byCategory`. The scaffolder (P1-24) writes the files above.

## Tests

- `src/*.test.ts` (Vitest): option introspection, coercion and validation; naming, sanitising and uniqueness; presets (old data, damaged JSON, throwing storage, the cap); ZIP (unique names, stored bytes, determinism, abort); hand-off (once only, stale, foreign, failed store; stored files kept); the runner and worker handlers with a stub engine (naming, warnings, progress, input and option checks on both sides, cancel).
- `apps/web/src/tools/tools.test.ts`: the real Merge and Rotate runs on corpus files through pdf-lib.
- `e2e/tools.spec.ts` (acceptance, Chromium, Firefox and WebKit; WebKit in a persistent context for OPFS): Merge PDF and Rotate PDF on their real pages under the production CSP: run, result panel (preview, page count, size, kept and not kept, warnings), axe, single download, ZIP with duplicate-safe names, save to folder without overwriting (with a stand-in folder picker), presets and remembered options across a reload, the naming pattern, "Continue with…" from Merge to Rotate, the password error panel, and a tool page with no manifest.
