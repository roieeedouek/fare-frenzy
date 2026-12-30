// Screen flow, camera and the main loop's work.
#pragma once
#include "common.h"
#include "game.h"
struct App {
  enum State { TitleS, DriverS, PlayS, TrialsS, TrialS, SchoolS, PauseS, OverS } state = TitleS;
  int pendingMode = 0, camMode = 0;
  bool wantQuit = false, autopilot = false, helpFromPause = false;
  double fixedTod = -1, time = 0, fps = 60;
  std::function<Control(double)> bot; // tests can take the wheel
  bool init(int w, int h);
  void frame(double dt);     // simulate and draw one frame
  void update(double dt);
  void draw(double dt);
  // menu actions
  void toTitle();
  void pickMode(int m);
  void previewDriver(int d);
  void confirmDriver() { play(pendingMode); }
  void play(int mode);
  void trialsMenu();
  void startTrial(int k);
  void schoolMenu();
  void startLesson(int k);
  bool live() const { return state == PlayS || state == TrialS || state == SchoolS; } // somebody is at the wheel
  void pauseMenu();
  void resume();
  void restart() { if (again) again(); }
  void help(bool fromPause);
  void closeHelp();
  void applyQuality();
  static const char *qualityName();
private:
  std::function<void()> again;
  State resumeTo = PlayS;
  V3 wasPos;
  double wasYaw = 0;
  double acc = 0, countT = 0, tod = -1, shake = 0, puff = 0, trialView = -1, slow = 0, airCam = 0, rumbleT = 0;
  int autoStep = 0;
  bool atSchool = false, bookDirty = false;
  struct { double yaw = 0, y = 0, dist = 7, slope = 0, fov = 62; V3 p, l; } cam;
  struct { int k = 0, n = -1; double t = 0; V3 at; bool cut = false; } shot;
  struct { double x = 0, y = 0, z = 0, t = 0; } geyser;
  double arrowYaw = 0;
  bool camSnap = true;
  void startAt();
  void beginRun();
  void rescue();
  void seaWatch(double dt);
  double wetT = 0; // seconds in the sea
  void breakProps();
  void breakProp(struct Prop &p, double vx, double vz);
  void openPier(int k);
  void splat(double size, uint32_t color);
  void didTrick(const struct Event &e);
  void saveBook();
  void trail(double dt);
  void contact();
  void dayTime(double dt);
  void moveCamera(double dt);
  double cinematic(double dt);
  void lights();
  friend void onEvent(const struct Event &);
  friend void snapCamera();
  friend void onShiftOver();
  friend void onTrialOver();
  friend void onLessonOver(int);
};
extern App gApp;
