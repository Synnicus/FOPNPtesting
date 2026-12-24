// ─── Primitive Types ────────────────────────────────────────────────────────────
export type DamageType = 'normal' | 'laser' | 'fire' | 'plasma' | 'explosion';
/**
 * Campaign-wide timing and initiative options that must survive portable
 * campaign exports. The fields remain optional when reading older bundles.
 */
export interface PortableCampaignStateFields {
  campaignElapsedMinutes?: number;
  vehicleMovesOnDriverTurn?: boolean;
}
export const AIMED_TARGET_ARCHETYPES = [
  'humanoid',
  'dog',
  'robot',
  'deathclaw',
  'radscorpion',
  'brahmin',
  'car',
  'militaryCar',
  'tank',
] as const;
export type AimedTargetArchetype = typeof AIMED_TARGET_ARCHETYPES[number];
export type AreaAttackKind =
  | 'explosion' | 'fragmentation' | 'concussion'
  | 'flamethrower' | 'gasInhaled' | 'gasContact'
  | 'electricity' | 'acid';
export type AreaRangeUnit = 'hex' | 'm';
export type CustomAreaDamageType = DamageType | 'radiation';
export interface CustomAreaEffect {
  id: string;
  label: string;
  kind: AreaAttackKind;
  damageType: CustomAreaDamageType;
  damageDieCount: number;
  damageDie: number;
  damageBonus: number;
  /** Maximum distance from the impact point; omitted means campaign-defined. */
  radius?: number;
  /** Minimum distance is used for effects such as fragmentation in adjacent hexes only. */
  minDistance?: number;
  /** An effect can reuse another component's roll, e.g. one-third plasma damage. */
  damageSourceEffectId?: string;
  damageMultiplier?: number;
}
export const DAMAGE_TYPE_LABELS: Record<DamageType, string> = {
  normal: 'N', laser: 'L', fire: 'F', plasma: 'P', explosion: 'E',
};
export const DAMAGE_TYPE_NAMES: Record<DamageType, string> = {
  normal: 'Normal', laser: 'Laser', fire: 'Fire', plasma: 'Plasma', explosion: 'Explosion',
};

export type WeaponCategory = 'smallGuns' | 'bigGuns' | 'energyWeapons' | 'meleeWeapons' | 'unarmed' | 'throwing' | 'minesTraps' | 'natural';
export type BuiltInCombatVoiceProfileId =
  | 'humanMale' | 'humanFemale' | 'ghoulMale' | 'ghoulFemale'
  | 'superMutant' | 'feralGhoul' | 'deathclaw' | 'genericBeast' | 'genericBeastSmall' | 'dog'
  | 'smallRobot' | 'largeRobot' | 'insectoidSerpentine' | 'brahmin';
/** Built-in voice IDs plus campaign-local custom profile IDs. */
export type CombatVoiceProfileId = BuiltInCombatVoiceProfileId | (string & {});
export interface CustomCombatVoiceProfile {
  id: string;
  label: string;
  description: string;
  hitAudioDataUri: string;
  downAudioDataUri: string;
}
export type BuiltInCombatWeaponSoundProfileId =
  | 'akRifle' | 'assaultRifle' | 'battleRifle' | 'huntingRifle' | 'sniperRifle'
  | 'lightPistol' | 'heavyPistol' | 'revolver' | 'smg'
  | 'pumpShotgun' | 'automaticShotgun' | 'heavyMachineGun' | 'minigun'
  | 'grenadeLauncher' | 'mortar' | 'rocketLauncher' | 'flamethrower'
  | 'laserPistol' | 'laserRifle' | 'plasmaPistol' | 'plasmaRifle'
  | 'pulseEnergy' | 'gaussEnergy' | 'specialEnergy' | 'heavyEnergy'
  | 'primitiveProjectile' | 'airGun' | 'waterJet'
  | 'blade' | 'blunt' | 'unarmed' | 'natural' | 'laser' | 'blast' | 'throw';
/** Built-in weapon sound IDs plus campaign-local custom profile IDs. */
export type CombatWeaponSoundProfileId = BuiltInCombatWeaponSoundProfileId | (string & {});
export interface CustomCombatWeaponSoundProfile {
  id: string;
  label: string;
  audioDataUri: string;
  /** Measured playable duration, in milliseconds. Optional for older campaigns. */
  durationMs?: number;
}
export interface WeaponAttackModes {
  single: boolean;
  targeted: boolean;
  burst: boolean;
}
export type ArmorSlot = 'body' | 'helmet';
export type ConsumableCategory = 'chem' | 'medical' | 'food' | 'drink' | 'poison' | 'other';
export type CharacterType = 'pc' | 'npc';
export type VehicleCategory =
  | 'car' | 'truck' | 'motorcycle' | 'boat' | 'aircraft' | 'apc' | 'tank' | 'trailer' | 'artillery';
export type VehicleCombatSoundProfileId = VehicleCategory;
export type VehicleSystemKind = 'structure' | 'engine' | 'controls' | 'drive' | 'tire' | 'tread' | 'weapon' | 'other';
export type RaceType =
  | 'human' | 'ghoul' | 'superMutant' | 'halfMutant' | 'robot'
  | 'deathclaw' | 'dog' | 'molerat' | 'yaoguai'
  | 'radscorpion' | 'centaur' | 'floater' | 'brahmin' | 'customRace';
export type PositionType = 'standing' | 'crouching' | 'prone';
export type BestiaryCategory = 'human' | 'ghoul' | 'mutant' | 'robot' | 'beast' | 'custom';
export type SkillType =
  | 'smallGuns' | 'bigGuns' | 'energyWeapons' | 'meleeWeapons' | 'unarmed' | 'throwing'
  | 'firstAid' | 'doctor' | 'sneak' | 'lockpick' | 'steal' | 'traps'
  | 'science' | 'repair' | 'speech' | 'barter' | 'gambling' | 'outdoorsman' | 'pilot';

export type RuleAttackMode = 'single' | 'targeted' | 'burst';
export type RuleTagAppliesTo = 'weapon' | 'armor' | 'both';
export type CustomPerkCategory = 'combat' | 'defense' | 'utility' | 'social' | 'survival' | 'racial';
export type CustomRuleEffectKind =
  | 'toHit'
  | 'damage'
  | 'radiationExposure'
  | 'range'
  | 'attackApDiscount'
  | 'reloadAp'
  | 'magazineMultiplier'
  | 'skillBonus'
  | 'specialBonus'
  | 'armorClass'
  | 'damageResistance'
  | 'radiationResistance'
  | 'poisonResistance'
  | 'maxAP'
  | 'maxHP'
  | 'ignoreDT'
  | 'criticalChance'
  | 'criticalDamageMultiplier'
  | 'criticalOnLuckRoll'
  | 'automaticCritical';

export interface CampaignRuleTag {
  id: string;
  label: string;
  appliesTo: RuleTagAppliesTo;
  retired?: boolean;
}

export interface CampaignRuleTagUsageCounts {
  weapons: number;
  armor: number;
  weaponMods: number;
  perkConditions: number;
}

