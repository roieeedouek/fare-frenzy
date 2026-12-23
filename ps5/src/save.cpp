#include "save.h"
Save gSave;
void Save::load(const std::string &p) {
  path = p;
  FILE *f = fopen(p.c_str(), "r");
  if (!f) return;
  char line[256];
  while (fgets(line, sizeof line, f)) {
    int a, b;
    double x;
    char name[64];
    if (sscanf(line, "quality %d", &a) == 1) quality = (int)clampd(a, 0, 3);
    else if (sscanf(line, "driver %d", &a) == 1) driver = (int)clampd(a, 0, 3);
    else if (sscanf(line, "track %d", &a) == 1) track = (int)clampd(a, 0, 2);
    else if (sscanf(line, "muted %d", &a) == 1) muted = a != 0;
    else if (sscanf(line, "rumble %d", &a) == 1) rumble = a != 0;
    else if (sscanf(line, "music %lf", &x) == 1) music = clampd(x, 0, 1);
    else if (sscanf(line, "sfx %lf", &x) == 1) sfx = clampd(x, 0, 1);
    else if (sscanf(line, "trial %d %lf", &a, &x) == 2 && a >= 0 && a < 6) trials[a] = x;
    else if (sscanf(line, "lesson %d", &a) == 1 && a >= 0 && a < 16) lessons[a] = true;
    else if (sscanf(line, "trick %d %d", &a, &b) == 2 && a >= 0 && a < 16) tricks[a] = std::max(0, b);
    else if (sscanf(line, "score %d %lf %d %63[^\n]", &a, &x, &b, name) == 4 && a >= 0 && a < 5 && scores[a].size() < 5) scores[a].push_back({x, b, name});
  }
  fclose(f);
}
void Save::store() const {
  if (path.empty()) return;
  // write a new file first so a power cut cannot lose the old one
  std::string tmp = path + ".new";
  FILE *f = fopen(tmp.c_str(), "w");
  if (!f) { logf("cannot write %s", tmp.c_str()); return; }
  fprintf(f, "quality %d\ndriver %d\ntrack %d\nmuted %d\nrumble %d\nmusic %.2f\nsfx %.2f\n", quality, driver, track, muted, rumble, music, sfx);
  for (int i = 0; i < 6; i++) if (trials[i] >= 0) fprintf(f, "trial %d %.2f\n", i, trials[i]);
  for (int i = 0; i < 16; i++) if (lessons[i]) fprintf(f, "lesson %d\n", i);
  for (int i = 0; i < 16; i++) if (tricks[i]) fprintf(f, "trick %d %d\n", i, tricks[i]);
  for (int m = 0; m < 5; m++) for (const Score &s : scores[m]) fprintf(f, "score %d %.0f %d %s\n", m, s.cash, s.fares, s.driver.c_str());
  bool ok = !ferror(f);
  ok = fclose(f) == 0 && ok;
  if (ok && rename(tmp.c_str(), path.c_str()) != 0) logf("cannot save %s", path.c_str());
}
int Save::add(int m, const Score &s) {
  auto &l = scores[m];
  size_t i = 0;
  while (i < l.size() && l[i].cash >= s.cash) i++;
  l.insert(l.begin() + (long)i, s);
  if (l.size() > 5) l.resize(5);
  store();
  return (int)i + 1;
}
