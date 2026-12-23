// Dev helper: node test/stability.mjs <built html>...   Two measures of flicker, in % of pixels:
// crawl - camera still, shadow area following a moving cab: nothing on screen should change
// pop   - camera creeping 3 mm a frame: nothing should jump back and forth (second difference)
import { chromium } from 'playwright';
import path from 'node:path';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const one = async (file) => {
  const p = await b.newPage({ viewport: { width: 640, height: 360 } });
  await p.goto('file://' + path.resolve(file));
  await p.waitForFunction(() => window.__ff?.lastT, null, { timeout: 50000 });
  const r = await p.evaluate(() => {
    const a = window.__ff;
    a.renderer.setAnimationLoop(null);
    a.play('cruise');
    a.countT = 0;
    a.fixedTod = 0.12;
    for (let i = 0; i < 90; i++) a.update(1 / 60);
    a.traffic.clear();
    a.traffic.enabled = false;
    a.traffic.update(0, a.taxi, 9);
    const T = a.taxi, N = 6, W = 640, H = 360, c = Object.assign(document.createElement('canvas'), { width: W, height: H });
    const g = c.getContext('2d', { willReadFrequently: true });
    const y = T.pos.y, sx = T.pos.x - 60, sz = T.pos.z;
    const film = (step, drive) => {
      const f = [];
      for (let i = 0; i < N; i++) {
        const x = sx + i * step;
        a.camera.position.set(x, y + 3, sz);
        a.camera.lookAt(x + 20, y + 1.5, sz);
        a.camera.updateMatrixWorld();
        a.sky.update(0, a.time, { x: sx + 8 + i * drive, y, z: sz + i * drive * 0.3 }, a.camera.position);
        a.render(1 / 60);
        g.drawImage(a.canvas, 0, 0, W, H);
        const d = g.getImageData(0, 0, W, H).data, l = new Float32Array(W * H);
        for (let k = 0; k < l.length; k++) l[k] = d[k * 4] * 0.3 + d[k * 4 + 1] * 0.59 + d[k * 4 + 2] * 0.11;
        f.push(l);
      }
      return f;
    };
    const share = (n, test) => {
      let bad = 0;
      for (let k = 0; k < n; k++) for (let i = 0; i < W * H; i++) bad += test(k, i) > 6;
      return ((bad / (n * W * H)) * 100).toFixed(2);
    };
    const s = film(0, 0.41), m = film(0.003, 0.003);
    return `crawl ${share(N - 1, (k, i) => Math.abs(s[k][i] - s[k + 1][i]))}  pop ${share(N - 2, (k, i) => Math.abs(m[k][i] - 2 * m[k + 1][i] + m[k + 2][i]))}`;
  });
  await p.close();
  return `${file}: ${r}`;
};
console.log((await Promise.all(process.argv.slice(2).map(one))).join('\n'));
await b.close();
