# AnyPDF: Phase Plan (start to finish)

as_of: 2026-12-09 (v0.2: tokens, monochrome UI, fonts, i18n and SEO moved to P0) · Related: [PRD.md](PRD.md) (feature IDs), [tasks.md](tasks.md) (status tracking), [Development.md](Development.md) (Definition of Done)

**How to read this.** Each phase has a goal, a task list and exit criteria. A task ID looks like `P<phase>-<nn>`. Where a task delivers a PRD feature, the feature ID is in brackets, e.g. `[ORG-01]`. Every task must meet the **Definition of Done** (Development.md §7). A phase is complete when every task in it is done **and** its exit criteria hold. Track status only in **tasks.md**.

| Phase | Name | Milestone |
|---|---|---|
| 0 | Foundations & decisions | |
| 1 | Platform core (shell, PWA, engines, tool framework, viewer) | |
| 2 | Organize tools | |
| 3 | Page edits, metadata & document structure | **v0.1 Alpha** |
| 4 | Images, extraction, compression v1, repair | |
| 5 | Security & redaction | |
| 6 | Editor: annotate, edit, sign, forms | |
| 7 | OCR & scanning | |
| 8 | Office & document → PDF | **v0.5 Beta** |
| 9 | PDF → Office (layout engine) | |
| 10 | Advanced quality: compression v2, PDF/A, compare, digital signatures | |
| 11 | Automation: workflows & presets | |
| 12 | Polish: i18n, accessibility, SEO, performance | |
| 13 | Hardening & v1.0 launch | **v1.0** |
| 14 | Local AI | **v1.1** |
| 15 | Remaining P2 tools & power features | **v1.2+** |

> Coverage check: every feature ID in PRD §5 appears in exactly one task below (P15-99 verifies this).

---

## Phase 0: Foundations & decisions
**Goal:** settle the decisions that are expensive to change later, set up the repository and CI, and make "quality" measurable before we write any feature.

| ID | Task | Acceptance |
|---|---|---|
| P0-01 | **Decide the AnyPDF licence and engine policy (D-01)** with a legal review | Written decision in ADR-0003. Allowed and forbidden engines listed |
| P0-02 | Check the licence of every candidate engine and library at the version we'd pin (architecture §4.1, including the items marked "(?)") | Table in ADR-0003 with licence, source URL and notes. Licence policy file for `pnpm licenses` |
| P0-03 | Engine spikes. (a) PDFium WASM vs pdf.js: render speed and fidelity on 50 corpus files. (b) pdf-lib fork: merge and forms round trip. (c) qpdf WASM: encrypt, linearise, check. (d) LibreOffice WASM: size, cold start, DOCX fidelity. (e) tesseract.js: speed and CER. (f) jbig2enc/OpenJPEG/MozJPEG compiled to WASM | Spike report in `docs/spikes/` with numbers. ADR-0002 written |
| P0-04 | **Re-verify the competitor tool catalogues** (iLovePDF, Sejda, ihatepdf.cv, PDF24, Smallpdf, Stirling-PDF) on their live sites. Add any tool we're missing to PRD §5 with a new ID | PRD §4.1 updated with the date checked. Every competitor tool mapped to an AnyPDF ID |
| P0-05 | Monorepo scaffold: pnpm workspaces, Turborepo, TS strict, ESLint (with a rule banning `fetch`), Stylelint, Prettier, Vitest, Playwright | `pnpm lint typecheck test` pass on an empty skeleton |
| P0-06 | CI pipeline: lint, typecheck, unit, e2e (3 browsers), licence scan, size budget, preview deploy | Green pipeline on a PR |
| P0-07 | Benchmark corpus v0 (≥ 150 public or synthetic files with provenance manifest) and harness skeleton (`pnpm bench`) | Harness runs, outputs JSON and an HTML report. Corpus contains no personal data |
| P0-08 | Hosting decision (D-02) and a headers template for the chosen host (COOP, COEP, CSP) | `crossOriginIsolated === true` on the preview deploy |
| P0-09 | Placeholder brand (D-03): name, temporary **monochrome** wordmark set in Playfair Display, monochrome app icon | Assets in `apps/web/public`. Icon works on light and dark backgrounds |
| P0-10 | ADR-0001 (Astro static + islands), 0004, 0005, 0006, **0007 (tokens, monochrome, fonts)**, **0008 (locale URLs and slugs)** written | Merged |
| P0-11 | Repository hygiene: README, CONTRIBUTING, PR template (DoD checklist), CODEOWNERS, issue templates, SECURITY.md | Merged |
| P0-12 | WASM build pipeline: Docker-based reproducible builds, sha256 and provenance manifest, artifact cache | `pnpm wasm:fetch` and `pnpm wasm:build` work |

