#define GL_NO_REDIRECT
#include "gl.h"
#include "common.h"
#define X(n) decltype(&gl##n) p_gl##n = nullptr;
GL_LIST(X)
#undef X
bool glLoad() {
  bool ok = true;
#define X(n) \
  p_gl##n = (decltype(p_gl##n))SDL_GL_GetProcAddress("gl" #n); \
  if (!p_gl##n) { logf("missing gl" #n); ok = false; }
  GL_LIST(X)
#undef X
  return ok;
}
