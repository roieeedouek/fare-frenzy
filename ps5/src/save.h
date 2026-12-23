// Settings and records, kept in a small text file next to the game.
#pragma once
#include "common.h"
struct Score { double cash; int fares; std::string driver; };
struct Save {
  int quality = 0, driver = 0, track = 0;
  bool muted = false, rumble = true;
  double music = 0.7, sfx = 1;
  std::vector<Score> scores[5];
  double trials[6] = {-1, -1, -1, -1, -1, -1}; // seconds left, or -1
  bool lessons[16] = {}; // stunt school, in the order of the trick book
  int tricks[16] = {};   // how often each trick has been pulled off
  std::string path;
  void load(const std::string &path);
  void store() const;
  /** Adds a result, keeps the best five and returns its rank (1 = best). */
  int add(int mode, const Score &s);
};
extern Save gSave;
