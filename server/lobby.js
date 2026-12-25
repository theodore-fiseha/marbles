// Turns WebSocket messages into room actions. This is the only place that knows about
// sockets and room codes; swap it out to run the same rooms behind a public backend.

import { randomInt } from 'node:crypto';
import { Room } from './room.js';

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
const MAX_ROOMS = 200;

export class Lobby {
  constructor() {
    this.rooms = new Map();
  }

  connect(socket) {
    let room = null, player = null;
    socket.isAlive = true;
    socket.on('pong', () => (socket.isAlive = true));

    const fail = (message) => socket.readyState === 1 && socket.send(JSON.stringify({ t: 'error', message }));
    const attach = (r, p) => ([room, player] = [r, p]);

    socket.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      // The room may have closed under us, or this seat may be open in another tab.
      if (room && (room.closed || player.socket !== socket)) room = player = null;

      try {
        switch (msg.t) {
          case 'create': {
            if (room) return;
            if (this.rooms.size >= MAX_ROOMS) throw new Error('This server is full. Try again later.');
            const r = new Room(this.#newCode(), (gone) => this.rooms.delete(gone.code));
            this.rooms.set(r.code, r);
            attach(r, r.add(socket, msg));
            break;
          }
          case 'join': {
            if (room) return;
            const r = this.rooms.get(String(msg.code ?? '').trim().toUpperCase());
            if (!r) throw new Error('No room has that code. Check it with the host.');
            attach(r, r.add(socket, msg));
            break;
          }
          case 'rejoin': {
            if (room) return;
            const r = this.rooms.get(String(msg.code ?? ''));
            const p = r?.rejoin(socket, msg.token);
            if (p) attach(r, p);
            else socket.send(JSON.stringify({ t: 'gone' }));
            break;
          }
          case 'leave':
            if (room) room.leave(player);
            room = player = null;
            break;
          case 'color':
            room?.recolor(player, msg.color);
            break;
          case 'start':
            room?.start(player);
            break;
          case 'shoot':
            room?.shoot(player, msg);
            break;
        }
      } catch (err) {
        fail(err.message);
      }
    });

    socket.on('close', () => {
      if (room && !room.closed && player.socket === socket) room.drop(player);
    });
    socket.on('error', () => {});
  }

  #newCode() {
    let code;
    do {
      code = Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    } while (this.rooms.has(code));
    return code;
  }
}
