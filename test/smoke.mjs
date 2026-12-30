// End-to-end check of the built game: node test/smoke.mjs  (run `npm run build` first)
// Parts run in parallel, each in its own page.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { BOUNDS, BEACH_EDGE, QUAY_EDGE } from '../src/world/layout.js';

const file = fileURLToPath(new URL('../dist/index.html', import.meta.url));
if (!existsSync(file)) throw new Error('dist/index.html is missing; run npm run build');
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});

const parts = {
  async 'menus and keyboard driving'(p) {
    // Real loop and real key events; only the drawing is skipped, as software GL is too slow for it.
    console.log(`      software rendering ran at ${await p.evaluate(() => __ff.fps.toFixed(1))} fps`);
    await p.evaluate(() => (__ff.render = () => {}));
    const until = (f) => p.waitForFunction(f, null, { timeout: 12000 }).catch(() => Promise.reject(new Error('stuck waiting for ' + f)));
    await p.keyboard.press('ArrowDown');
    await until(() => __ff.menus.sel === 1);
    await p.keyboard.press('Enter');
    await until(() => __ff.state === 'driver');
    await p.keyboard.press('Enter');
    await until(() => __ff.state === 'play' && __ff.countT <= 0);
    await p.keyboard.down('KeyW');
    await until(() => __ff.taxi.speed > 15);
    await p.keyboard.press('KeyE');
    await until(() => !__ff.taxi.onGround);
    await p.keyboard.up('KeyW');
    await p.keyboard.press('Escape');
    await until(() => __ff.state === 'pause');
    await p.waitForTimeout(300);
    if (!(await p.evaluate(() => __ff.state === 'pause'))) throw new Error('pause did not stick');
    await p.keyboard.press('Enter');
    await until(() => __ff.state === 'play');
    return p.evaluate(() => __ff.session.modeId === 'm3');
  },
  'full arcade shift by the autopilot': (p) =>
    p.evaluate(() => {
      const a = __ff;
      a.renderer.setAnimationLoop(null);
      a.play('arcade');
      a.auto = true;
      for (let i = 0; i < 60 * 900 && a.state === 'play'; i++) a.update(1 / 60);
      const S = a.session;
      console.log(`fares ${S.fares}, $${S.cash}, ${Math.round(S.elapsed)} s`);
      return a.state === 'over' && S.fares >= 2 && S.cash > 500 && Number.isFinite(a.taxi.pos.x) && !!document.querySelector('.licence');
    }),
  'the sea always gives the cab back': (p) =>
    p.evaluate(([B, W, S]) => {
      const a = __ff, T = a.taxi;
      a.renderer.setAnimationLoop(null);
      a.render = () => {};
      a.play('cruise');
      for (let i = 0; i < 240; i++) a.update(1 / 60);
      const spots = [];
      for (let x = W + 10; x < B.x1 - 5; x += 70) spots.push([x, S + 6, 0], [x, S + 90, Math.PI / 2]); // off the docks
      for (let z = B.z0 + 10; z < S; z += 90) spots.push([W - 60, z, -Math.PI / 2], [B.x0 + 1, z, 0]); // off the beach
      spots.push([B.x0 + 1, B.z1 - 1, 0], [B.x1 - 1, B.z1 - 1, 0], [W - 5, S + 3, Math.PI]);
      const stuck = [];
      for (const [x, z, yaw] of spots)
        for (const throttle of [0, 1]) {
          a.input.drive = () => ({ throttle, brake: 0, steer: 0 });
          T.reset(x, z, yaw, 1);
          let t = 0, dry = 0;
          for (; t < 12 && dry < 1; t += 1 / 60) {
            a.update(1 / 60);
            dry = T.inWater || T.pos.y < 0 ? 0 : dry + 1 / 60;
          }
          // and it can drive away from there, once anyone waiting has got in
          a.input.drive = () => ({ throttle: 1, brake: 0, steer: 0 });
          const x0 = T.pos.x, z0 = T.pos.z;
          let again = false;
          const moved = () => Math.hypot(T.pos.x - x0, T.pos.z - z0);
          for (let i = 0; i < 120 || (i < 360 && moved() < 5); i++) a.update(1 / 60), (again ||= T.inWater);
          if (dry < 1 || again || moved() < 5) stuck.push(`${x | 0},${z | 0}${throttle ? ' driving' : ''}`);
        }
      console.log(`${spots.length * 2} splashes, stuck: ${stuck.length ? `${stuck.length} (${stuck.slice(0, 6).join('; ')})` : 'none'}`);
      return !stuck.length;
    }, [BOUNDS, BEACH_EDGE, QUAY_EDGE]),
  'every ramp can be driven': (p) =>
    p.evaluate(() => {
      const a = __ff, T = a.taxi;
      a.renderer.setAnimationLoop(null);
      a.play('cruise');
      T.locked = false;
      let crashes = 0, n = 0;
      T.on((t) => t === 'crash' && crashes++);
      for (const d of a.world.deckList) {
        if (!d.solid || Math.abs(d.by - d.ay) < 1.8) continue;
        n++;
        const up = d.by > d.ay, s = up ? 1 : -1, x = up ? d.ax : d.bx, z = up ? d.az : d.bz, dx = d.dx * s, dz = d.dz * s;
        T.reset(x - dx * 14, z - dz * 14, Math.atan2(dx, dz), d.ax > 2000 ? Math.min(d.ay, d.by) : undefined);
        T.free = d.ax > 2000;
        T.vel.x = dx * 24;
        T.vel.z = dz * 24;
        for (let i = 0; i < 100; i++) T.step(1 / 120, { throttle: 1 });
      }
      console.log(`${n} ramps, ${crashes} blocked`);
      return n > 20 && crashes === 0;
    }),
  'the instructor pulls off every trick in all four cabs': (p) =>
    p.evaluate(() => {
      const a = __ff, S = a.school, bad = [];
      a.renderer.setAnimationLoop(null);
      let n = 0;
      for (let d = 0; d < 4; d++) {
        a.previewDriver(d);
        for (let k = 0; k < 16; k++) {
          a.startLesson(k);
          if (!S.showing) continue;
          const seen = [];
          const f = (t, e) => (t === 'trick' && !e.air ? seen.push(e.id) : t === 'land' ? seen.push(...e.tricks) : t === 'crash' || t === 'bail' ? seen.push('!') : 0);
          a.taxi.listeners.push(f);
          while (S.showing && S.t < S.end - 0.03) a.update(1 / 60);
          a.taxi.listeners.pop();
          n++;
          if (!seen.includes(S.T.id) || seen.includes('!')) bad.push(`${S.T.id} (cab ${d})`);
        }
      }
      console.log(`${n} demos, failed: ${bad.join(', ') || 'none'}`);
      return n === 60 && !bad.length;
    }),
  'a pupil can pass the whole school': (p) =>
    p.evaluate(async () => {
      const a = __ff, S = a.school;
      a.renderer.setAnimationLoop(null);
      a.startLesson(0);
      // the pupil repeats what the instructor did; for the last lesson it strings five of them together
      let k = 0, medley = 0, t = 0;
      const real = S.control.bind(S);
      S.control = (mine, dt) => {
        if (S.showing) return real({ hop: S.t > 0.3 }, dt);
        t += dt;
        if (S.T.id !== 'medley') return S.pupil(t, dt);
        return S.pupil(t, dt, ['front', 'roll', 'spin', 'backflip', 'slam'][medley % 5]);
      };
      const was = {};
      S.pupil = (_, dt, id) => {
        const key = id || S.T.id;
        if (was.key !== key || was.lesson !== S.k) Object.assign(was, { key, lesson: S.k, t: id ? 0.5 : 0 });
        if (!id && was.t === 0) S.spawn();
        const list = a.tricks.parseDemo(a.tricks.trickById[key].demo), end = id ? 2.3 : list.reduce((m, q) => Math.max(m, q.from + 1, q.to + 0.7), 0);
        const c = a.tricks.demoAt(list, was.t, dt);
        if (id && a.taxi.vf > 24) c.throttle = 0; // the yard is only so long
        was.t += dt;
        if (was.t > end) {
          was.t = 0;
          if (id) was.key = '', medley++;
        }
        return c;
      };
      for (k = 0; k < 60 * 240 && a.state === 'school'; k++) a.update(1 / 60);
      const n = Object.keys(S.done).length;
      console.log(`${n} lessons passed in ${Math.round(k / 60)} s`);
      return n === 16;
    }),
  'landmark zones and pick-up spots are clear': (p) =>
    p.evaluate(() => {
      const a = __ff, bad = [];
      const marks = new Set(a.landmarks);
      for (const l of marks) if (!a.world.isFree(l.zone.x, l.zone.z, 2.4)) bad.push(l.name);
      for (const s of a.customers.spots) if (!a.world.isFree(s.cx, s.cz, 2.4)) bad.push(`spot ${s.cx | 0},${s.cz | 0}`);
      console.log(`${marks.size} landmarks, ${a.customers.spots.length} spots, blocked: ${bad.join(' ') || 'none'}`);
      return marks.size === 20 && !bad.length;
    }),
  'music renders at a sane level': (p) =>
    p.evaluate(async () => {
      __ff.renderer.setAnimationLoop(null);
      __ff.audio.start();
      const out = [];
      for (let i = 0; i < 4; i++) {
        await __ff.audio.playTrack(i);
        const b = await __ff.audio.buffers[i], d = b.getChannelData(0);
        let pk = 0, e = 0;
        for (const v of d) {
          pk = Math.max(pk, Math.abs(v));
          e += v * v;
        }
        out.push([b.duration, pk, Math.sqrt(e / d.length)]);
      }
      console.log(out.map((o) => o.map((v) => v.toFixed(2)).join('/')).join('  '));
      return out.every(([d, pk, r]) => d > 8 && pk < 1.6 && r > 0.05 && r < 0.45);
    }),
};

let failed = 0;
const only = process.argv[2];
const run = async ([name, part]) => {
  const p = await browser.newPage({ viewport: { width: 320, height: 180 } });
  const notes = [], errors = [];
  p.on('console', (m) => (m.type() === 'error' ? errors : m.type() === 'log' ? notes : []).push(m.text()));
  p.on('pageerror', (e) => errors.push(e.message));
  let ok = false;
  try {
    await p.goto('file://' + file);
    await p.waitForFunction(() => window.__ff?.lastT && !document.getElementById('boot'), null, { timeout: 60000 });
    ok = await part(p);
  } catch (e) {
    errors.push(e.message);
  }
  const pass = ok && !errors.length;
  if (!pass) failed++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${notes.join('; ')}${errors.map((e) => '\n      ' + e).join('')}`);
};
await Promise.all(Object.entries(parts).filter(([n]) => !only || n.includes(only)).map(run));
await browser.close();
process.exit(failed ? 1 : 0);
