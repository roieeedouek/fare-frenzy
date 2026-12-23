#ifdef __PROSPERO__
#include <pthread.h>
#include <ps5/kernel.h>

// SDL links the console's USB keyboard and on-screen keyboard libraries, which a home screen title may not
// load. The game needs neither, so these stand-ins report "not available" to SDL instead.
#define ABSENT(name) extern "C" int name() { return -1; }
ABSENT(sceImeDialogGetResult)
ABSENT(sceImeDialogGetStatus)
ABSENT(sceImeDialogInit)
ABSENT(sceImeDialogTerm)
ABSENT(sceKeyboardClose)
ABSENT(sceKeyboardInit)
ABSENT(sceKeyboardOpen)
ABSENT(sceKeyboardReadState)

// Threads get a very small stack here unless they ask for more. Mesa never asks, and its shader compiler
// runs off the end. The Makefile exports this one, and Mesa's libraries look in the game first.
extern "C" int pthread_create(pthread_t *out, const pthread_attr_t *attr, void *(*run)(void *), void *arg) {
  using Create = int (*)(pthread_t *, const pthread_attr_t *, void *(*)(void *), void *);
  static const Create real = [] {
    intptr_t at = kernel_dynlib_dlsym(-1, 0x1, "pthread_create");
    return (Create)(at ? at : kernel_dynlib_dlsym(-1, 0x2001, "pthread_create"));
  }();
  if (attr) return real(out, attr, run, arg);
  pthread_attr_t big;
  pthread_attr_init(&big);
  pthread_attr_setstacksize(&big, 4 << 20);
  int r = real(out, &big, run, arg);
  pthread_attr_destroy(&big);
  return r;
}
#endif
