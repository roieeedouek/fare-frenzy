// The rules of a shift: fares, clocks, tips, combos, Frenzy and the final licence.
import * as THREE from 'three';
import { clamp, money, store } from '../core/util.js';
import { findRoute, routeLength, terrain } from '../world/layout.js';
import { inZone, TIERS, CROWD } from '../entities/customers.js';
import { trickById } from './tricks.js';

export const MODES = {
  arcade: { name: 'Arcade shift', time: 60, extend: true, blurb: 'Fast drop-offs buy more time. How long can you last?' },
  m3: { name: '3 minutes', time: 180, blurb: 'A coffee break of chaos.' },
  m5: { name: '5 minutes', time: 300, blurb: 'Long enough to plan. Short enough to panic.' },
  m10: { name: '10 minutes', time: 600, blurb: 'The marathon. Watch the sun go down.' },
  cruise: { name: 'Free cruise', time: Infinity, blurb: 'No clock. Learn the streets, find the ramps.' },
};
export const LICENCES = [
  [25000, 'FRENZY', '#ff2fa8'], [15000, 'S', '#ffc400'], [10000, 'A', '#ff4b33'], [6000, 'B', '#ff8a1f'], [3000, 'C', '#36c46b'], [1000, 'D', '#19b5fe'], [0, 'E', '#9aa4ae'],
];
export const licenceFor = (cash) => LICENCES.find(([min]) => cash >= min);

/** Seconds to find the next fare before a chain breaks, and the slowest that still counts as a stop. */
const CHAIN = 7, ROLL = 8, HOP = 0.4;
/** `fits` keeps a request off trips where it could not be done. */
const REQUESTS = [
  { text: 'Slide it! Drift 40 m!', test: (t, d) => t === 'driftEnd' && d.ok && d.dist > 40 },
  { text: 'I want BIG air!', fits: (r) => climb(r.route) > 0.13, test: (t, d) => t === 'land' && d.air > 0.85 },
  { text: 'Jump over a car!', test: (t) => t === 'leap' || t === 'stomp' },
  { text: 'Scare me! Pass one close!', test: (t) => t === 'near' },
  { text: 'Do a flip!', test: (t, d) => t === 'land' && d.tricks.some((q) => q !== 'spin') },
  { text: 'Whirl me round!', test: (t, d) => t === 'land' && d.tricks.includes('spin') },
  { text: 'On two wheels, please!', test: (t, d) => t === 'trick' && (d.id === 'tilt' || d.id === 'wheelie') },
  { text: 'Hit 130 mph!', fits: (r) => r.dist > 480, test: (t, d) => t === 'speed' && d.mph >= 130 },
];

/** Steepest stretch of a route. */
function climb(route) {
  let best = 0;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 12);
    for (let k = 0; k < n; k++) {
      const at = (u) => terrain(a.x + (b.x - a.x) * u, a.z + (b.z - a.z) * u);
      best = Math.max(best, (Math.abs(at((k + 1) / n) - at(k / n)) * n) / Math.hypot(b.x - a.x, b.z - a.z));
    }
  }
  return best;
}

