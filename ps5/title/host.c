// The title the home screen starts (eboot.bin). The console only gives its graphics library the address it
// needs in a real title, so this one is opened normally, has the graphics library loaded by the system, and
// then asks the ELF loader on this console (port 9021) to run start.elf, which puts the game in this process.
#include <stdint.h>
typedef unsigned long size_t;
struct addr { uint8_t len, family; uint16_t port; uint32_t ip; char zero[8]; };
int open(const char *, int, ...); long read(int, void *, size_t); long write(int, const void *, size_t);
int socket(int, int, int); int connect(int, const void *, unsigned); int shutdown(int, int); int close(int);
int sceKernelDebugOutText(int, const char *); int sceKernelUsleep(unsigned);
int sceKernelSendNotificationRequest(int, void *, size_t, int);
int sceSystemServiceLoadExec(const char *, char *const *);
void _init_env(void *);
int sceAgcInit(uint32_t); int sceAgcDriverSubmitDcb(void *);
void *volatile graphics[2]; // naming these is what makes the system load both libraries before _start
static char buf[65536];

static void quit(const char *why) {
  static struct { char head[45], text[3075]; } note;
  for (int i = 0; why[i]; i++) note.text[i] = why[i];
  sceKernelDebugOutText(0, why);
  sceKernelDebugOutText(0, "\n");
  sceKernelSendNotificationRequest(0, &note, sizeof note, 0);
  sceKernelUsleep(1500000);
  sceSystemServiceLoadExec("exit", 0);
  for (;;) sceKernelUsleep(100000);
}
__attribute__((visibility("default"), noreturn, force_align_arg_pointer)) void _start(void *args, void (*done)(void)) {
  _init_env(args); // sets up the C library, as every title does first
  graphics[0] = (void *)sceAgcInit;
  graphics[1] = (void *)sceAgcDriverSubmitDcb;
  int f = open("/app0/start.elf", 0), s = socket(2, 1, 0), up = -1;
  struct addr a = {sizeof a, 2, __builtin_bswap16(9021), __builtin_bswap32(0x7f000001), {0}};
  if (f < 0) quit("Fare Frenzy: start.elf is missing, copy the whole folder again");
  for (int i = 0; i < 10 && s >= 0 && (up = connect(s, &a, sizeof a)); i++) {
    close(s);
    sceKernelUsleep(300000);
    s = socket(2, 1, 0);
  }
  if (up) quit("Fare Frenzy needs the ELF loader (port 9021). Start it, then open the game again");
  for (long n; (n = read(f, buf, sizeof buf)) > 0;)
    for (long at = 0, w; at < n; at += w)
      if ((w = write(s, buf + at, n - at)) <= 0) quit("Fare Frenzy: the ELF loader stopped listening");
  close(f);
  shutdown(s, 1);
  // Wait outside the kernel, on an aligned stack: start.elf stops us here and continues in the game.
  __asm__ volatile("and $-16, %rsp\n1: pause\njmp 1b");
  __builtin_unreachable();
}