/** A campaign-owned tag that describes a custom racial identity. */
export interface CampaignRaceTag {
  id: string;
  label: string;
}

/** Reusable campaign labels assigned to one or more built-in or custom chem profiles. */
export interface CampaignChemTag {
  id: string;
  label: string;
  chemIds: string[];
  /** Last-known profile names, retained when a custom chem profile is removed. */
  chemLabels?: Record<string, string>;
  retired?: boolean;
}

/** Named, campaign-specific character status used by perk conditions. */
export interface CampaignStatusDefinition {
  /** Stable identity; changing the name must not change references to this status. */
  id: string;
  name: string;
  description: string;
  /** Retains the display name for existing character values and perk conditions. */
  retired?: boolean;
}

export interface CampaignStatusUsageCounts {
  characters: number;
  perkConditions: number;
}

/** Mechanical profile shared by built-in races and campaign-defined races. */
export interface RaceProfile {
  id: string;
  name: string;
  description: string;
  specialMin: SPECIALStats;
  specialMax: SPECIALStats;
  specialDefault: SPECIALStats;
  naturalDR: number;
  naturalGasDR: number;
  naturalElecDR: number;
  naturalWeaponIds: string[];
  benefits: string[];
  penalties: string[];
  playable: boolean;
  perksPerLevels?: number;
  naturalACBonus: number;
  bonusHPPerLevel?: number;
  bonusMeleeDamage?: number;
  naturalProtection?: NaturalProtection;
  /** Optional target diagram; omitted legacy profiles use their inferred race type. */
  aimedTargetArchetype?: AimedTargetArchetype;
}

/** Player-created profile; stored once in the campaign and snapshotted on characters. */
export interface CustomRaceDefinition extends RaceProfile {
  id: string;
}

/** Empty conditions mean an unconditional perk. Each populated condition
 *  group is required; a group passes when any one of its listed values matches.
 *  Race matching is exact (Half-Mutant is distinct from Super Mutant), and
 *  trait requirements match traits selected on the character. */
export interface CustomRuleCondition {
  /**
   * How the selected condition groups combine. Absent/'all' (legacy behavior) requires every
   * selected group to match; 'any' needs only one selected group. Values inside a group are
   * always "any of".
   */
  matchMode?: 'all' | 'any';
  weaponTags?: string[];
  /** Last-known labels for selected rule tags, retained after definitions are removed. */
  weaponTagLabels?: Record<string, string>;
  armorTags?: string[];
  armorTagLabels?: Record<string, string>;
  attackModes?: RuleAttackMode[];
  /** Legacy actor-status conditions; retained for saved campaign compatibility. */
  statuses?: string[];
  /** The perk owner must be below this percentage of their maximum HP. */
  hpBelowPercent?: number;
  attackerRaces?: RaceType[];
  attackerRaceTags?: string[];
  attackerTraits?: string[];
  defenderRaces?: RaceType[];
  defenderRaceTags?: string[];
  defenderTraits?: string[];
  defenderWeaponTags?: string[];
  defenderWeaponTagLabels?: Record<string, string>;
  defenderArmorTags?: string[];
  defenderArmorTagLabels?: Record<string, string>;
  /** Stable campaign status IDs and normalized built-in/legacy status values. */
  defenderStatuses?: string[];
  /** Chem profile tags, including stable per-chem tags such as chem:jet. */
  defenderChemTags?: string[];
  /** Last-known labels for campaign chem tags retained after definitions are removed. */
  defenderChemTagLabels?: Record<string, string>;
}

export interface CustomRuleEffect {
  id: string;
  kind: CustomRuleEffectKind;
  value: number;
  /** Skill and SPECIAL effects can be granted once instead of remaining modifiers. */
  application?: 'ongoing' | 'oneTime';
  /** Damage type for typed damage or resistance. */
  damageType?: DamageType;
  /** When true, scale numeric value and dice count by the perk rank. */
  perRank?: boolean;
  diceCount?: number;
  dieSides?: number;
  skill?: SkillType;
  special?: keyof SPECIALStats;
  description?: string;
}

export interface CustomWeaponMod {
  id: string;
  name: string;
  description: string;
  /** False keeps this as a contextual/roleplay note with no automatic math. */
  programmatic: boolean;
  appliesToTags?: string[];
  /** Last-known labels for selected rule tags, retained after definitions are removed. */
  appliesToTagLabels?: Record<string, string>;
  effects: CustomRuleEffect[];
}

/** Target of a programmatic consumable modifier: a SPECIAL stat, derived value, or `skill:<id>`. */
export type ConsumableModTarget =
  | keyof SPECIALStats
  | 'ac' | 'ap' | 'sequence' | 'dr' | 'dt' | 'radResist' | 'poisonResist' | 'healingRate' | 'carryWeight'
  | `skill:${string}`;
export type ConsumableDurationUnit = 'rounds' | 'minutes' | 'hours';
export interface ConsumableStatModifier { target: ConsumableModTarget; value: number }
export interface ConsumableDuration { amount: number; unit: ConsumableDurationUnit }
/** One timed stage: Stage 1 is the peak, Stage 2 the crash or hangover. */
export interface ConsumableStage {
  label?: string;
  modifiers: ConsumableStatModifier[];
  duration: ConsumableDuration;
}
export interface ConsumableInstantEffects {
  /** Flat HP restored (negative harms). Added to the dice roll when both are set. */
  hpFlat?: number;
  hpDice?: { count: number; sides: number; bonus?: number };
  /** Radiation added (positive) or removed (negative). */
  radiation?: number;
  /** Poison inflicted (positive) or cured (negative). */
  poison?: number;
  ap?: number;
}
export interface ConsumableAddictionConfig {
  addictive: boolean;
  /** Base chance in percent, 0–100; Chem Reliant/Resistant modifiers still apply. */
  chance: number;
  recovery: ConsumableDuration;
  /** Penalties while the dependent character is abstaining and in withdrawal. */
  withdrawal: ConsumableStatModifier[];
}
export interface ConsumableMechanics {
  instant?: ConsumableInstantEffects;
  peak?: ConsumableStage;
  crash?: ConsumableStage;
  /** Applies the Drunk condition when used. */
  drunk?: boolean;
  addiction?: ConsumableAddictionConfig;
}

/** Campaign-defined consumable catalog entry. `mechanics` adds automated effects;
 * `effectText` stays as free-form GM notes. */
export interface CustomConsumable {
  id: string;
  name: string;
  category: ConsumableCategory;
  value: number;
  description: string;
  effectText: string;
  mechanics?: ConsumableMechanics;
  isCustom?: boolean;
}

export type CustomToolBehavior =
  | { kind: 'skillBonus'; skill: SkillType; bonus: number }
  | { kind: 'automaticSuccess'; skill: SkillType; usesPerItem: number | null };

/** Defensive bonuses granted while at least one copy of a custom tool is carried. */
export interface CustomToolDefensiveBuffs {
  damageThreshold?: Partial<Record<DamageType, number>>;
  damageResistance?: Partial<Record<DamageType, number>>;
  radiationResistance?: number;
  gasResistance?: number;
  electricityResistance?: number;
  poisonResistance?: number;
}