export class Session {
  constructor(g) {
    this.g = g;
    this.running = false;
  }
  start(modeId) {
    this.modeId = modeId;
    this.mode = MODES[modeId];
    this.clock = this.mode.time;
    this.elapsed = 0;
    this.cash = 0;
    this.fares = 0;
    this.combo = 0;
    this.comboT = 0;
    this.bestCombo = 0;
    this.bestAir = 0;
    this.bestFare = 0;
    this.meter = 0;
    this.frenzyT = 0;
    this.ride = null;
    this.phase = 'idle';
    this.phaseT = 0;
    this.stats = { light: 0, smooth: 0, late: 0, lost: 0, near: 0, drift: 0 };
    this.lastBeep = 99;
    this.running = true;
    this.over = false;
    this.g.customers.reset(CROWD);
    this.chain = 0;
    this.chainT = 0;
    this.recent = [];
    this.flips = 0;
    this.g.hud.fare(null);
  }
  /** The same trick over and over bores everybody. */
  stale(id) {
    const k = this.recent.filter((q) => q === id).length;
    this.recent.push(id);
    if (this.recent.length > 6) this.recent.shift();
    return 0.62 ** k;
  }
  get frenzy() {
    return this.frenzyT > 0;
  }
  /** Stunt feedback from the car and traffic. */
  event(type, d) {
    if (!this.running) return;
    const { taxi } = this.g;
    if (type === 'near') {
      this.stats.near++;
      this.stunt(d.oncoming ? 'HEAD-ON DODGE' : d.gap < 0.6 ? 'PAINT SWAP' : 'CLOSE SHAVE', d.oncoming ? 9 : d.gap < 0.6 ? 8 : 5, 0.07);
      this.g.audio.whoosh();
    } else if (type === 'leap') this.stunt('LEAPFROG', 14, 0.14);
    else if (type === 'stomp') this.stunt('ROOF STOMP', 16, 0.14);
    else if (type === 'driftEnd' && d.ok && d.dist > 16) {
      this.stats.drift += d.dist;
      // a clean slide pays back some dash
      if (d.dist > 25) this.g.taxi.dashCharge = Math.min(1, this.g.taxi.dashCharge + 0.25);
      this.stunt(d.dist > 90 ? 'MEGA DRIFT' : d.dist > 45 ? 'WILD DRIFT' : 'SIDEWAYS', 4 + d.dist * 0.16, clamp(d.dist / 500, 0.04, 0.22));
    } else if (type === 'trick' && !d.air) {
      const T = trickById[d.id], k = this.stale(d.id);
      this.flips++;
      this.stunt(d.id === 'chain' && d.level > 2 ? 'TRIPLE DASH' : T.name.toUpperCase(), (T.pts + (d.dist ? Math.min(d.dist, 200) * 0.09 : 0) + (d.id === 'boost' ? d.level * 2 : 0)) * k, 0.06 * k, k < 0.3);
    } else if (type === 'bail') {
      this.g.hud.pop('WIPEOUT!', '#ff8a1f');
      this.combo = 0;
      if (this.ride) this.ride.mood = Math.max(0, this.ride.mood - 0.2);
    } else if (type === 'land' && d.tricks.length) {
      // everything done in one jump is one stunt with a long name
      const parts = [];
      let pts = d.air > 0.95 ? d.air * 10 : 0;
      for (const id of d.tricks) {
        pts += trickById[id].pts * this.stale(id) * (d.hop ? 0.6 : 1);
        const p = parts.find((q) => q.id === id);
        p ? p.n++ : parts.push({ id, n: 1 });
      }
      this.flips += d.tricks.length;
      if (d.air > 0.62) this.bestAir = Math.max(this.bestAir, d.dist);
      pts *= 1 + 0.35 * (parts.length - 1);
      this.stunt(parts.map((p) => trickById[p.id].name.toUpperCase() + (p.n > 1 ? ' x' + p.n : '')).join(' + '), pts, clamp(pts * 0.007, 0.03, 0.3), pts < 3);
    } else if (type === 'land' && !d.bail && d.air > 0.62 && !(d.hop && d.air < 0.95)) {
      this.bestAir = Math.max(this.bestAir, d.dist);
      this.stunt(d.air > 1.7 ? 'ORBITAL' : d.air > 1.1 ? 'HUGE AIR' : 'BIG AIR', 5 + d.air * 10, clamp(d.air * 0.1, 0.05, 0.25));
    } else if (type === 'crash' || type === 'bump') {
      const hard = type === 'crash' ? d.force > 11 : d.force > 9;
      if (hard && this.combo > 1) this.g.hud.pop('COMBO BUSTED', '#9aa4ae');
      if (hard) this.combo = 0;
    }
    const q = this.ride?.request;
    if (q && !q.done && this.phase === 'ride' && q.test(type, d)) {
      q.done = true;
      const bonus = 60 + 40 * this.ride.c.tier;
      this.ride.tips += bonus;
      this.g.hud.pop('REQUEST! +' + money(bonus), '#ff5dd2');
      this.g.audio.fanfare();
      this.meter = Math.min(1, this.meter + 0.2);
      this.happy(1.5);
    }
  }
  stunt(name, base, meter, dull) {
    if (!dull) this.combo++;
    this.comboT = 7;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    if (!this.frenzy) {
      const was = this.meter;
      this.meter = Math.min(1, this.meter + meter * (1 + this.combo * 0.06));
      if (was < 1 && this.meter >= 1) {
        this.g.hud.pop('FRENZY READY!  F', '#ff2fa8');
        this.g.audio.beep(true);
      }
    }
    const mult = clamp(this.combo, 1, 10) * (this.frenzy ? 2 : 1);
    this.g.audio.coin(this.combo);
    if (this.ride && this.phase === 'ride') {
      const tip = Math.round(base * mult);
      this.ride.tips += tip;
      this.ride.mood = Math.min(1, this.ride.mood + 0.12);
      this.g.hud.stunt(name, this.combo, '+' + money(tip));
      const t = this.g.taxi;
      for (let i = 0; i < Math.min(9, 2 + this.combo); i++) this.g.fx.coin(t.pos.x, t.pos.y + 1.4, t.pos.z, t.vel.x, t.vel.z);
      this.happy(0.9);
    } else this.g.hud.stunt(name, this.combo, '');
    if (/DRIFT|AIR|ORBITAL|FLIP|ROLL|WHIRL|WHEEL/.test(name)) this.g.peds.excite = 2;
  }
  happy(t) {
    this.handsUp = Math.max(this.handsUp || 0, t);
  }
  goFrenzy() {
    if (this.meter < 1 || this.frenzy) return;
    this.frenzyT = 9;
    this.meter = 0;
    this.g.taxi.frenzy = true;
    this.g.taxi.dashCharge = 1;
    this.g.hud.pop('FRENZY MODE!  TIPS x2', '#ff2fa8', true);
    this.g.audio.fanfare();
    this.g.audio.rate(1.06);
  }

