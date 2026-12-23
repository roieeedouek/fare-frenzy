// The city plan: street grid, terrain heights, landmarks and routing.
#pragma once
#include "common.h"
constexpr int COLS = 11, ROWS = 10;
constexpr double ROAD = 8, CURB = 12, SEA = 0, LANE_IN = 2.2, LANE_OUT = 5.8, WALK = 11.5, ARENA_X = 2000;
constexpr double X0 = -460, X1 = 460, Z0 = -396, Z1 = 396; // checked against the pack at boot
constexpr double BEACH_EDGE = X0 - CURB - 14, QUAY_EDGE = Z1 + CURB + 18;
constexpr double BOUND_X0 = X0 - 210, BOUND_X1 = X1 + CURB + 1, BOUND_Z0 = Z0 - CURB - 1, BOUND_Z1 = QUAY_EDGE + 150;

struct Edge;
struct Link { int node; Edge *edge; };
struct Lock { bool on = false; int axis = 0, count = 0; double age = 0; uint32_t gen = 0; };
struct Node { int id; double x, z, y, disc; // disc: radius of an open circus, 0 at grid corners
  std::vector<Link> links; Lock lock; };
struct Along { double x, z, dx, dz; }; // a point on a centre line and the direction there
/** axis 0 runs east (x), 1 runs south (z), 2 is a curved avenue. parked[0] is the + side, [1] the - side. */
struct Edge {
  int id; Node *a, *b; int axis; bool flyover; bool parked[2];
  double inA, inB, mouthA, mouthB; // where the lanes start; where an avenue has left the junctions
  std::vector<Along> pts; std::vector<double> cum;
  double len = 0, x0 = 0, x1 = 0, z0 = 0, z1 = 0;
  Along at(double s) const; // s metres from node a
};
struct Zone { double x, y, z; int axis; };
struct Landmark { std::string id, name; Zone zone; };

extern double colX[COLS], rowZ[ROWS];
extern std::vector<Node> nodes;
extern std::vector<Edge> edges;
extern std::vector<Landmark> landmarks;

bool loadLayout();
double terrain(double x, double z);
struct Street { Edge *edge; double s, x, z, d; };
Street nearestStreet(double x, double z);
using Route = std::vector<V2>;
Route findRoute(double ax, double az, double bx, double bz);
double routeLength(const Route &r);
bool isRoad(double x, double z);
bool isPaved(double x, double z);
bool inZone(const Landmark &l, double x, double z);