**Exit criteria:** D-01 and D-02 decided. Spike numbers recorded. CI green. Benchmark harness runs. PRD catalogue verified against the live competitor sites.

---

## Phase 1: Platform core
**Goal:** an installable, offline app that opens and views PDFs, with the engine layer, job system and tool framework that every later tool reuses.

| ID | Task | Acceptance |
|---|---|---|
| P1-01 | Astro site (static output) with React islands, locale-prefixed routing (`/{locale}/…`), layouts (BaseLayout, ToolLayout), client app shell with TanStack Router for app-only routes | Routes from design.md §3 render. Public pages show their content with JS disabled |
| P1-02 | Light/dark/system theming driven entirely by the semantic token themes [PLAT-06] | Theme switch changes only token mappings. Contrast test passes in both. Theme persists |
| P1-03 | UI component library v1 (design.md §5) with the `/dev/ui` catalogue, **token-only styling**, monochrome status patterns (icon + label + border style) | axe clean. Light, dark, RTL and pseudo-locale snapshots. Zero token-lint violations |
| P1-04 | PWA: manifest (icons, file_handlers, share_target), Workbox service worker, precache, update toast, offline fallback [PLAT-01] | Lighthouse PWA checks pass. App works with the network off after the first load |
| P1-05 | Security headers in dev and prod. **Playwright "zero cross-origin requests" guard** included in all e2e runs | Guard fails if any request leaves the origin |
| P1-06 | Storage package: OPFS file store, IndexedDB (Dexie) metadata, `storage.persist()`, quota display, "Clear all data" [PLAT-09] | Clear-all leaves OPFS, IndexedDB and caches empty (checked in a test) |
| P1-07 | Pack manager: pack manifests, consent dialog showing the size, download with progress, sha256 check, Cache Storage, removal [PLAT-02] | A test pack installs, works offline and uninstalls |
| P1-08 | Job system: worker pools, Comlink RPC, priority queue, progress events, AbortSignal cancellation, error classifier | 3 concurrent jobs. Cancel works within 500 ms. Main thread has no long tasks |
| P1-09 | `engine-api` interfaces and `EngineRegistry` with lazy loading | Contract test suite skeleton |
| P1-10 | PDFium adapter: open (including password), page count, render (tiles, regions), text runs with boxes, page sizes and rotation | Contract tests green. Renders the corpus with no crashes |
| P1-11 | pdf-lib adapter (Assembler): copy pages, create docs, outline and form preservation helpers | Contract tests green |
| P1-12 | qpdf adapter (StructureOps): check, encrypt/decrypt (AES-256), linearise, repair | Contract tests green |
| P1-13 | Tool framework: `ToolManifest`, zod→form generator, worker runner, result panel (preview, size, warnings), download (single file, ZIP, save to folder), output naming [R-C10], presets storage [R-C9], "Continue with…" | A sample tool built only from a manifest works end to end |
| P1-14 | Home: categories, tool cards, instant search, favourites, recently used (opt-in), smart-drop suggestions [PLAT-05] | Search under 50 ms. Suggestions correct for PDF, scanned PDF, image and DOCX |
| P1-15 | Command palette [AUTO-05] | All tools and actions reachable by keyboard |
| P1-16 | File intake: drag and drop anywhere, picker, paste, File Handling API (`launchQueue`), Share Target handler [PLAT-03] | Opening a PDF from the OS ("Open with") lands in the viewer (Chromium desktop). Sharing from Android works |
| P1-17 | Viewer: virtualised pages, zoom/fit, thumbnails, outline, text search (text layer built from PDFium, ADR-0002), selection and copy, night mode, presentation mode, print [VIEW-01] | Opens a 1,000-page file with the first page in ≤ 1 s and smooth scrolling |
| P1-18 | Settings page: general, appearance, storage, offline packs, diagnostics, about and licences [PLAT-11] | Every setting persists. Licences page lists all bundled third-party notices |
| P1-19 | i18n framework [PLAT-07]: i18next + ICU shared by Astro and islands, `locales.json`, localised slug maps, language switcher, `Intl` helpers, RTL via logical properties, pseudo-locales `en-XA` and `ar-XB`, `i18n:check` in CI, `no-literal-string` lint | Pseudo-locales render without overflow. Switching language keeps the current page. Literal strings fail CI |
| P1-20 | Error UX (ErrorPanel) and error-to-message mapping [R-C11] | Every error class has copy and a suggested fix |
| P1-21 | Password prompt flow for encrypted inputs, with a retry [R-C8] | Works in single, batch and workflow contexts |
| P1-22 | Batch infrastructure: N files × one tool, queue, per-file status report, ZIP output with duplicate-safe names [AUTO-01] [ORG-22] | 100-file batch completes. Duplicate names get suffixes |
| P1-23 | Diagnostics panel (local only, no file names) | Copy-diagnostics output contains no file names (checked in a test) |
| P1-24 | `pnpm new:tool` scaffolder | Generated tool compiles and its test passes |
| P1-25 | Workspace skeleton (/workspace): file tray with version history, stored in OPFS, survives a reload [PLAT-04] | Reload keeps the files. Delete removes them from OPFS |
| P1-26 | **Design-token package** [PLAT-12]: DTCG JSON (primitive/semantic/component, light/dark themes, locale overrides), Style Dictionary build → `tokens.css`, Tailwind v4 `@theme` (default theme reset), `tokens.ts` + `cssVar()`, `/dev/tokens` page | Changing `font.family.serif` or `color.action` in one file changes the whole app (demo test) |
| P1-27 | **Fonts**: self-host Playfair Display (headings) and Instrument Sans (body) as variable WOFF2, subset per script, `@font-face` generated from a font manifest, size-adjusted fallbacks, preload policy, Noto fallbacks per script as locale tokens. Verify the axes, subsets and OFL licence of the exact files | CLS from fonts ≈ 0. No font requests to third parties. Licences recorded |
| P1-28 | **Token enforcement**: `packages/lint-rules` (`no-raw-design-values`, `token-only`, `no-physical-css`), Stylelint strict values, Tailwind no-arbitrary-value, CI grep guard, contrast test, hue (monochrome) test | Every guard has a failing fixture proving it works |
| P1-29 | **SEO foundation** [PLAT-08]: `BaseLayout` with a typed `seo` prop, canonical and hreflang generation, JSON-LD builders (WebApplication, BreadcrumbList, FAQPage, HowTo, Organization, WebSite), per-locale sitemaps + index, `robots.txt`, `llms.txt`, redirects from `redirects.json`, root `/` language chooser (`x-default`) | Validators pass. hreflang reciprocal across all locales |
| P1-30 | **OG/social images**: build-time generator (Satori) using font files and colours from the token build, per page and locale, cached by content hash | A token change regenerates the images. No literals in the generator |
| P1-31 | **Content collections**: typed schemas for tool pages, format pages, guides and FAQ per locale; the tool page template renders H1, lead, steps, features, tips, FAQ, related tools and privacy note from content | Missing required content fails the build for launch locales |
| P1-32 | **SEO CI**: `pnpm seo:check` offline crawler (unique titles and descriptions, lengths, canonicals, hreflang, JSON-LD, orphans, broken links, `noindex` on app routes) plus Lighthouse CI on LTR, RTL and CJK templates | CI blocks on any violation. Budgets: Lighthouse SEO = 100, Performance ≥ 95, CLS ≤ 0.05 |
| P1-33 | **Translation workflow (Claude-run, D-07)**: per-locale glossary of PDF terms, style guide (tone, formality: e.g. `usted`/`tú`, `Sie`/`du`, honorifics for JA and HI), translation memory, review checklist (separate review pass + back-translation of titles, descriptions, legal and privacy strings), per-locale SEO keyword brief, delta re-translation when EN changes | First non-EN locale (ES) goes through the full workflow. Checks green |

