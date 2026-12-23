// A computer cabbie: plays the attract mode, and lets the tests drive real fares.
#include "game.h"
Autopilot gPilot;
static const int SHOW[] = {T_FRONT, T_ROLL, T_WHEELIE, T_SPIN, T_BACKFLIP};
Control Autopilot::drive(double dt, bool showy) {
  Control out;
  const Taxi &t = gTaxi;
  V2 g;
  if (gSession.hasRide && gSession.ride.dest >= 0) g = {landmarks[gSession.ride.dest].zone.x, landmarks[gSession.ride.dest].zone.z};
  else {
    double bd = 1e9;
    for (const Customer &c : gCustomers.active) {
      const Spot &s = gCustomers.spots[c.spot];
      double d = std::hypot(s.cx - t.pos.x, s.cz - t.pos.z) - c.tier * 30;
      if (d < bd) { bd = d; g = {s.cx, s.cz}; }
    }
    if (bd > 1e8) return out;
  }
  if (!has || std::hypot(g.x - goal.x, g.z - goal.z) > 1 || (re -= dt) <= 0) {
    has = true;
    goal = g;
    path = findRoute(t.pos.x, t.pos.z, g.x, g.z);
    re = 0.4;
  }
  const Route &P = path;
  double v = std::fabs(t.speed), look = 7 + v * 0.42, px = t.pos.x, pz = t.pos.z, corner = 1e9, acc = 0, limit = 1e9;
  bool have = false;
  V2 aim;
  // walk along the path to a look-ahead point, in the right-hand lanes
  for (size_t i = 1; i < P.size(); i++) {
    V2 a = P[i - 1], b = P[i];
    double l = std::hypot(b.x - a.x, b.z - a.z);
    if (l < 0.5) continue;
    double ux = (b.x - a.x) / l, uz = (b.z - a.z) / l;
    if (i + 1 < P.size() && acc < 200) {
      V2 c = P[i + 1];
      double m = std::hypot(c.x - b.x, c.z - b.z), turn = m > 0.5 ? std::acos(clampd((ux * (c.x - b.x) + uz * (c.z - b.z)) / m, -1, 1)) : 0;
      if (turn > 0.02) {
        // gentle bends have a radius; sharp ones can be cut across the width of the street
        double R = turn < 0.25 ? (l + m) / 2 / turn : 4 / (1 - cos(turn / 2)), top = std::max(12.5, std::sqrt(15 * R));
        limit = std::min(limit, top + std::max(0., acc + l - 12) * 0.62);
        if (top < 34 && corner > 1e8) corner = acc + l;
      }
    }
    if (!have && look <= l) {
      double lane = P.size() <= 2 || l < 20 ? 3 : 4;
      aim = {a.x + ux * look - uz * lane, a.z + uz * look + ux * lane};
      have = true;
    } else look -= l;
    acc += l;
  }
  double remain = std::hypot(g.x - px, g.z - pz);
  if (!have || remain < 26) aim = g;
  double err = wrapAngle(std::atan2(aim.x - px, aim.z - pz) - t.yaw);
  out.steer = clampd(-err * 2.6, -1, 1);
  double max = std::min(44., limit);
  if (remain < 95) max = std::min(max, remain < 5 ? 0 : 3.5 + remain * 0.42);
  if (std::fabs(err) > 0.6) max = std::min(max, 12.);
  // weave round slower traffic
  for (const Car &c : gTraffic.cars) {
    double dx = c.x - px, dz = c.z - pz, ah = dx * t.fx() + dz * t.fz(), sd = dx * -t.fz() + dz * t.fx();
    if (ah > 0 && ah < 8 + v * 0.7 && std::fabs(sd) < 2.6 && remain > 20) out.steer = clampd(out.steer + (sd > 0 ? -0.5 : 0.5), -1, 1);
  }
  if (v < max) out.throttle = 1;
  else if (v > max + 3) out.brake = 1;
  if (remain < 5) {
    out.throttle = 0;
    out.brake = v > 1 && t.vf > 0 ? 1 : 0;
  }
  out.dash = corner > 170 && remain > 200 && std::fabs(err) < 0.1 && v > 20;
  stuck = v < 2.5 && remain > 6 && !t.locked ? stuck + dt : 0;
  if (stuck > 0.9) {
    back = 1.1;
    stuck = 0;
    flip = -flip;
  }
  if (showy) {
    rest -= dt;
    bool clear = corner > 75 && remain > 90 && std::fabs(err) < 0.08 && v > 17 && t.onGround;
    for (const Car &c : gTraffic.cars) if (std::hypot(c.x - px, c.z - pz) < 45 && (c.x - px) * t.fx() + (c.z - pz) * t.fz() > 0) clear = false;
    if (!act.on && rest < 0 && clear) {
      nth = (nth + 1) % 5;
      act.on = true;
      act.id = SHOW[nth];
      act.t = 0.7;
    }
    if (act.on) {
      Control d = demoAt(gTricks[(size_t)act.id].demo, act.t, dt);
      act.t += dt;
      if (act.t > 2.6 || (act.t > 1.2 && t.onGround && t.balance.id < 0)) {
        act.on = false;
        rest = 3 + rnd() * 3;
      }
      d.throttle = 1;
      if (d.steer == 0) d.steer = out.steer * 0.6;
      return d;
    }
  }
  if (back > 0) {
    back -= dt;
    out.throttle = 0;
    out.brake = 1;
    out.steer = out.steer != 0 ? -out.steer : flip;
    out.dash = false;
  }
  return out;
}
