# AnyPDF benchmark (P0-07)

Dev-only tooling. Nothing in `bench/` is served to users. It has three parts:

- **Corpus**: 207 synthetic files (204 committed, 3 large ones built on demand). Each has a provenance entry in `corpus/manifest.json` and ground truth in `corpus/truth/`.
- **Metrics** (`src/metrics/`): pure functions for CER/WER, reading order, word-box IoU, table cell F1, SSIM, pixel diff, compression ratio, redaction leakage and the PDF→DOCX fidelity score.
- **Harness** (`src/harness/`): runs engine adapters on the corpus and writes `results/<date>.json` and `results/<date>.html`.

## Commands

```bash
pnpm bench:fonts                 # once: fetch the Noto fonts (sha256-locked) into bench/.cache/fonts
pnpm bench:corpus                # rebuild the committed corpus (needs the fonts and Playwright's Chromium)
pnpm bench:corpus --large        # also build the large on-demand files (about 120 MB, gitignored)
pnpm bench:corpus --no-browser   # rebuild only files that don't need Chromium
pnpm bench:corpus --only tables  # ids or categories containing the text
pnpm bench                       # run the built-in adapters on the corpus
pnpm bench --adapter ./my-engine.ts --task open,extract-text --only scanned
```

`--only` builds any subset; files it doesn't select keep their manifest entry. The build checks the fonts before writing anything, and only when a selected file needs them: `pnpm bench:corpus --large --only large` works without `pnpm bench:fonts`. `corpus.test.ts` also checks that every uncompressed or Flate image in the committed PDFs holds exactly Width × Height × components × bits / 8 bytes.

`pnpm bench` needs no fonts, browser or network. It reads the committed files, checks each sha256 against the manifest, and skips generated files that haven't been built (they are listed in the report). It exits with status 1 when a committed file is missing or changed.

## Corpus

| Category | Files | What it covers |
|---|---|---|
| text | 17 | A 30-section report and a 1-page version, Letter size, two columns, headers and footers, lists and headings, Standard 14 and Type 3 fonts, rotated and mixed page sizes, page boxes, huge and tiny pages, blank pages, vector graphics, PDF 1.3 and 2.0 |
| multilingual | 16 | The 12 v1.0/v1.1 locales (en, es, fr, de, pt-BR, ar, hi, zh-Hans, ja, he, ko, ru), mixed-direction text, all scripts on one page, and non-embedded CJK fonts |
| scanned | 31 | Rendered scans: clean 1-bit and greyscale, 150 and 200 DPI, ±skew, sideways and upside down, blur, noise, heavy JPEG, a camera-like photo, a table, two columns, 5 pages, 11 languages (clean, plus noisy Arabic and Hindi), an OCR'd scan with an invisible text layer, and a born-digital + scan mix. Word boxes are in image pixels |
| damaged | 23 | Truncation, bad startxref, shifted offsets, no xref, missing Root or page objects, wrong /Length, corrupt Flate, page-tree cycle, wrong /Count, garbage before or no header, zero pages, empty file, HTML and ZIP named .pdf, deep nesting, a decompression bomb, duplicate objects, a bad xref-stream /W, a broken /Prev chain, and loose objects with no structure. Each has an expected outcome and error class |
| office | 19 | DOCX (lists, tables with merged cells, images, columns, header/footer/footnote, links, Arabic RTL, CJK, Hindi), XLSX (formulas, dates, merges, a wide sheet), PPTX (bullets, image, table, speaker notes, 20 slides) |
| images | 14 | JPEG (with EXIF orientation 6, and a 24 MP one), WebP, PNG (RGBA, 16-bit, palette, grey), animated GIF, BMP, TIFF (single and 3-page), ICO, SVG |
| other-inputs | 12 | UTF-8 and UTF-16LE text, log, TypeScript, Markdown, HTML, CSV, JSON, XML, RTF, e-mail (.eml), EPUB 3 |
| structure | 12 | Outline and named destinations, links, annotations, attachments, page labels, XMP, optional content, JavaScript, launch and submit actions, object streams, incremental update, inherited attributes |
| tagged-pdfa | 12 | A basic structure tree, PDF/A-1b, 2a, 2b, 2u and 3b (with an associated file) candidates, a PDF/A claim with a non-embedded font (negative control), a PDF/UA-1 claim, and four tagged PDFs printed by Chromium (en, ar, ja, hi) |
| images-in-pdf | 11 | JPEG q95 photos, a Flate RGB photo, a bitonal scan, CMYK, indexed palette, soft-mask alpha, 16-bit, an oversampled image, many small images, duplicates, and unused image objects |
| encrypted | 10 | RC4-40 (R2), RC4-128 (R3, also with an xref stream), AES-128 (R4, also with plain metadata), AES-256 (R6, also with a Unicode password), owner-only restrictions, and an unknown security handler |
| tables | 10 | Ruled, unruled, zebra, merged header, outer border only, multi-page with repeated header, landscape, RTL, CJK, two tables with text |
| forms | 9 | AcroForms empty with appearances, filled, and with NeedAppearances; a JavaScript calculation; field flags; hierarchical names; an empty signature field; XFA hybrid; a drawn form with no fields |
| redaction | 7 | `SECRET-MARKER-*` strings in plain text, under a fake black box, in hidden text, in metadata and annotations, in an earlier revision, in an attachment, and in an image. A redaction tool must remove every one |
| large | 4 | 1,000 pages (committed); 2,500 and 10,000 pages and a 100 MB image-heavy file (generated) |