**Exit criteria:** you can install the app, open and view a PDF offline, run a sample tool through the framework in single and batch mode, and the zero-cross-origin guard is active in CI. The token, i18n and SEO guards are all active in CI. One tool page is live in EN and ES with full SEO and passes the Lighthouse budgets.

---

## Phase 2: Organize tools
**Goal:** every P0 and P1 organize tool, all lossless.

| ID | Task | Acceptance |
|---|---|---|
| P2-01 | Range parser and RangeInput component (`1-3,5,8-`, odd, even, last), with property tests | fast-check suite green |
| P2-02 | Merge [ORG-01]: page selection per file, outline merge (one bookmark per file, optional), form-field rename on name clash, optional TOC page | Bookmarks, links and forms survive (tests). Lossless pixel diff |
| P2-03 | Split basic modes [ORG-02]: ranges, every N, every page, odd/even | Round trip split then merge equals the original |
| P2-04 | Split by size (MB, with an estimate and iterative refinement) [ORG-02] | Each part ≤ target unless a single page is bigger (that page is flagged) |
| P2-05 | Split by bookmarks (level N) and by text/regex match [ORG-02] | File names come from bookmark titles |
| P2-06 | Split by blank separator pages and by QR/barcode separator sheets (zxing pack) [ORG-02] | Separator pages removed (optional). Barcode value used in the file name |
| P2-07 | Extract pages [ORG-03] | One file or separate files |
| P2-08 | Delete pages [ORG-04] | |
| P2-09 | Organize grid [ORG-05]: virtualised PageGrid, drag reorder, multi-select, rotate, duplicate, delete, insert, undo/redo, keyboard reordering | 1,000-page reorder stays smooth. Fully usable by keyboard |
| P2-10 | Rotate, lossless via `/Rotate` [ORG-06] | Forms, links and labels preserved (tests) |
| P2-11 | Reverse pages [ORG-08] | |
| P2-12 | Insert pages: blank, from a PDF, from an image, at a position or every N pages [ORG-09] | |
| P2-13 | Multi-tool workspace operations: cross-file grid, split here, extract selection, merge all [ORG-11] | |
| P2-14 | Rotate by any angle with a straightening overlay [ORG-07] | |
| P2-15 | Alternate & mix, with reverse-second for duplex scans [ORG-10] | |
| P2-16 | Divide pages: halves or grid, adjustable lines, RTL order [ORG-12] | |
| P2-17 | N-up [ORG-13] | Vector content kept (no rasterising) |
| P2-18 | Booklet / imposition: saddle stitch, signatures, creep, duplex preview [ORG-14] | Printed test booklet reads in order (manual QA) |
| P2-19 | Overlay PDFs (background/foreground, page mapping) [ORG-18] | |
| P2-20 | Resize pages / uniform size / margins [ORG-19] | |
| P2-21 | Flip / mirror pages, horizontal or vertical, as a content transform [ORG-23] | Text stays vector and selectable after flipping (test) |
| P2-22 | Print with page ranges, scaling, N-up and booklet presets through the browser print dialog [VIEW-08] | No network request during printing (test) |

