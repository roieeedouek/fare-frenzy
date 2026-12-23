// People hailing cabs, their pick-up rings, and the drop-off zone marker.
import * as THREE from 'three';
import { edges, along, onStreet, LANDMARKS, CURB, ROAD, terrain, findRoute, routeLength } from '../world/layout.js';
import { buildPerson, RIDERS, riderSpec } from './models.js';
import { makeRng, clamp } from '../core/util.js';
import { Builder } from '../world/builder.js';

/** Fare tiers by trip length, colour-coded like the classics. */
export const TIERS = [
  { max: 330, color: '#ff4b33', label: 'SHORT' },
  { max: 560, color: '#ff9a1f', label: 'MEDIUM' },
  { max: 800, color: '#ffe52e', label: 'LONG' },
  { max: 1e9, color: '#39e36b', label: 'EPIC' },
];
const PARTY = '#ff5dd2';
/** How many people want a cab at once, city-wide, and how often each tier comes up. */
export const CROWD = 90;
const MIX = [0.32, 0.33, 0.2, 0.15];

function ringTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  const r = g.createLinearGradient(0, 0, 0, 64);
  r.addColorStop(0, 'rgba(255,255,255,0)');
  r.addColorStop(1, 'rgba(255,255,255,.95)');
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 64);
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = 'rgba(0,0,0,.45)';
  for (let k = 0; k < 8; k++) {
    g.beginPath();
    g.moveTo(k * 32, 64);
    g.lineTo(k * 32 + 16, 64);
    g.lineTo(k * 32 + 28, 0);
    g.lineTo(k * 32 + 12, 0);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}
function dollarGeo() {
  const b = new Builder(false);
  const seg = [[0.42, 0.62], [0.2, 0.8], [-0.2, 0.8], [-0.42, 0.6], [-0.42, 0.32], [-0.2, 0.1], [0.2, -0.08], [0.42, -0.3], [0.42, -0.58], [0.2, -0.78], [-0.2, -0.78], [-0.42, -0.6]];
  for (let i = 0; i < seg.length - 1; i++) b.beam('m', [...seg[i], 0], [...seg[i + 1], 0], 0.12, '#ffffff');
  for (const x of [-0.09, 0.09]) b.beam('m', [x, -1.08, 0], [x, 1.08, 0], 0.055, '#ffffff');
  return b.single();
}

/** Every landmark worth driving to from here, nearest first. */
function tripsFrom(x, z) {
  return LANDMARKS.map((l) => {
    const d = routeLength(findRoute(x, z, l.zone.x, l.zone.z));
    return { l, d, tier: TIERS.findIndex((t) => d <= t.max) };
  }).filter((o) => o.d > 150).sort((a, b) => a.d - b.d);
}

