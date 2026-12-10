// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 jmnu4245 — https://github.com/jmnu4245/singular-web
// Cuaderno de Singular en el navegador.
'use strict';

const $ = (s) => document.querySelector(s);
const nbEl = $('#nb');
const statusEl = $('#status');
const STORE = 'singular-web:nb';

/* ---------------- Núcleo (worker) ---------------- */

const kernel = {
  worker: null, ready: false, queue: [], running: null, counter: 0,

  start() {
    this.ready = false; this.running = null;
    this.worker = new Worker('worker.js');
    this.worker.onmessage = (e) => this.onmsg(e.data);
    this.worker.onerror = (e) => setStatus('error', 'error al cargar: ' + e.message);
    setStatus('loading', 'cargando Singular…');
  },

  onmsg(m) {
    if (m.type === 'ready') {
      this.ready = true;
      setStatus('ready', `listo (${(m.ms / 1000).toFixed(1)} s)`);
      this.next();
    } else if (m.type === 'out') {
      const c = cellById(m.id);
      if (c) appendOut(c, m.kind, m.text);
    } else if (m.type === 'done') {
      const c = cellById(m.id);
      if (c) finishCell(c, m);
      this.running = null;
      this.next();
    } else if (m.type === 'fatal') {
      setStatus('error', 'Singular no ha podido arrancar');
      console.error(m.text);
    }
  },

  enqueue(cell) {
    if (this.queue.includes(cell) || this.running === cell) return;
    cell.el.classList.add('running');
    cell.el.querySelector('.prompt').textContent = '[*]';
    this.queue.push(cell);
    this.next();
  },

  next() {
    if (!this.ready || this.running || !this.queue.length) {
      if (this.ready && !this.running) setStatus('ready', 'listo');
      return;
    }
    const cell = this.queue.shift();
    if (!cells.includes(cell)) return this.next();
    this.running = cell;
    cell.outputs = [];
    const out = cell.el.querySelector('.out');
    out.textContent = ''; out.classList.remove('stale');
    cell.el.querySelector('.meta').textContent = '';
    setStatus('busy', 'calculando…');
    this.worker.postMessage({ type: 'run', id: cell.id, code: cell.src });
  },

  // Detener = matar el worker. Singular no se puede interrumpir desde fuera
  // mientras calcula, así que se pierde el estado (variables, anillos).
  restart() {
    if (this.worker) this.worker.terminate();
    for (const c of [...this.queue, this.running].filter(Boolean)) {
      c.el.classList.remove('running');
      c.el.querySelector('.prompt').textContent = '[ ]';
    }
    this.queue = [];
    this.counter = 0;
    document.querySelectorAll('.out').forEach((o) => o.classList.add('stale'));
    this.start();
  },
};

function setStatus(cls, text) {
  statusEl.className = 'status ' + cls;
  statusEl.textContent = text;
}

/* ---------------- Modelo de celdas ---------------- */

let cells = [];
let nextId = 1;
let focused = null;

function newCell(type, src = '', outputs = []) {
  return { id: nextId++, type, src, outputs, count: null, el: null, editing: false };
}
const cellById = (id) => cells.find((c) => c.id === id);

function appendOut(cell, kind, text) {
  const last = cell.outputs[cell.outputs.length - 1];
  if (last && last.kind === kind) last.text += text; else cell.outputs.push({ kind, text });
  const out = cell.el.querySelector('.out');
  const span = document.createElement('span');
  if (kind !== 'out') span.className = kind;
  span.textContent = text;
  out.appendChild(span);
}

function finishCell(cell, m) {
  cell.count = ++kernel.counter;
  cell.el.classList.remove('running');
  cell.el.querySelector('.prompt').textContent = `[${cell.count}]`;
  cell.el.querySelector('.meta').textContent =
    (m.failed ? 'con errores · ' : '') + (m.ms >= 1000 ? (m.ms / 1000).toFixed(2) + ' s' : m.ms + ' ms');
  save();
}

/* ---------------- Render ---------------- */

function renderMarkdown(el, src) {
  if (!window.marked) { el.textContent = src; return; }
  // Proteger $...$ y $$...$$ del procesado de markdown.
  const math = [];
  const guarded = src.replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g, (m) => `@@MATH${math.push(m) - 1}@@`);
  el.innerHTML = marked.parse(guarded).replace(/@@MATH(\d+)@@/g, (_, i) => escapeHtml(math[i]));
  if (window.renderMathInElement) {
    renderMathInElement(el, {
      delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }],
      throwOnError: false,
    });
  }
}
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function autosize(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; }

