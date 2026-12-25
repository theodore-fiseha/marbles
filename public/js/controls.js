// Mouse, touch and keyboard. Pressing on your own marble aims; pressing anywhere
// else moves the camera. Nothing here shows or corrects where the marble will go.

import { SHOT } from '/shared/constants.js';
import { settings } from './settings.js';

const $ = (id) => document.getElementById(id);

export class Controls {
  /**
   * hooks: canShoot(), marbleOnScreen() -> {x,y}|null, onAim(power|null), onShoot({power,yaw,elevation}), onToggleView()
   */
  constructor(canvas, rig, hooks) {
    this.canvas = canvas;
    this.rig = rig;
    this.hooks = hooks;
    this.pointers = new Map();
    this.aim = null;
    this.slider = $('elevation');
    this.setElevation(Number(this.slider.value));
    this.slider.addEventListener('input', () => this.setElevation(Number(this.slider.value)));

    canvas.addEventListener('pointerdown', (e) => this.#down(e));
    canvas.addEventListener('pointermove', (e) => this.#move(e));
    canvas.addEventListener('pointerup', (e) => this.#up(e));
    canvas.addEventListener('pointercancel', (e) => this.#up(e, true));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => this.#wheel(e), { passive: false });
    addEventListener('keydown', (e) => this.#key(e));
  }

  setElevation(deg) {
    this.elevation = Math.min(SHOT.maxElevation, Math.max(0, deg));
    this.slider.value = this.elevation;
    $('height-value').textContent = `${Math.round(this.elevation)}°`;
  }

  get maxPull() {
    return Math.min(260, Math.max(110, Math.min(innerWidth, innerHeight) * 0.36));
  }

  cancelAim() {
    if (!this.aim) return;
    this.aim = null;
    this.#drawPull();
    this.hooks.onAim(null);
  }

  #down(e) {
    if (document.body.dataset.screen !== 'game') return;
    this.canvas.setPointerCapture(e.pointerId);
    const touch = e.pointerType !== 'mouse';
    if (!this.pointers.size && e.button === 0 && this.hooks.canShoot()) {
      const m = this.hooks.marbleOnScreen();
      if (m && Math.hypot(m.x - e.clientX, m.y - e.clientY) < (touch ? 58 : 42)) {
        this.aim = { pointer: e.pointerId, x: m.x, y: m.y, px: m.x, py: m.y, startX: e.clientX, startY: e.clientY };
        this.#drawPull();
        this.hooks.onAim(0);
      }
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey });
  }

  #move(e) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;

    if (this.aim) {
      p.x = e.clientX;
      p.y = e.clientY;
      if (e.pointerId === this.aim.pointer) {
        this.aim.px = this.aim.x + e.clientX - this.aim.startX;
        this.aim.py = this.aim.y + e.clientY - this.aim.startY;
        this.#drawPull();
        this.hooks.onAim(this.#pull().power);
      }
      return;
    }

    const speed = settings.cameraSpeed;
    if (this.pointers.size === 2) {
      // Two fingers: spread to zoom, move together to pan.
      const other = [...this.pointers.entries()].find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(p.x - other.x, p.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 20 && after > 20) this.rig.zoom(before / after);
      this.rig.pan((dx / 2) * speed, (dy / 2) * speed, innerHeight);
    } else if (p.pan) {
      this.rig.pan(dx * speed, dy * speed, innerHeight);
    } else {
      this.rig.rotate(dx * 0.006 * speed, dy * 0.005 * speed);
    }
    p.x = e.clientX;
    p.y = e.clientY;
  }

  #up(e, cancelled = false) {
    this.pointers.delete(e.pointerId);
    if (!this.aim || e.pointerId !== this.aim.pointer) return;
    const { power, yaw } = this.#pull();
    this.cancelAim();
    if (!cancelled && power >= SHOT.minPower * 2 && this.hooks.canShoot()) {
      this.hooks.onShoot({ power, yaw, elevation: (this.elevation * Math.PI) / 180 });
    }
  }

  /** Turn the drag into power and a compass direction on the ground. */
  #pull() {
    const dx = this.aim.px - this.aim.x, dy = this.aim.py - this.aim.y;
    const cam = this.rig.now;
    // The ground is seen at a slant, so distance up the screen covers more of it.
    const ahead = dy / Math.max(0.2, Math.sin(cam.pitch)), side = -dx;
    const x = -Math.sin(cam.yaw) * ahead + Math.cos(cam.yaw) * side;
    const z = -Math.cos(cam.yaw) * ahead - Math.sin(cam.yaw) * side;
    const dead = 10; // letting go near the marble cancels
    return { power: Math.min(1, Math.max(0, Math.hypot(dx, dy) - dead) / this.maxPull), yaw: Math.atan2(x, z) };
  }

  /** The stretched band behind the marble, clamped at full power. */
  #drawPull() {
    const path = $('pull').firstElementChild;
    if (!this.aim) return path.removeAttribute('d');
    const { x, y, px, py } = this.aim;
    const len = Math.hypot(px - x, py - y);
    if (len < 10) return path.removeAttribute('d');
    const k = Math.min(1, (this.maxPull + 10) / len), ex = x + (px - x) * k, ey = y + (py - y) * k;
    const nx = -(py - y) / len, ny = (px - x) / len;
    path.setAttribute('d', `M${x + nx * 9},${y + ny * 9}L${ex + nx * 3},${ey + ny * 3}A3,3 0 0 1 ${ex - nx * 3},${ey - ny * 3}L${x - nx * 9},${y - ny * 9}Z`);
  }

  #wheel(e) {
    if (document.body.dataset.screen !== 'game') return;
    e.preventDefault();
    if (this.aim) this.setElevation(this.elevation - Math.sign(e.deltaY) * 2);
    else this.rig.zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.002 * settings.cameraSpeed));
  }

  #key(e) {
    if (document.body.dataset.screen !== 'game' || document.querySelector('dialog[open]')) return;
    if (e.target === this.slider && e.key.startsWith('Arrow')) return;
    switch (e.key) {
      case 'ArrowUp': this.setElevation(this.elevation + 2); break;
      case 'ArrowDown': this.setElevation(this.elevation - 2); break;
      case 'ArrowLeft': this.rig.rotate(0.06, 0); break;
      case 'ArrowRight': this.rig.rotate(-0.06, 0); break;
      case 'v': case 'V': this.hooks.onToggleView(); break;
      case 'Escape': this.cancelAim(); break;
      default: return;
    }
    e.preventDefault();
  }
}
