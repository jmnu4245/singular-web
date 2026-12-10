#!/usr/bin/env bash
# Ejecuta un script de build/ dentro del contenedor con emsdk.
#   build/run.sh deps.sh       # GMP, MPFR, FLINT
#   build/run.sh singular.sh   # Singular + pegamento -> dist/
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "$ROOT/versions.env"
IMG="singular-web-build:$EMSDK_V"
docker image inspect "$IMG" >/dev/null 2>&1 || docker build --build-arg EMSDK_V="$EMSDK_V" -t "$IMG" "$ROOT/build"
exec docker run --rm -v "$ROOT":/src:Z -w /src -u "$(id -u):$(id -g)" \
  -e HOME=/tmp -e EM_CACHE=/src/extern/emcache -e JOBS="${JOBS:-}" \
  "$IMG" bash "build/$1"
