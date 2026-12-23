// Turns the plan in layout.js into geometry, colliders and prop placements.
import * as L from './layout.js';
import { terrain, colX, rowZ, COLS, ROWS, ROAD, CURB, nodes, edges, DISTRICT, LANDMARKS, FLYOVER } from './layout.js';
import { makeRng, clamp, lerp } from '../core/util.js';
import { signUV, boardUV, BOARD_COUNT } from './textures.js';
import { buildLandmark } from './landmarks.js';
import { shade } from './builder.js';
import { MURALS, MURAL_BG, muralUV, floorUV } from './art.js';
import { rooftops, bunting } from './decor.js';
import { asphaltCells, corridorCells, hitsCorridor, kerbFace, lay, meets, openSpans, paintAvenues, subtract, touchesAvenue, worldUV } from './paint.js';

const UP = 0.12; // pavements and lots sit this much above the asphalt
const YAW = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };
const GROUND = { V: ['grass', '#86c25a'], R: ['grass', '#8cc65e'], F: ['grass', '#6fae4b'], O: ['grass', '#7dba52'], P: ['grass', '#7cc653'], B: ['pave', '#fff3dc'], C: ['concrete', '#c9c3b8'], D: ['pave', '#dfe3ea'], S: ['pave', '#e9e2d6'], L: ['concrete', '#8d909b'], W: ['concrete', '#b9b5ab'] };
const PASTEL = ['#ff9eb5', '#8fe0cf', '#ffd36e', '#a4c6ff', '#ffb07a', '#c8a6ff', '#93d998', '#fff0d2', '#ff8d7d', '#7fd3f0'];
const SHOPCOL = ['#ffd9a0', '#f7b29b', '#ffe9b8', '#b9e2d4', '#f3c6d3', '#cfd8f5', '#f5efe2', '#e8a27c', '#d98f6a'];
const TOWER = ['#8fc7ee', '#b3e0f2', '#9fb7e8', '#c9f0ec', '#e9eef5', '#7fb2dd', '#ffe2b8', '#f3cdb3'];
const AWN = ['#e8332a', '#1f9e8f', '#ff9a1f', '#2f7fe0', '#d6358c', '#3aa845'];

export function buildCity(b, world, props) {
  const rng = makeRng(20261);
  // blank walls and flat roofs are noted down as the buildings go up, and decorated at the end
  const ctx = { b, world, props, rng, UP, walls: [], roofs: [] };
  streets(ctx);
  paintAvenues(b, UP);
  blocks(ctx);
  shore(ctx);
  flyover(ctx);
  flyoverBranch(ctx);
  circusArch(ctx);
  stunts(ctx);
  furniture(ctx);
  murals(ctx);
  rooftops(ctx);
  bunting(ctx);
  return ctx;
}

// -------------------------------------------------------------------- streets
function strip(b, mat, x0, z0, x1, z1, color, lift, uv = 4, cells = asphaltCells) {
  // an avenue runs through here: lay only what it leaves
  const cut = touchesAvenue(x0, z0, x1, z1, cells);
  if (cut.length) return lay(b, mat, subtract([[[x0, z0], [x1, z0], [x1, z1], [x0, z1]]], cut), lift, color, worldUV(uv));
  // quad following the terrain; long axis is linear so one quad is exact
  const y = (x, z) => terrain(x, z) + lift;
  b.at().quad(mat, [x0, y(x0, z1), z1], [x1, y(x1, z1), z1], [x1, y(x1, z0), z0], [x0, y(x0, z0), z0], color, [
    x0 / uv, -z1 / uv, x1 / uv, -z1 / uv, x1 / uv, -z0 / uv, x0 / uv, -z0 / uv,
  ]);
}
function curbFace(b, ax, az, bx, bz) {
  for (const [s, t] of openSpans(ax, az, bx, bz, asphaltCells)) kerbFace(b, lerp(ax, bx, s), lerp(az, bz, s), lerp(ax, bx, t), lerp(az, bz, t), UP);
}
function streets({ b }) {
  for (const e of edges) {
    if (e.dir === 'c') continue; // see paintAvenues
    const { a, b: n } = e;
    if (e.dir === 'x') {
      const x0 = a.x + CURB, x1 = n.x - CURB, z = a.z;
      const y0 = a.y, y1 = n.y, r = Math.round((x1 - x0) / 16);
      b.at().quad('road', [x0, y0, z - ROAD], [x0, y0, z + ROAD], [x1, y1, z + ROAD], [x1, y1, z - ROAD], '#fff', [0, 0, 1, 0, 1, r, 0, r]);
      for (const s of [-1, 1]) {
        strip(b, 'pave', x0, s < 0 ? z - CURB : z + ROAD, x1, s < 0 ? z - ROAD : z + CURB, '#fff', UP);
        curbFace(b, x0, z + s * ROAD, x1, z + s * ROAD);
      }
    } else {
      const z0 = a.z + CURB, z1 = n.z - CURB, x = a.x;
      const y0 = a.y, y1 = n.y, r = Math.round((z1 - z0) / 16);
      b.at().quad('road', [x - ROAD, y1, z1], [x + ROAD, y1, z1], [x + ROAD, y0, z0], [x - ROAD, y0, z0], '#fff', [0, 0, 1, 0, 1, r, 0, r]);
      for (const s of [-1, 1]) {
        strip(b, 'pave', s < 0 ? x - CURB : x + ROAD, z0, s < 0 ? x - ROAD : x + CURB, z1, '#fff', UP);
        curbFace(b, x + s * ROAD, z0, x + s * ROAD, z1);
      }
    }
  }
  for (const n of nodes) {
    if (n.disc) continue; // avenue junctions are painted with the avenues
    const { x, z, y } = n;
    if (L.isNodeRemoved(n.i, n.j)) {
      const green = n.i === 7;
      strip(b, green ? 'grass' : 'pave', x - CURB, z - CURB, x + CURB, z + CURB, green ? '#7cc653' : '#e9e2d6', UP, 8);
      continue;
    }
    // every few junctions carries a road painting, with rainbow crossings around it
    const art = (n.i * 5 + n.j * 3) % 7 === 0 ? (n.i + n.j) % 4 : -1;
    b.at(x, y, z).rect(art < 0 ? 'cross' : 'floor', [-ROAD, 0, ROAD], [ROAD, 0, ROAD], [ROAD, 0, -ROAD], [-ROAD, 0, -ROAD], '#fff', ...(art < 0 ? [] : floorUV(art)));
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x0 = sx < 0 ? x - CURB : x + ROAD, z0 = sz < 0 ? z - CURB : z + ROAD;
      strip(b, 'pave', x0, z0, x0 + 4, z0 + 4, '#fff', UP);
    }
    const has = { E: 0, W: 0, N: 0, S: 0 };
    for (const l of n.links) if (l.edge.dir !== 'c') has[l.node.x > x + 1 ? 'E' : l.node.x < x - 1 ? 'W' : l.node.z > z ? 'S' : 'N'] = 1;
    for (const [side, yaw] of Object.entries(YAW)) {
      b.at(x, y, z, yaw);
      if (has[side]) b.rect(art < 0 ? 'zebra' : 'rainbow', [-ROAD, 0, CURB], [ROAD, 0, CURB], [ROAD, 0, ROAD], [-ROAD, 0, ROAD], '#fff');
      else {
        const [dx, dz] = L.SIDE_DIR[side], ns = dx === 0;
        const cx = x + dx * 10, cz = z + dz * 10, kx = x + dx * ROAD, kz = z + dz * ROAD;
        strip(b, 'pave', cx - (ns ? ROAD : 2), cz - (ns ? 2 : ROAD), cx + (ns ? ROAD : 2), cz + (ns ? 2 : ROAD), '#fff', UP);
        curbFace(b, kx - (ns ? ROAD : 0), kz - (ns ? 0 : ROAD), kx + (ns ? ROAD : 0), kz + (ns ? 0 : ROAD));
      }
    }
    b.at();
  }
  // corridors with no street (inside park and stadium)
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS; i++) {
      const n = L.nodeAt(i, j);
      const col = i === 7 || (i === 6 && j === 3) || (i === 8 && j < 5) ? ['grass', '#7cc653'] : ['pave', '#e9e2d6'];
      const linked = (di, dj) => n.links.some((l) => l.edge.dir !== 'c' && l.node.i === i + di && l.node.j === j + dj);
      if (i < COLS - 1 && !linked(1, 0)) strip(b, col[0], n.x + CURB, n.z - CURB, colX[i + 1] - CURB, n.z + CURB, col[1], UP, 8);
      if (j < ROWS - 1 && !linked(0, 1)) strip(b, col[0], n.x - CURB, n.z + CURB, n.x + CURB, rowZ[j + 1] - CURB, col[1], UP, 8);
    }
}

