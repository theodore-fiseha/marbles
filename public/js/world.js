// Everything you can see: ground, rocks, marbles, light. Builds itself from the
// same seed as the server and plays back the shots the server recorded.

import * as THREE from 'three';
import { ConvexGeometry } from '../vendor/ConvexGeometry.js';
import { BANK_HEIGHT, COLORS, FIELD, HOLE, MARBLE_RADIUS } from '/shared/constants.js';
import { createTerrain, makeRng, smoothstep } from '/shared/terrain.js';
import { ROCKS, STONES, groundTexture, marbleTexture, rockTexture } from './textures.js';

const SKY = '#cdb894';
const colorOf = (id) => COLORS.find((c) => c.id === id) ?? COLORS[0];

export class World {
  constructor(canvas, low) {
    this.low = low;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // only when a marble moves

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 60, 190);
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.1, 400);
    this.marbles = new Map(); // id -> mesh
    this.recording = null;
    this.moves = []; // short animations, such as going back to the hole
    this.dirty = true;

    this.groundTex = groundTexture(low ? 512 : 1024);
    this.groundTex.anisotropy = Math.min(low ? 2 : 8, this.renderer.capabilities.getMaxAnisotropy());
    this.rockTex = rockTexture();
    this.#light();
    this.#build(7);
    this.resize();
  }

  get heightAt() {
    return this.terrain.heightAt;
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.low ? 1.25 : 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 58 : 48;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  #light() {
    this.scene.add(new THREE.HemisphereLight('#e8ecee', '#7a5c3a', 0.9));
    const sun = new THREE.DirectionalLight('#fff0d2', 3.4);
    sun.position.set(26, 24, -14);
    sun.target.position.set(0, 0, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(this.low ? 1536 : 3072);
    Object.assign(sun.shadow.camera, { left: -29, right: 29, top: 26, bottom: -26, near: 1, far: 90 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.012;
    this.scene.add(sun, sun.target);

    // A tiny sky for the glass to reflect.
    const env = new THREE.Scene();
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(50, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
        fragmentShader: `varying vec3 p; void main(){ vec3 d = normalize(p);
          vec3 c = mix(vec3(.75,.72,.62), vec3(.42,.6,.85), smoothstep(0.,.7,d.y));
          c = mix(vec3(.2,.14,.08), c, smoothstep(-.05,.05,d.y));
          c += vec3(14.,12.,9.) * smoothstep(.975,.99,dot(d, normalize(vec3(26.,24.,-14.))));
          gl_FragColor = vec4(c,1.); }`,
      }),
    );
    env.add(sky);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.env = pmrem.fromScene(env, 0.01).texture;
    pmrem.dispose();
    sky.geometry.dispose();
    sky.material.dispose();
  }

  // ---------- the field ----------

  #build(seed) {
    if (this.field) {
      this.scene.remove(this.field);
      this.field.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
        if (o.isInstancedMesh) o.dispose();
      });
    }
    this.terrain = createTerrain(seed);
    this.field = new THREE.Group();
    this.scene.add(this.field);
    this.#ground();
    this.#rocks();
    this.#pebbles(seed);
    this.renderer.shadowMap.needsUpdate = this.dirty = true;
  }

  #ground() {
    const { nx, nz, heightAt, mudAt } = this.terrain;
    const { minX, minZ, cell } = FIELD;
    const count = (nx + 1) * (nz + 1);
    const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2), col = new Float32Array(count * 3), wet = new Float32Array(count);
    const index = [];
    for (let j = 0, v = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++, v++) {
        const x = minX + i * cell, z = minZ + j * cell;
        const mud = mudAt(x, z), d = Math.hypot(x - HOLE.x, z - HOLE.z) / HOLE.radius;
        pos.set([x, heightAt(x, z), z], v * 3);
        uv.set([x / 6, z / 6], v * 2);
        wet[v] = mud;
        // Freshly dug earth is darker inside the hole and paler on its rim.
        const dug = 1 - smoothstep(0.55, 1.02, d), rim = Math.exp(-((d - 1.2) ** 2) / 0.03) * 0.22;
        const k = (1 - mud * 0.5) * (1 - dug * 0.66) + rim;
        col.set([k, k * (1 - mud * 0.05), k * (1 - mud * 0.1)], v * 3);
        if (i < nx && j < nz) {
          const a = v, b = v + 1, c = v + nx + 1, e = c + 1;
          index.push(a, c, b, b, c, e);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('wet', new THREE.BufferAttribute(wet, 1));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map: this.groundTex, vertexColors: true, roughness: 0.95, envMap: this.env, envMapIntensity: 0.35 });
    if (!this.low) {
      mat.bumpMap = this.groundTex;
      mat.bumpScale = 2.2;
    }
    // Mud shines a little, so players can read where a marble will slow down.
    mat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float wet; varying float vWet;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWet = wet;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWet;').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.56, vWet);');
    };
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    this.field.add(mesh);

    // Flat land beyond the bank.
    const far = 160, { maxX, maxZ } = FIELD;
    const strips = [
      [-far, -far, minX, far], [maxX, -far, far, far],
      [minX, -far, maxX, minZ], [minX, maxZ, maxX, far],
    ];
    const landMat = new THREE.MeshStandardMaterial({ map: this.groundTex, roughness: 1 });
    for (const [x0, z0, x1, z1] of strips) {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, BANK_HEIGHT, (z0 + z1) / 2);
      const p = g.attributes.position, t = g.attributes.uv;
      for (let i = 0; i < p.count; i++) t.setXY(i, p.getX(i) / 6, p.getZ(i) / 6);
      this.field.add(new THREE.Mesh(g, landMat));
    }
  }

  #rocks() {
    for (const rock of this.terrain.rocks) {
      const pts = [];
      for (let i = 0; i < rock.points.length; i += 3) pts.push(new THREE.Vector3(...rock.points.subarray(i, i + 3)));
      const geo = new ConvexGeometry(pts);
      roundNormals(geo);
      planarUv(geo);
      const mat = new THREE.MeshStandardMaterial({ map: this.rockTex, color: ROCKS[Math.floor(rock.tint * ROCKS.length)], roughness: 0.7, envMap: this.env, envMapIntensity: 0.4 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(rock.x, rock.y, rock.z);
      mesh.castShadow = mesh.receiveShadow = true;
      this.field.add(mesh);
    }
  }

  /** Loose grit for looks only: far too small to stop a marble. */
  #pebbles(seed) {
    const count = this.low ? 1300 : 4200;
    const rng = makeRng(seed + 5);
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      let x, z;
      do {
        x = FIELD.minX + rng() * (FIELD.maxX - FIELD.minX);
        z = FIELD.minZ + rng() * (FIELD.maxZ - FIELD.minZ);
      } while (Math.hypot(x - HOLE.x, z - HOLE.z) < HOLE.radius * 1.1);
      const r = 0.025 + Math.pow(rng(), 4) * 0.075;
      p.set(x, this.heightAt(x, z) + r * 0.12, z);
      s.set(r * (0.8 + rng() * 0.6), r * 0.6, r * (0.8 + rng() * 0.5));
      m.compose(p, q.setFromEuler(e.set(0, rng() * 6, 0)), s);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.set(STONES[Math.floor(rng() * STONES.length)]));
    }
    mesh.castShadow = !this.low;
    mesh.receiveShadow = true;
    this.field.add(mesh);
  }

  // ---------- marbles ----------

  startGame(seed, players) {
    this.recording = null;
    this.moves = [];
    this.clearMarbles();
    this.#build(seed);
    players.forEach((p, i) => this.addMarble(p.id, p.color, i));
  }

  clearMarbles() {
    for (const id of [...this.marbles.keys()]) this.#removeMarble(id);
  }

  addMarble(id, color, seed = 1) {
    this.marbleGeo ??= new THREE.SphereGeometry(MARBLE_RADIUS, 32, 24);
    const mat = new THREE.MeshStandardMaterial({ map: marbleTexture(colorOf(color).hex, seed + 3), roughness: 0.07, metalness: 0.0, envMap: this.env, envMapIntensity: 0.9 });
    const mesh = new THREE.Mesh(this.marbleGeo, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.marbles.set(id, mesh);
    return mesh;
  }

  #removeMarble(id) {
    const mesh = this.marbles.get(id);
    if (!mesh) return;
    this.scene.remove(mesh);
    mesh.material.map.dispose();
    mesh.material.dispose();
    this.marbles.delete(id);
    this.renderer.shadowMap.needsUpdate = this.dirty = true;
  }

  /** Put marbles where the server says they are, easing anything that jumped. */
  applyState(poses, easing) {
    this.recording = null;
    this.moves = [];
    for (const [id, mesh] of [...this.marbles]) {
      const pose = poses[id];
      if (!pose) {
        if (easing) this.moves.push({ mesh, id, t: 0, vanish: true });
        else this.#removeMarble(id);
        continue;
      }
      const to = new THREE.Vector3(pose[0], pose[1], pose[2]);
      if (easing && mesh.position.distanceTo(to) > 0.3) this.moves.push({ mesh, t: 0, from: mesh.position.clone(), to });
      else mesh.position.copy(to);
      mesh.quaternion.set(pose[3], pose[4], pose[5], pose[6]);
    }
    this.renderer.shadowMap.needsUpdate = this.dirty = true;
  }

  /** onEvent is called as each recorded collision comes up. */
  play(recording, onEvent) {
    this.moves = [];
    this.recording = { ...recording, startedAt: performance.now(), next: 0, onEvent };
  }

  get busy() {
    return !!this.recording;
  }

  #playback() {
    const r = this.recording, t = (performance.now() - r.startedAt) / 1000;
    const f = t / r.frameTime, i = Math.floor(f), k = f - i;
    for (const [id, frames] of Object.entries(r.tracks)) {
      const mesh = this.marbles.get(id);
      if (!mesh) continue;
      const a = frames[Math.min(i, frames.length - 1)], b = frames[Math.min(i + 1, frames.length - 1)];
      mesh.position.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
      mesh.quaternion.set(a[3], a[4], a[5], a[6]).slerp(tmpQ.set(b[3], b[4], b[5], b[6]), k);
    }
    while (r.next < r.events.length && r.events[r.next].t <= t) r.onEvent(r.events[r.next++]);
    if (t >= r.duration) this.recording = null;
  }

  /** Advance animations. Returns true if anything changed. */
  update(dt) {
    let moved = false;
    if (this.recording) {
      this.#playback();
      moved = true;
    }
    for (const m of [...this.moves]) {
      m.t = Math.min(1, m.t + dt / 0.45);
      if (m.vanish) m.mesh.scale.setScalar(1 - m.t || 0.001);
      else {
        m.mesh.position.lerpVectors(m.from, m.to, m.t * m.t * (3 - 2 * m.t));
        m.mesh.position.y += Math.sin(m.t * Math.PI) * 1.4;
      }
      if (m.t >= 1) {
        this.moves.splice(this.moves.indexOf(m), 1);
        if (m.vanish) this.#removeMarble(m.id);
      }
      moved = true;
    }
    if (moved) this.renderer.shadowMap.needsUpdate = true;
    return moved;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
  }

  /** Screen position of a marble in pixels, or null if it is behind the camera. */
  toScreen(id, lift = 0) {
    const mesh = this.marbles.get(id);
    if (!mesh) return null;
    const v = tmpV.copy(mesh.position);
    v.y += lift;
    v.project(this.camera);
    if (v.z > 1) return null;
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  }
}

const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();

/** Convex hulls come out faceted; share normals between faces so stones look worn. */
function roundNormals(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal, sums = new Map();
  const key = (i) => `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
  for (let i = 0; i < p.count; i++) {
    const s = sums.get(key(i)) ?? new THREE.Vector3();
    s.x += n.getX(i);
    s.y += n.getY(i);
    s.z += n.getZ(i);
    sums.set(key(i), s);
  }
  for (const s of sums.values()) s.normalize();
  for (let i = 0; i < p.count; i++) {
    const s = sums.get(key(i));
    n.setXYZ(i, s.x, s.y, s.z);
  }
}

function planarUv(geo) {
  const p = geo.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) uv.set([(p.getX(i) + p.getY(i) * 0.6) / 1.3, (p.getZ(i) + p.getY(i) * 0.6) / 1.3], i * 2);
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
