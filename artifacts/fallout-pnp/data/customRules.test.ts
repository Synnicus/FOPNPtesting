import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SKILLS } from '../context/types.ts';
import type {
  Armor,
  CampaignChemTag,
  Character,
  CustomConsumable,
  CustomPerkDefinition,
  CustomWeaponMod,
  DamageType,
  Weapon,
} from '../context/types.ts';
import {
  BUILT_IN_RULE_TAGS,
  archiveCustomPerkDefinition,
  customPerkHasConditionGroup,
  computeAttackCustomPerkEffects,
  computeCustomPerkEffects,
  computeCustomWeaponModEffects,
  countCampaignRuleTagUsage,
  countCampaignStatusUsage,
  getCampaignRuleTagUsageItems,
  convertBuiltInPerkCombatEffects,
  customRuleConditionMatches,
  customPerkAsPerk,
  getCampaignRuleTagDisplayLabel,
  getCampaignRuleTagDisplayLabels,
  getCampaignStatusReferencingPerks,
  getUniqueCampaignRuleTagId,
  getSelectableArmorTags,
  getSelectableChemTags,
  getSelectablePerkStatuses,
  getSelectableWeaponTags,
  inferArmorTags,
  inferWeaponTags,
  reverseCustomPerkOneTimeGrants,
  reverseCustomPerkOneTimeGrantsAboveRank,
  retainReferencedCampaignStatuses,
  recoverMissingCustomGearTagLabels,
  restoreCustomPerkDefinition,
  normalizeCustomPerkTagLabels,
  normalizeCustomWeaponModTagLabels,
  snapshotSelectedChemTagLabels,
  snapshotSelectedRuleTagLabels,
  summarizeCustomCriticalEffects,
  syncCustomPerkOneTimeGrants,
  validateCustomPerk,
  validateCustomWeaponMod,
} from './customRules.ts';
import {
  evaluateRaceTagPerkEligibility,
  getCustomRaceProfileTagId,
} from './races.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';
import { BUILT_IN_VEHICLE_WEAPONS } from './vehicleWeapons.ts';
import { BUILT_IN_ARMOR } from './armor.ts';
import { getCarriedToolSkillCheckModifier } from './tools.ts';
import { getCampaignChemConditionTagId } from './chems.ts';
import {
  resolveAmmoDamageComponents,
  resolveDamagePipeline,
  resolveDamageProtection,
  resolveAttackWeapon,
} from './attackResolution.ts';
import { calculateSkillCheckTarget, resolveSkillCheck } from './skillChecks.ts';
import {
  PERK_TEMPLATES,
  countConditionGroups,
  describeCustomRuleEffect,
  detectPerkTrigger,
  scopeConditionsToTrigger,
  summarizeCustomPerk,
} from './customPerkBuilder.ts';

const weapon = {
  id: 'rifle',
  name: 'Assault Rifle',
  category: 'smallGuns',
  skill: 'smallGuns',
  damageType: 'normal',
  damageDieCount: 1,
  damageDie: 6,
  damageBonus: 0,
  burstLimit: 5,
  mods: [],
  isCustom: false,
} as unknown as Weapon;

const armor = {
  id: 'armor',
  name: 'T-51 Power Armor',
  slot: 'body',
  isCustom: false,
} as unknown as Armor;

const character = {
  id: 'pc',
  name: 'Test Character',
  race: 'human',
  traits: ['night_person'],
  conditions: ['poisoned'],
  perks: [{ perkId: 'custom-perk', rank: 2 }],
} as unknown as Character;

test('weapon and armor tags infer common built-in classifications and preserve campaign tags', () => {
  const inferred = inferWeaponTags(weapon);
  assert.ok(inferred.includes('small-guns'));
  assert.ok(inferred.includes('ranged'));
  assert.ok(inferred.includes('burst-capable'));
  assert.ok(inferred.includes('rifle'));
  assert.ok(inferred.includes('assault-rifle'));
  assert.ok(inferred.includes('one-handed-ranged'));
  assert.ok(inferArmorTags(armor).includes('power-armor'));
  assert.ok(inferArmorTags({ ...armor, tags: ['vault-tech'] }).includes('vault-tech'));
});

test('archived campaign statuses remain saved until all character and perk references are gone', () => {
  const status = {
    id: 'custom-status-ash-marked',
    name: 'Marked by the Ash',
    description: 'Retained label',
    retired: true,
  };

test('saved custom perk condition groups include legacy race fields and chem tags', () => {
  const perk: CustomPerkDefinition = {
    id: 'condition-filter-perk',
    name: 'Condition Filter Perk',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: false,
    effects: [],
    conditions: {
      defenderChemTags: ['campaign-chem-tag-stimulants'],
      attackerRaces: ['ghoul'],
    },
  };

  assert.equal(customPerkHasConditionGroup(perk, 'all'), true);
  assert.equal(customPerkHasConditionGroup(perk, 'attacker-race'), true);
  assert.equal(customPerkHasConditionGroup(perk, 'defender-chem'), true);
  assert.equal(customPerkHasConditionGroup(perk, 'defender-status'), false);
});
  const character = {
    id: 'character-one',
    conditions: [status.id, status.id],
  } as Character;
  const perks: CustomPerkDefinition[] = [
    {
      id: 'perk-one', name: 'Ash Hunter', description: '', category: 'combat',
      minLevel: 1, maxRanks: 1, programmatic: false, effects: [],
      conditions: { statuses: [status.id], defenderStatuses: [status.id] },
    },
    {
      id: 'perk-deleted', name: 'Old Ash Hunter', description: '', category: 'combat',
      minLevel: 1, maxRanks: 1, programmatic: false, effects: [],
      conditions: { defenderStatuses: [status.id] },
    },
  ];

  assert.deepEqual(countCampaignStatusUsage([status], [character], perks), {
    [status.id]: { characters: 1, perkConditions: 2 },
  });
  const retainedStatuses = retainReferencedCampaignStatuses([status], [], [character], perks);
  assert.deepEqual(retainedStatuses, [status]);
  assert.equal(
    getSelectablePerkStatuses([status.id], retainedStatuses)
      .find(option => option.id === status.id)?.label,
    status.name,
  );
  assert.equal(customRuleConditionMatches(
    { ...character, conditions: [status.id] },
    weapon,
    [armor],
    'single',
    { statuses: [status.id] },
  ), true);

  assert.deepEqual(
    retainReferencedCampaignStatuses([status], [], [{ ...character, conditions: [] } as Character], []),
    [],
  );
});

test('retired-status perk references include attacker and defender conditions and update with saved perks', () => {
  const statusId = 'custom-status-ash-marked';
  const attackerPerk: CustomPerkDefinition = {
    id: 'perk-attacker', name: 'Ash Hunter', description: '', category: 'combat',
    minLevel: 1, maxRanks: 1, programmatic: false, effects: [],
    conditions: { statuses: [statusId] },
  };
  const defenderPerk: CustomPerkDefinition = {
    id: 'perk-defender', name: 'Ash Ward', description: '', category: 'combat',
    minLevel: 1, maxRanks: 1, programmatic: false, effects: [],
    conditions: { defenderStatuses: [statusId] },
  };
  const unrelatedPerk: CustomPerkDefinition = {
    id: 'perk-unrelated', name: 'Other Perk', description: '', category: 'combat',
    minLevel: 1, maxRanks: 1, programmatic: false, effects: [],
    conditions: { statuses: ['custom-status-other'] },
  };
  const savedPerks = [attackerPerk, defenderPerk, unrelatedPerk];

  assert.deepEqual(
    getCampaignStatusReferencingPerks(statusId, savedPerks).map(perk => perk.id),
    ['perk-attacker', 'perk-defender'],
  );
  const editedPerks = savedPerks.map(perk => perk.id === attackerPerk.id
    ? { ...perk, conditions: { statuses: ['custom-status-other'] } }
    : perk);
  assert.deepEqual(
    getCampaignStatusReferencingPerks(statusId, editedPerks).map(perk => perk.id),
    ['perk-defender'],
  );
  assert.deepEqual(
    getCampaignStatusReferencingPerks(statusId, editedPerks.filter(perk => perk.id !== defenderPerk.id)),
    [],
  );
});

test('built-in perk templates convert supported direct effects and name unsupported mechanics', () => {
  const template = {
    id: 'template-test',
    name: 'Template Test',
    combatEffect: {
      toHitBonus: 2,
      attackAPDiscount: 1,
      damageResistBonus: 10,
      maxAPBonus: 1,
      critChanceBonus: 5,
      combatNote: 'A descriptive note.',
    },
  } as unknown as Parameters<typeof convertBuiltInPerkCombatEffects>[0];

  const converted = convertBuiltInPerkCombatEffects(template);
  assert.deepEqual(converted.effects.map(effect => [effect.kind, effect.value, effect.perRank]), [
    ['toHit', 2, true],
    ['attackApDiscount', 1, true],
    ['damageResistance', 10, true],
    ['criticalChance', 5, true],
  ]);
  assert.deepEqual(converted.unsupported, ['maximum AP bonus']);

  const betterCriticals = convertBuiltInPerkCombatEffects({
    ...template,
    id: 'better_criticals',
    combatEffect: { critDamageMultiplier: 1.5, combatNote: '+50% critical damage; +50% limb chance' },
  });
  assert.deepEqual(betterCriticals.effects.map(effect => [effect.kind, effect.value]), [
    ['criticalDamageMultiplier', 1.5],
  ]);
  assert.deepEqual(betterCriticals.unsupported, ['critical limb-damage chance bonus']);

  for (const id of ['slayer', 'sniper']) {
    const luckCriticals = convertBuiltInPerkCombatEffects({
      ...template,
      id,
      combatEffect: { allHitsAreCrits: true },
    });
    assert.deepEqual(luckCriticals.effects.map(effect => [effect.kind, effect.value, effect.perRank]), [
      ['criticalOnLuckRoll', 1, false],
    ]);
    assert.deepEqual(luckCriticals.unsupported, []);
  }
  const guaranteedCriticals = convertBuiltInPerkCombatEffects({
    ...template,
    id: 'gunslinger',
    combatEffect: { allHitsAreCrits: true },
  });
  assert.deepEqual(guaranteedCriticals.effects.map(effect => [effect.kind, effect.value]), [
    ['automaticCritical', 1],
  ]);
  assert.deepEqual(guaranteedCriticals.unsupported, []);
  const unknownCriticalRule = convertBuiltInPerkCombatEffects({
    ...template,
    id: 'unknown-critical-rule',
    combatEffect: { allHitsAreCrits: true },
  });
  assert.deepEqual(unknownCriticalRule.unsupported, ['critical trigger rule']);

  const conditionalDamage = convertBuiltInPerkCombatEffects({
    ...template,
    id: 'living_anatomy',
    combatEffect: { damageBonus: 5 },
  });
  assert.deepEqual(conditionalDamage.effects, []);
  assert.deepEqual(conditionalDamage.unsupported, ['damage bonus']);

  const noteOnly = convertBuiltInPerkCombatEffects({
    ...template,
    id: 'bone-head',
    combatEffect: { combatNote: '50%/75% chance to avoid knockout' },
  });
  assert.deepEqual(noteOnly.unsupported, ['built-in effect: 50%/75% chance to avoid knockout']);
});

test('HP-threshold perk templates retain their trigger and only activate below the configured percentage', () => {
  const template = {
    id: 'adrenaline_rush',
    hpBelowPercent: 50,
    combatEffect: { adrenalineRushActive: true },
  } as unknown as Parameters<typeof convertBuiltInPerkCombatEffects>[0];
  assert.deepEqual(convertBuiltInPerkCombatEffects(template).conditions, { hpBelowPercent: 50 });
  assert.deepEqual(convertBuiltInPerkCombatEffects({
    ...template,
    id: 'die_hard',
    hpBelowPercent: 20,
  }).conditions, { hpBelowPercent: 20 });
  assert.deepEqual(convertBuiltInPerkCombatEffects({
    ...template,
    id: 'deathclaw_rampage',
  }).conditions, { hpBelowPercent: 50 });

  const perk: CustomPerkDefinition = {
    id: 'custom-perk',
    name: 'Low Health Attack',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { hpBelowPercent: 50, statuses: ['poisoned'] },
    effects: [{ id: 'to-hit', kind: 'toHit', value: 4 }],
  };
  const owner = { ...character, perks: [{ perkId: 'custom-perk', rank: 1 }] };
  const atThreshold = { ...owner, currentHp: 50, maxHp: 100 } as Character;
  const belowThreshold = { ...owner, currentHp: 49, maxHp: 100 } as Character;
  const aboveThreshold = { ...owner, currentHp: 51, maxHp: 100 } as Character;
  const missingStatus = { ...belowThreshold, conditions: [] } as Character;
  assert.equal(computeCustomPerkEffects(atThreshold, [perk]).toHit, 0);
  assert.equal(computeCustomPerkEffects(belowThreshold, [perk]).toHit, 4);
  assert.equal(computeCustomPerkEffects(aboveThreshold, [perk]).toHit, 0);
  assert.equal(computeCustomPerkEffects(missingStatus, [perk]).toHit, 0);
  assert.equal(computeCustomPerkEffects({ ...belowThreshold, maxHp: 0 }, [perk]).toHit, 0);
  assert.equal(validateCustomPerk(perk), true);
  assert.equal(validateCustomPerk({
    ...perk,
    conditions: { hpBelowPercent: 101 },
  }), false);
});

test('combat defensive perk HP thresholds follow the defender without changing attacker bonuses', () => {
  const attackerPerk: CustomPerkDefinition = {
    id: 'steady-aim',
    name: 'Steady Aim',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    effects: [{ id: 'steady-aim-hit', kind: 'toHit', value: 3 }],
  };
  const defenderPerk: CustomPerkDefinition = {
    id: 'last-stand-defense',
    name: 'Last Stand Defense',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { hpBelowPercent: 50 },
    effects: [
      { id: 'last-stand-ac', kind: 'armorClass', value: 5 },
      { id: 'last-stand-dr', kind: 'damageResistance', damageType: 'normal', value: 15 },
    ],
  };
  const definitions = [attackerPerk, defenderPerk];
  const attacker = {
    ...character,
    id: 'combat-attacker',
    currentHp: 80,
    maxHp: 100,
    perks: [{ perkId: attackerPerk.id, rank: 1 }],
  } as unknown as Character;
  const defender = {
    ...character,
    id: 'combat-defender',
    perks: [{ perkId: defenderPerk.id, rank: 1 }],
  } as unknown as Character;
  const targetAtHp = (currentHp: number) => ({
    ...defender,
    currentHp,
    maxHp: 100,
  });

  const attackBonus = (target: Character) => computeAttackCustomPerkEffects(
    attacker,
    definitions,
    { selectedWeapon: weapon, allArmor: [], mode: 'single', defender: target },
  ).toHit;
  const defensiveEffects = (target: Character) => computeCustomPerkEffects(
    target,
    definitions,
    { weapon, armor: [], mode: 'single', defender: target },
  );

  const woundedTarget = targetAtHp(49);
  const woundedEffects = defensiveEffects(woundedTarget);
  assert.equal(woundedEffects.armorClass, 5);
  assert.equal(woundedEffects.damageResistance.normal, 15);
  assert.equal(attackBonus(woundedTarget), 3, 'the defender’s defensive perk must not alter the attacker’s bonus');

  // Resolve the next attacks from the defender's updated state after healing.
  for (const currentHp of [50, 51]) {
    const healedTarget = targetAtHp(currentHp);
    const effects = defensiveEffects(healedTarget);
    assert.equal(effects.armorClass, 0, `${currentHp} HP should remove the defensive AC before the next attack`);
    assert.equal(effects.damageResistance.normal, undefined,
      `${currentHp} HP should remove resistance before the next attack`);
    assert.equal(attackBonus(healedTarget), 3, `${currentHp} HP should not change the attacker's bonus`);
  }
});

