import { pipBoyDialog } from '@/data/pipBoyDialogService';
import PlayerNameplate from '@/components/PlayerNameplate';
import {
  AppState, FlatList, Modal, Platform, ScrollView, View, useWindowDimensions,
} from 'react-native';
import { LocalizedAlert as Alert, LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity, localizedConfirm } from '@/components/LocalizedText';
import { getActiveLocale, translateText } from '@/data/localization';
import { useFocusEffect } from 'expo-router';
import { usePreventRemove } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useAudioPlayer } from 'expo-audio';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { useMobileWebLandscape } from '@/hooks/useMobileWebLandscape';
import { useApp } from '@/context/AppContext';
import CharacterAvatar from '@/components/CharacterAvatar';
import { PortraitCardBackground } from '@/components/PortraitCardBackground';
import HPBar from '@/components/HPBar';
import CombatVisualizerModal from '@/components/CombatVisualizerModal';
import DiceRollerLauncher from '@/components/DiceRollerLauncher';
import LiveCombatMirror from '@/components/LiveCombatMirror';
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import type { PlayerCombatActionIntent } from '@/data/multiplayer';
import { findVehicleCrewAssignment } from '@/components/tactical/crew';
import InitiativeSetupPanel from '@/components/InitiativeSetupPanel';
import { AppTourTarget } from '@/components/AppTourTarget';
import { useAppTour } from '@/context/AppTourContext';
import type { CombatHudWeaponSlot } from '@/components/tactical/CombatHudDock';
import { TacticalHeaderContainer, TacticalHeaderIconButton } from '@/components/tactical/ui';
import { MultiplayerStatusPill } from '@/components/MultiplayerLobby';
import { getVisualizerAPResetCharacterIds } from '@/data/combatApReset';
import { boardSightline, boardTokenFor, tokenDistance, burstConeContainsCell, burstCorridor, footprint, makeBoardToken, type BoardCell } from '@/data/tacticalBoard';
import VehicleCrashResolutionModal from '@/components/tactical/VehicleCrashResolutionModal';
import VehicleCollisionResolutionModal from '@/components/tactical/VehicleCollisionResolutionModal';
import {
  createBoardMeleeAnimation,
  createBoardRangedMotionAnimations,
  createBoardShotAnimations,
  meleeAnimationDurationMs,
  rangedMotionAnimationDurationMs,
  shotAnimationDurationMs,
  type BoardMeleeAnimation,
  type BoardRangedMotionAnimation,
  type BoardShotAnimation,
} from '@/data/combatShotVisuals';
import { tr } from '@/components/tactical/i18n';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import {
  TARGETED_CRIT_BONUS, TARGETED_CRIT_EFFECTS, CRITICAL_HIT_TABLE, CritTableEntry,
  CRITICAL_FAILURE_TABLE, CritFailTableEntry,
  baseCritChance as calcBaseCritChance, hasPerk, BodyPart, HELMET_HEAD_CRIT_REDUCTION,
  applyHelmetHeadCritReduction, criticalFailureSelfDamage, resolveVehicleCriticalHit,
} from '@/data/criticals';
import {
  AIMED_BODY_TARGETS,
  aimedBodyTarget,
  aimedTargetArchetype,
  aimedTargetHandWeaponIds,
  targetedShotApCost,
  vehicleSystemAimRegion,
  type AimedTargetKey,
} from '@/data/aimedTargeting';
import { computeInjuryEffects, computeInjurySkillPenalty, createCombatInjury } from '@/data/injuries';
import {
  CONDITION_BOXES_MAX, clampConditionBoxes, conditionAfterCriticalFailure, conditionToHitPenalty, isWeaponJammed, conditionLabel,
} from '@/data/condition';
import { PERKS, getPerkById } from '@/data/perks';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { AP_COSTS, equipWeaponApCost } from '@/data/apCosts';
import { isMeleeWeapon, isRangedWeapon, getWeaponHands, getWeaponAttackModes, getWeaponAreaAttack, compactWeaponCombatLabel, WEAPON_CATEGORY_LABELS, WEAPON_CATEGORY_ORDER } from '@/data/weapons';
import { computeModEffects } from '@/data/mods';
import { computeAttackCustomPerkEffects, computeCustomPerkEffects, computeCustomWeaponModEffects, weaponMatchesTags } from '@/data/customRules';
import { AMMO_TYPES, getAmmoById, describeAmmoAccuracyModifier, describeAmmoMods, getAttackAmmoCost, rollWeaponAmmoDamage, resolveEquippedAmmoType, scaleAmmoDamageComponents, AmmoType } from '@/data/ammo';
import { getInventoryItemQuantity } from '@/data/inventory';
import { addCarriedToolProtectionBonuses, applyCarriedToolSkillBonuses, BUILT_IN_TOOLS, getCarriedToolDefensiveBuffs } from '@/data/tools';
import { makePoisonedEffect, poisonExposuresForAttack, poisonStreamTargetIds, resolvePoisonResistance, resolvePoisonStream, type PoisonResistanceResult, type PoisonStreamExposureResult, type PoisonStreamTarget } from '@/data/poisonEffects';
import { ALCOHOL_CONSUMABLES, CHEMS, getChem, resolveChemAddictionCheck } from '@/data/chems';
import { isConsumableBlockedByRabid } from '@/data/consumables';
import { hasConsumableMechanics, resolveCustomConsumableUse } from '@/data/customConsumableEffects';
import { CHEM_AP_COST, makeChemEffect, computeEffectModifiers, effectiveSpecial, computePerkStatBonuses } from '@/data/effects';
import { computeTraitEffects } from '@/data/traits';
import { applyTightNutsDamageResistance, isCriticalFailureRoll } from '@/data/traitRules';
import { calcMeleeDamageBonus, calcSequence } from '@/data/derived';
import { applyProtection } from '@/data/armor';
import { applyCustomCriticalDamageMultiplier, computeDefensivePerkBonuses, describeAmmoProtectionModifier, empShieldingResistance, resolveAmmoDamageComponents, resolveAttackCritical, resolveAttackWeapon, resolveDamagePipeline, resolveDamageProtection, resolveManualPhysicalHitCritical, type DamageProtectionBreakdown } from '@/data/attackResolution';
import { computeWeaponPerkEffects, getWeaponPerkOwner } from '@/data/weaponPerkEffects';
import { getCharacterRaceDefinition, getCharacterRaceTagIds } from '@/data/races';
import { defaultRaceStandee3D } from '@/data/raceStandees';
import { computeConditionModifiers, type ConditionDefinition } from '@/data/conditions';
import {
  fastShotAppliesToSkill,
} from '@/data/effectiveRules';
import { calculateAttackApCost } from '@/data/combatTargeting';
import {
  DEFAULT_TACTICAL_LIGHTING_CONDITION, DEFAULT_TACTICAL_MOON_PHASE,
  TACTICAL_LIGHTING_CONDITIONS, TACTICAL_MOON_PHASES, tacticalAttackLightPenalty,
} from '@/data/combatLighting';
import {
  appendApSpentToCombatLog,
  describeCriticalFailureOutcome,
  describeCriticalHitOutcome,
  formatCriticalAttackLogText,
} from '@/data/combatLog';
import { resolveArmorAwareSheet } from '@/data/armorEffects';
import type { ResolvedArmorSheet } from '@/data/armorEffects';
import { resolveDefenderHandWeapon } from '@/data/combatantEquipment';
import {
  createCombatImpactPlayback,
  hasAreaCombatDamage,
  hasDirectCombatDamage,
} from '@/data/combatImpact';
import { createCombatAttackSoundPlayback, pauseCombatVoiceCuePlayers } from '@/data/combatSoundPlayback';
import { BUILT_IN_VEHICLE_WEAPONS } from '@/data/vehicleWeapons';
import { vehicleCombatActionPointOwner } from '@/data/vehiclePilots';
import {
  resolveVehiclePerformance,
  vehiclePerformanceSummary,
  vehicleTargetToHitPenalty,
  isVehicleSystemElectronic,
  vehicleUpgradeEffects,
  vehicleUpgradePlayNotes,
  vehicleCanAttemptPilotCheck,
  vehicleCanStartMoving,
  vehicleMovementBlockReason,
  vehicleNozBoosterBlockReason,
  vehicleRequiresImmediatePilotCheck,
  vehicleSystemLimitations,
  vehicleWeaponSlotsFromNames,
  resolveMountedVehicleWeaponChoices,
  resolveVehicleCrewAssignments,
  useVehicleNozBooster,
  PILOT_TERRAINS,
  vehiclePilotTerrainModifier,
} from '@/data/vehicles';
import {
  getCombatAttackSoundFamily,
  getCombatAttackSoundIntervalMs,
  getCombatAttackSoundShotCount,
  type CombatAttackSoundFamily,
} from '@/data/combatAttackSounds';
import {
  COMBAT_WEAPON_SOUND_TAIL_MS,
  getCombatCharacterSoundProfileId,
  getCombatWeaponSoundProfile,
  getCombatWeaponSoundPlaybackIntervalMs,
  getCombatWeaponSoundProfileId,
} from '@/data/combatSoundProfiles';
import {
  COMBAT_LEGACY_ATTACK_SOUND_ASSETS,
  getCombatWeaponSoundAsset,
  getCombatVoiceSoundAssets,
  type CombatAudioSource,
} from '@/data/combatSoundAssets';
import { COMBAT_WEAPON_SOUND_BASE_VOLUME } from '@/data/combatSoundProfiles';
import {
  getVehicleCombatSoundProfileId,
  getVehicleMovementSoundIds,
  isVehicleCombatPlaybackAllowed,
  isVehicleIdlePlaybackAllowed,
} from '@/data/vehicleCombatSoundProfiles';
import { getVehicleCombatSoundAssets } from '@/data/vehicleCombatSoundAssets';
import { getCharacterHpSoundEvents } from '@/data/combatVoiceProfiles';
import { type CombatFxEvent } from '@/data/combatFx';
import { projectileKindForWeapon } from '@/data/combatShotVisuals';
import { submitAreaAttackOnce } from '@/data/areaAttackSubmission';
import {
  getCombatOutcomeSoundKind,
  requestCombatOutcomeSound,
  type CombatOutcomeSoundPlayers,
} from '@/data/combatOutcomeSounds';
import {
  SPECIAL_UNARMED_ATTACKS,
  SpecialUnarmedGroup,
  evaluateEligibility,
  formatEffects as formatSpecialUnarmedEffects,
  formatRequirements as formatSpecialUnarmedRequirements,
  getSpecialUnarmedAttack,
} from '@/data/specialUnarmedAttacks';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  getBuiltInAreaDamageProfiles,
  createCustomAmmoAreaDamageProfiles,
  createCustomWeaponAreaDamageProfiles,
  buildAreaDamageZones,
  assignDirectHitToNearestZone,
  directHitHasValidZone,
  formatAreaResolution,
  missingAreaProfileRanges,
  areaVehicleSystemSelectionMissing,
  MINE_TRAP_PROFILES,
  type AreaAttack,
  type AreaAttackKind,
  type AreaDamageProfile,
  type AreaProfileRangeOverrides,
  type AreaResolution,
} from '@/data/areaEffects';
import { autoAssign as autoAssignBlastTargets } from '@/components/tactical/BlastPanel';
import { Character, Injury, Weapon, InitiativeEntry, DAMAGE_TYPE_LABELS, DAMAGE_TYPE_NAMES, NaturalProtection, EMPTY_NATURAL_PROTECTION, CustomToolDefensiveBuffs, DamageType, PositionType, SkillType, CustomToolProfile } from '@/context/types';
import { createVehicleInitiativeEntry } from '@/data/initiativeSync';
import { HEAL_FALLEN_AP_COST, HEAL_FALLEN_SKILLS, applyRobotRepairHealing, armorOnlyArmorClass, getHealFallenAPCost, getHealFallenSkillOptions, planTimedSkillAP, type CombatSkillResolutionMethod, type HealFallenSkill, type TimedCombatSkillAction } from '@/data/combatSkills';

function resolveCombatSheet(
  character: Character,
  allArmor: Parameters<typeof resolveArmorAwareSheet>[0]['allArmor'],
  includeTempAC = true,
  hardcoreRadiationRules = false,
  mutantGhoulRadiationRules = false,
  ghoulRadiationHealingOption: 1 | 2 | 3 | 4 = 1,
  customTools: readonly CustomToolProfile[] = [],
): ResolvedArmorSheet {
  const race = getCharacterRaceDefinition(character);
  const sheet = resolveArmorAwareSheet({
    special: character.special,
    skills: character.skills,
    taggedSkills: character.taggedSkills,
    traits: character.traits,
    perks: character.perks,
    conditions: character.conditions,
    addictions: character.addictions,
    effects: character.effects,
    raceBounds: race ? { min: race.specialMin, max: race.specialMax } : undefined,
    raceDefinition: race,
    nightPersonPeriod: character.nightPersonPeriod,
    racialNaturalArmorClass: race?.naturalACBonus,
    naturalArmorClass: character.naturalProtection?.armorClass,
    manualDerivedStats: character.manualDerivedStats,
    usesDerivedArmorClass: character.usesDerivedArmorClass,
    tempAC: includeTempAC ? character.tempAC : 0,
    radiationResistance: character.radiationResistance,
    gasResistance: character.gasResistance,
    wearingGasMask: character.wearingGasMask,
    poisonResistance: character.poisonResistance,
    electricityResistance: character.electricityResistance,
    carriedToolDefensiveBuffs: getCarriedToolDefensiveBuffs(character, customTools),
    accumulatedRadiation: character.accumulatedRadiation,
    hardcoreRadiationRules,
    raceId: character.race,
    mutantGhoulRadiationRules,
    ghoulRadiationHealingOption,
    equippedBodyArmorId: character.equippedBodyArmorId,
    equippedHelmetId: character.equippedHelmetId,
    armorConditionStates: character.armorConditionStates,
    allArmor,
  });
  // During a timed or underfunded combat skill, only the AC printed on worn
  // armor remains. This shared helper deliberately excludes AGI, perks, and
  // unused AP so defender attack math and combat cards consume the same value.
  return character.combatDefenseSuppressed
    ? { ...sheet, armorClass: armorOnlyArmorClass([sheet.bodyArmor?.acBonus ?? 0, sheet.helmet?.acBonus ?? 0]) }
    : sheet;
}

// ─── Dice helpers ─────────────────────────────────────────────────────────────
function rollD10() { return Math.floor(Math.random() * 10) + 1; }
function rollDie(sides: number) { return Math.floor(Math.random() * sides) + 1; }
function digitVal(face: number) { return face === 10 ? 0 : face; }
function percentileRoll(tens: number, units: number) { return digitVal(tens) * 10 + digitVal(units); }
function genId() { return Date.now().toString() + Math.random().toString(36).substr(2, 9); }

// ─── Modifier tables ──────────────────────────────────────────────────────────
const LIGHT_OPTIONS = TACTICAL_LIGHTING_CONDITIONS.map(({ label, penalty }) => ({
  label,
  value: penalty,
}));

interface TargetedOption {
  label: string;
  ranged: number;
  melee: number;
  key: string;
  bodyPart: BodyPart | null;
  aimLocation: AimedTargetKey | null;
  region: string;
}
const TARGETED_OPTIONS: TargetedOption[] = [
  { label: 'None', ranged: 0, melee: 0, key: 'none', bodyPart: null, aimLocation: null, region: 'torso' },
  ...AIMED_BODY_TARGETS.map(target => ({
    label: target.label,
    ranged: target.rangedPenalty,
    melee: target.meleePenalty,
    key: target.key,
    bodyPart: target.bodyPart,
    aimLocation: target.key,
    region: target.region,
  })),
];

const POSITION_OPTIONS = [
  { label: 'Standing', bonus: 0 },
  { label: 'Crouching', bonus: 10 },
  { label: 'Prone', bonus: 25 },
];

// Worst-case darkness light penalty (Total darkness) — used for a blind attacker.
const TOTAL_DARKNESS_PENALTY = 200;

const RANGED_SKILLS = new Set(['smallGuns', 'bigGuns', 'energyWeapons']);

const SPECIAL_UNARMED_GROUP_LABELS: Record<SpecialUnarmedGroup, string> = {
  primaryPunch: 'PRIMARY PUNCHES',
  secondaryPunch: 'SECONDARY PUNCHES',
  primaryKick: 'PRIMARY KICKS',
  secondaryKick: 'SECONDARY KICKS',
};

// Combined DT/DR from armor pieces + natural protection for a given damage type
function combinedProtectionFor(
  dmgType: DamageType,
  bodyArmor: { [k: string]: any } | null,
  helmet: { [k: string]: any } | null,
  natural: NaturalProtection | null | undefined,
  shield?: { [k: string]: number } | null,
  carriedToolDefensiveBuffs?: CustomToolDefensiveBuffs,
): { dt: number; dr: number } {
  const cap = dmgType.charAt(0).toUpperCase() + dmgType.slice(1);
  const dtField = `dt${cap}`;
  const drField = `dr${cap}`;
  const dt = ((bodyArmor?.[dtField] as number) ?? 0)
    + ((helmet?.[dtField] as number) ?? 0)
    + ((natural?.[dtField as keyof NaturalProtection] as number) ?? 0)
    + ((shield?.[dtField] as number) ?? 0);
  const dr = ((bodyArmor?.[drField] as number) ?? 0)
    + ((helmet?.[drField] as number) ?? 0)
    + ((natural?.[drField as keyof NaturalProtection] as number) ?? 0)
    + ((shield?.[drField] as number) ?? 0);
  return addCarriedToolProtectionBonuses({ dt, dr }, dmgType, carriedToolDefensiveBuffs);
}

// ─── Types ────────────────────────────────────────────────────────────────────
interface ShotResult {
  index: number; chanceToHit: number; penalty: number;
  roll: number | null; hit: boolean; margin: number;
  isCrit: boolean; isCritFail: boolean;
}
interface ShotDamage {
  shotIndex: number; baseRolls: number[]; baseDmg: number;
  combinedDT: number; combinedDR: number; finalDmg: number; critMultiplier: number;
  meleeDmgBonus: number; afterDT: number; bypassArmor: boolean; critNotes: string[];
  manualBaseDamage: number | null;
  physicalDmg: number;
  poisonResults: PoisonResistanceResult[];
  poisonStreamResults: PoisonStreamExposureResult[];
  protection: DamageProtectionBreakdown;
  componentBreakdown: string[];
  radiationExposure: number;
}

// ─── Perk Bonuses Computed ────────────────────────────────────────────────────
interface PerkBonus {
  toHit: number;
  damage: number;
  damageMultiplier: number;
  critChance: number;
  critDamageMult: number;
  allHitsAreCrits: boolean;
  ignoreDT: number;
  apDiscount: number;
  lightReduction: number; // Night Vision/Night Person: % of the light penalty removed (50 = halved)
  burstApDiscount: number; // Steady Arm: −1 AP on burst attacks
  strReqReduction: number; // Weapon Handling: weapon STR requirement −2
  notes: string[];
}

// Web-safe alert: RN's Alert.alert is a silent no-op on react-native-web.
// Compact ammo label for combat controls, e.g. "10mm JHP" from
// "10mm JHP (Jacketed Hollow Point)" — strips parentheticals, caps length.
function shortAmmoName(name: string): string {
  const stripped = name.replace(/\s*\(.*?\)\s*/g, ' ').trim();
  return stripped.length > 18 ? stripped.slice(0, 17) + '…' : stripped;
}

// One-line summary of what an active effect changes (for combat cards).
function describeEffectMods(e: {
  statMods?: Partial<Record<string, number>>; acMod?: number; drMod?: number;
  apMod?: number; sequenceMod?: number; radResistMod?: number;
  poisonResistMod?: number; healingRateMod?: number;
}): string {
  const bits: string[] = [];
  for (const [k, v] of Object.entries(e.statMods ?? {})) {
    if (v) bits.push(`${k.slice(0, 3).toUpperCase()} ${v > 0 ? '+' : ''}${v}`);
  }
  if (e.acMod) bits.push(`AC ${e.acMod > 0 ? '+' : ''}${e.acMod}`);
  if (e.drMod) bits.push(`DR ${e.drMod > 0 ? '+' : ''}${e.drMod}%`);
  if (e.apMod) bits.push(`AP ${e.apMod > 0 ? '+' : ''}${e.apMod}`);
  if (e.sequenceMod) bits.push(`SEQ ${e.sequenceMod > 0 ? '+' : ''}${e.sequenceMod}`);
  if (e.radResistMod) bits.push(`RAD RES ${e.radResistMod > 0 ? '+' : ''}${e.radResistMod}%`);
  if (e.poisonResistMod) bits.push(`POISON RES ${e.poisonResistMod > 0 ? '+' : ''}${e.poisonResistMod}%`);
  if (e.healingRateMod) bits.push(`HEAL RATE ${e.healingRateMod > 0 ? '+' : ''}${e.healingRateMod}`);
  return bits.join(', ');
}

function describeCombatConditionStatMods(condition: ConditionDefinition): string {
  return Object.entries(condition.statMods)
    .filter(([, value]) => value !== undefined && value !== 0)
    .map(([stat, value]) => `${stat.slice(0, 3).toUpperCase()} ${value! > 0 ? '+' : ''}${value}`)
    .join(', ');
}

function notify(title: string, message?: string) {
  if (Platform.OS === 'web') void pipBoyDialog.alert(translateText(title, getActiveLocale()), message ? translateText(message, getActiveLocale()) : undefined);
  else Alert.alert(title, message);
}

type CombatSkillKey = HealFallenSkill;
function perkRankForWeapon(char: Character | null, perkId: string, weapon: Weapon | null): number {
  const owned = char?.perks?.find(entry => entry.perkId === perkId);
  if (!owned) return 0;
  const perk = getPerkById(perkId);
  if (!perk) return 0;
  if (perk.weaponTags?.length && !weaponMatchesTags(weapon, perk.weaponTags)) return 0;
  return owned.rank;
}

function computePerkBonuses(char: Character | null, weapon: Weapon | null, isRanged: boolean, target: Character | null = null): PerkBonus {
  const result: PerkBonus = {
    toHit: 0, damage: 0, damageMultiplier: 1, critChance: 0, critDamageMult: 1.0,
    allHitsAreCrits: false, ignoreDT: 0, apDiscount: 0, lightReduction: 0, burstApDiscount: 0,
    strReqReduction: 0, notes: [],
  };
  if (!char || !char.perks) return result;
  const livingTarget = !!target && !target.vehicle && target.race !== 'robot';
  const perkRanged = weapon ? weaponMatchesTags(weapon, ['ranged']) : isRanged;
  const perkMelee = weapon
    ? weaponMatchesTags(weapon, ['melee-weapons', 'unarmed', 'natural-attack'])
    : !isRanged;

  for (const cp of char.perks) {
    const perk = getPerkById(cp.perkId);
    if (!perk || !perk.combatEffect) continue;
    if (perk.weaponTags?.length && !weaponMatchesTags(weapon, perk.weaponTags)) continue;
    const fx = perk.combatEffect;
    const rank = cp.rank;

    if (fx.toHitBonus) { result.toHit += fx.toHitBonus * rank; result.notes.push(`${perk.name}: +${fx.toHitBonus * rank}% to-hit`); }
    if (perkRanged) {
      if (fx.rangedToHitBonus) { result.toHit += fx.rangedToHitBonus * rank; result.notes.push(`${perk.name}: +${fx.rangedToHitBonus * rank}% ranged to-hit`); }
      if (weaponMatchesTags(weapon, ['small-guns']) && fx.smallGunsToHitBonus) { result.toHit += fx.smallGunsToHitBonus * rank; result.notes.push(`${perk.name}: +${fx.smallGunsToHitBonus * rank}% Small Guns`); }
      if (fx.rangedDamageBonus) { result.damage += fx.rangedDamageBonus * rank; result.notes.push(`${perk.name}: +${fx.rangedDamageBonus * rank} ranged dmg`); }
    } else if (perkMelee) {
      if (fx.meleeToHitBonus) { result.toHit += fx.meleeToHitBonus * rank; result.notes.push(`${perk.name}: +${fx.meleeToHitBonus * rank}% melee to-hit`); }
      // Bonus HtH Damage raises the Melee Damage (MD) stat itself — it is
      // counted inside the MD term of the damage sum, NOT here (would double).
      if (fx.meleeDamageBonus && perk.id !== 'bonus_hth_damage' && perk.id !== 'deathclaw_rampage') { result.damage += fx.meleeDamageBonus * rank; result.notes.push(`${perk.name}: +${fx.meleeDamageBonus * rank} melee dmg`); }
      if (fx.allHitsAreCrits) { result.allHitsAreCrits = true; result.notes.push(`${perk.name}: all hits are crits`); }
    }
    // Penetrator etc.: DT ignore applies to the attack regardless of ranged/melee
    // (Penetrator is a RANGED perk — previously this was melee-only and dead).
    if (fx.ignoreDT) { result.ignoreDT += fx.ignoreDT * rank; result.notes.push(`${perk.name}: ignore ${fx.ignoreDT * rank} DT`); }
    if (fx.weaponStrReqReduction) { result.strReqReduction += fx.weaponStrReqReduction * rank; result.notes.push(`${perk.name}: weapon STR req −${fx.weaponStrReqReduction * rank}`); }
    // Pyromaniac / Demolition Expert: extra damage with fire / explosion weapons.
    if (fx.fireWeaponDamageBonus && weaponMatchesTags(weapon, ['fire-weapon'])) { result.damage += fx.fireWeaponDamageBonus * rank; result.notes.push(`${perk.name}: +${fx.fireWeaponDamageBonus * rank} fire dmg`); }
    if (fx.explosionDamageBonus && weapon?.damageType === 'explosion') { result.damage += fx.explosionDamageBonus * rank; result.notes.push(`${perk.name}: +${fx.explosionDamageBonus * rank} explosion dmg`); }
    // Adrenaline Rush: +STR while below half HP → +melee damage (STR-derived).
    const belowHpThreshold = perk.hpBelowPercent !== undefined
      && char.maxHp > 0
      && char.currentHp < char.maxHp * perk.hpBelowPercent / 100;
    if (fx.adrenalineRushActive && belowHpThreshold && perkMelee) {
      result.damage += fx.adrenalineStrBonus ?? 1;
      result.notes.push(`${perk.name}: +${fx.adrenalineStrBonus ?? 1} melee dmg (HP < 50%)`);
    }
    if (fx.damageBonus && (perk.id !== 'living_anatomy' || livingTarget)) {
      result.damage += fx.damageBonus * rank;
      result.notes.push(`${perk.name}: +${fx.damageBonus * rank}${perk.id === 'living_anatomy' ? ' damage vs living targets' : ' all dmg'}`);
    }
    if (perk.id === 'deathclaw_rampage'
      && char.race === 'deathclaw'
      && belowHpThreshold
      && perkMelee
      && weaponMatchesTags(weapon, ['claw'])) {
      result.damageMultiplier *= 1.5;
      result.notes.push('Deathclaw Rampage: claw damage ×1.5 (HP < 50%)');
    }
    if (fx.critChanceBonus) { result.critChance += fx.critChanceBonus * rank; }
    if (fx.critDamageMultiplier) { result.critDamageMult = Math.max(result.critDamageMult, fx.critDamageMultiplier); }
    if (fx.attackAPDiscount) result.apDiscount += fx.attackAPDiscount * rank;
    if (perk.id === 'night_vision' && fx.combatNote) { result.lightReduction = 50; result.notes.push(`${perk.name}: dark-condition penalties halved`); }
    if (perk.id === 'night_person' && fx.combatNote) { result.lightReduction = Math.max(result.lightReduction, 50); result.notes.push(`${perk.name}: light penalties halved`); }
    if (perk.id === 'steady_arm' && fx.combatNote) { result.burstApDiscount += 1; result.notes.push(`${perk.name}: burst attacks −1 AP`); }
  }
  return result;
}

function tightNutsAdjustedDR(
  totalDamageResistance: number,
  damageType: DamageType,
  defender: Character | null,
  natural: NaturalProtection | null | undefined,
): number {
  const key = `dr${damageType.charAt(0).toUpperCase()}${damageType.slice(1)}` as keyof NaturalProtection;
  return applyTightNutsDamageResistance(
    totalDamageResistance,
    Number(natural?.[key] ?? 0),
    defender?.race ?? '',
    defender?.traits,
  );
}

// ─── Generic option picker modal (weapons / chems / ammo) ────────────────────
function OptionPickerModal({ visible, title, subtitle, options, tabs, activeTab, centerText = false, onTabChange, onSelect, onClose }: {
  visible: boolean; title: string; subtitle?: string;
  tabs?: { key: string; label: string }[];
  activeTab?: string;
  centerText?: boolean;
  onTabChange?: (key: string) => void;
  options: {
    key: string;
    label: string;
    sublabel?: string;
    disabled?: boolean;
    muted?: boolean;
    note?: string;
    section?: string;
  }[];
  onSelect: (key: string) => void; onClose: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const desktopWeb = Platform.OS === 'web' && windowWidth >= 900;
  if (!visible) return null;
  return (
    <Modal visible transparent animationType="slide" presentationStyle="overFullScreen" onRequestClose={onClose}>
      <View testID="combat-option-picker-overlay" style={{ flex: 1, backgroundColor: '#000a', justifyContent: desktopWeb ? 'center' : 'flex-end', alignItems: 'center', padding: desktopWeb ? 24 : 0 }}>
        <View testID="combat-option-picker" style={{ width: '100%', maxWidth: desktopWeb ? 620 : undefined, backgroundColor: colors.background, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderRadius: desktopWeb ? 16 : 0, maxHeight: '80%', paddingBottom: Math.max(insets.bottom, 12) }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flex: 1 }}>
              <Text testID="combat-option-picker-title" style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2, textAlign: centerText ? 'center' : undefined }}>{title}</Text>
              {!!subtitle && <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2, textAlign: centerText ? 'center' : undefined }}>{subtitle}</Text>}
            </View>
            <TouchableOpacity onPress={onClose} style={{ padding: 6 }}>
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>
          {tabs?.length ? (
            <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 10 }}>
              {tabs.map(tab => {
                const selected = tab.key === activeTab;
                return (
                  <TouchableOpacity
                    testID={`combat-option-picker-tab-${tab.key}`}
                    key={tab.key}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => onTabChange?.(tab.key)}
                    style={{
                      flex: 1,
                      alignItems: 'center',
                      paddingVertical: 10,
                      borderRadius: colors.radius,
                      borderWidth: 1,
                      borderColor: selected ? colors.primary : colors.border,
                      backgroundColor: selected ? colors.secondary : colors.card,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: selected ? colors.primary : colors.mutedForeground, letterSpacing: 1 }}>
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
          <ScrollView contentContainerStyle={{ padding: 12, gap: 8 }}>
            {options.length === 0 && (
              <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center', paddingVertical: 20 }}>Nothing available.</Text>
            )}
            {options.map((opt, index) => (
              <React.Fragment key={opt.key}>
                {!!opt.section && (index === 0 || options[index - 1]?.section !== opt.section) && (
                  <Text style={{ marginTop: index === 0 ? 0 : 8, fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.5 }}>
                    {opt.section}
                  </Text>
                )}
                <TouchableOpacity
                  disabled={opt.disabled}
                  testID={`combat-option-picker-option-${opt.key}`}
                  onPress={() => onSelect(opt.key)}
                  style={{
                    padding: 12,
                    borderRadius: colors.radius,
                    borderWidth: 1,
                    borderColor: opt.disabled || opt.muted ? colors.border : colors.primary + '66',
                    backgroundColor: colors.card,
                    opacity: opt.disabled || opt.muted ? 0.48 : 1,
                    gap: 2,
                  }}
                >
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{opt.label}</Text>
                  {!!opt.sublabel && <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{opt.sublabel}</Text>}
                  {!!opt.note && <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.destructive }}>{opt.note}</Text>}
                </TouchableOpacity>
              </React.Fragment>
            ))}
          </ScrollView>
          <TouchableOpacity testID="combat-option-picker-cancel" onPress={onClose} style={{ marginHorizontal: 12, marginTop: 4, paddingVertical: 12, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>CANCEL — NO AP SPENT</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Animated Die Face ────────────────────────────────────────────────────────
function DieFace({ face, rolling, label, highlight, hit }: {
  face: number | null; rolling: boolean; label: string; highlight?: boolean; hit?: boolean;
}) {
  const colors = useColors();
  const scale = useSharedValue(1);
  useEffect(() => {
    if (rolling) {
      scale.value = withSequence(
        withTiming(1.18, { duration: 80 }), withTiming(0.88, { duration: 80 }),
        withTiming(1.1, { duration: 60 }), withTiming(1, { duration: 60 }),
      );
    }
  }, [face, rolling]);
  const animStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const displayVal = face !== null ? digitVal(face) : null;
  const faceColor = hit === true ? '#4a8c3f' : hit === false ? colors.destructive : (highlight && face !== null ? colors.primary : colors.border);

  return (
    <Animated.View style={animStyle}>
      <View style={{ width: 56, height: 56, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: highlight && face !== null ? `${colors.primary}22` : colors.secondary, borderColor: rolling ? colors.primary : faceColor }}>
        <Text style={{ fontSize: 26, fontFamily: 'Inter_700Bold', color: face !== null ? (hit === true ? '#4a8c3f' : hit === false ? colors.destructive : colors.primary) : colors.mutedForeground, lineHeight: 30 }}>
          {displayVal !== null ? String(displayVal) : '?'}
        </Text>
        <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: -2 }}>{label}</Text>
      </View>
    </Animated.View>
  );
}

// ─── Stepper ─────────────────────────────────────────────────────────────────
function Stepper({ value, step = 1, min = -999, max = 999, onChange, formatValue }: {
  value: number; step?: number; min?: number; max?: number;
  onChange: (v: number) => void; formatValue?: (v: number) => string;
}) {
  const colors = useColors();
  const fmt = formatValue ?? (v => v >= 0 ? `+${v}` : `${v}`);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <TouchableOpacity style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => onChange(Math.max(min, value - step))}>
        <Feather name="minus" size={14} color={colors.foreground} />
      </TouchableOpacity>
      <Text style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: value === 0 ? colors.mutedForeground : value > 0 ? '#4a8c3f' : colors.destructive, minWidth: 44, textAlign: 'center' }}>{fmt(value)}</Text>
      <TouchableOpacity style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => onChange(Math.min(max, value + step))}>
        <Feather name="plus" size={14} color={colors.foreground} />
      </TouchableOpacity>
    </View>
  );
}

// ─── Chance-to-Hit Badge ──────────────────────────────────────────────────────
function ChanceToHitBadge({ value, label, testID }: { value: number; label?: string; testID?: string }) {
  const colors = useColors();
  const color = value >= 60 ? '#4a8c3f' : value >= 35 ? colors.primary : colors.destructive;
  return (
    <View style={{ alignItems: 'center', flex: 1 }}>
      {label && <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginBottom: 4 }}>{label}</Text>}
      <View style={{ borderWidth: 2, borderColor: color, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 6, alignItems: 'center', minWidth: 80 }}>
        <Text testID={testID} style={{ fontSize: 36, fontFamily: 'Inter_700Bold', color, lineHeight: 42 }}>{value}</Text>
        <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color, letterSpacing: 1 }}>%</Text>
      </View>
      <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 4, fontStyle: 'italic' }}>roll ≤ this</Text>
    </View>
  );
}

// ─── Formula Line ─────────────────────────────────────────────────────────────
function FormulaLine({ label, value, color }: { label: string; value: string; color?: string }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 2 }}>
      <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{label}</Text>
      <Text style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: color ?? colors.foreground }}>{value}</Text>
    </View>
  );
}

function ProtectionBreakdownLines({
  protection,
  ammoName,
}: {
  protection: DamageProtectionBreakdown;
  ammoName?: string;
}) {
  const colors = useColors();
  const ammoProtectionLine = describeAmmoProtectionModifier(protection, ammoName);
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
        Base protection: DT {protection.baseDT} · DR {protection.baseDR}%
      </Text>
      {ammoProtectionLine && (
        <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>
          {ammoProtectionLine}
        </Text>
      )}
      {protection.ignoredDT > 0 && !protection.ammoIgnoresDT && !protection.bypassesArmor && (
        <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.primary }}>
          Attack effects: −{protection.ignoredDT} DT
        </Text>
      )}
      {protection.defenderDRModifier !== 0 && !protection.bypassesArmor && (
        <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: protection.defenderDRModifier > 0 ? '#4a8c3f' : colors.destructive }}>
          Defender perks/effects: DR {protection.defenderDRModifier > 0 ? '+' : ''}{protection.defenderDRModifier}%
        </Text>
      )}
      {protection.bypassesArmor && (
        <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>
          Critical effect: all DT/DR bypassed
        </Text>
      )}
      <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>
        Effective protection: DT {protection.effectiveDT} · DR {protection.effectiveDR}%
      </Text>
    </View>
  );
}

// ─── Character Picker Modal ───────────────────────────────────────────────────
function CharacterPickerModal({ visible, onClose, onSelect, title, characters, allWeapons, allArmor, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, clearRole, onClear, inline = false }: {
  visible: boolean; onClose: () => void; onSelect: (id: string) => void;
  title: string; characters: Character[]; allWeapons: Weapon[]; allArmor: Parameters<typeof resolveArmorAwareSheet>[0]['allArmor'];
  hardcoreRadiationRules: boolean;
  mutantGhoulRadiationRules: boolean;
  ghoulRadiationHealingOption: 1 | 2 | 3 | 4;
  inline?: boolean;
  clearRole?: 'Attacker' | 'Defender'; onClear?: () => void;
}) {
  const colors = useColors();
  const pickerPanel = (
    <View style={{
      height: inline ? '100%' : undefined,
      maxHeight: inline ? '100%' : '80%',
      backgroundColor: colors.card,
      borderTopLeftRadius: inline ? colors.radius : 16,
      borderTopRightRadius: inline ? colors.radius : 16,
      borderRadius: inline ? colors.radius : undefined,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
        <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>{title}</Text>
        <TouchableOpacity testID="combat-character-picker-close" accessibilityRole="button" accessibilityLabel="Close character picker" onPress={onClose}><Feather name="x" size={22} color={colors.mutedForeground} /></TouchableOpacity>
      </View>
      {onClear && clearRole && (
        <TouchableOpacity
          testID={`combat-character-picker-clear-${clearRole.toLowerCase()}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}
          onPress={() => { onClear(); onClose(); }}
        >
          <Feather name="x-circle" size={18} color={colors.destructive} />
          <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 1 }}>
            <Text>CLEAR</Text><Text> · </Text><Text style={{ textTransform: 'uppercase' }}>{clearRole}</Text>
          </Text>
        </TouchableOpacity>
      )}
      {characters.length === 0 ? (
        <View style={{ padding: 40, alignItems: 'center', gap: 12 }}>
          <Feather name="users" size={40} color={colors.mutedForeground} />
          <Text style={{ fontSize: 14, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center' }}>No characters yet. Add them in the Characters tab.</Text>
        </View>
      ) : (
        <FlatList data={characters} keyExtractor={c => c.id} renderItem={({ item: c }) => {
          const weapon = allWeapons.find(w => w.id === c.equippedWeaponId);
          const ammoState = c.weaponAmmoStates?.find(a => a.weaponId === c.equippedWeaponId);
          const sheet = resolveCombatSheet(
            c, allArmor, true, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption,
          );
          return (
            <TouchableOpacity testID={`combat-character-picker-option-${c.id}`} style={{ flexDirection: 'row', alignItems: 'center', padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border }} onPress={() => { onSelect(c.id); onClose(); }}>
              <CharacterAvatar portrait={c.portrait} name={c.name} size={40} dead={!c.vehicle && c.currentHp <= 0} />
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={{ fontSize: 15, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{c.name}</Text>
                <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2 }}>
                  {c.vehicle
                    ? `VEHICLE · AC ${c.vehicle.armorClass} · Structure ${c.currentHp}/${c.maxHp} HP${c.vehicle.mountedWeapons.length ? ` · ${c.vehicle.mountedWeapons.join(', ')}` : ''}`
                    : `AC ${sheet.armorClass} · HP ${c.currentHp}/${c.maxHp} · AP ${c.currentAP ?? sheet.maxAP}/${sheet.maxAP}${weapon ? ` · ${weapon.name}` : ''}${weapon && weapon.magazineSize > 0 ? ` [${ammoState?.currentAmmo ?? weapon.magazineSize}/${weapon.magazineSize}]` : ''}`}
                </Text>
              </View>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: c.type === 'pc' ? colors.primary : colors.destructive }}>{c.vehicle ? 'VEHICLE' : c.type.toUpperCase()}</Text>
            </TouchableOpacity>
          );
        }} />
      )}
    </View>
  );

  if (inline) {
    return visible ? (
      <View
        testID="combat-visualizer-aim-defender-picker"
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          zIndex: 100,
          elevation: 100,
          justifyContent: 'center',
          padding: 8,
          backgroundColor: 'rgba(0,0,0,0.78)',
        }}
      >
        {pickerPanel}
      </View>
    ) : null;
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.8)' }}>
        {pickerPanel}
      </View>
    </Modal>
  );
}

function LightPickerModal({ visible, value, onChange, onClose }: {
  visible: boolean; value: number; onChange: (v: number) => void; onClose: () => void;
}) {
  const colors = useColors();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.8)' }}>
        <View style={{ maxHeight: '75%', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>LIGHT CONDITIONS</Text>
            <TouchableOpacity onPress={onClose}><Feather name="x" size={22} color={colors.mutedForeground} /></TouchableOpacity>
          </View>
          <FlatList data={LIGHT_OPTIONS} keyExtractor={o => String(o.value)}
            renderItem={({ item }) => (
              <TouchableOpacity style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: value === item.value ? colors.primary + '22' : 'transparent' }} onPress={() => { onChange(item.value); onClose(); }}>
                <Text style={{ fontSize: 14, fontFamily: value === item.value ? 'Inter_600SemiBold' : 'Inter_400Regular', color: value === item.value ? colors.primary : colors.foreground, flex: 1 }}>{item.label}</Text>
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: item.value === 0 ? '#4a8c3f' : colors.destructive, marginLeft: 8 }}>{item.value === 0 ? '0%' : `−${item.value}%`}</Text>
              </TouchableOpacity>
            )}
          />
        </View>
      </View>
    </Modal>
  );
}

// ─── Knockdown Result Card ────────────────────────────────────────────────────
function KnockdownCard({ damage, defenderStr, defenderEnd, onProne }: {
  damage: number; defenderStr: number; defenderEnd: number; onProne: () => void;
}) {
  const colors = useColors();
  const threshold = defenderStr * 2;
  const triggered = damage >= threshold;
  const resistChance = Math.min(95, defenderEnd * 5);
  const [rollResult, setRollResult] = useState<number | null>(null);
  const resisted = rollResult !== null ? rollResult <= resistChance : null;

  return (
    <View style={{ backgroundColor: triggered ? '#f59e0b22' : colors.secondary, borderRadius: colors.radius, padding: 12, borderWidth: 1, borderColor: triggered ? '#f59e0b66' : colors.border, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Feather name="chevrons-down" size={16} color={triggered ? '#f59e0b' : colors.mutedForeground} />
        <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: triggered ? '#f59e0b' : colors.mutedForeground, letterSpacing: 1 }}>
          KNOCKDOWN CHECK {triggered ? '— TRIGGERED' : `— NOT triggered (need ${threshold} dmg, got ${damage})`}
        </Text>
      </View>
      {triggered && (
        <>
          <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
            Damage {damage} ≥ STR×2 ({threshold}). Defender must roll END check.
            Resist chance: {resistChance}% (END {defenderEnd} × 5)
          </Text>
          <TouchableOpacity
            style={{ paddingVertical: 8, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: '#f59e0b', flexDirection: 'row', justifyContent: 'center', gap: 6 }}
            onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setRollResult(Math.floor(Math.random() * 100) + 1); }}
          >
            <Feather name="refresh-cw" size={14} color="#f59e0b" />
            <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: '#f59e0b' }}>ROLL END CHECK (d100)</Text>
          </TouchableOpacity>
          {rollResult !== null && (
            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
                Roll: <Text style={{ fontFamily: 'Inter_700Bold', color: resisted ? '#4a8c3f' : colors.destructive }}>{rollResult}</Text>
                {' vs '}{resistChance}% → {resisted ? 'RESISTED (stays standing)' : 'KNOCKED DOWN — set to PRONE'}
              </Text>
              {!resisted && (
                <TouchableOpacity style={{ paddingVertical: 8, alignItems: 'center', borderRadius: colors.radius, backgroundColor: '#f59e0b', flexDirection: 'row', justifyContent: 'center', gap: 6 }} onPress={onProne}>
                  <Feather name="chevrons-down" size={14} color="#000" />
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: '#000', letterSpacing: 1 }}>SET PRONE</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </>
      )}
    </View>
  );
}

// ─── Critical Hit Modal (non-aimed) ──────────────────────────────────────────
function CriticalHitModal({ visible, onClose, rolledEntry, onRoll, onSelect, betterCriticals, vehicleTarget }: {
  visible: boolean; onClose: () => void; rolledEntry: CritTableEntry | null;
  onRoll: () => void; onSelect: (entry: CritTableEntry) => void; betterCriticals: boolean; vehicleTarget: boolean;
}) {
  const colors = useColors();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.85)', padding: 16 }}>
        <View style={{ maxHeight: '86%', backgroundColor: colors.card, borderRadius: 16, borderWidth: 2, borderColor: colors.primary, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Feather name="zap" size={20} color={colors.primary} />
              <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 2 }}>CRITICAL HIT!</Text>
            </View>
            <TouchableOpacity testID="combat-critical-hit-close" accessibilityRole="button" accessibilityLabel="Close critical hit table" onPress={onClose}><Feather name="x" size={22} color={colors.mutedForeground} /></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 14, gap: 6 }}>
            <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2, marginBottom: 4 }}>CRITICAL HITS</Text>
            {betterCriticals && (
              <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: '#4a8c3f', marginBottom: 4 }}>Better Criticals: non-fatal crits deal ×1.5 damage.</Text>
            )}
            {vehicleTarget && (
              <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.primary, marginBottom: 4 }}>
                Vehicle criticals target the selected system. Character-only injuries are skipped; Instant Death destroys that system.
              </Text>
            )}
            <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginBottom: 2 }}>
              {rolledEntry ? 'Result applied — resolves once per critical.' : 'Rolled the dice at the table? Tap a row to apply that result manually.'}
            </Text>
            {CRITICAL_HIT_TABLE.map(entry => {
              const active = rolledEntry?.roll === entry.roll;
              return (
                <TouchableOpacity key={entry.roll} testID={`combat-critical-hit-entry-${entry.roll}`} disabled={!!rolledEntry} onPress={() => onSelect(entry)} style={{ flexDirection: 'row', gap: 10, padding: 8, borderRadius: 6, opacity: rolledEntry && !active ? 0.5 : 1, backgroundColor: active ? colors.primary + '33' : colors.secondary, borderWidth: 1, borderColor: active ? colors.primary : colors.border }}>
                  <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: active ? colors.primary : colors.mutedForeground, minWidth: 22, textAlign: 'center' }}>{entry.roll}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: active ? colors.primary : colors.foreground }}>{entry.title}</Text>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{entry.description}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <View style={{ padding: 14, borderTopWidth: 1, borderTopColor: colors.border, gap: 8 }}>
            <TouchableOpacity disabled={!!rolledEntry} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: colors.radius, backgroundColor: rolledEntry ? colors.secondary : colors.primary }} onPress={onRoll}>
              <Feather name="refresh-cw" size={16} color={rolledEntry ? colors.mutedForeground : colors.primaryForeground} />
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: rolledEntry ? colors.mutedForeground : colors.primaryForeground }}>ROLL 1d10</Text>
            </TouchableOpacity>
            {rolledEntry && (
              <View style={{ padding: 10, borderRadius: colors.radius, backgroundColor: colors.primary + '22', borderWidth: 1, borderColor: colors.primary }}>
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>Rolled {rolledEntry.roll}: {rolledEntry.title} — APPLIED</Text>
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─── Critical Failure Modal ──────────────────────────────────────────────────
function CriticalFailureModal({ visible, onClose, rolledEntry, appliedNotes, onRoll, onSelect }: {
  visible: boolean; onClose: () => void; rolledEntry: CritFailTableEntry | null;
  appliedNotes: string[]; onRoll: () => void; onSelect: (entry: CritFailTableEntry) => void;
}) {
  const colors = useColors();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.85)', padding: 16 }}>
        <View style={{ maxHeight: '86%', backgroundColor: colors.card, borderRadius: 16, borderWidth: 2, borderColor: colors.destructive, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: 18 }}>💀</Text>
              <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 2 }}>CRITICAL FAILURE!</Text>
            </View>
            <TouchableOpacity onPress={onClose}><Feather name="x" size={22} color={colors.mutedForeground} /></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: 14, gap: 6 }}>
            <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2, marginBottom: 4 }}>CRITICAL FAILURES</Text>
            <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginBottom: 2 }}>
              {rolledEntry ? 'Result applied — resolves once per critical failure.' : 'Rolled the dice at the table? Tap a row to apply that result manually.'}
            </Text>
            {CRITICAL_FAILURE_TABLE.map(entry => {
              const active = rolledEntry?.roll === entry.roll;
              return (
                <TouchableOpacity key={entry.roll} disabled={!!rolledEntry} onPress={() => onSelect(entry)} style={{ flexDirection: 'row', gap: 10, padding: 8, borderRadius: 6, opacity: rolledEntry && !active ? 0.5 : 1, backgroundColor: active ? colors.destructive + '33' : colors.secondary, borderWidth: 1, borderColor: active ? colors.destructive : colors.border }}>
                  <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: active ? colors.destructive : colors.mutedForeground, minWidth: 22, textAlign: 'center' }}>{entry.roll}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: active ? colors.destructive : colors.foreground }}>{entry.title}</Text>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{entry.description}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <View style={{ padding: 14, borderTopWidth: 1, borderTopColor: colors.border, gap: 8 }}>
            <TouchableOpacity disabled={!!rolledEntry} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: colors.radius, backgroundColor: rolledEntry ? colors.secondary : colors.destructive }} onPress={onRoll}>
              <Feather name="refresh-cw" size={16} color={rolledEntry ? colors.mutedForeground : '#fff'} />
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: rolledEntry ? colors.mutedForeground : '#fff' }}>ROLL 1d10</Text>
            </TouchableOpacity>
            {rolledEntry && (
              <View style={{ padding: 10, borderRadius: colors.radius, backgroundColor: colors.destructive + '22', borderWidth: 1, borderColor: colors.destructive, gap: 2 }}>
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.destructive }}>[{rolledEntry.roll}] {rolledEntry.title} — APPLIED</Text>
                {appliedNotes.map((n, i) => <Text key={i} style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>• {n}</Text>)}
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

function CriticalHitOverlay({ onConfirmResults, rolledEntry, onRoll, onSelect, betterCriticals, vehicleTarget }: {
  onConfirmResults: () => void; rolledEntry: CritTableEntry | null;
  onRoll: () => void; onSelect: (entry: CritTableEntry) => void; betterCriticals: boolean; vehicleTarget: boolean;
}) {
  const colors = useColors();
  return (
    <View testID="combat-visualizer-critical-hit-table" style={{ flex: 1, padding: 6, backgroundColor: colors.background }}>
      <View style={{ flex: 1, backgroundColor: colors.card, overflow: 'hidden' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Feather name="zap" size={18} color={colors.primary} />
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>CRITICAL HIT!</Text>
          </View>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 8, gap: 5 }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.5 }}>CRITICAL HITS</Text>
          {betterCriticals ? <Text style={{ fontSize: 10, color: '#4a8c3f' }}>Better Criticals: non-fatal crits deal ×1.5 damage.</Text> : null}
          {vehicleTarget ? <Text style={{ fontSize: 10, color: colors.primary }}>Vehicle criticals affect the selected system.</Text> : null}
          <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
            {rolledEntry ? 'Result applied. Confirm results to continue.' : 'Tap a row to apply its result, or roll 1d10.'}
          </Text>
          {CRITICAL_HIT_TABLE.map(entry => {
            const active = rolledEntry?.roll === entry.roll;
            return (
              <TouchableOpacity key={entry.roll} testID={`combat-visualizer-critical-hit-entry-${entry.roll}`} accessibilityState={{ selected: active }} disabled={!!rolledEntry} onPress={() => onSelect(entry)} style={{ flexDirection: 'row', gap: 8, padding: 7, borderRadius: 6, opacity: rolledEntry && !active ? 0.5 : 1, backgroundColor: active ? colors.primary + '33' : colors.secondary, borderWidth: 1, borderColor: active ? colors.primary : colors.border }}>
                <Text style={{ minWidth: 20, textAlign: 'center', fontFamily: 'Inter_700Bold', color: active ? colors.primary : colors.mutedForeground }}>{entry.roll}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: active ? colors.primary : colors.foreground }}>{entry.title}</Text>
                  <Text style={{ fontSize: 10, color: colors.mutedForeground }}>{entry.description}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <View style={{ padding: 8, borderTopWidth: 1, borderTopColor: colors.border, gap: 6 }}>
          <TouchableOpacity disabled={!!rolledEntry} onPress={onRoll} style={{ alignItems: 'center', paddingVertical: 9, borderRadius: colors.radius, backgroundColor: rolledEntry ? colors.secondary : colors.primary }}>
            <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: rolledEntry ? colors.mutedForeground : colors.primaryForeground }}>ROLL 1d10</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="combat-visualizer-critical-hit-confirm-results"
            accessibilityRole="button"
            accessibilityState={{ disabled: !rolledEntry }}
            disabled={!rolledEntry}
            onPress={onConfirmResults}
            style={{ alignItems: 'center', paddingVertical: 10, borderRadius: colors.radius, backgroundColor: rolledEntry ? colors.primary : colors.secondary }}
          >
            <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 0.6, color: rolledEntry ? colors.primaryForeground : colors.mutedForeground }}>
              CONFIRM RESULTS
            </Text>
          </TouchableOpacity>
          {rolledEntry ? <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary }}>Rolled {rolledEntry.roll}: {rolledEntry.title} — APPLIED</Text> : null}
        </View>
      </View>
    </View>
  );
}

function CriticalFailureOverlay({ onConfirmResults, rolledEntry, appliedNotes, onRoll, onSelect }: {
  onConfirmResults: () => void; rolledEntry: CritFailTableEntry | null;
  appliedNotes: string[]; onRoll: () => void; onSelect: (entry: CritFailTableEntry) => void;
}) {
  const colors = useColors();
  return (
    <View testID="combat-visualizer-critical-failure-table" style={{ flex: 1, padding: 6, backgroundColor: colors.background }}>
      <View style={{ flex: 1, backgroundColor: colors.card, overflow: 'hidden' }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Text style={{ fontSize: 17 }}>💀</Text>
            <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 1 }}>CRITICAL FAILURE!</Text>
          </View>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 8, gap: 5 }} keyboardShouldPersistTaps="handled">
          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.5 }}>CRITICAL FAILURES</Text>
          <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
            {rolledEntry ? 'Result applied. Confirm results to continue.' : 'Tap a row to apply its result, or roll 1d10.'}
          </Text>
          {CRITICAL_FAILURE_TABLE.map(entry => {
            const active = rolledEntry?.roll === entry.roll;
            return (
              <TouchableOpacity key={entry.roll} testID={`combat-visualizer-critical-failure-entry-${entry.roll}`} accessibilityState={{ selected: active }} disabled={!!rolledEntry} onPress={() => onSelect(entry)} style={{ flexDirection: 'row', gap: 8, padding: 7, borderRadius: 6, opacity: rolledEntry && !active ? 0.5 : 1, backgroundColor: active ? colors.destructive + '33' : colors.secondary, borderWidth: 1, borderColor: active ? colors.destructive : colors.border }}>
                <Text style={{ minWidth: 20, textAlign: 'center', fontFamily: 'Inter_700Bold', color: active ? colors.destructive : colors.mutedForeground }}>{entry.roll}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: active ? colors.destructive : colors.foreground }}>{entry.title}</Text>
                  <Text style={{ fontSize: 10, color: colors.mutedForeground }}>{entry.description}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <View style={{ padding: 8, borderTopWidth: 1, borderTopColor: colors.border, gap: 6 }}>
          <TouchableOpacity disabled={!!rolledEntry} onPress={onRoll} style={{ alignItems: 'center', paddingVertical: 9, borderRadius: colors.radius, backgroundColor: rolledEntry ? colors.secondary : colors.destructive }}>
            <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: rolledEntry ? colors.mutedForeground : '#fff' }}>ROLL 1d10</Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="combat-visualizer-critical-failure-confirm-results"
            accessibilityRole="button"
            accessibilityState={{ disabled: !rolledEntry }}
            disabled={!rolledEntry}
            onPress={onConfirmResults}
            style={{ alignItems: 'center', paddingVertical: 10, borderRadius: colors.radius, backgroundColor: rolledEntry ? colors.destructive : colors.secondary }}
          >
            <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 0.6, color: rolledEntry ? '#fff' : colors.mutedForeground }}>
              CONFIRM RESULTS
            </Text>
          </TouchableOpacity>
          {rolledEntry ? <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.destructive }}>[{rolledEntry.roll}] {rolledEntry.title} — APPLIED{appliedNotes.length ? ` · ${appliedNotes.join('; ')}` : ''}</Text> : null}
        </View>
      </View>
    </View>
  );
}

// ─── Main Combat Screen ───────────────────────────────────────────────────────
export default function CombatScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const mobileWebLandscape = useMobileWebLandscape();
  const mobileHeaderLayout = windowWidth < 900 || windowHeight > windowWidth;
  const stackCombatantCards = windowWidth < 420 || fontScale > 1.2;
  const app = useApp();
  const multiplayer = useOptionalMultiplayer();
  const emitCombatFxEvent = multiplayer?.emitCombatFxEvent;
  const originatedCombatFxIdsRef = useRef(new Set<string>());
  const playedCombatFxIdsRef = useRef(new Set<string>());
  const pendingCombatFxRef = useRef(new Map<string, CombatFxEvent>());
  const combatLogCursorRef = useRef<Set<string> | null>(null);
  const combatLogStatusSeenRef = useRef(new Map<string, number>());
  const combatLogModeRef = useRef<string | null>(null);
  const publishLocalCombatFx = useCallback((event: CombatFxEvent, localPlaybackHandled = true) => {
    if (localPlaybackHandled) originatedCombatFxIdsRef.current.add(event.id);
    if (originatedCombatFxIdsRef.current.size > 1200) {
      const first = originatedCombatFxIdsRef.current.values().next().value;
      if (first) originatedCombatFxIdsRef.current.delete(first);
    }
    emitCombatFxEvent?.(event);
  }, [emitCombatFxEvent]);
  const submitOnlineCombatIntent = useCallback(async (
    action: Omit<PlayerCombatActionIntent, 'id'>,
  ): Promise<boolean> => {
    if (multiplayer?.role !== 'player' || !multiplayer.replicaStatus.campaignCopy) return true;
    const pendingFx = pendingCombatFxRef.current.get(action.characterId);
    const combatFx = action.stage === 'result'
      && !!pendingFx
      && pendingFx.targetTokenId === action.targetCharacterId
      ? pendingFx
      : undefined;
    try {
      await multiplayer.submitCombatAction({
        ...action,
        summary: action.summary.trim().slice(0, 160),
        ...(combatFx ? { combatFx } : {}),
      });
      if (combatFx && pendingCombatFxRef.current.get(action.characterId)?.id === combatFx.id) {
        pendingCombatFxRef.current.delete(action.characterId);
      }
      return true;
    } catch (error) {
      notify('Combat action not shared', error instanceof Error ? error.message : 'Could not send this action to the GM.');
      return false;
    }
  }, [multiplayer?.role, multiplayer?.replicaReady, multiplayer?.submitCombatAction]);
  const { completeAction } = useAppTour();
  const [isScreenFocused, setIsScreenFocused] = useState(false);
  const [isAppActive, setIsAppActive] = useState(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
  );
  const vehicleIdlePlayer = useAudioPlayer(null);
  const vehiclePositionsRef = useRef<Map<string, { q: number; r: number }> | null>(null);
  const combatScrollRef = useRef<ScrollView>(null);
  useFocusEffect(useCallback(() => {
    setIsScreenFocused(true);
    return () => setIsScreenFocused(false);
  }, []));
  const combatImpactPlayer = useAudioPlayer(require('../../assets/combat-impact.wav'));
  const combatMissPlayer = useAudioPlayer(require('../../assets/combat-miss.wav'));
  const combatCriticalHitPlayer = useAudioPlayer(require('../../assets/combat-critical-hit.wav'));
  const combatSfxPlayer0 = useAudioPlayer(null);
  const combatSfxPlayer1 = useAudioPlayer(null);
  const combatSfxPlayer2 = useAudioPlayer(null);
  const combatSfxPlayer3 = useAudioPlayer(null);
  const combatSfxPlayer4 = useAudioPlayer(null);
  const combatSfxPlayer5 = useAudioPlayer(null);
  const combatSfxPlayer6 = useAudioPlayer(null);
  const combatSfxPlayer7 = useAudioPlayer(null);
  const combatSfxPlayer8 = useAudioPlayer(null);
  const combatSfxPlayer9 = useAudioPlayer(null);
  const combatSfxPlayer10 = useAudioPlayer(null);
  const combatSfxPlayer11 = useAudioPlayer(null);
  const combatSfxPlayer12 = useAudioPlayer(null);
  const combatSfxPlayer13 = useAudioPlayer(null);
  const combatSfxPlayer14 = useAudioPlayer(null);
  const combatSfxPlayer15 = useAudioPlayer(null);
  const { characters, allWeapons, allArmor, allAmmo, customConsumables, customTools, customWeaponMods, customPerks, campaignChemTags, addCharacter, applyDamage, applyCombatDamage, adjustRadiation, applyAreaAttack, areaAttackReceipt, markAreaEffectForRemoval, removeAreaEffect, spendAmmo, spendAttackResources, reloadWeapon, jamWeapon, setWeaponCondition, setAmmoType, equipWeapon, setActiveWeapon, useInventoryItem, useCustomToolForAutomaticSuccess, addEffect, setPosition, setKnockedOut, addInjury, updateCharacter, spendAP,
    initiativeEntries, currentRound, combatActive, activeEntryId, pendingCombatSkillActions, combatSkillReceipt, restoreAP,
    pendingVehicleTreadCrashes, dismissPendingVehicleTreadCrash, reopenPendingVehicleTreadCrash, updatePendingVehicleTreadCrash,
    completePendingVehicleCrash,
    customCombatVoiceProfiles,
    customCombatWeaponSoundProfiles,
    hardcoreRadiationRules, missingExplosiveBlastZoneHouseRule, automaticInventoryTrackingEnabled, aimingSpendsAP,
    mutantGhoulRadiationRules, ghoulRadiationHealingOption,
    startCombat, endCombat, addInitiativeEntry, removeInitiativeEntry, moveInitiativeEntry, nextTurn, nextRound,
    startTimedSkillAction, resolveHealFallen, resolveRobotRepairHealing, completeHealFallen, cancelCombatSkillAction,
  } = app;
  const combatSoundsEnabledRef = useRef(app.combatSoundsEnabled);
  combatSoundsEnabledRef.current = app.combatSoundsEnabled;
  const combatVoiceVolumeRef = useRef(app.combatVoiceVolume);
  combatVoiceVolumeRef.current = app.combatVoiceVolume;
  const combatEffectsVolumeRef = useRef(app.combatEffectsVolume);
  combatEffectsVolumeRef.current = app.combatEffectsVolume;
  const combatImpactPlayback = useMemo(
    () => createCombatImpactPlayback(
      combatImpactPlayer,
      () => combatSoundsEnabledRef.current,
      () => combatEffectsVolumeRef.current,
    ),
    [combatImpactPlayer],
  );
  const combatOutcomeSoundPlayers: CombatOutcomeSoundPlayers = {
    miss: combatMissPlayer,
    critical: combatCriticalHitPlayer,
  };
  const outcomeSoundReceiptRef = useRef('');
  const combatSfxPlayerCursorRef = useRef(0);
  const combatVoiceCuePlayersRef = useRef(new Set<{ pause: () => void }>());
  const combatAttackSfxPlayer0 = useAudioPlayer(null);
  const combatAttackSfxPlayer1 = useAudioPlayer(null);
  const combatAttackSfxPlayer2 = useAudioPlayer(null);
  const combatAttackSfxPlayers = [
    combatAttackSfxPlayer0,
    combatAttackSfxPlayer1,
    combatAttackSfxPlayer2,
  ];
  const combatAttackSoundPlayback = useMemo(
    () => createCombatAttackSoundPlayback([
      combatAttackSfxPlayer0,
      combatAttackSfxPlayer1,
      combatAttackSfxPlayer2,
    ].map(player => ({
      pause: () => player.pause(),
      isPlaying: () => Platform.OS === 'web' && !player.paused,
    }))),
    [combatAttackSfxPlayer0, combatAttackSfxPlayer1, combatAttackSfxPlayer2],
  );
  const playCombatSfx = useCallback((
    source: CombatAudioSource,
    volume = 0.48,
    attackPlayerIndex?: number,
    isVoiceCue = false,
  ) => {
    if (!combatSoundsEnabledRef.current) return;
    const players = [
      combatSfxPlayer0, combatSfxPlayer1, combatSfxPlayer2, combatSfxPlayer3,
      combatSfxPlayer4, combatSfxPlayer5, combatSfxPlayer6, combatSfxPlayer7,
      combatSfxPlayer8, combatSfxPlayer9, combatSfxPlayer10, combatSfxPlayer11,
      combatSfxPlayer12, combatSfxPlayer13, combatSfxPlayer14, combatSfxPlayer15,
    ];
    const player = attackPlayerIndex === undefined
      ? players[combatSfxPlayerCursorRef.current % players.length]
      : combatAttackSfxPlayers[attackPlayerIndex % combatAttackSfxPlayers.length];
    if (!player) return;
    if (attackPlayerIndex === undefined) combatSfxPlayerCursorRef.current += 1;
    if (isVoiceCue) combatVoiceCuePlayersRef.current.add(player);
    else combatVoiceCuePlayersRef.current.delete(player);
    player.volume = volume * (isVoiceCue ? combatVoiceVolumeRef.current : combatEffectsVolumeRef.current);
    player.replace(source);
    player.play();
  }, [
    combatSfxPlayer0, combatSfxPlayer1, combatSfxPlayer2, combatSfxPlayer3,
    combatSfxPlayer4, combatSfxPlayer5, combatSfxPlayer6, combatSfxPlayer7,
    combatSfxPlayer8, combatSfxPlayer9, combatSfxPlayer10, combatSfxPlayer11,
    combatSfxPlayer12, combatSfxPlayer13, combatSfxPlayer14, combatSfxPlayer15,
    combatAttackSfxPlayer0, combatAttackSfxPlayer1, combatAttackSfxPlayer2,
  ]);
  const playCombatImpact = useCallback(() => {
    combatImpactPlayback.request();
  }, [combatImpactPlayback]);
  const playCombatAttackSounds = useCallback((
    family: CombatAttackSoundFamily | null,
    shotCount: number,
    weapon?: Weapon | null,
  ) => {
    combatAttackSoundPlayback.cancelPending();
    if (!combatSoundsEnabledRef.current) return;
    const profileId = getCombatWeaponSoundProfileId(weapon, customCombatWeaponSoundProfiles);
    const profile = getCombatWeaponSoundProfile(profileId, customCombatWeaponSoundProfiles);
    if (!profile && !family) return;
    const fallbackSource = family ? COMBAT_LEGACY_ATTACK_SOUND_ASSETS[family] : undefined;
    const source = profile
      ? getCombatWeaponSoundAsset(profile.id, customCombatWeaponSoundProfiles)
      : fallbackSource;
    if (source === undefined) return;
    const safeShotCount = Math.max(1, Math.floor(shotCount));
    const tailDurationMs = profile
      ? COMBAT_WEAPON_SOUND_TAIL_MS[profile.id as keyof typeof COMBAT_WEAPON_SOUND_TAIL_MS] ?? profile.tailMs ?? 1000
      : 1000;
    const intervalMs = profile
      ? getCombatWeaponSoundPlaybackIntervalMs(profile, safeShotCount)
      : (family ? getCombatAttackSoundIntervalMs(family) : 300);
    combatAttackSoundPlayback.play({
      shotCount: safeShotCount,
      intervalMs,
      tailDurationMs,
      isEnabled: () => combatSoundsEnabledRef.current,
      playShot: (_shotIndex, playerIndex) => playCombatSfx(
        source,
        COMBAT_WEAPON_SOUND_BASE_VOLUME,
        playerIndex,
      ),
    });
  }, [combatAttackSoundPlayback, customCombatWeaponSoundProfiles, playCombatSfx]);
  useEffect(() => {
    for (const event of multiplayer?.combatFxEvents ?? []) {
      if (originatedCombatFxIdsRef.current.has(event.id)
        || playedCombatFxIdsRef.current.has(event.id)) continue;
      playedCombatFxIdsRef.current.add(event.id);
      if (playedCombatFxIdsRef.current.size > 1200) {
        const first = playedCombatFxIdsRef.current.values().next().value;
        if (first) playedCombatFxIdsRef.current.delete(first);
      }
      if (!combatSoundsEnabledRef.current) continue;
      if (event.weaponSoundProfileId) {
        const source = getCombatWeaponSoundAsset(event.weaponSoundProfileId, customCombatWeaponSoundProfiles);
        const profile = getCombatWeaponSoundProfile(event.weaponSoundProfileId, customCombatWeaponSoundProfiles);
        if (source !== undefined && profile) {
          const count = Math.max(1, event.motion?.kind === 'ranged' ? event.motion.hits.length : 1);
          combatAttackSoundPlayback.play({
            shotCount: count,
            intervalMs: getCombatWeaponSoundPlaybackIntervalMs(profile, count),
            tailDurationMs: COMBAT_WEAPON_SOUND_TAIL_MS[profile.id as keyof typeof COMBAT_WEAPON_SOUND_TAIL_MS]
              ?? profile.tailMs ?? 1000,
            isEnabled: () => combatSoundsEnabledRef.current,
            playShot: (_shotIndex, playerIndex) => playCombatSfx(
              source, COMBAT_WEAPON_SOUND_BASE_VOLUME, playerIndex,
            ),
          });
        }
      }
      if (event.vehicleSoundProfileId) {
        const source = getVehicleCombatSoundAssets(event.vehicleSoundProfileId as never).rev;
        if (source !== undefined) playCombatSfx(source, 0.42);
      }
      if (event.voiceSoundProfileId && event.voiceCue) {
        const sounds = getCombatVoiceSoundAssets(
          event.voiceSoundProfileId as never,
          customCombatVoiceProfiles,
        );
        const source = sounds?.[event.voiceCue];
        if (source !== undefined) playCombatSfx(source, 0.54, undefined, true);
      }
      if (event.kind === 'miss') {
        requestCombatOutcomeSound(
          'miss',
          combatOutcomeSoundPlayers,
          () => combatSoundsEnabledRef.current,
          () => combatEffectsVolumeRef.current,
        );
      } else if (event.kind === 'hit' || event.kind === 'healing' || event.kind === 'consumable') {
        playCombatImpact();
      }
    }
  }, [
    multiplayer?.combatFxEvents,
    combatAttackSoundPlayback,
    customCombatVoiceProfiles,
    customCombatWeaponSoundProfiles,
    playCombatImpact,
    playCombatSfx,
  ]);
  useEffect(() => {
    if (!app.loaded) return;
    const logMode = multiplayer?.role === 'player'
      ? multiplayer.replicaReady ? 'player-replica' : 'player-no-replica'
      : multiplayer?.role === 'host' ? 'host' : 'offline';
    if (!combatLogCursorRef.current || combatLogModeRef.current !== logMode) {
      combatLogCursorRef.current = new Set(app.combatLogEntries.map(entry => entry.id));
      combatLogModeRef.current = logMode;
      return;
    }
    const cursor = combatLogCursorRef.current;
    const seenStatus = combatLogStatusSeenRef.current;
    const statusFromText = (text: string) => {
      const lower = text.toLowerCase();
      const limb = lower.match(/crippl(?:ed|es?)\s+(left|right)\s+(arm|leg)/);
      if (limb) return `Crippled ${limb[1]} ${limb[2]}!`;
      if (/crippl(?:ed|es?)\s+(?:an?\s+)?arm/.test(lower)) return 'Crippled arm!';
      if (/crippl(?:ed|es?)\s+(?:a\s+)?leg/.test(lower)) return 'Crippled leg!';
      if (/knocked?\s+(?:down|prone)|knocked prone/.test(lower)) return 'Knocked prone!';
      if (/unconscious/.test(lower)) return 'Unconscious!';
      if (/\b(?:dies|dead|killed|death)\b/.test(lower)) return 'DEAD!';
      if (/\bstagger(?:ed|s)?\b/.test(lower)) return 'Staggered!';
      if (/\bstun(?:ned|s)?\b/.test(lower)) return 'Stunned!';
      if (/\bblind(?:ed)?\b/.test(lower)) return 'Blinded!';
      return undefined;
    };
    for (const entry of app.combatLogEntries) {
      if (cursor.has(entry.id)) continue;
      cursor.add(entry.id);
      const lower = entry.text.toLowerCase();
      const targetTokenId = entry.defenderId ?? entry.attackerId;
      if (!targetTokenId) continue;
      const statusText = statusFromText(entry.text);
      const statusKey = statusText ? `${targetTokenId}:${statusText.toLowerCase()}` : '';
      const emitStatus = !!statusText && (seenStatus.get(statusKey) === undefined
        || Math.abs(entry.createdAt - (seenStatus.get(statusKey) ?? 0)) > 2_000);
      if (emitStatus) seenStatus.set(statusKey, entry.createdAt);
      if (entry.kind === 'damage') {
        const isMiss = /\bmiss(?:es|ed)?\b/.test(lower);
        const damage = Number(lower.match(/\btakes?\s+(\d+(?:\.\d+)?)/)?.[1] ?? 0);
        publishLocalCombatFx({
          id: `logfx-${entry.id}`,
          createdAt: entry.createdAt,
          kind: isMiss ? 'miss' : 'hit',
          attackerTokenId: entry.attackerId,
          targetTokenId,
          outcome: isMiss ? 'miss' : 'hit',
          damage,
          ...(emitStatus && statusText ? { statusText } : {}),
        }, true);
        continue;
      }
      if (entry.kind === 'critical' && emitStatus && statusText) {
        publishLocalCombatFx({
          id: `logfx-${entry.id}`,
          createdAt: entry.createdAt,
          kind: 'status',
          attackerTokenId: entry.attackerId,
          targetTokenId,
          statusText,
        }, true);
        continue;
      }
      if (entry.kind !== 'action' || !/\b(?:takes?|drinks?|uses?|consumes?)\b/.test(lower)) continue;
      const itemName = entry.text.match(/\b(?:takes?|drinks?|uses?|consumes?)\s+([^.!]+?)(?:\s*\(|[.!]|$)/i)?.[1]
        ?.replace(/\s*[·—-]\s*\d+\s*AP.*$/i, '')
        .trim();
      if (!itemName) continue;
      const chem = CHEMS.find(item => item.name.toLowerCase() === itemName.toLowerCase());
      const customItem = customConsumables.find(item => item.name.toLowerCase() === itemName.toLowerCase());
      if (!chem && !customItem) continue;
      const stage = chem?.stages[0];
      const hpHeal = stage?.hpHeal ?? 0;
      const summary: string[] = [];
      if (stage?.apMod) summary.push(`${stage.apMod > 0 ? '+' : ''}${stage.apMod} AP`);
      if (stage?.radsRemoved) summary.push(`-${stage.radsRemoved} RAD`);
      if (stage?.acMod) summary.push(`${stage.acMod > 0 ? '+' : ''}${stage.acMod} AC`);
      if (stage?.drMod) summary.push(`${stage.drMod > 0 ? '+' : ''}${stage.drMod}% DR`);
      if (stage?.statMods) {
        for (const [stat, value] of Object.entries(stage.statMods)) {
          if (value) summary.push(`${value > 0 ? '+' : ''}${value} ${stat.toUpperCase()}`);
        }
      }
      if (customItem?.effectText) summary.push(customItem.effectText.slice(0, 120));
      publishLocalCombatFx({
        id: `logfx-${entry.id}`,
        createdAt: entry.createdAt,
        kind: hpHeal > 0 ? 'healing' : 'consumable',
        attackerTokenId: entry.attackerId,
        targetTokenId: entry.attackerId ?? targetTokenId,
        itemName: chem?.name ?? customItem?.name ?? itemName,
        ...(hpHeal > 0 ? { damage: hpHeal } : {}),
        ...((summary.length || stage?.notes)
          ? { effectSummary: [...summary, ...(stage?.notes ? [stage.notes] : [])].join(', ').slice(0, 160) }
          : {}),
      }, false);
    }
    if (cursor.size > 2000) {
      const activeIds = new Set(app.combatLogEntries.map(entry => entry.id));
      combatLogCursorRef.current = activeIds;
    }
  }, [
    app.loaded, app.combatLogEntries, customConsumables, publishLocalCombatFx,
    multiplayer?.role, multiplayer?.replicaReady,
  ]);
  useEffect(() => {
    let wasInterrupted = false;
    const interruptCombatSoundCues = (clearVoiceCuePlayers = false) => {
      combatAttackSoundPlayback.interrupt();
      pauseCombatVoiceCuePlayers(combatVoiceCuePlayersRef.current);
      if (clearVoiceCuePlayers) combatVoiceCuePlayersRef.current.clear();
    };
    const subscription = AppState.addEventListener('change', state => {
      setIsAppActive(state === 'active');
      if (state !== 'active') {
        wasInterrupted = true;
        combatImpactPlayback.interrupt();
        interruptCombatSoundCues();
        return;
      }
      if (wasInterrupted) {
        combatImpactPlayback.interrupt();
        interruptCombatSoundCues(true);
      }
      wasInterrupted = false;
    });
    return () => {
      subscription.remove();
      combatImpactPlayback.interrupt();
      interruptCombatSoundCues(true);
    };
  }, [combatAttackSoundPlayback, combatImpactPlayback]);
  const previousCharacterHpRef = useRef<Map<string, number> | null>(null);
  useEffect(() => {
    const previousHp = previousCharacterHpRef.current;
    if (previousHp) {
      getCharacterHpSoundEvents(previousHp, characters).forEach(({ character, kind }) => {
        const profileId = getCombatCharacterSoundProfileId(character, customCombatVoiceProfiles);
        const sounds = getCombatVoiceSoundAssets(profileId, customCombatVoiceProfiles);
        const source = sounds?.[kind];
        if (source !== undefined) playCombatSfx(source, 0.54, undefined, true);
        const causalAttack = app.combatLogEntries.find(entry =>
          entry.defenderId === character.id && entry.kind === 'damage');
        publishLocalCombatFx({
          id: `fx-voice-${character.id}-${character.currentHp}-${app.currentRound}`,
          createdAt: Date.now(),
          kind: 'voice',
          attackerTokenId: causalAttack?.attackerId ?? character.id,
          targetTokenId: character.id,
          voiceSoundProfileId: profileId,
          voiceCue: kind,
        }, true);
      });
    }
    previousCharacterHpRef.current = new Map(characters.map(character => [character.id, character.currentHp]));
  }, [characters, customCombatVoiceProfiles, playCombatSfx, app.combatLogEntries, app.currentRound, publishLocalCombatFx]);
  const lastAreaImpactRequestId = useRef(areaAttackReceipt?.requestId);
  useEffect(() => {
    if (!areaAttackReceipt || lastAreaImpactRequestId.current === areaAttackReceipt.requestId) return;
    lastAreaImpactRequestId.current = areaAttackReceipt.requestId;
    if (hasAreaCombatDamage(areaAttackReceipt.results)) playCombatImpact();
  }, [areaAttackReceipt, playCombatImpact]);

  // Round tracker
  const [showRoundTracker, setShowRoundTracker] = useState(false);
  const [showInitSetup, setShowInitSetup] = useState(false);
  const [initRolls, setInitRolls] = useState<Record<string, number>>({});
  const [excludedInitiativeIds, setExcludedInitiativeIds] = useState<string[]>([]);
  const [showAreaAttack, setShowAreaAttack] = useState(false);

  // Combatants
  const [attackerId, setAttackerId] = useState<string | null>(null);
  const [defenderId, setDefenderId] = useState<string | null>(null);
  const [previewAttackWeaponIds, setPreviewAttackWeaponIds] = useState<Record<string, string>>({});
  const previousGunnerLoadoutsRef = useRef(new Map<string, string>());
  const [selectedVehicleSystemSelection, setSelectedVehicleSystemSelection] = useState<{
    defenderId: string;
    systemId: string;
  } | null>(null);
  useEffect(() => {
    setSelectedVehicleSystemSelection(null);
  }, [app.campaignLoadRevision]);
  const [showVehicleSystemPicker, setShowVehicleSystemPicker] = useState(false);
  const [pilotRollResult, setPilotRollResult] = useState<string | null>(null);
  const [showPilotTerrainPicker, setShowPilotTerrainPicker] = useState(false);

  // Dice (standard percentile)
  const [tensFace, setTensFace] = useState<number | null>(null);
  const [unitsFace, setUnitsFace] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const [physicalHitConfirmed, setPhysicalHitConfirmed] = useState(false);

  // Burst
  const [burstModeSelected, setIsBurst] = useState(false);
  const [burstMode, setBurstMode] = useState<'complex' | 'streamlined'>('streamlined');
  const [burstShots, setBurstShots] = useState(3);
  // Streamlined burst dice
  const [streamlinedDice, setStreamlinedDice] = useState<number[]>([]);
  const [streamlinedRolled, setStreamlinedRolled] = useState(false);

  // Double shot
  const [doubleShotActive, setDoubleShotActive] = useState(false);

  // Modifiers
  const [manualRangeMod, setRangeMod] = useState(0);
  const [showBoard, setShowBoard] = useState(false);
  const [visualizerAttackRollRequest, setVisualizerAttackRollRequest] = useState(0);
  useEffect(() => {
    if (!multiplayer?.combatVisualizerRequested) return;
    setShowBoard(true);
    multiplayer.consumeCombatVisualizerRequest();
  }, [multiplayer?.combatVisualizerRequested, multiplayer?.consumeCombatVisualizerRequest]);
  const visualizerBackHandlerRef = useRef<(() => boolean) | null>(null);
  const registerVisualizerBackHandler = useCallback((handler: (() => boolean) | null) => {
    visualizerBackHandlerRef.current = handler;
  }, []);
  const [useBoardRange, setUseBoardRange] = useState(false);
  const boardAttackBlockRef = useRef<string | null>(null);
  const [burstFollowup, setBurstFollowup] = useState<{
    attackerId: string; weaponId: string; targetId: string; aimTargetId: string; remaining: number;
    queued: string[]; aim: { q: number; r: number }; used: boolean;
  } | null>(null);
  const followupUsedRef = useRef(false);
  const [lightPenalty, setLightPenalty] = useState(0);
  const [coverPenalty, setCoverPenalty] = useState(0);
  const [weaponBonus, setWeaponBonus] = useState(0);
  const [targetedIdx, setTargetedIdx] = useState(0);
  const [showLightPicker, setShowLightPicker] = useState(false);
  const [showModifiers, setShowModifiers] = useState(true);

  // Damage
  const [shotDamages, setShotDamages] = useState<(ShotDamage | null)[] | null>(null);
  const [damageApplied, setDamageApplied] = useState(false);
  const [shotAnimations, setShotAnimations] = useState<BoardShotAnimation[]>([]);
  const shotAnimationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [meleeAnimations, setMeleeAnimations] = useState<BoardMeleeAnimation[]>([]);
  const [rangedMotionAnimations, setRangedMotionAnimations] = useState<BoardRangedMotionAnimation[]>([]);
  const meleeAnimationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (shotAnimationTimer.current) clearTimeout(shotAnimationTimer.current);
    if (meleeAnimationTimer.current) clearTimeout(meleeAnimationTimer.current);
  }, []);
  const attackReceipt = useRef('');
  const attackApplied = useRef(false);
  const attackOutcomeLoggedRef = useRef(false);
  const criticalEffectLoggedRef = useRef(false);
  const attackAttemptLogRef = useRef<{
    id: string;
    mode: string;
    apSpent: number;
    attackerName: string;
    defenderName: string;
    weaponName?: string;
  } | null>(null);
  const beginAttack = () => {
    attackReceipt.current = `hit-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    attackApplied.current = false;
    attackOutcomeLoggedRef.current = false;
    criticalEffectLoggedRef.current = false;
  };

  // Crit state
  // isCrit: whether the primary shot is a critical hit this roll.
  const [primaryIsCrit, setPrimaryIsCrit] = useState(false);
  // Keep the selected anatomical side for aimed critical injury attribution.
  const [aimedCritTargetKey, setAimedCritTargetKey] = useState<AimedTargetKey | null>(null);
  const aimedCritTarget = aimedBodyTarget(aimedCritTargetKey);
  const aimedCritPart = aimedCritTarget?.bodyPart ?? null;
  const [aimedCritApplied, setAimedCritApplied] = useState(false);
  const [aimedCritNotes, setAimedCritNotes] = useState<string[]>([]);
  // For non-aimed crits: modal + rolled critical-table entry.
  const [showCritModal, setShowCritModal] = useState(false);
  const [critTableEntry, setCritTableEntry] = useState<CritTableEntry | null>(null);
  const [critEffectNotes, setCritEffectNotes] = useState<string[]>([]);

  // Critical failure (miss with roll 97-100): table + modal + applied notes.
  const [isCritFail, setIsCritFail] = useState(false);
  const [manualCritFailConfirmed, setManualCritFailConfirmed] = useState(false);
  const [showCritFailModal, setShowCritFailModal] = useState(false);
  const [critFailEntry, setCritFailEntry] = useState<CritFailTableEntry | null>(null);
  const [critFailNotes, setCritFailNotes] = useState<string[]>([]);
  const [divineFavorRoll, setDivineFavorRoll] = useState<{ roll: number; tens: number; units: number } | null>(null);
  const [showGlowingAuraModal, setShowGlowingAuraModal] = useState(false);
  const [glowingAuraTargetIds, setGlowingAuraTargetIds] = useState<string[]>([]);

  // AP spent flag
  const [apSpent, setApSpentState] = useState(false);
  const apSpentRef = useRef(false);
  const attackSpendPendingRef = useRef(false);
  const setApSpent = useCallback((value: boolean) => { apSpentRef.current = value; setApSpentState(value); }, []);
  // Local attack-session weapon. Null means the character's active weapon.
  const [attackWeaponId, setAttackWeaponId] = useState<string | null>(null);

  // Pickers
  const [showAttackerPicker, setShowAttackerPicker] = useState(false);
  const [showDefenderPicker, setShowDefenderPicker] = useState(false);
  const [showAimPopupDefenderPicker, setShowAimPopupDefenderPicker] = useState(false);
  const [showAddCombatantPicker, setShowAddCombatantPicker] = useState(false);
  const [showApActions, setShowApActions] = useState(false);
  const [showLayDevicePicker, setShowLayDevicePicker] = useState(false);
  const [pendingLayDevice, setPendingLayDevice] = useState<Weapon | null>(null);
  const [pendingLayPlacementCell, setPendingLayPlacementCell] = useState<BoardCell | null>(null);
  const [pendingLayDeviceIsGmPlacement, setPendingLayDeviceIsGmPlacement] = useState(false);
  const [pendingTrapBoardPlacement, setPendingTrapBoardPlacement] = useState<{
    character: Character;
    initialCell: BoardCell | null;
    gmPlacement: boolean;
    actorId: string | null;
    actorName: string | null;
  } | null>(null);
  const [combatActionMenuDismissRequest, setCombatActionMenuDismissRequest] = useState(0);
  // A mine/trap opens the same area-attack modal as the GM AoE action, but
  // carries its catalog profile and selected defender into that modal.
  const [areaAttackPreset, setAreaAttackPreset] = useState<AreaAttack | null>(null);
  const explosiveAmmoAutoPopupKeyRef = useRef<string | null>(null);
  const [dismissedExplosiveAmmoPopupKey, setDismissedExplosiveAmmoPopupKey] = useState<string | null>(null);
  const [showChemPicker, setShowChemPicker] = useState(false);
  const [showInventoryItemPicker, setShowInventoryItemPicker] = useState(false);
  const [showWeaponPicker, setShowWeaponPicker] = useState(false);
  const [showSpecialUnarmedPicker, setShowSpecialUnarmedPicker] = useState(false);
  const [showCombatSkill, setShowCombatSkill] = useState(false);
  const [completionHealActionId, setCompletionHealActionId] = useState<string | null>(null);
  const [specialUnarmedAttackId, setSpecialUnarmedAttackId] = useState<string | null>(null);
  // Whether the currently open ammo/weapon picker should charge AP on selection.
  const [weaponPickerFree, setWeaponPickerFree] = useState(false);
  const [weaponPickerTab, setWeaponPickerTab] = useState<'weapon' | 'ammo'>('weapon');
  const openWeaponPicker = useCallback((free: boolean) => {
    setWeaponPickerFree(free);
    setWeaponPickerTab('weapon');
    setShowWeaponPicker(true);
  }, []);
  // Pending 1H equip that needs a hand choice (both hands hold 1H weapons).
  const [pendingHandChoice, setPendingHandChoice] = useState<{ weaponId: string; free: boolean } | null>(null);
  // Dual-gun reload chooser.
  const [showReloadPicker, setShowReloadPicker] = useState(false);
  // Inline result of the last streamlined-burst damage application.
  const [streamlinedDmgResult, setStreamlinedDmgResult] = useState<{
    perHit: number[];
    total: number;
    protection: DamageProtectionBreakdown;
    poisonResults: PoisonResistanceResult[];
    poisonStreamResults?: PoisonStreamExposureResult[];
    componentBreakdown: string[];
    radiationExposure: number;
  } | null>(null);

  // Manual base-damage override ('' = use rolled dice). Recomputes DT/DR/crit.
  const [damageOverride, setDamageOverride] = useState('');

  // Non-storage characters — used for pickers and initiative setup
  const activeCharacters = characters.filter(c => !c.inStorage);
  const initiativeSetupCharacters = activeCharacters.filter(c => !c.vehicle && !c.combatDevice && c.currentHp > 0 && !excludedInitiativeIds.includes(c.id));
  const initiativeSetupVehicles = activeCharacters.filter(c => c.vehicle && c.currentHp > 0 && !excludedInitiativeIds.includes(c.id));
  const initiativeSetupCount = initiativeSetupCharacters.length + initiativeSetupVehicles.length;
  const initiativeSetupCharacterRows = initiativeSetupCharacters.map(character => {
    const sheet = resolveCombatSheet(
      character, allArmor, true, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, customTools,
    );
    return {
      id: character.id,
      name: character.name,
      portrait: character.portrait,
      currentHp: character.currentHp,
      maxHp: character.maxHp,
      sequence: sheet.sequence,
      maxAP: sheet.maxAP,
    };
  });
  const initiativeSetupVehicleRows = initiativeSetupVehicles.map(vehicle => {
    const driverId = vehicle.vehicleCrew?.pilotCharacterId;
    const driver = driverId ? activeCharacters.find(character => character.id === driverId) : undefined;
    const driverInSetup = !!driverId && initiativeSetupCharacters.some(character => character.id === driverId);
    return {
      id: vehicle.id,
      name: vehicle.name,
      portrait: vehicle.portrait,
      driverName: driver?.name ?? null,
      driverInSetup,
      driverInitiative: driverInSetup && driverId ? initRolls[driverId] ?? 10 : null,
    };
  });
  const activeInitiativeEntry = initiativeEntries.find(entry => entry.id === activeEntryId);
  const activeVehicleCharacter = activeInitiativeEntry?.turnKind === 'vehicle' && activeInitiativeEntry.characterId
    ? characters.find(character => character.id === activeInitiativeEntry.characterId && character.vehicle)
    : undefined;
  const activeVehicleSoundProfileId = activeVehicleCharacter?.vehicle
    ? getVehicleCombatSoundProfileId(activeVehicleCharacter.vehicle)
    : null;
  const activeVehicleIdleSource = activeVehicleSoundProfileId
    ? getVehicleCombatSoundAssets(activeVehicleSoundProfileId).idle
    : undefined;

  useEffect(() => {
    const playbackContext = {
      combatActive,
      combatSoundsEnabled: app.combatSoundsEnabled,
      screenFocused: isScreenFocused,
      appActive: isAppActive,
    };
    const shouldPlayIdle = isVehicleIdlePlaybackAllowed(playbackContext, !!activeVehicleCharacter)
      && activeVehicleIdleSource !== undefined
      && !!activeVehicleCharacter;
    if (!shouldPlayIdle || activeVehicleIdleSource === undefined) {
      vehicleIdlePlayer.pause();
      return;
    }
    vehicleIdlePlayer.loop = true;
    vehicleIdlePlayer.volume = 0.2 * app.combatEffectsVolume;
    vehicleIdlePlayer.replace(activeVehicleIdleSource);
    vehicleIdlePlayer.play();
    return () => vehicleIdlePlayer.pause();
  }, [
    activeVehicleCharacter?.id,
    activeVehicleSoundProfileId,
    activeVehicleIdleSource,
    combatActive,
    app.combatSoundsEnabled,
    app.combatEffectsVolume,
    isScreenFocused,
    isAppActive,
    vehicleIdlePlayer,
  ]);

  useEffect(() => {
    const vehicleIds = new Set(characters.filter(character => !!character.vehicle).map(character => character.id));
    const current = app.tacticalBoard.tokens
      .filter(token => vehicleIds.has(token.characterId))
      .map(({ characterId, q, r }) => ({ characterId, q, r }));
    const previous = vehiclePositionsRef.current;
    const movedVehicleIds = getVehicleMovementSoundIds(previous, current, vehicleIds);
    vehiclePositionsRef.current = new Map(current.map(({ characterId, q, r }) => [characterId, { q, r }]));

    if (!previous || !combatActive) return;
    const canPlayVehicleSound = isVehicleCombatPlaybackAllowed({
      combatActive,
      combatSoundsEnabled: app.combatSoundsEnabled,
      screenFocused: isScreenFocused,
      appActive: isAppActive,
    });
    for (const characterId of movedVehicleIds) {
      const vehicleCharacter = characters.find(character => character.id === characterId && character.vehicle);
      if (!vehicleCharacter?.vehicle) continue;
      const profileId = getVehicleCombatSoundProfileId(vehicleCharacter.vehicle);
      if (canPlayVehicleSound) playCombatSfx(getVehicleCombatSoundAssets(profileId).rev, 0.42);
      const movedToken = current.find(token => token.characterId === characterId);
      if (movedToken) {
        publishLocalCombatFx({
          id: `fx-vehicle-${characterId}-${app.currentRound}-${movedToken.q}-${movedToken.r}`,
          createdAt: Date.now(),
          kind: 'vehicle',
          attackerTokenId: vehicleCharacter.vehicleCrew?.pilotCharacterId ?? characterId,
          targetTokenId: characterId,
          vehicleSoundProfileId: profileId,
          effectSummary: 'ENGINE REV',
        }, true);
      }
    }
  }, [
    app.tacticalBoard.tokens,
    characters,
    combatActive,
    app.combatSoundsEnabled,
    isScreenFocused,
    isAppActive,
    playCombatSfx,
    publishLocalCombatFx,
    app.currentRound,
  ]);

  // Derived values
  const attacker = characters.find(c => c.id === attackerId) ?? null;
  const defender = characters.find(c => c.id === defenderId) ?? null;
  const attackerVehiclePerformance = attacker?.vehicle ? resolveVehiclePerformance(attacker.vehicle) : null;
  const defenderVehiclePerformance = defender?.vehicle ? resolveVehiclePerformance(defender.vehicle) : null;
  const pilotTerrainVehicle = attacker?.vehicle ?? null;
  const defenderVehicleIsMoving = defenderVehiclePerformance?.inMotion ?? false;
  const { pilot: vehiclePilot, gunner: vehicleGunner } = resolveVehicleCrewAssignments(attacker, characters);
  const selectedGunnerVehicle = attacker && !attacker.vehicle
    ? characters.find(character => !!character.vehicle
      && character.vehicleCrew?.gunnerCharacterId === attacker.id) ?? null
    : null;
  const mountedWeaponVehicle = attacker?.vehicle ? attacker : selectedGunnerVehicle;
  const selectedGunnerSeat = !!selectedGunnerVehicle;
  const attackActor = vehicleCombatActionPointOwner(attacker, vehicleGunner);
  const equipmentSwitchCost = equipWeaponApCost(attackActor ?? attacker);
  const pilotSheet = vehiclePilot ? resolveCombatSheet(
    vehiclePilot, allArmor, true, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, customTools,
  ) : null;
  const pilotSkills = vehiclePilot && pilotSheet
    ? applyCarriedToolSkillBonuses(vehiclePilot, pilotSheet.effectiveSkills, customTools)
    : null;
  const selectedVehicleSystemId = selectedVehicleSystemSelection && defender
    && selectedVehicleSystemSelection.defenderId === defender.id
    ? selectedVehicleSystemSelection.systemId
    : null;
  const selectedVehicleSystem = defenderVehiclePerformance?.systems.find(system => system.id === selectedVehicleSystemId) ?? null;
  const completionHealAction = completionHealActionId
    ? (pendingCombatSkillActions ?? []).find(action => action.id === completionHealActionId && action.kind === 'healFallen') ?? null
    : null;
  const completionHealActor = completionHealAction
    ? characters.find(character => character.id === completionHealAction.actorId) ?? null
    : null;
  const completionHealTarget = completionHealAction?.targetId
    ? characters.find(character => character.id === completionHealAction.targetId) ?? null
    : null;
  // This is the authoritative combat sheet: equipped armor is resolved before
  // skills, SPECIAL-derived values, AC, and elemental resistances are consumed.
  const attackerSheet = attackActor ? resolveCombatSheet(
    attackActor, allArmor, true, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, customTools,
  ) : attacker ? resolveCombatSheet(
    attacker, allArmor, true, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, customTools,
  ) : null;
  const defenderSheet = defender ? resolveCombatSheet(
    defender, allArmor, true, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, customTools,
  ) : null;
  // Empty hands still make a normal Unarmed attack. Treat them as the built-in
  // Fists and Feet profile without mutating the character's carried inventory.
  const mountedWeaponChoices = mountedWeaponVehicle?.vehicle
    ? resolveMountedVehicleWeaponChoices(
      mountedWeaponVehicle.vehicle,
      [...allWeapons, ...BUILT_IN_VEHICLE_WEAPONS],
      mountedWeaponVehicle.vehicleCrew?.gunnerWeaponSlotIds,
    )
    : [];
  const vehicleWeapons = mountedWeaponChoices.map(choice => choice.weapon);
  const carriedActiveWeapon = attacker
    ? (attacker.equippedWeaponId
        ? allWeapons.find(w => w.id === attacker.equippedWeaponId) ?? null
        : allWeapons.find(w => w.id === 'unarmed') ?? null)
    : null;
  const activeWeapon = attacker
    ? attacker.vehicle || selectedGunnerSeat
      ? vehicleWeapons[0] ?? carriedActiveWeapon
      : carriedActiveWeapon
    : null;
  const defenderWeapon = defender ? resolveDefenderHandWeapon(defender, allWeapons) : null;
  const naturalAttackWeapons = (attacker?.naturalAttacks ?? [])
    .map(attack => allWeapons.find(candidate => candidate.id === attack.weaponId))
    .filter((candidate): candidate is Weapon => !!candidate);
  const bodyArmor = defenderSheet?.bodyArmor ?? null;
  const helmet = defenderSheet?.helmet ?? null;

  // ── Dual-wield state (two DIFFERENT 1H weapons, one per hand) ──────────────
  // Absent hand ids fall back to "equipped weapon in the right hand".
  const attackerLeftId = attacker?.leftHandWeaponId;
  const attackerRightId = attacker?.rightHandWeaponId ?? (attacker?.leftHandWeaponId ? undefined : attacker?.equippedWeaponId);
  const leftWeapon = attackerLeftId ? allWeapons.find(w => w.id === attackerLeftId) ?? null : null;
  const rightWeapon = attackerRightId ? allWeapons.find(w => w.id === attackerRightId) ?? null : null;
  const dualWielding = !!(leftWeapon && rightWeapon && leftWeapon.id !== rightWeapon.id);
  const bothHandsSameWeapon = !!(leftWeapon && rightWeapon && leftWeapon.id === rightWeapon.id);
  // The held weapon that is NOT the active (equipped) one.
  const offhandWeapon = dualWielding
    ? (activeWeapon?.id === leftWeapon!.id ? rightWeapon : leftWeapon)
    : null;
  const attackCandidates = Array.from(new Map(
    (attacker?.vehicle
      ? vehicleWeapons
      : selectedGunnerSeat
        ? [...vehicleWeapons, leftWeapon, rightWeapon, ...naturalAttackWeapons]
        : [leftWeapon, rightWeapon, ...naturalAttackWeapons])
      .filter((candidate): candidate is Weapon => !!candidate)
      .map(candidate => [candidate.id, candidate]),
  ).values());
  // Every rule below consumes this one authoritative attack-session weapon.
  const weapon = resolveAttackWeapon(activeWeapon, attackWeaponId, attackCandidates);
  const selectedMountedWeapon = !!weapon && vehicleWeapons.some(candidate => candidate.id === weapon.id);
  const weaponAmmoOwner = selectedMountedWeapon ? mountedWeaponVehicle : attacker;
  const weaponAmmoOwnerFor = (candidate: Weapon) =>
    vehicleWeapons.some(mounted => mounted.id === candidate.id) ? mountedWeaponVehicle : attacker;
  const weaponAmmoOwnerForCharacter = (character: Character, candidate: Weapon) => {
    if (character.vehicle) return character;
    const gunnerVehicle = characters.find(vehicle => vehicle.vehicle
      && vehicle.vehicleCrew?.gunnerCharacterId === character.id);
    if (!gunnerVehicle?.vehicle) return character;
    const slots = gunnerVehicle.vehicle.weaponSlots
      ?? vehicleWeaponSlotsFromNames(gunnerVehicle.vehicle.mountedWeapons);
    const assignedSlotIds = new Set(gunnerVehicle.vehicleCrew?.gunnerWeaponSlotIds ?? slots.map(slot => slot.id));
    return slots.some(slot => assignedSlotIds.has(slot.id) && slot.weaponId === candidate.id)
      ? gunnerVehicle
      : character;
  };
  const weaponAreaAttack = weapon
    ? getWeaponAreaAttack(weapon) ?? (weapon.category === 'minesTraps' ? {
        kind: 'explosion' as const,
        rawDamage: 0,
        damageDieCount: weapon.damageDieCount,
        damageDie: weapon.damageDie,
        damageBonus: weapon.damageBonus,
        damageType: weapon.damageType,
        notes: ['Custom device profile. Set a range for this campaign and enter GM-resolved damage if the weapon has no printed dice.'],
      } : undefined)
    : undefined;
  const isVehicleCannonAreaAttack = !!(
    selectedMountedWeapon && weaponAreaAttack?.profileId?.startsWith('vehicle-cannon:')
  );
  // Profiled devices use the area resolver. Legacy/custom mines and traps
  // without a profile deliberately retain the normal custom weapon dice path.
  const isMineTrap = weapon?.category === 'minesTraps' || (!!weaponAreaAttack && !isVehicleCannonAreaAttack);
  const usesAreaAttackProfile = !!weaponAreaAttack && !isVehicleCannonAreaAttack;
  const heldWeapons: Weapon[] = selectedMountedWeapon
    ? (weapon ? [weapon] : [])
    : dualWielding
      ? [leftWeapon, rightWeapon].filter((w): w is Weapon => !!w)
      : (weapon ? [weapon] : []);
  const reserveForWeapon = (heldWeapon: Weapon) => {
    const owner = weaponAmmoOwnerFor(heldWeapon);
    const state = owner?.weaponAmmoStates?.find(candidate => candidate.weaponId === heldWeapon.id);
    const reserveAmmo = resolveEquippedAmmoType(heldWeapon, state?.ammoTypeId, allAmmo);
    return reserveAmmo
      ? getInventoryItemQuantity(owner?.inventoryItems, 'ammo', reserveAmmo.id)
      : 0;
  };
  const magazineSizeForWeapon = (heldWeapon: Weapon) => {
    const effects = computeModEffects(heldWeapon);
    const customEffects = computeCustomWeaponModEffects(heldWeapon.mods, customWeaponMods, heldWeapon);
    return Math.round(heldWeapon.magazineSize * (effects.magazineMult ?? 1) * customEffects.magazineMult);
  };
  const reloadableHeldWeapons = heldWeapons.filter(heldWeapon => {
    if (heldWeapon.magazineSize <= 0) return false;
    const magazineSize = magazineSizeForWeapon(heldWeapon);
    const currentAmmo = weaponAmmoOwnerFor(heldWeapon)?.weaponAmmoStates?.find(state => state.weaponId === heldWeapon.id)?.currentAmmo ?? magazineSize;
    return currentAmmo < magazineSize && (!automaticInventoryTrackingEnabled || reserveForWeapon(heldWeapon) > 0);
  });
  const heldAmmoStatuses = [
    { weapon: selectedMountedWeapon ? weapon : activeWeapon, role: 'PRIMARY' },
    { weapon: offhandWeapon, role: 'OFF-HAND' },
  ]
    .filter((candidate): candidate is { weapon: Weapon; role: string } =>
      !!candidate.weapon && candidate.weapon.magazineSize > 0)
    .filter((candidate, index, candidates) =>
      candidates.findIndex(other => other.weapon.id === candidate.weapon.id) === index)
    .map(({ weapon: heldWeapon, role }) => {
      const owner = weaponAmmoOwnerFor(heldWeapon);
      const state = owner?.weaponAmmoStates.find(candidate => candidate.weaponId === heldWeapon.id);
      const effects = computeModEffects(heldWeapon);
      const customEffects = computeCustomWeaponModEffects(heldWeapon.mods, customWeaponMods, heldWeapon);
      const magazineSize = Math.round(heldWeapon.magazineSize * (effects.magazineMult ?? 1) * customEffects.magazineMult);
      const ammo = resolveEquippedAmmoType(heldWeapon, state?.ammoTypeId, allAmmo);
      return {
        weapon: heldWeapon,
        role,
        currentAmmo: state?.currentAmmo ?? magazineSize,
        magazineSize,
        ammo,
        reserveAmmo: ammo ? getInventoryItemQuantity(owner?.inventoryItems, 'ammo', ammo.id) : 0,
      };
    });
  const allHeldMagazinesFull = reloadableHeldWeapons.length === 0;

  // ── Shield mods: a held weapon with a shield buffs the wielder's AC/DT/DR ──
  const shieldFor = (c: Character | null): { ac: number; prot: Record<string, number> | null } => {
    if (!c) return { ac: 0, prot: null };
    const ids = new Set<string>();
    if (c.leftHandWeaponId) ids.add(c.leftHandWeaponId);
    if (c.rightHandWeaponId) ids.add(c.rightHandWeaponId);
    if (ids.size === 0 && c.equippedWeaponId) ids.add(c.equippedWeaponId);
    let ac = 0; let prot: Record<string, number> | null = null;
    for (const id of ids) {
      const w = allWeapons.find(x => x.id === id);
      if (!w) continue;
      const fx = computeModEffects(w);
      ac += fx.acBonus;
      if (fx.shieldProtection) {
        prot = prot ?? { dtNormal: 0, dtLaser: 0, dtFire: 0, dtPlasma: 0, dtExplosion: 0, drNormal: 0, drLaser: 0, drFire: 0, drPlasma: 0, drExplosion: 0 };
        for (const k of Object.keys(fx.shieldProtection)) prot[k] += (fx.shieldProtection as any)[k];
      }
    }
    return { ac, prot };
  };
  const defenderShield = shieldFor(defender);
  const isRanged = weapon ? isRangedWeapon(weapon) || RANGED_SKILLS.has(weapon.skill) : true;
  const isMelee = weapon ? isMeleeWeapon(weapon) : false;
  const isUnarmed = weapon ? weapon.skill === 'unarmed' && !isRanged : false;
  // Special techniques apply to the Unarmed weapon category (including
  // knuckles/power fists), but never to bestiary "natural" attacks.
  const canUseSpecialUnarmed = weapon?.category === 'unarmed';
  const specialUnarmedAttack = canUseSpecialUnarmed && specialUnarmedAttackId
    ? getSpecialUnarmedAttack(specialUnarmedAttackId) ?? null
    : null;
  const isMeleeOrUnarmed = isMelee || isUnarmed;

  // Auto-computed weapon-mod effects (to-hit/damage/range + magazine/sight/scope
  // behaviour, sling, poison/festering/barbed, reload override). Needed early
  // for targeting/light derivations below.
  const modEffects = computeModEffects(weapon ? (weapon.mods ?? []) : []);
  const customModEffects = computeCustomWeaponModEffects(weapon?.mods ?? [], customWeaponMods, weapon);
  const modBonuses = {
    toHit: modEffects.toHit + customModEffects.toHit,
    damage: modEffects.damage + customModEffects.damage,
    range: modEffects.range + customModEffects.range,
  };

  // Injury effects (manual): attacker & defender.
  const attackerInjury = attackActor ? computeInjuryEffects(attackActor) : null;
  const defenderInjury = defender ? computeInjuryEffects(defender) : null;
  // Armor-aware sheets already include tag, trait, condition, and active-effect
  // skill changes. Explicit Injury.skillPenalty values are applied here as the
  // final combat-facing adjustment.
  const combatSkillValues: Partial<Record<SkillType, number>> = attackActor && attackerSheet
    ? (['firstAid', 'doctor', 'science', 'repair'] as CombatSkillKey[]).reduce<Partial<Record<SkillType, number>>>((values, skill) => {
        const injuryDelta = computeInjurySkillPenalty(attackActor, skill);
         const carriedSkillValues = applyCarriedToolSkillBonuses(attackActor, attackerSheet.effectiveSkills, customTools);
         values[skill] = Math.max(0, (carriedSkillValues[skill] ?? 0) + injuryDelta);
        return values;
      }, {})
    : {};
  const completionHealSheet = completionHealActor ? resolveCombatSheet(
    completionHealActor, allArmor, true, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, customTools,
  ) : null;
  const completionHealSkillValues: Partial<Record<SkillType, number>> = completionHealActor && completionHealSheet
    ? HEAL_FALLEN_SKILLS.reduce<Partial<Record<SkillType, number>>>((values, skill) => {
        const injuryDelta = computeInjurySkillPenalty(completionHealActor, skill);
        const carriedSkillValues = applyCarriedToolSkillBonuses(completionHealActor, completionHealSheet.effectiveSkills, customTools);
        values[skill] = Math.max(0, (carriedSkillValues[skill] ?? 0) + injuryDelta);
        return values;
      }, {})
    : {};

  // Attacker position drives the ranged To-Hit bonus (gun skills only, per manual).
  const attackerPos = attackActor?.position ?? 'standing';
  const posIdxFromChar = attackerPos === 'crouching' ? 1 : attackerPos === 'prone' ? 2 : 0;
  const positionBonus = isRanged ? POSITION_OPTIONS[posIdxFromChar].bonus : 0;
  const vehicleTargeting = !!defender?.vehicle;
  const weaponAttackModes = weapon ? getWeaponAttackModes(weapon) : undefined;
  const isBurst = burstModeSelected || (!!weaponAttackModes && !weaponAttackModes.single && weaponAttackModes.burst);
  // Legacy AP fields and explicit custom attack-mode flags both feed this gate.
  const traitEffects = attackActor ? computeTraitEffects(attackActor) : {};
  const fastShotApplies = fastShotAppliesToSkill(weapon?.skill)
    && !!traitEffects.cannotTargetedShot;
  const weaponCanTarget = vehicleTargeting
    || ((!weapon || !!weaponAttackModes?.targeted) && !specialUnarmedAttack && !fastShotApplies);
  const forceTargetedMode = !!weaponAttackModes?.targeted && !weaponAttackModes.single && !weaponAttackModes.burst;
  const selectedVehicleDamageSystem = weaponCanTarget
    ? selectedVehicleSystem
    : defenderVehiclePerformance?.systems.find(system => system.kind === 'structure') ?? null;
  let effTargetedIdx = !vehicleTargeting && weaponCanTarget ? targetedIdx : 0;
  if (!vehicleTargeting && forceTargetedMode && effTargetedIdx === 0) effTargetedIdx = 1;
  // Sniper scope forces an aimed shot: if no body part is targeted, default to Torso.
  if (modEffects.forcesAimed && weaponCanTarget && effTargetedIdx === 0) effTargetedIdx = 1;
  const targetedOption = TARGETED_OPTIONS[effTargetedIdx];
  const rawTargetedPenalty = vehicleTargeting ? 0
    : isRanged ? targetedOption.ranged : targetedOption.melee;
  // Laser sight negates the aimed-shot to-hit penalty.
  const targetedPenalty = specialUnarmedAttack ? 0 : (modEffects.negatesAimedPenalty ? 0 : rawTargetedPenalty);
  const targetedBodyPart = vehicleTargeting ? null : targetedOption.bodyPart;
  const targetedAimLocation = vehicleTargeting ? null : targetedOption.aimLocation;
  const defenderHandWeaponIds = aimedTargetHandWeaponIds(defender);
  const defenderLeftHandWeaponName = defenderHandWeaponIds.left
    ? allWeapons.find(candidate => candidate.id === defenderHandWeaponIds.left)?.name ?? tr('Weapon')
    : undefined;
  const defenderRightHandWeaponName = defenderHandWeaponIds.right
    ? allWeapons.find(candidate => candidate.id === defenderHandWeaponIds.right)?.name ?? tr('Weapon')
    : undefined;
  // A vehicle attack always aims at a named system; human body-part penalties do not apply.
  const isAimed = vehicleTargeting || (targetedBodyPart !== null && !specialUnarmedAttack);
  const effectiveAttackerSkills = attackActor && attackerSheet
    ? applyCarriedToolSkillBonuses(attackActor, attackerSheet.effectiveSkills, customTools)
    : null;
  const manualNaturalAttack = weapon
    ? attackActor?.naturalAttacks?.find(attack => attack.weaponId === weapon.id)
    : undefined;
  const manualSkillDelta = manualNaturalAttack && attackActor && effectiveAttackerSkills
    ? (effectiveAttackerSkills.unarmed ?? attackActor.skills.unarmed) - attackActor.skills.unarmed
    : 0;
  const baseSkill = manualNaturalAttack
    ? Math.max(0, manualNaturalAttack.hitChance + manualSkillDelta)
    : (effectiveAttackerSkills && weapon)
      ? effectiveAttackerSkills[weapon.skill] ?? 0
      : 0;

  // Perk bonuses
  const defenderRuleWeapon = defender?.equippedWeaponId
    ? allWeapons.find(candidate => candidate.id === defender.equippedWeaponId) ?? null
    : null;
  const defenderWeaponIds = [
    defender?.equippedWeaponId,
    defender?.leftHandWeaponId,
    defender?.rightHandWeaponId,
    ...(defender?.vehicle
      ? (defender.vehicle.weaponSlots ?? vehicleWeaponSlotsFromNames(defender.vehicle.mountedWeapons))
          .map(slot => slot.weaponId)
      : []),
  ].filter((id): id is string => !!id);
  const defenderRuleWeapons = Array.from(new Set(defenderWeaponIds))
    .map(id => allWeapons.find(candidate => candidate.id === id))
    .filter((candidate): candidate is Weapon => !!candidate);
  const defenderRuleArmor = allArmor.filter(armor =>
    armor.id === defender?.equippedBodyArmorId || armor.id === defender?.equippedHelmetId);
  const actionRuleMode = isBurst ? 'burst' : isAimed ? 'targeted' : 'single';
  const customAttackPerkEffects = computeAttackCustomPerkEffects(attackActor, customPerks, {
    selectedWeapon: weapon, allArmor, mode: actionRuleMode,
    defender, defenderWeapon: defenderRuleWeapon, defenderWeapons: defenderRuleWeapons, defenderArmor: defenderRuleArmor,
    campaignChemTags,
  });
  const perkBonuses = computePerkBonuses(attackActor, weapon, isRanged, defender);
  const weaponPerkOwner = attacker?.combatDevice
    ? getWeaponPerkOwner(attacker, characters)
    : attackActor;
  const weaponPerkEffects = computeWeaponPerkEffects(weaponPerkOwner, weapon, getPerkById);
  perkBonuses.notes.push(...weaponPerkEffects.combatNotes);
  perkBonuses.toHit += customAttackPerkEffects.toHit
    + (weapon ? customAttackPerkEffects.skillBonuses[weapon.skill] ?? 0 : 0);
  perkBonuses.damage += customAttackPerkEffects.damage;
  perkBonuses.apDiscount += customAttackPerkEffects.apDiscount;
  perkBonuses.ignoreDT += customAttackPerkEffects.ignoreDT + customModEffects.ignoreDT;

  const customDefenderPerkEffects = computeCustomPerkEffects(defender, customPerks, {
    weapon: defenderRuleWeapon, armor: defenderRuleArmor, mode: actionRuleMode,
    defender, defenderWeapon: defenderRuleWeapon, defenderWeapons: defenderRuleWeapons, defenderArmor: defenderRuleArmor,
    campaignChemTags,
  });
  const defenderRadiationResistance = (defenderSheet?.radiationResistance ?? 0)
    + customDefenderPerkEffects.radiationResistance;

  // Effective magazine size after mods (extended/drum magazines).
  const effectiveMagazine = weapon
    ? Math.round(weapon.magazineSize * (modEffects.magazineMult ?? 1) * customModEffects.magazineMult)
    : 0;

  // Reload AP cost — Speed Loader mod (reloadApOverride) can reduce it.
  const reloadApCost = Math.min(
    modEffects.reloadApOverride ?? AP_COSTS.RELOAD,
    customModEffects.reloadApOverride ?? AP_COSTS.RELOAD,
  );

  // Active-effect (chem) modifiers on attacker & defender (data/effects.ts).
  const defenderEffectMods = defender ? computeEffectModifiers(defender) : null;
  const attackerEffSpecial = attackerSheet?.effectiveSpecial ?? null;
  const defenderEffSpecial = defenderSheet?.effectiveSpecial ?? null;
  const specialUnarmedEligibility = attackActor && specialUnarmedAttack
    ? evaluateEligibility(
        specialUnarmedAttack,
        attackActor.level,
        attackerEffSpecial ?? attackActor.special,
        effectiveAttackerSkills ?? attackActor.skills,
        [],
      )
    : null;
  // Defender-side perk bonuses (Dodger AC, Toughness DR, …) + chem AC mods.
  const builtinDefenderPerkDef = computeDefensivePerkBonuses(defender, weapon?.damageType, getPerkById);
  const defenderPerkDef = {
    ...builtinDefenderPerkDef,
    ac: builtinDefenderPerkDef.ac + customDefenderPerkEffects.armorClass,
    dr: builtinDefenderPerkDef.dr
      + (weapon ? customDefenderPerkEffects.damageResistance[weapon.damageType] ?? 0 : 0),
  };

  // Effective weapon range: base rangeNormal + mod range bonuses
  const effectiveRange = weapon
    ? (weaponPerkEffects.tripodRange ?? weapon.rangeNormal) + modBonuses.range + customAttackPerkEffects.range
    : 0;
  const boardSource = attacker ? boardTokenFor(attacker.id, app.tacticalBoard, characters) : undefined;
  const boardTarget = defender ? boardTokenFor(defender.id, app.tacticalBoard, characters) : undefined;
  const playShotSequence = useCallback((hits: readonly boolean[]) => {
    if (!attackerId || !defenderId) return;
    const fxOwnerId = attackActor?.id ?? attackerId;
    pendingCombatFxRef.current.delete(fxOwnerId);
    const startedAt = Date.now();
    const sequenceId = attackReceipt.current || `shot-${startedAt}`;
    if (shotAnimationTimer.current) clearTimeout(shotAnimationTimer.current);
    if (meleeAnimationTimer.current) clearTimeout(meleeAnimationTimer.current);
    const next = weapon && boardSource && boardTarget
      ? createBoardShotAnimations({
          id: sequenceId,
          attackerId,
          defenderId,
          from: { q: boardSource.q, r: boardSource.r },
          to: { q: boardTarget.q, r: boardTarget.r },
          weapon,
          hits,
          startedAt,
        })
      : [];
    const melee = showBoard && boardSource && boardTarget && isMeleeOrUnarmed
      ? createBoardMeleeAnimation({
          id: `${sequenceId}-melee`,
          attackerId,
          defenderId,
          hit: hits.some(Boolean),
          startedAt,
        })
      : null;
    setMeleeAnimations(melee ? [melee] : []);
    const rangedMotion = boardSource && boardTarget && weapon && isRangedWeapon(weapon)
      ? createBoardRangedMotionAnimations({
          id: sequenceId,
          attackerId,
          defenderId,
          hits,
          startedAt,
          shots: next,
        })
      : [];
    if (attackerId && defenderId) {
      const rangedKind = next[0]?.kind;
      const motion: CombatFxEvent['motion'] = next.length && rangedKind
        ? {
            kind: 'ranged',
            from: { q: boardSource!.q, r: boardSource!.r },
            to: { q: boardTarget!.q, r: boardTarget!.r },
            projectileKind: rangedKind,
            color: next[0].color,
            hits: [...hits],
            startedAt,
            delayMs: 0,
            travelMs: next[0].travelMs,
          }
        : isMeleeOrUnarmed && boardSource && boardTarget
          ? { kind: 'melee', hit: hits.some(Boolean), startedAt }
          : rangedMotion.length
            ? {
                kind: 'rangedMotion',
                hits: [...hits],
                startedAt,
                delayMs: rangedMotion[0].delayMs,
                travelMs: rangedMotion[0].travelMs,
              }
          : undefined;
      const combatFx: CombatFxEvent = {
        id: sequenceId,
        createdAt: startedAt,
        kind: 'attack',
        attackerTokenId: attackerId,
        targetTokenId: defenderId,
        ...(weapon ? {
          weaponSoundProfileId: getCombatWeaponSoundProfileId(weapon, customCombatWeaponSoundProfiles) ?? undefined,
          damageType: weapon.damageType,
        } : {}),
        ...(next[0]?.color ? { projectileColor: next[0].color } : {}),
        outcome: hits.some(Boolean) ? 'hit' : 'miss',
        ...(motion ? { motion } : {}),
      };
      pendingCombatFxRef.current.set(fxOwnerId, combatFx);
      publishLocalCombatFx(combatFx);
    }
    setRangedMotionAnimations(showBoard ? rangedMotion : []);
    if (melee) {
      meleeAnimationTimer.current = setTimeout(() => {
        setMeleeAnimations(current => current[0]?.id === melee.id ? [] : current);
        meleeAnimationTimer.current = null;
      }, meleeAnimationDurationMs() + 40);
    }
    setShotAnimations(next);
    const animationDuration = Math.max(
      next.length ? shotAnimationDurationMs(next) : 0,
      rangedMotionAnimationDurationMs(rangedMotion),
    );
    if (animationDuration > 0) {
      shotAnimationTimer.current = setTimeout(() => {
        setShotAnimations(current => current[0]?.id.startsWith(`${sequenceId}-`) ? [] : current);
        setRangedMotionAnimations(current => current[0]?.id.startsWith(`${sequenceId}-`) ? [] : current);
        shotAnimationTimer.current = null;
      }, animationDuration + 40);
    } else {
      shotAnimationTimer.current = null;
    }
  }, [
    attackerId, defenderId, attackActor, weapon, boardSource, boardTarget, showBoard, isMeleeOrUnarmed,
    publishLocalCombatFx, customCombatWeaponSoundProfiles,
  ]);
  const boardDistance = showBoard && useBoardRange && boardSource && boardTarget
    ? tokenDistance(boardSource, boardTarget, app.tacticalBoard) : null;
  const boardLine = boardDistance !== null && boardSource && boardTarget
    ? boardSightline(boardSource, boardTarget, app.tacticalBoard) : undefined;
  const perceptionRange = Math.max(1, 2 * (attackerInjury?.blind ? 1 : attackerEffSpecial?.perception ?? 5) - 1);
  const statRange = weapon?.skill === 'throwing'
    ? Math.min(
        perceptionRange,
        Math.max(1, 2 * ((attackerEffSpecial?.strength ?? 5) + weaponPerkEffects.throwingRangeStrengthBonus) - 1),
      )
    : perceptionRange;
  const rangeMod = showBoard && useBoardRange
    ? boardDistance !== null && !isMeleeOrUnarmed
      ? -3 * Math.max(0, Math.ceil(boardDistance - Math.max(0, effectiveRange - (doubleShotActive ? 3 : 0)) - statRange))
      : 0
    : manualRangeMod;
  const boardCorridor = boardDistance !== null && boardSource && boardTarget && isBurst
    ? burstCorridor(boardSource, burstFollowup?.aim ?? boardTarget, app.tacticalBoard.grid, Math.ceil((effectiveRange + statRange) / app.tacticalBoard.metersPerCell)) : [];
  const nearerBurstTargets = boardDistance !== null && isBurst && boardSource
    ? characters.filter(c => {
        if (c.id === attackerId || c.id === defenderId || c.inStorage || c.currentHp <= 0 || c.combatDevice) return false;
        const token = boardTokenFor(c.id, app.tacticalBoard, characters);
        return token && token.characterId !== boardSource.characterId && tokenDistance(boardSource, token, app.tacticalBoard) < boardDistance
          && footprint(token, app.tacticalBoard.grid).some(cell => boardCorridor.some(p => cell.q === p.q && cell.r === p.r));
      }) : [];
  const boardAttackBlock = boardLine && !boardLine.clear
      ? `Line of sight is blocked by ${boardLine.blockingObstacleIds.map(id => app.tacticalBoard.obstacles.find(obstacle => obstacle.id === id)?.name ?? id).join(', ')}.`
    : boardDistance !== null && isMeleeOrUnarmed && boardDistance > Math.max(1, effectiveRange)
      ? 'Target is outside melee reach. Move closer before attacking.'
      : !burstFollowup && nearerBurstTargets.length ? `Burst fire must target the nearest combatant in its firing lane: ${nearerBurstTargets.sort((a, b) => tokenDistance(boardSource!, boardTokenFor(a.id, app.tacticalBoard, characters)!, app.tacticalBoard) - tokenDistance(boardSource!, boardTokenFor(b.id, app.tacticalBoard, characters)!, app.tacticalBoard))[0].name}.` : null;
  boardAttackBlockRef.current = boardAttackBlock;
  const occupiedVehicle = attackActor && characters.find(c => !c.inStorage && c.vehicle?.inMotion
    && (c.vehicleCrew?.pilotCharacterId === attackActor.id || c.vehicleCrew?.gunnerCharacterId === attackActor.id));
  const crewAttackPenalty = occupiedVehicle ? (occupiedVehicle.vehicleCrew?.pilotCharacterId === attackActor?.id ? -25 : -10) : 0;

  // ─── Loaded ammo type (data/ammo.ts) ───────────────────────────────────────
  const ammoTypeId = (attacker && weapon)
    ? weaponAmmoOwner?.weaponAmmoStates?.find(a => a.weaponId === weapon.id)?.ammoTypeId
    : undefined;
  const loadedAmmo: AmmoType | null = resolveEquippedAmmoType(weapon, ammoTypeId, allAmmo) ?? null;
  const empAttack = !!weapon?.emp || !!loadedAmmo?.emp;
  const vehicleSystemSelectionValid = !vehicleTargeting
    || (!!selectedVehicleSystem && (!empAttack || isVehicleSystemElectronic(selectedVehicleSystem)));
  useEffect(() => {
    if (vehicleTargeting) setShowModifiers(true);
  }, [defender?.id, vehicleTargeting]);
  const explosiveVehicleAttack = !!weapon && (
    empAttack
    || weapon.damageType === 'explosion'
    || !!loadedAmmo?.components?.some(component => component.type === 'explosion')
    || !!loadedAmmo?.areaEffects?.some(effect => effect.damageType === 'explosion')
  );
  const poisonStreamAmmo = weapon?.id === 'flamer'
    && loadedAmmo?.id === 'flamer_poison_gas_pack'
    && !!loadedAmmo.poison;
  const attackPoisons = defender?.vehicle ? [] : (() => {
    const exposures = poisonExposuresForAttack(weapon, loadedAmmo);
    return [
      ...exposures,
      ...weaponPerkEffects.poisonExposures.filter(poison =>
        !exposures.some(existing => existing.type === poison.type)),
    ].filter(poison => !(poisonStreamAmmo && poison.type === loadedAmmo?.poison?.type));
  })();
  const poisonStreamTargetCharacters = useMemo(() => {
    if (!poisonStreamAmmo || !attacker) return [];
    const targetIds = boardSource && boardTarget
      ? new Set(poisonStreamTargetIds(boardSource, boardTarget, app.tacticalBoard, app.tacticalBoard.tokens))
      : null;
    const candidates = targetIds
      ? characters.filter(character => {
          if (character.inStorage || character.currentHp <= 0 || character.combatDevice || character.vehicle) return false;
          return targetIds.has(character.id);
        })
      : defender && !defender.vehicle && !defender.combatDevice && defender.currentHp > 0
        ? [defender]
        : [];
    return candidates.map(target => {
      const sheet = resolveCombatSheet(
        target, allArmor, true, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, customTools,
      );
      const targetWeaponIds = [
        target.equippedWeaponId,
        target.leftHandWeaponId,
        target.rightHandWeaponId,
      ].filter((id): id is string => !!id);
      const targetWeapons = Array.from(new Set(targetWeaponIds))
        .map(id => allWeapons.find(candidate => candidate.id === id))
        .filter((candidate): candidate is Weapon => !!candidate);
      const targetWeapon = targetWeapons[0] ?? null;
      const targetArmor = allArmor.filter(armor =>
        armor.id === target.equippedBodyArmorId || armor.id === target.equippedHelmetId);
      const targetPerks = computeCustomPerkEffects(target, customPerks, {
        weapon: targetWeapon,
        armor: targetArmor,
        mode: actionRuleMode,
        defender: target,
        defenderWeapon: targetWeapon,
        defenderWeapons: targetWeapons,
        defenderArmor: targetArmor,
        campaignChemTags,
      });
      return {
        id: target.id,
        poisonResistance: (sheet.poisonResistance ?? 0) + targetPerks.poisonResistance,
      } satisfies PoisonStreamTarget;
    });
  }, [
    poisonStreamAmmo,
    attacker?.id,
    boardSource,
    boardTarget,
    app.tacticalBoard,
    characters,
    defender,
    allArmor,
    hardcoreRadiationRules,
    mutantGhoulRadiationRules,
    ghoulRadiationHealingOption,
    customTools,
    allWeapons,
    customPerks,
    actionRuleMode,
    campaignChemTags,
  ]);
  // Only the weapon's compatible ammo may be loaded.
  const compatibleAmmo: AmmoType[] = weapon?.compatibleAmmo
    ? weapon.compatibleAmmo.map(id => getAmmoById(id, allAmmo)).filter((a): a is AmmoType => !!a)
    : [];
  const selectableAmmo = automaticInventoryTrackingEnabled
    ? compatibleAmmo.filter(ammo => getInventoryItemQuantity(attacker?.inventoryItems, 'ammo', ammo.id) > 0)
    : compatibleAmmo;

  // Defender natural protection (creatures like Deathclaws)
  const defenderNatural: NaturalProtection | null = defender
    ? defenderVehiclePerformance
      ? {
          ...(defender.naturalProtection ?? EMPTY_NATURAL_PROTECTION),
          drNormal: defenderVehiclePerformance.damageResistance.normal,
          drLaser: defenderVehiclePerformance.damageResistance.laser,
          drFire: defenderVehiclePerformance.damageResistance.fire,
          drPlasma: defenderVehiclePerformance.damageResistance.plasma,
          drExplosion: defenderVehiclePerformance.damageResistance.explosion,
        }
      : (defender.naturalProtection ?? getCharacterRaceDefinition(defender)?.naturalProtection ?? null)
    : null;

  // Effective defender AC (with tempAC), adjusted for defender position (manual):
  //  Base AC from Agility is reduced when crouching (cap 3) / prone (=1).
  //  We recompute using effective Agility (accounts for crippled limbs) and
  //  subtract the "lost" base-AC when the defender is crouching/prone.
  const defenderPos = defender?.position ?? 'standing';
  // AGI baked into the stored armorClass = base + permanent Gain Agility perks.
  const defenderEffectiveAgi = defenderEffSpecial?.agility ?? 0;
  const injuredAgi = defenderInjury?.effectiveAgility;
  const defenderBaseAgi = Math.max(0, injuredAgi ?? defenderEffectiveAgi);
  const defenderKamikaze = !!defender && (defender.traits ?? []).includes('kamikaze');
  const uprightNaturalAgiAC = defenderKamikaze ? 0 : defenderBaseAgi;
  let defenderPositionalAgiAC = uprightNaturalAgiAC;
  if (defenderPos === 'crouching') defenderPositionalAgiAC = Math.min(uprightNaturalAgiAC, 3);
  else if (defenderPos === 'prone') defenderPositionalAgiAC = Math.min(uprightNaturalAgiAC, 1);
  const defenderAgiAcDelta = uprightNaturalAgiAC - defenderPositionalAgiAC;
  const defenderEffectiveAC = defenderSheet?.armorClass ?? 0;
  const defenderAC = defender
    ? defender.combatDefenseSuppressed
      ? defenderEffectiveAC
      : Math.max(0, defenderEffectiveAC - defenderAgiAcDelta
          + defenderPerkDef.ac + defenderShield.ac)
    : 0;
  const defenderACAffectsHit = specialUnarmedAttack?.armorClassPiercing ? 0 : defenderAC;

  // Blind attacker suffers worst-case darkness penalty (manual light table).
  const blindDarknessPenalty = attackerInjury?.blind ? TOTAL_DARKNESS_PENALTY : 0;
  const boardLightingCondition = app.tacticalBoard.lightingCondition ?? DEFAULT_TACTICAL_LIGHTING_CONDITION;
  const boardMoonPhase = app.tacticalBoard.moonPhase ?? DEFAULT_TACTICAL_MOON_PHASE;
  const mapLightingApplies = !!boardSource;
  const activeLightPenalty = tacticalAttackLightPenalty({
    mappedAttacker: mapLightingApplies,
    manualPenalty: lightPenalty,
    condition: boardLightingCondition,
    moonPhase: boardMoonPhase,
  });
  const boardLightingLabel = TACTICAL_LIGHTING_CONDITIONS.find(option => option.id === boardLightingCondition)?.label
    ?? TACTICAL_LIGHTING_CONDITIONS[0].label;
  const boardMoonLabel = TACTICAL_MOON_PHASES.find(option => option.id === boardMoonPhase);
  const activeLightLabel = mapLightingApplies
    ? `${boardLightingLabel}${boardMoonLabel && boardMoonLabel.penalty > 0 ? ` · ${boardMoonLabel.label} (−${boardMoonLabel.penalty}%)` : ''}`
    : LIGHT_OPTIONS.find(option => option.value === lightPenalty)?.label ?? '—';
  const rawLightPenalty = Math.max(activeLightPenalty, blindDarknessPenalty);

  // Light penalty after Night Vision perk; a night sight or armor optics ignores it entirely.
  const effectiveLightPenalty = modEffects.ignoresLightPenalty || attackerSheet?.ignoresLightPenalties
    ? 0
    : Math.max(0, Math.round(rawLightPenalty * (1 - perkBonuses.lightReduction / 100)));

  // STR requirement penalty
  const effectiveMinStr = weapon ? Math.max(1, weapon.minStr - perkBonuses.strReqReduction) : 0;
  // Uses effective STR (chems like Buffout can raise it past the requirement).
  const attackerStr = attackerEffSpecial?.strength ?? attackActor?.special?.strength ?? 0;
  const strReqPenalty = (attackActor && weapon && attackActor.special)
    ? (attackerStr < effectiveMinStr ? (effectiveMinStr - attackerStr) * 20 : 0)
    : 0;

  // Ammo state
  const ammoState = (attacker && weapon) ? weaponAmmoOwner?.weaponAmmoStates?.find(a => a.weaponId === weapon.id) : null;
  const currentAmmo = ammoState?.currentAmmo ?? effectiveMagazine;
  const hasAmmo = !weapon || weapon.magazineSize === 0 || currentAmmo > 0;

  // ─── Weapon condition (data/condition.ts — FILLED boxes 0..10) ─────────────────
  // conditionBoxes counts FILLED boxes (0 pristine … 10 jammed). Legacy stored
  // values (old 0..5 "remaining") are clamped into range.
  const conditionBoxes = clampConditionBoxes(ammoState?.conditionBoxes ?? 0);
  const weaponBroken = !!weapon && isWeaponJammed(conditionBoxes);
  const conditionPenalty = weapon ? -conditionToHitPenalty(conditionBoxes) : 0; // positive number to subtract

  // Ammo AC modifier lowers the TARGET's AC (manual: AP/HP rounds). acMod is
  // negative for armor-piercing → treat as a positive to-hit adjustment.
  const ammoAccuracyModifier = describeAmmoAccuracyModifier(loadedAmmo);
  const ammoToHitAdjust = ammoAccuracyModifier?.chanceToHitAdjustment ?? 0;
  const vehicleMotionPenalty = vehicleTargetToHitPenalty(defender?.vehicle);

  // One Hander trait: +20% with one-handed weapons, −40% with two-handed.
  const weaponHands = weapon ? getWeaponHands(weapon) : 1;
  const oneHanderToHit = weapon
    ? (weaponHands === 1 ? (traitEffects.oneHandedToHit ?? 0) : (traitEffects.twoHandedToHit ?? 0))
    : 0;

  // CtH formula (weapon-mod to-hit auto-included; condition penalty auto-included)
  const computeCtH = (extraBurstPenalty: number) =>
    Math.max(1, Math.min(99,
      baseSkill
      + rangeMod
      + crewAttackPenalty
      - effectiveLightPenalty
      - defenderACAffectsHit
      - coverPenalty
      + weaponBonus
      + modBonuses.toHit
      - conditionPenalty
      + positionBonus
      - targetedPenalty
      + extraBurstPenalty
      + perkBonuses.toHit
      - strReqPenalty
      + ammoToHitAdjust
      + oneHanderToHit
      + (traitEffects.toHitBonus ?? 0)
      + vehicleMotionPenalty
    ));

  // Double shot: single shot, range −3
  const weaponCanBurst = !!weapon && !specialUnarmedAttack && !!weaponAttackModes?.burst;
  // Reset stale fire-mode/aim selections when switching to a weapon that
  // doesn't support them.
  useEffect(() => {
    if (weapon && !weaponCanBurst && isBurst) setIsBurst(false);
    if (weapon && !weaponCanTarget && targetedIdx !== 0) setTargetedIdx(0);
    if (weapon && forceTargetedMode && targetedIdx === 0) setTargetedIdx(1);
    if (fastShotApplies && targetedIdx !== 0) setTargetedIdx(0);
    if (weaponCanBurst && weapon) setBurstShots(count => Math.max(3, Math.min(weapon.burstLimit, count)));
    else setBurstShots(3);
  }, [weapon?.id, weapon?.burstLimit, weaponCanBurst, weaponCanTarget, forceTargetedMode, fastShotApplies]);
  const effectiveBurstShots = burstFollowup?.remaining ?? (doubleShotActive ? 1 : (isBurst && weaponCanBurst ? burstShots : 1));
  const attackAmmoCost = getAttackAmmoCost(isBurst, doubleShotActive, effectiveBurstShots);
  const attackAmmoCostAtConfirmation = !burstFollowup && weapon && weapon.magazineSize > 0 ? attackAmmoCost : 0;
  const attackerHasAmmoForAttack = currentAmmo >= attackAmmoCostAtConfirmation;
  const burstPenalties = Array.from({ length: effectiveBurstShots }, (_, i) => i === 0 ? 0 : -i * 10);
  const shotChances = burstPenalties.map(p => computeCtH(p));
  // The primary shot's displayed chance and hit roll share this exact value.
  const firstShotChance = shotChances[0] ?? 1;

  const rollTotal = (tensFace !== null && unitsFace !== null) ? percentileRoll(tensFace, unitsFace) : null;

  // ─── Crit chance (manual: baseCritChance = Luck + 5×More Criticals rank) ──────
  // Aimed shots add TARGETED_CRIT_BONUS[bodyPart].
  const attackerBaseCrit = attackActor
    ? calcBaseCritChance(attackerEffSpecial ? { ...attackActor, special: attackerEffSpecial } : attackActor)
    : 0;
  const aimCritBonus = isAimed && targetedBodyPart ? TARGETED_CRIT_BONUS[targetedBodyPart] : 0;
  const specialCritBonus = specialUnarmedAttack?.critBonus ?? 0;
  const rawCritChance = attackerBaseCrit + aimCritBonus + perkBonuses.critChance
    + customAttackPerkEffects.criticalChanceBonus
    + (traitEffects.critChanceBonus ?? 0) + specialCritBonus;
  const helmetHeadCritReduction = isAimed
    && targetedBodyPart === 'head'
    && !!defenderSheet?.helmet
    && defenderSheet.helmet.id !== 'no_helmet'
    ? HELMET_HEAD_CRIT_REDUCTION
    : 0;
  const totalCritChance = applyHelmetHeadCritReduction(
    rawCritChance,
    targetedBodyPart,
    helmetHeadCritReduction > 0,
  );
  const customCriticalChanceBreakdown = customAttackPerkEffects.criticalChanceContributions
    .filter(contribution => contribution.value !== 0)
    .map(contribution => `${contribution.perkName} (${contribution.value > 0 ? '+' : '−'}${Math.abs(contribution.value)}%)`);

  // Perks: Sniper (ranged) / Slayer (melee+unarmed) — on a successful hit, also
  // roll 1d10; if <= Luck the hit is critical. Whether that perk applies here:
  const attackerLuck = attackerEffSpecial?.luck ?? attackActor?.special?.luck ?? 5;
  const sniperApplies = perkRankForWeapon(attacker, 'sniper', weapon) > 0;
  const slayerApplies = perkRankForWeapon(attacker, 'slayer', weapon) > 0;
  // Gunslinger: one-handed ranged weapons crit on a successful Luck roll.
  const gunslingerApplies = perkRankForWeapon(attacker, 'gunslinger', weapon) > 0;
  const luckPerkApplies = sniperApplies || slayerApplies || gunslingerApplies;
  const hasBetterCriticals = !!attackActor && hasPerk(attackActor, 'better_criticals');

  // Shot results
  const resolvedShotChances = physicalHitConfirmed ? shotChances.slice(0, 1) : shotChances;
  const shotResults: ShotResult[] = resolvedShotChances.map((cth, i) => {
    const roll = rollTotal;
    const hit = physicalHitConfirmed ? i === 0 : roll !== null && roll <= cth;
    // Primary shot crit is resolved in rollDice() (needs the luck roll); other
    // burst shots use the crit-chance threshold directly for display.
    const isCrit = i === 0
      ? (hit && primaryIsCrit)
      : resolveAttackCritical({
        hit,
        attackRoll: roll,
        criticalChance: totalCritChance,
        automaticCritical: customAttackPerkEffects.automaticCritical,
      });
    const critFailResult = (manualCritFailConfirmed && i === 0)
      || (!physicalHitConfirmed && !hit && isCritFail);
    const margin = (roll !== null && hit) ? cth - roll : 0;
    return { index: i, chanceToHit: cth, penalty: burstPenalties[i], roll, hit, margin, isCrit, isCritFail: critFailResult };
  });

  const selectedAttackModeAvailable = !weapon || (doubleShotActive
    ? weapon.isDoubleShot
    : isBurst
      ? !!weaponAttackModes?.burst
      : isAimed
        ? (vehicleTargeting || !!weaponAttackModes?.targeted)
        : !!weaponAttackModes?.single);
  const canConfigureAttack = !!(attacker && !attacker.combatDevice && defender && weapon
    && (!attacker.vehicle || vehicleGunner) && selectedAttackModeAvailable);
  const canRoll = canConfigureAttack && vehicleSystemSelectionValid;
  const attackResolved = rollTotal !== null || physicalHitConfirmed || manualCritFailConfirmed;
  const areaDamageProfiles = useMemo(() => [
    ...getBuiltInAreaDamageProfiles(missingExplosiveBlastZoneHouseRule),
    ...createCustomAmmoAreaDamageProfiles(allAmmo),
    ...createCustomWeaponAreaDamageProfiles(allWeapons),
  ], [missingExplosiveBlastZoneHouseRule, allAmmo, allWeapons]);
  const deviceBlastProfileIds = useMemo(() => {
    const profileIds: Record<string, string> = {};
    for (const character of characters) {
      if (!character.combatDevice) continue;
      const deviceWeapon = allWeapons.find(candidate => candidate.id === character.combatDevice?.weaponId);
      if (!deviceWeapon) continue;
      const deviceAreaAttack = getWeaponAreaAttack(deviceWeapon);
      if (!deviceAreaAttack) continue;
      const profileId = deviceAreaAttack.profileId ?? (deviceWeapon.areaAttackProfileId
        ? `trap:${deviceWeapon.areaAttackProfileId}`
        : `trap:custom-${deviceWeapon.id}`);
      if (areaDamageProfiles.some(profile => profile.id === profileId)) {
        profileIds[character.id] = profileId;
      }
    }
    return profileIds;
  }, [characters, allWeapons, areaDamageProfiles]);
  const explosiveAmmoAreaProfile = loadedAmmo
    ? areaDamageProfiles.find(profile => profile.id === `ammo:${loadedAmmo.id}`
      && profile.effects.some(effect => ['explosion', 'fragmentation', 'concussion'].includes(effect.kind)))
    : undefined;
  const explosiveAmmoTargetZones = useMemo(() => {
    if (!explosiveAmmoAreaProfile || !defender) return {};
    const defenderVehicle = findVehicleCrewAssignment(characters, defender.id)?.vehicle;
    const impactToken = app.tacticalBoard.tokens.find(token => token.characterId === defender.id)
      ?? (defenderVehicle
        ? app.tacticalBoard.tokens.find(token => token.characterId === defenderVehicle.id)
        : undefined);
    if (!impactToken) return {};
    const zones = buildAreaDamageZones(explosiveAmmoAreaProfile, app.areaProfileRangeOverrides, {});
    if (!zones.length) return {};
    const availableTokens = app.tacticalBoard.tokens.filter(token => {
      const target = characters.find(character => character.id === token.characterId);
      return !!target && !target.inStorage && target.currentHp > 0 && !target.combatDevice;
    });
    const unfilteredAssignments = autoAssignBlastTargets(
      app.tacticalBoard,
      zones,
      { q: impactToken.q, r: impactToken.r },
      availableTokens,
    );
    const assignments = Object.fromEntries(
      Object.entries(unfilteredAssignments).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
    if (!assignments[defender.id]) assignments[defender.id] = zones[0]!.id;
    return assignments;
  }, [
    explosiveAmmoAreaProfile,
    defender?.id,
    app.tacticalBoard,
    app.areaProfileRangeOverrides,
    characters,
  ]);
  const explosiveAmmoSplashTargetIds = Object.keys(explosiveAmmoTargetZones)
    .filter(id => id !== defender?.id);
  const explosiveAmmoAutoAttackKey = attacker && defender && weapon && loadedAmmo
    ? `${attacker.id}:${defender.id}:${weapon.id}:${loadedAmmo.id}:${rollTotal ?? 'manual'}:${shotResults.length}`
    : null;
  const explosiveAmmoSplashResolutionPending = attackResolved
    && shotResults.some(result => result.hit)
    && !!explosiveAmmoAreaProfile
    && explosiveAmmoSplashTargetIds.length > 0
    && (!isBurst || burstMode === 'complex');
  const explosiveAmmoSplashPopupRequired = explosiveAmmoSplashResolutionPending
    && explosiveAmmoAutoAttackKey !== null
    && dismissedExplosiveAmmoPopupKey !== explosiveAmmoAutoAttackKey;

  useEffect(() => {
    if (!attackResolved) {
      explosiveAmmoAutoPopupKeyRef.current = null;
      setDismissedExplosiveAmmoPopupKey(current => current === null ? current : null);
      return;
    }
    if (!explosiveAmmoSplashResolutionPending || !explosiveAmmoAreaProfile || !defender || !attacker || !weapon || !explosiveAmmoAutoAttackKey || showAreaAttack) return;
    const key = explosiveAmmoAutoAttackKey;
    if (explosiveAmmoAutoPopupKeyRef.current === key) return;
    explosiveAmmoAutoPopupKeyRef.current = key;
    setAreaAttackPreset({
      kind: explosiveAmmoAreaProfile.effects[0]!.kind,
      rawDamage: 0,
      profileId: explosiveAmmoAreaProfile.id,
      targetZones: explosiveAmmoTargetZones,
      directHitTargetId: defender.id,
      ...(explosiveAmmoAreaProfile.emp ? { emp: true } : {}),
      ...(explosiveAmmoAreaProfile.nonBiologicalOnly ? { nonBiologicalOnly: true } : {}),
    });
    setShowAreaAttack(true);
  }, [
    attackResolved,
    explosiveAmmoSplashResolutionPending,
    explosiveAmmoAutoAttackKey,
    explosiveAmmoAreaProfile,
    explosiveAmmoTargetZones,
    defender,
    attacker,
    weapon,
    showAreaAttack,
  ]);

  // ─── AP cost (per-weapon apSingle/apTargeted/apBurst; fallback AP_COSTS) ───────
  const wSingle = weapon?.apSingle ?? AP_COSTS.ATTACK_SINGLE;
  const wTargeted = weapon === null ? AP_COSTS.ATTACK_AIMED
    : (weapon.apTargeted === undefined ? AP_COSTS.ATTACK_AIMED : weapon.apTargeted); // null = cannot target
  const wBurst = weapon === null ? AP_COSTS.ATTACK_BURST
    : (weapon.apBurst === undefined ? AP_COSTS.ATTACK_BURST : weapon.apBurst); // null = no burst
  const canSingle = !!weaponAttackModes?.single;
  const canTarget = vehicleTargeting
    || (wTargeted !== null && !!weaponAttackModes?.targeted && !specialUnarmedAttack && !fastShotApplies);
  const canBurst = wBurst !== null && !!weaponAttackModes?.burst && !specialUnarmedAttack;

  const baseAPCost = specialUnarmedAttack
    ? specialUnarmedAttack.ap
    : doubleShotActive
      ? AP_COSTS.ATTACK_DOUBLE_SHOT
      : (isBurst && canBurst)
        ? (wBurst as number)
        : (isAimed && canTarget)
          ? (vehicleTargeting
              ? (wTargeted ?? wSingle)
              : targetedShotApCost(wSingle, wTargeted, targetedBodyPart !== null))
          : wSingle;
  const traitAPDelta = (traitEffects.attackAPPenalty ?? 0) - (fastShotApplies ? (traitEffects.attackAPDiscount ?? 0) : 0);
  const effectiveAPCost = calculateAttackApCost({
    baseCost: baseAPCost,
    traitDelta: traitAPDelta,
    perkDiscount: perkBonuses.apDiscount,
    weaponModDiscount: customModEffects.apDiscount,
    burstDiscount: perkBonuses.burstApDiscount,
    isBurst,
    burstFollowup: !!burstFollowup,
  });
  const aimedAttackAPCost = calculateAttackApCost({
    baseCost: specialUnarmedAttack
      ? specialUnarmedAttack.ap
      : vehicleTargeting
        ? (wTargeted ?? wSingle)
        : targetedShotApCost(wSingle, wTargeted, true),
    traitDelta: traitAPDelta,
    perkDiscount: perkBonuses.apDiscount,
    weaponModDiscount: customModEffects.apDiscount,
    burstDiscount: perkBonuses.burstApDiscount,
    isBurst: false,
    burstFollowup: false,
  });
  const attackerHasAP = (attackActor?.currentAP ?? 0) >= effectiveAPCost;
  const attackOutcomeReady = apSpent || rollTotal !== null || physicalHitConfirmed || manualCritFailConfirmed || !!burstFollowup;
  const attackRollReady = apSpent || !!burstFollowup;
  useEffect(() => {
    if (burstFollowup && (attackerId !== burstFollowup.attackerId || weapon?.id !== burstFollowup.weaponId || defenderId !== burstFollowup.targetId || !isBurst)) {
      setBurstFollowup(null); followupUsedRef.current = false;
    }
  }, [attackerId, defenderId, weapon?.id, isBurst, burstFollowup]);

  // Weapon-usability warnings from injuries (manual):
  //  • Both arms crippled → cannot use any weapon.
  //  • One arm crippled → one-handed weapons only. A two-handed weapon with a
  //    sling mod can still be used one-handed.
  const cannotUseWeapons = !!attackerInjury?.cannotUseWeapons;
  const twoHandedBlocked = !!attackerInjury?.cannotUseTwoHanded
    && !!weapon && weaponHands === 2 && !modEffects.sling;
  // Prone attacker cannot make melee/unarmed attacks (manual).
  const proneMeleeBlocked = attackerPos === 'prone' && isMeleeOrUnarmed;

  // Streamlined burst params
  const roundedCtH = (() => {
    const cth = firstShotChance;
    if (!weapon) return cth;
    const isMinigun = weapon.burstLimit >= 10;
    if (burstShots <= 5 || isMinigun) return Math.ceil(cth / 10) * 10;
    return Math.floor(cth / 10) * 10;
  })();
  const streamlinedHitThreshold = Math.floor(roundedCtH / 10);

  useEffect(() => {
    const streamlinedOutcome = isBurst && burstMode === 'streamlined' && streamlinedRolled;
    if (!attackResolved && !streamlinedOutcome) return;

    const receipt = attackReceipt.current;
    if (!receipt || outcomeSoundReceiptRef.current === receipt) return;
    outcomeSoundReceiptRef.current = receipt;

    const kind = streamlinedOutcome
      ? (streamlinedDice.some(die => die > 0 && die <= streamlinedHitThreshold) ? null : 'miss')
      : getCombatOutcomeSoundKind(shotResults);
    if (kind) {
      requestCombatOutcomeSound(
        kind,
        combatOutcomeSoundPlayers,
        () => combatSoundsEnabledRef.current,
        () => combatEffectsVolumeRef.current,
      );
    }
  }, [
    attackResolved,
    isBurst,
    burstMode,
    streamlinedRolled,
    streamlinedDice,
    streamlinedHitThreshold,
    shotResults,
    combatMissPlayer,
    combatCriticalHitPlayer,
  ]);

  // Reset the full per-attack state (dice + crit + damage + AP flags). Used by
  // ATTACK AGAIN and the change-of-config effect below. Keeps attacker/defender/
  // weapon/modifier selections intact.
  const resetAttackState = useCallback(() => {
    beginAttack();
    setRolling(false);
    setTensFace(null);
    setUnitsFace(null);
    setPhysicalHitConfirmed(false);
    setShotDamages(null);
    setDamageApplied(false);
    setPrimaryIsCrit(false);
    setAimedCritTargetKey(null);
    setAimedCritApplied(false);
    setAimedCritNotes([]);
    setShowCritModal(false);
    setCritTableEntry(null);
    setCritEffectNotes([]);
    setIsCritFail(false);
    setManualCritFailConfirmed(false);
    setShowCritFailModal(false);
    setCritFailEntry(null);
    setCritFailNotes([]);
    setApSpent(false);
    setStreamlinedDice([]);
    setStreamlinedRolled(false);
    setStreamlinedDmgResult(null);
  }, []);

  // Reset on combatant/weapon/config change. NOTE: tensFace/unitsFace are NOT
  // deps here — rollDice() sets the crit state right after setting the dice, so
  // including them would wipe primaryIsCrit/aimedCritTargetKey before damage is rolled.
  useEffect(() => {
    resetAttackState();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attackerId, defenderId, weapon?.id, isBurst, burstShots, burstMode, doubleShotActive,
      rangeMod, activeLightPenalty, coverPenalty, weaponBonus, targetedIdx, specialUnarmedAttackId]);

  useEffect(() => {
    setIsBurst(false); setBurstShots(3); setTargetedIdx(0);
    setDoubleShotActive(false); setStreamlinedDice([]); setStreamlinedRolled(false); setStreamlinedDmgResult(null);
    setSpecialUnarmedAttackId(null);
    setAttackWeaponId(null);
    setDamageOverride('');
  }, [attackerId]);

  // If equipment changes and the selected session weapon is no longer held,
  // return to the character's active weapon.
  useEffect(() => {
    if (attackWeaponId && !attackCandidates.some(candidate => candidate.id === attackWeaponId)) {
      setAttackWeaponId(null);
    }
  }, [attackWeaponId, attackCandidates]);

  // Entering a vehicle gunner seat selects a vehicle-owned mounted weapon for
  // that character's combat HUD without changing their carried equipment.
  useEffect(() => {
    const currentLoadouts = new Map<string, string>();
    for (const vehicleCharacter of characters) {
      const gunnerId = vehicleCharacter.vehicleCrew?.gunnerCharacterId;
      if (!vehicleCharacter.vehicle || vehicleCharacter.inStorage || !gunnerId) continue;
      const mounts = resolveMountedVehicleWeaponChoices(
        vehicleCharacter.vehicle,
        [...allWeapons, ...BUILT_IN_VEHICLE_WEAPONS],
        vehicleCharacter.vehicleCrew?.gunnerWeaponSlotIds,
      );
      const signature = `${vehicleCharacter.id}:${mounts.map(({ mount, weapon: mountedWeapon }) => `${mount.id}:${mountedWeapon.id}`).join('|')}`;
      currentLoadouts.set(gunnerId, signature);
      if (previousGunnerLoadoutsRef.current.get(gunnerId) === signature || !mounts[0]) continue;

      const mountedWeaponId = mounts[0].weapon.id;
      setPreviewAttackWeaponIds(current => ({ ...current, [gunnerId]: mountedWeaponId }));
      if (attacker?.id === gunnerId) {
        setAttackWeaponId(mountedWeaponId);
        resetAttackState();
      }
    }
    previousGunnerLoadoutsRef.current = currentLoadouts;
  }, [characters, allWeapons, attacker?.id, resetAttackState]);

  useEffect(() => {
    if (!canUseSpecialUnarmed) {
      setSpecialUnarmedAttackId(null);
      setShowSpecialUnarmedPicker(false);
    }
  }, [canUseSpecialUnarmed]);

  // Clear only the combat role whose character is no longer active. Functional
  // updates preserve the other role's latest selection if it changed meanwhile.
  useEffect(() => {
    const activeCharacterIds = new Set(characters.filter(character => !character.inStorage).map(character => character.id));
    setAttackerId(current => current && !activeCharacterIds.has(current) ? null : current);
    setDefenderId(current => current && !activeCharacterIds.has(current) ? null : current);
    if (!defenderId || !activeCharacterIds.has(defenderId)
      || !characters.some(character => character.id === defenderId && !!character.vehicle)) {
      setShowVehicleSystemPicker(false);
    }
    setSelectedVehicleSystemSelection(current =>
      current && !activeCharacterIds.has(current.defenderId) ? null : current,
    );
  }, [characters, defenderId]);

  // Auto-switch the attacker to the active initiative entry's character while combat is active.
  // The user can still manually change the attacker afterwards.
  useEffect(() => {
    if (!combatActive || !activeEntryId) return;
    const activeEntry = initiativeEntries.find(e => e.id === activeEntryId);
    const cid = activeEntry?.characterId;
    if (cid && cid !== attackerId && characters.some(c => c.id === cid && !c.inStorage)) {
      setAttackerId(cid);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEntryId, combatActive]);

  // Prevent the same character being both attacker and defender.
  useEffect(() => {
    if (attackerId && defenderId && attackerId === defenderId) setDefenderId(null);
  }, [attackerId, defenderId]);

  const recordAttackAttempt = useCallback((modeOverride?: string) => {
    if (!attacker || !defender) return;
    attackOutcomeLoggedRef.current = false;
    const mode = modeOverride ?? (isBurst
      ? 'burst'
      : doubleShotActive
        ? 'double-shot'
        : isAimed
          ? 'targeted'
          : 'single');
    const id = app.addCombatLogEntry(
      appendApSpentToCombatLog(
        `${attacker.name} attacks ${defender.name} with ${weapon?.name ?? 'Unarmed attack'} (${mode})...`,
        effectiveAPCost,
      ),
      'attack',
      attacker.id,
      defender.id,
    );
    attackAttemptLogRef.current = {
      id,
      mode,
      apSpent: effectiveAPCost,
      attackerName: attacker.name,
      defenderName: defender.name,
      weaponName: weapon?.name,
    };
  }, [app.addCombatLogEntry, attacker, defender, weapon, isBurst, doubleShotActive, isAimed, effectiveAPCost]);

  const updateAttackAttemptWithCritical = useCallback((
    criticalKind: 'hit' | 'failure',
    criticalTitle: string,
    outcome: string,
  ) => {
    const attempt = attackAttemptLogRef.current;
    if (!attempt?.id) return false;
    const updated = app.updateCombatLogEntry(attempt.id, formatCriticalAttackLogText({
      attackerName: attempt.attackerName,
      defenderName: attempt.defenderName,
      weaponName: attempt.weaponName,
      mode: attempt.mode,
      criticalKind,
      criticalTitle,
      outcome,
      apSpent: attempt.apSpent,
    }));
    if (updated) criticalEffectLoggedRef.current = true;
    attackAttemptLogRef.current = null;
    return updated;
  }, [app.updateCombatLogEntry]);

  const recordAttackOutcome = useCallback((
    outcome: string,
    damage: number,
    additionalDamage: string[] = [],
    apSpent?: number,
  ) => {
    if (attackOutcomeLoggedRef.current || !attacker || !defender) return;
    attackOutcomeLoggedRef.current = true;
    const damageTypes = [...new Set([
      weapon?.damageType,
      ...(loadedAmmo?.components ?? [])
        .filter(component => component.type !== 'radiation')
        .map(component => component.type),
    ].filter(value => typeof value === 'string' && !!value))];
    const damageTypeLabel = damageTypes.length ? damageTypes.join(' / ') : 'normal';
    const damageText = [
      `${damage} ${damageTypeLabel} damage`,
      ...additionalDamage.filter(Boolean),
    ].join(' + ');
    app.addCombatLogEntry(
      appendApSpentToCombatLog(
        `${attacker.name} ${outcome}! ${defender.name} takes ${damageText}!`,
        apSpent,
      ),
      'damage',
      attacker.id,
      defender.id,
    );
  }, [app.addCombatLogEntry, attacker, defender, weapon, loadedAmmo]);

  useEffect(() => {
    if (!attackResolved || !isBurst || burstMode === 'streamlined' || shotResults.length === 0) return;
    if (shotResults.some(shot => shot.hit) || isCritFail) return;
    recordAttackOutcome('misses', 0);
  }, [attackResolved, isBurst, burstMode, shotResults, isCritFail, recordAttackOutcome]);

  const rollDice = useCallback(() => {
    if (boardAttackBlockRef.current) { notify('Board targeting', boardAttackBlockRef.current); return; }
    if (burstFollowup && followupUsedRef.current) { notify('Burst follow-up', 'These rounds have already been resolved against this target. Continue to the next target or finish the burst.'); return; }
    if (!attackRollReady) { notify('Confirm Attack First', 'Confirm the attack to spend AP and ammunition before rolling.'); return; }
    if (weaponBroken) {
      if (Platform.OS === 'web') { void pipBoyDialog.alert('', 'Weapon jammed/broken! Repair before firing.'); }
      else Alert.alert('Weapon Broken', 'This weapon is jammed/broken and cannot fire until repaired.');
      return;
    }
    recordAttackAttempt(burstFollowup ? 'burst follow-up' : undefined);
    if (burstFollowup) { followupUsedRef.current = true; setBurstFollowup({ ...burstFollowup, used: true }); }
    const skillIsTagged = !burstFollowup && !!attacker && !!weapon && (
      attacker.taggedSkills.includes(weapon.skill)
      || attacker.perks.some(perk => perk.bonusTaggedSkill === weapon.skill)
    );
    if (attacker && weapon && skillIsTagged && (attacker.traits ?? []).includes('beta_software')) {
      const luckTens = rollD10();
      const luckUnits = rollD10();
      const luckRoll = percentileRoll(luckTens, luckUnits);
      if (luckRoll > attacker.special.luck * 10) {
        const apLost = attacker.currentAP;
        setTensFace(luckTens);
        setUnitsFace(luckUnits);
        setShotDamages(null);
        setDamageApplied(false);
        setPrimaryIsCrit(false);
        setIsCritFail(false);
        setShowCritFailModal(false);
        if (apLost > 0) spendAP(attacker.id, apLost);
        notify('Beta Software Check Failed', `Luck check ${luckRoll} exceeded ${attacker.special.luck * 10}. The tagged-skill action fails and all remaining AP are lost.`);
        recordAttackOutcome('fails the Beta Software check and loses all remaining AP', 0, [], apLost);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        return;
      }
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (!burstFollowup && attackActor) app.recordTacticalAttack(attackActor.id);
    if (!burstFollowup) playCombatAttackSounds(
      getCombatAttackSoundFamily(weapon, isMeleeOrUnarmed),
      getCombatAttackSoundShotCount({ isBurst: isBurst && weaponCanBurst, burstShots, doubleShotActive }),
      weapon,
    );
    setRolling(true);
    setPhysicalHitConfirmed(false);
    const t = rollD10(); const u = rollD10();
    beginAttack();
    setTensFace(t); setUnitsFace(u);
    setShotDamages(null); setDamageApplied(false);
    setPrimaryIsCrit(false); setAimedCritTargetKey(null); setAimedCritApplied(false); setAimedCritNotes([]);
    setShowCritModal(false); setCritTableEntry(null); setCritEffectNotes([]);
    setIsCritFail(false); setManualCritFailConfirmed(false); setShowCritFailModal(false); setCritFailEntry(null); setCritFailNotes([]);
    setDivineFavorRoll(null);
    setApSpent(false);
    const roll = percentileRoll(t, u);
    const hitSuccess = roll <= firstShotChance;
    const projectileHits = isBurst && weaponCanBurst
      ? shotChances.map(chance => roll <= chance)
      : doubleShotActive
        ? [hitSuccess, hitSuccess]
        : [hitSuccess];
    playShotSequence(projectileHits);

    // ─── Manual critical check ──────────────────────────────────────────────────
    // On a successful hit, it's critical if roll <= critChance. Sniper/Slayer:
    // on a successful hit, also roll 1d10; if <= Luck the hit is critical.
    let awaitingDivineFavor = false;
    let criticalFailure = false;
    let criticalHit = false;
    if (hitSuccess) {
      const isCrit = resolveAttackCritical({
        hit: true,
        attackRoll: roll,
        criticalChance: totalCritChance,
        automaticCritical: customAttackPerkEffects.automaticCritical,
        luckRollApplies: luckPerkApplies || customAttackPerkEffects.criticalOnLuckRoll,
        luck: attackerLuck,
        rollLuck: rollD10,
      });
      if (isCrit) {
        criticalHit = true;
        setPrimaryIsCrit(true);
        if (isAimed && targetedBodyPart) {
          // Aimed crit: apply TARGETED_CRIT_EFFECTS[bodyPart].
          setAimedCritTargetKey(TARGETED_OPTIONS[effTargetedIdx].aimLocation);
        } else {
          // Non-aimed crit: open the critical-hit table modal.
          setShowCritModal(true);
        }
      }
    } else if (attacker?.perks.some(perk => perk.perkId === 'divine_favor')
      && !attacker.perkTrackers?.divine_favor?.used) {
      setDivineFavorRoll({ roll, tens: t, units: u });
      awaitingDivineFavor = true;
    } else if (isCriticalFailureRoll(
      roll,
      characters.some(character => !character.inStorage && (character.traits ?? []).includes('jinxed')),
      Math.random(),
    )) {
      // Critical Failure (manual p.31): a miss with roll 97-100 opens the
      // Critical Failure Table. The old auto-jam is replaced by the table flow
      // (result 2 = Weapon Jammed applies the jam via rollCritFailTable).
      setIsCritFail(true);
      setShowCritFailModal(true);
      criticalFailure = true;
    }
    if (attacker && defender && weapon && attackActor) {
      const resultSummary = isBurst
        ? `${attacker.name} fires ${weapon.name}: roll ${roll} vs ${firstShotChance}%, ${projectileHits.filter(Boolean).length}/${projectileHits.length} burst shots hit`
        : `${attacker.name} attacks ${defender.name} with ${weapon.name}: roll ${roll} vs ${firstShotChance}% — ${hitSuccess ? criticalHit ? 'critical hit' : 'hit' : criticalFailure ? 'critical failure' : 'miss'}`;
      void submitOnlineCombatIntent({
        characterId: attackActor.id,
        kind: 'attack',
        stage: 'result',
        summary: resultSummary,
        apCost: 0,
        targetCharacterId: defender.id,
      });
    }
    if (!hitSuccess && !awaitingDivineFavor && !criticalFailure && !isBurst) {
      recordAttackOutcome('misses', 0);
    }

    setTimeout(() => setRolling(false), 350);
  }, [weaponBroken, attacker, attackActor, defender, weapon, shotChances, firstShotChance, totalCritChance, isAimed, targetedBodyPart,
      luckPerkApplies, customAttackPerkEffects.criticalOnLuckRoll, customAttackPerkEffects.automaticCritical,
      attackerLuck, spendAP, playCombatAttackSounds, attackRollReady,
      isMeleeOrUnarmed, isBurst, weaponCanBurst, burstShots, doubleShotActive, characters, burstFollowup, effectiveBurstShots, currentAmmo, attackAmmoCost,
      playShotSequence, recordAttackAttempt, recordAttackOutcome, submitOnlineCombatIntent]);

  const rollDiceFromVisualizer = useCallback(() => {
    rollDice();
    setVisualizerAttackRollRequest(request => request + 1);
  }, [rollDice]);

  const resolveDivineFavorChoice = useCallback((useFavor: boolean) => {
    const pending = divineFavorRoll;
    setDivineFavorRoll(null);
    if (!pending || !attacker) return;
    const jinxedPresent = characters.some(character =>
      !character.inStorage && (character.traits ?? []).includes('jinxed'));
    if (!useFavor) {
      if (isCriticalFailureRoll(pending.roll, jinxedPresent, Math.random())) {
        setIsCritFail(true);
        setShowCritFailModal(true);
      } else recordAttackOutcome('misses', 0);
      return;
    }

    updateCharacter({
      ...attacker,
      perkTrackers: {
        ...(attacker.perkTrackers ?? {}),
        divine_favor: { ...attacker.perkTrackers?.divine_favor, used: true },
      },
    });
    const t = rollD10();
    const u = rollD10();
    const roll = percentileRoll(t, u);
    setTensFace(t);
    setUnitsFace(u);
    setIsCritFail(false);
    setShowCritFailModal(false);
    setCritFailEntry(null);
    setCritFailNotes([]);
    setPrimaryIsCrit(false);
    setAimedCritTargetKey(null);
    setAimedCritApplied(false);
    setAimedCritNotes([]);
    setShowCritModal(false);
    setCritTableEntry(null);
    setCritEffectNotes([]);
    if (roll <= firstShotChance) {
      const isCrit = resolveAttackCritical({
        hit: true,
        attackRoll: roll,
        criticalChance: totalCritChance,
        automaticCritical: customAttackPerkEffects.automaticCritical,
        luckRollApplies: luckPerkApplies || customAttackPerkEffects.criticalOnLuckRoll,
        luck: attackerLuck,
        rollLuck: rollD10,
      });
      if (isCrit) {
        setPrimaryIsCrit(true);
        if (isAimed && targetedBodyPart) setAimedCritTargetKey(TARGETED_OPTIONS[effTargetedIdx].aimLocation);
        else setShowCritModal(true);
      }
    } else if (isCriticalFailureRoll(roll, jinxedPresent, Math.random())) {
      setIsCritFail(true);
      setShowCritFailModal(true);
    } else recordAttackOutcome('misses', 0);
  }, [divineFavorRoll, attacker, characters, updateCharacter, shotChances, firstShotChance, totalCritChance,
    luckPerkApplies, customAttackPerkEffects.criticalOnLuckRoll, customAttackPerkEffects.automaticCritical,
    attackerLuck, isAimed, targetedBodyPart, recordAttackOutcome]);

  const confirmPhysicalHit = useCallback(() => {
    if (boardAttackBlockRef.current) { notify('Board targeting', boardAttackBlockRef.current); return; }
    if (!attackOutcomeReady) { notify('Confirm Attack First', 'Confirm the attack to spend AP and ammunition before resolving it.'); return; }
    if (isBurst) return;
    if (weaponBroken) {
      notify('Weapon Broken', 'This weapon is jammed/broken and cannot attack until repaired.');
      return;
    }
    recordAttackAttempt();
    if (attackActor) app.recordTacticalAttack(attackActor.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setTensFace(null);
    setUnitsFace(null);
    setPhysicalHitConfirmed(true);
    beginAttack();
    playShotSequence(doubleShotActive ? [true, true] : [true]);
    setShotDamages(null);
    setDamageApplied(false);
    const isCustomCritical = resolveManualPhysicalHitCritical({
      automaticCritical: customAttackPerkEffects.automaticCritical,
      luckRollApplies: customAttackPerkEffects.criticalOnLuckRoll,
      luck: attackerLuck,
      rollLuck: rollD10,
    });
    setPrimaryIsCrit(isCustomCritical);
    setAimedCritTargetKey(isCustomCritical && isAimed ? TARGETED_OPTIONS[effTargetedIdx].aimLocation : null);
    setAimedCritApplied(false);
    setAimedCritNotes([]);
    setShowCritModal(isCustomCritical && !isAimed);
    setCritTableEntry(null);
    setCritEffectNotes([]);
    setIsCritFail(false);
    setManualCritFailConfirmed(false);
    setShowCritFailModal(false);
    setCritFailEntry(null);
    setCritFailNotes([]);
    setApSpent(false);
  }, [isBurst, weaponBroken, attacker, weapon,
    customAttackPerkEffects.automaticCritical, customAttackPerkEffects.criticalOnLuckRoll,
    attackerLuck, isAimed, targetedBodyPart, effTargetedIdx, doubleShotActive, playShotSequence,
    recordAttackAttempt, attackOutcomeReady, rollD10]);

  const confirmManualCritical = useCallback((outcome: 'hit' | 'fail') => {
    if (boardAttackBlockRef.current) { notify('Board targeting', boardAttackBlockRef.current); return; }
    if (!attackOutcomeReady) { notify('Confirm Attack First', 'Confirm the attack to spend AP and ammunition before resolving it.'); return; }
    if (isBurst) return;
    if (weaponBroken) {
      notify('Weapon Broken', 'This weapon is jammed/broken and cannot attack until repaired.');
      return;
    }
    recordAttackAttempt(outcome === 'fail' ? 'manual critical failure' : 'manual critical hit');
    if (attackActor) app.recordTacticalAttack(attackActor.id);
    const confirmsHit = outcome === 'hit';
    beginAttack();
    playShotSequence(confirmsHit ? (doubleShotActive ? [true, true] : [true]) : [false]);
    if (attacker && defender && weapon && attackActor) {
      void submitOnlineCombatIntent({
        characterId: attackActor.id,
        kind: 'attack',
        stage: 'result',
        summary: `${attacker.name} resolves a manual critical ${confirmsHit ? 'hit' : 'failure'} against ${defender.name} with ${weapon.name}`,
        apCost: 0,
        targetCharacterId: defender.id,
      });
    }
    Haptics.notificationAsync(
      confirmsHit
        ? Haptics.NotificationFeedbackType.Success
        : Haptics.NotificationFeedbackType.Error,
    );
    setTensFace(null);
    setUnitsFace(null);
    setPhysicalHitConfirmed(confirmsHit);
    setManualCritFailConfirmed(!confirmsHit);
    setShotDamages(null);
    setDamageApplied(false);
    setPrimaryIsCrit(confirmsHit);
    // Explicit critical-hit confirmation always uses the selectable table.
    setAimedCritTargetKey(null);
    setAimedCritApplied(false);
    setAimedCritNotes([]);
    setShowCritModal(confirmsHit);
    setCritTableEntry(null);
    setCritEffectNotes([]);
    setIsCritFail(!confirmsHit);
    setShowCritFailModal(!confirmsHit);
    setCritFailEntry(null);
    setCritFailNotes([]);
    setApSpent(false);
  }, [isBurst, weaponBroken, attacker, weapon,
    defender, attackActor, doubleShotActive, playShotSequence, recordAttackAttempt, recordAttackOutcome,
    app.recordTacticalAttack, attackOutcomeReady, submitOnlineCombatIntent]);

  const rollStreamlined = useCallback(() => {
    if (boardAttackBlockRef.current) { notify('Board targeting', boardAttackBlockRef.current); return; }
    if (burstFollowup && followupUsedRef.current) { notify('Burst follow-up', 'These rounds have already been resolved against this target. Continue to the next target or finish the burst.'); return; }
    if (!attackRollReady) { notify('Confirm Attack First', 'Confirm the attack to spend AP and ammunition before rolling.'); return; }
    if (weaponBroken) {
      notify('Weapon Broken', 'This weapon is jammed/broken and cannot fire until repaired.');
      return;
    }
    recordAttackAttempt(burstFollowup ? 'burst follow-up' : undefined);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (!burstFollowup && attackActor) app.recordTacticalAttack(attackActor.id);
    if (burstFollowup) { followupUsedRef.current = true; setBurstFollowup({ ...burstFollowup, used: true }); }
    if (!burstFollowup) playCombatAttackSounds(
      getCombatAttackSoundFamily(weapon, isMeleeOrUnarmed),
      getCombatAttackSoundShotCount({ isBurst: true, burstShots, doubleShotActive: false }),
      weapon,
    );
    const dice = Array.from({ length: effectiveBurstShots }, () => Math.floor(Math.random() * 10));
    const rolledHits = dice.filter(die => die > 0 && die <= streamlinedHitThreshold).length;
    beginAttack();
    playShotSequence(dice.map(die => die > 0 && die <= streamlinedHitThreshold));
    setStreamlinedDice(dice);
    setStreamlinedRolled(true);
    setStreamlinedDmgResult(null);
    setShotDamages(null); setDamageApplied(false); setApSpent(false);
    if (attacker && defender && weapon && attackActor) {
      void submitOnlineCombatIntent({
        characterId: attackActor.id,
        kind: 'attack',
        stage: 'result',
        summary: `${attacker.name} fires ${weapon.name}: ${rolledHits}/${dice.length} burst shots hit`,
        apCost: 0,
        targetCharacterId: defender.id,
      });
    }
    if (rolledHits === 0) recordAttackOutcome('misses', 0);
  }, [weaponBroken, attacker, attackActor, defender, weapon, burstShots,
    playCombatAttackSounds, isMeleeOrUnarmed, burstFollowup, effectiveBurstShots, attackAmmoCost, isBurst, doubleShotActive,
     playShotSequence, recordAttackAttempt, recordAttackOutcome, streamlinedHitThreshold, attackRollReady, submitOnlineCombatIntent]);

  const rollStreamlinedFromVisualizer = useCallback(() => {
    rollStreamlined();
    setVisualizerAttackRollRequest(request => request + 1);
  }, [rollStreamlined]);

  const calculateDamage = useCallback(() => {
    if (!weapon || shotResults.length === 0) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    // Combined DT/DR from armor + defender natural protection.
    const prot = combinedProtectionFor(weapon.damageType, bodyArmor as any, helmet as any, defenderNatural, defenderShield.prot, defenderSheet?.carriedToolDefensiveBuffs);
    const damageResistanceCap = defender?.manualDerivedStats ? 100 : 90;
    const defenderDRModifier = defenderPerkDef.dr + (defenderEffectMods?.drMod ?? 0)
      + empShieldingResistance(defender, loadedAmmo, empAttack);
    // Optional manual base-damage override (replaces the rolled dice total).
    const overrideVal = damageOverride.trim() === '' ? null : Math.max(0, parseInt(damageOverride, 10) || 0);

    // Melee Damage (MD): STR table (chem-adjusted STR, e.g. Buffout) + race
    // bonus (e.g. Deathclaw +5) + Bonus HtH Damage perk (+2/rank — the perk
    // raises MD itself, so it lives HERE and not in perkBonuses) + traits
    // (Heavy Handed +4, Domesticated −2).
    const raceMeleeBonus = isMeleeOrUnarmed && attacker
      ? (getCharacterRaceDefinition(attacker)?.bonusMeleeDamage ?? 0)
      : 0;
    const hthPerkBonus = 2 * perkRankForWeapon(attacker, 'bonus_hth_damage', weapon);
    const traitMeleeBonus = isMeleeOrUnarmed && attacker ? (computeTraitEffects(attacker).meleeDamageBonus ?? 0) : 0;
    const meleeDmgBonus = isMeleeOrUnarmed && !manualNaturalAttack
      ? Math.max(0, (attackerSheet?.meleeDamage ?? 0) + raceMeleeBonus + hthPerkBonus + traitMeleeBonus)
      : 0;

    const streamHitIndex = poisonStreamAmmo ? shotResults.findIndex(shot => shot.hit) : -1;
    const poisonStreamResults = streamHitIndex >= 0 && loadedAmmo?.poison
      ? resolvePoisonStream(loadedAmmo.poison, poisonStreamTargetCharacters)
      : [];
    const damages = shotResults.map((shot, i) => {
      if (!shot.hit) return null;
      const notes: string[] = [];
      let critMult = perkBonuses.damageMultiplier;
      if (critMult !== 1) notes.push(`Perk damage multiplier ×${critMult}`);
      let bypassArmor = false;

      // Crit damage multiplier (applied to PRE-DT/DR damage).
      if (shot.isCrit) {
        if (i === 0 && isAimed && aimedCritPart) {
          // Aimed crit — manual targeted effect.
          const fx = TARGETED_CRIT_EFFECTS[aimedCritPart];
          critMult = fx.damageMultiplier;
          notes.push(`Critical ×${fx.damageMultiplier} (${aimedCritTarget?.label ?? aimedCritPart})`);
          notes.push(`Aimed crit (${aimedCritTarget?.label ?? aimedCritPart}): ${fx.label}`);
        } else if (i === 0 && critTableEntry) {
          // Non-aimed crit — rolled table entry.
          if (critTableEntry.damageMultiplier) critMult = critTableEntry.damageMultiplier;
          if (critTableEntry.bypassesArmor) bypassArmor = true;
          notes.push(`Crit table [${critTableEntry.roll}]: ${critTableEntry.title}`);
        } else {
          // Burst extra shot crit (no table roll) — default 2× per manual torso.
          critMult = 2;
          notes.push('Critical hit ×2');
        }
        // Better Criticals: non-fatal crits ×1.5 on top.
        const fatal = i === 0 && !!critTableEntry?.instantDeath;
        if (hasBetterCriticals && !fatal) {
          critMult = critMult * 1.5;
          notes.push('Better Criticals: ×1.5');
        }
        if (traitEffects.critDamageMultiplier && traitEffects.critDamageMultiplier !== 1) {
          critMult *= traitEffects.critDamageMultiplier;
          notes.push(`Heavy Handed: critical damage ×${traitEffects.critDamageMultiplier}`);
        }
        if (customAttackPerkEffects.criticalDamageMultiplier !== 1) {
          critMult = applyCustomCriticalDamageMultiplier(
            critMult,
            true,
            customAttackPerkEffects.criticalDamageMultiplier,
          );
          notes.push(`Custom perk critical damage ×${customAttackPerkEffects.criticalDamageMultiplier}`);
        }
      }

      const damageRoll = rollWeaponAmmoDamage(weapon, loadedAmmo, rollDie, {
        shotCountMultiplier: doubleShotActive ? 2 : 1,
        rollDice: overrideVal === null,
      });
      const damageProfile = damageRoll.profile;
      const { weaponRolls, ammoRolls } = damageRoll;
      // Ammo contributes its own dice (manual: gun damage = weapon dice + ammo).
      if (loadedAmmo && (ammoRolls.length > 0 || damageProfile.ammoBonus)) {
        notes.push(`Ammo (${loadedAmmo.name})${ammoRolls.length ? ` +[${ammoRolls.join(', ')}]` : ''}${damageProfile.ammoBonus ? ` +${damageProfile.ammoBonus}` : ''}`);
      }
      const baseRolls = [...weaponRolls, ...ammoRolls];
      // Manual override replaces the summed dice total (mods/melee/perks still add).
      const rolledSum = overrideVal !== null ? overrideVal : damageRoll.diceDamage;
      if (overrideVal !== null) notes.push(`Manual base damage: ${overrideVal}`);
      const ammoFlat = damageProfile.ammoBonus;
      const specialDamageBonus = specialUnarmedAttack?.damageBonus ?? 0;
      if (specialUnarmedAttack) {
        notes.push(`${specialUnarmedAttack.name}: +${specialDamageBonus} damage${specialUnarmedAttack.armorClassPiercing ? ', Armor Class ignored for hit roll' : ''}`);
      }
      const protection = resolveDamageProtection({
        baseDT: prot.dt,
        baseDR: tightNutsAdjustedDR(prot.dr, weapon?.damageType ?? 'normal', defender, defenderNatural),
        ammoIgnoresDT: loadedAmmo?.ignoresDT,
        ammoDRModifier: loadedAmmo?.drMod,
        ignoredDT: perkBonuses.ignoreDT,
        defenderDRModifier,
        damageResistanceCap,
        bypassesArmor: bypassArmor,
      });
      const dt = protection.effectiveDT;
      const dr = protection.effectiveDR;
      if (bypassArmor) notes.push('Bypasses armor (DT/DR ignored)');
      // Apply DT first, then DR: finalDmg = max(0, (baseDmg − DT) × (1 − DR/100))
      const resolvedDamage = resolveDamagePipeline({
        initialDiceDamage: rolledSum,
        flatDamageBonus: damageProfile.weaponBonus + ammoFlat + meleeDmgBonus + specialDamageBonus + modBonuses.damage + perkBonuses.damage,
        criticalMultiplier: critMult,
        damageThreshold: dt,
        damageResistance: dr,
        damageResistanceCap,
      });
      const rawBaseDmg = resolvedDamage.baseDamage;
      const afterDT = resolvedDamage.afterDamageThreshold;
      const weaponPhysicalDmg = Math.round(resolvedDamage.finalDamage * (traitEffects.damageMultiplier ?? 1));
      const bonusDamageComponents = [
        ...scaleAmmoDamageComponents(loadedAmmo?.components ?? [], doubleShotActive ? 2 : 1),
        ...customModEffects.damageComponents,
        ...customAttackPerkEffects.damageComponents,
      ];
      const componentResolution = bonusDamageComponents.length
        ? resolveAmmoDamageComponents({
            components: bonusDamageComponents,
            rollDie,
            radiationResistance: defenderRadiationResistance,
            criticalMultiplier: critMult,
            postProtectionMultiplier: traitEffects.damageMultiplier ?? 1,
            resolveProtection: damageType => {
              const typedProtection = combinedProtectionFor(damageType, bodyArmor as any, helmet as any, defenderNatural, defenderShield.prot, defenderSheet?.carriedToolDefensiveBuffs);
              const typedDefenderPerks = computeDefensivePerkBonuses(defender, damageType, getPerkById);
              const resolved = resolveDamageProtection({
                baseDT: typedProtection.dt,
                baseDR: tightNutsAdjustedDR(typedProtection.dr, damageType, defender, defenderNatural),
                ammoIgnoresDT: loadedAmmo?.ignoresDT,
                ammoDRModifier: loadedAmmo?.drMod,
                ignoredDT: perkBonuses.ignoreDT,
                defenderDRModifier: typedDefenderPerks.dr
                  + (customDefenderPerkEffects.damageResistance[damageType] ?? 0)
                  + (defenderEffectMods?.drMod ?? 0)
                  + empShieldingResistance(defender, loadedAmmo, empAttack),
                damageResistanceCap,
                bypassesArmor: bypassArmor,
              });
              return { damageThreshold: resolved.effectiveDT, damageResistance: resolved.effectiveDR };
            },
          })
        : null;
      const componentBreakdown = componentResolution?.components.map(component => {
        const rolled = component.rolls.length ? `[${component.rolls.join(', ')}]${component.component.dmgBonus ? ` ${component.component.dmgBonus > 0 ? '+' : ''}${component.component.dmgBonus}` : ''}` : `${component.component.dmgBonus}`;
        const multipliers = component.component.type !== 'radiation'
          ? `${critMult !== 1 ? ` · crit ×${critMult}` : ''}${(traitEffects.damageMultiplier ?? 1) !== 1 ? ` · trait ×${traitEffects.damageMultiplier}` : ''}`
          : '';
        return component.component.type === 'radiation'
          ? `${component.component.label}: ${rolled} = ${component.rawDamage} incoming radiation; ${defenderRadiationResistance}% resistance → ${component.finalRadiation ?? 0} applied`
          : `${component.component.label} (${component.component.type}): ${rolled} = ${component.rawDamage}${multipliers}; DT ${component.protection?.damageThreshold ?? 0} / DR ${component.protection?.damageResistance ?? 0}% → ${component.finalHp ?? 0} HP`;
      }) ?? [];
      const physicalDmg = weaponPhysicalDmg + (componentResolution?.totalHpDamage ?? 0);
      const poisonResistance = (defenderSheet?.poisonResistance ?? 0)
        + customDefenderPerkEffects.poisonResistance;
      const poisonResults = attackPoisons.map(poison =>
        resolvePoisonResistance(poison, poisonResistance, Math.floor(Math.random() * 100) + 1));
      const finalDmg = physicalDmg;
      if (traitEffects.damageMultiplier && traitEffects.damageMultiplier !== 1) notes.push(`Finesse: post-DR damage ×${traitEffects.damageMultiplier}`);
      return {
        shotIndex: i, baseRolls, baseDmg: rawBaseDmg, combinedDT: dt, combinedDR: dr,
        finalDmg, physicalDmg, poisonResults,
        poisonStreamResults: i === streamHitIndex ? poisonStreamResults : [],
        critMultiplier: critMult, meleeDmgBonus, afterDT, bypassArmor,
        critNotes: notes, manualBaseDamage: overrideVal, protection,
        componentBreakdown, radiationExposure: componentResolution?.totalRadiation ?? 0,
      };
    });
    const calculatedHpDamage = damages.reduce((sum, damage) => sum + (damage?.finalDmg ?? 0), 0);
    const calculatedRadiation = damages.reduce((sum, damage) => sum + (damage?.radiationExposure ?? 0), 0);
    const calculatedPoison = damages.some(damage =>
      damage?.poisonResults.some(result => result.applied)
      || damage?.poisonStreamResults.some(result => result.applied));
    if (shotResults.some(shot => shot.hit)
      && calculatedHpDamage === 0
      && calculatedRadiation === 0
      && !calculatedPoison) {
      const outcome = isBurst && shotResults.length > 1
        ? `${shotResults.filter(shot => shot.hit).length}/${shotResults.length} burst shots hit`
        : primaryIsCrit ? 'critically hits' : 'hits';
      recordAttackOutcome(outcome, 0);
      if (critTableEntry && critEffectNotes.length && defender && !criticalEffectLoggedRef.current) {
        criticalEffectLoggedRef.current = true;
        app.addCombatLogEntry(
          `Critical effect against ${defender.name}: ${critEffectNotes.join('; ')}`,
          'critical',
          attacker?.id,
          defender.id,
        );
      }
    }
    setShotDamages(damages); setDamageApplied(false);
  }, [app.addCombatLogEntry, weapon, shotResults, bodyArmor, helmet, defenderNatural, isAimed, aimedCritPart, aimedCritTarget, critTableEntry, critEffectNotes, defender, hasBetterCriticals, doubleShotActive, isMeleeOrUnarmed, manualNaturalAttack, attacker, attackerSheet, perkBonuses, modBonuses, loadedAmmo, damageOverride, defenderPerkDef, customDefenderPerkEffects, defenderEffectMods, specialUnarmedAttack, traitEffects, customAttackPerkEffects.criticalDamageMultiplier, defenderSheet, attackPoisons, poisonStreamAmmo, poisonStreamTargetCharacters, isBurst, primaryIsCrit, recordAttackOutcome]);

  const totalDamage = shotDamages ? shotDamages.reduce((s, d) => s + (d?.finalDmg ?? 0), 0) : 0;

  // Stream every calculator step to connected players (debounced inside the context).
  const publishLiveCombat = multiplayer?.role === 'host' || multiplayer?.role === 'player'
    ? multiplayer.publishLiveCombat
    : null;
  useEffect(() => {
    if (!publishLiveCombat) return;
    const modifiers = [
      { label: 'Range', value: rangeMod },
      { label: 'Light', value: lightPenalty },
      { label: 'Cover', value: coverPenalty },
      { label: 'Weapon bonus', value: weaponBonus },
      { label: 'Ammo', value: ammoToHitAdjust },
      { label: 'Condition', value: conditionPenalty },
    ].filter(item => item.value !== 0);
    publishLiveCombat({
      attackerId, defenderId,
      weaponName: weapon?.name ?? null,
      ammoName: loadedAmmo?.name ?? null,
      fireMode: !weapon ? null : isMeleeOrUnarmed ? 'melee' : isBurst ? 'burst' : isAimed ? 'targeted' : 'single',
      burstShots: isBurst ? burstShots : null,
      targetedPart: isAimed ? (targetedBodyPart ?? null) : null,
      aimed: isAimed, doubleShot: doubleShotActive,
      modifiers,
      chanceToHit: weapon && defender ? firstShotChance : null,
      roll: rollTotal,
      outcome: attackResolved
        ? shotResults.map(result => result.isCritFail ? 'critical failure' : result.isCrit ? 'critical hit' : result.hit ? 'hit' : 'miss').join(', ').slice(0, 380)
        : null,
      damage: (shotDamages ?? []).filter((item): item is ShotDamage => !!item).slice(0, 40).map(item => ({
        shot: item.shotIndex, dmg: item.baseDmg, dt: item.combinedDT, dr: item.combinedDR,
        final: item.finalDmg, crit: item.critMultiplier,
      })),
      damageApplied,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publishLiveCombat, attackerId, defenderId, weapon?.id, loadedAmmo?.id, isBurst, burstShots, isAimed, targetedBodyPart,
    doubleShotActive, rangeMod, lightPenalty, coverPenalty, weaponBonus, ammoToHitAdjust, conditionPenalty,
    firstShotChance, rollTotal, attackResolved, shotDamages, damageApplied, !!defender]);
  // Players share their aim so everyone sees the active character's sightline.
  const publishAim = multiplayer?.role === 'host' || multiplayer?.role === 'player'
    ? multiplayer.publishAim
    : null;
  useEffect(() => {
    if (!publishAim || !attackerId) return;
    publishAim({ attackerId, defenderId: defenderId ?? null });
  }, [publishAim, attackerId, defenderId]);
  const totalPhysicalDamage = shotDamages ? shotDamages.reduce((s, d) => s + (d?.physicalDmg ?? 0), 0) : 0;
  const totalRadiationExposure = shotDamages ? shotDamages.reduce((s, d) => s + (d?.radiationExposure ?? 0), 0) : 0;
  const appliedPoisonResults = shotDamages?.flatMap(damage =>
    damage?.poisonResults.filter(result => result.applied) ?? []) ?? [];
  const poisonStreamResults = shotDamages?.flatMap(damage => damage?.poisonStreamResults ?? []) ?? [];
  const appliedPoisonStreamResults = poisonStreamResults.filter(result => result.applied);
  const hasAppliedPoison = appliedPoisonResults.length > 0 || appliedPoisonStreamResults.length > 0;

  const applyPoisonExposure = useCallback((results: PoisonResistanceResult[]) => {
    if (!defender || !weapon) return;
    for (const result of results) {
      if (result.applied) addEffect(defender.id, makePoisonedEffect(result.poison, weapon.name));
    }
  }, [defender, weapon, addEffect]);
  const applyPoisonStreamExposure = useCallback((results: PoisonStreamExposureResult[]) => {
    if (!weapon) return;
    for (const result of results) {
      if (result.applied) addEffect(result.targetId, makePoisonedEffect(result.poison, weapon.name));
    }
  }, [weapon, addEffect]);

  const handleSpendAP = useCallback(async (apCostOverride?: number): Promise<boolean> => {
    if (!attackActor || attackSpendPendingRef.current || apSpentRef.current) return false;
    attackSpendPendingRef.current = true;
    try {
      const apCost = apCostOverride ?? effectiveAPCost;
      if ((attackActor.currentAP ?? 0) < apCost) {
        notify('Not Enough AP', `${attackActor.name} needs ${apCost} AP for this attack.`);
        return false;
      }
      if (!attackerHasAmmoForAttack) {
        notify('Not Enough Ammo', `${isBurst ? 'Burst' : doubleShotActive ? 'Double-shot' : 'Attack'} needs ${attackAmmoCost} ${attackAmmoCost === 1 ? 'round' : 'rounds'}; only ${currentAmmo} loaded.`);
        return false;
      }
      const shared = await submitOnlineCombatIntent({
        characterId: attackActor.id,
        kind: 'attack',
        stage: 'spend',
        summary: `Confirmed ${weapon?.name ?? 'attack'} targeting ${defender?.name ?? 'target'}`,
        apCost,
        targetCharacterId: defender?.id,
        weaponId: weapon?.id ?? null,
        ammoCharacterId: weaponAmmoOwner?.id ?? attacker?.id ?? attackActor.id,
        ammoCost: attackAmmoCostAtConfirmation,
      });
      if (!shared) return false;
      if (!spendAttackResources(
        attackActor.id,
        weaponAmmoOwner?.id ?? attacker?.id ?? attackActor.id,
        weapon?.id ?? null,
        apCost,
        attackAmmoCostAtConfirmation,
      )) {
        notify('Attack Not Confirmed', 'AP or loaded ammunition changed. Check both, then confirm the attack again.');
        return false;
      }
      setApSpent(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      return true;
    } finally {
      attackSpendPendingRef.current = false;
    }
  }, [attackActor, attacker, weapon, effectiveAPCost, attackerHasAmmoForAttack,
    attackAmmoCost, attackAmmoCostAtConfirmation, currentAmmo, isBurst, doubleShotActive, weaponAmmoOwner,
    spendAttackResources, submitOnlineCombatIntent, defender]);

  const openWeaponAreaAttack = useCallback(() => {
    if (attacker?.combatDevice && attacker.combatDevice.status !== 'armed') {
      notify(
        attacker.combatDevice.status === 'triggered' ? 'DEVICE ALREADY TRIGGERED' : 'DEVICE IS DISARMED',
        attacker.combatDevice.status === 'triggered'
          ? 'This placed mine or trap has already been used.'
          : 'Arm this mine or trap before detonating it.',
      );
      return;
    }
    if (!weaponAreaAttack || !weapon) {
      notify('Missing Area Profile', `${weapon?.name ?? 'This mine/trap'} has no catalog area profile yet.`);
      return;
    }
    const profileId = weaponAreaAttack.profileId ?? (weapon.areaAttackProfileId
      ? `trap:${weapon.areaAttackProfileId}`
      : `trap:custom-${weapon.id}`);
    const areaPerkEffects = computeWeaponPerkEffects(weaponPerkOwner, weapon, getPerkById);
    const baseAttack = loadedAmmo?.components?.length
      ? {
          ...weaponAreaAttack,
          ...(profileId ? { profileId } : {}),
          ...((isVehicleCannonAreaAttack || attacker?.combatDevice) && defender ? { directHitTargetId: defender.id } : {}),
          ...(attacker?.combatDevice ? { sourceDeviceId: attacker.id } : {}),
          ...(weapon.emp || loadedAmmo?.emp ? { emp: true } : {}),
          ...(defender?.vehicle && selectedVehicleSystem
            ? { vehicleSystemTargets: { [defender.id]: selectedVehicleSystem.id } }
            : {}),
          components: loadedAmmo.components,
          ammoIgnoresDT: loadedAmmo.ignoresDT,
          ammoDRModifier: loadedAmmo.drMod,
        }
      : {
          ...weaponAreaAttack,
          ...(profileId ? { profileId } : {}),
          ...((isVehicleCannonAreaAttack || attacker?.combatDevice) && defender ? { directHitTargetId: defender.id } : {}),
          ...(attacker?.combatDevice ? { sourceDeviceId: attacker.id } : {}),
          ...(weapon.emp || loadedAmmo?.emp ? { emp: true } : {}),
          ...(defender?.vehicle && selectedVehicleSystem
            ? { vehicleSystemTargets: { [defender.id]: selectedVehicleSystem.id } }
            : {}),
        };
    setAreaAttackPreset({
      ...baseAttack,
      ...(areaPerkEffects.setExplosiveDamageMultiplier !== 1
        ? { damageMultiplier: areaPerkEffects.setExplosiveDamageMultiplier }
        : {}),
      ...(areaPerkEffects.detonationTimingGuaranteed ? { detonationTimingGuaranteed: true } : {}),
      ...(areaPerkEffects.areaAttackNotes.length
        ? { notes: [...(baseAttack.notes ?? []), ...areaPerkEffects.areaAttackNotes] }
        : {}),
    });
    setShowAreaAttack(true);
  }, [
    attacker,
    weaponPerkOwner,
    weaponAreaAttack,
    weapon,
    loadedAmmo,
    empAttack,
    isVehicleCannonAreaAttack,
    defender,
    selectedVehicleSystem?.id,
  ]);

  const openVisualizerDeviceDetonation = useCallback((deviceId: string) => {
    const device = characters.find(character => character.id === deviceId);
    if (!device?.combatDevice) return;
    if (device.combatDevice.status !== 'armed') {
      notify(
        device.combatDevice.status === 'triggered' ? 'DEVICE ALREADY TRIGGERED' : 'DEVICE IS DISARMED',
        device.combatDevice.status === 'triggered'
          ? 'This placed mine or trap has already been used.'
          : 'Arm this mine or trap before detonating it.',
      );
      return;
    }
    const deviceWeapon = allWeapons.find(candidate => candidate.id === device.combatDevice?.weaponId);
    if (!deviceWeapon) {
      notify('Missing device weapon', 'This mine or trap no longer has a matching weapon profile.');
      return;
    }
    const deviceAreaAttack = getWeaponAreaAttack(deviceWeapon) ?? (deviceWeapon.category === 'minesTraps' ? {
      kind: 'explosion' as const,
      rawDamage: 0,
      damageDieCount: deviceWeapon.damageDieCount,
      damageDie: deviceWeapon.damageDie,
      damageBonus: deviceWeapon.damageBonus,
      damageType: deviceWeapon.damageType,
      notes: ['Custom device profile. Set a range for this campaign and enter GM-resolved damage if the weapon has no printed dice.'],
    } : undefined);
    if (!deviceAreaAttack) {
      notify('Missing Area Profile', `${deviceWeapon.name} has no area-damage profile.`);
      return;
    }
    const profileId = deviceAreaAttack.profileId ?? (deviceWeapon.areaAttackProfileId
      ? `trap:${deviceWeapon.areaAttackProfileId}`
      : `trap:custom-${deviceWeapon.id}`);
    const detonationProfile = areaDamageProfiles.find(profile => profile.id === profileId);
    const deviceToken = app.tacticalBoard.tokens.find(token => token.characterId === device.id);
    const unfilteredTargetZones = detonationProfile && deviceToken
      ? autoAssignBlastTargets(
          app.tacticalBoard,
          buildAreaDamageZones(detonationProfile, app.areaProfileRangeOverrides, {}),
          { q: deviceToken.q, r: deviceToken.r },
          app.tacticalBoard.tokens.filter(token => {
            const target = characters.find(character => character.id === token.characterId);
            return !!target && !target.inStorage && target.currentHp > 0 && !target.combatDevice;
          }),
        )
      : undefined;
    const targetZones = unfilteredTargetZones
      ? Object.fromEntries(
          Object.entries(unfilteredTargetZones).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        )
      : undefined;
    const owner = getWeaponPerkOwner(device, characters);
    const perkEffects = computeWeaponPerkEffects(owner, deviceWeapon, getPerkById);
    const attack: AreaAttack = {
      ...deviceAreaAttack,
      profileId,
      sourceDeviceId: device.id,
      ...(detonationProfile ? { targetZones: targetZones ?? {} } : {}),
      ...(deviceWeapon.emp ? { emp: true } : {}),
      ...(perkEffects.setExplosiveDamageMultiplier !== 1
        ? { damageMultiplier: perkEffects.setExplosiveDamageMultiplier }
        : {}),
      ...(perkEffects.detonationTimingGuaranteed ? { detonationTimingGuaranteed: true } : {}),
      ...(perkEffects.areaAttackNotes.length
        ? { notes: [...(deviceAreaAttack.notes ?? []), ...perkEffects.areaAttackNotes] }
        : {}),
    };
    setAttackerId(device.id);
    setDefenderId(null);
    setAreaAttackPreset(attack);
    setShowAreaAttack(true);
  }, [
    characters,
    allWeapons,
    areaDamageProfiles,
    app.tacticalBoard,
    app.areaProfileRangeOverrides,
    getPerkById,
  ]);

  const handleAreaAttackApply = useCallback((attack: AreaAttack, targetIds: string[]) => {
    const sourceDevice = attack.sourceDeviceId
      ? characters.find(character => character.id === attack.sourceDeviceId)
      : undefined;
    const sourceWeaponName = sourceDevice?.combatDevice
      ? allWeapons.find(candidate => candidate.id === sourceDevice.combatDevice?.weaponId)?.name
      : weapon?.name;
    const requestId = applyAreaAttack(attack, targetIds, attack.sourceDeviceId ?? attacker?.id, sourceWeaponName);
    const soundWeapon = sourceDevice?.combatDevice
      ? allWeapons.find(candidate => candidate.id === sourceDevice.combatDevice?.weaponId)
      : weapon;
    if (soundWeapon?.category === 'minesTraps') {
      const isExplosiveAreaAttack = attack.kind === 'explosion'
        || attack.kind === 'fragmentation'
        || attack.kind === 'concussion';
      const soundFamily = getCombatAttackSoundFamily(
        soundWeapon,
        isMeleeOrUnarmed,
        isExplosiveAreaAttack,
      );
      if (soundFamily) playCombatAttackSounds(soundFamily, 1, soundWeapon);
    }
    if (attack.directHitTargetId) setDamageApplied(true);
    return requestId;
  }, [applyAreaAttack, attacker?.id, weapon, isMeleeOrUnarmed, playCombatAttackSounds, characters, allWeapons]);

  const selectAttackWeapon = useCallback((weaponId: string) => {
    if (weapon?.id === weaponId) return;
    setAttackWeaponId(weaponId === activeWeapon?.id ? null : weaponId);
    const selectedWeapon = attackCandidates.find(item => item.id === weaponId);
    if (attacker && selectedWeapon) {
      app.addCombatLogEntry(`${attacker.name} selects ${selectedWeapon.name} for attacks.`, 'action', attacker.id);
    }
    setIsBurst(false);
    setBurstShots(3);
    setTargetedIdx(0);
    setDoubleShotActive(false);
    setSpecialUnarmedAttackId(null);
    setDamageOverride('');
    resetAttackState();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [weapon, activeWeapon, attacker, attackCandidates, app.addCombatLogEntry, hasAmmo, weaponBroken, loadedAmmo, automaticInventoryTrackingEnabled, reloadApCost, spendAP, reloadWeapon, resetAttackState]);

  const selectCombatHudWeapon = useCallback((weaponId: string, characterId?: string) => {
    if (!characterId || characterId === attacker?.id) {
      selectAttackWeapon(weaponId);
      return;
    }
    setPreviewAttackWeaponIds(current => ({ ...current, [characterId]: weaponId }));
    setIsBurst(false);
    setBurstShots(3);
    setTargetedIdx(0);
    setDoubleShotActive(false);
    setSpecialUnarmedAttackId(null);
    setDamageOverride('');
    resetAttackState();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [attacker?.id, selectAttackWeapon, resetAttackState]);

  // Reload a SPECIFIC held gun (dual-wield chooser) — uses that weapon's own
  // mods for reload cost/magazine, not the active weapon's.
  const handleReloadWeapon = useCallback((w: Weapon, hudActor?: Character) => {
    const actionActor = hudActor ?? attackActor ?? attacker;
    if (!actionActor) return;
    const ammoOwner = hudActor
      ? weaponAmmoOwnerForCharacter(hudActor, w)
      : weaponAmmoOwnerFor(w) ?? attacker;
    if (!ammoOwner) return;
    const fx = computeModEffects(w);
    const customFx = computeCustomWeaponModEffects(w.mods, customWeaponMods, w);
    const mag = Math.round(w.magazineSize * (fx.magazineMult ?? 1) * customFx.magazineMult);
    const state = ammoOwner.weaponAmmoStates.find(a => a.weaponId === w.id);
    const cur = state?.currentAmmo ?? mag;
    const ammo = resolveEquippedAmmoType(w, state?.ammoTypeId, allAmmo);
    const reserve = ammo ? getInventoryItemQuantity(ammoOwner.inventoryItems, 'ammo', ammo.id) : 0;
    const cost = Math.min(
      fx.reloadApOverride ?? AP_COSTS.RELOAD,
      customFx.reloadApOverride ?? AP_COSTS.RELOAD,
    );
    setShowReloadPicker(false);
    if (cur >= mag) {
      if (Platform.OS === 'web') void pipBoyDialog.alert('', `${w.name} is already fully loaded (${cur}/${mag}).`);
      else Alert.alert('Magazine Full', `${w.name} is already fully loaded (${cur}/${mag}).`);
      return;
    }
    if (automaticInventoryTrackingEnabled && reserve <= 0) {
      notify('No Reserve Ammunition', `${w.name} cannot be reloaded; no reserve rounds of its loaded ammo type remain.`);
      return;
    }
    if (!spendAP(actionActor.id, cost)) {
      if (Platform.OS === 'web') void pipBoyDialog.alert('', `Not enough AP (need ${cost}) to reload.`);
      else Alert.alert('Not Enough AP', `Reload needs ${cost} AP; ${actionActor.name} has ${actionActor.currentAP}.`);
      return;
    }
    reloadWeapon(ammoOwner.id, w.id);
    app.addCombatLogEntry(
      appendApSpentToCombatLog(`${actionActor.name} reloads ${w.name}.`, cost),
      'action',
      actionActor.id,
    );
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [attacker, attackActor, customWeaponMods, allAmmo, automaticInventoryTrackingEnabled, spendAP, reloadWeapon, app.addCombatLogEntry, weaponAmmoOwnerFor, weaponAmmoOwnerForCharacter]);

  // Using a chem costs 3 AP. Inventory, AP, and immediate effect changes are
  // committed together when Automatic Inventory Tracking is enabled.
  const handleTakeChem = useCallback((chemId: string) => {
    if (!attacker) return;
    if (isConsumableBlockedByRabid(attacker.traits)) {
      notify('Chem Has No Effect', `${attacker.name} has the Rabid trait; chems and stimpaks have no effect.`);
      return;
    }
    const chem = getChem(chemId);
    if (!chem) return;
    const alreadyDependent = (attacker.addictions ?? []).some(addiction => addiction.chemId === chem.id);
    const addictionCheck = alreadyDependent
      ? null
      : resolveChemAddictionCheck(
          chem,
          attacker.traits,
          attacker.perks,
          undefined,
        );
    const checkedAddiction = addictionCheck && addictionCheck.baseChance > 0 && !addictionCheck.immune
      ? resolveChemAddictionCheck(
          chem,
          attacker.traits,
          attacker.perks,
          percentileRoll(rollD10(), rollD10()),
        )
      : addictionCheck;
    const used = useInventoryItem(
      attacker.id,
      'consumable',
      chem.id,
      CHEM_AP_COST,
      makeChemEffect(chem, 0),
      undefined,
      checkedAddiction?.addicted ? { chemId: chem.id, chemName: chem.name } : undefined,
    );
    if (!used) {
      if (attacker.currentAP < CHEM_AP_COST) {
        if (Platform.OS === 'web') void pipBoyDialog.alert('', `Not enough AP (need ${CHEM_AP_COST}) to take a chem.`);
        else Alert.alert('Not Enough AP', `Taking a chem needs ${CHEM_AP_COST} AP; ${attacker.name} has ${attacker.currentAP}.`);
      } else {
        notify('Nothing available.', 'No carried item remains.');
      }
      return;
    }
    setShowChemPicker(false);
    app.addCombatLogEntry(
      appendApSpentToCombatLog(`${attacker.name} takes ${chem.name}.`, CHEM_AP_COST),
      'action',
      attacker.id,
    );
    if (alreadyDependent) {
      app.addCombatLogEntry(`${attacker.name} is already dependent on ${chem.name}; no new addiction check was needed.`, 'action', attacker.id);
    } else if (checkedAddiction) {
      const result = checkedAddiction.roll === null
        ? checkedAddiction.immune
          ? 'immune to addiction'
          : 'not addictive'
        : `d100 ${checkedAddiction.roll} vs. ${checkedAddiction.adjustedChance}% — ${checkedAddiction.addicted ? 'dependency developed' : 'no dependency'}`;
      app.addCombatLogEntry(
        `${chem.name} addiction check: ${result}${checkedAddiction.notes.length ? ` (${checkedAddiction.notes.join('; ')})` : ''}.`,
        'action',
        attacker.id,
      );
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [attacker, useInventoryItem, app.addCombatLogEntry]);

  const handleTakeAlcohol = useCallback(() => {
    if (!attacker) return;
    if (isConsumableBlockedByRabid(attacker.traits)) {
      notify('Alcohol Has No Effect', `${attacker.name} has the Rabid trait; chems have no effect.`);
      return;
    }
    const alcohol = ALCOHOL_CONSUMABLES[0];
    if (!alcohol) return;
    const used = useInventoryItem(attacker.id, 'consumable', alcohol.id, CHEM_AP_COST, undefined, alcohol.conditionId);
    if (!used) {
      if (attacker.currentAP < CHEM_AP_COST) {
        notify('Not Enough AP', `Taking alcohol needs ${CHEM_AP_COST} AP; ${attacker.name} has ${attacker.currentAP}.`);
      } else {
        notify('Nothing available.', 'No carried item remains.');
      }
      return;
    }
    setShowChemPicker(false);
    app.addCombatLogEntry(
      appendApSpentToCombatLog(`${attacker.name} drinks ${alcohol.name}.`, CHEM_AP_COST),
      'action',
      attacker.id,
    );
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [attacker, useInventoryItem, app.addCombatLogEntry]);

  const inventoryUseOptions = attacker
    ? [
      ...(attacker.inventoryItems ?? [])
        .filter(item => item.category === 'consumable'
          && !CHEMS.some(chem => chem.id === item.itemId)
          && !ALCOHOL_CONSUMABLES.some(alcohol => alcohol.id === item.itemId))
        .map(item => {
          const custom = customConsumables.find(consumable => consumable.id === item.itemId);
          return {
            key: `consumable:${item.itemId}`,
            label: `${custom?.name ?? item.itemId} × ${item.quantity}`,
            sublabel: (custom?.description || custom?.effectText || '').slice(0, 120) || undefined,
          };
        }),
      ...(attacker.inventoryItems ?? [])
        .filter(item => item.category === 'tool'
          && (item.itemId === 'medical_kit' || item.itemId === 'doctors_bag'))
        .map(item => {
          const tool = BUILT_IN_TOOLS.find(profile => profile.id === item.itemId);
          return {
            key: `tool:${item.itemId}`,
            label: `${tool?.name ?? item.itemId} × ${item.quantity}`,
          };
        }),
    ]
    : [];

  const handleUseCarriedItem = useCallback((key: string) => {
    if (!attacker) return;
    const separator = key.indexOf(':');
    if (separator < 1) return;
    const category = key.slice(0, separator);
    const itemId = key.slice(separator + 1);
    if (category !== 'consumable' && category !== 'tool') return;
    const customItem = category === 'consumable' ? customConsumables.find(item => item.id === itemId) : undefined;
    const plan = customItem && hasConsumableMechanics(customItem.mechanics)
      ? resolveCustomConsumableUse(customItem, attacker, () => Math.random())
      : null;
    if (plan && isConsumableBlockedByRabid(attacker.traits)) {
      notify('Consumable Has No Effect', `${attacker.name} has the Rabid trait; consumables have no effect.`);
      return;
    }
    const used = useInventoryItem(
      attacker.id,
      category,
      itemId,
      AP_COSTS.USE_ITEM,
      plan?.effect ?? undefined,
      plan?.conditionId,
      plan?.addiction,
      plan ? { hp: plan.hp, ap: plan.ap } : undefined,
    );
    if (used && plan?.radiation) app.adjustRadiation(attacker.id, plan.radiation);
    if (!used) {
      if (attacker.currentAP < AP_COSTS.USE_ITEM) {
        notify('Not Enough AP', `Grab / Use Item needs ${AP_COSTS.USE_ITEM} AP; ${attacker.name} has ${attacker.currentAP}.`);
      } else {
        notify('Nothing available.', '');
      }
      return;
    }
    setShowInventoryItemPicker(false);
    const itemName = category === 'tool'
      ? BUILT_IN_TOOLS.find(tool => tool.id === itemId)?.name ?? itemId
      : customConsumables.find(item => item.id === itemId)?.name ?? itemId;
    app.addCombatLogEntry(
      appendApSpentToCombatLog(`${attacker.name} uses ${itemName}${plan?.summary.length ? ` (${plan.summary.join(', ')})` : ''}.`, AP_COSTS.USE_ITEM),
      'action',
      attacker.id,
    );
    for (const line of plan?.logLines ?? []) app.addCombatLogEntry(line, 'action', attacker.id);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [attacker, useInventoryItem, customConsumables, app.addCombatLogEntry, app.adjustRadiation]);

  // Equip/Switch passes its fixed AP cost; the separate GM override uses this
  // picker without charging AP.
  const handleSetAmmo = useCallback((newAmmoId: string | undefined, apCostOverride?: number) => {
    if (!attacker || !weapon) return;
    const selectedWeapon = weapon;
    const ammoOwner = weaponAmmoOwnerFor(selectedWeapon) ?? attacker;
    if (!ammoOwner) return;
    const currentAmmoId = ammoOwner.weaponAmmoStates.find(state => state.weaponId === selectedWeapon.id)?.ammoTypeId;
    if (currentAmmoId === newAmmoId) {
      if (apCostOverride !== undefined) setShowWeaponPicker(false);
      return;
    }
    if (automaticInventoryTrackingEnabled && newAmmoId
      && getInventoryItemQuantity(ammoOwner.inventoryItems, 'ammo', newAmmoId) <= 0) {
      const message = 'This ammunition is no longer in the available inventory.';
      if (Platform.OS === 'web') void pipBoyDialog.alert('', message);
      else Alert.alert('Ammo Not Available', message);
      return;
    }
    const shouldCharge = apCostOverride !== undefined;
    const apActor = attackActor ?? attacker;
    const effectiveAmmoChangeCost = apCostOverride ?? equipWeaponApCost(apActor);
    if (shouldCharge && !spendAP(apActor.id, effectiveAmmoChangeCost)) {
      if (Platform.OS === 'web') void pipBoyDialog.alert('', `Not enough AP (need ${effectiveAmmoChangeCost}) to change ammunition.`);
      else Alert.alert(
        'Not Enough AP',
        `Changing ammunition needs ${effectiveAmmoChangeCost} AP; ${apActor.name} has ${apActor.currentAP}.`,
      );
      return;
    }
    setAmmoType(ammoOwner.id, selectedWeapon.id, newAmmoId);
    const ammoName = newAmmoId ? allAmmo.find(ammo => ammo.id === newAmmoId)?.name ?? newAmmoId : 'default ammunition';
    const actionActor = shouldCharge ? apActor : attackActor ?? attacker;
    const actionText = `${actionActor.name} changes ${selectedWeapon.name} ammunition to ${ammoName}.`;
    app.addCombatLogEntry(
      shouldCharge ? appendApSpentToCombatLog(actionText, effectiveAmmoChangeCost) : actionText,
      'action',
      actionActor.id,
    );
    if (apCostOverride !== undefined) setShowWeaponPicker(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [
    attacker,
    attackActor,
    weapon,
    allAmmo,
    setAmmoType,
    automaticInventoryTrackingEnabled,
    spendAP,
    setShowWeaponPicker,
    app.addCombatLogEntry,
    weaponAmmoOwnerFor,
  ]);

  // Equip into a specific hand, charging AP unless free. Used directly for
  // unambiguous switches and by the hand-choice modal for dual-wield swaps.
  const equipWithHand = useCallback((weaponId: string, free: boolean, hand: 'left' | 'right' | 'both') => {
    if (!attacker) return;
    const switchCost = equipWeaponApCost(attacker);
    if (!free) {
      if (!spendAP(attacker.id, switchCost)) {
        if (Platform.OS === 'web') void pipBoyDialog.alert('', `Not enough AP (need ${switchCost}) to switch weapons.`);
        else Alert.alert('Not Enough AP', `Switching weapons needs ${switchCost} AP; ${attacker.name} has ${attacker.currentAP}.`);
        return;
      }
    }
    equipWeapon(attacker.id, weaponId, hand);
    const weaponName = allWeapons.find(item => item.id === weaponId)?.name ?? weaponId;
    const handLabel = hand === 'both' ? 'in both hands' : `in the ${hand} hand`;
    app.addCombatLogEntry(
      appendApSpentToCombatLog(
        `${attacker.name} equips ${weaponName} ${handLabel}.`,
        free ? 0 : switchCost,
      ),
      'action',
      attacker.id,
    );
    if (!free) setShowWeaponPicker(false);
    setPendingHandChoice(null);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [attacker, allWeapons, spendAP, equipWeapon, app.addCombatLogEntry]);

  // Equip/switch to a weapon from the inventory. Free manual SET WEAPON.
  // Hand-aware: a 1H weapon goes to an open hand when one is free; when both
  // hands hold different 1H weapons, the user chooses which one to replace.
  const handleEquipWeapon = useCallback((weaponId: string, free: boolean) => {
    if (!attacker) return;
    const switchCost = equipWeaponApCost(attacker);
    const newW = allWeapons.find(w => w.id === weaponId);
    if (!newW) return;
    if (getWeaponHands(newW) === 2) { equipWithHand(weaponId, free, 'both'); return; }
    // Effective hands (absent hands fall back to equipped-in-right-hand).
    const L = attacker.leftHandWeaponId;
    const R = attacker.rightHandWeaponId ?? (attacker.leftHandWeaponId ? undefined : attacker.equippedWeaponId);
  // Already holding this weapon → pay the switch cost but do not reassign
  // either hand (prevents a 1H weapon occupying both hand slots).
    if (weaponId === L || weaponId === R) {
      if (!free && !spendAP(attacker.id, switchCost)) {
        if (Platform.OS === 'web') void pipBoyDialog.alert('', `Not enough AP (need ${switchCost}) to switch weapons.`);
        else Alert.alert('Not Enough AP', `Switching weapons needs ${switchCost} AP; ${attacker.name} has ${attacker.currentAP}.`);
        return;
      }
      setActiveWeapon(attacker.id, weaponId);
      app.addCombatLogEntry(
        appendApSpentToCombatLog(`${attacker.name} switches to ${newW.name}.`, free ? 0 : switchCost),
        'action',
        attacker.id,
      );
      if (!free) setShowWeaponPicker(false);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      return;
    }
    const lW = L ? allWeapons.find(w => w.id === L) : undefined;
    const heldTwoHanded = !!(L && R && L === R && lW && getWeaponHands(lW) === 2);
    if (heldTwoHanded) { equipWithHand(weaponId, free, 'right'); return; } // stows the 2H (context clears the other hand)
    if (!L && !R) { equipWithHand(weaponId, free, 'right'); return; }
    if (!L) { equipWithHand(weaponId, free, 'left'); return; }   // left hand open
    if (!R) { equipWithHand(weaponId, free, 'right'); return; }  // right hand open
    // Both hands hold 1H weapons → ask which to replace.
    setPendingHandChoice({ weaponId, free });
  }, [attacker, allWeapons, equipWithHand, setActiveWeapon, spendAP, app.addCombatLogEntry]);

  // Weapons the attacker can switch to: their carried inventory (equipped
  // weapon included as fallback for older characters).
  const attackerInventory: Weapon[] = attacker
    ? (attacker.inventoryWeaponIds && attacker.inventoryWeaponIds.length > 0
        ? attacker.inventoryWeaponIds
        : (attacker.equippedWeaponId ? [attacker.equippedWeaponId] : []))
        .map(id => allWeapons.find(w => w.id === id))
        .filter((w): w is Weapon => !!w)
    : [];

  // Spend AP on a movement/position action, auto-applying position when relevant.
  const handleApAction = useCallback((cost: number, newPosition?: PositionType, actionLabel?: string) => {
    if (!attacker) return;
    const ok = spendAP(attacker.id, cost);
    if (!ok) {
      if (Platform.OS === 'web') void pipBoyDialog.alert('', `Not enough AP (need ${cost}).`);
      else Alert.alert('Not Enough AP', `This action needs ${cost} AP; ${attacker.name} has ${attacker.currentAP}.`);
      return;
    }
    if (newPosition) setPosition(attacker.id, newPosition);
    const actionText = newPosition === 'crouching'
      ? `${attacker.name} crouches.`
      : newPosition === 'standing'
        ? `${attacker.name} stands up.`
        : newPosition === 'prone'
          ? `${attacker.name} goes prone.`
          : `${attacker.name} ${actionLabel ?? 'takes an action'}.`;
    app.addCombatLogEntry(
      appendApSpentToCombatLog(actionText, cost),
      'action',
      attacker.id,
    );
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [attacker, spendAP, setPosition, app.addCombatLogEntry]);

  const handleResetCalculatorAP = useCallback(() => {
    if (attacker) restoreAP(attacker.id);
  }, [attacker, restoreAP]);

  const handleResetVisualizerAP = useCallback(() => {
    getVisualizerAPResetCharacterIds(initiativeEntries, app.tacticalBoard.tokens, characters)
      .forEach(characterId => restoreAP(characterId));
  }, [initiativeEntries, app.tacticalBoard.tokens, characters, restoreAP]);

  // Generic labelled AP action (reload/equip/item/skills/mine). Optionally runs
  // the reload logic on the equipped weapon.
  const handleGenericApAction = useCallback((cost: number, label: string, alsoReload?: boolean) => {
    if (!attacker) return;
    const ok = spendAP(attacker.id, cost);
    if (!ok) {
      if (Platform.OS === 'web') void pipBoyDialog.alert('', `Not enough AP (need ${cost}) for ${label}.`);
      else Alert.alert('Not Enough AP', `${label} needs ${cost} AP; ${attacker.name} has ${attacker.currentAP}.`);
      return;
    }
    if (alsoReload && weapon) reloadWeapon(attacker.id, weapon.id);
    app.addCombatLogEntry(
      appendApSpentToCombatLog(`${attacker.name} performs ${label}.`, cost),
      'action',
      attacker.id,
    );
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }, [attacker, weapon, spendAP, reloadWeapon, app.addCombatLogEntry]);

  const handleCombatSkillResolution = useCallback((request: CombatSkillRequest) => {
    if (request.action === 'completeHealFallen') {
      if (!request.actionId || !request.method) return;
      const pendingAction = (pendingCombatSkillActions ?? []).find(action => action.id === request.actionId);
      completeHealFallen({
        actionId: request.actionId,
        resolution: { method: request.method, roll: request.roll },
      });
      if (pendingAction) {
        const actorName = characters.find(character => character.id === pendingAction.actorId)?.name ?? 'Combatant';
        const targetName = characters.find(character => character.id === pendingAction.targetId)?.name ?? 'target';
        app.addCombatLogEntry(
          `${actorName} resolves Heal Fallen on ${targetName}.`,
          'action',
          pendingAction.actorId,
          pendingAction.targetId,
        );
      }
      setCompletionHealActionId(null);
    } else if (request.action === 'robotRepair') {
      if (!attacker || !defender || !request.method) return;
      resolveRobotRepairHealing({
        actorId: attacker.id,
        targetId: defender.id,
        resolution: { method: request.method, roll: request.roll },
        repairDice: request.repairDice,
      });
      app.addCombatLogEntry(
        `${attacker.name} attempts Repair on ${defender.name}.`,
        'action',
        attacker.id,
        defender.id,
      );
    } else if (!attacker) {
      return;
    } else if (request.action === 'general') {
      if (!combatActive) {
        notify('Start Combat First', 'Timed skill AP and round duration require tracked combat.');
        return;
      }
      const label = request.label?.trim() || 'GM skill action';
      const plan = planTimedSkillAP({
        availableAP: attacker.currentAP,
        apCost: request.ap,
        durationRounds: request.rounds,
        confirmSpendAllRemaining: request.spendAllRemaining,
      });
      const canBegin = plan.valid
        && initiativeEntries.some(entry => entry.characterId === attacker.id)
        && !(pendingCombatSkillActions ?? []).some(action => action.actorId === attacker.id);
      startTimedSkillAction({
        actorId: attacker.id,
        label,
        apCost: request.ap,
        durationRounds: request.rounds,
        confirmSpendAllRemaining: request.spendAllRemaining,
      });
      if (canBegin) {
        app.addCombatLogEntry(
          appendApSpentToCombatLog(`${attacker.name} begins ${label}.`, plan.spentAP),
          'action',
          attacker.id,
        );
      }
    } else {
      if (!defender || !request.skill) return;
      const apPlan = planTimedSkillAP({
        availableAP: attacker.currentAP,
        apCost: getHealFallenAPCost(attacker),
        durationRounds: 1,
        confirmSpendAllRemaining: request.spendAllRemaining,
      });
      resolveHealFallen({
        actorId: attacker.id,
        targetId: defender.id,
        skill: request.skill,
        resolution: request.method ? { method: request.method, roll: request.roll } : undefined,
        confirmSpendAllRemaining: request.spendAllRemaining,
      });
      const canBegin = apPlan.valid
        && !attacker.isKnockedOut
        && !(pendingCombatSkillActions ?? []).some(action => action.actorId === attacker.id)
        && (request.method !== undefined || apPlan.completionRoundOffset > 0);
      if (canBegin) {
        app.addCombatLogEntry(
          appendApSpentToCombatLog(`${attacker.name} begins Heal Fallen on ${defender.name}.`, apPlan.spentAP),
          'action',
          attacker.id,
          defender.id,
        );
      }
    }
    if (request.action !== 'robotRepair') setShowCombatSkill(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [
    attacker, defender, combatActive, initiativeEntries, pendingCombatSkillActions, characters,
    startTimedSkillAction, resolveHealFallen, resolveRobotRepairHealing, completeHealFallen,
    app.addCombatLogEntry,
  ]);

  const handleCancelCombatSkillAction = useCallback((action: TimedCombatSkillAction) => {
    const actorName = characters.find(character => character.id === action.actorId)?.name ?? 'this combatant';
    const message = `Cancel ${action.label} for ${actorName}? ${action.spentAP} AP already spent will not be refunded.`;
    const cancel = () => {
      cancelCombatSkillAction(action.id);
      if (completionHealActionId === action.id) {
        setCompletionHealActionId(null);
        setShowCombatSkill(false);
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    };
    if (Platform.OS === 'web') {
      void localizedConfirm(message).then(confirmed => { if (confirmed) cancel(); });
    } else {
      Alert.alert('Cancel Pending Skill?', message, [
        { text: 'Keep Action', style: 'cancel' },
        { text: 'Cancel — no refund', style: 'destructive', onPress: cancel },
      ]);
    }
  }, [characters, cancelCombatSkillAction, completionHealActionId]);

  // Setting up a tripod costs ALL remaining AP for the round (success or fail).
  const handleSetupTripod = useCallback(() => {
    if (!attacker || attacker.currentAP < 1) return;
    const apSpent = attacker.currentAP;
    if (!spendAP(attacker.id, apSpent)) return;
    app.addCombatLogEntry(
      appendApSpentToCombatLog(`${attacker.name} sets up a tripod.`, apSpent),
      'action',
      attacker.id,
    );
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [attacker, spendAP, app.addCombatLogEntry]);

  const handleLayMine = () => {
    if (!attacker || !attackerSheet) return;
    if (attacker.currentAP < AP_COSTS.LAYING_MINE) {
      notify('Not Enough AP', `Lay Mine needs ${AP_COSTS.LAYING_MINE} AP.`);
      return;
    }
    setPendingLayPlacementCell(null);
    setPendingLayDeviceIsGmPlacement(false);
    setShowLayDevicePicker(true);
  };

  const resolveLayDeviceAttempt = (succeeded: boolean) => {
    const gmPlacement = pendingLayDeviceIsGmPlacement;
    if (!pendingLayDevice || (!gmPlacement && (!attacker || !attackerSheet))) return;
    const placementActor = gmPlacement ? null : attacker;
    if (placementActor && !spendAP(placementActor.id, AP_COSTS.LAYING_MINE)) {
      notify('Not Enough AP', `Lay Mine needs ${AP_COSTS.LAYING_MINE} AP.`);
      setPendingLayDevice(null);
      setPendingLayPlacementCell(null);
      setPendingLayDeviceIsGmPlacement(false);
      return;
    }
    if (placementActor) {
      app.addCombatLogEntry(
        appendApSpentToCombatLog(
          succeeded
            ? `${placementActor.name} succeeds on the Traps check for ${pendingLayDevice.name}.`
            : `${placementActor.name} fails to lay ${pendingLayDevice.name}.`,
          AP_COSTS.LAYING_MINE,
        ),
        'action',
        placementActor.id,
      );
    } else {
      app.addCombatLogEntry(
        succeeded
          ? `The GM confirms the Traps check for ${pendingLayDevice.name}.`
          : `The GM fails the Traps check for ${pendingLayDevice.name}.`,
        'action',
      );
    }
    if (succeeded || !gmPlacement) {
      const id = `device-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const deviceTemplate = placementActor ?? createCharacterFromPremade(PREMADE_CHARACTERS[0]!, id);
      const deviceOwnerCharacterId = placementActor?.id ?? `gm-placement:${id}`;
      const zeroSkills = Object.fromEntries(Object.keys(deviceTemplate.skills).map(key => [key, 0])) as unknown as Character['skills'];
      const neutralSpecial = Object.fromEntries(Object.keys(deviceTemplate.special).map(key => [key, 1])) as unknown as Character['special'];
      const deviceStatus = succeeded || gmPlacement ? 'armed' as const : 'disarmed' as const;
      const deviceCharacter: Character = {
        ...deviceTemplate,
        id,
        name: `${pendingLayDevice.name} — ${deviceStatus}`,
        type: 'npc',
        race: 'robot',
        raceTags: [],
        level: 1,
        xp: 0,
        karma: 0,
        karmaLog: [],
        factionReputations: [],
        portrait: undefined,
        vehicle: undefined,
        vehicleCrew: undefined,
        traits: [],
        special: neutralSpecial,
        maxHp: 1,
        currentHp: 1,
        armorClass: 0,
        tempAC: 0,
        maxAP: 0,
        currentAP: 0,
        position: 'standing',
        sequence: 0,
        skills: zeroSkills,
        taggedSkills: [],
        unspentSkillPoints: 0,
        perks: [],
        perkTrackers: {},
        radiationResistance: 0,
        gasResistance: 0,
        gasResistanceSecondary: 0,
        gasResistanceInhaled: 0,
        gasResistanceContact: 0,
        electricityResistance: 0,
        poisonResistance: 0,
        equippedWeaponId: pendingLayDevice.id,
        leftHandWeaponId: undefined,
        rightHandWeaponId: undefined,
        inventoryWeaponIds: [pendingLayDevice.id],
        equippedBodyArmorId: undefined,
        equippedHelmetId: undefined,
        armorConditionStates: [],
        weaponAmmoStates: [],
        injuries: [],
        effects: [],
        isKnockedOut: false,
        knockOutRoundsLeft: 0,
        conditions: [],
        biography: placementActor ? `Placed by ${placementActor.name}.` : 'Placed by the GM.',
        naturalProtection: undefined,
        inStorage: false,
        areaEffects: [],
        combatDevice: {
          kind: pendingLayDevice.id.toLowerCase().includes('mine') || pendingLayDevice.name.toLowerCase().includes('mine') ? 'mine' : 'trap',
          weaponId: pendingLayDevice.id,
          ownerCharacterId: deviceOwnerCharacterId,
          status: deviceStatus,
        },
      };
      setPendingTrapBoardPlacement({
        character: deviceCharacter,
        initialCell: pendingLayPlacementCell,
        gmPlacement,
        actorId: placementActor?.id ?? null,
        actorName: placementActor?.name ?? null,
      });
    }
    setPendingLayDevice(null);
    setPendingLayPlacementCell(null);
    setPendingLayDeviceIsGmPlacement(false);
    setShowApActions(false);
    setCombatActionMenuDismissRequest(request => request + 1);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };

  // ─── Injury helpers for crit effects ─────────────────────────────────────────
  const makeInjury = useCallback((location: Injury['location'], description: string): Injury => ({
    ...createCombatInjury(genId(), { location, description }, attacker?.name, weapon?.name),
  }), [attacker, weapon]);

  // Pick a limb side (left/right) — prefer the side without an existing injury.
  const pickLimbSide = useCallback((kind: 'arm' | 'leg'): Injury['location'] => {
    const left = kind === 'arm' ? 'leftArm' : 'leftLeg';
    const right = kind === 'arm' ? 'rightArm' : 'rightLeg';
    const has = (loc: string) => (defender?.injuries ?? []).some(i => i.isActive && i.location === loc);
    if (has(left) && !has(right)) return right;
    if (has(right) && !has(left)) return left;
    return Math.random() < 0.5 ? left : right;
  }, [defender]);

  // Apply the aimed-shot targeted crit effect to the defender.
  const applyAimedCritEffect = useCallback(() => {
    if (!defender || !aimedCritPart) return;
    if (defender.vehicle) {
      const systemName = selectedVehicleDamageSystem?.name ?? 'selected system';
      const notes = [`Vehicle critical targets ${systemName}; character-only targeted effects are not applied.`];
      setAimedCritNotes(notes);
      setAimedCritApplied(true);
      if (!updateAttackAttemptWithCritical('hit', TARGETED_CRIT_EFFECTS[aimedCritPart].label, notes.join(' '))) {
        criticalEffectLoggedRef.current = true;
        app.addCombatLogEntry(
          `Critical effect against ${defender.name}: ${notes.join('; ')}`,
          'critical',
          attacker?.id,
          defender.id,
        );
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    const fx = TARGETED_CRIT_EFFECTS[aimedCritPart];
    const notes: string[] = [];
    if (fx.cripples === 'arm') {
      const selectedArm = aimedCritTarget?.bodyPart === 'arms'
        && (aimedCritTarget.injuryLocation === 'leftArm' || aimedCritTarget.injuryLocation === 'rightArm')
        ? aimedCritTarget.injuryLocation
        : null;
      const loc = selectedArm ?? pickLimbSide('arm');
      addInjury(defender.id, makeInjury(loc, 'Crippled arm'));
      notes.push(`Crippled ${loc}`);
    }
    if (fx.cripples === 'leg') {
      const selectedLeg = aimedCritTarget?.bodyPart === 'legs'
        && (aimedCritTarget.injuryLocation === 'leftLeg' || aimedCritTarget.injuryLocation === 'rightLeg')
        ? aimedCritTarget.injuryLocation
        : null;
      const loc = selectedLeg ?? pickLimbSide('leg');
      addInjury(defender.id, makeInjury(loc, 'Crippled leg'));
      notes.push(`Crippled ${loc}`);
    }
    if (fx.blinds) { addInjury(defender.id, makeInjury('eyes', 'Blindness')); notes.push('Blinded (PE → 1)'); }
    if (fx.knocksUnconscious) {
      // Unconscious targets drop prone automatically and skip their turns (1d4).
      const turns = rollDie(4);
      setPosition(defender.id, 'prone');
      setKnockedOut(defender.id, turns);
      notes.push(`Target knocked unconscious for ${turns} turn(s) — knocked prone`);
    }
    setAimedCritNotes(notes);
    setAimedCritApplied(true);
    const summary = describeCriticalHitOutcome(defender.name, {
      title: fx.label,
      damageMultiplier: fx.damageMultiplier,
      cripples: fx.cripples,
      blinds: fx.blinds,
      unconsciousTurns: fx.knocksUnconscious ? '1d4' : undefined,
    }, notes);
    if (!updateAttackAttemptWithCritical('hit', fx.label, summary) && notes.length) {
      criticalEffectLoggedRef.current = true;
      app.addCombatLogEntry(
        `Critical effect against ${defender.name}: ${notes.join('; ')}`,
        'critical',
        attacker?.id,
        defender.id,
      );
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  }, [app.addCombatLogEntry, attacker?.id, defender, aimedCritPart, aimedCritTarget, selectedVehicleDamageSystem?.name, pickLimbSide, addInjury, makeInjury, setPosition, setKnockedOut, updateAttackAttemptWithCritical]);

  const handleApplyDamage = useCallback(async () => {
    const firePackHit = !!defender
      && !defender.vehicle
      && weapon?.id === 'flamer'
      && loadedAmmo?.id === 'flamer_fire_pack'
      && shotResults.some(shot => shot.hit);
    if (defender?.vehicle && empAttack
      && (!selectedVehicleDamageSystem || !isVehicleSystemElectronic(selectedVehicleDamageSystem))) return;
    if (!defender || attackApplied.current || (totalDamage === 0 && totalRadiationExposure === 0 && !hasAppliedPoison && !firePackHit)) return;
    attackApplied.current = true;
    if (attacker && attackActor) {
      const shared = await submitOnlineCombatIntent({
        characterId: attackActor.id,
        kind: 'attack',
        stage: 'damage',
        summary: `${attacker.name} applies ${totalDamage} damage to ${defender.name}${totalRadiationExposure > 0 ? ` and ${totalRadiationExposure} radiation` : ''}${hasAppliedPoison ? ' with poison exposure' : ''}${critTableEntry ? ` (${critTableEntry.title})` : ''}`,
        apCost: 0,
        targetCharacterId: defender.id,
        damage: totalDamage,
        damagingHits: shotDamages?.filter(damage => damage && damage.physicalDmg > 0).length ?? 0,
        location: targetedBodyPart ?? undefined,
        vehicleSystemId: selectedVehicleDamageSystem?.id,
        empAttack,
        explosiveAttack: explosiveVehicleAttack,
        firePackHit,
        armorBypassCritical: !!critTableEntry?.bypassesArmor,
        radiation: totalRadiationExposure,
        weaponName: weapon?.name ?? 'Unarmed attack',
        poisonEffects: [
          ...appliedPoisonResults.map(result => ({
            targetCharacterId: defender.id,
            poisonType: result.poison.type,
            effectText: result.poison.effectText,
          })),
          ...appliedPoisonStreamResults.map(result => ({
            targetCharacterId: result.targetId,
            poisonType: result.poison.type,
            effectText: result.poison.effectText,
          })),
        ],
      });
      if (!shared) {
        attackApplied.current = false;
        return;
      }
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    if (totalDamage > 0 || firePackHit) applyCombatDamage(attackReceipt.current, defender.id, totalDamage,
      shotDamages?.filter(d => d && d.physicalDmg > 0).length ?? 0, targetedBodyPart ?? undefined,
      selectedVehicleDamageSystem?.id, attacker?.id, empAttack, explosiveVehicleAttack, firePackHit,
      !!critTableEntry?.bypassesArmor);
    if (hasDirectCombatDamage(totalDamage)) playCombatImpact();
    if (totalRadiationExposure > 0 && !defender.vehicle) adjustRadiation(defender.id, totalRadiationExposure);
    if (hasAppliedPoison && !defender.vehicle) applyPoisonExposure(appliedPoisonResults);
    if (appliedPoisonStreamResults.length > 0) applyPoisonStreamExposure(appliedPoisonStreamResults);
    const burstSummary = isBurst && shotResults.length > 1
      ? `${shotResults.filter(shot => shot.hit).length}/${shotResults.length} burst shots hit`
      : primaryIsCrit ? 'critically hits' : 'hits';
    recordAttackOutcome(burstSummary, totalDamage, [
      ...(totalRadiationExposure > 0 ? [`${totalRadiationExposure} radiation`] : []),
      ...(hasAppliedPoison ? ['poison exposure'] : []),
    ]);
    // Auto-apply the aimed-shot targeted crit injury (no hidden extra tap).
    if (primaryIsCrit && isAimed && aimedCritPart && !aimedCritApplied) {
      applyAimedCritEffect();
    }
    if (critTableEntry && critEffectNotes.length && !criticalEffectLoggedRef.current) {
      criticalEffectLoggedRef.current = true;
      app.addCombatLogEntry(
        `Critical effect against ${defender.name}: ${critEffectNotes.join('; ')}`,
        'critical',
        attacker?.id,
        defender.id,
      );
    }
    setDamageApplied(true);
  }, [app.addCombatLogEntry, critTableEntry, critEffectNotes, defender, totalDamage, totalRadiationExposure, hasAppliedPoison, appliedPoisonResults, appliedPoisonStreamResults, applyCombatDamage, shotDamages, shotResults, targetedBodyPart, selectedVehicleDamageSystem, attacker, attackActor, empAttack, explosiveVehicleAttack, adjustRadiation, applyPoisonExposure, applyPoisonStreamExposure, primaryIsCrit, isBurst, isAimed, aimedCritPart, aimedCritApplied, applyAimedCritEffect, playCombatImpact, recordAttackOutcome, weapon?.id, loadedAmmo?.id, submitOnlineCombatIntent]);

  // Apply a critical-hit table entry to the defender (shared by the 1d10 roll
  // and the manual "player rolled in real life" selection).
  const applyCritEntry = useCallback((entry: CritTableEntry, manual: boolean) => {
    if (!defender) return;
    // One resolution per critical event — repeated taps/rolls would stack
    // duplicate injuries. The entry resets when a new attack is rolled.
    if (critTableEntry) return;
    setCritTableEntry(entry);
    setShotDamages(null); setDamageApplied(false);
    const notes: string[] = [`${manual ? 'Manual pick' : 'Rolled'} ${entry.roll}: ${entry.title}`];
    if (defender.vehicle) {
      const resolution = resolveVehicleCriticalHit(defender, entry, selectedVehicleDamageSystem?.id);
      if (resolution) {
        if (resolution.character !== defender) updateCharacter(resolution.character);
        notes.push(...resolution.notes);
      }
      setCritEffectNotes(notes);
      updateAttackAttemptWithCritical(
        'hit',
        entry.title,
        describeCriticalHitOutcome(defender.name, entry, notes, true),
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    if (entry.cripples === 'arm') { const loc = pickLimbSide('arm'); addInjury(defender.id, makeInjury(loc, 'Crippled arm')); notes.push(`Crippled ${loc}`); }
    if (entry.cripples === 'leg') { const loc = pickLimbSide('leg'); addInjury(defender.id, makeInjury(loc, 'Crippled leg')); notes.push(`Crippled ${loc}`); }
    if (entry.blinds) { addInjury(defender.id, makeInjury('eyes', 'Blindness')); notes.push('Blinded (PE → 1)'); }
    if (entry.knockdown) { setPosition(defender.id, 'prone'); notes.push('Knocked down (prone)'); }
    if (entry.unconsciousTurns) {
      const turns = rollDie(4);
      // Unconscious targets drop prone automatically and skip their turns.
      setPosition(defender.id, 'prone');
      setKnockedOut(defender.id, turns);
      notes.push(`Unconscious for ${turns} turn(s) (${entry.unconsciousTurns}) — knocked prone`);
    }
    if (entry.instantDeath) { applyDamage(defender.id, defender.currentHp); notes.push('INSTANT DEATH — HP set to 0'); }
    setCritEffectNotes(notes);
    updateAttackAttemptWithCritical(
      'hit',
      entry.title,
      describeCriticalHitOutcome(defender.name, entry, notes),
    );
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  }, [defender, selectedVehicleDamageSystem, critTableEntry, pickLimbSide, addInjury, makeInjury, setPosition, setKnockedOut, applyDamage, updateCharacter, updateAttackAttemptWithCritical]);

  // Roll on the non-aimed critical-hit table (1d10) and apply the result.
  const rollCritTable = useCallback(() => {
    const critRoll = rollD10();
    const entry = CRITICAL_HIT_TABLE.find(e => e.roll === critRoll) ?? CRITICAL_HIT_TABLE[0];
    applyCritEntry(entry, false);
  }, [applyCritEntry]);

  // A critical failure must be resolved (rolled on the Critical Failure table)
  // before the attacker may continue — the failure effect can't be skipped.
  const critFailPending = isCritFail && !critFailEntry;
  // The attack button is blocked while a crit-fail is unresolved, or when the
  // attacker physically cannot make this attack (crippled arms / two-handed
  // block / prone melee).
  // A knocked-out attacker cannot act at all.
  const attackerKO = !!attacker?.isKnockedOut;
  const specialTechniqueUnavailable = !!specialUnarmedAttack && specialUnarmedEligibility?.eligible === false;
  const attackBlocked = critFailPending || cannotUseWeapons || twoHandedBlocked || proneMeleeBlocked || attackerKO || specialTechniqueUnavailable || !!boardAttackBlock;

  // Apply a critical-failure entry to the attacker. Random rolls and manual
  // row selections share this guarded path so effects and condition apply once.
  const applyCritFailEntry = useCallback((entry: CritFailTableEntry, manual: boolean) => {
    if (!attacker) return;
    if (critFailEntry) return;
    setCritFailEntry(entry);
    const notes: string[] = [`${manual ? 'Manual pick' : 'Rolled'} ${entry.roll}: ${entry.title}`];
    let apLost = 0;
    const isExplosiveOrEnergy = !!weapon && (weapon.damageType === 'explosion' || weapon.damageType === 'plasma' || weapon.damageType === 'laser' || weapon.damageType === 'fire' || weapon.skill === 'energyWeapons');

    if (weapon) {
      const nextCondition = conditionAfterCriticalFailure(conditionBoxes);
      setWeaponCondition(attacker.id, weapon.id, nextCondition);
      notes.push(`Weapon condition −10% (${nextCondition}/${CONDITION_BOXES_MAX} boxes filled)`);
    }
    if (entry.emptyAmmo) {
      if (weapon && weapon.magazineSize > 0) {
        spendAmmo(attacker.id, weapon.id, currentAmmo); // discard the whole magazine
        notes.push('Magazine discarded — ammo set to 0');
      } else notes.push('Gun does not fire (no magazine to discard)');
    }
    if (entry.jam) {
      if (weapon) { notes.push('Weapon jammed — 1 turn to unjam; ammo discarded'); if (weapon.magazineSize > 0) spendAmmo(attacker.id, weapon.id, currentAmmo); }
    }
    if (entry.loseAllAP) {
      const remainingAP = attacker.currentAP;
      if (remainingAP > 0 && spendAP(attacker.id, remainingAP)) apLost += remainingAP;
      notes.push('Lost all remaining AP');
    }
    if (entry.explode) {
      if (isExplosiveOrEnergy) {
        const dmg = rollDie(10) + rollDie(10) + rollDie(10) + 7;
        applyDamage(attacker.id, dmg);
        notes.push(`Weapon exploded — ${dmg} damage (3d10+7) to attacker; hits everyone within 2 hexes`);
      } else {
        notes.push('Weapon Explodes only applies to explosive/energy weapons — no effect');
      }
    }
    if (entry.damageSelfHalf) {
      if (weapon) {
        const maximumDamage = Math.max(0, weapon.damageDieCount * weapon.damageDie + weapon.damageBonus);
        const half = criticalFailureSelfDamage(weapon);
        // Attacker's own armor applies per normal damage rules.
        const selfBodyArmor = attackerSheet?.bodyArmor ?? null;
        const selfHelmet = attackerSheet?.helmet ?? null;
        const selfNatural = attacker.naturalProtection ?? getCharacterRaceDefinition(attacker)?.naturalProtection ?? null;
        const sp = combinedProtectionFor(weapon.damageType, selfBodyArmor as any, selfHelmet as any, selfNatural, shieldFor(attacker).prot, attackerSheet?.carriedToolDefensiveBuffs);
        const finalSelf = applyProtection(half, sp.dt, sp.dr);
        applyDamage(attacker.id, finalSelf);
        notes.push(`Damaged self — ${finalSelf} damage (half of maximum ${maximumDamage} = ${half}, then DT ${sp.dt} / DR ${sp.dr}% applied)`);
      }
    }
    if (entry.slipAndFall) {
      const remainingAP = attacker.currentAP;
      if (remainingAP > 0 && spendAP(attacker.id, remainingAP)) apLost += remainingAP;
      setPosition(attacker.id, 'prone');
      notes.push('Slipped and fell — lost all AP, now prone (must get up next round; no AGI AC while down)');
    }
    if (entry.breaks) {
      if (weapon) { setWeaponCondition(attacker.id, weapon.id, CONDITION_BOXES_MAX); notes.push('Weapon broken beyond repair'); }
    }
    if (entry.anvil) {
      const dmg = rollDie(10);
      applyDamage(attacker.id, dmg); // raw — DT/DR disregarded
      notes.push(`Anvil! ${dmg} raw damage to attacker (DT/DR ignored)`);
    }
    if (entry.displayOnly) {
      if (entry.roll === 4) notes.push('Dropped weapon — it fell to the ground (GM adjudicates)');
      if (entry.roll === 6) notes.push('Hit the next closest target instead (GM adjudicates)');
    }
    setCritFailNotes(notes);
    const attackSummary = describeCriticalFailureOutcome(attacker.name, entry, notes);
    if (!updateAttackAttemptWithCritical('failure', entry.title, attackSummary)) {
      app.addCombatLogEntry(
        appendApSpentToCombatLog(
          `Critical failure effect on ${attacker.name}: ${notes.join('; ')}`,
          apLost,
        ),
        'critical',
        attacker.id,
        defender?.id,
      );
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  }, [app.addCombatLogEntry, defender?.id, attacker, attackerSheet, weapon, critFailEntry, conditionBoxes, currentAmmo, spendAmmo, spendAP, applyDamage, setPosition, setWeaponCondition, updateAttackAttemptWithCritical]);

  // Roll on the Critical Failure table (1d10) and auto-apply to the ATTACKER.
  const rollCritFailTable = useCallback(() => {
    const failRoll = rollD10();
    const entry = CRITICAL_FAILURE_TABLE.find(e => e.roll === failRoll) ?? CRITICAL_FAILURE_TABLE[0];
    applyCritFailEntry(entry, false);
  }, [applyCritFailEntry]);

  // Display-level DT/DR (before calculateDamage is called) — armor + natural protection
  const displayProt = weapon ? combinedProtectionFor(weapon.damageType, bodyArmor as any, helmet as any, defenderNatural, defenderShield.prot, defenderSheet?.carriedToolDefensiveBuffs) : { dt: 0, dr: 0 };
  const displayProtectionBreakdown = resolveDamageProtection({
    baseDT: displayProt.dt,
    baseDR: tightNutsAdjustedDR(displayProt.dr, weapon?.damageType ?? 'normal', defender, defenderNatural),
    ammoIgnoresDT: loadedAmmo?.ignoresDT,
    ammoDRModifier: loadedAmmo?.drMod,
    ignoredDT: perkBonuses.ignoreDT,
    defenderDRModifier: defenderPerkDef.dr + (defenderEffectMods?.drMod ?? 0)
      + empShieldingResistance(defender, loadedAmmo, empAttack),
    damageResistanceCap: defender?.manualDerivedStats ? 100 : 90,
  });

  // Streamlined burst hit results
  const streamlinedHits = streamlinedDice.filter(d => d <= streamlinedHitThreshold && d > 0).length;
  const streamlinedMisses = streamlinedDice.length - streamlinedHits;
  const continueBurstAt = (requestedId?: string) => {
    if (!isBurst || !attacker || !weapon || !defender || !boardSource || !boardTarget) return;
    if (burstFollowup && !burstFollowup.used) { notify('Burst follow-up', 'Resolve the pending missed rounds before moving to another target.'); return; }
    const streamlined = burstMode === 'streamlined';
    if (streamlined ? !streamlinedRolled : !attackResolved) { notify('Burst follow-up', 'Roll the original burst first.'); return; }
    const hits = streamlined ? streamlinedHits : shotResults.filter(s => s.hit).length;
    const misses = streamlined ? streamlinedMisses : shotResults.filter(s => !s.hit).length;
    if (hits > 0 && (streamlined ? !streamlinedDmgResult : !damageApplied)) { notify('Burst follow-up', 'Apply the current target’s hit damage before resolving missed rounds at the next target.'); return; }
    if (misses === 0 || isCritFail) { notify('Burst follow-up', 'No unresolved missed rounds remain.'); return; }
    const order = burstFollowup?.queued ?? app.tacticalBoard.tokens
      .filter(t => t.characterId !== boardSource.characterId && t.characterId !== boardTarget.characterId
        && characters.some(c => c.id === t.characterId && !c.inStorage && c.currentHp > 0 && !c.combatDevice)
        && tokenDistance(boardSource, t, app.tacticalBoard) >= tokenDistance(boardSource, boardTarget, app.tacticalBoard)
        && burstConeContainsCell(
          boardSource,
          burstFollowup?.aim ?? boardTarget,
          t,
          app.tacticalBoard.grid,
          Math.ceil((effectiveRange + statRange) / app.tacticalBoard.metersPerCell),
        ))
      .sort((a, b) => tokenDistance(boardSource, a, app.tacticalBoard) - tokenDistance(boardSource, b, app.tacticalBoard)).map(t => t.characterId);
    const next = order.find(id => characters.some(c => c.id === id && !c.inStorage && c.currentHp > 0));
    if (!next) { notify('Burst follow-up', 'No further combatants lie in the burst cone. The remaining rounds miss.'); return; }
    if (requestedId && requestedId !== next) { notify('Burst follow-up', `Resolve the next nearest target first: ${characters.find(c => c.id === next)?.name}.`); return; }
    followupUsedRef.current = false;
    setBurstFollowup({
      attackerId: attacker.id, weaponId: weapon.id, targetId: next,
      aimTargetId: burstFollowup?.aimTargetId ?? defender.id,
      remaining: misses, queued: order.slice(order.indexOf(next) + 1),
      aim: burstFollowup?.aim ?? { q: boardTarget.q, r: boardTarget.r }, used: false,
    });
    setDefenderId(next); setSelectedVehicleSystemSelection(null);
  };

  const apActionsPopup = attacker && !attacker.vehicle ? (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
        {attacker.name} · Position: {(attacker.position ?? 'standing').toUpperCase()} · AP {Math.min(attacker.currentAP, attackerSheet?.maxAP ?? attacker.maxAP)}/{attackerSheet?.maxAP ?? attacker.maxAP}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {(attacker.position ?? 'standing') === 'standing' && (
          <TouchableOpacity style={{ flexGrow: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => handleApAction(AP_COSTS.CHANGE_POSITION, 'crouching')}>
            <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>CROUCH ({AP_COSTS.CHANGE_POSITION} AP)</Text>
          </TouchableOpacity>
        )}
        {(attacker.position ?? 'standing') === 'crouching' && (
          <>
            <TouchableOpacity style={{ flexGrow: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => handleApAction(AP_COSTS.CHANGE_POSITION, 'standing')}>
              <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>STAND ({AP_COSTS.CHANGE_POSITION} AP)</Text>
            </TouchableOpacity>
            <TouchableOpacity style={{ flexGrow: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => handleApAction(AP_COSTS.CHANGE_POSITION, 'prone')}>
              <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>PRONE ({AP_COSTS.CHANGE_POSITION} AP)</Text>
            </TouchableOpacity>
          </>
        )}
        {(attacker.position ?? 'standing') === 'prone' && (
          <TouchableOpacity style={{ flexGrow: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => handleApAction(AP_COSTS.CHANGE_POSITION, 'crouching')}>
            <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>CROUCH ({AP_COSTS.CHANGE_POSITION} AP)</Text>
          </TouchableOpacity>
        )}
      </View>
      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginTop: 2 }}>ACTIONS</Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {([
          { key: 'take_chems', label: 'TAKE CONSUMABLE', cost: CHEM_AP_COST, onPress: () => setShowChemPicker(true) },
          { key: 'equip', label: 'WEAPON/AMMO', cost: equipmentSwitchCost, onPress: () => openWeaponPicker(false) },
          { key: 'grab_use_item', label: 'GRAB / USE ITEM', cost: AP_COSTS.USE_ITEM, onPress: () => automaticInventoryTrackingEnabled
            ? setShowInventoryItemPicker(true)
            : handleGenericApAction(AP_COSTS.USE_ITEM, 'Grab / Use Item') },
          { key: 'use_skill', label: 'USE SKILL', cost: AP_COSTS.USE_SKILL, costText: 'GM AP', onPress: () => { setCompletionHealActionId(null); setShowCombatSkill(true); } },
          { key: 'lay_mine', label: 'LAY MINE', cost: AP_COSTS.LAYING_MINE, onPress: handleLayMine },
        ] as { key: string; label: string; cost: number; costText?: string; onPress: () => void }[]).map(action => {
          const opensPicker = action.key === 'take_chems' || action.key === 'equip'
            || (action.key === 'grab_use_item' && automaticInventoryTrackingEnabled);
          const disabled = action.key === 'use_skill'
            ? attacker.currentAP < 1
            : !opensPicker && attacker.currentAP < action.cost;
          return (
            <TouchableOpacity testID={`combat-action-${action.key === 'take_chems' ? 'take-chems' : action.key === 'equip' ? 'equip-switch' : action.key.replaceAll('_', '-')}`} key={action.key} disabled={disabled} style={{ minWidth: '30%', flexGrow: 1, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, opacity: disabled ? 0.4 : 1 }} onPress={action.onPress}>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{action.label}</Text>
              <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{action.costText ?? `${action.cost} AP`}</Text>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity disabled={attacker.currentAP < 1} style={{ minWidth: '30%', flexGrow: 1, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, opacity: attacker.currentAP < 1 ? 0.4 : 1 }} onPress={handleSetupTripod}>
          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground }}>SET UP TRIPOD</Text>
          <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>ALL AP</Text>
        </TouchableOpacity>
      </View>
      <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, fontStyle: 'italic', textAlign: 'center' }}>
        GM ACTIONS
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <TouchableOpacity style={{ minWidth: '30%', flexGrow: 1, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.mutedForeground }} onPress={() => openWeaponPicker(true)}>
          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground }}>SET WEAPON</Text>
          <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>FREE</Text>
        </TouchableOpacity>
        {!defender && (
          <TouchableOpacity
            testID="gm-reset-ap-turn-visualizer"
            style={{ minWidth: '30%', flexGrow: 1, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.mutedForeground }}
            onPress={handleResetVisualizerAP}
          >
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground }}>RESET AP / TURN</Text>
            <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>ALL CHARACTERS</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  ) : <Text style={{ color: colors.mutedForeground }}>Select a player character to view movement and actions.</Text>;

  const attackModifierSummary = canConfigureAttack ? (
    <View testID="combat-visualizer-to-hit-breakdown" style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 12, borderWidth: 1, borderColor: colors.border, gap: 3 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.4 }}>CHANCE TO HIT MODIFIERS</Text>
        <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: firstShotChance >= 60 ? '#4a8c3f' : firstShotChance >= 35 ? colors.primary : colors.destructive }}>{firstShotChance}%</Text>
      </View>
      <FormulaLine label="Base skill" value={`${baseSkill}%`} color={colors.primary} />
      {loadedAmmo && ammoAccuracyModifier && (
        <View style={{ paddingVertical: 2, gap: 1 }}>
          <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{ammoAccuracyModifier.category} · {loadedAmmo.name}</Text>
          <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: ammoToHitAdjust > 0 ? '#4a8c3f' : colors.destructive }}>{ammoAccuracyModifier.adjustmentText}</Text>
        </View>
      )}
      {rangeMod !== 0 && <FormulaLine label={`Range · weapon range ${effectiveRange}`} value={`${rangeMod >= 0 ? '+' : ''}${rangeMod}%`} color={rangeMod > 0 ? '#4a8c3f' : colors.destructive} />}
      {effectiveLightPenalty !== 0 && <FormulaLine label={`Light${perkBonuses.lightReduction > 0 ? ' (reduced by perk)' : ''}`} value={`−${effectiveLightPenalty}%`} color={colors.destructive} />}
      {specialUnarmedAttack?.armorClassPiercing
        ? <FormulaLine label="Armor Class (piercing technique)" value="IGNORED" color="#4a8c3f" />
        : <FormulaLine label="Target Armor Class" value={`−${defenderAC}%`} color={colors.destructive} />}
      {defender?.tempAC && defender.tempAC > 0 ? <FormulaLine label="Temporary AC" value={`+${defender.tempAC} from unspent AP`} color={colors.mutedForeground} /> : null}
      {vehicleMotionPenalty !== 0 && <FormulaLine label="Moving target vehicle" value={`${vehicleMotionPenalty}%`} color={colors.destructive} />}
      {crewAttackPenalty !== 0 && <FormulaLine label="Attacking from moving vehicle" value={`${crewAttackPenalty}%`} color={colors.destructive} />}
      {coverPenalty !== 0 && <FormulaLine label="Cover" value={`−${coverPenalty}%`} color={colors.destructive} />}
      {weaponBonus !== 0 && <FormulaLine label="Manual to-hit adjustment" value={`${weaponBonus >= 0 ? '+' : ''}${weaponBonus}%`} color={weaponBonus > 0 ? '#4a8c3f' : colors.destructive} />}
      {modBonuses.toHit !== 0 && <FormulaLine label="Weapon modifications" value={`${modBonuses.toHit >= 0 ? '+' : ''}${modBonuses.toHit}%`} color={modBonuses.toHit > 0 ? '#4a8c3f' : colors.destructive} />}
      {conditionPenalty > 0 && <FormulaLine label="Weapon condition" value={`−${conditionPenalty}%`} color={colors.destructive} />}
      {positionBonus !== 0 && <FormulaLine label={`Position · ${POSITION_OPTIONS[posIdxFromChar].label}`} value={`+${positionBonus}%`} color="#4a8c3f" />}
      {targetedPenalty !== 0 && <FormulaLine label={`Targeted · ${TARGETED_OPTIONS[effTargetedIdx].label}`} value={`−${targetedPenalty}%`} color={colors.destructive} />}
      {perkBonuses.toHit !== 0 && <FormulaLine label="Perk bonus" value={`+${perkBonuses.toHit}%`} color="#4a8c3f" />}
      {(traitEffects.toHitBonus ?? 0) !== 0 && <FormulaLine label="Trait bonus" value={`+${traitEffects.toHitBonus}%`} color="#4a8c3f" />}
      {oneHanderToHit !== 0 && <FormulaLine label={weaponHands === 1 ? 'One Hander · one-handed weapon' : 'One Hander · two-handed weapon'} value={`${oneHanderToHit > 0 ? '+' : ''}${oneHanderToHit}%`} color={oneHanderToHit > 0 ? '#4a8c3f' : colors.destructive} />}
      {strReqPenalty > 0 && <FormulaLine label={`Strength requirement · ${attackerStr}/${effectiveMinStr}`} value={`−${strReqPenalty}%`} color={colors.destructive} />}
      {isBurst && effectiveBurstShots > 1 && <FormulaLine label="Burst penalties" value={burstPenalties.slice(1).map(value => `${value}%`).join(', ')} color={colors.destructive} />}
      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 4 }} />
      <FormulaLine label="Chance to hit" value={`${firstShotChance}%`} color={firstShotChance >= 60 ? '#4a8c3f' : firstShotChance >= 35 ? colors.primary : colors.destructive} />
      <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.primary, marginTop: 2 }}>
        Critical chance: {totalCritChance}% (base {attackerBaseCrit}%{aimCritBonus > 0 ? ` + aimed ${aimCritBonus}%` : ''}{perkBonuses.critChance > 0 ? ` + perks ${perkBonuses.critChance}%` : ''}{specialCritBonus > 0 ? ` + ${specialUnarmedAttack?.name} ${specialCritBonus}%` : ''}{helmetHeadCritReduction > 0 ? ` − helmet ${helmetHeadCritReduction}%` : ''})
      </Text>
      {customCriticalChanceBreakdown.length > 0 && (
        <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
          Custom perks: {customCriticalChanceBreakdown.join(', ')}
        </Text>
      )}
      {luckPerkApplies && <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.primary }}>{sniperApplies ? 'Sniper' : 'Slayer'}: on a hit, also crit if 1d10 ≤ Luck ({attackerLuck})</Text>}
    </View>
  ) : null;

  const attackResultActionsLocked = attackResolved || rolling;
  const renderAttackRollPopup = (onRoll: () => void) => canRoll && !usesAreaAttackProfile && (!isBurst || burstMode === 'complex') ? (
    <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 10 }}>
      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>PERCENTILE ROLL (d10 × 10 + d10)</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 }}>
        <View style={{ alignItems: 'center', gap: 4 }}>
          <DieFace face={tensFace} rolling={rolling} label="× 10" highlight />
          {tensFace !== null && <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>= {digitVal(tensFace) * 10}</Text>}
        </View>
        <Text style={{ fontSize: 22, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>+</Text>
        <View style={{ alignItems: 'center', gap: 4 }}>
          <DieFace face={unitsFace} rolling={rolling} label="units" />
          {unitsFace !== null && <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>= {digitVal(unitsFace)}</Text>}
        </View>
        {rollTotal !== null && (
          <View style={{ alignItems: 'center' }}>
            <Text style={{ fontSize: 13, color: colors.mutedForeground }}>=</Text>
            <Text style={{ fontSize: 42, fontFamily: 'Inter_700Bold', color: colors.primary, lineHeight: 48 }}>{String(rollTotal).padStart(2, '0')}</Text>
          </View>
        )}
      </View>
      {attackResolved && (
        <View testID="combat-visualizer-attack-outcome" style={{ alignItems: 'center', gap: 3, padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: shotResults[0]?.hit ? '#4a8c3f' : colors.destructive, backgroundColor: shotResults[0]?.hit ? '#4a8c3f18' : colors.destructive + '18' }}>
          {shotResults.map((shot, index) => (
            <View key={shot.index} style={{ alignItems: 'center', gap: 2 }}>
              <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: shot.hit ? '#4a8c3f' : colors.destructive }}>
                {shot.isCrit ? 'CRITICAL HIT' : shot.isCritFail ? 'CRITICAL FAILURE' : shot.hit ? (physicalHitConfirmed ? 'HIT CONFIRMED' : 'HIT') : 'MISS'}
              </Text>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>
                {shot.roll === null ? (shot.hit ? 'Manual hit confirmation' : 'Manual critical-failure confirmation') : `Roll ${String(shot.roll).padStart(2, '0')} vs ${shot.chanceToHit}%`}
                {shot.penalty !== 0 ? ` · ${shot.penalty}% burst penalty` : ''}
                {shot.roll !== null && shot.hit ? ` · beat by ${shot.margin}%` : ''}
              </Text>
              {index < shotResults.length - 1 ? <View style={{ height: 1, alignSelf: 'stretch', backgroundColor: colors.border, marginVertical: 5 }} /> : null}
            </View>
          ))}
        </View>
      )}
      <TouchableOpacity testID="combat-roll-for-attack" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, paddingVertical: 12, gap: 8, backgroundColor: (canRoll && !attackBlocked && attackRollReady && !attackResultActionsLocked) ? colors.primary : colors.secondary, opacity: (canRoll && !attackBlocked && attackRollReady && !attackResultActionsLocked) ? 1 : 0.45 }} onPress={onRoll} disabled={!canRoll || !!attackBlocked || !attackRollReady || attackResultActionsLocked}>
        <Feather name="crosshair" size={16} color={canRoll && attackRollReady && !attackResultActionsLocked ? colors.primaryForeground : colors.mutedForeground} />
        <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: canRoll && attackRollReady && !attackResultActionsLocked ? colors.primaryForeground : colors.mutedForeground }}>ROLL FOR ATTACK</Text>
      </TouchableOpacity>
      <TouchableOpacity testID="combat-confirm-physical-hit" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, paddingVertical: 11, gap: 8, backgroundColor: colors.secondary, borderWidth: 1, borderColor: physicalHitConfirmed ? '#4a8c3f' : colors.primary, opacity: (!canRoll || attackBlocked || isBurst || !attackOutcomeReady || attackResultActionsLocked) ? 0.45 : 1 }} onPress={confirmPhysicalHit} disabled={!canRoll || !!attackBlocked || isBurst || !attackOutcomeReady || attackResultActionsLocked}>
        <Feather name="check-circle" size={16} color={physicalHitConfirmed && !attackResultActionsLocked ? '#4a8c3f' : attackResultActionsLocked ? colors.mutedForeground : colors.primary} />
        <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: attackResultActionsLocked ? colors.mutedForeground : physicalHitConfirmed ? '#4a8c3f' : colors.primary }}>{physicalHitConfirmed ? 'PHYSICAL HIT CONFIRMED' : 'CONFIRM PHYSICAL HIT'}</Text>
      </TouchableOpacity>
      <TouchableOpacity testID="combat-confirm-critical-hit" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, paddingVertical: 11, gap: 8, backgroundColor: colors.secondary, borderWidth: 1, borderColor: primaryIsCrit ? '#4a8c3f' : colors.primary, opacity: (!canRoll || attackBlocked || isBurst || !attackOutcomeReady || attackResultActionsLocked) ? 0.45 : 1 }} onPress={() => confirmManualCritical('hit')} disabled={!canRoll || !!attackBlocked || isBurst || !attackOutcomeReady || attackResultActionsLocked}>
        <Feather name="zap" size={16} color={primaryIsCrit && !attackResultActionsLocked ? '#4a8c3f' : attackResultActionsLocked ? colors.mutedForeground : colors.primary} />
        <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: attackResultActionsLocked ? colors.mutedForeground : primaryIsCrit ? '#4a8c3f' : colors.primary }}>{primaryIsCrit ? 'CRITICAL HIT CONFIRMED' : 'CONFIRM CRITICAL HIT'}</Text>
      </TouchableOpacity>
      <TouchableOpacity testID="combat-confirm-critical-failure" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, paddingVertical: 11, gap: 8, backgroundColor: colors.secondary, borderWidth: 1, borderColor: isCritFail && !attackResultActionsLocked ? colors.destructive : colors.border, opacity: (!canRoll || attackBlocked || isBurst || !attackOutcomeReady || attackResultActionsLocked) ? 0.45 : 1 }} onPress={() => confirmManualCritical('fail')} disabled={!canRoll || !!attackBlocked || isBurst || !attackOutcomeReady || attackResultActionsLocked}>
        <Feather name="alert-triangle" size={16} color={attackResultActionsLocked ? colors.mutedForeground : colors.destructive} />
        <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: attackResultActionsLocked ? colors.mutedForeground : colors.destructive }}>{isCritFail ? 'CRITICAL FAIL CONFIRMED' : 'CONFIRM CRITICAL FAIL'}</Text>
      </TouchableOpacity>
      <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center' }}>
        {isBurst ? 'Manual outcome confirmation is available for single attacks only.' : 'Confirm AP and ammunition before rolling. Manual hit confirmation uses the same committed attack.'}
      </Text>
      {attackResolved && <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center' }}>Finish this result, then press CONFIRM RESULTS to prepare the next attack.</Text>}
    </View>
  ) : null;
  const attackRollPopup = renderAttackRollPopup(rollDice);
  const visualizerAttackRollPopup = renderAttackRollPopup(rollDiceFromVisualizer);

  const attackTargetPopup = weaponCanTarget && defender?.vehicle ? (
    <View style={{ gap: 7, padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1 }}>VEHICLE SYSTEM TARGET</Text>
      <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Every attack at a vehicle must target a named system. Moving vehicles still impose −10%.{empAttack ? ' EMP only affects electronic systems.' : ''}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {(defenderVehiclePerformance?.systems ?? defender.vehicle.systems).filter(system => !empAttack || isVehicleSystemElectronic(system)).map(system => {
          const selected = selectedVehicleSystem?.id === system.id;
          return (
            <TouchableOpacity key={system.id} testID={`visualizer-vehicle-target-${system.id}`} accessibilityRole="radio" accessibilityState={{ selected }} onPress={() => setSelectedVehicleSystemSelection({ defenderId: defender.id, systemId: system.id })} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: selected ? colors.primary : colors.secondary, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: selected ? colors.primaryForeground : colors.foreground }}>{system.name}</Text>
              <Text style={{ fontSize: 9, color: selected ? colors.primaryForeground + 'cc' : colors.mutedForeground }}>{system.currentHp}/{system.maxHp} HP</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  ) : null;

  const applyStreamlinedBurstDamage = () => {
    if (attackApplied.current || !weapon || !defender) return;
    attackApplied.current = true;
    const burstProt = combinedProtectionFor(weapon.damageType, bodyArmor as any, helmet as any, defenderNatural, defenderShield.prot, defenderSheet?.carriedToolDefensiveBuffs);
    const protection = resolveDamageProtection({
      baseDT: burstProt.dt,
      baseDR: burstProt.dr,
      ammoIgnoresDT: loadedAmmo?.ignoresDT,
      ammoDRModifier: loadedAmmo?.drMod,
      ignoredDT: perkBonuses.ignoreDT,
      defenderDRModifier: defenderPerkDef.dr + (defenderEffectMods?.drMod ?? 0)
        + empShieldingResistance(defender, loadedAmmo, empAttack),
      damageResistanceCap: defender?.manualDerivedStats ? 100 : 90,
    });
    const raceMeleeBonus = isMelee && attacker
      ? (getCharacterRaceDefinition(attacker)?.bonusMeleeDamage ?? 0)
      : 0;
    const hthPerkBonus = 2 * perkRankForWeapon(attacker, 'bonus_hth_damage', weapon);
    const traitMeleeBonus = isMelee && attacker ? (computeTraitEffects(attacker).meleeDamageBonus ?? 0) : 0;
    const meleeDmgBonus = isMelee
      ? Math.max(0, (attackerSheet?.meleeDamage ?? 0) + raceMeleeBonus + hthPerkBonus + traitMeleeBonus)
      : 0;
    const poisonResults: PoisonResistanceResult[] = [];
    const componentBreakdown: string[] = [];
    let radiationExposure = 0;
    let damagingHits = 0;
    const perHit = Array.from({ length: streamlinedHits }, (_, hitIndex) => {
      const damageRoll = rollWeaponAmmoDamage(weapon, loadedAmmo, rollDie, {
        shotCountMultiplier: doubleShotActive ? 2 : 1,
      });
      const raw = damageRoll.totalDamage + meleeDmgBonus + modBonuses.damage + perkBonuses.damage;
      let physicalDamage = applyProtection(raw, protection.effectiveDT, protection.effectiveDR);
      if (loadedAmmo?.components?.length) {
        const componentResult = resolveAmmoDamageComponents({
          components: scaleAmmoDamageComponents(loadedAmmo.components, doubleShotActive ? 2 : 1),
          rollDie,
          radiationResistance: defenderRadiationResistance,
          resolveProtection: damageType => {
            const typed = combinedProtectionFor(damageType, bodyArmor as any, helmet as any, defenderNatural, defenderShield.prot, defenderSheet?.carriedToolDefensiveBuffs);
            const typedPerks = computeDefensivePerkBonuses(defender, damageType, getPerkById);
            const resolved = resolveDamageProtection({
              baseDT: typed.dt,
              baseDR: tightNutsAdjustedDR(typed.dr, damageType, defender, defenderNatural),
              ammoIgnoresDT: loadedAmmo.ignoresDT,
              ammoDRModifier: loadedAmmo.drMod,
              ignoredDT: perkBonuses.ignoreDT,
              defenderDRModifier: typedPerks.dr + (defenderEffectMods?.drMod ?? 0)
                + (customDefenderPerkEffects.damageResistance[damageType] ?? 0)
                + empShieldingResistance(defender, loadedAmmo, empAttack),
              damageResistanceCap: defender?.manualDerivedStats ? 100 : 90,
            });
            return { damageThreshold: resolved.effectiveDT, damageResistance: resolved.effectiveDR };
          },
        });
        physicalDamage += componentResult.totalHpDamage;
        radiationExposure += componentResult.totalRadiation;
        componentResult.components.forEach(component => {
          componentBreakdown.push(
            `Hit ${hitIndex + 1} · ${component.component.label}: ${component.rawDamage} ${component.component.type === 'radiation'
              ? `radiation; ${defenderRadiationResistance}% resistance → ${component.finalRadiation ?? 0} applied`
              : `${component.component.type} → ${component.finalHp ?? 0} HP`}`,
          );
        });
      }
      const hitPoisonResults = attackPoisons.map(poison =>
        resolvePoisonResistance(poison, defenderSheet?.poisonResistance ?? 0, Math.floor(Math.random() * 100) + 1));
      poisonResults.push(...hitPoisonResults);
      if (physicalDamage > 0) damagingHits += 1;
      return physicalDamage;
    });
    const totalBurstDmg = perHit.reduce((a, b) => a + b, 0);
    setStreamlinedDmgResult({ perHit, total: totalBurstDmg, protection, poisonResults, componentBreakdown, radiationExposure });
    recordAttackOutcome(
      streamlinedHits > 0 ? `${streamlinedHits}/${effectiveBurstShots} burst shots hit` : 'misses',
      totalBurstDmg,
      [
        ...(radiationExposure > 0 ? [`${radiationExposure} radiation`] : []),
        ...(poisonResults.some(result => result.applied) ? ['poison exposure'] : []),
      ],
    );
    if (totalBurstDmg > 0) applyCombatDamage(
      attackReceipt.current, defender.id, totalBurstDmg, damagingHits, undefined,
      selectedVehicleSystem?.id, attacker?.id, empAttack, explosiveVehicleAttack,
    );
    if (radiationExposure > 0 && !defender.vehicle) adjustRadiation(defender.id, radiationExposure);
    if (!defender.vehicle) applyPoisonExposure(poisonResults);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const renderStreamlinedBurstPopup = (onRoll: () => void) => canRoll && !usesAreaAttackProfile && isBurst && burstMode === 'streamlined' ? (
    <View style={{ gap: 10, padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.2 }}>BURST · {burstShots} SHOTS · HIT ON {streamlinedHitThreshold} OR LESS</Text>
      {streamlinedDice.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, justifyContent: 'center' }}>
          {streamlinedDice.map((die, index) => <DieFace key={index} face={die === 0 ? 10 : die} rolling={false} label={`Die ${index + 1}`} hit={die > 0 && die <= streamlinedHitThreshold} />)}
        </View>
      )}
      {streamlinedRolled && <Text style={{ textAlign: 'center', color: colors.foreground, fontSize: 13, fontFamily: 'Inter_700Bold' }}>{streamlinedHits} hits · {streamlinedMisses} misses</Text>}
      <TouchableOpacity testID="combat-roll-streamlined-burst" disabled={!canRoll || !!attackBlocked || !attackRollReady} onPress={onRoll} style={{ paddingVertical: 12, alignItems: 'center', borderRadius: colors.radius, backgroundColor: canRoll && !attackBlocked && attackRollReady ? colors.primary : colors.secondary, opacity: canRoll && !attackBlocked && attackRollReady ? 1 : 0.5 }}>
        <Text style={{ color: canRoll && !attackBlocked && attackRollReady ? colors.primaryForeground : colors.mutedForeground, fontSize: 13, fontFamily: 'Inter_700Bold' }}>ROLL BURST</Text>
      </TouchableOpacity>
      {streamlinedRolled && streamlinedHits > 0 && !streamlinedDmgResult && (
        <TouchableOpacity onPress={applyStreamlinedBurstDamage} style={{ paddingVertical: 12, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.secondary }}>
          <Text style={{ color: colors.primary, fontSize: 12, fontFamily: 'Inter_700Bold' }}>ROLL & APPLY {streamlinedHits} HIT DAMAGE</Text>
        </TouchableOpacity>
      )}
      {streamlinedDmgResult && <Text style={{ color: colors.destructive, textAlign: 'center', fontSize: 14, fontFamily: 'Inter_700Bold' }}>{streamlinedDmgResult.total} total damage applied</Text>}
    </View>
  ) : null;
  const visualizerStreamlinedBurstPopup = renderStreamlinedBurstPopup(rollStreamlinedFromVisualizer);

  const attackPopup = (
    <View style={{ gap: 10 }}>
      <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>
        {attacker?.name ?? 'No attacker'} → {defender?.name ?? 'Select a defender'}{weapon ? ` · ${compactWeaponCombatLabel(weapon)}` : ''}
      </Text>
      {attackBlocked && <Text style={{ color: colors.destructive, fontSize: 11 }}>{attackBlocked}</Text>}
      {!aimingSpendsAP && !apSpent && !burstFollowup && canRoll && !usesAreaAttackProfile && (
        <TouchableOpacity testID="combat-visualizer-confirm-attack-spend" disabled={!attackerHasAP || !attackerHasAmmoForAttack || !!attackBlocked} onPress={() => { void handleSpendAP(); }} style={{ paddingVertical: 10, borderRadius: colors.radius, backgroundColor: attackerHasAP && attackerHasAmmoForAttack && !attackBlocked ? colors.primary : colors.secondary, opacity: attackerHasAP && attackerHasAmmoForAttack && !attackBlocked ? 1 : 0.5 }}>
          <Text style={{ textAlign: 'center', color: attackerHasAP && attackerHasAmmoForAttack && !attackBlocked ? colors.primaryForeground : colors.mutedForeground, fontSize: 12, fontFamily: 'Inter_700Bold' }}>
            CONFIRM ATTACK - SPEND {effectiveAPCost} AP
          </Text>
        </TouchableOpacity>
      )}
      {aimingSpendsAP && !apSpent && !burstFollowup && canRoll && !usesAreaAttackProfile ? (
        <TouchableOpacity
          testID="combat-visualizer-confirm-aim-spend"
          accessibilityRole="button"
          accessibilityLabel={`${isAimed ? 'Confirm aim' : 'Confirm attack'} and spend ${effectiveAPCost} AP`}
          disabled={!attackerHasAP || !attackerHasAmmoForAttack || !!attackBlocked}
          onPress={() => { void handleSpendAP(effectiveAPCost); }}
          style={{ paddingVertical: 10, borderRadius: colors.radius, backgroundColor: attackerHasAP && attackerHasAmmoForAttack && !attackBlocked ? colors.primary : colors.secondary, opacity: attackerHasAP && attackerHasAmmoForAttack && !attackBlocked ? 1 : 0.5 }}
        >
          <Text style={{ textAlign: 'center', color: attackerHasAP && attackerHasAmmoForAttack && !attackBlocked ? colors.primaryForeground : colors.mutedForeground, fontSize: 12, fontFamily: 'Inter_700Bold' }}>
            {isAimed ? 'CONFIRM AIM' : 'CONFIRM ATTACK'} - SPEND {effectiveAPCost} AP
          </Text>
        </TouchableOpacity>
      ) : null}
      {!burstFollowup && !attackerHasAmmoForAttack && canRoll && !usesAreaAttackProfile ? (
        <Text style={{ color: colors.destructive, fontSize: 10, textAlign: 'center' }}>
          {attackAmmoCost} loaded {attackAmmoCost === 1 ? 'round is' : 'rounds are'} required; {currentAmmo} loaded.
        </Text>
      ) : null}
      {attackTargetPopup}
      {attackModifierSummary}
      {usesAreaAttackProfile ? (
        <TouchableOpacity onPress={openWeaponAreaAttack} disabled={!weaponAreaAttack} style={{ paddingVertical: 12, borderRadius: colors.radius, alignItems: 'center', backgroundColor: colors.destructive, opacity: weaponAreaAttack ? 1 : 0.45 }}>
          <Text style={{ color: '#fff', fontSize: 12, fontFamily: 'Inter_700Bold' }}>OPEN BLAST ZONE ASSIGNMENT</Text>
        </TouchableOpacity>
      ) : isBurst && burstMode === 'streamlined' ? visualizerStreamlinedBurstPopup : visualizerAttackRollPopup}
      {!canRoll && <Text style={{ color: colors.mutedForeground, textAlign: 'center', fontSize: 11 }}>Select an attacker, a defender, and a usable weapon first.</Text>}
    </View>
  );

  const damageCalculationPanel = attackResolved && !usesAreaAttackProfile && !isVehicleCannonAreaAttack
    && shotResults.some(s => s.hit)
    && !explosiveAmmoSplashPopupRequired
    && weapon && (!isBurst || burstMode === 'complex') ? (
    <View testID="combat-visualizer-damage-panel" style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 10 }}>
      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>DAMAGE CALCULATION</Text>
      <View style={{ gap: 2 }}>
        <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
          {doubleShotActive ? `Double-shot: ${weapon.damageDieCount * 2}` : weapon.damageDieCount}d{weapon.damageDie}{weapon.damageBonus > 0 ? `+${weapon.damageBonus * (doubleShotActive ? 2 : 1)}` : ''} · {weapon.damageType.toUpperCase()}
        </Text>
        <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>
          {DAMAGE_TYPE_LABELS[weapon.damageType]} PROTECTION
        </Text>
        <ProtectionBreakdownLines protection={displayProtectionBreakdown} ammoName={loadedAmmo?.name} />
        <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
          Formula: max(0,(base−DT)×(1−DR%))
        </Text>
        {perkBonuses.damage > 0 && <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: '#4a8c3f' }}>Perk damage bonus: +{perkBonuses.damage}</Text>}
      </View>

      <View style={{ gap: 6 }}>
        <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.5 }}>PHYSICAL DAMAGE DICE (OPTIONAL)</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            testID="combat-visualizer-damage-override"
            value={damageOverride}
            editable={!damageApplied}
            onChangeText={(value) => {
              setDamageOverride(value.replace(/[^0-9]/g, ''));
              setShotDamages(null);
              setDamageApplied(false);
            }}
            keyboardType="number-pad"
            placeholder="Enter weapon + ammo dice total"
            placeholderTextColor={colors.mutedForeground}
            style={{ flex: 1, color: colors.foreground, backgroundColor: colors.secondary, borderWidth: 1, borderColor: damageOverride ? colors.primary : colors.border, borderRadius: colors.radius, paddingHorizontal: 12, paddingVertical: 10, fontFamily: 'Inter_600SemiBold', fontSize: 13 }}
          />
          {damageOverride !== '' && (
            <TouchableOpacity
              disabled={damageApplied}
              onPress={() => {
                setDamageOverride('');
                setShotDamages(null);
                setDamageApplied(false);
              }}
              style={{ paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}
            >
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>CLEAR</Text>
            </TouchableOpacity>
          )}
        </View>
        <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
          {loadedAmmo?.components?.length
            ? 'Replaces the weapon’s initial dice. Custom ammunition components remain independently rolled; critical multipliers, traits, flat bonuses, DT, and DR still apply.'
            : 'Replaces only the initial weapon and ammunition dice. Critical multipliers, flat bonuses, DT, and DR still apply.'}
        </Text>
      </View>

      {!shotDamages ? (
        <TouchableOpacity testID="combat-visualizer-roll-damage" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, paddingVertical: 12, gap: 8, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.primary }} onPress={calculateDamage}>
          <Feather name="zap" size={16} color={colors.primary} />
          <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: colors.primary }}>ROLL DAMAGE{primaryIsCrit ? ' (CRIT)' : ''}</Text>
        </TouchableOpacity>
      ) : (
        <>
          {shotDamages.map((dmg, i) => !dmg ? (
            <View key={i} style={{ borderWidth: 1, borderRadius: colors.radius, padding: 10, borderColor: colors.border }}>
              <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>Shot {i + 1}: MISS</Text>
            </View>
          ) : (
            <View key={i} style={{ borderWidth: 1, borderRadius: colors.radius, padding: 10, borderColor: colors.border, gap: 4 }}>
              <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: colors.primary }}>Shot {i + 1}{dmg.critMultiplier > 1 ? ` ⚡ ×${dmg.critMultiplier} CRIT` : ''}</Text>
              <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
                {dmg.manualBaseDamage !== null ? `Physical dice total: ${dmg.manualBaseDamage}` : `Weapon/ammo dice: [${dmg.baseRolls.join(', ')}]`}{weapon.damageBonus > 0 ? ` +${weapon.damageBonus} wpn` : ''}
                {dmg.meleeDmgBonus > 0 ? ` +${dmg.meleeDmgBonus} MD` : ''}{modBonuses.damage > 0 ? ` +${modBonuses.damage} mods` : ''}{perkBonuses.damage > 0 ? ` +${perkBonuses.damage} perks` : ''}{dmg.critMultiplier > 1 ? ` ×${dmg.critMultiplier}` : ''} = {dmg.baseDmg}
              </Text>
              {dmg.critNotes.length > 0 && dmg.critNotes.map((n, k) => <Text key={k} style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.primary }}>⚡ {n}</Text>)}
              <ProtectionBreakdownLines protection={dmg.protection} ammoName={loadedAmmo?.name} />
              <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>− DT {dmg.combinedDT} → {dmg.afterDT}</Text>
              {dmg.combinedDR > 0 && <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>× (1 − DR {dmg.combinedDR}%) → {dmg.physicalDmg}</Text>}
              {dmg.componentBreakdown.map((line, index) => <Text key={index} style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.primary }}>{line}</Text>)}
              {dmg.radiationExposure > 0 && <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.primary }}>Resolved radiation: {dmg.radiationExposure}</Text>}
              {dmg.poisonResults.map(result => (
                <Text key={result.poison.type} style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: result.applied ? colors.destructive : '#4a8c3f' }}>
                  Poison Type {result.poison.type}: rolled {result.roll} vs {result.resistance}% — {result.applied ? `NOT RESISTED${result.hourlyDamage > 0 ? ` · ${result.hourlyDamage} HP/hour is recorded in the poison status` : ' · status applied'}` : 'RESISTED'}
                </Text>
              ))}
              {dmg.poisonStreamResults.map(result => (
                <Text key={`${result.targetId}-${result.poison.type}`} style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: result.applied ? colors.destructive : '#4a8c3f' }}>
                  Poison Type {result.poison.type} → {characters.find(character => character.id === result.targetId)?.name ?? 'Creature'}: rolled {result.roll} vs {result.resistance}% — {result.applied ? 'NOT RESISTED · status applied; no direct HP damage' : 'RESISTED'}
                </Text>
              ))}
              <Text style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: dmg.finalDmg > 0 ? colors.destructive : colors.mutedForeground }}>= {dmg.finalDmg} damage</Text>
            </View>
          ))}

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10 }}>
            <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1 }}>TOTAL DAMAGE</Text>
            <Text style={{ fontSize: 36, fontFamily: 'Inter_700Bold', color: colors.destructive }}>{totalDamage}</Text>
          </View>
          {totalRadiationExposure > 0 && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>RADIATION TO APPLY</Text>
              <Text style={{ fontSize: 24, fontFamily: 'Inter_700Bold', color: colors.primary }}>{totalRadiationExposure}</Text>
            </View>
          )}
          {isMeleeOrUnarmed && defender?.special && totalPhysicalDamage > 0 && (
            <KnockdownCard
              damage={totalPhysicalDamage}
              defenderStr={defenderEffSpecial?.strength ?? defender.special.strength}
              defenderEnd={defenderEffSpecial?.endurance ?? defender.special.endurance}
              onProne={() => { setPosition(defender.id, 'prone'); }}
            />
          )}
          {!damageApplied ? (
            <TouchableOpacity testID="combat-visualizer-apply-damage" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, paddingVertical: 14, gap: 8, backgroundColor: totalDamage === 0 && totalRadiationExposure === 0 && !hasAppliedPoison ? colors.secondary : colors.destructive, opacity: totalDamage === 0 && totalRadiationExposure === 0 && !hasAppliedPoison ? 0.5 : 1 }} onPress={handleApplyDamage} disabled={totalDamage === 0 && totalRadiationExposure === 0 && !hasAppliedPoison}>
              <Feather name="activity" size={16} color="#fff" />
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: '#fff' }}>APPLY {totalDamage} DMG{totalRadiationExposure > 0 ? ` + ${totalRadiationExposure} RAD` : ''}{hasAppliedPoison ? poisonStreamResults.length ? ' + POISON TO STREAM' : ' + POISON' : ''} → {defender?.name?.toUpperCase()}</Text>
            </TouchableOpacity>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: colors.radius, borderWidth: 1, backgroundColor: '#4a8c3f22', borderColor: '#4a8c3f' }}>
              <Feather name="check-circle" size={16} color="#4a8c3f" />
              <Text style={{ color: '#4a8c3f', fontFamily: 'Inter_600SemiBold', marginLeft: 8 }}>{totalDamage > 0 ? 'Damage' : 'Hit'}{totalRadiationExposure > 0 ? ' and radiation' : ''}{hasAppliedPoison ? poisonStreamResults.length ? ' and poison across the stream' : ' and poison' : ''}{poisonStreamResults.length ? '' : ` applied to ${defender?.name}`}</Text>
            </View>
          )}
          <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, borderWidth: 1, borderRadius: colors.radius, borderColor: colors.border }} onPress={calculateDamage}>
            <Feather name="refresh-cw" size={14} color={colors.mutedForeground} />
            <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Re-roll damage</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  ) : null;

  const openInitiativeTracker = () => {
    setShowRoundTracker(true);
    if (!combatActive) {
      setExcludedInitiativeIds([]);
      setShowInitSetup(true);
    }
  };
  const closeInitiativeTracker = () => {
    setShowRoundTracker(false);
    setShowInitSetup(false);
  };
  const endCombatAndReturnToInitiativeSetup = () => {
    endCombat();
    setShowRoundTracker(true);
    setShowInitSetup(true);
    setInitRolls({});
    setExcludedInitiativeIds([]);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  };
  const rollAllInitiative = () => {
    const rolls: Record<string, number> = {};
    initiativeSetupCharacters.forEach(character => {
      const sequence = resolveCombatSheet(
        character, allArmor, true, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, customTools,
      ).sequence;
      rolls[character.id] = Math.floor(Math.random() * 10) + 1 + sequence;
    });
    setInitRolls(rolls);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };
  const adjustInitiativeRoll = (characterId: string, delta: number) => {
    setInitRolls(previous => ({
      ...previous,
      [characterId]: Math.max(0, Math.min(50, (previous[characterId] ?? 10) + delta)),
    }));
  };
  const removeInitiativeSetupEntry = (characterId: string) => {
    setExcludedInitiativeIds(previous => previous.includes(characterId) ? previous : [...previous, characterId]);
  };
  const beginCombatFromSetup = () => {
    const characterEntries: InitiativeEntry[] = initiativeSetupCharacters.map(character => {
      const sheet = resolveCombatSheet(
        character, allArmor, false, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, customTools,
      );
      return {
        id: `init-${character.id}`,
        characterId: character.id,
        name: character.name,
        initiative: initRolls[character.id] ?? 10,
        sequence: sheet.sequence,
        maxHp: character.maxHp,
        currentHp: character.currentHp,
        maxAP: sheet.maxAP,
        currentAP: sheet.maxAP,
        armorClass: sheet.armorClass,
        tempAC: 0,
        position: character.position,
        isActive: false,
        hasActed: false,
      };
    });
    const vehicleEntries = initiativeSetupVehicles.map(vehicle => {
      const driverEntry = characterEntries.find(entry => entry.characterId === vehicle.vehicleCrew?.pilotCharacterId);
      return createVehicleInitiativeEntry(vehicle, driverEntry);
    });
    const entries = [...characterEntries, ...vehicleEntries];
    if (entries.length > 0) {
      startCombat(entries);
      setShowInitSetup(false);
      setInitRolls({});
      setExcludedInitiativeIds([]);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  };
  let initiativeTrackerContent: React.ReactNode = null;
  const renderCombatPanel = (aimPopup = false) => (
    <View testID="landscape-screen-combat-calculator" style={{
      flex: 1,
      backgroundColor: colors.background,
      paddingTop: !showBoard && !aimPopup
        ? Platform.OS === 'web'
          ? mobileHeaderLayout ? mobileWebLandscape ? 8 : Math.max(insets.top + 16, 82) : insets.top
          : mobileHeaderLayout ? insets.top + 8 : 0
        : 0,
    }}>
      {!aimPopup && (
        <TacticalHeaderContainer
          compact={!mobileHeaderLayout && mobileWebLandscape}
          stacked={mobileHeaderLayout}
          testID="combat-calculator-header"
        >
          {mobileHeaderLayout && !showBoard && multiplayer?.available ? (
            <View style={{ minHeight: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}>
              <MultiplayerStatusPill compact />
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text numberOfLines={1} style={{ flex: 1, minWidth: 0, fontSize: mobileHeaderLayout ? 11 : mobileWebLandscape ? 10 : 11, fontWeight: '900', color: colors.primary, letterSpacing: 1.4 }}>
              {mobileHeaderLayout ? 'COMBAT' : 'COMBAT CALCULATOR'}
            </Text>
            <DiceRollerLauncher testID="combat-dice-roller-open" />
            <TacticalHeaderIconButton
              icon="clock"
              a11y={combatActive ? `Round ${currentRound} tracker` : 'Initiative and round tracker'}
              testID="initiative-round-tracker-toggle"
              active={showRoundTracker}
              expanded={showRoundTracker}
              compact={!mobileHeaderLayout && mobileWebLandscape}
              onPress={() => {
                if (showRoundTracker) closeInitiativeTracker();
                else openInitiativeTracker();
              }}
            />
            {!showBoard && (
              <AppTourTarget
                id="combat.openVisualizer"
              >
                <TacticalHeaderIconButton
                  icon="image"
                  a11y="Open combat visualizer"
                  testID="open-combat-visualizer"
                  compact={!mobileHeaderLayout && mobileWebLandscape}
                  onPress={() => {
                    setUseBoardRange(true);
                    setShowBoard(true);
                    completeAction('combat-visualizer-opened');
                  }}
                />
              </AppTourTarget>
            )}
          </View>
        </TacticalHeaderContainer>
      )}
      <ScrollView
        ref={combatScrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{
          padding: mobileWebLandscape ? 10 : 16,
          paddingBottom: insets.bottom + (mobileWebLandscape ? 64 : 100),
          gap: mobileWebLandscape ? 8 : 12,
        }}
        showsVerticalScrollIndicator={false}
      >
        {!!app.tacticalError && <Text style={{ color: colors.destructive }}>{app.tacticalError}</Text>}
        {!!boardAttackBlock && <Text style={{ color: colors.destructive }}>{boardAttackBlock}</Text>}
        {!aimPopup && (
          (multiplayer?.role === 'player' && multiplayer.replicaStatus.campaignCopy)
          || (multiplayer?.role === 'host' && multiplayer.liveCombatSessions.length > 0)
        ) && (
          <LiveCombatMirror compact onOpenVisualizer={() => {
            setUseBoardRange(true);
            setShowBoard(true);
          }} />
        )}
        {multiplayer?.role === 'player' && multiplayer.replicaStatus.campaignCopy && multiplayer.intentResult && (
          <Text
            testID="player-combat-sync-status"
            style={{ color: multiplayer.intentResult.ok ? colors.primary : colors.destructive, fontSize: 11, textAlign: 'center' }}
          >
            GM: {multiplayer.intentResult.message}
          </Text>
        )}
        {pendingVehicleTreadCrashes.filter(event => event.dismissed).map(event => (
          <TouchableOpacity
            key={event.id}
            testID={`reopen-vehicle-crash-${event.vehicleCharacterId}`}
            accessibilityRole="button"
            onPress={() => reopenPendingVehicleTreadCrash(event.id)}
            style={{ padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive, backgroundColor: colors.card }}
          >
            <Text style={{ color: colors.destructive, fontFamily: 'Inter_700Bold', fontSize: 11 }}>
              REOPEN CRASH RESOLUTION · {event.vehicleName}
            </Text>
          </TouchableOpacity>
        ))}
        {boardDistance !== null && isBurst && (
          <View style={{ padding: 10, gap: 8, borderWidth: 1, borderColor: colors.primary, borderRadius: colors.radius }}>
    <Text style={{ color: colors.primary }}>{burstFollowup ? tr('{0} already-fired rounds at this target. Do not spend AP or ammunition again.', burstFollowup.remaining) : 'Burst misses continue through the widening cone, nearest target first.'}</Text>
            <TouchableOpacity onPress={() => continueBurstAt()} style={{ padding: 10, backgroundColor: colors.secondary, borderRadius: colors.radius }}><Text style={{ color: colors.primary, textAlign: 'center' }}>RESOLVE MISSES AT NEXT TARGET</Text></TouchableOpacity>
            {!!burstFollowup && <TouchableOpacity onPress={() => { setBurstFollowup(null); followupUsedRef.current = false; resetAttackState(); }} style={{ padding: 10 }}><Text style={{ color: colors.foreground, textAlign: 'center' }}>FINISH BURST FOLLOW-UP</Text></TouchableOpacity>}
          </View>
        )}
        {attacker?.traits?.includes('glowing_one') && (
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => {
              setGlowingAuraTargetIds(activeCharacters.filter(character => character.id !== attacker.id).map(character => character.id));
              setShowGlowingAuraModal(true);
            }}
            style={{ alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, padding: 10, backgroundColor: colors.card }}
          >
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 11 }}>GLOWING ONE — APPLY 1 HOUR OF EXPOSURE</Text>
          </TouchableOpacity>
        )}
        {/* ─── Round Tracker ─── */}
        {!aimPopup && showRoundTracker && (
          initiativeTrackerContent = (
            <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: combatActive ? '#4a8c3f88' : colors.border, padding: 14, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2, textAlign: 'center', margin: 5 }}>{'INITIATIVE TRACKER\n'}</Text>
                {combatActive && <Text style={{ fontSize: 20, fontFamily: 'Inter_700Bold', color: '#4a8c3f', textAlign: 'center', marginVertical: 0, marginHorizontal: 10, paddingVertical: 5 }}>Round {currentRound}</Text>}
              </View>
              <View style={{ flexDirection: 'row', gap: 8, flex: showBoard ? 1 : undefined, justifyContent: showBoard ? 'flex-end' : undefined }}>
                {combatActive && (
                  <>
                    {!showBoard && (
                      <TouchableOpacity style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: colors.radius, backgroundColor: colors.primary, flexDirection: 'row', gap: 5, alignItems: 'center' }} onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); nextTurn(); }}>
                        <Feather name="chevrons-right" size={14} color={colors.primaryForeground} />
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.primaryForeground }}>{activeInitiativeEntry?.turnKind === 'vehicle' ? 'END VEHICLE TURN' : 'END TURN'}</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity style={{ paddingHorizontal: 10, paddingVertical: 8, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.destructive + '88', flex: showBoard ? 1 : undefined, alignItems: showBoard ? 'center' : undefined }} onPress={endCombatAndReturnToInitiativeSetup}>
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.destructive }}>END</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </View>

            {combatSkillReceipt && (
              <View style={{ padding: 9, gap: 2, borderRadius: colors.radius, borderWidth: 1, borderColor: combatSkillReceipt.status === 'rejected' ? colors.destructive : colors.primary, backgroundColor: colors.secondary }}>
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: combatSkillReceipt.status === 'rejected' ? colors.destructive : colors.primary, letterSpacing: 1 }}>
                  {combatSkillReceipt.kind === 'healFallen' ? 'HEAL FALLEN' : 'GM SKILL'} · {combatSkillReceipt.status.toUpperCase()}
                </Text>
                <Text testID="combat-skill-receipt-result" style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                  {combatSkillReceipt.reason
                    ?? `${combatSkillReceipt.spentAP} AP spent${combatSkillReceipt.status === 'pending' && combatSkillReceipt.completesOnRound ? ` · resolves at the actor’s turn in round ${combatSkillReceipt.completesOnRound}` : ''}${combatSkillReceipt.success === true ? ' · revival successful' : combatSkillReceipt.success === false ? ' · no revival' : ''}`}
                </Text>
              </View>
            )}
            {(pendingCombatSkillActions ?? []).map(action => {
              const actor = characters.find(character => character.id === action.actorId);
              const target = action.targetId ? characters.find(character => character.id === action.targetId) : null;
              const readyToResolve = action.kind === 'healFallen' && action.readyToResolve;
              return (
                <View key={action.id} style={{ padding: 9, gap: 2, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primary + '12' }}>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>
                    {readyToResolve ? 'HEAL FALLEN READY TO RESOLVE' : action.kind === 'healFallen' ? 'HEAL FALLEN IN PROGRESS' : 'GM SKILL IN PROGRESS'}
                  </Text>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                    {readyToResolve
                      ? `${actor?.name ?? 'Unknown actor'} → ${target?.name ?? 'unknown target'} · choose one final outcome now; no additional AP is spent.`
                      : `${actor?.name ?? 'Unknown actor'}${target ? ` → ${target.name}` : ''} · ${action.label} · ends at ${actor?.name ?? 'actor'}’s turn in round ${action.completesOnRound}.`}
                  </Text>
                  {characters.find(character => character.id === action.actorId)?.combatDefenseSuppressed && <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}>Armor-only AC until the actor’s next turn begins.</Text>}
                  {readyToResolve && <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>The AP cost and armor-only period are complete.</Text>}
                  {readyToResolve && (
                    target?.isKnockedOut ? (
                      <TouchableOpacity
                        testID={`resolve-pending-heal-fallen-${action.id}`}
                        onPress={() => { setCompletionHealActionId(action.id); setShowCombatSkill(true); }}
                        style={{ marginTop: 5, paddingVertical: 8, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.destructive }}
                      >
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.destructiveForeground }}>RESOLVE HEAL FALLEN · 0 AP</Text>
                      </TouchableOpacity>
                    ) : (
                      <Text style={{ marginTop: 4, fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}>Target is no longer unconscious; this pending action cannot resolve.</Text>
                    )
                  )}
                  {action.kind === 'healFallen' && action.readyToResolve && <TouchableOpacity
                    testID={`cancel-pending-combat-skill-${action.id}`}
                    onPress={() => handleCancelCombatSkillAction(action)}
                    style={{ marginTop: 5, paddingVertical: 7, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive }}
                  >
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive }}>CANCEL ACTION · NO AP REFUND</Text>
                  </TouchableOpacity>}
                </View>
              );
            })}

            {!aimPopup && showInitSetup && !combatActive && (
              <InitiativeSetupPanel
                characters={initiativeSetupCharacterRows}
                vehicles={initiativeSetupVehicleRows}
                rolls={initRolls}
                hasLivingCombatants={activeCharacters.some(character => character.currentHp > 0)}
                onRollAll={rollAllInitiative}
                onAdjustRoll={adjustInitiativeRoll}
                onRemove={removeInitiativeSetupEntry}
                onCancel={closeInitiativeTracker}
                onBeginCombat={beginCombatFromSetup}
              />
            )}

            {/* Active combatants */}
            {combatActive && app.tacticalError && (
              <Text style={{ padding: 8, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive, color: colors.destructive, fontSize: 11, textAlign: 'center' }}>
                {app.tacticalError}
              </Text>
            )}
            {combatActive && initiativeEntries.map((entry, idx) => {
              const isActive = entry.id === activeEntryId;
              const entryChar = characters.find(c => c.id === entry.characterId);
              const vehicleDriver = entryChar?.vehicleCrew?.pilotCharacterId
                ? characters.find(c => c.id === entryChar.vehicleCrew?.pilotCharacterId)
                : null;
              const canMoveUp = entry.turnKind !== 'vehicle' && idx > 0 && initiativeEntries[idx - 1]?.turnKind !== 'vehicle';
              const canMoveDown = entry.turnKind !== 'vehicle' && idx < initiativeEntries.length - 1 && initiativeEntries[idx + 1]?.turnKind !== 'vehicle';
              return (
                <View key={entry.id} style={{ flexDirection: 'row', alignItems: 'center', padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: isActive ? '#4a8c3f' : colors.border, backgroundColor: isActive ? '#4a8c3f11' : colors.secondary, gap: 8 }}>
                  {isActive && <Feather name="chevron-right" size={14} color="#4a8c3f" />}
                  <CharacterAvatar portrait={entryChar?.portrait} name={entry.name} size={32} dead={!entryChar?.vehicle && entry.currentHp <= 0} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontFamily: isActive ? 'Inter_700Bold' : 'Inter_500Medium', color: isActive ? '#4a8c3f' : colors.foreground }} numberOfLines={1}>{entry.name}</Text>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                      {entry.turnKind === 'vehicle'
                        ? `VEHICLE TURN · Driver ${vehicleDriver?.name ?? 'unassigned'} · Init ${entry.driverInitiative ?? -1} · HP ${entry.currentHp}/${entry.maxHp}`
                        : `Init ${entry.initiative} · HP ${entry.currentHp}/${entry.maxHp} · AP ${entry.currentAP}/${entry.maxAP}${entry.tempAC > 0 ? ` · +${entry.tempAC}AC` : ''}`}
                    </Text>
                    {entry.turnKind === 'vehicle' && <Text style={{ fontSize: 9, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>MOVEMENT RESOLVES ON THIS TURN</Text>}
                    {entryChar?.isKnockedOut && (
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive }}>
                        Unconscious for {entryChar.knockOutRoundsLeft} rounds · Prone
                      </Text>
                    )}
                    {entryChar?.combatDefenseSuppressed && (
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive }}>
                        Armor-only AC · restores at this character’s next turn
                      </Text>
                    )}
                    {!entryChar?.isKnockedOut && entryChar?.revivedNoAPUntilRound === currentRound && (
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                        Revived at 1 HP · no AP until next round · Prone
                      </Text>
                    )}
                    {(entryChar?.areaEffects ?? []).map(effect => (
                      <View key={effect.id} style={{ marginTop: 3, gap: 3 }}>
                        <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>
                          {effect.name}: 1d6/round · {effect.persistent
                            ? (effect.removeAfterTick ? 'removing after this turn' : 'until removed')
                            : `${effect.roundsLeft ?? 0} rounds`}
                        </Text>
                        {effect.kind === 'fire' ? (
                          <TouchableOpacity
                            testID={`extinguish-fire-${entryChar?.id}`}
                            disabled={!isActive || effect.removeAfterTick}
                            onPress={() => {
                              if (!entryChar || !isActive) return;
                              markAreaEffectForRemoval(entryChar.id, effect.id);
                              nextTurn();
                            }}
                            style={{ alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 4, backgroundColor: isActive ? colors.primary : colors.border, opacity: isActive ? 1 : 0.5 }}
                          >
                            <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: isActive ? colors.primaryForeground : colors.mutedForeground }}>ROLL & EXTINGUISH — FULL TURN</Text>
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity
                            testID={`remove-acid-${entryChar?.id}`}
                            onPress={() => {
                              if (!entryChar) return;
                              const remove = () => removeAreaEffect(entryChar.id, effect.id);
                              const message = 'Confirm the acid was washed off with water or chemicals the GM ruled appropriate.';
                              if (Platform.OS === 'web') {
                                void localizedConfirm(message).then(confirmed => { if (confirmed) remove(); });
                              } else {
                                Alert.alert('GM: Acid Removed?', message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm Removed', onPress: remove }]);
                              }
                            }}
                            style={{ alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 4, borderWidth: 1, borderColor: colors.primary }}
                          >
                            <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>GM: CONFIRM WASHED OFF</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    ))}
                  </View>
                  {entry.hasActed && <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>DONE</Text>}
                  <View style={{ flexDirection: 'column', gap: 2 }}>
                    <TouchableOpacity onPress={() => moveInitiativeEntry(entry.id, 'up')} disabled={!canMoveUp} style={{ padding: 2, opacity: canMoveUp ? 1 : 0.3 }}>
                      <Feather name="chevron-up" size={16} color={colors.mutedForeground} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => moveInitiativeEntry(entry.id, 'down')} disabled={!canMoveDown} style={{ padding: 2, opacity: canMoveDown ? 1 : 0.3 }}>
                      <Feather name="chevron-down" size={16} color={colors.mutedForeground} />
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity onPress={() => removeInitiativeEntry(entry.id)} style={{ padding: 4 }}>
                    <Feather name="x" size={14} color={colors.mutedForeground} />
                  </TouchableOpacity>
                </View>
              );
            })}

            {/* Area effects and adding combatants during active combat */}
            {combatActive && !attacker?.combatDevice && (
              <View style={{ gap: 7 }}>
                {!showBoard && (
                  <TouchableOpacity testID="open-aoe-damage" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: colors.radius, backgroundColor: colors.destructive }} onPress={() => { setAreaAttackPreset(null); setShowAreaAttack(true); }}>
                    <Feather name="target" size={14} color="#fff" />
                    <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: '#fff' }}>AOE ATTACK</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, borderStyle: 'dashed' }} onPress={() => setShowAddCombatantPicker(true)}>
                  <Feather name="user-plus" size={14} color={colors.primary} />
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: colors.primary }}>ADD COMBATANT</Text>
                </TouchableOpacity>
              </View>
            )}

            {combatActive && (
              <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center' }}>
                End Turn: leftover AP converts to +tempAC · Next round: AP replenishes, tempAC clears
              </Text>
            )}
            </View>
          )
        )}

        {/* ─── Combatants ─── */}
        <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 10 }}>
          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>COMBATANTS</Text>
          <View style={{ flexDirection: stackCombatantCards ? 'column' : 'row', alignItems: 'stretch', gap: 8 }}>
            {/* Attacker */}
            {!aimPopup && <TouchableOpacity testID="combat-attacker-card" accessibilityRole="button" accessibilityHint="Opens the attacker character picker." style={{ position: 'relative', overflow: 'hidden', flex: stackCombatantCards ? undefined : 1, width: stackCombatantCards ? '100%' : undefined, minWidth: 0, flexDirection: 'column', alignItems: 'stretch', backgroundColor: attacker?.portrait ? 'transparent' : colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: attacker ? colors.primary : colors.border, padding: 9, gap: 7, minHeight: 100 }} onPress={() => setShowAttackerPicker(true)}>
              {attacker && <PortraitCardBackground uri={attacker.portrait} fit={attacker.portraitFit ?? 'cover'} offset={attacker.portraitOffset} scrimColor={colors.card} overlayColor={!attacker.vehicle && attacker.currentHp <= 0 ? colors.destructive : undefined} />}
              {attacker ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    {!attacker.portrait && <CharacterAvatar portrait={null} name={attacker.name} size={36} dead={!attacker.vehicle && attacker.currentHp <= 0} />}
                    <View style={{ flex: 1, minWidth: 0 }}><Text testID="combat-attacker-name" style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.foreground }} android_hyphenationFrequency="none" textBreakStrategy="simple">{attacker.name}</Text><PlayerNameplate characterId={attacker.id} compact testID="combat-attacker-player" /></View>
                  </View>
                  <View style={{ width: '100%', gap: 3 }}>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>{weapon ? weapon.name : 'No weapon'}</Text>
                    {attacker.vehicle && (
                      <>
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>
                          MOUNTED: {attacker.vehicle.mountedWeapons.length ? attacker.vehicle.mountedWeapons.join(' · ') : 'No weapons assigned'}
                        </Text>
                        {attackerVehiclePerformance && (
                          <Text testID="combat-attacker-vehicle-performance" style={{ fontSize: 8, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
                            {vehiclePerformanceSummary(attacker.vehicle)}
                          </Text>
                        )}
                        {vehicleSystemLimitations(attacker.vehicle).map(({ system, effect }) => (
                          <Text testID={`combat-attacker-vehicle-limitation-${system.id}`} key={`attacker-vehicle-limit-${system.id}`} style={{ fontSize: 9, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}>
                            {system.name}: {effect}
                          </Text>
                        ))}
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                          Pilot: {vehiclePilot?.name ?? 'Unassigned'} · Gunner: {vehicleGunner?.name ?? 'Unassigned'}
                        </Text>
                        {vehiclePilot && pilotSheet ? (
                          <TouchableOpacity
                            testID="combat-attacker-pilot-check"
                            accessibilityRole="button"
                            accessibilityLabel="Choose terrain and roll vehicle Pilot check"
                            accessibilityHint="Choose the current terrain before rolling the Pilot check."
                            disabled={!vehicleCanAttemptPilotCheck(attacker.vehicle)}
                            onPress={event => {
                              event.stopPropagation?.();
                              setShowPilotTerrainPicker(true);
                            }}
                            style={{ alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 5, marginTop: 3, borderRadius: 5, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.card, opacity: vehicleCanAttemptPilotCheck(attacker.vehicle) ? 1 : 0.5 }}
                          >
                            <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                              {vehicleRequiresImmediatePilotCheck(attacker.vehicle) ? 'IMMEDIATE TIRE CHECK' : 'ROLL PILOT CHECK'} · {Math.max(0, Math.min(100, (pilotSkills?.pilot ?? 0) + (attackerVehiclePerformance?.terrainPilotModifier ?? 0)))}% + TERRAIN
                            </Text>
                          </TouchableOpacity>
                        ) : (
                          <Text style={{ fontSize: 9, color: vehicleRequiresImmediatePilotCheck(attacker.vehicle) ? colors.destructive : colors.mutedForeground }}>
                            {vehicleRequiresImmediatePilotCheck(attacker.vehicle)
                              ? 'Immediate Pilot check required for the damaged tire; assign a pilot.'
                              : 'Assign a pilot in the vehicle editor to roll a piloting check.'}
                          </Text>
                        )}
                        {!vehicleCanAttemptPilotCheck(attacker.vehicle) && !!vehicleMovementBlockReason(attacker.vehicle) && (
                          <Text testID="combat-attacker-vehicle-block-reason" style={{ fontSize: 9, color: colors.destructive }}>{vehicleMovementBlockReason(attacker.vehicle)}</Text>
                        )}
                        {pilotRollResult && <Text testID="combat-attacker-pilot-result" style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: pilotRollResult.includes('SUCCESS') ? '#4a8c3f' : colors.destructive }}>Pilot: {pilotRollResult}</Text>}
                        {vehicleUpgradePlayNotes(attacker.vehicle).map((note, index) => (
                          <Text key={`attacker-vehicle-upgrade-${index}`} style={{ fontSize: 8, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>{note}</Text>
                        ))}
                        {vehicleUpgradeEffects(attacker.vehicle).nozBooster && (() => {
                          const engine = attacker.vehicle!.systems.find(system => system.kind === 'engine');
                          const boosterBlockReason = vehicleNozBoosterBlockReason(attacker.vehicle!);
                          const canUseBooster = !!engine && engine.currentHp > 0 && !boosterBlockReason && vehicleCanStartMoving(attacker.vehicle!);
                          return (
                            <View style={{ gap: 3, alignSelf: 'flex-start' }}>
                              <TouchableOpacity
                                testID="combat-attacker-noz-boost"
                                accessibilityRole="button"
                                accessibilityLabel="Use NOz booster; reach top speed in one round and damage the engine by five hit points"
                                accessibilityHint={boosterBlockReason ?? undefined}
                                disabled={!canUseBooster}
                                onPress={event => {
                                  event.stopPropagation?.();
                                  const updatedVehicle = useVehicleNozBooster(attacker.vehicle!);
                                  if (!updatedVehicle) return;
                                  updateCharacter({ ...attacker, vehicle: updatedVehicle });
                                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                                }}
                                style={{ paddingHorizontal: 9, paddingVertical: 5, marginTop: 3, borderRadius: 5, borderWidth: 1, borderColor: canUseBooster ? colors.primary : colors.border, backgroundColor: colors.card, opacity: canUseBooster ? 1 : 0.5 }}
                              >
                                <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                                  USE NOz BOOST · ENGINE −5 HP
                                </Text>
                              </TouchableOpacity>
                              <Text testID="combat-attacker-noz-engine-status" style={{ fontSize: 8, color: canUseBooster ? colors.mutedForeground : colors.destructive }}>
                                Engine {engine?.currentHp ?? 0}/{engine?.maxHp ?? 0} HP
                                {!engine ? ' · no engine system' : engine.currentHp <= 0 ? ' · unavailable while destroyed' : ''}
                                {attacker.vehicle!.nitrousTanksAvailable !== true ? ' · Nitrous tanks unavailable' : ''}
                              </Text>
                              {!canUseBooster && !!boosterBlockReason && <Text testID="combat-attacker-noz-block-reason" style={{ fontSize: 8, color: colors.destructive }}>{boosterBlockReason}</Text>}
                            </View>
                          );
                        })()}
                        {attacker.vehicle.mountedWeapons.length > 0 && !vehicleGunner && (
                          <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.destructive }}>Assign a gunner to fire the mounted weapons.</Text>
                        )}
                      </>
                    )}
                    {weapon && <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>
                      {DAMAGE_TYPE_NAMES[weapon.damageType]} · {weapon.damageDieCount}d{weapon.damageDie}{weapon.damageBonus !== 0 ? (weapon.damageBonus > 0 ? `+${weapon.damageBonus}` : `${weapon.damageBonus}`) : ''}
                    </Text>}
                    {!!manualNaturalAttack?.notes && <Text style={{ fontSize: 9, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>{manualNaturalAttack.notes}</Text>}
                    {weapon && <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                      Range: {effectiveRange}{modBonuses.range > 0 ? ` (${weapon.rangeNormal}+${modBonuses.range} mods)` : ''}
                    </Text>}
                    {attackActor && <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                      {attacker.vehicle ? `GUNNER AP ${Math.min(attackActor.currentAP, attackerSheet?.maxAP ?? attackActor.maxAP)}/${attackerSheet?.maxAP ?? attackActor.maxAP}` : `AP ${Math.min(attackActor.currentAP, attackerSheet?.maxAP ?? attackActor.maxAP)}/${attackerSheet?.maxAP ?? attackActor.maxAP} · ${attackerPos}`}
                    </Text>}
                    {attackActor?.isKnockedOut && <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.destructive }}>GUNNER KO · {attackActor.knockOutRoundsLeft} turn(s)</Text>}
                    {attackerInjury && attackerInjury.notes.length > 0 && attackerInjury.notes.map((n, i) => (
                      <Text key={i} style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: '#f59e0b' }}>⚠ {n}</Text>
                    ))}
                    {(attacker.effects ?? []).filter(e => e.isActive).map(e => (
                      <Text key={e.id} style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: '#4a8c3f' }}>
                        ⚗ {e.name}{describeEffectMods(e) ? ` · ${describeEffectMods(e)}` : ''}
                      </Text>
                    ))}
                    {computeConditionModifiers(attacker).active.map(condition => {
                      const statMods = describeCombatConditionStatMods(condition);
                      return (
                        <Text key={condition.id} style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.destructive }}>
                          ⚠ <Text>{condition.name}</Text>
                          {statMods ? ` · ${statMods}` : ''}
                          {condition.blocksHealing && <><Text> · </Text><Text>Healing blocked</Text></>}
                        </Text>
                      );
                    })}
                  </View>
                </>
              ) : (
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                  <Feather name="plus-circle" size={22} color={colors.mutedForeground} />
                  <Text testID="combat-attacker-name" style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Attacker</Text>
                  <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.5, color: colors.primary }}>ATK</Text>
                </View>
              )}
            </TouchableOpacity>}

            {!aimPopup && <Feather name={stackCombatantCards ? 'arrow-down' : 'arrow-right'} size={20} color={colors.mutedForeground} style={{ alignSelf: "center" }} />}

            {/* Defender */}
            <TouchableOpacity
              testID="combat-defender-card"
              accessibilityRole="button"
              accessibilityHint={aimPopup ? 'Opens defender selection in the visualizer.' : 'Opens the defender character picker.'}
              style={{ position: 'relative', overflow: 'hidden', flex: stackCombatantCards ? undefined : 1, width: stackCombatantCards ? '100%' : undefined, minWidth: 0, flexDirection: 'column', alignItems: 'stretch', backgroundColor: defender?.portrait ? 'transparent' : colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: defender ? colors.destructive : colors.border, padding: 9, gap: 7, minHeight: 100 }}
              onPress={() => aimPopup ? setShowAimPopupDefenderPicker(true) : setShowDefenderPicker(true)}
            >
              {defender && <PortraitCardBackground uri={defender.portrait} fit={defender.portraitFit ?? 'cover'} offset={defender.portraitOffset} scrimColor={colors.card} overlayColor={!defender.vehicle && defender.currentHp <= 0 ? colors.destructive : undefined} />}
              {defender ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    {!defender.portrait && <CharacterAvatar portrait={null} name={defender.name} size={36} dead={!defender.vehicle && defender.currentHp <= 0} />}
                    <View style={{ flex: 1, minWidth: 0 }}><Text testID="combat-defender-name" style={{ fontSize: 13, fontFamily: 'Inter_600SemiBold', color: colors.foreground }} android_hyphenationFrequency="none" textBreakStrategy="simple">{defender.name}</Text><PlayerNameplate characterId={defender.id} compact testID="combat-defender-player" /></View>
                  </View>
                  <View style={{ width: '100%', gap: 3 }}>
                    <Text style={{ fontSize: 8, fontFamily: 'Inter_700Bold', color: colors.destructive }}>
                      <Text>AC {defenderAC}{!defender.combatDefenseSuppressed && defender.tempAC > 0 ? ` (+${defender.tempAC})` : ''}{!defender.combatDefenseSuppressed && defenderAgiAcDelta > 0 ? ` (−${defenderAgiAcDelta} ${defenderPos})` : ''}</Text>
                      {' · '}<Text>DT</Text>{' '}{weapon ? displayProt.dt : '—'}
                      {' · '}<Text>DR</Text>{' '}{weapon ? `${displayProt.dr}%` : '—'}
                    </Text>
                    <Text style={{ fontSize: 8, fontFamily: 'Inter_700Bold', color: colors.destructive }}>
                      <Text>VS.</Text>{' '}{weapon ? <Text>{DAMAGE_TYPE_NAMES[weapon.damageType]}</Text> : '—'}
                    </Text>
                    {defender.combatDefenseSuppressed && <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.destructive }}>ARMOR-ONLY AC · AGI, PERKS & UNUSED AP SUPPRESSED</Text>}
                    {defender.vehicle ? (
                      <>
                        <Text testID="combat-defender-vehicle-movement-status" style={{ fontSize: 9, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>
                          VEHICLE · Structure {defender.currentHp}/{defender.maxHp} HP · {defenderVehicleIsMoving ? 'Moving (−10% to hit)' : 'Stopped'}
                        </Text>
                        {defenderVehiclePerformance && (
                          <Text style={{ fontSize: 8, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
                            {vehiclePerformanceSummary(defender.vehicle)}
                          </Text>
                        )}
                        <TouchableOpacity
                          accessibilityRole="button"
                          testID="combat-target-vehicle-system"
                          accessibilityLabel={`Choose vehicle system to target. Current target: ${selectedVehicleSystem?.name ?? 'Structure'}`}
                          onPress={event => {
                            event.stopPropagation?.();
                            setShowVehicleSystemPicker(true);
                          }}
                          style={{ alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 4, borderRadius: 5, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
                        >
                          <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                            TARGET: {selectedVehicleSystem?.name ?? 'Structure'} {selectedVehicleSystem ? `${selectedVehicleSystem.currentHp}/${selectedVehicleSystem.maxHp} HP` : ''}
                          </Text>
                        </TouchableOpacity>
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
                          {defender.vehicle.mountedWeapons.length ? defender.vehicle.mountedWeapons.join(', ') : 'No Vehicle Weapons'}
                        </Text>
                      </>
                    ) : (
                      <>
                        <Text testID="combat-defender-hp" style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                          {defenderPos === 'standing' ? 'Standing' : defenderPos === 'crouching' ? 'Crouching' : 'Prone'}{defender.special ? ` · HP ${defender.currentHp}/${defender.maxHp}` : ''}
                        </Text>
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{defenderWeapon?.name ?? 'No Weapon'}</Text>
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{bodyArmor?.name ?? 'No Armor'}</Text>
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{helmet?.name ?? (bodyArmor?.integratedHelmet ? bodyArmor.name : 'No Helmet')}</Text>
                      </>
                    )}
                    {defender.isKnockedOut && <Text testID="combat-defender-knockout-status" style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.destructive }}>KO · {defender.knockOutRoundsLeft} turn(s)</Text>}
                    {defenderInjury && defenderInjury.notes.length > 0 && defenderInjury.notes.map((n, i) => (
                      <Text key={i} style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: '#f59e0b' }}>⚠ {n}</Text>
                    ))}
                    {(defender.effects ?? []).filter(e => e.isActive).map(e => (
                      <Text key={e.id} style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: '#4a8c3f' }}>
                        ⚗ {e.name}{describeEffectMods(e) ? ` · ${describeEffectMods(e)}` : ''}
                      </Text>
                    ))}
                    {computeConditionModifiers(defender).active.map(condition => {
                      const statMods = describeCombatConditionStatMods(condition);
                      return (
                        <Text key={condition.id} style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.destructive }}>
                          ⚠ <Text>{condition.name}</Text>
                          {statMods ? ` · ${statMods}` : ''}
                          {condition.blocksHealing && <><Text> · </Text><Text>Healing blocked</Text></>}
                        </Text>
                      );
                    })}
                  </View>
                </>
              ) : (
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                  <Feather name="plus-circle" size={22} color={colors.mutedForeground} />
                  <Text testID="combat-defender-name" style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Defender</Text>
                  <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', letterSpacing: 0.5, color: colors.destructive }}>DEF</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
          {defender && <HPBar current={defender.currentHp} max={defender.maxHp} height={6} showText />}

          {/* Special Unarmed Attack selector (manual pp. 18–19). */}
          {canConfigureAttack && canUseSpecialUnarmed && attacker && (
            <View style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, borderWidth: 1, borderColor: specialUnarmedAttack ? colors.primary : colors.border, padding: 10, gap: 4 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.5 }}>SPECIAL UNARMED ATTACK</Text>
              <TouchableOpacity
                onPress={() => setShowSpecialUnarmedPicker(true)}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: specialUnarmedAttack ? colors.primary : colors.foreground }}>
                    {specialUnarmedAttack?.name ?? 'Standard Attack'}
                  </Text>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                    {specialUnarmedAttack
                      ? `${formatSpecialUnarmedEffects(specialUnarmedAttack)} · Requires ${formatSpecialUnarmedRequirements(specialUnarmedAttack)}`
                      : 'Choose one of the 12 manual techniques'}
                  </Text>
                </View>
                <Feather name="chevron-down" size={16} color={colors.primary} />
              </TouchableOpacity>
              {specialTechniqueUnavailable && (
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive }}>
                  Requirements are no longer met. Choose another technique.
                </Text>
              )}
            </View>
          )}

          {/* A local attack choice keeps the persistent active hand separate from
              the weapon whose rules drive this attack. */}
          {canConfigureAttack && dualWielding && activeWeapon && offhandWeapon && (
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.5 }}>ATTACK WITH</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[{ label: 'PRIMARY', value: activeWeapon }, { label: 'OFF-HAND', value: offhandWeapon }].map(option => {
                  const selected = weapon?.id === option.value.id;
                  return (
                    <TouchableOpacity
                      key={option.label}
                      onPress={() => selectAttackWeapon(option.value.id)}
                      style={{ flex: 1, paddingHorizontal: 10, paddingVertical: 9, borderRadius: colors.radius, backgroundColor: selected ? colors.primary : colors.secondary, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}
                    >
                      <Text style={{ textAlign: 'center', fontSize: 10, fontFamily: 'Inter_700Bold', color: selected ? colors.primaryForeground : colors.mutedForeground, letterSpacing: 1 }}>{option.label}</Text>
                       <Text style={{ textAlign: 'center', fontSize: 11, fontFamily: 'Inter_600SemiBold', color: selected ? colors.primaryForeground : colors.foreground }} numberOfLines={1}>{compactWeaponCombatLabel(option.value)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {canConfigureAttack && naturalAttackWeapons.length > 1 && (
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1.5 }}>NATURAL ATTACK</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {naturalAttackWeapons.map(option => {
                  const selected = weapon?.id === option.id;
                  const attack = attacker?.naturalAttacks?.find(candidate => candidate.weaponId === option.id);
                  return (
                    <TouchableOpacity
                      key={option.id}
                      onPress={() => selectAttackWeapon(option.id)}
                      style={{ minWidth: '47%', flexGrow: 1, paddingHorizontal: 10, paddingVertical: 9, borderRadius: colors.radius, backgroundColor: selected ? colors.primary : colors.secondary, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}
                    >
                       <Text style={{ textAlign: 'center', fontSize: 11, fontFamily: 'Inter_600SemiBold', color: selected ? colors.primaryForeground : colors.foreground }} numberOfLines={1}>{compactWeaponCombatLabel(option)}</Text>
                      <Text style={{ textAlign: 'center', fontSize: 9, fontFamily: 'Inter_400Regular', color: selected ? colors.primaryForeground + 'cc' : colors.mutedForeground }}>{attack?.hitChance}% · {option.apSingle} AP · {option.damageDieCount}d{option.damageDie}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {/* Attack AP controls; the active weapon name removes dual-wield ambiguity. */}
          {canConfigureAttack && !usesAreaAttackProfile && (
            <View style={{ gap: 8 }}>
              {vehicleTargeting && !vehicleSystemSelectionValid && (
                <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.destructive, textAlign: 'center' }}>
                  Select a vehicle system in Modifiers before spending AP or rolling.
                </Text>
              )}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {!apSpent && !burstFollowup && (
                  <TouchableOpacity
                    testID="combat-confirm-attack-spend"
                    disabled={!canRoll || !attackerHasAP || !attackerHasAmmoForAttack || !!attackBlocked}
                    accessibilityRole="button"
                    accessibilityLabel={`Confirm targeting and spend ${effectiveAPCost} AP with ${weapon?.name ?? 'weapon'}`}
                    style={{ width: '100%', maxWidth: '100%', minWidth: 0, flexBasis: '100%', flexGrow: 0, paddingHorizontal: 12, paddingVertical: 10, borderRadius: colors.radius, backgroundColor: attackerHasAP && attackerHasAmmoForAttack && !attackBlocked && canRoll ? colors.primary : colors.secondary, borderWidth: 1, borderColor: attackerHasAP && attackerHasAmmoForAttack ? colors.primary : colors.destructive, opacity: attackBlocked || !canRoll || !attackerHasAmmoForAttack ? 0.45 : 1 }}
                    onPress={() => { void handleSpendAP(); }}
                  >
                        <Text numberOfLines={2} ellipsizeMode="tail" style={{ width: '100%', minWidth: 0, flexShrink: 1, textAlign: 'center', fontSize: 12, fontFamily: 'Inter_700Bold', color: attackerHasAP && attackerHasAmmoForAttack && !attackBlocked && canRoll ? colors.primaryForeground : colors.mutedForeground }}>
                      CONFIRM TARGETING - SPEND {effectiveAPCost} AP
                      {'\n'}<Text style={{ textTransform: 'uppercase' }}>{weapon ? compactWeaponCombatLabel(weapon) : ''}</Text>
                    </Text>
                    {!!specialUnarmedAttack && (
                      <Text style={{ textAlign: 'center', fontSize: 9, fontFamily: 'Inter_400Regular', color: attackerHasAP && attackerHasAmmoForAttack && !attackBlocked ? colors.primaryForeground + 'cc' : colors.mutedForeground }}>
                        {specialUnarmedAttack.name.toUpperCase()}
                      </Text>
                    )}
                    {!attackerHasAP && (
                      <Text style={{ textAlign: 'center', fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.destructive }}>
                        HAVE {attacker?.currentAP ?? 0} AP
                      </Text>
                    )}
                    {!attackerHasAmmoForAttack && (
                      <Text style={{ textAlign: 'center', fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.destructive }}>
                        NEED {attackAmmoCost} LOADED ROUNDS · HAVE {currentAmmo}
                      </Text>
                    )}
                  </TouchableOpacity>
                )}
                {apSpent && (
                  <View style={{ width: '100%', maxWidth: '100%', minWidth: 0, paddingHorizontal: 12, paddingVertical: 10, borderRadius: colors.radius, backgroundColor: '#4a8c3f22', borderWidth: 1, borderColor: '#4a8c3f' }}>
                    <Text numberOfLines={2} ellipsizeMode="tail" style={{ width: '100%', minWidth: 0, flexShrink: 1, textAlign: 'center', fontSize: 12, fontFamily: 'Inter_700Bold', color: '#4a8c3f' }}>
                      ✓ <Text>AP SPENT</Text> — <Text style={{ textTransform: 'uppercase' }}>{weapon ? compactWeaponCombatLabel(weapon) : ''}</Text>
                    </Text>
                  </View>
                )}
              </View>
              {heldAmmoStatuses.length > 0 && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {heldAmmoStatuses.map(status => {
                    const selected = weapon?.id === status.weapon.id;
                    const hasLoadedAmmo = status.currentAmmo > 0;
                    return (
                      <View
                        key={status.weapon.id}
                        style={{ flex: 1, minWidth: 0, paddingHorizontal: 10, paddingVertical: 7, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}
                      >
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: selected ? colors.primary : colors.mutedForeground, letterSpacing: 1 }} numberOfLines={1}>
                          {status.role} · {compactWeaponCombatLabel(status.weapon).toUpperCase()}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: hasLoadedAmmo ? colors.primary : colors.destructive }}>
                            [{status.currentAmmo}/{status.magazineSize}]
                          </Text>
                          {automaticInventoryTrackingEnabled && (
                            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: status.reserveAmmo > 0 ? colors.foreground : colors.mutedForeground }}>
                              RES {status.reserveAmmo}
                            </Text>
                          )}
                          <Text style={{ flex: 1, fontSize: 10, fontFamily: 'Inter_600SemiBold', color: status.ammo ? colors.foreground : colors.mutedForeground }} numberOfLines={1}>
                            {shortAmmoName(status.ammo?.name ?? 'standard')}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
              {/* Reload belongs below the attack-spend control(s). */}
              {reloadableHeldWeapons.length > 0 && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {reloadableHeldWeapons.length > 0 && (
                    <TouchableOpacity
                      testID="combat-calculator-reload"
                      disabled={allHeldMagazinesFull}
                      style={{ flex: 1, minWidth: 0, paddingHorizontal: 8, paddingVertical: 9, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, opacity: allHeldMagazinesFull ? 0.4 : 1 }}
                      onPress={() => {
                        if (reloadableHeldWeapons.length > 1) setShowReloadPicker(true);
                        else handleReloadWeapon(reloadableHeldWeapons[0]);
                      }}
                    >
                      <Feather name="refresh-cw" size={13} color={colors.mutedForeground} />
                      <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>
                        {reloadableHeldWeapons.length > 1 ? 'RELOAD HELD WEAPON' : `RELOAD ${Math.min(
                          computeModEffects(reloadableHeldWeapons[0]).reloadApOverride ?? AP_COSTS.RELOAD,
                          computeCustomWeaponModEffects(reloadableHeldWeapons[0].mods, customWeaponMods, reloadableHeldWeapons[0]).reloadApOverride ?? AP_COSTS.RELOAD,
                        )} AP`}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          )}

          <>
          {/* Placed mines and traps resolve through their saved blast-zone
              profile, not through character actions. The selected defender is
              the direct-hit point; other combatants are assigned to blast zones. */}
          {attacker?.combatDevice && (
            <View testID="device-blast-profile-manager" style={{ gap: 8, padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: attacker.combatDevice.status === 'armed' ? colors.primary : colors.mutedForeground, backgroundColor: colors.secondary }}>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1.5 }}>BLAST PROFILE MANAGER · {attacker.combatDevice.status === 'armed' ? 'ARMED' : attacker.combatDevice.status === 'disarmed' ? 'DISARMED' : 'SPENT'}</Text>
              <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
                {attacker.combatDevice.status === 'armed'
                  ? weaponAreaAttack
                    ? 'Select the defender who triggered the device, then assign active combatants to its configured blast zones. Only the selected defender is the direct-hit point.'
                    : 'This device has no automatic blast profile; resolve it using GM adjudication.'
                  : attacker.combatDevice.status === 'disarmed'
                    ? 'This device is disarmed. Select it in the Combat Visualizer to rearm it or detonate it.'
                    : 'This mine or trap has already been triggered and cannot be used again.'}
              </Text>
              {attacker.combatDevice.status === 'armed' && (
                <TouchableOpacity
                  testID="open-device-blast-profile-manager"
                  disabled={!defender || !weaponAreaAttack}
                  onPress={openWeaponAreaAttack}
                  style={{ paddingVertical: 11, alignItems: 'center', borderRadius: colors.radius, backgroundColor: defender && weaponAreaAttack ? colors.destructive : colors.border, opacity: defender && weaponAreaAttack ? 1 : 0.55 }}
                >
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: defender && weaponAreaAttack ? '#fff' : colors.mutedForeground }}>
                    {defender ? `ASSIGN BLAST ZONES · ${defender.name.toUpperCase()} IS DIRECT HIT` : 'SELECT THE DEFENDER'}
                  </Text>
                </TouchableOpacity>
              )}
              {attacker.combatDevice.status === 'armed' && (
                <TouchableOpacity
                  onPress={() => updateCharacter({ ...attacker, combatDevice: { ...attacker.combatDevice!, status: 'triggered' } })}
                  style={{ paddingVertical: 8, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}
                >
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>DISARM / MARK SPENT</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {canRoll && isMineTrap && usesAreaAttackProfile && !attacker?.combatDevice && (
            <View style={{ gap: 6, padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: weaponAreaAttack ? colors.primary : colors.destructive, backgroundColor: colors.secondary }}>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1.5 }}>MINE / TRAP TRIGGER</Text>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                {weaponAreaAttack
                  ? 'Uses the printed blast, fragmentation, concussion, or trap profile. Select the affected area and resolve it once.'
                  : 'This device is missing a catalog area profile.'}
              </Text>
              <TouchableOpacity
                testID="trigger-mine-trap"
                disabled={!defender}
                onPress={openWeaponAreaAttack}
                style={{ paddingVertical: 11, alignItems: 'center', borderRadius: colors.radius, backgroundColor: defender ? colors.destructive : colors.border, opacity: defender ? 1 : 0.55 }}
              >
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: weaponAreaAttack && defender ? '#fff' : colors.mutedForeground, letterSpacing: 1 }}>
                  {defender ? `TRIGGER PROFILE → ${defender.name.toUpperCase()}` : 'SELECT A DEFENDER FIRST'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Spend AP — movement & position actions */}
          {attacker && !attacker.vehicle && !attacker.combatDevice && (
            <View style={{ gap: 8 }}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ expanded: showApActions }}
                accessibilityLabel={`Spend AP actions${showApActions ? ', expanded' : ', collapsed'}`}
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderRadius: colors.radius,
                  backgroundColor: colors.secondary,
                  borderWidth: 1,
                  borderColor: colors.primary,
                }}
                onPress={() => setShowApActions(v => !v)}
              >
                <Text style={{ flex: 1, textAlign: 'center', fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>MOVEMENT / ACTIONS</Text>
                <Feather name={showApActions ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
              </TouchableOpacity>
              {showApActions && (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                    {attacker.name} · Position: {(attacker.position ?? 'standing').toUpperCase()} · AP {Math.min(attacker.currentAP, attackerSheet?.maxAP ?? attacker.maxAP)}/{attackerSheet?.maxAP ?? attacker.maxAP}
                  </Text>
                  {/* Movement */}
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {(() => {
                      const pos = attacker.position ?? 'standing';
                      const moveCost = pos === 'standing' ? AP_COSTS.WALK_1 : pos === 'crouching' ? AP_COSTS.CROUCH_1 : AP_COSTS.PRONE_1;
                      return (
                        <TouchableOpacity style={{ flexGrow: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.primary, flexDirection: 'row', justifyContent: 'center', gap: 6 }} onPress={() => handleApAction(moveCost, undefined, 'moves 1 hex')}>
                          <Feather name="move" size={14} color={colors.primary} />
                          <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.primary }}>MOVE 1 HEX ({moveCost} AP)</Text>
                        </TouchableOpacity>
                      );
                    })()}
                  </View>
                  {/* Position transitions — context-appropriate */}
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {(attacker.position ?? 'standing') === 'standing' && (
                      <TouchableOpacity style={{ flexGrow: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => handleApAction(AP_COSTS.CHANGE_POSITION, 'crouching')}>
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>CROUCH ({AP_COSTS.CHANGE_POSITION} AP)</Text>
                      </TouchableOpacity>
                    )}
                    {(attacker.position ?? 'standing') === 'crouching' && (
                      <>
                        <TouchableOpacity style={{ flexGrow: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => handleApAction(AP_COSTS.CHANGE_POSITION, 'standing')}>
                          <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>STAND ({AP_COSTS.CHANGE_POSITION} AP)</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={{ flexGrow: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => handleApAction(AP_COSTS.CHANGE_POSITION, 'prone')}>
                          <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>PRONE ({AP_COSTS.CHANGE_POSITION} AP)</Text>
                        </TouchableOpacity>
                      </>
                    )}
                    {(attacker.position ?? 'standing') === 'prone' && (
                      <TouchableOpacity style={{ flexGrow: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }} onPress={() => handleApAction(AP_COSTS.CHANGE_POSITION, 'crouching')}>
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>CROUCH ({AP_COSTS.CHANGE_POSITION} AP)</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Other AP-costed actions — compact grid */}
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1, marginTop: 2 }}>ACTIONS</Text>
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {([
                      { key: 'take_chems', label: 'TAKE CONSUMABLE', cost: CHEM_AP_COST, onPress: () => setShowChemPicker(true) },
                      { key: 'equip', label: 'WEAPON/AMMO', cost: equipmentSwitchCost, onPress: () => openWeaponPicker(false) },
                      { key: 'grab_use_item', label: 'GRAB / USE ITEM', cost: AP_COSTS.USE_ITEM, onPress: () => automaticInventoryTrackingEnabled
                        ? setShowInventoryItemPicker(true)
                        : handleGenericApAction(AP_COSTS.USE_ITEM, 'Grab / Use Item') },
                      { key: 'use_skill', label: 'USE SKILL', cost: AP_COSTS.USE_SKILL, costText: 'GM AP', onPress: () => { setCompletionHealActionId(null); setShowCombatSkill(true); } },
                      { key: 'lay_mine', label: 'LAY MINE', cost: AP_COSTS.LAYING_MINE, onPress: handleLayMine },
                    ] as { key: string; label: string; cost: number; costText?: string; onPress: () => void }[]).map(action => {
                      // Timing is GM-selected in the combat-skill sheet, so it
                      // must remain available for an underfunded skill action.
                      const opensPicker = action.key === 'take_chems' || action.key === 'equip'
                        || (action.key === 'grab_use_item' && automaticInventoryTrackingEnabled);
                      const disabled = action.key === 'use_skill'
                        ? attacker.currentAP < 1
                        : !opensPicker && attacker.currentAP < action.cost;
                      return (
                        <TouchableOpacity
                          testID={`combat-action-${action.key === 'take_chems' ? 'take-chems' : action.key === 'equip' ? 'equip-switch' : action.key.replaceAll('_', '-')}`}
                          key={action.key}
                          disabled={disabled}
                          style={{ minWidth: '30%', flexGrow: 1, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, opacity: disabled ? 0.4 : 1 }}
                          onPress={action.onPress}
                        >
                          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{action.label}</Text>
                          <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{action.costText ?? `${action.cost} AP`}</Text>
                        </TouchableOpacity>
                      );
                    })}
                    {/* Set Up Tripod — costs ALL remaining AP (success or fail) */}
                    <TouchableOpacity
                      disabled={attacker.currentAP < 1}
                      style={{ minWidth: '30%', flexGrow: 1, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, opacity: attacker.currentAP < 1 ? 0.4 : 1 }}
                      onPress={handleSetupTripod}
                    >
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground }}>SET UP TRIPOD</Text>
                      <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>ALL AP</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, fontStyle: 'italic', textAlign: 'center' }}>
                    GM ACTIONS
                  </Text>
                  {/* GM overrides — free, no AP */}
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    <TouchableOpacity
                      style={{ minWidth: '30%', flexGrow: 1, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.mutedForeground }}
                      onPress={() => openWeaponPicker(true)}
                    >
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground }}>SET WEAPON</Text>
                      <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>FREE</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      testID="gm-reset-ap-turn-calculator"
                      style={{ minWidth: '30%', flexGrow: 1, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.mutedForeground }}
                      onPress={handleResetCalculatorAP}
                    >
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground }}>RESET AP / TURN</Text>
                      <Text style={{ fontSize: 9, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>CURRENT ATTACKER</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          )}
          </>
        </View>
 
        <>
        {/* ─── Attack Type and Target Selection ─── */}
        {canConfigureAttack && !usesAreaAttackProfile && weapon && !specialUnarmedAttack
          && (canSingle || canTarget || canBurst || weapon.isDoubleShot) && (
          <View testID="combat-calculator-shot-types" style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 10 }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>SHOT TYPE</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {canSingle && (
                <TouchableOpacity
                  testID="combat-calculator-shot-single"
                  accessibilityRole="button"
                  accessibilityState={{ selected: !isBurst && !doubleShotActive && (!isAimed || vehicleTargeting) }}
                  style={{ minWidth: '45%', flexGrow: 1, paddingVertical: 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: !isBurst && !doubleShotActive && (!isAimed || vehicleTargeting) ? colors.primary : colors.secondary, borderWidth: 1, borderColor: colors.border }}
                  onPress={() => { setIsBurst(false); setDoubleShotActive(false); setTargetedIdx(0); resetAttackState(); }}
                >
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: !isBurst && !doubleShotActive && (!isAimed || vehicleTargeting) ? colors.primaryForeground : colors.mutedForeground }}>SINGLE</Text>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: !isBurst && !doubleShotActive && (!isAimed || vehicleTargeting) ? colors.primaryForeground + 'cc' : colors.mutedForeground }}>{wSingle} AP</Text>
                </TouchableOpacity>
              )}
              {canTarget && !vehicleTargeting && (
                <TouchableOpacity
                  testID="combat-calculator-shot-aimed"
                  accessibilityRole="button"
                  accessibilityState={{ selected: isAimed }}
                  style={{ minWidth: '45%', flexGrow: 1, paddingVertical: 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: isAimed ? colors.primary : colors.secondary, borderWidth: 1, borderColor: colors.border }}
                  onPress={() => { setIsBurst(false); setDoubleShotActive(false); setTargetedIdx(current => Math.max(1, current)); resetAttackState(); }}
                >
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: isAimed ? colors.primaryForeground : colors.mutedForeground }}>AIMED</Text>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: isAimed ? colors.primaryForeground + 'cc' : colors.mutedForeground }}>{wTargeted} AP</Text>
                </TouchableOpacity>
              )}
              {canBurst && (
                <TouchableOpacity
                  testID="combat-calculator-shot-burst"
                  accessibilityRole="button"
                  accessibilityState={{ selected: isBurst }}
                  style={{ minWidth: '45%', flexGrow: 1, paddingVertical: 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: isBurst ? colors.primary : colors.secondary, borderWidth: 1, borderColor: colors.border }}
                  onPress={() => { setIsBurst(true); setDoubleShotActive(false); setTargetedIdx(0); setBurstMode('streamlined'); resetAttackState(); }}
                >
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: isBurst ? colors.primaryForeground : colors.mutedForeground }}>BURST</Text>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: isBurst ? colors.primaryForeground + 'cc' : colors.mutedForeground }}>{wBurst} AP</Text>
                </TouchableOpacity>
              )}
              {weapon.isDoubleShot && (
                <TouchableOpacity
                  testID="combat-calculator-shot-double"
                  accessibilityRole="button"
                  accessibilityState={{ selected: doubleShotActive }}
                  style={{ minWidth: '45%', flexGrow: 1, paddingVertical: 10, alignItems: 'center', borderRadius: colors.radius, backgroundColor: doubleShotActive ? colors.primary : colors.secondary, borderWidth: 1, borderColor: colors.border }}
                  onPress={() => { setDoubleShotActive(true); setIsBurst(false); setTargetedIdx(0); resetAttackState(); }}
                >
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: doubleShotActive ? colors.primaryForeground : colors.mutedForeground }}>DOUBLE</Text>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: doubleShotActive ? colors.primaryForeground + 'cc' : colors.mutedForeground }}>2 loaded rounds · {AP_COSTS.ATTACK_DOUBLE_SHOT} AP</Text>
                </TouchableOpacity>
              )}
            </View>

            {weapon.isDoubleShot && currentAmmo < 2 && (
              <Text
                testID="combat-calculator-double-shot-ammo-warning"
                accessibilityLiveRegion="polite"
                style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}
              >
                Double-shot needs 2 loaded rounds; only {currentAmmo} loaded.
              </Text>
            )}

            {isAimed && canTarget && !vehicleTargeting && (
              <View testID="combat-calculator-aimed-options" style={{ gap: 7, padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1 }}>AIMED TARGET · {defender?.name ?? tr('TARGET')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {TARGETED_OPTIONS.slice(1).map((option, index) => {
                    const selected = option.key === targetedOption.key;
                    const penalty = isRanged ? option.ranged : option.melee;
                    const critBonus = option.bodyPart ? TARGETED_CRIT_BONUS[option.bodyPart] : 0;
                    const equipmentName = option.aimLocation === 'leftArm'
                      ? defenderLeftHandWeaponName
                      : option.aimLocation === 'rightArm' ? defenderRightHandWeaponName : undefined;
                    return (
                      <TouchableOpacity
                        key={option.key}
                        testID={`combat-calculator-aimed-target-${option.key}`}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        onPress={() => {
                          const targetIndex = index + 1;
                          if (targetIndex !== targetedIdx) {
                            setTargetedIdx(targetIndex);
                            resetAttackState();
                          }
                        }}
                        style={{ minWidth: '48%', flexGrow: 1, paddingHorizontal: 9, paddingVertical: 8, borderRadius: 6, backgroundColor: selected ? colors.primary : colors.card, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}
                      >
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: selected ? colors.primaryForeground : colors.foreground }}>{tr(option.label)}</Text>
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_600SemiBold', color: selected ? colors.primaryForeground + 'dd' : colors.mutedForeground }}>
                          {penalty === 0 ? tr('NO PENALTY') : `−${penalty}% ${tr('HIT')}`}
                          {critBonus > 0 ? ` · +${critBonus}% ${tr('CRIT')}` : ''}
                        </Text>
                        {(option.aimLocation === 'leftArm' || option.aimLocation === 'rightArm') && (
                          <Text numberOfLines={1} style={{ fontSize: 9, color: selected ? colors.primaryForeground + 'cc' : colors.mutedForeground }}>
                            {equipmentName ? tr('Holds {0}', equipmentName) : tr('Empty hand')}
                          </Text>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {vehicleTargeting && weaponCanTarget && defender?.vehicle && (
              <View testID="combat-calculator-vehicle-target-options" style={{ gap: 7, padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1 }}>{tr('VEHICLE SYSTEM TARGET')}</Text>
                <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
                  {tr('Every attack at a vehicle must target a named system. There is no body-part penalty; moving vehicles still impose −10%.')}
                  {empAttack ? ` ${tr('EMP only affects electronic systems.')}` : ''}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {(defenderVehiclePerformance?.systems ?? defender.vehicle.systems)
                    .filter(system => !empAttack || isVehicleSystemElectronic(system))
                    .map(system => {
                      const selected = selectedVehicleSystem?.id === system.id;
                      return (
                        <TouchableOpacity
                          key={system.id}
                          testID={`vehicle-target-system-${system.id}`}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          onPress={() => setSelectedVehicleSystemSelection({ defenderId: defender.id, systemId: system.id })}
                          style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, backgroundColor: selected ? colors.primary : colors.card, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }}
                        >
                          <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: selected ? colors.primaryForeground : colors.foreground }}>{system.name}</Text>
                          <Text style={{ fontSize: 9, color: selected ? colors.primaryForeground + 'cc' : colors.mutedForeground }}>{system.currentHp}/{system.maxHp} HP</Text>
                        </TouchableOpacity>
                      );
                    })}
                </View>
              </View>
            )}

            {isBurst && (
              <>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['streamlined', 'complex'] as const).map(mode => (
                    <TouchableOpacity key={mode} style={{ flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: colors.radius, backgroundColor: burstMode === mode ? colors.secondary : 'transparent', borderWidth: 1, borderColor: burstMode === mode ? colors.primary : colors.border }} onPress={() => setBurstMode(mode)}>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: burstMode === mode ? colors.primary : colors.mutedForeground, letterSpacing: 0.5 }}>{mode === 'streamlined' ? 'STREAMLINED' : 'COMPLEX'}</Text>
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{mode === 'streamlined' ? 'Single roll' : 'Per shot'}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Text style={{ fontSize: 14, fontFamily: 'Inter_500Medium', color: colors.foreground }}>{tr('Shots:')}</Text>
                  <TouchableOpacity accessibilityLabel={tr('Decrease burst shots')} style={{ width: 34, height: 34, borderRadius: 6, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }} onPress={() => setBurstShots(n => Math.max(3, n - 1))}><Feather name="minus" size={16} color={colors.foreground} /></TouchableOpacity>
                  <Text testID="combat-calculator-burst-shot-count" style={{ fontSize: 22, fontFamily: 'Inter_700Bold', color: colors.primary, minWidth: 30, textAlign: 'center' }}>{burstShots}</Text>
                  <TouchableOpacity accessibilityLabel={tr('Increase burst shots')} disabled={burstShots >= weapon.burstLimit} style={{ width: 34, height: 34, borderRadius: 6, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', opacity: burstShots >= weapon.burstLimit ? 0.45 : 1 }} onPress={() => setBurstShots(n => Math.min(weapon.burstLimit, n + 1))}><Feather name="plus" size={16} color={colors.foreground} /></TouchableOpacity>
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>(max {weapon.burstLimit})</Text>
                </View>
                {burstMode === 'streamlined' && (
                  <View style={{ backgroundColor: colors.secondary, borderRadius: 6, padding: 8, gap: 4 }}>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 0.5 }}>STREAMLINED: roll {burstShots}×d10</Text>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                      CtH {firstShotChance}% → rounded to {roundedCtH}%
                      {burstShots <= 5 ? ' (≤5 shots: round up)' : weapon.burstLimit >= 10 ? ' (minigun: always round up)' : ' (>5 shots: round down)'}
                    </Text>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
                      d10 result ≤ {streamlinedHitThreshold} = HIT
                    </Text>
                  </View>
                )}
              </>
            )}
          </View>
        )}

        </>
        {!(aimingSpendsAP && !apSpent && !burstFollowup && !attackResolved && !streamlinedRolled) && (<>
        {/* ─── Chance to Hit ─── */}
        {canConfigureAttack && (
          <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 10 }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>CHANCE TO HIT</Text>

            {isBurst && burstMode === 'streamlined' ? (
              <View style={{ alignItems: 'center' }}>
                <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginBottom: 8 }}>Rounded CtH for streamlined burst:</Text>
                <ChanceToHitBadge value={roundedCtH} label={`THRESHOLD: d10 ≤ ${streamlinedHitThreshold}`} />
              </View>
            ) : effectiveBurstShots === 1 ? (
              <View style={{ alignItems: 'center', paddingVertical: 6 }}>
                <ChanceToHitBadge value={firstShotChance} testID="combat-calculator-chance-to-hit-value" />
              </View>
            ) : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center', paddingTop: 4 }}>
                {shotChances.map((cth, i) => <ChanceToHitBadge key={i} value={cth} label={`SHOT ${i + 1}${i > 0 ? ` (${burstPenalties[i]}%)` : ''}`} />)}
              </View>
            )}

            {/* Formula breakdown */}
            <View style={{ paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border, gap: 2 }}>
              <FormulaLine label="Base skill" value={`${baseSkill}%`} color={colors.primary} />
              {loadedAmmo && ammoAccuracyModifier && (
                <View style={{ paddingVertical: 2, gap: 1 }}>
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                    {ammoAccuracyModifier.category} · {loadedAmmo.name}
                  </Text>
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: ammoToHitAdjust > 0 ? '#4a8c3f' : colors.destructive }}>
                    {ammoAccuracyModifier.adjustmentText}
                  </Text>
                </View>
              )}
              {rangeMod !== 0 && (
                <FormulaLine
                  label={`Range modifier · weapon range ${weapon ? effectiveRange : '—'}`}
                  value={`${rangeMod >= 0 ? '+' : ''}${rangeMod}%`}
                  color={rangeMod > 0 ? '#4a8c3f' : colors.destructive}
                />
              )}
              {effectiveLightPenalty !== 0 && <FormulaLine label={`Light penalty${perkBonuses.lightReduction > 0 ? ' (halved by perk)' : ''}`} value={`−${effectiveLightPenalty}%`} color={colors.destructive} />}
              {specialUnarmedAttack?.armorClassPiercing
                ? <FormulaLine label="Armor Class (piercing technique)" value="IGNORED" color="#4a8c3f" />
                : <FormulaLine label="Armor Class" value={`−${defenderAC}%`} color={colors.destructive} />}
              {defender?.tempAC && defender.tempAC > 0 ? <FormulaLine label="  (temp AC)" value={`+${defender.tempAC} from unspent AP`} color={colors.mutedForeground} /> : null}
              {vehicleMotionPenalty !== 0 && <FormulaLine label="Vehicle is Moving?" value={`${vehicleMotionPenalty}%`} color={colors.destructive} />}
              {crewAttackPenalty !== 0 && <FormulaLine label="Attacking from a moving vehicle" value={`${crewAttackPenalty}%`} color={colors.destructive} />}
              {coverPenalty !== 0 && <FormulaLine label="Cover penalty" value={`−${coverPenalty}%`} color={colors.destructive} />}
              {weaponBonus !== 0 && <FormulaLine label="Manual to-hit adjust" value={`${weaponBonus >= 0 ? '+' : ''}${weaponBonus}%`} color={weaponBonus > 0 ? '#4a8c3f' : colors.destructive} />}
              {modBonuses.toHit !== 0 && <FormulaLine label="Weapon mods (auto)" value={`${modBonuses.toHit >= 0 ? '+' : ''}${modBonuses.toHit}%`} color={modBonuses.toHit > 0 ? '#4a8c3f' : colors.destructive} />}
              {conditionPenalty > 0 && <FormulaLine label="Weapon condition" value={`−${conditionPenalty}%`} color={colors.destructive} />}
              {positionBonus !== 0 && <FormulaLine label={`Position (${POSITION_OPTIONS[posIdxFromChar].label})`} value={`+${positionBonus}%`} color="#4a8c3f" />}
              {targetedPenalty !== 0 && <FormulaLine label={`Targeted (${TARGETED_OPTIONS[effTargetedIdx].label})`} value={`−${targetedPenalty}%`} color={colors.destructive} />}
              {perkBonuses.toHit !== 0 && <FormulaLine label="Perk to-hit bonus" value={`+${perkBonuses.toHit}%`} color="#4a8c3f" />}
              {(traitEffects.toHitBonus ?? 0) !== 0 && <FormulaLine label="Trait to-hit bonus" value={`+${traitEffects.toHitBonus}%`} color="#4a8c3f" />}
              {strReqPenalty > 0 && <FormulaLine label={`STR req penalty (STR ${attackerStr}/${effectiveMinStr})`} value={`−${strReqPenalty}%`} color={colors.destructive} />}
              {isBurst && effectiveBurstShots > 1 && <FormulaLine label="Burst penalties" value={burstPenalties.slice(1).map(p => `${p}%`).join(', ')} color={colors.destructive} />}
              <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 4 }} />
              <FormulaLine label="= Chance to Hit" value={`${firstShotChance}%`} color={firstShotChance >= 60 ? '#4a8c3f' : firstShotChance >= 35 ? colors.primary : colors.destructive} />
              <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.primary, marginTop: 2 }}>
                Crit chance: {totalCritChance}% (base {attackerBaseCrit}%{aimCritBonus > 0 ? ` + aimed ${aimCritBonus}%` : ''}{perkBonuses.critChance > 0 ? ` + perks ${perkBonuses.critChance}%` : ''}{specialCritBonus > 0 ? ` + ${specialUnarmedAttack?.name} ${specialCritBonus}%` : ''}{helmetHeadCritReduction > 0 ? ` − helmet ${helmetHeadCritReduction}%` : ''})
              </Text>
              {customCriticalChanceBreakdown.length > 0 && (
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                  Custom perks: {customCriticalChanceBreakdown.join(', ')}
                </Text>
              )}
              {luckPerkApplies && (
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.primary }}>
                  {sniperApplies ? 'Sniper' : 'Slayer'}: on a hit, also crit if 1d10 ≤ Luck ({attackerLuck})
                </Text>
              )}
              {traitEffects.critCrippleMultiplier && traitEffects.critCrippleMultiplier !== 1 && (
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                  Heavy Handed: critical cripple/knockout chance is 30% lower (manual adjudication; no random roll is added).
                </Text>
              )}
              {(cannotUseWeapons || twoHandedBlocked || proneMeleeBlocked || attackerKO || specialTechniqueUnavailable) && (
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.destructive, marginTop: 2 }}>
                  {cannotUseWeapons ? '⚠ Both arms crippled — cannot use weapons. ' : ''}
                  {twoHandedBlocked ? '⚠ Cannot use two-handed weapon (crippled arm). ' : ''}
                  {proneMeleeBlocked ? '⚠ Prone characters cannot make melee/unarmed attacks.' : ''}
                  {attackerKO ? `⚠ Unconscious — cannot act (${attacker?.knockOutRoundsLeft ?? 0} turn(s) left).` : ''}
                  {specialTechniqueUnavailable ? '⚠ Selected special technique requirements are not met.' : ''}
                </Text>
              )}
            </View>

            {/* Perk bonuses summary */}
            {perkBonuses.notes.length > 0 && (
              <View style={{ backgroundColor: colors.secondary, borderRadius: 6, padding: 8, gap: 2 }}>
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: '#4a8c3f', letterSpacing: 1 }}>⚔ ACTIVE PERK BONUSES</Text>
                {perkBonuses.notes.map((n, i) => <Text key={i} style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: '#4a8c3f' }}>• {n}</Text>)}
              </View>
            )}

            <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, textAlign: 'center' }}>Roll d10×10 + d10. Roll at or below to hit.</Text>
          </View>
        )}

        {/* ─── Modifiers ─── */}
        {canConfigureAttack && (
          <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 10 }}>
            <TouchableOpacity style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }} onPress={() => setShowModifiers(v => !v)}>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>MODIFIERS</Text>
              <Feather name={showModifiers ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
            </TouchableOpacity>
            {showModifiers && (
              <View style={{ gap: 12 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}><Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1 }}>RANGE</Text><Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>+1% per sq close · −3% per sq far</Text></View>
                  <Stepper value={rangeMod} step={3} min={-99} max={99} onChange={v => { setUseBoardRange(false); setRangeMod(v); }} />
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}><Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1 }}>{mapLightingApplies ? 'MAP LIGHT' : 'LIGHT'}</Text><Text numberOfLines={1} style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{activeLightLabel}</Text></View>
                  <TouchableOpacity
                    disabled={mapLightingApplies}
                    accessibilityLabel={mapLightingApplies ? `Map lighting penalty ${activeLightPenalty} percent` : 'Choose light conditions'}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, paddingHorizontal: 10, paddingVertical: 6, opacity: mapLightingApplies ? 0.7 : 1 }}
                    onPress={() => { if (!mapLightingApplies) setShowLightPicker(true); }}
                  >
                    <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: activeLightPenalty === 0 ? '#4a8c3f' : colors.destructive }}>{activeLightPenalty === 0 ? '0%' : `−${activeLightPenalty}%`}</Text>
                    {mapLightingApplies ? <Feather name="map-pin" size={14} color={colors.mutedForeground} /> : <Feather name="chevron-down" size={14} color={colors.mutedForeground} />}
                  </TouchableOpacity>
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}><Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1 }}>COVER</Text><Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{boardLine?.coverObstacleIds.length ? 'Marked board cover on line · adjust this value manually' : '% of body concealed'}</Text></View>
                  <Stepper value={coverPenalty} step={5} min={0} max={100} onChange={setCoverPenalty} formatValue={v => v === 0 ? '0%' : `−${v}%`} />
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}><Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1 }}>MANUAL TO-HIT ADJUST</Text><Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>GM ad-hoc modifier</Text></View>
                  <Stepper value={weaponBonus} step={5} min={-50} max={50} onChange={setWeaponBonus} />
                </View>
                {defender?.vehicle && (
                  <>
                    <TouchableOpacity
                      testID="vehicle-moving-target-toggle"
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: defenderVehicleIsMoving, disabled: !defenderVehicleIsMoving && !vehicleCanStartMoving(defender.vehicle) }}
                      disabled={!defenderVehicleIsMoving && !vehicleCanStartMoving(defender.vehicle)}
                      onPress={() => {
                        const nextInMotion = !defenderVehicleIsMoving;
                        if (nextInMotion && !vehicleCanStartMoving(defender.vehicle!)) return;
                        updateCharacter({
                          ...defender,
                          vehicle: { ...defender.vehicle!, inMotion: nextInMotion },
                        });
                      }}
                      style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: 10, borderRadius: 7, borderWidth: 1, borderColor: defenderVehicleIsMoving ? colors.destructive : colors.border, backgroundColor: colors.secondary, opacity: !defenderVehicleIsMoving && !vehicleCanStartMoving(defender.vehicle) ? 0.55 : 1 }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground }}>Vehicle is Moving?</Text>
                        <Text testID="vehicle-moving-target-penalty" style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                          {defenderVehicleIsMoving ? '−10% chance to hit' : '0% stationary penalty'}
                        </Text>
                      </View>
                      <Feather name={defenderVehicleIsMoving ? 'check-square' : 'square'} size={18} color={defenderVehicleIsMoving ? colors.destructive : colors.mutedForeground} />
                    </TouchableOpacity>
                    {!defenderVehicleIsMoving && !vehicleCanStartMoving(defender.vehicle) && (
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}>
                        {vehicleMovementBlockReason(defender.vehicle)}
                      </Text>
                    )}
                  </>
                )}

                {/* Auto-computed weapon-mod to-hit (from equipped weapon's mods) */}
                {weapon && modBonuses.toHit !== 0 && (
                  <View style={{ backgroundColor: colors.secondary, borderRadius: 6, padding: 8 }}>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: '#4a8c3f' }}>Weapon mods: {modBonuses.toHit >= 0 ? '+' : ''}{modBonuses.toHit}% to-hit (auto)</Text>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Computed from equipped weapon's mods — no manual entry needed.</Text>
                  </View>
                )}

                {/* Weapon condition — editable FILLED boxes (0 pristine … 10 jammed) */}
                {weapon && (
                  <View style={{ backgroundColor: colors.secondary, borderRadius: 6, padding: 8, gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1 }}>WEAPON CONDITION</Text>
                      <Stepper value={conditionBoxes} step={1} min={0} max={CONDITION_BOXES_MAX} onChange={(v) => {
                        if (!attacker || !weapon) return;
                        setWeaponCondition(attacker.id, weapon.id, clampConditionBoxes(v));
                      }} formatValue={v => `${v}/${CONDITION_BOXES_MAX}`} />
                    </View>
                    <View style={{ flexDirection: 'row', gap: 3 }}>
                      {[...Array(CONDITION_BOXES_MAX)].map((_, i) => (
                        <View key={i} style={{ flex: 1, height: 8, borderRadius: 2, backgroundColor: i < conditionBoxes ? colors.destructive : '#4a8c3f' }} />
                      ))}
                    </View>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: weaponBroken ? colors.destructive : conditionPenalty > 0 ? colors.destructive : '#4a8c3f' }}>
                      {conditionLabel(conditionBoxes)}{weaponBroken ? ' — jammed, cannot fire until repaired' : conditionPenalty > 0 ? ` — −${conditionPenalty}% to hit` : ' — 0% penalty'}
                    </Text>
                  </View>
                )}

                {isRanged && (
                  <View>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.foreground, letterSpacing: 1, marginBottom: 6 }}>ATTACKER POSITION (no AP cost)</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {POSITION_OPTIONS.map((opt, i) => {
                        const posMap: PositionType[] = ['standing', 'crouching', 'prone'];
                        const selected = posIdxFromChar === i;
                        return (
                          <TouchableOpacity key={i} style={{ flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: colors.radius, backgroundColor: selected ? colors.primary : colors.secondary, borderWidth: 1, borderColor: selected ? colors.primary : colors.border }} onPress={() => {
                            if (!attacker || (attacker.position ?? 'standing') === posMap[i]) return;
                            setPosition(attacker.id, posMap[i]);
                            app.addCombatLogEntry(`${attacker.name} sets attack position to ${posMap[i]}.`, 'action', attacker.id);
                          }}>
                            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 0.5, color: selected ? colors.primaryForeground : colors.mutedForeground }}>{opt.label.toUpperCase()}</Text>
                            {opt.bonus !== 0 && <Text style={{ fontSize: 10, color: selected ? colors.primaryForeground + 'cc' : '#4a8c3f' }}>+{opt.bonus}%</Text>}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                )}
              </View>
            )}
          </View>
        )}

        {attacker && ((attacker.traits ?? []).includes('night_person') || hasPerk(attacker, 'drunken_master')) && (
          <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>CONDITIONAL TRAITS & PERKS</Text>
            {(attacker.traits ?? []).includes('night_person') && (
              <View style={{ gap: 5 }}>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>NIGHT PERSON — persist current period</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {(['day', 'night'] as const).map(period => (
                    <TouchableOpacity key={period} accessibilityRole="button" accessibilityLabel={`Night Person ${period}`} onPress={() => updateCharacter({ ...attacker, nightPersonPeriod: period })}
                      style={{ flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 6, backgroundColor: (attacker.nightPersonPeriod ?? 'day') === period ? colors.primary : colors.secondary, borderWidth: 1, borderColor: (attacker.nightPersonPeriod ?? 'day') === period ? colors.primary : colors.border }}>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: (attacker.nightPersonPeriod ?? 'day') === period ? colors.primaryForeground : colors.foreground }}>{period.toUpperCase()}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}
            {hasPerk(attacker, 'drunken_master') && (
              <View style={{ gap: 5 }}>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>DRUNKEN MASTER</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={(attacker.conditions ?? []).includes('drunk') ? 'Set Drunken Master sober' : 'Set Drunken Master drunk'} onPress={() => updateCharacter({
                  ...attacker,
                  conditions: (attacker.conditions ?? []).includes('drunk')
                    ? (attacker.conditions ?? []).filter(id => id !== 'drunk')
                    : [...(attacker.conditions ?? []), 'drunk'],
                })} style={{ paddingVertical: 8, alignItems: 'center', borderRadius: 6, backgroundColor: (attacker.conditions ?? []).includes('drunk') ? colors.primary : colors.secondary, borderWidth: 1, borderColor: colors.border }}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: (attacker.conditions ?? []).includes('drunk') ? colors.primaryForeground : colors.foreground }}>{(attacker.conditions ?? []).includes('drunk') ? 'DRUNK — SET SOBER' : 'SOBER — SET DRUNK'}</Text>
                </TouchableOpacity>
                {(attacker.conditions ?? []).includes('drunk') && <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: '#4a8c3f' }}>+20 Unarmed active</Text>}
              </View>
            )}
          </View>
        )}

        {attackRollPopup}

        {/* ─── Streamlined Burst Dice ─── */}
        {canRoll && !usesAreaAttackProfile && isBurst && burstMode === 'streamlined' && (
          <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 10 }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>BURST DICE ROLL ({burstShots}× d10; 3-shot minimum, hit if ≤ {streamlinedHitThreshold})</Text>
            {streamlinedDice.length > 0 && (
              <>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                  {streamlinedDice.map((d, i) => {
                    const isHit = d > 0 && d <= streamlinedHitThreshold;
                    return <DieFace key={i} face={d === 0 ? 10 : d} rolling={false} label={`Die ${i+1}`} hit={isHit} />;
                  })}
                </View>
                <View style={{ flexDirection: 'row', gap: 12, justifyContent: 'center' }}>
                  <View style={{ paddingHorizontal: 12, paddingVertical: 6, backgroundColor: '#4a8c3f33', borderRadius: 6 }}>
                    <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: '#4a8c3f' }}>{streamlinedHits} HITS</Text>
                  </View>
                  <View style={{ paddingHorizontal: 12, paddingVertical: 6, backgroundColor: colors.destructive + '33', borderRadius: 6 }}>
                    <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.destructive }}>{streamlinedMisses} MISSES</Text>
                  </View>
                </View>
              </>
            )}
            <TouchableOpacity disabled={!canRoll || !!attackBlocked || !attackRollReady} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, paddingVertical: 12, gap: 8, backgroundColor: canRoll && !attackBlocked && attackRollReady ? colors.primary : colors.secondary, opacity: canRoll && !attackBlocked && attackRollReady ? 1 : 0.5 }} onPress={rollStreamlined}>
              <Feather name="zap" size={16} color={canRoll && !attackBlocked && attackRollReady ? colors.primaryForeground : colors.mutedForeground} />
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: canRoll && !attackBlocked && attackRollReady ? colors.primaryForeground : colors.mutedForeground }}>ROLL {burstShots} BURST DICE</Text>
            </TouchableOpacity>
            {streamlinedRolled && streamlinedHits > 0 && weapon && !streamlinedDmgResult && (
              <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: colors.radius, paddingVertical: 12, gap: 8, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.primary }} onPress={() => {
                if (attackApplied.current) return;
                attackApplied.current = true;
                const burstProt = combinedProtectionFor(weapon.damageType, bodyArmor as any, helmet as any, defenderNatural, defenderShield.prot, defenderSheet?.carriedToolDefensiveBuffs);
                const protection = resolveDamageProtection({
                  baseDT: burstProt.dt,
                  baseDR: burstProt.dr,
                  ammoIgnoresDT: loadedAmmo?.ignoresDT,
                  ammoDRModifier: loadedAmmo?.drMod,
                  ignoredDT: perkBonuses.ignoreDT,
                  defenderDRModifier: defenderPerkDef.dr + (defenderEffectMods?.drMod ?? 0)
                    + empShieldingResistance(defender, loadedAmmo, empAttack),
                  damageResistanceCap: defender?.manualDerivedStats ? 100 : 90,
                });
                const raceMeleeBonus = isMelee && attacker
                  ? (getCharacterRaceDefinition(attacker)?.bonusMeleeDamage ?? 0)
                  : 0;
                const hthPerkBonus = 2 * perkRankForWeapon(attacker, 'bonus_hth_damage', weapon);
                const traitMeleeBonus = isMelee && attacker ? (computeTraitEffects(attacker).meleeDamageBonus ?? 0) : 0;
                const meleeDmgBonus = isMelee
                  ? Math.max(0, (attackerSheet?.meleeDamage ?? 0) + raceMeleeBonus + hthPerkBonus + traitMeleeBonus)
                  : 0;
                const poisonResults: PoisonResistanceResult[] = [];
                const componentBreakdown: string[] = [];
                let radiationExposure = 0;
                let damagingHits = 0;
                const perHit = Array.from({ length: streamlinedHits }, (_, hitIndex) => {
                  const damageRoll = rollWeaponAmmoDamage(weapon, loadedAmmo, rollDie, {
                    shotCountMultiplier: doubleShotActive ? 2 : 1,
                  });
                  const raw = damageRoll.totalDamage + meleeDmgBonus + modBonuses.damage + perkBonuses.damage;
                  let physicalDamage = applyProtection(raw, protection.effectiveDT, protection.effectiveDR);
                  if (loadedAmmo?.components?.length) {
                    const componentResult = resolveAmmoDamageComponents({
                      components: scaleAmmoDamageComponents(loadedAmmo.components, doubleShotActive ? 2 : 1),
                      rollDie,
                      radiationResistance: defenderRadiationResistance,
                      resolveProtection: damageType => {
                        const typed = combinedProtectionFor(damageType, bodyArmor as any, helmet as any, defenderNatural, defenderShield.prot, defenderSheet?.carriedToolDefensiveBuffs);
                        const typedPerks = computeDefensivePerkBonuses(defender, damageType, getPerkById);
                        const resolved = resolveDamageProtection({
                          baseDT: typed.dt,
                          baseDR: tightNutsAdjustedDR(typed.dr, damageType, defender, defenderNatural),
                          ammoIgnoresDT: loadedAmmo.ignoresDT, ammoDRModifier: loadedAmmo.drMod,
                          ignoredDT: perkBonuses.ignoreDT,
                          defenderDRModifier: typedPerks.dr + (defenderEffectMods?.drMod ?? 0)
                            + (customDefenderPerkEffects.damageResistance[damageType] ?? 0)
                            + empShieldingResistance(defender, loadedAmmo, empAttack),
                          damageResistanceCap: defender?.manualDerivedStats ? 100 : 90,
                        });
                        return { damageThreshold: resolved.effectiveDT, damageResistance: resolved.effectiveDR };
                      },
                    });
                    physicalDamage += componentResult.totalHpDamage;
                    radiationExposure += componentResult.totalRadiation;
                    componentResult.components.forEach(component => {
                      componentBreakdown.push(
                        `Hit ${hitIndex + 1} · ${component.component.label}: ${component.rawDamage} ${component.component.type === 'radiation'
                          ? `radiation; ${defenderRadiationResistance}% resistance → ${component.finalRadiation ?? 0} applied`
                          : `${component.component.type} → ${component.finalHp ?? 0} HP`}`,
                      );
                    });
                  }
                  const hitPoisonResults = attackPoisons.map(poison =>
                    resolvePoisonResistance(poison, defenderSheet?.poisonResistance ?? 0, Math.floor(Math.random() * 100) + 1));
                  poisonResults.push(...hitPoisonResults);
                  if (physicalDamage > 0) damagingHits += 1;
                  return physicalDamage;
                });
                const totalBurstDmg = perHit.reduce((a, b) => a + b, 0);
                setStreamlinedDmgResult({ perHit, total: totalBurstDmg, protection, poisonResults, componentBreakdown, radiationExposure });
                recordAttackOutcome(
                  `${streamlinedHits}/${streamlinedDice.length} burst shots hit`,
                  totalBurstDmg,
                  [
                    ...(radiationExposure > 0 ? [`${radiationExposure} radiation`] : []),
                    ...(poisonResults.some(result => result.applied) ? ['poison exposure'] : []),
                  ],
                );
                if (defender) {
                  if (totalBurstDmg > 0) applyCombatDamage(
                    attackReceipt.current, defender.id, totalBurstDmg, damagingHits, undefined,
                    selectedVehicleSystem?.id, attacker?.id, empAttack, explosiveVehicleAttack,
                  );
                    if (radiationExposure > 0 && !defender.vehicle) adjustRadiation(defender.id, radiationExposure);
                  if (!defender.vehicle) applyPoisonExposure(poisonResults);
                }
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              }}>
                <Feather name="zap" size={16} color={colors.primary} />
                <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: colors.primary }}>ROLL & APPLY {streamlinedHits} HIT DAMAGE</Text>
              </TouchableOpacity>
            )}
            {streamlinedDmgResult && (
              <View style={{ borderWidth: 1, borderRadius: colors.radius, padding: 10, borderColor: colors.destructive, gap: 4 }}>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>BURST DAMAGE APPLIED{defender ? ` → ${defender.name.toUpperCase()}` : ''}</Text>
                <ProtectionBreakdownLines protection={streamlinedDmgResult.protection} ammoName={loadedAmmo?.name} />
                <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
                  Per hit (after DT {streamlinedDmgResult.protection.effectiveDT}{streamlinedDmgResult.protection.effectiveDR > 0 ? ` / DR ${streamlinedDmgResult.protection.effectiveDR}%` : ''}): [{streamlinedDmgResult.perHit.join(', ')}]
                </Text>
                {streamlinedDmgResult.componentBreakdown.map((line, index) => (
                  <Text key={index} style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.primary }}>{line}</Text>
                ))}
                {streamlinedDmgResult.radiationExposure > 0 && (
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                    Radiation applied: {streamlinedDmgResult.radiationExposure}
                  </Text>
                )}
                {streamlinedDmgResult.poisonResults.map((result, index) => (
                  <Text key={`${result.poison.type}-${index}`} style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: result.applied ? colors.destructive : '#4a8c3f' }}>
                    Poison Type {result.poison.type}: rolled {result.roll} vs {result.resistance}% — {result.applied ? `NOT RESISTED${result.hourlyDamage > 0 ? ` · ${result.hourlyDamage} HP/hour is recorded in the poison status` : ' · status applied'}` : 'RESISTED'}
                  </Text>
                ))}
                <Text style={{ fontSize: 22, fontFamily: 'Inter_700Bold', color: colors.destructive }}>= {streamlinedDmgResult.total} total damage</Text>
              </View>
            )}
          </View>
        )}

        {/* ─── Shot Results (Complex/Single) ─── */}
        {attackResolved && canRoll && !usesAreaAttackProfile && (!isBurst || burstMode === 'complex') && (
          <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 14, borderWidth: 1, borderColor: colors.border, gap: 10 }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 2 }}>SHOT RESULTS</Text>
            {shotResults.map((shot, i) => (
              <View key={i} style={{ paddingBottom: 10, borderBottomWidth: i < shotResults.length - 1 ? 1 : 0, borderBottomColor: colors.border, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4, backgroundColor: shot.hit ? '#4a8c3f' : colors.destructive }}>
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: '#fff' }}>{shot.isCrit ? '⚡ CRIT' : shot.isCritFail ? '💀 FAIL' : shot.hit ? 'HIT' : 'MISS'}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontFamily: 'Inter_500Medium', color: colors.foreground }}>
                      Shot {i + 1}{shot.penalty !== 0 && <Text style={{ color: colors.mutedForeground }}> ({shot.penalty}%)</Text>}
                      {'  '}
                       {shot.roll === null ? (
                         <Text style={{ color: colors.primary }}>PHYSICAL ROLL</Text>
                       ) : (
                         <>
                           <Text style={{ color: colors.primary }}>{String(shot.roll).padStart(2, '0')}</Text>
                           <Text style={{ color: colors.mutedForeground }}> vs </Text>
                           <Text style={{ color: shot.hit ? '#4a8c3f' : colors.destructive }}>{shot.chanceToHit}%</Text>
                         </>
                       )}
                    </Text>
                    {shot.hit && <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.primary, marginTop: 2 }}>
                      {shot.roll === null ? 'Successful roll confirmed · NORMAL HIT' : `Beat by ${shot.margin}%${shot.isCrit ? ' · CRITICAL HIT' : ''}`}
                    </Text>}
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}

        {attackResolved && isVehicleCannonAreaAttack && weaponAreaAttack && (
            <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 14, borderWidth: 1, borderColor: colors.primary, gap: 8 }}>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1.5 }}>CANNON IMPACT</Text>
              {shotResults.some(shot => shot.hit) ? (
                <>
                  <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.foreground }}>
                    Direct hit on {defender?.name ?? 'the target'} marks the impact point. Resolve the blast once for every assigned target, plus concussion within 100 m; do not apply a second direct-damage roll.
                  </Text>
                  {damageApplied ? (
                    <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: '#4a8c3f' }}>Blast and concussion applied.</Text>
                  ) : (
                    <TouchableOpacity
                      testID="resolve-vehicle-cannon-area"
                      disabled={!defender}
                      onPress={openWeaponAreaAttack}
                      style={{ paddingVertical: 11, alignItems: 'center', borderRadius: colors.radius, backgroundColor: defender ? colors.primary : colors.border, opacity: defender ? 1 : 0.55 }}
                    >
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: defender ? colors.primaryForeground : colors.mutedForeground }}>
                        ASSIGN BLAST & CONCUSSION ZONES
                      </Text>
                    </TouchableOpacity>
                  )}
                </>
              ) : (
                <Text style={{ fontSize: 12, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                  No direct hit was confirmed. The GM must choose an impact/scatter point before applying any area damage.
                </Text>
              )}
            </View>
          )}

        {/* ─── Prominent Critical Hit banner ─── */}
        {primaryIsCrit && (
          <View style={{ backgroundColor: colors.primary, borderRadius: colors.radius, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', gap: 2 }}>
            <Text style={{ fontSize: 20, fontFamily: 'Inter_700Bold', color: colors.primaryForeground, letterSpacing: 3 }}>★ CRITICAL HIT</Text>
            <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.primaryForeground + 'dd' }}>
              {isAimed && aimedCritPart
                ? `Aimed at ${(aimedCritTarget?.label ?? aimedCritPart).toUpperCase()} — ${TARGETED_CRIT_EFFECTS[aimedCritPart].label}`
                : critTableEntry ? `${critTableEntry.title}` : 'Roll the Critical Hits table below'}
            </Text>
          </View>
        )}

        {/* ─── Aimed Critical (targeted body-part effect) ─── */}
        {primaryIsCrit && isAimed && aimedCritPart && (
          <View testID="combat-aimed-critical-panel" style={{ backgroundColor: colors.primary + '22', borderRadius: colors.radius, padding: 12, borderWidth: 2, borderColor: colors.primary, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Feather name="zap" size={18} color={colors.primary} />
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>AIMED CRITICAL — {(aimedCritTarget?.label ?? aimedCritPart).toUpperCase()}</Text>
            </View>
            <Text style={{ fontSize: 13, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{TARGETED_CRIT_EFFECTS[aimedCritPart].label} (×{TARGETED_CRIT_EFFECTS[aimedCritPart].damageMultiplier} damage)</Text>
            {!aimedCritApplied ? (
              <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, fontStyle: 'italic' }}>
                The ×{TARGETED_CRIT_EFFECTS[aimedCritPart].damageMultiplier} multiplier is included in the damage roll; the injury is applied automatically when you Apply Damage. (Or apply the effect now.)
              </Text>
            ) : null}
            {!aimedCritApplied ? (
              <TouchableOpacity testID="combat-apply-aimed-critical" style={{ paddingVertical: 8, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.destructive, flexDirection: 'row', justifyContent: 'center', gap: 6 }} onPress={applyAimedCritEffect} disabled={!defender}>
                <Feather name="alert-triangle" size={14} color="#fff" />
                <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: '#fff', letterSpacing: 1 }}>APPLY CRITICAL EFFECT NOW</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ gap: 2 }}>
                {aimedCritNotes.length === 0
                  ? <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>• Critical effect applied</Text>
                  : aimedCritNotes.map((n, i) => <Text key={i} style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>• {n}</Text>)}
              </View>
            )}
          </View>
        )}

        {/* ─── Critical-table Hit summary ─── */}
        {primaryIsCrit && !aimedCritPart && (
          <View style={{ backgroundColor: colors.primary + '22', borderRadius: colors.radius, padding: 12, borderWidth: 2, borderColor: colors.primary, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Feather name="zap" size={18} color={colors.primary} />
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>CRITICAL HIT!</Text>
            </View>
            {!critTableEntry ? (
              <TouchableOpacity style={{ paddingVertical: 8, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.primary, flexDirection: 'row', justifyContent: 'center', gap: 6 }} onPress={() => setShowCritModal(true)}>
                <Feather name="list" size={14} color={colors.primaryForeground} />
                <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.primaryForeground, letterSpacing: 1 }}>OPEN CRITICAL HITS TABLE</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.primary }}>[{critTableEntry.roll}] {critTableEntry.title}</Text>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{critTableEntry.description}</Text>
                {critTableEntry.damageMultiplier ? <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>Damage ×{critTableEntry.damageMultiplier} (flows into damage roll)</Text> : null}
                {critEffectNotes.map((n, i) => <Text key={i} style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>• {n}</Text>)}
                <TouchableOpacity style={{ marginTop: 4, paddingVertical: 6, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary }} onPress={() => setShowCritModal(true)}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>VIEW CRITICAL HITS TABLE</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* ─── Critical Failure callout ─── */}
        {isCritFail && (
          <View style={{ backgroundColor: colors.destructive + '22', borderRadius: colors.radius, padding: 12, borderWidth: 2, borderColor: colors.destructive, gap: 6 }}>
            <View style={{ backgroundColor: colors.destructive, borderRadius: colors.radius, paddingVertical: 12, alignItems: 'center' }}>
              <Text style={{ fontSize: 18, fontFamily: 'Inter_700Bold', color: '#fff', letterSpacing: 2 }}>💀 CRITICAL FAILURE</Text>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: '#fff' }}>Missed with 97-100% — roll on the Critical Failure Table</Text>
            </View>
            {!critFailEntry ? (
              <TouchableOpacity style={{ paddingVertical: 8, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.destructive, flexDirection: 'row', justifyContent: 'center', gap: 6 }} onPress={() => setShowCritFailModal(true)}>
                <Feather name="list" size={14} color="#fff" />
                <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: '#fff', letterSpacing: 1 }}>OPEN CRITICAL FAILURE TABLE</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.destructive }}>[{critFailEntry.roll}] {critFailEntry.title}</Text>
                <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.foreground }}>{critFailEntry.description}</Text>
                {critFailNotes.map((n, i) => <Text key={i} style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}>• {n}</Text>)}
                <TouchableOpacity style={{ marginTop: 4, paddingVertical: 6, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive }} onPress={() => setShowCritFailModal(true)}>
                  <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 1 }}>VIEW CRITICAL FAILURE TABLE</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        )}

        {/* ─── Damage ─── */}
        {damageCalculationPanel}

        {shotDamages !== null && (
          <TouchableOpacity
            testID="combat-back-to-top"
            accessibilityRole="button"
            accessibilityLabel="Back to top"
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: colors.radius, backgroundColor: colors.primary }}
            onPress={() => combatScrollRef.current?.scrollTo({ y: 0, animated: true })}
          >
            <Feather name="arrow-up" size={16} color={colors.primaryForeground} />
            <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', letterSpacing: 1, color: colors.primaryForeground }}>BACK TO TOP</Text>
          </TouchableOpacity>
        )}

        </>)}
      </ScrollView>
    </View>
  );
  const combatPanel = renderCombatPanel();
  const aimPopupCombatPanel = renderCombatPanel(true);
  const aimPopupDefenderPicker = showAimPopupDefenderPicker ? (
    <CharacterPickerModal
      inline
      visible
      onClose={() => setShowAimPopupDefenderPicker(false)}
      onSelect={id => {
        setDefenderId(id);
        setSelectedVehicleSystemSelection(null);
        setUseBoardRange(true);
      }}
      onClear={() => {
        setDefenderId(null);
        setSelectedVehicleSystemSelection(null);
        setShowVehicleSystemPicker(false);
      }}
      clearRole="Defender"
      title="SELECT DEFENDER"
      characters={activeCharacters.filter(character => character.id !== attackerId && !character.combatDevice)}
      allWeapons={allWeapons}
      allArmor={allArmor}
      hardcoreRadiationRules={hardcoreRadiationRules}
      mutantGhoulRadiationRules={mutantGhoulRadiationRules}
      ghoulRadiationHealingOption={ghoulRadiationHealingOption}
    />
  ) : null;
  // Keep native picker and confirmation modals outside the visualizer's Modal:
  // React Native Web can nest them under its board portal. The AIM defender
  // picker instead uses a non-Modal overlay rendered by the visualizer popup.
  const areaAttackModalProps = {
    combatants: areaAttackPreset?.targetZones ? activeCharacters.filter(c => c.currentHp > 0 && !c.combatDevice) : initiativeEntries.flatMap(entry => {
      const c = characters.find(character => character.id === entry.characterId);
      return c && c.currentHp > 0 && !c.combatDevice ? [c] : [];
    }).concat(
      areaAttackPreset && defender && defender.currentHp > 0
        && !initiativeEntries.some(entry => entry.characterId === defender.id)
        ? [defender]
        : [],
    ),
    initialAttack: areaAttackPreset ?? undefined,
    initialDefenderId: areaAttackPreset?.sourceDeviceId || areaAttackPreset?.targetZones
      ? undefined
      : areaAttackPreset ? defender?.id : undefined,
    sourceWeaponName: areaAttackPreset?.sourceDeviceId
      ? (() => {
          const source = characters.find(character => character.id === areaAttackPreset.sourceDeviceId);
          return source?.combatDevice
            ? allWeapons.find(candidate => candidate.id === source.combatDevice?.weaponId)?.name
            : weapon?.name;
        })()
      : areaAttackPreset ? weapon?.name : undefined,
    profiles: areaDamageProfiles,
    rangeOverrides: app.areaProfileRangeOverrides,
    onSaveRange: app.setAreaProfileRangeOverride,
    onClose: () => {
      if (areaAttackPreset
        && areaAttackPreset.profileId === explosiveAmmoAreaProfile?.id
        && areaAttackPreset.directHitTargetId
        && explosiveAmmoAutoPopupKeyRef.current) {
        setDismissedExplosiveAmmoPopupKey(explosiveAmmoAutoPopupKeyRef.current);
      }
      setShowAreaAttack(false);
      setAreaAttackPreset(null);
    },
    onApply: handleAreaAttackApply,
    receipt: areaAttackReceipt,
  };
  const ammoPickerWeapon = weapon;
  const ammoPickerOwner = attacker && ammoPickerWeapon
    ? weaponAmmoOwnerFor(ammoPickerWeapon) ?? attacker
    : null;
  const ammoPickerState = ammoPickerOwner && ammoPickerWeapon
    ? ammoPickerOwner.weaponAmmoStates.find(state => state.weaponId === ammoPickerWeapon.id)
    : undefined;
  const ammoPickerLoadedId = ammoPickerState?.ammoTypeId;
  const ammoPickerCompatibleTypes = ammoPickerWeapon?.compatibleAmmo
    ? ammoPickerWeapon.compatibleAmmo.map(id => getAmmoById(id, allAmmo)).filter((ammo): ammo is AmmoType => !!ammo)
    : [];
  const ammoPickerSelectableTypes = automaticInventoryTrackingEnabled && ammoPickerOwner
    ? ammoPickerCompatibleTypes.filter(ammo => ammo.id === ammoPickerLoadedId
      || getInventoryItemQuantity(ammoPickerOwner.inventoryItems, 'ammo', ammo.id) > 0)
    : ammoPickerCompatibleTypes;

  const renderAddCombatantPicker = (visible: boolean) => (
    <CharacterPickerModal visible={visible} onClose={() => setShowAddCombatantPicker(false)} onSelect={(id) => {
      const c = characters.find(ch => ch.id === id);
      if (!c) return;
      if (c.vehicle) {
        const driverEntry = c.vehicleCrew?.pilotCharacterId
          ? initiativeEntries.find(entry => entry.characterId === c.vehicleCrew?.pilotCharacterId && entry.turnKind !== 'vehicle')
          : undefined;
        addInitiativeEntry(createVehicleInitiativeEntry(c, driverEntry, `init-${c.id}-${genId()}`));
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return;
      }
      // Snapshot resolved permanent armor AC; temp AC remains its own entry field.
      const sheet = resolveCombatSheet(
        c, allArmor, false, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, customTools,
      );
      addInitiativeEntry({
        id: `init-${c.id}-${genId()}`,
        characterId: c.id,
        name: c.name,
        initiative: sheet.sequence + Math.floor(Math.random() * 10) + 1,
        sequence: sheet.sequence,
        maxHp: c.maxHp,
        currentHp: c.currentHp,
        maxAP: sheet.maxAP,
        currentAP: sheet.maxAP,
        armorClass: sheet.armorClass,
        tempAC: 0,
        position: c.position,
        isActive: false,
        hasActed: false,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }} title="ADD COMBATANT" characters={activeCharacters.filter(c => !c.combatDevice && !initiativeEntries.some(e => e.characterId === c.id))} allWeapons={allWeapons} allArmor={allArmor} hardcoreRadiationRules={hardcoreRadiationRules} mutantGhoulRadiationRules={mutantGhoulRadiationRules} ghoulRadiationHealingOption={ghoulRadiationHealingOption} />
  );

  const combatModals = (
    <>
      <Modal visible={showVehicleSystemPicker && !!defender?.vehicle} transparent animationType="slide" onRequestClose={() => setShowVehicleSystemPicker(false)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.78)' }}>
          <View style={{ maxHeight: '72%', backgroundColor: colors.card, borderTopLeftRadius: 15, borderTopRightRadius: 15, borderWidth: 1, borderColor: colors.border }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 15, borderBottomWidth: 1, borderColor: colors.border }}>
              <Text testID="combat-vehicle-system-picker-title" style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 1.3 }}>TARGET VEHICLE SYSTEM</Text>
              <TouchableOpacity onPress={() => setShowVehicleSystemPicker(false)} accessibilityLabel="Close vehicle system picker"><Feather name="x" size={20} color={colors.mutedForeground} /></TouchableOpacity>
            </View>
            <FlatList
              data={defenderVehiclePerformance?.systems ?? []}
              keyExtractor={system => system.id}
              contentContainerStyle={{ padding: 12, gap: 7, paddingBottom: insets.bottom + 14 }}
              renderItem={({ item: system }) => (
                <TouchableOpacity
                  accessibilityRole="button"
                  testID={`combat-vehicle-system-option-${system.id}`}
                  accessibilityLabel={`Target ${system.name}, ${system.currentHp} of ${system.maxHp} HP`}
                  onPress={() => {
                    if (defender) setSelectedVehicleSystemSelection({ defenderId: defender.id, systemId: system.id });
                    setShowVehicleSystemPicker(false);
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: system.id === selectedVehicleSystem?.id ? colors.primary : colors.border, backgroundColor: system.id === selectedVehicleSystem?.id ? colors.primary + '18' : colors.secondary }}
                >
                  <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 12 }}>{system.name}</Text>
                  <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_600SemiBold', fontSize: 11 }}>{system.currentHp}/{system.maxHp} HP</Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </View>
      </Modal>
      <CharacterPickerModal visible={showAttackerPicker} onClose={() => setShowAttackerPicker(false)} onSelect={id => { setAttackerId(id); setPilotRollResult(null); }} onClear={() => { setAttackerId(null); setPilotRollResult(null); }} clearRole="Attacker" title="SELECT ATTACKER" characters={activeCharacters.filter(c => c.id !== defenderId)} allWeapons={allWeapons} allArmor={allArmor} hardcoreRadiationRules={hardcoreRadiationRules} mutantGhoulRadiationRules={mutantGhoulRadiationRules} ghoulRadiationHealingOption={ghoulRadiationHealingOption} />
      <CharacterPickerModal
        visible={showDefenderPicker}
        onClose={() => setShowDefenderPicker(false)}
        onSelect={id => {
          setDefenderId(id);
          setSelectedVehicleSystemSelection(null);
        }}
        onClear={() => { setDefenderId(null); setSelectedVehicleSystemSelection(null); setShowVehicleSystemPicker(false); }}
        clearRole="Defender"
        title="SELECT DEFENDER"
        characters={activeCharacters.filter(c => c.id !== attackerId && !c.combatDevice)}
        allWeapons={allWeapons}
        allArmor={allArmor}
        hardcoreRadiationRules={hardcoreRadiationRules}
        mutantGhoulRadiationRules={mutantGhoulRadiationRules}
        ghoulRadiationHealingOption={ghoulRadiationHealingOption}
      />
      {showCombatSkill ? (
        <CombatSkillModal
          visible
          actor={completionHealAction ? completionHealActor : attacker}
          target={completionHealAction ? completionHealTarget : defender}
          effectiveSkills={completionHealAction ? completionHealSkillValues : combatSkillValues}
          customTools={customTools}
          currentRound={currentRound}
          canStart={combatActive}
          completionAction={completionHealAction}
          onClose={() => { setShowCombatSkill(false); setCompletionHealActionId(null); }}
          onResolve={handleCombatSkillResolution}
          onUseAutomaticSuccessTool={useCustomToolForAutomaticSuccess}
        />
      ) : null}
      <AreaAttackModal
        visible={showAreaAttack && !showBoard}
        {...areaAttackModalProps}
      />
      {renderAddCombatantPicker(showAddCombatantPicker && !showBoard)}
      <LightPickerModal visible={showLightPicker && !mapLightingApplies} value={lightPenalty} onChange={setLightPenalty} onClose={() => setShowLightPicker(false)} />
      <Modal
        visible={showGlowingAuraModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowGlowingAuraModal(false)}
      >
        <View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0,0,0,0.82)' }}>
          <View style={{ maxHeight: '80%', backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.primary, padding: 18, gap: 12 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 15 }}>GLOWING ONE — RADIATION AURA</Text>
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 11 }}>
              Apply one hour of the 10 rads/hour aura. Choose affected combatants; each target’s resistance from race, perks, and worn armor reduces the exposure.
            </Text>
            <ScrollView style={{ maxHeight: 300 }}>
              {activeCharacters.filter(character => character.id !== attacker?.id).map(character => {
                const selected = glowingAuraTargetIds.includes(character.id);
                return (
                  <TouchableOpacity
                    key={character.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    onPress={() => setGlowingAuraTargetIds(ids => selected
                      ? ids.filter(id => id !== character.id)
                      : [...ids, character.id])}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.border }}
                  >
                    <Text style={{ color: selected ? colors.primary : colors.mutedForeground, fontFamily: 'Inter_700Bold', fontSize: 14 }}>{selected ? '☑' : '□'}</Text>
                    <Text style={{ color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{character.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => {
                  for (const characterId of glowingAuraTargetIds) {
                    const target = activeCharacters.find(character => character.id === characterId);
                    if (!target) continue;
                    const targetSheet = resolveCombatSheet(
                      target, allArmor, false, hardcoreRadiationRules, mutantGhoulRadiationRules, ghoulRadiationHealingOption, customTools,
                    );
                    const resistance = Math.max(0, Math.min(100, targetSheet.radiationResistance ?? 0));
                    adjustRadiation(target.id, Math.max(0, Math.round(10 * (1 - resistance / 100))));
                  }
                  setShowGlowingAuraModal(false);
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                }}
                style={{ flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 7, backgroundColor: colors.primary }}
              >
                <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>APPLY EXPOSURE</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setShowGlowingAuraModal(false)} style={{ alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14, borderRadius: 7, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>CANCEL</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        visible={divineFavorRoll !== null}
        transparent
        animationType="fade"
        onRequestClose={() => resolveDivineFavorChoice(false)}
      >
        <View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: 'rgba(0,0,0,0.82)' }}>
          <View style={{ backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.primary, padding: 18, gap: 12 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold', fontSize: 15 }}>DIVINE FAVOR</Text>
            <Text style={{ color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              {attacker?.name ?? 'This character'} failed the attack roll ({divineFavorRoll?.roll}). Use Divine Favor to reroll it? This does not spend AP or ammunition again.
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TouchableOpacity accessibilityRole="button" onPress={() => resolveDivineFavorChoice(true)} style={{ flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 7, backgroundColor: colors.primary }}>
                <Text style={{ color: colors.primaryForeground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>REROLL</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" onPress={() => resolveDivineFavorChoice(false)} style={{ flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 7, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.secondary }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Inter_700Bold', fontSize: 11 }}>KEEP ROLL</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      <CriticalHitModal
        visible={showCritModal && !showBoard}
        onClose={() => setShowCritModal(false)}
        rolledEntry={critTableEntry}
        onRoll={rollCritTable}
        onSelect={(entry) => applyCritEntry(entry, true)}
        betterCriticals={hasBetterCriticals}
        vehicleTarget={!!defender?.vehicle}
      />
      <CriticalFailureModal
        visible={showCritFailModal && !showBoard}
        onClose={() => setShowCritFailModal(false)}
        rolledEntry={critFailEntry}
        appliedNotes={critFailNotes}
        onRoll={rollCritFailTable}
        onSelect={(entry) => applyCritFailEntry(entry, true)}
      />
      <OptionPickerModal
        visible={showPilotTerrainPicker && !!pilotTerrainVehicle}
        title="PILOT CHECK TERRAIN"
        subtitle="Select the current terrain to apply its modifier to this check."
        options={pilotTerrainVehicle ? PILOT_TERRAINS.map((terrain, index) => {
          const terrainModifier = vehiclePilotTerrainModifier(pilotTerrainVehicle, terrain);
          const antigravNegatesTerrainPenalty = vehicleUpgradeEffects(pilotTerrainVehicle).antigravPlates
            && terrain.domain === 'ground'
            && !terrain.rockiestGround
            && terrain.modifier < 0;
          const modifierText = `${terrain.modifier > 0 ? '+' : ''}${terrain.modifier}%`;
          return {
            key: String(index),
            label: translateText(terrain.label),
            sublabel: antigravNegatesTerrainPenalty
              ? `${modifierText} terrain · ignored by Antigrav Plates`
              : `${modifierText} terrain · vehicle adjustment ${terrainModifier - terrain.modifier >= 0 ? '+' : ''}${terrainModifier - terrain.modifier}%`,
            section: terrain.domain.toUpperCase(),
          };
        }) : []}
        onSelect={key => {
          const terrain = PILOT_TERRAINS[Number(key)];
          const vehicle = attacker?.vehicle;
          const vehicleCharacterId = attacker?.id;
          if (!terrain || !vehicle || !vehicleCharacterId) return;
          const modifier = vehiclePilotTerrainModifier(vehicle, terrain);
          const chance = Math.max(0, Math.min(100, (pilotSkills?.pilot ?? 0) + modifier));
          const roll = Math.floor(Math.random() * 100) + 1;
          setPilotRollResult(`${translateText(terrain.label)} · ${roll} vs ${chance}% — ${roll <= chance ? 'SUCCESS' : 'FAILURE'}`);
          if (roll > chance && vehicleRequiresImmediatePilotCheck(vehicle)) {
            const currentSpeed = app.tacticalBoard.tokens.find(token => token.characterId === vehicleCharacterId)?.speedKph ?? null;
            app.queueVehiclePilotCrash(vehicleCharacterId, currentSpeed);
          }
          setShowPilotTerrainPicker(false);
          Haptics.notificationAsync(roll <= chance
            ? Haptics.NotificationFeedbackType.Success
            : Haptics.NotificationFeedbackType.Error);
        }}
        onClose={() => setShowPilotTerrainPicker(false)}
      />
      {/* ─── Chem picker (TAKE CHEMS — AP charged on selection) ─── */}
      <OptionPickerModal
        visible={showChemPicker}
        title="TAKE CHEMS"
        subtitle={`${CHEM_AP_COST} AP — applied to ${attacker?.name ?? 'attacker'} on selection`}
        options={[...CHEMS.filter(chem => !automaticInventoryTrackingEnabled
          || getInventoryItemQuantity(attacker?.inventoryItems, 'consumable', chem.id) > 0).map(chem => {
          const s = chem.stages[0];
          const bits: string[] = [];
          if (s) {
            for (const [k, v] of Object.entries(s.statMods ?? {})) if (v) bits.push(`${(v as number) > 0 ? '+' : ''}${v} ${k.slice(0, 3).toUpperCase()}`);
            if (s.hpHeal) bits.push(`heal ${s.hpHeal} HP`);
            if (s.hpDamage) bits.push(`${s.hpDamage} dmg`);
            if (s.acMod) bits.push(`${s.acMod > 0 ? '+' : ''}${s.acMod} AC`);
            if (s.apMod) bits.push(`${s.apMod > 0 ? '+' : ''}${s.apMod} AP`);
            if (s.drMod) bits.push(`${s.drMod > 0 ? '+' : ''}${s.drMod}% DR`);
            if (s.radResistMod) bits.push(`${s.radResistMod > 0 ? '+' : ''}${s.radResistMod}% rad resist`);
          }
          return {
            key: chem.id,
            label: chem.name,
            sublabel: bits.length ? bits.join(' · ') : (s?.durationText ?? chem.description.slice(0, 80)),
            note: chem.isMultiStage ? 'Multi-stage — progress later stages from the Effects tab' : undefined,
          };
        }), ...ALCOHOL_CONSUMABLES.filter(alcohol => !automaticInventoryTrackingEnabled
          || getInventoryItemQuantity(attacker?.inventoryItems, 'consumable', alcohol.id) > 0).map(alcohol => ({
          key: alcohol.id,
          label: alcohol.name,
          sublabel: alcohol.description,
          section: 'ALCOHOL',
          note: 'Activates Drunk only; no universal duration or stat effects.',
        }))]}
        onSelect={(id) => id === 'alcohol' ? handleTakeAlcohol() : handleTakeChem(id)}
        onClose={() => setShowChemPicker(false)}
      />
      <OptionPickerModal
        visible={showInventoryItemPicker}
        title="GRAB / USE ITEM"
        subtitle="Consumes one consumable; reusable tools are kept."
        options={inventoryUseOptions}
        onSelect={handleUseCarriedItem}
        onClose={() => setShowInventoryItemPicker(false)}
      />
      {/* ─── Special Unarmed Attacks (manual pp. 18–19) ─── */}
      <OptionPickerModal
        visible={showSpecialUnarmedPicker}
        title="SPECIAL UNARMED ATTACK"
        subtitle="Unavailable techniques remain tappable to explain their requirements"
        options={[
          {
            key: 'standard',
            label: 'Standard Attack',
            sublabel: 'Use the weapon’s normal attack, including targeted attacks where supported',
            section: 'ATTACK TYPE',
          },
          ...SPECIAL_UNARMED_ATTACKS.map(technique => {
            const eligibility = attacker
              ? evaluateEligibility(
                  technique,
                  attacker.level,
                  attackerEffSpecial ?? attacker.special,
                  attacker.skills,
                  attacker.taggedSkills ?? [],
                )
              : null;
            const missing = eligibility?.checks
              .filter(check => !check.met)
              .map(check => `${check.label} ${check.current}/${check.required}`)
              .join(' · ');
            return {
              key: technique.id,
              label: technique.name,
              sublabel: `${formatSpecialUnarmedEffects(technique)} · Requires ${formatSpecialUnarmedRequirements(technique)}`,
              section: SPECIAL_UNARMED_GROUP_LABELS[technique.group],
              muted: eligibility?.eligible === false,
              note: missing ? `Missing: ${missing}` : undefined,
            };
          }),
        ]}
        onSelect={(id) => {
          if (id === 'standard') {
            setSpecialUnarmedAttackId(null);
            setShowSpecialUnarmedPicker(false);
            return;
          }
          const technique = getSpecialUnarmedAttack(id);
          if (!technique || !attacker) return;
          const eligibility = evaluateEligibility(
            technique,
            attacker.level,
            attackerEffSpecial ?? attacker.special,
            attacker.skills,
            attacker.taggedSkills ?? [],
          );
          if (!eligibility.eligible) {
            const missing = eligibility.checks
              .filter(check => !check.met)
              .map(check => `${check.label}: ${check.current} / ${check.required}`)
              .join('\n');
            notify(`${technique.name} — Requirements Not Met`, missing);
            return;
          }
          setSpecialUnarmedAttackId(technique.id);
          setIsBurst(false);
          setDoubleShotActive(false);
          setTargetedIdx(0);
          setShowSpecialUnarmedPicker(false);
        }}
        onClose={() => setShowSpecialUnarmedPicker(false)}
      />
      {/* ─── Weapon switch picker (inventory) ─── */}
      <OptionPickerModal
        visible={showWeaponPicker}
        title={weaponPickerFree ? 'SET WEAPON (FREE)' : 'SWITCH WEAPON / AMMO'}
        subtitle={weaponPickerFree
          ? 'GM override — no AP spent'
          : `Cost ${equipmentSwitchCost} AP — choose one weapon or ammo change`}
        centerText
        tabs={[
          { key: 'weapon', label: tr('WEAPONS') },
          { key: 'ammo', label: tr('AMMO') },
        ]}
        activeTab={weaponPickerTab}
        onTabChange={tab => setWeaponPickerTab(tab === 'ammo' ? 'ammo' : 'weapon')}
        options={weaponPickerTab === 'weapon' ? [
          ...WEAPON_CATEGORY_ORDER.flatMap(category =>
            attackerInventory
              .filter(w => w.category === category)
              .map(w => ({
                key: w.id,
                label: `${w.name}${w.id === attacker?.equippedWeaponId ? '  (equipped)' : ''}`,
                sublabel: `${w.damageDieCount}d${w.damageDie}${w.damageBonus ? `+${w.damageBonus}` : ''} ${DAMAGE_TYPE_LABELS[w.damageType]} · ${getWeaponHands(w)}H${w.magazineSize > 0 ? ` · mag ${w.magazineSize}` : ''}`,
                disabled: w.id === attacker?.equippedWeaponId,
                section: WEAPON_CATEGORY_LABELS[category].toUpperCase(),
              })),
          ),
          ...(selectedGunnerSeat ? vehicleWeapons.map((mounted, index) => ({
            key: mounted.id,
            label: mounted.name,
            sublabel: `Gunner mount ${index + 1}${mounted.magazineSize > 0 ? ` · mag ${mounted.magazineSize}` : ''}`,
            section: 'GUNNER SEAT WEAPONS',
          })) : []),
        ] : ammoPickerSelectableTypes.map(ammo => ({
          key: ammo.id,
          label: `${ammo.name}${ammo.id === ammoPickerLoadedId ? '  (loaded)' : ''}`,
          sublabel: describeAmmoMods(ammo),
          disabled: ammo.id === ammoPickerLoadedId,
        }))}
        onSelect={id => {
          if (weaponPickerTab === 'ammo') {
            handleSetAmmo(id, weaponPickerFree ? undefined : equipmentSwitchCost);
            return;
          }
          if (selectedGunnerSeat && vehicleWeapons.some(mounted => mounted.id === id)) {
            const switchCost = equipWeaponApCost(attackActor ?? attacker);
            if (!weaponPickerFree && (!attackActor || !spendAP(attackActor.id, switchCost))) {
              notify('Not Enough AP', `Switching weapons needs ${switchCost} AP.`);
              return;
            }
            selectAttackWeapon(id);
            if (!weaponPickerFree) setShowWeaponPicker(false);
            return;
          }
          handleEquipWeapon(id, weaponPickerFree);
        }}
        onClose={() => setShowWeaponPicker(false)}
      />
      {/* ─── Hand chooser: both hands hold 1H weapons — which gets replaced? ─── */}
      <OptionPickerModal
        visible={!!pendingHandChoice}
        title="REPLACE WHICH WEAPON?"
        subtitle={pendingHandChoice
          ? `Equipping ${allWeapons.find(w => w.id === pendingHandChoice.weaponId)?.name ?? 'weapon'}${pendingHandChoice.free ? ' (free)' : ` — ${equipWeaponApCost(attacker)} AP`}`
          : undefined}
        options={[
          { key: 'left', label: `Left hand — ${leftWeapon?.name ?? 'empty'}`, sublabel: 'Replace the left-hand weapon' },
          { key: 'right', label: `Right hand — ${rightWeapon?.name ?? 'empty'}`, sublabel: 'Replace the right-hand weapon' },
        ]}
        onSelect={(hand) => { if (pendingHandChoice) equipWithHand(pendingHandChoice.weaponId, pendingHandChoice.free, hand as 'left' | 'right'); }}
        onClose={() => setPendingHandChoice(null)}
      />
      {/* ─── Reload chooser (dual-wielded guns) ─── */}
      <OptionPickerModal
        visible={showReloadPicker}
        title="RELOAD WHICH GUN?"
        subtitle="AP is charged for the selected gun only"
        options={reloadableHeldWeapons.map(w => {
          const fx = computeModEffects(w);
          const customFx = computeCustomWeaponModEffects(w.mods, customWeaponMods, w);
          const mag = Math.round(w.magazineSize * (fx.magazineMult ?? 1) * customFx.magazineMult);
          const cur = attacker?.weaponAmmoStates.find(a => a.weaponId === w.id)?.currentAmmo ?? mag;
          const ammoType = resolveEquippedAmmoType(w, attacker?.weaponAmmoStates.find(a => a.weaponId === w.id)?.ammoTypeId, allAmmo);
          const reserve = ammoType ? getInventoryItemQuantity(attacker?.inventoryItems, 'ammo', ammoType.id) : 0;
          return {
            key: w.id,
            label: `${w.name}  [${cur}/${mag}]${automaticInventoryTrackingEnabled ? ` · RES ${reserve}` : ''}`,
            sublabel: `${Math.min(fx.reloadApOverride ?? AP_COSTS.RELOAD, customFx.reloadApOverride ?? AP_COSTS.RELOAD)} AP`,
            disabled: cur >= mag || (automaticInventoryTrackingEnabled && reserve <= 0),
          };
        })}
        onSelect={(id) => { const w = reloadableHeldWeapons.find(x => x.id === id); if (w) handleReloadWeapon(w); }}
        onClose={() => setShowReloadPicker(false)}
      />
      <OptionPickerModal
        visible={showLayDevicePicker}
        title="SELECT MINE OR TRAP"
        subtitle={`GM rolls Traps (${attackerSheet?.effectiveSkills.traps ?? 0}%). Placement costs ${AP_COSTS.LAYING_MINE} AP on success or failure.`}
        options={allWeapons.filter(candidate => candidate.category === 'minesTraps').map(candidate => ({
          key: candidate.id,
          label: candidate.name,
          sublabel: candidate.damageDieCount > 0 ? `${candidate.damageDieCount}d${candidate.damageDie}+${candidate.damageBonus} · ${candidate.damageType}` : candidate.areaAttackProfileId ? 'Uses its trap profile' : 'GM-adjudicated effects',
        }))}
        onSelect={id => {
          const selected = allWeapons.find(candidate => candidate.id === id);
          setShowLayDevicePicker(false);
          if (selected) setPendingLayDevice(selected);
        }}
        onClose={() => setShowLayDevicePicker(false)}
      />
      {pendingLayDevice ? (
        <MineTrapPlacementModal
          visible
          deviceName={pendingLayDevice.name}
          effectiveTraps={attackerSheet?.effectiveSkills.traps ?? 0}
          apCost={AP_COSTS.LAYING_MINE}
          gmPlacement={pendingLayDeviceIsGmPlacement}
          onOutcome={resolveLayDeviceAttempt}
          onClose={() => {
            setPendingLayDevice(null);
            setPendingLayPlacementCell(null);
            setPendingLayDeviceIsGmPlacement(false);
          }}
        />
      ) : null}
    </>
  );
  const combatHudWeapons: CombatHudWeaponSlot[] = (() => {
    const equippedSlots: { slotWeapon: Weapon; hand: string; isMounted?: boolean }[] = attacker?.vehicle || selectedMountedWeapon
      ? mountedWeaponChoices.map(({ mount, weapon: slotWeapon }, index) => ({
          slotWeapon,
          hand: mount.name.trim() || tr('Mount {0}', index + 1),
          isMounted: true,
        }))
      : bothHandsSameWeapon
        ? [{ slotWeapon: leftWeapon!, hand: tr('Both hands') }]
      : dualWielding
        ? [
            { slotWeapon: leftWeapon!, hand: tr('Left hand') },
            { slotWeapon: rightWeapon!, hand: tr('Right hand') },
          ]
        : leftWeapon
          ? [{ slotWeapon: leftWeapon, hand: getWeaponHands(leftWeapon) === 2 ? tr('Both hands') : tr('Left hand') }]
          : rightWeapon
            ? [{ slotWeapon: rightWeapon, hand: getWeaponHands(rightWeapon) === 2 ? tr('Both hands') : tr('Right hand') }]
            : activeWeapon
              ? [{ slotWeapon: activeWeapon, hand: getWeaponHands(activeWeapon) === 2 ? tr('Both hands') : tr('Weapon') }]
              : [];

    return equippedSlots.map(({ slotWeapon, hand, isMounted }) => {
      const modes = getWeaponAttackModes(slotWeapon);
      const isSelectedAttackWeapon = slotWeapon.id === weapon?.id;
      const modEffects = computeModEffects(slotWeapon);
      const customEffects = computeCustomWeaponModEffects(slotWeapon.mods, customWeaponMods, slotWeapon);
      const magazineSize = slotWeapon.magazineSize > 0
        ? Math.round(slotWeapon.magazineSize * (modEffects.magazineMult ?? 1) * customEffects.magazineMult)
        : 0;
      const ammoOwner = weaponAmmoOwnerFor(slotWeapon);
      const ammoState = ammoOwner?.weaponAmmoStates?.find(state => state.weaponId === slotWeapon.id);
      const currentAmmo = magazineSize > 0 ? (ammoState?.currentAmmo ?? magazineSize) : undefined;
      const ammoType = resolveEquippedAmmoType(slotWeapon, ammoState?.ammoTypeId, allAmmo);
      const reserveAmmo = ammoType
        ? getInventoryItemQuantity(ammoOwner?.inventoryItems, 'ammo', ammoType.id)
        : 0;
      const reloadApCost = Math.min(
        modEffects.reloadApOverride ?? AP_COSTS.RELOAD,
        customEffects.reloadApOverride ?? AP_COSTS.RELOAD,
      );
      const profileSingle = slotWeapon.apSingle ?? AP_COSTS.ATTACK_SINGLE;
      const profileAimed = targetedShotApCost(
        profileSingle,
        slotWeapon.apTargeted ?? AP_COSTS.ATTACK_AIMED,
        !vehicleTargeting,
      );
      const profileBurst = slotWeapon.apBurst ?? AP_COSTS.ATTACK_BURST;
      const profileDouble = AP_COSTS.ATTACK_DOUBLE_SHOT;
      const cost = (profile: number, mode: 'single' | 'aimed' | 'burst' | 'double') => {
        const base = isSelectedAttackWeapon
          ? mode === 'single' ? wSingle
            : mode === 'aimed' ? (vehicleTargeting
                ? wTargeted ?? profile
                : targetedShotApCost(wSingle, wTargeted ?? profile, true))
              : mode === 'burst' ? wBurst ?? profile
                : profileDouble
          : profile;
        const burstDiscount = mode === 'burst' && isSelectedAttackWeapon ? perkBonuses.burstApDiscount : 0;
        return calculateAttackApCost({
          baseCost: base,
          traitDelta: isSelectedAttackWeapon ? traitAPDelta : 0,
          perkDiscount: isSelectedAttackWeapon ? perkBonuses.apDiscount : 0,
          weaponModDiscount: isSelectedAttackWeapon ? customModEffects.apDiscount : 0,
          burstDiscount,
          isBurst: mode === 'burst',
        });
      };
      return {
        id: slotWeapon.id,
        hand,
        name: compactWeaponCombatLabel(slotWeapon, 14),
        isMounted: !!isMounted,
        areaProfileId: getWeaponAreaAttack(slotWeapon)?.profileId,
        currentAmmo,
        magazineSize,
        reloadApCost,
        canReload: magazineSize > 0
          && (currentAmmo ?? magazineSize) < magazineSize
          && (!automaticInventoryTrackingEnabled || reserveAmmo > 0),
        modes: [
          ...(modes.single ? [{ key: 'S' as const, name: 'Single' as const, ap: cost(profileSingle, 'single') }] : []),
          ...(modes.targeted && !(isSelectedAttackWeapon && fastShotApplies)
            ? [{ key: 'A' as const, name: 'Targeted' as const, ap: cost(profileAimed, 'aimed') }]
            : []),
          ...(modes.burst ? [{ key: 'B' as const, name: 'Burst' as const, ap: cost(profileBurst, 'burst') }] : []),
          ...(slotWeapon.isDoubleShot ? [{ key: 'D' as const, name: 'Double' as const, ap: cost(profileDouble, 'double') }] : []),
        ],
      };
    });
  })();
  const getCombatHudControlsForCharacter = (characterId: string) => {
    const character = characters.find(candidate => candidate.id === characterId);
    if (!character || character.vehicle || character.combatDevice) {
      return { weaponSlots: [] as CombatHudWeaponSlot[], selectedWeaponId: null };
    }
    if (character.id === attacker?.id) {
      return {
        weaponSlots: combatHudWeapons,
        selectedWeaponId: weapon?.id ?? activeWeapon?.id ?? null,
      };
    }

    const gunnerVehicle = characters.find(candidate => candidate.vehicle
      && candidate.vehicleCrew?.gunnerCharacterId === character.id);
    const mountedChoices = gunnerVehicle?.vehicle
      ? resolveMountedVehicleWeaponChoices(
        gunnerVehicle.vehicle,
        [...allWeapons, ...BUILT_IN_VEHICLE_WEAPONS],
        gunnerVehicle.vehicleCrew?.gunnerWeaponSlotIds,
      )
      : [];
    const mountedWeapons = mountedChoices.map(choice => choice.weapon);
    const left = character.leftHandWeaponId
      ? allWeapons.find(candidate => candidate.id === character.leftHandWeaponId) ?? null
      : null;
    const rightId = character.rightHandWeaponId ?? (character.leftHandWeaponId ? undefined : character.equippedWeaponId);
    const right = rightId ? allWeapons.find(candidate => candidate.id === rightId) ?? null : null;
    const carriedActive = character.equippedWeaponId
      ? allWeapons.find(candidate => candidate.id === character.equippedWeaponId) ?? null
      : allWeapons.find(candidate => candidate.id === 'unarmed') ?? null;
    const carriedSlots = left && right && left.id === right.id
      ? [{ slotWeapon: left, hand: tr('Both hands') }]
      : left && right
        ? [{ slotWeapon: left, hand: tr('Left hand') }, { slotWeapon: right, hand: tr('Right hand') }]
        : left
          ? [{ slotWeapon: left, hand: getWeaponHands(left) === 2 ? tr('Both hands') : tr('Left hand') }]
          : right
            ? [{ slotWeapon: right, hand: getWeaponHands(right) === 2 ? tr('Both hands') : tr('Right hand') }]
            : carriedActive
              ? [{ slotWeapon: carriedActive, hand: getWeaponHands(carriedActive) === 2 ? tr('Both hands') : tr('Weapon') }]
              : [];
    const equippedSlots: { slotWeapon: Weapon; hand: string; isMounted?: boolean }[] = [
      ...mountedChoices.map(({ mount, weapon: slotWeapon }, index) => ({
        slotWeapon,
        hand: mount.name.trim() || tr('Mount {0}', index + 1),
        isMounted: true,
      })),
      ...carriedSlots.map(slot => ({ ...slot, isMounted: false })),
    ];
    const defaultWeaponId = mountedWeapons[0]?.id ?? carriedActive?.id ?? null;
    const savedSelection = previewAttackWeaponIds[character.id];
    const selectedWeaponId = equippedSlots.some(slot => slot.slotWeapon.id === savedSelection)
      ? savedSelection!
      : defaultWeaponId;
    const fastShot = !!computeTraitEffects(character).cannotTargetedShot;
    const weaponSlots = equippedSlots.map(({ slotWeapon, hand, isMounted }) => {
      const modes = getWeaponAttackModes(slotWeapon);
      const modEffects = computeModEffects(slotWeapon);
      const customEffects = computeCustomWeaponModEffects(slotWeapon.mods, customWeaponMods, slotWeapon);
      const magazineSize = slotWeapon.magazineSize > 0
        ? Math.round(slotWeapon.magazineSize * (modEffects.magazineMult ?? 1) * customEffects.magazineMult)
        : 0;
      const ammoOwner = weaponAmmoOwnerForCharacter(character, slotWeapon);
      const ammoState = ammoOwner.weaponAmmoStates?.find(state => state.weaponId === slotWeapon.id);
      const currentAmmo = magazineSize > 0 ? ammoState?.currentAmmo ?? magazineSize : undefined;
      const ammoType = resolveEquippedAmmoType(slotWeapon, ammoState?.ammoTypeId, allAmmo);
      const reserve = ammoType ? getInventoryItemQuantity(ammoOwner.inventoryItems, 'ammo', ammoType.id) : 0;
      const reloadApCost = Math.min(
        modEffects.reloadApOverride ?? AP_COSTS.RELOAD,
        customEffects.reloadApOverride ?? AP_COSTS.RELOAD,
      );
      const apCost = (value: number) => Math.max(1, value - customEffects.apDiscount);
      return {
        id: slotWeapon.id,
        hand,
        name: compactWeaponCombatLabel(slotWeapon, 14),
        isMounted: !!isMounted,
        currentAmmo,
        magazineSize,
        reloadApCost,
        canReload: magazineSize > 0 && (currentAmmo ?? magazineSize) < magazineSize
          && (!automaticInventoryTrackingEnabled || reserve > 0),
        modes: [
          ...(modes.single ? [{ key: 'S' as const, name: 'Single' as const, ap: apCost(slotWeapon.apSingle ?? AP_COSTS.ATTACK_SINGLE) }] : []),
          ...(modes.targeted && !fastShot ? [{
            key: 'A' as const,
            name: 'Targeted' as const,
            ap: apCost(targetedShotApCost(
              slotWeapon.apSingle ?? AP_COSTS.ATTACK_SINGLE,
              slotWeapon.apTargeted ?? AP_COSTS.ATTACK_AIMED,
              !vehicleTargeting,
            )),
          }] : []),
          ...(modes.burst ? [{ key: 'B' as const, name: 'Burst' as const, ap: apCost(slotWeapon.apBurst ?? AP_COSTS.ATTACK_BURST) }] : []),
          ...(slotWeapon.isDoubleShot ? [{ key: 'D' as const, name: 'Double' as const, ap: apCost(AP_COSTS.ATTACK_DOUBLE_SHOT) }] : []),
        ],
      };
    });
    return { weaponSlots, selectedWeaponId };
  };
  const combatHudFireMode: CombatHudWeaponSlot['modes'][number]['key'] = isBurst
    ? 'B'
    : doubleShotActive
      ? 'D'
      : isAimed && !vehicleTargeting
        ? 'A'
        : 'S';
  const vehicleCrashEvent = pendingVehicleTreadCrashes.find(event => !event.dismissed) ?? null;
  const vehicleCrashResolutionProps = {
    event: vehicleCrashEvent,
    exitMode: app.vehicleCrashExitMode,
    characters,
    weapons: allWeapons,
    armor: allArmor,
    supplyNames: Object.fromEntries(
      [...allAmmo, ...customTools, ...customConsumables].map(item => [item.id, item.name]),
    ),
    applyDamage,
    updateCharacter,
    addInjury,
    setKnockedOut,
    updateTacticalBoard: app.updateTacticalBoard,
    onComplete: completePendingVehicleCrash,
    onDismiss: dismissPendingVehicleTreadCrash,
    updateResolution: updatePendingVehicleTreadCrash,
  };
  const closeCombatVisualizer = () => {
    setShowBoard(false);
    setUseBoardRange(false);
    setShowAimPopupDefenderPicker(false);
    setShowVehicleSystemPicker(false);
    setShowCombatSkill(false);
    setCompletionHealActionId(null);
    setShowChemPicker(false);
    setShowInventoryItemPicker(false);
    setShowWeaponPicker(false);
    setPendingHandChoice(null);
    setShowReloadPicker(false);
    setShowLayDevicePicker(false);
    setPendingLayDevice(null);
    setPendingLayPlacementCell(null);
    setPendingTrapBoardPlacement(null);
    setShotAnimations([]);
    setRangedMotionAnimations([]);
    setMeleeAnimations([]);
    if (shotAnimationTimer.current) {
      clearTimeout(shotAnimationTimer.current);
      shotAnimationTimer.current = null;
    }
    if (meleeAnimationTimer.current) {
      clearTimeout(meleeAnimationTimer.current);
      meleeAnimationTimer.current = null;
    }
  };
  const hasBackLayer = showBoard
    || showRoundTracker
    || showInitSetup
    || showAreaAttack
    || showVehicleSystemPicker
    || showPilotTerrainPicker
    || showLightPicker
    || showCritModal
    || showCritFailModal
    || showGlowingAuraModal
    || divineFavorRoll !== null
    || showAttackerPicker
    || showDefenderPicker
    || showAimPopupDefenderPicker
    || showAddCombatantPicker
    || showApActions
    || showLayDevicePicker
    || showChemPicker
    || showInventoryItemPicker
    || showWeaponPicker
    || showSpecialUnarmedPicker
    || showCombatSkill
    || showReloadPicker
    || pendingHandChoice !== null
    || vehicleCrashEvent !== null;
  const dismissTopmostBackLayer = () => {
    // A visualizer critical-result sheet can only be completed with its
    // explicit Confirm Results action.
    if (showBoard && (showCritFailModal || showCritModal)) return;
    if (showLayDevicePicker) {
      setShowLayDevicePicker(false);
      return;
    }
    if (showReloadPicker) {
      setShowReloadPicker(false);
      return;
    }
    if (pendingHandChoice) {
      setPendingHandChoice(null);
      return;
    }
    if (showWeaponPicker) {
      setShowWeaponPicker(false);
      return;
    }
    if (showSpecialUnarmedPicker) {
      setShowSpecialUnarmedPicker(false);
      return;
    }
    if (showInventoryItemPicker) {
      setShowInventoryItemPicker(false);
      return;
    }
    if (showChemPicker) {
      setShowChemPicker(false);
      return;
    }
    if (showPilotTerrainPicker) {
      setShowPilotTerrainPicker(false);
      return;
    }
    if (showCritFailModal) {
      setShowCritFailModal(false);
      return;
    }
    if (showCritModal) {
      setShowCritModal(false);
      return;
    }
    if (divineFavorRoll !== null) {
      setDivineFavorRoll(null);
      return;
    }
    if (showGlowingAuraModal) {
      setShowGlowingAuraModal(false);
      return;
    }
    if (showLightPicker) {
      setShowLightPicker(false);
      return;
    }
    if (showAddCombatantPicker) {
      setShowAddCombatantPicker(false);
      return;
    }
    if (showAreaAttack) {
      setShowAreaAttack(false);
      return;
    }
    if (showCombatSkill) {
      setShowCombatSkill(false);
      setCompletionHealActionId(null);
      return;
    }
    if (showDefenderPicker) {
      setShowDefenderPicker(false);
      return;
    }
    if (showAimPopupDefenderPicker) {
      setShowAimPopupDefenderPicker(false);
      return;
    }
    if (showAttackerPicker) {
      setShowAttackerPicker(false);
      return;
    }
    if (showVehicleSystemPicker) {
      setShowVehicleSystemPicker(false);
      return;
    }
    if (showRoundTracker) {
      setShowRoundTracker(false);
      return;
    }
    if (showInitSetup) {
      setShowInitSetup(false);
      return;
    }
    if (showApActions) {
      setShowApActions(false);
      return;
    }
    if (showBoard) {
      if (visualizerBackHandlerRef.current?.()) return;
      if (vehicleCrashEvent) return;
      closeCombatVisualizer();
      return;
    }
    if (vehicleCrashEvent) return;
  };
  usePreventRemove(hasBackLayer, dismissTopmostBackLayer);
  return <>
    {!showBoard && (multiplayer?.role === 'player' && !multiplayer.replicaStatus.campaignCopy
      ? <LiveCombatMirror onOpenVisualizer={() => setShowBoard(true)} />
      : combatPanel)}
    {showBoard && <CombatVisualizerModal
      visible={showBoard}
      onClose={closeCombatVisualizer}
      onRegisterBackHandler={registerVisualizerBackHandler}
      initialSelectedId={attackerId ?? undefined}
      attackerId={attackerId}
      defenderId={defenderId}
      chanceToHit={attackActor && defender && weapon ? firstShotChance : null}
      aimedBodyPart={isAimed && !vehicleTargeting ? targetedAimLocation : null}
      targetingArchetype={defender ? aimedTargetArchetype(defender) : 'humanoid'}
      onAttackerChange={id => {
        setAttackerId(id);
        setAttackWeaponId(previewAttackWeaponIds[id] ?? null);
        setUseBoardRange(true);
      }}
      onDefenderChange={id => { setDefenderId(id); setSelectedVehicleSystemSelection(null); setUseBoardRange(true); }}
      onTargetAimed={() => {
        resetAttackState();
      }}
      aimedAttackApCost={aimedAttackAPCost}
      onConfirmAimedAttack={handleSpendAP}
      onConfirmResults={() => {
        resetAttackState();
        setDamageOverride('');
        setSelectedVehicleSystemSelection(null);
      }}
      aimingSpendsAP={aimingSpendsAP}
      apSpent={apSpent}
      combatPanel={combatPanel}
      aimPopupCombatPanel={aimPopupCombatPanel}
      aimPopupOverlay={aimPopupDefenderPicker}
      onCloseAimPopupOverlay={() => setShowAimPopupDefenderPicker(false)}
      initiativeTrackerContent={initiativeTrackerContent}
      onOpenInitiativeTracker={openInitiativeTracker}
      overlayContent={renderAddCombatantPicker(showAddCombatantPicker)}
      onCloseInitiativeTracker={closeInitiativeTracker}
      combatHudWeapons={combatHudWeapons}
      getCombatHudControlsForCharacter={getCombatHudControlsForCharacter}
      vehicleCrashPopup={vehicleCrashEvent
        ? <VehicleCrashResolutionModal inline {...vehicleCrashResolutionProps} />
        : null}
      vehicleCollisionPopup={app.pendingVehicleCollision
        ? <VehicleCollisionResolutionModal
          event={app.pendingVehicleCollision}
          characters={characters}
          board={app.tacticalBoard}
          blindsideMode="gm"
          failedDodgeDamageMode="crashDamage"
          onResolve={app.resolvePendingVehicleCollision}
          onDismiss={app.dismissPendingVehicleCollision}
          onReopen={app.reopenPendingVehicleCollision}
        />
        : null}
      selectedAttackWeaponId={weapon?.id ?? null}
      targetingRangeProfile={{
        effectiveWeaponRange: effectiveRange,
        statRange,
        meleeOrUnarmed: isMeleeOrUnarmed,
        doubleShot: doubleShotActive,
        canAttack: !!attacker && !!weapon && !attacker.combatDevice
          && (!attacker.vehicle || !!vehicleGunner) && selectedAttackModeAvailable,
      }}
      selectedFireMode={combatHudFireMode}
      targetedAttackOptions={weaponCanTarget
        ? vehicleTargeting
          ? (defenderVehiclePerformance?.systems ?? []).map((system, index) => ({
            key: system.id,
            label: system.name,
            region: vehicleSystemAimRegion(system, index),
            hitPenalty: 0,
            critBonus: 0,
            selected: system.id === selectedVehicleSystem?.id,
          }))
          : TARGETED_OPTIONS.slice(1).map(option => ({
            key: option.key,
            label: option.label,
            region: option.region,
            hitPenalty: isRanged ? option.ranged : option.melee,
            critBonus: option.bodyPart ? TARGETED_CRIT_BONUS[option.bodyPart] : 0,
            selected: option.key === targetedOption.key,
            ...(option.aimLocation === 'leftArm'
              ? { equipmentLabel: defenderLeftHandWeaponName
                ? tr('Holds {0}', defenderLeftHandWeaponName)
                : tr('Empty hand') }
              : option.aimLocation === 'rightArm'
                ? { equipmentLabel: defenderRightHandWeaponName
                  ? tr('Holds {0}', defenderRightHandWeaponName)
                  : tr('Empty hand') }
                : {}),
          }))
        : []}
      onTargetedAttackSelect={key => {
        if (vehicleTargeting && defender) {
          const system = defenderVehiclePerformance?.systems.find(candidate => candidate.id === key);
          if (system && selectedVehicleSystem?.id !== system.id) {
            setSelectedVehicleSystemSelection({ defenderId: defender.id, systemId: system.id });
            resetAttackState();
          }
          return;
        }
        const index = TARGETED_OPTIONS.findIndex(option => option.key === key);
        if (index > 0 && index !== targetedIdx) {
          setTargetedIdx(index);
          resetAttackState();
        }
      }}
      onAttackWeaponSelect={selectCombatHudWeapon}
      onToggleWeapon={characterId => {
        if (characterId && characterId !== attacker?.id) {
          const controls = getCombatHudControlsForCharacter(characterId);
          const nextHeld = controls.weaponSlots.find(slot => !slot.hand.startsWith('Mount')
            && slot.id !== controls.selectedWeaponId);
          if (nextHeld) setPreviewAttackWeaponIds(current => ({ ...current, [characterId]: nextHeld.id }));
          return;
        }
        if (!activeWeapon || !offhandWeapon) return;
        selectAttackWeapon(weapon?.id === activeWeapon.id ? offhandWeapon.id : activeWeapon.id);
      }}
      onReloadSelectedWeapon={(weaponId, characterId) => {
        const selectedWeapon = weaponId
          ? allWeapons.find(candidate => candidate.id === weaponId)
            ?? BUILT_IN_VEHICLE_WEAPONS.find(candidate => candidate.id === weaponId)
          : weapon;
        const hudActor = characterId ? characters.find(candidate => candidate.id === characterId) : undefined;
        if (selectedWeapon) handleReloadWeapon(selectedWeapon, hudActor);
      }}
      onFireModeSelect={mode => {
        if (mode === 'S') {
          setIsBurst(false);
          setDoubleShotActive(false);
          setTargetedIdx(0);
        } else if (mode === 'A') {
          setIsBurst(false);
          setDoubleShotActive(false);
          if (!vehicleTargeting) setTargetedIdx(current => Math.max(1, current));
        } else if (mode === 'B') {
          setIsBurst(true);
          setDoubleShotActive(false);
          setTargetedIdx(0);
          setBurstMode('streamlined');
        } else {
          setIsBurst(false);
          setDoubleShotActive(true);
          setTargetedIdx(0);
        }
        resetAttackState();
      }}
      actionsPopup={apActionsPopup}
      attackPopup={attackPopup}
      areaAttackPopup={showAreaAttack ? (
        <AreaAttackModal visible inline {...areaAttackModalProps} />
      ) : null}
      criticalPopup={showCritFailModal ? (
        <CriticalFailureOverlay
          onConfirmResults={() => setShowCritFailModal(false)}
          rolledEntry={critFailEntry}
          appliedNotes={critFailNotes}
          onRoll={rollCritFailTable}
          onSelect={entry => applyCritFailEntry(entry, true)}
        />
      ) : showCritModal ? (
        <CriticalHitOverlay
          onConfirmResults={() => setShowCritModal(false)}
          rolledEntry={critTableEntry}
          onRoll={rollCritTable}
          onSelect={entry => applyCritEntry(entry, true)}
          betterCriticals={hasBetterCriticals}
          vehicleTarget={!!defender?.vehicle}
        />
      ) : null}
      shotAnimations={shotAnimations}
      meleeAnimations={meleeAnimations}
      rangedMotionAnimations={rangedMotionAnimations}
      combatFxEvents={multiplayer?.combatFxEvents}
      damagePopup={damageCalculationPanel}
      damageReady={attackResolved && shotResults.some(shot => shot.hit) && !!weapon
        && !usesAreaAttackProfile && !isVehicleCannonAreaAttack
        && !explosiveAmmoSplashPopupRequired
        && (!isBurst || burstMode === 'complex')}
      isBurst={isBurst}
      burstRangeCells={Math.ceil((effectiveRange + statRange) / app.tacticalBoard.metersPerCell)}
      areaProfiles={areaDamageProfiles}
      targetingBlastProfileId={explosiveAmmoAreaProfile?.id ?? null}
      activeBlastProfileId={weaponAreaAttack?.profileId ?? null}
      deviceBlastProfileIds={deviceBlastProfileIds}
      attackResolved={attackResolved}
      resultsReady={attackResolved || streamlinedRolled}
      damageApplied={damageApplied}
      attackRollPopupRequest={visualizerAttackRollRequest}
      onResolveStray={id => continueBurstAt(id)}
      burstAim={burstFollowup?.aim}
      burstAimTargetId={burstFollowup?.aimTargetId}
      burstFollowupActive={!!burstFollowup}
      onAreaAttack={(profileId, assignments) => {
        const profile = areaDamageProfiles.find(p => p.id === profileId);
        if (!profile) return;
        setAreaAttackPreset({ kind: profile.effects[0].kind, rawDamage: 0, profileId, targetZones: assignments, emp: profile.emp, nonBiologicalOnly: profile.nonBiologicalOnly });
        setShowAreaAttack(true);
      }}
      onDetonateDevice={deviceId => {
        openVisualizerDeviceDetonation(deviceId);
      }}
      onToggleDeviceArmed={deviceId => {
        const device = characters.find(character => character.id === deviceId);
        if (!device?.combatDevice || device.combatDevice.status === 'triggered') return;
        const status = device.combatDevice.status === 'armed' ? 'disarmed' : 'armed';
        const deviceName = device.name.replace(/ — (?:armed|disarmed|triggered)$/, '');
        app.updateCharacter({
          ...device,
          name: `${deviceName} — ${status}`,
          combatDevice: { ...device.combatDevice, status },
        });
        app.addCombatLogEntry(`${deviceName} is now ${status}.`, 'action', device.id);
      }}
      pendingTrapPlacement={pendingTrapBoardPlacement}
      actionMenuDismissRequest={combatActionMenuDismissRequest}
      onConfirmTrapPlacement={(character, token) => {
        const pending = pendingTrapBoardPlacement;
        if (!pending) return;
        app.addCharacter(character);
        app.updateTacticalBoard(current => ({
          ...current,
          tokens: [...current.tokens.filter(existing => existing.characterId !== character.id), token],
        }));
        const deviceName = character.name.replace(/ — (?:armed|disarmed)$/, '');
        if (pending.gmPlacement) {
          app.addCombatLogEntry(`The GM places ${deviceName} at ${token.q}, ${token.r}.`, 'action');
        } else {
          app.addCombatLogEntry(
            `${pending.actorName ?? 'The character'} places ${deviceName} at ${token.q}, ${token.r}.`,
            'action',
            pending.actorId ?? undefined,
          );
          setAttackerId(character.id);
          setDefenderId(null);
        }
        setPendingTrapBoardPlacement(null);
      }}
      onCancelTrapPlacement={() => {
        const pending = pendingTrapBoardPlacement;
        if (!pending) return;
        const deviceName = pending.character.name.replace(/ — (?:armed|disarmed)$/, '');
        app.addCombatLogEntry(
          `${pending.gmPlacement ? 'The GM' : pending.actorName ?? 'The character'} cancels placement of ${deviceName}.`,
          'action',
          pending.actorId ?? undefined,
        );
        setPendingTrapBoardPlacement(null);
      }}
      onTrapPlacementRequest={(weaponId, cell) => {
        const device = allWeapons.find(candidate => candidate.id === weaponId && candidate.category === 'minesTraps');
        if (!device) return false;
        setPendingLayDevice(device);
        setPendingLayPlacementCell(cell);
        setPendingLayDeviceIsGmPlacement(true);
        return true;
      }}
    />}
    {combatModals}
    {!showBoard ? <VehicleCrashResolutionModal {...vehicleCrashResolutionProps} /> : null}
  </>;
}

function MineTrapPlacementModal({ visible, deviceName, effectiveTraps, apCost, gmPlacement, onOutcome, onClose }: {
  visible: boolean;
  deviceName: string;
  effectiveTraps: number;
  apCost: number;
  gmPlacement: boolean;
  onOutcome: (succeeded: boolean) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View testID="mine-trap-placement-overlay" style={{ flex: 1, justifyContent: 'center', backgroundColor: '#000c', padding: 16 }}>
        <View testID="mine-trap-placement-dialog" style={{ padding: 16, gap: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, paddingBottom: Math.max(insets.bottom, 16) }}>
          <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1.5 }}>CONFIRM TRAPS CHECK</Text>
          <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{deviceName}</Text>
          <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
            {gmPlacement
              ? 'GM placement: the GM confirms the Traps check. No character or AP is required. A successful check opens a movable placement preview.'
              : `Roll Traps yourself (effective skill ${effectiveTraps}%). Confirm the outcome below. The app spends ${apCost} AP either way. Success opens an armed placement preview; failure opens a disarmed placement preview. Canceling either placement does not refund AP.`}
          </Text>
          <TouchableOpacity testID="place-device-success" onPress={() => onOutcome(true)} style={{ padding: 12, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.primary }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.primaryForeground }}>CHECK SUCCEEDED — PLACE DEVICE</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="place-device-failure" onPress={() => onOutcome(false)} style={{ padding: 12, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive }}>
            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.destructive }}>
              {gmPlacement ? 'CHECK FAILED — PLACE NOTHING' : 'CHECK FAILED — SPEND AP, PLACE DISARMED DEVICE'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity testID="place-device-cancel" onPress={onClose} style={{ padding: 10, alignItems: 'center' }}>
            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>CANCEL — SPEND NOTHING</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

export function AreaAttackModal({ visible, inline = false, combatants, onClose, onApply, receipt, initialAttack, initialDefenderId, sourceWeaponName, profiles, rangeOverrides, onSaveRange }: {
  visible: boolean;
  inline?: boolean;
  combatants: Character[];
  onClose: () => void;
  onApply: (attack: AreaAttack, targetIds: string[]) => string;
  receipt?: { requestId: string; results: AreaResolution[] };
  initialAttack?: AreaAttack;
  initialDefenderId?: string;
  sourceWeaponName?: string;
  profiles: readonly AreaDamageProfile[];
  rangeOverrides: AreaProfileRangeOverrides;
  onSaveRange: (profileId: string, effectId: string, range: number) => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [kind, setKind] = useState<AreaAttackKind>('explosion');
  const [rawDamage, setRawDamage] = useState(10);
  const [targets, setTargets] = useState<string[]>([]);
  const [summary, setSummary] = useState<AreaResolution[] | null>(null);
  const [applying, setApplying] = useState(false);
  const applyingRef = useRef(false);
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);
  const [profileComponent, setProfileComponent] = useState('main');
  const [profileDamageRolled, setProfileDamageRolled] = useState<number | null>(null);
  const [catalogProfileId, setCatalogProfileId] = useState<string | null>(null);
  const [profileDamageByEffect, setProfileDamageByEffect] = useState<Record<string, number>>({});
  const [profileRangeInputs, setProfileRangeInputs] = useState<Record<string, string>>({});
  const [targetZones, setTargetZones] = useState<Record<string, string>>({});
  const [vehicleSystemTargets, setVehicleSystemTargets] = useState<Record<string, string | string[]>>({});
  const selectedVehicleSystemIds = (targetId: string): string[] => {
    const value = vehicleSystemTargets[targetId];
    return Array.isArray(value) ? value : value ? [value] : [];
  };
  const [gasExposure, setGasExposure] = useState<'gasInhaled' | 'gasContact' | null>(null);
  const selectedAreaProfile = catalogProfileId ? profiles.find(profile => profile.id === catalogProfileId) : undefined;
  const initialAreaProfile = initialAttack?.profileId
    ? profiles.find(profile => profile.id === initialAttack.profileId)
      ?? (initialAttack.profileId.startsWith('trap:custom-') && !initialAttack.requiresGasChoice
        ? {
            id: initialAttack.profileId,
            name: sourceWeaponName ?? 'Custom mine or trap',
            rangeUnit: 'hex' as const,
            effects: [{
              id: 'main',
              kind: initialAttack.kind,
              damageDieCount: initialAttack.damageDieCount ?? 0,
              damageDie: initialAttack.damageDie ?? 0,
              damageBonus: initialAttack.damageBonus ?? 0,
              damageType: initialAttack.damageType ?? 'explosion',
              rangeUnit: 'hex' as const,
              ...(initialAttack.radius === undefined ? {} : { radius: initialAttack.radius }),
              ...(initialAttack.notes ? { notes: initialAttack.notes } : {}),
            }],
            ...(initialAttack.notes ? { notes: initialAttack.notes } : {}),
            ...(initialAttack.emp ? { emp: true } : {}),
          } satisfies AreaDamageProfile
        : undefined)
    : undefined;
  const areaProfile = initialAreaProfile ?? selectedAreaProfile;
  const legacyProfile = initialAttack && !areaProfile
    ? initialAttack
    : (!areaProfile && catalogProfileId ? MINE_TRAP_PROFILES[catalogProfileId] : undefined);
  const activeProfile = legacyProfile;
  const profileMode = !!areaProfile || !!activeProfile;
  const directHitTarget = initialAttack?.directHitTargetId
    ? combatants.find(combatant => combatant.id === initialAttack.directHitTargetId)
    : undefined;
  const ongoing = kind === 'flamethrower' || kind === 'acid';

  // A profile is intentionally copied into local modal state.  This makes
  // opening a second trigger start clean, while a receipt can only resolve the
  // request that this modal submitted.
  useEffect(() => {
    if (!visible) return;
    setGasExposure(null);
    setVehicleSystemTargets(initialAttack?.vehicleSystemTargets ?? {});
    if (initialAttack) {
      setKind(initialAttack.kind);
      setRawDamage(initialAttack.rawDamage);
      setProfileDamageRolled(null);
      setTargets(initialAttack.targetZones ? Object.keys(initialAttack.targetZones) : initialDefenderId ? [initialDefenderId] : []);
      setCatalogProfileId(initialAttack.profileId ?? null);
      const initialProfile = initialAttack.profileId
        ? profiles.find(profile => profile.id === initialAttack.profileId)
        : undefined;
      const firstEffectId = initialProfile?.effects[0]?.id ?? 'main';
      setProfileComponent(firstEffectId);
      setProfileDamageByEffect({ [firstEffectId]: initialAttack.rawDamage });
      const initialZoneProfile = initialAreaProfile ?? initialProfile;
      const initialZones = initialZoneProfile
        ? buildAreaDamageZones(initialZoneProfile, rangeOverrides, { [initialZoneProfile.effects[0]?.id ?? 'main']: initialAttack.rawDamage })
        : [];
      const firstZone = initialZones[0]?.id;
      const initialTargetZones = initialAttack.targetZones ?? (initialDefenderId && firstZone ? { [initialDefenderId]: firstZone } : {});
      setTargetZones(assignDirectHitToNearestZone(initialTargetZones, initialAttack.directHitTargetId, initialZones));
      setProfileRangeInputs(initialProfile
        ? Object.fromEntries(initialProfile.effects.map(effect => {
            const effectId = effect.id ?? 'main';
            return [effectId, String(rangeOverrides[initialProfile.id]?.[effectId] ?? '')];
          }))
        : {});
    } else {
      setTargets([]);
      setProfileDamageRolled(null);
      setCatalogProfileId(null);
      setProfileDamageByEffect({});
      setTargetZones({});
    }
    setSummary(null);
    setApplying(false);
    applyingRef.current = false;
    setPendingRequestId(null);
  }, [visible, initialAttack, initialDefenderId]);

  useEffect(() => {
    if (pendingRequestId && receipt?.requestId === pendingRequestId) {
      setSummary(receipt.results);
      setPendingRequestId(null);
    }
  }, [pendingRequestId, receipt]);

  const close = () => {
    setTargets([]);
    setSummary(null);
    setApplying(false);
    applyingRef.current = false;
    setPendingRequestId(null);
    setCatalogProfileId(null);
    onClose();
  };
  const legacyProfileParts = activeProfile ? [
    { key: 'main' as const, label: 'MAIN BLAST', component: activeProfile },
    ...(activeProfile.fragmentation ? [{ key: 'fragmentation' as const, label: 'FRAGMENTATION', component: activeProfile.fragmentation }] : []),
    ...(activeProfile.concussion ? [{ key: 'concussion' as const, label: 'CONCUSSION', component: activeProfile.concussion }] : []),
  ] : [];
  const profileParts = areaProfile
    ? areaProfile.effects.map((component, index) => ({
        key: component.id ?? (index === 0 ? 'main' : `effect-${index + 1}`),
        label: component.label ?? (component.id ?? (index === 0 ? 'main' : `effect-${index + 1}`))
          .replace(/([A-Z])/g, ' $1')
          .replace(/[-_]/g, ' ')
          .toUpperCase(),
        component,
      }))
    : legacyProfileParts;
  const selectedPart = profileParts.find(part => part.key === profileComponent) ?? profileParts[0];
  const selectedComponent = selectedPart?.component;
  const selectedDamageSource = selectedComponent && 'damageSourceEffectId' in selectedComponent
    ? selectedComponent.damageSourceEffectId
    : undefined;
  const selectedDamageMultiplier = selectedComponent && 'damageMultiplier' in selectedComponent
    ? selectedComponent.damageMultiplier
    : undefined;
  const selectedDiceCount = selectedComponent?.damageDieCount ?? 0;
  const selectedDice = selectedComponent?.damageDie ?? 0;
  const selectedBonus = selectedComponent?.damageBonus ?? 0;
  const selectedNotes = [
    ...(activeProfile?.notes ?? []),
    ...(selectedComponent?.notes ?? []),
  ];
  const currentProfileDamage = {
    ...profileDamageByEffect,
    [profileComponent]: rawDamage,
  };
  for (const effect of areaProfile?.effects ?? []) {
    const effectId = effect.id ?? 'main';
    if (effect.damageSourceEffectId) {
      currentProfileDamage[effectId] = Math.max(
        0,
        Math.round((currentProfileDamage[effect.damageSourceEffectId] ?? 0) * (effect.damageMultiplier ?? 1)),
      );
    }
  }
  const vehicleCannonMissingEffects = !!areaProfile?.id.startsWith('vehicle-cannon:')
    && areaProfile.effects.some(effect => (currentProfileDamage[effect.id ?? 'main'] ?? 0) <= 0);
  const areaZones = areaProfile
    ? buildAreaDamageZones(
        areaProfile,
        rangeOverrides,
        currentProfileDamage,
        initialAttack?.damageMultiplier ?? 1,
      )
    : [];
  const nearestBlastZoneId = areaZones.find(zone => zone.effects.length > 0)?.id;
  useEffect(() => {
    if (!visible || !initialAttack?.directHitTargetId) return;
    setTargetZones(previous => assignDirectHitToNearestZone(
      previous,
      initialAttack.directHitTargetId,
      areaZones,
    ));
  }, [visible, initialAttack?.directHitTargetId, nearestBlastZoneId]);
  const resolvedTargetZones = assignDirectHitToNearestZone(
    targetZones,
    initialAttack?.directHitTargetId,
    areaZones,
  );
  const directHitZoneMissing = !!initialAttack?.directHitTargetId
    && profileMode
    && !directHitHasValidZone(resolvedTargetZones, initialAttack.directHitTargetId, areaZones);
  const profileTargetIds = Object.entries(resolvedTargetZones)
    .filter(([, zoneId]) => areaZones.some(zone => zone.id === zoneId))
    .map(([characterId]) => characterId);
  const applyTargetIds = areaProfile ? profileTargetIds : targets;
  const areaMissingRanges = areaProfile ? missingAreaProfileRanges(areaProfile, rangeOverrides) : [];
  const attackToApply: AreaAttack = areaProfile && selectedComponent
    ? {
        kind: selectedComponent.kind,
        rawDamage,
        damageDieCount: selectedDiceCount,
        damageDie: selectedDice,
        damageBonus: selectedBonus,
        damageType: selectedComponent.damageType === 'radiation' ? 'explosion' : selectedComponent.damageType,
        profileId: areaProfile.id,
        zones: areaZones,
        targetZones: resolvedTargetZones,
        ...(initialAttack?.directHitTargetId ? { directHitTargetId: initialAttack.directHitTargetId } : {}),
        ...(initialAttack?.sourceDeviceId ? { sourceDeviceId: initialAttack.sourceDeviceId } : {}),
        ...(initialAttack?.detonationTimingGuaranteed ? { detonationTimingGuaranteed: true } : {}),
        ...(areaProfile.nonBiologicalOnly ? { nonBiologicalOnly: true } : {}),
        ...(areaProfile.emp || initialAttack?.emp ? { emp: true } : {}),
        vehicleSystemTargets,
        notes: [...new Set([...selectedNotes, ...(initialAttack?.notes ?? [])])],
      }
    : activeProfile && selectedComponent
    ? {
        ...activeProfile,
        kind: activeProfile.requiresGasChoice ? (gasExposure ?? selectedComponent.kind) : selectedComponent.kind,
        requiresGasChoice: activeProfile.requiresGasChoice ? !gasExposure : false,
        rawDamage,
        damageDieCount: selectedDiceCount,
        damageDie: selectedDice,
        damageBonus: selectedBonus,
        damageType: selectedComponent.damageType === 'radiation' ? 'explosion' : selectedComponent.damageType,
        radius: selectedComponent.radius ?? activeProfile.radius,
        diameter: selectedComponent.diameter ?? activeProfile.diameter,
        ...(initialAttack?.emp ? { emp: true } : {}),
        vehicleSystemTargets,
        notes: [...new Set([...selectedNotes, ...(initialAttack?.notes ?? [])])],
      }
    : {
        kind,
        rawDamage,
        gmAdjudicatedLanding: kind === 'flamethrower',
        vehicleSystemTargets,
        ...(initialAttack?.emp ? { emp: true } : {}),
      };
  const requiresVehicleSystemAssignment = !!attackToApply.emp
    || ['explosion', 'fragmentation', 'concussion'].includes(attackToApply.kind);
  const vehicleSystemTargetMissing = requiresVehicleSystemAssignment && applyTargetIds.some(id => {
    const target = combatants.find(candidate => candidate.id === id);
    if (!target?.vehicle) return false;
    const eligibleSystems = resolveVehiclePerformance(target.vehicle).systems
      .filter(system => attackToApply.emp
        ? isVehicleSystemElectronic(system)
        : system.kind !== 'structure');
    return areaVehicleSystemSelectionMissing(
      selectedVehicleSystemIds(id),
      eligibleSystems.map(system => system.id),
      !!attackToApply.emp,
    );
  });
  const renderVehicleSystemPicker = (target: Character) => {
    if (!target.vehicle || !requiresVehicleSystemAssignment) return null;
    const systems = resolveVehiclePerformance(target.vehicle).systems
      .filter(system => attackToApply.emp
        ? isVehicleSystemElectronic(system)
        : system.kind !== 'structure');
    const selectedSystemIds = selectedVehicleSystemIds(target.id);
    return (
      <View style={{ gap: 5, marginTop: 4 }}>
        <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 0.7 }}>
          {attackToApply.emp ? 'EMP SYSTEM' : 'AFFECTED VEHICLE SYSTEM'}
        </Text>
                <Text style={{ fontSize: 9, color: colors.mutedForeground }}>
                  {attackToApply.emp
                    ? 'Choose an electronic system (Engine, Controls, or Drive); Structure and tires/treads are immune.'
                    : attackToApply.profileId?.includes('antivehicle_mine')
                      ? 'Anti-vehicle mines commonly target Drive or tires/treads.'
                      : 'Anti-tank weapons commonly target Structure or Engine; mines target Drive or tires/treads.'}
                </Text>
        {!attackToApply.emp && (
          <Text style={{ fontSize: 9, color: colors.mutedForeground }}>
            Blast damage affects Structure and this system. Structure is only damaged once if selected.
          </Text>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
          {systems.map(system => {
            const selected = selectedSystemIds.includes(system.id);
            return (
              <TouchableOpacity
                key={system.id}
                testID={`aoe-vehicle-system-${target.id}-${system.id}`}
                accessibilityRole={attackToApply.emp ? 'radio' : 'checkbox'}
                accessibilityState={{ selected }}
                onPress={() => setVehicleSystemTargets(previous => {
                  if (attackToApply.emp) return { ...previous, [target.id]: [system.id] };
                  const previousValue = previous[target.id];
                  const storedIds = Array.isArray(previousValue)
                    ? previousValue
                    : previousValue ? [previousValue] : [];
                  const current = storedIds.filter(id => systems.some(candidate => candidate.id === id));
                  return {
                    ...previous,
                    [target.id]: current.includes(system.id)
                      ? current.filter(id => id !== system.id)
                      : [...current, system.id],
                  };
                })}
                style={{ paddingHorizontal: 7, paddingVertical: 5, borderRadius: 5, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary + '22' : 'transparent' }}
              >
                <Text style={{ fontSize: 9, color: selected ? colors.primary : colors.mutedForeground }}>{system.name} · {system.currentHp}/{system.maxHp}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  };
  const canManuallyEnterProfileDamage = !areaProfile || areaProfile.id.startsWith('vehicle-cannon:');
  const rollProfileDamage = () => {
    if (!selectedComponent || selectedDamageSource) return;
    const rolls = selectedDiceCount > 0 && selectedDice > 0
      ? Array.from({ length: selectedDiceCount }, () => Math.floor(Math.random() * selectedDice) + 1)
      : [];
    const total = rolls.reduce((sum, roll) => sum + roll, 0) + selectedBonus;
    setRawDamage(total);
    setProfileDamageRolled(total);
    if (areaProfile) setProfileDamageByEffect(previous => ({ ...previous, [profileComponent]: total }));
  };
  const saveProfileRanges = () => {
    if (!areaProfile) return;
    const savedRanges = { ...(rangeOverrides[areaProfile.id] ?? {}) };
    for (const component of areaMissingRanges) {
      const componentId = component.id ?? 'main';
      const range = Number.parseInt(profileRangeInputs[componentId] ?? '', 10);
      if (Number.isInteger(range) && range >= 0 && range <= 100000) {
        savedRanges[componentId] = range;
        onSaveRange(areaProfile.id, componentId, range);
      }
    }
    const firstZone = buildAreaDamageZones(areaProfile, {
      ...rangeOverrides,
      [areaProfile.id]: savedRanges,
    }, currentProfileDamage)[0];
    if (initialDefenderId && firstZone && !targetZones[initialDefenderId]) {
      setTargetZones(previous => ({ ...previous, [initialDefenderId]: firstZone.id }));
    }
  };
  const panel = (
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#000c' }}>
        <View style={{ maxHeight: '92%', backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingBottom: Math.max(insets.bottom, 12), borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View>
              <Text style={{ fontSize: 15, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1.5 }}>
                {summary ? 'AREA EFFECT RESULTS' : areaProfile?.id.startsWith('vehicle-cannon:') ? 'VEHICLE CANNON BLAST' : areaProfile?.id.startsWith('ammo:') ? 'AREA AMMUNITION' : profileMode ? 'AREA PROFILE' : 'AOE ATTACK'}
              </Text>
              <Text style={{ fontSize: 10, color: colors.mutedForeground }}>{summary ? 'Applied once. Closing this summary will not apply it again.' : profileMode ? `${sourceWeaponName ?? areaProfile?.name ?? 'Device'} — roll each effect and assign combatants to its range zones.` : 'Select an effect and every active combatant in its area.'}</Text>
            </View>
            <TouchableOpacity testID="aoe-close" onPress={close}><Feather name="x" size={22} color={colors.mutedForeground} /></TouchableOpacity>
          </View>
          {summary ? (
            <ScrollView testID="aoe-damage-scroll" contentContainerStyle={{ padding: 14, gap: 8 }}>
              {summary.map(result => (
                <View key={result.targetId} style={{ padding: 12, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}>
                  <Text style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{result.targetName}</Text>
                  <Text style={{ fontSize: 11, color: colors.mutedForeground, marginTop: 3 }}>{formatAreaResolution(result)}</Text>
                </View>
              ))}
              <TouchableOpacity testID="aoe-summary-done" onPress={close} style={{ paddingVertical: 12, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.primary }}>
                <Text style={{ fontFamily: 'Inter_700Bold', color: colors.primaryForeground }}>DONE</Text>
              </TouchableOpacity>
            </ScrollView>
          ) : (
            <ScrollView testID="aoe-damage-scroll" contentContainerStyle={{ padding: 14, gap: 12 }}>
              {!initialAttack && (
                <>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>SELECT A CONFIGURED BLAST PROFILE</Text>
                  <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Only profiles with saved zone ranges are shown. Set up custom zones in Equipment before combat.</Text>
                  <View style={{ gap: 7 }}>
                    {profiles.map(profile => {
                      const selected = catalogProfileId === profile.id;
                      return (
                        <TouchableOpacity
                          key={profile.id}
                          testID={`aoe-profile-choice-${profile.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
                          onPress={() => {
                            const firstEffectId = profile.effects[0]?.id ?? 'main';
                            setCatalogProfileId(profile.id);
                            setProfileComponent(firstEffectId);
                            setRawDamage(0);
                            setProfileDamageByEffect({});
                            setProfileDamageRolled(null);
                            setTargets([]);
                            setTargetZones({});
                          }}
                          style={{ padding: 9, borderRadius: colors.radius, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary + '22' : colors.secondary }}
                        >
                          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: selected ? colors.primary : colors.foreground }}>{profile.name}</Text>
                          <Text style={{ fontSize: 9, color: colors.mutedForeground }}>{profile.effects.length} effect{profile.effects.length === 1 ? '' : 's'} · {profile.rangeUnit === 'm' ? 'meters' : 'hexes'}{profile.nonBiologicalOnly ? ' · non-biological only' : ''}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {profiles.length === 0 && (
                    <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
                      No configured blast profiles are available yet. Add a blast radius to custom ammunition or a trap in Equipment.
                    </Text>
                  )}
                </>
              )}
              {profileMode && (
                <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>PROFILE COMPONENT</Text>
              )}
              {profileMode ? (
                <View style={{ gap: 7 }}>
                  {directHitTarget && (
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>
                      DIRECT HIT — {directHitTarget.name} is the impact point and must stay in the nearest blast zone. Apply the BLAST once, plus any in-range CONCUSSION; do not apply separate direct weapon damage.
                    </Text>
                  )}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                    {profileParts.map(part => {
                      const selected = profileComponent === part.key;
                      const component = part.component;
                      const componentId = 'id' in component ? component.id : undefined;
                      const componentRangeUnit = 'rangeUnit' in component ? component.rangeUnit : undefined;
                      const damageSource = 'damageSourceEffectId' in component ? component.damageSourceEffectId : undefined;
                      const damageMultiplier = 'damageMultiplier' in component ? component.damageMultiplier : undefined;
                      const dice = damageSource
                        ? `×${damageMultiplier ?? 1} of ${damageSource.replace(/[-_]/g, ' ')}`
                        : (component.damageDieCount ?? 0) > 0 ? `${component.damageDieCount}d${component.damageDie}` : 'no printed dice';
                      const profileRange = component.radius;
                      const reach = profileRange !== undefined
                        ? `range ${profileRange} ${componentRangeUnit ?? areaProfile?.rangeUnit ?? 'hex'}`
                        : component.diameter !== undefined ? `diameter ${component.diameter}` : 'range not set';
                      const damage = areaProfile
                        ? currentProfileDamage[part.key] ?? 0
                        : ('rawDamage' in component ? component.rawDamage : 0);
                      return (
                        <TouchableOpacity key={part.key} testID={`aoe-profile-${part.key}`} onPress={() => {
                          setProfileComponent(part.key);
                          setRawDamage(damage);
                          setProfileDamageRolled(null);
                        }} style={{ minWidth: '47%', flexGrow: 1, padding: 9, borderRadius: colors.radius, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary + '22' : colors.secondary }}>
                          <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: selected ? colors.primary : colors.foreground }}>{part.label}</Text>
                        <Text style={{ fontSize: 9, color: colors.mutedForeground }}>{dice} · {reach}{areaProfile ? ` · rolled ${damage}` : ''}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {areaProfile && (
                    <View style={{ gap: 7 }}>
                      <Text style={{ fontSize: 10, color: colors.mutedForeground }}>
                        Zone ranges and damage are configured in the equipment profile before combat.
                      </Text>
                      {areaProfile.notes?.map((note, index) => <Text key={`profile-note-${index}`} style={{ fontSize: 10, color: colors.mutedForeground }}>• {note}</Text>)}
                    </View>
                  )}
                  {selectedNotes.map((note, index) => <Text key={index} style={{ fontSize: 10, color: colors.mutedForeground }}>• {note}</Text>)}
                </View>
              ) : (
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                  Choose a configured profile above. Blast ranges and damage components cannot be edited during combat.
                </Text>
              )}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>
                  {profileMode ? canManuallyEnterProfileDamage ? 'Manual damage roll' : 'Configured damage roll' : 'Rolled / base damage'}
                </Text>
                {profileMode ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {selectedDamageSource ? (
                      <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold' }}>
                        {currentProfileDamage[profileComponent] ?? 0} from {selectedDamageSource} × {selectedDamageMultiplier ?? 1}
                      </Text>
                    ) : canManuallyEnterProfileDamage ? (
                      <TextInput
                        testID="aoe-raw-damage"
                        value={String(rawDamage)}
                        onChangeText={value => {
                          const parsed = Number.parseInt(value.replace(/[^0-9]/g, ''), 10);
                          const next = Number.isFinite(parsed) ? parsed : 0;
                          setRawDamage(next);
                          if (areaProfile) setProfileDamageByEffect(previous => ({ ...previous, [profileComponent]: next }));
                          setProfileDamageRolled(null);
                        }}
                        keyboardType="numeric"
                        style={{ minWidth: 58, paddingVertical: 5, paddingHorizontal: 7, borderWidth: 1, borderColor: colors.border, borderRadius: 5, color: colors.foreground, textAlign: 'center', fontFamily: 'Inter_700Bold' }}
                      />
                    ) : (
                      <Text style={{ color: colors.primary, fontFamily: 'Inter_700Bold' }}>
                        {currentProfileDamage[profileComponent] ?? 0}
                      </Text>
                    )}
                    {!selectedDamageSource && (selectedDiceCount > 0 && selectedDice > 0 || selectedBonus !== 0) && (
                      <TouchableOpacity testID="aoe-roll-profile-damage" onPress={rollProfileDamage} style={{ paddingVertical: 7, paddingHorizontal: 8, borderRadius: 5, backgroundColor: colors.primary }}>
                        <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primaryForeground }}>
                          {selectedDiceCount > 0 && selectedDice > 0
                            ? `ROLL ${selectedDiceCount}d${selectedDice}${selectedBonus ? `${selectedBonus > 0 ? '+' : ''}${selectedBonus}` : ''}`
                            : `SET ${selectedBonus} DAMAGE`}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : <Stepper value={rawDamage} min={0} max={999} onChange={setRawDamage} formatValue={v => String(v)} />}
              </View>
              {activeProfile?.requiresGasChoice && (
                <View style={{ gap: 8 }}>
                  <Text style={{ color: colors.foreground }}>GM: determine the canister payload and damage, then select its exposure. Other effects remain GM-adjudicated.</Text>
                  {(['gasInhaled', 'gasContact'] as const).map(exposure => (
                    <TouchableOpacity key={exposure} onPress={() => setGasExposure(exposure)} style={{ padding: 10, borderWidth: 1, borderColor: gasExposure === exposure ? colors.primary : colors.border }}>
                      <Text style={{ color: colors.foreground }}>{exposure === 'gasInhaled' ? 'Inhaled gas' : 'Contact gas'}{gasExposure === exposure ? ' — selected' : ''}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              {profileMode && profileDamageRolled !== null && <Text style={{ fontSize: 10, color: colors.primary }}>Damage roll: {profileDamageRolled}. This value is shared by targets in the assigned zones.</Text>}
              {vehicleCannonMissingEffects && (
                <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}>
                  Roll or enter positive damage for both BLAST and CONCUSSION before applying this hit.
                </Text>
              )}
              {ongoing && (
                <Text style={{ fontSize: 10, color: colors.primary }}>
                  Mandatory 1d6 each round until removed. Fire requires a full turn rolling on safe ground; acid requires GM-confirmed washing with an appropriate material.
                </Text>
              )}
              {kind === 'flamethrower' && <Text style={{ fontSize: 10, color: colors.primary }}>On a miss, the GM chooses the landing hex from the miss margin; select only combatants in the line from attacker to that hex.</Text>}
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>{areaProfile ? 'ASSIGN BLAST ZONES' : 'TARGETS'}</Text>
              {areaProfile && <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Each target gets every effect whose range reaches the assigned zone. The triggerer starts in the closest zone.</Text>}
              {combatants
                .filter(c => !areaProfile?.nonBiologicalOnly || c.race === 'robot' || !!c.vehicle)
                .map(c => {
                const assignedZone = areaProfile ? areaZones.find(zone => zone.id === resolvedTargetZones[c.id]) : undefined;
                const selected = areaProfile ? !!assignedZone : targets.includes(c.id);
                if (areaProfile) {
                  const zoneTestId = (zoneId: string) => zoneId.replace(/[^a-zA-Z0-9_-]/g, '-');
                  return (
                    <View key={c.id} testID={`aoe-target-${c.id}`} style={{ padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary + '18' : colors.secondary, gap: 7 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={{ flex: 1, fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{c.name}</Text>
                        <Text style={{ fontSize: 10, color: colors.mutedForeground }}>HP {c.currentHp}/{c.maxHp}</Text>
                      </View>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                        <TouchableOpacity
                          testID={`aoe-zone-${c.id}-outside`}
                          disabled={initialAttack?.directHitTargetId === c.id}
                          onPress={() => setTargetZones(previous => {
                            if (initialAttack?.directHitTargetId === c.id) return previous;
                            const next = { ...previous };
                            delete next[c.id];
                            return next;
                          })}
                          style={{ paddingHorizontal: 7, paddingVertical: 5, borderRadius: 5, borderWidth: 1, borderColor: !assignedZone ? colors.mutedForeground : colors.border, opacity: initialAttack?.directHitTargetId === c.id ? 0.4 : 1 }}
                        >
                          <Text style={{ fontSize: 9, color: !assignedZone ? colors.foreground : colors.mutedForeground }}>OUTSIDE</Text>
                        </TouchableOpacity>
                        {areaZones.map(zone => (
                          <TouchableOpacity
                            key={zone.id}
                            testID={`aoe-zone-${c.id}-${zoneTestId(zone.id)}`}
                            disabled={initialAttack?.directHitTargetId === c.id && zone.id !== nearestBlastZoneId}
                            onPress={() => setTargetZones(previous => {
                              if (initialAttack?.directHitTargetId === c.id && zone.id !== nearestBlastZoneId) return previous;
                              return { ...previous, [c.id]: zone.id };
                            })}
                            style={{ paddingHorizontal: 7, paddingVertical: 5, borderRadius: 5, borderWidth: 1, borderColor: assignedZone?.id === zone.id ? colors.primary : colors.border, backgroundColor: assignedZone?.id === zone.id ? colors.primary + '22' : 'transparent', opacity: initialAttack?.directHitTargetId === c.id && zone.id !== nearestBlastZoneId ? 0.4 : 1 }}
                          >
                            <Text style={{ fontSize: 9, color: assignedZone?.id === zone.id ? colors.primary : colors.mutedForeground }}>{zone.label}</Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                      {selected && renderVehicleSystemPicker(c)}
                    </View>
                  );
                }
                return (
                  <View key={c.id} testID={`aoe-target-${c.id}`} style={{ padding: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary + '18' : colors.secondary, gap: 7 }}>
                    <TouchableOpacity onPress={() => setTargets(previous => selected ? previous.filter(id => id !== c.id) : [...previous, c.id])} style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                      <Feather name={selected ? 'check-square' : 'square'} size={17} color={selected ? colors.primary : colors.mutedForeground} />
                      <Text style={{ flex: 1, fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>{c.name}</Text>
                      <Text style={{ fontSize: 10, color: colors.mutedForeground }}>HP {c.currentHp}/{c.maxHp}</Text>
                    </TouchableOpacity>
                    {selected && renderVehicleSystemPicker(c)}
                  </View>
                );
              })}
              {areaProfile?.nonBiologicalOnly && !combatants.some(c => c.race === 'robot' || c.vehicle) && (
                <Text style={{ fontSize: 10, color: colors.mutedForeground }}>This profile can only affect robot or vehicle combatants.</Text>
              )}
              <TouchableOpacity testID="aoe-apply" disabled={(!initialAttack && !areaProfile) || applyTargetIds.length === 0 || applying || vehicleCannonMissingEffects || vehicleSystemTargetMissing || directHitZoneMissing || (areaProfile ? areaZones.length === 0 : false)} onPress={() => {
                if (directHitZoneMissing) return;
                if (vehicleSystemTargetMissing) {
                  notify('Choose Vehicle Systems', 'Select a system for each vehicle affected by the blast before applying damage.');
                  return;
                }
                if (attackToApply.requiresGasChoice) {
                  notify('GM Gas Choice Required', 'Select the canister exposure and enter its GM-determined damage first.');
                  return;
                }
                const vehicleSystemTargetsForApply: Record<string, string | string[]> = {};
                for (const targetId of applyTargetIds) {
                  const target = combatants.find(candidate => candidate.id === targetId);
                  if (!target?.vehicle) continue;
                  const eligibleSystemIds = resolveVehiclePerformance(target.vehicle).systems
                    .filter(system => attackToApply.emp
                      ? isVehicleSystemElectronic(system)
                      : system.kind !== 'structure')
                    .map(system => system.id);
                  const selectedIds = [...new Set(selectedVehicleSystemIds(targetId)
                    .filter(systemId => eligibleSystemIds.includes(systemId)))];
                  if (selectedIds.length) {
                    vehicleSystemTargetsForApply[targetId] = attackToApply.emp ? selectedIds[0] : selectedIds;
                  }
                }
                submitAreaAttackOnce(applyingRef, () => {
                  setApplying(true);
                  const requestId = onApply({
                    ...attackToApply,
                    vehicleSystemTargets: vehicleSystemTargetsForApply,
                  }, applyTargetIds);
                  setPendingRequestId(requestId);
                });
              }} style={{ paddingVertical: 13, alignItems: 'center', borderRadius: colors.radius, backgroundColor: applyTargetIds.length && !applying && !vehicleSystemTargetMissing ? colors.destructive : colors.secondary, opacity: applyTargetIds.length && !applying && !vehicleSystemTargetMissing ? 1 : 0.5 }}>
                <Text style={{ fontFamily: 'Inter_700Bold', color: applyTargetIds.length && !applying && !vehicleSystemTargetMissing && !directHitZoneMissing ? '#fff' : colors.mutedForeground }}>{applying ? 'APPLYING…' : directHitZoneMissing ? 'SET A BLAST RANGE' : vehicleSystemTargetMissing ? 'CHOOSE VEHICLE SYSTEMS' : `APPLY TO ${applyTargetIds.length} TARGET${applyTargetIds.length === 1 ? '' : 'S'}`}</Text>
              </TouchableOpacity>
              <TouchableOpacity testID="aoe-cancel" onPress={close} style={{ paddingVertical: 11, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>CANCEL — APPLY NOTHING</Text>
              </TouchableOpacity>
            </ScrollView>
          )}
        </View>
      </View>
  );
  return inline ? (
    <View
      testID="combat-visualizer-area-attack-popup-layer"
      // The visualizer's root view is inset below the status area; compensate
      // for that inset so the overlay still fills the actual screen bounds.
      style={{
        position: 'absolute',
        top: -insets.top,
        left: 0,
        right: 0,
        bottom: insets.top,
        zIndex: 120,
        elevation: 80,
      }}
    >
      {panel}
    </View>
  ) : (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      {panel}
    </Modal>
  );
}

interface CombatSkillRequest {
  action: 'general' | 'healFallen' | 'completeHealFallen' | 'robotRepair';
  actionId?: string;
  label?: string;
  skill?: CombatSkillKey;
  method?: CombatSkillResolutionMethod;
  roll?: number;
  repairDice?: readonly [number, number];
  ap: number;
  rounds: number;
  spendAllRemaining?: boolean;
}

type CombatSkillOutcome = 'success' | 'failure';

/**
 * The combat-skill state reducer owns the effect of a submitted request.  This
 * sheet deliberately owns only the GM-facing selection, timing, and roll UI so
 * all AP/AC/round effects remain atomic in shared combat state.
 */
function CombatSkillModal({ visible, actor, target, effectiveSkills, customTools, currentRound, canStart, completionAction, onClose, onResolve, onUseAutomaticSuccessTool }: {
  visible: boolean;
  actor: Character | null;
  target: Character | null;
  effectiveSkills: Partial<Record<SkillType, number>>;
  customTools: readonly CustomToolProfile[];
  currentRound: number;
  canStart: boolean;
  completionAction?: TimedCombatSkillAction | null;
  onClose: () => void;
  onResolve: (request: CombatSkillRequest) => void;
  onUseAutomaticSuccessTool: (characterId: string, toolId: string, skill: SkillType) => boolean;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [selectedSkill, setSelectedSkill] = useState<CombatSkillKey>('firstAid');
  const [ap, setAp] = useState(3);
  const [rounds, setRounds] = useState(1);
  const [generalLabel, setGeneralLabel] = useState('GM skill action');
  const [outcome, setOutcome] = useState<CombatSkillOutcome | null>(null);
  const [roll, setRoll] = useState<number | null>(null);
  const [confirmAllRemaining, setConfirmAllRemaining] = useState(false);
  const [toolNotice, setToolNotice] = useState('');
  const [robotRepairOutcome, setRobotRepairOutcome] = useState<CombatSkillOutcome | null>(null);
  const [robotRepairRoll, setRobotRepairRoll] = useState<number | null>(null);
  const [robotRepairDice, setRobotRepairDice] = useState<readonly [number, number] | null>(null);
  const [robotRepairRestoredHp, setRobotRepairRestoredHp] = useState<number | null>(null);
  const [robotRepairWasCapped, setRobotRepairWasCapped] = useState(false);

  const isCompletion = !!completionAction;
  const isRobot = target?.race === 'robot';
  const isUnconscious = !!target?.isKnockedOut;
  const backendSkillOptions = target ? getHealFallenSkillOptions(target) : [];
  const skillOptions: { key: CombatSkillKey; label: string; targetLabel: string; reminder?: string; valid: boolean }[] = HEAL_FALLEN_SKILLS.map(key => {
    const option = backendSkillOptions.find(candidate => candidate.skill === key);
    return {
      key,
      label: key === 'firstAid' ? 'FIRST AID' : key.toUpperCase(),
      targetLabel: key === 'firstAid' || key === 'doctor' ? 'Living targets' : 'Robot targets',
      reminder: option?.reminder ? `Reminder only: ${option.reminder}` : undefined,
      valid: option?.allowed ?? false,
    };
  });
  const selected = skillOptions.find(option => option.key === selectedSkill) ?? skillOptions[0];
  const effectiveValue = Math.max(0, effectiveSkills[selectedSkill] ?? 0);
  const availableAutomaticTools = actor
    ? customTools.filter(tool => {
        if (tool.behavior.kind !== 'automaticSuccess' || tool.behavior.skill !== selectedSkill) return false;
        const carried = actor.inventoryItems?.find(item => item.category === 'tool' && item.itemId === tool.id);
        if (!carried || carried.quantity < 1) return false;
        if (tool.behavior.usesPerItem === null) return true;
        const uses = carried.toolUsesRemaining ?? carried.quantity * tool.behavior.usesPerItem;
        return uses > 0;
      })
    : [];
  const requestedAP = Math.max(1, ap);
  const underfunded = !!actor && requestedAP > actor.currentAP;
  const completionRound = currentRound + Math.max(rounds - 1, underfunded ? 1 : 0);
  const healFallenAPCost = actor ? getHealFallenAPCost(actor) : HEAL_FALLEN_AP_COST;
  const healFallenUnderfunded = !!actor && actor.currentAP < healFallenAPCost;
  const delayedHealStart = !isCompletion && isUnconscious && healFallenUnderfunded;
  const canResolveOutcome = isCompletion || canStart || (!delayedHealStart && isUnconscious && !!actor && !!target);
  useEffect(() => {
    if (visible) {
      setRobotRepairOutcome(null);
      setRobotRepairRoll(null);
      setRobotRepairDice(null);
      setRobotRepairRestoredHp(null);
      setRobotRepairWasCapped(false);
    }
    if (visible && completionAction?.skill) {
      setSelectedSkill(completionAction.skill);
      setOutcome(null);
      setRoll(null);
      setToolNotice('');
    }
  }, [visible, completionAction?.id, completionAction?.skill]);
  const resolveRobotRepair = (nextOutcome: CombatSkillOutcome, method: CombatSkillResolutionMethod, nextRoll?: number) => {
    if (!actor || !target || target.race !== 'robot' || target.currentHp >= target.maxHp
      || robotRepairOutcome || isCompletion) return;
    const dice: readonly [number, number] | undefined = nextOutcome === 'success'
      ? [Math.floor(Math.random() * 10) + 1, Math.floor(Math.random() * 10) + 1]
      : undefined;
    const hasTightNuts = (target.traits ?? []).some(
      trait => trait.toLowerCase().replace(/[-\s]+/g, '_') === 'tight_nuts',
    );
    const rolledHp = dice?.reduce((total, die) => total + die, 0) ?? 0;
    const repairOutcome = dice ? applyRobotRepairHealing(target, true, dice) : null;
    setRobotRepairOutcome(nextOutcome);
    setRobotRepairRoll(nextRoll ?? null);
    setRobotRepairDice(dice ?? null);
    setRobotRepairRestoredHp(repairOutcome?.restoredHp ?? null);
    setRobotRepairWasCapped(
      !!repairOutcome?.applied
      && target.currentHp + rolledHp * (hasTightNuts ? 0.5 : 1) > target.maxHp,
    );
    onResolve({
      action: 'robotRepair',
      method,
      roll: nextRoll,
      repairDice: dice,
      ap: 0,
      rounds: 1,
    });
  };
  const resolveSkill = (nextOutcome: CombatSkillOutcome, method: CombatSkillResolutionMethod, nextRoll?: number) => {
    if (!selected.valid || delayedHealStart || outcome || !canResolveOutcome || (isCompletion && completionAction?.skill !== selectedSkill)) return;
    setOutcome(nextOutcome);
    setRoll(nextRoll ?? null);
    if (!actor || !target) return;
    onResolve({
      action: isCompletion ? 'completeHealFallen' : 'healFallen',
      actionId: completionAction?.id,
      skill: selectedSkill,
      method,
      roll: nextRoll,
      ap: isCompletion ? 0 : healFallenAPCost,
      rounds: 1,
    });
  };
  const rollSkill = () => {
    const result = Math.floor(Math.random() * 100) + 1;
    resolveSkill(result <= effectiveValue ? 'success' : 'failure', 'roll', result);
  };
  const useToolForAutomaticSuccess = (tool: CustomToolProfile) => {
    if (!actor || !selected.valid || delayedHealStart || outcome || !canResolveOutcome
      || tool.behavior.kind !== 'automaticSuccess') return;
    if (!onUseAutomaticSuccessTool(actor.id, tool.id, selectedSkill)) {
      setToolNotice('This tool is no longer available in the actor’s inventory.');
      return;
    }
    setToolNotice('');
    resolveSkill('success', 'automaticSuccess');
  };
  const submitGeneralSkill = () => {
    if (!actor || !generalLabel.trim()) return;
    const request: CombatSkillRequest = {
      action: 'general',
      label: generalLabel,
      ap: requestedAP,
      rounds: Math.max(1, rounds),
    };
    if (!underfunded) {
      onResolve(request);
      return;
    }
    const message = `${generalLabel} needs ${requestedAP} AP, but ${actor.name} has ${actor.currentAP}. Spend all remaining AP? Only equipped-armor AC applies until their next turn.`;
    const confirm = () => onResolve({ ...request, spendAllRemaining: true });
    if (Platform.OS === 'web') {
      void localizedConfirm(message).then(confirmed => { if (confirmed) confirm(); });
    } else {
      Alert.alert('Underfunded GM Skill', message, [
        { text: 'Cancel', style: 'cancel' },
        { text: `Spend all ${actor.currentAP} AP`, style: 'destructive', onPress: confirm },
      ]);
    }
  };
  const submitHealFallen = () => {
    if (!actor || !target || !selected.valid || !delayedHealStart || !canStart) return;
    onResolve({
      action: 'healFallen',
      skill: selectedSkill,
      ap: actor.currentAP,
      rounds: 1,
      spendAllRemaining: true,
    });
  };
  const resetForSelection = (key: CombatSkillKey) => {
    setSelectedSkill(key);
    setOutcome(null);
    setRoll(null);
    setConfirmAllRemaining(false);
    setToolNotice('');
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View testID="combat-skill-modal-overlay" style={{ flex: 1, backgroundColor: colors.background + 'ee', justifyContent: 'flex-end' }}>
        <View testID="combat-skill-modal" style={{ backgroundColor: colors.card, borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '88%', paddingBottom: Math.max(insets.bottom, 12) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1.7 }}>{isCompletion ? 'RESOLVE HEAL FALLEN' : 'COMBAT SKILL'}</Text>
              <Text style={{ fontSize: 11, fontFamily: 'Inter_400Regular', color: colors.mutedForeground, marginTop: 2 }}>
                {actor?.name ?? 'Select an actor'} → {target?.name ?? 'select a target'}
              </Text>
            </View>
            <TouchableOpacity testID="close-combat-skill" onPress={onClose} style={{ padding: 6 }}>
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} showsVerticalScrollIndicator={false}>
            {!target ? (
              <View style={{ padding: 12, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive, backgroundColor: colors.secondary }}>
                <Text style={{ fontSize: 12, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}>Select a defender to choose a Heal Fallen target. GM-timed skills can still be started below.</Text>
              </View>
            ) : (
              <>
                <View style={{ padding: 10, gap: 3, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>TARGET TYPE</Text>
                  <Text testID="combat-skill-target-status" style={{ fontSize: 13, fontFamily: 'Inter_700Bold', color: colors.foreground }}>
                    {target.name} · {isRobot ? 'ROBOT' : 'LIVING'}
                    {isUnconscious ? ' · UNCONSCIOUS' : ''}
                  </Text>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                    Muted choices cannot affect this target type.
                  </Text>
                </View>

                <View style={{ gap: 7 }}>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>CHOOSE A SKILL</Text>
                  {isCompletion && <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>The pending action is bound to {completionAction?.skill === 'firstAid' ? 'First Aid' : completionAction?.skill?.toUpperCase()}; its skill cannot be changed.</Text>}
                  {skillOptions.map(option => {
                    const chosen = option.key === selectedSkill;
                    const selectable = option.valid && (!isCompletion || option.key === completionAction?.skill);
                    return (
                      <TouchableOpacity
                        key={option.key}
                        testID={`combat-skill-${option.key}`}
                        disabled={!selectable}
                        onPress={() => resetForSelection(option.key)}
                        style={{
                          padding: 11, borderRadius: colors.radius, borderWidth: 1,
                          borderColor: chosen && selectable ? colors.primary : colors.border,
                          backgroundColor: chosen && selectable ? colors.primary + '18' : colors.secondary,
                          opacity: selectable ? 1 : 0.38,
                        }}
                      >
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                          <Text style={{ flex: 1, fontSize: 12, fontFamily: 'Inter_700Bold', color: chosen && selectable ? colors.primary : colors.foreground }}>{option.label}</Text>
                          <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: chosen && selectable ? colors.primary : colors.mutedForeground }}>{Math.max(0, effectiveSkills[option.key] ?? 0)}%</Text>
                        </View>
                        <Text style={{ marginTop: 2, fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>{option.targetLabel}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {isUnconscious && (
                  <View testID="heal-fallen-action" style={{ gap: 7, padding: 11, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive, backgroundColor: colors.destructive + '12' }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View>
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.destructive, letterSpacing: 1 }}>HEAL FALLEN</Text>
                        <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>On success: restore exactly 1 HP and remove unconsciousness. An underfunded action revives them at the healer’s next own turn (round {currentRound + 1}).</Text>
                      </View>
                      <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.destructive }}>{healFallenAPCost} AP</Text>
                    </View>
                    {delayedHealStart && <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}>
                      Armor-only AC applies through the delayed action — Agility and unused-AP AC do not apply.
                    </Text>}
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>
                      GM prerequisite: {actor?.name ?? 'the healer'} must be in an adjacent hex to {target.name} before resolving Heal Fallen.
                    </Text>
                    {delayedHealStart && (
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>
                        Only {actor.currentAP} AP remain. Confirm below to spend all remaining AP instead.
                      </Text>
                    )}
                    {delayedHealStart && !canStart && (
                      <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}>
                        Delayed Heal Fallen requires an active tracked turn.
                      </Text>
                    )}
                  </View>
                )}

                {isRobot && (target.currentHp < target.maxHp || robotRepairOutcome) && !isCompletion && (
                  <View testID="robot-repair-hp-action" style={{ gap: 8, padding: 11, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primary + '10' }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.primary, letterSpacing: 1 }}>REPAIR ROBOT HP</Text>
                        <Text style={{ marginTop: 2, fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>One hour · successful Repair restores 2d10 HP, capped at {target.maxHp} HP. The manual allows two attempts per 24 hours; track uses as GM.</Text>
                      </View>
                      <Text testID="robot-repair-target-hp" style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: colors.foreground }}>{target.currentHp}/{target.maxHp}</Text>
                    </View>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.mutedForeground }}>
                      {target.isKnockedOut ? 'Restores HP only; use Heal Fallen separately to revive this robot.' : 'This is separate from the 1-HP Heal Fallen action.'}
                    </Text>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.foreground }}>Mechanic’s Repair: {Math.max(0, effectiveSkills.repair ?? 0)}%</Text>
                    <View style={{ flexDirection: 'row', gap: 7 }}>
                      <TouchableOpacity
                        testID="robot-repair-roll-d100"
                        disabled={!actor || !!robotRepairOutcome}
                        onPress={() => {
                          const result = Math.floor(Math.random() * 100) + 1;
                          resolveRobotRepair(result <= Math.max(0, effectiveSkills.repair ?? 0) ? 'success' : 'failure', 'roll', result);
                        }}
                        style={{ flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: !robotRepairOutcome ? colors.primary : colors.border, opacity: !robotRepairOutcome ? 1 : 0.5 }}
                      >
                        <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: !robotRepairOutcome ? colors.primaryForeground : colors.mutedForeground }}>ROLL d100 · REPAIR</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        testID="robot-repair-auto-success"
                        disabled={!actor || !!robotRepairOutcome}
                        onPress={() => resolveRobotRepair('success', 'automaticSuccess')}
                        style={{ flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, opacity: !robotRepairOutcome ? 1 : 0.4 }}
                      >
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>AUTO SUCCESS</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        testID="robot-repair-auto-failure"
                        disabled={!actor || !!robotRepairOutcome}
                        onPress={() => resolveRobotRepair('failure', 'automaticFailure')}
                        style={{ flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive, opacity: !robotRepairOutcome ? 1 : 0.4 }}
                      >
                        <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.destructive }}>AUTO FAILURE</Text>
                      </TouchableOpacity>
                    </View>
                    {robotRepairOutcome && (
                      <Text testID="robot-repair-result" style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: robotRepairOutcome === 'success' ? colors.primary : colors.destructive }}>
                        {robotRepairRoll ? `Repair check ${robotRepairRoll}: ` : 'GM ruling: '}
                        {robotRepairOutcome === 'success'
                          ? `SUCCESS · 2d10 ${robotRepairDice?.join(' + ')} = ${(robotRepairDice ?? [0, 0]).reduce((total, die) => total + die, 0)} HP · RESTORED ${robotRepairRestoredHp ?? 0} HP${(target.traits ?? []).some(trait => trait.toLowerCase().replace(/[-\s]+/g, '_') === 'tight_nuts') ? ' · TIGHT NUTS ×0.5' : ''}${robotRepairWasCapped ? ' · MAX HP CAPPED' : ''}`
                          : 'FAILURE · no HP restored'}
                      </Text>
                    )}
                  </View>
                )}

                {isUnconscious && !delayedHealStart && (
                <View style={{ padding: 11, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border, gap: 8 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>EFFECTIVE VALUE</Text>
                    <Text testID="combat-skill-effective-value" style={{ fontSize: 20, fontFamily: 'Inter_700Bold', color: selected.valid ? colors.primary : colors.mutedForeground }}>{effectiveValue}%</Text>
                  </View>
                  <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>
                    Includes tags, active effects, equipped armor, and active injury modifiers.
                  </Text>
                  {!!selected.reminder && <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>{selected.reminder}</Text>}
                  <View style={{ flexDirection: 'row', gap: 7 }}>
                    <TouchableOpacity testID="combat-skill-roll-d100" disabled={!selected.valid || !!outcome || !canResolveOutcome} onPress={rollSkill} style={{ flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: selected.valid && !outcome && canResolveOutcome ? colors.primary : colors.border, opacity: selected.valid && !outcome && canResolveOutcome ? 1 : 0.5 }}>
                      <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: selected.valid && !outcome && canResolveOutcome ? colors.primaryForeground : colors.mutedForeground }}>{isCompletion ? 'ROLL d100 · RESOLVE' : `ROLL d100 · ${healFallenAPCost} AP`}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity testID={isUnconscious ? 'heal-fallen-auto-success' : 'combat-skill-auto-success'} disabled={!selected.valid || !!outcome || !canResolveOutcome} onPress={() => resolveSkill('success', 'automaticSuccess')} style={{ flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, opacity: selected.valid && !outcome && canResolveOutcome ? 1 : 0.4 }}>
                      <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.primary }}>AUTOMATIC SUCCESS</Text>
                    </TouchableOpacity>
                    <TouchableOpacity testID="combat-skill-auto-failure" disabled={!selected.valid || !!outcome || !canResolveOutcome} onPress={() => resolveSkill('failure', 'automaticFailure')} style={{ flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive, opacity: selected.valid && !outcome && canResolveOutcome ? 1 : 0.4 }}>
                      <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.destructive }}>AUTOMATIC FAILURE</Text>
                    </TouchableOpacity>
                  </View>
                  {availableAutomaticTools.length > 0 && (
                    <View style={{ gap: 6 }}>
                      <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 0.8 }}>
                        CARRIED TOOLS · AUTOMATIC SUCCESS
                      </Text>
                      {availableAutomaticTools.map(tool => {
                        const carried = actor?.inventoryItems?.find(item => item.category === 'tool' && item.itemId === tool.id);
                        const usesPerItem = tool.behavior.kind === 'automaticSuccess' ? tool.behavior.usesPerItem : null;
                        const remainingUses = usesPerItem === null
                          ? null
                          : carried?.toolUsesRemaining ?? (carried?.quantity ?? 0) * usesPerItem;
                        return (
                          <TouchableOpacity
                            key={tool.id}
                            testID={`combat-skill-use-tool-${tool.id}`}
                            disabled={!!outcome || !canResolveOutcome || delayedHealStart}
                            onPress={() => useToolForAutomaticSuccess(tool)}
                            style={{ paddingVertical: 9, paddingHorizontal: 10, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primary + '12', opacity: !outcome && canResolveOutcome && !delayedHealStart ? 1 : 0.45 }}
                          >
                            <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.primary }}>
                              USE {tool.name.toUpperCase()} · AUTO SUCCESS{remainingUses === null ? '' : ` · ${remainingUses} USES`}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                  {toolNotice ? <Text style={{ fontSize: 10, color: colors.destructive }}>{toolNotice}</Text> : null}
                  {outcome && (
                    <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: outcome === 'success' ? colors.primary : colors.destructive }}>
                      {roll ? `Rolled ${roll}: ` : 'GM ruling: '}{outcome === 'success' ? 'SUCCESS' : 'FAILURE'}
                    </Text>
                  )}
                </View>
                )}

                {delayedHealStart && (
                  <>
                    {!confirmAllRemaining ? (
                      <TouchableOpacity
                        testID="resolve-heal-fallen"
                        disabled={!selected.valid || !actor || actor.currentAP < 1 || !canStart}
                        onPress={() => setConfirmAllRemaining(true)}
                        style={{ paddingVertical: 12, alignItems: 'center', borderRadius: colors.radius, backgroundColor: selected.valid && actor && actor.currentAP > 0 && canStart ? colors.destructive : colors.border, opacity: selected.valid && actor && actor.currentAP > 0 && canStart ? 1 : 0.5 }}
                      >
                        <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: selected.valid && actor && actor.currentAP > 0 && canStart ? colors.destructiveForeground : colors.mutedForeground }}>
                          REVIEW ALL {actor?.currentAP ?? 0} AP — START HEAL FALLEN
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <View style={{ padding: 11, gap: 8, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.destructive, backgroundColor: colors.secondary }}>
                        <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.destructive }}>Spend all {actor?.currentAP ?? 0} remaining AP?</Text>
                        <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>This action spends all remaining AP, leaves only equipped-armor AC, and applies a successful revival at the healer’s next own turn.</Text>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TouchableOpacity onPress={() => setConfirmAllRemaining(false)} style={{ flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border }}>
                            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.mutedForeground }}>CANCEL</Text>
                          </TouchableOpacity>
                          <TouchableOpacity testID="confirm-heal-fallen-all-ap" onPress={submitHealFallen} style={{ flex: 2, paddingVertical: 9, alignItems: 'center', borderRadius: colors.radius, backgroundColor: colors.destructive }}>
                            <Text style={{ fontSize: 11, fontFamily: 'Inter_700Bold', color: colors.destructiveForeground }}>SPEND ALL & START</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </>
                )}
              </>
            )}
            {!isCompletion && <>
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, letterSpacing: 1 }}>GM TIMING</Text>
              <Text style={{ fontSize: 10, fontFamily: 'Inter_400Regular', color: colors.mutedForeground }}>Set the AP spent now and the action’s duration. Long or underfunded actions use armor-only AC until the actor’s next turn.</Text>
              {!canStart && !isCompletion && <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.destructive }}>Start tracked combat first to record AP spending and round duration.</Text>}
              <TextInput
                value={generalLabel}
                onChangeText={setGeneralLabel}
                placeholder="GM action label"
                placeholderTextColor={colors.mutedForeground}
                style={{ paddingHorizontal: 10, paddingVertical: 9, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, color: colors.foreground, fontFamily: 'Inter_400Regular', fontSize: 12, backgroundColor: colors.background }}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {[
                  { label: 'AP NOW', value: requestedAP, decrement: () => setAp(value => Math.max(1, value - 1)), increment: () => setAp(value => Math.min(30, value + 1)) },
                  { label: 'ROUNDS', value: rounds, decrement: () => setRounds(value => Math.max(1, value - 1)), increment: () => setRounds(value => Math.min(20, value + 1)) },
                ].map(control => (
                  <View key={control.label} style={{ flex: 1, padding: 9, borderRadius: colors.radius, backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}>
                    <Text style={{ fontSize: 9, fontFamily: 'Inter_700Bold', color: colors.mutedForeground, textAlign: 'center', letterSpacing: 1 }}>{control.label}</Text>
                    <View style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <TouchableOpacity onPress={control.decrement} style={{ padding: 4 }}><Feather name="minus" size={15} color={colors.foreground} /></TouchableOpacity>
                      <Text style={{ fontSize: 16, fontFamily: 'Inter_700Bold', color: colors.primary }}>{control.value}</Text>
                      <TouchableOpacity onPress={control.increment} style={{ padding: 4 }}><Feather name="plus" size={15} color={colors.foreground} /></TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
              {underfunded && <Text style={{ fontSize: 10, fontFamily: 'Inter_700Bold', color: colors.destructive }}>Underfunded: {actor?.currentAP ?? 0}/{requestedAP} AP. Confirm spending all remaining AP; armor-only AC warning applies.</Text>}
              <Text style={{ fontSize: 10, fontFamily: 'Inter_600SemiBold', color: colors.primary }}>
                {completionRound > currentRound
                  ? `Action completes at ${actor?.name ?? 'the actor'}’s turn in round ${completionRound}; defense restores then.`
                  : 'This action resolves immediately in the current round; no armor-only defense penalty applies.'}
              </Text>
            </View>

            <TouchableOpacity
              testID="resolve-combat-skill"
              disabled={!generalLabel.trim() || !actor || actor.currentAP < 1 || !canStart}
              onPress={submitGeneralSkill}
              style={{ paddingVertical: 12, alignItems: 'center', borderRadius: colors.radius, backgroundColor: generalLabel.trim() && actor && actor.currentAP > 0 && canStart ? colors.primary : colors.border, opacity: generalLabel.trim() && actor && actor.currentAP > 0 && canStart ? 1 : 0.5 }}
            >
              <Text style={{ fontSize: 12, fontFamily: 'Inter_700Bold', color: generalLabel.trim() && actor && actor.currentAP > 0 && canStart ? colors.primaryForeground : colors.mutedForeground }}>
                START GM SKILL · {requestedAP} AP / {rounds} ROUND{rounds === 1 ? '' : 'S'}
              </Text>
            </TouchableOpacity>
            </>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
