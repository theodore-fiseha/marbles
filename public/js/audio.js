// Small synthesised sounds, so there are no audio files to load.

import { settings } from './settings.js';

let ctx = null;
// Browsers only allow sound after the player has touched the page.
addEventListener('pointerdown', () => {
  const Ctx = window.AudioContext ?? window.webkitAudioContext;
  if (!Ctx) return;
  ctx ??= new Ctx();
  if (ctx.state === 'suspended') ctx.resume();
}, { capture: true });

function tone(freq, length, volume, type = 'sine', slideTo = freq, delay = 0) {
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(slideTo, t + length);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + length);
}

export function play(kind, force = 10) {
  if (!ctx || !settings.sound || ctx.state !== 'running') return;
  const v = Math.min(1, 0.12 + force / 22);
  switch (kind) {
    case 'marble':
      tone(3100, 0.07, 0.3 * v);
      tone(5200, 0.05, 0.18 * v);
      tone(1500, 0.03, 0.2 * v, 'triangle');
      break;
    case 'rock':
      tone(900, 0.06, 0.25 * v, 'triangle', 500);
      tone(2300, 0.03, 0.1 * v);
      break;
    case 'ground':
    case 'wall':
      tone(150, 0.09, 0.35 * v, 'sine', 60);
      break;
    case 'flick':
      tone(420, 0.05, 0.2 * v, 'triangle', 900);
      break;
    case 'turn':
      tone(660, 0.12, 0.12);
      tone(990, 0.2, 0.12, 'sine', 990, 0.1);
      break;
    case 'out':
      tone(400, 0.35, 0.2, 'triangle', 130);
      break;
    case 'win':
      [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 0.16, 'triangle', f, i * 0.12));
      break;
  }
}
