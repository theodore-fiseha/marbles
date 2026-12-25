// Wires the pieces together: server messages in, player actions out.

import { HOLE, MARBLE_RADIUS } from '/shared/constants.js';
import { play } from './audio.js';
import { CameraRig } from './camera.js';
import { Controls } from './controls.js';
import { Net } from './net.js';
import { lowQuality, save, settings } from './settings.js';
import * as ui from './ui.js';
import { World } from './world.js';

const { $ } = ui;

const state = {
  me: null, // my player id
  room: null, // who is in the room
  players: {}, // everyone in the current game, by id
  game: null, // rules state from the server
  turnEndsAt: 0,
  shooting: false, // a shot is in the air
  detail: '',
};

let world;
try {
  world = new World($('view'), lowQuality());
} catch (err) {
  document.querySelector('.lede').textContent = 'This browser cannot show 3D graphics (WebGL). Try an up-to-date Chrome, Firefox, Edge or Safari.';
  throw err;
}
const rig = new CameraRig(world.camera, (x, z) => world.heightAt(x, z));
const net = new Net();

// ---------- menu backdrop ----------

function menuScene() {
  ui.clearTags();
  world.clearMarbles();
  const spots = [['cobalt', 2.6, 1.5], ['cherry', -2.2, 1.9], ['honey', 0.35, 0.1], ['leaf', 1.7, -2.6], ['milk', -1.4, 3.6]];
  spots.forEach(([color, x, z], i) => {
    const m = world.addMarble('menu' + i, color, i);
    m.position.set(x, world.heightAt(x, z) + MARBLE_RADIUS, z);
    m.rotation.set(i, i * 2, 0.6);
  });
  rig.setMode('player');
  menuView();
  rig.snap();
}
function menuView() {
  const tall = innerWidth < innerHeight;
  Object.assign(rig.player, { x: tall ? 0 : -1.9, y: tall ? -1.6 : 0, z: 0, yaw: 0.5, pitch: 0.46, dist: tall ? 11 : 8.5 });
}
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- server messages ----------

const on = (type, fn) => net.addEventListener(type, (e) => fn(e.detail));

on('online', () => ($('offline').hidden = true));
on('offline', () => {
  $('offline').hidden = false;
  controls.cancelAim();
});

on('welcome', (m) => (state.me = m.id));

on('room', (m) => {
  state.room = m;
  ui.lobby(state, (color) => net.send({ t: 'color', color }));
  if (['menu', 'setup'].includes(ui.screen())) enterLobby();
  if (state.game && ui.screen() === 'game') ui.hud(state);
  $('restart').hidden = m.hostId !== state.me;
  $('quit').textContent = m.hostId === state.me ? 'Leave and close the room' : 'Leave game';
});

on('start', (m) => {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  ui.clearTags();
  state.players = Object.fromEntries(m.players.map((p) => [p.id, p]));
  state.game = null;
  state.shooting = false;
  world.startGame(m.seed, m.players);
  rig.resetOverview();
  setView('player');
  ui.show('game');
});

on('state', (m) => {
  const first = !state.game;
  const lastTurn = state.game?.turn;
  const { notices, msLeft, ...game } = m;
  const settled = state.shooting || first;
  state.game = game;
  state.turnEndsAt = performance.now() + msLeft;
  state.shooting = false;
  world.applyState(game.marbles, !first);
  announce(notices);

  if (game.phase === 'over') {
    controls.cancelAim();
    ui.power(null);
    ui.clearToasts();
    ui.results(state);
    ui.show('results');
    play('win');
    return;
  }
  ui.hud(state);
  if (game.turn !== lastTurn || settled) faceTurn();
  if (first) rig.snap();
  if (game.turn !== state.me) controls.cancelAim();
  else if (game.turn !== lastTurn || settled) {
    play('turn');
    navigator.vibrate?.(60);
  }
});