// --------------------------------------------------------------------- blocks
function patch(b, mat, x0, z0, x1, z1, color, uv = 8) {
  const flat = Math.abs(terrain(x0, z0) - terrain(x1, z1)) + Math.abs(terrain(x1, z0) - terrain(x0, z1)) < 0.05;
  const n = flat ? 1 : 6;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      strip(b, mat, lerp(x0, x1, i / n), lerp(z0, z1, j / n), lerp(x0, x1, (i + 1) / n), lerp(z0, z1, (j + 1) / n), color, UP, uv, corridorCells);
}

function blocks(ctx) {
  const { b, rng } = ctx;
  for (let j = 0; j < ROWS - 1; j++)
    for (let i = 0; i < COLS - 1; i++) {
      const k = DISTRICT[j][i];
      const R = { x0: colX[i] + CURB, x1: colX[i + 1] - CURB, z0: rowZ[j] + CURB, z1: rowZ[j + 1] - CURB };
      const [gm, gc] = GROUND[k];
      patch(b, gm, R.x0, R.z0, R.x1, R.z1, gc);
      if (k === 'P') {
        parkBlock(ctx, R);
        continue;
      }
      if (k === 'S') continue;
      if (k === 'L') {
        parkingLot(ctx, R);
        continue;
      }
      const lm = LANDMARKS.find((l) => l.block[0] === i && l.block[1] === j);
      if (lm && !lm.w) {
        landmark(ctx, lm, R);
        blockTrees(ctx, R, 5);
        continue;
      }
      let reserved = null;
      if (lm) reserved = landmark(ctx, lm, R);
      if ((i === FLYOVER.to - 1 && j === FLYOVER.row) || touchesAvenue(R.x0, R.z0, R.x1, R.z1, corridorCells).length) avenueBlock(ctx, R, k, reserved);
      else genericBlock(ctx, R, k, reserved);
    }
  for (const id of ['stadium', 'park', 'pier', 'harbor']) {
    const lm = L.landmarkById[id];
    if (id === 'stadium') landmark(ctx, lm, { x0: colX[8] + CURB, x1: colX[10] - CURB, z0: rowZ[5] + CURB, z1: rowZ[7] - CURB });
    else buildLandmark(ctx, lm, null);
  }
}

function landmark(ctx, lm, R) {
  const { side } = lm;
  const ns = side === 'N' || side === 'S';
  const w = lm.w || (ns ? R.x1 - R.x0 : R.z1 - R.z0) - 4;
  const d = lm.d || (ns ? R.z1 - R.z0 : R.x1 - R.x0) - 4;
  let cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2;
  if (lm.w) {
    if (side === 'N') cz = R.z0 + d / 2 + 1;
    if (side === 'S') cz = R.z1 - d / 2 - 1;
    if (side === 'W') cx = R.x0 + d / 2 + 1;
    if (side === 'E') cx = R.x1 - d / 2 - 1;
  }
  const hx = (ns ? w : d) / 2, hz = (ns ? d : w) / 2;
  const f = L.SIDE_DIR[side];
  const y = terrain(cx + f[0] * hx, cz + f[1] * hz) + UP;
  const rect = { x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz };
  const low = Math.min(terrain(rect.x0, rect.z0), terrain(rect.x1, rect.z0), terrain(rect.x0, rect.z1), terrain(rect.x1, rect.z1)) - y - 1;
  const yaw = YAW[side];
  const c = Math.round(Math.cos(yaw)), s = Math.round(Math.sin(yaw));
  buildLandmark(ctx, lm, {
    w, d, y, low, yaw, cx, cz,
    /** collider in the landmark's local frame (front = +z) */
    solid(x0, z0, x1, z1, h, y0 = low - 4) {
      const ax = cx + x0 * c + z0 * s, az = cz - x0 * s + z0 * c, bx = cx + x1 * c + z1 * s, bz = cz - x1 * s + z1 * c;
      ctx.world.addSolid(ax, az, bx, bz, y + y0, y + h, 'building');
    },
    pt(x, z) {
      return [cx + x * c + z * s, cz - x * s + z * c];
    },
  });
  return rect;
}

const overlaps = (r, q, m = 0) => q && r.x0 < q.x1 + m && r.x1 > q.x0 - m && r.z0 < q.z1 + m && r.z1 > q.z0 - m;

function genericBlock(ctx, R, k, reserved) {
  const { rng } = ctx;
  const depth = k === 'D' ? 25 : k === 'W' ? 24 : 18;
  const [wMin, wMax] = { V: [8.5, 10], R: [13, 17], F: [15, 20], B: [13, 20], C: [13, 21], D: [22, 32], W: [26, 36] }[k];
  const alley = !reserved && 'BCDW'.includes(k) && rng.chance(0.85);
  const gapP = { V: 0.12, R: 0.9, F: 1, B: 0.25, C: 0.12, D: 0.25, W: 0.6 }[k];
  const alleyX = (R.x0 + R.x1) / 2 + rng.range(-4, 4);
  const run = (side) => {
    const ns = side === 'N' || side === 'S';
    let a = ns ? R.x0 : R.z0 + depth, end = ns ? R.x1 : R.z1 - depth;
    if (!ns && end - a < wMin) return;
    a += 0.6;
    end -= 0.6;
    while (end - a >= wMin * 0.85) {
      let w = rng.range(wMin, wMax);
      if (end - a - w < wMin * 0.85) w = end - a;
      if (w > wMax * 1.35) w /= 2;
      const d = depth - rng.range(0.5, k === 'V' ? 2 : 4);
      const r =
        side === 'N' ? { x0: a, x1: a + w, z0: R.z0 + 0.8, z1: R.z0 + d } :
        side === 'S' ? { x0: a, x1: a + w, z0: R.z1 - d, z1: R.z1 - 0.8 } :
        side === 'W' ? { x0: R.x0 + 0.8, x1: R.x0 + d, z0: a, z1: a + w } :
        { x0: R.x1 - d, x1: R.x1 - 0.8, z0: a, z1: a + w };
      if (alley && ns && a < alleyX + 6 && a + w > alleyX - 6) {
        if (alleyX - 6 - a > wMin * 0.85) r.x1 = alleyX - 6;
        else {
          a = alleyX + 6;
          continue;
        }
        a = alleyX + 6;
      } else a += w + (rng.chance(gapP) ? rng.range(1.5, 4) : 0);
      if (overlaps(r, reserved, 1)) {
        // trim to whichever side of the landmark still has room
        const lo = ns ? 'x0' : 'z0', hi = ns ? 'x1' : 'z1';
        if (reserved[lo] - 1.5 - r[lo] > wMin * 0.7) r[hi] = reserved[lo] - 1.5;
        else if (r[hi] - reserved[hi] - 1.5 > wMin * 0.7) r[lo] = reserved[hi] + 1.5;
        else continue;
        if (overlaps(r, reserved, 0.5)) continue;
      }
      building(ctx, r, side, k);
    }
  };
  ['N', 'S', 'W', 'E'].forEach(run);
  // courtyard clutter
  const cx = (R.x0 + R.x1) / 2, cz = (R.z0 + R.z1) / 2;
  if ('VRF'.includes(k)) {
    for (let t = 0; t < 7; t++) {
      const x = cx + rng.range(-9, 9), z = cz + rng.range(-9, 9);
      if (ctx.world.isFree(x, z, 1.5)) ctx.props.add(k === 'F' ? 'pine' : 'tree', x, z, { s: rng.range(0.8, 1.2) });
    }
  } else if (!alley) for (let t = 0; t < 5; t++) ctx.props.add('dumpster', cx + rng.range(-14, 14), cz + rng.range(-8, 8), { yaw: rng() * 3 });
  else {
    // a cut-through: painted arrows down the middle, clutter against the walls
    for (let z = R.z0 + 7; z < R.z1 - 6; z += 13) arrow(ctx.b, alleyX, z);
    for (let t = 0; t < 7; t++) ctx.props.add(rng.pick(['boxes', 'trash', 'boxes', 'dumpster']), alleyX + (rng.chance(0.5) ? 1 : -1) * rng.range(4.4, 5.2), rng.range(R.z0 + 6, R.z1 - 6), { yaw: rng.chance(0.5) ? 0 : Math.PI / 2 });
  }
}

