// Accumulates static geometry into one buffer per (material, map chunk) so the whole
// city draws in a few hundred calls and still frustum-culls.
import * as THREE from 'three';

const CHUNK = 190;
const col = new THREE.Color();
const cache = new Map();
/** sRGB hex/CSS colour to linear rgb triple (cached). */
export function rgb(c) {
  let v = cache.get(c);
  if (!v) {
    col.set(c);
    v = [col.r, col.g, col.b];
    cache.set(c, v);
  }
  return v;
}

/** The same colour, darker (k < 1) or lighter. */
export const shade = (c, k) => {
  const v = rgb(c).map((x) => Math.min(1, x * k));
  return '#' + col.setRGB(...v).getHexString();
};

class Buf {
  constructor() {
    this.p = [];
    this.n = [];
    this.u = [];
    this.c = [];
    this.i = [];
  }
}

export class Builder {
  constructor(chunked = true) {
    this.chunked = chunked;
    this.map = new Map();
    this.ox = 0;
    this.oy = 0;
    this.oz = 0;
    this.cos = 1;
    this.sin = 0;
  }
  /** Local frame for the following calls: position + yaw. */
  at(x = 0, y = 0, z = 0, yaw = 0) {
    this.ox = x;
    this.oy = y;
    this.oz = z;
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
    return this;
  }
  world(x, y, z) {
    return [this.ox + x * this.cos + z * this.sin, this.oy + y, this.oz - x * this.sin + z * this.cos];
  }
  buf(mat, x, z) {
    const key = this.chunked ? `${mat}|${Math.floor(x / CHUNK)}|${Math.floor(z / CHUNK)}` : mat;
    let b = this.map.get(key);
    if (!b) this.map.set(key, (b = new Buf()));
    return b;
  }
  /** Quad from 4 local points (counter-clockwise from outside). colors: one or per-vertex. */
  quad(mat, a, b, c, d, color, uv) {
    const P = [this.world(...a), this.world(...b), this.world(...c), this.world(...d)];
    const B = this.buf(mat, P[0][0], P[0][2]);
    const ux = P[1][0] - P[0][0], uy = P[1][1] - P[0][1], uz = P[1][2] - P[0][2];
    // the diagonal stands in when the last edge is degenerate (triangle fans)
    const Q = Math.abs(P[3][0] - P[0][0]) + Math.abs(P[3][1] - P[0][1]) + Math.abs(P[3][2] - P[0][2]) < 1e-6 ? P[2] : P[3];
    const vx = Q[0] - P[0][0], vy = Q[1] - P[0][1], vz = Q[2] - P[0][2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const s = B.p.length / 3;
    const many = Array.isArray(color);
    for (let k = 0; k < 4; k++) {
      B.p.push(P[k][0], P[k][1], P[k][2]);
      B.n.push(nx, ny, nz);
      const cc = rgb(many ? color[k] : color);
      B.c.push(cc[0], cc[1], cc[2]);
      if (uv) B.u.push(uv[k * 2], uv[k * 2 + 1]);
      else B.u.push(0, 0);
    }
    B.i.push(s, s + 1, s + 2, s, s + 2, s + 3);
    return this;
  }
  /** Convex shape with its own normals and texture coordinates: [{p, n, uv}], world space. */
  fan(mat, verts, color) {
    const B = this.buf(mat, verts[0].p[0], verts[0].p[2]), s = B.p.length / 3, c = rgb(color);
    for (const v of verts) {
      B.p.push(...v.p);
      B.n.push(...v.n);
      B.u.push(...v.uv);
      B.c.push(...c);
    }
    for (let k = 2; k < verts.length; k++) B.i.push(s, s + k - 1, s + k);
    return this;
  }
  /** Quad with a simple uv rect. */
  rect(mat, a, b, c, d, color, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    return this.quad(mat, a, b, c, d, color, [u0, v0, u1, v0, u1, v1, u0, v1]);
  }
  /** Axis-aligned (in local frame) box. y0..y1. opts.bottom darkens the base, opts.top recolours the lid. */
  box(mat, x0, y0, z0, x1, y1, z1, color, opts = {}) {
    const lo = opts.bottom || color;
    const side = [lo, lo, color, color];
    this.quad(mat, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], side);
    this.quad(mat, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], side);
    this.quad(mat, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], side);
    this.quad(mat, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], side);
    if (!opts.noTop) this.quad(mat, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], opts.top || color);
    if (opts.under) this.quad(mat, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], lo);
    return this;
  }
  /** Four textured walls. uPer = metres per texture repeat, v0y = height where v = 0. */
  walls(mat, x0, y0, z0, x1, y1, z1, color, lowColor, per, v0y, vPer = per) {
    const va = (y0 - v0y) / vPer, vb = (y1 - v0y) / vPer;
    // walls darken towards the street, which seats the building on its ground
    const low = lowColor === color ? shade(color, 0.62) : lowColor;
    const cols = [low, low, color, color];
    // whole number of window bays per side so corners stay clean
    const rep = (len) => Math.max(1, Math.round((len / per) * 4)) / 4;
    const w = rep(x1 - x0), d = rep(z1 - z0);
    this.quad(mat, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], cols, [0, va, w, va, w, vb, 0, vb]);
    this.quad(mat, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], cols, [0, va, w, va, w, vb, 0, vb]);
    this.quad(mat, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], cols, [0, va, d, va, d, vb, 0, vb]);
    this.quad(mat, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], cols, [0, va, d, va, d, vb, 0, vb]);
    return this;
  }
  /** Gable roof with ridge along local x or z. */
  gable(mat, x0, y0, z0, x1, z1, h, color, wall, ridge = 'x', over = 0.4) {
    if (ridge === 'x') {
      const m = (z0 + z1) / 2;
      this.quad(mat, [x0 - over, y0, z1 + over], [x1 + over, y0, z1 + over], [x1 + over, y0 + h, m], [x0 - over, y0 + h, m], color);
      this.quad(mat, [x1 + over, y0, z0 - over], [x0 - over, y0, z0 - over], [x0 - over, y0 + h, m], [x1 + over, y0 + h, m], color);
      this.tri(mat, [x1, y0, z1], [x1, y0, z0], [x1, y0 + h, m], wall);
      this.tri(mat, [x0, y0, z0], [x0, y0, z1], [x0, y0 + h, m], wall);
    } else {
      const m = (x0 + x1) / 2;
      this.quad(mat, [x1 + over, y0, z1 + over], [x1 + over, y0, z0 - over], [m, y0 + h, z0 - over], [m, y0 + h, z1 + over], color);
      this.quad(mat, [x0 - over, y0, z0 - over], [x0 - over, y0, z1 + over], [m, y0 + h, z1 + over], [m, y0 + h, z0 - over], color);
      this.tri(mat, [x0, y0, z1], [x1, y0, z1], [m, y0 + h, z1], wall);
      this.tri(mat, [x1, y0, z0], [x0, y0, z0], [m, y0 + h, z0], wall);
    }
    return this;
  }
  tri(mat, a, b, c, color) {
    return this.quad(mat, a, b, c, c, color);
  }
  /** Surface of revolution. pts: [[radius, y], ...] bottom to top, around local (x, z). */
  lathe(mat, x, z, pts, seg, color, opts = {}) {
    const colors = Array.isArray(color) ? color : null;
    const [wx, , wz] = this.world(x, 0, z);
    const B = this.buf(mat, wx, wz);
    const flat = opts.flat;
    const ex = opts.sx || 1, ez = opts.sz || 1;
    for (let k = 0; k < pts.length - 1; k++) {
      const [r0, y0] = pts[k], [r1, y1] = pts[k + 1];
      const cc = rgb(colors ? colors[k % colors.length] : color);
      const dy = y1 - y0, dr = r1 - r0, sl = Math.hypot(dy, dr) || 1;
      const nr = dy / sl, ny = -dr / sl;
      for (let s = 0; s < seg; s++) {
        const a0 = (s / seg) * Math.PI * 2, a1 = ((s + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2;
        const base = B.p.length / 3;
        for (const [r, y, a] of [[r0, y0, a0], [r0, y0, a1], [r1, y1, a1], [r1, y1, a0]]) {
          const ca = Math.sin(a), sa = Math.cos(a);
          const w = this.world(x + ca * r * ex, y, z + sa * r * ez);
          B.p.push(w[0], w[1], w[2]);
          const na = flat ? am : a;
          const lx = Math.sin(na) * nr, lz = Math.cos(na) * nr;
          B.n.push(lx * this.cos + lz * this.sin, ny, -lx * this.sin + lz * this.cos);
          B.c.push(cc[0], cc[1], cc[2]);
          B.u.push((s + (a === a1 ? 1 : 0)) / seg, k);
        }
        B.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    return this;
  }
  cyl(mat, x, y0, z, r, y1, color, seg = 12, rTop = r, opts = {}) {
    const pts = [[r, y0], [rTop, y1]];
    if (!opts.open) pts.push([0, y1]);
    return this.lathe(mat, x, z, pts, seg, opts.lid ? [color, opts.lid] : color, opts);
  }
  sphere(mat, x, y, z, r, color, seg = 12, rings = 7, sy = 1, from = -0.5) {
    const pts = [];
    for (let k = 0; k <= rings; k++) {
      const a = (from + ((0.5 - from) * k) / rings) * Math.PI;
      pts.push([Math.max(0, Math.cos(a) * r), y + Math.sin(a) * r * sy]);
    }
    return this.lathe(mat, x, z, pts, seg, color);
  }
  /** Beam between two local points with square section. */
  beam(mat, a, b, r, color) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d) || 1;
    const f = d.map((v) => v / l);
    let s = Math.abs(f[1]) > 0.95 ? [1, 0, 0] : [f[2], 0, -f[0]];
    const sl = Math.hypot(...s);
    s = s.map((v) => (v / sl) * r);
    const t = [(f[1] * s[2] - f[2] * s[1]), (f[2] * s[0] - f[0] * s[2]), (f[0] * s[1] - f[1] * s[0])];
    const pt = (o, i, j) => [o[0] + s[0] * i + t[0] * j, o[1] + s[1] * i + t[1] * j, o[2] + s[2] * i + t[2] * j];
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      const [i0, j0] = ring[k], [i1, j1] = ring[(k + 1) % 4];
      this.quad(mat, pt(a, i1, j1), pt(a, i0, j0), pt(b, i0, j0), pt(b, i1, j1), color);
      this.quad(mat, pt(b, i1, j1), pt(b, i0, j0), pt(a, i0, j0), pt(a, i1, j1), color);
    }
    return this;
  }
  /** Turn the buffers into BufferGeometries: [{mat, geometry}]. */
  geometries() {
    const out = [];
    for (const [key, B] of this.map) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(B.u, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3));
      g.setIndex(B.i);
      g.computeBoundingSphere();
      out.push({ mat: key.split('|')[0], geometry: g });
    }
    this.map.clear();
    return out;
  }
  /** Single merged geometry (unchunked builders with one material). */
  single() {
    return this.geometries()[0].geometry;
  }
}
