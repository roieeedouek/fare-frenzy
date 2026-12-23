// Every texture in the game is painted here at boot.
import * as THREE from 'three';
import { makeRng } from '../core/util.js';
import { surface } from './surface.js';
import { paintMurals, paintFloors } from './art.js';

export function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
export function tex(c, { repeat = true, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
function speckle(g, w, h, n, colors, rng, s0 = 1, s1 = 3) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = rng.pick(colors);
    const s = rng.range(s0, s1);
    g.fillRect(rng() * w, rng() * h, s, s);
  }
}

// ------------------------------------------------------------------- facades
// Each facade tile covers 4 window bays x 4 floors, painted near-white so the vertex
// colour tints it. A matching emissive tile lights random windows at night.
const FACADES = {
  // [wall, line, window layout]
  stucco: { wall: '#fff6ea', trim: '#ffffff', w: 0.5, h: 0.56, glass: ['#5d93b8', '#2c5273'], sill: true },
  brick: { wall: '#f1d8c8', trim: '#fff4e2', w: 0.46, h: 0.6, glass: ['#6b8ca6', '#2a4257'], sill: true, brick: true },
  office: { wall: '#eee9df', trim: '#cfc8bb', w: 0.78, h: 0.52, glass: ['#7fc0e6', '#2f6a96'], band: true },
  glass: { wall: '#bcd8ea', trim: '#e6f4fc', w: 0.94, h: 0.88, glass: ['#a5dcf7', '#3f8fc4'], curtain: true },
  deco: { wall: '#fbeed2', trim: '#e0c28c', w: 0.42, h: 0.74, glass: ['#6fa3c4', '#274a66'], fins: true },
  victorian: { wall: '#ffffff', trim: '#ffffff', w: 0.44, h: 0.66, glass: ['#83aac6', '#34536c'], sill: true, siding: true, arch: true },
  warehouse: { wall: '#e8e4dc', trim: '#b9b2a4', w: 0.6, h: 0.34, glass: ['#86a5b5', '#48616f'], ribs: true },
};
function facade(def, seed) {
  const S = 512, B = S / 4;
  const rng = makeRng(seed);
  const em = canvas(S, S, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, S, S);
  });
  const eg = em.getContext('2d'), panes = [];
  const c = canvas(S, S, (g) => {
    g.fillStyle = def.wall;
    g.fillRect(0, 0, S, S);
    if (def.brick) {
      for (let y = 0; y < S; y += 8)
        for (let x = (y / 8) % 2 ? -10 : 0; x < S; x += 20) {
          g.fillStyle = `rgba(150,70,40,${0.08 + rng() * 0.16})`;
          g.fillRect(x + 1, y + 1, 18, 6);
        }
    }
    if (def.siding) {
      g.fillStyle = 'rgba(40,40,80,0.13)';
      for (let y = 0; y < S; y += 10) g.fillRect(0, y, S, 2);
    }
    if (def.ribs) {
      g.fillStyle = 'rgba(40,40,40,0.12)';
      for (let x = 0; x < S; x += 12) g.fillRect(x, 0, 4, S);
    }
    if (def.fins) {
      g.fillStyle = def.trim;
      for (let x = 0; x < S; x += B) g.fillRect(x - 9, 0, 18, S);
    }
    for (let r = 0; r < 4; r++)
      for (let k = 0; k < 4; k++) {
        const w = B * def.w, h = B * def.h;
        const x = k * B + (B - w) / 2, y = r * B + (B - h) / 2;
        if (def.curtain) panes.push([x, y, w, h]);
        else panes.push([x, y, w / 2 - 2, h], [x + w / 2 + 2, y, w / 2 - 2, h]);
        const t = def.curtain ? 3 : 7;
        g.fillStyle = def.trim;
        g.fillRect(x - t, y - t, w + 2 * t, h + 2 * t);
        scrawl(g, rng, x - t, y - t, w + 2 * t, h + 2 * t, def.curtain ? 2.5 : 4);
        if (def.arch) {
          g.beginPath();
          g.ellipse(x + w / 2, y - t, w / 2 + t, 14, 0, Math.PI, 0);
          g.fill();
        }
        const gr = g.createLinearGradient(x, y, x + w * 0.4, y + h);
        gr.addColorStop(0, def.glass[0]);
        gr.addColorStop(1, def.glass[1]);
        g.fillStyle = gr;
        g.fillRect(x, y, w, h);
        // sky glint
        g.save();
        g.beginPath();
        g.rect(x, y, w, h);
        g.clip();
        g.fillStyle = 'rgba(255,255,255,0.28)';
        const o = rng() * w * 0.6;
        g.beginPath();
        g.moveTo(x + o, y);
        g.lineTo(x + o + w * 0.28, y);
        g.lineTo(x + o - w * 0.1, y + h);
        g.lineTo(x + o - w * 0.38, y + h);
        g.fill();
        if (!def.curtain && rng.chance(0.4)) {
          g.fillStyle = 'rgba(255,244,220,0.7)';
          g.fillRect(x, y, w, h * rng.range(0.15, 0.5));
        }
        g.restore();
        scrawl(g, rng, x, y, w, h, 2.5);
        g.fillStyle = def.trim;
        if (!def.curtain) g.fillRect(x + w / 2 - 2, y, 4, h);
        if (def.sill) {
          g.fillRect(x - 11, y + h + 3, w + 22, 8);
          g.fillStyle = 'rgba(30,30,60,0.25)';
          g.fillRect(x - 11, y + h + 11, w + 22, 5);
        }
        if (def.band) {
          g.fillStyle = 'rgba(40,40,60,0.18)';
          g.fillRect(k * B, r * B + B - 5, B, 5);
        }
        if (rng.chance(def.curtain ? 0.4 : 0.5)) {
          eg.fillStyle = rng.pick(['#ffcf73', '#ffdf9a', '#ffb95e', '#bfe6ff']);
          eg.globalAlpha = rng.range(0.35, 1);
          eg.fillRect(x, y, w, h);
          eg.globalAlpha = 1;
        }
      }
  });
  return { map: tex(glaze(c, panes), { aniso: 16 }), emissiveMap: tex(em) };
}

