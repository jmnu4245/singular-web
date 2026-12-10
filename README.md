# Singular en el navegador

Cuaderno tipo Jupyter para [Singular](https://www.singular.uni-kl.de/) que funciona
**entero en el navegador**: Singular está compilado a WebAssembly y se ejecuta en un
Web Worker. No hay que instalar nada ni hay servidor que ejecute código: basta con
alojar ficheros estáticos (GitHub Pages vale).

**Web: https://jmnu4245.github.io/singular-web/**

- Celdas de código y de texto (Markdown + LaTeX), `Mayús+Intro` / `Ctrl+Intro`.
- Abre y descarga `.ipynb` (compatibles con el kernel `singular` de Jupyter).
- El estado (variables, anillos) se conserva entre celdas, como en Jupyter.
- Las bibliotecas (`LIB "sing.lib";`, `primdec.lib`…) se descargan al cargarlas.
- Guarda el cuaderno en `localStorage` mientras escribes.

## Abrir cuadernos con un enlace

Todo ocurre en el navegador: la página descarga el cuaderno con `fetch` y lo ejecuta ella.

| Enlace | Qué hace |
|---|---|
| `…/singular-web/?nb=<url>` | Abre el `.ipynb` de esa URL. Vale un enlace normal de GitHub (`github.com/…/blob/…`) o de un gist: se convierte solo a la versión *raw*. También un `.sing` de texto. |
| `…/singular-web/?code=<código>` | Cuaderno nuevo con ese código (codificado con `encodeURIComponent`). También `#code=…`. |
| `…/singular-web/#nb=<…>` | Cuaderno entero dentro del enlace (comprimido). Lo genera el botón **Enlace**; no se sube a ningún sitio. |
| `&run=1` | Añadido a cualquiera de los anteriores: ejecuta todas las celdas al abrir. |

El servidor del cuaderno tiene que permitir CORS; GitHub (raw), gist y GitHub Pages lo permiten.
Ejemplo, la práctica 4 de TOPAL:

```
https://jmnu4245.github.io/singular-web/?nb=https://github.com/jmnu4245/Topologia-Algebraica/blob/main/practicas/pract4.ipynb
```

Desde otra página también se le puede pasar un cuaderno sin URL:

```js
const w = window.open('https://jmnu4245.github.io/singular-web/');
// cuando cargue:
w.postMessage({ singular: 'load', notebook: ipynb, name: 'mi cuaderno', run: true }, '*');
```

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
versions.env         versiones de Singular, GMP, MPFR, FLINT y emsdk
build/Dockerfile     emsdk + autotools
build/deps.sh        GMP 6.3.0, MPFR 4.2.1, FLINT 3.1.3 → wasm (estáticas)
build/singular.sh    Singular 4.4.1p5 → wasm, enlazado con src/glue.cc → dist/
build/site.sh        web/ + dist/ + LIB/*.lib → site/ (lo que se publica)
build/check-updates.py  busca versiones nuevas y reescribe versions.env
src/glue.cc          sw_init() / sw_eval(código): ejecuta como execute() de Singular
src/stubs.c          semáforos POSIX vacíos (no hay procesos en el navegador)
web/                 interfaz (index.html, app.js, worker.js, style.css)
test/notebooks.mjs   ejecuta .ipynb en node y compara con la salida guardada
test/cases/          cuadernos de prueba (salida contrastada con Singular nativo)
test/browser.mjs     prueba en Chrome: ?code, #nb, estado entre celdas, errores
.github/workflows/   build.yml (compila, prueba, publica) y update.yml (se actualiza solo)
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

## Actualización automática

- **`build.yml`**: en cada push a `main` compila, pasa las pruebas y publica en GitHub Pages.
  Las dependencias y los objetos de Singular quedan en la caché de Actions: si no cambia
  ninguna versión, solo se vuelve a enlazar.
- **`update.yml`** (lunes de madrugada, o a mano desde *Actions*): `check-updates.py` mira la
  última release de Singular y FLINT en GitHub y de GMP y MPFR en ftp.gnu.org. Si hay alguna
  nueva, la sube a la rama `auto-update`, la compila y prueba, y si todo pasa la lleva a `main`
  y publica. **Si falla, abre un issue** `actualizacion-fallida` con el enlace al registro.
  Ahí toca intervenir: dependencia nueva, cambio de API, una prueba cuya salida cambia a
  propósito (se regenera con `node test/notebooks.mjs --update test/cases/*.ipynb`
  tras comprobarla con Singular nativo)…
- emsdk no se sube solo: se cambia `EMSDK_V` en `versions.env` a mano.

## Compilar en local

Necesita Docker (o Podman con `alias docker=podman`). La primera vez tarda ~30 min.

```bash
build/run.sh deps.sh        # GMP, MPFR, FLINT
build/run.sh singular.sh    # clona Singular (versions.env) y lo compila → dist/
build/site.sh               # → site/
python3 -m http.server -d site 8765
```

Pruebas (Node ≥ 18):

```bash
npm ci
CHROME=/usr/bin/google-chrome npm test
node test/notebooks.mjs ruta/pract*.ipynb      # cualquier cuaderno con salidas guardadas
```

## Estado de las pruebas

Las 5 prácticas de TOPAL (`practicas/pract1..5.ipynb`, 129 celdas): 129 se ejecutan;
117 dan exactamente la salida guardada y las 12 restantes difieren por motivos esperados:

- números aleatorios (`randomid`, `sparseid`): otra semilla, como entre dos ejecuciones nativas;
- `// coefficients: QQ considered as a field`: texto de Singular 4.4.1 (la salida guardada es de 4.4.0);
- el kernel de Jupyter solo guarda el último resultado de una celda; aquí se ven todos;
- avisos `// ** redefining …` que aquí están desactivados (2 celdas);
- los mensajes de error dicen `celda line N` en vez de `STDIN line N`;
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
- Una celda se detiene en el primer error (Singular nativo leyendo un fichero sigue con las líneas siguientes).

## Ideas

- Editor con resaltado (CodeMirror 6) y autocompletado de comandos.
- Ayuda (`help std;`) a partir del manual en HTML.
- Publicar en GitHub Pages con un workflow que compile y suba `site/`.
- Enlazar desde la web de los apuntes de TOPAL cada práctica: `…/?nb=<url raw del .ipynb>`.

## Licencia y cita

Código abierto bajo **GPL-3.0-or-later** (ver [`LICENSE`](LICENSE)). Puedes usarlo, copiarlo y
modificarlo, pero las versiones modificadas que publiques tienen que seguir siendo GPL y
mantener los avisos de autoría. Es la licencia que exige Singular (GPL), que va dentro del `.wasm`;
GMP, MPFR y FLINT son LGPL.

Si lo usas en clase, en apuntes o en un trabajo, **cítalo**: GitHub muestra el botón
«Cite this repository» a partir de [`CITATION.cff`](CITATION.cff). Y cita también Singular:

> W. Decker, G.-M. Greuel, G. Pfister, H. Schönemann: *Singular — A computer algebra system
> for polynomial computations*. https://www.singular.uni-kl.de

Ver también el intento previo de [wangyenshu/Singular-wasm](https://github.com/wangyenshu/Singular-wasm)
(terminal xterm + ASYNCIFY).
