// A tiny garage band. Songs are written as chord charts and riffs, then rendered offline
// to a loop: two distorted guitars, bass, drums and a lead.
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// Sections: chords = one root per half bar (semitones from key, 'm' ignored: power chords),
// gtr = 8-step strum pattern per bar (X open, x palm mute, . rest), beat = drum feel,
// lead = 16 steps per bar over the scale (numbers = scale degree, - = hold, . = rest).
const MAJ = [0, 2, 4, 5, 7, 9, 11], PEN = [0, 3, 5, 7, 10], MIX = [0, 2, 4, 5, 7, 9, 10];
export const SONGS = [
  {
    name: 'Surf Check', bpm: 164, key: 45, scale: PEN, drive: 3, surf: true,
    sections: [
      { bars: 4, chords: [0, 0, 0, 0, 5, 5, 0, 0], gtr: 'X.xxX.xx', beat: 'surf', lead: ['0-.0-.3-4-3-0-.', '5-----4-3-4-....', '5-.5-.4-3-0-3-0-', '0-------........'] },
      { bars: 4, chords: [5, 5, 3, 3, 7, 7, 0, 0], gtr: 'XxxXxxXx', beat: 'surf', lead: ['7-.7-.5-4-5-7-..', '6-----5-4-3-....', '9-7-5-7-5-4-5-3-', '0-0-0-3-0-------'] },
    ],
  },
  {
    name: 'Full Throttle', bpm: 188, key: 40, scale: MAJ, drive: 9,
    sections: [
      { bars: 4, chords: [0, 0, 7, 7, 9, 9, 5, 5], gtr: 'xxxxxxxx', beat: 'build', lead: null },
      { bars: 8, chords: [0, 0, 7, 7, 9, 9, 5, 5], gtr: 'XxxXxxXx', beat: 'punk', lead: null },
      { bars: 8, chords: [5, 7, 0, 0, 5, 7, 9, 9], gtr: 'XXXXXXXX', beat: 'punk', lead: ['9---7---8---7-6-', '4-------........', '9---7---8---9-B-', '9-------7---....'] },
      { bars: 4, chords: [9, 9, 5, 5, 0, 0, 7, 7], gtr: 'X..X..X.', beat: 'half', lead: ['5-6-7---5---4---', '3-4-5-------....', '7-8-9---7---5---', '6-------8-------'] },
    ],
  },
  {
    name: 'No Brakes Tonight', bpm: 176, key: 43, scale: MIX, drive: 8,
    sections: [
      { bars: 8, chords: [0, 0, 0, 10, 5, 5, 0, 0], gtr: 'X.XxX.Xx', beat: 'punk', lead: null },
      { bars: 8, chords: [0, 0, 10, 10, 5, 5, 7, 7], gtr: 'XXXXXXXX', beat: 'dbeat', lead: ['7-7-9-7-B-9-7-5-', '6---4---6-------', '7-7-9-7-B-C-B-9-', '8---------------'] },
      { bars: 4, chords: [3, 3, 5, 5, 3, 3, 7, 7], gtr: 'xxxXxxxX', beat: 'half', lead: ['0-2-4-5-7-------', '....5-4-2-4-....', '0-2-4-5-7-------', '8-7-6-4-6-------'] },
    ],
  },
  {
    name: 'Rush Hour Riot', bpm: 200, key: 38, scale: PEN, drive: 10,
    sections: [
      { bars: 8, chords: [0, 0, 3, 5, 0, 0, 7, 5], gtr: 'XxxxXxXx', beat: 'dbeat', lead: null },
      { bars: 4, chords: [0, 0, 0, 0, 3, 3, 5, 5], gtr: 'XxxxXxXx', beat: 'dbeat', lead: ['5-7-8-7-5-4-5---', '5-7-8-9-A---9-7-', '5-7-8-7-5-4-5---', '3-4-5-4-3-2-0---'] },
      { bars: 8, chords: [8, 8, 10, 10, 0, 0, 0, 0], gtr: 'XXXXXXXX', beat: 'punk', lead: ['A-------9---7---', '8-------7-8-9---', 'A-------C---A---', '9---7---5-------'] },
    ],
  },
];

const DRUMS = {
  punk: { k: 'x...x.x.x...x.x.', s: '..x...x...x...x.', h: 'x.x.x.x.x.x.x.x.' },
  dbeat: { k: 'x..x..x.x..x..x.', s: '....x.......x...', h: 'x.x.x.x.x.x.x.x.' },
  half: { k: 'x.....x.........', s: '........x.......', h: 'x...x...x...x...' },
  surf: { k: 'x...x...x...x...', s: '....x.x.....x...', h: 'x.x.x.x.x.x.x.x.' },
  build: { k: 'x...x...x...x...', s: 'x.x.x.x.x.x.xxxx', h: '................' },
};

