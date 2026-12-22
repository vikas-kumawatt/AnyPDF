# AnyPDF: Architecture

as_of: 2026-12-09 · Status: draft v0.3 (v0.2: Astro static generation for SEO, token pipeline, i18n routing. v0.3: Cloudflare Pages headers, caching and the 25 MiB file limit, P0-08) · Related: [PRD.md](PRD.md), [Development.md](Development.md)

## 1. Principles
1. **Zero server processing.** The deployable is a folder of static files. All work on files happens in the browser.
2. **Engines behind adapters.** No tool calls a WASM library directly. Tools call capability interfaces (`Renderer`, `Writer`, `Optimizer`, and so on), so we can swap engines when we pick a better one or when licensing (D-01) requires it.
3. **Off the main thread.** All parsing, rendering and processing runs in Workers. The UI thread only coordinates.
4. **Lazy loading.** The app shell is small. Each engine loads when a tool first needs it, and is then cached for offline use.
5. **Tools are data plus one function.** A tool is a manifest (ID, inputs, options schema, outputs) plus a `run()` function. The UI, batch mode, workflows, SEO pages and tests are all generated from the manifest.
6. **Lossless by default.** Change only the objects that must change, and keep everything else (incremental or object-level edits rather than rebuilding the document).
7. **Untrusted input.** Every file may be hostile. Parsing happens only in Workers, PDF JavaScript is never run, and hard limits apply.

## 2. High-level diagram

```
┌──────────────────────────── Browser (single origin, strict CSP, COOP/COEP) ────────────────────────────┐
│                                                                                                         │
│  UI thread (React)                                                                                      │
│  ┌──────────────┐  ┌──────────────┐  ┌───────────────┐  ┌──────────────┐  ┌─────────────────────────┐   │
│  │ Router/Shell │  │ Tool UI (gen │  │ Viewer/Editor │  │ Workflow UI  │  │ Settings / Offline packs│   │
│  │ cmd palette  │  │ from manifest│  │ canvas layers │  │              │  │ storage mgmt            │   │
│  └──────┬───────┘  └──────┬───────┘  └──────┬────────┘  └──────┬───────┘  └───────────┬─────────────┘   │
│         └─────────────────┴────────┬────────┴──────────────────┴──────────────────────┘                 │
│                           ┌────────▼─────────┐     ┌──────────────────┐                                 │
│                           │  Job Scheduler   │◄───►│  Workspace Store │ (Zustand + OPFS/IndexedDB)      │
│                           │ queue, priority, │     │  files, versions │                                 │
│                           │ cancel, progress │     └──────────────────┘                                 │
│                           └────────┬─────────┘                                                          │
│                     Comlink RPC + Transferables / SharedArrayBuffer                                     │
│   ┌──────────────────┬─────────────┼──────────────┬───────────────────┬──────────────────┐              │
│   ▼                  ▼             ▼              ▼                   ▼                  ▼              │
│ ┌──────────┐  ┌────────────┐ ┌───────────┐ ┌─────────────┐  ┌────────────────┐ ┌──────────────┐        │
│ │Core PDF  │  │Render pool │ │Image codec│ │ OCR worker  │  │ Office worker  │ │  AI worker   │        │
│ │worker(s) │  │(N workers) │ │ worker    │ │ (tesseract  │  │ (LibreOffice   │ │ (ONNX/WebGPU │        │
│ │PDFium,   │  │PDFium      │ │ mozjpeg,  │ │  + OpenCV)  │  │  WASM)         │ │  WebLLM)     │        │
│ │qpdf,     │  │render      │ │ jbig2,jpx │ │             │  │  lazy pack     │ │  lazy pack   │        │
│ │pdf-lib   │  │            │ │ heif ...  │ │  lazy pack  │  │                │ │              │        │
│ └──────────┘  └────────────┘ └───────────┘ └─────────────┘  └────────────────┘ └──────────────┘        │
│                                                                                                         │
│  Service Worker (Workbox): precache shell · runtime-cache engine packs · offline · share-target handler │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────┘
                    ▲ static files only (HTML/JS/WASM/fonts/models), served from our own origin
              ┌─────┴──────┐
              │ Static host│  (no backend, no API)
              └────────────┘
```

