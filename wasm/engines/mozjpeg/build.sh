#!/usr/bin/env bash
# MozJPEG (IJG AND BSD-3-Clause AND Zlib): cjpeg and jpegtran command-line modules. No SIMD
# (no WASM SIMD path upstream), no PNG input (cjpeg reads PPM/PGM/BMP/TGA), no TurboJPEG API.
source "$WORK_DIR/common/env.sh"

cd "$BUILD"
em_cmake "$SRC/mozjpeg" \
  -DWITH_SIMD=OFF -DWITH_TURBOJPEG=OFF -DPNG_SUPPORTED=OFF \
  -DENABLE_SHARED=OFF -DENABLE_STATIC=ON -DWITH_JAVA=OFF \
  -DCMAKE_EXE_LINKER_FLAGS="${EM_CLI_FLAGS[*]} ${ARGS_LINK[*]}" \
  "${ARGS_CMAKE[@]}"
emmake make -j"$JOBS" cjpeg-static jpegtran-static

for tool in cjpeg jpegtran; do
  cp "$tool-static.js" "$OUT_DIR/$tool.mjs"
  cp "$tool-static.wasm" "$OUT_DIR/$tool.wasm"
  # The JS glue names the WASM file it loads; it was linked as <tool>-static.
  sed -i "s/$tool-static\.wasm/$tool.wasm/g" "$OUT_DIR/$tool.mjs"
done
licence "$SRC/mozjpeg/LICENSE.md" mozjpeg-LICENSE.md
licence "$SRC/mozjpeg/README.ijg" mozjpeg-README.ijg
check_outputs
