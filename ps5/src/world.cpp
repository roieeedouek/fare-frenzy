#include "game.h"
#include "pack.h"
World gWorld;
Props gProps;

// A flat grid over everything drivable: the city on the left, the stunt pier far to the east.
static constexpr double CELL = 24, GX0 = -1200, GZ0 = -960;
static constexpr int GW = 376, GH = 80;
static std::vector<std::vector<int>> solidGrid, deckGrid, propGrid;
static int gx(double x) { return (int)std::floor((x - GX0) / CELL); }
static int gz(double z) { return (int)std::floor((z - GZ0) / CELL); }
static const std::vector<int> *cell(const std::vector<std::vector<int>> &g, int cx, int cz) {
  if (cx < 0 || cz < 0 || cx >= GW || cz >= GH) return nullptr;
  return &g[cz * GW + cx];
}
static void insert(std::vector<std::vector<int>> &g, int id, double x0, double z0, double x1, double z1) {
  for (int cx = std::max(0, gx(x0)); cx <= std::min(GW - 1, gx(x1)); cx++)
    for (int cz = std::max(0, gz(z0)); cz <= std::min(GH - 1, gz(z1)); cz++) g[cz * GW + cx].push_back(id);
}

void World::load() {
  solidGrid.resize(GW * GH);
  deckGrid.resize(GW * GH);
  Blob b = gPack.get("solids");
  const float *f = (const float *)b.data;
  for (size_t i = 0; i < b.size / 52; i++, f += 13) {
    solids.push_back({f[0], f[1], f[2], f[3], f[4], f[5], f[6] > 0.5f, f[7] > 0.5f, f[8], f[9], f[10], f[11], cos(f[12]), sin(f[12])});
    insert(solidGrid, (int)i, f[0], f[1], f[2], f[3]);
  }
  b = gPack.get("decks");
  f = (const float *)b.data;
  for (size_t i = 0; i < b.size / 28; i++, f += 7) {
    Deck d{f[0], f[1], f[2], f[3], f[4], f[5], f[6], 0, 0, 0};
    d.len = std::hypot(d.bx - d.ax, d.bz - d.az);
    d.dx = (d.bx - d.ax) / d.len;
    d.dz = (d.bz - d.az) / d.len;
    decks.push_back(d);
    double r = d.half + 0.5;
    insert(deckGrid, (int)i, std::min(d.ax, d.bx) - r, std::min(d.az, d.bz) - r, std::max(d.ax, d.bx) + r, std::max(d.az, d.bz) + r);
  }
}
/** Highest drivable surface at (x, z) that is reachable from height y. */
double World::ground(double x, double z, double y, double step) {
  double h = terrain(x, z);
  onDeck = false;
  int cx = gx(x), cz = gz(z);
  if (auto *c = cell(deckGrid, cx, cz))
    for (int i : *c) {
      const Deck &d = decks[i];
      double rx = x - d.ax, rz = z - d.az, t = rx * d.dx + rz * d.dz;
      if (t < 0 || t > d.len || std::fabs(rx * d.dz - rz * d.dx) > d.half) continue;
      double dy = d.ay + (d.by - d.ay) * t / d.len;
      if (dy > h && dy <= y + step) { h = dy; onDeck = true; }
    }
  if (auto *c = cell(solidGrid, cx, cz))
    for (int i : *c) {
      const Solid &s = solids[i];
      if (s.noTop || s.y1 <= h || s.y1 > y + 0.7) continue;
      if (s.inside(x, z, 0)) { h = s.y1; onDeck = true; }
    }
  return h;
}
/** Push a circle out of solids; gives the last contact normal. */
bool World::collide(double &px, double &pz, double r, double y, V2 &n) {
  bool hit = false;
  stamp++;
  for (int cx = gx(px - r), cx1 = gx(px + r); cx <= cx1; cx++)
    for (int cz = gz(pz - r), cz1 = gz(pz + r); cz <= cz1; cz++) {
      auto *c = cell(solidGrid, cx, cz);
      if (!c) continue;
      for (int i : *c) {
        Solid &s = solids[i];
        if (s.stamp == stamp) continue;
        s.stamp = stamp;
        if (y + 0.55 > s.y1 || y + 1.4 < s.y0) continue;
        // turned boxes are handled in their own frame
        double qx = px, qz = pz, x0 = s.x0, x1 = s.x1, z0 = s.z0, z1 = s.z1;
        if (s.turned) {
          double ax = px - s.cx, az = pz - s.cz;
          qx = ax * s.c - az * s.s; qz = ax * s.s + az * s.c;
          x0 = -s.hx; x1 = s.hx; z0 = -s.hz; z1 = s.hz;
        }
        double dx = qx - clampd(qx, x0, x1), dz = qz - clampd(qz, z0, z1), d = std::hypot(dx, dz), push;
        if (d >= r) continue;
        if (d < 1e-5) { // centre inside: leave by the nearest face
          double l = qx - x0, rr = x1 - qx, t = qz - z0, b = z1 - qz, m = std::min({l, rr, t, b});
          dx = m == l ? -1 : m == rr ? 1 : 0;
          dz = dx != 0 ? 0 : m == t ? -1 : 1;
          push = m + r;
        } else { dx /= d; dz /= d; push = r - d; }
        if (s.turned) { double tx = dx * s.c + dz * s.s; dz = -dx * s.s + dz * s.c; dx = tx; }
        px += dx * push;
        pz += dz * push;
        n = {dx, dz};
        hit = true;
      }
    }
  return hit;
}
/** Fraction of the segment that is free of solids; used by the camera. */
double World::sweep(const V3 &a, const V3 &b) const {
  const int steps = 16;
  for (int i = 1; i <= steps; i++) {
    V3 p = a + (b - a) * ((double)i / steps);
    if (auto *c = cell(solidGrid, gx(p.x), gz(p.z)))
      for (int k : *c) {
        const Solid &s = solids[k];
        if (p.y > s.y0 && p.y < s.y1 && s.inside(p.x, p.z, 0.4)) return (i - 1.0) / steps;
      }
  }
  return 1;
}
void World::propsNear(double x, double z, double r, const std::function<void(Prop &)> &cb) {
  for (int cx = gx(x - r); cx <= gx(x + r); cx++)
    for (int cz = gz(z - r); cz <= gz(z + r); cz++)
      if (auto *c = cell(propGrid, cx, cz))
        for (int i : *c) {
          Prop &p = gProps.list[i];
          if (std::hypot(p.x - x, p.z - z) < r + p.r) cb(p);
        }
}

