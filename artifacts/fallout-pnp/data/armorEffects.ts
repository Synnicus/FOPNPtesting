/**
 * Pure armor-effect aggregation and sheet resolver.  It deliberately has no
 * React, storage, or catalogue dependency: callers provide the armor list.
 */
import type { Armor, ArmorEffects, CharacterAddiction, CharacterSkills, CustomToolDefensiveBuffs, ManualDerivedStats, RaceProfile, SPECIALStats } from '../context/types.ts';
import {
  applyImmediateTraitSpecial,
  applyNightPersonSpecial,
  calculateCarryWeight,
  calculateMaxActionPoints,
  calculateNaturalArmorClass,
  calculateRebasedEffectiveSkills,
  calculateSequence,
} from './effectiveRules.ts';
import { calcBaseSkills } from './derived.ts';
import { computeConditionModifiers } from './conditions.ts';
import { UNCONDITIONAL_ARMOR_CLASS_PERKS } from './unconditionalArmorClassPerks.ts';
import {
  ghoulRadiationHealingDivisor,
  hardcoreRadiationRule,
  isRadiationResistanceLocked,
  isRadiationSicknessImmune,
  perkPoisonResistanceBonus,
  perkRadiationResistanceBonus,
  type GhoulRadiationHealingOption,
} from './radiation.ts';
import { getRaceById } from './races.ts';
import { wornArmor } from './armorCondition.ts';
import type { ArmorConditionState } from '../context/types.ts';

const SPECIAL_KEYS: (keyof SPECIALStats)[] = [
  'strength', 'perception', 'endurance', 'charisma', 'intelligence', 'agility', 'luck',
];
const RESISTANCE_KEYS = [
  'gasResistance', 'poisonResistance', 'radiationResistance', 'electricityResistance',
] as const;

export const POWER_ARMOR_HELMET_ID = 'power_helmet';

export function hasGasMaskProtection(character: {
  wearingGasMask?: boolean;
  equippedHelmetId?: string;
}): boolean {
  return character.wearingGasMask === true || character.equippedHelmetId === POWER_ARMOR_HELMET_ID;
}

export const EMPTY_ARMOR_EFFECTS: Required<Pick<ArmorEffects, 'special' | 'skills'>> & ArmorEffects = {
  special: {},
  skills: {},
};

export interface ArmorEffectSource {
  armorId: string;
  armorName: string;
  slot: 'body' | 'helmet';
  effects: ArmorEffects;
}

export interface AggregatedArmorEffects {
  special: Partial<SPECIALStats>;
  skills: Partial<CharacterSkills>;
  gasResistance: number;
  poisonResistance: number;
  radiationResistance: number;
  electricityResistance: number;
  /** Individual, unmodified contributions for display/audit use. */
  sources: ArmorEffectSource[];
}