/** Campaign-made tool with a configured carried-skill or automatic-success effect. */
export interface CustomToolProfile {
  id: string;
  name: string;
  weight: number;
  /** Optional campaign price in Caps. */
  value?: number;
  description: string;
  behavior: CustomToolBehavior;
  defensiveBuffs?: CustomToolDefensiveBuffs;
  isCustom: true;
}

export interface CustomPerkDefinition {
  id: string;
  name: string;
  description: string;
  category: CustomPerkCategory;
  minLevel: number;
  maxRanks: number;
  requiresRace?: RaceType[];
  excludedRaces?: RaceType[];
  /** Tag requirements let campaign-made races participate without new RaceType values. */
  requiresRaceTags?: string[];
  excludedRaceTags?: string[];
  requirements?: {
    stats?: Partial<SPECIALStats>;
    skills?: Partial<CharacterSkills>;
  };
  /** Optional rule: absent/empty means the perk's effects are always active. */
  conditions?: CustomRuleCondition;
  /** Description-only perks remain visible but do not alter calculations. */
  programmatic: boolean;
  effects: CustomRuleEffect[];
  /** Built-in template mechanics retained as an explicit non-automated warning. */
  templateUnsupportedEffects?: string[];
}

// ─── SPECIAL Stats ─────────────────────────────────────────────────────────────
export interface SPECIALStats {
  strength: number;
  perception: number;
  endurance: number;
  charisma: number;
  intelligence: number;
  agility: number;
  luck: number;
}

// ─── Character Skills (19 skills) ────────────────────────────────────────────
export interface CharacterSkills {
  // Combat
  smallGuns: number;
  bigGuns: number;
  energyWeapons: number;
  meleeWeapons: number;
  unarmed: number;
  throwing: number;
  // Support
  firstAid: number;
  doctor: number;
  sneak: number;
  lockpick: number;
  steal: number;
  traps: number;
  science: number;
  repair: number;
  speech: number;
  barter: number;
  gambling: number;
  outdoorsman: number;
  pilot: number;
}

/** Numeric modifiers supplied by worn armor. Omitted keys are always zero. */
export interface ArmorEffects {
  special?: Partial<SPECIALStats>;
  skills?: Partial<CharacterSkills>;
  gasResistance?: number;
  poisonResistance?: number;
  radiationResistance?: number;
  electricityResistance?: number;
}

/** Safe compatibility default for armor created before armor effects existed. */
export const EMPTY_ARMOR_EFFECTS: ArmorEffects = {
  special: {},
  skills: {},
};

export const DEFAULT_SKILLS: CharacterSkills = {
  smallGuns: 0, bigGuns: 0, energyWeapons: 0, meleeWeapons: 0, unarmed: 0, throwing: 0,
  firstAid: 0, doctor: 0, sneak: 0, lockpick: 0, steal: 0, traps: 0,
  science: 0, repair: 0, speech: 0, barter: 0, gambling: 0, outdoorsman: 0, pilot: 0,
};

export const SKILL_LABELS: Record<SkillType, string> = {
  smallGuns: 'Small Guns', bigGuns: 'Big Guns', energyWeapons: 'Energy Weapons',
  meleeWeapons: 'Melee Weapons', unarmed: 'Unarmed', throwing: 'Throwing',
  firstAid: 'First Aid', doctor: 'Doctor', sneak: 'Sneak', lockpick: 'Lockpick',
  steal: 'Steal', traps: 'Traps', science: 'Science', repair: 'Repair',
  speech: 'Speech', barter: 'Barter', gambling: 'Gambling', outdoorsman: 'Outdoorsman',
  pilot: 'Pilot',
};

export const COMBAT_SKILLS: SkillType[] = ['smallGuns', 'bigGuns', 'energyWeapons', 'meleeWeapons', 'unarmed', 'throwing'];
export const SUPPORT_SKILLS: SkillType[] = ['firstAid', 'doctor', 'sneak', 'lockpick', 'steal', 'traps', 'science', 'repair', 'speech', 'barter', 'gambling', 'outdoorsman', 'pilot'];

// ─── Weapon ───────────────────────────────────────────────────────────────────
export interface WeaponMod {
  id: string;
  name: string;
  toHitBonus: number;
  damageBonus: number;
  rangeBonus: number;
  description: string;
}

export interface Weapon {
  id: string;
  name: string;
  category: WeaponCategory;
  /** Optional campaign-selected sound; built-in weapons use the curated profile resolver. */
  combatSoundProfileId?: CombatWeaponSoundProfileId;
  damageType: DamageType;
  damageDieCount: number;
  damageDie: number;
  damageBonus: number;
  skill: SkillType;
  burstLimit: number;
  isDoubleShot: boolean;
  magazineSize: number;
  /** Describes ammo capacity when the manual does not give a fixed round count. */
  ammoCapacityNote?: 'variesByTank';
  weight: number;
  /** Manual or campaign item price in Caps. */
  value?: number;
  minStr: number;
  rangeNormal: number;
  /** Printed maximum range while mounted on a tripod; Bracing can use this while standing. */
  tripodRange?: number;
  /** Explicit delivery when category/skill do not imply melee vs ranged. */
  attackDelivery?: 'melee' | 'ranged';
  knockdownChance: number;
  mods: string[];
  isCustom: boolean;
  /** Curated and campaign-defined classification tags; independent of skill category. */
  tags?: string[];
  /** Last-known labels for selected campaign tags, retained after definitions are removed. */
  tagLabels?: Record<string, string>;
  /** Hands required to wield (1 or 2). Undefined = infer (see data/weapons.ts helper). */
  hands?: 1 | 2;
  /** Compatible ammo type ids (data/ammo.ts). Undefined/empty = weapon doesn't use ammo types. */
  compatibleAmmo?: string[];
  /** AP cost for a single attack (manual "AP S"). Fallback: AP_COSTS.ATTACK_SINGLE. */
  apSingle?: number | null;
  /** AP cost for a targeted/aimed attack (manual "T"). null = cannot be targeted. */
  apTargeted?: number | null;
  /** AP cost for a burst attack (manual "B"). null = no burst mode. */
  apBurst?: number | null;
  /** Explicit availability of the manual's three attack modes; absent uses legacy AP-field rules. */
  attackModes?: WeaponAttackModes;
  /** Optional shared area-effect profile id. Absent on legacy/custom weapons. */
  areaAttackProfileId?: string;
  /** Optional multi-zone profile used by campaign-created explosive traps. */
  customAreaEffects?: CustomAreaEffect[];
  areaRangeUnit?: AreaRangeUnit;
  /** EMP payload: affects electronic vehicle systems only. */
  emp?: boolean;
  /** Explicitly enables this custom mine/trap's configured blast zones. */
  hasBlastRadius?: boolean;
}

