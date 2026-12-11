# WASM build pipeline (P0-12)

Every WASM engine AnyPDF ships is either **built here from pinned sources in a pinned Docker image** or **vendored from a pinned npm tarball**, and every output file is recorded by sha256. The pipeline is Node built-ins plus `curl`, `git`, `tar` and Docker; it lives in [`tools-cli/src/wasm/`](../tools-cli/src/wasm/).

```bash
pnpm wasm:fetch                    # published prebuilt artifacts -> wasm/dist/<engine>/, sha256-checked
pnpm wasm:fetch qpdf --smoke       # one engine, then run its smoke test
pnpm wasm:build                    # build every engine except heavy ones (LibreOffice) in Docker
pnpm wasm:build qpdf openjpeg      # just these
pnpm wasm:build libreoffice        # heavy: hours, several GB (also: --all)
pnpm wasm:build --list             # engines, status, published tag
```

| Option | Applies to | What it does |
|---|---|---|
| `--local` | build | Use `emcc` on `PATH` instead of Docker. Must be the same emsdk version as the engine's toolchain; the input hash records the builder, so local and Docker builds are cached separately |
| `--no-cache` | build | Ignore the build cache (and Docker's layer cache for `--verify-repro`) |
| `--verify-repro` | build | Build twice from scratch and compare every output's sha256; the result goes into `build-info.json` as `reproducible` |
| `--record` | build | Write the artifact (tag, input hash, files, chunks) into `wasm/manifest.json` and stage the release assets in `wasm/release/<tag>/`. Docker or vendored builds only |
| `--from <dir\|url>` | fetch | Read assets from `<dir>/<tag>/` or `<url>/<tag>/` instead of the GitHub release |
| `--smoke` | fetch | Run the smoke test after fetching (build always runs it) |
| `--cache-dir`, `--dist`, `--jobs`, `--keep-workdir`, `--release-dir` | | Paths and parallelism. The cache defaults to `$ANYPDF_WASM_CACHE` or `~/.cache/anypdf/wasm` |

## Layout

| Path | What |
|---|---|
| [`manifest.json`](manifest.json) | Per engine: version, pinned sources, licence (ADR-0003 §7 fields), toolchain, build arguments, expected outputs, and the published `artifact` (or `null`) |
| `engines/<engine>/Dockerfile` | `FROM` the emsdk image **pinned by digest** (a test checks it matches `toolchains` in the manifest), copies the staged context, runs `build.sh` with `--network=none`, exports `/out` |
| `engines/<engine>/build.sh` | The recipe. Reads `config.sh` (generated from the manifest: `ARGS_<NAME>` arrays from `build.args`), writes the outputs and the upstream licence files to `$OUT_DIR` (`licenses/`) |
| [`common/env.sh`](common/env.sh), [`common/leptonica.sh`](common/leptonica.sh) | Shared flags (ES module, single-threaded, `-ffile-prefix-map` for reproducibility) and the shared Leptonica build |
| `smoke/<engine>.mjs` | Functional check of a built engine on synthetic input. Kept outside the recipes so editing a test doesn't change any input hash |
| `dist/`, `release/` | Outputs and release staging (git-ignored) |

## How it stays honest

- **Sources are pinned.** Release tarballs and npm tarballs by sha256 (npm also by its sha512 `integrity`). Git sources by full commit **and** a tree digest of `git archive` at that commit (`treeDigest` in `hash.mjs`: path, exec bit and content hash per file), because GitHub's on-the-fly archive tarballs aren't byte-stable. A new source starts with an empty pin: the build refuses to run and prints the computed value, which a person checks against upstream before pasting it in.
- **The toolchain is pinned** by image digest. Compile steps run with `--network=none`, so everything the build uses is in the context.
- **Input hash.** sha256 of the canonical JSON of: engine, version, source pins, the manifest `build` block, the tree digests of the recipe and `common/`, and the builder (image digest or local emcc version). The build cache is keyed by it; `wasm:fetch` refuses an artifact whose recorded input hash no longer matches the manifest and recipes (a stale artifact).
- **Reproducible.** `--verify-repro` builds twice with no caches. Checked for OpenJPEG and qpdf (identical), and a `--local` build of OpenJPEG matched the Docker build byte for byte.
- **Chunks.** Cloudflare Pages serves at most 25 MiB per file, so any output over `chunkSize` (24 MiB) is published as `<file>.part000`, `.part001`, …, each with its own sha256, plus the sha256 of the joined file. `wasm:fetch` checks each chunk, joins, then checks the whole file.
- **Provenance.** Each build writes `build-info.json` next to its outputs: input hash, builder, toolchain, time, duration, source pins, licence block, output hashes and the reproducibility result.

## Publishing (owner)

Artifacts are published as GitHub releases on this repository (public, so `wasm:fetch` needs no token). Nothing is published yet: every `artifact` is `null`, so `pnpm wasm:fetch` reports "not published yet" and exits 0 (naming an engine makes it exit 1).

```bash
pnpm wasm:build qpdf --record                     # writes the artifact into wasm/manifest.json
gh release create <tag> wasm/release/<tag>/* --title <tag> --notes "WASM artifact, see wasm/manifest.json"
```

Commit the manifest change together with the release. Asset names are file paths with `/` replaced by `__`.

## Engines

| Engine | Version | How | Status |
|---|---|---|---|
| OpenJPEG | 2.5.4 | source (git) | Built, reproducible, smoke: lossless JP2 round trip |
| qpdf (+ zlib 1.3.2, libjpeg-turbo 3.1.4.1) | 12.4.3 | source (release tarballs) | Built with `-fwasm-exceptions`, reproducible, smoke: check, linearise + AES-256, decrypt, repair of a damaged corpus file, `--empty --pages` merge |
| HarfBuzz (with hb-subset) | 15.2.0 | source (release tarball) | Built, smoke: version, shaping, subset API exported |
| MozJPEG (cjpeg, jpegtran) | 4.1.5 | source (git) | Built, smoke: encode and optimise |
| jbig2enc (+ Leptonica 1.87.0) | 0.32 | source (git + tarball) | Built, smoke: symbol-mode encode |
| Tesseract (+ Leptonica 1.87.0) | 5.5.5 | source (git + tarball) | Built, smoke: version. OCR checked once by hand with `eng.traineddata` (tessdata_fast); tessdata is a separate pack |
| PDFium (`@embedpdf/engine-runtime-wasm32`) | 3.6.0 | vendored npm tarball | Verified, smoke: open a PDF, count pages. Not built from source (see the manifest notes) |
| LibreOffice core, headless | 26.8.3.1 | source (release tarball, PGP signature checked) | **Pipeline only**: built once outside the pipeline driver for P8-01 (2026-12-11), not published; see below |

### LibreOffice

The recipe follows `static/README.wasm.md` at the pinned tag: emsdk **4.0.10**, and the **headless** variant (`--disable-gui`), which needs no Qt. The GPL parts are configured out as register §3.3 asks (`--disable-poppler`, `--without-myspell-dicts`, `--without-fonts`, `--with-theme=colibre`, and no COIN-OR or lp_solve).

**Built once on 2026-12-11** for P8-01 spike (d) ([report](../docs/spikes/P8-01-libreoffice-wasm.md); sizes and sha256 in the manifest's `measuredBuild`). That build was run with `docker run` on the Dockerfile's images and `build.sh` steps, not through `pnpm wasm:build --record`, so nothing is published yet and the status stays pipeline-only. What it verified:

- configure accepts the whole flag set (with `--enable-option-checking=fatal`), and the output is `soffice.js`, `soffice.wasm` and `soffice.data` (+ `soffice.data.js.metadata`) in `workdir/installation/LibreOffice/emscripten`;
- the built licence list has no GPL-only component and the build links no Qt (register F1 and §3.3);
- the recipe fixes it needed: an Ubuntu 24.04 tools stage (the native build side needs GCC 13 or later) with meson and ninja, `CFLAGS`/`CXXFLAGS` unset (`-O3` plus `-Werror` broke a configure probe), `make gb_Side=build fetch` so the build-side externals are fetched before the offline step, `make build` (there is no `build-nocheck` target), `container=docker` (LibreOffice refuses to build as root otherwise), `NOTICE` taken from `instdir/`, and apt retries because snapshot.ubuntu.com returns 5xx on cache misses.

Still open: the Hunspell, Hyphen and MyThes **engines** are compiled in (no dictionaries are), so the MPL-1.1 needs-adr decision in the policy file still has to be made, or the engines stripped. A full `pnpm wasm:build libreoffice` run of the final Dockerfile under BuildKit has not been done.

Its fetch stage needs network (apt and LibreOffice's own `make fetch`, which checks each external tarball against the sha256 in its `download.lst`); the compile stage runs with `--network=none`. MPL-2.0 §3.2 source offer: the pinned upstream tarball, `engines/libreoffice/` and its manifest entry.
