// Party pieces for the skyline: giant rooftop sculptures, and bunting strung across the streets.
import * as L from './layout.js';
import { terrain, edges, DISTRICT, COLS, ROWS, CURB } from './layout.js';
import { makeRng, lerp, clamp } from '../core/util.js';

const INK = '#1b1030';
/** A limb along points, tapering from r0 to r1. */
function tube(b, pts, r0, r1, color, alt) {
  for (let k = 0; k < pts.length - 1; k++) b.beam('flat', pts[k], pts[k + 1], lerp(r0, r1, k / pts.length), alt && k % 2 ? alt : color);
}
const SCULPT = {
  octopus(b) {
    b.sphere('flat', 0, 5.4, 0, 3.1, '#ff4fa0', 18, 11, 1.12);
    for (const s of [-1, 1]) {
      b.sphere('flat', s * 1.25, 5.7, 2.5, 0.95, '#ffffff', 12, 8);
      b.sphere('flat', s * 1.2, 5.75, 3.25, 0.42, INK, 10, 6);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.283 + 0.39, p = [];
      for (let k = 0; k <= 7; k++) {
        const t = k / 7, r = 1.8 + t * 5.2, w = Math.sin(t * 5 + i) * 0.7;
        p.push([Math.cos(a) * r - Math.sin(a) * w, 3.2 * (1 - t) ** 1.6 + 0.35 + (k > 5 ? (k - 5) * 0.8 : 0), Math.sin(a) * r + Math.cos(a) * w]);
      }
      tube(b, p, 0.85, 0.3, '#ff4fa0', '#ff86bd');
    }
  },
  flamingo(b) {
    b.sphere('flat', 0, 7.2, -0.6, 2.4, '#ff5dae', 14, 9, 0.86);
    b.lathe('flat', 0, -3.2, [[0.1, 7.2], [1.3, 7.8], [0.1, 9.6]], 8, '#ff8fc4');
    tube(b, [[0, 7.8, 1.2], [0, 9.4, 2.6], [0, 11.4, 2.8], [0, 13.2, 2], [0, 14.4, 2.2], [0, 14.6, 3]], 0.75, 0.5, '#ff5dae');
    b.sphere('flat', 0, 14.5, 3.2, 0.95, '#ff5dae', 12, 8);
    tube(b, [[0, 14.4, 3.8], [0, 14.1, 4.8], [0, 13.3, 5.2]], 0.42, 0.2, '#fff3dc', INK);
    for (const s of [-1, 1]) b.sphere('flat', s * 0.8, 14.8, 3.5, 0.2, INK, 8, 5);
    b.beam('flat', [0.6, 0, 0], [0.6, 6.4, -0.2], 0.2, '#ff2f7f');
    tube(b, [[-0.6, 6.4, -0.2], [-0.6, 3.6, 1.6], [0.4, 3.2, 0]], 0.2, 0.2, '#ff2f7f');
    b.cyl('flat', 0, 0, 0, 2.2, 0.5, '#19c3b2', 18);
  },
  donut(b) {
    const R = 3.6, r = 1.7;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * 6.283, c = ((i + 1) / 24) * 6.283;
      for (let k = 0; k < 10; k++) {
        const p = (k / 10) * 6.283, q = ((k + 1) / 10) * 6.283;
        const at = (u, v) => [Math.cos(u) * (R + Math.cos(v) * r), 6 + Math.sin(u) * (R + Math.cos(v) * r), Math.sin(v) * r];
        b.quad('flat2', at(a, p), at(c, p), at(c, q), at(a, q), k < 5 ? (k === 4 && i % 3 === 0 ? '#d98f4a' : '#ff6fae') : '#d98f4a');
      }
    }
    const rng = makeRng(9);
    for (let i = 0; i < 34; i++) {
      const a = rng() * 6.283, v = rng.range(0.5, 2.6), x = Math.cos(a) * (R + Math.cos(v) * r), y = 6 + Math.sin(a) * (R + Math.cos(v) * r), t = rng() * 3;
      b.beam('flat', [x - Math.cos(t) * 0.3, y - Math.sin(t) * 0.3, Math.sin(v) * r + 0.08], [x + Math.cos(t) * 0.3, y + Math.sin(t) * 0.3, Math.sin(v) * r + 0.08], 0.11, rng.pick(['#ffe45c', '#19e3ff', '#ffffff', '#5b2bd6']));
    }
    b.box('flat', -1.8, 0, -1.2, 1.8, 1, 1.2, '#5b2bd6');
  },
  pencil(b) {
    const a = [-2.4, 0.4, 0], d = [0.34, 0.94, 0], at = (t) => [a[0] + d[0] * t, a[1] + d[1] * t, 0];
    b.beam('flat', at(0), at(1.6), 1.1, '#ff8fc4');
    b.beam('flat', at(1.6), at(2.6), 1.15, '#dfe5ea');
    b.beam('flat', at(2.6), at(12), 1.1, '#ffc400');
    for (let k = 0; k < 4; k++) b.beam('flat', at(12 + k * 0.75), at(12.75 + k * 0.75), 1.05 - k * 0.27, k > 2 ? INK : '#f3cf9a');
    b.box('flat', -4, 0, -1.6, -0.6, 0.8, 1.6, '#19c3b2');
  },
  duck(b) {
    b.sphere('flat', 0, 2.7, 0, 3.4, '#ffd21f', 18, 10, 0.78);
    b.sphere('flat', 0, 6.6, 1.5, 2.1, '#ffd21f', 16, 10);
    b.lathe('flat', 0, -3.2, [[1.3, 3], [0.7, 4.2], [0, 5]], 8, '#ffd21f');
    b.quad('flat2', [-1.1, 6.2, 3.2], [1.1, 6.2, 3.2], [0.7, 6.0, 5], [-0.7, 6.0, 5], '#ff7a1f');
    b.quad('flat2', [-1.1, 6.7, 3.3], [1.1, 6.7, 3.3], [0.7, 6.1, 5], [-0.7, 6.1, 5], '#ff9a2f');
    // sunglasses, naturally
    b.box('flat', -1.75, 6.95, 2.6, 1.75, 7.25, 3.5, INK);
    for (const s of [-1, 1]) b.box('flat', s * 0.95 - 0.68, 6.45, 2.9, s * 0.95 + 0.68, 7.25, 3.6, '#ff2fa8');
  },
  cassette(b) {
    b.box('flat', -4.6, 0.6, -0.7, 4.6, 6.6, 0.7, '#19c3b2', { bottom: '#0f8f85' });
    b.box('flat', -3.9, 2.3, 0.7, 3.9, 6, 0.85, '#fff3dc');
    b.box('flat', -3.9, 5, 0.85, 3.9, 5.6, 0.9, '#ff5470');
    b.box('flat', -2.7, 2.9, 0.85, 2.7, 4.5, 0.95, INK);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      const a = i * 1.047;
      b.beam('flat', [s * 1.6, 3.7, 1.05], [s * 1.6 + Math.cos(a) * 0.62, 3.7 + Math.sin(a) * 0.62, 1.05], 0.13, '#ffffff');
    }
    b.box('flat', -2.6, 0.6, 0.7, 2.6, 1.7, 0.95, '#0f8f85');
  },
};
export function rooftops({ b, roofs }) {
  const used = [], kinds = Object.keys(SCULPT);
  let k = 0;
  for (const r of roofs) {
    const need = r.k === 'D' ? 6 : 5.6;
    if (r.r < need || used.some((q) => Math.hypot(q.x - r.x, q.z - r.z) < 105)) continue;
    used.push(r);
    const s = clamp(r.r / 6.5, 0.85, r.k === 'D' ? 1.7 : 1.15);
    // sculptures are drawn at natural size through a scaling frame
    const at = b.at(r.x, r.y, r.z, r.yaw), world = at.world;
    b.world = (x, y, z) => world.call(b, x * s, y * s, z * s);
    SCULPT[kinds[k++ % kinds.length]](b);
    delete b.world;
    b.at();
  }

}