Purposes (`open`, `extract-text`, `ocr`, `tables`, `pdf-to-docx`, `compress`, `redaction`, `office-to-pdf`, `images-to-pdf` and others) choose which files each harness task runs on.

### Where the files come from

Every file is **synthetic**: the code in `src/corpus/sets/` writes it, using the writers in `src/gen/`. No file is downloaded, so there are no source URLs to record. The writers are our own code, written from the specifications:

- **PDF**: objects, xref tables and streams, object streams, incremental updates, and the Standard security handler. RC4 and AES are written from ISO 32000; AES itself uses `node:crypto`.
- **Fonts** in PDFs are shaped and subset with fontkit 3.0.0 (MIT, a dev dependency).
- **OOXML, ZIP, PNG, BMP, TIFF, GIF, ICO, EPUB, RTF and MIME** are written from their specifications.
- **JPEG, WebP, scans and the Chromium-printed tagged PDFs** come from headless Chromium (Playwright's build). Each manifest entry records the Chromium version in `provenance.tool`.

Content is invented: English sentences about a fictional paper archive, short hand-written passages per language, tables of made-up stock counts, and procedural images (gradients, shapes, noise). The only contact details are placeholders: `sample.person@example.org` (RFC 2606), 555-01xx numbers and "1 Example Street, Testville".

### Licences

- **Generated files**: Apache-2.0, like the repository.
- **Files that embed font subsets**: listed as `Apache-2.0 AND OFL-1.1`, with the fonts named in `provenance.contains`. The fonts are Noto (OFL-1.1) from google/fonts at the commit pinned in `corpus/fonts.lock.json`.
- **Reserved Font Names**: Noto Sans SC, JP and KR reserve the name "Source" (Adobe Source Han Sans); the other Noto fonts here reserve none. The subsets fontkit writes have no `name` table (only head, hhea, loca, maxp, prep, glyf and hmtx), and the PDFs name them `<tag>+NotoSansSC-Regular` and so on, so no reserved name is used (checked 2026-12-10).
- **Weight**: Noto Sans Hebrew, SC, JP and KR are variable fonts whose default instance is Thin. The writer subsets their Regular instance, like the other fonts.
- **The fonts themselves are not committed.** `pnpm bench:fonts` fetches them and checks their sha256.
- OFL-1.1 is "with-care" in `tools-cli/licence-policy.json`. That applies to what ships to users, and the corpus never ships.

### Storage

- Committed files are at most 2 MiB each, about 27 MB in total including truth.
- The three `storage: "generated"` files and their truth are gitignored. They are deterministic (no compression, so the bytes don't depend on the zlib version), and the manifest keeps their sha256 so the harness can check a local build.
- **Determinism:** rebuilding gives identical bytes for every file that doesn't use Chromium. Chromium output can change with the Chromium version, so those files are committed and only rebuilt on purpose. The Chromium-printed PDFs have their dates and structure IDs pinned, so they rebuild identically with the same Chromium version.

### Personal data

`pnpm bench:corpus` scans every committed file and truth file (`src/corpus/pii.ts`). It looks for:

- e-mail addresses outside example domains;
- phone numbers other than 555-01xx;
- SSN-like, Luhn-valid card-like, IBAN-like and 12-digit ID-like numbers;
- health-record words.

The build fails on any finding. `src/corpus/corpus.test.ts` runs the same scan in `pnpm test`.

## Harness

An **adapter** (`src/harness/types.ts`) implements some tasks:

| Task | Runs on | Scored with |
|---|---|---|
| `open` | every PDF | opens or not as expected, page count, error class |
| `extract-text` | PDFs with text truth | CER (page by page when page counts match), WER, reading order |
| `ocr` | scans | CER, WER, reading order, word-box IoU and word F1 (IoU ≥ 0.5, same text) |
| `tables` | files with table truth | cell F1 (same row, column and text) |
| `pdf-to-docx` | `pdf-to-docx` files | fidelity = 0.4 text + 0.2 order + 0.25 tables + 0.15 images (absent parts reweighted); passes at ≥ 0.90 |
| `compress` | `compress` files | size ratio (SSIM comes with a renderer adapter) |
| `redaction` | the redaction set | leaked secrets in the raw bytes, UTF-16, inflated streams and extracted text (target 0) |
| `convert-to-pdf` | office, images and other inputs | output is a PDF, with the expected page count where known |

Built-in adapters:

- `oracle` returns the truth. It is a self-check, and every score must be 1.
- `baseline-sniff` is a byte-pattern `open` check, the floor any engine must beat.

Engines (P0-03 onwards) are passed as a module whose default export is an `Adapter`: `pnpm bench --adapter path/to/adapter.ts`. Adapters never see the truth.

## Not covered yet

- **HEIC, AVIF and JPEG XL inputs**: there is no licence-clean encoder in the toolchain, so these wait for the engine that decodes them.
- **PDF/A and PDF/UA files claim conformance but are not yet checked with veraPDF.** Their manifest descriptions say so. The veraPDF pass rate comes with the PDF/A task.
- **Missing scripts and layouts**: vertical CJK text, Thai and other complex scripts outside the v1.x locales.
- **Visual metrics in the harness** (SSIM for compression and Office→PDF) need a renderer adapter. The SSIM function itself is in `src/metrics/image.ts`.
- **Real-world documents**: none yet. Public-domain files can be added with `origin: "public"`, `sourceUrl`, `retrieved` and the licence; check the licence against ADR-0003 first.

During development the files were checked with poppler (`pdfinfo`, `pdftotext`, `pdftoppm`), LibreOffice (Office inputs) and Pillow (images). These tools are not dependencies (poppler is GPL): use them locally for spot checks only.
