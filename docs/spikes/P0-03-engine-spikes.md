# P0-03 engine spikes: report

- **Task:** P0-03 · **Date:** 2026-12-10 · **Author:** Claude (spike run for the product owner) · **Branch:** `spike/P0-03-engine-spikes`
- **Decides:** [ADR-0002](../adr/0002-pdfium-primary-engine-pdfjs-text-layer.md) (now **Accepted, revised**: PDFium primary engine; viewer text layer built from PDFium, not pdf.js)
- **Code:** [`spikes/p0-03/`](../../spikes/p0-03/README.md) (throwaway; never imported by product packages). Raw numbers: `spikes/p0-03/results/*.json`; generated tables: [`results/summary.md`](../../spikes/p0-03/results/summary.md).

**Labels.** **Measured** means produced by the spike code in this branch, with the result file named. **Inferred** means reasoned from measurements, not measured. **Estimate** means a number from elsewhere (PRD, upstream) that this spike did not check.

---

## Summary

| Spike | Result | Verdict |
|---|---|---|
| (a) PDFium vs pdf.js | PDFium meets ADR-0002 rows 1, 3, 4, 5, 6, 8, 9, 11, 12 and 13. Row 2 holds at 150 DPI but not at 300 DPI end to end (pixel hand-off cost, not rasterisation). Row 7 fails (mean IoU 0.740 < 0.8): a box-height convention; horizontal alignment is 0.998. Row 10 only partly measured | **PDFium primary: accepted.** pdf.js not needed in the product viewer (see [Decision on pdf.js](#decision-on-pdfjs)) |
| (b) pdf-lib fork | Merge of 5,000 pages in 1.3 s, every output passes `qpdf --check`. Form values round-trip and read back in PDFium 8/8. **Drops:** outline on merge, AcroForm field dictionary on merge, encryption on save | Usable for assembly; outlines, fields and encryption need our own handling |
| (c) qpdf WASM | Check, AES-256 encrypt, decrypt, linearise all work. **The P0-12 build aborts on any C++ exception** (repair 18/23 abort, `--pages` merge aborts); rebuilt with `-fwasm-exceptions` nothing aborts, +0.04 MB brotli | Use qpdf, but only the `-fwasm-exceptions` build |
| (d) LibreOffice WASM | **Measured later, in P8-01 ([report](P8-01-libreoffice-wasm.md), 2026-12-11):** our headless, Qt-free, GPL-free build is 36.8 MiB brotli (`soffice.wasm` 32.8 MiB, so chunked); cold start 2.2 s on loopback; warm DOCX → PDF 64 ms median; text fidelity equal to desktop LibreOffice, SSIM ≥ 0.96 on 9/10 files | Usable; download size is the cost |
| (e) tesseract.js | CER ≈ 0 on clean, noisy, blurred, skewed and low-DPI Latin scans and on Arabic, Hebrew, Devanagari; CJK 0.016–0.041. Rotated pages fail (0.86–0.92) without OSD; two-column reading order 0.63. 1.5–5.9 s/page (median 2.5 s) single worker | Usable; needs OSD/rotation, layout analysis and self-hosted data |
| (f) Codecs | JBIG2 generic: 2.6× smaller than Flate, pixel-exact; symbol mode 17× smaller, 0.05–0.10 % pixels differ. JPX lossless 1.9× smaller for photos but 2.7× **larger** for grey scans. MozJPEG 2.4–3× smaller than libjpeg-turbo at equal SSIM, 5–10× slower | All three usable; choose codec per image class |

---

## 1. Environment (Measured)

| | |
|---|---|
| Machine | Cloud container, 4 vCPU Intel Xeon @ 2.10 GHz, 15 GiB RAM, Linux 6.18. **Not** the PRD §6.1 reference laptop (mid-range 2023, 8 GB); no GPU |
| Browser | Chromium 158.0.8127.88 headless, driven by Playwright 1.63.0 (the repo's pinned `@playwright/test`, preinstalled browser) |
| Node | v22.23.5 (bench harness runs, pdf-lib, qpdf, codecs, OCR) |
| Page headers | Production CSP from `deploy/cloudflare/_headers` (`script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self' blob:`, `require-trusted-types-for 'script'`), COOP `same-origin` + COEP `require-corp` (`crossOriginIsolated = true`). A second server without COOP/COEP (`nocoi`) measures the fallback |
| Not available | Firefox and WebKit are not installed in this environment, so there are **no Firefox or Safari runs** |

### Engines and artifacts

| Engine | Version | Artifact | Bytes | sha256 |
|---|---|---|---|---|
| PDFium | `@embedpdf/engine-runtime-wasm32` 3.6.0 (vendored by P0-12) | `embedpdf.wasm` | 7,924,542 | `dde08fd23e7852d8b83748feffb10c806106eb2f4be883733789a996f12dd01c` |
| | | `embedpdf.browser.js` | 262,177 | `329edc9b0b1909320b1121e0a7fc9f6238ac926e74e7a75270f5d133b3d56d80` |
| pdf.js | `pdfjs-dist` 6.5.438 | `pdf.min.mjs` | 474,284 | `3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440` |
| | | `pdf.worker.min.mjs` | 1,271,915 | `1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa` |
| | | `pdf.renderer.min.mjs` | 121,785 | `51a99dd41ad3edb55716c13f03a8d8827990bbf00688431e70e303a1dbb9ed0d` |
| pdf-lib | `@cantoo/pdf-lib` 2.11.1 | `pdf-lib.esm.min.js` | 614,304 | `ac197f002ca7b6f7789334be108ee13a97928b561eafa774d303d43bb7dd7fd1` |
| qpdf | 12.4.3, P0-12 recipe (emsdk 7.0.4) | `qpdf.wasm` | 2,200,372 | `c500968ca06a4b346e4ef774f31fed40e07236280531b6d9000b35c12adab85b` |
| qpdf (test) | 12.4.3, P0-12 recipe + `-fwasm-exceptions` (local, not committed) | `qpdf.wasm` | 2,503,463 | `07b3c248913e9d3b45cbc12180574b11b8cee8541c45794377db1eaad6983ba4` |
| OpenJPEG | 2.5.4 (P0-12) | `opj_compress.wasm` / `opj_decompress.wasm` | 215,099 / 294,540 | `e3f13e55114c4618cab972088854bee700cec4af5414fdde8015c615dd7292d9` / `0be3f0f04d3f571b984d573a26b8cd4b902fb8e9bd8d06f15ff409333d6c1f63` |
| MozJPEG | 4.1.5 (P0-12) | `cjpeg.wasm` / `jpegtran.wasm` | 542,980 / 366,169 | `e44bc2cab512ef255f92c4aa17227b4419d929460bb058fc44309e1a92de4c7f` / `58b5a46e7348db7a2f62a6db1459f108280ddb5fe9902cb15fc6124204029456` |
| jbig2enc | 0.32 (P0-12) | `jbig2.wasm` | 351,179 | `7f9e82d99b246078420095730682ff7ad18f9ded69bb11266df2319d80e8786c` |
| tesseract.js | 7.0.0 + core 6.1.2 | `tesseract-core-simd-lstm.wasm` | 2,871,377 | `187d76742dfc0d8929f0b49a619f145bb6370730776c7bd0d3e20c6b2098808d` |
| tessdata_fast | commit `87416418` | `eng.traineddata` | 4,113,088 | `7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2` (all 13 languages in `spikes/p0-03/README.md`) |

All other hashes (glue `.mjs` files, pdf.js WASM decoders, Noto fallback fonts) are in `results/sizes.json` and `results/browser.json` → `artifacts`. The corpus is P0-07's (`bench/corpus/manifest.json`, every file's sha256 verified by the harness before each run).

### Product configuration used for PDFium and pdf.js

- **PDFium** runs in a module Worker. Every document is opened with the **form-fill environment** (`FPDFDOC_InitFormFillEnvironment`, `FORMFILLINFO` version 2) and pages are drawn with `FPDF_FFLDraw`; **7 bundled Noto fallback fonts** (JP, SC, KR, Sans, Arabic, Hebrew, Devanagari; OFL) are registered through `EPDFFont_RegisterMemFont` + `EPDFFont_AddFallbackFont` before timing. Files come from OPFS (`createSyncAccessHandle`). Without these two settings PDFium is wrong on real pages (§3, row 4).
- **pdf.js** runs with `isEvalSupported: false`, `useSystemFonts: false`, `enableXfa: false`, its worker created through a Trusted Types policy, and **without** `standard_fonts/LiberationSans-*` (GPL, P0-02 flag F2; the spike server answers 404 for them). Scripting is never loaded (the viewer component that hosts it is not used).
- Both renders are capped at 40 megapixels per page (pdf.js ran out of canvas memory on the 200 × 200 in `text-huge-page` at 300 DPI without a cap).

### The 50 files (row 2, 4, 7)

`spikes/p0-03/src/files.mjs` → `SELECTION`: text 10, scripts (CJK, Arabic, Hebrew, Devanagari, bidi, non-embedded CJK) 12, scanned 6, forms 6, images 3, structure 3, large (1,000 pages) 1, damaged 5, encrypted 4. Pages sampled per file: the first 3, or first/middle/last for long files (72 pages rendered by both engines). Robustness (row 5) uses all 33 damaged and encrypted files. Text extraction (row 6) uses the whole corpus through `pnpm bench`.

---

## 2. Spike (a): ADR-0002 §6, row by row

All browser numbers are from the final run of `node spikes/p0-03/src/run-browser.mjs` (`results/browser.json`, 2026-12-10). The numbers vary between runs; where two runs differ noticeably both are given.

| # | Measure | Result (Measured unless marked) | Threshold | Verdict |
|---|---|---|---|---|
| 1 | Time to first page, 1,000-page file, cold worker, OPFS | PDFium **148 ms** median of 5 (max 168; worker + WASM 92, of which instantiate 70; OPFS read 5; open 4; first render 47). pdf.js 103 ms (its `getDocument` takes 62 ms on this file vs PDFium's 4 ms). The first-ever run of the session measured 419 ms (cold disk cache, Inferred) | ≤ 1 s | **Pass** |
| 2 | Render ms/page, 72 pages, 150 and 300 DPI | Median / p95: PDFium **40.2 / 130** at 150 DPI vs pdf.js 41.8 / 163; PDFium **78.8 / 213** at 300 DPI vs pdf.js 54.1 / 141. PDFium rasterisation alone: **16.8 / 105** (150) and **27.6 / 140** (300). The rest is copying the bitmap out of the WASM heap row by row and transferring it to the page. (The previous run: 38.4 vs 37.4 at 150 DPI, so 150 DPI is a tie within run-to-run noise) | PDFium median ≤ pdf.js median (*proposed*) | **Pass at 150 DPI, not met at 300 DPI** end to end. Not a reject row. Follow-up for P1-10 (§5) |
| 3 | Thumbnails, 1,000-page file, render pool | PDFium **851–1,239 pages/s** (1–4 workers; 1,103 with N = `hardwareConcurrency − 1` = 3 in production mode); first 24 thumbnails in 64–78 ms. pdf.js 217–233 pages/s (worker rendering makes no difference) | Enough for a 60 fps grid of 1,000 pages | **Pass** (Inferred: 1,100 pages/s is about 18 new thumbnails per 16 ms frame, more than a fast scroll exposes) |
| 4 | Fidelity, 150 DPI, SSIM and pixel diff | 72 pages: mean SSIM **0.9882**, min 0.9229; 13 pages below 0.98. Every one inspected against poppler `pdftoppm` (local only, never shipped: GPL): **PDFium wrong 0, pdf.js wrong 0, both acceptable 13** (9 viewed, 4 scan pages classified by analogy with the viewed scans, Inferred). Differences are glyph anti-aliasing, scan resampling filters, NeedAppearances styling and a corpus defect (`images-16-bit`). **Without the fallback fonts, PDFium drew a blank page** for `multilingual-ja-non-embedded`, and **without the form-fill environment** it showed no values on `forms-acroform-need-appearances` | PDFium wrong on fewer pages than pdf.js, none in forms or CJK/RTL | **Pass, conditional** on the fallback fonts and form-fill environment. (0 vs 0: "fewer" read as "not more") |
| 5 | Robustness, 33 damaged + encrypted files, 30 s limit | No hang, no tab or worker crash. PDFium and pdf.js both: rendered 23, classified error 9, opened with zero pages 1. Slowest file 152 ms (PDFium) / 217 ms (pdf.js). PDFium renders `damaged-deep-nesting` (pdf.js: stack overflow); pdf.js recovers `damaged-garbage-before-header` (PDFium: format error; qpdf repairs it, §2c) | No hang, no tab crash | **Pass** |
| 6 | Text extraction (bench harness, whole corpus) | PDFium: open 96.9 % pass, extract-text score **0.981**, mean CER **0.0185**, 2.2 ms p50 / 23 ms p95 per file. pdf.js: 97.5 %, score 0.952, CER **0.050**, 8.8 / 83 ms. Worst PDFium files: `tagged-chromium-ar` 0.233 (pdf.js 1.150), `bidi-mixed` 0.197 (pdf.js 0.161), `multilingual-ar` 0.130 (pdf.js 0.420). PDFium's CER is with C0 control characters removed: raw PDFium emits them for unmapped CIDs (raw CER 0.0263; Arabic 0.341 raw) | Report accuracy; no script unreadable | **Pass**, provided `TextExtractor` filters control characters |
| 7 | Text-layer alignment, pdf.js spans vs PDFium boxes | 22 files, 580 of 642 spans matched. Span-weighted IoU **0.740** (loose PDFium boxes), 0.581 (tight). Split by axis: **x-IoU 0.998, y-IoU 0.742**; pdf.js spans are 0.76 × the height of PDFium's loose boxes. So the two engines place glyphs at the same horizontal positions and differ in what height they call a line. Separately, pdf.js text could not be matched at all on `multilingual-ar` (0/36 spans) and on 18/32 spans of `tables-rtl-arabic`, because pdf.js extracts different (wrong) Arabic text there (row 6) | Mean IoU ≥ 0.8 (*proposed*) | **Fail** (by the measure as defined). The cause is a box convention, not drift; the Arabic text mismatch is the more serious problem |
| 8 | Memory | 1,000-page file (0.7 MB, 20 pages touched): PDFium WASM heap **20.6 MB**, renderer RSS +125–132 MB; adding pdf.js on the same file **+22–24 MB**; pdf.js alone +48–64 MB. 100 MB image-heavy file: PDFium heap **268.8 MB**, RSS +413 MB; second parser **+14–15 MB**; pdf.js alone +160–223 MB. `performance.measureUserAgentSpecificMemory` is not available in headless Chromium, so RSS comes from `ps` for the renderer process | Fits the reference device; report the second parser's cost | **Pass** on this machine. **500 MB file not measured** (the corpus's largest is 100 MB). Inferred: the PDFium heap held about 2.5 × the file size, so 500 MB would need about 1.3 GB, inside wasm32's 4 GB but a real risk on 8 GB devices and iOS |
| 9 | Compressed size | PDFium **2.51 MB** brotli (3.27 gzip). pdf.js core 0.42, decoders 0.12, cmaps 0.85 (per font, lazy), Foxit standard fonts 0.17. pdf-lib 0.22. qpdf 0.51 (0.55 with exceptions). **Core (PDFium + pdf-lib + qpdf-eh): 3.29 MB brotli / 4.29 gzip; with pdf.js core + decoders 3.83 / 4.96.** Noto JP fallback is 4.73 MB, SC 8.49 MB brotli | Core ≤ ≈ 6 MB | **Pass**, with or without pdf.js. CJK fallback fonts must be lazy packs (Inferred: they alone would break the budget) |
| 10 | Threads | **No multithreaded PDFium build exists** (the vendored runtime is single-threaded). Measured instead: a pool of single-threaded PDFium workers scales from 851 to about 1,100–1,240 pages/s and gives the same throughput with `crossOriginIsolated` false (`nocoi`) as true | Fallback works in 3 browsers; speed-up reported | **Partly measured.** Fallback works in Chromium; Firefox and Safari not run; MT speed-up unknown |
| 11 | Capabilities through PDFium | Forms: text fill 5/5, 5/5, 3/3, 3/3, 1/1 on 5 AcroForm files; checkbox toggles; values read back after save; flatten succeeds and leaves 0 widgets, values visible in page text (except one comb field in `field-flags`, 1/3). Annotations: 9 subtypes read; Square annotation created and survives save + reopen. Page objects enumerated (text, path, image, shading; 50 pages of the 1,000-page file in 9 ms). Passwords: all 9 encrypted files open with the right password and return the password error otherwise; owner-only files open without one; the unknown handler returns the security error (`results/pdfium-capabilities.json`) | All work on the forms and encrypted sets | **Pass** (comb-field flattening is a gap for P1-10) |
| 12 | Security build flags | `embedpdf.wasm` contains no V8 (`strings \| grep -c "v8::"` = 0); `FPDF_LoadXFA` is exported but returns false on the XFA file (no XFA engine); the one document-level JavaScript action is listed, never executed. pdf.js ran with `isEvalSupported: false`, `enableXfa: false`, scripting never loaded | No JS engine; pdf.js without eval and scripting | **Pass** |
| 13 | CSP and Trusted Types | In 270 page loads the console showed **only the spike's own deliberate probes**: 270 × blocked `eval` at `harness.mjs:9` (one per load) and 1 × blocked plain-string Worker at `harness.mjs:125`. **Zero violations from PDFium or pdf.js** under the production CSP. Both workers are created through one Trusted Types policy (`createScriptURL` allows only same-origin worker module URLs) | No violations, or a documented, contained policy | **Pass** (contained policy: one `createScriptURL` allow-list) |

**Reject conditions** (ADR-0002 §6: rows 1, 4, 5, 11, or 9): none triggered. **Rows that failed:** 7 (and 2 at 300 DPI). The ADR's own rule for "only row 7 or 8 fails" is to build the text layer from PDFium glyph boxes.

### Decision on pdf.js

ADR-0002 open question 1 asked whether pdf.js is needed in the viewer at all. The evidence says **no**:

1. **Text content, not just boxes.** A pdf.js text layer copies and searches pdf.js's text. On this corpus that text is worse than PDFium's (CER 0.050 vs 0.0185), and wrong for Arabic (`tagged-chromium-ar` 1.15, `tables-rtl-arabic` 0.64, `multilingual-ar` 0.42). Copy and find would be wrong exactly where the PRD promises RTL support.
2. **Alignment** (row 7) fails the bar. Horizontally the engines agree (0.998), so the "drift" risk in ADR-0002 §4 did not appear on this corpus, but a pdf.js layer over a PDFium raster would still need height calibration per font.
3. **Cost** (rows 1, 8, 9): a second parse of every file (pdf.js `getDocument` is 62 ms on the 1,000-page file vs 4 ms for PDFium), +14–24 MB per open document, +0.54 MB brotli in the precache.
4. **What pdf.js would have given** (mature selection, find, accessibility) is mostly its DOM text-layer code, not its parser. pdf.js's `TextLayer` class accepts a plain `TextContent` object (checked in `pdfjs-dist` 6.5.438 `build/pdf.mjs`), so P1-17 can feed it text and boxes from PDFium if that proves cheaper than our own layer. **Not tested** (Inferred).

So: the viewer's text layer comes from PDFium (`TextExtractor` text plus char boxes). pdf.js stays a **test-only** second renderer (PRD §6.2: outputs must render in both engines) and is not shipped in the app. See the revised [ADR-0002](../adr/0002-pdfium-primary-engine-pdfjs-text-layer.md).

### Findings that P1-10 (PDFium adapter) must carry

- **Bundle fallback fonts.** PDFium in WASM has no system fonts; a non-embedded CJK font renders as nothing. Fetching and registering all 7 Noto fallbacks took about 1.1 s per worker (median 1,133 ms; 41 MB of fonts), so register per script on demand, and ship CJK fonts as lazy packs.
- **Always open with the form-fill environment** and draw with `FPDF_FFLDraw`; otherwise NeedAppearances values are invisible.
- **Filter C0 control characters** from extracted text (unmapped CIDs come out as controls).
- **Hand pixels off without a row-by-row copy** (render into a transferable buffer or `ImageBitmap`); at 300 DPI the copy and transfer cost more than the rasterisation.
- The vendored runtime has no `lengthBytesUTF8` export: encode strings with `TextEncoder`.

---

## 3. Spike (b): pdf-lib fork (`@cantoo/pdf-lib` 2.11.1, Node) — `results/pdflib.json`

| Test | Result |
|---|---|
| Merge 7 mixed files (26 pages: text, CJK, Arabic, filled form, outline, links, annotations) | 22 ms; pages, characters, 26 annotations, 6 links and 11 widgets kept; **outline 9 → 0**; **AcroForm fields readable by PDFium 0** (the widgets are copied but the document's `/AcroForm` field list is not); `qpdf --check` rc 0 |
| Merge 1,000-page file + 13-page report | 205 ms, 1,013 pages, rc 0 |
| Merge 5 × 1,000 pages | **1.34 s**, 5,000 pages, 3.3 MB, rc 0 |
| Form fill + save, 8 forms files | Values round-trip in pdf-lib and **PDFium reads back 8/8** on the AcroForm files. The radio "L" vs "Large" difference is the check comparing an export value with a label. On `need-appearances`, `check()` on the checkbox leaves PDFium reading "Off" (6/7) |
| Flatten | 0 widgets left on every file; values visible in page text except the comb field in `field-flags` ("Test 1"; Inferred cause: comb layout). Some widgets log "Unexpected N type" but output is produced |
| XFA hybrid | XFA removed on load by default (`preserveXFA` option exists) |
| Encrypted input (AES-256, RC4-128, owner-only) | Loads with the password, **saves unencrypted** without warning |

**Implications:** merge needs its own outline and AcroForm merging; any "save" of an encrypted input must re-encrypt through qpdf; checkbox state after `check()` must be verified in PDFium.

## 4. Spike (c): qpdf 12.4.3 WASM (Node) — `results/qpdf.json`, `results/qpdf-wasm-exceptions.json`

| Operation | 13-page report | 1,000-page file | 100 MB image file |
|---|---|---|---|
| `--check` | 7 ms | 75 ms | 39 ms |
| AES-256 encrypt | 19 ms | 51 ms | 5.3 s |
| Linearise (`--check-linearization` passes) | 2 ms | 37 ms | 13.0 s |
| Encrypt + linearise + object streams | 20 ms | 69 ms | 14.2 s |

Encrypted outputs open in PDFium with the password and return the password error without it. Decrypt works on 9/10 encrypted files (the unknown security handler fails, as expected). Instantiate: 15 ms.

**Exceptions.** The P0-12 build has no C++ exception support, so any `throw` inside qpdf becomes an Emscripten abort: **repair aborts on 18/23 damaged files** and **`--empty --pages` merge aborts**. Rebuilding the same recipe with `-fwasm-exceptions` in the compile and link flags (local test build, sha256 above) fixes it: **0 aborts**; repair returns rc 0/3 with output or rc 2 cleanly; the merge runs in 11 ms and keeps the 11 named form fields (outline still 0). After repair PDFium opens 15/23 outputs; qpdf recovers 2 files PDFium rejects (`garbage-before-header`, `objects-only-no-structure`) and loses 2 that PDFium opens (`page-tree-cycle`, `xref-stream-bad-w`), so repair is a fallback when PDFium fails, not a pre-pass. Cost: +0.30 MB raw, +0.04 MB brotli. Also: `callMain` mutates its argument array, so pass a copy.

## 5. Spike (d): LibreOffice WASM

**Not measured in P0-03.** At the time, our own GPL-free LibreOffice build (ADR-0003 §4; the ZetaOffice prebuilt is not used) did not exist: P0-12 delivered the recipe only.

**Measured on 2026-12-11 as part of P8-01: see [P8-01 groundwork: LibreOffice WASM build and spike (d)](P8-01-libreoffice-wasm.md).** In short (Measured, same 4-vCPU container as §1): the build links no Qt and no GPL-only component. The download is 36.8 MiB brotli (the PRD's ≈ 75 MB was an **Estimate**), and `soffice.wasm` is 32.8 MiB even compressed, so it must be chunked. Cold start is 2.2 s excluding network transfer. A warm DOCX → PDF conversion takes 64 ms median on the 1–3-page corpus files. Text metrics equal desktop LibreOffice 24.2, and SSIM against it is ≥ 0.96 on 9 of 10 files.

## 6. Spike (e): tesseract.js 7.0.0 (Node) — `results/ocr-bench-all.json`, `results/ocr-timings.json`

Setup: core 6.1.2 (`simd-lstm`), `OEM.LSTM_ONLY`, `tessdata_fast` self-hosted from `spikes/p0-03/.cache` (13 languages, sha256 recorded), pages rasterised by PDFium at the file's DPI. **tesseract.js loads its core and language data from the jsDelivr CDN by default**; the product must set `corePath`, `workerPath` and `langPath` to self-hosted URLs.

| Scan | CER | | Scan | CER |
|---|---|---|---|---|
| en clean BW / grey / colour JPEG | 0.000 | | ar clean / noisy JPEG | 0.000 / 0.154 |
| en noisy / blurred / heavy JPEG q30 | 0.068 / 0.000 / 0.000 | | he clean | 0.000 |
| en skew 2° / −5° | 0.001 / 0.001 | | hi clean / noisy | 0.001 / 0.000 |
| en 150 DPI | 0.000 | | de / es / fr / pt-BR / ru | 0.000–0.002 |
| en camera photo | 0.060 | | ja / ko / zh-Hans / zh-Hans 200 DPI | 0.041 / 0.021 / 0.019 / 0.016 |
| en table | 0.154 | | **en sideways 90° / upside down** | **0.922 / 0.855** |
| **en two-column** | **0.633** (reading order) | | multilingual all scripts (one `eng` model) | 0.113 |

Mean over 33 files: CER 0.093, score 0.907. Word-box IoU is about 0.6 everywhere (Inferred: the corpus truth boxes and Tesseract word boxes are defined differently; not investigated). WER and word F1 are meaningless for CJK (no word spaces).

**Speed** (quiet machine, 16 English scans, single worker, PDFium rasterisation at 300 DPI included): **median 2.53 s/page**, 1.48–5.92 s (sideways page slowest). Worker creation and model load are extra (bench per-file time, e.g. 17.8 s for 5 pages).

**Needs:** OSD (`osd.traineddata`) or our own rotation detection before recognition; layout analysis for multi-column pages; a worker pool for throughput.

## 7. Spike (f): codecs compiled by P0-12 (Node, decoded back through PDFium) — `results/codecs.json`

**JBIG2 (jbig2enc 0.32), 300 DPI bilevel scans**

| File | Flate | JBIG2 generic | ms/page | PDFium decode | JBIG2 symbol | pixels differing |
|---|---|---|---|---|---|---|
| en-clean-300-bw (1 p) | 61,687 B | 23,299 B | 69 | pixel-exact | 5,029 B | 0.05 % |
| en-two-column (1 p) | 110,043 B | 42,930 B | 71 | pixel-exact | 7,842 B | 0.10 % |
| en-multipage-5 (5 p) | 370,156 B | 141,600 B | 67 | 5/5 exact | 21,126 B | 0.06–0.08 % |

Symbol mode (shared dictionary) is lossy by design (glyph substitution); PRD's "lossless" settings must use generic region only. The image must be written without `/Decode [1 0]` (with it PDFium renders the page inverted).

**JPX (OpenJPEG 2.5.4)**

| Image | Mode | Flate | JP2 | SSIM | encode / decode ms |
|---|---|---|---|---|---|
| photo RGB 150 DPI (6.5 MB raw) | lossless | 967,180 | 518,702 | 1 (identical) | 314 / 255 |
| | rate 20 / 60 | | 325,738 / 108,448 | 0.9986 / 0.9970 | 320 / 306 |
| scan grey 300 DPI (8.7 MB raw) | lossless | 304,035 | **807,414** | 1 | 492 / 447 |
| | rate 20 / 60 | | 435,163 / 145,101 | 0.9986 / 0.9870 | 471 / 474 |

PDFium decodes every JPX stream (SSIM 1.0 against OpenJPEG's own decode). OpenJPEG's CLI keeps getopt state between `callMain` calls: use a fresh instance per call.

**JPEG (MozJPEG 4.1.5 vs libjpeg-turbo mode `-revert`)**

| Image | q | MozJPEG | libjpeg-turbo | SSIM (Moz / turbo) | encode ms (Moz / turbo) |
|---|---|---|---|---|---|
| photo 150 DPI | 60 / 75 / 85 | 15,028 / 18,513 / 28,436 | 44,550 / 47,865 / 63,875 | 0.9965–0.9980 / 0.9971–0.9980 | 146–235 / 28–40 |
| scan grey 300 DPI | 60 / 75 / 85 | 252,877 / 315,004 / 397,794 | 443,272 / 525,310 / 631,970 | 0.9976–0.9991 / 0.9962–0.9986 | 592–734 / 59–62 |

`jpegtran -optimize -progressive -copy none`: −0.2 % on an already optimised JPEG, −33 % on another (1.0 s). The "photo" is procedural, not a real photograph, so the photo ratios are indicative only (Inferred).

---

## 8. Deviations from the ADR-0002 §6 method

| Required | Done | Effect |
|---|---|---|
| Mid-range 2023 laptop, 8 GB | 4 vCPU cloud Xeon, 15 GiB, no GPU | Absolute times differ (Inferred: a modern laptop core is faster single-threaded; pdf.js canvas may use the GPU there). Ratios are the evidence; rows 1 and 3 have large margins |
| One run in Firefox and Safari | Not possible (browsers not installed) | Rows 10 and 13 are Chromium-only. Open item |
| 500 MB image-heavy file | 100 MB file (largest in the P0-07 corpus) | Row 8 extrapolated (Inferred) |
| Multithreaded vs single-threaded PDFium | No MT build exists; pool scaling and the non-COI fallback measured instead | Row 10 partial |
| Third renderer run in CI | poppler `pdftoppm` run locally for the review images only (GPL tool, never a dependency) | Same evidence; CI wiring is part of the visual-test work |
| JS heap (`measureUserAgentSpecificMemory`) | Not available headless; renderer RSS from `ps` + PDFium heap | RSS includes canvas and decoded images; varies ±30 % between runs |

## 9. Other findings (for other tickets)

- **Corpus defect (P0-07):** `images/16-bit` holds 1,050,000 bytes of image data where 600 × 400 RGB 16-bit needs 1,440,000; engines paint the missing rows black. Measured.
- **`pnpm bench:corpus --large --only image-heavy`** builds the file correctly, then fails with ENOENT on `truth/large-2500-pages.json` (it assumes every large file was built). It also needs `pnpm bench:fonts` first. Measured.
- **qpdf recipe (P0-12):** add `-fwasm-exceptions` to the compile and link flags (§4).
- **pdf.js open failure classes:** pdf.js recovers files with garbage before the header and PDFium does not; qpdf repair covers that case.

## 10. Reproduce

See [`spikes/p0-03/README.md`](../../spikes/p0-03/README.md). In short: `pnpm wasm:fetch` (PDFium) and `pnpm wasm:build qpdf openjpeg mozjpeg jbig2enc`; `pnpm bench:fonts`; `pnpm bench:corpus --large`; `pnpm install --ignore-workspace` in `spikes/p0-03`; then `run-browser.mjs`, `score.mjs`, the Node scripts and `summarize.mjs`.
