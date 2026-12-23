#include "render.h"
#include "layout.h"
#include "pack.h"
#include "shaders.h"
#define STBI_ONLY_PNG
#define STBI_NO_STDIO
#define STB_IMAGE_IMPLEMENTATION
#include "../third_party/stb_image.h"

Renderer gR;

namespace {
enum Kind { OPAQUE_, GLASS, FADE, ADDITIVE };
struct Prog {
  GLuint id = 0;
  std::map<std::string, GLint> loc;
  GLint at(const char *n) {
    auto i = loc.find(n);
    if (i != loc.end()) return i->second;
    return loc[n] = glGetUniformLocation(id, n);
  }
  void f(const char *n, float v) { glUniform1f(at(n), v); }
  void i(const char *n, int v) { glUniform1i(at(n), v); }
  void v2(const char *n, float a, float b) { glUniform2f(at(n), a, b); }
  void v3(const char *n, const V3 &v) { glUniform3f(at(n), (float)v.x, (float)v.y, (float)v.z); }
  void c3(const char *n, const Col &c, float k = 1) { glUniform3f(at(n), c.r * k, c.g * k, c.b * k); }
  void m4(const char *n, const M4 &m) { glUniformMatrix4fv(at(n), 1, GL_FALSE, m.m); }
};
struct Material {
  std::string name;
  Prog *prog = nullptr;
  Kind kind = OPAQUE_;
  bool cull = true, cast = true, scroll = false;
  GLuint map = 0, emap = 0;
  float emiBase = 0, emiLit = 0, rough = 1, metal = 0, envDay = 0, envNight = 0, alpha = 1;
};
std::vector<Mesh> meshes;
std::map<std::string, Model> models;
std::vector<Material> mats;
std::map<std::string, GLuint> textures;
std::map<std::string, Prog> progs;
std::vector<std::vector<Inst>> lists;
std::vector<int> used;
GLuint vao, vbo, ibo, instVbo, fullVao, partVao, partVbo, skidVao, skidVbo, skidIbo, contactVao, contactVbo, uiVao, uiVbo;
GLuint shadowFbo, shadowTex, msFbo, msColor, msDepth, resFbo, resTex;
struct Level { GLuint fbo = 0, tex = 0; int w = 0, h = 0; };
Level down[6], up[6];
float planes[6][4];
M4 vp, svp;
V3 fwd, rightV, upV;

GLuint compile(GLenum type, const std::string &src, const std::string &name) {
  GLuint s = glCreateShader(type);
  const char *p = src.c_str();
  glShaderSource(s, 1, &p, nullptr);
  glCompileShader(s);
  GLint ok = 0;
  glGetShaderiv(s, GL_COMPILE_STATUS, &ok);
  if (!ok) {
    char log[2000] = {};
    glGetShaderInfoLog(s, sizeof log, nullptr, log);
    logf("shader %s: %s", name.c_str(), log);
  }
  return s;
}
Prog *program(const std::string &name, const char *vs, const char *fs, const std::string &defs = "") {
  Prog &p = progs[name];
  if (p.id) return &p;
  std::string head = "#version 330 core\n" + defs;
  GLuint v = compile(GL_VERTEX_SHADER, head + vs, name + ".vs"), f = compile(GL_FRAGMENT_SHADER, head + fs, name + ".fs");
  p.id = glCreateProgram();
  glAttachShader(p.id, v);
  glAttachShader(p.id, f);
  glLinkProgram(p.id);
  GLint ok = 0;
  glGetProgramiv(p.id, GL_LINK_STATUS, &ok);
  if (!ok) {
    char log[2000] = {};
    glGetProgramInfoLog(p.id, sizeof log, nullptr, log);
    logf("link %s: %s", name.c_str(), log);
  }
  glDeleteShader(v);
  glDeleteShader(f);
  return &p;
}
void loadTextures() {
  float aniso = 1;
  glGetFloatv(0x84FF, &aniso);
  if (glGetError()) aniso = 1;
  aniso = std::min(aniso, 16.f);
  for (auto &[path, blob] : gPack.files) {
    if (path.compare(0, 4, "tex/")) continue;
    size_t c = path.find(':');
    std::string name = path.substr(4, c - 4);
    int flags = atoi(path.c_str() + c + 1), w, h, n, want = flags & 8 ? 1 : 4;
    stbi_set_flip_vertically_on_load((flags & 4) != 0);
    unsigned char *px = stbi_load_from_memory(blob.data, (int)blob.size, &w, &h, &n, want);
    if (!px) { logf("bad texture %s", name.c_str()); continue; }
    GLuint t;
    glGenTextures(1, &t);
    glBindTexture(GL_TEXTURE_2D, t);
    glPixelStorei(GL_UNPACK_ALIGNMENT, 1);
    // the 2D layer works in sRGB, the scene in linear light
    bool ui = name == "map" || name == "icons";
    if (want == 1) glTexImage2D(GL_TEXTURE_2D, 0, GL_R8, w, h, 0, GL_RED, GL_UNSIGNED_BYTE, px);
    else glTexImage2D(GL_TEXTURE_2D, 0, (flags & 1) && !ui ? GL_SRGB8_ALPHA8 : GL_RGBA8, w, h, 0, GL_RGBA, GL_UNSIGNED_BYTE, px);
    stbi_image_free(px);
    if (want == 1) glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    else {
      glGenerateMipmap(GL_TEXTURE_2D);
      glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
      if (aniso > 1 && !ui) glTexParameterf(GL_TEXTURE_2D, 0x84FE, aniso);
    }
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    GLint wrap = flags & 2 ? GL_REPEAT : GL_CLAMP_TO_EDGE;
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, wrap);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, name == "ring" ? GL_CLAMP_TO_EDGE : wrap); // rings fade out upwards: no wrapping back to the bright edge
    textures[name] = t;
  }
}
int material(const std::string &name) {
  for (size_t i = 0; i < mats.size(); i++) if (mats[i].name == name) return (int)i;
  Material m;
  m.name = name;
  std::string d;
  auto tx = [&](const std::string &n) { auto i = textures.find(n); return i == textures.end() ? 0u : i->second; };
  auto std_ = [&](float rough, float metal, float day, float night) { d += "#define STD\n"; m.rough = rough; m.metal = metal; m.envDay = day; m.envNight = night; };
  if (name == "paint") std_(.28f, .12f, .75f, .16f);
  else if (name == "trim") std_(.6f, .05f, .5f, .12f);
  else if (name == "chrome") std_(.12f, .95f, 1.1f, .35f);
  else if (name == "traffic") std_(.35f, .1f, .55f, .14f);
  else if (name == "trafficTrim") { std_(.4f, .1f, .5f, .12f); d += "#define LAMPS\n"; }
  else if (name == "glass") { std_(.05f, .2f, 1, .3f); m.kind = GLASS; m.alpha = .32f; m.cull = false; m.cast = false; }
  else if (name == "glow" || name == "head") { d += "#define UNLIT\n"; m.cast = false; m.cull = false; }
  else if (name == "shaft") { d += "#define UNLIT\n#define ADD\n"; m.kind = ADDITIVE; m.cast = false; m.cull = false; }
  else if (name == "carpet") { d += "#define UNLIT\n"; m.kind = FADE; m.cast = false; m.cull = false; }
  else if (name == "ring") { d += "#define UNLIT\n#define MAP\n"; m.map = tx("ring"); m.kind = FADE; m.cull = false; m.cast = false; m.scroll = true; }
  else if (name == "neon" || name == "beam") { d += "#define UNLIT\n#define MAP\n#define ADD\n"; m.map = tx(name); m.kind = ADDITIVE; m.cast = false; m.cull = false; }
  else {
    std::string file = name == "glassTower" ? "glass" : name;
    m.map = tx(file);
    if (m.map) d += "#define MAP\n";
    m.emap = tx(file + ".e");
    if (name == "mural") m.emap = m.map; // lit up at night
    if (name == "sign" || name == "board") { m.emap = m.map; m.emiBase = .12f; }
    if (m.emap) d += "#define EMAP\n";
    if (name == "prop") d += "#define LAMPS\n";
    m.cull = !(name == "flat2" || name == "prop" || name == "people");
    for (const char *g : {"road", "cross", "zebra", "pave", "grass", "sand", "floor", "rainbow"}) if (name == g) m.cast = false;
  }
  for (auto &r : gPack.rows("night")) if (r[0] == (name == "glassTower" ? "glass" : name) && name != "glass") m.emiLit = (float)num(r[1]);
  for (auto &r : gPack.rows("surface")) if (r[0] == (name == "glassTower" ? "glass" : name) && name != "glass") d += r[1] == "window" ? "#define WINDOW\n" : "#define GROUND\n";
  if (m.kind == OPAQUE_) d += "#define SOLID\n";
  m.prog = program("mesh " + d, VS_MESH, FS_MESH, d);
  mats.push_back(m);
  return (int)mats.size() - 1;
}
void loadMeshes() {
  Blob t = gPack.get("meshes");
  std::string s((const char *)t.data, t.size);
  size_t at = 0;
  while (at < s.size()) {
    size_t e = s.find('\n', at);
    std::string line = s.substr(at, e - at);
    at = e + 1;
    char name[64], mat[32];
    unsigned f, c;
    double x, y, z, r;
    if (sscanf(line.c_str(), "%63s %31s %u %u %lf %lf %lf %lf", name, mat, &f, &c, &x, &y, &z, &r) != 8) continue;
    models[name].push_back((int)meshes.size());
    // the city's "glass" is an office facade; everywhere else it is a car window
    std::string mn = mat;
    if (mn == "glass" && !strcmp(name, "city")) mn = "glassTower";
    // light shafts and the drop-off carpet are see-through
    if (!strcmp(name, "cbeam") || !strcmp(name, "zone/beam")) mn = "shaft";
    if (!strcmp(name, "zone/floor")) mn = "carpet";
    meshes.push_back({f, c, material(mn), {x, y, z}, r});
  }
  lists.resize(meshes.size());
  Blob v = gPack.get("verts"), i = gPack.get("index");
  glGenVertexArrays(1, &vao);
  glBindVertexArray(vao);
  glGenBuffers(1, &vbo);
  glBindBuffer(GL_ARRAY_BUFFER, vbo);
  glBufferData(GL_ARRAY_BUFFER, v.size, v.data, GL_STATIC_DRAW);
  glVertexAttribPointer(0, 3, GL_FLOAT, GL_FALSE, 32, (void *)0);
  glVertexAttribPointer(1, 4, GL_INT_2_10_10_10_REV, GL_TRUE, 32, (void *)12);
  glVertexAttribPointer(2, 2, GL_FLOAT, GL_FALSE, 32, (void *)16);
  glVertexAttribPointer(3, 4, GL_UNSIGNED_SHORT, GL_TRUE, 32, (void *)24);
  glGenBuffers(1, &ibo);
  glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, ibo);
  glBufferData(GL_ELEMENT_ARRAY_BUFFER, i.size, i.data, GL_STATIC_DRAW);
  glGenBuffers(1, &instVbo);
  for (int k = 0; k < 8; k++) glEnableVertexAttribArray(k);
  for (int k = 4; k < 8; k++) glVertexAttribDivisor(k, 1);
}
void target(GLuint &fbo, GLuint &tex, int w, int h, GLenum internal) {
  if (tex) glDeleteTextures(1, &tex);
  if (fbo) glDeleteFramebuffers(1, &fbo);
  glGenTextures(1, &tex);
  glBindTexture(GL_TEXTURE_2D, tex);
  glTexImage2D(GL_TEXTURE_2D, 0, internal, w, h, 0, GL_RGBA, GL_HALF_FLOAT, nullptr);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  glGenFramebuffers(1, &fbo);
  glBindFramebuffer(GL_FRAMEBUFFER, fbo);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, tex, 0);
}
void check(const char *what) {
  GLenum s = glCheckFramebufferStatus(GL_FRAMEBUFFER);
  if (s != GL_FRAMEBUFFER_COMPLETE) logf("%s framebuffer incomplete: 0x%x", what, s);
}
M4 perspective(double fovDeg, double aspect, double n, double f) {
  M4 r;
  double t = 1 / tan(fovDeg * PI / 360);
  r.m[0] = (float)(t / aspect);
  r.m[5] = (float)t;
  r.m[10] = (float)((f + n) / (n - f));
  r.m[11] = -1;
  r.m[14] = (float)(2 * f * n / (n - f));
  return r;
}
M4 viewMat(const V3 &p, const V3 &r, const V3 &u, const V3 &f) {
  M4 v;
  v.m[0] = (float)r.x; v.m[4] = (float)r.y; v.m[8] = (float)r.z; v.m[12] = (float)-dot(r, p);
  v.m[1] = (float)u.x; v.m[5] = (float)u.y; v.m[9] = (float)u.z; v.m[13] = (float)-dot(u, p);
  v.m[2] = (float)-f.x; v.m[6] = (float)-f.y; v.m[10] = (float)-f.z; v.m[14] = (float)dot(f, p);
  v.m[15] = 1;
  return v;
}
void extractPlanes(const M4 &m) {
  for (int i = 0; i < 6; i++) {
    int row = i / 2;
    float s = i & 1 ? -1.f : 1.f, l = 0;
    for (int k = 0; k < 4; k++) planes[i][k] = m.m[k * 4 + 3] + s * m.m[k * 4 + row];
    l = std::sqrt(planes[i][0] * planes[i][0] + planes[i][1] * planes[i][1] + planes[i][2] * planes[i][2]);
    for (float &q : planes[i]) q /= l;
  }
}
void bindTex(int unit, GLuint t) {
  glActiveTexture(GL_TEXTURE0 + unit);
  glBindTexture(GL_TEXTURE_2D, t);
}
struct Batch { int mesh; uint32_t at, n; };
std::vector<Inst> stream;
std::vector<Batch> sceneB, shadowB;
void instanceAt(uint32_t at) {
  for (int k = 0; k < 4; k++) glVertexAttribPointer(4 + k, 4, GL_FLOAT, GL_FALSE, sizeof(Inst), (void *)(uintptr_t)(at * sizeof(Inst) + k * 16));
}
void drawBatch(const Batch &b) {
  const Mesh &m = meshes[b.mesh];
  instanceAt(b.at);
  glDrawElementsInstanced(GL_TRIANGLES, (GLsizei)m.count, GL_UNSIGNED_INT, (void *)(uintptr_t)(m.first * 4u), (GLsizei)b.n);
  gR.statDraws++;
  gR.statTris += (int)(m.count / 3 * b.n);
}
void uploadStream(GLenum target, GLuint buf, const void *data, size_t bytes) {
  glBindBuffer(target, buf);
  glBufferData(target, (GLsizeiptr)bytes, nullptr, GL_STREAM_DRAW);
  if (bytes) glBufferSubData(target, 0, (GLsizeiptr)bytes, data);
}
} // namespace

