// Stunt school: the instructor shows a trick, then you do it.
#include "audio.h"
#include "game.h"
#include "hud.h"
#include "pack.h"
#include "save.h"
School gSchool;
std::vector<Trick> gTricks;
const uint32_t PAINT[6] = {0xff2fa8, 0x19e3ff, 0xffd21f, 0x39e36b, 0x8f5bff, 0xff6a2a}, GLOW[4] = {0x17130d, 0x19e3ff, 0xff2fa8, 0xffd21f};
uint32_t paintOf(int k) { return PAINT[std::max(0, k) % 6]; }
static constexpr double Y = 14, OX = 3200 + SCHOOL_K * 700;
enum { UP, DOWN, LEFT_, RIGHT_, DRIFT, DASH, HOP };

/** The list baked from src/game/tricks.js. */
void loadTricks() {
  static const char *ACT[] = {"up", "down", "left", "right", "drift", "dash", "hop"};
  for (auto &r : gPack.rows("trick")) {
    Trick t;
    t.id = r[0]; t.name = r[1]; t.pts = num(r[2]); t.how = r[3]; t.keys = r[4];
    for (size_t i = 0; i < 4; i++) t.at[i] = num(r[5 + i]);
    // "up 0 3; hop 1"
    const std::string &d = r[9];
    for (size_t a = 0; a < d.size() && d != "-";) {
      size_t e = std::min(d.find(';', a), d.size());
      char act[12] = {};
      double from = 0, to = -1;
      if (sscanf(d.substr(a, e - a).c_str(), " %11s %lf %lf", act, &from, &to) >= 2)
        for (int i = 0; i < 7; i++) if (!strcmp(act, ACT[i])) t.demo.push_back({i, from, to});
      a = e + 1;
    }
    gTricks.push_back(t);
  }
}
Control demoAt(const std::vector<Press> &d, double t, double dt) {
  auto on = [&](int a) { for (const Press &p : d) if (p.act == a && p.to >= 0 && t >= p.from && t < p.to) return true; return false; };
  auto tap = [&](int a) { for (const Press &p : d) if (p.act == a && p.to < 0 && t >= p.from && t - dt < p.from) return true; return false; };
  Control c;
  c.throttle = on(UP);
  c.brake = on(DOWN);
  c.steer = on(RIGHT_) - on(LEFT_);
  c.drift = on(DRIFT);
  c.dash = tap(DASH);
  c.hop = tap(HOP);
  return c;
}