test('low-HP custom resistance reduces only its selected damage type', () => {
  const perk: CustomPerkDefinition = {
    id: 'low-hp-fire-guard',
    name: 'Low-HP Fire Guard',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { hpBelowPercent: 50 },
    effects: [{ id: 'fire-resistance', kind: 'damageResistance', damageType: 'fire', value: 25 }],
  };
  const defender = {
    ...character,
    id: 'low-hp-fire-guard-defender',
    maxHp: 100,
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;

  const damageTaken = (target: Character, damageType: 'fire' | 'normal') => {
    const effects = computeCustomPerkEffects(target, [perk], { defender: target });
    const protection = resolveDamageProtection({
      baseDT: 0,
      baseDR: 10,
      defenderDRModifier: effects.damageResistance[damageType] ?? 0,
    });
    return resolveDamagePipeline({
      initialDiceDamage: 20,
      flatDamageBonus: 0,
      criticalMultiplier: 1,
      damageThreshold: protection.effectiveDT,
      damageResistance: protection.effectiveDR,
    }).finalDamage;
  };
  const woundedDefender = { ...defender, currentHp: 49 } as Character;
  const woundedEffects = computeCustomPerkEffects(woundedDefender, [perk], { defender: woundedDefender });

  assert.deepEqual(woundedEffects.damageResistance, { fire: 25 });
  assert.equal(damageTaken(woundedDefender, 'fire'), 13, 'matching fire damage includes the custom resistance');
  assert.equal(damageTaken(woundedDefender, 'normal'), 18, 'normal damage keeps only its base resistance');

  for (const currentHp of [50, 51]) {
    const recoveredDefender = { ...defender, currentHp } as Character;
    const recoveredEffects = computeCustomPerkEffects(recoveredDefender, [perk], { defender: recoveredDefender });
    assert.equal(recoveredEffects.damageResistance.fire, undefined,
      `${currentHp} HP should remove the selected resistance at or above the threshold`);
    assert.equal(damageTaken(recoveredDefender, 'fire'), 18,
      `${currentHp} HP should resolve fire damage with only its base resistance`);
  }
});

test('defender resistance perks resolve typed and general bonuses for every damage type', () => {
  const damageTypes: DamageType[] = ['normal', 'laser', 'fire', 'plasma', 'explosion'];
  const defender = {
    ...character,
    id: 'typed-resistance-defender',
    conditions: [],
    perks: [],
  } as unknown as Character;
  const resolveDamageByType = (
    target: Character,
    perk: CustomPerkDefinition,
  ): Record<DamageType, number | undefined> => {
    const owner = {
      ...target,
      perks: [{ perkId: perk.id, rank: 1 }],
    } as Character;
    const effects = computeCustomPerkEffects(owner, [perk], { defender: owner });
    return Object.fromEntries(damageTypes.map(type => {
      const resolution = resolveAmmoDamageComponents({
        components: [{
          id: type,
          label: type,
          type,
          dmgDieCount: 0,
          dmgDie: 0,
          dmgBonus: 20,
        }],
        rollDie: () => 0,
        resolveProtection: damageType => {
          const protection = resolveDamageProtection({
            baseDT: 0,
            baseDR: 10,
            defenderDRModifier: effects.damageResistance[damageType] ?? 0,
          });
          return {
            damageThreshold: protection.effectiveDT,
            damageResistance: protection.effectiveDR,
          };
        },
      });
      return [type, resolution.components[0].finalHp];
    })) as Record<DamageType, number | undefined>;
  };
  const baseDamageByType = {
    normal: 18,
    laser: 18,
    fire: 18,
    plasma: 18,
    explosion: 18,
  };
  const statusConditions = { defenderStatuses: ['poisoned'] };

  const typedPerk: CustomPerkDefinition = {
    id: 'laser-guard',
    name: 'Laser Guard',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: statusConditions,
    effects: [{ id: 'laser-resistance', kind: 'damageResistance', damageType: 'laser', value: 25 }],
  };
  assert.deepEqual(resolveDamageByType(defender, typedPerk), baseDamageByType,
    'inactive defender conditions should leave each type at its base protection');
  const poisonedDefender = { ...defender, conditions: ['poisoned'] } as Character;
  assert.deepEqual(resolveDamageByType(poisonedDefender, typedPerk), {
    normal: 18,
    laser: 13,
    fire: 18,
    plasma: 18,
    explosion: 18,
  }, 'the selected resistance should affect laser damage only');
  assert.deepEqual(resolveDamageByType({ ...poisonedDefender, conditions: [] } as Character, typedPerk),
    baseDamageByType,
    'removing the current defender condition should immediately remove its resistance');

  const generalPerk: CustomPerkDefinition = {
    id: 'all-type-guard',
    name: 'All-Type Guard',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: statusConditions,
    effects: [{ id: 'general-resistance', kind: 'damageResistance', value: 15 }],
  };
  assert.deepEqual(resolveDamageByType(poisonedDefender, generalPerk), {
    normal: 15,
    laser: 15,
    fire: 15,
    plasma: 15,
    explosion: 15,
  }, 'a general resistance bonus should protect against every supported damage type');
  assert.deepEqual(resolveDamageByType({ ...poisonedDefender, conditions: [] } as Character, generalPerk),
    baseDamageByType,
    'general resistance should also follow the defender’s current conditions');
});

test('custom perk critical effects are rank-aware, conditional, and leave unrelated attacks unchanged', () => {
  const effects: CustomPerkDefinition = {
    id: 'custom-perk',
    name: 'Critical Specialist',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 3,
    programmatic: true,
    conditions: { weaponTags: ['ranged'] },
    effects: [
      { id: 'chance', kind: 'criticalChance', value: 5 },
      { id: 'damage', kind: 'criticalDamageMultiplier', value: 1.25 },
      { id: 'luck', kind: 'criticalOnLuckRoll', value: 1, perRank: false },
      { id: 'guaranteed', kind: 'automaticCritical', value: 1, perRank: false },
    ],
  };
  assert.equal(validateCustomPerk(effects), true);
  const ranged = computeCustomPerkEffects(character, [effects], { weapon });
  assert.equal(ranged.criticalChanceBonus, 10);
  assert.equal(ranged.criticalDamageMultiplier, 1.25 ** 2);
  assert.equal(ranged.criticalOnLuckRoll, true);
  assert.equal(ranged.automaticCritical, true);

  const meleeWeapon = { ...weapon, category: 'meleeWeapons', skill: 'meleeWeapons' } as unknown as Weapon;
  const unrelated = computeCustomPerkEffects(character, [effects], { weapon: meleeWeapon });
  assert.equal(unrelated.criticalChanceBonus, 0);
  assert.equal(unrelated.criticalDamageMultiplier, 1);
  assert.equal(unrelated.criticalOnLuckRoll, false);
  assert.equal(unrelated.automaticCritical, false);

  assert.equal(validateCustomPerk({
    ...effects,
    effects: [{ id: 'invalid-multiplier', kind: 'criticalDamageMultiplier', value: 0 }],
  }), false);
});

test('custom perk range is rank-aware and only applies when attack conditions match', () => {
  const taggedMeleeWeapon = {
    ...weapon,
    id: 'tagged-melee-weapon',
    category: 'meleeWeapons',
    skill: 'meleeWeapons',
    tags: ['reach-test'],
  } as unknown as Weapon;
  const unrelatedMeleeWeapon = { ...taggedMeleeWeapon, tags: [] } as unknown as Weapon;
  const perk: CustomPerkDefinition = {
    id: 'reach-specialist',
    name: 'Reach Specialist',
    description: 'Extends reach with a matching weapon.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 3,
    programmatic: true,
    conditions: { weaponTags: ['reach-test'], attackModes: ['single'] },
    effects: [{ id: 'extended-reach', kind: 'range', value: 2 }],
  };
  const owner = {
    ...character,
    perks: [{ perkId: perk.id, rank: 2 }],
  } as unknown as Character;
  const rangeFor = (selectedWeapon: Weapon, mode: 'single' | 'burst') =>
    computeAttackCustomPerkEffects(owner, [perk], {
      selectedWeapon,
      allArmor: [],
      mode,
    }).range;

  assert.equal(validateCustomPerk(perk), true);
  assert.equal(rangeFor(taggedMeleeWeapon, 'single'), 4, 'the matching bonus scales by owned ranks');
  assert.equal(rangeFor(unrelatedMeleeWeapon, 'single'), 0, 'a non-matching weapon gets no extra reach');
  assert.equal(rangeFor(taggedMeleeWeapon, 'burst'), 0, 'a non-matching attack mode gets no extra reach');
});

test('character-sheet critical summaries separate always-active bonuses from conditional perk effects', () => {
  const definitions: CustomPerkDefinition[] = [
    {
      id: 'always-critical',
      name: 'Critical Edge',
      description: '',
      category: 'combat',
      minLevel: 1,
      maxRanks: 3,
      programmatic: true,
      effects: [
        { id: 'chance', kind: 'criticalChance', value: 3 },
        { id: 'damage', kind: 'criticalDamageMultiplier', value: 1.5 },
        { id: 'luck', kind: 'criticalOnLuckRoll', value: 1, perRank: false },
      ],
    },
    {
      id: 'situational-critical',
      name: 'Ranged Burst Specialist',
      description: '',
      category: 'combat',
      minLevel: 1,
      maxRanks: 2,
      programmatic: true,
      conditions: {
        weaponTags: ['ranged'],
        weaponTagLabels: { ranged: 'Ranged' },
        attackModes: ['burst'],
      },
      effects: [
        { id: 'chance', kind: 'criticalChance', value: 5 },
        { id: 'automatic', kind: 'automaticCritical', value: 1, perRank: false },
      ],
    },
    {
      id: 'low-health-critical',
      name: 'Last Stand',
      description: '',
      category: 'combat',
      minLevel: 1,
      maxRanks: 1,
      programmatic: true,
      conditions: { hpBelowPercent: 50 },
      effects: [{ id: 'chance', kind: 'criticalChance', value: 10 }],
    },
  ];
  const owner = {
    ...character,
    currentHp: 75,
    maxHp: 100,
    perks: [
      { perkId: 'always-critical', rank: 2 },
      { perkId: 'situational-critical', rank: 2 },
      { perkId: 'low-health-critical', rank: 1 },
    ],
  } as Character;

  const summary = summarizeCustomCriticalEffects(owner, definitions);
  assert.equal(summary.alwaysActiveChanceBonus, 6);
  assert.equal(summary.effects.length, 6);

  const burstChance = summary.effects.find(effect =>
    effect.perkName === 'Ranged Burst Specialist' && effect.kind === 'criticalChance');
  assert.equal(burstChance?.value, 10);
  assert.equal(burstChance?.conditional, true);
  assert.equal(burstChance?.activeForCharacter, true);
  assert.deepEqual(burstChance?.conditions, ['with weapons tagged Ranged', 'during burst attacks']);

  const lastStandChance = summary.effects.find(effect => effect.perkName === 'Last Stand');
  assert.equal(lastStandChance?.activeForCharacter, false);
  assert.deepEqual(lastStandChance?.conditions, ['below 50% HP']);

  const damageEffect = summary.effects.find(effect => effect.kind === 'criticalDamageMultiplier');
  assert.equal(damageEffect?.value, 1.5 ** 2);
  assert.ok(summary.effects.some(effect => effect.kind === 'criticalOnLuckRoll'));
  assert.ok(summary.effects.some(effect => effect.kind === 'automaticCritical'));
});

test('weapon classification emits tags used by conditional perk effects', () => {
  const oneHandedRifle = inferWeaponTags({ ...weapon, hands: 1 });
  assert.ok(oneHandedRifle.includes('one-handed-ranged'));
  assert.ok(inferWeaponTags({ ...weapon, damageType: 'fire' }).includes('fire-weapon'));
  assert.ok(inferWeaponTags({ ...weapon, category: 'natural', id: 'test_claw', name: 'Test Claw' }).includes('claw'));
  assert.ok(inferWeaponTags({ ...weapon, category: 'meleeWeapons', tags: ['small-guns'] }).includes('ranged'));
});

test('weapon-tag selection includes built-in, campaign, and previously selected custom tags without armor-only tags', () => {
  const options = getSelectableWeaponTags([
    { id: 'weapon-custom', label: 'Campaign Rifle', appliesTo: 'weapon' },
    { id: 'both-custom', label: 'Campaign Shared', appliesTo: 'both' },
    { id: 'armor-only', label: 'Armor Only', appliesTo: 'armor' },
    { id: 'small-guns', label: 'Duplicate Small Guns', appliesTo: 'weapon' },
  ], ['orphaned-legacy-tag', 'armor-only']);

  const byId = new Map(options.map(tag => [tag.id, tag]));
  assert.equal(byId.get('small-guns')?.label, 'Small Guns');
  assert.equal(byId.get('weapon-custom')?.label, 'Campaign Rifle');
  assert.equal(byId.get('both-custom')?.label, 'Campaign Shared');
  assert.equal(byId.get('armor-only')?.label, 'armor-only');
  assert.equal(byId.get('orphaned-legacy-tag')?.label, 'orphaned-legacy-tag');
  assert.equal(options.some(tag => tag.id === 'armor-only' && tag.label === 'Armor Only'), false);
});

test('armor-tag selection includes built-in and campaign armor tags while preserving selected legacy tags', () => {
  const options = getSelectableArmorTags([
    { id: 'armor-custom', label: 'Campaign Armor', appliesTo: 'armor' },
    { id: 'shared-custom', label: 'Campaign Shared', appliesTo: 'both' },
    { id: 'weapon-only', label: 'Weapon Only', appliesTo: 'weapon' },
  ], ['orphaned-armor-tag']);

  const byId = new Map(options.map(tag => [tag.id, tag]));
  assert.equal(byId.get('power-armor')?.label, 'Power Armor');
  assert.equal(byId.get('armor-custom')?.label, 'Campaign Armor');
  assert.equal(byId.get('shared-custom')?.label, 'Campaign Shared');
  assert.equal(byId.has('weapon-only'), false);
  assert.equal(byId.get('orphaned-armor-tag')?.label, 'orphaned-armor-tag');
});

test('retired equipment tags stay editable only where selected and retain their label', () => {
  const retiredTag = { id: 'stable-pulse-tag', label: 'Pulse Weapon', appliesTo: 'weapon' as const, retired: true };
  const available = getSelectableWeaponTags([retiredTag]);
  assert.equal(available.some(tag => tag.id === retiredTag.id), false);

  const selected = getSelectableWeaponTags([retiredTag], [retiredTag.id]);
  assert.deepEqual(selected.find(tag => tag.id === retiredTag.id), retiredTag);
  assert.deepEqual(
    getSelectableWeaponTags([], ['orphaned-legacy-tag']).find(tag => tag.id === 'orphaned-legacy-tag'),
    { id: 'orphaned-legacy-tag', label: 'orphaned-legacy-tag', appliesTo: 'weapon', retired: true },
  );
});

test('removed tag references keep their label without making the retired tag available to new selections', () => {
  const selected = getSelectableWeaponTags([], ['legacy-pulse'], { 'legacy-pulse': 'Pulse Weapon' });
  assert.deepEqual(selected.find(tag => tag.id === 'legacy-pulse'), {
    id: 'legacy-pulse', label: 'Pulse Weapon', appliesTo: 'weapon', retired: true,
  });
  assert.equal(getSelectableWeaponTags([], []).some(tag => tag.id === 'legacy-pulse'), false);
  assert.equal(
    getCampaignRuleTagDisplayLabel('legacy-pulse', [], { 'legacy-pulse': 'Pulse Weapon' }),
    'Pulse Weapon · RETIRED',
  );
});

test('equipment tag labels show current names and mark retired or missing references', () => {
  assert.deepEqual(
    getCampaignRuleTagDisplayLabels(
      ['live-tag', 'retired-tag', 'missing-tag', 'live-tag'],
      [
        { id: 'live-tag', label: 'Campaign Weapon', appliesTo: 'weapon' },
        { id: 'retired-tag', label: 'Old Armor', appliesTo: 'armor', retired: true },
      ],
      { 'missing-tag': 'Remembered Tag' },
    ),
    ['Campaign Weapon', 'Old Armor · RETIRED', 'Remembered Tag · RETIRED'],
  );
});

test('tag label snapshots retain removed labels, update live labels, and drop deselected references', () => {
  assert.deepEqual(
    snapshotSelectedRuleTagLabels(
      ['renamed-tag', 'removed-tag'],
      { 'renamed-tag': 'Old label', 'removed-tag': 'Remembered label', 'unused-tag': 'Unused' },
      [{ id: 'renamed-tag', label: 'Current label', appliesTo: 'weapon' }],
      [{ id: 'removed-tag', label: 'Removed label', appliesTo: 'armor' }],
    ),
    { 'renamed-tag': 'Current label', 'removed-tag': 'Removed label' },
  );
});

test('legacy gear recovers only unambiguous labels from matching saved rule references', () => {
  const legacyWeapon: Weapon = { ...weapon, tags: ['legacy-weapon-tag', 'unlabeled-tag'] };
  const legacyArmor: Armor = {
    ...BUILT_IN_ARMOR[0],
    id: 'legacy-armor',
    isCustom: true,
    tags: ['legacy-armor-tag'],
  };
  const perk: CustomPerkDefinition = {
    id: 'legacy-tag-perk',
    name: 'Legacy Tag Perk',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: false,
    conditions: {
      weaponTags: ['legacy-weapon-tag', 'unlabeled-tag'],
      weaponTagLabels: { 'legacy-weapon-tag': 'Pulse Weapon' },
      defenderArmorTags: ['legacy-armor-tag'],
      defenderArmorTagLabels: { 'legacy-armor-tag': 'Ceramic Armor' },
    },
    effects: [],
  };
  const ambiguousPerk: CustomPerkDefinition = {
    ...perk,
    id: 'conflicting-tag-perk',
    conditions: {
      weaponTags: ['legacy-weapon-tag'],
      weaponTagLabels: { 'legacy-weapon-tag': 'Energy Weapon' },
    },
  };
  const recovered = recoverMissingCustomGearTagLabels(
    [legacyWeapon],
    [legacyArmor],
    [],
    [perk, ambiguousPerk],
  );

  assert.deepEqual(recovered.weapons[0].tags, legacyWeapon.tags,
    'recovery never changes the stable IDs used for tag matching');
  assert.deepEqual(recovered.weapons[0].tagLabels, undefined,
    'conflicting labels are not guessed and a tag without a label is not invented');
  assert.equal(recovered.armor[0].tagLabels?.['legacy-armor-tag'], 'Ceramic Armor',
    'defender armor conditions can provide a matching armor label');

  const unique = recoverMissingCustomGearTagLabels(
    [legacyWeapon],
    [],
    [],
    [{ ...perk, conditions: { ...perk.conditions, weaponTags: ['legacy-weapon-tag'] } }],
  );
  assert.equal(unique.weapons[0].tagLabels?.['legacy-weapon-tag'], 'Pulse Weapon');
  assert.equal(unique.weapons[0].tagLabels?.['unlabeled-tag'], undefined);
  const stillDefined = recoverMissingCustomGearTagLabels(
    [legacyWeapon],
    [],
    [],
    [{ ...perk, conditions: { ...perk.conditions, weaponTags: ['legacy-weapon-tag'] } }],
    [],
    [{ id: 'legacy-weapon-tag', label: 'Current Campaign Label', appliesTo: 'weapon' }],
  );
  assert.equal(stillDefined.weapons[0].tagLabels, undefined,
    'current definitions remain the display source instead of being copied from an older rule');
});

test('new tag IDs do not reuse the identity of missing references', () => {
  const usedIds = new Set(['pulse-weapon', 'pulse-weapon-custom-2']);
  assert.equal(getUniqueCampaignRuleTagId('pulse-weapon', [], usedIds), 'pulse-weapon-custom-3');
  assert.equal(getUniqueCampaignRuleTagId('new-tag', [], usedIds), 'new-tag');
});

test('campaign tag labels resolve through stable IDs after renaming or retirement', () => {
  assert.equal(
    getCampaignRuleTagDisplayLabel('stable-pulse-tag', [
      { id: 'stable-pulse-tag', label: 'Renamed Pulse Weapon', appliesTo: 'weapon' },
    ]),
    'Renamed Pulse Weapon',
  );
  assert.equal(
    getCampaignRuleTagDisplayLabel('stable-pulse-tag', [
      { id: 'stable-pulse-tag', label: 'Renamed Pulse Weapon', appliesTo: 'weapon', retired: true },
    ]),
    'Renamed Pulse Weapon · RETIRED',
  );
});

test('campaign equipment tag usage counts campaign item references by category', () => {
  const tags = [
    { id: 'pulse', label: 'Pulse', appliesTo: 'weapon' as const },
    { id: 'ceramic', label: 'Ceramic', appliesTo: 'armor' as const },
    { id: 'unused', label: 'Unused', appliesTo: 'both' as const },
  ];
  const weapons = [
    { ...weapon, id: 'custom-pulse-1', tags: ['pulse', 'pulse'] },
    { ...weapon, id: 'custom-pulse-2', tags: ['pulse'] },
    { ...weapon, id: 'unrelated', tags: ['unknown'] },
  ];
  const armor = [{ ...BUILT_IN_ARMOR[0], id: 'custom-armor', tags: ['ceramic'] }];
  const weaponMods = [{
    id: 'mod-pulse',
    name: 'Pulse Mod',
    description: '',
    programmatic: false,
    appliesToTags: ['pulse'],
    effects: [],
  }];
  const perks: CustomPerkDefinition[] = [{
    id: 'perk-pulse',
    name: 'Pulse Perk',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: false,
    effects: [],
    conditions: { weaponTags: ['pulse'], defenderWeaponTags: ['pulse'], armorTags: ['ceramic'] },
  }];
  const counts = countCampaignRuleTagUsage(
    tags,
    weapons,
    armor,
    weaponMods,
    perks,
  );

  assert.deepEqual(counts, {
    pulse: { weapons: 2, armor: 0, weaponMods: 1, perkConditions: 2 },
    ceramic: { weapons: 0, armor: 1, weaponMods: 0, perkConditions: 1 },
    unused: { weapons: 0, armor: 0, weaponMods: 0, perkConditions: 0 },
  });
  assert.deepEqual(getCampaignRuleTagUsageItems('pulse', weapons, armor, weaponMods, perks), {
    weapons: [
      { id: 'custom-pulse-1', name: 'Assault Rifle' },
      { id: 'custom-pulse-2', name: 'Assault Rifle' },
    ],
    armor: [],
    weaponMods: [{ id: 'mod-pulse', name: 'Pulse Mod' }],
    perkConditions: [{ id: 'perk-pulse', name: 'Pulse Perk' }],
  });
  assert.deepEqual(getCampaignRuleTagUsageItems('unused', weapons, armor, weaponMods, perks), {
    weapons: [], armor: [], weaponMods: [], perkConditions: [],
  });
  assert.deepEqual(tags.map(tag => tag.id), ['pulse', 'ceramic', 'unused']);
  assert.deepEqual(weapons.map(item => item.tags), [['pulse', 'pulse'], ['pulse'], ['unknown']]);
  assert.deepEqual(armor[0].tags, ['ceramic']);
  assert.deepEqual(weaponMods[0].appliesToTags, ['pulse']);
  assert.deepEqual(perks[0].conditions, {
    weaponTags: ['pulse'], defenderWeaponTags: ['pulse'], armorTags: ['ceramic'],
  });
});

test('campaign weapon and armor tags connect custom gear to matching custom perk effects', () => {
  const campaignTags = [
    { id: 'campaign-pulse-weapon', label: 'Pulse Weapon', appliesTo: 'weapon' },
    { id: 'campaign-ceramic-armor', label: 'Ceramic Armor', appliesTo: 'armor' },
  ] as const;
  const weaponTagOptions = getSelectableWeaponTags(campaignTags);
  const armorTagOptions = getSelectableArmorTags(campaignTags);
  const weaponTag = weaponTagOptions.find(tag => tag.id === 'campaign-pulse-weapon');
  const armorTag = armorTagOptions.find(tag => tag.id === 'campaign-ceramic-armor');

  assert.deepEqual(weaponTag, campaignTags[0]);
  assert.deepEqual(armorTag, campaignTags[1]);

  const selectedWeaponTags = [weaponTag.id];
  const selectedArmorTags = [armorTag.id];
  const customWeapon: Weapon = {
    ...weapon,
    id: 'custom-pulse-carbine',
    name: 'Pulse Carbine',
    isCustom: true,
    tags: selectedWeaponTags,
  };
  const untaggedCustomWeapon: Weapon = {
    ...customWeapon,
    id: 'custom-untagged-carbine',
    name: 'Untagged Carbine',
    tags: [],
  };
  const customArmor: Armor = {
    ...armor,
    id: 'custom-ceramic-vest',
    name: 'Ceramic Vest',
    isCustom: true,
    tags: selectedArmorTags,
  };
  const untaggedCustomArmor: Armor = {
    ...customArmor,
    id: 'custom-untagged-vest',
    name: 'Untagged Vest',
    tags: [],
  };
  const perk: CustomPerkDefinition = {
    id: 'campaign-gear-specialist',
    name: 'Campaign Gear Specialist',
    description: 'A bonus for campaign-specific gear.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { weaponTags: selectedWeaponTags, armorTags: selectedArmorTags },
    effects: [{ id: 'campaign-gear-bonus', kind: 'toHit', value: 3 }],
  };
  const owner = {
    ...character,
    equippedWeaponId: untaggedCustomWeapon.id,
    equippedBodyArmorId: customArmor.id,
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;
  const perkToHit = (selectedWeapon: Weapon, attacker: Character = owner) => computeAttackCustomPerkEffects(
    attacker,
    [perk],
    { selectedWeapon, allArmor: [customArmor, untaggedCustomArmor], mode: 'single' },
  ).toHit;

  assert.equal(perkToHit(customWeapon), 3);
  assert.equal(perkToHit(untaggedCustomWeapon), 0);
  assert.equal(perkToHit(customWeapon, {
    ...owner,
    equippedBodyArmorId: untaggedCustomArmor.id,
  }), 0);
  assert.equal(perkToHit(untaggedCustomWeapon, {
    ...owner,
    equippedBodyArmorId: untaggedCustomArmor.id,
  }), 0);
});

test('attack-session armor-tag bonuses follow replaced and unequipped worn armor', () => {
  const armorTag = 'campaign-armor-focus';
  const taggedArmor: Armor = {
    ...armor,
    id: 'campaign-tagged-armor',
    tags: [armorTag],
  };
  const replacementArmor: Armor = {
    ...armor,
    id: 'untagged-replacement-armor',
    tags: [],
  };
  const perk: CustomPerkDefinition = {
    id: 'campaign-armor-focus-perk',
    name: 'Armor Focus',
    description: 'A bonus while wearing campaign-tagged armor.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { armorTags: [armorTag] },
    effects: [{ id: 'armor-focus-to-hit', kind: 'toHit', value: 12 }],
  };
  const owner: Character = {
    ...character,
    perks: [{ perkId: perk.id, rank: 1 }],
    equippedBodyArmorId: taggedArmor.id,
  };
  const attackBonus = (current: Character) => computeAttackCustomPerkEffects(
    current,
    [perk],
    { selectedWeapon: weapon, allArmor: [taggedArmor, replacementArmor], mode: 'single' },
  ).toHit;

  assert.equal(attackBonus(owner), 12, 'currently worn tagged armor activates the perk');
  assert.equal(attackBonus({ ...owner, equippedBodyArmorId: replacementArmor.id }), 0,
    'replacing the tagged armor immediately removes its bonus');
  assert.equal(attackBonus({ ...owner, equippedBodyArmorId: undefined }), 0,
    'unequipping the tagged armor immediately removes its bonus');
});

test('dual-wield custom perk accuracy follows the selected attack weapon', () => {
  const campaignWeaponTag = {
    id: 'campaign-dual-wield-focus',
    label: 'Dual-Wield Focus',
    appliesTo: 'weapon',
  } as const;
  const tagId = campaignWeaponTag.id;
  assert.ok(getSelectableWeaponTags([campaignWeaponTag]).some(tag => tag.id === tagId));

  const primaryWeapon: Weapon = {
    ...weapon,
    id: 'dual-wield-primary',
    name: 'Untagged Primary',
    tags: [],
  };
  const taggedOffhand: Weapon = {
    ...weapon,
    id: 'dual-wield-tagged-offhand',
    name: 'Tagged Off-Hand',
    tags: [tagId],
  };
  const perk: CustomPerkDefinition = {
    id: 'campaign-dual-wield-focus-perk',
    name: 'Dual-Wield Focus',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { weaponTags: [tagId] },
    effects: [{ id: 'dual-wield-focus-hit', kind: 'toHit', value: 13 }],
  };
  const owner = {
    ...character,
    equippedWeaponId: primaryWeapon.id,
    leftHandWeaponId: taggedOffhand.id,
    rightHandWeaponId: primaryWeapon.id,
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;
  const baseChanceToHit = 55;
  const selectedAttack = (weaponId: string) => {
    const selectedWeapon = resolveAttackWeapon(
      primaryWeapon,
      weaponId,
      [primaryWeapon, taggedOffhand],
    );
    assert.ok(selectedWeapon);
    const perkToHit = computeAttackCustomPerkEffects(owner, [perk], {
      selectedWeapon,
      allArmor: [],
      mode: 'single',
    }).toHit;
    return {
      weapon: selectedWeapon,
      chanceToHit: Math.max(1, Math.min(99, baseChanceToHit + perkToHit)),
    };
  };

  const offhandAttack = selectedAttack(taggedOffhand.id);
  assert.equal(offhandAttack.weapon.id, taggedOffhand.id);
  assert.equal(offhandAttack.chanceToHit, 68,
    'selecting the tagged off-hand adds its campaign perk bonus to chance to hit');

  const primaryAttack = selectedAttack(primaryWeapon.id);
  assert.equal(primaryAttack.weapon.id, primaryWeapon.id);
  assert.equal(primaryAttack.chanceToHit, 55,
    'selecting the untagged primary removes the off-hand campaign perk bonus');
});

test('campaign-specific defender gear tags match any worn armor piece', () => {
  const campaignTags = [
    { id: 'campaign-defender-weapon', label: 'Arc Weapon', appliesTo: 'weapon' },
    { id: 'campaign-defender-armor', label: 'Ceramic Weave', appliesTo: 'armor' },
  ] as const;
  const selectedWeaponTag = getSelectableWeaponTags(campaignTags)
    .find(tag => tag.id === 'campaign-defender-weapon');
  const selectedArmorTag = getSelectableArmorTags(campaignTags)
    .find(tag => tag.id === 'campaign-defender-armor');
  assert.deepEqual(selectedWeaponTag, campaignTags[0]);
  assert.deepEqual(selectedArmorTag, campaignTags[1]);

  const defenderWeapon: Weapon = {
    ...weapon,
    id: 'custom-arc-rifle',
    name: 'Arc Rifle',
    isCustom: true,
    tags: [selectedWeaponTag.id],
  };
  const untaggedDefenderWeapon: Weapon = { ...defenderWeapon, tags: [] };
  const defenderArmor: Armor = {
    ...armor,
    id: 'custom-ceramic-weave',
    name: 'Ceramic Weave',
    isCustom: true,
    tags: [selectedArmorTag.id],
  };
  const untaggedDefenderArmor: Armor = { ...defenderArmor, tags: [] };
  const differentlyTaggedDefenderArmor: Armor = {
    ...defenderArmor,
    id: 'custom-insulated-helmet',
    name: 'Insulated Helmet',
    slot: 'helmet',
    tags: ['campaign-insulation'],
  };
  const perk: CustomPerkDefinition = {
    id: 'campaign-defender-gear-specialist',
    name: 'Campaign Defender Gear Specialist',
    description: 'A bonus against campaign-tagged defender gear.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: {
      defenderWeaponTags: [selectedWeaponTag.id],
      defenderArmorTags: [selectedArmorTag.id],
    },
    effects: [{ id: 'campaign-defender-gear-bonus', kind: 'toHit', value: 4 }],
  };
  const attacker = {
    ...character,
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;
  const perkToHit = (targetWeapon: Weapon, targetArmor: Armor[]) => computeCustomPerkEffects(
    attacker,
    [perk],
    {
      weapon,
      armor: [armor],
      mode: 'single',
      defender: character,
      defenderWeapon: targetWeapon,
      defenderArmor: targetArmor,
    },
  ).toHit;

  assert.equal(perkToHit(defenderWeapon, [untaggedDefenderArmor, defenderArmor]), 4,
    'a matching campaign tag on any worn piece activates the perk');
  assert.equal(perkToHit(untaggedDefenderWeapon, [untaggedDefenderArmor, defenderArmor]), 0);
  assert.equal(perkToHit(defenderWeapon, [untaggedDefenderArmor, differentlyTaggedDefenderArmor]), 0,
    'unrelated tags across all worn pieces do not activate the perk');
  assert.equal(perkToHit(untaggedDefenderWeapon, [untaggedDefenderArmor, differentlyTaggedDefenderArmor]), 0);
});

test('defender weapon tag perks match any carried weapon and reject unmatched targets', () => {
  const campaignTag = 'campaign-veteran';
  const untaggedWeapon: Weapon = { ...weapon, id: 'untagged-sidearm', name: 'Sidearm', tags: [] };
  const taggedWeapon: Weapon = {
    ...weapon,
    id: 'campaign-rifle',
    name: 'Campaign Rifle',
    tags: [campaignTag],
  };
  const perk: CustomPerkDefinition = {
    id: 'defender-carried-weapon-tag',
    name: 'Weapon Hunter',
    description: 'A bonus against targets carrying a campaign-tagged weapon.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { defenderWeaponTags: [campaignTag] },
    effects: [{ id: 'target-bonus', kind: 'toHit', value: 5 }],
  };
  const owner = {
    ...character,
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;

  assert.equal(computeAttackCustomPerkEffects(owner, [perk], {
    selectedWeapon: weapon,
    allArmor: [],
    mode: 'single',
    defender: character,
    defenderWeapon: untaggedWeapon,
    defenderWeapons: [untaggedWeapon, taggedWeapon],
  }).toHit, 5, 'a matching tag on any carried weapon activates the perk');

  assert.equal(computeAttackCustomPerkEffects(owner, [perk], {
    selectedWeapon: weapon,
    allArmor: [],
    mode: 'single',
    defender: character,
    defenderWeapon: untaggedWeapon,
    defenderWeapons: [untaggedWeapon, { ...taggedWeapon, tags: [] }],
  }).toHit, 0, 'the perk stays inactive when no carried weapon has the required tag');
});

test('removing a campaign tag definition keeps already-selected weapon and armor tags selectable', () => {
  const removedWeaponTag = 'retired-campaign-weapon-tag';
  const removedArmorTag = 'retired-campaign-armor-tag';
  const weaponOptions = getSelectableWeaponTags([], [removedWeaponTag]);
  const armorOptions = getSelectableArmorTags([], [removedArmorTag]);

  assert.deepEqual(
    weaponOptions.find(tag => tag.id === removedWeaponTag),
    { id: removedWeaponTag, label: removedWeaponTag, appliesTo: 'weapon', retired: true },
  );
  assert.deepEqual(
    armorOptions.find(tag => tag.id === removedArmorTag),
    { id: removedArmorTag, label: removedArmorTag, appliesTo: 'armor', retired: true },
  );
});

test('every built-in weapon and vehicle weapon has explicit, registered family tags', () => {
  const familyTagByCategory: Record<Weapon['category'], string> = {
    unarmed: 'unarmed',
    natural: 'natural-attack',
    meleeWeapons: 'melee-weapons',
    smallGuns: 'small-guns',
    bigGuns: 'big-guns',
    energyWeapons: 'energy-weapons',
    throwing: 'throwing',
    minesTraps: 'mines-traps',
  };
  const registeredTags = new Set(BUILT_IN_RULE_TAGS.filter(tag => tag.appliesTo === 'weapon').map(tag => tag.id));
  const allBuiltInWeapons = [...BUILT_IN_WEAPONS, ...BUILT_IN_VEHICLE_WEAPONS];

  assert.ok(allBuiltInWeapons.length > BUILT_IN_WEAPONS.length);
  for (const builtIn of allBuiltInWeapons) {
    assert.ok(builtIn.tags?.includes(familyTagByCategory[builtIn.category]), `${builtIn.name} has its category tag`);
    assert.ok(builtIn.tags && builtIn.tags.length > 0, `${builtIn.name} has persisted tags`);
    for (const tag of builtIn.tags ?? []) {
      assert.ok(tag === 'traps' || registeredTags.has(tag), `${builtIn.name} uses registered tag ${tag}`);
    }
  }
  for (const natural of BUILT_IN_WEAPONS.filter(item => item.category === 'natural')) {
    assert.ok(natural.tags?.includes('natural-attack'), `${natural.name} has natural-attack`);
    assert.ok(natural.tags?.includes('unarmed'), `${natural.name} also matches unarmed`);
  }
  for (const bigGun of [...BUILT_IN_WEAPONS, ...BUILT_IN_VEHICLE_WEAPONS].filter(item => item.category === 'bigGuns')) {
    assert.ok(bigGun.tags?.includes('heavy-weapon'), `${bigGun.name} has heavy-weapon`);
  }
});

test('weapon subtype tags distinguish shotguns, launchers, thrown grenades, mines, and traps', () => {
  const findWeapon = (id: string) => {
    const found = BUILT_IN_WEAPONS.find(item => item.id === id);
    assert.ok(found, `expected built-in weapon ${id}`);
    return found;
  };
  const shotgun = findWeapon('shotgun');
  assert.ok(shotgun.tags?.includes('small-guns'));
  assert.ok(shotgun.tags?.includes('shotgun'));

  const grenadeLauncher = findWeapon('m79_grenade_rifle');
  assert.ok(grenadeLauncher.tags?.includes('launcher'));
  assert.ok(grenadeLauncher.tags?.includes('grenade-launcher'));
  assert.ok(grenadeLauncher.tags?.includes('explosive'));
  assert.ok(!grenadeLauncher.tags?.includes('grenade'));

  const missileSystem = findWeapon('tow_ii_missile_defense_system');
  assert.ok(missileSystem.tags?.includes('launcher'));
  assert.ok(missileSystem.tags?.includes('missile-rocket-launcher'));

  const handGrenade = findWeapon('frag_grenade');
  assert.ok(handGrenade.tags?.includes('grenade'));
  assert.ok(handGrenade.tags?.includes('explosive'));
  assert.ok(!handGrenade.tags?.includes('launcher'));
  assert.ok(!handGrenade.tags?.includes('grenade-launcher'));

  assert.ok(findWeapon('t13_antipersonnel_mine').tags?.includes('mine'));
  assert.ok(findWeapon('t13_antipersonnel_mine').tags?.includes('mines-traps'));
  assert.ok(findWeapon('explosive_trap').tags?.includes('trap'));
  assert.ok(findWeapon('explosive_trap').tags?.includes('explosive'));
  assert.ok(findWeapon('m2_60mm_portable_mortar').tags?.includes('mortar'));
  assert.ok(findWeapon('m2_60mm_portable_mortar').tags?.includes('launcher'));
  assert.ok(BUILT_IN_VEHICLE_WEAPONS.find(item => item.id === 'rheinmetall_120mm_gun')?.tags?.includes('cannon'));
  assert.ok(BUILT_IN_VEHICLE_WEAPONS.find(item => item.id === 'vehicle_152mm_shillelagh')?.tags?.includes('missile-rocket-launcher'));
});

test('firearm subtype tags use named actions and known model roles rather than burst absence', () => {
  const m1Garand = BUILT_IN_WEAPONS.find(item => item.id === 'm1_garand_rifle');
  const ak74 = BUILT_IN_WEAPONS.find(item => item.id === 'ak_74');
  const svd = BUILT_IN_WEAPONS.find(item => item.id === 'svd_4000');
  const m14 = BUILT_IN_WEAPONS.find(item => item.id === 'm14');
  assert.ok(m1Garand?.tags?.includes('rifle'));
  assert.ok(!m1Garand?.tags?.includes('single-shot-rifle'));
  assert.ok(ak74?.tags?.includes('assault-rifle'));
  assert.ok(svd?.tags?.includes('sniper-rifle'));
  assert.ok(m14?.tags?.includes('battle-rifle'));

  const explicitlySingleShot = inferWeaponTags({
    ...weapon,
    id: 'manual_single_shot_rifle',
    name: 'Single-shot Rifle',
    burstLimit: 1,
  });
  assert.ok(explicitlySingleShot.includes('single-shot-rifle'));
});

test('built-in catalog tags satisfy the same conditions custom perks evaluate', () => {
  const shotgun = BUILT_IN_WEAPONS.find(item => item.id === 'shotgun');
  const combatArmor = BUILT_IN_ARMOR.find(item => /combat armor/i.test(item.name));
  assert.ok(shotgun);
  assert.ok(combatArmor);
  assert.equal(customRuleConditionMatches(character, shotgun, [combatArmor], null, {
    weaponTags: ['small-guns', 'shotgun'],
    armorTags: ['combat-armor'],
  }), true);

  const vehicleCannon = BUILT_IN_VEHICLE_WEAPONS.find(item => item.id === 'rheinmetall_120mm_gun');
  assert.ok(vehicleCannon);
  assert.equal(customRuleConditionMatches(character, vehicleCannon, [], null, {
    weaponTags: ['cannon'],
  }), true);
});

test('every built-in armor entry has explicit category and name-backed material tags', () => {
  const registeredTags = new Set(BUILT_IN_RULE_TAGS.filter(tag => tag.appliesTo === 'armor').map(tag => tag.id));
  for (const item of BUILT_IN_ARMOR) {
    assert.ok(item.tags?.includes('armor'), `${item.name} has armor`);
    assert.ok(item.tags?.includes(item.slot === 'helmet' ? 'helmet' : item.id === 'clothing' ? 'clothing' : 'body-armor'), `${item.name} has its slot/type tag`);
    for (const tag of item.tags ?? []) {
      assert.ok(registeredTags.has(tag), `${item.name} uses registered armor tag ${tag}`);
    }
  }
  for (const item of BUILT_IN_ARMOR.filter(armor => /leather/i.test(armor.name))) {
    assert.ok(item.tags?.includes('leather-armor'), `${item.name} has leather-armor`);
  }
  for (const item of BUILT_IN_ARMOR.filter(armor => /metal/i.test(armor.name))) {
    assert.ok(item.tags?.includes('metal-armor'), `${item.name} has metal-armor`);
  }
  assert.ok(BUILT_IN_ARMOR.find(item => item.id === 'pseudo_chitin_armor')?.tags?.includes('chitin-armor'));
  assert.ok(BUILT_IN_ARMOR.find(item => item.id === 'environmental_helmet')?.tags?.includes('environmental-armor'));
  assert.ok(!BUILT_IN_ARMOR.find(item => item.id === 'raider_armor')?.tags?.includes('metal-armor'));
  assert.ok(!BUILT_IN_ARMOR.find(item => item.id === 'reaver_banding')?.tags?.includes('metal-armor'));
  assert.ok(!BUILT_IN_ARMOR.find(item => item.id === 'clothing')?.tags?.includes('body-armor'));
});

test('custom mod applies its direct typed damage, meter-only radiation, and weapon modifiers', () => {
  const mod: CustomWeaponMod = {
    id: 'mod',
    name: 'Muzzle Device',
    description: 'A tactical flash signature.',
    programmatic: true,
    appliesToTags: ['assault-rifle'],
    effects: [
      { id: 'hit', kind: 'toHit', value: 4 },
      { id: 'range', kind: 'range', value: 2 },
      { id: 'fire', kind: 'damage', value: 1, damageType: 'fire', diceCount: 1, dieSides: 6 },
      { id: 'rad', kind: 'radiationExposure', value: 2 },
      { id: 'ap', kind: 'attackApDiscount', value: 1 },
      { id: 'dt', kind: 'ignoreDT', value: 2 },
    ],
  };
  const effects = computeCustomWeaponModEffects(['mod'], [mod], weapon);
  assert.equal(effects.toHit, 4);
  assert.equal(effects.range, 2);
  assert.equal(effects.apDiscount, 1);
  assert.equal(effects.ignoreDT, 2);
  assert.deepEqual(effects.damageComponents.map(component => component.type), ['fire', 'radiation']);
  assert.equal(effects.damageComponents[0].dmgDieCount, 1);
  assert.equal(effects.damageComponents[1].dmgBonus, 2);
  assert.deepEqual(computeCustomWeaponModEffects(['mod'], [mod], {
    ...weapon,
    name: 'Combat Knife',
    category: 'meleeWeapons',
    skill: 'meleeWeapons',
  }).damageComponents, []);
});

test('description-only custom mods remain non-mechanical', () => {
  const mod: CustomWeaponMod = {
    id: 'flash',
    name: 'Muzzle Flash',
    description: 'May reveal the shooter in a dark room.',
    programmatic: false,
    effects: [{ id: 'range', kind: 'range', value: 100 }],
  };
  assert.equal(validateCustomWeaponMod(mod), true);
  assert.equal(computeCustomWeaponModEffects(['flash'], [mod], weapon).range, 0);
});

test('malformed optional tag labels do not invalidate custom mods or perks', () => {
  const mod = {
    id: 'malformed-label-mod',
    name: 'Tagged Mod',
    description: '',
    programmatic: true,
    appliesToTags: ['campaign-ranged'],
    appliesToTagLabels: { 'campaign-ranged': 12, 'other-tag': '  ' },
    effects: [{ id: 'to-hit', kind: 'toHit', value: 4 }],
  } as unknown as CustomWeaponMod;
  const perk = {
    id: 'malformed-label-perk',
    name: 'Tagged Perk',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: {
      weaponTags: ['campaign-ranged'],
      weaponTagLabels: 'not a map',
      defenderWeaponTagLabels: { 'campaign-ranged': false },
    },
    effects: [{ id: 'damage', kind: 'damage', value: 3 }],
  } as unknown as CustomPerkDefinition;

  assert.equal(validateCustomWeaponMod(mod), true);
  assert.equal(validateCustomPerk(perk), true);
  const normalizedMod = normalizeCustomWeaponModTagLabels(mod);
  const normalizedPerk = normalizeCustomPerkTagLabels(perk);
  assert.equal(normalizedMod.appliesToTagLabels, undefined);
  assert.deepEqual(normalizedMod.appliesToTags, ['campaign-ranged']);
  assert.deepEqual(normalizedMod.effects, mod.effects);
  assert.equal(normalizedPerk.conditions?.weaponTagLabels, undefined);
  assert.equal(normalizedPerk.conditions?.defenderWeaponTagLabels, undefined);
  assert.deepEqual(normalizedPerk.conditions?.weaponTags, ['campaign-ranged']);
  assert.deepEqual(normalizedPerk.effects, perk.effects);
});

test('custom perk conditions require every populated group and allow any listed value in each group', () => {
  const condition = {
    weaponTags: ['pistol', 'assault-rifle'],
    armorTags: ['power-armor'],
    attackModes: ['burst'] as ['burst'],
    statuses: ['poisoned', 'hidden'],
  };
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'burst', condition), true);
  assert.equal(customRuleConditionMatches({ ...character, conditions: ['hidden'] }, weapon, [armor], 'burst', condition), true);
  assert.equal(customRuleConditionMatches(character, weapon, [], 'burst', condition), false);
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'single', condition), false);
  assert.equal(customRuleConditionMatches(character, weapon, [armor], null, condition), false);
  assert.equal(customRuleConditionMatches({ ...character, conditions: [] }, weapon, [armor], 'burst', condition), false);
  assert.equal(customRuleConditionMatches(character, null, [armor], 'burst', condition), false);
});

