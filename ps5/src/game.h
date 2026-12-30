// The simulation: collision world, the cab, traffic, people, fares and trials.
#pragma once
#include "common.h"
#include "layout.h"
#include "render.h"

// ------------------------------------------------------------------ events
struct Car;
enum class Ev { Dash, Hop, Land, Crash, Scrape, Splash, Dry, DriftStart, DriftEnd, Honk, Bump, Stomp, Leap, Near, Speed, Trick, Charge, Flick, Dive, Tip, Whirl, Bail };
struct Event {
  Ev t;
  double force = 0, airT = 0, dist = 0, x = 0, z = 0, gap = 0, value = 0;
  bool ok = false, hop = false, oncoming = false, air = false, back = false, bail = false;
  int id = -1, level = 0;
  std::vector<int> tricks; // finished in this jump
  const Car *car = nullptr;
};
void onEvent(const Event &e); // app.cpp routes these to sound, effects and scoring

// The trick book, in the order of src/game/tricks.js.
enum { T_BOOST, T_CHAIN, T_LAUNCH, T_FRONT, T_BACKFLIP, T_SPIN, T_ROLL, T_SLAM, T_WHEELIE, T_TILT, T_SWITCH, T_FLICK, T_BACKFIRE, T_WALL, T_DRAFT, T_MEDLEY, T_COUNT };
struct Press { int act; double from, to; }; // to < 0: a tap
struct Trick { std::string id, name, how, keys; double pts = 0, at[4] = {}; std::vector<Press> demo; };
extern std::vector<Trick> gTricks;
void loadTricks();
uint32_t paintOf(int trick);
extern const uint32_t PAINT[6], GLOW[4];

struct Control { double throttle = 0, brake = 0, steer = 0; bool drift = false, dash = false, hop = false; };

// ------------------------------------------------------------------- world
struct Solid {
  double x0, z0, x1, z1, y0, y1;
  bool noTop, turned;
  double cx, cz, hx, hz, c, s; // a box at an angle: centre, half sizes and turn
  uint32_t stamp = 0;
  bool inside(double x, double z, double m) const {
    if (!turned) return x >= x0 - m && x <= x1 + m && z >= z0 - m && z <= z1 + m;
    double ax = x - cx, az = z - cz;
    return std::fabs(ax * c - az * s) <= hx + m && std::fabs(ax * s + az * c) <= hz + m;
  }
};
struct Deck { double ax, az, ay, bx, bz, by, half, len, dx, dz; };
struct Prop { int type; double x, y, z, yaw, s, r; bool heavy; Col tint; int state = 0; };
struct World {
  std::vector<Solid> solids;
  std::vector<Deck> decks;
  bool onDeck = false; // did the last ground() call land on a deck or roof?
  void load();
  double ground(double x, double z, double y = 1e9, double step = 1.3);
  bool collide(double &px, double &pz, double r, double y, V2 &normal);
  double sweep(const V3 &a, const V3 &b) const;
  void propsNear(double x, double z, double r, const std::function<void(Prop &)> &cb);
private:
  uint32_t stamp = 0;
};
struct Props {
  struct Type { std::string name; bool tint; Model model; };
  std::vector<Type> types;
  std::vector<Prop> list;
  void load();
  void smash(Prop &p, double vx, double vz);
  void update(double dt, const V3 &viewer);
  void draw();
  void reset();
private:
  struct Fly { int p; double x, y, z, vx, vy, vz, rx = 0, rz = 0, wx, wz, t = 0; bool topple = false; double ax = 0, az = 0, a = 0, w = 2; };
  std::vector<Fly> flying;
};
extern World gWorld;
extern Props gProps;
// ------------------------------------------------------------------ people
enum class Pose { Walk, Wave, Sit, Drive, Hands, Cheer, Angry };
struct Person { Model part[6]; double build = 1; }; // torso, head, armL, armR, legL, legR
const Person &person(const std::string &name);
void drawPerson(const Person &p, const Mat &root, Pose pose, double t, double headYaw = 0);

