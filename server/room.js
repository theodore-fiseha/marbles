// One room: who is in it, who hosts it, and the game being played.

import { randomBytes, randomInt } from 'node:crypto';
import { COLORS, MAX_PLAYERS, MIN_PLAYERS, NAME_MAX, SHOT, powerToSpeed } from '../shared/constants.js';
import { Game } from './game.js';
import { MarblePhysics } from './physics.js';

const TURN_SECONDS = 60;
const AFTER_SHOT_MS = 900; // pause between marbles stopping and the next turn
const RECONNECT_MS = 45_000; // how long a dropped player keeps their place

export class Room {
  constructor(code, onEmpty) {
    this.code = code;
    this.onEmpty = onEmpty;
    this.players = []; // { id, token, name, color, socket, dropTimer }
    this.hostId = null;
    this.game = null;
    this.names = {}; // everyone who took part in this game, including those who left
    this.recordingEndsAt = 0;
    this.pendingNotices = [];
    this.timer = null;
    this.closed = false;
  }

  get playing() {
    return !!this.game && this.game.phase !== 'over';
  }

  // ---------- joining and leaving ----------

  add(socket, { name, color }) {
    if (this.playing) throw new Error('That game has already started. Ask the host to let you in after this round.');
    if (this.players.length >= MAX_PLAYERS) throw new Error(`That room is full (${MAX_PLAYERS} players).`);
    const player = {
      id: 'p' + randomBytes(4).toString('hex'),
      token: randomBytes(12).toString('hex'),
      name: this.#freeName(name),
      color: this.#freeColor(color),
      socket,
      dropTimer: null,
    };
    this.players.push(player);
    this.hostId ??= player.id;
    this.#welcome(player);
    this.broadcastRoom();
    return player;
  }

  rejoin(socket, token) {
    const player = this.players.find((p) => p.token === token);
    if (!player) return null;
    clearTimeout(player.dropTimer);
    const old = player.socket;
    player.socket = socket;
    if (old && old !== socket) old.close(4000, 'Opened elsewhere');
    this.#welcome(player);
    this.broadcastRoom();
    if (this.game) {
      this.#send(player, this.#startMessage());
      this.#send(player, this.#stateMessage());
    }
    return player;
  }

  /** Connection dropped: keep the seat for a while, phones lose Wi-Fi when they lock. */
  drop(player) {
    player.socket = null;
    clearTimeout(player.dropTimer);
    player.dropTimer = setTimeout(() => this.leave(player), RECONNECT_MS);
    this.broadcastRoom();
  }

  leave(player) {
    if (this.closed || !this.players.includes(player)) return;
    clearTimeout(player.dropTimer);
    this.players = this.players.filter((p) => p !== player);
    if (player.id === this.hostId) {
      this.close('The host left, so the room has closed.');
      return;
    }
    if (this.playing) {
      const wasTurn = this.game.turn;
      const notices = this.game.leave(player.id);
      if (Date.now() < this.recordingEndsAt) this.pendingNotices.push(...notices);
      else this.#publish(notices, this.game.turn !== wasTurn);
    }
    this.broadcastRoom();
  }

  close(reason) {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    this.broadcast({ t: 'closed', reason });
    for (const p of this.players) clearTimeout(p.dropTimer);
    this.players = [];
    this.game?.physics.dispose();
    this.game = null;
    this.onEmpty(this);
  }

  recolor(player, color) {
    if (this.playing) return;
    const taken = this.players.some((p) => p !== player && p.color === color);
    if (!taken && COLORS.some((c) => c.id === color)) player.color = color;
    this.broadcastRoom();
  }

  // ---------- playing ----------