export class Customers {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.rng = makeRng(4242);
    this.spots = this.makeSpots();
    // trip lengths between every spot and landmark never change, so work them out once
    this.trips = this.spots.map((s) => tripsFrom(s.x, s.z));
    this.hops = new Map(LANDMARKS.map((l) => [l, tripsFrom(l.zone.x, l.zone.z)]));
    this.active = [];
    this.leaving = [];
    this.tex = ringTexture();
    this.ringGeo = new THREE.CylinderGeometry(5.2, 5.2, 1.25, 40, 1, true).translate(0, 0.62, 0);
    this.beamGeo = new THREE.CylinderGeometry(0.5, 0.5, 46, 10, 1, true).translate(0, 25, 0);
    this.dollar = dollarGeo();
    this.zone = this.makeZone();
  }
  makeSpots() {
    const rng = this.rng, out = [];
    // one or two on every street and avenue, on opposite kerbs
    for (const e of edges) {
      if (e.parked) continue;
      const c = e.dir === 'c', from = c ? e.mouthA + 7 : CURB + 6, to = e.len - (c ? e.mouthB + 7 : CURB + 6);
      const side = rng.chance(0.5) ? 1 : -1;
      for (const [k, sd] of [[rng.range(0.05, 0.42), side], [rng.range(0.58, 0.95), -side]]) {
        const p = along(e, from + (to - from) * k, {});
        const at = (o) => [p.x - p.dz * sd * o, p.z + p.dx * sd * o];
        const [x, z] = at(ROAD + 1.4), [cx, cz] = at(ROAD - 3.4);
        if (LANDMARKS.some((l) => Math.hypot(l.zone.x - x, l.zone.z - z) < 21)) continue;
        if (out.some((o) => Math.hypot(o.x - x, o.z - z) < 30)) continue;
        if (c && onStreet(x, z, CURB)) continue;
        if (!this.world.isFree(cx, cz, 2.8) || !this.world.isFree(x, z, 0.6)) continue;
        out.push({ x, z, cx, cz, y: terrain(x, z) + 0.12, yaw: Math.atan2(p.dz * sd, -p.dx * sd) });
      }
    }
    return out;
  }
  /** A destination of the wanted fare tier, or the closest thing to it. */
  pickDest(trips, tier) {
    const fit = trips.filter((o) => o.tier === tier);
    if (fit.length) return this.rng.pick(fit);
    return tier > 1 ? trips[trips.length - 1] : trips[0];
  }
  /** Fares of different lengths side by side make for a choice, so avoid what is already near. */
  pickTier(s) {
    const w = MIX.map((m, k) => m / (1 + 3 * this.active.filter((c) => c.tier === k && Math.hypot(c.spot.x - s.x, c.spot.z - s.z) < 130).length));
    let r = this.rng() * w.reduce((a, b) => a + b, 0);
    return Math.max(0, w.findIndex((v) => (r -= v) <= 0));
  }
  reset(count = CROWD) {
    this.clear();
    this.count = count;
    this.rng = makeRng(1977);
    for (const s of this.spots) s.used = false;
    for (let i = 0; i < count; i++) this.spawn();
  }
  clear() {
    for (const c of [...this.active, ...this.leaving]) this.remove(c);
    this.active.length = 0;
    this.leaving.length = 0;
    this.setZone(null);
  }
  remove(c) {
    c.group && this.scene.remove(c.group);
    c.person?.group.parent?.remove(c.person.group);
    c.mats?.forEach((m) => m.dispose());
  }
  spawn(near) {
    const rng = this.rng;
    const free = this.spots.filter((s) => !s.used && (!near || Math.hypot(s.x - near.x, s.z - near.z) > 75));
    if (!free.length) return null;
    // of a few candidates take the loneliest: an even spread, no bare districts
    const lonely = (s) => Math.min(...this.active.map((c) => Math.hypot(c.spot.x - s.x, c.spot.z - s.z)), 999);
    const s = [0, 0, 0].map(() => rng.pick(free)).reduce((a, b) => (lonely(b) > lonely(a) ? b : a));
    s.used = true;
    const rider = rng.pick(RIDERS);
    const party = rng.chance(0.12);
    const dest = this.pickDest(this.trips[this.spots.indexOf(s)], this.pickTier(s));
    const c = { spot: s, rider, stops: [dest.l], dist: dest.d, party, state: 'wait', t: rng() * 6 };
    if (party) {
      const second = this.pickDest(this.hops.get(dest.l), 0);
      c.stops.push(second.l);
      c.dist2 = second.d;
    }
    c.tier = dest.tier;
    c.color = party ? PARTY : TIERS[c.tier].color;
    this.active.push(c);
    return c;
  }
  /** Build meshes only for customers near the player. */
  realise(c) {
    const s = c.spot;
    const g = (c.group = new THREE.Group());
    g.position.set(s.cx, terrain(s.cx, s.cz), s.cz);
    const col = new THREE.Color(c.color);
    const ring = new THREE.MeshBasicMaterial({ color: col, map: this.tex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const beam = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    const sign = new THREE.MeshBasicMaterial({ color: col });
    c.mats = [ring, beam, sign];
    c.ring = new THREE.Mesh(this.ringGeo, ring);
    c.beam = new THREE.Mesh(this.beamGeo, beam);
    c.sign = new THREE.Mesh(this.dollar, sign);
    c.sign.position.y = 4.4;
    g.add(c.ring, c.beam, c.sign);
    this.scene.add(g);
    c.person = buildPerson(riderSpec(c.rider, this.rng));
    c.person.group.position.set(s.x, s.y, s.z);
    c.person.group.rotation.y = s.yaw;
    this.scene.add(c.person.group);
  }
  update(dt, time, px, pz, showRings) {
    this.tex.offset.x = time * 0.12;
    for (const c of this.active) {
      const d = Math.hypot(c.spot.x - px, c.spot.z - pz);
      if (d < 260 && !c.group) this.realise(c);
      if (!c.group) continue;
      // rings grow in at the edge of sight instead of popping up
      const near = clamp((262 - d) / 50, 0, 1);
      c.group.visible = near > 0 && showRings;
      c.ring.scale.set(1, near, 1);
      if (c.state === 'wait') {
        const grow = clamp((215 - d) / 25, 0, 1);
        c.person.group.visible = grow > 0;
        c.person.group.scale.setScalar(Math.max(grow, 0.01));
        c.sign.rotation.y = time * 2.4;
        c.sign.position.y = 4.3 + Math.sin(time * 3 + c.t) * 0.25;
        c.sign.scale.setScalar((d > 60 ? Math.min(2.2, d / 60) : 1) * near);
        // light shafts mark only the fares worth crossing town for
        c.beam.visible = c.tier > 1 || c.party;
        c.mats[1].opacity = 0.24 * near * clamp((d - 22) / 25, 0, 1);
        if (grow > 0) {
          c.person.pose(d < 70 ? 'cheer' : 'wave', time * 7 + c.t);
          c.person.group.position.y = c.spot.y + Math.max(0, Math.sin(time * 7 + c.t)) * (d < 70 ? 0.18 : 0);
          c.person.group.rotation.y = d < 70 ? Math.atan2(px - c.spot.x, pz - c.spot.z) : c.spot.yaw;
        }
      }
    }
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const l = this.leaving[i];
      l.t += dt;
      const g = l.person.group;
      if (l.t < 0.75) {
        const u = l.t / 0.75;
        g.position.lerpVectors(l.from, l.to, u);
        g.position.y += Math.sin(u * Math.PI) * 1.9;
        g.rotation.set(l.happy ? u * Math.PI * 2 : 0, l.yaw, 0);
        l.person.pose(l.happy ? 'cheer' : 'angry', time * 14);
      } else {
        g.position.y = l.to.y + (l.happy ? Math.abs(Math.sin(time * 9)) * 0.3 : 0);
        g.rotation.set(0, Math.atan2(px - g.position.x, pz - g.position.z), 0);
        l.person.pose(l.happy ? 'cheer' : 'angry', time * 16);
        if (l.t > 5) {
          this.remove(l);
          this.leaving.splice(i, 1);
        }
      }
    }
    if (this.zone.visible) {
      this.zone.userData.marker.rotation.y = time * 1.6;
      this.zone.userData.marker.position.y = 7 + Math.sin(time * 3) * 0.5;
    }
  }
  /** Take a waiting customer off the kerb. */
  take(c) {
    this.active.splice(this.active.indexOf(c), 1);
    c.state = 'board';
    c.group && this.scene.remove(c.group);
    c.spot.used = false;
  }
  eject(person, from, to, yaw, happy) {
    this.scene.add(person.group);
    this.leaving.push({ person, from: from.clone(), to: to.clone(), yaw, happy, t: 0 });
  }
  makeZone() {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: 0x39ff7a, map: this.tex.clone(), transparent: true, depthWrite: false, side: THREE.DoubleSide });
    mat.map.wrapS = THREE.RepeatWrapping;
    mat.map.repeat.set(2, 1);
    const H = 4.2;
    const wall = (w, x, z, r) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H).translate(0, H / 2, 0), mat);
      m.position.set(x, 0, z);
      m.rotation.y = r;
      g.add(m);
    };
    wall(26, 0, 4.6, 0);
    wall(26, 0, -4.6, 0);
    wall(9.2, 13, 0, Math.PI / 2);
    wall(9.2, -13, 0, Math.PI / 2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(26, 9.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x39ff7a, transparent: true, opacity: 0.25, depthWrite: false }));
    floor.position.y = 0.06;
    const b = new Builder(false);
    b.lathe('m', 0, 0, [[0, -2.4], [1.7, 0], [0.75, 0], [0.75, 2.2], [0, 2.2]], 4, ['#39ff7a', '#1fc45a', '#2fe06c', '#aaffc8'], { flat: true });
    const marker = new THREE.Mesh(b.single(), new THREE.MeshBasicMaterial({ vertexColors: true }));
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 90, 12, 1, true).translate(0, 50, 0), new THREE.MeshBasicMaterial({ color: 0x39ff7a, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    g.add(floor, marker, beam);
    g.userData = { marker, map: mat.map };
    g.visible = false;
    this.scene.add(g);
    return g;
  }
  setZone(lm) {
    this.zone.visible = !!lm;
    if (!lm) return;
    const z = lm.zone;
    this.zone.position.set(z.x, z.y, z.z);
    // streets slope: tilt the box to match
    const dx = z.dir === 'x' ? 10 : 0, dz = z.dir === 'x' ? 0 : 10;
    const slope = Math.atan2(terrain(z.x + dx, z.z + dz) - terrain(z.x - dx, z.z - dz), 20);
    this.zone.rotation.set(0, z.dir === 'x' ? 0 : -Math.PI / 2, slope, 'YXZ');
  }
}
/** Is a point inside a landmark's stop zone? */
export function inZone(lm, x, z) {
  const q = lm.zone, a = Math.abs(x - q.x), b = Math.abs(z - q.z);
  return q.dir === 'x' ? a < q.half && b < q.wide + 1 : b < q.half && a < q.wide + 1;
}
