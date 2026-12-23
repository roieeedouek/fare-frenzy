// The city plan: street grid, terrain heights, districts, landmarks and routing.
// Terrain height is a closed-form function of (x, z). Every street corridor is flat
// across its width and every intersection is level, so steep blocks end in hard
// crests: that is what launches the taxi into the air.
import { clamp } from '../core/util.js';

export const ROAD = 8; // half width of the asphalt
export const CURB = 12; // half width of the corridor (asphalt + sidewalks)
export const SEA = 0;
export const LANE_IN = 2.2;
export const LANE_OUT = 5.8;

const COL_GAPS = [92, 88, 96, 88, 92, 96, 92, 88, 96, 92];
const ROW_GAPS = [86, 90, 86, 88, 92, 86, 90, 86, 88];
const accumulate = (gaps) => {
  const total = gaps.reduce((a, b) => a + b, 0);
  const out = [-total / 2];
  for (const g of gaps) out.push(out[out.length - 1] + g);
  return out;
};
export const colX = accumulate(COL_GAPS);
export const rowZ = accumulate(ROW_GAPS);
export const COLS = colX.length;
export const ROWS = rowZ.length;

export const nodeH = [
  [3, 9, 20, 32, 44, 50, 46, 36, 28, 22, 18],
  [3, 11, 24, 38, 51, 57, 50, 39, 27, 20, 16],
  [3, 11, 25, 37, 48, 52, 44, 35, 25, 17, 14],
  [3, 9, 19, 29, 39, 41, 35, 27, 19, 14, 12],
  [3, 7, 13, 19, 27, 28, 24, 19, 14, 12, 12],
  [3, 6, 8, 11, 16, 17, 15, 12, 10, 10, 10],
  [3, 5, 6, 8, 9, 10, 10, 10, 10, 10, 10],
  [3, 4, 6, 7, 8, 8, 8, 8, 8, 8, 8],
  [3, 4, 4, 5, 6, 6, 6, 6, 6, 6, 6],
  [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
];

// One letter per block (rows north to south, columns west to east).
// B beach shops, V victorian, R residential, F forest edge, O observatory, P park,
// C commercial, D downtown, S stadium, L open lot, W waterfront warehouses.
export const DISTRICT = [
  'BVVVVRRRFF',
  'BVVVORRRRF',
  'BVVVVRPPRF',
  'BCVVCCPPRC',
  'BCCDDDDCCC',
  'BCDDDDDDSS',
  'BCCDDDDCSS',
  'BCCCCLCCCC',
  'BWWWWWWWWW',
];

export const X0 = colX[0];
export const X1 = colX[COLS - 1];
export const Z0 = rowZ[0];
export const Z1 = rowZ[ROWS - 1];
export const BEACH_EDGE = X0 - CURB - 14;
export const QUAY_EDGE = Z1 + CURB + 18;
/** Everything east of this is the offshore stunt course. */
export const ARENA_X = 2000;
export const BOUNDS = { x0: X0 - 210, x1: X1 + CURB + 1, z0: Z0 - CURB - 1, z1: QUAY_EDGE + 150 };

function axis(arr, v) {
  const n = arr.length;
  if (v <= arr[0] + CURB) return 0;
  for (let i = 0; i < n - 1; i++) {
    if (v < arr[i + 1] - CURB) {
      const lo = arr[i] + CURB;
      return v <= lo ? i : i + (v - lo) / (arr[i + 1] - arr[i] - 2 * CURB);
    }
  }
  return n - 1;
}

/** Terrain height without bridges, ramps or roofs. */
export function terrain(x, z) {
  if (x > ARENA_X) return -60; // open water around the stunt platforms
  const u = axis(colX, x);
  const v = axis(rowZ, z);
  const i = Math.min(Math.floor(u), COLS - 2);
  const j = Math.min(Math.floor(v), ROWS - 2);
  const fu = u - i;
  const fv = v - j;
  const a = nodeH[j][i] * (1 - fu) + nodeH[j][i + 1] * fu;
  const b = nodeH[j + 1][i] * (1 - fu) + nodeH[j + 1][i + 1] * fu;
  let h = a * (1 - fv) + b * fv;
  if (x < BEACH_EDGE) h = Math.max(-7, h - (BEACH_EDGE - x) * 0.085);
  if (z > QUAY_EDGE) h = Math.min(h, -7);
  return h;
}

// ---------------------------------------------------------------- street graph
// Two kinds of edge: grid streets ('x' runs east, 'z' runs south) and curved avenues ('c')
// that sweep through the blocks. Every edge carries its centre line as a list of points, so
// routing, traffic, people and the map treat both alike. The ground never changes: avenues
// are painted onto the same terrain.
export const WALK = 11.5; // half width of an avenue with its sidewalks

const removed = new Set();
const edgeKey = (i, j, dir) => `${i},${j},${dir}`;
// Park (blocks 6-7 / rows 2-3) and stadium (blocks 8-9 / rows 5-6) swallow their inner streets.
for (const [ci, cj] of [
  [7, 3],
  [9, 6],
]) {
  removed.add(edgeKey(ci - 1, cj, 'x'));
  removed.add(edgeKey(ci, cj, 'x'));
  removed.add(edgeKey(ci, cj - 1, 'z'));
  removed.add(edgeKey(ci, cj, 'z'));
}
// Three outer corners are sweeping bends instead of right angles.
for (const k of ['0,0,x', '0,0,z', '9,0,x', '10,0,z', '9,9,x', '10,8,z']) removed.add(k);

/** Smooth curve between two headings (degrees: 0 east, 90 south), as evenly spaced points. */
export function curve(a, ha, b, hb) {
  const r = Math.PI / 180, k = Math.hypot(b.x - a.x, b.z - a.z) * 0.39;
  const p = [[a.x, a.z], [a.x + Math.cos(ha * r) * k, a.z + Math.sin(ha * r) * k], [b.x - Math.cos(hb * r) * k, b.z - Math.sin(hb * r) * k], [b.x, b.z]];
  const at = (t) => {
    const u = 1 - t, w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t], d = [-u * u, u * u - 2 * u * t, 2 * u * t - t * t, t * t];
    const dx = p.reduce((s, q, i) => s + q[0] * d[i], 0), dz = p.reduce((s, q, i) => s + q[1] * d[i], 0), l = Math.hypot(dx, dz);
    return { x: p.reduce((s, q, i) => s + q[0] * w[i], 0), z: p.reduce((s, q, i) => s + q[1] * w[i], 0), dx: dx / l, dz: dz / l };
  };
  // even steps of about five metres
  const fine = Array.from({ length: 401 }, (_, i) => at(i / 400)), cum = [0];
  for (let i = 1; i <= 400; i++) cum.push(cum[i - 1] + Math.hypot(fine[i].x - fine[i - 1].x, fine[i].z - fine[i - 1].z));
  const n = Math.round(cum[400] / 5), out = [];
  for (let q = 0, i = 0; q <= n; q++) {
    const want = (cum[400] * q) / n;
    while (i < 400 && cum[i + 1] < want) i++;
    out.push(q === n ? fine[400] : at((i + (want - cum[i]) / (cum[i + 1] - cum[i])) / 400));
  }
  return out;
}
export const FLYOVER = { row: 6, from: 1, to: 8, y: 17.5, half: 4.4 };