**Exit criteria:** all organize tools pass the DoD, pixel diffs are lossless, and the benchmark records timing baselines.

---

## Phase 3: Page edits, metadata & document structure → v0.1 Alpha
**Goal:** the common edits that add content to pages, plus structure editors. Also introduces text shaping and the font system.

| ID | Task | Acceptance |
|---|---|---|
| P3-01 | Font system: bundled Noto subset packs per script, HarfBuzz shaping and subsetting, Local Font Access (optional) | Arabic, Hebrew, Devanagari and CJK render correctly in output (visual tests) |
| P3-02 | Text-drawing helper for generated content (shaped, subset, ToUnicode so it can be extracted) | Text extracted from output matches the input string |
| P3-03 | Crop: visual crop, auto-crop to content, odd/even [EDT-09] | |
| P3-04 | Page numbers [EDT-10] | Formats, skipping pages, mirroring on facing pages |
| P3-05 | Header & footer with tokens [EDT-12] | |
| P3-06 | Watermark: text or image, tiled, opacity, behind or in front, artifact-tagged [EDT-13] | Watermark text is excluded from extraction (marked as artifact) |
| P3-07 | Bates numbering continuing across a batch [EDT-11] | |
| P3-08 | Stamps (built-in and custom, as stamp annotations) [EDT-14] | |
| P3-09 | Metadata view and edit (Info + XMP, kept in sync) [EDT-20] | Fields not edited stay untouched |
| P3-10 | Bookmarks editor (tree, keeps destination zoom/position) [EDT-15] | |
| P3-11 | Links: add, edit, remove; dead internal links check; turn URLs in text into links [EDT-18] | |
| P3-12 | Attachments: add, extract, rename, delete [EDT-19] | |
| P3-13 | Remove annotations by type, author or page [EDT-22] | |
| P3-14 | Colours: invert, background, text colour, brightness/contrast; e-ink preset [EDT-24] | |
| P3-15 | Add image to pages [EDT-25] | |
| P3-16 | Remove blank pages with a threshold and preview [EDT-27] | |
| P3-17 | Flatten forms and/or annotations [OPT-07] | |
| P3-18 | **Alpha release**: deploy to a preview URL, internal testers, feedback form (mailto/issue link only) | Alpha checklist passed |

**Exit criteria:** v0.1 Alpha deployed, all P0/P1 tools from Phases 2–3 done, and no P0 bugs open.

---