// ─── Armor ────────────────────────────────────────────────────────────────────
export interface Armor {
  id: string;
  name: string;
  slot: ArmorSlot;
  // Damage Threshold (flat reduction before DR)
  dtNormal: number;
  dtLaser: number;
  dtFire: number;
  dtPlasma: number;
  dtExplosion: number;
  // Damage Resistance (% reduction applied after DT)
  drNormal: number;
  drLaser: number;
  drFire: number;
  drPlasma: number;
  drExplosion: number;
  /** Manual gas protection pair. Omitted means this armor provides none. */
  gasResistanceInhaled?: number;
  gasResistanceContact?: number;
  acBonus: number;
  weight: number;
  /** Manual or campaign item price in Caps. */
  value?: number;
  isCustom: boolean;
  /** Classification tags used by conditional custom perks. */
  tags?: string[];
  /** Last-known labels for selected campaign tags, retained after definitions are removed. */
  tagLabels?: Record<string, string>;
  /** Worn modifiers; absent on legacy/custom armor means no effect. */
  effects?: ArmorEffects;
  /** The suit includes its own helmet; a separately selected helmet is ignored. */
  integratedHelmet?: boolean;
  /** A separately selected helmet cannot be worn with this body armor. */
  prohibitsHelmet?: boolean;
  /** Helmet can only be worn with one of these body armor ids. */
  compatibleBodyArmorIds?: string[];
  /** This armor's optics negate darkness/light penalties. */
  ignoresLightPenalties?: boolean;
}

// ─── Character Perk ───────────────────────────────────────────────────────────
export interface CharacterPerk {
  perkId: string;
  rank: number;
  /** Exact custom skill/SPECIAL gains applied at each rank, for safe reversal. */
  appliedCustomPerkGrants?: CustomPerkGrant[];
  /** Name retained so owned custom perks remain identifiable after definition deletion. */
  customPerkNameSnapshot?: string;
  /** Level at which the perk was (first) taken — used so per-level HP perks
   *  (Lifegiver, Brutish Hulk) only count levels gained AFTER acquisition. */
  takenAtLevel?: number;
  /** Level at which each rank was acquired, for per-level bonuses such as Educated. */
  rankTakenAtLevels?: number[];
  /** One-time choices/modifiers are recorded on the perk so refunds remove
   * exactly the benefit that was granted, without rewriting purchased skills. */
  appliedSkillBonuses?: Partial<CharacterSkills>;
  bonusTaggedSkill?: SkillType;
  replacedTrait?: { removedTraitId: string; addedTraitId: string };
  appliedXpBonus?: number;
  levelBeforeXpBonus?: number;
}

export interface CustomPerkGrant {
  effectId: string;
  rank: number;
  kind: 'skillBonus' | 'specialBonus';
  skill?: SkillType;
  special?: keyof SPECIALStats;
  amount: number;
}

export interface CharacterPerkTracker {
  /** Manually tracked elapsed days for Fear the Reaper; the app has no clock. */
  daysElapsed?: number;
  /** Daily-use state for Divine Favor. */
  used?: boolean;
}

export interface CampaignTableEntry {
  id: string;
  name: string;
  description: string;
  /** Relative selection weight in loot tables; encounter entries remain equally likely. */
  weight: number;
  quantityMin?: number;
  quantityMax?: number;
  /** Typed catalog reference used by automated enemy loot and merchant stock. */
  itemType?: 'weapon' | 'armor' | 'ammo' | 'consumable' | 'tool' | 'currency' | 'caps';
  itemId?: string;
}

export interface CampaignLootSettings {
  /** Include the enemy's currently equipped armor and weapons in the shared drop list. */
  includeWornGear?: boolean;
  /** Use a triangular distribution inside this inclusive condition range. */
  conditionMinPercent?: number;
  conditionMaxPercent?: number;
  /** Drop a small stack of ammo compatible with each equipped firearm. */
  includeMatchingAmmo?: boolean;
  matchingAmmoQuantityMin?: number;
  matchingAmmoQuantityMax?: number;
  capsMin?: number;
  capsMax?: number;
  /** Bestiary template IDs explicitly linked to this table. */
  linkedBestiaryTemplateIds?: string[];
}

export interface CampaignTable {
  id: string;
  name: string;
  description: string;
  entries: CampaignTableEntry[];
  /** Number of item draws per loot roll. */
  rollCountMin?: number;
  rollCountMax?: number;
  lootSettings?: CampaignLootSettings;
}

export interface CampaignCurrency {
  id: string;
  name: string;
  /** Value of one unit expressed in bottle caps. */
  capsPerUnit: number;
}

export type CampaignLootItemType = NonNullable<CampaignTableEntry['itemType']>;

export interface CampaignLootDrop {
  id: string;
  sourceCharacterId: string;
  sourceName: string;
  itemType: CampaignLootItemType;
  itemId?: string;
  currencyId?: string;
  name: string;
  quantity: number;
  conditionPercent?: number;
  claimedByCharacterId?: string;
}

export interface CampaignLootBatch {
  id: string;
  sourceName: string;
  createdAt: number;
  drops: CampaignLootDrop[];
}

export interface CampaignMerchantStock {
  id: string;
  itemType: Exclude<CampaignLootItemType, 'caps'>;
  itemId: string;
  quantity: number;
  /** Price per item in the selected currency. */
  price: number;
  currencyId: string;
  conditionPercent?: number;
}

export interface CampaignMerchantShop {
  id: string;
  name: string;
  ownerName?: string;
  portraitDataUri?: string;
  barterSkill?: number;
  capsReserve?: number;
  currencyReserves?: Record<string, number>;
  stock: CampaignMerchantStock[];
}

/** Ephemeral peer-to-peer barter state; it is never written into a campaign save. */
export interface BarterOfferItem {
  itemType: CampaignLootItemType;
  itemId: string;
  quantity: number;
  conditionPercent?: number;
}

export interface CampaignBarterSession {
  id: string;
  kind: 'merchant' | 'player';
  shopId?: string;
  leftCharacterId: string;
  rightCharacterId?: string;
  leftOffer: BarterOfferItem[];
  rightOffer: BarterOfferItem[];
  leftAccepted: boolean;
  rightAccepted: boolean;
}

export interface CampaignMapMarker {
  id: string;
  name: string;
  description: string;
  /** Built-in marker icon id or an id from the map's uploaded icon repository. */
  iconId?: string;
  /** Normalized map coordinates, from 0 to 1. */
  x: number;
  y: number;
}

export interface CampaignMapMarkerIcon {
  id: string;
  name: string;
  /** Uploaded user artwork is embedded so portable campaign files remain self-contained. */
  imageDataUri: string;
}

export interface CampaignPartyMarker {
  characterId: string;
  /** Normalized map coordinates, from 0 to 1. */
  x: number;
  y: number;
}

export type GoogleMapVisibility = 'active' | 'dimmed' | 'hidden';

export interface GoogleMapLayer { id: string; name: string }

export interface GoogleMapIconCategory {
  id: string;
  name: string;
  /** Remote source URL, kept so Re-Sync can refresh the cached image. */
  href?: string;
  /** Cached offline copy of the icon. */
  imageDataUri?: string;
  /** Fallback color, #RRGGBB. */
  color: string;
}