/** Neon sign / board quad with a backing box, in the current local frame. */
export function signBoard(b, k, x, y, z, w, h, frame = '#2b2433') {
  b.box('flat', x - w / 2 - 0.15, y - 0.15, z - 0.35, x + w / 2 + 0.15, y + h + 0.15, z, frame);
  b.rect('sign', [x - w / 2, y, z + 0.07], [x + w / 2, y, z + 0.07], [x + w / 2, y + h, z + 0.07], [x - w / 2, y + h, z + 0.07], '#fff', ...signUV(k));
}
export function billboard(b, k, x, y, z, w, h) {
  for (const s of [-0.35, 0.35]) b.box('flat', x + s * w - 0.15, y, z - 0.9, x + s * w + 0.15, y + 2.2, z - 0.6, '#59606b');
  const back = MURAL_BG[k % MURALS], x0 = x - w / 2 - 0.25, n = Math.max(3, Math.round(w / 1.6));
  b.box('flat', x0, y + 2, z - 0.55, x + w / 2 + 0.25, y + 2.5 + h, z - 0.1, '#2a1f45');
  // the back gets painted too: slanted stripes
  for (let i = 0; i < n; i++) {
    const s = (w + 0.5 - h * 0.4) / n, a = x0 + i * s, y0 = y + 2.12, y1 = y + 2.38 + h;
    b.quad('flat', [a + s, y0, z - 0.6], [a, y0, z - 0.6], [a + h * 0.4, y1, z - 0.6], [a + s + h * 0.4, y1, z - 0.6], i % 2 ? back : '#fff3dc');
  }
  b.rect('board', [x - w / 2, y + 2.25, z], [x + w / 2, y + 2.25, z], [x + w / 2, y + 2.25 + h, z], [x - w / 2, y + 2.25 + h, z], '#fff', ...boardUV(k % BOARD_COUNT));
}
export function awning(b, x0, x1, y, z, color) {
  const n = Math.max(2, Math.round((x1 - x0) / 1.1));
  for (let k = 0; k < n; k++) {
    const a = lerp(x0, x1, k / n), c = lerp(x0, x1, (k + 1) / n), col = k % 2 ? '#fff8ea' : color;
    b.quad('flat', [a, y - 0.9, z + 1.6], [c, y - 0.9, z + 1.6], [c, y, z], [a, y, z], col);
    b.quad('flat2', [a, y - 1.25, z + 1.6], [c, y - 1.25, z + 1.6], [c, y - 0.9, z + 1.6], [a, y - 0.9, z + 1.6], col);
  }
}

/** Painted arrow pointing both ways along an alley. */
function arrow(b, x, z) {
  const y = (q) => terrain(x, q) + UP + 0.05;
  for (const s of [-1, 1]) {
    b.at().quad('flat2', [x - 1.1, y(z + s * 0.4), z + s * 0.4], [x + 1.1, y(z + s * 0.4), z + s * 0.4], [x, y(z + s * 2.6), z + s * 2.6], [x, y(z + s * 2.6), z + s * 2.6], '#ffe9a8');
  }
}

/** A block with an avenue running through it: buildings line the curve first, then the streets. */
function avenueBlock(ctx, R, k, reserved) {
  const { rng, props, world } = ctx;
  const circus = L.CIRCUS.x > R.x0 && L.CIRCUS.x < R.x1 && L.CIRCUS.z > R.z0 && L.CIRCUS.z < R.z1;
  let [wMin, wMax] = { V: [8.5, 10], R: [12, 16], F: [13, 18], B: [12, 18], C: [12, 19], D: [15, 26], W: [18, 30], P: [1, 1] }[k];
  if (circus) [wMin, wMax] = [9, 14];
  const deep = { V: 15, R: 13, F: 14, B: 15, C: 16, D: 22, W: 20 }[k];
  const gap = { V: 0.3, R: 3, F: 6, B: 1, C: 0.5, D: 1.2, W: 2 }[k];
  const used = reserved ? [[[reserved.x0 - 1.5, reserved.z0 - 1.5], [reserved.x1 + 1.5, reserved.z0 - 1.5], [reserved.x1 + 1.5, reserved.z1 + 1.5], [reserved.x0 - 1.5, reserved.z1 + 1.5]]] : [];
  // the flyover's branch passes over this block
  for (let q = 1; q < L.BRANCH.length; q++) {
    const m = { x: (L.BRANCH[q].x + L.BRANCH[q - 1].x) / 2, z: (L.BRANCH[q].z + L.BRANCH[q - 1].z) / 2, d: L.BRANCH[q] };
    if (m.x > R.x0 - 8 && m.x < R.x1 && m.z > R.z0 - 8 && m.z < R.z1) used.push(footprint(m.x, m.z, 13, 7, Math.atan2(m.d.dx, m.d.dz)));
  }
  if (circus) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) used.push(footprint(L.CIRCUS.x + dx * 22, L.CIRCUS.z + dz * 22, 3.2, 3.2, 0)); // feet of the arches
  const fits = (p) => p.every(([x, z]) => x > R.x0 + 0.5 && x < R.x1 - 0.5 && z > R.z0 + 0.5 && z < R.z1 - 0.5) && !hitsCorridor(p) && !used.some((q) => meets(p, q));
  /** Try ever smaller footprints with the front centred at (x, z), facing `yaw`. */
  const place = (x, z, w, yaw) => {
    for (const q of circus ? [0.7, 0.55, 0.42] : [1, 0.8, 0.62, 0.48]) {
      const d = deep * q;
      if (d < 7) return 0;
      const cx = x - (Math.sin(yaw) * d) / 2, cz = z - (Math.cos(yaw) * d) / 2;
      const p = footprint(cx, cz, w, d, yaw, 0.35);
      if (!fits(p)) continue;
      used.push(footprint(cx, cz, w, d, yaw, 0.2));
      buildingAt(ctx, cx, cz, w, d, yaw, k);
      return w;
    }
    return 0;
  };
  const inR = (p) => p.x > R.x0 && p.x < R.x1 && p.z > R.z0 && p.z < R.z1;
  for (const e of L.avenues) {
    if (e.box.x0 > R.x1 || e.box.x1 < R.x0 || e.box.z0 > R.z1 || e.box.z1 < R.z0) continue;
    const pt = {};
    for (const side of [-1, 1]) {
      let s = 8;
      while (s < e.len - 8) {
        const want = rng.range(wMin, wMax);
        let done = 0;
        for (const w of [want, (want + wMin) / 2, wMin]) {
          L.along(e, s + w / 2, pt);
          if (!inR(pt)) continue;
          // stand back far enough that the flat front clears the curve
          const off = L.WALK + 0.7 + (e.R ? (w * w) / (8 * e.R) : 0.5);
          done = place(pt.x - pt.dz * side * off, pt.z + pt.dx * side * off, w, Math.atan2(pt.dz * side, -pt.dx * side));
          if (done) break;
        }
        s += done ? done + gap : 2.5;
      }
    }
  }
  for (const side of ['N', 'S', 'W', 'E']) {
    const ns = side === 'N' || side === 'S', end = ns ? R.x1 : R.z1;
    let a = ns ? R.x0 : R.z0;
    while (a < end - wMin) {
      const want = rng.range(wMin, wMax);
      let done = 0;
      for (const w of [want, wMin]) {
        const m = a + 0.9 + w / 2;
        done = place(ns ? m : side === 'W' ? R.x0 + 0.9 : R.x1 - 0.9, ns ? (side === 'N' ? R.z0 + 0.9 : R.z1 - 0.9) : m, w, YAW[side]);
        if (done) break;
      }
      a += done ? done + gap : 2.5;
    }
  }
  // the corners left over become little squares
  const plant = { B: ['palm', 'palm', 'umbrella', 'bench'], C: ['tree', 'cafe', 'bench', 'palm'], D: ['tree', 'cafe', 'bench', 'tree'], W: ['boxes', 'dumpster', 'boxes', 'cone'], V: ['tree', 'blossom', 'tree', 'bench'], R: ['tree', 'tree', 'blossom', 'bench'], F: ['pine', 'pine', 'tree'], P: ['tree'] }[k];
  const spots = [];
  for (let t = 0; t < 90 && spots.length < 15; t++) {
    const x = rng.range(R.x0 + 1.5, R.x1 - 1.5), z = rng.range(R.z0 + 1.5, R.z1 - 1.5), kind = rng.pick(plant), r = 'tree palm pine blossom'.includes(kind) ? 2.2 : 1.2;
    if (L.BRANCH.some((q) => Math.hypot(q.x - x, q.z - z) < 7) || L.avenueDist(x, z) < L.WALK + r * 0.6 || !world.isFree(x, z, r) || spots.some((q) => Math.hypot(q.x - x, q.z - z) < 4.6)) continue;
    spots.push({ x, z });
    props.add(kind, x, z, { yaw: rng() * 6, s: r > 2 ? rng.range(0.8, 1.15) : 1, tint: rng.pick(AWN) });
  }
}

