# P0-03 engine spikes (throwaway)

Measurement code for the [P0-03 spike report](../../docs/spikes/P0-03-engine-spikes.md), which decided [ADR-0002](../../docs/adr/0002-pdfium-primary-engine-pdfjs-text-layer.md). **Not product code:** nothing in `apps/` or `packages/` may import it, ESLint ignores `spikes/**`, and it is not a pnpm workspace member. It fetches nothing over the network at run time; the inputs below are fetched once by hand.

## Layout

| Path | What |
|---|---|
| `src/pdfium.mjs` | Minimal PDFium wrapper over the vendored `@embedpdf/engine-runtime-wasm32` FPDF_* exports (open, render, text + char boxes, forms, save, fallback fonts) |
| `web/` | Browser harness (`harness.mjs`, `pdfium-worker.mjs`) run under the production CSP and Trusted Types |
| `src/server.mjs` | Local static server on 127.0.0.1 with the production headers (`prod`) or without COOP/COEP (`nocoi`). Refuses pdf.js's Liberation fonts (GPL, P0-02 flag F2) |
| `src/run-browser.mjs` | Playwright driver for ADR-0002 rows 1, 2, 3, 5, 7, 8, 13 → `results/browser.json` |
| `src/score.mjs` | Rows 4 and 7: SSIM / pixel diff, poppler side-by-sides for review, text-layer IoU → `results/fidelity.json`, `results/text-layer.json` |
| `results/fidelity-review.json` | Row 4 classification of every page with SSIM < 0.98, by eye (hand-written) |
| `src/pdfium-capabilities.mjs` | Rows 11 and 12 → `results/pdfium-capabilities.json` |
| `adapters/*.ts` | `pnpm bench` adapters (P0-07 harness) for PDFium, pdf.js and tesseract.js (row 6, spike e) |
| `src/pdflib.mjs`, `src/qpdf.mjs`, `src/codecs.mjs`, `src/sizes.mjs` | Spikes b, c, f and row 9 |
| `src/summarize.mjs` | Writes `results/summary.md` from the JSON files |
| `src/files.mjs` | The 50-file selection and page sampling |

## Reproduce

From the repository root, on Linux with Docker (for the WASM builds) and the preinstalled Chromium. **Don't run `playwright install`.**

```bash
pnpm install
pnpm wasm:fetch
pnpm wasm:build qpdf openjpeg mozjpeg jbig2enc
pnpm bench:fonts
pnpm bench:corpus --large
(cd spikes/p0-03 && pnpm install --ignore-workspace)
```

`pnpm bench:corpus --large` builds `image-heavy-100mb.pdf` and then may stop with ENOENT on `truth/large-2500-pages.json`; the file it needs is already built (reported in the spike report §9).

One-off inputs in `spikes/p0-03/.cache/` (gitignored):

- **pdf.js standard fonts without Liberation:** copy `node_modules/pdfjs-dist/standard_fonts/*` to `.cache/pdfjs-standard-fonts/` and delete `LiberationSans-*` and `LICENSE_LIBERATION`.
- **tessdata_fast** at commit `87416418` (P0-02 register), from `https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/87416418/<lang>.traineddata` into `.cache/tessdata_fast/`. sha256:

  ```
  e3206d3dc87fd50c24a0fb9f01838615911d25168f4e64415244b67d2bb3e729  ara.traineddata
  a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730  chi_sim.traineddata
  19d219bbb6672c869d20a9636c6816a81eb9a71796cb93ebe0cb1530e2cdb22d  deu.traineddata
  7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2  eng.traineddata
  ced037562e8c80c13122dece28dd477d399af80911a28791a66a63ac1e3445ca  fra.traineddata
  11f9e43ab227f786352a50f75c94c2e9906f1baba86d93276da19da7ce0904db  heb.traineddata
  4c73ffc59d497c186b19d1e90f5d721d678ea6b2e277b719bee4e2af12271825  hin.traineddata
  1f5de9236d2e85f5fdf4b3c500f2d4926f8d9449f28f5394472d9e8d83b91b4d  jpn.traineddata
  6b85e11d9bbf07863b97b3523b1b112844c43e713df8b66418a081fd1060b3b2  kor.traineddata
  9cf5d576fcc47564f11265841e5ca839001e7e6f38ff7f7aacf46d15a96b00ff  osd.traineddata
  c4932b937207a9514b7514d518b931a99938c02a28a5a5a553f8599ed58b7deb  por.traineddata
  e16e5e036cce1d9ec2b00063cf8b54472625b9e14d893a169e2b0dedeb4df225  rus.traineddata
  6f2e04d02774a18f01bed44b1111f2cd7f3ba7ac9dc4373cd3f898a40ea6b464  spa.traineddata
  ```

- **qpdf with exceptions** (optional, for `results/qpdf-wasm-exceptions.json`): in a scratch copy of `wasm/manifest.json`, add `-DCMAKE_CXX_FLAGS=-O3 -fwasm-exceptions` to the qpdf recipe's CMake arguments and `-fwasm-exceptions` to its link flags, build it to a scratch directory, then run the scripts with `QPDF_DIST=<that dir>` (`qpdf.mjs`) or `QPDF_EH_DIST=<that dir>` (`sizes.mjs`). Restore the manifest afterwards.

Then:

```bash
node spikes/p0-03/src/run-browser.mjs
node spikes/p0-03/src/score.mjs
node spikes/p0-03/src/pdfium-capabilities.mjs
node spikes/p0-03/src/pdflib.mjs
node spikes/p0-03/src/qpdf.mjs
node spikes/p0-03/src/codecs.mjs
node spikes/p0-03/src/sizes.mjs
pnpm bench --adapter ./spikes/p0-03/adapters/pdfium.ts --task open,extract-text --out spikes/p0-03/.cache/bench-pdfium
pnpm bench --adapter ./spikes/p0-03/adapters/pdfjs.ts --task open,extract-text --out spikes/p0-03/.cache/bench-pdfjs
OCR_TIMINGS=1 pnpm bench --adapter ./spikes/p0-03/adapters/tesseract.ts --task ocr --out spikes/p0-03/.cache/bench-tesseract
node spikes/p0-03/src/summarize.mjs
```

`run-browser.mjs --only=ttfp,render,...` runs a subset and merges into the existing `results/browser.json`. `score.mjs` needs poppler's `pdftoppm` on the machine for the review images: it is a local review tool only (GPL), never a dependency.
