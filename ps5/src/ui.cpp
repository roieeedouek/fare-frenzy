#include "ui.h"
#include "pack.h"
#include "render.h"
#include <unordered_map>
Ui gUi;
namespace {
struct Xf { double a = 1, b = 0, c = 0, d = 1, e = 0, f = 0, alpha = 1; };
struct Glyph { float adv, ax, ay, w, h, xo, yo; };
struct Face { double em = 84, pad = 14, asc = 0, desc = 0, cap = 0, digit = 0; std::unordered_map<uint32_t, Glyph> g; std::map<uint64_t, double> k; } faces[3];
std::vector<Xf> stack(1);
double clipX = 0, clipY = 0, clipR = 0;
uint8_t u8(double v) { return (uint8_t)(clampd(v, 0, 1) * 255 + 0.5); }
void vert(double x, double y, double u, double v, const Ink &c, const Ink &c2, float m, float py = 0, float pz = 0, float pw = 0) {
  const Xf &t = stack.back();
  Renderer::UiVert q{};
  double X = t.a * x + t.c * y + t.e, Y = t.b * x + t.d * y + t.f;
  q.x = (float)X; q.y = (float)Y; q.u = (float)u; q.v = (float)v;
  for (int i = 0; i < 3; i++) { q.c[i] = (uint8_t)(c.rgb >> (16 - i * 8)); q.c2[i] = (uint8_t)(c2.rgb >> (16 - i * 8)); }
  q.c[3] = u8(c.a * t.alpha);
  q.c2[3] = u8(c2.a * t.alpha);
  q.p[0] = m; q.p[1] = py; q.p[2] = pz; q.p[3] = pw;
  if (clipR > 0) { q.cx = (float)((X - clipX) / clipR); q.cy = (float)((Y - clipY) / clipR); }
  gR.ui.push_back(q);
}
/** Four corners in order: top left, top right, bottom right, bottom left. */
void box(double x, double y, double w, double h, double u0, double v0, double u1, double v1, const Ink &c, const Ink &c2, float m, float py = 0, float pz = 0, float pw = 0) {
  const double X[4] = {x, x + w, x + w, x}, Y[4] = {y, y, y + h, y + h}, U[4] = {u0, u1, u1, u0}, V[4] = {v0, v0, v1, v1};
  for (int i : {0, 1, 2, 0, 2, 3}) vert(X[i], Y[i], U[i], V[i], c, c2, m, py, pz, pw);
}
void mul(double a, double b, double c, double d, double e, double f) {
  Xf &t = stack.back(), o = t;
  t.a = o.a * a + o.c * b; t.b = o.b * a + o.d * b;
  t.c = o.a * c + o.c * d; t.d = o.b * c + o.d * d;
  t.e = o.a * e + o.c * f + o.e; t.f = o.b * e + o.d * f + o.f;
}
uint32_t next(const std::string &s, size_t &i) { // UTF-8
  uint8_t c = (uint8_t)s[i++];
  if (c < 0x80) return c;
  int n = c >= 0xf0 ? 3 : c >= 0xe0 ? 2 : 1;
  uint32_t v = c & (0x3f >> n);
  while (n-- && i < s.size()) v = v << 6 | ((uint8_t)s[i++] & 0x3f);
  return v;
}
} // namespace
void Ui::load() {
  for (auto &r : gPack.rows("font")) {
    Face &f = faces[atoi(r[0].c_str())];
    f.em = num(r[1]); f.pad = num(r[2]); f.asc = num(r[3]); f.desc = num(r[4]); f.cap = num(r[5]);
  }
  for (auto &r : gPack.rows("glyph")) {
    float v[7];
    for (int i = 0; i < 7; i++) v[i] = (float)num(r[(size_t)i + 2]);
    Face &f = faces[atoi(r[0].c_str())];
    uint32_t c = (uint32_t)atoi(r[1].c_str());
    f.g[c] = {v[0], v[1], v[2], v[3], v[4], v[5], v[6]};
    if (c >= '0' && c <= '9') f.digit = std::max(f.digit, (double)v[0]);
  }
  for (auto &r : gPack.rows("kern")) faces[atoi(r[0].c_str())].k[(uint64_t)atoi(r[1].c_str()) << 32 | (uint32_t)atoi(r[2].c_str())] = num(r[3]);
}
void Ui::push() { stack.push_back(stack.back()); }
void Ui::pop() { if (stack.size() > 1) stack.pop_back(); }
void Ui::move(double x, double y) { mul(1, 0, 0, 1, x, y); }
void Ui::scale(double s) { mul(s, 0, 0, s, 0, 0); }
void Ui::rotate(double g) { double a = g * PI / 180; mul(cos(a), sin(a), -sin(a), cos(a), 0, 0); }
void Ui::skew(double g) { mul(1, 0, -tan(g * PI / 180), 1, 0, 0); }
void Ui::fade(double a) { stack.back().alpha *= a; }
void Ui::clip(double x, double y, double r) { clipX = x; clipY = y; clipR = r; }
void Ui::quad(const V2 p[4], const Ink &c) { for (int i : {0, 1, 2, 0, 2, 3}) vert(p[i].x, p[i].z, 0, 0, c, c, 0); }
void Ui::rect(double x, double y, double w, double h, const Ink &c) { box(x, y, w, h, 0, 0, 1, 1, c, c, 0); }
void Ui::frame(double x, double y, double w, double h, double t, const Ink &c) {
  rect(x, y, w, t, c);
  rect(x, y + h - t, w, t, c);
  rect(x, y + t, t, h - 2 * t, c);
  rect(x + w - t, y + t, t, h - 2 * t, c);
}
void Ui::gradient(double x, double y, double w, double h, const Ink &a, const Ink &b) { box(x, y, w, h, 0, 0, 1, 1, a, b, 6); }
void Ui::checks(double x, double y, double w, double h, double s) { box(x, y, w, h, 0, 0, w / s, h / s, INK, WHITE, 5); }
void Ui::disc(double x, double y, double r, const Ink &c, double inner) { box(x - r, y - r, r * 2, r * 2, -1, -1, 1, 1, c, c, 4, (float)(inner > 0 ? inner / r : -1)); }
void Ui::arc(double x, double y, double r, double inner, double half, double fill, const Ink &on, const Ink &off) {
  box(x - r, y - r, r * 2, r * 2, -1, -1, 1, 1, on, off, 4, (float)(inner / r), (float)(-half + 2 * half * clampd(fill, 0, 1)), (float)half);
}
void Ui::line(double x0, double y0, double x1, double y1, double w, const Ink &c) {
  double l = std::hypot(x1 - x0, y1 - y0);
  if (l < 1e-6) return;
  double nx = -(y1 - y0) / l * w / 2, ny = (x1 - x0) / l * w / 2;
  V2 p[4] = {{x0 + nx, y0 + ny}, {x1 + nx, y1 + ny}, {x1 - nx, y1 - ny}, {x0 - nx, y0 - ny}};
  quad(p, c);
}
void Ui::icon(Icon i, double x, double y, double s, double a) {
  double u = (i % 8) / 8.0, v = (i / 8) / 2.0, e = 0.5 / 1024;
  box(x - s / 2, y - s / 2, s, s, u + e, v + e * 4, u + 0.125 - e, v + 0.5 - e * 4, {WHITE, a}, WHITE, 2);
}
void Ui::map(const V2 p[4], const V2 uv[4]) { for (int i : {0, 1, 2, 0, 2, 3}) vert(p[i].x, p[i].z, uv[i].x, uv[i].z, WHITE, WHITE, 3); }
double Ui::cap(Font f, double size) const { return faces[f].cap * size / faces[f].em; }

