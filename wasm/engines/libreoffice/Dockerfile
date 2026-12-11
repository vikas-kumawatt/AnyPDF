# WASM build of LibreOffice core, headless (P0-12). Run it through `pnpm wasm:build libreoffice`.
# Emscripten 4.0.10 is what static/README.wasm.md at the pinned tag asks for. Takes hours.
FROM docker.io/emscripten/emsdk:4.0.10@sha256:90b757eb11fa9a0e3ce4d2d9f76d932a56018e4accc37b5a28b2783751e60eb7 AS emsdk

# The emsdk 4.0.10 image is Ubuntu 22.04 (GCC 11), but LibreOffice's native "build side" (the
# tools it runs during the cross build) needs GCC >= 13 or Clang >= 18. So the build runs on
# Ubuntu 24.04 (GCC 13), with /emsdk copied unchanged from the pinned emsdk image.
FROM docker.io/library/ubuntu:24.04@sha256:168a88cc61bdd95c8f871e3903d4e0a525e340c2b28a70dadd6d1503ecc7c391 AS tools
COPY --from=emsdk /emsdk /emsdk
# The base image has no CA certificates; apt needs them for the https snapshot mirror below.
COPY --from=emsdk /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
# container=docker: LibreOffice's make refuses to run as root unless it knows it is in a container.
ENV container=docker EMSDK=/emsdk EMSDK_NODE=/emsdk/node/22.16.0_64bit/bin/node \
    PATH=/emsdk:/emsdk/upstream/emscripten:/emsdk/node/22.16.0_64bit/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# Native tools for LibreOffice's cross build, from a dated Ubuntu snapshot so the package set
# doesn't drift.
# Network steps (this one and the fetch stage) can use a TLS-intercepting proxy: pass Docker's
# proxy build args and its CA as the optional `proxy-ca` secret (build.mjs does both). Neither
# enters the image or the layer cache key.
RUN --mount=type=secret,id=proxy-ca,required=false,mode=0444 \
    if [ -s /run/secrets/proxy-ca ]; then \
      printf 'Acquire::https::CAInfo "/run/secrets/proxy-ca";\n' > /etc/apt/apt.conf.d/90proxy-ca; fi \
 && printf 'Acquire::Retries "5";\n' > /etc/apt/apt.conf.d/80retries \
 && rm -f /etc/apt/sources.list.d/ubuntu.sources \
 && printf 'deb [check-valid-until=no] https://snapshot.ubuntu.com/ubuntu/20261201T000000Z %s main universe\n' \
      noble noble-updates noble-security > /etc/apt/sources.list \
 && PKGS='autoconf automake bison bzip2 ca-certificates ccache curl file flex g++ gcc gettext \
      git gperf libtool libxml2-utils make meson nasm ninja-build patch perl pkg-config python3 \
      unzip xsltproc xz-utils zip' \
 # snapshot.ubuntu.com answers 502/503 now and then on a cache miss: retry; fetched .debs are kept.
 && for i in 1 2 3 4 5 6 7 8 9 10; do \
      apt-get update && apt-get install -y --no-install-recommends --download-only $PKGS && break; \
      [ "$i" = 10 ] && exit 1; sleep 30; done \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends $PKGS \
 && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*.deb /etc/apt/apt.conf.d/90proxy-ca \
 && emcc --version | head -1 && gcc --version | head -1

FROM tools AS fetch
ARG JOBS=4
ENV WORK_DIR=/work OUT_DIR=/out
COPY . /work
# Network on: configure, then LibreOffice's own `make fetch`, which checks every external tarball
# against the sha256 in its download.lst.
RUN --mount=type=secret,id=proxy-ca,required=false,mode=0444 \
    if [ -s /run/secrets/proxy-ca ]; then export CURL_CA_BUNDLE=/run/secrets/proxy-ca; fi \
 && LO_STEP=configure bash /work/recipe/build.sh && LO_STEP=fetch bash /work/recipe/build.sh

FROM fetch AS build
RUN --network=none LO_STEP=build JOBS=${JOBS} bash /work/recipe/build.sh

FROM scratch
COPY --from=build /out/ /
