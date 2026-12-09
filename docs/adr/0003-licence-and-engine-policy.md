# ADR-0003: AnyPDF licence and engine licence policy (D-01)

- **Status:** Accepted on merge (2026-12-09)
- **Decision ID:** D-01 · **Task:** P0-01 · **Follow-up task:** P0-02 (licence check of each engine at its pinned version)
- **Decided by:** Claude, under a delegation from the product owner (2026-12-09: "you're my lawyer, draft it yourself")
- **Licences verified:** P0-02, 2026-12-09, in the [engine licence register](../licences/engine-licence-register.md)

> **P0-02 findings that affect this decision (2026-12-09).** None of them reverses D-01: no engine on the allowed list turned out to be AGPL or GPL. But four change how we may ship something, and the owner should know about them before P0-12 and P1:
> 1. **The LibreOffice WASM build statically links Qt 5.15 (LGPL-3.0), and a default build includes GPL parts** (poppler, GPL dictionaries, fonts and icon themes). §4 assumed MPL only. The Office pack must be our own build with those parts configured out, and its source offer must include our build scripts so users can relink Qt. The prebuilt ZetaOffice binary stays unverified and is not shipped. (Register F1.)
> 2. **`pdfjs-dist` ships GPL fonts** (`standard_fonts/LiberationSans-*`, Liberation 1.x). Those four files must not be copied into our build output. (F2.)
> 3. **A permissive DjVu decoder exists** (`djvu-rs`, MIT), so CTP-13 is no longer dropped by default (§8). (F4.)
> 4. **Two font families declare Reserved Font Names** (Playfair Display; "Source" on Noto Sans SC/JP/KR), so we serve them unmodified or rename any subset (§4). (F7.)
>
> Corrections: pdf2docx is now MIT but still depends on PyMuPDF (AGPL), so it stays out (§6.2). The current EmbedPDF PDFium package doesn't ship PDFium's licence or any third-party notices, so we must supply them (§4, F3).

> **This is not legal advice.** Claude is not a lawyer and this document was not reviewed by one. It is a reasoned reading of the licence texts and of common practice, written so that the product owner can make an informed choice and so that a lawyer, if one is engaged later, can check a specific position instead of starting from nothing. Points where a lawyer's view would most reduce risk are listed in §9.

**How to read the labels.**
- **Verified** means checked against a source, which is named.
- **Inferred** means reasoned from the licence text or from general knowledge, and not checked against a source in this task.
- **To verify in P0-02** marked licences that had not been checked. P0-02 (2026-12-09) checked every one of them against the package's published files or the upstream repository at the version we'd pin; each is now marked **Verified (source, date)** and the full evidence is in the [engine licence register](../licences/engine-licence-register.md). PDFCraft is AGPL-3.0 ([memory.md](../../memory.md), 2026-12-07, from its `LICENSE` file).

---

## 1. Context

AnyPDF is a static PWA hosted on Cloudflare Pages (D-02). There is no server-side processing: every PDF operation runs in the user's browser, in JavaScript and WebAssembly that our origin serves. Large engines (LibreOffice, AI models) are downloaded as lazy, cached "packs".

Two decisions are bundled in D-01:
1. **What licence AnyPDF's own code is under.**
2. **Which third-party engine licences we may ship**, and what each one obliges us to do.

They are linked: a strong-copyleft engine (AGPL or GPL) dictates the licence of the whole app, while permissive and weak-copyleft engines don't.

