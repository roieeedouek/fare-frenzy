// The player's cab: arcade handling, every trick it can do, and its visual model.
import * as THREE from 'three';
import { clamp, damp, lerp, wrapAngle } from '../core/util.js';
import * as L from '../world/layout.js';
import { buildCab, buildPerson } from './models.js';

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();

const G = 27;
const AXLE = 1.35, RAD = 1.05;
/** Seconds either side of a dash running out in which another press links on for free. */
const LINK_EARLY = 0.26, LINK_LATE = 0.22;
/** Metres of slide for each charge level, and what letting go is worth. */
export const CHARGE = [20, 50, 95], KICK = [0, 4, 8, 13], KICK_T = [0, 0.5, 0.8, 1.15];
const ease = (p) => p * 0.55 + 0.45 * p * p * (3 - 2 * p);

export class Taxi {
  constructor(world, scene) {
    this.world = world;
    this.scene = scene;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.listeners = [];
    this.riders = [];
    this.reset(0, 0, 0);
  }
  on(fn) {
    this.listeners.push(fn);
  }
  emit(type, data) {
    for (const f of this.listeners) f(type, data);
  }
  setDriver(driver) {
    if (this.model) this.scene.remove(this.model.root);
    this.driver = driver;
    this.stats = driver.stats;
    this.model = buildCab(driver.cab);
    const p = buildPerson(driver.person);
    p.group.position.set(0.42, this.model.seatY - 0.66, -0.12);
    p.pose('drive');
    this.model.body.add(p.group);
    this.driverModel = p;
    this.scene.add(this.model.root);
    this.syncModel(0.016, 0);
  }
  reset(x, z, yaw, y) {
    this.pos.set(x, y ?? this.world.ground(x, z), z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.yawRate = 0;
    this.onGround = true;
    this.airTime = 0;
    this.airDist = 0;
    this.lastG = this.pos.y;
    this.drifting = false;
    this.driftDist = 0;
    this.driftTime = 0;
    this.driftDir = 0;
    this.dashTime = 0;
    this.dashCharge = 1;
    this.dashDir = 1;
    this.dashLink = 0; // dashes in the current chain
    this.dashGap = 1;
    this.dashMiss = false;
    this.boostTime = 0;
    this.driftLevel = 0;
    this.counterT = 0;
    this.burn = 0; // tyre smoke built up against the brake
    this.flick = null; // the reverse 180
    this.balance = null; // wheelie or two-wheeler
    this.trick = null; // the spin or flip in progress
    this.tricks = []; // finished since take-off
    this.unwind = null;
    this.slam = false;
    this.wasT = false;
    this.wallT = 0;
    this.wallCool = 0;
    this.wallN = { x: 0, z: 0 };
    this.towed = false;
    this.draftT = 0;
    this.draftCool = 0;
    this.whl = 0;
    this.tlt = 0;
    this.hopCool = 0;
    this.steer = 0;
    this.pitch = 0;
    this.roll = 0;
    this.susp = 0;
    this.suspV = 0;
    this.lean = 0;
    this.squat = 0;
    this.speed = 0;
    this.vf = 0;
    this.slip = 0;
    this.inWater = false;
    this.locked = false;
    this.frenzy = false;
    this.crashCool = 0;
    this.lastSafe = { x, z, yaw };
    this.curbY = 0;
    this.spin = 0;
  }
  get fx() {
    return Math.sin(this.yaw);
  }
  get fz() {
    return Math.cos(this.yaw);
  }
  get kmh() {
    return Math.abs(this.speed) * 3.6;
  }

  step(dt, inp) {
    const { pos, vel, stats, world } = this;
    const fx = this.fx, fz = this.fz, rx = -fz, rz = fx;
    let vf = vel.x * fx + vel.z * fz;
    let vr = vel.x * rx + vel.z * rz;
    let { throttle = 0, brake = 0, steer = 0 } = inp;
    const held = !!inp.drift, press = held && !this.wasT; // the drift button doubles as the trick button
    this.wasT = held;

    // --- hot launch: spin the tyres against the brake, then let the brake go
    if (throttle > 0.5 && brake > 0.5 && this.onGround && Math.abs(vf) < 5 && !this.inWater) {
      this.burn = Math.min(1, this.burn + dt / 0.8);
      vf *= Math.exp(-12 * dt);
      throttle = brake = 0;
    } else if (this.burn > 0 && !(this.locked && throttle > 0.5)) {
      if (this.burn > 0.35 && throttle > 0.5) {
        vf = Math.max(vf, 13 + 15 * this.burn);
        this.boostTime = 0.9;
        this.squatKick = -0.3;
        this.emit('trick', { id: 'launch' });
      }
      this.burn = 0;
    }
    if (this.locked) {
      throttle = 0;
      brake = 0;
      steer = 0;
      vf *= Math.exp(-7 * dt);
      vr *= Math.exp(-7 * dt);
    }
    this.steer += (steer - this.steer) * damp(Math.abs(steer) > Math.abs(this.steer) ? 11 : 16, dt);
    for (const k of ['dashTime', 'boostTime', 'hopCool', 'crashCool', 'wallT', 'wallCool', 'draftCool']) this[k] = Math.max(0, this[k] - dt);
    if (this.dashTime <= 0) {
      this.dashCharge = Math.min(1, this.dashCharge + dt / (this.frenzy ? 0.25 : 2.1));
      this.dashGap += dt;
      if (this.dashGap > LINK_LATE) this.dashLink = 0;
    }
    const sp = Math.hypot(vel.x, vel.z);

    if (inp.dash && !this.locked) {
      const linked = this.linkOpen;
      if (linked || this.dashCharge >= 1) {
        this.dashLink = linked ? this.dashLink + 1 : 1;
        this.dashMiss = false;
        this.dashCharge = 0;
        this.dashGap = 0;
        this.squatKick = -0.12;
        if (this.onGround && brake > 0.4 && vf < 4) {
          this.dashTime = 0.55;
          this.dashDir = -1;
          vf = Math.min(vf - 9, -17);
          this.squatKick = 0.16;
          this.emit('dash', { back: true });
          this.emit('trick', { id: 'backfire' });
        } else {
          this.dashTime = 0.85;
          this.dashDir = 1;
          vf = Math.max(vf + 9, 15);
          this.emit('dash', {});
          if (linked) this.emit('trick', { id: 'chain', level: this.dashLink });
          if (!this.onGround && Math.abs(steer) > 0.3 && !this.trick && !this.slam) this.startTrick('roll', Math.sign(steer));
          else if (this.onGround && held && !this.drifting && !this.balance && Math.abs(steer) < 0.3) this.balance = { id: 'wheelie', dir: 0, t: 0, dist: 0 };
        }
      } else if (this.dashTime > LINK_EARLY) this.dashMiss = true; // mashing does not count
    }
    if (inp.hop && !this.locked) {
      const n = this.wallN;
      if (this.wallT > 0 && this.wallCool <= 0 && sp > 6 && !this.inWater) {
        // kick off the wall
        vf += 9 * (n.x * fx + n.z * fz) + 4;
        vr += 9 * (n.x * rx + n.z * rz);
        vel.y = Math.max(vel.y, 0) + 9;
        pos.y += 0.05;
        this.leave(true);
        this.wallCool = 0.45;
        this.wallT = 0;
        this.emit('trick', { id: 'wall', x: pos.x - n.x * 1.4, z: pos.z - n.z * 1.4 });
      } else if (this.onGround && this.drifting) {
        // up on two wheels
        this.balance = { id: 'tilt', dir: this.driftDir, t: 0, dist: 0 };
        this.hopCool = 0.3;
        this.endDrift(true);
        vr *= 0.35;
        this.emit('tip', {});
      } else if (this.onGround && this.hopCool <= 0) {
        vel.y = Math.max(vel.y, 0) + 10;
        pos.y += 0.05;
        this.leave(true);
        this.hopCool = 0.75;
        this.emit('hop', {});
      } else if (!this.onGround && brake > 0.4 && this.airTime > 0.12 && !this.slam) {
        this.slam = true;
        this.trick = null;
        vel.y = Math.min(vel.y, 0) - 26;
        this.emit('dive', {});
      }
    }
    this.airTricks(dt, press, held, steer, brake);

    const dash = this.dashTime > 0, bal = this.balance;
    const offroad = this.onGround && !world.lastDeck && !L.isPaved(pos.x, pos.z);
    this.offroad = offroad;
    const top = stats.top * (dash ? 1.3 : this.boostTime > 0 ? 1.24 : bal?.id === 'wheelie' ? 1.18 : this.frenzy ? 1.12 : 1) * (this.inWater ? 0.38 : offroad ? 0.84 : 1);
    if (this.flick) {
      // the cab swings round while its momentum carries straight on
      this.flick.t += dt;
      this.yawRate = (this.flick.dir * Math.PI) / 0.5;
      this.slip = 0;
      if (this.flick.t >= 0.5) {
        this.flick = null;
        this.yawRate = 0;
        this.boostTime = 0.7;
        vf *= 1.3;
        vr *= 1.3;
        this.emit('trick', { id: 'flick' });
      }
    } else if (this.onGround) {
      let a = 0;
      if (throttle > 0) a += vf < 0 ? 42 * throttle : vf < top ? stats.accel * throttle * (1 - (vf / top) ** 2 * 0.85) : 0;
      if (dash) a += 26 * this.dashDir * Math.max(0, 1 - Math.abs(vf) / top);
      if (this.boostTime > 0) a += 16 * Math.max(0, 1 - Math.abs(vf) / top);
      if (brake > 0) a -= vf > 0.8 ? 40 * brake : vf > -15 ? 17 * brake : 0;
      if (throttle === 0 && brake === 0) a -= clamp(vf * 4, -6, 6);
      if (vf > top) a -= (vf - top) * 1.4 + 2;
      if (vf < -15 && !dash) a += (-15 - vf) * 1.4 + 2;
      const probe = 1.5;
      const slope = (world.ground(pos.x + fx * probe, pos.z + fz * probe, pos.y + 0.6) - world.ground(pos.x - fx * probe, pos.z - fz * probe, pos.y + 0.6)) / (2 * probe);
      a -= clamp(slope, -0.6, 0.6) * 9;
      vf += a * dt;
      this.accelNow = a;

      // drift state
      const canDrift = held && vf > 10 && !this.locked && !bal;
      if (!this.drifting && canDrift && Math.abs(this.steer) > 0.18) {
        this.drifting = true;
        this.driftDir = Math.sign(this.steer);
        this.driftDist = 0;
        this.driftTime = 0;
        this.driftLevel = 0;
        this.counterT = 0;
        vr -= this.driftDir * vf * 0.12;
        this.emit('driftStart', {});
      }
      if (held && vf < -6 && Math.abs(steer) > 0.3 && !this.locked && !this.inWater) {
        this.flick = { t: 0, dir: Math.sign(steer) };
        this.emit('flick', {});
      }
      const slip = Math.atan2(vr, Math.max(Math.abs(vf), 0.1));
      this.slip = slip;
      if (this.drifting) {
        this.driftTime += dt;
        this.driftDist += sp * dt;
        const lv = CHARGE.filter((m) => this.driftDist > m).length;
        if (lv > this.driftLevel) {
          this.driftLevel = lv;
          this.emit('charge', { level: lv });
        }
        // holding the wheel the other way swings the slide across
        const against = this.steer * this.driftDir < -0.45;
        this.counterT = against && held ? this.counterT + dt : 0;
        if (against && slip * this.driftDir > 0.12) {
          this.driftDir = -this.driftDir;
          this.driftTime = 0;
          this.counterT = 0;
          this.emit('trick', { id: 'switch' });
        }
        if (!held && lv > 0) {
          // let go of a charged slide: the tyres bite and fling the cab forward
          vr *= 0.3;
          vf += KICK[lv];
          this.boostTime = KICK_T[lv];
          this.squatKick = -0.08 * lv;
          this.endDrift(true);
          this.emit('trick', { id: 'boost', level: lv });
        } else if (vf < 6 || (!held && Math.abs(slip) < 0.16) || this.driftTime > 9) this.endDrift(true);
      }
      const turn = lerp(2.75, 1.35, clamp(sp / 52, 0, 1)) * stats.turn;
      let want = -this.steer * turn * clamp(vf / 6.5, -1, 1);
      let grip = 9.5 * stats.grip;
      if (this.drifting) {
        // holding the slide: steering into it tightens, countersteer opens it up
        want = -(this.driftDir * 1.05 + this.steer * 1.55) * stats.turn * clamp(vf / 12, 0, 1);
        grip = held ? 1.75 : 4.2;
        if (this.counterT > 0.2) {
          want = -this.steer * 2.7 * stats.turn;
          grip = 2.6;
        } else if (Math.abs(slip) > 0.85) want *= 0.25;
      } else if (bal) {
        want = want * (bal.dir ? 0.62 : 0.5) - bal.dir * 0.1;
        bal.t += dt;
        bal.dist += sp * dt;
        if (!held || brake > 0.3 || vf < 8 || bal.t > 7 || this.inWater) this.endBalance();
      }
      if (this.inWater) grip = 3;
      this.yawRate += (want - this.yawRate) * damp(this.drifting ? 7 : 12, dt);
      const before = Math.hypot(vf, vr);
      vr *= Math.exp(-grip * dt);
      // tyres convert most of the scrubbed side speed into forward speed
      const after = Math.hypot(vf, vr);
      if (vf > 3 && throttle > 0) vf += (before - after) * (this.drifting ? 0.95 : 0.82);
    } else {
      this.yawRate += ((this.trick ? 0 : -this.steer * 0.9) - this.yawRate) * damp(this.trick ? 9 : 2.2, dt);
      this.accelNow = 0;
      if (dash) vf += 8 * this.dashDir * dt;
    }
    this.yaw = wrapAngle(this.yaw + this.yawRate * dt);
    vel.x = fx * vf + rx * vr;
    vel.z = fz * vf + rz * vr;

    // --- horizontal move with walls
    const ox = pos.x, oz = pos.z;
    pos.x = clamp(pos.x + vel.x * dt, L.BOUNDS.x0, this.free ? 9e4 : L.BOUNDS.x1);
    pos.z = clamp(pos.z + vel.z * dt, L.BOUNDS.z0, L.BOUNDS.z1);
    this.walls(dt);
    // --- vertical
    vel.y -= (this.inWater ? 11 : G) * dt;
    pos.y += vel.y * dt;
    const g = world.ground(pos.x, pos.z, Math.max(pos.y, this.onGround ? this.lastG : pos.y));
    if (g > pos.y + 1.9 && g > this.lastG + 1.5) {
      // sheer step (quay wall): treat as a wall
      pos.x = ox;
      pos.z = oz;
      const hard = Math.hypot(vel.x, vel.z);
      vel.x *= -0.3;
      vel.z *= -0.3;
      if (hard > 8) this.crash(hard);
    } else {
      let gv = (g - this.lastG) / dt;
      const lim = 0.75 * sp + 2;
      gv = clamp(gv, -lim, lim);
      if (pos.y <= g) {
        const impact = gv - vel.y;
        pos.y = g;
        if (!this.onGround) this.land(impact);
        vel.y = Math.max(vel.y, gv);
        if (vel.y > gv) vel.y = gv;
        this.onGround = true;
      } else if (this.onGround && pos.y - g < 0.3 && vel.y - gv < 2.4) {
        pos.y = g;
        vel.y = gv;
      } else if (this.onGround) {
        this.leave(false);
        if (this.drifting) this.endDrift(true);
        if (this.balance) this.endBalance();
      }
      this.lastG = g;
    }
    if (!this.onGround) {
      this.airTime += dt;
      this.airDist += Math.hypot(vel.x, vel.z) * dt;
    }
    const wet = pos.y < L.SEA - 0.55 && !this.free;
    if (wet !== this.inWater) {
      this.inWater = wet;
      this.emit(wet ? 'splash' : 'dry', { speed: sp });
    }
    this.speed = Math.hypot(vel.x, vel.z) * (vf < -0.5 ? -1 : 1);
    this.vf = vf;
    if (this.onGround && !this.inWater && L.isPaved(pos.x, pos.z)) {
      this.lastSafe.x = pos.x;
      this.lastSafe.z = pos.z;
      this.lastSafe.yaw = this.yaw;
    }
  }
  get linkOpen() {
    return this.dashLink > 0 && this.dashLink < 3 && !this.dashMiss && (this.dashTime > 0 ? this.dashTime < LINK_EARLY : this.dashGap < LINK_LATE);
  }
  leave(hopped) {
    this.onGround = false;
    this.hopped = hopped;
    this.airTime = 0;
    this.airDist = 0;
    this.tricks.length = 0;
  }
  // ---------------------------------------------------------------- air tricks
  /** Seconds until touchdown, judged from where the cab is heading. */
  airLeft() {
    const { pos, vel, world } = this;
    const fall = (g) => (vel.y + Math.sqrt(Math.max(0, vel.y * vel.y + 2 * G * Math.max(0, pos.y - g)))) / G;
    const t = fall(world.ground(pos.x, pos.z, pos.y));
    return fall(world.ground(pos.x + vel.x * t, pos.z + vel.z * t, pos.y + 1));
  }
  startTrick(id, dir) {
    this.trick = { id, dir, p: 0, rate: 1 / clamp(this.airLeft() * 0.9, 0.36, 0.62) };
    this.emit('whirl', { id });
  }
  airTricks(dt, press, held, steer, brake) {
    if (this.onGround || this.slam || this.inWater) return;
    const pick = () => (Math.abs(steer) > 0.35 ? this.startTrick('spin', Math.sign(steer)) : this.startTrick(brake > 0.4 ? 'backflip' : 'front', 1));
    if (!this.trick) {
      if (press) pick();
      return;
    }
    const q = this.trick;
    // hurry a little when the ground is coming up: close calls go the player's way
    q.rate = clamp(Math.max(q.rate, (1 - q.p) / Math.max(this.airLeft(), 0.02)), 0, 1 / 0.34);
    q.p += q.rate * dt;
    if (q.p < 1) return;
    this.trick = null;
    this.tricks.push(q.id);
    this.emit('trick', { id: q.id, air: true });
    if (held && q.id !== 'roll' && this.airLeft() > 0.4) pick(); // keep holding, keep turning
  }
  endBalance() {
    const { id, dist } = this.balance;
    this.balance = null;
    if (dist > 12) this.emit('trick', { id, dist });
  }
  /** Traffic reports a car in front; tucking in behind it builds a slipstream. */
  tow(x, z, yaw, v) {
    const dx = x - this.pos.x, dz = z - this.pos.z, ahead = dx * this.fx + dz * this.fz, side = dx * -this.fz + dz * this.fx;
    if (this.onGround && this.vf > 13 && v > 6 && ahead > 4 && ahead < 20 && Math.abs(side) < 1.9 && Math.cos(yaw - this.yaw) > 0.9) this.towed = true;
  }
  draft(dt) {
    this.draftT = this.towed && this.draftCool <= 0 ? this.draftT + dt : Math.max(0, this.draftT - dt * 2);
    this.towed = false;
    if (this.draftT < 0.8) return;
    this.draftT = 0;
    this.draftCool = 4;
    this.dashCharge = 1;
    this.boostTime = Math.max(this.boostTime, 1.1);
    this.vel.x += this.fx * 5;
    this.vel.z += this.fz * 5;
    this.emit('trick', { id: 'draft' });
  }
  endDrift(ok) {
    if (!this.drifting) return;
    this.drifting = false;
    this.emit('driftEnd', { dist: this.driftDist, time: this.driftTime, ok });
    this.driftLevel = 0;
  }
  land(impact) {
    this.suspV -= clamp(impact, 0, 22) * 0.2;
    const q = this.trick, slam = this.slam;
    let bail = false;
    if (q) {
      if (q.p > 0.76) {
        this.tricks.push(q.id);
        this.emit('trick', { id: q.id, air: true });
      } else bail = true;
      this.unwind = { id: q.id, dir: q.dir, a: ease(q.p) * Math.PI * 2, k: bail ? 5 : 16 };
      this.trick = null;
    }
    this.slam = false;
    if (bail) {
      this.vel.x *= 0.55;
      this.vel.z *= 0.55;
      this.boostTime = this.dashTime = 0;
      this.emit('bail', { id: q.id });
    }
    if (this.airTime > 0.25 || this.tricks.length) this.emit('land', { air: this.airTime, dist: this.airDist, impact, hop: this.hopped, tricks: bail ? [] : this.tricks.slice(), bail });
    if (slam) {
      this.vel.x *= 0.8;
      this.vel.z *= 0.8;
      this.emit('trick', { id: 'slam' });
    }
    this.tricks.length = 0;
    this.airTime = 0;
    this.airDist = 0;
    this.hopped = false;
  }
  crash(force) {
    if (this.crashCool > 0) return;
    this.crashCool = 0.35;
    if (this.drifting) this.endDrift(false);
    this.balance = null;
    this.dashTime = this.boostTime = 0;
    this.emit('crash', { force });
  }
  walls(dt) {
    const { pos, vel, world } = this;
    const out = this._out || (this._out = { x: 0, z: 0 });
    const c = this._c || (this._c = { x: 0, z: 0 });
    for (const s of [1, -1]) {
      const sx = this.fx * AXLE * s, sz = this.fz * AXLE * s;
      c.x = pos.x + sx;
      c.z = pos.z + sz;
      if (!world.collide(c, RAD, pos.y, out)) continue;
      pos.x = c.x - sx;
      pos.z = c.z - sz;
      this.wallT = 0.22;
      this.wallN.x = out.x;
      this.wallN.z = out.z;
      const vn = vel.x * out.x + vel.z * out.z;
      if (vn < 0) {
        const total = Math.hypot(vel.x, vel.z);
        vel.x -= out.x * vn * 1.18;
        vel.z -= out.z * vn * 1.18;
        const head = -vn / (total || 1);
        // glancing blows slide along the wall and nudge the nose parallel to it
        const tx = -out.z, tz = out.x;
        const sgn = vel.x * tx + vel.z * tz >= 0 ? 1 : -1;
        const want = Math.atan2(tx * sgn, tz * sgn);
        if (head < 0.75 && total > 5) this.yaw = wrapAngle(this.yaw + wrapAngle(want - this.yaw) * damp(9, dt) * (this.vf < 0 ? 0 : 1));
        if (-vn > 9) this.crash(-vn);
        else if (total > 12) this.emit('scrape', { x: c.x - out.x, z: c.z - out.z });
      }
    }
  }

  /** Update the model from the physics state. */
  syncModel(dt, time) {
    const { model, pos, world } = this;
    if (!model) return;
    const { root, body, wheels: W } = model;
    const fx = this.fx, fz = this.fz, rx = -fz, rz = fx;
    let pitch, roll;
    if (this.onGround) {
      const y = pos.y + 0.8;
      const hf = world.ground(pos.x + fx * 1.5, pos.z + fz * 1.5, y), hb = world.ground(pos.x - fx * 1.5, pos.z - fz * 1.5, y);
      const hr = world.ground(pos.x + rx * 0.9, pos.z + rz * 0.9, y), hl = world.ground(pos.x - rx * 0.9, pos.z - rz * 0.9, y);
      pitch = -Math.atan2(clamp(hf - hb, -1.6, 1.6), 3);
      roll = Math.atan2(clamp(hl - hr, -0.9, 0.9), 1.8);
    } else {
      pitch = clamp(-this.vel.y / Math.max(12, Math.abs(this.speed)), -0.5, 0.45);
      roll = this.roll * 0.98 + this.steer * 0.004;
    }
    this.pitch += (pitch - this.pitch) * damp(this.onGround ? 16 : 5, dt);
    this.roll += (roll - this.roll) * damp(12, dt);
    const paved = !this.offroad && L.isRoad(pos.x, pos.z);
    this.curbY += ((paved || world.lastDeck ? 0 : 0.12) - this.curbY) * damp(14, dt);
    root.position.set(pos.x, pos.y + this.curbY, pos.z);
    root.quaternion.setFromEuler(_e.set(this.pitch, this.yaw, this.roll, 'YXZ'));
    // tricks turn the model only; the driving underneath stays simple
    const turn = (px, py, pz, ax, ay, az, a) => {
      if (Math.abs(a) < 1e-4) return;
      _v.set(px, py, pz).applyQuaternion(root.quaternion);
      root.position.add(_v);
      root.quaternion.multiply(_q.setFromAxisAngle(_v.set(ax, ay, az), a));
      root.position.sub(_v.set(px, py, pz).applyQuaternion(root.quaternion));
    };
    const spin = (id, dir, a) => turn(0, 0.8, 0, id === 'front' || id === 'backflip' ? 1 : 0, id === 'spin' ? 1 : 0, id === 'roll' ? 1 : 0, id === 'backflip' || id === 'spin' ? -a * dir : a * dir);
    if (this.trick) spin(this.trick.id, this.trick.dir, ease(this.trick.p) * Math.PI * 2);
    else if (this.unwind) {
      const u = this.unwind;
      u.a += (Math.PI * 2 - u.a) * damp(u.k, dt);
      if (u.a > Math.PI * 2 - 0.02) this.unwind = null;
      else spin(u.id, u.dir, u.a);
    }
    const bal = this.balance;
    this.whl += ((bal?.id === 'wheelie' ? 0.46 + 0.05 * Math.sin(time * 7) : 0) - this.whl) * damp(bal ? 9 : 13, dt);
    this.tlt += ((bal?.id === 'tilt' ? bal.dir * (0.68 + 0.05 * Math.sin(time * 6)) : 0) - this.tlt) * damp(bal ? 8 : 12, dt);
    turn(0, 0.35, -1.35, 1, 0, 0, -this.whl);
    turn(this.tlt > 0 ? 0.9 : -0.9, 0.05, 0, 0, 0, 1, -this.tlt);
    // body on springs
    this.suspV += (-this.susp * 190 - this.suspV * 13) * dt;
    this.susp = clamp(this.susp + this.suspV * dt, -0.2, 0.22);
    const lat = clamp((this.yawRate * this.speed) / 60, -1, 1);
    this.lean += (lat * 0.13 - this.lean) * damp(8, dt);
    this.squat += (clamp(-(this.accelNow || 0) / 40, -1, 1) * 0.055 + (this.squatKick || 0) - this.squat) * damp(8, dt);
    this.squatKick = (this.squatKick || 0) * Math.exp(-5 * dt);
    const shake = this.offroad && this.onGround ? Math.sin(time * 60) * 0.012 * clamp(Math.abs(this.speed) / 20, 0, 1) : 0;
    body.position.y = this.susp + shake;
    body.rotation.set(this.squat, 0, this.lean);
    this.spin += (this.vf * dt) / model.wheelR;
    this.burnSpin = (this.burnSpin || 0) + this.burn * 60 * dt;
    for (const w of W) {
      w.spin.rotation.x = this.spin + (w.front ? 0 : this.burnSpin);
      if (w.front) w.steer.rotation.y = -(this.drifting ? -this.driftDir * 0.35 : this.steer * 0.45);
      w.steer.position.y = w.y + (this.onGround ? 0 : -0.1);
    }
    model.tail.material.color.setHex(this.braking ? 0xff3020 : 0x8c1010);
    this.driverModel?.pose('drive', this.steer * 1.6);
    if (this.driverModel) this.driverModel.head.rotation.y = -this.steer * 0.4;
  }
}
