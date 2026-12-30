// Wires everything together: scene, loop, cameras and screen flow.
import * as THREE from 'three';
import { Builder } from './world/builder.js';
import { World } from './world/physics.js';
import { makeMaterials } from './world/textures.js';
import { steadyRendering } from './world/surface.js';
import { buildCity } from './world/city.js';
import { Props } from './world/props.js';
import { Sky, buildBackdrop } from './world/sky.js';
import * as L from './world/layout.js';
import { lampGlow, initCarMaterials, carMaterials, buildPerson, riderSpec } from './entities/models.js';
import { Taxi } from './entities/taxi.js';
import { Traffic } from './entities/traffic.js';
import { Peds } from './entities/peds.js';
import { Customers } from './entities/customers.js';
import { Session } from './game/session.js';
import { Trials, buildArenas, SCHOOL_K } from './game/challenges.js';
import { School } from './game/school.js';
import { TRICKS, GLOW, PAINT, paintOf, trickById, parseDemo, demoAt } from './game/tricks.js';
import { Autopilot } from './game/autopilot.js';
import { DRIVERS } from './game/drivers.js';
import { Fx } from './core/fx.js';
import { Audio } from './core/audio.js';
import { SONGS } from './core/music.js';
import { Input } from './core/input.js';
import { Post } from './core/post.js';
import { Hud } from './ui/hud.js';
import { Menus } from './ui/menus.js';
import { clamp, damp, lerp, makeRng, store, wrapAngle } from './core/util.js';

const STEP = 1 / 120;
/** States in which somebody is at the wheel. */
const LIVE = { play: 1, trial: 1, school: 1 };
const QUALITY = ['Auto', 'High', 'Low'];

