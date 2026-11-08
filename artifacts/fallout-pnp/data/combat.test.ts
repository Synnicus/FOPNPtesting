import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import type { Character, CustomPerkDefinition, Weapon } from '../context/types.ts';
import { computeCustomPerkEffects } from './customRules.ts';
import { resolveAmmoDamageComponents, resolveDamagePipeline, resolveDamageProtection } from './attackResolution.ts';

const combatScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

const weapon = {
  id: 'combat-test-rifle',
  name: 'Combat Test Rifle',
  skill: 'smallGuns',
} as unknown as Weapon;

const customPerk: CustomPerkDefinition = {
  id: 'poisoned-target-specialist',
  name: 'Poisoned Target Specialist',
  description: 'Combat bonuses while poisoned.',
  category: 'combat',
  minLevel: 1,
  maxRanks: 1,
  programmatic: true,
  conditions: { statuses: ['poisoned'] },
  effects: [
    { id: 'aim', kind: 'toHit', value: 4 },
    { id: 'training', kind: 'skillBonus', skill: 'smallGuns', value: 3 },
    { id: 'burning-shot', kind: 'damage', damageType: 'fire', value: 3 },
    { id: 'piercing-shot', kind: 'ignoreDT', value: 1 },
    { id: 'critical-edge', kind: 'criticalChance', value: 5 },
    { id: 'critical-force', kind: 'criticalDamageMultiplier', value: 2 },
  ],
};

function customEffects(conditions: string[]) {
  const attacker = {
    id: 'combat-test-attacker',
    conditions,
    perks: [{ perkId: customPerk.id, rank: 1 }],
  } as unknown as Character;
  return computeCustomPerkEffects(attacker, [customPerk], {
    weapon,
    mode: 'single',
  });
}

test('matching custom combat perks change hit, damage, and DT outcomes exactly once', () => {
  const active = customEffects(['poisoned']);
  const inactive = customEffects([]);

  const hitChance = (effects: ReturnType<typeof customEffects>) =>
    Math.max(1, Math.min(99, 45 + effects.toHit + (effects.skillBonuses[weapon.skill] ?? 0)));
  const activeChance = hitChance(active);
  const inactiveChance = hitChance(inactive);
  assert.equal(activeChance, 52);
  assert.equal(inactiveChance, 45);
  assert.equal(48 <= activeChance, true, 'the matching perk should change this attack from a miss to a hit');
  assert.equal(48 <= inactiveChance, false, 'a non-matching perk should not change the attack result');

  const activeCriticalChance = 10 + active.criticalChanceBonus;
  const inactiveCriticalChance = 10 + inactive.criticalChanceBonus;
  assert.equal(activeCriticalChance, 15);
  assert.equal(inactiveCriticalChance, 10);
  assert.equal(12 <= activeCriticalChance, true, 'the matching perk should change this hit into a critical hit');
  assert.equal(12 <= inactiveCriticalChance, false, 'a non-matching perk should not change the critical result');

  const activeProtection = resolveDamageProtection({
    baseDT: 2,
    baseDR: 25,
    ignoredDT: active.ignoreDT,
  });
  const inactiveProtection = resolveDamageProtection({
    baseDT: 2,
    baseDR: 25,
    ignoredDT: inactive.ignoreDT,
  });
  const activeWeaponDamage = resolveDamagePipeline({
    initialDiceDamage: 8,
    flatDamageBonus: 1,
    criticalMultiplier: 1,
    damageThreshold: activeProtection.effectiveDT,
    damageResistance: activeProtection.effectiveDR,
  }).finalDamage;
  const inactiveWeaponDamage = resolveDamagePipeline({
    initialDiceDamage: 8,
    flatDamageBonus: 1,
    criticalMultiplier: 1,
    damageThreshold: inactiveProtection.effectiveDT,
    damageResistance: inactiveProtection.effectiveDR,
  }).finalDamage;
  const activePerkDamage = resolveAmmoDamageComponents({
    components: active.damageComponents,
    rollDie: () => 1,
    resolveProtection: () => ({ damageThreshold: 1, damageResistance: 25 }),
  }).totalHpDamage;
  const inactivePerkDamage = inactive.damageComponents.length > 0
    ? resolveAmmoDamageComponents({
      components: inactive.damageComponents,
      rollDie: () => 1,
      resolveProtection: () => ({ damageThreshold: 1, damageResistance: 25 }),
    }).totalHpDamage
    : 0;

  assert.equal(activeWeaponDamage, 6, 'the perk bypasses exactly one point of DT');
  assert.equal(inactiveWeaponDamage, 5, 'the non-matching perk does not bypass DT');
  assert.equal(activePerkDamage, 2, 'the matching typed damage component is protected and resolved once');
  assert.equal(inactivePerkDamage, 0, 'the non-matching perk adds no typed damage');
  assert.equal(activeWeaponDamage + activePerkDamage, 8);
  assert.equal(inactiveWeaponDamage + inactivePerkDamage, 5);

  const criticalWeaponDamage = resolveDamagePipeline({
    initialDiceDamage: 8,
    flatDamageBonus: 1,
    criticalMultiplier: active.criticalDamageMultiplier,
    damageThreshold: activeProtection.effectiveDT,
    damageResistance: activeProtection.effectiveDR,
  }).finalDamage;
  const criticalPerkDamage = resolveAmmoDamageComponents({
    components: active.damageComponents,
    rollDie: () => 1,
    criticalMultiplier: active.criticalDamageMultiplier,
    resolveProtection: () => ({ damageThreshold: 1, damageResistance: 25 }),
  }).totalHpDamage;
  assert.equal(criticalWeaponDamage + criticalPerkDamage, 17);
});

