// Two cameras that share one set of controls: rotate, tilt, pan and zoom.
// Each view keeps its own position, so switching back and forth loses nothing.

import * as THREE from 'three';
import { FIELD } from '/shared/constants.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const makeView = (o) => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0.5, dist: 10, ...o });

export class CameraRig {
  constructor(camera, heightAt) {
    this.camera = camera;
    this.heightAt = heightAt;
    this.mode = 'player';
    this.player = makeView({ pitch: 0.42, dist: 8 });
    this.overview = makeView();
    this.now = makeView(); // smoothed
    this.resetOverview();
    this.snap();
  }

  get goal() {
    return this[this.mode];
  }

  setMode(mode) {
    this.mode = mode;
  }

  /** Fit the whole field, whatever the shape of the screen. */
  resetOverview() {
    const tall = this.camera.aspect < 1;
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const width = FIELD.maxX - FIELD.minX, depth = FIELD.maxZ - FIELD.minZ;
    const pitch = tall ? 1.15 : 0.95;
    const dist = Math.max((width * 0.54) / (half * this.camera.aspect), (depth * 0.5 * Math.sin(pitch)) / half) * 1.12 + 6;
    Object.assign(this.overview, { x: 0, y: 0, z: (FIELD.minZ + FIELD.maxZ) / 2 + 2.5, yaw: 0, pitch, dist });
  }

  /** Stand behind a marble, looking along `yaw` (0 looks towards -z). */
  standBehind(p, yaw) {
    Object.assign(this.player, { x: p.x, y: p.y, z: p.z, yaw, pitch: 0.42, dist: this.camera.aspect < 1 ? 10 : 8 });
  }

  follow(p) {
    this.player.x = p.x;
    this.player.y = p.y;
    this.player.z = p.z;
  }

  rotate(dx, dy) {
    const g = this.goal;
    g.yaw -= dx;
    g.pitch = clamp(g.pitch + dy, 0.1, 1.5);
  }

  pan(dx, dy, viewHeight) {
    const g = this.goal;
    const k = (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * g.dist) / viewHeight;
    const forward = (dy * k) / Math.max(0.35, Math.sin(g.pitch)), side = -dx * k;
    g.x = clamp(g.x + Math.cos(g.yaw) * side - Math.sin(g.yaw) * forward, FIELD.minX, FIELD.maxX);
    g.z = clamp(g.z - Math.sin(g.yaw) * side - Math.cos(g.yaw) * forward, FIELD.minZ, FIELD.maxZ);
  }

  zoom(factor) {
    this.goal.dist = clamp(this.goal.dist * factor, 2.2, 110);
  }

  snap() {
    Object.assign(this.now, this.goal);
    this.#place();
  }

  /** Ease towards the goal. Returns true while the camera is still moving. */
  update(dt) {
    const n = this.now, g = this.goal, k = 1 - Math.exp(-dt * 9);
    const yawGap = turn(g.yaw - n.yaw);
    let gap = Math.abs(yawGap);
    n.yaw = g.yaw - yawGap * (1 - k);
    for (const key of ['x', 'y', 'z', 'pitch', 'dist']) {
      gap += Math.abs(g[key] - n[key]);
      n[key] += (g[key] - n[key]) * k;
    }
    if (gap < 1e-4) return false;
    this.#place();
    return true;
  }

  #place() {
    const { x, y, z, yaw, pitch, dist } = this.now, c = this.camera.position;
    c.set(x + Math.sin(yaw) * Math.cos(pitch) * dist, y + Math.sin(pitch) * dist, z + Math.cos(yaw) * Math.cos(pitch) * dist);
    c.y = Math.max(c.y, this.heightAt(clamp(c.x, FIELD.minX, FIELD.maxX), clamp(c.z, FIELD.minZ, FIELD.maxZ)) + 0.5);
    this.camera.lookAt(x, y, z);
    this.camera.updateMatrixWorld();
  }
}
