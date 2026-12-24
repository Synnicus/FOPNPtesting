import {
  COMBAT_SKILLS, SUPPORT_SKILLS,
  type ActiveEffect, type Armor, type ArmorConditionState, type Character, type CharacterAddiction,
  type CharacterInventoryItem, type CharacterPerk, type CombatVoiceProfileId, type CustomCombatVoiceProfile, type CustomPerkDefinition,
  type CampaignStatusDefinition, type CharacterPerkTracker, type CustomRaceDefinition, type FactionReputation, type Fo3Appearance, type Injury, type KarmaLogEntry,
  type NaturalProtection, type PositionType, type RaceType, type SkillType, type SPECIALStats,
  type Weapon, type WeaponAmmoState, type CharacterBoardAppearance,
} from '../context/types.ts';
import { calcBaseAC, calcBaseSkills, calcMaxAP, calcMaxHP, calcSequence, levelForXP, xpForLevel } from './derived.ts';
import { calculatePerkCadence, calculateSkillPointsPerLevel, calculateTagSkillRules, calculateTotalSkillPointPool } from './effectiveRules.ts';
import { breakTheRulesPendingAfterPurchase } from './breakTheRules.ts';
import { MAX_TRAITS, canTakeTrait, getTraitById } from './traits.ts';
import { canTakePerk, getPerkById } from './perks.ts';
import {
  customPerkAsPerk, reverseCustomPerkOneTimeGrants, reverseCustomPerkOneTimeGrantsAboveRank,
  syncCustomPerkOneTimeGrants,
} from './customRules.ts';
import { getCharacterRaceDefinition, getRaceTagsForSelection, RACES } from './races.ts';
import { permanentIntelligence, recomputeCharacterDerived } from './recomputeDerived.ts';
import { canChangeSkillTag, reconcileUnspentSkillPoints } from './skillAdvancement.ts';
import { assetLengthFromId } from './multiplayerSync.ts';
import { getAllConditionDefinitions, isCharacterAddictionList } from './conditions.ts';
import { isFactionReputationList } from './factionReputation.ts';
import { isKarmaLogEntry, normalizeKarmaFields } from './karma.ts';
import { isInjuryLocation, isInjurySeverity } from './injuries.ts';
import { COMBAT_VOICE_PROFILES } from './combatSoundProfiles.ts';
import { isBoardModel, isCharacterBoardAppearance } from './tacticalBoard.ts';
import { jsonUtf8ByteLength } from './utf8Chunks.ts';

const ALL_SKILLS: SkillType[] = [...COMBAT_SKILLS, ...SUPPORT_SKILLS];

/** Equipment slots a player may re-equip from what the character already carries. */
export interface PlayerEquipmentEdit {
  equippedWeaponId?: string | null;
  leftHandWeaponId?: string | null;
  rightHandWeaponId?: string | null;
  equippedBodyArmorId?: string | null;
  equippedHelmetId?: string | null;
  wearingGasMask?: boolean;
}

export interface PlayerInventoryEdit {
  items?: CharacterInventoryItem[];
  weaponIds?: string[];
  weaponCounts?: Record<string, number>;
  weaponPriceOverrides?: Record<string, number>;
  weaponAmmoStates?: WeaponAmmoState[];
  armorConditionStates?: ArmorConditionState[];
}

export interface PlayerStatusEdit {
  conditions?: string[];
  injuries?: Injury[];
  effects?: ActiveEffect[];
  addictions?: CharacterAddiction[];
  isKnockedOut?: boolean;
  knockOutRoundsLeft?: number;
  position?: PositionType;
}

export interface PlayerCharacterEditIntent {
  id: string;
  characterId: string;
  /** A first-time character creation request; accepted only while the sender has no assignment. */
  create?: true;
  name?: string;
  gender?: 'male' | 'female' | 'nonbinary';
  race?: RaceType;
  customRaceId?: string | null;
  combatSoundProfileId?: CombatVoiceProfileId | null;
  level?: number;
  xp?: number;
  special?: SPECIALStats;
  currentHp?: number;
  accumulatedRadiation?: number;
  radiationResistance?: number;
  gasResistance?: number;
  gasResistanceSecondary?: number | null;
  gasResistanceInhaled?: number | null;
  gasResistanceContact?: number | null;
  electricityResistance?: number;
  poisonResistance?: number;
  naturalProtection?: NaturalProtection | null;
  skills?: Partial<Record<SkillType, number>>;
  taggedSkills?: SkillType[];
  traits?: string[];
  nightPersonPeriod?: 'day' | 'night';
  perks?: { perkId: string; rank: number; bonusTaggedSkill?: SkillType }[];
  perkTrackers?: Record<string, CharacterPerkTracker>;
  equipment?: PlayerEquipmentEdit;
  inventory?: PlayerInventoryEdit;
  status?: PlayerStatusEdit;
  karma?: number;
  karmaLog?: KarmaLogEntry[];
  factionReputations?: FactionReputation[];
  portraitFit?: 'cover' | 'contain';
  portraitOffset?: { x: number; y: number };
  portraitAssetId?: string | null;
  boardImageAssetId?: string | null;
  boardModelAssetId?: string | null;
  boardAppearance?: Omit<Partial<CharacterBoardAppearance>, 'imageDataUri' | 'modelDataUri'>;
  fo3Appearance?: Fo3Appearance | null;
}

export function normalizePlayerFo3Appearance(value: Fo3Appearance | null, race: string): Fo3Appearance | undefined {
  if (value === null) return undefined;
  const next: Fo3Appearance = { ...value };
  delete next.extraModels;
  if (next.modelGender !== 'male' && next.modelGender !== 'female') delete next.modelGender;
  if (next.hairColor !== undefined && next.hairColor > 0xffffff) delete next.hairColor;
  return next;
}

const EDIT_KEYS = [
  'id', 'characterId', 'create', 'name', 'gender', 'race', 'customRaceId', 'combatSoundProfileId',
  'level', 'xp', 'special', 'currentHp', 'accumulatedRadiation', 'radiationResistance', 'gasResistance',
  'gasResistanceSecondary', 'gasResistanceInhaled', 'gasResistanceContact', 'electricityResistance',
  'poisonResistance', 'naturalProtection', 'skills', 'taggedSkills', 'traits', 'nightPersonPeriod',
  'perks', 'perkTrackers', 'equipment', 'inventory', 'status', 'karma', 'karmaLog', 'factionReputations',
  'portraitFit', 'portraitOffset', 'portraitAssetId', 'boardImageAssetId', 'boardModelAssetId', 'boardAppearance', 'fo3Appearance',
];
const EQUIPMENT_KEYS = [
  'equippedWeaponId', 'leftHandWeaponId', 'rightHandWeaponId', 'equippedBodyArmorId', 'equippedHelmetId', 'wearingGasMask',
];
const INVENTORY_KEYS = ['items', 'weaponIds', 'weaponCounts', 'weaponPriceOverrides', 'weaponAmmoStates', 'armorConditionStates'];
const STATUS_KEYS = ['conditions', 'injuries', 'effects', 'addictions', 'isKnockedOut', 'knockOutRoundsLeft', 'position'];
const shortId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isIntegerIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

const DEFAULT_SPECIAL: SPECIALStats = {
  strength: 5, perception: 5, endurance: 5, charisma: 5,
  intelligence: 5, agility: 5, luck: 5,
};
const SPECIAL_KEYS = Object.keys(DEFAULT_SPECIAL) as (keyof SPECIALStats)[];

