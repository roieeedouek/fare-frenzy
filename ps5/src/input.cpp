#include "input.h"
#include "save.h"
#include <SDL.h>
Input gInput;
static SDL_GameController *pad = nullptr;
static uint32_t lastTick = 0;

static void openPad() {
  for (int i = 0; i < SDL_NumJoysticks() && !pad; i++)
    if (SDL_IsGameController(i)) pad = SDL_GameControllerOpen(i);
  if (pad) logf("controller: %s", SDL_GameControllerName(pad));
}
void Input::init() {
  if (SDL_InitSubSystem(SDL_INIT_GAMECONTROLLER)) logf("controllers: %s", SDL_GetError());
  openPad();
}
static int actionOf(SDL_Scancode s, int out[2]) {
  int n = 0;
  auto add = [&](Act a) { out[n++] = a; };
  switch (s) {
    case SDL_SCANCODE_LEFT: case SDL_SCANCODE_A: add(A_LEFT); break;
    case SDL_SCANCODE_RIGHT: case SDL_SCANCODE_D: add(A_RIGHT); break;
    case SDL_SCANCODE_UP: case SDL_SCANCODE_W: add(A_UP); break;
    case SDL_SCANCODE_DOWN: case SDL_SCANCODE_S: add(A_DOWN); break;
    case SDL_SCANCODE_SPACE: add(A_DRIFT); break;
    case SDL_SCANCODE_LSHIFT: case SDL_SCANCODE_RSHIFT: add(A_DASH); break;
    case SDL_SCANCODE_E: case SDL_SCANCODE_J: add(A_HOP); break;
    case SDL_SCANCODE_F: add(A_FRENZY); break;
    case SDL_SCANCODE_H: add(A_HORN); break;
    case SDL_SCANCODE_R: add(A_RESET); break;
    case SDL_SCANCODE_C: add(A_CAMERA); break;
    case SDL_SCANCODE_N: add(A_MUSIC); break;
    case SDL_SCANCODE_RETURN: add(A_OK); break;
    case SDL_SCANCODE_P: add(A_PAUSE); break;
    case SDL_SCANCODE_ESCAPE: add(A_PAUSE); add(A_BACK); break;
    case SDL_SCANCODE_BACKSPACE: add(A_BACK); break;
    default: break;
  }
  return n;
}
void Input::poll() {
  uint32_t now = SDL_GetTicks();
  double dt = std::min(0.1, (now - lastTick) / 1000.0);
  lastTick = now;
  SDL_Event e;
  while (SDL_PollEvent(&e)) {
    if (e.type == SDL_QUIT) quit = true;
    else if (e.type == SDL_WINDOWEVENT && (e.window.event == SDL_WINDOWEVENT_FOCUS_LOST || e.window.event == SDL_WINDOWEVENT_MINIMIZED)) unfocused = true;
    else if (e.type == SDL_CONTROLLERDEVICEADDED) { if (!pad) openPad(); lit = 1; }
    else if (e.type == SDL_CONTROLLERDEVICEREMOVED) {
      if (pad && e.cdevice.which == SDL_JoystickInstanceID(SDL_GameControllerGetJoystick(pad))) {
        SDL_GameControllerClose(pad);
        pad = nullptr;
        padLost = true;
        openPad();
      }
    } else if ((e.type == SDL_KEYDOWN && !e.key.repeat) || e.type == SDL_KEYUP) {
      int a[2], n = actionOf(e.key.keysym.scancode, a);
      for (int i = 0; i < n; i++) {
        keys[a[i]] = e.type == SDL_KEYDOWN;
        if (e.type == SDL_KEYDOWN) edge[a[i]] = true;
      }
    }
  }
  bool b[A_COUNT] = {};
  x = throttle = brake = 0;
  drift = false;
  if (pad) {
    auto btn = [&](SDL_GameControllerButton k) { return SDL_GameControllerGetButton(pad, k) != 0; };
    auto ax = [&](SDL_GameControllerAxis k) { return clampd(SDL_GameControllerGetAxis(pad, k) / 32767.0, -1, 1); };
    double lx = ax(SDL_CONTROLLER_AXIS_LEFTX), ly = ax(SDL_CONTROLLER_AXIS_LEFTY);
    // rescale past the dead zone, with a soft curve for small corrections
    double m = std::fabs(lx) > 0.1 ? (std::fabs(lx) - 0.1) / 0.85 : 0;
    x = sgn(lx) * std::pow(std::min(1., m), 1.35);
    auto trig = [&](SDL_GameControllerAxis k) { double v = ax(k); return v < 0.06 ? 0 : std::min(1., v * 1.05); };
    throttle = trig(SDL_CONTROLLER_AXIS_TRIGGERRIGHT);
    brake = trig(SDL_CONTROLLER_AXIS_TRIGGERLEFT);
    b[A_DRIFT] = drift = btn(SDL_CONTROLLER_BUTTON_X) || btn(SDL_CONTROLLER_BUTTON_RIGHTSHOULDER);
    b[A_HOP] = b[A_OK] = btn(SDL_CONTROLLER_BUTTON_A);
    b[A_DASH] = b[A_BACK] = btn(SDL_CONTROLLER_BUTTON_B);
    b[A_FRENZY] = btn(SDL_CONTROLLER_BUTTON_Y);
    b[A_HORN] = btn(SDL_CONTROLLER_BUTTON_LEFTSTICK);
    b[A_CAMERA] = btn(SDL_CONTROLLER_BUTTON_LEFTSHOULDER);
    b[A_RESET] = btn(SDL_CONTROLLER_BUTTON_TOUCHPAD) || btn(SDL_CONTROLLER_BUTTON_BACK);
    b[A_PAUSE] = btn(SDL_CONTROLLER_BUTTON_START);
    bool up = btn(SDL_CONTROLLER_BUTTON_DPAD_UP), dn = btn(SDL_CONTROLLER_BUTTON_DPAD_DOWN), lf = btn(SDL_CONTROLLER_BUTTON_DPAD_LEFT), rt = btn(SDL_CONTROLLER_BUTTON_DPAD_RIGHT);
    b[A_MUSIC] = up;
    b[A_UP] = up || ly < -0.6;
    b[A_DOWN] = dn || ly > 0.6;
    b[A_LEFT] = lf || lx < -0.6;
    b[A_RIGHT] = rt || lx > 0.6;
    if (x == 0) x = (rt ? 1 : 0) - (lf ? 1 : 0);
  }
  for (int i = 0; i < A_COUNT; i++) {
    if (b[i] && !prev[i]) { edge[i] = true; if (i < 4) repeat[i] = 0.42; }
    // held directions repeat in menus
    if (i < 4 && b[i] && prev[i] && (repeat[i] -= dt) <= 0) { edge[i] = true; repeat[i] = 0.13; }
    prev[i] = b[i];
  }
}
bool Input::hit(Act a) {
  bool v = edge[a];
  edge[a] = false;
  return v;
}
void Input::flush() { std::fill(edge, edge + A_COUNT, false); }
Control Input::drive() {
  Control c;
  c.steer = clampd(x + keys[A_RIGHT] - keys[A_LEFT], -1, 1);
  c.throttle = std::max(throttle, keys[A_UP] ? 1. : 0.);
  c.brake = std::max(brake, keys[A_DOWN] ? 1. : 0.);
  c.drift = drift || keys[A_DRIFT];
  c.dash = hit(A_DASH);
  c.hop = hit(A_HOP);
  return c;
}
void Input::rumble(double lo, double hi, double s) {
  if (pad && gSave.rumble) SDL_GameControllerRumble(pad, (Uint16)(clampd(lo, 0, 1) * 65535), (Uint16)(clampd(hi, 0, 1) * 65535), (Uint32)(s * 1000));
}
void Input::light(uint32_t c) {
  if (c == lit) return;
  lit = c;
  if (pad) SDL_GameControllerSetLED(pad, (Uint8)(c >> 16), (Uint8)(c >> 8), (Uint8)c);
}
void Input::close() {
  if (pad) SDL_GameControllerClose(pad);
  pad = nullptr;
}
