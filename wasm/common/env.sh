# Shared setup for every recipe in wasm/engines/*/build.sh (P0-12). Sourced, not run.
#
# Inputs (set by tools-cli/src/wasm/build.mjs, or by the Dockerfile):
#   WORK_DIR  build context: src/<source name>/, recipe/, common/, config.sh
#   OUT_DIR   where the recipe writes its outputs (wasm/dist/<engine>/ after the build)
#   JOBS      parallel jobs (doesn't change the output)
# config.sh, generated from wasm/manifest.json, defines ENGINE, ENGINE_VERSION, SOURCE_DATE_EPOCH,
# OUTPUTS and one ARGS_<NAME> bash array per entry of the engine's build.args.
set -euo pipefail

: "${WORK_DIR:?WORK_DIR must be set}" "${OUT_DIR:?OUT_DIR must be set}"
JOBS="${JOBS:-4}"
# shellcheck source=/dev/null
source "$WORK_DIR/config.sh"

SRC="$WORK_DIR/src"
BUILD="$WORK_DIR/build"
PREFIX="$WORK_DIR/prefix"
mkdir -p "$BUILD" "$PREFIX" "$OUT_DIR/licenses"

# Reproducibility: the same compiler flags inside Docker (/work) and with a local emsdk (a temp
# dir), so __FILE__ and debug paths never depend on where the build ran. No timestamps, locale or
# timezone leak into the output.
export LC_ALL=C TZ=UTC
PREFIX_MAP="-ffile-prefix-map=$WORK_DIR=/work"
export CFLAGS="-O3 $PREFIX_MAP"
export CXXFLAGS="-O3 $PREFIX_MAP"

# Link flags for an ES module that a worker (or Node, in tests) imports. Single-threaded: threads
# need COOP/COEP and come later as a separate variant (architecture §4.3).
EM_MODULE_FLAGS=(
  -O3
  -sMODULARIZE=1
  -sEXPORT_ES6=1
  -sENVIRONMENT=web,worker,node
  -sALLOW_MEMORY_GROWTH=1
  -sMAXIMUM_MEMORY=4GB
  -sSTACK_SIZE=1MB
)
# For engines driven like their command-line tool: Module.callMain([...]) on files in Module.FS.
EM_CLI_FLAGS=(
  "${EM_MODULE_FLAGS[@]}"
  -sFORCE_FILESYSTEM=1
  -sINVOKE_RUN=0
  -sEXIT_RUNTIME=0
  "-sEXPORTED_RUNTIME_METHODS=FS,callMain"
)

# The emscripten CMake toolchain, with static libraries and our prefix first on the search path.
em_cmake() {
  emcmake cmake -G "Unix Makefiles" \
    -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_INSTALL_PREFIX="$PREFIX" \
    -DCMAKE_PREFIX_PATH="$PREFIX" \
    -DCMAKE_FIND_ROOT_PATH="$PREFIX" \
    -DBUILD_SHARED_LIBS=OFF \
    "$@"
}

# Copies an upstream licence or notice file into $OUT_DIR/licenses/<name> (ADR-0003 §7).
licence() {
  local from="$1" name="$2"
  if [[ ! -f "$from" ]]; then
    echo "licence file missing: $from" >&2
    exit 1
  fi
  cp "$from" "$OUT_DIR/licenses/$name"
}

# Fails unless every file in OUTPUTS exists, so a silently skipped target can't be published.
check_outputs() {
  local f missing=0
  for f in "${OUTPUTS[@]}"; do
    if [[ ! -f "$OUT_DIR/$f" ]]; then
      echo "expected output missing: $f" >&2
      missing=1
    fi
  done
  return "$missing"
}

echo "== $ENGINE $ENGINE_VERSION: emcc $(emcc --version | head -n 1 | sed 's/.*) //'), $JOBS jobs"
