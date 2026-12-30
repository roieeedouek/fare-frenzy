// Street traffic: lane following, simple junction etiquette, and becoming a pinball
// when the player gets involved.
#include "game.h"
#include "pack.h"
Traffic gTraffic;
static const uint32_t COLORS[] = {0xff4b33, 0x2f7fe0, 0xffffff, 0x36c46b, 0xff8a1f, 0x8f6bff, 0x19c3b2, 0xff5dae, 0xd9dee4, 0x3c4250, 0xa8d64a, 0xf2e6c8};
static int busType = -1;

void Traffic::load() {
  for (auto &r : gPack.rows("traffic")) {
    if (r[0] == "bus") busType = (int)types.size();
    for (int i = atoi(r[5].c_str()); i > 0; i--) bag.push_back((int)types.size());
    types.push_back({r[0], num(r[1]), num(r[2]), num(r[3]), num(r[4]), gR.model("traffic/" + r[0] + "/paint"), gR.model("traffic/" + r[0] + "/trim")});
  }
  cars.reserve(128);
}
void Traffic::clear() {
  cars.clear();
  for (Node &n : nodes) { n.lock.on = false; n.lock.gen++; }
}
/** Which of four crossing directions a heading belongs to: cars on the same one share a junction. */
static int phase(double dx, double dz) { return (((int)std::lround(std::atan2(dz, dx) / (PI / 4)) % 4) + 4) % 4; }
/** Lane offset, in metres to the right of the line from node a to node b. */
static double laneOf(const Edge *e, int dir, bool outer) {
  int side = e->axis == 1 ? -dir : dir; // parked transporters are filed by compass side
  if (e->flyover) outer = true;
  if (e->parked[side > 0 ? 0 : 1]) outer = false;
  return dir * (outer ? LANE_OUT : LANE_IN);
}
static double laneLen(const Edge *e) { return e->len - e->inA - e->inB; }
struct Lane { double x, z, yaw; };
/** Lane point s metres after the junction the car came from, with its yaw. */
static Lane lanePoint(const Edge *e, int dir, double off, double s) {
  Along p = e->at(dir > 0 ? e->inA + s : e->len - e->inB - s);
  return {p.x - p.dz * off, p.z + p.dx * off, std::atan2(p.dx * dir, p.dz * dir)};
}