/** A rectangle in wobbly ink, gone over twice. */
function scrawl(g, rng, x, y, w, h, lw) {
  g.strokeStyle = 'rgba(38,20,60,.8)';
  g.lineCap = 'round';
  const j = () => (rng() - 0.5) * lw * 0.9;
  for (let q = 0; q < 2; q++) {
    g.lineWidth = lw * (q ? 0.45 : 0.8);
    g.beginPath();
    for (const [a, b, c, d] of [[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]]) {
      g.moveTo(a + j(), b + j());
      g.quadraticCurveTo((a + c) / 2 + j() * 1.6, (b + d) / 2 + j() * 1.6, c + j(), d + j());
    }
    g.stroke();
  }
}

// ---------------------------------------------------------------- storefronts
function storefront() {
  const W = 1024, H = 256;
  const rng = makeRng(77);
  const em = canvas(W, H, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
  });
  const eg = em.getContext('2d');
  const c = canvas(W, H, (g) => {
    g.fillStyle = '#f4efe6';
    g.fillRect(0, 0, W, H);
    for (let k = 0; k < 4; k++) {
      const x = k * 256;
      g.fillStyle = '#3a3f4b';
      g.fillRect(x + 12, 30, 232, 226);
      const gr = g.createLinearGradient(0, 30, 0, 220);
      gr.addColorStop(0, '#b9e4f5');
      gr.addColorStop(1, '#5f90ab');
      g.fillStyle = gr;
      g.fillRect(x + 22, 40, 130, 170);
      g.fillStyle = rng.pick(['#7b4a2a', '#22606b', '#a33327', '#3f5a2c']);
      g.fillRect(x + 162, 40, 72, 216);
      g.fillStyle = '#a9d8ea';
      g.fillRect(x + 172, 52, 52, 110);
      g.fillStyle = '#ffd24a';
      g.fillRect(x + 172, 176, 6, 22);
      for (let q = 0; q < 6; q++) {
        g.fillStyle = rng.pick(['#ff5d5d', '#ffd24a', '#4ac7ff', '#7be06b', '#ff8ad0', '#ffffff']);
        const h = rng.range(20, 60);
        g.fillRect(x + 28 + q * 20, 208 - h, 15, h);
      }
      g.fillStyle = 'rgba(255,255,255,.35)';
      g.beginPath();
      g.moveTo(x + 60, 40);
      g.lineTo(x + 95, 40);
      g.lineTo(x + 55, 210);
      g.lineTo(x + 22, 210);
      g.fill();
      for (const r of [[12, 30, 232, 224], [22, 40, 130, 170], [162, 40, 72, 214], [172, 52, 52, 110]]) scrawl(g, rng, x + r[0], r[1], r[2], r[3], 4);
      eg.fillStyle = '#ffdc9a';
      eg.fillRect(x + 22, 40, 130, 170);
      eg.fillRect(x + 172, 52, 52, 110);
    }
  });
  return { map: tex(glaze(c, [0, 1, 2, 3].flatMap((k) => [[k * 256 + 22, 40, 130, 170], [k * 256 + 172, 52, 52, 110]])), { aniso: 16 }), emissiveMap: tex(em) };
}