export function createDefaultPlayerCharacter(id: string): Character {
  const special = { ...DEFAULT_SPECIAL };
  const skills = calcBaseSkills(special);
  const maxHp = calcMaxHP(special, 1);
  return {
    id,
    name: '',
    gender: 'male',
    type: 'pc',
    race: 'human',
    level: 1,
    xp: 0,
    caps: 0,
    karma: 0,
    karmaLog: [],
    factionReputations: [],
    special,
    maxHp,
    currentHp: maxHp,
    armorClass: calcBaseAC(special),
    tempAC: 0,
    maxAP: calcMaxAP(special),
    currentAP: calcMaxAP(special),
    position: 'standing',
    sequence: calcSequence(special),
    skills: { ...skills },
    taggedSkills: [],
    unspentSkillPoints: calculateSkillPointsPerLevel(special.intelligence),
    perks: [],
    radiationResistance: 0,
    gasResistance: 0,
    electricityResistance: 0,
    accumulatedRadiation: 0,
    equippedWeaponId: undefined,
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
    weaponAmmoStates: [],
    injuries: [],
    isKnockedOut: false,
    knockOutRoundsLeft: 0,
    conditions: [],
  };
}

function validSpecial(value: unknown): value is SPECIALStats {
  return isRecord(value)
    && Object.keys(value).length === SPECIAL_KEYS.length
    && SPECIAL_KEYS.every(key => isIntegerIn(value[key], 1, 10));
}

function validNaturalProtection(value: unknown): value is NaturalProtection {
  if (!isRecord(value)) return false;
  const keys = ['armorClass', 'dtNormal', 'dtLaser', 'dtFire', 'dtPlasma', 'dtExplosion',
    'drNormal', 'drLaser', 'drFire', 'drPlasma', 'drExplosion'];
  if (Object.keys(value).some(key => !keys.includes(key))) return false;
  return keys.every(key => value[key] === undefined || isIntegerIn(value[key], 0, key.startsWith('dr') ? 100 : 999));
}

function validInventory(value: unknown): value is PlayerInventoryEdit {
  if (!isRecord(value) || Object.keys(value).some(key => !INVENTORY_KEYS.includes(key))) return false;
  if (value.items !== undefined && (!Array.isArray(value.items) || value.items.length > 300
    || !value.items.every(item => isRecord(item)
      && Object.keys(item).every(key => ['category', 'itemId', 'quantity', 'priceCapsOverride', 'toolUsesRemaining', 'weightPerUnit', 'ammoWeightMode', 'weightPerBox', 'unitsPerBox'].includes(key))
      && ['armor', 'ammo', 'tool', 'consumable', 'currency'].includes(String(item.category))
      && shortId(item.itemId) && isIntegerIn(item.quantity, 0, 100_000)
      && (item.priceCapsOverride === undefined || typeof item.priceCapsOverride === 'number'
        && Number.isSafeInteger(item.priceCapsOverride) && item.priceCapsOverride >= 0 && item.priceCapsOverride <= 1_000_000_000)
      && (item.toolUsesRemaining === undefined || isIntegerIn(item.toolUsesRemaining, 0, 100_000))
      && (item.weightPerUnit === undefined || typeof item.weightPerUnit === 'number' && Number.isFinite(item.weightPerUnit) && item.weightPerUnit >= 0 && item.weightPerUnit <= 100_000)
      && (item.ammoWeightMode === undefined || item.ammoWeightMode === 'round' || item.ammoWeightMode === 'box')
      && (item.weightPerBox === undefined || typeof item.weightPerBox === 'number' && Number.isFinite(item.weightPerBox) && item.weightPerBox >= 0 && item.weightPerBox <= 100_000)
      && (item.unitsPerBox === undefined || isIntegerIn(item.unitsPerBox, 1, 100_000))))) return false;
  if (value.weaponIds !== undefined && (!Array.isArray(value.weaponIds) || value.weaponIds.length > 300
    || !value.weaponIds.every(shortId) || new Set(value.weaponIds).size !== value.weaponIds.length)) return false;
  if (value.weaponCounts !== undefined && (!isRecord(value.weaponCounts)
    || Object.keys(value.weaponCounts).length > 300
    || !Object.entries(value.weaponCounts).every(([id, count]) => shortId(id) && isIntegerIn(count, 0, 100_000)))) return false;
  if (value.weaponPriceOverrides !== undefined && (!isRecord(value.weaponPriceOverrides)
    || Object.keys(value.weaponPriceOverrides).length > 300
    || !Object.entries(value.weaponPriceOverrides).every(([id, price]) =>
      shortId(id) && typeof price === 'number' && Number.isFinite(price) && price >= 0 && price <= 1_000_000_000))) return false;
  if (value.weaponAmmoStates !== undefined && (!Array.isArray(value.weaponAmmoStates) || value.weaponAmmoStates.length > 300
    || !value.weaponAmmoStates.every(state => isRecord(state)
      && Object.keys(state).every(key => ['weaponId', 'currentAmmo', 'conditionBoxes', 'ammoTypeId'].includes(key))
      && shortId(state.weaponId)
      && isIntegerIn(state.currentAmmo, 0, 100_000) && isIntegerIn(state.conditionBoxes, 0, 10)
      && (state.ammoTypeId === undefined || state.ammoTypeId === null || shortId(state.ammoTypeId))))) return false;
  if (value.armorConditionStates !== undefined && (!Array.isArray(value.armorConditionStates) || value.armorConditionStates.length > 300
    || !value.armorConditionStates.every(state => isRecord(state)
      && Object.keys(state).every(key => ['armorId', 'hitSegments'].includes(key))
      && shortId(state.armorId)
      && isIntegerIn(state.hitSegments, 0, 50)))) return false;
  return true;
}

function validEffect(value: unknown): value is ActiveEffect {
  if (!isRecord(value) || !shortId(value.id)
    || Object.keys(value).some(key => !['id', 'kind', 'chemId', 'tags', 'poisonType', 'poisonCount', 'name', 'stage', 'description', 'statMods', 'hpMod', 'acMod', 'apMod', 'drMod', 'sequenceMod', 'healingRateMod', 'radResistMod', 'poisonResistMod', 'notes', 'isActive'].includes(key))
    || (value.kind !== 'chem' && value.kind !== 'other')
    || typeof value.name !== 'string' || value.name.length > 200
    || (value.chemId !== undefined && !shortId(value.chemId))
    || (value.poisonType !== undefined && !['A', 'B', 'C', 'D', 'E', 'F', 'G'].includes(value.poisonType as string))
    || (value.poisonCount !== undefined && !isIntegerIn(value.poisonCount, 0, 1000))
    || (value.stage !== undefined && !isIntegerIn(value.stage, 0, 100))
    || typeof value.isActive !== 'boolean') return false;
  for (const key of ['description'] as const) {
    if (value[key] !== undefined && (typeof value[key] !== 'string' || value[key].length > 2000)) return false;
  }
  for (const key of ['hpMod', 'acMod', 'apMod', 'drMod', 'sequenceMod', 'healingRateMod', 'radResistMod', 'poisonResistMod'] as const) {
    if (value[key] !== undefined && (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || Math.abs(value[key] as number) > 100_000)) return false;
  }
  if (value.tags !== undefined && (!Array.isArray(value.tags) || value.tags.length > 40 || !value.tags.every(tag => typeof tag === 'string' && tag.length <= 100))) return false;
  if (value.notes !== undefined && (!Array.isArray(value.notes) || value.notes.length > 100 || !value.notes.every(note => typeof note === 'string' && note.length <= 1000))) return false;
  if (value.statMods !== undefined && (!isRecord(value.statMods)
    || Object.keys(value.statMods).some(key => !SPECIAL_KEYS.includes(key as keyof SPECIALStats))
    || !Object.values(value.statMods).every(item => typeof item === 'number' && Number.isFinite(item) && Math.abs(item) <= 100_000))) return false;
  return true;
}