export interface GoogleMapPlacemark {
  id: string;
  name: string;
  description: string;
  layerId: string;
  iconId?: string;
  kind: 'point' | 'line' | 'polygon';
  /** Longitude/latitude pairs. */
  coords: [number, number][];
  color?: string;
}

export interface GoogleMapDisplaySettings {
  /** Marker symbol size in screen-space multiples, independent of map zoom. */
  markerScale: number;
  /** Location label font size in screen-space multiples, independent of map zoom. */
  labelScale: number;
}

/** Geographic bounding box in degrees. */
export interface GoogleMapGeoBounds { minLon: number; maxLon: number; minLat: number; maxLat: number }

/** A block of stitched XYZ tiles (tile range x0..x1, y0..y1 at zoom z) cached offline as images. */
export interface GoogleMapMosaic {
  z: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Street map image data URI. */
  map?: string;
  /** Satellite image data URI. */
  sat?: string;
  cachedAt: number;
}

/** Fitted region plus on-demand offline imagery caches. */
export interface GoogleMapRegion {
  bounds: GoogleMapGeoBounds;
  /** Whole-region snapshot captured at import. */
  overview?: GoogleMapMosaic;
  /** High-detail "Enhance Sector" caches keyed by grid cell id such as B3. */
  sectors?: Record<string, GoogleMapMosaic>;
}

/** Imported Google My Maps data cached inside the campaign for offline use. */
export interface GoogleMyMapData {
  mid?: string;
  sourceUrl?: string;
  syncedAt: number;
  layers: GoogleMapLayer[];
  icons: GoogleMapIconCategory[];
  placemarks: GoogleMapPlacemark[];
  /** Optional per-map marker and label sizing preferences. */
  displaySettings?: GoogleMapDisplaySettings;
  /** Keys: layer id, `icon:<id>`, or placemark id. Missing = active. */
  visibility: Record<string, GoogleMapVisibility>;
  region?: GoogleMapRegion;
}

export interface CampaignMap {
  id: string;
  name: string;
  /** Present when this map was imported from Google My Maps / KML. */
  googleMap?: GoogleMyMapData;
  description: string;
  /** Whether map marker artwork follows the active interface theme accent. */
  tintMarkersToTheme?: boolean;
  /** Embedded image data makes a campaign map portable in JSON exports. */
  imageDataUri?: string;
  /** Source image dimensions keep marker coordinates aligned with the map's aspect ratio. */
  imageWidth?: number;
  imageHeight?: number;
  /** User-uploaded marker images available in this map's icon picker. */
  markerIcons?: CampaignMapMarkerIcon[];
  locations: CampaignMapMarker[];
  party: CampaignPartyMarker[];
}

// ─── Injury ───────────────────────────────────────────────────────────────────
export type InjuryLocation =
  | 'head' | 'eyes' | 'torso' | 'groin'
  | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';

export interface Injury {
  id: string;
  location: InjuryLocation;
  severity: 'minor' | 'crippled' | 'broken';
  description: string;
  toHitPenalty: number;
  skillPenalty: Partial<CharacterSkills>;
  movementPenalty: number;
  isActive: boolean;
  /** GM-editable cause; optional for legacy injuries without attribution. */
  source?: string;
  /** Campaign-clock deadline after treatment and the required 48 hours of rest. */
  recoveryAtCampaignMinute?: number;
  /** Remaining time resting before an injury treated by a doctor heals. */
  recoveryRestMinutesRemaining?: number;
}

export interface KarmaLogEntry {
  id: string;
  /** Actual signed change after applying the Fallout 3 Karma limits. */
  change: number;
  reason: string;
  createdAt: number;
}

export interface CombatLogEntry {
  id: string;
  createdAt: number;
  text: string;
  kind: 'attack' | 'damage' | 'critical' | 'action';
  attackerId?: string;
  defenderId?: string;
}

export type FactionReputationKind = 'fame' | 'infamy';

export interface FactionReputationLogEntry {
  id: string;
  kind: FactionReputationKind;
  /** Signed adjustment to the corresponding Fame or Infamy total. */
  change: number;
  reason: string;
  createdAt: number;
}

export interface FactionReputation {
  id: string;
  name: string;
  /** Legacy profile identifier; ignored and removed during normalization. */
  thresholdProfile?: string;
  fame: number;
  infamy: number;
  /** Optional role prefix shown before the automated New Vegas reputation title. */
  customTitle?: string;
  log: FactionReputationLogEntry[];
}

export interface PoisonDoseTimer {
  id: string;
  poisonType: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
  source: string;
  appliedAtCampaignMinute: number;
  nextTickAtCampaignMinute?: number;
  expiresAtCampaignMinute?: number;
  comaAtCampaignMinute?: number;
  comaEndsAtCampaignMinute?: number;
  nextEnduranceCheckAtCampaignMinute?: number;
}

interface CampaignTimedEventBase {
  id: string;
  dueAtCampaignMinute: number;
  triggered?: boolean;
}

export type CampaignTimedEvent =
  | (CampaignTimedEventBase & { kind: 'radiation-onset'; threshold: number })
  | (CampaignTimedEventBase & { kind: 'radiation-unconscious' })
  | (CampaignTimedEventBase & { kind: 'radiation-death' })
  | (CampaignTimedEventBase & { kind: 'radaway-dose'; effectId: string; dose: 1 | 2; amount: number })
  | (CampaignTimedEventBase & { kind: 'injury-recovery'; injuryId: string });

// ─── Weapon Ammo State ────────────────────────────────────────────────────────
export interface WeaponAmmoState {
  weaponId: string;
  currentAmmo: number;
  conditionBoxes: number;
  /** Loaded ammo type id (data/ammo.ts). undefined = weapon's default ammo. */
  ammoTypeId?: string;
}

export interface ArmorConditionState {
  armorId: string;
  /** Damaging hits: five hits fill one box, ten boxes maximum. */
  hitSegments: number;
}

// ─── Active Effects (chems + other temporary effects; injuries stay in Injury[]) ─
export interface ActiveEffect {
  id: string;
  kind: 'chem' | 'other';
  /** Built-in chem or campaign chem profile ID when kind === 'chem'. */
  chemId?: string;
  /** Optional authored tags; chem effects also inherit tags from their profile. */
  tags?: string[];
  /** Flavor-only poison marker; poison effects never supply combat modifiers. */
  poisonType?: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
  /** Number of times this poison type has been applied to the character. */
  poisonCount?: number;
  /** Independent dose timers are retained when same-type exposures are grouped. */
  poisonDoses?: PoisonDoseTimer[];
  /** Campaign clock deadline for this chem stage or one-shot after-effect. */
  expiresAtCampaignMinute?: number;
  /** RadAway begins reducing radiation one day after use, then again at two days. */
  radAwayStartedAtCampaignMinute?: number;
  /** HP restored by Ultra Stimpack, used by its delayed Endurance check. */
  aftershockHealingAmount?: number;
  name: string;
  /** Current stage index for multi-stage chems (jet, voodoo, ...). */
  stage?: number;
  description?: string;
  /** Structured stat modifiers currently applied by this effect. */
  statMods?: Partial<SPECIALStats>;
  hpMod?: number;
  acMod?: number;
  apMod?: number;
  drMod?: number;
  sequenceMod?: number;
  healingRateMod?: number;
  radResistMod?: number;
  poisonResistMod?: number;
  /** Skill-point deltas by skill id (custom consumables). */
  skillMods?: Record<string, number>;
  dtMod?: number;
  carryWeightMod?: number;
  /** Multi-stage custom consumables: label and snapshot of the stage that follows. */
  stageLabel?: string;
  nextStage?: Omit<Partial<ActiveEffect>, 'id' | 'nextStage'> & { stageLabel: string };
  notes?: string[];
  isActive: boolean;
}