## Phase 4: Images, extraction, compression v1, repair
| ID | Task | Acceptance |
|---|---|---|
| P4-01 | Codecs pack: MozJPEG, OxiPNG, WebP, AVIF, JXL, libheif (separate LGPL module), UTIF, GIF decode | Contract tests per codec |
| P4-02 | Images to PDF: all formats, JPEG passthrough without re-encoding, page size and fit options, EXIF orientation [CTP-01] | A JPEG embedded byte-for-byte identical (test) |
| P4-03 | SVG to PDF as vectors (SVG → PDF path conversion) [CTP-01] | Text and paths remain vectors |
| P4-04 | PDF to images: JPG, PNG, WebP, AVIF, TIFF (multi-page), BMP; DPI; transparent background [CFP-01] | 600 DPI export of 100 pages finishes without running out of memory (streamed) |
| P4-05 | Extract images losslessly, with deduplication and a minimum-size filter [CFP-14] | Extracted JPEG streams match the embedded bytes |
| P4-06 | PDF to text, reading order and layout modes [CFP-05] | |
| P4-07 | Greyscale: vectors and images [CFP-13] | No colour operators left (test) |
| P4-08 | Compress v1: analysis, image downsample and recompress (MozJPEG), Flate optimisation, removal of unused objects, deduplication, object streams, presets, "never bigger" [OPT-01] | Benchmark: beats Phase 0 baseline. Keeps original if result is larger |
| P4-09 | Linearise / optimise for web [OPT-02] | qpdf reports the file as linearised |
| P4-10 | Repair: qpdf, then a PDFium re-save, then render-to-rebuild as last resort, with a repair report [OPT-03] | ≥ 90% of the damaged corpus opens after repair |
| P4-11 | Document info panel/tool [VIEW-03] | |
| P4-12 | Size analyzer: space by object type and page, with links into Compress presets [VIEW-07] | Totals match the file size within 1% on the corpus |

---

## Phase 5: Security & redaction
| ID | Task | Acceptance |
|---|---|---|
| P5-01 | Protect: AES-256 (default) and AES-128, permissions [SEC-01] | Opens in Acrobat, Chrome, Firefox and Preview (manual QA) |
| P5-02 | Unlock with a password the user supplies [SEC-02] | |
| P5-03 | Change permissions [SEC-03] | |
| P5-04 | Remove restrictions (owner password), with a rights confirmation [SEC-04] | |
| P5-05 | Sanitize, with a report of what was removed [SEC-07] | No JS, embedded files or XMP left after a full sanitize (test) |
| P5-06 | Remove metadata [SEC-08] | |
| P5-07 | Inspect / risk report [SEC-12] | |
| P5-08 | Redaction engine (architecture §6.7): glyph-level text removal, image pixel redaction, path clipping, annotation removal | Unit tests per content type |
| P5-09 | **Redaction verifier** (extract and render checks). Blocks the output on any failure | Leakage = 0 on the redaction corpus (**release blocker**) |
| P5-10 | Manual redact UI: area, text selection, whole page; review list; label overlay [SEC-05] | |
| P5-11 | Find & redact: terms, regex, pattern packs (email, phone, card with Luhn, IBAN, US SSN, dates, user-defined ID patterns), review before applying [SEC-06] | Pattern tests use **synthetic** values only |
| P5-12 | Redaction checker for files redacted elsewhere, reusing the P5-09 verifier [SEC-13] | Flags every planted leak in the redaction corpus |

---

## Phase 6: Editor (annotate, edit, sign, forms)
| ID | Task | Acceptance |
|---|---|---|
| P6-01 | Editor core: layered page view, object model, operation log, undo/redo, incremental save | Save, re-open, edit again, with nothing lost |
| P6-02 | Annotate: highlight, underline, strike-through, squiggly, note, freehand, shapes, callout, as standard annotations [EDT-04] | Annotations editable in Acrobat and Chrome (manual QA) |
| P6-03 | Add content: text, images, shapes, lines, links, whiteout [EDT-01] | |
| P6-04 | Sign: draw, type, upload, camera with ink cleanup and background removal, saved signatures (optionally encrypted), initials, date [EDT-05] | Signature from a phone photo comes out with a clean transparent background |
| P6-05 | Form filling: AcroForm types, safe formatting/calculation interpreter (no `eval`), flatten option, XFA notice [EDT-06] | Forms corpus fills and saves correctly |
| P6-06 | Form creator: field types, tab order, properties, auto-detect fields [EDT-07] | |
| P6-07 | **Edit existing text** in place, matching the font, with a fallback warning [EDT-02] | Edited text extracts correctly. Layout drift ≤ 1 pt on the test set |
| P6-08 | Find & replace text [EDT-03] | |

---

## Phase 7: OCR & scanning
| ID | Task | Acceptance |
|---|---|---|
| P7-01 | OCR pack: tesseract.js, `tessdata_fast` and `best` per language (lazy, self-hosted), OSD | |
| P7-02 | CV pack (minimal OpenCV.js build): deskew, denoise, Sauvola binarisation, border removal, edge and perspective detection | |
| P7-03 | OCR PDF pipeline with a word-exact invisible text layer, skipping pages that already have text, multiple languages, output as PDF, PDF/A, TXT or hOCR [OPT-09] | CER and IoU targets from PRD §7 met |
| P7-04 | "Searchable and smaller" option: replace the page image with a JBIG2 or MozJPEG version | |
| P7-05 | Scan cleanup tool: deskew, despeckle, whiten, borders, handwriting contrast [EDT-28] | |
| P7-06 | Scan to PDF with the camera: live edge detection, perspective fix, filters, multiple pages, optional OCR [CTP-02] | Works on Android Chrome and iOS Safari |
| P7-07 | Find & redact and PDF→text work on OCR text for scanned pages (integration) | |
| P7-08 | Auto-rotate pages upright from orientation detection (OSD), lossless `/Rotate` [ORG-24] | ≥ 98% of pages oriented correctly on the scanned set |