const Model &Renderer::model(const std::string &n) const {
  static const Model none;
  auto i = models.find(n);
  if (i == models.end()) { logf("no model %s", n.c_str()); return none; }
  return i->second;
}

bool Renderer::init(int ow, int oh) {
  outW = ow;
  outH = oh;
  logf("GL %s on %s", (const char *)glGetString(GL_VERSION), (const char *)glGetString(GL_RENDERER));
  loadTextures();
  loadMeshes();
  program("depth", VS_MESH, FS_DEPTH, "#define DEPTH_ONLY\n");
  program("sky", VS_FULL, FS_SKY);
  program("sea", VS_SEA, FS_SEA);
  program("skid", VS_SKID, FS_SKID);
  program("part", VS_PART, FS_PART);
  program("contact", VS_CONTACT, FS_CONTACT);
  program("splat", VS_CONTACT, FS_SPLAT);
  program("bright", VS_FULL, FS_BRIGHT);
  program("down", VS_FULL, FS_DOWN);
  program("up", VS_FULL, FS_UP);
  program("grade", VS_FULL, FS_GRADE);
  program("ui", VS_UI, FS_UI);
  glGenVertexArrays(1, &fullVao);
  glGenVertexArrays(1, &partVao);
  glBindVertexArray(partVao);
  glGenBuffers(1, &partVbo);
  glBindBuffer(GL_ARRAY_BUFFER, partVbo);
  for (int k = 0; k < 2; k++) {
    glEnableVertexAttribArray(k);
    glVertexAttribPointer(k, 4, GL_FLOAT, GL_FALSE, sizeof(Particle), (void *)(uintptr_t)(k * 16));
    glVertexAttribDivisor(k, 1);
  }
  // particles are instanced strips; the core profile wants an index buffer for that call
  GLuint quad;
  const uint32_t qi[6] = {0, 1, 2, 2, 1, 3};
  glGenBuffers(1, &quad);
  glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, quad);
  glBufferData(GL_ELEMENT_ARRAY_BUFFER, sizeof qi, qi, GL_STATIC_DRAW);
  glGenVertexArrays(1, &contactVao);
  glBindVertexArray(contactVao);
  glGenBuffers(1, &contactVbo);
  glBindBuffer(GL_ARRAY_BUFFER, contactVbo);
  for (int k = 0; k < 4; k++) {
    glEnableVertexAttribArray(k);
    glVertexAttribPointer(k, 4, GL_FLOAT, GL_FALSE, sizeof(Inst), (void *)(uintptr_t)(k * 16));
    glVertexAttribDivisor(k, 1);
  }
  glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, quad);
  glGenVertexArrays(1, &skidVao);
  glBindVertexArray(skidVao);
  glGenBuffers(1, &skidVbo);
  glBindBuffer(GL_ARRAY_BUFFER, skidVbo);
  glEnableVertexAttribArray(0);
  glEnableVertexAttribArray(1);
  glEnableVertexAttribArray(2);
  glVertexAttribPointer(0, 4, GL_FLOAT, GL_FALSE, sizeof(SkidVert), nullptr);
  glVertexAttribPointer(1, 4, GL_FLOAT, GL_FALSE, sizeof(SkidVert), (void *)16);
  glVertexAttribPointer(2, 1, GL_FLOAT, GL_FALSE, sizeof(SkidVert), (void *)32);
  std::vector<uint32_t> si;
  for (uint32_t i = 0; i < 2000; i++) for (uint32_t k : {0u, 1u, 2u, 0u, 2u, 3u}) si.push_back(i * 4 + k);
  glGenBuffers(1, &skidIbo);
  glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, skidIbo);
  glBufferData(GL_ELEMENT_ARRAY_BUFFER, si.size() * 4, si.data(), GL_STATIC_DRAW);
  glGenVertexArrays(1, &uiVao);
  glBindVertexArray(uiVao);
  glGenBuffers(1, &uiVbo);
  glBindBuffer(GL_ARRAY_BUFFER, uiVbo);
  const int st = sizeof(UiVert);
  for (int k = 0; k < 5; k++) glEnableVertexAttribArray(k);
  glVertexAttribPointer(0, 4, GL_FLOAT, GL_FALSE, st, (void *)0);
  glVertexAttribPointer(1, 4, GL_UNSIGNED_BYTE, GL_TRUE, st, (void *)16);
  glVertexAttribPointer(2, 4, GL_UNSIGNED_BYTE, GL_TRUE, st, (void *)20);
  glVertexAttribPointer(3, 4, GL_FLOAT, GL_FALSE, st, (void *)24);
  glVertexAttribPointer(4, 2, GL_FLOAT, GL_FALSE, st, (void *)40);

  glGenTextures(1, &shadowTex);
  glBindTexture(GL_TEXTURE_2D, shadowTex);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_DEPTH_COMPONENT32F, shadowSize, shadowSize, 0, GL_DEPTH_COMPONENT, GL_FLOAT, nullptr);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_COMPARE_MODE, GL_COMPARE_REF_TO_TEXTURE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_COMPARE_FUNC, GL_LEQUAL);
  glGenFramebuffers(1, &shadowFbo);
  glBindFramebuffer(GL_FRAMEBUFFER, shadowFbo);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_TEXTURE_2D, shadowTex, 0);
  glDrawBuffer(GL_NONE);
  glReadBuffer(GL_NONE);
  check("shadow");
  GLint ms = 0;
  glGetIntegerv(GL_MAX_SAMPLES, &ms);
  maxMsaa = std::max(1, (int)ms);
  bool ok = glGetError() == GL_NO_ERROR;
  for (auto &[n, p] : progs) {
    GLint l = 0;
    glGetProgramiv(p.id, GL_LINK_STATUS, &l);
    ok = ok && l;
  }
  return ok;
}

