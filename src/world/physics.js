// Static collision world: axis-aligned solids, drivable decks (ramps, bridges, piers)
// and breakable props, all in a uniform grid.
import { terrain } from './layout.js';

const CELL = 24;
const key = (cx, cz) => cx * 4096 + cz;

/** Is a point within `m` of a solid's footprint? */
function inside(s, x, z, m) {
  const T = s.turn;
  if (!T) return x >= s.x0 - m && x <= s.x1 + m && z >= s.z0 - m && z <= s.z1 + m;
  const ax = x - T.cx, az = z - T.cz;
  return Math.abs(ax * T.c - az * T.s) <= T.hx + m && Math.abs(ax * T.s + az * T.c) <= T.hz + m;
}

export class World {
  constructor() {
    this.solids = new Map();
    this.decks = new Map();
    this.props = new Map();
    this.solidList = [];
    this.deckList = [];
    this.stamp = 0;
  }
  _insert(map, item, x0, z0, x1, z1) {
    item.cells = [];
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = key(cx, cz);
        let a = map.get(k);
        if (!a) map.set(k, (a = []));
        a.push(item);
      }
    return item;
  }
  /** Solid box. Its top can be driven on. */
  addSolid(x0, z0, x1, z1, y0, y1, tag) {
    const s = { x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), y0, y1, tag, stamp: 0 };
    this.solidList.push(s);
    return this._insert(this.solids, s, s.x0, s.z0, s.x1, s.z1);
  }
  /** Solid box turned by `yaw` about its centre (same sense as Builder.at). */
  addBox(cx, cz, hx, hz, yaw, y0, y1, tag) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const ex = Math.abs(c) * hx + Math.abs(s) * hz, ez = Math.abs(s) * hx + Math.abs(c) * hz;
    const o = this.addSolid(cx - ex, cz - ez, cx + ex, cz + ez, y0, y1, tag);
    if (Math.abs(Math.sin(2 * yaw)) > 1e-3) o.turn = { cx, cz, hx, hz, c, s, yaw };
    return o;
  }
  /** Drivable strip from (ax,az,ay) to (bx,bz,by). `solid` blocks cars from its high sides. */
  addDeck(ax, az, ay, bx, bz, by, half, opts = {}) {
    const len = Math.hypot(bx - ax, bz - az);
    const d = { ax, az, ay, bx, bz, by, half, len, dx: (bx - ax) / len, dz: (bz - az) / len, ...opts };
    this.deckList.push(d);
    const r = half + 0.5;
    this._insert(this.decks, d, Math.min(ax, bx) - r, Math.min(az, bz) - r, Math.max(ax, bx) + r, Math.max(az, bz) + r);
    if (opts.solid) {
      // Wall off the part that is too tall to roll onto. The offset leaves room for the
      // cab's nose, which reaches the wall well before its centre has climbed.
      const hi = Math.max(ay, by), lo = Math.min(ay, by);
      const slope = Math.max(hi - lo, 0.01) / len;
      const tallFrac = Math.min(1, (0.75 / slope + 2.8) / len);
      const from = by > ay ? tallFrac : 0, to = by > ay ? 1 : 1 - tallFrac;
      const pts = [ax + (bx - ax) * from, az + (bz - az) * from, ax + (bx - ax) * to, az + (bz - az) * to];
      const sx = Math.abs(d.dz) * half, sz = Math.abs(d.dx) * half;
      if (tallFrac < 1) {
        const diagonal = Math.min(Math.abs(d.dx), Math.abs(d.dz)) > 0.02;
        const w = diagonal
          ? this.addBox((pts[0] + pts[2]) / 2, (pts[1] + pts[3]) / 2, half, Math.hypot(pts[2] - pts[0], pts[3] - pts[1]) / 2, Math.atan2(d.dx, d.dz), lo - 2, lo + 1.0, 'ramp')
          : this.addSolid(Math.min(pts[0], pts[2]) - sx, Math.min(pts[1], pts[3]) - sz, Math.max(pts[0], pts[2]) + sx, Math.max(pts[1], pts[3]) + sz, lo - 2, lo + 1.0, 'ramp');
        w.noTop = true;
      }
    }
    return d;
  }
  addProp(p) {
    return this._insert(this.props, p, p.x, p.z, p.x, p.z);
  }
  /** Highest drivable surface at (x, z) that is reachable from height y. */
  ground(x, z, y = 1e9, step = 1.3) {
    let h = terrain(x, z);
    this.lastDeck = null;
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
    const ds = this.decks.get(k);
    if (ds)
      for (const d of ds) {
        const rx = x - d.ax, rz = z - d.az;
        const t = rx * d.dx + rz * d.dz;
        if (t < 0 || t > d.len) continue;
        if (Math.abs(rx * d.dz - rz * d.dx) > d.half) continue;
        const dy = d.ay + ((d.by - d.ay) * t) / d.len;
        if (dy > h && dy <= y + step) {
          h = dy;
          this.lastDeck = d;
        }
      }
    const ss = this.solids.get(k);
    if (ss)
      for (const s of ss) {
        if (s.noTop || s.y1 <= h || s.y1 > y + 0.7) continue;
        if (inside(s, x, z, 0)) {
          h = s.y1;
          this.lastDeck = s;
        }
      }
    return h;
  }
  /** Push a circle out of solids. Returns the last contact normal or null. */
  collide(p, r, y, out) {
    let hit = null;
    this.stamp++;
    for (let cx = Math.floor((p.x - r) / CELL); cx <= Math.floor((p.x + r) / CELL); cx++)
      for (let cz = Math.floor((p.z - r) / CELL); cz <= Math.floor((p.z + r) / CELL); cz++) {
        const a = this.solids.get(key(cx, cz));
        if (!a) continue;
        for (const s of a) {
          if (s.stamp === this.stamp) continue;
          s.stamp = this.stamp;
          if (y + 0.55 > s.y1 || y + 1.4 < s.y0) continue;
          const T = s.turn;
          // turned boxes are handled in their own frame
          let px = p.x, pz = p.z, x0 = s.x0, x1 = s.x1, z0 = s.z0, z1 = s.z1;
          if (T) {
            const ax = p.x - T.cx, az = p.z - T.cz;
            px = ax * T.c - az * T.s;
            pz = ax * T.s + az * T.c;
            x0 = -T.hx;
            x1 = T.hx;
            z0 = -T.hz;
            z1 = T.hz;
          }
          const qx = px < x0 ? x0 : px > x1 ? x1 : px;
          const qz = pz < z0 ? z0 : pz > z1 ? z1 : pz;
          let dx = px - qx, dz = pz - qz;
          let d = Math.hypot(dx, dz);
          if (d >= r) continue;
          let push;
          if (d < 1e-5) {
            // centre inside: leave by the nearest face
            const l = px - x0, rr = x1 - px, t = pz - z0, b = z1 - pz;
            const m = Math.min(l, rr, t, b);
            dx = m === l ? -1 : m === rr ? 1 : 0;
            dz = dx ? 0 : m === t ? -1 : 1;
            push = m + r;
          } else {
            dx /= d;
            dz /= d;
            push = r - d;
          }
          if (T) [dx, dz] = [dx * T.c + dz * T.s, -dx * T.s + dz * T.c];
          p.x += dx * push;
          p.z += dz * push;
          hit = out;
          out.x = dx;
          out.z = dz;
          out.solid = s;
        }
      }
    return hit;
  }
  /** Fraction (0..1) of the segment that is free of solids; used by the camera. */
  sweep(ax, ay, az, bx, by, bz) {
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = ax + (bx - ax) * t, y = ay + (by - ay) * t, z = az + (bz - az) * t;
      const a = this.solids.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
      if (a) for (const s of a) if (y > s.y0 && y < s.y1 && inside(s, x, z, 0.4)) return (i - 1) / steps;
    }
    return 1;
  }
  isFree(x, z, r) {
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
        const a = this.solids.get(key(cx, cz));
        if (a) for (const s of a) if (inside(s, x, z, r)) return false;
      }
    return true;
  }
  /** Breakable props within r of a point. */
  propsNear(x, z, r, cb) {
    for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
      for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
        const a = this.props.get(key(cx, cz));
        if (a) for (const p of a) if (Math.hypot(p.x - x, p.z - z) < r + p.r) cb(p);
      }
  }
}
