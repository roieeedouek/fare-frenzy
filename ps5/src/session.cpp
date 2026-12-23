// The rules of a shift: fares, clocks, tips, combos, Frenzy and the final licence.
#include "audio.h"
#include "game.h"
#include "hud.h"
#include "save.h"
Session gSession;
const Mode MODES[5] = {
  {"arcade", "Arcade shift", "Fast drop-offs buy more time. How long can you last?", 60, true},
  {"m3", "3 minutes", "A coffee break of chaos.", 180, false},
  {"m5", "5 minutes", "Long enough to plan. Short enough to panic.", 300, false},
  {"m10", "10 minutes", "The marathon. Watch the sun go down.", 600, false},
  {"cruise", "Free cruise", "No clock. Learn the streets, find the ramps.", NO_CLOCK, false},
};
const Licence &licenceFor(double cash) {
  static const Licence L[] = {{25000, "FRENZY", 0xff2fa8}, {15000, "S", 0xffc400}, {10000, "A", 0xff4b33}, {6000, "B", 0xff8a1f}, {3000, "C", 0x36c46b}, {1000, "D", 0x19b5fe}, {0, "E", 0x9aa4ae}};
  for (const Licence &l : L) if (cash >= l.min) return l;
  return L[6];
}
/** Seconds to find the next fare before a chain breaks, and the slowest that still counts as a stop. */
static constexpr double CHAIN = 7, ROLL = 8, HOP = 0.4;
/** Steepest stretch of a route. */
static double climb(const Route &r) {
  double best = 0;
  for (size_t i = 1; i < r.size(); i++) {
    double dx = r[i].x - r[i - 1].x, dz = r[i].z - r[i - 1].z, l = std::hypot(dx, dz);
    int n = (int)std::ceil(l / 12);
    auto at = [&](int k) { return terrain(r[i - 1].x + dx * k / n, r[i - 1].z + dz * k / n); };
    for (int k = 0; k < n; k++) best = std::max(best, std::fabs(at(k + 1) - at(k)) * n / l);
  }
  return best;
}
static constexpr int ASKS = 8;
static const char *REQ[ASKS] = {"Slide it! Drift 40 m!", "I want BIG air!", "Jump over a car!", "Scare me! Pass one close!", "Hit 130 mph!", "Do a flip!", "Whirl me round!", "On two wheels, please!"};
static bool has(const std::vector<int> &l, int id) { return std::find(l.begin(), l.end(), id) != l.end(); }
static bool satisfied(int kind, const Event &e) {
  switch (kind) {
    case 0: return e.t == Ev::DriftEnd && e.ok && e.dist > 40;
    case 1: return e.t == Ev::Land && e.airT > 0.85;
    case 2: return e.t == Ev::Leap || e.t == Ev::Stomp;
    case 3: return e.t == Ev::Near;
    case 4: return e.t == Ev::Speed && e.value >= 130;
    case 5: return e.t == Ev::Land && (has(e.tricks, T_FRONT) || has(e.tricks, T_BACKFLIP) || has(e.tricks, T_ROLL));
    case 6: return e.t == Ev::Land && has(e.tricks, T_SPIN);
    case 7: return e.t == Ev::Trick && (e.id == T_TILT || e.id == T_WHEELIE);
  }
  return false;
}
void Session::start(int m) {
  *this = Session();
  mode = m;
  clock = MODES[m].time;
  running = true;
  gCustomers.reset(Customers::CROWD);
}
/** The same trick over and over bores everybody. */
double Session::stale(int id) {
  double k = std::pow(0.62, std::count(recent.begin(), recent.end(), id));
  recent.push_back(id);
  if (recent.size() > 6) recent.erase(recent.begin());
  return k;
}
static std::string upper(std::string s) {
  for (char &c : s) c = (char)toupper(c);
  return s;
}
/** Stunt feedback from the car and traffic. */
void Session::event(const Event &d) {
  if (!running) return;
  if (d.t == Ev::Near) {
    stats.near++;
    stunt(d.oncoming ? "HEAD-ON DODGE" : d.gap < 0.6 ? "PAINT SWAP" : "CLOSE SHAVE", d.oncoming ? 9 : d.gap < 0.6 ? 8 : 5, 0.07);
    gAudio.whoosh();
  } else if (d.t == Ev::Leap) stunt("LEAPFROG", 14, 0.14);
  else if (d.t == Ev::Stomp) stunt("ROOF STOMP", 16, 0.14);
  else if (d.t == Ev::DriftEnd && d.ok && d.dist > 16) {
    stats.drift += d.dist;
    if (d.dist > 25) gTaxi.dashCharge = std::min(1., gTaxi.dashCharge + 0.25); // a clean slide pays back some dash
    stunt(d.dist > 90 ? "MEGA DRIFT" : d.dist > 45 ? "WILD DRIFT" : "SIDEWAYS", 4 + d.dist * 0.16, clampd(d.dist / 500, 0.04, 0.22));
  } else if (d.t == Ev::Trick && !d.air) {
    const Trick &T = gTricks[(size_t)d.id];
    double k = stale(d.id);
    flips++;
    stunt(d.id == T_CHAIN && d.level > 2 ? "TRIPLE DASH" : upper(T.name), (T.pts + std::min(d.dist, 200.) * 0.09 + (d.id == T_BOOST ? d.level * 2 : 0)) * k, 0.06 * k, k < 0.3);
  } else if (d.t == Ev::Bail) {
    gHud.pop("WIPEOUT!", 0xff8a1f);
    combo = 0;
    if (hasRide) ride.mood = std::max(0., ride.mood - 0.2);
  } else if (d.t == Ev::Land && !d.tricks.empty()) {
    // everything done in one jump is one stunt with a long name
    std::vector<std::pair<int, int>> parts;
    double pts = d.airT > 0.95 ? d.airT * 10 : 0;
    for (int id : d.tricks) {
      pts += gTricks[(size_t)id].pts * stale(id) * (d.hop ? 0.6 : 1);
      auto p = std::find_if(parts.begin(), parts.end(), [&](auto &q) { return q.first == id; });
      if (p == parts.end()) parts.push_back({id, 1});
      else p->second++;
    }
    flips += (int)d.tricks.size();
    if (d.airT > 0.62) bestAir = std::max(bestAir, d.dist);
    pts *= 1 + 0.35 * ((double)parts.size() - 1);
    std::string name;
    for (auto &p : parts) name += (name.empty() ? "" : " + ") + upper(gTricks[(size_t)p.first].name) + (p.second > 1 ? fmt(" x%d", p.second) : "");
    stunt(name, pts, clampd(pts * 0.007, 0.03, 0.3), pts < 3);
  } else if (d.t == Ev::Land && !d.bail && d.airT > 0.62 && !(d.hop && d.airT < 0.95)) {
    bestAir = std::max(bestAir, d.dist);
    stunt(d.airT > 1.7 ? "ORBITAL" : d.airT > 1.1 ? "HUGE AIR" : "BIG AIR", 5 + d.airT * 10, clampd(d.airT * 0.1, 0.05, 0.25));
  } else if (d.t == Ev::Crash || d.t == Ev::Bump) {
    bool hard = d.force > (d.t == Ev::Crash ? 11 : 9);
    if (hard && combo > 1) gHud.pop("COMBO BUSTED", 0x9aa4ae);
    if (hard) combo = 0;
  }
  Request &q = ride.request;
  if (hasRide && phase == Riding && q.text && !q.done && satisfied(q.kind, d)) {
    q.done = true;
    double bonus = 60 + 40 * ride.c.tier;
    ride.tips += bonus;
    gHud.pop("REQUEST! +" + money(bonus), 0xff5dd2);
    gAudio.fanfare();
    meter = std::min(1., meter + 0.2);
    handsUp = std::max(handsUp, 1.5);
  }
}
void Session::stunt(const std::string &name, double base, double m, bool dull) {
  if (!dull) combo++;
  comboT = 7;
  bestCombo = std::max(bestCombo, combo);
  if (!frenzy()) {
    double was = meter;
    meter = std::min(1., meter + m * (1 + combo * 0.06));
    if (was < 1 && meter >= 1) {
      gHud.pop("FRENZY READY!", 0xff2fa8);
      gAudio.beep(true);
    }
  }
  gAudio.coin(combo);
  if (hasRide && phase == Riding) {
    double tip = std::round(base * std::max(1, std::min(combo, 10)) * (frenzy() ? 2 : 1));
    ride.tips += tip;
    ride.mood = std::min(1., ride.mood + 0.12);
    gHud.stunt(name, combo, "+" + money(tip));
    const Taxi &t = gTaxi;
    for (int i = 0; i < std::min(9, 2 + combo); i++) gFx.coin(t.pos.x, t.pos.y + 1.4, t.pos.z, t.vel.x, t.vel.z);
    handsUp = std::max(handsUp, 0.9);
  } else gHud.stunt(name, combo, "");
  for (const char *w : {"DRIFT", "AIR", "ORBITAL", "FLIP", "ROLL", "WHIRL", "WHEEL"}) if (name.find(w) != std::string::npos) gPeds.excite = 2;
}
void Session::goFrenzy() {
  if (meter < 1 || frenzy()) return;
  frenzyT = 9;
  meter = 0;
  gTaxi.frenzy = true;
  gTaxi.dashCharge = 1;
  gHud.pop("FRENZY MODE!  TIPS x2", 0xff2fa8, true);
  gAudio.fanfare();
  gAudio.rate(1.06);
}
void Session::update(double dt, bool frenzyPressed) {
  if (!running) return;
  Taxi &t = gTaxi;
  elapsed += dt;
  phaseT += dt;
  handsUp = std::max(0., handsUp - dt);
  if (comboT > 0 && (comboT -= dt) <= 0) combo = 0;
  if (frenzyPressed) goFrenzy();
  if (frenzyT > 0 && (frenzyT -= dt) <= 0) {
    frenzyT = 0;
    t.frenzy = false;
    gAudio.rate(1);
  }
  if (hasRide && ride.request.text && !ride.request.done) {
    Event e{Ev::Speed};
    e.value = std::fabs(t.speed) * 2.237;
    event(e);
  }
  if (clock < NO_CLOCK) {
    double was = clock;
    clock -= dt;
    if (clock <= 10 && std::ceil(clock) < std::ceil(was) && clock > 0) gAudio.beep(false);
    if (clock <= 0) {
      clock = 0;
      finish();
      return;
    }
  }
  if (phase == Idle) {
    if (chainT > 0 && (chainT -= dt) <= 0) chain = 0;
    if (std::fabs(t.speed) < ROLL && t.onGround)
      for (size_t i = 0; i < gCustomers.active.size(); i++) {
        const Spot &s = gCustomers.spots[gCustomers.active[i].spot];
        if (std::hypot(s.cx - t.pos.x, s.cz - t.pos.z) < 6.4 && std::fabs(t.pos.y - s.y) < 2.5) { pickUp(i); break; }
      }
  } else if (phase == Board) boarding();
  else if (phase == Riding) riding(dt);
  else if (phase == Drop && phaseT > HOP) dropped();
  while (gCustomers.active.size() < (size_t)(Customers::CROWD - (hasRide ? 1 : 0))) if (!gCustomers.spawn(&t.pos)) break;
}
void Session::pickUp(size_t i) {
  Customer c = gCustomers.active[i];
  gCustomers.active.erase(gCustomers.active.begin() + (long)i);
  gCustomers.spots[c.spot].used = false;
  gTaxi.locked = true;
  phase = Board;
  phaseT = 0;
  ride = Ride();
  ride.c = c;
  ride.who = c.who;
  hasRide = true;
  // straight from one fare to the next: the chain grows and the combo stays alive
  chain = chainT > 0 ? std::min(chain + 1, 5) : 0;
  chainT = 0;
  if (chain) {
    gHud.pop(fmt("FARE CHAIN x%d  +%d%%", chain, chain * 10), 0x19e3ff);
    if (combo) comboT = 7;
  }
  from = c.at;
  gAudio.babble(170 + rnd() * 130, 4);
}
void Session::boarding() {
  if (phaseT < HOP) return;
  gTaxi.suspV -= 1.6;
  gTaxi.locked = false;
  gAudio.thud(0.6);
  gAudio.horn();
  phase = Riding;
  nextLeg(true);
  const Rider &r = gRiders[ride.c.rider];
  gHud.say(r.kind, r.hi[pick(2)]);
  if (ride.c.party) gHud.pop("PARTY RIDE!  2 STOPS", 0xff5dd2);
}
void Session::nextLeg(bool first) {
  Ride &r = ride;
  r.dest = r.c.stops[r.stop];
  const Zone &z = landmarks[r.dest].zone;
  r.route = findRoute(gTaxi.pos.x, gTaxi.pos.z, z.x, z.z);
  routeT = 0.5;
  r.dist = routeLength(r.route);
  r.limit = r.time = r.dist / 19 + 11;
  r.tier = tierOf(r.dist);
  r.value = std::round((60 + r.dist * 0.85) * (1 + r.tier * 0.12) * (r.c.party ? 1.25 : 1) * (1 + chain * 0.1));
  r.tips = 0;
  r.warned = false;
  r.request = Request();
  if (rnd() < 0.6) {
    int fit[ASKS], n = 0; // no requests that this trip leaves no room for
    for (int k = 0; k < ASKS; k++) if ((k != 1 || climb(r.route) > 0.13) && (k != 4 || r.dist > 480)) fit[n++] = k;
    r.request.kind = fit[pick(n)];
    r.request.text = REQ[r.request.kind];
  }
  if (MODES[mode].extend && first) addTime(std::round(clampd(r.dist / 50, 4, 20) * fadeK()));
  gCustomers.zone = r.dest;
}
/** Time awards shrink slowly so a good arcade run eventually ends. */
double Session::fadeK() const { return std::max(0.42, std::pow(0.955, fares)); }
void Session::addTime(double s) {
  if (s <= 0 || clock >= NO_CLOCK) return;
  clock += s;
  gHud.time(fmt("+%d SEC", (int)s));
}
void Session::riding(double dt) {
  Ride &r = ride;
  Taxi &t = gTaxi;
  const std::string &kind = gRiders[r.c.rider].kind;
  r.time -= dt;
  r.mood = clampd(r.mood - dt * 0.012, 0, 1);
  if ((routeT -= dt) <= 0) {
    routeT = 0.5;
    r.route = findRoute(t.pos.x, t.pos.z, landmarks[r.dest].zone.x, landmarks[r.dest].zone.z);
  }
  if (r.time < 6 && !r.warned) {
    static const char *H[] = {"Hurry, hurry, HURRY!", "I could walk faster!", "Tick tock, driver!"};
    r.warned = true;
    gHud.say(kind, H[pick(3)]);
    gAudio.babble(260, 5, 1.6);
  }
  if (r.time <= 0) {
    stats.lost++;
    eject(false);
    gHud.pop("FARE LOST!", 0x9aa4ae);
    gHud.say(kind, "That is IT. I am walking!");
    gAudio.fail();
    gAudio.babble(150, 6, -1);
    combo = chain = 0;
    endRide();
    return;
  }
  if (std::fabs(t.speed) < ROLL && t.onGround && inZone(landmarks[r.dest], t.pos.x, t.pos.z)) {
    t.locked = true;
    phase = Drop;
    phaseT = 0;
    pay();
  }
}
void Session::pay() {
  Ride &r = ride;
  double left = r.time / r.limit, k, bonus;
  const char *name;
  uint32_t color;
  if (left > 0.42) { name = "LIGHTNING!"; k = 1.35; bonus = 4; color = 0xffe52e; stats.light++; }
  else if (left > 0.17) { name = "SMOOTH"; k = 1.1; bonus = 2; color = 0x39e36b; stats.smooth++; }
  else { name = "JUST MADE IT"; k = 0.9; bonus = 0; color = 0xff8a1f; stats.late++; }
  double total = std::round(r.value * k * (0.9 + 0.2 * r.mood)) + r.tips;
  cash += total;
  fares++;
  bestFare = std::max(bestFare, total);
  meter = std::min(1., meter + 0.1);
  if (MODES[mode].extend) addTime(std::round(bonus * fadeK() + clampd(r.dist / 110, 1, 8) * fadeK()));
  gHud.paid(name, color, total);
  gAudio.cash();
  gAudio.babble(220, 4, 1.3);
  gFx.burst(gTaxi.pos.x, gTaxi.pos.y + 2, gTaxi.pos.z, 46, {0xffe52e, 0x39e36b, 0xff5dae, 0x19b5fe, 0xffffff}, 8, 0.32);
  eject(true);
}
static double nearestLine(const double *a, int n, double v) {
  double b = a[0];
  for (int i = 1; i < n; i++) if (std::fabs(a[i] - v) < std::fabs(b - v)) b = a[i];
  return b;
}
void Session::eject(bool happy) {
  const Zone &z = landmarks[ride.dest].zone;
  V3 a = gTaxi.body.point(gTaxi.seat()), to;
  if (happy) { // hop out on the landmark side of the street
    if (z.axis == 0) to = {a.x, 0, z.z + sgn(z.z - nearestLine(rowZ, ROWS, z.z)) * 5.6};
    else to = {z.x + sgn(z.x - nearestLine(colX, COLS, z.x)) * 5.6, 0, a.z};
  } else to = {a.x + gTaxi.fz() * 4, 0, a.z - gTaxi.fx() * 4};
  to.y = std::max(terrain(to.x, to.z), happy ? -9 : terrain(a.x, a.z) - 2) + 0.12;
  gCustomers.eject(ride.who, a, to, gTaxi.yaw, happy);
  ride.who = nullptr;
}
void Session::dropped() {
  gTaxi.locked = false;
  if (ride.stop + 1 < (int)ride.c.stops.size()) { // the party rolls on: a friend is still aboard
    ride.stop++;
    ride.who = randomRider(ride.c.rider);
    phase = Riding;
    nextLeg(true);
    gHud.say("Best friend", "My turn! Keep it moving!");
    return;
  }
  endRide();
  chainT = CHAIN;
  if (combo) comboT = std::max(comboT, CHAIN);
}
void Session::endRide() {
  hasRide = false;
  ride = Ride();
  phase = Idle;
  gTaxi.locked = false;
  gCustomers.zone = -1;
}
void Session::finish() {
  running = false;
  over = true;
  endRide();
  gTaxi.frenzy = false;
  frenzyT = 0;
  rank = gSave.add(mode, {cash, fares, gTaxi.stats().name});
  extern void onShiftOver();
  onShiftOver();
}
void Session::abort() {
  running = false;
  endRide();
  gTaxi.frenzy = false;
  frenzyT = 0;
  gCustomers.clear();
}
void Session::draw() {
  if (!hasRide || !ride.who) return;
  const Taxi &t = gTaxi;
  if (phase == Board) {
    double u = std::min(1., phaseT / HOP);
    V3 p = from + (t.body.point(t.seat()) - from) * u;
    p.y += sin(u * PI) * 1.7;
    drawPerson(*ride.who, Mat::move(p) * Mat::ry(t.yaw), Pose::Hands, phaseT * 20);
  } else if (phase == Riding) {
    bool up = (!t.onGround && t.airTime > 0.3) || handsUp > 0 || frenzy();
    drawPerson(*ride.who, t.body * Mat::move(t.seat()), up ? Pose::Hands : Pose::Sit, elapsed * 13);
  }
}
