// Shared maths, random numbers and small helpers.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <map>
#include <string>
#include <vector>

constexpr double PI = 3.14159265358979323846, TAU = PI * 2;
inline double clampd(double v, double a, double b) { return v < a ? a : v > b ? b : v; }
inline double lerp(double a, double b, double t) { return a + (b - a) * t; }
inline double smooth01(double t) { return t * t * (3 - 2 * t); }
/** Frame-rate independent approach factor. */
inline double damp(double k, double dt) { return 1 - std::exp(-k * dt); }
inline double wrapAngle(double a) {
  a = std::fmod(a + PI, TAU);
  return a < 0 ? a + PI : a - PI;
}
inline double sgn(double v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }

struct V2 { double x = 0, z = 0; };
struct V3 {
  double x = 0, y = 0, z = 0;
  V3 operator+(const V3 &o) const { return {x + o.x, y + o.y, z + o.z}; }
  V3 operator-(const V3 &o) const { return {x - o.x, y - o.y, z - o.z}; }
  V3 operator*(double k) const { return {x * k, y * k, z * k}; }
};
inline double dot(const V3 &a, const V3 &b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline V3 cross(const V3 &a, const V3 &b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline double len(const V3 &a) { return std::sqrt(dot(a, a)); }
inline V3 norm(const V3 &a) { double l = len(a); return l > 0 ? a * (1 / l) : V3{0, 0, 1}; }

/** Affine transform: three rows of four. */
struct Mat {
  float m[12] = {1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0};
  static Mat move(double x, double y, double z) { Mat r; r.m[3] = (float)x; r.m[7] = (float)y; r.m[11] = (float)z; return r; }
  static Mat move(const V3 &p) { return move(p.x, p.y, p.z); }
  static Mat scale(double x, double y, double z) { Mat r; r.m[0] = (float)x; r.m[5] = (float)y; r.m[10] = (float)z; return r; }
  static Mat scale(double s) { return scale(s, s, s); }
  static Mat rx(double a) { Mat r; float c = (float)cos(a), s = (float)sin(a); r.m[5] = c; r.m[6] = -s; r.m[9] = s; r.m[10] = c; return r; }
  static Mat ry(double a) { Mat r; float c = (float)cos(a), s = (float)sin(a); r.m[0] = c; r.m[2] = s; r.m[8] = -s; r.m[10] = c; return r; }
  static Mat rz(double a) { Mat r; float c = (float)cos(a), s = (float)sin(a); r.m[0] = c; r.m[1] = -s; r.m[4] = s; r.m[5] = c; return r; }
  static Mat axis(double x, double y, double z, double a) {
    Mat r; double c = cos(a), s = sin(a), t = 1 - c;
    r.m[0] = (float)(t * x * x + c); r.m[1] = (float)(t * x * y - s * z); r.m[2] = (float)(t * x * z + s * y);
    r.m[4] = (float)(t * x * y + s * z); r.m[5] = (float)(t * y * y + c); r.m[6] = (float)(t * y * z - s * x);
    r.m[8] = (float)(t * x * z - s * y); r.m[9] = (float)(t * y * z + s * x); r.m[10] = (float)(t * z * z + c);
    return r;
  }
  /** three.js Euler orders. */
  static Mat xyz(double x, double y, double z) { return rx(x) * ry(y) * rz(z); }
  static Mat yxz(double x, double y, double z) { return ry(y) * rx(x) * rz(z); }
  Mat operator*(const Mat &b) const {
    Mat r;
    for (int i = 0; i < 3; i++)
      for (int j = 0; j < 4; j++) r.m[i * 4 + j] = m[i * 4] * b.m[j] + m[i * 4 + 1] * b.m[4 + j] + m[i * 4 + 2] * b.m[8 + j] + (j == 3 ? m[i * 4 + 3] : 0);
    return r;
  }
  V3 point(const V3 &p) const {
    return {m[0] * p.x + m[1] * p.y + m[2] * p.z + m[3], m[4] * p.x + m[5] * p.y + m[6] * p.z + m[7], m[8] * p.x + m[9] * p.y + m[10] * p.z + m[11]};
  }
};
/** Column-major 4x4 for the GPU. */
struct M4 {
  float m[16] = {};
  M4 operator*(const M4 &b) const {
    M4 r;
    for (int c = 0; c < 4; c++)
      for (int i = 0; i < 4; i++)
        for (int k = 0; k < 4; k++) r.m[c * 4 + i] += m[k * 4 + i] * b.m[c * 4 + k];
    return r;
  }
};

struct Col { float r = 1, g = 1, b = 1; };
inline float lin(float c) { return c <= 0.04045f ? c / 12.92f : std::pow((c + 0.055f) / 1.055f, 2.4f); }
/** 0xRRGGBB (sRGB) to linear. */
inline Col rgb(uint32_t h) { return {lin(((h >> 16) & 255) / 255.f), lin(((h >> 8) & 255) / 255.f), lin((h & 255) / 255.f)}; }
inline Col mix(const Col &a, const Col &b, double t) { return {(float)lerp(a.r, b.r, t), (float)lerp(a.g, b.g, t), (float)lerp(a.b, b.b, t)}; }

/** The same small generator the browser game uses (mulberry32). */
struct Rng {
  uint32_t s;
  explicit Rng(uint32_t seed = 1) : s(seed) {}
  double operator()() {
    s += 0x6d2b79f5u;
    uint32_t t = s;
    t = (t ^ (t >> 15)) * (t | 1);
    t ^= t + (t ^ (t >> 7)) * (t | 61);
    return (t ^ (t >> 14)) / 4294967296.0;
  }
  bool chance(double p) { return (*this)() < p; }
  int index(int n) { return std::min(n - 1, (int)((*this)() * n)); }
};
extern Rng gRng;
inline double rnd() { return gRng(); }
inline double rnd(double a) { return (gRng() - 0.5) * a; } // centred on zero
inline int pick(int n) { return gRng.index(n); }

std::string money(double n);
std::string fmt(const char *f, ...);
void logf(const char *f, ...);
extern FILE *gLogFile;
