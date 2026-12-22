# AnyPDF: Task Tracker

as_of: 2026-12-09 · Source of task definitions: [phase.md](phase.md) · Done means it meets the Definition of Done ([Development.md §7](Development.md#7-definition-of-done-per-tool-or-feature))

**Status legend:** `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked (give the reason in Notes) · `[-]` dropped (give the reason and record the decision)

**Rules**
- Update the status in the **same PR** that does the work. Put the PR link in the Notes column.
- Don't add tasks here without adding them to phase.md first. IDs never change and are never reused.
- Blocked for more than 2 days: raise it in standup and add a memory.md entry if it reveals a trap.

## Summary
| Phase | Total | Done | Progress |
|---|---|---|---|
| Phase 0: Foundations & decisions | 12 | 12 | 100% |
| Phase 1: Platform core | 33 | 25 | 76% |
| Phase 2: Organize tools | 22 | 0 | 0% |
| Phase 3: Page edits, metadata & document structure → v0.1 Alpha | 18 | 0 | 0% |
| Phase 4: Images, extraction, compression v1, repair | 12 | 0 | 0% |
| Phase 5: Security & redaction | 12 | 0 | 0% |
| Phase 6: Editor (annotate, edit, sign, forms) | 8 | 0 | 0% |
| Phase 7: OCR & scanning | 8 | 0 | 0% |
| Phase 8: Office & document → PDF → v0.5 Beta | 10 | 0 | 0% |
| Phase 9: PDF → Office (layout engine) | 9 | 0 | 0% |
| Phase 10: Advanced quality | 7 | 0 | 0% |
| Phase 11: Automation | 6 | 0 | 0% |
| Phase 12: Polish | 13 | 0 | 0% |
| Phase 13: Hardening & v1.0 launch | 7 | 0 | 0% |
| Phase 14: Local AI → v1.1 | 12 | 0 | 0% |
| Phase 15: Remaining P2 tools & power features → v1.2+ | 50 | 0 | 0% |
| **All** | **239** | **37** | **15%** |


## Phase 0: Foundations & decisions
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [x] | P0-01 | Decide the AnyPDF licence and engine policy (D-01) with a legal review | Claude | Done 2026-12-09 on merge of branch `docs/P0-01-licence-adr`: [ADR-0003](docs/adr/0003-licence-and-engine-policy.md). Apache-2.0, permissive engines only. Drafted by Claude under delegation; not reviewed by a qualified lawyer (questions for one in ADR §9) |
| [x] | P0-02 | Check the licence of every candidate engine and library at the version we'd pin (architecture §4.1, including the items marked "(?)") | Claude | Done 2026-12-09 on branch `docs/P0-02-licence-register`: [engine licence register](docs/licences/engine-licence-register.md), `tools-cli/licence-policy.json`, `pnpm run licenses`. No allowed engine is AGPL/GPL. **Flags for the owner:** LibreOffice WASM statically links Qt (LGPL-3.0) and needs GPL parts configured out; pdf.js ships GPL Liberation 1.x fonts we must not serve; Playfair Display and Noto Sans CJK have Reserved Font Names; `djvu-rs` (MIT) revives CTP-13 (ADR-0003 top note) |
| [x] | P0-03 | Engine spikes. (a) PDFium WASM vs pdf.js: render speed and fidelity on 50 corpus files. (b) pdf-lib fork: merge and forms round trip. (c) qpdf WASM: encrypt, linearise, check. (d) LibreOffice WASM: size, cold start, DOCX fidelity. (e) tesseract.js: speed and CER. (f) jbig2enc/OpenJPEG/MozJPEG compiled to WASM | Claude | Done 2026-12-10 on branch `spike/P0-03-engine-spikes`: [spike report](docs/spikes/P0-03-engine-spikes.md), code and raw results in `spikes/p0-03/`. **ADR-0002 Accepted, revised:** PDFium is the primary engine; the viewer text layer is built from PDFium and pdf.js is test-only (row 7 failed at IoU 0.740; pdf.js text is wrong on Arabic); single-threaded PDFium worker pool. qpdf needs `-fwasm-exceptions` (the P0-12 build aborts on repair and `--pages`); pdf-lib drops outlines and AcroForm fields on merge and encryption on save. **Open:** (d) LibreOffice not measured (no GPL-free build yet, P0-12 recipe only); no Firefox/Safari runs; 500 MB memory case; reference-laptop timings; P0-12 qpdf recipe fix; P0-07 corpus defect in `images-16-bit` and `bench:corpus --large --only` ENOENT |
| [x] | P0-04 | Re-verify the competitor tool catalogues (iLovePDF, Sejda, ihatepdf.cv, PDF24, Smallpdf, Stirling-PDF) on their live sites. Add any tool we're missing to PRD §5 with a new ID | Claude | Done 2026-12-09. All six catalogues read from public pages (PRD §4.1, Appendix B). 21 tools added (ORG-23–25, EDT-30, CTP-17–21, CFP-17, SEC-13–15, VIEW-07–10, AI-08–11), 22 out-of-scope or non-tool entries listed with reasons (owner decision). Coverage: all 156 PRD IDs appear in phase.md |
| [x] | P0-05 | Monorepo scaffold: pnpm workspaces, Turborepo, TS strict, ESLint (with a rule banning `fetch`), Stylelint, Prettier, Vitest, Playwright | Claude | Done 2026-12-09. Pushed to github.com/vikas-kumawatt/AnyPDF (main). `pnpm check` green, network-ban rule proven with fixtures |
| [x] | P0-06 | CI pipeline: lint, typecheck, unit, e2e (3 browsers), licence scan, size budget, preview deploy | Claude | Done 2026-12-09 on branch `ci/P0-06-github-actions`: `.github/workflows/ci.yml` with jobs `quality`, `e2e` (Chromium, Firefox, WebKit), `licences` (`pnpm run --if-present licenses`, active once P0-02 adds the script) and `identity` (no `@neolytix.com` author or committer). Every job's commands pass locally; actionlint clean. **Pending:** the size-budget step (P1-01, needs the app) and the preview deploy (after the owner connects the repo to Cloudflare Pages) are commented TODO placeholders. Acceptance ("green pipeline on a PR") is confirmed only once a real Actions run is seen. 2026-12-18 (branch `ci/fix-lint-astro-types`): lint and typecheck fixed for a fresh checkout (committed `apps/web/src/env.d.ts`; `astro sync` no longer needs the PDFium build); the `quality` job passes on Actions (run 50349927239), e2e still fails (separate tasks, `still-open.md`) |
| [x] | P0-07 | Benchmark corpus v0 (≥ 150 public or synthetic files with provenance manifest) and harness skeleton (`pnpm bench`) | Claude | Done 2026-12-10 on branch `test/P0-07-benchmark-corpus`: 207 synthetic files in 15 categories (204 committed, about 27 MB with truth; 3 large ones built on demand with `pnpm bench:corpus --large`), `bench/corpus/manifest.json` with provenance and sha256, ground truth, a personal-data scan, metrics with unit tests, the engine-agnostic harness (`pnpm bench` writes `bench/results/<date>.json` and `.html`) and a nightly workflow (`.github/workflows/bench.yml`). See [bench/README.md](bench/README.md). **Open:** PDF/A files are candidates until veraPDF runs (P0-03); no HEIC/AVIF/JXL inputs; SSIM-based tasks wait for a renderer adapter; the nightly workflow has not run on GitHub yet. **Fix 2026-12-10** (branch `fix/P0-07-corpus-defects`, found in P0-03 §9): `images-16-bit` now holds all 1,440,000 bytes of its 600 × 400 RGB 16-bit image (the generator drew 500 × 350 samples); `rawImage` throws on a length mismatch and `corpus.test.ts` checks every uncompressed/Flate image stream in the committed PDFs; `bench:corpus --only` works for any subset (unbuilt on-demand files no longer break the personal-data scan with ENOENT), and fonts are checked up front, only when a selected spec needs them (the large files don't) |
| [x] | P0-08 | Hosting decision (D-02) and a headers template for the chosen host (COOP, COEP, CSP) | Claude | Done 2026-12-09 on branch `chore/P0-08-cloudflare-headers`: `deploy/cloudflare/_headers`, `_redirects` stub, `docs/deploy/cloudflare-pages.md`. **Acceptance still open:** `crossOriginIsolated === true` on a preview deploy can't be checked until the owner connects the repo to Cloudflare Pages (no account access from Claude sessions). Then run the checks in the guide's §5 |
| [x] | P0-09 | Placeholder brand (D-03): name, temporary monochrome wordmark set in Playfair Display, monochrome app icon | Claude | Done 2026-12-10 on branch `feat/P0-09-placeholder-brand`: wordmark (currentColor + on-light/on-dark SVG), icon and favicon SVG, `favicon.ico`, PWA PNGs (192, 512, maskable 512, monochrome 512, apple-touch 180) in `apps/web/public`, generated by `pnpm run brand` ([docs/brand/placeholder-brand.md](docs/brand/placeholder-brand.md)). Text is converted to outlines, so no Playfair font file ships. Light/dark checked by Playwright screenshot. **For P1-26:** the generator reads a token snapshot (`tools-cli/src/brand/brand-tokens.json`); switch it to the token build |
| [x] | P0-10 | ADR-0001 (Astro static + islands), 0004, 0005, 0006, 0007 (tokens, monochrome, fonts), 0008 (locale URLs and slugs) written | Claude | Done 2026-12-09 on branch `docs/P0-10-adrs`: ADR-0001, 0002, 0004–0008 and the [ADR index](docs/adr/README.md). **ADR-0002 stays Proposed** until the P0-03 spikes report the numbers listed in its §6. Open questions raised in ADR-0001 §6, 0002 §7, 0004 §6, 0006 §6, 0007 §6, 0008 §6. ADR-0006 §6 question 1 answered 2026-12-11 on branch `docs/P0-10-prd-pdf-javascript-wording` (PRD v0.2.1 wording) |
| [x] | P0-11 | Repository hygiene: README, CONTRIBUTING, PR template (DoD checklist), CODEOWNERS, issue templates, SECURITY.md | Claude | Done 2026-12-09 on branch `chore/P0-11-repo-hygiene`. Licence section in README says "pending D-01" (no ADR-0003 yet). PR link to add when opened LICENSE (Apache-2.0), NOTICE and the CONTRIBUTING licence/DCO note added on merge, 2026-12-09 |
| [x] | P0-12 | WASM build pipeline: Docker-based reproducible builds, sha256 and provenance manifest, artifact cache | Claude | Done 2026-12-10 on branch `build/P0-12-wasm-pipeline`. `pnpm wasm:fetch` / `pnpm wasm:build`, `wasm/manifest.json`, recipes in `wasm/engines/`, [wasm/README.md](wasm/README.md). Built and smoke-tested in Docker: OpenJPEG, qpdf, HarfBuzz, MozJPEG, jbig2enc, Tesseract; PDFium vendored from npm. OpenJPEG and qpdf verified reproducible. **LibreOffice: recipe only, not run** (hours; network stage not possible from the session). Nothing published yet: every `artifact` is `null` until the owner creates the GitHub releases. **Fix 2026-12-10** (branch `fix/P0-12-qpdf-wasm-exceptions`, from P0-03 §4): qpdf built with `-fwasm-exceptions` (compile and link), so repair and `--pages` merge no longer abort; reproducible, `qpdf.wasm` sha256 `07b3c248…6983ba4`; new smoke `wasm/smoke/qpdf-exceptions.mjs` (fails on the old build). HarfBuzz, jbig2enc, Tesseract unchanged: they don't throw in normal use |

## Phase 1: Platform core
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [x] | P1-01 | Astro site (static output) with React islands, locale-prefixed routing (`/{locale}/…`), layouts (BaseLayout, ToolLayout), client app shell with TanStack Router for app-only routes | Claude | Done 2026-12-14 on branch `feat/P1-01-astro-site-shell`: `apps/web` (Astro 7.5.1, React 19.3.1, TanStack Router 1.171.0), every design.md §3 route for the 9 v1.0 locales with sample placeholder content, `ToolApp` island (`client:idle`), app shell (`client:only`), build settings from ADR-0001 §3.4. `_headers`/`_redirects` moved to `apps/web/public/`; `scripts/postbuild.ts` hashes inline scripts and Astro's inline style into the CSP and fails on `style=""` (ADR-0001 §6 answered); noindex rules on `/:locale/{workspace,viewer,workflows,settings}/*`. CI `build` job with `pnpm size`. e2e (`e2e/site.spec.ts`) passes in Chromium: all routes render, public content with JS disabled, hydration with no CSP or Trusted Types violation. Strings (P1-19), tokens (P1-26), content (P1-31) and SEO metadata (P1-29) are marked placeholders |
| [x] | P1-02 | Light/dark/system theming driven entirely by the semantic token themes [PLAT-06] | Claude | Done 2026-12-14 on branch `feat/P1-02-theming`: System/Light/Dark `<select>` in the header (i18n `common.theme.*`), inline boot script in `<head>` (`apps/web/src/site/theme.ts`, one CSP hash) sets `data-theme` before first paint, persists in `localStorage` (`anypdf.theme`), follows `prefers-color-scheme` live and other tabs. Token build adds `[data-theme="light"]`, `color-scheme`, and a no-JS `prefers-color-scheme` block. Contrast test (`packages/tokens/test/contrast.test.ts`, WCAG 2.2 AA) found `color.border-strong` below 3:1, raised to gray.600 (light) / gray.500 (dark). Wordmark inlined so it follows `--color-text`. `e2e/theme.spec.ts` (15 tests, Chromium): no flash, persistence, token-only switch, contrast in the built app, no-JS fallback |
| [x] | P1-03 | UI component library v1 (design.md §5) with the `/dev/ui` catalogue, token-only styling, monochrome status patterns (icon + label + border style) | Claude | Done 2026-12-15 on branch `feat/P1-03-ui-components`: `packages/ui` ([README](packages/ui/README.md)) with all 38 design.md §5 components plus `StatusMessage`, `Field` and `Icon`, in React, styled by one token-only `ui.css` (logical properties only), strings from the new `ui` i18n namespace through `UiProvider`; JSON-LD builders for FAQ, HowTo and breadcrumbs; new tokens `size.icon/control/layout.*`, `stroke.icon` and component tokens `status.*` (border style, width and label weight per status), `control.*`, `popover.*`, `tooltip.*`, `drawer.*`, `toast.*`, `dropzone.*`, `thumb.*`, `palette.*`, `icon.*`. `/dev/ui/` and `/dev/ui/{locale}/` (noindex) show every component in every built locale. Acceptance in Chromium (`e2e/ui.spec.ts`): axe clean (WCAG 2.2 A/AA + best practice) in light, dark, RTL (`ar-xb`) and `en-xa`, also with overlays open; 32 section snapshots (8 sections × light, dark, RTL, pseudo); no rendered colour has a hue; statuses differ by icon, label and border. **Notes:** P1-02 isn't merged, so dark is applied as `data-theme="dark"` on `<html>` (the catalogue's own control and the tests); P1-28 isn't merged, so token-only and logical-property use were checked by hand plus the e2e hue check. Firefox/WebKit are open (still-open.md). Follow-up 2026-12-18 on branch `test/P1-03-ci-snapshots`: CI snapshot failures fixed by running "E2E (chromium)" in the pinned Playwright image and regenerating the baselines there (`pnpm test:e2e:snapshots`, [e2e/README.md](e2e/README.md)); new check that no catalogue text uses a system font; pseudo-locale letters limited to the bundled fonts' coverage. `font.code` has no bundled font yet (still-open.md) |
| [x] | P1-04 | PWA: manifest (icons, file_handlers, share_target), Workbox service worker, precache, update toast, offline fallback [PLAT-01] | Claude | Done 2026-12-16 on branch `feat/P1-04-pwa` ([ADR-0009](docs/adr/0009-service-worker-and-precache.md)): `/manifest.webmanifest` from the catalogue and tokens (icons any/maskable/monochrome, `file_handlers` and `share_target` routed to the viewer as `TODO(P1-16)` placeholders, `launch_handler`); `dist/sw.js` built by postbuild from `apps/web/src/sw/sw.ts` with Workbox 7.4.1 modules; precache `anypdf-precache-…` (shell pages of every locale, JS/CSS of non-`/dev/` pages, Latin fonts, icons: 81 URLs, 880 KiB gzip) from `scripts/lib/precache.ts`, which `pnpm size` now measures (was all of `dist/_astro`, 6,081 KiB); pages and script fonts cached on first use; localised `/{locale}/offline/` fallback; inline registration through the Trusted Types policy `anypdf-sw`; update toast with Reload (new `action` on `@anypdf/ui` toasts) that waits for running jobs; `requestPersistenceOnInstall()` at start-up; `theme-color` meta; `/dev/` out of the tool-page budget. **Acceptance:** Lighthouse 11.7.1 PWA category 100 on three templates (by hand; Lighthouse 12 has no PWA category); `e2e/pwa.spec.ts` in Chromium: no installability errors, works with the server stopped after the first load, update notice, share POST. Firefox/WebKit open (still-open.md) |
| [x] | P1-05 | Security headers in dev and prod. Playwright "zero cross-origin requests" guard included in all e2e runs | Claude | Done 2026-12-16 on branch `feat/P1-05-security-guard`. `astro dev` sends the `public/_headers` rules (Vite plugin, `apply: 'serve'`); the CSP differs only by `style-src 'unsafe-inline'` and per-response script hashes (`DEV_CSP_RELAXATIONS`), and `postbuild.ts` refuses a weakened production CSP. Every e2e spec uses `e2e/fixtures.ts`, whose guard fails a test on any off-origin request (pages, workers, WebSockets; service workers in Chromium only); `e2e/origin-guard.spec.ts` proves it fails. Verified in Chromium; Firefox and WebKit run in CI |
| [x] | P1-06 | Storage package: OPFS file store, IndexedDB (Dexie) metadata, `storage.persist()`, quota display, "Clear all data" [PLAT-09] | Claude | Done 2026-12-14 on branch `feat/P1-06-storage`: `packages/storage` (`openStorage()`, OPFS `BlobStore` with an in-memory fallback, Dexie 4.4.7 schema v1, `FileRepository` with versions and start-up `reconcile()`, `requestPersistence()` / `requestPersistenceOnInstall()`, quota snapshot and a `useSyncExternalStore`-shaped estimate store, `clearAllData()` with a report of what is left). Acceptance verified in Chromium (`e2e/storage.spec.ts`, under the production CSP): clear-all with "also remove the offline app" leaves OPFS, IndexedDB, Cache Storage and service workers empty. ADR-0004 §6 question 1 answered: the default keeps only the precache. **Open:** the quota UI is P1-18 (placeholder note in `quota.ts`); Firefox, WebKit and private-mode runs are in still-open.md §2 |
| [x] | P1-07 | Pack manager: pack manifests, consent dialog showing the size, download with progress, sha256 check, Cache Storage, removal [PLAT-02] | Claude | Done 2026-12-18 on branch `feat/P1-07-pack-manager`: `@anypdf/storage/packs` (`packages/storage/src/packs/`): manifest schema 1 (`id`, `version`, `files` in the WASM pipeline's chunk format, ADR-0003 §7 `licences`; validator with the 25 MiB per-file limit and safe relative paths), `createPackManager()` (`fetchManifest`, `install` with progress, AbortSignal and a quota pre-check, sha256 of every chunk and every joined file through WebCrypto, `get`, `list`, `file` from the cache only, `verify`, `remove`, `subscribe` across tabs). Same-origin only: `/packs/<id>/manifest.json` and `/packs/<id>/<version>/…`, `redirect: 'error'`, `cache: 'no-store'`. One cache per version, `anypdf-pack-<id>@<version>`, with an install marker written last; a failed update keeps the old version; one Web Lock per pack across tabs; clear-all removes packs by default (not `anypdf-precache*`). `PackConsentDialog` in `@anypdf/ui` (size, source, components and licences, use restrictions, progress with cancel, failure messages; `ui.packDialog.*`). A synthetic test pack (`apps/web/scripts/lib/test-pack.ts`, 3 files, one in 3 chunks) is written to `dist/packs/dev-test/` by the build and used on `/dev/packs/` (noindex). **Acceptance verified in Chromium** (`e2e/packs.spec.ts`, preview server, production CSP): the test pack installs after consent, is read back and re-hashed offline, and uninstalls leaving Cache Storage empty; a damaged chunk is rejected with nothing kept; cancel mid-download leaves nothing; the dialog is axe clean in light and dark. 20 unit tests (validator, manager on an in-memory Cache Storage, clear-all, the test pack). **Hooks:** P1-08 loads engine files with `file(id, name)` and opens the dialog when `get(id)` is undefined; P1-18 uses `list`, `verify`, `remove` and `subscribe` (`PackDemo.tsx` is the reference wiring). **Open:** still-open.md (Firefox/WebKit, real pack build step, whole-file hashing memory) |
| [x] | P1-08 | Job system: worker pools, Comlink RPC, priority queue, progress events, AbortSignal cancellation, error classifier | Claude | Done 2026-12-16 on branch `feat/P1-08-job-system`: [packages/jobs](packages/jobs/README.md) (Comlink 4.4.2). `JobScheduler` with a pool per engine (`hardwareConcurrency − 1`), interactive/batch queue, affinity, broadcast, progress, cancel = reject at once + abort signal + terminate and respawn after `graceMs` (0 for qpdf), crash replacement, `classifyError` (kind, fix, retryable, restartWorker), workers through the `anypdf-worker` Trusted Types policy. PDFium and qpdf worker entries; the build serves PDFium under `/engines/pdfium/` with content-hashed names (`apps/web/scripts/lib/engines.ts`, `virtual:anypdf/engines`); app wiring in `apps/web/src/jobs/`. Storage: OPFS writes through a storage worker where the main thread has no `createWritable`. **Acceptance (Chromium, `e2e/jobs.spec.ts`):** 3 concurrent jobs on 3 workers; cancel rejects in < 1 ms and the worker is free (or replaced) within 500 ms, including a 48 MB qpdf encrypt; 0 long tasks; 0 CSP/TT violations. **Open:** Firefox/WebKit, §3.1 notices, qpdf runtime from P1-07 (still-open.md) |
| [x] | P1-09 | `engine-api` interfaces and `EngineRegistry` with lazy loading | Claude | Done 2026-12-14 on branch `feat/P1-09-engine-api`: [packages/engine-api](packages/engine-api/README.md). Role interfaces with capability flags (loader, renderer, text, assembler, structure; provisional ocr, converter, codec), `EngineError` with 13 codes for P1-20, AbortSignal on every operation, `EngineRegistry` (lazy, shared and retried loads, `prefer`/`priority`). **Contract suite** `@anypdf/engine-api/contract` (loader, renderer, text, assembler, structure) on 8 corpus fixtures checked against the manifest and truth; an in-memory fake engine (`@anypdf/engine-api/testing`) passes it, and a mutated fake fails it. P1-10/11/12 run `describeEngineContract` with their adapter |
| [x] | P1-10 | PDFium adapter: open (including password), page count, render (tiles, regions), text runs with boxes, page sizes and rotation | Claude | Done 2026-12-14 on branch `feat/P1-10-pdfium-adapter`: [packages/engine-pdfium](packages/engine-pdfium/README.md). Loader, renderer and text roles over the vendored PDFium WASM: form-fill environment and `FPDF_FFLDraw`, regions in view space, any background, pixel cap, text runs with per-code-point boxes and font info, C0 controls stripped, `registerFallbackFont`, `engine-crashed` after a trap. **Contract suite green** (29 tests); **corpus sweep**: 159 PDFs, 1,262 pages rendered and extracted, no crash or hang (slowest file 2.4 s). CI now runs `pnpm wasm:build pdfium` before unit tests. Hand-off measured in Chromium: one copy is no faster than row by row (still-open.md) |
| [x] | P1-11 | pdf-lib adapter (Assembler): copy pages, create docs, outline and form preservation helpers | Claude | Done 2026-12-14 on branch `feat/P1-11-pdflib-adapter`: [packages/engine-pdflib](packages/engine-pdflib/README.md) (`@cantoo/pdf-lib` 2.11.1). `assembler` (merge, select, reorder, repeat, rotate through `/Rotate`) plus a `loader`; **contract suite green** (`loader`, `assembler`; pdf-lib verifies itself until P1-10). Own page copier (pages left out are not dragged in by links or fields), outline rebuilt per part (named destinations made explicit, view parameters kept), links re-pointed, `/AcroForm` rebuilt (pruned `/Kids`, merged `/DR`, `/CO`; clashing names from different inputs renamed `name_2`). Checked on corpus files with `qpdf --check` and `qpdf --json` (qpdf 11.9.0 CLI) and by reopening. Encrypted inputs come out decrypted; `qpdf --encrypt` on the output tested (hand-off to P1-12). 5 × 1,000 pages: 0.65–0.98 s. Not kept: page labels, structure tree, `/OCProperties`, embedded files, XMP; widgets on repeated pages ([still-open.md](still-open.md) §3) |
| [x] | P1-12 | qpdf adapter (StructureOps): check, encrypt/decrypt (AES-256), linearise, repair | Claude | Done 2026-12-14 on branch `feat/P1-12-qpdf-adapter`: [packages/engine-qpdf](packages/engine-qpdf/README.md). `structure` (check, AES-256 and AES-128 encrypt with permissions, decrypt incl. RC4/40-bit inputs, linearise, repair) and a structural `loader` (page count, crop box sizes, rotation, encryption from `--json=2`). A fresh qpdf instance per call from one compiled module; passwords only in that call's arguments, redacted from every message. **Contract suite green** (`loader` + `structure`, 25 tests; the qpdf loader is the verifier until PDFium lands) plus corpus tests: AES-256 round trips with Unicode passwords, every encrypted corpus file decrypted, every damaged file with its expected repair outcome (`garbage-before-header` repaired to 3 pages). The binary isn't committed: tests skip without `wasm/dist/qpdf/`, and the new CI job `engine-wasm` builds it in Docker and runs them with `ANYPDF_REQUIRE_WASM=1` (not yet seen running on Actions, [still-open.md](still-open.md) §2) |
| [x] | P1-13 | Tool framework: `ToolManifest`, zod→form generator, worker runner, result panel (preview, size, warnings), download (single file, ZIP, save to folder), output naming [R-C10], presets storage [R-C9], "Continue with…" | Claude | Done 2026-12-18 on branch `feat/P1-13-tool-framework`, rebased onto main 2026-12-21 as `feat/P1-13-tool-framework-2` and then merged with main (P1-20, P1-23, P1-25, P1-31; Rotate PDF got its content entry). Fixed for WebKit: the tools worker's lazy pdf-lib chunk imported the worker entry, which WebKit ran twice (`worker-deps` chunk group, postbuild guard); `e2e/tools.spec.ts` now runs in all three browsers. GitHub Actions run 50853533238 (merged head `ae0c070`), attempts 1 and 2: all 8 jobs green, 0 flaky. Earlier heads: runs 50846361178 and 50848870834 each had one WebKit navigation flake, see still-open.md: [packages/tool-kit](packages/tool-kit/README.md). Manifest + zod/mini options → generated form, tools worker pool (`createToolHandlers`, pdf-lib through the engine registry), runner with output naming and duplicate-safe names, presets and last-used options in localStorage, result panel (PDFium first-page preview, size, kept/not kept, warnings), single download, ZIP built in the worker, save to folder, "Continue with…" through OPFS. Samples on real pages: Merge PDF (ORG-01, all pages in order; P2-02 completes it) and Rotate PDF (ORG-06, all pages, new page `/en/rotate-pdf/`; P2-10 completes it). Acceptance: `e2e/tools.spec.ts`. Hooks marked `TODO(P1-20)`, `TODO(P1-21)`; batch (P1-22) calls `runTool` per file |
| [ ] | P1-14 | Home: categories, tool cards, instant search, favourites, recently used (opt-in), smart-drop suggestions [PLAT-05] | | |
| [ ] | P1-15 | Command palette [AUTO-05] | | |
| [ ] | P1-16 | File intake: drag and drop anywhere, picker, paste, File Handling API (`launchQueue`), Share Target handler [PLAT-03] | | |
| [x] | P1-17 | Viewer: virtualised pages, zoom/fit, thumbnails, outline, text search (text layer built from PDFium, ADR-0002), selection and copy, night mode, presentation mode, print [VIEW-01] | Claude | Done 2026-12-18 on branch `feat/P1-17-viewer`, rebased onto main 2026-12-21 as `feat/P1-17-viewer-2` ([apps/web/src/viewer](apps/web/src/viewer/README.md)). 1,000-page file, first page cold (5 runs, timing tests alone in the `<browser>-perf` projects): Chromium median 322 ms, Firefox 525–575 ms, WebKit 332–344 ms, all ≤ 1 s; fling p95 frame 16.7 ms (Chromium, no long tasks), 17.2 ms (Firefox); WebKit's frame budget and long tasks outside Chromium are not measurable in Playwright (scoped in the spec). The workspace's "Open" goes to the viewer. CI: GitHub Actions run 50859482551 (with P1-13 merged), attempts 1 and 2: all 8 jobs green, 0 flaky; first page in CI median 249/280 ms (Chromium), 244/271 ms (Firefox), 230/220 ms (WebKit), max 420 ms (before P1-13: run 50854690816, also 2 × green, 0 flaky). Real Safari scrolling, the reference laptop and real screen readers open in still-open.md |
| [ ] | P1-18 | Settings page: general, appearance, storage, offline packs, diagnostics, about and licences [PLAT-11] | | |
| [x] | P1-19 | i18n framework [PLAT-07]: i18next + ICU shared by Astro and islands, `locales.json`, localised slug maps, language switcher, `Intl` helpers, RTL via logical properties, pseudo-locales `en-XA` and `ar-XB`, `i18n:check` in CI, `no-literal-string` lint | Claude | Done 2026-12-14 on branch `feat/P1-19-i18n`: `packages/i18n` ([README](packages/i18n/README.md)): `locales.json` (9 v1.0 locales + 2 pseudo, with `code`/`hreflang`/`segment` mapping), English ICU catalogues (other locales `pending`, falling back to English with a warning), `slugs/{code}.json`, i18next 27 + i18next-icu as the one formatter for Astro (`getT`) and islands (`useT` + `islandMessages` props), `Intl` helpers, pseudo-locales generated from English (built with `ANYPDF_PSEUDO_LOCALES=1`), `pnpm i18n:check` in `pnpm check` and CI. apps/web: P1-01 placeholders replaced, header and footer language switcher that keeps the page (static links; the app shell retargets them after client-side navigation), localised 404 per locale. Lint: `i18next/no-literal-string` + visible-attribute rule on `.tsx` and `.astro` (`eslint-plugin-astro`), physical left/right in ESLint (classes) and Stylelint (properties). ADR-0008 §6 questions 1 (English ASCII slugs for AR/HI/ZH-Hans/JA, owner may overturn before P12-01) and 2 answered. Acceptance in Chromium: `e2e/i18n.spec.ts` (switcher reciprocity on every page kind, pseudo-locales without overflow at 1280 and 360 px), `packages/i18n/scripts/lint.test.ts` (literal strings fail lint) |
| [x] | P1-20 | Error UX (ErrorPanel) and error-to-message mapping [R-C11] | Claude | Done 2026-12-18 on branch `feat/P1-20-error-ux`, rebased onto main 2026-12-21 as `feat/P1-20-error-ux-2` (Dexie's open errors from `openStorage()` mapped; baselines regenerated in the Playwright image; diagnostics codes checked against error classes); GitHub Actions run 50841204053, attempts 1 and 2: all 8 jobs green, 0 flaky: [packages/errors](packages/errors/README.md). `describeError` maps every class (13 engine codes, 5 storage, 8 pack, plus pack offline, unsupported browser, failed repair, unknown) to `errors` i18n copy (what happened, why, what you can do) and actions (main fix first, consistent with `classifyError`); `src/errors.test.ts` fails if any class lacks copy. `ErrorPanel` takes `error`, `onAction`, `supportedActions`; `/dev/ui/` shows every class. The `try-repair` flow `repairAndReopen` (qpdf repair, PDFium reopen) is tested on the real engines; wiring it into tools and the viewer is P1-13/P1-17 |
| [x] | P1-21 | Password prompt flow for encrypted inputs, with a retry [R-C8] | Claude | Done 2026-12-22 on branch `feat/P1-21-password-prompt`: `packages/tool-kit/src/passwords.ts` (`PasswordProvider`, `withPassword`), the runner's ask-and-retry loop (`runTool(…, { passwords })`; `ctx.openInput`/`ctx.part` name the input in engine errors and carry its password to the engines only), `PasswordDialog` in `@anypdf/ui` (wrong-password message, show password, uncontrolled field emptied on submit) and `usePasswordPrompt` (one request at a time). **Single:** the tool island and the viewer ask, again after a wrong password, and Cancel leaves `describeError`'s panel with "Enter password" and "Choose another file". **Batch (P1-22):** calls `runTool` per file with the same provider; tested with a fake batch of four files, three encrypted. **Workflows (Phase 11):** a step is a tool run and asks through the same provider; no workflow runner exists yet, so that contract is all there is to wire. Also: tool failures now use `describeError` + `ErrorPanel` (still-open item from P1-13; actions enter/retry password, retry, choose another file, reload, try-repair with qpdf; `app.tool.error.*` dropped), and results can keep the input's password through qpdf's `encrypt` job (ticked by default and said in the dialog; warnings `encryption-kept`, `encryption-other-password`, `encryption-removed`), switched off in the app until it has a qpdf runtime (`appHasQpdf()`, `TODO(P1-07)`). **Tests:** `passwords.test.ts` (stub engine), `apps/web/src/tools/tools.engines.test.ts` (pdf-lib + qpdf WASM, re-encrypted results open only with the password; CI engine-wasm job), `e2e/passwords.spec.ts` (wrong then right, cancel, several encrypted files, viewer, and a leak check over console, page HTML, diagnostics report and all storage, proved to fail). CI: GitHub Actions run 51024327084 (head `8faee94`), attempts 1 and 2: all 8 jobs green, 0 flaky (Chromium 182 passed, Firefox 147, WebKit 146). Loose ends in still-open.md (batch "same password for the others", original permissions not carried over, catalogue demo) |
| [ ] | P1-22 | Batch infrastructure: N files × one tool, queue, per-file status report, ZIP output with duplicate-safe names [AUTO-01] [ORG-22] | | |
| [x] | P1-23 | Diagnostics panel (local only, no file names) | Claude | Done 2026-12-21 on branch `feat/P1-23-diagnostics`: `apps/web/src/features/diagnostics/`: collectors (`collect.ts`) for the build (version, commit compiled in as `__ANYPDF_BUILD__` by `scripts/lib/build-info.ts`), engine versions, browser and OS family from the user agent (never the string), feature support (Workers, WASM SIMD / shared memory / exceptions, SharedArrayBuffer, crossOriginIsolated, Trusted Types, OPFS and `createWritable`, IndexedDB, Cache Storage, service worker, clipboard), storage (OPFS opens or not, persistence via `persisted()` only, quota), installed packs, service worker state, live pool stats and a per-tab log (`log.ts`, `sessionStorage`) of job timings and error **codes** with counts and first/last minute; every string through allowlists (`sanitize.ts`), the text (`format.ts`) printable ASCII only. `DiagnosticsPanel` (Copy, Refresh, Clear recorded errors; shows exactly what is copied) for Settings (P1-18) to render; `/dev/diagnostics/` (noindex) hosts it for now. The scheduler gained `onJobSettled`, and `createAppScheduler` logs every job. Acceptance: `diagnostics.test.ts` seeds file names (Unicode, Windows and POSIX paths, URLs, NFC/NFD, line injection) into every collector's input and checks no form of them is in the copied text; `e2e/diagnostics.spec.ts` fills OPFS, Cache Storage, IndexedDB, localStorage and the log with names and checks the report and the clipboard (Chromium). Firefox/WebKit e2e and recording non-job errors: still-open.md |
| [x] | P1-24 | `pnpm new:tool` scaffolder | Claude | Done 2026-12-22 on branch `feat/P1-24-new-tool` ([tools-cli/src/new-tool](tools-cli/src/new-tool/), Development.md §5). `pnpm new:tool` (interactive, `<ID> <slug>`, or `--id --slug --engine [--name --suffix --dry-run]`) writes, from the Merge/Rotate samples' shape: `manifest.ts` (category and priority from PRD §5), a `run.ts` stub (copies each input through the pdf-lib assembler), `run.test.ts` (corpus files, helpers in `apps/web/src/tools/testing.ts`), the lines in `manifests.ts` and `modules.ts`, `tools.<ID>.action` in English and the English slug, a content entry with `draft: true` and an e2e spec that skips itself while the entry is a draft; placeholders say `TODO(<ID>)`, output is Prettier-formatted. Refuses IDs that aren't PRD §5 tools (`ORG|EDT|CTP|CFP|OPT|SEC|VIEW|AI|AUTO-NN`, present in PRD.md) or already have a manifest, strings, slug or content entry, slugs used by any locale or reserved, and engines the tools worker doesn't register. Draft entries (`content.ts`): counted for the slug rule, no page, link or word count in any locale, and links to them fail the build; `ToolLayout.astro` offers only published tools under "Continue with…". **Acceptance:** `pnpm new:tool:check --build` in the CI `quality` job generates a tool into the tree, runs Prettier, ESLint (tokens, i18n, origin-guard import rule), the token guard, `i18n:check`, typecheck, its unit test with `tools.test.ts`, `playwright --list` of its spec and `pnpm build` (no page, no link), then restores the tree; proved to fail on a colour literal and a `@playwright/test` import. Merged with main after P1-21: the run stub opens inputs with `ctx.openInput` and assembles with `ctx.part`, and the generated test covers the password prompt. Merged with the workspace's "Use in tool…" (P1-25): its tool list now skips draft tools (the check's build failed without that). GitHub Actions run 51042645212 (merged head `e2edcb1`, up to date with main), attempts 1 and 2: all 8 jobs green, 0 flaky (Chromium 193, Firefox 157, WebKit 156 passed). Earlier heads: runs 51024092395, 51029323455 the same; run 51036086392 attempt 2 lost Firefox to a stalled apt mirror while installing the browser (no test ran), attempt 3 green. Loose ends (adopting a page without a manifest, draft-aware tool lists, other engines and cardinalities): still-open.md |
| [x] | P1-25 | Workspace skeleton (/workspace): file tray with version history, stored in OPFS, survives a reload [PLAT-04] | Claude | Done 2026-12-20 on branch `feat/P1-25-workspace`: `/{locale}/workspace/` (noindex, `seo.noindex`) loads `apps/web/src/app/workspace/Workspace.tsx` as its own chunk in the TanStack shell. File tray on `@anypdf/storage` through `openAppStorage()` (OPFS, storage worker where needed): add from a picker, rename, add a new version, version list with **Restore**, delete with a confirmation; quota from the existing estimate store plus the workspace's own usage; a warning when storage fell back to memory (files won't survive a reload). `FileRepository` gained `rename()` and `restore()` (restore swaps keys, nothing copied or lost). Thumbnails are the placeholder icon (still-open.md). Hooks `open` (TODO(P1-17)) and `useInTool` (TODO(P1-13)) show their buttons once wired. Strings in `app.workspace.*`, styles from tokens (`apps/web/src/styles/workspace.css`). **Acceptance:** `e2e/workspace.spec.ts`: reload keeps files and versions; restore, rename; delete leaves none of the file's keys in OPFS `files/` or IndexedDB `files`/`versions` while the other file stays whole (proved to fail with blob removal disabled); memory-fallback notice and loss on reload. Also fixed: the precache missed the lazy workspace chunk and the storage worker (Vite 8 writes `import(` with backticks; `apps/web/scripts/lib/precache.ts`, memory.md 2026-12-20), and `pwa.spec.ts` now checks the workspace renders offline; the update notice now waits on `serviceWorker.ready` instead of one `getRegistration()` (the Firefox update-notice flake, reproduced and fixed; memory.md 2026-12-20). CI on GitHub, run 50606904653: attempt 1 all 8 jobs green with 2 flaky (WebKit `theme.spec.ts:202` navigation error; Firefox `theme.spec.ts:122` worker console error, memory.md 2026-12-20), attempt 2 all 8 green, 0 flaky (WebKit 111 passed, Firefox 112, Chromium 147); run 50607997361 showed the same navigation flake in WebKit `theme.spec.ts:122`, which now waits for network idle between pages. Final runs: see the session report. **Follow-up 2026-12-22** (branch `feat/P1-25-use-in-tool`, no new row): "Use in tool…" is wired: a picker lists only the tools that read the file (`ToolCatalogue.toolsFor`) or says none can; the tool page gets the file through `handOffStored`, which leaves the stored file and its versions untouched, and its result can be saved back as new files ("Save to workspace"). Acceptance in `e2e/workspace.spec.ts` (raw OPFS and IndexedDB compared before and after). GitHub Actions run 51030467643 (merged with main after P1-21 and P1-27), attempts 1 and 2: all 8 jobs green, 0 flaky (Chromium 192, Firefox 156, WebKit 155 passed); before those merges, run 51024816794 the same |
| [x] | P1-26 | Design-token package [PLAT-12]: DTCG JSON (primitive/semantic/component, light/dark themes, locale overrides), Style Dictionary build → `tokens.css`, Tailwind v4 `@theme` (default theme reset), `tokens.ts` + `cssVar()`, `/dev/tokens` page | Claude | Done 2026-12-14 on branch `feat/P1-26-design-tokens`: `packages/tokens` ([README](packages/tokens/README.md)) with DTCG sources, `pnpm tokens:build` (Style Dictionary 5.8.0) → committed `build/` (`tokens.css`, `theme.css`, `tokens.ts`, `tokens.json`) guarded by a drift test. Monochrome only. Acceptance demo: `e2e/tokens.spec.ts` edits `font.family.serif` or `color.action` in one file, rebuilds and checks a fixture page (passes on Chromium locally; Firefox and WebKit run in CI). The brand generator now reads the token build; assets regenerated byte-identical. Follow-up 2026-12-14 on branch `feat/P1-26-wire-tokens-dev-page`: `apps/web` styled only from tokens through Tailwind v4 (`@tailwindcss/vite`; `base.css` imports `tailwindcss`, `tokens.css`, `theme.css`; `placeholder-tokens.css` deleted; new `size.layout.*` tokens); `pnpm dev` and `pnpm build` rebuild the tokens first through Turborepo (`dev` task, `@anypdf/tokens` a dependency of the app); package `turbo.json` declares `build/**`, so the outputs warning is gone and the build is cached; `/dev/tokens/` renders every token live (light and dark themes, typography roles, locale overrides), noindex by meta and `X-Robots-Tag`, excluded via `isIndexable()` in `routes.ts`; `e2e/tokens.spec.ts` also builds the real app against edited tokens and checks its pages (Chromium) |
| [x] | P1-27 | Fonts: self-host Playfair Display (headings) and Instrument Sans (body) as variable WOFF2, subset per script, `@font-face` generated from a font manifest, size-adjusted fallbacks, preload policy, Noto fallbacks per script as locale tokens. Verify the axes, subsets and OFL licence of the exact files | Claude | Done 2026-12-15 on branch `feat/P1-27-fonts`: `packages/tokens/fonts/manifest.json` (google/fonts `11798075`, every source sha256-pinned, ADR-0003 §7 licence fields) → `pnpm fonts:build` (`scripts/fonts.py`, fontTools 4.61.1 pinned, byte-reproducible, `pnpm fonts:check`) → 26 committed variable WOFF2 files (5.8 MiB) + `build.json` + each OFL.txt; `pnpm tokens:build` writes `build/fonts.css` (`@font-face` with real `unicode-range`, size-adjusted `AnyPDF Serif/Sans Fallback` faces) and `fontPreloads`; `BaseLayout` preloads Playfair Display + Instrument Sans Latin on Latin pages, the script fonts on `ar`/`hi`, nothing on CJK. Playfair Display served whole (Reserved Font Name, OFL FAQ 2.2.1); Instrument Sans and Noto Arabic/Devanagari subset, wdth pinned; Noto SC/JP level-1 GB 2312 / JIS X 0208 in 4 slices. Axes, coverage and licences verified on the exact files. Acceptance in Chromium (`e2e/fonts.spec.ts`): no third-party request, font-swap CLS 0.00001–0.00027 at 1280 and 360 px (control 0.0099–0.158). Fixed: `lang` elements now get their script font (`base.css`). Follow-up 2026-12-22 on branch `fix/P1-27-script-font-downloads`: every page downloaded the Arabic, Devanagari and CJK fonts for the language switcher's names (9 files, 1,693 KiB); those names now use the token `font.language-name` (system fonts for their scripts), so Latin pages load 2 files, 89 KiB, and `e2e/fonts.spec.ts` checks each page's font requests in all browsers (memory.md 2026-12-22). GitHub Actions run 51020625184: all 8 jobs green on attempts 1 and 2; attempt 1 had 1 flaky WebKit navigation (`site.spec.ts:145`, still-open.md), attempt 2 0 flaky. **Open:** Firefox/WebKit CLS, `fonts:check` in CI, CJK coverage decision, he/ko fonts (still-open.md) |
| [x] | P1-28 | Token enforcement: `packages/lint-rules` (`no-raw-design-values`, `token-only`, `no-physical-css`), Stylelint strict values, Tailwind no-arbitrary-value, CI grep guard, contrast test, hue (monochrome) test | Claude | Done 2026-12-16 on branch `feat/P1-28-token-enforcement`: `packages/lint-rules` ([README](packages/lint-rules/README.md)) with ESLint `anypdf/no-raw-design-values`, `anypdf/token-only`, `anypdf/no-physical-css` (P1-19's physical-class selector moved into it; the Stylelint physical-property patterns now come from the same module), Stylelint `anypdf/token-only` plus `stylelint-declaration-strict-value` 1.13.0, `eslint-plugin-tailwindcss` 4.4.0 `no-arbitrary-value` (both MIT, dev-only), the grep guard `pnpm lint:tokens` (in `pnpm lint`, so in CI), and the hue test over every theme and locale (`output.*` exempt). Each guard has a failing fixture linted with the repository's own configs (`packages/lint-rules/test/`), and the contrast test gained one (pre-P1-02 `border-strong`). Applies to `apps/*/src` and `packages/*/src` including `packages/ui`. ADR-0007 §6 question 1 answered (grep scope: shipped source only). Tailwind's preflight is exempt from the lint; `base.css` overrides its visible literals (`hr`, file-picker button, `optgroup`) with tokens. **Violations fixed with new component tokens:** `ui.css` used `--font-size-xl` (FontPicker preview → `font-picker.preview-size`), `--font-line-height-relaxed` and `--font-size-lg` (Prose → `prose.line-height`, `prose.quote-size`); `dev-tokens.css` used `--font-line-height-tight` (→ `catalogue.preview-line-height`); same values, so no visual change. No other literal was found in CSS, TS, TSX or Astro |
| [x] | P1-29 | SEO foundation [PLAT-08]: `BaseLayout` with a typed `seo` prop, canonical and hreflang generation, JSON-LD builders (WebApplication, BreadcrumbList, FAQPage, HowTo, Organization, WebSite), per-locale sitemaps + index, `robots.txt`, `llms.txt`, redirects from `redirects.json`, root `/` language chooser (`x-default`) | Claude | Done 2026-12-18 on branch `feat/P1-29-seo-foundation`: `BaseLayout` takes `seo: Seo` (`apps/web/src/site/seo.ts`, indexable or `noindex: true`); canonical and the hreflang cluster (every public locale + `x-default`: `/` for home, English otherwise) are generated from the `RouteRef`; Open Graph/Twitter tags with an `ogImage` hook for P1-30; `src/site/jsonld.ts` adds WebApplication, Organization and WebSite and re-exports P1-03's FAQ/HowTo/breadcrumb builders (`@anypdf/ui/jsonld`). Origin is one placeholder value, `SITE_ORIGIN = https://anypdf.invalid` (D-03). `scripts/seo.ts` runs in `pnpm build`: validates every built page (self-canonicals, descriptions, reciprocal hreflang across all locales, noindex on app/dev routes, JSON-LD per type) and fails on any problem, then writes `sitemap-{locale}.xml`, `sitemap-root.xml`, `sitemap-index.xml` and `_redirects` from `packages/i18n/redirects.json` (stub removed). `robots.txt` (disallows `/dev/` and app routes per locale) and `llms.txt` are Astro endpoints. Root `/`: crawlable chooser; ADR-0008 §6 question 3 answered: redirect only to a saved language (saved by any `data-locale-link` click via the theme boot script), otherwise suggest from `navigator.languages`; PRD §6.7, design.md §3 and architecture §6.11 aligned. Acceptance: the build validator passes (156 pages, 100 indexable; 190 pages in the e2e build with pseudo-locales), 29 new unit tests, `e2e/seo.spec.ts` in Chromium. **Open:** external validators on a preview deploy, Firefox/WebKit, Settings → Language (P1-18), footer site map (P1-31) (still-open.md) |
| [ ] | P1-30 | OG/social images: build-time generator (Satori) using font files and colours from the token build, per page and locale, cached by content hash | | |
| [x] | P1-31 | Content collections: typed schemas for tool pages, format pages, guides and FAQ per locale; the tool page template renders H1, lead, steps, features, tips, FAQ, related tools and privacy note from content | Claude | Done 2026-12-21 on branch `feat/P1-31-content-collections`: Astro content collections (`apps/web/src/content.config.ts`, zod schemas in `src/site/content-schema.ts`) for tools, formats, guides, the site FAQ and comparisons (legal review required), one folder per locale ([src/content/README.md](apps/web/src/content/README.md)). `src/site/content.ts` resolves each locale: `source`/`complete` locales must have every English entry and ≥ 300 words per tool page or `astro build` fails with the list (acceptance; checked by marking `es` complete); `pending` locales fall back to English with one warning each; pseudo-locales get pseudo-localised content (`pseudoText`). English content: Merge PDF and Compress PDF tool pages (≤ 155-character descriptions, 5 FAQs each), the guide "How to make a PDF small enough to email", the site FAQ. The tool page template renders H1, lead, steps, features, tips, FAQ, related tools, guides and the privacy note with `@anypdf/ui` components as static HTML, with WebApplication, BreadcrumbList, HowTo and FAQPage JSON-LD; home and the footer site map list tools by category; `placeholder-content.ts` and the placeholder page strings are gone (sample format and comparison pages removed). e2e: tool page content and JSON-LD, hue check on four site pages. Font-swap CLS fix (the guide failed `e2e/fonts.spec.ts` in CI run 50780799243, CLS 0.01153 at 1280 px): fallback faces sized on shaped real copy (`fonts/fallback-sample.txt`, uharfbuzz), one per text weight, and `text-rendering: geometricPrecision` (`font.rendering`); guide 0.00030 in the pinned image; Chromium baselines regenerated (memory.md 2026-12-21). Pushed as `feat/P1-31-content-collections-2` (rebased on main with P1-23 and P1-25, then main with P1-20 merged in). GitHub Actions run 50847073767 (merged tree), attempts 1 and 2: all 8 jobs green, 0 flaky (Chromium 153, Firefox 118, WebKit 117 passed); before the P1-20 merge, run 50843670860 the same. **Open:** format/comparison content, per-locale guide slugs, placeholder info pages (still-open.md) |
| [ ] | P1-32 | SEO CI: `pnpm seo:check` offline crawler (unique titles and descriptions, lengths, canonicals, hreflang, JSON-LD, orphans, broken links, `noindex` on app routes) plus Lighthouse CI on LTR, RTL and CJK templates | | |
| [ ] | P1-33 | Translation workflow (Claude-run, D-07): per-locale glossary of PDF terms, style guide (tone, formality: e.g. `usted`/`tú`, `Sie`/`du`, honorifics for JA and HI), translation memory, review checklist (separate review pass + back-translation of titles, descriptions, legal and privacy strings), per-locale SEO keyword brief, delta re-translation when EN changes | | |

## Phase 2: Organize tools
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P2-01 | Range parser and RangeInput component (`1-3,5,8-`, odd, even, last), with property tests | | |
| [ ] | P2-02 | Merge [ORG-01]: page selection per file, outline merge (one bookmark per file, optional), form-field rename on name clash, optional TOC page | | |
| [ ] | P2-03 | Split basic modes [ORG-02]: ranges, every N, every page, odd/even | | |
| [ ] | P2-04 | Split by size (MB, with an estimate and iterative refinement) [ORG-02] | | |
| [ ] | P2-05 | Split by bookmarks (level N) and by text/regex match [ORG-02] | | |
| [ ] | P2-06 | Split by blank separator pages and by QR/barcode separator sheets (zxing pack) [ORG-02] | | |
| [ ] | P2-07 | Extract pages [ORG-03] | | |
| [ ] | P2-08 | Delete pages [ORG-04] | | |
| [ ] | P2-09 | Organize grid [ORG-05]: virtualised PageGrid, drag reorder, multi-select, rotate, duplicate, delete, insert, undo/redo, keyboard reordering | | |
| [ ] | P2-10 | Rotate, lossless via `/Rotate` [ORG-06] | | |
| [ ] | P2-11 | Reverse pages [ORG-08] | | |
| [ ] | P2-12 | Insert pages: blank, from a PDF, from an image, at a position or every N pages [ORG-09] | | |
| [ ] | P2-13 | Multi-tool workspace operations: cross-file grid, split here, extract selection, merge all [ORG-11] | | |
| [ ] | P2-14 | Rotate by any angle with a straightening overlay [ORG-07] | | |
| [ ] | P2-15 | Alternate & mix, with reverse-second for duplex scans [ORG-10] | | |
| [ ] | P2-16 | Divide pages: halves or grid, adjustable lines, RTL order [ORG-12] | | |
| [ ] | P2-17 | N-up [ORG-13] | | |
| [ ] | P2-18 | Booklet / imposition: saddle stitch, signatures, creep, duplex preview [ORG-14] | | |
| [ ] | P2-19 | Overlay PDFs (background/foreground, page mapping) [ORG-18] | | |
| [ ] | P2-20 | Resize pages / uniform size / margins [ORG-19] | | |
| [ ] | P2-21 | Flip / mirror pages, horizontal or vertical, as a content transform [ORG-23] | | |
| [ ] | P2-22 | Print with page ranges, scaling, N-up and booklet presets through the browser print dialog [VIEW-08] | | |

## Phase 3: Page edits, metadata & document structure → v0.1 Alpha
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P3-01 | Font system: bundled Noto subset packs per script, HarfBuzz shaping and subsetting, Local Font Access (optional) | | |
| [ ] | P3-02 | Text-drawing helper for generated content (shaped, subset, ToUnicode so it can be extracted) | | |
| [ ] | P3-03 | Crop: visual crop, auto-crop to content, odd/even [EDT-09] | | |
| [ ] | P3-04 | Page numbers [EDT-10] | | |
| [ ] | P3-05 | Header & footer with tokens [EDT-12] | | |
| [ ] | P3-06 | Watermark: text or image, tiled, opacity, behind or in front, artifact-tagged [EDT-13] | | |
| [ ] | P3-07 | Bates numbering continuing across a batch [EDT-11] | | |
| [ ] | P3-08 | Stamps (built-in and custom, as stamp annotations) [EDT-14] | | |
| [ ] | P3-09 | Metadata view and edit (Info + XMP, kept in sync) [EDT-20] | | |
| [ ] | P3-10 | Bookmarks editor (tree, keeps destination zoom/position) [EDT-15] | | |
| [ ] | P3-11 | Links: add, edit, remove; dead internal links check; turn URLs in text into links [EDT-18] | | |
| [ ] | P3-12 | Attachments: add, extract, rename, delete [EDT-19] | | |
| [ ] | P3-13 | Remove annotations by type, author or page [EDT-22] | | |
| [ ] | P3-14 | Colours: invert, background, text colour, brightness/contrast; e-ink preset [EDT-24] | | |
| [ ] | P3-15 | Add image to pages [EDT-25] | | |
| [ ] | P3-16 | Remove blank pages with a threshold and preview [EDT-27] | | |
| [ ] | P3-17 | Flatten forms and/or annotations [OPT-07] | | |
| [ ] | P3-18 | Alpha release: deploy to a preview URL, internal testers, feedback form (mailto/issue link only) | | |

## Phase 4: Images, extraction, compression v1, repair
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P4-01 | Codecs pack: MozJPEG, OxiPNG, WebP, AVIF, JXL, libheif (separate LGPL module), UTIF, GIF decode | | |
| [ ] | P4-02 | Images to PDF: all formats, JPEG passthrough without re-encoding, page size and fit options, EXIF orientation [CTP-01] | | |
| [ ] | P4-03 | SVG to PDF as vectors (SVG → PDF path conversion) [CTP-01] | | |
| [ ] | P4-04 | PDF to images: JPG, PNG, WebP, AVIF, TIFF (multi-page), BMP; DPI; transparent background [CFP-01] | | |
| [ ] | P4-05 | Extract images losslessly, with deduplication and a minimum-size filter [CFP-14] | | |
| [ ] | P4-06 | PDF to text, reading order and layout modes [CFP-05] | | |
| [ ] | P4-07 | Greyscale: vectors and images [CFP-13] | | |
| [ ] | P4-08 | Compress v1: analysis, image downsample and recompress (MozJPEG), Flate optimisation, removal of unused objects, deduplication, object streams, presets, "never bigger" [OPT-01] | | |
| [ ] | P4-09 | Linearise / optimise for web [OPT-02] | | |
| [ ] | P4-10 | Repair: qpdf, then a PDFium re-save, then render-to-rebuild as last resort, with a repair report [OPT-03] | | |
| [ ] | P4-11 | Document info panel/tool [VIEW-03] | | |
| [ ] | P4-12 | Size analyzer: space by object type and page, with links into Compress presets [VIEW-07] | | |

## Phase 5: Security & redaction
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P5-01 | Protect: AES-256 (default) and AES-128, permissions [SEC-01] | | |
| [ ] | P5-02 | Unlock with a password the user supplies [SEC-02] | | |
| [ ] | P5-03 | Change permissions [SEC-03] | | |
| [ ] | P5-04 | Remove restrictions (owner password), with a rights confirmation [SEC-04] | | |
| [ ] | P5-05 | Sanitize, with a report of what was removed [SEC-07] | | |
| [ ] | P5-06 | Remove metadata [SEC-08] | | |
| [ ] | P5-07 | Inspect / risk report [SEC-12] | | |
| [ ] | P5-08 | Redaction engine (architecture §6.7): glyph-level text removal, image pixel redaction, path clipping, annotation removal | | |
| [ ] | P5-09 | Redaction verifier (extract and render checks). Blocks the output on any failure | | |
| [ ] | P5-10 | Manual redact UI: area, text selection, whole page; review list; label overlay [SEC-05] | | |
| [ ] | P5-11 | Find & redact: terms, regex, pattern packs (email, phone, card with Luhn, IBAN, US SSN, dates, user-defined ID patterns), review before applying [SEC-06] | | |
| [ ] | P5-12 | Redaction checker for files redacted elsewhere, reusing the P5-09 verifier [SEC-13] | | |

## Phase 6: Editor (annotate, edit, sign, forms)
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P6-01 | Editor core: layered page view, object model, operation log, undo/redo, incremental save | | |
| [ ] | P6-02 | Annotate: highlight, underline, strike-through, squiggly, note, freehand, shapes, callout, as standard annotations [EDT-04] | | |
| [ ] | P6-03 | Add content: text, images, shapes, lines, links, whiteout [EDT-01] | | |
| [ ] | P6-04 | Sign: draw, type, upload, camera with ink cleanup and background removal, saved signatures (optionally encrypted), initials, date [EDT-05] | | |
| [ ] | P6-05 | Form filling: AcroForm types, safe formatting/calculation interpreter (no `eval`), flatten option, XFA notice [EDT-06] | | |
| [ ] | P6-06 | Form creator: field types, tab order, properties, auto-detect fields [EDT-07] | | |
| [ ] | P6-07 | Edit existing text in place, matching the font, with a fallback warning [EDT-02] | | |
| [ ] | P6-08 | Find & replace text [EDT-03] | | |

## Phase 7: OCR & scanning
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P7-01 | OCR pack: tesseract.js, `tessdata_fast` and `best` per language (lazy, self-hosted), OSD | | |
| [ ] | P7-02 | CV pack (minimal OpenCV.js build): deskew, denoise, Sauvola binarisation, border removal, edge and perspective detection | | |
| [ ] | P7-03 | OCR PDF pipeline with a word-exact invisible text layer, skipping pages that already have text, multiple languages, output as PDF, PDF/A, TXT or hOCR [OPT-09] | | |
| [ ] | P7-04 | "Searchable and smaller" option: replace the page image with a JBIG2 or MozJPEG version | | |
| [ ] | P7-05 | Scan cleanup tool: deskew, despeckle, whiten, borders, handwriting contrast [EDT-28] | | |
| [ ] | P7-06 | Scan to PDF with the camera: live edge detection, perspective fix, filters, multiple pages, optional OCR [CTP-02] | | |
| [ ] | P7-07 | Find & redact and PDF→text work on OCR text for scanned pages (integration) | | |
| [ ] | P7-08 | Auto-rotate pages upright from orientation detection (OSD), lossless `/Rotate` [ORG-24] | | |

## Phase 8: Office & document → PDF → v0.5 Beta
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P8-01 | Office pack: LibreOffice WASM in a dedicated worker, consent and size dialog, warm instance, idle shutdown | | Groundwork only (branch `build/P8-01-libreoffice-wasm`, 2026-12-11): recipe builds, licence checked (no Qt, no GPL-only part), spike (d) measured: [report](docs/spikes/P8-01-libreoffice-wasm.md). Still to do: `--record` pipeline build and publish, Hunspell engine decision, fonts, worker, consent dialog, warm instance, idle shutdown |
| [ ] | P8-02 | Font bundle for Office conversion: Liberation, Carlito, Caladea, Noto; local fonts (optional) | | |
| [ ] | P8-03 | Word (DOC, DOCX, ODT, RTF, WPS) → PDF, with bookmarks from headings [CTP-03] | | |
| [ ] | P8-04 | Excel (XLS, XLSX, ODS, CSV) → PDF, with fit width and sheet choice [CTP-04] | | |
| [ ] | P8-05 | PowerPoint (PPT, PPTX, ODP) → PDF, with a notes option [CTP-05] | | |
| [ ] | P8-06 | HTML (file, ZIP with assets, or pasted) → PDF [CTP-06] | | |
| [ ] | P8-07 | Text and code → PDF with highlighting and line numbers [CTP-07] | | |
| [ ] | P8-08 | Markdown → PDF: GitHub-flavoured, KaTeX, themes [CTP-08] | | |
| [ ] | P8-09 | eBooks (EPUB, MOBI, AZW3, FB2) → PDF [CTP-11] | | |
| [ ] | P8-10 | Beta release: public preview, feedback channel, known-issues page | | |

## Phase 9: PDF → Office (layout engine)
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P9-01 | DocModel schema and the `layout` package: words, lines, columns (XY-cut), paragraphs, headings, lists, headers and footers | | |
| [ ] | P9-02 | Table detection: lattice (from ruling lines), stream (from text alignment), merged cells | | |
| [ ] | P9-03 | DOCX writer: flow mode and exact-layout mode, styles, images, links, tables [CFP-02] | | |
| [ ] | P9-04 | Scanned-page path: OCR words feed the layout engine (integration with P7-03) | | |
| [ ] | P9-05 | XLSX/CSV writer and PDF → Excel tool, with locale-aware number parsing [CFP-04] | | |
| [ ] | P9-06 | Extract tables tool with preview and selection [CFP-15] | | |
| [ ] | P9-07 | PPTX writer and PDF → PowerPoint tool [CFP-03] | | |
| [ ] | P9-08 | Markdown writer and PDF → Markdown [CFP-07] | | |
| [ ] | P9-09 | ODT and RTF outputs (through the DOCX → LibreOffice pack, or native writers) [CFP-02] | | |

## Phase 10: Advanced quality
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P10-01 | Compress v2: per-image classification, JBIG2 for bitonal images, JPX (optional), SSIM-guided quality search, font subsetting and deduplication, alpha mask handling [OPT-01] | | |
| [ ] | P10-02 | Compress: target-size mode and the before/after visual-diff UI [OPT-01] | | |
| [ ] | P10-03 | PDF/A conversion: 1b, 2b, 3b, 2u, 3u; fonts embedded, output intent, transparency, XMP [CFP-12] | | |
| [ ] | P10-04 | Compare PDFs: word-level text diff, visual overlay and slider, synced scroll, report PDF [VIEW-02] | | |
| [ ] | P10-05 | Digital signatures: PAdES B-B, visible or invisible, certification levels, local .p12 or self-signed certificate; opt-in TSA for B-T [SEC-09] | | |
| [ ] | P10-06 | Validate signatures: digest, chain, changes after signing, timestamp [SEC-10] | | |
| [ ] | P10-07 | Auto-generate bookmarks from headings (layout engine) [EDT-15] | | |

## Phase 11: Automation
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P11-01 | Workflow model: typed DAG, type checker, JSON schema with a version [AUTO-02] | | |
| [ ] | P11-02 | Executor: topological run, OPFS streaming, fan-out and fan-in, batch input, per-step errors [AUTO-02] | | |
| [ ] | P11-03 | Linear workflow builder UI and run panel [AUTO-02] | | |
| [ ] | P11-04 | Built-in templates (≥ 15: e.g. Scan→Deskew→OCR→Compress→PDF/A; Merge→Number→Watermark→Protect) | | |
| [ ] | P11-05 | Import and export of workflows | | |
| [ ] | P11-06 | Presets management UI (rename, delete, set default) [AUTO-03] | | |

## Phase 12: Polish
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P12-01 | Claude translates and writes the v1.0 locales (ES, FR, DE, PT-BR, AR, HI, ZH-Hans, JA; EN is the source) for UI strings and SEO content on every tool page, following the P1-33 workflow [PLAT-07] | | |
| [ ] | P12-02 | SEO completion audit across all tool × locale pages [PLAT-08]: copy quality, keyword brief per locale, internal-link graph, structured data, CWV field-test plan | | |
| [ ] | P12-03 | Privacy proof page with a live request counter [PLAT-10] | | |
| [ ] | P12-04 | Accessibility audit (internal plus an external tester if possible), fixes | | |
| [ ] | P12-05 | Performance pass against PRD §6.1, large-file and low-memory modes | | |
| [ ] | P12-06 | Safari, iOS and Android pass for every P0/P1 tool | | |
| [ ] | P12-07 | Hi-fi visual refresh for every screen (design.md §10) | | |
| [ ] | P12-08 | Help: per-tool "How it works" and FAQs, keyboard shortcuts overlay, first-run tips | | |
| [ ] | P12-09 | Format landing pages (`/{locale}/convert/{from}-to-{to}/`) for every meaningful conversion pair, opening the tool with the format already selected [PLAT-13] | | |
| [ ] | P12-10 | Guides hub [PLAT-13]: ≥ 30 launch how-to guides (EN), adapted into the v1.0 locales by Claude, cross-linked with tools; glossary page | | |
| [ ] | P12-11 | Search Console and Bing Webmaster (DNS verification), sitemap submission, indexing checks per locale. No analytics scripts | | |
| [ ] | P12-12 | Comparison pages ("AnyPDF vs …") only after legal review of trademark use and claims, backed by the published benchmark | | |
| [ ] | P12-13 | Monochrome design QA: every screen in light, dark, RTL and CJK; check that statuses, diffs and charts read correctly without colour (also with a greyscale and colour-blindness simulator) | | |

## Phase 13: Hardening & v1.0 launch
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P13-01 | Fuzzing campaign (open, render, process) | | |
| [ ] | P13-02 | Security review: CSP, Trusted Types, worker isolation, dependency audit, threat model document | | |
| [ ] | P13-03 | Licence notices, SBOM and pack licence audit | | |
| [ ] | P13-04 | Full benchmark and published comparison against competitors on public files | | |
| [ ] | P13-05 | Beta-feedback burn-down | | |
| [ ] | P13-06 | Release v1.0 (Development.md §12) | | |
| [ ] | P13-07 | Post-launch monitoring plan without telemetry: an issue triage rota, a process for reports via the privacy-safe diagnostics paste | | |

## Phase 14: Local AI → v1.1
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P14-01 | AI pack infrastructure: WebGPU detection, WASM fallback, model manifests with licences, memory checks | | |
| [ ] | P14-02 | Summarize with page citations [AI-01] | | |
| [ ] | P14-03 | Chat with PDF: local embeddings, retrieval, cited answers [AI-02] | | |
| [ ] | P14-04 | Translate PDF, keeping the layout (replace in place or side by side) [AI-03] | | |
| [ ] | P14-05 | Detect identifiers (local NER) feeding find & redact [AI-04] | | |
| [ ] | P14-06 | Image alt-text generation [AI-05] | | |
| [ ] | P14-07 | Smart OCR (ONNX detection and recognition) [AI-06] | | |
| [ ] | P14-08 | Document → structured data (invoices, receipts) [AI-07] | | |
| [ ] | P14-09 | PDF to audio with a local text-to-speech model, in reading order [AI-08] | | |
| [ ] | P14-10 | Audio to PDF transcript with a local speech-to-text model [AI-09] | | |
| [ ] | P14-11 | Question generator with answers and page citations [AI-10] | | |
| [ ] | P14-12 | Classify document type into a metadata keyword [AI-11] | | |

## Phase 15: Remaining P2 tools & power features → v1.2+
| Status | ID | Task | Owner | Notes / PR |
|---|---|---|---|---|
| [ ] | P15-01 | Posterize / tile [ORG-15] | | |
| [ ] | P15-02 | Combine into one page [ORG-16] | | |
| [ ] | P15-03 | Grid combine (with a passport/ID sheet preset) [ORG-17] | | |
| [ ] | P15-04 | Page boxes editor [ORG-20] | | |
| [ ] | P15-05 | Auto-rename from content [ORG-21] | | |
| [ ] | P15-06 | Form logic designer [EDT-08] | | |
| [ ] | P15-07 | Table of contents generator [EDT-16] | | |
| [ ] | P15-08 | Page labels [EDT-17] | | |
| [ ] | P15-09 | Layers (OCG) manager [EDT-21] | | |
| [ ] | P15-10 | Export annotations (XFDF, JSON, CSV, MD) [EDT-23] | | |
| [ ] | P15-11 | Remove images [EDT-26] | | |
| [ ] | P15-12 | Redline review mode [EDT-29] | | |
| [ ] | P15-13 | JSON / XML / CSV → PDF [CTP-09] | | |
| [ ] | P15-14 | Email (EML, MSG) → PDF [CTP-10] | | |
| [ ] | P15-15 | CBZ / CBR → PDF [CTP-12] | | |
| [ ] | P15-16 | DjVu → PDF (subject to the licence check) [CTP-13] | | P0-02: candidate `djvu-rs` (MIT); needs a fidelity spike and a provenance check |
| [ ] | P15-17 | XPS / OXPS → PDF (subject to D-01) [CTP-14] | | P0-02: no permissive XPS parser found; libgxps is LGPL-2.1-or-later (ADR-0003 §8) |
| [ ] | P15-18 | PSD → PDF [CTP-15] | | |
| [ ] | P15-19 | Create blank PDF / templates [CTP-16] | | |
| [ ] | P15-20 | PDF → HTML [CFP-06] | | |
| [ ] | P15-21 | PDF → JSON [CFP-08] | | |
| [ ] | P15-22 | PDF → SVG [CFP-09] | | |
| [ ] | P15-23 | PDF → EPUB [CFP-10] | | |
| [ ] | P15-24 | PDF → CBZ [CFP-11] | | |
| [ ] | P15-25 | Extract fonts [CFP-16] | | |
| [ ] | P15-26 | Rasterize [OPT-04] | | |
| [ ] | P15-27 | Text to outlines [OPT-05] | | |
| [ ] | P15-28 | Change PDF version [OPT-06] | | |
| [ ] | P15-29 | Fonts report and embed [OPT-08] | | |
| [ ] | P15-30 | Certificate encryption [SEC-11] | | |
| [ ] | P15-31 | Accessibility checker (PDF/UA basics) [VIEW-04] | | |
| [ ] | P15-32 | Word and character count [VIEW-05] | | |
| [ ] | P15-33 | Show JavaScript [VIEW-06] | | |
| [ ] | P15-34 | Node-graph workflow editor [AUTO-02 v2] | | |
| [ ] | P15-35 | Watch folder (Chromium desktop) [AUTO-04] | | |
| [ ] | P15-36 | Add barcode or QR to pages (EDT-25 variant) | | |
| [ ] | P15-37 | Second-wave locales (IT, NL, PL, RU, TR, HE, ID, ZH-Hant, KO), with full UI and SEO content written by Claude through the P1-33 workflow. Target: ship with v1.1, in parallel with Phase 14. RTL QA for HE, CJK QA for ZH-Hant and KO | | |
| [ ] | P15-38 | PDF portfolio: create, open and unpack [ORG-25] | | |
| [ ] | P15-39 | Viewer preferences (layout, page mode, initial view) [EDT-30] | | |
| [ ] | P15-40 | Other document formats → PDF: PUB, ODG, Pages, HWP, OFD, UDF, PS (subject to D-01) [CTP-17] | | |
| [ ] | P15-41 | ZIP archive → PDF [CTP-18] | | |
| [ ] | P15-42 | Write PDF: compose a simple document and save as tagged PDF [CTP-19] | | |
| [ ] | P15-43 | E-invoice: ZUGFeRD / Factur-X create, render and validate [CTP-20] | | |
| [ ] | P15-44 | Split scanned photos into separate images or pages [CFP-17] | | |
| [ ] | P15-45 | Fingerprint copies per recipient, with a leak check [SEC-14] | | |
| [ ] | P15-46 | Remove digital signatures, with an invalidation warning [SEC-15] | | |
| [ ] | P15-47 | Search across local PDFs [VIEW-09] | | |
| [ ] | P15-48 | PDF/A validator with plain-language rule failures [VIEW-10] | | |
| [ ] | P15-49 | Invoice maker with local templates and optional e-invoice embedding [CTP-21] | | |
| [ ] | P15-99 | Coverage audit: script checks that every PRD feature ID maps to a completed task. Re-check competitor catalogues for new tools added since P0-04 | | |

## Continuous (every phase)
| Status | Item |
|---|---|
| [ ] | memory.md reviewed and updated at every phase exit |
| [ ] | Benchmark run recorded at every phase exit |
| [ ] | Safari/iOS pass at every phase exit |
| [ ] | Bundle budget check at every phase exit |
| [ ] | Retro held, learnings added to memory.md |

## Open decisions (from PRD §11)
| Status | ID | Decision | Owner | Notes |
|---|---|---|---|---|
| [x] | D-01 | AnyPDF licence and engine licensing (legal review) | Claude (delegated) | Decided 2026-12-09 (P0-01, [ADR-0003](docs/adr/0003-licence-and-engine-policy.md)): AnyPDF is Apache-2.0; ship permissive, MPL-2.0 and LGPL components only; no AGPL/GPL engines; no commercial licences for now. Not a qualified lawyer's advice. Licences verified in P0-02 (2026-12-09, [register](docs/licences/engine-licence-register.md)) |
| [x] | D-02 | Static hosting provider | Product owner | Decided 2026-12-09: Cloudflare Pages |
| [ ] | D-03 | Brand, domain, logo | Product owner | Placeholder only (P0-09, 2026-12-10): name "AnyPDF", monochrome Playfair Display wordmark and "A" icon ([docs/brand/placeholder-brand.md](docs/brand/placeholder-brand.md)). Final name, domain and logo still open |
| [ ] | D-04 | Monetisation model | | |
| [x] | D-05 | Launch UI languages | Product owner | Decided 2026-12-09: v1.0 = EN, ES, FR, DE, PT-BR, AR (RTL), HI, ZH-Hans, JA; v1.1 = IT, NL, PL, RU, TR, HE (RTL), ID, ZH-Hant, KO |
| [x] | D-07 | Translation vendor and budget | Product owner | Decided 2026-12-09: Claude does all translations (UI + SEO content) using the PRD §6.5 workflow. No vendor and no budget. Optional native spot-check recommended |
| [ ] | D-06 | Opt-in timestamp server for digital signatures | | |
