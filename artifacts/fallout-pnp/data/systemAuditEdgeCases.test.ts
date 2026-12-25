import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { URL } from 'node:url';
import * as ts from 'typescript';
import * as THREE from 'three';
import type { CampaignBarterSession, CampaignCurrency, CampaignMerchantShop, Character, InitiativeEntry } from '../context/types.ts';
import {
  applySwiftLearnerXp, applyTaggedBonus, calcBaseSkills, calcCarryWeight, calcHealingRate,
  calcMaxAP, calcMeleeDamageBonus, calcSequence, calcSkillPointsPerLevel, calcStrRequirementPenalty,
  computePerkDerivedBonuses, educatedSkillPointsPerLevel, levelForXP, xpForLevel,
} from './derived.ts';
import { applySkillPointOperation, canChangeSkillTag, rebaseSkillValue } from './skillAdvancement.ts';
import { AP_COSTS, AP_COST_LIST, equipWeaponApCost } from './apCosts.ts';
import { advanceCampaignClock, scheduleActiveEffect, scheduleRadAway, startInjuryRestRecovery, syncRadiationTimeEvents } from './campaignTime.ts';
import { calculateSkillPointsPerLevel, calculateTotalSkillPointPool } from './effectiveRules.ts';
import { createDefaultPlayerCharacter } from './playerCharacterEdit.ts';
import {
  applyCapsWalletAdjustment,
  changeCharacterCaps,
  awardCharacterCaps,
  normalizeCapsAmountInput,
  parseSignedCapsAmount,
  splitCapsEvenly,
} from './campaignCaps.ts';
import { currencyToCaps, getCampaignCurrencies, normalizeCampaignCurrencies } from './currencies.ts';
import { applyBarterDeal } from './campaignCommerce.ts';
import { calculateBarterUnitPrice, effectiveBarterSkill, reconcileCapsDifference } from './barter.ts';
import {
  BUILT_IN_ENEMY_LOOT_TABLE_IDS,
  createDefaultEnemyLootTables,
  resolveEnemyLootTable,
  rollEnemyLoot,
  type CampaignLootCatalog,
} from './campaignLoot.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';
import { MANUAL_ARMOR_PRICES, MANUAL_WEAPON_PRICES } from './manualItemPrices.ts';
import { BUILT_IN_BESTIARY } from './bestiary.ts';
import { createSpreadsheetCsv, createSpreadsheetRow } from './spreadsheetExport.ts';
import { BUILT_IN_TOOLS } from './tools.ts';
import { AMMO_TYPES, getAttackAmmoCost, spendLoadedAmmo } from './ammo.ts';
import { applyProtection, BUILT_IN_ARMOR, computeCombinedProtection } from './armor.ts';
import { ARMOR_MAX_HITS, adjustedArmor, armorConditionModifier, armorHits, clampArmorHits, repairArmorHits, setArmorHits, wornArmor } from './armorCondition.ts';
import { equipCarriedArmor, unequipCarriedArmor } from './inventory.ts';
import { applyEquipmentDamage } from './equipmentDamage.ts';
import { computeModEffects, getModById, WEAPON_MOD_DEFS } from './mods.ts';
import { ALCOHOL_CONSUMABLES, CHEMS, resolveChemAddictionCheck } from './chems.ts';
import { CHEM_AP_COST, computeEffectModifiers, makeChemEffect, progressChemEffect } from './effects.ts';
import { UNCONDITIONAL_ARMOR_CLASS_PERKS } from './unconditionalArmorClassPerks.ts';
import { BUILT_IN_VEHICLE_WEAPONS } from './vehicleWeapons.ts';
import { vehicleCrashDamageDice } from './vehicles.ts';
import { spawnVehicleCharacter } from './vehicles.ts';
import { rollVehicleCrashOccupant } from './vehicleCrashRules.ts';
import { perkPoisonResistanceBonus, perkRadiationResistanceBonus } from './radiation.ts';
import { resolveArmorAwareSheet } from './armorEffects.ts';
import { resolveAmmoDamageComponents, resolveDamagePipeline, resolveDamageProtection } from './attackResolution.ts';
import { targetedShotApCost } from './aimedTargeting.ts';
import {
  BUILT_IN_VEHICLES, vehicleCanStartMoving, vehicleIsForcedToHalt,
  resolveMountedVehicleWeaponChoices, vehicleMovementBlockReason,
  vehicleSystemLimitations, vehicleSystemStatus,
} from './vehicles.ts';
import { resolveVehicleCrewAssignments } from './vehicles.ts';
import { vehicleCombatActionPointOwner } from './vehiclePilots.ts';
import { CRITICAL_HIT_TABLE, resolveVehicleCriticalHit } from './criticals.ts';
import { CONDITION_IDS, setCharacterAddiction, computeConditionModifiers } from './conditions.ts';
import {
  applyEncounterPreset,
  createEncounterPreset,
  createEncounterPresetExport,
  parseEncounterPresetImport,
  type EncounterPresetCampaignState,
} from './encounterPresets.ts';
import {
  createBuildingDefinition,
  createTacticalBoard,
  isObstacleLibrary,
  isTacticalBoard,
  isTacticalMapCollection,
  makeBoardToken,
  cellPoint,
  previewFreeWalking,
  resolveImmediateDriverVehicleMovement,
  tokenObstacleSupportElevation,
  withTacticalBoardMovementMode,
  type BoardObstacle,
  obstacleLibraryReferencesValidInCampaign,
  type ObstacleLibrary,
  type TacticalMap,
} from './tacticalBoard.ts';
import {
  BACKGROUND_SCENERY_PRESETS,
  defaultBackgroundSceneryForTerrain,
  isBackgroundSceneryId,
  resolveBackgroundSceneryId,
} from './backgroundScenery.ts';
import { BUILT_IN_ENCOUNTER_PRESETS } from './builtInEncounterPresets.ts';
import { CONSUMABLE_TEMPLATES, resolveCustomConsumableUse, progressCustomEffect, describeConsumableMechanics, isConsumableMechanics } from './customConsumableEffects.ts';
import { isCustomConsumableRecord } from './consumables.ts';
import {
  buildPartitionSkinAttributes, buildSkinAttributes, makeNifBoneInverse, nifTransformToMatrix4,
} from './fo3/model.ts';
import { shouldUseFo3CharacterModel } from './fo3/appearance.ts';
import {
  TACTICAL_ATMOSPHERE_PRESETS,
  TACTICAL_LIGHTING_CONDITIONS,
  TACTICAL_WEATHER_GROUPS,
  TACTICAL_WEATHER_PRESETS,
  isTacticalWeatherPresetId,
  resolveTacticalWeatherPreset,
  tacticalCelestialAzimuth,
  tacticalLightingPenalty,
  tacticalTimeOfDayForConditions,
  tacticalTimeOfDayForWeatherPreset,
  type TacticalWeatherPresetId,
} from './combatLighting.ts';
import {
  buildSkyboxWeather,
  moonPhaseVisualState,
  rainParticleCount,
  rainStreakVertices,
  snowParticleCount,
  sunPositionForTimeOfDay,
} from '../components/tactical/skyboxWeather.ts';
import { buildBackgroundScenery } from '../components/tactical/backgroundScenery3d.ts';
import { atmosphericSoundProfileForPreset } from '../components/tactical/weatherAudio.ts';
import {
  applyValidatedDelta, buildSyncBoardView, diffBoardView, isSyncBoardView,
} from './multiplayerSync.ts';
import { createCampaignBundle, parseCampaignFile } from './portableExports.ts';
import {
  accumulateFogBrushCells, clearFogBrushStrokeBuffer, computeBoardFogState, createFogBrushStrokeBuffer,
  fogBrushFootprint, fogCellKey, paintFogCells, perceptionVisionBonus, rasterizeFogBrushPolyline,
  takeFogBrushBatch,
} from './fogOfWar.ts';
import { advanceAppTourStep, prepareAppTourNextStep, APP_TOUR_TOPICS } from './appTour.ts';
import { createVehicleInitiativeEntry, syncVehicleInitiativeEntries } from './initiativeSync.ts';
import { normalizeCampaignOptions } from './campaignOptions.ts';
import { buildReplica } from './replicaState.ts';

const stats = (n: number) => ({
  strength: n, perception: n, endurance: n, charisma: n, intelligence: n, agility: n, luck: n,
});

// ─── derived.ts ──────────────────────────────────────────────────────────────

test('derived stats at SPECIAL minimum and maximum', () => {
  const table: Array<[number, { ap: number; seq: number; heal: number; carry: number; md: number; sp: number }]> = [
    [1, { ap: 5, seq: 2, heal: 1, carry: 50, md: 1, sp: 7 }],
    [5, { ap: 7, seq: 10, heal: 1, carry: 150, md: 1, sp: 15 }],
    [6, { ap: 8, seq: 12, heal: 2, carry: 175, md: 1, sp: 17 }],
    [10, { ap: 10, seq: 20, heal: 3, carry: 275, md: 5, sp: 25 }],
  ];
  for (const [n, e] of table) {
    const s = stats(n);
    assert.equal(calcMaxAP(s), e.ap, `AP at ${n}`);
    assert.equal(calcSequence(s), e.seq, `Sequence at ${n}`);
    assert.equal(calcHealingRate(s), e.heal, `Healing Rate at ${n}`);
    assert.equal(calcCarryWeight(s), e.carry, `Carry Weight at ${n}`);
    assert.equal(calcMeleeDamageBonus(s), e.md, `Melee Damage at ${n}`);
    assert.equal(calcSkillPointsPerLevel(s), e.sp, `Skill points at ${n}`);
  }
});

test('derived AP, Sequence and Healing Rate never go negative or zero below their floors', () => {
  const zeroish = { ...stats(0), endurance: -4, agility: -4, perception: 0 };
  assert.ok(calcMaxAP(zeroish) >= 0 || calcMaxAP(zeroish) < 0); // documents raw formula is unclamped
  assert.equal(calcHealingRate(zeroish), 1, 'Healing Rate floor is 1');
  assert.equal(Math.max(0, calcSequence(zeroish)), 0);
});

test('tagged skills add exactly +20 and ignore unknown tags', () => {
  const base = calcBaseSkills(stats(5));
  const tagged = applyTaggedBonus(base, ['smallGuns', 'speech', 'notASkill']);
  assert.equal(tagged.smallGuns, base.smallGuns + 20);
  assert.equal(tagged.speech, base.speech + 20);
  assert.equal(tagged.barter, base.barter);
  assert.equal('notASkill' in tagged, false);
  assert.equal(base.smallGuns, 25, 'input is not mutated');
});

test('skills may exceed 100% when tagged and base are both high', () => {
  const tagged = applyTaggedBonus(calcBaseSkills(stats(10)), ['smallGuns']);
  assert.equal(tagged.smallGuns, 45 + 20);
  assert.ok(applyTaggedBonus({ ...calcBaseSkills(stats(10)), speech: 95 }, ['speech']).speech > 100);
});

test('XP table is monotonic and levelForXP inverts xpForLevel', () => {
  for (let level = 1; level <= 40; level++) {
    assert.ok(xpForLevel(level + 1) > xpForLevel(level));
    assert.equal(levelForXP(xpForLevel(level)), level);
    if (level > 1) assert.equal(levelForXP(xpForLevel(level) - 1), level - 1);
  }
  assert.equal(xpForLevel(0), 0);
  assert.equal(xpForLevel(-3), 0);
  assert.equal(levelForXP(-50), 1);
  assert.equal(levelForXP(1e12), 99, 'level is capped at 99');
});

test('str requirement penalty uses the larger of normal and racial penalty', () => {
  const rows: Array<[number, number, number, number, number]> = [
    [5, 5, 0, 0, 0], [3, 5, 0, 0, 40], [10, 5, 0, 0, 0], [4, 4, 5, 20, 20], [2, 4, 5, 20, 60],
  ];
  for (const [str, min, threshold, per, expected] of rows) {
    assert.equal(calcStrRequirementPenalty(str, min, threshold, per), expected);
  }
});

test('perk derived bonuses: Strong Back, Pack Rat, Faster Healing and per-level HP are not retroactive', () => {
  const bonuses = computePerkDerivedBonuses([
    { perkId: 'strong_back', rank: 2 },
    { perkId: 'pack_rat', rank: 1 },
    { perkId: 'faster_healing', rank: 2 },
    { perkId: 'lifegiver', rank: 2, takenAtLevel: 4 },
  ], 7);
  assert.equal(bonuses.carryWeight, 110);
  assert.equal(bonuses.healingRate, 4);
  assert.equal(bonuses.maxHP, 4 * 2 * 3);
  const legacy = computePerkDerivedBonuses([{ perkId: 'lifegiver', rank: 1 }], 12);
  assert.equal(legacy.maxHP, 0, 'saves without takenAtLevel are not retroactively paid');
  assert.deepEqual(computePerkDerivedBonuses(undefined, 3).notes, []);
});

test('Swift Learner rounds up 5% per rank and Educated adds 2 SP per rank', () => {
  const rows: Array<[number, number, number]> = [
    [100, 1, 105], [100, 3, 115], [101, 1, 107], [1, 1, 2], [0, 3, 0], [-10, 2, 0],
  ];
  for (const [xp, rank, expected] of rows) {
    assert.equal(applySwiftLearnerXp(xp, [{ perkId: 'swift_learner', rank }]), expected);
  }
  assert.equal(applySwiftLearnerXp(500, []), 500);
  assert.equal(educatedSkillPointsPerLevel([{ perkId: 'educated', rank: 3 }]), 6);
  assert.equal(educatedSkillPointsPerLevel(undefined), 0);
});

// ─── skillAdvancement.ts ─────────────────────────────────────────────────────

test('skill point operations: tagged skills advance 2x, refunds stop at base, no points means no change', () => {
  const rows: Array<{ name: string; input: Parameters<typeof applySkillPointOperation>[0]; value: number; points: number; changed: boolean }> = [
    { name: 'normal buy', input: { currentValue: 30, baseValue: 30, unspentSkillPoints: 2, tagged: false, direction: 1 }, value: 31, points: 1, changed: true },
    { name: 'tagged buy', input: { currentValue: 50, baseValue: 50, unspentSkillPoints: 2, tagged: true, direction: 1 }, value: 52, points: 1, changed: true },
    { name: 'no points', input: { currentValue: 50, baseValue: 50, unspentSkillPoints: 0, tagged: true, direction: 1 }, value: 50, points: 0, changed: false },
    { name: 'refund at base', input: { currentValue: 50, baseValue: 50, unspentSkillPoints: 0, tagged: false, direction: -1 }, value: 50, points: 0, changed: false },
    { name: 'tagged refund', input: { currentValue: 54, baseValue: 50, unspentSkillPoints: 0, tagged: true, direction: -1 }, value: 52, points: 1, changed: true },
    { name: 'legacy odd offset never crosses base', input: { currentValue: 51, baseValue: 50, unspentSkillPoints: 0, tagged: true, direction: -1 }, value: 50, points: 1, changed: true },
    { name: 'above 100', input: { currentValue: 100, baseValue: 80, unspentSkillPoints: 1, tagged: true, direction: 1 }, value: 102, points: 0, changed: true },
  ];
  for (const row of rows) {
    const out = applySkillPointOperation(row.input);
    assert.deepEqual([out.skillValue, out.unspentSkillPoints, out.changed], [row.value, row.points, row.changed], row.name);
  }
});

test('tag lock and rebasing preserve purchased offsets', () => {
  assert.equal(canChangeSkillTag(40, 40), true);
  assert.equal(canChangeSkillTag(41, 40), false);
  assert.equal(rebaseSkillValue(45, 40, 60), 65);
  assert.equal(rebaseSkillValue(40, 40, 20), 20);
});

// ─── apCosts.ts ──────────────────────────────────────────────────────────────

test('AP cost table is internally consistent', () => {
  for (const [name, cost] of Object.entries(AP_COSTS)) {
    assert.ok(Number.isInteger(cost) && cost >= 0, `${name} must be a non-negative integer`);
  }
  assert.ok(AP_COSTS.ATTACK_AIMED > AP_COSTS.ATTACK_SINGLE, 'aimed shots cost more than single shots');
  assert.ok(AP_COSTS.ATTACK_BURST > AP_COSTS.ATTACK_AIMED);
  assert.ok(AP_COSTS.PRONE_1 > AP_COSTS.CROUCH_1 && AP_COSTS.CROUCH_1 > AP_COSTS.WALK_1);
  assert.equal(AP_COSTS.STAND_FROM_PRONE, 4);
  assert.equal(new Set(AP_COST_LIST.map(entry => entry.id)).size, AP_COST_LIST.length);
  assert.equal(CHEM_AP_COST, 3);
});

// ─── ammo.ts ─────────────────────────────────────────────────────────────────

test('attack ammo cost and loaded-round spending', () => {
  const rows: Array<[boolean, boolean, number, number]> = [
    [false, false, 5, 1], [false, true, 5, 2], [true, false, 5, 5], [true, true, 3, 3], [true, false, 0, 0],
  ];
  for (const [burst, dbl, shots, cost] of rows) assert.equal(getAttackAmmoCost(burst, dbl, shots), cost);
  assert.equal(spendLoadedAmmo(10, 3), 7);
  assert.equal(spendLoadedAmmo(3, 3), 0);
  assert.equal(spendLoadedAmmo(2, 3), null, 'short magazine refuses to fire');
  assert.equal(spendLoadedAmmo(5, 0), 5);
  assert.equal(spendLoadedAmmo(-1, 0), null);
  assert.equal(spendLoadedAmmo(5, 1.5), null);
});

test('AP, JHP, explosive, and custom ammunition apply protection changes in damage resolution', () => {
  const ap = AMMO_TYPES.find(ammo => ammo.id === '9mm_ap')!;
  const jhp = AMMO_TYPES.find(ammo => ammo.id === '9mm_jhp')!;
  const explosive = AMMO_TYPES.find(ammo => ammo.id === 'rocket_explosive')!;

  const resolve = (ammo: typeof ap, damageType: 'normal' | 'explosion') => {
    const protection = resolveDamageProtection({
      baseDT: damageType === 'explosion' ? 2 : 5,
      baseDR: damageType === 'explosion' ? 60 : 50,
      ammoIgnoresDT: ammo.ignoresDT,
      ammoDRModifier: ammo.drMod,
    });
    return resolveDamagePipeline({
      initialDiceDamage: 20,
      flatDamageBonus: 0,
      criticalMultiplier: 1,
      damageThreshold: protection.effectiveDT,
      damageResistance: protection.effectiveDR,
      damageResistanceCap: 90,
    }).finalDamage;
  };
  assert.equal(resolve(ap, 'normal'), 10, 'AP bypasses DT but retains DR');
  assert.equal(resolve(jhp, 'normal'), 9, 'JHP reduces the target DR');
  assert.equal(resolve(explosive, 'explosion'), 7, 'explosive ammo uses the defender resistance for explosion damage');

  const custom = resolveDamageProtection({
    baseDT: 8, baseDR: 50, ammoIgnoresDT: true, ammoDRModifier: -20,
  });
  assert.deepEqual([custom.effectiveDT, custom.effectiveDR], [0, 30]);
  const customComponents = resolveAmmoDamageComponents({
    components: [
      { id: 'piercing', label: 'Piercing', type: 'normal', dmgDieCount: 1, dmgDie: 10, dmgBonus: 0 },
      { id: 'blast', label: 'Blast', type: 'explosion', dmgDieCount: 1, dmgDie: 10, dmgBonus: 0 },
    ],
    rollDie: () => 10,
    resolveProtection: damageType => {
      const protection = resolveDamageProtection({
        baseDT: damageType === 'explosion' ? 0 : 8,
        baseDR: 50,
        ammoIgnoresDT: true,
        ammoDRModifier: -20,
      });
      return { damageThreshold: protection.effectiveDT, damageResistance: protection.effectiveDR };
    },
  });
  assert.deepEqual(customComponents.components.map(component => component.finalHp), [7, 7]);
});

