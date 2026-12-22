# AnyPDF: Memory (learnings log)

This file is the project's long-term memory. **Read it before starting a task. Add to it when you learn something** (protocol: [Development.md §9](Development.md#9-memorymd-protocol)).

- Add new entries at the **top** of the Log, newest first.
- One learning per entry. Keep each one short, factual and actionable.
- Tags: `licensing` `engine` `pdf-spec` `browser` `perf` `memory` `pwa` `ocr` `compression` `office` `layout` `redaction` `signing` `forms` `fonts` `i18n` `a11y` `ux` `testing` `ci` `process` `decision`
- Always label the source: **Verified** (checked against code, spec or a test, with a link) or **Inferred** (reasoned or not yet tested). Change Inferred to Verified once it has been checked.
- Never put secrets, personal data or file contents here.

## Entry template
```
### YYYY-MM-DD · <short title> · `tag` `tag`
- **Context:** what we were doing (task ID)
- **Learning:** the fact / trap / decision
- **Do / Don't:** the rule to follow next time
- **Source:** Verified (link to PR/spec/test) | Inferred
```

---

## Quick rules (summary of the log, keep it current)
1. Don't copy PDFCraft code. It is AGPL-3.0. Behaviour only.
2. Every engine sits behind an adapter. AnyPDF is Apache-2.0 and ships no AGPL/GPL engine (D-01, ADR-0003); check Development.md §6 before adding anything.
3. Large engines (Office ~37 MiB brotli measured, Python-based ~62 MB) are lazy packs with consent and an offline cache, never part of the app shell.
4. Multithreaded WASM needs COOP/COEP. Test `crossOriginIsolated` on every host. On Cloudflare Pages, check each header with `curl -I` (matching `_headers` rules merge). Keep every served file under 25 MiB.
5. Bundle fonts for every script we support. Never rely on system fonts for text we write into PDFs.
6. Rotate with `/Rotate`, never by re-embedding pages, so forms, links, labels and outlines are preserved.
7. Edits must keep the fields they don't touch: metadata, bookmark destination zoom and fit mode, and so on.
8. ZIP outputs must handle duplicate file names without overwriting.
9. Avoid a Python-in-WASM runtime (Pyodide) for core paths if possible. Its size and cold start hurt the user experience.
10. Redaction must remove the content underneath and be verified. Drawing a box is not redaction.
11. **No hard-coded visual values.** Every colour, font, size and other visual value comes from `packages/tokens`. After editing its `src/`, run `pnpm tokens:build` and commit `build/`. The UI is monochrome, so meaning comes from icon, label, weight, border and pattern. `pnpm lint` enforces it (P1-28, [packages/lint-rules](packages/lint-rules/README.md)): no colour or type primitives in components, no font names or colour literals outside `packages/tokens`; fix a failure with a token, never by widening a rule.
12. **No hard-coded strings and no physical left/right CSS.** Everything goes through i18n (`getT` on Astro pages, `useT` + `islandMessages` props in islands; [packages/i18n/README.md](packages/i18n/README.md)) and uses logical properties. ESLint and Stylelint enforce both; run `pnpm i18n:check` after editing catalogues, slugs or `locales.json`.
13. **Every public page is static HTML and SEO-complete.** App-only routes are `noindex`. Pages pass a typed `seo` prop and a `RouteRef` to `BaseLayout`; canonical and hreflang are generated, and `pnpm build` fails on any SEO problem (`apps/web/scripts/seo.ts`). The origin is `SITE_ORIGIN` in `src/site/site-config.ts`.
14. **A `license` field is not a licence check.** Read every licence file in the tarball and the libraries inside each WASM ([licence register](docs/licences/engine-licence-register.md)). The gate is `pnpm run licenses`.
15. **Benchmark files come only from generator specs** in `bench/src/corpus/sets/` (or public files with a recorded licence). They must rebuild identically and pass the personal-data scan. Large files are built on demand, not committed.

15. **WASM engines come from `pnpm wasm:build` / `pnpm wasm:fetch` only** ([wasm/README.md](wasm/README.md)): sources pinned by sha256 (git: commit + tree digest), emsdk image pinned by digest, outputs recorded by sha256 in `wasm/manifest.json`. Never drop a `.wasm` into the repo by hand.
16. **PDFium is the engine for render, text and the viewer text layer; pdf.js is test-only** (ADR-0002). Open with the form-fill environment, register fallback fonts on demand, strip C0 controls from text. Build C++ engines with `-fwasm-exceptions`. Use it through `@anypdf/engine-pdfium`; run `pnpm wasm:build pdfium` before its tests.

17. **Assemble pages through `@anypdf/engine-pdflib`, never pdf-lib's `copyPages` directly.** `copyPages` follows every reference, so links and fields drag unselected pages into the file, and it drops the outline and `/AcroForm`. pdf-lib output is always decrypted: re-encrypt through the `structure` role.
18. **Fonts come only from `packages/tokens/fonts/manifest.json`** (`pnpm fonts:build`): pinned by sha256, never from a CDN. A family whose licence reserves its name (Playfair Display) is either served whole or subset and renamed (`rename` in the manifest; Playfair Display ships as "AnyPDF Display"); others may be subset. Preloaded fonts: Latin only, ≤ 60 KiB each. Each web font is followed by its size-adjusted fallback face in its `font.family.*` token: one face per text weight, sized on `fonts/fallback-sample.txt` shaped with HarfBuzz; all text uses `text-rendering: geometricPrecision` (`font.rendering`) so hinted Linux doesn't snap the sizes.
19. **The service worker precaches only what `apps/web/scripts/lib/precache.ts` lists** (shell pages, JS/CSS, Latin fonts, icons; ADR-0009), and `pnpm size` measures that list. Script fonts and pages are cached on first use. The precache name starts with `anypdf-precache` so clear-all keeps it; registration goes through the Trusted Types policy `anypdf-sw`.

19. **Packs load only through `@anypdf/storage/packs`** (`createPackManager`), from this site's `/packs/<id>/` after the `PackConsentDialog`; engines read pack files with `file(id, name)` from Cache Storage, never by `fetch`. Every chunk and joined file is sha256-checked.
20. **Screenshot baselines come only from the pinned Playwright image** (`pnpm test:e2e:snapshots`, [e2e/README.md](e2e/README.md)), which CI's Chromium job also runs in. No diff tolerance, and no catalogue text in a system font.
21. **A tool is a manifest plus a run function, built on `@anypdf/tool-kit`** ([README](packages/tool-kit/README.md)): `manifest.ts` (zod/mini options, no engine imports) is listed in `src/tools/manifests.ts`, `run.ts` in `src/tools/modules.ts`, strings in `tools.json` under `tools.<ID>`. Don't hand-build forms, downloads or result panels in a tool. Start a tool with `pnpm new:tool` (P1-24); its content entry stays `draft: true`, unpublished, until the copy and run are real.
---

## Log

### 2026-12-22 · What a page still does after `load`, and how specs wait for it (`settle`) · `testing` `ci` `browser` `pwa`
- **Context:** fix/e2e-flakes-dec22: WebKit back-to-back navigation failures, Firefox `networkidle` hangs, the intake launch flake.
- **Learning:** After `load` a page of this site still (1) installs the service worker on the first page of a context (precache of ~130 files, then `clientsClaim()`), (2) hydrates `client:idle` islands (the "new version" notice on app and tool pages) and app screens' lazy chunks, and (3) lays out late text and fetches its fonts (non-Latin pages always; the e2e build's en-XA name `Ëñğļîšħ` pulled Instrument Sans latin-ext onto every page, which production never does, so it is now Latin-1 only). A `goto` that starts during any of these can fail in Playwright's WebKit ("internal error", hang) or make Firefox log a service-worker "unexpected error" for the cut-off request. `networkidle` doesn't see the precache, can never fire in Firefox when the worker claims the page mid-request (1 in 300 fresh `/hi/` loads), and costs ≥0.5 s a page (the en-XA overflow loop spent ~10 of its ~15 s there). The viewer also navigated itself (`location.replace` to the saved language on a launch) while PDFium's 7.9 MB wasm was still downloading for the warm-up, the same WebKit pattern; it now skips the warm-up when it is about to hand off (`?source=file|share`).
- **Do / Don't:** Between navigations call `settle(page)` from `e2e/lib/settle.ts` (`{ javaScriptEnabled: false }` in no-JS tests); after opening an app route use `settleScreen(page, route)`. Don't use `waitForLoadState('networkidle')`. Don't treat `[data-app-route="viewer"]` as the viewer being ready: the Suspense fallback carries it too. Measured (WebKit, pinned image, fresh context per sequence of back-to-back `goto`s): 8 processes over the app routes, `load` only 2 of 320 sequences failed, `settle` 0 of 320; public pages 0 of 120 with the worker wait vs 1 of 120 at `load`. After `settle` (with the island wait) no page of `/ja/viewer/`, `/ja/workflows/`, `/en/workspace/`, `/en/merge-pdf/`, `/de/` requested anything more, in Firefox or WebKit (6 of 6 each).
- **Source:** Verified (probes on this branch; CI runs 51039872345, 51041582800, 51046072885, 51051646611). The intake launch cause (viewer warm-up during its own navigation) is **Inferred**: not reproduced locally in 40+ runs. The intake teardown timeout is still unexplained (still-open.md).

### 2026-12-22 · Integrating a round in one batch: what only the combination showed · `process` `testing`
- **Context:** the owner asked to stop merging each branch as soon as it finished, because every merge forced the still-running sessions to re-merge main and re-run CI. P1-16, P1-18, P1-22 and P1-24 finished against a frozen main (70510c3) and were integrated together on 2026-12-22.
- **Learning:** each branch was green alone, but the combination needed three real edits: (1) P1-16 (drop anywhere, paste) and P1-22 (batch) both rewrote how `ToolApp.tsx` accepts files: one `addFiles` now serves every entry point and adds files to a running batch; (2) P1-18 turned `/settings/` from a placeholder into a real screen and dropped P1-16's `ToViewer` handler with it, so a file dropped on Settings went nowhere (caught by `e2e/intake.spec.ts`); (3) README and catalogue sections from all four, checked key by key.
- **Do / Don't:** Start a round's sessions together, freeze main until they all finish, then integrate here in one batch: merge one by one, compare every shared catalogue section and `still-open.md` item against each branch, run `pnpm check`, `pnpm new:tool:check --build`, `pnpm build && pnpm size` and the e2e locally, then push once and watch main's CI. Merge a branch early only when others must build on it.
- **Source:** Verified (this integration; `e2e/intake.spec.ts:134` failed before the AppShell fix and passed after)

### 2026-12-22 · File intake: one storage instance per screen, cache-backed share files · `browser` `pwa` `memory` `perf` `testing` `decision`
- **Context:** P1-16 file intake (`apps/web/src/intake/`, branch `feat/P1-16-file-intake`).
- **Learning:**
  1. Two `openAppStorage()` calls racing in one page fail: both OPFS probes write and remove the same `__probe` entry, and one gets "OPFS remove failed" (`StorageError`). Worse, each open runs `reconcile()`, which can remove a blob another instance has written but not yet recorded. The viewer's start-up and a share arriving at once hit the first case; the viewer now keeps one storage promise per screen (still-open.md, "Workspace in two tabs").
  2. Passing the whole `errors` namespace to an island costs about 5.7 KiB gzip per page; on the 36 precached app pages that was +210 KiB of precache. P1-16 first picked only intake's two keys, but P1-21 (merged the same day) passes the whole namespace to the app shell because the viewer shows `describeError`'s password copy, so the pick was dropped at the merge. A pick per island still saves that much where an island shows a known, small set of classes; a missing key throws (`MissingMessageError`), so test the pick.
  3. A `Blob` from `(await cache.match(url)).blob()` stays readable after the cache entry is deleted (Chromium), so the viewer can take a share batch, delete it, and still open and store the files.
  4. In the memory fallback each `openStorage()` instance has its own bytes, so a file stored on one screen is gone on the next. Intake keeps the `File` in the page (`keptFile(id)`), and the viewer reads that before the storage.
  5. `launch_handler: focus-existing` sends an "Open with" to whatever page the open app window shows; only the viewer reads launches, so the manifest now says `navigate-new` (ADR-0009 §6).
  6. Playwright: `page.dispatchEvent(selector, 'drop', { dataTransfer })` with a `DataTransfer` made by `evaluateHandle` drives window drop listeners in Chromium; `new ClipboardEvent('paste', { clipboardData })` carries files. Synthetic drops never make the browser open the file, so "the page didn't navigate" proves nothing about the guard: assert on what the guard kept (`window.__anypdfEarlyDrops`) instead. Firefox copies a synthetic `ClipboardEvent`'s `clipboardData` into an empty transfer (0 items, 0 files, probe in the pinned image), so a scripted paste carries no files there: detect it in a capture listener and skip.
  7. A screen registers its intake handler in an effect, which runs after the screen paints. The host first turned page drops on only once a screen had registered (and the host had re-rendered), so a drop in that gap was prevented and lost: `e2e/intake.spec.ts` "an image goes to the workspace…" failed 1 in 3 in WebKit, with the viewer showing and no notice. The host now always takes drops and keeps them until a screen registers; only the overlay waits for one.