void Traffic::spawn(double near_, const V3 *camDir) {
  const double px = gTaxi.pos.x, pz = gTaxi.pos.z;
  for (int tries = 0; tries < 14; tries++) {
    Edge *e = &edges[pick((int)edges.size())];
    double len = laneLen(e), s = rnd() * len;
    Along at = e->at(e->inA + s);
    double d = std::hypot(at.x - px, at.z - pz);
    if (d < near_ || d > 340) continue;
    if (camDir && d < 210 && (at.x - px) * camDir->x + (at.z - pz) * camDir->z > d * 0.5) continue;
    int dir = rnd() < 0.5 ? 1 : -1, type = bag[pick((int)bag.size())];
    if (e->flyover && types[type].half > 1.1) continue;
    double off = laneOf(e, dir, rnd() < 0.5), from = dir > 0 ? s : len - s;
    bool busy = false;
    for (const Car &c : cars) busy = busy || (c.e == e && c.dir == dir && c.off == off && std::fabs(c.s - from) < 14);
    if (busy) continue;
    Car c{type, e, dir, off, from, len};
    c.cruise = 10 + rnd() * 5;
    c.color = type == busType ? 0xff8a1f : COLORS[pick(12)];
    Lane p = lanePoint(e, dir, off, from);
    c.x = p.x;
    c.z = p.z;
    c.yaw = p.yaw;
    c.y = terrain(p.x, p.z);
    cars.push_back(c);
    return;
  }
}
void Traffic::pickNext(Car &c) {
  Node *node = c.dir > 0 ? c.e->b : c.e->a;
  Edge *opts[8];
  int n = 0;
  for (Link &l : node->links) if (l.edge != c.e && !(l.edge->flyover && types[c.type].half > 1.1) && n < 8) opts[n++] = l.edge;
  Edge *e = n ? opts[pick(n)] : node->links[0].edge;
  int dir = e->a == node ? 1 : -1;
  Lane a = lanePoint(c.e, c.dir, c.off, c.len), b = lanePoint(e, dir, LANE_IN * dir, 0);
  double ax = sin(a.yaw), az = cos(a.yaw), ahead = ax * sin(b.yaw) + az * cos(b.yaw); // 1 straight on, 0 a right-angle turn
  double off = laneOf(e, dir, ahead > 0.8 ? std::fabs(c.off) > 4 : rnd() < 0.5);
  b = lanePoint(e, dir, off, 0);
  // steer through the point where the two lanes would meet
  double bx = sin(b.yaw), bz = cos(b.yaw), cross = ax * bz - az * bx;
  V2 k{(a.x + b.x) / 2, (a.z + b.z) / 2};
  if (std::fabs(cross) > 0.2) {
    double t = ((b.x - a.x) * bz - (b.z - a.z) * bx) / cross, u = ((b.x - a.x) * az - (b.z - a.z) * ax) / cross;
    if (t > 0 && u < 0) k = {a.x + ax * t, a.z + az * t};
  }
  c.next = {true, e, dir, off, {a.x, a.z}, {b.x, b.z}, k, node, std::max(0.1, std::hypot(a.x - k.x, a.z - k.z) + std::hypot(b.x - k.x, b.z - k.z)), phase(ax, az), ahead};
}
void Traffic::release(Car &c) {
  if (!c.locked) return;
  Lock &l = c.locked->lock;
  if (l.on && l.gen == c.lockGen && --l.count <= 0) { l.on = false; l.gen++; }
  c.locked = nullptr;
}
void Traffic::clearNear(double x, double z, double reach) {
  for (size_t i = cars.size(); i-- > 0;) {
    if (std::hypot(cars[i].x - x, cars[i].z - z) > reach) continue;
    release(cars[i]);
    cars.erase(cars.begin() + (long)i);
  }
}
void Traffic::update(double dt, double time, const V3 &camDir) {
  if (!enabled) return;
  for (size_t i = cars.size(); i-- > 0;) {
    Car &c = cars[i];
    double d = std::hypot(c.x - gTaxi.pos.x, c.z - gTaxi.pos.z);
    if (d > 390 || (c.state == Car::Hit && ((c.t > 5 && d > 70) || c.t > 14))) {
      release(c);
      cars.erase(cars.begin() + (long)i);
    }
  }
  bool thin = cars.size() < count * 0.6;
  for (int budget = thin ? 6 : 1; cars.size() < count && budget-- > 0;) spawn(cars.size() < count * 0.6 && time < 2 ? 40 : 130, time < 2 ? nullptr : &camDir);
  for (Car &c : cars) {
    c.grow = std::min(1., c.grow + dt * 3);
    c.cool = std::max(0., c.cool - dt);
    if (c.state == Car::Hit) tumble(c, dt);
    else drive(c, dt);
    interact(c, dt);
  }
}
void Traffic::drive(Car &c, double dt) {
  const CarType &T = types[c.type];
  double target = c.cruise, fx = sin(c.yaw), fz = cos(c.yaw);
  // follow the car ahead
  for (const Car &o : cars) {
    if (&o == &c || std::fabs(o.x - c.x) > 22 || std::fabs(o.z - c.z) > 22) continue;
    double dx = o.x - c.x, dz = o.z - c.z, ahead = dx * fx + dz * fz, side = std::fabs(dx * -fz + dz * fx);
    if (ahead <= 0 || side > T.half + types[o.type].half) continue;
    if (cos(o.yaw - c.yaw) < -0.3 && o.state != Car::Hit) continue;
    double gap = ahead - (T.len + types[o.type].len) / 2;
    if (gap < 9) target = std::min(target, std::max(0., (gap - 2) * 1.6));
  }
  {
    double dx = gTaxi.pos.x - c.x, dz = gTaxi.pos.z - c.z, ahead = dx * fx + dz * fz, side = std::fabs(dx * -fz + dz * fx);
    if (ahead > 0 && ahead < 16 && side < 2.3 && std::fabs(gTaxi.pos.y - c.y) < 2) {
      target = std::min(target, std::max(0., (ahead - 6.5) * 1.4));
      c.honk -= dt;
      if (c.v < 2 && c.honk <= 0) {
        c.honk = 1.5 + rnd() * 3;
        Event e{Ev::Honk};
        e.x = c.x;
        e.z = c.z;
        onEvent(e);
      }
    }
  }
  if (c.state == Car::Road) {
    if (!c.next.on && c.s > c.len - 22) pickNext(c);
    if (c.next.on && !c.locked) {
      Lock &l = c.next.node->lock;
      double room = c.len - c.s;
      if (room < 9) {
        if (!l.on || (l.axis == c.next.axis && l.age < 5) || c.wait > 7) {
          if (!l.on) { l.on = true; l.axis = c.next.axis; l.count = 0; l.age = 0; l.gen++; }
          l.count++;
          c.locked = c.next.node;
          c.lockGen = l.gen;
          c.wait = 0;
        } else {
          target = std::min(target, std::max(0., (room - 2) * 1.5));
          c.wait += dt;
        }
      }
    }
    if (c.next.on && c.next.ahead < 0.8 && c.len - c.s < 14) target = std::min(target, c.next.ahead > 0.5 ? 9.5 : 7.5);
  } else target = std::min(target, c.next.ahead > 0.8 ? c.cruise : c.next.ahead > 0.5 ? 9.5 : 7.5);
  if (c.locked) c.locked->lock.age += dt / std::max(1, c.locked->lock.count);

  c.v += clampd(target - c.v, -18 * dt, 6 * dt);
  double px = c.x, pz = c.z;
  auto place = [&](double s) {
    Lane p = lanePoint(c.e, c.dir, c.off, s);
    c.x = p.x;
    c.z = p.z;
    c.yaw = p.yaw;
  };
  if (c.state == Car::Road) {
    c.s += c.v * dt;
    if (c.s >= c.len) {
      if (!c.next.on) pickNext(c);
      c.state = Car::Turning;
      c.u = (c.s - c.len) / c.next.len;
    } else place(c.s);
  }
  if (c.state == Car::Turning) {
    const Turn n = c.next;
    c.u += c.v * dt / n.len;
    if (c.u >= 1) {
      c.state = Car::Road;
      c.e = n.edge;
      c.dir = n.dir;
      c.off = n.off;
      c.s = 0;
      c.len = laneLen(n.edge);
      c.next.on = false;
      release(c);
      place(0);
    } else {
      double u = c.u, a = (1 - u) * (1 - u), b = 2 * u * (1 - u), d = u * u;
      c.x = a * n.a.x + b * n.k.x + d * n.b.x;
      c.z = a * n.a.z + b * n.k.z + d * n.b.z;
      c.yaw = std::atan2((1 - u) * (n.k.x - n.a.x) + u * (n.b.x - n.k.x), (1 - u) * (n.k.z - n.a.z) + u * (n.b.z - n.k.z));
    }
  }
  c.vx = (c.x - px) / dt;
  c.vz = (c.z - pz) / dt;
  double h = T.len * 0.35, sx = sin(c.yaw) * h, sz = cos(c.yaw) * h, yf = terrain(c.x + sx, c.z + sz), yb = terrain(c.x - sx, c.z - sz);
  c.y = (yf + yb) / 2;
  c.pitch = -std::atan2(yf - yb, 2 * h);
  c.roll *= 0.9;
}
void Traffic::tumble(Car &c, double dt) {
  c.t += dt;
  c.vy -= 26 * dt;
  c.x += c.vx * dt;
  c.z += c.vz * dt;
  c.y += c.vy * dt;
  V2 n;
  if (gWorld.collide(c.x, c.z, 1.2, c.y, n)) {
    double vn = c.vx * n.x + c.vz * n.z;
    if (vn < 0) { c.vx -= n.x * vn * 1.4; c.vz -= n.z * vn * 1.4; c.w *= -0.6; }
  }
  double g = gWorld.ground(c.x, c.z, c.y + 0.5);
  if (c.y <= g) {
    c.y = g;
    c.vy = c.vy < -5 ? c.vy * -0.3 : 0;
    double f = std::exp(-2.1 * dt);
    c.vx *= f;
    c.vz *= f;
    c.w *= std::exp(-2.4 * dt);
    c.roll += (c.rollTo - c.roll) * damp(6, dt);
    c.pitch -= c.pitch * damp(4, dt);
  } else { c.roll += c.wr * dt; c.pitch += c.wp * dt; }
  c.yaw = wrapAngle(c.yaw + c.w * dt);
}
/** Contact, near-miss and leap detection against the player. */
void Traffic::interact(Car &c, double) {
  Taxi &t = gTaxi;
  const CarType &T = types[c.type];
  double dx = c.x - t.pos.x, dz = c.z - t.pos.z;
  if (std::fabs(dx) > 14 || std::fabs(dz) > 14) { c.hasRel = false; return; }
  double fx = t.fx(), fz = t.fz(), ahead = dx * fx + dz * fz, side = dx * -fz + dz * fx, dy = t.pos.y - c.y;
  // circles along both cars
  int n = T.len > 7 ? 4 : 2;
  double r = T.half + 0.12, cf = sin(c.yaw), cg = cos(c.yaw), pen = 0, nx = 0, nz = 0;
  for (int i = 0; i < n; i++) {
    double q = ((double)i / (n - 1) - 0.5) * (T.len - 2 * r), ax = c.x + cf * q, az = c.z + cg * q;
    for (double s : {1.35, -1.35}) {
      double bx = t.pos.x + fx * s, bz = t.pos.z + fz * s, d = std::hypot(ax - bx, az - bz), p = r + 1.02 - d;
      if (p > pen) { pen = p; nx = (bx - ax) / (d > 0 ? d : 1); nz = (bz - az) / (d > 0 ? d : 1); }
    }
  }
  Event e{Ev::Near};
  e.car = &c;
  if (pen > 0 && dy < T.h && dy > -2.2) {
    c.hasRel = false;
    if (!t.onGround && dy > T.h * 0.55 && t.vel.y < 3) { // pounced on the roof: bounce
      t.vel.y = 8.5;
      t.pos.y = c.y + T.h + 0.05;
      if (c.cool <= 0) { e.t = Ev::Stomp; onEvent(e); }
      c.cool = 1;
      return;
    }
    double M = t.stats().mass, m = T.mass;
    t.pos.x += nx * pen * 0.7;
    t.pos.z += nz * pen * 0.7;
    if (c.state == Car::Hit) { c.x -= nx * pen * 0.3; c.z -= nz * pen * 0.3; }
    double rv = (t.vel.x - c.vx) * nx + (t.vel.z - c.vz) * nz;
    if (rv >= 0) return;
    double j = -1.35 * rv / (1 / M + 1 / m);
    // the taxi is the star of this show: it keeps more momentum than physics would allow
    t.vel.x += nx * j / M * 0.55;
    t.vel.z += nz * j / M * 0.55;
    double force = -rv;
    if (force > 5.5 || c.state == Car::Hit) {
      if (c.state != Car::Hit) {
        release(c);
        c.state = Car::Hit;
        c.next.on = false;
        c.t = c.rollTo = c.wr = c.wp = 0;
      }
      c.vx -= nx * j / m * 1.05;
      c.vz -= nz * j / m * 1.05;
      double kick = clampd(force / 38, 0, 1) / std::sqrt(m);
      if (kick > 0.18) {
        c.vy = std::max(c.vy, 3 + kick * 11);
        c.wr = rnd(9) * kick;
        c.wp = rnd(5) * kick;
        c.rollTo = kick > 0.55 && rnd() < 0.45 ? PI * (c.wr < 0 ? -1 : 1) : 0;
      }
      c.w += rnd(9) * kick + (nx * fz - nz * fx) * 2 * kick;
      c.cool = 2;
      e.t = Ev::Bump;
      e.force = force;
      e.x = c.x + nx * T.half;
      e.z = c.z + nz * T.half;
      onEvent(e);
    }
    return;
  }
  if (c.hasRel && c.rel > 0 && ahead <= 0 && c.state != Car::Hit && c.cool <= 0) {
    double gap = std::fabs(side) - T.half - 1.02, rv = std::hypot(t.vel.x - c.vx, t.vel.z - c.vz);
    if (dy > T.h * 0.7 && dy < 14 && std::fabs(side) < 2.6) {
      e.t = Ev::Leap;
      onEvent(e);
      c.cool = 1.5;
    } else if (gap < 1.75 && std::fabs(dy) < 2 && rv > 13 && std::fabs(t.speed) > 15) {
      e.gap = gap;
      e.oncoming = cos(c.yaw - t.yaw) < -0.4;
      onEvent(e);
      c.cool = 1.5;
    }
  }
  if (c.state != Car::Hit) t.tow(c.x, c.z, c.yaw, c.v);
  c.hasRel = true;
  c.rel = ahead;
}
int Traffic::shock(double x, double z, double reach) {
  int n = 0;
  for (Car &c : cars) {
    double dx = c.x - x, dz = c.z - z, d = std::hypot(dx, dz);
    if (d > reach) continue;
    if (d == 0) d = 1;
    double k = 1 - d / reach * 0.6, m = std::sqrt(type(c).mass);
    if (c.state != Car::Hit) release(c);
    c.state = Car::Hit;
    c.next.on = false;
    c.t = 0;
    c.cool = 2;
    c.vx = dx / d * 15 * k / m;
    c.vz = dz / d * 15 * k / m;
    c.vy = 5 + 9 * k / m;
    c.wr = rnd(9);
    c.wp = rnd(4);
    c.w = rnd(6);
    c.rollTo = rnd() < 0.4 ? PI * (c.wr < 0 ? -1 : 1) : 0;
    n++;
  }
  return n;
}
void Traffic::draw() {
  if (!enabled) return;
  for (const Car &c : cars) {
    const CarType &T = types[c.type];
    double flip = std::fabs(c.roll) > 1 ? std::min(1., std::fabs(c.roll) / PI) * T.h : 0;
    Mat m = Mat::move(c.x, c.y + flip, c.z) * Mat::yxz(c.pitch, c.yaw, c.roll) * Mat::scale(c.grow);
    gR.add(T.paint, m, rgb(c.color));
    gR.add(T.trim, m);
  }
}
