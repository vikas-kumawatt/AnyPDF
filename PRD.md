# AnyPDF: Product Requirements Document

| | |
|---|---|
| Product | AnyPDF, a PDF toolkit delivered as an installable web app (PWA) |
| Version of this doc | 0.2.1 (draft). v0.2 adds the monochrome token-driven design, multi-language support at P0 and SEO requirements at P0. v0.2.1 states that PDF JavaScript is never executed (§6.3, EDT-06; ADR-0006) |
| as_of | 2026-12-11 |
| Owner | _TBD (product owner)_ |
| Status | Draft, needs review of the open decisions in §11 |

Companion documents: [architecture.md](architecture.md) · [design.md](design.md) · [Development.md](Development.md) · [phase.md](phase.md) · [tasks.md](tasks.md) · [memory.md](memory.md)

---

## 1. Summary

AnyPDF does everything the leading PDF websites do (iLovePDF, Sejda, Smallpdf, PDF24, Stirling-PDF, PDFCraft and others), entirely on the user's device. No file is ever uploaded, and no server does any processing. You load it once from a static host, can install it, and it works offline from then on.

We aim to beat every competitor on **output quality** (compression, OCR, conversions, redaction, editing fidelity), not only on tool count.

### 1.1 What "fully local, no cloud, no server" means

| Allowed | Not allowed |
|---|---|
| A static host or CDN serves the app's files (HTML/JS/WASM/fonts/models), the same way any website is delivered. | Any backend that receives, processes, stores or logs a user's file or file content. |
| Large optional components, such as OCR language packs, the office converter or AI models, are downloaded **from our own origin** on first use and then cached for offline use. | Third-party APIs for conversion, OCR, AI or analytics. |
| A strict Content-Security-Policy (`connect-src 'self'`) enforces this technically. | Telemetry, crash reporting with file data, and ads. |
| One documented, **opt-in** exception: an RFC 3161 timestamp server (TSA) for digital signatures, which sends only a hash of the document and is off by default. | Any silent network call that has not been disclosed. |

The CSP is the proof: if the code tried to send a file anywhere, the browser would block it.

## 2. Goals and non-goals

### Goals
1. **Superset of features.** Every tool listed in §5 exists, covering everything PDFCraft has plus the tools from iLovePDF, Sejda, PDF24, Smallpdf and Stirling-PDF.
2. **Best-in-class quality.** We measure it against a benchmark corpus (§7) and publish the results.
3. **Privacy you can verify.** The CSP blocks outbound requests, there is no account and no telemetry, and the app works with the network off.
4. **Fast.** Heavy work runs in Web Workers and WASM, the UI never freezes, and large files stay manageable (§6).
5. **A good PWA.** Installable, works offline, registers as a file handler ("Open with AnyPDF"), accepts shares on Android, and has keyboard shortcuts and batch mode.
6. **Built for everyone.** WCAG 2.2 AA, right-to-left languages, and multiple UI languages from launch (§6.5).
7. **Found by search.** Every tool, format and guide page is pre-rendered, localised and fully optimised for search engines (§6.7). Organic search is the main way users will find AnyPDF.
8. **A consistent visual identity that is easy to change.** The UI is monochrome. Headings use Playfair Display and body text uses Instrument Sans. Every visual value comes from design tokens (§6.8).

### Non-goals (v1)
- Accounts, cloud storage, sync or collaboration.
- Converting a web page from a URL. Browsers block cross-origin fetches (CORS), so this can't work without a server. We provide **HTML file and pasted HTML → PDF** instead, and show a "Print → Save as PDF" helper for live pages.
- Desktop-native builds. The architecture keeps a Tauri wrapper possible later, but it isn't in scope.
- Breaking DRM or recovering unknown passwords. "Unlock" requires the user to supply the password. Removing an owner-password restriction is allowed, with a notice that the user must have the right to do so.

## 3. Users and use cases

| Persona | Typical jobs |
|---|---|
| Office worker | Merge, split, compress for email, convert Word↔PDF, sign, fill forms |
| Student | Scan notes, OCR, compress, convert to and from PowerPoint |
| Legal or compliance professional | Bates numbering, real redaction, PDF/A, digital signatures, compare versions |
| Healthcare or finance (regulated data) | Redact identifiers, sanitize, encrypt, all without uploading. Our privacy model is the selling point. |
| Designer or print shop | Imposition (booklet, n-up, poster), crop and trim boxes, colour and greyscale, flatten |
| Power user or IT | Batch processing, saved workflows, watch folders, keyboard-driven use |

## 4. Competitive baseline

### 4.1 Sources and confidence
- **PDFCraft** (github.com/PDFCraftTool/pdfcraft): **verified** by reading the repository on 2026-12-07. It has 132 tool IDs in `src/config/tools.ts`, is built on Next.js 15 with pdf-lib, pdf.js, PyMuPDF through Pyodide (WASM), a LibreOffice WASM build, qpdf WASM, coherentpdf and tesseract.js, and is **licensed AGPL-3.0**.
- **iLovePDF, Sejda, ihatepdf.cv, PDF24, Smallpdf, Stirling-PDF**: **verified on 2026-12-09** (task P0-04) by reading each site's public tool index; no file was uploaded to any of them. Sources: iLovePDF (IL): https://www.ilovepdf.com/ (home page tool grid), 32 tools mapped; Sejda (SJ): https://www.sejda.com/ (home page grid and footer "All tools" list; /pdf-tools returned 404), 43 tools mapped; ihatepdf.cv (IH): https://www.ihatepdf.cv/ (home page tool list), 53 tools mapped, 3 out of scope; PDF24 (P24): https://tools.pdf24.org/en/all-tools, 113 tools mapped, 13 out of scope; Smallpdf (SP): https://smallpdf.com/pdf-tools, 48 tools mapped; Stirling-PDF (ST): github.com/Stirling-Tools/Stirling-PDF, `home.*` tool titles in `frontend/public/locales/en-GB/translation.toml` on `main` (the README has no tool list and docs.stirlingpdf.com was not reachable), 64 tools mapped, 6 out of scope. Every competitor tool maps to an AnyPDF ID or is listed as out of scope, with the reason, in Appendix B. Limits: each count is what the index page showed on that date (sites add tools often; P15-99 re-checks), and Stirling-PDF's list comes from its UI translation file because its README links out to docs we could not reach.

### 4.2 Where competitors fall short (our opportunities)
| Gap | Who has it | AnyPDF answer |
|---|---|---|
| Files uploaded to servers | iLovePDF, Smallpdf, Sejda web | All processing happens locally, enforced by the CSP |
| Free-tier limits (files/hour, size, pages) | iLovePDF, Sejda, Smallpdf | No limits other than device memory |
| Very large runtimes (~75 MB LibreOffice, ~62 MB Pyodide) loaded eagerly or cached poorly | PDFCraft | Lazy loading on demand, an offline-pack manager, progress UI, and storage in the Origin Private File System (OPFS) |
| AGPL engines everywhere, which constrain licensing | PDFCraft | Engines sit behind an adapter layer with a permissive-licence default (§11, D-01) |
| Compression either loses quality (rasterising) or barely shrinks the file | Most | Per-image analysis, MozJPEG/JPX/JBIG2, font subsetting, deduplication, and a target-size mode with a visual quality check |
| OCR text layer misaligned, poor quality on bad scans | Many | Pre-processing (deskew, binarise, denoise), the best models, and text placed with per-word geometry |
| "Redaction" that only draws black boxes | Several | Real content removal, plus automatic verification that redacted text is no longer extractable |
| Weak PDF→Word layout | Most local tools | Our own layout-analysis engine with a fidelity benchmark |
| Tools don't chain | Most web tools | Every tool works in batch mode and as a workflow step |

## 5. Feature catalog (functional requirements)

Every tool **must** meet the requirements common to all tools (§5.0). Each tool has a stable ID used in the code, the URL (`/tools/<id>`), tasks and tests. In the source column, `PC` = PDFCraft, `IL` = iLovePDF, `SJ` = Sejda, `IH` = ihatepdf.cv, `P24` = PDF24, `SP` = Smallpdf, `ST` = Stirling-PDF (all **verified**: PDFCraft on 2026-12-07, the others on 2026-12-09, see §4.1 and Appendix B), and `NEW` = no verified source lists a matching tool (our addition). A code means that competitor's public tool index lists a tool that maps to the row; capabilities inside a broader tool (for example "edit existing text" inside a general editor) are not counted. Priority: **P0** = v1.0 launch blocker, **P1** = v1.0 target, **P2** = post-launch (v1.x).

