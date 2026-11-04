import assert from 'node:assert/strict';
import test from 'node:test';
import { visualAimEdgePoint, visualAimHeight } from './visualAim.ts';

test('visual aim line starts at the attacker edge facing its target', () => {
  const diagonal = visualAimEdgePoint({ x: 0, z: 0 }, { x: 3, z: 4 }, 0.5);
  assert.ok(Math.abs(diagonal.x - 0.3) < 1e-9);
  assert.ok(Math.abs(diagonal.z - 0.4) < 1e-9);
  const nearby = visualAimEdgePoint({ x: 0, z: 0 }, { x: 0.2, z: 0 }, 0.5);
  assert.ok(Math.abs(nearby.x - 0.18) < 1e-9);
  assert.equal(nearby.z, 0);
  assert.deepEqual(
    visualAimEdgePoint({ x: 2, z: 3 }, { x: 2, z: 3 }, 0.5),
    { x: 2, z: 3 },
  );
});

test('visual aim points use artwork center and the requested head or leg region', () => {
  const bounds = { bottom: 2, top: 18 };
  assert.equal(visualAimHeight(bounds, null), 10);
  assert.equal(visualAimHeight(bounds, 'head'), 17);
  assert.equal(visualAimHeight(bounds, 'legs'), 6);
});

test('visual aim points follow elevated and enlarged artwork bounds', () => {
  const bounds = { bottom: 7.5, top: 15.5 };
  assert.equal(visualAimHeight(bounds, null), 11.5);
  assert.equal(visualAimHeight(bounds, 'head'), 15);
  assert.equal(visualAimHeight(bounds, 'legs'), 9.5);
});
