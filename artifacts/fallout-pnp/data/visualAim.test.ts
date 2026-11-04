import assert from 'node:assert/strict';
import test from 'node:test';
import { visualAimHeight } from './visualAim.ts';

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