## 3. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript (strict) | |
| UI | React 19 | Ecosystem, concurrent rendering |
| Site and build | **Astro** (static output, `output: 'static'`) with **React islands**. Vite underneath. PWA through `@vite-pwa/astro` (Workbox) | SEO is a P0 requirement. Astro pre-renders every public page (tool × locale, format pages, guides) to plain HTML and ships **no JavaScript by default**, hydrating only the interactive tool area. That beats a pre-rendered SPA on Core Web Vitals. There is still no server: the output is a folder of static files (ADR-0001, revised) |
| Public routing | Astro file-based routes with `getStaticPaths()` over (locale × tool/format/guide) | Generates ~2,000–3,500 static pages (≈ 130 tools + format and guide pages, × locales) |
| App routing | Inside app-only pages (`/{locale}/workspace`, `/viewer`, `/workflows`, `/settings`), a client-side React app with TanStack Router | These pages are `noindex` and need SPA behaviour |
| Content | Astro Content Collections (Markdown/MDX + typed frontmatter) per locale for tool copy, FAQs, guides and format pages | Writers edit content without touching code |
| Design tokens | **Style Dictionary** building W3C DTCG JSON in `packages/tokens` → CSS variables, Tailwind v4 `@theme`, TS constants | Single source for colour, fonts, sizes and everything else (design.md §2) |
| Styling | Tailwind CSS v4 with its **default theme disabled**, so only utilities generated from tokens exist. No arbitrary values. Stylelint and ESLint enforce token-only styling | |
| UI primitives | Radix UI (accessible), with our own components on top | WCAG |
| State | Zustand for UI and workspace state | There is no server, so no server-state or data-fetching library is needed |
| Worker RPC | Comlink | |
| Storage | OPFS for file blobs and versions, IndexedDB (Dexie) for metadata, presets, workflows and saved signatures (encrypted) | |
| i18n | `i18next` + ICU messages (shared by Astro pages and React islands), Astro i18n routing with a locale prefix, logical CSS properties for RTL | |
| Tests | Vitest (unit), Playwright (e2e and visual), a custom benchmark harness | |
| Monorepo | pnpm workspaces + Turborepo | Engines and the tool framework as packages |

## 4. Engine layer

### 4.1 Candidate engines and licences
> Licence entries were **verified in P0-02 (2026-12-09)** at the version we'd pin, from the npm tarball and the upstream repository. Evidence, versions, copyright holders and the libraries inside each WASM binary are in the [engine licence register](docs/licences/engine-licence-register.md); `pnpm run licenses` enforces [`tools-cli/licence-policy.json`](tools-cli/licence-policy.json) in CI.

| Capability | Primary engine | Licence | Fallback / notes |
|---|---|---|---|
| Parse, render, text extraction with positions, annotations, forms, page objects, editing, flattening | **PDFium compiled to WASM** (e.g. `@embedpdf/engine-runtime-wasm32` or the older `@embedpdf/pdfium`, or our own Emscripten build) | BSD-3-Clause (PDFium) + FreeType FTL, libjpeg-turbo, libpng, zlib, OpenJPEG, lcms2 and others compiled in; wrapper Apache-2.0 (`@embedpdf/engine-runtime-wasm32` 3.6.0) or MIT (`@embedpdf/pdfium` 2.15.1). We must ship the notices the packages omit | pdf.js as a second renderer for cross-checks in tests only (ADR-0002) |
| Viewer text layer, find, selection and copy | **PDFium** text and character boxes, laid out by our viewer (ADR-0002, decided by the P0-03 spikes) | as above | pdf.js (`pdfjs-dist` 6.5.438, Apache-2.0) is not shipped: dev/CI cross-check renderer only, and a fallback candidate. Don't serve its `standard_fonts/LiberationSans-*` (GPL-2.0) |
| Document assembly (merge, copy pages, add content streams, forms, outlines) in JS | **pdf-lib** (maintained fork, e.g. `@cantoo/pdf-lib`) + `@pdf-lib/fontkit` | MIT | |
| Structure: linearise, AES-256 encryption and decryption, repair, object streams, `--check` | **qpdf compiled to WASM** | Apache-2.0, with a `NOTICE.md` to reproduce (qpdf v12.4.3) | |
| Text shaping in generated PDFs (Arabic, Indic, CJK) | **HarfBuzz WASM** (`harfbuzzjs`) + font subsetting (`hb-subset`) | MIT (harfbuzzjs 1.6.4) + MIT-Modern-Variant (HarfBuzz) | |
| Image codecs | **jSquash** (MozJPEG, OxiPNG, WebP, AVIF, JXL), **OpenJPEG** (JPX), **jbig2enc** (JBIG2 generic region), **libheif** (HEIC decode), **UTIF** (TIFF) | Apache-2.0 wrappers + IJG/BSD-3/Zlib, BSD-2 (+ AOM patent licence), BSD-3 (jSquash codecs) / BSD-2 / Apache-2.0 + Leptonica BSD-2 / LGPL-3.0 (libheif, libde265) / MIT | libheif is LGPL: ship it as a separately loaded, replaceable module |
| Image processing (deskew, binarise, denoise, edge detection, perspective) | **OpenCV.js** (custom minimal build) | Apache-2.0 (OpenCV 5.x; the prebuilt adds protobuf BSD-3 and zlib) | |
| OCR | **tesseract.js** (v7) with `tessdata_fast` and `tessdata_best` per language, self-hosted | Apache-2.0 (tesseract.js 7.0.0, core 6.1.2, both tessdata repos) + Leptonica, libpng, zlib, libjpeg, libtiff, libwebp, giflib compiled into the core | AI-06: ONNX detection and recognition models (licence checked per model) |
| Office ↔ PDF, HTML/EPUB → PDF | **LibreOffice compiled to WASM** (our own build; the prebuilt ZetaOffice binary is unverified and not shipped) | MPL-2.0 + Qt 5.15 (LGPL-3.0) statically linked + third-party. GPL parts (poppler, dictionaries, some fonts and icon themes) must be configured out (ADR-0003 §4) | |
| Barcodes and QR (split by QR, add barcode) | **zxing-cpp WASM** (`zxing-wasm`) | MIT wrapper + Apache-2.0 (zxing-cpp) + BSD-3 (zint backend; the writer embeds Arimo and OCR-B fonts) | |
| ZIP | **fflate** (streaming) | MIT | |
| DOCX / PPTX / XLSX writers | `docx`, `pptxgenjs`, `exceljs` | MIT | |
| Digital signatures (CMS/PAdES) | **PKI.js** + asn1js, with our own PDF signature placeholder and ByteRange writer | BSD-3 | |
| Markdown, math, code | `marked`/`markdown-it`, KaTeX, highlight.js | MIT (+ BSD-3 Markdown notice) / MIT / MIT + OFL-1.1 fonts (KaTeX) / BSD-3 | Rendered to HTML, then converted through the HTML→PDF path |
| PSD | `ag-psd` | MIT | |
| Local AI | **ONNX Runtime Web** (WASM/WebGPU), **Transformers.js**, **WebLLM** (chat and summary), **Bergamot** translation models | MIT (notices file from upstream; not in the npm tarball) / Apache-2.0 / Apache-2.0 / MPL-2.0 | Models are opt-in downloads. Each model's licence is recorded in its pack manifest |
| PDF/A validation | **veraPDF** (CI only, never shipped to users) | GPL-3 / MPL-2 dual (not checked in P0-02: CI only, never shipped) | Our own in-app pre-flight checks |

