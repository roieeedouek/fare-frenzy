#include "pack.h"
#include <cstdarg>
Pack gPack;
Rng gRng(20261222);

std::string fmt(const char *f, ...) {
  char b[512];
  va_list a;
  va_start(a, f);
  vsnprintf(b, sizeof b, f, a);
  va_end(a);
  return b;
}
FILE *gLogFile = nullptr;
#ifdef __PROSPERO__
#include <ps5/klog.h>
#endif
void logf(const char *f, ...) {
  char b[2400];
  va_list a;
  va_start(a, f);
  vsnprintf(b, sizeof b, f, a);
  va_end(a);
  printf("[farefrenzy] %s\n", b);
  fflush(stdout);
#ifdef __PROSPERO__
  klog_printf("[farefrenzy] %s\n", b); // still readable when the launcher drops our output
#endif
  if (gLogFile) { fprintf(gLogFile, "%s\n", b); fflush(gLogFile); }
}
std::string money(double n) {
  std::string s = fmt("%lld", (long long)std::llround(n)), o;
  for (size_t i = 0; i < s.size(); i++) {
    if (i && (s.size() - i) % 3 == 0) o += ',';
    o += s[i];
  }
  return "$" + o;
}

bool Pack::open(const std::string &path) {
  FILE *f = fopen(path.c_str(), "rb");
  if (!f) return false;
  fseek(f, 0, SEEK_END);
  long n = ftell(f);
  fseek(f, 0, SEEK_SET);
  bytes.resize(n > 0 ? n : 0);
  size_t at = 0;
  while (at < bytes.size()) {
    size_t r = fread(&bytes[at], 1, std::min<size_t>(bytes.size() - at, 1 << 20), f);
    if (!r) break;
    at += r;
  }
  fclose(f);
  if (at != bytes.size() || n < 16 || memcmp(bytes.data(), "FFPK", 4)) return false;
  uint32_t count;
  memcpy(&count, &bytes[4], 4);
  if (16 + (uint64_t)count * 56 > bytes.size()) return false;
  for (uint32_t i = 0; i < count; i++) {
    const uint8_t *e = &bytes[16 + i * 56];
    uint32_t o, s;
    memcpy(&o, e + 48, 4);
    memcpy(&s, e + 52, 4);
    if ((uint64_t)o + s > bytes.size()) return false;
    files[(const char *)e] = {&bytes[o], s};
  }
  Blob m = get("meta");
  std::string line, word;
  std::vector<std::string> row;
  auto flushWord = [&] {
    if (word.empty()) return;
    for (char &c : word) if (c == '_') c = ' ';
    row.push_back(word);
    word.clear();
  };
  for (uint32_t i = 0; i < m.size; i++) {
    char c = (char)m.data[i];
    if (c == ' ') flushWord();
    else if (c == '\n') {
      flushWord();
      if (!row.empty()) {
        std::string k = row[0];
        row.erase(row.begin());
        meta[k].push_back(row);
      }
      row.clear();
    } else word += c;
  }
  return !meta.empty();
}
const std::vector<std::vector<std::string>> &Pack::rows(const std::string &k) const {
  static const std::vector<std::vector<std::string>> none;
  auto i = meta.find(k);
  return i == meta.end() ? none : i->second;
}