// -------------------------------------------------------------------- taxi
struct Driver {
  std::string name, car, line;
  double top, accel, turn, grip, mass, voice;
  int bars[4];
  double wheelR, seatY;
  V3 wheels[4];
};
extern std::vector<Driver> gDrivers;
struct Taxi {
  V3 pos, vel;
  int driver = 0;
  double yaw = 0, yawRate = 0, airTime = 0, airDist = 0, lastG = 0, driftDist = 0, driftTime = 0, driftDir = 0;
  double dashTime = 0, dashCharge = 1, hopCool = 0, steer = 0, pitch = 0, roll = 0, susp = 0, suspV = 0, lean = 0, squat = 0, squatKick = 0;
  double speed = 0, vf = 0, slip = 0, crashCool = 0, curbY = 0, spin = 0, accelNow = 0, shakeY = 0;
  bool onGround = true, drifting = false, hopped = false, inWater = false, locked = false, frenzy = false, offroad = false, free = false, braking = false, deck = false;
  // tricks
  double dashDir = 1, dashGap = 1, boostTime = 0, counterT = 0, burn = 0, burnSpin = 0, wallT = 0, wallCool = 0, draftT = 0, draftCool = 0, whl = 0, tlt = 0;
  int dashLink = 0, driftLevel = 0;
  bool dashMiss = false, slam = false, wasT = false, towed = false;
  V2 wallN;
  struct { bool on = false; double t = 0, dir = 1; } flick;               // the reverse 180
  struct { int id = -1; double dir = 0, t = 0, dist = 0; } balance;       // wheelie or two-wheeler
  struct { int id = -1; double dir = 1, p = 0, rate = 1; } trick;         // the spin or flip in progress
  struct { int id = -1; double dir = 1, a = 0, k = 5; } unwind;
  std::vector<int> tricks; // finished since take-off
  Mat root, body;
  const Driver &stats() const { return gDrivers[driver]; }
  double fx() const { return sin(yaw); }
  double fz() const { return cos(yaw); }
  void reset(double x, double z, double yaw, double y = 1e9);
  void step(double dt, const Control &c);
  void sync(double dt, double time);
  bool linkOpen() const;
  double airLeft() const;
  /** Traffic reports a car in front; tucking in behind it builds a slipstream. */
  void tow(double x, double z, double yaw, double v);
  void draft(double dt);
  void draw(double lit);
  V3 seat() const { return {-0.3, stats().seatY - 0.66, -1.0}; }
private:
  void leave(bool hop);
  void startTrick(int id, double dir);
  void airTricks(double dt, bool press, bool held, double steer, double brake);
  void endBalance();
  void endDrift(bool ok);
  void land(double impact);
  void crash(double force);
  void walls(double dt);
};
extern Taxi gTaxi;

// ----------------------------------------------------------------- traffic
struct CarType { std::string name; double len, half, mass, h; Model paint, trim; };
struct Turn { bool on = false; Edge *edge = nullptr; int dir = 1; double off = 0; V2 a, b, k; Node *node = nullptr; double len = 1; int axis = 0; double ahead = 1; };
struct Car {
  int type; Edge *e; int dir; double off, s, len;
  enum { Road, Turning, Hit } state = Road;
  double v = 10, cruise = 10; uint32_t color = 0xffffff;
  double x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0, vx = 0, vy = 0, vz = 0, w = 0, t = 0, grow = 0, rel = 0, cool = 0, wait = 0, honk = 0, u = 0, wr = 0, wp = 0, rollTo = 0;
  bool hasRel = false; Turn next; Node *locked = nullptr; uint32_t lockGen = 0;
};
struct Traffic {
  std::vector<CarType> types;
  std::vector<int> bag;
  std::vector<Car> cars;
  size_t count = 72;
  bool enabled = true;
  void load();
  void clear();
  void update(double dt, double time, const V3 &camDir);
  void draw();
  /** Make room: take away every car near a point. */
  void clearNear(double x, double z, double reach);
  /** A meteor slam tosses every car in reach. Returns how many flew. */
  int shock(double x, double z, double reach = 13);
  const CarType &type(const Car &c) const { return types[c.type]; }
private:
  void spawn(double near_, const V3 *camDir);
  void pickNext(Car &c);
  void release(Car &c);
  void drive(Car &c, double dt);
  void tumble(Car &c, double dt);
  void interact(Car &c, double dt);
};
extern Traffic gTraffic;

