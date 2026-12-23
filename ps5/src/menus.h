// Every screen that is not driving.
#pragma once
#include "common.h"
struct Menus {
  enum Screen { None, Title, DriverPick, TrialPick, School, Help, Pause, Over, TrialOver } screen = None;
  int sel = 0;
  bool open() const { return screen != None; }
  void show(Screen s, double hold = 0);
  void hide() { screen = None; }
  void update(double dt);
  void draw();
private:
  struct Item { std::string label, note; std::function<void()> go; std::function<void(int)> adjust; };
  std::vector<Item> items;
  std::function<void()> back;
  double hold = 0, t = 0, moved = 1;
  void build();
  void list(double x, double y, double size, double gap, double minw = 0);
};
extern Menus gMenus;