test('perk status choices include supported conditions and preserve legacy saved status strings', () => {
  const statuses = getSelectablePerkStatuses(['poisoned', 'hidden']);
  assert.deepEqual(statuses.slice(0, 5), [
    { id: 'dependent', label: 'Chem Dependency' },
    { id: 'minorWithdrawal', label: 'Minor Withdrawal' },
    { id: 'majorWithdrawal', label: 'Major Withdrawal' },
    { id: 'addictionRecovery', label: 'Addiction Recovery' },
    { id: 'drunk', label: 'Drunk' },
  ]);
  assert.deepEqual(statuses.slice(-2), [
    { id: 'poisoned', label: 'Poisoned' },
    { id: 'hidden', label: 'hidden' },
  ]);
});

test('custom campaign statuses can be selected by display name and match on their stable character ID', () => {
  const customStatus = {
    id: 'custom-status-marked',
    name: 'Marked by the Ash',
    description: '',
    retired: true,
  };
  const unselectedStatuses = getSelectablePerkStatuses([], [customStatus]);
  assert.equal(unselectedStatuses.some(status => status.id === customStatus.id), false);
  const statuses = new Map(getSelectablePerkStatuses([customStatus.id, 'old-status-id'], [customStatus])
    .map(status => [status.id, status.label]));
  assert.equal(statuses.get(customStatus.id), customStatus.name);
  assert.equal(statuses.get('old-status-id'), 'old-status-id');
  assert.equal(customRuleConditionMatches(
    { ...character, conditions: [customStatus.id] },
    weapon,
    [armor],
    'single',
    { statuses: [customStatus.id] },
  ), true);
});

