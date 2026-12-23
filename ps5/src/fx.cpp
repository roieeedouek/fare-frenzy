// Particles, skid marks and flying coins.
#include "game.h"
Fx gFx;
static constexpr int MAXP = 1400, SKID = 1600, COINS = 60, SPLATS = 48;
void Fx::init() {
  p.resize(MAXP);
  coins.resize(COINS);
  skids.assign(SKID * 4, SkidVert{});
  splats.resize(SPLATS);
  gR.skids = &skids;
}
void Fx::spawn(double x, double y, double z, double vx, double vy, double vz, double size, double life, uint32_t color, const FxOpt &o) {
  p[head] = {life, life, x, y, z, vx, vy, vz, size, o.grow, o.alpha, o.grav, o.drag, o.puff, rgb(color)};
  head = (head + 1) % MAXP;
}
/** A small cartoon puff: it pops up, swells a little and is gone. */
void Fx::smoke(double x, double y, double z, double vx, double vz, uint32_t color, double k) {
  spawn(x, y, z, vx * 0.12 + rnd(1.6), 0.9 + rnd() * 1.1, vz * 0.12 + rnd(1.6), (0.45 + rnd() * 0.25) * k, 0.4 + rnd() * 0.3, color, {1.9 * k, 0.72, 0, 2.2, true});
}
void Fx::sparks(double x, double y, double z, int n, uint32_t color, double w) {
  for (int i = 0; i < n; i++) spawn(x, y, z, rnd(w * 1.6), rnd() * w, rnd(w * 1.6), 0.16 + rnd() * 0.14, 0.35 + rnd() * 0.4, i % 3 ? color : 0xffffff, {0, 1, 22, 1});
}
void Fx::burst(double x, double y, double z, int n, const std::vector<uint32_t> &c, double w, double size) {
  for (int i = 0; i < n; i++) spawn(x, y, z, rnd(w * 2), rnd() * w * 1.3, rnd(w * 2), size * (0.6 + rnd()), 0.8 + rnd() * 0.8, c[(size_t)i % c.size()], {0, 1, 13, 0.6});
}
void Fx::splash(double x, double z, double k) {
  for (int i = 0; i < 46 * k; i++) {
    double a = rnd() * TAU, r = 2 + rnd() * 7;
    spawn(x, 0.2, z, cos(a) * r, 5 + rnd() * 9 * k, sin(a) * r, 0.6 + rnd() * 0.7, 0.9 + rnd() * 0.5, i % 3 ? 0xffffff : 0xa5e8ff, {0, 0.8, 20, 1});
  }
}
void Fx::coin(double x, double y, double z, double vx, double vz) {
  coins[coinHead] = {0.9, x, y, z, vx + rnd(5), 7 + rnd() * 4, vz + rnd(5), rnd() * 6};
  coinHead = (coinHead + 1) % COINS;
}
void Fx::skid(int id, bool on, double x, double y, double z, double rx, double rz, const Ribbon &o) {
  Last &l = last[id];
  if (!on) { l.on = false; return; }
  const Col c = rgb(o.color);
  auto vert = [&](double s) { return SkidVert{(float)(x + rx * o.w * s), (float)(y + 0.05 + o.ry * o.w * s), (float)(z + rz * o.w * s), (float)now, c.r, c.g, c.b, (float)o.strength, (float)o.life}; };
  SkidVert a = vert(-1), b = vert(1);
  if (l.on) {
    double d = len(V3{x - l.x, y - l.y, z - l.z});
    if (d < 0.45) return;
    if (d < 5) {
      SkidVert *v = &skids[(size_t)skidHead * 4];
      v[0] = l.l; v[1] = l.r; v[2] = b; v[3] = a;
      skidHead = (skidHead + 1) % SKID;
    }
  }
  l = {true, x, y, z, a, b};
}
void Fx::splat(double x, double y, double z, double pitch, double roll, double size, uint32_t color, double life) {
  splats[(size_t)splatHead] = {x, y + 0.05 + splatHead * 0.0006, z, pitch, roll, size, now, life, rgb(color), pick(60)};
  splatHead = (splatHead + 1) % SPLATS;
}
void Fx::wash() {
  skids.assign(SKID * 4, SkidVert{});
  splats.assign(SPLATS, Splat{});
  for (Last &l : last) l.on = false;
}
void Fx::shade(double x, double y, double z, double yaw, double pitch, double roll, double width, double length, double lift) {
  if (lift > 5) return;
  Mat m = Mat::move(x, y + 0.045, z) * Mat::yxz(pitch, yaw, roll) * Mat::scale(width + 0.7 + lift * 0.3, 1, length + 0.7 + lift * 0.3);
  Inst i;
  memcpy(i.m, m.m, sizeof i.m);
  i.tint[0] = i.tint[1] = i.tint[2] = 0;
  i.tint[3] = (float)(0.62 * (1 - lift / 5));
  gR.contacts.push_back(i);
}
void Fx::update(double dt) {
  for (P &q : p) {
    if (q.life <= 0) continue;
    q.life -= dt;
    double d = std::exp(-q.drag * dt);
    q.vx *= d;
    q.vz *= d;
    q.vy = q.vy * d - q.grav * dt;
    q.x += q.vx * dt;
    q.y += q.vy * dt;
    q.z += q.vz * dt;
    q.size += q.grow * dt;
  }
  now += dt;
  gR.skidTime = (float)now;
  for (Coin &c : coins) {
    if (c.life <= 0) continue;
    c.life -= dt;
    c.vy -= 20 * dt;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.z += c.vz * dt;
    c.a += dt * 14;
  }
}
void Fx::draw() {
  static const Model coinM = gR.model("coin");
  for (size_t i = 0; i < p.size(); i++) {
    const P &q = p[i];
    if (q.life <= 0 || q.size <= 0) continue;
    // a negative size asks for the puff picture; whole numbers above the alpha pick its turn
    double a = std::min(0.99, q.alpha * std::min(1., q.life / q.max * 1.6)) + (double)(i * 7 % 16);
    gR.particles.push_back({(float)q.x, (float)q.y, (float)q.z, (float)(q.puff ? -q.size : q.size), q.c.r, q.c.g, q.c.b, (float)a});
  }
  gR.splats.clear();
  for (const Splat &q : splats) {
    double g = now - q.born, a = 1 - smooth01(clampd((g / q.life - 0.7) / 0.3, 0, 1)), w = q.size * (1 - std::exp(-g * 22));
    if (a <= 0) continue;
    Mat m = Mat::move(q.x, q.y, q.z) * Mat::yxz(q.pitch, 0, q.roll) * Mat::scale(w, 1, w);
    Inst i;
    memcpy(i.m, m.m, sizeof i.m);
    i.tint[0] = q.c.r; i.tint[1] = q.c.g; i.tint[2] = q.c.b;
    i.tint[3] = (float)(q.seed + std::min(0.99, a)); // the whole part picks a shape
    gR.splats.push_back(i);
  }
  for (const Coin &c : coins)
    if (c.life > 0) gR.add(coinM, Mat::move(c.x, c.y, c.z) * Mat::ry(c.a) * Mat::scale(std::min(1., c.life * 4)));
}