/** Where the flyover forks: this branch swings south-east and lands at the mall. */
export const BRANCH = curve({ x: colX[7] + 6, z: rowZ[6] }, 0, { x: colX[8] - 15, z: rowZ[7] - 15 }, 52);

export const nodes = [];
export const edges = [];
export const nodeAt = (i, j) => nodes[j * COLS + i];
for (let j = 0; j < ROWS; j++)
  for (let i = 0; i < COLS; i++)
    nodes.push({ id: nodes.length, i, j, x: colX[i], z: rowZ[j], y: nodeH[j][i], links: [], busy: null, busyUntil: 0 });

function link(a, b, dir, pts) {
  const e = { id: edges.length, a, b, dir, pts, cum: [0] };
  for (let k = 1; k < pts.length; k++) e.cum.push(e.cum[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z));
  e.len = e.cum[pts.length - 1];
  e.flyover = dir === 'x' && a.j === FLYOVER.row && a.i >= FLYOVER.from && b.i <= FLYOVER.to;
  e.inA = e.inB = CURB; // how far from each node the lanes start
  edges.push(e);
  a.links.push({ node: b, edge: e });
  b.links.push({ node: a, edge: e });
  return e;
}
const straight = (a, b) => [
  { x: a.x, z: a.z, dx: Math.sign(b.x - a.x), dz: Math.sign(b.z - a.z) },
  { x: b.x, z: b.z, dx: Math.sign(b.x - a.x), dz: Math.sign(b.z - a.z) },
];
const streetX = new Uint8Array(COLS * ROWS), streetZ = new Uint8Array(COLS * ROWS);
for (let j = 0; j < ROWS; j++)
  for (let i = 0; i < COLS; i++) {
    const n = nodeAt(i, j);
    if (i < COLS - 1 && !removed.has(edgeKey(i, j, 'x'))) {
      link(n, nodeAt(i + 1, j), 'x', straight(n, nodeAt(i + 1, j)));
      streetX[j * COLS + i] = 1;
    }
    if (j < ROWS - 1 && !removed.has(edgeKey(i, j, 'z'))) {
      link(n, nodeAt(i, j + 1), 'z', straight(n, nodeAt(i, j + 1)));
      streetZ[j * COLS + i] = 1;
    }
  }
