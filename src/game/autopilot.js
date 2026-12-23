// A computer cabbie: plays the attract mode, and lets the tests drive real fares.
import { wrapAngle, clamp } from '../core/util.js';
import { findRoute } from '../world/layout.js';
import { trickById, parseDemo, demoAt } from './tricks.js';

const SHOW = ['front', 'roll', 'wheelie', 'spin', 'backflip'];

export class Autopilot {
  constructor(g) {
    this.g = g;
    this.stuck = 0;
    this.back = 0;
  }
  target() {
    const { session: S, customers, taxi } = this.g;
    if (S.ride?.dest) return { x: S.ride.dest.zone.x, z: S.ride.dest.zone.z };
    let best = null, bd = 1e9;
    for (const c of customers.active) {
      const d = Math.hypot(c.spot.cx - taxi.pos.x, c.spot.cz - taxi.pos.z) - c.tier * 30;
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best && { x: best.spot.cx, z: best.spot.cz, c: best };
  }
  /** `showy` throws in a trick wherever the road is clear: the title screen's stunt driver. */
  drive(dt, showy) {
    const { taxi, traffic } = this.g;
    const out = { throttle: 0, brake: 0, steer: 0, drift: false, dash: false, hop: false };
    const t = this.target();
    if (!t) return out;
    if (!this.goal || Math.hypot(t.x - this.goal.x, t.z - this.goal.z) > 1 || (this.re = (this.re || 0) - dt) <= 0) {
      this.goal = t;
      this.path = findRoute(taxi.pos.x, taxi.pos.z, t.x, t.z);
      this.re = 0.4;
    }
    const P = this.path, v = Math.abs(taxi.speed);
    // walk along the path to a look-ahead point, in the right-hand lanes
    let look = 7 + v * 0.42, px = taxi.pos.x, pz = taxi.pos.z, aim = null, corner = 1e9, acc = 0, limit = 1e9;
    let i = 1;
    // skip the first vertex if we are already past it
    for (; i < P.length; i++) {
      const a = P[i - 1], b = P[i], l = Math.hypot(b.x - a.x, b.z - a.z);
      if (l < 0.5) continue;
      const ux = (b.x - a.x) / l, uz = (b.z - a.z) / l;
      const from = i === 1 ? 0 : 0;
      if (i < P.length - 1 && acc < 200) {
        const c = P[i + 1], m = Math.hypot(c.x - b.x, c.z - b.z);
        const turn = m > 0.5 ? Math.acos(clamp((ux * (c.x - b.x) + uz * (c.z - b.z)) / m, -1, 1)) : 0;
        if (turn > 0.02) {
          // gentle bends have a radius; sharp ones can be cut across the width of the street
          const R = turn < 0.25 ? (l + m) / 2 / turn : 4 / (1 - Math.cos(turn / 2)), top = Math.max(12.5, Math.sqrt(15 * R));
          limit = Math.min(limit, top + Math.max(0, acc + l - 12) * 0.62);
          if (top < 34 && corner > 1e8) corner = acc + l;
        }
      }
      if (!aim && look <= l - from) {
        const lane = P.length <= 2 || l < 20 ? 3 : 4;
        aim = { x: a.x + ux * look - uz * lane, z: a.z + uz * look + ux * lane };
      } else look -= l;
      acc += l;
    }
    const remain = Math.hypot(t.x - px, t.z - pz);
    if (!aim || remain < 26) aim = t;
    const want = Math.atan2(aim.x - px, aim.z - pz), err = wrapAngle(want - taxi.yaw);
    out.steer = clamp(-err * 2.6, -1, 1);
    let max = 44;
    max = Math.min(max, limit);
    if (remain < 95) max = Math.min(max, remain < 5 ? 0 : 3.5 + remain * 0.42);
    if (Math.abs(err) > 0.6) max = Math.min(max, 12);
    // weave round slower traffic
    for (const c of traffic.cars) {
      const dx = c.x - px, dz = c.z - pz, ah = dx * taxi.fx + dz * taxi.fz, sd = dx * -taxi.fz + dz * taxi.fx;
      if (ah > 0 && ah < 8 + v * 0.7 && Math.abs(sd) < 2.6 && remain > 20) out.steer = clamp(out.steer + (sd > 0 ? -0.5 : 0.5), -1, 1);
    }
    if (v < max) out.throttle = 1;
    else if (v > max + 3) out.brake = 1;
    if (remain < 5) {
      out.throttle = 0;
      out.brake = v > 1 && taxi.vf > 0 ? 1 : 0;
    }
    out.dash = corner > 170 && remain > 200 && Math.abs(err) < 0.1 && v > 20;
    // unstick
    this.stuck = v < 2.5 && remain > 6 && !taxi.locked ? this.stuck + dt : 0;
    if (this.stuck > 0.9) {
      this.back = 1.1;
      this.stuck = 0;
      this.flip = -(this.flip || 1);
    }
    if (showy) {
      this.rest = (this.rest ?? 1.5) - dt;
      const clear = corner > 75 && remain > 90 && Math.abs(err) < 0.08 && v > 17 && taxi.onGround && !traffic.cars.some((c) => Math.hypot(c.x - px, c.z - pz) < 45 && (c.x - px) * taxi.fx + (c.z - pz) * taxi.fz > 0);
      if (!this.act && this.rest < 0 && clear) {
        const id = SHOW[(this.nth = (this.nth ?? -1) + 1) % SHOW.length];
        this.act = { t: 0.7, list: parseDemo(trickById[id].demo) };
      }
      if (this.act) {
        const d = demoAt(this.act.list, this.act.t, dt);
        this.act.t += dt;
        if (this.act.t > 2.6 || (this.act.t > 1.2 && taxi.onGround && !taxi.balance)) {
          this.act = null;
          this.rest = 3 + Math.random() * 3;
        }
        return { ...out, throttle: 1, brake: d.brake, steer: d.steer || out.steer * 0.6, drift: d.drift, dash: d.dash, hop: d.hop };
      }
    }
    if (this.back > 0) {
      this.back -= dt;
      return { ...out, throttle: 0, brake: 1, steer: -out.steer || this.flip, dash: false };
    }
    return out;
  }
}
