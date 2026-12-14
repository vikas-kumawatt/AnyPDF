# Still open

as_of: 2026-12-14 · Loose ends left by completed work, gathered from every session so far (Phase 0 and the P8-01 groundwork).

The planned backlog lives in [tasks.md](tasks.md). This file lists only what finished work left unfinished, found or deferred: follow-ups, unverified acceptance checks, open questions and owner actions. **When an item is done, delete it from this list** (see [CLAUDE.md](CLAUDE.md)). Each item names its source so it can be checked.

## 1. Owner actions (need the repository owner)

- [ ] **Connect the repo to Cloudflare Pages.** Then run the header checks in [docs/deploy/cloudflare-pages.md](docs/deploy/cloudflare-pages.md) §5, including `crossOriginIsolated === true` on a preview deploy. Source: P0-08 acceptance.
- [ ] **Enable the preview-deploy job in CI** once Pages is connected: add the `CLOUDFLARE_API_TOKEN` secret and uncomment the `TODO(P0-06 follow-up)` block in `.github/workflows/ci.yml`. Source: P0-06.
- [ ] **Create the GitHub releases that host the built WASM engines**, so `pnpm wasm:fetch` has something to download. Every `artifact` in `wasm/manifest.json` is `null` until then. Source: P0-12.
- [ ] **D-03: final brand, domain and logo.** The current wordmark and icon are placeholders. Source: P0-09, tasks.md decisions.
- [ ] **D-04: monetisation model.** Not started. Source: tasks.md decisions.
- [ ] **D-06: opt-in timestamp server for digital signatures.** Not started. Source: tasks.md decisions.

## 2. Unverified acceptance checks

- [ ] **See a real GitHub Actions run of `ci.yml` pass.** It has only been run locally. Source: P0-06 ("green pipeline on a PR").
- [ ] **See the CI job `engine-wasm` pass on GitHub Actions** (Docker build of qpdf, then the qpdf adapter tests with `ANYPDF_REQUIRE_WASM=1`). Run locally only; `actionlint` wasn't available in the session to check the new job. Source: P1-12.
- [ ] **See a real run of the nightly benchmark workflow** (`.github/workflows/bench.yml`). Source: P0-07.
- [ ] **Run the P1-01 site e2e (`e2e/site.spec.ts`) in Firefox and WebKit**, including the CSP and Trusted Types checks. Only Chromium was available locally. Source: P1-01.
- [ ] **Run the P1-26 token e2e (`e2e/tokens.spec.ts`, now including the built-app tests) and the `/dev/tokens/` check in `e2e/site.spec.ts` in Firefox and WebKit.** Only Chromium was available locally. Source: P1-26 follow-up.
- [ ] **Run the engine checks in Firefox and Safari.** P0-03 rows 10 (thread fallback) and 13 (CSP and Trusted Types) are Chromium-only, because the cloud container has no Firefox or WebKit. Source: P0-03 §8.
- [ ] **Measure on the PRD §6.1 reference laptop** (mid-range 2023, 8 GB). All P0-03 and P8-01 timings come from a 4-vCPU cloud container. Source: P0-03, P8-01.
- [ ] **Measure the 500 MB memory case.** P0-03 only had a 100 MB file and extrapolated. Source: P0-03 §8.
- [ ] **Run `e2e/storage.spec.ts` in Firefox and WebKit, and check private browsing by hand.** P1-06 ran it in Chromium only. To check: OPFS writes from the main thread (Safari before 26 has no `createWritable`, **inferred**; the package then falls back to memory, see §3), `indexedDB.databases()` (missing before Firefox 126, **inferred**; clear-all then uses the known names), whether Firefox prompts on `persist()`, and that private modes fall back to memory with `files.persistent === false`. The CI e2e matrix runs the spec in all three browsers once Actions runs. Source: P1-06, ADR-0004 §5.

## 3. Engine follow-ups