function build(cell) {
  const el = document.createElement('div');
  el.className = 'cell ' + cell.type;
  el.innerHTML = `<div class="prompt"></div><div class="body"></div>
    <div class="tools">
      <button data-a="up" title="Subir">↑</button><button data-a="down" title="Bajar">↓</button>
      <button data-a="type" title="Cambiar código/texto">⇄</button><button data-a="del" title="Borrar">✕</button>
    </div>`;
  cell.el = el;
  el.addEventListener('focusin', () => setFocus(cell));
  el.addEventListener('mousedown', () => setFocus(cell));
  el.querySelector('.tools').addEventListener('click', (e) => {
    const a = e.target.dataset.a; if (!a) return;
    if (a === 'del') removeCell(cell);
    if (a === 'up') moveCell(cell, -1);
    if (a === 'down') moveCell(cell, 1);
    if (a === 'type') { cell.type = cell.type === 'code' ? 'markdown' : 'code'; cell.outputs = []; rebuild(cell); }
  });
  fillBody(cell);
  return el;
}

function fillBody(cell) {
  const body = cell.el.querySelector('.body');
  const prompt = cell.el.querySelector('.prompt');
  body.innerHTML = '';
  if (cell.type === 'code') {
    prompt.textContent = cell.count ? `[${cell.count}]` : '[ ]';
    const ta = editor(cell);
    const out = document.createElement('pre'); out.className = 'out';
    const meta = document.createElement('div'); meta.className = 'meta';
    body.append(ta, out, meta);
    for (const o of cell.outputs) {
      const span = document.createElement('span');
      if (o.kind !== 'out') span.className = o.kind;
      span.textContent = o.text; out.appendChild(span);
    }
    requestAnimationFrame(() => autosize(ta));
  } else if (cell.editing) {
    prompt.textContent = '';
    const ta = editor(cell);
    body.append(ta);
    requestAnimationFrame(() => { autosize(ta); ta.focus(); });
  } else {
    prompt.textContent = '';
    const md = document.createElement('div'); md.className = 'md';
    renderMarkdown(md, cell.src);
    md.addEventListener('dblclick', () => { cell.editing = true; fillBody(cell); });
    body.append(md);
  }
}

function editor(cell) {
  const ta = document.createElement('textarea');
  ta.className = 'src'; ta.spellcheck = false; ta.value = cell.src; ta.rows = 1;
  ta.addEventListener('input', () => { cell.src = ta.value; autosize(ta); saveSoon(); });
  ta.addEventListener('keydown', (e) => onKey(e, cell, ta));
  return ta;
}

