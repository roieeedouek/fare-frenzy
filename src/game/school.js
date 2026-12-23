// Stunt school: the instructor shows a trick, then you do it.
import * as THREE from 'three';
import { store, wrapAngle } from '../core/util.js';
import { ARENA_Y, OX, SCHOOL_K } from './challenges.js';
import { TRICKS, NEED, parseDemo, demoAt, demoLength } from './tricks.js';
import { trafficTypes, carMaterials } from '../entities/models.js';

export class School {
  constructor(g) {
    this.g = g;
    this.ox = OX(SCHOOL_K);
    this.running = false;
    this.done = store.get('school', {});
    // the slipstream lesson needs someone to follow
    const t = trafficTypes().van || Object.values(trafficTypes())[0];
    this.pace = new THREE.Group();
    this.pace.add(new THREE.Mesh(t.paint, carMaterials.traffic.clone()), new THREE.Mesh(t.trim, carMaterials.trafficTrim));
    this.pace.children[0].material.color.set('#19c3b2');
    this.pace.children.forEach((m) => (m.castShadow = true));
    this.pace.visible = false;
    g.scene.add(this.pace);
  }
  start(k) {
    this.k = k;
    this.T = TRICKS[k];
    this.demo = parseDemo(this.T.demo);
    this.running = true;
    this.count = 0;
    this.seen = [];
    this.gap = 0;
    this.wait = 0;
    this.pace.visible = this.T.id === 'draft';
    this.watch();
  }
  /** Let the instructor drive. */
  watch() {
    this.showing = this.demo.length > 0;
    this.t = -0.7;
    this.spawn();
    if (this.showing) this.end = demoLength(this.demo);
  }
  spawn() {
    const { taxi } = this.g, [x, z, yaw, v] = this.T.at;
    taxi.reset(this.ox + x, z, yaw, ARENA_Y);
    taxi.free = true;
    taxi.vel.set(Math.sin(yaw) * v, 0, Math.cos(yaw) * v);
    this.paceT = 0;
    this.g.snapCamera?.();
  }
  clear() {
    this.running = false;
    this.pace.visible = false;
  }
  /** Who is driving this frame? */
  control(mine, dt) {
    if (!this.showing) return mine;
    if (this.t > 0.2 && (mine.hop || mine.dash)) {
      this.yourTurn();
      return {};
    }
    this.ctl = this.t < 0 ? {} : demoAt(this.demo, this.t, dt);
    this.t += dt;
    if (this.t > this.end) this.yourTurn();
    return this.ctl;
  }
  yourTurn() {
    this.showing = false;
    this.spawn();
    this.g.hud.pop('YOUR TURN!', '#39e36b');
    this.g.audio.beep(true);
  }
  event(type, d) {
    if (!this.running || this.showing || this.wait > 0) return;
    const { hud, audio } = this.g;
    if (type === 'bail') hud.pop('WIPEOUT! TRICK EARLIER', '#ff8a1f');
    if (this.T.id === 'medley') {
      if (type === 'crash' || type === 'bail') this.seen.length = 0;
      const add = type === 'land' ? d.tricks : type === 'trick' && !d.air ? [d.id] : [];
      for (const id of add) {
        this.gap = 7;
        if (!this.seen.includes(id)) this.seen.push(id);
      }
      this.count = this.seen.length;
      if (add.length) audio.coin(this.count * 2);
      if (this.count >= 5) this.pass();
      return;
    }
    // air tricks only count once all four wheels are down
    const hit = type === 'land' ? d.tricks.includes(this.T.id) : type === 'trick' && !d.air && d.id === this.T.id;
    if (!hit) return;
    this.count++;
    audio.coin(this.count * 3);
    if (this.count >= NEED) this.pass();
    else hud.pop(['NICE! ONCE MORE', 'THAT IS IT! AGAIN'][(Math.random() * 2) | 0], '#ffe52e');
  }
  get need() {
    return this.T.id === 'medley' ? 5 : NEED;
  }
  pass() {
    const { hud, audio, fx, taxi } = this.g;
    this.wait = 1.9;
    this.done[this.T.id] = true;
    store.set('school', this.done);
    hud.pop(this.k === TRICKS.length - 1 ? 'GRADUATED!' : 'LESSON LEARNED!', '#ff2fa8', true);
    audio.fanfare();
    fx.burst(taxi.pos.x, taxi.pos.y + 2, taxi.pos.z, 60, ['#ffe52e', '#39e36b', '#ff5dae', '#19b5fe', '#ffffff'], 9, 0.34);
  }
  update(dt, input) {
    if (!this.running) return;
    const { taxi, fx, audio } = this.g;
    if (this.wait > 0 && (this.wait -= dt) <= 0) {
      if (this.k === TRICKS.length - 1) return this.g.schoolOver();
      this.start(this.k + 1);
      this.g.lessonStarted();
      return;
    }
    if (input?.hit('frenzy') && this.wait <= 0 && this.demo.length) this.watch();
    if (this.T.id === 'medley' && this.gap > 0 && (this.gap -= dt) <= 0) this.count = this.seen.length = 0;
    if (taxi.pos.y < 0) {
      fx.splash(taxi.pos.x, taxi.pos.z, 1.4);
      audio.splash();
      this.showing ? this.watch() : this.spawn();
    }
    if (this.pace.visible) this.drivePace(dt);
    this.g.hud.lesson(this);
  }
  /** The pace car laps the yard. */
  drivePace(dt) {
    const { taxi } = this.g, R = 36, H = 100, V = 16, lap = 4 * H + 2 * Math.PI * R;
    this.paceT = (this.paceT || 0) + dt;
    let s = (this.paceT * V + 18) % lap, x, z, yaw;
    // up the right side, round the top, down the left, round the bottom
    if (s < 2 * H) [x, z, yaw] = [40, s - H, 0];
    else if ((s -= 2 * H) < Math.PI * R) [x, z, yaw] = [40 - R + R * Math.cos(s / R), H + R * Math.sin(s / R), -s / R];
    else if ((s -= Math.PI * R) < 2 * H) [x, z, yaw] = [40 - 2 * R, H - s, Math.PI];
    else [x, z, yaw] = [40 - R - R * Math.cos((s -= 2 * H) / R), -H - R * Math.sin(s / R), Math.PI - s / R];
    x += this.ox;
    this.pace.position.set(x, ARENA_Y, z);
    this.pace.rotation.y = yaw = wrapAngle(yaw);
    taxi.tow(x, z, yaw, V);
    // solid enough to nudge
    const dx = taxi.pos.x - x, dz = taxi.pos.z - z, d = Math.hypot(dx, dz);
    if (d < 2.6 && taxi.pos.y < ARENA_Y + 1.6) {
      taxi.pos.x += (dx / (d || 1)) * (2.6 - d);
      taxi.pos.z += (dz / (d || 1)) * (2.6 - d);
      taxi.vel.multiplyScalar(Math.exp(-6 * dt));
    }
  }
}
