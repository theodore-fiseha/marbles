// Tuning values shared by the server and the browser.
// World scale: 10 units = 1 metre. Marbles are slightly oversized so they read on a phone.

export const MAX_PLAYERS = 5;
export const MIN_PLAYERS = 2;
export const NAME_MAX = 14;

export const MARBLE_RADIUS = 0.24;

export const HOLE = { x: 0, z: 0, radius: 1.5, depth: 0.34 };
export const START_DISTANCE = 20; // 2 metres

export const FIELD = { minX: -18, maxX: 18, minZ: -18, maxZ: 26, cell: 0.2 };

export const BANK_HEIGHT = 1.6; // earth bank around the field, level with the land beyond

export const SHOT = {
  minSpeed: 2,
  maxSpeed: 34,
  minPower: 0.03,
  maxElevation: 60, // degrees
};

export const COLORS = [
  { id: 'cobalt', name: 'Cobalt', hex: '#2f6fde' },
  { id: 'cherry', name: 'Cherry', hex: '#d3263f' },
  { id: 'leaf', name: 'Leaf', hex: '#1f9d57' },
  { id: 'honey', name: 'Honey', hex: '#f0a81c' },
  { id: 'plum', name: 'Plum', hex: '#8b45c9' },
  { id: 'milk', name: 'Milk', hex: '#eef0ec' },
  { id: 'lagoon', name: 'Lagoon', hex: '#19b5b8' },
];

/** 0 = marble has just started moving, 1 = full pull. */
export function powerToSpeed(power) {
  const p = Math.min(1, Math.max(0, power));
  return SHOT.minSpeed + (SHOT.maxSpeed - SHOT.minSpeed) * Math.pow(p, 1.4);
}
