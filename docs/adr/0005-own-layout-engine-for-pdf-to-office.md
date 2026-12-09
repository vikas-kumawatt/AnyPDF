# ADR-0005: Our own layout engine for PDF → Office

- **Status:** Accepted (2026-12-09). The direction was first recorded on 2026-12-07 ([memory.md](../../memory.md), "PDFCraft's engine mix…": "Our own TS layout engine replaces pdf2docx").
- **Task:** P0-10 · **Implemented in:** Phase 9 (P9-01 to P9-09) · **Related requirements:** CFP-02, CFP-03, CFP-04, CFP-07, CFP-15 · **Related ADRs:** [ADR-0003](0003-licence-and-engine-policy.md), [ADR-0002](0002-pdfium-primary-engine-pdfjs-text-layer.md)

**Labels.** **Verified** means checked against a named source. **Inferred** means reasoned, not yet tested. The licences of pdf2docx and PyMuPDF are as ADR-0003 records them (to verify in P0-02).

---

## 1. Context

PDF → Word, PowerPoint, Excel, HTML, Markdown and EPUB are among the most used tools on every competitor site, and the hardest to do well. A PDF has no paragraphs, tables or reading order: only positioned glyphs, paths and images. Rebuilding structure is a layout-analysis problem.

PRD §10 lists "PDF→Office quality is hard" as a core risk, and PRD §7 sets measurable targets: PDF→DOCX fidelity ≥ 0.90 on the office-like set; table cell F1 ≥ 0.90 (ruled) and ≥ 0.80 (unruled). Scanned pages must go through OCR first and feed the same engine (CFP-02, P9-04).

PDFCraft does this with pdf2docx, python-docx, python-pptx and openpyxl running on PyMuPDF inside Pyodide, about 62 MB in `public/pymupdf-wasm` (Verified, [memory.md](../../memory.md), 2026-12-07).

## 2. Options considered

### (a) pdf2docx in Pyodide (PDFCraft's approach)
- Proven to produce usable DOCX.
- **Licence:** pdf2docx depends on PyMuPDF, which is AGPL-3.0 or commercial, and its own licence may be GPL (to verify in P0-02). Both are forbidden in anything we ship ([ADR-0003 §6.2](0003-licence-and-engine-policy.md#62-forbidden-in-anything-shipped-to-users)).
- **Size and speed:** a Python runtime in WASM plus wheels is about 62 MB with a long cold start (memory.md quick rule 9: avoid Pyodide on core paths).
- DOCX only; PPTX and XLSX need separate libraries with separate logic.

### (b) PyMuPDF / MuPDF directly
- Good text and block extraction, but AGPL. Forbidden by ADR-0003.

### (c) LibreOffice WASM importing the PDF
- Already planned as a lazy pack for Office → PDF (CTP-03..06). Its PDF import produces drawing-style documents with positioned text boxes rather than flowing paragraphs and real tables, which is not what "editable Word" users expect (Inferred). Still useful as a converter from our DOCX to ODT and RTF (P9-09).

### (d) A commercial conversion SDK or API
- Server APIs break the no-server rule (PRD §1.1). A licensed WASM SDK would need a new ADR under ADR-0003 §6 point 3, and no budget exists (D-04 undecided).

### (e) Our own layout engine in TypeScript (chosen)
- `packages/layout` turns engine output into a neutral **DocModel**; `packages/writers` turn the DocModel into each format ([architecture §6.6](../../architecture.md#66-pdf--office-layout-engine-packageslayout)).

## 3. Decision

1. **We write our own layout engine** (`packages/layout`) in TypeScript, running in a worker. Input: glyph runs from PDFium (Unicode, bounding box, font name and flags, size, colour), vector paths and images, through the `TextExtractor` and related capabilities; OCR words for scanned pages.
2. Pipeline: words and lines (baseline clustering) → columns (XY-cut plus whitespace analysis) → paragraphs (alignment, indentation, spacing) → headings (relative size and weight) → lists (bullet and numbering patterns) → **tables** (lattice from ruling lines, stream mode from text alignment, merged cells) → headers and footers (repeated across pages) → hyperlinks (from annotations).
3. Output is a versioned **DocModel** (JSON). Writers produce DOCX, PPTX, XLSX/CSV, HTML, Markdown and EPUB from it, using the permissive `docx`, `pptxgenjs` and `exceljs` libraries. Two DOCX modes: "Editable flow" and "Exact layout" (absolutely positioned frames).
4. ODT and RTF are produced either by native writers or by converting our DOCX through the LibreOffice pack (P9-09).
5. **Quality is managed by the benchmark,** not by judgement: every change to `packages/layout` runs the PDF→DOCX fidelity and table F1 metrics (PRD §7) and records the delta in the PR.

**Why.** Two independent reasons, each sufficient:
- **Licence:** the off-the-shelf route (pdf2docx, PyMuPDF) is AGPL or GPL and cannot ship under ADR-0003.
- **Quality and benchmark:** owning the algorithm is the only way to tune it against our benchmark and beat competitors on the metric we publish (P13-04). One DocModel also gives every output format and the OCR path the same structure, instead of three libraries with three different ideas of a table. And we avoid a 62 MB Python runtime on a core path.

## 4. Consequences

**Good**
- Permissive, small (TypeScript plus small writer libraries), loads fast, runs in a worker with no Python runtime.
- One structure model shared by DOCX, PPTX, XLSX, HTML, Markdown, EPUB, extract-tables (CFP-15) and, later, accessibility tagging.
- Improvements are measurable per PR, and the published comparison (P13-04) rests on our own engine.

**Bad**
- **This is the largest and riskiest piece of original engineering in the project.** Layout analysis has a long tail (multi-column magazines, rotated text, nested tables, footnotes, right-to-left and vertical CJK text). Phase 9 has nine tasks for it, and the 0.90 fidelity target may take longer than planned (Inferred).
- Quality depends on glyph data from PDFium (ADR-0002, still Proposed). If ADR-0002 is rejected, the adapter's text source changes, though the DocModel does not.
- We must not look at pdf2docx or PDFCraft code while writing this (ADR-0003 §5); algorithms come from published layout-analysis literature and the PDF specification.
- The benchmark metrics must be precisely defined before Phase 9 starts, or "≥ 0.90" means nothing.

## 5. Follow-ups
- **P0-02:** confirm the licences of pdf2docx and PyMuPDF for the record.
- **P0-07:** benchmark corpus with an office-like set and ruled and unruled tables, with ground truth; define the PDF→DOCX fidelity score (text accuracy, reading order, table structure, image presence) and the cell-F1 computation.
- **P9-01 … P9-09:** DocModel, table detection, writers, scanned path, tools.
- **P7-03:** OCR words in the format the layout engine consumes.
