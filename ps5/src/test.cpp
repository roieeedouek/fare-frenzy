#ifdef FF_TEST
#include "test.h"
#include "app.h"
#include "audio.h"
#include "game.h"
#include "hud.h"
#include "input.h"
#include "menus.h"
#include "render.h"
#include "save.h"
#include "sky.h"
#define STB_IMAGE_WRITE_IMPLEMENTATION
#include "../third_party/stb_image_write.h"
void snapCamera();
static void shot(const std::string &path) {
  gApp.draw(1 / 60.0);
  std::vector<uint8_t> px;
  gR.readback(px);
  stbi_flip_vertically_on_write(1);
  stbi_write_png(path.c_str(), gR.outW, gR.outH, 3, px.data(), gR.outW * 3);
  GLenum e = glGetError();
  logf("shot %s: %d draws, %d triangles%s", path.c_str(), gR.statDraws, gR.statTris, e ? fmt(", GL error 0x%x", e).c_str() : "");
}
static const char *ACT[] = {"left", "right", "up", "down", "drift", "dash", "hop", "frenzy", "horn", "reset", "camera", "music", "pause", "ok", "back"};
int runScript(const char *path, const char *out) {
  FILE *f = fopen(path, "r");
  if (!f) return 2;
  char line[200], cmd[40], arg[120];
  int bad = 0;
  while (fgets(line, sizeof line, f)) {
    cmd[0] = arg[0] = 0;
    double a = 0, b = 0, c = 0;
    if (sscanf(line, "%39s %119s", cmd, arg) < 1 || cmd[0] == '#') continue;
    sscanf(line, "%*s %lf %lf %lf", &a, &b, &c);
    std::string k = cmd;
    static int load = 1;
    if (k == "run") {
      for (int i = 0; i < a * 60; i++) {
        gApp.update(1 / 60.0);
        const Taxi &t = gTaxi;
        if (!(std::isfinite(t.pos.x) && std::isfinite(t.pos.y) && std::isfinite(t.pos.z) && std::isfinite(t.yaw) && t.pos.y > -90)) { logf("FAIL: taxi left the world"); return 1; }
      }
    } else if (k == "press") {
      bool ok = false;
      for (int i = 0; i < A_COUNT; i++) if (!strcmp(arg, ACT[i])) { gInput.press((Act)i); ok = true; }
      if (!ok) { logf("unknown button %s", arg); bad++; }
      gApp.update(1 / 60.0);
    } else if (k == "hold" || k == "release") {
      for (int i = 0; i < A_COUNT; i++) if (!strcmp(arg, ACT[i])) gInput.hold((Act)i, k == "hold");
    } else if (k == "shot") shot(std::string(out) + "/" + arg + ".png");
    else if (k == "play") gApp.play((int)a);
    else if (k == "trial") gApp.startTrial((int)a);
    else if (k == "lesson") gApp.startLesson((int)a);
    else if (k == "schoolmenu") gApp.schoolMenu();
    else if (k == "tidy") gMenus.hide(), gHud.show(false);
    else if (k == "demos") { // the instructor pulls off every trick in every cab
      std::string miss;
      for (int d = 0; d < 4; d++) for (int i = 0; i < T_MEDLEY; i++) {
        gTaxi.driver = gSave.driver = d;
        gApp.startLesson(i);
        for (int n = 0; n < 600 && gSchool.showing; n++) gApp.update(1 / 60.0);
        if (!gSchool.shown || gSchool.showing) miss += " " + gTricks[(size_t)i].id + fmt("/%d", d);
      }
      logf("%s: demos%s", miss.empty() ? "ok" : "FAIL", miss.c_str());
      bad += !miss.empty();
    } else if (k == "pupil") { // copy the instructor through the whole school; the last lesson strings five tricks together
      std::fill(gSave.lessons, gSave.lessons + T_COUNT, false);
      double at = 0;
      int key = -1, lesson = -1, medley = 0, n = 0;
      gApp.bot = [&](double dt) {
        Control c2;
        if (gSchool.showing) { c2.hop = true; key = -1; return c2; }
        const bool all = gSchool.k == T_MEDLEY;
        static const int M[] = {T_FRONT, T_ROLL, T_SPIN, T_BACKFLIP, T_SLAM};
        int id = all ? M[medley % 5] : gSchool.k;
        if (id != key || lesson != gSchool.k) { key = id; lesson = gSchool.k; at = all ? 0.5 : 0; if (!all) gSchool.spawn(); }
        const auto &l = gTricks[(size_t)id].demo;
        double end = all ? 2.3 : 0;
        if (!all) for (const Press &q : l) end = std::max({end, q.from + 1, q.to + 0.7});
        c2 = demoAt(l, at, dt);
        if (all && gTaxi.vf > 24) c2.throttle = 0; // the yard is only so long
        if ((at += dt) > end) { key = -1; if (all) medley++; }
        return c2;
      };
      gApp.startLesson(0);
      for (; n < 60 * 240 && gApp.state == App::SchoolS; n++) gApp.update(1 / 60.0);
      gApp.bot = nullptr;
      int done = 0;
      for (bool q : gSave.lessons) done += q;
      logf("%s: pupil passed %d lessons in %d s", done == T_COUNT && gMenus.screen == Menus::School ? "ok" : "FAIL", done, n / 60);
      bad += done != T_COUNT;
    }
    else if (k == "auto") gApp.autopilot = a != 0;
    else if (k == "tod") gApp.fixedTod = a;
    else if (k == "driver") gTaxi.driver = gSave.driver = (int)a;
    else if (k == "go") { // steer to a point on the current trial's platform; a fourth number hops on arrival
      double hop = 0, x = 3200 + gTrials.k * 700 + a;
      sscanf(line, "%*s %*f %*f %*f %lf", &hop);
      bool done = false, jump = false;
      int falls = 0;
      gApp.bot = [&](double) {
        const Taxi &t = gTaxi;
        Control c2;
        double dx = x - t.pos.x, dz = b + (hop > 0 ? 20 : 0) - t.pos.z, d = std::hypot(dx, dz), err = wrapAngle(std::atan2(dx, dz) - t.yaw);
        done = d < 2 || (hop > 0 && t.pos.z > b);
        double want = std::fabs(err) > 0.4 ? 5 : hop > 0 ? c : std::min(c, 4 + d * 0.8);
        c2.steer = clampd(-err * 2.5, -1, 1);
        c2.throttle = t.vf < want;
        c2.brake = t.vf > want + 1;
        if (jump) { c2.hop = true; jump = false; }
        return c2;
      };
      for (int i = 0; i < 1500 && gApp.state == App::TrialS && !done; i++) { gApp.update(1 / 60.0); falls += gTaxi.pos.y < 5; }
      if (hop > 0) {
        jump = true;
        for (int i = 0; i < 15; i++) gApp.update(1 / 60.0);
        if (hop > 1) { gInput.press(A_DASH); }
      }
      gApp.bot = nullptr;
      logf("go %.0f,%.0f: at %.1f,%.1f,%.1f%s", a, b, gTaxi.pos.x - 3200 - gTrials.k * 700, gTaxi.pos.y, gTaxi.pos.z, falls ? " FELL" : "");
    }
    else if (k == "sea") { // drop the cab in all along the coast: it must always get back to the road
      int n = 0, stuck = 0;
      std::vector<V3> spots;
      for (double x = BEACH_EDGE + 10; x < BOUND_X1 - 5; x += 70) spots.push_back({x, 0, QUAY_EDGE + 6}), spots.push_back({x, PI / 2, QUAY_EDGE + 90});
      for (double z = BOUND_Z0 + 10; z < QUAY_EDGE; z += 90) spots.push_back({BEACH_EDGE - 60, -PI / 2, z}), spots.push_back({BOUND_X0 + 1, 0, z});
      spots.push_back({BOUND_X0 + 1, 0, BOUND_Z1 - 1}), spots.push_back({BOUND_X1 - 1, 0, BOUND_Z1 - 1}), spots.push_back({BEACH_EDGE - 5, PI, QUAY_EDGE + 3});
      for (const V3 &s : spots)
        for (int gas = 0; gas < 2; gas++, n++) {
          gInput.hold(A_UP, gas);
          gTaxi.reset(s.x, s.z, s.y, 1);
          double dry = 0;
          for (int i = 0; i < 720 && dry < 1; i++) {
            gApp.update(1 / 60.);
            dry = gTaxi.inWater || gTaxi.pos.y < 0 ? 0 : dry + 1 / 60.;
          }
          gInput.hold(A_UP, true); // and it can drive away from there, once anyone waiting has got in
          V3 p = gTaxi.pos;
          bool again = false, held = false;
          auto moved = [&] { return std::hypot(gTaxi.pos.x - p.x, gTaxi.pos.z - p.z); };
          int i = 0;
          for (; i < 120 || (i < 360 && moved() < 5); i++) gApp.update(1 / 60.), again |= gTaxi.inWater, held |= gTaxi.locked;
          double car = 1e9;
          for (const Car &q : gTraffic.cars) car = std::min(car, std::hypot(q.x - gTaxi.pos.x, q.z - gTaxi.pos.z));
          if (i > 120) logf("slow start at %.0f,%.0f: %.1f s, %s, nearest car %.1f m", p.x, p.z, i / 60., held ? "boarding" : "not boarding", car);
          gInput.hold(A_UP, false);
          if (dry < 1 || again || moved() < 5) stuck++, logf("stuck: %.0f,%.0f gas %d, dry %.1f s, again %d, from %.0f,%.0f to %.0f,%.0f, speed %.0f", s.x, s.z, gas, dry, again, p.x, p.z, gTaxi.pos.x, gTaxi.pos.z, gTaxi.speed);
        }
      logf("%s: sea, %d splashes, %d stuck", stuck ? "FAIL" : "ok", n, stuck);
      bad += stuck > 0;
    }
    else if (k == "cam") gApp.camMode = (int)a;
    else if (k == "quality") { gSave.quality = (int)a; gApp.applyQuality(); }
    else if (k == "load") load = (int)a; // draw every timed frame this many times, to find the margin
    else if (k == "msaa") { gR.msaa = (int)a; gR.setSize(gR.w, gR.h); }
    else if (k == "meter") gSession.meter = a;
    else if (k == "clock") gSession.clock = a;
    else if (k == "place") { gTaxi.reset(a, b, c * PI / 180); snapCamera(); }
    else if (k == "speed") { gTaxi.vel.x = gTaxi.fx() * a; gTaxi.vel.z = gTaxi.fz() * a; }
    else if (k == "stat") {
      const Session &S = gSession;
      logf("t=%.1f clock=%.1f cash=%.0f fares=%d lost=%d combo=%d cars=%d state=%d phase=%d speed=%.1f pos=%.1f,%.1f,%.1f trial=%.1f/%d", S.elapsed, S.clock, S.cash, S.fares, S.stats.lost, S.bestCombo, (int)gTraffic.cars.size(), (int)gApp.state, (int)S.phase, gTaxi.speed, gTaxi.pos.x, gTaxi.pos.y, gTaxi.pos.z, gTrials.progress, gTrials.ok);
    } else if (k == "expect") {
      double v = 0;
      char what[40] = {};
      sscanf(line, "%*s %*s %39s", what);
      v = atof(what);
      bool ok = false;
      if (!strcmp(arg, "fares")) ok = gSession.fares >= v;
      else if (!strcmp(arg, "won")) ok = gTrials.over && gTrials.ok;
      else if (!strcmp(arg, "screen")) ok = !strcmp(what, "over") ? gMenus.screen == Menus::Over : gMenus.screen == Menus::Pause;
      logf("%s: %s", ok ? "ok" : "FAIL", strtok(line, "\n"));
      bad += !ok;
    } else if (k == "icon") {
      gMenus.hide();
      gHud.show(false);
      gApp.camMode = 0;
      gR.cam.pos = gTaxi.pos + V3{-gTaxi.fz() * 3.6 + gTaxi.fx() * 5.2, 1.5, gTaxi.fx() * 3.6 + gTaxi.fz() * 5.2};
      gR.cam.at = gTaxi.pos + V3{gTaxi.fx() * 0.5, 2.0, gTaxi.fz() * 0.5};
      gR.cam.fov = 56;
      gR.cam.roll = -0.06;
      gR.cam.aspect = (double)gR.outW / gR.outH;
      shot(std::string(out) + "/icon.png");
    } else if (k == "wav") {
      std::vector<float> s((size_t)(a * 48000) * 2);
      gAudio.render(s.data(), (int)s.size() / 2);
      std::string p = std::string(out) + "/audio.f32";
      if (FILE *o = fopen(p.c_str(), "ab")) { fwrite(s.data(), 4, s.size(), o); fclose(o); }
    } else if (k == "drive") { // real frames on the real screen, timed
      const double hz = (double)SDL_GetPerformanceFrequency();
      uint64_t t0 = SDL_GetPerformanceCounter(), last = t0;
      double worst = 0;
      int n = 0, late = 0;
      for (; (double)(last - t0) / hz < a; n++) {
        uint64_t now = SDL_GetPerformanceCounter();
        double dt = (double)(now - last) / hz;
        last = now;
        for (int i = 1; i < load; i++) gR.draw();
        gApp.frame(n ? dt : 1 / 60.0);
        SDL_GL_SwapWindow(SDL_GL_GetCurrentWindow());
        worst = std::max(worst, dt * 1000);
        late += dt > 0.02;
      }
      logf("drive: %d frames in %.1f s, worst %.1f ms, %d over 20 ms, %d draws, %d triangles, %d lines", n, (double)(last - t0) / hz, worst, late, gR.statDraws, gR.statTris, gR.h);
    } else if (k == "bench") {
      uint64_t t0 = SDL_GetPerformanceCounter();
      for (int i = 0; i < a; i++) gApp.update(1 / 60.0);
      logf("update: %.3f ms a frame", (double)(SDL_GetPerformanceCounter() - t0) * 1000 / (double)SDL_GetPerformanceFrequency() / a);
    } else { logf("unknown command %s", cmd); bad++; }
  }
  fclose(f);
  return bad ? 1 : 0;
}
#endif