### 5.0 Requirements common to all tools
- R-C1: Multiple input files where it makes sense, added by drag and drop, file picker, paste, the file-handler API or the share target.
- R-C2: A **live preview** of the result before download (thumbnails or before/after view) where the output is a PDF or image.
- R-C3: Runs in a Worker with a progress indicator, can be cancelled, and the UI stays responsive.
- R-C4: **Batch mode.** The same options apply to N files, and the output is N files or a ZIP.
- R-C5: Can be used as a **workflow step** (typed inputs and outputs).
- R-C6: Preserves everything the tool doesn't need to touch: bookmarks, links, form fields, metadata, page labels, attachments, tags and structure where possible. A tool that can't preserve something must say so in its UI.
- R-C7: Every PDF output passes a structural check (qpdf `--check`) in CI tests.
- R-C8: Encrypted inputs prompt for the password and never fail silently.
- R-C9: Options are remembered per tool, and the user can save named presets.
- R-C10: Outputs get sensible file names (`<name>-merged.pdf`, and so on). A naming pattern can be set.
- R-C11: Errors are explained in plain language with a suggested fix, never as a raw exception.
- R-C12: Fully usable by keyboard and screen reader.

### 5.1 Organize (ORG)
| ID | Tool | Key requirements | Src | Pri |
|---|---|---|---|---|
| ORG-01 | Merge PDF | Many files, reorder by drag, page-level selection per file, keep and merge bookmarks (one top-level bookmark per file, optional), merge form fields without name clashes, add a table of contents (optional) | PC IL SJ IH P24 SP ST | P0 |
| ORG-02 | Split PDF | Modes: by ranges, every N pages, extract every page, odd/even, **by file size (MB)**, **by bookmarks (level N)**, **by text match/regex**, **by blank separator pages**, **by QR or barcode separator sheets**, in half (see ORG-12) | PC IL SJ IH P24 SP ST | P0 |
| ORG-03 | Extract pages | Range syntax (`1-3,5,8-`), visual selection, output to one file or separate files | PC SJ IH P24 SP ST | P0 |
| ORG-04 | Delete pages | Visual selection, ranges, "delete blank pages" shortcut | PC IL SJ IH P24 SP ST | P0 |
| ORG-05 | Organize pages | Grid with drag reorder, multi-select, rotate, duplicate, delete, insert blank or from another file, undo/redo, zoomable thumbnails | PC IL SJ IH P24 SP ST | P0 |
| ORG-06 | Rotate PDF | 90/180/270 on all or selected pages, **lossless** (changes the `/Rotate` entry only), preserves forms and links | PC IL SJ IH P24 SP ST | P0 |
| ORG-07 | Rotate by any angle | For straightening by eye, with a preview overlay and grid | PC | P1 |
| ORG-08 | Reverse pages | | PC | P1 |
| ORG-09 | Insert pages | Blank pages or pages from another PDF or image, at a position or after every N pages | PC | P0 |
| ORG-10 | Alternate & mix | Interleave 2..N files, with an option to reverse the second file (for duplex scans) | PC SJ | P1 |
| ORG-11 | Multi-tool workspace | One screen with merge, split, organize, rotate, delete and extract across many files | PC ST | P0 |
| ORG-12 | Divide pages | Split each page into halves or a grid (for scanned two-page spreads), with adjustable split lines and a right-to-left order option | PC SJ P24 ST | P1 |
| ORG-13 | N-up | 2/4/6/8/9/16 pages per sheet, order, margins, borders, sheet size | PC SJ P24 ST | P1 |
| ORG-14 | Booklet / imposition | Saddle-stitch, perfect-bound signatures, creep compensation, duplex preview | PC P24 ST | P1 |
| ORG-15 | Posterize / tile | Split a large page across printable sheets, with overlap, cut marks and labels | PC P24 | P2 |
| ORG-16 | Combine into one page | Stack all pages vertically or horizontally on one long page | PC ST | P2 |
| ORG-17 | Grid combine | Several PDFs or images in a grid layout with spacing. Presets include a photo collage | PC P24 | P2 |
| ORG-18 | Overlay PDFs | Use one PDF as background or foreground on another (letterhead), per-page mapping | PC P24 ST | P1 |
| ORG-19 | Resize pages | Change paper size (A4, Letter, custom) with fit, fill or keep options, add margins, make all pages the same size | PC SJ IH P24 ST | P1 |
| ORG-20 | Page boxes | View and edit MediaBox, CropBox, TrimBox and BleedBox (prepress) | NEW | P2 |
| ORG-21 | Auto-rename | Suggest file names from the title, first heading or date found in the content (batch) | ST | P2 |
| ORG-22 | Bundle as ZIP | Package outputs and handle duplicate names safely | PC IH | P0 |
| ORG-23 | Flip / mirror pages | Mirror pages horizontally or vertically (transparencies, iron-on prints, scans fed the wrong way). Applied as a content transform so text stays vector and selectable | SJ | P1 |
| ORG-24 | Auto-rotate | Detect each page's orientation (OCR orientation detection) and turn it upright with a lossless `/Rotate` change. Review list before applying | ST | P1 |
| ORG-25 | PDF portfolio | Bundle several files into a PDF portfolio (collection) with a cover page. Open and unpack existing portfolios | ST | P2 |

### 5.2 Edit & annotate (EDT)
| ID | Tool | Key requirements | Src | Pri |
|---|---|---|---|---|
| EDT-01 | Edit PDF (add content) | Add text (fonts, size, colour, alignment), images, shapes, lines, arrows, links, whiteout. Objects can be moved and resized. Undo/redo | PC IL SJ IH P24 SP ST | P0 |
| EDT-02 | Edit existing text | Click on existing text to change it in place, **matching the original font** (embedded subset when the glyphs exist, otherwise the closest substitute, with a warning). Reflows within the text block | IH ST | P1 |
| EDT-03 | Find & replace text | Across the whole document, regex allowed, with a preview list | NEW | P1 |
| EDT-04 | Annotate | Highlight, underline, strike-through, squiggly, sticky note, freehand, shapes, text box, callout. Saved as **standard PDF annotations** that other viewers can edit | PC P24 SP ST | P0 |
| EDT-05 | Sign (e-signature) | Draw, type (several fonts), upload, or **photograph** a signature with automatic background removal and ink cleanup. Saved signatures stay on the device. Initials, date stamps, placement on multiple pages | PC IL SJ P24 SP ST | P0 |
| EDT-06 | Fill forms | AcroForm (text, checkbox, radio, dropdown, list, signature field), formatting and calculations for known AcroForm built-ins (e.g. `AFNumber_Format`, `AFSimple_Calculate`) interpreted by our own code, never by executing the PDF's JavaScript (ADR-0006), flatten after filling (optional). Best-effort XFA, with a notice when unsupported | PC IL SJ P24 SP ST | P0 |
| EDT-07 | Create forms | Add and edit fields, tab order, required fields, default values, export values, auto-detect fields from lines and boxes | PC IL P24 ST | P1 |
| EDT-08 | Form logic | Calculations, validation and show/hide rules | PC | P2 |
| EDT-09 | Crop | Visual crop applied to all or selected pages, **auto-crop to content**, crop on odd and even pages separately | PC IL SJ IH P24 SP ST | P0 |
| EDT-10 | Page numbers | Position, format (`1`, `i`, `Page 1 of N`), start number, skip first pages, font, margins, mirroring on facing pages | PC IL SJ IH P24 SP ST | P0 |
| EDT-11 | Bates numbering | Prefix, suffix, zero padding, numbering that continues across a batch, position | SJ | P1 |
| EDT-12 | Header & footer | Left, centre and right slots, with tokens for date, file name, page and total pages | PC SJ IH P24 | P0 |
| EDT-13 | Watermark | Text or image, opacity, rotation, tiling, behind or in front of content, page ranges. Marked as an **artifact** so text extraction and accessibility tools skip it | PC IL SJ IH P24 SP ST | P0 |
| EDT-14 | Stamps | Built-in stamps (Approved, Draft, and so on) and custom stamps, saved as stamp annotations | PC ST | P1 |
| EDT-15 | Bookmarks (outline) | Edit the tree (add, rename, nest, reorder, change target), keeping the zoom and position of each destination. **Generate automatically from headings** (font-size analysis) | PC SJ P24 ST | P1 |
| EDT-16 | Table of contents | Create a linked TOC page from bookmarks or headings | PC | P2 |
| EDT-17 | Page labels | Roman numerals for front matter, prefixes, ranges | PC | P2 |
| EDT-18 | Links | Add, edit and remove links (URL, page, file). Check for dead internal links. Turn plain URLs in the text into links | PC | P1 |
| EDT-19 | Attachments | Add, extract, rename and delete embedded files | PC ST | P1 |
| EDT-20 | Metadata | View and edit Info and XMP data (title, author, subject, keywords, dates, custom fields). Fields not being edited are kept | PC SJ P24 ST | P0 |
| EDT-21 | Layers (OCG) | List layers, toggle visibility, flatten, delete | PC | P2 |
| EDT-22 | Remove annotations | By type, author or page | PC SJ ST | P1 |
| EDT-23 | Export annotations | To XFDF, JSON, CSV or Markdown (a review summary) | PC | P2 |
| EDT-24 | Colours | Invert (dark-mode reading), background colour, text colour, brightness, contrast and saturation | PC IH P24 ST | P1 |
| EDT-25 | Add image | Place an image on chosen pages | ST | P1 |
| EDT-26 | Remove images | Remove all images, or selected ones, from pages | ST | P2 |
| EDT-27 | Remove blank pages | With a sensitivity threshold and a preview of what will be removed | PC ST | P1 |
| EDT-28 | Scan cleanup | Deskew, despeckle, whiten background, remove dark borders, fix contrast on handwriting | PC SJ P24 ST | P1 |
| EDT-29 | Redline review mode | Show the differences between two versions as annotations in the newer one | NEW | P2 |
| EDT-30 | Viewer preferences | Set how the file opens: page layout, page mode (outline, thumbnails), initial page and zoom, hide toolbar or menu, show the document title | P24 | P2 |