/** Paint the best blank walls: those you can see from a street, spread over the city. */
function murals({ b, world, walls }) {
  const done = [];
  let k = 0;
  for (const w of walls) {
    const dx = Math.sin(w.yaw), dz = Math.cos(w.yaw), h = Math.min(w.y1 - w.y0, 24), wide = w.half * 2 - 0.5;
    if (h < 5.5 || wide < 7) continue;
    if (done.some((q) => Math.hypot(q.x - w.x, q.z - w.z) < 46)) continue;
    const clear = (d) => [-0.8, 0, 0.8].every((s) => world.isFree(w.x + dx * d + dz * s * w.half, w.z + dz * d - dx * s * w.half, 0.8));
    if (![1.6, 4, 7, 10].every(clear)) continue;
    let near = 99;
    for (let d = 2; d < 40; d += 3) if (L.isPaved(w.x + dx * d, w.z + dz * d) && L.isRoad(w.x + dx * d, w.z + dz * d)) near = Math.min(near, d);
    if (near > 34) continue;
    done.push(w);
    const m = k++ % MURALS, side = Math.min(wide, h, 17), W = Math.min(wide, side * 1.12), H = side, cy = w.y0 + (h - H) * 0.35;
    b.at(w.x, 0, w.z, w.yaw);
    b.rect('flat', [-wide / 2, w.y0, 0.1], [wide / 2, w.y0, 0.1], [wide / 2, w.y0 + h, 0.1], [-wide / 2, w.y0 + h, 0.1], MURAL_BG[m]);
    b.rect('mural', [-W / 2, cy, 0.2], [W / 2, cy, 0.2], [W / 2, cy + H, 0.2], [-W / 2, cy + H, 0.2], '#fff', ...muralUV(m));
    b.at();
  }

}

let shopSign = 8;
function building(ctx, r, side, k) {
  const ns = side === 'N' || side === 'S';
  const w = ns ? r.x1 - r.x0 : r.z1 - r.z0, d = ns ? r.z1 - r.z0 : r.x1 - r.x0;
  buildingAt(ctx, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, w, d, YAW[side], k);
}
/** Corners of a footprint, in plan. `yaw` 0 faces south, like Builder.at. */
function footprint(cx, cz, w, d, yaw, m = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw), hw = w / 2 + m, hd = d / 2 + m;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => [cx + x * c + z * s, cz - x * s + z * c]);
}
function buildingAt(ctx, cx, cz, w, d, yaw, k) {
  const { b, world, rng } = ctx;
  const y = terrain(cx + (Math.sin(yaw) * d) / 2, cz + (Math.cos(yaw) * d) / 2) + UP;
  const low = Math.min(...footprint(cx, cz, w, d, yaw).map(([x, z]) => terrain(x, z))) - y - 1;
  b.at(cx, y, cz, yaw);
  const hw = w / 2, hd = d / 2;
  let h;
  ctx.wallTop = 0;
  ctx.flatRoof = null;
  if (k === 'V' || ((k === 'R' || k === 'F') && true)) h = house(ctx, hw, hd, low, k);
  else if (k === 'W') h = warehouse(ctx, hw, hd, low);
  else if (k === 'D') h = tower(ctx, hw, hd, low);
  else h = shop(ctx, hw, hd, low, k);
  world.addBox(cx, cz, w / 2, d / 2, yaw, y + low - 4, y + h, 'building');
  b.at();
  if (k === 'V' || k === 'R' || k === 'F') return;
  if (ctx.flatRoof) ctx.roofs.push({ x: cx, z: cz, yaw, ...ctx.flatRoof, y: y + ctx.flatRoof.y, k });
  const c = Math.cos(yaw), s = Math.sin(yaw), base = k === 'W' ? 1 : 0.6;
  // the two sides and the back
  for (const [t, half, off] of [[Math.PI / 2, hd, hw], [-Math.PI / 2, hd, hw], [Math.PI, hw, hd]]) {
    const lx = Math.round(Math.sin(t)) * off, lz = Math.round(Math.cos(t)) * off;
    ctx.walls.push({ x: cx + lx * c + lz * s, z: cz - lx * s + lz * c, yaw: yaw + t, half, y0: y + base, y1: y + (ctx.wallTop || h - 0.8), k });
  }
}

function parapet(b, hw, hd, y, color, roof, t = 0.4, h = 0.8) {
  b.quad('flat', [-hw, y, hd], [hw, y, hd], [hw, y, -hd], [-hw, y, -hd], roof);
  const o = 0.25;
  b.box('flat', -hw - o, y - 0.4, hd - t, hw + o, y + h, hd + o, color);
  b.box('flat', -hw - o, y - 0.4, -hd - o, hw + o, y + h, -hd + t, color);
  b.box('flat', -hw - o, y - 0.4, -hd, -hw + t, y + h, hd, color);
  b.box('flat', hw - t, y - 0.4, -hd, hw + o, y + h, hd, color);
}
function roofJunk({ b, rng }, hw, hd, y) {
  const n = rng.int(1, 3);
  for (let i = 0; i < n; i++) {
    const x = rng.range(-hw + 2, hw - 2), z = rng.range(-hd + 2, hd - 2);
    if (rng.chance(0.3)) {
      for (const [a, c] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]) b.box('flat', x + a - 0.1, y, z + c - 0.1, x + a + 0.1, y + 2, z + c + 0.1, '#5d4a3a');
      b.cyl('flat', x, y + 2, z, 1.3, y + 4.2, '#a56a3c', 10, 1.3, { open: true });
      b.cyl('flat', x, y + 4.2, z, 1.5, y + 5.2, '#6e4527', 10, 0.05);
    } else {
      b.box('flat', x - 1.1, y, z - 0.8, x + 1.1, y + 1.3, z + 0.8, '#cfd4d8', { bottom: '#8f959c' });
      b.cyl('flat', x, y + 1.3, z, 0.55, y + 1.45, '#5c636b', 10);
    }
  }
}

function shop(ctx, hw, hd, low, k) {
  const { b, rng } = ctx;
  const beach = k === 'B';
  const wall = beach ? rng.pick(PASTEL) : rng.pick(SHOPCOL);
  const style = beach ? rng.pick(['deco', 'stucco', 'stucco']) : rng.pick(['brick', 'brick', 'stucco', 'deco']);
  const floors = beach ? rng.int(1, 3) : rng.int(2, 5);
  const g = 4.4, top = g + floors * 3.5;
  if (low < -0.2) b.box('flat', -hw, low, -hd, hw, 0, hd, '#8d8378', { noTop: true });
  b.walls('store', -hw, 0, -hd, hw, g, hd, wall, wall, 15, 0, g);
  b.walls(style, -hw, g, -hd, hw, top, hd, wall, wall, 14, g);
  const trim = rng.pick(['#fff7e6', '#ffffff', '#5b4636', '#2e5d66']);
  b.box('flat', -hw - 0.15, g - 0.1, hd, hw + 0.15, g + 0.35, hd + 0.3, trim);
  parapet(b, hw, hd, top, trim, '#a89f95');
  awning(b, -hw + 0.8, hw - 0.8, 3.6, hd + 0.05, rng.pick(AWN));
  shopSign = shopSign >= 26 ? 8 : shopSign + 1;
  const sw = Math.min(hw * 1.7, 11);
  signBoard(b, shopSign, 0, g + 0.45, hd + 0.4, sw, sw / 5);
  if (rng.chance(0.35)) {
    // blade sign
    b.box('flat', hw - 1.2, g + 1.5, hd, hw - 0.9, g + 6, hd + 1.7, rng.pick(AWN));
  }
  if (rng.chance(0.28)) billboard(b, rng.int(0, 7), 0, top, hd - 1, Math.min(13, hw * 2 - 1), Math.min(3.4, hw * 0.45));
  else {
    roofJunk(ctx, hw, hd, top);
    ctx.flatRoof = { y: top, r: Math.min(hw, hd) };
  }
  if (beach && rng.chance(0.4)) {
    // art-deco fin
    b.box('flat', -0.6, g, hd, 0.6, top + 4, hd + 0.7, trim);
    b.sphere('flat', 0, top + 4.4, hd + 0.35, 0.7, '#ffc400', 10, 6);
  }
  return top + 0.6;
}

