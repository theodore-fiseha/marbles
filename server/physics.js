// Rapier world for one game. A shot is simulated from start to rest in one go and
// recorded; every browser then plays back the same recording, so nobody can drift
// out of sync and a slow phone cannot change the result.

import RAPIER from '@dimforge/rapier3d-compat';
import { FIELD, HOLE, MARBLE_RADIUS } from '../shared/constants.js';
import { createTerrain, startPositions } from '../shared/terrain.js';

await RAPIER.init();

const R = MARBLE_RADIUS;
const GRAVITY = 50; // softer than real gravity at this scale (98), so rolls last long enough to watch
const DT = 1 / 120;
const FRAME_EVERY = 3; // record at 40 Hz
const MAX_STEPS = 120 * 14;
const FIRM_DRAG = 0.06; // rolling resistance as a fraction of gravity
const MUD_DRAG = 0.2;

const round = (v) => Math.round(v * 1000) / 1000;

export class MarblePhysics {
  constructor(seed) {
    this.terrain = createTerrain(seed);
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = DT;
    this.events = new RAPIER.EventQueue(true);
    this.marbles = new Map(); // id -> { body, collider }
    this.owner = new Map(); // collider handle -> { type, id }
    this.#buildGround();
    this.#buildRocks();
    this.#buildWalls();
  }

