import { money, clamp } from '../core/util.js';
import * as L from '../world/layout.js';
import { TRICKS } from '../game/tricks.js';

const el = (tag, cls, html = '') => {
  const e = document.createElement(tag);
  e.className = cls;
  e.innerHTML = html;
  return e;
};
/** What the lesson card calls each control, and the key or button that does it. */
const KEYS = [['up', 'Gas', 'W', 'R2'], ['down', 'Brake', 'S', 'L2'], ['left', 'Steer', 'A', '◀'], ['right', '', 'D', '▶'], ['drift', 'Drift', 'Space', '■'], ['dash', 'Dash', 'Shift', '●'], ['hop', 'Hop', 'E', '✕']];
const face = (m) => `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="${m > 0.55 ? '#ffc400' : m > 0.25 ? '#ff9a1f' : '#ff4b33'}"/><circle cx="11" cy="13" r="2.4" fill="#17130d"/><circle cx="21" cy="13" r="2.4" fill="#17130d"/><path d="M8 ${m > 0.55 ? 19 : m > 0.25 ? 22 : 25} Q16 ${m > 0.55 ? 28 : m > 0.25 ? 22 : 17} 24 ${m > 0.55 ? 19 : m > 0.25 ? 22 : 25}" stroke="#17130d" stroke-width="3" fill="none"/></svg>`;