function house(ctx, hw, hd, low, k) {
  const { b, rng } = ctx;
  const vic = k === 'V';
  const wall = rng.pick(PASTEL), trim = '#ffffff', roof = rng.pick(['#7a5a6b', '#8a4b3f', '#4d6076', '#6b5b4b', '#57708a']);
  const floors = vic ? 3 : 2;
  const base = 1.2, top = base + floors * 3.4;
  b.box('flat', -hw, low, -hd, hw, base, hd, '#b7a99a', { bottom: '#85796d', noTop: true });
  b.walls('victorian', -hw, base, -hd, hw, top, hd, wall, wall, 14, base, 13.6);
  b.box('flat', -hw - 0.2, top - 0.25, -hd - 0.2, hw + 0.2, top + 0.2, hd + 0.35, trim);
  if (vic) {
    // bay window tower
    const bx = rng.chance(0.5) ? -hw * 0.42 : hw * 0.42, bw = hw * 0.42;
    for (let q = 0; q < floors; q++) {
      const y0 = base + q * 3.4;
      const A = [bx - bw, y0, hd], B = [bx - bw * 0.55, y0, hd + 1.3], C = [bx + bw * 0.55, y0, hd + 1.3], D = [bx + bw, y0, hd];
      const up = (p, dy) => [p[0], p[1] + dy, p[2]];
      for (const [p, s] of [[A, B], [B, C], [C, D]]) {
        b.quad('flat', p, s, up(s, 3.4), up(p, 3.4), wall);
        const mid = (t, dy) => [lerp(p[0], s[0], t), y0 + dy, lerp(p[2], s[2], t) + 0.06];
        b.quad('flat', mid(0.12, 0.8), mid(0.88, 0.8), mid(0.88, 2.8), mid(0.12, 2.8), trim);
        const m2 = (t, dy) => [lerp(p[0], s[0], t), y0 + dy, lerp(p[2], s[2], t) + 0.12];
        b.quad('flat', m2(0.2, 0.95), m2(0.8, 0.95), m2(0.8, 2.65), m2(0.2, 2.65), ['#2c5273', '#2c5273', '#9fd4ee', '#8cc4e2']);
      }
      b.quad('flat', up(A, 3.4), up(B, 3.4), up(C, 3.4), up(D, 3.4), trim);
    }
    b.gable('flat', -hw, top + 0.2, -hd, hw, hd, hw * 0.75, roof, wall, 'z', 0.35);
    b.cyl('flat', 0, top + 1, hd + 0.05, 0.01, top + 1.01, trim, 3);
    // stoop
    const sx = -bx;
    for (let q = 0; q < 4; q++) b.box('flat', sx - 0.9, low, hd + q * 0.35, sx + 0.9, base - q * 0.3, hd + 0.35 + q * 0.35, '#e8dccb');
    b.box('flat', sx - 0.65, base, hd, sx + 0.65, base + 2.5, hd + 0.08, trim);
    b.box('flat', sx - 0.5, base, hd, sx + 0.5, base + 2.3, hd + 0.12, rng.pick(AWN));
  } else {
    b.gable('flat', -hw, top + 0.2, -hd, hw, hd, hd * 0.55, roof, wall, 'x', 0.6);
    b.box('flat', hw * 0.4, top, -1, hw * 0.4 + 1, top + hd * 0.55 + 1.2, 0, '#a4553d');
    b.box('flat', -hw * 0.5, low, hd, hw * 0.5, base + 0.1, hd + 0.75, '#d8cbb8');
    b.box('flat', -hw * 0.55, base + 2.7, hd, hw * 0.55, base + 3, hd + 0.8, trim);
    for (const s of [-1, 1]) b.box('flat', s * hw * 0.48 - 0.12, base, hd + 0.5, s * hw * 0.48 + 0.12, base + 2.7, hd + 0.72, trim);
    b.box('flat', -0.6, base, hd, 0.6, base + 2.3, hd + 0.1, rng.pick(AWN));
  }
  return top + 1.5;
}

function warehouse(ctx, hw, hd, low) {
  const { b, rng } = ctx;
  const wall = rng.pick(['#c96f4a', '#7fa3a8', '#d9b36a', '#93a86f', '#b9aca0', '#6d93b8']);
  const h = rng.range(7, 10.5);
  b.box('flat', -hw, low, -hd, hw, 0.8, hd, '#8d8a84', { noTop: true });
  b.walls('warehouse', -hw, 0.8, -hd, hw, h, hd, wall, wall, 18, 0.8, 18);
  const n = Math.max(2, Math.round((hw * 2) / 9));
  for (let i = 0; i < n; i++) {
    const a = lerp(-hw, hw, i / n), c = lerp(-hw, hw, (i + 1) / n);
    b.quad('flat', [a, h, hd + 0.3], [c, h, hd + 0.3], [c, h, -hd - 0.3], [a, h, -hd - 0.3], '#7d828a');
    b.quad('flat2', [a, h, hd + 0.2], [c, h, hd + 0.2], [c, h + 2.4, hd + 0.2], [c, h + 2.4, hd + 0.2], wall);
    b.quad('flat2', [a, h, hd + 0.3], [a, h, -hd - 0.3], [c, h + 2.4, -hd - 0.3], [c, h + 2.4, hd + 0.3], '#8f979f');
    b.quad('flat2', [c, h, hd + 0.3], [c, h, -hd - 0.3], [c, h + 2.4, -hd - 0.3], [c, h + 2.4, hd + 0.3], '#bfe3f2');
    const m = (a + c) / 2;
    b.box('flat', m - 2, 0, hd, m + 2, 4.2, hd + 0.1, '#e8e4da');
    for (let q = 1; q < 6; q++) b.box('flat', m - 2, q * 0.7, hd, m + 2, q * 0.7 + 0.08, hd + 0.14, '#a9a498');
  }
  return h + 1;
}

function tower(ctx, hw, hd, low) {
  const { b, rng } = ctx;
  const style = rng.pick(['glass', 'glass', 'office', 'deco']);
  const wall = style === 'glass' ? rng.pick(TOWER) : rng.pick(['#f5e6cf', '#e8c9a8', '#d9dfe8', '#f0b99a', '#cfe3dc']);
  let y = 5.2;
  const floors = rng.int(8, 24);
  b.box('flat', -hw, low, -hd, hw, 0, hd, '#777c86', { noTop: true });
  b.walls('store', -hw, 0, -hd, hw, y, hd, '#e9edf2', '#c9ced6', 15, 0, y);
  b.box('flat', -hw - 0.3, y - 0.3, -hd - 0.3, hw + 0.3, y + 0.3, hd + 0.3, '#f4f4f0');
  if (rng.chance(0.5)) {
    shopSign = shopSign >= 26 ? 8 : shopSign + 1;
    signBoard(b, shopSign, 0, y + 0.5, hd + 0.4, 10, 2);
  }
  const tiers = floors > 14 ? rng.int(2, 3) : 1;
  let w = hw, d = hd;
  for (let t = 0; t < tiers; t++) {
    const n = Math.round(floors / tiers), top = y + n * 3.5;
    b.walls(style, -w, y, -d, w, top, d, wall, wall, 14, y);
    if (style === 'deco') for (const sx of [-1, 1]) b.box('flat', sx * w - 0.5, y, d - 0.5, sx * w + 0.5, top + 1, d + 0.5, '#fff1d6');
    ctx.wallTop = ctx.wallTop || top - 0.8;
    parapet(b, w, d, top, style === 'glass' ? '#e6f1f7' : '#fff1d6', '#9aa2ab');
    y = top;
    w *= 0.76;
    d *= 0.76;
  }
  w /= 0.76;
  d /= 0.76;
  const crown = rng.int(0, 4);
  if (crown === 0) {
    b.cyl('flat', 0, y, 0, w * 0.6, y + 1.2, '#dfe5ea', 16);
    b.cyl('flat', 0, y + 1.2, 0, w * 0.5, y + 1.3, '#ff4b33', 16);
  } else if (crown === 1) {
    b.lathe('flat', 0, 0, [[w * 0.95, y], [w * 0.5, y + 7], [0.4, y + 14], [0.12, y + 26], [0, y + 26]], 4, '#e9c46a', { flat: true });
  } else if (crown === 2) billboard(b, rng.int(0, 7), 0, y, d - 1, Math.min(18, w * 1.8), 4.6);
  else {
    roofJunk(ctx, w, d, y);
    if (crown === 3) b.box('flat', -0.12, y, -0.12, 0.12, y + 11, 0.12, '#d33');
    else ctx.flatRoof = { y, r: Math.min(w, d) };
  }
  return y + 0.6;
}

