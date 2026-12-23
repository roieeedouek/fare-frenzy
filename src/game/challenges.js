// Stunt Pier: six bite-size trials on platforms out at sea.
import * as THREE from 'three';
import { Builder } from '../world/builder.js';
import { kicker } from '../world/city.js';
import { makeRng, store } from '../core/util.js';

const Y = 14;
export const ARENA_Y = Y;
export const TRIALS = [
  { id: 'jump', name: 'Moon Shot', goal: 'Fly at least 75 m off the big ramp', time: 25, tip: 'Dash just before the lip.' },
  { id: 'pins', name: 'Ten Pin Taxi', goal: 'Knock down all ten giant pins', time: 25, tip: 'Three passes beats one perfect hit.' },
  { id: 'pop', name: 'Pop Quiz', goal: 'Burst all 16 balloons', time: 50, tip: 'Some float high. Hop into them.' },
  { id: 'drift', name: 'Slide School', goal: 'Drift 300 m in total', time: 40, tip: 'Hold drift and keep the gas down.' },
  { id: 'rope', name: 'High Wire', goal: 'Reach the gold ring without falling', time: 45, tip: 'Slow is smooth. Smooth is dry.' },
  { id: 'hop', name: 'Skip Stones', goal: 'Hop the platforms to the gold ring', time: 40, tip: 'Hop at the edge, dash in the air.' },
];
export const OX = (k) => 3200 + k * 700;
/** The school yard sits after the six trials. */
export const SCHOOL_K = 6;

