#!/usr/bin/env bash
# OpenJPEG (BSD-2-Clause): JPEG 2000 encoder and decoder as two command-line modules
# (opj_compress, opj_decompress). No PNG/TIFF/LCMS: the tools read and write PGM/PPM/PGX/BMP/RAW,
# which is what the codec adapter passes them.
source "$WORK_DIR/common/env.sh"

cd "$BUILD"
em_cmake "$SRC/openjpeg" \
  -DBUILD_CODEC=ON \
  -DBUILD_THIRDPARTY=OFF \
  -DBUILD_JPIP=OFF -DBUILD_JPWL=OFF -DBUILD_MJ2=OFF -DBUILD_DOC=OFF -DBUILD_TESTING=OFF \
  -DCMAKE_DISABLE_FIND_PACKAGE_PNG=ON -DCMAKE_DISABLE_FIND_PACKAGE_TIFF=ON \
  -DCMAKE_DISABLE_FIND_PACKAGE_LCMS2=ON -DCMAKE_DISABLE_FIND_PACKAGE_LCMS=ON \
  -DCMAKE_EXE_LINKER_FLAGS="${EM_CLI_FLAGS[*]} ${ARGS_LINK[*]}" \
  "${ARGS_CMAKE[@]}"
emmake make -j"$JOBS" opj_compress opj_decompress

for tool in opj_compress opj_decompress; do
  # The emscripten toolchain forces a .js suffix; the module is ES (EXPORT_ES6), so ship it as .mjs.
  cp "bin/$tool.js" "$OUT_DIR/$tool.mjs"
  cp "bin/$tool.wasm" "$OUT_DIR/"
done
licence "$SRC/openjpeg/LICENSE" openjpeg-LICENSE
check_outputs
