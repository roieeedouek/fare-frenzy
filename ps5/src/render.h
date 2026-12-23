// The renderer: instanced meshes, shadows, HDR with bloom, and a 2D layer.
#pragma once
#include "common.h"
#include "gl.h"

struct Mesh { uint32_t first, count; int mat; V3 c; double r; };
using Model = std::vector<int>; // mesh ids

struct Inst { float m[12]; float tint[4]; };

struct Light {
  V3 sunDir{0, 1, 0};
  Col sun, sky, gnd, fog, top, mid, low, cloud, shade, sea, deep;
  float sunI = 3, hemiI = 1.4f, night = 0, lit = 0, ink = 1; // ink: how strongly shadows are printed in dots
};
struct Camera {
  V3 pos, at;
  double fov = 62, roll = 0, aspect = 16.0 / 9, nearZ = 0.5, farZ = 2600;
};
struct PostParams { float blur = 0, warp = 0, time = 0, wet = 0; };

struct Particle { float x, y, z, size, r, g, b, a; };
struct SkidVert { float x = 0, y = -999, z = 0, born = 0, r = 0, g = 0, b = 0, a = 0, life = -1; }; // fades out at the end of its life

struct Renderer {
  int outW = 1920, outH = 1080;       // backbuffer
  int w = 0, h = 0;                   // internal 3D size
  bool bloom = true;
  int shadowSize = 4096;
  int msaa = 4, maxMsaa = 4;          // edge samples; applied by setSize
  Light light;
  Camera cam;
  PostParams post;
  double time = 0;
  int statDraws = 0, statTris = 0;

  bool init(int outW, int outH);
  void setSize(int w, int h);
  /** Mesh ids registered under a baked name. */
  const Model &model(const std::string &name) const;

  void begin();                       // start collecting a frame
  bool visible(const V3 &c, double r) const;
  void add(const Model &m, const Mat &t, const Col &tint = {1, 1, 1}, float alpha = 1);
  void add(int mesh, const Mat &t, const Col &tint = {1, 1, 1}, float alpha = 1);
  std::vector<Particle> particles;
  std::vector<Inst> contacts;         // soft shadows under cars: a unit square each, tint[3] = strength
  std::vector<Inst> splats;           // paint on the road; tint[3] = shape number + alpha
  std::vector<SkidVert> *skids = nullptr;
  float skidTime = 0;
  float ringScroll = 0;
  void draw();                        // shadows, scene, post, to the backbuffer
  void overlayArrow(double yaw, double bob, const Col &c, double cx, double cy, double size);
  void readback(std::vector<uint8_t> &rgb);

  // 2D layer: 1920x1080 virtual pixels
  struct UiVert { float x, y, u, v; uint8_t c[4], c2[4]; float p[4]; float cx, cy; };
  std::vector<UiVert> ui;
  void drawUi();
};
extern Renderer gR;
