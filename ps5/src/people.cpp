// Everyone on foot or in a seat: riders, the sidewalk crowd, pick-up rings and the drop zone.
#include "game.h"
#include "pack.h"
Peds gPeds;
Customers gCustomers;
std::vector<Rider> gRiders;
const uint32_t TIER_COLOR[4] = {0xff4b33, 0xff9a1f, 0xffe52e, 0x39e36b};
static constexpr uint32_t PARTY = 0xff5dd2;
int tierOf(double d) { return d <= 330 ? 0 : d <= 560 ? 1 : d <= 800 ? 2 : 3; }

const Person &person(const std::string &name) {
  static std::map<std::string, Person> all;
  auto i = all.find(name);
  if (i != all.end()) return i->second;
  Person &p = all[name];
  const char *parts[6] = {"torso", "head", "armL", "armR", "legL", "legR"};
  for (int k = 0; k < 6; k++) p.part[k] = gR.model(name + "/" + parts[k]);
  std::string key = name; // the pack reader turns underscores into spaces
  std::replace(key.begin(), key.end(), '_', ' ');
  for (auto &r : gPack.rows("person")) if (r[0] == key) p.build = num(r[1]);
  return p;
}
void drawPerson(const Person &p, const Mat &root, Pose pose, double t, double headYaw) {
  double r[6][3] = {}, s = sin(t);
  auto set = [&](int i, double x, double y, double z) { r[i][0] = x; r[i][1] = y; r[i][2] = z; };
  enum { HEAD = 1, AL, AR, LL, LR };
  r[HEAD][1] = headYaw;
  switch (pose) {
    case Pose::Walk: set(LL, s * .8, 0, 0); set(LR, -s * .8, 0, 0); set(AL, -s * .8, 0, .1); set(AR, s * .8, 0, -.1); break;
    case Pose::Wave: set(LL, 0, 0, .05); set(LR, 0, 0, -.05); set(AL, 0, 0, .15); set(AR, 0, 0, -2.6 + sin(t * 2) * .4); set(HEAD, 0, sin(t * .4) * .3, s * .06); break;
    case Pose::Sit: set(LL, -1.5, 0, .05); set(LR, -1.5, 0, -.05); set(AL, -.5, 0, .1); set(AR, -.5, 0, -.1); break;
    case Pose::Drive: set(LL, -1.45, 0, 0); set(LR, -1.45, 0, 0); set(AL, -1.25 + s * .2, .15, 0); set(AR, -1.25 - s * .2, -.15, 0); break;
    case Pose::Hands: set(LL, -1.5, 0, .1); set(LR, -1.5, 0, -.1); set(AL, 0, 0, 2.7 + s * .3); set(AR, 0, 0, -2.7 + s * .3); break;
    case Pose::Cheer: set(LL, 0, 0, .1); set(LR, 0, 0, -.1); set(AL, 0, 0, 2.6 + s * .35); set(AR, 0, 0, -2.6 - s * .35); set(HEAD, -.15, 0, s * .1); break;
    case Pose::Angry: set(LL, 0, 0, .1); set(LR, 0, 0, -.1); set(AL, -1.4 + s * .6, 0, .3); set(AR, -1.4 - s * .6, 0, -.3); set(HEAD, .1, s * .3, 0); break;
  }
  double w = 0.24 * p.build, l = 0.11 * p.build;
  const V3 at[6] = {{0, .78, 0}, {0, 1.44, 0}, {w + .05, 1.28, 0}, {-w - .05, 1.28, 0}, {l, .79, 0}, {-l, .79, 0}};
  for (int i = 0; i < 6; i++) gR.add(p.part[i], root * Mat::move(at[i]) * Mat::xyz(r[i][0], r[i][1], r[i][2]));
}
const Person *randomRider(int r) { return &person(fmt("rider%d_%d", r, pick(gRiders[r].skins))); }