  update(dt, input) {
    if (!this.running) return;
    const { taxi, customers, hud, audio } = this.g;
    this.elapsed += dt;
    this.phaseT += dt;
    this.handsUp = Math.max(0, (this.handsUp || 0) - dt);
    if (this.comboT > 0 && (this.comboT -= dt) <= 0) this.combo = 0;
    if (input?.hit('frenzy')) this.goFrenzy();
    if (this.frenzyT > 0 && (this.frenzyT -= dt) <= 0) {
      taxi.frenzy = false;
      audio.rate(1);
    }
    const mph = Math.abs(taxi.speed) * 2.237;
    if (this.ride?.request && !this.ride.request.done) this.event('speed', { mph });

    // overall clock
    if (this.clock !== Infinity) {
      const was = this.clock;
      this.clock -= dt;
      if (this.clock <= 10 && Math.ceil(this.clock) < Math.ceil(was) && this.clock > 0) audio.beep(false);
      if (this.clock <= 0) {
        this.clock = 0;
        this.finish();
        return;
      }
    }

    if (this.phase === 'idle') {
      if (this.chainT > 0 && (this.chainT -= dt) <= 0) this.chain = 0;
      if (Math.abs(taxi.speed) < ROLL && taxi.onGround)
        for (const c of customers.active) {
          const s = c.spot;
          if (Math.hypot(s.cx - taxi.pos.x, s.cz - taxi.pos.z) < 6.4 && Math.abs(taxi.pos.y - s.y) < 2.5) {
            this.pickUp(c);
            break;
          }
        }
    } else if (this.phase === 'board') this.boarding();
    else if (this.phase === 'ride') this.riding(dt);
    else if (this.phase === 'drop' && this.phaseT > HOP) this.dropped();

    while (customers.active.length < CROWD - (this.ride ? 1 : 0)) if (!customers.spawn(taxi.pos)) break;
  }

