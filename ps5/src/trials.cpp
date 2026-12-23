// Stunt Pier: six bite-size trials on platforms out at sea.
#include "audio.h"
#include "game.h"
#include "hud.h"
#include "save.h"
Trials gTrials;
static constexpr double Y = 14;
const Trial TRIALS[6] = {
  {"jump", "Moon Shot", "Fly at least 75 m off the big ramp", 25, "Dash just before the lip.", 75},
  {"pins", "Ten Pin Taxi", "Knock down all ten giant pins", 25, "Three passes beats one perfect hit.", 10},
  {"pop", "Pop Quiz", "Burst all 16 balloons", 50, "Some float high. Hop into them.", 16},
  {"drift", "Slide School", "Drift 300 m in total", 40, "Hold drift and keep the gas down.", 300},
  {"rope", "High Wire", "Reach the gold ring without falling", 45, "Slow is smooth. Smooth is dry.", 1},
  {"hop", "Skip Stones", "Hop the platforms to the gold ring", 40, "Hop at the edge, dash in the air.", 1},
};
enum { JUMP, PINS, POP, DRIFT, ROPE, HOP };
static double OX(int k) { return 3200 + k * 700; }
static const double START[6][4] = {{0, -192, 0, Y + 26}, {0, -82, 0, Y}, {-38, -38, .78, Y}, {-38, -38, .78, Y}, {0, -86, 0, Y}, {0, -94, 0, Y}};

void Trials::start(int n) {
  *this = Trials();
  k = n;
  running = true;
  clock = TRIALS[k].time;
  double ox = OX(k);
  spawn();
  if (k == PINS)
    for (int r = 0; r < 4; r++)
      for (int i = 0; i <= r; i++) objs.push_back({Obj::Pin, ox + (i - r / 2.0) * 4.2, Y, 28 + r * 4.0});
  if (k == POP) {
    static const uint32_t cols[] = {0xff4b33, 0xffc400, 0x19b5fe, 0xff5dae, 0x36c46b};
    Rng rng(12);
    for (int i = 0; i < 16; i++) {
      double a = i / 16.0 * TAU, r = 16 + rng() * 24;
      objs.push_back({Obj::Balloon, ox + cos(a) * r, Y + (i % 4 == 3 ? 4.1 : 1.6), sin(a) * r, cols[i % 5]});
    }
  }
  if (k == ROPE) objs.push_back({Obj::Ring, ox - 12, Y + 3.2, 85});
  if (k == HOP) objs.push_back({Obj::Ring, ox, Y + 0.2, 114});
}
void Trials::spawn() {
  const double *s = START[k];
  gTaxi.free = true;
  gTaxi.reset(OX(k) + s[0], s[1], s[2], s[3]);
  extern void snapCamera();
  snapCamera();
}
void Trials::clear() {
  objs.clear();
  running = false;
}
void Trials::event(const Event &e) {
  if (!running) return;
  if (e.t == Ev::DriftEnd && k == DRIFT) progress += e.dist;
  if (e.t == Ev::Land && k == JUMP && gTaxi.pos.z > 15) {
    progress = std::max(progress, e.dist);
    landed = 1.2;
  }
}
void Trials::update(double dt) {
  if (!running) return;
  Taxi &t = gTaxi;
  if (!used) {
    if (std::fabs(t.speed) <= 1) return;
    used = true;
  }
  double was = clock;
  clock -= dt;
  if (clock < 6 && std::ceil(clock) < std::ceil(was) && clock > 0) gAudio.beep(false);
  if (t.pos.y < -0.5) { // splashdown: back to the start, clock keeps running
    gFx.splash(t.pos.x, t.pos.z, 1.4);
    gAudio.splash();
    gHud.pop("SPLASH!", 0x19b5fe);
    spawn();
    if (k == JUMP) progress = 0;
  }
  for (Obj &o : objs) {
    double dx = o.x - t.pos.x, dy = o.y - t.pos.y, dz = o.z - t.pos.z, d = std::hypot(dx, dz);
    if (o.kind == Obj::Pin) {
      if (!o.hit && d < 2.4 && std::fabs(dy) < 5) topple(o, t.vel.x, t.vel.z);
      if (!o.hit) continue;
      o.vy -= 26 * dt;
      o.x += o.vx * dt;
      o.y = std::max(std::fabs(o.x - OX(k)) < 13 && o.z < 70 ? Y : -80, o.y + o.vy * dt);
      if (o.y == Y) {
        o.vy = 0;
        o.vx *= std::exp(-1.6 * dt);
        o.vz *= std::exp(-1.6 * dt);
      }
      o.z += o.vz * dt;
      o.a = std::min(1.45, o.a + 5 * dt);
      if (std::hypot(o.vx, o.vz) > 3)
        for (Obj &q : objs) if (!q.hit && std::hypot(q.x - o.x, q.z - o.z) < 2.1) topple(q, o.vx * 0.85, o.vz * 0.85);
    } else if (o.kind == Obj::Balloon) {
      if (!o.gone && d < 2.6 && dy < 2.9 && dy > -1.8) {
        o.gone = true;
        progress++;
        gAudio.smash();
        gAudio.coin((int)progress);
        gFx.burst(o.x, o.y, o.z, 24, {o.color, 0xffffff}, 7, 0.3);
      }
    } else if (d < 4 && std::fabs(dy) < 6) progress = 1;
  }
  live = k == DRIFT && t.drifting ? progress + t.driftDist : progress;
  if (live >= TRIALS[k].target) return end(true);
  if (k == JUMP && landed > 0 && (landed -= dt) <= 0) {
    landed = 0;
    gHud.pop(fmt("%d m. NEED 75", (int)std::lround(progress)), 0xff8a1f);
    spawn();
    progress = 0;
  }
  if (clock <= 0) end(false);
}
void Trials::topple(Obj &o, double vx, double vz) {
  double l = std::hypot(vx, vz);
  if (l == 0) l = 1;
  o.hit = true;
  o.vx = vx * 0.75 + rnd(6);
  o.vz = vz * 0.75 + rnd(6);
  o.vy = 5;
  o.ax = vz / l;
  o.az = -vx / l;
  progress++;
  gAudio.smash();
  gFx.sparks(o.x, o.y + 2, o.z, 8, 0xffffff, 6);
}
void Trials::end(bool good) {
  running = false;
  over = true;
  ok = good;
  if (ok) {
    double left = std::max(0., clock), &best = gSave.trials[k];
    record = best < 0 || left > best;
    if (record) {
      best = left;
      gSave.store();
    }
  }
  extern void onTrialOver();
  onTrialOver();
}
void Trials::draw(double time) {
  static const Model pin = gR.model("pin"), bal = gR.model("tballoon"), ring = gR.model("torus");
  for (const Obj &o : objs) {
    if (o.kind == Obj::Pin) gR.add(pin, Mat::move(o.x, o.y + (o.a > 0.7 ? 0.8 : 0), o.z) * Mat::axis(o.ax, 0, o.az, o.a));
    else if (o.kind == Obj::Balloon) { if (!o.gone) gR.add(bal, Mat::move(o.x, o.y + sin(clock * 2 + o.x) * 0.2, o.z), rgb(o.color)); }
    else gR.add(ring, Mat::move(o.x, o.y, o.z) * Mat::ry(time * 1.5), rgb(0xffc400));
  }
}
