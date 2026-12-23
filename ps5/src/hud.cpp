#include "hud.h"
#include "game.h"
#include "pack.h"
#include "ui.h"
Hud gHud;
static constexpr double E = 24; // one "em": every size below is a multiple of it
static constexpr TextStyle OUT{0.085}, FINE{0.13}, DIGITS{0.085, INK, true};

void Hud::show(bool on, bool t) {
  double s = shown;
  *this = Hud();
  shown = s;
  visible = on;
  trial = t;
}
void Hud::pop(const std::string &t, uint32_t c, bool big) {
  Line l;
  l.a = t; l.color = c; l.big = big; l.t = 0;
  pops.insert(pops.begin(), l);
  if (pops.size() > 3) pops.pop_back();
}
void Hud::flash(const std::string &n) { airL = Line(); airL.a = n; airL.t = 0; }
void Hud::stunt(const std::string &n, int combo, const std::string &tip) {
  stuntL = Line();
  stuntL.a = n;
  stuntL.b = (combo > 1 ? fmt("x%d  ", combo) : "") + tip;
  stuntL.t = 0;
}
void Hud::paid(const std::string &g, uint32_t c, double total) { paidL = Line(); paidL.a = g; paidL.b = money(total); paidL.color = c; paidL.t = 0; }
void Hud::time(const std::string &t) { timeL = Line(); timeL.a = t; timeL.t = 0; }
void Hud::say(const std::string &w, const std::string &t) { sayL = Line(); sayL.a = w + ":"; sayL.b = t; sayL.t = 0; }
void Hud::counter(const std::string &t) { countL = Line(); countL.a = t; countL.t = 0; }
void Hud::song(const std::string &n) { songL = Line(); songL.a = "Now playing: " + n; songL.t = 0; }
void Hud::update(double dt) {
  for (Line &l : pops) l.t += dt;
  while (!pops.empty() && pops.back().t > (pops.back().big ? 2.3 : 1.7)) pops.pop_back();
  for (Line *l : {&stuntL, &paidL, &timeL, &sayL, &countL, &songL, &airL}) l->t += dt;
  const Control &h = gSchool.ctl;
  const bool use[7] = {h.throttle > 0.2, h.brake > 0.2, h.steer < -0.25, h.steer > 0.25, h.drift, h.dash, h.hop};
  for (int i = 0; i < 7; i++) lit[i] = use[i] ? 0 : lit[i] + dt;
  const double c = gSession.cash;
  shown = c < shown ? c : shown + (c - shown) * std::min(1., dt * 7);
  if (c - shown < 1) shown = c;
  clockT += dt;
}
/** Slams in, holds, then floats away. Returns false when finished. */
static bool slam(double t, double dur, double em) {
  double k = t / dur;
  if (k >= 1) return false;
  double s = 1, r = -3, a = 1, y = 0;
  if (k < 0.14) {
    double u = k / 0.14, e = 1 - std::pow(1 - u, 3) + sin(u * PI) * 0.12; // small overshoot
    s = lerp(2.4, 1, e);
    r = lerp(-9, -3, e);
    a = std::min(1., u * 1.6);
  } else if (k > 0.78) {
    double u = smooth01((k - 0.78) / 0.22);
    y = -1.6 * em * u;
    a = 1 - u;
  }
  gUi.move(0, y);
  gUi.rotate(r);
  gUi.scale(s);
  gUi.fade(a);
  return true;
}
void Hud::drawMap() {
  static const auto &m = gPack.rows("map")[0];
  static const double ox = num(m[0]), oz = num(m[1]), mw = num(m[2]), mh = num(m[3]);
  const double R = 6.25 * E, cx = 1.2 * E + R, cy = 1080 - 1.2 * E - R, k = R / 125, z = 0.62 * k, py = cy + 26 * k;
  const Taxi &t = gTaxi;
  const double a = t.yaw + PI, c = cos(a), s = sin(a);
  auto P = [&](double x, double w) { double dx = (x - t.pos.x) * z, dy = (w - t.pos.z) * z; return V2{cx + dx * c - dy * s, py + dx * s + dy * c}; };
  gUi.disc(cx, cy, R + 6, INK);
  gUi.disc(cx, cy, R, 0x39a9d6);
  gUi.clip(cx, cy, R);
  V2 p[4], uv[4];
  const int sx[4] = {-1, 1, 1, -1}, sy[4] = {-1, -1, 1, 1};
  for (int i = 0; i < 4; i++) {
    p[i] = {cx + sx[i] * R, cy + sy[i] * R};
    double dx = p[i].x - cx, dy = p[i].z - py, wx = (dx * c + dy * s) / z + t.pos.x, wz = (-dx * s + dy * c) / z + t.pos.z;
    uv[i] = {(wx - ox) / mw, (wz - oz) / mh};
  }
  gUi.map(p, uv);
  auto dot = [&](double x, double w, double r, uint32_t col) { V2 q = P(x, w); gUi.disc(q.x, q.z, r * z, INK); gUi.disc(q.x, q.z, (r - 3.4) * z, col); };
  const Session &S = gSession;
  if (S.hasRide && S.ride.dest >= 0) {
    const Route &r = S.ride.route;
    for (int pass = 0; pass < 2; pass++) {
      V2 q = P(t.pos.x, t.pos.z);
      double w = (pass ? 9 : 15) * z;
      Ink col = pass ? PINK : INK;
      for (size_t i = 1; i < r.size(); i++) {
        V2 n = P(r[i].x, r[i].z);
        gUi.line(q.x, q.z, n.x, n.z, w, col);
        gUi.disc(n.x, n.z, w / 2, col);
        q = n;
      }
    }
    const Zone &d = landmarks[S.ride.dest].zone;
    dot(d.x, d.z, 17 + sin(S.elapsed * 6) * 4, GREEN);
  } else for (const Customer &u : gCustomers.active) dot(gCustomers.spots[u.spot].cx, gCustomers.spots[u.spot].cz, u.tier > 1 || u.party ? 12 : 10, u.color);
  gUi.clip(0, 0, 0);
  if (S.hasRide && S.ride.dest >= 0) { // pointer on the rim when the target is off the map
    const Zone &d = landmarks[S.ride.dest].zone;
    V2 q = P(d.x, d.z);
    double dx = q.x - cx, dy = q.z - cy, l = std::hypot(dx, dy);
    if (l > 112 * k) {
      double x = cx + dx / l * 108 * k, y = cy + dy / l * 108 * k;
      gUi.disc(x, y, 13 * k, INK);
      gUi.disc(x, y, 9 * k, GREEN);
    }
  }
  for (int pass = 0; pass < 2; pass++) {
    double e = pass ? 1 : 1.5;
    V2 l[4] = {{cx, py - 15 * k * e}, {cx, py + 5 * k * (pass ? 1 : 1.9)}, {cx - 11 * k * e, py + 11 * k * e}, {cx - 11 * k * e, py + 11 * k * e}}, r[4] = {l[0], l[1], {cx + 11 * k * e, l[2].z}, {cx + 11 * k * e, l[2].z}};
    gUi.quad(l, pass ? RED : INK);
    gUi.quad(r, pass ? RED : INK);
  }
}
void Hud::drawGauges() {
  const Taxi &t = gTaxi;
  double mph = std::fabs(t.speed) * 2.237, R = 5.5 * E, cx = 1920 - 1.2 * E - 6.25 * E, cy = 1080 - 1 * E - 5.75 * E;
  gUi.disc(cx, cy, R, {INK, 0.74});
  gUi.arc(cx, cy, R, R * 0.818, 2.26, mph / 160, t.dashTime > 0 ? PINK : mph > 110 ? RED : YELLOW, {WHITE, 0.2});
  gUi.text(DISPLAY, 2.8 * E, cx, cy + 0.75 * E, fmt("%d", (int)std::lround(mph)), WHITE, CENTER, OUT);
  gUi.text(DISPLAY, 0.95 * E, cx, cy + 2.2 * E, "MPH", WHITE, CENTER, FINE);
  // meters
  double w = 11.5 * E, h = 1.7 * E, x = 1920 - 14.6 * E - w, y = 1080 - 1.8 * E - h;
  auto meter = [&](double y, double k, bool full, bool frenzy, const char *name, Icon key, const std::string &note, bool link = false) {
    gUi.push();
    gUi.move(x + w / 2, y + h / 2);
    gUi.skew(8);
    gUi.move(-w / 2, -h / 2);
    if (link) gUi.rect(-7, -7, w + 14, h + 14, PINK);
    gUi.rect(0, 0, w, h, INK);
    double b = 4, iw = (w - 2 * b) * clampd(k, 0, 1);
    bool lit = full && std::fmod(clockT, 0.36) < 0.18;
    if (link) gUi.rect(b, b, w - 2 * b, h - 2 * b, WHITE);
    else if (frenzy) {
      Col a = mix(rgb(RED), rgb(PINK), clampd(k, 0, 1));
      auto enc = [](float c) { return (uint32_t)(clampd(std::pow(c, 1 / 2.2), 0, 1) * 255); };
      uint32_t e = enc(a.r) << 16 | enc(a.g) << 8 | enc(a.b);
      gUi.gradient(b, b, iw, h - 2 * b, lit ? 0xff8a5c : RED, lit ? 0xff8fd2 : e);
    } else gUi.rect(b, b, iw, h - 2 * b, lit ? 0x8fdcff : SKY);
    double ty = gUi.mid(HEAVY, 1.2 * E, h / 2);
    gUi.text(HEAVY, 1.2 * E, 0.6 * E, ty, name, link ? INK : frenzy || k < 0.4 ? WHITE : INK);
    if (!note.empty()) gUi.text(HEAVY, 1.3 * E, w - 0.6 * E, ty, note, link ? RED : WHITE, RIGHT);
    gUi.pop();
    if (full && note.empty()) gUi.icon(key, x + w - 0.95 * E, y + h / 2, 1.5 * E);
  };
  const bool again = t.linkOpen();
  meter(y, t.dashCharge, t.dashCharge >= 1 && !again, false, "Dash", I_CIRCLE, again ? "AGAIN!" : "", again);
  if (!trial) {
    const Session &S = gSession;
    double f = S.frenzy() ? S.frenzyT / 9 : S.meter;
    meter(y - h - 0.45 * E, f, f >= 1 || S.frenzy(), true, "Frenzy", I_TRIANGLE, S.frenzy() ? "x2" : "");
  }
}
/** The stunt school's card: what to do, and the controls lighting up as they are used. */
void Hud::drawLesson() {
  const School &S = gSchool;
  const Trick &T = S.trick();
  const double w = 1060, x = 960 - w / 2, y = 30, hh = 66, s = 34;
  const double textW = gUi.width(BODY, s, T.how), ph = textW > w - 60 ? 88 : 48, h = hh + ph + 146;
  gUi.rect(x + 10, y + 10, w + 5, h + 5, S.showing ? SKY : PINK);
  gUi.rect(x - 5, y - 5, w + 10, h + 10, INK);
  gUi.rect(x, y + hh, w, h - hh, PAPER);
  double ty = gUi.mid(DISPLAY, 38, y + hh / 2 - 2);
  double nw = gUi.text(HEAVY, 32, x + 26, ty, fmt("%d / %d", S.k + 1, T_COUNT), 0xcfc4ab);
  gUi.text(DISPLAY, 38, x + 26 + nw + 22, ty, T.name, YELLOW);
  if (S.showing) gUi.text(DISPLAY, 32, x + w - 26, ty, "WATCH", {SKY, std::fmod(clockT, 0.8) < 0.4 ? 1 : 0.55}, RIGHT);
  else for (int i = 0; i < S.need(); i++) {
    double cx = x + w - 42 - (S.need() - 1 - i) * 40, cy = y + hh / 2 - 1;
    gUi.disc(cx, cy, 15, GREEN, i < S.count ? 0 : 0.72);
  }
  gUi.para(BODY, s, 960, y + hh + 38, w - 60, 40, T.how, INK, CENTER);
  // the pad, one control at a time
  static const struct { Icon i; const char *t, *key; } K[7] = {{I_R2, "Gas", "up"}, {I_L2, "Brake", "down"}, {I_DPAD, "Steer", "steer"}, {I_DPAD, "", "steer"}, {I_SQUARE, "Drift", "drift"}, {I_CIRCLE, "Dash", "dash"}, {I_CROSS, "Hop", "hop"}};
  const double step = 142, cy = y + hh + ph + 38;
  double cx = 960 - step * 2.5;
  for (int i = 0; i < 7; i++) {
    if (i == 3) continue;
    const bool need = T.keys.find(K[i].key) != std::string::npos, on = lit[i] < 0.17 || (i == 2 && lit[3] < 0.17);
    const double a = on || need ? 1 : 0.22;
    if (on) gUi.disc(cx, cy, 40, YELLOW);
    if (i == 2) { // the stick leans the way the wheel turns
      double d = lit[2] < 0.17 ? -13 : lit[3] < 0.17 ? 13 : 0;
      gUi.disc(cx, cy, 31, {INK, a});
      gUi.disc(cx, cy, 27, {0x6d6675, a});
      gUi.disc(cx + d, cy, 19, {INK, a});
      gUi.disc(cx + d, cy, 15, {on ? YELLOW : WHITE, a});
      for (int q = -1; q <= 1; q += 2) {
        V2 v[4] = {{cx + q * 50, cy}, {cx + q * 39, cy - 10}, {cx + q * 39, cy + 10}, {cx + q * 39, cy + 10}};
        gUi.quad(v, {lit[q < 0 ? 2 : 3] < 0.17 ? RED : INK, a});
      }
    } else gUi.icon(K[i].i, cx, cy + (on ? 3 : 0), 62, a);
    gUi.text(HEAVY, 27, cx, cy + 62, K[i].t, {INK, a}, CENTER);
    cx += step;
  }
  // hints, icon then words
  const double fy = y + h - 22, fs = 27;
  std::vector<std::pair<Icon, const char *>> L;
  if (S.showing) L = {{I_CROSS, "Skip to your turn"}};
  else {
    if (!T.demo.empty()) L.push_back({I_TRIANGLE, "Watch again"});
    L.push_back({I_TOUCH, "Start over"});
  }
  double total = -36;
  for (auto &q : L) total += 40 + gUi.width(HEAVY, fs, q.second) + 36;
  double fx = 960 - total / 2;
  for (auto &q : L) {
    gUi.icon(q.first, fx + 15, fy, 32);
    fx += 40;
    fx += gUi.text(HEAVY, fs, fx, gUi.mid(HEAVY, fs, fy), q.second, {INK, 0.75}) + 36;
  }
}
void Hud::draw() {
  if (!visible) return;
  const Session &S = gSession;
  const Taxi &t = gTaxi;
  if (!trial) {
    // clock
    std::string c = S.clock >= NO_CLOCK ? "FREE" : S.clock >= 100 ? fmt("%d:%02d", (int)S.clock / 60, (int)S.clock % 60) : fmt(S.clock < 10 ? "%.1f" : "%.0f", S.clock);
    bool low = S.clock < 10;
    double beat = low ? 1 + 0.16 * std::max(0., 1 - std::fmod(clockT, 0.5) / 0.3) : 1;
    gUi.push();
    gUi.move(1.6 * E, 1.2 * E);
    gUi.skew(8);
    gUi.text(DISPLAY, E, 0, 0.8 * E, "TIME", WHITE, LEFT, FINE);
    gUi.move(0, 4.35 * E);
    gUi.scale(beat);
    double cw = gUi.text(DISPLAY, 4.3 * E, 0, 0, c, low ? RED : YELLOW, LEFT, DIGITS);
    gUi.pop();
    if (timeL.t < 1.9) {
      double k = timeL.t / 1.9, a = k < 0.15 ? k / 0.15 : k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
      gUi.push();
      gUi.move(1.6 * E + cw + 1.6 * E, 4.3 * E + (k < 0.15 ? 20 * (1 - k / 0.15) : k > 0.75 ? -26 * (k - 0.75) / 0.25 : 0));
      gUi.scale(k < 0.15 ? lerp(1.7, 1, k / 0.15) : 1);
      gUi.text(DISPLAY, 1.8 * E, 0, 0, timeL.a, {GREEN, a}, LEFT, OUT);
      gUi.pop();
    }
    // cash
    gUi.push();
    gUi.move(1920 - 1.4 * E, 1.2 * E);
    gUi.skew(8);
    gUi.text(DISPLAY, 3 * E, 0, 2.4 * E, money(shown), WHITE, RIGHT, DIGITS);
    std::string sub = S.chainT > 0 ? fmt("NEXT FARE +%d%%  %.1f", std::min(S.chain + 1, 5) * 10, S.chainT) : S.combo > 1 ? fmt("COMBO x%d", S.combo) : S.fares ? fmt(S.fares == 1 ? "%d FARE" : "%d FARES", S.fares) : "";
    gUi.text(DISPLAY, 1.2 * E, 0, 4.2 * E, sub, YELLOW, RIGHT, FINE);
    gUi.pop();
    if (S.hasRide && S.ride.dest >= 0) {
      const Ride &r = S.ride;
      const Zone &z = landmarks[r.dest].zone;
      // destination plate
      std::string name = landmarks[r.dest].name, dist = fmt("%d m", (int)std::lround(std::hypot(t.pos.x - z.x, t.pos.z - z.z)));
      double fs = 1.3 * E, h = 2 * E, nw = gUi.width(DISPLAY, fs, name) + 1.7 * E, dw = std::max(5. * E, gUi.width(HEAVY, 1.4 * E, dist) + 1.6 * E), y = 7.9 * E;
      gUi.push();
      gUi.move(960 - (nw + dw) / 2, y);
      gUi.skew(8);
      gUi.rect(-4, -4, nw + dw + 8, h + 8, INK);
      gUi.rect(0, 0, nw, h, YELLOW);
      gUi.text(DISPLAY, fs, nw / 2, gUi.mid(DISPLAY, fs, h / 2), name, INK, CENTER);
      gUi.text(HEAVY, 1.4 * E, nw + dw / 2, gUi.mid(HEAVY, 1.4 * E, h / 2), dist, WHITE, CENTER, {0, INK, true});
      gUi.pop();
      // passenger card
      double k = clampd(r.time / r.limit, 0, 1), mood = std::min(r.mood, k * 1.6), w = 13.5 * E, hh = 2.1 * E, bh = 1.1 * E, fh = 1.8 * E, ah = r.request.text ? 1.9 * E : 0;
      gUi.push();
      gUi.move(1.8 * E, 8 * E);
      gUi.skew(8);
      gUi.rect(-4, -4, w + 8, hh + bh + fh + ah + 8, INK);
      gUi.text(HEAVY, 1.3 * E, 2.6 * E, gUi.mid(HEAVY, 1.3 * E, hh / 2), gRiders[r.c.rider].kind, WHITE);
      gUi.rect(0, hh, w, bh, 0xd9cfb6);
      gUi.rect(0, hh, w * k, bh, k > 0.42 ? GREEN : k > 0.17 ? YELLOW : RED);
      gUi.rect(0, hh + bh, w, fh, PAPER);
      double ty = gUi.mid(HEAVY, 1.2 * E, hh + bh + fh / 2);
      gUi.text(HEAVY, 1.2 * E, 0.6 * E, ty, "Fare " + money(r.value), INK);
      gUi.text(HEAVY, 1.2 * E, w - 0.6 * E, ty, "Tips " + money(r.tips), INK, RIGHT);
      if (ah > 0) {
        gUi.rect(0, hh + bh + fh, w, ah, r.request.done ? GREEN : PINK);
        gUi.text(HEAVY, 1.2 * E, 0.6 * E, gUi.mid(HEAVY, 1.2 * E, hh + bh + fh + ah / 2), r.request.text, r.request.done ? INK : WHITE);
      }
      gUi.pop();
      gUi.icon(mood > 0.55 ? I_HAPPY : mood > 0.25 ? I_MID : I_SAD, 1.8 * E + 1.3 * E, 8 * E + hh / 2, 1.8 * E);
    }
    drawMap();
  } else if (gSchool.running) drawLesson();
  else {
    const Trials &T = gTrials;
    const Trial &d = TRIALS[T.k];
    static const char *F[6] = {"%d / 75 m", "%d / 10 pins", "%d / 16 balloons", "%d / 300 m", "Reach the ring", "Reach the ring"};
    std::string a = fmt("%.1f", std::max(0., T.clock)), b = T.used ? fmt(F[T.k], (int)std::lround(T.live)) : d.goal;
    double w = std::max(12 * E, gUi.width(HEAVY, 1.5 * E, b) + 2.4 * E);
    gUi.push();
    gUi.move(960, 1.2 * E);
    gUi.skew(8);
    gUi.rect(-w / 2, 0, w, 5 * E, INK);
    gUi.text(DISPLAY, 2.2 * E, 0, 2.35 * E, a, YELLOW, CENTER, {0, INK, true});
    gUi.text(HEAVY, 1.5 * E, 0, 4.2 * E, b, WHITE, CENTER);
    gUi.pop();
  }
  drawGauges();
  // speech
  if (sayL.t < 2.6) {
    double a = std::min({1., sayL.t / 0.15, (2.6 - sayL.t) / 0.2}), s = 1.5 * E, w1 = gUi.width(HEAVY, s, sayL.a), w = w1 + 0.5 * E + gUi.width(BODY, s, sayL.b) + 2 * E, h = 2.4 * E, x = 960 - w / 2, y = 11 * E;
    gUi.push();
    gUi.fade(a);
    gUi.rect(x - 4, y - 4, w + 8, h + 8, INK);
    gUi.rect(x, y, w, h, PAPER);
    gUi.text(HEAVY, s, x + E, gUi.mid(HEAVY, s, y + h / 2), sayL.a, RED);
    gUi.text(BODY, s, x + E + w1 + 0.5 * E, gUi.mid(HEAVY, s, y + h / 2), sayL.b, INK);
    gUi.pop();
  }
  if (songL.t < 3.4) {
    double a = std::min({1., songL.t / 0.3, (3.4 - songL.t) / 0.3}), s = 1.2 * E, w = gUi.width(BODY, s, songL.a) + 1.6 * E, h = 1.9 * E;
    gUi.push();
    gUi.fade(a);
    gUi.move(1920 - 1.6 * E - w, 7 * E);
    gUi.skew(8);
    gUi.rect(0, 0, w, h, INK);
    gUi.text(BODY, s, 0.8 * E, gUi.mid(BODY, s, h / 2), songL.a, WHITE);
    gUi.pop();
  }
  // big moments
  if (stuntL.t < 1.5) {
    gUi.push();
    gUi.move(960, 800);
    slam(stuntL.t, 1.5, E);
    double big = std::min(2.8 * E, 2.8 * E * 1500 / gUi.width(DISPLAY, 2.8 * E, stuntL.a)); // long combos shrink to fit
    gUi.text(DISPLAY, big, 0, 0, stuntL.a, YELLOW, CENTER, OUT);
    if (!stuntL.b.empty()) gUi.text(DISPLAY, 1.8 * E, 0, 2.1 * E, stuntL.b, WHITE, CENTER, {0.11});
    gUi.pop();
  }
  if (airL.t < 0.9) {
    double k = airL.t / 0.9, u = clampd(k / 0.18, 0, 1), e = 1 - (1 - u) * (1 - u), o = clampd((k - 0.7) / 0.3, 0, 1);
    gUi.push();
    gUi.move(960, 404 - 30 * o);
    gUi.rotate(lerp(-24, -3, e));
    gUi.scale(lerp(0.3, 1, e) + 0.12 * sin(u * PI));
    gUi.fade(std::min(1., u * 1.5) * (1 - o));
    gUi.text(DISPLAY, 1.9 * E, 0, 0, airL.a, 0x19e3ff, CENTER, {0.1});
    gUi.pop();
  }
  double y = 460;
  if (paidL.t < 2.3) {
    gUi.push();
    gUi.move(960, y);
    slam(paidL.t, 2.3, E);
    gUi.text(DISPLAY, 3.8 * E, 0, 0, paidL.a, paidL.color, CENTER, OUT);
    gUi.text(DISPLAY, 3.1 * E, 0, 3.3 * E, paidL.b, WHITE, CENTER, OUT);
    gUi.pop();
    y += 6.6 * E;
  }
  for (const Line &l : pops) {
    double s = (l.big ? 3.6 : 2.2) * E;
    gUi.push();
    gUi.move(960, y);
    if (slam(l.t, l.big ? 2.3 : 1.7, E)) gUi.text(DISPLAY, s, 0, 0, l.a, l.color, CENTER, {0.095});
    gUi.pop();
    y += s * 1.2;
  }
  if (countL.t < 0.95) {
    gUi.push();
    gUi.move(960, 500);
    slam(countL.t, 0.95, E * 2);
    gUi.text(DISPLAY, 9 * E, 0, 0, countL.a, YELLOW, CENTER, {0.06});
    gUi.pop();
  }
}
