// Prueba de humo en Chromium: la web carga Singular y ejecuta celdas.
//   node test/browser.mjs [dir_site]     (por defecto site/)
// Usa CHROME=/ruta/al/navegador si no está el Chromium de Playwright.
import { chromium } from 'playwright-core';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(process.argv[2] || 'site');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  try { const b = await readFile(p); res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const base = `http://localhost:${server.address().port}/`;

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'OK ' : 'MAL'} ${name} ${extra}`); if (!ok) failed++; };
const idle = () => page.waitForFunction(() => document.querySelector('#status').className.includes('ready') && !document.querySelector('.cell.running'), null, { timeout: 90000 });
const lastOut = () => page.$$eval('.cell.code .out', (o) => o.at(-1).textContent.trim());

// 1. ?code=…&run=1
await page.goto(base + '?run=1&code=' + encodeURIComponent('ring r=0,(x,y),ds; LIB "sing.lib"; milnor(x3+y4);'));
await page.waitForTimeout(300); await idle();
check('?code + run', (await lastOut()) === '6', JSON.stringify(await lastOut()));

// 2. Botón Enlace -> #nb=… -> recargar y ejecutar
await page.goto(base + '?code=' + encodeURIComponent('2+3;'));
await idle();
await page.click('#b-link');
await page.waitForFunction(() => location.hash.startsWith('#nb='));
const shared = page.url();
await page.goto('about:blank'); await page.goto(shared + '&run=1');
await page.waitForTimeout(300); await idle();
check('#nb compartido', (await lastOut()) === '5', JSON.stringify(await lastOut()));

// 3. Estado entre celdas y errores
await page.goto(base + '?code=' + encodeURIComponent('int a = 41;'));
await idle();
for (const code of ['nada + 1;', 'a + 1;']) {
  await page.click('#b-addcode'); await page.keyboard.type(code); await page.keyboard.press('Control+Enter');
  await page.waitForTimeout(100); await idle();
}
await page.click('#b-runall'); await page.waitForTimeout(200); await idle();
check('estado tras error', (await lastOut()) === '42', JSON.stringify(await lastOut()));
check('error marcado', (await page.$$eval('.cell.code .out .err', (e) => e.length)) > 0);

// 4. Pie con versiones
check('versiones', /Singular \d/.test(await page.textContent('#versions')), await page.textContent('#versions'));
check('sin errores JS', errors.length === 0, errors.join(' | '));

await browser.close(); server.close();
process.exit(failed ? 1 : 0);
