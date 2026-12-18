#!/usr/bin/env bash
# Runs Playwright inside the pinned official image (e2e/docker/image.json), the same image the
# CI job "E2E (chromium)" runs in, so screenshot baselines match CI byte for byte.
#
#   pnpm test:e2e:docker [playwright args]   e.g. e2e/ui.spec.ts
#   pnpm test:e2e:snapshots                  regenerate the Chromium baselines that changed
#
# The working tree is copied into the container (no node_modules, builds or .git), dependencies
# are installed there for Linux, and only e2e/*-snapshots/, playwright-report/ and test-results/
# are copied back. Your own node_modules are never touched, so this works from macOS or Windows.
# The pnpm store is kept in the Docker volume anypdf-e2e-pnpm-store between runs.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
image="$(node -p "require('$root/e2e/docker/image.json').image")"
browsers="${PW_BROWSERS:-chromium}"

command -v docker >/dev/null || { echo "e2e/docker/run.sh: Docker is required" >&2; exit 1; }

# Behind a TLS-intercepting proxy, pass its CA through: Node reads NODE_EXTRA_CA_CERTS, and the
# container adds it to its own system store for curl (the build fetches the pinned PDFium tarball).
ca_args=()
if [ -n "${NODE_EXTRA_CA_CERTS:-}" ] && [ -f "$NODE_EXTRA_CA_CERTS" ]; then
  ca_args=(-v "$NODE_EXTRA_CA_CERTS:/extra-ca.crt:ro" -e NODE_EXTRA_CA_CERTS=/extra-ca.crt)
fi

exec docker run --rm --init --ipc=host \
  -e CI="${CI:-}" -e PW_BROWSERS="$browsers" -e HOST_UID="$(id -u)" -e HOST_GID="$(id -g)" \
  -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 -e TURBO_TELEMETRY_DISABLED=1 -e ASTRO_TELEMETRY_DISABLED=1 \
  -v "$root:/src" -v anypdf-e2e-pnpm-store:/pnpm-store ${ca_args[@]+"${ca_args[@]}"} \
  "$image" bash -euo pipefail -c '
    if [ -f /extra-ca.crt ]; then cat /extra-ca.crt >> /etc/ssl/certs/ca-certificates.crt; fi
    mkdir -p /work
    tar -C /src --exclude=./.git --exclude=node_modules --exclude=./apps/web/dist \
      --exclude=.turbo --exclude=./test-results --exclude=./playwright-report -cf - . | tar -C /work -xf -
    cd /work
    corepack enable >/dev/null
    pnpm config set store-dir /pnpm-store >/dev/null
    pnpm install --frozen-lockfile --reporter=silent
    status=0
    pnpm exec playwright test "$@" || status=$?
    for dir in e2e/*-snapshots playwright-report test-results; do
      [ -e "$dir" ] || continue
      rm -rf "/src/$dir" && cp -r "$dir" "/src/$dir"
      chown -R "$HOST_UID:$HOST_GID" "/src/$dir"
    done
    exit "$status"
  ' run "$@"
