// The twenty destinations. Each builder works in a local frame: +z faces the street.
import * as L from './layout.js';
import { terrain, colX, rowZ, CURB } from './layout.js';
import { signBoard, awning, billboard, kicker } from './city.js';
import { lerp } from '../core/util.js';

export function buildLandmark(ctx, lm, F) {
  const { b } = ctx;
  if (F) b.at(F.cx, F.y, F.cz, F.yaw);
  BUILD[lm.id](ctx, F, lm);
  b.at();
}
const plinth = (b, F, x0, z0, x1, z1, color = '#cfc4b2') => b.box('concrete', x0, F.low, z0, x1, 0.02, z1, color, { bottom: '#8d8378' });
function columns(b, n, x0, x1, z, y0, y1, r, color = '#fff8ea') {
  for (let k = 0; k < n; k++) {
    const x = lerp(x0, x1, k / (n - 1));
    b.cyl('flat', x, y0, z, r, y1, color, 10, r * 0.86, { open: true });
    b.box('flat', x - r * 1.3, y0, z - r * 1.3, x + r * 1.3, y0 + 0.3, z + r * 1.3, color);
    b.box('flat', x - r * 1.3, y1 - 0.35, z - r * 1.3, x + r * 1.3, y1, z + r * 1.3, color);
  }
}
function steps(b, x0, x1, z, y, n, color = '#eadfcb', low = -3) {
  for (let k = 0; k < n; k++) b.box('flat', x0, low, z + k * 0.5, x1, y * (1 - k / n), z + (k + 1) * 0.5, color);
}
function flag(b, x, y, z, h, color) {
  b.cyl('flat', x, y, z, 0.1, y + h, '#e8e8e8', 6);
  b.quad('flat2', [x, y + h - 1.5, z], [x + 2.2, y + h - 1.3, z + 0.3], [x + 2.2, y + h - 0.2, z + 0.3], [x, y + h, z], color);
}
function diner(ctx, F, { wall, trim, sign, art }) {
  const { b } = ctx;
  const w = F.w / 2, d = F.d / 2;
  plinth(b, F, -w, -d, w, d, '#d8cfc0');
  b.walls('store', -w + 1, 0, -d + 1, w - 1, 4.6, d - 5, wall, wall, 15, 0, 4.6);
  b.box('flat', -w + 0.4, 4.6, -d + 0.4, w - 0.4, 5.6, d - 4, trim);
  b.box('flat', -w + 0.9, 5.6, -d + 0.9, w - 0.9, 6.1, d - 4.6, wall);
  awning(b, -w + 1, w - 1, 4.5, d - 4.9, trim);
  signBoard(b, sign, -w * 0.35, 6.3, d - 5.2, 12, 3);
  F.solid(-w + 0.6, -d + 0.6, w - 0.6, d - 4.6, 6);
  b.cyl('flat', w - 5, 5, d - 9, 0.7, 11, '#5d626d', 10);
  b.at(...(() => { const p = F.pt(w - 5, d - 9); return [p[0], F.y + 11, p[1]]; })(), F.yaw);
  art(b);
  for (let k = 0; k < 3; k++) {
    const p = F.pt(-w + 5 + k * 6, d - 1.6);
    ctx.props.add('cafe', p[0], p[1], { tint: trim });
  }
}