**Engines that depend on D-01** (only if the licence decision allows them): **MuPDF WASM** (AGPL or commercial), which is strong at XPS/EPUB/CBZ, redaction (`apply_redactions`), content-stream rewriting and compression, and **Ghostscript WASM** (AGPL or commercial), which is strong for PDF/A and colour conversion. **D-01 decided (2026-12-09, [ADR-0003](docs/adr/0003-licence-and-engine-policy.md)): they are not shipped.** AnyPDF is Apache-2.0 with permissive, MPL and LGPL engines only. A commercially licensed pack could be added later through a new ADR, and would plug into the same capability interfaces.

**Rule:** do not copy code from PDFCraft (AGPL-3.0). We may study its feature behaviour, the way anyone studies a product, but every line of our code is written fresh.

### 4.2 Capability interfaces (sketch)

```ts
// packages/engine-api/src/index.ts
export interface PdfHandle { id: string; pageCount: number; encrypted: boolean }

export interface Loader   { open(src: FileRef, opts?: { password?: string }): Promise<PdfHandle>; close(h: PdfHandle): void }
export interface Renderer { renderPage(h, page, opts: { scale: number; dpi?: number; region?: Rect; annotations?: boolean; background?: string }): Promise<ImageBitmap | RawImage> }
export interface TextExtractor { pageText(h, page): Promise<TextRun[]> /* glyph boxes, font, size, colour, direction */ }
export interface Assembler { createFrom(parts: PageRef[]): Promise<Uint8Array>; insert(...); remove(...); rotate(...); }
export interface ContentEditor { addText(...); addImage(...); addPath(...); replaceText(...); removeRegion(region, kinds): RedactionReport }
export interface FormEngine { listFields(h): Promise<Field[]>; fill(h, values): Promise<void>; create(h, defs): Promise<void>; flatten(h, which): Promise<void> }
export interface Optimizer { analyze(h): Promise<SizeReport>; optimize(h, plan: OptimizePlan): Promise<Uint8Array> }
export interface StructureOps { linearize(b): Promise<Uint8Array>; encrypt(b, o): Promise<Uint8Array>; decrypt(b, pw): Promise<Uint8Array>; repair(b): Promise<RepairResult>; check(b): Promise<CheckResult> }
export interface Converter { from: MimeType[]; to: MimeType[]; convert(input: FileRef, opts): Promise<FileRef[]> }
export interface OcrEngine { recognize(img: RawImage, langs: string[], opts): Promise<OcrPage /* words with bbox + confidence */> }
```

An `EngineRegistry` maps each capability to the engine that implements it, and loads the engine pack on demand. Tests run the same contract suite against every engine that implements a capability.

The sketch above is superseded by the typed interfaces in [`packages/engine-api`](packages/engine-api/README.md) (P1-09): 0-based page indexes, view-space boxes, capability flags per role, `EngineError` codes, an `AbortSignal` on every operation, and the contract suite in `@anypdf/engine-api/contract`.

