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
# Versiones compiladas (se muestran en el pie de la página).
python3 - "$ROOT/versions.env" "$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null || echo local)" > "$OUT/versions.json" <<'PY'
import json, re, sys, datetime
v = dict(re.findall(r"^(\w+)=(\S+)$", open(sys.argv[1]).read(), re.M))
v["COMMIT"] = sys.argv[2]
v["BUILT"] = datetime.date.today().isoformat()
print(json.dumps(v))
PY
[[ -d "$ROOT/examples" ]] && cp -r "$ROOT/examples" "$OUT/"
du -sh "$OUT"
