#!/usr/bin/env bash
# jbig2enc (Apache-2.0) command-line module, statically linked with Leptonica (BSD-2-Clause)
# built without image I/O libraries (input: PBM/PGM/BMP, which the adapter provides).
source "$WORK_DIR/common/env.sh"
source "$WORK_DIR/common/leptonica.sh"
build_leptonica

cd "$BUILD"
srcs=("$SRC"/jbig2enc/src/jbig2.cc "$SRC"/jbig2enc/src/jbig2enc.cc "$SRC"/jbig2enc/src/jbig2sym.cc "$SRC"/jbig2enc/src/jbig2arith.cc "$SRC"/jbig2enc/src/jbig2comparator.cc)
em++ -std=c++17 $CXXFLAGS "${ARGS_CXX[@]}" -DVERSION='"0.32"' -I"$PREFIX/include/leptonica" -I"$PREFIX/include" \
  "${srcs[@]}" "$(find "$PREFIX/lib" -name 'libleptonica*.a' | head -n 1)" \
  -o jbig2.js "${EM_CLI_FLAGS[@]}" "${ARGS_LINK[@]}"

cp jbig2.js "$OUT_DIR/jbig2.mjs"
cp jbig2.wasm "$OUT_DIR/"
licence "$SRC/jbig2enc/COPYING" jbig2enc-COPYING
licence "$SRC/jbig2enc/doc/PATENTS" jbig2enc-PATENTS
check_outputs
