#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

VERSION="$(node -e 'console.log(JSON.parse(require("fs").readFileSync("manifest.json","utf8")).version)')"
OUT_DIR="dist"
OUT_ZIP="${OUT_DIR}/folio-for-facebook-v${VERSION}.zip"

mkdir -p "$OUT_DIR"
rm -f "$OUT_ZIP"

zip -r "$OUT_ZIP" \
  manifest.json \
  icons \
  popup \
  src \
  -x "*.DS_Store"

echo "Built ${OUT_ZIP}"
