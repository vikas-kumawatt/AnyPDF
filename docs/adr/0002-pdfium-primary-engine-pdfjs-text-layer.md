# ADR-0002: PDFium WASM as the primary engine, with pdf.js for the viewer text layer

- **Status:** **Proposed** (2026-12-09). Becomes Accepted or Rejected when the P0-03 spikes report their numbers (§6). Until then nothing may be built that only works with PDFium; code goes through the capability interfaces as usual.
- **Task:** P0-10 (written), P0-03 (decides) · **Related ADRs:** [ADR-0003](0003-licence-and-engine-policy.md) (licence policy), [ADR-0006](0006-never-execute-pdf-javascript.md) (no PDF JavaScript)

**Labels.** **Verified** means checked against a named source. **Inferred** means reasoned, not yet measured. Every performance and fidelity statement in this ADR is Inferred: that is why it is Proposed.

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

### (b) PDFium compiled to WASM as the primary engine, pdf.js for the viewer text layer (proposed)
- PDFium (BSD-3 / Apache-2.0; wrapper licence to verify in P0-02) is Chromium's PDF engine: render, text with glyph boxes, annotations, forms, page objects, editing, flattening ([architecture §4.1](../../architecture.md#41-candidate-engines-and-licences)). Builds exist (for example `@embedpdf/pdfium`) or we build our own with Emscripten (P0-12).
- pdf.js is kept for what it does best: the text layer for selection and search, find, and accessible rendering in the viewer ([architecture §6.3](../../architecture.md#63-viewer-and-editor)), plus cross-check rendering in tests.
- Document assembly stays with pdf-lib, structure operations with qpdf; those are separate decisions in architecture §4.1 and not part of this ADR.

### (c) MuPDF WASM
- Strongest single engine for rendering, XPS/EPUB/CBZ and redaction, but AGPL. Excluded by ADR-0003. Listed only because it is the obvious alternative.

### (d) pdf-lib plus pdf.js, no native engine
- pdf-lib can assemble and edit structure but doesn't render; pdf.js renders but doesn't edit. Text editing (EDT-02), flattening and redaction would need us to write a content-stream engine ourselves (Inferred). Rejected as too much scope.

## 3. Decision (proposed)

1. **PDFium WASM is the primary engine** for `Loader`, `Renderer`, `TextExtractor`, `ContentEditor` and `FormEngine` ([architecture §4.2](../../architecture.md#42-capability-interfaces-sketch)). Packaged in `packages/engine-pdfium`, loaded in the core PDF worker and the render pool.
2. **pdf.js provides the viewer text layer**, find and accessible rendering, and is the second renderer used to cross-check outputs in tests.
3. Both sit behind the capability interfaces, and the `EngineRegistry` maps capabilities to engines, so the choice can be reversed per capability without touching tools.
4. Multithreaded PDFium where `crossOriginIsolated` is true; a single-threaded build otherwise ([architecture §4.3](../../architecture.md#43-memory-model)).

## 4. Consequences (if accepted)

**Good**
- One permissive engine covers render, text, forms, annotations and editing, which is most of the P0 and P1 tools.
- Rendering fidelity of the engine shipped in Chrome, which many users already compare against (Inferred).
- pdf.js keeps its mature text-layer and accessibility behaviour in the viewer, which we would otherwise have to rebuild.

**Bad**
- **Two parsers on the viewer path.** The viewer opens each file in PDFium (raster) and pdf.js (text layer): two parses, two heaps, and text-layer boxes that can drift from the raster when the engines disagree on font metrics (Inferred). P0-03 measures this (§6).
- PDFium bundles third-party C libraries (FreeType, libjpeg-turbo, OpenJPEG, lcms, zlib, libpng), each with its own notice duty, and the wrapper's licence is unverified (ADR-0003 §4, P0-02).
- wasm32 limits the heap to about 4 GB (lower on iOS), which caps what PDFium can hold in memory and makes the page-streaming design in architecture §4.3 mandatory (PRD §10).
- A custom Emscripten build is likely (P0-12) to control size, threads and the JS engine flag (ADR-0006), which is ongoing maintenance.

## 5. Follow-ups
- **P0-02:** licence of the PDFium build or wrapper and of every library compiled into it.
- **P0-03(a):** the measurements in §6; spike report in `docs/spikes/`; this ADR moved to Accepted or Rejected in the same PR.
- **P0-12:** reproducible PDFium WASM build with sha256 and provenance.
- **P1-10:** PDFium adapter. **P1-17:** viewer (pdf.js text layer).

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
1. **Is pdf.js needed in the viewer at all?** PDFium already gives glyph boxes, so a text layer built from PDFium data would avoid the second parse and the alignment risk in §4. pdf.js would then be a test-only cross-check renderer. The architecture chose pdf.js for its mature selection, find and accessibility behaviour; rows 7 and 8 in §6 are there to show whether that benefit is worth the cost. Not changing the decision now.
2. **pdf.js in the precache budget.** Architecture §7 lists PDFium, pdf-lib and qpdf as the precached core engines but not pdf.js, which the viewer needs offline from day one. Row 9 should size the budget with pdf.js included.