### 5.3 Convert to PDF (CTP)
| ID | Tool | Inputs | Src | Pri |
|---|---|---|---|---|
| CTP-01 | Images to PDF | JPG, PNG (with alpha), WebP, AVIF, GIF (first frame or all frames), BMP, TIFF (multi-page), **HEIC/HEIF**, JPEG XL, SVG (as vector), ICO. Page size options (fit image, A4, Letter), margins, orientation, **JPEG passthrough (no re-encoding)** | PC IL SJ IH P24 SP | P0 |
| CTP-02 | Scan to PDF | Camera capture in the PWA: edge detection, perspective correction, colour/greyscale/B&W filters, multi-page, optional OCR | IL IH P24 SP | P1 |
| CTP-03 | Word to PDF | DOC, DOCX, ODT, RTF, WPS. Fonts embedded, links and bookmarks from headings kept | PC IL SJ IH P24 SP ST | P0 |
| CTP-04 | Excel to PDF | XLS, XLSX, ODS, CSV. Fit to page width and choice of sheets | PC IL IH P24 SP ST | P0 |
| CTP-05 | PowerPoint to PDF | PPT, PPTX, ODP. Option to export notes pages | PC IL IH P24 SP ST | P0 |
| CTP-06 | HTML to PDF | An .html file, a folder or ZIP with its assets, or pasted HTML. Page size and margins. (Converting from a URL is a non-goal, see §2) | IL SJ IH P24 SP ST | P1 |
| CTP-07 | Text & code to PDF | TXT, LOG, and source code with syntax highlighting. Monospace option and line numbers | PC IH P24 SP | P1 |
| CTP-08 | Markdown to PDF | GitHub-flavoured Markdown, tables, code, math (KaTeX), themes | PC IH P24 | P1 |
| CTP-09 | JSON / XML / CSV to PDF | Pretty-printed, or as a table | PC IH SP | P2 |
| CTP-10 | Email to PDF | EML and MSG, including headers, inline images, and attachments added as embedded files | PC P24 | P2 |
| CTP-11 | eBook to PDF | EPUB, MOBI, AZW3, FB2. Page size and fonts | PC IH P24 SP | P1 |
| CTP-12 | Comics to PDF | CBZ and CBR | PC | P2 |
| CTP-13 | DjVu to PDF | | PC | P2 |
| CTP-14 | XPS / OXPS to PDF | Depends on the engine-licence decision (D-01) | PC | P2 |
| CTP-15 | PSD to PDF | Flattened composite image | PC | P2 |
| CTP-16 | Create blank PDF | Pick page size, count and template (lined, grid, dotted) | IH | P2 |
| CTP-17 | Other document formats to PDF | Publisher (PUB), ODG, Apple Pages, HWP, OFD, UDF and PostScript. Each format depends on an engine that passes the licence policy (D-01) | P24 SP | P2 |
| CTP-18 | Archive to PDF | Convert every supported file inside a ZIP into one PDF (or one PDF per file), in archive order, with a report of skipped files | SP | P2 |
| CTP-19 | Write PDF | Compose a simple document (headings, text, lists, images, tables) in a local editor and save it as a tagged PDF | IH P24 | P2 |
| CTP-20 | E-invoice (ZUGFeRD / Factur-X) | Make a hybrid PDF/A-3 invoice from a PDF plus its XML, render an XRechnung, UBL or CII XML invoice as a readable PDF, and validate the embedded XML against its profile | P24 | P2 |
| CTP-21 | Invoice maker | Fill in an invoice from local templates (seller, buyer, line items, taxes such as GST or VAT, currency) and export a PDF. Optionally embeds the e-invoice XML through CTP-20. Customer and seller details stay on the device | IH P24 | P2 |

### 5.4 Convert from PDF (CFP)
| ID | Tool | Requirements | Src | Pri |
|---|---|---|---|---|
| CFP-01 | PDF to images | JPG, PNG, WebP, AVIF, TIFF (multi-page), BMP. DPI (72–600), page range, quality, transparent background for PNG | PC IL SJ IH P24 SP ST | P0 |
| CFP-02 | PDF to Word | DOCX (and ODT, RTF). Layout analysis rebuilds paragraphs, headings, lists, multiple columns, **tables**, images, headers and footers, and hyperlinks. OCR runs first on scanned pages. Two modes: "Editable flow" and "Exact layout" | PC IL SJ IH P24 SP ST | P0 |
| CFP-03 | PDF to PowerPoint | PPTX with one editable slide per page (text boxes, images, shapes) | PC IL SJ IH P24 SP | P1 |
| CFP-04 | PDF to Excel | Table detection (ruled and unruled), merged cells, numbers parsed by locale, one sheet per table or per page. Also CSV | PC IL SJ IH P24 SP ST | P0 |
| CFP-05 | PDF to text | Plain text in reading order, with layout-preserving and raw options | SJ IH P24 | P0 |
| CFP-06 | PDF to HTML | Reflowed semantic HTML, or a fixed-layout version | IH P24 | P2 |
| CFP-07 | PDF to Markdown | Headings, lists, tables, links (for LLM and RAG use) | PC IL P24 | P1 |
| CFP-08 | PDF to JSON | Text with coordinates, fonts, structure and metadata | PC | P2 |
| CFP-09 | PDF to SVG | Vector output per page | PC P24 | P2 |
| CFP-10 | PDF to EPUB | A reflowable eBook | IH P24 | P2 |
| CFP-11 | PDF to CBZ | | PC | P2 |
| CFP-12 | PDF to PDF/A | PDF/A-1b, 2b, 3b (and 2u/3u). Fonts embedded, ICC output intent, transparency handled, XMP. **Validated with veraPDF rules in CI** | PC IL P24 SP | P0 |
| CFP-13 | Greyscale | True greyscale conversion of vector content and images, not just a filter | PC SJ P24 | P1 |
| CFP-14 | Extract images | Original image streams extracted **losslessly** (JPEG stays JPEG), with a minimum-size filter and deduplication | PC SJ P24 ST | P0 |
| CFP-15 | Extract tables | Preview tables and choose which to export as CSV, XLSX or JSON | PC | P1 |
| CFP-16 | Extract fonts | Export the embedded font programs, for inspection | NEW | P2 |
| CFP-17 | Split scanned photos | Detect several photos scanned on one page and save each as its own image or page, straightened and cropped | ST | P2 |

### 5.5 Optimize & repair (OPT)
| ID | Tool | Requirements | Src | Pri |
|---|---|---|---|---|
| OPT-01 | Compress PDF | Presets: *Lossless*, *Recommended*, *Strong*, *Extreme*, plus **Target size (e.g. "under 2 MB")** and *Custom*. Techniques: recompress and downsample images per image based on its content (MozJPEG; JPX optional; **JBIG2 for black-and-white scans**; Flate/PNG optimisation), **font subsetting and deduplication**, deduplication of objects and images, removal of unused objects, thumbnails and metadata (optional), object streams. Shows a before/after size, a **visual comparison** and a quality score. Never makes the file larger: if the result is bigger, the original is kept | PC IL SJ IH P24 SP ST | P0 |
| OPT-02 | Optimise for web (linearise) | Fast web view | PC P24 | P1 |
| OPT-03 | Repair PDF | Rebuild the cross-reference table, recover objects, fix broken streams, and if that fails, recover by re-rendering. Reports what was fixed | PC IL SJ IH P24 ST | P0 |
| OPT-04 | Rasterize | Turn pages into images at a set DPI (for compatibility or to defeat copying) | PC P24 | P2 |
| OPT-05 | Text to outlines | Convert fonts to vector paths | PC | P2 |
| OPT-06 | Change PDF version | 1.4 / 1.7 / 2.0 for compatibility | NEW | P2 |
| OPT-07 | Flatten | Merge form fields and/or annotations into the page content (selectable) | PC SJ IH P24 SP ST | P0 |
| OPT-08 | Fonts report & embed | List the fonts used. Embed missing standard fonts | NEW | P2 |
| OPT-09 | OCR PDF | Makes scanned PDFs searchable and selectable. Pre-processing (deskew, binarise, denoise, border removal), 100+ languages including several at once, an invisible text layer placed with word-level geometry, existing text layers detected and skipped. Output: searchable PDF, PDF/A, TXT or hOCR | PC IL SJ IH P24 SP ST | P0 |

