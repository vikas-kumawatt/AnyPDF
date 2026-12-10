#!/usr/bin/env bash
# HarfBuzz (MIT-Modern-Variant) shaping + subsetting as one library module. Compiled from the
# upstream single-file amalgamation (src/harfbuzz-subset.cc). Every public hb_* function that the
# object file defines is exported, so the adapter can call the C API through Module._hb_*.
source "$WORK_DIR/common/env.sh"

cd "$BUILD"
em++ -std=c++17 $CXXFLAGS "${ARGS_CXX[@]}" -c "$SRC/harfbuzz/src/harfbuzz-subset.cc" -o harfbuzz.o

# Public API = functions declared at the start of a line in the public headers (HarfBuzz style),
# intersected with what the object defines (headers also declare optional backends we don't build).
public_headers=()
for h in "$SRC"/harfbuzz/src/hb.h "$SRC"/harfbuzz/src/hb-{blob,buffer,common,draw,face,font,map,paint,set,shape,shape-plan,style,unicode,version,aat,aat-layout,subset}.h "$SRC"/harfbuzz/src/hb-ot-*.h; do
  [[ -f "$h" ]] && public_headers+=("$h")
done
grep -ohE '^hb_[a-z0-9_]+ \(' "${public_headers[@]}" | sed 's/ (//' | sort -u > declared.txt
"$EMSDK/upstream/bin/llvm-nm" --defined-only harfbuzz.o | awk '$2 == "T" { print $3 }' | grep '^hb_' | sort -u > defined.txt
comm -12 declared.txt defined.txt > exported.txt
echo "exporting $(wc -l < exported.txt) hb_* functions"
{ echo _malloc; echo _free; sed 's/^/_/' exported.txt; } | paste -sd, - > exports.arg

em++ harfbuzz.o -o harfbuzz.js \
  "${EM_MODULE_FLAGS[@]}" \
  "-sEXPORTED_FUNCTIONS=$(cat exports.arg)" \
  "-sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPU32,UTF8ToString,stringToUTF8,lengthBytesUTF8" \
  "${ARGS_LINK[@]}"

cp harfbuzz.js "$OUT_DIR/harfbuzz.mjs"
cp harfbuzz.wasm "$OUT_DIR/"
licence "$SRC/harfbuzz/COPYING" harfbuzz-COPYING
check_outputs