export type AreaEffectKind = 'fire' | 'acid';
export interface NaturalProtection {
  /** Editable natural Armor Class bonus, separate from Agility and racial AC. */
  armorClass?: number;
  dtNormal: number; dtLaser: number; dtFire: number; dtPlasma: number; dtExplosion: number;
  drNormal: number; drLaser: number; drFire: number; drPlasma: number; drExplosion: number;
}

export interface VehicleSystem {
  id: string;
  name: string;
  kind: VehicleSystemKind;
  currentHp: number;
  maxHp: number;
}

export interface VehicleRepairRecord {
  id: string;
  systemId: string;
  systemName: string;
  mechanicCharacterId: string;
  mechanicName: string;
  repairSkill: number;
  checkRoll: number;
  automaticSuccess?: boolean;
  automaticSuccessToolName?: string;
  succeeded: boolean;
  repairDice: number[];
  rolledRepairHp: number;
  restoredHp: number;
  createdAt: string;
}

export interface VehicleWeaponSlot {
  id: string;
  /** Mount label, retained even when no weapon is currently assigned. */
  name: string;
  weaponId?: string;
  quantity: number;
}

/** Local-only vehicle mesh recipe; the game files stay on the player's device. */
export interface Fo3VehicleModel {
  /** Static/object record that supplies the model, when selected from a plugin. */
  formId?: number;
  /** Normalized path inside the locally loaded FO3/FNV archives. */
  meshPath: string;
  displayName: string;
  /** Multiplier applied after fitting the mesh to the vehicle footprint. */
  scale: number;
  /** Local yaw correction in degrees, applied before the token's facing. */
  rotationOffset: number;
}

export type PortraitFitMode = 'cover' | 'contain';

export interface PortraitOffset {
  x: number;
  y: number;
}

export interface CatalogPortraitSettings {
  portraitFit: PortraitFitMode;
  portraitOffset: PortraitOffset;
}

export interface CatalogPortraitSelection extends CatalogPortraitSettings {
  portrait?: string;
}

/**
 * Manual vehicle profile and persistent system condition. Vehicles do not use
 * DT; their five damage-resistance percentages apply directly to each system.
 */
export interface VehicleProfile {
  id: string;
  name: string;
  category: VehicleCategory;
  /** Stable built-in catalog identity retained after the vehicle receives a combatant ID. */
  builtInCatalogId?: string;
  /** Optional combat-audio override; unset vehicles use their category's default profile. */
  combatSoundProfileId?: VehicleCombatSoundProfileId;
  /** Optional local FO3/FNV vehicle prop; never embeds or uploads game files. */
  fo3VehicleModel?: Fo3VehicleModel;
  description: string;
  isCustom?: boolean;
  portrait?: string;
  portraitFit?: PortraitFitMode;
  portraitOffset?: PortraitOffset;
  /** Default board footprint, measured in tactical grid cells. */
  boardHexWidth?: number;
  boardHexLength?: number;
  /** Set when a failed sea-vehicle Pilot check capsizes the vessel. */
  capsized?: boolean;
  topSpeedKph: number | null;
  accelerationKphPerRound: number | null;
  brakingKphPerRound: number | null;
  turningRadiusMeters: number | null;
  rangeKm: number | null;
  passengers: string;
  carryingWeightLb: string;
  fuelCharges: number | null;
  armorClass: number;
  damageResistance: Record<DamageType, number>;
  systems: VehicleSystem[];
  mountedWeapons: string[];
  /** Structured mount assignments; optional for compatibility with older campaigns. */
  weaponSlots?: VehicleWeaponSlot[];
  enhancements: string[];
  /** Whether Nitrous tanks are installed and available for a NOz Booster. */
  nitrousTanksAvailable?: boolean;
  notes: string[];
  terrainPilotModifier: number;
  inMotion: boolean;
  /** Repair attempts stay with the individual vehicle through campaign exports. */
  repairHistory?: VehicleRepairRecord[];
}

export type VehicleTemplate = VehicleProfile;

export const EMPTY_NATURAL_PROTECTION: NaturalProtection = {
  armorClass: 0,
  dtNormal: 0, dtLaser: 0, dtFire: 0, dtPlasma: 0, dtExplosion: 0,
  drNormal: 0, drLaser: 0, drFire: 0, drPlasma: 0, drExplosion: 0,
};

export interface BestiaryAttack {
  weaponId: string;
  /** Printed attack chance from the manual. */
  hitChance: number;
  /** Printed rider such as poison, radiation, or knockdown. */
  notes?: string;
}

export interface ManualDerivedStats {
  armorClass: number;
  maxAP: number;
  sequence: number;
  criticalChance?: number;
  /** Printed/template max HP at level 1. Used as the baseline for NPC leveling. */
  baseMaxHp?: number;
}

export type CharacterInventoryCategory = 'armor' | 'ammo' | 'tool' | 'consumable' | 'currency';

/** A carried stack of non-weapon equipment. Ammunition quantity is in rounds. */
export interface CharacterInventoryItem {
  category: CharacterInventoryCategory;
  itemId: string;
  quantity: number;
  /** Character-specific price override in Caps per catalog unit. */
  priceCapsOverride?: number;
  /** Remaining charges across this stack of finite-use custom tools. */
  toolUsesRemaining?: number;
  /** Optional pounds per item, or pounds per round for ammunition. */
  weightPerUnit?: number;
  /** Ammunition can instead be weighed by box. */
  ammoWeightMode?: 'round' | 'box';
  weightPerBox?: number;
  unitsPerBox?: number;
}

