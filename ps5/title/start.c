// Sent by host.c to the ELF loader. Finds the waiting title, gives it the rights homebrew expects, loads
// eboot.elf from the game's folder into it and lets it run. Based on hbldr.c from ps5-payload-dev/websrv
// (Copyright (C) 2024 John Törnblom), GPL-3.0-or-later.
#include <fcntl.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ptrace.h>
#include <sys/sysctl.h>
#include <sys/wait.h>
#include <unistd.h>
#include <ps5/kernel.h>
#include <ps5/klog.h>
#include "loader/elfldr.h"
#include "loader/pt.h"
#define ID "PPSA96284"
typedef struct { uint32_t app_id; uint64_t unknown; char title_id[14]; char rest[60]; } app_info;
int sceKernelGetAppInfo(pid_t, app_info *);

static pid_t find(void) {
  int mib[4] = {1, 14, 8, 0};
  size_t size = 0;
  pid_t pid = -1;
  if (sysctl(mib, 4, 0, &size, 0, 0)) return -1;
  uint8_t *b = malloc(size += 65536);
  if (!b || sysctl(mib, 4, b, &size, 0, 0)) return -1;
  for (uint8_t *p = b; p < b + size; p += *(int *)p) {
    app_info info = {0};
    pid_t at = *(pid_t *)&p[72];
    if (!sceKernelGetAppInfo(at, &info) && !strncmp(info.title_id, ID, 9)) pid = at;
    if (*(int *)p <= 0) break;
  }
  free(b);
  return pid;
}
static uint8_t *load(const char *path) {
  FILE *f = fopen(path, "rb");
  if (!f) return 0;
  fseek(f, 0, SEEK_END);
  long n = ftell(f);
  rewind(f);
  uint8_t *b = malloc(n);
  if (b && fread(b, 1, n, f) != (size_t)n) b = 0;
  fclose(f);
  return b;
}
int main(void) {
  char home[900] = "/data/homebrew/" ID, path[1000], env[2][1000];
  signal(SIGPIPE, SIG_IGN);
  pid_t pid = find();
  if (pid < 0) return klog_printf("start: " ID " is not running\n"), 1;
  FILE *f = fopen("/user/app/" ID "/mount.lnk", "r"); // where the folder really is, USB included
  if (f) {
    char line[900];
    if (fgets(line, sizeof line, f) && line[0] == '/') { line[strcspn(line, "\r\n")] = 0; strcpy(home, line); }
    fclose(f);
  }
  snprintf(path, sizeof path, "%s/eboot.elf", home);
  uint8_t *elf = load(path);
  klog_printf("start: pid %d, %s %s\n", pid, path, elf ? "read" : "missing");
  if (!elf || memcmp(elf, "\177ELF", 4)) return kill(pid, SIGKILL), 1;
  if (pt_attach(pid)) return klog_perror("start: attach"), kill(pid, SIGKILL), 1;
  if (!kernel_dynlib_dlsym(pid, 2, "vsnprintf")) { // the game's startup code expects libc there
    klog_printf("start: module 2 is not libc\n");
    return pt_detach(pid, SIGKILL), 1;
  }
  snprintf(env[0], sizeof env[0], "HOME=%s", home);
  snprintf(env[1], sizeof env[1], "LD_LIBRARY_PATH=%s", home);
  char *envp[] = {env[0], env[1], 0};
  int e = elfldr_raise_privileges(pid);
  e |= elfldr_set_procname(pid, "farefrenzy") << 1;
  e |= elfldr_set_environ(pid, envp) << 2;
  e |= elfldr_set_cwd(pid, home) << 3;
  if (kernel_get_fw_version() > 0x10000000) pt_syscall(pid, 0x23b, 0); // lets it use relative paths
  klog_printf("start: prepared %x\n", e);
  if (elfldr_exec(pid, elf)) return klog_printf("start: cannot load the game\n"), pt_detach(pid, SIGKILL), 1;
  klog_printf("start: running\n");
  return 0;
}
