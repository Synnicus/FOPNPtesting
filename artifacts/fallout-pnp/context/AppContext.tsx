import { guardAppActions } from '@/data/playerPermissions';
import { requestReplicaEndTurn, subscribeReplica, uploadReplicaPatch } from '@/data/replicaBridge';
import { applyPlayerPatch as mergePlayerPatch, computePlayerPatch, type PlayerStatePatch, type ReplicaSlice } from '@/data/replicaState';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  compactCampaignSnapshotState,
  createCampaignAutoBackup,
  createCampaignSaveAttemptTracker,
  listCampaignAutoBackups,
  loadCampaignSnapshot,
  restoreCampaignBoardAppearances,
  saveCampaignSnapshot,
  type CampaignAutoBackup,
  type CampaignAutoBackupReason,
} from '@/data/campaignPersistence';
import {
  createTacticalBoard, isTacticalBoard, isTacticalMapCollection, crewLinksForCharacters, MAX_TACTICAL_MAPS,
  MAX_BOARD_ASSET_LENGTH, MAX_BOARD_TOTAL_ASSETS, MAX_OBSTACLE_IMAGE_LENGTH, MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS,
  obstacleLibraryReferencesValidInCampaign, migratePremadeObstacleHeightsInCampaign,
  planWalking, boardTokenFor, makeBoardToken, facingToward,
  clearPendingVehicleCollisionForStoredVehicle,
  movementObstacleOnPath, resolveDrivingVehicleTurn, resolveImmediateDriverVehicleMovement,
  walkingPathCells, isCharacterBoardAppearance,
  nextVehiclePathCollision, isObstacleLibrary, previewFreeWalking, type ObstacleLibrary, type TacticalBoard, type TacticalMap,
  type BoardCell, type VehicleCollisionEvent,
} from '@/data/tacticalBoard';
import { Platform } from 'react-native';
import { Directory, Paths } from 'expo-file-system';
import { CampaignBarterSession, Character, CharacterInventoryCategory, CharacterPerk, CombatLogEntry, InitiativeEntry, Injury, PositionType, SPECIALStats, Weapon, Armor, WeaponAmmoState, ActiveEffect, BestiaryTemplate, VehicleProfile, CampaignMap, CampaignTable, CampaignRaceTag, CampaignChemTag, CampaignRuleTag, CampaignRuleTagUsageCounts, CampaignStatusDefinition, CampaignStatusUsageCounts, CustomPerkDefinition, CustomRaceDefinition, CustomWeaponMod, CustomConsumable, CustomToolProfile, SkillType, CustomCombatVoiceProfile, CustomCombatWeaponSoundProfile, CatalogPortraitSelection, CatalogPortraitSettings, CampaignCurrency, CampaignLootBatch, CampaignMerchantShop, CampaignLootDrop, EMPTY_NATURAL_PROTECTION, PortableCampaignStateFields } from '@/context/types';
import { BUILT_IN_WEAPONS, getWeaponAttackModes, getWeaponHands } from '@/data/weapons';
import { BUILT_IN_ARMOR } from '@/data/armor';
import { calcBaseSkills, calcMaxHP } from '@/data/derived';
import {
  advanceCampaignClock,
  CAMPAIGN_MINUTES_PER_HOUR,
  removeOnePoisonDose,
  scheduleActiveEffect,
  schedulePoisonEffect,
  scheduleRadAway,
  startWithdrawalForAddiction,
  syncRadiationTimeEvents,
} from '@/data/campaignTime';
import {
  applyCapsWalletAdjustment as calculateCapsWalletAdjustment,
  awardCharacterCaps,
  changeCharacterCaps,
  isValidCharacterCaps,
  splitCapsEvenly,
  type CapsWalletMode,
} from '@/data/campaignCaps';
import { BUILT_IN_CURRENCIES, getCampaignCurrencies, normalizeCampaignCurrencies } from '@/data/currencies';
import { createDefaultEnemyLootTables, rollEnemyLoot, resolveEnemyLootTable, type CampaignLootCatalog } from '@/data/campaignLoot';
import { applyBarterDeal, isValidCampaignMerchantShops, normalizeCampaignMerchantShops } from '@/data/campaignCommerce';
import { calculateBarterUnitPrice, effectiveBarterSkill } from '@/data/barter';
import {
  applyEncounterPreset,
  createEncounterPreset,
  isEncounterPreset,
  type EncounterPreset,
  type EncounterPresetLoadMode,
} from '@/data/encounterPresets';
import { clampConditionBoxes, CONDITION_BOXES_MAX, markConditionSemanticsV2, migrateConditionSemantics, restorePremadeWeaponCondition } from '@/data/condition';
import { computeModEffects } from '@/data/mods';
import { computeCustomWeaponModEffects, countCampaignRuleTagUsage, countCampaignStatusUsage, recoverMissingCustomGearTagLabels, retainReferencedCampaignStatuses } from '@/data/customRules';
import { isCampaignStatusDefinition, normalizeCharacterAddictions, rememberDeletedChemName, resolveHpChange, setCharacterAddiction } from '@/data/conditions';
import { updateExploredFogCells } from '@/data/fogOfWar';
import { discardLoadedAmmoForDeletedType, spendLoadedAmmo } from '@/data/ammo';
import {
  getBuiltInRaceTagId, getCharacterRaceDefinition, preserveRemovedCustomRaceProfiles, validateCustomRace,
} from '@/data/races';
import { resolveArmorAwareSheet, resolveGasExposureResistances } from '@/data/armorEffects';
import { computeInjurySkillPenalty } from '@/data/injuries';
import { applyTightNutsRepairHealing } from '@/data/traitRules';
import { addArmorWear, ARMOR_MAX_HITS, normalizeArmorCondition, wornArmor } from '@/data/armorCondition';
import { applyEquipmentDamage } from '@/data/equipmentDamage';
import {
  getInventoryItemQuantity,
  consumeInventoryItem,
  useCustomToolForAutomaticSuccess as consumeCustomToolCharge,
  useCarriedInventoryItem,
  normalizeCharacterInventory,
  removeAmmoReserveStack,
  provisionNpcAmmo,
  migrateAmmoWeightProfiles,
  setInventoryItemQuantity,
} from '@/data/inventory';
import {
  createVehicleInitiativeEntry, sortInitiativeEntries, syncInitiativeEntriesForCharacters, syncInitiativeEntrySheet,
  syncVehicleInitiativeEntries,
} from '@/data/initiativeSync';
import {
  BUILT_IN_BESTIARY,
  getBestiaryTemplateRaceTagIds,
  normalizeCustomTemplateArmorClass,
  resolveBestiaryTemplates,
  shouldMigrateSpawnedNpcArmorClass,
} from '@/data/bestiary';
import { isBestiaryTemplateRecord } from '@/data/portableExports';
import type { PortableCharacterBundle } from '@/data/portableExports';
import {
  applyPortableCharacterBundle,
  type CharacterSoundProfileChoices,
} from '@/data/characterImportTransaction';
import { AP_COSTS } from '@/data/apCosts';
import { applyRabidKillAPReward } from '@/data/combatRewards';
import {
  advanceCombatSkillTurn,
  advanceKnockoutTimer,
  applyHealFallenOutcome,
  applyRobotRepairHealing,
  armorOnlyArmorClass,
  canUseHealFallenSkill,
  cancelPendingActionsForRemovedCharacters,
  getHealFallenAPCost,
  isHealFallenTarget,
  isRevivedAPRestricted,
  planTimedSkillAP,
  resolveCombatSkillOutcome,
  type CombatSkillReceipt,
  type CompleteHealFallenRequest,
  type HealFallenRequest,
  type RobotRepairHealingRequest,
  type TimedCombatSkillAction,
  type TimedSkillActionRequest,
} from '@/data/combatSkills';

// Effective max AP for a character: derived max plus active chem apMod
// (Jet grants +2 AP, etc.). Floor 1 so a crashing chem never zeroes AP.
// When a knocked-out combatant's own turn begins, one KO turn elapses; they
// wake once the counter runs out (position stays prone until they Get Up).
import { computeEffectModifiers, effectiveSpecial } from '@/data/effects';
import { computeDefensivePerkBonuses, resolveDamagePipeline } from '@/data/attackResolution';
import { getPerkById } from '@/data/perks';
import { migrateLegacyTraitPerks } from '@/data/legacyPerkMigration';
import {
  advanceAreaEffect,
  AreaAttack,
  AreaResolution,
  isValidAreaProfileRangeOverrides,
  normalizeAreaProfileRangeOverrides,
  pruneAreaProfileRangeOverrides,
  resolveAreaTarget,
  resolveAreaZoneTarget,
  type AreaProfileRangeOverrides,
} from '@/data/areaEffects';
import { consolidatePoisonedEffects } from '@/data/poisonEffects';
import { clearUnconsciousness, setUnconsciousness } from '@/data/unconsciousness';
import { AMMO_TYPES, filterCompatibleAmmoIds, reconcileLoadedAmmoForWeaponCompatibility, resolveEquippedAmmoTypeId, sanitizeAmmoWeightProfiles, sanitizeCustomAmmoCatalog, validateCustomAmmo, type AmmoType, type AmmoWeightProfile } from '@/data/ammo';
import { BUILT_IN_TOOLS } from '@/data/tools';
import { ALCOHOL_CONSUMABLES, CHEMS } from '@/data/chems';
import { sanitizeCustomAreaEffects } from '@/data/customAreaEffects';
import {
  getInProgressPortraitImportDirectories,
  planPortraitImportCleanup,
  PORTRAIT_IMPORT_DIRECTORY_PREFIX,
} from '@/data/portraitStorageCleanup';
import {
  applyGhoulRaceChange,
  applyGhoulRadiationRuleChange,
  applyRadiationGain,
  ghoulRadiationHealingDivisor,
  isValidGhoulRadiationHealingRemainder,
  normalizeRadiation,
  type GhoulRadiationHealingOption,
} from '@/data/radiation';
import { normalizeKarmaFields } from '@/data/karma';
import { normalizeFactionReputations } from '@/data/factionReputation';
import { isCustomCombatVoiceProfile, isCustomCombatVoiceProfileCollection } from '@/data/combatVoiceProfiles';
import { isCustomCombatWeaponSoundProfile, isCustomCombatWeaponSoundProfileCollection } from '@/data/combatWeaponSoundProfiles';
import {
  applyVehicleBlastDamage,
  applyVehicleSystemDamage,
  isVehicleSystemElectronic,
  normalizePendingVehicleTreadCrashes,
  normalizeVehicleTreadCrashResolution,
  resolveVehiclePerformance,
  vehicleTreadsOperational,
  type VehicleTreadCrashEvent,
  type VehicleTreadCrashResolution,
} from '@/data/vehicles';
import { BUILT_IN_VEHICLES } from '@/data/vehicles';
import { assignVehicleSeatExclusive, findVehicleCrewAssignment } from '@/components/tactical/crew';
import {
  DEFAULT_CAMPAIGN_OPTIONS,
  normalizeCampaignOptions,
  type CampaignOptions,
  type CampaignVisualTheme,
} from '@/data/campaignOptions';
import { normalizeCampaignMap, normalizeCampaignTable } from '@/data/campaignTools';
import {
  DEFAULT_RADIO_STATION_ID,
  DEFAULT_RADIO_STATIONS,
  isRadioStationRecord,
  normalizeRadioStations,
  type RadioStation,
} from '@/data/radioStations';
import {
  normalizeCustomPerkTagLabels,
  normalizeCustomWeaponModTagLabels,
  snapshotSelectedChemTagLabels,
  snapshotSelectedRuleTagLabels,
  validateCustomPerk,
  validateCustomWeaponMod,
} from '@/data/customRules';
import { isCustomConsumableRecord, sanitizeCustomConsumables, validateCustomConsumable } from '@/data/consumables';
import { addCarriedToolProtectionBonuses, getCarriedToolDefensiveBuffs, isCustomToolProfile, sanitizeCustomTools, validateCustomTool } from '@/data/tools';
import {
  isCatalogImageDataUri,
  normalizeCatalogPortraitMap,
  normalizeCatalogPortraitSettings,
  normalizeCatalogPortraitSettingsMap,
} from '@/data/catalogImages';

function cleanupUnreferencedPortraitImports(activePortraitUris: ReadonlySet<string>): void {
  if (Platform.OS === 'web') return;

  try {
    const directoryByUri = new Map<string, Directory>();
    const itemByUri = new Map<string, ReturnType<Directory['list']>[number]>();
    const snapshots = Paths.document.list()
      .filter((entry): entry is Directory => entry instanceof Directory)
      .filter(directory => directory.name.startsWith(PORTRAIT_IMPORT_DIRECTORY_PREFIX))
      .flatMap(directory => {
        try {
          const contents = directory.list();
          directoryByUri.set(directory.uri, directory);
          for (const item of contents) itemByUri.set(item.uri, item);
          return [{
            uri: directory.uri,
            name: directory.name,
            contentUris: contents.map(item => item.uri),
          }];
        } catch (error) {
          console.warn(`Could not inspect imported portrait folder ${directory.uri}.`, error);
          return [];
        }
      });
    const plan = planPortraitImportCleanup(
      snapshots,
      activePortraitUris,
      getInProgressPortraitImportDirectories(),
    );

    for (const uri of plan.contentUris) {
      try {
        itemByUri.get(uri)?.delete();
      } catch (error) {
        console.warn(`Could not remove unreferenced imported portrait ${uri}.`, error);
      }
    }
    for (const uri of plan.directoryUris) {
      try {
        const directory = directoryByUri.get(uri);
        if (directory?.exists) directory.delete();
      } catch (error) {
        console.warn(`Could not remove unreferenced imported portrait folder ${uri}.`, error);
      }
    }
  } catch (error) {
    console.warn('Could not scan imported portrait folders for cleanup.', error);
  }
}

function koTick<T extends { currentHp: number; isKnockedOut: boolean; knockOutRoundsLeft: number }>(c: T): T {
  return advanceKnockoutTimer(c);
}

function statusTick(c: Character, allArmor: Armor[]): { character: Character; damage: number } {
  const knocked = koTick(c);
  let damage = 0;
  const areaEffects = (knocked.areaEffects ?? []).flatMap(effect => {
    const raw = Array.from({ length: effect.damageDieCount }, () => Math.floor(Math.random() * effect.damageDie) + 1)
      .reduce((sum, roll) => sum + roll, effect.damageBonus);
    const { bodyArmor: body, helmet } = wornArmor(knocked, allArmor);
    const cap = effect.damageType.charAt(0).toUpperCase() + effect.damageType.slice(1);
    const dt = ((body?.[`dt${cap}` as keyof Armor] as number) ?? 0) + ((helmet?.[`dt${cap}` as keyof Armor] as number) ?? 0);
    const dr = Math.min(90, ((body?.[`dr${cap}` as keyof Armor] as number) ?? 0) + ((helmet?.[`dr${cap}` as keyof Armor] as number) ?? 0));
    const naturalDT = (knocked.naturalProtection?.[`dt${cap}` as keyof typeof knocked.naturalProtection] as number) ?? 0;
    const naturalDR = (knocked.naturalProtection?.[`dr${cap}` as keyof typeof knocked.naturalProtection] as number) ?? 0;
    const afterDT = Math.max(0, raw - dt - naturalDT);
    damage += Math.max(0, Math.round(afterDT * (1 - Math.min(90, dr + naturalDR) / 100)));
    const advanced = advanceAreaEffect(effect);
    return advanced ? [advanced] : [];
  });
  const currentHp = Math.max(0, knocked.currentHp - damage);
  return {
    character: {
      ...knocked, currentHp, areaEffects,
      // A character reduced to zero by an end-turn hazard remains unconscious.
      ...(currentHp <= 0 ? { isKnockedOut: true } : {}),
    },
    damage,
  };
}

function resolveCharacterArmorSheet(
  c: Character,
  allArmor: readonly Armor[],
  includeTempAC = false,
  hardcoreRadiationRules = false,
  mutantGhoulRadiationRules = false,
  ghoulRadiationHealingOption: GhoulRadiationHealingOption = 1,
  carriedToolDefensiveBuffs?: Parameters<typeof resolveArmorAwareSheet>[0]['carriedToolDefensiveBuffs'],
) {
  const race = getCharacterRaceDefinition(c);
  const sheet = resolveArmorAwareSheet({
    special: c.special,
    skills: c.skills,
    taggedSkills: c.taggedSkills,
    traits: c.traits,
    perks: c.perks,
    conditions: c.conditions,
    addictions: c.addictions,
    effects: c.effects,
    raceBounds: race ? { min: race.specialMin, max: race.specialMax } : undefined,
    raceDefinition: race,
    nightPersonPeriod: c.nightPersonPeriod,
    racialNaturalArmorClass: race?.naturalACBonus,
    naturalArmorClass: c.naturalProtection?.armorClass,
    manualDerivedStats: c.manualDerivedStats,
    usesDerivedArmorClass: c.usesDerivedArmorClass,
    tempAC: includeTempAC ? c.tempAC : 0,
    radiationResistance: c.radiationResistance,
    gasResistance: c.gasResistance,
    wearingGasMask: c.wearingGasMask,
    poisonResistance: c.poisonResistance,
    electricityResistance: c.electricityResistance,
    carriedToolDefensiveBuffs,
    accumulatedRadiation: c.accumulatedRadiation,
    hardcoreRadiationRules,
    raceId: c.race,
    mutantGhoulRadiationRules,
    ghoulRadiationHealingOption,
    equippedBodyArmorId: c.equippedBodyArmorId,
    equippedHelmetId: c.equippedHelmetId,
    armorConditionStates: c.armorConditionStates,
    allArmor,
  });
  // The manual removes every AC source except worn armor while a GM-timed
  // skill is underway. This intentionally excludes Agility, unused AP, perks,
  // and temporary AC.
  return c.combatDefenseSuppressed
    ? { ...sheet, armorClass: armorOnlyArmorClass([sheet.bodyArmor?.acBonus ?? 0, sheet.helmet?.acBonus ?? 0]) }
    : sheet;
}

function applyCharacterRadiationGain(
  character: Character,
  amount: number,
  mutantGhoulRadiationRules: boolean,
  ghoulRadiationHealingOption: GhoulRadiationHealingOption,
): Pick<Character, 'accumulatedRadiation' | 'currentHp' | 'ghoulRadiationHealingRemainder'> {
  const healingDivisor = ghoulRadiationHealingDivisor(character.race, {
    mutantGhoulRadiationRules,
    ghoulRadiationHealingOption,
  });
  return applyRadiationGain(character, amount, character.maxHp, healingDivisor);
}

function discardNonGhoulRadiationHealingProgress<T extends Character>(character: T): T {
  if (character.race === 'ghoul' || character.ghoulRadiationHealingRemainder === undefined) return character;
  return { ...character, ghoulRadiationHealingRemainder: undefined };
}

function charMaxAP(
  c: Character,
  allArmor: readonly Armor[],
  hardcoreRadiationRules = false,
  mutantGhoulRadiationRules = false,
  ghoulRadiationHealingOption: GhoulRadiationHealingOption = 1,
): number {
  return resolveCharacterArmorSheet(
    c, allArmor, false, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption,
  ).maxAP;
}

function effectiveCombatSkillValue(
  c: Character,
  skill: keyof Character['skills'],
  allArmor: readonly Armor[],
  hardcoreRadiationRules = false,
  mutantGhoulRadiationRules = false,
  ghoulRadiationHealingOption: GhoulRadiationHealingOption = 1,
): number {
  const sheetValue = resolveCharacterArmorSheet(
    c, allArmor, false, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption,
  ).effectiveSkills[skill];
  const injuryPenalty = computeInjurySkillPenalty(c, skill);
  return Math.max(0, sheetValue + injuryPenalty);
}

/** Mirror live character state into linked initiative entries after an atomic
 * combat-skill transaction or turn transition. */
function syncCombatSkillInitiative(
  entries: InitiativeEntry[],
  characters: Character[],
  allArmor: readonly Armor[],
  hardcoreRadiationRules = false,
  mutantGhoulRadiationRules = false,
  ghoulRadiationHealingOption: GhoulRadiationHealingOption = 1,
  vehicleMovesOnDriverTurn = false,
): InitiativeEntry[] {
  return syncVehicleInitiativeEntries(entries.map(entry => {
    const character = entry.characterId ? characters.find(candidate => candidate.id === entry.characterId) : undefined;
    if (!character) return entry;
    if (entry.turnKind === 'vehicle') {
      return {
        ...entry,
        currentAP: 0,
        maxAP: 0,
        currentHp: character.currentHp,
        maxHp: character.maxHp,
        armorClass: character.vehicle?.armorClass ?? character.armorClass,
        tempAC: 0,
        position: character.position,
      };
    }
    const sheet = resolveCharacterArmorSheet(
      character, allArmor, false, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption,
    );
    return {
      ...entry,
      currentAP: character.currentAP,
      maxAP: sheet.maxAP,
      currentHp: character.currentHp,
      maxHp: character.maxHp,
      armorClass: sheet.armorClass,
      tempAC: character.tempAC,
      position: character.position,
    };
  }), characters, vehicleMovesOnDriverTurn);
}

/** Remove actions whose actor or target disappeared, then release any affected
 * actor whose remaining action list no longer needs the defense penalty. */
function cancelActionsForCharacterIds(
  characters: Character[],
  pendingActions: TimedCombatSkillAction[],
  removedCharacterIds: ReadonlySet<string>,
): { characters: Character[]; pendingActions: TimedCombatSkillAction[] } {
  const result = cancelPendingActionsForRemovedCharacters(characters, pendingActions, removedCharacterIds);
  return { characters: result.combatants, pendingActions: result.pendingActions };
}

/** Effective magazine size after mod magazineMult (extended/drum mags etc.). */
function effectiveMagazineSize(weapon: Weapon, customMods: readonly CustomWeaponMod[] = []): number {
  if (weapon.magazineSize <= 0) return weapon.magazineSize;
  const eff = computeModEffects(weapon.mods ?? []);
  const custom = computeCustomWeaponModEffects(weapon.mods ?? [], [...customMods], weapon);
  return Math.round(weapon.magazineSize * (eff.magazineMult ?? 1) * custom.magazineMult);
}

function normalizeCharacterAmmoStates(
  character: Character,
  allWeapons: readonly Weapon[],
  allAmmo: readonly AmmoType[] = AMMO_TYPES,
  customMods: readonly CustomWeaponMod[] = [],
): Character {
  const inventoryNormalized = normalizeCharacterInventory(character);
  const existingByWeapon = new Map((inventoryNormalized.weaponAmmoStates ?? []).map(state => [state.weaponId, state]));
  const weaponIds = new Set([
    ...existingByWeapon.keys(),
    inventoryNormalized.equippedWeaponId,
    inventoryNormalized.leftHandWeaponId,
    inventoryNormalized.rightHandWeaponId,
    ...(inventoryNormalized.inventoryWeaponIds ?? []),
  ].filter((id): id is string => !!id));
  const weaponAmmoStates: WeaponAmmoState[] = [];

  for (const weaponId of weaponIds) {
    const existing = existingByWeapon.get(weaponId);
    const weapon = allWeapons.find(candidate => candidate.id === weaponId);
    if (!weapon) {
      if (existing) weaponAmmoStates.push(existing);
      continue;
    }
    const resolvedAmmoTypeId = resolveEquippedAmmoTypeId(weapon, existing?.ammoTypeId, allAmmo);
    const orphanedAmmoSelection = !!existing?.ammoTypeId && resolvedAmmoTypeId !== existing.ammoTypeId;
    weaponAmmoStates.push({
      weaponId,
      currentAmmo: orphanedAmmoSelection
        ? 0
        : existing?.currentAmmo ?? effectiveMagazineSize(weapon, customMods),
      conditionBoxes: clampConditionBoxes(existing?.conditionBoxes ?? 0),
      ammoTypeId: resolvedAmmoTypeId,
    });
  }
  return {
    ...inventoryNormalized,
    ...normalizeKarmaFields(character),
    factionReputations: normalizeFactionReputations(character.factionReputations),
    weaponAmmoStates,
    armorConditionStates: normalizeArmorCondition(character.armorConditionStates),
  };
}

// v4 — new damage types (N/L/F/P/E), DR added to armor, pilot skill, custom bestiary
const STORAGE_KEY = '@fallout_pnp_v4';

interface AppState extends CampaignOptions, Pick<PortableCampaignStateFields, 'campaignElapsedMinutes'> {
  tacticalBoard: TacticalBoard;
  tacticalMaps: TacticalMap[];
  activeTacticalMapId: string;
  tacticalError: string | null;
  campaignName: string;
  /** Device-local identity for recovery history; excluded from portable campaign files. */
  localCampaignRecoveryId: string;
  /** Elapsed campaign time in integer minutes; GM-authored and replicated to players. */
  campaignElapsedMinutes: number;
  radioStations: RadioStation[];
  activeRadioStationId: string;
  characters: Character[];
  customWeapons: Weapon[];
  customArmor: Armor[];
  customAmmo: AmmoType[];
  ammoWeightProfiles: Record<string, AmmoWeightProfile>;
  customConsumables: CustomConsumable[];
  customTools: CustomToolProfile[];
  customVehicles: VehicleProfile[];
  customBestiaryTemplates: BestiaryTemplate[];
  builtInBestiaryOverrides: BestiaryTemplate[];
  removedBuiltInBestiaryTemplateIds: string[];
  bestiaryPortraits: Record<string, string>;
  vehicleCatalogPortraits: Record<string, string>;
  bestiaryPortraitSettings: Record<string, CatalogPortraitSettings>;
  vehicleCatalogPortraitSettings: Record<string, CatalogPortraitSettings>;
  obstacleLibrary: ObstacleLibrary;
  customWeaponMods: CustomWeaponMod[];
  customPerks: CustomPerkDefinition[];
  deletedCustomPerks: CustomPerkDefinition[];
  customCombatVoiceProfiles: CustomCombatVoiceProfile[];
  customCombatWeaponSoundProfiles: CustomCombatWeaponSoundProfile[];
  campaignRuleTags: CampaignRuleTag[];
  campaignChemTags: CampaignChemTag[];
  campaignStatuses: CampaignStatusDefinition[];
  customRaces: CustomRaceDefinition[];
  campaignRaceTags: CampaignRaceTag[];
  lootTables: CampaignTable[];
  lootTablesInitialized: boolean;
  customCurrencies: CampaignCurrency[];
  merchantShops: CampaignMerchantShop[];
  pendingLoot: CampaignLootBatch[];
  lootedEnemyIds: string[];
  encounterTables: CampaignTable[];
  campaignMaps: CampaignMap[];
  encounterPresets: EncounterPreset[];
  initiativeEntries: InitiativeEntry[];
  combatLogEntries: CombatLogEntry[];
  currentRound: number;
  combatActive: boolean;
  activeEntryId: string | null;
  pendingVehicleTreadCrashes: VehicleTreadCrashEvent[];
  pendingVehicleCollision: VehicleCollisionEvent | null;
  /** Ephemeral receipt for the last atomic AoE transaction. */
  areaAttackReceipt?: { requestId: string; results: AreaResolution[] };
  /** GM-defined blast ranges for profiles whose manual entries omit a distance. */
  areaProfileRangeOverrides: AreaProfileRangeOverrides;
  /** Recent attack transactions; duplicate UI submissions must not charge HP/wear twice. */
  damageReceiptIds?: string[];
  /** Pending actions resolve only at the start of their actor's own turn. */
  pendingCombatSkillActions: TimedCombatSkillAction[];
  /** Ephemeral receipt for the latest timed skill or Heal Fallen transaction. */
  combatSkillReceipt?: CombatSkillReceipt;
  /** true once weapon conditionBoxes use the manual's FILLED 0–10 semantics
   *  (legacy saves stored 0–5 "remaining boxes"). */
  conditionSemanticsV2?: boolean;
  /** Legacy import alias; normalized into the canonical Hardcore field. */
  fallout3RadiationDebuffs?: boolean;
  hardcoreRadiationRules: boolean;
}

const CAMPAIGN_COLLECTIONS = [
  'customWeapons',
  'customArmor',
  'customAmmo',
  'customConsumables',
  'customTools',
  'customVehicles',
  'customBestiaryTemplates',
  'builtInBestiaryOverrides',
  'customWeaponMods',
  'customPerks',
  'deletedCustomPerks',
  'customCombatVoiceProfiles',
  'customCombatWeaponSoundProfiles',
  'campaignRuleTags',
  'campaignChemTags',
  'campaignStatuses',
  'customRaces',
  'campaignRaceTags',
  'customCurrencies',
  'merchantShops',
  'pendingLoot',
  'initiativeEntries',
  'pendingCombatSkillActions',
] as const;

const CHARACTER_RECORD_COLLECTIONS = [
  'karmaLog',
  'factionReputations',
  'perks',
  'weaponAmmoStates',
  'armorConditionStates',
  'naturalAttacks',
  'injuries',
  'effects',
  'areaEffects',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string');
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every(item =>
    typeof item === 'string' && !!item.trim());
}

function campaignLootCatalog(state: Pick<AppState,
  'customWeapons' | 'customArmor' | 'customAmmo' | 'customConsumables' | 'customTools' | 'customCurrencies'
>): CampaignLootCatalog {
  return {
    weapons: [...BUILT_IN_WEAPONS, ...(state.customWeapons ?? [])],
    armor: [...BUILT_IN_ARMOR, ...(state.customArmor ?? [])],
    ammo: [...AMMO_TYPES, ...(state.customAmmo ?? [])],
    consumables: [...CHEMS, ...ALCOHOL_CONSUMABLES, ...(state.customConsumables ?? [])],
    tools: [...BUILT_IN_TOOLS, ...(state.customTools ?? [])],
    currencies: getCampaignCurrencies(state.customCurrencies ?? []),
  };
}

function resolveLootDropCatalogItem(
  catalog: CampaignLootCatalog,
  type: CampaignLootDrop['itemType'],
  itemId: string,
): { id: string; name: string } | undefined {
  const items = type === 'weapon' ? catalog.weapons
    : type === 'armor' ? catalog.armor
      : type === 'ammo' ? catalog.ammo
        : type === 'consumable' ? catalog.consumables
          : type === 'tool' ? catalog.tools
            : type === 'currency' ? catalog.currencies
              : [];
  return items.find(item => item.id === itemId);
}

function hasRecordCollection(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every(isRecord);
}

function hasValidManualDerivedStats(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const requiredFields = ['armorClass', 'maxAP', 'sequence'];
  const optionalFields = ['criticalChance', 'baseMaxHp'];
  return requiredFields.every(field =>
    typeof value[field] === 'number' && Number.isFinite(value[field]))
    && optionalFields.every(field =>
      value[field] === undefined || typeof value[field] === 'number' && Number.isFinite(value[field]));
}

function hasValidCharacterRecord(value: unknown): value is Character {
  if (!isRecord(value)) return false;
  const character = value;
  const finiteNumber = (field: string) =>
    typeof character[field] === 'number' && Number.isFinite(character[field]);
  const stringFields = ['id', 'name'] as const;
  if (stringFields.some(field => typeof character[field] !== 'string' || character[field] === '')) return false;
  if (character.type !== 'pc' && character.type !== 'npc') return false;
  if (typeof character.race !== 'string' || character.race === '') return false;
  if (!['standing', 'crouching', 'prone'].includes(character.position as string)) return false;
  if (typeof character.isKnockedOut !== 'boolean') return false;
  if (character.wearingGasMask !== undefined && typeof character.wearingGasMask !== 'boolean') return false;
  if ([
    'level', 'xp', 'maxHp', 'currentHp', 'armorClass', 'tempAC', 'maxAP', 'currentAP',
    'sequence', 'unspentSkillPoints', 'radiationResistance', 'gasResistance',
    'electricityResistance', 'knockOutRoundsLeft',
  ].some(field => !finiteNumber(field))) return false;
  if (character.ghoulRadiationHealingRemainder !== undefined
    && !isValidGhoulRadiationHealingRemainder(character.ghoulRadiationHealingRemainder)) return false;
  if (character.caps !== undefined && !isValidCharacterCaps(character.caps)) return false;
  if (character.manualDerivedStats !== undefined
    && !hasValidManualDerivedStats(character.manualDerivedStats)) return false;

  const specialKeys = ['strength', 'perception', 'endurance', 'charisma', 'intelligence', 'agility', 'luck'];
  const skillKeys = [
    'smallGuns', 'bigGuns', 'energyWeapons', 'meleeWeapons', 'unarmed', 'throwing',
    'firstAid', 'doctor', 'sneak', 'lockpick', 'steal', 'traps', 'science', 'repair',
    'speech', 'barter', 'gambling', 'outdoorsman', 'pilot',
  ];
  const special = character.special;
  const skills = character.skills;
  if (!isRecord(special)
    || specialKeys.some(key => typeof special[key] !== 'number'
      || !Number.isFinite(special[key]))) return false;
  if (!isRecord(skills)
    || skillKeys.some(key => typeof skills[key] !== 'number'
      || !Number.isFinite(skills[key]))) return false;

  if (!isStringArray(character.taggedSkills) || !isStringArray(character.conditions)) return false;
  for (const field of CHARACTER_RECORD_COLLECTIONS) {
    const collection = character[field];
    if (collection !== undefined && !hasRecordCollection(collection)) return false;
  }
  for (const field of ['traits', 'inventoryWeaponIds'] as const) {
    const collection = character[field];
    if (collection !== undefined && !isStringArray(collection)) return false;
  }
  if (character.inventoryWeaponCounts !== undefined
    && (!isRecord(character.inventoryWeaponCounts)
      || Object.values(character.inventoryWeaponCounts).some(value =>
        typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 1_000_000))) return false;
  if (character.inventoryWeaponPriceOverrides !== undefined
    && (!isRecord(character.inventoryWeaponPriceOverrides)
      || Object.values(character.inventoryWeaponPriceOverrides).some(value =>
        typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000))) return false;
  if (character.inventoryItems !== undefined
    && (!Array.isArray(character.inventoryItems) || character.inventoryItems.some(item => {
      if (!isRecord(item)
        || !['armor', 'ammo', 'tool', 'consumable', 'currency'].includes(String(item.category))
        || typeof item.itemId !== 'string' || !item.itemId
        || typeof item.quantity !== 'number' || !Number.isInteger(item.quantity)
        || item.quantity < 1 || item.quantity > 1_000_000) return true;
      if (item.weightPerUnit !== undefined
        && (typeof item.weightPerUnit !== 'number' || !Number.isFinite(item.weightPerUnit) || item.weightPerUnit < 0)) return true;
      if (item.priceCapsOverride !== undefined
        && (typeof item.priceCapsOverride !== 'number' || !Number.isSafeInteger(item.priceCapsOverride)
          || item.priceCapsOverride < 0 || item.priceCapsOverride > 1_000_000_000)) return true;
      if (item.weightPerBox !== undefined
        && (typeof item.weightPerBox !== 'number' || !Number.isFinite(item.weightPerBox) || item.weightPerBox < 0)) return true;
      if (item.unitsPerBox !== undefined
        && (typeof item.unitsPerBox !== 'number' || !Number.isInteger(item.unitsPerBox) || item.unitsPerBox < 1)) return true;
      if (item.toolUsesRemaining !== undefined
        && (typeof item.toolUsesRemaining !== 'number' || !Number.isFinite(item.toolUsesRemaining)
          || !Number.isInteger(item.toolUsesRemaining) || item.toolUsesRemaining < 0
          || item.toolUsesRemaining > 1_000_000_000)) return true;
      return item.ammoWeightMode !== undefined && item.ammoWeightMode !== 'round' && item.ammoWeightMode !== 'box';
    }))) return false;
  if (character.npcAmmoProvisionedWeaponIds !== undefined
    && !isStringArray(character.npcAmmoProvisionedWeaponIds)) return false;
  if (character.customRaceId !== undefined
    && (typeof character.customRaceId !== 'string' || character.customRaceId.length > 128
      || character.race !== 'customRace')) return false;
  if (character.raceTags !== undefined && !isStringArray(character.raceTags)) return false;
  if (character.raceNaturalWeaponIds !== undefined && !isStringArray(character.raceNaturalWeaponIds)) return false;
  if (character.customRaceProfile !== undefined
    && (!validateCustomRace(character.customRaceProfile)
      || character.race !== 'customRace'
      || (character.customRaceId !== undefined && character.customRaceProfile.id !== character.customRaceId))) return false;
  if (character.combatDevice !== undefined) {
    const device = character.combatDevice;
    if (!isRecord(device)
      || (device.kind !== 'mine' && device.kind !== 'trap')
      || typeof device.weaponId !== 'string' || !device.weaponId
      || typeof device.ownerCharacterId !== 'string' || !device.ownerCharacterId
      || (device.status !== 'armed' && device.status !== 'disarmed' && device.status !== 'triggered')) return false;
  }
  return true;
}