// -------------------------------------------------------------------- ground
function roadTex() {
  // u across the 16 m carriageway, v along 16 m
  return canvas(512, 512, (g, w, h) => {
    const rng = makeRng(5);
    g.fillStyle = '#5d606b';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 5000, ['#666a75', '#565964', '#6d707b', '#52555f'], rng);
    g.fillStyle = 'rgba(40,40,50,0.13)';
    for (const x of [0.11, 0.2, 0.31, 0.4, 0.6, 0.69, 0.8, 0.89]) g.fillRect(x * w - 14, 0, 28, h);
    g.fillStyle = '#ffc928';
    g.fillRect(w / 2 - 9, 0, 6, h);
    g.fillRect(w / 2 + 3, 0, 6, h);
    g.fillStyle = '#f3f3ee';
    for (const x of [0.25, 0.75]) for (let y = 0; y < 2; y++) g.fillRect(x * w - 3, y * 256 + 40, 6, 130);
    g.fillRect(8, 0, 5, h);
    g.fillRect(w - 13, 0, 5, h);
  });
}
function crossTex() {
  // 24 m x 24 m intersection: asphalt + corner pavements are separate; this is the 16 m core
  return canvas(512, 512, (g, w, h) => {
    const rng = makeRng(6);
    g.fillStyle = '#5a5d68';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 5000, ['#636672', '#53565f', '#6a6d78'], rng);
    g.strokeStyle = 'rgba(30,30,40,.18)';
    g.lineWidth = 26;
    for (const r of [150, 330]) {
      g.beginPath();
      g.arc(0, 0, r, 0, 2);
      g.stroke();
      g.beginPath();
      g.arc(w, h, r, 3, 5);
      g.stroke();
    }
  });
}
function zebraTex() {
  return canvas(512, 128, (g, w, h) => {
    g.fillStyle = '#5a5d68';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#f4f4f0';
    for (let k = 0; k < 10; k++) g.fillRect(14 + k * 50, 18, 30, 92);
  });
}
/** Crossings near the sights are striped in every colour. */
function rainbowTex() {
  return canvas(512, 128, (g, w, h) => {
    g.fillStyle = '#4a4660';
    g.fillRect(0, 0, w, h);
    const C = ['#ff3b5c', '#ff8a1f', '#ffd21f', '#39d36b', '#19c3e0', '#4a6bff', '#a04bff', '#ff4fb0', '#ff3b5c', '#ff8a1f'];
    for (let k = 0; k < 10; k++) {
      g.fillStyle = C[k];
      g.fillRect(6 + k * 50, 10, 46, 108);
    }
  });
}
function paveTex() {
  return canvas(256, 256, (g, w, h) => {
    const rng = makeRng(8);
    g.fillStyle = '#e2d9c8';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        g.fillStyle = `rgba(${rng.chance(0.5) ? '255,255,255' : '120,100,80'},${rng() * 0.16})`;
        g.fillRect(x * 64, y * 64, 64, 64);
        g.strokeStyle = 'rgba(120,105,85,.45)';
        g.lineWidth = 2;
        g.strokeRect(x * 64 + 1, y * 64 + 1, 62, 62);
      }
  });
}
function noiseTex(base, colors, n, seed, s0, s1) {
  return canvas(512, 512, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, n, colors, makeRng(seed), s0, s1);
  });
}
function plankTex() {
  return canvas(256, 256, (g, w, h) => {
    const rng = makeRng(12);
    for (let y = 0; y < 8; y++) {
      g.fillStyle = rng.pick(['#c98f55', '#bd8249', '#d39c61', '#b77c45']);
      g.fillRect(0, y * 32, w, 32);
      g.fillStyle = 'rgba(70,35,10,.55)';
      g.fillRect(0, y * 32, w, 3);
      g.fillStyle = 'rgba(70,35,10,.14)';
      for (let k = 0; k < 5; k++) g.fillRect(rng() * w, y * 32 + rng() * 28, rng.range(30, 90), 2);
    }
  });
}