// ------------------------------------------------------------------- props
void Props::load() {
  for (auto &r : gPack.rows("prop")) types.push_back({r[1], r[2] == "1", gR.model("prop/" + r[1])});
  propGrid.resize(GW * GH);
  Blob b = gPack.get("props");
  const float *f = (const float *)b.data;
  for (size_t i = 0; i < b.size / 44; i++, f += 11) {
    list.push_back({(int)f[0], f[1], f[2], f[3], f[4], f[5], f[6], f[7] > 0.5f, {f[8], f[9], f[10]}});
    insert(propGrid, (int)i, f[1], f[3], f[1], f[3]);
  }
}
/** Knock a prop flying with the given horizontal velocity. */
void Props::smash(Prop &p, double vx, double vz) {
  if (p.state) return;
  p.state = 1;
  double k = p.heavy ? 0.35 : 0.85;
  Fly f{};
  f.p = (int)(&p - list.data());
  f.x = p.x; f.y = p.y; f.z = p.z;
  f.vx = vx * k + rnd(5); f.vz = vz * k + rnd(5); f.vy = p.heavy ? 4 : 6 + rnd() * 6;
  f.wx = rnd(10); f.wz = rnd(10);
  if (p.heavy || types[p.type].name == "lamp") { // tall things topple in the direction of travel
    double l = std::hypot(vx, vz);
    if (l == 0) l = 1;
    f.topple = true;
    f.ax = vz / l; f.az = -vx / l; f.a = 0; f.w = 2;
    f.vx = vx * 0.12; f.vz = vz * 0.12; f.vy = 1.5;
  }
  flying.push_back(f);
}
void Props::update(double dt, const V3 &viewer) {
  for (size_t i = flying.size(); i-- > 0;) {
    Fly &f = flying[i];
    f.t += dt;
    if (f.t < 8) {
      f.vy -= 24 * dt;
      f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
      double g = terrain(f.x, f.z) + 0.12;
      if (f.y < g) {
        f.y = g;
        f.vy = std::fabs(f.vy) > 3 ? -f.vy * 0.4 : 0;
        f.vx *= 0.7; f.vz *= 0.7; f.wx *= 0.6; f.wz *= 0.6;
      }
      if (f.topple) { f.w += dt * 6; f.a = std::min(PI / 2 - 0.06, f.a + f.w * dt); }
      else { f.rx += f.wx * dt; f.rz += f.wz * dt; }
    }
    Prop &p = list[f.p];
    if (f.t > 25 && std::hypot(viewer.x - p.x, viewer.z - p.z) > 160) { // quietly restock once the player has moved on
      p.state = 0;
      flying.erase(flying.begin() + (long)i);
    }
  }
}
void Props::draw() {
  const V3 &c = gR.cam.pos;
  for (const Prop &p : list) {
    double dx = p.x - c.x, dz = p.z - c.z;
    if (p.state || dx * dx + dz * dz > 700 * 700) continue;
    const Type &t = types[p.type];
    gR.add(t.model, Mat::move(p.x, p.y, p.z) * Mat::ry(p.yaw) * Mat::scale(p.s), t.tint ? p.tint : Col{});
  }
  for (const Fly &f : flying) {
    const Prop &p = list[f.p];
    const Type &t = types[p.type];
    double k = p.s * (f.topple ? (f.t > 6 ? 1 - (f.t - 6) * 2 : 1) : f.t > 5 ? 1 - (f.t - 5) * 2 : 1);
    if (k <= 0) continue;
    Mat m = f.topple ? Mat::move(f.x, f.y + 0.1, f.z) * Mat::axis(f.ax, 0, f.az, f.a) * Mat::ry(p.yaw) : Mat::move(f.x, f.y + 0.2, f.z) * Mat::xyz(f.rx, p.yaw, f.rz);
    gR.add(t.model, m * Mat::scale(k), t.tint ? p.tint : Col{});
  }
}
void Props::reset() {
  for (Fly &f : flying) list[f.p].state = 0;
  flying.clear();
}
