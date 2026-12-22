# AnyPDF: Development Guide

as_of: 2026-12-09 · Related: [architecture.md](architecture.md), [phase.md](phase.md), [tasks.md](tasks.md), [memory.md](memory.md)

## 1. Ground rules
1. **Read [memory.md](memory.md) before starting a task.** Add to it when you learn something (§9).
2. **Each task links to a task ID** from [tasks.md](tasks.md) (e.g. `P2-05`). The branch name, commit message and PR title include that ID.
3. **No code copied from AGPL or GPL projects** (PDFCraft is AGPL-3.0). Study behaviour and write our own code. Every new dependency must pass the licence policy (§6).
4. **No network calls in product code.** Anything that needs `fetch` must go to the same origin and load a pack. The lint rule `no-restricted-globals: fetch` is enforced outside `packages/storage/packs`.
5. **No real user data in the repo, tests, fixtures, logs or screenshots.** The benchmark corpus is public-domain or synthetic only. In particular, never commit documents containing personal or health information.
6. **No hard-coded visual values.** Colours, font families, font sizes, weights, line heights, spacing, radius, borders, shadows, durations, z-index and breakpoints come **only** from `packages/tokens` (§4.1). The UI is monochrome.
7. **No hard-coded user-visible strings.** Every string goes through i18n (§4.2).
8. **Every public page is SEO-complete** before it ships (§4.3).
9. **A tool is done only when it meets the Definition of Done (§7).**

## 2. Prerequisites
| Tool | Version |
|---|---|
| Node.js | 22 LTS (≥ 22.23.4, required by Astro 7; ESLint 10 needs ≥ 22.13) |
| pnpm | 10.x, pinned through `packageManager` in `package.json` (`corepack enable`) |
| TypeScript | 6.0.x (pinned). **Not 7.x yet**: typescript-eslint 8 supports TypeScript < 6.1 |
| Emscripten SDK | Pinned by Docker image digest in `toolchains` of [`wasm/manifest.json`](wasm/manifest.json) (7.0.4; 4.0.10 for LibreOffice). Only needed locally for `pnpm wasm:build --local`; the normal build runs in Docker |
| Docker | For `pnpm wasm:build` (reproducible WASM builds, [wasm/README.md](wasm/README.md)), `pnpm test:e2e:docker` / `pnpm test:e2e:snapshots` (Chromium e2e and screenshot baselines in the pinned Playwright image, [e2e/README.md](e2e/README.md)) and the veraPDF/qpdf CLI in the benchmark. Not needed for `pnpm wasm:fetch` |
| Java 17 | Only for running veraPDF in the benchmark |
| Python 3 + fontTools | Only for `pnpm fonts:build` / `fonts:check` (regenerating the self-hosted font files): `pip install -r packages/tokens/fonts/requirements.txt` (fontTools 4.61.1, brotli 1.2.1, uharfbuzz 0.57.0 for the fallback metrics, pinned so the output is byte-identical) |
| Playwright browsers | `pnpm exec playwright install --with-deps` |