### 5.6 Security & privacy (SEC)
| ID | Tool | Requirements | Src | Pri |
|---|---|---|---|---|
| SEC-01 | Protect (encrypt) | AES-256 (the default) and AES-128. User and owner passwords. Permissions | PC IL SJ IH P24 SP ST | P0 |
| SEC-02 | Unlock | Removes encryption **when the user provides the password** | PC IL SJ IH P24 SP ST | P0 |
| SEC-03 | Change permissions | Print, copy, modify, annotate, form fill, accessibility | PC ST | P1 |
| SEC-04 | Remove restrictions | Removes owner-password restrictions after the user confirms they have the right to | PC | P1 |
| SEC-05 | Redact (manual) | Mark areas, text selections or whole pages. **Real redaction**: removes text, image pixels, vector paths and annotations underneath, then optionally applies the visual box with an overlay label. **Checks after redaction** that no redacted text can be extracted | PC IL SJ IH P24 SP ST | P0 |
| SEC-06 | Find & redact | Search terms, regex, and built-in **pattern packs** (email, phone, card numbers with Luhn check, IBAN, US SSN, dates, and identifier patterns the user configures), with a review list before applying. Works on OCR text for scanned pages | PC ST | P0 |
| SEC-07 | Sanitize | Remove JavaScript, embedded files, links, XMP/Info metadata, hidden layers, form data, comments, document thumbnails and unused objects. Reports what was removed | PC ST | P0 |
| SEC-08 | Remove metadata | Info and XMP | PC P24 | P0 |
| SEC-09 | Digital signature | PAdES B-B (B-T with an opt-in timestamp server). Certificate from a local .p12/.pfx file or a self-signed certificate created on the device. Visible or invisible signature, certification level | PC ST | P1 |
| SEC-10 | Validate signatures | Integrity, chain (using user-supplied or bundled trust anchors), whether the document changed after signing, timestamp | PC P24 ST | P1 |
| SEC-11 | Certificate encryption | Public-key encryption for named recipients | PC | P2 |
| SEC-12 | Inspect / risk report | Shows JavaScript, embedded files, external links, launch actions, hidden text and incremental updates. Lists metadata exposure | IH | P1 |
| SEC-13 | Redaction checker | Check a PDF redacted elsewhere: find text, images or paths still present under black boxes or redaction annotations, and report each leak by page. Reuses the SEC-05 verifier | IH | P1 |
| SEC-14 | Fingerprint copies | Make per-recipient copies with an invisible, recoverable mark (optional visible ID), and a "which copy is this?" check for a leaked file. The recipient list stays on the device | IH | P2 |
| SEC-15 | Remove digital signatures | Remove signature fields and their values (for example before re-editing), with a warning that this invalidates the signature | ST | P2 |

### 5.7 View & analyze (VIEW)
| ID | Tool | Requirements | Src | Pri |
|---|---|---|---|---|
| VIEW-01 | PDF reader | Fast viewer with zoom, search, thumbnails, outline, text selection, annotation display, night mode and presentation mode | PC P24 SP ST | P0 |
| VIEW-02 | Compare PDFs | **Text diff** (insertions and deletions per word, synced scrolling) plus **visual diff** (pixel overlay, slider, side-by-side). Export a diff report PDF | PC IL IH P24 ST | P1 |
| VIEW-03 | Document info | Pages, sizes, version, producer, fonts, images, encryption, PDF/A claim, tagged or not, file structure | PC P24 ST | P1 |
| VIEW-04 | Accessibility check | Basic PDF/UA checks (tags, alt text, language, reading order, contrast) with a report | NEW | P2 |
| VIEW-05 | Word / character count | Per page and in total | NEW | P2 |
| VIEW-06 | Show JavaScript | List document and field JavaScript, read-only | ST | P2 |
| VIEW-07 | Size analyzer | Show what takes up space (images, fonts, embedded files, page content, metadata, unused objects) per page and per object type, with links into the matching Compress preset | IH | P1 |
| VIEW-08 | Print | Print with page ranges, scaling, N-up and booklet presets through the browser print dialog. Nothing leaves the device | P24 | P1 |
| VIEW-09 | Search across PDFs | Full-text search over a set of local PDFs (using OCR text where present), with hits listed per file and page | P24 | P2 |
| VIEW-10 | PDF/A validator | Check conformance with the declared PDF/A level and list each failed rule in plain language, with a link to CFP-12 to fix it | P24 | P2 |

### 5.8 Local AI (AI): optional, opt-in model download, runs on WebGPU/WASM
| ID | Tool | Requirements | Src | Pri |
|---|---|---|---|---|
| AI-01 | Summarize PDF | Short, medium or detailed summary, with page citations | IL IH SP | P2 |
| AI-02 | Chat with PDF | Questions answered from the document with cited passages. Retrieval runs locally | IH SP | P2 |
| AI-03 | Translate PDF | Translates and keeps the layout (text replaced in place, or a side-by-side output). Language pairs come from downloadable local translation models | IL SP | P2 |
| AI-04 | Smart redaction (identifier detection) | Finds names, addresses, dates and IDs with a local NER model, to feed SEC-06 | NEW | P2 |
| AI-05 | Image alt text | Writes alt text for images, for the accessibility tools | NEW | P2 |
| AI-06 | Smart OCR | A higher-accuracy detection and recognition model (ONNX) for hard scans and tables | NEW | P2 |
| AI-07 | Document → structured data | Pulls invoice and receipt fields into JSON or CSV | PC | P2 |
| AI-08 | PDF to audio | Read the document aloud and export audio with a local text-to-speech model, in reading order, skipping headers and footers | IH | P2 |
| AI-09 | Audio to PDF transcript | Transcribe an audio file with a local speech-to-text model and save the transcript as a PDF with timestamps | IH | P2 |
| AI-10 | Question generator | Generate study or quiz questions, with answers and page citations, from the document | SP | P2 |
| AI-11 | Classify document | Suggest a document type (invoice, contract, letter, form, and so on) and store it as a metadata keyword, for sorting batches | ST | P2 |

AI features must say clearly that they are **assistive**, that their output may be wrong, and that no data leaves the device.

### 5.9 Automation (AUTO)
| ID | Tool | Requirements | Src | Pri |
|---|---|---|---|---|
| AUTO-01 | Batch mode | Any tool applied to N files (R-C4), with a queue, retries and a per-file report | PC | P0 |
| AUTO-02 | Workflows | A linear pipeline builder (P1), then a node editor (P2). Built-in templates (for example "Scan → Deskew → OCR → Compress → PDF/A"). Steps are checked for compatible types. Import and export as JSON | PC ST | P1 |
| AUTO-03 | Presets | Named option sets per tool | NEW | P1 |
| AUTO-04 | Watch folder | Desktop Chromium only, through the File System Access API: process files dropped into a chosen folder while the app is open | NEW | P2 |
| AUTO-05 | Command palette | `Ctrl/Cmd+K` searches tools, recent files and actions | NEW | P0 |

### 5.10 Platform features (PLAT)
| ID | Feature | Pri |
|---|---|---|
| PLAT-01 | PWA install, offline after the first load, update prompt | P0 |
| PLAT-02 | Offline-pack manager: see, download and remove optional components (Office engine, OCR languages, AI models) with their sizes | P0 |
| PLAT-03 | File Handling API ("Open with AnyPDF"), Share Target (Android), drag and drop, paste | P0 |
| PLAT-04 | Workspace: files kept in OPFS between tool steps, recent files list that is opt-in and clearable | P0 |
| PLAT-05 | Home with categorised tools, search, favourites and recently used | P0 |
| PLAT-06 | Light, dark and system themes, generated from the same tokens (monochrome in both) | P0 |
| PLAT-07 | **Multi-language UI and content.** Locale-prefixed URLs (`/{locale}/…`), localised tool slugs, language switcher, and all UI strings and SEO content translated. **v1.0 locales (decided, D-05):** EN, ES, FR, DE, PT-BR, AR (RTL), HI, ZH-Hans, JA. **Second wave (v1.1):** IT, NL, PL, RU, TR, HE (RTL), ID, ZH-Hant, KO. The infrastructure is P0 regardless, so adding a locale means adding content and no code. Requirements in §6.5 | P0 |
| PLAT-08 | **SEO system.** Pre-rendered static pages for every tool × locale, plus format landing pages, guides and FAQ. Full metadata, structured data, sitemaps, hreflang and Core Web Vitals budgets. Requirements in §6.7 | P0 |
| PLAT-09 | Storage-pressure handling (quota estimate, cleanup) | P0 |
| PLAT-10 | "Privacy proof" page explaining the CSP, with a live network-request counter | P1 |
| PLAT-11 | Settings: default output naming, DPI, language, clear all local data | P0 |
| PLAT-12 | **Design-token system.** One token source for colour (monochrome), fonts, sizes, spacing, radius, borders, shadows, motion, z-index and breakpoints. No hard-coded visual values anywhere, enforced by lint and CI. Requirements in §6.8 | P0 |
| PLAT-13 | **Content hub.** How-to guides, format landing pages ("HEIC to PDF"), glossary and FAQ pages in every locale. A static, Markdown-based content system | P1 |

