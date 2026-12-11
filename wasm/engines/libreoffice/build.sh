#!/usr/bin/env bash
# LibreOffice core (MPL-2.0 + third-party), headless WASM build for the Office pack.
#
# Licence-driven configuration (register §3.3, finding F1; ADR-0003 §4), all in build.args.configure
# in wasm/manifest.json:
#   --disable-gui              headless: no VCL plugin, so Qt (LGPL-3.0) is NOT linked
#                              (static/README.wasm.md at the tag: "No Qt needed")
#   --disable-poppler          poppler is GPL-2.0
#   --without-myspell-dicts    many dictionaries are GPL
#   --without-fonts            drops Culmus and Linux Libertine G (GPL); fonts come from our OFL packs
#   --with-theme=colibre       CC0 icon theme instead of Breeze/Elementary (GPL)
#   --disable-coinmp/lpsolve   EPL / LGPL-2.1 solvers, not needed for conversion
#
# Steps (LO_STEP), so the Dockerfile can keep network access to the fetch stage only:
#   configure  autogen.sh with the manifest's flags
#   fetch      download LibreOffice's external tarballs into $WORK_DIR/tarballs; LibreOffice checks
#              each against the sha256 in its own download.lst
#   build      compile (no network) and copy the emscripten package to $OUT_DIR
source "$WORK_DIR/common/env.sh"
# LibreOffice chooses its own optimisation and debug flags. The shared -O3 in CFLAGS breaks its
# configure: with -O3, emcc warns about limited post-link optimisation in the split-DWARF probe
# (on by default for Emscripten in configure.ac), and the probe uses -Werror.
unset CFLAGS CXXFLAGS

LO="$SRC/libreoffice"
TARBALLS="$WORK_DIR/tarballs"
mkdir -p "$TARBALLS"
cd "$LO"

case "${LO_STEP:?LO_STEP must be configure, fetch or build}" in
  configure)
    ./autogen.sh --with-external-tar="$TARBALLS" "${ARGS_CONFIGURE[@]}"
    ;;
  fetch)
    make fetch
    # The cross-toolset (native tools run during the build) has externals of its own, which the
    # build step would otherwise download (Makefile.in, cross-toolset).
    make gb_Side=build fetch
    ;;
  build)
    # No build-nocheck target at this tag; LibreOffice reads its parallelism from PARALLELISM.
    make build PARALLELISM="$JOBS"
    pkg="workdir/installation/LibreOffice/emscripten"
    if [[ ! -d "$pkg" ]]; then
      echo "emscripten package not found at $pkg; contents of instdir/program:" >&2
      ls instdir/program >&2 || true
      exit 1
    fi
    cp -R "$pkg"/. "$OUT_DIR/"
    licence "$LO/COPYING.MPL" libreoffice-COPYING.MPL
    licence "$LO/NOTICE" libreoffice-NOTICE
    licence "$LO/readlicense_oo/license/license.xml" libreoffice-license.xml
    # license.xml filtered by this build's BUILD_TYPE: the third-party list of what was built in.
    licence "$LO/workdir/CustomTarget/readlicense_oo/license/LICENSE.html" libreoffice-LICENSE.html
    check_outputs
    ;;
  *)
    echo "unknown LO_STEP $LO_STEP" >&2
    exit 1
    ;;
esac
