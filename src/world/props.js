// Instanced street furniture. Everything here except big trees can be smashed.
import * as THREE from 'three';
import { Builder } from './builder.js';
import { terrain } from './layout.js';
import { makeRng } from '../core/util.js';
import { addLamps } from '../entities/models.js';

const wood = '#a8703c', steel = '#5b6470';
// name: [build(b), radius, opts]. `tint` parts use white and take the instance colour.
const DEFS = {
  palm: {
    r: 0.45, solid: false, heavy: 1, build(b) {
      let px = 0, py = 0;
      for (let k = 0; k < 6; k++) {
        const nx = Math.pow((k + 1) / 6, 1.7) * 1.3, ny = (k + 1) * 1.35;
        b.beam('m', [px, py, 0], [nx, ny + 0.05, 0], 0.2 - k * 0.016, k % 2 ? '#b98a58' : '#a67747');
        px = nx;
        py = ny;
      }
      for (let k = 0; k < 11; k++) {
        const a = (k / 11) * 6.283, c = Math.cos(a), s = Math.sin(a);
        const P = (r, y, w) => [[px + c * r - s * w, py + y, s * r + c * w], [px + c * r + s * w, py + y, s * r - c * w]];
        const o = k % 2 ? 0 : 0.35;
        const rings = [P(0.1, 0.1, 0.14), P(1.2, 0.85 + o, 0.5), P(2.5, 0.75 + o, 0.55), P(3.6, -0.05 + o, 0.36), P(4.3, -1.1 + o, 0.04)];
        const cols = ['#3fae46', '#58c945', '#74dd4e', '#93ea5c'];
        for (let q = 0; q < 4; q++) b.quad('m', rings[q][0], rings[q][1], rings[q + 1][1], rings[q + 1][0], cols[q]);
      }
      for (let k = 0; k < 3; k++) b.sphere('m', px + Math.cos(k * 2.1) * 0.35, py - 0.1, Math.sin(k * 2.1) * 0.35, 0.22, '#7a4d22', 5, 3);
    },
  },
  tree: {
    r: 0.6, heavy: 1, build(b) {
      b.cyl('m', 0, 0, 0, 0.26, 2.3, '#8a5a34', 7, 0.18);
      for (const [x, y, z, r, c] of [[0, 3.6, 0, 1.75, '#58b43c'], [0.95, 3.1, 0.4, 1.15, '#4aa336'], [-0.9, 3.2, -0.3, 1.2, '#4aa336'], [0.1, 4.7, -0.2, 1.15, '#74cc48'], [-0.2, 3.1, 1, 1, '#63be40']]) b.sphere('m', x, y, z, r, c, 7, 4, 0.88);
    },
  },
  blossom: {
    r: 0.6, heavy: 1, build(b) {
      b.cyl('m', 0, 0, 0, 0.24, 2.2, '#6e4a3a', 7, 0.16);
      for (const [x, y, z, r, c] of [[0, 3.5, 0, 1.7, '#ff9fc6'], [1, 3, 0.3, 1.1, '#ff86b6'], [-0.9, 3.1, -0.4, 1.2, '#ff86b6'], [0, 4.5, 0, 1.1, '#ffc1da']]) b.sphere('m', x, y, z, r, c, 7, 4, 0.85);
    },
  },
  pine: {
    r: 0.6, heavy: 1, build(b) {
      b.cyl('m', 0, 0, 0, 0.24, 1.4, '#7a5030', 7, 0.2);
      b.lathe('m', 0, 0, [[1.9, 1.2], [0.5, 3.4], [1.5, 3.2], [0.4, 5], [1.1, 4.8], [0, 7.2]], 8, ['#2f8a4a', '#256f3c', '#379a52', '#2b7d44', '#45ad5e']);
    },
  },
  lamp: {
    r: 0.2, build(b) {
      b.cyl('m', 0, 0, 0, 0.2, 0.6, '#3a4552', 8, 0.14);
      b.cyl('m', 0, 0.6, 0, 0.09, 6.4, '#4a5665', 7, 0.07);
      b.beam('m', [0, 6.3, 0], [0, 6.7, 1.9], 0.07, '#4a5665');
      b.box('m', -0.2, 6.55, 1.5, 0.2, 6.78, 2.4, '#3a4552');
      b.box('m', -0.15, 6.5, 1.55, 0.15, 6.56, 2.35, '#fff6cf', { under: true });
    },
  },
  hydrant: {
    r: 0.3, build(b) {
      b.lathe('m', 0, 0, [[0.26, 0], [0.26, 0.1], [0.18, 0.1], [0.18, 0.62], [0.24, 0.62], [0.2, 0.8], [0, 0.95]], 10, '#ff3b2a');
      b.box('m', -0.32, 0.4, -0.08, 0.32, 0.56, 0.08, '#ffc400');
    },
  },
  mailbox: {
    r: 0.45, build(b) {
      for (const [x, z] of [[-0.3, -0.25], [0.3, -0.25], [0.3, 0.25], [-0.3, 0.25]]) b.box('m', x - 0.05, 0, z - 0.05, x + 0.05, 0.4, z + 0.05, '#143a7a');
      b.box('m', -0.38, 0.35, -0.32, 0.38, 1.1, 0.32, '#2360c4');
      b.sphere('m', 0, 1.1, 0, 0.38, '#2f73de', 10, 4, 0.7, 0);
      b.box('m', -0.25, 0.98, 0.31, 0.25, 1.06, 0.34, '#0b1f45');
    },
  },
  trash: {
    r: 0.35, build(b) {
      b.cyl('m', 0, 0, 0, 0.28, 0.9, '#3d8f57', 10, 0.36);
      b.cyl('m', 0, 0.9, 0, 0.4, 1.05, '#2c6b40', 10, 0.2);
    },
  },
  meter: {
    r: 0.15, build(b) {
      b.cyl('m', 0, 0, 0, 0.05, 1.05, steel, 6);
      b.box('m', -0.13, 1.05, -0.09, 0.13, 1.35, 0.09, '#8a95a3');
      b.sphere('m', 0, 1.35, 0, 0.13, '#a9b4c1', 8, 3, 1, 0);
    },
  },
  bench: {
    r: 0.8, build(b) {
      for (const s of [-0.7, 0.7]) b.box('m', s - 0.05, 0, -0.25, s + 0.05, 0.45, 0.25, '#333b45');
      for (const z of [-0.2, 0, 0.2]) b.box('m', -0.9, 0.45, z - 0.08, 0.9, 0.52, z + 0.08, wood);
      for (const y of [0.65, 0.88]) b.box('m', -0.9, y, -0.32, 0.9, y + 0.15, -0.27, wood);
    },
  },
  news: {
    r: 0.35, tint: true, build(b) {
      b.box('m', -0.28, 0, -0.22, 0.28, 0.25, 0.22, '#444');
      b.box('m', -0.32, 0.25, -0.26, 0.32, 1.15, 0.26, '#ffffff');
      b.box('m', -0.24, 0.6, 0.25, 0.24, 1.02, 0.28, '#26303a');
    },
  },
  cafe: {
    r: 0.9, tint: true, build(b) {
      b.cyl('m', 0, 0, 0, 0.05, 2.3, '#dddddd', 6);
      b.cyl('m', 0, 0.72, 0, 0.55, 0.78, '#f4f4f4', 12);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * 6.283, c = ((k + 1) / 8) * 6.283;
        b.tri('m', [Math.sin(a) * 1.3, 2, Math.cos(a) * 1.3], [Math.sin(c) * 1.3, 2, Math.cos(c) * 1.3], [0, 2.55, 0], k % 2 ? '#ffffff' : '#b9b9b9');
      }
      for (const s of [-1, 1]) {
        b.box('m', s * 0.85 - 0.2, 0.4, -0.2, s * 0.85 + 0.2, 0.46, 0.2, '#cccccc');
        b.box('m', s * 1.03 - 0.03, 0, -0.2, s * 1.03 + 0.03, 0.9, 0.2, '#cccccc');
      }
    },
  },
  umbrella: {
    r: 0.3, tint: true, build(b) {
      b.beam('m', [0, 0, 0], [0.3, 2.2, 0], 0.04, '#eeeeee');
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * 6.283, c = ((k + 1) / 10) * 6.283;
        b.tri('m', [0.2 + Math.sin(a) * 1.5, 1.8 + Math.sin(a) * -0.2, Math.cos(a) * 1.5], [0.2 + Math.sin(c) * 1.5, 1.8 + Math.sin(c) * -0.2, Math.cos(c) * 1.5], [0.32, 2.5, 0], k % 2 ? '#ffffff' : '#c4c4c4');
      }
    },
  },
  lounger: {
    r: 0.7, tint: true, build(b) {
      b.box('m', -0.35, 0.25, -0.9, 0.35, 0.33, 0.4, '#ffffff');
      b.quad('m', [0.35, 0.33, 0.4], [0.35, 0.8, 1.05], [-0.35, 0.8, 1.05], [-0.35, 0.33, 0.4], '#ffffff');
      for (const [x, z] of [[-0.3, -0.8], [0.3, -0.8], [0.3, 0.4], [-0.3, 0.4]]) b.box('m', x - 0.04, 0, z - 0.04, x + 0.04, 0.25, z + 0.04, '#dddddd');
    },
  },
  ball: { r: 0.4, tint: true, build(b) { b.lathe('m', 0, 0, [[0, 0], [0.3, 0.12], [0.42, 0.42], [0.3, 0.72], [0, 0.84]], 10, ['#ffffff', '#c4c4c4']); } },
  cone: {
    r: 0.3, build(b) {
      b.box('m', -0.24, 0, -0.24, 0.24, 0.06, 0.24, '#e85a1a');
      b.lathe('m', 0, 0, [[0.19, 0.06], [0.14, 0.3], [0.1, 0.48], [0.04, 0.75], [0, 0.75]], 9, ['#ff6a1f', '#ffffff', '#ff6a1f']);
    },
  },
  barrier: {
    r: 0.9, build(b) {
      for (const s of [-0.8, 0.8]) b.box('m', s - 0.05, 0, -0.25, s + 0.05, 1, 0.25, '#f4f4f4');
      for (let k = 0; k < 6; k++) b.box('m', -1 + k / 3, 0.65, -0.05, -1 + (k + 1) / 3, 1, 0.05, k % 2 ? '#ffffff' : '#ff4b1f');
    },
  },
  boxes: {
    r: 0.8, build(b) {
      b.box('m', -0.7, 0, -0.4, 0.1, 0.7, 0.4, '#c99a5e', { top: '#dcb07a' });
      b.box('m', 0.15, 0, -0.3, 0.75, 0.55, 0.35, '#bd8c50', { top: '#d3a56b' });
      b.box('m', -0.4, 0.7, -0.3, 0.2, 1.25, 0.3, '#d1a469', { top: '#e2bb88' });
    },
  },
  dumpster: { r: 1.1, build(b) { b.box('m', -1.2, 0.15, -0.7, 1.2, 1.3, 0.7, '#3b8f7f', { bottom: '#2a6a5e' }); b.box('m', -1.25, 1.3, -0.75, 1.25, 1.42, 0.75, '#23453f'); } },
};

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

