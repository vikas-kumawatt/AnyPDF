#!/usr/bin/env bash
# qpdf (Apache-2.0, with NOTICE.md) as a command-line module, statically linked with zlib and
# libjpeg-turbo. Crypto: qpdf's native provider only, no GnuTLS/OpenSSL (register row qpdf).
source "$WORK_DIR/common/env.sh"

# zlib
mkdir -p "$BUILD/zlib" && (
  cd "$BUILD/zlib"
  em_cmake "$SRC/zlib" -DZLIB_BUILD_EXAMPLES=OFF -DZLIB_BUILD_TESTING=OFF -DZLIB_BUILD_SHARED=OFF
  emmake make -j"$JOBS"
  emmake make install
)
licence "$SRC/zlib/LICENSE" zlib-LICENSE

# libjpeg-turbo (no SIMD in WASM, no TurboJPEG API, static only)
mkdir -p "$BUILD/libjpeg-turbo" && (
  cd "$BUILD/libjpeg-turbo"
  em_cmake "$SRC/libjpeg-turbo" -DWITH_SIMD=OFF -DWITH_TURBOJPEG=OFF -DENABLE_SHARED=OFF -DENABLE_STATIC=ON -DWITH_TOOLS=OFF -DWITH_TESTS=OFF
  emmake make -j"$JOBS"
  emmake make install
)
licence "$SRC/libjpeg-turbo/LICENSE.md" libjpeg-turbo-LICENSE.md
licence "$SRC/libjpeg-turbo/README.ijg" libjpeg-turbo-README.ijg

# qpdf. qpdf throws C++ exceptions for routine, recoverable problems (damaged xref, repair,
# --pages), so it needs native WASM exception handling: ARGS_CXX and ARGS_LINK carry
# -fwasm-exceptions. Without it every throw is an abort (P0-03 §4). zlib and libjpeg-turbo are C.
export CXXFLAGS="$CXXFLAGS ${ARGS_CXX[*]}"
zlib_lib="$(find "$PREFIX/lib" -name 'libz*.a' | head -n 1)"
mkdir -p "$BUILD/qpdf" && cd "$BUILD/qpdf"
em_cmake "$SRC/qpdf" \
  -DBUILD_STATIC_LIBS=ON \
  -DBUILD_DOC=OFF -DINSTALL_EXAMPLES=OFF -DINSTALL_PKGCONFIG=OFF -DINSTALL_CMAKE_PACKAGE=OFF \
  -DUSE_IMPLICIT_CRYPTO=OFF -DREQUIRE_CRYPTO_NATIVE=ON \
  -DZLIB_H_PATH="$PREFIX/include" -DZLIB_LIB_PATH="$zlib_lib" \
  -DLIBJPEG_H_PATH="$PREFIX/include" -DLIBJPEG_LIB_PATH="$PREFIX/lib/libjpeg.a" \
  -DCMAKE_EXE_LINKER_FLAGS="${EM_CLI_FLAGS[*]} ${ARGS_LINK[*]}" \
  "${ARGS_CMAKE[@]}"
emmake make -j"$JOBS" qpdf

cp qpdf/qpdf.js "$OUT_DIR/qpdf.mjs"
cp qpdf/qpdf.wasm "$OUT_DIR/"
licence "$SRC/qpdf/LICENSE.txt" qpdf-LICENSE.txt
licence "$SRC/qpdf/NOTICE.md" qpdf-NOTICE.md
check_outputs