Other inputs:
- Monetisation (D-04) is undecided. This decision should not close any monetisation option.
- The product promise is privacy: "your files never leave your device". Users can only check that claim if they can read the code.
- PDFCraft, the reference product we studied, is AGPL-3.0 (Verified). We must not copy its code (§5).
- The engine adapter layer ([architecture.md §4.2](../../architecture.md#42-capability-interfaces-sketch)) means engines can be swapped without changing tools.

## 2. The key fact: serving JS and WASM to a browser is distribution

A server-side app that keeps its engine on the server never "conveys" (GPL/AGPL) or "distributes" (MPL, Apache, BSD, MIT) that engine to users. A static PWA does the opposite: **every visitor receives a copy** of the JS bundles, the WASM binaries, the fonts and any model weights, and the service worker stores them on the device for offline use. (Inferred, but this is the ordinary reading of every licence involved, and it is not a borderline case.)

Consequences:
- **Every licence's distribution conditions apply to us, for every file we serve.** Notice and attribution requirements apply even to MIT and BSD code. Source-availability requirements apply to MPL, LGPL, GPL and AGPL code.
- **Minifying is not an escape.** Minifiers strip licence comments, so notices must be collected at build time and served separately.
- **The AGPL network clause (§13) is not the main issue for us.** §13 exists for software that users reach over a network without receiving a copy. Our users receive a copy, so ordinary GPL-family conveyance rules (AGPL §6) already apply, and a plain GPL engine would cause the same problem as an AGPL one. §13 adds a duty on top: if we modify the program, users interacting with it must be offered its source.
- **Lazy packs are distribution too.** A pack downloaded only after the user consents is still a copy we deliver from our origin. Downloading a model or engine from a third party's server at the user's request would change who distributes it, but it would break our "same-origin only" rule ([Development.md §1](../../Development.md#1-ground-rules)), so we don't rely on that.

## 3. The options

### Option (a): proprietary (closed source), permissive engines only
- Our code: all rights reserved, no licence granted. The minified code is still public in every browser; "closed" means users and competitors get no right to reuse it, not that it's secret.
- Engines: permissive (MIT, BSD, Apache-2.0, Zlib, ISC), plus MPL-2.0 and LGPL under the conditions in §4.
- AGPL engines (MuPDF, Ghostscript, coherentpdf) are possible only by buying commercial licences (see "Commercial licences" below).
- Obligations: notices and licence texts for every engine; source for the MPL and LGPL components we ship.
- Effects: maximum control over the code; keeps every future licence open (we can always open it later). But the privacy promise can't be checked by anyone outside, no one can contribute, and a closed codebase gives up the trust that open source gives in this product category (Inferred).

### Option (b): AGPL-3.0
- Our code: AGPL-3.0. MuPDF and Ghostscript (AGPL-3.0-or-later: Verified, `COPYING` of MuPDF 1.28.6 and `LICENSE` of ghostpdl-10.08.0, 2026-12-09) become usable for free, which would give us stronger XPS/EPUB/CBZ handling, MuPDF's redaction, and Ghostscript's PDF/A and colour conversion.
- Obligations:
  - Because we convey object code (the WASM and minified JS) to every visitor, AGPL §6 requires us to provide the **Corresponding Source** of the whole program, meaning our code plus every AGPL engine, **including the scripts used to build the WASM** (Emscripten configuration, patches, Dockerfiles). §6(d) lets us do this by offering the source "from the same place", e.g. a "Source code" link next to the app, kept up for as long as we serve that build.
  - §13: if we modify an AGPL engine, every user interacting with it must be offered its source prominently. In practice, a footer link to the exact source of the deployed version covers both §6 and §13.
  - The whole app becomes one AGPL work. Loading MuPDF WASM into the same page or worker as our code and calling it through a JS API is, on the FSF's reading, a combined work; putting it in a separate worker and talking to it with `postMessage` does not reliably avoid that (Inferred; this is a contested area and is listed in §9).
- Effects: competitors may fork AnyPDF but must publish their changes. We could never go closed or permissive later without rewriting any AGPL-derived parts, and without the agreement of every outside contributor (or a CLA signed in advance). It also makes AnyPDF's code unusable by anyone whose policy bans AGPL, which includes many companies (Inferred).

### Option (c): permissive open source (Apache-2.0 or MIT)
- Our code: Apache-2.0 or MIT. Engines: the same permissive + MPL + LGPL set as option (a). AGPL and GPL engines are excluded, because their licence would apply to the whole app and override ours.
- Obligations: the same notices and source obligations as option (a), plus our own `LICENSE` (and `NOTICE`, for Apache-2.0).
- Effects: anyone can check the privacy promise; anyone (including a competitor) can fork, even into a closed product. Contributions arrive under the same licence ("inbound = outbound", Apache-2.0 §5), which, unusually, keeps every future path open:
  - **Going AGPL later** stays possible, because Apache-2.0 code can be included in a GPLv3/AGPLv3 work (the FSF lists Apache-2.0 as compatible with GPLv3; Inferred from that list, not re-checked today).
  - **Going closed later** stays possible for future versions, because a permissive licence allows inclusion in proprietary software as long as the notices are kept. Released versions stay Apache-2.0 for ever.
- **Apache-2.0 vs MIT.** Both are permissive. Apache-2.0 adds an express patent licence from each contributor and a patent-termination clause (§3), and a defined `NOTICE` mechanism (§4(d)). For software that implements codecs and file formats, the express patent grant is worth having. MIT is shorter and has no `NOTICE` file. Apache-2.0 is also the licence of our largest engines (pdf.js, qpdf, tesseract, PDFium in part), so it fits the stack.

### Commercial licences for MuPDF or Ghostscript
- Both are sold by Artifex under a commercial licence as an alternative to the AGPL (Inferred: neither licence file mentions it; checked 2026-12-09). cpdf's README does say "If you are unable to abide by the terms of the AGPL, you will need a commercial license" (Verified, cpdf-source, 2026-12-09). Price is by quote and not public; we have no figure and must not guess one.
- A commercial licence would let options (a) and (c) use these engines without AGPL obligations. Under option (c) it would only cover **our** distribution: the engine would have to stay an optional, separately downloaded pack kept out of the Apache-2.0 repository, and forks would not inherit the right to ship it.
- Points to confirm in any quote: that the licence covers redistributing WASM to an unlimited number of anonymous web users; that it allows offline caching on users' devices; and that it allows our own WASM build.
- **Not now.** There is no budget (D-04 is undecided), the permissive stack covers every P0 and P1 tool, and the adapter layer means we can add a commercially licensed pack later without changing any tool. Revisit only if P0-03 spikes or the benchmark show a quality gap that a permissive engine can't close.

### Comparison
| | (a) Proprietary | (b) AGPL-3.0 | (c) Apache-2.0 |
|---|---|---|---|
| MuPDF / Ghostscript usable | Only with a paid licence | Yes, free | Only with a paid licence, as a separate optional pack |
| Privacy promise checkable by users | No | Yes | Yes |
| Outside contributions | No | Yes (but a CLA is needed to keep relicensing possible) | Yes, no CLA needed |
| Future licence change | Any | Hard (AGPL-derived code is locked in) | Any, for future versions |
| Competitor can fork into a closed product | No | No | Yes |
| Notices + source for MPL/LGPL parts | Required | Required | Required |
| Must publish our own source | No | Yes, for every deployed version | Not required by the licence, but in practice yes (we would publish it anyway) |
| Fits an undecided D-04 | Yes | Limits paid "Pro" packs to AGPL ones or to dual licensing | Yes |

## 4. What each licence type means for a static PWA

### Permissive (MIT, BSD-2/3, Apache-2.0, ISC, Zlib)
- Keep the copyright notice and licence text with every copy. For a web app this means a third-party licences page and a plain-text notices file shipped with the app, because the minified bundle no longer contains the comments.
- **Apache-2.0 §4(d):** if a component ships a `NOTICE` file, its text must be reproduced "within a display generated by the Derivative Works, if and wherever such third-party notices normally appear". The third-party licences page is that display. (Inferred, but standard practice.)
- **BSD-3** additionally forbids using the authors' names to endorse our product. Marketing copy must not imply endorsement by Google (PDFium), Mozilla (pdf.js) and so on.
- **Bundled sub-licences.** PDFium and other C/C++ engines compile third-party libraries into the WASM. For the EmbedPDF PDFium build these are FreeType (FTL), libjpeg-turbo (IJG AND BSD-3-Clause AND Zlib), libpng, zlib, OpenJPEG (BSD-2), Little CMS (MIT), libtiff, Abseil and a few small permissive ones. FreeType is dual-licensed FTL / GPL-2.0; PDFium takes FTL, which requires the credit "Portions of this software are copyright © <year> The FreeType Project (https://freetype.org). All rights reserved." in our documentation (Verified, PDFium `third_party/*/README.pdfium` in the EmbedPDF runtime fork and FreeType `docs/FTL.TXT`, 2026-12-09). **Neither EmbedPDF npm package ships these notices** (and the current one doesn't ship PDFium's BSD-3 licence either), so the third-party licences page must carry them. The full per-binary lists are in [register §3](../licences/engine-licence-register.md#3-whats-compiled-into-each-wasm-binary).

### MPL-2.0: file-level copyleft (LibreOffice WASM, possibly Bergamot)
- MPL copyleft applies **per file**. Our code that merely uses an MPL component stays under our licence; MPL §3.3 explicitly allows combining MPL files into a "Larger Work" under other terms.
- Because we distribute the component in **Executable Form** (WASM), MPL §3.2 requires us to (1) make the **Source Code Form** of the MPL-covered files available, and (2) tell recipients how to get it, "by reasonable means in a timely manner, at a charge no more than the cost of distribution".
- If we modify MPL files (for example, patches to make LibreOffice build for WASM), those modified files must be published under MPL-2.0 too. Our own files are unaffected.
- **LibreOffice specifics (Verified, LibreOffice core `readlicense_oo/license/license.xml`, `distro-configs/LibreOfficeWASM32.conf` and `static/README.wasm.md` at HEAD `dccc0787`, 2026-12-09):**
  - The product is MPL-2.0 with about a hundred third-party components under their own terms. Most are permissive, MPL or LGPL/MPL dual. **Some are GPL-only and a default build includes them:** poppler (GPL-2.0, PDF import), many Hunspell dictionaries and hyphenation patterns (GPL-2.0/3.0), the Culmus and Linux Libertine G fonts (GPL-2.0) and the Breeze and Elementary icon themes (GPL). Our build must use `--disable-poppler`, ship no GPL dictionaries or fonts, and use the Colibre (CC0) or Sukapura (MPL-2.0) icon theme if it needs one. Register §3.3 lists each decision.
  - **The WASM build statically links Qt 5.15 qtbase** (`--enable-qt5`; Qt is LGPL-3.0 / GPL-2.0 / GPL-3.0, and we take LGPL-3.0). That is LGPL code linked into the Office binary, not a separate module. It is acceptable under the same reasoning as libheif, because the whole Office pack is itself a separately loaded module that our code only talks to: but the source offer for the pack must include the exact Qt source and **our build scripts**, so a user can rebuild the pack with a modified Qt (LGPL-3.0 §4(d)(0)). (Inferred reading of LGPL-3.0; added to §9.)
  - The prebuilt ZetaOffice CDN binary's configure options aren't public in the repository, so its component list can't be checked: we don't ship it (it would also break the same-origin rule).
  - "LibreOffice" is a trademark of The Document Foundation. We may say what we use ("powered by LibreOffice technology" or similar, subject to their trademark policy) but must not present AnyPDF as LibreOffice (Inferred).
  - Its source is far too large for Cloudflare Pages' per-file limit, so the source offer should point to a stable archive (a GitHub release asset or a pinned mirror) holding the exact upstream commit, our patches and our build scripts (Inferred on the size; confirm in P0-12).

### LGPL-3.0: dynamically loaded, replaceable module (libheif)
- LGPL-3.0 lets a non-LGPL program use the library if the user can replace it with a modified version (§4 "Combined Works"). In a browser that means:
  - libheif (and its HEVC decoder libde265 1.0.15, also LGPL-3.0: Verified, `libheif-js` 1.23.7 `LICENSE` and libde265 `COPYING`, 2026-12-09) is compiled to **its own WASM file**, loaded at runtime through a documented interface. It is never statically linked into, or bundled with, our own WASM or JS.
  - We ship its licence text and copyright notice, and provide its **Corresponding Source** plus the build scripts we used.
  - We must not forbid users from modifying the combined work or reverse-engineering it to debug such modifications. Under option (c) this is automatically true.
  - In practice a user swaps the library by building their own `libheif.wasm` and serving a fork of the app; since our code is open (option c), that is fully possible. Documenting the module interface in the pack manifest helps meet the "replaceable" requirement.
- **Codec patents are separate from copyright.** HEVC (inside HEIC) is patent-encumbered. An open-source licence for libheif does not license HEVC patents. Decoding HEIC in a free tool is common practice, but it is a residual risk, listed in §9 (Inferred).

### OFL-1.1 fonts (Playfair Display, Instrument Sans, Noto families)
- We may use, bundle, self-host and redistribute OFL fonts, including as web fonts, provided each copy carries the copyright notice and the OFL text (OFL conditions 1 and 2). Serving the WOFF2 files counts as distribution, so the notice goes on the third-party licences page and alongside the font files.
- We may not sell the fonts on their own (condition 1). Bundling them in a free app is fine.
- **Reserved Font Names (RFN).** If a font's copyright line declares a Reserved Font Name, a **modified** version (and subsetting can count as modifying) may not use that name. **Verified (google/fonts `OFL.txt` and font name tables, commit `11798075`, 2026-12-09):** Playfair Display reserves "Playfair Display"; Noto Sans SC, JP and KR reserve "Source" (from Adobe Source Han Sans); KaTeX's fonts reserve their names. Instrument Sans, Noto Serif CJK and the other Noto families we use declare none. So for the RFN fonts we either serve the published files (or the publisher's own `unicode-range` slices) unmodified, or rename our subsets in their internal name tables so they don't use the reserved name.
- **Embedding in output PDFs** (text we write into users' PDFs with an OFL font subset) is permitted; the OFL FAQ treats a document as not being a derivative of the font (Inferred from the FAQ, not re-checked).

### GPL-2.0 / GPL-3.0 / AGPL-3.0 (MuPDF, Ghostscript, coherentpdf, djvulibre; pdf2docx through PyMuPDF)
- Shipping any of them makes the whole app a GPL/AGPL work (§3, option b). Under the decision in §6 they are **forbidden in anything we serve to users**.
- **CI-only tools are fine.** GPL tools that run only in our CI and are never served to users (for example veraPDF for PDF/A validation) are not distributed, so they don't affect our licence. They must stay out of `apps/` and every pack.

### AI models (Phase 14)
Model weights are files we serve, so their licence applies to us just like an engine's. Model licences vary much more than software licences:
- **Allowed freely:** Apache-2.0, MIT, BSD, CC0, CC-BY-4.0 (attribution only).
- **Allowed with approval per model:** "responsible AI" licences with use restrictions (e.g. OpenRAIL-M) and vendor-specific licences with their own terms (e.g. Llama or Gemma community licences, which add acceptable-use policies and attribution or naming requirements). These require: an entry in an ADR or the pack manifest, the restrictions shown to the user **before** the download, and the required attribution in the UI.
- **Forbidden:** non-commercial licences (e.g. CC-BY-NC), "research only" licences, no licence, or a licence that requires telemetry or online activation.
- **Training-data terms** (e.g. tesseract's `tessdata`) count as part of the model's licence and are recorded the same way.
- Runtimes (ONNX Runtime Web, Transformers.js, WebLLM) are software and follow the software rules.

## 5. Constraint: we must not copy PDFCraft

PDFCraft (github.com/PDFCraftTool/pdfcraft) is AGPL-3.0 (Verified, `LICENSE` file, 2026-12-07). Copying or adapting any of its code would make that part of AnyPDF a derivative of an AGPL work and force option (b) on the whole app, whatever this ADR decides.

Rules (all of them also apply to AI-assisted code generation):
1. **No PDFCraft source code** in any form: copied, translated to another language, lightly edited, or reconstructed from memory.
2. **No PDFCraft assets or text:** its WASM builds (`public/pymupdf-wasm`, `public/libreoffice-wasm` and others), worker scripts, configuration files, translations, tool descriptions, README text, icons or images.
3. **What we may use:** its feature list, its observed behaviour and the lessons recorded in memory.md. Facts and ideas are not protected by copyright, only their expression is (Inferred; general copyright principle). PRD Appendix A, a factual mapping of its tool IDs to ours, is fine.
4. **How to work:** write each feature from our own spec (PRD, phase.md) and from primary sources (the PDF specification, engine documentation). Don't have PDFCraft's code open while writing the matching AnyPDF feature. When behaviour was inspired by PDFCraft, say so in the PR description (as memory.md already requires).
5. **Engines PDFCraft uses are not automatically allowed.** Several of them (PyMuPDF, coherentpdf) are forbidden under §6.

## 6. Decision

1. **AnyPDF's own code is licensed under Apache-2.0** (option c).
   - The `LICENSE` file is added in the first PR that publishes the repository or the first public build (see §8). Copyright line: "Copyright 2026 The AnyPDF authors".
   - Contributions are accepted under Apache-2.0 §5 (inbound = outbound). A DCO sign-off (`Signed-off-by:`) is recommended but no CLA is required. Whether the repository is public, and when, is the product owner's choice; this decision does not publish anything.
2. **Engines are restricted to the permissive stack**, plus MPL-2.0 and LGPL components under the conditions in §4. AGPL and GPL engines are not shipped.
3. **Commercial licences for MuPDF or Ghostscript are not bought now.** They may be reconsidered through a new ADR if a measured quality gap (P0-03 spikes, the benchmark) can't be closed with allowed engines. Any such engine ships as a separate optional pack outside the Apache-2.0 repository.
4. **The obligations in §7 are part of the Definition of Done** for any change that adds or upgrades a shipped dependency, engine, font or model.

**Why Apache-2.0 and not the others.**
- It fits the privacy promise: anyone can read the code and check that nothing is uploaded.
- It keeps every future path open, including AGPL or closed, without contributor agreements (§3, option c).
- It is compatible with every engine we plan to use, and its patent grant suits a codebase full of codecs and format parsers.
- It doesn't constrain monetisation (D-04).
- What we give up: competitors may fork AnyPDF into a closed product (accepted, since our moat is quality and speed of improvement, not secrecy), and free use of MuPDF and Ghostscript (accepted, since the permissive stack covers every P0/P1 tool on current knowledge; see the consequences in §8).

### 6.1 Allowed engines (shipped to users)
Every row was **Verified in P0-02 (2026-12-09)** at the version shown, from the npm tarball's licence files and the upstream repository; sources, commits, copyright holders and the libraries inside each binary are in the [engine licence register](../licences/engine-licence-register.md). "Partly" means the top-level licence is verified but some bundled parts are not yet (the register says which).

| Engine / library | Use | Version we'd pin | Licence (verified) | Category |
|---|---|---|---|---|
| PDFium WASM: `@embedpdf/engine-runtime-wasm32` (or `@embedpdf/pdfium`) | Parse, render, edit, forms | 3.6.0 (2.15.1) | Apache-2.0 wrapper (MIT for 2.15.1) + PDFium BSD-3-Clause + FreeType FTL, libjpeg-turbo, libpng, zlib, OpenJPEG, lcms2, libtiff, Abseil | Permissive. Partly: we must supply the PDFium and third-party notices the packages omit (F3) |
| pdf.js (`pdfjs-dist`) | Viewer text layer, second renderer | 6.5.438 | Apache-2.0 + QuickJS MIT, OpenJPEG BSD-2, qcms MIT, cmaps BSD-3, Foxit fonts BSD-3 | Permissive. **Don't serve `standard_fonts/LiberationSans-*` (GPL-2.0, F2)** |
| pdf-lib fork (`@cantoo/pdf-lib`), `@pdf-lib/fontkit` | Document assembly | 2.11.1, 1.1.1 | MIT | Permissive |
| qpdf (our WASM build; `@neslinesli93/qpdf-wasm` as a stopgap) | Linearise, encrypt, repair, check | v12.4.3 (0.3.1) | Apache-2.0 with a `NOTICE.md` (+ zlib, libjpeg-turbo) | Permissive; reproduce `NOTICE.md` |
| HarfBuzz (`harfbuzzjs`, `hb-subset`) | Text shaping, subsetting | 1.6.4 | MIT (harfbuzzjs) + MIT-Modern-Variant ("Old MIT", HarfBuzz) | Permissive |
| jSquash (MozJPEG, OxiPNG, libwebp, libavif, libjxl, resize) | Image codecs | jpeg 1.6.0, oxipng 2.3.0, png 3.1.1, webp 1.5.0, avif 2.1.1, jxl 1.3.0, resize 2.1.1 | Apache-2.0 wrappers + IJG/BSD-3/Zlib (MozJPEG), MIT (OxiPNG), BSD-3 + patent grant (libwebp, libjxl), BSD-2 + AOM Patent License 1.0 (libavif, libaom) | Permissive. Partly: avif and jxl tarballs ship no codec licences; we add them |
| OpenJPEG | JPX | v2.5.4 | BSD-2-Clause | Permissive |
| jbig2enc (+ Leptonica) | JBIG2 encoding | 0.32 (+ 1.87.0) | Apache-2.0 (+ BSD-2-Clause); jbig2enc's `doc/PATENTS` warns patent licences may be needed in some countries | Permissive; patent note in §9 |
| UTIF (`utif`) | TIFF | 3.1.0 | MIT | Permissive |
| OpenCV.js (our minimal build; `@techstark/opencv-js` as a stopgap) | Image processing | 5.1.0 (5.0.0-release.1) | Apache-2.0 (+ protobuf BSD-3 and zlib in the prebuilt) | Permissive |
| tesseract.js + `tesseract.js-core` + `tessdata_fast` / `tessdata_best` | OCR | 7.0.0, 6.1.2, repo commits `87416418` / `e12c65a9` | Apache-2.0 (+ Leptonica BSD-2, libpng, zlib, libjpeg IJG, libtiff, libwebp BSD-3, giflib MIT, openlibm inside the core) | Permissive. Partly: core ships no third-party notices |
| zxing-cpp (`zxing-wasm`) | Barcodes, QR | 3.1.8 | MIT wrapper + Apache-2.0 zxing-cpp + BSD-3 zint backend + Arimo (Apache-2.0) and OCR-B (permissive) fonts in the writer | Permissive |
| fflate | ZIP | 0.8.4 | MIT | Permissive |
| `docx`, `pptxgenjs`, `exceljs` | Office writers | 9.16.2, 4.0.1, 4.4.0 | MIT | Permissive |
| PKI.js, asn1js | Signatures | 4.0.1, 4.1.0 | BSD-3-Clause | Permissive |
| marked or markdown-it, KaTeX, highlight.js | Markdown, math, code | 18.4.1 / 15.0.3, 0.19.1, 11.12.0 | MIT (+ Gruber's BSD-3 Markdown notice in marked) / MIT, MIT + **OFL-1.1 fonts with RFNs** (KaTeX), BSD-3-Clause | Permissive; KaTeX fonts with care |
| ag-psd | PSD | 34.2.5 | MIT | Permissive |
| ONNX Runtime Web, Transformers.js, WebLLM | AI runtimes | 1.31.1, 4.3.2, 0.2.89 | MIT (+ upstream `ThirdPartyNotices.txt`, not in the npm tarball) / Apache-2.0 / Apache-2.0 | Permissive (each model separately, §4). Partly |
| LibreOffice (our WASM build) | Office ↔ PDF, EPUB/HTML → PDF | 26.8 series (tag fixed in P0-12) | MPL-2.0 + **LGPL-3.0 Qt 5.15 statically linked** + ~100 third-party; GPL parts must be configured out (F1) | **With care:** MPL and LGPL conditions, our own build, source offer with build scripts. ZetaOffice prebuilt: Unverified, not shipped |
| Bergamot translation runtime and models | AI-03 | 0.4.9 (published 2022) | MPL-2.0 runtime (+ marian MIT, others partly unverified); models per model | **With care:** MPL conditions; models per §4. Partly |
| libheif (+ libde265) via `libheif-js` | HEIC decode | 1.23.7 (libde265 1.0.15) | LGPL-3.0 | **With care:** separate replaceable WASM module, source offer; HEVC patent risk noted |
| Playfair Display, Instrument Sans, Noto families | UI and output fonts | google/fonts `11798075` | OFL-1.1. **RFN: Playfair Display; "Source" on Noto Sans SC/JP/KR** | **With care:** notices; serve RFN fonts unmodified or rename subsets |
| **Candidate:** `djvu-rs` | DjVu decode (CTP-13) | 0.46.0 | MIT (+ 36 permissive Rust crates) | Permissive; fidelity spike and provenance check before use (§8) |

### 6.2 Forbidden in anything shipped to users
| Engine / library | Licence (Verified 2026-12-09, register §5) | Why it matters | Alternative |
|---|---|---|---|
| MuPDF / PyMuPDF (incl. via Pyodide) | AGPL-3.0-or-later (`mupdf` 1.28.6); PyMuPDF AGPL-3.0. Commercial licence: Inferred | Would make AnyPDF AGPL | PDFium + pdf-lib + qpdf; our own redaction (architecture §6.7) |
| Ghostscript | AGPL-3.0-or-later (ghostpdl-10.08.0); its jpegxr part is under a licence its own `LICENSE` calls AGPL-incompatible | Same | Our own PDF/A pre-flight; PDFium/pdf-lib for colour conversion (spike in P0-03) |
| coherentpdf / cpdf | AGPL-3.0-or-later (`coherentpdf` 2.5.5, cpdf-source v2.9.4), or commercial per its README | Same | qpdf + pdf-lib |
| pdf2docx | **MIT** since Artifex's relicensing (corrected: the ADR guessed "possibly GPL"), but it requires PyMuPDF ≥ 1.26.7 (AGPL) and runs in Python | Same, through PyMuPDF | Our own layout engine (`packages/layout`) |
| djvulibre and libraries derived from it (e.g. DjVu.js) | GPL-2.0-or-later (DjVuLibre); GPL-2.0 (DjVu.js 0.5.4) | Would make AnyPDF GPL | `djvu-rs` (MIT), see §6.1 and §8 |
| Any other GPL-2.0/GPL-3.0/AGPL-3.0 component, **including GPL font files bundled inside allowed packages** (e.g. pdf.js's Liberation 1.x, LibreOffice's Culmus and Linux Libertine G) | | Same | OFL or Apache fonts |
| SSPL, BUSL, Commons Clause, Elastic License, Fair Core License and other "source-available" licences | | Field-of-use limits are incompatible with Apache-2.0 redistribution | |
| Non-commercial or research-only licences (software, fonts or models) | | Incompatible with redistribution under Apache-2.0 and with any D-04 outcome | |
| Unknown or missing licence | | No right to redistribute at all | |
| Anything requiring telemetry, online activation or a licence server | | Breaks "no network" and privacy rules | |
| **PDFCraft code or assets** | AGPL-3.0 (Verified) | §5 | Write it ourselves |

The machine-readable version of §6.1 and §6.2 is [`tools-cli/licence-policy.json`](../../tools-cli/licence-policy.json), enforced by `pnpm run licenses` (note: `pnpm licenses` without `run` is pnpm's built-in report, not our gate).

GPL and AGPL tools remain allowed **in CI and local development only** (e.g. veraPDF), as long as they are never served to users and never vendored into `apps/` or `packages/`.

## 7. Obligations and how we meet them

| Obligation | Applies to | How we meet it |
|---|---|---|
| Keep copyright notice and licence text with each copy | Every shipped component (permissive, MPL, LGPL, OFL, models) | A build step collects licence texts from `node_modules` and from every pack manifest into `/third-party-licenses.txt` (served with the app and cached offline) |
| Show notices where users can see them (Apache-2.0 §4(d) `NOTICE` texts, FTL credit, model attributions) | Apache-2.0 components with `NOTICE` files, FreeType, models that require attribution | A **third-party licences page** (static, reached from About and the footer) rendered from the same data: component, version, licence (SPDX), copyright, `NOTICE` text, source link. The UI around it is translated; licence texts stay in their original language |
| Pack metadata | Every WASM, font and model pack | `manifest.json` fields: `name`, `version`, `spdx`, `copyright`, `sourceUrl`, `sourceCommit`, `sha256`, `noticeFile`, `sourceOffer` (true for MPL/LGPL), `modified` (true if we patched it), and for models `useRestrictions` and `attribution` |
| Source offer: MPL-2.0 §3.2 | LibreOffice, Bergamot runtime, any other MPL file we ship | For each shipped version: an archive with the exact upstream source, our patches and our build scripts, linked from the third-party licences page and the pack manifest, kept available for as long as that version is served and for a reasonable period after (Inferred: MPL says "reasonable means", not a fixed period) |
| Source + replaceability: LGPL-3.0 §4 | libheif, libde265 | Separate WASM module with a documented interface; same source archive as above; no terms forbidding modification or reverse engineering |
| Our own licence | AnyPDF code | `LICENSE` (Apache-2.0) and `NOTICE` at the repo root; `NOTICE` and our licence on the third-party licences page too |
| No endorsement | BSD-3 components, trademarks (LibreOffice, Google, Mozilla) | Marketing and SEO copy may name engines factually ("uses pdf.js") but must not imply endorsement |
| Model restrictions | Models under OpenRAIL or vendor licences | Restrictions and attribution shown in the consent dialog before download |
| Enforcement | All of the above | CI licence gate (P0-06): `pnpm run licenses` checks installed production dependencies against [`tools-cli/licence-policy.json`](../../tools-cli/licence-policy.json) (built in P0-02) and fails on anything forbidden, unknown, needing an ADR, or under a with-care licence without an approval entry; a check that every pack manifest has the fields above. The gate reads `license` fields only, so bundled notices that packages omit (register §6) are added by hand from the [register](../licences/engine-licence-register.md). Final notices and SBOM audit in P13-03 |

## 8. Consequences and follow-ups

**Product consequences (Inferred; confirm with the P0-03 spikes).**
- **CTP-14 (XPS/OXPS → PDF)** loses its expected engine (MuPDF). P0-02 found no permissive XPS parser (npm registry search, 2026-12-09; a GitHub-wide search wasn't possible from the session, so "none exists" is Inferred). Options: libgxps (LGPL-2.1-or-later, usable under LGPL-3.0 as a separate module, but it brings GLib and cairo), our own XPS renderer (XPS is XML + fonts + images, so it's feasible but not small), or drop it. Decide when P15-17 is planned.
- **CTP-13 (DjVu → PDF)** now has a permissive decoder candidate: `djvu-rs` 0.46.0, MIT, pure Rust, "written from the public DjVu v3 specification" per its README (Verified licence, 2026-12-09; the clean-room claim is the author's and is Inferred until reviewed). CTP-13 stays at P2 and is **not dropped**; before use, run a fidelity spike and check that the code is not derived from DjVuLibre.
- **PDF/A (CFP-12) and colour conversion** rely on our own pre-flight and PDFium/pdf-lib instead of Ghostscript. Quality to be measured in the benchmark.
- **Redaction (SEC-05/06)** is our own implementation on PDFium, not MuPDF's `apply_redactions`, as architecture §6.7 already planned.
- No P0 or P1 tool depends on a forbidden engine, as far as we know today.

**Documentation updates (done in this PR).**
- [Development.md §6](../../Development.md#6-dependency-and-licence-policy): the policy table now matches §6.1/§6.2 above.
- [PRD.md §11](../../PRD.md#11-open-decisions-need-an-owner): D-01 marked decided.
- [architecture.md §4.1](../../architecture.md#41-candidate-engines-and-licences): the "Engines that depend on D-01" note now points here.
- [tasks.md](../../tasks.md): P0-01 and D-01 marked done.
- [memory.md](../../memory.md): new `licensing` `decision` entry.

**Later tasks.**
- **P0-02:** ~~verify every licence in §6.1 and §6.2 at the pinned version, list the libraries compiled into each WASM binary, check the fonts for Reserved Font Names, and produce the licence policy file for `pnpm licenses`~~ Done 2026-12-09: [register](../licences/engine-licence-register.md), `tools-cli/licence-policy.json`, `pnpm run licenses`.
- **P0-06:** the CI licence gate.
- **P0-11:** ~~add `LICENSE` (Apache-2.0), `NOTICE`, and a CONTRIBUTING note on Apache-2.0 §5 contributions and DCO sign-off~~ Done 2026-12-09 (added when merging P0-01, P0-08 and P0-11 into `main`).
- **P0-12:** the WASM build pipeline produces the source archives and manifest fields in §7.
- **P13-03:** final licence audit, SBOM and notices check before v1.0.

## 9. Where a lawyer's review would help most

If a qualified lawyer is engaged before the first public release (the PRD originally asked for one), these are the questions worth their time:
1. **MPL-2.0 source offer for a very large WASM build:** is a link to an archive of the exact source, patches and build scripts enough, and for how long must it stay up?
2. **LGPL-3.0 "replaceable" in a browser:** does a separately loaded WASM module with a documented interface meet §4 for a web app?
3. **HEVC patents** for client-side HEIC decoding in a free product, and whether to offer HEIC only where the browser can decode it natively.
4. **Model licences** (Phase 14): whether vendor licences with acceptable-use policies are compatible with redistributing the weights from our origin.
5. **The combined-work boundary** for AGPL WASM in a separate worker, only if a future ADR proposes shipping an AGPL engine.
6. **Qt statically linked inside the LibreOffice WASM** (added by P0-02): is publishing the exact source and our build scripts for the whole Office pack enough to meet LGPL-3.0 §4(d)(0) for the Qt part?
7. **Subsetting fonts with a Reserved Font Name** (added by P0-02): does serving per-script subsets of Playfair Display or Noto Sans CJK under their original names breach OFL §3, or is it covered by the publishers' own practice of serving such subsets?
8. **Codec and format patents beyond HEVC** (added by P0-02): jbig2enc's `doc/PATENTS`, libaom's AOM Patent License 1.0 and libjxl's and libwebp's patent grants.

## 10. Revisiting this decision

Revisit through a new ADR (superseding this one) if any of these happen: D-04 settles on a model that needs a different licence; a measured quality gap makes a commercial MuPDF or Ghostscript licence worth pricing; a licence check finds that an allowed engine's licence is different from what is expected here. (P0-02 found no such case: the findings at the top of this ADR change how we ship LibreOffice, pdf.js's fonts and the RFN fonts, not the decision.)
