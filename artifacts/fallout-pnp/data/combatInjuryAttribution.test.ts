import assert from 'node:assert/strict';
import test from 'node:test';
import { createCombatInjury } from './injuries.ts';

const injuryDetails = {
  location: 'leftArm' as const,
  description: 'Crippled arm',
};

test('combat injury source uses the selected attacker and weapon names', () => {
  const injury = createCombatInjury(
    'combat-injury',
    injuryDetails,
    'Ranger',
    'Hunting Rifle',
  );

  assert.equal(injury.source, 'Ranger with Hunting Rifle');
});

test('combat injury source uses fallback text when the attacker or weapon name is missing', () => {
  assert.equal(
    createCombatInjury('missing-attacker', injuryDetails, undefined, 'Hunting Rifle').source,
    'Unknown attacker with Hunting Rifle',
  );
  assert.equal(
    createCombatInjury('missing-weapon', injuryDetails, 'Ranger', undefined).source,
    'Ranger with Unarmed attack',
  );
  assert.equal(
    createCombatInjury('missing-both', injuryDetails, undefined, undefined).source,
    'Unknown attacker with Unarmed attack',
  );
});
