import assert from 'node:assert/strict';
import test from 'node:test';
import type { Injury } from '../context/types.ts';
import {
  computeInjuryEffects,
  computeInjurySkillPenalty,
  INJURY_LOCATION_INFO,
  isInjuryLocation,
  isInjurySeverity,
} from './injuries.ts';

const injury = (
  location: Injury['location'],
  skillPenalty: Record<string, number> = {},
) => ({
  id: location,
  location,
  severity: 'crippled' as const,
  description: `crippled ${location}`,
  toHitPenalty: 0,
  skillPenalty,
  movementPenalty: 0,
  isActive: true,
});

const special = {
  strength: 5,
  perception: 5,
  endurance: 5,
  charisma: 5,
  intelligence: 5,
  agility: 6,
  luck: 5,
};

test('Rabid ignores crippled limb effects in combat and character injury summaries', () => {
  const character = {
    special,
    traits: ['rabid'],
    injuries: [injury('leftArm'), injury('rightLeg')],
  };

  assert.deepEqual(computeInjuryEffects(character), {
    effectivePerception: 5,
    effectiveAgility: 6,
    blind: false,
    crippledArms: 0,
    crippledLegs: 0,
    movementApMultiplier: 1,
    oneHexPerRound: false,
    cannotUseTwoHanded: false,
    cannotUseWeapons: false,
    notes: [],
  });
});

test('Rabid still applies blindness while ignoring crippled limbs', () => {
  const effects = computeInjuryEffects({
    special,
    traits: ['rabid'],
    injuries: [injury('leftArm'), injury('eyes')],
  });

  assert.equal(effects.crippledArms, 0);
  assert.equal(effects.effectiveAgility, 6);
  assert.equal(effects.blind, true);
  assert.equal(effects.effectivePerception, 1);
  assert.ok(effects.notes.some(note => note.includes('Blind')));
});

test('Rabid ignores explicit crippled-limb skill penalties but keeps other injury penalties', () => {
  const character = {
    traits: ['rabid'],
    injuries: [
      injury('leftArm', { repair: -10 }),
      injury('eyes', { repair: -5 }),
    ],
  };
  assert.equal(computeInjurySkillPenalty(character, 'repair'), -5);
  assert.equal(computeInjurySkillPenalty({
    ...character,
    traits: [],
  }, 'repair'), -15);
});

test('injury status supports every targetable body area, including groin', () => {
  assert.deepEqual(
    INJURY_LOCATION_INFO.map(info => info.location),
    ['head', 'eyes', 'torso', 'groin', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'],
  );
  for (const location of INJURY_LOCATION_INFO.map(info => info.location)) {
    assert.equal(isInjuryLocation(location), true);
  }
  assert.equal(isInjuryLocation('tail'), false);
  assert.equal(isInjurySeverity('crippled'), true);
  assert.equal(isInjurySeverity('broken'), true);
  assert.equal(isInjurySeverity('unconscious'), false);

  const groinEffects = computeInjuryEffects({ special, injuries: [injury('groin')] });
  assert.equal(groinEffects.crippledArms, 0);
  assert.equal(groinEffects.crippledLegs, 0);
  assert.equal(groinEffects.effectivePerception, 5);
  assert.equal(groinEffects.effectiveAgility, 6);
});

test('head, torso, and groin injuries add no undefined lasting stat penalties', () => {
  for (const location of ['head', 'torso', 'groin'] as const) {
    const effects = computeInjuryEffects({ special, injuries: [injury(location)] });
    assert.equal(effects.effectivePerception, special.perception);
    assert.equal(effects.effectiveAgility, special.agility);
    assert.equal(effects.blind, false);
    assert.equal(effects.crippledArms, 0);
    assert.equal(effects.crippledLegs, 0);
    assert.deepEqual(effects.notes, []);
  }
});
