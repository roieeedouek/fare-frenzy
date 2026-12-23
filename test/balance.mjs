// Dev helper: node test/balance.mjs [built html] [shifts]
// Plays autopilot shifts and prints how they went, to tune the clock and the fares.
import { chromium } from 'playwright';
import path from 'node:path';

const file = path.resolve(process.argv[2] || 'dist/index.html');
const total = Number(process.argv[3] || 6);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function shift(k) {
  const p = await browser.newPage({ viewport: { width: 320, height: 180 } });
  p.on('pageerror', (e) => console.log('error', e.message));
  await p.goto('file://' + file);
  await p.waitForFunction(() => window.__ff?.lastT, null, { timeout: 90000 });
  const r = await p.evaluate((mode) => {
    const a = window.__ff;
    a.renderer.setAnimationLoop(null);
    a.play(mode);
    a.auto = true;
    let idle = 0, frames = 0, v = 0, crash = 0;
    a.taxi.on((t) => t === 'crash' && crash++);
    for (; frames < 60 * 900 && a.state === 'play'; frames++) {
      a.update(1 / 60);
      if (!a.session.ride) idle++;
      v += Math.abs(a.taxi.speed);
    }
    const S = a.session;
    return { mode, sec: Math.round(S.elapsed), fares: S.fares, cash: Math.round(S.cash), search: idle / 60 / Math.max(1, S.fares), speed: v / frames, crash, lost: S.stats.lost };
  }, k % 2 ? 'm5' : 'arcade');
  await p.close();
  return r;
}

const out = [];
for (let i = 0; i < total; i += 4) out.push(...(await Promise.all(Array.from({ length: Math.min(4, total - i) }, (_, k) => shift(i + k)))));
for (const mode of ['arcade', 'm5']) {
  const l = out.filter((o) => o.mode === mode);
  if (!l.length) continue;
  const mean = (k) => (l.reduce((a, o) => a + o[k], 0) / l.length).toFixed(1);
  console.log(mode, l.map((o) => `${o.sec}s/${o.fares}/$${o.cash}`).join('  '));
  console.log('   mean', ['sec', 'fares', 'cash', 'search', 'speed', 'crash', 'lost'].map((k) => `${k} ${mean(k)}`).join(', '));
}
await browser.close();
