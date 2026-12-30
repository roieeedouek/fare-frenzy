// Street traffic: lane following, simple junction etiquette, and becoming a pinball
// when the player gets involved.
import * as THREE from 'three';
import { edges, nodes, along, LANE_IN, LANE_OUT, terrain } from '../world/layout.js';
import { trafficTypes, carMaterials } from './models.js';
import { clamp, damp, wrapAngle } from '../core/util.js';

const COLORS = ['#ff4b33', '#2f7fe0', '#ffffff', '#36c46b', '#ff8a1f', '#8f6bff', '#19c3b2', '#ff5dae', '#d9dee4', '#3c4250', '#a8d64a', '#f2e6c8'];
const _p2 = {};
/** Which of four crossing directions a heading belongs to: cars on the same one share a junction. */
const phase = (dx, dz) => ((Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) % 4) + 4) % 4;
const _m = new THREE.Matrix4(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

export class Traffic {
  constructor(scene, world) {
    this.world = world;
    this.types = trafficTypes();
    this.cars = [];
    this.count = 72;
    this.bag = Object.entries(this.types).flatMap(([k, t]) => Array(t.weight).fill(k));
    this.inst = {};
    for (const [k, t] of Object.entries(this.types)) {
      const cap = 40;
      const paint = new THREE.InstancedMesh(t.paint, carMaterials.traffic, cap), trim = new THREE.InstancedMesh(t.trim, carMaterials.trafficTrim, cap);
      paint.setColorAt(0, _c.set('#fff'));
      for (const m of [paint, trim]) {
        m.castShadow = m.receiveShadow = true;
        m.frustumCulled = false;
        m.count = 0;
        scene.add(m);
      }
      this.inst[k] = { paint, trim, cap };
    }
    this.listeners = [];
    this.enabled = true;
  }
  on(fn) {
    this.listeners.push(fn);
  }
  emit(t, d) {
    for (const f of this.listeners) f(t, d);
  }
  clear() {
    this.cars.length = 0;
    for (const n of nodes) n.lock = null;
  }
  /** Make room: take away every car near a point. */
  clearNear(x, z, reach) {
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (Math.hypot(c.x - x, c.z - z) > reach) continue;
      this.release(c);
      this.cars.splice(i, 1);
    }
  }
  /** Lane offset, in metres to the right of the line from node a to node b. */
  laneOf(e, dir, outer) {
    // parked transporters are filed by compass side: +z on 'x' streets, +x on 'z' streets
    const side = e.dir === 'z' ? -dir : dir;
    if (e.flyover) outer = true;
    if (e.parked?.[side]) outer = false;
    return dir * (outer ? LANE_OUT : LANE_IN);
  }
  /** Lane point s metres after the junction the car came from, with its yaw. */
  lanePoint(e, dir, off, s, out) {
    const p = along(e, dir > 0 ? e.inA + s : e.len - e.inB - s, _p2);
    out.x = p.x - p.dz * off;
    out.z = p.z + p.dx * off;
    out.yaw = Math.atan2(p.dx * dir, p.dz * dir);
    return out;
  }
  spawn(px, pz, near, camDir) {
    for (let tries = 0; tries < 14; tries++) {
      const e = edges[(Math.random() * edges.length) | 0];
      const len = e.len - e.inA - e.inB, s = Math.random() * len;
      const at = along(e, e.inA + s, {}), mx = at.x, mz = at.z;
      const d = Math.hypot(mx - px, mz - pz);
      if (d < near || d > 340) continue;
      if (camDir && d < 210 && (mx - px) * camDir.x + (mz - pz) * camDir.z > d * 0.5) continue;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const type = this.bag[(Math.random() * this.bag.length) | 0];
      const T = this.types[type];
      if (e.flyover && T.half > 1.1) continue;
      if (this.cars.filter((c) => c.type === type).length >= 36) continue;
      const off = this.laneOf(e, dir, Math.random() < 0.5);
      if (this.cars.some((c) => c.e === e && c.dir === dir && c.off === off && Math.abs(c.s - (dir > 0 ? s : len - s)) < 14)) continue;
      const c = { type, T, e, dir, off, s: dir > 0 ? s : len - s, len, state: 'road', v: 10, cruise: 10 + Math.random() * 5, color: COLORS[(Math.random() * COLORS.length) | 0], x: 0, z: 0, y: 0, yaw: 0, pitch: 0, roll: 0, vx: 0, vz: 0, vy: 0, w: 0, t: 0, grow: 0, rel: null, cool: 0, wait: 0, honk: 0, next: null };
      this.lanePoint(e, dir, off, c.s, c);
      c.y = terrain(c.x, c.z);
      this.cars.push(c);
      return c;
    }
    return null;
  }
  pickNext(c) {
    const node = c.dir > 0 ? c.e.b : c.e.a;
    const opts = node.links.filter((l) => l.edge !== c.e && !(l.edge.flyover && c.T.half > 1.1));
    const l = opts[(Math.random() * opts.length) | 0] || node.links[0];
    const dir = l.edge.a === node ? 1 : -1;
    const a = this.lanePoint(c.e, c.dir, c.off, c.len, {});
    const ax = Math.sin(a.yaw), az = Math.cos(a.yaw);
    let b = this.lanePoint(l.edge, dir, LANE_IN * dir, 0, {});
    const ahead = ax * Math.sin(b.yaw) + az * Math.cos(b.yaw); // 1 straight on, 0 a right-angle turn
    const outer = ahead > 0.8 ? Math.abs(c.off) > 4 : Math.random() < 0.5;
    const off = this.laneOf(l.edge, dir, outer);
    b = this.lanePoint(l.edge, dir, off, 0, {});
    // steer through the point where the two lanes would meet
    const bx = Math.sin(b.yaw), bz = Math.cos(b.yaw), cross = ax * bz - az * bx;
    let k = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    if (Math.abs(cross) > 0.2) {
      const t = ((b.x - a.x) * bz - (b.z - a.z) * bx) / cross, u = ((b.x - a.x) * az - (b.z - a.z) * ax) / cross;
      if (t > 0 && u < 0) k = { x: a.x + ax * t, z: a.z + az * t };
    }
    c.next = { edge: l.edge, dir, off, a, b, k, node, ahead, len: Math.max(0.1, Math.hypot(a.x - k.x, a.z - k.z) + Math.hypot(b.x - k.x, b.z - k.z)), axis: phase(ax, az) };
  }

  update(dt, taxi, time, camDir) {
    if (!this.enabled) {
      for (const k in this.inst) this.inst[k].paint.count = this.inst[k].trim.count = 0;
      return;
    }
    const cars = this.cars;
    const px = taxi.pos.x, pz = taxi.pos.z;
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      const d = Math.hypot(c.x - px, c.z - pz);
      if (d > 390 || (c.state === 'hit' && c.t > 5 && d > 70) || (c.state === 'hit' && c.t > 14)) {
        this.release(c);
        cars.splice(i, 1);
      }
    }
    let budget = cars.length < this.count * 0.6 ? 6 : 1;
    while (cars.length < this.count && budget-- > 0) this.spawn(px, pz, cars.length < this.count * 0.6 && time < 2 ? 40 : 130, time < 2 ? null : camDir);

    for (const c of cars) {
      c.grow = Math.min(1, c.grow + dt * 3);
      c.cool = Math.max(0, c.cool - dt);
      if (c.state === 'hit') this.tumble(c, dt);
      else this.drive(c, dt, taxi);
      this.interact(c, dt, taxi);
    }
    this.draw();
  }
  release(c) {
    if (c.locked) {
      c.locked.count--;
      if (c.locked.count <= 0) c.lockedNode.lock = null;
      c.locked = null;
    }
  }
  drive(c, dt, taxi) {
    let target = c.cruise;
    // follow the car ahead
    for (const o of this.cars) {
      if (o === c || Math.abs(o.x - c.x) > 22 || Math.abs(o.z - c.z) > 22) continue;
      const dx = o.x - c.x, dz = o.z - c.z;
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      const ahead = dx * fx + dz * fz, side = Math.abs(dx * -fz + dz * fx);
      if (ahead <= 0 || side > c.T.half + o.T.half) continue;
      if (Math.cos(o.yaw - c.yaw) < -0.3 && o.state !== 'hit') continue;
      const gap = ahead - (c.T.len + o.T.len) / 2;
      if (gap < 9) target = Math.min(target, Math.max(0, (gap - 2) * 1.6));
    }
    {
      const dx = taxi.pos.x - c.x, dz = taxi.pos.z - c.z, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      const ahead = dx * fx + dz * fz, side = Math.abs(dx * -fz + dz * fx);
      if (ahead > 0 && ahead < 16 && side < 2.3 && Math.abs(taxi.pos.y - c.y) < 2) {
        target = Math.min(target, Math.max(0, (ahead - 6.5) * 1.4));
        c.honk -= dt;
        if (c.v < 2 && c.honk <= 0) {
          c.honk = 1.5 + Math.random() * 3;
          this.emit('honk', { x: c.x, z: c.z });
        }
      }
    }
    if (c.state === 'road') {
      if (!c.next && c.s > c.len - 22) this.pickNext(c);
      if (c.next && !c.locked) {
        const n = c.next.node, room = c.len - c.s;
        const free = !n.lock || (n.lock.axis === c.next.axis && n.lock.age < 5);
        if (room < 9) {
          if (free || c.wait > 7) {
            n.lock ||= { axis: c.next.axis, count: 0, age: 0 };
            n.lock.count++;
            c.locked = n.lock;
            c.lockedNode = n;
            c.wait = 0;
          } else {
            target = Math.min(target, Math.max(0, (room - 2) * 1.5));
            c.wait += dt;
          }
        }
      }
      if (c.next && c.next.ahead < 0.8 && c.len - c.s < 14) target = Math.min(target, c.next.ahead > 0.5 ? 9.5 : 7.5);
    } else target = Math.min(target, c.next.ahead > 0.8 ? c.cruise : c.next.ahead > 0.5 ? 9.5 : 7.5);
    if (c.locked) c.locked.age += dt * (1 / Math.max(1, c.locked.count));

    c.v += clamp(target - c.v, -18 * dt, 6 * dt);
    const px = c.x, pz = c.z;
    if (c.state === 'road') {
      c.s += c.v * dt;
      if (c.s >= c.len) {
        if (!c.next) this.pickNext(c);
        c.state = 'turn';
        c.u = (c.s - c.len) / c.next.len;
      } else this.lanePoint(c.e, c.dir, c.off, c.s, c);
    }
    if (c.state === 'turn') {
      const n = c.next;
      c.u += (c.v * dt) / n.len;
      if (c.u >= 1) {
        Object.assign(c, { state: 'road', e: n.edge, dir: n.dir, off: n.off, s: 0, len: n.edge.len - n.edge.inA - n.edge.inB, next: null });
        this.release(c);
        this.lanePoint(c.e, c.dir, c.off, 0, c);
      } else {
        const u = c.u, a = (1 - u) ** 2, b = 2 * u * (1 - u), d = u * u;
        c.x = a * n.a.x + b * n.k.x + d * n.b.x;
        c.z = a * n.a.z + b * n.k.z + d * n.b.z;
        c.yaw = Math.atan2((1 - u) * (n.k.x - n.a.x) + u * (n.b.x - n.k.x), (1 - u) * (n.k.z - n.a.z) + u * (n.b.z - n.k.z));
      }
    }
    c.vx = dt > 0 ? (c.x - px) / dt : 0;
    c.vz = dt > 0 ? (c.z - pz) / dt : 0;
    const h = c.T.len * 0.35, sx = Math.sin(c.yaw) * h, sz = Math.cos(c.yaw) * h;
    const yf = terrain(c.x + sx, c.z + sz), yb = terrain(c.x - sx, c.z - sz);
    c.y = (yf + yb) / 2;
    c.pitch = -Math.atan2(yf - yb, 2 * h);
    c.roll *= 0.9;
  }
  tumble(c, dt) {
    c.t += dt;
    c.vy -= 26 * dt;
    c.x += c.vx * dt;
    c.z += c.vz * dt;
    c.y += c.vy * dt;
    const o = { x: 0, z: 0 };
    if (this.world.collide(c, 1.2, c.y, o)) {
      const vn = c.vx * o.x + c.vz * o.z;
      if (vn < 0) {
        c.vx -= o.x * vn * 1.4;
        c.vz -= o.z * vn * 1.4;
        c.w *= -0.6;
      }
    }
    const g = this.world.ground(c.x, c.z, c.y + 0.5);
    if (c.y <= g) {
      c.y = g;
      if (c.vy < -5) c.vy *= -0.3;
      else c.vy = 0;
      const f = Math.exp(-2.1 * dt);
      c.vx *= f;
      c.vz *= f;
      c.w *= Math.exp(-2.4 * dt);
      c.roll += (c.rollTo - c.roll) * damp(6, dt);
      c.pitch += (0 - c.pitch) * damp(4, dt);
    } else {
      c.roll += c.wr * dt;
      c.pitch += c.wp * dt;
    }
    c.yaw = wrapAngle(c.yaw + c.w * dt);
  }
  /** Contact, near-miss and leap detection against the player. */
  interact(c, dt, taxi) {
    const dx = c.x - taxi.pos.x, dz = c.z - taxi.pos.z;
    if (Math.abs(dx) > 14 || Math.abs(dz) > 14) {
      c.rel = null;
      return;
    }
    const fx = taxi.fx, fz = taxi.fz;
    const ahead = dx * fx + dz * fz, side = dx * -fz + dz * fx;
    const dy = taxi.pos.y - c.y;
    if (c.state !== 'hit') taxi.tow(c.x, c.z, c.yaw, c.v);
    // circles along both cars
    const n = c.T.len > 7 ? 4 : 2, r = c.T.half + 0.12;
    const cf = Math.sin(c.yaw), cg = Math.cos(c.yaw);
    let best = null;
    for (let i = 0; i < n; i++) {
      const q = n === 1 ? 0 : (i / (n - 1) - 0.5) * (c.T.len - 2 * r);
      const ax = c.x + cf * q, az = c.z + cg * q;
      for (const s of [1.35, -1.35]) {
        const bx = taxi.pos.x + fx * s, bz = taxi.pos.z + fz * s;
        const d = Math.hypot(ax - bx, az - bz), pen = r + 1.02 - d;
        if (pen > 0 && (!best || pen > best.pen)) best = { pen, nx: (bx - ax) / (d || 1), nz: (bz - az) / (d || 1), s };
      }
    }
    if (best && dy < c.T.h && dy > -2.2) {
      if (!taxi.onGround && dy > c.T.h * 0.55 && taxi.vel.y < 3) {
        // pounced on the roof: bounce
        taxi.vel.y = 8.5;
        taxi.pos.y = c.y + c.T.h + 0.05;
        if (c.cool <= 0) this.emit('stomp', { car: c });
        c.cool = 1;
      } else this.collide(c, taxi, best);
      c.rel = null;
      return;
    }
    if (c.rel !== null && c.rel > 0 && ahead <= 0 && c.state !== 'hit' && c.cool <= 0) {
      const gap = Math.abs(side) - c.T.half - 1.02;
      const rv = Math.hypot(taxi.vel.x - c.vx, taxi.vel.z - c.vz);
      if (dy > c.T.h * 0.7 && dy < 14 && Math.abs(side) < 2.6) {
        this.emit('leap', { car: c });
        c.cool = 1.5;
      } else if (gap < 1.75 && Math.abs(dy) < 2 && rv > 13 && Math.abs(taxi.speed) > 15) {
        this.emit('near', { car: c, gap, oncoming: Math.cos(c.yaw - taxi.yaw) < -0.4 });
        c.cool = 1.5;
      }
    }
    c.rel = ahead;
  }
  /** A meteor slam tosses every car in reach. Returns how many flew. */
  shock(x, z, reach = 13) {
    let n = 0;
    for (const c of this.cars) {
      const dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, dz) || 1;
      if (d > reach) continue;
      const k = 1 - (d / reach) * 0.6, m = Math.sqrt(c.T.mass);
      if (c.state !== 'hit') this.release(c);
      c.state = 'hit';
      c.t = 0;
      c.cool = 2;
      c.vx = (dx / d) * 15 * k / m;
      c.vz = (dz / d) * 15 * k / m;
      c.vy = 5 + (9 * k) / m;
      c.wr = (Math.random() - 0.5) * 9;
      c.wp = (Math.random() - 0.5) * 4;
      c.w = (Math.random() - 0.5) * 6;
      c.rollTo = Math.random() < 0.4 ? Math.PI * Math.sign(c.wr || 1) : 0;
      n++;
    }
    return n;
  }
  collide(c, taxi, { pen, nx, nz }) {
    const M = taxi.stats.mass, m = c.T.mass;
    taxi.pos.x += nx * pen * 0.7;
    taxi.pos.z += nz * pen * 0.7;
    if (c.state === 'hit') {
      c.x -= nx * pen * 0.3;
      c.z -= nz * pen * 0.3;
    }
    const rv = (taxi.vel.x - c.vx) * nx + (taxi.vel.z - c.vz) * nz;
    if (rv >= 0) return;
    const j = (-(1 + 0.35) * rv) / (1 / M + 1 / m);
    // the taxi is the star of this show: it keeps more momentum than physics would allow
    taxi.vel.x += (nx * j) / M * 0.55;
    taxi.vel.z += (nz * j) / M * 0.55;
    const force = -rv;
    if (force > 5.5 || c.state === 'hit') {
      if (c.state !== 'hit') {
        this.release(c);
        c.state = 'hit';
        c.t = 0;
        c.rollTo = 0;
        c.wr = 0;
        c.wp = 0;
      }
      c.vx -= (nx * j) / m * 1.05;
      c.vz -= (nz * j) / m * 1.05;
      const kick = clamp(force / 38, 0, 1) / Math.sqrt(m);
      if (kick > 0.18) {
        c.vy = Math.max(c.vy, 3 + kick * 11);
        c.wr = (Math.random() - 0.5) * 9 * kick;
        c.wp = (Math.random() - 0.5) * 5 * kick;
        c.rollTo = kick > 0.55 && Math.random() < 0.45 ? Math.PI * Math.sign(c.wr || 1) : 0;
      }
      c.w += (Math.random() - 0.5) * 9 * kick + (nx * taxi.fz - nz * taxi.fx) * 2 * kick;
      c.cool = 2;
      this.emit('bump', { car: c, force, x: c.x + nx * c.T.half, z: c.z + nz * c.T.half });
    }
  }
  draw() {
    const n = {};
    for (const c of this.cars) {
      const I = this.inst[c.type];
      const i = n[c.type] || 0;
      if (i >= I.cap) continue;
      n[c.type] = i + 1;
      _e.set(c.pitch, c.yaw, c.roll, 'YXZ');
      const flip = Math.abs(c.roll) > 1 ? Math.min(1, Math.abs(c.roll) / Math.PI) * c.T.h : 0;
      _m.compose(_p.set(c.x, c.y + flip, c.z), _q.setFromEuler(_e), _s.setScalar(c.grow));
      I.paint.setMatrixAt(i, _m);
      I.trim.setMatrixAt(i, _m);
      I.paint.setColorAt(i, _c.set(c.type === 'bus' ? '#ff8a1f' : c.color));
    }
    for (const k in this.inst) {
      const I = this.inst[k];
      I.paint.count = I.trim.count = n[k] || 0;
      I.paint.instanceMatrix.needsUpdate = I.trim.instanceMatrix.needsUpdate = true;
      I.paint.instanceColor.needsUpdate = true;
    }
  }
}