on('shot', (m) => {
  if (!state.game) return;
  controls.cancelAim();
  state.shooting = true;
  state.shooter = m.by;
  state.told = new Set();
  $('hint').textContent = '';
  $('turn').classList.remove('mine');
  $('turn-title').textContent = m.by === state.me ? 'You shot' : `${nameOf(m.by)} shot`;
  play('flick', 12);
  world.play(m.recording, (e) => {
    play(e.kind, e.force);
    const victim = e.kind === 'marble' && e.ids.includes(m.by) && e.ids.find((id) => m.out.includes(id));
    if (victim && !state.told.has(victim)) {
      state.told.add(victim);
      tellOut(victim, m.by);
    }
  });
});

on('error', (m) => {
  const box = { setup: 'setup-problem', lobby: 'lobby-problem' }[ui.screen()];
  if (box) $(box).textContent = m.message;
  else ui.toast(m.message);
  $('setup-go').disabled = false;
});

const goodbye = (reason) => {
  backToMenu();
  if (reason) ui.toast(reason);
};
on('closed', (m) => goodbye(m.reason));
on('gone', () => goodbye('That game has ended.'));

const nameOf = (id) => (id === state.me ? 'You' : state.players[id]?.name ?? 'Someone');

function tellOut(victim, by) {
  play('out');
  if (victim === state.me) {
    ui.toast(`${nameOf(by)} knocked you out`, true);
    navigator.vibrate?.([80, 60, 160]);
  } else ui.toast(`${nameOf(victim)} is out`, true);
}

function announce(notices) {
  for (const n of notices) {
    const me = n.id === state.me, who = nameOf(n.id);
    if (n.type === 'eliminated' && !state.told?.has(n.id)) tellOut(n.id, n.by);
    if (n.type === 'attacker') ui.toast(me ? 'You took the hole. You are the attacker' : `${who} took the hole and is now the attacker`, true);
    if (n.type === 'dethroned') ui.toast(me ? 'You were knocked out of the hole' : `${who} was knocked out of the hole`);
    if (n.type === 'skipped') ui.toast(me ? 'You ran out of time' : `${who} ran out of time`);
    if (n.type === 'left') ui.toast(`${who} left the game`);
  }
}

// ---------- cameras ----------

/** Stand behind whoever is shooting, roughly facing the hole. Lining up is up to them. */
function faceTurn() {
  const p = world.marbles.get(state.game.turn) && state.game.marbles[state.game.turn];
  if (!p) return;
  const at = { x: p[0], y: p[1], z: p[2] };
  let yaw = rig.player.yaw;
  if (state.game.turn !== state.game.attacker) {
    const off = (0.12 + Math.random() * 0.16) * (Math.random() < 0.5 ? -1 : 1);
    yaw = Math.atan2(at.x - HOLE.x, at.z - HOLE.z) + off;
  }
  rig.standBehind(at, yaw);
}

function setView(mode) {
  controls.cancelAim();
  rig.setMode(mode);
  document.querySelectorAll('[data-cam]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.cam === mode));
}
document.querySelectorAll('[data-cam]').forEach((b) => (b.onclick = () => setView(b.dataset.cam)));
$('recenter').onclick = () => {
  if (rig.mode === 'overview') rig.resetOverview();
  else if (state.game) faceTurn();
};

const controls = new Controls($('view'), rig, {
  canShoot: () => ui.screen() === 'game' && state.game?.turn === state.me && !state.shooting && !world.busy && $('offline').hidden,
  marbleOnScreen: () => world.toScreen(state.me),
  onAim: ui.power,
  onShoot: (shot) => net.send({ t: 'shoot', ...shot }),
  onToggleView: () => setView(rig.mode === 'player' ? 'overview' : 'player'),
});

// ---------- menus ----------

let setupMode = 'create';

function openSetup(mode) {
  setupMode = mode;
  const label = mode === 'create' ? 'Create game' : 'Join game';
  $('setup-title').textContent = $('setup-go').textContent = label;
  $('code-field').hidden = mode === 'create';
  $('name').value = settings.name;
  $('setup-problem').textContent = '';
  $('setup-go').disabled = false;
  pickColor(settings.color);
  ui.show('setup');
  if (matchMedia('(pointer: fine)').matches) (mode === 'join' && !$('code').value ? $('code') : $('name')).focus();
}
function pickColor(id) {
  save({ color: id });
  ui.swatches($('setup-colors'), id, [], pickColor);
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const go = b.dataset.go;
  if (go === 'menu') ui.show('menu');
  else if (go === 'create' || go === 'join') openSetup(go);
  else if (go || b.dataset.dialog) $(go ?? b.dataset.dialog).showModal();
  if ('close' in b.dataset) b.closest('dialog').close();
  if ('leave' in b.dataset) leave();
});