### 4.3 Memory model
- Files live in **OPFS**. Workers read them through `FileSystemSyncAccessHandle` (in a worker) or `Blob.slice`, so large files are never copied into the JS heap more than once.
- The PDFium WASM heap loads the file once. Pages are rendered one at a time and the bitmaps are freed right away (`ImageBitmap.close()`).
- Page-wise streaming processors (compress, OCR, rasterise, convert-to-images) process page `i`, write the result, and release memory before page `i+1`.
- Big outputs are written straight to OPFS, then delivered with `showSaveFilePicker` (Chromium) or a blob download as the fallback.
- Use multithreaded WASM (pthreads via SharedArrayBuffer) where the engine supports it, which requires COOP/COEP. If those headers are missing, fall back to single-threaded builds. PDFium is the exception: a pool of single-threaded workers in both cases (ADR-0002; P0-03 measured the same throughput with and without COOP/COEP).

## 5. Application modules (monorepo layout)

```
anypdf/
├─ apps/
│  └─ web/                      # Astro site + React islands + PWA
│     ├─ src/pages/[locale]/    # static routes: index, [tool], convert/[pair], guides/[slug], workspace, viewer, …
│     ├─ src/layouts/           # BaseLayout (head/SEO/hreflang/JSON-LD), ToolLayout, GuideLayout
│     ├─ src/content/           # content collections per locale: tools/, formats/, guides/, faq/
│     ├─ src/islands/           # React islands: ToolApp, Workspace, Viewer, WorkflowBuilder, CommandPalette
│     ├─ src/seo/               # meta builder, JSON-LD builders, OG image generator, sitemap config
│     ├─ src/app/               # client app shell for noindex app pages (TanStack Router)
│     ├─ src/features/          # viewer, editor, organize-grid, workflow, settings
│     ├─ src/tools/             # one folder per tool: manifest.ts, Options.tsx (optional custom UI), run.ts; tools.worker.ts
│     ├─ src/sw/                # service worker (Workbox modules, bundled by scripts/postbuild.ts, ADR-0009)
│     ├─ src/pwa/               # PWA settings, update notice logic (ADR-0009)
│     └─ public/                # icons, manifest, _headers
├─ packages/
│  ├─ engine-api/               # capability interfaces + shared types
│  ├─ engine-pdfium/            # PDFium wasm adapter (+ build scripts)
│  ├─ engine-pdflib/            # pdf-lib assembler adapter
│  ├─ engine-qpdf/              # qpdf wasm adapter
│  ├─ engine-codecs/            # jsquash, jbig2, openjpeg, heif, tiff
│  ├─ engine-cv/                # OpenCV.js minimal build + scan pipeline
│  ├─ engine-ocr/               # tesseract adapter + hOCR → text layer writer
│  ├─ engine-office/            # LibreOffice wasm adapter (lazy pack)
│  ├─ engine-sign/              # PAdES signing/validation
│  ├─ engine-ai/                # onnx/transformers/webllm adapters (lazy packs)
│  ├─ layout/                   # PDF → document model (paragraphs, tables, reading order)
│  ├─ writers/                  # docx/pptx/xlsx/html/md/epub writers from document model
│  ├─ tool-kit/                 # ToolManifest types, runner, batch, option schemas (zod)
│  ├─ workflow/                 # pipeline graph, type checking, executor
│  ├─ jobs/                     # scheduler, worker pool, progress, cancellation
│  ├─ storage/                  # OPFS + IndexedDB abstraction, quota mgmt
│  ├─ tokens/                   # design tokens (DTCG JSON) + fonts + Style Dictionary build → css/tailwind/ts
│  ├─ ui/                       # design-system components (token-only styling)
│  ├─ i18n/                     # ICU message catalogs per locale, slug maps, pseudo-locales
│  └─ lint-rules/               # custom ESLint/Stylelint rules: no-raw-design-values, no-physical-css, etc.
├─ bench/                       # benchmark corpus manifest, harness, results
├─ e2e/                         # Playwright
└─ tools-cli/                   # node scripts: build wasm, prerender, license scan, pack manifests
```

## 6. Key subsystems