- **Do / Don't:** Open storage once per screen and pass the instance around. Never drop input on the floor while a screen starts: queue it. Send islands only the messages they render. Test a drop guard by what it stores, not by the URL.
- **Source:** Verified (probe in Chromium: `StorageError: OPFS remove failed` from `OpfsBlobStore.open()` before the fix; `pnpm size` precache 1404.6 → 1615.1 KiB with the whole namespace, 1424.3 KiB with the pick; probe reading a deleted cache entry's blob; `e2e/intake.spec.ts` and `e2e/pwa.spec.ts` in Chromium, Firefox and WebKit in the pinned image, 2026-12-22)

### 2026-12-22 · Memory in Playwright's Chromium: the default context keeps OPFS in RAM; a worker's Blob stays until its GC · `memory` `browser` `testing` `perf`
- **Context:** P1-22 batch mode, `e2e/batch.spec.ts` `@perf` test (100 synthetic files of 3 MB through Rotate PDF, then a 300 MB ZIP), PSS of every Chromium process read from `/proc/<pid>/smaps_rollup`.
- **Learning:**
  1. Playwright's default Chromium context is off the record, and there Chromium keeps OPFS in the **browser process's memory**: with every output written to OPFS, the browser process still grew 224 → 372 MiB from file 25 to 100. In a persistent profile (`launchPersistentContext`, on disk like a person's browser) it stayed at about 50 MiB.
  2. In a worker, `new Blob([bytes])` puts a copy in Chromium's browser-process blob storage that stays until the worker's next garbage collection, even after the Blob is written to OPFS and dropped. `OpfsBlobStore.write` now writes bytes straight to the sync access handle, and the tools worker never wraps spilled outputs in a Blob.
  3. Building the 300 MB ZIP through a `ReadableStream` (fflate chunks written with `createWritable`) left hundreds of MiB of chunk garbage in the renderer and worker (+73 to +177 MiB in CI run 51025404662). `zipInto` writes it synchronously through sync access handles with one reused 1 MiB buffer: the ZIP step then measured −68 to +10 MiB against the batch's peak (pinned Playwright image, 5 runs).
  4. The total over all processes swings by ±50 MiB with garbage collection, so a slope or "end minus start" on it is noise at this scale (slopes 0.15–1.14 MiB per file across runs of the same build). The browser process is steady: 47–49 MiB before the batch and 50–55 at its peak in 5 runs; the control without spilling reached 354 (+608 from its start), with the total at 1347 MiB after the ZIP. The test asserts the browser process (< 32 MiB growth) and the ZIP step against the batch's peak (< 100 MiB).
  5. `--repeat-each`/a file filter on a `@perf` spec also runs every test of the projects it depends on (`playwright.config.ts`); run it alone with `--project=chromium-perf --no-deps`.
- **Do / Don't:** Measure memory in a persistent Chromium profile, per process tree, never in Playwright's default context, and check a bound by running the same test with the fix turned off. Keep large outputs out of Blobs and streams in workers: write bytes to OPFS through a sync access handle. Don't trust the renderer's JS heap alone: blob data lives in the browser process.
- **Source:** Verified (probes and `e2e/batch.spec.ts` `@perf` in the cloud container and in the pinned Playwright image via `pnpm test:e2e:docker`, Chromium with Playwright 1.63, 2026-12-22; CI run 51025404662 for the stream ZIP)

### 2026-12-22 · Batch mode: one run per file, names unique in file order, outputs spilled to OPFS `tmp/` · `decision` `memory` `ux`
- **Context:** P1-22 (`feat/P1-22-batch`), [packages/tool-kit](packages/tool-kit/README.md) `Batch`, `BatchReport`, `zipInto`.
- **Learning:**
  1. Batch applies to tools with `batchable: true` that take one file per run (`defineTool` now refuses `batchable` with `inputs.min > 1`): Rotate PDF now. Merge is many-to-one and not a batch tool.
  2. Names are made unique over the whole batch **in file order** at each snapshot, not as files finish, so the tenth `scan.pdf` is always `scan-rotated (10).pdf` whatever the completion order of two parallel runs.
  3. The tools worker opens the OPFS folder `tmp/` (`OPFS_TEMP_DIR`, cleared by "clear all data"; `reconcile()` only looks at `files/`) and returns each output as a disk-backed `File`; the batch ZIP is written there by `zipInto` (fflate's `Zip` + `ZipPassThrough`, synchronous, no blob-URL workers) through sync access handles (`openReader`/`openWriter`) and one reused 1 MiB buffer; `zipStream` (pull-based) is the fallback when an entry isn't stored. Keys start with the batch's random prefix; `dispose()` removes them, and entries older than a day are removed by the next batch's worker.
  4. Without OPFS (ephemeral WebKit, some private modes) outputs stay in memory, as in a single run.
  5. Passwords (P1-21, merged the same day): `Batch` passes its `passwords` provider (the island's `usePasswordPrompt().ask`) to each file's `runTool`, so a locked file asks while the other run goes on; a cancelled prompt (or no provider) ends the file as `needs-password`, and "Try again" asks again.
- **Do / Don't:** Run per-file tools in batch through `Batch`, never a loop over `runTool` in an island. Give the island the `errors` namespace (`ToolLayout` does) for per-file messages. Make a new batchable tool accept one file per run.
- **Source:** Verified (`packages/tool-kit/src/batch.test.ts`, `zip.test.ts`; `e2e/batch.spec.ts` in Chromium, Firefox and WebKit, 6 repeats each, 2026-12-22)

### 2026-12-22 · Scaffolder: generate into the real tree and restore, draft content entries, Prettier's API · `process` `testing` `ci` `decision`
- **Context:** P1-24 (`feat/P1-24-new-tool`), `pnpm new:tool` in [tools-cli/src/new-tool](tools-cli/src/new-tool/).
- **Learning:**
  1. The acceptance check (`pnpm new:tool:check`) writes the generated tool into the working tree, runs the real commands (Prettier, ESLint, token guard, `i18n:check`, `typecheck`, Vitest, `playwright --list`, `--build`), then deletes the created files and writes the edited ones back from a snapshot. A temporary copy of the repo would need `node_modules` (pnpm's symlinks) and turbo caches; in place it takes about 30 s with the build. It proved it can fail: a colour literal in the generated `run.ts` and a `@playwright/test` import in the spec both failed Lint.
  2. A tool needs an English content entry from the moment it has a slug (P1-31), but placeholder copy must not ship. `draft: true` (a `z.literal(true).optional()` in `toolSchema`) makes `resolveContent` count the entry and leave the tool out of every locale's `tools` list, so `[tool].astro`, home and footer skip it, no word count applies, and links to it from published entries, guides and formats are build errors. `ToolLayout.astro` filters `catalogue` (manifests) by `content.tools`, because a generated manifest is in the catalogue before its page exists.
  3. Generated files go through Prettier's API (`prettier.resolveConfig` + `format` with `filepath`), so they pass `format:check` whatever the templates' layout; YAML strings come out single-quoted.
  4. `tools.test.ts` asserted Merge's "Continue with…" targets with `toEqual(['ORG-06'])`; any new PDF-in tool broke it. It is `toContain` now.
  5. `playwright test --list <file>` needs no browser, but loads specs that need `wasm/dist/pdfium` (run `pnpm wasm:build pdfium` first). A file-level `test.skip(condition, reason)` with a synchronous condition (here: the content entry still says `draft: true`) keeps a stub spec listed and skipped.
  6. The check earned its place on the first merge after it landed: the workspace's "Use in tool…" (P1-25, merged in parallel) built its tool list from `catalogue.ids()` with `toolOf()`, which throws for a draft, so with a generated tool every app page failed to build ("No en content for tool ORG-02"). `AppPage.astro` now filters to `content.tools`; reverting that makes `pnpm new:tool:check --build` fail.
- **Do / Don't:** Add a tool with `pnpm new:tool`, not by copying a sample. When the tool framework or the samples change shape, change `tools-cli/src/new-tool/templates.ts` in the same branch and run `pnpm new:tool:check --build`. Never list `catalogue` tools with links without checking the tool has a published page. Delete `draft: true` only with real copy and a real run.
- **Source:** Verified (`tools-cli/src/new-tool/new-tool.test.ts`, `apps/web/src/site/content.test.ts`; `pnpm new:tool:check --build` locally, and failing with the two injected rule breaks, 2026-12-22; GitHub Actions runs 51024092395 and 51029323455 (with P1-21 merged), attempts 1 and 2 each: all 8 jobs green, 0 flaky, the check step about 30 s)

### 2026-12-22 · Workspace "Use in tool…": hand off by id with `keep`, results come back as new files · `decision` `memory` `ux` `testing`
- **Context:** P1-25 follow-up (`feat/P1-25-use-in-tool`): wiring the workspace's "Use in tool…" to the P1-13 tool framework.
- **Learning:**
  1. P1-13's "Continue with…" moves files: `receiveHandoff` deletes what it was handed, and so does a discarded record. Handing a workspace file over the same way would have deleted it. `handOffStored(files, session, from, to, ids)` writes the same `sessionStorage` record with `keep: true`: the tool page reads in-memory copies, and neither receiving nor discarding removes anything. `receiveHandoff` reports `kept`, which the tool page uses to say "from the workspace" and to offer "Save to workspace".
  2. **Decision: a result goes back as new files, never as a version of the input.** A run can take several inputs and give several outputs (Merge, Split), so "a version of which file" has no general answer, and the file the tool started from must stay exactly as it was. "Add a new version" in the workspace is still there for someone who wants that.
  3. The picker filters with `catalogue.toolsFor(file)` (MIME type, then extension, the same `acceptsFile` as `checkInputs`) inside the workspace's lazy chunk, so the manifests and zod/mini don't load with the app shell; the localised tool names and URLs come from `AppPage.astro` (content collection + `slugs.toolSlug`), because an island can't read content collections.
  4. "Use in tool…" is hidden while the workspace keeps files in memory only: the tool page is another document and can't read them.
- **Do / Don't:** Hand stored files that belong to someone else (the workspace, later workflows) with `handOffStored`, never `handOff`. When a test claims "nothing was deleted", compare the raw IndexedDB records and the OPFS listing before and after, and prove it fails: with `discard` ignoring `keep`, the workspace e2e test fails on the first storage comparison.
- **Source:** Verified (`packages/tool-kit/src/handoff.test.ts`, `apps/web/src/app/workspace/tool-choices.test.ts`, `e2e/workspace.spec.ts`: Chromium locally, Firefox and WebKit 3 × each in the pinned Playwright image, 2026-12-22; the failure check above; GitHub Actions run 51030467643, attempts 1 and 2: all 8 jobs green, 0 flaky)

### 2026-12-22 · Clear-all: empty the service worker's database, and delete caches again if the worker writes one back · `pwa` `browser` `testing`
- **Context:** P1-18 Settings → Clear all data; `e2e/settings.spec.ts` under `--repeat-each=6 --workers=4`.
- **Learning:** Two races with the service worker. (1) Workbox's `ExpirationPlugin` keeps a `workbox-expiration` IndexedDB database and the worker holds it open, so `deleteDatabase` stays blocked: clear-all waited its 5 s timeout and reported "partial" (5 of 6 runs under load). (2) A runtime cache (`anypdf-fonts`) the worker was still filling for the first visit came back after the delete (1 of about 100). (3) Firefox under load resolves `registration.unregister()` to `false` for a registration it removes anyway (`storage.spec.ts:205`, 2 of 100 at 6 workers, also on main).
- **Do / Don't:** When the offline app is kept, empty the worker's databases (`OFFLINE_APP_DATABASES`) through our own connection instead of deleting them; delete caches in up to 3 passes; count unregistered workers from what `getRegistrations()` lists afterwards. Don't trust a clear-all test that passes alone: run it with other storage specs at 4 workers. To find the cause, log `indexedDB.databases()` and `caches.keys()` right after the report.
- **Source:** Verified (`packages/storage/src/clear.ts`; 0 of 432 failed in Chromium and 0 of 400 in Firefox after the fix)

### 2026-12-22 · Build-time data for pages: a Vite virtual module collected in Node · `process` `licensing`
- **Context:** P1-18 licences page and `/third-party-licenses.txt`.
- **Learning:** Astro page modules are bundled by Vite SSR, so `import.meta.url`-relative file reads in them point into the build output. A Vite plugin whose `load()` runs in Node (`thirdPartyVitePlugin` in `apps/web/scripts/lib/third-party.ts`, like `virtual:anypdf/engines`) can read the repo and hand the page plain JSON.
- **Do / Don't:** Collect repo files in a virtual module's `load()`, not in the page. Keep one list of what is served (`servedPacks()`, `SERVED_ENGINES`) and generate notices from it, so a test can compare the page against the same list.
- **Source:** Verified (`e2e/licences.spec.ts`, `apps/web/scripts/lib/third-party.test.ts`)

### 2026-12-22 · The licence gate's package list is wider than what ships · `licensing` `testing`
- **Context:** P1-18: comparing the licences page's npm walk with `pnpm licenses list --prod --recursive`.
- **Learning:** The gate lists every workspace package's production dependencies, including ones that are types or build-time only (`@types/react`, `csstype`, `typescript`, `postcss-value-parser`), which `apps/web` never ships. The page follows `apps/web`'s `dependencies` through `node_modules` instead. Copyright lines must be parsed from statements only (`Copyright (c) 2020 …`, `© 2020 …`): a loose regex picks up Apache licence prose.
- **Do / Don't:** When the two lists differ, add the package to `GATE_ONLY` in `third-party.test.ts` with its reason, or ship its notice; never drop the comparison.
- **Source:** Verified (`apps/web/scripts/lib/third-party.test.ts`)

### 2026-12-22 · App routes have two "Main" navigation landmarks · `a11y` `testing`
- **Context:** P1-18 axe check on `/settings/`.
- **Learning:** The app shell's `<nav aria-label="Main">` repeats the header's, so axe reports `landmark-unique` on every app route. Viewer and settings specs scope axe to their screen with `.include()`.
- **Do / Don't:** Scope axe to the screen under test until the shell nav is fixed (still-open.md).
- **Source:** Verified (`e2e/settings.spec.ts`)

### 2026-12-22 · Passwords: one provider per screen, errors name the input, uncontrolled field · `ux` `testing` `decision`
- **Context:** P1-21 (`feat/P1-21-password-prompt`), `packages/tool-kit/src/passwords.ts`, `PasswordDialog` in `@anypdf/ui`.
- **Learning:**
  1. A run only knows which file needs a password if the error says so. Tools open every input with `ctx.openInput(i)`, which adds `details.input` to any engine error; the runner asks for that file and runs again with `ToolInput.password`. A batch (P1-22) or a workflow step calls `runTool` per file with the same `PasswordProvider`.
  2. A controlled React `<input>` mirrors its value into the `value` attribute, so a typed password would sit in the DOM markup (`page.content()` shows it). The password field is uncontrolled, read on submit and emptied at once; the e2e leak test also searches the page HTML.
  3. Some engines answer a wrong password with `password-required`, so a second "required" after a password was tried is shown as "wrong" (`reasonFor`).
  4. Decision: "Keep this password on the result" is ticked by default (dropping protection should be a choice, and the box says before the run that the password is reused); a failed re-encrypt fails the run rather than hand over an unprotected file. The app has no qpdf runtime yet, so the dialog says the result will have no password (`appHasQpdf()`).
  5. The leak test is proved: writing the password to `sessionStorage` from the prompt made it fail ("bench-user in stored").
- **Do / Don't:** Open inputs with `ctx.openInput` and assemble with `ctx.part(i)`; never read `input.password` in a tool. Ask for passwords only through a `PasswordProvider` (`usePasswordPrompt` in React). Keep password fields uncontrolled. Corpus passwords (`bench-user`) are common words: use a distinctive typed value when testing for leaks.
- **Source:** Verified (`packages/tool-kit/src/passwords.test.ts`, `apps/web/src/tools/tools.engines.test.ts` on pdf-lib + qpdf 12.4.3, `e2e/passwords.spec.ts` in Chromium locally and Firefox + WebKit in the pinned image, 2026-12-22)

### 2026-12-22 · Every page downloaded every script's font for the language switcher; fewer WebKit navigation errors, not none · `fonts` `perf` `i18n` `testing` `browser`
- **Context:** P1-27 follow-up (`fix/P1-27-script-font-downloads`), still-open.md "WebKit e2e: a navigation can fail or hang".
- **Learning:**
  1. **Cause confirmed.** The language switcher and the root chooser write each language's name with `lang=…`, and `base.css` gives `[lang]` elements `var(--font-body)`, which `:lang()` points at the script's Noto font. So every page, English included, downloaded Noto Sans Arabic, Noto Sans Devanagari, 3 Noto Sans SC slices and 2 Noto Sans JP slices after load: **9 files, 1,693 KiB** per page in the production build (10 files, 1,705 KiB in the e2e build, whose pseudo-locale name adds Instrument Sans latin-ext). Removing only the links' `lang` attributes (a `page.route` rewrite) took `/en/`, `/en/rotate-pdf/` and `/` to 3 files in the e2e build. Measured in Chromium until network idle.
  2. **Fix:** a token `font.language-name` (the Latin body stack, which no locale overrides) on `a[data-locale-link][lang]:not([aria-current='true'])`. `lang` stays (screen readers; Han glyph choice), the other scripts fall back to system fonts, the current language keeps the page's fonts. Production build after: `/en/`, `/en/rotate-pdf/`, `/` **2 files, 89 KiB**; `/ar/` 3 files, 246 KiB; `/hi/` 3, 203 KiB; `/ja/` 4, 613 KiB; `/zh-hans/` 5, 900 KiB (the locale's own name still pulls 3 SC slices, still-open.md "CJK font slices"). In the pinned image the names draw in FreeSerif (Arabic), FreeSans (Devanagari) and WenQuanYi Zen Hei (CJK), no tofu; in the cloud container DejaVu Sans, FreeSans, WenQuanYi.
  3. **Detecting tofu in Chromium:** `CSS.getPlatformFontsForNode` reports a missing glyph under the stack's first local font (Liberation Sans here), not as an error. The test appends a link with an unassigned code point (U+F2000) to learn that font, then asserts no name uses it.
  4. **WebKit link: one trigger, not the only one.** Probe in the pinned image (WebKit 26.6, Playwright 1.63, 4 processes × 60 sequences of 4 back-to-back app-route `goto`s waiting for `load` only, fresh context each): main 24 of 240 sequences failed (17 internal error, 10 timeouts, 1 frame load interrupted), branch 12 of 240 (8 internal error, 4 timeouts); with service workers blocked, main 15 and branch 5 of 240. So the font downloads roughly halved the failures; what else a page loads after `load` (service-worker precache, lazy app chunks) still triggers them. Specs: `seo.spec.ts:64,75,84` + `i18n.spec.ts:63` × 25 at 4 workers: main 1 internal error in 100 (`seo.spec.ts:84`), branch 0 in 100. Too few to show a difference by itself.
- **Do / Don't:** Text in another language that is only a label (a language name) uses `font.language-name`, never the script's web font; text that is content in that language keeps `[lang]` → `--font-body`. When adding `lang` to an element on every page, measure the page's font requests until network idle (`e2e/fonts.spec.ts` "downloads only the fonts its own content needs" fails if a page fetches a script it doesn't show). Keep the WebKit network-idle waits between navigations: the font fix didn't remove the internal errors.
- **Source:** Verified (Chromium request probes of the production and e2e builds of main and this branch; `e2e/fonts.spec.ts` new tests fail with the rule reverted, pass with it; WebKit probe and spec runs in `mcr.microsoft.com/playwright:v1.63.0-noble`, 2026-12-22). Inferred: that systems without a script font are rare among people choosing that language.

### 2026-12-21 · Warm PDFium workers one at a time; an unmounting screen must not leave a rejected read · `browser` `engine` `testing` `ci`
- **Context:** P1-17 CI run 50846343828, attempt 2: `site.spec.ts:136` ("app routes mount…", en and ar) flaky in Chromium. Reproduced at 6 workers on 4 cores: 8–11 of 80 failed.
- **Learning:** Two causes. (1) The viewer warmed one PDFium worker, then all the others together; two concurrent `.wasm` fetches still made Chromium abort one streamed compile ("Response body loading was aborted", 7 of 80). Warming one at a time, each after the previous is ready, gave 0 of 160, and the first page is unchanged (it needs one worker). (2) The workspace's mount effect closed its Dexie database on unmount while `load()` was still reading, and that promise had no handler: an uncaught `DatabaseClosedError` (its minified message is just "r") when a test leaves `/workspace/` at once (1 of 60 probes). It now ignores the rejection once unmounted.
- **Do / Don't:** Don't start several PDFium workers at once (`warm(pool)` does); step through `warm(pool, n)`. In a mount effect that closes a resource on cleanup, catch what in-flight work on it rejects with after unmount. A console- or pageerror-clean test that hops routes is where these show; reproduce with `--repeat-each=40 --workers=6`.
- **Source:** Verified (local Chromium repro before and after, 2026-12-21; probe logging `pageerror` name and message; GitHub Actions run 50854690816, attempts 1 and 2: all 8 jobs green, 0 flaky)

### 2026-12-21 · Timing tests need the CPU to themselves; Linux WebKit can't hold 30 fps on any page · `testing` `perf` `browser` `ci`
- **Context:** P1-17 rebase onto main (`feat/P1-17-viewer-2`), first runs of `e2e/viewer.spec.ts` in Firefox 155 and WebKit 26.6 (Playwright 1.63, 4-core cloud container).
- **Learning:**
  1. The viewer's cold first page of 1,000 took 0.6–1.1 s in Firefox and WebKit **while other spec files ran on parallel workers**, and 0.3–0.6 s alone (Chromium 0.3–0.5 s either way). The serial describe kept the viewer's own tests apart, not the rest of the suite. Fixed by tagging timing tests `@perf` and running them in `<browser>-perf` projects that depend on the browser projects (`playwright.config.ts`), chained one browser at a time.
  2. `--repeat-each=N` runs the repeats of a serial describe on parallel workers: add `--workers=1` when measuring, or the measurement is of contention.
  3. Playwright's WebKit on Linux paints in software: an empty 2,000,000 px gradient scroller scrolls at median 37 ms, p95 43 ms per frame (Chromium 16.7, Firefox 33). Frame budgets in WebKit say nothing about the app.
  4. Neither Firefox nor WebKit has `longtask` in `PerformanceObserver.supportedEntryTypes`; observing it silently records nothing, so a "0 long tasks" check passes there without measuring.
  5. `context.grantPermissions` knows `clipboard-read` + `clipboard-write` in Chromium, only `clipboard-read` in WebKit, and neither in Firefox (it throws "Unknown permission"); Firefox's Playwright profile reads the clipboard without one.
  6. WebKit can resolve `requestFullscreen()` and deliver the entering `fullscreenchange` only after Escape, with `fullscreenElement` already null (14 of 20 runs), and the page never gets the Escape `keydown`. Code that waits for the entering event to know it is in full screen misses the exit; treat a resolved request as entered.
- **Do / Don't:** Tag any test with a time or frame budget `@perf`. Check `supportedEntryTypes` before asserting on an entry type, and scope the assertion by browser with the reason in the test. Don't judge frame rates in Playwright's Linux WebKit; measure in real Safari.
- **Source:** Verified (probes and `e2e/viewer.spec.ts` runs in the cloud container, 2026-12-21; presentation test 20 of 20 in WebKit after the fix, 6 of 20 before; GitHub Actions run 50854690816, attempts 1 and 2, the `@perf` projects passing in all three browsers)

### 2026-12-21 · WebKit runs a module worker's entry twice when its own lazy chunk imports it · `browser` `engine` `testing` `ci`
- **Context:** P1-13 rebase onto main; first run of `e2e/tools.spec.ts` in Firefox and WebKit. Firefox passed; all four WebKit tests failed with "An engine this tool needs is missing" or `internal` instead of `password-required`.
- **Learning:**
  1. Rolldown put the code the tools worker shares with its lazy pdf-lib chunk (`engine-api`: `EngineError`, `toEngineError`; `fflate`) into the worker's entry file, so the lazy chunk did `import … from "./tools.worker-<hash>.js"`. Chromium and Firefox reuse the running entry module; WebKit 26.6 fetched and ran the entry a second time (two requests in the trace). The second copy called `exposeJobWorker` again, so every job got two answers and the second instance's "The worker was not initialised" (`engine-unavailable`) could win; and the lazy chunk's `EngineError` was the second copy's class, so `instanceof` failed and `password-required` became `internal`.
  2. Rolldown's `codeSplitting.groups` with `minShareCount: 2` did not move those modules (a module the entry already loads seems not to count as shared to its dynamic import, **inferred**). A group with `test` does, but its default `includeDependenciesRecursively: true` dragged 156 KB of pdf-lib-only code into the eager chunk. The fix names the shared modules (`engine-api`, `fflate`) with `includeDependenciesRecursively: false` in `vite.worker.rolldownOptions` (`apps/web/astro.config.ts`); pdf-lib stays lazy (chunk size unchanged), and pdfium/qpdf workers get a 2 KB `worker-deps-*.js` each.
  3. In ephemeral WebKit (no OPFS) "Continue with…" correctly shows "could not be passed to the next tool"; the spec runs WebKit in a persistent context like `packs.spec.ts`.
- **Do / Don't:** Never let a worker's lazy chunk import the worker entry: postbuild now fails the build if any `_astro/*.js` imports a `*worker-<hash>.js` entry (`apps/web/scripts/lib/worker-chunks.ts`). When a new lazy import in a worker shares another module with the entry, add it to the `worker-deps` group. Run new worker code in WebKit before calling it done; Chromium hides this.
- **Source:** Verified (WebKit 26.6 / Playwright 1.63 probe of the built site, worker messages logged; postbuild fails with the group removed and passes with it; `e2e/tools.spec.ts` 3 browsers × 8 repeats green, 2026-12-21; GitHub Actions run 50853533238, attempts 1 and 2: all 8 jobs green, 0 flaky)

### 2026-12-21 · Font-swap CLS: fallback faces sized on lowercase letters, and hinted Linux snaps web fonts to whole pixels · `fonts` `perf` `testing` `ci`
- **Context:** P1-31, CI run 50780799243: `e2e/fonts.spec.ts` "/en/guides/make-a-pdf-small-enough-to-email/" at 1280 px failed on all 3 attempts in the Chromium job (CLS 0.01153, limit 0.005), passing locally (0.00001). Reproduced exactly with `pnpm test:e2e:docker`.
- **Learning:**
  1. **The shift:** the guide's lead paragraph took 2 lines in the fallback face and 1 in Instrument Sans, so everything below moved 24 px up (layout-shift sources probe). Not this page's markup: on every page the sans fallback was wider than the web font (+1.5 to 1.9 % locally, +2.4 to 2.9 % in the image); the guide just has a line close to its wrap point.
  2. **Cause 1, the metric:** `avgWidth` was a lowercase-letter-frequency average without kerning. On the site's real copy it made the sans fallback about 1.5 % too wide (Instrument Sans kerns tighter than Liberation Sans; capitals, digits and punctuation weren't counted). Now `fonts.py` shapes `fonts/fallback-sample.txt` (our English page copy) with HarfBuzz (uharfbuzz 0.57.0, pinned) for both the web and local fonts.
  3. **Cause 2, weights:** fallback faces existed only for 400 and 700, so 600 text (h2, h3, labels) matched the 700 face, sized for the bold web weight (about 1 % too wide), and 500 matched the 400 face. Every weight a text role uses (400, 500, 600, 700) now has its own face, aliasing the nearest local face (`nearestLocalFace` in `scripts/build.mjs`; test in `test/fonts.test.ts`).
  4. **Cause 3, the environment:** the cloud container's fontconfig has `12-unhinted-grayscale.conf` (no hinting), so Chromium lays text out at fractional advances. The Playwright image has Ubuntu's desktop default (hintslight, RGB): Chromium then snaps web fonts and `local()` fallback faces (not a plain system font) to a whole-pixel size and whole-pixel advances. A size-adjust of 103.24 % at 16 px became 17 ppem (+2.6 %); a corrected 101.37 % stays 16 ppem, but rounding then made it 3 % narrower. So `size-adjust` moves in about 3 % steps there and no metric fixes it. `text-rendering: geometricPrecision` (token `font.rendering`, on `html, body` and form controls in `base.css`) gives exact fractional advances in that mode too; macOS and Windows already lay out that way. It changed every `ui.spec.ts` baseline (fractional glyph positions; two pseudo images ±1 px from one re-wrap), regenerated in the image and checked by eye.
  5. **Result (pinned image, 3 repeats):** guide at 1280 px 0.01153 → 0.00030; local and image numbers are now identical. Trade-off: short header words (Workflows, Settings, Light) are 2–7 % narrower in the fallback than in Instrument Sans whatever the average, so shrink-wrapped header items slide sideways on the swap: pages at 360 px went from 0.00000 (image) / 0.00005 (local) to 0.00061, still 8× under the limit. `/en-xa/` at 360 px is the highest, 0.0030–0.0033, about as before (0.0027–0.0032).
- **Do / Don't:** When a font-CLS failure appears only in CI, reproduce in the pinned image before touching copy: the cloud container renders text differently (no hinting). Measure fallback/web width ratios over a page's text (a nowrap span per element) before blaming one line. Don't reword copy to dodge a wrap point, and don't size fallbacks on letter-frequency tables. Keep `text-rendering` on the root from `font.rendering`. If `fallback-sample.txt` changes, re-measure the local fonts with `fonts.py measure-fallback` too.
- **Source:** Verified (layout-shift and width probes in `mcr.microsoft.com/playwright:v1.63.0-noble` and the cloud container, 2026-12-21; `fc-match -v` in both; `e2e/fonts.spec.ts` 3 × in the image and 2 × locally; `pnpm test:e2e:snapshots`; GitHub Actions runs 50843670860 and 50847073767, attempts 1 and 2 each: all 8 jobs green, 0 flaky)

### 2026-12-21 · Content collections: `astro:content` types on a fresh checkout, static React content, copy near a line break · `i18n` `testing` `ux` `decision`
- **Context:** P1-31 (`feat/P1-31-content-collections`), `apps/web/src/content.config.ts`, `src/site/content*.ts`.
- **Learning:**
  1. `astro:content` is typed only by `.astro/content.d.ts`, which `astro sync` writes after type-aware lint in CI. `src/env.d.ts` declares a minimal `getCollection` overload (it merges with the generated ones); `content.config.ts` imports `defineCollection` from `astro/content/config` and `z` from `astro/zod` (zod 4), which are real typed modules. Only `.astro` files call `getEntry`/`render`.
  2. Keep the rules out of Astro: `resolveContent()` is a pure function of the entries (unit-tested); `content-store.ts` feeds it once per build. A `ContentError` thrown in `getStaticPaths` fails `astro build` with every problem listed (checked by marking `es` complete).
  3. A React component rendered from Astro without a `client:` directive is static HTML with no JS, so `@anypdf/ui`'s `HowToSteps`/`Faq` work on public pages inside a `UiProvider` given `islandMessages(locale, ['ui'])`. Import components from `.tsx` by name in `.astro` (a default import of a named export fails the build).
  4. The `/dev/ui/` catalogue is inside `.site-main`, so site list rules (`.site-main :where(ul, ol)`) also indent `@anypdf/ui` card lists there; P1-31 reset them and regenerated the `content-*` baselines in the pinned image.
  5. The font-swap CLS test (< 0.005) fails on real long copy when a line sits right at a wrap boundary: one guide paragraph took 2 lines in the fallback face and 1 in Instrument Sans (CLS 0.0068 at 1280 px), and a long breadcrumb wrapped to a second row at 360 px (0.053). The breadcrumb is now one line with an ellipsis on the current page (exempted in `e2e/i18n.spec.ts`'s clip check); the paragraph was reworded.
- **Do / Don't:** Write page copy in `src/content/`, never in catalogues (catalogues keep UI labels and headings). Don't import `astro:content` from a `.ts` module that unit tests import. When the font CLS test fails on new copy, find the element with a layout-shift source probe before touching fallback metrics: it is usually one line at a wrap boundary.
- **Source:** Verified (`apps/web/src/site/content.test.ts`; `pnpm build` with `es` set to complete; Chromium e2e and `pnpm test:e2e:snapshots` in the pinned image, 2026-12-21)

### 2026-12-21 · After P1-06, `openStorage()` raises Dexie errors, not `storage/unsupported` · `ux` `browser` `testing`
- **Context:** rebasing P1-20 (`feat/P1-20-error-ux-2`) onto main after the P1-06 storage fix.
- **Learning:** `openStorage()` now keeps files in memory where OPFS is missing or has no root, so `storage/unsupported` no longer reaches an `ErrorPanel` from it; it is a state (`storage.files.persistent === false`) that the workspace shows as a notice. IndexedDB has no fallback: with none, Dexie rejects with `MissingAPIError` (a `DexieError`, not a `StorageError`), which `describeError` showed as an AnyPDF bug with "Report". It now maps `MissingAPIError` to `browser/unsupported` and `OpenFailedError`/`DatabaseClosedError` to `storage/unknown`. P1-23's diagnostics log records the same errors as `{ source, code }`; `apps/web/src/features/diagnostics/error-classes.test.ts` checks that `${source}/${code}` equals `classOf(error)` for every engine, storage and pack code (Dexie errors are `app/uncaught` there).
- **Do / Don't:** When a package changes how it fails, check what really reaches the caller (a probe in Node or the browser), not only its own error type. Map third-party errors by `name`, which survives structured clone.
- **Source:** Verified (probe: `openStorage()` in Node rejects with `MissingAPIError`; `packages/errors/src/errors.test.ts`, fails with the mapping removed, 2026-12-21; GitHub Actions run 50841204053, attempts 1 and 2: all 8 jobs green, 0 flaky, `repair.engines.test.ts` 4 tests on qpdf + PDFium)

### 2026-12-20 · A heavier app page makes back-to-back navigation tests flaky in WebKit and Firefox · `testing` `browser`
- **Context:** P1-25 branch CI: `theme.spec.ts:122` (hops `/en/privacy/` → `/en/workspace/` → `/de/`) flaked in Firefox (run 50606904653, worker "unexpected error" console messages for `/favicon.svg` and `/apple-touch-icon.png`) and in WebKit (run 50607997361, "WebKit encountered an internal error" on `goto`); 0 of 11 earlier Firefox runs.
- **Learning:** The workspace page now loads a lazy chunk and opens IndexedDB and OPFS after `load`, so a test that navigates away at once leaves requests in flight. WebKit can fail that navigation (memory.md 2026-12-19, item 5), and Firefox reports an intercepted request aborted by the navigation as a service-worker error, which the spec's problem list catches. Cause **Inferred**: neither was reproduced locally (30 isolated runs, 132 loaded); the fix follows the 2026-12-19 rule.
- **Do / Don't:** Any spec that visits app routes back to back waits for `networkidle` before each `goto`. When a page gains work after `load`, grep the e2e specs for loops over its URL.
- **Source:** Inferred (cause); Verified (the test passed 15 of 15 in the pinned image across three browsers with the wait)

### 2026-12-20 · Update notice flake: the idle island asked `getRegistration()` before the page had registered · `pwa` `testing` `browser`
- **Context:** Firefox `pwa.spec.ts:245` ("a new version shows the update notice…") flaky in P1-25 runs 50602988127 and 50603937817 (attempt 2 both), and once before (run 50452188257, still-open.md).
- **Learning:** `pwa-boot.js` calls `register()` after `load`, asynchronously. `PwaUpdate` hydrates `client:idle` and `watchForUpdate()` called `container.getRegistration()` once: when it ran before registration finished it got `undefined` and never listened again, so a later update showed no notice. A probe at the failure showed the waiting worker installed, a controller and both islands hydrated, yet no notice. It now waits on `container.ready`. In Firefox in the pinned Playwright image the test failed 8 of 20 on main and 11 of 20 on this branch before the fix, 20 of 20 passed after. A first guess (the island subscribing while the new worker was already installing, so `updatefound` had fired) was wrong: fixing that alone still failed in CI. That guard (`follow(reg.installing)`) is kept, as it is a real gap too.
- **Do / Don't:** Late subscribers (islands, lazy code) must wait for state that may not exist yet (`serviceWorker.ready`) and read current state, not take one look. Reproduce a CI-only Firefox or WebKit flake with `PW_BROWSERS=<browser> pnpm test:e2e:docker <spec> -g <title> --repeat-each=20`: the pinned image has all three browsers, nothing to install. Check a hypothesis against the repro before calling it the cause.
- **Source:** Verified (Docker Firefox 8/20 and 11/20 failing before, 20/20 passing after; unit tests in `apps/web/src/pwa/update.test.ts`)

### 2026-12-20 · Vite 8 writes dynamic imports with backticks: the precache missed the first lazy chunk · `pwa` `ci` `testing`
- **Context:** P1-25 branch run 50602233369: E2E (webkit) failed `pwa.spec.ts:205` ("works with the network off after the first load") on all three attempts; Chromium and Firefox passed.
- **Learning:** The workspace is the app's first `lazy()` chunk. Rolldown emits ``import(`./Workspace.….js`)`` with backticks, and `allImports()` in `apps/web/scripts/lib/precache.ts` matched only `'` and `"`, so the chunk (and the `?worker&url` storage worker, a string literal `/_astro/blob-worker-….js`) was not precached: offline, `/de/workspace/` showed the shell but not the screen. Chromium logged the failed load as `ERR_CONNECTION_REFUSED`, which the spec's problem filter ignores, and Firefox logged nothing; only WebKit's wording ("Could not connect to 127.0.0.1: Connection refused") got through. `allImports()` now follows backtick imports (not template expressions) and absolute `/_astro/*.js` literals, and the offline test asserts `[data-workspace="ready"]`, which fails in Chromium with the old regex.
- **Do / Don't:** When adding a lazy chunk or a worker, check `dist/sw.js` lists it, and give the offline test an assertion on what the chunk renders, not just the shell. Don't trust a console-error filter written for one browser's wording to catch the same failure in another.
- **Source:** Verified (`precache.test.ts`; `pwa.spec.ts` in Chromium fails with the old `precache.ts` and passes with the new; precache 83 → 86 URLs, 939 → 979 KiB gzip, in a build without pseudo-locales: the Workspace chunk, the storage worker and a chunk the workspace imports)

### 2026-12-20 · Workspace on the storage package: restore swaps keys, memory fallback still writes IndexedDB, delete is checked raw · `memory` `browser` `testing` `decision`
- **Context:** P1-25 workspace (`apps/web/src/app/workspace/Workspace.tsx`, `e2e/workspace.spec.ts`), branch `feat/P1-25-workspace`.
- **Learning:**
  1. `FileRepository.restore(fileId, versionId)` copies nothing: in one Dexie transaction the current bytes become a new version (dated with the record's `updatedAt`, when those bytes were made) and the restored version's blob key becomes current. `rename()` changes the record only and keeps `updatedAt`, because `update()` turns `updatedAt` into the next version's `createdAt`.
  2. In the memory fallback only the bytes are in memory: records still go to IndexedDB, and the next start's `reconcile()` drops them as orphans. So "files won't survive a reload" holds, but a second tab's start-up deletes the first tab's records (**Inferred** from the code; still-open.md).
  3. `@typescript-eslint/unbound-method` fails `useSyncExternalStore(store.subscribe, store.getSnapshot)` when the interface declares methods; `StorageEstimateStore` now declares function properties.
  4. Playwright's `filechooser` event fires for a hidden `<input type="file">` clicked from a button's handler, so specs can drive the real picker path instead of `setInputFiles` on the input (Chromium locally; Firefox and WebKit in CI).
  5. "Delete removes it from OPFS" is checked with the raw APIs: the record's and its versions' blob keys read from IndexedDB `anypdf` (`indexedDB.open` without a version, after the app has opened it) before the delete, then `files/` listed through `navigator.storage.getDirectory()`. Disabling the blob removal in `remove()` makes the test fail.
- **Do / Don't:** Use `restore()`/`rename()` instead of re-putting bytes. Open the workspace's storage only through `openAppStorage()`. New app screens load as their own chunk from `AppShell.tsx` (`lazy`), and app pages pass the `ui` namespace (`AppPage.astro`). Pass a hook only when its ticket is wired: the workspace hides "Open" (P1-17) and "Use in tool…" (P1-13) until then.
- **Source:** Verified (`e2e/workspace.spec.ts` in Chromium, 2026-12-20; full Chromium e2e 143 passed, `ui.spec.ts` 19 passed in the pinned image; GitHub Actions run 50606904653 attempt 2: all 8 jobs green, 0 flaky; attempt 1 had 2 flaky theme tests, still-open.md)

### 2026-12-21 · Diagnostics: allowlists can't tell a bare file name from an id; headless Chromium's user agent · `testing` `browser` `decision`
- **Context:** P1-23 (`feat/P1-23-diagnostics`), [apps/web/src/features/diagnostics](apps/web/src/features/diagnostics/).
- **Learning:**
  1. The report keeps no file names because collectors never read the channels that carry them (error messages, details and causes, job arguments, OPFS entries, cache keys, URLs, the raw user agent) and every string that is kept goes through an allowlist: error codes against the fixed code lists, the locale against `LOCALES`, ids against a kebab-case shape with no dot, versions that must start with a digit. Shape checks stop anything with an extension, path, space or non-ASCII letter, but a bare lower-case word (`zebrafinal`) has the same shape as `pdfium`. Pack, engine, pool and operation names only come from our code, build and served manifests, so the acceptance test seeds bare words through the user-controlled channels and file-name-shaped values through the identifier channels; the test's header says so.
  2. Playwright's headless Chromium sends `HeadlessChrome/158…`, not `Chrome/`; a `\bChrome\/` regex fell through to "other (webkit)". The e2e test now checks the browser line per project.
  3. `.pdf` inside a leak check matches `.pdfium`; anchor extension checks (`\.(?:pdf|docx)\b`).
  4. Each page is its own document, so an in-memory error log would always be empty on the page that shows it. The log is in `sessionStorage` (per tab, gone when it closes) and re-read on every snapshot; "Clear all data" doesn't touch it (it leaves Web Storage alone) and doesn't need to, as it holds only codes. Longer retention is an owner question (still-open.md).
  5. `__ANYPDF_BUILD__` (version + commit) is a Vite `define`, so only modules that read it change per commit: the scheduler imports the log from `app-log.ts`, not `app.ts`, which would pull the pack manager and locale list into every tool page.
- **Do / Don't:** Record failures with `appDiagnosticsLog().recordFailure(error)`, never by passing a message. Add a new error code to the engine, storage or pack code list (the diagnostics log fails the type check until its lists match). Don't put any value in the report that isn't from a fixed set or through `sanitize.ts`; keep `format.ts` ASCII-only. When parsing user agents, test the headless and iOS (`CriOS`, `FxiOS`) forms.
- **Source:** Verified (`apps/web/src/features/diagnostics/diagnostics.test.ts`, 39 tests; `e2e/diagnostics.spec.ts`, 4 tests in Chromium, 2026-12-21). Firefox/WebKit: not run (still-open.md)

### 2026-12-19 · WebKit flaky e2e: ephemeral Cache Storage, `page.route` vs the service worker, stale `MediaQueryList` · `testing` `browser` `pwa` `ci`
- **Context:** six WebKit tests passed only on retry in CI (runs 50391890589 and 50441344123: `packs.spec.ts` install/offline, damaged chunk, progress/cancel; `theme.spec.ts` persistence; then `site.spec.ts:162` and `storage.spec.ts:290`), branch `fix/webkit-flaky-e2e`. All causes are in the tests or in Playwright/WebKit, none in the app.
- **Learning:**
  1. **Playwright's ephemeral WebKit context drops Cache Storage entries when the page reloads or navigates**: the cache's name survives, `cache.keys()` is empty, even on a plain text page with no service worker. A running service worker of the origin keeps them, so "still installed after a reload" depended on whether the P1-04 worker had activated yet. A persistent context keeps them every time (4 of 4 per variant; in the spec, 20 of 20 failed with the worker blocked, 1 of 20 with it allowed).
  2. **`page.route` misses requests that go through a service worker** (documented by Playwright). The P1-04 worker's `clientsClaim()` can take the page over mid-download; its fetch handler passes `/packs/` through, and in WebKit the route then never saw the chunk: 7 of 8 takeovers got the real chunk (damaged-chunk test saw a good install; progress/cancel never held its chunk). The old note "no service worker controlled the page" checked control at click time, before the claim. With `serviceWorkers: 'block'`, 24 of 24 were routed.
  3. **Right after `emulateMedia`, an existing `MediaQueryList` can still report the old `matches`** (WebKit 18 of 30, Firefox 20 of 30), while a fresh `matchMedia()` reports the new one; `change` fires at the next rendering update and the theme boot script re-applies then. The test read `data-theme` synchronously after `choose('system')`. Waiting one `requestAnimationFrame` isn't enough in Chromium (its `change` came a frame later in half the runs); waiting for the `change` event on a list made after the boot script's is.
  4. **WebKit computes an OPFS `File`'s size when first read**: after the file is deleted it can read 0 (3 of 20; Chromium keeps it). `storage.spec.ts:290` read `file.size` after `clearAll()` (main run 50441344123, 0 instead of 3 MiB); the worker write itself was fine.
  5. **Playwright's WebKit can fail a `goto` started while the previous page still downloads fonts** after `load` (internal error, frame load interrupted, or a hang; 9 of 160 route sequences, 0 of 160 after network idle). `site.spec.ts:162` waits for network idle per route. Trigger inside WebKit not established; still-open.md.
- **Do / Don't:** Specs that keep Cache Storage or OPFS across a reload run WebKit in a persistent context (`usePersistentWebKit`, `e2e/lib/persistent-webkit.ts`; `packs.spec.ts`, `storage.spec.ts`). Tests that use `page.route` on app pages set `serviceWorkers: 'block'` and leave the worker to a test that doesn't route. After changing the emulated scheme on a loaded page, use `changeSystemScheme()` in `theme.spec.ts`, then assert. Read what you need from an OPFS `File` before deleting it. In WebKit, let a page reach network idle before navigating away when a test hops between pages. Before calling a flake "not established", check state at the moment of failure, not at the step before (control, cache entries, not just names). Leftover WebKit-under-load navigation errors: still-open.md.
- **Source:** Verified (probes against the preview server in WebKit 26.6, Firefox 155 and Chromium with Playwright 1.63, 2026-12-19; after the fix, WebKit `packs.spec.ts` and the theme test 25 × each at 2 workers with no failure, Chromium and Firefox 5 × each with no failure; GitHub Actions run 50451511725, attempts 1 and 2: all 8 jobs green, WebKit 109 passed, 39 skipped as on main, 0 flaky)

### 2026-12-18 · Check CI from a fresh clone: local generated folders hide missing types · `ci` `testing` `process`
- **Context:** P0-06 follow-up. CI lint failed on every run from 2026-12-14 with 9 `@typescript-eslint/no-unsafe-*` ("error typed") errors, so i18n check, typecheck, PDFium WASM and unit tests never ran on GitHub.
- **Learning:** Two fresh-checkout gaps, both hidden by generated folders on developer machines. (1) `?raw`, `?worker&url` and `import.meta.glob` get their types from `astro/client`, which only `apps/web/.astro/types.d.ts` referenced; `.astro/` is gitignored and written by `astro sync` in `pnpm typecheck`, which CI runs after `pnpm lint`. Fixed with a committed `apps/web/src/env.d.ts` (`/// <reference types="astro/client" />`). (`virtual:anypdf/engines` was already declared in `src/jobs/engines.d.ts`; `fonts.ts` had the same cause, `import.meta.glob`.) (2) `astro sync` then failed: the engines integration's `astro:config:setup` check demands `wasm/dist/pdfium/`, which CI builds a step later. The hook now skips the check when `command === 'sync'`.
- **Do / Don't:** Before calling a CI failure "local passes", reproduce in a fresh `git clone` + `pnpm install --frozen-lockfile` and run the CI steps in the workflow's order. Don't make type-only commands (`astro sync`, lint) depend on build outputs.
- **Source:** Verified (fresh clone 2026-12-18; Actions run 50349927239, `quality` job green; test in `apps/web/scripts/lib/engines.test.ts`)

### 2026-12-18 · Screenshot baselines are made and checked in the pinned Playwright image · `testing` `ci` `fonts` `decision`
- **Context:** P1-03 follow-up: every `ui.spec.ts` snapshot failed on GitHub Actions (run 50266711619, about 1% of pixels per image).
- **Learning:** The diff images showed three causes. (1) The same self-hosted Instrument Sans was rasterised with slightly different glyph advances on the runner, so text and the buttons sized by it moved by 1 to 5 px along a row; headings in AnyPDF Display and colours matched. (2) `font.code` names JetBrains Mono, which isn't bundled: the cloud container has it installed system-wide, the runner doesn't. (3) The `en-XA` pseudo-locale mapped b f g h j m q t v x to letters (ƀ ƒ ĝ ĥ ĵ ṁ ǫ ţ ṽ ẋ) that Instrument Sans lacks (AnyPDF Display lacks all but ĝ ĥ ĵ ţ), so those words fell back to a system font. Fixes: Chromium e2e runs in `mcr.microsoft.com/playwright:v1.63.0-noble` pinned by digest (`e2e/docker/image.json`, CI job "E2E (chromium)"), baselines come from the same image (`pnpm test:e2e:snapshots`), the pseudo map uses only Latin-1/Extended-A letters, and a CDP test fails on any catalogue text drawn in a non-bundled font (`font.code` excepted until a mono font ships, still-open.md). No diff tolerance: two fresh containers gave identical images.
- **Do / Don't:** Regenerate baselines only with `pnpm test:e2e:snapshots` (Docker) and look at each changed image; never with plain `--update-snapshots` on your machine, and don't add `maxDiffPixelRatio` to paper over a rendering difference. When upgrading `@playwright/test`, change the image tag and digest in `e2e/docker/image.json` and `ci.yml` together (`tools-cli/src/e2e-image.test.ts` checks) and regenerate. In a cloud session: start `dockerd`, and the script passes `NODE_EXTRA_CA_CERTS` into the container for the TLS proxy. In a GitHub container job, `/tmp` is on another filesystem than the checkout, and Astro moves build output with `rename()` (EXDEV across filesystems), so `e2e/tokens.spec.ts` builds the app under `node_modules/.cache/`. Don't fix that by pointing `TMPDIR` at the workspace: Chromium (run with `--disable-dev-shm-usage`) keeps its shared memory there and every page crashed (run 50352500652).
- **Source:** Verified (CI artifact `playwright-report-chromium-attempt-1` of run 50266711619; `e2e/ui.spec.ts` in the image, 2 × 19 passed with `--repeat-each=2`; `fc-list` in the container and the image; fontTools cmap of `packages/tokens/fonts/files/*-latin*.woff2`)

### 2026-12-18 · WebKit: OPFS only in persistent sessions, ICU digits differ from Node, axe reads mid-transition · `browser` `testing` `i18n` `a11y`
- **Context:** WebKit e2e failures on main (CI run 50266711619), branch `fix/webkit-storage-e2e`; Playwright's WebKit 26.6 on Linux, reproduced locally with `pnpm exec playwright install --with-deps webkit` (works in the cloud container).
- **Learning:**
  1. WebKit has OPFS only in a persistent context. In `browser.newContext()` (ephemeral) `navigator.storage.getDirectory()` rejects with `UnknownError` in the page and in workers, although `getDirectory` and `createWritable` exist. `playwright.webkit.launchPersistentContext(dir)` has full OPFS (main-thread `createWritable`, worker sync access handle). Cache Storage works in both.
  2. The storage package treated that `UnknownError` as a fault (`unknown`) and `openStorage()` threw; a rejected `getDirectory()` now means `unsupported`, so it falls back to memory.
  3. `ar` formats with Arabic-Indic digits in WebKit's ICU and Latin ones in Node 22 (ICU 78) and Chromium: islands on Arabic pages failed hydration (React error #418, text mismatch). Numbering systems are now pinned in `locales.json` and every formatter gets `formattingLocale(code)` (`ar-u-nu-latn`); i18next-icu takes it through `parseLngForICU`.
  4. Buttons fade `background-color` over 120 ms while `color` flips at once; axe run right after setting `data-theme` read a frame mid-fade (WebKit only, 4 of 5 runs).
  5. WebKit reports same-origin `blob:` URLs as page requests; compare with `isAllowed()`/`originOf()` from `e2e/lib/origin-guard.ts`, not `startsWith(origin)`.
  6. A plain `pnpm build` (for `pnpm size`) leaves a `dist/` without pseudo-locales. Once, a following `playwright test` (whose web server builds with `ANYPDF_PSEUDO_LOCALES=1`) still served it, cause not established (**Inferred**: turbo cache). Rebuild with `ANYPDF_PSEUDO_LOCALES=1` and use `E2E_SKIP_BUILD=1` after a size check, or the i18n and ui specs fail for no reason.
- **Do / Don't:** Establish what a browser does with a direct probe before changing tests. Specs that need OPFS in WebKit use a persistent context with its own `OriginGuard` (`e2e/storage.spec.ts`). Never pass a bare locale code to `Intl`; go through `src/intl.ts`. After switching themes in a test, await `document.getAnimations()` before axe or snapshots.
- **Source:** Verified (probes in WebKit 26.6 and Chromium 158, 2026-12-18; `packages/storage/src/blob-store.test.ts`, `packages/i18n/src/i18n.test.ts`; local WebKit e2e)

### 2026-12-18 · Firefox e2e: three Playwright behaviours that look like app bugs · `testing` `browser`
- **Context:** fixing the E2E (firefox) job (`fix/firefox-e2e`; P1-02, P1-05, P1-06 specs), Firefox 155 with Playwright 1.63, reproduced locally and by diagnostic scripts.
- **Learning:**
  1. **Colour-scheme emulation is lost on entering a cross-origin-isolated page.** `page.emulateMedia({ colorScheme })` and the context option `colorScheme` are both dropped when a page goes from about:blank to a COOP + COEP document (every AnyPDF page): `prefers-color-scheme: dark` reads false. A plain server without COOP/COEP keeps it. Emulating once the page is on the site's origin does carry over to later navigations. Real users are unaffected (the OS setting is not emulation); the no-flash script and the no-JS dark CSS work in Firefox once the scheme really is dark.
  2. **The `websocket` event arrives after the page sees the socket fail**, a few ms after the `page.evaluate` that opened it resolves. A check run right after the test body (the origin guard fixture) can miss it; `context.close()` happens to flush it. The guard now also hooks the `WebSocket` constructor (`context.addInitScript` + `context.exposeBinding`), which reports before the constructor returns, survives the COOP process switch, and also sees attempts the CSP blocks (Firefox throws `NS_ERROR_CONTENT_BLOCKED` from the constructor then; Chromium fires `error`). Sockets opened by workers are still seen only through the event (it does report them, in Firefox and Chromium).
  3. **`navigator.storage.persist()` never settles in Playwright's Firefox**: Firefox asks the person (a prompt, **Inferred**; headless shows none) and nobody answers. `grantPermissions(['persistent-storage'])` doesn't answer it. Firefox's own test prefs do: `dom.storageManager.prompt.testing: true` with `dom.storageManager.prompt.testing.allow: true|false` gives `true|false`. `test.use({ launchOptions })` is refused inside a describe, so the spec launches its own Firefox with `playwright.firefox.launch({ firefoxUserPrefs })` and attaches an `OriginGuard` itself.
- **Do / Don't:** In e2e, set the colour scheme with `emulateScheme()` in `e2e/theme.spec.ts` (it opens `/404.html` first on a fresh page; not a text file, which WebKit shows with an inline style that the CSP reports), never `emulateMedia` before the first `goto`. Make guards that read Playwright events tolerant of late delivery, or back them with an in-page hook. Never await `requestPersistence()` on a path that blocks the UI: in Firefox it waits for the person.
- **Source:** Verified (diagnostic scripts and `PW_BROWSERS=firefox` runs of `e2e/theme.spec.ts`, `e2e/origin-guard.spec.ts`, `e2e/storage.spec.ts`, 2026-12-18; CI run on `fix/firefox-e2e`)

### 2026-12-18 · Tool framework: manifest on the page, run function in the worker · `decision` `engine`
- **Context:** P1-13 (`feat/P1-13-tool-framework`), [packages/tool-kit](packages/tool-kit/README.md).
- **Learning:** a tool is split in two. `manifest.ts` (id, inputs, outputs, options schema, preserves/drops) is imported by the page and the island; `run.ts` (engine calls) is imported only by `src/tools/tools.worker.ts`, which registers the engines lazily. So no engine code reaches the page bundle, and the worker re-validates inputs and options before running. Naming, ZIP and duplicate-safe names live in the package; the page passes the user's pattern.
- **Do / Don't:** keep engine imports out of `manifest.ts`. Add a tool to both `manifests.ts` and `modules.ts`; `apps/web/src/tools/tools.test.ts` fails if they differ or a string is missing.
- **Source:** Verified (`apps/web/src/tools/tools.test.ts`, `e2e/tools.spec.ts`)

### 2026-12-18 · Use `zod/mini` for tool options; read its `_zod.def` to build forms · `perf` `decision`
- **Context:** P1-13, option schemas shipped in every tool page.
- **Learning:** classic `zod` 4 adds about 20 KiB gzip to a page; `zod/mini` about 5.6 KiB. The form generator reads `schema._zod.def` (`type`, `innerType`, `defaultValue`, `entries`, `checks[]._zod.def` with `greater_than`/`less_than` + `inclusive`, `multiple_of`, `max_length`). `z.minimum(0, {inclusive:false})` does not make an exclusive bound; use `z.gt(0)`. UI hints (widget, advanced) are kept in a WeakMap by `option()`, not in zod's registry.
- **Do / Don't:** import `z` from `zod/mini` in manifests. Every field needs a default (`z._default`); `describeOptions` throws otherwise.
- **Source:** Verified (`packages/tool-kit/src/options.test.ts`, `pnpm size`)

### 2026-12-18 · fflate's async ZIP starts blob-URL workers, which the CSP blocks · `browser` `pwa`
- **Context:** P1-13, "Download ZIP".
- **Learning:** `fflate.zip()` (async) creates workers from blob URLs; our CSP and Trusted Types refuse them. `zipSync` with `level: 0` (PDFs are already compressed) and a fixed mtime runs inside the tools worker instead, so the page stays responsive and the output is reproducible.
- **Do / Don't:** build ZIPs with `zipBlobs` in a worker, never fflate's async API.
- **Source:** Inferred for the async failure (from fflate's source); Verified for the worker path (`e2e/tools.spec.ts`)

### 2026-12-18 · Astro names a `[tool].astro` page's CSS `_tool_.*.css`, which the preview server refuses · `testing` `ci`
- **Context:** P1-13, the first CSS imported by `ToolLayout.astro`.
- **Learning:** the CSS asset took the page's file name with Astro's markers, so it started with `_`; `apps/web/scripts/serve.ts` refuses files whose names start with `_` (to hide `_headers`), so the page loaded unstyled in e2e. `astro.config.ts` now sets `assetFileNames` to strip the marker and leading underscores. **Inferred:** Cloudflare Pages would have served it.
- **Do / Don't:** when an asset 404s only in the preview server, check its name for a leading `_`.
- **Source:** Verified (`e2e/tools.spec.ts` before and after the fix)

### 2026-12-18 · Server-render the island's real UI, then apply stored state in an effect · `perf` `ux` `testing`
- **Context:** P1-13, `ToolApp` on `/en/merge-pdf/`.
- **Learning:** `e2e/fonts.spec.ts` counts every layout shift on tool pages (limit < 0.005). Rendering a "loading" placeholder on the server and swapping in the workbench on hydration shifted 0.04 at 1280 px and 0.13 at 360 px. Rendering the workbench with default options on the server and loading presets/last options from localStorage in a `useEffect` gives zero shift and no hydration mismatch.
- **Do / Don't:** islands render their final layout on the server; never read localStorage during render.
- **Source:** Verified (`PW_BROWSERS=chromium pnpm test:e2e`, fonts.spec)

### 2026-12-18 · `erasableSyntaxOnly` in apps/web reaches packages the worker imports · `process`
- **Context:** P1-13, `tools.worker.ts` imports `@anypdf/engine-pdflib` source.
- **Learning:** apps/web typechecks imported workspace sources under its own flags, so constructor parameter properties in engine-pdflib failed `erasableSyntaxOnly`. They are plain fields now.
- **Do / Don't:** don't use parameter properties or enums in packages the site may import.
- **Source:** Verified (`pnpm typecheck`)

### 2026-12-18 · Playwright: `.check()` styled radios; scope `role=alert` · `testing`
- **Context:** P1-13, `e2e/tools.spec.ts`.
- **Learning:** the `SegmentedControl` radio input sits under its label, so `.click()` reports "intercepts pointer events"; `getByRole('radio', {name}).check()` works. Toasts and error panels both use `role="alert"`, so scope the locator to the island (`[data-tool-id] [role="alert"]`).
- **Do / Don't:** as above.
- **Source:** Verified (`e2e/tools.spec.ts`)

### 2026-12-18 · Error copy: one class table typed over every code, a separate `errors` namespace, no ICU arguments · `ux` `i18n` `decision`
- **Context:** P1-20 (`feat/P1-20-error-ux`), [packages/errors](packages/errors/README.md).
- **Learning:**
  1. `RULES` is a `Record<ErrorClass, …>` where `ErrorClass` is built from `EngineErrorCode` and the storage/pack code unions, and the message keys are template literals typed as `MessageKey`: a new code or a missing English message is a compile error before the test runs. The test still checks each class's copy (removing one entry from `errors.json` fails it), and that each engine code's first action matches `classifyError(...).fix`.
  2. The storage and pack code lists are copied into `@anypdf/errors` (with a type-equality check in the test) so `@anypdf/ui` → `@anypdf/errors` doesn't pull Dexie or the storage package's DOM.AsyncIterable typings into every island's type graph.
  3. Copy has **no ICU arguments**: that is what guarantees no file name or content can reach an error message (PRD §6.3). Diagnostics are `{ errorClass, engineId }` only, and the engine id must look like ours.
  4. The copy is its own namespace (`errors`, ~6 KiB of English) so only islands that show errors carry it: pass `islandMessages(locale, ['ui', 'errors'])`. Adding a namespace means `NAMESPACES` and `SourceCatalogue` in `packages/i18n/src/keys.ts`, plus the fake source catalogue in `i18n.test.ts`.
- **Do / Don't:** Map a new error code in `packages/errors/src/classes.ts` in the same change that adds it. Don't put a file name or count into error copy; show such facts elsewhere. Describe errors with `describeError`, never by reading `error.message`.
- **Source:** Verified (`packages/errors/src/errors.test.ts`, mutation run 2026-12-18; `pnpm check`)

### 2026-12-18 · qpdf repair rescues 2 of the 4 damaged files PDFium can't open · `engine` `pdf-spec`
- **Context:** P1-20, the `try-repair` flow (`repairAndReopen`), still-open.md "PDFium: open what it can't through qpdf repair".
- **Learning:** With qpdf 12.4.3 and PDFium 3.6.0 in Node: `garbage-before-header` and `objects-only-no-structure` open in PDFium after qpdf's repair, with all 3 pages; `no-header` and `truncated-half` are rejected by qpdf itself (`damaged-file`) and end as `repair/failed`. A `password-required` on the reopen is passed through, so the caller keeps the repaired bytes (`onRepaired`) for the password prompt.
- **Do / Don't:** Repair only when the person asks ("Repair a copy"), never automatically; keep the original file untouched. Recovering `no-header` / `truncated-half` would need a different recovery (P4-10).
- **Source:** Verified (`packages/errors/src/repair.engines.test.ts`, after `pnpm wasm:build pdfium` and `pnpm wasm:build qpdf`, 2026-12-18)

### 2026-12-18 · Changing the height of one `/dev/ui/` section shifts every later section's snapshot · `testing`
- **Context:** P1-20 made the ErrorPanel demo taller (a class picker).
- **Learning:** The feedback snapshots changed as expected, but `files`, `pickers`, `navigation` and `content` also failed by about 1% of pixels: their text anti-aliasing moved with the new sub-pixel position, though nothing in them changed (main passed the same test). The snapshot loop stops at the first failing section, so a plain run shows only the first one.
- **Do / Don't:** After changing a demo, regenerate with `pnpm test:e2e:snapshots` (the pinned Docker image, never a plain `--update-snapshots`; see the 2026-12-18 baselines entry), check that main passes the old baselines before trusting the new ones, and look at the changed section's new image.
- **Source:** Verified (`e2e/ui.spec.ts` on main and on this branch, Chromium, 2026-12-18; regenerated in the image on 2026-12-21: all 20 baselines changed, feedback by the new demo, the rest by about 1% of pixels)

### 2026-12-18 · Viewer: paint worker-made ImageBitmaps, tile above 4 MP, count skipped renders · `perf` `browser` `engine` `testing`
- **Context:** P1-17 (`feat/P1-17-viewer`), [apps/web/src/viewer](apps/web/src/viewer/README.md).
- **Learning:** Making the `ImageBitmap` in the PDFium worker and painting it with a `bitmaprenderer` canvas (`transferFromImageBitmap`) keeps pixel copies off the main thread; drawing a page whole only up to 4 MP and tiling (512 CSS px over a 1 MP base) above it means a 288 DPI zoom never renders the 8 MP page. On a fast fling most off-screen work is never started (a short delay before queueing) rather than cancelled while running, so "cancelled" alone reads near 0: count skipped renders too.
- **Do / Don't:** Do send viewer renders through `renderBitmap` with an `AbortSignal` per page and a start delay. Don't judge cancellation by running-job aborts alone.
- **Source:** Verified (`e2e/viewer.spec.ts`: 1,000 pages, first page median 318–462 ms, max 520 ms; fling p95 16.7 ms, 0 long tasks; 216 running renders cancelled, 775 skipped).

### 2026-12-18 · Start PDFium workers one first, then the rest · `browser` `engine` `perf`
- **Context:** P1-17; the full e2e suite failed the console-clean app-route test once the viewer warmed the pool.
- **Learning:** When three workers fetch `/engines/…wasm` at the same moment, Chromium aborts the streamed body for two of them ("wasm streaming compile failed … Response body loading was aborted") and the glue recompiles from bytes. Warming one worker, then the rest, removed it (10 of 10 runs). Product code may not `fetch` outside `packages/storage/src/packs/` (ESLint), so passing `wasmBinary` from the worker is not an option.
- **Do / Don't:** Do `warm(pool, 1)` before `warm(pool)`. Don't widen the network ban to work round it.
- **Source:** Verified (`e2e/site.spec.ts` "app routes mount…", repeat-each 5); cause beyond concurrency Inferred.

### 2026-12-18 · Inline styles in islands: numbers and logical keys only; no react-hooks lint · `ux` `i18n` `process`
- **Context:** P1-17 viewer components.
- **Learning:** ESLint rejects physical `left`/`top` and `'12px'` strings in React `style`; positions given as logical insets (`insetInlineStart`) with numbers or `%` inside a `dir="ltr"` page box pass, and keep PDF geometry left-to-right in RTL locales. Tokens needed as pixels in JS can be read from the computed style of an element styled with them (`columnGap`, `rowGap`). The `react-hooks` ESLint plugin is not configured, so its disable comments fail as unknown rules. TypeScript narrows a `let live = true` captured by async callbacks to `true`; read liveness through a function (`stale()`) or an object field.
- **Do / Don't:** Do position with logical insets in a `dir="ltr"` box; read token pixels from computed style. Don't add `react-hooks/*` disable comments.
- **Source:** Verified (`pnpm check` on this branch).

### 2026-12-18 · PDFium text splits some Arabic words into lines · `engine` `i18n` `a11y`
- **Context:** P1-17 search in `multilingual/ar.pdf`.
- **Learning:** PDFium inserts generated line breaks inside Arabic words at letter joins (`الضوئي` comes out as `الض` / `وئ ي`), so phrase search across those points fails and copy gets stray breaks. Single unbroken words are found.
- **Do / Don't:** Don't write viewer tests on Arabic phrases until the run builder is fixed ([still-open.md](still-open.md)).
- **Source:** Verified (text dump of `multilingual/ar.pdf` through `@anypdf/engine-pdfium`).

### 2026-12-16 · Job system: cancel by terminating, results in an envelope, workers through one TT policy · `engine` `browser` `perf` `decision`
- **Context:** P1-08 (`feat/P1-08-job-system`), [packages/jobs](packages/jobs/README.md).
- **Learning:**
  1. Comlink transfers thrown errors as name + message only, so the `EngineError` code is lost; handlers return `{ ok, value | error.toJSON() }` instead.
  2. A Comlink-proxied progress callback runs on its own MessageChannel, so its last events can arrive after the result. The worker awaits progress in flight before returning.
  3. An abort message can't reach a worker that is inside one synchronous WASM call. Cancel rejects the job at once, aborts the worker's signal, and terminates and respawns the worker after `graceMs` (qpdf: 0). A 48 MB qpdf encrypt cancelled in about 1 ms; the next job ran on a fresh worker 20–30 ms later (Chromium).
  4. `new Worker(new URL(…, import.meta.url))` is rewritten by Vite and bypasses Trusted Types. Use `import url from './x.worker.ts?worker&url'` with `createModuleWorker(url)` and set `vite.worker.format: 'es'` (the workers `import()` the engine glue by URL).
  5. Engines go to `dist/engines/` from an Astro integration (`astro:build:done`) and a virtual module gives their hashed URLs, so they never enter `dist/_astro` or the precache bound.
  6. Long-task assertions: do the test's own heavy checks (scanning pixels) in a separate task (`await setTimeout 0`), or the 50 ms task is the test's, not the job system's. Running several heavy pages in parallel also starves the main thread, so `e2e/jobs.spec.ts` is serial.
  7. In e2e servers built on `headersFor()` (lower-case keys), override `content-type` in lower case; mixed case sends both values, and `WebAssembly.compileStreaming` then rejects the MIME type.
- **Do / Don't:** Create every worker with `createModuleWorker` (`@anypdf/jobs`). Never put user-visible text in progress events (`stage` is an id). Pass files to jobs as `Blob`/`File`, not bytes. An engine call that can't check its signal needs a pool with `graceMs: 0`.
- **Source:** Verified (`packages/jobs/src/*.test.ts`, `e2e/jobs.spec.ts`, Chromium, 2026-12-16)

### 2026-12-16 · OPFS in a worker: prefer the sync access handle · `browser` `memory`
- **Context:** P1-08, the storage worker for Safari without `createWritable` (P1-06 follow-up).
- **Learning:** `OpfsBlobStore.write` now uses `createSyncAccessHandle` when present (dedicated workers only) and `createWritable` otherwise, so the storage worker takes Safari's path in every browser and Chromium's e2e covers it (with `createWritable` deleted from the page's prototype by an init script). Unlike `createWritable`, a failed sync-handle write leaves a partial file; keys are fresh per version, so `reconcile()` removes it as an orphan. Safari itself is **not tested** (no WebKit here).
- **Do / Don't:** Open app storage with `openAppStorage()` (`apps/web/src/jobs/storage.ts`), which passes the storage worker.
- **Source:** Verified (`e2e/storage.spec.ts`, Chromium); Inferred (Safari behaviour)

### 2026-12-16 · Token lint: what it bans, and the primitives it lets through · `ux` `ci` `decision`
- **Context:** P1-28 (`feat/P1-28-token-enforcement`), [packages/lint-rules](packages/lint-rules/README.md).
- **Learning:** ADR-0007 says "never primitives", but the space, radius, border-width, weight, duration, easing, z-index and size scales are the documented utility scales (`p-4`, `rounded-md`), used ~300 times. The lint bans only colour primitives (grey ramp, alpha) and type primitives (`--font-family/size/line-height/letter-spacing-*`). It found 4 such uses (`ui.css` FontPicker and Prose, `dev-tokens.css`), fixed with component tokens of the same value. Structural literals stay allowed: `0`, `%`, `fr`, angles, keywords, unitless numbers inside `calc()`, and any value outside the design properties (`inline-size: 1px`, `flex: 1`).
- **Do / Don't:** Need a font size or line height in a component? Use a `text.*` role or add a component token. A local custom property is fine if the same file declares it; one set from elsewhere needs an `allow` entry in `stylelint.config.js`. Never widen a rule to pass real code.
- **Source:** Verified (`pnpm lint`; fixtures in `packages/lint-rules/test/`; a literal injected into `ui.css` and `Button.tsx` failed all three guards)

### 2026-12-16 · `stylelint-declaration-strict-value` lets functions through · `ci` `testing`
- **Context:** P1-28, choosing how to split work between the plugin and `anypdf/token-only`.
- **Learning:** With its defaults (1.13.0) `color: rgb(255 0 0)`, `font-weight: var(--x, 700)` and `border-radius: var(--a) 6px` all pass: any function or a value containing `var()` counts as "strict". It does catch bare words in lists (`font-family: 'Inter', sans-serif`, `box-shadow: 0 1px 2px …`). So `anypdf/token-only` walks every value with postcss-value-parser (functions, fallbacks, `calc()`, shorthands, custom property values) and skips only a single bare word in a strict property, which the plugin reports.
- **Do / Don't:** Don't rely on the plugin alone for any property. When adding a property to `STRICT_PROPERTIES`, add a fixture line for it.
- **Source:** Verified (probe and `packages/lint-rules/test/stylelint.test.ts`, 2026-12-16)

### 2026-12-16 · Lint fixtures: keep them out of Prettier, Vitest discovery and the repo lint · `testing` `ci`
- **Context:** P1-28 fixtures with `expect:` comments naming the rules each line must fail.
- **Learning:** `prettier --write` re-wrapped two fixture lines (a long `font-family` and a JSX line), moving the `expect:` comments off their lines, so the tests failed only after formatting. A fixture named `*.test.ts` (to prove the grep guard skips tests) was picked up by Vitest. ESLint with `eslint-plugin-tailwindcss` loads the Tailwind design system, which pushed the first `lintText()` in `packages/i18n/scripts/lint.test.ts` past Vitest's 5 s default when the whole suite runs.
- **Do / Don't:** Fixture folders go in `.prettierignore`, Vitest `exclude`, ESLint `ignores` and Stylelint `ignoreFiles`. Tests that run the repo's ESLint config need `testTimeout: 60_000`. Lint fixtures by `lintText(code, { filePath: <real file> })` / `stylelint.lint({ code, codeFilename })` so the real configs and globs apply.
- **Source:** Verified (`pnpm check`, 2026-12-16)

### 2026-12-16 · The grep guard names no font itself; scope is shipped source only · `fonts` `ci` `decision`
- **Context:** P1-28, ADR-0007 §6 question 1.
- **Learning:** A grep for `Playfair` written into the guard's own source fails the guard. The terms are read from the token package instead: the first word of each design family's name and upstream (reserved) name, so "Playfair" is still caught although the heading font is served as "AnyPDF Display", plus every family in the token stacks and the fallback aliases. Scope: `apps/*/src`, `packages/*/src` minus `packages/tokens`, tests, fixtures and Markdown. `tools-cli` is out of scope (the brand generator must fetch the upstream font by name), and so are the generated brand SVGs in `apps/web/public/`.
- **Do / Don't:** P1-18's licences page must read font names from `packages/tokens/fonts/manifest.json` at build time. Run `pnpm lint:tokens` after adding any file under `src/`.
- **Source:** Verified (`packages/lint-rules/test/guard.test.ts`, `pnpm lint:tokens`)

### 2026-12-16 · Origin guard: wrap `context`, `test.fail()` proves it, and what Playwright can't see · `testing` `browser` `ci` `decision`
- **Context:** P1-05 (`e2e/fixtures.ts`, `e2e/lib/origin-guard.ts`, `e2e/origin-guard.spec.ts`).
- **Learning:**
  1. Overriding the built-in `context` fixture in `test.extend` puts the guard on every test that uses `page` or `context`; an assertion after `await use(context)` fails the test, and a test marked `test.fail()` counts that teardown failure as the expected one. With the assertion removed, the four `test.fail()` cases report "Expected to fail, but passed", so the proof can fail.
  2. `context.on('request')` sees page requests, dedicated-worker requests and, in Chromium, service-worker requests (`request.serviceWorker()`); WebSockets need `page.on('websocket')`. Requests answered by `page.route()` still fire `request`. Requests blocked by the CSP never start and fire nothing, so the proof pages are served without a CSP.
  3. An option fixture can't be overridden with a function that depends on a fixture added in a later `extend` through `test.use()` ("has unknown parameter"); put the override in that same `extend` call. `test.use({ allowedOrigins: async ({}, use) => … })` reading a variable set in `beforeAll` works, since `beforeAll` runs before test fixtures.
  4. Playwright fixtures must destructure their first argument; ESLint's `no-empty-pattern` needs `allowObjectPatternsAsParameters` for `e2e/**`.
- **Do / Don't:** Import `test`/`expect` from `e2e/fixtures.ts` (ESLint enforces it). A spec that serves its own origin sets `allowedOrigins` to it; never add a third-party origin. A context made with `browser.newContext()` needs its own `OriginGuard`.
- **Source:** Verified in Chromium (`PW_BROWSERS=chromium pnpm test:e2e`, full suite green under the guard; guard-removed run fails the four proof tests). Firefox and WebKit: Inferred (still-open.md §2)

### 2026-12-16 · `astro dev` under the production CSP: only style-src needs relaxing · `browser` `pwa` `decision` `testing`
- **Context:** P1-05 (`apps/web/scripts/lib/dev-headers.ts`, `e2e/dev-headers.spec.ts`).
- **Learning:**
  1. Astro 7.5 dev pages carry inline scripts (theme boot, island runtime, directives) and Vite injects CSS as `<style>` elements it rewrites on hot updates. Hashing each HTML response's inline scripts into `script-src` is enough for scripts; styles need `style-src 'self' 'unsafe-inline'` (without it Chromium reports `style-src-elem blocked inline` on every page). Trusted Types, COOP/COEP and `connect-src 'self'` stay on: islands, TanStack Router and Vite's same-origin HMR WebSocket all work in Chromium.
  2. A Connect middleware in a Vite plugin (`apply: 'serve'`, `enforce: 'pre'`) can buffer HTML by deferring `writeHead` and wrapping `write`/`end`; Astro streams pages with `writeHead` + `write` + `end`.
  3. The `astro dev` command may detach into a background daemon ("Stop: astro dev stop"); tests start the server through Astro's `dev()` API in a child process with `cwd: apps/web` (`e2e/lib/dev-server.ts`). Run that spec serially, or each worker starts a server on the same port.
- **Do / Don't:** Change dev-only CSP behaviour only through `DEV_CSP_RELAXATIONS` and its tests. `postbuild.ts` (`assertProductionCsp`) fails a build whose CSP has `'unsafe-inline'`, `'unsafe-eval'`, `'unsafe-hashes'`, a scheme or wildcard, or no Trusted Types.
- **Source:** Verified in Chromium (`e2e/dev-headers.spec.ts`; removing the style-src relaxation makes it fail). Firefox/Safari HMR socket under `connect-src 'self'`: Inferred

### 2026-12-16 · Precache the shell and Latin fonts; cache script fonts and pages on first use · `pwa` `fonts` `perf` `decision`
- **Context:** P1-04 (`feat/P1-04-pwa`, [ADR-0009](docs/adr/0009-service-worker-and-precache.md)).
- **Learning:** 5.9 of the 6.0 MiB in `dist/_astro` were font files, mostly CJK. The precache list is now one function, `apps/web/scripts/lib/precache.ts`: `/`, each locale's home, app routes and offline page, the JS/CSS of every non-`/dev/` page (dynamic imports followed), the `-latin`/`-latin-ext` font slices, root icons and the manifest. 81 URLs, 880 KiB gzip. Other fonts go to `anypdf-fonts` when a page first uses them, visited pages to `anypdf-pages` (network first). On the first visit nothing is controlled yet, so the registration script sends the worker the page URL and the fonts it loaded (`CACHE_URLS`) and the worker caches them through the same strategies.
- **Do / Don't:** Don't add files to the precache by hand or by folder: change `precacheEntries()` and its test, and `pnpm size` follows. Name runtime caches outside `anypdf-precache` so clear-all deletes them; only the precache survives it.
- **Source:** Verified (`apps/web/scripts/lib/precache.test.ts`, `pnpm size`, `e2e/pwa.spec.ts` "works with the network off", Chromium)

### 2026-12-16 · Building the service worker ourselves with Vite, and Workbox types under strict TS · `pwa` `ci`
- **Context:** P1-04.
- **Learning:** No `@vite-pwa/astro` or `workbox-build`: postbuild runs Vite's `build()` in lib mode (`formats: ['iife']`, `write: false`) on `src/sw/sw.ts` and writes `dist/sw.js`, with `define` for `self.__WB_MANIFEST`, `self.__ANYPDF_SW__` and `process.env.NODE_ENV` (drops Workbox's dev logging). Vite 8's types are `Rolldown.RolldownOutput`/`OutputChunk` (`Rollup.*` is deprecated and fails lint). Workbox 7.4.1's `ExpirationPlugin` isn't assignable to `WorkboxPlugin` under `exactOptionalPropertyTypes`; `sw.ts` narrows it with one cast. Workbox's default precache name is `workbox-precache-v2-<scope>`; `setCacheNameDetails({ prefix: 'anypdf', precache: 'precache' })` gives `anypdf-precache-<scope>`, which `PRECACHE_PREFIX` matches.
- **Do / Don't:** Keep the worker one classic script (no `importScripts`, which Trusted Types would also gate). After changing `sw.ts`, run `pnpm build` and `e2e/pwa.spec.ts`; unit tests don't load it.
- **Source:** Verified (`pnpm check`, `pnpm build`, `e2e/pwa.spec.ts`, 2026-12-16)

### 2026-12-16 · Service worker on public pages: inline registration, Trusted Types policy, no update toast · `pwa` `browser` `decision`
- **Context:** P1-04.
- **Learning:** Public pages may load no script file, and the first page a visitor opens is often public, so registration is a second inline `<head>` script (`src/site/pwa-boot.js`, 0.5 KiB gzip, one more CSP hash), allowed byte for byte by `pnpm size`. Under `require-trusted-types-for 'script'` it passes `/sw.js` through the policy `anypdf-sw`, which accepts only that URL; no violation in Chromium. The update toast lives in a `PwaUpdate` island on pages that already hydrate (app routes, tool pages); on public pages a new worker activates when every tab is closed. Playwright's `page.on('request')` doesn't report the worker's own fetches, so the "public pages load no script" test still holds.
- **Do / Don't:** Don't import modules on public pages for PWA behaviour; extend `pwa-boot.js` and keep its literals in step with `src/pwa/config.ts` (`pwa.test.ts` checks).
- **Source:** Verified (`e2e/pwa.spec.ts` "a public page with no script file registers the worker under the production CSP", `e2e/site.spec.ts`, Chromium)

### 2026-12-16 · Testing a PWA offline and across versions in Playwright · `pwa` `testing`
- **Context:** P1-04, `e2e/pwa.spec.ts`.
- **Learning:** Each test copies `dist/` to a temp folder and serves it with `scripts/serve.ts <port> <dir>` (new optional argument) in a child process: killing it is a real "network off" (connection refused, for the page and the worker alike), and appending a byte to the copy's `sw.js` publishes a new version without touching the shared preview. 127.0.0.1 is a secure context, so workers register. Chromium's installability is read with CDP `Page.getInstallabilityErrors` and `Page.getAppManifest`. A `fetch()` POST to the share target follows the 303 but the precached response keeps its own URL, so test it with a real form submission and `waitForURL`. Lighthouse 12 removed the PWA category; `npx lighthouse@11.7.1` with `CHROME_PATH=/opt/pw-browsers/chromium` and `--chrome-flags="--headless=new --no-sandbox"` still runs it (score was 0.88 until `<meta name="theme-color">` was added).
- **Do / Don't:** Don't rely on `context.setOffline()` for service-worker tests (Inferred: it may not cover the worker's fetches); stop the server instead.
- **Source:** Verified (`e2e/pwa.spec.ts`, 6 tests, Chromium; Lighthouse run 2026-12-16)

### 2026-12-18 · Pack manager: one cache per version, a marker written last, chunk and file hashes · `pwa` `engine` `decision`
- **Context:** P1-07 (`feat/P1-07-pack-manager`), `packages/storage/src/packs/`.
- **Learning:**
  1. A pack is installed only when its cache `anypdf-pack-<id>@<version>` holds the marker `…/<version>/.installed.json` (manifest + install time), written after every file. A cache without it is an interrupted install and is ignored, then replaced on the next install. Older versions are deleted only after the new marker, so a failed update keeps the working pack. File names can't start with `.`, so the marker can't collide with a file.
  2. Hash each chunk **and** the joined file: with only the joined check, a corrupted chunk is still caught, but a mutation test showed the per-chunk check then had no test of its own; `manager.test.ts` now has a manifest whose chunk hash alone is wrong.
  3. WebCrypto has no streaming digest, so checking a joined file needs it whole in memory (plus the parts in a Blob). Fine for the test pack and for 24 MiB chunks; the 147.5 MiB raw `soffice.wasm` would need ~2× that briefly (**Inferred**, not measured).
  4. Downloads use `redirect: 'error'` (a redirect could leave the origin), `cache: 'no-store'` (no second copy in the HTTP cache) and `credentials: 'same-origin'`; reads go to Cache Storage only, so a pack works with the network off. One Web Lock per pack id stops two tabs writing the same pack; a `BroadcastChannel` tells other tabs' subscribers.
  5. `@anypdf/storage` re-exports Dexie code, so islands that only need packs import `@anypdf/storage/packs`: the precache budget had 63 KiB left, and the pack demo island cost 7.5 KiB gzip.
- **Do / Don't:** Ship a pack as `/packs/<id>/manifest.json` (no-cache) plus files under `/packs/<id>/<version>/` (immutable); never reuse a version for other bytes. Never name a cache `anypdf-precache*` for a pack, or clear-all keeps it. Call `install()` only from the consent dialog's Download button.
- **Source:** Verified (`packages/storage/src/packs/*.test.ts`; `e2e/packs.spec.ts` in Chromium against the preview server, 2026-12-18). Firefox/WebKit behaviour: Inferred (still-open.md §2)

### 2026-12-18 · Playwright `context.setOffline(true)` proves a pack reads from Cache Storage; holding a route tests progress and cancel · `testing` `pwa`
- **Context:** P1-07 acceptance, `e2e/packs.spec.ts`.
- **Learning:** Without a service worker (P1-04) the page itself can't reload offline, so "works offline" is tested by going offline in the loaded page and reading and re-hashing every file through the manager, with no new `/packs/` request recorded. `page.route` that awaits a promise holds one chunk, which leaves the progress bar between 0 and 1 for the check and lets the test cancel mid-download; `route.continue()` after the abort throws, so catch it. A damaged chunk is served with `route.fulfill`.
- **Do / Don't:** Once P1-04 lands, extend the test to reload `/dev/packs/` offline. Check Cache Storage with the raw `caches` API in tests, not the package's own report.
- **Source:** Verified (`PW_BROWSERS=chromium`, 4 tests, 2026-12-18)

### 2026-12-18 · Root `/`: redirect only on a saved language, because Google's renderer forgets storage · `i18n` `decision`
- **Context:** P1-29, ADR-0008 §6 question 3.
- **Learning:** Google's Web Rendering Service follows client-side redirects "same as a regular browser" and clears localStorage, sessionStorage and cookies between page loads. A `navigator.languages` redirect on `/` would therefore be followed by Googlebot, but a redirect that needs a value saved on an earlier visit never fires for it. `/` now redirects only to `localStorage["anypdf.locale"]` (saved by a delegated click listener on any `data-locale-link`, in the theme boot script) and otherwise only un-hides a suggestion.
- **Do / Don't:** Never redirect on browser language, IP or anything a crawler has on its first visit. A second inline script means a second allow-list entry in `pnpm size` (it fails any unknown inline script on a public page).
- **Source:** Verified (developers.google.com "Fix Search-related JavaScript problems", read 2026-12-18; `e2e/seo.spec.ts`)

### 2026-12-18 · SEO is validated from the built HTML, and sitemaps come from it too · `testing` `decision`
- **Context:** P1-29 acceptance "validators pass; hreflang reciprocal across all locales".
- **Learning:** `apps/web/scripts/seo.ts` reads every page in `dist/` after the build and fails on a wrong canonical, a cluster that isn't identical from every member (that is what reciprocal means here), a missing `x-default`, an indexable app or `/dev/` route, or a JSON-LD block missing properties for its type; then it writes the sitemaps from the same pages, so a page can't be built and left out (or listed and not built). Mutating one hreflang in a built page fails it with exit 1. `noindex` pages get no canonical and no hreflang, and pseudo-locale pages are `noindex`, or their clusters could never be reciprocal.
- **Do / Don't:** Never write a canonical or hreflang by hand: give the page a `RouteRef` and let `seo.ts` build them. A new JSON-LD `@type` needs rules in `scripts/lib/seo.ts` first, or the build fails. P1-32's `seo:check` should extend this module, not start another.
- **Source:** Verified (`apps/web/scripts/lib/seo.test.ts`, `pnpm build`, 2026-12-18)

### 2026-12-18 · Build scripts run in plain Node: they can't import the i18n catalogues · `i18n` `process`
- **Context:** P1-29, `scripts/seo.ts` importing a constant from a module that imported `@anypdf/i18n/catalogues`.
- **Learning:** `catalogues.ts` uses Vite's `import.meta.glob`, which only exists inside Vite (Astro, Vitest). A Node script that imports it, even indirectly, crashes with `import.meta.glob is not a function`. `src/site/site-config.ts` holds the values both sides need (origin, sitemap name) and imports nothing.
- **Do / Don't:** Keep anything `apps/web/scripts/*.ts` imports free of catalogue, slug-map and `?raw` imports; put shared constants in `site-config.ts`.
- **Source:** Verified (build failure and fix, 2026-12-18)

### 2026-12-18 · robots.txt disallow hides the noindex on app routes · `decision`
- **Context:** P1-29 robots.txt, PRD §6.7 asks for both a disallow and noindex on app routes.
- **Learning:** A crawler that obeys `Disallow` never fetches the page, so it never reads its `noindex` meta tag or header; a disallowed URL can still be listed (without content) if something links to it. We follow the PRD because nothing outside the site links to app routes. **Inferred** from how robots.txt and noindex interact; not tested against a search engine.
- **Do / Don't:** If app URLs ever show up in search results, drop their `Disallow` lines so the `noindex` can be seen.
- **Source:** Inferred

### 2026-12-14 · No-flash theme: one inline head script, delegated control, CSS fallback · `ux` `browser` `decision`
- **Context:** P1-02 (`feat/P1-02-theming`).
- **Learning:** Public pages may load no script file (`e2e/site.spec.ts`) and `pnpm size` failed on any inline script there too. The theme logic is one inline `<script>` at the top of `<head>` (`apps/web/src/site/theme-boot.js`, inlined with `?raw` by `theme.ts`, comments and indentation stripped). Same bytes on every page, so one CSP hash (4 in total now). `pnpm size` now allows exactly that script (compared byte for byte through `src/site/theme-script.ts`, ≤ 1 KiB gzip; 0.5 KiB today) and still fails any other inline script on a public page; Development.md §10 says so. It sets `data-theme` while the parser is still in `<head>`, wires every `[data-theme-control]` by a delegated `change` listener (no per-control script), syncs on `DOMContentLoaded`, `storage` and the media query. Without JS, `tokens.css` has `@media (prefers-color-scheme: dark) { :root:not([data-theme]) … }` and the switch is hidden until `data-theme-preference` exists.
- **Do / Don't:** Don't add a module script for small chrome behaviour on public pages; extend the inline script or hydrate an island. Never style `[data-theme]` outside `packages/tokens`: a theme is only a token block.
- **Source:** Verified (`e2e/theme.spec.ts`: a MutationObserver sees `data-theme` set with `document.body === null`; moving the script into `<body>` fails it; Chromium)

### 2026-12-14 · A nested `data-theme="light"` needs its own block, not just `:root` · `ux` `decision`
- **Context:** P1-02, `/dev/tokens/` side-by-side previews.
- **Learning:** Light values lived only on `:root`, so under a dark page a `<section data-theme="light">` stayed dark. The build now writes `[data-theme="light"]` and `[data-theme="dark"]` with the same token set (every token that differs in any theme, dependents included, never font/locale tokens, so a nested theme doesn't reset `:lang()` fonts), each with `color-scheme`.
- **Do / Don't:** Add a theme as `src/themes/<name>.json` and let the build compute blocks. `test/build.test.ts` checks the blocks declare the same names.
- **Source:** Verified (`e2e/theme.spec.ts` `/dev/tokens/` test; `packages/tokens/test/build.test.ts`)

### 2026-12-14 · `color.border-strong` was below WCAG 1.4.11; contrast pairs live in one list · `a11y` `ux` `testing`
- **Context:** P1-02 contrast test.
- **Learning:** Light `border-strong` gray.400 was 2.10:1 on white (1.87:1 on `surface-sunken`); dark gray.600 was 2.55:1 on `surface-raised`. Raised to gray.600 / gray.500 (≥ 4.0:1 everywhere). Every other pair already passed. Browsers respell computed custom-property colours (`#FFFFFF` → `#fff` in Chromium), so compare channels (`parseColour`), not strings.
- **Do / Don't:** When adding a colour role, add it to `CONTRAST_PAIRS` or `EXEMPT_ROLES` in `packages/tokens/test/contrast.ts`; the coverage test fails otherwise. An `<img>` SVG's `currentColor` is always black: inline the SVG for anything that must follow the theme (the wordmark, `Wordmark.astro`).
- **Source:** Verified (`packages/tokens/test/contrast.test.ts`; restoring gray.400 in the built CSS fails `e2e/theme.spec.ts`)

### 2026-12-18 · CI was red for four days and nobody looked: check Actions, not only local runs · `ci` `process`
- **Context:** CI on main failed every run from 2026-12-14 to 2026-12-18 (last pass 2026-12-11) while sessions and merges reported "all checks pass" from local Chromium runs. Fixed by four branches (lint on a fresh checkout, Chromium snapshots in the pinned Playwright image, WebKit, Firefox), merged on 2026-12-18.
- **Learning:** Local runs in the cloud container only cover Chromium, and only with generated folders (`apps/web/.astro/`) that a fresh checkout doesn't have. Lint failing first also hid the typecheck and unit-test steps on GitHub for four days. Two parallel fixes also changed the same helper (`OriginGuard` became `await OriginGuard.attach(...)`), which only the merged lint caught.
- **Do / Don't:** After pushing to main, watch the CI run (`gh run watch <id> --repo vikas-kumawatt/AnyPDF`) and report its result, not the local one. Before saying a branch is green, check its Actions run (`gh run list --branch <branch>`). Run 50391142679 is the first fully green main run (all 8 jobs; 1 flaky WebKit pack test passed on retry).
- **Source:** Verified (GitHub Actions runs 50266711619 and 50391142679, 2026-12-18)

### 2026-12-18 · Six parallel tickets: what only showed up once they were merged together · `process` `testing` `ci`
- **Context:** merging P1-08, P1-28, P1-05, P1-04, P1-07 and P1-29 into main. Each branch passed its own checks; the combination didn't, in seven places.
- **Learning:**
  1. P1-28's grep guard flagged its own source (`packages/lint-rules/` must spell out the colour formats and font names it detects), so its branch never had a green `pnpm lint`. Now excluded, with the reason, in `guard.ts` and ADR-0007.
  2. P1-05's lint rule requires every e2e spec to import from `e2e/fixtures.ts`; four specs from the other branches didn't. Two of them serve their own pages on a random port, so the guard must allow that origin: as a fixture `allowedOrigins` depends on (`pwa.spec.ts`), or `test.use` after a `beforeAll` (`jobs.spec.ts`). A `beforeEach` runs too late.
  3. P1-29 made `seo` a required prop; two pages from P1-04 and P1-07 still passed `title`. `pnpm typecheck` doesn't check `.astro` files, so only the build would have caught it.
  4. P1-04's service worker made P1-07's "no caches" assertions wrong: compare pack caches (`anypdf-pack-*`) only.
  5. With P1-05's dev headers, `astro dev` tried to register `/sw.js`, which only `postbuild` writes: the boot script is now production-only.
  6. A P1-08 qpdf test imported the binary while Vitest collected a skipped suite (an unhandled rejection with no Docker): load it lazily.
  7. The i18n switcher test ran 26 s of its 30 s limit and timed out under a full run: `test.slow()`.
- **Do / Don't:** After merging several branches, run the whole set (`pnpm check`, `pnpm build && pnpm size`, the full e2e suite) before pushing, not each branch's own checks. Keep spec files on `e2e/fixtures.ts` from the start. Never start async work in a `describe.skipIf` body.
- **Source:** Verified (the merge on 2026-12-18: 682 unit tests, 142 e2e in Chromium, all budgets met)

### 2026-12-15 · Preload budget beats serving an RFN font whole: subset and rename it · `fonts` `licensing` `perf` `decision`
- **Context:** merging P1-02, P1-27 and P1-03 into main. `pnpm size` failed on 206 pages: P1-27 preloaded Playfair Display whole (104 KiB) and the Arabic and Devanagari Noto fonts (88–160 KiB), but Development.md §10 allows at most 2 preloaded fonts of 60 KiB each. P1-27's branch never ran `pnpm size`, which isn't part of `pnpm check`.
- **Learning:** A Latin subset of Playfair Display is 52 KiB, but a subset may not keep the Reserved Font Name (OFL-1.1 §3). Renaming it in the font is allowed, and the name records to rewrite include the named-instance PostScript names (IDs 263–268 here, "PlayfairDisplayRoman-…"), not only IDs 1–25. The copyright (0) and trademark (7) records must stay. With the renamed subset, font rendering in snapshots changes only where accented letters now come from the `latin-ext` file. Arabic and Devanagari can't be subset below 60 KiB without losing the script, so they aren't preloaded; their size-adjusted fallbacks cover the swap.
- **Do / Don't:** Run `pnpm build && pnpm size` before pushing anything that touches fonts, the app or its dependencies. Owner decision 2026-12-15: Playfair Display ships as "AnyPDF Display" (manifest `rename`, token `font.family.serif`); don't switch it back to whole without changing the budget. When a renamed font is added, check every name record with fontTools, not only the family name.
- **Source:** Verified (`pnpm fonts:check`, `pnpm size`, `e2e/fonts.spec.ts` and the font tests, 2026-12-15)

### 2026-12-14 · OFL Reserved Font Names on the web: WOFF2 whole is fine, subsetting is not · `fonts` `licensing` `decision`
- **Context:** P1-27, licence register F7 (Playfair Display reserves its name; Noto Sans SC/JP reserve "Source").
- **Learning:** OFL FAQ 2.2.1 lets a WOFF/WOFF2 version keep a reserved name if the font data is unchanged except for compression; FAQ 2.6 says subsetting (any glyph or feature removed) is a modification, which may not use the name. W3C WOFF2 §5 requires encoders to drop DSIG and set `head.flags` bit 11, and fontTools does exactly that; every other table round-trips byte for byte. A reserved name in the copyright or trademark notice (Noto Sans SC/JP's "Source") is not the font's name, so their subsets keep "Noto Sans SC/JP".
- **Do / Don't:** Serve RFN families whole and unpinned, or subset them **and rename them** in every name record that names the font, updating the `font.family.*` token in the same change. Superseded for Playfair Display on 2026-12-15 (next entry). `packages/tokens/scripts/fonts.py` refuses to modify a reserved face without a `rename`.
- **Source:** Verified (openfontlicense.org/ofl-faq/ and w3.org/TR/WOFF2/, read 2026-12-14; round trip checked in `fonts.py`)

### 2026-12-14 · Font swap CLS: fixed line heights make it tiny, so test with a broken fallback · `fonts` `perf` `testing`
- **Context:** P1-27 acceptance "CLS from fonts ≈ 0", `e2e/fonts.spec.ts`.
- **Learning:** Every text role sets a numeric line height, so a font swap can only shift the layout through re-wrapping. With the size-adjusted fallbacks, CLS with the fonts held back 1 s was 0.00001–0.00027 (five pages, 1280 and 360 px). Simply removing the fallback faces gave only 0.0007 at 1280 px, too close to tell apart; mis-sizing them (`size-adjust: 60%`) gave 0.0099 at 1280 px and 0.158 at 360 px. Hold the fonts back with `page.route` or the swap happens before first paint and nothing is measured.
- **Do / Don't:** Keep the mis-sized control in the test. Measure at a phone width: a narrow column re-wraps more. Chromium's `CSS.getPlatformFontsForNode` reports name ID 1, which for the variable CJK fonts is "Noto Sans SC Thin": match on the prefix.
- **Source:** Verified (Chromium, `PW_BROWSERS=chromium`, 2026-12-15)

### 2026-12-14 · `lang` on an element changes the font tokens, not the inherited font-family · `fonts` `i18n` `ux`
- **Context:** P1-27, the language switcher's Arabic name rendered in DejaVu Sans.
- **Learning:** `:lang(ar)` sets `--font-body` on `<a lang="ar">`, but `font-family` is inherited as already computed on the parent (the Latin stack), so the Arabic text fell through to a system font. `base.css` now has `:where([lang]:not(html)) { font-family: var(--font-body) }` plus `:where(h1, …, h6) [lang] { font-family: var(--font-heading) }`. The `:where()` keeps the body rule at zero specificity: `[lang]:not(html)` (0,1,1) silently beat the heading rule, and Stylelint's `no-descending-specificity` caught it.
- **Do / Don't:** Any component that sets `font-family` from a token on an element that can carry `lang` must read the custom property on that element, not rely on inheritance. Test a mixed-language element, not only a whole page in the locale.
- **Source:** Verified (`e2e/fonts.spec.ts` "headings, body and each script render in the bundled fonts", Chromium)

### 2026-12-14 · Font files through Vite: package CSS url() is rebased and hashed; preloads via `?url` globs · `fonts` `browser` `perf`
- **Context:** P1-27, `packages/tokens/build/fonts.css` imported by `apps/web/src/styles/base.css`.
- **Learning:** With `@tailwindcss/vite`, a relative `url('../fonts/files/x.woff2')` in a CSS file imported from a workspace package is resolved and emitted as `/_astro/x.<hash>.woff2`. An `import.meta.glob(…, { query: '?url', eager: true })` of the same files gives the same hashed URLs, so a `<link rel=preload>` and the `@font-face` hit one request (Chromium reported no unused preload). Vite inlines assets under 4096 bytes as `data:` URLs, which `font-src 'self'` would block; every font file is larger (a unit test checks).
- **Do / Don't:** Generate fonts.css with a path relative to its output folder (`buildTokens({ fontsUrlBase })` pins it for the drift test). Fonts need `crossorigin` on the preload even when same-origin.
- **Source:** Verified (`apps/web/dist/_astro`, `e2e/fonts.spec.ts`, 2026-12-15)

### 2026-12-14 · Subsetting toolchain: fontTools, pinned, with no timestamp and the width axis fixed · `fonts` `process`
- **Context:** P1-27, `packages/tokens/scripts/fonts.py`.
- **Learning:** fontTools 4.61.1 + brotli 1.2.1 give byte-identical WOFF2 across runs if fonts are opened with `recalcTimestamp=False` (otherwise `head.modified` changes every build). Instancing and then subsetting the same `TTFont` object fails (lazy `gvar`, KeyError): save the instance to bytes and reopen. Fixing `wdth=100` halves the files (Instrument Sans 89 → 47 KB whole; Noto Sans Arabic 362 → 211 KB) and no token uses width. GB 2312 and JIS X 0208 level-1 sets come from Python's `gb2312` and `euc_jp` codecs, so no character-list file is needed. A full `fonts.py build` takes about 70 s, mostly the CJK subsets.
- **Do / Don't:** Run `pnpm fonts:check` after changing the manifest or the tool versions. Keep `build.json` out of Prettier (`.prettierignore`): `fonts:check` compares it byte for byte.
- **Source:** Verified (two builds compared by `fonts.py check`, 2026-12-14)

### 2026-12-15 · Native `<progress>` ignores accent-color in Chromium; computed styles don't show it · `ux` `browser` `testing`
- **Context:** P1-03, `/dev/ui/` snapshots.
- **Learning:** With `accent-color: var(--control-accent)` Chromium still painted the `<progress>` value **green**, and the e2e hue check (which reads computed `color`, `background-color`, borders, `fill`, `stroke`, `accent-color`) passed, because the native fill isn't a computed style. Only looking at the screenshot showed it. Checkbox, radio and range do follow `accent-color`.
- **Do / Don't:** Draw `<progress>` by hand (`appearance: none` plus `::-webkit-progress-bar`, `::-webkit-progress-value`, `::-moz-progress-bar`). Look at the snapshots themselves before committing baselines: a passing hue check doesn't cover native widget paint.
- **Source:** Verified (`e2e/ui.spec.ts-snapshots/feedback-*.png` before and after, Chromium, 2026-12-15)

### 2026-12-15 · Component library: provider for strings, `<dialog>` focus, toast live regions · `a11y` `i18n` `decision`
- **Context:** P1-03 (`packages/ui`).
- **Learning:**
  1. Components take their own strings from a `UiProvider` (built from `islandMessages(code, ['ui', …])`), so `@anypdf/ui` imports no catalogue and has no English fallback; callers pass translated labels.
  2. `showModal()` focuses the first focusable element, which is the header's close button, so a command palette opened with Ctrl+K swallowed the typing. `Dialog` now focuses a `[data-autofocus]` control after `showModal()`. A parent's effect runs after its child's, so a wrapper can rely on the dialog already being open.
  3. axe rejects `role="alert"` on an `<ol>` (aria-allowed-role) and then its `<li>` children (listitem). Put the live role on a wrapping `<div>`.
  4. In RTL, arrow keys must follow the visual direction: read `getComputedStyle(el).direction` and swap ArrowLeft and ArrowRight (Tabs, PageGrid).
- **Do / Don't:** Wrap every island that uses `@anypdf/ui` in `<UiProvider>`. Mark a dialog's search box `data-autofocus`. Never put `role="alert"` or `role="status"` on a list.
- **Source:** Verified (`e2e/ui.spec.ts`, Chromium, 2026-12-15)

### 2026-12-15 · Status patterns: four statuses, four border styles · `ux` `a11y` `decision`
- **Context:** P1-03, design.md §2.5.
- **Learning:** design.md gives success "solid border" and info "hairline border", which can look the same. The `status.*` tokens make all four differ in border too: success solid hairline, warning dashed thick, error solid thick with a bold label, info **dotted** hairline. Each also has its own icon and a visible label ending in a colon ("Error:"), translated as one message so punctuation can follow the language.
- **Do / Don't:** Use `StatusMessage` (or the `.ui-status[data-status]` pattern) for any status. Don't add a status that differs from another only by colour or shade.
- **Source:** Verified (`e2e/ui.spec.ts` "statuses differ by icon, label and border")

### 2026-12-15 · UI snapshots depend on the machine's fallback fonts until P1-27 · `testing` `ci` `fonts`
- **Context:** P1-03 Chromium baselines in `e2e/ui.spec.ts-snapshots/`.
- **Learning:** No font files ship yet, so the snapshots render in fallbacks: in the cloud container `Georgia` and `serif` resolve to DejaVu Serif and `system-ui`/`sans-serif` to Inter (`fc-match`). A GitHub runner may have other fonts and fail every snapshot. **Inferred**: no Actions run has been seen.
- **Do / Don't:** If CI fails only on `ui.spec.ts` snapshots, regenerate the baselines there (or in the CI image) with `--update-snapshots`, and again once P1-27 bundles the fonts.
- **Source:** Verified (container fonts, `fc-match`); Inferred (CI difference). **Superseded 2026-12-18:** CI did fail; baselines now come from the pinned Playwright image (entry above).

### 2026-12-14 · Tailwind layers: a stylesheet that loads first can lose to preflight · `ux` `browser`
- **Context:** P1-26 follow-up, `/dev/tokens/` (`apps/web/src/styles/dev-tokens.css`).
- **Learning:** Cascade layer order is fixed by the first `@layer` statement the browser sees. A page stylesheet with `@layer components { … }` that loads before Tailwind's bundle declares `components` before `base`, so preflight's `* { margin: 0; padding: 0; border: 0 solid }` beats every component rule, including those in `base.css`. Astro orders CSS by import order, which is easy to get wrong.
- **Do / Don't:** Start any extra stylesheet that uses layers with `@layer theme, base, components, utilities;` and import it after the layout. `theme()` only works in files Tailwind processes; in plain CSS use a `md:` utility in markup instead.
- **Source:** Verified (`/dev/tokens/` lost its padding and swatch borders until the statement was added; Chromium, 2026-12-14)

### 2026-12-14 · Building the Astro app against other tokens: Astro API in a child process, regex aliases · `testing` `ci`
- **Context:** P1-26 follow-up, `e2e/tokens.spec.ts` built-app tests.
- **Learning:** Astro's `build()` with inline `vite.resolve.alias` (`/^@anypdf\/tokens\/(tokens|theme)\.css$/` and `/^@anypdf\/tokens$/`) merges with `astro.config.ts`, and `@tailwindcss/vite` follows the alias for CSS `@import`s, so a variant token build reaches the real app without touching the repo. Called inside the Playwright worker it failed ("Cannot find package 'react'"): Astro writes its prerender entry under `process.cwd()` (the repo root). Run it with `cwd: apps/web` in a child process (`e2e/lib/build-app.ts`), with separate `outDir`, `cacheDir` and Vite `cacheDir`.
- **Do / Don't:** Never edit `packages/tokens/src` in place for a test. Use `--src/--out` for the token build and `e2e/lib/build-app.ts` for the app.
- **Source:** Verified (`PW_BROWSERS=chromium pnpm test:e2e`, 30 passed, 2026-12-14)

### 2026-12-14 · Per-element CSS values under `style-src 'self'`: generate a stylesheet · `browser` `ux` `decision`
- **Context:** P1-26 follow-up, `/dev/tokens/` previews.
- **Learning:** The CSP blocks `style=""` and postbuild fails on it, and every inline `<style>` adds a hash to the one global CSP line. For per-element values (one preview per token) the page links `/dev/tokens.css`, an Astro endpoint (`src/pages/dev/tokens.css.ts`) that writes `[data-token="color.bg"] { --preview: var(--color-bg); }` from the token build, and one generic rule per preview kind reads `var(--preview)`. Declaring `--preview` on the preview element itself means it resolves inside nested `data-theme`/`lang` sections. Endpoints with a file extension are emitted as files despite `trailingSlash: 'always'`.
- **Do / Don't:** For data-driven styling, use a generated stylesheet keyed by data attributes, not `style` props or inline `<style>`.
- **Source:** Verified (`e2e/site.spec.ts` `/dev/tokens/` test: no CSP violations, `--preview` set; Chromium)

### 2026-12-14 · PDFium C API traps found while writing the adapter · `engine` `testing`
- **Context:** P1-10 (`feat/P1-10-pdfium-adapter`), [packages/engine-pdfium](packages/engine-pdfium/README.md).
- **Learning:**
  1. `FPDF_GetPageWidthF`/`HeightF` already apply `/Rotate`; `FPDF_GetPageBoundingBox` (FS_RECTF left, top, right, bottom) gives the unrotated media ∩ crop box.
  2. `FPDFBitmap_FillRect` writes BGRA even when rendering with `FPDF_REVERSE_BYTE_ORDER`: swap red and blue in the background colour or a coloured background comes out wrong (white and black hide it).
  3. `FPDF_RenderPageBitmap` does not draw form widgets; only `FPDF_FFLDraw` does (needs `FORM_OnAfterLoadPage`).
  4. `FPDF_GetLastError` is 4 for both a missing and a wrong password, 3 for HTML, ZIP, empty files and damaged PDFs alike, and stays stale after a successful load.
  5. `EPDF_GetPageRotateByIndex(doc, i)` returned 0 for every page of `text-rotated-pages`: load the page and use `FPDFPage_GetRotation`.
  6. Generated `\r\n` and spaces from `FPDFText_*` have zero-size boxes; `FPDFText_GetUnicode` returns full code points (wchar_t is 32-bit), read it with `>>> 0`.
  7. PDFium trusts `/Count` (`damaged-page-count-wrong`: 10 pages reported, 3 exist) and refuses a header after 1 KiB of junk.
- **Do / Don't:** Test pixel output with a non-grey background. Never let one unloadable page fail `pageInfos` for the document. Use the adapter's tests (`src/engine.test.ts`) as the reference when calling PDFium directly elsewhere.
- **Source:** Verified (`packages/engine-pdfium/src/engine.test.ts` and `corpus.test.ts`, probes on the corpus, 2026-12-14)

### 2026-12-14 · PDFium hand-off: the copy out of the heap is the cost, not its shape or the transfer · `perf` `engine`
- **Context:** P1-10, still-open.md "300 DPI pixel hand-off", measured with `pnpm --filter @anypdf/engine-pdfium measure:handoff` (Chromium 158, module worker, production CSP and Trusted Types, 62 corpus pages).
- **Learning:** At 300 DPI (8.5 MP): rasterise only 26.0 ms median, spike row-by-row copy 50.5, one whole-bitmap `HEAPU8.slice` 50.5, the adapter 48.2. Transferring the buffer costs about nothing (end to end ≈ worker time). The WASM heap can't be transferred, so one copy is the floor inside the adapter.
- **Do / Don't:** Don't expect a faster copy to fix it. Shrink what is copied (tiles, regions at the visible zoom) or keep the pixels in the worker (`OffscreenCanvas`). Make measurement workers reply with errors: an uncapped raw render of `text-huge-page` threw in `postMessage` and the page waited forever.
- **Source:** Verified in Chromium only, on a 4-vCPU cloud container (packages/engine-pdfium/README.md). Firefox, Safari and the reference laptop: not measured

### 2026-12-14 · PDFium tests need the WASM: CI builds it, local runs skip · `ci` `testing`
- **Context:** P1-10.
- **Learning:** `pnpm wasm:fetch` has nothing to download yet, but `pnpm wasm:build pdfium` is a vendored build: it downloads the pinned npm tarball, checks its sha256 and needs no Docker (about 1 s). The adapter's tests skip without `wasm/dist/pdfium/` locally and fail when `CI=true`.
- **Do / Don't:** Run `pnpm wasm:build pdfium` once in a fresh clone before `pnpm check`. Keep the "PDFium WASM" step before "Unit tests" in `ci.yml` until the artifact is published, then switch it to `pnpm wasm:fetch pdfium`.
- **Source:** Verified locally (`pnpm check` green with the build; skip path seen before it). That the CI step works on GitHub Actions is Inferred: no Actions run yet (still-open.md §2)

### 2026-12-14 · pdf-lib `copyPages` drags in unselected pages through links and fields · `engine` `forms` `pdf-spec`
- **Context:** P1-11 (`feat/P1-11-pdflib-adapter`).
- **Learning:** pdf-lib's `PDFObjectCopier` copies every reference it meets. A link's `/Dest`, an annotation's `/P` or a field's `/Parent` → `/Kids` → widget → `/P` reaches pages outside the selection, which are copied as unreachable objects (with their content and annotations, and so on transitively). The widgets are copied but `/AcroForm` is not, so viewers see no fields; the outline and the name tree are not copied either, so named destinations dangle.
- **Do / Don't:** `packages/engine-pdflib/src/copy.ts` maps references to unselected pages and to annotations on no selected page to `null`, resolves named destinations to explicit ones before copying, and rebuilds the outline and `/AcroForm`. The test `copies only the selected pages` counts page objects in the output; keep it.
- **Source:** Verified (`packages/engine-pdflib/src/preservation.test.ts`; outlines and fields compared with `qpdf --json` 11.9.0)

### 2026-12-14 · @cantoo/pdf-lib 2.11.1: passwords, encryption flag and error shapes · `engine` `pdf-spec`
- **Context:** P1-11 loader.
- **Learning:**
  1. `PDFDocument.load` without `password` throws `EncryptedPDFError` even for an empty user password (owner-only files); pass `password: ''` to open those. A wrong password throws `Error('Password incorrect')`, a missing one `Error('NEEDS PASSWORD')`, an unknown handler `Error('unknown encryption method')`.
  2. After decrypting, `doc.isEncrypted` is `false` and the trailer has no `/Encrypt`; `doc.context.isDecrypted` is the only sign the input was encrypted (it defaults to `true` on created documents).
  3. Damage shows up as `TypeError`s, parser errors or a stack overflow on a cyclic page tree (`page-tree-cycle.pdf`); `bad-startxref.pdf` and `zero-pages.pdf` open.
  4. `getRotation()` keeps negative angles (`-90`); normalise.
  5. The fork's dependencies include `node-html-better-parser`, `culori` and `fflate` (its HTML/SVG drawing), all permissive; `pnpm run licenses` passes. Watch their bundle size when the app imports the adapter.
- **Do / Don't:** Map errors in `packages/engine-pdflib/src/errors.ts` and re-run its tests on any version bump (some are matched by message).
- **Source:** Verified (probe of corpus files with 2.11.1; `src/engine.contract.test.ts`)

### 2026-12-14 · qpdf adapter: how it runs and what qpdf 12.4.3 does with damaged files · `engine` `testing`
- **Context:** P1-12 (`feat/P1-12-qpdf-adapter`), [packages/engine-qpdf](packages/engine-qpdf/README.md).
- **Learning:**
  1. Pass the Emscripten factory an `instantiateWasm` that instantiates one shared, pre-compiled `WebAssembly.Module`: a fresh instance per qpdf call then costs milliseconds (the whole 74-test suite runs in about 2 s). If instantiation fails, Emscripten never settles the factory promise, so race it with the failure. Set `thisProgram: 'qpdf'` or error lines start with the host script's name.
  2. qpdf's messages for a non-PDF (HTML, ZIP, empty) are the same as for a truncated PDF ("unable to find trailer dictionary while recovering damaged file"), so `not-a-pdf` is decided from the bytes (no `%PDF-` and no `N G obj`), not from the message. Wrong and missing passwords are both "invalid password".
  3. `--show-npages` reports the root `/Count` as written (10 for `page-count-wrong`); `--json` `pages` walks the tree (3). Use the JSON.
  4. When the input has no trailer at all, qpdf's rewrite writes a trailer without `/Size` (the output needs reconstruction again). The adapter inserts `/Size` from the xref header. `--object-streams=generate` is worse (an xref stream without a proper `/Size`).
  5. qpdf 12 refuses to write RC4 (`--allow-weak-crypto`) and an AES-256 file with a user password but an empty owner password (`--allow-insecure`). It still decrypts RC4 and 40-bit files.
- **Do / Don't:** Use `--user-password=` / `--owner-password=` / `--bits=` (qpdf 11+) rather than positional `--encrypt u o 256`, so a password starting with `-` can't be read as an option. Never put qpdf's JSON in an error message: with an owner password it can contain the recovered user password (`recovereduserpassword`).
- **Source:** Verified (`pnpm exec vitest run --project engine-qpdf` on the Docker build, sha256 `07b3c248…6983ba4`, 2026-12-14; repair table in the package README)

### 2026-12-14 · Engine WASM tests skip without the binary; CI builds it · `testing` `ci`
- **Context:** P1-12.
- **Learning:** `wasm/dist/` is git-ignored and `pnpm wasm:fetch` has nothing published, so adapter tests that need a WASM engine can't run in the `quality` job. They skip with a message naming the build command; `ANYPDF_REQUIRE_WASM=1` makes a missing binary fail, and the CI job `engine-wasm` sets it after `pnpm wasm:build qpdf`. A test file whose only `describe` is behind an `if` fails with "No test suite found" when skipped: add an `it.skip` with the reason in the `else` branch.
- **Do / Don't:** Follow the same pattern for the PDFium adapter (P1-10) and later engines: a `test/runtime.ts` that finds the dist folder, a visible skip, and a CI step that builds or fetches the engine before running with `ANYPDF_REQUIRE_WASM=1`.
- **Source:** Verified (runs with and without `ANYPDF_QPDF_DIST=/nonexistent`, with and without `ANYPDF_REQUIRE_WASM=1`, 2026-12-14). The CI job itself has not run yet.

### 2026-12-14 · i18n: one formatter, messages passed to islands as props · `i18n` `decision` `perf`
- **Context:** P1-19 (`feat/P1-19-i18n`).
- **Learning:** i18next + i18next-icu formats on both sides. Astro pages use `getT(code)` from `@anypdf/i18n/catalogues`, which bundles every catalogue with `import.meta.glob`; islands must never import that entry. Instead the page passes `islandMessages(code, [namespaces])` as a prop and the island builds a translator from it (`useT`), so hydrated text equals the static HTML and nothing is fetched. Missing keys are filled from English when the catalogue is built, so the translator has no fallback language. The shared runtime chunk (i18next, i18next-icu, intl-messageformat with its parser) is about 30 KiB gzip; the largest tool-island page is 97.5 KiB gzip against a 150 KiB budget.
- **Do / Don't:** Send an island only the namespaces it uses. Never print a key on a miss: `t()` throws `MissingMessageError`. Keys are typed from `locales/en/*.json`; dynamic keys (tool IDs) go through `translator.has()`.
- **Source:** Verified (`pnpm size`; chunk sizes in `apps/web/dist/_astro`, 2026-12-14)

### 2026-12-14 · Lint traps: `*/` in comments, Astro files, type-aware lintText · `ci` `testing` `i18n`
- **Context:** P1-19 lint rules.
- **Learning:**
  1. A JSDoc comment containing a glob like `apps/*/src` ends at `*/`, and `eslint.config.js` then fails to parse.
  2. `eslint-plugin-astro` 3.2.3 lints `.astro` templates and `eslint-plugin-i18next`'s `no-literal-string` works on them (Astro text is JSXText). Type-aware rules don't work there (no TS program), so the config applies `tseslint.configs.disableTypeChecked` to `.astro`.
  3. In `mode: 'jsx-only'` the i18next rule also flags component props (`page="about"`) and Astro directives, because without types it can't tell them from text. P1-19 uses `jsx-text-only` plus a `no-restricted-syntax` rule for named visible attributes (`alt`, `title`, `aria-label`, `placeholder`…).
  4. `ESLint.lintText()` with a path the TS project doesn't know fails with "not found by the project service"; lint probe code under the path of an existing file instead.
  5. The ICU printer's typings declare their own copy of the `TYPE` enum; cast once (`print()` in `packages/i18n/src/icu.ts`).
- **Do / Don't:** Keep globs out of `/** */` comments. Test lint rules with `lintText` against a real file path.
- **Source:** Verified (local runs, 2026-12-14; `packages/i18n/scripts/lint.test.ts`)

### 2026-12-14 · hreflang takes BCP 47 script subtags; URLs use the lowercase code · `i18n` `decision`
- **Context:** P1-19, ADR-0008 §6 question 2.
- **Learning:** Google's hreflang docs accept ISO 639-1 language + optional ISO 3166-1 region, allow an ISO 15924 script (`zh-Hans`, `zh-Hant` are their examples), and treat the value as case-insensitive. AnyPDF keeps `code` = `hreflang` = BCP 47 (`pt-BR`, `zh-Hans`) and `segment` = `code` lowercased (`/pt-br/`); `i18n:check` enforces both. Non-Latin locales (AR, HI, ZH-Hans, JA) use English ASCII slugs, a reversible default (ADR-0008 §6 question 1).
- **Do / Don't:** Never write a URL segment or hreflang by hand: take them from `locales.json`. Change a slug policy before P12-01 publishes, or plan one redirect per tool per locale.
- **Source:** Verified (developers.google.com "Tell Google about localized versions of your page", read 2026-12-14)

### 2026-12-14 · Pseudo-locale overflow test: prove it can fail · `i18n` `testing` `ux`
- **Context:** P1-19 acceptance "pseudo-locales render without overflow".
- **Learning:** The overflow check (`e2e/i18n.spec.ts`) passed even with `overflow-wrap: anywhere` removed, because the en-XA text has spaces and wraps anyway. Injecting `white-space: nowrap` on the lead made it fail ("page scrolls sideways: 391 > 360"), so the detector works; today's placeholder pages simply don't overflow. Pseudo-locales are built only with `ANYPDF_PSEUDO_LOCALES=1` (in `turbo.json` `env`, so the build cache keys on it).
- **Do / Don't:** When a layout test passes first time, break the layout on purpose once to see it fail. `E2E_SKIP_BUILD=1` needs a build made with `ANYPDF_PSEUDO_LOCALES=1`.
- **Source:** Verified (local Chromium runs, 2026-12-14)

### 2026-12-14 · Astro 7 under the strict CSP: 3 inline scripts, 1 inline style, no style="" · `browser` `pwa` `decision`
- **Context:** P1-01 (`feat/P1-01-astro-site-shell`), ADR-0001 §6 question 1.
- **Learning:** Astro 7.5.1 with React 19 emits one inline `<style>` (`astro-island,astro-slot,astro-static-slot{display:contents}`) and one inline script for the island runtime plus one per `client:*` directive in use, only on pages with an island. React emits no `style=""` unless a `style` prop is used. With these hashed into `dist/_headers`, the island runtime and TanStack Router run under `require-trusted-types-for 'script'` with no violation in Chromium. A `<style>` element hash needs no `'unsafe-hashes'`.
- **Do / Don't:** `pnpm build` runs `apps/web/scripts/postbuild.ts`, which hashes inline scripts and styles and fails on `style=""`. Never pass a `style` prop to server-rendered React. Edit `apps/web/public/_headers`, never `dist/`. Adding a new `client:*` directive adds a hash; keep the CSP line under 2,000 characters (the step checks).
- **Source:** Verified (grep of `apps/web/dist/**/*.html`; `e2e/site.spec.ts` under the production headers fails when a hash is removed)

### 2026-12-14 · apps/web: build tools are devDependencies; the licence gate counts only shipped code · `licensing` `ci`
- **Context:** P1-01.
- **Learning:** With `astro` in `dependencies`, `pnpm run licenses` failed on sharp's libvips (LGPL-3.0) and lightningcss (MPL-2.0): build-time tools that are never served. The gate checks production dependencies as "shipped".
- **Do / Don't:** In `apps/web`, `dependencies` holds only code bundled into the browser (React, TanStack Router); Astro and its integrations are `devDependencies`. The Astro island runtime and `@astrojs/react` client code still ship, and both are MIT. Set `ASTRO_TELEMETRY_DISABLED=1` in CI and on Pages (`turbo.json` passes it through strict env mode).
- **Source:** Verified (`pnpm run licenses`: 5 failures before, 0 after; npm licence fields of astro 7.5.1 and @astrojs/react 7.1.10)

### 2026-12-14 · P1-01 toolchain traps: Node 22.23.4, astro check, noscript, .gitkeep · `ci` `testing` `process`
- **Context:** P1-01.
- **Learning:**
  1. Astro 7 needs Node ≥ 22.23.4; root `engines` and the Pages `NODE_VERSION` were raised.
  2. `astro check` (`@astrojs/check` 0.9.12) crashed in the cloud container: `@emnapi/core` is in the lockfile but pnpm never installed it, even as a direct devDependency (cause not found). `pnpm typecheck` uses `astro sync && tsc` for now (still-open.md).
  3. Playwright's `javaScriptEnabled: false` stops scripts but Chromium still parses `<noscript>` as raw text, so its content is never visible. Check its `textContent` instead.
  4. A Vitest `projects` glob such as `apps/*` fails on a stray `apps/.gitkeep`.
  5. Prettier and ESLint skip `.astro` files (no plugins installed).
- **Do / Don't:** Run e2e with `PW_BROWSERS=chromium pnpm test:e2e`; Playwright builds and starts `pnpm preview`, and `E2E_SKIP_BUILD=1` reuses a build.
- **Source:** Verified (local runs, 2026-12-14)

### 2026-12-14 · Token overrides must repeat every dependent custom property · `ux` `i18n` `decision`
- **Context:** P1-26 token build (`packages/tokens/scripts/build.mjs`).
- **Learning:** A custom property's `var()` is resolved on the element that declares it, and descendants inherit the result. So `:root { --text-h1-family: var(--font-heading) }` plus `:lang(ar) { --font-heading: … }` does nothing for a nested `<section lang="ar">`: its `--text-h1-family` is still Playfair. The same happens with component tokens under a nested `[data-theme="dark"]`. The build compares each override set (dark, each locale) with the base and writes every token whose resolved value differs, dependents included, keeping `var()` references.
- **Do / Don't:** Never hand-write an override block with only the changed token. Add themes and locales as source files and let the build compute the block. The e2e fixture's `lang="ar"` section catches a regression.
- **Source:** Verified (`e2e/tokens.spec.ts` checks `ar-h2` starts with Noto Naskh Arabic on Chromium; `test/build.test.ts` checks the `:lang(ar)` block, 2026-12-14)

### 2026-12-14 · Tailwind v4 on tokens: `@theme inline reference`, and what the reset doesn't stop · `ux` `ci`
- **Context:** P1-26 `theme.css`, checked with Tailwind 4.3.5's `compile()`.
- **Learning:**
  1. `@theme { --*: initial; }` removes the default palette, sizes, fonts and the `--spacing` multiplier, so `bg-red-500`, `text-sm`, `p-7` and `font-serif` generate nothing. With `--spacing-<n>` keys only, `p-4` exists but an off-scale step such as `p-7` doesn't.
  2. `@theme inline reference { --color-surface: var(--color-surface) }` makes utilities use `var(--color-surface)` directly and emits no theme variables, so `tokens.css` stays the only source and themes/locales cascade. The self-reference is safe because it is never emitted.
  3. The namespaces `--z-index-*`, `--transition-duration-*` and `--border-width-*` work (`z-modal`, `duration-fast`, `border-thick`). But bare values still generate (`z-10`, `duration-150`), and so do arbitrary values (`p-[3px]`).
  4. Breakpoints must be literal in `@theme`: media queries can't read custom properties.
- **Do / Don't:** P1-28 must ban bare numeric `z-*`/`duration-*` and arbitrary values with a lint rule; the reset alone doesn't. Colour utilities are named after the semantic role (`text-text-muted`, `bg-bg`), not shortened.
- **Source:** Verified (`packages/tokens/test/build.test.ts`; manual `compile()` runs, 2026-12-14)

### 2026-12-14 · Token build output is committed; Style Dictionary keeps values as written · `process` `testing`
- **Context:** P1-26, switching the brand generator off its snapshot.
- **Learning:** `packages/tokens/build/` is committed so typecheck, tests and Node tools (the brand generator) work without a build step and CI needs no new job. A Vitest drift test rebuilds into a temp dir and compares. Style Dictionary 5.8.0 with only `name/kebab`, `fontFamily/css` and `cubicBezier/css` leaves colours as written (`#FFFFFF` stays upper case), so the brand assets regenerated byte-identical (all 12 files, same sha256). The `css` transform group would have rewritten colours. String values with embedded references (`'Noto Naskh Arabic', {font.family.serif}`) resolve correctly, even when the reference is a font-stack array.
- **Do / Don't:** After editing `packages/tokens/src`, run `pnpm tokens:build` and commit `build/`. Don't add Style Dictionary colour transforms without checking `pnpm run brand` output. `.prettierignore` and Stylelint skip `build/`.
- **Source:** Verified (sha256 of `apps/web/public` before/after `pnpm run brand`, 2026-12-14)

### 2026-12-14 · Engine API conventions every adapter must follow · `engine` `decision` `testing`
- **Context:** P1-09 (`feat/P1-09-engine-api`), [packages/engine-api](packages/engine-api/README.md).
- **Learning:** The contract suite fixes these rules for P1-10/11/12: page indexes are 0-based; render regions and text boxes are in view space (rotation applied, origin top-left of the crop box); `/Rotate -90` is reported as 270; a `PdfHandle` belongs to the engine that opened it (`engineId`), and other engines or closed handles get `invalid-handle`; every method rejects **asynchronously** with an `EngineError` (a synchronous throw fails the suite); inputs are never modified or detached; renders above `capabilities.maxPixels` reject with `limit-exceeded`; capability flags must be honest (an assembler whose output is unencrypted must say `preservesEncryption: false`). The registry shares one load between callers, does not cache a failed load, and a caller's abort stops only its own wait.
- **Do / Don't:** In an adapter package, call `describeEngineContract({ name, roles, create, verifier })` from `@anypdf/engine-api/contract`; for writers (pdf-lib, qpdf) pass the PDFium adapter as `verifier`. Wrap engine exceptions with `toEngineError` at the adapter boundary. Send errors across `postMessage` with `toJSON`/`EngineError.fromJSON`. Never import `/contract` or `/testing` from product code (they use vitest and `node:fs`).
- **Source:** Verified (`pnpm check`: the fake engine passes all contract tests; a mutated fake that drops rotation, skips decryption or misreports `preservesEncryption` fails 5 of them, 2026-12-14)

### 2026-12-14 · Fixture tables must be checked against the corpus; strict-lint traps · `testing` `ci`
- **Context:** P1-09.
- **Learning:**
  1. `damaged/bad-startxref.pdf` has **3 pages** (truth file), not 1 as first assumed; `fixtures.test.ts`, which compares the contract fixture table with `bench/corpus/manifest.json` (`expect`, sha256) and the truth files, caught it. Page sizes and rotations are not in the truth files: they come from the generator specs (`bench/src/corpus/sets/text.ts`).
  2. typescript-eslint strict: `[...str]` fails `no-misused-spread` (use `Array.from(str)` where code points are meant); `expect(() => fn()).toThrow()` with a void `fn` fails `no-confusing-void-expression` (use a block body); `async` without `await` fails `require-await` (return `Promise.resolve().then(...)` so validation errors still reject instead of throwing synchronously).
  3. A new workspace package needs `pnpm install` once so `pnpm-lock.yaml` gets its importer entry; CI installs with `--frozen-lockfile`.
- **Do / Don't:** Take fixture facts from the manifest, truth or generator, never from memory, and keep `fixtures.test.ts` green when adding a fixture. Commit the lockfile change with a new package.
- **Source:** Verified (test failure and fix in this branch; ESLint 10.16 / typescript-eslint 8.75 output). That CI would fail without the lockfile entry is Inferred (pnpm 10 `--frozen-lockfile` behaviour), not run

### 2026-12-14 · Storage: clear-all, Trusted Types and Dexie across tabs · `pwa` `browser` `decision` `testing`
- **Context:** P1-06 storage package (`packages/storage`, `e2e/storage.spec.ts`).
- **Learning:**
  1. Clear-all keeps the service-worker precache by default (public app code only) and removes it, with the service-worker registration, only under "also remove the offline app" (ADR-0004 §6). The precache is found by name prefix `anypdf-precache`.
  2. Under the production CSP (`require-trusted-types-for 'script'`), `navigator.serviceWorker.register('/sw.js')` throws "requires 'TrustedScriptURL' assignment" in Chromium. `new Worker(url)` is the same kind of sink.
  3. Deleting the IndexedDB database while another tab holds a Dexie connection is not blocked: Dexie closes on `versionchange` by default.
  4. OPFS, Cache Storage and service workers need a secure context; `http://localhost` from a Node `http` server is enough for e2e. A Vite `build({ build: { write: false, lib } })` bundles a package for the page without adding a dev server.
  5. The type-checked lint flags `globalThis.navigator?.storage` as an unnecessary optional chain although `navigator.storage` is missing in Node and insecure contexts. Read optional platform APIs through `packages/storage/src/env.ts`.
- **Do / Don't:** Name OPFS entries by random id, never by the user's file name. Write bytes before the metadata record, and run `reconcile()` at start-up. Give every service-worker and worker URL a Trusted Types policy. Check clear-all with the raw browser APIs, not with the package's own report.
- **Source:** Verified in Chromium 1243 (`e2e/storage.spec.ts`, 5 tests, repeated). Firefox and WebKit behaviour: Inferred (still-open.md §2)

### 2026-12-10 · qpdf rebuilt with -fwasm-exceptions; other C++ engines checked · `engine` `ci`
- **Context:** P0-12 follow-up (`fix/P0-12-qpdf-wasm-exceptions`), from P0-03 §4.
- **Learning:** `-fwasm-exceptions` goes in `build.args` in the manifest (qpdf: `cxx` exported into `CXXFLAGS` before CMake, plus `link`), so the input hash changes with it. Don't pass `-DCMAKE_CXX_FLAGS`: it replaces the env `CXXFLAGS` and drops `-ffile-prefix-map`. The Docker build is reproducible and gives the same `qpdf.wasm` as the P0-03 test build (sha256 `07b3c248…6983ba4`, +303 KB raw). HarfBuzz is built with `-fno-exceptions` and doesn't throw; jbig2enc has no `throw`; Tesseract 5.5.5 throws only for a malformed `-c` CLI argument and an invalid dropout layer (training network specs), so all three stay without it. In the cloud session the Docker daemon must be started (`dockerd`), and Docker Hub can return 429 for the pinned emsdk image: `docker pull` it with retries first.
- **Do / Don't:** When an engine that throws is added, put `-fwasm-exceptions` in both its compile and link args, and add a smoke check that hits a throwing path. If the Tesseract adapter ever passes user-built `-c` values, validate the `key=value` form first or rebuild Tesseract with the flag.
- **Source:** Verified (`pnpm wasm:build qpdf --verify-repro`; `wasm/smoke/qpdf-exceptions.mjs` passes on the new build and fails with "Aborted" on the old one; source grep of jbig2enc 0.32 and Tesseract 5.5.5 at the pinned commits)

### 2026-12-10 · Corpus: check image stream lengths; `--only` builds any subset · `testing` `pdf-spec`
- **Context:** P0-07 fix (`fix/P0-07-corpus-defects`), defects found by the P0-03 engine spikes.
- **Learning:**
  1. `images-16-bit` declared 600 × 400 but the generator drew 500 × 350 samples (1,050,000 bytes, not 1,440,000). No reader complained: engines silently paint the missing rows black, so neither the oracle run nor an open test catches it. Image data must be exactly ceil(Width × components × BPC / 8) × Height bytes after Flate (ISO 32000-1 §8.9.3).
  2. `pnpm bench:corpus --only X` keeps previous manifest entries for specs it does not build. For on-demand files those entries name truth files that may not exist locally, and the personal-data scan read them unconditionally (ENOENT). Unbuilt generated files are now skipped; a missing committed truth file is still an error.
  3. The font check ran for every build, even one that only builds Standard 14 font files. Specs marked `fonts: false` (the `large` set) build without `pnpm bench:fonts`; anything else fails before writing a file, with a one-line "run `pnpm bench:fonts`" message.
- **Do / Don't:** Build image XObjects through `rawImage` (it throws on a sample-length mismatch) and keep the `image streams` test in `corpus.test.ts` green. Mark a new spec `fonts: false` only if it uses Standard 14 fonts and no Chromium; `gen/font.ts` still fails clearly if it is wrong.
- **Source:** Verified (the old `16-bit.pdf` fails the new check: 1,050,000 of 1,440,000 bytes; `--large --only image-heavy` and `--only large-2500` rebuild with unchanged sha256; `pnpm bench --adapter oracle` scores 1; 2026-12-10)

### 2026-12-11 · LibreOffice WASM pack: 36.8 MiB brotli, 2.2 s cold, 64 ms warm DOCX → PDF · `office` `perf` `engine`
- **Context:** P8-01 groundwork, spike (d) ([report](docs/spikes/P8-01-libreoffice-wasm.md)).
- **Learning:** Our headless 26.8.3.1 build is 190 MiB raw / 36.8 MiB brotli; `soffice.wasm` alone is 147.5 MiB raw and **32.8 MiB brotli, over Cloudflare's 25 MiB limit even compressed**. In Chromium on the 4-vCPU container: UNO ready in 2.2 s (loopback, so no download time), first conversion 0.7 s, then 37–104 ms per 1–3-page DOCX. Text fidelity is identical to desktop LibreOffice; SSIM ≥ 0.96 on 9/10 files. The pack has **no fonts** (`--without-fonts`), so fonts must be written into its file system (`/usr/share/fonts/…` is in its fontconfig) in `preRun`. `soffice.data.js.metadata` is fetched at run time and must ship too.
- **Do / Don't:** Ship `soffice.wasm` in 24 MiB parts and reassemble before `WebAssembly.compile`. Load OFL fonts before boot. Keep one warm instance: boot is 30× a warm conversion. Run conversions through UNO (`Module.uno_scripts` + `Module.uno_mainPort`), not `--convert-to`.
- **Source:** Verified (`spikes/p8-01/results/`). Reference-laptop and production-CSP behaviour: Inferred, not measured

### 2026-12-11 · LibreOffice WASM recipe traps · `engine` `ci` `office`
- **Context:** P8-01, first real run of the P0-12 LibreOffice recipe.
- **Learning:** The cross build's native side needs **GCC ≥ 13** (emsdk 4.0.10's image has 11.4) plus meson and ninja; `CFLAGS=-O3` with `-Werror` breaks a configure probe; build-side externals need `make gb_Side=build fetch`; the target is `make build PARALLELISM=n` (no `build-nocheck`); `$container` must be set to build as root; `NOTICE` is generated into `instdir/`. snapshot.ubuntu.com returns 5xx on cache misses (retry, it's not a block). A BuildKit secret read by apt needs `mode=0444`. Compile: 2 h 18 min on 4 vCPUs, 6.7 GB tree.
- **Do / Don't:** Use the recipe as fixed on `build/P8-01-libreoffice-wasm`. Budget about 2.5 h and 7 GB of disk. Run long builds in a resumable loop: a worker restart kills `dockerd`, and `make` resumes where it stopped.
- **Source:** Verified (build logs of the 2026-12-11 run; `wasm/README.md` LibreOffice section)

### 2026-12-11 · Built LibreOffice pack: no Qt, no GPL-only part · `licensing` `office`
- **Context:** P8-01; confirms the 2026-12-10 "needs no Qt" entry and register F1.
- **Learning:** In the built output `ENABLE_QT5`/`QT6` are empty, there are no Qt or poppler strings, and the build's own licence list (`workdir/CustomTarget/readlicense_oo/license/LICENSE.html`, `license.xml` filtered by `BUILD_TYPE`) has no GPL-only component. Zstandard links the GPL text but is BSD-dual. The Hunspell/Hyphen/MyThes engines are compiled in, without dictionaries.
- **Do / Don't:** Ship `LICENSE.html` with the pack (now a recipe output). Re-run `spikes/p8-01/src/licence.mjs` on every new LibreOffice version. Still to decide: the Hunspell engine licence choice (needs-adr) or stripping it.
- **Source:** Verified (`spikes/p8-01/results/licence.json`, register F1 and §3.3)

### 2026-12-10 · ADR-0002 decided: PDFium everywhere, pdf.js test-only · `engine` `decision` `perf`
- **Context:** P0-03 engine spikes ([report](docs/spikes/P0-03-engine-spikes.md)).
- **Learning:** PDFium passed every ADR-0002 reject row (first page of 1,000 pages in 148 ms, no hangs or crashes on 33 damaged/encrypted files, PDFium wrong on 0 of 72 pages, core engines 3.29 MB brotli). The pdf.js text layer failed row 7 (IoU 0.740 vs 0.8): horizontal positions agree (x-IoU 0.998), the line-height convention doesn't, and pdf.js extracts wrong text on the Arabic files (CER up to 1.15 vs PDFium 0.23). A single-threaded PDFium worker pool gave the same throughput with and without COOP/COEP.
- **Do / Don't:** Build the viewer text layer, find and copy from PDFium text and char boxes. Don't ship pdf.js in the app; use it only as the CI cross-check renderer. Don't plan on a multithreaded PDFium build without measuring a gain first.
- **Source:** Verified (`spikes/p0-03/results/`, ADR-0002 §8)

### 2026-12-10 · PDFium in WASM: fonts, form-fill and control characters · `engine` `fonts` `forms` `i18n`
- **Context:** P0-03, PDFium adapter behaviour.
- **Learning:** WASM PDFium has no system fonts: a non-embedded Japanese font rendered as a blank page until a Noto fallback was registered (`EPDFFont_RegisterMemFont` + `EPDFFont_AddFallbackFont`). Registering all 7 Noto families took about 1.1 s per worker. Without the form-fill environment (`FPDFDOC_InitFormFillEnvironment`, then `FPDF_FFLDraw`), NeedAppearances field values are invisible. `FPDFText_GetText` returns C0 control characters for unmapped CIDs (Arabic CER 0.341 raw, 0.130 filtered). At 300 DPI, copying the bitmap out of the WASM heap row by row and posting it cost more than the rasterisation (79 ms total vs 28 ms raster, median). The vendored runtime doesn't export `lengthBytesUTF8`.
- **Do / Don't:** In P1-10, always init the form-fill environment, register fallback fonts per script on demand (CJK as lazy packs), strip C0 controls except tab and newline from extracted text, and hand pixels off without an extra copy. Encode C strings with `TextEncoder`.
- **Source:** Verified (`spikes/p0-03/results/browser.json`, `fidelity-review.json`, `bench-pdfium*.json`)

### 2026-12-10 · qpdf WASM needs -fwasm-exceptions; callMain mutates its args · `engine` `ci`
- **Context:** P0-03 spike (c) on the P0-12 qpdf build.
- **Learning:** Emscripten builds without exception support turn every C++ `throw` into an abort, and qpdf throws for routine recoverable problems: repair aborted on 18/23 damaged files and `--empty --pages` merge always aborted. Adding `-fwasm-exceptions` to the compile and link flags removed every abort (+0.04 MB brotli). Separately, `callMain(args)` changes the array it's given, and getopt-based CLIs (OpenJPEG) keep option state between calls.
- **Do / Don't:** Build every C++ engine that throws with `-fwasm-exceptions` (qpdf recipe fixed on `fix/P0-12-qpdf-wasm-exceptions`). Pass `callMain` a copy of the arguments, and use a fresh module instance per CLI call for getopt tools.
- **Source:** Verified (`spikes/p0-03/results/qpdf.json` vs `qpdf-wasm-exceptions.json`)

### 2026-12-10 · pdf-lib and tesseract.js traps · `engine` `forms` `ocr` `licensing`
- **Context:** P0-03 spikes (b) and (e).
- **Learning:** `@cantoo/pdf-lib` 2.11.1 merges keep pages, annotations and widgets but drop the outline and the `/AcroForm` field list (PDFium then reads 0 fields), and saving a password-opened file writes it **unencrypted** without warning. `check()` on a NeedAppearances checkbox left PDFium reading "Off". tesseract.js 7 loads its core and language data from jsDelivr unless `corePath`, `workerPath` and `langPath` are set; it doesn't auto-rotate (sideways pages CER 0.92) and reads two-column pages in the wrong order (CER 0.63).
- **Do / Don't:** Merge outlines and AcroForm fields ourselves, and re-encrypt through qpdf after any pdf-lib save of an encrypted input. Always self-host tesseract.js assets (no network calls). Run OSD or our own rotation detection and a layout pass before OCR.
- **Source:** Verified (`spikes/p0-03/results/pdflib.json`, `ocr-bench-all.json`)

### 2026-12-10 · Headless-browser measurement traps · `testing` `browser` `perf`
- **Context:** P0-03 browser harness under the production CSP.
- **Learning:** Code run through Playwright's `page.evaluate` is exempt from CSP, so an eval probe there reports "allowed": probe from the page's own module code. `performance.measureUserAgentSpecificMemory` isn't available headless; renderer RSS from `ps` varies by up to about 30 % between runs. A 200 × 200 inch page at 300 DPI exhausts canvas memory in pdf.js: cap pixels per render. pdf.js `PDFDocumentProxy` has no `destroy()`: destroy the loading task.
- **Do / Don't:** Probe CSP from page code, give memory numbers as ranges over several runs, and cap render size in every engine.
- **Source:** Verified (`spikes/p0-03/web/harness.mjs`, `results/browser.json`)

### 2026-12-10 · Benchmark corpus: synthetic, reproducible, large files on demand · `testing` `decision`
- **Context:** P0-07 benchmark corpus v0 and harness.
- **Learning:** All 207 files are generated by code in `bench/src/`, so they have no download provenance and no personal data. Every file that doesn't use Chromium rebuilds byte for byte. Fixed dates and IDs make that work, and so does deriving the trailer ID from the truth. The 3 large files (2,500 and 10,000 pages, 100 MB of images) are written without compression, so their sha256 doesn't depend on the zlib version; they and their truth are gitignored, and the manifest keeps their sha256. Chromium-made files (scans, JPEG/WebP, the Chromium-printed tagged PDFs) are committed and change only with the Chromium version. In the Chromium PDFs, the dates and the `/ID (nodeNNNNNNNN)` structure IDs vary on every run; they are pinned in place without changing the length, so xref offsets stay valid.
- **Do / Don't:** Add corpus files as generator specs, never by hand. Run `pnpm bench:corpus` twice and check that nothing changes. Keep committed files ≤ 2 MiB (`corpus.test.ts` enforces it) and mark bigger ones `storage: 'generated'`. The nightly workflow fails when a committed non-Chromium file no longer rebuilds identically.
- **Source:** Verified (repeated full rebuilds give an identical manifest, 2026-12-10)

### 2026-12-10 · fontkit: variable Noto defaults, one CID per glyph and text, no name table in subsets · `fonts` `pdf-spec` `testing`
- **Context:** P0-07 PDF writer for the corpus (`bench/src/gen/font.ts`).
- **Learning:**
  1. Noto Sans Hebrew, SC, JP and KR are variable fonts whose default instance is Thin. Subsetting them as loaded embeds Thin outlines. `font.getVariation('Regular')` fixes the outlines, but fontkit keeps the `-Thin` PostScript name, so set the instance name yourself.
  2. One glyph can stand for different text (Arabic presentation forms, ligatures). A single ToUnicode entry per glyph gives wrong extraction ("نالعالم"). Give each (glyph, text) pair its own CID and map CIDs to glyphs with a CIDToGIDMap stream.
  3. fontkit's TrueType subset holds only head, hhea, loca, maxp, prep, glyf and hmtx, with no name table. So the Reserved Font Name "Source" in Noto Sans CJK never appears in our PDFs.
  4. In the Standard security handler, the strings of the /Encrypt dictionary itself must not be encrypted, or readers report "Incorrect password".
- **Do / Don't:** When an engine embeds Noto CJK or Hebrew, choose the instance explicitly. Test extraction of Arabic and Devanagari with a real extractor, not by reading the content stream.
- **Source:** Verified (pdffonts and pdftotext on the corpus, fontkit 3.0.0 subset table list, 2026-12-10)

### 2026-12-10 · Personal-data scan of the corpus, and what the harness can't score yet · `testing` `redaction`
- **Context:** P0-07 (`bench/src/corpus/pii.ts`, `bench/src/harness/`).
- **Learning:**
  1. A regex scan of raw PDF bytes gives false positives on xref rows, widths, QuadPoints and image data. Scan only dictionary and Tj literal strings, UTF-16 hex strings and XML, and skip image, font and ICC streams.
  2. Number patterns need a lookbehind that allows a separator (`(?<!\d[ -]?)`). The first version never matched a card number that followed a space, and only the unit test caught it.
  3. Levenshtein must be banded (Ukkonen) and page-wise. The plain O(n²) version never finished on the 1,000-page file.
  4. SSIM-based tasks (compression, Office→PDF) and the veraPDF pass rate need a renderer or validator adapter. Until then the harness records only the compression ratio and "is it a PDF".
- **Do / Don't:** Any new corpus generator must pass `pnpm bench:corpus` (it fails on findings) and `corpus.test.ts`. Use 555-01xx numbers and example.org addresses only. Run `pnpm bench --adapter oracle` after changing metrics: every score must be 1. poppler, LibreOffice and Pillow were used for local spot checks only (poppler is GPL); they are not dependencies.
- **Source:** Verified (unit tests and harness runs, 2026-12-10)

### 2026-12-10 · Brand assets: outline the text, rasterise with Playwright, keyline the tile · `fonts` `licensing` `pwa` `ux`
- **Context:** P0-09 placeholder brand (`pnpm run brand`, [docs/brand/placeholder-brand.md](docs/brand/placeholder-brand.md)).
- **Learning:**
  1. Converting Playfair Display text to SVG outlines sidesteps the Reserved Font Name rule: no font file ships. opentype.js 2.0.0 (MIT) reads the google/fonts variable TTF and applies `variation: { wght }` in `getPath`, so any weight on the axis works without instancing. It ships no TypeScript types (`@types/opentype.js` is 1.x), so a local `opentype.d.ts` covers the subset we use. Family names are under `font.names.windows`, not `font.names`.
  2. Playwright's Chromium rasterises SVG to PNG (`screenshot({ omitBackground: true })`) with no extra dependency, and the output is byte-for-byte identical across runs. ICO can hold PNG frames directly, written with a few lines of `Buffer` code.
  3. A black tile disappears on dark backgrounds; a `gray.500` keyline keeps its edge visible. The `monochrome` manifest icon must be a knockout (alpha only), not white-on-black. At 16 px Playfair's hairlines blur.
  4. `pnpm run <script> -- --flag` passes a literal `--` to the script; `node:util` `parseArgs` then rejects it as a positional, so filter it out.
  5. The repo's ESLint (strict type-checked, `checkJs`) applies to `.mjs` in `tools-cli`: add `// @ts-check` and JSDoc types, and import `process` and `Buffer` from `node:` modules (Node globals are only declared for `.js`/`.ts` there).
- **Do / Don't:** Ship brand text as outlines, never as a subset font. Pin the source font by commit and sha256. When P1-26 lands, make the generator read the token build and delete `tools-cli/src/brand/brand-tokens.json`. Check a final logo at 16 px.
- **Source:** Verified (local runs, 2026-12-10: opentype.js 2.0.0, Playwright 1.63.0, google/fonts `11798075`; light/dark preview inspected). The "artwork made with an OFL font needs no NOTICE entry" reading is Inferred (OFL FAQ)

### 2026-12-10 · LibreOffice's headless WASM build needs no Qt · `licensing` `office` `engine` `decision`
- **Context:** P0-12, LibreOffice recipe.
- **Learning:** `static/README.wasm.md` at `libreoffice-26.8.3.1` describes two WASM builds: the Qt5 GUI build (which statically links Qt 5.15, LGPL-3.0: register F1) and a **headless** build (`--disable-gui`, "No Qt needed") for embedding in another product. It asks for emsdk **4.0.10** for the Qt build. `--with-wasm-module` defaults to `calc writer`; impress is off by default because debug builds get too large for Chromium. Plain `configure` puts the build user's name into the vendor string unless `--with-vendor` is set.
- **Do / Don't:** Build the Office pack headless (`--disable-gui`) so Qt isn't linked. When the first real build finishes, confirm it from `license.xml` and the WASM strings, then update register F1 and §3.3. Keep `--with-vendor` set for reproducibility.
- **Source:** Verified (README.wasm.md and configure.ac at the tag; every configure flag in the manifest exists in configure.ac). No Qt in the built pack: Verified 2026-12-11 (P8-01, entry above)

### 2026-12-10 · WASM pipeline traps (Docker, Emscripten, GitHub) · `engine` `ci` `process`
- **Context:** P0-12, building seven engines in the emsdk 7.0.4 image.
- **Learning:**
  1. The cloud container has `dockerd` but doesn't start it: run `nohup dockerd &` as root. A worker restart kills it. Pulls from Docker Hub work through the proxy, but build containers can't use the session's TLS-intercepting proxy, so a Dockerfile step that needs network (apt, LibreOffice's `make fetch`) can't run from a session.
  2. `codeload.github.com` is blocked (403), so `github.com/<o>/<r>/archive/<tag>.tar.gz` fails; release assets and `git fetch --depth 1 <url> <commit>` work. Archive tarballs aren't byte-stable anyway, so git sources are pinned by commit plus our own tree digest of `git archive`.
  3. The emsdk image has CMake and make only (no autotools, meson or pkg-config). The Emscripten CMake toolchain forces a `.js` executable suffix, even with `-DCMAKE_EXECUTABLE_SUFFIX=.mjs`: copy the ES module to `.mjs`. For MozJPEG's `*-static` targets, also rewrite the `.wasm` name inside the glue.
  4. Tesseract's CMake checks `-mavx` and similar when `CMAKE_SYSTEM_PROCESSOR` looks like x86 (Emscripten says x86). Pre-set `-DHAVE_AVX=OFF -DHAVE_AVX2=OFF -DHAVE_AVX512F=OFF -DHAVE_FMA=OFF -DHAVE_SSE4_1=OFF` to skip the checks.
  5. A Leptonica build without image libraries prints `pixReadMemTiff: function not present` / `bmfCreate` errors when Tesseract starts. They're harmless: OCR still works (checked with tessdata_fast `eng`).
  6. With `-ffile-prefix-map=$WORK_DIR=/work`, a local-emsdk build and the Docker build gave byte-identical WASM (OpenJPEG), and two clean Docker builds of qpdf and OpenJPEG were identical.
  7. ESLint's project service uses the nearest `tsconfig.json`, so scripts outside a package (here `wasm/smoke/`) need their own tsconfig. It's added to `pnpm typecheck`.
- **Do / Don't:** Keep smoke tests outside the recipe folders, so changing a test doesn't change an engine's input hash. Pin new git sources by running the build once and reviewing the tree digest it prints.
- **Source:** Verified (P0-12 builds and logs, 2026-12-10)

### 2026-12-09 · CI pipeline gotchas · `ci` `testing` `licensing`
- **Context:** P0-06 GitHub Actions workflow.
- **Learning:**
  1. `pnpm licenses` is a **built-in pnpm command** (it fails with `ERR_PNPM_LICENCES_NO_SUBCOMMAND`), so it never runs a `licenses` script in `package.json`. Use `pnpm run licenses`; CI uses `pnpm run --if-present licenses` so the step passes until P0-02 adds the script.
  2. Playwright's `github` reporter writes no files, so there was nothing to upload on failure. In CI the config now also runs the `html` reporter (`open: 'never'`) into `playwright-report/`.
  3. WebKit needs system libraries (libgtk-4, gstreamer and others) that the cloud container lacks; `playwright install --with-deps webkit` installs them (as root). Firefox needs none.
  4. With corepack, `actions/setup-node` must not cache pnpm itself (`package-manager-cache: false`, no `cache: pnpm`): pnpm doesn't exist until `corepack enable` runs after it. The workflow caches the pnpm store with `actions/cache` instead.
  5. `gh api` can't read other repositories from a Claude session, but `git ls-remote https://github.com/<owner>/<action>.git` and a shallow `git fetch` of a SHA work, which is enough to pin actions to commit SHAs and read their `action.yml`.
- **Do / Don't:** Write `pnpm run licenses` in docs and scripts. Keep `.github/scripts/check-commit-identity.sh origin/main HEAD` as the pre-push check. Re-pin action SHAs with `git ls-remote` when upgrading.
- **Source:** Verified (local runs on 2026-12-09: pnpm 10.28.0, Playwright 1.63.0, all three browsers, actionlint 1.7.12 with shellcheck). No GitHub Actions run observed from the session

### 2026-12-09 · LibreOffice WASM is MPL + statically linked Qt, and a default build has GPL parts · `licensing` `office` `engine`
- **Context:** P0-02 licence register (F1).
- **Learning:** `distro-configs/LibreOfficeWASM32.conf` builds with `--enable-qt5`, so Qt 5.15 qtbase (LGPL-3.0) is linked into the Office WASM. LibreOffice's own licence list (`readlicense_oo/license/license.xml`) includes GPL-only parts that a default build pulls in: poppler (on unless `--disable-poppler`), many dictionaries, the Culmus and Linux Libertine G fonts, the Breeze and Elementary icon themes. The ZetaOffice CDN binary's configure options aren't public.
- **Do / Don't:** P0-12 builds the Office pack itself with `--disable-poppler`, no GPL dictionaries or fonts, Colibre (CC0) or Sukapura (MPL) icons, and publishes the full source plus build scripts (so users can relink Qt). Don't ship the ZetaOffice prebuilt.
- **Source:** Verified (LibreOffice core HEAD `dccc0787`, allotropia/qtbase `5.15.2+wasm` licence files, 2026-12-09). The LGPL reading is Inferred (ADR-0003 §9 q6)

### 2026-12-09 · Allowed npm packages can carry GPL or OFL files, and many omit their notices · `licensing` `fonts`
- **Context:** P0-02 (F2, F3, register §6).
- **Learning:** `pdfjs-dist` 6.5.438 ships `standard_fonts/LiberationSans-*` under GPL-2.0 with a font exception. `katex` says MIT but its fonts are OFL-1.1 with Reserved Font Names. `zxing-wasm`'s writer embeds Arimo and OCR-B fonts. `@embedpdf/engine-runtime-wasm32`, `@jsquash/avif`, `@jsquash/jxl`, `tesseract.js-core`, `onnxruntime-web` and `@browsermt/bergamot-translator` ship few or none of the third-party licences compiled into them.
- **Do / Don't:** Never trust a `license` field alone: unpack the tarball and read every LICENSE/NOTICE/COPYING file, and `strings` the WASM. Don't copy pdf.js's Liberation fonts into the build. Take missing notices from the register when writing pack manifests.
- **Source:** Verified (npm tarballs, 2026-12-09; [register](docs/licences/engine-licence-register.md))

### 2026-12-09 · Reserved Font Names: Playfair Display and "Source" on Noto Sans CJK · `fonts` `licensing`
- **Context:** P0-02 (F7), ahead of P1-27.
- **Learning:** All 16 font families are OFL-1.1. Playfair Display reserves "Playfair Display"; Noto Sans SC/JP/KR reserve "Source" (Adobe Source Han Sans). Instrument Sans, Noto Serif CJK and the other Noto families declare no RFN. Axes: Playfair Display wght 400–900 + italic file; Instrument Sans wdth 75–100, wght 400–700 + italic; Playfair has Cyrillic and Vietnamese but no Greek; Instrument Sans is Latin-only. Noto Sans Hebrew and Sans CJK default to wght 100, Serif CJK to 200.
- **Do / Don't:** Serve RFN fonts unmodified or rename subsets in their name tables. Always set `font-weight` explicitly. This replaces the Inferred coverage entry below ("Playfair Display and Instrument Sans don't cover all our scripts"), which is now Verified.
- **Source:** Verified (google/fonts `11798075` `OFL.txt`, `METADATA.pb`, fontTools on the TTFs, 2026-12-09)

### 2026-12-09 · DjVu has a permissive decoder (`djvu-rs`); XPS still doesn't · `licensing` `engine`
- **Context:** P0-02 (F4, F6), ADR-0003 §8.
- **Learning:** `djvu-rs` 0.46.0 is MIT, pure Rust, says it was written from the DjVu v3 spec, and links only permissive crates. DjVuLibre and DjVu.js are GPL. For XPS the only library found is libgxps (LGPL-2.1-or-later, GNOME stack). pdf2docx is now MIT (Artifex) but needs PyMuPDF (AGPL).
- **Do / Don't:** Keep CTP-13; spike `djvu-rs` and check it isn't derived from DjVuLibre before use. Don't add pdf2docx.
- **Source:** Verified (npm `djvu-rs` 0.46.0, DjVuLibre `COPYING`, libgxps `COPYING`, pdf2docx `LICENSE` and `requirements.txt`, 2026-12-09). The clean-room claim is Inferred

### 2026-12-09 · `pnpm licenses` is pnpm's built-in, our gate is `pnpm run licenses` · `ci` `licensing`
- **Context:** P0-02 gate for P0-06.
- **Learning:** `pnpm licenses` runs pnpm's own report and never reaches our script. Our gate (`tools-cli/src/licenses.mjs`, no dependencies) reads `pnpm licenses list --json --prod -r`, which prints plain text instead of JSON when there are no packages. With-care licences fail unless the package is in `approvedWithCare`.
- **Do / Don't:** Call it as `pnpm run licenses` (CI: `pnpm run --if-present licenses`). When a dependency fails, verify its licence files and add an SPDX ID, a `packages` override or an `approvedWithCare` entry with its ADR-0003 §4 condition, never a blanket allow.
- **Source:** Verified (pnpm 10.28.0 behaviour and unit tests in `tools-cli/src/licenses.test.ts`, 2026-12-09)

### 2026-12-09 · `style-src 'self'` probably also blocks Astro's island `<style>` and SSR `style=""` attributes · `browser` `pwa`
- **Context:** P0-10, writing ADR-0001.
- **Learning:** `build.inlineStylesheets: 'never'` only covers bundled CSS. Astro appears to add a small inline `<style>` for `astro-island` (`display: contents`), and React islands rendered to static HTML emit `style="…"` for any `style` prop. A header CSP with `style-src 'self'` blocks both. CSSOM changes made from JS after hydration are not affected.
- **Do / Don't:** In P1-01, grep `dist/**/*.html` for `<style` and ` style="`, and hash them (`'unsafe-hashes'` for attributes) or keep `style` props out of server-rendered islands. Never add `'unsafe-inline'`.
- **Source:** Inferred at the time; **Verified in P1-01** (2026-12-14): exactly one inline `<style>`, no `style=""`, see the 2026-12-14 entry

### 2026-12-09 · pdf.js must run with eval and scripting off under our CSP · `engine` `browser` `forms`
- **Context:** P0-10, writing ADR-0002 and ADR-0006.
- **Learning:** pdf.js can compile PostScript (Type 4) functions with `new Function` unless `isEvalSupported: false`, and has its own document-scripting sandbox unless `enableScripting: false`. Our CSP has no `unsafe-eval`, and ADR-0006 forbids running PDF JavaScript.
- **Do / Don't:** Always create pdf.js documents with `isEvalSupported: false` and `enableScripting: false`, and use a PDFium build without V8/XFA. P0-03(a) checks both (ADR-0002 §6 row 12); P1-10 and P1-17 assert them in tests.
- **Source:** Inferred (prior knowledge of the pdf.js API options). Verify in P0-03(a)

### 2026-12-09 · Scope rule for competitor tools · `decision` `process`
- **Context:** P0-04 follow-up; the product owner delegated the out-of-scope call to Claude.
- **Learning:** A competitor tool is in scope when its output is a PDF (or it reads a PDF), it can run fully on the device, and it fits a PDF toolkit. Invoice generators (ihatepdf.cv GST Invoice, PDF24 Create invoice) pass and became CTP-21 (P2). PDF24's photo collage became an ORG-17 preset. Out: non-PDF utilities (POS billing, whiteboard, password and QR generators), image-only conversions, niche templates (cards, job applications), desktop apps, and anything needing a server or collaboration (P2P share, shared signing).
- **Do / Don't:** Apply this rule in P15-99 when re-checking catalogues. Record every exclusion with its reason in PRD Appendix B.
- **Source:** Verified (decision made 2026-12-09 at the owner's request)

### 2026-12-09 · Competitor features worth beating · `decision` `redaction` `compression` `ux`
- **Context:** P0-04 competitor catalogue (PRD Appendix B).
- **Learning:**
  1. **ihatepdf.cv competes on our own ground.** It has comparison pages against iLovePDF, Smallpdf and Adobe, and privacy tools no other site lists: Redaction Checker, Privacy Scanner, Fingerprint PDF and a PDF Size Analyzer. These became SEC-13, SEC-14 and VIEW-07, and SEC-12 now has a verified source. Whether its processing really stays on the device was not checked (Inferred from its marketing only).
  2. **PDF24 has the broadest catalogue** (110 mapped tools), including ZUGFeRD/Factur-X e-invoicing (CTP-20), a PDF/A validator, cross-file search and print presets.
  3. **AI is now standard at the big sites:** iLovePDF and Smallpdf both offer summarize and translate, and Smallpdf a question generator. Ours run locally, which is the differentiator to put in SEO copy.
  4. Stirling-PDF has auto-rotate by orientation detection and RFC 3161 timestamps; auto-rotate became ORG-24 (P1, Phase 7).
  5. Several source codes in PRD §5 were wrong when inferred, for example Sejda has no separate PDF/A, Compare or PDF to HTML tool on its index. Don't trust a competitor claim without a fetched source.
- **Do / Don't:** The redaction checker (SEC-13) and size analyzer (VIEW-07) are cheap once P5-09 and P4-08 exist and support our privacy and compression story, so ship them in v1.0. Re-check the catalogues in P15-99.
- **Source:** Verified (public tool index pages fetched 2026-12-09; PRD §4.1 lists the URLs)

### 2026-12-09 · Fetching competitor sites from a cloud session · `process`
- **Context:** P0-04.
- **Learning:** An allowlist entry for `ilovepdf.com` does not cover `www.ilovepdf.com`, and all three apex domains (iLovePDF, Sejda, ihatepdf.cv) redirect to `www.`. PDF24's index is on `tools.pdf24.org`. Sejda's `/pdf-tools` returns 404; its full list is in the home page footer. The Stirling-PDF README has no tool list; the `home.*` titles in `frontend/public/locales/en-GB/translation.toml` are the usable source. docs.stirlingpdf.com was not on the allowlist.
- **Do / Don't:** Allow the exact `www.` hosts. Read only public index pages and never upload a file to a competitor.
- **Source:** Verified (proxy responses and fetches, 2026-12-09)
### 2026-12-09 · Licence decided: Apache-2.0, no AGPL/GPL engines (D-01) · `licensing` `decision`
- **Context:** P0-01, [ADR-0003](docs/adr/0003-licence-and-engine-policy.md). Drafted by Claude under the product owner's delegation; not advice from a qualified lawyer.
- **Learning:** A static PWA distributes every JS, WASM, font and model file it serves (lazy packs included), so every licence's distribution terms apply to us, and a GPL engine is as much of a problem as an AGPL one. AnyPDF's own code is Apache-2.0, which keeps AGPL or closed options open later without a CLA. We ship only permissive, MPL-2.0 (LibreOffice, with a source offer) and LGPL (libheif, as a separate replaceable WASM module) components. MuPDF, Ghostscript, cpdf and other AGPL/GPL engines are not shipped; GPL tools may run in CI only. CTP-13 (DjVu) and CTP-14 (XPS) have no known permissive engine yet.
- **Do / Don't:** Before adding any dependency, engine, font or model, check it against Development.md §6 and give its pack manifest the ADR-0003 §7 fields. Don't strip licence notices in bundling; generate the third-party licences page. Don't add a commercial or vendor-licensed component without a new ADR.
- **Source:** Inferred (licence-text reasoning in ADR-0003). Engine licences Verified in P0-02 (2026-12-09, [register](docs/licences/engine-licence-register.md)); none of the allowed engines is AGPL/GPL

### 2026-12-09 · Cloudflare `_headers`: matching rules merge, so use `!` to override · `pwa` `browser` `ci`
- **Context:** P0-08 headers template.
- **Learning:** Every `_headers` rule that matches a path applies. If two matching rules set the same header, Cloudflare joins the values with a comma (two CSPs, or `no-cache, max-age=…, immutable`). A more specific rule must detach the inherited header with `! Header-Name` before setting its own. Limits: 100 rules, 2,000 characters per line. The file is read only from the root of the build output.
- **Do / Don't:** Set security headers once, on `/*`. For per-path `Cache-Control`, detach first, then set. After every `_headers` change, run `curl -I` and check that each header appears exactly once (docs/deploy/cloudflare-pages.md §5).
- **Source:** Inferred (prior knowledge of the Cloudflare docs, which can't be fetched from the cloud session). Verify on the first preview deploy

### 2026-12-09 · Cloudflare Pages serves files of at most 25 MiB · `pwa` `engine` `perf`
- **Context:** P0-08, checking the hosting limits against the lazy packs.
- **Learning:** A single file in a Pages deployment can be at most 25 MiB. The deployment can hold about 20,000 files on the Free plan. The LibreOffice WASM (~75 MB) and other large packs can't be served as one file.
- **Do / Don't:** Split pack files into chunks under 25 MiB, with a sha256 per chunk and for the whole file in the pack manifest. The loader joins and checks them (architecture §7). Count the deployment's files before adding locales.
- **Source:** Inferred (prior knowledge of the Pages limits). Check against the current plan when P0-03(d) sizes the Office pack

### 2026-12-09 · The strict CSP clashes with Astro's inline scripts and styles · `browser` `pwa` `decision`
- **Context:** P0-08 CSP (`script-src 'self'`, `style-src 'self'`, Trusted Types).
- **Learning:** Astro inlines small scripts (the island hydration runtime, and our locale redirect on `/`) and can inline small stylesheets. With a header CSP that has no hashes, these are blocked. A `<meta>` CSP can't relax a header CSP, because the browser enforces both. `connect-src 'self'` also blocks `fetch(blobUrl)`.
- **Do / Don't:** P1-01 adds a post-build step that hashes the inline `<script>`s into `script-src`, and sets `build.inlineStylesheets: 'never'`. Never add `'unsafe-inline'`. Pass files to workers as `File`/`ArrayBuffer`, not as object URLs. Check pdf.js and the Astro island runtime for Trusted Types violations in P1-01 and P0-03(a).
- **Source:** Inferred at the time; **Verified in P1-01** (2026-12-14) for the scripts and style Astro emits and for Trusted Types in Chromium. The `<meta>` CSP and `fetch(blobUrl)` points remain Inferred

### 2026-12-09 · Cloudflare docs and dashboard not reachable from Claude cloud sessions · `process`
- **Context:** P0-08.
- **Learning:** `developers.cloudflare.com` is outside the session's network allow-list, and there is no Cloudflare account access. Headers can be written but not deployed or tested from a session.
- **Do / Don't:** Label Cloudflare behaviour as Inferred until a preview deploy confirms it. The product owner connects the repo to Pages, and the acceptance criteria that depend on a deploy stay open until then.
- **Source:** Verified (fetch failed with ENOTFOUND, 2026-12-09)

### 2026-12-09 · Repository, identity and hosting · `decision` `process`
- **Context:** Pushing the P0-05 scaffold.
- **Learning:** The repository is github.com/vikas-kumawatt/AnyPDF, a personal project. The owner asked that commits never use their work address, so every clone needs a repo-local `user.email`; Claude sessions use `Claude <noreply@anthropic.com>`. Hosting is Cloudflare Pages (D-02). The licence decision (D-01) is delegated to Claude to draft in P0-01.
- **Do / Don't:** Check `git config --local user.email` before the first commit in a new clone. A pre-commit hook to enforce this was proposed and declined, so this check is manual.
- **Source:** Verified (product owner instructions, 2026-12-09)

### 2026-12-09 · Toolchain version traps found while scaffolding · `ci` `testing` `process`
- **Context:** P0-05 monorepo scaffold.
- **Learning:**
  1. `typescript@latest` is 7.x, but typescript-eslint 8.75 supports TypeScript < 6.1 only.
  2. ESLint 10 needs Node ≥ 22.13 and deprecates `tseslint.config()` in favour of `defineConfig` from `eslint/config`.
  3. With typed linting, a file matched by both `allowDefaultProject` and a tsconfig is a parse error, and every package's config files must be in its tsconfig `include`.
  4. The cloud dev container ships Playwright browsers for 1.63.0 (Chromium only), so `@playwright/test` is pinned to 1.63.0. CI installs all three browsers.
- **Do / Don't:** Pin TypeScript 6.0.x until typescript-eslint supports 7. Pin exact versions (`.npmrc save-exact=true`). Add each new package's `*.config.ts` to its tsconfig. Run e2e locally with `PW_BROWSERS=chromium`.
- **Source:** Verified (npm peerDependencies and lint errors during P0-05, 2026-12-09)

### 2026-12-09 · Claude does all translations · `decision` `i18n` `process`
- **Context:** D-07 (translation vendor and budget).
- **Learning:** The product owner decided Claude translates every locale, both UI strings and SEO content. There is no agency and no translation budget.
- **Do / Don't:** Follow the PRD §6.5 workflow every time: write SEO copy for local search terms instead of translating word for word, use the per-locale glossary and style guide, run a separate review pass, back-translate titles, descriptions and legal or privacy strings, then run `i18n:check` and `seo:check`. When EN changes, re-translate only the changed strings. Flag uncertain terms in the PR instead of guessing. A native spot-check is optional, so record in the PR whether one happened.
- **Source:** Verified (product owner decision, 2026-12-09)

### 2026-12-09 · v1.0 launch languages decided · `decision` `i18n`
- **Context:** D-05.
- **Learning:** v1.0 ships 9 locales: EN, ES, FR, DE, PT-BR, AR (RTL), HI, ZH-Hans, JA. The second wave (v1.1) adds IT, NL, PL, RU, TR, HE (RTL), ID, ZH-Hant, KO. Each locale needs native-quality SEO copy, which is the main cost driver.
- **Do / Don't:** The build blocks on missing translations for the 9 v1.0 locales only. Test RTL with AR at v1.0 and HE in v1.1. Claude writes all translations (D-07).
- **Source:** Verified (product owner decision, 2026-12-09)

### 2026-12-09 · Monochrome UI, two typefaces, token-only styling · `decision` `ux` `fonts`
- **Context:** Product owner direction on the design system (design.md v0.2, PRD §6.8, PLAT-12).
- **Learning:** The UI is monochrome only. Headings use **Playfair Display** and body text uses **Instrument Sans** (the request said "instruments sans", read as Instrument Sans). No font, colour or size may be hard-coded; everything comes from tokens so one change updates the whole app.
- **Do / Don't:** Use semantic or component tokens only. If a token is missing, add it in `packages/tokens` and never write a literal. Never convey state by colour alone. User content (PDF pages, annotation colours) is the only exception to the monochrome rule.
- **Source:** Verified (product owner instruction, 2026-12-09)

### 2026-12-09 · Playfair Display and Instrument Sans don't cover all our scripts · `fonts` `i18n`
- **Context:** Planning font tokens for multi-language support.
- **Learning:** Instrument Sans likely covers Latin only, and Playfair Display Latin and Cyrillic, with no Arabic, Hebrew, Devanagari or CJK in either. Per-script fallbacks (Noto families) are needed as locale token overrides.
- **Do / Don't:** Define fallbacks in `tokens/src/locales/*.json` and never in component CSS. Check the actual subsets and axes of the bundled files in P1-27.
- **Source:** Verified in P0-02 (2026-12-09, google/fonts `11798075` cmap tables): Instrument Sans is Latin/Latin-ext only; Playfair Display covers Latin, Cyrillic and Vietnamese, not Greek

### 2026-12-09 · SEO at P0 moved the build from a Vite SPA to Astro static + React islands · `decision` `perf`
- **Context:** "SEO heavy" requirement. PLAT-07 and PLAT-08 raised to P0.
- **Learning:** With about 130 tools across many locales (thousands of pages), the public pages must be static HTML with zero required JS to hit the Core Web Vitals and crawlability targets. Astro does this by default, and still deploys as plain static files, so there is still no server.
- **Do / Don't:** Keep heavy interactivity in islands. Don't make public content depend on client JS. ADR-0001 revised.
- **Source:** Inferred (architecture reasoning). Confirm with the Lighthouse CI numbers in P1-32

### 2026-12-07 · Competitor sites not reachable from the research environment · `process`
- **Context:** Writing the PRD.
- **Learning:** The iLovePDF, Sejda and ihatepdf.cv sites couldn't be fetched from the cloud research session (network allow-list). Their tool lists in the PRD come from prior knowledge, and ihatepdf.cv was not reviewed at all.
- **Do / Don't:** Don't treat PRD §5 as complete for those competitors until P0-04 re-verifies them on the live sites.
- **Source:** Verified (fetch failed, 2026-12-07)

### 2026-12-07 · PDFCraft is licensed AGPL-3.0 · `licensing` `decision`
- **Context:** Reviewing the reference repository (github.com/PDFCraftTool/pdfcraft).
- **Learning:** The repository's LICENSE is GNU AGPL v3. Copying or adapting its code would force AnyPDF to be AGPL as well (including the obligation to offer source to network users).
- **Do / Don't:** Study features and behaviour only. Write all code from scratch. Note in PR descriptions when a feature was inspired by PDFCraft behaviour.
- **Source:** Verified (`LICENSE` file in the repo, 2026-12-07)

### 2026-12-07 · PDFCraft's engine mix includes AGPL engines and large Python-in-WASM · `engine` `licensing` `perf`
- **Context:** Repo review.
- **Learning:** PDFCraft uses pdf-lib, pdf.js, qpdf WASM, coherentpdf (`coherentpdf.browser.min.js`), PyMuPDF through Pyodide (with pdf2docx, python-docx, python-pptx, openpyxl, pandas, OpenCV wheels; about 62 MB in `public/pymupdf-wasm`), a LibreOffice WASM build (about 75 MB in `public/libreoffice-wasm`), and tesseract.js. PyMuPDF/MuPDF and coherentpdf are AGPL or commercial.
- **Do / Don't:** Prefer the permissive stack (PDFium, pdf.js, pdf-lib, qpdf, HarfBuzz, tesseract, LibreOffice under MPL) unless D-01 allows AGPL. Our own TS layout engine replaces pdf2docx (now MIT, but it depends on PyMuPDF, which is AGPL: Verified in P0-02).
- **Source:** Verified (repo `package.json`, `public/` listing). The licence details of coherentpdf and pdf2docx are Inferred.

### 2026-12-07 · PDFCraft's compression offers three algorithms · `compression`
- **Context:** Repo review (`src/lib/pdf/processors/compress.ts`).
- **Learning:** Its compressor has "standard" (coherentpdf), "condense" (PyMuPDF clean/garbage collection, the default, which keeps interactivity) and "photon" (rasterises pages, losing interactivity). There is no SSIM-guided per-image search, no JBIG2 and no target-size mode in that file.
- **Do / Don't:** Our quality advantage: analyse each image, re-encode guided by SSIM, use JBIG2 for bitonal images, offer a target size, and never return a larger file. Never rasterise by default.
- **Source:** Verified (file header and options interface). "No JBIG2 or target size" is Inferred from that file only.

### 2026-12-07 · Multithreaded WASM needs COOP/COEP; PDFCraft also ships a coi-serviceworker shim · `pwa` `browser`
- **Context:** Repo review (`next.config.js`, `public/coi-serviceworker.js`).
- **Learning:** PDFCraft sets `Cross-Origin-Embedder-Policy: require-corp` and `Cross-Origin-Opener-Policy: same-origin`, and includes a coi-serviceworker fallback for hosts that can't set headers.
- **Do / Don't:** Pick a host that sets the headers properly (D-02). Keep single-threaded fallbacks for when `crossOriginIsolated` is false. Don't depend on the service-worker shim as the main mechanism.
- **Source:** Verified (repo files)

### 2026-12-07 · RTL and CJK text showed as boxes in PDFCraft until fonts were bundled · `fonts` `i18n`
- **Context:** Repo review (`ARABIC_FIX.md`, `HEBREW_FIX.md`).
- **Learning:** Editing Arabic or Hebrew text produced missing-glyph boxes on devices without system fonts for those scripts, and on browsers without the Local Font Access API (Firefox, Safari). The fix was bundling Noto fonts and registering them at startup. Chinese had already been fixed the same way.
- **Do / Don't:** Bundle Noto packs per script from day one (P3-01), shape text with HarfBuzz, and test AR, HE, Devanagari and CJK in visual tests.
- **Source:** Verified (repo docs)

### 2026-12-07 · Preservation rules PDFCraft had to fix · `pdf-spec` `forms`
- **Context:** Repo README sections "Rotating PDFs", "Editing bookmark destinations", "Editing metadata", "PDF ZIP archives".
- **Learning:** (1) Rotating by embedding pages loses form fields, links, labels and attachments. Right-angle rotation must change only `/Rotate`. (2) Editing bookmarks must keep each destination's zoom and fit mode, including named destinations. (3) Metadata edits must keep fields that weren't selected for editing. (4) ZIP export must rename duplicates (`report (2).pdf`) without clashing with existing names.
- **Do / Don't:** Each of these becomes a `preserves` assertion in tests (P2-10, P3-09, P3-10, P1-22).
- **Source:** Verified (repo README)

### 2026-12-07 · PDFCraft tool sprawl: 132 tool IDs, many niche variants · `ux` `process`
- **Context:** Counting `src/config/tools.ts`.
- **Learning:** Many entries are presets of a core tool (e.g. `pdf-deskew-aligner` vs `deskew-pdf`, `pdf-page-resizer-uniform` vs `fix-page-size`). This bloats navigation and maintenance.
- **Do / Don't:** One tool with presets, plus separate SEO landing pages per variant where useful. The mapping is in PRD Appendix A.
- **Source:** Verified (repo config)

### 2026-12-07 · URL → PDF can't be done fully locally · `browser` `decision`
- **Context:** Scoping HTML to PDF (CTP-06).
- **Learning:** Fetching arbitrary web pages from the browser is blocked by CORS, and a proxy would break the no-server rule.
- **Do / Don't:** Offer HTML file, ZIP or pasted HTML → PDF, and a "Print → Save as PDF" helper for live pages. Don't add a proxy.
- **Source:** Inferred (standard browser security model)
