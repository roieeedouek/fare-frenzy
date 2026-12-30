#include "app.h"
#include "audio.h"
#include "game.h"
#include "hud.h"
#include "input.h"
#include "menus.h"
#include "pack.h"
#include "render.h"
#include "save.h"
#include "sky.h"
#include "ui.h"
App gApp;
static constexpr double STEP = 1.0 / 120;
static const char *QUALITY[4] = {"Auto", "4K", "1440p", "Fast"};
static const int AUTO_H[] = {2160, 1440, 1260, 1080, 900};

// ------------------------------------------------------------------ events
void onEvent(const Event &e) {
  App &a = gApp;
  Taxi &t = gTaxi;
  const V3 &p = t.pos;
  const bool live = a.live();
  auto kick = [&](double lo, double hi, double s) { if (live) gInput.rumble(lo, hi, s); };
  switch (e.t) {
    case Ev::Dash:
      gAudio.dash();
      kick(0.35, 0.8, 0.28);
      for (int i = 0; i < 12; i++) gFx.smoke(p.x - t.fx() * 2.4, p.y + 0.3, p.z - t.fz() * 2.4, -t.vel.x, -t.vel.z, i % 2 ? 0xffe9a8 : 0xffffff, 0.8);
      break;
    case Ev::Trick: a.didTrick(e); break;
    case Ev::Charge:
      gAudio.charge(e.level);
      kick(0.15 * e.level, 0.3 * e.level, 0.1);
      for (int s = -1; s <= 1; s += 2) gFx.sparks(p.x - t.fx() * 1.6 - t.fz() * s * 0.9, p.y + 0.15, p.z - t.fz() * 1.6 + t.fx() * s * 0.9, 9, GLOW[e.level], 6);
      break;
    case Ev::Dive: case Ev::Flick: gAudio.whoosh(); break;
    case Ev::Bail:
      gAudio.wipeout();
      kick(0.9, 0.6, 0.35);
      a.shake = std::max(a.shake, 0.6);
      gFx.sparks(p.x, p.y + 0.3, p.z, 26);
      for (int i = 0; i < 12; i++) gFx.smoke(p.x + rnd(3), p.y + 0.2, p.z + rnd(3), t.vel.x * 0.5, t.vel.z * 0.5, 0x8d8a96, 1.2);
      break;
    case Ev::Tip:
    case Ev::Hop:
      gAudio.hop();
      for (int i = 0; i < 8; i++) gFx.smoke(p.x + rnd(2), p.y + 0.1, p.z + rnd(3), 0, 0);
      break;
    case Ev::Land:
      gAudio.thud(clampd(e.force / 14, 0.25, 1));
      kick(clampd(e.force / 18, 0.15, 0.9), 0.2, 0.16);
      a.shake = std::max(a.shake, clampd(e.force / 26, 0, 0.7));
      if (!e.tricks.empty()) {
        uint32_t c = paintOf(e.tricks.back());
        a.splat(5 + (double)e.tricks.size() * 1.5, c);
        gFx.burst(p.x, p.y + 0.4, p.z, 14, {c, c, 0xffffff}, 6, 0.3);
      }
      if (e.force > 7) {
        gFx.sparks(p.x, p.y + 0.2, p.z, 16);
        for (int i = 0; i < 10; i++) gFx.smoke(p.x + rnd(2.4), p.y + 0.1, p.z + rnd(3), t.vel.x * 0.4, t.vel.z * 0.4, t.offroad ? 0xd8c39a : 0xffffff);
      }
      break;
    case Ev::Crash:
      gAudio.crash(clampd(e.force / 24, 0.35, 1));
      kick(clampd(e.force / 22, 0.4, 1), 0.7, 0.3);
      a.shake = clampd(e.force / 24, 0.25, 1);
      gFx.sparks(p.x + t.fx() * 2.2, p.y + 0.7, p.z + t.fz() * 2.2, 22);
      break;
    case Ev::Scrape:
      if (rnd() < 0.35) gFx.sparks(e.x, p.y + 0.6, e.z, 2);
      break;
    case Ev::Splash:
      gAudio.splash();
      kick(0.6, 0.3, 0.35);
      gFx.splash(p.x, p.z, clampd(e.value / 18, 0.4, 1.5));
      break;
    case Ev::Honk:
      gAudio.honk(std::hypot(e.x - p.x, e.z - p.z));
      return;
    case Ev::Bump:
      gAudio.crash(clampd(e.force / 26, 0.25, 1));
      kick(clampd(e.force / 26, 0.3, 1), 0.6, 0.24);
      a.shake = std::max(a.shake, clampd(e.force / 30, 0.1, 0.8));
      gFx.sparks(e.x, e.car->y + 0.7, e.z, 16);
      if (e.force > 12) gFx.burst(e.x, e.car->y + 1, e.z, 9, {e.car->color, 0xdddddd, 0x333333}, 7, 0.3);
      break;
    case Ev::Stomp: gAudio.thud(1); kick(0.7, 0.3, 0.18); break;
    case Ev::Near: kick(0, 0.45, 0.1); break;
    default: break;
  }
  gSession.event(e);
  gTrials.event(e);
  gSchool.event(e);
}
/** Paint on the road under the cab. */
void App::splat(double size, uint32_t color) {
  const Taxi &t = gTaxi;
  if (t.inWater) return;
  auto g = [&](double x, double z) { return gWorld.ground(t.pos.x + x, t.pos.z + z, t.pos.y + 0.8); };
  gFx.splat(t.pos.x, t.pos.y + t.curbY, t.pos.z, -std::atan2(g(0, 1.5) - g(0, -1.5), 3), std::atan2(g(1.5, 0) - g(-1.5, 0), 3), size, color);
}
/** Sound, paint and the record book for one finished trick. */
void App::didTrick(const Event &e) {
  const Taxi &t = gTaxi;
  const V3 &p = t.pos;
  const uint32_t c = paintOf(e.id);
  auto back = [&](int n, uint32_t col, double k = 1) {
    for (int i = 0; i < n; i++) gFx.spawn(p.x - t.fx() * 2.4, p.y + 0.5, p.z - t.fz() * 2.4, t.vel.x * 0.5 + rnd(7), 1 + rnd() * 4, t.vel.z * 0.5 + rnd(7), 0.4 * k, 0.5, i % 2 ? 0xffffff : col, {0, 1, 8, 1});
  };
  auto kick = [&](double lo, double hi, double s) { if (live()) gInput.rumble(lo, hi, s); };
  if (e.air) {
    gAudio.twang((int)t.tricks.size() - 1);
    kick(0.1, 0.4, 0.08);
    gFx.burst(p.x, p.y + 0.8, p.z, 10, {c, 0xffffff}, 5, 0.26);
    if (live() && !t.tricks.empty()) gHud.flash(gTricks[(size_t)t.tricks.back()].name + (t.tricks.size() > 1 ? fmt("  x%d", (int)t.tricks.size()) : ""));
  } else if (e.id == T_SLAM) {
    gAudio.slam();
    kick(1, 0.8, 0.4);
    shake = 0.95;
    splat(13, c);
    int n = gTraffic.enabled ? gTraffic.shock(p.x, p.z) : 0;
    if (n && gSession.running) gSession.stunt(n > 1 ? fmt("%d CARS TOSSED", n) : "CAR TOSSED", 6 * n, 0.05 * n);
    gWorld.propsNear(p.x, p.z, 7, [&](Prop &q) { if (!q.state) breakProp(q, (q.x - p.x) * 2.4, (q.z - p.z) * 2.4); });
    for (int i = 0; i < 26; i++) {
      double a = i / 26.0 * TAU;
      gFx.spawn(p.x + cos(a) * 2, p.y + 0.4, p.z + sin(a) * 2, cos(a) * 17, 1.5, sin(a) * 17, 0.9, 0.55, i % 2 ? c : 0xffffff, {1.6, 0.9, 0, 3, true});
    }
  } else if (e.id == T_BOOST) {
    gAudio.dash();
    kick(0.3, 0.3 + e.level * 0.2, 0.2);
    back(16 + e.level * 6, GLOW[e.level], 1 + e.level * 0.2);
    splat(3.5 + e.level * 1.4, GLOW[e.level]);
  } else if (e.id == T_LAUNCH || e.id == T_FLICK) {
    gAudio.dash();
    kick(0.5, 0.8, 0.25);
    back(18, c);
    splat(5.5, c);
  } else if (e.id == T_WALL) {
    gAudio.thud(0.7);
    gAudio.hop();
    kick(0.6, 0.3, 0.14);
    gFx.burst(e.x, p.y + 0.6, e.z, 18, {c, 0xffffff}, 7, 0.3);
  } else if (e.id == T_DRAFT) {
    gAudio.whoosh();
    gAudio.dash();
    back(14, c);
  } else gAudio.twang(1);
  if (!live() || (state == SchoolS && gSchool.showing)) return;
  if (!gSave.tricks[e.id] && state == PlayS) gHud.pop("NEW TRICK IN THE BOOK!", 0x19e3ff);
  gSave.tricks[e.id]++;
  bookDirty = true;
}
void App::saveBook() {
  if (bookDirty) gSave.store();
  bookDirty = false;
}
void onLessonOver(int next) {
  App &a = gApp;
  if (next < 0) {
    gAudio.fanfare();
    return a.schoolMenu();
  }
  gSchool.start(next);
  a.again = [next] { gApp.startLesson(next); };
}
void onDive() { if (rnd() < 0.3) gAudio.babble(260 + rnd() * 120, 2, 2); }
void snapCamera() { gApp.camSnap = true; }
void onShiftOver() {
  App &a = gApp;
  a.saveBook();
  a.state = App::OverS;
  gAudio.quiet = false;
  gAudio.fanfare();
  gAudio.quiet = true;
  gAudio.duck(true);
  gHud.show(false);
  gTaxi.locked = true;
  gMenus.show(Menus::Over, 0.9);
}
void onTrialOver() {
  App &a = gApp;
  a.state = App::OverS;
  gTaxi.locked = true;
  if (gTrials.ok) gAudio.fanfare(); else gAudio.fail();
  gHud.show(false);
  gAudio.quiet = true;
  gMenus.show(Menus::TrialOver, 0.7);
}

