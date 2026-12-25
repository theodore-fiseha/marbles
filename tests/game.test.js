import assert from 'node:assert/strict';
import test from 'node:test';
import { Game } from '../server/game.js';

/** Stand-in physics: each shot is scripted with the distances and hits it leads to. */
class FakePhysics {
  spawn(ids) {
    this.d = Object.fromEntries(ids.map((id) => [id, 20]));
  }
  distance(id) { return this.d[id]; }
  inHole(id) { return this.d[id] < 1; }
  remove(id) { delete this.d[id]; }
  returnToHole(id) { this.d[id] = 0; }
  snapshot() { return {}; }
  shoot(id, { to = {}, hits = [], entries = [] }) {
    Object.assign(this.d, to);
    return { hits, entries, recording: {} };
  }
}
const setup = (ids) => new Game(ids, new FakePhysics());
const types = (r) => r.notices.map((n) => n.type);

/** Everyone shoots; a ends nearest, then b, then c... */
function opening(game, distances) {
  while (game.phase === 'opening') game.shoot(game.turn, { to: { [game.turn]: distances[game.turn] } });
}

test('opening: everyone shoots once, in random order', () => {
  const firsts = new Set();
  for (let i = 0; i < 60; i++) {
    const g = setup(['a', 'b', 'c']);
    firsts.add(g.turn);
    const seen = [];
    while (g.phase === 'opening') { seen.push(g.turn); g.shoot(g.turn, { to: { [g.turn]: 5 } }); }
    assert.deepEqual(seen.sort(), ['a', 'b', 'c']);
  }
  assert.equal(firsts.size, 3);
});

test('contest: closest goes first, a miss passes to the next closest, then re-ranks', () => {
  const g = setup(['a', 'b', 'c']);
  opening(g, { a: 8, b: 3, c: 5 });
  assert.equal(g.phase, 'contest');
  assert.deepEqual(g.queue, ['b', 'c', 'a']);
  g.shoot('b', { to: { b: 9 } });
  assert.equal(g.turn, 'c');
  g.shoot('c', { to: { c: 7 } });
  g.shoot('a', { to: { a: 2 } });
  assert.deepEqual(g.queue, ['a', 'c', 'b']);
});

test('first into the hole becomes attacker and shoots next', () => {
  const g = setup(['a', 'b', 'c']);
  opening(g, { a: 8, b: 3, c: 5 });
  const r = g.shoot('b', { to: { b: 0 }, entries: ['b'] });
  assert.deepEqual(types(r), ['attacker']);
  assert.equal(g.attacker, 'b');
  assert.deepEqual(g.queue, ['b', 'c', 'a']);
});

test('a marble in the hole after the opening round takes the attack, earliest first', () => {
  const g = setup(['a', 'b']);
  const [first, second] = g.queue;
  g.shoot(first, { to: { [first]: 0.5 }, entries: [first] });
  assert.equal(g.phase, 'opening');
  g.shoot(second, { to: { [second]: 0.1 }, entries: [second] });
  assert.equal(g.attacker, first);
});

test('attacker eliminates what it hits, returns to the hole, and the last player wins', () => {
  const g = setup(['a', 'b', 'c']);
  opening(g, { a: 2, b: 3, c: 5 });
  g.shoot('a', { to: { a: 0 }, entries: ['a'] });
  let r = g.shoot('a', { to: { a: 6 }, hits: ['b'] });
  assert.deepEqual(types(r), ['eliminated']);
  assert.equal(g.attacker, 'a');
  assert.ok(g.physics.inHole('a'));
  assert.equal(g.turn, 'c');
  g.shoot('c', { to: { c: 4 } });
  r = g.shoot('a', { hits: ['c'] });
  assert.deepEqual(types(r), ['eliminated', 'winner']);
  assert.equal(g.winner, 'a');
  assert.deepEqual(g.eliminated.map((e) => e.id), ['b', 'c']);
  assert.equal(g.turn, null);
});

test('hits by anyone but the attacker eliminate nobody', () => {
  const g = setup(['a', 'b', 'c']);
  opening(g, { a: 2, b: 3, c: 5 });
  g.shoot('a', { hits: ['b'] });
  assert.equal(g.alive.length, 3);
  g.shoot('b', { to: { b: 0 }, entries: ['b'] });
  g.shoot('b', {});
  g.shoot(g.turn, { hits: ['b', 'c'] });
  assert.equal(g.alive.length, 3);
});

test('knocking the attacker out reopens the contest, closest first', () => {
  const g = setup(['a', 'b', 'c']);
  opening(g, { a: 2, b: 3, c: 5 });
  g.shoot('a', { to: { a: 0 }, entries: ['a'] });
  g.shoot('a', {});
  const r = g.shoot('b', { to: { a: 4, b: 2 }, hits: ['a'] });
  assert.deepEqual(types(r), ['dethroned']);
  assert.equal(g.attacker, null);
  assert.equal(g.phase, 'contest');
  assert.deepEqual(g.queue, ['b', 'a', 'c']);
});

test('knocking the attacker out and staying in takes over the attack', () => {
  const g = setup(['a', 'b', 'c']);
  opening(g, { a: 2, b: 3, c: 5 });
  g.shoot('a', { to: { a: 0 }, entries: ['a'] });
  g.shoot('a', {});
  const r = g.shoot('b', { to: { a: 4, b: 0 }, hits: ['a'], entries: ['b'] });
  assert.deepEqual(types(r), ['dethroned', 'attacker']);
  assert.equal(g.attacker, 'b');
  assert.equal(g.turn, 'b');
});

test('joining the attacker in the hole does not take the attack away', () => {
  const g = setup(['a', 'b']);
  opening(g, { a: 2, b: 3 });
  g.shoot('a', { to: { a: 0 }, entries: ['a'] });
  g.shoot('a', {});
  g.shoot('b', { to: { b: 0.5 }, entries: ['b'] });
  assert.equal(g.attacker, 'a');
  assert.equal(g.turn, 'a');
});

test('eliminated players and players out of turn cannot shoot', () => {
  const g = setup(['a', 'b', 'c']);
  opening(g, { a: 2, b: 3, c: 5 });
  assert.throws(() => g.shoot('c', {}));
  g.shoot('a', { to: { a: 0 }, entries: ['a'] });
  g.shoot('a', { hits: ['b'] });
  assert.throws(() => g.shoot('b', {}));
});

test('leaving and timing out both move the game on', () => {
  const g = setup(['a', 'b', 'c']);
  opening(g, { a: 2, b: 3, c: 5 });
  g.skip('a');
  assert.equal(g.turn, 'b');
  g.leave('b');
  assert.equal(g.turn, 'c');
  assert.equal(g.leave('c').at(-1).type, 'winner');
  assert.equal(g.winner, 'a');
});

test('attacker leaving frees the hole', () => {
  const g = setup(['a', 'b', 'c']);
  opening(g, { a: 2, b: 3, c: 5 });
  g.shoot('a', { to: { a: 0 }, entries: ['a'] });
  g.leave('a');
  assert.equal(g.phase, 'contest');
  assert.equal(g.turn, 'b');
});