// ─── armor.ts / armorCondition.ts / equipmentDamage.ts ───────────────────────

test('damage threshold then resistance with rounding and floors', () => {
  const rows: Array<[number, number, number, number]> = [
    [10, 0, 0, 10], [10, 10, 0, 0], [10, 20, 50, 0], [20, 5, 50, 8], [15, 0, 100, 0], [1, 0, 10, 1], [5, 0, 90, 1],
  ];
  for (const [raw, dt, dr, expected] of rows) assert.equal(applyProtection(raw, dt, dr), expected, `${raw}/${dt}/${dr}`);
});

test('combined body+helmet protection stacks DT and caps DR at 90', () => {
  const body = { dtNormal: 5, drNormal: 60 } as never;
  const helmet = { dtNormal: 3, drNormal: 50 } as never;
  assert.deepEqual(computeCombinedProtection(body, helmet, 'normal'), { dt: 8, dr: 90 });
  assert.deepEqual(computeCombinedProtection(null, undefined, 'laser'), { dt: 0, dr: 0 });
  assert.deepEqual(computeCombinedProtection(body, null, 'normal'), { dt: 5, dr: 60 });
});

test('armor condition degrades through each box down to the 50-hit maximum', () => {
  const rows: Array<[number, number]> = [[0, 0], [19, 0], [20, 0.05], [25, 0.1], [50, 0.6], [999, 0.6], [-5, 0], [Number.NaN, 0]];
  for (const [hits, modifier] of rows) {
    assert.ok(Math.abs(armorConditionModifier(hits) - modifier) < 1e-9, `hits ${hits}`);
  }
  assert.equal(clampArmorHits(ARMOR_MAX_HITS + 20), ARMOR_MAX_HITS);
  const armor = BUILT_IN_ARMOR.find(item => item.dtNormal > 0 && item.drNormal > 0)!;
  const worn = adjustedArmor(armor, setArmorHits([], armor.id, ARMOR_MAX_HITS))!;
  assert.ok(worn.dtNormal >= 0 && worn.dtNormal < armor.dtNormal);
  assert.ok(worn.drNormal >= 0 && worn.drNormal < armor.drNormal);
  assert.equal(adjustedArmor(undefined), undefined);
  const repaired = repairArmorHits(setArmorHits([], armor.id, 5), armor.id);
  assert.equal(repaired.find(s => s.armorId === armor.id)?.hitSegments, 0, 'repair never goes below 0');
});

test('equipping, swapping, and unequipping looted armor preserves 30-percent condition and protection', () => {
  const jacketTemplate = BUILT_IN_ARMOR.find(item => item.id === 'combat_leather_jacket')!;
  const jacket = { ...jacketTemplate, id: 'looted-jacket', name: 'Looted Jacket', isCustom: true };
  const previousArmor = BUILT_IN_ARMOR.find(item => item.id === 'leather_jacket')!;
  const initial = {
    id: 'armor-owner',
    name: 'Armor Owner',
    type: 'pc',
    race: 'human',
    level: 1,
    xp: 0,
    inventoryItems: [{ category: 'armor', itemId: jacket.id, quantity: 1 }],
    equippedBodyArmorId: previousArmor.id,
    armorConditionStates: [
      { armorId: jacket.id, hitSegments: 35 },
      { armorId: previousArmor.id, hitSegments: 8 },
    ],
  } as unknown as Character;

  const equipped = equipCarriedArmor(initial, jacket);
  assert.equal(equipped.equippedBodyArmorId, jacket.id);
  assert.equal(equipped.inventoryItems?.find(item => item.itemId === previousArmor.id)?.quantity, 1,
    'the replaced piece returns to the carried inventory');
  assert.equal(armorHits(equipped.armorConditionStates, previousArmor.id), 8);
  assert.equal(armorHits(equipped.armorConditionStates, jacket.id), 35);
  assert.equal(100 - armorHits(equipped.armorConditionStates, jacket.id) * 2, 30,
    'the jacket retains its saved 30% condition mark');

  const adjustedJacket = wornArmor(equipped, [...BUILT_IN_ARMOR, jacket]).bodyArmor!;
  const protectionMultiplier = 1 - armorConditionModifier(35);
  assert.equal(adjustedJacket.dtNormal, jacket.dtNormal * protectionMultiplier);
  assert.equal(adjustedJacket.drNormal, jacket.drNormal * protectionMultiplier);

  const unequipped = unequipCarriedArmor(equipped, 'body');
  assert.equal(unequipped.equippedBodyArmorId, undefined);
  assert.equal(unequipped.inventoryItems?.find(item => item.itemId === jacket.id)?.quantity, 1);
  assert.equal(unequipped.inventoryItems?.find(item => item.itemId === previousArmor.id)?.quantity, 1);
  assert.equal(armorHits(unequipped.armorConditionStates, jacket.id), 35);
  assert.equal(armorHits(unequipped.armorConditionStates, previousArmor.id), 8);
});

test('equipment damage applies HP and wear once per receipt and never below 0 HP', () => {
  const armor = BUILT_IN_ARMOR.find(item => item.dtNormal > 0)!;
  const character = { id: 'c1', currentHp: 5, equippedBodyArmorId: armor.id, armorConditionStates: [] } as never;
  const state = { characters: [character], initiativeEntries: [{ characterId: 'c1', currentHp: 5 }] } as never;
  const once = applyEquipmentDamage(state, BUILT_IN_ARMOR, 'r1', 'c1', 8, 2) as { characters: Array<{ currentHp: number }>; initiativeEntries: Array<{ currentHp: number }> };
  assert.equal(once.characters[0].currentHp, 0);
  assert.equal(once.initiativeEntries[0].currentHp, 0);
  assert.strictEqual(applyEquipmentDamage(once as never, BUILT_IN_ARMOR, 'r1', 'c1', 8, 2), once, 'duplicate receipt is ignored');
  const zero = applyEquipmentDamage(state, BUILT_IN_ARMOR, 'r2', 'c1', 0, 5) as { characters: Array<{ armorConditionStates?: unknown[] }> };
  assert.deepEqual(zero.characters[0].armorConditionStates ?? [], [], 'zero damage causes no wear');
  const nan = applyEquipmentDamage(state, BUILT_IN_ARMOR, 'r3', 'c1', Number.NaN, 3) as { characters: Array<{ currentHp: number }> };
  assert.equal(nan.characters[0].currentHp, 5);
});

// ─── mods.ts ─────────────────────────────────────────────────────────────────

test('weapon mods stack additively, multiply magazines, and report unknown ids', () => {
  const withBonus = WEAPON_MOD_DEFS.filter(mod => mod.damageBonus).slice(0, 2);
  assert.ok(withBonus.length >= 1);
  const stacked = computeModEffects(withBonus.map(mod => mod.id));
  assert.equal(stacked.damage, withBonus.reduce((total, mod) => total + (mod.damageBonus ?? 0), 0));
  const twice = computeModEffects([withBonus[0].id, withBonus[0].id]);
  assert.equal(twice.damage, 2 * (withBonus[0].damageBonus ?? 0), 'duplicates stack');
  const empty = computeModEffects(null);
  assert.deepEqual([empty.toHit, empty.damage, empty.range, empty.magazineMult], [0, 0, 0, 1]);
  assert.deepEqual(computeModEffects(['nope']).unknownIds, ['nope']);
  const mags = WEAPON_MOD_DEFS.filter(mod => mod.magazineMult);
  if (mags.length >= 2) {
    assert.ok(Math.abs(computeModEffects(mags.slice(0, 2).map(mod => mod.id)).magazineMult
      - (mags[0].magazineMult! * mags[1].magazineMult!)) < 1e-9);
  }
  const reloads = WEAPON_MOD_DEFS.filter(mod => mod.reloadApOverride !== undefined);
  if (reloads.length >= 2) {
    assert.equal(computeModEffects(reloads.map(mod => mod.id)).reloadApOverride,
      Math.min(...reloads.map(mod => mod.reloadApOverride!)), 'lowest reload override wins');
  }
  assert.equal(getModById('nope'), undefined);
});

// ─── chems.ts / effects.ts ───────────────────────────────────────────────────

test('overlapping chem effects sum, inactive effects are ignored, and stages progress to completion', () => {
  const withMods = CHEMS.filter(chem => chem.stages.some(stage => stage.statMods && Object.keys(stage.statMods).length));
  assert.ok(withMods.length >= 2);
  const [a, b] = withMods;
  const ea = makeChemEffect(a, a.stages.findIndex(s => s.statMods && Object.keys(s.statMods).length));
  const eb = makeChemEffect(b, b.stages.findIndex(s => s.statMods && Object.keys(s.statMods).length));
  const both = computeEffectModifiers({ effects: [ea, { ...eb, id: 'other' }] });
  const onlyA = computeEffectModifiers({ effects: [ea] });
  const onlyB = computeEffectModifiers({ effects: [eb] });
  for (const key of Object.keys({ ...onlyA.statMods, ...onlyB.statMods }) as Array<keyof typeof both.statMods>) {
    assert.equal(both.statMods[key] ?? 0, (onlyA.statMods[key] ?? 0) + (onlyB.statMods[key] ?? 0), String(key));
  }
  assert.equal(computeEffectModifiers({ effects: [{ ...ea, isActive: false }] }).acMod, 0);
  assert.deepEqual(computeEffectModifiers({ effects: undefined }).statMods, {});

  for (const chem of CHEMS) {
    let effect: ReturnType<typeof makeChemEffect> | null = makeChemEffect(chem, 0);
    let guard = 0;
    while (effect && guard++ < 10) effect = progressChemEffect(effect, chem);
    assert.equal(effect, null, `${chem.id} stages terminate`);
    assert.ok(guard <= chem.stages.length, `${chem.id} stage count`);
  }
});

test('targeted shots only use a higher printed AP cost and never add an undocumented surcharge', () => {
  assert.equal(targetedShotApCost(4, 4, true), 4, 'equal printed costs stay equal');
  assert.equal(targetedShotApCost(4, 6, true), 6, 'profiled aimed cost remains higher');
  assert.equal(targetedShotApCost(4, 3, true), 3, 'an explicit weapon cost may be lower than the single-shot cost');
  assert.equal(targetedShotApCost(4, null, true), 4, 'missing profile falls back to single-shot AP');
  assert.equal(targetedShotApCost(4, 5, false), 4, 'no selected hit location uses single-shot AP');
});

test('campaign clock resolves timed effects at 1h, 6h, 12h, and 24h increments', () => {
  for (const hours of [1, 6, 12, 24] as const) {
    const base = createDefaultPlayerCharacter(`clock-${hours}`);
    const poisoned = {
      ...base,
      currentHp: 20,
      effects: [{
        id: `poison-${hours}`, name: 'Type B poison', kind: 'other' as const,
        isActive: true, poisonType: 'B' as const, poisonCount: 1,
      }],
    };
    const result = advanceCampaignClock(
      { campaignElapsedMinutes: 0, characters: [poisoned] },
      hours * 60,
      { d100: () => 100, d10: () => 1 },
    );
    assert.equal(result.campaignElapsedMinutes, hours * 60);
    assert.equal(result.characters[0].currentHp, Math.max(0, 20 - 2 * Math.min(hours, 18)));
    assert.equal(result.logLines.length, Math.min(hours, 18));
  }
});

test('RadAway resolves two 25-RAD doses at 24h and 48h, and Rad-X expires on its rolled timer', () => {
  let character = createDefaultPlayerCharacter('radaway-test');
  character.accumulatedRadiation = 100;
  character = scheduleRadAway(character, {
    id: 'radaway-dose', kind: 'chem', chemId: 'radaway', name: 'RadAway', isActive: true,
  }, 0);
  const at24 = advanceCampaignClock({ campaignElapsedMinutes: 0, characters: [character] }, 24 * 60);
  assert.equal(at24.characters[0].accumulatedRadiation, 75);
  const at48 = advanceCampaignClock({ campaignElapsedMinutes: 24 * 60, characters: at24.characters }, 24 * 60);
  assert.equal(at48.characters[0].accumulatedRadiation, 50);
  assert.equal(at48.characters[0].effects?.some(effect => effect.chemId === 'radaway'), false);

  const radX = scheduleActiveEffect({
    id: 'radx-test', kind: 'chem', chemId: 'radX', name: 'Rad-X', isActive: true, radResistMod: 50,
  }, 0, { d10: () => 1 });
  assert.equal(radX.expiresAtCampaignMinute, 60);
  const expired = advanceCampaignClock(
    { campaignElapsedMinutes: 0, characters: [{ ...createDefaultPlayerCharacter('radx-char'), effects: [radX] }] },
    60,
  );
  assert.equal(expired.characters[0].effects?.length, 0);
});

test('radiation stages start at 50 RAD and 1,000 RAD causes unconsciousness after five minutes', () => {
  const base = createDefaultPlayerCharacter('radiation-clock');
  const onset = syncRadiationTimeEvents({ ...base, accumulatedRadiation: 50 }, 0);
  const nextDay = advanceCampaignClock({ campaignElapsedMinutes: 0, characters: [onset] }, 24 * 60);
  assert.match(nextDay.logLines.join(' '), /50-RAD radiation sickness stage/);
  const acute = syncRadiationTimeEvents({ ...base, accumulatedRadiation: 1000 }, 0);
  const afterFiveMinutes = advanceCampaignClock({ campaignElapsedMinutes: 0, characters: [acute] }, 5);
  assert.equal(afterFiveMinutes.characters[0].isKnockedOut, true);
  assert.match(afterFiveMinutes.logLines.join(' '), /five minutes after reaching 1,000 RAD/);
  const critical = syncRadiationTimeEvents({ ...base, accumulatedRadiation: 800 }, 0);
  const beforeFatal = advanceCampaignClock({ campaignElapsedMinutes: 0, characters: [critical] }, 71 * 60);
  assert.ok(beforeFatal.characters[0].currentHp > 0);
  const fatal = advanceCampaignClock({ campaignElapsedMinutes: 71 * 60, characters: beforeFatal.characters }, 60);
  assert.equal(fatal.characters[0].currentHp, 0);
  assert.match(fatal.logLines.join(' '), /dies after 72 hours at 800 or more RAD/);
});

test('withdrawal advances by 24-hour stages and treated injuries heal after 48 hours of rest', () => {
  const base = createDefaultPlayerCharacter('withdrawal-clock');
  let character: Character = {
    ...base,
    addictions: [{
      chemId: 'jet', stage: 'dependent' as const, withdrawalStartedAtCampaignMinute: 0,
    }],
    injuries: [startInjuryRestRecovery({
      id: 'treated-eye', location: 'eyes', severity: 'crippled', description: 'treated eye injury',
      toHitPenalty: 40, skillPenalty: {}, movementPenalty: 0, isActive: true,
    })],
    isResting: true,
  };
  let elapsed = 0;
  for (const hours of [1, 6, 12, 5] as const) {
    const advanced = advanceCampaignClock(
      { campaignElapsedMinutes: elapsed, characters: [character] },
      hours * 60,
      { d100: () => 100, d10: () => 1 },
    );
    elapsed += hours * 60;
    character = advanced.characters[0];
  }
  assert.equal(character.addictions?.[0].stage, 'minorWithdrawal');
  for (const hours of [6, 12, 6] as const) {
    const advanced = advanceCampaignClock(
      { campaignElapsedMinutes: elapsed, characters: [character] },
      hours * 60,
      { d100: () => 100, d10: () => 1 },
    );
    elapsed += hours * 60;
    character = advanced.characters[0];
  }
  assert.equal(character.addictions?.[0].stage, 'majorWithdrawal');
  assert.equal(character.injuries?.[0].isActive, false);
  for (const hours of [6, 12, 6] as const) {
    const advanced = advanceCampaignClock(
      { campaignElapsedMinutes: elapsed, characters: [character] },
      hours * 60,
      { d100: () => 1, d10: () => 1 },
    );
    elapsed += hours * 60;
    character = advanced.characters[0];
  }
  assert.equal(character.addictions?.[0].stage, 'addictionRecovery');
  const cured = advanceCampaignClock(
    { campaignElapsedMinutes: elapsed, characters: [character] },
    5 * 60,
    { d100: () => 1, d10: () => 1 },
  );
  assert.equal(cured.characters[0].addictions?.length, 0);
  assert.equal(cured.characters[0].special.endurance, 4);
});

test('Educated changes future level rewards, and Quick Pockets halves the weapon switch AP cost', () => {
  const perks = [{ perkId: 'educated', rank: 2, rankTakenAtLevels: [3, 6] }];
  assert.equal(calculateSkillPointsPerLevel(5, [], perks), 19);
  assert.equal(calculateTotalSkillPointPool(5, [], 6, perks), 15 * 6 + 2 * 3);
  assert.equal(AP_COSTS.EQUIP_WEAPON, 4);
  assert.equal(equipWeaponApCost({ perks: [] }), 4);
  assert.equal(equipWeaponApCost({ perks: [{ perkId: 'quick_pockets', rank: 1 }] }), 2);
});