---

## Phase 8: Office & document → PDF → v0.5 Beta
| ID | Task | Acceptance |
|---|---|---|
| P8-01 | Office pack: LibreOffice WASM in a dedicated worker, consent and size dialog, warm instance, idle shutdown | Cold start time recorded. Warm 10-page DOCX ≤ 8 s |
| P8-02 | Font bundle for Office conversion: Liberation, Carlito, Caladea, Noto; local fonts (optional) | Visual similarity ≥ 0.95 SSIM against the reference |
| P8-03 | Word (DOC, DOCX, ODT, RTF, WPS) → PDF, with bookmarks from headings [CTP-03] | |
| P8-04 | Excel (XLS, XLSX, ODS, CSV) → PDF, with fit width and sheet choice [CTP-04] | |
| P8-05 | PowerPoint (PPT, PPTX, ODP) → PDF, with a notes option [CTP-05] | |
| P8-06 | HTML (file, ZIP with assets, or pasted) → PDF [CTP-06] | |
| P8-07 | Text and code → PDF with highlighting and line numbers [CTP-07] | |
| P8-08 | Markdown → PDF: GitHub-flavoured, KaTeX, themes [CTP-08] | |
| P8-09 | eBooks (EPUB, MOBI, AZW3, FB2) → PDF [CTP-11] | |
| P8-10 | **Beta release**: public preview, feedback channel, known-issues page | Beta checklist passed |

---

## Phase 9: PDF → Office (layout engine)
| ID | Task | Acceptance |
|---|---|---|
| P9-01 | DocModel schema and the `layout` package: words, lines, columns (XY-cut), paragraphs, headings, lists, headers and footers | Reading-order accuracy ≥ 0.95 on the text set |
| P9-02 | Table detection: lattice (from ruling lines), stream (from text alignment), merged cells | Cell F1 targets from PRD §7 |
| P9-03 | DOCX writer: flow mode and exact-layout mode, styles, images, links, tables [CFP-02] | Fidelity ≥ 0.90 |
| P9-04 | Scanned-page path: OCR words feed the layout engine (integration with P7-03) | |
| P9-05 | XLSX/CSV writer and PDF → Excel tool, with locale-aware number parsing [CFP-04] | |
| P9-06 | Extract tables tool with preview and selection [CFP-15] | |
| P9-07 | PPTX writer and PDF → PowerPoint tool [CFP-03] | Text boxes editable |
| P9-08 | Markdown writer and PDF → Markdown [CFP-07] | |
| P9-09 | ODT and RTF outputs (through the DOCX → LibreOffice pack, or native writers) [CFP-02] | |

---

## Phase 10: Advanced quality
| ID | Task | Acceptance |
|---|---|---|
| P10-01 | Compress v2: per-image classification, JBIG2 for bitonal images, JPX (optional), **SSIM-guided quality search**, font subsetting and deduplication, alpha mask handling [OPT-01] | Benchmark beats the best competitor result on public files (PRD §7) |
| P10-02 | Compress: **target-size mode** and the before/after visual-diff UI [OPT-01] | Hits the target or reports the best reachable size |
| P10-03 | PDF/A conversion: 1b, 2b, 3b, 2u, 3u; fonts embedded, output intent, transparency, XMP [CFP-12] | veraPDF pass rate 100% on the corpus |
| P10-04 | Compare PDFs: word-level text diff, visual overlay and slider, synced scroll, report PDF [VIEW-02] | |
| P10-05 | Digital signatures: PAdES B-B, visible or invisible, certification levels, local .p12 or self-signed certificate; opt-in TSA for B-T [SEC-09] | Validates in Acrobat (manual QA) |
| P10-06 | Validate signatures: digest, chain, changes after signing, timestamp [SEC-10] | |
| P10-07 | Auto-generate bookmarks from headings (layout engine) [EDT-15] | |

---

