// Player preferences, remembered on this device.

const KEY = 'marbles.settings';
const defaults = { name: '', color: 'cobalt', sound: true, cameraSpeed: 1, quality: 'auto' };

let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(KEY)) ?? {};
} catch { /* private mode */ }

export const settings = { ...defaults, ...saved };

export function save(changes) {
  Object.assign(settings, changes);
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch { /* private mode */ }
}

export function lowQuality() {
  if (settings.quality !== 'auto') return settings.quality === 'low';
  return matchMedia('(pointer: coarse)').matches && (navigator.hardwareConcurrency ?? 4) <= 6;
}
