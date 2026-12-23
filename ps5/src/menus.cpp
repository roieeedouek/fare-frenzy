#include "menus.h"
#include "app.h"
#include "audio.h"
#include "game.h"
#include "hud.h"
#include "input.h"
#include "save.h"
#include "ui.h"
Menus gMenus;
static const char *BARS[4] = {"Speed", "Accel", "Grip", "Muscle"};

void Menus::show(Screen s, double h) {
  gInput.flush(); // the button that opened this screen must not also act on it
  bool same = s == screen;
  screen = s;
  hold = h;
  if (!same) { sel = 0; t = 0; }
  moved = 1;
  build();
  sel = std::min(sel, std::max(0, (int)items.size() - 1));
}
void Menus::build() {
  items.clear();
  back = nullptr;
  App *a = &gApp;
  auto add = [&](const std::string &l, std::function<void()> go, const std::string &note = "", std::function<void(int)> adj = nullptr) { items.push_back({l, note, std::move(go), std::move(adj)}); };
  switch (screen) {
    case None: break;
    case Title:
      for (int i = 0; i < 5; i++) {
        std::string n = MODES[i].blurb;
        if (i < 4 && !gSave.scores[i].empty()) n += " Best: " + money(gSave.scores[i][0].cash) + ".";
        add(MODES[i].name, [a, i] { a->pickMode(i); }, n);
      }
      add("Stunt school", [a] { a->schoolMenu(); }, "Fifteen tricks, one lesson each. Watch, then do.");
      add("Stunt pier", [a] { a->trialsMenu(); }, "Six trials. Pins, balloons, big air.");
      add("Controls and options", [a] { a->help(false); }, "Learn the moves before the moves learn you.");
      add("Quit game", [a] { a->wantQuit = true; }, "Back to the console.");
      break;
    case DriverPick:
      for (size_t i = 0; i < gDrivers.size(); i++) add(gDrivers[i].name, [a] { a->confirmDriver(); });
      back = [a] { a->toTitle(); };
      break;
    case TrialPick:
      for (int i = 0; i < 6; i++) add(TRIALS[i].name, [a, i] { a->startTrial(i); }, fmt("%s in %d s", TRIALS[i].goal, (int)TRIALS[i].time));
      back = [a] { a->toTitle(); };
      break;
    case School:
      for (int i = 0; i < T_COUNT; i++) add(gTricks[(size_t)i].name, [a, i] { a->startLesson(i); }, gTricks[(size_t)i].how);
      back = [a] { a->toTitle(); };
      break;
    case Help: {
      auto vol = [](double &v) { return [&v](int d) { v = clampd(std::round(v * 10 + d) / 10, 0, 1); gAudio.setVolumes(); gSave.store(); }; };
      auto cycle = [a](int d) { gSave.quality = (gSave.quality + d + 4) % 4; gSave.store(); a->applyQuality(); };
      auto buzz = [](int) { gSave.rumble = !gSave.rumble; gSave.store(); gInput.rumble(0.6, 0.6, 0.2); };
      add("Music", nullptr, "", vol(gSave.music));
      add("Effects", nullptr, "", vol(gSave.sfx));
      add("Vibration", [buzz] { buzz(1); }, "", buzz);
      add("Graphics", [cycle] { cycle(1); }, "", cycle);
      back = [a] { a->closeHelp(); };
      add("Back", back);
      break;
    }
    case Pause: {
      bool tr = gHud.trial;
      add("Resume", [a] { a->resume(); });
      add("Restart", [a] { a->restart(); });
      add("Controls and options", [a] { a->help(true); });
      if (gSchool.running) add("All lessons", [a] { a->schoolMenu(); });
      else if (tr) add("All trials", [a] { a->trialsMenu(); });
      else add("Quit to title", [a] { a->toTitle(); });
      back = [a] { a->resume(); };
      break;
    }
    case Over:
      add("Go again", [a] { a->restart(); });
      add("Title", [a] { a->toTitle(); });
      back = [a] { a->toTitle(); };
      break;
    case TrialOver: {
      int k = gTrials.k;
      if (gTrials.ok && k < 5) add(std::string("Next: ") + TRIALS[k + 1].name, [a, k] { a->startTrial(k + 1); });
      add("Try again", [a, k] { a->startTrial(k); });
      add("All trials", [a] { a->trialsMenu(); });
      back = [a] { a->trialsMenu(); };
      break;
    }
  }
}
void Menus::update(double dt) {
  if (!open()) return;
  t += dt;
  moved = std::min(1., moved + dt * 9);
  if ((hold -= dt) > 0) return gInput.flush();
  int dy = gInput.hit(A_DOWN) - gInput.hit(A_UP), dx = gInput.hit(A_RIGHT) - gInput.hit(A_LEFT);
  int n = (int)items.size();
  auto select = [&](int d) {
    sel = (sel + d + n) % n;
    moved = 0;
    gAudio.ui(false);
    if (screen == DriverPick) gApp.previewDriver(sel);
  };
  if (screen == School && dy) dy *= 2; // two columns
  if (dx && items[sel].adjust) {
    items[sel].adjust(dx);
    gAudio.ui(false);
  } else if (dx || dy) select(dy ? dy : dx);
  if (gInput.hit(A_OK)) {
    gAudio.ui(true);
    auto go = items[sel].go; // copied: the action may rebuild this list
    if (go) go();
  } else if (gInput.hit(A_BACK) && back) {
    gAudio.ui(false);
    auto go = back;
    go();
  }
}
/** Slanted plates, one per item. */
void Menus::list(double x, double y, double s, double gap, double minw) {
  double h = s * 1.75;
  for (size_t i = 0; i < items.size(); i++, y += h + gap) {
    bool on = (int)i == sel;
    double w = std::max(minw, gUi.width(DISPLAY, s, items[i].label) + s * 1.9), dx = on ? 18 * smooth01(moved) : 0;
    gUi.push();
    gUi.move(x + dx, y + h / 2);
    gUi.skew(9);
    if (on) gUi.rect(-5, -h / 2 - 5, w + 10, h + 10, INK);
    gUi.rect(0, -h / 2, w, h, on ? YELLOW : INK);
    if (on && screen != Title) gUi.rect(0, -h / 2, w, h, RED);
    gUi.text(DISPLAY, s, s * 0.85, gUi.mid(DISPLAY, s, 0), items[i].label, on && screen == Title ? INK : WHITE);
    gUi.pop();
  }
}
static void strip() {
  gUi.checks(0, 1040, 1920, 40, 20);
  gUi.rect(0, 1035, 1920, 5, INK);
}
static void prompts(bool back, const char *ok = "Select") {
  double x = 1920 - 60, y = 990;
  auto one = [&](Icon i, const char *t) {
    double w = gUi.width(HEAVY, 32, t);
    gUi.text(HEAVY, 32, x - w, gUi.mid(HEAVY, 32, y), t, WHITE, LEFT, {0.09});
    gUi.icon(i, x - w - 30, y, 42);
    x -= w + 84;
  };
  if (back) one(I_CIRCLE, "Back");
  one(I_CROSS, ok);
}
/** Yellow panel with a slanted edge at `cut` of the way across. */
static void sheet(double cut, const std::string &title) {
  const double c = 0.98481, s = 0.17365, L = 1920 * c + 1080 * s;
  auto edge = [&](double y) { return 960 + ((cut - 0.5) * L - (y - 540) * s) / c; };
  V2 e[4] = {{0, 0}, {edge(0) + 10, 0}, {edge(1080) + 10, 1080}, {0, 1080}}, p[4] = {{0, 0}, {edge(0), 0}, {edge(1080), 1080}, {0, 1080}};
  gUi.quad(e, INK);
  gUi.quad(p, YELLOW);
  gUi.push();
  gUi.move(64, 132);
  gUi.skew(6);
  gUi.text(DISPLAY, 74, 0, 0, title, INK);
  gUi.pop();
}
void Menus::draw() {
  if (!open()) return;
  if (screen == Title) {
    gUi.push();
    gUi.move(74, 190);
    gUi.rotate(-4);
    gUi.skew(9);
    gUi.text(DISPLAY, 158, 0, 0, "Fare", YELLOW, LEFT, {0.066});
    gUi.text(DISPLAY, 158, 80, 138, "Frenzy", WHITE, LEFT, {0.066});
    gUi.pop();
    list(78, 416, 30, 9);
    gUi.para(HEAVY, 34, 1860, 915, 1100, 40, items[sel].note, WHITE, RIGHT);
    strip();
    prompts(false);
    return;
  }
  if (screen == DriverPick) {
    const Driver &d = gDrivers[gSave.driver];
    sheet(0.42, d.name);
    double y = gUi.para(BODY, 32, 66, 200, 700, 40, d.car + ". " + d.line, INK) + 24;
    for (int i = 0; i < 4; i++, y += 46) {
      gUi.text(HEAVY, 32, 66, gUi.mid(HEAVY, 32, y), BARS[i], INK);
      gUi.rect(230, y - 15, 430, 30, INK);
      gUi.rect(234, y - 11, 422, 22, 0xfff0b8);
      gUi.gradient(234, y - 11, 422 * d.bars[i] / 5.0, 22, RED, 0xff7a1d);
    }
    y += 20;
    double x = 70;
    for (size_t i = 0; i < items.size(); i++) {
      bool on = (int)i == gSave.driver;
      double w = gUi.width(DISPLAY, 26, items[i].label) + 44;
      if (x + w > 760) { x = 70; y += 74; }
      gUi.push();
      gUi.move(x, y + 28);
      gUi.skew(9);
      gUi.rect(-4, -32, w + 8, 64, INK);
      gUi.rect(0, -28, w, 56, on ? RED : WHITE);
      gUi.text(DISPLAY, 26, w / 2, gUi.mid(DISPLAY, 26, 0), items[i].label, on ? WHITE : INK, CENTER);
      gUi.pop();
      x += w + 18;
    }
    gUi.icon(I_DPAD, 92, y + 122, 48);
    gUi.text(HEAVY, 32, 126, gUi.mid(HEAVY, 32, y + 122), "Choose a driver", INK);
    strip();
    prompts(true, "Hit the road");
    return;
  }
  if (screen == TrialPick) {
    sheet(0.48, "Stunt pier");
    double y = 186;
    for (size_t i = 0; i < items.size(); i++, y += 130) {
      bool on = (int)i == sel;
      gUi.rect(62, y, 760, 114, INK);
      if (!on) gUi.rect(67, y + 5, 750, 104, WHITE);
      gUi.text(DISPLAY, 34, 90, y + 50, items[i].label, on ? YELLOW : INK);
      gUi.text(BODY, 28, 90, y + 88, items[i].note, on ? WHITE : INK);
      if (gSave.trials[i] >= 0) {
        gUi.text(DISPLAY, 24, 796, y + 48, "Cleared", on ? GREEN : 0x1f9d46, RIGHT);
        gUi.text(BODY, 26, 796, y + 84, fmt("%.1f s left", gSave.trials[i]), on ? WHITE : INK, RIGHT);
      }
    }
    strip();
    prompts(true, "Start");
    return;
  }
  if (screen == School) {
    int n = 0;
    for (bool b : gSave.lessons) n += b;
    sheet(0.6, "Stunt school");
    gUi.text(BODY, 31, 66, 186, n == T_COUNT ? std::string("You graduated. Class dismissed.") : fmt("%d of %d lessons learned. The number is how often you pulled it off.", n, T_COUNT), INK);
    for (int i = 0; i < T_COUNT; i++) {
      const bool on = i == sel, done = gSave.lessons[i];
      double x = 62 + (i % 2) * 482, y = 216 + (i / 2) * 79, w = 468, h = 69;
      gUi.rect(x, y, w, h, INK);
      if (!on) gUi.rect(x + 5, y + 5, w - 10, h - 10, done ? 0xd9f7cf : WHITE);
      gUi.text(DISPLAY, 29, x + 22, gUi.mid(DISPLAY, 29, y + h / 2), items[(size_t)i].label, on ? YELLOW : INK);
      double rx = x + w - 22;
      if (gSave.tricks[i]) rx -= gUi.text(HEAVY, 30, rx, gUi.mid(HEAVY, 30, y + h / 2), fmt("x%d", gSave.tricks[i]), on ? WHITE : INK, RIGHT) + 16;
      if (done) { // a tick
        Ink c = on ? GREEN : 0x1f9d46;
        gUi.line(rx - 26, y + 36, rx - 16, y + 46, 7, c);
        gUi.line(rx - 16, y + 46, rx, y + 23, 7, c);
      }
    }
    gUi.para(HEAVY, 34, 66, 890, 960, 41, items[(size_t)sel].note, INK);
    strip();
    prompts(true, "Start");
    return;
  }
  if (screen == Help) {
    sheet(0.62, "Controls");
    static const struct { Icon a, b; const char *t; } K[] = {
      {I_R2, I_L2, "Accelerate, brake and reverse"}, {I_SQUARE, I_R1, "Drift. In the air it does tricks"}, {I_CIRCLE, I_CIRCLE, "Dash. Recharges fast"}, {I_CROSS, I_CROSS, "Hop. Clear a car, dodge a bus"},
      {I_TRIANGLE, I_TRIANGLE, "Frenzy mode when the meter is full"}, {I_L1, I_L1, "Change camera"}, {I_L3, I_L3, "Horn"}, {I_TOUCH, I_TOUCH, "Back to the road"}, {I_DPAD, I_DPAD, "Up: next song"}, {I_OPTIONS, I_OPTIONS, "Pause"}};
    for (int i = 0; i < 10; i++) {
      double x = 66 + (i % 2) * 540, y = 200 + (i / 2) * 58, tx = x + 58;
      gUi.icon(K[i].a, x + 22, y, 46);
      if (K[i].b != K[i].a) { gUi.icon(K[i].b, x + 74, y, 46); tx += 52; }
      gUi.text(BODY, 29, tx, gUi.mid(BODY, 29, y), K[i].t, INK);
    }
    gUi.para(BODY, 28, 66, 508, 1060, 35, "Stop inside a passenger's ring to pick them up, then stop in the green zone. Ring colours run red, orange, yellow, green from short trip to epic. Chain stunts without crashing to multiply tips. Drift is also the trick button: the stunt school teaches all fifteen moves.", INK);
    double y = 632;
    for (size_t i = 0; i < items.size(); i++, y += 72) {
      bool on = (int)i == sel;
      double w = i == 4 ? 190 : 760;
      gUi.push();
      gUi.move(70, y + 30);
      gUi.skew(9);
      gUi.rect(-4, -34, w + 8, 68, INK);
      gUi.rect(0, -30, w, 60, on ? RED : WHITE);
      Ink c = on ? WHITE : INK;
      double ty = gUi.mid(DISPLAY, 28, 0);
      gUi.text(DISPLAY, 28, 24, ty, items[i].label, c);
      if (i < 2) {
        double v = i ? gSave.sfx : gSave.music;
        for (int k = 0; k < 10; k++) gUi.rect(330 + k * 40, -16, 32, 32, k < std::lround(v * 10) ? Ink(on ? YELLOW : INK) : Ink(INK, 0.2));
      } else if (i == 2) gUi.text(DISPLAY, 28, w - 30, ty, gSave.rumble ? "On" : "Off", c, RIGHT);
      else if (i == 3) gUi.text(DISPLAY, 28, w - 30, ty, App::qualityName(), c, RIGHT);
      gUi.pop();
    }
    strip();
    prompts(true, "Change");
    return;
  }
  if (screen == Pause) {
    gUi.rect(0, 0, 1920, 1080, {INK, 0.25});
    sheet(0.4, "Paused");
    list(74, 210, 36, 16);
    strip();
    prompts(true);
    return;
  }
  if (screen == Over) {
    const Session &S = gSession;
    sheet(0.47, S.rank == 1 && S.cash > 0 ? "New record!" : "Shift over");
    gUi.text(DISPLAY, 104, 62, 268, money(S.cash), INK, LEFT, {0, INK, true});
    const std::pair<const char *, std::string> rows[] = {{"Fares delivered", fmt("%d", S.fares)}, {"Lightning drop-offs", fmt("%d", S.stats.light)}, {"Best fare", money(S.bestFare)}, {"Best combo", fmt("x%d", S.bestCombo)}, {"Tricks", fmt("%d", S.flips)}, {"Longest jump", fmt("%d m", (int)std::lround(S.bestAir))}, {"Close shaves", fmt("%d", S.stats.near)}, {"Fares lost", fmt("%d", S.stats.lost)}};
    double y = 336;
    for (auto &r : rows) {
      gUi.text(HEAVY, 33, 66, y, r.first, INK);
      gUi.text(HEAVY, 33, 760, y, r.second, INK, RIGHT);
      gUi.rect(66, y + 11, 694, 2, {INK, 0.25});
      y += 44;
    }
    const auto &l = gSave.scores[S.mode];
    if (l.size() > 1) {
      std::string t = "Top shifts: ";
      for (size_t i = 0; i < l.size(); i++) t += (i ? ", " : "") + l[i].driver + " " + money(l[i].cash);
      y = gUi.para(BODY, 28, 66, y + 14, 700, 35, t, INK);
    }
    list(74, std::max(y + 6, 740.), 32, 14);
    // the licence
    const Licence &c = licenceFor(S.cash);
    double k = clampd((t - 0.15) / 0.5, 0, 1), e = 1 - std::pow(1 - k, 3) + sin(k * PI) * 0.06, w = 660, h = w / 1.58;
    gUi.push();
    gUi.move(1440, 500);
    gUi.rotate(lerp(28, 5, e));
    gUi.scale(lerp(2.2, 1, e));
    gUi.fade(std::min(1., k * 3));
    gUi.move(-w / 2, -h / 2);
    gUi.rect(-7, -7, w + 14, h + 14, INK);
    gUi.rect(0, 0, w, h, PAPER);
    gUi.rect(0, 0, w, 74, INK);
    gUi.text(DISPLAY, 35, 30, gUi.mid(DISPLAY, 35, 36), "Fare Frenzy cab licence", YELLOW);
    double q = strlen(c.cls) > 1 ? 122 : 270;
    gUi.text(DISPLAY, q, w - 34, h - 44, c.cls, c.color, RIGHT, {0.032});
    const Driver &d = gTaxi.stats();
    double ly = h - (strlen(c.cls) > 1 ? 240 : 150);
    gUi.text(BODY, 24, 32, ly, "Driver", {INK, 0.65});
    gUi.text(HEAVY, 34, 32, ly + 34, d.name, INK);
    gUi.text(BODY, 24, 32, ly + 72, "Cab", {INK, 0.65});
    gUi.text(HEAVY, 34, 32, ly + 106, d.car, INK);
    gUi.pop();
    strip();
    prompts(true);
    return;
  }
  // TrialOver
  const Trials &T = gTrials;
  sheet(0.4, T.ok ? "Cleared!" : "Out of time");
  gUi.para(BODY, 36, 66, 210, 640, 44, T.ok ? fmt("%.1f seconds to spare.%s", T.clock, T.record ? " Personal best." : "") : std::string(TRIALS[T.k].tip), INK);
  list(74, 320, 36, 16);
  strip();
  prompts(true);
}