const BUILD = {
  pizza: (c, F) =>
    diner(c, F, {
      wall: '#ffe3b0', trim: '#e3261b', sign: 1,
      art(b) {
        // giant slice
        b.quad('flat2', [-4.6, 8.4, 0.6], [4.6, 8.4, 0.6], [0, 0, 0.6], [0, 0, 0.6], '#ffb92e');
        b.quad('flat2', [4.6, 8.4, -0.6], [-4.6, 8.4, -0.6], [0, 0, -0.6], [0, 0, -0.6], '#ffb92e');
        b.quad('flat2', [-4.6, 8.4, -0.6], [-4.6, 8.4, 0.6], [0, 0, 0.6], [0, 0, -0.6], '#d98a2b');
        b.quad('flat2', [4.6, 8.4, 0.6], [4.6, 8.4, -0.6], [0, 0, -0.6], [0, 0, 0.6], '#d98a2b');
        b.box('flat', -5.1, 8, -1, 5.1, 9.6, 1, '#c26f26', { bottom: '#a4571b' });
        for (const [x, y] of [[-2, 6.6], [1.9, 6.9], [0, 4.2], [0.5, 2]]) for (const s of [-1, 1]) b.box('flat', x - 0.7, y - 0.7, s * 0.72 - 0.05, x + 0.7, y + 0.7, s * 0.72 + 0.05, '#c9271b');
      },
    }),
  chicken: (c, F) =>
    diner(c, F, {
      wall: '#fff0d8', trim: '#ff8a1f', sign: 2,
      art(b) {
        b.lathe('flat', 0, 0, [[2.6, 0], [2.8, 1.2], [3.1, 2.8], [3.3, 4], [3.6, 5.4]], 16, ['#fff', '#ff6a1a']);
        b.cyl('flat', 0, 5.2, 0, 3.4, 5.4, '#b5541b', 16);
        for (let k = 0; k < 6; k++) {
          const a = k * 1.05;
          b.sphere('flat', Math.sin(a) * 1.7, 6, Math.cos(a) * 1.7, 1.15, k % 2 ? '#d9822b' : '#c56f1f', 8, 5);
          b.beam('flat', [Math.sin(a) * 2, 6.6, Math.cos(a) * 2], [Math.sin(a) * 2.7, 8, Math.cos(a) * 2.7], 0.2, '#fff3dc');
        }
      },
    }),
  burger: (c, F) =>
    diner(c, F, {
      wall: '#dfe9ff', trim: '#12327a', sign: 3,
      art(b) {
        b.lathe('flat', 0, 0, [[2.2, 1], [3, 1.4], [3, 2.2]], 16, '#e29a3c');
        b.cyl('flat', 0, 2.2, 0, 3.4, 2.6, '#57c13b', 9);
        b.cyl('flat', 0, 2.6, 0, 3.05, 3.4, '#6b3418', 16);
        b.cyl('flat', 0, 3.4, 0, 3.3, 3.7, '#ffce2e', 5);
        b.sphere('flat', 0, 3.7, 0, 3.1, '#eaa544', 16, 5, 1, 0);
        b.lathe('flat', 0, 0, [[1, 6.6], [1, 9.4], [0.05, 11.4]], 10, ['#fff', '#e3261b']);
        for (let k = 0; k < 3; k++) {
          const a = k * 2.1;
          b.quad('flat2', [Math.sin(a), 6.6, Math.cos(a)], [Math.sin(a) * 2.6, 6, Math.cos(a) * 2.6], [Math.sin(a) * 2.4, 7, Math.cos(a) * 2.4], [Math.sin(a), 8.4, Math.cos(a)], '#e3261b');
        }
      },
    }),
  surf(ctx, F) {
    const { b } = ctx;
    const w = F.w / 2, d = F.d / 2;
    plinth(b, F, -w, -d, w, d, '#e8d3a4');
    b.box('plank', -w + 2, 0, -d + 1, w - 2, 5, d - 5, '#8fe6dc');
    b.gable('flat', -w + 1, 5, -d, w - 1, d - 4, 4.5, '#d9a441', '#8fe6dc', 'x', 1);
    signBoard(b, 4, 0, 5.4, d - 3.4, 13, 3.25);
    F.solid(-w + 2, -d + 1, w - 2, d - 5, 8);
    // leaning boards + one colossal board
    const cols = ['#ff4b33', '#ffc400', '#19b5fe', '#ff5dae', '#36c46b', '#fff'];
    for (let k = 0; k < 6; k++) {
      const x = -w + 4 + k * 4.4;
      b.lathe('flat', x, d - 3.8, [[0.05, 0], [0.42, 0.8], [0.5, 2], [0.4, 3.1], [0.04, 3.9]], 10, cols[k], { sz: 0.22 });
    }
    b.lathe('flat', -w + 1, d - 2, [[0.1, 0], [1.3, 2.5], [1.6, 6.5], [1.3, 10], [0.1, 13]], 14, ['#ff5dae', '#ffc400', '#19c3b2', '#fff'], { sz: 0.25 });
  },
  lighthouse(ctx, F) {
    const { b } = ctx;
    plinth(b, F, -F.w / 2, -F.d / 2, F.w / 2, F.d / 2, '#dcd2bd');
    b.cyl('concrete', 0, 0, -4, 9, 2.4, '#b9ac98', 20, 8.4);
    const pts = [];
    for (let k = 0; k <= 8; k++) pts.push([5.2 - k * 0.3, 2.4 + k * 3.6]);
    b.lathe('flat', 0, -4, pts, 20, ['#ffffff', '#e8332a']);
    b.cyl('flat', 0, 31.2, -4, 4, 32, '#2b2f3a', 20);
    b.cyl('glow', 0, 32, -4, 2.1, 35.2, '#fff3b0', 12);
    b.lathe('flat', 0, -4, [[3, 35.2], [2.4, 36.6], [0.2, 38.6], [0, 40]], 14, '#e8332a');
    for (let k = 0; k < 8; k++) b.box('flat', Math.sin(k * 0.785) * 3.7 - 0.08, 32, -4 + Math.cos(k * 0.785) * 3.7 - 0.08, Math.sin(k * 0.785) * 3.7 + 0.08, 33.2, -4 + Math.cos(k * 0.785) * 3.7 + 0.08, '#fff');
    b.box('flat', 7, 0, -12, 15, 4.5, -3, '#fff');
    b.gable('flat', 7, 4.5, -12, 15, -3, 3, '#e8332a', '#fff', 'z');
    F.solid(-7, -11, 7, 3, 30);
    F.solid(7, -12, 15, -3, 6);
  },
  observatory(ctx, F) {
    const { b } = ctx;
    const w = F.w / 2, d = F.d / 2;
    plinth(b, F, -w * 0.75, -d * 0.6, w * 0.75, d * 0.5, '#efe3cc');
    b.walls('deco', -24, 0, -14, 24, 7, 4, '#fff3dc', '#efdcb8', 14, 0);
    b.box('flat', -24.6, 7, -14.6, 24.6, 8.2, 4.6, '#fff8ea', { top: '#c9bda8' });
    steps(b, -7, 7, 4, 1.6, 8);
    columns(b, 6, -9, 9, 6.4, 1.2, 8, 0.55);
    b.box('flat', -10.5, 8, 3.5, 10.5, 9.6, 7.6, '#fff8ea');
    b.cyl('flat', 0, 8, -5, 10, 12.5, '#fff3dc', 28, 10, { open: true });
    b.sphere('flat', 0, 12.5, -5, 10.4, '#4fb7a5', 28, 7, 0.95, 0);
    b.box('flat', -1.4, 14, -1, 1.4, 21.5, 5.2, '#2b2f3a');
    b.beam('flat', [0, 17, 2], [0, 23, 10], 1, '#e9c46a');
    for (const s of [-1, 1]) {
      b.cyl('flat', s * 19, 8, -5, 4.2, 10, '#fff3dc', 18);
      b.sphere('flat', s * 19, 10, -5, 4.3, '#4fb7a5', 18, 5, 0.95, 0);
    }
    F.solid(-24, -14, 24, 5, 11);
  },
  church(ctx, F) {
    const { b } = ctx;
    plinth(b, F, -22, -F.d / 2 + 2, 22, 18, '#cdbfa8');
    const wall = '#f3e4c8', dark = '#e2cca6';
    b.box('concrete', -9, 0, -30, 9, 17, 10, wall, { bottom: dark });
    b.gable('flat', -9, 17, -30, 9, 10, 9, '#6b7f94', wall, 'z', 0.5);
    b.box('concrete', -15, 0, -26, 15, 9, 6, wall, { bottom: dark, top: '#6b7f94' });
    for (const s of [-1, 1]) {
      b.box('concrete', s * 11.5 - 4, 0, 6, s * 11.5 + 4, 27, 14, wall, { bottom: dark });
      b.box('flat', s * 11.5 - 4.4, 26, 5.6, s * 11.5 + 4.4, 27.4, 14.4, '#fff8ea');
      b.lathe('flat', s * 11.5, 10, [[5, 27.4], [1.4, 38], [0, 45]], 4, '#6b7f94', { flat: true });
      b.box('flat', s * 11.5 - 0.15, 44, 9.85, s * 11.5 + 0.15, 48, 10.15, '#e9c46a');
      b.box('flat', s * 11.5 - 1, 46, 9.85, s * 11.5 + 1, 46.3, 10.15, '#e9c46a');
      b.box('flat', s * 11.5 - 1.2, 15, 14, s * 11.5 + 1.2, 23, 14.05, '#3b4a6b');
      for (let k = 0; k < 4; k++) b.box('flat', s * 15 - 0.5, 0, -24 + k * 8, s * 15 + (s > 0 ? 2 : -1), 7, -23 + k * 8, dark);
    }
    // rose window + door
    b.at(...(() => { const p = F.pt(0, 10.06); return [p[0], F.y + 14.5, p[1]]; })(), F.yaw);
    const cols = ['#ff4b6b', '#ffc400', '#2f9bff', '#36c46b', '#c05bff', '#ff8a1f'];
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * 6.283, c = ((k + 1) / 12) * 6.283;
      b.quad('flat', [0, 0, 0.05], [Math.cos(a) * 3.4, Math.sin(a) * 3.4, 0.05], [Math.cos(c) * 3.4, Math.sin(c) * 3.4, 0.05], [0, 0, 0.05], cols[k % 6]);
    }
    b.at(F.cx, F.y, F.cz, F.yaw);
    b.box('flat', -2.6, 0, 10, 2.6, 7, 10.1, '#6b3b1e');
    steps(b, -8, 8, 10, 1.2, 6);
    F.solid(-15.5, -30, 15.5, 14, 24);
  },
  hospital(ctx, F) {
    const { b } = ctx;
    plinth(b, F, -28, -24, 28, 18, '#dfe3e6');
    b.walls('office', -26, 0, -22, 26, 17.5, -4, '#ffffff', '#e6ecef', 14, 0);
    b.box('flat', -26.4, 17.5, -22.4, 26.4, 18.5, -3.6, '#ff4b6b', { top: '#dfe4e8' });
    b.walls('office', -9, 0, -4, 9, 28, 8, '#eef7fb', '#dce8ee', 14, 0);
    b.box('flat', -9.4, 28, -4.4, 9.4, 29, 8.4, '#fff');
    b.box('flat', -1.2, 19, 8, 1.2, 27, 8.4, '#e3261b');
    b.box('flat', -4, 21.8, 8, 4, 24.2, 8.4, '#e3261b');
    b.box('flat', -8, 4.4, 8, 8, 5.2, 15, '#ff4b6b');
    for (const s of [-1, 1]) b.box('flat', s * 7 - 0.3, 0, 14, s * 7 + 0.3, 4.4, 14.6, '#fff');
    signBoard(b, 29, 0, 5.4, 15, 12, 3);
    b.cyl('flat', 17, 18.5, -13, 6, 19, '#5c636b', 20);
    b.box('flat', 15, 19, -15.5, 15.8, 19.06, -10.5, '#ffc400');
    b.box('flat', 18.2, 19, -15.5, 19, 19.06, -10.5, '#ffc400');
    b.box('flat', 15.8, 19, -13.4, 18.2, 19.06, -12.6, '#ffc400');
    F.solid(-26, -22, 26, -4, 18);
    F.solid(-9, -4, 9, 8, 28);
  },
  museum(ctx, F) {
    const { b } = ctx;
    plinth(b, F, -30, -26, 30, 20, '#e8dcc5');
    b.walls('deco', -28, 0, -24, 28, 13, 4, '#fff0d2', '#ecd9b2', 14, 0);
    b.box('flat', -28.6, 13, -24.6, 28.6, 14.5, 4.6, '#fff8ea', { top: '#c9bda8' });
    steps(b, -15, 15, 9, 2, 10);
    b.box('flat', -15, -3, 4, 15, 2, 9.1, '#eadfcb');
    columns(b, 8, -13.5, 13.5, 7.5, 2, 12.4, 0.85);
    b.box('flat', -15, 12.4, 4, 15, 14.4, 9.3, '#fff8ea');
    b.gable('flat', -15, 14.4, 4, 15, 9.3, 5, '#d9a441', '#fff8ea', 'z', 0.3);
    // sunglasses-wearing dino out front
    const p = F.pt(20, 12);
    b.at(p[0], F.y, p[1], F.yaw - 0.5);
    b.sphere('flat', 0, 4, 0, 2.3, '#5fcf6b', 12, 7, 1.15);
    b.lathe('flat', 0, 0, [[1.5, 5], [1.1, 7], [1, 8.4]], 10, '#5fcf6b');
    b.box('flat', -1.1, 8, -1, 1.1, 10, 2.8, '#5fcf6b', { bottom: '#8fe08f' });
    b.box('flat', -1.25, 9, 1.4, 1.25, 9.7, 2.95, '#17130d');
    for (const s of [-1, 1]) {
      b.cyl('flat', s * 1.1, 0, 0, 0.8, 3, '#4bb558', 8);
      b.beam('flat', [s * 1.6, 5, 1.4], [s * 1.5, 4.4, 2.9], 0.22, '#4bb558');
    }
    b.beam('flat', [0, 3.4, -1.5], [0, 1, -5.5], 0.6, '#5fcf6b');
    b.at(F.cx, F.y, F.cz, F.yaw);
    F.solid(-28, -24, 28, 4, 14);
    F.solid(-15, 4, 15, 10, 14);
  },
  tower(ctx, F) {
    const { b } = ctx;
    plinth(b, F, -30, -28, 30, 24, '#dfe3ea');
    b.walls('store', -22, 0, -22, 22, 6, 14, '#e9f3fa', '#d3e2ec', 15, 0, 6);
    b.box('flat', -23, 6, -23, 23, 7, 15, '#fff');
    let w = 17, y = 7;
    for (const [n, c] of [[12, '#a8dcf5'], [11, '#8fd0f0'], [10, '#78c2ea'], [8, '#62b3e2']]) {
      const top = y + n * 3.5;
      b.walls('glass', -w, y, -4 - w, w, top, -4 + w, c, c, 14, y);
      b.box('flat', -w - 0.4, top, -4.4 - w, w + 0.4, top + 1, -3.6 + w, '#fff');
      y = top;
      w *= 0.8;
    }
    w /= 0.8;
    b.lathe('flat', 0, -4, [[w * 1.1, y + 1], [2.4, y + 14], [0.5, y + 22], [0.15, y + 44], [0, y + 44]], 4, ['#e9f7ff', '#ffc400', '#ff4b33'], { flat: true });
    F.solid(-22, -22, 22, 14, 100);
  },
  hotel(ctx, F) {
    const { b } = ctx;
    plinth(b, F, -30, -28, 30, 24, '#f3d9c6');
    b.walls('stucco', -27, 0, -22, 27, 42, -6, '#ffa6c4', '#ff8fb2', 14, 0);
    for (const s of [-1, 1]) {
      b.walls('stucco', s * 20 - 7, 0, -6, s * 20 + 7, 31.5, 10, '#ffb8cf', '#ff9cbc', 14, 0);
      b.box('flat', s * 20 - 7.5, 31.5, -6, s * 20 + 7.5, 33, 10.5, '#fff');
      b.lathe('flat', s * 20, 2, [[8, 33], [3, 40], [0, 44]], 4, '#19b5a5', { flat: true });
    }
    b.box('flat', -27.5, 42, -22.5, 27.5, 43.4, -5.5, '#fff');
    b.lathe('flat', 0, -14, [[8, 43.4], [8, 47], [6, 51], [0.4, 55], [0.1, 62]], 16, ['#fff', '#19b5a5']);
    b.box('flat', -13, 0, -6, 13, 5, 10, '#fff', { top: '#ff5d8f' });
    signBoard(b, 28, 0, 5.4, 10, 22, 5.5, '#ffc400');
    awning(b, -7, 7, 4.6, 10.1, '#d61f6a');
    F.solid(-27, -22, 27, 10, 42);
    for (const s of [-1, 1]) {
      const p = F.pt(s * 10, 17);
      ctx.props.add('palm', p[0], p[1], { s: 1.2 });
    }
  },
  cityhall(ctx, F) {
    const { b } = ctx;
    plinth(b, F, -30, -26, 30, 22, '#e8dcc5');
    b.walls('deco', -27, 0, -20, 27, 14, 4, '#fff6e2', '#e9dabb', 14, 0);
    b.box('flat', -27.6, 14, -20.6, 27.6, 15.4, 4.6, '#fff', { top: '#b9c4b9' });
    steps(b, -12, 12, 8, 2.2, 10);
    b.box('flat', -12, -3, 4, 12, 2.2, 8.1, '#eadfcb');
    columns(b, 6, -10.5, 10.5, 6.8, 2.2, 13.4, 0.8);
    b.box('flat', -12, 13.4, 4, 12, 15.4, 8.4, '#fff');
    b.gable('flat', -12, 15.4, 4, 12, 8.4, 4, '#b9c4b9', '#fff', 'z', 0.3);
    b.cyl('flat', 0, 15, -8, 10, 21, '#fff6e2', 24, 10, { open: true });
    for (let k = 0; k < 14; k++) b.cyl('flat', Math.sin(k * 0.449) * 9.4, 21, -8 + Math.cos(k * 0.449) * 9.4, 0.5, 27, '#fff', 8, 0.5, { open: true });
    b.cyl('flat', 0, 21, -8, 7.6, 27, '#d9c9a6', 20, 7.6, { open: true });
    b.cyl('flat', 0, 27, -8, 10.4, 28.2, '#fff', 24);
    b.sphere('flat', 0, 28.2, -8, 9.2, '#e9b83a', 24, 7, 1.15, 0);
    b.lathe('flat', 0, -8, [[1.6, 38.4], [1.6, 42], [0.2, 45], [0.1, 50]], 10, '#fff');
    flag(b, -20, 0, 14, 12, '#ff4b33');
    flag(b, 20, 0, 14, 12, '#2f9bff');
    F.solid(-27, -20, 27, 9, 20);
  },
  stadium(ctx, F) {
    const { b, world } = ctx;
    const rx = F.w / 2 - 12, k = (F.d / 2 - 16) / rx;
    const zc = -6;
    b.lathe('concrete', 0, zc, [[rx, F.low], [rx, 0], [rx, 5], [rx + 4, 16], [rx + 5, 26]], 48, ['#cfc8ba', '#e9e4da', '#2f9bff', '#f7f4ec'], { sz: k });
    b.lathe('flat2', 0, zc, [[rx - 26, 2], [rx + 5, 26]], 48, '#ff8a3c', { sz: k });
    b.lathe('flat2', 0, zc, [[0, 2], [rx - 26, 2]], 48, '#6fcf4a', { sz: k });
    b.lathe('flat2', 0, zc, [[rx + 6, 26], [rx + 3, 31], [rx - 14, 34]], 48, ['#ffffff', '#dfe8ef'], { sz: k });
    for (let q = 0; q < 24; q++) {
      const a = (q / 24) * 6.283;
      b.beam('flat', [Math.sin(a) * (rx + 0.6), 0, zc + Math.cos(a) * (rx + 0.6) * k], [Math.sin(a) * (rx + 6), 30, zc + Math.cos(a) * (rx + 6) * k], 0.5, '#fff');
    }
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const px = x * rx * 0.86, pz = zc + z * rx * k * 0.86;
      b.beam('flat', [px, 0, pz], [px, 46, pz], 0.7, '#9aa4ae');
      b.box('glow', px - 5, 44, pz - 0.6, px + 5, 49, pz + 0.6, '#fffbe0', { under: true });
    }
    // axis-aligned approximation of the ellipse
    for (let q = 0; q < 7; q++) {
      const a = ((q + 0.5) / 7) * (Math.PI / 2);
      const ex = Math.sin(a) * (rx + 1), ez = Math.cos(a) * (rx + 1) * k;
      F.solid(-ex, zc - ez, ex, zc + ez, 26);
    }
    const front = zc + rx * k;
    b.box('flat', -14, 0, front - 4, 14, 9, front + 5, '#12427a', { top: '#ffc400' });
    b.quad('board', [-13, 9.3, front + 4], [13, 9.3, front + 4], [13, 15.8, front + 4], [-13, 15.8, front + 4], '#fff', [0.501, 0.002, 0.999, 0.002, 0.999, 0.248, 0.501, 0.248]);
    b.box('flat', -13.3, 9, front + 3.4, 13.3, 16.1, front + 3.9, '#222a38');
    F.solid(-14, front - 4, 14, front + 5, 9);
  },
  records(ctx, F) {
    const { b } = ctx;
    const w = F.w / 2, d = F.d / 2;
    plinth(b, F, -w, -d, w, d);
    b.walls('store', -w + 1, 0, -d + 1, w - 1, 5, d - 2, '#c9b3ff', '#b096f5', 15, 0, 5);
    b.walls('brick', -w + 1, 5, -d + 1, w - 1, 12, d - 2, '#8f6bff', '#8f6bff', 14, 5);
    b.box('flat', -w + 0.6, 12, -d + 0.6, w - 0.6, 13, d - 1.6, '#ffe04a');
    signBoard(b, 0, 0, 6, d - 1.2, 16, 4, '#ffe04a');
    F.solid(-w + 1, -d + 1, w - 1, d - 2, 13);
    // giant vinyl on the roof
    const p = F.pt(0, 0);
    for (const s of [0, Math.PI]) {
      b.at(p[0], F.y + 19, p[1], F.yaw + s);
      for (let k = 0; k < 28; k++) {
        const a = (k / 28) * 6.283, c = ((k + 1) / 28) * 6.283;
        const ring = (r0, r1, col, z) => b.quad('flat', [Math.cos(a) * r0, Math.sin(a) * r0, z], [Math.cos(a) * r1, Math.sin(a) * r1, z], [Math.cos(c) * r1, Math.sin(c) * r1, z], [Math.cos(c) * r0, Math.sin(c) * r0, z], col);
        ring(2.4, 6.2, k % 7 < 2 ? '#3d3d4a' : '#17131f', 0.3);
        ring(0.5, 2.4, '#ff4b6b', 0.34);
        b.quad('flat2', [Math.cos(a) * 6.2, Math.sin(a) * 6.2, -0.3], [Math.cos(c) * 6.2, Math.sin(c) * 6.2, -0.3], [Math.cos(c) * 6.2, Math.sin(c) * 6.2, 0.3], [Math.cos(a) * 6.2, Math.sin(a) * 6.2, 0.3], '#26222f');
      }
    }
  },
  arcade(ctx, F) {
    const { b } = ctx;
    const w = F.w / 2, d = F.d / 2;
    plinth(b, F, -w, -d, w, d, '#3a3355');
    b.walls('store', -w + 1, 0, -d + 1, w - 1, 5, d - 2, '#a99cff', '#8a7be0', 15, 0, 5);
    b.box('flat', -w + 1, 5, -d + 1, w - 1, 11, d - 2, '#241848');
    signBoard(b, 5, 0, 5.8, d - 1.5, 18, 4.5, '#ff2fa8');
    F.solid(-w + 1, -d + 1, w - 1, d - 2, 11);
    // pixel invader
    const art = ['0010000010', '0001000100', '0011111110', '0110111011', '1111111111', '1011111101', '1010000101', '0001101100'];
    art.forEach((row, r) => [...row].forEach((c, q) => c === '1' && b.box('glow', (q - 5) * 1.05, 19.5 - r * 1.05, -1, (q - 5) * 1.05 + 1.02, 20.52 - r * 1.05, 0, '#39ff88', { under: true })));
    for (const s of [-1, 1]) b.box('glow', s * (w - 1) - 0.2, 0, d - 2, s * (w - 1) + 0.2, 11.2, d - 1.6, '#ff2fa8');
    b.box('glow', -w + 1, 11, d - 2, w - 1, 11.35, d - 1.6, '#19e3ff');
  },
  station(ctx, F) {
    const { b } = ctx;
    plinth(b, F, -32, -28, 32, 22, '#d8c4a8');
    const wall = '#d98a55';
    b.walls('brick', -30, 0, -20, 30, 11, 6, wall, '#c27544', 14, 0);
    b.box('flat', -30.6, 11, -20.6, 30.6, 12.2, 6.6, '#ffe9c4', { top: '#7a5a4a' });
    b.box('concrete', -13, 0, -18, 13, 17, 10, '#e89a62', { bottom: '#c97a48' });
    b.gable('flat', -13, 17, -18, 13, 10, 7, '#3f7d74', '#e89a62', 'z', 0.8);
    // arched glass
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI, c = ((k + 1) / 10) * Math.PI;
      b.quad('flat', [0, 9, 10.1], [Math.cos(a) * 7, 9 + Math.sin(a) * 7, 10.1], [Math.cos(c) * 7, 9 + Math.sin(c) * 7, 10.1], [0, 9, 10.1], k % 2 ? '#9fdcf2' : '#7ec4e0');
    }
    b.box('flat', -7, 2, 10, 7, 9, 10.12, '#6fb5d3');
    for (const x of [-7, -3.5, 0, 3.5, 7]) b.box('flat', x - 0.2, 0, 10, x + 0.2, 9 + Math.sqrt(Math.max(0, 49 - x * x)), 10.3, '#ffe9c4');
    // clock tower
    b.box('concrete', 20, 0, -10, 28, 30, -2, '#e89a62', { bottom: '#c97a48' });
    b.box('flat', 19.4, 29, -10.6, 28.6, 30.5, -1.4, '#ffe9c4');
    b.lathe('flat', 24, -6, [[5.8, 30.5], [0, 39]], 4, '#3f7d74', { flat: true });
    b.box('flat', 21.6, 22.6, -2, 26.4, 27.4, -1.8, '#fff');
    b.box('flat', 23.8, 25, -1.8, 24.2, 27, -1.7, '#17130d');
    b.box('flat', 24, 24.8, -1.8, 25.6, 25.2, -1.7, '#17130d');
    signBoard(b, 7, 0, 17.6, 11, 16, 4);
    F.solid(-30, -20, 30, 6, 12);
    F.solid(-13, 6, 13, 10, 17);
  },
  mall(ctx, F) {
    const { b } = ctx;
    plinth(b, F, -33, -28, 33, 24, '#dfe6e6');
    b.box('concrete', -31, 0, -24, 31, 13, 8, '#f3fbf9', { bottom: '#cfe3df', top: '#aebcbc' });
    b.walls('store', -31.1, 0, -24, 31.1, 5, 8.1, '#ffffff', '#ffffff', 15, 0, 5);
    const cols = ['#ff5d8f', '#ffc400', '#19c3b2', '#2f9bff', '#8f6bff'];
    cols.forEach((c, k) => b.box('flat', -29 + k * 12.2, 5.6, 8, -20 + k * 12.2, 12 + (k % 2) * 3, 8.6, c));
    b.cyl('glass', 0, 0, 8, 8, 17, '#c9f0ee', 20, 8, { open: true });
    b.sphere('glass', 0, 17, 8, 8, '#c9f0ee', 20, 5, 0.6, 0);
    signBoard(b, 6, 0, 13, 16.6, 16, 4, '#ffc400');
    F.solid(-31, -24, 31, 9, 13);
    F.solid(-8, 9, 8, 15.5, 17);
    for (let k = 0; k < 6; k++) {
      const p = F.pt(-26 + k * 10.4, 17);
      if (k !== 2 && k !== 3) ctx.props.add('palm', p[0], p[1], { s: 0.9 });
    }
  },
  park(ctx) {
    const { b, world, props } = ctx;
    const x = colX[7], z = rowZ[3];
    const y = terrain(x, z) + 0.12;
    // pond
    b.at(x, y, z);
    b.cyl('flat', 0, 0, 0, 15.5, 0.1, '#e9dcc0', 36, 15);
    b.cyl('flat', 0, 0.1, 0, 13.5, 0.13, '#ffcf3f', 36);
    b.cyl('flat', 0, 0.13, 0, 12.6, 0.16, '#39b6e8', 36);
    b.cyl('flat', 0, 0.16, 0, 7, 0.18, '#62cdf3', 30);
    b.lathe('flat', 0, 0, [[2.6, 0], [2.8, 0.9], [2.2, 0.9], [0.5, 1], [0.4, 3], [1.7, 3.4], [0.3, 3.5], [0.25, 4.6], [0.8, 4.9], [0, 5]], 14, '#fff3d6');
    world.addSolid(x - 2.4, z - 2.4, x + 2.4, z + 2.4, y - 2, y + 3, 'fountain');
    // crossing paths follow the removed streets
    const path = (x0, z0, x1, z1) => {
      const Y = (a, c) => terrain(a, c) + 0.15;
      b.at().quad('sand', [x0, Y(x0, z1), z1], [x1, Y(x1, z1), z1], [x1, Y(x1, z0), z0], [x0, Y(x0, z0), z0], '#ffe3a8', [x0 / 8, z1 / 8, x1 / 8, z1 / 8, x1 / 8, z0 / 8, x0 / 8, z0 / 8]);
    };
    path(x - 4, rowZ[2] + CURB, x + 4, z - CURB);
    path(x - 4, z + CURB, x + 4, rowZ[4] - CURB);
    path(colX[6] + CURB, z - 4, x - CURB, z + 4);
    path(x + CURB, z - 4, colX[8] - CURB, z + 4);
    // gate on the south side
    const zone = L.landmarkById.park.zone;
    const gz = rowZ[4] - CURB - 1;
    b.at(zone.x, terrain(zone.x, gz), gz);
    for (const s of [-1, 1]) {
      b.box('concrete', s * 7 - 0.9, 0, -0.9, s * 7 + 0.9, 7, 0.9, '#e8dcc5');
      b.sphere('flat', s * 7, 7.8, 0, 0.95, '#ffc400', 12, 7);
      world.addSolid(zone.x + s * 7 - 0.9, gz - 0.9, zone.x + s * 7 + 0.9, gz + 0.9, y - 20, y + 20, 'gate');
    }
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI, c = ((k + 1) / 14) * Math.PI;
      b.beam('flat', [Math.cos(a) * 7, 7 + Math.sin(a) * 3.4, 0], [Math.cos(c) * 7, 7 + Math.sin(c) * 3.4, 0], 0.35, '#3aa845');
    }
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * 6.283;
      if (Math.abs(Math.sin(a) * 19) > 6 && Math.abs(Math.cos(a) * 19) > 6) props.add('bench', x + Math.sin(a) * 19, z + Math.cos(a) * 19, { yaw: a + Math.PI });
    }
    kicker(ctx, x - 34, z, Math.PI / 2, 11, 6, 3);
    kicker(ctx, x + 34, z, -Math.PI / 2, 11, 6, 3);
  },
  pier(ctx) {
    const { b, world, props } = ctx;
    const z = L.landmarkById.pier.zone.z;
    const x0 = L.BEACH_EDGE, x1 = x0 - 118, hw = 13, y = 3.1;
    world.addDeck(x0 + 0.5, z, y - 0.05, x1, z, y, hw, { tag: 'pier' });
    b.at().quad('plank', [x1, y, z + hw], [x0, y, z + hw], [x0, y, z - hw], [x1, y, z - hw], '#fff', [0, 0, 14, 0, 14, 3.2, 0, 3.2]);
    for (const s of [-1, 1]) {
      b.box('flat', x1, y - 0.7, z + s * hw - 0.2, x0, y + 0.02, z + s * hw + 0.2, '#8a5a30');
      for (let x = x1; x < x0; x += 6) {
        b.cyl('flat', x, -8, z + s * (hw - 0.6), 0.4, y - 0.1, '#6e4727', 7, 0.4, { open: true });
        b.box('flat', x - 0.1, y, z + s * hw - 0.1, x + 0.1, y + 1.1, z + s * hw + 0.1, '#fff');
        if (x + 6 < x0 - 8) world.addSolid(x, z + s * hw - 0.15, x + 6, z + s * hw + 0.15, y - 1, y + 1.0, 'rail').noTop = true;
      }
      b.box('flat', x1, y + 1, z + s * hw - 0.08, x0, y + 1.15, z + s * hw + 0.08, '#fff');
    }
    // gateway arch
    b.at(x0 + 1, 3.1, z, Math.PI / 2);
    for (const s of [-1, 1]) {
      b.box('flat', s * 11 - 1.1, 0, -1.1, s * 11 + 1.1, 10, 1.1, '#ff5d8f', { bottom: '#e0437a' });
      b.sphere('flat', s * 11, 11, 0, 1.3, '#ffc400', 12, 7);
      const px = x0 + 1, pz = z - s * 11;
      world.addSolid(px - 1.1, pz - 1.1, px + 1.1, pz + 1.1, 0, 14, 'gate');
    }
    b.box('flat', -11, 7.4, -0.5, 11, 10, 0.5, '#19c3b2');
    signBoard(b, 27, 0, 10.2, 0.6, 14, 3.5, '#ffc400');
    b.at(x0 + 1, 3.1, z, -Math.PI / 2);
    signBoard(b, 27, 0, 10.2, 0.6, 14, 3.5, '#ffc400');
    // stalls along the south side
    b.at();
    const cols = ['#ff4b33', '#19b5fe', '#ffc400', '#36c46b'];
    for (let k = 0; k < 4; k++) {
      const x = x0 - 18 - k * 13;
      b.box('flat', x - 4, y, z + 7.6, x + 4, y + 3, z + 12, '#fff3dc');
      const roof = cols[k];
      b.gable('flat', x - 4, y + 3, z + 7.6, x + 4, z + 12, 1.8, roof, roof, 'x', 0.6);
      world.addSolid(x - 4, z + 7.6, x + 4, z + 12, y - 1, y + 3.4, 'stall');
    }
    kicker(ctx, x0 - 74, z - 6, -Math.PI / 2, 10, 5, 3, y);
    ctx.ferris = { x: x1 + 16, y: y + 17, z: z - 1, r: 15 };
    for (const s of [-1, 1]) {
      b.beam('flat', [x1 + 7, y, z - 1 + s * 3.4], [x1 + 16, y + 17, z - 1 + s * 2.4], 0.45, '#fff');
      b.beam('flat', [x1 + 25, y, z - 1 + s * 3.4], [x1 + 16, y + 17, z - 1 + s * 2.4], 0.45, '#fff');
    }
    world.addSolid(x1 + 6, z - 5, x1 + 26, z + 3, y - 1, y + 9, 'ferris');
  },
  harbor(ctx) {
    const { b, world, props } = ctx;
    const zone = L.landmarkById.harbor.zone;
    const z0 = L.Z1 + CURB, y = 3.12;
    b.at(zone.x, y, z0 + 9);
    b.box('flat', -16, 0, -5, 16, 7, 6, '#f4f7fa', { bottom: '#cfdbe4' });
    b.box('flat', -16.4, 7, -5.4, 16.4, 8.4, 6.4, '#12427a');
    b.box('flat', -15, 1.6, -5.1, 15, 4.6, -5, '#79c2e6');
    b.at(zone.x, y, z0 + 9, Math.PI);
    signBoard(b, 30, 0, 8.8, 5, 16, 4, '#ffc400');
    b.at();
    world.addSolid(zone.x - 16, z0 + 4, zone.x + 16, z0 + 15, 0, 10.5, 'building');
    // container stacks on the quay
    const cols = ['#e8332a', '#2f7fe0', '#ffb300', '#2aa866', '#ff7a1f', '#7a4bd0'];
    const rng = ctx.rng;
    for (const cx of [-400, -230, -170, 60, 120, 270, 420]) {
      const n = rng.int(1, 3);
      for (let k = 0; k < n; k++) b.box('warehouse', cx - 6, y + k * 2.7, z0 + 12, cx + 6, y + k * 2.7 + 2.65, z0 + 15, rng.pick(cols));
      world.addSolid(cx - 6, z0 + 12, cx + 6, z0 + 15, 0, y + n * 2.7, 'container');
    }
    // cranes
    for (const cx of [-330, 220]) {
      const g = L.QUAY_EDGE - 3;
      for (const [a, c] of [[-6, -5], [6, -5], [-6, 1], [6, 1]]) {
        b.beam('flat', [cx + a, y, g + c], [cx + a * 0.8, y + 30, g + c], 0.6, '#ff5a3c');
        world.addSolid(cx + a - 0.6, g + c - 0.6, cx + a + 0.6, g + c + 0.6, 0, 30, 'crane');
      }
      b.box('flat', cx - 6, y + 29, g - 6, cx + 6, y + 32, g + 2, '#ff5a3c', { under: true });
      b.beam('flat', [cx, y + 31, g - 14], [cx, y + 31, g + 40], 1, '#ff5a3c');
      b.beam('flat', [cx, y + 42, g - 2], [cx, y + 32, g + 34], 0.2, '#444');
      b.beam('flat', [cx, y + 31, g - 2], [cx, y + 43, g - 2], 0.5, '#ff5a3c');
      b.box('flat', cx - 2, y + 27, g + 14, cx + 2, y + 30, g + 18, '#fff', { under: true });
    }
    // container ship moored in the bay
    const sz = L.QUAY_EDGE + 20;
    b.at(90, 0, sz, Math.PI / 2);
    b.box('flat', -8, -3, -50, 8, 5.5, 44, '#12427a', { bottom: '#b3231b' });
    b.quad('flat2', [-8, -3, 44], [0, -3, 58], [0, 6.5, 62], [-8, 5.5, 44], '#12427a');
    b.quad('flat2', [0, -3, 58], [8, -3, 44], [8, 5.5, 44], [0, 6.5, 62], '#12427a');
    b.quad('flat2', [-8, 5.5, 44], [8, 5.5, 44], [0, 6.5, 62], [0, 6.5, 62], '#9aa4ae');
    b.box('flat', -7, 5.5, -48, 7, 17, -38, '#fff');
    b.box('flat', -7.2, 13.5, -38.1, 7.2, 15.5, -37.9, '#24435c');
    for (let r = 0; r < 6; r++) for (let c = 0; c < 2; c++) for (let h = 0; h < 1 + ((r * 3 + c) % 3); h++) b.box('warehouse', -7 + c * 7.2, 5.5 + h * 2.7, -34 + r * 12.5, -0.5 + c * 7.2, 8.1 + h * 2.7, -23 + r * 12.5, cols[(r + c * 2 + h) % 6]);
    b.at();
    world.addSolid(40, sz - 8, 152, sz + 8, -8, 12, 'ship');
  },
};