// ------------------------------------------------------------------- setup
static void loadDrivers() {
  auto &d = gPack.rows("driver"), &c = gPack.rows("cab");
  for (size_t i = 0; i < d.size(); i++) {
    auto &r = d[i], &q = c[i];
    Driver v;
    v.name = r[1]; v.car = r[2];
    v.top = num(r[3]); v.accel = num(r[4]); v.turn = num(r[5]); v.grip = num(r[6]); v.mass = num(r[7]); v.voice = num(r[8]);
    for (size_t k = 0; k < 4; k++) v.bars[k] = atoi(r[9 + k].c_str());
    v.line = r[13];
    v.wheelR = num(q[1]);
    v.seatY = num(q[2]);
    for (size_t k = 0; k < 4; k++) v.wheels[k] = {num(q[3 + k * 3]), num(q[4 + k * 3]), num(q[5 + k * 3])};
    gDrivers.push_back(v);
  }
}
std::vector<Driver> gDrivers;
bool App::init(int w, int h) {
  if (!loadLayout()) { logf("assets.bin does not match this build"); return false; }
  if (!gR.init(w, h)) return false;
  gUi.load();
  loadDrivers();
  loadTricks();
  gWorld.load();
  gProps.load();
  gSky.init();
  gTraffic.load();
  gPeds.load();
  gCustomers.load();
  gFx.init();
  if (gDrivers.size() != 4 || gRiders.empty() || gTricks.size() != T_COUNT) return false;
  gTaxi.driver = gSave.driver;
  applyQuality();
  gSky.setTime(0.12);
  toTitle();
  return true;
}
const char *App::qualityName() { return QUALITY[gSave.quality]; }
void App::applyQuality() {
  int h = gR.outH;
  gR.msaa = gSave.quality == 3 || (gSave.quality == 0 && autoStep > 1) ? 4 : 8;
  switch (gSave.quality) {
    case 0: h = AUTO_H[autoStep]; gR.bloom = autoStep < 3; break;
    case 1: h = 2160; gR.bloom = true; break;
    case 2: h = 1440; gR.bloom = true; break;
    case 3: h = 1080; gR.bloom = false; break;
  }
  h = std::min(h, gR.outH);
  gR.setSize((int)std::lround((double)h * gR.outW / gR.outH), h);
  slow = 0;
}

