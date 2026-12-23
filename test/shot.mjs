// Dev helper: node test/shot.mjs <out.png> "<js run with app in scope>" [w] [h]
import { chromium } from 'playwright';
const [, , out, code = '', w = 960, h = 540] = process.argv;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver/.test(m.text()) && console.log(m.type(), m.text().slice(0, 600)));
p.on('pageerror', (e) => console.log('PAGEERROR', e.stack.slice(0, 900)));
await p.goto(process.env.URL || 'http://localhost:5199/');
await p.waitForFunction(() => window.__ff && window.__ff.state !== 'boot' && window.__ff.lastT, null, { timeout: 60000 });
const r = await p.evaluate(async (code) => {
  const app = window.__ff;
  app.renderer.setAnimationLoop(null);
  document.getElementById('boot')?.remove();
  app.sim = (s, f) => { for (let t = 0; t < s; t += 1 / 60) { f?.(app); app.update(1 / 60); } };
  const f = new Function('app', 'return (async()=>{' + code + '})()');
  const v = await f(app);
  app.render(1 / 60);
  return v;
}, code);
if (r !== undefined) console.log(JSON.stringify(r));
if (out !== '-') await p.screenshot({ path: out });
await b.close();