// ---------------------------------------------------------------------- signs
export const DISPLAY = '"Bowlby One", "Arial Black", Impact, sans-serif';
const SHOPS = [
  ['LOUD RECORDS', '#5b2bd6', '#ffe04a'], ['MEGA SLICE', '#e3261b', '#fff3c2'], ["BUCKET O' CLUCK", '#ff8a1f', '#fff'], ['BURGER ROCKET', '#12327a', '#ffce2e'],
  ['WIPEOUT', '#0fb5a5', '#fff'], ['PIXEL PALACE', '#1a1036', '#ff4fc3'], ['MEGA MALL', '#0fa89b', '#fff'], ['UNION STATION', '#5b2f17', '#ffe2a8'],
  ['TACO TORNADO', '#ffd21f', '#d4261a'], ['BEAN THERE', '#4a2b1a', '#ffe9c4'], ['SUDS & DUDS', '#2f9bff', '#fff'], ['PAWN STORM', '#1f6b3a', '#ffe04a'],
  ['DONUT PANIC', '#ff6fae', '#fff'], ['SHOE FURY', '#111', '#fff'], ['NOODLE NUT', '#c3281f', '#ffe9b0'], ['GOOD GUITARS', '#f2541b', '#fff6dd'],
  ['HAIR FORCE', '#8f2bd6', '#fff'], ['BIKE ME UP', '#17a34a', '#fff'], ['PIE HARD', '#7a1f1f', '#ffd98a'], ['THE DAILY GRIND', '#26323f', '#ffcf5a'],
  ['COSMIC COMICS', '#1246c4', '#ffe52e'], ['SMOOTHIE CRIB', '#ff9a2e', '#fff'], ['WOK & ROLL', '#101010', '#ff4b33'], ['LUCKY LAUNDRY', '#fff', '#1a6bd6'],
  ['FISH & TRICKS', '#1a7fae', '#fff'], ['FLOWER POWER', '#ff77b7', '#fff8d0'], ['VOLT VIDEO', '#ffe52e', '#1a1a1a'], ['SUNSET PIER', '#ff5d8f', '#fff3c0'],
  ['HOTEL FANTASTICO', '#d61f6a', '#fff'], ['HOSPITAL', '#fff', '#e3261b'], ['HARBOR TERMINAL', '#12427a', '#fff'], ['TAXI', '#ffc400', '#111'],
];
export const SIGN_COUNT = SHOPS.length;
const fitText = (g, text, maxW, size) => {
  g.font = `${size}px ${DISPLAY}`;
  const w = g.measureText(text).width;
  if (w > maxW) g.font = `${(size * maxW) / w}px ${DISPLAY}`;
};
function signAtlas() {
  return canvas(2048, 1024, (g) => {
    SHOPS.forEach(([t, bg, fg], k) => {
      const x = (k % 4) * 512, y = Math.floor(k / 4) * 128;
      g.fillStyle = bg;
      g.fillRect(x, y, 512, 128);
      g.strokeStyle = fg;
      g.lineWidth = 6;
      g.strokeRect(x + 9, y + 9, 494, 110);
      g.fillStyle = fg;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      fitText(g, t, 450, 74);
      g.fillText(t, x + 256, y + 68);
    });
  });
}
/** uv rect for sign k */
export const signUV = (k) => {
  const x = (k % 4) / 4, y = 1 - (Math.floor(k / 4) + 1) / 8;
  return [x + 0.002, y + 0.004, x + 0.248, y + 0.121];
};

