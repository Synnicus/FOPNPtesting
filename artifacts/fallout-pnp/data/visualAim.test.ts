import assert from 'node:assert/strict';
import test from 'node:test';
import { visualAimEdgePoint, visualAimEdgePoints, visualAimHeight } from './visualAim.ts';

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

test('visual aim line ends at both footprint edges and keeps a gap for nearby tokens', () => {
  const edges = visualAimEdgePoints({ x: 0, z: 0 }, { x: 3, z: 4 }, 0.5, 0.75);
  assert.ok(Math.abs(edges.start.x - 0.3) < 1e-9);
  assert.ok(Math.abs(edges.start.z - 0.4) < 1e-9);
  assert.ok(Math.abs(edges.end.x - 2.55) < 1e-9);
  assert.ok(Math.abs(edges.end.z - 3.4) < 1e-9);

  const nearby = visualAimEdgePoints({ x: 0, z: 0 }, { x: 1, z: 0 }, 1, 1);
  assert.ok(Math.abs(nearby.start.x - 0.49) < 1e-9);
  assert.ok(Math.abs(nearby.end.x - 0.51) < 1e-9);
});

test('visual aim points use artwork center and the requested head or leg region', () => {
  const bounds = { bottom: 2, top: 18 };
  assert.equal(visualAimHeight(bounds, null), 10);
  assert.equal(visualAimHeight(bounds, 'head'), 17);
  assert.equal(visualAimHeight(bounds, 'eyes'), 17);
  assert.equal(visualAimHeight(bounds, 'groin'), 8.4);
  assert.equal(visualAimHeight(bounds, 'legs'), 6);
  assert.equal(visualAimHeight(bounds, 'leftArm'), 11.28);
  assert.equal(visualAimHeight(bounds, 'rightArm'), 11.28);
  assert.equal(visualAimHeight(bounds, 'leftLeg'), 6);
  assert.equal(visualAimHeight(bounds, 'rightLeg'), 6);
  assert.equal(visualAimHeight(bounds, 'torso'), 11.92);
});

test('visual aim points follow elevated and enlarged artwork bounds', () => {
  const bounds = { bottom: 7.5, top: 15.5 };
  assert.equal(visualAimHeight(bounds, null), 11.5);
  assert.equal(visualAimHeight(bounds, 'head'), 15);
  assert.equal(visualAimHeight(bounds, 'legs'), 9.5);
});
