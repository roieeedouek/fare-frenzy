#include "audio.h"
#include "pack.h"
#include "save.h"
#include <SDL.h>
#include <atomic>
#define STB_VORBIS_NO_STDIO
#define STB_VORBIS_NO_PUSHDATA_API
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wunused-value"
#ifndef __clang__
#pragma GCC diagnostic ignored "-Wmaybe-uninitialized"
#endif
#pragma GCC diagnostic ignored "-Wunused-but-set-variable"
#include "../third_party/stb_vorbis.c"
#pragma GCC diagnostic pop
#undef L
#undef C
#undef R
Audio gAudio;
namespace {
constexpr double SR = 48000;
constexpr int BLOCK = 32; // parameters move once per block

struct Biquad {
  enum Type { Low, High, Band } type = Low;
  float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  /** Same formulas as the Web Audio filters the effects were tuned with. */
  void set(Type t, double f, double q) {
    double w = TAU * clampd(f, 10, SR * 0.49) / SR, c = cos(w), s = sin(w), al = t == Band ? s / (2 * q) : s / (2 * std::pow(10, q / 20)), n0, n1, n2;
    if (t == Low) { n0 = n2 = (1 - c) / 2; n1 = 1 - c; }
    else if (t == High) { n0 = n2 = (1 + c) / 2; n1 = -1 - c; }
    else { n0 = al; n1 = 0; n2 = -al; }
    double a0 = 1 + al;
    type = t;
    b0 = (float)(n0 / a0); b1 = (float)(n1 / a0); b2 = (float)(n2 / a0); a1 = (float)(-2 * c / a0); a2 = (float)((1 - al) / a0);
  }
  float run(float x) {
    float y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  }
};
enum Wave { Sine, Square, Saw, Tri, Noise };
float blep(float t, float dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}
uint32_t noiseState = 0x9e3779b9;
float noise() {
  noiseState ^= noiseState << 13;
  noiseState ^= noiseState >> 17;
  noiseState ^= noiseState << 5;
  return (float)(int32_t)noiseState / 2147483648.f;
}
float osc(Wave w, float &ph, float inc) {
  float v = 0, p = ph;
  switch (w) {
    case Sine: v = sinf(p * (float)TAU); break;
    case Square: { float q = p + 0.5f; if (q >= 1) q -= 1; v = (p < 0.5f ? 1.f : -1.f) + blep(p, inc) - blep(q, inc); break; }
    case Saw: v = 2 * p - 1 - blep(p, inc); break;
    case Tri: v = 4 * std::fabs(p - 0.5f) - 1; break;
    case Noise: return noise();
  }
  ph = p + inc;
  if (ph >= 1) ph -= 1;
  return v;
}
struct Voice {
  Wave wave = Sine;
  double delay = 0, dur = 0.1, f0 = 440, f1 = 0, vol = 0.2, attack = 0.004;
  bool filter = false, babble = false;
  Biquad::Type ft = Biquad::Low;
  double c0 = 1000, c1 = 0, q = 0.8;
  double t = 0;
  float ph = 0;
  Biquad a, b;
};
struct Song { std::vector<int16_t> pcm; };

constexpr int QUEUE = 256;
Voice queue_[QUEUE];
std::atomic<unsigned> qHead{0}, qTail{0};
std::vector<Voice> voices;
struct { std::atomic<float> rpm{48}, cut{320}, vol{0}, skid{0}, skidF{1100}, wind{0}, muffle{20000}; } want;
std::atomic<float> musicGain{0.7f}, musicDuck{1}, sfxGain{1}, masterGain{0.85f}, songRate{1};
std::atomic<Song *> songs[4];
std::atomic<int> wantSong{-1};
struct Deck { int song = -1; double at = 0; float gain = 0; };
Deck cur, old;
float eRpm = 48, eCut = 320, eVol = 0, sSkid = 0, sSkidF = 1100, sWind = 0, muffle = 20000, mus = 0, sfx = 1, master = 0, rate = 1;
float ph[3];
Biquad engF, skidF, windF, mufL, mufR;
float env = 0;
SDL_AudioDeviceID dev = 0;
SDL_Thread *loader = nullptr;
std::atomic<bool> quitting{false};

void push(const Voice &v) {
  unsigned h = qHead.load(std::memory_order_relaxed);
  if (h - qTail.load(std::memory_order_acquire) >= QUEUE) return;
  queue_[h % QUEUE] = v;
  qHead.store(h + 1, std::memory_order_release);
}
float glide(float v, float target, double tau, double dt) { return v + (target - v) * (float)(1 - std::exp(-dt / tau)); }

void addDeck(Deck &d, float *L, float *R, int n) {
  if (d.song < 0) return;
  Song *s = songs[d.song].load(std::memory_order_acquire);
  if (!s || s->pcm.size() < 4) return;
  size_t frames = s->pcm.size() / 2;
  for (int i = 0; i < n; i++) {
    size_t a = (size_t)d.at, b = a + 1 < frames ? a + 1 : 0;
    float f = (float)(d.at - (double)a), k = d.gain / 32768.f;
    L[i] += ((float)s->pcm[a * 2] * (1 - f) + (float)s->pcm[b * 2] * f) * k;
    R[i] += ((float)s->pcm[a * 2 + 1] * (1 - f) + (float)s->pcm[b * 2 + 1] * f) * k;
    d.at += rate;
    if (d.at >= (double)frames) d.at -= (double)frames;
  }
}
void runVoice(Voice &v, float *out, int n) {
  int i = 0;
  if (v.delay > 0) {
    int skip = (int)(v.delay * SR);
    if (skip >= n) { v.delay -= n / SR; return; }
    i = skip;
    v.delay = 0;
  }
  double k = std::min(1., v.t / v.dur), f = v.f1 > 0 ? (v.babble ? lerp(v.f0, v.f1, k) : v.f0 * std::pow(v.f1 / v.f0, k)) : v.f0;
  if (v.filter && !v.babble) v.a.set(v.ft, v.c1 > 0 ? v.c0 * std::pow(v.c1 / v.c0, k) : v.c0, v.q);
  float inc = (float)(f / SR);
  // exponential fade to near silence, evaluated once per block and interpolated
  auto level = [&](double t) {
    if (v.babble) return t < 0.015 ? 0.5 * t / 0.015 : std::max(0., 0.5 * (v.dur - t) / (v.dur - 0.015));
    if (t < v.attack) return v.vol * t / v.attack;
    return t >= v.dur ? 0. : v.vol * std::pow(0.001 / v.vol, (t - v.attack) / (v.dur - v.attack));
  };
  double end = v.t + (n - i) / SR, g0 = level(v.t), g1 = level(end);
  float g = (float)g0, dg = (float)((g1 - g0) / std::max(1, n - i));
  for (; i < n; i++, g += dg) {
    float s = osc(v.wave, v.ph, inc);
    if (v.babble) s = v.a.run(s) + v.b.run(s);
    else if (v.filter) s = v.a.run(s);
    out[i] += s * g;
  }
  v.t = end;
}
void block(float *L, float *R, int n) {
  const double dt = n / SR;
  for (unsigned t = qTail.load(std::memory_order_relaxed); t != qHead.load(std::memory_order_acquire); qTail.store(++t, std::memory_order_release))
    if (voices.size() < 96) voices.push_back(queue_[t % QUEUE]);
  float fx[BLOCK] = {};
  for (size_t i = voices.size(); i-- > 0;) {
    runVoice(voices[i], fx, n);
    if (voices[i].t >= voices[i].dur) { voices[i] = voices.back(); voices.pop_back(); }
  }
  // the car
  eRpm = glide(eRpm, want.rpm, 0.05, dt);
  eCut = glide(eCut, want.cut, 0.06, dt);
  eVol = glide(eVol, want.vol, 0.08, dt);
  sSkid = glide(sSkid, want.skid, 0.05, dt);
  sSkidF = glide(sSkidF, want.skidF, 0.1, dt);
  sWind = glide(sWind, want.wind, 0.15, dt);
  if (eVol > 1e-4f) {
    engF.set(Biquad::Low, eCut, 2);
    float r = eRpm / (float)SR;
    for (int i = 0; i < n; i++) {
      float s = osc(Saw, ph[0], r) * 0.5f + osc(Square, ph[1], r * 0.5f) * 0.35f + osc(Saw, ph[2], r * 1.01f) * 0.35f;
      fx[i] += engF.run(tanhf(s * 2.4f)) * eVol;
    }
  }
  if (sSkid > 1e-4f) { skidF.set(Biquad::Band, sSkidF, 3.5); for (int i = 0; i < n; i++) fx[i] += skidF.run(noise()) * sSkid; }
  if (sWind > 1e-4f) { windF.set(Biquad::Low, 700, 0.4); for (int i = 0; i < n; i++) fx[i] += windF.run(noise()) * sWind; }
  // music, with a short crossfade between songs
  int w = wantSong;
  if (w != cur.song && w >= 0 && songs[w].load(std::memory_order_acquire)) { old = cur; cur = {w, 0, 0}; }
  cur.gain = glide(cur.gain, 1, old.song >= 0 ? 0.1 : 0.02, dt);
  old.gain = glide(old.gain, 0, 0.12, dt);
  if (old.gain < 0.001f) old.song = -1;
  rate = glide(rate, songRate, 0.3, dt);
  mus = glide(mus, musicGain * musicDuck, 0.15, dt);
  sfx = glide(sfx, sfxGain, 0.05, dt);
  master = glide(master, masterGain, 0.03, dt);
  muffle = glide(muffle, want.muffle, 0.12, dt);
  float ml[BLOCK] = {}, mr[BLOCK] = {};
  addDeck(cur, ml, mr, n);
  addDeck(old, ml, mr, n);
  bool wet = muffle < 18000;
  if (wet) { mufL.set(Biquad::Low, muffle, 1); mufR.set(Biquad::Low, muffle, 1); }
  for (int i = 0; i < n; i++) {
    float s = fx[i] * 0.75f * sfx, l = ml[i] * mus + s, r = mr[i] * mus + s;
    if (wet) { l = mufL.run(l); r = mufR.run(r); }
    l *= master;
    r *= master;
    // gentle compressor: 5:1 above -12 dB, fast attack, slow release
    float pk = std::max(std::fabs(l), std::fabs(r));
    env += (pk - env) * (pk > env ? 0.007f : 0.00009f);
    float g = env > 0.25f ? powf(env / 0.25f, -0.8f) : 1.f;
    g *= 1.45f;
    auto clip = [](float x) { return x > 0.8f ? 0.8f + 0.2f * tanhf((x - 0.8f) * 5) : x < -0.8f ? -0.8f + 0.2f * tanhf((x + 0.8f) * 5) : x; };
    L[i] = clip(l * g);
    R[i] = clip(r * g);
  }
}
void mix(float *out, int n) {
  float L[BLOCK], R[BLOCK];
  while (n > 0) {
    int k = std::min(n, BLOCK);
    block(L, R, k);
    for (int i = 0; i < k; i++) { *out++ = L[i]; *out++ = R[i]; }
    n -= k;
  }
}
void callback(void *, Uint8 *s, int bytes) { mix((float *)s, bytes / 8); }
int loadSongs(void *) {
  for (int i = 0; i < 4 && !quitting; i++) {
    Blob b = gPack.get(fmt("song/%d", i));
    int err = 0;
    stb_vorbis *v = b.size ? stb_vorbis_open_memory(b.data, (int)b.size, &err, nullptr) : nullptr;
    if (!v) { logf("song %d: cannot decode (%d)", i, err); continue; }
    Song *s = new Song;
    s->pcm.resize((size_t)stb_vorbis_stream_length_in_samples(v) * 2);
    size_t at = 0;
    while (at < s->pcm.size() && !quitting) {
      int got = stb_vorbis_get_samples_short_interleaved(v, 2, &s->pcm[at], (int)std::min<size_t>(s->pcm.size() - at, 8192));
      if (got <= 0) break;
      at += (size_t)got * 2;
    }
    s->pcm.resize(at);
    stb_vorbis_close(v);
    songs[i].store(s, std::memory_order_release);
  }
  return 0;
}
} // namespace

