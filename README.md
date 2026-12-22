# AnyPDF

AnyPDF is a PDF toolkit that runs **entirely on your device**. It is a Progressive Web App (PWA): you load it once from a static host, can install it, and it works offline from then on. **No file is ever uploaded** and no server processes anything. A strict Content-Security-Policy (`connect-src 'self'`) enforces this in the browser. See [PRD §1](PRD.md#1-summary) for what "fully local" allows and forbids.

The goal is to match the tool range of the leading PDF websites and beat them on output quality: compression, OCR, conversions, redaction and editing fidelity.

## Status

**Phase 0 (Foundations & decisions) is complete. Phase 1 (Platform core) is in progress.** The PDF viewer works (P1-17) and files come in by drag and drop, paste, the file pickers, "Open with" and the share sheet (P1-16), but there is no usable app yet otherwise: the site shell builds (P1-01) with the i18n framework (P1-19), with SEO metadata generated for every page (P1-29), English page content from content collections for the tools that exist so far (P1-31), and the tool framework (P1-13) with two sample tools, Merge PDF and Rotate PDF; but most tools and the translations are still placeholders (every locale shows English until P12-01), and the production domain is not chosen yet (D-03), so absolute URLs use the placeholder `https://anypdf.invalid`. Progress is tracked in [tasks.md](tasks.md), and loose ends from finished work are in [still-open.md](still-open.md).

What exists so far:

- Planning documents and architecture decision records (below).
- The monorepo scaffold: pnpm, Turborepo, TypeScript, ESLint, Stylelint, Prettier, Vitest, Playwright, and CI on GitHub Actions.
- A licence register and a licence gate for every engine, font and dependency.
- Engine spikes with measured results: PDFium is the primary engine ([ADR-0002](docs/adr/0002-pdfium-primary-engine-pdfjs-text-layer.md)), plus qpdf, pdf-lib, tesseract.js, image codecs and a GPL-free LibreOffice build.
- A reproducible WASM build pipeline for the engines.
- A benchmark corpus of 207 synthetic files and a benchmark harness.
- A placeholder monochrome brand (wordmark and app icons).
- The site shell in `apps/web` (P1-01): Astro static output with React islands, every route in [design.md §3](design.md#3-information-architecture) for the nine v1.0 locales, a TanStack Router app shell for the app-only pages, CSP hashes written into `_headers` at build time, and a size-budget check in CI.
- Content collections (P1-31, [apps/web/src/content/README.md](apps/web/src/content/README.md)): typed page copy per locale for tool pages, format pages, guides, the FAQ and comparisons. English is written for Merge PDF, Compress PDF, one guide and the FAQ; a locale marked complete that lacks an entry fails the build, and pending locales fall back to English.
- The design-token package `packages/tokens`: every colour, font, size and other visual value, built into CSS custom properties, a Tailwind v4 theme and TypeScript constants. `apps/web` takes all its styles from it through Tailwind v4, and `/dev/tokens/` (noindex) renders every token live.
- Light, dark and system themes (P1-02): a theme switch in the header, applied before first paint and saved on the device only; a theme changes token values and nothing else, and a WCAG 2.2 AA contrast test covers both themes.
- Self-hosted fonts (P1-27): Playfair Display for headings (subset and served under the name "AnyPDF Display", as its licence requires for a modified font) and Instrument Sans for body text, plus Noto fonts for Arabic, Devanagari, Simplified Chinese and Japanese, as variable WOFF2 files pinned to google/fonts by sha256, with size-adjusted fallback faces so the font swap doesn't shift the layout ([packages/tokens/README.md](packages/tokens/README.md#fonts)). No font is loaded from a third party.
- Design-token enforcement (P1-28, `packages/lint-rules`): ESLint and Stylelint rules and a CI grep guard reject literal colours, fonts, sizes and other visual values outside `packages/tokens`, plus a contrast test and a monochrome (hue) test over every theme; each guard has a failing fixture.
- The component library `packages/ui` (P1-03): the design.md §5 components in React, styled only from tokens, monochrome (statuses differ by icon, label and border style), right-to-left ready and fully translatable. `/dev/ui/` (noindex) shows each one in every locale, and Playwright checks it with axe and light, dark, RTL and pseudo-locale snapshots ([packages/ui/README.md](packages/ui/README.md)). The site uses its toast for the update notice (P1-04) and its content components (steps, FAQ, related tools, prose) on tool, guide and FAQ pages (P1-31), and its form, progress and result components in the tool island (P1-13).
- The engine interfaces, typed engine errors and the lazy engine registry (`packages/engine-api`), with a contract test suite every engine adapter will run.
- The i18n package `packages/i18n` (P1-19): the locale list (`locales.json`), ICU message catalogues (English only so far; other locales fall back to it), localised tool slugs, i18next + ICU shared by Astro pages and React islands, `Intl` helpers, a language switcher that keeps the page, the pseudo-locales `en-XA` and `ar-XB`, `pnpm i18n:check`, and lint rules that fail literal strings and physical left/right CSS ([packages/i18n/README.md](packages/i18n/README.md)).
- The PDFium adapter `packages/engine-pdfium`: open (with passwords), page sizes and rotation, rendering of whole pages and regions, and text with character boxes. It also reads the outline and flags pages it can't load. It passes the contract suite and renders the whole benchmark corpus without a crash; the viewer uses it through the job system.
- The pdf-lib engine adapter `packages/engine-pdflib` (P1-11): merges, selects, reorders and rotates pages, and keeps the inputs' bookmarks, links and form fields. Encrypted inputs come out decrypted, to be re-encrypted through qpdf (P1-12).
- The qpdf adapter `packages/engine-qpdf` (P1-12): check, AES-256 encrypt and decrypt, linearise and repair through qpdf compiled to WASM. Its WASM tests need the engine built with `pnpm wasm:build qpdf` (Docker) and skip without it; CI builds it.
- The storage package `packages/storage`: files in the browser's private file system (OPFS), metadata in IndexedDB, the persistent-storage request, a quota reading and a tested "Clear all data". Where the page itself can't write those files (Safari before 26), writes go through a small storage worker.
- The job system `packages/jobs` (P1-08): a pool of workers per engine, a priority queue (interactive before batch), progress events, cancellation (a cancelled job stops within 500 ms; a worker stuck in WASM is terminated and replaced) and an error classifier, with workers created under the Trusted Types policy ([packages/jobs/README.md](packages/jobs/README.md)). The site build serves the PDFium engine under `/engines/` with content-hashed names; the viewer and tool pages run their work through it (P1-17, P1-13).
- The tool framework `packages/tool-kit` (P1-13): a tool is a manifest (inputs, outputs, a zod options schema, what it keeps and drops) plus a run function in a worker; the package generates the options form and gives presets and last-used options, output naming, a result panel with preview, sizes and warnings, single, ZIP and save-to-folder downloads, and "Continue with…" to the next tool ([packages/tool-kit/README.md](packages/tool-kit/README.md)). Merge PDF and Rotate PDF are the samples, built only from manifests. Batch mode (P1-22) runs a one-file tool such as Rotate PDF over any number of files, each as its own run, with a status report per file (done, failed with its reason, asks for a password through the same dialog, skipped, cancelled), cancel and retry per file or for all, and one ZIP of every output with duplicate-safe names; outputs and the ZIP are written to the browser's private file system as they are made, so memory stays flat (measured over 100 files of 3 MB in Chromium).
- The tool scaffolder `pnpm new:tool` (P1-24, `tools-cli/src/new-tool/`): `pnpm new:tool --id ORG-07 --slug rotate-by-any-angle --engine pdf-lib` (or no arguments, to be asked) writes a new tool the way the samples are built: manifest, a worker run stub, a unit test, registration, English strings and slug, a draft content entry (the build publishes no page for it until the draft line is removed) and an e2e spec that runs once the page exists. Placeholders are marked `TODO(<ID>)`. It refuses an ID that isn't a PRD §5 tool or already exists, and a slug that is taken or reserved. CI generates a tool with it on every push and runs format, lint, i18n, typecheck, its test and a build on the result (`pnpm new:tool:check`).
- Password-protected inputs (P1-21): a tool or the viewer that meets an encrypted PDF asks for its password in a dialog, asks again after a wrong one, and can be cancelled; the password stays in memory for that one operation and is never logged or stored. Tools can put the same password back on the result through qpdf (ticked by default, and said in the dialog), once the app ships qpdf (P1-07); until then the result is saved without a password and says so ([packages/tool-kit/README.md](packages/tool-kit/README.md)).
- The SEO foundation (P1-29): every page's `<head>` comes from a typed `seo` prop, with the canonical URL and the hreflang cluster across all locales generated from the route, Open Graph tags and JSON-LD (WebApplication, BreadcrumbList, HowTo, FAQPage, Organization, WebSite). The build writes one sitemap per locale plus an index, `robots.txt`, `llms.txt` and `_redirects` (from `packages/i18n/redirects.json`), and fails if a canonical is wrong, an hreflang cluster isn't reciprocal or a JSON-LD block is invalid. `/` is a crawlable language chooser that sends people to the language they last picked.
- The installable, offline app (P1-04): a web app manifest (icons, file handlers and a share target, which open the files in the viewer since P1-16), and a Workbox service worker that precaches the shell (app routes, scripts, styles and Latin fonts, 0.9 MiB) and caches other pages and script fonts when they are first used. After the first visit the app routes and every page already opened work with the network off; others show an offline page. A new version waits until the user chooses **Reload** in a notice. Decisions in [ADR-0009](docs/adr/0009-service-worker-and-precache.md).
- Error messages (P1-20, `packages/errors`): every error class from the engines, the job system, storage, packs and the browser check maps to plain-language copy (what happened, why, what you can do) and the actions to offer, rendered by `ErrorPanel`; a test fails if any class lacks copy. It also has the "repair a copy" flow that reopens a damaged PDF after a qpdf repair ([packages/errors/README.md](packages/errors/README.md)). `/dev/ui/` shows every class; tool pages show their failures with it, file intake (P1-16) uses it for files of a type AnyPDF can't open, and the viewer still has its own copy.
- The PDF viewer at `/{locale}/viewer/` (P1-17, noindex): open a PDF from the file picker or from the workspace (its **Open** button, or `?file=<id>`); pages are virtualised and drawn by the PDFium workers, with renders of pages that scroll away cancelled, and sharp tiles of the visible part at high zoom; a selectable, searchable text layer built from PDFium's text; find with highlights; thumbnails and outline; zoom presets and fit width or page; night mode (pages inverted, in grey); presentation mode; print; and a clear error in place of any page that can't be drawn. It opens a 1,000-page file with the first page in about 0.2–0.5 s in Chromium ([apps/web/src/viewer/README.md](apps/web/src/viewer/README.md)). A password-protected file asks for its password (P1-21).
- File intake (P1-16, `apps/web/src/intake/`): one path for every way a file comes in. Drop files anywhere on an app page or a tool page, paste them, use a file picker, open them from the operating system with **Open with AnyPDF** once the app is installed (Chromium desktop), or share them to the installed app (Android). PDFs, images and office documents are taken and stored in the workspace without being read into memory whole; on the app pages the first PDF opens in the viewer, and on a tool page the files go to that tool. Other file types get a clear error. Shared files wait in the service worker until the viewer takes them. Real "Open with" and Android sharing are still to be checked by hand ([still-open.md](still-open.md)).
- The pack manager (P1-07, in `packages/storage`): downloads large engines and models as "packs" from this site only, after a consent dialog that shows the size and licences, with progress and cancel, a sha256 check of every chunk and file, and storage in Cache Storage so they work offline; packs can be removed, and "Clear all data" removes them. `/dev/packs/` (noindex) installs, checks and removes a small synthetic test pack. No real engine is packaged yet, and the job system doesn't use it yet; Settings lists, checks and removes installed packs.
- The workspace skeleton (P1-25, `/{locale}/workspace/`, noindex): a file tray stored on the device in the browser's private file system. Add files from a picker, by dropping them anywhere on the page or by pasting them, rename them, add a new version and restore an earlier one, or delete a file with all its versions. Files survive a reload, and the page shows how much storage AnyPDF uses. Where the browser gives no private file system (some private modes), it warns that files are kept in memory only. **Open** shows a file in the viewer (P1-17). **Use in tool…** lists the tools that can read the file and opens the chosen one with a copy of it: the stored file and its versions stay as they are, and the tool's result can be saved back to the workspace as a new file. Thumbnails come later.
- A diagnostics panel (P1-23, `apps/web/src/features/diagnostics/`): the app version and commit, engine versions, browser and OS family, feature support, storage, installed packs, service worker state, job timings and recent error codes, collected on the device and never sent anywhere. **Copy diagnostics** copies exactly the text shown, for a bug report; it never contains file names or file contents (a test seeds names into every source to check). Settings shows it, and `/dev/diagnostics/` (noindex) still does.
- The Settings page at `/{locale}/settings/` (P1-18, noindex): language (or follow the browser), theme (the header switch stays too), storage (space used, whether files are kept on the device or in memory only, a request to keep data when space runs low, and **Clear all data**, which keeps the offline app unless you also choose to remove it), offline packs (download with consent, check, remove), diagnostics, the version and build, and links to the licences. Every setting survives a reload.
- Third-party notices generated by the build: `/{locale}/licenses/` and `/third-party-licenses.txt` list every bundled npm package, engine, font and pack with its licence and copyright text, read from the installed packages, the WASM and font manifests and the served packs, never written by hand.

## Quick start

Requires Node.js ≥ 22.23.4 (Astro 7) and pnpm 10 through corepack. Docker is needed only to build the WASM engines from source and to run or update screenshot tests the way CI does (`pnpm test:e2e:docker`), and Python 3 with the pinned fontTools and uharfbuzz only to regenerate the font files (`pnpm fonts:build`). See [Development.md §2](Development.md#2-prerequisites) for every prerequisite.

```bash
corepack enable && pnpm install && pnpm wasm:build pdfium && pnpm check
```

`pnpm check` runs lint, the i18n check, typecheck and unit tests. `pnpm wasm:build pdfium` downloads the pinned PDFium WASM (a vendored npm tarball, sha256-checked, no Docker) into `wasm/dist/`; without it the PDFium adapter's tests are skipped locally and fail in CI. `pnpm build` runs it too (cached after the first download), because the site serves PDFium under `/engines/`. To build the site and serve it locally with its production headers on `http://127.0.0.1:4321/`:

```bash
pnpm build && pnpm preview
```

To run the end-to-end tests (they build the site and serve it first) with only Chromium installed:

```bash
PW_BROWSERS=chromium pnpm test:e2e
```

CI runs e2e on Chromium, Firefox and WebKit. Chromium runs in the official Playwright Docker image pinned in [`e2e/docker/image.json`](e2e/docker/image.json), so its screenshot baselines don't depend on your machine's fonts. To run the suite the way CI does, or to regenerate the Chromium screenshot baselines after a deliberate visual change (needs Docker):

```bash
pnpm test:e2e:docker e2e/ui.spec.ts
```

```bash
pnpm test:e2e:snapshots
```

### Commands

| Command | What it does |
|---|---|
| `pnpm check` | Lint (ESLint, Stylelint and the token grep guard), i18n check, typecheck and unit tests |
| `pnpm lint:tokens` | The CI grep guard: no font names or colour literals in shipped source outside `packages/tokens` ([packages/lint-rules/README.md](packages/lint-rules/README.md)) |
| `pnpm i18n:check` | Check `locales.json`, the message catalogues (ICU syntax, placeholders, plurals, missing keys) and the slug maps ([packages/i18n/README.md](packages/i18n/README.md)) |
| `pnpm dev` | Astro dev server for `apps/web` (Turborepo rebuilds the design tokens first). It sends the production security headers from `apps/web/public/_headers`, with two documented dev-only CSP changes for hot reload ([docs/deploy/cloudflare-pages.md](docs/deploy/cloudflare-pages.md#csp)). The service worker is registered in production builds only |
| `pnpm build` | Fetch the PDFium WASM if needed, rebuild the design tokens, build the site into `apps/web/dist` (with the engines under `dist/engines/`), write the CSP hashes into `dist/_headers` and the service worker `dist/sw.js`, check every page's SEO metadata, and write the sitemaps and `dist/_redirects` |
| `pnpm preview` | Serve `apps/web/dist` with the headers from `dist/_headers` |
| `pnpm size` | Check the built site against the size budgets ([Development.md §10](Development.md#10-performance-practices)) |
| `pnpm format` / `pnpm format:check` | Format with Prettier, or check formatting |
| `pnpm test:e2e` | Playwright end-to-end tests against the built site, built with the pseudo-locales (`E2E_SKIP_BUILD=1` reuses an existing build, which must have been built with `ANYPDF_PSEUDO_LOCALES=1`). Every test fails if the browser requests anything outside the app's origin (`e2e/fixtures.ts`) |
| `pnpm test:e2e:docker` | The same, inside the pinned Playwright image CI uses for Chromium (`e2e/docker/run.sh`, needs Docker; arguments go to Playwright) |
| `pnpm test:e2e:snapshots` | Regenerate the Chromium screenshot baselines in `e2e/*-snapshots/` that changed, inside that image ([e2e/README.md](e2e/README.md)) |
| `pnpm run licenses` | Licence gate against [tools-cli/licence-policy.json](tools-cli/licence-policy.json). Use `pnpm run`: plain `pnpm licenses` is pnpm's own report |
| `pnpm bench` | Run the benchmark harness; writes JSON and HTML reports to `bench/results/` ([bench/README.md](bench/README.md)) |
| `pnpm bench:corpus` | Rebuild the synthetic benchmark corpus (`--large` adds the on-demand large files) |
| `pnpm bench:fonts` | Download the pinned fonts the corpus generator needs |
| `pnpm wasm:fetch` | Download the published WASM engines and verify their sha256 (nothing is published yet) |
| `pnpm wasm:build` | Build the WASM engines from pinned sources in Docker ([wasm/README.md](wasm/README.md)) |
| `pnpm new:tool` | Scaffold a framework tool: `pnpm new:tool --id ORG-07 --slug rotate-by-any-angle --engine pdf-lib`, or no arguments to be asked; `--dry-run` lists the files ([Development.md §5](Development.md#5-adding-a-tool-the-standard-recipe)) |
| `pnpm new:tool:check` | Generate a tool, run the repo's checks on it (`--build` adds a build that must not publish its draft page), then remove it; CI runs it |
| `pnpm tokens:build` | Rebuild the design tokens into `packages/tokens/build/` ([packages/tokens/README.md](packages/tokens/README.md)); commit the result |
| `pnpm fonts:build` | Regenerate the self-hosted font files from `packages/tokens/fonts/manifest.json`, then the token build; needs Python 3 and `pip install -r packages/tokens/fonts/requirements.txt`. Commit the result |
| `pnpm fonts:check` | Rebuild the font files in a temporary folder and fail if the committed ones differ |
| `pnpm run brand` | Regenerate the placeholder brand assets from the token build ([docs/brand/placeholder-brand.md](docs/brand/placeholder-brand.md)) |

## Repository layout

| Path | Contents |
|---|---|
| `packages/` | Shared packages (so far `core`; `tokens`, the design tokens; `lint-rules`, the token lint rules and grep guard; `ui`, the component library; `i18n`, locales, messages, slugs and `Intl` helpers; `engine-api`, the engine interfaces, registry and contract suite; `engine-pdfium`, the PDFium adapter; `engine-pdflib`, the pdf-lib assembler adapter; `engine-qpdf`, the qpdf adapter; `jobs`, the job system and engine workers; `tool-kit`, the tool framework; `errors`, the error-to-message mapping and repair flow; and `storage`, local file storage and clear-all) |
| `apps/web/` | The Astro site and app: pages, layouts, islands, the app shell, the PDF viewer (`src/viewer/`), build scripts, and `public/` (brand assets and `_headers` for Cloudflare Pages; `_redirects` is generated from `packages/i18n/redirects.json`) |
| `tools-cli/` | Build and repo tooling: licence gate, WASM pipeline, brand generator, tool scaffolder (`pnpm new:tool`) |
| `wasm/` | WASM engine recipes and the sha256 manifest |
| `bench/` | Benchmark corpus, ground truth and harness |
| `spikes/` | Throwaway spike code and raw results, never imported by product code |
| `e2e/` | Playwright tests |
| `docs/` | ADRs, spike reports, licence register, brand and deploy guides |

## Documents

| Document | What it covers |
|---|---|
| [PRD.md](PRD.md) | Product requirements: scope, feature catalogue, quality targets |
| [architecture.md](architecture.md) | Architecture, engines, monorepo layout |
| [design.md](design.md) | Design system: monochrome UI, tokens, typography |
| [phase.md](phase.md) | Phases, task definitions and exit criteria |
| [tasks.md](tasks.md) | Task tracker (status of every task ID) |
| [still-open.md](still-open.md) | Loose ends from finished work: follow-ups, unverified checks, open questions, owner actions |
| [Development.md](Development.md) | Ground rules, conventions, Definition of Done, testing |
| [memory.md](memory.md) | Learnings log: read it before starting a task |
| [docs/adr/](docs/adr/) | Architecture decision records |
| [docs/spikes/](docs/spikes/) | Engine spike reports: [P0-03 engines](docs/spikes/P0-03-engine-spikes.md), [P8-01 LibreOffice](docs/spikes/P8-01-libreoffice-wasm.md) |
| [docs/licences/engine-licence-register.md](docs/licences/engine-licence-register.md) | Licence of every engine, library and font at its pinned version |
| [docs/deploy/cloudflare-pages.md](docs/deploy/cloudflare-pages.md) | Deploying to Cloudflare Pages and checking the security headers |
| [docs/brand/placeholder-brand.md](docs/brand/placeholder-brand.md) | The placeholder brand and how it is generated |
| [wasm/README.md](wasm/README.md) | The WASM build pipeline |
| [bench/README.md](bench/README.md) | The benchmark corpus and harness |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to contribute |
| [SECURITY.md](SECURITY.md) | How to report a vulnerability |

## Licence

AnyPDF is licensed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE).

The licence decision and the policy for third-party engines, fonts and models are in [ADR-0003](docs/adr/0003-licence-and-engine-policy.md): only permissive, MPL-2.0 and (as separate, replaceable modules) LGPL components are shipped. No AGPL or GPL engine is shipped, and no code from AGPL projects such as PDFCraft is used.
