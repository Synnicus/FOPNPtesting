import assert from 'node:assert/strict';
import test from 'node:test';
import {
  appendApSpentToCombatLog,
  describeCriticalFailureOutcome,
  describeCriticalHitOutcome,
  formatCriticalAttackLogText,
} from './combatLog.ts';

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

test('critical hit log text includes the resolved table effect and AP cost', () => {
  const outcome = describeCriticalHitOutcome(
    'Cookie',
    { title: 'Knockdown', knockdown: true },
    ['Manual pick 9: Knockdown', 'Knocked down (prone)'],
  );

  assert.equal(outcome, 'Cookie is knocked down and must stand back up.');
  assert.equal(
    formatCriticalAttackLogText({
      attackerName: 'Needlepoint',
      defenderName: 'Cookie',
      weaponName: 'M1 Garand Rifle',
      mode: 'manual critical hit',
      criticalKind: 'hit',
      criticalTitle: 'Knockdown',
      outcome,
      apSpent: 5,
    }),
    'Needlepoint attacks Cookie with M1 Garand Rifle (manual critical hit - Knockdown) Cookie is knocked down and must stand back up. (5 AP Spent)',
  );
});

test('critical failure log text describes the effect that was applied', () => {
  assert.equal(
    describeCriticalFailureOutcome(
      'Needlepoint',
      { roll: 8, title: 'Slip and Fall', slipAndFall: true },
      ['Manual pick 8: Slip and Fall', 'Weapon condition −10% (3/5 boxes filled)', 'Slipped and fell — lost all AP, now prone (must get up next round; no AGI AC while down)'],
    ),
    "Needlepoint's weapon condition is now 3/5 boxes filled. Needlepoint slips and falls, loses all remaining AP, must stand up next round, and has no AGI-based AC while prone.",
  );
});

test('critical hit log summaries include actual injury and unconsciousness results', () => {
  assert.equal(
    describeCriticalHitOutcome('Cookie', { title: 'Crippled Arm', cripples: 'arm' }, ['Rolled 1: Crippled Arm', 'Crippled leftArm']),
    "Cookie's left arm is crippled.",
  );
  assert.equal(
    describeCriticalHitOutcome('Cookie', { title: 'Unconsciousness', unconsciousTurns: '1d4' }, ['Rolled 6: Unconsciousness', 'Unconscious for 3 turn(s) (1d4) — knocked prone']),
    'Cookie is knocked unconscious for 3 turns and is knocked prone.',
  );
});