template <class F> static double layout(const Face &f, double k, const std::string &s, bool tab, F each) {
  double x = 0;
  uint32_t prev = 0;
  for (size_t i = 0; i < s.size();) {
    uint32_t c = next(s, i);
    auto g = f.g.find(c);
    if (g == f.g.end()) g = f.g.find('?');
    if (g == f.g.end()) continue;
    bool digit = tab && c >= '0' && c <= '9';
    if (!digit) { auto q = f.k.find((uint64_t)prev << 32 | c); if (q != f.k.end()) x += q->second * k; }
    each(g->second, x + (digit ? (f.digit - g->second.adv) * k / 2 : 0));
    x += (digit ? f.digit : g->second.adv) * k;
    prev = c;
  }
  return x;
}
double Ui::width(Font f, double size, const std::string &s, const TextStyle &st) {
  return layout(faces[f], size / faces[f].em, s, st.tab, [](const Glyph &, double) {});
}
double Ui::text(Font fi, double size, double x, double y, const std::string &s, const Ink &c, Align al, const TextStyle &st) {
  const Face &f = faces[fi];
  double k = size / f.em, w = al == LEFT ? 0 : width(fi, size, s, st);
  x -= al == CENTER ? w / 2 : al == RIGHT ? w : 0;
  for (int pass = st.outline > 0 ? 0 : 1; pass < 2; pass++) {
    float o = pass ? 0 : (float)std::min(st.outline * f.em, f.pad - 1);
    Ink col = pass ? c : Ink(st.edge, c.a);
    w = layout(f, k, s, st.tab, [&](const Glyph &g, double gx) {
      if (g.w > 0) box(x + gx + g.xo * k, y + g.yo * k, g.w * k, g.h * k, g.ax / 2048, g.ay / 2048, (g.ax + g.w) / 2048, (g.ay + g.h) / 2048, col, col, 1, o);
    });
  }
  return w;
}
double Ui::para(Font f, double size, double x, double y, double w, double lead, const std::string &s, const Ink &c, Align a) {
  std::string line, word;
  auto flush = [&] { if (!line.empty()) { text(f, size, x, y, line, c, a); y += lead; line.clear(); } };
  for (size_t i = 0; i <= s.size(); i++) {
    if (i < s.size() && s[i] != ' ') { word += s[i]; continue; }
    std::string t = line.empty() ? word : line + " " + word;
    if (width(f, size, t) > w && !line.empty()) { flush(); line = word; } else line = t;
    word.clear();
  }
  flush();
  return y;
}