### 6.1 Tool framework
Built in P1-13 as [`packages/tool-kit`](packages/tool-kit/README.md). A tool is a manifest (main-thread safe) and a run module (worker only):
```ts
export interface ToolManifest<S extends ZodMiniObject> {
  id: string;                       // 'ORG-01'; the slug per locale is in packages/i18n/slugs/
  category: ToolCategory; priority: 'P0'|'P1'|'P2';
  inputs: { accept: MimeType[]; extensions: string[]; min: number; max?: number };
  outputs: { types: MimeType[]; suffix: string; cardinality: 'one'|'per-input'|'many' };  // naming (R-C10)
  options: S;                       // zod/mini: drives the generated options form + validation
  capabilities: RoleKey[];          // engine roles to preload
  batchable: boolean; workflowable: boolean;
  preserves: PreserveFlag[];        // e.g. ['outline','forms','links'] (shown in UI, asserted in tests)
  drops: PreserveFlag[];            // what the output loses (R-C6), shown as a warning
}
// run.ts, executed in the tools worker:
defineToolRun(manifest, async (ctx: ToolContext, inputs: ToolInput[], options) => ToolOutputData[]);
```
- The UI is generated from `options` (zod → form). A tool can supply a custom `Options.tsx` (for example the crop box or the signature placer).
- `run()` executes in the tools worker pool (`apps/web/src/tools/tools.worker.ts`). `ToolContext` provides engine roles from an `EngineRegistry`, the cancellation signal, progress and `warn()`. It has **no network access**. It is a plain async function rather than the async generator first sketched here: progress already goes through the job system, and a separate module keeps engines out of page bundles.
- Batch mode and workflows call the same `run()`. Batch mode (P1-22, `Batch` in `packages/tool-kit`) runs one-file tools (`batchable`, `inputs.min <= 1`; not many-to-one tools like Merge) once per file through the `batch` priority, at most two at a time, with a per-file status report and retries. The tools worker writes each output, and the batch ZIP as a stream, to the OPFS working folder `tmp/`, so the page holds disk-backed files instead of N outputs in memory.

### 6.2 Job system
- A priority queue, with interactive jobs (previews, renders) ahead of batch jobs.
- A worker pool sized to `navigator.hardwareConcurrency - 1`, with separate pools per engine type.
- Cancellation through `AbortSignal`. Workers check it between pages, and a hard cancel terminates the worker.
- Progress events: `{ stage, page, total, bytesOut, message }`.
- Failure handling: classify the error (wrong password, damaged file, out of memory, unsupported feature) and map it to a user message and fix (PRD R-C11).
- Built in P1-08 as [`packages/jobs`](packages/jobs/README.md): Comlink RPC with results in an envelope so `EngineError` codes survive; `interactive`/`batch` priority classes; a cancelled job rejects at once, and its worker is terminated and replaced if it hasn't stopped within the pool's grace period (0 for qpdf); workers are created through one Trusted Types policy (`anypdf-worker`, same-origin URLs only). Progress carries a machine `stage` instead of `message`, so no untranslated text reaches the UI. The app's pools are wired in `apps/web/src/jobs/scheduler.ts`.

### 6.3 Viewer and editor
- A virtualised page list. Each page is a stack of layers: **raster** (PDFium tiles at the current zoom, with a cache), **text layer** (built from PDFium text and character boxes, for selection, search and copy; ADR-0002), **annotation layer** (SVG, interactive), and **editor overlay** (the object model for added content).
- The edit model is a document object model plus an operation log, so undo/redo is the list of operations. On save, operations are applied through `ContentEditor` and `FormEngine`, and saved as an incremental update where possible.
- Text editing (EDT-02): hit-test text objects with PDFium page objects, edit in an overlay, then on commit remove the original text object and write a new one with the same font (the embedded subset if it has the glyphs, otherwise a matched substitute embedded and subset through HarfBuzz).

