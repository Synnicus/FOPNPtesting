import assert from 'node:assert/strict';
import test from 'node:test';
import { updatePerkSkillMinimum } from './customPerkBuilder.ts';

test('zero removes only the selected custom-perk skill minimum', () => {
  assert.deepEqual(
    updatePerkSkillMinimum({ smallGuns: 50, bigGuns: 65 }, 'smallGuns', '0'),
    { bigGuns: 65 },
  );
});

test('positive skill minimums replace the selected value and cap at 300', () => {
  assert.deepEqual(
    updatePerkSkillMinimum({ smallGuns: 50 }, 'smallGuns', '72'),
    { smallGuns: 72 },
  );
  assert.deepEqual(
    updatePerkSkillMinimum({}, 'smallGuns', '350'),
    { smallGuns: 300 },
  );
});

test('blank, negative, and non-numeric skill minimum values do not change requirements', () => {
  const current = { smallGuns: 50 };
  assert.equal(updatePerkSkillMinimum(current, 'smallGuns', ''), null);
  assert.equal(updatePerkSkillMinimum(current, 'smallGuns', '  '), null);
  assert.equal(updatePerkSkillMinimum(current, 'smallGuns', '-1'), null);
  assert.equal(updatePerkSkillMinimum(current, 'smallGuns', 'abc'), null);
});
