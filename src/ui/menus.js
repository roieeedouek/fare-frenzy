import { DRIVERS } from '../game/drivers.js';
import { MODES, licenceFor } from '../game/session.js';
import { TRIALS } from '../game/challenges.js';
import { TRICKS } from '../game/tricks.js';
import { money, store } from '../core/util.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Screen stack with shared keyboard, gamepad, mouse and touch navigation. */
export class Menus {
  constructor(root, app) {
    this.root = root;
    this.app = app;
    this.sel = 0;
  }
  show(html, { back, onSel, hold = 0 } = {}) {
    this.app.input.flush(); // the key that opened this screen must not also act on it
    this.readyAt = performance.now() + hold;
    this.root.innerHTML = html;
    this.items = [...this.root.querySelectorAll('[data-go]')];
    this.back = back;
    this.onSel = onSel;
    this.open = true;
    this.items.forEach((b, i) => {
      b.addEventListener('pointerenter', () => this.select(i, true));
      b.addEventListener('click', () => {
        this.app.audio.start();
        this.app.audio.ui(true);
        this.go(b);
      });
    });
    const first = this.items.findIndex((b) => b.dataset.first !== undefined);
    this.select(Math.max(0, first), true);
  }
  hide() {
    this.root.innerHTML = '';
    this.items = [];
    this.open = false;
    this.back = null;
  }
  select(i, quiet) {
    if (!this.items.length) return;
    this.sel = (i + this.items.length) % this.items.length;
    this.items.forEach((b, k) => b.classList.toggle('sel', k === this.sel));
    if (!quiet) this.items[this.sel].scrollIntoView?.({ block: 'nearest' });
    if (!quiet) this.app.audio.ui(false);
    this.onSel?.(this.items[this.sel]);
  }
  go(b) {
    const [fn, arg] = b.dataset.go.split(':');
    this.app[fn](arg);
  }
  update(input) {
    if (!this.open) return;
    if (performance.now() < this.readyAt) return input.flush();
    if (input.hit('down') || input.hit('right')) this.select(this.sel + 1);
    if (input.hit('up') || input.hit('left')) this.select(this.sel - 1);
    const ok = input.hit('ok');
    if (input.hit('back') && !ok) {
      if (this.back) this.app[this.back]();
    } else if (ok && this.items[this.sel]) {
      this.app.audio.start();
      this.app.audio.ui(true);
      this.go(this.items[this.sel]);
    }
  }

