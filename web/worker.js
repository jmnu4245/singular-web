// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 jmnu4245 — https://github.com/jmnu4245/singular-web
// Web Worker: carga Singular (WebAssembly) y ejecuta celdas.
// Mensajes de entrada:  {type:'run', id, code}
// Mensajes de salida:   {type:'ready', ms} | {type:'out', id, kind, text}
//                       {type:'done', id, failed, ms} | {type:'fatal', text}

importScripts('singular.js');

let mod = null;
let current = null; // id de la celda que se está ejecutando
let pending = [];   // trozos de salida aún no enviados

// Agrupa la salida para no mandar un mensaje por cada trozo. Mientras
// Singular calcula, el bucle de eventos del worker está bloqueado (no hay
// temporizadores), así que se vacía según el tiempo transcurrido.
let lastFlush = 0;
function emit(kind, text) {
  const last = pending[pending.length - 1];
  if (last && last.kind === kind) last.text += text;
  else pending.push({ kind, text });
  if (performance.now() - lastFlush > 100) flush();
}
function flush() {
  lastFlush = performance.now();
  for (const p of pending) postMessage({ type: 'out', id: current, ...p });
  pending = [];
}

const t0 = performance.now();
createSingular({
  swEmit: (kind, text) => emit(['out', 'err', 'warn'][kind] || 'out', kind ? text + '\n' : text),
  // Avisos internos de Emscripten (p. ej. al cargar una .lib de un servidor que
  // comprime, como GitHub Pages): a la consola, no a la celda.
  print: (t) => (/^LazyFiles /.test(t) ? console.debug(t) : emit('out', t + '\n')),
  printErr: (t) => emit('err', t + '\n'),
}).then(async (m) => {
  mod = m;
  // Bibliotecas de Singular: cada .lib se descarga la primera vez que se lee
  // (XHR síncrono, permitido en workers). Así el arranque solo baja el wasm.
  const libs = await (await fetch('lib/index.json')).json();
  mod.FS.mkdir('/LIB');
  for (const name of libs) mod.FS.createLazyFile('/LIB', name, 'lib/' + name, true, false);
  mod._sw_init();
  flush();
  postMessage({ type: 'ready', ms: Math.round(performance.now() - t0) });
}).catch((e) => postMessage({ type: 'fatal', text: String(e && e.stack || e) }));

onmessage = (ev) => {
  const msg = ev.data;
  if (msg.type !== 'run') return;
  current = msg.id;
  const t = performance.now();
  let failed = 1;
  try {
    failed = mod.ccall('sw_eval', 'number', ['string'], [msg.code]);
  } catch (e) {
    emit('err', 'Error interno: ' + (e && e.message || e) + '\n');
  }
  // La salida pendiente se manda antes del 'done' (flush síncrono).
  flush();
  postMessage({ type: 'done', id: msg.id, failed: !!failed, ms: Math.round(performance.now() - t) });
};