/** Grid nodes whose streets were all taken away. */
export const isNodeRemoved = (i, j) => !GRID_LINKS[j * COLS + i];
const GRID_LINKS = nodes.map((n) => n.links.length);

/** Within `half` of the centre line of a grid street that exists? */
export function onStreet(x, z, half) {
  let i = 0, j = 0;
  while (i < COLS - 1 && x > (colX[i] + colX[i + 1]) / 2) i++;
  while (j < ROWS - 1 && z > (rowZ[j] + rowZ[j + 1]) / 2) j++;
  const nx = Math.abs(x - colX[i]) < half, nz = Math.abs(z - rowZ[j]) < half;
  if (nx && nz) return GRID_LINKS[j * COLS + i] > 0;
  if (nz) return i < COLS - 1 && x > colX[i] ? !!streetX[j * COLS + i] : i > 0 && !!streetX[j * COLS + i - 1];
  if (nx) return j < ROWS - 1 && z > rowZ[j] ? !!streetZ[j * COLS + i] : j > 0 && !!streetZ[(j - 1) * COLS + i];
  return false;
}

// ---- avenues. A stop is a grid node [i, j] or a junction of our own, with the heading there
// in degrees (0 east, 90 south).
const extra = (x, z, r) => {
  const n = { id: nodes.length, i: -1, j: -1, x, z, y: terrain(x, z), links: [], busy: null, busyUntil: 0, disc: r };
  nodes.push(n);
  return n;
};
/** The two grand avenues cross in the middle of Midtown. */
export const CIRCUS = extra((colX[4] + colX[5]) / 2, (rowZ[4] + rowZ[5]) / 2, 19);
const Q = Math.SQRT1_2;
/** Halfway round the north-west bend, where Broadway begins. */
export const CRESCENT = extra(colX[1] - Q * COL_GAPS[0], rowZ[1] - Q * ROW_GAPS[0], 13);
export const AVENUES = [
  { name: 'Broadway', stops: [[CRESCENT, 45], [1, 1, 55], [2, 2, 36], [3, 3, 55], [4, 4, 37], [CIRCUS, 44], [5, 5, 53], [6, 6, 36], [7, 7, 55], [8, 8, 37], [9, 9, 48]] },
  { name: 'Sunset Boulevard', stops: [[1, 8, -36], [2, 7, -55], [3, 6, -36], [4, 5, -53], [CIRCUS, -42], [5, 4, -36], [6, 3, -54], [7, 2, -36], [8, 1, -54], [9, 0, -34]] },
  { name: 'The Crescent', stops: [[1, 0, 180], [CRESCENT, 135], [0, 1, 90]] },
  { name: 'Lookout Bend', stops: [[9, 0, 0], [10, 1, 90]] },
  { name: 'Container Bend', stops: [[10, 8, 90], [9, 9, 180]] },
  { name: 'Chapel Rise', stops: [[0, 4, -46], [1, 3, -46], [2, 2, -20]] },
  { name: 'Pier Way', stops: [[0, 5, 52], [1, 6, 16]] },
  { name: 'Beacon Way', stops: [[0, 8, -52], [1, 7, -18]] },
  { name: 'Hillcrest Drive', stops: [[4, 0, 22], [5, 1, 46], [6, 2, 72]] },
  { name: 'Stadium Way', stops: [[8, 3, 24], [9, 4, 45], [10, 5, 72]] },
];
const wideOpen = (e, s) => {
  // has the avenue, with both its kerbs, left every street it touches?
  const p = along(e, s, {});
  return [-ROAD, 0, ROAD].every((o) => {
    const x = p.x - p.dz * o, z = p.z + p.dx * o;
    return !onStreet(x, z, ROAD + 0.05) && nodes.every((n) => !n.disc || Math.hypot(n.x - x, n.z - z) > n.disc);
  });
};
for (const av of AVENUES) {
  av.edges = [];
  const stop = (s) => (s.length === 3 ? [nodeAt(s[0], s[1]), s[2]] : s);
  for (let k = 1; k < av.stops.length; k++) {
    const [a, ha] = stop(av.stops[k - 1]), [b, hb] = stop(av.stops[k]);
    const e = link(a, b, 'c', curve(a, ha, b, hb));
    // where the painted lanes begin and end; before that it is open junction
    e.mouthA = e.mouthB = CURB + 0.5;
    while (e.mouthA < e.len / 2 && !wideOpen(e, e.mouthA)) e.mouthA += 0.5;
    while (e.mouthB < e.len / 2 && !wideOpen(e, e.len - e.mouthB)) e.mouthB += 0.5;
    e.inA = Math.min(26, e.mouthA);
    e.inB = Math.min(26, e.mouthB);
    e.box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const p of e.pts) {
      e.box.x0 = Math.min(e.box.x0, p.x - WALK);
      e.box.x1 = Math.max(e.box.x1, p.x + WALK);
      e.box.z0 = Math.min(e.box.z0, p.z - WALK);
      e.box.z1 = Math.max(e.box.z1, p.z + WALK);
    }
    // tightest radius, for anything that has to stand along the curve
    e.R = Infinity;
    for (let q = 1; q < e.pts.length; q++) e.R = Math.min(e.R, (e.cum[q] - e.cum[q - 1]) / Math.max(1e-6, Math.acos(Math.min(1, e.pts[q].dx * e.pts[q - 1].dx + e.pts[q].dz * e.pts[q - 1].dz))));
    av.edges.push(e);
  }
}
export const avenues = AVENUES.flatMap((a) => a.edges);