function onKey(e, cell, ta) {
  if (e.key === 'Enter' && (e.shiftKey || e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    runCell(cell);
    if (e.shiftKey) {
      const i = cells.indexOf(cell);
      if (i === cells.length - 1) insertCell(newCell('code'), i + 1);
      focusCell(cells[i + 1]);
    }
  } else if (e.key === 'Tab' && !e.shiftKey) {
    e.preventDefault();
    const { selectionStart: a, selectionEnd: b } = ta;
    ta.setRangeText('  ', a, b, 'end'); cell.src = ta.value;
  } else if (e.key === 'Escape' && cell.type === 'markdown') {
    cell.editing = false; fillBody(cell);
  }
}

function runCell(cell) {
  if (cell.type === 'markdown') { cell.editing = false; fillBody(cell); save(); return; }
  if (!cell.src.trim()) return;
  kernel.enqueue(cell);
}

function setFocus(cell) {
  if (focused && focused !== cell && focused.el) focused.el.classList.remove('focus');
  focused = cell; cell.el.classList.add('focus');
}
function focusCell(cell) {
  if (!cell) return;
  setFocus(cell);
  if (cell.type === 'markdown' && !cell.editing) { cell.el.scrollIntoView({ block: 'nearest' }); return; }
  const ta = cell.el.querySelector('textarea');
  if (ta) { ta.focus(); ta.scrollIntoView({ block: 'nearest' }); }
}

function insertCell(cell, i) {
  cells.splice(i, 0, cell);
  const el = build(cell);
  nbEl.insertBefore(el, nbEl.children[i] || null);
  save();
  return cell;
}
function removeCell(cell) {
  const i = cells.indexOf(cell);
  cells.splice(i, 1); cell.el.remove(); save();
  focusCell(cells[Math.min(i, cells.length - 1)]);
}
function moveCell(cell, d) {
  const i = cells.indexOf(cell), j = i + d;
  if (j < 0 || j >= cells.length) return;
  cells.splice(i, 1); cells.splice(j, 0, cell);
  if (d < 0) nbEl.insertBefore(cell.el, cells[j + 1].el);
  else nbEl.insertBefore(cell.el, cells[j - 1].el.nextSibling);
  save();
}
function rebuild(cell) { fillBody(cell); cell.el.className = 'cell ' + cell.type + ' focus'; save(); }

function renderAll() {
  nbEl.innerHTML = '';
  for (const c of cells) nbEl.appendChild(build(c));
}

/* ---------------- .ipynb ---------------- */

const joinSrc = (s) => (Array.isArray(s) ? s.join('') : s || '');
const splitLines = (s) => s.split(/(?<=\n)/);

function fromIpynb(nb) {
  return (nb.cells || []).filter((c) => c.cell_type !== 'raw').map((c) => {
    const outputs = [];
    for (const o of c.outputs || []) {
      if (o.output_type === 'stream') outputs.push({ kind: o.name === 'stderr' ? 'err' : 'out', text: joinSrc(o.text) });
      else if (o.data && o.data['text/plain']) outputs.push({ kind: 'out', text: joinSrc(o.data['text/plain']) + '\n' });
      else if (o.output_type === 'error') outputs.push({ kind: 'err', text: (o.traceback || [o.evalue]).join('\n') + '\n' });
    }
    return newCell(c.cell_type === 'code' ? 'code' : 'markdown', joinSrc(c.source), outputs);
  });
}

function toIpynb() {
  return {
    nbformat: 4, nbformat_minor: 5,
    metadata: {
      kernelspec: { display_name: 'Singular', language: 'singular', name: 'singular' },
      language_info: { name: 'singular', file_extension: '.sing', mimetype: 'text/x-singular' },
    },
    cells: cells.map((c) => c.type === 'code' ? {
      cell_type: 'code', metadata: {}, execution_count: c.count, source: splitLines(c.src),
      outputs: c.outputs.map((o) => ({ output_type: 'stream', name: o.kind === 'err' ? 'stderr' : 'stdout', text: splitLines(o.text) })),
    } : { cell_type: 'markdown', metadata: {}, source: splitLines(c.src) }),
  };
}

function loadNotebook(nb, name) {
  cells = fromIpynb(nb);
  if (!cells.length) cells = [newCell('code')];
  setName(name);
  renderAll(); save();
}

function setName(name) { nbName = name || 'cuaderno'; $('#nbname').textContent = nbName; }
let nbName = 'cuaderno';

/* ---------------- Guardado local ---------------- */

let saveTimer = null;
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); }
function save() {
  try { localStorage.setItem(STORE, JSON.stringify({ name: nbName, nb: toIpynb() })); } catch (_) {}
}

/* ---------------- Botones ---------------- */

$('#b-open').onclick = () => $('#file').click();
$('#file').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const text = await f.text();
  if (f.name.endsWith('.ipynb')) loadNotebook(JSON.parse(text), f.name.replace(/\.ipynb$/, ''));
  else loadNotebook({ cells: [{ cell_type: 'code', source: text }] }, f.name);
  e.target.value = '';
};
$('#b-save').onclick = () => {
  const blob = new Blob([JSON.stringify(toIpynb(), null, 1)], { type: 'application/x-ipynb+json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nbName + '.ipynb'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('#b-new').onclick = () => {
  if (!confirmLoss()) return;
  history.replaceState(null, '', location.pathname);
  loadNotebook({ cells: [{ cell_type: 'code', source: 'ring r = 0,(x,y,z),dp;\nideal I = x2-y, y3-z;\nstd(I);' }] }, 'cuaderno');
};
$('#b-runall').onclick = () => runAll();
$('#b-stop').onclick = () => kernel.restart();
$('#b-restart').onclick = () => kernel.restart();
$('#b-addcode').onclick = () => focusCell(insertCell(newCell('code'), cells.length));
$('#b-addmd').onclick = () => { const c = newCell('markdown'); c.editing = true; focusCell(insertCell(c, cells.length)); };

function confirmLoss() {
  return cells.every((c) => !c.src.trim()) || window.confirm('Se perderá el cuaderno actual (descárgalo antes si lo quieres). ¿Seguir?');
}

/* ---------------- Enlaces (todo en el cliente) ----------------
 *
 *   ?nb=<url>           abre un .ipynb (vale un enlace normal de GitHub o gist)
 *   ?code=<texto>       abre un cuaderno con ese código (también #code=…)
 *   #nb=<comprimido>    cuaderno entero dentro del enlace (botón «Enlace»)
 *   &run=1              ejecuta todas las celdas al cargar
 *
 * Lo que va tras «#» no llega nunca al servidor.
 */

// github.com/u/r/blob/rama/x.ipynb  → raw.githubusercontent.com/u/r/rama/x.ipynb
function rawUrl(u) {
  const m = u.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
  if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  const g = u.match(/^https:\/\/gist\.github\.com\/([^/]+)\/([0-9a-f]+)\/?$/);
  if (g) return `https://gist.githubusercontent.com/${g[1]}/${g[2]}/raw`;
  return u;
}

const b64url = {
  enc: (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};
async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}
async function packNotebook() {
  // Solo el código y el texto (sin salidas): el enlace queda corto.
  const slim = { n: nbName, c: cells.map((c) => [c.type === 'code' ? 'c' : 'm', c.src]) };
  const bytes = await pipe(new TextEncoder().encode(JSON.stringify(slim)), new CompressionStream('deflate-raw'));
  return b64url.enc(bytes);
}
async function unpackNotebook(s) {
  const json = new TextDecoder().decode(await pipe(b64url.dec(s), new DecompressionStream('deflate-raw')));
  const slim = JSON.parse(json);
  return { name: slim.n, nb: { cells: slim.c.map(([t, src]) => ({ cell_type: t === 'c' ? 'code' : 'markdown', source: src })) } };
}

$('#b-link').onclick = async () => {
  const url = location.origin + location.pathname + '#nb=' + await packNotebook();
  history.replaceState(null, '', url);
  try { await navigator.clipboard.writeText(url); flashStatus('enlace copiado'); }
  catch (_) { flashStatus('enlace en la barra de direcciones'); }
};
function flashStatus(t) {
  const prev = [statusEl.className, statusEl.textContent];
  setStatus('ready', t);
  setTimeout(() => { if (statusEl.textContent === t) setStatus(...prev); }, 2500);
}

function runAll() { cells.filter((c) => c.type === 'code').forEach(runCell); }

// Otra página puede abrir esta en una ventana y mandarle un cuaderno:
//   w = window.open('https://…/singular-web/');
//   w.postMessage({ singular: 'load', notebook: {...ipynb...}, name: 'x', run: true }, '*');
window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || m.singular !== 'load' || !m.notebook) return;
  loadNotebook(m.notebook, m.name || 'cuaderno');
  if (m.run) runAll();
});

