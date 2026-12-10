#!/usr/bin/env bash
# Compila Singular a WebAssembly y lo enlaza con src/glue.cc.
# Resultado: dist/singular.{js,wasm,data}. Se ejecuta en el contenedor.
set -euo pipefail

ROOT=/src
SRC="$ROOT/extern/Singular"
PREFIX="$ROOT/extern/prefix"
B="$ROOT/extern/work/singular"
OUT="$ROOT/dist"
JOBS=${JOBS:-$(nproc)}

# Módulos que se enlazan dentro del binario (no hay dlopen en el navegador).
MODULES="syzextra,customstd,subsets,freealgebra,partialgb,interval,loctriv"

EH="-fwasm-exceptions -sSUPPORT_LONGJMP=wasm"
OPT="${OPT:--O2}"

source "$ROOT/versions.env"

# Fuente de Singular en la etiqueta pedida (se vuelve a clonar si cambia).
if [[ "$(cat "$SRC/.sw-tag" 2>/dev/null)" != "$SINGULAR_TAG" ]]; then
  rm -rf "$SRC" "$B"
  git clone -q --depth 1 --branch "$SINGULAR_TAG" https://github.com/Singular/Singular.git "$SRC"
  (cd "$SRC" && ./autogen.sh >/dev/null)
  echo "$SINGULAR_TAG" > "$SRC/.sw-tag"
fi

# Recompilar Singular desde cero si cambian Singular, las dependencias o emsdk.
WANT="singular=$SINGULAR_TAG $(cat "$PREFIX/.versions")"
if [[ "$(cat "$B/.sw-build" 2>/dev/null)" != "$WANT" ]]; then rm -rf "$B"; fi

mkdir -p "$B" "$OUT"
cd "$B"
echo "$WANT" > .sw-build

if [[ ! -f config.status ]]; then
  emconfigure "$SRC/configure" \
    --host=wasm32-unknown-emscripten --build=x86_64-pc-linux-gnu \
    ac_cv_func_qsort_r=no \
    --with-gmp="$PREFIX" --with-flint="$PREFIX" --without-ntl \
    --without-readline --without-dbm --without-mathicgb \
    --disable-shared --enable-static --without-pic \
    --disable-omalloc --disable-gfanlib --disable-polymake-module \
    --disable-python-module --disable-pyobject-module --disable-systhreads-module \
    --disable-gfanlib-module --disable-gitfan-module --disable-singmathic-module \
    --disable-machinelearning-module --disable-sispasm-module --disable-cohomo-module \
    --enable-p-procs-static --disable-p-procs-dynamic --disable-dynamic-modules \
    --with-builtinmodules="$MODULES" \
    CFLAGS="$OPT $EH -I$PREFIX/include" \
    CXXFLAGS="$OPT $EH -I$PREFIX/include" \
    LDFLAGS="-L$PREFIX/lib $EH"
fi

# configure añade -pthread a CFLAGS; en el navegador no queremos hilos
# (necesitarían SharedArrayBuffer y cabeceras COOP/COEP que GitHub Pages no da).
if grep -q -- '-pthread' config.status; then
  sed -i 's/ -pthread//g; s/"-pthread"/""/g' config.status
  ./config.status >/dev/null
  emmake make clean >/dev/null || true
fi

# El ejecutable Singular de autotools puede fallar al enlazar; nos basta con
# las bibliotecas estáticas, así que seguimos con -k.
emmake make -j"$JOBS" -k || true

LIBS=(
  Singular/.libs/libSingular.a
  kernel/.libs/libkernel.a
  libpolys/polys/.libs/libpolys.a
  libpolys/coeffs/.libs/libcoeffs.a
  libpolys/misc/.libs/libmisc.a
  libpolys/reporter/.libs/libreporter.a
  factory/.libs/libfactory.a
  omalloc/.libs/libomalloc.a
  resources/.libs/libsingular_resources.a
)
# Según la versión de libtool el módulo se llama m.a o libm.a.
for m in ${MODULES//,/ }; do
  d="Singular/dyn_modules/$m/.libs"
  if [[ -f "$d/lib$m.a" ]]; then LIBS+=("$d/lib$m.a"); else LIBS+=("$d/$m.a"); fi
done
for f in "${LIBS[@]}"; do [[ -f "$f" ]] || { echo "FALTA $f"; ls "$(dirname "$f")"; exit 1; }; done

INC=(-I"$SRC" -I"$SRC/libpolys" -I"$SRC/factory/include" -I"$SRC/factory" -I"$B" -I"$B/libpolys" -I"$B/factory/include" -I"$B/factory" -I"$SRC/kernel" -I"$PREFIX/include")

# Las bibliotecas .lib no van dentro: el worker las monta en /LIB como
# ficheros perezosos (se descargan al hacer LIB "x.lib"); en node, NODEFS.
em++ $OPT $EH -std=c++17 "${INC[@]}" -DHAVE_CONFIG_H \
  "$ROOT/src/glue.cc" -x c "$ROOT/src/stubs.c" -x none \
  -Wl,--start-group "${LIBS[@]}" -Wl,--end-group \
  -L"$PREFIX/lib" -lflint -lmpfr -lgmp \
  -sMODULARIZE=1 -sEXPORT_NAME=createSingular \
  -sENVIRONMENT=worker,node \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB -sMAXIMUM_MEMORY=4GB \
  -sSTACK_SIZE=16MB \
  -sEXPORTED_FUNCTIONS=_sw_init,_sw_eval,_malloc,_free \
  -sEXPORTED_RUNTIME_METHODS=ccall,cwrap,FS,ENV -lnodefs.js \
  -o "$OUT/singular.js"

ls -la "$OUT"