const FLAGS = ['#ff3b5c', '#ffd21f', '#19c3e0', '#39d36b', '#ff4fb0', '#8f5bff', '#fff3dc'];
/** Zigzags of little flags between the lamp posts of shopping streets. */
export function bunting({ b }) {
  const rng = makeRng(77);
  for (const e of edges) {
    if (e.dir === 'c' || e.flyover || !rng.chance(0.42)) continue;
    const blk = DISTRICT[Math.min(e.a.j, ROWS - 2)][Math.min(e.a.i, COLS - 2)];
    if (!'BCVR'.includes(blk)) continue;
    const along = e.dir === 'x', n = 3 + rng.int(0, 2), gap = 15, t0 = (e.len - (n - 1) * gap) / 2;
    for (let q = 0; q < n; q++) {
      const s0 = q % 2 ? 1 : -1, t = t0 + q * gap, W = CURB - 2.4;
      const pt = (u) => {
        const o = lerp(-W, W, u) * s0, a = t + (u - 0.5) * 7;
        const x = along ? e.a.x + a : e.a.x + o, z = along ? e.a.z + o : e.a.z + a;
        return [x, lerp(e.a.y, e.b.y, a / e.len) + 8.4 - Math.sin(u * Math.PI) * 1.5, z];
      };
      if (L.avenueDist(...[0, 2].map((i) => pt(0)[i])) < L.WALK || L.avenueDist(...[0, 2].map((i) => pt(1)[i])) < L.WALK) continue;
      b.at();
      const N = 14;
      for (let i = 0; i < N; i++) {
        const p = pt(i / N), r = pt((i + 1) / N);
        b.beam('flat', p, r, 0.035, INK);
        const m = [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2 - 1.05, (p[2] + r[2]) / 2], f = (k) => p.map((v, j) => lerp(v, r[j], k));
        b.tri('flat2', f(0.12), f(0.88), m, FLAGS[(i + q * 3) % FLAGS.length]);
      }
      for (const u of [0, 1]) {
        const p = pt(u), g = terrain(p[0], p[2]);
        b.beam('flat', [p[0], g, p[2]], [p[0], p[1] + 0.3, p[2]], 0.08, '#fff3dc');
      }
    }
  }
}