/** Point `s` metres from node a on the centre line, with the unit direction there. */
export function along(e, s, out) {
  const { pts, cum } = e;
  let k = 1;
  while (k < pts.length - 1 && cum[k] < s) k++;
  const p = pts[k - 1], q = pts[k], t = clamp((s - cum[k - 1]) / (cum[k] - cum[k - 1]), 0, 1);
  out.x = p.x + (q.x - p.x) * t;
  out.z = p.z + (q.z - p.z) * t;
  const dx = p.dx + (q.dx - p.dx) * t, dz = p.dz + (q.dz - p.dz) * t, l = Math.hypot(dx, dz);
  out.dx = dx / l;
  out.dz = dz / l;
  return out;
}
/** Distance to the nearest avenue centre line, or 99 when none is close. */
export function avenueDist(x, z) {
  let best = 99 * 99;
  for (const e of avenues) {
    const { box, pts } = e;
    if (x < box.x0 || x > box.x1 || z < box.z0 || z > box.z1) continue;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1], dx = pts[k].x - a.x, dz = pts[k].z - a.z;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
      const qx = a.x + dx * t - x, qz = a.z + dz * t - z;
      best = Math.min(best, qx * qx + qz * qz);
    }
  }
  for (const n of [CIRCUS, CRESCENT]) {
    const d = Math.max(0, Math.hypot(n.x - x, n.z - z) - n.disc + ROAD);
    best = Math.min(best, d * d);
  }
  return Math.sqrt(best);
}
/** On asphalt? */
export function isRoad(x, z) {
  if (x > ARENA_X) return true;
  if (z > Z1 + CURB || x < X0 - CURB) return false;
  return onStreet(x, z, ROAD) || avenueDist(x, z) < ROAD;
}
/** Asphalt, pavement, plaza or quay: anything that does not slow the car. */
export function isPaved(x, z) {
  if (x > ARENA_X) return true;
  if (x < BEACH_EDGE) return false;
  if (z > Z1 || x < X0) return true;
  if (onStreet(x, z, CURB)) return true;
  let i = 0, j = 0;
  while (i < COLS - 2 && x > colX[i + 1]) i++;
  while (j < ROWS - 2 && z > rowZ[j + 1]) j++;
  if (!'VRFOP'.includes(DISTRICT[j][i])) return true;
  // the park's paths
  if (DISTRICT[j][i] === 'P' && (Math.abs(x - colX[7]) < 5 || Math.abs(z - rowZ[3]) < 5)) return true;
  return avenueDist(x, z) < WALK;
}

