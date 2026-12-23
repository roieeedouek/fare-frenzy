// Paints curved avenues onto the ground. Everything is flat shapes in plan view that are cut
// against each other, so asphalt, pavement and lawn meet exactly and never overlap (overlapping
// surfaces flicker). Heights come from the terrain, split where its slope changes.
import { terrain, colX, rowZ, CURB, ROAD, WALK, nodes, avenues, onStreet } from './layout.js';

const EPS = 1e-6;
const area = (p) => {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i][0] * q[1] - q[0] * p[i][1];
  }
  return a / 2;
};
const facing = (p) => (area(p) < 0 ? p.slice().reverse() : p);
/** Cut a convex shape along n.p = c: [the part with n.p <= c, the rest]. */
function split(poly, nx, nz, c) {
  const lo = [], hi = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = a[0] * nx + a[1] * nz - c, db = b[0] * nx + b[1] * nz - c;
    if (da <= EPS) lo.push(a);
    if (da >= -EPS) hi.push(a);
    if ((da < -EPS && db > EPS) || (da > EPS && db < -EPS)) {
      const t = da / (da - db), m = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      lo.push(m);
      hi.push(m);
    }
  }
  const ok = (p) => p.length > 2 && Math.abs(area(p)) > 1e-4;
  return [ok(lo) ? lo : null, ok(hi) ? hi : null];
}
const box = (p) => {
  const b = [1e9, 1e9, -1e9, -1e9];
  for (const [x, z] of p) {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], z);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], z);
  }
  return b;
};
const apart = (a, b) => a[0] >= b[2] || b[0] >= a[2] || a[1] >= b[3] || b[1] >= a[3];
/** A list of convex cutters, each {p, b}. */
const cutter = (p) => {
  p = facing(p);
  return { p, b: box(p) };
};
/** What is left of convex shapes once every cutter is taken out. */
export function subtract(polys, cutters) {
  for (const c of cutters) {
    const out = [];
    for (const poly of polys) {
      if (apart(box(poly), c.b)) {
        out.push(poly);
        continue;
      }
      let rest = poly;
      for (let i = 0; i < c.p.length && rest; i++) {
        const a = c.p[i], b = c.p[(i + 1) % c.p.length];
        const nx = b[1] - a[1], nz = a[0] - b[0], l = Math.hypot(nx, nz); // outward
        if (l < 1e-9) continue;
        const [inside, outside] = split(rest, nx / l, nz / l, (a[0] * nx + a[1] * nz) / l);
        if (outside) out.push(outside);
        rest = inside;
      }
    }
    polys = out;
    if (!polys.length) break;
  }
  return polys;
}
/** The stretches (as [from, to] fractions) of a segment that lie outside every cutter. */
export function openSpans(ax, az, bx, bz, cutters) {
  let spans = [[0, 1]];
  const bb = [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
  for (const c of cutters) {
    if (bb[0] > c.b[2] || c.b[0] > bb[2] || bb[1] > c.b[3] || c.b[1] > bb[3]) continue;
    let t0 = 0, t1 = 1;
    for (let i = 0; i < c.p.length; i++) {
      const a = c.p[i], b = c.p[(i + 1) % c.p.length];
      const nx = b[1] - a[1], nz = a[0] - b[0], l = Math.hypot(nx, nz) || 1;
      const da = ((ax - a[0]) * nx + (az - a[1]) * nz) / l - 1e-3, db = ((bx - a[0]) * nx + (bz - a[1]) * nz) / l - 1e-3;
      if (da > 0 && db > 0) t1 = -1;
      else if (da > 0) t0 = Math.max(t0, da / (da - db));
      else if (db > 0) t1 = Math.min(t1, da / (da - db));
    }
    if (t1 - t0 < 1e-5) continue;
    spans = spans.flatMap(([a, b]) => [[a, Math.min(b, t0)], [Math.max(a, t1), b]]).filter(([a, b]) => b - a > 1e-4);
  }
  return spans;
}

// ------------------------------------------------------------- the plan of the avenues
const L = (p, o) => [p.x - p.dz * o, p.z + p.dx * o]; // `o` metres to the right of the centre line
const ribbon = (e, o0, o1) => {
  const out = [];
  for (let k = 1; k < e.pts.length; k++) {
    const a = e.pts[k - 1], b = e.pts[k];
    out.push({ ...cutter([L(a, o0), L(a, o1), L(b, o1), L(b, o0)]), e, k });
  }
  return out;
};
const discOf = (n, r = n.disc) => cutter(Array.from({ length: 28 }, (_, i) => [n.x + Math.cos((i / 28) * 2 * Math.PI) * r, n.z + Math.sin((i / 28) * 2 * Math.PI) * r]));
const discs = nodes.filter((n) => n.disc);

export const roadCells = avenues.flatMap((e) => ribbon(e, -ROAD, ROAD));
const discCells = discs.map((n) => discOf(n));
/** All asphalt that avenues add. */
export const asphaltCells = [...roadCells, ...discCells];
/** Asphalt and sidewalks: the ground that blocks lose. */
export const corridorCells = [...avenues.flatMap((e) => ribbon(e, -WALK, WALK)), ...discs.map((n) => discOf(n, n.disc + WALK - ROAD))];

const rect = (x0, z0, x1, z1) => cutter([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
// the existing streets, as cutters
const streetAsphalt = [], streetCorridor = [];
for (const n of nodes) {
  if (n.disc || !n.links.some((l) => l.edge.dir !== 'c')) continue;
  streetAsphalt.push(rect(n.x - ROAD, n.z - ROAD, n.x + ROAD, n.z + ROAD));
  streetCorridor.push(rect(n.x - CURB, n.z - CURB, n.x + CURB, n.z + CURB));
  for (const l of n.links) {
    if (l.edge.dir === 'c') continue;
    const m = l.node, x0 = Math.min(n.x, m.x), x1 = Math.max(n.x, m.x), z0 = Math.min(n.z, m.z), z1 = Math.max(n.z, m.z);
    if (l.edge.a !== n) continue;
    const s = l.edge.dir === 'x';
    streetAsphalt.push(s ? rect(x0 + ROAD, z0 - ROAD, x1 - ROAD, z0 + ROAD) : rect(x0 - ROAD, z0 + ROAD, x0 + ROAD, z1 - ROAD));
    streetCorridor.push(s ? rect(x0 + CURB, z0 - CURB, x1 - CURB, z0 + CURB) : rect(x0 - CURB, z0 + CURB, x0 + CURB, z1 - CURB));
  }
}
// The lines where the terrain changes slope, plus the finer steps blocks are drawn with.
const cuts = (arr, extra) => arr.flatMap((v, i) => {
  const out = [v - CURB, v + CURB];
  if (i < arr.length - 1) for (let k = 1; k < extra; k++) out.push(v + CURB + ((arr[i + 1] - v - 2 * CURB) * k) / extra);
  return out;
}).sort((a, b) => a - b);
const KX = cuts(colX, 6), KZ = cuts(rowZ, 6);

function normalAt(x, z) {
  const h = 0.25, gx = (terrain(x + h, z) - terrain(x - h, z)) / (2 * h), gz = (terrain(x, z + h) - terrain(x, z - h)) / (2 * h), l = Math.hypot(gx, 1, gz);
  return [-gx / l, 1 / l, -gz / l];
}
/** Lay convex plan shapes on the terrain. uv(x, z) gives texture coordinates. */
export function lay(b, mat, polys, lift, color, uv) {
  for (let poly of polys) {
    let list = [poly];
    const bb = box(poly);
    for (const v of KX) if (v > bb[0] && v < bb[2]) list = list.flatMap((p) => split(p, 1, 0, v).filter(Boolean));
    for (const v of KZ) if (v > bb[1] && v < bb[3]) list = list.flatMap((p) => split(p, 0, 1, v).filter(Boolean));
    for (const p of list) {
      const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length;
      // plan shapes run clockwise seen from above, triangles must not
      b.fan(mat, facing(p).reverse().map(([x, z]) => {
        const l = Math.hypot(cx - x, cz - z) || 1, k = Math.min(0.4, l * 0.5) / l;
        return { p: [x, terrain(x, z) + lift, z], n: normalAt(x + (cx - x) * k, z + (cz - z) * k), uv: uv(x, z) };
      }), color);
    }
  }
}
export const worldUV = (s) => (x, z) => [x / s, -z / s];

export function paintAvenues(b, UP) {
  const taken = [...discCells];
  // a dark bed just below everything, so hairline gaps between pieces never show the sky
  for (const e of avenues) for (const c of ribbon(e, -WALK - 0.6, WALK + 0.6)) lay(b, 'flat', [c.p], -0.06, '#55585f', () => [0, 0]);
  for (const n of discs) lay(b, 'flat', [discOf(n, n.disc + 4).p], -0.06, '#55585f', () => [0, 0]);
  // asphalt: open junction mouths first, then the marked road
  for (const c of discCells) lay(b, 'cross', subtract([c.p], streetAsphalt), 0, '#fff', worldUV(16));
  for (const e of avenues) {
    const cells = roadCells.filter((c) => c.e === e);
    for (const c of cells) {
      const a = e.pts[c.k - 1], z0 = e.cum[c.k - 1], z1 = e.cum[c.k], q = e.pts[c.k];
      const ux = (q.x - a.x) / (z1 - z0), uz = (q.z - a.z) / (z1 - z0);
      let left = subtract([c.p], [...streetAsphalt, ...taken]);
      // markings run from mouth to mouth in whole repeats
      const m0 = e.mouthA, m1 = e.len - e.mouthB, rep = Math.max(1, Math.round((m1 - m0) / 16)) / (m1 - m0);
      const uv = (x, z) => [0.5 + ((x - a.x) * -uz + (z - a.z) * ux) / (2 * ROAD), (z0 + (x - a.x) * ux + (z - a.z) * uz - m0) * rep];
      const out = [];
      for (const p of left) {
        let mid = p;
        for (const [v, s] of [[m0, 1], [m1, -1]]) {
          if (!mid) break;
          const n = [ux * s, uz * s], c0 = (a.x * ux + a.z * uz + v - z0) * s;
          const [before, after] = split(mid, n[0], n[1], c0);
          if (before) out.push(before);
          mid = after;
        }
        if (mid) lay(b, 'road', [mid], 0, '#fff', uv);
      }
      lay(b, 'cross', out, 0, '#fff', worldUV(16));
    }
    taken.push(...cells);
  }
  // sidewalks: whatever is not asphalt or an existing sidewalk already
  const done = [];
  for (const c of [...avenues.flatMap((e) => [...ribbon(e, -WALK, -ROAD), ...ribbon(e, ROAD, WALK)]), ...discs.map((n) => discOf(n, n.disc + WALK - ROAD))]) {
    const near = (l) => l.filter((q) => !apart(q.b, c.b));
    lay(b, 'pave', subtract([c.p], [...near(asphaltCells), ...near(streetCorridor), ...near(done)]), UP, '#fff', worldUV(4));
    done.push(c);
  }
  // kerbs
  const kerb = (p, q, own) => {
    const other = [...streetAsphalt, ...asphaltCells.filter((c) => c.e !== own || !own)];
    for (const [s, t] of openSpans(p[0], p[1], q[0], q[1], other)) kerbFace(b, p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, UP);
  };
  for (const e of avenues)
    for (let k = 1; k < e.pts.length; k++)
      for (const o of [-ROAD, ROAD]) kerb(L(e.pts[k - 1], o), L(e.pts[k], o), e);
  for (const c of discCells)
    c.p.forEach((p, i) => {
      const q = c.p[(i + 1) % c.p.length];
      for (const [s, t] of openSpans(p[0], p[1], q[0], q[1], [...streetAsphalt, ...roadCells])) kerbFace(b, p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, UP);
    });
}
/** Upright kerb between asphalt and pavement, with its feet on the terrain. */
export function kerbFace(b, ax, az, bx, bz, UP) {
  // follow the slope: stop where it changes
  const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / 6)), ts = new Set([0, 1]);
  for (let k = 1; k < n; k++) ts.add(k / n);
  for (const v of KX) if ((v - ax) * (v - bx) < 0) ts.add((v - ax) / (bx - ax));
  for (const v of KZ) if ((v - az) * (v - bz) < 0) ts.add((v - az) / (bz - az));
  const s = [...ts].sort((a, c) => a - c);
  for (let k = 1; k < s.length; k++) {
    const x0 = ax + (bx - ax) * s[k - 1], z0 = az + (bz - az) * s[k - 1], x1 = ax + (bx - ax) * s[k], z1 = az + (bz - az) * s[k];
    const y0 = terrain(x0, z0), y1 = terrain(x1, z1);
    b.at().quad('flat2', [x0, y0 - 0.03, z0], [x1, y1 - 0.03, z1], [x1, y1 + UP, z1], [x0, y0 + UP, z0], '#cfc6b4');
  }
}
/** Does a convex plan shape touch an avenue or its sidewalks? */
export function hitsCorridor(poly) {
  const bb = box(poly);
  return corridorCells.some((c) => !apart(bb, c.b) && meets(poly, c.p));
}
/** Convex shapes overlapping? (separating axes) */
export function meets(a, b) {
  for (const [p, q] of [[a, b], [b, a]])
    for (let i = 0; i < p.length; i++) {
      const u = p[i], v = p[(i + 1) % p.length], nx = v[1] - u[1], nz = u[0] - v[0];
      let pa = -Infinity, pb = Infinity, qa = -Infinity, qb = Infinity;
      for (const [x, z] of p) {
        const d = x * nx + z * nz;
        pa = Math.max(pa, d);
        pb = Math.min(pb, d);
      }
      for (const [x, z] of q) {
        const d = x * nx + z * nz;
        qa = Math.max(qa, d);
        qb = Math.min(qb, d);
      }
      if (pa <= qb + 1e-6 || qa <= pb + 1e-6) return false;
    }
  return true;
}
export const touchesAvenue = (x0, z0, x1, z1, cells = asphaltCells) => {
  const b = [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)];
  return cells.filter((c) => !(b[0] > c.b[2] || c.b[0] > b[2] || b[1] > c.b[3] || c.b[1] > b[3]));
};
export { onStreet };