void Renderer::setSize(int nw, int nh) {
  static int cur = 0;
  msaa = std::min(msaa, maxMsaa);
  if (nw == w && nh == h && msaa == cur) return;
  cur = msaa;
  w = nw;
  h = nh;
  if (msColor) glDeleteRenderbuffers(1, &msColor);
  if (msDepth) glDeleteRenderbuffers(1, &msDepth);
  if (msFbo) glDeleteFramebuffers(1, &msFbo);
  glGenFramebuffers(1, &msFbo);
  glBindFramebuffer(GL_FRAMEBUFFER, msFbo);
  glGenRenderbuffers(1, &msColor);
  glBindRenderbuffer(GL_RENDERBUFFER, msColor);
  glRenderbufferStorageMultisample(GL_RENDERBUFFER, msaa, GL_RGBA16F, w, h);
  glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, msColor);
  glGenRenderbuffers(1, &msDepth);
  glBindRenderbuffer(GL_RENDERBUFFER, msDepth);
  glRenderbufferStorageMultisample(GL_RENDERBUFFER, msaa, GL_DEPTH_COMPONENT32F, w, h);
  glFramebufferRenderbuffer(GL_FRAMEBUFFER, GL_DEPTH_ATTACHMENT, GL_RENDERBUFFER, msDepth);
  check("scene");
  target(resFbo, resTex, w, h, GL_RGBA16F);
  check("resolve");
  int bw = w / 2, bh = h / 2;
  for (int i = 0; i < 6; i++) {
    down[i].w = up[i].w = std::max(1, bw);
    down[i].h = up[i].h = std::max(1, bh);
    target(down[i].fbo, down[i].tex, down[i].w, down[i].h, GL_RGBA16F);
    if (i < 5) target(up[i].fbo, up[i].tex, up[i].w, up[i].h, GL_RGBA16F);
    bw /= 2;
    bh /= 2;
  }
}

