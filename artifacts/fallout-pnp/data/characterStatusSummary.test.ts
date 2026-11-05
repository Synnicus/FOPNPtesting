import assert from 'node:assert/strict';
import test from 'node:test';
import type { ActiveEffect, Armor, Injury } from '../context/types.ts';
import type { ConditionDefinition } from './conditions.ts';
import {
  formatActiveEffectModifiers,
  formatArmorProtection,
  formatConditionModifiers,
  formatInjuryModifiers,
} from './characterStatusSummary.ts';

test('active status readouts preserve every recorded effect modifier', () => {
  const effect: ActiveEffect = {
    id: 'chem-effect',
    kind: 'chem',
    name: 'Combat Chem',
    isActive: true,
    statMods: { strength: 2, agility: -1 },
    hpMod: 5,
    acMod: 1,
    apMod: 2,
    drMod: 10,
    sequenceMod: 3,
    healingRateMod: 1,
    radResistMod: 20,
    poisonResistMod: 15,
  };

  assert.deepEqual(formatActiveEffectModifiers(effect), [
    'STR +2',
    'AGI -1',
    'HP +5',
    'AC +1',
    'AP +2',
    'DR +10%',
    'SEQ +3',
    'HEAL RATE +1',
    'RAD RESIST +20%',
    'POISON RESIST +15%',
  ]);
});

test('condition and injury readouts include their mechanics and penalties', () => {
  const condition: ConditionDefinition = {
    id: 'minorWithdrawal',
    name: 'Minor Withdrawal',
    description: 'Agility and Perception are reduced.',
    statMods: { agility: -1, perception: -1 },
    blocksHealing: true,
  };
  const injury: Injury = {
    id: 'broken-arm',
    location: 'leftArm',
    severity: 'broken',
    description: 'The left arm is broken.',
    toHitPenalty: -10,
    skillPenalty: { smallGuns: -15 },
    movementPenalty: 0,
    isActive: true,
    source: 'Enclave Soldier',
  };

  assert.deepEqual(formatConditionModifiers(condition), ['AGI -1', 'PER -1', 'Healing blocked']);
  assert.deepEqual(formatInjuryModifiers(injury), ['TO HIT -10%', 'SMALL GUNS -15%']);
});

test('worn armor readouts include protection, worn modifiers, gas protection, and special properties', () => {
  const armor: Armor = {
    id: 'combat-armor',
    name: 'Combat Armor',
    slot: 'body',
    dtNormal: 4,
    dtLaser: 3,
    dtFire: 2,
    dtPlasma: 1,
    dtExplosion: 5,
    drNormal: 25,
    drLaser: 20,
    drFire: 15,
    drPlasma: 10,
    drExplosion: 30,
    acBonus: 2,
    weight: 20,
    isCustom: false,
    gasResistanceInhaled: 50,
    gasResistanceContact: 25,
    effects: {
      special: { strength: 1 },
      skills: { smallGuns: 10 },
      radiationResistance: 20,
    },
    ignoresLightPenalties: true,
  };

  assert.deepEqual(formatArmorProtection(armor), [
    'AC +2',
    'DT N 4 · L 3 · F 2 · P 1 · E 5',
    'DR N 25% · L 20% · F 15% · P 10% · E 30%',
    'STR +1',
    'SMALL GUNS +10%',
    'RAD RESIST +20%',
    'INHALED GAS +50%',
    'CONTACT GAS +25%',
    'Ignores light penalties',
  ]);
});