// ----------------------------------------------------------------- screens
void App::startAt() {
  gTaxi.free = false;
  gTaxi.reset(colX[4] + 30, rowZ[7] + 2.4, PI / 2);
}
void App::toTitle() {
  gSession.abort();
  gTrials.clear();
  gSchool.clear();
  saveBook();
  gFx.wash();
  state = TitleS;
  gHud.show(false);
  gAudio.quiet = true;
  gAudio.duck(false);
  gAudio.rate(1);
  gAudio.playTrack(0);
  startAt();
  gTraffic.enabled = gPeds.visible = true;
  gTraffic.clear();
  gProps.reset();
  geyser.t = 0;
  time = 0;
  countT = 0;
  gSession.start(4);
  shot = {};
  camSnap = true;
  gMenus.show(Menus::Title);
}
void App::pickMode(int m) {
  pendingMode = m;
  state = DriverS;
  gSession.abort();
  previewDriver(gSave.driver);
  gMenus.show(Menus::DriverPick);
  gMenus.sel = gSave.driver;
}
void App::previewDriver(int d) {
  bool changed = d != gSave.driver;
  gSave.driver = d;
  gTaxi.driver = d;
  gTaxi.free = false;
  gTaxi.reset(BEACH_EDGE + 7, rowZ[3] + 6, 0.6); // turntable on the boardwalk
  gTaxi.sync(1, 0);
  if (changed) {
    gSave.store();
    gAudio.quiet = false;
    gAudio.babble(gDrivers[d].voice, 4);
    gAudio.quiet = true;
  }
}
void App::play(int m) {
  again = [this, m] { play(m); };
  gMenus.hide();
  gTrials.clear();
  gSchool.clear();
  gFx.wash();
  gSession.abort();
  gProps.reset();
  geyser.t = 0;
  gTraffic.enabled = gPeds.visible = true;
  gTraffic.clear();
  time = 0;
  startAt();
  gSession.start(m);
  gTaxi.locked = true;
  state = PlayS;
  countT = 2.4;
  gHud.shown = 0;
  gHud.show(true);
  beginRun();
}
void App::beginRun() {
  gInput.flush();
  camSnap = true;
  gAudio.quiet = false;
  gAudio.rate(1);
  gAudio.duck(false);
  gAudio.playTrack(gSave.track + 1);
  gHud.song(gAudio.songName());
}
void App::trialsMenu() {
  atSchool = false;
  openPier(Menus::TrialPick);
}
void App::schoolMenu() {
  atSchool = true;
  openPier(Menus::School);
  for (int i = 0; i < T_COUNT; i++) if (!gSave.lessons[i]) { gMenus.sel = i; break; }
}
void App::openPier(int screen) {
  gSchool.clear();
  saveBook();
  gFx.wash();
  gSession.abort();
  gTrials.clear();
  gHud.show(false);
  gTaxi.free = true;
  state = TrialsS;
  gAudio.quiet = true;
  gAudio.duck(false);
  trialView = -1;
  gMenus.show((Menus::Screen)screen);
}
void App::startTrial(int k) {
  again = [this, k] { startTrial(k); };
  gMenus.hide();
  gSession.abort();
  gSchool.clear();
  gFx.wash();
  gTraffic.clear();
  gTraffic.enabled = gPeds.visible = false;
  gTrials.start(k);
  gTaxi.locked = false;
  countT = 0;
  state = TrialS;
  gHud.show(true, true);
  beginRun();
}
void App::startLesson(int k) {
  again = [this, k] { startLesson(k); };
  gMenus.hide();
  gSession.abort();
  gTrials.clear();
  gFx.wash();
  gTraffic.clear();
  gTraffic.enabled = gPeds.visible = false;
  countT = 0;
  state = SchoolS;
  gHud.show(true, true);
  beginRun();
  gSchool.start(k);
}
void App::pauseMenu() {
  if (live()) resumeTo = state;
  saveBook();
  state = PauseS;
  gAudio.engine({});
  gAudio.quiet = true;
  gAudio.duck(true);
  gInput.rumble(0, 0, 0);
  gHud.visible = false;
  gMenus.show(Menus::Pause);
}
void App::resume() {
  gMenus.hide();
  state = resumeTo;
  gHud.visible = true;
  gAudio.quiet = false;
  gAudio.duck(false);
  gInput.flush();
}
void App::help(bool from) {
  helpFromPause = from;
  gMenus.show(Menus::Help);
}
void App::closeHelp() { gMenus.show(helpFromPause ? Menus::Pause : Menus::Title); }

