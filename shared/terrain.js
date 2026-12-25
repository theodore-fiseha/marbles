// Ground shape, mud and rocks, all derived from one seed.
// The server builds colliders from this and the browser builds meshes from it,
// so what players see is exactly what the marbles roll on.

import { BANK_HEIGHT, FIELD, HOLE, START_DISTANCE } from './constants.js';

export function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);
export const smoothstep = (a, b, v) => smooth(Math.min(1, Math.max(0, (v - a) / (b - a))));

function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smooth(x - ix), fz = smooth(z - iz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return (a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz) * 2 - 1;
}

export function createTerrain(seed) {
  const { minX, maxX, minZ, maxZ, cell } = FIELD;

  const edgeDistance = (x, z) => Math.min(x - minX, maxX - x, z - minZ, maxZ - z);

  /** 0 = firm ground, 1 = wet mud that drags on a marble. */
  function mudAt(x, z) {
    const n = noise(x / 5.5, z / 5.5, seed + 71) * 0.7 + noise(x / 2.1, z / 2.1, seed + 72) * 0.3;
    const nearHole = smoothstep(1.5, 4, Math.hypot(x - HOLE.x, z - HOLE.z));
    return smoothstep(0.12, 0.38, n) * nearHole * smoothstep(1.6, 3.6, edgeDistance(x, z));
  }

  function heightAt(x, z) {
    const d = Math.hypot(x - HOLE.x, z - HOLE.z);
    // Bumps fade out around the hole, and on the arc where marbles start.
    const calm = (0.15 + 0.85 * smoothstep(1.2, 5, d)) *
      (z > 10 ? 0.25 + 0.75 * smoothstep(0.4, 2.2, Math.abs(d - START_DISTANCE)) : 1);
    let h =
      noise(x / 7.5, z / 7.5, seed + 1) * 0.25 +
      noise(x / 3.1, z / 3.1, seed + 2) * 0.13 +
      noise(x / 1.1, z / 1.1, seed + 3) * 0.028;
    h *= calm;
    h -= mudAt(x, z) * 0.07;
    // Water has worn a shallow dip towards the hole, so it never sits on a hilltop.
    h += smoothstep(1, 12, d) * 0.3;

    // Raised bank around the edge.
    h += (BANK_HEIGHT - h) * (1 - smoothstep(0, 2.8, edgeDistance(x, z)));

    // The dug hole: a round bowl with a small lip of thrown-up earth.
    const r = d / HOLE.radius;
    if (r < 1) h -= HOLE.depth * (1 - smoothstep(0.25, 1, r) * 0.8 - 0.2 * r * r);
    h += 0.05 * Math.exp(-((r - 1.25) ** 2) / 0.05);
    return h;
  }

  const nx = Math.round((maxX - minX) / cell);
  const nz = Math.round((maxZ - minZ) / cell);

  function buildRocks() {
    const rng = makeRng(seed + 999);
    const rocks = [];
    let guard = 0;
    while (rocks.length < 64 && guard++ < 2000) {
      const x = minX + 2 + rng() * (maxX - minX - 4);
      const z = minZ + 2 + rng() * (maxZ - minZ - 4);
      const size = 0.16 + Math.pow(rng(), 2.4) * 0.62;
      const d = Math.hypot(x - HOLE.x, z - HOLE.z);
      if (d < 2.4 + size) continue;
      if (z > 0 && Math.abs(d - START_DISTANCE) < 1.7 + size && Math.abs(x) < 6) continue;
      if (rocks.some((r) => Math.hypot(r.x - x, r.z - z) < (r.size + size) * 1.5)) continue;

      // Points on a squashed, slightly dented sphere; both sides take the convex hull.
      const sx = size * (0.85 + rng() * 0.5), sy = size * (0.55 + rng() * 0.3), sz = size * (0.8 + rng() * 0.4);
      const turn = rng() * Math.PI * 2;
      const points = [];
      const count = 34;
      for (let i = 0; i < count; i++) {
        const y = 1 - (2 * (i + 0.5)) / count;
        const ring = Math.sqrt(1 - y * y), a = i * 2.399963;
        const k = 0.84 + rng() * 0.22;
        const px = Math.cos(a) * ring * k * sx, pz = Math.sin(a) * ring * k * sz;
        points.push(
          px * Math.cos(turn) - pz * Math.sin(turn),
          y * k * sy,
          px * Math.sin(turn) + pz * Math.cos(turn),
        );
      }
      rocks.push({ x, y: heightAt(x, z) + sy * 0.35, z, size, tint: rng(), points: new Float32Array(points) });
    }
    return rocks;
  }

  return { seed, nx, nz, heightAt, mudAt, rocks: buildRocks() };
}

/** Marbles line up on an arc, so every player is the same distance from the hole. */
export function startPositions(count, terrain, radius) {
  const spacing = 1.5 / START_DISTANCE;
  return Array.from({ length: count }, (_, i) => {
    const a = (i - (count - 1) / 2) * spacing;
    const x = HOLE.x + Math.sin(a) * START_DISTANCE;
    const z = HOLE.z + Math.cos(a) * START_DISTANCE;
    return { x, y: terrain.heightAt(x, z) + radius + 0.02, z };
  });
}
