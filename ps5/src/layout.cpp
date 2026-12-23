#include "layout.h"
#include "pack.h"
double colX[COLS], rowZ[ROWS];
std::vector<Node> nodes;
std::vector<Edge> edges;
std::vector<Landmark> landmarks;
static double nodeH[ROWS][COLS];

static std::vector<std::string> district;
static bool streetX[ROWS][COLS], streetZ[ROWS][COLS];
static int gridLinks[ROWS][COLS];

bool loadLayout() {
  auto &n = gPack.rows("node");
  const size_t GRID = COLS * ROWS;
  if (n.size() < GRID) return false;
  nodes.resize(n.size());
  for (size_t i = 0; i < n.size(); i++) {
    nodes[i] = {(int)i, num(n[i][0]), num(n[i][1]), num(n[i][2]), num(n[i][3]), {}, {}};
    if (i >= GRID) continue;
    colX[i % COLS] = nodes[i].x;
    rowZ[i / COLS] = nodes[i].z;
    nodeH[i / COLS][i % COLS] = nodes[i].y;
  }
  if (std::fabs(colX[0] - X0) > 1e-3 || std::fabs(colX[COLS - 1] - X1) > 1e-3 || std::fabs(rowZ[0] - Z0) > 1e-3 || std::fabs(rowZ[ROWS - 1] - Z1) > 1e-3) {
    logf("layout: grid is %g..%g, %g..%g", colX[0], colX[COLS - 1], rowZ[0], rowZ[ROWS - 1]);
    return false;
  }
  auto &e = gPack.rows("edge");
  edges.resize(e.size());
  for (size_t i = 0; i < e.size(); i++) {
    Node *a = &nodes[atoi(e[i][0].c_str())], *b = &nodes[atoi(e[i][1].c_str())];
    Edge &q = edges[i];
    q.id = (int)i; q.a = a; q.b = b; q.axis = atoi(e[i][2].c_str());
    q.flyover = e[i][3] == "1"; q.parked[0] = e[i][4] == "1"; q.parked[1] = e[i][5] == "1";
    q.inA = num(e[i][6]); q.inB = num(e[i][7]); q.mouthA = num(e[i][8]); q.mouthB = num(e[i][9]);
    a->links.push_back({b->id, &q});
    b->links.push_back({a->id, &q});
    if (q.axis < 2) {
      (q.axis == 0 ? streetX : streetZ)[a->id / COLS][a->id % COLS] = true;
      gridLinks[a->id / COLS][a->id % COLS]++;
      gridLinks[b->id / COLS][b->id % COLS]++;
    }
  }
  for (auto &p : gPack.rows("bend")) {
    size_t id = (size_t)atoi(p[0].c_str());
    if (id >= edges.size()) return false;
    edges[id].pts.push_back({num(p[1]), num(p[2]), num(p[3]), num(p[4])});
  }
  for (Edge &q : edges) {
    if (q.pts.size() < 2) return false;
    q.cum = {0};
    q.x0 = q.z0 = 1e9;
    q.x1 = q.z1 = -1e9;
    for (size_t k = 0; k < q.pts.size(); k++) {
      const Along &p = q.pts[k];
      if (k) q.cum.push_back(q.cum[k - 1] + std::hypot(p.x - q.pts[k - 1].x, p.z - q.pts[k - 1].z));
      q.x0 = std::min(q.x0, p.x - WALK); q.x1 = std::max(q.x1, p.x + WALK);
      q.z0 = std::min(q.z0, p.z - WALK); q.z1 = std::max(q.z1, p.z + WALK);
    }
    q.len = q.cum.back();
  }
  for (auto &d : gPack.rows("district")) district.push_back(d[0]);
  for (auto &l : gPack.rows("landmark")) landmarks.push_back({l[0], l[1], {num(l[2]), num(l[3]), num(l[4]), atoi(l[5].c_str())}});
  return !edges.empty() && landmarks.size() == 20 && district.size() == ROWS - 1;
}
Along Edge::at(double s) const {
  size_t k = 1;
  while (k + 1 < pts.size() && cum[k] < s) k++;
  const Along &p = pts[k - 1], &q = pts[k];
  double t = clampd((s - cum[k - 1]) / (cum[k] - cum[k - 1]), 0, 1), dx = lerp(p.dx, q.dx, t), dz = lerp(p.dz, q.dz, t), l = std::hypot(dx, dz);
  return {lerp(p.x, q.x, t), lerp(p.z, q.z, t), dx / l, dz / l};
}

