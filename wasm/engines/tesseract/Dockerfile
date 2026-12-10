# Reproducible WASM build of tesseract (P0-12). Run it through `pnpm wasm:build tesseract`, which stages the
# verified sources (wasm/manifest.json) and the generated config.sh into the build context.
# The emsdk image is pinned by digest; it must match toolchains in wasm/manifest.json (tested).
FROM docker.io/emscripten/emsdk:7.0.4@sha256:b464d7ebaa6bd9998343abb6d79151d7c4ad3ed652113dccb3d4bd33fe2b8f8d AS build
ARG JOBS=4
ENV WORK_DIR=/work OUT_DIR=/out
COPY . /work
# No network: everything the build needs is already in the context.
RUN --network=none JOBS=${JOBS} bash /work/recipe/build.sh

FROM scratch
COPY --from=build /out/ /
