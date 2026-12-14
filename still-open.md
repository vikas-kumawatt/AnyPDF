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
- [ ] **Confirm or overturn English (ASCII) slugs for AR, HI, ZH-Hans and JA** before P12-01 publishes those locales. P1-19 chose them as a reversible default (reasons and options in [ADR-0008 §6 question 1](docs/adr/0008-locale-urls-slugs-and-translation.md#6-open-questions)); after launch, a switch to native-script or transliterated slugs costs one redirect per tool per locale (about 520 of Cloudflare's ~2,000). Use the P1-33 keyword briefs as evidence. Source: P1-19.

## 2. Unverified acceptance checks

- [ ] **See a real GitHub Actions run of `ci.yml` pass.** It has only been run locally. Source: P0-06 ("green pipeline on a PR").
- [ ] **See a real run of the nightly benchmark workflow** (`.github/workflows/bench.yml`). Source: P0-07.
- [ ] **Run the P1-01 site e2e (`e2e/site.spec.ts`) and the P1-19 i18n e2e (`e2e/i18n.spec.ts`) in Firefox and WebKit**, including the CSP and Trusted Types checks and the pseudo-locale overflow checks. Only Chromium was available locally. Source: P1-01, P1-19.
- [ ] **Check localised 404 pages on Cloudflare Pages.** P1-19 writes `/{locale}/404.html` and assumes Pages serves the nearest `404.html` up the directory tree (from the Pages docs as remembered, **Inferred**); `apps/web/scripts/serve.ts` mimics that locally. On a preview deploy, `/es/no-such-page/` should return 404 with `lang="es"`. Source: P1-19.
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
- [ ] **PDFium: reduce the 300 DPI pixel hand-off cost.** Rasterising is fast, but copying the bitmap out of the WASM heap row by row makes PDFium slower than pdf.js end to end at 300 DPI (ADR-0002 row 2). Source: P0-03 §2.
- [ ] **PDFium text layer: test accessibility with a screen reader** before release (ADR-0002 open question 3). Belongs to P1-17.
- [ ] **pdf-lib: handle what it drops** — outlines and the AcroForm field dictionary on merge, encryption on save. Source: P0-03 spike (b).
- [ ] **OCR: add orientation detection (OSD) and layout analysis.** Rotated pages fail (CER 0.86–0.92) and two-column reading order scores 0.63. Source: P0-03 spike (e).
- [ ] **DjVu: spike `djvu-rs`** (MIT) for fidelity and check it isn't derived from DjVuLibre (GPL). Belongs to P15-16. Source: P0-02.
- [ ] **Engine roles without a contract suite yet.** `ocr`, `converter` and `codec` in `packages/engine-api` are provisional shapes with no contract tests; `FormEngine`, `ContentEditor` and `Optimizer` from architecture §4.2 are not defined yet. Each needs its interface confirmed and a contract suite when its first adapter lands. The suite also runs in Node only (it reads the corpus with `node:fs`), so adapters are not contract-tested inside a browser worker. Source: P1-09.
- [ ] **Storage: OPFS writes in Safari without `createWritable`.** On the main thread `openBlobStore()` falls back to memory there; a worker can write with a sync access handle (`OpfsBlobStore` already does). Route main-thread writes through a storage worker once P1-08 provides workers (the worker URL needs a Trusted Types policy). Source: P1-06.
- [ ] **XPS/OXPS: no permissive parser found** (libgxps is LGPL). Needs a decision or our own parser for P15-17. Source: P0-02.

## 4. Benchmark corpus gaps

- [ ] **Check the PDF/A and PDF/UA files with veraPDF.** They only claim conformance today. Source: P0-07, bench/README.md.
- [ ] **Add HEIC, AVIF and JPEG XL inputs.** Source: P0-07.
- [ ] **Enable the SSIM-based bench tasks** once a renderer adapter exists. Source: P0-07.

## 5. Open questions from the ADRs (each assigned to a later ticket)

- [ ] **Arithmetic subset for form calculations** (field references, `+ - * /`). Decide in P6-05. ADR-0006 §6 question 2.
- [ ] **Scope of the CI grep for font names** (source code only, not docs or the licences page). ADR-0007 §6. Decide in P1-28.
- [ ] **The root `/` redirect and crawlers** on a static host. ADR-0008 §6 question 3.

## 6. Small clean-ups

- [ ] **Type-check `.astro` files.** `astro check` (`@astrojs/check` 0.9.12) failed in the cloud container because `@emnapi/core`, a dependency of its WASM compiler, was in the lockfile but never installed; `pnpm typecheck` runs `astro sync && tsc` instead, which checks `.ts`/`.tsx` only. Since P1-19, ESLint lints `.astro` files (`eslint-plugin-astro`, including the no-literal-string rule) but without type-aware rules; Prettier still skips them (no plugin). Source: P1-01, P1-19.
- [ ] **Replace the P1-01 placeholders**: `styles/placeholder-tokens.css` (P1-26), `placeholder-content.ts` (P1-31), the root `/` page and `<head>` metadata (P1-29). Each is marked with its `TODO(P1-xx)`. Source: P1-01.
- [ ] **robots.txt disallow for the app routes** (`/{locale}/workspace/` etc.). The pages already send `noindex` by meta tag and header. Belongs to P1-29. Source: P1-01.
- [ ] **Add the `/dev/tokens` page and wire the tokens into the app** once P1-01 lands: import `tokens.css` and `theme.css` after `tailwindcss` in the app's CSS entry, run `pnpm tokens:build` before `dev` and `build`, and render every token live on `/dev/tokens` (`noindex`). The fixture `packages/tokens/test/fixtures/app.html` shows the wiring. Source: P1-26.
- [ ] **Turborepo warns "no output files found for task @anypdf/tokens#build"**: the root `turbo.json` declares `dist/**` but the token build writes `packages/tokens/build/`. Add a package-level `turbo.json` with the right `outputs` so the build is cached. Harmless today (the build output is committed). Source: found on merge of P1-26, 2026-12-14.
- [ ] **`output.*` tokens** for user-content defaults (annotation, watermark and text colours, output fonts; design.md §2.5–2.6) don't exist yet. Add them with the first tool that needs one; the P1-28 hue test must exempt them. Source: P1-26.
- [ ] **CI zero cross-origin request guard** (TODO in `ci.yml`). Lands with P1-05.
- [ ] **P1-04: name the Workbox precache with the `anypdf-precache` prefix** (`PRECACHE_PREFIX` in `packages/storage`), or clear-all deletes it by default. Under the production CSP, `navigator.serviceWorker.register()` needs a `TrustedScriptURL`, so P1-04 also needs a Trusted Types policy for it. Call `requestPersistenceOnInstall()` at start-up. Source: P1-06 (verified in Chromium, `e2e/storage.spec.ts`).
- [ ] **Confirm the `es` and `de` slugs for Merge PDF** (`unir-pdf`, `pdf-zusammenfuegen`). P1-19 took them from ADR-0008's examples so the switcher could be tested across different slugs; P1-33's keyword briefs should confirm or change them (no redirect needed before launch). Source: P1-19.
- [ ] **Language preference.** The switcher is plain links and saves nothing. Saving the choice for the root `/` redirect ("saved preference", ADR-0008 §3 point 4) belongs with Settings → Language (design.md §4.7, "Follow browser") and P1-29's root page; no `tasks.md` row names it yet. Source: P1-19.
- [ ] **Direction-aware icons.** design.md §9 says arrows and chevrons flip in RTL; there are no icons yet. Add the flip (e.g. `:dir(rtl)` on a `directional` icon class) with the first icon set in P1-03. Source: P1-19.
- [ ] **Tune the quota warning thresholds** (low below 1 GiB free or 80 % used, critical below 200 MiB or 95 %). First guesses, **inferred**. Source: P1-06, `packages/storage/src/quota.ts`.