**Tool count:** 143 tools and features in §5.1–5.9. That covers all 132 PDFCraft tool IDs (its niche variants are merged into the tools above, as mapped in Appendix A) and every tool on the verified iLovePDF, Sejda, ihatepdf.cv, PDF24, Smallpdf and Stirling-PDF indexes (Appendix B), plus our own.

## 6. Non-functional requirements

### 6.1 Performance (reference device: a mid-range 2023 laptop with 8 GB RAM and current Chrome. Secondary device: a mid-range Android phone)
| Metric | Target |
|---|---|
| First load (app shell, compressed, without optional packs) | ≤ 1.5 MB JS+CSS. Time to Interactive ≤ 2.5 s on a fast-4G connection |
| Repeat load (from cache) | ≤ 1 s to interactive |
| Merge 10 files, 500 pages total | ≤ 5 s |
| Render first page of a 1,000-page PDF | ≤ 1 s |
| Thumbnail grid for 1,000 pages | Virtualised, scrolling at 60 fps |
| Compress a 100 MB image-heavy PDF (Recommended preset) | ≤ 60 s, with progress shown |
| OCR | ≤ 3 s per A4 page at 300 DPI (English, fast model, 4 threads) |
| Word → PDF (10-page DOCX) | ≤ 8 s after the engine is cached |
| Max input supported | 2 GB file or 10,000 pages on desktop, degrading gracefully when memory runs out |

### 6.2 Quality (measured on the benchmark corpus, see §7)
- Every output passes `qpdf --check`, and renders without errors in pdf.js and PDFium.
- Lossless tools (merge, split, rotate, organize, extract) produce output that renders **pixel-identical** to the input pages.
- Text stays extractable after organize, merge, watermark or compress.

