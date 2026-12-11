#!/usr/bin/env bash
# P8-01: reference PDFs from the host's native LibreOffice (a local spot-check tool, not a
# dependency) for the 10 DOCX files of the P0-07 corpus, with fontconfig limited to the bench's
# sha256-locked Noto fonts so the WASM build and the reference see the same fonts.
set -euo pipefail
SPIKE="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$SPIKE/../.." && pwd)"
OUT="$SPIKE/.cache/native"
mkdir -p "$OUT" "$SPIKE/.cache/fc"
cat > "$SPIKE/.cache/fc/fonts.conf" <<XML
<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig><dir>$REPO/bench/.cache/fonts</dir><cachedir>$SPIKE/.cache/fc/cache</cachedir></fontconfig>
XML
export FONTCONFIG_FILE="$SPIKE/.cache/fc/fonts.conf"
PROFILE="$SPIKE/.cache/native-profile"
soffice --version
soffice -env:UserInstallation="file://$PROFILE" --headless --convert-to pdf --outdir "$OUT" \
  "$REPO"/bench/corpus/files/office/*.docx