- [ ] **LibreOffice: run `pnpm wasm:build libreoffice --record` end to end under BuildKit** and publish the chunked artifact. The build so far was run step by step with `docker run`. Source: P8-01 report §5, wasm/README.md.
- [ ] **LibreOffice: decide on the Hunspell, Hyphen and MyThes engines.** They're compiled in (no dictionaries). Either write an ADR choosing MPL-1.1 or LGPL-2.1 from their tri-licence (the policy file marks it `needs-adr`), or strip them from the build. Source: P8-01 report §2, engine-licence-register.md, tools-cli/licence-policy.json.
- [ ] **LibreOffice: ship fonts in the pack.** It's built `--without-fonts`, so OFL fonts must be loaded before boot (the bench Noto set, plus metric-compatible fonts for Office documents). Check the licence of each font version first: the Liberation copy inside pdf.js is GPL-2.0 with a font exception (P0-02 F2); that newer Liberation releases are OFL is **inferred, not verified**. Source: P8-01 report §5.
- [ ] **LibreOffice: test under the production CSP** (Trusted Types, `importScripts` of the UNO script inside its worker) and measure download, chunk reassembly and memory. It's linked with `TOTAL_MEMORY=1GB`, so each instance may reserve 1 GiB (**inferred** from the link flags). Source: P8-01 report §5.
- [ ] **LibreOffice: confirm the CJK fidelity gap** (SSIM 0.858 against desktop LibreOffice; the report infers the desktop reference is the odd one out). Source: P8-01 report §4.
- [ ] **PDFium: reduce the 300 DPI pixel hand-off cost.** Rasterising is fast, but getting the pixels out of the WASM heap doubles the time at 300 DPI (ADR-0002 row 2). P1-10 measured in Chromium (packages/engine-pdfium/README.md): one copy of the whole bitmap is **no faster** than the spike's row-by-row copy (50.5 vs 50.5 ms median at 300 DPI; rasterise only 26.0 ms), and the transfer is nearly free, so the cost is the 34 MB copy itself, which the adapter can't avoid. Next: in the viewer (P1-15), render 300 DPI as tiles (regions) or draw into an `OffscreenCanvas` in the worker, and measure again. Firefox and Safari not measured. Source: P0-03 §2, P1-10.
- [ ] **PDFium: serve the engine and wire it into workers.** The adapter takes the module factory from its caller. P1-08 must create the worker (through a Trusted Types policy), and the build must serve `embedpdf.browser.js` and `embedpdf.wasm` under `/engines/` with content-hashed names (architecture §7), plus the licence notices of register §3.1 (finding F3). The measurement script loaded them from localhost under the production CSP with 0 violations, Chromium only. Source: P1-10.
- [ ] **PDFium: load fallback fonts from packs.** `registerFallbackFont` exists but nothing calls it, and it has no functional test (the repo has no font file to use; `pnpm bench:fonts` downloads the Noto set). Detect the scripts a page needs (for example from missing characters, EmbedPDF's `EPDFDoc_CountMissingCharacters`, **not tried**) and register the matching Noto pack per worker; check `multilingual/ja-non-embedded-font.pdf` and `zh-Hans-non-embedded-font.pdf` draw ink. Source: P1-10, ADR-0002 §3 point 5.
- [ ] **PDFium: open what it can't through qpdf repair.** Four damaged corpus files that pdf.js or qpdf recover don't open in PDFium (`damaged-garbage-before-header`, `-no-header`, `-objects-only-no-structure`, `-truncated-half`; they reject with `damaged-file`). On `damaged-file`, the open flow should offer `StructureOps.repair` (P1-12) and reopen. Source: P1-10 corpus sweep.
- [ ] **Unloadable pages are invisible in `PageInfo`.** PDFium reports `/Count` as the page count even when the tree has fewer pages (`damaged-page-count-wrong`: 10 vs 3), and a missing page object fails only that page. The adapter gives such pages the previous page's size and rejects render/text with `damaged-file`. The viewer and error panel (P1-15, P1-20) may want a `damaged` flag on `PageInfo` (an engine-api change). Source: P1-10.
- [ ] **PDFium text layer: test accessibility with a screen reader** before release (ADR-0002 open question 3). Belongs to P1-17.
- [ ] **pdf-lib: what the assembler still drops.** P1-11 keeps outlines, links and AcroForm fields, and leaves encryption to qpdf. Still not carried into a merged file: page labels (P15-08), the tagged structure tree (`/StructTreeRoot`; pages keep a stale `/StructParents`), optional content configuration (`/OCProperties`), embedded files and document JavaScript in the name tree, XMP metadata (only the first input's Info dictionary is copied), and fields with no widget. A repeated page shows its form fields on the first occurrence only. Fields renamed on a name clash (`name_2`) break JavaScript that names them. Source: P0-03 spike (b), P1-11 ([packages/engine-pdflib/README.md](packages/engine-pdflib/README.md)).
- [ ] **Re-encrypt merged output in the tools.** `assembler.createFrom` writes encrypted inputs out decrypted (`preservesEncryption: false`). Each tool that assembles must check `loader.open(...).encrypted` and pass the output to `structure.encrypt` (P1-12), with the password flow of P1-21. Source: P1-11.
- [ ] **Run the pdf-lib adapter's contract with PDFium as the verifier** once P1-10 lands (`verifier:` in `packages/engine-pdflib/src/engine.contract.test.ts`), and check the merged forms read back in PDFium (P0-03 found 0 fields before P1-11). Source: P1-11.
- [ ] **OCR: add orientation detection (OSD) and layout analysis.** Rotated pages fail (CER 0.86–0.92) and two-column reading order scores 0.63. Source: P0-03 spike (e).
- [ ] **DjVu: spike `djvu-rs`** (MIT) for fidelity and check it isn't derived from DjVuLibre (GPL). Belongs to P15-16. Source: P0-02.
- [ ] **Engine roles without a contract suite yet.** `ocr`, `converter` and `codec` in `packages/engine-api` are provisional shapes with no contract tests; `FormEngine`, `ContentEditor` and `Optimizer` from architecture §4.2 are not defined yet. Each needs its interface confirmed and a contract suite when its first adapter lands. The suite also runs in Node only (it reads the corpus with `node:fs`), so adapters are not contract-tested inside a browser worker. Source: P1-09.
- [ ] **Storage: OPFS writes in Safari without `createWritable`.** On the main thread `openBlobStore()` falls back to memory there; a worker can write with a sync access handle (`OpfsBlobStore` already does). Route main-thread writes through a storage worker once P1-08 provides workers (the worker URL needs a Trusted Types policy). Source: P1-06.
- [ ] **qpdf adapter: switch the contract verifier to PDFium** once P1-10 lands (`packages/engine-qpdf/test/contract.test.ts` passes `verifier: () => createPdfiumEngine()`), and check that PDFium opens qpdf's repaired outputs (`garbage-before-header` above all). Until then qpdf's own structural loader verifies what qpdf writes. Source: P1-12.
- [ ] **qpdf adapter: run it in a worker with hard cancellation.** A qpdf call is synchronous WASM, so the adapter only checks the AbortSignal before and after it; a long encrypt or linearise of a 100 MB file (5–14 s, P0-03 §4) can only be stopped by terminating the worker. P1-08 should run the adapter in its own worker and get `factory`/`wasm` from the engine pack (P1-07). Source: P1-12.
- [ ] **qpdf adapter: pass inputs without a full copy.** Each call copies the input into the module's file system and the output back out, so a 100 MB file briefly needs about three copies. Consider WORKERFS (a `Blob` mounted read-only) for inputs once the adapter runs in a worker. **Inferred**, not measured. Source: P1-12.
- [ ] **qpdf: report the missing trailer `/Size` upstream.** qpdf 12.4.3 writes a trailer without `/Size` when the input had none (`damaged/objects-only-no-structure.pdf`); the adapter patches it (`packages/engine-qpdf/src/trailer.ts`). Check a newer qpdf and drop the workaround when fixed. Source: P1-12.
- [ ] **qpdf repair loses pages on two corpus files**: `missing-page-object` (the dangling page) and `deep-nesting` (qpdf's `parser-max-nesting` limit) come back with 2 of 3 pages, and `corrupt-flate-stream` keeps its broken content stream. P4-10 (qpdf first, then a PDFium re-save) should compare page counts with PDFium's reading of the original where it opens, and say in the repair report when pages were lost. Source: P1-12.
- [ ] **XPS/OXPS: no permissive parser found** (libgxps is LGPL). Needs a decision or our own parser for P15-17. Source: P0-02.

## 4. Benchmark corpus gaps

- [ ] **Check the PDF/A and PDF/UA files with veraPDF.** They only claim conformance today. Source: P0-07, bench/README.md.
- [ ] **Add HEIC, AVIF and JPEG XL inputs.** Source: P0-07.
- [ ] **Enable the SSIM-based bench tasks.** A renderer adapter exists now (`packages/engine-pdfium`, P1-10); the bench harness still needs an adapter for it in `bench/src/harness/adapters/`. Source: P0-07.

## 5. Open questions from the ADRs (each assigned to a later ticket)

- [ ] **Arithmetic subset for form calculations** (field references, `+ - * /`). Decide in P6-05. ADR-0006 §6 question 2.
- [ ] **Scope of the CI grep for font names** (source code only, not docs or the licences page). ADR-0007 §6. Decide in P1-28.
- [ ] **Slugs for non-Latin locales** (native script, transliteration or English). ADR-0008 §6 question 1.
- [ ] **Locale codes in URLs vs `hreflang`** (`/pt-br/` vs `pt-BR`). ADR-0008 §6 question 2. Confirm in P1-19.
- [ ] **The root `/` redirect and crawlers** on a static host. ADR-0008 §6 question 3.

## 6. Small clean-ups

- [ ] **Type-check `.astro` files.** `astro check` (`@astrojs/check` 0.9.12) failed in the cloud container because `@emnapi/core`, a dependency of its WASM compiler, was in the lockfile but never installed; `pnpm typecheck` runs `astro sync && tsc` instead, which checks `.ts`/`.tsx` only. ESLint and Prettier don't cover `.astro` files either (no plugins). Source: P1-01.
- [ ] **Replace the P1-01 placeholders**: `apps/web/src/site/messages.ts` (P1-19), `locales.ts` and the locale list in `e2e/site.spec.ts` (P1-19), `placeholder-content.ts` (P1-31), the root `/` page and `<head>` metadata (P1-29). Each is marked with its `TODO(P1-xx)`. Source: P1-01.
- [ ] **robots.txt disallow for the app routes** (`/{locale}/workspace/` etc.) and `/dev/`. The pages already send `noindex` by meta tag and header. The sitemap and robots.txt generators should filter with `isIndexable()` in `apps/web/src/site/routes.ts`, which excludes both. Belongs to P1-29. Source: P1-01, P1-26 follow-up.
- [ ] **Tailwind's preflight still holds literal values**: a system font stack and `line-height: 1.5` on `html`, `hr { border-top-width: 1px }` and similar resets. `apps/web/src/styles/base.css` overrides the `html`/`body` font and line height with tokens, so nothing visible comes from them today. P1-28's token-only lint must exempt Tailwind's layer, or the app should swap preflight for a token-based reset. Source: P1-26 follow-up (verified in the built `apps/web/dist/_astro/*.css`).
- [ ] **`output.*` tokens** for user-content defaults (annotation, watermark and text colours, output fonts; design.md §2.5–2.6) don't exist yet. Add them with the first tool that needs one; the P1-28 hue test must exempt them. Source: P1-26.
- [ ] **CI zero cross-origin request guard** (TODO in `ci.yml`). Lands with P1-05.
- [ ] **P1-04: name the Workbox precache with the `anypdf-precache` prefix** (`PRECACHE_PREFIX` in `packages/storage`), or clear-all deletes it by default. Under the production CSP, `navigator.serviceWorker.register()` needs a `TrustedScriptURL`, so P1-04 also needs a Trusted Types policy for it. Call `requestPersistenceOnInstall()` at start-up. Source: P1-06 (verified in Chromium, `e2e/storage.spec.ts`).
- [ ] **Tune the quota warning thresholds** (low below 1 GiB free or 80 % used, critical below 200 MiB or 95 %). First guesses, **inferred**. Source: P1-06, `packages/storage/src/quota.ts`.
