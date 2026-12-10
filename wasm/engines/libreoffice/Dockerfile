# WASM build of LibreOffice core, headless (P0-12). Run it through `pnpm wasm:build libreoffice`.
# Emscripten 4.0.10 is what static/README.wasm.md at the pinned tag asks for. Takes hours.
FROM docker.io/emscripten/emsdk:4.0.10@sha256:90b757eb11fa9a0e3ce4d2d9f76d932a56018e4accc37b5a28b2783751e60eb7 AS tools
# Native tools for LibreOffice's cross build, from a dated Ubuntu snapshot so the package set
# doesn't drift (the image is Ubuntu 22.04, whose apt has no --snapshot option).
RUN printf 'deb [check-valid-until=no] https://snapshot.ubuntu.com/ubuntu/20261201T000000Z %s main universe\n' \
      jammy jammy-updates jammy-security > /etc/apt/sources.list \
 && apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      autoconf automake bison bzip2 ccache curl file flex g++ gcc gettext gperf libtool \
      libxml2-utils make nasm patch perl pkg-config python3 unzip xsltproc xz-utils zip \
 && rm -rf /var/lib/apt/lists/*

FROM tools AS fetch
ARG JOBS=4
ENV WORK_DIR=/work OUT_DIR=/out
COPY . /work
# Network on: configure, then LibreOffice's own `make fetch`, which checks every external tarball
# against the sha256 in its download.lst.
RUN LO_STEP=configure bash /work/recipe/build.sh && LO_STEP=fetch bash /work/recipe/build.sh

FROM fetch AS build
RUN --network=none LO_STEP=build JOBS=${JOBS} bash /work/recipe/build.sh

FROM scratch
COPY --from=build /out/ /