  #buildGround() {
    const { nx, nz, heightAt } = this.terrain;
    const heights = new Float32Array((nx + 1) * (nz + 1));
    for (let i = 0; i <= nx; i++) {
      for (let j = 0; j <= nz; j++) {
        heights[i * (nz + 1) + j] = heightAt(FIELD.minX + i * FIELD.cell, FIELD.minZ + j * FIELD.cell);
      }
    }
    const desc = RAPIER.ColliderDesc.heightfield(
      nz, nx, heights,
      { x: FIELD.maxX - FIELD.minX, y: 1, z: FIELD.maxZ - FIELD.minZ },
      RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES,
    )
      .setTranslation((FIELD.minX + FIELD.maxX) / 2, 0, (FIELD.minZ + FIELD.maxZ) / 2)
      .setFriction(0.7)
      .setRestitution(0.22)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min);
    this.owner.set(this.world.createCollider(desc).handle, { type: 'ground' });
  }

  #buildRocks() {
    for (const rock of this.terrain.rocks) {
      const desc = RAPIER.ColliderDesc.convexHull(rock.points);
      if (!desc) continue;
      desc.setTranslation(rock.x, rock.y, rock.z)
        .setFriction(0.5)
        .setRestitution(0.5)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min);
      this.owner.set(this.world.createCollider(desc).handle, { type: 'rock' });
    }
  }

  #buildWalls() {
    const { minX, maxX, minZ, maxZ } = FIELD;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const wx = (maxX - minX) / 2, wz = (maxZ - minZ) / 2;
    const walls = [
      [minX + 0.3, cz, 1, wz], [maxX - 0.3, cz, 1, wz],
      [cx, minZ + 0.3, wx, 1], [cx, maxZ - 0.3, wx, 1],
    ];
    walls.forEach(([x, z, hx, hz], i) => {
      const out = [[-1, 0], [1, 0], [0, -1], [0, 1]][i];
      const desc = RAPIER.ColliderDesc.cuboid(hx, 40, hz)
        .setTranslation(x + out[0], 20, z + out[1])
        .setRestitution(0.2)
        .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min);
      this.owner.set(this.world.createCollider(desc).handle, { type: 'wall' });
    });
  }

  spawn(ids) {
    const spots = startPositions(ids.length, this.terrain, R);
    ids.forEach((id, i) => {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(spots[i].x, spots[i].y, spots[i].z)
          .setCcdEnabled(true)
          .setCanSleep(false)
          .setLinearDamping(0.04)
          .setAngularDamping(0.25),
      );
      const collider = this.world.createCollider(
        RAPIER.ColliderDesc.ball(R).setDensity(2.5).setFriction(0.35).setRestitution(0.88)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        body,
      );
      this.marbles.set(id, { body, collider });
      this.owner.set(collider.handle, { type: 'marble', id });
    });
    this.#settle();
  }

  remove(id) {
    const m = this.marbles.get(id);
    if (!m) return;
    this.owner.delete(m.collider.handle);
    this.world.removeRigidBody(m.body);
    this.marbles.delete(id);
  }

  distance(id) {
    const p = this.marbles.get(id).body.translation();
    return Math.hypot(p.x - HOLE.x, p.z - HOLE.z);
  }

  inHole(id) {
    return this.marbles.has(id) && this.distance(id) < HOLE.radius * 0.8;
  }

  /** Put the attacker's marble back in the hole after a shot. */
  returnToHole(id) {
    const { body } = this.marbles.get(id);
    let x = HOLE.x, z = HOLE.z, y = this.terrain.heightAt(x, z) + R + 0.01;
    for (const [other, m] of this.marbles) {
      if (other === id || !this.inHole(other)) continue;
      // Someone else is lying in there: take the opposite side.
      const p = m.body.translation();
      const len = Math.hypot(p.x - HOLE.x, p.z - HOLE.z) || 1;
      const ux = len < 0.02 ? 1 : (p.x - HOLE.x) / len, uz = len < 0.02 ? 0 : (p.z - HOLE.z) / len;
      x = HOLE.x - ux * R * 1.4;
      z = HOLE.z - uz * R * 1.4;
      y = Math.max(this.terrain.heightAt(x, z) + R + 0.03, p.y + 0.1);
    }
    body.setTranslation({ x, y, z }, true);
    this.#settle();
  }

  snapshot() {
    const out = {};
    for (const [id, { body }] of this.marbles) out[id] = this.#pose(body);
    return out;
  }

  #pose(body) {
    const p = body.translation(), q = body.rotation();
    return [p.x, p.y, p.z, q.x, q.y, q.z, q.w].map(round);
  }

  #freeze() {
    for (const { body } of this.marbles.values()) {
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  #settle() {
    this.#freeze();
    let still = 0;
    for (let i = 0; i < 360 && still < 15; i++) {
      this.#rollingResistance();
      this.world.step(this.events);
      still = this.#fastest() < 0.2 ? still + 1 : 0;
    }
    this.events.clear();
    this.#freeze();
  }

  #fastest() {
    let max = 0;
    for (const { body } of this.marbles.values()) {
      const v = body.linvel();
      max = Math.max(max, Math.hypot(v.x, v.y, v.z));
    }
    return max;
  }

  /** Earth takes speed off a rolling marble, and mud takes far more. */
  #rollingResistance() {
    for (const { body } of this.marbles.values()) {
      const p = body.translation();
      if (p.y - R - this.terrain.heightAt(p.x, p.z) > 0.07) continue; // airborne
      const v = body.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      if (speed < 1e-4) continue;
      const drag = FIRM_DRAG + (MUD_DRAG - FIRM_DRAG) * this.terrain.mudAt(p.x, p.z);
      const keep = Math.max(0, 1 - (drag * GRAVITY * DT) / speed);
      const w = body.angvel();
      body.setLinvel({ x: v.x * keep, y: v.y * keep, z: v.z * keep }, true);
      body.setAngvel({ x: w.x * keep, y: w.y * keep, z: w.z * keep }, true);
    }
  }

  /**
   * Simulate one shot until everything is at rest.
   * Returns the recording plus what the rules need: who the shooter touched,
   * and the order in which marbles dropped into the hole.
   */
  shoot(id, { speed, yaw, elevation }) {
    const shooter = this.marbles.get(id);
    this.#freeze();
    const flat = Math.cos(elevation) * speed;
    shooter.body.setLinvel({ x: Math.sin(yaw) * flat, y: Math.sin(elevation) * speed, z: Math.cos(yaw) * flat }, true);

    const tracks = {};
    for (const [mid, m] of this.marbles) tracks[mid] = [this.#pose(m.body)];
    const events = [];
    const hits = [];
    const entries = [];
    const inside = new Set([...this.marbles.keys()].filter((m) => this.inHole(m)));
    const lastSound = new Map();
    let still = 0, step = 0;

    while (step < MAX_STEPS && still < 24) {
      const before = new Map();
      for (const [mid, m] of this.marbles) before.set(mid, m.body.linvel());
      this.#rollingResistance();
      this.world.step(this.events);
      step++;
      const t = round(step * DT);

      this.events.drainCollisionEvents((h1, h2, started) => {
        if (!started) return;
        const a = this.owner.get(h1), b = this.owner.get(h2);
        if (!a || !b) return;
        const marbles = [a, b].filter((o) => o.type === 'marble');
        const other = a.type === 'marble' ? b : a;
        if (marbles.length === 2) {
          const victim = a.id === id ? b.id : b.id === id ? a.id : null;
          if (victim && !hits.includes(victim)) hits.push(victim);
        }
        // How hard was it? Change in velocity across the step.
        const m = this.marbles.get(marbles[0].id);
        const v0 = before.get(marbles[0].id), v1 = m.body.linvel();
        const force = Math.hypot(v1.x - v0.x, v1.y - v0.y, v1.z - v0.z);
        const kind = marbles.length === 2 ? 'marble' : other.type;
        const key = kind + marbles[0].id;
        if (force < (kind === 'marble' ? 0.1 : 1.5) || t - (lastSound.get(key) ?? -1) < 0.06) return;
        lastSound.set(key, t);
        const p = m.body.translation();
        events.push({ t, kind, force: round(force), x: round(p.x), y: round(p.y), z: round(p.z), ids: marbles.map((o) => o.id) });
      });

      for (const mid of this.marbles.keys()) {
        const now = this.inHole(mid) && this.marbles.get(mid).body.translation().y < this.terrain.heightAt(HOLE.x, HOLE.z) + R + 0.35;
        if (now && !inside.has(mid)) {
          inside.add(mid);
          entries.push(mid);
        } else if (!now && inside.has(mid)) {
          inside.delete(mid);
          const i = entries.indexOf(mid);
          if (i >= 0) entries.splice(i, 1);
        }
      }

      if (step % FRAME_EVERY === 0) {
        for (const [mid, m] of this.marbles) tracks[mid].push(this.#pose(m.body));
      }
      still = this.#fastest() < 0.18 ? still + 1 : 0;
    }
    this.#freeze();
    for (const [mid, m] of this.marbles) tracks[mid].push(this.#pose(m.body));

    // A marble that never moved only needs its resting pose.
    for (const mid of Object.keys(tracks)) {
      const f = tracks[mid], a = f[0];
      if (f.every((p) => Math.abs(p[0] - a[0]) + Math.abs(p[1] - a[1]) + Math.abs(p[2] - a[2]) < 0.004)) tracks[mid] = [f[f.length - 1]];
    }

    const frameTime = DT * FRAME_EVERY;
    const frames = Math.max(...Object.values(tracks).map((f) => f.length));
    return {
      hits,
      entries,
      recording: { frameTime, duration: round((frames - 1) * frameTime), tracks, events },
    };
  }

  dispose() {
    this.events.free();
    this.world.free();
  }
}