export class Hud {
  constructor(root) {
    this.root = root;
    const add = (n) => (root.appendChild(n), n);
    this.clock = add(el('div', 'clock out', '<small>TIME</small><b></b>'));
    this.clockN = this.clock.querySelector('b');
    this.add = add(el('div', 'addtime out'));
    this.cash = add(el('div', 'cash out', '<b>$0</b><span></span>'));
    this.dest = add(el('div', 'dest', '<b></b><span></span>'));
    this.rider = add(el('div', 'rider', '<header><i></i><span></span></header><div class="bar"><i></i></div><div class="fig"><span></span><span></span></div><div class="ask"></div>'));
    this.riderEl = { face: this.rider.querySelector('header i'), name: this.rider.querySelector('header span'), bar: this.rider.querySelector('.bar i'), fig: this.rider.querySelectorAll('.fig span'), ask: this.rider.querySelector('.ask') };
    this.stuntBox = add(el('div', 'stunt out'));
    this.pops = add(el('div', 'pops'));
    this.paidBox = add(el('div', 'paid out'));
    this.sayBox = add(el('div', 'say'));
    this.map = add(el('div', 'map', '<canvas width="250" height="250"></canvas>'));
    this.mapG = this.map.firstChild.getContext('2d');
    this.meters = add(el('div', 'meters', '<div class="meter fz"><i></i><span>Frenzy <b></b></span></div><div class="meter ds"><i></i><span>Dash <b></b></span></div>'));
    this.fz = this.meters.children[0];
    this.ds = this.meters.children[1];
    const arc = 'M 38 160 A 80 80 0 1 1 162 160';
    this.speed = add(el('div', 'speed', `<svg viewBox="0 0 200 200"><circle cx="100" cy="108" r="88" fill="rgba(23,19,13,.72)"/><path d="${arc}" fill="none" stroke="#fff3" stroke-width="16"/><path class="sp" d="${arc}" fill="none" stroke="#ffc400" stroke-width="16" pathLength="100" stroke-dasharray="0 200"/></svg><div class="num out">0</div><div class="unit out">MPH</div>`));
    this.arc = this.speed.querySelector('.sp');
    this.num = this.speed.querySelector('.num');
    this.count = add(el('div', 'count out'));
    this.trialBox = add(el('div', 'trial'));
    this.now = add(el('div', 'now'));
    this.airBox = add(el('div', 'air out'));
    this.card = add(el('div', 'lesson', `<header><i></i><b></b><em></em></header><p></p><div class="caps">${KEYS.map(([k, n]) => `<div data-k="${k}"><kbd></kbd><small>${n}</small></div>`).join('')}</div><footer></footer>`));
    this.caps = [...this.card.querySelectorAll('.caps div')];
    this.drawBase();
    this.cache = {};
  }
  show(on, trial = false) {
    this.root.hidden = !on;
    this.map.hidden = this.cash.hidden = trial;
    this.clock.hidden = trial;
    this.fz.hidden = trial;
    this.trialBox.hidden = !trial;
    this.card.hidden = true;
    this.airBox.innerHTML = '';
    this.count.innerHTML = '';
    this.pops.innerHTML = this.stuntBox.innerHTML = this.paidBox.innerHTML = '';
    this.sayBox.classList.remove('on');
  }
  set(k, node, v) {
    if (this.cache[k] !== v) {
      this.cache[k] = v;
      node.textContent = v;
    }
  }
  // ------------------------------------------------------------- one-shots
  pop(text, color = '#fff', big = false) {
    const d = el('div', 'out' + (big ? ' big' : ''));
    d.textContent = text;
    d.style.color = color;
    this.pops.prepend(d);
    while (this.pops.children.length > 3) this.pops.lastChild.remove();
    setTimeout(() => d.remove(), big ? 2300 : 1700);
  }
  /** Tricks as they happen in the air, before the landing makes them count. */
  flash(names) {
    const d = el('div', '');
    d.textContent = names[names.length - 1] + (names.length > 1 ? '  x' + names.length : '');
    this.airBox.replaceChildren(d);
    setTimeout(() => d.remove(), 900);
  }
  stunt(name, combo, tip) {
    const d = el('div', name.length > 34 ? 'tiny' : name.length > 20 ? 'small' : '', '<b></b><span></span>');
    d.firstChild.textContent = name;
    d.lastChild.textContent = `${combo > 1 ? 'x' + combo + '  ' : ''}${tip}`;
    this.stuntBox.replaceChildren(d);
    clearTimeout(this.st);
    this.st = setTimeout(() => d.remove(), 1500);
  }
  paid(grade, color, total, tips) {
    const d = el('div', '', '<b></b><strong></strong>');
    d.firstChild.textContent = grade;
    d.firstChild.style.color = color;
    d.lastChild.textContent = money(total);
    this.paidBox.replaceChildren(d);
    setTimeout(() => d.remove(), 2300);
  }
  time(t) {
    this.add.textContent = t;
    this.add.animate([{ transform: 'translateY(20px) scale(1.7)', opacity: 0 }, { transform: 'none', opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.75 }, { transform: 'translateY(-26px)', opacity: 0 }], { duration: 1900 });
  }
  say(who, text) {
    this.sayBox.innerHTML = '<em></em><span></span>';
    this.sayBox.firstChild.textContent = who + ':';
    this.sayBox.lastChild.textContent = text;
    this.sayBox.classList.add('on');
    clearTimeout(this.sy);
    this.sy = setTimeout(() => this.sayBox.classList.remove('on'), 2600);
  }
  counter(t) {
    const d = el('div', '');
    d.textContent = t;
    this.count.replaceChildren(d);
    setTimeout(() => d.remove(), 950);
  }
  song(name) {
    this.now.textContent = 'Now playing: ' + name;
    this.now.classList.add('on');
    clearTimeout(this.nw);
    this.nw = setTimeout(() => this.now.classList.remove('on'), 3200);
  }
  // ------------------------------------------------------------ continuous
  fare(r) {
    this.dest.hidden = this.rider.hidden = !r;
    if (!r) return;
    this.dest.firstChild.textContent = r.dest.name;
    this.riderEl.name.textContent = r.c.rider.kind;
    this.riderEl.ask.hidden = !r.request;
    if (r.request) {
      this.riderEl.ask.textContent = r.request.text;
      this.riderEl.ask.className = 'ask';
    }
  }
  update(S, taxi, dt) {
    const t = S.clock;
    this.set('clock', this.clockN, t === Infinity ? 'FREE' : t >= 100 ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : t.toFixed(t < 10 ? 1 : 0));
    this.clock.classList.toggle('low', t < 10);
    this.shown = S.cash < (this.shown || 0) ? S.cash : (this.shown || 0) + (S.cash - (this.shown || 0)) * Math.min(1, dt * 7);
    this.set('cash', this.cash.firstChild, money(S.cash - this.shown < 1 ? S.cash : this.shown));
    this.set('sub', this.cash.lastChild, S.chainT > 0 ? `NEXT FARE +${Math.min(S.chain + 1, 5) * 10}%  ${S.chainT.toFixed(1)}` : S.combo > 1 ? `COMBO x${S.combo}` : S.fares ? `${S.fares} ${S.fares === 1 ? 'FARE' : 'FARES'}` : '');
    const r = S.ride;
    if (r?.dest) {
      const d = Math.hypot(taxi.pos.x - r.dest.zone.x, taxi.pos.z - r.dest.zone.z);
      this.set('dd', this.dest.lastChild, `${Math.round(d)} m`);
      const k = clamp(r.time / r.limit, 0, 1);
      this.riderEl.bar.style.transform = `scaleX(${k})`;
      this.riderEl.bar.style.background = k > 0.42 ? '#39e36b' : k > 0.17 ? '#ffc400' : '#ff3b1d';
      this.set('f1', this.riderEl.fig[0], 'Fare ' + money(r.value));
      this.set('f2', this.riderEl.fig[1], 'Tips ' + money(r.tips));
      const mood = Math.min(r.mood, k * 1.6), mk = mood > 0.55 ? 2 : mood > 0.25 ? 1 : 0;
      if (this.cache.face !== mk) {
        this.cache.face = mk;
        this.riderEl.face.innerHTML = face(mood);
      }
      if (r.request?.done) this.riderEl.ask.classList.add('done');
    }
    const f = S.frenzy ? S.frenzyT / 9 : S.meter;
    this.fz.firstChild.style.transform = `scaleX(${f})`;
    this.fz.classList.toggle('full', f >= 1 || S.frenzy);
    this.set('fk', this.fz.querySelector('b'), S.frenzy ? 'x2' : f >= 1 ? 'press F' : '');
    this.gauges(taxi);
  }
  gauges(taxi) {
    const mph = Math.abs(taxi.speed) * 2.237;
    this.set('mph', this.num, String(Math.round(mph)));
    this.arc.setAttribute('stroke-dasharray', `${clamp(mph / 160, 0, 1) * 100} 200`);
    this.arc.setAttribute('stroke', taxi.dashTime > 0 ? '#ff2fa8' : mph > 110 ? '#ff3b1d' : '#ffc400');
    this.ds.firstChild.style.transform = `scaleX(${taxi.dashCharge})`;
    this.ds.classList.toggle('full', taxi.dashCharge >= 1);
    this.ds.classList.toggle('link', taxi.linkOpen);
    this.set('dk', this.ds.querySelector('b'), taxi.linkOpen ? 'AGAIN!' : taxi.dashCharge >= 1 ? 'Shift' : '');
  }
  /** The stunt school's card: what to do, and the controls lighting up as they are used. */
  lesson(S) {
    const { T } = S, pad = S.g.input.lastDevice === 'pad', c = S.g.ctl || {}, card = this.card;
    this.trialBox.hidden = true;
    card.hidden = false;
    const key = T.id + pad;
    if (this.cache.lesson !== key) {
      this.cache.lesson = key;
      card.querySelector('header i').textContent = `${S.k + 1} / ${TRICKS.length}`;
      card.querySelector('header b').textContent = T.name;
      card.querySelector('p').textContent = T.how;
      const want = T.keys.replace('steer', 'left right').split(' ');
      this.caps.forEach((n, i) => {
        n.classList.toggle('off', !want.includes(KEYS[i][0]));
        n.firstChild.textContent = KEYS[i][pad ? 3 : 2];
      });
    }
    this.set('lm', card.querySelector('header em'), S.showing ? 'WATCH' : `${'●'.repeat(Math.min(S.count, S.need))}${'○'.repeat(Math.max(0, S.need - S.count))}`);
    card.classList.toggle('demo', S.showing);
    this.set('lf', card.querySelector('footer'), S.showing ? `${pad ? '✕' : 'E'}: skip to your turn` : S.demo.length ? `${pad ? '▲' : 'F'}: watch again     ${pad ? 'Share' : 'R'}: start over` : `${pad ? 'Share' : 'R'}: start over`);
    const down = { up: c.throttle > 0.2, down: c.brake > 0.2, left: c.steer < -0.25, right: c.steer > 0.25, drift: c.drift, dash: c.dash, hop: c.hop };
    this.caps.forEach((n, i) => {
      const k = KEYS[i][0];
      // taps last one frame, so let them glow for a moment
      if (down[k]) this.lit = { ...this.lit, [k]: performance.now() };
      n.classList.toggle('on', performance.now() - (this.lit?.[k] || -1e9) < 170);
    });
  }
  trial(T) {
    const v = T.live ?? T.progress;
    const p = { jump: `${Math.round(v)} / 75 m`, pins: `${v} / 10 pins`, pop: `${v} / 16 balloons`, drift: `${Math.round(v)} / 300 m`, rope: 'Reach the ring', hop: 'Reach the ring' }[T.T.id];
    const html = `<b>${T.clock.toFixed(1)}</b>${T.used ? p : T.T.goal}`;
    if (this.cache.trial !== html) this.trialBox.innerHTML = this.cache.trial = html;
  }
  // --------------------------------------------------------------- minimap
  drawBase() {
    const S = (this.S = 0.8), pad = 230;
    const w = L.X1 - L.X0 + pad * 2, h = L.Z1 - L.Z0 + pad * 2;
    this.ox = L.X0 - pad;
    this.oz = L.Z0 - pad;
    const c = (this.base = document.createElement('canvas'));
    c.width = w * S;
    c.height = h * S;
    const g = c.getContext('2d');
    g.scale(S, S);
    g.translate(-this.ox, -this.oz);
    g.fillStyle = '#39a9d6';
    g.fillRect(this.ox, this.oz, w, h);
    g.fillStyle = '#79b357';
    g.fillRect(L.BEACH_EDGE, this.oz, w, L.Z0 - L.CURB - this.oz);
    g.fillRect(L.X1 + L.CURB, this.oz, pad, h);
    g.fillStyle = '#ffe0a0';
    g.fillRect(L.BEACH_EDGE - 36, L.Z0 - L.CURB, 60, L.QUAY_EDGE - L.Z0 + L.CURB);
    g.fillStyle = '#e9e2d2';
    g.fillRect(L.BEACH_EDGE, L.Z0 - L.CURB, L.X1 + L.CURB - L.BEACH_EDGE, L.QUAY_EDGE - L.Z0 + L.CURB);
    const col = { P: '#7cc653', V: '#f3c9b8', R: '#d7e3b5', F: '#a9cf85', O: '#a9cf85', D: '#c3d3e6', S: '#e2d6c0', B: '#fbe3ad', C: '#ecd2ae', W: '#c9c3b8', L: '#b9bbc6' };
    for (let j = 0; j < L.ROWS - 1; j++) for (let i = 0; i < L.COLS - 1; i++) {
      g.fillStyle = col[L.DISTRICT[j][i]];
      g.fillRect(L.colX[i] + 9, L.rowZ[j] + 9, L.colX[i + 1] - L.colX[i] - 18, L.rowZ[j + 1] - L.rowZ[j] - 18);
    }
    g.lineCap = 'round';
    for (const [lw, c2] of [[21, '#17130d'], [15, '#fff']]) {
      g.strokeStyle = c2;
      g.lineWidth = lw;
      g.beginPath();
      for (const e of L.edges) {
        e.pts.forEach((p, k) => (k ? g.lineTo(p.x, p.z) : g.moveTo(p.x, p.z)));
      }
      g.stroke();
    }
    const pz = L.landmarkById.pier.zone.z;
    g.fillStyle = '#c98f55';
    g.fillRect(L.BEACH_EDGE - 118, pz - 13, 118, 26);
  }
  drawMap(taxi, S, customers) {
    const g = this.mapG, R = 125, z = 0.62;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#39a9d6';
    g.fillRect(0, 0, 250, 250);
    g.translate(R, R + 26);
    g.rotate(taxi.yaw + Math.PI);
    g.scale(z, z);
    g.translate(-taxi.pos.x, -taxi.pos.z);
    g.drawImage(this.base, this.ox, this.oz, this.base.width / this.S, this.base.height / this.S);
    const dot = (x, y, r, c, ring = '#17130d', edge = 3.4) => {
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fillStyle = ring;
      g.fill();
      g.beginPath();
      g.arc(x, y, r - edge, 0, 7);
      g.fillStyle = c;
      g.fill();
    };
    if (S.ride?.route) {
      const p = S.ride.route;
      g.beginPath();
      g.moveTo(taxi.pos.x, taxi.pos.z);
      for (let i = 1; i < p.length; i++) g.lineTo(p[i].x, p[i].z);
      g.strokeStyle = '#17130d';
      g.lineWidth = 15;
      g.lineJoin = 'round';
      g.stroke();
      g.strokeStyle = '#ff2fa8';
      g.lineWidth = 9;
      g.stroke();
      const d = S.ride.dest.zone;
      dot(d.x, d.z, 17 + Math.sin(S.elapsed * 6) * 4, '#39e36b');
    } else for (const c of customers.active) dot(c.spot.cx, c.spot.cz, c.tier > 1 || c.party ? 12 : 10, c.color, '#17130d', 2.6);
    // off-map pointer
    const tgt = S.ride?.dest?.zone;
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (tgt) {
      const a = taxi.yaw + Math.PI, dx = (tgt.x - taxi.pos.x) * z, dy = (tgt.z - taxi.pos.z) * z;
      const px = dx * Math.cos(a) - dy * Math.sin(a), py = dx * Math.sin(a) + dy * Math.cos(a);
      const l = Math.hypot(px, py + 26);
      if (l > 112) {
        g.beginPath();
        g.arc(R + (px / l) * 108, R + ((py + 26) / l) * 108, 11, 0, 7);
        g.fillStyle = '#39e36b';
        g.fill();
        g.lineWidth = 4;
        g.strokeStyle = '#17130d';
        g.stroke();
      }
    }
    g.translate(R, R + 26);
    g.beginPath();
    g.moveTo(0, -15);
    g.lineTo(11, 11);
    g.lineTo(0, 5);
    g.lineTo(-11, 11);
    g.closePath();
    g.fillStyle = '#ff3b1d';
    g.lineWidth = 6;
    g.strokeStyle = '#17130d';
    g.stroke();
    g.fill();
  }
}
