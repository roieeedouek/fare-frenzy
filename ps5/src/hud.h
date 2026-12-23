// In-game overlay.
#pragma once
#include "common.h"
struct Hud {
  bool visible = false, trial = false;
  double shown = 0;
  void show(bool on, bool trial = false);
  void pop(const std::string &text, uint32_t color = 0xffffff, bool big = false);
  void flash(const std::string &name); // tricks as they happen, before the landing makes them count
  void stunt(const std::string &name, int combo, const std::string &tip);
  void paid(const std::string &grade, uint32_t color, double total);
  void time(const std::string &t);
  void say(const std::string &who, const std::string &text);
  void counter(const std::string &t);
  void song(const std::string &name);
  void update(double dt);
  void draw();
private:
  struct Line { std::string a, b; uint32_t color = 0xffffff; bool big = false; double t = 1e9; };
  std::vector<Line> pops;
  Line stuntL, paidL, timeL, sayL, countL, songL, airL;
  double lit[7] = {1, 1, 1, 1, 1, 1, 1}; // seconds since each control on the lesson card was last used
  double clockT = 0;
  void drawMap(), drawGauges(), drawLesson();
};
extern Hud gHud;
