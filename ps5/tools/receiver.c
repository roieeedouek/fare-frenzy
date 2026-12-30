// One-shot file receiver, sent to the console's ELF loader by install.py.
// Writes into /data/homebrew/PPSA96284 only, reads each file back for a checksum, then exits.
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <unistd.h>
#define ROOT "/data/homebrew/PPSA96284"
static char buf[1 << 18];
static int all(int s, void *p, size_t n) {
  for (char *c = p; n;) {
    ssize_t r = recv(s, c, n, 0);
    if (r <= 0) return -1;
    c += r; n -= r;
  }
  return 0;
}
static int say(int s, const char *t) { return send(s, t, strlen(t), 0) < 0; }
int main(void) {
  int l = socket(AF_INET, SOCK_STREAM, 0), one = 1;
  struct sockaddr_in a = {0};
  struct timeval tv = {30, 0};
  a.sin_family = AF_INET; a.sin_port = htons(9555); a.sin_addr.s_addr = INADDR_ANY;
  setsockopt(l, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
  setsockopt(l, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv); // nobody came: give up
  if (bind(l, (void *)&a, sizeof a) || listen(l, 1)) { printf("listen: %s\n", strerror(errno)); return 1; }
  int s = accept(l, 0, 0);
  close(l);
  if (s < 0) return 1;
  setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv);
  mkdir("/data/homebrew", 0777); mkdir(ROOT, 0777);
  for (;;) {
    struct { char name[120]; uint64_t size; } h;
    char path[256], out[256];
    if (all(s, &h, sizeof h) || !h.name[0]) break;
    h.name[119] = 0;
    if (h.name[0] == '/' || strstr(h.name, "..")) { say(s, "error bad name\n"); break; }
    snprintf(path, sizeof path, ROOT "/%s", h.name);
    for (char *c = path + sizeof ROOT; (c = strchr(c, '/')); *c++ = '/') { *c = 0; mkdir(path, 0777); } // its folders
    int f = open(path, O_WRONLY | O_CREAT | O_TRUNC, 0777), bad = f < 0 ? errno : 0;
    for (uint64_t left = h.size; left;) {
      size_t n = left < sizeof buf ? left : sizeof buf;
      if (all(s, buf, n)) { close(s); return 1; }
      if (!bad && write(f, buf, n) != (ssize_t)n) bad = errno ? errno : EIO;
      left -= n;
    }
    if (f >= 0) { fsync(f); close(f); chmod(path, 0777); }
    uint64_t sum = 1469598103934665603ull, got = 0; // FNV-1a of what is really on the disk
    if (!bad && (f = open(path, O_RDONLY)) >= 0) {
      for (ssize_t n; (n = read(f, buf, sizeof buf)) > 0; got += n)
        for (ssize_t i = 0; i < n; i++) sum = (sum ^ (unsigned char)buf[i]) * 1099511628211ull;
      close(f);
    }
    if (bad) snprintf(out, sizeof out, "error %s: %s\n", h.name, strerror(bad));
    else snprintf(out, sizeof out, "%s %llu %016llx\n", h.name, (unsigned long long)got, (unsigned long long)sum);
    say(s, out);
  }
  close(s);
  return 0;
}
