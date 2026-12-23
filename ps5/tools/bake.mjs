// Builds app/assets.bin from the browser game: starts Vite, opens the game headless,
// and packs its geometry, textures, fonts, songs and collision world into one file.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ffbake-'));
const parts = [];
const sink = http.createServer((q, r) => {
  r.setHeader('Access-Control-Allow-Origin', '*');
  r.setHeader('Access-Control-Allow-Headers', '*');
  if (q.method === 'OPTIONS') return r.end();
  const b = [];
  q.on('data', (d) => b.push(d));
  q.on('end', () => {
    let name = decodeURIComponent(q.url.slice(1)), data = Buffer.concat(b);
    if (name.startsWith('song/')) {
      const raw = path.join(tmp, 's.f32'), ogg = path.join(tmp, 's.ogg');
      fs.writeFileSync(raw, data);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', raw, '-c:a', 'libvorbis', '-q:a', '6', ogg]);
      data = fs.readFileSync(ogg);
    }
    parts.push([name, data]);
    r.end('ok');
  });
});
await new Promise((r) => sink.listen(0, '127.0.0.1', r));
const vite = await createServer({ root, configFile: path.join(root, 'vite.config.js'), logLevel: 'error', server: { port: 5231, fs: { strict: false } } });
await vite.listen();
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto('http://localhost:5231/');
  await page.waitForFunction(() => window.__ff?.lastT, null, { timeout: 120000 });
  const info = await page.evaluate(async (port) => {
    window.__ff.renderer.setAnimationLoop(null);
    const post = (n, d) => fetch(`http://127.0.0.1:${port}/${encodeURIComponent(n)}`, { method: 'POST', body: d });
    const { bake } = await import('/ps5/tools/page.js');
    return bake(post);
  }, sink.address().port);
  console.log(info);
} finally {
  await browser.close();
  await vite.close();
  sink.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
// container: "FFPK" u32 count, then {char name[48]; u32 offset; u32 size}, data 16-byte aligned, each padded with a zero
const head = Buffer.alloc(16 + parts.length * 56);
head.write('FFPK');
head.writeUInt32LE(parts.length, 4);
let off = Math.ceil(head.length / 16) * 16;
const out = [head, Buffer.alloc(off - head.length)];
parts.forEach(([n, d], i) => {
  head.write(n, 16 + i * 56, 47);
  head.writeUInt32LE(off, 16 + i * 56 + 48);
  head.writeUInt32LE(d.length, 16 + i * 56 + 52);
  const pad = 16 - (d.length % 16);
  out.push(d, Buffer.alloc(pad));
  off += d.length + pad;
});
fs.writeFileSync(path.join(here, '../app/assets.bin'), Buffer.concat(out));
for (const [n, d] of parts) console.log(n.padEnd(22), (d.length / 1024).toFixed(0) + ' kB');
console.log('assets.bin', (off / 1048576).toFixed(1) + ' MB');
