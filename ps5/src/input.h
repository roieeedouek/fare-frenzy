// Controllers (and a keyboard, for testing on a PC), merged into one state.
#pragma once
#include "common.h"
#include "game.h"
enum Act { A_LEFT, A_RIGHT, A_UP, A_DOWN, A_DRIFT, A_DASH, A_HOP, A_FRENZY, A_HORN, A_RESET, A_CAMERA, A_MUSIC, A_PAUSE, A_OK, A_BACK, A_COUNT };
struct Input {
  bool quit = false, padLost = false, unfocused = false;
  void init();
  void poll();
  bool hit(Act a);            // one-shot press since the last call
  void press(Act a) { edge[a] = true; }
  void hold(Act a, bool on) { keys[a] = on; } // test hook
  void flush();
  Control drive();
  void rumble(double low, double high, double seconds);
  void light(uint32_t rgb);
  void close();
private:
  bool edge[A_COUNT] = {}, prev[A_COUNT] = {}, keys[A_COUNT] = {};
  double repeat[4] = {};
  double x = 0, throttle = 0, brake = 0;
  bool drift = false;
  uint32_t lit = 1;
};
extern Input gInput;
