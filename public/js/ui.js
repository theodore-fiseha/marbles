// Screens, HUD and messages. Reads the shared state object and writes to the page;
// it never decides anything about the game.

import { COLORS, MAX_PLAYERS, MIN_PLAYERS } from '/shared/constants.js';
import qrcode from '../vendor/qrcode.js';

export const $ = (id) => document.getElementById(id);
const hex = (id) => COLORS.find((c) => c.id === id)?.hex ?? '#888';

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

export function marble(color) {
  const m = el('i', { className: 'marble' });
  m.style.setProperty('--c', hex(color));
  return m;
}

export function show(screen) {
  document.body.dataset.screen = screen;
}
export const screen = () => document.body.dataset.screen;

export function swatches(box, selected, taken, onPick) {
  box.replaceChildren(...COLORS.map((c) => {
    const b = el('button', { type: 'button', title: c.name, disabled: taken.includes(c.id), onclick: () => onPick(c.id) }, marble(c.id));
    b.setAttribute('aria-label', c.name + (b.disabled ? ', taken' : ''));
    b.setAttribute('aria-pressed', c.id === selected);
    return b;
  }));
}

export function toast(text, big = false) {
  const p = el('p', { textContent: text, className: big ? 'big' : '' });
  $('toasts').append(p);
  while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
  setTimeout(() => p.remove(), big ? 3600 : 2800);
}

// ---------- lobby ----------

