// The trick book: every move the cab knows, what it pays and how the stunt school teaches it.
// The PS5 version reads this same list, exported by ps5/tools/page.js.

/** `demo` is what the instructor presses: "up 0 4" holds from 0 to 4 s, "hop .8" is a tap.
 *  `at` is where the lesson starts in the school yard: x, z, heading and speed. */
export const TRICKS = [
  { id: 'boost', name: 'Slide boost', pts: 6, how: 'Hold Drift and steer until the tyres glow. Let go of Drift to shoot forward.', keys: 'up steer drift', at: [46, -70, 0, 20], demo: 'up 0 3; drift .4 1.6; right .4 1.3' },
  { id: 'chain', name: 'Double dash', pts: 7, how: 'Dash. When the Dash bar flashes, press Dash again. Three in a row is the limit.', keys: 'up dash', at: [0, -130, 0, 10], demo: 'up 0 4; dash .6; dash 1.35; dash 2.1' },
  { id: 'launch', name: 'Hot launch', pts: 6, how: 'Stand still. Hold Gas and Brake until the tyres smoke, then let go of Brake.', keys: 'up down', at: [0, -110, 0, 0], demo: 'up .4 4; down .4 1.7' },
  { id: 'front', name: 'Front flip', pts: 11, how: 'Hop, then tap Drift in the air. Land on your wheels.', keys: 'up drift hop', at: [0, -120, 0, 20], demo: 'up 0 3; hop 1; drift 1.08 1.25' },
  { id: 'backflip', name: 'Back flip', pts: 12, how: 'Hop, then hold Brake and tap Drift in the air.', keys: 'down drift hop', at: [0, -120, 0, 20], demo: 'up 0 1; hop 1; down 1.04 1.4; drift 1.1 1.25; up 1.7 3' },
  { id: 'spin', name: 'Whirl', pts: 9, how: 'Hop, then steer and tap Drift in the air. Off a big ramp, hold Drift to keep whirling.', keys: 'steer drift hop', at: [0, -120, 0, 20], demo: 'up 0 3; hop 1; right 1.04 1.4; drift 1.1 1.25' },
  { id: 'roll', name: 'Barrel roll', pts: 12, how: 'Hop, then steer and press Dash in the air.', keys: 'steer dash hop', at: [0, -120, 0, 20], demo: 'up 0 3; hop 1; right 1.04 1.4; dash 1.1' },
  { id: 'slam', name: 'Meteor slam', pts: 8, how: 'In the air, hold Brake and press Hop. You drop like a rock and nearby cars go flying.', keys: 'down hop', at: [0, -120, 0, 20], demo: 'up 0 1; hop 1; down 1.1 1.5; hop 1.28; up 1.8 3' },
  { id: 'wheelie', name: 'Wheelie', pts: 7, how: 'Drive straight. Hold Drift and press Dash, then keep holding Drift.', keys: 'up drift dash', at: [0, -130, 0, 16], demo: 'up 0 4; drift .7 3; dash .9' },
  { id: 'tilt', name: 'Two-wheeler', pts: 9, how: 'Start a drift, then press Hop. Keep holding Drift to stay up on two wheels.', keys: 'up steer drift hop', at: [36, -125, 0, 20], demo: 'up 0 3.6; drift .5 3; right .5 .95; hop .85; left 1 1.45' },
  { id: 'switch', name: 'Switchback', pts: 7, how: 'In a drift, steer hard the other way until the slide swings across.', keys: 'up steer drift', at: [48, -70, 0, 20], demo: 'up 0 3; drift .4 2.15; right .4 1.15; left 1.15 2.15' },
  { id: 'flick', name: 'Reverse flick', pts: 12, how: 'Drive backwards fast. Hold Drift and steer to whip round, then hit the Gas.', keys: 'up down steer drift', at: [0, 60, 0, 0], demo: 'down .2 1.7; drift 1.7 1.9; right 1.6 1.9; up 1.95 4' },
  { id: 'backfire', name: 'Backfire', pts: 4, how: 'Standing still or rolling backwards, hold Brake and press Dash.', keys: 'down dash', at: [0, 90, 0, 0], demo: 'down .4 2.4; dash .7' },
  { id: 'wall', name: 'Wall kick', pts: 12, how: 'Slide along a wall and press Hop while you touch it.', keys: 'up steer hop', at: [-54, -110, -0.2, 24], demo: 'up 0 3; hop 1.35' },
  { id: 'draft', name: 'Slipstream', pts: 8, how: 'Tuck in close behind a moving car. The air it moves refills Dash and slings you past.', keys: 'up steer', at: [40, -112, 0, 20], demo: 'up 0 .55; up 1.5 1.65; up 2.5 4; left 2.6 2.8; right 3 3.2' },
  { id: 'medley', name: 'Graduation', pts: 0, how: 'Do five different tricks in one go. Do not crash, and leave no more than 7 seconds between them.', keys: 'up down steer drift dash hop', at: [0, -130, 0, 10], demo: '' },
];
/** The paint each trick leaves on the road. */
export const PAINT = ['#ff2fa8', '#19e3ff', '#ffd21f', '#39e36b', '#8f5bff', '#ff6a2a'];
/** Slides glow through these as they charge up. */
export const GLOW = ['#17130d', '#19e3ff', '#ff2fa8', '#ffd21f'];
export const paintOf = (id) => PAINT[Math.max(0, TRICKS.findIndex((t) => t.id === id)) % PAINT.length];
export const trickById = Object.fromEntries(TRICKS.map((t) => [t.id, t]));
/** Successful goes that finish a lesson. */
export const NEED = 2;

/** "up 0 3; hop 1" as [{ act, from, to }]. */
export function parseDemo(s) {
  return s.split(';').filter((q) => q.trim()).map((q) => {
    const [act, from, to] = q.trim().split(/\s+/);
    return { act, from: +from, to: to === undefined ? -1 : +to };
  });
}
/** The instructor's hands at time t; taps fire on the frame that passes them. */
export function demoAt(list, t, dt) {
  const on = (a) => list.some((q) => q.act === a && q.to >= 0 && t >= q.from && t < q.to);
  const tap = (a) => list.some((q) => q.act === a && q.to < 0 && t >= q.from && t - dt < q.from);
  return { throttle: +on('up'), brake: +on('down'), steer: on('right') - on('left'), drift: on('drift'), dash: tap('dash'), hop: tap('hop') };
}
export const demoLength = (list) => list.reduce((m, q) => Math.max(m, q.from + 1, q.to + 0.7), 0);