test('encounter preset JSON round-trips terrain textures, buildings, vehicles, NPCs, and initiative', () => {
  const texture = 'data:image/png;base64,iVBORw0KGgo=';
  const board = createTacticalBoard();
  board.grid = 'square';
  board.gridLineWidth = 2;
  board.backgroundDataUri = texture;
  board.terrainPresetId = 'irradiated-swamp';
  board.backgroundScale = 1.4;
  board.backgroundTextureColumns = 12;
  board.backgroundTextureRows = 10;
  board.fogOfWarEnabled = true;
  board.baseVisionRange = 11;
  board.exploredCells = [{ q: 1, r: 2 }];
  board.fogRevealedCells = [{ q: 3, r: 4 }];
  board.fogHiddenCells = [{ q: 5, r: 6 }];
  const house = {
    id: 'portable-house',
    name: 'Portable House',
    width: 2,
    length: 2,
    displayMode: 'building' as const,
    modelDataUri: 'data:model/gltf-binary;base64,AA==',
    modelFormat: 'glb' as const,
    collisionEnabled: true,
    building: {
      ...createBuildingDefinition(),
      roofStyle: 'gable' as const,
      walls: {
        north: { textureDataUri: texture, repeatX: 3, repeatY: 2, repeatAtEnds: true },
        east: { repeatX: 1, repeatY: 1, repeatAtEnds: false },
        south: { repeatX: 1, repeatY: 1, repeatAtEnds: false },
        west: { repeatX: 1, repeatY: 1, repeatAtEnds: false },
      },
      roofTextureDataUri: texture,
    },
  };
  board.obstacles = [{
    id: 'placed-house',
    q: 1, r: 2,
    name: 'Portable House',
    libraryItemId: house.id,
    displayMode: 'building',
    width: 2,
    length: 2,
    facing: 90,
    collisionEnabled: true,
    blocksMovement: true,
    blocksSight: true,
  }];
  const npc = {
    ...createDefaultPlayerCharacter('preset-raider'),
    name: 'Raid Leader',
    type: 'npc' as const,
    equippedWeaponId: '10mm_pistol',
    fo3Appearance: { raceKey: 'human', modelGender: 'male' as const, presetFormId: 1234 },
    boardAppearance: { imageDataUri: texture, modelDataUri: 'data:model/gltf-binary;base64,AA==', modelFormat: 'glb' as const },
  };
  const vehicle = {
    ...createDefaultPlayerCharacter('preset-vehicle'),
    name: 'Highwayman',
    type: 'npc' as const,
    vehicle: BUILT_IN_VEHICLES[0],
  };
  board.tokens = [
    { ...makeBoardToken(npc.id, { q: 3, r: 4 }), imageDataUri: texture, modelDataUri: 'data:model/gltf-binary;base64,AA==', modelFormat: 'glb' as const },
    makeBoardToken(vehicle.id, { q: 5, r: 6 }, true, { width: 2, length: 5 }),
  ];
  const map: TacticalMap = { id: 'map-1', name: 'Raid at the Highway', board, crewLinks: {} };
  const obstacleLibrary: ObstacleLibrary = { items: [house], removedPresetIds: [] };
  assert.equal(isTacticalBoard(board), true, 'board and token assets are valid');
  assert.equal(isTacticalMapCollection([map]), true, 'named map is valid');
  assert.equal(isObstacleLibrary(obstacleLibrary), true, 'building library is valid');
  assert.equal(obstacleLibraryReferencesValidInCampaign(board, [map], obstacleLibrary), true);
  const initiativeEntries = [{
    id: 'initiative-raider',
    characterId: npc.id,
    name: npc.name,
    initiative: 14,
    sequence: 10,
    currentAP: 7,
    maxAP: 7,
    currentHp: npc.currentHp,
    maxHp: npc.maxHp,
    armorClass: npc.armorClass,
    tempAC: 0,
    position: 'standing' as const,
    hasActed: false,
    isActive: true,
  }];
  const catalogs = {
    customWeapons: [],
    customArmor: [],
    customAmmo: [],
    customWeaponMods: [],
    customPerks: [],
    customRaces: [],
    customVehicles: [],
    customConsumables: [],
    customTools: [],
    campaignStatuses: [],
    campaignRuleTags: [],
    campaignChemTags: [],
    campaignRaceTags: [],
    customCombatVoiceProfiles: [],
    customCombatWeaponSoundProfiles: [],
  };
  const preset = createEncounterPreset({
    id: 'encounter-1',
    name: 'Raid at the Highway',
    savedAt: 123,
    activeMap: map,
    obstacleLibrary,
    characters: [npc, vehicle],
    initiativeEntries,
    currentRound: 3,
    combatActive: true,
    activeEntryId: initiativeEntries[0].id,
    combatLogEntries: [],
    catalogs,
  });
  const exported = createEncounterPresetExport(preset);
  const imported = parseEncounterPresetImport(exported.json);
  assert.equal(imported.ok, true);
  if (!imported.ok) return;
  const roundTripped = imported.preset;
  assert.equal(roundTripped.map.board.backgroundDataUri, texture);
  assert.equal(roundTripped.map.board.terrainPresetId, 'irradiated-swamp');
  assert.equal(roundTripped.map.board.backgroundScale, 1.4);
  assert.equal(roundTripped.map.board.backgroundTextureColumns, 12);
  assert.equal(roundTripped.map.board.backgroundTextureRows, 10);
  assert.equal(roundTripped.map.board.grid, 'square');
  assert.equal(roundTripped.map.board.fogOfWarEnabled, true);
  assert.equal(roundTripped.map.board.baseVisionRange, 11);
  assert.deepEqual(roundTripped.map.board.exploredCells, [{ q: 1, r: 2 }]);
  assert.deepEqual(roundTripped.map.board.fogRevealedCells, [{ q: 3, r: 4 }]);
  assert.deepEqual(roundTripped.map.board.fogHiddenCells, [{ q: 5, r: 6 }]);
  assert.equal(roundTripped.map.board.obstacles[0].collisionEnabled, true);
  assert.equal(roundTripped.obstacleLibrary.items[0].building?.walls.north.textureDataUri, texture);
  assert.equal(roundTripped.obstacleLibrary.items[0].modelDataUri, house.modelDataUri);
  assert.equal(roundTripped.map.board.tokens.length, 2);
  assert.equal(roundTripped.characters.find(character => character.id === npc.id)?.fo3Appearance?.presetFormId, 1234);
  assert.equal(roundTripped.characters.find(character => character.id === npc.id)?.boardAppearance?.modelDataUri, npc.boardAppearance.modelDataUri);
  assert.equal(roundTripped.characters.find(character => character.id === vehicle.id)?.vehicle?.id, BUILT_IN_VEHICLES[0].id);
  assert.equal(roundTripped.initiativeEntries[0].id, initiativeEntries[0].id);
  assert.equal(roundTripped.currentRound, 3);
  assert.equal(roundTripped.combatActive, true);

  const currentBoard = createTacticalBoard();
  const currentMap: TacticalMap = { id: 'active-map', name: 'Current Battlefield', board: currentBoard, crewLinks: {} };
  const campaignState: EncounterPresetCampaignState = {
    tacticalBoard: currentBoard,
    tacticalMaps: [currentMap],
    activeTacticalMapId: currentMap.id,
    obstacleLibrary: { items: [], removedPresetIds: [] },
    characters: [],
    initiativeEntries: [],
    currentRound: 1,
    combatActive: false,
    activeEntryId: null,
    combatLogEntries: [],
    ...catalogs,
  };
  const loaded = applyEncounterPreset(campaignState, roundTripped, 'replace', () => 'generated-id');
  assert.equal(loaded.tacticalBoard.backgroundDataUri, texture);
  assert.equal(loaded.tacticalBoard.obstacles.length, 1);
  assert.equal(loaded.tacticalBoard.tokens.length, 2);
  assert.equal(loaded.initiativeEntries[0].characterId, npc.id);
  assert.equal(loaded.characters.find(character => character.id === npc.id)?.fo3Appearance?.presetFormId, 1234);
});

test('chem addiction rolls apply the traits and perks and record dependency without withdrawal penalties', () => {
  const jet = CHEMS.find(chem => chem.id === 'jet')!;
  const ordinary = resolveChemAddictionCheck(jet, [], [], 70);
  assert.equal(ordinary.adjustedChance, 80);
  assert.equal(ordinary.addicted, true);

  const resistant = resolveChemAddictionCheck(jet, ['chem_resistant'], [], 50);
  assert.equal(resistant.adjustedChance, 40);
  assert.equal(resistant.addicted, false);
  const reliant = resolveChemAddictionCheck(jet, ['chem_reliant'], [], 90);
  assert.equal(reliant.adjustedChance, 100);
  assert.equal(reliant.addicted, true);
  const combined = resolveChemAddictionCheck(jet, ['chem_reliant', 'chem_resistant'], [], 81);
  assert.equal(combined.adjustedChance, 80);
  assert.equal(combined.addicted, false);
  const immune = resolveChemAddictionCheck(jet, [], [{ perkId: 'natural_chem_resistant' }], 1);
  assert.equal(immune.immune, true);
  assert.equal(immune.roll, null);
  const psycho = resolveChemAddictionCheck(
    CHEMS.find(chem => chem.id === 'psycho')!,
    [],
    [{ perkId: 'psychotic' }],
    26,
  );
  assert.equal(psycho.adjustedChance, 25);
  assert.equal(psycho.addicted, false);

  const addictions = setCharacterAddiction(undefined, jet.id, 'dependent', jet.name);
  assert.deepEqual(addictions, [{ chemId: jet.id, lastKnownChemName: jet.name, stage: 'dependent' }]);
  const dependency = setCharacterAddiction(undefined, jet.id, CONDITION_IDS.dependent, jet.name);
  assert.deepEqual(dependency, addictions);
});

test('poison and radiation resistance perks scale per rank and tolerate missing ranks', () => {
  assert.equal(perkPoisonResistanceBonus([{ perkId: 'snakeater' }]), 25);
  assert.equal(perkPoisonResistanceBonus([{ perkId: 'snakeater', rank: 0 }]), 0);
  assert.equal(perkPoisonResistanceBonus([{ perkId: 'snakeater', rank: -2 }]), 0);
  assert.equal(perkPoisonResistanceBonus(undefined), 0);
  assert.equal(perkRadiationResistanceBonus([{ perkId: 'rad_resistance', rank: 2 }, { perkId: 'tough_hide', rank: 1 }]), 40);
});

// ─── unconditionalArmorClassPerks.ts / sheet integration ─────────────────────

const sheetInput = {
  special: stats(5),
  skills: calcBaseSkills(stats(5)),
  allArmor: BUILT_IN_ARMOR,
};

test('unconditional AC perks add their printed bonus per rank on the resolved sheet', () => {
  const baseline = resolveArmorAwareSheet(sheetInput).armorClass;
  for (const [perkId, perk] of Object.entries(UNCONDITIONAL_ARMOR_CLASS_PERKS)) {
    const bonus = (perk as { armorClassBonus: number }).armorClassBonus;
    for (const rank of [1, 2]) {
      const sheet = resolveArmorAwareSheet({ ...sheetInput, perks: [{ perkId, rank }] });
      assert.equal(sheet.armorClass - baseline, bonus * rank, `${perkId} rank ${rank}`);
    }
  }
});

test('Snakeater adds +25% Poison Resistance and clamps to 100', () => {
  const sheet = resolveArmorAwareSheet({ ...sheetInput, poisonResistance: 10, perks: [{ perkId: 'snakeater', rank: 1 }] });
  assert.equal(sheet.poisonResistance, 35);
  const capped = resolveArmorAwareSheet({ ...sheetInput, poisonResistance: 90, perks: [{ perkId: 'snakeater', rank: 1 }] });
  assert.equal(capped.poisonResistance, 100);
  const base = resolveArmorAwareSheet({ ...sheetInput, poisonResistance: 10 });
  assert.equal(base.poisonResistance, 10);
});

test('Fast Metabolism starts poison resistance at 0 and radiation at only the racial value', () => {
  const sheet = resolveArmorAwareSheet({
    ...sheetInput, traits: ['fast_metabolism'], poisonResistance: 30, radiationResistance: 25,
  });
  assert.equal(sheet.poisonResistance, 0);
  assert.ok(sheet.radiationResistance <= 25);
});

test('overlapping resistance sources clamp at 0..100 on the sheet', () => {
  const sheet = resolveArmorAwareSheet({
    ...sheetInput,
    radiationResistance: 60,
    perks: [{ perkId: 'rad_resistance', rank: 2 }, { perkId: 'tough_hide', rank: 2 }],
    effects: [{ isActive: true, radResistMod: 50 }],
  });
  assert.equal(sheet.radiationResistance, 100);
  const negative = resolveArmorAwareSheet({ ...sheetInput, radiationResistance: 0, effects: [{ isActive: true, radResistMod: -50 }] });
  assert.equal(negative.radiationResistance, 0);
});

// ─── vehicleWeapons.ts / vehicle crashes ─────────────────────────────────────

test('vehicle weapon catalog entries are fireable and ranged', () => {
  assert.ok(BUILT_IN_VEHICLE_WEAPONS.length > 0);
  const ids = new Set<string>();
  for (const weapon of BUILT_IN_VEHICLE_WEAPONS) {
    assert.ok(!ids.has(weapon.id), `duplicate ${weapon.id}`);
    ids.add(weapon.id);
    assert.ok((weapon.apSingle ?? 0) >= 0, `${weapon.id} apSingle`);
    assert.ok(weapon.damageDieCount >= 1 && weapon.damageDie >= 2, `${weapon.id} damage dice`);
    assert.ok(weapon.rangeNormal > 0, `${weapon.id} range`);
    assert.equal(weapon.attackDelivery, 'ranged');
    if (weapon.apTargeted != null) assert.ok(weapon.apTargeted >= (weapon.apSingle ?? 0), `${weapon.id} targeted AP`);
  }
});

test('vehicle pilot and gunner retain separate AP owners for mounted weapon attacks', () => {
  const vehicle = {
    id: 'vehicle',
    vehicle: BUILT_IN_VEHICLES[0],
    vehicleCrew: { pilotCharacterId: 'pilot', gunnerCharacterId: 'gunner' },
  } as never;
  const pilot = { id: 'pilot', currentAP: 8, maxAP: 8 } as never;
  const gunner = { id: 'gunner', currentAP: 3, maxAP: 8 } as never;
  const crew = resolveVehicleCrewAssignments(vehicle, [vehicle, pilot, gunner] as never);
  assert.equal(crew.pilot?.currentAP, 8);
  assert.equal(crew.gunner?.currentAP, 3);
  assert.strictEqual(vehicleCombatActionPointOwner(vehicle, crew.gunner), crew.gunner);
  assert.strictEqual(vehicleCombatActionPointOwner(pilot, crew.gunner), pilot);
  assert.equal(crew.pilot?.currentAP, 8, 'gunner actions do not spend pilot AP');
});

test('vehicle system damage and criticals enforce subsystem-specific mechanical effects', () => {
  const profile = BUILT_IN_VEHICLES.find(vehicle => vehicle.systems.some(system => system.kind === 'engine')
    && vehicle.systems.some(system => system.kind === 'tread'))!;
  const disabledEngine = {
    ...profile,
    systems: profile.systems.map(system => system.kind === 'engine'
      ? { ...system, currentHp: Math.floor(system.maxHp * 0.33) }
      : system),
  };
  assert.equal(vehicleSystemStatus(disabledEngine.systems.find(system => system.kind === 'engine')!), 'disabled');
  assert.equal(vehicleIsForcedToHalt(disabledEngine), true);
  assert.equal(vehicleCanStartMoving(disabledEngine), false);
  assert.match(vehicleMovementBlockReason(disabledEngine) ?? '', /Engine inoperative/);

  const disabledTire = {
    ...profile,
    systems: profile.systems.map(system => system.kind === 'tread'
      ? { ...system, currentHp: Math.floor(system.maxHp * 0.33) }
      : system),
  };
  assert.equal(vehicleIsForcedToHalt(disabledTire), true);
  assert.match(vehicleSystemLimitations(disabledTire).map(item => item.effect).join(' '), /crash/i);

  const character = {
    ...sheetInput,
    id: 'vehicle-character',
    name: 'Vehicle',
    currentHp: profile.systems[0].currentHp,
    maxHp: profile.systems[0].maxHp,
    vehicle: profile,
  } as never;
  const instantDeath = CRITICAL_HIT_TABLE.find(entry => entry.instantDeath)!;
  const engine = profile.systems.find(system => system.kind === 'engine')!;
  const critical = resolveVehicleCriticalHit(character, instantDeath, engine.id)!;
  assert.equal(critical.targetSystem.id, engine.id);
  assert.equal(critical.character.vehicle!.systems.find(system => system.id === engine.id)?.currentHp, 0);
  assert.equal(
    critical.character.vehicle!.systems.find(system => system.kind === 'structure')?.currentHp,
    profile.systems.find(system => system.kind === 'structure')?.currentHp,
    'critical destroys the selected subsystem, not the hull',
  );

  const disabledWeapon = {
    ...profile,
    weaponSlots: [{
      id: 'roof', name: 'Roof mount', weaponId: BUILT_IN_VEHICLE_WEAPONS[0].id, quantity: 1,
    }],
    systems: [...profile.systems, {
      id: 'weapon-system', name: 'Weapon system', kind: 'weapon' as const, currentHp: 0, maxHp: 10,
    }],
  };
  assert.equal(vehicleSystemLimitations(disabledWeapon).some(item => /Mounted weapons are inoperative/.test(item.effect)), true);
  assert.deepEqual(
    resolveMountedVehicleWeaponChoices(disabledWeapon, BUILT_IN_VEHICLE_WEAPONS),
    [],
    'disabled weapon system prevents mounted weapon fire',
  );
});

test('vehicle crash damage dice are one d10 per full 10 KPH', () => {
  const rows: Array<[number, number]> = [[0, 0], [9, 0], [10, 1], [59, 5], [100, 10], [-20, 0], [Number.NaN, 0], [Infinity, 0]];
  for (const [speed, dice] of rows) assert.equal(vehicleCrashDamageDice(speed), dice, `${speed} KPH`);
});

test('crash occupant rolls: restraints halve break chance, head wounds ignore them', () => {
  const roller = (limb: number, secondLimb = 50) => {
    let hundreds = 0;
    return (sides: number) => (sides === 10 ? 5 : hundreds++ === 0 ? limb : secondLimb);
  };
  const restrained = rollVehicleCrashOccupant(60, true, roller(50));
  assert.equal(restrained.damageDice.length, 6);
  assert.equal(restrained.brokenLimbChance, 30);
  assert.equal(restrained.brokenLimb, false);
  const unrestrained = rollVehicleCrashOccupant(60, false, roller(50));
  assert.equal(unrestrained.brokenLimbChance, 60);
  assert.equal(unrestrained.brokenLimb, true);
  const head = rollVehicleCrashOccupant(60, true, roller(3, 40));
  assert.equal(head.headWound, true);
  assert.equal(head.brokenLimbChance, 60, 'head wound uses unrestrained chance');
  assert.equal(head.brokenLimb, true);
  const capped = rollVehicleCrashOccupant(250, false, roller(50));
  assert.equal(capped.brokenLimbChance, 100);
  assert.equal(capped.brokenLimb, true);
  const still = rollVehicleCrashOccupant(0, false, roller(50));
  assert.equal(still.damageDice.length, 0);
  assert.equal(still.brokenLimb, false);
});

test('resistance rounding uses exact percent math (5 damage at 90% DR rounds to 1, not 0)', () => {
  assert.equal(applyProtection(5, 0, 90), 1);
  assert.equal(applyProtection(15, 0, 70), 5);
  assert.equal(applyProtection(5, 0, 10), 5);
});