export class App {
  constructor(canvas) {
    this.canvas = canvas;
    steadyRendering();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      // no alpha on the page itself: the scene keeps distances there, not transparency
      context: canvas.getContext('webgl2', { alpha: false, antialias: false, depth: true, stencil: false, powerPreference: 'high-performance' }),
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.5, 2600);
    this.time = 0;
    this.acc = 0;
    this.state = 'boot';
    this.quality = store.get('quality', 0);
    this.driverIndex = store.get('driver', 0);
    this.camMode = 0;
    this.shake = 0;
    this.fps = 60;
    this.pr = Math.min(devicePixelRatio || 1, 1.75);
  }

  async init(step) {
    const { scene } = this;
    await step(0.08, 'Mixing paint');
    this.mats = makeMaterials();
    await step(0.25, 'Pouring asphalt');
    this.world = new World();
    this.props = new Props(this.world);
    const b = new Builder();
    const ctx = buildCity(b, this.world, this.props);
    await step(0.45, 'Raising the hills');
    buildBackdrop(b, this.props);
    buildArenas(ctx);
    await step(0.55, 'Planting palms');
    const ground = new Set(['road', 'cross', 'zebra', 'pave', 'grass', 'sand', 'floor', 'rainbow']);
    this.cityMeshes = [];
    for (const { mat, geometry } of b.geometries()) {
      const m = new THREE.Mesh(geometry, this.mats[mat]);
      m.receiveShadow = mat !== 'glow';
      m.castShadow = !ground.has(mat) && mat !== 'glow';
      m.matrixAutoUpdate = false;
      scene.add(m);
      this.cityMeshes.push(m);
    }
    this.props.build(scene);
    await step(0.7, 'Filling the bay');
    this.sky = new Sky(scene, this.mats);
    this.sky.addFerris(ctx.ferris);
    this.sky.setTime(0.12);
    // reflections for car paint come from the sky itself
    const envScene = new THREE.Scene();
    const dome = this.sky.dome.clone();
    dome.scale.setScalar(0.05);
    envScene.add(dome);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 24).rotateX(-Math.PI / 2).translate(0, -4, 0), new THREE.MeshBasicMaterial({ color: 0x6d6f7a }));
    envScene.add(floor);
    const pm = new THREE.PMREMGenerator(this.renderer);
    const env = pm.fromScene(envScene, 0, 0.1, 200).texture;
    initCarMaterials(this.mats, env);
    await step(0.8, 'Waxing the cabs');

    this.audio = new Audio();
    this.input = new Input();
    this.fx = new Fx(scene);
    this.taxi = new Taxi(this.world, scene);
    this.taxi.setDriver(DRIVERS[this.driverIndex]);
    this.traffic = new Traffic(scene, this.world);
    this.peds = new Peds(scene, this.world);
    this.customers = new Customers(scene, this.world);
    this.hudRoot = document.getElementById('hud');
    this.hud = new Hud(this.hudRoot);
    this.menus = new Menus(document.getElementById('menu'), this);
    this.session = new Session(this);
    this.trials = new Trials(this);
    this.school = new School(this);
    this.tricks = { parseDemo, demoAt, trickById }; // for the tests
    this.book = store.get('book', {});
    this.pilot = new Autopilot(this);
    this.onOver = (S) => this.gameOver(S);
    this.onTrialOver = (T) => this.trialOver(T);
    this.snapCamera = () => (this.camSnap = true);
    this.makeRider = (r) => buildPerson(riderSpec(r, makeRng((Math.random() * 1e9) | 0)));
    this.landmarks = L.LANDMARKS;
    this.wire();
    this.makeArrow();
    this.post = new Post(this.renderer, scene, this.camera);
    this.applyQuality();
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => document.hidden && LIVE[this.state] && this.pauseMenu());
    this.setupTouch();
    const wake = () => {
      this.audio.start();
      if (this.state === 'title') this.audio.playTrack(0);
    };
    addEventListener('pointerdown', wake, { once: true });
    addEventListener('keydown', wake, { once: true });
    await step(0.92, 'Revving');
    this.toTitle();
    this.update(1 / 60);
    this.renderer.compile(scene, this.camera);
    this.render(1 / 60);
    await step(1);
    this.lastT = performance.now();
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  // --------------------------------------------------------------- events
  wire() {
    const { taxi, fx, audio, traffic, props, peds } = this;
    const both = (t, d) => {
      this.session.event(t, d);
      this.trials.event(t, d);
      this.school.event(t, d);
    };
    taxi.on((t, d) => {
      const p = taxi.pos;
      if (t === 'dash') {
        audio.dash();
        this.fovKick = 1;
        for (let i = 0; i < 12; i++) fx.smoke(p.x - taxi.fx * 2.4, p.y + 0.3, p.z - taxi.fz * 2.4, -taxi.vel.x, -taxi.vel.z, i % 2 ? '#ffe9a8' : '#ffffff', 0.8);
      } else if (t === 'trick') this.didTrick(d);
      else if (t === 'charge') {
        audio.charge(d.level);
        for (const s of [-1, 1]) fx.sparks(p.x - taxi.fx * 1.6 - taxi.fz * s * 0.9, p.y + 0.15, p.z - taxi.fz * 1.6 + taxi.fx * s * 0.9, 9, GLOW[d.level], 6);
      } else if (t === 'dive' || t === 'flick') audio.whoosh();
      else if (t === 'bail') {
        audio.wipeout();
        this.shake = Math.max(this.shake, 0.6);
        fx.sparks(p.x, p.y + 0.3, p.z, 26);
        for (let i = 0; i < 12; i++) fx.smoke(p.x + (Math.random() - 0.5) * 3, p.y + 0.2, p.z + (Math.random() - 0.5) * 3, taxi.vel.x * 0.5, taxi.vel.z * 0.5, '#8d8a96', 1.2);
      } else if (t === 'hop' || t === 'tip') {
        audio.hop();
        for (let i = 0; i < 8; i++) fx.smoke(p.x + (Math.random() - 0.5) * 2, p.y + 0.1, p.z + (Math.random() - 0.5) * 3, 0, 0);
      } else if (t === 'land') {
        audio.thud(clamp(d.impact / 14, 0.25, 1));
        this.shake = Math.max(this.shake, clamp(d.impact / 26, 0, 0.7));
        if (d.tricks.length) {
          const c = paintOf(d.tricks[d.tricks.length - 1]);
          this.splat(5 + d.tricks.length * 1.5, c);
          fx.burst(p.x, p.y + 0.4, p.z, 14, [c, c, '#ffffff'], 6, 0.3);
        }
        if (d.impact > 7) {
          fx.sparks(p.x, p.y + 0.2, p.z, 16);
          for (let i = 0; i < 10; i++) fx.smoke(p.x + (Math.random() - 0.5) * 2.4, p.y + 0.1, p.z + (Math.random() - 0.5) * 3, taxi.vel.x * 0.4, taxi.vel.z * 0.4, taxi.offroad ? '#d8c39a' : '#ffffff');
        }
      } else if (t === 'crash') {
        audio.crash(clamp(d.force / 24, 0.35, 1));
        this.shake = clamp(d.force / 24, 0.25, 1);
        fx.sparks(p.x + taxi.fx * 2.2, p.y + 0.7, p.z + taxi.fz * 2.2, 22);
      } else if (t === 'scrape') {
        if (Math.random() < 0.35) fx.sparks(d.x, p.y + 0.6, d.z, 2);
      } else if (t === 'splash') {
        audio.splash();
        fx.splash(p.x, p.z, clamp(d.speed / 18, 0.4, 1.5));
      }
      both(t, d);
    });
    traffic.on((t, d) => {
      if (t === 'honk') return audio.honk(Math.hypot(d.x - taxi.pos.x, d.z - taxi.pos.z));
      if (t === 'bump') {
        audio.crash(clamp(d.force / 26, 0.25, 1));
        this.shake = Math.max(this.shake, clamp(d.force / 30, 0.1, 0.8));
        fx.sparks(d.x, d.car.y + 0.7, d.z, 16);
        if (d.force > 12) fx.burst(d.x, d.car.y + 1, d.z, 9, [d.car.color, '#dddddd', '#333333'], 7, 0.3);
      }
      if (t === 'stomp') audio.thud(1);
      both(t, d);
    });
    props.viewer = taxi.pos;
    props.onBreak = (p) => {
      audio.smash();
      if (p.type === 'hydrant') this.geyser = { x: p.home.x, y: p.home.y, z: p.home.z, t: 6 };
      const col = { palm: ['#46b83f', '#a67747'], tree: ['#58b43c', '#74cc48'], blossom: ['#ff9fc6', '#ffc1da'], pine: ['#2f8a4a'], boxes: ['#c99a5e'], cafe: ['#ffffff', p.tint], news: ['#ffffff'], mailbox: ['#ffffff', '#2360c4'] }[p.type] || ['#dddddd', '#ffd76b'];
      fx.burst(p.home.x, p.home.y + 1, p.home.z, 10, col, 6, 0.28);
    };
    peds.onDive = () => Math.random() < 0.3 && audio.babble(260 + Math.random() * 120, 2, 2);
  }

  /** Paint on the road under the cab. */
  splat(size, color) {
    const { taxi } = this, { pos } = taxi, g = (x, z) => this.world.ground(pos.x + x, pos.z + z, pos.y + 0.8);
    if (taxi.inWater) return;
    this.fx.splat(pos.x, pos.y + (taxi.curbY || 0), pos.z, -Math.atan2(g(0, 1.5) - g(0, -1.5), 3), 0, Math.atan2(g(1.5, 0) - g(-1.5, 0), 3), size, color);
  }
  /** Sound, paint and the record book for one finished trick. */
  didTrick(d) {
    const { taxi, fx, audio } = this, p = taxi.pos, c = paintOf(d.id);
    const back = (n, col, k = 1) => {
      for (let i = 0; i < n; i++) fx.spawn(p.x - taxi.fx * 2.4, p.y + 0.5, p.z - taxi.fz * 2.4, taxi.vel.x * 0.5 + (Math.random() - 0.5) * 7, 1 + Math.random() * 4, taxi.vel.z * 0.5 + (Math.random() - 0.5) * 7, 0.4 * k, 0.5, col[i % col.length], { grav: 8 });
    };
    if (d.air) {
      audio.twang(taxi.tricks.length - 1);
      fx.burst(p.x, p.y + 0.8, p.z, 10, [c, '#ffffff'], 5, 0.26);
      if (LIVE[this.state]) this.hud.flash(taxi.tricks.map((id) => trickById[id].name));
    } else if (d.id === 'slam') {
      audio.slam();
      this.shake = 0.95;
      this.splat(13, c);
      const n = this.traffic.enabled ? this.traffic.shock(p.x, p.z) : 0;
      if (n && this.session.running) this.session.stunt(n > 1 ? `${n} CARS TOSSED` : 'CAR TOSSED', 6 * n, 0.05 * n);
      this.world.propsNear(p.x, p.z, 7, (q) => {
        if (!q.state) this.props.smash(q, (q.x - p.x) * 2.4, (q.z - p.z) * 2.4);
      });
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * 6.283;
        fx.spawn(p.x + Math.cos(a) * 2, p.y + 0.4, p.z + Math.sin(a) * 2, Math.cos(a) * 17, 1.5, Math.sin(a) * 17, 0.9, 0.55, i % 2 ? c : '#ffffff', { grow: 1.6, drag: 3, puff: 1, alpha: 0.9 });
      }
    } else if (d.id === 'boost') {
      audio.dash();
      back(16 + d.level * 6, [GLOW[d.level], '#ffffff'], 1 + d.level * 0.2);
      this.splat(3.5 + d.level * 1.4, GLOW[d.level]);
    } else if (d.id === 'launch' || d.id === 'flick') {
      audio.dash();
      back(18, [c, '#ffffff']);
      this.splat(5.5, c);
    } else if (d.id === 'wall') {
      audio.thud(0.7);
      audio.hop();
      fx.burst(d.x, p.y + 0.6, d.z, 18, [c, '#ffffff'], 7, 0.3);
    } else if (d.id === 'draft') {
      audio.whoosh();
      audio.dash();
      back(14, [c, '#ffffff']);
    } else audio.twang(1);
    if (!LIVE[this.state] || (this.state === 'school' && this.school.showing)) return;
    if (!this.book[d.id] && this.state === 'play') this.hud.pop('NEW TRICK IN THE BOOK!', '#19e3ff');
    this.book[d.id] = (this.book[d.id] || 0) + 1;
    this.bookDirty = true;
  }
  saveBook() {
    if (this.bookDirty) store.set('book', this.book);
    this.bookDirty = false;
  }

  makeArrow() {
    const s = new THREE.Shape();
    for (const [i, p] of [[0, 1.5], [1.05, 0.25], [0.45, 0.25], [0.45, -1.3], [-0.45, -1.3], [-0.45, 0.25], [-1.05, 0.25]].entries()) i ? s.lineTo(...p) : s.moveTo(...p);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelSize: 0.09, bevelThickness: 0.09, bevelSegments: 3 }).translate(0, 0, -0.15).rotateX(-Math.PI / 2);
    this.arrowScene = new THREE.Scene();
    this.arrowMat = new THREE.MeshStandardMaterial({ color: 0x39e36b, roughness: 0.35, metalness: 0.1 });
    const out = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x17130d, side: THREE.BackSide }));
    out.scale.set(1.17, 1.6, 1.13);
    this.arrow = new THREE.Group();
    this.arrow.add(new THREE.Mesh(g, this.arrowMat), out);
    this.arrowScene.add(this.arrow, new THREE.HemisphereLight(0xffffff, 0x669966, 2.6));
    const d = new THREE.DirectionalLight(0xffffff, 2.4);
    d.position.set(-2, 5, 3);
    this.arrowScene.add(d);
    this.arrowCam = new THREE.PerspectiveCamera(34, 1.3, 0.1, 30);
    this.arrowCam.position.set(0, 3.3, 5.6);
    this.arrowCam.lookAt(0, 0, 0);
  }

  // ----------------------------------------------------------------- screens
  toTitle() {
    this.session.abort();
    this.trials.clear();
    this.school.clear();
    this.saveBook();
    this.fx.wash();
    this.state = 'title';
    this.taxi.free = false;
    this.hud.show(false);
    document.getElementById('touch').hidden = true;
    this.audio.quiet = true;
    this.audio.duck(false);
    if (this.audio.ctx) this.audio.playTrack(0);
    this.startAt();
    this.traffic.enabled = true;
    this.peds.setVisible(true);
    this.traffic.clear();
    this.props.reset();
    this.time = 0;
    this.session.start('cruise');
    this.shot = null;
    this.camSnap = true;
    this.menus.title();
  }
  pickMode(id) {
    this.pendingMode = id;
    this.state = 'driver';
    this.audio.prepare(this.audio.track + 1);
    this.session.abort();
    // turntable on the boardwalk
    this.taxi.reset(L.BEACH_EDGE + 7, L.rowZ[3] + 6, 0.6);
    this.taxi.syncModel(1, 0);
    this.menus.driver(this.driverIndex);
  }
  previewDriver(i) {
    this.driverIndex = +i;
    store.set('driver', this.driverIndex);
    const { x, z } = this.taxi.pos;
    this.taxi.setDriver(DRIVERS[this.driverIndex]);
    this.taxi.reset(x, z, 0.6);
    this.taxi.syncModel(1, 0);
    this.audio.quiet = false;
    this.audio.babble(DRIVERS[i].voice, 4);
    this.audio.quiet = true;
    this.menus.driver(this.driverIndex);
    const n = this.menus.items.findIndex((b) => b.dataset.cur !== undefined);
    this.menus.select(n, true);
  }
  confirmDriver() {
    this.play(this.pendingMode);
  }
  startAt() {
    this.taxi.reset(L.colX[4] + 30, L.rowZ[7] + 2.4, Math.PI / 2);
  }
  play(mode) {
    this.lastPlay = () => this.play(mode);
    this.menus.hide();
    this.trials.clear();
    this.session.abort();
    this.school.clear();
    this.fx.wash();
    this.props.reset();
    this.traffic.enabled = true;
    this.peds.setVisible(true);
    this.traffic.clear();
    this.time = 0;
    this.taxi.free = false;
    this.startAt();
    this.taxi.locked = true;
    this.session.start(mode);
    this.state = 'play';
    this.countT = 2.4;
    this.hud.shown = 0;
    this.hud.show(true);
    this.beginRun();
  }
  beginRun() {
    this.input.flush();
    this.camSnap = true;
    this.audio.quiet = false;
    this.audio.rate(1);
    this.audio.duck(false);
    this.audio.playTrack(this.audio.track + 1);
    if (this.audio.ctx) this.hud.song(SONGS[this.audio.track + 1].name);
    document.getElementById('touch').hidden = !this.isTouch;
  }
  schoolMenu() {
    this.trialsMenu();
    this.trialView = SCHOOL_K;
    this.menus.school();
  }
  startLesson(k) {
    this.lastPlay = () => this.startLesson(k);
    this.startTrial(+k, true);
  }
  lessonStarted() {
    const k = this.school.k;
    this.lastPlay = () => this.startLesson(k);
  }
  schoolOver() {
    this.audio.fanfare();
    this.schoolMenu();
  }
  trialsMenu() {
    this.school.clear();
    this.saveBook();
    this.fx.wash();
    this.session.abort();
    this.trials.clear();
    this.hud.show(false);
    document.getElementById('touch').hidden = true;
    this.taxi.free = true;
    this.trialView = 0;
    this.state = 'trials';
    this.tv = undefined;
    this.audio.quiet = true;
    this.audio.duck(false);
    this.menus.trials();
  }
  startTrial(k, lesson = false) {
    k = +k;
    if (!lesson) this.lastPlay = () => this.startTrial(k);
    this.menus.hide();
    this.trials.clear();
    this.school.clear();
    this.fx.wash();
    this.session.abort();
    this.traffic.clear();
    this.traffic.enabled = false;
    this.peds.setVisible(false);
    this.countT = 0;
    this.state = lesson ? 'school' : 'trial';
    this.hud.show(true, true);
    if (lesson) this.school.start(k);
    else this.trials.start(k);
    this.taxi.locked = false;
    this.beginRun();
  }
  gameOver(S) {
    this.saveBook();
    this.state = 'over';
    this.audio.quiet = false;
    this.audio.fanfare();
    this.audio.duck(true);
    this.hud.show(false);
    document.getElementById('touch').hidden = true;
    this.taxi.locked = true;
    this.input.flush();
    this.menus.over(S);
    this.audio.quiet = true;
  }
  trialOver(T) {
    this.state = 'over';
    this.taxi.locked = true;
    T.ok ? this.audio.fanfare() : this.audio.fail();
    this.hud.show(false);
    document.getElementById('touch').hidden = true;
    this.input.flush();
    this.audio.quiet = true;
    this.menus.trialOver(T);
  }
  pauseMenu() {
    if (LIVE[this.state]) this.resumeTo = this.state;
    this.saveBook();
    this.state = 'pause';
    this.audio.engine(0, 0, { on: false });
    this.audio.quiet = true;
    this.audio.duck(true);
    this.hudRoot.hidden = true;
    this.menus.pause(this.resumeTo);
  }
  resume() {
    this.menus.hide();
    this.state = this.resumeTo;
    this.hudRoot.hidden = false;
    this.audio.quiet = false;
    this.audio.duck(false);
    this.input.flush();
  }
  restart() {
    this.lastPlay();
  }
  help() {
    this.menus.help(false);
  }
  helpPause() {
    this.menus.help(true);
  }
  qualityName() {
    return QUALITY[this.quality];
  }
  toggleQuality() {
    this.quality = (this.quality + 1) % 3;
    store.set('quality', this.quality);
    this.applyQuality();
    this.menus.help(this.menus.helpFrom);
  }
  applyQuality() {
    const q = this.quality, dpr = devicePixelRatio || 1;
    this.pr = q === 2 ? Math.min(dpr, 0.8) : Math.min(dpr, q === 1 ? 2 : 1.5);
    this.usePost = q !== 2;
    this.post.bloom.enabled = q !== 2;
    const size = q === 2 ? 1024 : 2048, s = this.sky.sun.shadow;
    if (s.mapSize.x !== size) {
      s.mapSize.set(size, size);
      s.map?.dispose();
      s.map = null;
    }
    this.slow = 0;
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(w, h, false);
    this.post.resize(w, h, this.pr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fx.points.material.uniforms.scale.value = h * this.pr * 0.85;
  }

  setupTouch() {
    this.isTouch = matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
    if (!this.isTouch) return;
    document.body.classList.add('touch');
    const root = document.getElementById('touch'), t = this.input.touch;
    t.on = true;
    const mk = (label, css, down, up) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = css;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.setPointerCapture?.(e.pointerId);
        b.classList.add('on');
        down();
      });
      const end = () => {
        b.classList.remove('on');
        up?.();
      };
      b.addEventListener('pointerup', end);
      b.addEventListener('pointercancel', end);
      root.appendChild(b);
    };
    const hold = (k) => [() => (t[k] = true), () => (t[k] = false)];
    mk('Left', 'left:18px;bottom:26px;width:88px;height:88px', ...hold('left'));
    mk('Right', 'left:120px;bottom:26px;width:88px;height:88px', ...hold('right'));
    mk('Brake', 'right:200px;bottom:22px', ...hold('brake'));
    mk('Drift', 'right:18px;bottom:26px;width:88px;height:88px', ...hold('drift'));
    mk('Dash', 'right:112px;bottom:74px', () => this.input.press('dash'));
    mk('Hop', 'right:30px;bottom:124px', () => this.input.press('hop'));
    mk('Frenzy', 'right:118px;bottom:158px', () => this.input.press('frenzy'));
    mk('Pause', 'left:50%;top:auto;bottom:140px;margin-left:-26px;width:52px;height:52px;font-size:10px', () => this.input.press('pause'));
  }

  // -------------------------------------------------------------------- loop
  frame(t) {
    const raw = (t - this.lastT) / 1000;
    this.lastT = t;
    const dt = clamp(raw, 0.001, 0.1);
    this.fps = lerp(this.fps, 1 / Math.max(raw, 0.001), 0.05);
    this.update(dt);
    this.render(dt);
    // Auto quality: trade resolution for smoothness when a machine struggles.
    if (this.quality === 0 && this.time > 3) {
      this.slow = this.fps < 42 ? this.slow + dt : Math.max(0, this.slow - dt);
      if (this.slow > 2.5) {
        this.slow = 0;
        if (this.pr > 0.75) {
          this.pr = Math.max(0.7, this.pr * 0.8);
          this.resize();
        } else if (this.post.bloom.enabled) this.post.bloom.enabled = false;
        else this.usePost = false;
      }
    }
  }

  update(dt) {
    const { input, taxi, state } = this;
    input.poll();
    if (this.menus.open) this.menus.update(input);
    if (state === 'pause') return;
    if (input.hit('mute')) this.audio.toggleMute();
    const playing = !!LIVE[state];
    if (playing) {
      if (input.hit('pause')) return this.pauseMenu();
      if (input.hit('music')) this.hud.song(this.audio.nextTrack());
      if (input.hit('camera')) this.camMode = (this.camMode + 1) % 3;
      if (input.hit('horn')) {
        this.audio.horn();
        this.peds.excite = 0.6;
      }
      if (input.hit('reset')) this.rescue();
    }
    this.time += dt;
    let ctl = { throttle: 0, brake: 0, steer: 0 };
    if (playing) ctl = this.auto ? this.pilot.drive(dt) : input.drive();
    else if (state === 'title') ctl = this.pilot.drive(dt, true);
    if (state === 'school') ctl = this.school.control(ctl, dt);
    this.ctl = ctl;
    if (this.countT > 0 && state === 'play') {
      const was = this.countT;
      this.countT -= dt;
      const n = Math.ceil(this.countT / 0.8);
      if (n !== Math.ceil(was / 0.8) || was === 2.4) {
        this.hud.counter(n > 0 ? String(n) : 'GO!');
        this.audio.beep(n <= 0);
      }
      ctl = { throttle: ctl.throttle, brake: ctl.brake, steer: 0 }; // pedals still count: rev up for a hot launch
      if (this.countT <= 0) taxi.locked = false;
    }
    taxi.braking = ctl.brake > 0.1 && taxi.vf > 1;

    this.acc = Math.min(this.acc + dt, 0.1);
    let first = true;
    const was = this.was || (this.was = { p: new THREE.Vector3(), yaw: 0 });
    while (this.acc >= STEP) {
      this.acc -= STEP;
      was.p.copy(taxi.pos);
      was.yaw = taxi.yaw;
      taxi.step(STEP, first ? ctl : { ...ctl, dash: false, hop: false });
      first = false;
      this.breakProps();
    }
    const sim = (this._sim || (this._sim = new THREE.Vector3())).copy(taxi.pos), simYaw = taxi.yaw;
    if (state === 'play' && this.countT <= 0) this.session.update(dt, input);
    else if (state === 'title') this.session.update(dt, null);
    if (state === 'play' || state === 'title') this.seaWatch(dt);
    if (state === 'trial') this.trials.update(dt, input);
    if (state === 'school') this.school.update(dt, input);

    const camDir = this._cd || (this._cd = new THREE.Vector3());
    this.camera.getWorldDirection(camDir);
    this.traffic.update(dt, taxi, this.time, camDir);
    taxi.draft(dt);
    if (this.traffic.enabled) this.peds.update(dt, taxi, this.time);
    this.customers.update(dt, this.time, taxi.pos.x, taxi.pos.z, !this.session.ride && state !== 'driver');
    this.props.update(dt);
    // Physics runs in fixed steps, so draw the cab between the last two: no judder at any frame rate.
    was.p.add(taxi.pos).sub(sim);
    was.yaw += taxi.yaw - simYaw;
    if (was.p.distanceToSquared(taxi.pos) > 9) {
      was.p.copy(taxi.pos);
      was.yaw = taxi.yaw;
    }
    sim.copy(taxi.pos);
    const heading = taxi.yaw, k = this.acc / STEP;
    taxi.pos.lerpVectors(was.p, sim, k);
    taxi.yaw = was.yaw + wrapAngle(heading - was.yaw) * k;
    taxi.syncModel(dt, this.time);
    this.trail(dt, ctl);
    this.contact();
    this.fx.update(dt);
    this.dayTime(dt);
    this.moveCamera(dt);
    this.sky.update(dt, this.time, state === 'trials' ? this.camera.position : taxi.pos, this.camera.position);
    taxi.pos.copy(sim);
    taxi.yaw = heading;
    const drift = taxi.drifting ? 0.9 : clamp(Math.abs(taxi.slip) * 1.6 - 0.25, 0, 0.8);
    this.audio.engine(taxi.speed, ctl.throttle || 0, { on: playing, skid: taxi.burn > 0 ? 0.8 : taxi.onGround && !taxi.inWater && Math.abs(taxi.speed) > 6 ? Math.max(drift, taxi.braking && Math.abs(taxi.speed) > 12 ? 0.55 : 0) : 0, air: !taxi.onGround, dash: taxi.dashTime > 0 || taxi.boostTime > 0 || taxi.burn > 0, water: taxi.inWater && playing });
    if (playing && this.state === state) {
      if (state === 'play') {
        this.hud.update(this.session, taxi, dt);
        this.hud.drawMap(taxi, this.session, this.customers);
      } else this.hud.gauges(taxi);
    }
  }
  /** Soft shadows under the cab and the traffic near the camera. */
  contact() {
    const { taxi, fx, traffic, camera, world } = this;
    fx.under.count = 0;
    const g = taxi.onGround ? taxi.pos.y : Math.min(taxi.lastG, taxi.pos.y);
    if (!taxi.inWater) fx.shade(taxi.pos.x, g + taxi.curbY, taxi.pos.z, taxi.yaw, taxi.onGround ? taxi.pitch : 0, taxi.onGround ? taxi.roll : 0, 2, 4.9, taxi.pos.y - g);
    if (!traffic.enabled) return;
    for (const c of traffic.cars) {
      if (Math.abs(c.x - camera.position.x) > 150 || Math.abs(c.z - camera.position.z) > 150) continue;
      const hit = c.state === 'hit', y = hit ? world.ground(c.x, c.z, c.y + 0.5) : c.y;
      fx.shade(c.x, y, c.z, c.yaw, hit ? 0 : c.pitch, 0, c.T.half * 2 * c.grow, c.T.len * c.grow, Math.max(0, c.y - y));
    }
  }
  breakProps() {
    const { taxi, props } = this;
    if (Math.abs(taxi.speed) < 2.5) return;
    this.world.propsNear(taxi.pos.x, taxi.pos.z, 2.6, (p) => {
      if (p.state || taxi.pos.y > p.y + (p.heavy || p.type === 'lamp' ? 4 : 1.1) || taxi.pos.y < p.y - 2) return;
      // oriented box test
      const dx = p.x - taxi.pos.x, dz = p.z - taxi.pos.z;
      const a = Math.abs(dx * taxi.fx + dz * taxi.fz), s = Math.abs(dx * -taxi.fz + dz * taxi.fx);
      if (a > 2.5 + p.r || s > 1.02 + p.r) return;
      props.smash(p, taxi.vel.x, taxi.vel.z);
      const k = p.heavy ? 0.87 : 0.985;
      taxi.vel.x *= k;
      taxi.vel.z *= k;
      if (p.heavy) this.shake = Math.max(this.shake, 0.3);
    });
  }
  /** There is no way to drive out of deep water, so put the cab back on the road. Paddling at the beach gets longer. */
  seaWatch(dt) {
    const { taxi } = this;
    this.wetT = taxi.inWater ? (this.wetT || 0) + dt : 0;
    if (this.wetT < (taxi.pos.y < L.SEA - 2.2 ? 0.8 : 4)) return;
    this.wetT = 0;
    this.rescue();
    if (this.state === 'play') this.hud.pop('BACK ON THE ROAD!', '#19b5fe');
  }
  rescue() {
    const { taxi } = this;
    if (this.state === 'trial') return this.trials.spawn();
    if (this.state === 'school') return this.school.showing ? this.school.watch() : this.school.spawn();
    const s = L.nearestStreet(taxi.pos.x, taxi.pos.z);
    // keep heading the same way, but out of the sea always face inland
    const hx = taxi.inWater ? (L.X0 + L.X1) / 2 - s.x : taxi.fx, hz = taxi.inWater ? (L.Z0 + L.Z1) / 2 - s.z : taxi.fz;
    const p = L.along(s.edge, s.s, {}), way = p.dx * hx + p.dz * hz >= 0 ? 1 : -1;
    const along = Math.atan2(p.dx * way, p.dz * way);
    const off = 2.4, locked = taxi.locked, charge = taxi.dashCharge, fz = taxi.frenzy;
    taxi.reset(s.x - Math.cos(along) * off, s.z + Math.sin(along) * off, along, L.terrain(s.x, s.z));
    this.traffic.clearNear(taxi.pos.x, taxi.pos.z, 16);
    taxi.locked = locked;
    taxi.dashCharge = charge;
    taxi.frenzy = fz;
    this.camSnap = true;
  }
  trail(dt, ctl) {
    const { taxi, fx } = this;
    const { pos } = taxi, fxx = taxi.fx, fz = taxi.fz, rx = -fz, rz = fxx;
    const v = Math.abs(taxi.speed);
    const burn = taxi.burn > 0 || (taxi.onGround && !taxi.inWater && !taxi.offroad && (taxi.drifting || taxi.flick || Math.abs(taxi.slip) > 0.42 || (taxi.braking && v > 10)) && v > 6);
    this.puff = (this.puff || 0) - dt;
    const puff = this.puff <= 0;
    if (puff) this.puff = 0.04;
    // a charged slide lays down paint instead of rubber, and tricks draw ribbons in the air
    const level = taxi.drifting ? taxi.driftLevel : 0, frenzy = this.session.frenzy;
    const hue = frenzy ? PAINT[Math.floor(this.time * 9) % 6] : GLOW[level];
    const flying = !taxi.onGround && (taxi.trick || taxi.tricks.length) ? taxi.trick?.id || taxi.tricks[taxi.tricks.length - 1] : null;
    const root = taxi.model.root, bal = taxi.balance;
    for (const s of [-1, 1]) {
      const x = pos.x - fxx * 1.5 + rx * s * 0.88, z = pos.z - fz * 1.5 + rz * s * 0.88;
      const y = taxi.onGround ? this.world.ground(x, z, pos.y + 0.6) : pos.y;
      const painted = level > 0 || (frenzy && burn);
      const down = !bal || (bal.id === 'wheelie' ? true : s === -bal.dir);
      if (v > 1 || !burn) fx.skid(s, (burn || bal) && taxi.onGround && down, x, y, z, rx, rz, painted ? { color: hue, w: 0.24 + level * 0.05, strength: 0.95 } : bal ? { color: paintOf(bal.id), w: 0.17, strength: 0.9 } : { strength: taxi.drifting ? 0.55 : 0.4 });
      const tip = (this._tip || (this._tip = new THREE.Vector3())).set(s * 0.92, 0.75, -2.35).applyQuaternion(root.quaternion).add(root.position);
      const side = (this._side || (this._side = new THREE.Vector3())).set(0.1, 1, 0).applyQuaternion(root.quaternion);
      fx.skid(s + 5, !!flying, tip.x, tip.y, tip.z, side.x, side.z, { ry: side.y, w: 0.17, life: 1.1, strength: 0.95, color: flying ? (s > 0 ? paintOf(flying) : '#fff4dc') : '#fff' });
      if (puff && burn) fx.smoke(x, y + 0.2, z, taxi.vel.x, taxi.vel.z, painted ? hue : '#ffffff', taxi.burn > 0 ? 1.2 + taxi.burn : 1);
      if (puff && level > 0) fx.spawn(x, y + 0.15, z, taxi.vel.x * 0.4 + (Math.random() - 0.5) * 5, 2 + Math.random() * 3, taxi.vel.z * 0.4 + (Math.random() - 0.5) * 5, 0.2, 0.4, hue, { grav: 15 });
      if (puff && taxi.draftT > 0.15) fx.spawn(pos.x + fxx * 7 + rx * s * 1.5, pos.y + 0.6 + Math.random(), pos.z + fz * 7 + rz * s * 1.5, taxi.vel.x * 0.55, 0, taxi.vel.z * 0.55, 0.18, 0.35, '#ffffff', { alpha: 0.4 + taxi.draftT * 0.5 });
      if (puff && taxi.onGround && taxi.offroad && v > 9 && !taxi.inWater) fx.smoke(x, y + 0.2, z, taxi.vel.x, taxi.vel.z, pos.x < L.BEACH_EDGE ? '#f0d9a2' : '#b9cf8a', 0.8);
      if (puff && taxi.onGround && pos.y < 0.4 && pos.y > -2 && v > 5 && !taxi.free) fx.spawn(x, 0.3, z, rx * s * 5 + taxi.vel.x * 0.3, 4 + Math.random() * 4, rz * s * 5 + taxi.vel.z * 0.3, 0.5, 0.6, '#ffffff', { grav: 16, alpha: 0.8 });
      if ((taxi.dashTime > 0 || taxi.boostTime > 0 || taxi.frenzy) && puff) {
        const c = taxi.frenzy ? ['#ff2fa8', '#ffe52e', '#19e3ff'][(Math.random() * 3) | 0] : Math.random() < 0.5 ? '#ff8a1f' : '#ffe52e';
        fx.spawn(pos.x - fxx * 2.7 + rx * s * 0.6, pos.y + 0.45, pos.z - fz * 2.7 + rz * s * 0.6, taxi.vel.x * 0.88, 0.5, taxi.vel.z * 0.88, 0.55, 0.28, c, { grow: -1, alpha: 0.95 });
      }
    }
    if (this.geyser) {
      const q = this.geyser;
      q.t -= dt;
      if (puff) for (let i = 0; i < 3; i++) fx.spawn(q.x, q.y + 0.3, q.z, (Math.random() - 0.5) * 2.5, 11 + Math.random() * 4, (Math.random() - 0.5) * 2.5, 0.5, 1, i ? '#ffffff' : '#a5e8ff', { grav: 17, alpha: 0.75, drag: 0.2 });
      if (q.t <= 0) this.geyser = null;
    }
    // the park pond
    const pd = Math.hypot(pos.x - L.colX[7], pos.z - L.rowZ[3]);
    if (pd < 13 && v > 4 && taxi.onGround && puff) for (const s of [-1, 1]) fx.spawn(pos.x, pos.y + 0.2, pos.z, rx * s * 6, 5 + Math.random() * 3, rz * s * 6, 0.6, 0.6, '#d9f6ff', { grav: 16, alpha: 0.85 });
  }
  dayTime(dt) {
    const S = this.session;
    let t = 0.12;
    if (this.fixedTod !== undefined) t = this.fixedTod;
    else if (this.state === 'play' || this.state === 'over' || this.state === 'pause') {
      if (S.modeId === 'cruise') t = 0.5 - 0.5 * Math.cos((S.elapsed / 420) * Math.PI);
      else if (S.modeId === 'arcade') t = Math.min(1, S.elapsed / 260);
      else if (S.mode) t = Math.min(1, (S.elapsed / S.mode.time) * (S.mode.time > 400 ? 1 : 0.72));
    } else if (this.state === 'trial' || this.state === 'trials' || this.state === 'school') t = 0.45;
    this.tod = this.tod === undefined || Math.abs(this.tod - t) > 0.15 ? t : lerp(this.tod, t, damp(1, dt));
    this.sky.setTime(this.tod);
    const lit = this.sky.lit;
    carMaterials.paint.envMapIntensity = lerp(0.75, 0.16, lit);
    carMaterials.trim.envMapIntensity = lerp(0.5, 0.12, lit);
    carMaterials.chrome.envMapIntensity = lerp(1.1, 0.35, lit);
    carMaterials.traffic.envMapIntensity = lerp(0.55, 0.14, lit);
    carMaterials.trafficTrim.envMapIntensity = lerp(0.5, 0.12, lit);
    lampGlow.value = lit;
    if (this.taxi.model) this.taxi.model.beamMat.opacity = lit * 0.8;
  }

  moveCamera(dt) {
    const { camera, taxi, state } = this;
    const { pos } = taxi, v = Math.abs(taxi.speed);
    const C = this.cam || (this.cam = { yaw: 0, y: 0, p: new THREE.Vector3(), l: new THREE.Vector3(), dist: 7 });
    let fov = 62;
    if (state === 'title') {
      fov = this.cinematic(dt);
    } else if (state === 'driver') {
      const a = this.time * 0.35;
      const wide = innerWidth / innerHeight > 1.1;
      C.p.set(pos.x + Math.sin(a) * 6.2, pos.y + 1.9, pos.z + Math.cos(a) * 6.2);
      C.l.copy(pos);
      C.l.y += 0.85;
      if (wide) {
        // keep the cab on the open side of the panel
        const rx = -Math.cos(a), rz = Math.sin(a);
        C.l.x += rx * 1.7;
        C.l.z += rz * 1.7;
      }
      fov = 48;
    } else if (state === 'trials') {
      const k = this.trialView || clamp(this.menus.sel, 0, 5);
      const x = 3200 + k * 700;
      this.tv = this.tv === undefined ? x : Math.abs(this.tv - x) > 1500 ? x : lerp(this.tv, x, damp(3, dt));
      const a = this.time * 0.12;
      C.p.set(this.tv + Math.sin(a) * 90 + 10, 62, Math.cos(a) * 120);
      C.l.set(this.tv - Math.cos(a) * 32, 8, Math.sin(a) * 32);
      fov = 60;
    } else {
      const hood = this.camMode === 2;
      const vyaw = v > 5 && taxi.vf > 0 ? Math.atan2(taxi.vel.x, taxi.vel.z) : taxi.yaw;
      const want = taxi.yaw + wrapAngle(vyaw - taxi.yaw) * 0.55;
      if (this.camSnap) {
        C.yaw = taxi.yaw;
        C.y = pos.y;
      }
      C.yaw += wrapAngle(want - C.yaw) * damp(state === 'over' ? 1 : 6.5, dt);
      if (state === 'over') C.yaw += dt * 0.35;
      C.y += (pos.y - C.y) * damp(pos.y > C.y ? 7 : 9, dt);
      C.y = clamp(C.y, pos.y - 3, pos.y + 3);
      const far = this.camMode === 1;
      let D = (far ? 10.5 : 7.3) + clamp(v / 58, 0, 1) * 1.1 + (taxi.dashTime > 0 ? 0.9 : 0);
      // step back to show off a trick
      C.air = lerp(C.air || 0, taxi.trick || taxi.tricks.length ? 1 : 0, damp(taxi.trick ? 6 : 3, dt));
      D += C.air * 1.7;
      const H = (far ? 4.6 : 2.95) + C.air * 0.5;
      const sx = Math.sin(C.yaw), sz = Math.cos(C.yaw);
      if (hood) {
        C.p.set(pos.x + taxi.fx * 0.75, pos.y + 1.75, pos.z + taxi.fz * 0.75);
        C.l.set(pos.x + taxi.fx * 14, pos.y + 1.2 - taxi.pitch * 13, pos.z + taxi.fz * 14);
      } else {
        // look along the slope so crests and dips stay readable
        const slope = taxi.onGround ? clamp(taxi.vel.y / Math.max(v, 8), -0.3, 0.3) : clamp(taxi.vel.y / Math.max(v, 14), -0.3, 0.2);
        C.slope = lerp(C.slope || 0, slope, damp(4, dt));
        const free = this.world.sweep(pos.x, C.y + 1.6, pos.z, pos.x - sx * D, C.y + H, pos.z - sz * D);
        C.dist = this.camSnap ? D * free : lerp(C.dist, Math.max(2.6, D * free), damp(free < 1 ? 14 : 4, dt));
        D = C.dist;
        C.p.set(pos.x - sx * D, C.y + H * (0.55 + 0.45 * (D / 7.3)) - C.slope * D * 0.75, pos.z - sz * D);
        const g = Math.max(L.terrain(C.p.x, C.p.z), -9) + 0.7;
        if (C.p.y < g) C.p.y = g;
        const ahead = 5 + v * 0.06;
        C.l.set(pos.x + sx * ahead, C.y + 1.25 + C.slope * ahead * 0.8, pos.z + sz * ahead);
      }
      this.fovKick = Math.max(0, (this.fovKick || 0) - dt * 1.4);
      fov = 60 + clamp(v / 60, 0, 1.2) * 19 + (taxi.dashTime > 0 ? 7 : taxi.boostTime > 0 ? 5 : 0);
      if (this.countT > 0 && state === 'play') {
        const k = clamp(this.countT / 2.4, 0, 1), a = C.yaw + 2.6 * k * k;
        C.p.set(pos.x - Math.sin(a) * (7.3 + k * 4), pos.y + 2.95 + k * 3, pos.z - Math.cos(a) * (7.3 + k * 4));
      }
    }
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const s = this.shake * this.shake * 0.5;
    camera.position.copy(C.p);
    camera.position.x += (Math.random() - 0.5) * s;
    camera.position.y += (Math.random() - 0.5) * s;
    camera.position.z += (Math.random() - 0.5) * s;
    camera.lookAt(C.l);
    if (LIVE[state]) camera.rotateZ(clamp(-taxi.yawRate * v * 0.0009, -0.05, 0.05));
    // portrait screens need a wider lens
    const aspect = camera.aspect < 1 ? 1 + (1 - camera.aspect) * 0.5 : 1;
    const f = this.camSnap ? fov * aspect : lerp(camera.fov, fov * aspect, damp(5, dt));
    if (Math.abs(f - camera.fov) > 0.01) {
      camera.fov = f;
      camera.updateProjectionMatrix();
    }
    this.camSnap = false;
    const u = this.post.u, live = LIVE[state] || state === 'title', rush = taxi.dashTime > 0 ? 1 : taxi.boostTime > 0 ? 0.75 : 0;
    u.blur.value = live ? clamp((v - 30) / 30, 0, 1) * 0.8 + rush * 0.6 : 0;
    u.warp.value = live && state !== 'title' ? lerp(u.warp.value, rush || (this.session.frenzy ? 0.55 : 0), damp(9, dt)) : 0;
    u.time.value = this.time % 100;
    u.wet.value = lerp(u.wet.value, camera.position.y < L.SEA - 0.1 && !taxi.free ? 1 : 0, damp(9, dt));
  }
  /** Attract-mode camera: a rotating set of shots around the computer driver. */
  cinematic(dt) {
    const { taxi, cam: C } = this;
    const { pos } = taxi;
    if (!this.shot || this.shot.t <= 0) {
      const k = ((this.shotN = (this.shotN ?? -1) + 1)) % 4;
      const ahead = 34, side = k === 1 ? 6.5 : -7;
      this.shot = { k, t: [8, 5, 7, 5][k], x: pos.x + taxi.fx * ahead - taxi.fz * side, z: pos.z + taxi.fz * ahead + taxi.fx * side };
      this.shot.y = this.world.ground(this.shot.x, this.shot.z, 1e3 && pos.y + 8) + (k === 1 ? 1.2 : 2.2);
      this.shot.cut = true;
    }
    const S = this.shot;
    S.t -= dt;
    const lead = 2.2;
    if (S.k === 0 || S.k === 2) {
      const a = taxi.yaw + (S.k === 0 ? 2.55 + (8 - S.t) * 0.13 : -0.75 - (7 - S.t) * 0.12) + (S.k === 0 ? 0 : Math.PI);
      const d = S.k === 0 ? 9.5 : 11;
      const q = { x: pos.x + Math.sin(a) * d, y: pos.y + (S.k === 0 ? 2.4 : 5.5), z: pos.z + Math.cos(a) * d };
      const free = this.world.sweep(pos.x, pos.y + 1.6, pos.z, q.x, q.y, q.z);
      const k = S.cut ? 1 : damp(7, dt);
      C.p.x = lerp(C.p.x, pos.x + (q.x - pos.x) * Math.max(0.35, free), k);
      C.p.y = lerp(C.p.y, Math.max(q.y, L.terrain(q.x, q.z) + 1), k);
      C.p.z = lerp(C.p.z, pos.z + (q.z - pos.z) * Math.max(0.35, free), k);
    } else {
      C.p.set(S.x, S.y, S.z);
      if (Math.hypot(pos.x - S.x, pos.z - S.z) > 75) S.t = 0;
    }
    C.l.set(pos.x + taxi.fx * lead, pos.y + 1.1, pos.z + taxi.fz * lead);
    if (S.cut) this.camSnap = true;
    S.cut = false;
    return S.k === 0 ? 58 : S.k === 1 ? 44 : 60;
  }

  render(dt) {
    const { renderer, scene, camera } = this;
    renderer.autoClear = true;
    if (this.usePost) this.post.render(dt);
    else renderer.render(scene, camera);
    // guidance arrow, drawn over everything
    const r = this.session.ride;
    if (this.state === 'play' && r?.dest) {
      const { pos } = this.taxi, z = r.dest.zone;
      let tx = z.x, tz = z.z;
      const d = Math.hypot(tx - pos.x, tz - pos.z);
      if (d > 60 && r.route) {
        // aim at the next corner once it is far enough away, otherwise the one after
        for (let i = 1; i < r.route.length; i++) {
          const p = r.route[i];
          if (Math.hypot(p.x - pos.x, p.z - pos.z) > 26) {
            tx = p.x;
            tz = p.z;
            break;
          }
        }
      }
      const cy = Math.atan2(this.cam.l.x - this.cam.p.x, this.cam.l.z - this.cam.p.z);
      const rel = wrapAngle(Math.atan2(tx - pos.x, tz - pos.z) - cy);
      this.arrow.rotation.y += wrapAngle(rel - this.arrow.rotation.y) * damp(10, dt);
      this.arrow.position.y = Math.sin(this.time * 5) * 0.07;
      const k = r.time / r.limit;
      this.arrowMat.color.set(k > 0.42 ? 0x39e36b : k > 0.17 ? 0xffc400 : 0xff3b1d);
      const h = innerHeight, w = innerWidth, s = clamp(h * 0.2, 90, 190);
      renderer.autoClear = false;
      renderer.setRenderTarget(null);
      renderer.clearDepth();
      renderer.setViewport((w - s * 1.3) / 2, h - s * 0.98, s * 1.3, s);
      renderer.render(this.arrowScene, this.arrowCam);
      renderer.setViewport(0, 0, w, h);
    }
  }
}
