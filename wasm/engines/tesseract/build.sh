#!/usr/bin/env bash
# Tesseract (Apache-2.0) command-line module, LSTM engine, statically linked with Leptonica
# (BSD-2-Clause) built without image I/O libraries. No training tools, curl, archive support,
# OpenMP or x86 SIMD; traineddata files are loaded into Module.FS by the OCR adapter.
source "$WORK_DIR/common/env.sh"
source "$WORK_DIR/common/leptonica.sh"
build_leptonica

cd "$BUILD"
em_cmake "$SRC/tesseract" \
  -DBUILD_TRAINING_TOOLS=OFF -DBUILD_TESTS=OFF \
  -DGRAPHICS_DISABLED=ON -DDISABLED_LEGACY_ENGINE=ON \
  -DDISABLE_ARCHIVE=ON -DDISABLE_CURL=ON -DDISABLE_TIFF=ON \
  -DOPENMP_BUILD=OFF -DENABLE_NATIVE=OFF -DENABLE_OPENCL=OFF -DENABLE_LTO=OFF \
  -DHAVE_AVX=OFF -DHAVE_AVX2=OFF -DHAVE_AVX512F=OFF -DHAVE_FMA=OFF -DHAVE_SSE4_1=OFF -DHAVE_NEON=OFF \
  -DSW_BUILD=OFF -DINSTALL_CONFIGS=OFF \
  -DLeptonica_DIR="$PREFIX/lib/cmake/leptonica" \
  -DCMAKE_EXE_LINKER_FLAGS="${EM_CLI_FLAGS[*]} ${ARGS_LINK[*]}" \
  "${ARGS_CMAKE[@]}"
emmake make -j"$JOBS" tesseract

cp bin/tesseract.js "$OUT_DIR/tesseract.mjs" 2>/dev/null || cp tesseract.js "$OUT_DIR/tesseract.mjs"
cp bin/tesseract.wasm "$OUT_DIR/" 2>/dev/null || cp tesseract.wasm "$OUT_DIR/"
licence "$SRC/tesseract/LICENSE" tesseract-LICENSE
licence "$SRC/tesseract/AUTHORS" tesseract-AUTHORS
check_outputs