  start(player) {
    if (player.id !== this.hostId) throw new Error('Only the host can start the game.');
    const ready = this.players.filter((p) => p.socket);
    if (ready.length < MIN_PLAYERS) throw new Error(`You need at least ${MIN_PLAYERS} players to start.`);
    clearTimeout(this.timer);
    this.game?.physics.dispose();
    this.recordingEndsAt = 0;
    this.pendingNotices = [];
    this.game = new Game(ready.map((p) => p.id), new MarblePhysics(randomInt(1, 1_000_000)));
    this.names = Object.fromEntries(ready.map((p) => [p.id, { id: p.id, name: p.name, color: p.color }]));
    this.broadcastRoom();
    this.broadcast(this.#startMessage());
    this.#publish([], true);
  }

  shoot(player, msg) {
    if (!this.playing || this.game.turn !== player.id || Date.now() < this.recordingEndsAt) return;
    const { power, yaw, elevation } = msg;
    if (![power, yaw, elevation].every(Number.isFinite) || power < SHOT.minPower) return;
    const maxEl = (SHOT.maxElevation * Math.PI) / 180;
    clearTimeout(this.timer);
    const { recording, notices } = this.game.shoot(player.id, {
      speed: powerToSpeed(power),
      yaw,
      elevation: Math.min(maxEl, Math.max(0, elevation)),
    });
    this.broadcast({
      t: 'shot',
      by: player.id,
      recording,
      out: notices.filter((n) => n.type === 'eliminated').map((n) => n.id),
    });
    const wait = recording.duration * 1000 + AFTER_SHOT_MS;
    this.recordingEndsAt = Date.now() + wait;
    this.pendingNotices = notices;
    this.timer = setTimeout(() => {
      this.recordingEndsAt = 0;
      const all = this.pendingNotices;
      this.pendingNotices = [];
      this.#publish(all, true);
    }, wait);
  }

  /** Send the new state to everyone and, if the turn moved on, restart the turn clock. */
  #publish(notices, newTurn) {
    if (newTurn || !this.playing) {
      clearTimeout(this.timer);
      if (this.playing) {
        this.turnEndsAt = Date.now() + TURN_SECONDS * 1000;
        this.timer = setTimeout(() => this.#publish(this.game.skip(this.game.turn), true), TURN_SECONDS * 1000);
      }
    }
    this.broadcast({ ...this.#stateMessage(), notices });
    if (!this.playing) this.broadcastRoom();
  }

  // ---------- messages ----------

  #startMessage() {
    return { t: 'start', seed: this.game.physics.terrain.seed, players: Object.values(this.names) };
  }

  #stateMessage() {
    return {
      t: 'state',
      ...this.game.view(),
      // Someone who rejoins mid-shot sees the result early; their clock starts late.
      msLeft: this.playing ? Math.max(0, (this.turnEndsAt ?? 0) - Date.now()) : 0,
      notices: [],
    };
  }

  #welcome(player) {
    this.#send(player, { t: 'welcome', id: player.id, token: player.token, code: this.code });
  }

  broadcastRoom() {
    this.broadcast({
      t: 'room',
      code: this.code,
      hostId: this.hostId,
      playing: this.playing,
      players: this.players.map((p) => ({ id: p.id, name: p.name, color: p.color, online: !!p.socket })),
    });
  }

  broadcast(msg) {
    const text = JSON.stringify(msg);
    for (const p of this.players) if (p.socket?.readyState === 1) p.socket.send(text);
  }

  #send(player, msg) {
    if (player.socket?.readyState === 1) player.socket.send(JSON.stringify(msg));
  }

  #freeName(raw) {
    const base = String(raw ?? '').replace(/[\p{C}<>]/gu, '').trim().slice(0, NAME_MAX) || 'Player';
    let name = base;
    for (let n = 2; this.players.some((p) => p.name.toLowerCase() === name.toLowerCase()); n++) {
      name = `${base.slice(0, NAME_MAX - 2)} ${n}`;
    }
    return name;
  }

  #freeColor(wanted) {
    const free = COLORS.filter((c) => !this.players.some((p) => p.color === c.id));
    return (free.find((c) => c.id === wanted) ?? free[0]).id;
  }
}
