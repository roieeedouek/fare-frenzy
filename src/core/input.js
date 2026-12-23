// Keyboard, gamepad and touch, merged into one control state.
const BIND = {
  left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'],
  drift: ['Space'], dash: ['ShiftLeft', 'ShiftRight'], hop: ['KeyE', 'KeyJ'], frenzy: ['KeyF', 'KeyQ'], horn: ['KeyH'],
  reset: ['KeyR'], camera: ['KeyC'], music: ['KeyN'], mute: ['KeyM'], pause: ['Escape', 'KeyP'], ok: ['Enter', 'Space'], back: ['Escape', 'Backspace'],
};
const codes = {};
for (const [k, v] of Object.entries(BIND)) for (const c of v) (codes[c] ||= []).push(k);

export class Input {
  constructor() {
    this.held = {};
    this.edge = {};
    this.touch = {};
    this.pad = {};
    this.lastDevice = 'keys';
    addEventListener('keydown', (e) => {
      const a = codes[e.code];
      if (!a || e.metaKey) return;
      if (e.target.tagName !== 'INPUT') e.preventDefault();
      this.lastDevice = 'keys';
      if (e.repeat) return;
      for (const k of a) {
        this.held[k] = true;
        this.edge[k] = true;
      }
    });
    addEventListener('keyup', (e) => {
      for (const k of codes[e.code] || []) this.held[k] = false;
    });
    addEventListener('blur', () => (this.held = {}));
  }
  press(k) {
    this.edge[k] = true;
  }
  poll() {
    const p = [...(navigator.getGamepads?.() || [])].find((g) => g && g.connected && g.buttons.length > 9);
    const b = (i) => !!p?.buttons[i]?.pressed;
    const val = (i) => p?.buttons[i]?.value || 0;
    const now = p
      ? { x: Math.abs(p.axes[0]) > 0.12 ? p.axes[0] : 0, throttle: val(7), brake: val(6), drift: b(2) || b(5), dash: b(1), hop: b(0), frenzy: b(3), horn: b(10), reset: b(8), pause: b(9), ok: b(0), back: b(1), up: b(12) || p.axes[1] < -0.6, down: b(13) || p.axes[1] > 0.6, left: b(14) || p.axes[0] < -0.6, right: b(15) || p.axes[0] > 0.6, camera: b(4) }
      : {};
    for (const k in now) if (now[k] === true && !this.pad[k]) this.edge[k] = true;
    if (Object.values(now).some((v) => v === true || v > 0.3)) this.lastDevice = 'pad';
    this.pad = now;
  }
  /** One-shot press since the last call. */
  hit(k) {
    const v = this.edge[k];
    this.edge[k] = false;
    return !!v;
  }
  flush() {
    this.edge = {};
  }
  drive() {
    const h = this.held, p = this.pad, t = this.touch;
    const steer = (h.right || t.right ? 1 : 0) - (h.left || t.left ? 1 : 0) + (p.x || 0);
    return {
      steer: Math.max(-1, Math.min(1, steer)),
      throttle: Math.max(h.up ? 1 : 0, p.throttle || 0, t.on && !t.brake ? 1 : 0),
      brake: Math.max(h.down ? 1 : 0, p.brake || 0, t.brake ? 1 : 0),
      drift: !!(h.drift || p.drift || t.drift),
      dash: this.hit('dash'),
      hop: this.hit('hop'),
    };
  }
}
