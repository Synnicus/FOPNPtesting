import assert from 'node:assert/strict';
import test from 'node:test';
import { appendApSpentToCombatLog } from './combatLog.ts';

test('appends the exact positive AP cost to an action log line', () => {
  assert.equal(
    appendApSpentToCombatLog('Enclave Soldier moves 3 meters.', 2),
    'Enclave Soldier moves 3 meters. (2 AP Spent)',
  );
});

test('does not claim AP was spent for free actions', () => {
  assert.equal(
    appendApSpentToCombatLog('Enclave Soldier changes ammunition.', 0),
    'Enclave Soldier changes ammunition.',
  );
});

test('rounds non-integer costs and avoids duplicate suffixes', () => {
  assert.equal(
    appendApSpentToCombatLog('Attacks with a custom weapon.', 1.236),
    'Attacks with a custom weapon. (1.24 AP Spent)',
  );
  assert.equal(
    appendApSpentToCombatLog('Attacks with a custom weapon. (2 AP Spent)', 2),
    'Attacks with a custom weapon. (2 AP Spent)',
  );
});
