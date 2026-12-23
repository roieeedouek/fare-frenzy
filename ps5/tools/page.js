// Runs inside the browser build of the game and hands its finished art to bake.mjs.
export async function bake(post) {
  const app = window.__ff;
  const THREE = await import('/node_modules/.vite/deps/three.js').catch(() => import('three'));
  const M = await import('/src/entities/models.js');
  const L = await import('/src/world/layout.js');
  const { DRIVERS } = await import('/src/game/drivers.js');
  const { TRICKS } = await import('/src/game/tricks.js');
  const { SONGS, renderSong } = await import('/src/core/music.js');
  const meta = [];
  const say = (...a) => meta.push(a.map((v) => (typeof v === 'number' ? +v.toFixed(5) : String(v).replace(/ /g, '_'))).join(' '));

  // ---------------------------------------------------------------- meshes
  const names = new Map();
  for (const [k, m] of Object.entries(app.mats)) if (m && m.isMaterial) names.set(m, k);
  for (const [k, m] of Object.entries(M.carMaterials)) if (!names.has(m)) names.set(m, k);
  names.set(M.peopleMaterial(), 'people');
  const P = [], N = [], U = [], C = [], I = [], tab = [];
  let nv = 0, ni = 0;
  const nm = new THREE.Matrix3(), v = new THREE.Vector3();
  function mesh(name, mat, geo, mtx, tint) {
    const p = geo.attributes.position, n = geo.attributes.normal, u = geo.attributes.uv, c = geo.attributes.color, cnt = p.count;
    if (!n) { geo = geo.clone(); geo.computeVertexNormals(); return mesh(name, mat, geo, mtx, tint); }
    const pos = new Float32Array(cnt * 3), nor = new Float32Array(cnt * 3), uv = new Float32Array(cnt * 2), col = new Uint16Array(cnt * 4);
    if (mtx) nm.getNormalMatrix(mtx);
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < cnt; i++) {
      v.fromBufferAttribute(p, i);
      if (mtx) v.applyMatrix4(mtx);
      v.toArray(pos, i * 3);
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[i * 3 + k]); hi[k] = Math.max(hi[k], pos[i * 3 + k]); }
      v.fromBufferAttribute(n, i);
      if (mtx) v.applyMatrix3(nm);
      v.normalize().toArray(nor, i * 3);
      if (u) { uv[i * 2] = u.getX(i); uv[i * 2 + 1] = u.getY(i); }
      const q = c ? [c.getX(i), c.getY(i), c.getZ(i)] : [1, 1, 1];
      for (let k = 0; k < 3; k++) col[i * 4 + k] = Math.round(Math.min(1, q[k] * (tint ? tint.toArray()[k] : 1)) * 65535);
      col[i * 4 + 3] = 65535;
    }
    const idx = new Uint32Array(geo.index ? geo.index.array : Array.from({ length: cnt }, (_, i) => i));
    P.push(pos); N.push(nor); U.push(uv); C.push(col);
    I.push(idx.map((i) => i + nv));
    const ctr = lo.map((a, k) => (a + hi[k]) / 2), r = Math.hypot(...lo.map((a, k) => (hi[k] - a) / 2));
    tab.push([name, mat, ni, idx.length, ...ctr.map((x) => +x.toFixed(3)), +r.toFixed(3)].join(' '));
    nv += cnt; ni += idx.length;
  }
  /** Export every mesh below `root`, in root space. */
  function model(name, root, skip = () => false, only) {
    root.updateWorldMatrix(true, true);
    const inv = root.matrixWorld.clone().invert(), m = new THREE.Matrix4();
    const walk = (o) => {
      if (skip(o)) return;
      if (o.isMesh) {
        m.multiplyMatrices(inv, o.matrixWorld);
        let mat = names.get(o.material), tint = null;
        if (!mat) { mat = only || 'glow'; if (o.material.color) tint = o.material.color; }
        mesh(name, mat, o.geometry, m, tint);
      }
      o.children.forEach(walk);
    };
    walk(root);
  }

  for (const t of TRICKS) say('trick', t.id, t.name, t.pts, t.how, t.keys, ...t.at, t.demo || '-');

  app.cityMeshes.forEach((m) => mesh('city', names.get(m.material), m.geometry));

  DRIVERS.forEach((d, i) => {
    const c = M.buildCab(d.cab);
    const steers = new Set(c.wheels.map((w) => w.steer));
    model(`cab${i}/body`, c.body, (o) => o === c.tail);
    mesh(`cab${i}/tail`, 'glow', c.tail.geometry);
    mesh(`cab${i}/wheel`, 'trim', c.wheels[0].spin.geometry);
    c.root.updateMatrixWorld(true);
    for (const o of c.root.children) if (o.isMesh) mesh(`cab${i}/${o.material === c.beamMat ? 'beam' : 'neon'}`, o.material === c.beamMat ? 'beam' : 'neon', o.geometry, o.matrix, o.material === c.beamMat ? null : o.material.color);
    if (!app._t) app._t = {};
    for (const o of c.root.children) if (o.isMesh) app._t[o.material === c.beamMat ? 'beam' : 'neon'] = o.material.map;
    say('cab', i, c.wheelR, c.seatY, ...c.wheels.flatMap((w) => [w.steer.position.x, w.steer.position.y, w.steer.position.z]));
    const s = d.stats;
    say('driver', i, d.name, d.car, s.top, s.accel, s.turn, s.grip, s.mass, d.voice, ...Object.values(d.bars), d.line);
  });
  const person = (name, spec) => {
    const p = M.buildPerson(spec);
    for (const k of ['torso', 'head', 'armL', 'armR', 'legL', 'legR']) mesh(`${name}/${k}`, 'people', p[k].geometry);
    say('person', name, spec.build || 1);
  };
  DRIVERS.forEach((d, i) => person(`driver${i}`, d.person));
  const SK = ['#f3c9a5', '#e8b48c', '#c98a5e', '#a5673f', '#7a4a2c', '#5b3520', '#ffdcc0'];
  M.RIDERS.forEach((r, i) => {
    const skins = r.spec.skin ? [r.spec.skin] : SK;
    skins.forEach((s, k) => person(`rider${i}_${k}`, { ...r.spec, skin: s }));
    say('rider', i, skins.length, r.kind, r.hi[0], r.hi[1]);
  });

  for (const [k, t] of Object.entries(M.trafficTypes())) {
    mesh(`traffic/${k}/paint`, 'traffic', t.paint);
    mesh(`traffic/${k}/trim`, 'trafficTrim', t.trim);
    say('traffic', k, t.len, t.half, t.mass, t.h, t.weight);
  }
  for (const [k, m] of Object.entries(app.peds.parts)) mesh(`ped/${k}`, 'people', m.geometry);

  const S = app.sky;
  model('blimp', S.blimp);
  S.balloons.forEach((m, i) => { mesh(`balloon${i}`, 'flat', m.geometry); say('balloon', i, m.position.x, [115, 130, 105, 140][i], m.position.z); });
  S.boats.forEach((g, i) => { g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); model(`boat${i}`, g); const u = g.userData; say('boat', i, u.x, u.z, u.a); });
  mesh('gull', 'glow', S.gulls.geometry);
  S.gullData.forEach((g) => say('gull', g.x, g.z, g.r, g.h, g.a, g.s, g.f));
  mesh('ferris/wheel', 'flat2', S.wheel.geometry);
  S.cabins.forEach((c, i) => mesh(`ferris/cabin${i}`, 'flat', c.geometry));
  say('ferris', S.ferris.x, S.ferris.y, S.ferris.z, S.ferris.r);

  const K = app.customers;
  mesh('ring', 'ring', K.ringGeo);
  mesh('cbeam', 'glow', K.beamGeo);
  mesh('dollar', 'glow', K.dollar);
  K.zone.updateMatrixWorld(true);
  const z0 = K.zone.children;
  for (let i = 0; i < 4; i++) { const g = z0[i].geometry.clone(); const u = g.attributes.uv; for (let k = 0; k < u.count; k++) u.setX(k, u.getX(k) * 2); z0[i].updateMatrix(); mesh('zone/wall', 'ring', g, z0[i].matrix); }
  z0[4].updateMatrix();
  mesh('zone/floor', 'glow', z0[4].geometry, z0[4].matrix);
  mesh('zone/marker', 'glow', z0[5].geometry);
  mesh('zone/beam', 'glow', z0[6].geometry);
  mesh('pin', 'flat', app.trials.pinGeo);
  mesh('tballoon', 'flat', app.trials.balGeo);
  mesh('torus', 'glow', new THREE.TorusGeometry(3.4, 0.4, 12, 40));
  mesh('coin', 'glow', app.fx.coinMesh.geometry);
  mesh('arrow', 'paint', app.arrow.children[0].geometry);

  // ---------------------------------------------------------------- props
  const types = Object.keys(app.props.lists), props = [];
  types.forEach((t, i) => {
    const l = app.props.lists[t];
    mesh(`prop/${t}`, 'prop', l[0].mesh.geometry);
    say('prop', i, t, l[0].mesh.instanceColor ? 1 : 0);
    const c = new THREE.Color();
    for (const p of l) { c.set(p.tint); props.push(i, p.x, p.y, p.z, p.yaw, p.s, p.r, p.heavy ? 1 : 0, c.r, c.g, c.b); }
  });
  // ---------------------------------------------------------------- world
  const W = app.world;
  await post('solids', new Float32Array(W.solidList.flatMap((s) => [s.x0, s.z0, s.x1, s.z1, s.y0, s.y1, s.noTop ? 1 : 0, ...(s.turn ? [1, s.turn.cx, s.turn.cz, s.turn.hx, s.turn.hz, s.turn.yaw] : [0, 0, 0, 0, 0, 0])])));
  await post('decks', new Float32Array(W.deckList.flatMap((d) => [d.ax, d.az, d.ay, d.bx, d.bz, d.by, d.half])));
  await post('props', new Float32Array(props));
  L.nodes.forEach((n) => say('node', n.x, n.z, n.y, n.disc || 0));
  L.DISTRICT.forEach((d) => say('district', d));
  L.edges.forEach((e) => {
    say('edge', e.a.id, e.b.id, 'xzc'.indexOf(e.dir), e.flyover ? 1 : 0, e.parked?.[1] ? 1 : 0, e.parked?.[-1] ? 1 : 0, e.inA, e.inB, e.mouthA || 0, e.mouthB || 0);
    for (const p of e.pts) say('bend', e.id, p.x, p.z, p.dx, p.dz);
  });
  L.LANDMARKS.forEach((l) => say('landmark', l.id, l.name, l.zone.x, l.zone.y, l.zone.z, l.zone.dir === 'x' ? 0 : 1));
  K.spots.forEach((s) => say('spot', s.x, s.z, s.cx, s.cz, s.y, s.yaw));
  for (const [m, k] of names) if (['ground', 'window'].includes(m.customProgramCacheKey())) say('surface', k, m.customProgramCacheKey());
  for (const [m, s] of app.mats.night) say('night', names.get(m), s);

  const join = (T, list) => { const n = list.reduce((a, b) => a + b.length, 0), out = new T(n); let o = 0; for (const a of list) { out.set(a, o); o += a.length; } return out; };
  {
    const p = join(Float32Array, P), n = join(Float32Array, N), u = join(Float32Array, U), c = join(Uint16Array, C);
    const buf = new ArrayBuffer(nv * 32), f = new Float32Array(buf), i32 = new Int32Array(buf), u16 = new Uint16Array(buf);
    const q = (x) => Math.round(Math.max(-1, Math.min(1, x)) * 511) & 1023;
    for (let i = 0; i < nv; i++) {
      f.set([p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], i * 8);
      i32[i * 8 + 3] = q(n[i * 3]) | (q(n[i * 3 + 1]) << 10) | (q(n[i * 3 + 2]) << 20);
      f[i * 8 + 4] = u[i * 2];
      f[i * 8 + 5] = u[i * 2 + 1];
      u16.set(c.subarray(i * 4, i * 4 + 4), i * 16 + 12);
    }
    await post('verts', new Uint8Array(buf));
    await post('index', join(Uint32Array, I));
    await post('meshes', new TextEncoder().encode(tab.join('\n') + '\n'));
  }

  // ---------------------------------------------------------------- textures
  const png = async (img) => {
    let c = img;
    if (!(c instanceof HTMLCanvasElement)) { c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0); }
    return new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer());
  };
  // flags: 1 sRGB, 2 repeat, 4 flip rows (three.js default), 8 single channel
  const texture = async (name, t, flags) => post('tex/' + name + ':' + flags, await png(t.image ?? t));
  for (const [k, m] of Object.entries(app.mats)) if (m?.isMaterial && m.map) {
    const rep = m.map.wrapS === THREE.RepeatWrapping ? 2 : 0;
    await texture(k, m.map, 5 | rep);
    if (m.emissiveMap && m.emissiveMap !== m.map) await texture(k + '.e', m.emissiveMap, 5 | rep);
  }
  await texture('ring', K.tex, 5 | 2);
  await texture('neon', app._t.neon, 5);
  await texture('beam', app._t.beam, 5);
  await texture('dot', app.fx.points.material.uniforms.map.value, 5);
  await texture('map', app.hud.base, 1);
  say('map', app.hud.ox, app.hud.oz, app.hud.base.width / app.hud.S, app.hud.base.height / app.hud.S);

  // ---------------------------------------------------------------- fonts (distance fields)
  const EM = 84, UP = 4, PAD = 14, AT = 2048;
  const edt = (f, w, h) => {
    const INF = 1e12, n = Math.max(w, h), d = new Float64Array(n), z = new Float64Array(n + 1), vv = new Int32Array(n), g = new Float64Array(n);
    const one = (len) => {
      let k = 0; vv[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < len; q++) {
        let s;
        do { s = (g[q] + q * q - g[vv[k]] - vv[k] * vv[k]) / (2 * q - 2 * vv[k]); } while (s <= z[k] && --k > -1);
        k++; vv[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0;
      for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; d[q] = (q - vv[k]) ** 2 + g[vv[k]]; }
    };
    for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) g[y] = f[y * w + x]; one(h); for (let y = 0; y < h; y++) f[y * w + x] = d[y]; }
    for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) g[x] = f[y * w + x]; one(w); for (let x = 0; x < w; x++) f[y * w + x] = d[x]; }
    return f;
  };
  const chars = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), 'é', '’'];
  const atlas = document.createElement('canvas');
  atlas.width = AT; atlas.height = AT;
  const ag = atlas.getContext('2d'), ad = ag.createImageData(AT, AT);
  let ax = 0, ay = 0, row = 0;
  const FONTS = ['400 $px "Bowlby One"', 'italic 800 $px "Barlow Condensed"', 'italic 700 $px "Barlow Condensed"'];
  for (const [fi, spec] of FONTS.entries()) {
    const font = spec.replace('$', EM * UP);
    await document.fonts.load(font);
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
    g.font = font;
    const fm = g.measureText('H');
    say('font', fi, EM, PAD, fm.fontBoundingBoxAscent / UP, fm.fontBoundingBoxDescent / UP, fm.actualBoundingBoxAscent / UP);
    const adv = {};
    for (const ch of chars) {
      g.font = font;
      const m = (adv[ch] = g.measureText(ch).width);
      const mm = g.measureText(ch), l = Math.ceil(mm.actualBoundingBoxLeft / UP) + PAD, r = Math.ceil(mm.actualBoundingBoxRight / UP) + PAD, up = Math.ceil(mm.actualBoundingBoxAscent / UP) + PAD, dn = Math.ceil(mm.actualBoundingBoxDescent / UP) + PAD;
      const w = Math.max(1, l + r), h = Math.max(1, up + dn), W2 = w * UP, H2 = h * UP;
      if (ch === ' ') { say('glyph', fi, 32, m / UP, 0, 0, 0, 0, 0, 0); continue; }
      c.width = W2; c.height = H2;
      g.font = font; g.fillStyle = '#fff';
      g.fillText(ch, l * UP, up * UP);
      const px = g.getImageData(0, 0, W2, H2).data, out = new Float64Array(W2 * H2), inn = new Float64Array(W2 * H2);
      for (let i = 0; i < W2 * H2; i++) {
        const a = px[i * 4 + 3] / 255;
        out[i] = a >= 1 ? 0 : a <= 0 ? 1e12 : Math.max(0, 0.5 - a) ** 2;
        inn[i] = a >= 1 ? 1e12 : a <= 0 ? 0 : Math.max(0, a - 0.5) ** 2;
      }
      edt(out, W2, H2); edt(inn, W2, H2);
      if (ax + w > AT) { ax = 0; ay += row; row = 0; }
      if (ay + h > AT) throw new Error('font atlas full');
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (y * UP + UP / 2) * W2 + x * UP + UP / 2;
        const d = (Math.sqrt(inn[i]) - Math.sqrt(out[i])) / UP; // + inside, atlas pixels
        const q = ((ay + y) * AT + ax + x) * 4;
        ad.data[q] = ad.data[q + 1] = ad.data[q + 2] = Math.max(0, Math.min(255, Math.round(128 + (d / PAD) * 127)));
        ad.data[q + 3] = 255;
      }
      say('glyph', fi, ch.codePointAt(0), m / UP, ax, ay, w, h, -l, -up);
      ax += w + 1; row = Math.max(row, h + 1);
    }
    g.font = font;
    for (const a of chars) for (const b of chars) {
      const k = (g.measureText(a + b).width - adv[a] - adv[b]) / UP;
      if (Math.abs(k) > 0.3) say('kern', fi, a.codePointAt(0), b.codePointAt(0), k);
    }
  }
  for (let i = 0; i < AT * AT; i++) if (!ad.data[i * 4 + 3]) ad.data[i * 4 + 3] = 255;
  ag.putImageData(ad, 0, 0);
  await texture('font', atlas, 8);

  // ---------------------------------------------------------------- icons: moods and pad buttons
  {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
    const g = c.getContext('2d'), INK = '#17130d';
    const cell = (k, fn) => { g.save(); g.translate((k % 8) * 128 + 64, ((k / 8) | 0) * 128 + 64); fn(); g.restore(); };
    ['#ff4b33', '#ff9a1f', '#ffc400'].forEach((col, k) => cell(k, () => {
      g.scale(3.9, 3.9);
      g.fillStyle = col; g.beginPath(); g.arc(0, 0, 14, 0, 7); g.fill();
      g.fillStyle = INK; for (const s of [-5, 5]) { g.beginPath(); g.arc(s, -3, 2.4, 0, 7); g.fill(); }
      const y = [9, 6, 3][k], q = [1, 6, 12][k];
      g.strokeStyle = INK; g.lineWidth = 3; g.beginPath(); g.moveTo(-8, y); g.quadraticCurveTo(0, q, 8, y); g.stroke();
    }));
    const disc = () => { g.fillStyle = INK; g.beginPath(); g.arc(0, 0, 58, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, 53, 0, 7); g.stroke(); g.lineWidth = 10; g.lineCap = 'round'; g.lineJoin = 'round'; };
    cell(3, () => { disc(); g.strokeStyle = '#8fb8ff'; g.beginPath(); g.moveTo(-21, -21); g.lineTo(21, 21); g.moveTo(21, -21); g.lineTo(-21, 21); g.stroke(); });
    cell(4, () => { disc(); g.strokeStyle = '#ff7a7a'; g.beginPath(); g.arc(0, 0, 25, 0, 7); g.stroke(); });
    cell(5, () => { disc(); g.strokeStyle = '#ff9fe0'; g.strokeRect(-21, -21, 42, 42); });
    cell(6, () => { disc(); g.strokeStyle = '#6fe6b8'; g.beginPath(); g.moveTo(0, -27); g.lineTo(26, 18); g.lineTo(-26, 18); g.closePath(); g.stroke(); });
    const pill = (t, s = 46) => { g.fillStyle = INK; g.beginPath(); g.roundRect(-60, -38, 120, 76, 20); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.roundRect(-55, -33, 110, 66, 16); g.stroke(); g.fillStyle = '#fff'; g.font = `800 italic ${s}px "Barlow Condensed"`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, -2, 3); };
    ['L1', 'R1', 'L2', 'R2', 'L3'].forEach((t, k) => cell(7 + k, () => pill(t, 54)));
    cell(12, () => pill('OPT', 46));
    cell(13, () => { disc(); g.fillStyle = '#fff'; for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(0, -42); g.lineTo(11, -27); g.lineTo(-11, -27); g.fill(); } g.beginPath(); g.arc(0, 0, 17, 0, 7); g.fill(); });
    cell(14, () => pill('PAD', 46));
    await texture('icons', c, 1);
  }
  // ---------------------------------------------------------------- songs
  for (const [i, s] of SONGS.entries()) {
    const b = await renderSong(s, 48000), n = b.length, ch = b.numberOfChannels, out = new Float32Array(n * 2);
    for (let k = 0; k < 2; k++) { const d = b.getChannelData(Math.min(k, ch - 1)); for (let j = 0; j < n; j++) out[j * 2 + k] = d[j]; }
    await post('song/' + i, out);
    say('song', i, s.name);
  }
  await post('meta', new TextEncoder().encode(meta.join('\n') + '\n'));
  return { verts: nv, tris: ni / 3, meshes: tab.length, meta: meta.length };
}