  title() {
    const entries = Object.entries(MODES).map(([k, m]) => [`pickMode:${k}`, m.name, m.blurb]);
    entries.push(['schoolMenu', 'Stunt school', 'Fifteen tricks, one lesson each. Watch, then do.'], ['trialsMenu', 'Stunt pier', 'Six trials. Pins, balloons, big air.'], ['help', 'Controls and sound', 'Learn the moves before the moves learn you.']);
    this.show(
      `<section class="title"><h1 class="logo">Fare<span>Frenzy</span></h1><div class="list">${entries.map(([go, n, b]) => `<button class="item" data-go="${go}" data-b="${esc(b)}">${n}</button>`).join('')}</div><div class="hint"></div></section>`,
      {
        onSel: (b) => {
          const k = b.dataset.go.split(':')[1], top = k && store.get('scores.' + k, [])[0];
          this.root.querySelector('.hint').textContent = b.dataset.b + (top && k !== 'cruise' ? ` Best: ${money(top.cash)}.` : '');
        },
      },
    );
  }
  driver(i) {
    const d = DRIVERS[i];
    this.show(
      `<section class="sheet" style="--cut:42%"><div class="col"><h1>${d.name}</h1><p>${d.car}. ${d.line}</p><div class="bars">${Object.entries(d.bars).map(([k, v]) => `<div>${k}<i style="--v:${v}"></i></div>`).join('')}</div>
      <div class="row">${DRIVERS.map((q, k) => `<button class="btn alt" data-go="previewDriver:${k}" ${k === i ? 'data-cur' : ''}>${q.name}</button>`).join('')}</div>
      <div class="row"><button class="btn" data-go="confirmDriver" data-first>Hit the road</button><button class="btn alt" data-go="toTitle">Back</button></div></div></section>`,
      { back: 'toTitle' },
    );
  }
  trials() {
    const done = store.get('trials', {});
    this.show(
      `<section class="sheet" style="--cut:48%"><div class="col"><h1>Stunt pier</h1><div class="trials">${TRIALS.map((t, k) => `<button data-go="startTrial:${k}"><b>${t.name}</b><span>${t.goal} in ${t.time} s</span>${done[t.id] !== undefined ? `<em>Cleared<br>${done[t.id].toFixed(1)} s left</em>` : ''}</button>`).join('')}</div><button class="btn" data-go="toTitle">Back</button></div></section>`,
      { back: 'toTitle' },
    );
  }
  school() {
    const { done } = this.app.school, { book } = this.app, n = TRICKS.filter((t) => done[t.id]).length;
    const next = Math.max(0, TRICKS.findIndex((t) => !done[t.id]));
    this.show(
      `<section class="sheet" style="--cut:58%"><div class="col wide"><h1>Stunt school</h1><p>${n === TRICKS.length ? 'You graduated. Class dismissed.' : `${n} of ${TRICKS.length} lessons learned. The number is how often you pulled it off.`}</p><div class="trials two">${TRICKS.map((t, k) => `<button data-go="startLesson:${k}" ${k === next ? 'data-first' : ''} class="${done[t.id] ? 'done' : ''}"><b>${t.name}</b><em>${done[t.id] ? '✓' : ''}${book[t.id] ? ' x' + book[t.id] : ''}</em></button>`).join('')}</div><p class="how"></p><button class="btn" data-go="toTitle">Back</button></div></section>`,
      {
        back: 'toTitle',
        onSel: (b) => {
          const [go, k] = b.dataset.go.split(':');
          this.root.querySelector('.how').textContent = go === 'startLesson' ? TRICKS[k].how : '';
        },
      },
    );
  }
  help(fromPause) {
    const a = this.app.audio;
    const K = [['W A S D or arrows', 'Drive, brake, reverse'], ['Space', 'Drift. Hold it while you steer'], ['Shift', 'Dash. A burst of speed, recharges fast'], ['E', 'Hop. Clear a car, dodge a bus'], ['F', 'Frenzy mode when the meter is full'], ['H', 'Horn'], ['R', 'Back to the road'], ['C', 'Change camera'], ['N and M', 'Next song, mute'], ['Esc', 'Pause']];
    this.show(
      `<section class="sheet" style="--cut:52%"><div class="col"><h1>Controls</h1><div class="keys">${K.map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('')}</div>
      <p>Stop inside a passenger's ring to pick them up, then stop in the green zone. Ring colours run red, orange, yellow, green from short trip to epic. Chain stunts without crashing to multiply tips. Drift is also the trick button: the stunt school teaches all fifteen moves. Gamepads work too.</p>
      <label class="vol">Music<input type="range" min="0" max="1" step="0.05" value="${a.musicVol}"></label>
      <div class="row"><button class="btn alt" data-go="toggleQuality">Graphics: ${this.app.qualityName()}</button><button class="btn" data-first data-go="${fromPause ? 'pauseMenu' : 'toTitle'}">Back</button></div></div></section>`,
      { back: fromPause ? 'pauseMenu' : 'toTitle' },
    );
    this.root.querySelector('input').addEventListener('input', (e) => a.setMusicVol(+e.target.value));
    this.helpFrom = fromPause;
  }
  pause(from) {
    const quit = { trial: ['trialsMenu', 'All trials'], school: ['schoolMenu', 'All lessons'] }[from] || ['toTitle', 'Quit to title'];
    this.show(`<section class="sheet" style="--cut:36%"><div class="col"><h1>Paused</h1><div class="list"><button class="item" data-go="resume">Resume</button><button class="item" data-go="restart">Restart</button><button class="item" data-go="helpPause">Controls and sound</button><button class="item" data-go="${quit[0]}">${quit[1]}</button></div></div></section>`, { back: 'resume' });
  }
  over(S) {
    const [, cls, color] = licenceFor(S.cash);
    const list = store.get('scores.' + S.modeId, []);
    const rows = [['Fares delivered', S.fares], ['Lightning drop-offs', S.stats.light], ['Best fare', money(S.bestFare)], ['Best combo', 'x' + S.bestCombo], ['Tricks', S.flips], ['Longest jump', Math.round(S.bestAir) + ' m'], ['Close shaves', S.stats.near], ['Fares lost', S.stats.lost]];
    this.show(
      `<section class="sheet" style="--cut:47%"><div class="col"><h1>${S.rank === 1 && S.cash > 0 ? 'New record!' : 'Shift over'}</h1><div class="total">${money(S.cash)}</div><div class="results">${rows.map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('')}</div>
      <p>${list.length > 1 ? 'Top shifts: ' + list.slice(0, 5).map((e) => `${esc(e.driver)} ${money(e.cash)}`).join(', ') : ''}</p>
      <div class="row"><button class="btn" data-go="restart" data-first>Go again</button><button class="btn alt" data-go="toTitle">Title</button></div></div>
      <div class="licence"><header>Fare Frenzy cab licence</header><dl><dt>Driver</dt><dd>${esc(S.g.taxi.driver.name)}</dd><dt>Cab</dt><dd>${esc(S.g.taxi.driver.car)}</dd></dl><b class="${cls.length > 1 ? 'wide' : ''}" style="color:${color}">${cls}</b></div></section>`,
      { back: 'toTitle', hold: 900 },
    );
  }
  trialOver(T) {
    const next = T.k + 1 < TRIALS.length;
    this.show(
      `<section class="sheet" style="--cut:40%"><div class="col"><h1>${T.ok ? 'Cleared!' : 'Out of time'}</h1><p>${T.ok ? `${T.clock.toFixed(1)} seconds to spare.${T.record ? ' Personal best.' : ''}` : T.T.tip}</p><div class="list">${T.ok && next ? `<button class="item" data-go="startTrial:${T.k + 1}">Next: ${TRIALS[T.k + 1].name}</button>` : ''}<button class="item" data-go="startTrial:${T.k}">Try again</button><button class="item" data-go="trialsMenu">All trials</button></div></div></section>`,
      { back: 'trialsMenu', hold: 700 },
    );
  }
}
