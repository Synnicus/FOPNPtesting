import assert from 'node:assert/strict';
import test from 'node:test';
import { rollVehicleCrashOccupant } from './vehicleCrashRules.ts';

test('head wounds trigger a second limb roll at the unrestrained chance', () => {
  const values = [1, 2, 3, 4, 5, 25];
  const sides: number[] = [];
  const result = rollVehicleCrashOccupant(40, true, dieSides => {
    sides.push(dieSides);
    return values.shift()!;
  });

  assert.deepEqual(sides, [10, 10, 10, 10, 100, 100]);
  assert.equal(result.headWound, true);
  assert.equal(result.limbCheck, 5);
  assert.equal(result.brokenLimbRoll, 25);
  assert.equal(result.brokenLimbChance, 40, 'the follow-up roll uses the full, unrestrained chance');
  assert.equal(result.brokenLimb, true);
  assert.equal(values.length, 0);
});

test('non-head-wound results do not trigger a second limb roll', () => {
  const values = [1, 2, 3, 4, 6];
  const sides: number[] = [];
  const result = rollVehicleCrashOccupant(40, true, dieSides => {
    sides.push(dieSides);
    return values.shift()!;
  });

  assert.deepEqual(sides, [10, 10, 10, 10, 100]);
  assert.equal(result.headWound, false);
  assert.equal(result.limbCheck, 6);
  assert.equal(result.brokenLimbRoll, 6, 'the original check also determines limb injury');
  assert.equal(result.brokenLimbChance, 20, 'ordinary restrained checks use half speed');
  assert.equal(values.length, 0);
});
