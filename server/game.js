// The rules of ብይ. Knows nothing about networking or rendering, and only talks to
// physics through a handful of methods, so it can be tested with a stand-in.
//
//   opening  every player shoots once, in random order
//   contest  nobody holds the hole: closest player tries first, then the next closest
//   attack   one player holds the hole; their marble eliminates whatever it hits
//   over     one player left

export class Game {
  constructor(playerIds, physics, rng = Math.random) {
    this.physics = physics;
    this.alive = [...playerIds];
    this.eliminated = []; // [{ id, by }] in the order they went out
    this.attacker = null;
    this.holeOrder = []; // marbles lying in the hole, first in first
    this.winner = null;
    this.phase = 'opening';
    this.queue = shuffle(playerIds, rng);
    physics.spawn(this.alive);
  }

  get turn() {
    return this.phase === 'over' ? null : this.queue[0];
  }

  /** Distances from the hole, closest first. */
  ranking() {
    return this.alive
      .map((id) => ({ id, distance: this.physics.distance(id) }))
      .sort((a, b) => a.distance - b.distance);
  }

  /** Play one shot. Returns { recording, notices }. */
  shoot(id, shot) {
    if (id !== this.turn) throw new Error('Not your turn');
    const { recording, hits, entries } = this.physics.shoot(id, shot);
    const notices = [];
    this.queue.shift();

    if (this.phase === 'attack' && id === this.attacker) {
      for (const victim of hits) {
        this.#eliminate(victim, id);
        notices.push({ type: 'eliminated', id: victim, by: id });
      }
      // Shooting sends the attacker's own marble out, so it goes back in the hole
      // afterwards. Only another player can knock the attacker out.
      if (this.alive.length > 1) this.physics.returnToHole(id);
    }

    this.#updateHole(entries, id);
    this.#next(notices);
    return { recording, notices };
  }

  /** The player ran out of time: they lose this shot. */
  skip(id) {
    if (id !== this.turn) return [];
    const notices = [{ type: 'skipped', id }];
    this.queue.shift();
    this.#next(notices);
    return notices;
  }

  /** A player left for good. */
  leave(id) {
    if (this.phase === 'over' || !this.alive.includes(id)) return [];
    const notices = [{ type: 'left', id }];
    this.#eliminate(id, null);
    this.#updateHole([], null);
    this.#next(notices);
    return notices;
  }

  #eliminate(id, by) {
    this.alive = this.alive.filter((p) => p !== id);
    this.queue = this.queue.filter((p) => p !== id);
    this.holeOrder = this.holeOrder.filter((p) => p !== id);
    this.eliminated.push({ id, by });
    this.physics.remove(id);
  }

  #updateHole(entries, shooter) {
    this.holeOrder = this.holeOrder.filter((p) => this.alive.includes(p) && this.physics.inHole(p));
    // Earliest arrival first; the shooter wins any leftover tie.
    const arrivals = [...entries, shooter, ...this.alive];
    for (const p of arrivals) {
      if (this.alive.includes(p) && !this.holeOrder.includes(p) && this.physics.inHole(p)) this.holeOrder.push(p);
    }
  }

  #next(notices) {
    if (this.alive.length <= 1) {
      this.phase = 'over';
      this.winner = this.alive[0] ?? null;
      this.queue = [];
      notices.push({ type: 'winner', id: this.winner });
      return;
    }

    if (this.phase === 'opening') {
      if (this.queue.length) return;
      this.phase = 'contest';
    }

    if (this.attacker && !this.holeOrder.includes(this.attacker)) {
      if (this.alive.includes(this.attacker)) notices.push({ type: 'dethroned', id: this.attacker });
      this.attacker = null;
      this.phase = 'contest';
      this.queue = [];
    }

    if (!this.attacker && this.holeOrder.length) {
      this.attacker = this.holeOrder[0];
      this.phase = 'attack';
      this.queue = [];
      notices.push({ type: 'attacker', id: this.attacker });
    }

    if (!this.queue.length) {
      const byDistance = this.ranking().map((r) => r.id);
      this.queue = this.attacker
        ? [this.attacker, ...byDistance.filter((p) => p !== this.attacker)]
        : byDistance;
    }
  }

  view() {
    return {
      phase: this.phase,
      turn: this.turn,
      queue: this.queue,
      attacker: this.attacker,
      alive: this.alive,
      eliminated: this.eliminated,
      winner: this.winner,
      ranking: this.ranking().map((r) => ({ id: r.id, cm: Math.round(r.distance * 10) })),
      marbles: this.physics.snapshot(),
    };
  }
}

function shuffle(list, rng) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