bool Audio::start() {
  voices.reserve(96);
  setVolumes();
  loader = SDL_CreateThreadWithStackSize(loadSongs, "songs", 1 << 20, nullptr) /* the decoder is stack hungry */;
  if (!loader) loadSongs(nullptr);
  if (SDL_InitSubSystem(SDL_INIT_AUDIO)) { logf("audio: %s", SDL_GetError()); return false; }
  SDL_AudioSpec w{}, h{};
  w.freq = (int)SR;
  w.format = AUDIO_F32SYS;
  w.channels = 2;
  w.samples = 512;
  w.callback = callback;
  dev = SDL_OpenAudioDevice(nullptr, 0, &w, &h, 0);
  if (!dev) { logf("audio device: %s", SDL_GetError()); return false; }
  SDL_PauseAudioDevice(dev, 0);
  logf("sound: %s, %d Hz", SDL_GetCurrentAudioDriver(), h.freq);
  return true;
}
void Audio::stop() {
  quitting = true;
  if (loader) SDL_WaitThread(loader, nullptr);
  loader = nullptr;
  if (dev) SDL_CloseAudioDevice(dev);
  dev = 0;
}
void Audio::render(float *out, int n) { mix(out, n); }

static void tone(double f, double dur, Wave w, double vol, double to = 0, double at = 0, double attack = 0.004) {
  if (gAudio.quiet) return;
  Voice v;
  v.wave = w; v.f0 = f; v.f1 = to; v.dur = dur; v.vol = vol; v.delay = at; v.attack = attack;
  push(v);
}
static void hiss(double dur, double f, double to, double vol, Biquad::Type t = Biquad::Low, double q = 0.8, double at = 0) {
  if (gAudio.quiet) return;
  Voice v;
  v.wave = Noise; v.dur = dur; v.vol = vol; v.delay = at; v.attack = 0.0005; v.filter = true; v.ft = t; v.c0 = f; v.c1 = to; v.q = q;
  push(v);
}
static double semi(double s) { return std::pow(2, s / 12); }
void Audio::crash(double k) {
  hiss(0.45, 2600, 180, 0.55 * k);
  tone(120, 0.25, Sine, 0.6 * k, 38);
  for (double f : {420., 733., 1190.}) tone(f * (0.9 + rnd() * 0.2), 0.22, Square, 0.05 * k);
}
void Audio::smash() { hiss(0.16, 3800, 900, 0.28, Biquad::Band); tone(260, 0.1, Tri, 0.25, 90); }
void Audio::thud(double k) { tone(95, 0.2, Sine, 0.7 * k, 36); hiss(0.14, 500, 0, 0.3 * k); }
void Audio::splash() { hiss(0.9, 3000, 300, 0.55); }
void Audio::dash() { hiss(0.6, 400, 5200, 0.4, Biquad::Band, 1.4); tone(110, 0.5, Saw, 0.14, 420); }
void Audio::hop() { tone(220, 0.2, Square, 0.12, 640); }
void Audio::whoosh() { hiss(0.28, 700, 2600, 0.34, Biquad::Band, 1.5); }
void Audio::twang(int n) {
  static const int S[] = {0, 3, 5, 7, 10, 12, 15};
  double f = 330 * semi(S[std::max(0, std::min(n, 6))]);
  tone(f, 0.16, Saw, 0.12, f * 1.5);
  tone(f * 2, 0.24, Tri, 0.12, 0, 0.07);
}
void Audio::charge(int n) { tone(440 * n, 0.09, Tri, 0.16, 660 * n); hiss(0.1, 5000, 0, 0.08, Biquad::High); }
void Audio::slam() { tone(150, 0.6, Sine, 0.9, 26); hiss(0.7, 1800, 90, 0.6); }
void Audio::wipeout() { tone(520, 0.5, Saw, 0.14, 90); hiss(0.4, 2200, 300, 0.35); }
void Audio::coin(int n) {
  double f = 880 * semi(std::min(n, 12));
  tone(f, 0.07, Square, 0.09);
  tone(f * 1.335, 0.22, Square, 0.09, 0, 0.06);
}
void Audio::cash() {
  const int s[] = {0, 4, 7, 12, 16};
  for (int i = 0; i < 5; i++) tone(523 * semi(s[i]), 0.16, Square, 0.11, 0, i * 0.055);
  hiss(0.2, 7000, 0, 0.12, Biquad::High, 0.8, 0.2);
}
void Audio::fail() {
  const int s[] = {7, 4, 0, -5};
  for (int i = 0; i < 4; i++) tone(330 * semi(s[i]), 0.24, Saw, 0.11, 0, i * 0.13);
}
void Audio::fanfare() {
  const int s[] = {0, 0, 0, 5, 9, 12};
  const double at[] = {0, .13, .26, .39, .56, .74};
  for (int i = 0; i < 6; i++) tone(392 * semi(s[i]), i > 3 ? 0.5 : 0.14, Square, 0.13, 0, at[i]);
}
void Audio::beep(bool hi) { tone(hi ? 1320 : 880, hi ? 0.35 : 0.1, Square, 0.13); }
void Audio::ui(bool ok) {
  bool q = quiet; // menus stay audible over the silent attract mode
  quiet = false;
  tone(ok ? 740 : 520, 0.06, Square, 0.09);
  if (ok) tone(1110, 0.1, Square, 0.09, 0, 0.05);
  quiet = q;
}
void Audio::horn() { for (double f : {349., 440.}) tone(f, 0.34, Saw, 0.12, 0, 0, 0.02); }
void Audio::honk(double d) {
  double v = clampd(1 - d / 60, 0, 1) * 0.1;
  if (v > 0.01) for (double f : {294., 370.}) tone(f, 0.25, Square, v);
}
/** Cartoon gibberish: formant-filtered pulses. pitch ~ 110 (gruff) to 320 (squeaky). */
void Audio::babble(double pitch, int n, double mood) {
  static const double V[6][2] = {{730, 1090}, {570, 840}, {300, 2290}, {440, 1020}, {640, 1190}, {270, 2100}};
  if (quiet) return;
  for (int i = 0; i < n; i++) {
    Voice v;
    v.wave = Saw;
    v.babble = true;
    v.delay = i * 0.115 + rnd() * 0.02;
    v.dur = 0.1;
    v.f0 = pitch * (1 + sin(i * 1.9) * 0.16 * mood) * (i == n - 1 ? 1 + 0.25 * mood : 1);
    v.f1 = v.f0 * (1 + 0.12 * mood);
    const double *f = V[pick(6)], k = pitch > 230 ? 1.18 : 1;
    v.a.set(Biquad::Band, f[0] * k, 7);
    v.b.set(Biquad::Band, f[1] * k, 7);
    push(v);
  }
}
void Audio::engine(const EngineState &s) {
  static const double gears[] = {0, 11, 21, 33, 47, 90};
  double v = std::fabs(s.speed);
  int g = 1;
  while (g < 5 && v > gears[g]) g++;
  double lo = gears[g - 1] * 0.55, k = clampd((v - lo) / (gears[g] - lo), 0, 1);
  want.rpm = (float)(48 + k * 105 + (s.air ? 45 : 0) + (s.dash ? 34 : 0) + s.throttle * 12);
  want.cut = (float)(320 + k * 900 + s.throttle * 700);
  want.vol = (float)(s.on ? 0.06 + s.throttle * 0.05 : 0);
  want.skid = (float)(s.on ? clampd(s.skid, 0, 1) * 0.2 : 0);
  want.skidF = (float)(1100 + v * 14);
  want.wind = (float)(s.on ? clampd((v - 18) / 60, 0, 1) * 0.22 : 0);
  want.muffle = s.water ? 480 : 20000;
}
void Audio::playTrack(int i) { wantSong = i; }
std::string Audio::songName() const {
  int i = std::max(0, wantSong.load());
  auto &r = gPack.rows("song");
  return i < (int)r.size() ? r[(size_t)i][1] : "";
}
std::string Audio::nextTrack() {
  gSave.track = (gSave.track + 1) % 3;
  gSave.store();
  playTrack(gSave.track + 1);
  return songName();
}
void Audio::rate(double r) { songRate = (float)r; }
void Audio::duck(bool on) { musicDuck = on ? 0.35f : 1.f; }
void Audio::setVolumes() {
  musicGain = (float)gSave.music;
  sfxGain = (float)gSave.sfx;
  masterGain = gSave.muted ? 0 : 0.85f;
}
bool Audio::toggleMute() {
  gSave.muted = !gSave.muted;
  gSave.store();
  setVolumes();
  return gSave.muted;
}