/** Character-owned board artwork and miniature model settings, reused whenever placed. */
export interface CharacterBoardAppearance {
  imageDataUri?: string;
  /** Keep the custom 2D standee when local FO3/FNV 3D figures are enabled. */
  styleOverride?: boolean;
  /** Selects the 2D board icon source; the 3D standee still uses uploaded board artwork. */
  boardArtworkSource?: 'boardArtwork' | 'characterPortrait';
  /** Generated vehicle-image extrusion settings; visual only. */
  extrusionHeight?: number;
  artworkModelColor?: string;
  /** Uniform size of the 3D image standee; iconZoom controls only its 2D board icon. */
  imageScale?: number;
  /** Independent zoom for the round 2D board icon. */
  iconZoom?: number;
  /** Legacy-named crop offsets used only by the 2D board icon; ignored by the 3D standee. */
  imageOffsetX?: number;
  imageOffsetY?: number;
  /** Independent 3D image-standee bounds; these do not affect the round 2D icon. */
  standeeScaleX?: number;
  standeeScaleY?: number;
  /** Enable an independent front-direction dial for 3D standee art. */
  standeeDirectional?: boolean;
  /** Face the camera and flip a directed standee when viewed from behind; defaults on. */
  standeeBillboard?: boolean;
  /** Local yaw correction relative to the character's facing arrow. */
  standeeRotationY?: number;
  /** Local yaw correction for vehicle artwork, independent of its board-facing heading. */
  artworkRotationY?: number;
  modelDataUri?: string;
  modelFormat?: 'glb' | 'stl';
  modelName?: string;
  modelScale?: number;
  modelOffsetX?: number;
  modelOffsetY?: number;
  modelOffsetZ?: number;
  modelRotationX?: number;
  modelRotationY?: number;
  modelRotationZ?: number;
  modelColor?: string;
  baseColor?: string;
}

// ─── Character ────────────────────────────────────────────────────────────────
export type AddictionStatusId = 'dependent' | 'minorWithdrawal' | 'majorWithdrawal' | 'addictionRecovery';

/** Withdrawal/recovery stage tracked independently for each chem profile. */
export interface CharacterAddiction {
  chemId: string;
  stage: AddictionStatusId;
  /** SPECIAL penalties that apply while this dependency is in withdrawal (custom consumables). */
  withdrawalMods?: Partial<SPECIALStats>;
  /** Last-known profile name for causes whose custom chem is no longer available. */
  lastKnownChemName?: string;
  /** The clock starts only when the character's supply ends. */
  withdrawalStartedAtCampaignMinute?: number;
  /** Consecutive hourly Endurance checks during addiction recovery. */
  recoverySuccesses?: number;
  recoveryFailures?: number;
  nextRecoveryCheckAtCampaignMinute?: number;
}

/** Look chosen in the 3D Character Creator (local Fallout 3 / New Vegas assets only). */
export interface Fo3Appearance {
  /** NPC_/CREA preset form ID the look started from. */
  presetFormId?: number;
  /** Body/skeleton family override (a key such as `deathclaw` or `human`). */
  raceKey?: string;
  /** RACE record supplying this preset's head and body model paths. */
  raceFormId?: number;
  /** Selects male MODL or female MOD3 biped models for the local mesh assembly. */
  modelGender?: 'male' | 'female';
  hairFormId?: number;
  headPartFormIds?: number[];
  hairColor?: number;
  /** Skin tint as a CSS colour string. */
  skinTone?: string;
  armorFormId?: number;
  headgearFormId?: number;
  weaponFormId?: number;
  /** Selected non-aiming idle KF path. */
  idle?: string;
  /** Extra body-part NIFs (armor, hair, headgear, weapon) resolved from the archives. */
  extraModels?: string[];
}

export interface Character {
  id: string;
  /** Present only when the character was styled in the optional 3D creator. */
  fo3Appearance?: Fo3Appearance;

  name: string;
  /** Player-selected character gender; model appearance keeps its own FO3/FNV setting. */
  gender?: 'male' | 'female' | 'nonbinary';

  type: CharacterType;

  race: RaceType;
  /** Optional combat voice override; unset characters use their race/bestiary sound profile. */
  combatSoundProfileId?: CombatVoiceProfileId;
  /** Selected campaign race profile when `race` is `customRace`. */
  customRaceId?: string;
  /** Snapshot keeps standalone character exports and orphaned profiles functional. */
  customRaceProfile?: CustomRaceDefinition;
  /** Active racial identity tags, including built-in race and creature subtype tags. */
  raceTags?: string[];
  /** Weapon IDs automatically granted by the selected custom race profile. */
  raceNaturalWeaponIds?: string[];

  level: number;

  xp: number;

  /** Character's spendable bottle-cap balance; absent on older saves means zero. */
  caps?: number;

  /** Fallout 3-style Karma total, from −1000 to +1000. */
  karma?: number;
  /** Chronological history of Karma changes and neutral actions; entries may be deleted. */
  karmaLog?: KarmaLogEntry[];
  /** Fallout: New Vegas-style faction Fame/Infamy totals, histories, and title overrides. */
  factionReputations?: FactionReputation[];

  portrait?: string;
  /** How the portrait image fits its frame ('cover' crops, 'contain' letterboxes). */

  portraitFit?: 'cover' | 'contain';
  /** Crop focus when portraitFit is 'cover': 0–1 in each axis (0.5 = centered). */

  portraitOffset?: { x: number; y: number };
  /** Board-only art and model configuration; independent of the character-sheet portrait. */
  boardAppearance?: CharacterBoardAppearance;
  /** Present when this saved NPC-shaped combat record is a persistent vehicle. */
  vehicle?: VehicleProfile;
  /** Combat round in which this vehicle already took its vehicle turn. */
  vehicleTurnSpentRound?: number;
  /** Crew assignments belong to this deployed vehicle, not its reusable template. */
  vehicleCrew?: {
    pilotCharacterId?: string;
    gunnerCharacterId?: string;
    /** Vehicle weapon mount IDs available to the assigned gunner. */
    gunnerWeaponSlotIds?: string[];
    /** Passenger slots are numbered from 1 and sized from the vehicle's printed passenger capacity. */
    passengerCharacterIds?: Record<string, string>;
    /** Crew who have declared restraints before a crash. */
    restrainedCharacterIds?: string[];
  };
  /** True after a sea-vehicle capsize until the character reaches safety. */
  isSwimming?: boolean;
  /** Full turns spent escaping a wreck; help from an ally can clear this early. */
  wreckageEscape?: { vehicleCharacterId: string; roundsRemaining: number; brokenLimb: boolean };
  /** A placed mine or trap represented as a persistent combat-only combatant. */
  combatDevice?: {
    kind: 'mine' | 'trap';
    weaponId: string;
    ownerCharacterId: string;
    status: 'armed' | 'disarmed' | 'triggered';
  };
  /** Trait ids from data/traits.ts — chosen at creation; max 2, never more. */

  traits?: string[];
  /** Night Person's explicitly selected period. Older saves leave this unset;
   * its effective value is day only when Night Person is selected. */

  nightPersonPeriod?: 'day' | 'night';

  // SPECIAL

  special: SPECIALStats;

  // Derived

  maxHp: number;

  currentHp: number;
  /** Accumulated radiation exposure. This never modifies HP automatically. */
  accumulatedRadiation?: number;
  /** Campaign-local clock events and recovery timing; omitted on legacy saves. */
  campaignTimeEvents?: CampaignTimedEvent[];
  /** A character can explicitly rest to receive the manual's faster natural healing rate. */
  isResting?: boolean;
  lastNaturalHealingAtCampaignMinute?: number;
  /** Temporary incapacity caused by a campaign-clock poison event. */
  campaignTimeKnockedOutUntilMinute?: number;
  /** Unused absorbed radiation points carried toward the next optional ghoul-healing point. */
  ghoulRadiationHealingRemainder?: number;