// ------------------------------------------------------------- pedestrians
void Peds::load() {
  const char *n[7] = {"torso", "head", "hair", "armL", "armR", "legL", "legR"};
  for (int i = 0; i < 7; i++) part[i] = gR.model(std::string("ped/") + n[i]);
  list.resize(84);
}
void Peds::place(Ped &p, double near_) {
  static const uint32_t TOPS[] = {0xff4b33, 0xffc400, 0x19b5fe, 0x36c46b, 0xff5dae, 0x8f6bff, 0xffffff, 0xff8a1f, 0x19c3b2}, BOT[] = {0x2f4a7a, 0x3a3f4b, 0xd9c08a, 0x6b4a3a, 0x5c6470},
                        SK[] = {0xf3c9a5, 0xe8b48c, 0xc98a5e, 0xa5673f, 0x7a4a2c}, HR[] = {0x2a1a10, 0x5a3420, 0xc99440, 0x1a1a22, 0xb5451f, 0xdcdce4};
  for (int t = 0; t < 10; t++) {
    Edge *e = &edges[pick((int)edges.size())];
    // sidewalks, between the junctions
    bool curved = e->axis == 2;
    double w0 = curved ? e->mouthA + 8 : CURB, w1 = e->len - (curved ? e->mouthB + 8 : CURB), s = w0 + rnd() * (w1 - w0);
    double off = (rnd() < 0.5 ? 1 : -1) * (ROAD + 1.8 + rnd() * (curved ? 1.2 : 1.7));
    Along q = e->at(s);
    double x = q.x - q.dz * off, z = q.z + q.dx * off, d = std::hypot(x - gTaxi.pos.x, z - gTaxi.pos.z);
    if (d < near_ || d > 190) continue;
    p = Ped();
    p.far = false;
    p.e = e;
    p.s = s;
    p.off = off;
    p.w0 = w0;
    p.w1 = w1;
    p.dir = rnd() < 0.5 ? 1 : -1;
    p.x = x;
    p.z = z;
    p.y = terrain(x, z) + 0.12;
    p.v = 1.1 + rnd() * 0.8;
    p.ph = rnd() * 6;
    p.size = 0.92 + rnd() * 0.16;
    Col top = rgb(TOPS[pick(9)]), sk = rgb(SK[pick(5)]), arm = rnd() < 0.5 ? top : sk, bot = rgb(BOT[pick(5)]);
    Col c[7] = {top, sk, rgb(HR[pick(6)]), arm, arm, bot, bot};
    std::copy(c, c + 7, p.c);
    return;
  }
}
void Peds::update(double dt) {
  const Taxi &T = gTaxi;
  double px = T.pos.x, pz = T.pos.z, sp = std::fabs(T.speed);
  excite = std::max(0., excite - dt);
  for (Ped &p : list) {
    double d = std::hypot(p.x - px, p.z - pz);
    if (p.far || d > 210) {
      place(p, p.far ? 15 : 90);
      if (!p.e) continue;
    }
    p.grow = std::min(1., p.grow + dt * 3);
    if (p.state == 0) {
      p.s += p.dir * p.v * dt;
      if (p.s < p.w0) p.dir = 1;
      if (p.s > p.w1) p.dir = -1;
      Along q = p.e->at(p.s);
      double nx = q.x - q.dz * p.off, nz = q.z + q.dx * p.off;
      // ease back onto the path after a dive
      p.x += (nx - p.x) * std::min(1., dt * 3);
      p.z += (nz - p.z) * std::min(1., dt * 3);
      p.yaw = std::atan2(q.dx * p.dir, q.dz * p.dir);
      p.y = terrain(p.x, p.z) + 0.12;
      p.tilt = 0;
      if (d < 26 && sp > 6 && std::fabs(T.pos.y - p.y) < 2.5) {
        double dx = p.x - px, dz = p.z - pz, vx = T.vel.x / sp, vz = T.vel.z / sp, ahead = dx * vx + dz * vz, side = dx * -vz + dz * vx;
        if (ahead > -1 && ahead < 4 + sp * 0.42 && std::fabs(side) < 2.5) {
          double s = side >= 0 ? 1 : -1;
          p.state = 1;
          p.t = 0;
          p.vx = -vz * s * 8.5;
          p.vz = vx * s * 8.5;
          p.vy = 5.5;
          p.yaw = std::atan2(p.vx, p.vz);
          extern void onDive();
          onDive();
        }
      }
    } else if (p.state == 1) {
      p.t += dt;
      p.vy -= 18 * dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      V2 n;
      gWorld.collide(p.x, p.z, 0.3, p.y, n);
      p.y += p.vy * dt;
      double g = terrain(p.x, p.z) + 0.12;
      p.tilt = std::min(1.45, p.t * 4);
      if (p.y < g) {
        p.y = g;
        p.vy = 0;
        p.vx *= std::exp(-6 * dt);
        p.vz *= std::exp(-6 * dt);
      }
      if (p.t > 1.5) { p.state = 2; p.t = 0; }
    } else {
      p.t += dt;
      p.tilt = std::max(0., 1.45 - p.t * 5);
      p.yaw = std::atan2(px - p.x, pz - p.z);
      if (p.t > 2.4) p.state = 0;
    }
    // nobody ever gets touched
    double dx = p.x - px, dz = p.z - pz, dd = std::hypot(dx, dz);
    if (dd < 2.1 && std::fabs(T.pos.y - p.y) < 1.6) {
      if (dd < 1e-6) { dx = 1; dd = 1; }
      p.x = px + dx / dd * 2.1;
      p.z = pz + dz / dd * 2.1;
    }
  }
}
void Peds::draw(double time) {
  if (!visible) return;
  for (const Ped &p : list) {
    if (p.far) continue;
    Mat root = Mat::move(p.x, p.y + sin(std::min(p.tilt, 1.5)) * 0.2, p.z) * Mat::yxz(p.tilt, p.yaw, 0) * Mat::scale(p.size * p.grow);
    if (!gR.visible({p.x, p.y + 1, p.z}, 14)) continue; // far enough outside the view to cast no visible shadow
    for (int i = 0; i < 3; i++) gR.add(part[i], root, p.c[i]);
    auto limb = [&](int i, double x, double y, double rx, double rz) { gR.add(part[i], root * Mat::move(x, y, 0) * Mat::xyz(rx, 0, rz), p.c[i]); };
    double w = sin(time * p.v * 5 + p.ph) * 0.7;
    bool cheer = excite > 0 && p.state == 0;
    if (p.state == 1) { limb(3, .28, 1.3, 0, 2.9); limb(4, -.28, 1.3, 0, -2.9); limb(5, .1, .78, .4, .2); limb(6, -.1, .78, -.2, -.2); }
    else if (p.state == 2 || cheer) {
      double k = sin(time * 16 + p.ph) * 0.4, q = cheer ? w * 0.4 : 0;
      limb(3, .28, 1.3, 0, 2.5 + k); limb(4, -.28, 1.3, 0, -2.5 + k); limb(5, .1, .78, q, 0); limb(6, -.1, .78, -q, 0);
    } else { limb(3, .28, 1.3, -w, .1); limb(4, -.28, 1.3, w, -.1); limb(5, .1, .78, w, 0); limb(6, -.1, .78, -w, 0); }
  }
}

