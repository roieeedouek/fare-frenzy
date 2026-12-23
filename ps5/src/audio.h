// All sound: a small software synth for effects plus the four baked songs.
#pragma once
#include "common.h"
struct EngineState { double speed = 0, throttle = 0, skid = 0; bool on = false, air = false, dash = false, water = false; };
struct Audio {
  bool quiet = false; // attract mode: no effects except menus
  bool start();       // opens the device; the game also runs without one
  void stop();
  void crash(double k = 1);
  void smash();
  void thud(double k = 1);
  void splash();
  void dash();
  void hop();
  void whoosh();
  void twang(int n = 0); // a rising twang for each trick in a jump
  void charge(int n = 1);
  void slam();
  void wipeout();
  void coin(int n = 0);
  void cash();
  void fail();
  void fanfare();
  void beep(bool hi);
  void ui(bool ok);
  void horn();
  void honk(double dist);
  void babble(double pitch = 190, int syllables = 5, double mood = 1);
  void engine(const EngineState &s);
  void playTrack(int i); // 0 is the menu song
  std::string nextTrack();
  std::string songName() const;
  void rate(double r);
  void duck(bool on);
  void setVolumes();
  bool toggleMute();
  /** Test hook: mix n stereo frames without a device. */
  void render(float *out, int n);
};
extern Audio gAudio;
