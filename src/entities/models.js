// Vehicle and character models. Cars face +z.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder, rgb } from '../world/builder.js';
import { signUV } from '../world/textures.js';

function paintGeo(g, color) {
  g = g.index ? g.toNonIndexed() : g;
  const n = g.attributes.position.count, c = new Float32Array(n * 3), [r, gg, b] = rgb(color);
  for (let i = 0; i < n; i++) c.set([r, gg, b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
/** Extrude a side profile (z, y) across the car's width, bevelled. */
function slab(shape, width, bevel, color, x = 0, seg = 2) {
  const depth = Math.max(0.01, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: seg, curveSegments: 7 });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2);
  g.translate(x, 0, 0);
  return paintGeo(g, color);
}
function poly(pts) {
  const s = new THREE.Shape();
  pts.forEach((p, i) => (i === 0 ? s.moveTo(p[0], p[1]) : p.length === 4 ? s.quadraticCurveTo(p[0], p[1], p[2], p[3]) : s.lineTo(p[0], p[1])));
  s.closePath();
  return s;
}
/** Lower body outline with wheel arches; `top` runs front to back. */
function hull({ zr, zf, wr, wf, r, by = 0.3, top, arch = 0.09 }) {
  const s = new THREE.Shape();
  s.moveTo(zr, by + 0.06);
  s.lineTo(wr - r - arch, by);
  s.absarc(wr, r, r + arch, Math.PI, 0, true);
  s.lineTo(wf - r - arch, by);
  s.absarc(wf, r, r + arch, Math.PI, 0, true);
  s.lineTo(zf, by + 0.06);
  for (const p of top) p.length === 4 ? s.quadraticCurveTo(...p) : s.lineTo(...p);
  s.closePath();
  return s;
}
const box = (x0, y0, z0, x1, y1, z1, color) => {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return paintGeo(g, color);
};
function wheelGeo(r, w, rim = '#e8ecf0', hub = '#ffc400') {
  const tyre = new THREE.CylinderGeometry(r, r, w, 18).rotateZ(Math.PI / 2);
  const parts = [paintGeo(tyre, '#1b1b20')];
  for (const s of [-1, 1]) {
    const c = new THREE.CylinderGeometry(r * 0.64, r * 0.64, 0.02, 14).rotateZ(Math.PI / 2).translate((s * w) / 2, 0, 0);
    parts.push(paintGeo(c, rim));
    for (let k = 0; k < 5; k++) {
      const spoke = new THREE.BoxGeometry(0.03, r * 0.5, r * 0.16).translate((s * w) / 2, r * 0.33, 0).rotateX((k / 5) * 6.283);
      parts.push(paintGeo(spoke, '#5c636d'));
    }
    parts.push(paintGeo(new THREE.CylinderGeometry(r * 0.2, r * 0.2, 0.05, 10).rotateZ(Math.PI / 2).translate((s * w) / 2, 0, 0), hub));
  }
  return mergeGeometries(parts);
}

// ---------------------------------------------------------------- player cabs
/** Make vertices painted in the lamp colours glow; `lampGlow.value` follows the night. */
export const lampGlow = { value: 0 };
export function addLamps(mat) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.lampGlow = lampGlow;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float lampGlow;').replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float lampW = step(.97, vColor.r) * step(.9, vColor.g) * step(.55, vColor.b) * step(vColor.b, .8);
      float lampR = step(.97, vColor.r) * step(vColor.g, .03);
      totalEmissiveRadiance += vColor.rgb * (lampW * 2.6 + lampR * 1.8) * lampGlow;`,
    );
  };
  return mat;
}

export const carMaterials = {};
export function initCarMaterials(mats, env) {
  const M = carMaterials;
  M.paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.12, envMap: env, envMapIntensity: 0.75 });
  M.trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05, envMap: env, envMapIntensity: 0.5 });
  M.chrome = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.95, envMap: env, envMapIntensity: 1.1 });
  M.glass = new THREE.MeshStandardMaterial({ color: 0xbfe9ff, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.32, envMap: env, side: THREE.DoubleSide });
  M.checker = mats.checker;
  M.sign = new THREE.MeshBasicMaterial({ map: mats.sign.map });
  M.head = new THREE.MeshBasicMaterial({ color: 0xfffbe0 });
  M.trafficTrim = addLamps(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1, envMap: env, envMapIntensity: 0.5 }));
  M.traffic = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.1, envMap: env, envMapIntensity: 0.55 });
}

export function buildCab(spec) {
  const M = carMaterials;
  const root = new THREE.Group(); // origin on the ground, centre of the car
  const body = new THREE.Group(); // leans and bounces
  root.add(body);
  const { paint, accent, seat = '#d8302a', k = {} } = spec;
  const r = k.wheel || 0.41, lift = k.lift || 0, W = k.width || 2.02;
  const zr = -(k.rear || 2.55), zf = k.front || 2.5, wf = k.wf || 1.55, wr = -(k.wr || 1.5);
  const bh = (k.belt || 1.0) + lift;
  const pc = [], tr = [], ch = [];
  pc.push(slab(hull({
    zr, zf, wr, wf, r, by: 0.3 + lift,
    top: k.style === 'ev'
      ? [[zf + 0.25, 0.55 + lift, zf - 0.15, 0.78 + lift], [1.7, bh + 0.02, 0.85, bh + 0.06], [0.72, 0.62 + lift], [-1.3, 0.62 + lift], [-1.4, bh + 0.1], [-2.1, bh + 0.12, zr, bh], [zr - 0.05, 0.6 + lift, zr + 0.1, 0.36 + lift]]
      : [[zf + 0.14, 0.6 + lift, zf - 0.04, 0.86 + lift], [1.8, bh + 0.03, 0.85, bh + 0.04], [0.74, 0.62 + lift], [-1.34, 0.62 + lift], [-1.4, bh + 0.03], [-2.1, bh + 0.06, zr - 0.04, bh - 0.06], [zr - 0.16, 0.6 + lift, zr, 0.36 + lift]],
  }), W, 0.14, paint, 0, 3));
  for (const s of [-1, 1]) {
    pc.push(slab(poly([[-1.5, 0.5 + lift], [0.95, 0.5 + lift], [0.92, bh + 0.04], [-1.5, bh + 0.04]]), 0.2, 0.05, paint, s * (W / 2 - 0.1)));
    ch.push(box(s * (W / 2 + 0.005) - 0.02, 0.42 + lift, wr + r + 0.12, s * (W / 2 + 0.005) + 0.02, 0.49 + lift, wf - r - 0.12, '#f2f6fa'));
    ch.push(box(s * (W / 2 + 0.01) - 0.02, 0.82 + lift, -0.5, s * (W / 2 + 0.01) + 0.02, 0.87 + lift, -0.25, '#ffffff'));
  }
  if (k.fins) for (const s of [-1, 1]) pc.push(slab(poly([[-0.9, bh], [-1.6, bh + 0.12], [zr - 0.05, bh + k.fins], [zr - 0.2, bh + k.fins], [zr - 0.02, bh - 0.25], [-1.2, bh - 0.1]]), 0.16, 0.05, paint, s * (W / 2 - 0.1)));
  if (k.scoop) {
    pc.push(slab(poly([[0.95, bh], [1.05, bh + 0.24], [1.75, bh + 0.2], [1.85, bh - 0.02]]), 0.7, 0.06, accent));
    tr.push(box(-0.27, bh + 0.05, 1.78, 0.27, bh + 0.16, 1.86, '#111'));
    for (const x of [-0.45, 0.45]) tr.push(box(x - 0.12, bh - 0.08, 0.9, x + 0.12, bh + 0.045, 2.2, accent));
  }
  if (k.spoiler) {
    for (const s of [-0.6, 0.6]) tr.push(box(s - 0.04, bh, zr + 0.1, s + 0.04, bh + 0.35, zr + 0.3, '#22242c'));
    pc.push(box(-0.95, bh + 0.33, zr - 0.08, 0.95, bh + 0.4, zr + 0.4, accent));
  }
  // cockpit
  tr.push(box(-0.86, 0.6 + lift, -1.36, 0.86, 0.66 + lift, 0.76, '#3a2a2a'));
  tr.push(box(-0.88, 0.85 + lift, 0.5, 0.88, bh + 0.02, 0.8, '#2b2d36'));
  for (const s of [-1, 1]) {
    tr.push(slab(poly([[-0.42, 0.64 + lift], [0.16, 0.64 + lift], [0.18, 0.84 + lift], [-0.2, 0.82 + lift], [-0.36, bh + 0.28], [-0.52, bh + 0.28]]), 0.68, 0.06, seat, s * 0.42));
  }
  tr.push(slab(poly([[-1.36, 0.64 + lift], [-0.72, 0.64 + lift], [-0.7, 0.86 + lift], [-1.1, 0.84 + lift], [-1.24, bh + 0.24], [-1.4, bh + 0.24]]), 1.66, 0.06, seat));
  tr.push(slab(poly([[-1.3, 0.9 + lift], [-1.06, 0.88 + lift], [-1.2, bh + 0.1], [-1.24, bh + 0.1]]), 0.5, 0.02, '#fff3dc'));
  const wheelRing = paintGeo(new THREE.TorusGeometry(0.19, 0.025, 6, 16).rotateX(-0.5).translate(0.42, bh + 0.12, 0.42), '#17171c');
  tr.push(wheelRing);
  // bumpers, grille, lamps
  for (const [z, s] of [[zf + 0.06, 1], [zr - 0.1, -1]]) {
    ch.push(slab(poly([[z - 0.08, 0.36 + lift], [z + 0.08, 0.36 + lift], [z + 0.1, 0.52 + lift], [z - 0.08, 0.52 + lift]]), W + 0.02, 0.05, '#eef2f6'));
    if (s > 0) {
      tr.push(box(-0.55, 0.57 + lift, z - 0.1, 0.55, 0.76 + lift, z + 0.02, '#1c1e24'));
      if (k.style === 'ev') tr.push(box(-0.5, 0.64 + lift, z - 0.02, 0.5, 0.69 + lift, z + 0.05, accent));
      else for (let q = -4; q <= 4; q++) ch.push(box(q * 0.12 - 0.015, 0.57 + lift, z - 0.06, q * 0.12 + 0.015, 0.76 + lift, z + 0.04, '#ffffff'));
    }
  }
  // windscreen frame + roll bar carrying the TAXI sign
  const b = new Builder(false);
  const wy = bh + 0.04;
  const fr = k.cage ? 0.05 : 0.032;
  b.beam('m', [-0.86, wy, 0.82], [-0.76, wy + 0.52, 0.5], fr, '#f4f7fa').beam('m', [0.86, wy, 0.82], [0.76, wy + 0.52, 0.5], fr, '#f4f7fa').beam('m', [-0.78, wy + 0.52, 0.5], [0.78, wy + 0.52, 0.5], fr, '#f4f7fa');
  const by = bh + 0.62;
  b.beam('m', [-0.84, bh - 0.05, -1.42], [-0.62, by, -1.38], 0.045, '#f4f7fa').beam('m', [0.84, bh - 0.05, -1.42], [0.62, by, -1.38], 0.045, '#f4f7fa').beam('m', [-0.64, by, -1.38], [0.64, by, -1.38], 0.045, '#f4f7fa');
  if (k.cage) for (const s of [-1, 1]) b.beam('m', [s * 0.76, wy + 0.52, 0.5], [s * 0.64, by, -1.38], 0.05, '#f4f7fa');
  ch.push(b.single().toNonIndexed());
  const add = (list, mat, shadow = true) => {
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    body.add(m);
    return m;
  };
  add(pc, M.paint);
  add(tr, M.trim);
  add(ch, M.chrome);
  // glass
  const g = new Builder(false);
  g.quad('m', [-0.84, wy, 0.82], [0.84, wy, 0.82], [0.75, wy + 0.5, 0.51], [-0.75, wy + 0.5, 0.51], '#fff');
  body.add(new THREE.Mesh(g.single(), M.glass));
  // checker bands
  const c = new Builder(false);
  for (const s of [-1, 1]) {
    const x = s * (W / 2 + 0.012), z0 = -1.45, z1 = 0.95, y0 = 0.56 + lift, y1 = 0.78 + lift, u = (z1 - z0) / 0.44;
    s > 0 ? c.quad('m', [x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1], '#fff', [0, 0, u, 0, u, 1, 0, 1]) : c.quad('m', [x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], '#fff', [0, 0, u, 0, u, 1, 0, 1]);
  }
  body.add(new THREE.Mesh(c.single(), M.checker));
  // roof sign
  const sg = new Builder(false);
  const uv = signUV(31), sy = by + 0.05;
  sg.box('m', -0.5, sy, -1.5, 0.5, sy + 0.28, -1.26, '#ffffff');
  const sm = new THREE.Mesh(sg.single(), new THREE.MeshBasicMaterial({ color: 0xffc400 }));
  body.add(sm);
  const st = new Builder(false);
  st.rect('m', [-0.48, sy + 0.02, -1.25], [0.48, sy + 0.02, -1.25], [0.48, sy + 0.26, -1.25], [-0.48, sy + 0.26, -1.25], '#fff', ...uv);
  st.rect('m', [0.48, sy + 0.02, -1.51], [-0.48, sy + 0.02, -1.51], [-0.48, sy + 0.26, -1.51], [0.48, sy + 0.26, -1.51], '#fff', ...uv);
  body.add(new THREE.Mesh(st.single(), M.sign));
  // lamps
  const lampG = [], tailG = [];
  for (const s of [-1, 1]) {
    lampG.push(new THREE.CylinderGeometry(0.13, 0.13, 0.08, 14).rotateX(Math.PI / 2).translate(s * 0.76, 0.68 + lift, zf + 0.05));
    if (k.fins) tailG.push(new THREE.ConeGeometry(0.09, 0.26, 10).rotateX(-Math.PI / 2).translate(s * (W / 2 - 0.1), bh + 0.05, zr - 0.22));
    tailG.push(new THREE.BoxGeometry(0.4, 0.12, 0.05).translate(s * 0.7, 0.72 + lift, zr - 0.13));
  }
  body.add(new THREE.Mesh(mergeGeometries(lampG), M.head));
  const tail = new THREE.Mesh(mergeGeometries(tailG.map((q) => q.toNonIndexed())), new THREE.MeshBasicMaterial({ color: 0xa01010 }));
  body.add(tail);
  // wheels
  const wg = wheelGeo(r, k.tyre || 0.3, k.style === 'ev' ? '#2b2f3a' : '#eef2f6', accent);
  const wheels = [[-1, wf], [1, wf], [-1, wr], [1, wr]].map(([s, z], i) => {
    const steer = new THREE.Group();
    steer.position.set(s * (W / 2 - 0.13), r, z);
    const spin = new THREE.Mesh(wg, M.trim);
    spin.castShadow = true;
    steer.add(spin);
    root.add(steer);
    return { steer, spin, front: i < 2, y: r };
  });
  // headlight pools at night
  if (k.neon) {
    const n = new THREE.Mesh(new THREE.PlaneGeometry(3, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: k.neon, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, map: neonTex() }));
    n.position.y = 0.07;
    root.add(n);
  }
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff0b8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, map: beamTex() });
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(13, 32).rotateX(-Math.PI / 2), beamMat);
  beam.position.set(0, 0.16, zf + 16);
  root.add(beam);
  return { root, body, wheels, tail, beamMat, wheelR: r, seatY: 0.64 + lift, dims: { W, zr, zf, bh } };
}
let _neon, _beam;
function neonTex() {
  return (_neon ||= gradTex((g) => {
    const r = g.createRadialGradient(64, 64, 10, 64, 64, 64);
    r.addColorStop(0, '#fff');
    r.addColorStop(1, '#000');
    return r;
  }));
}
function beamTex() {
  return (_beam ||= gradTex((g) => {
    const r = g.createRadialGradient(64, 0, 4, 64, 10, 118);
    r.addColorStop(0, '#000');
    r.addColorStop(0.1, '#fff');
    r.addColorStop(0.55, '#c4c4c4');
    r.addColorStop(1, '#000');
    return r;
  }, true));
}
function gradTex(f, flip) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = f(g);
  if (flip) g.filter = 'blur(5px)';
  if (flip) {
    g.beginPath();
    g.moveTo(40, 0);
    g.lineTo(88, 0);
    g.lineTo(128, 128);
    g.lineTo(0, 128);
    g.fill();
  } else g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  // plane v=1 is the far (-z) side after the rotation, our near side is -z: flip
  t.flipY = true;
  return t;
}

// -------------------------------------------------------------------- traffic
// Each type yields two geometries: `paint` takes the instance colour, `trim` does not.
function closedCar({ zr, zf, wr, wf, r, W, belt, roof, cab, nose = 0.8, tail = 0.85, extra }) {
  const paint = [], trim = [];
  paint.push(slab(hull({ zr, zf, wr, wf, r, by: 0.3, top: [[zf + 0.1, 0.55, zf - 0.05, nose], [cab[0] + 0.4, belt, cab[0], belt], [cab[3], belt], [zr + 0.2, belt, zr - 0.03, tail], [zr - 0.1, 0.55, zr, 0.36]] }), W, 0.1, '#ffffff', 0, 2));
  trim.push(slab(poly([[cab[0], belt - 0.05], [cab[1], roof - 0.05], [cab[2], roof - 0.05], [cab[3], belt - 0.05]]), W - 0.24, 0.1, '#20303f', 0, 1));
  paint.push(slab(poly([[cab[1] + 0.1, roof - 0.08], [cab[1] - 0.05, roof + 0.03], [cab[2] + 0.05, roof + 0.03], [cab[2] - 0.1, roof - 0.08]]), W - 0.26, 0.04, '#ffffff', 0, 1));
  for (const s of [-1, 1]) {
    const m = (cab[1] + cab[2]) / 2;
    paint.push(box(s * (W / 2 - 0.13) - 0.03, belt - 0.05, m - 0.06, s * (W / 2 - 0.13) + 0.03, roof, m + 0.06, '#ffffff'));
    trim.push(box(s * W * 0.36 - 0.19, 0.6, zf - 0.02, s * W * 0.36 + 0.19, 0.76, zf + 0.07, '#fffbe0'));
    trim.push(box(s * W * 0.37 - 0.18, 0.64, zr - 0.1, s * W * 0.37 + 0.18, 0.78, zr, '#ff2a20'));
  }
  trim.push(box(-W * 0.42, 0.34, zf - 0.02, W * 0.42, 0.47, zf + 0.1, '#c9d0d8'), box(-W * 0.42, 0.34, zr - 0.12, W * 0.42, 0.47, zr, '#c9d0d8'));
  extra?.(paint, trim);
  wheels(trim, W, r, [wf, wr]);
  return { paint: mergeGeometries(paint), trim: mergeGeometries(trim) };
}
function wheels(trim, W, r, zs) {
  for (const z of zs)
    for (const s of [-1, 1]) {
      const x = s * (W / 2 - 0.13);
      trim.push(paintGeo(new THREE.CylinderGeometry(r, r, 0.26, 12).rotateZ(Math.PI / 2).translate(x, r, z), '#1b1b20'));
      trim.push(paintGeo(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.28, 10).rotateZ(Math.PI / 2).translate(x, r, z), '#cfd6dd'));
    }
}
export function trafficTypes() {
  const T = {};
  T.sedan = { ...closedCar({ zr: -2.25, zf: 2.25, wr: -1.35, wf: 1.4, r: 0.36, W: 1.9, belt: 0.98, roof: 1.48, cab: [1.0, 0.45, -0.85, -1.4] }), len: 4.6, half: 0.95, mass: 1, h: 1.5, weight: 5 };
  T.hatch = { ...closedCar({ zr: -1.8, zf: 1.85, wr: -1.15, wf: 1.15, r: 0.34, W: 1.8, belt: 1.0, roof: 1.56, cab: [1.0, 0.45, -1.35, -1.75], tail: 0.98 }), len: 3.8, half: 0.9, mass: 0.8, h: 1.55, weight: 4 };
  T.suv = { ...closedCar({ zr: -2.3, zf: 2.3, wr: -1.4, wf: 1.45, r: 0.42, W: 2.05, belt: 1.15, roof: 1.85, cab: [0.95, 0.5, -1.9, -2.2], nose: 1.05, tail: 1.1, extra: (p, t) => [-0.8, 0.8].forEach((x) => t.push(box(x - 0.04, 1.88, -1.7, x + 0.04, 1.95, 0.3, '#333'))) }), len: 4.8, half: 1.02, mass: 1.4, h: 1.9, weight: 3 };
  T.sport = { ...closedCar({ zr: -2.15, zf: 2.3, wr: -1.35, wf: 1.45, r: 0.36, W: 1.95, belt: 0.86, roof: 1.22, cab: [0.9, 0.15, -0.6, -1.5], nose: 0.66, tail: 0.86, extra: (p) => { p.push(box(-0.85, 1.08, -2.2, 0.85, 1.14, -1.85, '#ffffff')); for (const x of [-0.6, 0.6]) p.push(box(x - 0.04, 0.8, -2.1, x + 0.04, 1.1, -1.95, '#ffffff')); } }), len: 4.6, half: 0.98, mass: 0.9, h: 1.25, weight: 2 };
  T.pickup = { ...closedCar({ zr: -2.6, zf: 2.4, wr: -1.6, wf: 1.5, r: 0.43, W: 2.05, belt: 1.1, roof: 1.78, cab: [1.05, 0.6, -0.5, -0.65], nose: 1.02, tail: 1.1, extra: (p, t) => { t.push(box(-0.82, 1.11, -2.5, 0.82, 1.13, -0.8, '#2a2a30')); for (const s of [-1, 1]) p.push(box(s * 0.92 - 0.08, 1.05, -2.6, s * 0.92 + 0.08, 1.35, -0.7, '#ffffff')); p.push(box(-0.95, 1.05, -2.62, 0.95, 1.35, -2.5, '#ffffff')); for (const [x, y, z, c] of [[-0.4, 1.4, -1.6, '#c99a5e'], [0.35, 1.32, -1.3, '#a8703c']]) t.push(box(x - 0.3, 1.13, z - 0.3, x + 0.3, y + 0.25, z + 0.3, c)); } }), len: 5.1, half: 1.02, mass: 1.5, h: 1.8, weight: 3 };
  {
    const p = [], t = [];
    p.push(slab(hull({ zr: -2.7, zf: 2.5, wr: -1.6, wf: 1.65, r: 0.42, by: 0.34, top: [[2.62, 0.7, 2.45, 1.1], [1.95, 1.35], [1.45, 2.35], [-2.7, 2.42], [-2.74, 1]] }), 2.12, 0.1, '#ffffff'));
    t.push(slab(poly([[1.98, 1.38], [1.52, 2.2], [0.75, 2.2], [0.75, 1.38]]), 2.15, 0.02, '#20303f'));
    t.push(box(-0.92, 1.3, 1.6, 0.92, 1.36, 2.2, '#20303f'));
    for (const s of [-1, 1]) t.push(box(s * 1.07 - 0.02, 1.1, -2.2, s * 1.07 + 0.02, 1.35, 0.4, '#ffc400'), box(s * 0.8 - 0.16, 0.75, 2.42, s * 0.8 + 0.16, 0.95, 2.56, '#fffbe0'), box(s * 0.92 - 0.08, 1, -2.76, s * 0.92 + 0.08, 1.4, -2.7, '#ff2a20'));
    t.push(box(-0.95, 0.36, 2.45, 0.95, 0.55, 2.62, '#444a52'), box(-0.95, 0.36, -2.82, 0.95, 0.55, -2.7, '#444a52'));
    wheels(t, 2.12, 0.42, [1.65, -1.6]);
    T.van = { paint: mergeGeometries(p), trim: mergeGeometries(t), len: 5.3, half: 1.06, mass: 1.8, h: 2.4, weight: 3 };
  }
  {
    const p = [], t = [];
    p.push(slab(hull({ zr: -5.2, zf: 5.2, wr: -3, wf: 3.3, r: 0.5, by: 0.4, top: [[5.35, 1.4, 5.15, 2.9], [5.1, 3.1, 4.8, 3.12], [-5.1, 3.12], [-5.25, 1.6]] }), 2.5, 0.12, '#ffffff'));
    for (const s of [-1, 1]) {
      t.push(box(s * 1.255 - 0.02, 1.55, -4.8, s * 1.255 + 0.02, 2.6, 4.3, '#20303f'));
      for (let k = 0; k < 6; k++) p.push(box(s * 1.27 - 0.02, 1.5, -4.8 + k * 1.75, s * 1.27 + 0.02, 2.65, -4.65 + k * 1.75, '#ffffff'));
      t.push(box(s * 1.262 - 0.02, 0.95, -5, s * 1.262 + 0.02, 1.2, 5, '#ffffff'), box(s * 0.95 - 0.18, 0.75, 5.18, s * 0.95 + 0.18, 0.98, 5.32, '#fffbe0'), box(s * 1 - 0.12, 0.9, -5.3, s * 1 + 0.12, 1.3, -5.2, '#ff2a20'));
    }
    t.push(box(-1.1, 1.4, 5.15, 1.1, 2.6, 5.27, '#20303f'), box(-0.8, 2.7, 5.1, 0.8, 3, 5.25, '#ffb52e'), box(-1.1, 0.4, 5.15, 1.1, 0.65, 5.35, '#333a44'));
    wheels(t, 2.5, 0.5, [3.3, -3]);
    T.bus = { paint: mergeGeometries(p), trim: mergeGeometries(t), len: 10.6, half: 1.26, mass: 5, h: 3.1, weight: 1 };
  }
  {
    const p = [], t = [];
    p.push(slab(hull({ zr: -0.2, zf: 3.6, wr: -2.6, wf: 2.5, r: 0.48, by: 0.45, top: [[3.7, 0.9, 3.55, 1.3], [3.3, 1.5], [2.85, 2.5], [1.6, 2.55], [1.5, 0.6]] }), 2.3, 0.1, '#ffffff'));
    t.push(slab(poly([[3.32, 1.55], [2.92, 2.38], [2.1, 2.38], [2.1, 1.55]]), 2.33, 0.02, '#20303f'));
    t.push(box(-1.18, 0.85, -3.8, 1.18, 3.4, 1.4, '#f7f4ec'), box(-1.1, 0.5, -3.8, 1.1, 0.85, 1.6, '#3a3f48'));
    for (const s of [-1, 1]) t.push(box(s * 1.19 - 0.02, 1.6, -3.2, s * 1.19 + 0.02, 2.5, 0.8, '#ff5a3c'), box(s * 0.85 - 0.16, 0.8, 3.52, s * 0.85 + 0.16, 1, 3.66, '#fffbe0'), box(s * 0.95 - 0.12, 0.55, -3.86, s * 0.95 + 0.12, 0.75, -3.8, '#ff2a20'));
    wheels(t, 2.3, 0.48, [2.5, -2.6]);
    T.truck = { paint: mergeGeometries(p), trim: mergeGeometries(t), len: 7.5, half: 1.18, mass: 3, h: 3.4, weight: 2 };
  }
  return T;
}

// --------------------------------------------------------------------- people
const pMat = { value: null };
export function peopleMaterial() {
  return (pMat.value ||= new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}
/** Chunky low-poly character. Returns a group with posable limbs; faces +z. */
export function buildPerson({ skin = '#e8b48c', hair = '#3a2417', style = 'short', top = '#ff4b33', bottom = '#2f4a7a', shoes = '#f4f4f4', hat, hatColor = '#ffc400', glasses, sleeves = true, skirt, beard, build = 1 }) {
  const g = new THREE.Group();
  const mat = peopleMaterial();
  const part = (fn, x = 0, y = 0, z = 0, parent = g) => {
    const b = new Builder(false);
    fn(b);
    const m = new THREE.Mesh(b.single(), mat);
    m.castShadow = true;
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const w = 0.24 * build;
  const torso = part((b) => {
    b.lathe('m', 0, 0, [[0.17 * build, 0], [w, 0.14], [w * 1.02, 0.4], [w * 0.8, 0.56], [0.08, 0.6]], 10, top, { sz: 0.72 });
    if (skirt) b.lathe('m', 0, 0, [[w * 1.5, -0.28], [w * 0.9, 0.12]], 10, skirt);
    b.cyl('m', 0, 0.55, 0, 0.08, 0.7, skin, 8);
  }, 0, 0.78, 0);
  const head = part((b) => {
    b.sphere('m', 0, 0.2, 0, 0.23, skin, 12, 8, 1.08);
    for (const s of [-1, 1]) {
      b.box('m', s * 0.085 - 0.045, 0.19, 0.19, s * 0.085 + 0.045, 0.28, 0.222, '#ffffff');
      b.box('m', s * 0.08 - 0.022, 0.195, 0.2, s * 0.08 + 0.022, 0.25, 0.232, '#17131f');
      b.box('m', s * 0.09 - 0.05, 0.3, 0.17, s * 0.09 + 0.05, 0.325, 0.215, hair);
    }
    b.box('m', -0.025, 0.13, 0.2, 0.025, 0.19, 0.265, skin);
    b.box('m', -0.07, 0.065, 0.185, 0.07, 0.1, 0.212, '#7a1f24');
    b.box('m', -0.06, 0.085, 0.19, 0.06, 0.1, 0.216, '#ffffff');
    if (glasses) {
      for (const s of [-1, 1]) b.box('m', s * 0.095 - 0.08, 0.175, 0.2, s * 0.095 + 0.08, 0.285, 0.25, glasses);
      b.box('m', -0.24, 0.235, 0, 0.24, 0.265, 0.24, glasses);
    }
    if (beard) b.sphere('m', 0, 0.07, 0.07, 0.17, beard, 8, 5, 0.9);
    const H = hair;
    if (style !== 'bald') b.sphere('m', 0, 0.24, -0.025, 0.25, H, 12, 5, 1.02, 0.06);
    if (style === 'spiky') for (let k = 0; k < 9; k++) {
      const a = k * 0.7, r = k < 7 ? 0.17 : 0.04;
      b.beam('m', [Math.sin(a) * r, 0.36, Math.cos(a) * r - 0.03], [Math.sin(a) * r * 2, 0.62 - (k % 2) * 0.07, Math.cos(a) * r * 2 - 0.06], 0.05, H);
    }
    if (style === 'long') b.box('m', -0.23, -0.2, -0.27, 0.23, 0.32, -0.08, H);
    if (style === 'bun') b.sphere('m', 0, 0.5, -0.1, 0.13, H, 8, 5);
    if (style === 'afro') b.sphere('m', 0, 0.36, -0.15, 0.35, H, 12, 7, 0.95, -0.3);
    if (style === 'mohawk') for (let k = 0; k < 6; k++) b.box('m', -0.035, 0.38 - Math.abs(k - 2) * 0.03, 0.12 - k * 0.07, 0.035, 0.66 - Math.abs(k - 2) * 0.05, 0.19 - k * 0.07, H);
    if (style === 'pony') b.beam('m', [0, 0.36, -0.22], [0, 0.02, -0.42], 0.07, H);
    if (hat === 'cap') {
      b.sphere('m', 0, 0.27, -0.01, 0.262, hatColor, 12, 4, 0.9, 0);
      b.box('m', -0.16, 0.27, 0.1, 0.16, 0.3, 0.42, hatColor);
    } else if (hat === 'top') {
      b.cyl('m', 0, 0.36, 0, 0.36, 0.39, hatColor, 14);
      b.cyl('m', 0, 0.38, 0, 0.22, 0.76, hatColor, 14, 0.24);
    } else if (hat === 'sun') {
      b.cyl('m', 0, 0.34, 0, 0.44, 0.37, hatColor, 14);
      b.sphere('m', 0, 0.35, 0, 0.24, hatColor, 12, 4, 0.8, 0);
    } else if (hat === 'chef') {
      b.cyl('m', 0, 0.34, 0, 0.22, 0.56, '#fff', 12);
      b.sphere('m', 0, 0.62, 0, 0.29, '#fff', 12, 6, 0.6);
    } else if (hat === 'helmet') {
      b.sphere('m', 0, 0.22, -0.01, 0.31, hatColor, 14, 8, 1.05);
      b.box('m', -0.2, 0.12, 0.2, 0.2, 0.32, 0.33, '#e9b83a');
    } else if (hat === 'crown') {
      for (let k = 0; k < 7; k++) b.tri('m', [Math.sin(k * 0.9) * 0.22, 0.36, Math.cos(k * 0.9) * 0.22], [Math.sin(k * 0.9 + 0.9) * 0.22, 0.36, Math.cos(k * 0.9 + 0.9) * 0.22], [Math.sin(k * 0.9 + 0.45) * 0.24, 0.6, Math.cos(k * 0.9 + 0.45) * 0.24], '#ffd21f');
    }
  }, 0, 1.44, 0);
  const arm = (s) => part((b) => {
    b.beam('m', [0, 0.02, 0], [0, -0.26, 0], 0.07 * build, sleeves ? top : skin);
    b.beam('m', [0, -0.26, 0], [0, -0.5, 0], 0.055, skin);
    b.sphere('m', 0, -0.55, 0, 0.075, skin, 7, 5);
  }, s * (w + 0.05), 1.28, 0);
  const leg = (s) => part((b) => {
    b.beam('m', [0, 0.04, 0], [0, -0.68, 0], 0.085 * build, bottom);
    b.box('m', -0.08, -0.79, -0.09, 0.08, -0.67, 0.19, shoes);
  }, s * 0.11 * build, 0.79, 0);
  const P = { group: g, torso, head, armL: arm(1), armR: arm(-1), legL: leg(1), legR: leg(-1) };
  P.pose = (name, t = 0, amt = 1) => {
    const { armL, armR, legL, legR } = P;
    const s = Math.sin(t);
    g.rotation.x = 0;
    if (name === 'walk') {
      legL.rotation.set(s * 0.8 * amt, 0, 0);
      legR.rotation.set(-s * 0.8 * amt, 0, 0);
      armL.rotation.set(-s * 0.8 * amt, 0, 0.1);
      armR.rotation.set(s * 0.8 * amt, 0, -0.1);
      head.rotation.set(0, 0, 0);
    } else if (name === 'wave') {
      legL.rotation.set(0, 0, 0.05);
      legR.rotation.set(0, 0, -0.05);
      armL.rotation.set(0, 0, 0.15);
      armR.rotation.set(0, 0, -2.6 + Math.sin(t * 2) * 0.4);
      head.rotation.set(0, Math.sin(t * 0.4) * 0.3, Math.sin(t) * 0.06);
    } else if (name === 'sit') {
      legL.rotation.set(-1.5, 0, 0.05);
      legR.rotation.set(-1.5, 0, -0.05);
      armL.rotation.set(-0.5, 0, 0.1);
      armR.rotation.set(-0.5, 0, -0.1);
    } else if (name === 'drive') {
      legL.rotation.set(-1.45, 0, 0);
      legR.rotation.set(-1.45, 0, 0);
      armL.rotation.set(-1.25 + s * 0.2, 0.15, 0);
      armR.rotation.set(-1.25 - s * 0.2, -0.15, 0);
    } else if (name === 'hands') {
      legL.rotation.set(-1.5, 0, 0.1);
      legR.rotation.set(-1.5, 0, -0.1);
      armL.rotation.set(0, 0, 2.7 + s * 0.3);
      armR.rotation.set(0, 0, -2.7 + s * 0.3);
    } else if (name === 'cheer') {
      legL.rotation.set(0, 0, 0.1);
      legR.rotation.set(0, 0, -0.1);
      armL.rotation.set(0, 0, 2.6 + s * 0.35);
      armR.rotation.set(0, 0, -2.6 - s * 0.35);
      head.rotation.set(-0.15, 0, s * 0.1);
    } else if (name === 'angry') {
      legL.rotation.set(0, 0, 0.1);
      legR.rotation.set(0, 0, -0.1);
      armL.rotation.set(-1.4 + s * 0.6, 0, 0.3);
      armR.rotation.set(-1.4 - s * 0.6, 0, -0.3);
      head.rotation.set(0.1, s * 0.3, 0);
    }
  };
  return P;
}

const SKINS = ['#f3c9a5', '#e8b48c', '#c98a5e', '#a5673f', '#7a4a2c', '#5b3520', '#ffdcc0'];
/** Passenger archetypes with the things they shout. */
export const RIDERS = [
  { kind: 'Rock star', spec: { hair: '#e81c6a', style: 'mohawk', top: '#17131f', bottom: '#5b2bd6', glasses: '#17131f', sleeves: false }, hi: ['The show starts NOW!', 'Drive like you stole it!'], tier: 1 },
  { kind: 'Granny', spec: { hair: '#e6e6ee', style: 'bun', top: '#c77dff', bottom: '#8a5fb0', skirt: '#9d6bd0', glasses: '#444' }, hi: ['Step on it, dearie!', 'My stories are on in five!'], tier: 0 },
  { kind: 'Surfer', spec: { skin: '#d99a66', hair: '#ffe08a', style: 'long', top: '#19c3b2', bottom: '#ff8a1f', sleeves: false }, hi: ['Dude. Swell is PUMPING.', 'Send it, bro!'], tier: 0 },
  { kind: 'Executive', spec: { hair: '#2a1d14', top: '#2b3550', bottom: '#2b3550', shoes: '#111', glasses: '#333' }, hi: ['Meeting. Nine minutes ago.', 'I bill by the second!'], tier: 2 },
  { kind: 'Tourist', spec: { hair: '#8a5a30', hat: 'sun', hatColor: '#fff0c0', top: '#ff5d8f', bottom: '#d9c08a' }, hi: ['Take the scenic FAST route!', 'Is that the ocean? Go go go!'], tier: 0 },
  { kind: 'Chef', spec: { hat: 'chef', top: '#ffffff', bottom: '#3a3f4b', beard: '#5a3420' }, hi: ['The soufflé will not wait!', 'I left the oven on!'], tier: 1 },
  { kind: 'Astronaut', spec: { hat: 'helmet', hatColor: '#ffffff', top: '#f4f4f8', bottom: '#f4f4f8', build: 1.2 }, hi: ['T-minus NOW. Punch it!', 'I have pulled more Gs than this.'], tier: 2 },
  { kind: 'Magician', spec: { hat: 'top', hatColor: '#17131f', top: '#7a1fd0', bottom: '#17131f', beard: '#17131f' }, hi: ['Make this traffic disappear!', 'Watch closely. And quickly.'], tier: 1 },
  { kind: 'Skater', spec: { hair: '#36c46b', style: 'spiky', hat: 'cap', hatColor: '#ff4b33', top: '#ffc400', bottom: '#3f6bd0' }, hi: ['Get some AIR, driver!', 'Curbs are just small ramps.'], tier: 0 },
  { kind: 'DJ', spec: { style: 'afro', hair: '#22140c', skin: '#7a4a2c', top: '#ff2fa8', bottom: '#19b5fe', glasses: '#ffc400' }, hi: ['Drop is in sixty seconds!', 'Louder! I mean faster!'], tier: 1 },
  { kind: 'Royalty', spec: { hat: 'crown', hair: '#c9762b', style: 'long', top: '#d61f2a', bottom: '#ffffff', skirt: '#d61f2a' }, hi: ['One does not do slow.', 'Off with the handbrake!'], tier: 2 },
  { kind: 'Student', spec: { style: 'pony', hair: '#4a2a18', top: '#2f9bff', bottom: '#3a4a6b' }, hi: ['Exam is in four minutes!', 'I will tip in coupons!'], tier: 0 },
  { kind: 'Boxer', spec: { style: 'bald', top: '#e3261b', bottom: '#ffc400', sleeves: false, build: 1.35, beard: '#2a1a10' }, hi: ['Weigh-in! Move it, champ!', 'Hit the gas. Not the wall.'], tier: 1 },
];
export function randomPersonSpec(rng) {
  return {
    skin: rng.pick(SKINS), hair: rng.pick(['#2a1a10', '#5a3420', '#8a5a30', '#d9a441', '#1a1a22', '#b5451f']), style: rng.pick(['short', 'long', 'bun', 'pony', 'afro', 'spiky', 'bald']),
    top: rng.pick(['#ff4b33', '#ffc400', '#19b5fe', '#36c46b', '#ff5dae', '#8f6bff', '#ffffff', '#ff8a1f']), bottom: rng.pick(['#2f4a7a', '#3a3f4b', '#d9c08a', '#6b4a3a', '#f4f4f4']),
    hat: rng.chance(0.2) ? rng.pick(['cap', 'sun']) : null,
  };
}
export function riderSpec(r, rng) {
  return { skin: rng.pick(SKINS), ...r.spec };
}