const BOARDS = [
  { bg: ['#ff5a1f', '#ffc400'], a: 'FIZZ BOMB', b: 'NOW 200% LOUDER', art: 'can' },
  { bg: ['#18c0ff', '#1a53d6'], a: 'SKY HIGH AIR', b: 'WE MOSTLY LAND', art: 'plane' },
  { bg: ['#ff3f9e', '#7a1fd0'], a: 'RADIO 99.9 PUNK', b: 'TURN IT UP', art: 'bolt' },
  { bg: ['#fff1b8', '#ffd02e'], a: 'MEGA SLICE', b: 'ONE SLICE. EIGHT MEALS.', art: 'pizza', ink: '#b3170c' },
  { bg: ['#0f2a1d', '#1fae5b'], a: 'LAWYER LARRY', b: 'CRASHED? CALL ANYWAY', art: 'star' },
  { bg: ['#12103a', '#3b2fc0'], a: 'STARLIGHT', b: 'LOOK UP. NOT WHILE DRIVING.', art: 'star' },
  { bg: ['#ffffff', '#bfe9ff'], a: 'WIPEOUT WAX', b: 'STICK TO SOMETHING', art: 'wave', ink: '#0b5fa5' },
  { bg: ['#ffc400', '#ff9d00'], a: 'FARE FRENZY CABS', b: 'BUCKLE UP, BUTTERCUP', art: 'taxi', ink: '#17130d' },
];
export const BOARD_COUNT = BOARDS.length;
function boardAtlas() {
  return canvas(2048, 1024, (g) => {
    BOARDS.forEach((b, k) => {
      const x = (k % 2) * 1024, y = Math.floor(k / 2) * 256;
      const gr = g.createLinearGradient(x, y, x + 1024, y + 256);
      gr.addColorStop(0, b.bg[0]);
      gr.addColorStop(1, b.bg[1]);
      g.fillStyle = gr;
      g.fillRect(x, y, 1024, 256);
      g.save();
      g.beginPath();
      g.rect(x, y, 1024, 256);
      g.clip();
      g.translate(x + 850, y + 128);
      g.fillStyle = 'rgba(255,255,255,.18)';
      for (let r = 0; r < 12; r++) {
        g.rotate(Math.PI / 6);
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(700, -60);
        g.lineTo(700, 60);
        g.fill();
      }
      art(g, b.art);
      g.restore();
      g.fillStyle = b.ink || '#fff';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      fitText(g, b.a, 640, 92);
      g.fillText(b.a, x + 40, y + 104);
      fitText(g, b.b, 620, 40);
      g.fillText(b.b, x + 42, y + 188);
    });
  });
}
function art(g, kind) {
  g.lineWidth = 8;
  g.strokeStyle = '#17130d';
  const shape = (fill, pts) => {
    g.fillStyle = fill;
    g.beginPath();
    pts.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)));
    g.closePath();
    g.fill();
    g.stroke();
  };
  if (kind === 'can') {
    g.rotate(0.25);
    shape('#1fb6ff', [[-50, -90], [50, -90], [50, 90], [-50, 90]]);
    shape('#fff', [[-50, -20], [50, -50], [50, 20], [-50, 50]]);
  } else if (kind === 'plane') {
    g.rotate(-0.3);
    shape('#fff', [[-110, 0], [60, -26], [110, 0], [60, 26]]);
    shape('#ffc400', [[-10, 0], [-60, 90], [-20, 90], [40, 0]]);
    shape('#ff4b33', [[-110, 0], [-130, -60], [-95, -60], [-60, -8]]);
  } else if (kind === 'bolt') {
    shape('#ffe52e', [[20, -110], [-70, 20], [-10, 20], [-30, 110], [70, -30], [10, -30]]);
  } else if (kind === 'pizza') {
    shape('#ffb52e', [[-100, -80], [100, -80], [0, 110]]);
    shape('#c9762b', [[-110, -100], [110, -100], [100, -70], [-100, -70]]);
    g.fillStyle = '#d5281b';
    for (const [a, b] of [[-40, -40], [35, -35], [0, 20]]) {
      g.beginPath();
      g.arc(a, b, 20, 0, 7);
      g.fill();
    }
  } else if (kind === 'wave') {
    shape('#19b5fe', [[-120, 80], [-90, -10], [-20, -80], [60, -70], [100, -20], [50, -30], [20, 10], [60, 60], [120, 80]]);
  } else if (kind === 'taxi') {
    shape('#fff', [[-120, 30], [-110, -10], [-60, -16], [-30, -62], [50, -62], [80, -16], [120, -6], [124, 30]]);
    g.fillStyle = '#17130d';
    for (const a of [-68, 70]) {
      g.beginPath();
      g.arc(a, 34, 26, 0, 7);
      g.fill();
    }
  } else {
    const p = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 45 : 105, a = (i * Math.PI) / 5 - Math.PI / 2;
      p.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    shape('#ffe52e', p);
  }
}
export const boardUV = (k) => {
  const x = (k % 2) / 2, y = 1 - (Math.floor(k / 2) + 1) / 4;
  return [x + 0.001, y + 0.002, x + 0.499, y + 0.248];
};

