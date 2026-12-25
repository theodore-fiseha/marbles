// Ground and marble textures, painted at start-up. Colours come from the reference
// photo: wet brown sand with slate, ivory, ochre and brick-red pebbles.

import * as THREE from 'three';
import { makeRng } from '/shared/terrain.js';

export const STONES = ['#5d6a6b', '#737b76', '#8d8a7c', '#d9d0b8', '#c9b48a', '#b98b3f', '#7a4a38', '#b5482a', '#54605a', '#a39a86', '#3f4a4d'];
export const ROCKS = ['#66726f', '#7c837c', '#96917f', '#c9bea2', '#a8936a', '#7d5443', '#5a655f', '#4a5557', '#93624c'];

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

export function groundTexture(size) {
  const [c, g] = canvas(size);
  const rng = makeRng(42);
  g.fillStyle = '#8f7350';
  g.fillRect(0, 0, size, size);

  // Paint something so that it wraps around the tile edges.
  const wrap = (x, y, r, draw) => {
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      if (x + ox > -r && x + ox < size + r && y + oy > -r && y + oy < size + r) draw(x + ox, y + oy);
    }
  };
  for (let i = 0; i < 90; i++) {
    const x = rng() * size, y = rng() * size, r = size * (0.05 + rng() * 0.12);
    const dark = rng() < 0.5;
    wrap(x, y, r, (px, py) => {
      const grad = g.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, dark ? 'rgba(72,54,34,.16)' : 'rgba(176,146,104,.16)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  // Sand grain
  const img = g.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rng() + rng() - 1) * 46;
    img.data[i] += n;
    img.data[i + 1] += n * 0.92;
    img.data[i + 2] += n * 0.78;
  }
  g.putImageData(img, 0, 0);
  // Grit, lit from the upper right like the photo
  const u = size / 1024;
  for (let i = 0; i < 3800; i++) {
    const x = rng() * size, y = rng() * size, r = (0.7 + Math.pow(rng(), 5) * 5.5) * u, a = rng() * 3, q = 0.6 + rng() * 0.4;
    const color = rng() < 0.5 ? '#5f4c34' : STONES[Math.floor(rng() * STONES.length)];
    wrap(x, y, r * 3, (px, py) => {
      g.fillStyle = 'rgba(30,20,10,.5)';
      g.beginPath();
      g.ellipse(px - r * 0.6, py + r * 0.6, r, r * q, a, 0, 7);
      g.fill();
      g.fillStyle = color;
      g.beginPath();
      g.ellipse(px, py, r, r * q, a, 0, 7);
      g.fill();
    });
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Pale speckle and veins, tinted by each rock's own colour. */
export function rockTexture() {
  const [c, g] = canvas(256);
  const rng = makeRng(9);
  g.fillStyle = '#dcdcdc';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rng() < 0.55 ? `rgba(30,28,25,${rng() * 0.32})` : `rgba(255,255,255,${rng() * 0.55})`;
    const r = 0.6 + Math.pow(rng(), 3) * 5;
    g.beginPath();
    g.ellipse(rng() * 256, rng() * 256, r, r * 0.7, rng() * 3, 0, 7);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.MirroredRepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Coloured glass with a pale twist, so you can see it roll. */
export function marbleTexture(hex, seed) {
  const [c, g] = canvas(256);
  const rng = makeRng(seed);
  const pale = new THREE.Color(hex).getHSL({}).l > 0.8;
  g.fillStyle = hex;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5; i++) {
    const x = i * 51 + rng() * 14, w = 9 + rng() * 14;
    const color = i % 2 ? (pale ? '#c5452b' : '#fbf6e8') : `rgba(0,0,0,${pale ? 0.12 : 0.28})`;
    for (const o of [-256, 0, 256]) {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(x + o, 0);
      g.bezierCurveTo(x + o + 70, 80, x + o - 30, 170, x + o + 60, 256);
      g.lineTo(x + o + 60 + w, 256);
      g.bezierCurveTo(x + o - 30 + w * 2.2, 170, x + o + 70 + w * 2.2, 80, x + o + w, 0);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