const CHUNK_BARS = 2, TAIL = 1.3;
/**
 * Render a song to a seamless loop. Offline contexts pay for every scheduled note over
 * their whole length, so the song is cut into two-bar chunks, repeated chunks are
 * rendered once, and the pieces are overlap-added with their tails.
 */
export async function renderSong(song, sampleRate = 44100) {
  const barLen = (60 / song.bpm) * 4;
  const bars = song.sections.flatMap((S) => Array.from({ length: S.bars }, (_, b) => ({ S, b })));
  const jobs = new Map(), order = [];
  for (let i = 0; i < bars.length; i += CHUNK_BARS) {
    const part = bars.slice(i, i + CHUNK_BARS);
    const { S, b } = part[0];
    const key = `${song.sections.indexOf(S)}|${S.beat === 'build' ? b : b % 4}|${b + part.length === S.bars}`;
    if (!jobs.has(key)) jobs.set(key, { part, buf: null });
    order.push(jobs.get(key));
  }
  const queue = [...jobs.values()];
  const worker = async () => {
    for (let j; (j = queue.shift()); ) j.buf = await renderChunk(song, j.part, sampleRate);
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const length = Math.round(bars.length * barLen * sampleRate);
  const out = new AudioBuffer({ length, numberOfChannels: 2, sampleRate });
  for (let ch = 0; ch < 2; ch++) {
    const d = out.getChannelData(ch);
    order.forEach((j, k) => {
      const src = j.buf.getChannelData(ch), at = Math.round(k * CHUNK_BARS * barLen * sampleRate);
      for (let i = 0, o = at; i < src.length; i++, o++) d[o < length ? o : o - length] += src[i];
    });
    for (let i = 0; i < length; i++) d[i] = Math.tanh(d[i] * 1.15) * 0.92; // glue and ceiling
  }
  return out;
}

async function renderChunk(song, bars, sampleRate) {
  const step = 60 / song.bpm / 4, barLen = step * 16;
  const total = bars.length * barLen + TAIL;
  const ctx = new OfflineAudioContext(2, Math.ceil(total * sampleRate), sampleRate);
  const master = ctx.createGain();
  master.gain.value = 0.42;
  master.connect(ctx.destination);
  const noise = ctx.createBuffer(1, sampleRate, sampleRate), nd = noise.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < nd.length; i++) nd[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

  const amp = (pan, drive, vol, lowpass = 4600) => {
    const pre = ctx.createGain(), sh = ctx.createWaveShaper(), hp = ctx.createBiquadFilter(), mid = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), lp2 = ctx.createBiquadFilter(), p = ctx.createStereoPanner(), g = ctx.createGain();
    sh.curve = Float32Array.from({ length: 1024 }, (_, i) => {
      const x = (i / 512 - 1) * drive;
      return Math.tanh(x + 0.15 * x * x * (x > 0 ? 1 : 0)) * 0.9;
    });
    sh.oversample = '2x';
    hp.type = 'highpass';
    hp.frequency.value = 95;
    mid.type = 'peaking';
    mid.frequency.value = 1500;
    mid.gain.value = 5;
    lp.type = lp2.type = 'lowpass';
    lp.frequency.value = lp2.frequency.value = lowpass;
    p.pan.value = pan;
    g.gain.value = vol;
    pre.connect(sh).connect(hp).connect(mid).connect(lp).connect(lp2).connect(p).connect(g).connect(master);
    return pre;
  };
  const gl = amp(-0.75, song.drive, 0.36), gr = amp(0.75, song.drive * 1.1, 0.36), leadAmp = amp(0.08, song.surf ? 2 : 4, 0.4, 5600);
  // slapback for the lead
  const dl = ctx.createDelay(1), fb = ctx.createGain(), dw = ctx.createGain();
  dl.delayTime.value = step * 3;
  fb.gain.value = 0.32;
  dw.gain.value = 0.3;
  leadAmp.connect(dl);
  dl.connect(fb).connect(dl);
  const dp = ctx.createStereoPanner();
  dp.pan.value = -0.4;
  dl.connect(dw).connect(dp).connect(master);
  const bassAmp = amp(0, 3, 0.5, 1500);

  const osc = (type, f, t, dur, vol, dest, detune = 0, env = null) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    if (env === 'mute') g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    else {
      g.gain.setValueAtTime(vol, t + Math.max(0.005, dur - 0.02));
      g.gain.linearRampToValueAtTime(0, t + dur);
    }
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.01);
    return o;
  };
  const chord = (root, t, dur, mute) => {
    for (const [dest, det] of [[gl, -7], [gr, 8]])
      for (const [iv, v] of [[0, 0.2], [7, 0.16], [12, 0.13]]) osc('sawtooth', hz(root + iv), t, mute ? Math.min(dur, 0.11) : dur, mute ? v * 0.8 : v, dest, det + iv * 0.4, mute ? 'mute' : null);
  };
  const hit = (t, dur, type, freq, q, vol, pan = 0) => {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
    s.buffer = noise;
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    p.pan.value = pan;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(p).connect(master);
    s.start(t, (t * 7.3) % 0.7);
    s.stop(Math.min(total, t + dur));
  };
  const kick = (t) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(155, t);
    o.frequency.exponentialRampToValueAtTime(46, t + 0.09);
    g.gain.setValueAtTime(1.1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.21);
    hit(t, 0.02, 'highpass', 2500, 0.7, 0.35);
  };
  const snare = (t, v = 1) => {
    hit(t, 0.17, 'highpass', 1500, 0.6, 0.62 * v);
    hit(t, 0.09, 'bandpass', 900, 1, 0.5 * v);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(260, t);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.08);
    g.gain.setValueAtTime(0.5 * v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + 0.12);
  };

  {
    for (const [bar, { S, b }] of bars.entries()) {
      const D = DRUMS[S.beat];
      const t0 = bar * barLen, last = b === S.bars - 1;
      const at = (half) => song.key + S.chords[((b % 4) * 2 + half) % S.chords.length];
      // guitars
      for (let i = 0; i < 8; i++) {
        const c = S.gtr[i];
        if (c === '.') continue;
        let len = 1;
        while (c === 'X' && i + len < 8 && S.gtr[i + len] === '.') len++;
        const root = at(i < 4 ? 0 : 1) + (song.surf ? 12 : 0);
        chord(root > 50 && !song.surf ? root - 12 : root, t0 + i * 2 * step, len * 2 * step * 0.98, c === 'x');
      }
      // bass: driving eighths
      for (let i = 0; i < 8; i++) {
        let n = at(i < 4 ? 0 : 1) - 12;
        while (n < 28) n += 12;
        if (i === 7 && !last) n += 7;
        osc('sawtooth', hz(n), t0 + i * 2 * step, 2 * step * 0.9, 0.42, bassAmp);
        osc('triangle', hz(n), t0 + i * 2 * step, 2 * step * 0.9, 0.3, bassAmp);
      }
      // drums
      for (let i = 0; i < 16; i++) {
        const t = t0 + i * step;
        if (last && i >= 12) {
          snare(t, 0.6 + (i - 12) * 0.12);
          if (i % 2 === 0) kick(t);
          continue;
        }
        if (D.k[i] === 'x') kick(t);
        if (D.s[i] === 'x') snare(t, S.beat === 'build' ? 0.3 + b * 0.18 : 1);
        if (D.h[i] === 'x') hit(t, i % 4 === 2 ? 0.09 : 0.04, 'highpass', 8000, 0.8, S.beat === 'half' ? 0.3 : 0.17, 0.35);
      }
      if (b % 4 === 0 && S.beat !== 'build') hit(t0, 1.1, 'highpass', 5200, 0.5, 0.42, -0.35);
      // lead
      if (S.lead) {
        const line = S.lead[b % S.lead.length];
        for (let i = 0; i < 16; i++) {
          const ch = line[i];
          if (!ch || ch === '.' || ch === '-') continue;
          let len = 1;
          while (i + len < 16 && line[i + len] === '-') len++;
          const deg = parseInt(ch, 16), sc = song.scale;
          const m = song.key + 24 + sc[deg % sc.length] + 12 * Math.floor(deg / sc.length);
          const dur = len * step * 0.96;
          const o = osc('sawtooth', hz(m), t0 + i * step, dur, 0.3, leadAmp);
          osc('square', hz(m), t0 + i * step, dur, 0.12, leadAmp, 6);
          if (len > 3) {
            const l = ctx.createOscillator(), lg = ctx.createGain();
            l.frequency.value = song.surf ? 7 : 5.6;
            lg.gain.setValueAtTime(0, t0 + i * step);
            lg.gain.linearRampToValueAtTime(song.surf ? 30 : 16, t0 + i * step + dur * 0.6);
            l.connect(lg).connect(o.detune);
            l.start(t0 + i * step);
            l.stop(t0 + i * step + dur);
          }
        }
      }
    }
  }
  return ctx.startRendering();
}
