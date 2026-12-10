// Ejecuta las celdas de código de uno o varios .ipynb con el Singular
// compilado a WebAssembly (dist/) y compara la salida con la guardada en
// el cuaderno (producida por Singular nativo).
//
//   node test/notebooks.mjs ruta/a/pract1.ipynb [más.ipynb ...]
//   node test/notebooks.mjs --update test/cases/*.ipynb   (guarda la salida actual)
// Sale con código 1 si alguna celda difiere (lo usa la CI).
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const dist = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../dist');
const createSingular = require(path.join(dist, 'singular.js'));

let buf = [];
const mod = await createSingular({
  locateFile: (f) => path.join(dist, f),
  swEmit: (k, t) => buf.push((k ? ['', '? ', '// ** '][k] : '') + t + (k ? '\n' : '')),
  print: (t) => buf.push(t + '\n'),
  printErr: (t) => buf.push('[stderr] ' + t + '\n'),
});
const LIB = path.resolve(dist, '../extern/Singular/Singular/LIB');
mod.FS.mkdir('/LIB');
mod.FS.mount(mod.FS.filesystems.NODEFS, { root: LIB }, '/LIB');
let t = performance.now();
mod._sw_init();
console.log(`init: ${(performance.now() - t).toFixed(0)} ms`);

const norm = (s) => s.replace(/\s+$/gm, '').replace(/^\s*\n/gm, '').trim();
const join = (s) => (Array.isArray(s) ? s.join('') : s || '');

const update = process.argv.includes('--update');
const files = process.argv.slice(2).filter((a) => a !== '--update');
let ok = 0, bad = 0;
for (const file of files) {
  const nb = JSON.parse(readFileSync(file, 'utf8'));
  console.log(`\n=== ${path.basename(file)}`);
  for (const [i, c] of nb.cells.entries()) {
    if (c.cell_type !== 'code') continue;
    const code = join(c.source);
    const want = norm((c.outputs || []).map((o) => join(o.text) + join(o.data && o.data['text/plain'])).join('\n'));
    buf = [];
    t = performance.now();
    const failed = mod.ccall('sw_eval', 'number', ['string'], [code]);
    const ms = performance.now() - t;
    const got = norm(buf.join(''));
    if (update) {
      c.outputs = [{ output_type: 'stream', name: 'stdout', text: buf.join('').split(/(?<=\n)/) }];
      continue;
    }
    const same = got === want;
    same ? ok++ : bad++;
    console.log(`[${i}] ${same ? 'OK ' : 'DIF'} ${failed ? 'ERR ' : ''}${ms.toFixed(0)} ms  ${code.split('\n')[0].slice(0, 60)}`);
    if (!same) {
      console.log('   --- esperado\n' + want.split('\n').slice(0, 12).map((l) => '   ' + l).join('\n'));
      console.log('   --- obtenido\n' + got.split('\n').slice(0, 12).map((l) => '   ' + l).join('\n'));
    }
  }
  if (update) { writeFileSync(file, JSON.stringify(nb, null, 1) + '\n'); console.log('actualizado'); }
}
console.log(`\n${ok} iguales, ${bad} distintas`);
process.exit(bad ? 1 : 0);