const checker = () =>
  canvas(128, 128, (g) => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#17130d';
    g.fillRect(0, 0, 64, 64);
    g.fillRect(64, 64, 64, 64);
  });
const chevron = () =>
  canvas(256, 256, (g) => {
    g.fillStyle = '#ffc400';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#17130d';
    for (const y of [0, 128]) {
      g.beginPath();
      g.moveTo(0, y + 100);
      g.lineTo(128, y + 20);
      g.lineTo(256, y + 100);
      g.lineTo(256, y + 150);
      g.lineTo(128, y + 70);
      g.lineTo(0, y + 150);
      g.fill();
    }
  });
export const softDot = () =>
  tex(
    canvas(64, 64, (g) => {
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.5, 'rgba(255,255,255,.55)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
    }),
    { repeat: false },
  );

/** Two looks for particles side by side: a soft dot, and a cartoon puff of smoke. */
export const particleTex = () =>
  tex(
    canvas(256, 128, (g) => {
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 60);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.45, 'rgba(255,255,255,.75)');
      r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 128, 128);
      const lobes = [[0, 0, 34], [-24, 10, 22], [24, 12, 23], [-15, -19, 23], [17, -20, 21], [2, 24, 24]];
      const blob = (c, dy, k) => {
        g.fillStyle = c;
        for (const [x, y, q] of lobes) {
          g.beginPath();
          g.arc(192 + x, 64 + y + dy, q * k, 0, 7);
          g.fill();
        }
      };
      g.filter = 'blur(3px)';
      blob('#c3cfe2', 2, 1);
      blob('#ffffff', -4, 0.86);
      g.filter = 'none';
    }),
    { repeat: false },
  );

