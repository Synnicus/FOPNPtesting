import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import type { Character, CustomPerkDefinition, Weapon } from '../context/types.ts';
import { computeAttackCustomPerkEffects, computeCustomPerkEffects } from './customRules.ts';
import { calculateAttackApCost, classifyTargetingRange } from './combatTargeting.ts';
import {
  applyCustomCriticalDamageMultiplier,
  resolveAmmoDamageComponents,
  resolveAttackCritical,
  resolveDamagePipeline,
  resolveDamageProtection,
  resolveManualPhysicalHitCritical,
} from './attackResolution.ts';
import { CRITICAL_HIT_TABLE } from './criticals.ts';

const combatScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

const weapon = {
  id: 'combat-test-rifle',
  name: 'Combat Test Rifle',
  category: 'smallGuns',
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

test('defender HP changes refresh custom defense for damage resolution without changing attacker effects', () => {
  const defense: CustomPerkDefinition = {
    id: 'combat-low-hp-defense',
    name: 'Last Stand',
    description: 'Defensive bonuses while below half health.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { hpBelowPercent: 50 },
    effects: [
      { id: 'ac', kind: 'armorClass', value: 5 },
      { id: 'dr', kind: 'damageResistance', damageType: 'normal', value: 15 },
    ],
  };
  const attackerPerk: CustomPerkDefinition = {
    id: 'combat-steady-aim',
    name: 'Steady Aim',
    description: 'A constant attacker bonus.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    effects: [{ id: 'aim', kind: 'toHit', value: 3 }],
  };
  const attacker = {
    id: 'combat-attacker',
    currentHp: 80,
    maxHp: 100,
    perks: [{ perkId: attackerPerk.id, rank: 1 }],
  } as unknown as Character;
  const defender = {
    id: 'combat-defender',
    maxHp: 100,
    perks: [{ perkId: defense.id, rank: 1 }],
  } as unknown as Character;
  const resolve = (currentHp: number) => {
    const target = { ...defender, currentHp } as Character;
    return {
      defense: computeCustomPerkEffects(target, [defense], { defender: target }),
      attack: computeAttackCustomPerkEffects(attacker, [attackerPerk], {
        selectedWeapon: weapon,
        allArmor: [],
        mode: 'single',
        defender: target,
      }),
    };
  };

  const beforeHealing = resolve(49);
  assert.equal(beforeHealing.defense.armorClass, 5);
  assert.equal(beforeHealing.defense.damageResistance.normal, 15);
  assert.equal(beforeHealing.attack.toHit, 3);

  const afterHealing = resolve(50);
  assert.equal(afterHealing.defense.armorClass, 0);
  assert.equal(afterHealing.defense.damageResistance.normal, undefined);
  assert.equal(afterHealing.attack.toHit, 3);

  const defenseCalculation = combatScreen.slice(
    combatScreen.indexOf('const customDefenderPerkEffects'),
    combatScreen.indexOf('const effectiveRange', combatScreen.indexOf('const customDefenderPerkEffects')),
  );
  assert.match(defenseCalculation, /computeCustomPerkEffects\(defender, customPerks/);
  assert.match(defenseCalculation, /ac: builtinDefenderPerkDef\.ac \+ customDefenderPerkEffects\.armorClass/);
  assert.match(defenseCalculation, /customDefenderPerkEffects\.damageResistance/);
  const damageCalculation = combatScreen.slice(
    combatScreen.indexOf('const calculateDamage = useCallback'),
    combatScreen.indexOf('const totalDamage =', combatScreen.indexOf('const calculateDamage = useCallback')),
  );
  assert.match(damageCalculation, /customDefenderPerkEffects/);
  assert.match(damageCalculation, /customDefenderPerkEffects,\s*defenderEffectMods/,
    'the damage resolver refreshes when the target-side effects change');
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
  assert.equal((combatScreen.match(/applyCustomCriticalDamageMultiplier\([\s\S]*?customAttackPerkEffects\.criticalDamageMultiplier/g) ?? []).length, 1);
  assert.match(combatScreen, /customCriticalChanceBreakdown[\s\S]*?customAttackPerkEffects\.criticalChanceContributions/);
  assert.equal((combatScreen.match(/Custom perks: \{customCriticalChanceBreakdown\.join\(', '\)\}/g) ?? []).length, 2,
    'both attack summaries identify active custom critical-chance perks');

  const damageCalculation = combatScreen.slice(
    combatScreen.indexOf('const bonusDamageComponents = ['),
    combatScreen.indexOf('const componentBreakdown =', combatScreen.indexOf('const bonusDamageComponents = [')),
  );
  assert.equal((damageCalculation.match(/customAttackPerkEffects\.damageComponents/g) ?? []).length, 1);
  assert.match(combatScreen, /const physicalDmg = weaponPhysicalDmg \+ \(componentResolution\?\.totalHpDamage \?\? 0\)/);
  assert.match(combatScreen, /const finalDmg = physicalDmg/);
  assert.match(combatScreen, /Perk bonus/);
});

test('custom perk AP discounts match the shown attack cost and committed AP spend once', () => {
  const apDiscountPerk: CustomPerkDefinition = {
    id: 'ap-cost-specialist',
    name: 'AP Cost Specialist',
    description: 'Reduces the cost of matching burst attacks.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { weaponTags: ['ap-cost-test'], attackModes: ['burst'] },
    effects: [{ id: 'ap-discount', kind: 'attackApDiscount', value: 2 }],
  };
  const attacker = {
    id: 'ap-cost-attacker',
    perks: [{ perkId: apDiscountPerk.id, rank: 1 }],
  } as unknown as Character;
  const matchingWeapon = { ...weapon, tags: ['ap-cost-test'] } as unknown as Weapon;
  const unrelatedWeapon = { ...weapon, tags: [] } as unknown as Weapon;
  const discountFor = (selectedWeapon: Weapon) => computeAttackCustomPerkEffects(
    attacker,
    [apDiscountPerk],
    { selectedWeapon, allArmor: [], mode: 'burst' },
  ).apDiscount;
  const displayedCost = (perkDiscount: number) => calculateAttackApCost({
    baseCost: 6,
    perkDiscount,
    isBurst: true,
  });

  assert.equal(discountFor(matchingWeapon), 2);
  assert.equal(discountFor(unrelatedWeapon), 0);
  assert.equal(displayedCost(discountFor(matchingWeapon)), 4);
  assert.equal(displayedCost(discountFor(unrelatedWeapon)), 6);
  assert.equal(calculateAttackApCost({ baseCost: 1, perkDiscount: 2 }), 1, 'attack costs never fall below 1 AP');

  const perkAggregation = combatScreen.slice(
    combatScreen.indexOf('const perkBonuses = computePerkBonuses('),
    combatScreen.indexOf('const customDefenderPerkEffects', combatScreen.indexOf('const perkBonuses = computePerkBonuses(')),
  );
  assert.equal((perkAggregation.match(/perkBonuses\.apDiscount \+= customAttackPerkEffects\.apDiscount/g) ?? []).length, 1,
    'custom perk discounts enter the shared perk total exactly once');
  const attackCost = combatScreen.slice(
    combatScreen.indexOf('const effectiveAPCost = calculateAttackApCost('),
    combatScreen.indexOf('const attackerHasAP', combatScreen.indexOf('const effectiveAPCost = calculateAttackApCost(')),
  );
  assert.match(attackCost, /perkDiscount:\s*perkBonuses\.apDiscount/);
  assert.doesNotMatch(attackCost, /customAttackPerkEffects\.apDiscount/,
    'the resolved custom discount is not subtracted a second time');
  assert.match(attackCost, /burstDiscount:\s*perkBonuses\.burstApDiscount/);
  const hudCost = combatScreen.slice(
    combatScreen.indexOf('const combatHudWeapons:'),
    combatScreen.indexOf('const getCombatHudControlsForCharacter', combatScreen.indexOf('const combatHudWeapons:')),
  );
  assert.match(hudCost, /calculateAttackApCost\(\{[\s\S]*?perkDiscount:[\s\S]*?perkBonuses\.apDiscount/);
  const confirmation = combatScreen.slice(
    combatScreen.indexOf('const handleSpendAP = useCallback('),
    combatScreen.indexOf('const openWeaponAreaAttack', combatScreen.indexOf('const handleSpendAP = useCallback(')),
  );
  assert.match(confirmation, /const apCost = apCostOverride \?\? effectiveAPCost/);
  assert.match(confirmation, /if \(\(attackActor\.currentAP \?\? 0\) < apCost\)[\s\S]*?needs \$\{apCost\} AP/);
  assert.match(confirmation, /weapon\?\.id \?\? null,\s*apCost,\s*attackAmmoCostAtConfirmation/,
    'the confirmation commits the same resolved cost shown to the player');
});

test('custom perk reach changes combat range and targeting eligibility once', () => {
  const reachPerk: CustomPerkDefinition = {
    id: 'combat-reach-specialist',
    name: 'Combat Reach Specialist',
    description: 'Extends reach with a matching weapon.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { weaponTags: ['reach-test'] },
    effects: [{ id: 'extended-reach', kind: 'range', value: 2 }],
  };
  const taggedWeapon = {
    ...weapon,
    category: 'meleeWeapons',
    skill: 'meleeWeapons',
    rangeNormal: 1,
    tags: ['reach-test'],
  } as unknown as Weapon;
  const unrelatedWeapon = { ...taggedWeapon, tags: [] } as unknown as Weapon;
  const attacker = {
    id: 'range-test-attacker',
    perks: [{ perkId: reachPerk.id, rank: 1 }],
  } as unknown as Character;
  const perkRange = (selectedWeapon: Weapon) => computeAttackCustomPerkEffects(attacker, [reachPerk], {
    selectedWeapon,
    allArmor: [],
    mode: 'single',
  }).range;
  const effectiveRange = (selectedWeapon: Weapon) => selectedWeapon.rangeNormal + perkRange(selectedWeapon);
  const profile = (selectedWeapon: Weapon) => ({
    effectiveWeaponRange: effectiveRange(selectedWeapon),
    statRange: 0,
    meleeOrUnarmed: true,
    doubleShot: false,
    canAttack: true,
  });

  assert.equal(effectiveRange(taggedWeapon), 3, 'the configured +2 is added to base range 1 once');
  assert.equal(effectiveRange(unrelatedWeapon), 1, 'a non-matching weapon keeps its base range');
  assert.equal(classifyTargetingRange(3, profile(taggedWeapon)), 'inRange');
  assert.equal(classifyTargetingRange(3.01, profile(taggedWeapon)), 'unavailable');
  assert.equal(classifyTargetingRange(3, profile(unrelatedWeapon)), 'unavailable');

  const effectiveRangeCalculation = combatScreen.slice(
    combatScreen.indexOf('// Effective weapon range:'),
    combatScreen.indexOf('const boardSource', combatScreen.indexOf('// Effective weapon range:')),
  );
  assert.equal((effectiveRangeCalculation.match(/customAttackPerkEffects\.range/g) ?? []).length, 1);
  assert.match(combatScreen, /Range: \{effectiveRange\}/, 'the displayed range uses the effective range');
  assert.match(combatScreen, /boardDistance > Math\.max\(1, effectiveRange\)/, 'melee eligibility uses the effective range');
  assert.match(combatScreen, /effectiveWeaponRange: effectiveRange/, 'map targeting uses the same effective range');
});

test('web combat applies custom critical chance, Luck rolls, guaranteed crits, and critical-only damage', () => {
  const criticalPerk: CustomPerkDefinition = {
    id: 'ranged-critical-specialist',
    name: 'Ranged Critical Specialist',
    description: 'Improves critical hits with ranged single attacks.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { weaponTags: ['ranged'], attackModes: ['single'] },
    effects: [
      { id: 'chance', kind: 'criticalChance', value: 5 },
      { id: 'luck', kind: 'criticalOnLuckRoll', value: 1, perRank: false },
      { id: 'guaranteed', kind: 'automaticCritical', value: 1, perRank: false },
      { id: 'damage', kind: 'criticalDamageMultiplier', value: 1.5 },
    ],
  };
  const attacker = {
    id: 'critical-test-attacker',
    perks: [{ perkId: criticalPerk.id, rank: 1 }],
    special: { luck: 5 },
  } as unknown as Character;
  const active = computeAttackCustomPerkEffects(attacker, [criticalPerk], {
    selectedWeapon: weapon,
    allArmor: [],
    mode: 'single',
  });
  const unrelatedMode = computeAttackCustomPerkEffects(attacker, [criticalPerk], {
    selectedWeapon: weapon,
    allArmor: [],
    mode: 'burst',
  });
  const unrelatedWeapon = computeAttackCustomPerkEffects(attacker, [criticalPerk], {
    selectedWeapon: { ...weapon, category: 'meleeWeapons', skill: 'meleeWeapons' } as unknown as Weapon,
    allArmor: [],
    mode: 'single',
  });

  assert.equal(active.criticalChanceBonus, 5);
  assert.deepEqual(active.criticalChanceContributions, [{
    perkId: 'ranged-critical-specialist',
    perkName: 'Ranged Critical Specialist',
    value: 5,
  }]);
  assert.equal(active.criticalOnLuckRoll, true);
  assert.equal(active.automaticCritical, true);
  assert.equal(active.criticalDamageMultiplier, 1.5);
  for (const effects of [unrelatedMode, unrelatedWeapon]) {
    assert.equal(effects.criticalChanceBonus, 0);
    assert.deepEqual(effects.criticalChanceContributions, []);
    assert.equal(effects.criticalOnLuckRoll, false);
    assert.equal(effects.automaticCritical, false);
    assert.equal(effects.criticalDamageMultiplier, 1);
  }

  assert.equal(resolveAttackCritical({
    hit: true, attackRoll: 8, criticalChance: 5 + active.criticalChanceBonus,
  }), true, 'the custom chance turns a roll above base Luck into a critical');
  assert.equal(resolveAttackCritical({
    hit: true, attackRoll: 8, criticalChance: 5 + unrelatedWeapon.criticalChanceBonus,
  }), false, 'the weapon condition keeps the unrelated attack at its base chance');

  let luckChecks = 0;
  assert.equal(resolveAttackCritical({
    hit: true,
    attackRoll: 80,
    criticalChance: 5,
    luckRollApplies: active.criticalOnLuckRoll,
    luck: 5,
    rollLuck: () => { luckChecks += 1; return 4; },
  }), true, 'a successful custom Luck roll upgrades a hit to a critical');
  assert.equal(luckChecks, 1);
  assert.equal(resolveAttackCritical({
    hit: true,
    attackRoll: 80,
    criticalChance: 5,
    luckRollApplies: unrelatedMode.criticalOnLuckRoll,
    luck: 5,
    rollLuck: () => { luckChecks += 1; return 4; },
  }), false, 'a nonmatching attack cannot use the custom Luck trigger');
  assert.equal(luckChecks, 1, 'a disabled condition does not consume a Luck roll');

  assert.equal(resolveAttackCritical({
    hit: true,
    attackRoll: 99,
    criticalChance: 5,
    automaticCritical: active.automaticCritical,
  }), true, 'the guaranteed-critical effect bypasses the chance roll');
  assert.equal(resolveAttackCritical({
    hit: false,
    attackRoll: 1,
    criticalChance: 100,
    automaticCritical: true,
  }), false, 'custom critical effects never convert a miss');

  const tableEntry = CRITICAL_HIT_TABLE.find(entry => entry.roll === 4);
  assert.ok(tableEntry?.damageMultiplier);
  const criticalMultiplier = applyCustomCriticalDamageMultiplier(
    tableEntry.damageMultiplier,
    true,
    active.criticalDamageMultiplier,
  );
  const ordinaryMultiplier = applyCustomCriticalDamageMultiplier(
    tableEntry.damageMultiplier,
    false,
    active.criticalDamageMultiplier,
  );
  assert.equal(criticalMultiplier, 3, 'the table ×2 and custom ×1.5 multipliers combine');
  assert.equal(ordinaryMultiplier, 2, 'critical-only damage does not affect a non-critical attack');

  const criticalDamage = resolveDamagePipeline({
    initialDiceDamage: 10,
    flatDamageBonus: 0,
    criticalMultiplier,
    damageThreshold: 1,
    damageResistance: 0,
  }).finalDamage;
  const ordinaryDamage = resolveDamagePipeline({
    initialDiceDamage: 10,
    flatDamageBonus: 0,
    criticalMultiplier: 1,
    damageThreshold: 1,
    damageResistance: 0,
  }).finalDamage;
  assert.equal(criticalDamage, 29);
  assert.equal(ordinaryDamage, 9);

  const criticalResolution = combatScreen.slice(
    combatScreen.indexOf('const rollDice = useCallback'),
    combatScreen.indexOf('const resolveDivineFavorChoice'),
  );
  assert.match(criticalResolution, /resolveAttackCritical\(\{[\s\S]*?criticalChance: totalCritChance,[\s\S]*?automaticCritical: customAttackPerkEffects\.automaticCritical,[\s\S]*?luckRollApplies: luckPerkApplies \|\| customAttackPerkEffects\.criticalOnLuckRoll/);
  assert.match(combatScreen, /const rawCritChance =[\s\S]*?customAttackPerkEffects\.criticalChanceBonus/);
  assert.match(combatScreen, /shot\.isCrit \? 'CRITICAL HIT'/);
  assert.match(combatScreen, /testID="combat-visualizer-critical-hit-table"/);
  assert.match(combatScreen, /Crit table \[\$\{critTableEntry\.roll\}\]: \$\{critTableEntry\.title\}/);
  assert.match(combatScreen, /applyCustomCriticalDamageMultiplier\(\s*critMult,\s*true,\s*customAttackPerkEffects\.criticalDamageMultiplier/s);
  assert.match(combatScreen, /testID="combat-visualizer-damage-panel"/);
  assert.match(combatScreen, /Shot \{i \+ 1\}[\s\S]*?dmg\.critMultiplier[\s\S]*?= \{dmg\.finalDmg\}/);
  assert.match(combatScreen, /TOTAL DAMAGE[\s\S]*?totalDamage/);
});

test('manual physical-hit confirmation honors matching custom critical triggers and opens the right flow', () => {
  const perk: CustomPerkDefinition = {
    id: 'manual-critical-test',
    name: 'Manual Critical Test',
    description: 'Custom critical triggers for a confirmed physical hit.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { weaponTags: ['manual-critical-test'], attackModes: ['single'] },
    effects: [
      { id: 'guaranteed', kind: 'automaticCritical', value: 1, perRank: false },
      { id: 'luck', kind: 'criticalOnLuckRoll', value: 1, perRank: false },
    ],
  };
  const attacker = {
    id: 'manual-critical-test-attacker',
    perks: [{ perkId: perk.id, rank: 1 }],
    special: { luck: 5 },
  } as unknown as Character;
  const taggedWeapon = { ...weapon, tags: ['manual-critical-test'] } as unknown as Weapon;
  const matchingEffects = computeAttackCustomPerkEffects(attacker, [perk], {
    selectedWeapon: taggedWeapon,
    allArmor: [],
    mode: 'single',
  });
  const nonmatchingEffects = computeAttackCustomPerkEffects(attacker, [perk], {
    selectedWeapon: taggedWeapon,
    allArmor: [],
    mode: 'burst',
  });

  assert.equal(
    resolveManualPhysicalHitCritical({
      automaticCritical: matchingEffects.automaticCritical,
      luckRollApplies: false,
      luck: 5,
      rollLuck: () => { throw new Error('Guaranteed critical must not roll Luck'); },
    }),
    true,
    'a matching guaranteed-critical perk upgrades a confirmed physical hit',
  );

  let luckRolls = 0;
  assert.equal(
    resolveManualPhysicalHitCritical({
      automaticCritical: false,
      luckRollApplies: matchingEffects.criticalOnLuckRoll,
      luck: 5,
      rollLuck: () => { luckRolls += 1; return 4; },
    }),
    true,
    'a successful custom Luck roll upgrades a confirmed physical hit',
  );
  assert.equal(luckRolls, 1);

  assert.equal(nonmatchingEffects.automaticCritical, false);
  assert.equal(nonmatchingEffects.criticalOnLuckRoll, false);
  assert.equal(
    resolveManualPhysicalHitCritical({
      automaticCritical: nonmatchingEffects.automaticCritical,
      luckRollApplies: nonmatchingEffects.criticalOnLuckRoll,
      luck: 5,
      rollLuck: () => { throw new Error('A nonmatching condition must not roll Luck'); },
    }),
    false,
    'a nonmatching perk condition leaves the confirmed physical hit ordinary',
  );

  const manualHitHandler = combatScreen.slice(
    combatScreen.indexOf('const confirmPhysicalHit = useCallback'),
    combatScreen.indexOf('const confirmManualCritical', combatScreen.indexOf('const confirmPhysicalHit = useCallback')),
  );
  assert.match(manualHitHandler, /resolveManualPhysicalHitCritical\(\{[\s\S]*?automaticCritical: customAttackPerkEffects\.automaticCritical,[\s\S]*?luckRollApplies: customAttackPerkEffects\.criticalOnLuckRoll[\s\S]*?rollLuck: rollD10/);
  assert.match(manualHitHandler, /setPrimaryIsCrit\(isCustomCritical\)/);
  assert.match(manualHitHandler, /setShowCritModal\(isCustomCritical && !isAimed\)/);
  assert.match(combatScreen, /shot\.isCrit \? 'CRITICAL HIT'/,
    'the resolved manual critical state drives the visible hit callout');
  assert.match(combatScreen, /testID="combat-visualizer-critical-hit-table"/,
    'a non-aimed manual critical uses the critical-table flow');
});

test('burst-only custom critical perks resolve eligible shots and matching damage totals', () => {
  const burstCriticalPerk: CustomPerkDefinition = {
    id: 'burst-critical-specialist',
    name: 'Burst Critical Specialist',
    description: 'Improves critical hits with a matching burst weapon.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { weaponTags: ['burst-critical-test'], attackModes: ['burst'] },
    effects: [
      { id: 'chance', kind: 'criticalChance', value: 5 },
      { id: 'guaranteed', kind: 'automaticCritical', value: 1, perRank: false },
      { id: 'damage', kind: 'criticalDamageMultiplier', value: 1.5 },
    ],
  };
  const attacker = {
    id: 'burst-critical-attacker',
    perks: [{ perkId: burstCriticalPerk.id, rank: 1 }],
  } as unknown as Character;
  const matchingWeapon = { ...weapon, tags: ['burst-critical-test'] } as unknown as Weapon;
  const otherWeapon = { ...weapon, tags: [] } as unknown as Weapon;
  const effectsFor = (selectedWeapon: Weapon, mode: 'single' | 'burst') =>
    computeAttackCustomPerkEffects(attacker, [burstCriticalPerk], {
      selectedWeapon,
      allArmor: [],
      mode,
    });
  const active = effectsFor(matchingWeapon, 'burst');
  const wrongMode = effectsFor(matchingWeapon, 'single');
  const wrongWeapon = effectsFor(otherWeapon, 'burst');

  assert.equal(active.criticalChanceBonus, 5);
  assert.equal(active.automaticCritical, true);
  assert.equal(active.criticalDamageMultiplier, 1.5);
  for (const effects of [wrongMode, wrongWeapon]) {
    assert.equal(effects.criticalChanceBonus, 0);
    assert.equal(effects.automaticCritical, false);
    assert.equal(effects.criticalDamageMultiplier, 1);
  }

  const hitChances = [60, 20, 10];
  const burstRoll = 12;
  const hits = hitChances.map(chance => burstRoll <= chance);
  const chanceOnlyCrits = hits.map(hit => resolveAttackCritical({
    hit,
    attackRoll: burstRoll,
    criticalChance: 10 + active.criticalChanceBonus,
  }));
  const baseChanceCrits = hits.map(hit => resolveAttackCritical({
    hit,
    attackRoll: burstRoll,
    criticalChance: 10,
  }));
  assert.deepEqual(hits, [true, true, false]);
  assert.deepEqual(chanceOnlyCrits, [true, true, false],
    'the custom chance upgrades only hit shots and does not turn a miss into a critical');
  assert.deepEqual(baseChanceCrits, [false, false, false],
    'without the matching burst perk, the same rolls stay below the base critical chance');
  assert.equal(resolveAttackCritical({
    hit: true,
    attackRoll: 99,
    criticalChance: 15,
    automaticCritical: active.automaticCritical,
  }), true, 'the matching burst perk guarantees criticals even above the chance threshold');
  assert.equal(resolveAttackCritical({
    hit: false,
    attackRoll: 1,
    criticalChance: 100,
    automaticCritical: active.automaticCritical,
  }), false, 'a guaranteed critical never changes a miss');

  const criticalMultiplier = applyCustomCriticalDamageMultiplier(2, true, active.criticalDamageMultiplier);
  const ordinaryMultiplier = applyCustomCriticalDamageMultiplier(1, false, active.criticalDamageMultiplier);
  const criticalDamage = resolveDamagePipeline({
    initialDiceDamage: 10,
    flatDamageBonus: 0,
    criticalMultiplier,
    damageThreshold: 1,
    damageResistance: 0,
  }).finalDamage;
  const ordinaryDamage = resolveDamagePipeline({
    initialDiceDamage: 10,
    flatDamageBonus: 0,
    criticalMultiplier: ordinaryMultiplier,
    damageThreshold: 1,
    damageResistance: 0,
  }).finalDamage;
  const perShotDamage = [criticalDamage, ordinaryDamage, null];
  const totalDamage = perShotDamage.reduce<number>((total, damage) => total + (damage ?? 0), 0);
  assert.equal(criticalMultiplier, 3, 'the burst critical multiplier combines with the critical table');
  assert.equal(ordinaryMultiplier, 1, 'the critical-only perk does not multiply an ordinary hit');
  assert.deepEqual(perShotDamage, [29, 9, null]);
  assert.equal(totalDamage, 38);

  const burstCriticalResolution = combatScreen.slice(
    combatScreen.indexOf('const shotResults: ShotResult[]'),
    combatScreen.indexOf('const selectedAttackModeAvailable', combatScreen.indexOf('const shotResults: ShotResult[]')),
  );
  assert.match(burstCriticalResolution, /resolveAttackCritical\(\{[\s\S]*?criticalChance: totalCritChance,[\s\S]*?automaticCritical: customAttackPerkEffects\.automaticCritical/);
  const burstDamageResolution = combatScreen.slice(
    combatScreen.indexOf('const calculateDamage = useCallback'),
    combatScreen.indexOf('const totalDamage =', combatScreen.indexOf('const calculateDamage = useCallback')),
  );
  assert.match(burstDamageResolution, /if \(shot\.isCrit\)[\s\S]*?applyCustomCriticalDamageMultiplier\([\s\S]*?customAttackPerkEffects\.criticalDamageMultiplier/);
  assert.match(burstDamageResolution, /const finalDmg = physicalDmg/);
  assert.match(combatScreen, /Shot \{i \+ 1\}[\s\S]*?dmg\.finalDmg/);
  assert.match(combatScreen, /const totalDamage = shotDamages \? shotDamages\.reduce\(\(s, d\) => s \+ \(d\?\.finalDmg \?\? 0\), 0\) : 0/);
});
