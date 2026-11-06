import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyTargetingRange, type TargetingRangeProfile } from './combatTargeting.ts';

const ranged: TargetingRangeProfile = {
  effectiveWeaponRange: 10,
  statRange: 7,
  meleeOrUnarmed: false,
  doubleShot: false,
  canAttack: true,
};

test('ranged targets within weapon plus stat range are highlighted green', () => {
  assert.equal(classifyTargetingRange(17, ranged), 'inRange');
  assert.equal(classifyTargetingRange(17.01, ranged), 'longRange');
});

test('double-shot range reduction matches the attack calculator', () => {
  assert.equal(classifyTargetingRange(14, { ...ranged, doubleShot: true }), 'inRange');
  assert.equal(classifyTargetingRange(14.01, { ...ranged, doubleShot: true }), 'longRange');
});

test('melee and unarmed targets beyond the hard reach are unavailable', () => {
  const melee = { ...ranged, effectiveWeaponRange: 0, statRange: 99, meleeOrUnarmed: true };
  assert.equal(classifyTargetingRange(1, melee), 'inRange');
  assert.equal(classifyTargetingRange(1.01, melee), 'unavailable');
});

test('missing attack capability and invalid distances are unavailable', () => {
  assert.equal(classifyTargetingRange(2, { ...ranged, canAttack: false }), 'unavailable');
  assert.equal(classifyTargetingRange(Number.POSITIVE_INFINITY, ranged), 'unavailable');
  assert.equal(classifyTargetingRange(-1, ranged), 'unavailable');
});
