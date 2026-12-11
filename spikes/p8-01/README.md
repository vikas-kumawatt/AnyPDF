# P8-01 LibreOffice WASM spike (throwaway)

Measurement code for [P8-01 groundwork: LibreOffice WASM build and spike (d)](../../docs/spikes/P8-01-libreoffice-wasm.md). **Not product code:** nothing in `apps/` or `packages/` may import it, and it is not a pnpm workspace member. It makes no network calls; everything is served from 127.0.0.1. Test data only (the P0-07 corpus and the bench Noto fonts).

## Layout

| Path | What |
|---|---|
| `src/sizes.mjs` | Raw, gzip -9 and brotli -11 sizes, sha256 and 24 MiB part counts of a build output → `results/sizes.json` |
| `src/licence.mjs` | Components in the built `licenses/libreoffice-LICENSE.html`, GPL markers in WASM/data strings, relevant `config_host.mk` switches → `results/licence.json` |
| `src/native-ref.sh` | Converts the corpus DOCX files with the host's desktop `soffice` (fontconfig limited to the bench fonts) → `.cache/native/` |
| `src/server.mjs` | Loopback server with COOP/COEP for the build output, `web/`, the corpus and the fonts; accepts PDF uploads into `.cache/wasm/` |
| `web/page.mjs`, `web/index.html` | Boots `soffice.js` with the fonts written into its file system; `window.spike.convert()` |
| `web/lo-convert.js` | UNO script run in LibreOffice's main thread (`Module.uno_scripts`): load hidden, `storeToURL(writer_pdf_Export)`, send timings and bytes back |
| `src/run-browser.mjs` | Playwright driver: N cold rounds, each converting every DOCX twice → `results/browser.json` |
| `src/summarize.mjs` | Medians and ranges → `results/summary.json` |
| `src/score.mjs` | PDFium text vs corpus truth (bench `cer`/`wer`/`readingOrder`) for WASM and desktop PDFs, SSIM WASM vs desktop → `results/fidelity.json` |

## Reproduce

From the repository root, on Linux with Docker, a desktop LibreOffice (`soffice`) for the reference, and the preinstalled Chromium. **Don't run `playwright install`.** The LibreOffice build takes over two hours on 4 vCPUs and needs network for its configure and fetch steps.

```bash
pnpm install
pnpm wasm:fetch
pnpm bench:fonts
```

```bash
pnpm wasm:build libreoffice
```

Then, with `OUT` set to the build output directory (the one holding `soffice.wasm` and `licenses/`):

```bash
node spikes/p8-01/src/sizes.mjs "$OUT"
```

```bash
node spikes/p8-01/src/licence.mjs "$OUT" path/to/libreoffice/build/tree
```

```bash
bash spikes/p8-01/src/native-ref.sh
```

```bash
node spikes/p8-01/src/run-browser.mjs "$OUT" 5
```

```bash
node spikes/p8-01/src/summarize.mjs
```

```bash
node spikes/p8-01/src/score.mjs
```

The build tree argument to `licence.mjs` is optional; it adds the `config_host.mk` switches to the result.