// -------------------------------------------------------------- pedestrians
struct Ped { bool far = true; Edge *e = nullptr; int state = 0; double s = 0, off = 0, w0 = 0, w1 = 0, grow = 0, dir = 1, x = 0, y = -99, z = 0, v = 1, ph = 0, t = 0, yaw = 0, tilt = 0, vx = 0, vy = 0, vz = 0, size = 1; Col c[7]; };
struct Peds {
  std::vector<Ped> list;
  double excite = 0;
  bool visible = true;
  Model part[7];
  void load();
  void update(double dt);
  void draw(double time);
private:
  void place(Ped &p, double near_);
};
extern Peds gPeds;

// --------------------------------------------------------------- customers
struct Rider { std::string kind, hi[2]; int skins; };
extern std::vector<Rider> gRiders;
extern const uint32_t TIER_COLOR[4];
int tierOf(double dist);
struct Spot { double x, z, cx, cz, y, yaw; bool used = false; };
struct Customer { int spot = 0, rider = 0, tier = 0; std::vector<int> stops; bool party = false; double t = 0; uint32_t color = 0; const Person *who = nullptr; V3 at; double yaw = 0; };
struct Customers {
  std::vector<Spot> spots;
  std::vector<Customer> active;
  int zone = -1; // landmark index
  static constexpr int CROWD = 90; // how many people want a cab at once, city-wide
  void load();
  void reset(int count);
  void clear();
  bool spawn(const V3 *near_);
  void update(double dt, double time, double px, double pz);
  void draw(double time, double px, double pz, bool rings);
  void eject(const Person *p, const V3 &from, const V3 &to, double yaw, bool happy);
private:
  struct Leaving { const Person *p; V3 from, to; double yaw; bool happy; double t = 0; };
  std::vector<Leaving> leaving;
  struct Trip { int landmark, tier; double dist; };
  std::vector<std::vector<Trip>> trips, hops; // from every spot, from every landmark
  static std::vector<Trip> tripsFrom(double x, double z);
  const Trip &pickDest(const std::vector<Trip> &t, int tier) const;
  int pickTier(const Spot &s) const;
};
extern Customers gCustomers;
const Person *randomRider(int rider);

// ----------------------------------------------------------------- effects
struct FxOpt { double grow = 0, alpha = 1, grav = 0, drag = 1; bool puff = false; };
struct Ribbon { double strength = 1; uint32_t color = 0x121217; double life = 45, w = 0.15, ry = 0; };
struct Fx {
  void spawn(double x, double y, double z, double vx, double vy, double vz, double size, double life, uint32_t color, const FxOpt &o = {});
  void smoke(double x, double y, double z, double vx, double vz, uint32_t color = 0xffffff, double k = 1);
  void sparks(double x, double y, double z, int n = 14, uint32_t color = 0xffd76b, double pow_ = 9);
  void burst(double x, double y, double z, int n, const std::vector<uint32_t> &colors, double pow_ = 8, double size = 0.35);
  void splash(double x, double z, double k = 1);
  void coin(double x, double y, double z, double vx, double vz);
  /** Extend ribbon `id` (rubber, paint or a streak through the air), or break it when `on` is false. */
  void skid(int id, bool on, double x, double y, double z, double rx, double rz, const Ribbon &o = {});
  /** Leave a splat of paint on the ground. */
  void splat(double x, double y, double z, double pitch, double roll, double size, uint32_t color, double life = 40);
  /** Fresh streets for a new run. */
  void wash();
  /** Contact shadow for a car this frame; `lift` is its height above the ground. */
  void shade(double x, double y, double z, double yaw, double pitch, double roll, double width, double length, double lift);
  void update(double dt);
  void draw();
  void init();
private:
  struct P { double life = 0, max = 1, x, y, z, vx, vy, vz, size, grow, alpha, grav, drag; bool puff; Col c; };
  struct Coin { double life = 0, x, y, z, vx, vy, vz, a; };
  struct Last { bool on = false; double x, y, z; SkidVert l, r; };
  struct Splat { double x, y, z, pitch, roll, size, born = -99, life = 1; Col c; int seed = 0; };
  std::vector<P> p;
  std::vector<Coin> coins;
  std::vector<SkidVert> skids;
  std::vector<Splat> splats;
  int head = 0, coinHead = 0, skidHead = 0, splatHead = 0;
  double now = 0;
  Last last[4];
};
extern Fx gFx;