// --------------------------------------------------------------- customers
void Customers::load() {
  for (auto &r : gPack.rows("spot")) spots.push_back({num(r[0]), num(r[1]), num(r[2]), num(r[3]), num(r[4]), num(r[5])});
  for (auto &r : gPack.rows("rider")) gRiders.push_back({r[2], {r[3], r[4]}, atoi(r[1].c_str())});
  // trip lengths between every spot and landmark never change, so work them out once
  for (const Spot &s : spots) trips.push_back(tripsFrom(s.x, s.z));
  for (const Landmark &l : landmarks) hops.push_back(tripsFrom(l.zone.x, l.zone.z));
}
/** Every landmark worth driving to from here, nearest first. */
std::vector<Customers::Trip> Customers::tripsFrom(double x, double z) {
  std::vector<Trip> all;
  for (size_t i = 0; i < landmarks.size(); i++) {
    double d = routeLength(findRoute(x, z, landmarks[i].zone.x, landmarks[i].zone.z));
    if (d > 150) all.push_back({(int)i, tierOf(d), d});
  }
  std::sort(all.begin(), all.end(), [](const Trip &a, const Trip &b) { return a.dist < b.dist; });
  return all;
}
/** A destination of the wanted fare tier, or the closest thing to it. */
const Customers::Trip &Customers::pickDest(const std::vector<Trip> &t, int tier) const {
  int fit[32], n = 0;
  for (size_t i = 0; i < t.size() && n < 32; i++) if (t[i].tier == tier) fit[n++] = (int)i;
  if (n) return t[fit[pick(n)]];
  return tier > 1 ? t.back() : t.front();
}
/** Fares of different lengths side by side make for a choice, so avoid what is already near. */
int Customers::pickTier(const Spot &s) const {
  double w[4] = {0.32, 0.33, 0.2, 0.15}, sum = 0;
  int near_[4] = {};
  for (const Customer &c : active) if (std::hypot(spots[c.spot].x - s.x, spots[c.spot].z - s.z) < 130) near_[c.tier]++;
  for (int k = 0; k < 4; k++) sum += w[k] /= 1 + 3 * near_[k];
  double r = rnd() * sum;
  for (int k = 0; k < 4; k++) if ((r -= w[k]) <= 0) return k;
  return 0;
}
void Customers::clear() {
  active.clear();
  leaving.clear();
  zone = -1;
}
void Customers::reset(int count) {
  clear();
  for (Spot &s : spots) s.used = false;
  for (int i = 0; i < count; i++) spawn(nullptr);
}
bool Customers::spawn(const V3 *near_) {
  std::vector<int> open;
  for (size_t i = 0; i < spots.size(); i++)
    if (!spots[i].used && (!near_ || std::hypot(spots[i].x - near_->x, spots[i].z - near_->z) > 75)) open.push_back((int)i);
  if (open.empty()) return false;
  // of a few candidates take the loneliest: an even spread, no bare districts
  Customer c;
  double most = -1;
  for (int k = 0; k < 3; k++) {
    int i = open[pick((int)open.size())];
    double d = 999;
    for (const Customer &o : active) d = std::min(d, std::hypot(spots[o.spot].x - spots[i].x, spots[o.spot].z - spots[i].z));
    if (d > most) { most = d; c.spot = i; }
  }
  Spot &s = spots[c.spot];
  s.used = true;
  c.rider = pick((int)gRiders.size());
  c.party = rnd() < 0.12;
  const Trip &t = pickDest(trips[c.spot], pickTier(s));
  c.stops.push_back(t.landmark);
  if (c.party) c.stops.push_back(pickDest(hops[t.landmark], 0).landmark);
  c.tier = t.tier;
  c.color = c.party ? PARTY : TIER_COLOR[c.tier];
  c.t = rnd() * 6;
  c.who = randomRider(c.rider);
  c.at = {s.x, s.y, s.z};
  c.yaw = s.yaw;
  active.push_back(c);
  return true;
}
void Customers::update(double dt, double time, double px, double pz) {
  for (Customer &c : active) {
    const Spot &s = spots[c.spot];
    bool near_ = std::hypot(s.x - px, s.z - pz) < 70;
    c.at.y = s.y + (near_ ? std::max(0., sin(time * 7 + c.t)) * 0.18 : 0);
    c.yaw = near_ ? std::atan2(px - s.x, pz - s.z) : s.yaw;
  }
  for (size_t i = leaving.size(); i-- > 0;)
    if ((leaving[i].t += dt) > 5) leaving.erase(leaving.begin() + (long)i);
}
void Customers::eject(const Person *p, const V3 &from, const V3 &to, double yaw, bool happy) { leaving.push_back({p, from, to, yaw, happy}); }
void Customers::draw(double time, double px, double pz, bool rings) {
  static const Model ring = gR.model("ring"), beam = gR.model("cbeam"), dollar = gR.model("dollar"), zw = gR.model("zone/wall"), zf = gR.model("zone/floor"), zm = gR.model("zone/marker"), zb = gR.model("zone/beam");
  for (const Customer &c : active) {
    const Spot &s = spots[c.spot];
    double d = std::hypot(s.x - px, s.z - pz);
    // rings and people grow in at the edge of sight instead of popping up
    double near_ = clampd((262 - d) / 50, 0, 1), grow = clampd((215 - d) / 25, 0, 1);
    if (rings && near_ > 0) {
      Mat g = Mat::move(s.cx, terrain(s.cx, s.cz), s.cz);
      Col col = rgb(c.color);
      gR.add(ring, g * Mat::scale(1, near_, 1), col);
      // light shafts mark only the fares worth crossing town for
      double shaft = 0.24 * near_ * clampd((d - 22) / 25, 0, 1);
      if ((c.tier > 1 || c.party) && shaft > 0) gR.add(beam, g, col, (float)shaft);
      gR.add(dollar, g * Mat::move(0, 4.3 + sin(time * 3 + c.t) * 0.25, 0) * Mat::ry(time * 2.4) * Mat::scale((d > 60 ? std::min(2.2, d / 60) : 1) * near_), col);
    }
    if (grow > 0) drawPerson(*c.who, Mat::move(c.at) * Mat::ry(c.yaw) * Mat::scale(grow), d < 70 ? Pose::Cheer : Pose::Wave, time * 7 + c.t);
  }
  for (const Leaving &l : leaving) {
    Pose ps = l.happy ? Pose::Cheer : Pose::Angry;
    if (l.t < 0.75) {
      double u = l.t / 0.75;
      V3 p = l.from + (l.to - l.from) * u;
      p.y += sin(u * PI) * 1.9;
      drawPerson(*l.p, Mat::move(p) * Mat::xyz(l.happy ? u * TAU : 0, l.yaw, 0), ps, time * 14);
    } else {
      V3 p = l.to;
      if (l.happy) p.y += std::fabs(sin(time * 9)) * 0.3;
      drawPerson(*l.p, Mat::move(p) * Mat::ry(std::atan2(px - p.x, pz - p.z)), ps, time * 16);
    }
  }
  if (zone >= 0) {
    const Zone &z = landmarks[zone].zone;
    // streets slope: tilt the box to match
    double dx = z.axis == 0 ? 10 : 0, dz = 10 - dx, slope = std::atan2(terrain(z.x + dx, z.z + dz) - terrain(z.x - dx, z.z - dz), 20);
    Mat g = Mat::move(z.x, z.y, z.z) * Mat::yxz(0, z.axis == 0 ? 0 : -PI / 2, slope);
    Col green = rgb(0x39ff7a);
    gR.add(zw, g, green);
    gR.add(zf, g, green, 0.25f);
    gR.add(zm, g * Mat::move(0, 7 + sin(time * 3) * 0.5, 0) * Mat::ry(time * 1.6));
    gR.add(zb, g, green, 0.25f);
  }
}