function errorNotebook(msg) {
  loadNotebook({ cells: [{ cell_type: 'markdown', source: `**No se pudo abrir el cuaderno.**\n\n${msg}` }] }, 'error');
}

/* ---------------- Arranque ---------------- */

async function fromUrl() {
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams(location.hash.slice(1));
  const run = q.get('run') || h.get('run');
  let loaded = true;
  if (h.get('nb')) {
    try { const { nb, name } = await unpackNotebook(h.get('nb')); loadNotebook(nb, name); }
    catch (e) { errorNotebook('El enlace está incompleto o dañado.'); return true; }
  } else if (q.get('code') || h.get('code')) {
    loadNotebook({ cells: [{ cell_type: 'code', source: q.get('code') || h.get('code') }] }, 'cuaderno');
  } else if (q.get('nb')) {
    const url = rawUrl(q.get('nb'));
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      const text = await r.text();
      const name = decodeURIComponent(url.split('/').pop().split('?')[0]).replace(/\.ipynb$/, '');
      if (/^\s*\{/.test(text)) loadNotebook(JSON.parse(text), name);
      else loadNotebook({ cells: [{ cell_type: 'code', source: text }] }, name); // .sing / texto
    } catch (e) {
      errorNotebook(`\`${url}\`: ${e.message}. El servidor tiene que permitir CORS (GitHub raw, gist y GitHub Pages lo permiten).`);
      return true;
    }
  } else loaded = false;
  if (loaded && run && run !== '0') runAll();
  return loaded;
}

async function boot() {
  kernel.start();
  fetch('versions.json').then((r) => r.json()).then((v) => {
    const sing = v.SINGULAR_TAG.replace(/^Release-/, '').replace(/-/g, '.');
    $('#versions').textContent = `Singular ${sing} · FLINT ${v.FLINT_V} · GMP ${v.GMP_V} · compilado ${v.BUILT}`;
  }).catch(() => {});
  if (await fromUrl()) return;
  const saved = localStorage.getItem(STORE);
  if (saved) {
    try { const s = JSON.parse(saved); loadNotebook(s.nb, s.name); return; } catch (_) {}
  }
  loadNotebook({ cells: [
    { cell_type: 'markdown', source: '# Singular en el navegador\n\nEscribe código de Singular y pulsa **Mayús+Intro**. Puedes abrir un `.ipynb` de Jupyter con **Abrir**, o compartir el cuaderno con **Enlace**.' },
    { cell_type: 'code', source: 'ring r = 0,(x,y,z),ds;\npoly f = x2+y3+z5;\nvdim(std(jacob(f)));   // numero de Milnor' },
  ] }, 'bienvenida');
}

window.addEventListener('DOMContentLoaded', boot);