  pickUp(c) {
    const { taxi, customers, audio } = this.g;
    if (!c.group) customers.realise(c);
    customers.take(c);
    taxi.locked = true;
    this.phase = 'board';
    this.phaseT = 0;
    this.ride = { c, stop: 0, tips: 0, mood: 0.7, people: [c.person], request: null };
    // straight from one fare to the next: the chain grows and the combo stays alive
    this.chain = this.chainT > 0 ? Math.min(this.chain + 1, 5) : 0;
    this.chainT = 0;
    if (this.chain) {
      this.g.hud.pop(`FARE CHAIN x${this.chain}  +${this.chain * 10}%`, '#19e3ff');
      if (this.combo) this.comboT = 7;
    }
    this.from = c.person.group.position.clone();
    audio.babble(170 + Math.random() * 130, 4);
  }
  seat(k) {
    const { taxi } = this.g;
    return new THREE.Vector3(this.ride.people.length > 1 ? (k ? 0.45 : -0.45) : -0.3, taxi.model.seatY - 0.66, -1.0);
  }
  boarding() {
    const { taxi, customers, hud, audio } = this.g;
    const u = Math.min(1, this.phaseT / HOP), p = this.ride.people[0], g = p.group;
    const to = this.seat(0).applyMatrix4(taxi.model.body.matrixWorld);
    g.position.lerpVectors(this.from, to, u);
    g.position.y += Math.sin(u * Math.PI) * 1.7;
    g.rotation.y = taxi.yaw;
    p.pose('hands', this.phaseT * 20);
    if (u < 1) return;
    taxi.model.body.add(g);
    g.position.copy(this.seat(0));
    g.rotation.set(0, 0, 0);
    taxi.suspV -= 1.6;
    taxi.locked = false;
    audio.thud(0.6);
    audio.horn();
    this.phase = 'ride';
    this.nextLeg(true);
    const { c } = this.ride;
    hud.say(c.rider.kind, c.rider.hi[(Math.random() * c.rider.hi.length) | 0]);
    if (c.party) hud.pop('PARTY RIDE!  2 STOPS', '#ff5dd2');
  }
  nextLeg(first) {
    const { taxi, customers, hud } = this.g;
    const r = this.ride, lm = r.c.stops[r.stop];
    r.dest = lm;
    r.route = findRoute(taxi.pos.x, taxi.pos.z, lm.zone.x, lm.zone.z);
    r.dist = routeLength(r.route);
    r.limit = r.time = r.dist / 19 + 11;
    r.tier = TIERS.findIndex((t) => r.dist <= t.max);
    r.value = Math.round((60 + r.dist * 0.85) * (1 + r.tier * 0.12) * (r.c.party ? 1.25 : 1) * (1 + this.chain * 0.1));
    r.tips = 0;
    r.warned = false;
    const asks = REQUESTS.filter((q) => !q.fits || q.fits(r));
    r.request = Math.random() < 0.6 ? { ...asks[(Math.random() * asks.length) | 0], done: false } : null;
    if (this.mode.extend && first) {
      const add = Math.round(clamp(r.dist / 50, 4, 20) * this.fade());
      this.addTime(add);
    }
    customers.setZone(lm);
    hud.fare(r);
  }
  /** Time awards shrink slowly so a good arcade run eventually ends. */
  fade() {
    return Math.max(0.42, Math.pow(0.955, this.fares));
  }
  addTime(s) {
    if (s <= 0 || this.clock === Infinity) return;
    this.clock += s;
    this.g.hud.time('+' + s + ' SEC');
  }
  riding(dt) {
    const { taxi, hud, audio } = this.g;
    const r = this.ride;
    r.time -= dt;
    r.mood = clamp(r.mood - dt * 0.012, 0, 1);
    this.routeT = (this.routeT || 0) - dt;
    if (this.routeT <= 0) {
      this.routeT = 0.5;
      r.route = findRoute(taxi.pos.x, taxi.pos.z, r.dest.zone.x, r.dest.zone.z);
    }
    const airborne = !taxi.onGround && taxi.airTime > 0.3;
    r.people.forEach((p, i) => p.pose(airborne || this.handsUp > 0 || this.frenzy ? 'hands' : 'sit', this.elapsed * 13 + i));
    if (r.time < 6 && !r.warned) {
      r.warned = true;
      hud.say(r.c.rider.kind, ['Hurry, hurry, HURRY!', 'I could walk faster!', 'Tick tock, driver!'][(Math.random() * 3) | 0]);
      audio.babble(260, 5, 1.6);
    }
    if (r.time <= 0) {
      this.stats.lost++;
      this.eject(false);
      hud.pop('FARE LOST!', '#9aa4ae');
      hud.say(r.c.rider.kind, 'That is IT. I am walking!');
      audio.fail();
      audio.babble(150, 6, -1);
      this.combo = 0;
      this.chain = 0;
      this.endRide();
      return;
    }
    if (Math.abs(taxi.speed) < ROLL && taxi.onGround && inZone(r.dest, taxi.pos.x, taxi.pos.z)) {
      taxi.locked = true;
      this.phase = 'drop';
      this.phaseT = 0;
      this.pay();
    }
  }
  pay() {
    const { hud, audio, fx, taxi } = this.g;
    const r = this.ride, left = r.time / r.limit;
    const grade = left > 0.42 ? ['LIGHTNING!', 1.35, 4, 'light', '#ffe52e'] : left > 0.17 ? ['SMOOTH', 1.1, 2, 'smooth', '#39e36b'] : ['JUST MADE IT', 0.9, 0, 'late', '#ff8a1f'];
    this.stats[grade[3]]++;
    const total = Math.round(r.value * grade[1] * (0.9 + 0.2 * r.mood)) + r.tips;
    this.cash += total;
    this.fares++;
    this.bestFare = Math.max(this.bestFare, total);
    this.meter = Math.min(1, this.meter + 0.1);
    if (this.mode.extend) this.addTime(Math.round(grade[2] * this.fade() + clamp(r.dist / 110, 1, 8) * this.fade()));
    hud.paid(grade[0], grade[4], total, r.tips);
    audio.cash();
    audio.babble(220, 4, 1.3);
    fx.burst(taxi.pos.x, taxi.pos.y + 2, taxi.pos.z, 46, ['#ffe52e', '#39e36b', '#ff5dae', '#19b5fe', '#ffffff'], 8, 0.32);
    this.eject(true);
  }
  eject(happy) {
    const { taxi, customers } = this.g;
    const r = this.ride, z = r.dest.zone;
    for (const p of r.people) {
      const g = p.group, from = new THREE.Vector3();
      g.getWorldPosition(from);
      const to = new THREE.Vector3();
      if (happy) {
        // hop out on the landmark side of the street
        const side = z.dir === 'x' ? { x: 0, z: Math.sign(z.z - nearestLine(z, 'z')) } : { x: Math.sign(z.x - nearestLine(z, 'x')), z: 0 };
        to.set(z.dir === 'x' ? from.x : z.x + side.x * 5.6, 0, z.dir === 'x' ? z.z + side.z * 5.6 : from.z);
      } else to.set(from.x - taxi.fz * -4, 0, from.z + taxi.fx * -4);
      to.y = Math.max(terrain(to.x, to.z), happy ? -9 : terrain(from.x, from.z) - 2) + 0.12;
      g.parent.remove(g);
      g.scale.setScalar(1);
      customers.eject(p, from, to, taxi.yaw, happy);
    }
  }
  dropped() {
    const { taxi, customers } = this.g;
    const r = this.ride;
    taxi.locked = false;
    if (r.stop < r.c.stops.length - 1) {
      // the party rolls on: a friend is still aboard
      r.stop++;
      r.people = [];
      const friend = this.g.makeRider(r.c.rider);
      taxi.model.body.add(friend.group);
      r.people.push(friend);
      friend.group.position.copy(this.seat(0));
      this.phase = 'ride';
      this.nextLeg(true);
      this.g.hud.say('Best friend', 'My turn! Keep it moving!');
      return;
    }
    this.endRide();
    this.chainT = CHAIN;
    if (this.combo) this.comboT = Math.max(this.comboT, CHAIN);
  }
  endRide() {
    this.ride = null;
    this.phase = 'idle';
    this.g.taxi.locked = false;
    this.g.customers.setZone(null);
    this.g.hud.fare(null);
  }
  finish() {
    this.running = false;
    this.over = true;
    this.g.taxi.frenzy = false;
    if (this.ride) for (const p of this.ride.people) p.group.parent?.remove(p.group);
    this.g.customers.setZone(null);
    this.g.hud.fare(null);
    this.ride = null;
    const key = 'scores.' + this.modeId;
    const list = store.get(key, []);
    const entry = { cash: this.cash, fares: this.fares, driver: this.g.taxi.driver.name, at: Date.now() };
    list.push(entry);
    list.sort((a, b) => b.cash - a.cash);
    store.set(key, list.slice(0, 5));
    this.rank = list.indexOf(entry) + 1;
    this.g.onOver?.(this);
  }
  abort() {
    this.running = false;
    this.g.taxi.frenzy = false;
    if (this.ride) for (const p of this.ride.people) p.group.parent?.remove(p.group);
    this.ride = null;
    this.phase = 'idle';
    this.g.taxi.locked = false;
    this.g.customers.clear();
    this.g.hud.fare(null);
  }
}
import { colX, rowZ } from '../world/layout.js';
function nearestLine(z, axis) {
  const arr = axis === 'x' ? colX : rowZ, v = z[axis];
  return arr.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
}