function hasValidCampaignImport(value: unknown): value is AppState {
  if (isRecord(value) && value.tacticalBoard !== undefined && !isTacticalBoard(value.tacticalBoard)) return false;
  if (isRecord(value) && value.tacticalMaps !== undefined
    && (!isTacticalMapCollection(value.tacticalMaps)
      || (value.activeTacticalMapId !== undefined
        && (typeof value.activeTacticalMapId !== 'string'
          || !value.tacticalMaps.some(map => map.id === value.activeTacticalMapId))))) return false;
  if (isRecord(value) && value.activeTacticalMapId !== undefined && value.tacticalMaps === undefined) return false;
  if (isRecord(value) && value.obstacleLibrary !== undefined && !isObstacleLibrary(value.obstacleLibrary)) return false;
  if (isRecord(value)
    && !obstacleLibraryReferencesValidInCampaign(value.tacticalBoard, value.tacticalMaps, value.obstacleLibrary)) return false;
  if (!isRecord(value) || !Array.isArray(value.characters)
    || !value.characters.every(hasValidCharacterRecord)) return false;
  for (const field of CAMPAIGN_COLLECTIONS) {
    const collection = value[field];
    if (collection !== undefined && !hasRecordCollection(collection)) return false;
  }
  if (value.customVehicles !== undefined) {
    const performanceFields = [
      'topSpeedKph',
      'accelerationKphPerRound',
      'brakingKphPerRound',
      'turningRadiusMeters',
      'rangeKm',
      'fuelCharges',
    ] as const;
    const customVehicles = value.customVehicles;
    if (!Array.isArray(customVehicles) || !customVehicles.every((vehicle: unknown) => {
      if (!isRecord(vehicle)
        || (vehicle.enhancements !== undefined && !isStringArray(vehicle.enhancements))) return false;
      return performanceFields.every(field => {
        const performance = vehicle[field];
        return performance === undefined || performance === null
          || typeof performance === 'number' && Number.isFinite(performance);
      });
    })) return false;
  }
  if (value.customWeaponMods !== undefined
    && (!Array.isArray(value.customWeaponMods) || !value.customWeaponMods.every(validateCustomWeaponMod))) return false;
  if (value.customPerks !== undefined
    && (!Array.isArray(value.customPerks) || !value.customPerks.every(validateCustomPerk))) return false;
  if (value.deletedCustomPerks !== undefined
    && (!Array.isArray(value.deletedCustomPerks) || !value.deletedCustomPerks.every(validateCustomPerk))) return false;
  if (value.customCombatVoiceProfiles !== undefined
    && !isCustomCombatVoiceProfileCollection(value.customCombatVoiceProfiles)) return false;
  if (value.customCombatWeaponSoundProfiles !== undefined
    && !isCustomCombatWeaponSoundProfileCollection(value.customCombatWeaponSoundProfiles)) return false;
  if (value.customConsumables !== undefined
    && (!Array.isArray(value.customConsumables)
      || !value.customConsumables.every(isCustomConsumableRecord)
      || sanitizeCustomConsumables(value.customConsumables).length !== value.customConsumables.length)) return false;
  if (value.customTools !== undefined
    && (!Array.isArray(value.customTools)
      || !value.customTools.every(isCustomToolProfile)
      || sanitizeCustomTools(value.customTools).length !== value.customTools.length)) return false;
  if (value.customAmmo !== undefined
    && (!Array.isArray(value.customAmmo)
      || value.customAmmo.some(ammo => !isRecord(ammo) || ammo.isCustom !== true)
      || sanitizeCustomAmmoCatalog(value.customAmmo).length !== value.customAmmo.length)) return false;
  if (value.ammoWeightProfiles !== undefined
    && (!isRecord(value.ammoWeightProfiles)
      || Object.keys(sanitizeAmmoWeightProfiles(value.ammoWeightProfiles)).length !== Object.keys(value.ammoWeightProfiles).length)) return false;
  if (value.campaignRuleTags !== undefined
    && (!Array.isArray(value.campaignRuleTags) || !value.campaignRuleTags.every(tag =>
      isRecord(tag) && typeof tag.id === 'string' && typeof tag.label === 'string'
      && ['weapon', 'armor', 'both'].includes(tag.appliesTo as string)
      && (tag.retired === undefined || typeof tag.retired === 'boolean')))) return false;
  if (value.customRaces !== undefined
    && (!Array.isArray(value.customRaces) || !value.customRaces.every(validateCustomRace))) return false;
  if (value.campaignRaceTags !== undefined
    && (!Array.isArray(value.campaignRaceTags) || !value.campaignRaceTags.every(tag =>
      isRecord(tag) && typeof tag.id === 'string' && !!tag.id
      && typeof tag.label === 'string' && !!tag.label.trim()))) return false;
  if (value.campaignStatuses !== undefined
    && (!Array.isArray(value.campaignStatuses)
      || !value.campaignStatuses.every(isCampaignStatusDefinition)
      || new Set(value.campaignStatuses.map(status => status.id)).size !== value.campaignStatuses.length)) return false;
  if (value.campaignChemTags !== undefined
    && (!Array.isArray(value.campaignChemTags)
      || !value.campaignChemTags.every(tag => isRecord(tag)
        && typeof tag.id === 'string' && !!tag.id.trim()
        && typeof tag.label === 'string' && !!tag.label.trim()
        && isStringArray(tag.chemIds)
        && (tag.chemLabels === undefined || isStringRecord(tag.chemLabels))
        && (tag.retired === undefined || typeof tag.retired === 'boolean'))
      || new Set(value.campaignChemTags.map(tag => isRecord(tag) ? tag.id : null)).size !== value.campaignChemTags.length)) return false;
  if (value.builtInBestiaryOverrides !== undefined
    && (!Array.isArray(value.builtInBestiaryOverrides)
      || !value.builtInBestiaryOverrides.every(isBestiaryTemplateRecord))) return false;
  if (value.removedBuiltInBestiaryTemplateIds !== undefined
    && !isStringArray(value.removedBuiltInBestiaryTemplateIds)) return false;
  if (value.radioStations !== undefined
    && (!Array.isArray(value.radioStations)
      || !value.radioStations.every(isRadioStationRecord)
      || new Set(value.radioStations.map(station => station.id)).size !== value.radioStations.length)) return false;
  if (value.activeRadioStationId !== undefined
    && value.activeRadioStationId !== null
    && (typeof value.activeRadioStationId !== 'string'
      || (Array.isArray(value.radioStations)
        && !value.radioStations.some(station => isRadioStationRecord(station) && station.id === value.activeRadioStationId)))) return false;
  if (value.damageReceiptIds !== undefined && !isStringArray(value.damageReceiptIds)) return false;
  if (value.lootTablesInitialized !== undefined && typeof value.lootTablesInitialized !== 'boolean') return false;
  if (value.customCurrencies !== undefined
    && JSON.stringify(normalizeCampaignCurrencies(value.customCurrencies)) !== JSON.stringify(value.customCurrencies)) return false;
  if (value.lootedEnemyIds !== undefined && !isStringArray(value.lootedEnemyIds)) return false;
  if (value.pendingLoot !== undefined
    && JSON.stringify(normalizePendingLoot(value.pendingLoot)) !== JSON.stringify(value.pendingLoot)) return false;
  if (value.merchantShops !== undefined) {
    const candidate = { ...defaultState, ...value } as AppState;
    if (!isValidCampaignMerchantShops(value.merchantShops, campaignLootCatalog(candidate))) return false;
  }
  if (value.missingExplosiveBlastZoneHouseRule !== undefined
    && typeof value.missingExplosiveBlastZoneHouseRule !== 'boolean') return false;
  if (value.bulletTrackingEnabled !== undefined && typeof value.bulletTrackingEnabled !== 'boolean') return false;
  if (value.automaticInventoryTrackingEnabled !== undefined
    && typeof value.automaticInventoryTrackingEnabled !== 'boolean') return false;
  if (value.ammoWeightEnabled !== undefined && typeof value.ammoWeightEnabled !== 'boolean') return false;
  if (value.aimingSpendsAP !== undefined && typeof value.aimingSpendsAP !== 'boolean') return false;
  if (value.fo3LocalAssetsEnabled !== undefined && typeof value.fo3LocalAssetsEnabled !== 'boolean') return false;
  if (!isValidAreaProfileRangeOverrides(value.areaProfileRangeOverrides)) return false;
  return true;
}

function reconcileInitiativeCharacters(parsed: AppState): AppState {
  const currentRound = parsed.currentRound ?? 1;
  const characters = (parsed.characters ?? []).map(character => ({
    ...character,
    // Migrate finite fire/acid saves from the earlier implementation to the
    // manual lifecycle: both persist until their explicit removal action.
    currentAP: isRevivedAPRestricted(character, currentRound) ? 0 : character.currentAP,
    areaEffects: (character.areaEffects ?? []).map(effect =>
      effect.kind === 'fire' || effect.kind === 'acid'
        ? { ...effect, persistent: true, roundsLeft: undefined, removeAfterTick: false }
        : effect),
  }));
  let initiativeEntries = (parsed.initiativeEntries ?? []).map(entry => {
    const character = characters.find(c => c.id === entry.characterId);
    if (!character) return entry;
    return {
      ...entry,
      currentHp: character.currentHp,
      maxHp: character.maxHp,
      position: character.position,
      currentAP: entry.turnKind === 'vehicle' || character.isKnockedOut || isRevivedAPRestricted(character, currentRound)
        ? 0
        : entry.currentAP,
    };
  });
  let migratedVehicleEntries: InitiativeEntry[] = [];
  if (parsed.combatActive) {
    const trackedVehicleIds = new Set(
      initiativeEntries.filter(entry => entry.turnKind === 'vehicle').map(entry => entry.characterId),
    );
    migratedVehicleEntries = characters
      .filter(character => character.vehicle && !character.inStorage && character.currentHp > 0 && !trackedVehicleIds.has(character.id))
      .map(vehicle => {
        const driverEntry = vehicle.vehicleCrew?.pilotCharacterId
          ? initiativeEntries.find(entry => entry.characterId === vehicle.vehicleCrew?.pilotCharacterId && entry.turnKind !== 'vehicle')
          : undefined;
        return createVehicleInitiativeEntry(vehicle, driverEntry, undefined, currentRound);
      });
    initiativeEntries = [...initiativeEntries, ...migratedVehicleEntries];
  }
  initiativeEntries = syncVehicleInitiativeEntries(
    initiativeEntries, characters, parsed.vehicleMovesOnDriverTurn === true,
  );
  const activeEntryId = initiativeEntries.some(entry => entry.id === parsed.activeEntryId)
    ? parsed.activeEntryId
    : initiativeEntries[0]?.id ?? null;
  if (activeEntryId !== parsed.activeEntryId) {
    initiativeEntries = initiativeEntries.map(entry => ({ ...entry, isActive: entry.id === activeEntryId }));
  }
  return {
    ...parsed,
    characters,
    initiativeEntries,
    activeEntryId,
  };
}

/** Add only newly introduced zero/default fields to persisted/imported data. */
function normalizeArmorEffectsData(parsed: AppState): AppState {
  const customTemplateIds = new Set((parsed.customBestiaryTemplates ?? []).map(template => template.id));
  const bestiaryTemplateById = new Map<string, BestiaryTemplate>();
  for (const template of BUILT_IN_BESTIARY) bestiaryTemplateById.set(template.id, template);
  for (const template of parsed.customBestiaryTemplates ?? []) {
    if (isBestiaryTemplateRecord(template)) bestiaryTemplateById.set(template.id, template);
  }
  for (const template of parsed.builtInBestiaryOverrides ?? []) {
    if (!isBestiaryTemplateRecord(template)) continue;
    const defaults = BUILT_IN_BESTIARY.find(candidate => candidate.id === template.id);
    bestiaryTemplateById.set(template.id, defaults
      ? {
          ...defaults,
          ...template,
          raceTags: [...new Set([...(defaults.raceTags ?? []), ...(template.raceTags ?? [])])],
        }
      : template);
  }
  const normalizeArmor = (armor: Armor): Armor => armor.effects
    ? armor
    : { ...armor, effects: { special: {}, skills: {} } };
  const normalizeCharacter = (character: Character): Character => {
    let normalized = discardNonGhoulRadiationHealingProgress(migrateLegacyTraitPerks(character));
    if (normalized.boardAppearance !== undefined && !isCharacterBoardAppearance(normalized.boardAppearance)) {
      const { boardAppearance: _invalidBoardAppearance, ...withoutInvalidBoardAppearance } = normalized;
      normalized = withoutInvalidBoardAppearance;
    }
    if (normalized.ghoulRadiationHealingRemainder !== undefined
      && !isValidGhoulRadiationHealingRemainder(normalized.ghoulRadiationHealingRemainder)) {
      const { ghoulRadiationHealingRemainder: _invalidRemainder, ...withoutInvalidRemainder } = normalized;
      normalized = withoutInvalidRemainder;
    }
    if (typeof normalized.poisonResistance !== 'number') {
      normalized = { ...normalized, poisonResistance: 0 };
    }
    const accumulatedRadiation = normalizeRadiation(normalized.accumulatedRadiation);
    if (accumulatedRadiation !== normalized.accumulatedRadiation) {
      normalized = { ...normalized, accumulatedRadiation };
    }
    const effects = consolidatePoisonedEffects(normalized.effects ?? []);
    if (effects.length !== (normalized.effects ?? []).length
      || effects.some((effect, index) => effect !== normalized.effects?.[index])) {
      normalized = { ...normalized, effects };
    }
    if (normalized.addictions !== undefined) {
      const addictions = normalizeCharacterAddictions(normalized.addictions);
      if (addictions.length !== normalized.addictions.length
        || addictions.some((addiction, index) =>
          addiction.chemId !== normalized.addictions?.[index]?.chemId
          || addiction.stage !== normalized.addictions?.[index]?.stage
          || addiction.lastKnownChemName !== normalized.addictions?.[index]?.lastKnownChemName
          || addiction.withdrawalStartedAtCampaignMinute !== normalized.addictions?.[index]?.withdrawalStartedAtCampaignMinute
          || addiction.recoverySuccesses !== normalized.addictions?.[index]?.recoverySuccesses
          || addiction.recoveryFailures !== normalized.addictions?.[index]?.recoveryFailures
          || addiction.nextRecoveryCheckAtCampaignMinute !== normalized.addictions?.[index]?.nextRecoveryCheckAtCampaignMinute)) {
        normalized = { ...normalized, addictions };
      }
    }
    // Break the Rules had no implemented effect before this flag existed, so
    // an older owner necessarily still has the one-time selection available.
    if (
      normalized.breakTheRulesPending === undefined
      && (normalized.perks ?? []).some(perk => perk.perkId === 'break_the_rules')
    ) {
      normalized = { ...normalized, breakTheRulesPending: true };
    }
    // Apply the current built-in manual AC policy to already-spawned NPCs.
    // Explicit user-fixed AC is retained; older derived/unspecified entries
    // receive the source template's printed AC and baseline.
    if (normalized.type === 'npc' && shouldMigrateSpawnedNpcArmorClass(normalized, customTemplateIds)) {
      const sourceTemplate = normalized.bestiaryTemplateId
        ? bestiaryTemplateById.get(normalized.bestiaryTemplateId)
        : undefined;
      if (sourceTemplate?.usesDerivedArmorClass === false) {
        const manualDerivedStats = normalized.manualDerivedStats
          ? { ...normalized.manualDerivedStats, armorClass: sourceTemplate.armorClass }
          : {
            armorClass: sourceTemplate.armorClass,
            maxAP: sourceTemplate.maxAP,
            sequence: sourceTemplate.sequence,
            criticalChance: sourceTemplate.criticalChance,
            baseMaxHp: sourceTemplate.maxHp,
          };
        normalized = {
          ...normalized,
          armorClass: sourceTemplate.armorClass,
          manualDerivedStats,
          usesDerivedArmorClass: false,
        };
      } else {
        normalized = { ...normalized, usesDerivedArmorClass: true };
      }
    }
    if (normalized.race === 'robot' && normalized.poisonResistance !== 100) {
      normalized = { ...normalized, poisonResistance: 100 };
    }
    // Persist canonical race and bestiary identity tags without re-applying
    // template combat stats to saved NPC snapshots.
    const sourceTemplate = normalized.type === 'npc' && normalized.bestiaryTemplateId
      ? bestiaryTemplateById.get(normalized.bestiaryTemplateId)
      : undefined;
    const canonicalRaceTag = getBuiltInRaceTagId(normalized.race);
    const nextRaceTags = [...new Set([
      ...(normalized.raceTags ?? []),
      ...(canonicalRaceTag ? [canonicalRaceTag] : []),
      ...(sourceTemplate ? getBestiaryTemplateRaceTagIds(sourceTemplate) : []),
    ])];
    if (nextRaceTags.length !== (normalized.raceTags ?? []).length
      || nextRaceTags.some((tag, index) => normalized.raceTags?.[index] !== tag)) {
      normalized = { ...normalized, raceTags: nextRaceTags };
    }
    return normalized;
  };
  const normalizeTemplate = (
    template: BestiaryTemplate,
    defaultAcPolicy?: boolean,
  ): BestiaryTemplate => {
    const portraitSettings = normalizeCatalogPortraitSettings(template);
    const withDefaultAcPolicy = template.usesDerivedArmorClass === undefined && defaultAcPolicy !== undefined
      ? { ...template, usesDerivedArmorClass: defaultAcPolicy }
      : template;
    return {
      ...normalizeCustomTemplateArmorClass(withDefaultAcPolicy),
      // Preserve explicit fixed-AC choices; older templates still default to derived.
      portrait: isCatalogImageDataUri(template.portrait) ? template.portrait : undefined,
      portraitFit: portraitSettings?.portraitFit,
      portraitOffset: portraitSettings?.portraitOffset,
      poisonResistance: template.poisonResistance ?? 0,
      sequence: template.sequence ?? template.special.perception * 2,
    };
  };
  const normalizedTemplates = (parsed.customBestiaryTemplates ?? []).map(template => normalizeTemplate(template));
  const builtInTemplateIds = new Set(BUILT_IN_BESTIARY.map(template => template.id));
  const normalizedBuiltInOverrides = (parsed.builtInBestiaryOverrides ?? [])
    .filter(template => isBestiaryTemplateRecord(template) && builtInTemplateIds.has(template.id))
    .map(template => normalizeTemplate(
      template,
      BUILT_IN_BESTIARY.find(builtIn => builtIn.id === template.id)?.usesDerivedArmorClass,
    ));
  const removedBuiltInBestiaryTemplateIds = Array.from(new Set(
    (parsed.removedBuiltInBestiaryTemplateIds ?? []).filter((id): id is string =>
      typeof id === 'string' && builtInTemplateIds.has(id),
    ),
  ));
  const bestiaryPortraits = normalizeCatalogPortraitMap({
    ...Object.fromEntries([...normalizedTemplates, ...normalizedBuiltInOverrides]
      .filter(template => isCatalogImageDataUri(template.portrait))
      .map(template => [template.id, template.portrait!])),
    ...(parsed.bestiaryPortraits ?? {}),
  });
  const bestiaryPortraitSettings = normalizeCatalogPortraitSettingsMap({
    ...Object.fromEntries([...normalizedTemplates, ...normalizedBuiltInOverrides]
      .map(template => [template.id, template])),
    ...(parsed.bestiaryPortraitSettings ?? {}),
  });

  return {
    ...parsed,
    characters: (parsed.characters ?? []).map(normalizeCharacter),
    customArmor: (parsed.customArmor ?? []).map(normalizeArmor),
    customBestiaryTemplates: normalizedTemplates.map(({ portrait: _portrait, ...template }) => template),
    builtInBestiaryOverrides: normalizedBuiltInOverrides.map(({ portrait: _portrait, ...template }) => template),
    removedBuiltInBestiaryTemplateIds,
    bestiaryPortraits,
    bestiaryPortraitSettings,
    vehicleCatalogPortraits: normalizeCatalogPortraitMap(parsed.vehicleCatalogPortraits),
    vehicleCatalogPortraitSettings: normalizeCatalogPortraitSettingsMap(parsed.vehicleCatalogPortraitSettings),
    obstacleLibrary: isObstacleLibrary(parsed.obstacleLibrary)
      ? parsed.obstacleLibrary
      : { items: [], removedPresetIds: [] },
  };
}

function normalizeCustomAmmo(parsed: AppState): AppState {
  return { ...parsed, customAmmo: sanitizeCustomAmmoCatalog(parsed.customAmmo) };
}

function normalizeCombatLogEntries(value: unknown): CombatLogEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry, index) => {
    if (!entry || typeof entry !== 'object' || typeof (entry as any).text !== 'string') return [];
    const raw = entry as Partial<CombatLogEntry>;
    const text = raw.text!.trim().slice(0, 4000);
    if (!text) return [];
    const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
      ? raw.createdAt
      : 0;
    const kind = raw.kind === 'attack' || raw.kind === 'damage' || raw.kind === 'critical'
      || raw.kind === 'action'
      ? raw.kind
      : 'action';
    return [{
      id: typeof raw.id === 'string' && raw.id ? raw.id : `legacy-combat-log-${createdAt}-${index}`,
      createdAt,
      text,
      kind,
      ...(typeof raw.attackerId === 'string' ? { attackerId: raw.attackerId } : {}),
      ...(typeof raw.defenderId === 'string' ? { defenderId: raw.defenderId } : {}),
    }];
  });
}

function normalizePendingLoot(value: unknown): CampaignLootBatch[] {
  if (!Array.isArray(value)) return [];
  const validItemTypes = ['weapon', 'armor', 'ammo', 'consumable', 'tool', 'currency', 'caps'];
  return value.slice(-100).flatMap(rawBatch => {
    if (!rawBatch || typeof rawBatch !== 'object' || Array.isArray(rawBatch)) return [];
    const batch = rawBatch as Partial<CampaignLootBatch>;
    if (typeof batch.id !== 'string' || !batch.id || batch.id.length > 128
      || typeof batch.sourceName !== 'string' || batch.sourceName.length > 120
      || typeof batch.createdAt !== 'number' || !Number.isFinite(batch.createdAt)
      || !Array.isArray(batch.drops)) return [];
    const drops: CampaignLootDrop[] = batch.drops.slice(0, 500).flatMap(rawDrop => {
      if (!rawDrop || typeof rawDrop !== 'object' || Array.isArray(rawDrop)) return [];
      const drop = rawDrop as Partial<CampaignLootDrop>;
      if (typeof drop.id !== 'string' || !drop.id || drop.id.length > 128
        || typeof drop.sourceCharacterId !== 'string' || !drop.sourceCharacterId
        || typeof drop.sourceName !== 'string' || drop.sourceName.length > 120
        || !validItemTypes.includes(drop.itemType ?? '')
        || typeof drop.name !== 'string' || !drop.name || drop.name.length > 120
        || !Number.isInteger(drop.quantity) || (drop.quantity ?? 0) < 1 || (drop.quantity ?? 0) > 1_000_000
        || (drop.itemId !== undefined && (typeof drop.itemId !== 'string' || drop.itemId.length > 128))
        || (drop.currencyId !== undefined && (typeof drop.currencyId !== 'string' || drop.currencyId.length > 128))
        || (drop.conditionPercent !== undefined
          && (typeof drop.conditionPercent !== 'number' || !Number.isInteger(drop.conditionPercent)
            || drop.conditionPercent < 0 || drop.conditionPercent > 100))
        || (drop.claimedByCharacterId !== undefined
          && (typeof drop.claimedByCharacterId !== 'string' || drop.claimedByCharacterId.length > 128))) return [];
      return [{
        id: drop.id,
        sourceCharacterId: drop.sourceCharacterId,
        sourceName: drop.sourceName,
        itemType: drop.itemType as CampaignLootDrop['itemType'],
        ...(typeof drop.itemId === 'string' ? { itemId: drop.itemId } : {}),
        ...(typeof drop.currencyId === 'string' ? { currencyId: drop.currencyId } : {}),
        name: drop.name,
        quantity: drop.quantity!,
        ...(typeof drop.conditionPercent === 'number' ? { conditionPercent: drop.conditionPercent } : {}),
        ...(typeof drop.claimedByCharacterId === 'string'
          ? { claimedByCharacterId: drop.claimedByCharacterId }
          : {}),
      }];
    });
    return [{
      id: batch.id,
      sourceName: batch.sourceName,
      createdAt: batch.createdAt,
      drops,
    }];
  });
}

function normalizePersistedState(parsed: AppState): AppState {
  let normalized = normalizeCustomAmmo(normalizeArmorEffectsData(migrateConditionSemantics(parsed)));
  const ammoWeightMigration = migrateAmmoWeightProfiles(
    normalized.characters ?? [],
    normalized.ammoWeightProfiles,
  );
  normalized = {
    ...normalized,
    characters: ammoWeightMigration.characters,
    ammoWeightProfiles: ammoWeightMigration.profiles,
  };
  const {
    fallout3RadiationDebuffs: legacyRadiationRules,
    combatSoundsVolume: legacyCombatSoundsVolume,
    ...currentState
  } = normalized as AppState & { combatSoundsVolume?: number };
  void legacyCombatSoundsVolume;
  const allAmmo = [...AMMO_TYPES, ...(normalized.customAmmo ?? [])];
  const customWeapons = (normalized.customWeapons ?? []).map(weapon => ({
    ...weapon,
    attackModes: getWeaponAttackModes(weapon),
    compatibleAmmo: filterCompatibleAmmoIds(weapon.compatibleAmmo, allAmmo),
    customAreaEffects: sanitizeCustomAreaEffects(weapon.customAreaEffects),
    areaRangeUnit: weapon.areaRangeUnit === 'm' ? 'm' as const : 'hex' as const,
  }));
  const allWeapons = [...BUILT_IN_WEAPONS, ...customWeapons];
  const customCurrencies = normalizeCampaignCurrencies(normalized.customCurrencies);
  const lootCatalog = {
    weapons: allWeapons,
    armor: [...BUILT_IN_ARMOR, ...(normalized.customArmor ?? [])],
    ammo: allAmmo,
    consumables: [...CHEMS, ...ALCOHOL_CONSUMABLES, ...(normalized.customConsumables ?? [])],
    tools: [...BUILT_IN_TOOLS, ...(normalized.customTools ?? [])],
    currencies: getCampaignCurrencies(customCurrencies),
  };
  const defaultEnemyLootTables = createDefaultEnemyLootTables(lootCatalog, BUILT_IN_BESTIARY);
  const defaultEnemyLootTablesById = new Map(defaultEnemyLootTables.map(table => [table.id, table]));
  const persistedLootTables = (normalized.lootTables ?? [])
    .map(normalizeCampaignTable)
    .filter((table): table is CampaignTable => table !== null)
    .map(table => {
      const defaultLinks = defaultEnemyLootTablesById.get(table.id)?.lootSettings?.linkedBestiaryTemplateIds;
      if (!defaultLinks?.length || table.lootSettings?.linkedBestiaryTemplateIds !== undefined) return table;
      return {
        ...table,
        lootSettings: {
          ...(table.lootSettings ?? {}),
          linkedBestiaryTemplateIds: defaultLinks,
        },
      };
    });
  const hasLootTableInitialization = normalized.lootTablesInitialized === true;
  const lootTables = hasLootTableInitialization
    ? persistedLootTables
    : [
      ...defaultEnemyLootTables.map(defaultTable =>
        persistedLootTables.find(table => table.id === defaultTable.id) ?? defaultTable),
      ...persistedLootTables.filter(table => !defaultEnemyLootTables.some(defaultTable => defaultTable.id === table.id)),
    ];
  const merchantShops = normalizeCampaignMerchantShops(normalized.merchantShops, lootCatalog);
  const customRaces = (normalized.customRaces ?? []).filter(validateCustomRace);
  const campaignRaceTags = (normalized.campaignRaceTags ?? []).filter(tag =>
    typeof tag?.id === 'string' && !!tag.id && typeof tag.label === 'string' && !!tag.label.trim());
  const tacticalBoards = migratePremadeObstacleHeightsInCampaign(
    isTacticalBoard(normalized.tacticalBoard) ? normalized.tacticalBoard : createTacticalBoard(),
    isTacticalMapCollection(normalized.tacticalMaps) ? normalized.tacticalMaps : null,
  );
  const tacticalBoard = tacticalBoards.tacticalBoard;
  const savedMaps = tacticalBoards.tacticalMaps;
  const tacticalMaps = savedMaps ?? [{
    id: 'map-default',
    name: 'Battlefield',
    board: tacticalBoard,
    crewLinks: crewLinksForCharacters(normalized.characters ?? []),
  }];
  const activeTacticalMapId = typeof normalized.activeTacticalMapId === 'string'
    && tacticalMaps.some(map => map.id === normalized.activeTacticalMapId)
    ? normalized.activeTacticalMapId
    : tacticalMaps[0].id;
  const activeMap = tacticalMaps.find(map => map.id === activeTacticalMapId)!;
  const normalizedCharacters = (normalized.characters ?? []).map(character => {
    const currentProfile = character.customRaceId
      ? customRaces.find(race => race.id === character.customRaceId)
      : undefined;
    const withRaceProfile = currentProfile
      ? { ...character, customRaceProfile: currentProfile }
      : character;
    const characterWithAmmoState = normalizeCharacterAmmoStates({
      ...withRaceProfile,
      ...(Array.isArray(character.raceTags) ? { raceTags: [...new Set(character.raceTags)] } : {}),
    }, allWeapons, allAmmo, normalized.customWeaponMods ?? []);
    return normalized.automaticInventoryTrackingEnabled === true
      ? provisionNpcAmmo(characterWithAmmoState, allWeapons, allAmmo)
      : characterWithAmmoState;
  });
  const campaignElapsedMinutes = Number.isFinite(normalized.campaignElapsedMinutes)
    ? Math.max(0, Math.floor(normalized.campaignElapsedMinutes))
    : 0;
  const charactersWithCampaignTimers = normalizedCharacters.map(character =>
    syncRadiationTimeEvents(character, campaignElapsedMinutes));
  const restoredBoards = restoreCampaignBoardAppearances({
    tacticalBoard,
    tacticalMaps,
    characters: charactersWithCampaignTimers,
  });
  const restoredState: AppState = {
    ...currentState,
    tacticalBoard: restoredBoards.tacticalBoard,
    tacticalMaps: restoredBoards.tacticalMaps,
    activeTacticalMapId,
    tacticalError: normalized.tacticalBoard !== undefined && !isTacticalBoard(normalized.tacticalBoard)
      ? 'The saved tactical board is invalid. Other campaign data has been preserved.' : null,
    campaignName: typeof normalized.campaignName === 'string' && normalized.campaignName.trim()
      ? normalized.campaignName.trim().slice(0, 80)
      : 'My Campaign',
    localCampaignRecoveryId: typeof normalized.localCampaignRecoveryId === 'string'
      && normalized.localCampaignRecoveryId.trim()
      ? normalized.localCampaignRecoveryId.trim().slice(0, 120)
      : genId(),
    campaignElapsedMinutes,
    ...normalizeCampaignOptions(normalized),
    combatLogEntries: normalizeCombatLogEntries(normalized.combatLogEntries),
    radioStations: normalizeRadioStations(normalized.radioStations),
    activeRadioStationId: typeof normalized.activeRadioStationId === 'string'
      && normalizeRadioStations(normalized.radioStations).some(station => station.id === normalized.activeRadioStationId)
      ? normalized.activeRadioStationId
      : DEFAULT_RADIO_STATION_ID,
    customConsumables: sanitizeCustomConsumables(normalized.customConsumables),
    customTools: sanitizeCustomTools(normalized.customTools),
    areaProfileRangeOverrides: normalizeAreaProfileRangeOverrides(normalized.areaProfileRangeOverrides),
    hardcoreRadiationRules: normalized.hardcoreRadiationRules !== undefined
      ? normalized.hardcoreRadiationRules === true
      : legacyRadiationRules === true,
    customWeapons,
    customWeaponMods: (normalized.customWeaponMods ?? [])
      .map(normalizeCustomWeaponModTagLabels).filter(validateCustomWeaponMod),
    customPerks: (normalized.customPerks ?? [])
      .map(normalizeCustomPerkTagLabels).filter(validateCustomPerk),
    deletedCustomPerks: (normalized.deletedCustomPerks ?? [])
      .map(normalizeCustomPerkTagLabels).filter(validateCustomPerk)
      .filter(perk => !(normalized.customPerks ?? []).some(active => active.id === perk.id)),
    customCombatVoiceProfiles: (normalized.customCombatVoiceProfiles ?? []).filter(isCustomCombatVoiceProfile),
    customCombatWeaponSoundProfiles: (normalized.customCombatWeaponSoundProfiles ?? [])
      .filter(isCustomCombatWeaponSoundProfile),
    customRaces,
    campaignRaceTags,
    campaignStatuses: (normalized.campaignStatuses ?? []).filter(isCampaignStatusDefinition),
    campaignChemTags: (normalized.campaignChemTags ?? []).filter(tag =>
      typeof tag?.id === 'string' && !!tag.id.trim()
      && typeof tag.label === 'string' && !!tag.label.trim()
      && isStringArray(tag.chemIds)
      && (tag.chemLabels === undefined || isStringRecord(tag.chemLabels))
      && (tag.retired === undefined || typeof tag.retired === 'boolean')),
    campaignRuleTags: (normalized.campaignRuleTags ?? []).filter(tag =>
      typeof tag?.id === 'string' && typeof tag.label === 'string'
      && ['weapon', 'armor', 'both'].includes(tag.appliesTo)
      && (tag.retired === undefined || typeof tag.retired === 'boolean')),
    customVehicles: (parsed.customVehicles ?? []).map(vehicle => ({
      ...vehicle,
      ...(normalizeCatalogPortraitSettings(vehicle) ?? {}),
      isCustom: true,
      damageResistance: { ...vehicle.damageResistance },
      systems: (vehicle.systems ?? []).map(system => ({
        ...system,
        maxHp: Math.max(1, Math.floor(system.maxHp ?? 1)),
        currentHp: Math.max(0, Math.min(system.maxHp ?? 1, Math.floor(system.currentHp ?? system.maxHp ?? 1))),
      })),
      mountedWeapons: [...(vehicle.mountedWeapons ?? [])],
      enhancements: [...(vehicle.enhancements ?? [])],
      notes: [...(vehicle.notes ?? [])],
      repairHistory: (vehicle.repairHistory ?? []).map(record => ({
        ...record,
        repairDice: [...record.repairDice],
      })),
    })),
    lootTables,
    lootTablesInitialized: true,
    customCurrencies,
    merchantShops,
    pendingLoot: normalizePendingLoot(parsed.pendingLoot),
    lootedEnemyIds: Array.isArray(parsed.lootedEnemyIds)
      ? [...new Set(parsed.lootedEnemyIds.filter(id => typeof id === 'string' && id.length > 0 && id.length <= 128))]
      : [],
    encounterTables: (parsed.encounterTables ?? []).map(normalizeCampaignTable).filter((table): table is CampaignTable => table !== null),
    campaignMaps: (parsed.campaignMaps ?? []).map(normalizeCampaignMap).filter((map): map is CampaignMap => map !== null),
    encounterPresets: (normalized.encounterPresets ?? []).filter(isEncounterPreset),
    pendingVehicleTreadCrashes: normalizePendingVehicleTreadCrashes(
      parsed.pendingVehicleTreadCrashes,
      normalizedCharacters,
    ),
    pendingVehicleCollision: null,
    characters: charactersWithCampaignTimers.map(character => character.vehicle
      ? { ...character, vehicleCrew: activeMap.crewLinks[character.id] }
      : character),
  };
  const recoveredGear = recoverMissingCustomGearTagLabels(
    restoredState.customWeapons,
    restoredState.customArmor,
    restoredState.customWeaponMods,
    restoredState.customPerks,
    restoredState.deletedCustomPerks,
    restoredState.campaignRuleTags,
  );
  return {
    ...restoredState,
    customWeapons: recoveredGear.weapons,
    customArmor: recoveredGear.armor,
  };
}

interface AppContextValue extends AppState {
  combatVisualizerRadioExpanded: boolean;
  setCombatVisualizerRadioExpanded: (expanded: boolean) => void;
  applyPlayerPatch: (patch: PlayerStatePatch, selfCharacterId: string | null, restricted: boolean) => string | null;
  advanceCampaignTime: (hours: 1 | 6 | 12 | 24) => Promise<void>;
  campaignLoadRevision: number;
  campaignAutoBackupError: string | null;
  listCampaignAutoBackups: () => Promise<CampaignAutoBackup[]>;
  restoreCampaignAutoBackup: (backupId: string) => Promise<boolean>;
  campaignRuleTagUsage: Record<string, CampaignRuleTagUsageCounts>;
  campaignStatusUsage: Record<string, CampaignStatusUsageCounts>;
  dismissPendingVehicleTreadCrash: (eventId: string) => void;
  reopenPendingVehicleTreadCrash: (eventId: string) => void;
  dismissPendingVehicleCollision: (eventId: string) => void;
  reopenPendingVehicleCollision: (eventId: string) => void;
  resolvePendingVehicleCollision: (outcome: {
    sourcePilotPassed?: boolean;
    targetPilotPassed?: boolean;
    pedestrianDodged?: boolean;
    pedestrianDamage?: number;
    pedestrianBrokenLimbLocation?: Injury['location'];
  }) => void;
  updatePendingVehicleTreadCrash: (eventId: string, resolution: Partial<VehicleTreadCrashResolution>) => void;
  completePendingVehicleCrash: (eventId: string) => void;
  queueVehiclePilotCrash: (
    vehicleCharacterId: string,
    speedKph: number | null,
    cause?: 'pilot-failure' | 'nudge',
    impactCell?: BoardCell,
  ) => void;
  finishVehicleMovementOnDriverTurn: (vehicleCharacterId: string) => void;
  helpWreckageCrew: (helperCharacterId: string, trappedCharacterId: string) => boolean;
  updateTacticalBoard: (update: (board: TacticalBoard) => TacticalBoard) => void;
  updateObstacleLibrary: (update: (library: ObstacleLibrary) => ObstacleLibrary) => void;
  createTacticalMap: (name: string) => void;
  renameTacticalMap: (mapId: string, name: string) => void;
  duplicateTacticalMap: (mapId: string) => void;
  deleteTacticalMap: (mapId: string) => void;
  selectTacticalMap: (mapId: string) => void;
  moveTacticalToken: (characterId: string, cell: BoardCell, gm: boolean, allowOutOfTurn?: boolean) => void;
  recordTacticalAttack: (actorId: string) => void;
  addCombatLogEntry: (text: string, kind?: CombatLogEntry['kind'], attackerId?: string, defenderId?: string) => string;
  updateCombatLogEntry: (id: string, text: string) => boolean;
  clearCombatLogEntries: () => void;
  loaded: boolean;
  campaignSaveError: boolean;
  campaignSaveSucceeded: boolean;
  campaignSaveSuccessId: number;
  campaignSaveRetrying: boolean;
  retryCampaignSave: () => Promise<boolean>;
  allWeapons: Weapon[];
  allArmor: Armor[];
  allAmmo: AmmoType[];
  allVehicles: VehicleProfile[];

