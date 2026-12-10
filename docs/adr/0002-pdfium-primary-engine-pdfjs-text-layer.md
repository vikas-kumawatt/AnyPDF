# ADR-0002: PDFium WASM as the primary engine, with the viewer text layer built from PDFium

- **Status:** **Accepted, revised** (2026-12-10, P0-03). Proposed on 2026-12-09 as "PDFium WASM as the primary engine, with pdf.js for the viewer text layer". The P0-03 spikes confirmed point 1 and failed the text-layer measure behind point 2, so point 2 was revised before acceptance (allowed for a Proposed ADR, [README](README.md) rule 6), as §6 of this ADR foresaw. The file name keeps the original title so links stay valid.
- **Decided by:** Claude, under the product owner's delegation in task P0-03 ("ADR-0002 is decided with the evidence"), on the numbers in the [P0-03 spike report](../spikes/P0-03-engine-spikes.md).
- **Task:** P0-10 (written), P0-03 (decided) · **Related ADRs:** [ADR-0003](0003-licence-and-engine-policy.md) (licence policy), [ADR-0006](0006-never-execute-pdf-javascript.md) (no PDF JavaScript)

**Labels.** **Verified** means checked against a named source. **Inferred** means reasoned, not yet measured. **Measured** means produced by the P0-03 spike code (`spikes/p0-03/results/`) on the machine described in the [spike report §1](../spikes/P0-03-engine-spikes.md#1-environment-measured). Sections 1–2 are kept as written when Proposed; their Inferred statements are answered in §8.

---

## 1. Context

Almost every tool needs the same core abilities: open (including encrypted files), render pages, extract text with glyph positions, read and write annotations and form fields, enumerate and edit page objects, and flatten. The viewer additionally needs selectable, searchable text over the rendered page.

Constraints:
- Licence: ADR-0003 allows permissive, MPL and LGPL engines only. MuPDF (the other full-featured engine) is AGPL and is not shipped.
- Size: the app shell plus core engines are precached at roughly ≤ 6 MB compressed ([architecture §7](../../architecture.md#7-pwa-and-offline)); first-load JS+CSS ≤ 1.5 MB ([PRD §6.1](../../PRD.md#61-performance-reference-device-a-mid-range-2023-laptop-with-8-gb-ram-and-current-chrome-secondary-device-a-mid-range-android-phone)).
- Performance targets (PRD §6.1): first page of a 1,000-page PDF in ≤ 1 s; 1,000-page thumbnail grid scrolling at 60 fps; inputs up to 2 GB or 10,000 pages on desktop.
- Quality (PRD §6.2): every output renders without errors in both pdf.js and PDFium.
- Security: input is hostile, parsed only in Workers, PDF JavaScript is never run (ADR-0006).

## 2. Options considered

### (a) pdf.js for everything
- Apache-2.0, pure JS, mature viewer with a text layer, find and accessibility support.
- It is a viewer, not an editor: no page-object editing, limited form writing, no flattening, and rendering speed on heavy pages is generally below a native engine compiled to WASM (Inferred).

### (b) PDFium compiled to WASM as the primary engine, pdf.js for the viewer text layer (proposed on 2026-12-09; accepted in revised form, §3)
- PDFium (BSD-3 / Apache-2.0; wrapper licence to verify in P0-02) is Chromium's PDF engine: render, text with glyph boxes, annotations, forms, page objects, editing, flattening ([architecture §4.1](../../architecture.md#41-candidate-engines-and-licences)). Builds exist (for example `@embedpdf/pdfium`) or we build our own with Emscripten (P0-12).
- pdf.js is kept for what it does best: the text layer for selection and search, find, and accessible rendering in the viewer ([architecture §6.3](../../architecture.md#63-viewer-and-editor)), plus cross-check rendering in tests.
- Document assembly stays with pdf-lib, structure operations with qpdf; those are separate decisions in architecture §4.1 and not part of this ADR.

### (c) MuPDF WASM
- Strongest single engine for rendering, XPS/EPUB/CBZ and redaction, but AGPL. Excluded by ADR-0003. Listed only because it is the obvious alternative.

### (d) pdf-lib plus pdf.js, no native engine
- pdf-lib can assemble and edit structure but doesn't render; pdf.js renders but doesn't edit. Text editing (EDT-02), flattening and redaction would need us to write a content-stream engine ourselves (Inferred). Rejected as too much scope.

## 3. Decision

1. **PDFium WASM is the primary engine** for `Loader`, `Renderer`, `TextExtractor`, `ContentEditor` and `FormEngine` ([architecture §4.2](../../architecture.md#42-capability-interfaces-sketch)). Packaged in `packages/engine-pdfium`, loaded in the core PDF worker and the render pool. *(Unchanged; Measured in §8.)*
2. **Revised.** **The viewer's text layer, find, selection and copy are built from PDFium**: `TextExtractor` text (with C0 control characters removed) and per-character boxes, laid out as a DOM text layer by our viewer (P1-17). P1-17 may reuse pdf.js's `TextLayer` display class fed with PDFium-derived text content if that proves cheaper than our own layer; pdf.js's parser and worker are not used for it. **pdf.js is not shipped in the app.** It stays a dev/CI dependency as the second renderer that cross-checks outputs in tests (PRD §6.2), and a fallback candidate should the PDFium layer fail accessibility testing. *(Was: "pdf.js provides the viewer text layer, find and accessible rendering".)*
3. Both sit behind the capability interfaces, and the `EngineRegistry` maps capabilities to engines, so the choice can be reversed per capability without touching tools. *(Unchanged.)*
4. **Revised.** **Single-threaded PDFium in a pool of workers** (sized as in architecture §6.2), the same with or without `crossOriginIsolated`. A multithreaded PDFium build is not planned: no such build exists, and the single-threaded pool already gives about 1,100 thumbnail pages/s with or without COOP/COEP (§8 row 10). Adding one needs a measured speed-up first. *(Was: "Multithreaded PDFium where `crossOriginIsolated` is true; a single-threaded build otherwise".)*
5. **New, from the spike.** The PDFium adapter (P1-10) always opens documents with the form-fill environment and draws with `FPDF_FFLDraw`, and registers bundled fallback fonts per script on demand (CJK as lazy packs). Without them PDFium showed no NeedAppearances values and drew a blank page for a non-embedded Japanese font (§8 row 4).

## 4. Consequences

**Good**
- One permissive engine covers render, text, forms, annotations and editing, which is most of the P0 and P1 tools (Measured: §8 row 11).
- One parser per document in the viewer: no second parse (pdf.js `getDocument` took 62 ms vs PDFium's 4 ms on the 1,000-page file), no second heap (+14–24 MB per document), and copy/find use PDFium's text, which is markedly more correct for Arabic (Measured: §8 rows 6–8).
- Precache stays at about 3.3 MB brotli for PDFium + pdf-lib + qpdf, well inside the ≈ 6 MB budget (Measured: §8 row 9).
- No COOP/COEP dependency for rendering throughput (Measured: §8 row 10, Chromium).

**Bad**
- **We build the text layer, find and selection ourselves** (P1-17), work pdf.js would have given us; accessibility of that layer must be tested with screen readers (Inferred cost; may be reduced by reusing pdf.js's `TextLayer` display class).
- PDFium's text boxes and pdf.js's text-layer spans use different height conventions (§8 row 7), so a later switch back to pdf.js for the text layer would need calibration.
- PDFium must carry its own fallback fonts (about 41 MB uncompressed for the seven Noto families tested; CJK 4.7–8.5 MB brotli each) as lazy packs, and registering them costs about 1 s per worker (Measured).
- At 300 DPI the spike's pixel hand-off (copy out of the WASM heap and transfer) took longer than rasterisation, making PDFium slower than pdf.js end to end; P1-10 must avoid the copy (Measured: §8 row 2).
- PDFium bundles third-party C libraries (FreeType, libjpeg-turbo, OpenJPEG, lcms, zlib, libpng), each with its own notice duty (ADR-0003 §4, P0-02).
- wasm32 limits the heap to about 4 GB (lower on iOS). The 100 MB image-heavy file needed a 269 MB PDFium heap, so a 500 MB file would need roughly 1.3 GB (Inferred extrapolation), and the page-streaming design in architecture §4.3 stays mandatory (PRD §10).
- The vendored `@embedpdf/engine-runtime-wasm32` build has no V8 and no XFA (Measured); if we move to our own Emscripten build (P0-12), those flags are ongoing maintenance.

## 5. Follow-ups
- **P0-02:** licence of the PDFium build or wrapper and of every library compiled into it. *(Done 2026-12-09.)*
- **P0-03(a):** the measurements in §6; spike report in `docs/spikes/`; this ADR decided. *(Done 2026-12-10: [spike report](../spikes/P0-03-engine-spikes.md).)*
- **P0-12:** reproducible PDFium WASM build with sha256 and provenance. *(Done 2026-12-10: vendored from npm with sha256.)*
- **P1-10:** PDFium adapter, with the form-fill environment, on-demand fallback fonts, C0 filtering in `TextExtractor`, a pixel hand-off without a row-by-row copy, and comb-field flattening checked.
- **P1-17:** viewer with the **text layer built from PDFium** (§3 point 2), including selection, find, copy and a screen-reader test; RTL and CJK files from the corpus in its tests.
- **Still to measure** (not blocking): Firefox and Safari runs of rows 2, 3, 10 and 13; row 8 with a 500 MB file; rows 1–3 on the PRD reference laptop.

## 6. What P0-03 must measure to accept or reject

P0-03(a) runs on **50 files from the benchmark corpus** (P0-07), spread across: text-heavy reports, scans, forms, CJK/Arabic/Hebrew/Devanagari text, a 1,000+ page file, damaged files and encrypted files. Same machine class as PRD §6.1 (mid-range 2023 laptop, 8 GB, current Chrome), plus one run in Firefox and Safari. Numbers go in `docs/spikes/` with the engine versions and build flags.

Thresholds marked *PRD* come from the PRD; those marked *proposed* are proposed here and may be adjusted in the spike PR with a reason.

| # | Measure | How | Accept if |
|---|---|---|---|
| 1 | Time to first page, 1,000-page file | Cold worker, file in OPFS, to first bitmap | ≤ 1 s (*PRD §6.1*) |
| 2 | Render time per page, median and p95, at 1× and 2× (150 and 300 DPI) | PDFium vs pdf.js, same pages | PDFium median ≤ pdf.js median (*proposed*); report p95 |
| 3 | Thumbnail throughput | Pages per second at thumbnail size with the render pool (N = `hardwareConcurrency − 1`) | Enough for a 60 fps virtualised grid of 1,000 pages (*PRD §6.1*); report pages/s |
| 4 | Rendering fidelity | Pixel diff and SSIM of PDFium vs pdf.js renders at 150 DPI; every page where SSIM < 0.98 inspected by eye against a third reference renderer run in CI only (Poppler or MuPDF, allowed in CI by ADR-0003 §6.2) and classified as "PDFium wrong", "pdf.js wrong" or "both acceptable" | PDFium wrong on fewer pages than pdf.js, and on no page of the forms or CJK/RTL sets (*proposed*) |
| 5 | Robustness | Damaged and encrypted subsets: opens, renders, or fails with a classified error; no hang over 30 s, no worker crash that takes the tab down | No hang, no tab crash (*proposed*, in line with the fuzzing rule in architecture §8) |
| 6 | Text extraction | Unicode correctness and glyph boxes from `TextExtractor` on the text set; compare to ground truth where the corpus has it | Report character accuracy; no script in the corpus unreadable (*proposed*) |
| 7 | Text-layer alignment | IoU between pdf.js text-layer spans and PDFium glyph boxes for the same words | Mean IoU ≥ 0.8 (*proposed*, same bar as OCR alignment in PRD §7) |
| 8 | Memory | Peak WASM heap and JS heap, PDFium alone and PDFium + pdf.js on the same file, for the 1,000-page file and a 500 MB image-heavy file | Both fit on the reference device; the extra cost of the second parser reported (*proposed*) |
| 9 | Size | Compressed size of the PDFium WASM + glue, single- and multithreaded; pdf.js worker + viewer parts we use | Core engines fit the ≈ 6 MB precache budget with pdf-lib and qpdf (*architecture §7*) |
| 10 | Threads | Speed-up with `crossOriginIsolated` true vs the single-threaded fallback | Fallback works in all three browsers; speed-up reported |
| 11 | Capabilities | Forms read/fill/flatten round trip, annotations read/write, page-object enumeration, password open | All work through the adapter on the forms and encrypted sets |
| 12 | Security build flags | Whether the build includes V8 or XFA, and whether pdf.js runs with scripting and eval disabled under our CSP | No JS engine in the PDFium build; pdf.js works with `isEvalSupported: false` and `enableScripting: false` (ADR-0006) |
| 13 | CSP and Trusted Types | PDFium glue and pdf.js run under the production CSP, including `require-trusted-types-for 'script'` | No violations, or a documented, contained policy |

**Reject or revise** if PDFium fails row 1, 4, 5 or 11, or if row 9 cannot fit the budget. Possible outcomes then: pdf.js as the primary renderer with PDFium only as a lazy editing pack, or reopening the commercial-licence question in ADR-0003 §6 point 3 through a new ADR. If only row 7 or 8 fails, the likely fix is to build the text layer from PDFium glyph boxes instead of pdf.js, which would be a new ADR superseding point 2 of this one.

## 7. Open questions
1. **Is pdf.js needed in the viewer at all?** **Answered (2026-12-10): no.** Row 7 failed (mean IoU 0.740 < 0.8), pdf.js extracts wrong text on the Arabic files (so its copy and find would be wrong there), and it costs a second parse and +14–24 MB per document. pdf.js becomes a test-only cross-check renderer (§3 point 2). Evidence in §8.
2. **pdf.js in the precache budget.** **Answered:** with pdf.js core and decoders the core engines would be 3.83 MB brotli (4.96 gzip), inside the budget, but pdf.js is no longer shipped, so the core is 3.29 MB brotli (4.29 gzip) (Measured, §8 row 9).
3. **New.** Does the PDFium-built text layer reach the accessibility of pdf.js's? Not measured; P1-17 must test it with a screen reader before release.

## 8. Evidence (P0-03, 2026-12-10)

Measured in headless Chromium 158 under the production CSP, Trusted Types and COOP/COEP, on a 4 vCPU cloud machine (not the PRD reference laptop; no Firefox or Safari). Full tables, method and deviations: [P0-03 spike report](../spikes/P0-03-engine-spikes.md#2-spike-a-adr-0002-6-row-by-row).

| # | Result | Verdict |
|---|---|---|
| 1 | Time to first page, 1,000-page file: PDFium 148 ms median of 5 cold runs (max 168) | Pass |
| 2 | Median ms/page on 72 pages: 150 DPI PDFium 40.2 vs pdf.js 41.8; 300 DPI 78.8 vs 54.1. PDFium rasterisation alone 16.8 / 27.6; the rest is the pixel hand-off | Pass at 150 DPI; not met at 300 DPI (fix in P1-10) |
| 3 | Thumbnails: 851–1,239 pages/s with 1–4 PDFium workers (pdf.js ≈ 230) | Pass |
| 4 | 72 pages, mean SSIM 0.988; 13 below 0.98, all "both acceptable" by eye against poppler; PDFium wrong 0, pdf.js wrong 0. Requires the fallback fonts and form-fill environment (§3 point 5) | Pass, conditional |
| 5 | 33 damaged/encrypted files: no hang, no crash; same outcomes as pdf.js | Pass |
| 6 | Mean CER 0.0185 (pdf.js 0.050); worst Arabic file 0.233 (pdf.js 1.150); needs C0 filtering | Pass |
| 7 | IoU 0.740 (x-only 0.998, y-only 0.742); Arabic spans unmatched because pdf.js text differs | **Fail** → §3 point 2 revised |
| 8 | Heap 20.6 MB (1,000 pages) / 268.8 MB (100 MB file); second parser +14–24 MB; 500 MB not measured | Pass (partial) |
| 9 | PDFium 2.51 MB brotli; core 3.29 MB (3.83 with pdf.js) | Pass |
| 10 | No MT build exists; worker pool same throughput with and without COI (Chromium only) | Partial → §3 point 4 revised |
| 11 | Forms fill/read/flatten, annotations read/write, page objects, passwords: all through PDFium | Pass |
| 12 | No V8 in the binary; XFA not loaded; pdf.js without eval and scripting | Pass |
| 13 | Zero CSP or Trusted Types violations from either engine in 270 page loads; one `createScriptURL` allow-list policy for workers | Pass |

No reject condition in §6 was triggered (rows 1, 4, 5, 9 and 11 pass).