export class Props {
  constructor(world) {
    this.world = world;
    this.lists = {};
    this.flying = [];
    this.rng = makeRng(99);
    this.onBreak = null;
  }
  add(type, x, z, { yaw = 0, s = 1, tint = '#ffffff', y } = {}) {
    const def = DEFS[type];
    const p = { type, x, z, y: y ?? terrain(x, z) + 0.12, yaw, s, tint, r: def.r * s, heavy: def.heavy, home: null, state: 0 };
    if (y === undefined && type !== 'cone' && type !== 'barrier') {
      // skip anything that ended up inside a building
      if (!this.world.isFree(x, z, Math.min(0.5, def.r))) return null;
    }
    (this.lists[type] ||= []).push(p);
    this.world.addProp(p);
    return p;
  }
  build(scene, tall) {
    this.meshes = {};
    const mat = addLamps(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    for (const [type, list] of Object.entries(this.lists)) {
      const b = new Builder(false);
      DEFS[type].build(b);
      // Split by map region so off-screen props are culled.
      const groups = new Map();
      for (const p of list) {
        const k = `${Math.floor(p.x / 240)}|${Math.floor(p.z / 240)}`;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(p);
      }
      const geo = b.single();
      for (const g of groups.values()) {
        const m = new THREE.InstancedMesh(geo, mat, g.length);
        m.castShadow = true;
        m.receiveShadow = false;
        g.forEach((p, i) => {
          p.mesh = m;
          p.index = i;
          this.place(p);
          if (DEFS[type].tint) m.setColorAt(i, _c.set(p.tint));
        });
        m.computeBoundingSphere();
        m.boundingSphere.radius += 30;
        scene.add(m);
      }
    }
  }
  place(p, rx = 0, rz = 0) {
    _e.set(rx, p.yaw, rz);
    _m.compose(_p.set(p.x, p.y, p.z), _q.setFromEuler(_e), _s.setScalar(p.s));
    p.mesh.setMatrixAt(p.index, _m);
    p.mesh.instanceMatrix.needsUpdate = true;
  }
  /** Knock a prop flying with the given horizontal velocity. */
  smash(p, vx, vz) {
    if (p.state) return;
    p.state = 1;
    p.home = { x: p.x, y: p.y, z: p.z, yaw: p.yaw };
    const k = p.heavy ? 0.35 : 0.85;
    const f = { p, x: p.x, y: p.y, z: p.z, vx: vx * k + (Math.random() - 0.5) * 5, vz: vz * k + (Math.random() - 0.5) * 5, vy: p.heavy ? 4 : 6 + Math.random() * 6, rx: 0, rz: 0, wx: (Math.random() - 0.5) * 10, wz: (Math.random() - 0.5) * 10, t: 0 };
    if (p.heavy || p.type === 'lamp') {
      // tall things topple in the direction of travel
      const l = Math.hypot(vx, vz) || 1;
      f.topple = { ax: vz / l, az: -vx / l, a: 0, w: 2 };
      f.vx = vx * 0.12;
      f.vz = vz * 0.12;
      f.vy = 1.5;
    }
    this.flying.push(f);
    this.onBreak?.(p);
  }
  update(dt) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt;
      f.vy -= 24 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.z += f.vz * dt;
      const g = terrain(f.x, f.z) + 0.12;
      if (f.y < g) {
        f.y = g;
        f.vy = Math.abs(f.vy) > 3 ? -f.vy * 0.4 : 0;
        f.vx *= 0.7;
        f.vz *= 0.7;
        f.wx *= 0.6;
        f.wz *= 0.6;
      }
      const p = f.p;
      if (f.topple) {
        const T = f.topple;
        T.w += dt * 6;
        T.a = Math.min(Math.PI / 2 - 0.06, T.a + T.w * dt);
        _q.setFromAxisAngle(_p.set(T.ax, 0, T.az), T.a);
        _q.multiply(new THREE.Quaternion().setFromEuler(_e.set(0, p.yaw, 0)));
        _m.compose(_p.set(f.x, f.y + 0.1, f.z), _q, _s.setScalar(p.s * (f.t > 6 ? Math.max(0, 1 - (f.t - 6) * 2) : 1)));
      } else {
        f.rx += f.wx * dt;
        f.rz += f.wz * dt;
        _e.set(f.rx, p.yaw, f.rz);
        _m.compose(_p.set(f.x, f.y + 0.2, f.z), _q.setFromEuler(_e), _s.setScalar(p.s * (f.t > 5 ? Math.max(0, 1 - (f.t - 5) * 2) : 1)));
      }
      p.mesh.setMatrixAt(p.index, _m);
      p.mesh.instanceMatrix.needsUpdate = true;
      if (f.t > 25) {
        // quietly restock once the player has moved on
        const d = this.viewer ? Math.hypot(this.viewer.x - p.home.x, this.viewer.z - p.home.z) : 0;
        if (d > 160) {
          this.restore(p);
          this.flying.splice(i, 1);
        }
      }
    }
  }
  restore(p) {
    Object.assign(p, p.home);
    p.state = 0;
    this.place(p);
  }
  reset() {
    for (const f of this.flying) this.restore(f.p);
    this.flying.length = 0;
  }
}