  addCharacter: (char: Character) => void;
  updateCharacter: (char: Character) => void;
  importIndividualCharacterBundle: (
    bundle: PortableCharacterBundle,
    choice: 'replace' | 'keep' | 'cancel',
    importCharacter: boolean,
    soundProfileChoices?: CharacterSoundProfileChoices,
  ) => void;
  deleteCharacter: (id: string) => void;
  cloneCharacter: (id: string) => void;
  moveCharacter: (characterId: string, targetCharacterId: string) => void;

  applyDamage: (characterId: string, damage: number) => void;
  applyCombatDamage: (requestId: string, characterId: string, damage: number, damagingHits: number, location?: string, vehicleSystemId?: string, attackerCharacterId?: string, empAttack?: boolean, explosiveAttack?: boolean, firePackHit?: boolean, armorBypassCritical?: boolean) => void;
  healCharacter: (characterId: string, amount: number) => void;
  adjustRadiation: (characterId: string, delta: number) => void;
  hardcoreRadiationRules: boolean;
  setHardcoreRadiationRules: (enabled: boolean) => void;
  setVehicleCrashExitMode: (mode: AppState['vehicleCrashExitMode']) => void;
  setVehicleMovesOnDriverTurn: (enabled: boolean) => void;
  setMissingExplosiveBlastZoneHouseRule: (enabled: boolean) => void;
  setAutomaticInventoryTrackingEnabled: (enabled: boolean) => void;
  setAmmoWeightEnabled: (enabled: boolean) => void;
  setAimingSpendsAP: (enabled: boolean) => void;
  setFloatingCombatTextEnabled: (enabled: boolean) => void;
  setFo3LocalAssetsEnabled: (enabled: boolean) => void;
  setAmmoWeightProfile: (ammoId: string, profile: AmmoWeightProfile) => void;
  setAreaProfileRangeOverride: (profileId: string, effectId: string, range: number) => void;
  setMutantGhoulRadiationRules: (enabled: boolean) => void;
  setGhoulRadiationHealingOption: (option: GhoulRadiationHealingOption) => void;
  setVisualTheme: (theme: CampaignVisualTheme) => void;
  setSystemSoundsEnabled: (enabled: boolean) => void;
  setCombatSoundsEnabled: (enabled: boolean) => void;
  setCombatVoiceVolume: (volume: number) => void;
  setCombatEffectsVolume: (volume: number) => void;
  setMusicEnabled: (enabled: boolean) => void;
  setMusicVolume: (volume: number) => void;
  setCombatVisualizerRadioControlsEnabled: (enabled: boolean) => void;
  saveRadioStations: (stations: RadioStation[]) => void;
  selectRadioStation: (stationId: string) => void;
  spendAP: (characterId: string, amount: number) => boolean;
  spendAttackResources: (
    apCharacterId: string,
    ammoCharacterId: string,
    weaponId: string | null,
    apCost: number,
    ammoCost: number,
  ) => boolean;
  restoreAP: (characterId: string, amount?: number) => void;
  /** Start a GM-timed combat skill. See TimedSkillActionRequest for AP/round timing. */
  startTimedSkillAction: (request: TimedSkillActionRequest) => string;
  /** Atomically spends AP, resolves or queues a Heal Fallen action, and syncs initiative. */
  resolveHealFallen: (request: HealFallenRequest) => string;
  /** Resolve the manual's one-hour robot Repair HP action without combat AP. */
  resolveRobotRepairHealing: (request: RobotRepairHealingRequest) => string;
  /** Resolve a ready delayed Heal Fallen action without spending more AP. */
  completeHealFallen: (request: CompleteHealFallenRequest) => string;
  /** Cancel a ready delayed Heal Fallen action; AP already spent are never refunded. */
  cancelCombatSkillAction: (actionId: string) => string;
  setPosition: (characterId: string, position: PositionType) => void;
  setKnockedOut: (characterId: string, rounds: number) => void;
  applyAreaAttack: (attack: AreaAttack, characterIds: string[], attackerCharacterId?: string, weaponName?: string) => string;
  markAreaEffectForRemoval: (characterId: string, effectId: string) => void;
  removeAreaEffect: (characterId: string, effectId: string) => void;
  addTempAC: (characterId: string, ac: number) => void;
  clearTempAC: (characterId: string) => void;

  spendAmmo: (characterId: string, weaponId: string, shots: number) => boolean;
  reloadWeapon: (characterId: string, weaponId: string) => void;
  jamWeapon: (characterId: string, weaponId: string) => void;
  setWeaponCondition: (characterId: string, weaponId: string, filledBoxes: number) => void;
  restorePremadeWeaponCondition: (characterId: string, weaponId: string) => void;
  setAmmoType: (characterId: string, weaponId: string, ammoTypeId: string | undefined) => void;
  equipWeapon: (characterId: string, weaponId: string, hand?: 'left' | 'right' | 'both') => void;
  setActiveWeapon: (characterId: string, weaponId: string) => void;

  addEffect: (characterId: string, effect: ActiveEffect) => void;
  removeEffect: (characterId: string, effectId: string) => void;
  applyChem: (characterId: string, effect: ActiveEffect) => void;
  useInventoryItem: (
    characterId: string,
    category: CharacterInventoryCategory,
    itemId: string,
    apCost: number,
    effect?: ActiveEffect,
    conditionId?: string,
    addiction?: { chemId: string; chemName: string; withdrawalMods?: Partial<SPECIALStats> },
    instant?: { hp?: number; ap?: number },
  ) => boolean;
  useCustomToolForAutomaticSuccess: (characterId: string, toolId: string, skill: SkillType) => boolean;

  addInjury: (characterId: string, injury: Injury) => void;
  removeInjury: (characterId: string, injuryId: string) => void;
  toggleInjury: (characterId: string, injuryId: string) => void;

  startCombat: (entries: InitiativeEntry[]) => void;
  endCombat: () => void;
  addInitiativeEntry: (entry: InitiativeEntry) => void;
  removeInitiativeEntry: (id: string) => void;
  updateInitiativeEntry: (entry: InitiativeEntry) => void;
  moveInitiativeEntry: (id: string, direction: 'up' | 'down') => void;
  nextTurn: () => void;
  nextRound: () => void;
  setActiveEntry: (id: string) => void;

  addCustomWeapon: (w: Weapon) => void;
  updateCustomWeapon: (w: Weapon) => void;
  deleteCustomWeapon: (id: string) => void;
  addCustomArmor: (a: Armor) => void;
  updateCustomArmor: (a: Armor) => void;
  deleteCustomArmor: (id: string) => void;
  addCustomAmmo: (a: AmmoType) => void;
  updateCustomAmmo: (a: AmmoType) => void;
  deleteCustomAmmo: (id: string) => void;
  addCustomConsumable: (consumable: CustomConsumable) => void;
  updateCustomConsumable: (consumable: CustomConsumable) => void;
  deleteCustomConsumable: (id: string) => void;
  addCustomTool: (tool: CustomToolProfile) => void;
  updateCustomTool: (tool: CustomToolProfile) => void;
  deleteCustomTool: (id: string) => void;
  addCustomVehicle: (vehicle: VehicleProfile) => void;
  updateCustomVehicle: (vehicle: VehicleProfile) => void;
  deleteCustomVehicle: (id: string) => void;

  addCustomBestiaryTemplate: (t: BestiaryTemplate) => void;
  removeCustomBestiaryTemplate: (id: string) => void;
  saveBuiltInBestiaryOverride: (t: BestiaryTemplate) => void;
  removeBuiltInBestiaryTemplate: (id: string) => void;
  restoreBuiltInBestiaryDefaults: () => void;
  setBestiaryPortrait: (id: string, selection: CatalogPortraitSelection) => void;
  setVehicleCatalogPortrait: (id: string, selection: CatalogPortraitSelection) => void;

  exportCampaign: () => string;
  importCampaign: (json: string) => Promise<CampaignImportResult>;
  saveCampaignTools: (tools: {
    lootTables: CampaignTable[];
    encounterTables: CampaignTable[];
    campaignMaps: CampaignMap[];
  }) => void;
  saveCampaignCurrencies: (currencies: CampaignCurrency[]) => void;
  saveCampaignMerchantShops: (shops: CampaignMerchantShop[]) => void;
  adjustCharacterCaps: (characterId: string, change: number, reason?: string) => boolean;
  awardCapsToParty: (amount: number, reason?: string) => boolean;
  applyCapsWalletAdjustment: (
    mode: CapsWalletMode,
    amount: number,
    selectedCharacterId?: string,
    reason?: string,
  ) => boolean;
  generateDefeatedEnemyLoot: (enemyIds?: string[]) => number;
  claimLootDrop: (characterId: string, dropId: string) => boolean;
  purchaseMerchantStock: (characterId: string, shopId: string, stockId: string, quantity?: number) => boolean;
  completeBarterDeal: (session: CampaignBarterSession) => boolean;
  saveEncounterPreset: (name: string) => EncounterPreset;
  storeEncounterPreset: (preset: EncounterPreset) => EncounterPreset;
  removeEncounterPreset: (presetId: string) => void;
  loadEncounterPreset: (preset: EncounterPreset, mode: EncounterPresetLoadMode) => Promise<void>;
  saveCustomRules: (rules: {
    customWeaponMods: CustomWeaponMod[];
    customPerks: CustomPerkDefinition[];
    deletedCustomPerks?: CustomPerkDefinition[];
    campaignRuleTags: CampaignRuleTag[];
  }) => void;
  saveCustomCombatVoiceProfiles: (profiles: CustomCombatVoiceProfile[]) => void;
  saveCustomCombatWeaponSoundProfiles: (profiles: CustomCombatWeaponSoundProfile[]) => void;
  saveCustomRaces: (races: CustomRaceDefinition[]) => void;
  saveCampaignRaceTags: (tags: CampaignRaceTag[]) => void;
  saveCampaignStatuses: (statuses: CampaignStatusDefinition[]) => void;
  saveCampaignChemTags: (tags: CampaignChemTag[]) => void;
}

export type CampaignImportResult =
  | { ok: true }
  | { ok: false; message: string };

const AppContext = createContext<AppContextValue | null>(null);

