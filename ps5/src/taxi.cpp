// The player's cab: arcade handling, jumps, dashes, drifts and its visual model.
#include "game.h"
#include "pack.h"
Taxi gTaxi;
static constexpr double G = 27, AXLE = 1.35, RAD = 1.05;
/** Seconds either side of a dash running out in which another press links on for free. */
static constexpr double LINK_EARLY = 0.26, LINK_LATE = 0.22;
/** Metres of slide for each charge level, and what letting go is worth. */
static constexpr double CHARGE[] = {20, 50, 95}, KICK[] = {0, 4, 8, 13}, KICK_T[] = {0, 0.5, 0.8, 1.15};
static double ease(double p) { return p * 0.55 + 0.45 * p * p * (3 - 2 * p); }
static void trickDone(int id, double dist = 0, int level = 0, bool air = false) {
  Event e{Ev::Trick};
  e.id = id;
  e.dist = dist;
  e.level = level;
  e.air = air;
  onEvent(e);
}

void Taxi::reset(double x, double z, double y_, double y) {
  int d = driver;
  bool f = free;
  *this = Taxi();
  driver = d;
  free = f;
  yaw = y_;
  pos = {x, y < 1e8 ? y : gWorld.ground(x, z), z};
  lastG = pos.y;
}
void Taxi::step(double dt, const Control &inp) {
  const Driver &st = stats();
  const double fx = this->fx(), fz = this->fz(), rx = -fz, rz = fx;
  double vf = vel.x * fx + vel.z * fz, vr = vel.x * rx + vel.z * rz;
  double throttle = inp.throttle, brake = inp.brake, st_ = inp.steer;
  const bool held = inp.drift, press = held && !wasT; // the drift button doubles as the trick button
  wasT = held;

  // hot launch: spin the tyres against the brake, then let the brake go
  if (throttle > 0.5 && brake > 0.5 && onGround && std::fabs(vf) < 5 && !inWater) {
    burn = std::min(1., burn + dt / 0.8);
    vf *= std::exp(-12 * dt);
    throttle = brake = 0;
  } else if (burn > 0 && !(locked && throttle > 0.5)) {
    if (burn > 0.35 && throttle > 0.5) {
      vf = std::max(vf, 13 + 15 * burn);
      boostTime = 0.9;
      squatKick = -0.3;
      trickDone(T_LAUNCH);
    }
    burn = 0;
  }
  if (locked) {
    throttle = brake = st_ = 0;
    vf *= std::exp(-7 * dt);
    vr *= std::exp(-7 * dt);
  }
  steer += (st_ - steer) * damp(std::fabs(st_) > std::fabs(steer) ? 11 : 16, dt);
  for (double *k : {&dashTime, &boostTime, &hopCool, &crashCool, &wallT, &wallCool, &draftCool}) *k = std::max(0., *k - dt);
  if (dashTime <= 0) {
    dashCharge = std::min(1., dashCharge + dt / (frenzy ? 0.25 : 2.1));
    dashGap += dt;
    if (dashGap > LINK_LATE) dashLink = 0;
  }
  const double sp = std::hypot(vel.x, vel.z);

  if (inp.dash && !locked) {
    const bool linked = linkOpen();
    if (linked || dashCharge >= 1) {
      dashLink = linked ? dashLink + 1 : 1;
      dashMiss = false;
      dashCharge = 0;
      dashGap = 0;
      squatKick = -0.12;
      if (onGround && brake > 0.4 && vf < 4) {
        dashTime = 0.55;
        dashDir = -1;
        vf = std::min(vf - 9, -17.);
        squatKick = 0.16;
        Event e{Ev::Dash};
        e.back = true;
        onEvent(e);
        trickDone(T_BACKFIRE);
      } else {
        dashTime = 0.85;
        dashDir = 1;
        vf = std::max(vf + 9, 15.);
        onEvent({Ev::Dash});
        if (linked) trickDone(T_CHAIN, 0, dashLink);
        if (!onGround && std::fabs(st_) > 0.3 && trick.id < 0 && !slam) startTrick(T_ROLL, sgn(st_));
        else if (onGround && held && !drifting && balance.id < 0 && std::fabs(st_) < 0.3) { balance.id = T_WHEELIE; balance.dir = balance.t = balance.dist = 0; }
      }
    } else if (dashTime > LINK_EARLY) dashMiss = true; // mashing does not count
  }
  if (inp.hop && !locked) {
    const V2 n = wallN;
    if (wallT > 0 && wallCool <= 0 && sp > 6 && !inWater) { // kick off the wall
      vf += 9 * (n.x * fx + n.z * fz) + 4;
      vr += 9 * (n.x * rx + n.z * rz);
      vel.y = std::max(vel.y, 0.) + 9;
      pos.y += 0.05;
      leave(true);
      wallCool = 0.45;
      wallT = 0;
      Event e{Ev::Trick};
      e.id = T_WALL;
      e.x = pos.x - n.x * 1.4;
      e.z = pos.z - n.z * 1.4;
      onEvent(e);
    } else if (onGround && drifting) { // up on two wheels
      balance.id = T_TILT;
      balance.dir = driftDir;
      balance.t = balance.dist = 0;
      hopCool = 0.3;
      endDrift(true);
      vr *= 0.35;
      onEvent({Ev::Tip});
    } else if (onGround && hopCool <= 0) {
      vel.y = std::max(vel.y, 0.) + 10;
      pos.y += 0.05;
      leave(true);
      hopCool = 0.75;
      onEvent({Ev::Hop});
    } else if (!onGround && brake > 0.4 && airTime > 0.12 && !slam) {
      slam = true;
      trick.id = -1;
      vel.y = std::min(vel.y, 0.) - 26;
      onEvent({Ev::Dive});
    }
  }
  airTricks(dt, press, held, st_, brake);

  const bool dash = dashTime > 0, bal = balance.id >= 0;
  offroad = onGround && !deck && !isPaved(pos.x, pos.z);
  const double top = st.top * (dash ? 1.3 : boostTime > 0 ? 1.24 : balance.id == T_WHEELIE ? 1.18 : frenzy ? 1.12 : 1) * (inWater ? 0.38 : offroad ? 0.84 : 1);
  if (flick.on) { // the cab swings round while its momentum carries straight on
    flick.t += dt;
    yawRate = flick.dir * PI / 0.5;
    slip = 0;
    if (flick.t >= 0.5) {
      flick.on = false;
      yawRate = 0;
      boostTime = 0.7;
      vf *= 1.3;
      vr *= 1.3;
      trickDone(T_FLICK);
    }
  } else if (onGround) {
    double a = 0;
    if (throttle > 0) a += vf < 0 ? 42 * throttle : vf < top ? st.accel * throttle * (1 - (vf / top) * (vf / top) * 0.85) : 0;
    if (dash) a += 26 * dashDir * std::max(0., 1 - std::fabs(vf) / top);
    if (boostTime > 0) a += 16 * std::max(0., 1 - std::fabs(vf) / top);
    if (brake > 0) a -= vf > 0.8 ? 40 * brake : vf > -15 ? 17 * brake : 0;
    if (throttle == 0 && brake == 0) a -= clampd(vf * 4, -6, 6);
    if (vf > top) a -= (vf - top) * 1.4 + 2;
    if (vf < -15 && !dash) a += (-15 - vf) * 1.4 + 2;
    const double probe = 1.5;
    double slope = (gWorld.ground(pos.x + fx * probe, pos.z + fz * probe, pos.y + 0.6) - gWorld.ground(pos.x - fx * probe, pos.z - fz * probe, pos.y + 0.6)) / (2 * probe);
    a -= clampd(slope, -0.6, 0.6) * 9;
    vf += a * dt;
    accelNow = a;

    if (!drifting && held && vf > 10 && !locked && !bal && std::fabs(steer) > 0.18) {
      drifting = true;
      driftDir = sgn(steer);
      driftDist = driftTime = counterT = 0;
      driftLevel = 0;
      vr -= driftDir * vf * 0.12;
      onEvent({Ev::DriftStart});
    }
    if (held && vf < -6 && std::fabs(st_) > 0.3 && !locked && !inWater) {
      flick.on = true;
      flick.t = 0;
      flick.dir = sgn(st_);
      onEvent({Ev::Flick});
    }
    slip = std::atan2(vr, std::max(std::fabs(vf), 0.1));
    if (drifting) {
      driftTime += dt;
      driftDist += sp * dt;
      int lv = 0;
      for (double m : CHARGE) lv += driftDist > m;
      if (lv > driftLevel) {
        driftLevel = lv;
        Event e{Ev::Charge};
        e.level = lv;
        onEvent(e);
      }
      // holding the wheel the other way swings the slide across
      const bool against = steer * driftDir < -0.45;
      counterT = against && held ? counterT + dt : 0;
      if (against && slip * driftDir > 0.12) {
        driftDir = -driftDir;
        driftTime = counterT = 0;
        trickDone(T_SWITCH);
      }
      if (!held && lv > 0) { // let go of a charged slide: the tyres bite and fling the cab forward
        vr *= 0.3;
        vf += KICK[lv];
        boostTime = KICK_T[lv];
        squatKick = -0.08 * lv;
        endDrift(true);
        trickDone(T_BOOST, 0, lv);
      } else if (vf < 6 || (!held && std::fabs(slip) < 0.16) || driftTime > 9) endDrift(true);
    }
    double turn = lerp(2.75, 1.35, clampd(sp / 52, 0, 1)) * st.turn;
    double want = -steer * turn * clampd(vf / 6.5, -1, 1), grip = 9.5 * st.grip;
    if (drifting) { // holding the slide: steering into it tightens, countersteer opens it up
      want = -(driftDir * 1.05 + steer * 1.55) * st.turn * clampd(vf / 12, 0, 1);
      grip = held ? 1.75 : 4.2;
      if (counterT > 0.2) {
        want = -steer * 2.7 * st.turn;
        grip = 2.6;
      } else if (std::fabs(slip) > 0.85) want *= 0.25;
    } else if (bal) {
      want = want * (balance.dir ? 0.62 : 0.5) - balance.dir * 0.1;
      balance.t += dt;
      balance.dist += sp * dt;
      if (!held || brake > 0.3 || vf < 8 || balance.t > 7 || inWater) endBalance();
    }
    if (inWater) grip = 3;
    yawRate += (want - yawRate) * damp(drifting ? 7 : 12, dt);
    double before = std::hypot(vf, vr);
    vr *= std::exp(-grip * dt);
    // tyres convert most of the scrubbed side speed into forward speed
    if (vf > 3 && throttle > 0) vf += (before - std::hypot(vf, vr)) * (drifting ? 0.95 : 0.82);
  } else {
    yawRate += ((trick.id >= 0 ? 0 : -steer * 0.9) - yawRate) * damp(trick.id >= 0 ? 9 : 2.2, dt);
    accelNow = 0;
    if (dash) vf += 8 * dashDir * dt;
  }
  yaw = wrapAngle(yaw + yawRate * dt);
  vel.x = fx * vf + rx * vr;
  vel.z = fz * vf + rz * vr;

  // horizontal move with walls
  const double ox = pos.x, oz = pos.z;
  pos.x = clampd(pos.x + vel.x * dt, BOUND_X0, free ? 9e4 : BOUND_X1);
  pos.z = clampd(pos.z + vel.z * dt, BOUND_Z0, BOUND_Z1);
  walls(dt);
  // vertical
  vel.y -= (inWater ? 11 : G) * dt;
  pos.y += vel.y * dt;
  double g = gWorld.ground(pos.x, pos.z, std::max(pos.y, onGround ? lastG : pos.y));
  deck = gWorld.onDeck;
  if (g > pos.y + 1.9 && g > lastG + 1.5) { // sheer step (quay wall): treat as a wall
    pos.x = ox;
    pos.z = oz;
    double hard = std::hypot(vel.x, vel.z);
    vel.x *= -0.3;
    vel.z *= -0.3;
    if (hard > 8) crash(hard);
  } else {
    double lim = 0.75 * sp + 2, gv = clampd((g - lastG) / dt, -lim, lim);
    if (pos.y <= g) {
      double impact = gv - vel.y;
      pos.y = g;
      if (!onGround) land(impact);
      vel.y = gv;
      onGround = true;
    } else if (onGround && pos.y - g < 0.3 && vel.y - gv < 2.4) {
      pos.y = g;
      vel.y = gv;
    } else if (onGround) {
      leave(false);
      if (drifting) endDrift(true);
      if (bal && balance.id >= 0) endBalance();
    }
    lastG = g;
  }
  if (!onGround) {
    airTime += dt;
    airDist += std::hypot(vel.x, vel.z) * dt;
  }
  bool wet = pos.y < SEA - 0.55 && !free;
  if (wet != inWater) {
    inWater = wet;
    Event e{wet ? Ev::Splash : Ev::Dry};
    e.value = sp;
    onEvent(e);
  }
  speed = std::hypot(vel.x, vel.z) * (vf < -0.5 ? -1 : 1);
  this->vf = vf;
}
bool Taxi::linkOpen() const {
  return dashLink > 0 && dashLink < 3 && !dashMiss && (dashTime > 0 ? dashTime < LINK_EARLY : dashGap < LINK_LATE);
}
void Taxi::leave(bool hop) {
  onGround = false;
  hopped = hop;
  airTime = airDist = 0;
  tricks.clear();
}
/** Seconds until touchdown, judged from where the cab is heading. */
double Taxi::airLeft() const {
  auto fall = [&](double g) { return (vel.y + std::sqrt(std::max(0., vel.y * vel.y + 2 * G * std::max(0., pos.y - g)))) / G; };
  double t = fall(gWorld.ground(pos.x, pos.z, pos.y));
  return fall(gWorld.ground(pos.x + vel.x * t, pos.z + vel.z * t, pos.y + 1));
}
void Taxi::startTrick(int id, double dir) {
  trick.id = id;
  trick.dir = dir;
  trick.p = 0;
  trick.rate = 1 / clampd(airLeft() * 0.9, 0.36, 0.62);
  Event e{Ev::Whirl};
  e.id = id;
  onEvent(e);
}
void Taxi::airTricks(double dt, bool press, bool held, double steer, double brake) {
  if (onGround || slam || inWater) return;
  auto choose = [&] {
    if (std::fabs(steer) > 0.35) startTrick(T_SPIN, sgn(steer));
    else startTrick(brake > 0.4 ? T_BACKFLIP : T_FRONT, 1);
  };
  if (trick.id < 0) {
    if (press) choose();
    return;
  }
  // hurry a little when the ground is coming up: close calls go the player's way
  trick.rate = clampd(std::max(trick.rate, (1 - trick.p) / std::max(airLeft(), 0.02)), 0, 1 / 0.34);
  trick.p += trick.rate * dt;
  if (trick.p < 1) return;
  int id = trick.id;
  trick.id = -1;
  tricks.push_back(id);
  trickDone(id, 0, 0, true);
  if (held && id != T_ROLL && airLeft() > 0.4) choose(); // keep holding, keep turning
}
void Taxi::endBalance() {
  int id = balance.id;
  balance.id = -1;
  if (balance.dist > 12) trickDone(id, balance.dist);
}
void Taxi::tow(double x, double z, double y, double v) {
  double dx = x - pos.x, dz = z - pos.z, ahead = dx * fx() + dz * fz(), side = dx * -fz() + dz * fx();
  if (onGround && vf > 13 && v > 6 && ahead > 4 && ahead < 20 && std::fabs(side) < 1.9 && cos(y - yaw) > 0.9) towed = true;
}
void Taxi::draft(double dt) {
  draftT = towed && draftCool <= 0 ? draftT + dt : std::max(0., draftT - dt * 2);
  towed = false;
  if (draftT < 0.8) return;
  draftT = 0;
  draftCool = 4;
  dashCharge = 1;
  boostTime = std::max(boostTime, 1.1);
  vel.x += fx() * 5;
  vel.z += fz() * 5;
  trickDone(T_DRAFT);
}
void Taxi::endDrift(bool ok) {
  if (!drifting) return;
  drifting = false;
  Event e{Ev::DriftEnd};
  e.dist = driftDist;
  e.ok = ok;
  onEvent(e);
  driftLevel = 0;
}
void Taxi::land(double impact) {
  suspV -= clampd(impact, 0, 22) * 0.2;
  const int q = trick.id;
  const bool slammed = slam;
  bool bail = false;
  if (q >= 0) {
    if (trick.p > 0.76) {
      tricks.push_back(q);
      trickDone(q, 0, 0, true);
    } else bail = true;
    unwind.id = q;
    unwind.dir = trick.dir;
    unwind.a = ease(trick.p) * TAU;
    unwind.k = bail ? 5 : 16;
    trick.id = -1;
  }
  slam = false;
  if (bail) {
    vel.x *= 0.55;
    vel.z *= 0.55;
    boostTime = dashTime = 0;
    Event e{Ev::Bail};
    e.id = q;
    onEvent(e);
  }
  if (airTime > 0.25 || !tricks.empty()) {
    Event e{Ev::Land};
    e.airT = airTime;
    e.dist = airDist;
    e.force = impact;
    e.hop = hopped;
    e.bail = bail;
    if (!bail) e.tricks = tricks;
    onEvent(e);
  }
  if (slammed) {
    vel.x *= 0.8;
    vel.z *= 0.8;
    trickDone(T_SLAM);
  }
  tricks.clear();
  airTime = airDist = 0;
  hopped = false;
}
void Taxi::crash(double force) {
  if (crashCool > 0) return;
  crashCool = 0.35;
  if (drifting) endDrift(false);
  balance.id = -1;
  dashTime = boostTime = 0;
  Event e{Ev::Crash};
  e.force = force;
  onEvent(e);
}
void Taxi::walls(double dt) {
  for (int s = 1; s >= -1; s -= 2) {
    double sx = fx() * AXLE * s, sz = fz() * AXLE * s, cx = pos.x + sx, cz = pos.z + sz;
    V2 n;
    if (!gWorld.collide(cx, cz, RAD, pos.y, n)) continue;
    pos.x = cx - sx;
    pos.z = cz - sz;
    wallT = 0.22;
    wallN = n;
    double vn = vel.x * n.x + vel.z * n.z;
    if (vn >= 0) continue;
    double total = std::hypot(vel.x, vel.z);
    vel.x -= n.x * vn * 1.18;
    vel.z -= n.z * vn * 1.18;
    double head = -vn / (total > 0 ? total : 1);
    // glancing blows slide along the wall and nudge the nose parallel to it
    double tx = -n.z, tz = n.x, sg = vel.x * tx + vel.z * tz >= 0 ? 1 : -1, want = std::atan2(tx * sg, tz * sg);
    if (head < 0.75 && total > 5 && vf >= 0) yaw = wrapAngle(yaw + wrapAngle(want - yaw) * damp(9, dt));
    if (-vn > 9) crash(-vn);
    else if (total > 12) {
      Event e{Ev::Scrape};
      e.x = cx - n.x;
      e.z = cz - n.z;
      onEvent(e);
    }
  }
}
/** Work out the model's pose from the physics state. */
void Taxi::sync(double dt, double time) {
  double fx = this->fx(), fz = this->fz(), rx = -fz, rz = fx, p, r;
  if (onGround) {
    double y = pos.y + 0.8;
    double hf = gWorld.ground(pos.x + fx * 1.5, pos.z + fz * 1.5, y), hb = gWorld.ground(pos.x - fx * 1.5, pos.z - fz * 1.5, y);
    double hr = gWorld.ground(pos.x + rx * 0.9, pos.z + rz * 0.9, y), hl = gWorld.ground(pos.x - rx * 0.9, pos.z - rz * 0.9, y);
    p = -std::atan2(clampd(hf - hb, -1.6, 1.6), 3);
    r = std::atan2(clampd(hl - hr, -0.9, 0.9), 1.8);
  } else {
    p = clampd(-vel.y / std::max(12., std::fabs(speed)), -0.5, 0.45);
    r = roll * 0.98 + steer * 0.004;
  }
  pitch += (p - pitch) * damp(onGround ? 16 : 5, dt);
  roll += (r - roll) * damp(12, dt);
  bool paved = !offroad && isRoad(pos.x, pos.z);
  curbY += ((paved || deck ? 0 : 0.12) - curbY) * damp(14, dt);
  // body on springs; two half steps keep it stable at low frame rates
  double h = std::min(dt, 0.05) / 4;
  for (int i = 0; i < 4; i++) {
    suspV += (-susp * 190 - suspV * 13) * h;
    susp = clampd(susp + suspV * h, -0.2, 0.22);
  }
  lean += (clampd(yawRate * speed / 60, -1, 1) * 0.13 - lean) * damp(8, dt);
  squat += (clampd(-accelNow / 40, -1, 1) * 0.055 + squatKick - squat) * damp(8, dt);
  squatKick *= std::exp(-5 * dt);
  shakeY = offroad && onGround ? sin(time * 60) * 0.012 * clampd(std::fabs(speed) / 20, 0, 1) : 0;
  spin = std::fmod(spin + vf * dt / stats().wheelR, TAU);
  burnSpin = std::fmod(burnSpin + burn * 60 * dt, TAU);
  root = Mat::move(pos.x, pos.y + curbY, pos.z) * Mat::yxz(pitch, yaw, roll);
  // tricks turn the model only; the driving underneath stays simple
  auto turn = [&](double x, double y, double z, const Mat &m) { root = root * Mat::move(x, y, z) * m * Mat::move(-x, -y, -z); };
  auto whirl = [&](int id, double dir, double a) {
    turn(0, 0.8, 0, id == T_FRONT ? Mat::rx(a * dir) : id == T_BACKFLIP ? Mat::rx(-a * dir) : id == T_SPIN ? Mat::ry(-a * dir) : Mat::rz(a * dir));
  };
  if (trick.id >= 0) whirl(trick.id, trick.dir, ease(trick.p) * TAU);
  else if (unwind.id >= 0) {
    unwind.a += (TAU - unwind.a) * damp(unwind.k, dt);
    if (unwind.a > TAU - 0.02) unwind.id = -1;
    else whirl(unwind.id, unwind.dir, unwind.a);
  }
  const bool up = balance.id >= 0;
  whl += ((balance.id == T_WHEELIE ? 0.46 + 0.05 * sin(time * 7) : 0) - whl) * damp(up ? 9 : 13, dt);
  tlt += ((balance.id == T_TILT ? balance.dir * (0.68 + 0.05 * sin(time * 6)) : 0) - tlt) * damp(up ? 8 : 12, dt);
  if (std::fabs(whl) > 1e-4) turn(0, 0.35, -1.35, Mat::rx(-whl));
  if (std::fabs(tlt) > 1e-4) turn(tlt > 0 ? 0.9 : -0.9, 0.05, 0, Mat::rz(-tlt));
  body = root * Mat::move(0, susp + shakeY, 0) * Mat::xyz(squat, 0, lean);
}
void Taxi::draw(double lit) {
  struct Set { Model body, tail, wheel, beam, neon; const Person *who; };
  static std::vector<Set> sets;
  if (sets.empty())
    for (size_t i = 0; i < gDrivers.size(); i++) {
      std::string c = fmt("cab%d/", (int)i);
      sets.push_back({gR.model(c + "body"), gR.model(c + "tail"), gR.model(c + "wheel"), gR.model(c + "beam"), i == 3 ? gR.model(c + "neon") : Model(), &person(fmt("driver%d", (int)i))});
    }
  const Set &s = sets[driver];
  const Driver &d = stats();
  gR.add(s.body, body);
  gR.add(s.tail, body, rgb(braking ? 0xff3020 : 0x8c1010));
  for (int i = 0; i < 4; i++) {
    Mat m = root * Mat::move(d.wheels[i].x, d.wheels[i].y - (onGround ? 0 : 0.1), d.wheels[i].z);
    if (i < 2) m = m * Mat::ry(-(drifting ? -driftDir * 0.35 : steer * 0.45));
    gR.add(s.wheel, m * Mat::rx(i < 2 ? spin : spin + burnSpin));
  }
  if (lit > 0.02) {
    float k = (float)(lit * 0.8);
    Col c = rgb(0xfff0b8);
    gR.add(s.beam, root, {c.r * k, c.g * k, c.b * k});
  }
  gR.add(s.neon, root, {.5f, .5f, .5f});
  drawPerson(*s.who, body * Mat::move(0.42, d.seatY - 0.66, -0.12), Pose::Drive, steer * 1.6, -steer * 0.4);
}