void Renderer::begin() {
  for (int m : used) lists[m].clear();
  used.clear();
  particles.clear();
}
void Renderer::add(int mesh, const Mat &t, const Col &c, float a) {
  auto &l = lists[mesh];
  if (l.empty()) used.push_back(mesh);
  Inst i;
  memcpy(i.m, t.m, sizeof i.m);
  i.tint[0] = c.r;
  i.tint[1] = c.g;
  i.tint[2] = c.b;
  i.tint[3] = a;
  l.push_back(i);
}
void Renderer::add(const Model &m, const Mat &t, const Col &c, float a) {
  for (int id : m) add(id, t, c, a);
}
bool Renderer::visible(const V3 &c, double r) const {
  for (auto &p : planes) if (p[0] * c.x + p[1] * c.y + p[2] * c.z + p[3] < -r) return false;
  return true;
}

void Renderer::draw() {
  statDraws = statTris = 0;
  // ---- camera and light matrices
  fwd = norm(cam.at - cam.pos);
  rightV = norm(cross(fwd, {0, 1, 0}));
  upV = cross(rightV, fwd);
  if (cam.roll != 0) {
    double c = cos(cam.roll), s = sin(cam.roll);
    V3 r = rightV * c + upV * s, u = upV * c - rightV * s;
    rightV = r;
    upV = u;
  }
  vp = perspective(cam.fov, cam.aspect, cam.nearZ, cam.farZ) * viewMat(cam.pos, rightV, upV, fwd);
  extractPlanes(vp);
  const double HALF = 105, LN = 10, LF = 460;
  // centre the shadow box a little ahead of the camera and snap it to texels
  V3 L = norm(light.sunDir), sr = norm(cross(L * -1, {0, 1, 0})), su = cross(sr, L * -1);
  V3 flat = norm({fwd.x, 0, fwd.z}), focus = cam.pos + flat * 62;
  focus.y = cam.pos.y - 3;
  double texel = 2 * HALF / shadowSize;
  double fr = std::round(dot(focus, sr) / texel) * texel, fu = std::round(dot(focus, su) / texel) * texel;
  focus = sr * fr + su * fu + L * dot(focus, L);
  V3 sp = focus + L * 230;
  {
    M4 o;
    o.m[0] = (float)(1 / HALF);
    o.m[5] = (float)(1 / HALF);
    o.m[10] = (float)(-2 / (LF - LN));
    o.m[14] = (float)(-(LF + LN) / (LF - LN));
    o.m[15] = 1;
    svp = o * viewMat(sp, sr, su, L * -1);
  }
  // ---- cull into one instance stream
  stream.clear();
  sceneB.clear();
  shadowB.clear();
  std::sort(used.begin(), used.end(), [](int a, int b) { return meshes[a].mat != meshes[b].mat ? meshes[a].mat < meshes[b].mat : a < b; });
  for (int id : used) {
    const Mesh &m = meshes[id];
    const Material &mt = mats[m.mat];
    uint32_t at = (uint32_t)stream.size();
    auto sphere = [&](const Inst &i, V3 &c) {
      Mat t;
      memcpy(t.m, i.m, sizeof t.m);
      c = t.point(m.c);
      double s = 0;
      for (int k = 0; k < 3; k++) s = std::max(s, (double)i.m[k] * i.m[k] + (double)i.m[4 + k] * i.m[4 + k] + (double)i.m[8 + k] * i.m[8 + k]);
      return m.r * std::sqrt(s);
    };
    for (const Inst &i : lists[id]) {
      V3 c;
      double r = sphere(i, c);
      if (visible(c, r) && r > len(c - cam.pos) * 0.0012) stream.push_back(i);
    }
    if (stream.size() > at) sceneB.push_back({id, at, (uint32_t)stream.size() - at});
    if (!mt.cast) continue;
    at = (uint32_t)stream.size();
    for (const Inst &i : lists[id]) {
      V3 c;
      double r = sphere(i, c);
      V3 d = c - focus;
      if (std::fabs(dot(d, sr)) < HALF + r && std::fabs(dot(d, su)) < HALF + r && std::fabs(dot(d, L)) < 230 + r) stream.push_back(i);
    }
    if (stream.size() > at) shadowB.push_back({id, at, (uint32_t)stream.size() - at});
  }
  uploadStream(GL_ARRAY_BUFFER, instVbo, stream.data(), stream.size() * sizeof(Inst));

  // ---- shadows
  glBindFramebuffer(GL_FRAMEBUFFER, shadowFbo);
  glViewport(0, 0, shadowSize, shadowSize);
  glEnable(GL_DEPTH_TEST);
  glDepthFunc(GL_LEQUAL);
  glDepthMask(GL_TRUE);
  glDisable(GL_BLEND);
  glDisable(GL_CULL_FACE);
  glClearDepth(1);
  glClear(GL_DEPTH_BUFFER_BIT);
  glEnable(GL_POLYGON_OFFSET_FILL);
  glPolygonOffset(1.5f, 2);
  Prog *dp = &progs["depth"];
  glUseProgram(dp->id);
  dp->m4("uVP", svp);
  glBindVertexArray(vao);
  glBindBuffer(GL_ARRAY_BUFFER, instVbo);
  for (auto &b : shadowB) drawBatch(b);
  glDisable(GL_POLYGON_OFFSET_FILL);

  // ---- scene
  glBindFramebuffer(GL_FRAMEBUFFER, msFbo);
  glViewport(0, 0, w, h);
  glClearColor(light.fog.r, light.fog.g, light.fog.b, 0); // alpha holds 1 / distance, for the ink lines
  glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
  bindTex(2, shadowTex);
  auto pass = [&](Kind kind) {
    int cur = -1;
    Prog *prog = nullptr;
    for (auto &b : sceneB) {
      const Mesh &m = meshes[b.mesh];
      const Material &mt = mats[m.mat];
      if (mt.kind != kind) continue;
      if (cur != m.mat) {
        cur = m.mat;
        if (prog != mt.prog) {
          prog = mt.prog;
          glUseProgram(prog->id);
          prog->m4("uVP", vp);
          prog->m4("uShadowVP", svp);
          prog->v3("uCam", cam.pos);
          prog->v3("uFwd", fwd);
          prog->v3("uSunDir", L);
          prog->c3("uSun", light.sun, light.sunI);
          prog->c3("uSky", light.sky, light.hemiI);
          prog->c3("uGnd", light.gnd, light.hemiI);
          prog->c3("uFog", light.fog);
          prog->c3("uTop", light.top);
          prog->c3("uMid", light.mid);
          prog->c3("uLow", light.low);
          prog->c3("uSunC", light.sun);
          prog->f("uLit", light.lit);
          prog->f("uInk", light.ink);
          prog->f("uTexel", 1.f / shadowSize);
          prog->i("uMap", 0);
          prog->i("uEmap", 1);
          prog->i("uShadow", 2);
        }
        if (mt.cull) glEnable(GL_CULL_FACE); else glDisable(GL_CULL_FACE);
        if (mt.map) bindTex(0, mt.map);
        if (mt.emap) bindTex(1, mt.emap);
        prog->v2("uScroll", mt.scroll ? ringScroll : 0, 0);
        prog->f("uEmi", mt.emiBase + mt.emiLit * light.lit);
        prog->f("uRough", mt.rough);
        prog->f("uMetal", mt.metal);
        prog->f("uEnv", (float)lerp(mt.envDay, mt.envNight, light.lit));
        prog->f("uAlpha", mt.alpha);
      }
      drawBatch(b);
    }
  };
  pass(OPAQUE_);
  glColorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_FALSE); // the rest is painted over without touching the distances

  glDisable(GL_CULL_FACE);
  glDepthMask(GL_FALSE);
  glBindVertexArray(fullVao);
  {
    Prog *p = &progs["sky"];
    glUseProgram(p->id);
    double t = tan(cam.fov * PI / 360);
    p->v3("uFwd", fwd);
    p->v3("uRight", rightV * (t * cam.aspect));
    p->v3("uUp", upV * t);
    p->c3("top", light.top); p->c3("mid", light.mid); p->c3("low", light.low);
    p->c3("sunCol", light.sun); p->c3("cloud", light.cloud); p->c3("shade", light.shade);
    p->v3("sunDir", L);
    p->f("time", (float)time);
    p->f("night", light.night);
    glDrawArrays(GL_TRIANGLES, 0, 3);
  }
  glEnable(GL_BLEND);
  glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
  auto decals = [&](const char *prog, const std::vector<Inst> &l, float lift) {
    if (l.empty()) return;
    Prog *p = &progs[prog];
    glUseProgram(p->id);
    p->m4("uVP", vp);
    glBindVertexArray(contactVao);
    uploadStream(GL_ARRAY_BUFFER, contactVbo, l.data(), l.size() * sizeof(Inst));
    glEnable(GL_POLYGON_OFFSET_FILL);
    glPolygonOffset(lift, lift);
    glDrawElementsInstanced(GL_TRIANGLES, 6, GL_UNSIGNED_INT, nullptr, (GLsizei)l.size());
    glDisable(GL_POLYGON_OFFSET_FILL);
  };
  decals("contact", contacts, -2);
  decals("splat", splats, -3);
  if (skids && !skids->empty()) {
    Prog *p = &progs["skid"];
    glUseProgram(p->id);
    p->m4("uVP", vp);
    p->f("now", skidTime);
    glBindVertexArray(skidVao);
    uploadStream(GL_ARRAY_BUFFER, skidVbo, skids->data(), skids->size() * sizeof(SkidVert));
    glEnable(GL_POLYGON_OFFSET_FILL);
    glPolygonOffset(-4, -4);
    glDrawElementsInstanced(GL_TRIANGLES, (GLsizei)(skids->size() / 4 * 6), GL_UNSIGNED_INT, nullptr, 1);
    glDisable(GL_POLYGON_OFFSET_FILL);
  }
  {
    Prog *p = &progs["sea"];
    glUseProgram(p->id);
    glBindVertexArray(fullVao);
    p->m4("uVP", vp);
    p->v3("uCam", cam.pos);
    p->c3("sea", light.sea); p->c3("deep", light.deep); p->c3("sunCol", light.sun); p->c3("fogCol", light.fog); p->c3("low", light.low);
    p->v3("sunDir", L);
    p->f("time", (float)time);
    p->f("night", light.night);
    p->f("uShore", (float)(BEACH_EDGE - 3 / 0.085));
    p->f("uQuay", (float)QUAY_EDGE);
    glDepthMask(GL_TRUE);
    p_glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
    glDepthMask(GL_FALSE);
  }
  glBindVertexArray(vao);
  glBindBuffer(GL_ARRAY_BUFFER, instVbo);
  pass(GLASS);
  pass(FADE);
  glBlendFunc(GL_ONE, GL_ONE);
  pass(ADDITIVE);
  glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
  glDisable(GL_CULL_FACE);
  if (!particles.empty()) {
    Prog *p = &progs["part"];
    glUseProgram(p->id);
    p->m4("uVP", vp);
    p->v3("uRight", rightV);
    p->v3("uUp", upV);
    p->i("uMap", 0);
    bindTex(0, textures["dot"]);
    glBindVertexArray(partVao);
    uploadStream(GL_ARRAY_BUFFER, partVbo, particles.data(), particles.size() * sizeof(Particle));
    glDrawElementsInstanced(GL_TRIANGLES, 6, GL_UNSIGNED_INT, nullptr, (GLsizei)particles.size());
  }
  glDisable(GL_BLEND);
  glDepthMask(GL_TRUE);
  glColorMask(GL_TRUE, GL_TRUE, GL_TRUE, GL_TRUE);
  p_glBindFramebuffer(GL_READ_FRAMEBUFFER, msFbo);
  p_glBindFramebuffer(GL_DRAW_FRAMEBUFFER, resFbo);
  glBlitFramebuffer(0, 0, w, h, 0, 0, w, h, GL_COLOR_BUFFER_BIT, GL_NEAREST);

  // ---- bloom and grade
  glDisable(GL_DEPTH_TEST);
  glBindVertexArray(fullVao);
  auto full = [&](const char *prog, GLuint src, int sw, int sh, const Level &dst) {
    Prog *p = &progs[prog];
    glUseProgram(p->id);
    glBindFramebuffer(GL_FRAMEBUFFER, dst.fbo);
    glViewport(0, 0, dst.w, dst.h);
    bindTex(0, src);
    p->i("uMap", 0);
    p->v2("uPx", 1.f / sw, 1.f / sh);
    glDrawArrays(GL_TRIANGLES, 0, 3);
  };
  if (bloom) {
    full("bright", resTex, w / 2, h / 2, down[0]);
    for (int i = 1; i < 6; i++) full("down", down[i - 1].tex, down[i - 1].w, down[i - 1].h, down[i]);
    glEnable(GL_BLEND);
    glBlendFunc(GL_ONE, GL_ONE);
    for (int i = 4; i >= 0; i--) {
      glBindFramebuffer(GL_FRAMEBUFFER, up[i].fbo);
      glClearColor(0, 0, 0, 1);
      glClear(GL_COLOR_BUFFER_BIT);
      full("up", down[i].tex, down[i].w, down[i].h, up[i]);
      const Level &s = i == 4 ? down[5] : up[i + 1];
      full("up", s.tex, s.w, s.h, up[i]);
    }
    glDisable(GL_BLEND);
  }
  glBindFramebuffer(GL_FRAMEBUFFER, 0);
  glViewport(0, 0, outW, outH);
  glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
  Prog *g = &progs["grade"];
  glUseProgram(g->id);
  bindTex(0, resTex);
  bindTex(1, up[0].tex);
  g->i("uMap", 0);
  g->i("uBloom", 1);
  g->f("uBloomK", bloom ? .17f : 0);
  g->f("blur", post.blur);
  g->f("warp", post.warp);
  g->f("time", post.time);
  g->f("wet", post.wet);
  g->f("aspect", (float)cam.aspect);
  const float weight = std::max(1.f, h / 900.f); // lines keep their weight at any resolution
  g->v2("uPx", weight / w, weight / h);
  glDrawArrays(GL_TRIANGLES, 0, 3);
}