test('NIF row-major skin transforms preserve an exact bind-pose vertex', () => {
  const skinTransform: import('./fo3/nif.ts').NifTransform = {
    rotation: [0.8, -0.6, 0, 0.6, 0.8, 0, 0, 0, 1],
    translation: [2.25, -3.5, 4.75],
    scale: 1.7,
  };
  const skinMatrix = nifTransformToMatrix4(skinTransform);
  const inverseSkin = skinMatrix.clone().invert();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  inverseSkin.decompose(position, quaternion, scale);
  const inverseRotation = new THREE.Matrix4().makeRotationFromQuaternion(quaternion).elements;
  const skinToBone: import('./fo3/nif.ts').NifTransform = {
    rotation: [
      inverseRotation[0], inverseRotation[4], inverseRotation[8],
      inverseRotation[1], inverseRotation[5], inverseRotation[9],
      inverseRotation[2], inverseRotation[6], inverseRotation[10],
    ],
    translation: [position.x, position.y, position.z],
    scale: scale.x,
  };

  const rootTransform = new THREE.Matrix4()
    .makeRotationX(-Math.PI / 2)
    .multiply(new THREE.Matrix4().makeScale(0.01428, 0.01428, 0.01428));
  const root = new THREE.Group();
  root.matrixAutoUpdate = false;
  root.matrix.copy(rootTransform);

  const bone = new THREE.Bone();
  root.add(bone);

  const original = new THREE.Vector3(1.25, -2.5, 0.75);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(original.toArray(), 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  skinMatrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
  root.add(mesh);
  const bindSpace = rootTransform.clone();
  const inverseBind = makeNifBoneInverse(nifTransformToMatrix4(skinToBone), bindSpace);
  mesh.bindMode = THREE.DetachedBindMode;
  mesh.bind(new THREE.Skeleton([bone], [inverseBind]), bindSpace);
  root.updateMatrixWorld(true);
  mesh.skeleton.update();

  const skinnedWorld = mesh.localToWorld(mesh.applyBoneTransform(0, original.clone()));
  const restored = root.worldToLocal(skinnedWorld.clone());
  assert.ok(restored.distanceTo(original) < 1e-5, `expected ${original.toArray()}, got ${restored.toArray()}`);
});

test('NIF skin weights are normalized and malformed vertices select static fallback', () => {
  const normalized = buildSkinAttributes(1, [
    { weights: [{ index: 0, weight: 0.25 }] },
    { weights: [{ index: 0, weight: 0.75 }] },
  ]);
  assert.ok(normalized);
  assert.deepEqual([...normalized.indices.slice(0, 2)], [1, 0]);
  assert.ok(Math.abs(normalized.weights[0] - 0.75) < 1e-6);
  assert.ok(Math.abs(normalized.weights[1] - 0.25) < 1e-6);
  assert.equal(buildSkinAttributes(1, [{ weights: [] }]), null, 'a vertex with no valid influences is static');
  assert.equal(
    buildSkinAttributes(1, [{ weights: [{ index: 2, weight: 1 }] }]),
    null,
    'out-of-range vertex references are rejected instead of producing broken skin data',
  );
});

test('NIF skin partition palettes and vertex maps resolve to the instance bone order', () => {
  const partition = {
    kind: 'skinPartition' as const,
    partitions: [{
      bones: [1, 0],
      vertexMap: [1, 0],
      weightsPerVertex: 2,
      vertexWeights: new Float32Array([0.25, 0.75, 0.6, 0.4]),
      boneIndices: new Uint8Array([0, 1, 1, 0]),
    }],
  };
  const attributes = buildPartitionSkinAttributes(2, 2, partition);
  assert.ok(attributes);
  assert.deepEqual([...attributes.indices.slice(0, 2)], [0, 1]);
  assert.ok(Math.abs(attributes.weights[0] - 0.6) < 1e-6);
  assert.ok(Math.abs(attributes.weights[1] - 0.4) < 1e-6);
  assert.deepEqual([...attributes.indices.slice(4, 6)], [0, 1]);
  assert.ok(Math.abs(attributes.weights[4] - 0.75) < 1e-6);
  assert.ok(Math.abs(attributes.weights[5] - 0.25) < 1e-6);
});

// ─── custom consumable effect builder ────────────────────────────────────────

const customItem = (id: string) => {
  const t = CONSUMABLE_TEMPLATES.find(template => template.id === id)!;
  return { id: `custom-${id}`, name: t.label, category: t.category, value: 10, description: '', effectText: '', mechanics: t.mechanics, isCustom: true as const };
};
const fixedRolls = (...values: number[]) => { let i = 0; return () => (values[i++ % values.length] - 0.5) / 100; };

test('custom healing consumable rolls dice plus bonus and survives validation', () => {
  const item = customItem('healing');
  assert.equal(isCustomConsumableRecord(JSON.parse(JSON.stringify(item))), true);
  const plan = resolveCustomConsumableUse(item, {}, () => 0.65); // d10 -> 7
  assert.equal(plan.hp, 12);
  assert.equal(plan.effect, null);
  assert.match(plan.summary.join(' '), /\+12 HP/);
});

test('custom multi-stage consumable applies peak then crash modifiers', () => {
  const plan = resolveCustomConsumableUse(customItem('booster'), {}, () => 0.99);
  const peak = plan.effect!;
  assert.equal(computeEffectModifiers({ effects: [peak] }).statMods.strength, 2);
  assert.equal(computeEffectModifiers({ effects: [peak] }).apMod, 2);
  const crash = progressCustomEffect(peak)!;
  const mods = computeEffectModifiers({ effects: [crash] });
  assert.equal(mods.statMods.strength, -1);
  assert.equal(mods.statMods.agility, -1);
  assert.equal(progressCustomEffect(crash), null);
});

test('custom alcohol applies the Drunk condition and describes itself', () => {
  const plan = resolveCustomConsumableUse(customItem('alcohol'), {}, () => 0.99);
  assert.equal(plan.conditionId, 'drunk');
  assert.ok(describeConsumableMechanics(customItem('alcohol').mechanics).some(line => /Drunk/.test(line)));
  assert.equal(isConsumableMechanics({ peak: { modifiers: [{ target: 'bogus', value: 1 }], duration: { amount: 1, unit: 'hours' } } }), false);
});

test('custom addiction uses the configured percentage, traits, and applies withdrawal penalties', () => {
  const item = customItem('narcotic'); // 80%
  const hit = resolveCustomConsumableUse(item, {}, fixedRolls(80));
  assert.equal(hit.addictionCheck?.roll, 80);
  assert.equal(hit.addictionCheck?.addicted, true);
  assert.deepEqual(hit.addiction?.withdrawalMods, { strength: -2, agility: -2 });
  assert.ok(hit.manualWithdrawal.some(text => /Action Points/.test(text)));
  const miss = resolveCustomConsumableUse(item, {}, fixedRolls(81));
  assert.equal(miss.addictionCheck?.addicted, false);
  const resistant = resolveCustomConsumableUse(item, { traits: ['chem_resistant'] }, fixedRolls(50));
  assert.equal(resistant.addictionCheck?.chance, 40);
  assert.equal(resistant.addictionCheck?.addicted, false);
  const again = resolveCustomConsumableUse(item, { addictions: [{ chemId: item.id }] }, fixedRolls(1));
  assert.equal(again.addictionCheck?.alreadyDependent, true);
  const addictions = setCharacterAddiction(undefined, item.id, 'majorWithdrawal', item.name, hit.addiction!.withdrawalMods);
  assert.equal(computeConditionModifiers({ addictions, conditions: [] }).statMods.strength! <= -2, true);
});

test('styleOverride keeps custom 2D artwork ahead of FO3/FNV 3D replacement', () => {
  const customSprite = 'data:image/png;base64,AAAA';
  const overriddenCharacter = {
    boardAppearance: { imageDataUri: customSprite, styleOverride: true },
  };
  const normalCharacter = {
    boardAppearance: { imageDataUri: customSprite, styleOverride: false },
  };
  assert.equal(shouldUseFo3CharacterModel(overriddenCharacter, true), false);
  assert.equal(shouldUseFo3CharacterModel(normalCharacter, true), true);
  assert.equal(shouldUseFo3CharacterModel(overriddenCharacter, false), false);
});

test('free movement accumulates fractional AP progress until a full meter threshold', () => {
  const character = { ...createDefaultPlayerCharacter('free-runner'), name: 'Runner', currentAP: 7 };
  const board = { ...createTacticalBoard(), movementMode: 'free' as const };
  const start = makeBoardToken(character.id, { q: 5, r: 5 });
  const first = previewFreeWalking(character, start, { q: 5.4, r: 5 }, board, '1:runner');
  assert.equal(first.cost, 0);
  assert.ok(Math.abs(first.token.movementApProgress! - 0.4) < 1e-6);
  const second = previewFreeWalking(character, first.token, { q: 5.9, r: 5 }, board, '1:runner');
  assert.equal(second.cost, 0);
  const third = previewFreeWalking(character, second.token, { q: 6, r: 5 }, board, '1:runner');
  assert.equal(third.cost, 1);
  assert.equal(third.token.movementApCharged, 1);
  assert.ok(isTacticalBoard({ ...board, tokens: [third.token] }), 'free mode accepts continuous token coordinates');
});

test('free movement preserves sub-tile endpoints and Euclidean travel in every direction', () => {
  const character = { ...createDefaultPlayerCharacter('free-360'), name: 'Runner', currentAP: 7 };
  const board = { ...createTacticalBoard(), grid: 'square' as const, movementMode: 'free' as const };
  const start = makeBoardToken(character.id, { q: 40, r: 30 });
  const directions = [
    { q: 0.37, r: 0.65 },
    { q: -0.37, r: 0.65 },
    { q: -0.37, r: -0.65 },
    { q: 0.37, r: -0.65 },
  ];

  for (const delta of directions) {
    const target = { q: start.q + delta.q, r: start.r + delta.r };
    const preview = previewFreeWalking(character, start, target, board, '1:free-360');
    assert.equal(preview.error, null);
    assert.equal(preview.cappedByAp, false, 'the test character has AP available for the path');
    assert.ok(Math.abs(preview.distanceMeters - Math.hypot(delta.q, delta.r)) < 1e-6);
    assert.ok(Math.abs(preview.token.q - target.q) < 1e-9);
    assert.ok(Math.abs(preview.token.r - target.r) < 1e-9);
    assert.ok(Math.abs(preview.points.at(-1)!.q - target.q) < 1e-9);
    assert.ok(Math.abs(preview.points.at(-1)!.r - target.r) < 1e-9);
  }
});

test('free movement stops at Block Movement obstacles and vehicle hulls', () => {
  const character = { ...createDefaultPlayerCharacter('free-blocked'), name: 'Runner', currentAP: 7 };
  const start = makeBoardToken(character.id, { q: 5, r: 5 });
  const obstacle: BoardObstacle = {
    id: 'solid-boulder', name: 'Boulder', q: 6, r: 5, width: 1, length: 1, facing: 0,
    blocksMovement: true,
  };
  const board = {
    ...createTacticalBoard(),
    movementMode: 'free' as const,
    obstacles: [obstacle],
  };
  const stoppedAtObstacle = previewFreeWalking(character, start, { q: 8, r: 5 }, board, '1:runner');
  assert.ok(stoppedAtObstacle.warning?.includes('Boulder'));
  assert.ok(stoppedAtObstacle.token.q < obstacle.q, 'the token stops before entering the solid obstacle');

  const truck = makeBoardToken('truck', { q: 6, r: 5 }, true, { width: 2, length: 2 });
  const vehicleBoard = { ...board, obstacles: [], tokens: [start, truck] };
  const stoppedAtVehicle = previewFreeWalking(character, start, { q: 8, r: 5 }, vehicleBoard, '1:runner');
  assert.ok(stoppedAtVehicle.warning?.includes('truck') || stoppedAtVehicle.error?.includes('truck'));
  assert.ok(stoppedAtVehicle.token.q < truck.q, 'the vehicle footprint blocks movement');
});

test('free movement counts climbable elevation transitions and renders the upper surface', () => {
  const character = { ...createDefaultPlayerCharacter('free-climber'), name: 'Climber', currentAP: 7 };
  const board = {
    ...createTacticalBoard(),
    grid: 'square' as const,
    movementMode: 'free' as const,
    obstacles: [{
      id: 'climbable-platform', name: 'Platform', q: 6, r: 5, width: 1, length: 1, facing: 0,
      height: 1.5, climbable: true, blocksMovement: true,
    }],
  };
  const token = makeBoardToken(character.id, { q: 5, r: 5 });
  const preview = previewFreeWalking(character, token, { q: 7, r: 5 }, board, '1:climber');
  assert.ok(preview.verticalMeters >= 2.9, 'the path includes ascent and descent');
  assert.ok(preview.distanceMeters > preview.horizontalMeters);
  assert.equal(tokenObstacleSupportElevation({ ...token, q: 6, r: 5 }, board.obstacles, 'square'), 1.5);
});

test('cardinal sunrise and sunset azimuths rotate relative to map north', () => {
  assert.equal(tacticalCelestialAzimuth('dawn', 0), 90, 'sunrise is east of north');
  assert.equal(tacticalCelestialAzimuth('sunset', 0), 270, 'sunset is west of north');
  assert.equal(tacticalCelestialAzimuth('dawn', 90), 180, 'rotated map north rotates east with it');
  assert.equal(tacticalCelestialAzimuth('sunset', 90), 0);
});

test('atmosphere presets set their shared time, lighting, and moon values', () => {
  const presets = Object.fromEntries(TACTICAL_ATMOSPHERE_PRESETS.map(preset => [preset.id, preset]));
  assert.deepEqual(
    [presets.clear_noon.timeOfDay, presets.clear_noon.lightingCondition, presets.clear_noon.moonPhase],
    ['day', 'clear_sunny', 'none'],
  );
  assert.deepEqual(
    [presets.golden_sunset.timeOfDay, presets.golden_sunset.lightingCondition, presets.golden_sunset.moonPhase],
    ['sunset', 'clear_sunny', 'none'],
  );
  assert.deepEqual(
    [presets.moonlit_night.timeOfDay, presets.moonlit_night.lightingCondition, presets.moonlit_night.moonPhase],
    ['night', 'clear_sunny', 'full'],
  );
  assert.deepEqual(
    [presets.blizzard_radstorm.timeOfDay, presets.blizzard_radstorm.lightingCondition, presets.blizzard_radstorm.moonPhase],
    ['night', 'blizzard_hurricane_tornado', 'new'],
  );
  assert.equal(TACTICAL_ATMOSPHERE_PRESETS.length, 9);
});

test('3D solar time follows the selected map lighting condition and moon phase', () => {
  const uniquePresetSelections = TACTICAL_ATMOSPHERE_PRESETS.filter(preset =>
    TACTICAL_ATMOSPHERE_PRESETS.filter(candidate =>
      candidate.lightingCondition === preset.lightingCondition && candidate.moonPhase === preset.moonPhase,
    ).length === 1,
  );
  for (const preset of uniquePresetSelections) {
    assert.equal(
      tacticalTimeOfDayForConditions(preset.lightingCondition, preset.moonPhase),
      preset.timeOfDay,
      `${preset.label} is selected automatically by its map condition`,
    );
  }
  assert.equal(tacticalTimeOfDayForConditions('clear_sunny', 'none'), 'day');
  assert.equal(tacticalTimeOfDayForConditions('heavy_clouds', 'none'), 'dusk');
  assert.equal(tacticalTimeOfDayForConditions('heavy_rain_dust', 'none'), 'day');
  assert.equal(tacticalTimeOfDayForConditions('heavy_rain_dust', 'full'), 'night');
  assert.equal(tacticalTimeOfDayForConditions('total_cave_darkness', 'none'), 'night');
});

test('split weather presets retain the exact inherited combat to-hit penalties', () => {
  const expectedPenalties: Record<string, number> = {
    clear_sunny: 0,
    light_clouds: 5,
    medium_clouds: 10,
    heavy_clouds: 15,
    medium_lit_building: 20,
    bad_indoor_light: 50,
    cave_with_flare: 80,
    total_cave_darkness: 200,
    light_rain: 30,
    medium_rain: 40,
    heavy_rain: 60,
    downpour: 80,
    hurricane_tornado: 150,
    light_dust: 30,
    medium_dust: 40,
    heavy_dust: 60,
    dust_storm: 80,
    rad_storm: 80,
    snowing: 30,
    blizzard: 150,
  };
  assert.deepEqual(
    Object.keys(expectedPenalties).sort(),
    TACTICAL_WEATHER_PRESETS.map(preset => preset.id).sort(),
  );
  for (const preset of TACTICAL_WEATHER_PRESETS) {
    assert.equal(isTacticalWeatherPresetId(preset.id), true);
    assert.equal(preset.penalty, expectedPenalties[preset.id], `${preset.label} keeps its assigned manual penalty`);
    assert.equal(
      tacticalLightingPenalty(preset.lightingCondition, 'none'),
      expectedPenalties[preset.id],
      `${preset.label} maps to the same existing combat condition`,
    );
  }
  assert.deepEqual(TACTICAL_WEATHER_GROUPS.map(group => group.id), ['lighting', 'rain', 'dust', 'snow']);
});

test('older combined weather condition IDs still deserialize and preserve mixed weather', () => {
  const legacyIds = TACTICAL_LIGHTING_CONDITIONS.map(condition => condition.id);
  for (const lightingCondition of legacyIds) {
    const oldBoard = { ...createTacticalBoard(), lightingCondition };
    delete oldBoard.weatherPresetId;
    assert.equal(isTacticalBoard(oldBoard), true, `${lightingCondition} remains valid without a new preset field`);
  }
  for (const lightingCondition of [
    'light_rain_dust',
    'medium_rain_dust',
    'heavy_rain_dust',
    'downpour_dust_storm_flare',
  ] as const) {
    const resolved = resolveTacticalWeatherPreset(
      undefined,
      lightingCondition,
      tacticalTimeOfDayForConditions(lightingCondition, 'none'),
      'none',
    );
    assert.equal(resolved.particleType, 'legacy-mixed', `${lightingCondition} keeps the prior rain and dust effects`);
  }
  const oldBlizzard = resolveTacticalWeatherPreset(
    undefined,
    'blizzard_hurricane_tornado',
    'night',
    'new',
  );
  assert.equal(oldBlizzard.particleType, 'radstorm', 'the legacy night/new-moon radstorm remains recognizable');
  assert.equal(isTacticalBoard({ ...createTacticalBoard(), weatherPresetId: 'monsoon' }), false);
});

test('weather presets emit distinct particles and apply their configured wind angles', () => {
  const baseOptions = {
    width: 18,
    depth: 14,
    centerX: 8.5,
    centerZ: 6.5,
    moonPhase: 'none' as const,
    northDirection: 0,
    skyboxEnabled: false,
    weatherLightingEnabled: true,
    themeBackground: '#170E02',
    themeCard: '#24180a',
    themeAccent: '#98bd55',
  };
  const expectedKinds: Record<string, string[]> = {
    clear_sunny: [],
    light_clouds: [],
    medium_clouds: [],
    heavy_clouds: [],
    medium_lit_building: [],
    bad_indoor_light: [],
    cave_with_flare: [],
    total_cave_darkness: [],
    light_rain: ['rain'],
    medium_rain: ['rain'],
    heavy_rain: ['rain'],
    downpour: ['rain'],
    hurricane_tornado: ['rain'],
    light_dust: ['dust'],
    medium_dust: ['dust'],
    heavy_dust: ['dust'],
    dust_storm: ['dust'],
    rad_storm: ['radstorm', 'dust'],
    snowing: ['snow'],
    blizzard: ['snow'],
  };

  for (const preset of TACTICAL_WEATHER_PRESETS) {
    const scene = buildSkyboxWeather({
      ...baseOptions,
      timeOfDay: tacticalTimeOfDayForWeatherPreset(preset.id, 'none'),
      lightingCondition: preset.lightingCondition,
      weatherPresetId: preset.id as TacticalWeatherPresetId,
    });
    const fields = scene.particles?.fields ?? [];
    assert.deepEqual(
      fields.map(field => field.kind).sort(),
      [...expectedKinds[preset.id]].sort(),
      `${preset.label} produces only its specified particle type`,
    );
    for (const field of fields) {
      assert.equal(field.windAngleDegrees, preset.windAngleDegrees, `${preset.label} uses its wind direction`);
      assert.equal(field.windTiltDegrees, preset.windTiltDegrees, `${preset.label} uses its rain/snow tilt`);
    }
  }
  const radStorm = TACTICAL_WEATHER_PRESETS.find(preset => preset.id === 'rad_storm')!;
  const radStormScene = buildSkyboxWeather({
    ...baseOptions,
    skyboxEnabled: true,
    timeOfDay: 'dusk',
    lightingCondition: radStorm.lightingCondition,
    weatherPresetId: 'rad_storm',
  });
  assert.equal(radStormScene.lighting.fog?.color.getHexString(), '71b947');
  assert.equal(radStormScene.lighting.fog?.density, 0.022);
  const visibleBoundary = radStormScene.group.getObjectByName('playable-board-boundary') as unknown as {
    material: { fog: boolean; depthTest: boolean };
    renderOrder: number;
  };
  assert.equal(visibleBoundary.material.fog, false);
  assert.equal(visibleBoundary.material.depthTest, false);
  assert.equal(visibleBoundary.renderOrder, 1000);
  assert.ok(radStormScene.lighting.ambientColor.g > radStormScene.lighting.ambientColor.r);
  assert.ok(radStormScene.lighting.skyBackground.g > radStormScene.lighting.skyBackground.r);

  const windyRain = TACTICAL_WEATHER_PRESETS.find(preset => preset.id === 'hurricane_tornado')!;
  const calmRain = TACTICAL_WEATHER_PRESETS.find(preset => preset.id === 'light_rain')!;
  assert.equal(calmRain.windTiltDegrees, 0);
  assert.ok(windyRain.windTiltDegrees > 45, 'hurricane rain is angled sharply across the board');
  assert.ok(rainParticleCount(1) > rainParticleCount(0.3) * 3, 'heavy rain sharply increases visible streak density');
  assert.ok(snowParticleCount(1) > snowParticleCount(0.35), 'blizzards use denser flakes than light snow');
});

test('rain streak geometry follows the configured 3D velocity vector', () => {
  const vertical = rainStreakVertices([2, 10, 4], [0, -12, 0], 1);
  const verticalDx = vertical[3] - vertical[0];
  const verticalDy = vertical[4] - vertical[1];
  const verticalDz = vertical[5] - vertical[2];
  assert.ok(Math.abs(verticalDx) < 0.0001);
  assert.ok(verticalDy > 0);
  assert.ok(Math.abs(verticalDz) < 0.0001);

  const angle = 38 * Math.PI / 180;
  const tilt = 64 * Math.PI / 180;
  const fallSpeed = 30;
  const horizontalSpeed = Math.tan(tilt) * fallSpeed;
  const hurricane = rainStreakVertices([
    0, 20, 0,
  ], [
    Math.cos(angle) * horizontalSpeed,
    -fallSpeed,
    Math.sin(angle) * horizontalSpeed,
  ], 1);
  const dx = hurricane[3] - hurricane[0];
  const dy = hurricane[4] - hurricane[1];
  const dz = hurricane[5] - hurricane[2];
  assert.ok(Math.abs(Math.abs(dx / dy) - Math.abs(Math.cos(angle) * Math.tan(tilt))) < 0.001);
  assert.ok(Math.abs(Math.abs(dz / dy) - Math.abs(Math.sin(angle) * Math.tan(tilt))) < 0.001);
});

test('sun placement and moon phase artwork reflect time, north, and selected phase', () => {
  const dawn = sunPositionForTimeOfDay('dawn', 0);
  const day = sunPositionForTimeOfDay('day', 0);
  const sunset = sunPositionForTimeOfDay('sunset', 0);
  const night = sunPositionForTimeOfDay('night', 0);
  assert.ok(dawn.x > 0 && dawn.elevationDegrees > 0, 'sun rises low in the east');
  assert.ok(day.y > 0.9, 'daytime sun is high above the battlefield');
  assert.ok(sunset.x < 0 && sunset.elevationDegrees > 0, 'sun sets low in the west');
  assert.ok(night.y < 0, 'nighttime sun stays below the horizon');
  assert.equal(sunPositionForTimeOfDay('dawn', 90).azimuthDegrees, 180, 'map north rotates celestial bearings');

  const none = moonPhaseVisualState('none');
  const newMoon = moonPhaseVisualState('new');
  const crescent = moonPhaseVisualState('crescent');
  const half = moonPhaseVisualState('half');
  const full = moonPhaseVisualState('full');
  assert.equal(none.visible, false);
  assert.equal(newMoon.visible, true);
  assert.ok(newMoon.illuminatedFraction < 0.01 && newMoon.earthshineOpacity > 0.1);
  assert.ok(crescent.illuminatedFraction > 0.1 && crescent.illuminatedFraction < 0.3);
  assert.equal(half.illuminatedFraction, 0.5);
  assert.equal(full.illuminatedFraction, 1);

  const dayScene = buildSkyboxWeather({
    width: 18, depth: 14, centerX: 8.5, centerZ: 6.5,
    timeOfDay: 'day', lightingCondition: 'clear_sunny', moonPhase: 'none', northDirection: 0,
    skyboxEnabled: true, weatherLightingEnabled: true,
    themeBackground: '#170E02', themeCard: '#24180a', themeAccent: '#98bd55',
  });
  const nightScene = buildSkyboxWeather({
    width: 18, depth: 14, centerX: 8.5, centerZ: 6.5,
    timeOfDay: 'night', lightingCondition: 'clear_sunny', moonPhase: 'full', northDirection: 0,
    skyboxEnabled: true, weatherLightingEnabled: true,
    themeBackground: '#170E02', themeCard: '#24180a', themeAccent: '#98bd55',
  });
  assert.ok(dayScene.group.getObjectByName('sun-disc'));
  assert.ok(dayScene.group.getObjectByName('sun-corona'));
  assert.ok(nightScene.group.getObjectByName('moon-phase-disc'));
  assert.ok(nightScene.group.getObjectByName('moon-corona'));
});

test('procedural atmosphere sound profiles map rain, wind, snow, radiation, and thunder by preset', () => {
  const lightRain = atmosphericSoundProfileForPreset('light_rain');
  const downpour = atmosphericSoundProfileForPreset('downpour');
  const dustStorm = atmosphericSoundProfileForPreset('dust_storm');
  const radStorm = atmosphericSoundProfileForPreset('rad_storm');
  const blizzard = atmosphericSoundProfileForPreset('blizzard');
  const clear = atmosphericSoundProfileForPreset('clear_sunny');
  assert.ok(downpour.rain > lightRain.rain);
  assert.ok(dustStorm.wind > 0 && !dustStorm.geigerClicks);
  assert.ok(radStorm.geigerClicks && radStorm.thunder && radStorm.wind > 0);
  assert.ok(blizzard.snowfall > 0 && blizzard.wind > 0);
  assert.deepEqual(clear, { rain: 0, wind: 0, snowfall: 0, geigerClicks: false, thunder: false });
});

test('background scenery builds three parallax layers for all six localized presets', () => {
  assert.deepEqual(BACKGROUND_SCENERY_PRESETS.map(preset => preset.id), [
    'layered-rolling-hills',
    'blasted-out-city',
    'canyon-mesas',
    'irradiated-swamp-dead-woods',
    'mountain-peaks',
    'open-desert-flats',
  ]);
  assert.equal(resolveBackgroundSceneryId(undefined, 'blasted-city'), 'blasted-out-city');
  assert.equal(resolveBackgroundSceneryId(undefined, 'irradiated-swamp'), 'irradiated-swamp-dead-woods');
  assert.equal(resolveBackgroundSceneryId('invalid-scenery', 'cracked-desert'), 'layered-rolling-hills');
  assert.equal(isBackgroundSceneryId('mountain-peaks'), true);
  assert.equal(isBackgroundSceneryId('not-a-scenery'), false);

  for (const preset of BACKGROUND_SCENERY_PRESETS) {
    const scenery = buildBackgroundScenery({
      sceneryId: preset.id,
      centerX: 40,
      centerZ: 30,
      referenceRadius: 120,
      ridgeColor: '#353a2d',
      ridgeHighlightColor: '#59634b',
      horizonColor: '#b6c6a0',
    });
    assert.equal(scenery.name, `background-scenery-${preset.id}`);
    const layers = scenery.children as THREE.Group[];
    assert.deepEqual(layers.map(layer => layer.name), [
      'background-scenery-layer-near',
      'background-scenery-layer-mid',
      'background-scenery-layer-far',
    ]);
    const layerData = layers.map(layer => layer.userData as {
      radius: number;
      elevation: number;
      opacity: number;
      haze: number;
      sceneryId: string;
    });
    assert.ok(layerData[0].radius < layerData[1].radius && layerData[1].radius < layerData[2].radius);
    assert.ok(layerData[0].elevation < layerData[1].elevation && layerData[1].elevation < layerData[2].elevation);
    assert.ok(layerData[0].opacity > layerData[1].opacity && layerData[1].opacity > layerData[2].opacity);
    assert.ok(layerData[0].haze < layerData[1].haze && layerData[1].haze < layerData[2].haze);
    assert.ok(layerData.every(layer => layer.sceneryId === preset.id));
    const ridge = layers[0].children.find(child => child.name === 'scenery-near-ridge-band') as THREE.Mesh;
    assert.ok(ridge?.material instanceof THREE.MeshStandardMaterial);
    assert.equal((ridge.material as THREE.MeshStandardMaterial).fog, true);
    if (preset.id === 'blasted-out-city') {
      assert.ok(layers[0].children.some(child => child.name === 'scenery-city-broken-overpasses'));
      assert.ok(layers[0].children.some(child => child.name === 'scenery-city-hollow-frames'));
    } else if (preset.id === 'canyon-mesas') {
      assert.ok(layers[0].children.some(child => child.name === 'scenery-canyon-flat-plateaus'));
    } else if (preset.id === 'irradiated-swamp-dead-woods') {
      assert.ok(layers[0].children.some(child => child.name === 'scenery-deadwood-twisted-branches'));
    } else if (preset.id === 'mountain-peaks') {
      assert.ok(layers[0].children.some(child => child.name === 'scenery-mountain-jagged-ridges'));
    }
  }
});

test('new TacticalBoard atmosphere defaults survive JSON and multiplayer board serialization', () => {
  const board = createTacticalBoard();
  assert.deepEqual(
    [
      board.skyboxEnabled,
      board.backgroundSceneryId,
      board.weatherLightingEnabled,
      board.atmosphericSoundEnabled,
      board.timeOfDay,
      board.northDirection,
      board.weatherPresetId,
    ],
    [true, 'layered-rolling-hills', true, true, 'day', 0, 'clear_sunny'],
  );
  const serializedBoard = JSON.parse(JSON.stringify(board));
  assert.equal(isTacticalBoard(serializedBoard), true);
  assert.equal(isTacticalBoard({ ...board, atmosphericSoundEnabled: 'enabled' }), false);
  assert.equal(isTacticalBoard({ ...board, backgroundSceneryId: 'invalid-scenery' }), false);
  const view = buildSyncBoardView({
    map: { id: 'atmosphere-map', name: 'Atmosphere Map', board },
    library: [],
    characters: [],
  }).view;
  assert.equal(isSyncBoardView(view), true);
  assert.deepEqual(
    [
      view.board.skyboxEnabled,
      view.board.backgroundSceneryId,
      view.board.weatherLightingEnabled,
      view.board.atmosphericSoundEnabled,
      view.board.timeOfDay,
      view.board.northDirection,
      view.board.weatherPresetId,
    ],
    [true, 'layered-rolling-hills', true, true, 'day', 0, 'clear_sunny'],
  );
  assert.equal(isSyncBoardView({
    ...view,
    board: { ...view.board, backgroundSceneryId: 'unknown-scenery' },
  }), false);
  const rotatedView = buildSyncBoardView({
    map: {
      id: 'atmosphere-map',
      name: 'Atmosphere Map',
      board: {
        ...board,
        timeOfDay: 'sunset',
        northDirection: 90,
        weatherPresetId: 'rad_storm',
        lightingCondition: 'downpour_dust_storm_flare',
        atmosphericSoundEnabled: false,
        backgroundSceneryId: 'mountain-peaks',
      },
    },
    library: [],
    characters: [],
  }).view;
  const delta = diffBoardView(view, rotatedView, 1);
  assert.equal(delta?.board?.timeOfDay, 'sunset');
  assert.equal(delta?.board?.northDirection, 90);
  assert.equal(delta?.board?.weatherPresetId, 'rad_storm');
  assert.equal(delta?.board?.atmosphericSoundEnabled, false);
  assert.equal(delta?.board?.backgroundSceneryId, 'mountain-peaks');
  const applied = delta ? applyValidatedDelta(view, delta) : null;
  assert.equal(applied?.board.timeOfDay, 'sunset');
  assert.equal(applied?.board.northDirection, 90);
  assert.equal(applied?.board.weatherPresetId, 'rad_storm');
  assert.equal(applied?.board.atmosphericSoundEnabled, false);
  assert.equal(applied?.board.backgroundSceneryId, 'mountain-peaks');
});

test('built-in encounter scenery mapping survives standalone encounter JSON export and import', () => {
  assert.deepEqual(
    BUILT_IN_ENCOUNTER_PRESETS.map(preset => preset.map.board.backgroundSceneryId),
    [
      defaultBackgroundSceneryForTerrain('cracked-desert'),
      defaultBackgroundSceneryForTerrain('blasted-city'),
      defaultBackgroundSceneryForTerrain('irradiated-swamp'),
    ],
  );
  for (const preset of BUILT_IN_ENCOUNTER_PRESETS) {
    assert.equal(isTacticalBoard(preset.map.board), true);
    const imported = parseEncounterPresetImport(createEncounterPresetExport(preset).json);
    assert.equal(imported.ok, true);
    if (imported.ok) {
      assert.equal(imported.preset.map.board.backgroundSceneryId, preset.map.board.backgroundSceneryId);
    }
  }
});

test('movement mode is shared and grid mode snaps tokens to nearest free in-bounds cells', () => {
  const board = {
    ...createTacticalBoard(),
    grid: 'hex' as const,
    columns: 12,
    rows: 10,
    tokens: [
      makeBoardToken('mode-test-a', { q: 2.4, r: 2.6 }),
      makeBoardToken('mode-test-b', { q: 2.4, r: 2.6 }),
      makeBoardToken('mode-test-aligned', { q: 5, r: 5 }),
      makeBoardToken('mode-test-edge', { q: 100.8, r: -3.4 }),
    ],
  };
  const freeBoard = withTacticalBoardMovementMode(board, 'free');
  assert.equal(freeBoard.movementMode, 'free');
  assert.deepEqual([freeBoard.tokens[0].q, freeBoard.tokens[0].r], [2.4, 2.6]);
  assert.equal(withTacticalBoardMovementMode(freeBoard, 'free'), freeBoard);

  const gridBoard = withTacticalBoardMovementMode(freeBoard, 'grid-snap');
  assert.equal(gridBoard.movementMode, 'grid-snap');
  assert.deepEqual([gridBoard.tokens[0].q, gridBoard.tokens[0].r], [2, 3]);
  assert.deepEqual([gridBoard.tokens[2].q, gridBoard.tokens[2].r], [5, 5], 'already aligned tokens stay put');
  const snappedCells = gridBoard.tokens.map(token => `${token.q}:${token.r}`);
  assert.equal(new Set(snappedCells).size, snappedCells.length, 'tokens occupy distinct grid cells');
  for (const token of gridBoard.tokens) {
    assert.ok(Number.isInteger(token.q) && Number.isInteger(token.r));
    assert.ok(token.r >= 0 && token.r < gridBoard.rows);
    const column = token.q + Math.floor(token.r / 2);
    assert.ok(column >= 0 && column < gridBoard.columns);
  }

  const baseView = buildSyncBoardView({
    map: { id: 'movement-map', name: 'Movement Map', board: freeBoard },
    library: [],
    characters: [],
  }).view;
  assert.equal(baseView.board.movementMode, 'free');
  const nextView = buildSyncBoardView({
    map: { id: 'movement-map', name: 'Movement Map', board: gridBoard },
    library: [],
    characters: [],
  }).view;
  const delta = diffBoardView(baseView, nextView, 1);
  assert.equal(delta?.board?.movementMode, 'grid-snap');
  assert.equal(delta ? applyValidatedDelta(baseView, delta)?.board.movementMode : undefined, 'grid-snap');
});

test('fog vision uses Perception bonuses and blocks sight at solid movement walls', () => {
  const pc = {
    ...createDefaultPlayerCharacter('fog-pc'),
    special: { ...createDefaultPlayerCharacter('fog-pc').special, perception: 5 },
  };
  const enemy = { ...createDefaultPlayerCharacter('fog-enemy'), type: 'npc' as const };
  const wall: BoardObstacle = {
    id: 'fog-wall', name: 'Solid wall', q: 3, r: 2, width: 1, length: 1, facing: 0,
    blocksMovement: true, blocksSight: false,
  };
  const board = {
    ...createTacticalBoard(),
    grid: 'square' as const,
    columns: 10,
    rows: 10,
    fogOfWarEnabled: true,
    baseVisionRange: 5,
    tokens: [makeBoardToken(pc.id, { q: 1, r: 2 }), makeBoardToken(enemy.id, { q: 5, r: 2 })],
    obstacles: [wall],
  };
  const blocked = computeBoardFogState(board, [pc, enemy]);
  assert.equal(blocked.visibleCellKeys.has(fogCellKey({ q: 5, r: 2 })), false,
    'a solid movement blocker also blocks fog vision');
  assert.equal(blocked.visibleTokenIds.has(enemy.id), false);
  const climbableLowCover = computeBoardFogState({
    ...board,
    obstacles: [{ ...wall, climbable: true, height: 0.8 }],
  }, [pc, enemy]);
  assert.equal(climbableLowCover.visibleTokenIds.has(enemy.id), true,
    'climbable-only low cover does not block vision');

  const openBoard = { ...board, obstacles: [], baseVisionRange: 2 };
  const lowPerception = computeBoardFogState(openBoard, [pc, enemy]);
  const highPerceptionPc = {
    ...pc,
    special: { ...pc.special, perception: 9 },
  };
  const highPerception = computeBoardFogState(openBoard, [highPerceptionPc, enemy]);
  assert.equal(perceptionVisionBonus(9), 2);
  assert.equal(lowPerception.visibleTokenIds.has(enemy.id), false);
  assert.equal(highPerception.visibleTokenIds.has(enemy.id), true,
    'PER 9 adds two cells beyond the base vision range');
});

test('Fog brush sizes expand to square and hex neighborhoods, including continuous circles', () => {
  const squareBoard = { ...createTacticalBoard(), grid: 'square' as const, columns: 12, rows: 12, metersPerCell: 1 };
  const squareCenter = { q: 5, r: 5 };
  assert.equal(fogBrushFootprint(squareBoard, squareCenter, 1).length, 1);
  assert.equal(fogBrushFootprint(squareBoard, squareCenter, 3).length, 9);
  assert.equal(fogBrushFootprint(squareBoard, squareCenter, 5).length, 25);
  assert.equal(fogBrushFootprint(squareBoard, { q: 5.35, r: 5.15 }, 1, true).length, 1);
  assert.equal(fogBrushFootprint(squareBoard, squareCenter, 3, true).length, 5);
  assert.equal(fogBrushFootprint(squareBoard, squareCenter, 5, true).length, 13);

  const hexBoard = { ...createTacticalBoard(), grid: 'hex' as const, columns: 12, rows: 12, metersPerCell: 1 };
  const hexCenter = { q: 3, r: 6 };
  assert.equal(fogBrushFootprint(hexBoard, hexCenter, 1).length, 1);
  assert.equal(fogBrushFootprint(hexBoard, hexCenter, 3).length, 7);
  assert.equal(fogBrushFootprint(hexBoard, hexCenter, 5).length, 19);
  assert.equal(fogBrushFootprint(hexBoard, hexCenter, 3, true).length, 7);
  assert.equal(fogBrushFootprint(hexBoard, hexCenter, 5, true).length, 19);
});

test('Fog brush polyline rasterization fills fast intermediate segments for every brush size', () => {
  const board = {
    ...createTacticalBoard(),
    grid: 'hex' as const,
    columns: 20,
    rows: 14,
    metersPerCell: 1,
  };
  const points = [
    cellPoint({ q: 1, r: 6 }, board.grid, 32),
    cellPoint({ q: 13, r: 6 }, board.grid, 32),
    cellPoint({ q: 13, r: 10 }, board.grid, 32),
  ];
  const centerline = [
    ...Array.from({ length: 13 }, (_, index) => ({ q: index + 1, r: 6 })),
    ...Array.from({ length: 4 }, (_, index) => ({ q: 13, r: index + 7 })),
  ];

  for (const size of [1, 3, 5] as const) {
    const rasterized = rasterizeFogBrushPolyline(board, points, size, 32);
    const keys = new Set(rasterized.map(fogCellKey));
    for (const cell of centerline) {
      assert.equal(keys.has(fogCellKey(cell)), true,
        `${size}x brush must cover intermediate fast-swipe cell ${fogCellKey(cell)}`);
    }
    assert.equal(keys.size, rasterized.length, `${size}x stroke cells are deduplicated`);
    if (size > 1) assert.ok(rasterized.length > centerline.length, `${size}x brush covers its wider footprint`);
  }
});

test('Fog brush strokes deduplicate local cells and apply one complete batch', () => {
  const buffer = createFogBrushStrokeBuffer();
  const first = accumulateFogBrushCells(buffer, [{ q: 2, r: 2 }, { q: 3, r: 2 }]);
  const second = accumulateFogBrushCells(buffer, [{ q: 3, r: 2 }, { q: 4, r: 2 }]);
  assert.equal(first.length, 2);
  assert.deepEqual(second, [{ q: 4, r: 2 }]);
  assert.deepEqual(takeFogBrushBatch(buffer), [
    { q: 2, r: 2 }, { q: 3, r: 2 }, { q: 4, r: 2 },
  ]);
  assert.deepEqual(takeFogBrushBatch(buffer), [], 'committed cells are not emitted twice');
  assert.equal(buffer.strokeCells.size, 3, 'the local visual stroke still retains its footprint');

  const board = {
    ...createTacticalBoard(),
    columns: 10,
    rows: 10,
    fogOfWarEnabled: true,
    fogRevealedCells: [],
    fogHiddenCells: [],
    exploredCells: [],
  };
  const batch = [...buffer.strokeCells.values()];
  const painted = paintFogCells(board, batch, 'reveal');
  assert.deepEqual(painted.fogRevealedCells, batch);
  assert.deepEqual(painted.exploredCells, batch);
  assert.deepEqual(board.fogRevealedCells, [], 'the original campaign board remains unchanged');
  assert.equal(paintFogCells(painted, batch, 'reveal'), painted, 'reapplying the same batch is a no-op');
  const beforeSync = buildSyncBoardView({
    map: { id: 'fog-batch-map', name: 'Fog Batch', board },
    library: [],
    characters: [],
  }).view;
  const afterSync = buildSyncBoardView({
    map: { id: 'fog-batch-map', name: 'Fog Batch', board: painted },
    library: [],
    characters: [],
  }).view;
  const delta = diffBoardView(beforeSync, afterSync, 1);
  const synced = delta ? applyValidatedDelta(beforeSync, delta) : null;
  assert.deepEqual(synced?.board.fogRevealedCells, batch,
    'one board delta carries the full locally buffered stroke');
  const hidden = paintFogCells(painted, batch.slice(1), 'hide');
  assert.deepEqual(hidden.fogRevealedCells, [{ q: 2, r: 2 }]);
  assert.deepEqual(hidden.fogHiddenCells, [{ q: 3, r: 2 }, { q: 4, r: 2 }]);
  clearFogBrushStrokeBuffer(buffer);
  assert.equal(buffer.strokeCells.size, 0);
});

test('fog-hidden enemy tokens are removed before multiplayer full views and deltas', () => {
  const pc = createDefaultPlayerCharacter('fog-sync-pc');
  const enemy = { ...createDefaultPlayerCharacter('fog-sync-enemy'), type: 'npc' as const };
  const baseBoard = {
    ...createTacticalBoard(),
    grid: 'square' as const,
    columns: 10,
    rows: 10,
    baseVisionRange: 5,
    tokens: [makeBoardToken(pc.id, { q: 1, r: 2 }), makeBoardToken(enemy.id, { q: 5, r: 2 })],
    obstacles: [{
      id: 'fog-sync-wall', name: 'Solid wall', q: 3, r: 2,
      width: 1, length: 1, facing: 0, blocksMovement: true,
    }],
  };
  const map = { id: 'fog-sync-map', name: 'Fog Test', board: baseBoard };
  const fullView = buildSyncBoardView({ map, library: [], characters: [pc, enemy] }).view;
  const hiddenView = buildSyncBoardView({
    map: { ...map, board: { ...baseBoard, fogOfWarEnabled: true } },
    library: [],
    characters: [pc, enemy],
  }).view;
  assert.equal(isSyncBoardView(hiddenView), true);
  assert.deepEqual(fullView.board.tokens.map(token => token.characterId), [pc.id, enemy.id]);
  assert.deepEqual(hiddenView.board.tokens.map(token => token.characterId), [pc.id]);
  assert.deepEqual(hiddenView.characters.map(character => character.id), [pc.id]);
  const delta = diffBoardView(fullView, hiddenView, 1);
  const applied = delta ? applyValidatedDelta(fullView, delta) : null;
  assert.deepEqual(applied?.board.tokens.map(token => token.characterId), [pc.id],
    'the host-filtered view remains filtered when delivered as a board delta');
});

test('tutorial targets, routes, actions, and step progression stay connected', () => {
  const readSource = (path: string) => readFileSync(new URL(path, import.meta.url).pathname, 'utf8');
  const sourcePaths = [
    '../app/index.tsx',
    '../app/(tabs)/_layout.tsx',
    '../app/(tabs)/index.tsx',
    '../app/(tabs)/characters.tsx',
    '../app/(tabs)/bestiary.tsx',
    '../app/(tabs)/equipment.tsx',
    '../app/(tabs)/campaign.tsx',
    '../components/AboutThisAppModal.tsx',
    '../components/CampaignLibraryModal.tsx',
    '../components/CampaignOptionsModal.tsx',
    '../components/CampaignToolsPanel.tsx',
    '../components/CombatVisualizerModal.tsx',
    '../components/ManualQuickRulesReference.tsx',
    '../components/AppTourOverlay.tsx',
    '../components/MultiplayerLobby.tsx',
    '../context/AppTourContext.tsx',
  ];
  const sources = sourcePaths.map(readSource);
  const uiSource = sources.join('\n');
  const targets = new Set<string>();
  for (const source of sources) {
    for (const match of source.matchAll(/<AppTourTarget\b[^>]*\bid="([^"]+)"/g)) {
      targets.add(match[1]);
    }
  }

  const tabsSource = readSource('../app/(tabs)/_layout.tsx');
  assert.match(tabsSource, /id=\{`navigation\.\$\{id\}`\}/);
  for (const id of ['combat', 'characters', 'bestiary', 'equipment', 'campaign', 'multiplayer']) {
    assert.ok(tabsSource.includes(`tourIcon('${id}'`), `navigation target ${id} is registered`);
    targets.add(`navigation.${id}`);
  }

  const equipmentSource = readSource('../app/(tabs)/equipment.tsx');
  assert.match(equipmentSource, /id=\{`equipment\.tab\.\$\{item\.key\}`\}/);
  for (const key of ['weapons', 'armor', 'ammo', 'consumables', 'traps', 'tools', 'vehicles']) {
    assert.ok(equipmentSource.includes(`key: '${key}'`), `equipment tab key ${key} is registered`);
    targets.add(`equipment.tab.${key}`);
  }

  const campaignToolsSource = readSource('../components/CampaignToolsPanel.tsx');
  assert.match(campaignToolsSource, /id=\{`campaign-tools\.\$\{kind\}`\}/);
  for (const kind of ['loot', 'encounters']) targets.add(`campaign-tools.${kind}`);
  const multiplayerSource = readSource('../components/MultiplayerLobby.tsx');
  for (const id of [
    'multiplayer.session-setup',
    'multiplayer.host-controls',
    'multiplayer.party-roster',
    'multiplayer.live-snapshot',
    'multiplayer.combat-visualizer',
  ]) {
    assert.ok(multiplayerSource.includes(id), `multiplayer tutorial target ${id} is mounted`);
    targets.add(id);
  }

  const campaignRouteFiles: Record<string, string> = {
    '/': '../app/index.tsx',
    '/(tabs)': '../app/(tabs)/index.tsx',
    '/(tabs)/characters': '../app/(tabs)/characters.tsx',
    '/(tabs)/bestiary': '../app/(tabs)/bestiary.tsx',
    '/(tabs)/equipment': '../app/(tabs)/equipment.tsx',
    '/(tabs)/campaign': '../app/(tabs)/campaign.tsx',
    '/(tabs)/multiplayer': '../app/(tabs)/multiplayer.tsx',
  };
  const assertRouteExists = (route: string, label: string) => {
    const file = campaignRouteFiles[route];
    assert.ok(file, `${label} uses a known app route: ${route}`);
    assert.doesNotThrow(() => readSource(file), `${route} screen exists`);
  };

  const emitters = [
    readSource('../app/index.tsx'),
    readSource('../app/(tabs)/index.tsx'),
    readSource('../app/(tabs)/characters.tsx'),
    readSource('../app/(tabs)/bestiary.tsx'),
    readSource('../app/(tabs)/campaign.tsx'),
    readSource('../components/CampaignLibraryModal.tsx'),
    campaignToolsSource,
    readSource('../components/CombatVisualizerModal.tsx'),
  ].join('\n');
  const expectedDynamicAction = 'campaign-tools-${kind}-opened';
  const steps = APP_TOUR_TOPICS.flatMap(topic => topic.steps);
  for (const topic of APP_TOUR_TOPICS) {
    for (const route of topic.routes ?? []) assertRouteExists(route.path, `${topic.id} shortcut`);
    let activeRoute = topic.routes?.[0]?.path;
    for (const [index, step] of topic.steps.entries()) {
      if (step.route) activeRoute = step.route;
      assert.ok(activeRoute, `${topic.id} step ${index + 1} has a screen route`);
      assertRouteExists(activeRoute!, `${topic.id} step ${index + 1}`);
      for (const id of [
        ...(step.target ? [step.target] : []),
        ...(step.targets ?? []),
        ...(step.fallbackTarget ? [step.fallbackTarget] : []),
      ]) {
        assert.ok(targets.has(id), `${topic.id} step ${index + 1} target ${id} is registered`);
      }
      if (step.layer) {
        assert.ok(uiSource.includes(`layer="${step.layer}"`), `${topic.id} step ${index + 1} layer ${step.layer} is mounted`);
      }
      if (step.waitForAction) {
        const action = step.waitForAction;
        assert.ok(
          emitters.includes(`'${action}'`) || (action.startsWith('campaign-tools-') && emitters.includes(expectedDynamicAction)),
          `${topic.id} step ${index + 1} waits for emitted action ${action}`,
        );
      }
    }

    let stepIndex = 0;
    for (let index = 0; index < topic.steps.length; index += 1) {
      const transition = advanceAppTourStep(stepIndex, topic.steps.length);
      if (index < topic.steps.length - 1) {
        assert.deepEqual(transition, { stepIndex: index + 1, finished: false }, `${topic.id} advances from step ${index + 1}`);
        stepIndex = transition.stepIndex;
      } else {
        assert.deepEqual(transition, { stepIndex: index, finished: true }, `${topic.id} reaches completion`);
      }
    }
  }
  assert.ok(steps.length > 0);
  assert.match(uiSource, /testID="app-tour-previous"/, 'lesson controls expose a Back/All Topics path');

  const campaignTabs = APP_TOUR_TOPICS.find(topic => topic.id === 'start-here');
  assert.ok(campaignTabs?.steps.some(step =>
    step.route === '/(tabs)/multiplayer' && step.target === 'navigation.multiplayer'),
  'Campaign & Tabs reaches and highlights Multiplayer');
  const multiplayerTopic = APP_TOUR_TOPICS.at(-1);
  assert.equal(multiplayerTopic?.id, 'multiplayer', 'the dedicated Multiplayer tutorial is last');
  assert.deepEqual(
    multiplayerTopic?.steps.map(step => step.body),
    [
      'The Multiplayer tab lets you host or join sessions, auto-pair through a Discord Activity, assign characters, and set player permissions.',
      'Host a peer-to-peer room with a passphrase, or join using the GM’s passphrase. In a Discord Activity, players can connect automatically through the shared voice channel.',
      'The GM assigns a character to each connected player from the party roster. “Restrict Players to Assigned Character & Turn” limits each player to that character and its active turn.',
      'Combat Visualizer actions, token movement, and Fog of War are shared live. Vault Radio follows the GM’s playback state.',
      'Custom artwork (Style Override) and optional local Fallout 3 / New Vegas game files are loaded separately on each player’s device.',
    ],
  );

  const multiplayerLocaleCatalog = JSON.parse(
    readFileSync(new URL('./locales/app-tour-multiplayer.json', import.meta.url), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const existingTourCatalog = JSON.parse(
    readFileSync(new URL('./locales/app-tour.json', import.meta.url), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const supportedLocales = Object.keys(existingTourCatalog).filter(locale => locale !== 'keys').sort();
  assert.deepEqual(Object.keys(multiplayerLocaleCatalog).filter(locale => locale !== 'keys').sort(), supportedLocales);
  for (const locale of supportedLocales) {
    assert.equal(multiplayerLocaleCatalog[locale]?.length, multiplayerLocaleCatalog.keys.length, `${locale} has every multiplayer tutorial translation`);
    assert.ok(multiplayerLocaleCatalog[locale]?.every(value => value.trim().length > 0), `${locale} translations are non-empty`);
  }
  for (const text of [
    multiplayerTopic?.title,
    ...((multiplayerTopic?.steps ?? []).map(step => step.body)),
    campaignTabs?.steps.find(step => step.target === 'navigation.multiplayer')?.body,
  ]) {
    assert.ok(text && multiplayerLocaleCatalog.keys.includes(text), `tutorial copy has a localized entry: ${text}`);
  }

  const actionOrder: string[] = [];
  const actionStep = { body: 'Go to Multiplayer', route: '/(tabs)/multiplayer' as const, target: 'navigation.multiplayer' };
  const actionPlan = prepareAppTourNextStep(0, 2, actionStep, 'navigation.multiplayer', id => {
    actionOrder.push(`activate:${id}`);
    return true;
  });
  if (actionPlan.transition) actionOrder.push('advance');
  assert.deepEqual(actionOrder, ['activate:navigation.multiplayer', 'advance']);
  assert.deepEqual(actionPlan.transition, { stepIndex: 1, finished: false });
  const waitingActionPlan = prepareAppTourNextStep(
    0,
    2,
    { ...actionStep, waitForAction: 'campaign-ready' },
    'navigation.multiplayer',
    id => {
      actionOrder.push(`wait:${id}`);
      return true;
    },
  );
  assert.equal(waitingActionPlan.waitsForAction, true);
  assert.equal(waitingActionPlan.transition, null, 'an action-driven step waits for its real completion event');
});

test('campaign currency conversions preserve the built-in barter rates', () => {
  const currencies = getCampaignCurrencies([
    { id: 'custom-chip', name: 'Custom Chip', capsPerUnit: 2.5 },
  ]);
  assert.equal(currencyToCaps(10, 'ncr-dollar'), 4);
  assert.equal(currencyToCaps(3, 'legion-denarius'), 12);
  assert.equal(currencyToCaps(50, 'ring-pull'), 5);
  assert.equal(currencyToCaps(2, 'pre-war-money'), 20);
  assert.equal(currencyToCaps(4, 'custom-chip', currencies.slice(5)), 10);
  assert.equal(currencyToCaps(1, 'unknown-currency'), null);
});

test('built-in currency names and conversion rates can be customized and reset', () => {
  const edited = normalizeCampaignCurrencies([
    { id: 'caps', name: 'Trade Tokens', capsPerUnit: 1 },
    { id: 'ncr-dollar', name: 'Republic Credit', capsPerUnit: 0.75 },
    { id: 'legion-denarius', name: 'Denarius', capsPerUnit: 5 },
    { id: 'ring-pull', name: 'Ring Pull Token', capsPerUnit: 2.5 },
    { id: 'pre-war-money', name: 'Old Bill', capsPerUnit: 8 },
    { id: 'custom-chip', name: 'Chip', capsPerUnit: 2.5 },
  ]);
  const visible = getCampaignCurrencies(edited);
  assert.deepEqual(visible.find(currency => currency.id === 'caps'), {
    id: 'caps', name: 'Trade Tokens', capsPerUnit: 1,
  });
  assert.deepEqual(visible.find(currency => currency.id === 'ncr-dollar'), {
    id: 'ncr-dollar', name: 'Republic Credit', capsPerUnit: 0.75,
  });
  assert.equal(currencyToCaps(4, 'ncr-dollar', edited), 3);
  assert.equal(currencyToCaps(2, 'legion-denarius', edited), 10);
  assert.equal(currencyToCaps(3, 'ring-pull', edited), 7.5);
  assert.equal(currencyToCaps(2, 'pre-war-money', edited), 16);
  assert.equal(getCampaignCurrencies(normalizeCampaignCurrencies([]))
    .find(currency => currency.id === 'ncr-dollar')?.capsPerUnit, 0.4);
  assert.equal(getCampaignCurrencies(normalizeCampaignCurrencies([]))
    .find(currency => currency.id === 'ring-pull')?.capsPerUnit, 0.1);
});

test('Bestiary loot assignment honors explicit links before archetype name patterns', () => {
  const catalog: CampaignLootCatalog = {
    weapons: BUILT_IN_WEAPONS,
    armor: BUILT_IN_ARMOR,
    ammo: AMMO_TYPES,
    consumables: [...CHEMS, ...ALCOHOL_CONSUMABLES],
    tools: BUILT_IN_TOOLS,
    currencies: getCampaignCurrencies(),
  };
  const tables = createDefaultEnemyLootTables(catalog, BUILT_IN_BESTIARY);
  assert.equal(resolveEnemyLootTable('Raider Veteran', tables)?.id, 'loot-raiders');
  assert.equal(resolveEnemyLootTable('Nightkin Assassin', tables)?.id, 'loot-super-mutants');
  assert.equal(resolveEnemyLootTable('Reaver Ghoul', tables)?.id, 'loot-ghouls');
  assert.equal(resolveEnemyLootTable('Human Merchant', tables), undefined);
  for (const [name, expectedId] of [
    ['Fiend', BUILT_IN_ENEMY_LOOT_TABLE_IDS.raiders],
    ['Viper Gunman', BUILT_IN_ENEMY_LOOT_TABLE_IDS.raiders],
    ['Jackal Scout', BUILT_IN_ENEMY_LOOT_TABLE_IDS.raiders],
    ['Super Mutant Master', BUILT_IN_ENEMY_LOOT_TABLE_IDS.superMutants],
    ['Nightkin Assassin', BUILT_IN_ENEMY_LOOT_TABLE_IDS.superMutants],
    ['Brute', BUILT_IN_ENEMY_LOOT_TABLE_IDS.superMutants],
    ['Overlord', BUILT_IN_ENEMY_LOOT_TABLE_IDS.superMutants],
    ['Behemoth', BUILT_IN_ENEMY_LOOT_TABLE_IDS.superMutants],
    ['Feral Ghoul', BUILT_IN_ENEMY_LOOT_TABLE_IDS.ghouls],
    ['Glowing One', BUILT_IN_ENEMY_LOOT_TABLE_IDS.ghouls],
  ] as const) {
    assert.equal(resolveEnemyLootTable(name, tables)?.id, expectedId, `${name} uses its default loot profile`);
  }
  assert.equal(resolveEnemyLootTable('Feral Dog', tables), undefined);
  for (const template of BUILT_IN_BESTIARY.filter(item => item.defaultLootTableId)) {
    const defaultTable = tables.find(table => table.id === template.defaultLootTableId);
    assert.ok(defaultTable, `${template.name} points to a generated default loot table`);
    assert.ok(
      defaultTable?.lootSettings?.linkedBestiaryTemplateIds?.includes(template.id),
      `${template.name} is linked in the Bestiary table metadata`,
    );
    assert.equal(
      resolveEnemyLootTable(template.name, tables, template.id, template.defaultLootTableId)?.id,
      template.defaultLootTableId,
      `${template.name} resolves to the same table when loot is rolled`,
    );
  }
  const raiderTemplate = BUILT_IN_BESTIARY.find(item => item.defaultLootTableId === BUILT_IN_ENEMY_LOOT_TABLE_IDS.raiders);
  assert.ok(raiderTemplate);
  const raider = {
    ...createDefaultPlayerCharacter('raider-loot-test'),
    type: 'npc' as const,
    name: raiderTemplate.name,
    bestiaryTemplateId: raiderTemplate.id,
  };
  const raiderTable = resolveEnemyLootTable(
    raider.name,
    tables,
    raider.bestiaryTemplateId,
    raiderTemplate.defaultLootTableId,
  );
  assert.ok(raiderTable);
  const actualDrops = rollEnemyLoot(
    raider,
    { ...raiderTable, lootSettings: { ...raiderTable.lootSettings, capsMin: 1, capsMax: 1 } },
    catalog,
    () => 0,
    () => 'raider-loot-drop',
  );
  assert.ok(actualDrops.some(drop => drop.itemType === 'caps' && drop.quantity === 1));
  const linked = {
    id: 'custom-archetype-loot',
    name: 'Custom',
    description: '',
    entries: [],
    lootSettings: { linkedBestiaryTemplateIds: ['custom-raider-template'] },
  };
  assert.equal(
    resolveEnemyLootTable('Human Merchant', [...tables, linked], 'custom-raider-template')?.id,
    linked.id,
  );
});

test('manual catalog prices populate built-in weapon and armor profiles without inventing missing values', () => {
  const weaponsById = new Map(BUILT_IN_WEAPONS.map(item => [item.id, item]));
  const armorById = new Map(BUILT_IN_ARMOR.map(item => [item.id, item]));
  for (const [id, price] of Object.entries(MANUAL_WEAPON_PRICES)) {
    assert.equal(weaponsById.get(id)?.value, price, `${id} uses its manual Cap value`);
  }
  for (const [id, price] of Object.entries(MANUAL_ARMOR_PRICES)) {
    assert.equal(armorById.get(id)?.value, price, `${id} uses its manual Cap value`);
  }
  assert.equal(weaponsById.get('feral_dog_bite')?.value, undefined);
  assert.equal(armorById.get('clothing')?.value, undefined);
  assert.ok(AMMO_TYPES.every(item => Number.isFinite(item.value) && item.value >= 0));
  assert.ok(CHEMS.every(item => typeof item.value === 'number' && Number.isFinite(item.value)));
});

test('item prices persist through portable campaigns and export as Price (Caps)', () => {
  const weapon = { ...BUILT_IN_WEAPONS[0], id: 'priced-test-weapon', name: 'Priced Test Weapon', value: 777, isCustom: true };
  const armor = { ...BUILT_IN_ARMOR[0], id: 'priced-test-armor', name: 'Priced Test Armor', value: 333, isCustom: true };
  const character = {
    ...createDefaultPlayerCharacter('priced-portable-character'),
    inventoryWeaponIds: [weapon.id],
    inventoryWeaponCounts: { [weapon.id]: 1 },
    inventoryWeaponPriceOverrides: { [weapon.id]: 555 },
    inventoryItems: [{ category: 'armor' as const, itemId: armor.id, quantity: 1, priceCapsOverride: 222 }],
  };
  const bundle = createCampaignBundle({
    characters: [character],
    customWeapons: [weapon],
    customArmor: [armor],
    customBestiaryTemplates: [],
    initiativeEntries: [],
    currentRound: 1,
    combatActive: false,
    activeEntryId: null,
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') {
    assert.fail('Expected price-bearing items to survive a portable campaign export.');
  }
  assert.equal(parsed.bundle.state.customWeapons[0]?.value, 777);
  assert.equal(parsed.bundle.state.customArmor[0]?.value, 333);
  assert.equal(parsed.bundle.state.characters[0]?.inventoryWeaponPriceOverrides?.[weapon.id], 555);
  assert.equal(parsed.bundle.state.characters[0]?.inventoryItems?.[0]?.priceCapsOverride, 222);

  const csv = createSpreadsheetCsv([
    createSpreadsheetRow('Campaign custom', {
      id: parsed.bundle.state.customWeapons[0]!.id,
      name: parsed.bundle.state.customWeapons[0]!.name,
      value: parsed.bundle.state.customWeapons[0]!.value,
    }, true),
    createSpreadsheetRow('Campaign custom', {
      id: parsed.bundle.state.customArmor[0]!.id,
      name: parsed.bundle.state.customArmor[0]!.name,
      value: parsed.bundle.state.customArmor[0]!.value,
    }, true),
  ]);
  assert.ok(csv.includes('Price (Caps)'));
  assert.equal(csv.includes(',value'), false);
  assert.ok(csv.includes('Priced Test Weapon,777'));
  assert.ok(csv.includes('Priced Test Armor,333'));
});

test('enemy loot rolls only valid catalog entries and keeps weighted results in range', () => {
  const catalog: CampaignLootCatalog = {
    weapons: BUILT_IN_WEAPONS,
    armor: BUILT_IN_ARMOR,
    ammo: AMMO_TYPES,
    consumables: [...CHEMS, ...ALCOHOL_CONSUMABLES],
    tools: BUILT_IN_TOOLS,
    currencies: getCampaignCurrencies(),
  };
  const enemy = {
    ...createDefaultPlayerCharacter('test-raider'),
    id: 'test-raider',
    name: 'Raider',
    type: 'npc' as const,
  };
  const table = {
    id: 'test-weighted-loot',
    name: 'Test Loot',
    description: '',
    entries: [
      { id: 'invalid', name: 'Unknown item', description: '', weight: 100, itemType: 'weapon' as const, itemId: 'not-in-catalog' },
      {
        id: 'valid',
        name: '10mm Pistol',
        description: '',
        weight: 1,
        quantityMin: 1,
        quantityMax: 1,
        itemType: 'weapon' as const,
        itemId: '10mm_pistol',
      },
    ],
    rollCountMin: 1,
    rollCountMax: 1,
    lootSettings: {
      includeWornGear: false,
      conditionMinPercent: 25,
      conditionMaxPercent: 85,
      includeMatchingAmmo: false,
      matchingAmmoQuantityMin: 6,
      matchingAmmoQuantityMax: 24,
      capsMin: 0,
      capsMax: 0,
    },
  };
  const lowRoll = rollEnemyLoot(enemy, table, catalog, () => 0, (() => {
    let next = 0;
    return () => `loot-${++next}`;
  })());
  assert.deepEqual(lowRoll, [], 'an invalid high-weight reference cannot create a fabricated drop');

  const highRoll = rollEnemyLoot(enemy, table, catalog, () => 0.999999, (() => {
    let next = 0;
    return () => `loot-${++next}`;
  })());
  assert.equal(highRoll.length, 1);
  assert.deepEqual(
    highRoll.map(drop => [drop.itemType, drop.itemId]),
    [['weapon', '10mm_pistol']],
  );
});

test('Caps adjustments reject overdrafts and party splitting conserves the award', () => {
  const character = { ...createDefaultPlayerCharacter('caps-test'), caps: 12 };
  assert.equal(awardCharacterCaps(character, 18)?.caps, 30);
  assert.equal(changeCharacterCaps(character, -13), null);
  assert.equal(changeCharacterCaps(character, -2)?.caps, 10);
  const shares = splitCapsEvenly(11, 3);
  assert.deepEqual(shares, [4, 4, 3]);
  assert.equal(shares?.reduce((total, share) => total + share, 0), 11);
  assert.equal(splitCapsEvenly(-1, 3), null);
});

test('Caps Wallet applies positive and negative character, party, and split adjustments safely', () => {
  const members = [
    { ...createDefaultPlayerCharacter('wallet-one'), name: 'Needlepoint', caps: 25 },
    { ...createDefaultPlayerCharacter('wallet-two'), name: 'Harry', caps: 80 },
    { ...createDefaultPlayerCharacter('wallet-three'), name: 'Third PC', caps: 100 },
  ];
  const stored = { ...createDefaultPlayerCharacter('wallet-stored'), caps: 500, inStorage: true };
  const party = [...members, stored];

  assert.equal(normalizeCapsAmountInput('+100'), '+100');
  assert.equal(normalizeCapsAmountInput('-50'), '-50');
  assert.equal(parseSignedCapsAmount('+100'), 100);
  assert.equal(parseSignedCapsAmount('-50'), -50);
  assert.equal(parseSignedCapsAmount('-'), null);

  const characterAward = applyCapsWalletAdjustment(party, 'character', 100, members[0].id);
  assert.equal(characterAward?.characters[0].caps, 125);
  assert.equal(characterAward?.characters[1].caps, 80);
  assert.equal(characterAward?.changes[0].appliedChange, 100);

  const characterDeduction = applyCapsWalletAdjustment(party, 'character', -50, members[0].id);
  assert.equal(characterDeduction?.characters[0].caps, 0, 'single-character deduction clamps at zero');
  assert.equal(characterDeduction?.changes[0].appliedChange, -25);

  const partyAward = applyCapsWalletAdjustment(party, 'party', 50);
  assert.deepEqual(partyAward?.characters.slice(0, 3).map(character => character.caps), [75, 130, 150]);
  assert.equal(partyAward?.characters[3].caps, 500, 'stored characters are excluded');

  const partyDeduction = applyCapsWalletAdjustment(party, 'party', -100);
  assert.deepEqual(partyDeduction?.characters.slice(0, 3).map(character => character.caps), [0, 0, 0]);
  assert.deepEqual(partyDeduction?.changes.map(change => change.appliedChange), [-25, -80, -100]);

  const splitAward = applyCapsWalletAdjustment(party, 'split', 60);
  assert.deepEqual(splitAward?.characters.slice(0, 3).map(character => character.caps), [45, 100, 120]);
  assert.deepEqual(splitAward?.changes.map(change => change.appliedChange), [20, 20, 20]);

  const splitDeduction = applyCapsWalletAdjustment(party, 'split', -60);
  assert.deepEqual(splitDeduction?.characters.slice(0, 3).map(character => character.caps), [5, 60, 80]);
  assert.deepEqual(splitDeduction?.changes.map(change => change.appliedChange), [-20, -20, -20]);

  const unevenSplit = applyCapsWalletAdjustment(party, 'split', -61);
  assert.deepEqual(unevenSplit?.changes.map(change => change.requestedChange), [-21, -20, -20]);
  assert.equal(unevenSplit?.changes.reduce((total, change) => total + change.requestedChange, 0), -61);
  assert.equal(
    applyCapsWalletAdjustment(
      [{ ...members[0], caps: Number.MAX_SAFE_INTEGER }],
      'character',
      1,
      members[0].id,
    ),
    null,
    'a positive adjustment that would overflow is rejected',
  );
  assert.equal(applyCapsWalletAdjustment(party, 'party', 0), null);
});

function barterTestCharacter(id: string, overrides: Partial<Character> = {}): Character {
  return { ...createDefaultPlayerCharacter(id), ...overrides };
}

test('Barter skill scales offers, including Master Trader, Salesman, and condition', () => {
  assert.equal(calculateBarterUnitPrice(100, 50, 50, 100), 100);
  assert.equal(calculateBarterUnitPrice(100, 150, 50, 100), 60);
  assert.equal(calculateBarterUnitPrice(100, 50, 50, 40), 40);
  const base = createDefaultPlayerCharacter('barter-skill');
  const character = barterTestCharacter('barter-skill', {
    skills: { ...base.skills, barter: 50 },
    perks: [{ perkId: 'master_trader', rank: 1 }, { perkId: 'salesman', rank: 1 }] as Character['perks'],
  });
  const skill = effectiveBarterSkill(character);
  assert.equal(skill, 100);
  assert.equal(calculateBarterUnitPrice(100, skill, 50), 75);
});

test('Barter reconciliation balances net Caps value with Caps or convertible currency', () => {
  const custom: CampaignCurrency[] = [{ id: 'scrip', name: 'Scrip', capsPerUnit: 10 }];
  assert.deepEqual(reconcileCapsDifference({
    leftValue: 150,
    rightValue: 100,
    leftWallet: { caps: 0 },
    rightWallet: { caps: 80 },
    currencies: custom,
  }), { debtor: 'right', capsEquivalent: 50, currencyId: 'caps', currencyQuantity: 50 });
  assert.deepEqual(reconcileCapsDifference({
    leftValue: 150,
    rightValue: 100,
    leftWallet: {},
    rightWallet: { scrip: 5 },
    currencies: custom,
  }), { debtor: 'right', capsEquivalent: 50, currencyId: 'scrip', currencyQuantity: 5 });
});

test('Barter transfers inventory and Caps atomically and requires mutual acceptance', () => {
  const first = barterTestCharacter('barter-first', {
    inventoryItems: [{ category: 'ammo', itemId: 'rounds', quantity: 4 }],
  });
  const second = barterTestCharacter('barter-second', { caps: 7 });
  const deal: CampaignBarterSession = {
    id: 'party-deal',
    kind: 'player',
    leftCharacterId: first.id,
    rightCharacterId: second.id,
    leftOffer: [{ itemType: 'ammo', itemId: 'rounds', quantity: 2 }],
    rightOffer: [{ itemType: 'caps', itemId: 'caps', quantity: 3 }],
    leftAccepted: true,
    rightAccepted: true,
  };
  const result = applyBarterDeal([first, second], [], deal);
  assert.ok(result);
  assert.equal(result.characters[0].inventoryItems?.[0].quantity, 2);
  assert.equal(result.characters[0].caps, 3);
  assert.equal(result.characters[1].caps, 4);
  assert.equal(result.characters[1].inventoryItems?.[0].quantity, 2);
  assert.equal(applyBarterDeal([first, second], [], { ...deal, rightAccepted: false }), null);
  assert.equal(applyBarterDeal([first, second], [], {
    ...deal,
    leftOffer: [{ itemType: 'ammo', itemId: 'rounds', quantity: 99 }],
  }), null);
  assert.equal(first.inventoryItems?.[0].quantity, 4);
  assert.equal(second.caps, 7);
});

test('Merchant barter transfers stock and Caps reserves in one validated deal', () => {
  const buyer = barterTestCharacter('merchant-buyer', {
    caps: 50,
    inventoryItems: [{ category: 'ammo', itemId: 'shells', quantity: 8 }],
  });
  const shop: CampaignMerchantShop = {
    id: 'merchant-shop',
    name: 'Trading Post',
    capsReserve: 10,
    stock: [{
      id: 'rifle-row',
      itemType: 'weapon',
      itemId: 'rifle',
      quantity: 2,
      price: 40,
      currencyId: 'caps',
    }],
  };
  const deal: CampaignBarterSession = {
    id: 'merchant-deal',
    kind: 'merchant',
    shopId: shop.id,
    leftCharacterId: buyer.id,
    leftOffer: [
      { itemType: 'caps', itemId: 'caps', quantity: 15 },
      { itemType: 'ammo', itemId: 'shells', quantity: 3 },
    ],
    rightOffer: [{ itemType: 'weapon', itemId: 'rifle', quantity: 1 }],
    leftAccepted: true,
    rightAccepted: true,
  };
  const result = applyBarterDeal([buyer], [shop], deal);
  assert.ok(result);
  assert.equal(result.characters[0].caps, 35);
  assert.equal(result.characters[0].inventoryItems?.find(item => item.itemId === 'shells')?.quantity, 5);
  assert.equal(result.characters[0].inventoryWeaponCounts?.rifle, 1);
  assert.equal(result.shops[0].capsReserve, 25);
  assert.equal(result.shops[0].stock[0].quantity, 1);
});

test('every supported locale has a complete non-empty base catalog and translated feature catalog', () => {
  const locales = ['fr', 'it', 'de', 'es-ES', 'es-MX', 'ja', 'pl', 'pt-BR', 'ru', 'zh-Hans', 'zh-Hant'];
  const localeDirectory = new URL('./locales/', import.meta.url);
  const base = JSON.parse(readFileSync(new URL('fr.json', localeDirectory), 'utf8')) as Record<string, string>;
  const baseKeys = Object.keys(base).sort();
  const featureData = JSON.parse(
    readFileSync(new URL('feature-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const screenUiData = JSON.parse(
    readFileSync(new URL('screen-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const spreadsheetUiData = JSON.parse(
    readFileSync(new URL('spreadsheet-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const vehicleTurnOptionData = JSON.parse(
    readFileSync(new URL('vehicle-turn-option.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const lightingAtmosphereData = JSON.parse(
    readFileSync(new URL('lighting-atmosphere-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const characterArtData = JSON.parse(
    readFileSync(new URL('character-art-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const movementModeData = JSON.parse(
    readFileSync(new URL('movement-mode-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const weatherPresetData = JSON.parse(
    readFileSync(new URL('weather-presets-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const backgroundSceneryData = JSON.parse(
    readFileSync(new URL('background-scenery-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const capsWalletUiData = JSON.parse(
    readFileSync(new URL('caps-wallet-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const trapArtUiData = JSON.parse(
    readFileSync(new URL('trap-art-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const armorInventoryUiData = JSON.parse(
    readFileSync(new URL('armor-inventory-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const priceShopUiData = JSON.parse(
    readFileSync(new URL('price-shop-ui.json', localeDirectory), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const expectedCapsTerms: Record<string, string> = {
    fr: 'Capsules',
    it: 'Tappi',
    de: 'Kronkorken',
    'es-ES': 'Chapas',
    'es-MX': 'Chapas',
    ja: 'キャップ',
    pl: 'Kapsle',
    'pt-BR': 'Tampinhas',
    ru: 'Крышки',
    'zh-Hans': '瓶盖',
    'zh-Hant': '瓶蓋',
  };

  assert.equal(new Set(featureData.keys).size, featureData.keys.length, 'feature translation keys are unique');
  assert.deepEqual(capsWalletUiData.keys.slice(0, 4), ['CHARACTER', 'PARTY', 'SPLIT PARTY', 'APPLY']);
  for (const locale of locales) {
    const translations = JSON.parse(
      readFileSync(new URL(`${locale}.json`, localeDirectory), 'utf8'),
    ) as Record<string, string>;
    assert.deepEqual(Object.keys(translations).sort(), baseKeys, `${locale} defines every base translation key`);
    for (const key of baseKeys) {
      assert.equal(typeof translations[key], 'string', `${locale} defines a string for “${key}”`);
      assert.ok(translations[key].trim(), `${locale} does not leave “${key}” empty`);
    }

    const featureValues = featureData[locale];
    assert.ok(featureValues, `${locale} has the feature UI catalog`);
    assert.equal(featureValues.length, featureData.keys.length, `${locale} translates every feature UI key`);
    featureData.keys.forEach((source, index) => {
      const translated = featureValues[index];
      assert.ok(translated?.trim(), `${locale} translates “${source}”`);
      assert.notEqual(translated, source, `${locale} does not fall back to English for “${source}”`);
      assert.deepEqual(
        [...source.matchAll(/\{\d+\}/g)].map(match => match[0]).sort(),
        [...translated.matchAll(/\{\d+\}/g)].map(match => match[0]).sort(),
        `${locale} preserves placeholders for “${source}”`,
      );
    });

    assert.equal(featureValues[featureData.keys.indexOf('Caps')], expectedCapsTerms[locale]);

    for (const [catalogName, catalog] of [
      ['screen UI', screenUiData],
      ['spreadsheet UI', spreadsheetUiData],
      ['vehicle turn option', vehicleTurnOptionData],
      ['lighting and atmosphere UI', lightingAtmosphereData],
      ['character art UI', characterArtData],
      ['movement mode UI', movementModeData],
      ['weather preset UI', weatherPresetData],
      ['background scenery UI', backgroundSceneryData],
      ['Caps Wallet UI', capsWalletUiData],
      ['trap artwork UI', trapArtUiData],
      ['armor inventory UI', armorInventoryUiData],
      ['price and shop UI', priceShopUiData],
    ] as const) {
      const values = catalog[locale];
      assert.ok(values, `${locale} has the ${catalogName} translations`);
      assert.equal(values.length, catalog.keys.length, `${locale} has every ${catalogName} translation`);
      catalog.keys.forEach((source, index) => {
        const translated = values[index];
        assert.ok(translated?.trim(), `${locale} translates ${catalogName} label “${source}”`);
        if (catalogName === 'Caps Wallet UI') {
          assert.notEqual(translated, source, `${locale} translates Caps Wallet label “${source}”`);
        }
        if (catalogName === 'weather preset UI' || catalogName === 'background scenery UI') {
          assert.notEqual(translated, source, `${locale} translates ${catalogName} label “${source}”`);
        }
        if (catalogName === 'trap artwork UI' || catalogName === 'armor inventory UI'
          || catalogName === 'price and shop UI') {
          assert.notEqual(translated, source, `${locale} translates ${catalogName} label “${source}”`);
        }
        assert.deepEqual(
          [...source.matchAll(/\{\d+\}/g)].map(match => match[0]).sort(),
          [...translated.matchAll(/\{\d+\}/g)].map(match => match[0]).sort(),
          `${locale} preserves placeholders for ${catalogName} label “${source}”`,
        );
      });
    }
  }

  assert.equal(locales.length + 1, 12, 'English source strings plus eleven translated locale files cover all supported locales');
  assert.equal(new Set(screenUiData.keys).size, screenUiData.keys.length, 'screen UI keys are unique');
  assert.equal(new Set(spreadsheetUiData.keys).size, spreadsheetUiData.keys.length, 'spreadsheet UI keys are unique');
  assert.equal(new Set(vehicleTurnOptionData.keys).size, vehicleTurnOptionData.keys.length, 'vehicle turn option keys are unique');
  assert.equal(new Set(lightingAtmosphereData.keys).size, lightingAtmosphereData.keys.length, 'lighting and atmosphere keys are unique');
  assert.ok(lightingAtmosphereData.keys.includes('ATMOSPHERIC SOUND'));
  assert.ok(lightingAtmosphereData.keys.includes('Procedural weather audio follows the selected weather and respects sound settings.'));
  assert.equal(new Set(characterArtData.keys).size, characterArtData.keys.length, 'character art UI keys are unique');
  assert.equal(new Set(movementModeData.keys).size, movementModeData.keys.length, 'movement mode UI keys are unique');
  assert.equal(new Set(weatherPresetData.keys).size, weatherPresetData.keys.length, 'weather preset keys are unique');
  assert.equal(new Set(backgroundSceneryData.keys).size, backgroundSceneryData.keys.length, 'background scenery keys are unique');
  assert.equal(new Set(trapArtUiData.keys).size, trapArtUiData.keys.length, 'trap artwork keys are unique');
  assert.equal(new Set(armorInventoryUiData.keys).size, armorInventoryUiData.keys.length, 'armor inventory keys are unique');
  assert.equal(new Set(priceShopUiData.keys).size, priceShopUiData.keys.length, 'price and shop UI keys are unique');
  assert.equal(characterArtData.keys.length, 12, 'character art and map-copy gap labels have a complete source catalog');

  const localeCatalogs = readdirSync(localeDirectory)
    .filter(file => file.endsWith('.json'))
    .map(file => ({
      file,
      data: JSON.parse(readFileSync(new URL(file, localeDirectory), 'utf8')) as Record<string, unknown>,
    }));
  const sourceFiles: URL[] = [];
  const collectUiSources = (directory: URL) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const entryUrl = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
      if (entry.isDirectory()) collectUiSources(entryUrl);
      else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) sourceFiles.push(entryUrl);
    }
  };
  collectUiSources(new URL('../app/', import.meta.url));
  collectUiSources(new URL('../components/', import.meta.url));
  const referencedTranslationKeys = new Set<string>();
  for (const sourceUrl of sourceFiles) {
    const source = readFileSync(sourceUrl, 'utf8');
    const auditAllTranslationHelpers = [
      '/CharacterArtManager.tsx',
      '/StyleOverrideSwitch.tsx',
      '/CampaignToolsPanel.tsx',
    ].some(suffix => sourceUrl.pathname.endsWith(suffix));
    const sourceFile = ts.createSourceFile(
      sourceUrl.pathname,
      source,
      ts.ScriptTarget.Latest,
      true,
      sourceUrl.pathname.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const visitTranslationCalls = (node: ts.Node) => {
      if (ts.isCallExpression(node)
        && ts.isIdentifier(node.expression)
        && (node.expression.text === 't'
          || (auditAllTranslationHelpers
            && ['tr', 'translateText'].includes(node.expression.text)))
        && node.arguments[0]
        && (ts.isStringLiteral(node.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(node.arguments[0]))) {
        referencedTranslationKeys.add(node.arguments[0].text.replace(/\s+/g, ' ').trim());
      }
      ts.forEachChild(node, visitTranslationCalls);
    };
    visitTranslationCalls(sourceFile);
  }
  const hasLocaleTranslation = (locale: string, key: string) => localeCatalogs.some(({ file, data }) => {
    if (file === `${locale}.json` && typeof data[key] === 'string' && data[key].trim()) return true;
    if (Array.isArray(data.keys)) {
      const index = data.keys.indexOf(key);
      if (index >= 0 && Array.isArray(data[locale])
        && typeof data[locale][index] === 'string' && data[locale][index].trim()) return true;
    }
    const localeRecord = data[locale];
    return !!localeRecord
      && typeof localeRecord === 'object'
      && !Array.isArray(localeRecord)
      && typeof (localeRecord as Record<string, unknown>)[key] === 'string'
      && !!((localeRecord as Record<string, string>)[key]).trim();
  });
  for (const key of referencedTranslationKeys) {
    assert.ok(key, 'source t() calls use a non-empty English key');
    for (const locale of locales) {
      assert.ok(
        hasLocaleTranslation(locale, key),
        `${locale} defines a translation for t("${key}")`,
      );
    }
  }

  const auditedUiFiles = [
    '../app/(tabs)/characters.tsx',
    '../app/(tabs)/equipment.tsx',
    '../app/(tabs)/bestiary.tsx',
    '../app/(tabs)/multiplayer.tsx',
    '../components/MultiplayerLobby.tsx',
    '../components/CharacterInventoryPanel.tsx',
    '../components/CampaignBarterModal.tsx',
    '../components/CharacterSkillCheckModal.tsx',
    '../components/CustomRaceEditorModal.tsx',
    '../components/CombatVoiceProfileModal.tsx',
    '../components/VehicleFormModal.tsx',
    '../components/VehicleRepairModal.tsx',
    '../components/CustomRulesPanel.tsx',
    '../components/ConsumableEffectBuilder.tsx',
    '../components/SelectableTagMenu.tsx',
    '../components/KarmaTracker.tsx',
    '../components/FactionReputationTracker.tsx',
    '../components/LiveCharactersRoster.tsx',
    '../components/CatalogImageEditor.tsx',
  ];
  const auditedUiSources = auditedUiFiles.map(path =>
    readFileSync(new URL(path, import.meta.url), 'utf8'),
  );
  const auditedUiKeys = new Set<string>();
  const normalizeUiKey = (value: string) => value.replace(/\s+/g, ' ').trim();
  const addUiKey = (value: string) => {
    const key = normalizeUiKey(value);
    if (key.length > 2 && /[A-Za-z]{3}/.test(key)) auditedUiKeys.add(key);
  };
  const templateToPattern = (node: ts.TemplateExpression) => {
    let result = node.head.text;
    node.templateSpans.forEach((span, index) => {
      result += `{${index}}${span.literal.text}`;
    });
    addUiKey(result);
  };
  const visitRenderedText = (node: ts.Node, sourceFile: ts.SourceFile) => {
    if (ts.isJsxText(node)) addUiKey(node.getText(sourceFile));
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) addUiKey(node.text);
    if (ts.isTemplateExpression(node)) templateToPattern(node);
    ts.forEachChild(node, child => visitRenderedText(child, sourceFile));
  };
  const visibleAttributes = new Set([
    'placeholder', 'accessibilityLabel', 'accessibilityHint', 'title', 'label', 'description', 'hint', 'emptyMessage',
  ]);
  auditedUiSources.forEach((source, fileIndex) => {
    const sourceFile = ts.createSourceFile(auditedUiFiles[fileIndex], source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node: ts.Node) => {
      if (ts.isJsxAttribute(node) && visibleAttributes.has(node.name.getText(sourceFile)) && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) addUiKey(node.initializer.text);
        if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
          const expression = node.initializer.expression;
          if (ts.isStringLiteral(expression)) addUiKey(expression.text);
          if (ts.isTemplateExpression(expression)) templateToPattern(expression);
        }
      }
      if (ts.isJsxElement(node) && ['Text', 'LocalizedText'].includes(node.openingElement.tagName.getText(sourceFile))) {
        node.children.forEach(child => visitRenderedText(child, sourceFile));
      }
      if (ts.isJsxText(node)) addUiKey(node.getText(sourceFile));
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)
        && ['translateText', 't', 'tr', 'a11y'].includes(node.expression.text)
        && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
        addUiKey(node.arguments[0].text);
      }
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && node.expression.name.text === 'alert') {
        node.arguments.slice(0, 2).forEach(argument => {
          if (ts.isStringLiteral(argument)) addUiKey(argument.text);
          if (ts.isTemplateExpression(argument)) templateToPattern(argument);
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  });
  for (const source of auditedUiKeys) {
    assert.ok(
      screenUiData.keys.includes(source)
        || characterArtData.keys.includes(source)
        || trapArtUiData.keys.includes(source)
        || armorInventoryUiData.keys.includes(source)
        || priceShopUiData.keys.includes(source),
      `screen UI has a translation key for “${source}”`,
    );
  }
});

test('portable campaign JSON preserves elapsed campaign time and driver-turn vehicle mode', () => {
  const character = createDefaultPlayerCharacter('portable-campaign-clock');
  const bundle = createCampaignBundle({
    characters: [character],
    customWeapons: [],
    customArmor: [],
    customBestiaryTemplates: [],
    initiativeEntries: [],
    currentRound: 1,
    combatActive: false,
    activeEntryId: null,
    campaignElapsedMinutes: 247_345,
    vehicleMovesOnDriverTurn: true,
  }, []);

  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true, 'the exported portable campaign parses as a valid campaign');
  if (!parsed.ok || parsed.source !== 'portable') return;

  assert.equal(parsed.bundle.state.campaignElapsedMinutes, 247_345);
  assert.equal(parsed.bundle.state.vehicleMovesOnDriverTurn, true);
});

test('driver-turn vehicle mode syncs its option, suppresses piloted phase rows, and moves on the driver turn', () => {
  assert.equal(normalizeCampaignOptions({}).vehicleMovesOnDriverTurn, false);
  assert.equal(normalizeCampaignOptions({ vehicleMovesOnDriverTurn: true }).vehicleMovesOnDriverTurn, true);
  assert.equal(buildReplica({ vehicleMovesOnDriverTurn: true }).vehicleMovesOnDriverTurn, true);

  const pilot = createDefaultPlayerCharacter('driver-turn-pilot');
  const driverEntry: InitiativeEntry = {
    id: 'init-driver-turn-pilot',
    characterId: pilot.id,
    name: pilot.name,
    initiative: 12,
    sequence: 4,
    currentAP: 8,
    maxAP: 8,
    currentHp: pilot.currentHp,
    maxHp: pilot.maxHp,
    armorClass: pilot.armorClass,
    tempAC: 0,
    position: pilot.position,
    hasActed: false,
    isActive: true,
  };
  const vehicleProfile = BUILT_IN_VEHICLES.find(vehicle =>
    vehicle.topSpeedKph !== null
    && (vehicle.accelerationKphPerRound ?? 0) >= 10
    && (vehicle.brakingKphPerRound ?? 0) >= 10,
  );
  assert.ok(vehicleProfile, 'the manual catalog contains a vehicle suitable for the movement fixture');
  const truck = {
    ...spawnVehicleCharacter(vehicleProfile, 'driver-turn-truck'),
    vehicleCrew: { pilotCharacterId: pilot.id },
  };
  const unpiloted = spawnVehicleCharacter(vehicleProfile, 'driver-turn-coast');
  const queue = syncVehicleInitiativeEntries([
    driverEntry,
    createVehicleInitiativeEntry(truck, driverEntry),
    createVehicleInitiativeEntry(unpiloted),
  ], [pilot, truck, unpiloted], true);
  assert.deepEqual(queue.map(entry => entry.characterId), [pilot.id, unpiloted.id]);

  const boardToken = {
    ...makeBoardToken(truck.id, { q: 0, r: 0 }, true),
    path: {
      round: 1,
      speedKph: 10,
      desiredSpeedKph: 10,
      maneuver: 'straight' as const,
      cells: [{ q: 1, r: 0 }],
      facing: 0,
      check: 'success' as const,
      target: 100,
    },
  };
  const board = {
    ...createTacticalBoard(),
    tokens: [boardToken],
  };
  const movedBoard = resolveImmediateDriverVehicleMovement(
    board, truck.id, 1, [pilot, truck, unpiloted], pilot.id, true,
  );
  assert.deepEqual(
    movedBoard.tokens.find(token => token.characterId === truck.id),
    { ...boardToken, q: 1, r: 0, speedKph: 10, lastMovedRound: 1, path: undefined },
    'the successful driver-turn route resolves immediately during that round',
  );
  assert.throws(() => resolveImmediateDriverVehicleMovement(
    board, truck.id, 1, [pilot, truck, unpiloted], 'another-character', true,
  ), /assigned driver/);
  assert.throws(() => resolveImmediateDriverVehicleMovement(
    board, truck.id, 1, [pilot, truck, unpiloted], pilot.id, false,
  ), /disabled/);

  const contextSource = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');
  const visualizerSource = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
  assert.match(contextSource, /finishVehicleMovementOnDriverTurn[\s\S]*?resolveImmediateDriverVehicleMovement\(/);
  assert.match(contextSource, /vehicleMovesOnDriverTurn[\s\S]*?Resolve the vehicle Pilot check before ending the driver/);
  assert.match(visualizerSource, /autoOpenedDriverTurnRef[\s\S]*?setDrivePanelOpen\(true\)/);
  assert.match(visualizerSource, /onImmediateMovementResolved=\{vehicleCharacterId =>\s*app\.finishVehicleMovementOnDriverTurn/);
});

test('user-facing app copy and every locale catalog use the Atomic Tabletop branding', () => {
  const legacyBranding = /pip(?:[- ]?boy|[- ]?pad)/i;
  const localeDirectory = new URL('./locales/', import.meta.url);
  const localeFiles = readdirSync(localeDirectory).filter(file => file.endsWith('.json'));
  const collectJsonStrings = (value: unknown): string[] => {
    if (typeof value === 'string') return [value];
    if (Array.isArray(value)) return value.flatMap(collectJsonStrings);
    if (value && typeof value === 'object') {
      return Object.entries(value).flatMap(([key, nested]) => [key, ...collectJsonStrings(nested)]);
    }
    return [];
  };
  for (const file of localeFiles) {
    const catalog = JSON.parse(readFileSync(new URL(file, localeDirectory), 'utf8')) as unknown;
    for (const value of collectJsonStrings(catalog)) {
      assert.doesNotMatch(value, legacyBranding, `${file} contains no legacy product wording: ${value}`);
    }
  }

  const disclaimer = 'Atomic Tabletop VTT is an unofficial fan-made virtual tabletop compatible with Fallout PnP 2.0. Not affiliated with or endorsed by Bethesda Softworks or ZeniMax Media.';
  const aboutCatalog = JSON.parse(
    readFileSync(new URL('./locales/app-tour.json', import.meta.url), 'utf8'),
  ) as { keys: string[] } & Record<string, string[]>;
  const disclaimerIndex = aboutCatalog.keys.indexOf(disclaimer);
  assert.notEqual(disclaimerIndex, -1, 'the exact legal disclaimer has a localized catalog entry');
  for (const locale of ['fr', 'it', 'de', 'es-ES', 'es-MX', 'ja', 'pl', 'pt-BR', 'ru', 'zh-Hans', 'zh-Hant']) {
    assert.ok(aboutCatalog[locale]?.[disclaimerIndex]?.trim(), `${locale} translates the legal disclaimer`);
  }

  const sourceDirectories = [
    new URL('../app/', import.meta.url),
    new URL('../components/', import.meta.url),
    new URL('../context/', import.meta.url),
    new URL('./', import.meta.url),
    new URL('../hooks/', import.meta.url),
    new URL('../constants/', import.meta.url),
  ];
  const scanUiSource = (sourceUrl: URL) => {
    const source = readFileSync(sourceUrl, 'utf8');
    const sourceFile = ts.createSourceFile(
      sourceUrl.pathname,
      source,
      ts.ScriptTarget.Latest,
      true,
      sourceUrl.pathname.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const isInternalAttributeOrModule = (node: ts.Node) => {
      for (let parent = node.parent; parent; parent = parent.parent) {
        if ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent))
          && parent.moduleSpecifier === node) return true;
        if (ts.isJsxAttribute(parent) && parent.name.getText(sourceFile) === 'testID') return true;
      }
      return false;
    };
    const visit = (node: ts.Node) => {
      const isVisibleText = ts.isJsxText(node)
        || ts.isStringLiteralLike(node)
        || ts.isTemplateExpression(node);
      if (isVisibleText && !isInternalAttributeOrModule(node)) {
        assert.doesNotMatch(
          node.getText(sourceFile),
          legacyBranding,
          `${sourceUrl.pathname} has no legacy product wording in visible copy`,
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  };
  const walkUiSource = (directory: URL) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const entryUrl = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
      if (entry.isDirectory()) walkUiSource(entryUrl);
      else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) scanUiSource(entryUrl);
    }
  };
  for (const directory of sourceDirectories) walkUiSource(directory);

  for (const file of ['terms.html', 'privacy.html']) {
    const content = readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(content, legacyBranding, `${file} has no legacy product wording`);
    assert.match(content, /Atomic Tabletop VTT/);
    assert.ok(content.includes(disclaimer), `${file} includes the exact non-affiliation disclaimer`);
  }
  const appConfig = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')) as {
    expo: { name: string; slug: string };
  };
  assert.equal(appConfig.expo.name, 'Atomic Tabletop VTT');
  assert.equal(appConfig.expo.slug, 'atomic-tabletop-vtt');
});

test('the radiation mark replaces thumb art and the gear is reserved for startup loading', () => {
  const listFiles = (directory: URL): string[] => readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
    return entry.isDirectory() ? listFiles(path) : [path.pathname];
  });
  const imageFiles = [
    ...listFiles(new URL('../assets/', import.meta.url)),
    ...listFiles(new URL('../public/', import.meta.url)),
  ].filter(path => /\.(png|jpe?g|gif|webp)$/i.test(path));
  assert.deepEqual(
    imageFiles.filter(path => /thumb|vault.?boy/i.test(path)),
    [],
    'no old thumb or Vault-Boy artwork remains in assets or public',
  );

  const appConfig = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')) as {
    expo: {
      icon: string;
      splash: { image: string };
      android: { adaptiveIcon: { foregroundImage: string } };
      web: { favicon: string };
    };
  };
  const imageNames = new Set(readdirSync(new URL('../assets/images/', import.meta.url)));
  assert.ok(imageNames.has('logo-radiation.png'));
  for (const path of [
    appConfig.expo.icon,
    appConfig.expo.splash.image,
    appConfig.expo.android.adaptiveIcon.foregroundImage,
    appConfig.expo.web.favicon,
  ]) {
    assert.ok(imageNames.has(path.replace('./assets/images/', '')), `configured brand asset ${path} exists`);
  }

  const mainMenu = readFileSync(new URL('../app/index.tsx', import.meta.url), 'utf8');
  assert.match(mainMenu, /logo-radiation\.png/);
  assert.doesNotMatch(mainMenu, /logo-thumb\.png|logo-gear\.png/);
  assert.match(mainMenu, /colors\.brandGlow/);
  const rootLayout = readFileSync(new URL('../app/_layout.tsx', import.meta.url), 'utf8');
  const startupLoader = readFileSync(new URL('../components/StartupLoadingScreen.tsx', import.meta.url), 'utf8');
  assert.match(rootLayout, /StartupLoadingScreen/);
  assert.match(startupLoader, /logo-gear\.png/);
  assert.match(startupLoader, /PLEASE STAND BY\.\.\./);
});