function parkBlock({ props, rng, world }, R) {
  for (let t = 0; t < 26; t++) {
    const x = rng.range(R.x0 + 3, R.x1 - 3), z = rng.range(R.z0 + 3, R.z1 - 3);
    if (Math.hypot(x - colX[7], z - rowZ[3]) < 38) continue;
    if (Math.abs(x - colX[7]) < 9 || Math.abs(z - rowZ[3]) < 9 || L.avenueDist(x, z) < L.WALK + 1.5) continue;
    props.add(rng.chance(0.75) ? 'tree' : 'blossom', x, z, { s: rng.range(0.9, 1.45) });
  }
}
function blockTrees({ props, rng, world }, R, n) {
  for (let t = 0; t < n * 4 && n > 0; t++) {
    const x = rng.chance(0.5) ? (rng.chance(0.5) ? R.x0 + 1.4 : R.x1 - 1.4) : rng.range(R.x0 + 2, R.x1 - 2);
    const z = rng.range(R.z0 + 1.6, R.z1 - 1.6);
    if (!world.isFree(x, z, 1.6)) continue;
    props.add('tree', x, z, { s: 0.8 });
    n--;
  }
}
function parkingLot(ctx, R) {
  const { b, rng, props } = ctx;
  for (const z of [R.z0 + 12, R.z1 - 12])
    for (let x = R.x0 + 8; x < R.x1 - 8; x += 3.4) {
      b.at().rect('flat', [x, terrain(x, z) + UP + 0.05, z + 2.6], [x + 0.14, terrain(x, z) + UP + 0.05, z + 2.6], [x + 0.14, terrain(x, z) + UP + 0.05, z - 2.6], [x, terrain(x, z) + UP + 0.05, z - 2.6], '#fff');
    }
  for (let i = 0; i < 26; i++) props.add('cone', rng.range(R.x0 + 6, R.x1 - 6), (R.z0 + R.z1) / 2 + rng.range(-9, 9));
}

// ----------------------------------------------------------- shoreline + edges
function shore({ b, world, props, rng }) {
  const zN = L.Z0 - CURB, zS = L.QUAY_EDGE, xW = L.X0 - CURB;
  const segs = 14;
  for (let k = 0; k < segs; k++) {
    const z0 = lerp(zN, zS, k / segs), z1 = lerp(zN, zS, (k + 1) / segs);
    b.at().quad('plank', [L.BEACH_EDGE, 3 + UP, z1], [xW, 3 + UP, z1], [xW, 3 + UP, z0], [L.BEACH_EDGE, 3 + UP, z0], '#fff', [0, -z1 / 8, 14 / 8, -z1 / 8, 14 / 8, -z0 / 8, 0, -z0 / 8]);
    let px = L.BEACH_EDGE;
    for (const [dx, col] of [[30, '#ffe7b0'], [38, '#f0cf8e'], [60, '#d8b878'], [118, '#6fc7bd'], [230, '#3f93a5']]) {
      const x = L.BEACH_EDGE - dx, h = (q) => terrain(q, 0);
      b.quad('sand', [x, h(x), z1], [px, h(px), z1], [px, h(px), z0], [x, h(x), z0], col, [x / 9, -z1 / 9, px / 9, -z1 / 9, px / 9, -z0 / 9, x / 9, -z0 / 9]);
      px = x;
    }
  }
  // quay
  const xE = L.X1 + CURB;
  const zq = L.Z1 + CURB;
  for (let x = xW; x < xE; x += 60) {
    const x1 = Math.min(xE, x + 60);
    b.quad('concrete', [x, 3 + UP, zS], [x1, 3 + UP, zS], [x1, 3 + UP, zq], [x, 3 + UP, zq], '#cfc9bd', [0, 0, 7, 0, 7, 2, 0, 2]);
    b.quad('concrete', [x, -8, zS], [x1, -8, zS], [x1, 3 + UP, zS], [x, 3 + UP, zS], ['#4d5a58', '#4d5a58', '#a8a296', '#a8a296'], [0, 0, 7, 0, 7, 1, 0, 1]);
    b.quad('sand', [x, -7, zS + 170], [x1, -7, zS + 170], [x1, -7, zS], [x, -7, zS], '#3f93a5');
    for (let q = x + 5; q < x1; q += 10) b.cyl('flat', q, 3, zS - 0.8, 0.3, 3.9, '#ffc400', 8, 0.42);
  }
  b.quad('sand', [-900, -7, zS + 170], [xW, -7, zS + 170], [xW, -7, zS], [-900, -7, zS], '#3f93a5');
  // quay return wall beside the beach
  b.quad('concrete', [L.BEACH_EDGE, -8, zS], [xW, -8, zS], [xW, 3 + UP, zS], [L.BEACH_EDGE, 3 + UP, zS], '#a8a296');
  // retaining walls north and east
  const wall = (x0, z0, x1, z1) => {
    const y0 = terrain(x0, z0), y1 = terrain(x1, z1);
    const ns = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const A = [x0, y0 - 1, z0], B = [x1, y1 - 1, z1], C = [x1, y1 + 3, z1], D = [x0, y0 + 3, z0];
    b.at().quad('concrete', A, B, C, D, ['#b59c80', '#b59c80', '#e8d6bb', '#e8d6bb'], [0, 0, 8, 0, 8, 0.5, 0, 0.5]);
    b.quad('flat2', D, C, ns ? [x1, y1 + 3, z1 - 0.8] : [x1 + 0.8, y1 + 3, z1], ns ? [x0, y0 + 3, z0 - 0.8] : [x0 + 0.8, y0 + 3, z0], '#fff2dc');
  };
  const cuts = (arr) => arr.flatMap((v) => [v - CURB, v + CURB]);
  const xs = [L.BEACH_EDGE - 40, ...cuts(colX)];
  for (let i = 0; i < xs.length - 1; i++) wall(xs[i], zN, xs[i + 1], zN);
  const zs = cuts(rowZ);
  for (let i = 0; i < zs.length - 1; i++) wall(xE, zs[i], xE, zs[i + 1]);
  world.addSolid(L.X0 - 260, zN - 40, xE + 40, zN, -50, 300, 'edge');
  world.addSolid(xE, zN, xE + 40, zS + 200, -50, 300, 'edge');

  // beach life
  for (let k = 0; k < 90; k++) {
    const x = L.BEACH_EDGE - rng.range(4, 27), z = rng.range(zN + 10, zS - 20);
    if (Math.abs(z - L.landmarkById.pier.zone.z) < 14) continue;
    props.add(rng.pick(['umbrella', 'umbrella', 'lounger', 'lounger', 'ball']), x, z, { yaw: rng() * 6, tint: rng.pick(['#ff4b33', '#ffc400', '#19b5fe', '#ff5dae', '#36c46b']) });
  }
  for (let z = zN + 8; z < zS - 8; z += 15) {
    if (Math.abs(z - L.landmarkById.pier.zone.z) < 12) continue;
    props.add('palm', L.BEACH_EDGE + 1.5, z, { yaw: rng() * 6, s: rng.range(0.9, 1.2) });
    if (rng.chance(0.5)) props.add('bench', L.BEACH_EDGE + 5, z + 6, { yaw: -Math.PI / 2 });
  }
}