function numeric(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/** Adds worn body and helmet effects without modifying either armor object. */
export function aggregateArmorEffects(
  bodyArmor?: Armor | null,
  helmet?: Armor | null,
): AggregatedArmorEffects {
  const result: AggregatedArmorEffects = {
    special: {},
    skills: {},
    gasResistance: 0,
    poisonResistance: 0,
    radiationResistance: 0,
    electricityResistance: 0,
    sources: [],
  };
  for (const armor of [bodyArmor, helmet]) {
    if (!armor) continue;
    const effects = armor.effects ?? EMPTY_ARMOR_EFFECTS;
    result.sources.push({
      armorId: armor.id,
      armorName: armor.name,
      slot: armor.slot,
      effects,
    });
    for (const key of SPECIAL_KEYS) {
      const modifier = numeric(effects.special?.[key]);
      if (modifier) result.special[key] = (result.special[key] ?? 0) + modifier;
    }
    for (const [skill, modifier] of Object.entries(effects.skills ?? {})) {
      const value = numeric(modifier);
      if (value) result.skills[skill as keyof CharacterSkills] =
        (result.skills[skill as keyof CharacterSkills] ?? 0) + value;
    }
    for (const key of RESISTANCE_KEYS) result[key] += numeric(effects[key]);
  }
  return result;
}

export interface GasExposureResistanceInput {
  gasResistance?: number;
  gasResistanceInhaled?: number;
  gasResistanceContact?: number;
  wearingGasMask?: boolean;
  bodyArmor?: Armor | null;
  helmet?: Armor | null;
  helmetGasActive?: boolean;
}

/** Resolves inhaled and contact gas separately; a worn mask protects only against inhaled gas. */
export function resolveGasExposureResistances(input: GasExposureResistanceInput): {
  inhaled: number;
  contact: number;
} {
  const helmetGas = input.helmetGasActive === false ? null : input.helmet;
  const hasMaskProtection = hasGasMaskProtection({
    wearingGasMask: input.wearingGasMask,
    equippedHelmetId: input.helmet?.id,
  });
  return {
    inhaled: Math.min(100,
      numeric(input.gasResistanceInhaled ?? input.gasResistance)
      + numeric(input.bodyArmor?.gasResistanceInhaled)
      + numeric(helmetGas?.gasResistanceInhaled)
      + (hasMaskProtection ? 100 : 0)),
    contact: Math.min(100,
      numeric(input.gasResistanceContact ?? input.gasResistance)
      + numeric(input.bodyArmor?.gasResistanceContact)
      + numeric(helmetGas?.gasResistanceContact)),
  };
}

export interface ArmorResolverInput {
  special: SPECIALStats;
  skills: CharacterSkills;
  taggedSkills?: readonly string[];
  traits?: readonly string[];
  perks?: readonly { perkId: string; rank?: number }[];
  conditions?: readonly string[];
  addictions?: readonly CharacterAddiction[];
  effects?: readonly {
    isActive?: boolean;
    statMods?: Partial<SPECIALStats>;
    apMod?: number;
    acMod?: number;
    sequenceMod?: number;
    radResistMod?: number;
    poisonResistMod?: number;
  }[];
  raceBounds?: { min: SPECIALStats; max: SPECIALStats };
  raceDefinition?: RaceProfile;
  nightPersonPeriod?: 'day' | 'night';
  racialNaturalArmorClass?: number;
  naturalArmorClass?: number;
  manualDerivedStats?: ManualDerivedStats;
  usesDerivedArmorClass?: boolean;
  tempAC?: number;
  radiationResistance?: number;
  gasResistance?: number;
  wearingGasMask?: boolean;
  poisonResistance?: number;
  electricityResistance?: number;
  carriedToolDefensiveBuffs?: CustomToolDefensiveBuffs;
  accumulatedRadiation?: number;
  hardcoreRadiationRules?: boolean;
  raceId?: string;
  mutantGhoulRadiationRules?: boolean;
  ghoulRadiationHealingOption?: GhoulRadiationHealingOption;
  equippedBodyArmorId?: string;
  equippedHelmetId?: string;
  armorConditionStates?: readonly ArmorConditionState[];
  allArmor: readonly Armor[];
}

export interface ResolvedArmorSheet {
  bodyArmor?: Armor;
  helmet?: Armor;
  armorEffects: AggregatedArmorEffects;
  effectiveSpecial: SPECIALStats;
  effectiveSkills: CharacterSkills;
  maxAP: number;
  armorClass: number;
  /** Resolved AC before body/helmet AC, used for transparent equipment summaries. */
  armorClassWithoutEquipment: number;
  armorClassBreakdown: {
    agility: number;
    racial: number;
    trait: number;
    natural: number;
    manual: number;
    bodyArmor: number;
    helmet: number;
    temporary: number;
    effects: number;
    perks: number;
    minimum: number;
  };
  sequence: number;
  criticalChance: number;
  meleeDamage: number;
  carryWeight: number;
  gasResistance: number;
  poisonResistance: number;
  radiationResistance: number;
  electricityResistance: number;
  carriedToolDefensiveBuffs: CustomToolDefensiveBuffs;
  ignoresLightPenalties: boolean;
  radiationSicknessImmune: boolean;
  ghoulRadiationHealingDivisor: number | null;
}

function hasTrait(traits: readonly string[] | undefined, trait: string): boolean {
  return (traits ?? []).some(value => value.trim().toLowerCase().replace(/[-\s]+/g, '_') === trait);
}

function perkBonus(perks: ArmorResolverInput['perks'], id: string): number {
  return (perks ?? []).reduce((total, perk) => total + (perk.perkId === id ? numeric(perk.rank ?? 1) : 0), 0);
}

function armorClassPerkBonus(perks: ArmorResolverInput['perks']): number {
  return (perks ?? []).reduce((total, owned) => {
    const perk = UNCONDITIONAL_ARMOR_CLASS_PERKS[
      owned.perkId as keyof typeof UNCONDITIONAL_ARMOR_CLASS_PERKS
    ];
    return total + numeric(perk?.armorClassBonus) * numeric(owned.rank ?? 1);
  }, 0);
}

/** Resolves sheet values from stored character data; it never writes to it. */
export function resolveArmorAwareSheet(input: ArmorResolverInput): ResolvedArmorSheet {
  const { bodyArmor, helmet } = wornArmor({ ...input, armorConditionStates: input.armorConditionStates ? [...input.armorConditionStates] : undefined }, input.allArmor);
  const armorEffects = aggregateArmorEffects(bodyArmor, helmet);
  const fastMetabolism = hasTrait(input.traits, 'fast_metabolism');
  const racialRadiationResistance = input.raceDefinition?.naturalDR
    ?? getRaceById(input.raceId ?? '')?.naturalDR
    ?? 0;
  const baseRadiationResistance = fastMetabolism
    ? Math.max(0, numeric(input.radiationResistance) - racialRadiationResistance)
    : numeric(input.radiationResistance);
  const basePoisonResistance = fastMetabolism ? 0 : numeric(input.poisonResistance);
  const fastMetabolismRacialRadiationModifier = fastMetabolism ? racialRadiationResistance : 0;
  const radiationRules = {
    mutantGhoulRadiationRules: input.mutantGhoulRadiationRules ?? false,
    ghoulRadiationHealingOption: input.ghoulRadiationHealingOption ?? 1,
  };
  const radiationSicknessImmune = isRadiationSicknessImmune(input.raceId ?? '', radiationRules);
  const ghoulHealingDivisor = ghoulRadiationHealingDivisor(input.raceId ?? '', radiationRules);
  const radiationResistanceLocked = isRadiationResistanceLocked(input.raceId ?? '', radiationRules);

  // Trait → permanent Gain-X perk → bounded Night Person → active effects →
  // armor. This retains the existing intentional trait/perk/chem ordering.
  const withTraits = applyImmediateTraitSpecial(input.special, input.traits);
  const withPerks = { ...withTraits };
  const gainPerks: Record<keyof SPECIALStats, string> = {
    strength: 'gain_strength', perception: 'gain_perception', endurance: 'gain_endurance',
    charisma: 'gain_charisma', intelligence: 'gain_intelligence', agility: 'gain_agility', luck: 'gain_luck',
  };
  for (const key of SPECIAL_KEYS) withPerks[key] += perkBonus(input.perks, gainPerks[key]);
  const nightPerson = applyNightPersonSpecial(
    withPerks, input.traits, hasTrait(input.traits, 'night_person') ? input.nightPersonPeriod ?? 'day' : undefined, input.raceBounds,
  );
  const effectiveSpecial = { ...nightPerson };
  const conditionStats = computeConditionModifiers({
    conditions: [...(input.conditions ?? [])],
    addictions: input.addictions ? [...input.addictions] : undefined,
  }).statMods;
  let apMod = 0;
  let acMod = 0;
  let sequenceMod = 0;
  let radEffectMod = 0;
  let poisonEffectMod = 0;
  for (const key of SPECIAL_KEYS) effectiveSpecial[key] += numeric(conditionStats[key]);
  for (const effect of input.effects ?? []) {
    if (effect.isActive === false) continue;
    for (const key of SPECIAL_KEYS) effectiveSpecial[key] += numeric(effect.statMods?.[key]);
    apMod += numeric(effect.apMod);
    acMod += numeric(effect.acMod);
    sequenceMod += numeric(effect.sequenceMod);
    radEffectMod += numeric(effect.radResistMod);
    poisonEffectMod += numeric(effect.poisonResistMod);
  }
  if (input.hardcoreRadiationRules && !radiationSicknessImmune) {
    const radiationMods = hardcoreRadiationRule(input.accumulatedRadiation ?? 0).statMods;
    for (const [key, modifier] of Object.entries(radiationMods)) {
      effectiveSpecial[key as keyof SPECIALStats] += numeric(modifier);
    }
  }
  for (const key of SPECIAL_KEYS) effectiveSpecial[key] = Math.max(1, effectiveSpecial[key] + (armorEffects.special[key] ?? 0));

  const effectiveSkills = calculateRebasedEffectiveSkills<CharacterSkills>({
    savedSkills: input.skills,
    savedBaseSkills: calcBaseSkills(input.special),
    effectiveBaseSkills: calcBaseSkills(effectiveSpecial),
    options: { traits: input.traits, perks: input.perks, conditions: input.conditions, taggedSkills: input.taggedSkills, includeTagBonus: true },
  });
  for (const key of Object.keys(effectiveSkills) as (keyof CharacterSkills)[]) {
    effectiveSkills[key] = Math.max(0, effectiveSkills[key] + (armorEffects.skills[key] ?? 0));
  }

  const bodyArmorAC = numeric(bodyArmor?.acBonus);
  const helmetAC = numeric(helmet?.acBonus);
  const armorAC = bodyArmorAC + helmetAC;
  const sequencePerk = perkBonus(input.perks, 'earlier_sequence') * 2;
  const manual = input.manualDerivedStats;
  const baseAP = calculateMaxActionPoints(input.special.agility, input.traits);
  const baseAC = calculateNaturalArmorClass(input.special.agility, input.traits, input.racialNaturalArmorClass);
  const baseSequence = calculateSequence(input.special.perception, input.traits);
  const maxAP = manual
    ? manual.maxAP + calculateMaxActionPoints(effectiveSpecial.agility, input.traits) - baseAP
      + perkBonus(input.perks, 'action_boy_girl') + apMod
    : calculateMaxActionPoints(effectiveSpecial.agility, input.traits)
      + perkBonus(input.perks, 'action_boy_girl') + apMod;
  const effectiveNaturalAC = calculateNaturalArmorClass(effectiveSpecial.agility, input.traits, input.racialNaturalArmorClass);
  const manualAC = manual && !input.usesDerivedArmorClass ? manual.armorClass - baseAC : 0;
  const naturalAC = numeric(input.naturalArmorClass);
  const temporaryAC = numeric(input.tempAC);
  const perkAC = armorClassPerkBonus(input.perks);
  const rawArmorClass = effectiveNaturalAC + manualAC + naturalAC + armorAC + temporaryAC + acMod + perkAC;
  const minimumACAdjustment = Math.max(0, -rawArmorClass);
  const armorClass = rawArmorClass + minimumACAdjustment;
  const agilityAC = hasTrait(input.traits, 'kamikaze') ? 0 : effectiveSpecial.agility;
  const racialAC = numeric(input.racialNaturalArmorClass);
  const traitAC = effectiveNaturalAC - agilityAC - racialAC;
  const sequence = manual
    ? manual.sequence + calculateSequence(effectiveSpecial.perception, input.traits) - baseSequence
      + sequencePerk + sequenceMod
    : calculateSequence(effectiveSpecial.perception, input.traits, sequencePerk) + sequenceMod;
  return {
    bodyArmor,
    helmet,
    armorEffects,
    effectiveSpecial,
    effectiveSkills,
    maxAP: Math.max(1, maxAP),
    armorClass: Math.max(0, armorClass),
    armorClassWithoutEquipment: Math.max(0, armorClass - armorAC),
    armorClassBreakdown: {
      agility: agilityAC,
      racial: racialAC,
      trait: traitAC,
      natural: naturalAC,
      manual: manualAC,
      bodyArmor: bodyArmorAC,
      helmet: helmetAC,
      temporary: temporaryAC,
      effects: acMod,
      perks: perkAC,
      minimum: minimumACAdjustment,
    },
    sequence: Math.max(0, sequence),
    criticalChance: Math.max(0, manual?.criticalChance ?? Math.floor(effectiveSpecial.luck / 2)),
    meleeDamage: Math.max(1, effectiveSpecial.strength - 5),
    carryWeight: calculateCarryWeight(effectiveSpecial.strength, input.traits),
    carriedToolDefensiveBuffs: input.carriedToolDefensiveBuffs ?? {},
    gasResistance: clamp(
      numeric(input.gasResistance) + armorEffects.gasResistance
        + (hasGasMaskProtection(input) ? 100 : 0)
        + numeric(input.carriedToolDefensiveBuffs?.gasResistance),
      0,
      100,
    ),
    poisonResistance: clamp(
      basePoisonResistance + poisonEffectMod + armorEffects.poisonResistance
        + perkPoisonResistanceBonus(input.perks)
        + numeric(input.carriedToolDefensiveBuffs?.poisonResistance),
      0,
      100,
    ),
    radiationResistance: radiationResistanceLocked ? 100 : clamp(
      (ghoulHealingDivisor !== null ? 0 : baseRadiationResistance + fastMetabolismRacialRadiationModifier)
        + (hasTrait(input.traits, 'glowing_one') ? 50 : 0)
        + radEffectMod
        + armorEffects.radiationResistance
        + numeric(input.carriedToolDefensiveBuffs?.radiationResistance)
        + perkRadiationResistanceBonus(input.perks),
      0,
      100,
    ),
    electricityResistance: clamp(
      numeric(input.electricityResistance) + armorEffects.electricityResistance
        + numeric(input.carriedToolDefensiveBuffs?.electricityResistance),
      0,
      100,
    ),
    ignoresLightPenalties: Boolean(bodyArmor?.ignoresLightPenalties || helmet?.ignoresLightPenalties),
    radiationSicknessImmune,
    ghoulRadiationHealingDivisor: ghoulHealingDivisor,
  };
}