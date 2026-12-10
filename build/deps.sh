#!/usr/bin/env bash
# Compila GMP, MPFR y FLINT a WebAssembly (estáticas) en $PREFIX.
# Se ejecuta dentro del contenedor (ver build/run.sh).
set -euo pipefail

ROOT=/src
DL="$ROOT/extern/dl"
WORK="$ROOT/extern/work"
PREFIX="$ROOT/extern/prefix"
JOBS=${JOBS:-$(nproc)}

GMP_V=6.3.0
MPFR_V=4.2.1
FLINT_V=3.1.3

mkdir -p "$DL" "$WORK" "$PREFIX"
export CFLAGS="-O2"
export CXXFLAGS="-O2"

fetch() { # url fichero
  [[ -f "$DL/$2" ]] || curl -fL --retry 3 -o "$DL/$2" "$1"
}

unpack() { # fichero dir
  [[ -d "$WORK/$2" ]] || tar -xf "$DL/$1" -C "$WORK"
}

# --- GMP ---
if [[ ! -f "$PREFIX/lib/libgmp.a" ]]; then
  fetch "https://ftp.gnu.org/gnu/gmp/gmp-$GMP_V.tar.xz" "gmp-$GMP_V.tar.xz"
  unpack "gmp-$GMP_V.tar.xz" "gmp-$GMP_V"
  cd "$WORK/gmp-$GMP_V"
  # gmp 6.3 + compiladores recientes: forzar C17 en las pruebas de configure
  CC_FOR_BUILD=gcc ABI=standard CFLAGS="-O2 -std=gnu17" \
    emconfigure ./configure --host=none --build=x86_64-pc-linux-gnu \
      --disable-assembly --enable-cxx --disable-shared --enable-static \
      --prefix="$PREFIX"
  emmake make -j"$JOBS"
  emmake make install
fi

# --- MPFR ---
if [[ ! -f "$PREFIX/lib/libmpfr.a" ]]; then
  fetch "https://ftp.gnu.org/gnu/mpfr/mpfr-$MPFR_V.tar.xz" "mpfr-$MPFR_V.tar.xz"
  unpack "mpfr-$MPFR_V.tar.xz" "mpfr-$MPFR_V"
  cd "$WORK/mpfr-$MPFR_V"
  emconfigure ./configure --host=none --build=x86_64-pc-linux-gnu \
    --with-gmp="$PREFIX" --disable-shared --enable-static \
    --prefix="$PREFIX"
  emmake make -j"$JOBS"
  emmake make install
fi

# --- FLINT ---
if [[ ! -f "$PREFIX/lib/libflint.a" ]]; then
  fetch "https://github.com/flintlib/flint/releases/download/v$FLINT_V/flint-$FLINT_V.tar.gz" "flint-$FLINT_V.tar.gz"
  unpack "flint-$FLINT_V.tar.gz" "flint-$FLINT_V"
  cd "$WORK/flint-$FLINT_V"
  emconfigure ./configure --host=wasm32-unknown-emscripten --build=x86_64-pc-linux-gnu \
    --with-gmp="$PREFIX" --with-mpfr="$PREFIX" \
    --disable-shared --enable-static --disable-assembly --disable-pthread \
    --prefix="$PREFIX"
  emmake make -j"$JOBS"
  emmake make install
fi

echo "deps OK:"; ls -la "$PREFIX/lib"/*.a