function validStatus(value: unknown): value is PlayerStatusEdit {
  if (!isRecord(value) || Object.keys(value).some(key => !STATUS_KEYS.includes(key))) return false;
  if (value.conditions !== undefined && (!Array.isArray(value.conditions) || value.conditions.length > 200 || !value.conditions.every(shortId))) return false;
  if (value.injuries !== undefined && (!Array.isArray(value.injuries) || value.injuries.length > 100
    || !value.injuries.every(injury => isRecord(injury)
      && Object.keys(injury).every(key => ['id', 'location', 'severity', 'description', 'toHitPenalty', 'skillPenalty', 'movementPenalty', 'isActive', 'source'].includes(key))
      && shortId(injury.id) && isInjuryLocation(injury.location) && isInjurySeverity(injury.severity)
      && typeof injury.description === 'string' && injury.description.length <= 500
      && Number.isFinite(injury.toHitPenalty) && Math.abs(injury.toHitPenalty as number) <= 100
      && isRecord(injury.skillPenalty)
      && Object.entries(injury.skillPenalty).every(([skill, amount]) => ALL_SKILLS.includes(skill as SkillType)
        && typeof amount === 'number' && Number.isFinite(amount) && Math.abs(amount) <= 100)
      && Number.isFinite(injury.movementPenalty) && Math.abs(injury.movementPenalty as number) <= 100
      && typeof injury.isActive === 'boolean'
      && (injury.source === undefined || typeof injury.source === 'string' && injury.source.length <= 500)))) return false;
  if (value.effects !== undefined && (!Array.isArray(value.effects) || value.effects.length > 200 || !value.effects.every(validEffect))) return false;
  if (value.addictions !== undefined && !isCharacterAddictionList(value.addictions)) return false;
  if (value.isKnockedOut !== undefined && typeof value.isKnockedOut !== 'boolean') return false;
  if (value.knockOutRoundsLeft !== undefined && !isIntegerIn(value.knockOutRoundsLeft, 0, 100_000)) return false;
  if (value.position !== undefined && !['standing', 'crouching', 'prone'].includes(value.position as string)) return false;
  return true;
}

export function validatePlayerCharacterEdit(value: unknown): value is PlayerCharacterEditIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const intent = value as Record<string, unknown>;
  const serializedIntent = JSON.stringify(intent);
  if (serializedIntent.length > 50_000 || jsonUtf8ByteLength(serializedIntent) > 200_000) return false;
  if (Object.keys(intent).some(key => !EDIT_KEYS.includes(key))) return false;
  if (!shortId(intent.id) || !shortId(intent.characterId)) return false;
  if (intent.create !== undefined && intent.create !== true) return false;
  if (intent.name !== undefined && (typeof intent.name !== 'string' || intent.name.length > 100)) return false;
  if (intent.gender !== undefined && !['male', 'female', 'nonbinary'].includes(intent.gender as string)) return false;
  if (intent.race !== undefined && ![...RACES.map(race => race.id), 'customRace'].includes(intent.race as string)) return false;
  if (intent.customRaceId !== undefined && intent.customRaceId !== null && !shortId(intent.customRaceId)) return false;
  if (intent.combatSoundProfileId !== undefined && intent.combatSoundProfileId !== null && !shortId(intent.combatSoundProfileId)) return false;
  if (intent.level !== undefined && !isIntegerIn(intent.level, 1, 99)) return false;
  if (intent.xp !== undefined && !isIntegerIn(intent.xp, 0, 999_999_999)) return false;
  if (intent.special !== undefined && !validSpecial(intent.special)) return false;
  for (const key of ['currentHp', 'accumulatedRadiation', 'radiationResistance', 'gasResistance', 'gasResistanceSecondary',
    'gasResistanceInhaled', 'gasResistanceContact', 'electricityResistance', 'poisonResistance'] as const) {
    if (intent[key] !== undefined && intent[key] !== null
      && !isIntegerIn(intent[key], 0, key === 'accumulatedRadiation' ? 1000 : key === 'currentHp' ? 100_000 : 100)) return false;
  }
  if (intent.naturalProtection !== undefined && intent.naturalProtection !== null && !validNaturalProtection(intent.naturalProtection)) return false;
  if (intent.skills !== undefined) {
    const skills = intent.skills as Record<string, unknown>;
    if (!isRecord(skills)) return false;
    if (!Object.entries(skills).every(([key, v]) => ALL_SKILLS.includes(key as SkillType)
      && typeof v === 'number' && Number.isInteger(v) && v >= -100 && v <= 300)) return false;
  }
  if (intent.taggedSkills !== undefined && (!Array.isArray(intent.taggedSkills) || intent.taggedSkills.length > 20
    || !intent.taggedSkills.every(skill => ALL_SKILLS.includes(skill as SkillType)))) return false;
  if (intent.traits !== undefined && (!Array.isArray(intent.traits) || intent.traits.length > 8
    || !intent.traits.every(shortId))) return false;
  if (intent.nightPersonPeriod !== undefined && !['day', 'night'].includes(intent.nightPersonPeriod as string)) return false;
  if (intent.perks !== undefined) {
    if (!Array.isArray(intent.perks) || intent.perks.length > 120) return false;
    if (!intent.perks.every(perk => !!perk && shortId(perk.perkId) && Number.isInteger(perk.rank)
      && perk.rank >= 1 && perk.rank <= 20
      && (perk.bonusTaggedSkill === undefined || ALL_SKILLS.includes(perk.bonusTaggedSkill)))) return false;
  }
  if (intent.perkTrackers !== undefined) {
    if (!isRecord(intent.perkTrackers) || Object.keys(intent.perkTrackers).length > 120
      || !Object.entries(intent.perkTrackers).every(([perkId, tracker]) => shortId(perkId)
        && isRecord(tracker)
        && Object.keys(tracker).every(key => key === 'daysElapsed' || key === 'used')
        && (tracker.daysElapsed === undefined || isIntegerIn(tracker.daysElapsed, 0, 100_000))
        && (tracker.used === undefined || typeof tracker.used === 'boolean'))) return false;
  }
  if (intent.equipment !== undefined) {
    const equipment = intent.equipment as Record<string, unknown>;
    if (!isRecord(equipment)) return false;
    if (!Object.entries(equipment).every(([key, v]) => EQUIPMENT_KEYS.includes(key)
      && (key === 'wearingGasMask' ? typeof v === 'boolean' : v === null || shortId(v)))) return false;
  }
  if (intent.inventory !== undefined && !validInventory(intent.inventory)) return false;
  if (intent.status !== undefined && !validStatus(intent.status)) return false;
  if (intent.karma !== undefined && !isIntegerIn(intent.karma, -1000, 1000)) return false;
  if (intent.karmaLog !== undefined && (!Array.isArray(intent.karmaLog) || intent.karmaLog.length > 500
    || !intent.karmaLog.every(isKarmaLogEntry))) return false;
  if (intent.factionReputations !== undefined && !isFactionReputationList(intent.factionReputations)) return false;
  if (intent.portraitFit !== undefined && !['cover', 'contain'].includes(intent.portraitFit as string)) return false;
  if (intent.portraitOffset !== undefined) {
    const offset = intent.portraitOffset as { x?: unknown; y?: unknown };
    if (!offset || typeof offset.x !== 'number' || typeof offset.y !== 'number'
      || !(offset.x >= 0 && offset.x <= 1 && offset.y >= 0 && offset.y <= 1)) return false;
  }
  const validAsset = (id: unknown) => id === undefined || id === null
    || (typeof id === 'string' && assetLengthFromId(id) !== null);
  if (!validAsset(intent.portraitAssetId) || !validAsset(intent.boardImageAssetId) || !validAsset(intent.boardModelAssetId)) return false;
  if (intent.boardAppearance !== undefined) {
    const appearance = intent.boardAppearance as Record<string, unknown>;
    const allowed = [
      'styleOverride', 'boardArtworkSource', 'extrusionHeight', 'artworkModelColor', 'imageScale', 'iconZoom',
      'imageOffsetX', 'imageOffsetY', 'standeeScaleX', 'standeeScaleY', 'standeeDirectional', 'standeeBillboard',
      'standeeRotationY', 'artworkRotationY', 'modelFormat', 'modelName', 'modelScale', 'modelOffsetX',
      'modelOffsetY', 'modelOffsetZ', 'modelRotationX', 'modelRotationY', 'modelRotationZ', 'modelColor', 'baseColor',
    ];
    if (!isRecord(appearance) || Object.keys(appearance).some(key => !allowed.includes(key))
      || jsonUtf8ByteLength(appearance) > 8_000
      || !isCharacterBoardAppearance(appearance)) return false;
  }
  if (intent.fo3Appearance !== undefined && intent.fo3Appearance !== null) {
    if (!intent.fo3Appearance || typeof intent.fo3Appearance !== 'object' || Array.isArray(intent.fo3Appearance)) return false;
    if (jsonUtf8ByteLength(intent.fo3Appearance) > 12_000) return false;
  }
  return true;
}