/** Closest point on any street centre line. */
export function nearestStreet(x, z) {
  let best = null;
  let bd = Infinity;
  for (const e of edges)
    for (let k = 1; k < e.pts.length; k++) {
      const a = e.pts[k - 1], b = e.pts[k];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const d = Math.hypot(px - x, pz - z);
      if (d < bd) {
        bd = d;
        best = { edge: e, s: e.cum[k - 1] + t * (e.cum[k] - e.cum[k - 1]), x: px, z: pz, d };
      }
    }
  return best;
}
/** The part of an edge's centre line between two distances, as points, in travel order. */
function stretch(e, from, to, out) {
  const n = e.pts.length;
  if (from < to) for (let k = 1; k < n - 1; k++) e.cum[k] > from + 1 && e.cum[k] < to - 1 && out.push({ x: e.pts[k].x, z: e.pts[k].z });
  else for (let k = n - 2; k > 0; k--) e.cum[k] < from - 1 && e.cum[k] > to + 1 && out.push({ x: e.pts[k].x, z: e.pts[k].z });
}

/** Shortest street route between two world points, as a list of {x, z}. */
export function findRoute(ax, az, bx, bz) {
  const s = nearestStreet(ax, az);
  const g = nearestStreet(bx, bz);
  const path = [{ x: s.x, z: s.z }];
  if (s.edge === g.edge) {
    stretch(s.edge, s.s, g.s, path);
    path.push({ x: g.x, z: g.z });
    return path;
  }
  const cost = new Float64Array(nodes.length).fill(Infinity);
  const prev = new Array(nodes.length).fill(null);
  const done = new Uint8Array(nodes.length);
  cost[s.edge.a.id] = s.s;
  cost[s.edge.b.id] = s.edge.len - s.s;
  for (;;) {
    let u = -1;
    let bc = Infinity;
    for (let k = 0; k < nodes.length; k++)
      if (!done[k] && cost[k] < bc) {
        bc = cost[k];
        u = k;
      }
    if (u < 0) break;
    done[u] = 1;
    for (const l of nodes[u].links) {
      const c = bc + l.edge.len;
      if (c < cost[l.node.id]) {
        cost[l.node.id] = c;
        prev[l.node.id] = { node: nodes[u], edge: l.edge };
      }
    }
  }
  const ca = cost[g.edge.a.id] + g.s;
  const cb = cost[g.edge.b.id] + g.edge.len - g.s;
  const end = ca < cb ? g.edge.a : g.edge.b, hops = [];
  for (let n = end; prev[n.id]; n = prev[n.id].node) hops.push({ n, e: prev[n.id].edge });
  const first = hops.length ? prev[hops[hops.length - 1].n.id].node : end;
  stretch(s.edge, s.s, first === s.edge.a ? 0 : s.edge.len, path);
  path.push({ x: first.x, z: first.z });
  for (let k = hops.length - 1; k >= 0; k--) {
    const { n, e } = hops[k];
    stretch(e, n === e.b ? 0 : e.len, n === e.b ? e.len : 0, path);
    path.push({ x: n.x, z: n.z });
  }
  stretch(g.edge, end === g.edge.a ? 0 : g.edge.len, g.s, path);
  path.push({ x: g.x, z: g.z });
  return path;
}
export function routeLength(path) {
  let d = 0;
  for (let i = 1; i < path.length; i++) d += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  return d;
}

