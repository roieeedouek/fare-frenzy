// Dev helper: several views in parallel. node test/shots.mjs <dir> [w] [h] < lines of "name|js"
import { chromium } from 'playwright';
import fs from 'node:fs';
const [, , dir, w = 960, h = 540] = process.argv;
const jobs = fs.readFileSync(0, 'utf8').split('\n').filter((l) => l.includes('|')).map((l) => [l.slice(0, l.indexOf('|')), l.slice(l.indexOf('|') + 1)]);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const lane = async () => {
  const p = await b.newPage({ viewport: { width: +w, height: +h } });
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text()) && console.log(m.type(), m.text().slice(0, 900)));
  p.on('pageerror', (e) => console.log('PAGEERROR', e.stack.slice(0, 900)));
  let up = false;
  for (let j; (j = jobs.shift()); ) {
    if (!up || !/^app.look/.test(j[1])) {
    await p.goto(process.env.URL || 'http://localhost:5199/');
    await p.waitForFunction(() => window.__ff && window.__ff.state !== 'boot' && window.__ff.lastT, null, { timeout: 60000 });
    }
    up = /^app.look/.test(j[1]);
    const r = await p.evaluate(async (code) => {
      const app = window.__ff;
      app.renderer.setAnimationLoop(null);
      document.getElementById('boot')?.remove();
      app.sim = (s, f) => { for (let t = 0; t < s; t += 1 / 60) { f?.(app); app.update(1 / 60); } };
      /** Free camera: from, to, time of day. */
      app.look = (x, y, z, X, Y, Z, tod = 0.1) => { app.fixedTod = tod; app.sim(0.05); app.sky.setTime(tod); app.camera.position.set(x, y, z); app.camera.lookAt(X, Y, Z); app.camera.updateMatrixWorld(); app.sky.update(0, 10, app.taxi.pos, app.camera.position); for (const q of ['hud', 'menu']) document.getElementById(q).style.display = 'none'; };
      const v = await new Function('app', 'return (async()=>{' + code + '})()')(app);
      app.render(1 / 60);
      return v;
    }, j[1]);
    if (r !== undefined) console.log(j[0], JSON.stringify(r));
    await p.screenshot({ path: `${dir}/${j[0]}.png` });
  }
};
await Promise.all([1, 2, 3, 4, 5, 6].map(lane));
await b.close();