// ------------------------------------------------------------------- flyover
function flyover({ b, world }) {
  const { row, from, to, y, half } = FLYOVER;
  const z = rowZ[row];
  const xa = colX[from] + CURB, xb = colX[from + 1] - CURB + 6, xc = colX[to - 1] + CURB - 6, xd = colX[to] - CURB;
  const ya = nodesY(from, row), yd = nodesY(to, row);
  const seg = (x0, y0, x1, y1, solid, fork) => {
    world.addDeck(x0, z, y0, x1, z, y1, half, { solid, tag: 'flyover' });
    const r = Math.max(1, Math.round((x1 - x0) / 16));
    b.at().quad('road', [x0, y0 + 0.03, z - half], [x0, y0 + 0.03, z + half], [x1, y1 + 0.03, z + half], [x1, y1 + 0.03, z - half], '#fff', [0.25, 0, 0.75, 0, 0.75, r, 0.25, r]);
    for (const s of fork ? [-1] : [-1, 1]) {
      const zz = z + s * half, o = z + s * (half + 0.35);
      b.quad('flat2', [x0, y0 - 1.1, o], [x1, y1 - 1.1, o], [x1, y1 + 0.35, o], [x0, y0 + 0.35, o], ['#c9c2b4', '#c9c2b4', '#fff', '#fff']);
      b.quad('flat2', [x0, y0 + 0.35, zz], [x1, y1 + 0.35, zz], [x1, y1 + 0.35, o], [x0, y0 + 0.35, o], '#ff5a3c');
      if (solid) b.quad('flat2', [x0, Math.min(y0, y1) - 1, o], [x1, Math.min(y0, y1) - 1, o], [x1, y1, o], [x0, y0, o], '#d8d0c0');
    }
    b.quad('flat2', [x0, y0 - 1.1, z + half + 0.35], [x1, y1 - 1.1, z + half + 0.35], [x1, y1 - 1.1, z - half - 0.35], [x0, y0 - 1.1, z - half - 0.35], '#9d978b');
  };
  seg(xa, ya, xb, y, true);
  for (let i = from + 1; i < to - 1; i++) seg(i === from + 1 ? xb : colX[i], y, i === to - 2 ? xc : colX[i + 1], y, false);
  // the branch leaves over the south edge here, so that rail starts later
  const xf = xc + 26, yf = lerp(y, yd, 26 / (xd - xc));
  seg(xc, y, xf, yf, true, true);
  seg(xf, yf, xd, yd, true);
  for (let x = xb; x <= xc + 1; x += (xc - xb) / 18) {
    // keep pillars out of the junctions
    if (colX.some((c) => Math.abs(c - x) < CURB + 1)) continue;
    const g = terrain(x, z);
    b.at(x, 0, z).cyl('flat', 0, g - 0.5, 0, 0.8, y - 1.6, '#cfc8ba', 10, 0.8, { open: true });
    b.box('flat', -1, y - 2.2, -half, 1, y - 1.05, half, '#cfc8ba', { under: true });
    b.at();
    world.addSolid(x - 0.8, z - 0.8, x + 0.8, z + 0.8, g - 3, y - 2, 'pillar').noTop = true;
  }
}
/** The branch: a banked-looking sweep on pillars, from the end of the high section to the mall. */
function flyoverBranch({ b, world }) {
  const { half, y: top } = FLYOVER, P = L.BRANCH, cum = [0];
  for (let k = 1; k < P.length; k++) cum.push(cum[k - 1] + Math.hypot(P[k].x - P[k - 1].x, P[k].z - P[k - 1].z));
  const all = cum[cum.length - 1], end = terrain(P[P.length - 1].x, P[P.length - 1].z) + UP;
  // level where it leaves the main deck, then an even run down
  const Y = P.map((_, k) => lerp(top, end, clamp((cum[k] - 6) / (all - 6), 0, 1)));
  const at = (k, o, dy) => [P[k].x - P[k].dz * o, Y[k] + dy, P[k].z + P[k].dx * o];
  for (let k = 1; k < P.length; k++) {
    const a = P[k - 1], c = P[k], l = cum[k] - cum[k - 1], ux = (c.x - a.x) / l, uz = (c.z - a.z) / l, m = 1, s = (Y[k] - Y[k - 1]) / l;
    // neighbouring pieces overlap a little so the outside of the bend has no gaps
    world.addDeck(a.x - ux * m, a.z - uz * m, Y[k - 1] - s * m, c.x + ux * m, c.z + uz * m, Y[k] + s * m, half, { tag: 'flyover' });
    const clear = Math.min(Y[k], Y[k - 1]) - terrain((a.x + c.x) / 2, (a.z + c.z) / 2);
    if (clear > 1 && clear < 4) world.addBox((a.x + c.x) / 2, (a.z + c.z) / 2, half, l / 2, Math.atan2(ux, uz), end - 6, Math.min(Y[k], Y[k - 1]) - 0.95, 'ramp').noTop = true;
    const v0 = cum[k - 1] / 16, v1 = cum[k] / 16;
    b.at().quad('road', at(k - 1, -half, 0.09), at(k - 1, half, 0.09), at(k, half, 0.09), at(k, -half, 0.09), '#fff', [0.25, v0, 0.75, v0, 0.75, v1, 0.25, v1]);
    if (k === P.length - 1) b.quad('flat2', at(k, -half, -0.6), at(k, half, -0.6), at(k, half, 0.04), at(k, -half, 0.04), '#8f8a80');
    if (k < 3) continue; // the fork itself has no rails
    for (const e of [-1, 1]) {
      const i = e * half, o = e * (half + 0.35), foot = clear < 4 ? -Math.max(1.1, clear + 0.6) : -1.1;
      b.quad('flat2', at(k - 1, o, foot), at(k, o, foot), at(k, o, 0.35), at(k - 1, o, 0.35), ['#c9c2b4', '#c9c2b4', '#fff', '#fff']);
      b.quad('flat2', at(k - 1, i, 0.35), at(k, i, 0.35), at(k, o, 0.35), at(k - 1, o, 0.35), '#19b5fe');
      b.quad('flat2', at(k - 1, i, 0), at(k, i, 0), at(k, i, 0.35), at(k - 1, i, 0.35), '#e8e2d4');
    }
    b.quad('flat2', at(k - 1, half + 0.35, -1.1), at(k, half + 0.35, -1.1), at(k, -half - 0.35, -1.1), at(k - 1, -half - 0.35, -1.1), '#9d978b');
    if (k % 4 === 0 && clear > 5 && !L.onStreet(c.x, c.z, CURB)) {
      const g = terrain(c.x, c.z);
      b.at(c.x, 0, c.z).cyl('flat', 0, g - 0.5, 0, 0.9, Y[k] - 1, '#cfc8ba', 10, 0.9, { open: true });
      b.at();
      world.addSolid(c.x - 0.8, c.z - 0.8, c.x + 0.8, c.z + 0.8, g - 3, Y[k] - 2, 'pillar').noTop = true;
    }
  }
}
/** Two crossing arches with a golden globe over the junction of the grand avenues. */
function circusArch({ b, world }) {
  const { x, z, disc } = L.CIRCUS, r = disc + 3, H = 21;
  for (const [ux, uz, col] of [[1, 0, '#ff2fa8'], [0, 1, '#19c3b2']]) {
    const y0 = terrain(x - ux * r, z - uz * r), y1 = terrain(x + ux * r, z + uz * r), top = terrain(x, z) + H;
    const p = (t) => {
      const a = Math.PI * t, q = -Math.cos(a) * r, base = t < 0.5 ? y0 : y1;
      return [x + ux * q, lerp(base, top, Math.sin(a) ** 0.8), z + uz * q];
    };
    b.at();
    for (let k = 0; k < 20; k++) b.beam('flat', p(k / 20), p((k + 1) / 20), 0.62, k % 2 ? '#fff4dc' : col);
    for (const s of [-1, 1]) {
      const px = x + ux * r * s, pz = z + uz * r * s, g = terrain(px, pz);
      b.box('concrete', px - 1.3, g - 1, pz - 1.3, px + 1.3, g + 1.6, pz + 1.3, '#efe6d2');
      world.addSolid(px - 1.3, pz - 1.3, px + 1.3, pz + 1.3, g - 3, g + 8, 'arch').noTop = true;
    }
  }
  const y = terrain(x, z) + H;
  b.at(x, 0, z).sphere('flat', 0, y - 3.6, 0, 2.7, '#ffc400', 18, 10);
  b.cyl('flat', 0, y - 1.2, 0, 0.18, y + 0.2, '#efe6d2', 8);
  b.lathe('flat', 0, 0, [[2.75, y - 3.95], [3.15, y - 3.6], [2.75, y - 3.25]], 24, '#17130d');
  b.at();
}
const nodesY = (i, j) => L.nodeAt(i, j).y;