export function buildArenas(ctx) {
  const { b, world } = ctx;
  const deck = (x0, z0, x1, z1, y, color = '#fff', mat = 'concrete') => {
    // axis-aligned slab; decks run along z
    world.addDeck((x0 + x1) / 2, z0, y, (x0 + x1) / 2, z1, y, (x1 - x0) / 2, { tag: 'arena' });
    b.at().box('flat', x0, y - 1.6, z0, x1, y - 0.02, z1, '#ff5a3c', { bottom: '#b3231b', noTop: true, under: true });
    b.quad(mat, [x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], color, [0, 0, (x1 - x0) / 8, 0, (x1 - x0) / 8, (z1 - z0) / 8, 0, (z1 - z0) / 8]);
    for (const [px, pz] of [[x0 + 1, z0 + 1], [x1 - 1, z0 + 1], [x1 - 1, z1 - 1], [x0 + 1, z1 - 1]]) b.cyl('flat', px, -9, pz, 0.7, y - 1.5, '#fff3dc', 8, 0.7, { open: true });
  };
  const rail = (x0, z0, x1, z1, y) => {
    world.addSolid(x0, z0, x1, z1, y - 1, y + 1.1, 'rail').noTop = true;
    b.at().box('checker', x0, y, z0, x1, y + 1, z1, '#fff');
  };
  const fence = (x0, z0, x1, z1, y) => {
    rail(x0, z0, x1, z0 + 0.6, y);
    rail(x0, z1 - 0.6, x1, z1, y);
    rail(x0, z0, x0 + 0.6, z1, y);
    rail(x1 - 0.6, z0, x1, z1, y);
  };
  // 0: ski-jump, kicker, long landing deck
  {
    const x = OX(0);
    deck(x - 9, -200, x + 9, -170, Y + 26, '#ffe7b0');
    world.addDeck(x, -170, Y + 26, x, -90, Y, 9, { tag: 'arena' });
    b.at().quad('chevron', [x - 9, Y, -90], [x + 9, Y, -90], [x + 9, Y + 26, -170], [x - 9, Y + 26, -170], '#fff', [1, 9, 0, 9, 0, 0, 1, 0]);
    b.quad('flat2', [x - 9, Y - 1.5, -90], [x + 9, Y - 1.5, -90], [x + 9, Y + 24.5, -170], [x - 9, Y + 24.5, -170], '#b3231b');
    deck(x - 9, -90, x + 9, -34, Y, '#dfe3ea');
    kicker({ b, world }, x, -48, 0, 14, 12, 4.6, Y);
    deck(x - 16, 18, x + 16, 210, Y - 3, '#8fd36a', 'grass');
    for (let k = 0; k < 7; k++) {
      const z = -34 + 45 + k * 15;
      if (z < 20) continue;
      b.at().box('flat', x - 16, Y - 2.98, z - 0.25, x + 16, Y - 2.95, z + 0.25, k === 2 ? '#ffc400' : '#fff');
    }
  }
  // 1: bowling lane
  {
    const x = OX(1);
    deck(x - 13, -90, x + 13, 70, Y, '#f0c078', 'plank');
    rail(x - 13, -90, x - 12.4, 70, Y);
    rail(x + 12.4, -90, x + 13, 70, Y);
    rail(x - 13, 69.4, x + 13, 70, Y);
    rail(x - 13, -90, x + 13, -89.4, Y);
  }
  // 2 + 3: open lots
  for (const k of [2, 3]) {
    const x = OX(k);
    deck(x - 48, -48, x + 48, 48, Y, k === 2 ? '#bfe9f5' : '#a7abb8');
    fence(x - 48, -48, x + 48, 48, Y);
    if (k === 2) {
      kicker({ b, world }, x - 14, 0, Math.PI / 2, 10, 6, 2.6, Y);
      kicker({ b, world }, x + 26, 18, Math.PI, 10, 6, 2.6, Y);
    } else {
      for (const [px, pz] of [[-20, 0], [20, 0]]) {
        b.at(x + px, Y, pz).cyl('checker', 0, 0, 0, 3.4, 1.4, '#fff', 20);
        b.at();
        world.addSolid(x + px - 2.6, pz - 2.6, x + px + 2.6, pz + 2.6, Y - 1, Y + 1.4, 'post').noTop = true;
      }
    }
  }
  // 4: high wire
  {
    const x = OX(4);
    const beams = [
      [x - 8, -90, x + 8, -74], [x - 2.4, -74, x + 2.4, -34], [x - 6, -34, x + 6, -22], [x + 2, -28, x + 36, -23.4], [x + 30, -34, x + 42, -22], [x + 34, -22, x + 38.2, 26], [x + 30, 26, x + 42, 38],
      [x - 6, 30, x + 30, 34], [x - 18, 26, x - 6, 38], [x - 14, 38, x - 10.2, 76], [x - 22, 76, x - 2, 92],
    ];
    beams.forEach((q, i) => deck(q[0], q[1], q[2], q[3], Y, i % 2 ? '#ffd66b' : '#ff9fc0'));
  }
  // 6: the stunt school's yard, painted like a playground
  {
    const x = OX(SCHOOL_K), W = 62, H = 152;
    deck(x - W, -H, x + W, H, Y, '#4a4f73');
    fence(x - W, -H, x + W, H, Y);
    const p = [], ring = (cx, cz, r0, r1, col, up) => {
      const n = Math.max(20, Math.round(r1 * 2.4));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 6.2832, c = ((k + 1) / n) * 6.2832, q = (r, t) => [x + cx + Math.cos(t) * r, Y + up, cz + Math.sin(t) * r];
        b.at().quad('flat2', q(r1, c), q(r1, a), q(r0, a), q(r0, c), col);
      }
    };
    const bar = (x0, z0, x1, z1, col, up = 0.05) => b.at().quad('flat2', [x + x0, Y + up, z1], [x + x1, Y + up, z1], [x + x1, Y + up, z0], [x + x0, Y + up, z0], col);
    for (let k = 0; k < 6; k++) ring(4, 0, 20 - k * 3.4, 23.4 - k * 3.4, ['#ff4f6d', '#ffb01f', '#ffe45c', '#2fd6a3', '#2fa8ff', '#8d5bff'][k], 0.05);
    ring(4, 0, 0, 3, '#fff4dc', 0.05);
    for (const s of [-1, 1]) ring(4, s * 100, 34.6, 37.4, '#ffe45c', 0.05);
    for (const s of [-1, 1]) bar(4 + s * 36 - 1.4, -100, 4 + s * 36 + 1.4, 100, '#ffe45c');
    for (let k = 0; k < 12; k++) bar(-1.2, -146 + k * 9, 1.2, -141 + k * 9, k % 2 ? '#ff4f6d' : '#fff4dc', 0.09);
    for (const [cx, cz, r, c, d] of [[-46, 60, 9, '#ff4f6d', '#ffb01f'], [52, -130, 7, '#2fd6a3', '#fff4dc'], [-48, -40, 7, '#2fa8ff', '#ffe45c'], [50, 128, 10, '#8d5bff', '#ff9fd0']]) {
      ring(cx, cz, r * 0.62, r, c, 0.09);
      ring(cx, cz, 0, r * 0.4, d, 0.09);
    }
    kicker({ b, world }, x - 18, 32, 0, 14, 10, 4.4, Y);
    kicker({ b, world }, x + 24, -30, Math.PI, 14, 10, 4.4, Y);
    kicker({ b, world }, x - 46, 108, Math.PI, 10, 8, 2.8, Y);
    for (const [px, pz] of [[-60, -150], [60, -150], [-60, 150], [60, 150]]) {
      for (let k = 0; k < 5; k++) b.at(x + px, 0, pz).cyl('flat', 0, Y + k * 3, 0, 1.1, Y + k * 3 + 3, k % 2 ? '#fff4dc' : '#ff4f6d', 12, 1.1, { open: true });
      b.sphere('flat', 0, Y + 16.4, 0, 2, '#ffe45c', 14, 9);
      b.at();
    }
  }
  // 5: skipping stones
  {
    const x = OX(5);
    const pads = [[0, -100, 9, 44], [0, -38, 8, 18], [6, -6, 7.5, 16], [-3, 26, 7.5, 16], [3, 60, 7, 16], [0, 98, 9, 26]];
    pads.forEach(([dx, z, hw, len], i) => deck(x + dx - hw, z, x + dx + hw, z + len, Y - i * 0.6, ['#a7e3ff', '#ffd66b', '#ff9fc0', '#a8e88f'][i % 4]));
  }
}