/** Mark window panes in a facade's alpha, for the sky reflections. */
function glaze(c, panes) {
  const g = c.getContext('2d'), img = g.getImageData(0, 0, c.width, c.height);
  for (const r of panes) {
    const [x0, y0, w, h] = r.map(Math.round);
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) img.data[(y * c.width + x) * 4 + 3] = 128;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** All shared world materials. `night` materials get their emissive driven by the sky. */
export function makeMaterials() {
  const M = {};
  const std = (o) => new THREE.MeshLambertMaterial({ vertexColors: true, ...o });
  M.flat = std({});
  M.flat2 = std({ side: THREE.DoubleSide });
  M.night = [];
  let s = 1;
  for (const k of Object.keys(FACADES)) {
    const f = facade(FACADES[k], 100 + s++);
    M[k] = surface(std({ map: f.map, emissiveMap: f.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0 }), 'window');
    M.night.push([M[k], 0.95]);
  }
  const st = storefront();
  M.store = surface(std({ map: st.map, emissiveMap: st.emissiveMap, emissive: 0xffffff, emissiveIntensity: 0 }), 'window');
  M.night.push([M.store, 1.1]);
  M.road = std({ map: tex(roadTex(), { aniso: 16 }) });
  M.cross = std({ map: tex(crossTex(), { aniso: 16 }) });
  M.floor = std({ map: tex(canvas(2048, 2048, (g) => paintFloors(g, 1024, crossTex())), { repeat: false, aniso: 16 }) });
  M.rainbow = std({ map: tex(rainbowTex(), { aniso: 16 }) });
  const mural = tex(canvas(4096, 2048, (g) => paintMurals(g, 1024)), { repeat: false });
  M.mural = std({ map: mural, emissiveMap: mural, emissive: 0xffffff, emissiveIntensity: 0 });
  M.night.push([M.mural, 0.3]);
  M.zebra = std({ map: tex(zebraTex(), { aniso: 16 }) });
  M.pave = std({ map: tex(paveTex(), { aniso: 16 }) });
  M.grass = std({ map: tex(noiseTex('#ffffff', ['#e8f5d8', '#d6ebc0', '#f7ffe9', '#cfe6b5'], 2600, 3, 3, 9)) });
  M.sand = std({ map: tex(noiseTex('#ffffff', ['#f3e6c8', '#e9d9b4', '#fffaf0'], 3000, 4, 2, 5)) });
  M.concrete = std({ map: tex(noiseTex('#ffffff', ['#eeeeee', '#e2e2e2', '#f8f8f8'], 2600, 9, 3, 10)) });
  for (const k of ['road', 'cross', 'floor', 'rainbow', 'zebra', 'pave', 'grass', 'sand', 'concrete']) surface(M[k], 'ground');
  M.plank = std({ map: tex(plankTex()) });
  M.checker = std({ map: tex(checker()) });
  M.chevron = std({ map: tex(chevron()) });
  const sign = tex(signAtlas(), { repeat: false });
  M.sign = std({ map: sign, emissiveMap: sign, emissive: 0xffffff, emissiveIntensity: 0.12 });
  const board = tex(boardAtlas(), { repeat: false });
  M.board = std({ map: board, emissiveMap: board, emissive: 0xffffff, emissiveIntensity: 0.12 });
  M.night.push([M.sign, 0.9], [M.board, 0.8]);
  M.glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  return M;
}
