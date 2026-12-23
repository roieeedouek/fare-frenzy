// assets.bin: everything baked out of the browser game by tools/bake.mjs.
#pragma once
#include "common.h"
struct Blob { const uint8_t *data = nullptr; uint32_t size = 0; };
struct Pack {
  std::vector<uint8_t> bytes;
  std::map<std::string, Blob> files;
  /** meta.txt rows by first word. */
  std::map<std::string, std::vector<std::vector<std::string>>> meta;
  bool open(const std::string &path);
  Blob get(const std::string &n) const { auto i = files.find(n); return i == files.end() ? Blob{} : i->second; }
  const std::vector<std::vector<std::string>> &rows(const std::string &k) const;
};
extern Pack gPack;
inline double num(const std::string &s) { return strtod(s.c_str(), nullptr); }
