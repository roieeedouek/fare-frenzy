#include "sky.h"
#include "pack.h"
#include "render.h"
Sky gSky;
namespace {
struct Key { double t; uint32_t top, mid, low, fog, sun; double si; uint32_t sky, gnd; double hi, el, az; uint32_t cloud, shade, sea, deep; double night; };
const Key KEYS[] = {
  {0.0, 0x0b5fe8, 0x2fb4ff, 0xfff0c2, 0xbfe4f5, 0xfff1cc, 3.2, 0xb9ccff, 0xd9b48a, 1.35, 0.92, 2.3, 0xffffff, 0x8fc3f2, 0x0fb3c4, 0x0a56b0, 0},
  {0.4, 0x1257dc, 0x4fb9f7, 0xffdca0, 0xdfe0d6, 0xffdc98, 3.2, 0xbcc4f8, 0xdca876, 1.25, 0.58, 1.9, 0xfff8e6, 0xa3bdf0, 0x12a9bd, 0x0d4fa8, 0},
  {0.62, 0x4a2fae, 0xff6f7d, 0xffce55, 0xffab84, 0xff9838, 3.1, 0xd2a8f0, 0xd07a66, 1.3, 0.24, 1.62, 0xffe0a8, 0xe2568f, 0xf0806c, 0x5a36a8, 0.35},
  {0.8, 0x1c1470, 0x9c2fa6, 0xff6f6a, 0x9a4f9e, 0xff7f86, 1.55, 0x8a72e8, 0x6b3f86, 1.2, 0.16, 1.55, 0xff86b0, 0x5a2f9c, 0x7a44b8, 0x241a7c, 0.85},
  {1.0, 0x0a0838, 0x2a2190, 0x7a3fb8, 0x352c86, 0xa5b0ff, 1.2, 0x6a74ec, 0x46307c, 1.2, 0.7, 2.1, 0x5a55c0, 0x27237c, 0x2a46b0, 0x0d0f58, 1},
};
struct Gull { double x, z, r, h, a, s, f; };
std::vector<Gull> gulls;
std::vector<V3> balloons;
struct Boat { double x, z, a; };
std::vector<Boat> boats;
struct { double x = 0, y = 0, z = 0, r = 0; } ferris;
Model blimpM, gullM, wheelM, cabinM[12], boatM[12], balloonM[4];
} // namespace

void Sky::init() {
  for (auto &r : gPack.rows("balloon")) balloons.push_back({num(r[1]), num(r[2]), num(r[3])});
  for (auto &r : gPack.rows("boat")) boats.push_back({num(r[1]), num(r[2]), num(r[3])});
  for (auto &r : gPack.rows("gull")) gulls.push_back({num(r[0]), num(r[1]), num(r[2]), num(r[3]), num(r[4]), num(r[5]), num(r[6])});
  for (auto &r : gPack.rows("ferris")) ferris = {num(r[0]), num(r[1]), num(r[2]), num(r[3])};
  blimpM = gR.model("blimp");
  gullM = gR.model("gull");
  wheelM = gR.model("ferris/wheel");
  for (int i = 0; i < 12; i++) cabinM[i] = gR.model(fmt("ferris/cabin%d", i)), boatM[i] = gR.model(fmt("boat%d", i));
  for (int i = 0; i < 4; i++) balloonM[i] = gR.model(fmt("balloon%d", i));
}
void Sky::setTime(double t) {
  if (std::fabs(t - tod) < 0.0005) return;
  tod = t;
  int i = 0;
  while (i < 3 && t > KEYS[i + 1].t) i++;
  const Key &a = KEYS[i], &b = KEYS[i + 1];
  double k = clampd((t - a.t) / (b.t - a.t), 0, 1);
  Light &l = gR.light;
  auto m = [&](uint32_t p, uint32_t q) { return mix(rgb(p), rgb(q), k); };
  l.top = m(a.top, b.top); l.mid = m(a.mid, b.mid); l.low = m(a.low, b.low); l.fog = m(a.fog, b.fog); l.sun = m(a.sun, b.sun);
  l.sky = m(a.sky, b.sky); l.gnd = m(a.gnd, b.gnd); l.cloud = m(a.cloud, b.cloud); l.shade = m(a.shade, b.shade); l.sea = m(a.sea, b.sea); l.deep = m(a.deep, b.deep);
  double el = lerp(a.el, b.el, k), az = lerp(a.az, b.az, k);
  l.sunDir = norm({-sin(az) * cos(el), sin(el), -cos(az) * cos(el)});
  night = lerp(a.night, b.night, k);
  l.night = (float)night;
  l.ink = (float)clampd(1 - (night - 0.3) / 0.4, 0, 1);
  l.sunI = (float)lerp(a.si, b.si, k);
  l.hemiI = (float)lerp(a.hi, b.hi, k);
  lit = smooth01(clampd((night - 0.15) / 0.6, 0, 1));
  l.lit = (float)lit;
}
void Sky::draw(double time) {
  double a = time * 0.035;
  gR.add(blimpM, Mat::move(cos(a) * 260 + 20, 150 + sin(time * 0.4) * 3, sin(a) * 210) * Mat::ry(-a));
  for (size_t i = 0; i < balloons.size(); i++)
    gR.add(balloonM[i & 3], Mat::move(balloons[i].x, balloons[i].y - cos(time * 0.5 + i * 2.0) * 2.4, balloons[i].z) * Mat::scale(1.3));
  for (size_t i = 0; i < boats.size() && i < 12; i++) {
    const Boat &u = boats[i];
    double an = u.a + time * 0.02;
    gR.add(boatM[i], Mat::move(u.x + cos(an) * 40, sin(time + u.x) * 0.25, u.z + sin(an) * 60) * Mat::xyz(0, -an, sin(time * 0.8 + u.z) * 0.08));
  }
  for (const Gull &g : gulls) {
    double an = g.a + time * g.s;
    gR.add(gullM, Mat::move(g.x + cos(an) * g.r, g.h + sin(time + g.a) * 2, g.z + sin(an) * g.r) * Mat::xyz(0, -an, -0.35) * Mat::scale(1, 1 + 1.6 * sin(time * g.f + g.a), 1));
  }
  gR.add(wheelM, Mat::move(ferris.x, ferris.y, ferris.z) * Mat::rz(time * 0.16));
  for (int k = 0; k < 12; k++) {
    double an = time * 0.16 + k / 12.0 * 6.283;
    gR.add(cabinM[k], Mat::move(ferris.x + cos(an) * ferris.r, ferris.y + sin(an) * ferris.r, ferris.z) * Mat::rz(sin(time * 1.3 + k) * 0.06));
  }
}
