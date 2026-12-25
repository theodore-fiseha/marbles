import assert from 'node:assert/strict';
import test from 'node:test';
import { MarblePhysics } from '../server/physics.js';
import { MARBLE_RADIUS, START_DISTANCE, powerToSpeed } from '../shared/constants.js';

test('marbles start two metres from the hole, all at the same distance', () => {
  const p = new MarblePhysics(5);
  p.spawn(['a', 'b', 'c', 'd', 'e']);
  for (const id of ['a', 'b', 'c', 'd', 'e']) assert.ok(Math.abs(p.distance(id) - START_DISTANCE) < 0.4);
});

test('even full-power shots stay on the field and come to rest', () => {
  const p = new MarblePhysics(11);
  p.spawn(['a', 'b', 'c']);
  for (let i = 0; i < 60; i++) {
    const id = 'abc'[i % 3];
    const { recording } = p.shoot(id, { speed: powerToSpeed(1), yaw: i * 1.7, elevation: (i % 5) * 0.25 });
    assert.ok(recording.duration <= 14.1);
    for (const [x, y, z] of Object.values(p.snapshot())) {
      assert.ok(Math.abs(x) < 18 && z > -18 && z < 26, `off the field at ${x}, ${z}`);
      assert.ok(y > p.terrain.heightAt(x, z) + MARBLE_RADIUS * 0.4, 'sank into the ground');
    }
  }
});

test('a returned attacker rests in the hole, even when it is shared', () => {
  const p = new MarblePhysics(3);
  p.spawn(['a', 'b']);
  p.returnToHole('a');
  assert.ok(p.inHole('a'));
  p.returnToHole('b');
  assert.ok(p.inHole('a') && p.inHole('b'));
});
