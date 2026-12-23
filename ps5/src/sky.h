// Time of day, and the distant scenery that moves on its own.
#pragma once
#include "common.h"
struct Sky {
  double tod = -1, lit = 0, night = 0;
  void init();
  void setTime(double t);            // 0 noon .. 1 night
  void draw(double time);            // blimp, balloons, boats, gulls, Ferris wheel
};
extern Sky gSky;
