// 2D drawing in a fixed 1920x1080 space.
#pragma once
#include "common.h"
struct Ink { uint32_t rgb = 0xffffff; double a = 1; Ink(uint32_t c = 0xffffff, double al = 1) : rgb(c), a(al) {} };
constexpr uint32_t INK = 0x17130d, YELLOW = 0xffc400, RED = 0xff3b1d, SKY = 0x19b5fe, PINK = 0xff2fa8, GREEN = 0x39e36b, PAPER = 0xfff8e6, WHITE = 0xffffff;
enum Font { DISPLAY, HEAVY, BODY };  // Bowlby One, Barlow Condensed 800 and 700 italic
enum Align { LEFT, CENTER, RIGHT };
enum Icon { I_SAD, I_MID, I_HAPPY, I_CROSS, I_CIRCLE, I_SQUARE, I_TRIANGLE, I_L1, I_R1, I_L2, I_R2, I_L3, I_OPTIONS, I_DPAD, I_TOUCH };
struct TextStyle { double outline = 0; uint32_t edge = INK; bool tab = false; }; // outline as a fraction of the size; tab: equal-width digits
struct Ui {
  void load();
  void push();
  void pop();
  void move(double x, double y);
  void scale(double s);
  void rotate(double degrees);
  void skew(double degrees); // positive leans right, like italics
  void fade(double a);
  void clip(double x, double y, double r); // round mask in screen space; r = 0 turns it off
  void quad(const V2 p[4], const Ink &c);
  void rect(double x, double y, double w, double h, const Ink &c);
  void frame(double x, double y, double w, double h, double t, const Ink &c); // border drawn inside
  void gradient(double x, double y, double w, double h, const Ink &a, const Ink &b);
  void checks(double x, double y, double w, double h, double cell);
  void disc(double x, double y, double r, const Ink &c, double inner = 0);
  void arc(double x, double y, double r, double inner, double half, double fill, const Ink &on, const Ink &off);
  void line(double x0, double y0, double x1, double y1, double w, const Ink &c);
  void icon(Icon i, double x, double y, double size, double a = 1); // centred
  void map(const V2 p[4], const V2 uv[4]);
  double width(Font f, double size, const std::string &s, const TextStyle &st = {});
  /** Draws on a baseline; returns the width. */
  double text(Font f, double size, double x, double y, const std::string &s, const Ink &c, Align a = LEFT, const TextStyle &st = {});
  double cap(Font f, double size) const;
  /** Baseline that centres capitals on cy. */
  double mid(Font f, double size, double cy) const { return cy + cap(f, size) / 2; }
  /** Wrapped paragraph; returns the y after the last line. */
  double para(Font f, double size, double x, double y, double w, double lead, const std::string &s, const Ink &c, Align a = LEFT);
};
extern Ui gUi;