test('combat status choices include position, unconsciousness, fire, and acid states', () => {
  const statuses = new Map(getSelectablePerkStatuses().map(status => [status.id, status.label]));
  assert.equal(statuses.get('prone'), 'Prone');
  assert.equal(statuses.get('unconscious'), 'Unconscious');
  assert.equal(statuses.get('on-fire'), 'On fire');
  assert.equal(statuses.get('in-acid'), 'Covered in acid');
});

test('chem condition choices expose any-active-chem and stable per-chem tags', () => {
  const tags = new Map(getSelectableChemTags().map(tag => [tag.id, tag.label]));
  assert.equal(tags.get('chem'), 'Any active chem');
  assert.equal(tags.get('chem-jet'), 'Jet');
  assert.equal(tags.get('chem-rad-x'), 'Rad-X');
  const campaignTag: CampaignChemTag = {
    id: 'combat-stimulants',
    label: 'Combat stimulants',
    chemIds: ['jet', 'psycho'],
  };
  assert.equal(
    getSelectableChemTags([], [campaignTag]).find(tag => tag.id === getCampaignChemConditionTagId(campaignTag.id))?.label,
    campaignTag.label,
  );
  const retiredCampaignTag = { ...campaignTag, retired: true };
  const retiredTagId = getCampaignChemConditionTagId(retiredCampaignTag.id);
  assert.equal(getSelectableChemTags([], [retiredCampaignTag]).some(tag => tag.id === retiredTagId), false);
  assert.equal(
    getSelectableChemTags([retiredTagId], [retiredCampaignTag])
      .find(tag => tag.id === retiredTagId)?.label,
    `${retiredCampaignTag.label} · RETIRED`,
  );
  assert.deepEqual(
    snapshotSelectedChemTagLabels([retiredTagId], {}, [retiredCampaignTag]),
    { [retiredTagId]: retiredCampaignTag.label },
  );
  assert.deepEqual(
    getSelectableChemTags([retiredTagId], [], [], { [retiredTagId]: retiredCampaignTag.label })
      .find(tag => tag.id === retiredTagId),
    { id: retiredTagId, label: retiredCampaignTag.label },
  );

  const customChems: CustomConsumable[] = [
    {
      id: 'campaign-battle-serum',
      name: 'Battle Serum',
      category: 'chem',
      value: 100,
      description: 'A campaign-created combat stimulant.',
      effectText: 'GM-adjudicated effects.',
      isCustom: true,
    },
    {
      id: 'campaign-focus-tonic',
      name: 'Focus Tonic',
      category: 'chem',
      value: 100,
      description: 'A second campaign-created combat stimulant.',
      effectText: 'GM-adjudicated effects.',
      isCustom: true,
    },
  ];
  const unrelatedChem: CustomConsumable = {
    id: 'campaign-lucky-draught',
    name: 'Lucky Draught',
    category: 'chem',
    value: 100,
    description: 'An unrelated campaign-created chem.',
    effectText: 'GM-adjudicated effects.',
    isCustom: true,
  };
  const customChemTag: CampaignChemTag = {
    id: 'custom-stimulants',
    label: 'Custom stimulants',
    chemIds: customChems.map(chem => chem.id),
  };
  const customTags = new Map(getSelectableChemTags([], [customChemTag], [...customChems, unrelatedChem])
    .map(tag => [tag.id, tag.label]));
  assert.equal(customTags.get('chem-campaign-battle-serum'), customChems[0].name);
  assert.equal(customTags.get('chem-campaign-focus-tonic'), customChems[1].name);
  assert.equal(customTags.get(getCampaignChemConditionTagId(customChemTag.id)), customChemTag.label);

  const campaignCondition = {
    defenderChemTags: [getCampaignChemConditionTagId(customChemTag.id)],
  };
  const effectFor = (chem: CustomConsumable, isActive: boolean) => ({
    id: `${chem.id}-effect`,
    kind: 'chem' as const,
    chemId: chem.id,
    name: chem.name,
    description: chem.description,
    notes: [chem.effectText],
    isActive,
  });
  const conditionMatchesEffects = (effects: ReturnType<typeof effectFor>[]) =>
    customRuleConditionMatches(character, weapon, [armor], 'single', campaignCondition, {
      character: { ...character, effects } as unknown as Character,
      campaignChemTags: [customChemTag],
    });

  for (const customChem of customChems) {
    assert.equal(
      conditionMatchesEffects([effectFor(customChem, true)]),
      true,
      `An active ${customChem.name} effect should satisfy the shared campaign chem tag.`,
    );
  }
  assert.equal(
    conditionMatchesEffects(customChems.map(chem => effectFor(chem, false))),
    false,
    'Inactive effects from every tagged chem should not satisfy the campaign chem condition.',
  );
  assert.equal(
    conditionMatchesEffects([effectFor(unrelatedChem, true)]),
    false,
    'An active chem not assigned to the campaign tag should not satisfy the condition.',
  );
  assert.equal(
    conditionMatchesEffects([effectFor(customChems[0], false), effectFor(unrelatedChem, true)]),
    false,
    'An inactive tagged chem plus an unrelated active chem should not satisfy the condition.',
  );
});