$('setup').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('name').value.trim(), code = $('code').value.trim().toUpperCase();
  const problem = setupMode === 'join' && code.length !== 4 ? 'Enter the four-letter room code.' : !name ? 'Enter your name.' : '';
  $('setup-problem').textContent = problem;
  if (problem) return;
  save({ name });
  $('setup-go').disabled = true;
  net.send(setupMode === 'create' ? { t: 'create', name, color: settings.color } : { t: 'join', code, name, color: settings.color });
});

async function enterLobby() {
  $('lobby-problem').textContent = '';
  ui.show('lobby');
  const { code } = state.room;
  let base = location.origin, others = [];
  if (/^(localhost|127\.|\[::1\])/.test(location.hostname)) {
    try {
      const { urls } = await (await fetch('/lan.json')).json();
      if (urls.length) [base, ...others] = urls;
    } catch { /* keep this address */ }
  }
  ui.showAddress(`${base}/?room=${code}`, others.slice(0, 2));
}

$('start').onclick = $('again').onclick = () => net.send({ t: 'start' });
$('to-lobby').onclick = enterLobby;
$('open-pause').onclick = () => $('pause').showModal();

// Restarting and leaving need a second tap.
for (const [id, action] of [['restart', () => net.send({ t: 'start' })], ['quit', leave]]) {
  const b = $(id);
  let armed = null;
  const disarm = () => {
    if (armed) b.textContent = armed;
    armed = null;
  };
  b.onclick = () => {
    if (armed) {
      disarm();
      $('pause').close();
      action();
    } else {
      armed = b.textContent;
      b.textContent = b.dataset.confirm;
      setTimeout(disarm, 3500);
    }
  };
}

function leave() {
  net.leave();
  backToMenu();
}
function backToMenu() {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  controls.cancelAim();
  $('offline').hidden = true;
  Object.assign(state, { me: null, room: null, game: null, players: {}, shooting: false });
  ui.show('menu');
  world.recording = null;
  world.moves = [];
  menuScene();
}

// ---------- settings ----------

$('set-sound').checked = settings.sound;
$('set-speed').value = settings.cameraSpeed;
$('set-quality').value = settings.quality;
$('set-sound').onchange = (e) => save({ sound: e.target.checked });
$('set-speed').oninput = (e) => save({ cameraSpeed: Number(e.target.value) });
$('set-quality').onchange = (e) => {
  const before = lowQuality();
  save({ quality: e.target.value });
  // Rebuilding the renderer is simplest with a reload; our seat in the room is kept.
  if (before !== lowQuality()) location.reload();
};

// ---------- main loop ----------

addEventListener('resize', () => {
  world.resize();
  rig.resetOverview();
  if (ui.screen() !== 'game') menuView();
});

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const inGame = !!state.game;
  let changed = world.update(dt);
  if (inGame && state.shooting) {
    const m = world.marbles.get(state.shooter);
    if (m) rig.follow(m.position);
  }
  if (!inGame && !calm.matches) rig.player.yaw = 0.5 + Math.sin(now / 9000) * 0.35;
  changed = rig.update(dt) || changed;
  if (changed || world.dirty) {
    world.render();
    if (inGame) ui.tags(state, world);
  }
  if (inGame) ui.clock(state);
}

menuScene();
requestAnimationFrame(frame);

const invited = new URLSearchParams(location.search).get('room');
if (net.seat) net.connect();
else if (invited) {
  $('code').value = invited.slice(0, 4).toUpperCase();
  openSetup('join');
}
