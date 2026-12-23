// Sidewalk crowd. They always get out of the way, dramatically.
import * as THREE from 'three';
import { Builder } from '../world/builder.js';
import { edges, along, CURB, ROAD, terrain } from '../world/layout.js';
import { peopleMaterial } from './models.js';

const N = 84;
const TOPS = ['#ff4b33', '#ffc400', '#19b5fe', '#36c46b', '#ff5dae', '#8f6bff', '#ffffff', '#ff8a1f', '#19c3b2'], BOT = ['#2f4a7a', '#3a3f4b', '#d9c08a', '#6b4a3a', '#5c6470'], SK = ['#f3c9a5', '#e8b48c', '#c98a5e', '#a5673f', '#7a4a2c'], HR = ['#2a1a10', '#5a3420', '#c99440', '#1a1a22', '#b5451f', '#dcdce4'];
const _w = {};
/** Where on an edge people may walk: its sidewalks between the junctions. */
const walkway = (e) => (e.dir === 'c' ? [e.mouthA + 8, e.len - e.mouthB - 8] : [CURB, e.len - CURB]);
const pick = (a) => a[(Math.random() * a.length) | 0];
const _root = new THREE.Matrix4(), _m = new THREE.Matrix4(), _l = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();

export class Peds {
  constructor(scene, world) {
    this.world = world;
    const mk = (fn) => {
      const b = new Builder(false);
      fn(b);
      const m = new THREE.InstancedMesh(b.single(), peopleMaterial(), N);
      m.frustumCulled = false;
      m.castShadow = true;
      for (let i = 0; i < N; i++) m.setColorAt(i, _c.set('#fff'));
      scene.add(m);
      return m;
    };
    this.parts = {
      torso: mk((b) => b.lathe('m', 0, 0, [[0.17, 0.78], [0.25, 0.95], [0.25, 1.2], [0.08, 1.4]], 8, '#ffffff', { sz: 0.7 })),
      head: mk((b) => b.sphere('m', 0, 1.62, 0, 0.21, '#ffffff', 9, 6)),
      hair: mk((b) => b.sphere('m', 0, 1.67, -0.03, 0.225, '#ffffff', 9, 4, 1, 0)),
      armL: mk((b) => b.beam('m', [0, 0, 0], [0, -0.52, 0], 0.06, '#ffffff')),
      armR: mk((b) => b.beam('m', [0, 0, 0], [0, -0.52, 0], 0.06, '#ffffff')),
      legL: mk((b) => b.beam('m', [0, 0, 0], [0, -0.78, 0], 0.08, '#ffffff')),
      legR: mk((b) => b.beam('m', [0, 0, 0], [0, -0.78, 0], 0.08, '#ffffff')),
    };
    this.list = Array.from({ length: N }, (_, i) => ({ i, far: true, x: 0, z: 0, y: -99, state: 'walk' }));
    this.excite = 0;
    this.onDive = null;
  }
  place(p, px, pz, near) {
    for (let t = 0; t < 10; t++) {
      const e = pick(edges);
      const [w0, w1] = walkway(e), s = w0 + Math.random() * (w1 - w0);
      const side = Math.random() < 0.5 ? 1 : -1, off = side * (ROAD + 1.8 + Math.random() * (e.dir === 'c' ? 1.2 : 1.7));
      const q = along(e, s, _w), x = q.x - q.dz * off, z = q.z + q.dx * off;
      const d = Math.hypot(x - px, z - pz);
      if (d < near || d > 190) continue;
      Object.assign(p, { e, s, off, w0, w1, dir: Math.random() < 0.5 ? 1 : -1, x, z, y: terrain(x, z) + 0.12, state: 'walk', v: 1.1 + Math.random() * 0.8, ph: Math.random() * 6, t: 0, yaw: 0, tilt: 0, vx: 0, vz: 0, vy: 0, far: false, grow: 0, size: 0.92 + Math.random() * 0.16 });
      const P = this.parts, i = p.i;
      const top = pick(TOPS), bot = pick(BOT), sk = pick(SK);
      P.torso.setColorAt(i, _c.set(top));
      P.armL.setColorAt(i, _c.set(Math.random() < 0.5 ? top : sk));
      P.armR.setColorAt(i, _c);
      P.head.setColorAt(i, _c.set(sk));
      P.hair.setColorAt(i, _c.set(pick(HR)));
      P.legL.setColorAt(i, _c.set(bot));
      P.legR.setColorAt(i, _c);
      for (const k in P) P[k].instanceColor.needsUpdate = true;
      return;
    }
  }
  update(dt, taxi, time) {
    const px = taxi.pos.x, pz = taxi.pos.z, sp = Math.abs(taxi.speed);
    this.excite = Math.max(0, this.excite - dt);
    for (const p of this.list) {
      const d = Math.hypot(p.x - px, p.z - pz);
      if (p.far || d > 210) {
        this.place(p, px, pz, p.far ? 15 : 90);
        if (!p.e) continue;
      }
      p.grow = Math.min(1, p.grow + dt * 3);
      if (p.state === 'walk') {
        p.s += p.dir * p.v * dt;
        if (p.s < p.w0) p.dir = 1;
        if (p.s > p.w1) p.dir = -1;
        const q = along(p.e, p.s, _w), nx = q.x - q.dz * p.off, nz = q.z + q.dx * p.off;
        // ease back onto the path after a dive
        p.x += (nx - p.x) * Math.min(1, dt * 3);
        p.z += (nz - p.z) * Math.min(1, dt * 3);
        p.yaw = Math.atan2(q.dx * p.dir, q.dz * p.dir);
        p.y = terrain(p.x, p.z) + 0.12;
        p.tilt = 0;
        if (d < 26 && sp > 6 && Math.abs(taxi.pos.y - p.y) < 2.5) {
          const dx = p.x - px, dz = p.z - pz;
          const vx = taxi.vel.x / sp, vz = taxi.vel.z / sp;
          const ahead = dx * vx + dz * vz, side = dx * -vz + dz * vx;
          if (ahead > -1 && ahead < 4 + sp * 0.42 && Math.abs(side) < 2.5) {
            const s = side >= 0 ? 1 : -1;
            p.state = 'dive';
            p.t = 0;
            p.vx = -vz * s * 8.5;
            p.vz = vx * s * 8.5;
            p.vy = 5.5;
            p.yaw = Math.atan2(p.vx, p.vz);
            this.onDive?.(p);
          }
        }
      } else if (p.state === 'dive') {
        p.t += dt;
        p.vy -= 18 * dt;
        const q = { x: p.x + p.vx * dt, z: p.z + p.vz * dt };
        this.world.collide(q, 0.3, p.y, { x: 0, z: 0 });
        p.x = q.x;
        p.z = q.z;
        p.y += p.vy * dt;
        const g = terrain(p.x, p.z) + 0.12;
        p.tilt = Math.min(1.45, p.t * 4);
        if (p.y < g) {
          p.y = g;
          p.vy = 0;
          p.vx *= Math.exp(-6 * dt);
          p.vz *= Math.exp(-6 * dt);
        }
        if (p.t > 1.5) {
          p.state = 'rage';
          p.t = 0;
        }
      } else {
        p.t += dt;
        p.tilt = Math.max(0, 1.45 - p.t * 5);
        p.yaw = Math.atan2(px - p.x, pz - p.z);
        if (p.t > 2.4) p.state = 'walk';
      }
      // nobody ever gets touched
      const dx = p.x - px, dz = p.z - pz, dd = Math.hypot(dx, dz);
      if (dd < 2.1 && Math.abs(taxi.pos.y - p.y) < 1.6) {
        p.x = px + (dx / (dd || 1)) * 2.1;
        p.z = pz + (dz / (dd || 1)) * 2.1;
      }
      this.draw(p, time);
    }
    for (const k in this.parts) this.parts[k].instanceMatrix.needsUpdate = true;
  }
  draw(p, time) {
    const { parts: P } = this, i = p.i;
    _e.set(p.tilt, p.yaw, 0);
    _root.compose(_p.set(p.x, p.y + Math.sin(Math.min(p.tilt, 1.5)) * 0.2, p.z), _q.setFromEuler(_e), _s.setScalar(p.size * p.grow));
    P.torso.setMatrixAt(i, _root);
    P.head.setMatrixAt(i, _root);
    P.hair.setMatrixAt(i, _root);
    _s.setScalar(1);
    const w = Math.sin(time * p.v * 5 + p.ph) * 0.7;
    const cheer = this.excite > 0 && p.state === 'walk';
    const limb = (m, x, y, rx, rz) => {
      _e.set(rx, 0, rz);
      _l.compose(_p.set(x, y, 0), _q.setFromEuler(_e), _s);
      m.setMatrixAt(i, _m.multiplyMatrices(_root, _l));
    };
    if (p.state === 'dive') {
      limb(P.armL, 0.28, 1.3, 0, 2.9);
      limb(P.armR, -0.28, 1.3, 0, -2.9);
      limb(P.legL, 0.1, 0.78, 0.4, 0.2);
      limb(P.legR, -0.1, 0.78, -0.2, -0.2);
    } else if (p.state === 'rage' || cheer) {
      const k = Math.sin(time * 16 + p.ph) * 0.4;
      limb(P.armL, 0.28, 1.3, 0, 2.5 + k);
      limb(P.armR, -0.28, 1.3, 0, -2.5 + k);
      limb(P.legL, 0.1, 0.78, cheer ? w * 0.4 : 0, 0);
      limb(P.legR, -0.1, 0.78, cheer ? -w * 0.4 : 0, 0);
    } else {
      limb(P.armL, 0.28, 1.3, -w, 0.1);
      limb(P.armR, -0.28, 1.3, w, -0.1);
      limb(P.legL, 0.1, 0.78, w, 0);
      limb(P.legR, -0.1, 0.78, -w, 0);
    }
  }
  setVisible(v) {
    for (const k in this.parts) this.parts[k].visible = v;
  }
}
