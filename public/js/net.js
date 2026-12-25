// Connection to the game server. Reconnects by itself while we are in a room.

const SEAT = 'marbles.seat'; // per tab, so two tabs can be two players

export class Net extends EventTarget {
  #socket = null;
  #queue = [];
  #retry = null;

  constructor() {
    super();
    try {
      this.seat = JSON.parse(sessionStorage.getItem(SEAT));
    } catch {
      this.seat = null;
    }
    // Phones freeze sockets in the background; check straight away on return.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.seat && this.#socket?.readyState !== 1) this.connect();
    });
  }

  connect() {
    if (this.#socket && this.#socket.readyState <= 1) return;
    clearTimeout(this.#retry);
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.#socket = socket;
    socket.onopen = () => {
      this.#emit('online');
      if (this.seat) socket.send(JSON.stringify({ t: 'rejoin', ...this.seat }));
      for (const m of this.#queue.splice(0)) socket.send(m);
    };
    socket.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.t === 'welcome') this.#remember({ code: msg.code, token: msg.token });
      if (msg.t === 'closed' || msg.t === 'gone') this.#remember(null);
      this.#emit(msg.t, msg);
    };
    socket.onclose = (e) => {
      if (socket !== this.#socket) return;
      if (e.code === 4000) {
        this.#remember(null);
        return this.#emit('closed', { reason: 'This game is now open in another tab.' });
      }
      const waiting = this.#queue.length > 0;
      this.#queue = [];
      if (this.seat) {
        this.#emit('offline');
        this.#retry = setTimeout(() => this.connect(), 1500);
      } else if (waiting) {
        this.#emit('error', { message: 'Could not reach the game. Check that the host is still running it and that you are on the same Wi-Fi.' });
      }
    };
  }

  send(msg) {
    const text = JSON.stringify(msg);
    if (this.#socket?.readyState === 1) this.#socket.send(text);
    else {
      this.#queue.push(text);
      this.connect();
    }
  }

  leave() {
    this.send({ t: 'leave' });
    this.#remember(null);
  }

  #remember(seat) {
    this.seat = seat;
    try {
      if (seat) sessionStorage.setItem(SEAT, JSON.stringify(seat));
      else sessionStorage.removeItem(SEAT);
    } catch { /* private mode */ }
  }

  #emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }
}