test('combat breakdown and resolved outcomes consume custom perk totals once', () => {
  const hitChanceCalculation = combatScreen.slice(
    combatScreen.indexOf('const computeCtH ='),
    combatScreen.indexOf('// Double shot:', combatScreen.indexOf('const computeCtH =')),
  );
  assert.equal((hitChanceCalculation.match(/\+ perkBonuses\.toHit/g) ?? []).length, 1);
  assert.match(combatScreen, /perkBonuses\.toHit \+= customAttackPerkEffects\.toHit\s*\+\s*\(weapon \? customAttackPerkEffects\.skillBonuses\[weapon\.skill\] \?\? 0 : 0\)/);
  assert.match(combatScreen, /const hit = physicalHitConfirmed \? i === 0 : roll !== null && roll <= cth/);
  assert.match(combatScreen, /chanceToHit: cth, penalty: burstPenalties\[i\], roll, hit/);
  const criticalChanceCalculation = combatScreen.slice(
    combatScreen.indexOf('const rawCritChance ='),
    combatScreen.indexOf('const helmetHeadCritReduction', combatScreen.indexOf('const rawCritChance =')),
  );
  assert.equal((criticalChanceCalculation.match(/customAttackPerkEffects\.criticalChanceBonus/g) ?? []).length, 1);
  assert.equal((combatScreen.match(/critMult \*= customAttackPerkEffects\.criticalDamageMultiplier/g) ?? []).length, 1);

  const damageCalculation = combatScreen.slice(
    combatScreen.indexOf('const bonusDamageComponents = ['),
    combatScreen.indexOf('const componentBreakdown =', combatScreen.indexOf('const bonusDamageComponents = [')),
  );
  assert.equal((damageCalculation.match(/customAttackPerkEffects\.damageComponents/g) ?? []).length, 1);
  assert.match(combatScreen, /const physicalDmg = weaponPhysicalDmg \+ \(componentResolution\?\.totalHpDamage \?\? 0\)/);
  assert.match(combatScreen, /const finalDmg = physicalDmg/);
  assert.match(combatScreen, /Perk bonus/);
});