const initialTacticalBoard = createTacticalBoard();
const defaultState: AppState = markConditionSemanticsV2({
  tacticalBoard: initialTacticalBoard,
  tacticalMaps: [{
    id: 'map-default', name: 'Battlefield', board: initialTacticalBoard, crewLinks: {},
  }],
  activeTacticalMapId: 'map-default',
  tacticalError: null,
  campaignName: 'My Campaign',
  localCampaignRecoveryId: `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
  campaignElapsedMinutes: 0,
  radioStations: DEFAULT_RADIO_STATIONS.map(station => ({
    ...station,
    songs: station.songs.map(song => ({ ...song })),
  })),
  activeRadioStationId: DEFAULT_RADIO_STATION_ID,
  characters: [],
  customWeapons: [],
  customArmor: [],
  customAmmo: [],
  ammoWeightProfiles: {},
  customConsumables: [],
  customTools: [],
  customVehicles: [],
  customBestiaryTemplates: [],
  builtInBestiaryOverrides: [],
  removedBuiltInBestiaryTemplateIds: [],
  bestiaryPortraits: {},
  vehicleCatalogPortraits: {},
  bestiaryPortraitSettings: {},
  vehicleCatalogPortraitSettings: {},
  obstacleLibrary: { items: [], removedPresetIds: [], removedItemIds: [] },
  customWeaponMods: [],
  customPerks: [],
  deletedCustomPerks: [],
  customCombatVoiceProfiles: [],
  customCombatWeaponSoundProfiles: [],
  campaignRuleTags: [],
  customRaces: [],
  campaignRaceTags: [],
  campaignStatuses: [],
  campaignChemTags: [],
  lootTables: createDefaultEnemyLootTables({
    weapons: BUILT_IN_WEAPONS,
    armor: BUILT_IN_ARMOR,
    ammo: AMMO_TYPES,
    consumables: [...CHEMS, ...ALCOHOL_CONSUMABLES],
    tools: BUILT_IN_TOOLS,
    currencies: BUILT_IN_CURRENCIES,
  }, BUILT_IN_BESTIARY),
  lootTablesInitialized: true,
  customCurrencies: [],
  merchantShops: [],
  pendingLoot: [],
  lootedEnemyIds: [],
  encounterTables: [],
  campaignMaps: [],
  encounterPresets: [],
  areaProfileRangeOverrides: {},
  initiativeEntries: [],
  combatLogEntries: [],
  currentRound: 1,
  combatActive: false,
  activeEntryId: null,
  pendingVehicleTreadCrashes: [],
  pendingVehicleCollision: null,
  pendingCombatSkillActions: [],
  hardcoreRadiationRules: false,
  ...DEFAULT_CAMPAIGN_OPTIONS,
});

const genId = () => Date.now().toString() + Math.random().toString(36).substr(2, 9);
function prepareCharacterEffectForCampaignClock(
  character: Character,
  effect: ActiveEffect,
  now: number,
): { character: Character; effect: ActiveEffect } {
  if (effect.chemId === 'antidote') {
    return { character: removeOnePoisonDose(character), effect };
  }
  if (effect.chemId === 'radaway') {
    const nextCharacter = scheduleRadAway(character, effect, now);
    return {
      character: nextCharacter,
      effect: nextCharacter.effects?.find(item => item.id === effect.id) ?? effect,
    };
  }
  const preparedEffect = effect.poisonType
    ? schedulePoisonEffect(effect, now, character)
    : scheduleActiveEffect(effect, now);
  const nextCharacter = {
    ...character,
    effects: consolidatePoisonedEffects([...(character.effects ?? []), preparedEffect]),
    ...(preparedEffect.poisonType === 'C' ? {
      isKnockedOut: true,
      knockOutRoundsLeft: 0,
      position: 'prone' as const,
      campaignTimeKnockedOutUntilMinute: Math.max(
        character.campaignTimeKnockedOutUntilMinute ?? 0,
        now + 12 * CAMPAIGN_MINUTES_PER_HOUR,
      ),
    } : {}),
  };
  return {
    character: nextCharacter,
    effect: nextCharacter.effects?.find(item => item.id === preparedEffect.id) ?? preparedEffect,
  };
}
function validateTacticalMapName(name: string, maps: readonly TacticalMap[], exceptId?: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) throw new Error('Map names must be 1–80 characters.');
  if (maps.some(map => map.id !== exceptId
    && map.name.trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase())) {
    throw new Error('A map with that name already exists.');
  }
  return trimmed;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, commitState] = useState<AppState>(defaultState);
  const [combatVisualizerRadioExpanded, setCombatVisualizerRadioExpanded] = useState(true);
  const latestState = useRef(state);
  const [campaignSaveError, setCampaignSaveError] = useState(false);
  const [campaignSaveSucceeded, setCampaignSaveSucceeded] = useState(false);
  const [campaignSaveSuccessId, setCampaignSaveSuccessId] = useState(0);
  const [campaignSaveRetrying, setCampaignSaveRetrying] = useState(false);
  const [campaignAutoBackupError, setCampaignAutoBackupError] = useState<string | null>(null);
  const saveAttemptTrackerRef = useRef<ReturnType<typeof createCampaignSaveAttemptTracker> | null>(null);
  if (!saveAttemptTrackerRef.current) {
    saveAttemptTrackerRef.current = createCampaignSaveAttemptTracker(saved => {
      setCampaignSaveError(!saved);
      setCampaignSaveRetrying(false);
      setCampaignSaveSucceeded(saved);
      if (saved) setCampaignSaveSuccessId(id => id + 1);
    });
  }
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());
  // Imperative combat actions return a success flag to their caller. React may
  // defer functional state updaters, so evaluate them against the latest queued
  // snapshot here, then let React render the result. This also keeps successive
  // actions in one event ordered without spending the same inventory twice.
  const setState = useCallback((update: React.SetStateAction<AppState>) => {
    const previous = latestState.current;
    let next = typeof update === 'function' ? update(previous) : update;
    const activeMap = next.tacticalMaps?.find(map => map.id === next.activeTacticalMapId);
    if (activeMap && (next.tacticalBoard !== previous.tacticalBoard || next.characters !== previous.characters)) {
      const synchronizedMap = {
        ...activeMap,
        ...(next.tacticalBoard !== previous.tacticalBoard ? { board: next.tacticalBoard } : {}),
        ...(next.characters !== previous.characters ? { crewLinks: crewLinksForCharacters(next.characters) } : {}),
      };
      next = {
        ...next,
        tacticalMaps: next.tacticalMaps.map(map => map.id === activeMap.id ? synchronizedMap : map),
      };
    }
    latestState.current = next;
    commitState(next);
  }, []);
  const addCombatLogEntry = useCallback((
    text: string,
    kind: CombatLogEntry['kind'] = 'action',
    attackerId?: string,
    defenderId?: string,
  ): string => {
    const normalizedText = text.trim().slice(0, 4000);
    if (!normalizedText) return '';
    const entry: CombatLogEntry = {
      id: genId(),
      createdAt: Date.now(),
      text: normalizedText,
      kind,
      ...(attackerId ? { attackerId } : {}),
      ...(defenderId ? { defenderId } : {}),
    };
    setState(s => ({ ...s, combatLogEntries: [...(s.combatLogEntries ?? []), entry] }));
    return entry.id;
  }, [setState]);
  const updateCombatLogEntry = useCallback((id: string, text: string): boolean => {
    const normalizedText = text.trim().slice(0, 4000);
    if (!id || !normalizedText) return false;
    const currentEntries = latestState.current.combatLogEntries ?? [];
    if (!currentEntries.some(entry => entry.id === id && entry.kind === 'attack')) return false;
    setState(s => ({
      ...s,
      combatLogEntries: (s.combatLogEntries ?? []).map(entry =>
        entry.id === id && entry.kind === 'attack' ? { ...entry, text: normalizedText } : entry),
    }));
    return true;
  }, [setState]);
  const clearCombatLogEntries = useCallback(() => {
    setState(s => s.combatLogEntries.length ? { ...s, combatLogEntries: [] } : s);
  }, [setState]);
  const dismissPendingVehicleTreadCrash = useCallback((eventId: string) => {
    setState(current => current.pendingVehicleTreadCrashes.some(event => event.id === eventId)
      ? {
        ...current,
        pendingVehicleTreadCrashes: current.pendingVehicleTreadCrashes.map(event => event.id === eventId
          ? { ...event, dismissed: true }
          : event),
      }
      : current);
  }, [setState]);
  const reopenPendingVehicleTreadCrash = useCallback((eventId: string) => {
    setState(current => current.pendingVehicleTreadCrashes.some(event => event.id === eventId)
      ? {
        ...current,
        pendingVehicleTreadCrashes: current.pendingVehicleTreadCrashes.map(event => event.id === eventId
          ? { ...event, dismissed: false }
          : event),
      }
      : current);
  }, [setState]);
  const dismissPendingVehicleCollision = useCallback((eventId: string) => {
    setState(current => current.pendingVehicleCollision?.id === eventId
      ? { ...current, pendingVehicleCollision: { ...current.pendingVehicleCollision, dismissed: true } }
      : current);
  }, [setState]);
  const reopenPendingVehicleCollision = useCallback((eventId: string) => {
    setState(current => current.pendingVehicleCollision?.id === eventId
      ? { ...current, pendingVehicleCollision: { ...current.pendingVehicleCollision, dismissed: false } }
      : current);
  }, [setState]);
  const updatePendingVehicleTreadCrash = useCallback((
    eventId: string,
    resolution: Partial<VehicleTreadCrashResolution>,
  ) => {
    setState(current => {
      const event = current.pendingVehicleTreadCrashes.find(item => item.id === eventId);
      if (!event) return current;
      const validCharacterIds = new Set(current.characters.map(character => character.id));
      return {
        ...current,
        pendingVehicleTreadCrashes: current.pendingVehicleTreadCrashes.map(item => item.id === eventId
          ? {
            ...item,
            resolution: normalizeVehicleTreadCrashResolution(
              { ...item.resolution, ...resolution },
              item.speedKph,
              validCharacterIds,
            ),
          }
          : item),
      };
    });
  }, [setState]);
  const queueVehiclePilotCrash = useCallback((
    vehicleCharacterId: string,
    speedKph: number | null,
    cause: 'pilot-failure' | 'nudge' = 'pilot-failure',
    impactCell?: BoardCell,
  ) => {
    const snapshot = latestState.current;
    const vehicleCharacter = snapshot.characters.find(character =>
      character.id === vehicleCharacterId && !!character.vehicle,
    );
    if (!vehicleCharacter?.vehicle) return;
    const collision = cause === 'pilot-failure' && !snapshot.pendingVehicleCollision
      ? nextVehiclePathCollision(snapshot.tacticalBoard, vehicleCharacterId, snapshot.characters)
      : null;
    if (collision) {
      const collisionEvent: VehicleCollisionEvent = { ...collision, id: genId() };
      setState(current => {
        if (current.pendingVehicleCollision) return current;
        return {
          ...current,
          pendingVehicleCollision: collisionEvent,
          tacticalBoard: {
            ...current.tacticalBoard,
            tokens: current.tacticalBoard.tokens.map(token => token.characterId === vehicleCharacterId
              ? { ...token, ...collision.impactCell, facing: token.path?.facing ?? token.facing, speedKph: collision.speedKph }
              : token),
          },
        };
      });
      return;
    }
    const event: VehicleTreadCrashEvent = {
      id: genId(),
      vehicleCharacterId,
      vehicleName: vehicleCharacter.name,
      category: vehicleCharacter.vehicle.category,
      speedKph: speedKph === null ? null : Math.max(0, speedKph),
      wasMoving: speedKph === null ? vehicleCharacter.vehicle.inMotion : speedKph > 0,
      cause,
    };
    setState(current => {
      const duplicate = current.pendingVehicleTreadCrashes.some(item =>
        item.vehicleCharacterId === vehicleCharacterId && item.cause === cause,
      );
      const token = current.tacticalBoard.tokens.find(item => item.characterId === vehicleCharacterId);
      const path = token?.path && (token.path.check === 'failure' || cause === 'nudge') ? token.path : undefined;
      const crashCell = impactCell ?? path?.cells.at(-1);
      const collisionPath = cause === 'nudge' && path && impactCell
        ? {
          ...path,
          check: 'failure' as const,
          cells: path.cells.slice(0, Math.max(1, path.cells.findIndex(cell =>
            cell.q === impactCell.q && cell.r === impactCell.r,
          ) + 1)),
          crashResolved: false,
        }
        : path;
      const destination = crashCell;
      const tacticalBoard = token && path && destination
        ? {
          ...current.tacticalBoard,
          tokens: current.tacticalBoard.tokens.map(item => item.characterId === vehicleCharacterId
            ? { ...item, ...crashCell, facing: path.facing, speedKph: path.speedKph, path: collisionPath }
            : item),
        }
        : token && impactCell
          ? {
            ...current.tacticalBoard,
            tokens: current.tacticalBoard.tokens.map(item => item.characterId === vehicleCharacterId
              ? { ...item, ...impactCell, ...(speedKph === null ? {} : { speedKph }) }
              : item),
          }
          : current.tacticalBoard;
      return {
        ...current,
        tacticalBoard,
        ...(duplicate ? {} : { pendingVehicleTreadCrashes: [...current.pendingVehicleTreadCrashes, event] }),
      };
    });
  }, [setState]);
  const finishVehicleMovementOnDriverTurn = useCallback((vehicleCharacterId: string) => {
    setState(current => {
      if (!current.vehicleMovesOnDriverTurn || current.pendingVehicleCollision) return current;
      const vehicle = current.characters.find(character =>
        character.id === vehicleCharacterId && !!character.vehicle && !character.inStorage,
      );
      const activeEntry = current.initiativeEntries.find(entry => entry.id === current.activeEntryId);
      const token = current.tacticalBoard.tokens.find(item => item.characterId === vehicleCharacterId);
      const path = token?.path?.round === current.currentRound ? token.path : undefined;
      if (!vehicle || !activeEntry || activeEntry.turnKind === 'vehicle'
        || activeEntry.characterId !== vehicle.vehicleCrew?.pilotCharacterId
        || path?.check !== 'success' || token?.lastMovedRound === current.currentRound) return current;

      const collision = nextVehiclePathCollision(current.tacticalBoard, vehicleCharacterId, current.characters);
      if (collision) {
        return {
          ...current,
          pendingVehicleCollision: { ...collision, id: genId() },
          tacticalBoard: {
            ...current.tacticalBoard,
            tokens: current.tacticalBoard.tokens.map(item => item.characterId === vehicleCharacterId
              ? {
                ...item,
                ...collision.impactCell,
                facing: item.path?.facing ?? item.facing,
                speedKph: collision.speedKph,
              }
              : item),
          },
        };
      }
      try {
        const tacticalBoard = resolveImmediateDriverVehicleMovement(
          current.tacticalBoard, vehicleCharacterId, current.currentRound, current.characters,
          activeEntry.characterId ?? null, current.vehicleMovesOnDriverTurn,
        );
        return {
          ...current,
          tacticalBoard,
          tacticalError: null,
          characters: current.characters.map(character => {
            const movedToken = tacticalBoard.tokens.find(item => item.characterId === character.id);
            return character.vehicle && movedToken
              ? {
                ...character,
                vehicleTurnSpentRound: current.currentRound,
                vehicle: { ...character.vehicle, inMotion: movedToken.speedKph > 0 },
              }
              : character;
          }),
        };
      } catch (error) {
        return { ...current, tacticalError: (error as Error).message };
      }
    });
  }, [setState]);
  const completePendingVehicleCrash = useCallback((eventId: string) => {
    setState(current => {
      const event = current.pendingVehicleTreadCrashes.find(item => item.id === eventId);
      if (!event) return current;
      const capsizeSummary = event.category === 'boat' ? event.resolution?.capsizeSummary : undefined;
      const combatLogEntries = capsizeSummary
        ? [...(current.combatLogEntries ?? []), {
          id: genId(),
          createdAt: Date.now(),
          kind: 'action' as const,
          defenderId: event.vehicleCharacterId,
          text: `${event.vehicleName} capsized. Crew overboard: ${capsizeSummary.crewNames.join(', ') || 'none'}. `
            + `Sunk gear: ${capsizeSummary.sunkGearLabels.join(', ') || 'none'}.`,
        }]
        : current.combatLogEntries;
      return {
        ...current,
        combatLogEntries,
        tacticalBoard: event.cause === 'pilot-failure' || event.cause === 'nudge'
          ? {
            ...current.tacticalBoard,
            tokens: current.tacticalBoard.tokens.map(token => {
              if (token.characterId !== event.vehicleCharacterId || token.path?.check !== 'failure') return token;
              const vehicle = current.characters.find(character => character.id === event.vehicleCharacterId);
              const activeEntry = current.initiativeEntries.find(entry => entry.id === current.activeEntryId);
              const resolvesOnDriverTurn = current.vehicleMovesOnDriverTurn
                && activeEntry?.turnKind !== 'vehicle'
                && activeEntry?.characterId === vehicle?.vehicleCrew?.pilotCharacterId;
              return resolvesOnDriverTurn
                ? { ...token, speedKph: 0, path: undefined, lastMovedRound: current.currentRound }
                : { ...token, path: { ...token.path, crashResolved: true } };
            }),
          }
          : current.tacticalBoard,
        characters: event.cause === 'pilot-failure' || event.cause === 'nudge'
          ? current.characters.map(character => {
            if (!character.vehicle || character.id !== event.vehicleCharacterId) return character;
            const activeEntry = current.initiativeEntries.find(entry => entry.id === current.activeEntryId);
            const resolvesOnDriverTurn = current.vehicleMovesOnDriverTurn
              && activeEntry?.turnKind !== 'vehicle'
              && activeEntry?.characterId === character.vehicleCrew?.pilotCharacterId;
            return resolvesOnDriverTurn
              ? {
                ...character,
                vehicleTurnSpentRound: current.currentRound,
                vehicle: { ...character.vehicle, inMotion: false },
              }
              : character;
          })
          : current.characters,
        pendingVehicleTreadCrashes: current.pendingVehicleTreadCrashes.filter(item => item.id !== eventId),
      };
    });
    const current = latestState.current;
    const activeEntry = current.initiativeEntries.find(entry => entry.id === current.activeEntryId);
    const activeVehicle = current.vehicleMovesOnDriverTurn && activeEntry?.characterId
      ? current.characters.find(character => character.vehicleCrew?.pilotCharacterId === activeEntry.characterId)
      : undefined;
    if (activeVehicle) finishVehicleMovementOnDriverTurn(activeVehicle.id);
  }, [finishVehicleMovementOnDriverTurn, setState]);
  const helpWreckageCrew = useCallback((helperCharacterId: string, trappedCharacterId: string) => {
    const current = latestState.current;
    const helper = current.characters.find(character => character.id === helperCharacterId);
    const trapped = current.characters.find(character => character.id === trappedCharacterId);
    const activeEntry = current.initiativeEntries.find(entry => entry.id === current.activeEntryId);
    const assignment = findVehicleCrewAssignment(current.characters, trappedCharacterId);
    const sameVehicle = assignment
      && findVehicleCrewAssignment(current.characters, helperCharacterId)?.vehicle.id === assignment.vehicle.id;
    if (!helper || !trapped || !assignment || !sameVehicle || !trapped.wreckageEscape?.brokenLimb
      || helper.isKnockedOut || helper.wreckageEscape?.brokenLimb || helper.injuries.some(injury => injury.isActive)
      || activeEntry?.turnKind === 'vehicle' || activeEntry?.characterId !== helperCharacterId
      || activeEntry.currentAP <= 0) return false;
    setState(state => {
      let characters = state.characters;
      let tacticalBoard = state.tacticalBoard;
      assignVehicleSeatExclusive({
        characters: state.characters,
        vehicleId: assignment.vehicle.id,
        seat: assignment.seat,
        crewId: undefined,
        updateCharacter: updated => {
          characters = characters.map(character => character.id === updated.id ? updated : character);
        },
        updateBoard: update => { tacticalBoard = update(tacticalBoard); },
      });
      characters = characters.map(character => {
        if (character.id === trappedCharacterId) return { ...character, wreckageEscape: undefined };
        if (character.id === helperCharacterId) return { ...character, currentAP: 0 };
        if (character.id !== assignment.vehicle.id || !character.vehicleCrew) return character;
        return {
          ...character,
          vehicleCrew: {
            ...character.vehicleCrew,
            restrainedCharacterIds: character.vehicleCrew.restrainedCharacterIds?.filter(id => id !== trappedCharacterId),
          },
        };
      });
      return {
        ...state,
        characters,
        tacticalBoard,
        initiativeEntries: state.initiativeEntries.map(entry =>
          entry.characterId === helperCharacterId ? { ...entry, currentAP: 0 } : entry,
        ),
      };
    });
    return true;
  }, [setState]);
  const collectNewTreadCrashEvents = useCallback((
    before: AppState,
    after: AppState,
  ): VehicleTreadCrashEvent[] => {
    if (!before.combatActive) return [];
    return after.characters.flatMap(character => {
      const prior = before.characters.find(candidate => candidate.id === character.id);
      if (!prior?.vehicle || !character.vehicle
        || !prior.vehicle.systems.some(system => system.kind === 'tread')
        || !vehicleTreadsOperational(prior.vehicle)
        || vehicleTreadsOperational(character.vehicle)) return [];
      const token = before.tacticalBoard.tokens.find(candidate => candidate.characterId === character.id);
      const wasMoving = prior.vehicle.inMotion;
      const speedKph = !wasMoving ? 0 : token && token.speedKph > 0 ? token.speedKph : null;
      return [{
        id: genId(),
        vehicleCharacterId: character.id,
        vehicleName: character.name,
        category: character.vehicle.category,
        speedKph,
        wasMoving,
        cause: 'tread-failure',
      }];
    });
  }, []);
  const updateTacticalBoard = useCallback((update: (board: TacticalBoard) => TacticalBoard) => {
    const board = update(latestState.current.tacticalBoard);
    const previous = latestState.current.tacticalBoard;
    if ((board.grid !== previous.grid || board.metersPerCell !== previous.metersPerCell)
      && previous.tokens.some(t => t.path)) throw new Error('Cancel queued driving paths before changing the grid or its scale.');
    if (!isTacticalBoard(board)
      || !obstacleLibraryReferencesValidInCampaign(board, latestState.current.tacticalMaps, latestState.current.obstacleLibrary)) {
      throw new Error(`Invalid board settings or image budget exceeded (${(MAX_BOARD_ASSET_LENGTH / 1e6).toFixed(0)} MB per board image, ${(MAX_BOARD_TOTAL_ASSETS / 1e6).toFixed(0)} MB per map).`);
    }
    setState(s => ({ ...s, tacticalBoard: board, tacticalError: null }));
  }, [setState]);
  const updateObstacleLibrary = useCallback((update: (library: ObstacleLibrary) => ObstacleLibrary) => {
    const library = update(latestState.current.obstacleLibrary);
    if (!isObstacleLibrary(library)
      || !obstacleLibraryReferencesValidInCampaign(
        latestState.current.tacticalBoard, latestState.current.tacticalMaps, library,
      )) {
      throw new Error(`Invalid obstacle library; each image may use up to ${(MAX_OBSTACLE_IMAGE_LENGTH / 1e6).toFixed(0)} MB and library images up to ${(MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS / 1e6).toFixed(0)} MB. Keep items used on a map in the library.`);
    }
    setState(state => ({ ...state, obstacleLibrary: library }));
  }, [setState]);
  const createTacticalMap = useCallback((name: string) => {
    const s = latestState.current;
    const safeName = validateTacticalMapName(name, s.tacticalMaps);
    if (s.tacticalMaps.length >= MAX_TACTICAL_MAPS) throw new Error(`Campaigns can contain up to ${MAX_TACTICAL_MAPS} maps.`);
    const map: TacticalMap = {
      id: genId(),
      name: safeName,
      board: createTacticalBoard(),
      crewLinks: crewLinksForCharacters(s.characters),
    };
    setState(current => ({
      ...current,
      tacticalMaps: [...current.tacticalMaps, map],
      activeTacticalMapId: map.id,
      tacticalBoard: map.board,
      tacticalError: null,
    }));
  }, [setState]);
  const renameTacticalMap = useCallback((mapId: string, name: string) => {
    const s = latestState.current;
    const safeName = validateTacticalMapName(name, s.tacticalMaps, mapId);
    if (!s.tacticalMaps.some(map => map.id === mapId)) throw new Error('That map no longer exists.');
    setState(current => ({
      ...current,
      tacticalMaps: current.tacticalMaps.map(map => map.id === mapId ? { ...map, name: safeName } : map),
    }));
  }, [setState]);
  const duplicateTacticalMap = useCallback((mapId: string) => {
    const s = latestState.current;
    const source = s.tacticalMaps.find(map => map.id === mapId);
    if (!source) throw new Error('That map no longer exists.');
    if (s.tacticalMaps.length >= MAX_TACTICAL_MAPS) throw new Error(`Campaigns can contain up to ${MAX_TACTICAL_MAPS} maps.`);
    const baseName = `Copy of ${source.name}`.slice(0, 80);
    let name = baseName;
    let suffix = 2;
    while (s.tacticalMaps.some(map => map.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      const ending = ` ${suffix++}`;
      name = `${baseName.slice(0, 80 - ending.length)}${ending}`;
    }
    const map: TacticalMap = {
      id: genId(),
      name,
      board: JSON.parse(JSON.stringify(source.board)) as TacticalBoard,
      crewLinks: JSON.parse(JSON.stringify(source.crewLinks)) as TacticalMap['crewLinks'],
    };
    setState(current => ({
      ...current,
      tacticalMaps: [...current.tacticalMaps, map],
      activeTacticalMapId: map.id,
      tacticalBoard: map.board,
      characters: current.characters.map(character => character.vehicle
        ? { ...character, vehicleCrew: map.crewLinks[character.id] }
        : character),
      tacticalError: null,
    }));
  }, [setState]);
  const selectTacticalMap = useCallback((mapId: string) => {
    setState(s => {
      const map = s.tacticalMaps.find(candidate => candidate.id === mapId);
      if (!map) throw new Error('That map no longer exists.');
      return {
        ...s,
        activeTacticalMapId: map.id,
        tacticalBoard: map.board,
        characters: s.characters.map(character => character.vehicle
          ? { ...character, vehicleCrew: map.crewLinks[character.id] }
          : character),
        tacticalError: null,
      };
    });
  }, [setState]);
  const deleteTacticalMap = useCallback((mapId: string) => {
    setState(s => {
      if (s.tacticalMaps.length <= 1) throw new Error('Keep at least one map in the campaign.');
      const index = s.tacticalMaps.findIndex(map => map.id === mapId);
      if (index < 0) throw new Error('That map no longer exists.');
      const tacticalMaps = s.tacticalMaps.filter(map => map.id !== mapId);
      if (mapId !== s.activeTacticalMapId) return { ...s, tacticalMaps };
      const map = tacticalMaps[Math.min(index, tacticalMaps.length - 1)];
      return {
        ...s,
        tacticalMaps,
        activeTacticalMapId: map.id,
        tacticalBoard: map.board,
        characters: s.characters.map(character => character.vehicle
          ? { ...character, vehicleCrew: map.crewLinks[character.id] }
          : character),
      };
    });
  }, [setState]);
  const recordTacticalAttack = useCallback((actorId: string) => {
    setState(s => ({ ...s, tacticalBoard: { ...s.tacticalBoard, tokens: s.tacticalBoard.tokens.map(t => {
      if (!s.characters.some(c => c.id === t.characterId && c.vehicleCrew?.pilotCharacterId === actorId)) return t;
      const path = t.path;
      if (!path || path.round !== s.currentRound || path.driverAttackPenalty) return { ...t, driverAttackedRound: s.currentRound };
      const target = Math.max(0, path.target - 20);
      return { ...t, driverAttackedRound: s.currentRound, path: { ...path, driverAttackPenalty: true, target,
        check: path.roll !== undefined ? (path.roll <= target ? 'success' : 'failure') : 'pending' } };
    }) } }));
  }, [setState]);
  const moveTacticalToken = useCallback((characterId: string, cell: BoardCell, gm: boolean, allowOutOfTurn = false) => {
    const s = latestState.current;
    const token = s.tacticalBoard.tokens.find(t => t.characterId === characterId);
    const character = s.characters.find(c => c.id === characterId && !c.inStorage);
    if (!token || !character || boardTokenFor(characterId, s.tacticalBoard, s.characters)?.characterId !== characterId) throw new Error('Disembark this crew member before moving them independently.');
    const hasActiveInitiative = s.combatActive && s.initiativeEntries.length > 0;
    const isActiveTurn = s.initiativeEntries.some(e => e.id === s.activeEntryId && e.characterId === characterId);
    if (!gm && hasActiveInitiative && !isActiveTurn && !allowOutOfTurn) throw new Error('Rules-based movement requires this character’s active turn.');
    const facing = facingToward(token, cell, s.tacticalBoard.grid);
    const destination = { ...token, ...cell, ...(facing === null ? {} : { facing }) };
    let movement: { cost: number; token: typeof destination };
    if (s.tacticalBoard.movementMode === 'free') {
      const preview = previewFreeWalking(
        character,
        token,
        cell,
        s.tacticalBoard,
        `${s.currentRound}:${s.activeEntryId}`,
        gm,
      );
      if (preview.error) throw new Error(preview.error);
      movement = { cost: preview.cost, token: preview.token };
    } else {
      const blockingObstacle = movementObstacleOnPath(token, walkingPathCells(token, cell, s.tacticalBoard.grid), s.tacticalBoard);
      if (blockingObstacle) throw new Error(`Movement is blocked by ${blockingObstacle.name}.`);
      movement = gm ? { cost: 0, token: destination } : planWalking(character, token, cell, s.tacticalBoard, `${s.currentRound}:${s.activeEntryId}`);
    }
    const movedToken = facing === null ? movement.token : { ...movement.token, facing };
    const tacticalBoard = { ...s.tacticalBoard, tokens: s.tacticalBoard.tokens.map(t => t.characterId === characterId ? movedToken : t) };
    if (!isTacticalBoard(tacticalBoard)) throw new Error('Position is outside the supported board coordinates.');
    setState(current => ({
      ...current, tacticalBoard, tacticalError: null,
      characters: current.characters.map(c => c.id === characterId ? { ...c, currentAP: c.currentAP - movement.cost } : c),
      initiativeEntries: current.initiativeEntries.map(e => e.characterId === characterId ? { ...e, currentAP: Math.max(0, e.currentAP - movement.cost) } : e),
    }));
  }, [setState]);
  const [loaded, setLoaded] = useState(false);
  const [campaignLoadRevision, setCampaignLoadRevision] = useState(0);
  const skipNextPersistRef = useRef<string | null>(null);
  const autoBackupObservedStateRef = useRef<string | null>(null);
  const autoBackupLoadRevisionRef = useRef(campaignLoadRevision);

  const persistCampaignSnapshot = useCallback((serialized: string) => {
    const tracker = saveAttemptTrackerRef.current!;
    const attempt = tracker.begin();
    setCampaignSaveSucceeded(false);
    let saved = false;
    const write = persistQueueRef.current.catch(() => {}).then(async () => {
      saved = await saveCampaignSnapshot(AsyncStorage, STORAGE_KEY, serialized);
    });
    persistQueueRef.current = write;
    return write.then(() => {
      tracker.complete(attempt, saved);
      return saved;
    });
  }, []);

  const retryCampaignSave = useCallback(() => {
    setCampaignSaveRetrying(true);
    return persistCampaignSnapshot(JSON.stringify(compactCampaignSnapshotState(latestState.current)));
  }, [persistCampaignSnapshot]);

  useEffect(() => {
    loadCampaignSnapshot(AsyncStorage, STORAGE_KEY).then(raw => {
      if (raw) {
        try {
          const parsed = reconcileInitiativeCharacters(normalizePersistedState(JSON.parse(raw) as AppState));
          setState({ ...defaultState, ...parsed });
        } catch (_) {}
      }
      setLoaded(true);
    });
  }, []);

  // Player replica: the host's campaign is shown here but never saved over the player's own campaign.
  const replicaRef = useRef<{ stash: AppState; baseline: ReplicaSlice } | null>(null);
  const loadedRef = useRef(false);
  loadedRef.current = loaded;
  const saveAutoBackup = useCallback(async (
    reason: CampaignAutoBackupReason,
    snapshot: AppState = latestState.current,
  ): Promise<CampaignAutoBackup | null> => {
    const compact = compactCampaignSnapshotState(snapshot);
    const backup = await createCampaignAutoBackup(AsyncStorage, {
      campaignName: snapshot.campaignName,
      campaignId: snapshot.localCampaignRecoveryId,
      serializedState: JSON.stringify(compact),
      reason,
    });
    if (backup) {
      setCampaignAutoBackupError(null);
    } else if (reason !== 'edit') {
      throw new Error('A campaign recovery snapshot could not be created.');
    }
    return backup;
  }, []);
  const getCampaignAutoBackups = useCallback(
    () => listCampaignAutoBackups(
      AsyncStorage,
      latestState.current.campaignName,
      latestState.current.localCampaignRecoveryId,
    ),
    [],
  );
  const restoreCampaignAutoBackup = useCallback(async (backupId: string): Promise<boolean> => {
    if (replicaRef.current) return false;
    const current = latestState.current;
    const backup = (await listCampaignAutoBackups(
      AsyncStorage,
      current.campaignName,
      current.localCampaignRecoveryId,
    ))
      .find(item => item.id === backupId);
    if (!backup) return false;

    await saveAutoBackup('before-restore', current);
    let restoredState: AppState;
    try {
      const parsed = JSON.parse(backup.serializedState) as unknown;
      if (!isRecord(parsed) || !Array.isArray(parsed.characters)) return false;
      restoredState = reconcileInitiativeCharacters(normalizePersistedState(parsed as unknown as AppState));
    } catch {
      return false;
    }
    const serialized = JSON.stringify(compactCampaignSnapshotState(restoredState));
    if (!await persistCampaignSnapshot(serialized)) {
      setCampaignAutoBackupError('The restored campaign could not be saved. The current campaign was kept.');
      return false;
    }
    skipNextPersistRef.current = serialized;
    autoBackupObservedStateRef.current = serialized;
    setState(restoredState);
    setCampaignLoadRevision(revision => revision + 1);
    return true;
  }, [persistCampaignSnapshot, saveAutoBackup, setState]);
  useEffect(() => {
    if (!loaded || replicaRef.current || state.tacticalBoard.fogOfWarEnabled !== true) return;
    const nextBoard = updateExploredFogCells(state.tacticalBoard, state.characters);
    if (nextBoard === state.tacticalBoard) return;
    setState(current => {
      if (replicaRef.current || current.tacticalBoard.fogOfWarEnabled !== true) return current;
      const updatedBoard = updateExploredFogCells(current.tacticalBoard, current.characters);
      return updatedBoard === current.tacticalBoard ? current : { ...current, tacticalBoard: updatedBoard };
    });
  }, [loaded, setState, state.characters, state.tacticalBoard]);
  useEffect(() => subscribeReplica(message => {
    if (message.type === 'exit') {
      const active = replicaRef.current;
      if (!active) return;
      replicaRef.current = null;
      setState(active.stash);
      return;
    }
    if (!loadedRef.current) return;
    if (!replicaRef.current) {
      replicaRef.current = { stash: latestState.current, baseline: { characters: [], initiativeEntries: [], combatLogEntries: [], tokens: [] } };
    }
    setState(current => {
      const next = { ...current, ...message.data } as AppState;
      if (message.board) {
        const board = message.board.board as TacticalBoard;
        next.tacticalBoard = board;
        next.activeTacticalMapId = message.board.mapId;
        next.tacticalMaps = [{ id: message.board.mapId, name: message.board.mapName, board, crewLinks: crewLinksForCharacters(next.characters) }];
        next.obstacleLibrary = { items: message.board.library as ObstacleLibrary['items'], removedPresetIds: [] };
      }
      return next;
    });
    const applied = latestState.current;
    replicaRef.current.baseline = {
      characters: applied.characters, initiativeEntries: applied.initiativeEntries,
      combatLogEntries: applied.combatLogEntries, tokens: applied.tacticalBoard.tokens,
    };
  }), [setState]);
  useEffect(() => {
    const active = replicaRef.current;
    if (!active) return undefined;
    const timer = setTimeout(() => {
      const patch = computePlayerPatch(active.baseline, {
        characters: state.characters, initiativeEntries: state.initiativeEntries,
        combatLogEntries: state.combatLogEntries, tokens: state.tacticalBoard.tokens,
      }, genId());
      if (patch) uploadReplicaPatch(patch);
    }, 60);
    return () => clearTimeout(timer);
  }, [state.characters, state.initiativeEntries, state.combatLogEntries, state.tacticalBoard]);

  /** Host side: merge one player's validated patch. Returns an error message when it was rejected. */
  const applyPlayerPatch = useCallback((patch: PlayerStatePatch, selfCharacterId: string | null, restricted: boolean) => {
    const current = latestState.current;
    const result = mergePlayerPatch({
      characters: current.characters, initiativeEntries: current.initiativeEntries,
      combatLogEntries: current.combatLogEntries, tokens: current.tacticalBoard.tokens,
    }, patch, selfCharacterId, restricted);
    if (!result.ok) return result.error;
    setState(s => ({
      ...s,
      characters: result.slice.characters.map(character => {
        const token = result.slice.tokens.find(item => item.characterId === character.id);
        return character.vehicle && token
          ? { ...character, vehicle: { ...character.vehicle, inMotion: token.speedKph > 0 } }
          : character;
      }),
      initiativeEntries: result.slice.initiativeEntries,
      combatLogEntries: result.slice.combatLogEntries,
      tacticalBoard: result.slice.tokens === s.tacticalBoard.tokens ? s.tacticalBoard : { ...s.tacticalBoard, tokens: result.slice.tokens },
    }));
    return null;
  }, [setState]);

  useEffect(() => {
    if (!loaded || replicaRef.current) return;
    const serialized = JSON.stringify(compactCampaignSnapshotState(state));
    if (skipNextPersistRef.current === serialized) {
      skipNextPersistRef.current = null;
      return;
    }
    skipNextPersistRef.current = null;
    void persistCampaignSnapshot(serialized);
  }, [state, loaded, persistCampaignSnapshot]);

  useEffect(() => {
    if (!loaded || replicaRef.current) return;
    const serialized = JSON.stringify(compactCampaignSnapshotState(state));
    if (autoBackupObservedStateRef.current === null
      || autoBackupLoadRevisionRef.current !== campaignLoadRevision) {
      autoBackupObservedStateRef.current = serialized;
      autoBackupLoadRevisionRef.current = campaignLoadRevision;
      return;
    }
    if (autoBackupObservedStateRef.current === serialized) return;
    autoBackupObservedStateRef.current = serialized;
    void saveAutoBackup('edit').catch(error => {
      setCampaignAutoBackupError(error instanceof Error
        ? error.message
        : 'A campaign recovery snapshot could not be saved.');
    });
  }, [campaignLoadRevision, loaded, saveAutoBackup, state]);

  const activePortraitUris = state.characters
    .map(character => character.portrait)
    .filter((uri): uri is string => !!uri);
  const customVehiclePortraitUris = state.customVehicles
    .map(vehicle => vehicle.portrait)
    .filter((uri): uri is string => !!uri);
  const activePortraitSignature = [...activePortraitUris, ...customVehiclePortraitUris].sort().join('\n');
  useEffect(() => {
    if (!loaded) return;
    cleanupUnreferencedPortraitImports(new Set([...activePortraitUris, ...customVehiclePortraitUris]));
  }, [loaded, activePortraitSignature]);

  // ─── Character CRUD ─────────────────────────────────────────────────────────

  const addCharacter = useCallback((char: Character) => {
    const migratedCharacter = migrateLegacyTraitPerks(char);
    setState(s => {
      const allWeapons = [...BUILT_IN_WEAPONS, ...s.customWeapons];
      const allAmmo = [...AMMO_TYPES, ...s.customAmmo];
      const normalized = normalizeCharacterAmmoStates(migratedCharacter, allWeapons, allAmmo, s.customWeaponMods);
      const addedCharacter = syncRadiationTimeEvents(s.automaticInventoryTrackingEnabled
        ? provisionNpcAmmo(normalized, allWeapons, allAmmo)
        : normalized, s.campaignElapsedMinutes);
      const driverEntry = addedCharacter.vehicleCrew?.pilotCharacterId
        ? s.initiativeEntries.find(entry => entry.characterId === addedCharacter.vehicleCrew?.pilotCharacterId && entry.turnKind !== 'vehicle')
        : undefined;
      const initiativeEntries = s.combatActive && addedCharacter.vehicle
        ? syncVehicleInitiativeEntries([
            ...s.initiativeEntries,
            createVehicleInitiativeEntry(addedCharacter, driverEntry),
          ], [...s.characters, addedCharacter], s.vehicleMovesOnDriverTurn)
        : s.initiativeEntries;
      return {
        ...markConditionSemanticsV2(s),
        characters: [...s.characters, addedCharacter],
        initiativeEntries,
      };
    });
  }, []);

  const updateCharacter = useCallback((char: Character) => {
    const before = latestState.current;
    const migratedCharacter = migrateLegacyTraitPerks(char);
    setState(s => {
      const allArmor = [...BUILT_IN_ARMOR, ...s.customArmor];
      const sheet = resolveCharacterArmorSheet(
        migratedCharacter, allArmor, false, s.hardcoreRadiationRules, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
      );
      const vehicleStructure = migratedCharacter.vehicle?.systems.find(system => system.kind === 'structure')
        ?? migratedCharacter.vehicle?.systems[0];
      const normalized = normalizeCharacterAmmoStates(
        {
          ...migratedCharacter,
          ...(migratedCharacter.vehicle && vehicleStructure ? {
            maxHp: vehicleStructure.maxHp,
            currentHp: vehicleStructure.currentHp,
            armorClass: migratedCharacter.vehicle.armorClass,
            manualDerivedStats: { ...migratedCharacter.manualDerivedStats, armorClass: migratedCharacter.vehicle.armorClass, maxAP: 0, sequence: 0 },
          } : {}),
          currentAP: migratedCharacter.vehicle ? 0 : Math.min(migratedCharacter.currentAP, sheet.maxAP),
        },
        [...BUILT_IN_WEAPONS, ...s.customWeapons],
        [...AMMO_TYPES, ...s.customAmmo],
      );
      const characterWithNpcAmmo = s.automaticInventoryTrackingEnabled
        ? provisionNpcAmmo(normalized, [...BUILT_IN_WEAPONS, ...s.customWeapons], [...AMMO_TYPES, ...s.customAmmo])
        : normalized;
      const previousCharacter = s.characters.find(c => c.id === migratedCharacter.id);
      const characterAfterRaceChange = syncRadiationTimeEvents(previousCharacter
        ? {
            ...applyGhoulRaceChange(characterWithNpcAmmo, previousCharacter.race, characterWithNpcAmmo.race),
            ...(previousCharacter.vehicle && characterWithNpcAmmo.vehicle
              && previousCharacter.vehicleTurnSpentRound !== undefined
              ? { vehicleTurnSpentRound: previousCharacter.vehicleTurnSpentRound }
              : {}),
          }
        : characterWithNpcAmmo, s.campaignElapsedMinutes);
      const updatedCharacters = s.characters.map(c => c.id === migratedCharacter.id ? characterAfterRaceChange : c);
      let updatedInitiativeEntries = syncVehicleInitiativeEntries(
        s.initiativeEntries.map(entry =>
          entry.characterId === migratedCharacter.id
            ? migratedCharacter.vehicle
              ? {
                  ...syncInitiativeEntrySheet(entry, sheet),
                  currentHp: normalized.currentHp,
                  maxHp: normalized.maxHp,
                  armorClass: migratedCharacter.vehicle.armorClass,
                  maxAP: 0,
                  currentAP: 0,
                }
              : syncInitiativeEntrySheet(entry, sheet)
            : entry
        ),
        updatedCharacters,
        s.vehicleMovesOnDriverTurn,
      );
      if (
        s.combatActive
        && previousCharacter?.inStorage
        && !characterAfterRaceChange.inStorage
        && characterAfterRaceChange.vehicle
        && !updatedInitiativeEntries.some(entry => entry.turnKind === 'vehicle' && entry.characterId === characterAfterRaceChange.id)
      ) {
        const driverEntry = characterAfterRaceChange.vehicleCrew?.pilotCharacterId
          ? updatedInitiativeEntries.find(entry =>
              entry.characterId === characterAfterRaceChange.vehicleCrew?.pilotCharacterId && entry.turnKind !== 'vehicle')
          : undefined;
        updatedInitiativeEntries = syncVehicleInitiativeEntries([
          ...updatedInitiativeEntries,
          createVehicleInitiativeEntry(characterAfterRaceChange, driverEntry, undefined, s.currentRound),
        ], updatedCharacters, s.vehicleMovesOnDriverTurn);
      }
      if (
        s.combatActive
        && s.vehicleMovesOnDriverTurn
        && previousCharacter?.vehicleCrew?.pilotCharacterId
        && !characterAfterRaceChange.vehicleCrew?.pilotCharacterId
        && characterAfterRaceChange.vehicle
        && !updatedInitiativeEntries.some(entry =>
          entry.turnKind === 'vehicle' && entry.characterId === characterAfterRaceChange.id)
      ) {
        updatedInitiativeEntries = syncVehicleInitiativeEntries([
          ...updatedInitiativeEntries,
          createVehicleInitiativeEntry(characterAfterRaceChange, undefined, undefined, s.currentRound),
        ], updatedCharacters, true);
      }
      const activeEntryId = updatedInitiativeEntries.some(entry => entry.id === s.activeEntryId)
        ? s.activeEntryId
        : updatedInitiativeEntries[0]?.id ?? null;
      return {
        ...s,
        characters: updatedCharacters,
        initiativeEntries: activeEntryId === s.activeEntryId
          ? updatedInitiativeEntries
          : updatedInitiativeEntries.map(entry => ({ ...entry, isActive: entry.id === activeEntryId })),
        activeEntryId,
        pendingVehicleCollision: clearPendingVehicleCollisionForStoredVehicle(
          s.pendingVehicleCollision,
          previousCharacter,
          characterAfterRaceChange,
        ),
      };
    });
    const events = collectNewTreadCrashEvents(before, latestState.current);
    if (events.length) setState(current => ({
      ...current,
      pendingVehicleTreadCrashes: [
        ...current.pendingVehicleTreadCrashes,
        ...events.filter(event => !current.pendingVehicleTreadCrashes.some(item =>
          item.vehicleCharacterId === event.vehicleCharacterId && item.cause === event.cause,
        )),
      ],
    }));
  }, [collectNewTreadCrashEvents]);

  const importIndividualCharacterBundle = useCallback((
    bundle: PortableCharacterBundle,
    choice: 'replace' | 'keep' | 'cancel',
    importCharacter: boolean,
    soundProfileChoices: CharacterSoundProfileChoices = {},
  ) => {
    setState(current => applyPortableCharacterBundle(
      current,
      bundle,
      choice,
      importCharacter,
      (candidate, importedCharacter, replaceExisting) => {
        // Keep campaign-status IDs on the character; their names come only from
        // the destination campaign's catalog, which this character transfer never replaces.
        const migratedCharacter = migrateLegacyTraitPerks(
          discardNonGhoulRadiationHealingProgress(importedCharacter),
        );
        const existingCharacter = candidate.characters.find(character => character.id === migratedCharacter.id);
        if (!existingCharacter) {
          const allWeapons = [...BUILT_IN_WEAPONS, ...candidate.customWeapons];
          const allAmmo = [...AMMO_TYPES, ...candidate.customAmmo];
          const normalized = normalizeCharacterAmmoStates(
            migratedCharacter, allWeapons, allAmmo, candidate.customWeaponMods,
          );
          const addedCharacter = candidate.automaticInventoryTrackingEnabled
            ? provisionNpcAmmo(normalized, allWeapons, allAmmo)
            : normalized;
          const driverEntry = addedCharacter.vehicleCrew?.pilotCharacterId
            ? candidate.initiativeEntries.find(entry =>
                entry.characterId === addedCharacter.vehicleCrew?.pilotCharacterId && entry.turnKind !== 'vehicle')
            : undefined;
          const initiativeEntries = candidate.combatActive && addedCharacter.vehicle
            ? syncVehicleInitiativeEntries([
                ...candidate.initiativeEntries,
                createVehicleInitiativeEntry(addedCharacter, driverEntry),
              ], [...candidate.characters, addedCharacter], candidate.vehicleMovesOnDriverTurn)
            : candidate.initiativeEntries;
          return {
            ...markConditionSemanticsV2(candidate),
            characters: [...candidate.characters, addedCharacter],
            initiativeEntries,
          };
        }
        if (!replaceExisting) return candidate;

        const allArmor = [...BUILT_IN_ARMOR, ...candidate.customArmor];
        const sheet = resolveCharacterArmorSheet(
          migratedCharacter,
          allArmor,
          false,
          candidate.hardcoreRadiationRules,
          candidate.mutantGhoulRadiationRules,
          candidate.ghoulRadiationHealingOption,
        );
        const vehicleStructure = migratedCharacter.vehicle?.systems.find(system => system.kind === 'structure')
          ?? migratedCharacter.vehicle?.systems[0];
        const normalized = normalizeCharacterAmmoStates(
          {
            ...migratedCharacter,
            ...(migratedCharacter.vehicle && vehicleStructure ? {
              maxHp: vehicleStructure.maxHp,
              currentHp: vehicleStructure.currentHp,
              armorClass: migratedCharacter.vehicle.armorClass,
              manualDerivedStats: {
                ...migratedCharacter.manualDerivedStats,
                armorClass: migratedCharacter.vehicle.armorClass,
                maxAP: 0,
                sequence: 0,
              },
            } : {}),
            currentAP: migratedCharacter.vehicle ? 0 : Math.min(migratedCharacter.currentAP, sheet.maxAP),
          },
          [...BUILT_IN_WEAPONS, ...candidate.customWeapons],
          [...AMMO_TYPES, ...candidate.customAmmo],
        );
        const normalizedCharacterWithNpcAmmo = candidate.automaticInventoryTrackingEnabled
          ? provisionNpcAmmo(normalized, [...BUILT_IN_WEAPONS, ...candidate.customWeapons], [
              ...AMMO_TYPES,
              ...candidate.customAmmo,
            ])
          : normalized;
        const characterWithNpcAmmo = {
          ...normalizedCharacterWithNpcAmmo,
          ...(existingCharacter.vehicle && normalizedCharacterWithNpcAmmo.vehicle
            && existingCharacter.vehicleTurnSpentRound !== undefined
            ? { vehicleTurnSpentRound: existingCharacter.vehicleTurnSpentRound }
            : {}),
        };
        const characterAfterRaceChange = applyGhoulRaceChange(
          characterWithNpcAmmo,
          existingCharacter.race,
          characterWithNpcAmmo.race,
        );
        const updatedCharacters = candidate.characters.map(character =>
          character.id === migratedCharacter.id ? characterAfterRaceChange : character);
        let updatedInitiativeEntries = syncVehicleInitiativeEntries(
          candidate.initiativeEntries.map(entry =>
            entry.characterId === migratedCharacter.id
              ? migratedCharacter.vehicle
                ? {
                    ...syncInitiativeEntrySheet(entry, sheet),
                    currentHp: normalized.currentHp,
                    maxHp: normalized.maxHp,
                    armorClass: migratedCharacter.vehicle.armorClass,
                    maxAP: 0,
                    currentAP: 0,
                  }
                : syncInitiativeEntrySheet(entry, sheet)
              : entry,
          ),
          updatedCharacters,
          candidate.vehicleMovesOnDriverTurn,
        );
        if (
          candidate.combatActive
          && existingCharacter.inStorage
          && !characterAfterRaceChange.inStorage
          && characterAfterRaceChange.vehicle
          && !updatedInitiativeEntries.some(entry =>
            entry.turnKind === 'vehicle' && entry.characterId === characterAfterRaceChange.id)
        ) {
          const driverEntry = characterAfterRaceChange.vehicleCrew?.pilotCharacterId
            ? updatedInitiativeEntries.find(entry =>
                entry.characterId === characterAfterRaceChange.vehicleCrew?.pilotCharacterId
                && entry.turnKind !== 'vehicle')
            : undefined;
          updatedInitiativeEntries = syncVehicleInitiativeEntries([
            ...updatedInitiativeEntries,
            createVehicleInitiativeEntry(characterAfterRaceChange, driverEntry, undefined, candidate.currentRound),
          ], updatedCharacters, candidate.vehicleMovesOnDriverTurn);
        }
        const activeEntryId = updatedInitiativeEntries.some(entry => entry.id === candidate.activeEntryId)
          ? candidate.activeEntryId
          : updatedInitiativeEntries[0]?.id ?? null;
        return {
          ...candidate,
          characters: updatedCharacters,
          initiativeEntries: activeEntryId === candidate.activeEntryId
            ? updatedInitiativeEntries
            : updatedInitiativeEntries.map(entry => ({ ...entry, isActive: entry.id === activeEntryId })),
          activeEntryId,
        };
      },
      soundProfileChoices,
    ));
  }, [setState]);

  const deleteCharacter = useCallback((id: string) => {
    setState(s => {
      const canceled = cancelActionsForCharacterIds(
        s.characters.filter(c => c.id !== id),
        s.pendingCombatSkillActions,
        new Set([id]),
      );
      const updatedCharacters = canceled.characters.map(character => {
        const crew = character.vehicleCrew;
        if (!crew) return character;
        const passengerCharacterIds = Object.fromEntries(
          Object.entries(crew.passengerCharacterIds ?? {}).filter(([, crewId]) => crewId !== id),
        );
        return {
          ...character,
          vehicleCrew: {
            ...crew,
            pilotCharacterId: crew.pilotCharacterId === id ? undefined : crew.pilotCharacterId,
            gunnerCharacterId: crew.gunnerCharacterId === id ? undefined : crew.gunnerCharacterId,
            passengerCharacterIds: Object.keys(passengerCharacterIds).length ? passengerCharacterIds : undefined,
          },
        };
      });
      const tacticalMaps = s.tacticalMaps.map(map => {
        const crewLinks = { ...map.crewLinks };
        delete crewLinks[id];
        for (const [vehicleId, crew] of Object.entries(crewLinks)) {
          const passengerCharacterIds = Object.fromEntries(
            Object.entries(crew.passengerCharacterIds ?? {}).filter(([, crewId]) => crewId !== id),
          );
          crewLinks[vehicleId] = {
            ...crew,
            pilotCharacterId: crew.pilotCharacterId === id ? undefined : crew.pilotCharacterId,
            gunnerCharacterId: crew.gunnerCharacterId === id ? undefined : crew.gunnerCharacterId,
            passengerCharacterIds: Object.keys(passengerCharacterIds).length ? passengerCharacterIds : undefined,
          };
        }
        return { ...map, crewLinks };
      });
      let initiativeEntries = s.initiativeEntries.filter(entry => entry.characterId !== id);
      if (s.combatActive && s.vehicleMovesOnDriverTurn) {
        const existingVehicleIds = new Set(
          initiativeEntries.filter(entry => entry.turnKind === 'vehicle').map(entry => entry.characterId),
        );
        const newlyUnpiloted = s.characters
          .filter(character => character.vehicle && character.vehicleCrew?.pilotCharacterId === id
            && !updatedCharacters.find(updated => updated.id === character.id)?.inStorage
            && !existingVehicleIds.has(character.id))
          .map(character => {
            const updatedVehicle = updatedCharacters.find(updated => updated.id === character.id)!;
            return createVehicleInitiativeEntry(updatedVehicle, undefined, undefined, s.currentRound);
          });
        initiativeEntries = [...initiativeEntries, ...newlyUnpiloted];
      }
      initiativeEntries = syncCombatSkillInitiative(
        initiativeEntries,
        updatedCharacters,
        [...BUILT_IN_ARMOR, ...s.customArmor],
        s.hardcoreRadiationRules,
        s.mutantGhoulRadiationRules,
        s.ghoulRadiationHealingOption,
        s.vehicleMovesOnDriverTurn,
      );
      const activeEntryId = initiativeEntries.some(entry => entry.id === s.activeEntryId)
        ? s.activeEntryId
        : initiativeEntries[0]?.id ?? null;
      return {
        ...s,
        characters: updatedCharacters,
        tacticalMaps,
        initiativeEntries: activeEntryId === s.activeEntryId
          ? initiativeEntries
          : initiativeEntries.map(entry => ({ ...entry, isActive: entry.id === activeEntryId })),
        activeEntryId,
        pendingCombatSkillActions: canceled.pendingActions,
        tacticalBoard: { ...s.tacticalBoard, tokens: (() => {
          const removed = s.characters.find(c => c.id === id);
          const anchor = s.tacticalBoard.tokens.find(t => t.characterId === id);
          const tokens = s.tacticalBoard.tokens.filter(t => t.characterId !== id);
          if (removed?.vehicle && anchor) {
            for (const crewId of [
              removed.vehicleCrew?.pilotCharacterId,
              removed.vehicleCrew?.gunnerCharacterId,
              ...Object.values(removed.vehicleCrew?.passengerCharacterIds ?? {}),
            ]) {
              if (crewId && updatedCharacters.some(c => c.id === crewId) && !tokens.some(t => t.characterId === crewId)) tokens.push(makeBoardToken(crewId, anchor));
            }
          }
          return tokens;
        })() },
      };
    });
  }, []);

  const cloneCharacter = useCallback((id: string) => {
    setState(s => {
      const sourceIndex = s.characters.findIndex(character => character.id === id);
      if (sourceIndex < 0) return s;
      const source = s.characters[sourceIndex];
      const characters = [...s.characters];
      characters.splice(sourceIndex + 1, 0, {
        ...source,
        id: genId(),
        name: `${source.name} (Clone)`,
        injuries: (source.injuries ?? []).map(injury => ({ ...injury })),
      });
      return { ...s, characters };
    });
  }, []);

  const moveCharacter = useCallback((characterId: string, targetCharacterId: string) => {
    setState(s => {
      const fromIndex = s.characters.findIndex(character => character.id === characterId);
      const targetIndex = s.characters.findIndex(character => character.id === targetCharacterId);
      if (fromIndex < 0 || targetIndex < 0 || fromIndex === targetIndex) return s;
      if (!!s.characters[fromIndex].inStorage !== !!s.characters[targetIndex].inStorage) return s;
      const characters = [...s.characters];
      [characters[fromIndex], characters[targetIndex]] = [characters[targetIndex], characters[fromIndex]];
      return { ...s, characters };
    });
  }, []);

  // ─── Combat Stats ────────────────────────────────────────────────────────────

  const applyDamage = useCallback((characterId: string, damage: number) => {
    setState(s => {
      const characters = s.characters.map(character => {
        if (character.id !== characterId) return character;
        if (!character.vehicle) return { ...character, currentHp: Math.max(0, character.currentHp - damage) };
        const updatedVehicle = applyVehicleSystemDamage(character.vehicle, 'structure', damage);
        const structure = updatedVehicle.systems.find(system => system.kind === 'structure') ?? updatedVehicle.systems[0];
        return {
          ...character,
          vehicle: updatedVehicle,
          currentHp: structure?.currentHp ?? character.currentHp,
          maxHp: structure?.maxHp ?? character.maxHp,
        };
      });
      const updated = characters.find(character => character.id === characterId);
      return {
        ...s,
        characters,
        initiativeEntries: s.initiativeEntries.map(entry => entry.characterId === characterId
          ? { ...entry, currentHp: updated?.currentHp ?? entry.currentHp, maxHp: updated?.maxHp ?? entry.maxHp }
          : entry),
      };
    });
  }, []);

  const applyCombatDamage = useCallback((
    requestId: string,
    characterId: string,
    damage: number,
    damagingHits: number,
    location?: string,
    vehicleSystemId?: string,
    attackerCharacterId?: string,
    empAttack = false,
    explosiveAttack = false,
    firePackHit = false,
    armorBypassCritical = false,
  ) => {
    const before = latestState.current;
    const fireEffect = firePackHit ? {
      id: genId(),
      kind: 'fire' as const,
      name: 'On Fire',
      persistent: true,
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 0,
      damageType: 'fire' as const,
    } : undefined;
    setState(s => {
      if (s.damageReceiptIds?.includes(requestId)) return s;
      const target = s.characters.find(character => character.id === characterId);
      if (!target) return s;
      if (!target.vehicle) {
        const equipmentDamageState = applyEquipmentDamage(s, [...BUILT_IN_ARMOR, ...s.customArmor],
          requestId, characterId, damage, damagingHits, location);
        const damagedState = fireEffect
          ? {
              ...equipmentDamageState,
              characters: equipmentDamageState.characters.map(character => character.id === characterId
                ? { ...character, areaEffects: [...(character.areaEffects ?? []), fireEffect] }
                : character),
            }
          : equipmentDamageState;
        const reward = applyRabidKillAPReward(
          damagedState.characters,
          damagedState.initiativeEntries,
          characterId,
          target.currentHp,
          attackerCharacterId,
          character => charMaxAP(
            character, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
            s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
          ),
        );
        return reward ? { ...damagedState, ...reward } : damagedState;
      }
      const systemId = target.vehicle.systems.some(system => system.id === vehicleSystemId)
        ? vehicleSystemId!
        : (target.vehicle.systems.find(system => system.kind === 'structure')?.id ?? target.vehicle.systems[0]?.id);
      if (!systemId) return s;
      const targetSystem = target.vehicle.systems.find(system => system.id === systemId);
      if (empAttack && (!targetSystem || !isVehicleSystemElectronic(targetSystem))) {
        return {
          ...s,
          damageReceiptIds: [...(s.damageReceiptIds ?? []), requestId].slice(-64),
        };
      }
      // EMP damage is always confined to its selected electronic system,
      // regardless of whether the caller also classified the attack as explosive.
      const updatedVehicle = empAttack
        ? applyVehicleBlastDamage(target.vehicle, damage, systemId, true)
        : explosiveAttack && !armorBypassCritical
          ? applyVehicleBlastDamage(target.vehicle, damage, systemId)
          : applyVehicleSystemDamage(target.vehicle, systemId, damage);
      const structure = updatedVehicle.systems.find(system => system.kind === 'structure') ?? updatedVehicle.systems[0];
      const characters = s.characters.map(character => character.id === characterId
        ? {
            ...character,
            vehicle: updatedVehicle,
            currentHp: structure?.currentHp ?? character.currentHp,
            maxHp: structure?.maxHp ?? character.maxHp,
          }
        : character);
      return {
        ...s,
        characters,
        initiativeEntries: s.initiativeEntries.map(entry => entry.characterId === characterId
          ? { ...entry, currentHp: structure?.currentHp ?? entry.currentHp, maxHp: structure?.maxHp ?? entry.maxHp }
          : entry),
        damageReceiptIds: [...(s.damageReceiptIds ?? []), requestId].slice(-64),
      };
    });
    const events = collectNewTreadCrashEvents(before, latestState.current);
    if (events.length) setState(current => ({
      ...current,
      pendingVehicleTreadCrashes: [
        ...current.pendingVehicleTreadCrashes,
        ...events.filter(event => !current.pendingVehicleTreadCrashes.some(item =>
          item.vehicleCharacterId === event.vehicleCharacterId && item.cause === event.cause,
        )),
      ],
    }));
  }, [collectNewTreadCrashEvents]);

  const healCharacter = useCallback((characterId: string, amount: number) => {
    setState(s => {
      const char = s.characters.find(c => c.id === characterId);
      if (!char) return s;
      const nextHp = resolveHpChange(char, Math.max(0, amount));
      return {
        ...s,
        characters: s.characters.map(c => c.id === characterId ? { ...c, currentHp: nextHp } : c),
        initiativeEntries: s.initiativeEntries.map(e => e.characterId === characterId
          ? { ...e, currentHp: Math.min(e.maxHp, nextHp) }
          : e),
      };
    });
  }, []);

  const spendAP = useCallback((characterId: string, amount: number): boolean => {
    let success = false;
    setState(s => {
      const char = s.characters.find(c => c.id === characterId);
      if (!char || char.currentAP < amount) { success = false; return s; }
      success = true;
      return {
        ...s,
        characters: s.characters.map(c => c.id === characterId
          ? { ...c, currentAP: c.currentAP - amount }
          : c),
        initiativeEntries: s.initiativeEntries.map(e => e.characterId === characterId
          ? { ...e, currentAP: e.currentAP - amount }
          : e),
      };
    });
    return success;
  }, []);

  const spendAttackResources = useCallback((
    apCharacterId: string,
    ammoCharacterId: string,
    weaponId: string | null,
    apCost: number,
    ammoCost: number,
  ): boolean => {
    let success = false;
    setState(s => {
      const apCharacter = s.characters.find(character => character.id === apCharacterId);
      if (!apCharacter || apCost < 0 || ammoCost < 0 || apCharacter.currentAP < apCost) return s;

      let nextAmmoStates: WeaponAmmoState[] | null = null;
      if (ammoCost > 0) {
        const ammoCharacter = s.characters.find(character => character.id === ammoCharacterId);
        const weapon = weaponId
          ? [...BUILT_IN_WEAPONS, ...s.customWeapons].find(item => item.id === weaponId)
          : undefined;
        if (!ammoCharacter || !weapon) return s;
        if (weapon.magazineSize > 0) {
          const existing = ammoCharacter.weaponAmmoStates.find(state => state.weaponId === weaponId);
          const loaded = existing?.currentAmmo ?? effectiveMagazineSize(weapon, s.customWeaponMods);
          const remaining = spendLoadedAmmo(loaded, ammoCost);
          if (remaining === null) return s;
          nextAmmoStates = ammoCharacter.weaponAmmoStates.filter(state => state.weaponId !== weaponId);
          nextAmmoStates.push({
            weaponId: weapon.id,
            currentAmmo: remaining,
            conditionBoxes: clampConditionBoxes(existing?.conditionBoxes ?? 0),
            ammoTypeId: resolveEquippedAmmoTypeId(weapon, existing?.ammoTypeId, [...AMMO_TYPES, ...s.customAmmo]),
          });
        }
      }

      success = true;
      if (apCost === 0 && !nextAmmoStates) return s;
      return {
        ...s,
        characters: s.characters.map(character => {
          if (character.id !== apCharacterId && !(character.id === ammoCharacterId && nextAmmoStates)) return character;
          return {
            ...character,
            ...(character.id === apCharacterId ? { currentAP: character.currentAP - apCost } : {}),
            ...(character.id === ammoCharacterId && nextAmmoStates ? { weaponAmmoStates: nextAmmoStates } : {}),
          };
        }),
        initiativeEntries: s.initiativeEntries.map(entry => entry.characterId === apCharacterId
          ? { ...entry, currentAP: Math.max(0, entry.currentAP - apCost) }
          : entry),
      };
    });
    return success;
  }, []);

  const restoreAP = useCallback((characterId: string, amount?: number) => {
    setState(s => {
      const char = s.characters.find(c => c.id === characterId);
      if (!char) return s;
      if (isRevivedAPRestricted(char, s.currentRound)) return s;
      const maxAP = charMaxAP(
        char, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
        s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
      );
      const currentAP = amount !== undefined ? Math.min(maxAP, char.currentAP + amount) : maxAP;
      return {
        ...s,
        characters: s.characters.map(c => c.id === characterId ? { ...c, currentAP } : c),
        initiativeEntries: s.initiativeEntries.map(e => e.characterId === characterId
          ? { ...e, maxAP, currentAP: amount !== undefined ? Math.min(maxAP, e.currentAP + amount) : maxAP }
          : e),
      };
    });
  }, []);

  const startTimedSkillAction = useCallback((request: TimedSkillActionRequest): string => {
    const requestId = genId();
    setState(s => {
      const actor = s.characters.find(c => c.id === request.actorId);
      const reject = (reason: string) => ({ ...s, combatSkillReceipt: { requestId, kind: 'general' as const, status: 'rejected' as const, actorId: request.actorId, spentAP: 0, reason } });
      if (!actor) return reject('The acting character was not found.');
      if (!s.combatActive || !s.initiativeEntries.some(entry => entry.characterId === actor.id)) return reject('Timed skills require an active, tracked combatant.');
      if (s.pendingCombatSkillActions.some(action => action.actorId === actor.id)) return reject('This combatant already has a pending skill action.');
      if (!request.label.trim()) return reject('Enter a label for the timed skill action.');
      const plan = planTimedSkillAP({ availableAP: actor.currentAP, apCost: request.apCost, durationRounds: request.durationRounds, confirmSpendAllRemaining: request.confirmSpendAllRemaining });
      if (!plan.valid) return reject(plan.reason ?? 'This skill action cannot begin.');
      const completesOnRound = s.currentRound + plan.completionRoundOffset;
      const action: TimedCombatSkillAction = { id: requestId, kind: 'general', actorId: actor.id, label: request.label.trim(), startedRound: s.currentRound, completesOnRound, apCost: request.apCost, spentAP: plan.spentAP, armorOnlyAC: plan.armorOnlyAC };
      const updated = { ...actor, currentAP: actor.currentAP - plan.spentAP, combatDefenseSuppressed: plan.armorOnlyAC || actor.combatDefenseSuppressed };
      const characters = s.characters.map(c => c.id === actor.id ? updated : c);
      return {
        ...s, characters,
        initiativeEntries: syncCombatSkillInitiative(
          s.initiativeEntries, characters, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
          s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption, s.vehicleMovesOnDriverTurn,
        ),
        pendingCombatSkillActions: plan.completionRoundOffset ? [...s.pendingCombatSkillActions, action] : s.pendingCombatSkillActions,
        combatSkillReceipt: { requestId, kind: 'general', status: plan.completionRoundOffset ? 'pending' : 'completed', actorId: actor.id, spentAP: plan.spentAP, completesOnRound },
      };
    });
    return requestId;
  }, []);

  const resolveHealFallen = useCallback((request: HealFallenRequest): string => {
    const requestId = genId();
    setState(s => {
      const actor = s.characters.find(c => c.id === request.actorId);
      const target = s.characters.find(c => c.id === request.targetId);
      const reject = (reason: string) => ({ ...s, combatSkillReceipt: { requestId, kind: 'healFallen' as const, status: 'rejected' as const, actorId: request.actorId, targetId: request.targetId, spentAP: 0, reason } });
      if (!actor || !target) return reject('The healer or unconscious target was not found.');
      if (actor.isKnockedOut) return reject('An unconscious healer cannot use Heal Fallen.');
      if (s.pendingCombatSkillActions.some(action => action.actorId === actor.id)) return reject('This combatant already has a pending skill action.');
      if (!isHealFallenTarget(target)) return reject('Heal Fallen can only be used on an unconscious target.');
      if (!canUseHealFallenSkill(target, request.skill)) return reject(target.race === 'robot' ? 'Robots require Science or Repair for Heal Fallen.' : 'Living targets require First Aid or Doctor for Heal Fallen.');
      const apCost = getHealFallenAPCost(actor);
      const plan = planTimedSkillAP({ availableAP: actor.currentAP, apCost, durationRounds: 1, confirmSpendAllRemaining: request.confirmSpendAllRemaining });
      if (!plan.valid) return reject(plan.reason ?? 'Heal Fallen cannot begin.');
      if (plan.completionRoundOffset > 0 && request.resolution) {
        return reject('Underfunded Heal Fallen resolves at the healer’s next own turn; do not supply an outcome yet.');
      }
      if (plan.completionRoundOffset > 0 && (!s.combatActive || !s.initiativeEntries.some(entry => entry.characterId === actor.id))) {
        return reject('Delayed Heal Fallen requires an active, tracked combatant.');
      }
      const allArmor = [...BUILT_IN_ARMOR, ...s.customArmor];
      const resolution = request.resolution
        ? resolveCombatSkillOutcome(request.resolution, effectiveCombatSkillValue(
          actor, request.skill, allArmor, s.hardcoreRadiationRules, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
        ))
        : undefined;
      if (request.resolution && !resolution) return reject('A d100 result from 1 to 100 is required for Roll d100.');
      if (!plan.completionRoundOffset && !resolution) return reject('A d100 result from 1 to 100 is required for Roll d100.');
      const completesOnRound = s.currentRound + plan.completionRoundOffset;
      const action: TimedCombatSkillAction = { id: requestId, kind: 'healFallen', actorId: actor.id, targetId: target.id, skill: request.skill, label: 'Heal Fallen', startedRound: s.currentRound, completesOnRound, apCost, spentAP: plan.spentAP, armorOnlyAC: plan.armorOnlyAC, resolution: resolution ?? undefined };
      const updated = { ...actor, currentAP: actor.currentAP - plan.spentAP, combatDefenseSuppressed: plan.armorOnlyAC || actor.combatDefenseSuppressed };
      let characters = s.characters.map(c => c.id === actor.id ? updated : c);
      if (!plan.completionRoundOffset && resolution?.success) {
        const restoredHp = request.skill === 'repair'
          ? applyTightNutsRepairHealing(1, target.race, target.traits)
          : 1;
        characters = applyHealFallenOutcome(characters, target.id, true, s.currentRound, restoredHp).combatants;
      }
      return {
        ...s, characters,
        initiativeEntries: syncCombatSkillInitiative(
          s.initiativeEntries, characters, allArmor, s.hardcoreRadiationRules,
          s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption, s.vehicleMovesOnDriverTurn,
        ),
        pendingCombatSkillActions: plan.completionRoundOffset ? [...s.pendingCombatSkillActions, action] : s.pendingCombatSkillActions,
        combatSkillReceipt: { requestId, kind: 'healFallen', status: plan.completionRoundOffset ? 'pending' : 'completed', actorId: actor.id, targetId: target.id, spentAP: plan.spentAP, completesOnRound, success: plan.completionRoundOffset ? undefined : resolution?.success },
      };
    });
    return requestId;
  }, []);

  const resolveRobotRepairHealing = useCallback((request: RobotRepairHealingRequest): string => {
    const requestId = genId();
    setState(s => {
      const actor = s.characters.find(c => c.id === request.actorId);
      const target = s.characters.find(c => c.id === request.targetId);
      const reject = (reason: string) => ({
        ...s,
        combatSkillReceipt: {
          requestId, kind: 'robotRepair' as const, status: 'rejected' as const,
          actorId: request.actorId, targetId: request.targetId, spentAP: 0, reason,
        },
      });
      if (!actor || !target) return reject('The mechanic or robot was not found.');
      if (actor.isKnockedOut) return reject('An unconscious mechanic cannot perform robot Repair.');
      if (target.race !== 'robot') return reject('Robot Repair HP can only be used on a robot.');
      if (target.currentHp >= target.maxHp) return reject('This robot already has maximum HP.');
      const allArmor = [...BUILT_IN_ARMOR, ...s.customArmor];
      const resolution = resolveCombatSkillOutcome(
        request.resolution,
        effectiveCombatSkillValue(
          actor, 'repair', allArmor, s.hardcoreRadiationRules,
          s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
        ),
      );
      if (!resolution) return reject('A d100 result from 1 to 100 is required for Roll d100.');
      const repairDice = request.repairDice ?? [];
      if (resolution.success && (
        repairDice.length !== 2
        || repairDice.some(die => !Number.isInteger(die) || die < 1 || die > 10)
      )) {
        return reject('A successful robot Repair requires two d10 results from 1 to 10.');
      }
      const outcome = applyRobotRepairHealing(target, resolution.success, repairDice);
      const characters = outcome.applied
        ? s.characters.map(character => character.id === target.id ? outcome.target : character)
        : s.characters;
      return {
        ...s,
        characters,
        initiativeEntries: outcome.applied
          ? syncCombatSkillInitiative(
              s.initiativeEntries, characters, allArmor, s.hardcoreRadiationRules,
              s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption, s.vehicleMovesOnDriverTurn,
            )
          : s.initiativeEntries,
        combatSkillReceipt: {
          requestId,
          kind: 'robotRepair',
          status: 'completed',
          actorId: actor.id,
          targetId: target.id,
          spentAP: 0,
          success: resolution.success,
          rolledHp: outcome.rolledHp,
          restoredHp: outcome.restoredHp,
          reason: resolution.success
            ? `Repair succeeded: ${outcome.rolledHp} HP rolled, ${outcome.restoredHp} HP restored.`
            : 'Repair check failed; no HP restored.',
        },
      };
    });
    return requestId;
  }, []);

  const completeHealFallen = useCallback((request: CompleteHealFallenRequest): string => {
    const requestId = genId();
    setState(s => {
      const action = s.pendingCombatSkillActions.find(candidate =>
        candidate.id === request.actionId && candidate.kind === 'healFallen' && candidate.readyToResolve,
      );
      const reject = (reason: string) => ({
        ...s,
        combatSkillReceipt: { requestId, kind: 'healFallen' as const, status: 'rejected' as const, actorId: action?.actorId ?? '', targetId: action?.targetId, spentAP: 0, reason },
      });
      if (!action || !action.targetId || !action.skill) return reject('That Heal Fallen action is not ready to resolve.');
      const actor = s.characters.find(c => c.id === action.actorId);
      const target = s.characters.find(c => c.id === action.targetId);
      const finishWithoutHealing = (reason: string) => ({
        ...s,
        pendingCombatSkillActions: s.pendingCombatSkillActions.filter(candidate => candidate.id !== action.id),
        combatSkillReceipt: { requestId, kind: 'healFallen' as const, status: 'completed' as const, actorId: action.actorId, targetId: action.targetId, spentAP: 0, completesOnRound: action.completesOnRound, success: false, reason },
      });
      if (!actor || actor.isKnockedOut) return finishWithoutHealing('The healer cannot complete Heal Fallen while unconscious or absent.');
      if (!target || !target.isKnockedOut) return finishWithoutHealing('Heal Fallen cannot affect a missing or conscious target.');
      const resolution = resolveCombatSkillOutcome(
        request.resolution,
        effectiveCombatSkillValue(
          actor, action.skill, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
          s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
        ),
      );
      if (!resolution) return reject('A d100 result from 1 to 100 is required for Roll d100.');
      const restoredHp = action.skill === 'repair'
        ? applyTightNutsRepairHealing(1, target.race, target.traits)
        : 1;
      const outcome = applyHealFallenOutcome(s.characters, target.id, resolution.success, s.currentRound, restoredHp);
      const characters = outcome.combatants;
      return {
        ...s,
        characters,
        initiativeEntries: syncCombatSkillInitiative(
          s.initiativeEntries, characters, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
          s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption, s.vehicleMovesOnDriverTurn,
        ),
        pendingCombatSkillActions: s.pendingCombatSkillActions.filter(candidate => candidate.id !== action.id),
        combatSkillReceipt: { requestId, kind: 'healFallen', status: 'completed', actorId: actor.id, targetId: target.id, spentAP: 0, completesOnRound: action.completesOnRound, success: resolution.success },
      };
    });
    return requestId;
  }, []);

  const cancelCombatSkillAction = useCallback((actionId: string): string => {
    const requestId = genId();
    setState(s => {
      const action = s.pendingCombatSkillActions.find(candidate =>
        candidate.id === actionId && candidate.kind === 'healFallen' && candidate.readyToResolve,
      );
      if (!action) {
        return {
          ...s,
          combatSkillReceipt: {
            requestId, kind: 'healFallen', status: 'rejected', actorId: '', spentAP: 0,
            reason: 'Only a ready Heal Fallen action can be cancelled.',
          },
        };
      }
      const pendingCombatSkillActions = s.pendingCombatSkillActions.filter(candidate => candidate.id !== action.id);
      const characters = s.characters.map(character => character.id === action.actorId
        && !pendingCombatSkillActions.some(candidate =>
          candidate.actorId === character.id && candidate.armorOnlyAC && !candidate.readyToResolve,
        )
        ? { ...character, combatDefenseSuppressed: false, tempAC: 0 }
        : character);
      return {
        ...s,
        characters,
        initiativeEntries: syncCombatSkillInitiative(
          s.initiativeEntries, characters, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
          s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption, s.vehicleMovesOnDriverTurn,
        ),
        pendingCombatSkillActions,
        combatSkillReceipt: {
          requestId, kind: 'healFallen', status: 'completed', actorId: action.actorId,
          targetId: action.targetId, spentAP: 0, completesOnRound: action.completesOnRound,
          success: false, reason: 'Heal Fallen was cancelled; spent AP are not refunded.',
        },
      };
    });
    return requestId;
  }, []);

  // Knock a character unconscious for N of their own turns. 0 rounds wakes them.
  const setKnockedOut = useCallback((characterId: string, rounds: number) => {
    setState(s => ({
      ...s,
      characters: s.characters.map(c => c.id === characterId
        ? {
          ...setUnconsciousness(c, rounds),
          ...(rounds > 0 ? { position: 'prone' as const, currentAP: 0, revivedNoAPUntilRound: undefined } : {}),
        }
        : c),
      initiativeEntries: s.initiativeEntries.map(e => e.characterId === characterId
        ? { ...e, ...(rounds > 0 ? { position: 'prone' as const, currentAP: 0 } : {}) }
        : e),
    }));
  }, []);

  const applyAreaAttack = useCallback((
    attack: AreaAttack,
    characterIds: string[],
    attackerCharacterId?: string,
    weaponName?: string,
  ): string => {
    const requestId = genId();
    const before = latestState.current;
    // Generate all entropy and IDs before queueing. The updater below resolves
    // against its exact input state and remains deterministic if React replays it.
    const rolls = Object.fromEntries(characterIds.map(id => [id, {
      resistance: Math.floor(Math.random() * 100) + 1,
      endurance: Math.floor(Math.random() * 10) + 1,
      unconscious: Math.floor(Math.random() * 10) + 1,
      componentRolls: (attack.components ?? []).flatMap(component =>
        Array.from({ length: component.dmgDieCount }, () => Math.floor(Math.random() * component.dmgDie) + 1)),
      effectId: genId(),
    }]));
    setState(s => {
      const armor = [...BUILT_IN_ARMOR, ...s.customArmor];
      const allWeapons = [...BUILT_IN_WEAPONS, ...s.customWeapons];
      const results = characterIds.flatMap(id => {
        const c = s.characters.find(char => char.id === id);
        if (!c) return [];
        const zoneId = attack.targetZones?.[id];
        const zone = attack.zones?.find(candidate => candidate.id === zoneId);
        if (attack.zones !== undefined && !zone) return [];
        if (attack.nonBiologicalOnly && c.race !== 'robot' && !c.vehicle) {
          return [{
            targetId: c.id,
            targetName: c.name,
            damage: 0,
            resisted: true,
            unconsciousRounds: 0,
            statuses: [],
            notes: ['This profile only affects non-biological targets.'],
            ...(zone ? { zoneId: zone.id, zoneLabel: zone.label } : {}),
          } satisfies AreaResolution];
        }
        const { bodyArmor: body, helmet } = wornArmor(c, armor);
        const vehiclePerformance = c.vehicle ? resolveVehiclePerformance(c.vehicle) : null;
        const natural = vehiclePerformance
          ? {
              ...(c.naturalProtection ?? EMPTY_NATURAL_PROTECTION),
              drNormal: vehiclePerformance.damageResistance.normal,
              drLaser: vehiclePerformance.damageResistance.laser,
              drFire: vehiclePerformance.damageResistance.fire,
              drPlasma: vehiclePerformance.damageResistance.plasma,
              drExplosion: vehiclePerformance.damageResistance.explosion,
            }
          : c.naturalProtection;
        const cap = attack.damageType === 'normal' ? 'Normal'
          : attack.damageType === 'laser' ? 'Laser'
          : attack.damageType === 'fire' ? 'Fire'
          : attack.damageType === 'plasma' ? 'Plasma'
          : attack.damageType === 'explosion' ? 'Explosion'
          : (attack.kind === 'flamethrower' || attack.kind === 'acid' ? 'Fire'
            : attack.kind === 'electricity' ? 'Laser'
            : attack.kind === 'fragmentation' ? 'Normal' : 'Explosion');
        const dt = ((body?.[`dt${cap}` as keyof Armor] as number) ?? 0)
          + ((helmet?.[`dt${cap}` as keyof Armor] as number) ?? 0)
          + ((natural?.[`dt${cap}` as keyof typeof natural] as number) ?? 0);
        const dr = Math.min(90, ((body?.[`dr${cap}` as keyof Armor] as number) ?? 0)
          + ((helmet?.[`dr${cap}` as keyof Armor] as number) ?? 0)
          + ((natural?.[`dr${cap}` as keyof typeof natural] as number) ?? 0));
        // The manual's Environmental Helmet only filters gas with its matching suit.
        const helmetGasActive = helmet?.id !== 'environmental_helmet'
          || body?.id === 'brotherhood_env_armor'
          || body?.id === 'brotherhood_env_armor_mk2';
        const toolDefensiveBuffs = getCarriedToolDefensiveBuffs(c, s.customTools);
        const protectionType = cap.toLowerCase() as 'normal' | 'laser' | 'fire' | 'plasma' | 'explosion';
        const gasResistance = resolveGasExposureResistances({
          gasResistance: (c.gasResistance ?? 0) + (toolDefensiveBuffs.gasResistance ?? 0),
          gasResistanceInhaled: c.gasResistanceInhaled === undefined
            ? undefined : c.gasResistanceInhaled + (toolDefensiveBuffs.gasResistance ?? 0),
          gasResistanceContact: c.gasResistanceContact === undefined
            ? undefined : c.gasResistanceContact + (toolDefensiveBuffs.gasResistance ?? 0),
          wearingGasMask: c.wearingGasMask,
          bodyArmor: body,
          helmet,
          helmetGasActive,
        });
        const gasInhaled = gasResistance.inhaled;
        const gasContact = gasResistance.contact;
        const fixed = rolls[id];
        let dieIndex = 0;
        const dieRolls = [...fixed.componentRolls, fixed.endurance, fixed.unconscious];
        const armorSheet = resolveCharacterArmorSheet(
          c, armor, false, s.hardcoreRadiationRules, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
          toolDefensiveBuffs,
        );
        const protectionByType = (['normal', 'laser', 'fire', 'plasma', 'explosion'] as const).reduce((out, damageType) => {
          const typeCap = damageType.charAt(0).toUpperCase() + damageType.slice(1);
          let shieldDT = 0;
          let shieldDR = 0;
          const heldIds = new Set([c.leftHandWeaponId, c.rightHandWeaponId, c.equippedWeaponId].filter((id): id is string => !!id));
          for (const heldId of heldIds) {
            const shield = computeModEffects(allWeapons.find(weapon => weapon.id === heldId)?.mods ?? []).shieldProtection;
            shieldDT += (shield?.[`dt${typeCap}` as keyof typeof shield] as number) ?? 0;
            shieldDR += (shield?.[`dr${typeCap}` as keyof typeof shield] as number) ?? 0;
          }
          const defensivePerks = computeDefensivePerkBonuses(c, damageType, getPerkById);
          const effectDR = computeEffectModifiers(c).drMod ?? 0;
          out[damageType] = addCarriedToolProtectionBonuses({
            dt: ((body?.[`dt${typeCap}` as keyof Armor] as number) ?? 0)
              + ((helmet?.[`dt${typeCap}` as keyof Armor] as number) ?? 0)
              + ((natural?.[`dt${typeCap}` as keyof typeof natural] as number) ?? 0)
              + shieldDT,
            dr: ((body?.[`dr${typeCap}` as keyof Armor] as number) ?? 0)
              + ((helmet?.[`dr${typeCap}` as keyof Armor] as number) ?? 0)
              + ((natural?.[`dr${typeCap}` as keyof typeof natural] as number) ?? 0)
              + shieldDR + defensivePerks.dr + effectDR,
          }, damageType, toolDefensiveBuffs);
          return out;
        }, {} as Record<'normal' | 'laser' | 'fire' | 'plasma' | 'explosion', { dt: number; dr: number }>);
        const fallbackProtection = addCarriedToolProtectionBonuses({ dt, dr }, protectionType, toolDefensiveBuffs);
        const areaTarget = {
          id: c.id, name: c.name, endurance: armorSheet.effectiveSpecial.endurance,
          gasInhaledResistance: gasInhaled,
          gasContactResistance: gasContact,
          electricityResistance: armorSheet.electricityResistance,
          dt: fallbackProtection.dt,
          dr: Math.min(90, fallbackProtection.dr),
          radiationResistance: armorSheet.radiationResistance,
          protectionByType,
          damageResistanceCap: c.manualDerivedStats ? 100 : 90,
        };
        const result = zone
          ? resolveAreaZoneTarget(
              zone,
              areaTarget,
              () => fixed.resistance,
              () => dieRolls[Math.min(dieIndex++, dieRolls.length - 1)],
              attack,
            )
          : resolveAreaTarget(attack, areaTarget, () => fixed.resistance, () => dieRolls[Math.min(dieIndex++, dieRolls.length - 1)]);
        const systemTargetValue = attack.vehicleSystemTargets?.[c.id];
        const selectedVehicleSystemIds = Array.isArray(systemTargetValue)
          ? systemTargetValue
          : systemTargetValue ? [systemTargetValue] : [];
        const vehicleSystemId = selectedVehicleSystemIds[0];
        const vehicleSystems = vehiclePerformance?.systems ?? [];
        const vehicleSystem = vehicleSystems.find(system => system.id === vehicleSystemId);
        const empBlocked = !!attack.emp && !!c.vehicle
          && (!vehicleSystem || !isVehicleSystemElectronic(vehicleSystem));
        if (empBlocked) {
          result.damage = 0;
          result.resisted = true;
          result.notes.push('EMP has no effect on Structure, tires, or treads; select an electronic system.');
        }
        const physicalExposure = zone
          ? zone.effects.some(effect => effect.kind !== 'gasInhaled' && effect.kind !== 'gasContact')
          : attack.kind !== 'gasInhaled' && attack.kind !== 'gasContact';
        if (physicalExposure && result.damage > 0) {
          result.notes.push('Armor condition: one damaging area exposure recorded on body armor (aggregate result). Adjust individual hits in Equipment if the GM rules otherwise.');
        }
        const vehicleSystemNames = c.vehicle && result.damage > 0
          ? attack.emp
            ? (vehicleSystem ? [vehicleSystem.name] : [])
            : [...new Set([
                (vehicleSystems.find(system => system.kind === 'structure') ?? vehicleSystems[0])?.id,
                ...selectedVehicleSystemIds,
              ].filter((systemId): systemId is string => !!systemId))]
                .flatMap(systemId => {
                  const system = vehicleSystems.find(candidate => candidate.id === systemId);
                  return system ? [system.name] : [];
                })
          : undefined;
        return [{
          ...result,
          ...(vehicleSystemId ? { vehicleSystemId } : {}),
          ...(c.vehicle && selectedVehicleSystemIds.length
            ? { vehicleSystemIds: attack.emp ? [selectedVehicleSystemIds[0]] : selectedVehicleSystemIds }
            : {}),
          ...(vehicleSystemNames?.length ? { vehicleSystemNames } : {}),
          ...(attack.directHitTargetId === c.id ? { directHit: true } : {}),
          ...(zone ? { zoneId: zone.id, zoneLabel: zone.label } : {}),
        }];
      });
      const byId = new Map(results.map(r => [r.targetId, r]));
      const characters = s.characters.map(c => {
        if (c.id === attack.sourceDeviceId && c.combatDevice) {
          const deviceName = c.name.replace(/ — (?:armed|disarmed|triggered)$/, '');
          return {
            ...c,
            name: `${deviceName} — triggered`,
            combatDevice: { ...c.combatDevice, status: 'triggered' as const },
          };
        }
        const result = byId.get(c.id);
        if (!result) return c;
        const areaEffects = result.ongoing
          ? [...(c.areaEffects ?? []), {
              id: rolls[c.id].effectId, kind: result.ongoing.kind,
              name: result.ongoing.kind === 'fire' ? 'On Fire' : 'Covered in Acid',
              persistent: true,
              damageDieCount: result.ongoing.damageDieCount, damageDie: result.ongoing.damageDie,
              damageBonus: result.ongoing.damageBonus, damageType: result.ongoing.damageType,
            }]
          : c.areaEffects;
        const physicalExposure = attack.kind !== 'gasInhaled' && attack.kind !== 'gasContact';
        if (c.vehicle) {
          const structure = c.vehicle.systems.find(system => system.kind === 'structure') ?? c.vehicle.systems[0];
          const isExplosiveDamage = !!attack.emp
            || attack.kind === 'explosion'
            || attack.kind === 'fragmentation'
            || attack.kind === 'concussion';
          const updatedVehicle = result.damage <= 0
            ? c.vehicle
            : isExplosiveDamage
              ? applyVehicleBlastDamage(c.vehicle, result.damage, result.vehicleSystemIds ?? result.vehicleSystemId, !!attack.emp)
              : structure
                ? applyVehicleSystemDamage(c.vehicle, structure.id, result.damage)
                : c.vehicle;
          const updatedStructure = updatedVehicle.systems.find(system => system.kind === 'structure')
            ?? updatedVehicle.systems[0];
          return {
            ...c,
            vehicle: updatedVehicle,
            currentHp: updatedStructure?.currentHp ?? c.currentHp,
            maxHp: updatedStructure?.maxHp ?? c.maxHp,
            areaEffects,
          };
        }
        const updated = {
          ...addArmorWear(c, armor, physicalExposure && result.damage > 0 ? 1 : 0),
          ...applyCharacterRadiationGain(
            { ...c, currentHp: Math.max(0, c.currentHp - result.damage) },
            result.radiationExposure ?? 0, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
          ),
          areaEffects,
          ...(result.unconsciousRounds > 0 ? {
            isKnockedOut: true, knockOutRoundsLeft: result.unconsciousRounds,
            position: 'prone' as const, currentAP: 0,
          } : {}),
        };
        if (!s.hardcoreRadiationRules) return updated;
        const maxAP = charMaxAP(
          updated, armor, true, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
        );
        return { ...updated, currentAP: Math.min(updated.currentAP, maxAP) };
      });
      const initiativeEntries = sortInitiativeEntries(s.initiativeEntries.map(e => {
        const result = e.characterId ? byId.get(e.characterId) : undefined;
        if (!result) return e;
        const updatedCharacter = characters.find(c => c.id === e.characterId);
        if (updatedCharacter && s.hardcoreRadiationRules) {
          return syncInitiativeEntrySheet(
            e,
            resolveCharacterArmorSheet(
              updatedCharacter, armor, false, true, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
            ),
          );
        }
        return {
          ...e,
          currentHp: updatedCharacter?.currentHp ?? Math.max(0, e.currentHp - result.damage),
          position: updatedCharacter?.position ?? e.position,
          ...(result.unconsciousRounds > 0 ? { currentAP: 0 } : {}),
        };
      }));
      const actorName = s.characters.find(character => character.id === attackerCharacterId)?.name ?? 'Area attack';
      const attackName = weaponName?.trim() || attack.kind;
      const attackLogEntries: CombatLogEntry[] = results.flatMap(result => {
        const createdAt = Date.now();
        const damageType = attack.damageType ?? attack.kind;
        const damageParts = [
          `${result.damage} ${damageType} damage`,
          ...(result.radiationExposure ? [`${result.radiationExposure} radiation`] : []),
        ];
        return [
          {
            id: genId(),
            createdAt,
            kind: 'attack' as const,
            attackerId: attackerCharacterId,
            defenderId: result.targetId,
            text: `${actorName} attacks ${result.targetName} with ${attackName}...`,
          },
          {
            id: genId(),
            createdAt: createdAt + 1,
            kind: 'damage' as const,
            attackerId: attackerCharacterId,
            defenderId: result.targetId,
            text: result.resisted
              ? `${actorName}'s attack is resisted by ${result.targetName}! ${result.targetName} takes ${damageParts.join(' + ')}!`
              : `${actorName} hits ${result.targetName}! ${result.targetName} takes ${damageParts.join(' + ')}!`,
          },
        ];
      });
      return {
        ...s,
        characters,
        initiativeEntries,
        areaAttackReceipt: { requestId, results },
        combatLogEntries: [...(s.combatLogEntries ?? []), ...attackLogEntries],
      };
    });
    const events = collectNewTreadCrashEvents(before, latestState.current);
    if (events.length) setState(current => ({
      ...current,
      pendingVehicleTreadCrashes: [
        ...current.pendingVehicleTreadCrashes,
        ...events.filter(event => !current.pendingVehicleTreadCrashes.some(item =>
          item.vehicleCharacterId === event.vehicleCharacterId && item.cause === event.cause,
        )),
      ],
    }));
    return requestId;
  }, [collectNewTreadCrashEvents, setState]);

  const markAreaEffectForRemoval = useCallback((characterId: string, effectId: string) => {
    setState(s => ({
      ...s,
      characters: s.characters.map(c => c.id === characterId ? {
        ...c,
        position: 'prone',
        currentAP: 0,
        areaEffects: (c.areaEffects ?? []).map(effect =>
          effect.id === effectId && effect.kind === 'fire'
            ? { ...effect, removeAfterTick: true }
            : effect),
      } : c),
      initiativeEntries: s.initiativeEntries.map(entry => entry.characterId === characterId
        ? { ...entry, position: 'prone', currentAP: 0 }
        : entry),
    }));
  }, []);

  const removeAreaEffect = useCallback((characterId: string, effectId: string) => {
    setState(s => ({
      ...s,
      characters: s.characters.map(c => c.id === characterId
        ? { ...c, areaEffects: (c.areaEffects ?? []).filter(effect => effect.id !== effectId) }
        : c),
    }));
  }, []);

  const setPosition = useCallback((characterId: string, position: PositionType) => {
    setState(s => ({
      ...s,
      characters: s.characters.map(c => c.id === characterId ? { ...c, position: c.isKnockedOut ? 'prone' : position } : c),
      initiativeEntries: s.initiativeEntries.map(e => {
        if (e.characterId !== characterId) return e;
        const c = s.characters.find(char => char.id === characterId);
        return { ...e, position: c?.isKnockedOut ? 'prone' : position };
      }),
    }));
  }, []);

  const addTempAC = useCallback((characterId: string, ac: number) => {
    setState(s => ({
      ...s,
      characters: s.characters.map(c => c.id === characterId ? { ...c, tempAC: c.tempAC + ac } : c),
      initiativeEntries: s.initiativeEntries.map(e => e.characterId === characterId ? { ...e, tempAC: e.tempAC + ac } : e),
    }));
  }, []);

  const clearTempAC = useCallback((characterId: string) => {
    setState(s => ({
      ...s,
      characters: s.characters.map(c => c.id === characterId ? { ...c, tempAC: 0 } : c),
      initiativeEntries: s.initiativeEntries.map(e => e.characterId === characterId ? { ...e, tempAC: 0 } : e),
    }));
  }, []);

  // ─── Weapon Ammo ────────────────────────────────────────────────────────────

  const spendAmmo = useCallback((characterId: string, weaponId: string, shots: number): boolean => {
    let success = false;
    setState(s => {
      const char = s.characters.find(c => c.id === characterId);
      if (!char) { success = false; return s; }
      const weapon = [...BUILT_IN_WEAPONS, ...s.customWeapons].find(w => w.id === weaponId);
      if (!weapon || weapon.magazineSize === 0) { success = true; return s; }
      const existing = char.weaponAmmoStates.find(a => a.weaponId === weaponId);
      const current = existing ? existing.currentAmmo : effectiveMagazineSize(weapon, s.customWeaponMods);
      const remainingAmmo = spendLoadedAmmo(current, shots);
      if (remainingAmmo === null) { success = false; return s; }
      success = true;
      const newStates: WeaponAmmoState[] = char.weaponAmmoStates.filter(a => a.weaponId !== weaponId);
      newStates.push({ weaponId, currentAmmo: remainingAmmo, conditionBoxes: clampConditionBoxes(existing?.conditionBoxes ?? 0), ammoTypeId: resolveEquippedAmmoTypeId(weapon, existing?.ammoTypeId, [...AMMO_TYPES, ...s.customAmmo]) });
      return { ...s, characters: s.characters.map(c => c.id === characterId ? { ...c, weaponAmmoStates: newStates } : c) };
    });
    return success;
  }, []);

  const reloadWeapon = useCallback((characterId: string, weaponId: string) => {
    setState(s => {
      const char = s.characters.find(c => c.id === characterId);
      if (!char) return s;
      const weapon = [...BUILT_IN_WEAPONS, ...s.customWeapons].find(w => w.id === weaponId);
      if (!weapon) return s;
      const existing = char.weaponAmmoStates.find(a => a.weaponId === weaponId);
      const magazineSize = effectiveMagazineSize(weapon, s.customWeaponMods);
      const currentAmmo = existing?.currentAmmo ?? magazineSize;
      const ammoTypeId = resolveEquippedAmmoTypeId(weapon, existing?.ammoTypeId, [...AMMO_TYPES, ...s.customAmmo]);
      let inventoryItems = char.inventoryItems ?? [];
      let loadedRounds = magazineSize;
      if (s.automaticInventoryTrackingEnabled) {
        if (!ammoTypeId) return s;
        const reserve = getInventoryItemQuantity(inventoryItems, 'ammo', ammoTypeId);
        const roundsNeeded = Math.max(0, magazineSize - currentAmmo);
        const roundsToLoad = Math.min(reserve, roundsNeeded);
        if (roundsToLoad <= 0) return s;
        inventoryItems = setInventoryItemQuantity(inventoryItems, 'ammo', ammoTypeId, reserve - roundsToLoad);
        loadedRounds = currentAmmo + roundsToLoad;
      } else if (currentAmmo >= magazineSize) {
        return s;
      }
      const newStates = char.weaponAmmoStates.filter(a => a.weaponId !== weaponId);
      newStates.push({ weaponId, currentAmmo: loadedRounds, conditionBoxes: clampConditionBoxes(existing?.conditionBoxes ?? 0), ammoTypeId });
      return {
        ...s,
        characters: s.characters.map(c => c.id === characterId
          ? { ...c, weaponAmmoStates: newStates, inventoryItems }
          : c),
      };
    });
  }, []);

  // ─── Ammo type (loaded round) ─────────────────────────────────────────────────
  const setAmmoType = useCallback((characterId: string, weaponId: string, ammoTypeId: string | undefined) => {
    setState(s => {
      const char = s.characters.find(c => c.id === characterId);
      if (!char) return s;
      const weapon = [...BUILT_IN_WEAPONS, ...s.customWeapons].find(w => w.id === weaponId);
      const existing = char.weaponAmmoStates.find(a => a.weaponId === weaponId);
      const newStates = char.weaponAmmoStates.filter(a => a.weaponId !== weaponId);
      newStates.push({
        weaponId,
        currentAmmo: existing?.currentAmmo ?? (weapon ? effectiveMagazineSize(weapon, s.customWeaponMods) : 0),
        conditionBoxes: clampConditionBoxes(existing?.conditionBoxes ?? 0),
        ammoTypeId: resolveEquippedAmmoTypeId(weapon, ammoTypeId, [...AMMO_TYPES, ...s.customAmmo]),
      });
      return { ...s, characters: s.characters.map(c => c.id === characterId ? { ...c, weaponAmmoStates: newStates } : c) };
    });
  }, []);

  // ─── Weapon equip / switch (hand slots + inventory) ───────────────────────────
  const equipWeapon = useCallback((characterId: string, weaponId: string, hand: 'left' | 'right' | 'both' = 'both') => {
    setState(s => {
      const char = s.characters.find(c => c.id === characterId);
      if (!char) return s;
      const weapon = [...BUILT_IN_WEAPONS, ...s.customWeapons].find(w => w.id === weaponId);
      if (!weapon) return s;
      const hands = getWeaponHands(weapon);
      // Two-handed weapons always occupy both hands regardless of the request.
      const useBoth = hands === 2 || hand === 'both';
      let leftHandWeaponId = char.leftHandWeaponId;
      let rightHandWeaponId = char.rightHandWeaponId;
      if (useBoth) {
        leftHandWeaponId = weaponId;
        rightHandWeaponId = weaponId;
      } else {
        // Placing a 1-handed weapon in one hand: if the OTHER hand currently
        // holds a two-handed weapon (same id in both hands), it must be
        // stowed — clear it so the 1H weapon doesn't share hands with a 2H.
        const otherId = hand === 'left' ? rightHandWeaponId : leftHandWeaponId;
        const otherWeapon = otherId ? [...BUILT_IN_WEAPONS, ...s.customWeapons].find(w => w.id === otherId) : undefined;
        const otherIsTwoHanded = otherWeapon ? getWeaponHands(otherWeapon) === 2 : false;
        // Also never let a 1-handed weapon occupy both hand slots — if the
        // other hand already holds this same weapon id, clear it.
        if (hand === 'left') {
          leftHandWeaponId = weaponId;
          if (otherIsTwoHanded || rightHandWeaponId === weaponId) rightHandWeaponId = undefined;
        } else {
          rightHandWeaponId = weaponId;
          if (otherIsTwoHanded || leftHandWeaponId === weaponId) leftHandWeaponId = undefined;
        }
      }
      // Keep carried weapon profiles (including the equipped weapon) in sync.
      const inv = (char.inventoryWeaponIds ?? (char.equippedWeaponId ? [char.equippedWeaponId] : []));
      const inventoryWeaponIds = [...new Set(inv.includes(weaponId) ? inv : [...inv, weaponId])];
      const equippedCharacter = normalizeCharacterAmmoStates({
        ...char,
        equippedWeaponId: weaponId,
        leftHandWeaponId,
        rightHandWeaponId,
        inventoryWeaponIds,
        inventoryWeaponCounts: {
          ...(char.inventoryWeaponCounts ?? {}),
          [weaponId]: Math.max(1, char.inventoryWeaponCounts?.[weaponId] ?? 1),
        },
        }, [...BUILT_IN_WEAPONS, ...s.customWeapons], [...AMMO_TYPES, ...s.customAmmo], s.customWeaponMods);
      return {
        ...s,
        characters: s.characters.map(c => c.id === characterId
          ? equippedCharacter
          : c),
      };
    });
  }, []);

  // Switch the ACTIVE weapon between weapons already held in the hands —
  // does not touch hand assignments or inventory.
  const setActiveWeapon = useCallback((characterId: string, weaponId: string) => {
    setState(s => ({
      ...s,
      characters: s.characters.map(c => {
        if (c.id !== characterId) return c;
        const held = [c.leftHandWeaponId, c.rightHandWeaponId, c.equippedWeaponId];
        if (!held.includes(weaponId)) return c;
        return { ...c, equippedWeaponId: weaponId };
      }),
    }));
  }, []);

  // ─── Active effects (chems) ───────────────────────────────────────────────────
  const advanceCampaignTime = useCallback(async (hours: 1 | 6 | 12 | 24) => {
    if (replicaRef.current) return;
    await saveAutoBackup('before-time');
    if (replicaRef.current) return;
    setState(s => {
      if (replicaRef.current) return s;
      const result = advanceCampaignClock(s, hours * CAMPAIGN_MINUTES_PER_HOUR);
      const now = Date.now();
      const logEntries: CombatLogEntry[] = [
        `Campaign time advances ${hours} hour${hours === 1 ? '' : 's'}.`,
        ...result.logLines,
      ].map((text, index) => ({
        id: genId(),
        createdAt: now + index,
        text,
        kind: 'action',
      }));
      return {
        ...s,
        campaignElapsedMinutes: result.campaignElapsedMinutes,
        characters: result.characters,
        combatLogEntries: [...(s.combatLogEntries ?? []), ...logEntries],
      };
    });
  }, [saveAutoBackup, setState]);

  const addEffect = useCallback((characterId: string, effect: ActiveEffect) => {
    setState(s => {
      let updatedCharacter: Character | undefined;
      const characters = s.characters.map(c => {
        if (c.id !== characterId) return c;
        const prepared = prepareCharacterEffectForCampaignClock(c, effect, s.campaignElapsedMinutes);
        updatedCharacter = prepared.character;
        return prepared.character;
      });
      if (!updatedCharacter) return s;
      return { ...s, characters };
    });
  }, []);

  const removeEffect = useCallback((characterId: string, effectId: string) => {
    setState(s => ({
      ...s,
      characters: s.characters.map(c => c.id === characterId
        ? { ...c, effects: (c.effects ?? []).filter(e => e.id !== effectId) }
        : c),
    }));
  }, []);

  // Apply a chem: add its ActiveEffect and immediately resolve any HP heal/damage
  // (hpMod on the effect: positive heals, negative damages).
  const applyChem = useCallback((characterId: string, effect: ActiveEffect) => {
    setState(s => {
      let updatedCharacter: Character | undefined;
      const characters = s.characters.map(c => {
        if (c.id !== characterId) return c;
        const prepared = prepareCharacterEffectForCampaignClock(c, effect, s.campaignElapsedMinutes);
        const hpMod = effect.chemId === 'antidote' ? 0 : effect.hpMod ?? 0;
        const currentHp = resolveHpChange(c, hpMod);
        const actualHealing = Math.max(0, currentHp - c.currentHp);
        const effects = prepared.character.effects?.map(item =>
          item.id === prepared.effect.id && effect.chemId === 'ultraStimpack'
            ? { ...item, aftershockHealingAmount: actualHealing }
            : item);
        const apMod = effect.chemId === 'antidote' ? 0 : effect.apMod ?? 0;
        const withEffect = {
          ...prepared.character,
          currentHp,
          ...(effects ? { effects } : {}),
        };
        const currentAP = apMod !== 0
          ? Math.max(0, Math.min(charMaxAP(
            withEffect, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
            s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
          ), c.currentAP + apMod))
          : c.currentAP;
        updatedCharacter = { ...withEffect, currentAP };
        return updatedCharacter;
      });
      if (!updatedCharacter) return s;
      const initiativeEntries = s.initiativeEntries.map(entry => {
        if (entry.characterId !== characterId) return entry;
        const hpMod = effect.chemId === 'antidote' ? 0 : effect.hpMod ?? 0;
        const currentHp = Math.min(entry.maxHp, resolveHpChange(
          { ...updatedCharacter!, currentHp: entry.currentHp, maxHp: entry.maxHp },
          hpMod,
        ));
        const apMod = effect.chemId === 'antidote' ? 0 : effect.apMod ?? 0;
        const maxAP = charMaxAP(
          { ...updatedCharacter!, effects: updatedCharacter!.effects ?? [] },
          [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
          s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
        );
        return {
          ...entry,
          currentHp,
          maxAP,
          currentAP: apMod !== 0 ? Math.max(0, Math.min(maxAP, entry.currentAP + apMod)) : entry.currentAP,
        };
      });
      return { ...s, characters, initiativeEntries };
    });
  }, []);

  /**
   * Spend AP and resolve an item use in one state transaction. With Automatic
   * Inventory Tracking off, the action still functions but does not require or
   * decrement inventory. Custom consumable effect notes remain descriptive.
   */
  const useInventoryItem = useCallback((
    characterId: string,
    category: CharacterInventoryCategory,
    itemId: string,
    apCost: number,
    effect?: ActiveEffect,
    conditionId?: string,
    addiction?: { chemId: string; chemName: string; withdrawalMods?: Partial<SPECIALStats> },
    instant?: { hp?: number; ap?: number },
  ): boolean => {
    let success = false;
    setState(s => {
      const character = s.characters.find(c => c.id === characterId);
      if (!character || !Number.isFinite(apCost) || apCost < 0 || character.currentAP < apCost) return s;

      const inventoryItems = s.automaticInventoryTrackingEnabled
        ? useCarriedInventoryItem(character.inventoryItems, category, itemId)
        : character.inventoryItems ?? [];
      if (s.automaticInventoryTrackingEnabled && inventoryItems === null) return s;
      success = true;

      const spentAP = character.currentAP - apCost;
      const prepared = effect
        ? prepareCharacterEffectForCampaignClock(character, effect, s.campaignElapsedMinutes)
        : { character, effect: undefined };
      const hpDelta = (effect?.chemId === 'antidote' ? 0 : effect?.hpMod ?? 0) + (instant?.hp ?? 0);
      const currentHp = (effect || instant) ? resolveHpChange(character, hpDelta) : character.currentHp;
      const actualHealing = Math.max(0, currentHp - character.currentHp);
      const nextEffects = prepared.character.effects?.map(item =>
        item.id === prepared.effect?.id && effect?.chemId === 'ultraStimpack'
          ? { ...item, aftershockHealingAmount: actualHealing }
          : item);
      const nextConditions = conditionId && !(character.conditions ?? []).includes(conditionId)
        ? [...(character.conditions ?? []), conditionId]
        : character.conditions;
      const addictionSupplyEnded = Boolean(addiction
        && s.automaticInventoryTrackingEnabled
        && inventoryItems !== null
        && getInventoryItemQuantity(inventoryItems, category, itemId) === 0);
      const updatedAddictions = addiction
        ? setCharacterAddiction(
          character.addictions,
          addiction.chemId,
          'dependent',
          addiction.chemName,
          addiction.withdrawalMods,
        )
        : undefined;
      const addictionsAfterUse = addiction && updatedAddictions
        ? (addictionSupplyEnded
          ? startWithdrawalForAddiction(
            { ...character, addictions: updatedAddictions },
            addiction.chemId,
            s.campaignElapsedMinutes,
          ).addictions
          : updatedAddictions)
        : undefined;
      const withUseApplied = {
        ...prepared.character,
        currentHp,
        currentAP: spentAP,
        inventoryItems: inventoryItems ?? character.inventoryItems,
        ...(effect ? { effects: nextEffects } : {}),
        ...(conditionId ? { conditions: nextConditions } : {}),
        ...(addictionsAfterUse ? { addictions: addictionsAfterUse } : {}),
      };
      const apMod = (effect?.chemId === 'antidote' ? 0 : effect?.apMod ?? 0) + (instant?.ap ?? 0);
      const currentAP = apMod !== 0
        ? Math.max(0, Math.min(charMaxAP(
          withUseApplied, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
          s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
        ), spentAP + apMod))
        : spentAP;
      const updatedCharacter = { ...withUseApplied, currentAP };
      const updatedInitiativeEntries = s.initiativeEntries.map(entry => {
        if (entry.characterId !== characterId) return entry;
        const entryHp = (effect || instant)
          ? Math.min(entry.maxHp, resolveHpChange(
            { ...withUseApplied, currentHp: entry.currentHp, maxHp: entry.maxHp },
            hpDelta,
          ))
          : entry.currentHp;
        const maxAP = effect
          ? charMaxAP(
             { ...withUseApplied, effects: nextEffects ?? [] },
            [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
            s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
          )
          : entry.maxAP;
        return {
          ...entry,
          currentHp: entryHp,
          maxAP,
          currentAP: Math.max(0, Math.min(maxAP, entry.currentAP - apCost + apMod)),
        };
      });
      return {
        ...s,
        characters: s.characters.map(c => c.id === characterId ? updatedCharacter : c),
        initiativeEntries: updatedInitiativeEntries,
        ...(addictionSupplyEnded ? {
          combatLogEntries: [...(s.combatLogEntries ?? []), {
            id: genId(),
            createdAt: Date.now(),
            text: `${character.name} has used the last ${addiction!.chemName} dose; withdrawal timing begins now.`,
            kind: 'action' as const,
          }],
        } : {}),
      };
    });
    return success;
  }, []);

  const useCustomToolForAutomaticSuccess = useCallback((
    characterId: string,
    toolId: string,
    skill: SkillType,
  ): boolean => {
    let used = false;
    setState(s => {
      const character = s.characters.find(candidate => candidate.id === characterId);
      const tool = s.customTools.find(candidate => candidate.id === toolId);
      if (!character || !tool || tool.behavior.kind !== 'automaticSuccess'
        || tool.behavior.skill !== skill) return s;
      const inventoryItems = consumeCustomToolCharge(character.inventoryItems, tool);
      if (!inventoryItems) return s;
      used = true;
      return {
        ...s,
        characters: s.characters.map(candidate => candidate.id === characterId
          ? { ...candidate, inventoryItems }
          : candidate),
      };
    });
    return used;
  }, []);

  // A jam/miss FILLS one condition box (0 pristine … 10 jammed).
  const jamWeapon = useCallback((characterId: string, weaponId: string) => {
    setState(s => {
      const char = s.characters.find(c => c.id === characterId);
      if (!char) return s;
      const existing = char.weaponAmmoStates.find(a => a.weaponId === weaponId);
      const newStates = char.weaponAmmoStates.filter(a => a.weaponId !== weaponId);
      const weapon = [...BUILT_IN_WEAPONS, ...s.customWeapons].find(candidate => candidate.id === weaponId);
      newStates.push({ weaponId, currentAmmo: existing?.currentAmmo ?? 0, conditionBoxes: clampConditionBoxes((existing?.conditionBoxes ?? 0) + 1), ammoTypeId: resolveEquippedAmmoTypeId(weapon, existing?.ammoTypeId, [...AMMO_TYPES, ...s.customAmmo]) });
      return { ...s, characters: s.characters.map(c => c.id === characterId ? { ...c, weaponAmmoStates: newStates } : c) };
    });
  }, []);

  // Directly set FILLED condition boxes (0 pristine … CONDITION_BOXES_MAX jammed).
  const setWeaponCondition = useCallback((characterId: string, weaponId: string, filledBoxes: number) => {
    setState(s => {
      const char = s.characters.find(c => c.id === characterId);
      if (!char) return s;
      const weapon = [...BUILT_IN_WEAPONS, ...s.customWeapons].find(w => w.id === weaponId);
      const existing = char.weaponAmmoStates.find(a => a.weaponId === weaponId);
      const newStates = char.weaponAmmoStates.filter(a => a.weaponId !== weaponId);
      newStates.push({
        weaponId,
        currentAmmo: existing?.currentAmmo ?? (weapon ? effectiveMagazineSize(weapon, s.customWeaponMods) : 0),
        conditionBoxes: clampConditionBoxes(filledBoxes),
        ammoTypeId: resolveEquippedAmmoTypeId(weapon, existing?.ammoTypeId, [...AMMO_TYPES, ...s.customAmmo]),
      });
      return { ...s, characters: s.characters.map(c => c.id === characterId ? { ...c, weaponAmmoStates: newStates } : c) };
    });
  }, []);

  const restorePremadeWeaponConditionForCharacter = useCallback((characterId: string, weaponId: string) => {
    setState(s => {
      const character = s.characters.find(c => c.id === characterId);
      if (!character) return s;
      const weaponAmmoStates = restorePremadeWeaponCondition(character.weaponAmmoStates, weaponId);
      if (weaponAmmoStates === character.weaponAmmoStates) return s;
      return {
        ...s,
        characters: s.characters.map(c => c.id === characterId ? { ...c, weaponAmmoStates } : c),
      };
    });
  }, []);

  // ─── Injuries ────────────────────────────────────────────────────────────────

  const addInjury = useCallback((characterId: string, injury: Injury) => {
    setState(s => ({
      ...s,
      characters: s.characters.map(c => c.id === characterId
        ? { ...c, injuries: [...(c.injuries ?? []), injury] }
        : c),
    }));
  }, []);

  const removeInjury = useCallback((characterId: string, injuryId: string) => {
    setState(s => ({
      ...s,
      characters: s.characters.map(c => c.id === characterId
        ? { ...c, injuries: (c.injuries ?? []).filter(i => i.id !== injuryId) }
        : c),
    }));
  }, []);

  const toggleInjury = useCallback((characterId: string, injuryId: string) => {
    setState(s => ({
      ...s,
      characters: s.characters.map(c => c.id === characterId
        ? { ...c, injuries: (c.injuries ?? []).map(i => i.id === injuryId ? { ...i, isActive: !i.isActive } : i) }
        : c),
    }));
  }, []);

  // ─── Initiative / Rounds ─────────────────────────────────────────────────────

  const startCombat = useCallback((entries: InitiativeEntry[]) => {
    const sorted = syncVehicleInitiativeEntries(
      entries, latestState.current.characters, latestState.current.vehicleMovesOnDriverTurn,
    );
    setState(s => ({
      ...s,
      characters: s.characters.map(character => character.vehicle
        ? { ...character, vehicleTurnSpentRound: undefined }
        : character),
      initiativeEntries: sorted.map((e, i) => ({ ...e, isActive: i === 0, hasActed: false })),
      tacticalBoard: { ...s.tacticalBoard, tokens: s.tacticalBoard.tokens.map(t => ({
        ...t,
        path: undefined,
        lastMovedRound: undefined,
        movementTurn: undefined,
        movedMeters: 0,
        movementApProgress: undefined,
        movementApCharged: undefined,
        driverAttackedRound: undefined,
      })) },
      tacticalError: null,
      currentRound: 1,
      combatActive: true,
      activeEntryId: sorted[0]?.id ?? null,
    }));
  }, []);

  const endCombat = useCallback(() => {
    setState(s => ({
      ...s,
      // Reset every character to full AP (derived max) and clear temp AC.
      characters: s.characters.map(c => {
        const maxAP = charMaxAP(
          c, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
          s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
        );
        return {
          ...clearUnconsciousness(c),
          currentAP: maxAP,
          tempAC: 0,
          combatDefenseSuppressed: false,
          revivedNoAPUntilRound: undefined,
          ...(c.vehicle ? { vehicleTurnSpentRound: undefined } : {}),
        };
      }),
      initiativeEntries: [],
      currentRound: 1,
      combatActive: false,
      activeEntryId: null,
      pendingCombatSkillActions: [],
    }));
  }, []);

  const addInitiativeEntry = useCallback((entry: InitiativeEntry) => {
    setState(s => {
      const entries = syncVehicleInitiativeEntries(
        [...s.initiativeEntries, entry], s.characters, s.vehicleMovesOnDriverTurn,
      );
      return { ...s, initiativeEntries: entries };
    });
  }, []);

  const removeInitiativeEntry = useCallback((id: string) => {
    setState(s => {
      const removed = s.initiativeEntries.find(entry => entry.id === id);
      const canceled = removed?.characterId
        ? cancelActionsForCharacterIds(s.characters, s.pendingCombatSkillActions, new Set([removed.characterId]))
        : { characters: s.characters, pendingActions: s.pendingCombatSkillActions };
      let entries = s.initiativeEntries.filter(entry => entry.id !== id);
      if (s.combatActive && s.vehicleMovesOnDriverTurn && removed?.characterId
        && removed.turnKind !== 'vehicle') {
        const trackedVehicleIds = new Set(
          entries.filter(entry => entry.turnKind === 'vehicle').map(entry => entry.characterId),
        );
        const newlyUnpiloted = s.characters
          .filter(character => character.vehicle && !character.inStorage
            && character.vehicleCrew?.pilotCharacterId === removed.characterId
            && !trackedVehicleIds.has(character.id))
          .map(vehicle => createVehicleInitiativeEntry(vehicle, undefined, undefined, s.currentRound));
        entries = [...entries, ...newlyUnpiloted];
      }
      const syncedEntries = syncCombatSkillInitiative(
        entries, canceled.characters, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
        s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption, s.vehicleMovesOnDriverTurn,
      );
      const activeEntryId = syncedEntries.some(entry => entry.id === s.activeEntryId)
        ? s.activeEntryId
        : syncedEntries[0]?.id ?? null;
      return {
        ...s,
        characters: canceled.characters,
        initiativeEntries: activeEntryId === s.activeEntryId
          ? syncedEntries
          : syncedEntries.map(entry => ({ ...entry, isActive: entry.id === activeEntryId })),
        pendingCombatSkillActions: canceled.pendingActions,
        activeEntryId,
      };
    });
  }, []);

  const updateInitiativeEntry = useCallback((entry: InitiativeEntry) => {
    setState(s => ({
      ...s,
      initiativeEntries: syncVehicleInitiativeEntries(
        s.initiativeEntries.map(e => e.id === entry.id ? entry : e),
        s.characters,
        s.vehicleMovesOnDriverTurn,
      ),
    }));
  }, []);

  const setActiveEntry = useCallback((id: string) => {
    setState(s => s.initiativeEntries.some(entry => entry.id === id)
      ? {
        ...s,
        activeEntryId: id,
        initiativeEntries: s.initiativeEntries.map(entry => ({ ...entry, isActive: entry.id === id })),
      }
      : s);
  }, []);

  const nextTurn = useCallback(() => {
    const advanceOnce = (s: AppState): AppState => {
      if (s.initiativeEntries.length === 0) return s;
      if (s.pendingVehicleCollision) return s;
      const activeIdx = s.initiativeEntries.findIndex(e => e.id === s.activeEntryId);
      const currentActive = s.initiativeEntries[activeIdx];
      if (currentActive?.turnKind === 'vehicle' && currentActive.characterId) {
        const activeVehicle = s.characters.find(character => character.id === currentActive.characterId);
        if (!activeVehicle?.vehicle?.capsized) {
          const collision = nextVehiclePathCollision(
            s.tacticalBoard,
            currentActive.characterId,
            s.characters,
          );
          if (collision) {
            return {
              ...s,
              pendingVehicleCollision: { ...collision, id: genId() },
              tacticalBoard: {
                ...s.tacticalBoard,
                tokens: s.tacticalBoard.tokens.map(token => token.characterId === currentActive.characterId
                  ? {
                    ...token,
                    ...collision.impactCell,
                    facing: token.path?.facing ?? token.facing,
                    speedKph: collision.speedKph,
                  }
                  : token),
              },
            };
          }
          try {
            const tacticalBoard = resolveDrivingVehicleTurn(
              s.tacticalBoard, currentActive.characterId, s.currentRound, s.characters,
            );
            s = { ...s, tacticalBoard, tacticalError: null, characters: s.characters.map(c => {
              const token = tacticalBoard.tokens.find(t => t.characterId === c.id);
              return c.vehicle && token ? { ...c, vehicle: { ...c.vehicle, inMotion: token.speedKph > 0 } } : c;
            }) };
          } catch (error) { return { ...s, tacticalError: (error as Error).message }; }
        }
      }
      if (s.vehicleMovesOnDriverTurn && currentActive?.turnKind !== 'vehicle' && currentActive?.characterId) {
        const drivenVehicle = s.characters.find(character =>
          character.vehicleCrew?.pilotCharacterId === currentActive.characterId && !!character.vehicle && !character.inStorage,
        );
        const drivenToken = drivenVehicle
          ? s.tacticalBoard.tokens.find(token => token.characterId === drivenVehicle.id)
          : undefined;
        const driverPath = drivenToken?.path?.round === s.currentRound ? drivenToken.path : undefined;
        if (drivenVehicle && driverPath?.check === 'pending') {
          return { ...s, tacticalError: 'Resolve the vehicle Pilot check before ending the driver’s turn.' };
        }
        if (drivenVehicle && driverPath?.check === 'failure' && !driverPath.crashResolved) {
          return { ...s, tacticalError: 'Resolve the vehicle crash before ending the driver’s turn.' };
        }
        if (drivenVehicle && driverPath?.check === 'success'
          && drivenToken?.lastMovedRound !== s.currentRound) {
          const collision = nextVehiclePathCollision(s.tacticalBoard, drivenVehicle.id, s.characters);
          if (collision) {
            return {
              ...s,
              pendingVehicleCollision: { ...collision, id: genId() },
              tacticalBoard: {
                ...s.tacticalBoard,
                tokens: s.tacticalBoard.tokens.map(token => token.characterId === drivenVehicle.id
                  ? { ...token, ...collision.impactCell, facing: token.path?.facing ?? token.facing, speedKph: collision.speedKph }
                  : token),
              },
            };
          }
          try {
            const tacticalBoard = resolveImmediateDriverVehicleMovement(
              s.tacticalBoard, drivenVehicle.id, s.currentRound, s.characters,
              currentActive.characterId, s.vehicleMovesOnDriverTurn,
            );
            s = {
              ...s,
              tacticalBoard,
              characters: s.characters.map(character => {
                const token = tacticalBoard.tokens.find(item => item.characterId === character.id);
                return character.vehicle && token
                  ? {
                    ...character,
                    vehicleTurnSpentRound: s.currentRound,
                    vehicle: { ...character.vehicle, inMotion: token.speedKph > 0 },
                  }
                  : character;
              }),
              tacticalError: null,
            };
          } catch (error) {
            return { ...s, tacticalError: (error as Error).message };
          }
        }
      }
      const activeDefenseSuppressed = currentActive?.turnKind !== 'vehicle'
        && !!s.characters.find(c => c.id === currentActive?.characterId)?.combatDefenseSuppressed;
      // Convert unspent AP to tempAC for the current entry
      let entries = s.initiativeEntries.map(e => {
        if (e.id === currentActive?.id) {
          if (e.turnKind === 'vehicle') return { ...e, hasActed: true, tempAC: 0, currentAP: 0 };
          return { ...e, hasActed: true, tempAC: activeDefenseSuppressed ? 0 : e.tempAC + e.currentAP, currentAP: 0 };
        }
        return e;
      });
      // End of the current combatant's turn: convert AP → tempAC and, if
      // knocked out, consume one KO turn NOW (their skipped turn is over).
      let chars = s.characters.map(c => {
        if (c.id === currentActive?.characterId) {
          if (currentActive?.turnKind === 'vehicle') {
            return { ...c, vehicleTurnSpentRound: s.currentRound };
          }
          return statusTick({
            ...c,
            tempAC: c.combatDefenseSuppressed ? 0 : c.tempAC + c.currentAP,
            currentAP: 0,
          }, [...BUILT_IN_ARMOR, ...s.customArmor]).character;
        }
        return c;
      });
      let tacticalBoard = s.tacticalBoard;
      const endingCharacterWasKnockedOut = !!s.characters.find(character =>
        character.id === currentActive?.characterId,
      )?.isKnockedOut;
      const endingCharacter = currentActive?.turnKind === 'vehicle'
        ? undefined
        : chars.find(character => character.id === currentActive?.characterId);
      if (endingCharacter?.wreckageEscape && !endingCharacterWasKnockedOut && !endingCharacter.isKnockedOut) {
        const { vehicleCharacterId, roundsRemaining } = endingCharacter.wreckageEscape;
        if (roundsRemaining > 1) {
          chars = chars.map(character => character.id === endingCharacter.id
            ? { ...character, wreckageEscape: { ...endingCharacter.wreckageEscape!, roundsRemaining: roundsRemaining - 1 } }
            : character);
        } else {
          const assignment = findVehicleCrewAssignment(chars, endingCharacter.id);
          if (assignment) {
            let nextCharacters = chars;
            assignVehicleSeatExclusive({
              characters: chars,
              vehicleId: vehicleCharacterId,
              seat: assignment.seat,
              crewId: undefined,
              updateCharacter: updated => {
                nextCharacters = nextCharacters.map(character => character.id === updated.id ? updated : character);
              },
              updateBoard: update => { tacticalBoard = update(tacticalBoard); },
            });
            chars = nextCharacters.map(character => {
              if (character.id === endingCharacter.id) return { ...character, wreckageEscape: undefined };
              if (character.id !== vehicleCharacterId || !character.vehicleCrew) return character;
              return {
                ...character,
                vehicleCrew: {
                  ...character.vehicleCrew,
                  restrainedCharacterIds: character.vehicleCrew.restrainedCharacterIds?.filter(id => id !== endingCharacter.id),
                },
              };
            });
          } else {
            chars = chars.map(character => character.id === endingCharacter.id
              ? { ...character, wreckageEscape: undefined }
              : character);
          }
        }
      }
      entries = entries.map(e => {
        const c = chars.find(char => char.id === e.characterId);
        return c ? { ...e, currentHp: c.currentHp, position: c.position } : e;
      });
      // If all entries have acted, advance to next round.
      // NOTE: AP/tempAC are NOT reset for everyone — each combatant keeps their
      // tempAC (from unspent AP) until their own turn comes around again.
      if (entries.every(e => e.hasActed)) {
        const round = s.currentRound + 1;
        const firstEntry = entries[0];
        const firstChar0 = firstEntry?.turnKind === 'vehicle' ? undefined : firstEntry?.characterId;
        const advancement = firstChar0
          ? advanceCombatSkillTurn(chars, s.pendingCombatSkillActions, firstChar0, round)
          : { combatants: chars, pendingActions: s.pendingCombatSkillActions, completed: [] };
        chars = advancement.combatants as Character[];
        // Turn start: KO'd combatants get no AP (they can't act this turn).
        const firstKO = !!chars.find(c => c.id === firstChar0)?.isKnockedOut;
        entries = entries.map((e, i) => ({
          ...e, hasActed: false, isActive: i === 0,
          // Only the new active combatant replenishes AP and loses tempAC
          ...(i === 0 ? {
          currentAP: e.turnKind === 'vehicle' || firstKO
            || !!chars.find(c => c.id === firstChar0)?.wreckageEscape
            || isRevivedAPRestricted(chars.find(c => c.id === firstChar0) ?? { revivedNoAPUntilRound: -1 }, round) ? 0 : e.maxAP,
            tempAC: 0,
          } : {}),
        }));
        if (firstChar0) {
          chars = chars.map(c => c.id === firstChar0 ? {
            ...c,
            currentAP: c.isKnockedOut || !!c.wreckageEscape || isRevivedAPRestricted(c, round) ? 0 : charMaxAP(
              c, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
              s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
            ),
            tempAC: 0,
            ...(isRevivedAPRestricted(c, round) ? {} : { revivedNoAPUntilRound: undefined }),
          } : c);
        }
        const completed = advancement.completed;
        const lastCompleted = completed[completed.length - 1];
        return {
          ...s,
          initiativeEntries: syncCombatSkillInitiative(
            entries, chars, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
            s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption, s.vehicleMovesOnDriverTurn,
          ),
          characters: chars, tacticalBoard, currentRound: round, activeEntryId: entries[0].id,
          pendingCombatSkillActions: advancement.pendingActions,
          combatSkillReceipt: lastCompleted ? {
            requestId: lastCompleted.id, kind: lastCompleted.kind, status: 'completed',
            actorId: lastCompleted.actorId, targetId: lastCompleted.targetId,
            spentAP: lastCompleted.spentAP, completesOnRound: lastCompleted.completesOnRound,
            success: lastCompleted.completionSuccess ?? lastCompleted.resolution?.success,
            reason: lastCompleted.completionReason,
          } : s.combatSkillReceipt,
        };
      }
      // Find next unacted entry
      let nextIdx = (activeIdx + 1) % entries.length;
      let loops = 0;
      while (entries[nextIdx]?.hasActed && loops < entries.length) {
        nextIdx = (nextIdx + 1) % entries.length;
        loops++;
      }
      // Turn start: KO'd combatants get no AP (they can't act this turn) —
      // mirrored on both the initiative entry and the character.
      const nextEntry = entries[nextIdx];
      const nextCharacterId = nextEntry?.characterId;
      const advancement = nextCharacterId && nextEntry?.turnKind !== 'vehicle'
        ? advanceCombatSkillTurn(chars, s.pendingCombatSkillActions, nextCharacterId, s.currentRound)
        : { combatants: chars, pendingActions: s.pendingCombatSkillActions, completed: [] };
      chars = advancement.combatants as Character[];
      const nextCharacter = chars.find(c => c.id === nextCharacterId);
      const nextKO = !!nextCharacter?.isKnockedOut;
      entries = entries.map((e, i) => ({
        ...e,
        isActive: i === nextIdx,
        ...(i === nextIdx ? {
          tempAC: 0,
        currentAP: e.turnKind === 'vehicle' || nextKO || !!nextCharacter?.wreckageEscape
          || isRevivedAPRestricted(nextCharacter ?? { revivedNoAPUntilRound: -1 }, s.currentRound) ? 0 : e.maxAP,
        } : {}),
      }));
      const nextActive = entries[nextIdx];
      if (nextActive?.characterId && nextActive.turnKind !== 'vehicle') {
        chars = chars.map(c => c.id === nextActive.characterId ? {
          ...c,
          currentAP: c.isKnockedOut || !!c.wreckageEscape || isRevivedAPRestricted(c, s.currentRound) ? 0 : charMaxAP(
            c, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
            s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
          ),
          tempAC: 0,
          ...(isRevivedAPRestricted(c, s.currentRound) ? {} : { revivedNoAPUntilRound: undefined }),
        } : c);
      }
      const completed = advancement.completed;
      const lastCompleted = completed[completed.length - 1];
      return {
          ...s, tacticalBoard,
        initiativeEntries: syncCombatSkillInitiative(
          entries, chars, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
          s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption, s.vehicleMovesOnDriverTurn,
        ),
        characters: chars, activeEntryId: nextActive?.id ?? null,
        pendingCombatSkillActions: advancement.pendingActions,
        combatSkillReceipt: lastCompleted ? {
          requestId: lastCompleted.id, kind: lastCompleted.kind, status: 'completed',
          actorId: lastCompleted.actorId, targetId: lastCompleted.targetId,
          spentAP: lastCompleted.spentAP, completesOnRound: lastCompleted.completesOnRound,
          success: lastCompleted.completionSuccess ?? lastCompleted.resolution?.success,
          reason: lastCompleted.completionReason,
        } : s.combatSkillReceipt,
      };
    };
    // A dead combatant (not a vehicle) is dropped from initiative when its turn comes up; its token stays on the board.
    const isDeadEntry = (state: AppState, entryId: string | null) => {
      const entry = state.initiativeEntries.find(item => item.id === entryId);
      if (!entry || entry.turnKind === 'vehicle' || !entry.characterId) return false;
      const character = state.characters.find(item => item.id === entry.characterId);
      // Someone with a pending Heal Fallen action aimed at them may still be revived, so they stay listed.
      return !!character && !character.vehicle && !character.combatDevice && character.currentHp <= 0
        && !state.pendingCombatSkillActions.some(action => action.targetId === character.id);
    };
    setState(start => {
      let next = advanceOnce(start);
      for (let guard = 0; guard < start.initiativeEntries.length && next !== start
        && isDeadEntry(next, next.activeEntryId); guard++) {
        const deadId = next.activeEntryId;
        let remaining = next.initiativeEntries.filter(entry => entry.id !== deadId);
        if (next.vehicleMovesOnDriverTurn) {
          const trackedVehicleIds = new Set(
            remaining.filter(entry => entry.turnKind === 'vehicle').map(entry => entry.characterId),
          );
          const newlyUnpiloted = next.characters
            .filter(character => character.vehicle && !character.inStorage
              && character.vehicleCrew?.pilotCharacterId === deadId
              && !trackedVehicleIds.has(character.id))
            .map(vehicle => createVehicleInitiativeEntry(vehicle, undefined, undefined, next.currentRound));
          remaining = [...remaining, ...newlyUnpiloted];
        }
        if (!remaining.length) return { ...next, initiativeEntries: remaining, activeEntryId: null };
        // Advance from a state where the dead entry is gone, so the next unacted combatant takes over.
        next = advanceOnce({ ...next, initiativeEntries: remaining, activeEntryId: null });
      }
      return next;
    });
  }, []);

  const resolvePendingVehicleCollision = useCallback((outcome: {
    sourcePilotPassed?: boolean;
    targetPilotPassed?: boolean;
    pedestrianDodged?: boolean;
    pedestrianDamage?: number;
    pedestrianBrokenLimbLocation?: Injury['location'];
  }) => {
    const event = latestState.current.pendingVehicleCollision;
    if (!event) return;
    const source = latestState.current.characters.find(character => character.id === event.vehicleCharacterId);
    const target = latestState.current.characters.find(character => character.id === event.targetCharacterId);
    if (!source || !target) return;
    const sourceFailed = !!target.vehicle && outcome.sourcePilotPassed === false;
    const targetFailed = !!target.vehicle && outcome.targetPilotPassed === false;
    const pedestrianHit = !target.vehicle && outcome.pedestrianDodged === false;
    setState(current => {
      if (current.pendingVehicleCollision?.id !== event.id) return current;
      const tacticalBoard: TacticalBoard = {
        ...current.tacticalBoard,
        tokens: current.tacticalBoard.tokens.map(token => {
          if (token.characterId === event.vehicleCharacterId) {
            const path = token.path;
            const impactIndex = path?.cells.findIndex(cell =>
              cell.q === event.impactCell.q && cell.r === event.impactCell.r,
            ) ?? -1;
            const nextPath = path
              ? sourceFailed
                ? {
                  ...path,
                  check: 'failure' as const,
                  cells: path.cells.slice(0, Math.max(1, impactIndex + 1)),
                  crashResolved: false,
                }
                : {
                  ...path,
                  collisionExemptions: [...new Set([...(path.collisionExemptions ?? []), event.targetCharacterId])],
                }
              : undefined;
            return {
              ...token,
              ...event.impactCell,
              facing: nextPath?.facing ?? token.facing,
              speedKph: event.speedKph,
              ...(path ? { path: nextPath } : {}),
            };
          }
          if (token.characterId === event.targetCharacterId && targetFailed) {
            const path = token.path;
            return {
              ...token,
              ...event.impactCell,
              speedKph: event.targetSpeedKph,
              ...(path ? {
                path: {
                  ...path,
                  check: 'failure' as const,
                  cells: [event.impactCell],
                  crashResolved: false,
                },
              } : {}),
            };
          }
          return token;
        }),
      };
      return { ...current, tacticalBoard, pendingVehicleCollision: null, tacticalError: null };
    });

    if (pedestrianHit && Number.isFinite(outcome.pedestrianDamage)) {
      const current = latestState.current;
      const victim = current.characters.find(character => character.id === target.id);
      if (victim) {
        const sheet = resolveCharacterArmorSheet(
          victim,
          [...BUILT_IN_ARMOR, ...current.customArmor],
          false,
          current.hardcoreRadiationRules,
          current.mutantGhoulRadiationRules,
          current.ghoulRadiationHealingOption,
        );
        const damageThreshold = (sheet.bodyArmor?.dtNormal ?? 0)
          + (victim.naturalProtection?.dtNormal ?? 0)
          + (sheet.carriedToolDefensiveBuffs.damageThreshold?.normal ?? 0);
        const damageResistance = (sheet.bodyArmor?.drNormal ?? 0)
          + (victim.naturalProtection?.drNormal ?? 0)
          + (sheet.carriedToolDefensiveBuffs.damageResistance?.normal ?? 0);
        const rawDamage = Math.max(0, Math.floor(outcome.pedestrianDamage ?? 0));
        const mitigated = resolveDamagePipeline({
          initialDiceDamage: rawDamage,
          flatDamageBonus: 0,
          criticalMultiplier: 1,
          damageThreshold,
          damageResistance,
        });
        applyCombatDamage(
          genId(),
          victim.id,
          mitigated.finalDamage,
          mitigated.finalDamage > 0 ? 1 : 0,
          'torso',
        );
        setPosition(victim.id, 'prone');
        if (outcome.pedestrianBrokenLimbLocation) {
          addInjury(victim.id, {
            id: genId(),
            location: outcome.pedestrianBrokenLimbLocation,
            severity: 'broken',
            description: 'Broken limb from vehicle impact',
            toHitPenalty: 0,
            skillPenalty: {},
            movementPenalty: 0,
            isActive: true,
            source: `${source?.name ?? 'Vehicle'} collision`,
          });
        }
        addCombatLogEntry(
          `${source?.name ?? 'Vehicle'} runs down ${victim.name}: ${rawDamage} raw damage → ${mitigated.finalDamage} after ${damageThreshold} DT and ${Math.min(90, damageResistance)}% DR; knocked prone${outcome.pedestrianBrokenLimbLocation ? ` with a broken ${outcome.pedestrianBrokenLimbLocation}.` : '.'}`,
          'damage',
          event.vehicleCharacterId,
          victim.id,
        );
      }
    }
    if (sourceFailed) {
      queueVehiclePilotCrash(event.vehicleCharacterId, event.speedKph, 'nudge', event.impactCell);
    }
    if (targetFailed) {
      queueVehiclePilotCrash(event.targetCharacterId, event.targetSpeedKph, 'nudge', event.impactCell);
    }
    if (!sourceFailed && !targetFailed) {
      if (event.sourcePilotFailed) queueVehiclePilotCrash(event.vehicleCharacterId, event.speedKph);
      else {
        const current = latestState.current;
        const activeEntry = current.initiativeEntries.find(entry => entry.id === current.activeEntryId);
        if (current.vehicleMovesOnDriverTurn
          && activeEntry?.turnKind !== 'vehicle'
          && activeEntry?.characterId === source.vehicleCrew?.pilotCharacterId) {
          finishVehicleMovementOnDriverTurn(event.vehicleCharacterId);
        } else nextTurn();
      }
    } else if (event.sourcePilotFailed && !sourceFailed) {
      queueVehiclePilotCrash(event.vehicleCharacterId, event.speedKph);
    }
  }, [
    addCombatLogEntry, addInjury, applyCombatDamage, finishVehicleMovementOnDriverTurn,
    nextTurn, queueVehiclePilotCrash, setPosition, setState,
  ]);

  const replicaAwareNextTurn = useCallback(() => {
    if (replicaRef.current) requestReplicaEndTurn();
    else nextTurn();
  }, [nextTurn]);

  const nextRound = useCallback(() => {
    setState(s => {
      if (s.initiativeEntries.length === 0) return s;
      if (s.initiativeEntries.some(entry => entry.turnKind === 'vehicle' && !entry.hasActed)) {
        return { ...s, tacticalError: 'End each vehicle turn in driver-initiative order before advancing the round.' };
      }
      const firstEntry = s.initiativeEntries[0];
      const firstChar = firstEntry?.turnKind === 'vehicle' ? undefined : firstEntry?.characterId;
      const round = s.currentRound + 1;
      // Skipping ahead completes every unacted turn so timed status counters
      // cannot be bypassed by ending the round early.
      const skippedCharacterIds = new Set(
        s.initiativeEntries.filter(entry => !entry.hasActed && entry.turnKind !== 'vehicle').map(entry => entry.characterId),
      );
      let chars = s.characters.map(c => {
        let out = skippedCharacterIds.has(c.id)
          ? statusTick(c, [...BUILT_IN_ARMOR, ...s.customArmor]).character
          : c;
        if (out.id === firstChar) {
          out = {
            ...out,
            currentAP: out.isKnockedOut || isRevivedAPRestricted(out, round) ? 0 : charMaxAP(
              out, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
              s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
            ),
            tempAC: 0,
          };
        }
        return out;
      });
      const advancement = firstChar
        ? advanceCombatSkillTurn(chars, s.pendingCombatSkillActions, firstChar, round)
        : { combatants: chars, pendingActions: s.pendingCombatSkillActions, completed: [] };
      chars = advancement.combatants as Character[];
      if (firstChar) {
        chars = chars.map(c => c.id === firstChar ? {
          ...c,
          currentAP: c.isKnockedOut || isRevivedAPRestricted(c, round) ? 0 : charMaxAP(
            c, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
            s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
          ),
          tempAC: 0,
          ...(isRevivedAPRestricted(c, round) ? {} : { revivedNoAPUntilRound: undefined }),
        } : c);
      }
      // Only the new active (first) combatant replenishes AP / clears tempAC —
      // everyone else keeps their tempAC until their own turn starts. A still-
      // KO'd first combatant gets no AP (mirrored on entry and character).
      const firstCharacter = chars.find(c => c.id === firstChar);
      const firstKO = !!firstCharacter?.isKnockedOut;
      const entries = s.initiativeEntries.map((e, i) => ({
        ...e, hasActed: false, isActive: i === 0,
        ...(i === 0 ? {
          currentAP: e.turnKind === 'vehicle' || firstKO || isRevivedAPRestricted(firstCharacter ?? { revivedNoAPUntilRound: -1 }, round) ? 0 : e.maxAP,
          tempAC: 0,
        } : {}),
      })).map(e => {
        const c = chars.find(char => char.id === e.characterId);
        return c ? { ...e, currentHp: c.currentHp, position: c.position } : e;
      });
      const completed = advancement.completed;
      const lastCompleted = completed[completed.length - 1];
      return {
        ...s,
        initiativeEntries: syncCombatSkillInitiative(
          entries, chars, [...BUILT_IN_ARMOR, ...s.customArmor], s.hardcoreRadiationRules,
          s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption, s.vehicleMovesOnDriverTurn,
        ),
        characters: chars, currentRound: round, activeEntryId: entries[0]?.id ?? null,
        pendingCombatSkillActions: advancement.pendingActions,
        combatSkillReceipt: lastCompleted ? {
          requestId: lastCompleted.id, kind: lastCompleted.kind, status: 'completed',
          actorId: lastCompleted.actorId, targetId: lastCompleted.targetId,
          spentAP: lastCompleted.spentAP, completesOnRound: lastCompleted.completesOnRound,
          success: lastCompleted.completionSuccess ?? lastCompleted.resolution?.success,
          reason: lastCompleted.completionReason,
        } : s.combatSkillReceipt,
      };
    });
  }, []);

  // Move an initiative entry up/down in the turn order
  const moveInitiativeEntry = useCallback((id: string, direction: 'up' | 'down') => {
    setState(s => {
      const idx = s.initiativeEntries.findIndex(e => e.id === id);
      if (idx < 0) return s;
      if (s.initiativeEntries[idx].turnKind === 'vehicle') return s;
      const swap = direction === 'up' ? idx - 1 : idx + 1;
      if (swap < 0 || swap >= s.initiativeEntries.length) return s;
      if (s.initiativeEntries[swap].turnKind === 'vehicle') return s;
      const entries = [...s.initiativeEntries];
      [entries[idx], entries[swap]] = [entries[swap], entries[idx]];
      return { ...s, initiativeEntries: entries };
    });
  }, []);

  // ─── Custom Equipment ────────────────────────────────────────────────────────

  const addCustomWeapon = useCallback((w: Weapon) => {
    setState(s => ({ ...s, customWeapons: [...s.customWeapons, w] }));
  }, []);
  const updateCustomWeapon = useCallback((w: Weapon) => {
    setState(s => ({
      ...s,
      customWeapons: s.customWeapons.map(x => x.id === w.id ? w : x),
      characters: s.characters.map(character => ({
        ...character,
        weaponAmmoStates: reconcileLoadedAmmoForWeaponCompatibility(
          character.weaponAmmoStates,
          w,
          [...AMMO_TYPES, ...s.customAmmo],
        ),
      })),
    }));
  }, []);
  const deleteCustomWeapon = useCallback((id: string) => {
    setState(s => ({ ...s, customWeapons: s.customWeapons.filter(w => w.id !== id) }));
  }, []);
  const addCustomArmor = useCallback((a: Armor) => {
    setState(s => ({
      ...s,
      customArmor: [...s.customArmor, a.effects ? a : { ...a, effects: { special: {}, skills: {} } }],
    }));
  }, []);
  const updateCustomArmor = useCallback((a: Armor) => {
    setState(s => {
      const normalizedArmor = a.effects ? a : { ...a, effects: { special: {}, skills: {} } };
      const customArmor = s.customArmor.map(x => x.id === a.id ? normalizedArmor : x);
      const allArmor = [...BUILT_IN_ARMOR, ...customArmor];
      const characters = s.characters.map(character => {
        const maxAP = charMaxAP(
          character, allArmor, s.hardcoreRadiationRules, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
        );
        return { ...character, currentAP: Math.min(character.currentAP, maxAP) };
      });
      return {
        ...s,
        customArmor,
        characters,
        initiativeEntries: syncInitiativeEntriesForCharacters(
          s.initiativeEntries, characters, character => resolveCharacterArmorSheet(
            character, allArmor, false, s.hardcoreRadiationRules,
            s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
          ),
        ),
      };
    });
  }, []);
  const deleteCustomArmor = useCallback((id: string) => {
    setState(s => {
      const customArmor = s.customArmor.filter(a => a.id !== id);
      const allArmor = [...BUILT_IN_ARMOR, ...customArmor];
      const characters = s.characters.map(character => {
        const maxAP = charMaxAP(
          character, allArmor, s.hardcoreRadiationRules, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
        );
        return { ...character, currentAP: Math.min(character.currentAP, maxAP) };
      });
      return {
        ...s,
        customArmor,
        characters,
        initiativeEntries: syncInitiativeEntriesForCharacters(
          s.initiativeEntries, characters, character => resolveCharacterArmorSheet(
            character, allArmor, false, s.hardcoreRadiationRules,
            s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
          ),
        ),
      };
    });
  }, []);

  // ─── Custom Ammunition ───────────────────────────────────────────────────────
  const addCustomAmmo = useCallback((ammo: AmmoType) => {
    setState(s => {
      const candidate = { ...ammo, isCustom: true };
      if (validateCustomAmmo(candidate, [...AMMO_TYPES, ...s.customAmmo]).length > 0) return s;
      return { ...s, customAmmo: [...s.customAmmo, candidate] };
    });
  }, []);
  const updateCustomAmmo = useCallback((ammo: AmmoType) => {
    setState(s => {
      const candidate = { ...ammo, isCustom: true };
      const catalog = [...AMMO_TYPES, ...s.customAmmo.filter(existing => existing.id !== ammo.id)];
      if (validateCustomAmmo(candidate, catalog).length > 0) return s;
      // Magazine states keep the ammo ID, so replacing this definition updates
      // the combat effects of loaded rounds without changing their count.
      const areaProfileRangeOverrides = pruneAreaProfileRangeOverrides(
        s.areaProfileRangeOverrides,
        `custom-ammo:${ammo.id}`,
        candidate.hasBlastRadius === false
          ? []
          : sanitizeCustomAreaEffects(candidate.areaEffects).map(effect => effect.id),
      );
      return {
        ...s,
        customAmmo: s.customAmmo.map(existing => existing.id === ammo.id ? candidate : existing),
        areaProfileRangeOverrides,
      };
    });
  }, []);
  const deleteCustomAmmo = useCallback((id: string) => {
    setState(s => {
      if (!s.customAmmo.some(ammo => ammo.id === id)) return s;
      const customAmmo = s.customAmmo.filter(ammo => ammo.id !== id);
      const customWeapons = s.customWeapons.map(weapon => weapon.compatibleAmmo?.includes(id)
        ? { ...weapon, compatibleAmmo: weapon.compatibleAmmo.filter(ammoId => ammoId !== id) }
        : weapon);
      const allWeapons = [...BUILT_IN_WEAPONS, ...customWeapons];
      const allAmmo = [...AMMO_TYPES, ...customAmmo];
      const characters = s.characters.map(character =>
        normalizeCharacterAmmoStates({
          ...character,
          weaponAmmoStates: discardLoadedAmmoForDeletedType(character.weaponAmmoStates, id),
          inventoryItems: removeAmmoReserveStack(character.inventoryItems, id),
        }, allWeapons, allAmmo, s.customWeaponMods));
      const ammoWeightProfiles = { ...s.ammoWeightProfiles };
      delete ammoWeightProfiles[id];
      const areaProfileRangeOverrides = { ...s.areaProfileRangeOverrides };
      delete areaProfileRangeOverrides[`custom-ammo:${id}`];
      return {
        ...s,
        customAmmo,
        customWeapons,
        characters,
        ammoWeightProfiles,
        areaProfileRangeOverrides,
      };
    });
  }, []);

  // ─── Custom Consumables ────────────────────────────────────────────────────
  const addCustomConsumable = useCallback((consumable: CustomConsumable) => {
    setState(s => {
      const candidate = { ...consumable, isCustom: true };
      if (validateCustomConsumable(candidate, s.customConsumables).length > 0) return s;
      return { ...s, customConsumables: [...s.customConsumables, candidate] };
    });
  }, []);
  const updateCustomConsumable = useCallback((consumable: CustomConsumable) => {
    setState(s => {
      const candidate = { ...consumable, isCustom: true };
      const catalog = s.customConsumables.filter(existing => existing.id !== candidate.id);
      if (validateCustomConsumable(candidate, catalog).length > 0) return s;
      return {
        ...s,
        customConsumables: s.customConsumables.map(existing =>
          existing.id === candidate.id ? candidate : existing),
      };
    });
  }, []);
  const deleteCustomConsumable = useCallback((id: string) => {
    setState(s => {
      const chem = s.customConsumables.find(consumable => consumable.id === id && consumable.category === 'chem');
      return {
        ...s,
        customConsumables: s.customConsumables.filter(consumable => consumable.id !== id),
        ...(chem ? {
          characters: s.characters.map(character =>
            character.addictions?.some(addiction => addiction.chemId === id)
              ? {
                ...character,
                addictions: rememberDeletedChemName(character.addictions, id, chem.name),
              }
              : character),
        } : {}),
      };
    });
  }, []);

  // ─── Custom Tools ─────────────────────────────────────────────────────────
  const addCustomTool = useCallback((tool: CustomToolProfile) => {
    setState(s => {
      const candidate = { ...tool, isCustom: true as const };
      if (validateCustomTool(candidate, s.customTools).length > 0) return s;
      return { ...s, customTools: [...s.customTools, candidate] };
    });
  }, []);
  const updateCustomTool = useCallback((tool: CustomToolProfile) => {
    setState(s => {
      const candidate = { ...tool, isCustom: true as const };
      const catalog = s.customTools.filter(existing => existing.id !== candidate.id);
      if (validateCustomTool(candidate, catalog).length > 0) return s;
      return {
        ...s,
        customTools: s.customTools.map(existing => existing.id === candidate.id ? candidate : existing),
      };
    });
  }, []);
  const deleteCustomTool = useCallback((id: string) => {
    setState(s => ({ ...s, customTools: s.customTools.filter(tool => tool.id !== id) }));
  }, []);

  const addCustomVehicle = useCallback((vehicle: VehicleProfile) => {
    setState(s => ({
      ...s,
      customVehicles: [...s.customVehicles, {
        ...vehicle,
        isCustom: true,
        systems: vehicle.systems.map(system => ({ ...system, currentHp: system.maxHp })),
      }],
    }));
  }, []);
  const updateCustomVehicle = useCallback((vehicle: VehicleProfile) => {
    setState(s => ({
      ...s,
      customVehicles: s.customVehicles.map(existing => existing.id === vehicle.id
        ? {
          ...vehicle,
          isCustom: true,
          repairHistory: [
            ...(existing.repairHistory ?? []),
            ...(vehicle.repairHistory ?? []).filter(record =>
              !(existing.repairHistory ?? []).some(existingRecord => existingRecord.id === record.id)),
          ],
        }
        : existing),
    }));
  }, []);
  const deleteCustomVehicle = useCallback((id: string) => {
    setState(s => ({ ...s, customVehicles: s.customVehicles.filter(vehicle => vehicle.id !== id) }));
  }, []);

  // ─── Custom Bestiary ─────────────────────────────────────────────────────────

  const addCustomBestiaryTemplate = useCallback((t: BestiaryTemplate) => {
    setState(s => ({
      ...s,
      customBestiaryTemplates: [...s.customBestiaryTemplates, {
        ...t,
        isCustom: true,
        poisonResistance: t.poisonResistance ?? 0,
      }],
    }));
  }, []);
  const removeCustomBestiaryTemplate = useCallback((id: string) => {
    setState(s => ({ ...s, customBestiaryTemplates: s.customBestiaryTemplates.filter(t => t.id !== id) }));
  }, []);
  const saveBuiltInBestiaryOverride = useCallback((template: BestiaryTemplate) => {
    if (!BUILT_IN_BESTIARY.some(defaultTemplate => defaultTemplate.id === template.id)) return;
    setState(s => ({
      ...s,
      builtInBestiaryOverrides: [
        ...s.builtInBestiaryOverrides.filter(existing => existing.id !== template.id),
        { ...template, isCustom: false, poisonResistance: template.poisonResistance ?? 0 },
      ],
      removedBuiltInBestiaryTemplateIds: s.removedBuiltInBestiaryTemplateIds.filter(id => id !== template.id),
    }));
  }, []);
  const removeBuiltInBestiaryTemplate = useCallback((id: string) => {
    if (!BUILT_IN_BESTIARY.some(template => template.id === id)) return;
    setState(s => ({
      ...s,
      builtInBestiaryOverrides: s.builtInBestiaryOverrides.filter(template => template.id !== id),
      removedBuiltInBestiaryTemplateIds: s.removedBuiltInBestiaryTemplateIds.includes(id)
        ? s.removedBuiltInBestiaryTemplateIds
        : [...s.removedBuiltInBestiaryTemplateIds, id],
    }));
  }, []);
  const restoreBuiltInBestiaryDefaults = useCallback(() => {
    setState(s => ({
      ...s,
      builtInBestiaryOverrides: [],
      removedBuiltInBestiaryTemplateIds: [],
    }));
  }, []);
  const setBestiaryPortrait = useCallback((id: string, selection: CatalogPortraitSelection) => {
    setState(s => {
      const bestiaryPortraits = { ...s.bestiaryPortraits };
      const bestiaryPortraitSettings = { ...s.bestiaryPortraitSettings };
      if (selection.portrait) {
        bestiaryPortraits[id] = selection.portrait;
        bestiaryPortraitSettings[id] = normalizeCatalogPortraitSettings(selection) ?? {
          portraitFit: 'cover',
          portraitOffset: { x: 0.5, y: 0.5 },
        };
      } else {
        delete bestiaryPortraits[id];
        delete bestiaryPortraitSettings[id];
      }
      return { ...s, bestiaryPortraits, bestiaryPortraitSettings };
    });
  }, []);
  const setVehicleCatalogPortrait = useCallback((id: string, selection: CatalogPortraitSelection) => {
    setState(s => {
      const vehicleCatalogPortraits = { ...s.vehicleCatalogPortraits };
      const vehicleCatalogPortraitSettings = { ...s.vehicleCatalogPortraitSettings };
      if (selection.portrait) {
        vehicleCatalogPortraits[id] = selection.portrait;
        vehicleCatalogPortraitSettings[id] = normalizeCatalogPortraitSettings(selection) ?? {
          portraitFit: 'cover',
          portraitOffset: { x: 0.5, y: 0.5 },
        };
      } else {
        delete vehicleCatalogPortraits[id];
        delete vehicleCatalogPortraitSettings[id];
      }
      return { ...s, vehicleCatalogPortraits, vehicleCatalogPortraitSettings };
    });
  }, []);

  // ─── Campaign ────────────────────────────────────────────────────────────────

  const exportCampaign = useCallback((): string => {
    // State updates are applied synchronously to latestState before React
    // renders them. Campaign-library saves can run in the same event turn as
    // cleanup, so serialize that latest snapshot rather than a stale closure.
    const {
      fallout3RadiationDebuffs: _legacy,
      localCampaignRecoveryId: _localRecoveryId,
      ...portableState
    } = {
      ...latestState.current,
      customAmmo: latestState.current.customAmmo ?? [],
      hardcoreRadiationRules: latestState.current.hardcoreRadiationRules,
    };
    return JSON.stringify(portableState, null, 2);
  }, []);

  const saveCampaignTools = useCallback((tools: {
    lootTables: CampaignTable[];
    encounterTables: CampaignTable[];
    campaignMaps: CampaignMap[];
  }) => {
    setState(s => ({
      ...s,
      lootTablesInitialized: true,
      lootTables: tools.lootTables.map(normalizeCampaignTable).filter((table): table is CampaignTable => table !== null),
      encounterTables: tools.encounterTables.map(normalizeCampaignTable).filter((table): table is CampaignTable => table !== null),
      campaignMaps: tools.campaignMaps.map(normalizeCampaignMap).filter((map): map is CampaignMap => map !== null),
    }));
  }, []);
  const saveCampaignCurrencies = useCallback((currencies: CampaignCurrency[]) => {
    setState(s => {
      const customCurrencies = normalizeCampaignCurrencies(currencies);
      const nextState = { ...s, customCurrencies };
      return {
        ...nextState,
        merchantShops: normalizeCampaignMerchantShops(s.merchantShops, campaignLootCatalog(nextState)),
      };
    });
  }, []);
  const saveCampaignMerchantShops = useCallback((shops: CampaignMerchantShop[]) => {
    setState(s => ({
      ...s,
      merchantShops: normalizeCampaignMerchantShops(shops, campaignLootCatalog(s)),
    }));
  }, []);
  const adjustCharacterCaps = useCallback((characterId: string, change: number, reason = 'GM adjustment') => {
    const current = latestState.current;
    const character = current.characters.find(item =>
      item.id === characterId && item.type === 'pc' && !item.inStorage && !item.vehicle);
    const updated = character
      ? (change > 0 ? awardCharacterCaps(character, change) : changeCharacterCaps(character, change))
      : null;
    if (!updated) return false;
    const detail = reason.trim().slice(0, 160);
    setState(s => {
      const target = s.characters.find(item =>
        item.id === characterId && item.type === 'pc' && !item.inStorage && !item.vehicle);
      const nextCharacter = target
        ? (change > 0 ? awardCharacterCaps(target, change) : changeCharacterCaps(target, change))
        : null;
      if (!nextCharacter) return s;
      const action = change >= 0 ? 'Awarded' : 'Deducted';
      const entry: CombatLogEntry = {
        id: genId(),
        createdAt: Date.now(),
        text: `${action} ${Math.abs(change).toLocaleString()} Caps ${change >= 0 ? 'to' : 'from'} ${target!.name}${detail ? ` · ${detail}` : ''}.`,
        kind: 'action',
        attackerId: characterId,
      };
      return {
        ...s,
        characters: s.characters.map(item => item.id === characterId ? nextCharacter : item),
        combatLogEntries: [...s.combatLogEntries, entry].slice(-2_000),
      };
    });
    return true;
  }, []);
  const applyCapsWalletAdjustment = useCallback((
    mode: CapsWalletMode,
    amount: number,
    selectedCharacterId?: string,
    reason = 'GM Quick Tools',
  ) => {
    const preview = calculateCapsWalletAdjustment(
      latestState.current.characters,
      mode,
      amount,
      selectedCharacterId,
    );
    if (!preview || preview.changes.length === 0) return false;

    const detail = reason.trim().slice(0, 160);
    setState(s => {
      const adjusted = calculateCapsWalletAdjustment(
        s.characters,
        mode,
        amount,
        selectedCharacterId,
      );
      if (!adjusted || adjusted.changes.length === 0) return s;
      const summary = adjusted.changes.map(change => {
        const character = s.characters.find(item => item.id === change.characterId);
        const sign = change.appliedChange > 0 ? '+' : '';
        return `${character?.name ?? 'Character'} ${sign}${change.appliedChange.toLocaleString()} Caps (balance ${change.balance.toLocaleString()})`;
      }).join('; ');
      const entry: CombatLogEntry = {
        id: genId(),
        createdAt: Date.now(),
        text: `GM adjusted Caps (${mode}): ${summary}${detail ? ` · ${detail}` : ''}.`,
        kind: 'action',
        ...(mode === 'character' && selectedCharacterId ? { attackerId: selectedCharacterId } : {}),
      };
      return {
        ...s,
        characters: adjusted.characters,
        combatLogEntries: [...s.combatLogEntries, entry].slice(-2_000),
      };
    });
    return true;
  }, [setState]);
  const awardCapsToParty = useCallback((amount: number, reason = 'Party award') => {
    const current = latestState.current;
    const party = current.characters.filter(character =>
      character.type === 'pc' && !character.inStorage && !character.vehicle);
    const shares = splitCapsEvenly(amount, party.length);
    if (!shares || amount < 1 || party.some((character, index) => !changeCharacterCaps(character, shares[index]))) return false;
    const detail = reason.trim().slice(0, 160);
    setState(s => {
      const recipients = s.characters.filter(character =>
        character.type === 'pc' && !character.inStorage && !character.vehicle);
      const currentShares = splitCapsEvenly(amount, recipients.length);
      if (!currentShares || recipients.some((character, index) => !changeCharacterCaps(character, currentShares[index]))) return s;
      let shareIndex = 0;
      const updatedCharacters = s.characters.map(character => {
        if (character.type !== 'pc' || character.inStorage || character.vehicle) return character;
        const updated = changeCharacterCaps(character, currentShares[shareIndex++]);
        return updated ?? character;
      });
      const distribution = recipients.map((character, index) =>
        `${character.name} +${currentShares[index].toLocaleString()}`).join(', ');
      const entry: CombatLogEntry = {
        id: genId(),
        createdAt: Date.now(),
        text: `Awarded ${amount.toLocaleString()} Caps evenly across active party: ${distribution}${detail ? ` · ${detail}` : ''}.`,
        kind: 'action',
      };
      return { ...s, characters: updatedCharacters, combatLogEntries: [...s.combatLogEntries, entry].slice(-2_000) };
    });
    return true;
  }, []);
  const generateDefeatedEnemyLoot = useCallback((enemyIds?: string[]) => {
    const current = latestState.current;
    const requestedIds = enemyIds ? new Set(enemyIds) : null;
    const defeated = current.characters.filter(character =>
      character.type === 'npc' && !character.inStorage && !character.vehicle && !character.combatDevice
      && (character.isKnockedOut || character.currentHp <= 0)
      && !current.lootedEnemyIds.includes(character.id)
      && (!requestedIds || requestedIds.has(character.id)));
    if (defeated.length === 0) return 0;
    const catalog = campaignLootCatalog(current);
    const batches: CampaignLootBatch[] = [];
    const newLootedIds: string[] = [];
    for (const enemy of defeated) {
      const bestiaryTemplate = enemy.bestiaryTemplateId
        ? resolveBestiaryTemplates(
          BUILT_IN_BESTIARY,
          current.builtInBestiaryOverrides,
          current.removedBuiltInBestiaryTemplateIds,
          current.customBestiaryTemplates,
        ).find(template => template.id === enemy.bestiaryTemplateId)
        : undefined;
      const table = resolveEnemyLootTable(
        bestiaryTemplate?.name ?? enemy.name,
        current.lootTables,
        enemy.bestiaryTemplateId,
        bestiaryTemplate?.defaultLootTableId,
      );
      if (!table) continue;
      const drops = rollEnemyLoot(enemy, table, catalog, Math.random, genId);
      newLootedIds.push(enemy.id);
      if (drops.length > 0) batches.push({
        id: genId(),
        sourceName: enemy.name,
        createdAt: Date.now(),
        drops,
      });
    }
    if (newLootedIds.length === 0) return 0;
    setState(s => ({
      ...s,
      lootedEnemyIds: [...new Set([...s.lootedEnemyIds, ...newLootedIds])].slice(-5_000),
      pendingLoot: [...s.pendingLoot, ...batches].slice(-100),
      combatLogEntries: batches.length > 0
        ? [...s.combatLogEntries, ...batches.map(batch => ({
          id: genId(),
          createdAt: Date.now(),
          text: `Generated ${batch.drops.length} loot drop${batch.drops.length === 1 ? '' : 's'} from ${batch.sourceName}.`,
          kind: 'action' as const,
          defenderId: batch.drops[0]?.sourceCharacterId,
        }))].slice(-2_000)
        : s.combatLogEntries,
    }));
    return batches.length;
  }, []);
  const claimLootDrop = useCallback((characterId: string, dropId: string) => {
    const current = latestState.current;
    const target = current.characters.find(character =>
      character.id === characterId && character.type === 'pc' && !character.inStorage && !character.vehicle);
    const foundBatch = current.pendingLoot.find(batch => batch.drops.some(drop => drop.id === dropId));
    const foundDrop = foundBatch?.drops.find(drop => drop.id === dropId);
    if (!target || !foundBatch || !foundDrop || foundDrop.claimedByCharacterId) return false;
    const catalog = campaignLootCatalog(current);
    if (foundDrop.itemType === 'currency'
      && (!foundDrop.currencyId || !catalog.currencies.some(currency => currency.id === foundDrop.currencyId))) return false;
    if (foundDrop.itemType !== 'caps' && foundDrop.itemType !== 'currency'
      && (!foundDrop.itemId || !resolveLootDropCatalogItem(catalog, foundDrop.itemType, foundDrop.itemId))) return false;
    setState(s => {
      const character = s.characters.find(item =>
        item.id === characterId && item.type === 'pc' && !item.inStorage && !item.vehicle);
      const batch = s.pendingLoot.find(item => item.drops.some(drop => drop.id === dropId));
      const drop = batch?.drops.find(item => item.id === dropId);
      if (!character || !batch || !drop || drop.claimedByCharacterId) return s;
      let updatedCharacter = character;
      if (drop.itemType === 'caps') {
        const updated = changeCharacterCaps(character, drop.quantity);
        if (!updated) return s;
        updatedCharacter = updated;
      } else if (drop.itemType === 'weapon' && drop.itemId) {
        const currentCount = character.inventoryWeaponCounts?.[drop.itemId] ?? 0;
        const nextStates = [...character.weaponAmmoStates];
        if (currentCount === 0 && drop.conditionPercent !== undefined) {
          const stateIndex = nextStates.findIndex(item => item.weaponId === drop.itemId);
          const weapon = catalog.weapons.find(item => item.id === drop.itemId);
          const conditionBoxes = Math.round(drop.conditionPercent / 10);
          const nextState = {
            weaponId: drop.itemId,
            currentAmmo: 0,
            conditionBoxes,
            ammoTypeId: resolveEquippedAmmoTypeId(weapon, undefined, catalog.ammo),
          };
          if (stateIndex >= 0) nextStates[stateIndex] = { ...nextStates[stateIndex], conditionBoxes };
          else nextStates.push(nextState);
        }
        updatedCharacter = {
          ...character,
          inventoryWeaponIds: [...new Set([...(character.inventoryWeaponIds ?? []), drop.itemId])],
          inventoryWeaponCounts: {
            ...(character.inventoryWeaponCounts ?? {}),
            [drop.itemId]: currentCount + drop.quantity,
          },
          weaponAmmoStates: nextStates,
        };
      } else {
        const category: CharacterInventoryCategory | null = drop.itemType === 'armor' ? 'armor'
          : drop.itemType === 'ammo' ? 'ammo'
            : drop.itemType === 'tool' ? 'tool'
              : drop.itemType === 'consumable' ? 'consumable'
                : drop.itemType === 'currency' ? 'currency'
                  : null;
        const itemId = drop.itemType === 'currency' ? drop.currencyId : drop.itemId;
        if (!category || !itemId) return s;
        const currentQuantity = character.inventoryItems?.find(item =>
          item.category === category && item.itemId === itemId)?.quantity ?? 0;
        const inventoryItems = setInventoryItemQuantity(
          character.inventoryItems,
          category,
          itemId,
          currentQuantity + drop.quantity,
        );
        let armorConditionStates = [...(character.armorConditionStates ?? [])];
        if (category === 'armor' && currentQuantity === 0 && drop.conditionPercent !== undefined) {
          const stateIndex = armorConditionStates.findIndex(item => item.armorId === itemId);
          const hitSegments = Math.round((100 - drop.conditionPercent) / 100 * ARMOR_MAX_HITS);
          if (stateIndex >= 0) {
            armorConditionStates = armorConditionStates.map((item, index) => index === stateIndex
              ? { ...item, hitSegments }
              : item);
          } else {
            armorConditionStates = [...armorConditionStates, { armorId: itemId, hitSegments }];
          }
        }
        updatedCharacter = {
          ...character,
          inventoryItems,
          ...(armorConditionStates ? { armorConditionStates } : {}),
        };
      }
      const claimedBatches = s.pendingLoot.map(item => item.id !== batch.id ? item : {
        ...item,
        drops: item.drops.map(dropItem => dropItem.id === dropId
          ? { ...dropItem, claimedByCharacterId: characterId }
          : dropItem),
      });
      const entry: CombatLogEntry = {
        id: genId(),
        createdAt: Date.now(),
        text: `${character.name} claimed ${drop.quantity} ${drop.name} from ${drop.sourceName}.`,
        kind: 'action',
        attackerId: characterId,
        defenderId: drop.sourceCharacterId,
      };
      return {
        ...s,
        characters: s.characters.map(item => item.id === characterId ? updatedCharacter : item),
        pendingLoot: claimedBatches,
        combatLogEntries: [...s.combatLogEntries, entry].slice(-2_000),
      };
    });
    return true;
  }, []);
  const purchaseMerchantStock = useCallback((
    characterId: string,
    shopId: string,
    stockId: string,
    quantity = 1,
  ) => {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) return false;
    const current = latestState.current;
    const buyer = current.characters.find(character =>
      character.id === characterId && character.type === 'pc' && !character.inStorage && !character.vehicle);
    const shop = current.merchantShops.find(item => item.id === shopId);
    const stock = shop?.stock.find(item => item.id === stockId);
    if (!buyer || !shop || !stock || stock.quantity < quantity) return false;
    const catalog = campaignLootCatalog(current);
    if (!resolveLootDropCatalogItem(catalog, stock.itemType, stock.itemId)) return false;
    const currency = catalog.currencies.find(item => item.id === stock.currencyId);
    const unitPrice = calculateBarterUnitPrice(
      stock.price,
      effectiveBarterSkill(buyer),
      shop.barterSkill ?? 0,
      stock.conditionPercent ?? 100,
    );
    const totalPrice = unitPrice * quantity;
    if (!currency || !Number.isSafeInteger(totalPrice) || totalPrice < 0) return false;
    const costCanBePaid = stock.currencyId === 'caps'
      ? isValidCharacterCaps(buyer.caps ?? 0) && (buyer.caps ?? 0) >= totalPrice
      : getInventoryItemQuantity(buyer.inventoryItems, 'currency', stock.currencyId) >= totalPrice;
    if (!costCanBePaid) return false;
    const currentReserve = stock.currencyId === 'caps'
      ? shop.capsReserve ?? 0
      : shop.currencyReserves?.[stock.currencyId] ?? 0;
    if (!Number.isSafeInteger(currentReserve + totalPrice) || currentReserve + totalPrice > 1_000_000_000) return false;
    if (stock.itemType === 'weapon') {
      if ((buyer.inventoryWeaponCounts?.[stock.itemId] ?? 0) + quantity > 1_000_000) return false;
    } else {
      const category: CharacterInventoryCategory = stock.itemType === 'armor' ? 'armor'
        : stock.itemType === 'ammo' ? 'ammo'
          : stock.itemType === 'tool' ? 'tool'
            : stock.itemType === 'consumable' ? 'consumable'
              : 'currency';
      if (getInventoryItemQuantity(buyer.inventoryItems, category, stock.itemId) + quantity > 1_000_000) return false;
    }
    setState(s => {
      const character = s.characters.find(item =>
        item.id === characterId && item.type === 'pc' && !item.inStorage && !item.vehicle);
      const targetShop = s.merchantShops.find(item => item.id === shopId);
      const targetStock = targetShop?.stock.find(item => item.id === stockId);
      if (!character || !targetShop || !targetStock || targetStock.quantity < quantity) return s;
      const price = calculateBarterUnitPrice(
        targetStock.price,
        effectiveBarterSkill(character),
        targetShop.barterSkill ?? 0,
        targetStock.conditionPercent ?? 100,
      ) * quantity;
      if (!Number.isSafeInteger(price) || price < 0) return s;
      let updatedCharacter: Character = character;
      if (targetStock.currencyId === 'caps') {
        const updated = changeCharacterCaps(character, -price);
        if (!updated) return s;
        updatedCharacter = updated;
      } else if (price > 0) {
        const remaining = consumeInventoryItem(
          character.inventoryItems,
          'currency',
          targetStock.currencyId,
          price,
        );
        if (!remaining) return s;
        updatedCharacter = { ...character, inventoryItems: remaining };
      }
      if (targetStock.itemType === 'weapon') {
        const existing = updatedCharacter.inventoryWeaponCounts?.[targetStock.itemId] ?? 0;
        if (existing + quantity > 1_000_000) return s;
        updatedCharacter = {
          ...updatedCharacter,
          inventoryWeaponIds: [...new Set([...(updatedCharacter.inventoryWeaponIds ?? []), targetStock.itemId])],
          inventoryWeaponCounts: {
            ...(updatedCharacter.inventoryWeaponCounts ?? {}),
            [targetStock.itemId]: existing + quantity,
          },
        };
      } else {
        const category: CharacterInventoryCategory = targetStock.itemType === 'armor' ? 'armor'
          : targetStock.itemType === 'ammo' ? 'ammo'
            : targetStock.itemType === 'tool' ? 'tool'
              : targetStock.itemType === 'consumable' ? 'consumable'
                : 'currency';
        const existing = getInventoryItemQuantity(updatedCharacter.inventoryItems, category, targetStock.itemId);
        if (existing + quantity > 1_000_000) return s;
        updatedCharacter = {
          ...updatedCharacter,
          inventoryItems: setInventoryItemQuantity(
            updatedCharacter.inventoryItems,
            category,
            targetStock.itemId,
            existing + quantity,
          ),
        };
      }
      const entry: CombatLogEntry = {
        id: genId(),
        createdAt: Date.now(),
        text: `${character.name} bought ${quantity} ${resolveLootDropCatalogItem(catalog, targetStock.itemType, targetStock.itemId)?.name ?? targetStock.itemId} from ${targetShop.name} for ${price} ${currency.name}.`,
        kind: 'action',
        attackerId: characterId,
      };
      const reserveAmount = targetStock.currencyId === 'caps'
        ? (targetShop.capsReserve ?? 0) + price
        : (targetShop.currencyReserves?.[targetStock.currencyId] ?? 0) + price;
      if (!Number.isSafeInteger(reserveAmount) || reserveAmount > 1_000_000_000) return s;
      return {
        ...s,
        characters: s.characters.map(item => item.id === characterId ? updatedCharacter : item),
        merchantShops: s.merchantShops.map(item => item.id !== shopId ? item : {
          ...item,
          capsReserve: targetStock.currencyId === 'caps'
            ? (item.capsReserve ?? 0) + price
            : item.capsReserve,
          currencyReserves: targetStock.currencyId === 'caps'
            ? item.currencyReserves
            : {
              ...(item.currencyReserves ?? {}),
              [targetStock.currencyId]: (item.currencyReserves?.[targetStock.currencyId] ?? 0) + price,
            },
          stock: item.stock.map(row => row.id === stockId ? { ...row, quantity: row.quantity - quantity } : row),
        }),
        combatLogEntries: [...s.combatLogEntries, entry].slice(-2_000),
      };
    });
    return true;
  }, []);
  const completeBarterDeal = useCallback((session: CampaignBarterSession) => {
    const current = latestState.current;
    const preview = applyBarterDeal(current.characters, current.merchantShops, session);
    if (!preview) return false;
    const leftName = current.characters.find(character => character.id === session.leftCharacterId)?.name ?? 'A character';
    const rightName = session.rightCharacterId
      ? current.characters.find(character => character.id === session.rightCharacterId)?.name ?? 'another character'
      : current.merchantShops.find(shop => shop.id === session.shopId)?.name ?? 'a merchant';
    setState(state => {
      const result = applyBarterDeal(state.characters, state.merchantShops, session);
      if (!result) return state;
      const entry: CombatLogEntry = {
        id: genId(),
        createdAt: Date.now(),
        text: `${leftName} completed a trade with ${rightName}.`,
        kind: 'action',
        attackerId: session.leftCharacterId,
      };
      return {
        ...state,
        characters: result.characters,
        merchantShops: normalizeCampaignMerchantShops(result.shops, campaignLootCatalog(state)),
        combatLogEntries: [...state.combatLogEntries, entry].slice(-2_000),
      };
    });
    return true;
  }, []);
  const saveEncounterPreset = useCallback((name: string): EncounterPreset => {
    const current = latestState.current;
    const activeMap = current.tacticalMaps.find(map => map.id === current.activeTacticalMapId);
    if (!activeMap) throw new Error('The active tactical map is unavailable.');
    const preset = createEncounterPreset({
      id: genId(),
      name,
      savedAt: Date.now(),
      activeMap,
      obstacleLibrary: current.obstacleLibrary,
      characters: current.characters,
      initiativeEntries: current.initiativeEntries,
      currentRound: current.currentRound,
      combatActive: current.combatActive,
      activeEntryId: current.activeEntryId,
      combatLogEntries: current.combatLogEntries,
      catalogs: {
        customWeapons: current.customWeapons,
        customArmor: current.customArmor,
        customAmmo: current.customAmmo,
        customWeaponMods: current.customWeaponMods,
        customPerks: current.customPerks,
        customRaces: current.customRaces,
        customVehicles: current.customVehicles,
        customConsumables: current.customConsumables,
        customTools: current.customTools,
        campaignStatuses: current.campaignStatuses,
        campaignRuleTags: current.campaignRuleTags,
        campaignChemTags: current.campaignChemTags,
        campaignRaceTags: current.campaignRaceTags,
        customCombatVoiceProfiles: current.customCombatVoiceProfiles,
        customCombatWeaponSoundProfiles: current.customCombatWeaponSoundProfiles,
      },
    });
    setState(state => ({ ...state, encounterPresets: [...state.encounterPresets, preset] }));
    return preset;
  }, [setState]);
  const storeEncounterPreset = useCallback((preset: EncounterPreset): EncounterPreset => {
    if (!isEncounterPreset(preset)) throw new Error('The encounter preset is invalid.');
    const duplicateId = latestState.current.encounterPresets.some(item => item.id === preset.id);
    const stored = duplicateId ? { ...preset, id: genId() } : preset;
    setState(state => ({ ...state, encounterPresets: [...state.encounterPresets, stored] }));
    return stored;
  }, [setState]);
  const removeEncounterPreset = useCallback((presetId: string) => {
    setState(state => ({
      ...state,
      encounterPresets: state.encounterPresets.filter(preset => preset.id !== presetId),
    }));
  }, [setState]);
  const loadEncounterPreset = useCallback(async (preset: EncounterPreset, mode: EncounterPresetLoadMode) => {
    await saveAutoBackup('before-encounter');
    setState(state => ({
      ...state,
      ...applyEncounterPreset(state, preset, mode, genId),
      tacticalError: null,
    }));
  }, [saveAutoBackup, setState]);
  const saveCustomRules = useCallback((rules: {
    customWeaponMods: CustomWeaponMod[];
    customPerks: CustomPerkDefinition[];
    deletedCustomPerks?: CustomPerkDefinition[];
    campaignRuleTags: CampaignRuleTag[];
  }) => {
    setState(s => {
      const campaignRuleTags = rules.campaignRuleTags.filter(tag =>
        !!tag.id && !!tag.label && (tag.retired === undefined || typeof tag.retired === 'boolean'));
      const tagSets = [campaignRuleTags, s.campaignRuleTags ?? []];
      const customWeaponMods = rules.customWeaponMods.map(normalizeCustomWeaponModTagLabels).map(mod => {
        const labels = snapshotSelectedRuleTagLabels(
          mod.appliesToTags, mod.appliesToTagLabels, ...tagSets,
        );
        const { appliesToTagLabels: _previousLabels, ...rest } = mod;
        return { ...rest, ...(Object.keys(labels).length ? { appliesToTagLabels: labels } : {}) };
      }).filter(validateCustomWeaponMod);
      const customPerks = rules.customPerks.map(normalizeCustomPerkTagLabels).map(perk => {
        if (!perk.conditions) return perk;
        const conditions = { ...perk.conditions };
        const weaponTagLabels = snapshotSelectedRuleTagLabels(
          conditions.weaponTags, conditions.weaponTagLabels, ...tagSets,
        );
        const armorTagLabels = snapshotSelectedRuleTagLabels(
          conditions.armorTags, conditions.armorTagLabels, ...tagSets,
        );
        const defenderWeaponTagLabels = snapshotSelectedRuleTagLabels(
          conditions.defenderWeaponTags, conditions.defenderWeaponTagLabels, ...tagSets,
        );
        const defenderArmorTagLabels = snapshotSelectedRuleTagLabels(
          conditions.defenderArmorTags, conditions.defenderArmorTagLabels, ...tagSets,
        );
        const defenderChemTagLabels = snapshotSelectedChemTagLabels(
          conditions.defenderChemTags, conditions.defenderChemTagLabels,
          s.campaignChemTags ?? [],
        );
        return {
          ...perk,
          conditions: {
            ...conditions,
            ...(Object.keys(weaponTagLabels).length ? { weaponTagLabels } : { weaponTagLabels: undefined }),
            ...(Object.keys(armorTagLabels).length ? { armorTagLabels } : { armorTagLabels: undefined }),
            ...(Object.keys(defenderWeaponTagLabels).length
              ? { defenderWeaponTagLabels } : { defenderWeaponTagLabels: undefined }),
            ...(Object.keys(defenderArmorTagLabels).length
              ? { defenderArmorTagLabels } : { defenderArmorTagLabels: undefined }),
            ...(Object.keys(defenderChemTagLabels).length
              ? { defenderChemTagLabels } : { defenderChemTagLabels: undefined }),
          },
        };
      }).filter(validateCustomPerk);
      const activePerkIds = new Set(customPerks.map(perk => perk.id));
      const deletedCustomPerks = (rules.deletedCustomPerks ?? s.deletedCustomPerks)
        .map(normalizeCustomPerkTagLabels)
        .filter(validateCustomPerk)
        .filter((perk, index, perks) => !activePerkIds.has(perk.id)
          && perks.findIndex(candidate => candidate.id === perk.id) === index);
      return { ...s, customWeaponMods, customPerks, deletedCustomPerks, campaignRuleTags };
    });
  }, []);
  const saveCustomCombatVoiceProfiles = useCallback((profiles: CustomCombatVoiceProfile[]) => {
    if (!isCustomCombatVoiceProfileCollection(profiles)) return;
    setState(s => ({ ...s, customCombatVoiceProfiles: profiles.map(profile => ({ ...profile })) }));
  }, []);
  const saveCustomCombatWeaponSoundProfiles = useCallback((profiles: CustomCombatWeaponSoundProfile[]) => {
    if (!isCustomCombatWeaponSoundProfileCollection(profiles)) return;
    setState(s => {
      const profileIds = new Set(profiles.map(profile => profile.id));
      const previousIds = new Set(s.customCombatWeaponSoundProfiles.map(profile => profile.id));
      const removedIds = new Set([...previousIds].filter(id => !profileIds.has(id)));
      return {
        ...s,
        customCombatWeaponSoundProfiles: profiles.map(profile => ({ ...profile })),
        customWeapons: removedIds.size
          ? s.customWeapons.map(weapon => removedIds.has(weapon.combatSoundProfileId ?? '')
            ? { ...weapon, combatSoundProfileId: undefined }
            : weapon)
          : s.customWeapons,
      };
    });
  }, []);
  const saveCustomRaces = useCallback((races: CustomRaceDefinition[]) => {
    const validRaces = races.filter(validateCustomRace);
    setState(s => {
      const byId = new Map(validRaces.map(race => [race.id, race]));
      const knownWeaponIds = new Set([...BUILT_IN_WEAPONS, ...s.customWeapons].map(weapon => weapon.id));
      const charactersWithRaceSnapshots = preserveRemovedCustomRaceProfiles(
        s.characters,
        s.customRaces,
        validRaces,
      );
      return {
        ...s,
        customRaces: validRaces,
        characters: charactersWithRaceSnapshots.map(character => {
          if (character.race !== 'customRace' || !character.customRaceId) return character;
          const updatedProfile = byId.get(character.customRaceId);
          if (!updatedProfile) return character;
          const previouslyGranted = new Set(character.raceNaturalWeaponIds ?? []);
          const requestedWeapons = updatedProfile.naturalWeaponIds.filter(id => knownWeaponIds.has(id));
          const inventoryWeaponCounts = { ...(character.inventoryWeaponCounts ?? {}) };
          for (const weaponId of previouslyGranted) {
            const remaining = Math.max(0, (inventoryWeaponCounts[weaponId] ?? 1) - 1);
            if (remaining > 0) inventoryWeaponCounts[weaponId] = remaining;
            else delete inventoryWeaponCounts[weaponId];
          }
          const grantedNow = requestedWeapons.filter(id => !inventoryWeaponCounts[id]);
          for (const weaponId of grantedNow) inventoryWeaponCounts[weaponId] = 1;
          const inventoryWeaponIds = [...new Set([
            ...(character.inventoryWeaponIds ?? []).filter(id => !!inventoryWeaponCounts[id]),
            ...requestedWeapons,
          ])];
          const equippedWasRemoved = !!character.equippedWeaponId
            && previouslyGranted.has(character.equippedWeaponId)
            && !requestedWeapons.includes(character.equippedWeaponId);
          const rightHandWasRemoved = !!character.rightHandWeaponId
            && previouslyGranted.has(character.rightHandWeaponId)
            && !requestedWeapons.includes(character.rightHandWeaponId);
          const leftHandWasRemoved = !!character.leftHandWeaponId
            && previouslyGranted.has(character.leftHandWeaponId)
            && !requestedWeapons.includes(character.leftHandWeaponId);
          return {
            ...character,
            customRaceProfile: updatedProfile,
            raceNaturalWeaponIds: grantedNow,
            inventoryWeaponIds,
            inventoryWeaponCounts,
            equippedWeaponId: equippedWasRemoved
              ? requestedWeapons[0]
              : character.equippedWeaponId ?? requestedWeapons[0],
            rightHandWeaponId: rightHandWasRemoved
              ? requestedWeapons[0]
              : character.rightHandWeaponId ?? requestedWeapons[0],
            leftHandWeaponId: leftHandWasRemoved
              ? requestedWeapons[1]
              : character.leftHandWeaponId ?? requestedWeapons[1],
          };
        }),
      };
    });
  }, []);
  const saveCampaignRaceTags = useCallback((tags: CampaignRaceTag[]) => {
    const seen = new Set<string>();
    const validTags = tags.filter(tag => {
      if (!tag || typeof tag.id !== 'string' || !tag.id.trim()
        || typeof tag.label !== 'string' || !tag.label.trim() || seen.has(tag.id)) return false;
      seen.add(tag.id);
      return true;
    }).map(tag => ({ id: tag.id.trim(), label: tag.label.trim().slice(0, 80) }));
    setState(s => ({ ...s, campaignRaceTags: validTags }));
  }, []);
  const saveCampaignStatuses = useCallback((statuses: CampaignStatusDefinition[]) => {
    const seen = new Set<string>();
    const validStatuses = statuses.filter(isCampaignStatusDefinition).filter(status => {
      if (seen.has(status.id)) return false;
      seen.add(status.id);
      return true;
    }).map(status => ({
      id: status.id.trim().slice(0, 120),
      name: status.name.trim().slice(0, 80),
      description: status.description.trim().slice(0, 240),
      ...(status.retired ? { retired: true } : {}),
    })).filter(status => !!status.id && !!status.name);
    setState(s => ({
      ...s,
      campaignStatuses: retainReferencedCampaignStatuses(
        s.campaignStatuses,
        validStatuses,
        s.characters,
        [...s.customPerks, ...s.deletedCustomPerks],
      ),
    }));
  }, []);
  const saveCampaignChemTags = useCallback((tags: CampaignChemTag[]) => {
    const seen = new Set<string>();
    const validTags = tags.filter(tag => {
      if (!tag || typeof tag.id !== 'string' || !tag.id.trim()
        || typeof tag.label !== 'string' || !tag.label.trim()
        || !Array.isArray(tag.chemIds) || !tag.chemIds.every(chemId => typeof chemId === 'string')
        || (tag.chemLabels !== undefined && !isStringRecord(tag.chemLabels))
        || (tag.retired !== undefined && typeof tag.retired !== 'boolean')
        || seen.has(tag.id)) return false;
      seen.add(tag.id);
      return true;
    }).map(tag => ({
      id: tag.id.trim().slice(0, 120),
      label: tag.label.trim().slice(0, 80),
      chemIds: [...new Set(tag.chemIds.filter(Boolean))],
      ...(tag.chemLabels ? {
        chemLabels: Object.fromEntries(Object.entries(tag.chemLabels)
          .filter(([chemId, label]) => tag.chemIds.includes(chemId) && !!label.trim())
          .map(([chemId, label]) => [chemId, label.trim().slice(0, 80)])),
      } : {}),
      ...(tag.retired ? { retired: true } : {}),
    })).filter(tag => !!tag.id && !!tag.label);
    setState(s => ({ ...s, campaignChemTags: validTags }));
  }, []);
  const importCampaign = useCallback(async (json: string): Promise<CampaignImportResult> => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      return { ok: false, message: 'This file is not valid JSON.' };
    }
    if (!isRecord(parsed) || !Array.isArray(parsed.characters)) {
      return { ok: false, message: 'This file is missing required campaign data.' };
    }
    if (!hasValidCampaignImport(parsed)) {
      return { ok: false, message: 'This campaign file contains invalid data.' };
    }

    let importedState: AppState;
    let serialized: string;
    try {
      importedState = {
        ...defaultState,
        ...reconcileInitiativeCharacters(normalizePersistedState(parsed)),
        localCampaignRecoveryId: genId(),
      };
      serialized = JSON.stringify(compactCampaignSnapshotState(importedState));
    } catch {
      return { ok: false, message: 'This campaign file contains invalid data.' };
    }
    if (!await persistCampaignSnapshot(serialized)) {
      return { ok: false, message: 'Campaign could not be saved. Your current campaign was kept.' };
    }
    skipNextPersistRef.current = serialized;
    setState(importedState);
    setCampaignLoadRevision(revision => revision + 1);
    return { ok: true };
  }, [persistCampaignSnapshot]);

  const adjustRadiation = useCallback((characterId: string, delta: number) => {
    setState(s => {
      const allArmor = [...BUILT_IN_ARMOR, ...s.customArmor];
      const characters = s.characters.map(character => {
        if (character.id !== characterId) return character;
        const withRadiation = syncRadiationTimeEvents({
          ...character,
          ...applyCharacterRadiationGain(
            character, delta, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
          ),
        }, s.campaignElapsedMinutes);
        if (!s.hardcoreRadiationRules) return withRadiation;
        const maxAP = charMaxAP(
          withRadiation, allArmor, true, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
        );
        return { ...withRadiation, currentAP: Math.min(withRadiation.currentAP, maxAP) };
      });
      if (!s.hardcoreRadiationRules) return { ...s, characters };
      return {
        ...s,
        characters,
        initiativeEntries: sortInitiativeEntries(s.initiativeEntries.map(entry => {
          const character = characters.find(candidate => candidate.id === entry.characterId);
          return character?.id === characterId
            ? syncInitiativeEntrySheet(entry, resolveCharacterArmorSheet(
              character, allArmor, false, true, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
            ))
            : entry;
        })),
      };
    });
  }, []);

  const setHardcoreRadiationRules = useCallback((enabled: boolean) => {
    setState(s => {
      const allArmor = [...BUILT_IN_ARMOR, ...s.customArmor];
      const characters = s.characters.map(character => {
        const maxAP = charMaxAP(
          character, allArmor, enabled, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
        );
        return { ...character, currentAP: Math.min(character.currentAP, maxAP) };
      });
      return {
        ...s,
        hardcoreRadiationRules: enabled,
        characters,
        initiativeEntries: sortInitiativeEntries(s.initiativeEntries.map(entry => {
          const character = characters.find(candidate => candidate.id === entry.characterId);
          return character
            ? syncInitiativeEntrySheet(entry, resolveCharacterArmorSheet(
              character, allArmor, false, enabled, s.mutantGhoulRadiationRules, s.ghoulRadiationHealingOption,
            ))
            : entry;
        })),
      };
    });
  }, []);

  const setMutantGhoulRadiationRules = useCallback((enabled: boolean) => {
    setState(s => {
      const allArmor = [...BUILT_IN_ARMOR, ...s.customArmor];
      const previousRules = {
        mutantGhoulRadiationRules: s.mutantGhoulRadiationRules,
        ghoulRadiationHealingOption: s.ghoulRadiationHealingOption,
      };
      const nextRules = { ...previousRules, mutantGhoulRadiationRules: enabled };
      const characters = s.characters.map(character => {
        const updated = applyGhoulRadiationRuleChange(
          character, character.race, previousRules, nextRules,
        );
        const maxAP = charMaxAP(
          updated, allArmor, s.hardcoreRadiationRules, enabled, s.ghoulRadiationHealingOption,
        );
        return { ...updated, currentAP: Math.min(updated.currentAP, maxAP) };
      });
      return {
        ...s,
        mutantGhoulRadiationRules: enabled,
        characters,
        initiativeEntries: sortInitiativeEntries(s.initiativeEntries.map(entry => {
          const character = characters.find(candidate => candidate.id === entry.characterId);
          return character
            ? syncInitiativeEntrySheet(entry, resolveCharacterArmorSheet(
              character, allArmor, false, s.hardcoreRadiationRules, enabled, s.ghoulRadiationHealingOption,
            ))
            : entry;
        })),
      };
    });
  }, []);

  const setGhoulRadiationHealingOption = useCallback((option: GhoulRadiationHealingOption) => {
    setState(s => {
      const allArmor = [...BUILT_IN_ARMOR, ...s.customArmor];
      const previousRules = {
        mutantGhoulRadiationRules: s.mutantGhoulRadiationRules,
        ghoulRadiationHealingOption: s.ghoulRadiationHealingOption,
      };
      const nextRules = { ...previousRules, ghoulRadiationHealingOption: option };
      const characters = s.characters.map(character => applyGhoulRadiationRuleChange(
        character, character.race, previousRules, nextRules,
      ));
      return {
        ...s,
        ghoulRadiationHealingOption: option,
        characters,
        initiativeEntries: sortInitiativeEntries(s.initiativeEntries.map(entry => {
          const character = characters.find(candidate => candidate.id === entry.characterId);
          return character
            ? syncInitiativeEntrySheet(entry, resolveCharacterArmorSheet(
              character, allArmor, false, s.hardcoreRadiationRules,
              s.mutantGhoulRadiationRules, option,
            ))
            : entry;
        })),
      };
    });
  }, []);

  const setVisualTheme = useCallback((visualTheme: CampaignVisualTheme) => {
    setState(s => ({ ...s, visualTheme }));
  }, []);

  const setSystemSoundsEnabled = useCallback((systemSoundsEnabled: boolean) => {
    setState(s => ({ ...s, systemSoundsEnabled }));
  }, []);

  const setCombatSoundsEnabled = useCallback((combatSoundsEnabled: boolean) => {
    setState(s => ({ ...s, combatSoundsEnabled }));
  }, []);

  const setCombatVoiceVolume = useCallback((combatVoiceVolume: number) => {
    const normalizedVolume = Number.isFinite(combatVoiceVolume)
      ? Math.max(0, Math.min(1, combatVoiceVolume))
      : DEFAULT_CAMPAIGN_OPTIONS.combatVoiceVolume;
    setState(s => ({ ...s, combatVoiceVolume: normalizedVolume }));
  }, []);

  const setCombatEffectsVolume = useCallback((combatEffectsVolume: number) => {
    const normalizedVolume = Number.isFinite(combatEffectsVolume)
      ? Math.max(0, Math.min(1, combatEffectsVolume))
      : DEFAULT_CAMPAIGN_OPTIONS.combatEffectsVolume;
    setState(s => ({ ...s, combatEffectsVolume: normalizedVolume }));
  }, []);

  const setMusicEnabled = useCallback((musicEnabled: boolean) => {
    setState(s => ({ ...s, musicEnabled }));
  }, []);

  const setMusicVolume = useCallback((musicVolume: number) => {
    const normalizedVolume = Number.isFinite(musicVolume)
      ? Math.max(0, Math.min(1, musicVolume))
      : DEFAULT_CAMPAIGN_OPTIONS.musicVolume;
    setState(s => ({ ...s, musicVolume: normalizedVolume }));
  }, []);

  const setCombatVisualizerRadioControlsEnabled = useCallback((enabled: boolean) => {
    setState(s => ({ ...s, combatVisualizerRadioControlsEnabled: enabled }));
  }, []);

  const setMissingExplosiveBlastZoneHouseRule = useCallback((enabled: boolean) => {
    setState(s => ({ ...s, missingExplosiveBlastZoneHouseRule: enabled }));
  }, []);

  const setAimingSpendsAP = useCallback((enabled: boolean) => {
    setState(s => ({ ...s, aimingSpendsAP: enabled }));
  }, []);

  const setFloatingCombatTextEnabled = useCallback((floatingCombatTextEnabled: boolean) => {
    setState(s => ({ ...s, floatingCombatTextEnabled }));
  }, []);

  const setAmmoWeightEnabled = useCallback((enabled: boolean) => {
    setState(s => ({ ...s, ammoWeightEnabled: enabled }));
  }, []);

  const setFo3LocalAssetsEnabled = useCallback((enabled: boolean) => {
    setState(s => ({ ...s, fo3LocalAssetsEnabled: enabled }));
  }, []);

  const setVehicleCrashExitMode = useCallback((mode: AppState['vehicleCrashExitMode']) => {
    setState(s => ({ ...s, vehicleCrashExitMode: mode }));
  }, []);

  const setVehicleMovesOnDriverTurn = useCallback((enabled: boolean) => {
    setState(s => {
      if (s.vehicleMovesOnDriverTurn === enabled) return s;
      const previousActive = s.initiativeEntries.find(entry => entry.id === s.activeEntryId);
      let entries = s.initiativeEntries;
      if (enabled) {
        entries = syncVehicleInitiativeEntries(entries, s.characters, true);
      } else if (s.combatActive) {
        const trackedVehicleIds = new Set(
          entries.filter(entry => entry.turnKind === 'vehicle').map(entry => entry.characterId),
        );
        const restored = s.characters
          .filter(character => character.vehicle && !character.inStorage && character.currentHp > 0
            && !trackedVehicleIds.has(character.id))
          .map(vehicle => {
            const driverEntry = vehicle.vehicleCrew?.pilotCharacterId
              ? entries.find(entry => entry.characterId === vehicle.vehicleCrew?.pilotCharacterId
                && entry.turnKind !== 'vehicle')
              : undefined;
            return createVehicleInitiativeEntry(vehicle, driverEntry, undefined, s.currentRound);
          });
        entries = syncVehicleInitiativeEntries([...entries, ...restored], s.characters, false);
      }
      const removedActiveVehicle = enabled && previousActive?.turnKind === 'vehicle'
        ? s.characters.find(character => character.id === previousActive.characterId)
        : undefined;
      const driverEntry = removedActiveVehicle?.vehicleCrew?.pilotCharacterId
        ? entries.find(entry => entry.characterId === removedActiveVehicle.vehicleCrew?.pilotCharacterId
          && entry.turnKind !== 'vehicle')
        : undefined;
      const activeEntryId = entries.some(entry => entry.id === s.activeEntryId)
        ? s.activeEntryId
        : driverEntry?.id ?? entries[0]?.id ?? null;
      return {
        ...s,
        vehicleMovesOnDriverTurn: enabled,
        initiativeEntries: activeEntryId === s.activeEntryId
          ? entries
          : entries.map(entry => ({ ...entry, isActive: entry.id === activeEntryId })),
        activeEntryId,
      };
    });
  }, []);

  const setAutomaticInventoryTrackingEnabled = useCallback((enabled: boolean) => {
    setState(s => {
      const allWeapons = [...BUILT_IN_WEAPONS, ...s.customWeapons];
      const allAmmo = [...AMMO_TYPES, ...s.customAmmo];
      return {
        ...s,
        automaticInventoryTrackingEnabled: enabled,
        characters: enabled
          ? s.characters.map(character => provisionNpcAmmo(
            normalizeCharacterInventory(character),
            allWeapons,
            allAmmo,
          ))
          : s.characters,
      };
    });
  }, []);

  const saveRadioStations = useCallback((stations: RadioStation[]) => {
    setState(s => {
      const radioStations = normalizeRadioStations(stations);
      const activeRadioStationId = radioStations.some(station => station.id === s.activeRadioStationId)
        ? s.activeRadioStationId
        : DEFAULT_RADIO_STATION_ID;
      return { ...s, radioStations, activeRadioStationId, musicEnabled: s.musicEnabled };
    });
  }, []);

  const selectRadioStation = useCallback((stationId: string) => {
    setState(s => s.radioStations.some(station => station.id === stationId)
      ? { ...s, activeRadioStationId: stationId, musicEnabled: true }
      : s);
  }, []);

  const setAreaProfileRangeOverride = useCallback((profileId: string, effectId: string, range: number) => {
    if (!profileId || !effectId || !Number.isInteger(range) || range < 0 || range > 100000) return;
    setState(s => ({
      ...s,
      areaProfileRangeOverrides: {
        ...s.areaProfileRangeOverrides,
        [profileId]: {
          ...(s.areaProfileRangeOverrides[profileId] ?? {}),
          [effectId]: range,
        },
      },
    }));
  }, []);

  const setAmmoWeightProfile = useCallback((ammoId: string, profile: AmmoWeightProfile) => {
    if (!ammoId) return;
    const sanitized = sanitizeAmmoWeightProfiles({ [ammoId]: profile })[ammoId];
    if (!sanitized) return;
    setState(s => ({
      ...s,
      ammoWeightProfiles: { ...s.ammoWeightProfiles, [ammoId]: sanitized },
    }));
  }, []);

  const allWeapons = [...BUILT_IN_WEAPONS, ...state.customWeapons];
  const allArmor = [...BUILT_IN_ARMOR, ...state.customArmor];
  const allAmmo = [...AMMO_TYPES, ...state.customAmmo];
  const allVehicles = [...BUILT_IN_VEHICLES, ...state.customVehicles];
  const campaignRuleTagUsage = useMemo(() => countCampaignRuleTagUsage(
    state.campaignRuleTags,
    state.customWeapons,
    state.customArmor,
    state.customWeaponMods,
    state.customPerks,
  ), [
    state.campaignRuleTags,
    state.customWeapons,
    state.customArmor,
    state.customWeaponMods,
    state.customPerks,
  ]);
  const campaignStatusUsage = useMemo(() => countCampaignStatusUsage(
    state.campaignStatuses,
    state.characters,
    [...state.customPerks, ...state.deletedCustomPerks],
  ), [
    state.campaignStatuses,
    state.characters,
    state.customPerks,
    state.deletedCustomPerks,
  ]);

  const contextValue: AppContextValue = guardAppActions({
      ...state,
      combatVisualizerRadioExpanded,
      setCombatVisualizerRadioExpanded,
      campaignLoadRevision,
      campaignAutoBackupError,
      listCampaignAutoBackups: getCampaignAutoBackups,
      restoreCampaignAutoBackup,
      applyPlayerPatch,
      advanceCampaignTime,
      campaignRuleTagUsage,
      campaignStatusUsage,
      dismissPendingVehicleTreadCrash,
      reopenPendingVehicleTreadCrash,
      dismissPendingVehicleCollision,
      reopenPendingVehicleCollision,
      resolvePendingVehicleCollision,
      updatePendingVehicleTreadCrash,
      completePendingVehicleCrash,
      queueVehiclePilotCrash,
      finishVehicleMovementOnDriverTurn,
      helpWreckageCrew,
      loaded,
      campaignSaveError,
      campaignSaveSucceeded,
      campaignSaveSuccessId,
      campaignSaveRetrying,
      retryCampaignSave,
      allWeapons, allArmor, allAmmo, allVehicles,
        addCharacter, updateCharacter, importIndividualCharacterBundle, deleteCharacter, cloneCharacter, moveCharacter, addCombatLogEntry, updateCombatLogEntry, clearCombatLogEntries,
        applyDamage, applyCombatDamage, healCharacter, adjustRadiation, setHardcoreRadiationRules,
        setVehicleCrashExitMode,
        setVehicleMovesOnDriverTurn,
        setMutantGhoulRadiationRules, setGhoulRadiationHealingOption, setAreaProfileRangeOverride, setAmmoWeightProfile,
        hardcoreRadiationRules: state.hardcoreRadiationRules,
          setVisualTheme, setSystemSoundsEnabled, setCombatSoundsEnabled, setCombatVoiceVolume, setCombatEffectsVolume, setMusicEnabled, setMusicVolume,
          setCombatVisualizerRadioControlsEnabled,
          setMissingExplosiveBlastZoneHouseRule, setAutomaticInventoryTrackingEnabled, setAmmoWeightEnabled, setAimingSpendsAP, setFloatingCombatTextEnabled, setFo3LocalAssetsEnabled,
          saveRadioStations, selectRadioStation,
        spendAP, spendAttackResources, restoreAP, startTimedSkillAction, resolveHealFallen, resolveRobotRepairHealing, completeHealFallen, cancelCombatSkillAction, setPosition, setKnockedOut, applyAreaAttack, markAreaEffectForRemoval, removeAreaEffect, addTempAC, clearTempAC,
      spendAmmo, reloadWeapon, jamWeapon, setWeaponCondition,
      restorePremadeWeaponCondition: restorePremadeWeaponConditionForCharacter,
      setAmmoType, equipWeapon, setActiveWeapon,
           addEffect, removeEffect, applyChem, useInventoryItem, useCustomToolForAutomaticSuccess,
      addInjury, removeInjury, toggleInjury,
      startCombat, endCombat, addInitiativeEntry, removeInitiativeEntry,
      updateInitiativeEntry, moveInitiativeEntry, nextTurn: replicaAwareNextTurn, nextRound, setActiveEntry,
      addCustomWeapon, updateCustomWeapon, deleteCustomWeapon, addCustomArmor, updateCustomArmor, deleteCustomArmor,
      addCustomAmmo, updateCustomAmmo, deleteCustomAmmo,
      addCustomConsumable, updateCustomConsumable, deleteCustomConsumable,
       addCustomTool, updateCustomTool, deleteCustomTool,
      addCustomVehicle, updateCustomVehicle, deleteCustomVehicle,
      addCustomBestiaryTemplate, removeCustomBestiaryTemplate,
       saveBuiltInBestiaryOverride, removeBuiltInBestiaryTemplate, restoreBuiltInBestiaryDefaults,
      setBestiaryPortrait, setVehicleCatalogPortrait,
       exportCampaign, importCampaign, saveCampaignTools, saveCampaignCurrencies, saveCampaignMerchantShops,
        adjustCharacterCaps, awardCapsToParty, applyCapsWalletAdjustment,
        generateDefeatedEnemyLoot, claimLootDrop, purchaseMerchantStock, completeBarterDeal,
       saveCustomRules, saveCustomCombatVoiceProfiles, saveCustomCombatWeaponSoundProfiles, saveCustomRaces, saveCampaignRaceTags, saveCampaignStatuses, saveCampaignChemTags,
      saveEncounterPreset, storeEncounterPreset, removeEncounterPreset, loadEncounterPreset,
      updateTacticalBoard, updateObstacleLibrary, createTacticalMap, renameTacticalMap, duplicateTacticalMap,
      deleteTacticalMap, selectTacticalMap, moveTacticalToken,
      recordTacticalAttack,
  } as AppContextValue);

  return (
    <AppContext.Provider value={contextValue}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
