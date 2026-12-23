// Plays every instructor demo of the stunt school and checks that the trick comes off, in all four cabs.
// Used by hand while tuning; smoke.mjs runs the same check on the finished build.
import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const only = process.argv[2], cabs = only ? [0, 3] : [0, 1, 2, 3];
await Promise.all(cabs.map(async (d) => {
  const p = await b.newPage({ viewport: { width: 320, height: 180 } });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.stack.slice(0, 700)));
  await p.goto(process.env.URL || 'http://localhost:5199/');
  await p.waitForFunction(() => window.__ff?.lastT, null, { timeout: 60000 });
  const out = await p.evaluate(([d, only]) => {
    const a = __ff, S = a.school, log = [];
    a.renderer.setAnimationLoop(null);
    a.previewDriver(d);
    const n = 16;
    for (let k = 0; k < n; k++) {
      a.startLesson(k);
      if (!S.showing || (only && !only.split(',').includes(S.T.id))) continue;
      const seen = [], fs = [];
      const f = (t, e) => (['trick', 'land', 'bail', 'crash'].includes(t) && fs.push(`${S.t.toFixed(2)}:${t === 'trick' ? e.id : t}`), t === 'trick' && !e.air ? seen.push(e.id) : t === 'land' ? seen.push(...e.tricks) : 0);
      a.taxi.listeners.push(f);
      let hold = 0, tick = 0;
      while (S.showing && S.t < S.end - 0.03) (a.update(1 / 60), only && tick++ % 20 === 0 && fs.push(`[${S.t.toFixed(1)} ${(a.taxi.pos.x - 7400).toFixed(0)},${a.taxi.pos.z.toFixed(0)} y${a.taxi.yaw.toFixed(1)} v${a.taxi.vf.toFixed(0)}${S.pace.visible ? ' gap' + (S.pace.position.z - a.taxi.pos.z).toFixed(0) : ''}]`), (hold = Math.max(hold, a.taxi.balance?.t || 0)));
      hold && fs.push('held ' + hold.toFixed(1));
      a.taxi.listeners.pop();
      fs.push(`end ${(a.taxi.pos.x - 7400) | 0},${a.taxi.pos.z | 0}`);
      log.push([S.T.id, seen.includes(S.T.id) && !fs.some((q) => /bail|crash/.test(q)), fs.join(' ')]);
    }
    return log;
  }, [d, only]);
  console.log(`driver ${d}\n` + out.map(([id, ok, s]) => `  ${ok ? 'ok  ' : 'FAIL'} ${id.padEnd(9)} ${s}`).join('\n'));
}));
await b.close();