test('defender conditions match race, equipped weapon and armor, combat states, and active chem tags', () => {
  const defender = {
    ...character,
    race: 'customRace',
    customRaceId: 'synth',
    raceTags: ['race-cybernetic'],
    position: 'prone',
    isKnockedOut: true,
    effects: [{ id: 'jet-effect', kind: 'chem', chemId: 'jet', name: 'Jet', isActive: true }],
    areaEffects: [{ id: 'fire-effect', kind: 'fire', name: 'On Fire', damageDieCount: 1, damageDie: 6, damageBonus: 0, damageType: 'fire' }],
  } as unknown as Character;
  const condition = {
    defenderRaceTags: ['race-cybernetic'],
    defenderWeaponTags: ['assault-rifle'],
    defenderArmorTags: ['power-armor'],
    defenderStatuses: ['prone', 'unconscious', 'on-fire'],
    defenderChemTags: ['chem-jet', getCampaignChemConditionTagId('combat-stimulants')],
  };
  const campaignChemTags: CampaignChemTag[] = [{
    id: 'combat-stimulants',
    label: 'Combat stimulants',
    chemIds: ['jet', 'psycho'],
    retired: true,
  }];
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'single', condition, {
    character: defender, weapon, armor: [armor],
    campaignChemTags,
  }), true);
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'single', {
    ...condition,
    defenderRaceTags: ['race-ghoul'],
  }, { character: defender, weapon, armor: [armor] }), false);
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'single', {
    defenderStatuses: ['on-fire'],
  }, { character: { ...defender, areaEffects: [] }, weapon, armor: [armor] }), false);
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'single', {
    defenderChemTags: ['chem-jet'],
  }, {
    character: {
      ...defender,
      effects: [{ id: 'jet-effect', kind: 'chem', chemId: 'jet', name: 'Jet', isActive: false }],
    },
    weapon,
    armor: [armor],
    campaignChemTags,
  }), false);
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'single', {
    defenderChemTags: [getCampaignChemConditionTagId('combat-stimulants')],
  }, {
    character: defender,
    campaignChemTags,
  }), true);
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'single', {
    defenderChemTags: [getCampaignChemConditionTagId('combat-stimulants')],
  }, {
    character: {
      ...defender,
      effects: [{ id: 'inactive-jet', kind: 'chem', chemId: 'jet', name: 'Jet', isActive: false }],
    },
    campaignChemTags,
  }), false);

  const perk = {
    id: 'target-specific',
    name: 'Target-Specific',
    description: 'Only applies to a qualifying target.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { defenderStatuses: ['on-fire'], defenderChemTags: ['chem-jet'] },
    effects: [{ id: 'target-bonus', kind: 'toHit', value: 4 }],
  } as CustomPerkDefinition;
  const owner = {
    ...character,
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;
  assert.equal(computeCustomPerkEffects(owner, [perk], {
    weapon,
    armor: [armor],
    mode: 'single',
    defender,
    defenderWeapon: weapon,
    defenderArmor: [armor],
  }).toHit, 4);
  assert.equal(computeCustomPerkEffects(owner, [perk], {
    weapon,
    armor: [armor],
    mode: 'single',
    defender: { ...defender, areaEffects: [] },
    defenderWeapon: weapon,
    defenderArmor: [armor],
  }).toHit, 0);
});

test('defender trait conditions match any selected target trait and reject mismatches', () => {
  const target = { ...character, traits: ['fast_shot', 'night_person'] } as Character;
  const condition = { defenderTraits: ['gifted', 'night_person'] };
  assert.equal(customRuleConditionMatches(character, null, [], 'single', condition, {
    character: target,
  }), true, 'one matching selected trait is enough');
  assert.equal(customRuleConditionMatches(character, null, [], 'single', {
    defenderTraits: ['gifted'],
  }, { character: target }), false, 'a trait mismatch suppresses the condition');
  assert.equal(customRuleConditionMatches(character, null, [], 'single', condition), false,
    'a defender-trait condition requires a current target');

  const perk: CustomPerkDefinition = {
    id: 'defender-trait-perk',
    name: 'Trait Hunter',
    description: 'A bonus against selected target traits.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { defenderTraits: ['night_person'] },
    effects: [{ id: 'trait-hit', kind: 'toHit', value: 3 }],
  };
  const owner = { ...character, perks: [{ perkId: perk.id, rank: 1 }] } as unknown as Character;
  assert.equal(validateCustomPerk(perk), true);
  const attackEffectsForTarget = (defender?: Character) => computeAttackCustomPerkEffects(
    owner,
    [perk],
    { selectedWeapon: weapon, allArmor: [], mode: 'single', defender },
  ).toHit;
  const matchingTarget = { ...target, traits: ['night_person'] } as Character;
  const mismatchingTarget = { ...target, traits: ['fast_shot'] } as Character;
  assert.equal(attackEffectsForTarget(matchingTarget), 3,
    'the selected target matching the trait condition adds the combat bonus');
  assert.equal(attackEffectsForTarget(mismatchingTarget), 0,
    'switching to a target without the trait immediately removes the bonus');
  assert.equal(attackEffectsForTarget(), 0,
    'no target means a defender-trait bonus cannot remain active');
  assert.equal(validateCustomPerk({
    ...perk,
    conditions: undefined,
  }), true, 'older saved perks without conditions remain valid');
});

test('a target-specific combat perk requires every populated defender condition group to match', () => {
  const perk: CustomPerkDefinition = {
    id: 'all-defender-gates',
    name: 'Target Specialist',
    description: 'A bonus against a narrowly qualified target.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: {
      defenderRaces: ['human'],
      defenderWeaponTags: ['assault-rifle'],
      defenderArmorTags: ['power-armor'],
      defenderStatuses: ['prone'],
      defenderChemTags: ['chem-jet'],
    },
    effects: [{ id: 'qualified-hit', kind: 'toHit', value: 6 }],
  };
  const owner = {
    ...character,
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;
  const target = {
    ...character,
    id: 'qualified-target',
    race: 'human',
    position: 'prone',
    effects: [{ id: 'active-jet', kind: 'chem', chemId: 'jet', name: 'Jet', isActive: true }],
  } as unknown as Character;
  const resolveBonus = (
    defender: Character,
    defenderWeapon: Weapon = weapon,
    defenderArmor: Armor[] = [armor],
  ) => computeCustomPerkEffects(owner, [perk], {
    weapon,
    armor: [armor],
    mode: 'single',
    defender,
    defenderWeapon,
    defenderArmor,
  }).toHit;

  assert.equal(resolveBonus(target), 6, 'matching race, equipment, status, and chem activate the effect');
  assert.equal(resolveBonus({ ...target, race: 'ghoul' }), 0, 'a race mismatch suppresses the effect');
  assert.equal(resolveBonus(target, {
    ...weapon,
    id: 'target-knife',
    name: 'Combat Knife',
    category: 'meleeWeapons',
    skill: 'meleeWeapons',
    tags: [],
  }), 0,
    'a weapon mismatch suppresses the effect');
  assert.equal(resolveBonus(target, weapon, [{ ...armor, id: 'cloth', name: 'Plain Clothes' }]), 0,
    'an armor mismatch suppresses the effect');
  assert.equal(resolveBonus({ ...target, position: 'standing' }), 0, 'a combat-state mismatch suppresses the effect');
  assert.equal(resolveBonus({
    ...target,
    effects: [{ id: 'inactive-jet', kind: 'chem', chemId: 'jet', name: 'Jet', isActive: false }],
  } as unknown as Character), 0, 'an inactive required chem suppresses the effect');
});

test('custom perk AP discounts apply their configured amount only to matching attacks', () => {
  const perk: CustomPerkDefinition = {
    id: 'burst-ap-saver',
    name: 'Burst AP Saver',
    description: '',
    category: 'combat',
    minLevel: 1,
    maxRanks: 3,
    programmatic: true,
    conditions: { weaponTags: ['ap-discount-test'], attackModes: ['burst'] },
    effects: [{ id: 'burst-discount', kind: 'attackApDiscount', value: 2, perRank: false }],
  };
  const owner = {
    ...character,
    perks: [{ perkId: perk.id, rank: 3 }],
  } as unknown as Character;
  const matchingWeapon = { ...weapon, tags: ['ap-discount-test'] } as unknown as Weapon;
  const unrelatedWeapon = { ...weapon, tags: [] } as unknown as Weapon;
  const discount = (selectedWeapon: Weapon, mode: 'single' | 'targeted' | 'burst') =>
    computeAttackCustomPerkEffects(owner, [perk], {
      selectedWeapon,
      allArmor: [],
      mode,
    }).apDiscount;

  assert.equal(discount(matchingWeapon, 'burst'), 2, 'the configured flat discount applies once, not once per rank');
  assert.equal(discount(unrelatedWeapon, 'burst'), 0, 'a non-matching weapon gets no discount');
  assert.equal(discount(matchingWeapon, 'single'), 0, 'a non-matching attack mode gets no discount');
});

