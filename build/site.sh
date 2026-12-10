#!/usr/bin/env bash
# Monta la web estática en site/: interfaz + Singular (wasm) + bibliotecas .lib.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/site}"
rm -rf "$OUT"; mkdir -p "$OUT/lib"
cp "$ROOT"/web/* "$OUT/"
cp "$ROOT"/dist/singular.js "$ROOT"/dist/singular.wasm "$OUT/"
cp "$ROOT"/extern/Singular/Singular/LIB/*.lib "$OUT/lib/"
( cd "$OUT/lib" && ls *.lib | python3 -c 'import json,sys; print(json.dumps([l.strip() for l in sys.stdin]))' > index.json )
[[ -d "$ROOT/examples" ]] && cp -r "$ROOT/examples" "$OUT/"
du -sh "$OUT"
