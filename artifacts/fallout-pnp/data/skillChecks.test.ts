import assert from 'node:assert/strict';
import test from 'node:test';
import { clampSkillChance, resolveSkillCheck, rollSkillCheck } from './skillChecks.ts';

test('skill checks succeed on or below the effective percentile chance', () => {
  assert.deepEqual(resolveSkillCheck(42, 42), { roll: 42, target: 42, success: true, margin: 0 });
  assert.equal(resolveSkillCheck(43, 42).success, false);
  assert.equal(resolveSkillCheck(1, 1).success, true);
  assert.equal(resolveSkillCheck(100, 100).success, true);
});

test('skill chances and percentile rolls stay within their legal range', () => {
  assert.equal(clampSkillChance(-10), 0);
  assert.equal(clampSkillChance(100.9), 100);
  assert.equal(resolveSkillCheck(0, 50).roll, 1);
  assert.equal(resolveSkillCheck(150, 50).roll, 100);
  assert.equal(resolveSkillCheck(50, Number.NaN).target, 0);
});

test('a skill roll is generated only from the supplied random value', () => {
  assert.deepEqual(rollSkillCheck(65, () => 0.64), { roll: 65, target: 65, success: true, margin: 0 });
  assert.deepEqual(rollSkillCheck(65, () => 0.65), { roll: 66, target: 65, success: false, margin: -1 });
});
