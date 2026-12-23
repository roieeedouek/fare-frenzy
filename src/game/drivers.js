export const DRIVERS = [
  {
    id: 'zee', name: 'Zee', car: "'59 Goldfin", line: 'Grew up on the hill streets. Has never seen a red light.',
    bars: { Speed: 4, Accel: 4, Grip: 3, Muscle: 3 },
    stats: { top: 54, accel: 25, turn: 1.0, grip: 1.0, mass: 1.5 },
    cab: { paint: '#ffc400', accent: '#ff4b33', seat: '#e23b2e', k: { fins: 0.34, rear: 2.75 } },
    person: { skin: '#e8b48c', hair: '#19c98a', style: 'spiky', top: '#ffffff', bottom: '#2f4a7a', glasses: '#17131f' }, voice: 200,
  },
  {
    id: 'roxy', name: 'Roxy Volt', car: 'Voltage GT', line: 'Bass player. Brakes late, on everything.',
    bars: { Speed: 5, Accel: 3, Grip: 4, Muscle: 2 },
    stats: { top: 58, accel: 22.5, turn: 1.06, grip: 1.08, mass: 1.25 },
    cab: { paint: '#ffcf1a', accent: '#17131f', seat: '#17131f', k: { style: 'gt', belt: 0.92, front: 2.6, scoop: true, spoiler: true, width: 2.06, wheel: 0.4 } },
    person: { skin: '#f3c9a5', hair: '#ff2f8e', style: 'long', top: '#17131f', bottom: '#17131f', sleeves: false }, voice: 270,
  },
  {
    id: 'moe', name: 'Big Moe', car: 'Dune Hauler', line: 'Retired wrestler. Traffic moves for Moe.',
    bars: { Speed: 3, Accel: 4, Grip: 3, Muscle: 5 },
    stats: { top: 51, accel: 27, turn: 0.96, grip: 0.96, mass: 3 },
    cab: { paint: '#ffb700', accent: '#19c3b2', seat: '#19776d', k: { wheel: 0.52, tyre: 0.4, lift: 0.2, width: 2.14, cage: true, wf: 1.55, wr: 1.5 } },
    person: { skin: '#7a4a2c', style: 'bald', beard: '#1a1210', top: '#ff8a1f', bottom: '#3a3f4b', build: 1.4, sleeves: false }, voice: 115,
  },
  {
    id: 'kiko', name: 'DJ Kiko', car: 'E-Wave', line: 'Zero emissions. Infinite volume.',
    bars: { Speed: 3, Accel: 5, Grip: 5, Muscle: 2 },
    stats: { top: 52, accel: 30, turn: 1.12, grip: 1.15, mass: 1.2 },
    cab: { paint: '#ffd62e', accent: '#19e3ff', seat: '#f4f4f8', k: { style: 'ev', neon: 0x19e3ff, belt: 0.98, wheel: 0.42 } },
    person: { skin: '#a5673f', hair: '#22140c', style: 'afro', top: '#8f6bff', bottom: '#f4f4f4', glasses: '#19e3ff' }, voice: 235,
  },
];