/** What a player may edit locally. Private GM notes and large artwork never leave the host in this payload. */
export function buildPlayerEditableCharacter(character: Character): Character {
  const { biography: _biography, portrait: _portrait, boardAppearance, ...rest } = character;
  const board = boardAppearance ? { ...boardAppearance } : undefined;
  if (board) {
    delete board.imageDataUri;
    delete board.modelDataUri;
  }
  return { ...rest, ...(board ? { boardAppearance: board } : {}) } as Character;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Diff a player's edited copy against the sheet they started from. Only the editable categories
 * are returned; `ignored` lists categories the player changed that the GM host never accepts.
 */
export function diffPlayerCharacterEdit(original: Character, edited: Character): {
  fields: Omit<PlayerCharacterEditIntent, 'id' | 'characterId' | 'create' | 'portraitAssetId' | 'boardImageAssetId' | 'boardModelAssetId' | 'boardAppearance' | 'fo3Appearance'>;
  ignored: string[];
} {
  const fields: ReturnType<typeof diffPlayerCharacterEdit>['fields'] = {};
  if (original.name !== edited.name) fields.name = edited.name;
  if (original.gender !== edited.gender && edited.gender) fields.gender = edited.gender;
  if (original.race !== edited.race) fields.race = edited.race;
  if ((original.customRaceId ?? null) !== (edited.customRaceId ?? null)) fields.customRaceId = edited.customRaceId ?? null;
  if ((original.combatSoundProfileId ?? null) !== (edited.combatSoundProfileId ?? null)) {
    fields.combatSoundProfileId = edited.combatSoundProfileId ?? null;
  }
  if (original.level !== edited.level) fields.level = edited.level;
  if (original.xp !== edited.xp) fields.xp = edited.xp;
  if (!sameJson(original.special, edited.special)) fields.special = { ...edited.special };
  if (original.currentHp !== edited.currentHp) fields.currentHp = edited.currentHp;
  if (original.accumulatedRadiation !== edited.accumulatedRadiation) fields.accumulatedRadiation = edited.accumulatedRadiation ?? 0;
  if (original.radiationResistance !== edited.radiationResistance) fields.radiationResistance = edited.radiationResistance;
  if (original.gasResistance !== edited.gasResistance) fields.gasResistance = edited.gasResistance;
  if (original.gasResistanceSecondary !== edited.gasResistanceSecondary) fields.gasResistanceSecondary = edited.gasResistanceSecondary ?? null;
  if (original.gasResistanceInhaled !== edited.gasResistanceInhaled) fields.gasResistanceInhaled = edited.gasResistanceInhaled ?? null;
  if (original.gasResistanceContact !== edited.gasResistanceContact) fields.gasResistanceContact = edited.gasResistanceContact ?? null;
  if (original.electricityResistance !== edited.electricityResistance) fields.electricityResistance = edited.electricityResistance;
  if (original.poisonResistance !== edited.poisonResistance) fields.poisonResistance = edited.poisonResistance ?? 0;
  if (!sameJson(original.naturalProtection, edited.naturalProtection)) {
    fields.naturalProtection = edited.naturalProtection ? { ...edited.naturalProtection } : null;
  }
  if (!sameJson(original.skills, edited.skills)) {
    const skills: Partial<Record<SkillType, number>> = {};
    for (const skill of ALL_SKILLS) if (original.skills[skill] !== edited.skills[skill]) skills[skill] = edited.skills[skill];
    fields.skills = skills;
  }
  if (!sameJson([...original.taggedSkills].sort(), [...edited.taggedSkills].sort())) fields.taggedSkills = [...edited.taggedSkills];
  if (!sameJson(original.traits ?? [], edited.traits ?? [])) fields.traits = [...(edited.traits ?? [])];
  if (original.nightPersonPeriod !== edited.nightPersonPeriod && edited.nightPersonPeriod) fields.nightPersonPeriod = edited.nightPersonPeriod;
  const perkKey = (perks: CharacterPerk[]) => perks.map(perk => [perk.perkId, perk.rank, perk.bonusTaggedSkill ?? null]);
  if (!sameJson(perkKey(original.perks ?? []), perkKey(edited.perks ?? []))) {
    fields.perks = (edited.perks ?? []).map(perk => ({
      perkId: perk.perkId, rank: perk.rank, ...(perk.bonusTaggedSkill ? { bonusTaggedSkill: perk.bonusTaggedSkill } : {}),
    }));
  }
  if (!sameJson(original.perkTrackers ?? {}, edited.perkTrackers ?? {})) {
    fields.perkTrackers = Object.fromEntries(
      Object.entries(edited.perkTrackers ?? {}).map(([id, tracker]) => [id, { ...tracker }]),
    );
  }
  const equipment: PlayerEquipmentEdit = {};
  for (const key of ['equippedWeaponId', 'leftHandWeaponId', 'rightHandWeaponId', 'equippedBodyArmorId', 'equippedHelmetId'] as const) {
    if (original[key] !== edited[key]) equipment[key] = edited[key] ?? null;
  }
  if (!!original.wearingGasMask !== !!edited.wearingGasMask) equipment.wearingGasMask = !!edited.wearingGasMask;
  if (Object.keys(equipment).length) fields.equipment = equipment;
  const inventory: PlayerInventoryEdit = {};
  if (!sameJson(original.inventoryItems ?? [], edited.inventoryItems ?? [])) inventory.items = [...(edited.inventoryItems ?? [])];
  if (!sameJson(original.inventoryWeaponIds ?? [], edited.inventoryWeaponIds ?? [])) inventory.weaponIds = [...(edited.inventoryWeaponIds ?? [])];
  if (!sameJson(original.inventoryWeaponCounts ?? {}, edited.inventoryWeaponCounts ?? {})) inventory.weaponCounts = { ...(edited.inventoryWeaponCounts ?? {}) };
  if (!sameJson(original.inventoryWeaponPriceOverrides ?? {}, edited.inventoryWeaponPriceOverrides ?? {})) {
    inventory.weaponPriceOverrides = { ...(edited.inventoryWeaponPriceOverrides ?? {}) };
  }
  if (!sameJson(original.weaponAmmoStates ?? [], edited.weaponAmmoStates ?? [])) inventory.weaponAmmoStates = (edited.weaponAmmoStates ?? []).map(state => ({ ...state }));
  if (!sameJson(original.armorConditionStates ?? [], edited.armorConditionStates ?? [])) inventory.armorConditionStates = (edited.armorConditionStates ?? []).map(state => ({ ...state }));
  if (Object.keys(inventory).length) fields.inventory = inventory;
  const status: PlayerStatusEdit = {};
  if (!sameJson(original.conditions ?? [], edited.conditions ?? [])) status.conditions = [...(edited.conditions ?? [])];
  if (!sameJson(original.injuries ?? [], edited.injuries ?? [])) status.injuries = (edited.injuries ?? []).map(injury => ({ ...injury, skillPenalty: { ...injury.skillPenalty } }));
  if (!sameJson(original.effects ?? [], edited.effects ?? [])) status.effects = (edited.effects ?? []).map(effect => ({ ...effect }));
  if (!sameJson(original.addictions ?? [], edited.addictions ?? [])) status.addictions = (edited.addictions ?? []).map(addiction => ({ ...addiction }));
  if (original.isKnockedOut !== edited.isKnockedOut) status.isKnockedOut = edited.isKnockedOut;
  if (original.knockOutRoundsLeft !== edited.knockOutRoundsLeft) status.knockOutRoundsLeft = edited.knockOutRoundsLeft;
  if (original.position !== edited.position) status.position = edited.position;
  if (Object.keys(status).length) fields.status = status;
  if ((original.karma ?? 0) !== (edited.karma ?? 0)) fields.karma = edited.karma ?? 0;
  if (!sameJson(original.karmaLog ?? [], edited.karmaLog ?? [])) fields.karmaLog = (edited.karmaLog ?? []).map(entry => ({ ...entry }));
  if (!sameJson(original.factionReputations ?? [], edited.factionReputations ?? [])) {
    fields.factionReputations = (edited.factionReputations ?? []).map(faction => ({
      ...faction, log: faction.log.map(entry => ({ ...entry })),
    }));
  }
  if ((original.portraitFit ?? 'cover') !== (edited.portraitFit ?? 'cover')) fields.portraitFit = edited.portraitFit ?? 'cover';
  if (!sameJson(original.portraitOffset, edited.portraitOffset) && edited.portraitOffset) fields.portraitOffset = edited.portraitOffset;

  const ignored: string[] = [];
  const watched: [string, keyof Character][] = [
    ['character type', 'type'], ['private GM notes', 'biography'], ['GM skill-point override', 'unspentSkillPoints'],
  ];
  for (const [label, key] of watched) if (!sameJson(original[key], edited[key])) ignored.push(label);
  return { fields, ignored };
}

export interface PlayerEditEnvironment {
  allWeapons: Pick<Weapon, 'id'>[];
  allArmor: Pick<Armor, 'id' | 'slot'>[];
  allAmmo?: { id: string }[];
  allTools?: { id: string }[];
  allConsumables?: { id: string }[];
  campaignStatuses?: CampaignStatusDefinition[];
  customCombatVoiceProfiles?: CustomCombatVoiceProfile[];
  customPerks?: CustomPerkDefinition[];
  customRaces?: CustomRaceDefinition[];
  /** True when the GM has limited players to their own turn and it is not this character's turn. */
  equipmentLocked: boolean;
  /** Raw image data a peer uploaded for an asset ID, or undefined when the upload is incomplete. */
  uploadedAsset: (assetId: string) => string | undefined;
  normalizeFo3: (appearance: Fo3Appearance | null, race: string) => Fo3Appearance | undefined;
}

export type PlayerEditResult =
  | { ok: true; character: Character; summary: string; changed: boolean }
  | { ok: false; message: string };

const reject = (message: string): PlayerEditResult => ({ ok: false, message });
const skillPoints = (value: number, base: number, tagged: boolean) => {
  const offset = value - base;
  return offset <= 0 ? 0 : Math.ceil(offset / (tagged ? 2 : 1));
};
const grantedSkillBonus = (character: Character, skill: SkillType) => character.perks.reduce((sum, perk) => {
  const direct = perk.appliedSkillBonuses?.[skill] ?? 0;
  const custom = (perk.appliedCustomPerkGrants ?? [])
    .filter(grant => grant.kind === 'skillBonus' && grant.skill === skill)
    .reduce((total, grant) => total + grant.amount, 0);
  return sum + direct + custom;
}, 0);

/** Validate an assigned player's edit against the authoritative character and merge only allowed fields. */
export function applyPlayerCharacterEdit(
  current: Character,
  intent: PlayerCharacterEditIntent,
  env: PlayerEditEnvironment,
): PlayerEditResult {
  let next: Character = { ...current };
  const changes: string[] = [];
  const pool = (c: Character) => calculateTotalSkillPointPool(permanentIntelligence(c), c.traits, c.level, c.perks);
  const availableWeapons = new Set([
    ...env.allWeapons.map(item => item.id),
    ...(current.inventoryWeaponIds ?? []),
    ...(current.raceNaturalWeaponIds ?? []),
    ...[current.equippedWeaponId, current.leftHandWeaponId, current.rightHandWeaponId].filter((id): id is string => !!id),
  ]);
  const startPool = pool(current);
  let advancementChanged = false;

  if (intent.name !== undefined && intent.name.trim() !== current.name) {
    next.name = intent.name.trim();
    changes.push('name');
  }
  if (intent.gender !== undefined && intent.gender !== current.gender) {
    next.gender = intent.gender;
    changes.push('gender');
  }

  const requestedRace = intent.race ?? current.race;
  const requestedRaceId = intent.customRaceId === undefined
    ? current.customRaceId
    : intent.customRaceId ?? undefined;
  const requestedProfile = requestedRace === 'customRace'
    ? env.customRaces?.find(profile => profile.id === requestedRaceId)
      ?? (current.race === 'customRace' && current.customRaceId === requestedRaceId ? current.customRaceProfile : undefined)
    : undefined;
  if (requestedRace === 'customRace' && !requestedProfile) {
    return reject('That custom race is no longer available in this campaign.');
  }
  const raceChanged = requestedRace !== current.race || requestedRaceId !== current.customRaceId;
  const raceDefinition = requestedProfile ?? RACES.find(race => race.id === requestedRace);
  if (!raceDefinition) return reject('That race is not available.');
  let targetSpecial = raceChanged && requestedProfile && requestedProfile.id !== current.customRaceId
    ? { ...requestedProfile.specialDefault }
    : { ...current.special };
  if (intent.special) targetSpecial = { ...intent.special };
  for (const key of SPECIAL_KEYS) {
    if (targetSpecial[key] < raceDefinition.specialMin[key] || targetSpecial[key] > raceDefinition.specialMax[key]) {
      return reject(`${key} is outside this race's SPECIAL range.`);
    }
  }
  const profileCreationBudget = intent.create && requestedProfile && raceChanged
    ? Math.max(40, SPECIAL_KEYS.reduce((sum, key) => sum + requestedProfile.specialDefault[key], 0))
    : 40;
  const specialBudget = intent.create
    ? profileCreationBudget
    : Math.max(40, SPECIAL_KEYS.reduce((sum, key) => sum + current.special[key], 0));
  if (SPECIAL_KEYS.reduce((sum, key) => sum + targetSpecial[key], 0) > specialBudget) {
    return reject('The character has spent more SPECIAL points than the available creation pool.');
  }
  if (raceChanged || !sameJson(current.special, targetSpecial)) {
    const oldBase = calcBaseSkills(current.special);
    const newBase = calcBaseSkills(targetSpecial);
    const skills = { ...next.skills };
    for (const skill of ALL_SKILLS) {
      skills[skill] = newBase[skill] + (current.skills[skill] - oldBase[skill]);
    }
    next = {
      ...next,
      race: requestedRace,
      customRaceId: requestedProfile?.id,
      customRaceProfile: requestedProfile,
      raceTags: getRaceTagsForSelection(requestedRace, current.race, current.raceTags),
      special: targetSpecial,
      skills,
    };
    advancementChanged = true;
    changes.push(raceChanged ? 'race' : 'SPECIAL');
  }
  if (raceChanged) {
    const previousRaceWeapons = new Set(current.raceNaturalWeaponIds ?? []);
    const requestedRaceWeaponIds = [...new Set(
      (requestedProfile?.naturalWeaponIds ?? []).filter(id => env.allWeapons.some(weapon => weapon.id === id)),
    )];
    const inventoryWeaponCounts = { ...(current.inventoryWeaponCounts ?? {}) };
    for (const id of previousRaceWeapons) {
      const remaining = Math.max(0, (inventoryWeaponCounts[id] ?? 1) - 1);
      if (remaining > 0) inventoryWeaponCounts[id] = remaining;
      else delete inventoryWeaponCounts[id];
    }
    const grantedRaceWeapons = requestedRaceWeaponIds.filter(id => !inventoryWeaponCounts[id]);
    for (const id of grantedRaceWeapons) inventoryWeaponCounts[id] = 1;
    const inventoryWeaponIds = [...new Set([
      ...(current.inventoryWeaponIds ?? []).filter(id => !!inventoryWeaponCounts[id]),
      ...requestedRaceWeaponIds,
    ])];
    const raceWeaponRemoved = (id?: string) => !!id && previousRaceWeapons.has(id) && !requestedRaceWeaponIds.includes(id);
    next = {
      ...next,
      combatSoundProfileId: requestedRace === 'human' ? 'humanMale' : requestedRace === 'ghoul' ? 'ghoulMale' : undefined,
      raceNaturalWeaponIds: grantedRaceWeapons,
      inventoryWeaponIds,
      inventoryWeaponCounts,
      equippedWeaponId: raceWeaponRemoved(next.equippedWeaponId)
        ? requestedRaceWeaponIds[0]
        : next.equippedWeaponId ?? requestedRaceWeaponIds[0],
      rightHandWeaponId: raceWeaponRemoved(next.rightHandWeaponId)
        ? requestedRaceWeaponIds[0]
        : next.rightHandWeaponId ?? requestedRaceWeaponIds[0],
      leftHandWeaponId: raceWeaponRemoved(next.leftHandWeaponId)
        ? requestedRaceWeaponIds[1]
        : next.leftHandWeaponId ?? requestedRaceWeaponIds[1],
      radiationResistance: raceDefinition.naturalDR,
      gasResistance: raceDefinition.naturalGasDR,
      electricityResistance: raceDefinition.naturalElecDR,
      naturalProtection: raceDefinition.naturalProtection ? { ...raceDefinition.naturalProtection } : undefined,
    };
  }
  if (intent.combatSoundProfileId !== undefined) {
    const profileId = intent.combatSoundProfileId ?? undefined;
    const availableProfiles = new Set([
      ...COMBAT_VOICE_PROFILES.map(profile => profile.id),
      ...(env.customCombatVoiceProfiles ?? []).map(profile => profile.id),
      ...(current.combatSoundProfileId ? [current.combatSoundProfileId] : []),
    ]);
    if (profileId && !availableProfiles.has(profileId)) {
      return reject('That voice profile is not available in this campaign.');
    }
    if (profileId !== next.combatSoundProfileId) {
      next.combatSoundProfileId = profileId;
      changes.push('voice profile');
    }
  }
  if (intent.level !== undefined || intent.xp !== undefined) {
    const requestedXp = intent.xp ?? xpForLevel(intent.level ?? current.level);
    const requestedLevel = intent.level ?? levelForXP(requestedXp);
    if (levelForXP(requestedXp) !== requestedLevel) {
      return reject('Level and XP must match the campaign advancement table.');
    }
    if (requestedLevel !== current.level || requestedXp !== current.xp) {
      next.level = requestedLevel;
      next.xp = requestedXp;
      advancementChanged = true;
      changes.push('level and XP');
    }
  }
  let resistanceChanged = false;
  if (intent.radiationResistance !== undefined && intent.radiationResistance !== next.radiationResistance) {
    next.radiationResistance = intent.radiationResistance; resistanceChanged = true;
  }
  if (intent.gasResistance !== undefined && intent.gasResistance !== next.gasResistance) {
    next.gasResistance = intent.gasResistance; resistanceChanged = true;
  }
  if (intent.gasResistanceSecondary !== undefined && intent.gasResistanceSecondary !== next.gasResistanceSecondary) {
    next.gasResistanceSecondary = intent.gasResistanceSecondary ?? undefined; resistanceChanged = true;
  }
  if (intent.gasResistanceInhaled !== undefined && intent.gasResistanceInhaled !== next.gasResistanceInhaled) {
    next.gasResistanceInhaled = intent.gasResistanceInhaled ?? undefined; resistanceChanged = true;
  }
  if (intent.gasResistanceContact !== undefined && intent.gasResistanceContact !== next.gasResistanceContact) {
    next.gasResistanceContact = intent.gasResistanceContact ?? undefined; resistanceChanged = true;
  }
  if (intent.electricityResistance !== undefined && intent.electricityResistance !== next.electricityResistance) {
    next.electricityResistance = intent.electricityResistance; resistanceChanged = true;
  }
  if (intent.poisonResistance !== undefined && intent.poisonResistance !== next.poisonResistance) {
    next.poisonResistance = intent.poisonResistance; resistanceChanged = true;
  }
  if (resistanceChanged) changes.push('resistances');
  if (intent.naturalProtection !== undefined) {
    const protection = intent.naturalProtection ? { ...intent.naturalProtection } : undefined;
    if (!sameJson(next.naturalProtection, protection)) {
      next.naturalProtection = protection;
      changes.push('natural protection');
    }
  }
  if (intent.currentHp !== undefined && intent.currentHp !== next.currentHp) {
    next.currentHp = intent.currentHp;
    changes.push('hit points');
  }
  if (intent.accumulatedRadiation !== undefined && intent.accumulatedRadiation !== next.accumulatedRadiation) {
    next.accumulatedRadiation = intent.accumulatedRadiation;
    changes.push('radiation');
  }

  if (intent.traits) {
    const ids = [...new Set(intent.traits)];
    if (ids.length > MAX_TRAITS) return reject(`A character can have at most ${MAX_TRAITS} traits.`);
    const owned = current.traits ?? [];
    for (const id of ids) {
      const trait = getTraitById(id);
      if (!trait) return reject('That trait is not available.');
      if (!owned.includes(id)) {
        const { allowed, reasons } = canTakeTrait(next, trait);
        if (!allowed) return reject(`${trait.name} is not allowed: ${reasons[0] ?? 'requirements not met'}.`);
      }
    }
    const removed = owned.filter(id => !ids.includes(id));
    if (current.perks.some(perk => perk.replacedTrait && removed.includes(perk.replacedTrait.addedTraitId))) {
      return reject('A trait granted by a perk can only be changed by the GM.');
    }
    if (!sameJson([...owned].sort(), [...ids].sort())) {
      next.traits = ids;
      advancementChanged = true;
      changes.push('traits');
    }
  }
  if (intent.nightPersonPeriod && intent.nightPersonPeriod !== current.nightPersonPeriod) {
    next.nightPersonPeriod = intent.nightPersonPeriod;
    changes.push('Night Person period');
  }

  if (intent.perks) {
    const incoming = new Map<string, PlayerCharacterEditIntent['perks'] extends (infer P)[] | undefined ? P : never>();
    for (const perk of intent.perks) {
      if (incoming.has(perk.perkId)) return reject('Each perk can only be listed once.');
      incoming.set(perk.perkId, perk);
    }
    const owned = new Map(current.perks.map(perk => [perk.perkId, perk]));
    const ids = new Set([...incoming.keys(), ...owned.keys()]);
    const perks: CharacterPerk[] = [];
    let breakPending = next.breakTheRulesPending;
    for (const id of ids) {
      const before = owned.get(id);
      const after = incoming.get(id);
      const rankChanged = (before?.rank ?? 0) !== (after?.rank ?? 0);
      if (!rankChanged) {
        if (before) {
          const bonus = after?.bonusTaggedSkill ?? before.bonusTaggedSkill;
          if (bonus !== before.bonusTaggedSkill) changes.push(`perk ${id}`);
          perks.push(bonus ? { ...before, bonusTaggedSkill: bonus } : before);
        }
        continue;
      }
      const customDefinition = env.customPerks?.find(perk => perk.id === id);
      const def = getPerkById(id) ?? (customDefinition ? customPerkAsPerk(customDefinition) : undefined);
      if (!def) return reject('That perk is not available in this campaign.');
      if (id === 'here_and_now' || before?.replacedTrait || before?.appliedXpBonus
        || before?.appliedCustomPerkGrants?.length) {
        return reject(`${def.name} changes XP or traits, so only the GM can add or remove it.`);
      }
      const maxRanks = def.maxRanks ?? 1;
      if (after && after.rank > maxRanks) return reject(`${def.name} has a maximum of ${maxRanks} ranks.`);
      if (after && after.rank > (before?.rank ?? 0)) {
        for (let rank = before?.rank ?? 0; rank < after.rank; rank++) {
          const candidate: Character = { ...next, perks, breakTheRulesPending: breakPending };
          const check = canTakePerk(candidate, def, rank);
          if (!check.allowed) return reject(`${def.name} is not available: ${check.reasons[0] ?? 'requirements not met'}.`);
          breakPending = breakTheRulesPendingAfterPurchase(breakPending, id);
        }
      }
      if (after) perks.push({ ...(before ?? { takenAtLevel: current.level }), perkId: id, rank: after.rank,
        ...(after.bonusTaggedSkill ? { bonusTaggedSkill: after.bonusTaggedSkill } : {}) });
      changes.push(`perk ${def.name}`);
      advancementChanged = true;
    }
    if (advancementChanged || changes.some(change => change.startsWith('perk '))) {
      for (const id of ids) {
        const before = owned.get(id);
        const after = incoming.get(id);
        const previousRank = before?.rank ?? 0;
        const nextRank = after?.rank ?? 0;
        if (previousRank === nextRank) continue;
        const customDefinition = env.customPerks?.find(perk => perk.id === id);
        if (customDefinition && nextRank > 0) {
          if (!next.perks.some(perk => perk.perkId === id)) {
            next = { ...next, perks: [...next.perks, { perkId: id, rank: 0, takenAtLevel: current.level }] };
          }
          next = syncCustomPerkOneTimeGrants(next, customDefinition, previousRank, nextRank);
        } else if (customDefinition && previousRank > 0 && nextRank === 0) {
          next = reverseCustomPerkOneTimeGrants(next, id);
        } else if (customDefinition && nextRank < previousRank) {
          next = reverseCustomPerkOneTimeGrantsAboveRank(next, id, nextRank);
        }
      }
      next = {
        ...next,
        perks: perks.map(perk => {
          const withGrants = next.perks.find(item => item.perkId === perk.perkId);
          return withGrants?.appliedCustomPerkGrants
            ? { ...perk, appliedCustomPerkGrants: withGrants.appliedCustomPerkGrants }
            : perk;
        }),
      };
      const race = getCharacterRaceDefinition(next) ?? RACES[0];
      const cadence = calculatePerkCadence(race.perksPerLevels ?? 3, next.traits);
      const used = next.perks.reduce((sum, perk) => sum + perk.rank, 0);
      const usedBefore = current.perks.reduce((sum, perk) => sum + perk.rank, 0);
      if (used > usedBefore && used > Math.floor(next.level / cadence)) return reject('You do not have enough perk points.');
      const trackers = { ...(next.perkTrackers ?? {}) };
      for (const id of Object.keys(trackers)) if (!perks.some(perk => perk.perkId === id)) delete trackers[id];
      next = { ...next, perks, perkTrackers: trackers, breakTheRulesPending: breakPending };
    }
  }
  if (intent.perkTrackers !== undefined) {
    if (Object.keys(intent.perkTrackers).some(id => !next.perks.some(perk => perk.perkId === id))) {
      return reject('A tracker can only be changed for a perk your character has.');
    }
    next.perkTrackers = Object.fromEntries(
      Object.entries(intent.perkTrackers).map(([id, tracker]) => [id, { ...tracker }]),
    );
    changes.push('perk trackers');
  }
  if (advancementChanged) {
    next.unspentSkillPoints = reconcileUnspentSkillPoints(current.unspentSkillPoints, startPool, pool(next));
  }

  if (intent.skills || intent.taggedSkills) {
    const oldBase = calcBaseSkills(current.special);
    const base = calcBaseSkills(next.special);
    const rules = calculateTagSkillRules(next.traits, undefined, next.perks);
    const tagged = intent.taggedSkills ? [...new Set(intent.taggedSkills)] : [...current.taggedSkills];
    if (intent.taggedSkills) {
      const selectable = tagged.filter(skill => !rules.freeTagSkills.includes(skill));
      if (selectable.length > rules.selectableCapacity) return reject('Too many tagged skills for this character.');
      const flipped = ALL_SKILLS.filter(skill => tagged.includes(skill) !== current.taggedSkills.includes(skill));
      if (flipped.some(skill => !canChangeSkillTag(current.skills[skill], oldBase[skill]))) {
        return reject('A skill with purchased points cannot be tagged or untagged.');
      }
      if (flipped.length) { next.taggedSkills = tagged; changes.push('tagged skills'); }
    }
    const skills = { ...next.skills };
    for (const [key, value] of Object.entries(intent.skills ?? {}) as [SkillType, number][]) {
      if (value < base[key]) return reject('A skill cannot go below its SPECIAL-derived base value.');
      skills[key] = value;
    }
    const isTagged = (skill: SkillType, list: SkillType[]) => list.includes(skill) || rules.freeTagSkills.includes(skill);
    let delta = 0;
    let candidateSpent = 0;
    for (const skill of ALL_SKILLS) {
      const beforeSpent = skillPoints(
        current.skills[skill] - grantedSkillBonus(current, skill),
        oldBase[skill],
        isTagged(skill, current.taggedSkills),
      );
      const afterSpent = skillPoints(
        skills[skill] - grantedSkillBonus(next, skill),
        base[skill],
        isTagged(skill, next.taggedSkills),
      );
      delta += afterSpent - beforeSpent;
      candidateSpent += afterSpent;
    }
    if (candidateSpent > pool(next) && delta > 0) return reject('Skill spending exceeds the naturally earned skill-point pool.');
    const unspent = next.unspentSkillPoints - delta;
    if (unspent < 0) return reject('You do not have enough skill points.');
    if (delta !== 0 || !sameJson(skills, current.skills)) {
      next = { ...next, skills, unspentSkillPoints: unspent };
      changes.push('skills');
    }
  }

  if (intent.inventory) {
    const currentItems = current.inventoryItems ?? [];
    const availableArmor = new Set([
      ...env.allArmor.map(item => item.id),
      ...currentItems.filter(item => item.category === 'armor').map(item => item.itemId),
      ...[current.equippedBodyArmorId, current.equippedHelmetId].filter((id): id is string => !!id),
    ]);
    const availableAmmo = new Set([
      ...(env.allAmmo?.map(item => item.id) ?? []),
      ...currentItems.filter(item => item.category === 'ammo').map(item => item.itemId),
      ...(current.weaponAmmoStates ?? []).map(state => state.ammoTypeId).filter((id): id is string => !!id),
    ]);
    const availableTools = new Set([
      ...(env.allTools?.map(item => item.id) ?? []),
      ...currentItems.filter(item => item.category === 'tool').map(item => item.itemId),
    ]);
    const availableConsumables = new Set([
      ...(env.allConsumables?.map(item => item.id) ?? []),
      ...currentItems.filter(item => item.category === 'consumable').map(item => item.itemId),
    ]);
    const inventory = intent.inventory;
    if (inventory.weaponIds && inventory.weaponIds.some(id => !availableWeapons.has(id))) {
      return reject('That weapon is no longer available in this campaign.');
    }
    if (inventory.items) {
      for (const item of inventory.items) {
        const valid = item.category === 'armor' ? availableArmor.has(item.itemId)
          : item.category === 'ammo' ? availableAmmo.has(item.itemId)
            : item.category === 'tool' ? availableTools.has(item.itemId)
              : availableConsumables.has(item.itemId);
        if (!valid) return reject('An inventory item is no longer available in this campaign.');
      }
    }
    if (inventory.weaponAmmoStates?.some(state => !availableWeapons.has(state.weaponId)
      || state.ammoTypeId && !availableAmmo.has(state.ammoTypeId))) {
      return reject('A weapon or ammunition type is no longer available in this campaign.');
    }
    if (inventory.armorConditionStates?.some(state => !availableArmor.has(state.armorId))) {
      return reject('That armor is no longer available in this campaign.');
    }
    if (inventory.weaponCounts && Object.keys(inventory.weaponCounts).some(id => !availableWeapons.has(id))) {
      return reject('A weapon count references an unavailable item.');
    }
    if (inventory.weaponPriceOverrides
      && Object.keys(inventory.weaponPriceOverrides).some(id => !availableWeapons.has(id))) {
      return reject('A weapon price references an unavailable item.');
    }
    next = {
      ...next,
      ...(inventory.items ? { inventoryItems: inventory.items.map(item => ({ ...item })) } : {}),
      ...(inventory.weaponIds ? { inventoryWeaponIds: [...inventory.weaponIds] } : {}),
      ...(inventory.weaponCounts ? { inventoryWeaponCounts: { ...inventory.weaponCounts } } : {}),
      ...(inventory.weaponPriceOverrides
        ? { inventoryWeaponPriceOverrides: { ...inventory.weaponPriceOverrides } }
        : {}),
      ...(inventory.weaponAmmoStates ? { weaponAmmoStates: inventory.weaponAmmoStates.map(state => ({ ...state })) } : {}),
      ...(inventory.armorConditionStates ? { armorConditionStates: inventory.armorConditionStates.map(state => ({ ...state })) } : {}),
    };
    changes.push('inventory');
  }

  if (intent.equipment && Object.keys(intent.equipment).length) {
    if (env.equipmentLocked) return reject('The GM has locked equipment changes to your active turn.');
    const weaponIds = new Set([
      ...(next.inventoryWeaponIds ?? []), ...(next.raceNaturalWeaponIds ?? []),
      ...[next.equippedWeaponId, next.leftHandWeaponId, next.rightHandWeaponId].filter((id): id is string => !!id),
    ]);
    const armorIds = new Set([
      ...(next.inventoryItems ?? []).filter(item => item.category === 'armor').map(item => item.itemId),
      ...[next.equippedBodyArmorId, next.equippedHelmetId].filter((id): id is string => !!id),
    ]);
    const pickWeapon = (id: string | null | undefined) => {
      if (id === null || id === undefined) return undefined;
      return weaponIds.has(id) && availableWeapons.has(id) ? id : false as const;
    };
    const pickArmor = (id: string | null | undefined, slot: 'body' | 'helmet') => {
      if (id === null || id === undefined) return undefined;
      return armorIds.has(id) && env.allArmor.some(armor => armor.id === id && armor.slot === slot) ? id : false as const;
    };
    const edits = intent.equipment;
    for (const key of ['equippedWeaponId', 'leftHandWeaponId', 'rightHandWeaponId'] as const) {
      if (key in edits) {
        const picked = pickWeapon(edits[key]);
        if (picked === false) return reject('You can only equip weapons your character is carrying.');
        next[key] = picked;
      }
    }
    if ('equippedBodyArmorId' in edits) {
      const picked = pickArmor(edits.equippedBodyArmorId, 'body');
      if (picked === false) return reject('You can only wear body armor your character is carrying.');
      next.equippedBodyArmorId = picked;
    }
    if ('equippedHelmetId' in edits) {
      const picked = pickArmor(edits.equippedHelmetId, 'helmet');
      if (picked === false) return reject('You can only wear a helmet your character is carrying.');
      next.equippedHelmetId = picked;
    }
    if (edits.wearingGasMask !== undefined) next.wearingGasMask = edits.wearingGasMask;
    changes.push('equipment');
  }

  if (intent.status) {
    const status = intent.status;
    const validConditionIds = new Set([
      ...getAllConditionDefinitions(env.campaignStatuses).map(condition => condition.id),
      ...(current.conditions ?? []),
    ]);
    if (status.conditions?.some(id => !validConditionIds.has(id))) {
      return reject('A character can only use built-in or campaign-defined conditions.');
    }
    next = {
      ...next,
      ...(status.conditions ? { conditions: [...status.conditions] } : {}),
      ...(status.injuries ? { injuries: status.injuries.map(injury => ({ ...injury, skillPenalty: { ...injury.skillPenalty } })) } : {}),
      ...(status.effects ? { effects: status.effects.map(effect => ({ ...effect })) } : {}),
      ...(status.addictions ? { addictions: status.addictions.map(addiction => ({ ...addiction })) } : {}),
      ...(status.isKnockedOut !== undefined ? { isKnockedOut: status.isKnockedOut } : {}),
      ...(status.knockOutRoundsLeft !== undefined ? { knockOutRoundsLeft: status.knockOutRoundsLeft } : {}),
      ...(status.position ? { position: status.position } : {}),
    };
    changes.push('effects and conditions');
  }

  if (intent.karma !== undefined || intent.karmaLog !== undefined) {
    const karmaLog = intent.karmaLog ?? current.karmaLog ?? [];
    const normalized = normalizeKarmaFields({
      karma: intent.karma ?? current.karma ?? 0,
      karmaLog,
    });
    if (intent.karmaLog !== undefined && intent.karma !== undefined && normalized.karma !== intent.karma) {
      return reject('Karma total must match its change history.');
    }
    next.karma = intent.karmaLog !== undefined ? normalized.karma : intent.karma;
    next.karmaLog = [...karmaLog];
    changes.push('Karma');
  }
  if (intent.factionReputations !== undefined) {
    next.factionReputations = intent.factionReputations.map(faction => ({
      ...faction, log: faction.log.map(entry => ({ ...entry })),
    }));
    changes.push('faction reputation');
  }

  if (intent.portraitFit) { next.portraitFit = intent.portraitFit; changes.push('portrait framing'); }
  if (intent.portraitOffset && !sameJson(next.portraitOffset, intent.portraitOffset)) {
    next.portraitOffset = { ...intent.portraitOffset };
    changes.push('portrait framing');
  }
  for (const [assetId, label] of [[intent.portraitAssetId, 'portrait'], [intent.boardImageAssetId, 'standee sprite']] as const) {
    if (assetId && !env.uploadedAsset(assetId)) return reject('The image upload is incomplete. Try uploading it again.');
    if (assetId === undefined) continue;
    const data = assetId ? env.uploadedAsset(assetId) : undefined;
    if (label === 'portrait') next.portrait = data;
    else {
      const board = { ...next.boardAppearance };
      if (data) board.imageDataUri = data; else delete board.imageDataUri;
      next.boardAppearance = board;
    }
    changes.push(label);
  }
  if (intent.boardAppearance !== undefined) {
    next.boardAppearance = { ...next.boardAppearance, ...intent.boardAppearance };
    changes.push('standee settings');
  }
  if (intent.boardModelAssetId !== undefined) {
    const modelData = intent.boardModelAssetId ? env.uploadedAsset(intent.boardModelAssetId) : undefined;
    if (intent.boardModelAssetId && !modelData) return reject('The 3D model upload is incomplete. Try uploading it again.');
    if (modelData && !isBoardModel(modelData, next.boardAppearance?.modelFormat)) {
      return reject('The uploaded 3D model is not a valid GLB or STL file.');
    }
    const board = { ...next.boardAppearance };
    if (modelData) {
      board.modelDataUri = modelData;
    } else {
      delete board.modelDataUri;
      delete board.modelFormat;
      delete board.modelName;
    }
    next.boardAppearance = board;
    changes.push('3D model');
  }
  if (intent.fo3Appearance !== undefined) {
    next.fo3Appearance = env.normalizeFo3(intent.fo3Appearance, next.race);
    changes.push('3D appearance');
  }

  if (intent.create && !next.name.trim()) return reject('Enter a character name before creating the character.');
  if (!changes.length) return { ok: true, character: current, summary: 'No changes', changed: false };
  const finalized = recomputeCharacterDerived(next);
  if (finalized.currentHp > finalized.maxHp) {
    return reject('Current HP cannot be higher than the character’s maximum HP.');
  }
  return {
    ok: true,
    character: finalized,
    summary: [...new Set(changes)].join(', '),
    changed: true,
  };
}