const START = [
  [0, -192, 0, Y + 26], [0, -82, 0, Y], [-38, -38, 0.78, Y], [-38, -38, 0.78, Y], [0, -86, 0, Y], [0, -94, 0, Y],
];

export class Trials {
  constructor(g) {
    this.g = g;
    this.objs = [];
    const pb = new Builder(false);
    pb.lathe('m', 0, 0, [[0.7, 0], [1.05, 1.2], [1.1, 2.1], [0.75, 3.4], [0.5, 4], [0.52, 4.4], [0.72, 5], [0.66, 5.6], [0, 6]], 14, ['#fff', '#fff', '#fff', '#fff', '#ff3b2a', '#fff', '#fff', '#fff']);
    this.pinGeo = pb.single();
    const bb = new Builder(false);
    bb.sphere('m', 0, 0, 0, 1.25, '#ffffff', 14, 9, 1.15);
    bb.beam('m', [0, -1.4, 0], [0, -3.2, 0], 0.03, '#ffffff');
    this.balGeo = bb.single();
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.done = store.get('trials', {});
  }
  start(k) {
    const { taxi, scene, hud } = this.g;
    this.clear();
    this.k = k;
    this.T = TRIALS[k];
    this.ox = OX(k);
    this.running = true;
    this.over = false;
    this.clock = this.T.time;
    this.progress = 0;
    this.target = { jump: 75, pins: 10, pop: 16, drift: 300, rope: 1, hop: 1 }[this.T.id];
    this.used = false;
    this.spawn();
    if (this.T.id === 'pins') {
      for (let r = 0, n = 0; r < 4; r++)
        for (let i = 0; i <= r; i++, n++) this.obj(this.pinGeo, (i - r / 2) * 4.2, Y, 28 + r * 4, { pin: true, vx: 0, vy: 0, vz: 0, a: 0, w: 0, ax: 1, az: 0 });
    }
    if (this.T.id === 'pop') {
      const rng = makeRng(12), cols = ['#ff4b33', '#ffc400', '#19b5fe', '#ff5dae', '#36c46b'];
      for (let i = 0; i < 16; i++) {
        const high = i % 4 === 3;
        const a = (i / 16) * 6.283, r = 16 + rng() * 24;
        const o = this.obj(this.balGeo, Math.cos(a) * r, Y + (high ? 4.1 : 1.6), Math.sin(a) * r, { balloon: true, color: cols[i % 5] });
        o.mesh.material = this.mat.clone();
        o.mesh.material.color.set(cols[i % 5]);
      }
    }
    if (this.T.id === 'rope' || this.T.id === 'hop') {
      const rope = this.T.id === 'rope';
      const m = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.4, 10, 30), new THREE.MeshBasicMaterial({ color: 0xffc400 }));
      const x = rope ? -12 : 0, z = rope ? 85 : 114, y = Y + 3.2 - (rope ? 0 : 3);
      m.position.set(this.ox + x, y, z);
      scene.add(m);
      this.objs.push({ mesh: m, x: this.ox + x, y, z, ring: true });
    }
    hud.trial(this);
  }
  obj(geo, x, y, z, extra) {
    const m = new THREE.Mesh(geo, this.mat);
    m.castShadow = true;
    const o = { mesh: m, x: this.ox + x, y, z, ...extra };
    m.position.set(o.x, y, z);
    this.g.scene.add(m);
    this.objs.push(o);
    return o;
  }
  spawn() {
    const s = START[this.k];
    this.g.taxi.reset(this.ox + s[0], s[1], s[2], s[3]);
    this.g.taxi.free = true;
    this.g.snapCamera?.();
  }
  clear() {
    for (const o of this.objs) this.g.scene.remove(o.mesh);
    this.objs.length = 0;
    this.running = false;
  }
  event(type, d) {
    if (!this.running) return;
    if (type === 'driftEnd' && this.T.id === 'drift') this.progress += d.dist;
    if (type === 'land' && this.T.id === 'jump' && this.g.taxi.pos.z > 15) {
      this.progress = Math.max(this.progress, d.dist);
      this.landed = 1.2;
    }
  }
  update(dt, input) {
    if (!this.running) return;
    const { taxi, fx, audio, hud } = this.g;
    if (!this.used) {
      if (Math.abs(taxi.speed) > 1) this.used = true;
      else {
        hud.trial(this);
        return;
      }
    }
    const was = this.clock;
    this.clock -= dt;
    if (this.clock < 6 && Math.ceil(this.clock) < Math.ceil(was)) audio.beep(false);
    // splashdown: back to the start, clock keeps running
    if (taxi.pos.y < -0.5) {
      fx.splash(taxi.pos.x, taxi.pos.z, 1.4);
      audio.splash();
      hud.pop('SPLASH!', '#19b5fe');
      this.spawn();
      if (this.T.id === 'jump') this.progress = 0;
    }
    for (const o of this.objs) {
      const dx = o.x - taxi.pos.x, dy = o.y - taxi.pos.y, dz = o.z - taxi.pos.z, d = Math.hypot(dx, dz);
      if (o.pin) {
        if (!o.hit && d < 2.4 && Math.abs(dy) < 5) this.topple(o, taxi.vel.x, taxi.vel.z);
        if (o.hit) {
          o.vy -= 26 * dt;
          o.x += o.vx * dt;
          o.y = Math.max(Math.abs(o.x - this.ox) < 13 && o.z < 70 ? Y : -80, o.y + o.vy * dt);
          if (o.y === Y) {
            o.vy = 0;
            o.vx *= Math.exp(-1.6 * dt);
            o.vz *= Math.exp(-1.6 * dt);
          }
          o.z += o.vz * dt;
          o.a = Math.min(1.45, o.a + 5 * dt);
          for (const q of this.objs) if (q.pin && !q.hit && Math.hypot(q.x - o.x, q.z - o.z) < 2.1 && Math.hypot(o.vx, o.vz) > 3) this.topple(q, o.vx * 0.85, o.vz * 0.85);
          o.mesh.position.set(o.x, o.y + (o.a > 0.7 ? 0.8 : 0), o.z);
          o.mesh.quaternion.setFromAxisAngle(new THREE.Vector3(o.ax, 0, o.az), o.a);
        }
      } else if (o.balloon && !o.gone) {
        o.mesh.position.y = o.y + Math.sin(this.clock * 2 + o.x) * 0.2;
        if (d < 2.6 && o.y - taxi.pos.y < 2.9 && o.y - taxi.pos.y > -1.8) {
          o.gone = true;
          o.mesh.visible = false;
          this.progress++;
          audio.smash();
          audio.coin(this.progress);
          fx.burst(o.x, o.y, o.z, 24, [o.color, '#ffffff'], 7, 0.3);
        }
      } else if (o.ring) {
        o.mesh.rotation.y += dt * 1.5;
        if (d < 4 && Math.abs(dy) < 6) this.progress = 1;
      }
    }
    const live = this.T.id === 'drift' && taxi.drifting ? this.progress + taxi.driftDist : this.progress;
    this.live = live;
    hud.trial(this);
    if (live >= this.target) return this.end(true);
    if (this.T.id === 'jump' && this.landed && (this.landed -= dt) <= 0) {
      this.landed = 0;
      hud.pop(`${Math.round(this.progress)} m. NEED 75`, '#ff8a1f');
      this.spawn();
      this.progress = 0;
    }
    if (this.clock <= 0) this.end(false);
  }
  topple(o, vx, vz) {
    const l = Math.hypot(vx, vz) || 1;
    Object.assign(o, { hit: true, vx: vx * 0.75 + (Math.random() - 0.5) * 6, vz: vz * 0.75 + (Math.random() - 0.5) * 6, vy: 5, ax: vz / l, az: -vx / l });
    this.progress++;
    this.g.audio.smash();
    this.g.fx.sparks(o.x, o.y + 2, o.z, 8, '#ffffff', 6);
  }
  end(ok) {
    this.running = false;
    this.over = true;
    this.ok = ok;
    if (ok) {
      const left = Math.max(0, this.clock);
      const best = this.done[this.T.id];
      this.record = best === undefined || left > best;
      if (this.record) this.done[this.T.id] = left;
      store.set('trials', this.done);
    }
    this.g.onTrialOver?.(this);
  }
}