## Phase 11: Automation
| ID | Task | Acceptance |
|---|---|---|
| P11-01 | Workflow model: typed DAG, type checker, JSON schema with a version [AUTO-02] | |
| P11-02 | Executor: topological run, OPFS streaming, fan-out and fan-in, batch input, per-step errors [AUTO-02] | A 6-step template runs over 50 files |
| P11-03 | Linear workflow builder UI and run panel [AUTO-02] | Fully usable by keyboard |
| P11-04 | Built-in templates (≥ 15: e.g. Scan→Deskew→OCR→Compress→PDF/A; Merge→Number→Watermark→Protect) | |
| P11-05 | Import and export of workflows | |
| P11-06 | Presets management UI (rename, delete, set default) [AUTO-03] | |

---

## Phase 12: Polish
| ID | Task | Acceptance |
|---|---|---|
| P12-01 | Claude translates and writes the v1.0 locales (ES, FR, DE, PT-BR, AR, HI, ZH-Hans, JA; EN is the source) for UI strings and SEO content on every tool page, following the P1-33 workflow [PLAT-07] | No missing keys. Review pass and back-translation checks done per locale. RTL QA for AR, CJK QA for ZH and JA. Optional native spot-check (~10%) where available |
| P12-02 | SEO completion audit across all tool × locale pages [PLAT-08]: copy quality, keyword brief per locale, internal-link graph, structured data, CWV field-test plan | `seo:check` clean. Lighthouse SEO = 100 on every template. Manual review of 10% of pages per locale |
| P12-03 | Privacy proof page with a live request counter [PLAT-10] | |
| P12-04 | Accessibility audit (internal plus an external tester if possible), fixes | WCAG 2.2 AA checklist passes |
| P12-05 | Performance pass against PRD §6.1, large-file and low-memory modes | All targets met or exceptions documented |
| P12-06 | Safari, iOS and Android pass for every P0/P1 tool | Known issues documented |
| P12-07 | Hi-fi visual refresh for every screen (design.md §10) | |
| P12-08 | Help: per-tool "How it works" and FAQs, keyboard shortcuts overlay, first-run tips | |
| P12-09 | **Format landing pages** (`/{locale}/convert/{from}-to-{to}/`) for every meaningful conversion pair, opening the tool with the format already selected [PLAT-13] | Unique copy per page and locale. Linked from the tool and category hubs |
| P12-10 | **Guides hub** [PLAT-13]: ≥ 30 launch how-to guides (EN), adapted into the v1.0 locales by Claude, cross-linked with tools; glossary page | No orphans. Each guide links to ≥ 1 tool |
| P12-11 | Search Console and Bing Webmaster (DNS verification), sitemap submission, indexing checks per locale. No analytics scripts | All sitemaps accepted. Coverage report reviewed |
| P12-12 | Comparison pages ("AnyPDF vs …") **only after legal review** of trademark use and claims, backed by the published benchmark | Legal sign-off recorded |
| P12-13 | Monochrome design QA: every screen in light, dark, RTL and CJK; check that statuses, diffs and charts read correctly without colour (also with a greyscale and colour-blindness simulator) | Sign-off checklist |

---

## Phase 13: Hardening & v1.0 launch
| ID | Task | Acceptance |
|---|---|---|
| P13-01 | Fuzzing campaign (open, render, process) | No crashes or hangs over 72 hours |
| P13-02 | Security review: CSP, Trusted Types, worker isolation, dependency audit, threat model document | No open high or critical findings |
| P13-03 | Licence notices, SBOM and pack licence audit | Legal sign-off (D-01) |
| P13-04 | Full benchmark and **published comparison** against competitors on public files | Report published under `/benchmarks` |
| P13-05 | Beta-feedback burn-down | No P0 or P1 bugs open |
| P13-06 | Release v1.0 (Development.md §12) | Production deploy, release notes |
| P13-07 | Post-launch monitoring plan without telemetry: an issue triage rota, a process for reports via the privacy-safe diagnostics paste | |

**v1.0 exit criteria:** every P0 and P1 feature in PRD §5 is done, every benchmark target in PRD §7 is met, redaction leakage is 0, and zero cross-origin requests are made.

---

## Phase 14: Local AI → v1.1
| ID | Task | Acceptance |
|---|---|---|
| P14-01 | AI pack infrastructure: WebGPU detection, WASM fallback, model manifests with licences, memory checks | |
| P14-02 | Summarize with page citations [AI-01] | |
| P14-03 | Chat with PDF: local embeddings, retrieval, cited answers [AI-02] | |
| P14-04 | Translate PDF, keeping the layout (replace in place or side by side) [AI-03] | |
| P14-05 | Detect identifiers (local NER) feeding find & redact [AI-04] | Evaluated on **synthetic** data only |
| P14-06 | Image alt-text generation [AI-05] | |
| P14-07 | Smart OCR (ONNX detection and recognition) [AI-06] | Better CER than tesseract on the degraded set |
| P14-08 | Document → structured data (invoices, receipts) [AI-07] | |
| P14-09 | PDF to audio with a local text-to-speech model, in reading order [AI-08] |  |
| P14-10 | Audio to PDF transcript with a local speech-to-text model [AI-09] |  |
| P14-11 | Question generator with answers and page citations [AI-10] |  |
| P14-12 | Classify document type into a metadata keyword [AI-11] |  |

