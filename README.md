# Singular en el navegador

Cuaderno tipo Jupyter para [Singular](https://www.singular.uni-kl.de/) que funciona
**entero en el navegador**: Singular está compilado a WebAssembly y se ejecuta en un
Web Worker. No hay que instalar nada ni hay servidor que ejecute código: basta con
alojar ficheros estáticos (GitHub Pages vale).

- Celdas de código y de texto (Markdown + LaTeX), `Mayús+Intro` / `Ctrl+Intro`.
- Abre y descarga `.ipynb` (compatibles con el kernel `singular` de Jupyter).
- `?nb=<url>` abre un cuaderno directamente, p. ej. `?nb=examples/pract4.ipynb`.
- El estado (variables, anillos) se conserva entre celdas, como en Jupyter.
- Las bibliotecas (`LIB "sing.lib";`, `primdec.lib`…) se descargan al cargarlas.
- Guarda el cuaderno en `localStorage` mientras escribes.

## Cuánto pesa

| Fichero | Tamaño | Comprimido (gzip / brotli) |
|---|---|---|
| `singular.wasm` | 8,0 MB | 2,9 / 2,2 MB |
| `singular.js` | 0,1 MB | — |
| `lib/*.lib` (223 bibliotecas, bajo demanda) | 12 MB | 2,4 MB en total |

La primera carga baja ~3 MB; arranca en ~1 s (en local). Las cuentas de las prácticas
de TOPAL tardan milisegundos.

## Cómo está hecho

```
build/Dockerfile     emsdk 4.0.10 + autotools
build/deps.sh        GMP 6.3.0, MPFR 4.2.1, FLINT 3.1.3 → wasm (estáticas)
build/singular.sh    Singular 4.4.1p5 → wasm, enlazado con src/glue.cc → dist/
build/site.sh        web/ + dist/ + LIB/*.lib → site/ (lo que se publica)
src/glue.cc          sw_init() / sw_eval(código): ejecuta como execute() de Singular
src/stubs.c          semáforos POSIX vacíos (no hay procesos en el navegador)
web/                 interfaz (index.html, app.js, worker.js, style.css)
test/notebooks.mjs   ejecuta .ipynb en node y compara con la salida guardada
```

`sw_eval` mete el código como un buffer `BT_execute` y llama a `yyparse()` en el nivel
superior (igual que el comando `execute`), así que lo que se define en una celda sigue
vivo en la siguiente. La salida no se devuelve al final: `PrintS`, `WerrorS` y `WarnS`
se redirigen a JS con callbacks y el worker la va mandando mientras calcula.

Decisiones:

- **Sin NTL**: factory usa FLINT para factorizar; `factorize`, `primdecGTZ`, etc. funcionan.
- **Sin hilos** (`-pthread` quitado): los hilos en wasm necesitan `SharedArrayBuffer` y
  cabeceras COOP/COEP que GitHub Pages no manda.
- **Sin ASYNCIFY**: no hace falta (no hay terminal que lea de stdin), y engorda el binario.
- **Excepciones nativas de wasm** (`-fwasm-exceptions`): soportadas por todos los navegadores actuales.
- Opciones `noredefine` y `noloadLib` activadas, como en el kernel de Jupyter.

## Compilar

Necesita Docker (o Podman con `alias docker=podman`). La primera vez tarda ~30 min.

```bash
git clone --depth 1 --branch Release-4-4-1p5 https://github.com/Singular/Singular.git extern/Singular
(cd extern/Singular && ./autogen.sh)
build/run.sh deps.sh        # GMP, MPFR, FLINT
build/run.sh singular.sh    # Singular → dist/
build/site.sh               # → site/
python3 -m http.server -d site 8765
```

Probar contra cuadernos reales (Node ≥ 18):

```bash
node test/notebooks.mjs ruta/pract*.ipynb
```

## Estado de las pruebas

Las 5 prácticas de TOPAL (`practicas/pract1..5.ipynb`, 129 celdas): 129 se ejecutan;
117 dan exactamente la salida guardada y las 12 restantes difieren por motivos esperados:

- números aleatorios (`randomid`, `sparseid`): otra semilla, como entre dos ejecuciones nativas;
- `// coefficients: QQ considered as a field`: texto de Singular 4.4.1 (la salida guardada es de 4.4.0);
- el kernel de Jupyter solo guarda el último resultado de una celda; aquí se ven todos;
- avisos `// ** redefining …` que aquí están desactivados (2 celdas);
- en los mensajes de error cambian la sangría y el número de línea (`STDIN line -2`);
- una salida guardada obsoleta (el Singular nativo da lo mismo que el wasm).

También probado en Chrome (headless): carga, «Ejecutar todo», celdas nuevas, `LIB` bajo demanda
y «Detener» con un bucle infinito.

## Limitaciones

- **Detener = reiniciar**: Singular no se puede interrumpir desde fuera mientras calcula, así que
  se mata el worker y se pierden las variables. (Se podría mejorar con `SharedArrayBuffer` y la
  bandera `siCntrlc`, pero exige cabeceras COOP/COEP.)
- Sin procesos ni ficheros reales: `parallel.lib`, links `ssi`, `system("sh", …)` no funcionan.
- Sin `gfanlib`, `polymake`, `normaliz` ni módulos dinámicos (se podrían añadir compilándolos).
- `LIB` hace peticiones síncronas: la primera vez que se carga `primdec.lib` baja ~15 ficheros.
- Memoria máxima 4 GB (wasm32).
- Un solo hilo y wasm: en cálculos grandes será más lento que el nativo (no lo he medido aún).
- Los mensajes de error dicen `STDIN line -2` en vez de la línea de la celda.

## Ideas

- Editor con resaltado (CodeMirror 6) y autocompletado de comandos.
- Ayuda (`help std;`) a partir del manual en HTML.
- Publicar en GitHub Pages con un workflow que compile y suba `site/`.
- Enlazar desde la web de los apuntes de TOPAL cada práctica: `…/?nb=<url raw del .ipynb>`.

## Licencia

Singular, GMP, MPFR y FLINT tienen licencias GPL/LGPL; este proyecto se distribuye bajo
GPL-3.0-or-later. Ver también el intento previo de
[wangyenshu/Singular-wasm](https://github.com/wangyenshu/Singular-wasm) (terminal xterm + ASYNCIFY).
