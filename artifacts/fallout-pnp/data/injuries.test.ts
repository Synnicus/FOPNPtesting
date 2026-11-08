import assert from 'node:assert/strict';
import test from 'node:test';
import type { Injury } from '../context/types.ts';
import {
  computeInjuryEffects,
  computeInjurySkillPenalty,
  getEffectiveCripplingInjuries,
  INJURY_LOCATION_INFO,
  isInjuryLocation,
  isInjurySeverity,
} from './injuries.ts';

const injury = (
  location: Injury['location'],
  skillPenalty: Record<string, number> = {},
  isActive = true,
) => ({
  id: location,
  location,
  severity: 'crippled' as const,
  description: `crippled ${location}`,
  toHitPenalty: 0,
  skillPenalty,
  movementPenalty: 0,
  isActive,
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

test('inactive crippled limb injuries never impose effects with or without Rabid', () => {
  const healedInjuries = [
    injury('leftArm', { repair: -10 }, false),
    injury('rightArm', {}, false),
    injury('leftLeg', {}, false),
    injury('rightLeg', {}, false),
  ];

  for (const traits of [[], ['rabid']]) {
    const character = { special, traits, injuries: healedInjuries };
    const effects = computeInjuryEffects(character);

    assert.deepEqual(getEffectiveCripplingInjuries(character), []);
    assert.equal(effects.crippledArms, 0);
    assert.equal(effects.crippledLegs, 0);
    assert.equal(effects.effectiveAgility, special.agility);
    assert.equal(effects.cannotUseWeapons, false);
    assert.equal(effects.cannotUseTwoHanded, false);
    assert.equal(effects.movementApMultiplier, 1);
    assert.equal(effects.oneHexPerRound, false);
    assert.deepEqual(effects.notes, []);
    assert.equal(computeInjurySkillPenalty(character, 'repair'), 0);

    // In the editor, both arm flags are derived from this effective list, so
    // healed arms leave every hand legal. Combat consumes the same effects.
    const crippledArms = getEffectiveCripplingInjuries(character)
      .filter(({ location }) => location === 'leftArm' || location === 'rightArm');
    assert.equal(crippledArms.length, 0);
    assert.equal(effects.cannotUseWeapons || effects.cannotUseTwoHanded, false);
    assert.equal(character.injuries.length, 4, 'healed injury history remains intact');
  }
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

test('adding and removing Rabid immediately restores limb effects but never removes blindness', () => {
  const character = {
    special,
    traits: [] as string[],
    injuries: [
      injury('leftArm'),
      injury('rightArm'),
      injury('leftLeg'),
      injury('rightLeg'),
      injury('eyes'),
    ],
  };

  const ordinaryEffects = computeInjuryEffects(character);
  assert.deepEqual(
    getEffectiveCripplingInjuries(character).map(({ location }) => location),
    ['leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'eyes'],
  );
  assert.equal(ordinaryEffects.cannotUseWeapons, true);
  assert.equal(ordinaryEffects.oneHexPerRound, true);
  assert.equal(ordinaryEffects.effectiveAgility, 1);
  assert.equal(ordinaryEffects.blind, true);
  assert.equal(ordinaryEffects.effectivePerception, 1);

  character.traits = ['rabid'];
  const rabidEffects = computeInjuryEffects(character);
  assert.deepEqual(
    getEffectiveCripplingInjuries(character).map(({ location }) => location),
    ['eyes'],
  );
  assert.equal(rabidEffects.crippledArms, 0);
  assert.equal(rabidEffects.crippledLegs, 0);
  assert.equal(rabidEffects.cannotUseWeapons, false);
  assert.equal(rabidEffects.cannotUseTwoHanded, false);
  assert.equal(rabidEffects.movementApMultiplier, 1);
  assert.equal(rabidEffects.oneHexPerRound, false);
  assert.equal(rabidEffects.effectiveAgility, special.agility);
  assert.equal(rabidEffects.blind, true);
  assert.equal(rabidEffects.effectivePerception, 1);
  assert.deepEqual(rabidEffects.notes, ['Blind: PE 1, attacks at total-darkness penalty']);

  character.traits = [];
  const restoredEffects = computeInjuryEffects(character);
  assert.deepEqual(
    getEffectiveCripplingInjuries(character).map(({ location }) => location),
    ['leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'eyes'],
  );
  assert.equal(restoredEffects.cannotUseWeapons, true);
  assert.equal(restoredEffects.oneHexPerRound, true);
  assert.equal(restoredEffects.effectiveAgility, 1);
  assert.equal(restoredEffects.blind, true);
  assert.equal(restoredEffects.effectivePerception, 1);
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