let drawnUrl = '';
export function showAddress(url, others) {
  if (url === drawnUrl) return;
  drawnUrl = url;
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  $('lobby-url').textContent = url.replace(/^https?:\/\//, '').replace(/\/\?.*/, '');
  $('lobby-alt').textContent = others.length ? `If that doesn't open, try ${others.map((o) => o.replace('http://', '')).join(' or ')}` : '';
}

export function lobby(s, onColor) {
  const me = s.room.players.find((p) => p.id === s.me);
  if (!me) return;
  const host = s.room.players.find((p) => p.id === s.room.hostId);
  const isHost = s.me === s.room.hostId;
  const ready = s.room.players.filter((p) => p.online).length;
  $('lobby-code').textContent = s.room.code;
  $('lobby-count').textContent = `Players, ${s.room.players.length} of ${MAX_PLAYERS}`;
  $('lobby-players').replaceChildren(...s.room.players.map((p) => el('li', {},
    marble(p.color),
    el('span', { textContent: p.name + (p.id === s.me ? ' (you)' : '') }),
    p.id === s.room.hostId ? el('span', { className: 'badge', textContent: 'Host' }) : null,
    p.online ? null : el('span', { className: 'badge', textContent: 'Reconnecting' }),
  )));
  swatches($('lobby-colors'), me.color, s.room.players.filter((p) => p !== me).map((p) => p.color), onColor);
  $('start').hidden = !isHost;
  $('start').disabled = ready < MIN_PLAYERS;
  $('lobby-wait').textContent = !isHost ? `Waiting for ${host?.name ?? 'the host'} to start` : ready < MIN_PLAYERS ? 'You need one more player' : '';
  resultsActions(s);
}

// ---------- in game ----------

export function hud(s) {
  const g = s.game;
  const mine = g.turn === s.me;
  const name = (id) => s.players[id]?.name ?? 'Someone';
  const offline = new Set(s.room.players.filter((p) => !p.online).map((p) => p.id));

  const order = [...g.ranking.map((r) => ({ ...r })), ...[...g.eliminated].reverse().map((e) => ({ id: e.id, out: true }))];
  $('players').replaceChildren(...order.map((r) => {
    const holds = r.id === g.attacker;
    const status = r.out ? 'Out' : holds ? 'In the hole' : offline.has(r.id) ? 'Offline' : `${r.cm} cm`;
    return el('li', { className: [r.out && 'out', r.id === g.turn && 'now', holds && 'holds'].filter(Boolean).join(' ') },
      marble(s.players[r.id]?.color),
      el('span', { textContent: r.id === s.me ? 'You' : name(r.id) }),
      el('small', { textContent: status }),
    );
  }));

  $('turn').classList.toggle('mine', mine);
  $('turn-title').textContent = mine ? 'Your shot' : g.turn ? `${name(g.turn)}'s shot` : '';
  const iAttack = g.attacker === s.me;
  s.detail =
    g.phase === 'opening' ? 'Opening round, one shot each' :
    g.phase === 'contest' ? 'The hole is free, closest goes first' :
    iAttack ? (mine ? 'You hold the hole. Hit a marble to knock it out' : 'You hold the hole') :
    `${name(g.attacker)} holds the hole`;
  $('height').hidden = !g.alive.includes(s.me);
  $('hint').textContent = !g.alive.includes(s.me) ? "You're out. Watch from any angle" : mine ? 'Press your marble, drag back and let go' : '';
  clock(s);
}

export function clock(s) {
  if (!s.game?.turn) return;
  const left = Math.ceil((s.turnEndsAt - performance.now()) / 1000);
  const text = left <= 15 && !s.shooting ? `${s.detail}. ${Math.max(0, left)} s left` : s.detail;
  if ($('turn-detail').textContent !== text) $('turn-detail').textContent = text;
}

export function power(value) {
  $('power').hidden = value == null;
  $('hint').hidden = value != null;
  if (value == null) return;
  $('power').lastElementChild.style.transform = `scaleX(${value})`;
  $('power-value').textContent = value ? `Power ${Math.round(value * 100)}%` : 'Let go to cancel';
}

const tagNodes = new Map();
export function tags(s, world) {
  for (const [id, node] of tagNodes) if (!world.marbles.has(id)) (node.remove(), tagNodes.delete(id));
  const placed = [];
  for (const id of world.marbles.keys()) {
    const p = s.players[id];
    if (!p) continue;
    let node = tagNodes.get(id);
    if (!node) {
      node = el('div', { textContent: id === s.me ? 'You' : p.name });
      node.style.setProperty('--c', hex(p.color));
      $('tags').append(node);
      tagNodes.set(id, node);
    }
    const at = world.toScreen(id, 0.45);
    node.style.visibility = at ? '' : 'hidden';
    if (!at) continue;
    // Stack names that would cover each other.
    node.w ??= node.offsetWidth || undefined;
    const w = node.w ?? 50;
    while (placed.some((q) => Math.abs(q.x - at.x) < (q.w + w) / 2 + 3 && Math.abs(q.y - at.y) < 24)) at.y -= 6;
    placed.push({ x: at.x, y: at.y, w });
    node.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -115%)`;
  }
}
export const clearToasts = () => $('toasts').replaceChildren();

export function clearTags() {
  for (const node of tagNodes.values()) node.remove();
  tagNodes.clear();
}

// ---------- results ----------

export function results(s) {
  const g = s.game, w = s.players[g.winner];
  $('result-title').replaceChildren(...(w ? [marble(w.color), g.winner === s.me ? 'You win!' : `${w.name} wins!`] : ['Nobody is left']));
  $('result-list').replaceChildren(...[...g.eliminated].reverse().map((e) => el('li', {},
    marble(s.players[e.id].color),
    el('span', { textContent: e.id === s.me ? 'You' : s.players[e.id].name }),
    el('small', { textContent: e.by ? `Knocked out by ${e.by === s.me ? 'you' : s.players[e.by].name}` : 'Left the game' }),
  )));
  resultsActions(s);
}

function resultsActions(s) {
  const isHost = s.me === s.room.hostId;
  const enough = s.room.players.filter((p) => p.online).length >= MIN_PLAYERS;
  $('again').hidden = !isHost;
  $('again').disabled = !enough;
  $('again-wait').textContent = !isHost ? 'The host can start another game' : enough ? '' : 'You need one more player';
}
