import assert from 'node:assert/strict';
import test from 'node:test';
import type { Character } from '../context/types.ts';
import { buildAreaDamageZones, resolveAreaTarget } from './areaEffects.ts';
import type { Perk } from './perks.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';
import { computeWeaponPerkEffects } from './weaponPerkEffects.ts';
import { readFileSync } from 'node:fs';

const weapon = (id: string) => {
  const result = BUILT_IN_WEAPONS.find(candidate => candidate.id === id);
  assert.ok(result, `missing built-in weapon ${id}`);
  return result;
};

const owner = (
  perkId: string,
  rank = 1,
  position: 'standing' | 'crouching' | 'prone' = 'standing',
) => ({
  perks: [{ perkId, rank }],
  position,
}) as unknown as Pick<Character, 'perks' | 'position'>;

const testPerks: Record<string, Pick<Perk, 'weaponTags' | 'combatEffect'>> = {
  bracing: { weaponTags: ['big-guns'], combatEffect: { bracingTripodRange: true } },
  heave_ho: { weaponTags: ['throwing'], combatEffect: { throwingRangeStrengthBonus: 2 } },
  demolition_expert: {
    weaponTags: ['explosive'],
    combatEffect: { setExplosiveDamageMultiplier: 1.5, explosiveDetonationTimingGuaranteed: true },
  },
  talon_of_fear: { weaponTags: ['unarmed'], combatEffect: { poisonType: 'B' } },
};
const getTestPerk = (id: string) => testPerks[id];
const actualPerkSource = readFileSync(new URL('./perks.ts', import.meta.url).pathname, 'utf8');

function getPerkSourceBlock(id: string): string {
  const start = actualPerkSource.indexOf(`id: '${id}'`);
  assert.notEqual(start, -1, `missing built-in perk ${id}`);
  const end = actualPerkSource.indexOf('\n  },', start);
  assert.notEqual(end, -1, `could not find end of ${id} definition`);
  return actualPerkSource.slice(start, end);
}

test('built-in weapon perks define the shared tag and structured combat effect', () => {
  assert.match(getPerkSourceBlock('bracing'), /weaponTags:\s*\['big-guns'\]/);
  assert.match(getPerkSourceBlock('bracing'), /bracingTripodRange:\s*true/);
  assert.match(getPerkSourceBlock('heave_ho'), /weaponTags:\s*\['throwing'\]/);
  assert.match(getPerkSourceBlock('heave_ho'), /throwingRangeStrengthBonus:\s*2/);
  assert.match(getPerkSourceBlock('demolition_expert'), /weaponTags:\s*\['explosive'\]/);
  assert.match(getPerkSourceBlock('demolition_expert'), /setExplosiveDamageMultiplier:\s*1\.5/);
  assert.match(getPerkSourceBlock('talon_of_fear'), /weaponTags:\s*\['unarmed'\]/);
  assert.match(getPerkSourceBlock('talon_of_fear'), /poisonType:\s*'B'/);
});

test('Bracing tripod ranges match only the eight manual parenthetical values', () => {
  const printedRanges = [
    ['browning_m2_minigun', 70],
    ['lewis_mk_ii', 90],
    ['m60', 120],
    ['bren_gun', 50],
    ['mg3', 110],
    ['m249_saw', 80],
    ['light_support_weapon', 130],
    ['bg_1_grenade_launcher', 25],
  ] as const;
  for (const [id, printedRange] of printedRanges) {
    assert.equal(weapon(id).tripodRange, printedRange, `${id} tripod range`);
    assert.equal(computeWeaponPerkEffects(owner('bracing'), weapon(id), getTestPerk).tripodRange, printedRange);
  }
  assert.equal(weapon('rocket_launcher').tripodRange, undefined);
});

test('Bracing uses only a printed tripod range for a standing Big Guns attack', () => {
  assert.equal(computeWeaponPerkEffects(owner('bracing'), weapon('m60'), getTestPerk).tripodRange, 120);
  assert.equal(computeWeaponPerkEffects(owner('bracing', 1, 'crouching'), weapon('m60'), getTestPerk).tripodRange, undefined);
  assert.equal(computeWeaponPerkEffects(owner('bracing'), weapon('assault_rifle'), getTestPerk).tripodRange, undefined);
  assert.equal(computeWeaponPerkEffects({ perks: [], position: 'standing' }, weapon('m60'), getTestPerk).tripodRange, undefined);
});

test('Heave Ho adds Strength only to thrown-weapon range and scales by rank', () => {
  assert.equal(computeWeaponPerkEffects(owner('heave_ho', 2), weapon('dynamite'), getTestPerk).throwingRangeStrengthBonus, 4);
  assert.equal(computeWeaponPerkEffects(owner('heave_ho', 2), weapon('knife'), getTestPerk).throwingRangeStrengthBonus, 0);
});

test('Demolition Expert boosts only explosive mine and trap profiles set by its owner', () => {
  const explosive = computeWeaponPerkEffects(owner('demolition_expert'), weapon('t13_antipersonnel_mine'), getTestPerk);
  assert.equal(explosive.setExplosiveDamageMultiplier, 1.5);
  assert.equal(explosive.detonationTimingGuaranteed, true);
  assert.match(explosive.areaAttackNotes.join(' '), /damage ×1\.5; detonation timing guaranteed/);
  assert.equal(computeWeaponPerkEffects(owner('demolition_expert'), weapon('gas_trap'), getTestPerk).setExplosiveDamageMultiplier, 1);
  assert.equal(computeWeaponPerkEffects(owner('demolition_expert'), weapon('dynamite'), getTestPerk).setExplosiveDamageMultiplier, 1);

  const profile = {
    id: 'mine-profile',
    name: 'Mine',
    rangeUnit: 'hex' as const,
    effects: [{ id: 'main', kind: 'explosion' as const, damageType: 'explosion' as const,
      damageDieCount: 0, damageDie: 0, damageBonus: 0, radius: 0 }],
  };
  const zones = buildAreaDamageZones(profile, {}, { main: 100 }, explosive.setExplosiveDamageMultiplier);
  assert.equal(zones[0].effects[0].rawDamage, 150);
});

test('Demolition Expert damage is multiplied before protection in normal area resolution', () => {
  const result = resolveAreaTarget({
    kind: 'explosion',
    rawDamage: 100,
    damageMultiplier: 1.5,
    detonationTimingGuaranteed: true,
  }, {
    id: 'target', name: 'Target', endurance: 5,
    gasInhaledResistance: 0, gasContactResistance: 0, electricityResistance: 0,
    dt: 10, dr: 20,
  }, () => 100, () => 1);

  assert.equal(result.damage, 112);
  assert.match(result.notes.join(' '), /detonates on time/i);
});

test('Talon of Fear adds Type B poison only to unarmed-tagged attacks', () => {
  const deathclawClaw = computeWeaponPerkEffects(owner('talon_of_fear'), weapon('deathclaw_claw'), getTestPerk);
  assert.deepEqual(deathclawClaw.poisonExposures.map(poison => poison.type), ['B']);
  assert.match(deathclawClaw.poisonExposures[0].effectText, /2 HP\/hour.*18 hours/);
  assert.deepEqual(computeWeaponPerkEffects(owner('talon_of_fear'), weapon('knife'), getTestPerk).poisonExposures, []);
  assert.deepEqual(computeWeaponPerkEffects(owner('talon_of_fear'), weapon('laser_pistol'), getTestPerk).poisonExposures, []);
});