test('target-specific custom perk damage scales by rank only for matching defenders', () => {
  const perk: CustomPerkDefinition = {
    id: 'target-damage-specialist',
    name: 'Target Damage Specialist',
    description: 'Adds damage against a qualifying target.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 2,
    programmatic: true,
    conditions: { defenderRaces: ['human'] },
    effects: [
      { id: 'fixed-bonus-damage', kind: 'damage', damageType: 'normal', value: 5, perRank: false },
      { id: 'ranked-bonus-damage', kind: 'damage', damageType: 'fire', value: 2 },
    ],
  };
  const ownerAtRank = (rank: number) => ({
    ...character,
    perks: [{ perkId: perk.id, rank }],
  } as unknown as Character);
  const target = { ...character, race: 'human' } as Character;
  const damageAgainst = (rank: number, defender: Character) => {
    const effects = computeAttackCustomPerkEffects(ownerAtRank(rank), [perk], {
      selectedWeapon: weapon,
      allArmor: [armor],
      mode: 'single',
      defender,
    });
    if (effects.damageComponents.length === 0) return 0;
    return resolveAmmoDamageComponents({
      components: effects.damageComponents,
      rollDie: () => 1,
      resolveProtection: () => ({ damageThreshold: 0, damageResistance: 0 }),
    }).totalHpDamage;
  };

  assert.equal(damageAgainst(1, target), 7,
    'matching target receives the fixed bonus plus one rank of scaled damage');
  assert.equal(damageAgainst(2, target), 9,
    'matching target receives two ranks of scaled damage while the fixed bonus remains unchanged');
  assert.equal(damageAgainst(2, { ...target, race: 'ghoul' }), 0,
    'a defender condition mismatch adds no resolved damage');
});

test('custom perk race conditions match exact races, including distinct Half-Mutant and Super Mutant values', () => {
  assert.equal(customRuleConditionMatches(character, null, [], 'single', {
    attackerRaces: ['human', 'halfMutant'],
  }), true);
  assert.equal(customRuleConditionMatches(character, null, [], 'single', {
    attackerRaces: ['superMutant'],
  }), false);
  assert.equal(customRuleConditionMatches({ ...character, race: 'halfMutant' }, null, [], 'single', {
    attackerRaces: ['superMutant'],
  }), false);
  assert.equal(customRuleConditionMatches({ ...character, race: 'halfMutant' }, null, [], 'single', {
    attackerRaces: ['superMutant', 'halfMutant'],
  }), true);
});

test('custom race tags gate custom perk eligibility and effect conditions', () => {
  const profileTag = getCustomRaceProfileTagId('synth');
  const perk: CustomPerkDefinition = {
    id: 'synth-specialist',
    name: 'Synth Specialist',
    description: 'A synthetic-only perk.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 2,
    requiresRaceTags: [profileTag],
    excludedRaceTags: ['race-robot'],
    programmatic: true,
    conditions: { attackerRaceTags: ['race-cybernetic'] },
    effects: [{ id: 'synth-to-hit', kind: 'toHit', value: 2 }],
  };
  const synth = {
    ...character,
    race: 'customRace',
    customRaceId: 'synth',
    raceTags: ['race-cybernetic'],
    level: 1,
    special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
    skills: { ...DEFAULT_SKILLS },
    taggedSkills: [],
    breakTheRulesPending: false,
    perks: [],
  } as unknown as Character;

  assert.equal(validateCustomPerk(perk), true);
  const mappedPerk = customPerkAsPerk(perk);
  assert.deepEqual(mappedPerk.requiresRaceTags, [profileTag]);
  assert.deepEqual(mappedPerk.excludedRaceTags, ['race-robot']);
  assert.deepEqual(evaluateRaceTagPerkEligibility(synth, mappedPerk.requiresRaceTags, mappedPerk.excludedRaceTags), {
    missingRequiredTag: false,
    excludedTagMatched: false,
  });
  assert.equal(customRuleConditionMatches(synth, null, [], 'single', perk.conditions), true);
  assert.equal(computeCustomPerkEffects({
    ...synth,
    perks: [{ perkId: perk.id, rank: 1 }],
  }, [perk]).toHit, 2);

  const noProfileMatch = { ...synth, customRaceId: 'other', raceTags: [] };
  assert.deepEqual(evaluateRaceTagPerkEligibility(noProfileMatch, mappedPerk.requiresRaceTags, mappedPerk.excludedRaceTags), {
    missingRequiredTag: true,
    excludedTagMatched: false,
  });
  assert.equal(customRuleConditionMatches(noProfileMatch, null, [], 'single', perk.conditions), false);
  assert.equal(computeCustomPerkEffects({
    ...noProfileMatch,
    perks: [{ perkId: perk.id, rank: 1 }],
  }, [perk]).toHit, 0);
});

test('custom perk trait conditions accept any selected trait and require all populated groups', () => {
  assert.equal(customRuleConditionMatches(character, null, [], 'single', {
    attackerTraits: ['fast_shot', 'night_person'],
  }), true);
  assert.equal(customRuleConditionMatches(character, null, [], 'single', {
    attackerTraits: ['fast_shot'],
  }), false);
  assert.equal(customRuleConditionMatches(character, null, [], 'single', {
    attackerRaces: ['human'],
    attackerTraits: ['fast_shot'],
  }), false);
  assert.equal(customRuleConditionMatches(character, null, [], 'single', {
    attackerRaces: ['human', 'halfMutant'],
    attackerTraits: ['night_person', 'fast_shot'],
  }), true);
});