### 6.3 Privacy and security
- CSP: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; require-trusted-types-for 'script'`. Inline scripts that Astro emits are allowed only by `'sha256-…'` hashes added at build time, never by `'unsafe-inline'`. The headers also include the COOP/COEP needed for multithreaded WASM, `Referrer-Policy: no-referrer`, and a `Permissions-Policy` that allows only the camera, and only for our own origin (Scan to PDF). The template is `deploy/cloudflare/_headers` (P0-08), explained in [docs/deploy/cloudflare-pages.md](docs/deploy/cloudflare-pages.md).
- No third-party scripts, fonts or CDNs at runtime. Everything is self-hosted.
- Untrusted PDFs are parsed only in Workers. PDF JavaScript is **never** executed, in any sandbox. For form formatting and calculations (EDT-06), known AcroForm built-ins are recognised as data and interpreted by our own code ([ADR-0006](docs/adr/0006-never-execute-pdf-javascript.md)).
- Supply chain: lockfile, `npm audit` and licence scan in CI, Subresource Integrity (SRI) on WASM, reproducible builds, provenance recorded for vendored WASM binaries.
- Clearing all data really deletes OPFS, IndexedDB and caches.

### 6.4 Compatibility
- Full support: Chrome/Edge ≥ 120, Firefox ≥ 120, Safari ≥ 17 (desktop and iOS), Android Chrome.
- Where a feature isn't available (WebGPU, File System Access), it degrades with a clear message.

### 6.5 Accessibility and internationalisation
- WCAG 2.2 AA. Full keyboard operation. Screen-reader labels. Respects reduced motion. Contrast ≥ 4.5:1. The monochrome UI means **no information is conveyed by colour alone**.
- **i18n from day one** (not retrofitted):
  - Every user-visible string is in ICU message files. Literal strings in components fail lint.
  - Locale-prefixed URLs, with localised slugs and per-locale metadata.
  - `Intl` for numbers, sizes, dates, plurals and lists.
  - Pseudo-locales (long-text and RTL) in visual tests.
  - A missing translation fails the build for launch locales. For other locales it falls back to English with a warning.
- RTL layout mirroring using logical CSS properties only (AR, HE, and later FA and UR).
- UI fonts per script through locale token overrides (Playfair Display and Instrument Sans don't cover Arabic, Hebrew, Devanagari or CJK. See design.md §2.6).
- Text in output PDFs is shaped correctly for Arabic, Hebrew and Indic scripts (HarfBuzz). Bundled Noto fonts cover all supported scripts.
- **Translation workflow (D-07, decided 2026-12-09): Claude writes all translations.** No agency and no translation budget.
  - **Source:** EN strings and EN content collections.
  - **Process per locale:**
    1. Claude writes the locale's SEO copy (titles, descriptions, FAQ, how-to) for that language's search terms, instead of translating the English word for word.
    2. Claude translates the UI strings, using the per-locale glossary (`packages/i18n/glossary/{locale}.json`) for consistent PDF terminology, and keeps ICU placeholders intact.
    3. A second, separate review pass (fluency, terminology, tone, length) checks the draft, with a back-translation check on titles, descriptions and any legal or privacy wording.
    4. The automated checks run (`i18n:check` for placeholders and plurals, overflow tests with real strings, `seo:check` for length limits).
  - Translations are managed as JSON and Markdown in the repo, with a translation memory so changed EN strings only re-translate the delta.
  - **Optional native spot-check:** a native speaker reviewing about 10% of pages per locale (privacy and legal wording first) is recommended where available. It is not a release blocker.

### 6.6 Reliability
- No data loss. The workspace survives a reload. Long jobs can be resumed where possible.
- Running out of memory produces a helpful error and, where possible, a lower-memory retry (streaming or page-by-page).

### 6.7 SEO requirements (PLAT-08, PLAT-13)
| Area | Requirement |
|---|---|
| Rendering | Every indexable page is **static pre-rendered HTML** with its full content visible without JavaScript. The app hydrates as islands. No client-only routes for public pages |
| URL structure | `/{locale}/{localised-tool-slug}/`, `/{locale}/convert/{from}-to-{to}/`, `/{locale}/guides/{slug}/`. Lowercase, hyphenated, trailing-slash policy fixed, and 301 redirects for any renamed slug (redirect map kept in the repo) |
| Per-page metadata | Unique `<title>` (≤ 60 characters) and meta description (≤ 155 characters) per page and locale, canonical URL, `hreflang` for every locale plus `x-default`, Open Graph and Twitter cards with a generated OG image, `lang` and `dir` attributes |
| Structured data (JSON-LD) | `WebApplication`/`SoftwareApplication` (with `offers` price 0 if free), `BreadcrumbList`, `FAQPage` (only when the FAQ is visible), `HowTo` steps, `Organization`, `WebSite` with `SearchAction`. Validated in CI |
| Content | Each tool page has an H1, a lead, "How it works", features, tips, 4–6 FAQs, related tools and a privacy note: **≥ 300 words of useful, unique copy per page per locale**. No thin or duplicate pages, and no keyword stuffing |
| Format landing pages | One page per meaningful conversion pair (e.g. HEIC→PDF, PDF→JPG, Word→PDF), each opening the right tool with the format already selected |
| Guides | Long-form how-to articles (Markdown), linked to and from the tools they cover |
| Comparison pages | Factual "AnyPDF vs X" pages are allowed only after a **legal review** (trademark use and accuracy of claims). Claims must be backed by the published benchmark |
| Internal linking | Breadcrumbs, related tools, category hubs, guide↔tool links, and a footer site map. No orphan pages (checked in CI) |
| Sitemaps | `sitemap-index.xml` with one sitemap per locale, `lastmod` from content changes. `robots.txt` allows public pages and disallows app-only routes (`/workspace`, `/settings`, …). App routes are also `noindex` |
| Performance | Core Web Vitals at p75: **LCP ≤ 2.0 s, INP ≤ 200 ms, CLS ≤ 0.05** on public pages (mobile). Lighthouse SEO = 100, Performance ≥ 95 on every page template |
| Fonts | Self-hosted, subset, preloaded with care, and size-adjusted fallbacks so font loading causes no layout shift |
| International SEO | Localised slugs and copy, `hreflang` clusters checked in CI, no automatic IP-based or language redirects (`/` is a static `x-default` language chooser: it redirects only to a language the person saved, and otherwise suggests one from the browser's languages; ADR-0008 §6 question 3) |
| Monitoring | Search Console and Bing Webmaster verified by DNS or a meta tag (static, no scripts). **No analytics scripts** (privacy, §8). Crawlability is checked with an offline crawler in CI |
| AI and LLM discoverability | `llms.txt` summary of tools, clean semantic HTML, and Markdown versions of the guides |

### 6.8 Visual design constraints (PLAT-12)
- **Monochrome UI.** Black, white and greys only for all UI chrome, including statuses, links, charts and focus. Meaning is carried by icons, labels, weight, borders and patterns. The only colour on screen comes from the user's own content (PDF pages, images, annotation colour choices).
- **Typography.** Headings: **Playfair Display**. Body and UI: **Instrument Sans**. Both are self-hosted (OFL licence), with per-script fallbacks defined as tokens.
- **Tokens only.** Font families, font sizes, weights, line heights, colours, spacing, radius, borders, shadows, motion, z-index and breakpoints are defined once in `packages/tokens`. Changing a single token (for example the heading font) updates the whole app, the SEO pages and the generated OG images. Hard-coded values are build errors.
- Details: design.md §2.

## 7. Quality benchmark ("best quality" made measurable)

A versioned **benchmark corpus** of public-domain and synthetic files only. **Never real customer data and never PHI.** It covers: text-heavy reports, scanned (skewed, noisy, B&W, colour) pages, forms, tagged and accessible PDFs, CJK/Arabic/Hebrew/Devanagari documents, 1,000+ page files, damaged files, encrypted files, PDF/A, and office documents with complex layout.

| Area | Metric | Launch target |
|---|---|---|
| Compression | Mean size reduction at SSIM ≥ 0.97 (Recommended preset) | ≥ the best competitor result on the same public files. Recorded per release |
| OCR | Character error rate on the clean and degraded sets | ≤ 2% clean, ≤ 8% degraded (English) |
| OCR alignment | Word boxes overlap the real glyph boxes (IoU) | ≥ 0.8 |
| PDF→DOCX | Fidelity score (text accuracy, reading order, table structure, image presence) | ≥ 0.90 on the "office-like" set |
| Tables → XLSX | Cell-level F1 score | ≥ 0.90 on ruled tables, ≥ 0.80 on unruled tables |
| PDF/A | veraPDF pass rate | 100% on the corpus |
| Redaction | Leakage (redacted text or images still recoverable) | **0** (a release blocker) |
| Office→PDF | Visual similarity to LibreOffice desktop output | SSIM ≥ 0.95 |
| Lossless tools | Pixel diff from the input | 0 |

Competitor comparison: run by hand with **public sample files only**, because their tools upload the files. Results go in `bench/results/`.

## 8. Success metrics (post-launch, no telemetry)
Because there is no telemetry, we measure success with privacy-respecting signals only: PWA installs (from the host's static request logs, without file data), GitHub stars and issues, benchmark scores per release, and voluntary feedback through a mailto link or the issue tracker. Any future analytics would need to be aggregate-only and opt-in, and would need a separate decision.

## 9. Release plan (summary; detail in phase.md)
- **v0.1 Alpha** (Phases 0–3): app shell, viewer, organize tools, basic edits.
- **v0.5 Beta** (Phases 4–8): images, compression, security, editor, OCR, Office→PDF.
- **v1.0** (Phases 9–13): PDF→Office, advanced quality work, automation, polish, hardening. All P0 and P1 features.
- **v1.1** (Phase 14): local AI.
- **v1.2+** (Phase 15): remaining P2 tools, node-graph workflows, watch folder.

## 10. Risks
| Risk | Impact | Mitigation |
|---|---|---|
| WASM licence obligations (AGPL engines) | Legal and business | Decision D-01 plus the engine adapter layer and a licence scan in CI |
| Large downloads (Office ~70 MB, AI models 100 MB–2 GB) | User experience and storage | Lazy offline packs, size shown before download, storage quota checks |
| Browser memory limits (wasm32 ≈ 4 GB, iOS lower) | Large files fail | Page-streaming processors, chunking, a clear error with a lower-memory retry |
| Safari quirks (OPFS, workers, WebGPU) | Partial support | Feature detection and a Safari test pass every phase |
| PDF→Office quality is hard | Our core quality promise fails | Our own layout engine, the benchmark, and starting the work early (Phase 9) |
| Malicious PDFs | Crashes or exploits | Parse in Workers, never run PDF JavaScript, fuzz testing in CI |
| Scope creep (130+ tools) | Late delivery | Strict P0/P1/P2 priorities, a shared tool framework so each tool is mostly configuration |

## 11. Open decisions (need an owner)
| ID | Decision | Options | Recommendation |
|---|---|---|---|
| **D-01** | **AnyPDF licence and engine licensing** | (a) Proprietary or closed source: permissively licensed engines only (PDFium, pdf.js, pdf-lib, qpdf, LibreOffice under MPL, tesseract), or buy commercial licences for MuPDF/Ghostscript. (b) Open source under AGPL-3.0: MuPDF and Ghostscript allowed, and source must be published. (c) Open source under a permissive licence (Apache/MIT): permissive engines only | **Decided 2026-12-09 (P0-01): option (c), Apache-2.0, permissive engines only.** AnyPDF's own code is Apache-2.0. We ship permissive, MPL-2.0 and LGPL (separate, replaceable module) components only; AGPL and GPL engines (MuPDF, Ghostscript, cpdf) are not shipped, and commercial licences are not bought now. **Do not copy PDFCraft code**, because it is AGPL-3.0. Drafted by Claude under the product owner's delegation: a reasoned analysis, **not advice from a qualified lawyer**. See [ADR-0003](docs/adr/0003-licence-and-engine-policy.md) for the allowed and forbidden lists, obligations, and the questions worth a lawyer's review before the first public release |
| D-02 | Hosting | | **Decided 2026-12-09: Cloudflare Pages.** It supports custom headers (`_headers` for COOP, COEP and CSP) and redirects (`_redirects`). Headers template done in P0-08: `deploy/cloudflare/_headers`, documented in `docs/deploy/cloudflare-pages.md` |
| D-03 | Brand, domain and logo | Logo must work in monochrome | TBD. Typefaces are decided: Playfair Display + Instrument Sans |
| D-04 | Monetisation (if any) | Free, donations, paid "Pro" packs, or enterprise self-hosting | TBD. It doesn't affect the architecture |
| D-05 | Launch UI languages | | **Decided 2026-12-09:** v1.0 ships EN, ES, FR, DE, PT-BR, AR (RTL), HI, ZH-Hans, JA, each with full UI and SEO copy. Second wave in v1.1: IT, NL, PL, RU, TR, HE (RTL), ID, ZH-Hant, KO |
| D-07 | Translation vendor and budget | | **Decided 2026-12-09:** Claude does all translations (UI strings and SEO content) for every locale, following the workflow in §6.5. No external vendor and no translation budget. An optional native spot-check is recommended but not required |
| D-06 | Opt-in timestamp server for SEC-09 | Allow a user-configured TSA URL, or don't support B-T | Allow it, off by default, with the domain disclosed |

## Appendix A: PDFCraft tool coverage map (verified from `src/config/tools.ts`, 2026-12-07)

Every PDFCraft tool ID maps to an AnyPDF tool:

| PDFCraft ID(s) | AnyPDF |
|---|---|
| pdf-multi-tool | ORG-11 |
| merge-pdf | ORG-01 |
| split-pdf, pdf-lossless-slicer | ORG-02 |
| extract-pages | ORG-03 |
| delete-pages | ORG-04 |
| organize-pdf | ORG-05 |
| rotate-pdf | ORG-06 |
| rotate-custom | ORG-07 |
| reverse-pages | ORG-08 |
| add-blank-page | ORG-09 |
| alternate-merge | ORG-10 |
| divide-pages | ORG-12 |
| n-up-pdf | ORG-13 |
| pdf-booklet, booklet-folding-simulator, pdf-spine-bookbinder | ORG-14 |
| posterize-pdf, photo-tiling-prepress | ORG-15 |
| combine-single-page | ORG-16 |
| grid-combine, passport-id-composer | ORG-17 (passport/ID sheet as a preset) |
| overlay-pdf | ORG-18 |
| fix-page-size, pdf-page-resizer-uniform | ORG-19 |
| pdf-to-zip | ORG-22 |
| edit-pdf, pdf-scratchpad-canvas | EDT-01 |
| sign-pdf, signature-ink-optimizer, pdf-signature-anchor-helper | EDT-05 |
| form-filler | EDT-06 |
| form-creator | EDT-07 |
| form-logic-designer | EDT-08 |
| crop-pdf | EDT-09 |
| page-numbers | EDT-10 |
| header-footer, timestamp-pdf | EDT-12 |
| add-watermark | EDT-13 |
| batch-watermark-remover | EDT-22 + SEC-07 (removes watermark annotations and artifacts only) |
| add-stamps | EDT-14 |
| bookmark, bookmarks-auto-generator | EDT-15 |
| table-of-contents, interactive-toc-generator | EDT-16 |
| add-page-labels | EDT-17 |
| dead-link-debugger, citation-linker | EDT-18 |
| add-attachments, extract-attachments, edit-attachments | EDT-19 |
| view-metadata, edit-metadata | EDT-20 |
| ocg-manager | EDT-21 |
| remove-annotations | EDT-22 |
| annotation-exporter | EDT-23 |
| invert-colors, background-color, text-color, eink-optimizer | EDT-24 (e-ink as a preset) |
| remove-blank-pages | EDT-27 |
| deskew-pdf, pdf-deskew-aligner, handwriting-ink-contrast-booster | EDT-28 |
| image-to-pdf, jpg-to-pdf, png-to-pdf, webp-to-pdf, svg-to-pdf, bmp-to-pdf, heic-to-pdf, tiff-to-pdf | CTP-01 (plus per-format SEO pages) |
| word-to-pdf | CTP-03 |
| excel-to-pdf | CTP-04 |
| pptx-to-pdf | CTP-05 |
| txt-to-pdf | CTP-07 |
| markdown-to-pdf | CTP-08 |
| json-to-pdf | CTP-09 |
| email-to-pdf | CTP-10 |
| epub-to-pdf, mobi-to-pdf, fb2-to-pdf | CTP-11 |
| cbz-to-pdf | CTP-12 |
| djvu-to-pdf | CTP-13 |
| xps-to-pdf | CTP-14 |
| psd-to-pdf | CTP-15 |
| rtf-to-pdf | CTP-03 |
| pdf-to-jpg, pdf-to-png, pdf-to-webp, pdf-to-bmp, pdf-to-tiff | CFP-01 |
| pdf-to-docx | CFP-02 |
| pdf-to-pptx, pdf-to-slide | CFP-03 |
| pdf-to-excel | CFP-04 |
| pdf-to-markdown, ai-pdf-reflower, pdf-two-column-reflower | CFP-07 / CFP-06 (reflow) |
| pdf-to-json | CFP-08 |
| pdf-to-svg, vector-extractor | CFP-09 |
| pdf-to-cbz | CFP-11 |
| pdf-to-pdfa | CFP-12 |
| pdf-to-greyscale | CFP-13 |
| extract-images | CFP-14 |
| extract-tables | CFP-15 |
| compress-pdf | OPT-01 |
| linearize-pdf | OPT-02 |
| repair-pdf | OPT-03 |
| rasterize-pdf | OPT-04 |
| font-to-outline | OPT-05 |
| flatten-pdf | OPT-07 |
| encrypt-pdf | SEC-01 |
| decrypt-pdf | SEC-02 |
| change-permissions | SEC-03 |
| remove-restrictions | SEC-04 |
| redact-pdf | SEC-05 |
| find-and-redact, smart-data-redactor | SEC-06 (+ AI-04) |
| sanitize-pdf, deep-sanitize | SEC-07 |
| remove-metadata | SEC-08 |
| digital-sign-pdf | SEC-09 |
| validate-signature | SEC-10 |
| cert-cryptor | SEC-11 |
| pdf-reader | VIEW-01 |
| compare-pdfs | VIEW-02 |
| page-dimensions | VIEW-03 |
| ocr-pdf | OPT-09 |
| batch-barcode-injector | EDT-25 variant "Add barcode/QR" (P2) |
| global-invoice-parser | AI-07 |

## Appendix B: Competitor tool coverage map (verified 2026-12-09, P0-04)

Each competitor tool, as named on its index page → AnyPDF ID. Tools marked *out of scope* were not added, for the reason given (product-owner decision, 2026-12-09: invoice generators became CTP-21 and the photo collage became an ORG-17 preset; the rest stay out).

| Site | Competitor tool → AnyPDF ID |
|---|---|
| iLovePDF (IL) | Merge PDF → ORG-01; Split PDF → ORG-02; Remove pages → ORG-04; Organize PDF → ORG-05; Rotate PDF → ORG-06; Compress PDF → OPT-01; Repair PDF → OPT-03; OCR PDF → OPT-09; JPG to PDF → CTP-01; Scan to PDF → CTP-02; WORD to PDF → CTP-03; EXCEL to PDF → CTP-04; POWERPOINT to PDF → CTP-05; HTML to PDF → CTP-06; PDF to JPG → CFP-01; PDF to WORD → CFP-02; PDF to POWERPOINT → CFP-03; PDF to EXCEL → CFP-04; PDF to Markdown → CFP-07; PDF to PDF/A → CFP-12; Edit PDF → EDT-01; Sign PDF → EDT-05; PDF Forms → EDT-06, EDT-07; Crop PDF → EDT-09; Add page numbers → EDT-10; Add watermark → EDT-13; Protect PDF → SEC-01; Unlock PDF → SEC-02; Redact PDF → SEC-05; Compare PDF → VIEW-02; AI Summarizer → AI-01; Translate PDF → AI-03 |
| Sejda (SJ) | Merge PDF → ORG-01; Split PDF by pages → ORG-02; Split PDF by bookmarks → ORG-02; Split PDF by size → ORG-02; Split PDF by text → ORG-02; Extract PDF Pages → ORG-03; Delete PDF Pages → ORG-04; Organize → ORG-05; Visual Combine & Reorder PDF → ORG-01, ORG-05; Rotate PDF → ORG-06; Alternate & Mix PDF → ORG-10; Split PDF in half → ORG-12; N-up PDF → ORG-13; Resize PDF → ORG-19; Flip PDF → ORG-23; PDF Editor → EDT-01; Fill & Sign PDF → EDT-05, EDT-06; Crop PDF → EDT-09; Add PDF Page Numbers → EDT-10; Bates Numbering PDF → EDT-11; Header & Footer PDF → EDT-12; Watermark PDF → EDT-13; Create PDF Bookmarks → EDT-15; Edit PDF Metadata → EDT-20; Delete PDF Annotations → EDT-22; Deskew PDF → EDT-28; JPG to PDF → CTP-01; Word to PDF → CTP-03; HTML to PDF → CTP-06; PDF to JPG → CFP-01; PDF to Word → CFP-02; PDF to PowerPoint → CFP-03; PDF to Excel → CFP-04; PDF to Text → CFP-05; Grayscale PDF → CFP-13; Extract Images from PDF → CFP-14; Compress PDF → OPT-01; Repair PDF → OPT-03; Flatten PDF → OPT-07; OCR PDF → OPT-09; Protect PDF → SEC-01; Unlock PDF → SEC-02; Redact PDF → SEC-05 |
| ihatepdf.cv (IH) | Merge PDFs → ORG-01; Split PDF → ORG-02; Extract PDF Pages → ORG-03; Delete PDF Pages → ORG-04; Organize Pages → ORG-05; Rotate PDF → ORG-06; Crop & Resize → EDT-09, ORG-19; Edit PDF (edit PDF text) → EDT-01, EDT-02; Add Page Numbers → EDT-10; Headers & Footers → EDT-12; Add Watermark → EDT-13; Invert PDF → EDT-24; Images to PDF → CTP-01; PNG to PDF → CTP-01; TIFF to PDF → CTP-01; Scan to PDF → CTP-02; Word to PDF → CTP-03; Excel to PDF → CTP-04; PowerPoint to PDF → CTP-05; HTML to PDF → CTP-06; TXT to PDF → CTP-07; Markdown to PDF → CTP-08; CSV to PDF → CTP-09; eBook to PDF → CTP-11; Create PDF → CTP-16, CTP-19; PDF to JPG → CFP-01; PDF to PNG → CFP-01; PDF to TIFF → CFP-01; PDF to ZIP → CFP-01, ORG-22; PDF to Word → CFP-02; PDF to PowerPoint → CFP-03; PDF to Excel → CFP-04; PDF to CSV → CFP-04; Extract Text → CFP-05; PDF to HTML → CFP-06; PDF to EPUB → CFP-10; Compress PDF → OPT-01; Repair PDF → OPT-03; Flatten PDF → OPT-07; OCR PDF → OPT-09; Encrypt PDF → SEC-01; Remove Password → SEC-02; Redact PDF → SEC-05; Privacy Scanner → SEC-12; Redaction Checker → SEC-13; Fingerprint PDF → SEC-14; Compare PDFs → VIEW-02; PDF Size Analyzer → VIEW-07; Summarize PDF → AI-01; Chat with PDF → AI-02; PDF to Audio → AI-08; Audio to PDF → AI-09; GST Invoice → CTP-21 |
| PDF24 (P24) | Merge PDF → ORG-01; Split PDF → ORG-02; Extract PDF pages → ORG-03; Remove PDF pages → ORG-04; Assemble PDF → ORG-05; Rearrange PDF pages → ORG-05; Rotate PDF pages → ORG-06; Halve PDF pages → ORG-12; Pages per sheet → ORG-13; Create booklet → ORG-14; Print PDF as poster → ORG-15; PDF Overlay → ORG-18; Change PDF page size → ORG-19; Edit PDF → EDT-01; Annotate PDF → EDT-04; Sign PDF → EDT-05; Fill out PDF → EDT-06; Create PDF form → EDT-07; Make PDF fillable → EDT-07; Crop PDF → EDT-09; Add page numbers → EDT-10; Add header and footer → EDT-12; Add watermark → EDT-13; Bookmark PDF → EDT-15; Change PDF document information → EDT-20; Invert PDF colors → EDT-24; Straighten scans → EDT-28; Set PDF viewer preferences → EDT-30; Create PDF → CTP-01, CTP-03, CTP-04, CTP-05; PDF Converter → CTP-03, CFP-02; Convert to PDF → CTP-03, CTP-04, CTP-05; Images to PDF → CTP-01; JPG to PDF → CTP-01; PNG to PDF → CTP-01; WEBP to PDF → CTP-01; HEIC to PDF → CTP-01; SVG to PDF → CTP-01; TIFF to PDF → CTP-01; Create PDF with a camera → CTP-02; Word to PDF → CTP-03; DOCX to PDF → CTP-03; DOC to PDF → CTP-03; ODT to PDF → CTP-03; RTF to PDF → CTP-03; Excel to PDF → CTP-04; XLSX to PDF → CTP-04; XLS to PDF → CTP-04; ODS to PDF → CTP-04; PowerPoint to PDF → CTP-05; PPTX to PDF → CTP-05; PPT to PDF → CTP-05; ODP to PDF → CTP-05; Webpage to PDF → CTP-06; Text to PDF → CTP-07; Markdown to PDF → CTP-08; EML to PDF → CTP-10; EPUB to PDF → CTP-11; Publisher to PDF → CTP-17; PUB to PDF → CTP-17; ODG to PDF → CTP-17; PS to PDF → CTP-17; UDF to PDF → CTP-17; OFD to PDF → CTP-17; Write PDF → CTP-19; Create electronic invoice → CTP-20; PDF invoice to e-invoice → CTP-20; XML e-invoice to PDF → CTP-20; Validate e-invoice → CTP-20; PDF to Images → CFP-01; PDF to JPG → CFP-01; PDF to PNG → CFP-01; PDF to TIFF → CFP-01; Convert PDF to ... → CFP-01, CFP-02, CFP-03, CFP-04; PDF to Word → CFP-02; PDF to DOCX → CFP-02; PDF to ODT → CFP-02; PDF to RTF → CFP-02; PDF to PowerPoint → CFP-03; PDF to PPTX → CFP-03; PDF to ODP → CFP-03; PDF to Excel → CFP-04; PDF to XLSX → CFP-04; PDF to ODS → CFP-04; PDF to Text → CFP-05; Copy from PDF → CFP-05, CFP-14; PDF to HTML → CFP-06; PDF to Markdown → CFP-07; PDF to SVG → CFP-09; PDF to EPUB → CFP-10; PDF to PDF/A → CFP-12; PDF to grayscale → CFP-13; Extract PDF images → CFP-14; Compress PDF → OPT-01; Web optimize PDF → OPT-02; Repair PDF → OPT-03; Rasterize PDF → OPT-04; Flatten PDF → OPT-07; PDF OCR → OPT-09; Protect PDF → SEC-01; Unlock PDF → SEC-02; Redact PDF → SEC-05; Remove PDF metadata → SEC-08; Verify PDF signatures → SEC-10; PDF Reader → VIEW-01; View as PDF → VIEW-01; Compare PDFs → VIEW-02; PDF info → VIEW-03; Print PDF → VIEW-08; Search in PDFs → VIEW-09; Check PDF/A → VIEW-10; Create photo collage → ORG-17; Create invoice → CTP-21; Create invoice visually → CTP-21 |
| Smallpdf (SP) | Merge PDF → ORG-01; Split PDF → ORG-02; Extract PDF Pages → ORG-03; Delete PDF Pages → ORG-04; Organize PDF → ORG-05; Rotate PDF → ORG-06; Edit PDF → EDT-01; PDF Annotator → EDT-04; Sign PDF → EDT-05; PDF Form Filler → EDT-06; Crop PDF → EDT-09; Number Pages → EDT-10; Watermark PDF → EDT-13; PDF Converter → CTP-03, CFP-02; JPG to PDF → CTP-01; PDF Scanner → CTP-02; Word to PDF → CTP-03; RTF to PDF → CTP-03; ODT to PDF → CTP-03; Excel to PDF → CTP-04; ODS to PDF → CTP-04; PPT to PDF → CTP-05; ODP to PDF → CTP-05; HTML to PDF → CTP-06; TXT to PDF → CTP-07; CSV to PDF → CTP-09; EPUB to PDF → CTP-11; Pages to PDF → CTP-17; HWP to PDF → CTP-17; ZIP to PDF → CTP-18; PDF to JPG → CFP-01; PDF to PNG → CFP-01; PDF to Word → CFP-02; PDF to PPT → CFP-03; PDF to Excel → CFP-04; PDF to PDF/A → CFP-12; Compress PDF → OPT-01; Flatten PDF → OPT-07; PDF OCR → OPT-09; Protect PDF → SEC-01; Unlock PDF → SEC-02; Redact PDF → SEC-05; PDF Reader → VIEW-01; AI PDF Assistant → AI-02; Chat with PDF → AI-02; AI PDF Summarizer → AI-01; Translate PDF → AI-03; AI Question Generator → AI-10 |
| Stirling-PDF (ST) | Merge → ORG-01; Split → ORG-02; Auto Split by Size/Count → ORG-02; Auto Split Pages → ORG-02; Split PDF by Chapters → ORG-02; Extract Pages → ORG-03; Remove Pages → ORG-04; Organise → ORG-05; Reorganize Pages → ORG-05; Rotate → ORG-06; PDF Multi Tool → ORG-11; Split PDF by Sections → ORG-12; Multi-Page Layout → ORG-13; Booklet Imposition → ORG-14; PDF to Single Large Page → ORG-16; Overlay PDFs → ORG-18; Adjust page size/scale → ORG-19; Auto Rename PDF File → ORG-21; Auto Rotate → ORG-24; Create Portfolio → ORG-25; Add Text → EDT-01; PDF Text Editor → EDT-02; Annotate → EDT-04; Sign → EDT-05; Fill Form → EDT-06; Auto Form Detection → EDT-07; Unlock PDF Forms → EDT-07; Crop PDF → EDT-09; Add Page Numbers → EDT-10; Add Watermark → EDT-13; Add Stamp to PDF → EDT-14; Edit Table of Contents → EDT-15; Add Attachments → EDT-19; Change Metadata → EDT-20; Remove Annotations → EDT-22; Adjust Colours/Contrast → EDT-24; Replace & Invert Colour → EDT-24; Add image → EDT-25; Remove image → EDT-26; Remove Blank pages → EDT-27; Convert → CTP-03, CTP-04, CTP-05, CTP-06, CFP-01, CFP-02, CFP-04; Extract Images → CFP-14; Detect & Split Scanned Photos → CFP-17; Compress → OPT-01; Repair → OPT-03; Flatten → OPT-07; OCR / Cleanup scans → OPT-09, EDT-28; Add Password → SEC-01; Remove Password → SEC-02; Change Permissions → SEC-03; Redact → SEC-05, SEC-06; Sanitise → SEC-07; Sign with Certificate → SEC-09; Manage Certificates → SEC-09; Timestamp PDF → SEC-09; Validate PDF Signature → SEC-10; Remove Certificate Sign → SEC-15; Read → VIEW-01; View/Edit PDF → VIEW-01; Compare → VIEW-02; Get ALL Info on PDF → VIEW-03; Show Javascript → VIEW-06; Classify → AI-11; Automate → AUTO-02 |

**Out of scope (not added):**

| Site | Tool | Reason |
|---|---|---|
| ihatepdf.cv | POS Billing | point-of-sale billing app, not a PDF tool |
| ihatepdf.cv | P2P Share | browser-to-browser sharing needs a signalling server (§2 non-goal: no server, no collaboration) |
| ihatepdf.cv | Whiteboard | collaborative whiteboard, not a PDF tool |
| PDF24 | Create card | greeting-card template generator |
| PDF24 | Create PDF job application | job-application template generator |
| PDF24 | Generate QR code | QR generator (QR on PDF pages is already P15-36) |
| PDF24 | Generate password | password generator |
| PDF24 | Compress images | image-only tool |
| PDF24 | HEIC to JPG | image-only conversion |
| PDF24 | HEIC to PNG | image-only conversion |
| PDF24 | WEBP to JPG | image-only conversion |
| PDF24 | WEBP to PNG | image-only conversion |
| PDF24 | SVG to JPG | image-only conversion |
| PDF24 | SVG to PNG | image-only conversion |
| PDF24 | PDF24 Creator | Windows desktop app (§2 non-goal: desktop builds) |
| PDF24 | PDF Printer | desktop virtual printer driver (§2 non-goal: desktop builds) |
| Stirling-PDF | Shared Signing | multi-party signing on a shared server (§2 non-goal: collaboration). Inferred from the title; no description in the file |
| Stirling-PDF | Air-gapped Setup | Not a tool: server deployment guide |
| Stirling-PDF | API | Not a tool: server API |
| Stirling-PDF | Automated Folder Scanning | Not a tool: server feature (closest is AUTO-04 watch folder) |
| Stirling-PDF | SSO Guide | Not a tool: server sign-in guide |
| Stirling-PDF | API Documentation | Not a tool: API docs link |

**Notes:** PDF24 "Webpage to PDF" maps to CTP-06 for HTML files and pasted HTML only; converting from a URL stays a non-goal (§2). Source codes that were inferred before P0-04 and are not on the verified indexes were removed from §5: IL on ORG-03, SJ on ORG-09, SJ on EDT-02, SJ on EDT-03, SJ on EDT-07, SJ on CTP-04, SJ on CTP-05, SJ on CFP-06, ST on CFP-06, SJ on CFP-12, ST on SEC-12, SJ on VIEW-02. Most of these are capabilities inside a broader competitor tool (for example the Sejda editor), not separate tools, so they were not counted.