// ----------------------------------------------------------------- session
struct Mode { const char *id, *name, *blurb; double time; bool extend; };
extern const Mode MODES[5];
constexpr double NO_CLOCK = 1e12;
struct Licence { double min; const char *cls; uint32_t color; };
const Licence &licenceFor(double cash);
struct Request { const char *text = nullptr; int kind = -1; bool done = false; };
struct Ride {
  Customer c;
  int stop = 0, dest = -1, tier = 0;
  double tips = 0, mood = 0.7, dist = 0, limit = 1, time = 1, value = 0;
  bool warned = false;
  Request request;
  Route route;
  const Person *who = nullptr;
};
struct Session {
  bool running = false, over = false, hasRide = false;
  int mode = 4;
  enum Phase { Idle, Board, Riding, Drop } phase = Idle;
  double phaseT = 0, clock = 0, elapsed = 0, cash = 0, comboT = 0, chainT = 0, bestAir = 0, bestFare = 0, meter = 0, frenzyT = 0, handsUp = 0, routeT = 0;
  int flips = 0, fares = 0, combo = 0, chain = 0, bestCombo = 0, rank = 0;
  struct { int light = 0, smooth = 0, late = 0, lost = 0, near = 0; double drift = 0; } stats;
  Ride ride;
  bool frenzy() const { return frenzyT > 0; }
  void start(int mode);
  void event(const Event &e);
  void update(double dt, bool frenzyPressed);
  void abort();
  void draw();
  void stunt(const std::string &name, double base, double meter, bool dull = false);
private:
  V3 from;
  std::vector<int> recent;
  double stale(int id);
  void goFrenzy();
  void pickUp(size_t i);
  void boarding();
  void nextLeg(bool first);
  void riding(double dt);
  void pay();
  void eject(bool happy);
  void dropped();
  void endRide();
  void finish();
  double fadeK() const;
  void addTime(double s);
};
extern Session gSession;

// ------------------------------------------------------------------ trials
struct Trial { const char *id, *name, *goal; double time; const char *tip; double target; };
extern const Trial TRIALS[6];
struct Trials {
  bool running = false, over = false, ok = false, record = false, used = false;
  int k = 0;
  double clock = 0, progress = 0, live = 0;
  void start(int k);
  void spawn();
  void clear();
  void event(const Event &e);
  void update(double dt);
  void draw(double time);
private:
  struct Obj { enum Kind { Pin, Balloon, Ring } kind; double x, y, z; uint32_t color = 0xffffff; bool hit = false, gone = false; double vx = 0, vy = 0, vz = 0, a = 0, ax = 1, az = 0; };
  std::vector<Obj> objs;
  double landed = 0;
  void topple(Obj &o, double vx, double vz);
  void end(bool ok);
};
extern Trials gTrials;

// ------------------------------------------------------------- stunt school
constexpr int SCHOOL_K = 6, NEED = 2; // its place in the row of piers, and the good goes that finish a lesson
/** The instructor's hands at time t; taps fire on the frame that passes them. */
Control demoAt(const std::vector<Press> &d, double t, double dt);
struct School {
  bool running = false, showing = false;
  int k = 0, count = 0, shown = 0; // shown: how often the instructor pulled it off
  Control ctl; // what the hands on the wheel are doing, for the lesson card
  void start(int k);
  void watch();
  void spawn();
  void clear() { running = false; }
  Control control(const Control &mine, double dt);
  void event(const Event &e);
  void update(double dt, bool again);
  void draw();
  const Trick &trick() const { return gTricks[(size_t)k]; }
  int need() const { return k == T_MEDLEY ? 5 : NEED; }
private:
  double t = 0, end = 0, gap = 0, wait = 0, paceT = 0, px = 0, pz = 0, pyaw = 0;
  std::vector<int> seen;
  void yourTurn();
  void pass();
  void drivePace(double dt);
};
extern School gSchool;

// --------------------------------------------------------------- autopilot
struct Autopilot {
  /** `showy` throws in a trick wherever the road is clear: the title screen's stunt driver. */
  Control drive(double dt, bool showy = false);
private:
  struct { bool on = false; int id = 0; double t = 0; } act;
  double rest = 1.5;
  int nth = -1;
  Route path;
  V2 goal;
  bool has = false;
  double re = 0, stuck = 0, back = 0, flip = 1;
};
extern Autopilot gPilot;
