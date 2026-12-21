# @anypdf/engine-pdfium

The PDFium adapter (task P1-10, [ADR-0002](../../docs/adr/0002-pdfium-primary-engine-pdfjs-text-layer.md)). It fills the `loader`, `renderer` and `text` roles of [`@anypdf/engine-api`](../engine-api/README.md) over the vendored PDFium WASM (`@embedpdf/engine-runtime-wasm32` 3.6.0, [wasm/manifest.json](../../wasm/manifest.json)).

```ts
import { createPdfiumEngine } from '@anypdf/engine-pdfium';

// In a worker: `createPdfium` is the default export of the embedpdf.browser.js glue,
// served same-origin from /engines/ (or loaded from a pack). This package fetches nothing.
const engine = await createPdfiumEngine({
  instantiate: () => createPdfium({ locateFile: (f) => `/engines/pdfium/${f}` }),
});
const doc = await engine.roles.loader.open(bytesOrBlob, { password });
const image = await engine.roles.renderer.renderPage(doc, 0, { scale: 300 / 72 });
postMessage(image, [image.data.buffer]); // the buffer is the caller's: transfer it
```

## What it does

| Role | Behaviour |
|---|---|
| `loader` | Copies the file into the WASM heap once and keeps it until `close`. Opens every document with the form-fill environment (no callbacks, no JavaScript platform: ADR-0006). Error codes: `not-a-pdf` (no `%PDF-` header or `n 0 obj` in the first 64 KiB), `damaged-file`, `password-required`, `wrong-password`, `unsupported-feature` (unknown security handler). Page sizes are of the media box ∩ crop box, before `/Rotate`. A page PDFium cannot load (missing page object, `/Count` larger than the page tree) takes the size of the page before it, and rendering or reading it rejects with `damaged-file`, and its `PageInfo` has `damaged: true` so the viewer can say so per page (P1-17); the other pages work. `outline()` returns the bookmark tree (title, page index when the bookmark has a destination or GoTo action in range; at most 32 levels and 10,000 items, cycles skipped) |
| `renderer` | Whole pages and regions (view space), annotations (`FPDF_ANNOT`) and form widgets (`FPDF_FFLDraw`, so NeedAppearances values show), any background colour including transparent. Output is RGBA in a fresh buffer of exactly `stride × height` bytes: one copy out of the heap, transferable. Renders over `maxPixels` (default 2^25) reject with `limit-exceeded` |
| `text` | Page text in PDFium's order with `\n` between lines; runs split on line, font, size and direction; one loose (line-height) box per code point, in view space, clipped to the page. C0 controls (unmapped CIDs), surrogates and U+FFFE/FFFF are dropped. Font names lose their subset tag (`ABCDEF+`) |
| extra | `registerFallbackFont(bytes, { tier })`: a font for characters no page font has (non-embedded CJK renders blank otherwise, P0-03 §2 row 4). The caller loads the font from a pack |

After a WASM trap every call rejects with `engine-crashed`: the job system (P1-08) must replace the worker. One adapter is one single-threaded WASM instance; pooling is P1-08's job.

## Tests

`pnpm wasm:build pdfium` first (downloads the pinned npm tarball, no Docker). Without the build the WASM tests are skipped locally and fail in CI, which builds it before `pnpm test`.

- `src/contract.test.ts`: the shared engine contract (loader, renderer, text).
- `src/engine.test.ts`: text boxes lie on the rendered ink for every `/Rotate`; a region equals the same crop of the whole page; RGBA byte order; transferable hand-off; NeedAppearances drawn; every encrypted corpus file opens with its user and owner password (Unicode passwords included); font info; RTL runs; crash and load-failure states.
- `src/corpus.test.ts`: every PDF in `bench/corpus/` (the large on-demand files only if built): open, page infos, render (scale 0.5) and text of every page. 2026-12-14, Node 22: 150 files open, 9 refused as the manifest expects, 1,262 pages, 8 unloadable pages rejected per page, slowest file 2.4 s (`damaged-decompression-bomb`), whole sweep about 8 s. Four damaged files the manifest expects to open don't open in PDFium (header after 1 KB of garbage, no header, objects only, truncated); repair them with qpdf (P1-12) first.
- `src/geometry.test.ts`, `src/text-runs.test.ts`: the pure page-to-view mapping and run building.

## Pixel hand-off (still-open.md, P0-03 §2 row 2)

`pnpm --filter @anypdf/engine-pdfium measure:handoff [rounds]` renders page 1 of 62 corpus files in a module worker in Chromium, under the production CSP and Trusted Types, and times request → pixels on the main thread. 2026-12-14, Chromium 158, 4-vCPU cloud container, 3 rounds, ms per page, median / p95:

| | 150 DPI (2.1 MP) | 300 DPI (8.5 MP) |
|---|---|---|
| rasterise only, nothing copied | 5.7 / 29.3 | 26.0 / 56.0 |
| spike hand-off: zeroed array, row-by-row copy, transfer | 11.9 / 37.0 | 50.5 / 84.9 |
| one copy of the whole bitmap, transfer | 11.5 / 35.4 | 50.5 / 85.1 |
| this adapter (`renderPage`, form layer drawn, one copy) | 13.3 / 39.3 | 48.2 / 87.3 |

One copy instead of row by row makes **no measurable difference**, and the transfer is nearly free (end to end ≈ time in the worker). What remains is copying 34 MB out of the WASM heap into fresh memory, about as long as rasterising. The heap cannot be transferred, and every path from it to a canvas copies at least once, so the adapter can't remove it. Options for the viewer (P1-15): render 300 DPI as tiles (regions) so each hand-off is small and the first tile shows sooner, or draw into an `OffscreenCanvas` inside the worker. 0 CSP or Trusted Types violations.