test('race and trait requirements use the same evaluator for sheet and combat custom perk effects', () => {
  const perk: CustomPerkDefinition = {
    id: 'race-trait-perk',
    name: 'Mutant Marksman',
    description: 'A race- and trait-specific bonus.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 2,
    programmatic: true,
    conditions: { attackerRaces: ['halfMutant'], attackerTraits: ['night_person'] },
    effects: [{ id: 'to-hit', kind: 'toHit', value: 2 }],
  };
  assert.equal(validateCustomPerk(perk), true);
  const halfMutant = {
    ...character,
    race: 'halfMutant',
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;
  assert.equal(computeCustomPerkEffects(halfMutant, [perk]).toHit, 2);
  assert.equal(computeCustomPerkEffects(halfMutant, [perk], { weapon, armor: [armor], mode: 'burst' }).toHit, 2);
  assert.equal(computeCustomPerkEffects({ ...halfMutant, race: 'superMutant' }, [perk]).toHit, 0);
  assert.equal(computeCustomPerkEffects({ ...halfMutant, traits: [] }, [perk], { weapon, armor: [armor], mode: 'single' }).toHit, 0);
});

test('status-based custom perk bonuses update consistently in character-sheet and combat calculations', () => {
  const perk: CustomPerkDefinition = {
    id: 'status-bonus-perk',
    name: 'Status Hunter',
    description: 'A bonus while poisoned or hidden.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { statuses: ['poisoned', 'hidden'] },
    effects: [
      { id: 'skill-bonus', kind: 'skillBonus', skill: 'smallGuns', value: 10 },
      { id: 'to-hit-bonus', kind: 'toHit', value: 2 },
    ],
  };
  const owner = {
    ...character,
    conditions: [],
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;
  const calculate = (current: Character) => {
    // The character sheet applies custom skillBonuses; combat adds that same
    // selected-weapon skill bonus alongside the custom to-hit effect.
    const sheet = computeCustomPerkEffects(current, [perk], { weapon, armor: [armor], mode: 'single' });
    const combat = computeCustomPerkEffects(current, [perk], { weapon, armor: [armor], mode: 'single' });
    const sheetBonus = sheet.skillBonuses.smallGuns ?? 0;
    const combatSkillBonus = combat.skillBonuses[weapon.skill] ?? 0;
    return {
      sheetBonus,
      combatSkillBonus,
      combatToHit: combat.toHit + combatSkillBonus,
    };
  };

  assert.deepEqual(calculate(owner), { sheetBonus: 0, combatSkillBonus: 0, combatToHit: 0 });

  const poisoned = { ...owner, conditions: ['poisoned'] } as Character;
  assert.deepEqual(calculate(poisoned), { sheetBonus: 10, combatSkillBonus: 10, combatToHit: 12 });
  assert.deepEqual(calculate({ ...poisoned, conditions: [] }), {
    sheetBonus: 0,
    combatSkillBonus: 0,
    combatToHit: 0,
  });

  const poisonedAndHidden = { ...owner, conditions: ['poisoned', 'hidden'] } as Character;
  assert.deepEqual(calculate(poisonedAndHidden), {
    sheetBonus: 10,
    combatSkillBonus: 10,
    combatToHit: 12,
  });
  assert.deepEqual(calculate({ ...poisonedAndHidden, conditions: ['hidden'] }), {
    sheetBonus: 10,
    combatSkillBonus: 10,
    combatToHit: 12,
  });
  assert.deepEqual(calculate({ ...poisonedAndHidden, conditions: [] }), {
    sheetBonus: 0,
    combatSkillBonus: 0,
    combatToHit: 0,
  });
});

test('status-based skill-check targets refresh from the current status and match their breakdown', () => {
  const perk: CustomPerkDefinition = {
    id: 'skill-check-status-perk',
    name: 'Steady Nerves',
    description: 'Gain a skill bonus while poisoned or hidden.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { statuses: ['poisoned', 'hidden'] },
    effects: [{ id: 'small-guns-bonus', kind: 'skillBonus', skill: 'smallGuns', value: 10 }],
  };
  const owner = {
    ...character,
    conditions: [],
    skills: { ...DEFAULT_SKILLS, smallGuns: 35 },
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;
  const profileFor = (current: Character) => {
    const effects = computeCustomPerkEffects(current, [perk]);
    const customPerkBonus = effects.skillBonuses.smallGuns ?? 0;
    const customPerkBonusDetails = effects.skillBonusContributions
      .filter(contribution => contribution.skill === 'smallGuns')
      .map(({ perkName, value }) => ({ perkName, bonus: value }));
    const injuryPenalty = -5;
    const carriedToolBonus = 4;
    const target = calculateSkillCheckTarget(
      current.skills.smallGuns,
      injuryPenalty,
      carriedToolBonus,
      customPerkBonus,
    );
    return {
      customPerkBonus,
      customPerkBonusDetails,
      injuryPenalty,
      carriedToolBonus,
      target,
      resolvedTarget: resolveSkillCheck(44, target).target,
    };
  };

  assert.deepEqual(profileFor(owner), {
    customPerkBonus: 0,
    customPerkBonusDetails: [],
    injuryPenalty: -5,
    carriedToolBonus: 4,
    target: 34,
    resolvedTarget: 34,
  });
  const poisoned = { ...owner, conditions: ['poisoned'] } as Character;
  assert.deepEqual(profileFor(poisoned), {
    customPerkBonus: 10,
    customPerkBonusDetails: [{ perkName: 'Steady Nerves', bonus: 10 }],
    injuryPenalty: -5,
    carriedToolBonus: 4,
    target: 44,
    resolvedTarget: 44,
  });
  const poisonedAndHidden = { ...poisoned, conditions: ['poisoned', 'hidden'] } as Character;
  assert.equal(profileFor(poisonedAndHidden).customPerkBonus, 10);
  assert.deepEqual(profileFor(poisonedAndHidden).customPerkBonusDetails, [
    { perkName: 'Steady Nerves', bonus: 10 },
  ]);
  assert.equal(profileFor({ ...poisonedAndHidden, conditions: ['hidden'] } as Character).target, 44);
  assert.deepEqual(profileFor({ ...poisonedAndHidden, conditions: [] } as Character), {
    customPerkBonus: 0,
    customPerkBonusDetails: [],
    injuryPenalty: -5,
    carriedToolBonus: 4,
    target: 34,
    resolvedTarget: 34,
  });
});

test('skill-check perk breakdown attributes stacked and saved custom bonuses', () => {
  const steadyNerves: CustomPerkDefinition = {
    id: 'skill-check-steady-nerves',
    name: 'Steady Nerves',
    description: 'Improves Small Guns.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 2,
    programmatic: true,
    effects: [{ id: 'small-guns-rank-bonus', kind: 'skillBonus', skill: 'smallGuns', value: 5 }],
  };
  const focused: CustomPerkDefinition = {
    id: 'skill-check-focused',
    name: 'Focused',
    description: 'Improves Small Guns.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    effects: [{ id: 'small-guns-bonus', kind: 'skillBonus', skill: 'smallGuns', value: 4, perRank: false }],
  };
  const owner = {
    ...character,
    skills: { ...DEFAULT_SKILLS, smallGuns: 35 },
    perks: [
      { perkId: steadyNerves.id, rank: 2 },
      {
        perkId: focused.id,
        rank: 1,
        appliedCustomPerkGrants: [{
          effectId: 'saved-small-guns-bonus',
          rank: 1,
          kind: 'skillBonus',
          skill: 'smallGuns',
          amount: 2,
        }],
      },
    ],
  } as unknown as Character;
  const effects = computeCustomPerkEffects(owner, [steadyNerves, focused]);
  const contributions = effects.skillBonusContributions
    .filter(contribution => contribution.skill === 'smallGuns');
  const customPerkBonus = effects.skillBonuses.smallGuns ?? 0;
  const target = calculateSkillCheckTarget(owner.skills.smallGuns, -5, 4, customPerkBonus);

  assert.deepEqual(contributions.map(({ perkName, value }) => ({ perkName, value })), [
    { perkName: 'Steady Nerves', value: 10 },
    { perkName: 'Focused', value: 6 },
  ]);
  assert.equal(contributions.reduce((sum, contribution) => sum + contribution.value, 0), customPerkBonus);
  assert.equal(target, 50);
  assert.equal(resolveSkillCheck(50, target).target, target);
});

test('carried-tool skill-check target and breakdown refresh after inventory changes', () => {
  const repairKit = {
    id: 'skill-check-repair-kit',
    name: 'Field Repair Kit',
    weight: 2,
    description: 'A portable repair kit.',
    behavior: { kind: 'skillBonus', skill: 'repair', bonus: 15 },
    isCustom: true,
  } as const;
  const profileFor = (current: Character) => {
    const modifier = getCarriedToolSkillCheckModifier(current, 'repair', [repairKit]);
    const target = calculateSkillCheckTarget(40, -5, modifier.bonus);
    return {
      carriedToolBonus: modifier.bonus,
      carriedToolDetails: modifier.details,
      target,
      resolvedTarget: resolveSkillCheck(30, target).target,
    };
  };
  const owner = {
    ...character,
    skills: { ...DEFAULT_SKILLS, repair: 40 },
    inventoryItems: [],
  } as unknown as Character;

  assert.deepEqual(profileFor(owner), {
    carriedToolBonus: 0,
    carriedToolDetails: [],
    target: 35,
    resolvedTarget: 35,
  });
  const carryingKit = {
    ...owner,
    inventoryItems: [{ category: 'tool', itemId: repairKit.id, quantity: 1 }],
  } as Character;
  assert.deepEqual(profileFor(carryingKit), {
    carriedToolBonus: 15,
    carriedToolDetails: ['Field Repair Kit +15%'],
    target: 50,
    resolvedTarget: 50,
  });
  assert.deepEqual(profileFor({
    ...carryingKit,
    inventoryItems: [],
  }), {
    carriedToolBonus: 0,
    carriedToolDetails: [],
    target: 35,
    resolvedTarget: 35,
  });
});

test('defender status perks update AC and damage resistance as the target recovers', () => {
  const perk: CustomPerkDefinition = {
    id: 'status-defense-perk',
    name: 'Toxic Guard',
    description: 'Hardens the defender while poisoned or hidden.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { defenderStatuses: ['poisoned', 'hidden'] },
    effects: [
      { id: 'status-ac', kind: 'armorClass', value: 5 },
      { id: 'status-fire-resistance', kind: 'damageResistance', damageType: 'fire', value: 25 },
    ],
  };
  const target = {
    ...character,
    id: 'status-defense-target',
    conditions: [],
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;

  // This mirrors the combat screen's target-side perk and protection modifiers.
  const combatDefense = (defender: Character) => {
    const effects = computeCustomPerkEffects(defender, [perk], { defender });
    const protection = resolveDamageProtection({
      baseDT: 0,
      baseDR: 15,
      defenderDRModifier: effects.damageResistance.fire ?? 0,
    });
    const damage = resolveDamagePipeline({
      initialDiceDamage: 20,
      flatDamageBonus: 0,
      criticalMultiplier: 1,
      damageThreshold: protection.effectiveDT,
      damageResistance: protection.effectiveDR,
    });
    return {
      armorClass: 6 + effects.armorClass,
      damageResistance: protection.effectiveDR,
      damageTaken: damage.finalDamage,
    };
  };

  assert.deepEqual(combatDefense(target), {
    armorClass: 6,
    damageResistance: 15,
    damageTaken: 17,
  }, 'without a matching defender status, no defensive bonus applies');

  const poisoned = { ...target, conditions: ['poisoned'] } as Character;
  assert.deepEqual(combatDefense(poisoned), {
    armorClass: 11,
    damageResistance: 40,
    damageTaken: 12,
  }, 'the required status activates both defenses in combat');

  assert.deepEqual(combatDefense({ ...poisoned, conditions: [] } as Character), {
    armorClass: 6,
    damageResistance: 15,
    damageTaken: 17,
  }, 'removing the only matching status clears the bonus');

  const poisonedAndHidden = { ...target, conditions: ['poisoned', 'hidden'] } as Character;
  assert.deepEqual(combatDefense({ ...poisonedAndHidden, conditions: ['hidden'] } as Character), {
    armorClass: 11,
    damageResistance: 40,
    damageTaken: 12,
  }, 'one remaining selected status keeps the defensive bonus active');

  assert.deepEqual(combatDefense({ ...poisonedAndHidden, conditions: [] } as Character), {
    armorClass: 6,
    damageResistance: 15,
    damageTaken: 17,
  }, 'the bonus clears after the target loses every matching status');
});

test('renaming a custom defender status preserves its ID-based AC and resistance bonuses', () => {
  const originalStatus = {
    id: 'custom-status-Tagged',
    name: 'Marked by the Ash',
    description: '',
  };
  const renamedStatus = { ...originalStatus, name: 'Ashbound' };
  const perk: CustomPerkDefinition = {
    id: 'renamed-status-defense-perk',
    name: 'Ashbound Guard',
    description: 'Defensive bonuses while the custom status is active.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { defenderStatuses: [originalStatus.id] },
    effects: [
      { id: 'renamed-status-ac', kind: 'armorClass', value: 4 },
      { id: 'renamed-status-fire-resistance', kind: 'damageResistance', damageType: 'fire', value: 20 },
    ],
  };
  const defender = {
    ...character,
    id: 'renamed-status-defender',
    conditions: [originalStatus.id],
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;
  const defenseAfterRename = computeCustomPerkEffects(defender, [perk], { defender });

  assert.notEqual(originalStatus.name, renamedStatus.name);
  assert.equal(originalStatus.id, renamedStatus.id);
  assert.equal(defenseAfterRename.armorClass, 4);
  assert.equal(defenseAfterRename.damageResistance.fire, 20);

  const distinctStatusWithSimilarId = {
    ...defender,
    conditions: ['custom-status-tagged'],
  } as Character;
  const mismatchedDefense = computeCustomPerkEffects(
    distinctStatusWithSimilarId,
    [perk],
    { defender: distinctStatusWithSimilarId },
  );
  assert.equal(mismatchedDefense.armorClass, 0, 'distinct custom IDs must not match after normalization');
  assert.equal(mismatchedDefense.damageResistance.fire, undefined);
});

test('combat perk race and trait requirements follow their owner, while defender race requirements follow the target', () => {
  const attackerPerk: CustomPerkDefinition = {
    id: 'combat-attacker-race-trait',
    name: 'Mutant Night Hunter',
    description: 'Requires the attacker’s own race and selected trait.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { attackerRaces: ['halfMutant'], attackerTraits: ['night_person'] },
    effects: [{ id: 'attacker-bonus', kind: 'toHit', value: 2 }],
  };
  const defenderRacePerk: CustomPerkDefinition = {
    id: 'combat-defender-race',
    name: 'Human Target Specialist',
    description: 'Only applies against a human defender.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: {
      attackerRaces: ['halfMutant'],
      attackerTraits: ['night_person'],
      defenderRaces: ['human'],
    },
    effects: [{ id: 'defender-race-bonus', kind: 'toHit', value: 5 }],
  };
  const defenderPerk: CustomPerkDefinition = {
    id: 'combat-defender-owner-race-trait',
    name: 'Human Quick Shot',
    description: 'Requires the defender’s own race and selected trait.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { attackerRaces: ['human'], attackerTraits: ['fast_shot'] },
    effects: [{ id: 'defender-owner-bonus', kind: 'toHit', value: 3 }],
  };
  const definitions = [attackerPerk, defenderRacePerk, defenderPerk];
  const attacker = {
    ...character,
    race: 'halfMutant',
    traits: ['night_person'],
    perks: [
      { perkId: attackerPerk.id, rank: 1 },
      { perkId: defenderRacePerk.id, rank: 1 },
    ],
  } as unknown as Character;
  const defender = {
    ...character,
    id: 'defender',
    race: 'human',
    traits: ['fast_shot'],
    perks: [{ perkId: defenderPerk.id, rank: 1 }],
  } as unknown as Character;

  const attackerEffects = (target: Character) => computeCustomPerkEffects(attacker, definitions, {
    weapon,
    armor: [armor],
    mode: 'single',
    defender: target,
  }).toHit;
  assert.equal(attackerEffects(defender), 7);

  // The attacker's own race/trait perk remains active as the opposing character changes.
  const otherRaceAndTraits: Character = { ...defender, race: 'superMutant', traits: ['fast_shot'] };
  assert.equal(attackerEffects(otherRaceAndTraits), 2);
  assert.equal(attackerEffects({ ...defender, traits: [] }), 7);
  // Explicit defender-race conditions still use the actual target and reject a mismatch.
  assert.equal(attackerEffects({ ...defender, race: 'superMutant' }), 2);

  const defenderEffects = (opponent: Character) => computeCustomPerkEffects(defender, definitions, {
    weapon,
    armor: [armor],
    mode: 'single',
    defender: opponent,
  }).toHit;
  assert.equal(defenderEffects(attacker), 3);
  assert.equal(defenderEffects({ ...attacker, race: 'superMutant', traits: [] }), 3);
  assert.equal(computeCustomPerkEffects({ ...defender, race: 'ghoul' }, definitions, {
    weapon,
    armor: [armor],
    mode: 'single',
    defender,
  }).toHit, 0);
  assert.equal(computeCustomPerkEffects({ ...defender, traits: [] }, definitions, {
    weapon,
    armor: [armor],
    mode: 'single',
    defender,
  }).toHit, 0);
});

test('custom perk effects honor conditions and ranks, with typed damage kept separate from radiation exposure', () => {
  const perk: CustomPerkDefinition = {
    id: 'custom-perk',
    name: 'Automatic Rifle Specialist',
    description: 'Extra combat effects for a qualified attack.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 3,
    programmatic: true,
    conditions: { weaponTags: ['assault-rifle'], armorTags: ['power-armor'], attackModes: ['burst'], statuses: ['poisoned'] },
    effects: [
      { id: 'to-hit', kind: 'toHit', value: 2 },
      { id: 'skill', kind: 'skillBonus', skill: 'smallGuns', value: 3 },
      { id: 'fire', kind: 'damage', damageType: 'fire', value: 1, diceCount: 1, dieSides: 6 },
      { id: 'rad', kind: 'radiationExposure', value: 2 },
      { id: 'dt', kind: 'ignoreDT', value: 1 },
    ],
  };
  assert.equal(validateCustomPerk(perk), true);
  const effects = computeCustomPerkEffects(character, [perk], { weapon, armor: [armor], mode: 'burst' });
  assert.equal(effects.toHit, 4);
  assert.equal(effects.skillBonuses.smallGuns, 6);
  assert.equal(effects.ignoreDT, 2);
  assert.deepEqual(effects.damageComponents.map(component => component.type), ['fire', 'radiation']);
  const inactive = computeCustomPerkEffects(character, [perk], { weapon, armor: [armor], mode: 'single' });
  assert.equal(inactive.toHit, 0);
  assert.deepEqual(inactive.damageComponents, []);
});

test('retiring a campaign chem tag preserves saved combat perk matching', () => {
  const tag: CampaignChemTag = {
    id: 'combat-stimulants',
    label: 'Combat stimulants',
    chemIds: ['jet', 'psycho'],
  };
  const retiredTag: CampaignChemTag = { ...tag, retired: true };
  const perk: CustomPerkDefinition = {
    id: 'chem-condition-perk',
    name: 'Chem Hunter',
    description: 'Bonus against a target using a tagged chem.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { defenderChemTags: [getCampaignChemConditionTagId(tag.id)] },
    effects: [{ id: 'chem-hit', kind: 'toHit', value: 5 }],
  };
  const attacker = {
    ...character,
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;
  const defender = {
    ...character,
    id: 'chem-tag-defender',
    effects: [{ id: 'jet-effect', kind: 'chem', chemId: 'jet', name: 'Jet', isActive: true }],
  } as unknown as Character;
  const attackBonus = (
    chemId: string,
    isActive = true,
    campaignChemTag: CampaignChemTag = tag,
  ) => computeCustomPerkEffects(attacker, [perk], {
    defender: {
      ...defender,
      effects: [{ id: 'chem-effect', kind: 'chem', chemId, name: chemId, isActive }],
    },
    campaignChemTags: [campaignChemTag],
  }).toHit;

  for (const chemId of tag.chemIds) {
    assert.equal(attackBonus(chemId), 5,
      `an active ${chemId} assigned to the available tag activates the saved perk condition`);
    assert.equal(attackBonus(chemId, true, retiredTag), 5,
      `retiring the tag preserves matching for active ${chemId}`);
  }
  assert.equal(attackBonus('mentats', true, retiredTag), 0,
    'an active chem not assigned to the retired tag does not activate the perk');
  assert.equal(attackBonus('jet', false, retiredTag), 0,
    'an inactive assigned chem does not activate the perk after retirement');
  assert.equal(
    getSelectableChemTags([], [tag]).some(choice => choice.id === getCampaignChemConditionTagId(tag.id)),
    true,
    'the available tag can be selected before retirement',
  );
  assert.equal(
    getSelectableChemTags([], [retiredTag]).some(choice => choice.id === getCampaignChemConditionTagId(tag.id)),
    false,
    'the retired tag is unavailable for new perk-condition selections',
  );
});

test('custom perk one-time skill and SPECIAL grants are recorded per rank and removed without touching later changes', () => {
  const perk: CustomPerkDefinition = {
    id: 'permanent-perk',
    name: 'Trained Specialist',
    description: 'Permanent training.',
    category: 'utility',
    minLevel: 1,
    maxRanks: 3,
    programmatic: true,
    effects: [
      { id: 'skill-grant', kind: 'skillBonus', skill: 'smallGuns', value: 4, application: 'oneTime' },
      { id: 'special-grant', kind: 'specialBonus', special: 'strength', value: 1, perRank: false, application: 'oneTime' },
      { id: 'ongoing-skill', kind: 'skillBonus', skill: 'repair', value: 2 },
      { id: 'ongoing-special', kind: 'specialBonus', special: 'luck', value: 1 },
    ],
  };
  const original = {
    ...character,
    special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
    skills: {
      smallGuns: 25, bigGuns: 10, energyWeapons: 10, meleeWeapons: 20, unarmed: 20, throwing: 20,
      firstAid: 20, doctor: 10, sneak: 20, lockpick: 20, steal: 15, traps: 20,
      science: 20, repair: 15, speech: 25, barter: 20, gambling: 25, outdoorsman: 20, pilot: 20,
    },
    perks: [{ perkId: perk.id, rank: 1 }],
  } as unknown as Character;

  assert.equal(validateCustomPerk(perk), true);
  const rankOne = syncCustomPerkOneTimeGrants(original, perk, 0, 1);
  assert.equal(rankOne.skills.smallGuns, original.skills.smallGuns); // Grants do not become purchased skill offsets.
  assert.equal(rankOne.special.strength, 6);
  assert.equal(rankOne.skills.meleeWeapons, 22); // Preserve skill offsets when SPECIAL changes.
  assert.equal(rankOne.perks[0].appliedCustomPerkGrants?.length, 2);

  // A repeated application for the same rank is idempotent.
  const duplicate = syncCustomPerkOneTimeGrants(rankOne, perk, 0, 1);
  assert.equal(duplicate.skills.smallGuns, original.skills.smallGuns);
  assert.equal(duplicate.special.strength, 6);

  const rankTwo = syncCustomPerkOneTimeGrants(
    { ...rankOne, perks: [{ ...rankOne.perks[0], rank: 2 }] },
    perk,
    1,
    2,
  );
  assert.equal(rankTwo.skills.smallGuns, original.skills.smallGuns);
  assert.equal(computeCustomPerkEffects(rankTwo, [perk]).skillBonuses.smallGuns, 8);
  assert.equal(rankTwo.special.strength, 6); // Fixed grants are not repeated for later ranks.
  assert.equal(rankTwo.perks[0].appliedCustomPerkGrants?.length, 3);

  const rankTwoWithLaterChanges = {
    ...rankTwo,
    skills: {
      ...rankTwo.skills,
      smallGuns: rankTwo.skills.smallGuns + 7,
      meleeWeapons: rankTwo.skills.meleeWeapons + 4,
    },
    special: { ...rankTwo.special, strength: rankTwo.special.strength + 2 },
  };
  const afterFirstRestart = JSON.parse(JSON.stringify(rankTwoWithLaterChanges)) as Character;
  assert.equal(afterFirstRestart.perks[0].rank, 2);
  assert.equal(afterFirstRestart.perks[0].appliedCustomPerkGrants?.length, 3);

  const partialRefund = syncCustomPerkOneTimeGrants(afterFirstRestart, perk, 2, 1);
  assert.equal(partialRefund.perks[0].rank, 1);
  assert.deepEqual(
    partialRefund.perks[0].appliedCustomPerkGrants?.map(({ effectId, rank }) => ({ effectId, rank })),
    [{ effectId: 'skill-grant', rank: 1 }, { effectId: 'special-grant', rank: 1 }],
    'refunding rank two removes only its per-rank grant and retains rank-one grants',
  );
  assert.equal(computeCustomPerkEffects(partialRefund, [perk]).skillBonuses.smallGuns, 4);
  assert.equal(partialRefund.skills.smallGuns, original.skills.smallGuns + 7);
  assert.equal(partialRefund.skills.meleeWeapons, rankTwoWithLaterChanges.skills.meleeWeapons);
  assert.equal(partialRefund.special.strength, 8, 'rank-one fixed grant and later SPECIAL edit remain');

  const afterSecondRestart = JSON.parse(JSON.stringify(partialRefund)) as Character;
  assert.equal(afterSecondRestart.perks[0].rank, 1);
  assert.deepEqual(
    afterSecondRestart.perks[0].appliedCustomPerkGrants,
    partialRefund.perks[0].appliedCustomPerkGrants,
    'the partial refund source records survive another character serialization',
  );
  assert.equal(computeCustomPerkEffects(afterSecondRestart, [perk]).skillBonuses.smallGuns, 4);
  assert.equal(afterSecondRestart.skills.smallGuns, original.skills.smallGuns + 7);
  assert.equal(afterSecondRestart.special.strength, 8);
  assert.deepEqual(syncCustomPerkOneTimeGrants(afterSecondRestart, perk, 1, 1), afterSecondRestart);

  const rankOneAgain = syncCustomPerkOneTimeGrants(rankTwo, perk, 2, 1);
  assert.equal(rankOneAgain.skills.smallGuns, original.skills.smallGuns);
  assert.equal(rankOneAgain.special.strength, 6);
  assert.equal(rankOneAgain.perks[0].appliedCustomPerkGrants?.length, 2);
  assert.equal(computeCustomPerkEffects(rankOneAgain, [perk]).skillBonuses.smallGuns, 4);

  const rankTwoRepurchased = syncCustomPerkOneTimeGrants(
    { ...rankOneAgain, perks: [{ ...rankOneAgain.perks[0], rank: 2 }] },
    perk,
    1,
    2,
  );
  assert.equal(rankTwoRepurchased.special.strength, 6); // The fixed rank-one grant is not duplicated.
  assert.equal(rankTwoRepurchased.perks[0].appliedCustomPerkGrants?.length, 3);
  assert.equal(computeCustomPerkEffects(rankTwoRepurchased, [perk]).skillBonuses.smallGuns, 8);

  const rankOneAfterSecondRefund = syncCustomPerkOneTimeGrants(
    rankTwoRepurchased,
    perk,
    2,
    1,
  );
  assert.equal(rankOneAfterSecondRefund.special.strength, 6);
  assert.equal(rankOneAfterSecondRefund.perks[0].appliedCustomPerkGrants?.length, 2);
  assert.equal(computeCustomPerkEffects(rankOneAfterSecondRefund, [perk]).skillBonuses.smallGuns, 4);

  const characterWithLaterChanges = {
    ...rankOneAgain,
    skills: {
      ...rankOneAgain.skills,
      smallGuns: rankOneAgain.skills.smallGuns + 7,
      meleeWeapons: rankOneAgain.skills.meleeWeapons + 4,
    },
    special: { ...rankOneAgain.special, strength: rankOneAgain.special.strength + 2 },
  };
  const reopenedCharacter = JSON.parse(JSON.stringify(characterWithLaterChanges)) as Character;
  assert.deepEqual(
    reopenedCharacter.perks[0].appliedCustomPerkGrants,
    rankOneAgain.perks[0].appliedCustomPerkGrants,
    'both one-time grant sources survive character serialization',
  );
  const restored = reverseCustomPerkOneTimeGrants(
    reopenedCharacter,
    perk.id,
  );
  assert.equal(restored.skills.smallGuns, original.skills.smallGuns + 7);
  assert.equal(restored.special.strength, original.special.strength + 2);
  assert.equal(restored.skills.meleeWeapons, original.skills.meleeWeapons + 4);
  assert.equal(computeCustomPerkEffects(restored, [perk]).skillBonuses.smallGuns, undefined);
  assert.deepEqual(reverseCustomPerkOneTimeGrants(restored, perk.id), restored);

  const repurchasedAfterFullRefund = syncCustomPerkOneTimeGrants(
    {
      ...restored,
      perks: [{ perkId: perk.id, rank: 1 }],
    } as Character,
    perk,
    0,
    1,
  );
  assert.equal(repurchasedAfterFullRefund.special.strength, 8); // The fixed grant is restored on top of the later +2 change.
  assert.equal(repurchasedAfterFullRefund.perks[0].appliedCustomPerkGrants?.length, 2);

  const ongoing = computeCustomPerkEffects(rankOneAfterSecondRefund, [perk]);
  assert.equal(ongoing.skillBonuses.smallGuns, 4); // One-time rank-1 grant; the ongoing modifier has another target.
  assert.equal(ongoing.skillBonuses.repair, 2);
  assert.equal(ongoing.specialBonuses.strength, undefined);
  assert.equal(ongoing.specialBonuses.luck, 1);
});

test('edited one-time perk effects refund their recorded targets and amounts', () => {
  const originalPerk: CustomPerkDefinition = {
    id: 'edited-grant-perk',
    name: 'Focused Training',
    description: 'Permanent skill and SPECIAL grants.',
    category: 'utility',
    minLevel: 1,
    maxRanks: 2,
    programmatic: true,
    effects: [
      { id: 'skill-grant', kind: 'skillBonus', skill: 'smallGuns', value: 4, application: 'oneTime' },
      { id: 'special-grant', kind: 'specialBonus', special: 'strength', value: 1, application: 'oneTime' },
    ],
  };
  const editedPerk: CustomPerkDefinition = {
    ...originalPerk,
    effects: [
      { id: 'skill-grant', kind: 'skillBonus', skill: 'energyWeapons', value: 9, application: 'oneTime' },
      { id: 'special-grant', kind: 'specialBonus', special: 'endurance', value: 3, application: 'oneTime' },
    ],
  };
  const original = {
    ...character,
    special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
    skills: { ...DEFAULT_SKILLS },
    perks: [{ perkId: originalPerk.id, rank: 0 }],
  } as Character;
  const rankTwo = syncCustomPerkOneTimeGrants(original, originalPerk, 0, 2);
  const laterEdits = {
    ...rankTwo,
    special: {
      ...rankTwo.special,
      strength: rankTwo.special.strength + 2,
      agility: rankTwo.special.agility + 1,
    },
    skills: { ...rankTwo.skills, smallGuns: rankTwo.skills.smallGuns + 6 },
  };

  // A saved campaign keeps the edited definition and the character's original grant snapshots.
  const reloaded = JSON.parse(JSON.stringify({
    customPerk: editedPerk,
    character: laterEdits,
  })) as { customPerk: CustomPerkDefinition; character: Character };
  const afterPartialRefund = syncCustomPerkOneTimeGrants(
    reloaded.character,
    reloaded.customPerk,
    2,
    1,
  );

  assert.equal(afterPartialRefund.special.strength, 8,
    'rank-two refund removes its original +1 Strength, not the edited +3 Endurance');
  assert.equal(afterPartialRefund.special.endurance, 5);
  assert.equal(afterPartialRefund.special.agility, 6, 'unrelated SPECIAL edits remain');
  assert.equal(afterPartialRefund.skills.smallGuns, laterEdits.skills.smallGuns,
    'unrelated skill edits remain');
  assert.deepEqual(computeCustomPerkEffects(afterPartialRefund, [reloaded.customPerk]).skillBonuses, {
    smallGuns: 4,
  }, 'the remaining rank keeps its original skill target and amount');
  assert.equal(afterPartialRefund.perks[0].appliedCustomPerkGrants?.length, 2,
    'only rank-one grant snapshots remain');

  const afterFullRefund = syncCustomPerkOneTimeGrants(afterPartialRefund, reloaded.customPerk, 1, 0);
  assert.equal(afterFullRefund.special.strength, 7,
    'full refund removes rank one using its recorded +1 Strength');
  assert.equal(afterFullRefund.special.endurance, 5);
  assert.equal(afterFullRefund.special.agility, 6);
  assert.equal(afterFullRefund.skills.smallGuns, laterEdits.skills.smallGuns);
  assert.deepEqual(computeCustomPerkEffects(afterFullRefund, [reloaded.customPerk]).skillBonuses, {},
    'full refund removes the original skill grant source without applying the edited effect');
});

test('deleted custom perk rank refunds reverse only grants from removed ranks', () => {
  const deletedPerkId = 'deleted-custom-perk';
  const characterWithDeletedPerk = {
    ...character,
    special: { strength: 8, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
    skills: {
      smallGuns: 25, bigGuns: 10, energyWeapons: 10, meleeWeapons: 20, unarmed: 20, throwing: 20,
      firstAid: 20, doctor: 10, sneak: 20, lockpick: 20, steal: 15, traps: 20,
      science: 20, repair: 15, speech: 25, barter: 20, gambling: 25, outdoorsman: 20, pilot: 20,
    },
    perks: [{
      perkId: deletedPerkId,
      rank: 2,
      customPerkNameSnapshot: 'Trained Specialist',
      appliedCustomPerkGrants: [
        { effectId: 'special-grant', rank: 1, kind: 'specialBonus', special: 'strength', amount: 1 },
        { effectId: 'skill-grant', rank: 1, kind: 'skillBonus', skill: 'smallGuns', amount: 4 },
        { effectId: 'skill-grant', rank: 2, kind: 'skillBonus', skill: 'smallGuns', amount: 4 },
        { effectId: 'special-rank-two', rank: 2, kind: 'specialBonus', special: 'strength', amount: 1 },
      ],
    }],
  } as unknown as Character;

  const afterOneRankRefund = reverseCustomPerkOneTimeGrantsAboveRank(characterWithDeletedPerk, deletedPerkId, 1);
  assert.equal(afterOneRankRefund.special.strength, 7, 'only the removed rank grant is reversed; another later SPECIAL point remains');
  assert.equal(afterOneRankRefund.skills.smallGuns, characterWithDeletedPerk.skills.smallGuns);
  assert.equal(
    afterOneRankRefund.skills.meleeWeapons,
    characterWithDeletedPerk.skills.meleeWeapons - 2,
    'Strength reversal rebases its dependent melee skill while preserving unrelated skills',
  );
  assert.deepEqual(
    afterOneRankRefund.perks[0].appliedCustomPerkGrants?.map(({ effectId, rank }) => ({ effectId, rank })),
    [{ effectId: 'special-grant', rank: 1 }, { effectId: 'skill-grant', rank: 1 }],
  );
});

test('restoring a custom perk reactivates ongoing effects without replaying recorded grants', () => {
  const perk: CustomPerkDefinition = {
    id: 'recoverable-perk',
    name: 'Recoverable Training',
    description: 'A perk that can be restored.',
    category: 'utility',
    minLevel: 1,
    maxRanks: 2,
    programmatic: true,
    effects: [
      { id: 'ongoing-hit', kind: 'toHit', value: 4 },
      { id: 'one-time-strength', kind: 'specialBonus', special: 'strength', value: 1, application: 'oneTime' },
    ],
  };
  const owner = {
    ...character,
    special: { strength: 6, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
    perks: [{
      perkId: perk.id,
      rank: 1,
      appliedCustomPerkGrants: [
        { effectId: 'one-time-strength', rank: 1, kind: 'specialBonus', special: 'strength', amount: 1 },
      ],
    }],
  } as unknown as Character;
  const deleted = archiveCustomPerkDefinition([perk], [], perk.id);
  assert.deepEqual(deleted.definitions, []);
  assert.deepEqual(deleted.archivedDefinitions, [perk]);

  const restored = restoreCustomPerkDefinition(deleted.definitions, deleted.archivedDefinitions, perk.id);
  assert.deepEqual(restored.definitions, [perk], 'the original definition is selectable again');
  assert.deepEqual(restored.archivedDefinitions, [], 'restored definitions leave the archive');
  assert.equal(computeCustomPerkEffects(owner, restored.definitions).toHit, 4,
    'owned ranks regain the definition’s ongoing effect');
  assert.equal(owner.special.strength, 6,
    'restoring does not reapply the one-time SPECIAL grant');
  assert.deepEqual(owner.perks[0].appliedCustomPerkGrants, [
    { effectId: 'one-time-strength', rank: 1, kind: 'specialBonus', special: 'strength', amount: 1 },
  ], 'the existing refund record remains unchanged');
});

test('custom perk one-time classification rejects unsupported effect kinds and malformed targets', () => {
  const base: CustomPerkDefinition = {
    id: 'invalid-one-time',
    name: 'Invalid One-Time',
    description: '',
    category: 'utility',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    effects: [{ id: 'bad', kind: 'toHit', value: 2, application: 'oneTime' }],
  };
  assert.equal(validateCustomPerk(base), false);
  assert.equal(validateCustomPerk({
    ...base,
    effects: [{ id: 'bad-target', kind: 'skillBonus', value: 2, skill: 'not-a-skill', application: 'oneTime' }],
  }), false);
  assert.equal(validateCustomPerk({
    ...base,
    effects: [{ id: 'valid', kind: 'specialBonus', value: 1, special: 'luck', application: 'oneTime' }],
  }), true);
  const savedTemplateWarning = {
    ...base,
    programmatic: false,
    effects: [],
    templateUnsupportedEffects: ['critical chance bonus'],
  };
  assert.equal(validateCustomPerk(savedTemplateWarning), true);
  assert.equal(validateCustomPerk({
    ...savedTemplateWarning,
    templateUnsupportedEffects: ['critical chance bonus', 3],
  }), false);
});

test('matchMode "any" passes when one selected group matches while default stays "all"', () => {
  const condition = {
    weaponTags: ['pistol'],
    statuses: ['poisoned'],
  };
  // Weapon is an assault rifle (not a pistol) but the character is poisoned.
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'burst', condition), false);
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'burst', { ...condition, matchMode: 'all' }), false);
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'burst', { ...condition, matchMode: 'any' }), true);
  assert.equal(customRuleConditionMatches(
    { ...character, conditions: [] }, weapon, [armor], 'burst', { ...condition, matchMode: 'any' },
  ), false);
  assert.equal(customRuleConditionMatches(character, weapon, [armor], 'burst', { matchMode: 'any' }), true);
  assert.equal(validateCustomPerk({
    id: 'p', name: 'P', description: '', category: 'combat', minLevel: 1, maxRanks: 1,
    programmatic: true, effects: [], conditions: { ...condition, matchMode: 'any' },
  }), true);
  assert.equal(validateCustomPerk({
    id: 'p', name: 'P', description: '', category: 'combat', minLevel: 1, maxRanks: 1,
    programmatic: true, effects: [], conditions: { ...condition, matchMode: 'some' },
  }), false);
});

test('perk builder detects and scopes triggers without losing legacy conditions', () => {
  assert.equal(detectPerkTrigger(undefined, true), 'always');
  assert.equal(detectPerkTrigger(undefined, false), 'manual');
  assert.equal(detectPerkTrigger({ weaponTags: ['pistol'] }, true), 'attacking');
  assert.equal(detectPerkTrigger({ defenderStatuses: ['poisoned'] }, true), 'defending');
  assert.equal(detectPerkTrigger({ hpBelowPercent: 40 }, true), 'threshold');
  assert.equal(detectPerkTrigger({ hpBelowPercent: 40, weaponTags: ['pistol'] }, true), 'advanced');
  assert.equal(detectPerkTrigger({ weaponTags: ['pistol'] }, false), 'attacking');
  const mixed = { weaponTags: ['pistol'], defenderTraits: ['x'], hpBelowPercent: 30 };
  assert.equal(countConditionGroups(mixed), 3);
  assert.deepEqual(scopeConditionsToTrigger(mixed, 'attacking'), {
    weaponTags: ['pistol'], defenderTraits: [],
  });
  assert.equal(scopeConditionsToTrigger(mixed, 'advanced'), mixed);
  assert.equal(countConditionGroups(scopeConditionsToTrigger(mixed, 'always')), 0);
});

test('perk summary reads as plain English for requirements, trigger, and effects', () => {
  const summary = summarizeCustomPerk({
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    requirements: { stats: { agility: 6 }, skills: { smallGuns: 60 } },
    conditions: { attackModes: ['targeted'], weaponTags: ['ranged'] },
    effects: [{ id: 'e', kind: 'toHit', value: 10 }],
  });
  assert.match(summary, /^Requires Agility 6\+ and Small Guns 60%\./);
  assert.match(summary, /Grants \+10% hit chance/);
  assert.match(summary, /during targeted attacks/);
  assert.equal(describeCustomRuleEffect({ id: 'e', kind: 'maxAP', value: 2 }), '+2 Action Points');
  assert.equal(describeCustomRuleEffect({ id: 'e', kind: 'damageResistance', value: 2, damageType: 'normal' }), '+2% normal damage resistance');
  assert.equal(describeCustomRuleEffect({ id: 'e', kind: 'toHit', value: -5 }), '−5% hit chance');
  assert.match(summarizeCustomPerk({
    minLevel: 4, maxRanks: 1, programmatic: false, effects: [],
  }), /level 4\. Roleplay only/);
  assert.match(summarizeCustomPerk({
    minLevel: 1, maxRanks: 1, programmatic: true, effects: [{ id: 'a', kind: 'armorClass', value: 1 }],
    conditions: { hpBelowPercent: 50, statuses: ['poisoned'], matchMode: 'any' },
  }), /below 50% HP or while affected by poisoned/);
});

test('every quick-start perk template produces a valid saved perk', () => {
  assert.equal(PERK_TEMPLATES.length, 5);
  for (const template of PERK_TEMPLATES) {
    const perk = {
      id: `custom-${template.id}`,
      name: template.name,
      description: template.description,
      category: template.category,
      minLevel: template.minLevel,
      maxRanks: template.maxRanks,
      programmatic: template.programmatic,
      effects: template.effects.map((effect, index) => ({ ...effect, id: `${template.id}-${index}` })),
      ...(template.requirements ? { requirements: template.requirements } : {}),
      ...(template.conditions ? { conditions: template.conditions } : {}),
    };
    assert.equal(validateCustomPerk(perk), true, template.id);
    assert.ok(summarizeCustomPerk(perk).length > 10, template.id);
  }
});
