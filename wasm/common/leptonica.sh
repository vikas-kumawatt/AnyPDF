# Builds Leptonica as a static library into $PREFIX with no image I/O libraries: only the formats
# Leptonica reads by itself (BMP, PNM) are available, which is all jbig2enc and tesseract need
# because we hand them decoded pixels (register §3.2: "enable no optional image I/O").
# Sourced by recipes after env.sh; expects src/leptonica/.
build_leptonica() {
  local b="$BUILD/leptonica"
  mkdir -p "$b"
  (
    cd "$b"
    em_cmake "$SRC/leptonica" \
      -DBUILD_PROG=OFF \
      -DSW_BUILD=OFF \
      -DENABLE_ZLIB=OFF -DENABLE_PNG=OFF -DENABLE_GIF=OFF -DENABLE_JPEG=OFF \
      -DENABLE_TIFF=OFF -DENABLE_WEBP=OFF -DENABLE_OPENJPEG=OFF
    emmake make -j"$JOBS"
    emmake make install
  )
  licence "$SRC/leptonica/leptonica-license.txt" leptonica-LICENSE.txt
}
