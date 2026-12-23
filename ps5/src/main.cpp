#include "app.h"
#include "audio.h"
#include "game.h"
#include "gl.h"
#include "input.h"
#include "menus.h"
#include "pack.h"
#include "save.h"
#include <unistd.h>
#ifdef FF_TEST
#include "test.h"
#endif

#ifdef __PROSPERO__
struct Notice { char head[45]; char text[3075]; };
extern "C" {
int sceKernelSendNotificationRequest(int, Notice *, size_t, int);
int sceSystemServiceHideSplashScreen(void);
int sceSystemServiceLoadExec(const char *, const char **);
}
/** A failed start would otherwise just drop back to the launcher without a word. */
static void tell(const char *s) {
  static Notice n;
  snprintf(n.text, sizeof n.text, "Fare Frenzy: %s", s);
  sceKernelSendNotificationRequest(0, &n, sizeof n, 0);
}
#else
static void tell(const char *) {}
#endif
/**
 * On the console, returning from main() would drop back into the stock app we were loaded over and
 * crash, and a plain exit() leaves the title hanging. This is how titles hand control back.
 */
static void leave(int code) {
  logf("leaving with %d", code);
#ifdef __PROSPERO__
  fflush(nullptr);
  sceSystemServiceLoadExec("exit", nullptr);
  sleep(5);
  _exit(code);
#endif
}
static int fail(const char *what, const char *why) {
  logf("%s: %s", what, why);
  tell(fmt("%s: %s", what, why).c_str());
  SDL_Quit();
  leave(1);
  return 1;
}
/** Find the game folder, whether we came from the launcher or were sent as a bare ELF. */
static std::string gHome; // absolute: newer firmware refuses some relative paths
static bool findHome(const char *exe) {
  std::vector<std::string> tries = {".", "app", "ps5/app", "/data/homebrew/PPSA96284", "/user/data/homebrew/PPSA96284"};
  if (const char *h = getenv("HOME")) tries.insert(tries.begin(), h); // title/start.c sets this to our folder
  if (const char *slash = exe ? strrchr(exe, '/') : nullptr) tries.insert(tries.begin(), std::string(exe, slash));
  for (int i = 0; i < 8; i++) tries.push_back(fmt("/mnt/usb%d/homebrew/PPSA96284", i));
  for (int i = 0; i < 2; i++) tries.push_back(fmt("/mnt/ext%d/homebrew/PPSA96284", i));
  for (auto &t : tries)
    if (access((t + "/assets.bin").c_str(), R_OK) == 0) {
      gHome = t + "/";
      if (chdir(t.c_str()) == 0 && t[0] != '/') gHome = "";
      return true;
    }
  return false;
}

int main(int argc, char **argv) {
  bool home = findHome(argc > 0 ? argv[0] : nullptr);
  gLogFile = fopen((gHome + "farefrenzy.log").c_str(), "w");
  if (!home) return fail("Cannot start", "assets.bin is missing. Copy the whole PPSA96284 folder");
#ifdef __PROSPERO__
  // Mesa is loaded by name from the game folder
  sceSystemServiceHideSplashScreen();
  setenv("LD_LIBRARY_PATH", gHome.c_str(), 0);
  setvbuf(stdout, nullptr, _IONBF, 0);
  logf("home %s, libraries %s", gHome.c_str(), getenv("LD_LIBRARY_PATH"));
#endif
  SDL_SetHint(SDL_HINT_JOYSTICK_ALLOW_BACKGROUND_EVENTS, "1");
  if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_TIMER)) return fail("Cannot open the display", SDL_GetError());
#ifdef __PROSPERO__
  Uint32 flags = SDL_WINDOW_OPENGL | SDL_WINDOW_FULLSCREEN_DESKTOP;
  int ww = 3840, wh = 2160;
#else
  Uint32 flags = SDL_WINDOW_OPENGL;
  int ww = 1280, wh = 720;
  if (const char *size = getenv("FF_SIZE")) sscanf(size, "%dx%d", &ww, &wh);
#endif
  logf("display ready: %s", SDL_GetCurrentVideoDriver());
  SDL_Window *win = nullptr;
  SDL_GLContext ctx = nullptr;
  // AMD chips have no true 24-bit depth format, so accept whatever the driver offers
  for (int depth : {24, 16, 0}) {
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_CORE);
    SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER, 1);
    SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE, depth);
    win = SDL_CreateWindow("Fare Frenzy", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED, ww, wh, flags);
    ctx = win ? SDL_GL_CreateContext(win) : nullptr;
    if (ctx) break;
    logf("no OpenGL window with %d-bit depth: %s", depth, SDL_GetError());
    if (win) SDL_DestroyWindow(win);
    win = nullptr;
  }
  if (!ctx) return fail("Cannot start OpenGL", SDL_GetError());
  logf("OpenGL context ready");
  if (!glLoad()) return fail("Cannot start", "OpenGL 3.3 is not available");
  SDL_GL_SetSwapInterval(1);
  SDL_ShowCursor(SDL_DISABLE);
  SDL_GL_GetDrawableSize(win, &ww, &wh);
  // a yellow screen while the city loads
  glViewport(0, 0, ww, wh);
  glClearColor(1, 0.77f, 0, 1);
  glClear(GL_COLOR_BUFFER_BIT);
  SDL_GL_SwapWindow(win);

  uint64_t t0 = SDL_GetPerformanceCounter();
  if (!gPack.open(gHome + "assets.bin")) return fail("Cannot start", "assets.bin is damaged");
  gRng = Rng((uint32_t)t0);
#ifdef FF_TEST
  // a script to play: named on the command line, or test.txt next to a test build on the console
  std::string script = argc > 1 ? argv[1] : gHome + "test.txt";
  bool scripted = argc > 1 || access(script.c_str(), R_OK) == 0;
#ifdef __PROSPERO__
  argc = 1; // the title's own arguments are no script
  script = gHome + "test.txt";
  scripted = access(script.c_str(), R_OK) == 0;
#endif
  if (scripted) gRng = Rng(7);
  else
#endif
    gSave.load(gHome + "farefrenzy.sav");
  gInput.init();
  gAudio.start();
  if (!gApp.init(ww, wh)) return fail("Cannot start", "the graphics driver rejected the game's shaders. See farefrenzy.log");
  const double hz = (double)SDL_GetPerformanceFrequency();
  logf("ready in %.1f s, %dx%d", (double)(SDL_GetPerformanceCounter() - t0) / hz, ww, wh);
#ifdef FF_TEST
  if (scripted) {
    int r = runScript(script.c_str(), argc > 2 ? argv[2] : gHome.empty() ? "." : gHome.c_str());
    logf("script finished: %d", r);
    gAudio.stop();
    SDL_Quit();
    leave(r);
    return r;
  }
#endif
  uint64_t last = SDL_GetPerformanceCounter();
  while (!gApp.wantQuit) {
    uint64_t now = SDL_GetPerformanceCounter();
    gApp.frame((double)(now - last) / hz);
    last = now;
    SDL_GL_SwapWindow(win);
  }
  gSave.store();
  gInput.rumble(0, 0, 0);
  gAudio.stop();
  gInput.close();
  SDL_GL_DeleteContext(ctx);
  SDL_DestroyWindow(win);
  SDL_Quit();
  leave(0);
  return 0;
}