---

## Phase 15: Remaining P2 tools & power features → v1.2+
| ID | Task |
|---|---|
| P15-01 | Posterize / tile [ORG-15] |
| P15-02 | Combine into one page [ORG-16] |
| P15-03 | Grid combine (with a passport/ID sheet preset) [ORG-17] |
| P15-04 | Page boxes editor [ORG-20] |
| P15-05 | Auto-rename from content [ORG-21] |
| P15-06 | Form logic designer [EDT-08] |
| P15-07 | Table of contents generator [EDT-16] |
| P15-08 | Page labels [EDT-17] |
| P15-09 | Layers (OCG) manager [EDT-21] |
| P15-10 | Export annotations (XFDF, JSON, CSV, MD) [EDT-23] |
| P15-11 | Remove images [EDT-26] |
| P15-12 | Redline review mode [EDT-29] |
| P15-13 | JSON / XML / CSV → PDF [CTP-09] |
| P15-14 | Email (EML, MSG) → PDF [CTP-10] |
| P15-15 | CBZ / CBR → PDF [CTP-12] |
| P15-16 | DjVu → PDF (subject to the licence check) [CTP-13] |
| P15-17 | XPS / OXPS → PDF (subject to D-01) [CTP-14] |
| P15-18 | PSD → PDF [CTP-15] |
| P15-19 | Create blank PDF / templates [CTP-16] |
| P15-20 | PDF → HTML [CFP-06] |
| P15-21 | PDF → JSON [CFP-08] |
| P15-22 | PDF → SVG [CFP-09] |
| P15-23 | PDF → EPUB [CFP-10] |
| P15-24 | PDF → CBZ [CFP-11] |
| P15-25 | Extract fonts [CFP-16] |
| P15-26 | Rasterize [OPT-04] |
| P15-27 | Text to outlines [OPT-05] |
| P15-28 | Change PDF version [OPT-06] |
| P15-29 | Fonts report and embed [OPT-08] |
| P15-30 | Certificate encryption [SEC-11] |
| P15-31 | Accessibility checker (PDF/UA basics) [VIEW-04] |
| P15-32 | Word and character count [VIEW-05] |
| P15-33 | Show JavaScript [VIEW-06] |
| P15-34 | Node-graph workflow editor [AUTO-02 v2] |
| P15-35 | Watch folder (Chromium desktop) [AUTO-04] |
| P15-36 | Add barcode or QR to pages (EDT-25 variant) |
| P15-37 | Second-wave locales (IT, NL, PL, RU, TR, HE, ID, ZH-Hant, KO), with full UI and SEO content written by Claude through the P1-33 workflow. **Target: ship with v1.1**, in parallel with Phase 14. RTL QA for HE, CJK QA for ZH-Hant and KO |
| P15-38 | PDF portfolio: create, open and unpack [ORG-25] |
| P15-39 | Viewer preferences (layout, page mode, initial view) [EDT-30] |
| P15-40 | Other document formats → PDF: PUB, ODG, Pages, HWP, OFD, UDF, PS (subject to D-01) [CTP-17] |
| P15-41 | ZIP archive → PDF [CTP-18] |
| P15-42 | Write PDF: compose a simple document and save as tagged PDF [CTP-19] |
| P15-43 | E-invoice: ZUGFeRD / Factur-X create, render and validate [CTP-20] |
| P15-44 | Split scanned photos into separate images or pages [CFP-17] |
| P15-45 | Fingerprint copies per recipient, with a leak check [SEC-14] |
| P15-46 | Remove digital signatures, with an invalidation warning [SEC-15] |
| P15-47 | Search across local PDFs [VIEW-09] |
| P15-48 | PDF/A validator with plain-language rule failures [VIEW-10] |
| P15-49 | Invoice maker with local templates and optional e-invoice embedding [CTP-21] |
| P15-99 | **Coverage audit**: script checks that every PRD feature ID maps to a completed task. Re-check competitor catalogues for new tools added since P0-04 |

---

## Continuous tasks (every phase)
- Keep **memory.md** up to date (Development.md §9).
- Keep **tasks.md** status current. Update it in the same PR as the work.
- At each phase exit: run the benchmark and record the results, do a Safari pass, check the bundle budget, write any outstanding ADRs, and hold a short retro (with the learnings added to memory.md).
