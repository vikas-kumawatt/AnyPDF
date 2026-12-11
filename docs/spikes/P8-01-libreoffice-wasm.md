# P8-01 groundwork: LibreOffice WASM build and spike (d)

- **Task:** P8-01 (build and measurement only; the worker, consent dialog and UI are not part of this) · finishes spike (d) of [P0-03](P0-03-engine-spikes.md#5-spike-d-libreoffice-wasm) · **Date:** 2026-12-11 · **Author:** Claude · **Branch:** `build/P8-01-libreoffice-wasm`
- **Code:** recipe [`wasm/engines/libreoffice/`](../../wasm/engines/libreoffice/), measurement scripts [`spikes/p8-01/`](../../spikes/p8-01/README.md) (throwaway; never imported by product packages). Raw numbers: `spikes/p8-01/results/*.json`.

**Labels.** **Measured** means produced by the scripts in `spikes/p8-01/`, with the result file named. **Inferred** means reasoned from measurements, not measured. **Estimate** means a number from elsewhere that this spike did not check.

**Machine (Measured).** Cloud container, 4 vCPU Intel Xeon @ 2.10 GHz, 15.7 GiB RAM, Chromium 158.0.8127.88 headless (the preinstalled Playwright browser), Node 22.23.5. **This is not the PRD §6.1 reference laptop.** All timings below are from this container.

---

## Summary

| Question | Result | Label |
|---|---|---|
| Does our recipe build? | **Yes.** LibreOffice `26.8.3.1`, emsdk 4.0.10, headless, every configure flag accepted with `--enable-option-checking=fatal`. Compile 2 h 18 min with 4 jobs. Seven recipe fixes were needed (§1) | Measured |
| Licence (register F1) | **No Qt** linked, **no GPL-only component** in the built licence list, no poppler, no dictionaries, no fonts but OpenSymbol, artwork Colibre (CC0) only. Hunspell/Hyphen/MyThes **engines** are compiled in (tri-licensed; the needs-adr decision is still open) | Measured |
| Download size | 199.6 MB raw (190.3 MiB); **36.8 MiB brotli-11** (38.5 MB), 55.0 MiB gzip-9. `soffice.wasm` alone is 147.5 MiB raw, **32.8 MiB brotli** | Measured |
| Cloudflare 25 MiB per-file limit | `soffice.wasm` is over it **even compressed**, so it must be chunked: 7 × 24 MiB raw parts (the pipeline's `chunkSize`). `soffice.data` needs 2 | Measured sizes; chunk plan Inferred |
| Cold start (page → UNO ready) | **2.18 s** median (2.10–2.23 s, 5 rounds), files served from loopback with the HTTP cache off, so network transfer is **not** included | Measured |
| First conversion after boot | 0.69 s (`arabic-rtl.docx`, 1 page); the same file warm takes 0.05 s | Measured |
| Warm DOCX → PDF | **64 ms** median per file (37–104 ms) over 10 files × 5 rounds, 1–3 pages each | Measured |
| Fidelity | Text metrics (CER/WER/reading order against the corpus truth) **identical** to desktop LibreOffice 24.2 on all 10 files. SSIM against desktop ≥ 0.96 on 9 of 10 files; CJK 0.858, where the desktop reference is the odd one out (§4) | Measured; CJK cause Inferred |

**Verdict.** The GPL-free, Qt-free Office pack is buildable from our recipe, and it is fast once loaded. The real cost is download size: ~37 MiB brotli on first use (half the PRD's ≈ 75 MB **Estimate**, which counted raw or a different build), so the consent-and-size dialog and OPFS caching in P8-01 stay necessary. Nothing here blocks P8-01.

---

## 1. The build (Measured)

| | |
|---|---|
| Source | `libreoffice-26.8.3.1.tar.xz`, sha256 `83006a81…de28` (pinned in `wasm/manifest.json`) |
| Toolchain | emsdk **4.0.10** (`b7dc6e57…`), image `emscripten/emsdk:4.0.10@sha256:90b757eb…`; native build side gcc 13.3.0 on Ubuntu 24.04 (apt from snapshot `20261201T000000Z`) |
| Configure | `build.args.configure` in the manifest: `--host=wasm32-local-emscripten --disable-gui --with-wasm-module="writer calc impress" --with-package-format=emscripten --disable-poppler --disable-pdfium --without-myspell-dicts --without-fonts --with-theme=colibre --disable-coinmp --disable-lpsolve … --with-vendor="AnyPDF build"` |
| Times | configure + fetch ≈ 10 min including retries (network; approximate, from log timestamps); compile 09:01–11:19 UTC = **2 h 18 min** with `PARALLELISM=4`, `--network none`, cold ccache |
| Disk | 6.7 GB build tree + 243 MB external tarballs |
| Output | `workdir/installation/LibreOffice/emscripten/`: `soffice.js`, `soffice.wasm`, `soffice.data`, `soffice.data.js.metadata` (the loader fetches the metadata at run time, so it is now a declared output), `favicon.ico` |

**How it was run.** It used the Dockerfile's own images and the recipe's `build.sh` steps through `docker run`: configure and fetch with network via the agent proxy, and build with `--network none`. It did not go through `pnpm wasm:build` under BuildKit. The Dockerfile changes were checked step by step but not as one end-to-end BuildKit run, so the build is **not** recorded as a published artifact (`artifact` stays `null`, status `pipeline-only`). The sizes and sha256 values are in the manifest's `measuredBuild`.

**Network.** No host was blocked. Hosts used: Docker Hub, `snapshot.ubuntu.com`, `download.documentfoundation.org` and `dev-www.libreoffice.org`. snapshot.ubuntu.com returned intermittent 500/502/503 errors on cache misses (the same URL succeeded on retry from the host too), so the Dockerfile now retries apt.

**Recipe fixes needed** (all in `wasm/engines/libreoffice/` and `tools-cli/src/wasm/build.mjs`):

1. The native build side needs **GCC ≥ 13** (the emsdk image has 11.4): new Ubuntu 24.04 `tools` stage with `/emsdk` copied from the pinned emsdk image.
2. **meson and ninja** are required (HarfBuzz is built with meson).
3. `CFLAGS=-O3` from `common/env.sh` plus LibreOffice's `-Werror` made emcc warn and broke the configure probe for `-gsplit-dwarf`: the recipe unsets `CFLAGS`/`CXXFLAGS`.
4. A cross build has build-side externals too: `make gb_Side=build fetch` after `make fetch`, otherwise the offline build tries to download `libepoxy`.
5. There is no `build-nocheck` target at this tag: `make build PARALLELISM=$JOBS`.
6. LibreOffice refuses to build as root unless `$container` is set: `ENV container=docker`.
7. The source tarball has no top-level `NOTICE`; the build generates `instdir/NOTICE`.

Pipeline plumbing: with `build.network`, `build.mjs` now passes `--network host` (so BuildKit reaches a loopback proxy) and the proxy CA as a BuildKit secret, mounted with `mode=0444` because apt drops to the `_apt` user.

## 2. Licence check of the built output (Measured)

Script: `spikes/p8-01/src/licence.mjs`; result: `results/licence.json`. Sources: the build's `LICENSE.html` (LibreOffice's `license.xml` filtered by this build's `BUILD_TYPE`, now shipped as `licenses/libreoffice-LICENSE.html`), `config_host.mk`, and printable strings in `soffice.wasm` and `soffice.data`.

| Check | Result |
|---|---|
| Qt | `ENABLE_QT5`/`ENABLE_QT6` empty; **0** Qt strings in either file; no Qt entry in the licence list. **Qt is not linked** |
| poppler | `ENABLE_POPPLER` empty; 0 strings; not listed |
| GPL-only components | **None.** Zstandard links the GPL-2.0 text, but its entry says "dual-licensed under BSD or GPLv2" and quotes the BSD text, so we take BSD |
| Dictionaries, hyphenation patterns, thesauri | None in `soffice.data`. The Hunspell, Hyphen and MyThes **engines** are compiled in (service names and the default path `file:///usr/share/hunspell` are in the code) |
| Fonts | Only `opens___.ttf` (OpenSymbol, LibreOffice's own). "culmus" and "Linux Libertine G/O" occur only as names in font-substitution tables |
| Icons | `images_colibre.zip` (CC0). "breeze_dark" occurs only as a theme name |
| Solvers | `ENABLE_COINMP` and `ENABLE_LPSOLVE` empty; only the CoinMP service name occurs as a string |
| Vendor | `OOO_VENDOR = AnyPDF build` |

Register finding F1 and §3.3 are updated with these results. One open licence decision remains: the Hunspell/Hyphen engines are GPL-2.0 OR LGPL-2.1 OR MPL-1.1 (we would take LGPL-2.1 or MPL-1.1), which the policy file marks needs-adr. Alternatively they could be stripped; that would need `--enable-wasm-strip` work, **Inferred** and not tried.

## 3. Size and chunking (Measured, `results/sizes.json`)

| File | Raw | gzip -9 | brotli -11 | 24 MiB parts (raw) |
|---|---|---|---|---|
| `soffice.wasm` | 147.51 MiB | 49.59 MiB | **32.82 MiB** | 7 |
| `soffice.data` | 41.90 MiB | 5.22 MiB | 3.81 MiB | 2 |
| `soffice.js` | 0.71 MiB | 0.13 MiB | 0.11 MiB | 1 |
| `soffice.data.js.metadata` | 0.19 MiB | 0.02 MiB | 0.02 MiB | 1 |
| **Total** | **190.32 MiB** | **54.97 MiB** | **36.76 MiB** | 11 |

- `soffice.wasm` has no debug or name sections: 92.8 MiB of code and 53.8 MiB of data segments (Measured, section walk).
- Of `soffice.data`, 34 MiB is `share/config`: mostly `soffice.cfg/modules` UI files (24 MiB raw), which a headless converter never shows. Stripping them is a possible size win of up to ~24 MiB raw, ~2 MiB brotli (**Inferred**, not tried).
- **Chunking plan (Inferred).** Cloudflare Pages limits each stored file to 25 MiB, and it stores files uncompressed, so the raw size is what counts. The pipeline already splits at `chunkSize` = 24 MiB (`soffice.wasm.part000…006`). The Office worker should fetch the parts in parallel, verify each part's sha256 from the manifest, concatenate them into one `ArrayBuffer` (or OPFS file) and pass it to `WebAssembly.compile`. Streaming compilation is then lost, which costs some cold-start time that was not measured here. Compression stays the CDN's job. If the release host serves brotli, a first visit downloads about 37 MiB.

## 4. Cold start, warm conversion and fidelity

Harness: `spikes/p8-01/src/run-browser.mjs` (results in `results/browser.json`, summarised in `results/summary.json`). Each round uses a fresh browser context with the HTTP cache disabled. The page writes the nine bench Noto fonts into the in-memory file system in `preRun` (the pack has no fonts of its own), then boots `soffice.js`. A small UNO script (`web/lo-convert.js`, loaded through `Module.uno_scripts` into LibreOffice's main thread) converts with `loadComponentFromURL(Hidden)` and `storeToURL(writer_pdf_Export)`. The page is cross-origin isolated (COOP/COEP); the production CSP was **not** applied in this run.

**Cold start (Measured, 5 rounds).** Timings from appending the `<script>` tag: `preRun` (data package loaded and mounted) 0.65 s, `uno_main` 1.24 s, UNO ready **2.18 s** median (2.10–2.23 s). Loopback serving means this **excludes network transfer**. Adding ~37 MiB brotli at 50 Mbit/s would add ~6 s (**Inferred**). The first conversion is slower than later ones, which fits V8 compiling functions lazily on first call (**Inferred**).

**Conversion (Measured).** The first conversion after boot takes 0.69 s median; every later conversion takes 37–104 ms, with a median of 64 ms over 50 conversions. Zero failures.

| File | Pages | 1st pass median (ms) | Warm median (min–max) (ms) | CER | WER | Reading order | vs desktop text | SSIM vs desktop per page |
|---|---|---|---|---|---|---|---|---|
| `arabic-rtl.docx` | 1 | 689 (first after boot) | 53 (43–57) | 0.008 | 0.093 | 0.5 | same | 0.961 |
| `cjk.docx` | 1 | 161 | 54 (42–61) | 0.016 | 2.250 | 0 | same | 0.858 |
| `columns.docx` | 2 | 141 | 74 (65–92) | 0.000 | 0.000 | 1 | same | 0.992 / 0.996 |
| `header-footer.docx` | 3 | 143 | 85 (77–104) | 0.041 | 0.044 | 1 | same | 0.992 / 0.993 / 0.992 |
| `headings-lists.docx` | 1 | 85 | 45 (43–60) | 0.014 | 0.032 | 1 | same | 0.995 |
| `hindi.docx` | 1 | 154 | 64 (52–78) | 0.037 | 0.328 | 0 | same | 1.000 |
| `hyperlinks.docx` | 1 | 59 | 41 (37–52) | 0.000 | 0.000 | 1 | same | 0.998 |
| `images.docx` | 1 | 260 | 85 (69–97) | 0.000 | 0.000 | 1 | same | 0.996 |
| `simple.docx` | 1 | 64 | 62 (53–73) | 0.000 | 0.000 | 1 | same | 0.991 |
| `tables.docx` | 1 | 127 | 91 (85–95) | 0.000 | 0.000 | 1 | same | 0.977 |

Fidelity script: `spikes/p8-01/src/score.mjs` (`results/fidelity.json`). Text is extracted with PDFium and scored with the bench harness metrics (`cer`, `wer`, `readingOrder`) against the P0-07 truth files. SSIM compares page renders at 100 DPI against desktop LibreOffice **24.2.7.2** (Ubuntu package, `src/native-ref.sh`, fontconfig limited to the same Noto fonts). The desktop reference is two major versions older than the WASM build.

- **Text: WASM equals desktop on every metric for every file.** The non-zero CER/WER/reading-order values come from extraction and truth conventions shared by both outputs (CJK has no word boundaries, RTL and Devanagari order), not from the WASM build (**Inferred** from the equality).
- **SSIM ≥ 0.95 (the PRD Office→PDF target) on 9 of 10 files.** The exception is CJK at 0.858. There the desktop 24.2 output embeds the variable Noto Sans SC as a Type 3 "NotoSansSC-Thin" instance with different line spacing. The WASM output embeds "NotoSansSC-Regular" and, by eye, looks right. So the gap is most likely the old desktop version's variable-font handling (**Inferred** from one side-by-side render; not checked against desktop 26.8).
- All PDFs embed the requested Noto fonts (`pdffonts`). `hindi.docx` names Noto Sans Arabic as its complex-script font, and both builds behave the same with it.
- **PRD target "10-page DOCX ≤ 8 s after the engine is cached":** the corpus has no 10-page DOCX. At 77–104 ms for 3 pages warm, a 10-page text document is far below 8 s even with a large margin (**Inferred**; to be measured with a real 10-page file on the reference laptop).

## 5. What P8-01 still needs (not done here)

- Run `pnpm wasm:build libreoffice --record` end to end under BuildKit and publish the chunked artifact.
- Decide on the Hunspell/Hyphen engines (ADR or strip).
- Ship fonts: the pack has none, so P8-01 must load OFL fonts (the bench Noto set at minimum, plus metric-compatible Liberation/Carlito/Caladea for Office documents) into the worker's file system before boot.
- Run under the production CSP (Trusted Types and `importScripts` of the UNO script inside LibreOffice's worker were not tested). Measure on the reference laptop, including download, chunk reassembly and memory: the module is linked with `TOTAL_MEMORY=1GB`, so each instance reserves 1 GiB (**Inferred** from the link flags; not measured).
- Idle shutdown and warm-instance policy in the worker.