// ------------------------------------------------------------- stunt furniture
/** Wedge ramp rising from (x, z) along yaw. */
export function kicker({ b, world }, x, z, yaw, len, w, h, y0) {
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const y = y0 ?? terrain(x, z);
  world.addDeck(x, z, y, x + dx * len, z + dz * len, y + h, w / 2, { solid: true, tag: 'kicker' });
  b.at(x, y, z, yaw);
  const hw = w / 2;
  b.quad('chevron', [hw, 0.06, 0], [-hw, 0.06, 0], [-hw, h, len], [hw, h, len], '#fff', [0, 0, 1, 0, 1, len / w, 0, len / w]);
  b.quad('flat2', [hw, -1, 0], [hw, -1, len], [hw, h, len], [hw, 0, 0], '#e8332a');
  b.quad('flat2', [-hw, -1, 0], [-hw, -1, len], [-hw, h, len], [-hw, 0, 0], '#e8332a');
  b.quad('flat2', [-hw, -1, len], [hw, -1, len], [hw, h, len], [-hw, h, len], '#b3231b');
  b.at();
}
/** Parked car transporter: drive up the back, fly off the cab. */
function transporter(ctx, e, side) {
  const { b, world, props } = ctx;
  const along = e.dir === 'x';
  // parked on the outer lane, facing the lane's travel direction
  const dirSign = along ? side : -side; // side +1 = +z for 'x' edges, +x for 'z' edges
  const cx = (e.a.x + e.b.x) / 2, cz = (e.a.z + e.b.z) / 2;
  const off = 5.9 * side;
  const x = along ? cx - dirSign * 9 : cx + off, z = along ? cz + off : cz - dirSign * 9;
  const yaw = along ? (dirSign > 0 ? Math.PI / 2 : -Math.PI / 2) : dirSign > 0 ? 0 : Math.PI;
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const L1 = 11, L2 = 20, hw = 1.75;
  const g0 = terrain(x, z), g1 = terrain(x + dx * L1, z + dz * L1), g2 = terrain(x + dx * L2, z + dz * L2);
  const H = 3.4;
  world.addDeck(x, z, g0, x + dx * L1, z + dz * L1, g1 + H, hw, { solid: true, tag: 'kicker' });
  world.addDeck(x + dx * L1, z + dz * L1, g1 + H, x + dx * L2, z + dz * L2, g2 + H + 0.7, hw, { solid: true, tag: 'kicker' });
  world.addSolid(x + dx * L1 - Math.abs(dz) * hw, z + dz * L1 - Math.abs(dx) * hw, x + dx * (L2 + 3) + Math.abs(dz) * hw, z + dz * (L2 + 3) + Math.abs(dx) * hw, g1 - 2, Math.min(g1, g2) + 2.4, 'ramp').noTop = true;
  b.at(x, 0, z, yaw);
  const q = (y0, z0, y1, z1, mat, col) => b.quad(mat, [hw, y0, z0], [-hw, y0, z0], [-hw, y1, z1], [hw, y1, z1], col, [0, 0, 1, 0, 1, 3, 0, 3]);
  q(g0 + 0.04, 0, g1 + H, L1, 'chevron', '#fff');
  q(g1 + H, L1, g2 + H + 0.7, L2, 'chevron', '#fff');
  for (const s of [-1, 1]) {
    b.quad('flat2', [s * hw, g0 - 0.2, 0], [s * hw, g1 + H - 0.5, L1], [s * hw, g1 + H + 0.05, L1], [s * hw, g0 + 0.1, 0], '#c0392b');
    b.quad('flat2', [s * hw, g1 + H - 0.5, L1], [s * hw, g2 + H + 0.2, L2], [s * hw, g2 + H + 0.75, L2], [s * hw, g1 + H + 0.05, L1], '#c0392b');
    for (const zz of [L1, L1 + 4.5, L2 - 0.3]) b.box('flat', s * hw - 0.12, Math.min(g1, g2) + 0.7, zz - 0.12, s * hw + 0.12, g2 + H + 0.2, zz + 0.12, '#8c2f25');
    for (const zz of [L1 + 1, L1 + 2.4, L2 + 1.2]) b.beam('flat', [s * (hw - 0.35), lerp(g1, g2, 0.5) + 0.5, zz], [s * (hw + 0.05), lerp(g1, g2, 0.5) + 0.5, zz], 0.45, '#1d1d22');
  }
  const gm = lerp(g1, g2, 0.6);
  b.box('flat', -hw + 0.1, gm + 0.6, L1 - 0.5, hw - 0.1, gm + 1.1, L2 + 0.4, '#45484f');
  b.box('flat', -hw + 0.1, g2 + 0.5, L2 + 0.3, hw - 0.1, g2 + 3.1, L2 + 3, '#2f7fe0', { bottom: '#1d56a8' });
  b.box('flat', -hw + 0.25, g2 + 1.8, L2 + 2.95, hw - 0.25, g2 + 2.8, L2 + 3.05, '#24435c');
  b.at();
  e.parked = e.parked || {};
  e.parked[side] = true;
}
const edgeBetween = (i0, j0, i1, j1) => edges.find((e) => e.a.i === i0 && e.a.j === j0 && e.b.i === i1 && e.b.j === j1);

function stunts(ctx) {
  for (const [i0, j0, i1, j1, s] of [
    [2, 7, 3, 7, 1], [5, 4, 6, 4, -1], [8, 4, 9, 4, -1], [3, 5, 4, 5, -1], [6, 7, 7, 7, -1], [1, 2, 1, 3, 1],
    [5, 7, 5, 8, -1], [9, 1, 9, 2, 1], [7, 0, 8, 0, 1], [4, 8, 5, 8, -1], [10, 7, 10, 8, -1], [3, 3, 4, 3, 1],
  ]) {
    const e = edgeBetween(i0, j0, i1, j1);
    if (e) transporter(ctx, e, s);
  }
  // beach and quay kickers
  const z = (k) => lerp(L.Z0, L.Z1, k);
  kicker(ctx, L.X0 - 19, z(0.2), 0, 9, 6, 2.6);
  kicker(ctx, L.X0 - 19, z(0.78), Math.PI, 9, 6, 2.6);
  kicker(ctx, L.X0 - 40, z(0.36), 0, 11, 7, 3.2);
  kicker(ctx, L.X0 - 40, z(0.92), Math.PI, 11, 7, 3.2);
  for (const [x, d] of [[-300, 1], [-60, -1], [180, 1], [360, -1]]) kicker(ctx, x, L.Z1 + CURB + 10, (d * Math.PI) / 2, 10, 6.5, 3);
  const lot = { x: (colX[5] + colX[6]) / 2, z: (rowZ[7] + rowZ[8]) / 2 };
  kicker(ctx, lot.x - 20, lot.z, Math.PI / 2, 12, 8, 4.4);
}

// ----------------------------------------------------------- street furniture
function furniture({ props, rng, world }) {
  const clearOfZones = (x, z) => LANDMARKS.every((l) => Math.abs(l.zone.x - x) > (l.zone.dir === 'x' ? 12 : 10) || Math.abs(l.zone.z - z) > (l.zone.dir === 'x' ? 10 : 12));
  for (const e of edges) {
    if (e.dir === 'c') {
      avenueFurniture({ props, rng }, e);
      continue;
    }
    const along = e.dir === 'x';
    const n = Math.floor((e.len - 2 * CURB) / 7.5);
    const di = Math.min(e.a.i, COLS - 2), dj = Math.min(e.a.j, ROWS - 2);
    for (const s of [-1, 1]) {
      const blk = DISTRICT[along ? clamp(s < 0 ? e.a.j - 1 : e.a.j, 0, ROWS - 2) : dj][along ? di : clamp(s < 0 ? e.a.i - 1 : e.a.i, 0, COLS - 2)];
      for (let k = 0; k <= n; k++) {
        const t = CURB + 1 + k * 7.5;
        const off = s * (ROAD + 1.1);
        const x = along ? e.a.x + t : e.a.x + off, z = along ? e.a.z + off : e.a.z + t;
        const yaw = along ? (s < 0 ? 0 : Math.PI) : s < 0 ? Math.PI / 2 : -Math.PI / 2; // faces the street
        if (L.avenueDist(x, z) < ROAD + 0.7) continue; // an avenue opens here
        if (k % 3 === 0) {
          props.add('lamp', x, z, { yaw });
          continue;
        }
        if (!clearOfZones(x, z)) continue;
        if (k % 3 === 1) {
          const tree = { B: 'palm', V: 'tree', R: 'tree', F: 'pine', O: 'tree', P: 'tree', C: 'palm', D: 'palm', S: 'palm', L: 'palm', W: null }[blk];
          if (tree) props.add(tree, x, z, { yaw: rng() * 6, s: rng.range(0.75, 1) });
        } else {
          const p = rng.pick(['hydrant', 'mailbox', 'trash', 'meter', 'meter', 'bench', 'news', 'cafe', null, null]);
          if (p === 'cafe' && !'BCD'.includes(blk)) continue;
          if (p) props.add(p, along ? x : x + s * (p === 'cafe' ? 1.2 : 0), along ? z + s * (p === 'cafe' ? 1.2 : 0) : z, { yaw, tint: rng.pick(AWN) });
        }
      }
    }
  }
}
/** Lamps, trees and street clutter along both kerbs of an avenue. */
function avenueFurniture({ props, rng }, e) {
  const p = {}, n = Math.floor((e.len - 20) / 7.5);
  for (const s of [-1, 1])
    for (let k = 0; k <= n; k++) {
      L.along(e, 10 + k * 7.5, p);
      const x = p.x - p.dz * s * (ROAD + 1.1), z = p.z + p.dx * s * (ROAD + 1.1);
      if (L.onStreet(x, z, CURB + 0.5)) continue;
      // clear of every other avenue and junction disc
      if (L.avenueDist(x, z) < ROAD + 0.7) continue;
      const yaw = Math.atan2(p.dz * s, -p.dx * s);
      const j = clampIndex(x, z), blk = DISTRICT[j[1]][j[0]];
      if (k % 3 === 0) props.add('lamp', x, z, { yaw });
      else if (k % 3 === 1) {
        const tree = { B: 'palm', V: 'blossom', R: 'tree', F: 'pine', O: 'tree', P: 'blossom', C: 'palm', D: 'palm', S: 'palm', L: 'palm', W: null }[blk];
        if (tree) props.add(tree, x, z, { yaw: rng() * 6, s: rng.range(0.8, 1.05) });
      } else {
        const q = rng.pick(['hydrant', 'mailbox', 'trash', 'meter', 'bench', 'news', null, null]);
        if (q) props.add(q, x, z, { yaw, tint: rng.pick(AWN) });
      }
    }
}
const clampIndex = (x, z) => {
  let i = 0, j = 0;
  while (i < COLS - 2 && x > colX[i + 1]) i++;
  while (j < ROWS - 2 && z > rowZ[j + 1]) j++;
  return [i, j];
};