// -------------------------------------------------------------------- loop
void App::update(double dt) {
  gInput.poll();
  if (gInput.quit) wantQuit = true;
  if ((gInput.padLost || gInput.unfocused) && live()) pauseMenu();
  gInput.padLost = gInput.unfocused = false;
  gMenus.update(dt);
  lights();
  if (state == PauseS) return;
  Taxi &t = gTaxi;
  const State was = state;
  const bool playing = live();
  if (playing) {
    if (gInput.hit(A_PAUSE)) return pauseMenu();
    if (gInput.hit(A_MUSIC)) gHud.song(gAudio.nextTrack());
    if (gInput.hit(A_CAMERA)) camMode = (camMode + 1) % 3;
    if (gInput.hit(A_HORN)) { gAudio.horn(); gPeds.excite = 0.6; }
    if (gInput.hit(A_RESET) && countT <= 0) rescue();
  }
  time += dt;
  Control ctl;
  if (playing) ctl = bot ? bot(dt) : autopilot ? gPilot.drive(dt) : gInput.drive();
  else if (state == TitleS) ctl = gPilot.drive(dt, true);
  if (state == SchoolS) ctl = gSchool.control(ctl, dt);
  if (countT > 0 && state == PlayS) {
    double before = countT;
    countT -= dt;
    int n = (int)std::ceil(countT / 0.8);
    if (n != (int)std::ceil(before / 0.8) || before == 2.4) {
      gHud.counter(n > 0 ? std::to_string(n) : "GO!");
      gAudio.beep(n <= 0);
    }
    const Control feet = ctl; // pedals still count: rev up for a hot launch
    ctl = Control();
    ctl.throttle = feet.throttle;
    ctl.brake = feet.brake;
    if (countT <= 0) t.locked = false;
  }
  t.braking = ctl.brake > 0.1 && t.vf > 1;

  acc = std::min(acc + dt, 0.1);
  while (acc >= STEP) {
    acc -= STEP;
    wasPos = t.pos;
    wasYaw = t.yaw;
    t.step(STEP, ctl);
    ctl.dash = ctl.hop = false;
    breakProps();
  }
  V3 sim = t.pos;
  const double simYaw = t.yaw;
  if (state == PlayS && countT <= 0) gSession.update(dt, gInput.hit(A_FRENZY) || (autopilot && gSession.meter >= 1));
  else if (state == TitleS) gSession.update(dt, false);
  if (state == PlayS || state == TitleS) seaWatch(dt);
  if (state == TrialS) gTrials.update(dt);
  if (state == SchoolS) gSchool.update(dt, gInput.hit(A_FRENZY));

  gTraffic.update(dt, time, norm(cam.l - cam.p));
  t.draft(dt);
  if (gTraffic.enabled) gPeds.update(dt);
  gCustomers.update(dt, time, t.pos.x, t.pos.z);
  gProps.update(dt, t.pos);
  // Physics runs in fixed steps, so draw the cab between the last two: no judder at any frame rate.
  wasPos = wasPos + (t.pos - sim);
  wasYaw += t.yaw - simYaw;
  if (len(wasPos - t.pos) > 3) { wasPos = t.pos; wasYaw = t.yaw; }
  sim = t.pos;
  const double heading = t.yaw, part = acc / STEP;
  t.pos = wasPos + (sim - wasPos) * part;
  t.yaw = wasYaw + wrapAngle(heading - wasYaw) * part;
  t.sync(dt, time);
  trail(dt);
  contact();
  gFx.update(dt);
  dayTime(dt);
  moveCamera(dt);
  t.pos = sim;
  t.yaw = heading;
  double v = std::fabs(t.speed), slide = t.drifting ? 0.9 : clampd(std::fabs(t.slip) * 1.6 - 0.25, 0, 0.8);
  EngineState e;
  e.speed = t.speed;
  e.throttle = ctl.throttle;
  e.on = playing && state == was;
  e.skid = t.burn > 0 ? 0.8 : t.onGround && !t.inWater && v > 6 ? std::max(slide, t.braking && v > 12 ? 0.55 : 0) : 0;
  e.air = !t.onGround;
  e.dash = t.dashTime > 0 || t.boostTime > 0 || t.burn > 0;
  e.water = t.inWater && playing;
  gAudio.engine(e);
  if (playing && state == was) {
    gHud.update(dt);
    // tyres buzz through the pad while sliding
    if ((rumbleT -= dt) <= 0 && ((t.drifting && t.onGround) || t.burn > 0)) { gInput.rumble(0.1 + t.burn * 0.3, 0.22 + t.driftLevel * 0.12, 0.12); rumbleT = 0.1; }
  }
}
void App::lights() {
  uint32_t c = 0xffb000;
  if (state == PlayS) {
    const Session &S = gSession;
    if (S.frenzy()) c = 0xff2fa8;
    else if (S.clock < 10) c = 0xff1000;
    else if (S.hasRide && S.ride.dest >= 0) { double k = S.ride.time / S.ride.limit; c = k > 0.42 ? 0x20ff50 : k > 0.17 ? 0xffb000 : 0xff1000; }
  }
  gInput.light(c);
}
void App::breakProps() {
  Taxi &t = gTaxi;
  if (std::fabs(t.speed) < 2.5) return;
  gWorld.propsNear(t.pos.x, t.pos.z, 2.6, [&](Prop &p) {
    if (p.state || t.pos.y > p.y + (p.heavy || gProps.types[p.type].name == "lamp" ? 4 : 1.1) || t.pos.y < p.y - 2) return;
    double dx = p.x - t.pos.x, dz = p.z - t.pos.z, a = std::fabs(dx * t.fx() + dz * t.fz()), s = std::fabs(dx * -t.fz() + dz * t.fx());
    if (a > 2.5 + p.r || s > 1.02 + p.r) return;
    breakProp(p, t.vel.x, t.vel.z);
    double k = p.heavy ? 0.87 : 0.985;
    t.vel.x *= k;
    t.vel.z *= k;
    if (p.heavy) shake = std::max(shake, 0.3);
  });
}
void App::breakProp(Prop &p, double vx, double vz) {
  const std::string &type = gProps.types[p.type].name;
  gProps.smash(p, vx, vz);
  gAudio.smash();
  if (live()) gInput.rumble(p.heavy ? 0.6 : 0.2, 0.4, 0.1);
  if (type == "hydrant") geyser = {p.x, p.y, p.z, 6};
  std::vector<uint32_t> c = {0xdddddd, 0xffd76b};
  if (type == "palm") c = {0x46b83f, 0xa67747};
  else if (type == "tree") c = {0x58b43c, 0x74cc48};
  else if (type == "blossom") c = {0xff9fc6, 0xffc1da};
  else if (type == "pine") c = {0x2f8a4a};
  else if (type == "boxes") c = {0xc99a5e};
  else if (type == "mailbox") c = {0xffffff, 0x2360c4};
  gFx.burst(p.x, p.y + 1, p.z, 10, c, 6, 0.28);
}
/** There is no way to drive out of deep water, so put the cab back on the road. Paddling at the beach gets longer. */
void App::seaWatch(double dt) {
  wetT = gTaxi.inWater ? wetT + dt : 0;
  if (wetT < (gTaxi.pos.y < SEA - 2.2 ? 0.8 : 4)) return;
  wetT = 0;
  rescue();
  if (state == PlayS) gHud.pop("BACK ON THE ROAD!", 0x19b5fe);
}
void App::rescue() {
  Taxi &t = gTaxi;
  if (state == TrialS) return gTrials.spawn();
  if (state == SchoolS) return gSchool.showing ? gSchool.watch() : gSchool.spawn();
  Street s = nearestStreet(t.pos.x, t.pos.z);
  Along q = s.edge->at(s.s);
  // keep heading the same way, but out of the sea always face inland
  double hx = t.inWater ? (X0 + X1) / 2 - s.x : t.fx(), hz = t.inWater ? (Z0 + Z1) / 2 - s.z : t.fz();
  double way = q.dx * hx + q.dz * hz >= 0 ? 1 : -1, a = std::atan2(q.dx * way, q.dz * way);
  bool locked = t.locked, fz = t.frenzy;
  double charge = t.dashCharge;
  t.reset(s.x - cos(a) * 2.4, s.z + sin(a) * 2.4, a, terrain(s.x, s.z));
  gTraffic.clearNear(t.pos.x, t.pos.z, 16);
  t.locked = locked;
  t.frenzy = fz;
  t.dashCharge = charge;
  camSnap = true;
}
void App::trail(double dt) {
  const Taxi &t = gTaxi;
  const V3 &p = t.pos;
  double fx = t.fx(), fz = t.fz(), rx = -fz, rz = fx, v = std::fabs(t.speed);
  bool burn = t.burn > 0 || (t.onGround && !t.inWater && !t.offroad && (t.drifting || t.flick.on || std::fabs(t.slip) > 0.42 || (t.braking && v > 10)) && v > 6);
  bool go = (puff -= dt) <= 0;
  if (go) puff = 0.04;
  // a charged slide lays down paint instead of rubber, and tricks draw ribbons in the air
  const int level = t.drifting ? t.driftLevel : 0, bal = t.balance.id;
  const bool frenzy = gSession.frenzy(), painted = level > 0 || (frenzy && burn);
  const uint32_t hue = frenzy ? PAINT[(int)(time * 9) % 6] : GLOW[level];
  const int flying = t.onGround ? -1 : t.trick.id >= 0 ? t.trick.id : t.tricks.empty() ? -1 : t.tricks.back();
  for (int s = -1; s <= 1; s += 2) {
    double x = p.x - fx * 1.5 + rx * s * 0.88, z = p.z - fz * 1.5 + rz * s * 0.88, y = t.onGround ? gWorld.ground(x, z, p.y + 0.6) : p.y;
    const bool down = bal < 0 || bal == T_WHEELIE || s == -t.balance.dir;
    Ribbon q;
    if (painted) { q.color = hue; q.w = 0.24 + level * 0.05; q.strength = 0.95; }
    else if (bal >= 0) { q.color = paintOf(bal); q.w = 0.17; q.strength = 0.9; }
    else q.strength = t.drifting ? 0.55 : 0.4;
    if (v > 1 || !burn) gFx.skid(s > 0, (burn || bal >= 0) && t.onGround && down, x, y, z, rx, rz, q);
    V3 tip = t.root.point({s * 0.92, 0.75, -2.35}), up = t.root.point({0.1, 1, 0}) - t.root.point({0, 0, 0});
    gFx.skid(2 + (s > 0), flying >= 0, tip.x, tip.y, tip.z, up.x, up.z, {0.95, s > 0 ? paintOf(flying) : 0xfff4dcu, 1.1, 0.17, up.y});
    if (!go) continue;
    if (burn) gFx.smoke(x, y + 0.2, z, t.vel.x, t.vel.z, painted ? hue : 0xffffff, t.burn > 0 ? 1.2 + t.burn : 1);
    if (level > 0) gFx.spawn(x, y + 0.15, z, t.vel.x * 0.4 + rnd(5), 2 + rnd() * 3, t.vel.z * 0.4 + rnd(5), 0.2, 0.4, hue, {0, 1, 15, 1});
    if (t.draftT > 0.15) gFx.spawn(p.x + fx * 7 + rx * s * 1.5, p.y + 0.6 + rnd(), p.z + fz * 7 + rz * s * 1.5, t.vel.x * 0.55, 0, t.vel.z * 0.55, 0.18, 0.35, 0xffffff, {0, 0.4 + t.draftT * 0.5, 0, 1});
    if (t.onGround && t.offroad && v > 9 && !t.inWater) gFx.smoke(x, y + 0.2, z, t.vel.x, t.vel.z, p.x < BEACH_EDGE ? 0xf0d9a2 : 0xb9cf8a, 0.8);
    if (t.onGround && p.y < 0.4 && p.y > -2 && v > 5 && !t.free) gFx.spawn(x, 0.3, z, rx * s * 5 + t.vel.x * 0.3, 4 + rnd() * 4, rz * s * 5 + t.vel.z * 0.3, 0.5, 0.6, 0xffffff, {0, 0.8, 16, 1});
    if (t.dashTime > 0 || t.boostTime > 0 || t.frenzy) {
      static const uint32_t F[] = {0xff2fa8, 0xffe52e, 0x19e3ff};
      uint32_t c = t.frenzy ? F[pick(3)] : rnd() < 0.5 ? 0xff8a1f : 0xffe52e;
      gFx.spawn(p.x - fx * 2.7 + rx * s * 0.6, p.y + 0.45, p.z - fz * 2.7 + rz * s * 0.6, t.vel.x * 0.88, 0.5, t.vel.z * 0.88, 0.55, 0.28, c, {-1, 0.95, 0, 1});
    }
  }
  if (geyser.t > 0) {
    geyser.t -= dt;
    if (go) for (int i = 0; i < 3; i++) gFx.spawn(geyser.x, geyser.y + 0.3, geyser.z, rnd(2.5), 11 + rnd() * 4, rnd(2.5), 0.5, 1, i ? 0xffffff : 0xa5e8ff, {0, 0.75, 17, 0.2});
  }
  // the park pond
  if (go && v > 4 && t.onGround && std::hypot(p.x - colX[7], p.z - rowZ[3]) < 13)
    for (int s = -1; s <= 1; s += 2) gFx.spawn(p.x, p.y + 0.2, p.z, rx * s * 6, 5 + rnd() * 3, rz * s * 6, 0.6, 0.6, 0xd9f6ff, {0, 0.85, 16, 1});
}
/** Soft shadows under the cab and the traffic near the camera. */
void App::contact() {
  const Taxi &t = gTaxi;
  gR.contacts.clear();
  double g = t.onGround ? t.pos.y : std::min(t.lastG, t.pos.y);
  if (!t.inWater) gFx.shade(t.pos.x, g + t.curbY, t.pos.z, t.yaw, t.onGround ? t.pitch : 0, t.onGround ? t.roll : 0, 2, 4.9, t.pos.y - g);
  if (!gTraffic.enabled) return;
  for (const Car &c : gTraffic.cars) {
    if (std::fabs(c.x - gR.cam.pos.x) > 150 || std::fabs(c.z - gR.cam.pos.z) > 150) continue;
    const CarType &T = gTraffic.type(c);
    bool hit = c.state == Car::Hit;
    double y = hit ? gWorld.ground(c.x, c.z, c.y + 0.5) : c.y;
    gFx.shade(c.x, y, c.z, c.yaw, hit ? 0 : c.pitch, 0, T.half * 2 * c.grow, T.len * c.grow, std::max(0., c.y - y));
  }
}
void App::dayTime(double dt) {
  const Session &S = gSession;
  double t = 0.12;
  if (fixedTod >= 0) t = fixedTod;
  else if ((state == PlayS || state == OverS) && !gTaxi.free) {
    const Mode &m = MODES[S.mode];
    if (S.mode == 4) t = 0.5 - 0.5 * cos(S.elapsed / 420 * PI);
    else if (S.mode == 0) t = std::min(1., S.elapsed / 260);
    else t = std::min(1., S.elapsed / m.time * (m.time > 400 ? 1 : 0.72));
  } else if (state == TrialS || state == TrialsS || state == SchoolS || state == OverS) t = 0.45;
  tod = tod < 0 || std::fabs(tod - t) > 0.15 ? t : lerp(tod, t, damp(1, dt));
  gSky.setTime(tod);
}
void App::moveCamera(double dt) {
  const Taxi &t = gTaxi;
  const V3 &p = t.pos;
  double v = std::fabs(t.speed), fov = 62;
  if (state == TitleS) fov = cinematic(dt);
  else if (state == DriverS) {
    double a = time * 0.35;
    // keep the cab on the open side of the panel
    cam.p = {p.x + sin(a) * 7.6, p.y + 2.2, p.z + cos(a) * 7.6};
    cam.l = {p.x - cos(a) * 2, p.y + 0.8, p.z + sin(a) * 2};
    fov = 48;
  } else if (state == TrialsS) {
    double x = 3200 + (atSchool ? SCHOOL_K : clampd(gMenus.sel, 0, 5)) * 700, a = time * 0.12;
    trialView = trialView < 0 || std::fabs(trialView - x) > 1500 ? x : lerp(trialView, x, damp(3, dt));
    cam.p = {trialView + sin(a) * 90 + 10, 62, cos(a) * 120};
    cam.l = {trialView - cos(a) * 32, 8, sin(a) * 32};
    fov = 60;
  } else {
    double vyaw = v > 5 && t.vf > 0 ? std::atan2(t.vel.x, t.vel.z) : t.yaw, want = t.yaw + wrapAngle(vyaw - t.yaw) * 0.55;
    if (camSnap) { cam.yaw = t.yaw; cam.y = p.y; cam.slope = 0; }
    cam.yaw += wrapAngle(want - cam.yaw) * damp(state == OverS ? 1 : 6.5, dt);
    if (state == OverS) cam.yaw += dt * 0.35;
    cam.y += (p.y - cam.y) * damp(p.y > cam.y ? 7 : 9, dt);
    cam.y = clampd(cam.y, p.y - 3, p.y + 3);
    bool far_ = camMode == 1;
    // step back to show off a trick
    airCam = lerp(airCam, t.trick.id >= 0 || !t.tricks.empty() ? 1 : 0, damp(t.trick.id >= 0 ? 6 : 3, dt));
    double D = (far_ ? 10.5 : 7.3) + clampd(v / 58, 0, 1) * 1.1 + (t.dashTime > 0 ? 0.9 : 0) + airCam * 1.7, H = (far_ ? 4.6 : 2.95) + airCam * 0.5, sx = sin(cam.yaw), sz = cos(cam.yaw);
    if (camMode == 2) {
      cam.p = {p.x + t.fx() * 0.75, p.y + 1.75, p.z + t.fz() * 0.75};
      cam.l = {p.x + t.fx() * 14, p.y + 1.2 - t.pitch * 13, p.z + t.fz() * 14};
    } else {
      // look along the slope so crests and dips stay readable
      double slope = t.onGround ? clampd(t.vel.y / std::max(v, 8.), -0.3, 0.3) : clampd(t.vel.y / std::max(v, 14.), -0.3, 0.2);
      cam.slope = lerp(cam.slope, slope, damp(4, dt));
      double open = gWorld.sweep({p.x, cam.y + 1.6, p.z}, {p.x - sx * D, cam.y + H, p.z - sz * D});
      cam.dist = camSnap ? D * open : lerp(cam.dist, std::max(2.6, D * open), damp(open < 1 ? 14 : 4, dt));
      D = cam.dist;
      cam.p = {p.x - sx * D, cam.y + H * (0.55 + 0.45 * (D / 7.3)) - cam.slope * D * 0.75, p.z - sz * D};
      cam.p.y = std::max(cam.p.y, std::max(terrain(cam.p.x, cam.p.z), -9.) + 0.7);
      double ahead = 5 + v * 0.06;
      cam.l = {p.x + sx * ahead, cam.y + 1.25 + cam.slope * ahead * 0.8, p.z + sz * ahead};
    }
    fov = 60 + clampd(v / 60, 0, 1.2) * 19 + (t.dashTime > 0 ? 7 : t.boostTime > 0 ? 5 : 0);
    if (countT > 0 && state == PlayS) { // swoop in during the countdown
      double k = clampd(countT / 2.4, 0, 1), a = cam.yaw + 2.6 * k * k;
      cam.p = {p.x - sin(a) * (7.3 + k * 4), p.y + 2.95 + k * 3, p.z - cos(a) * (7.3 + k * 4)};
    }
  }
  shake = std::max(0., shake - dt * 2.2);
  double s = shake * shake * 0.5;
  Camera &c = gR.cam;
  c.pos = cam.p + V3{rnd(s), rnd(s), rnd(s)};
  c.at = cam.l;
  c.roll = live() ? clampd(-t.yawRate * v * 0.0009, -0.05, 0.05) : 0;
  c.fov = cam.fov = camSnap ? fov : lerp(cam.fov, fov, damp(5, dt));
  c.aspect = (double)gR.outW / gR.outH;
  camSnap = false;
  PostParams &u = gR.post;
  const bool drive = live();
  const double rush = t.dashTime > 0 ? 1 : t.boostTime > 0 ? 0.75 : 0;
  u.blur = drive || state == TitleS ? (float)(clampd((v - 30) / 30, 0, 1) * 0.8 + rush * 0.6) : 0;
  u.warp = drive ? (float)lerp(u.warp, rush > 0 ? rush : gSession.frenzy() ? 0.55 : 0, damp(9, dt)) : 0;
  u.time = (float)std::fmod(time, 100);
  u.wet = (float)lerp(u.wet, c.pos.y < SEA - 0.1 && !t.free ? 1 : 0, damp(9, dt));
}
/** Attract-mode camera: a rotating set of shots around the computer driver. */
double App::cinematic(double dt) {
  const Taxi &t = gTaxi;
  const V3 &p = t.pos;
  if (shot.t <= 0) {
    static const double T[] = {8, 5, 7, 5};
    shot.n++;
    int k = shot.k = shot.n % 4;
    double side = k == 1 ? 6.5 : -7;
    shot.t = T[k];
    shot.at = {p.x + t.fx() * 34 - t.fz() * side, 0, p.z + t.fz() * 34 + t.fx() * side};
    shot.at.y = gWorld.ground(shot.at.x, shot.at.z, p.y + 8) + (k == 1 ? 1.2 : 2.2);
    shot.cut = true;
  }
  shot.t -= dt;
  int k = shot.k;
  if (k == 0 || k == 2) {
    double a = t.yaw + (k == 0 ? 2.55 + (8 - shot.t) * 0.13 : PI - 0.75 - (7 - shot.t) * 0.12), d = k == 0 ? 9.5 : 11;
    V3 q{p.x + sin(a) * d, p.y + (k == 0 ? 2.4 : 5.5), p.z + cos(a) * d};
    double open = std::max(0.35, gWorld.sweep({p.x, p.y + 1.6, p.z}, q)), f = shot.cut ? 1 : damp(7, dt);
    V3 goal{p.x + (q.x - p.x) * open, std::max(q.y, terrain(q.x, q.z) + 1), p.z + (q.z - p.z) * open};
    cam.p = cam.p + (goal - cam.p) * f;
  } else {
    cam.p = shot.at;
    if (std::hypot(p.x - shot.at.x, p.z - shot.at.z) > 75) shot.t = 0;
  }
  cam.l = {p.x + t.fx() * 2.2, p.y + 1.1, p.z + t.fz() * 2.2};
  if (shot.cut) camSnap = true;
  shot.cut = false;
  return k == 0 ? 58 : k == 1 ? 44 : 60;
}

