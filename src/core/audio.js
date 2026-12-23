// All sound is synthesised: engine, tyres, impacts, voices. Music lives in music.js.
import { clamp, store } from './util.js';
import { renderSong, SONGS } from './music.js';

export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = store.get('muted', false);
    this.musicVol = store.get('musicVol', 0.7);
    this.track = store.get('track', 0);
    this.buffers = {};
  }
  /** Must be called from a user gesture. */
  start() {
    if (this.ctx) {
      this.ctx.resume?.();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.ratio.value = 5;
    this.master.connect(comp).connect(c.destination);
    this.sfx = c.createGain();
    this.sfx.gain.value = 0.75;
    this.muffle = c.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 20000;
    this.music = c.createGain();
    this.music.gain.value = this.musicVol;
    this.sfx.connect(this.muffle);
    this.music.connect(this.muffle);
    this.muffle.connect(this.master);
    const n = (this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate));
    const d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.engineNodes();
    if (this.wantTrack !== undefined) this.playTrack(this.wantTrack);
  }
  loopNoise(type, freq, q) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    s.loop = true;
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    g.gain.value = 0;
    s.connect(f).connect(g).connect(this.sfx);
    s.start();
    return { f, g };
  }
  engineNodes() {
    const c = this.ctx;
    const e = (this.eng = { o: [], g: c.createGain(), f: c.createBiquadFilter() });
    e.g.gain.value = 0;
    e.f.type = 'lowpass';
    e.f.frequency.value = 500;
    e.f.Q.value = 2;
    const sh = c.createWaveShaper();
    sh.curve = Float32Array.from({ length: 256 }, (_, i) => Math.tanh((i / 128 - 1) * 2.4));
    for (const [type, mul, vol] of [['sawtooth', 1, 0.5], ['square', 0.5, 0.35], ['sawtooth', 1.01, 0.35]]) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type;
      g.gain.value = vol;
      o.connect(g).connect(sh);
      o.start();
      e.o.push([o, mul]);
    }
    sh.connect(e.f).connect(e.g).connect(this.sfx);
    this.skid = this.loopNoise('bandpass', 1500, 3.5);
    this.wind = this.loopNoise('lowpass', 700, 0.4);
    this.gear = 1;
  }
  engine(speed, throttle, { skid = 0, air = false, dash = false, on = true, water = false } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = Math.abs(speed);
    const gears = [0, 11, 21, 33, 47, 90];
    let g = 1;
    while (g < 5 && v > gears[g]) g++;
    const lo = gears[g - 1] * 0.55, k = clamp((v - lo) / (gears[g] - lo), 0, 1);
    const rpm = 48 + k * 105 + (air ? 45 : 0) + (dash ? 34 : 0) + throttle * 12;
    for (const [o, m] of this.eng.o) o.frequency.setTargetAtTime(rpm * m, t, 0.05);
    this.eng.f.frequency.setTargetAtTime(320 + k * 900 + throttle * 700, t, 0.06);
    this.eng.g.gain.setTargetAtTime(on ? 0.06 + throttle * 0.05 : 0, t, 0.08);
    this.skid.g.gain.setTargetAtTime(on ? clamp(skid, 0, 1) * 0.2 : 0, t, 0.05);
    this.skid.f.frequency.setTargetAtTime(1100 + v * 14, t, 0.1);
    this.wind.g.gain.setTargetAtTime(on ? clamp((v - 18) / 60, 0, 1) * 0.22 : 0, t, 0.15);
    this.muffle.frequency.setTargetAtTime(water ? 480 : 20000, t, 0.12);
  }
  tone(freq, dur, { type = 'square', vol = 0.2, to = null, at = 0, attack = 0.004 } = {}) {
    if (!this.ctx || this.quiet) return;
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  hiss(dur, { freq = 1000, to = null, q = 0.8, vol = 0.3, type = 'lowpass', at = 0 } = {}) {
    if (!this.ctx || this.quiet) return;
    const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.sfx);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }
  crash(k = 1) {
    this.hiss(0.45, { freq: 2600, to: 180, vol: 0.55 * k });
    this.tone(120, 0.25, { type: 'sine', to: 38, vol: 0.6 * k });
    for (const f of [420, 733, 1190]) this.tone(f * (0.9 + Math.random() * 0.2), 0.22, { type: 'square', vol: 0.05 * k });
  }
  smash() {
    this.hiss(0.16, { freq: 3800, to: 900, vol: 0.28, type: 'bandpass' });
    this.tone(260, 0.1, { type: 'triangle', to: 90, vol: 0.25 });
  }
  thud(k = 1) {
    this.tone(95, 0.2, { type: 'sine', to: 36, vol: 0.7 * k });
    this.hiss(0.14, { freq: 500, vol: 0.3 * k });
  }
  splash() {
    this.hiss(0.9, { freq: 3000, to: 300, vol: 0.55 });
  }
  dash() {
    this.hiss(0.6, { freq: 400, to: 5200, q: 1.4, vol: 0.4, type: 'bandpass' });
    this.tone(110, 0.5, { type: 'sawtooth', to: 420, vol: 0.14 });
  }
  hop() {
    this.tone(220, 0.2, { type: 'square', to: 640, vol: 0.12 });
  }
  /** A rising twang for each trick in a jump. */
  twang(n = 0) {
    const f = 330 * Math.pow(2, [0, 3, 5, 7, 10, 12, 15][Math.min(n, 6)] / 12);
    this.tone(f, 0.16, { type: 'sawtooth', to: f * 1.5, vol: 0.12 });
    this.tone(f * 2, 0.24, { type: 'triangle', vol: 0.12, at: 0.07 });
  }
  charge(n = 1) {
    this.tone(440 * n, 0.09, { type: 'triangle', to: 660 * n, vol: 0.16 });
    this.hiss(0.1, { freq: 5000, type: 'highpass', vol: 0.08 });
  }
  slam() {
    this.tone(150, 0.6, { type: 'sine', to: 26, vol: 0.9 });
    this.hiss(0.7, { freq: 1800, to: 90, vol: 0.6 });
  }
  wipeout() {
    this.tone(520, 0.5, { type: 'sawtooth', to: 90, vol: 0.14 });
    this.hiss(0.4, { freq: 2200, to: 300, vol: 0.35 });
  }
  whoosh() {
    this.hiss(0.28, { freq: 700, to: 2600, q: 1.5, vol: 0.34, type: 'bandpass' });
  }
  coin(n = 0) {
    const f = 880 * Math.pow(2, Math.min(n, 12) / 12);
    this.tone(f, 0.07, { vol: 0.09 });
    this.tone(f * 1.335, 0.22, { vol: 0.09, at: 0.06 });
  }
  cash() {
    [0, 4, 7, 12, 16].forEach((s, i) => this.tone(523 * Math.pow(2, s / 12), 0.16, { vol: 0.11, at: i * 0.055 }));
    this.hiss(0.2, { freq: 7000, type: 'highpass', vol: 0.12, at: 0.2 });
  }
  fail() {
    [7, 4, 0, -5].forEach((s, i) => this.tone(330 * Math.pow(2, s / 12), 0.24, { type: 'sawtooth', vol: 0.11, at: i * 0.13 }));
  }
  fanfare() {
    [0, 0, 0, 5, 9, 12].forEach((s, i) => this.tone(392 * Math.pow(2, s / 12), i > 3 ? 0.5 : 0.14, { vol: 0.13, at: [0, 0.13, 0.26, 0.39, 0.56, 0.74][i] }));
  }
  beep(hi) {
    this.tone(hi ? 1320 : 880, hi ? 0.35 : 0.1, { vol: 0.13 });
  }
  ui(ok) {
    const q = this.quiet; // menus stay audible over the silent attract mode
    this.quiet = false;
    this.tone(ok ? 740 : 520, 0.06, { vol: 0.09 });
    if (ok) this.tone(1110, 0.1, { vol: 0.09, at: 0.05 });
    this.quiet = q;
  }
  horn() {
    for (const f of [349, 440]) this.tone(f, 0.34, { type: 'sawtooth', vol: 0.12, attack: 0.02 });
  }
  honk(d) {
    const v = clamp(1 - d / 60, 0, 1) * 0.1;
    if (v > 0.01) for (const f of [294, 370]) this.tone(f, 0.25, { type: 'square', vol: v });
  }
  /** Cartoon gibberish: formant-filtered pulses. pitch ~ 110 (gruff) to 320 (squeaky). */
  babble(pitch = 190, syllables = 5, mood = 1) {
    if (!this.ctx || this.quiet) return;
    const c = this.ctx, vow = [[730, 1090], [570, 840], [300, 2290], [440, 1020], [640, 1190], [270, 2100]];
    for (let i = 0; i < syllables; i++) {
      const t = c.currentTime + i * 0.115 + Math.random() * 0.02, len = 0.1;
      const o = c.createOscillator(), out = c.createGain();
      o.type = 'sawtooth';
      const p = pitch * (1 + Math.sin(i * 1.9) * 0.16 * mood) * (i === syllables - 1 ? 1 + 0.25 * mood : 1);
      o.frequency.setValueAtTime(p, t);
      o.frequency.linearRampToValueAtTime(p * (1 + 0.12 * mood), t + len);
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(0.5, t + 0.015);
      out.gain.linearRampToValueAtTime(0, t + len);
      for (const f of vow[(Math.random() * vow.length) | 0]) {
        const b = c.createBiquadFilter();
        b.type = 'bandpass';
        b.frequency.value = f * (pitch > 230 ? 1.18 : 1);
        b.Q.value = 7;
        o.connect(b).connect(out);
      }
      out.connect(this.sfx);
      o.start(t);
      o.stop(t + len + 0.02);
    }
  }
  // ----------------------------------------------------------------- music
  /** Render ahead of time so the song is ready when the run starts. */
  prepare(i) {
    if (this.ctx) this.buffers[i] ||= renderSong(SONGS[i], this.ctx.sampleRate);
  }
  async playTrack(i) {
    this.wantTrack = i;
    if (!this.ctx) return;
    this.prepare(i);
    const buf = await this.buffers[i];
    if (this.wantTrack !== i || this.playing === i) return;
    const c = this.ctx;
    if (this.src) {
      const { s, g } = this.src;
      g.gain.setTargetAtTime(0, c.currentTime, 0.12);
      s.stop(c.currentTime + 0.7);
    }
    const s = c.createBufferSource(), g = c.createGain();
    s.buffer = buf;
    s.loop = true;
    g.gain.value = 1;
    s.connect(g).connect(this.music);
    s.start(c.currentTime + 0.05);
    this.src = { s, g };
    this.playing = i;
    if (i > 0) this.prepare((i % 3) + 1); // the next song on the dial
  }
  rate(r) {
    this.src?.s.playbackRate.setTargetAtTime(r, this.ctx.currentTime, 0.3);
  }
  nextTrack() {
    this.track = (this.track + 1) % 3;
    store.set('track', this.track);
    this.playTrack(this.track + 1);
    return SONGS[this.track + 1].name;
  }
  setMusicVol(v) {
    this.musicVol = v;
    store.set('musicVol', v);
    if (this.ctx) this.music.gain.value = v;
  }
  toggleMute() {
    this.muted = !this.muted;
    store.set('muted', this.muted);
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.02);
    return this.muted;
  }
  duck(on) {
    if (this.ctx) this.music.gain.setTargetAtTime(on ? this.musicVol * 0.35 : this.musicVol, this.ctx.currentTime, 0.2);
  }
}