/** The guide arrow: its own little scene, drawn over the finished picture. */
void Renderer::overlayArrow(double yaw, double bob, const Col &c, double cx, double cy, double size) {
  const Model &m = model("arrow");
  if (m.empty()) return;
  V3 cp{0, 3.3, 5.6}, f = norm(cp * -1), r = norm(cross(f, {0, 1, 0})), u = cross(r, f);
  M4 v = perspective(34, 1.3, 0.1, 30) * viewMat(cp, r, u, f);
  Inst in[2];
  Mat a = Mat::move(0, bob, 0) * Mat::ry(yaw), o = a * Mat::scale(1.17, 1.6, 1.13);
  memcpy(in[0].m, o.m, sizeof o.m);
  memcpy(in[1].m, a.m, sizeof a.m);
  Col ink = {0.0085f, 0.0065f, 0.004f};
  float t0[4] = {ink.r, ink.g, ink.b, 1}, t1[4] = {c.r, c.g, c.b, 1};
  memcpy(in[0].tint, t0, 16);
  memcpy(in[1].tint, t1, 16);
  glBindVertexArray(vao);
  uploadStream(GL_ARRAY_BUFFER, instVbo, in, sizeof in);
  double k = outH / 1080.0;
  glViewport((int)((cx - size * .65) * k), (int)(outH - (cy + size / 2) * k), (int)(size * 1.3 * k), (int)(size * k));
  glEnable(GL_DEPTH_TEST);
  glEnable(GL_CULL_FACE);
  static const char *FS = R"(in vec3 vN;in vec4 vC;in float vD;in vec3 vW,vS;in vec2 vUv;out vec4 o;uniform float uInk;
void main(){vec3 n=normalize(vN);vec3 c=vC.rgb/3.14159*(max(dot(n,normalize(vec3(-2.,5.,3.))),0.)*2.6+mix(vec3(.133,.319,.133),vec3(1.),.5*n.y+.5)*2.8);
if(uInk>.5)c=vC.rgb;o=vec4(pow(clamp(c,0.,1.),vec3(1./2.2)),1.);})";
  Prog *p = program("arrow", VS_MESH, FS);
  glUseProgram(p->id);
  p->m4("uVP", v);
  for (int pass = 0; pass < 2; pass++) {
    glCullFace(pass ? GL_BACK : GL_FRONT);
    p->f("uInk", pass ? 0 : 1);
    drawBatch({m[0], (uint32_t)pass, 1});
  }
  glCullFace(GL_BACK);
  glDisable(GL_DEPTH_TEST);
  glDisable(GL_CULL_FACE);
  glViewport(0, 0, outW, outH);
}

void Renderer::drawUi() {
  if (ui.empty()) return;
  glBindFramebuffer(GL_FRAMEBUFFER, 0);
  glViewport(0, 0, outW, outH);
  glDisable(GL_DEPTH_TEST);
  glDisable(GL_CULL_FACE);
  glEnable(GL_BLEND);
  glBlendFunc(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA);
  Prog *p = &progs["ui"];
  glUseProgram(p->id);
  bindTex(0, textures["font"]);
  bindTex(1, textures["icons"]);
  bindTex(3, textures["map"]);
  p->i("uFont", 0);
  p->i("uIcons", 1);
  p->i("uMapT", 3);
  glBindVertexArray(uiVao);
  uploadStream(GL_ARRAY_BUFFER, uiVbo, ui.data(), ui.size() * sizeof(UiVert));
  glDrawArrays(GL_TRIANGLES, 0, (GLsizei)ui.size());
  glDisable(GL_BLEND);
  ui.clear();
}
void Renderer::readback(std::vector<uint8_t> &px) {
  px.resize((size_t)outW * outH * 3);
  glPixelStorei(GL_PACK_ALIGNMENT, 1);
  glReadPixels(0, 0, outW, outH, GL_RGB, GL_UNSIGNED_BYTE, px.data());
}