void App::draw(double dt) {
  static const Model city = gR.model("city");
  const Taxi &t = gTaxi;
  gR.begin();
  gR.time = time;
  gR.ringScroll = (float)std::fmod(time * 0.12, 1);
  gR.add(city, Mat());
  gSky.draw(time);
  gProps.draw();
  gTraffic.draw();
  gPeds.draw(time);
  gCustomers.draw(time, t.pos.x, t.pos.z, !gSession.hasRide && state != DriverS && state != TrialsS);
  gSession.draw();
  gTrials.draw(time);
  gSchool.draw();
  if (state != TrialsS) {
    // the hood camera sits inside the cab, so hide it there
    if (!(camMode == 2 && live() && countT <= 0)) gTaxi.draw(gSky.lit);
  }
  gFx.draw();
  gR.draw();
  // guidance arrow, drawn over everything
  const Session &S = gSession;
  if ((state == PlayS || state == PauseS) && S.hasRide && S.ride.dest >= 0) {
    const Ride &r = S.ride;
    const Zone &z = landmarks[r.dest].zone;
    double tx = z.x, tz = z.z;
    if (std::hypot(tx - t.pos.x, tz - t.pos.z) > 60)
      for (size_t i = 1; i < r.route.size(); i++) // aim at the next corner once it is far enough away, otherwise the one after
        if (std::hypot(r.route[i].x - t.pos.x, r.route[i].z - t.pos.z) > 26) { tx = r.route[i].x; tz = r.route[i].z; break; }
    double rel = wrapAngle(std::atan2(tx - t.pos.x, tz - t.pos.z) - std::atan2(cam.l.x - cam.p.x, cam.l.z - cam.p.z));
    arrowYaw = wrapAngle(arrowYaw + wrapAngle(rel - arrowYaw) * damp(10, dt));
    double k = r.time / r.limit;
    if (state == PlayS) gR.overlayArrow(arrowYaw, sin(time * 5) * 0.07, rgb(k > 0.42 ? 0x39e36b : k > 0.17 ? 0xffc400 : 0xff3b1d), 960, 98, 190);
  }
  gHud.draw();
  gMenus.draw();
  gR.drawUi();
}
void App::frame(double raw) {
  double dt = clampd(raw, 0.001, 0.1);
  fps = lerp(fps, 1 / std::max(raw, 0.001), 0.05);
  update(dt);
  draw(dt);
  // Auto quality: trade resolution for smoothness when the frame rate sags.
  if (gSave.quality == 0 && time > 3) {
    slow = fps < 54 ? slow + dt : std::max(0., slow - dt);
    if (slow > 2 && autoStep < 4) {
      autoStep++;
      applyQuality();
      logf("graphics: stepping down to %d lines%s", gR.h, gR.bloom ? "" : ", no bloom");
    }
  }
}