static double axisPos(const double *arr, int n, double v) {
  if (v <= arr[0] + CURB) return 0;
  for (int i = 0; i < n - 1; i++)
    if (v < arr[i + 1] - CURB) {
      double lo = arr[i] + CURB;
      return v <= lo ? i : i + (v - lo) / (arr[i + 1] - arr[i] - 2 * CURB);
    }
  return n - 1;
}
/** Terrain height without bridges, ramps or roofs. Same closed form as the browser game. */
double terrain(double x, double z) {
  if (x > ARENA_X) return -60;
  double u = axisPos(colX, COLS, x), v = axisPos(rowZ, ROWS, z);
  int i = std::min((int)u, COLS - 2), j = std::min((int)v, ROWS - 2);
  double fu = u - i, fv = v - j;
  double a = nodeH[j][i] * (1 - fu) + nodeH[j][i + 1] * fu, b = nodeH[j + 1][i] * (1 - fu) + nodeH[j + 1][i + 1] * fu;
  double h = a * (1 - fv) + b * fv;
  if (x < BEACH_EDGE) h = std::max(-7.0, h - (BEACH_EDGE - x) * 0.085);
  if (z > QUAY_EDGE) h = std::min(h, -7.0);
  return h;
}
/** Closest point of a line of points; returns the squared distance. */
static double nearestOn(const Edge &e, double x, double z, double &s, V2 &at) {
  double best = 1e18;
  for (size_t k = 1; k < e.pts.size(); k++) {
    const Along &a = e.pts[k - 1], &b = e.pts[k];
    double dx = b.x - a.x, dz = b.z - a.z, t = clampd(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
    double px = a.x + dx * t, pz = a.z + dz * t, d = (px - x) * (px - x) + (pz - z) * (pz - z);
    if (d < best) { best = d; s = lerp(e.cum[k - 1], e.cum[k], t); at = {px, pz}; }
  }
  return best;
}
Street nearestStreet(double x, double z) {
  Street best{};
  double bd = 1e18;
  for (Edge &e : edges) {
    double s = 0;
    V2 p;
    double d = nearestOn(e, x, z, s, p);
    if (d < bd) { bd = d; best = {&e, s, p.x, p.z, std::sqrt(d)}; }
  }
  return best;
}
/** The part of an edge's centre line between two distances, as points, in travel order. */
static void stretch(const Edge &e, double from, double to, Route &out) {
  int n = (int)e.pts.size();
  if (from < to) {
    for (int k = 1; k < n - 1; k++) if (e.cum[k] > from + 1 && e.cum[k] < to - 1) out.push_back({e.pts[k].x, e.pts[k].z});
  } else for (int k = n - 2; k > 0; k--) if (e.cum[k] < from - 1 && e.cum[k] > to + 1) out.push_back({e.pts[k].x, e.pts[k].z});
}
Route findRoute(double ax, double az, double bx, double bz) {
  Street s = nearestStreet(ax, az), g = nearestStreet(bx, bz);
  Route path{{s.x, s.z}};
  if (s.edge == g.edge) {
    stretch(*s.edge, s.s, g.s, path);
    path.push_back({g.x, g.z});
    return path;
  }
  const size_t N = nodes.size();
  std::vector<double> cost(N, 1e18);
  std::vector<int> prev(N, -1);
  std::vector<Edge *> via(N, nullptr);
  std::vector<char> done(N, 0);
  cost[s.edge->a->id] = s.s;
  cost[s.edge->b->id] = s.edge->len - s.s;
  for (;;) {
    int u = -1;
    double bc = 1e17;
    for (size_t k = 0; k < N; k++) if (!done[k] && cost[k] < bc) { bc = cost[k]; u = (int)k; }
    if (u < 0) break;
    done[u] = 1;
    for (Link &l : nodes[u].links) {
      double c = bc + l.edge->len;
      if (c < cost[l.node]) { cost[l.node] = c; prev[l.node] = u; via[l.node] = l.edge; }
    }
  }
  const Node *end = cost[g.edge->a->id] + g.s < cost[g.edge->b->id] + g.edge->len - g.s ? g.edge->a : g.edge->b;
  std::vector<int> hops;
  int first = end->id;
  for (; prev[first] >= 0; first = prev[first]) hops.push_back(first);
  stretch(*s.edge, s.s, first == s.edge->a->id ? 0 : s.edge->len, path);
  path.push_back({nodes[first].x, nodes[first].z});
  for (size_t k = hops.size(); k-- > 0;) {
    int n = hops[k];
    const Edge &e = *via[n];
    stretch(e, n == e.b->id ? 0 : e.len, n == e.b->id ? e.len : 0, path);
    path.push_back({nodes[n].x, nodes[n].z});
  }
  stretch(*g.edge, end == g.edge->a ? 0 : g.edge->len, g.s, path);
  path.push_back({g.x, g.z});
  return path;
}
double routeLength(const Route &r) {
  double d = 0;
  for (size_t i = 1; i < r.size(); i++) d += std::hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z);
  return d;
}
/** Within `half` of the centre line of a grid street that exists? */
static bool onStreet(double x, double z, double half) {
  int i = 0, j = 0;
  while (i < COLS - 1 && x > (colX[i] + colX[i + 1]) / 2) i++;
  while (j < ROWS - 1 && z > (rowZ[j] + rowZ[j + 1]) / 2) j++;
  bool nx = std::fabs(x - colX[i]) < half, nz = std::fabs(z - rowZ[j]) < half;
  if (nx && nz) return gridLinks[j][i] > 0;
  if (nz) return i < COLS - 1 && x > colX[i] ? streetX[j][i] : i > 0 && streetX[j][i - 1];
  if (nx) return j < ROWS - 1 && z > rowZ[j] ? streetZ[j][i] : j > 0 && streetZ[j - 1][i];
  return false;
}
/** Distance to the nearest avenue centre line, or 99 when none is close. */
static double avenueDist(double x, double z) {
  double best = 99 * 99, s;
  V2 p;
  for (const Edge &e : edges)
    if (e.axis == 2 && x >= e.x0 && x <= e.x1 && z >= e.z0 && z <= e.z1) best = std::min(best, nearestOn(e, x, z, s, p));
  for (size_t k = COLS * ROWS; k < nodes.size(); k++) {
    double d = std::max(0., std::hypot(nodes[k].x - x, nodes[k].z - z) - nodes[k].disc + ROAD);
    best = std::min(best, d * d);
  }
  return std::sqrt(best);
}
bool isRoad(double x, double z) {
  if (x > ARENA_X) return true;
  if (z > Z1 + CURB || x < X0 - CURB) return false;
  return onStreet(x, z, ROAD) || avenueDist(x, z) < ROAD;
}
/** Asphalt, pavement, plaza or quay: anything that does not slow the car. */
bool isPaved(double x, double z) {
  if (x > ARENA_X) return true;
  if (x < BEACH_EDGE) return false;
  if (z > Z1 || x < X0) return true;
  if (onStreet(x, z, CURB)) return true;
  int i = 0, j = 0;
  while (i < COLS - 2 && x > colX[i + 1]) i++;
  while (j < ROWS - 2 && z > rowZ[j + 1]) j++;
  char d = district[j][i];
  if (!strchr("VRFOP", d)) return true;
  if (d == 'P' && (std::fabs(x - colX[7]) < 5 || std::fabs(z - rowZ[3]) < 5)) return true; // the park's paths
  return avenueDist(x, z) < WALK;
}
bool inZone(const Landmark &l, double x, double z) {
  double a = std::fabs(x - l.zone.x), b = std::fabs(z - l.zone.z);
  return l.zone.axis == 0 ? a < 13 && b < 5.6 : b < 13 && a < 5.6;
}
