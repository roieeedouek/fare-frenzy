export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
/** Frame-rate independent approach factor. */
export const damp = (k, dt) => 1 - Math.exp(-k * dt);
export const wrapAngle = (a) => {
  a = (a + Math.PI) % TAU;
  return a < 0 ? a + Math.PI : a - Math.PI;
};
export const dist2d = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

/** Small deterministic PRNG (mulberry32) with helpers. */
export function makeRng(seed) {
  let s = seed >>> 0;
  const r = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (a, b) => a + (b - a) * r();
  r.int = (a, b) => Math.floor(a + (b - a + 1) * r());
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  r.chance = (p) => r() < p;
  return r;
}

export const money = (n) => '$' + Math.round(n).toLocaleString('en-US');

export const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('farefrenzy.' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem('farefrenzy.' + key, JSON.stringify(value));
    } catch {
      /* storage may be blocked; the game works without it */
    }
  },
};