### 6.4 OCR pipeline (OPT-09)
1. Detect pages without a usable text layer (count text characters and check whether they're invisible).
2. Render at 300 DPI (configurable). Pre-process with OpenCV: deskew (Hough or projection profile), denoise, adaptive binarisation (Sauvola), border removal, and an optional orientation and script detection pass (tesseract OSD).
3. Run tesseract LSTM recognition per language set, producing words with bounding boxes and confidence.
4. **Write the text layer**: one invisible text object (render mode 3) per word, horizontally scaled so it fits the word's bounding box exactly. Use a glyphless font that covers all Unicode code points, and record the correct ToUnicode mapping.
5. Optionally replace the page image with the cleaned, compressed version (JBIG2 for bitonal pages, MozJPEG for colour) to produce a "searchable and smaller" result.

### 6.5 Compression engine (OPT-01)
1. **Analyse** every object: images (dimensions, effective DPI on the page, colour space, filter, bits per component, whether bitonal or photo), fonts (embedded, subset, duplicates), content streams, metadata and thumbnails.
2. **Plan** per object, according to the preset:
   - Photo images: downsample to the target DPI (Lanczos), then re-encode with MozJPEG at a quality picked by a **binary search on SSIM** to stay at or above the preset's threshold. Keep the original if the result isn't smaller.
   - Bitonal or scanned text: JBIG2 generic (lossless) or Group 4.
   - Screenshots and line art: PNG predictor and Flate (OxiPNG settings).
   - Images with alpha (SMask): process separately.
   - Fonts: subset unsubsetted embedded fonts and merge duplicate font programs.
   - Structure: deduplicate identical streams by hash, remove unused objects, drop page thumbnails and private application data (optional), compress into object streams (qpdf).
3. **Target size mode**: iterate over the presets and quality levels (binary search) until the output is at or below the target, or report the best size reached.
4. **Verify**: render sample pages before and after and compute SSIM. Show the visual diff. If the output is larger than the input, return the original.

### 6.6 PDF → Office (layout engine, `packages/layout`)
- Input: glyph runs (PDFium: Unicode text, bounding box, font name and flags, size, colour), vector paths (lines and rectangles), and images.
- Steps: build words and lines (baseline clustering), detect columns (XY-cut plus whitespace analysis), assemble paragraphs (alignment, indentation, line spacing), classify headings (size and weight relative to body text), detect lists (bullets and numbering patterns), **detect tables** (ruling lines as a lattice, plus a "stream" mode that infers columns from text alignment, plus merged cells), find headers and footers (repeated across pages), and keep hyperlinks from annotations.
- Output is a neutral **DocModel** (JSON), which the writers turn into DOCX, PPTX, XLSX, HTML, Markdown or EPUB. "Exact layout" mode places absolutely positioned frames to get visual fidelity.
- Scanned pages run through the OCR pipeline first, and the OCR words feed the same engine.

### 6.7 Redaction (SEC-05/06)
- Given redaction rectangles for each page:
  1. **Text**: remove glyphs whose bounding boxes intersect the area by rewriting the content stream at the text-object or glyph level, splitting `TJ` arrays where needed.
  2. **Images**: decode, paint over the pixels in the region, re-encode, and replace the image.
  3. **Vector paths**: clip or remove paths inside the region.
  4. **Annotations and form fields** that intersect: remove them.
  5. Optionally remove hidden text, metadata, attachments and JavaScript (runs the sanitize step).
  6. Draw the visible redaction box and its label.
- **Verification (always on)**: re-extract the text and check that none of the redacted strings or glyph positions remain, and render to confirm the pixels are painted over. Any failure blocks the output.

### 6.8 Digital signatures (SEC-09/10)
- Prepare the document: an incremental update with a signature field, a `/Contents` placeholder and a `/ByteRange`. Compute the hash, build CMS SignedData (PKI.js) with the signing-certificate-v2 attribute (PAdES B-B), and inject it.
- B-T: an RFC 3161 timestamp request to a user-configured TSA, made **only** when the user turns it on (PRD D-06).
- Validation: parse each signature, check the digest against the byte range, check the certificate chain against the trust store (bundled roots plus user imports), and detect modifications after signing (compare incremental update sections).

### 6.9 Office conversions (CTP-03..06/11)
- The LibreOffice WASM pack (about 70 MB compressed) loads in a dedicated Worker on first use, after a consent prompt that shows the size, and is then stored in Cache Storage.
- Fonts: bundle metric-compatible fonts (Liberation, Carlito, Caladea, plus the Noto families) so layouts match MS Office documents. The user can add local fonts through the Local Font Access API where it is available.
- The instance stays warm while the tab is open, and is shut down after a period of inactivity to free memory.

### 6.10 Design-token pipeline (PLAT-12)
- Source: `packages/tokens/src/**/*.json` (DTCG). Tiers: primitive → semantic → component, with theme files (light, dark) and per-script locale overrides.
- `pnpm tokens:build` (Style Dictionary) writes:
  - `tokens.css`: `:root{--color-text:…; --font-heading:…; --text-h1-size:…}`, `[data-theme="dark"]{…}`, `:lang(ar){--font-heading:…}`
  - `theme.css`: the Tailwind v4 `@theme` block that maps tokens to utilities (`bg-surface`, `text-muted`, `font-heading`, `text-h1`, `p-4` …), with the default Tailwind theme reset so no un-tokened utility exists
  - `tokens.ts`: typed names and the `cssVar()` helper for canvas, WebGL and OG-image code
  - `fonts.css`: `@font-face` rules generated from the font manifest (family, files, axes, `unicode-range`, `size-adjust` fallbacks)
- Consumers: every component, the Astro layouts, the OG image generator (Satori, using font files and colours **read from the token build**), and the editor's canvas overlays.
- Guards: Stylelint and ESLint rules (`packages/lint-rules`), a CI grep for font names and colour literals outside `packages/tokens`, and a contrast test over every semantic text/background pair in both themes.
- Changing a font is one edit (`font.family.serif` or `font.family.sans`) plus swapping the files in `packages/tokens/fonts/`, followed by a rebuild.

### 6.11 i18n and SEO rendering pipeline (PLAT-07, PLAT-08, PLAT-13)
- **Locales** are defined in `packages/i18n/locales.json` (code, name in its own language, `dir`, font script, launch wave). Adding a locale means adding an entry plus the message and content files. No code changes.
- **Localised slugs**: `packages/i18n/slugs/{locale}.json` maps tool ID → slug (`ORG-01` → `merge-pdf` / `unir-pdf` / `pdf-zusammenfuegen`). Renaming a slug adds an entry to `redirects.json`, which generates host redirect rules (`_redirects`).
- **Build**: `getStaticPaths()` iterates locales × (tools, format pairs, guides). Each page is rendered by `BaseLayout`, which outputs: `<html lang dir>`, title and description from content frontmatter, canonical, the full `hreflang` cluster plus `x-default`, OG and Twitter tags, and JSON-LD (built by typed builders that only emit `FAQPage`/`HowTo` when that content is on the page).
- **Islands**: the `ToolApp` island hydrates with `client:idle` (or `client:visible` below the fold) and takes the tool ID and locale as props. The static HTML around it carries the H1, lead, steps, FAQ and related links.
- **Generated artifacts**: per-locale sitemaps plus a sitemap index, `robots.txt`, `llms.txt`, OG images (Satori to PNG at build, cached by content hash), and redirect files.
- **CI checks**: every page has a unique title and description and a valid canonical. hreflang clusters are complete and reciprocal. JSON-LD validates against the schema.org types. No orphan pages and no broken internal links (offline crawler). Lighthouse CI on each page template per locale group (LTR, RTL, CJK).
- **Root `/`**: a static, crawlable list of language links, marked as `x-default`. A tiny inline script sends people to their saved language; without one it only suggests the best match from `navigator.languages` and never redirects, so crawlers always get the list ([ADR-0008 §6 question 3](docs/adr/0008-locale-urls-slugs-and-translation.md#6-open-questions)). The inline script is allowed by its `'sha256-…'` hash in the CSP, like Astro's other inline scripts (see §8).

### 6.12 Workflows (AUTO-02)
- A typed DAG. Nodes are tool manifests, and edges carry file types. A type checker rejects incompatible connections.
- The executor runs a topological sort, streams files between nodes through OPFS, and supports fan-out (split) and fan-in (merge).
- Workflows are stored as JSON with a version number, and can be imported and exported.

## 7. PWA and offline

| Concern | Approach |
|---|---|
| Manifest | `/manifest.webmanifest` (P1-04, built from the catalogue and tokens): `name: AnyPDF`, `display: standalone`, icons including maskable and monochrome, `file_handlers` (application/pdf, images, office types), `share_target` (POST multipart, handled in the service worker), `launch_handler: navigate-new` (ADR-0009 §6). The handlers open the files in the viewer (P1-16, `apps/web/src/intake/`) |
| Service worker | `dist/sw.js`, built from `apps/web/src/sw/sw.ts` with Workbox modules. Registered after `load` by an inline script on every page through the Trusted Types policy `anypdf-sw` ([ADR-0009](docs/adr/0009-service-worker-and-precache.md)) |
| Precache | The shell, the same for every locale ([ADR-0009 §3](docs/adr/0009-service-worker-and-precache.md#3-decision)): `/`, each locale's home, app routes and offline page; the JS and CSS of every non-`/dev/` page; the **Latin** font slices; icons and the manifest. Cache name `anypdf-precache-…` (clear-all keeps it). The list is `apps/web/scripts/lib/precache.ts`, which `pnpm size` measures against ≤ 6 MB. The core engines (PDFium, pdf-lib, qpdf) join it once the site serves them: P1-08 serves PDFium under `/engines/pdfium/`, not yet in the list (still-open.md). 0.88 MiB gzip at P1-04 |
| Runtime cache | Pages: network first (`anypdf-pages`). Arabic, Devanagari and CJK font slices: cached on first use (`anypdf-fonts`). Both are deleted by clear-all. A failed, uncached navigation gets the precached `/{locale}/offline/` page |
| Lazy packs | Office, OCR languages (per language), OpenCV, codecs, AI models. Each pack has a manifest (`packs/<name>/manifest.json` with version, files, sizes, sha256 and licence). Downloaded on demand, integrity checked, stored in Cache Storage. Managed under Settings → Offline packs. Cloudflare Pages serves files of at most 25 MiB, so any larger pack file is split into chunks under that limit, each with its own sha256 in the manifest, and joined by the loader, which then checks the whole file's sha256 |
| Updates | A new worker waits. Pages with islands show an "A new version of AnyPDF is ready" toast with **Reload**, which activates it once no job is running (`beginJob()` in `src/pwa/update.ts`). Public pages, which load no script file, get it when every tab is closed |
| Headers | COOP `same-origin`, COEP `require-corp` (needed for SharedArrayBuffer threads), and the strict CSP. Host: Cloudflare Pages (D-02). Source: `apps/web/public/_headers` (moved from `deploy/cloudflare/` in P1-01); the build writes the CSP hashes into `apps/web/dist/_headers`. Guide: [docs/deploy/cloudflare-pages.md](docs/deploy/cloudflare-pages.md) |
| HTTP caching | HTML, `/sw.js`, `/manifest.webmanifest` and `packs/*/manifest.json`: `no-cache`. `/_astro/*`, `/engines/*` (core WASM and glue) and `/packs/*`: `max-age=31536000, immutable`, so every file in those folders must have a content-hashed or versioned name. `.wasm` is served as `application/wasm` |
| Storage | Call `navigator.storage.persist()` after install (`requestPersistenceOnInstall()` at start-up, and once more on the installed app's first start). Show quota estimates and warn when space is low |

## 8. Security architecture
- **CSP** as in PRD §6.3. No `unsafe-eval`, only `wasm-unsafe-eval`. Trusted Types are enabled. Inline scripts emitted by Astro (island runtime, locale redirect on `/`) are allowed by hash: a post-build step (`apps/web/scripts/postbuild.ts`, P1-01) hashes every executable inline `<script>` in `dist/**/*.html` into `script-src` and Astro's one inline `<style>` (for `astro-island`) into `style-src` in `dist/_headers`. Bundled CSS is never inlined (`build.inlineStylesheets: 'never'`), and `style=""` attributes fail the build (ADR-0001 §6). `connect-src 'self'` also blocks `fetch()` of `blob:` URLs, so files reach workers as `File`/`ArrayBuffer`/streams.
- PDF JavaScript is never executed. Form calculations (EDT-06) use our own interpreter for the AcroForm formatting subset (AFNumber_Format and similar), not `eval`.
- Every input is parsed in a Worker, and a worker that crashes is recreated. Caps apply: maximum object count, decompressed-size limit for decompression bombs, and recursion depth.
- Fuzzing: run the corpus mutator in CI against the open, render and process paths.
- Saved signatures and presets go in IndexedDB. Signature images can optionally be encrypted with a key derived from a passphrase (WebCrypto PBKDF2 → AES-GCM).
- Supply chain: pinned versions, a licence and vulnerability scan on every PR, WASM built from source in CI where practical (otherwise vendored with recorded sha256 and provenance).

## 9. Observability without telemetry
- An in-app **diagnostics panel**: engine versions, timings for recent jobs, memory estimates, and errors. Nothing leaves the device. "Copy diagnostics" copies only these technical details, **never file names or file content**, so users can paste them into a bug report.

## 10. Build and deployment
- `pnpm build` runs `tokens:build` → `i18n:check` → `astro build`, and produces `apps/web/dist/`: a static folder of pre-rendered HTML for every locale, JS islands, WASM, packs, sitemaps, OG images, `_headers` and `_redirects`.
- CI (GitHub Actions): lint → typecheck → unit tests → WASM builds (cached) → e2e (Chromium, Firefox, WebKit) → benchmark (nightly) → licence and vulnerability scan → bundle-size budget check → deploy a preview → manual promotion to production.
- Hosting: **Cloudflare Pages** (D-02, decided 2026-12-09). Build command `pnpm build`, output `apps/web/dist`, `NODE_VERSION` and `PNPM_VERSION` set in the project, and a preview deploy for every branch. See [docs/deploy/cloudflare-pages.md](docs/deploy/cloudflare-pages.md).

## 11. Architecture decision records
Recorded in `docs/adr/NNNN-title.md`; index and how-to in [docs/adr/README.md](docs/adr/README.md).
- [ADR-0001](docs/adr/0001-astro-static-site-with-react-islands.md) Astro static site with React islands (revised 2026-12-09 from "Vite SPA" because SEO is now P0). Accepted
- [ADR-0002](docs/adr/0002-pdfium-primary-engine-pdfjs-text-layer.md) PDFium as the primary engine, with the viewer text layer built from PDFium (revised from pdf.js after the [P0-03 spikes](docs/spikes/P0-03-engine-spikes.md)). Accepted
- [ADR-0003](docs/adr/0003-licence-and-engine-policy.md) Engine adapter layer and licence policy (D-01). Accepted
- [ADR-0004](docs/adr/0004-opfs-first-file-storage.md) OPFS-first file storage. Accepted
- [ADR-0005](docs/adr/0005-own-layout-engine-for-pdf-to-office.md) Our own layout engine for PDF→Office. Accepted
- [ADR-0006](docs/adr/0006-never-execute-pdf-javascript.md) Never executing PDF JavaScript. Accepted
- [ADR-0007](docs/adr/0007-design-tokens-monochrome-fonts.md) Design tokens as the single source of visual values; monochrome UI; Playfair Display + Instrument Sans. Accepted
- [ADR-0008](docs/adr/0008-locale-urls-slugs-and-translation.md) Locale-prefixed URLs with localised slugs; translation workflow. Accepted
- [ADR-0009](docs/adr/0009-service-worker-and-precache.md) Service worker, precache scope (shell + Latin fonts; script fonts and pages on first use) and update flow. Accepted