  armorClass: number;

  tempAC: number;

  maxAP: number;

  currentAP: number;

  position: PositionType;

  sequence: number;
  /** Printed NPC values that take precedence over SPECIAL-derived base values. */

  manualDerivedStats?: ManualDerivedStats;
  /** Bestiary humanoids derive AC like PCs while retaining other printed derived stats. */
  usesDerivedArmorClass?: boolean;

  // Skills

  skills: CharacterSkills;

  taggedSkills: SkillType[];

  unspentSkillPoints: number;

  // Perks

  perks: CharacterPerk[];
  /** Manual counters and daily-use state for perks that need GM tracking. */
  perkTrackers?: Record<string, CharacterPerkTracker>;
  /** Break the Rules: the next successfully spent perk point ignores normal
   * level, SPECIAL, skill, prerequisite, and race requirements. */

  breakTheRulesPending?: boolean;

  // Elemental resistances (base, before armor)

  radiationResistance: number;

  gasResistance: number;
  /** Optional split values; old saves use gasResistance for both exposures. */

  gasResistanceSecondary?: number;

  electricityResistance: number;
  /** Base poison resistance. Legacy saves are normalized to zero. */

  poisonResistance?: number;

  // Equipment

  equippedWeaponId?: string;
  /** Dual-wield hand slots (weapon ids). A two-handed weapon occupies both.
   *  When absent, fall back to equippedWeaponId in the right hand. */

  leftHandWeaponId?: string;

  rightHandWeaponId?: string;
  /** Unique carried weapon profile ids, including equipped weapons. */

  inventoryWeaponIds?: string[];
  /** Physical copy count per weapon profile; omitted entries mean one copy. */
  inventoryWeaponCounts?: Record<string, number>;
  /** Optional character-specific Cap price overrides for carried weapon profiles. */
  inventoryWeaponPriceOverrides?: Record<string, number>;
  /** Carried armor, reserve ammunition, tools, and consumables. */
  inventoryItems?: CharacterInventoryItem[];
  /** Weapon profiles already provisioned with their initial NPC reserve ammo. */
  npcAmmoProvisionedWeaponIds?: string[];

  equippedBodyArmorId?: string;

  equippedHelmetId?: string;
  /** A separate worn gas mask; it grants inhaled-gas protection without occupying the helmet slot. */
  wearingGasMask?: boolean;

  armorConditionStates?: ArmorConditionState[];
  weaponAmmoStates: WeaponAmmoState[];
  /** Printed creature attacks, kept separate from carried/held equipment. */

  naturalAttacks?: BestiaryAttack[];
  /** Source template for a spawned manual bestiary creature. */

  bestiaryTemplateId?: string;
  /** XP awarded for defeating this manual bestiary creature. */

  xpValue?: number;

  // Status

  injuries: Injury[];
  /** Temporary effects (chems etc.) — merged with injuries in the Effects UI. */

  effects?: ActiveEffect[];

  isKnockedOut: boolean;

  knockOutRoundsLeft: number;
  /** Timed combat skill actions remove Agility and unused-AP AC until this
   * combatant's next own turn begins. */
  combatDefenseSuppressed?: boolean;
  /** A Heal Fallen success grants no AP through this combat round; the normal
   * turn-start refresh is permitted only in the following round. */
  revivedNoAPUntilRound?: number;
  /** Fire/acid and similar hazards tick at the end of this combatant's turn. */

  conditions: string[];
  /** Per-chem withdrawal/recovery stages; one current stage per chem profile. */
  addictions?: CharacterAddiction[];

  // Biography / notes

  biography?: string;
  // Built-in natural DT/DR (for characters that don't rely on armor)

  naturalProtection?: NaturalProtection;
  // Character storage — stored characters are hidden from combat operations

  inStorage?: boolean;

  gasResistanceInhaled?: number;

  gasResistanceContact?: number;

  areaEffects?: TimedAreaEffect[];
}

// ─── Bestiary Template ────────────────────────────────────────────────────────
export interface BestiaryTemplate {
  id: string;
  name: string;
  category: BestiaryCategory;
  /** Explicit biological race for built-in templates where category is broader than race. */
  race?: RaceType;
  /** Additional racial identity tags, such as the Feral Ghoul subtype. */
  raceTags?: string[];
  description?: string;
  /** Optional campaign voice override; omitted profiles keep their existing inferred default. */
  combatSoundProfileId?: CombatVoiceProfileId;
  isCustom?: boolean;
  /** Default loot table inherited from a built-in Raider, mutant, or ghoul profile. */
  defaultLootTableId?: string;

  special: SPECIALStats;
  maxHp: number;
  armorClass: number;
  /** Derive AC from Agility, natural AC, equipment, and effects instead of printed AC. */
  usesDerivedArmorClass?: boolean;
  maxAP: number;
  sequence: number;
  xpValue?: number;
  criticalChance?: number;

  skills: CharacterSkills;

  equippedWeaponId?: string;
  naturalAttacks?: BestiaryAttack[];
  /** Carried weapons incl. the equipped one — sidearms / melee / throwables. */
  inventoryWeaponIds?: string[];
  equippedBodyArmorId?: string;
  equippedHelmetId?: string;

  radiationResistance: number;
  gasResistance: number;
  /** Second number in the manual's printed GR X/Y rating. */
  gasResistanceSecondary?: number;
  electricityResistance: number;
  /** Base poison resistance. Legacy templates are normalized to zero. */
  poisonResistance?: number;

  // Built-in natural DT/DR for creatures that don't rely on armor
  naturalProtection?: NaturalProtection;

  portrait?: string;
  portraitFit?: PortraitFitMode;
  portraitOffset?: PortraitOffset;
}

// ─── Initiative Entry ─────────────────────────────────────────────────────────
export interface InitiativeEntry {
  id: string;
  characterId?: string;
  /** Vehicle initiative slots are resolved after all character turns. */
  turnKind?: 'vehicle';
  /** Vehicles are ordered by the initiative value of their assigned driver. */
  driverInitiative?: number;
  /** False when no tracked character is assigned as this vehicle's driver. */
  hasAssignedDriver?: boolean;
  name: string;
  initiative: number;
  sequence: number;
  currentAP: number;
  maxAP: number;
  currentHp: number;
  maxHp: number;
  armorClass: number;
  tempAC: number;
  position: PositionType;
  hasActed: boolean;
  isActive: boolean;
}

export interface TimedAreaEffect {
  id: string;
  kind: AreaEffectKind;
  name: string;
  /** Legacy finite effects may still carry a countdown. Manual fire/acid persist until removed. */
  roundsLeft?: number;
  persistent?: boolean;
  /** Fire is removed only after its final 1d6 tick during the extinguishing turn. */
  removeAfterTick?: boolean;
  damageDieCount: number;
  damageDie: number;
  damageBonus: number;
  damageType: DamageType;
  notes?: string[];
}