// ------------------------------------------------------------------ landmarks
// block [i, j], side = street the entrance faces. w/d = footprint (0 = whole block).
export const LANDMARKS = [
  { id: 'pier', name: 'Sunset Pier', block: [-1, 5], side: 'W', color: '#ff5d8f' },
  { id: 'surf', name: 'Wipeout Surf Shack', block: [0, 2], side: 'W', w: 30, d: 20, color: '#19c3b2' },
  { id: 'lighthouse', name: 'Old Salt Lighthouse', block: [0, 8], side: 'W', w: 34, d: 34, color: '#ff4b33' },
  { id: 'pizza', name: 'Mega Slice Pizza', block: [2, 3], side: 'S', w: 32, d: 24, color: '#ff4b33' },
  { id: 'observatory', name: 'Starlight Observatory', block: [4, 1], side: 'S', w: 0, d: 0, color: '#8f6bff' },
  { id: 'church', name: 'St. Clutch Cathedral', block: [2, 1], side: 'E', w: 0, d: 0, color: '#c8b48a' },
  { id: 'park', name: 'Golden Pond Park', block: [6, 3], side: 'S', span: 2, color: '#55c23a' },
  { id: 'hospital', name: 'Mercy Me Hospital', block: [8, 2], side: 'E', w: 0, d: 0, color: '#ff4b6b' },
  { id: 'chicken', name: "Bucket O' Cluck", block: [7, 0], side: 'S', w: 32, d: 24, color: '#ff8a1f' },
  { id: 'museum', name: 'Museum of Cool', block: [4, 3], side: 'S', w: 0, d: 0, color: '#c8b48a' },
  { id: 'tower', name: 'Skyline Tower', block: [4, 5], side: 'N', w: 0, d: 0, color: '#2f9bff' },
  { id: 'hotel', name: 'Hotel Fantastico', block: [2, 5], side: 'N', w: 0, d: 0, color: '#ff5d8f' },
  { id: 'cityhall', name: 'City Hall', block: [6, 5], side: 'N', w: 0, d: 0, color: '#c8b48a' },
  { id: 'burger', name: 'Burger Rocket', block: [8, 4], side: 'N', w: 32, d: 24, color: '#ff8a1f' },
  { id: 'stadium', name: 'Thunder Dome Stadium', block: [8, 5], side: 'N', span: 2, color: '#2f9bff' },
  { id: 'records', name: 'Loud Records', block: [1, 6], side: 'S', w: 30, d: 22, color: '#8f6bff' },
  { id: 'arcade', name: 'Pixel Palace Arcade', block: [3, 7], side: 'N', w: 32, d: 24, color: '#ff2fa8' },
  { id: 'station', name: 'Union Station', block: [6, 7], side: 'N', w: 0, d: 0, color: '#c8743a' },
  { id: 'mall', name: 'Mega Mall', block: [8, 7], side: 'N', w: 0, d: 0, color: '#19c3b2' },
  { id: 'harbor', name: 'Harbor Terminal', block: [4, 9], side: 'N', color: '#2f9bff' },
];
export const landmarkById = Object.fromEntries(LANDMARKS.map((l) => [l.id, l]));

/** Outward direction for a block side. */
export const SIDE_DIR = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };

for (const L of LANDMARKS) {
  const [i, j] = L.block;
  const span = L.span || 1;
  const cx = i < 0 ? X0 : (colX[i] + colX[Math.min(i + span, COLS - 1)]) / 2;
  const cz = j >= ROWS - 1 ? Z1 : (rowZ[j] + rowZ[j + 1]) / 2;
  // Stop zone centre: on the street, hugging the kerb in front of the entrance.
  const off = ROAD - 3.4;
  let z;
  if (L.id === 'pier') z = { x: X0 - off, z: (rowZ[4] + rowZ[5]) / 2 + 14, dir: 'z' };
  else if (L.id === 'harbor') z = { x: (colX[4] + colX[5]) / 2, z: Z1 + off, dir: 'x' };
  else if (L.id === 'park') z = { x: (colX[6] + colX[7]) / 2, z: rowZ[4] - off, dir: 'x' };
  else if (L.id === 'stadium') z = { x: (colX[8] + colX[9]) / 2, z: rowZ[5] + off, dir: 'x' };
  else if (L.side === 'N') z = { x: cx, z: rowZ[j] + off, dir: 'x' };
  else if (L.side === 'S') z = { x: cx, z: rowZ[j + 1] - off, dir: 'x' };
  else if (L.side === 'W') z = { x: colX[i] + off, z: cz, dir: 'z' };
  else z = { x: colX[i + 1] - off, z: cz, dir: 'z' };
  z.y = terrain(z.x, z.z);
  z.half = 13; // along the street
  z.wide = 4.6; // across
  L.zone = z;
}