## 3. Getting started
```bash
git clone <repo-url> anypdf && cd anypdf
corepack enable
pnpm install
pnpm wasm:fetch          # prebuilt WASM engines from our GitHub releases, sha256-checked, into wasm/dist/
pnpm dev                 # tokens:build, then Astro dev server on http://localhost:4321 with the production security headers
```
Useful scripts:
| Script | What it does |
|---|---|
| `pnpm dev` | Builds tokens, then starts the Astro dev server (HMR). Token JSON changes rebuild automatically. Sends the headers in `apps/web/public/_headers`; the CSP differs only by the dev relaxations in `apps/web/scripts/lib/dev-headers.ts` (`style-src 'unsafe-inline'` for Vite's hot CSS, per-response script hashes), which can't reach a build |
| `pnpm build` | `tokens:build` → `i18n:check` → `astro build` → `apps/web/dist` (all locales pre-rendered, sitemaps, OG images, pack manifests) |
| `pnpm tokens:build` | Style Dictionary: `packages/tokens/src` → CSS variables, Tailwind theme, TS constants, `@font-face` (`fonts.css`, from the font manifest) |
| `pnpm fonts:build` / `pnpm fonts:check` | Regenerate the self-hosted font files from `packages/tokens/fonts/manifest.json` (Python 3 + the pinned fontTools in `packages/tokens/fonts/requirements.txt`), then the tokens / rebuild them in a temporary folder and compare byte for byte ([packages/tokens/README.md](packages/tokens/README.md#fonts)) |
| `pnpm i18n:check` | Missing or unused keys, ICU syntax, placeholder parity across locales, slug uniqueness |
| `pnpm seo:check` | Offline crawl of `dist/`: titles and descriptions (unique, lengths), canonicals, hreflang reciprocity, JSON-LD validity, orphan pages, broken links, `noindex` on app routes |
| `pnpm lhci` | Lighthouse CI on page templates (LTR, RTL, CJK) against the SEO and performance budgets |
| `pnpm preview` | Serve `apps/web/dist` on `http://127.0.0.1:4321/` with the headers from `dist/_headers` (`apps/web/scripts/serve.ts`) |
| `pnpm test` | Vitest unit tests (all packages) |
| `pnpm test:e2e` | Playwright on Chromium, Firefox and WebKit, against the built site served by `pnpm preview` (Playwright builds and starts it; `E2E_SKIP_BUILD=1` reuses a build) |
| `pnpm bench` | Benchmark harness on the corpus, writing `bench/results/<date>.json` and an HTML report |
| `pnpm bench:corpus` / `pnpm bench:fonts` | Rebuild the synthetic benchmark corpus and its manifest (`--large` adds the on-demand large files) / fetch the sha256-locked Noto fonts it embeds. See `bench/README.md` |
| `pnpm lint` / `pnpm typecheck` | ESLint (flat config) / `tsc -b` |
| `pnpm run licenses` | Licence scan against the policy (P0-02). Always with `run`: bare `pnpm licenses` is pnpm's built-in command, not this script |
| `pnpm size` | Size-budget check of `apps/web/dist` against §10 (`apps/web/scripts/size.ts`); run after `pnpm build` |
| `pnpm wasm:fetch [engine…]` | Download the published WASM artifacts listed in `wasm/manifest.json`, check every chunk and file by sha256, and put them in `wasm/dist/` ([wasm/README.md](wasm/README.md)) |
| `pnpm wasm:build [engine…]` | Build WASM engines from pinned sources in the pinned emsdk Docker image (`--local` for a local emsdk), cached by input hash, then run each engine's smoke test. `--record` prepares a release |
| `pnpm new:tool` | Scaffold a framework tool (§5): `pnpm new:tool --id ORG-07 --slug rotate-by-any-angle --engine pdf-lib`, `pnpm new:tool ORG-07 rotate-by-any-angle`, or no arguments to be asked in the terminal. `--name` and `--suffix` override the PRD name and the output-name suffix; `--dry-run` lists the files without writing |
| `pnpm new:tool:check` | The scaffolder's acceptance check (CI, `quality` job): generates a tool into the working tree, runs Prettier, ESLint, the token guard, `i18n:check`, the typecheck, its unit test and Playwright's loading of its spec on it (`--build` adds `pnpm build` and checks the draft got no page or link), then removes it and restores the edited files |

## 4. Repository conventions
- Layout as in [architecture.md §5](architecture.md#5-application-modules-monorepo-layout).
- **TypeScript strict**, with `noUncheckedIndexedAccess` and no `any` (use `unknown` and narrow it).
- Formatting with Prettier. Imports ordered by lint.
- File names in `kebab-case`. React components in `PascalCase.tsx`.
- **Branches**: `feat/P2-05-split-by-size`, `fix/<task>-<short>`, `chore/...`.
- **Commits**: Conventional Commits with the task ID, e.g. `feat(split): add split by file size [P2-05]`.
- **PRs**: one task per PR where possible. The template includes a checklist covering DoD, screenshots, a benchmark delta (if quality-relevant) and a memory.md update (yes/no).
- **ADRs** for any significant decision: `docs/adr/NNNN-title.md` (context, decision, consequences).

### 4.1 Design tokens: how to style anything
- **Where values live:** `packages/tokens/src/` (primitive → semantic → component, plus themes and locale overrides). See design.md §2.
- **How to use them:**
  - In markup: Tailwind utilities generated from tokens (`bg-surface`, `text-text-muted`, `font-heading`, `text-h1`, `p-4`, `rounded-md`). Colour utilities use the semantic role name after `color.` ([packages/tokens/README.md](packages/tokens/README.md)).
  - In CSS: `var(--color-text)`, `var(--font-heading)`, `var(--text-h1-size)`.
  - In TS, canvas or OG-image code: `cssVar('color.text')` or the constants in `@anypdf/tokens`.
- **Components use semantic or component tokens, never primitives** (`color.text`, not `gray.950`).
- **Need a value that doesn't exist?** Add a token in the right tier (in a PR labelled `design-tokens`). Don't write a literal.
- **Changing a font, colour or size globally:** edit one token, run `pnpm tokens:build` (commit `packages/tokens/build/` with it), and check `/dev/tokens` and `/dev/ui`. Example: changing the heading font means editing `font.family.serif` and replacing the files in `packages/tokens/fonts/`.
- **Enforced by** (P1-28; each guard has a failing fixture, [packages/lint-rules/README.md](packages/lint-rules/README.md)):
  | Guard | Blocks |
  |---|---|
  | Stylelint `scale-unlimited/declaration-strict-value` + `anypdf/token-only` | Literal colours, font families, font sizes and weights, line heights, letter spacing, spacing, radius, border widths, shadows, durations, easings and z-index in CSS (shorthands, lists, `var()` fallbacks and `calc()` included); `var()` of anything that isn't a token; the colour and type primitives (`--color-gray-*`, `--font-size-*`…) |
  | ESLint `anypdf/no-raw-design-values` | Hex, rgb, hsl, oklch and other colour literals, px/rem strings in `style` and `el.style`, known font-family names, and raw-number utilities (`z-10`, `duration-150`) in TS/TSX/Astro |
  | ESLint `anypdf/token-only` | `var(--x)` strings naming no token or a primitive, `cssVar('color.gray.500')` |
  | ESLint `anypdf/no-physical-css` | Physical left/right utilities and physical properties set from script |
  | ESLint `tailwindcss/no-arbitrary-value` | `text-[14px]`, `bg-[#000]`, `font-['X']` |
  | Tailwind config | Default palette, fonts and sizes reset (`--*: initial`), so only token utilities exist |
  | CI grep (`pnpm lint:tokens`, part of `pnpm lint`) | `Playfair`, `Instrument`, any font name the tokens define, or colour literals in shipped source (`apps/*/src`, `packages/*/src`) outside `packages/tokens/` (scope: ADR-0007 §6 question 1) |
  | CI contrast test | Every semantic text/background pair in light and dark (≥ 4.5:1 body, ≥ 3:1 large/UI) |
  | CI hue check | Every UI colour token resolves to a neutral grey (chroma ≈ 0). User-content tokens (`output.*`) are exempt |
- **Primitives:** colour primitives (grey ramp, alpha) and type primitives (family, size, line height, letter spacing) are lint errors outside `packages/tokens`; the spacing, radius, border-width, weight, duration, easing, z-index and size scales are the utility scales and may be used directly. Structural literals (`0`, `100%`, `1fr`, angles, `repeat(3, …)`, sizes outside the design properties) are allowed.
- **Monochrome:** UI states are conveyed by icon, label, weight, border style and pattern, never by hue (design.md §2.5).

### 4.2 i18n rules
- All user-visible text goes through `getT(locale.code)` from `@anypdf/i18n/catalogues` (Astro) or `useT(i18n)` in islands, where the page passes `islandMessages(locale.code, [namespaces])` as the `i18n` prop. ESLint `i18next/no-literal-string` (JSX text) and a rule for user-visible attributes (`alt`, `title`, `aria-label`, `placeholder`…) are errors in `.tsx` and `.astro` files under `apps/*/src` and `packages/ui`. Details: [packages/i18n/README.md](packages/i18n/README.md).
- Keys are `{namespace}.{path}` (`common.nav.home`, `tools.page.faq`), typed from the English catalogue in `packages/i18n/locales/en/`. Messages use ICU syntax for plurals, selects and numbers. Never concatenate translated strings.
- Use `Intl.NumberFormat`, `Intl.DateTimeFormat`, `Intl.PluralRules` and `Intl.ListFormat` through `@anypdf/i18n` helpers. File sizes use the `formatBytes(locale)` helper.
- **Logical CSS only** (`ms-*`, `me-*`, `ps-*`, `start-*`). Physical left/right utilities fail ESLint; physical properties and `left`/`right` values fail Stylelint.
- New strings: add the EN key and run `pnpm i18n:check`. Other locales are filled by Claude through the translation workflow (PRD §6.5): glossary, a separate review pass, back-translation of key strings, then automated checks. Missing keys fail `i18n:check` for locales marked `"translation": "complete"` in `locales.json`; `pending` locales fall back to English with a warning (all non-English v1.0 locales until P12-01).
- SEO copy (titles, descriptions, FAQ) lives in content collections per locale (`apps/web/src/content/`, P1-31), and is written for that language's search terms.
- Test with the pseudo-locales `en-XA` (long text) and `ar-XB` (RTL) before opening a PR that touches UI. Build them with `ANYPDF_PSEUDO_LOCALES=1 pnpm build` (the e2e build does this; production never does), then open `/en-xa/` and `/ar-xb/`. `e2e/i18n.spec.ts` checks every page in both for overflow.

### 4.3 SEO rules for public pages
- Each page uses `BaseLayout` with a `route` and a typed `seo` prop (`apps/web/src/site/seo.ts`): `title`, `description`, `jsonLd[]` (builders in `src/site/jsonld.ts`), `ogImage` (P1-30) and `ogType`; app, developer and error pages set `noindex: true`. The canonical URL and the hreflang cluster (every public locale plus `x-default`) are generated from the route, never written by hand. You can't build a page without it: `pnpm build` validates canonicals, reciprocal hreflang and JSON-LD on every page (`apps/web/scripts/seo.ts`) and fails on any problem.
- The site origin is one value, `SITE_ORIGIN` in `apps/web/src/site/site-config.ts` (a placeholder until D-03).
- One H1 per page. No skipped heading levels. Visible content must match the structured data (FAQ, HowTo).
- Minimum content per tool page per locale: lead, 3-step how-to, features, tips, 4–6 FAQs, related tools, privacy note (≥ 300 words, unique).
- Images have localised `alt` text and explicit `width`/`height`. No layout shift.
- App-only routes (`/workspace`, `/viewer`, `/workflows`, `/settings`) are `noindex` and disallowed in `robots.txt`.
- Renaming a slug requires an entry in `packages/i18n/redirects.json`, which the build turns into `_redirects` (never edit that file). `pnpm seo:check` (P1-32) fails without one.
- No analytics or third-party scripts, ever (privacy). Search Console is verified by DNS.

## 5. Adding a tool (the standard recipe)
1. `pnpm new:tool --id ORG-02 --slug split-pdf --engine pdf-lib` (P1-24, `tools-cli/src/new-tool/`) creates:
   ```
   apps/web/src/tools/split-pdf/
     manifest.ts      # defineTool: id, category and priority (from PRD §5), inputs/outputs, zod/mini options, preserves/drops, capabilities
     run.ts           # defineToolRun(manifest, async (ctx, inputs, options) => outputs), executed in the tools worker; the stub copies each input
     run.test.ts      # unit tests on corpus files (helpers in apps/web/src/tools/testing.ts)
   apps/web/src/content/tools/en/ORG-02.yaml   # page copy placeholders, with draft: true
   e2e/tool-split-pdf.spec.ts                  # skipped while the content entry is a draft
   ```
   It also lists the manifest in `apps/web/src/tools/manifests.ts`, the run module in `modules.ts`, adds the strings under `tools.<id>` in `packages/i18n/locales/en/tools.json` and the slug in `packages/i18n/slugs/en.json` ([packages/tool-kit/README.md](packages/tool-kit/README.md)). Every placeholder says `TODO(<ID>)`. It refuses an ID that isn't a tool in PRD §5 (`ORG|EDT|CTP|CFP|OPT|SEC|VIEW|AI|AUTO-NN`) or that already has a manifest, strings, a slug or a content entry, a slug that any locale uses or that is a reserved segment, and an engine the tools worker doesn't register (today only `pdf-lib`). A custom options UI (`Options.tsx`) is written by hand when the generated form can't express the options.
   While the content entry has `draft: true`, the build gives the tool no page in any locale, and no tool page lists it as related or under "Continue with…" (`apps/web/src/site/content.ts`). Delete the line once the copy (step 7) and the run are real.
2. Implement `run.ts` **only through the engine interfaces** (`ctx.role('assembler')` and so on). Never import a WASM package directly.
3. Declare `preserves` honestly. Tests assert each declared flag (for example, outline count before = after).
4. Add fixtures from `bench/corpus` (by reference, not by copying) and edge cases: encrypted, damaged, 0-page, 1-page, 1,000-page, rotated pages, mixed page sizes, forms, RTL text.
5. Add a Playwright e2e test: load the fixture → set options → run → check the output (page count and `qpdf --check` through the WASM build).
6. Add the locale strings and run `pnpm i18n:check`. Add the localised slug in `packages/i18n/slugs/{locale}.json`.
7. Write the SEO content in `apps/web/src/content/tools/{locale}/{TOOL-ID}.yaml` (schema in `apps/web/src/site/content-schema.ts`, at least 300 words; [apps/web/src/content/README.md](apps/web/src/content/README.md)), delete `draft: true`, and run `pnpm build`.
8. Style only with token utilities. Lint must pass with zero overrides.
9. Update [tasks.md](tasks.md) and, if you learned something, [memory.md](memory.md).

## 6. Dependency and licence policy
Decided in [ADR-0003](docs/adr/0003-licence-and-engine-policy.md) (D-01, 2026-12-09): AnyPDF's own code is **Apache-2.0**, and we ship only permissive, MPL-2.0 and LGPL components. Serving JS, WASM, fonts or models to a browser counts as distribution, so every rule below applies to everything we serve, including lazy packs.

| Allowed freely | Allowed with care | Needs a new ADR | Never in anything served to users |
|---|---|---|---|
| MIT, BSD-2/3, Apache-2.0, ISC, Zlib, CC0, Unicode, FTL (with its credit) | MPL-2.0 (file-level copyleft: keep it a separate module, publish our changes to those files, offer the source; e.g. LibreOffice, Bergamot); LGPL-3.0 (separately loaded, replaceable WASM module only, with a source offer; e.g. libheif); OFL-1.1 fonts (notices; check Reserved Font Names before subsetting); AI models under Apache/MIT/BSD/CC0/CC-BY-4.0 | Commercial licences (e.g. MuPDF, Ghostscript, as a separate optional pack); AI models under OpenRAIL or vendor licences (Llama, Gemma and similar), with restrictions shown before download | AGPL-3.0, GPL-2.0/3.0 (MuPDF, PyMuPDF, Ghostscript, cpdf, djvulibre and DjVu.js, pdf2docx through PyMuPDF; GPL font files inside allowed packages, e.g. pdf.js's Liberation 1.x); SSPL, BUSL, Commons Clause and other source-available licences; non-commercial or research-only licences; unknown or no licence; anything with telemetry or online activation; **any PDFCraft code or asset** |

- GPL/AGPL tools may run **in CI or local development only** (e.g. veraPDF), never vendored into `apps/` or `packages/` and never served.
- `pnpm run licenses` checks installed production dependencies against [`tools-cli/licence-policy.json`](tools-cli/licence-policy.json) and fails on anything forbidden, unknown, needing an ADR, or with-care but not listed in `approvedWithCare`. (`pnpm licenses` without `run` is pnpm's own report, not the gate.) It reads `license` fields only: bundled notices a package omits are listed in the [engine licence register](docs/licences/engine-licence-register.md) and must be added to the pack manifest by hand.
- Every WASM, font or model pack lists its licence (SPDX), copyright, source URL and commit, sha256 and notice file in its pack `manifest.json`, plus `sourceOffer` for MPL/LGPL and `useRestrictions`/`attribution` for models. The third-party licences page and `/third-party-licenses.txt` are generated from these (ADR-0003 §7).
- Every engine licence in this table and in ADR-0003 was verified at its pinned version in P0-02 (2026-12-09); the evidence is in the [engine licence register](docs/licences/engine-licence-register.md). Re-check a row whenever its pinned version changes.

## 7. Definition of Done (per tool or feature)
- [ ] Meets the PRD requirements for its ID, including the common requirements R-C1..R-C12.
- [ ] Runs in a worker, cancellable, reports progress, UI responsive (no main-thread task over 50 ms during the job).
- [ ] Works in batch mode and as a workflow step (if `batchable` / `workflowable`).
- [ ] Unit tests (≥ 80% line coverage for `run.ts`) and an e2e happy path, both green on Chromium, Firefox and WebKit.
- [ ] Every PDF output passes `qpdf --check`. Lossless tools have a pixel-diff test.
- [ ] `preserves` flags asserted in tests.
- [ ] Benchmark entry added (if quality-relevant) with no regression compared with the last release.
- [ ] Accessibility: axe clean, keyboard path tested, labels translated.
- [ ] Error states mapped to friendly messages.
- [ ] No literal visual values. Token lint passes, and the UI was checked in light, dark, RTL and the long-text pseudo-locale.
- [ ] No literal strings. EN strings present, launch-locale translations present or queued (build blocks release without them), localised slugs added.
- [ ] SEO content written for every launch locale. `pnpm seo:check` is clean, and Lighthouse SEO = 100 / Performance ≥ 95 on the tool page.
- [ ] Bundle budget respected (engine loaded lazily if over 100 KB).
- [ ] tasks.md updated, and memory.md updated if anything was learned.

## 8. Testing strategy
| Level | Tool | Scope |
|---|---|---|
| Unit | Vitest (+ fake-indexeddb, OPFS mock) | Pure logic: range parsing, layout algorithms, plan builders, zod schemas |
| Engine contract | Vitest in a browser (`@vitest/browser` with Playwright) | The same suite for every engine adapter implementing a capability |
| Property-based | fast-check | Range parser, merge/split round-trips (split then merge = original page content) |
| E2E | Playwright | Each tool's happy path, offline mode, install, share target, file handler |
| Visual regression | Playwright screenshots | UI components (light, dark, RTL) and output page renders (pixel diff) |
| Benchmark | `bench/` harness (Node + headless Chromium) | Compression ratio and SSIM, OCR CER, DOCX fidelity, table F1, veraPDF pass rate, redaction leakage, timings |
| Fuzz | Corpus mutator (nightly) | open/render/process must not hang (time limit) or crash the tab |
| Design tokens | Stylelint, ESLint, CI grep, contrast and hue tests | No literal visual values. Contrast in both themes. UI stays monochrome |
| i18n | `i18n:check` + pseudo-locale visual tests | Missing keys, ICU errors, overflow, RTL mirroring |
| SEO | `seo:check` (offline crawler) + Lighthouse CI + JSON-LD validation | Metadata, hreflang, sitemaps, structured data, CWV budgets |
| Security | Zero cross-origin requests guard: every e2e test imports `test` from `e2e/fixtures.ts` (ESLint enforces it), which records every request of the test's browser context (pages, workers, WebSockets, and service workers in Chromium) and fails the test on any origin outside `allowedOrigins` (default: the app's). `e2e/origin-guard.spec.ts` proves it fails. `postbuild.ts` refuses a CSP with `'unsafe-inline'`, schemes or wildcards; `e2e/dev-headers.spec.ts` checks the dev server's headers | Release blocker |

### Benchmark corpus rules
- Public-domain or permissively licensed documents, or ones we generate ourselves. Each file has a provenance entry in `bench/corpus/manifest.json` (source, licence, purpose).
- **No real personal data, PHI, customer documents or competitor outputs from private files.**
- Large files are stored with Git LFS or fetched by a script with a checksum.

## 9. memory.md protocol
- **Before starting**: skim memory.md, especially the entries tagged for the area you're touching.
- **When to add an entry**: a bug that took more than 30 minutes, a browser quirk, a spec subtlety, a performance trap, a decision and the reason for it, or an approach that failed.
- **Format**: one entry per learning, using the template in memory.md. Keep it short and factual, and link the PR or task.
- Never put secrets, personal data or file contents in memory.md.

## 10. Performance practices
- No PDF parsing on the main thread. Use `OffscreenCanvas` in workers for rendering.
- Transfer `ArrayBuffer`s; don't clone them. Free WASM memory explicitly (`close()`/`destroy()`), and close `ImageBitmap`s.
- Virtualise any list with more than 100 items. Render thumbnails at low resolution first, then refine.
- Use streaming ZIP (fflate) for large outputs. Write to OPFS instead of building large Blobs in memory.
- Budgets (CI-enforced): **0 KB of JS required to render the content of public pages** (public pages load no script file; they carry only two inline scripts, each ≤ 1 KiB gzip: the theme boot script, which sets the theme before first paint (P1-02), and the service worker registration, which runs after `load` (P1-04). Content renders without either). Tool island ≤ 150 KB gzip before engines load (`/dev/` pages are not counted). App routes ≤ 350 KB gzip. Precache ≤ 6 MB: `pnpm size` sums the files the service worker precaches (`apps/web/scripts/lib/precache.ts`, ADR-0009) plus `sw.js`. Only the Latin font slices are precached; other scripts' fonts are cached on first use, so they don't count. Fonts: ≤ 2 preloaded WOFF2 files per page, ≤ 60 KB each (Latin subset).

## 11. Browser support and quirks
- Run e2e on all three engines for every PR. Do a manual iOS Safari pass at every phase exit.
- Use feature detection, never user-agent sniffing: `showSaveFilePicker`, `launchQueue`, `navigator.gpu`, `crossOriginIsolated`, OPFS `createSyncAccessHandle`.
- Record any quirk you find in memory.md under the `browser` tag.

## 12. Release process
1. Freeze `main` → release branch `release/vX.Y`.
2. Full benchmark run and comparison with the previous release (a regression above the tolerance blocks the release).
3. Licence notices regenerated, and SBOM (CycloneDX) generated.
4. Manual QA checklist (install, offline, update path, all P0 tools on Chrome, Firefox, Safari and Android).
5. Tag `vX.Y.Z`, deploy to preview, smoke test, promote to production.
6. Changelog and release notes (user-facing, plain language).

## 13. Git identity
- AnyPDF is a personal project. **Never commit with a work identity (`@neolytix.com`).** Set a repo-local identity in every clone:
  ```bash
  git config --local user.name  "<your name>"
  git config --local user.email "<id>+<username>@users.noreply.github.com"   # from GitHub → Settings → Emails
  ```
- Claude's cloud sessions commit as `Claude <noreply@anthropic.com>` (repo-local config), with session attribution in the commit message.

## 14. Environment and secrets
- The app has no runtime secrets, because there is no backend.
- CI secrets (deploy tokens) live only in the CI secret store. They are never committed and never printed in logs.

## 15. Continuous integration
`.github/workflows/ci.yml` (P0-06) runs on every push to any branch and on every pull request to `main`. A newer push to the same ref cancels the run in progress. The workflow has read-only repository permissions, every third-party action is pinned to a full commit SHA (version in a comment next to it), and each job has a timeout. All jobs share `.github/actions/setup`: Node from `.node-version`, `corepack enable` (pnpm from `packageManager`), a pnpm store cache keyed on `pnpm-lock.yaml`, then `pnpm install --frozen-lockfile`.

| Job | What it runs | Reproduce locally |
|---|---|---|
| `quality` | `pnpm format:check`, `pnpm lint`, `pnpm i18n:check`, `pnpm typecheck`, `pnpm test`, then `pnpm new:tool:check --build` (P1-24: a generated tool must pass all of these and build without publishing its draft page) | The same commands (`pnpm format:check && pnpm check && pnpm new:tool:check --build`) |
| `e2e-chromium` ("E2E (chromium)") | Runs in the official Playwright image pinned in `e2e/docker/image.json` (by tag and digest; the tag matches `@playwright/test`, checked by `tools-cli/src/e2e-image.test.ts`), so screenshots match the baselines made in the same image. `PW_BROWSERS=chromium pnpm test:e2e --trace off`, with the same re-run traces and report artifact as `e2e` | `CI=true pnpm test:e2e:docker` (Docker). Regenerate baselines with `pnpm test:e2e:snapshots` ([e2e/README.md](e2e/README.md)) |
| `e2e` (matrix: `firefox`, `webkit`) | `pnpm exec playwright install --with-deps <browser>`, then `PW_BROWSERS=<browser> pnpm test:e2e --trace off`. A manual re-run (attempt 2 or later) uses `--trace retain-on-failure` instead. On failure, `playwright-report/` and `test-results/` are uploaded as the artifact `playwright-report-<browser>-attempt-<n>` (kept 14 days) | `CI=true PW_BROWSERS=chromium pnpm test:e2e --trace off` (with `CI=true` you get the CI retries and the HTML report). Open a report with `pnpm exec playwright show-report` |
| `licences` | `pnpm run --if-present licenses` (ADR-0003 §7). Passes without doing anything until P0-02 adds the script and policy file | `pnpm run --if-present licenses` |
| `build` | `pnpm build` (Astro, then the post-build step: CSP hashes and `sw.js`), then `pnpm size` (§10 budgets) | `pnpm build && pnpm size` |
| `engine-wasm` | Pulls the pinned emsdk image (with retries), `pnpm wasm:build qpdf` in Docker, then `ANYPDF_REQUIRE_WASM=1 pnpm exec vitest run --project engine-qpdf`: the qpdf adapter's contract and corpus tests, which skip in `quality` because the binary isn't committed (P1-12) | `pnpm wasm:build qpdf && ANYPDF_REQUIRE_WASM=1 pnpm exec vitest run --project engine-qpdf` |
| `identity` | `.github/scripts/check-commit-identity.sh <base> <head>`: fails if any commit in the push or PR range has an author or committer email ending in `@neolytix.com` (§13) | `.github/scripts/check-commit-identity.sh origin/main HEAD` before pushing |

**Not yet in CI** (commented TODO blocks at the end of `ci.yml`):
- Cloudflare Pages preview deploy: after the owner connects the repo to Pages. Pages' Git integration builds previews without any CI token (docs/deploy/cloudflare-pages.md §3); a CI deploy would need a `CLOUDFLARE_API_TOKEN` in the Actions secret store.

**Nightly benchmark** (P0-07): `.github/workflows/bench.yml` runs daily at 03:17 UTC and on manual dispatch. It fetches the corpus fonts, rebuilds the corpus without Chromium (large files included), fails if any committed corpus file or the manifest changed (`git diff --exit-code -- bench/corpus`), runs `pnpm bench`, and uploads `bench/results/` as the artifact `bench-results-<run id>` (kept 30 days). Reproduce locally with `pnpm bench:fonts && pnpm bench:corpus --large --no-browser && git diff --stat -- bench/corpus && pnpm bench`.

Checking the workflow itself: `actionlint` (with `shellcheck` installed, it also checks the `run:` scripts), and `pnpm format:check` covers the YAML.