void School::start(int n) {
  *this = School();
  k = n;
  running = true;
  watch();
}
/** Let the instructor drive. */
void School::watch() {
  showing = !trick().demo.empty();
  t = -0.7;
  spawn();
  end = 0;
  for (const Press &p : trick().demo) end = std::max({end, p.from + 1, p.to + 0.7});
}
void School::spawn() {
  const double *a = trick().at;
  gTaxi.free = true;
  gTaxi.reset(OX + a[0], a[1], a[2], Y);
  gTaxi.vel = {sin(a[2]) * a[3], 0, cos(a[2]) * a[3]};
  paceT = 0;
  extern void snapCamera();
  snapCamera();
}
/** Who is driving this frame? */
Control School::control(const Control &mine, double dt) {
  if (!showing) return ctl = mine;
  if (t > 0.2 && (mine.hop || mine.dash)) {
    yourTurn();
    return ctl = Control();
  }
  ctl = t < 0 ? Control() : demoAt(trick().demo, t, dt);
  t += dt;
  Control now = ctl;
  if (t > end) yourTurn();
  return now;
}
void School::yourTurn() {
  showing = false;
  spawn();
  gHud.pop("YOUR TURN!", 0x39e36b);
  gAudio.beep(true);
}
void School::event(const Event &e) {
  if (!running || wait > 0) return;
  // air tricks only count once all four wheels are down
  const bool hit = e.t == Ev::Land ? std::find(e.tricks.begin(), e.tricks.end(), k) != e.tricks.end() : e.t == Ev::Trick && !e.air && e.id == k;
  if (showing) {
    shown += hit;
    return;
  }
  if (e.t == Ev::Bail) gHud.pop("WIPEOUT! TRICK EARLIER", 0xff8a1f);
  if (k == T_MEDLEY) {
    if (e.t == Ev::Crash || e.t == Ev::Bail) seen.clear();
    std::vector<int> add;
    if (e.t == Ev::Land) add = e.tricks;
    else if (e.t == Ev::Trick && !e.air) add = {e.id};
    for (int id : add) {
      gap = 7;
      if (std::find(seen.begin(), seen.end(), id) == seen.end()) seen.push_back(id);
    }
    count = (int)seen.size();
    if (!add.empty()) gAudio.coin(count * 2);
    if (count >= 5) pass();
    return;
  }
  if (!hit) return;
  count++;
  gAudio.coin(count * 3);
  if (count >= NEED) pass();
  else gHud.pop(pick(2) ? "NICE! ONCE MORE" : "THAT IS IT! AGAIN", 0xffe52e);
}
void School::pass() {
  wait = 1.9;
  gSave.lessons[k] = true;
  gSave.store();
  gHud.pop(k == T_MEDLEY ? "GRADUATED!" : "LESSON LEARNED!", 0xff2fa8, true);
  gAudio.fanfare();
  gFx.burst(gTaxi.pos.x, gTaxi.pos.y + 2, gTaxi.pos.z, 60, {0xffe52e, 0x39e36b, 0xff5dae, 0x19b5fe, 0xffffff}, 9, 0.34);
}
void School::update(double dt, bool again) {
  if (!running) return;
  if (wait > 0 && (wait -= dt) <= 0) {
    extern void onLessonOver(int next);
    onLessonOver(k == T_MEDLEY ? -1 : k + 1);
    return;
  }
  if (again && wait <= 0 && !trick().demo.empty()) watch();
  if (k == T_MEDLEY && gap > 0 && (gap -= dt) <= 0) {
    seen.clear();
    count = 0;
  }
  if (gTaxi.pos.y < 0) {
    gFx.splash(gTaxi.pos.x, gTaxi.pos.z, 1.4);
    gAudio.splash();
    showing ? watch() : spawn();
  }
  if (k == T_DRAFT) drivePace(dt);
}
/** The pace car laps the yard: up the right side, round the top, down the left, round the bottom. */
void School::drivePace(double dt) {
  const double R = 36, H = 100, V = 16, lap = 4 * H + TAU * R;
  paceT += dt;
  double s = std::fmod(paceT * V + 18, lap);
  if (s < 2 * H) { px = 40; pz = s - H; pyaw = 0; }
  else if ((s -= 2 * H) < PI * R) { px = 40 - R + R * cos(s / R); pz = H + R * sin(s / R); pyaw = -s / R; }
  else if ((s -= PI * R) < 2 * H) { px = 40 - 2 * R; pz = H - s; pyaw = PI; }
  else { s -= 2 * H; px = 40 - R - R * cos(s / R); pz = -H - R * sin(s / R); pyaw = PI - s / R; }
  px += OX;
  pyaw = wrapAngle(pyaw);
  Taxi &c = gTaxi;
  c.tow(px, pz, pyaw, V);
  // solid enough to nudge
  double dx = c.pos.x - px, dz = c.pos.z - pz, d = std::hypot(dx, dz);
  if (d < 2.6 && c.pos.y < Y + 1.6) {
    if (d == 0) d = 1;
    c.pos.x += dx / d * (2.6 - d);
    c.pos.z += dz / d * (2.6 - d);
    c.vel = c.vel * std::exp(-6 * dt);
  }
}
void School::draw() {
  if (!running || k != T_DRAFT) return;
  static const CarType *van = nullptr;
  if (!van) {
    van = &gTraffic.types[0];
    for (const CarType &c : gTraffic.types) if (c.name == "van") van = &c;
  }
  Mat m = Mat::move(px, Y, pz) * Mat::ry(pyaw);
  gR.add(van->paint, m, rgb(0x19c3b2));
  gR.add(van->trim, m);
}
