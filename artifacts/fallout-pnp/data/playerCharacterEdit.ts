import {
  COMBAT_SKILLS, SUPPORT_SKILLS,
  type Armor, type Character, type CharacterPerk, type CustomPerkDefinition, type Fo3Appearance, type SkillType, type Weapon,
} from '../context/types.ts';
import { calcBaseSkills } from './derived.ts';
import { calculatePerkCadence, calculateTagSkillRules, calculateTotalSkillPointPool } from './effectiveRules.ts';
import { breakTheRulesPendingAfterPurchase } from './breakTheRules.ts';
import { MAX_TRAITS, canTakeTrait, getTraitById } from './traits.ts';
import { canTakePerk, getPerkById } from './perks.ts';
import {
  customPerkAsPerk, reverseCustomPerkOneTimeGrants, reverseCustomPerkOneTimeGrantsAboveRank,
  syncCustomPerkOneTimeGrants,
} from './customRules.ts';
import { getCharacterRaceDefinition, RACES } from './races.ts';
import { permanentIntelligence, recomputeCharacterDerived } from './recomputeDerived.ts';
import { canChangeSkillTag, reconcileUnspentSkillPoints } from './skillAdvancement.ts';
import { assetLengthFromId } from './multiplayerSync.ts';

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

export interface PlayerCharacterEditIntent {
  id: string;
  characterId: string;
  skills?: Partial<Record<SkillType, number>>;
  taggedSkills?: SkillType[];
  traits?: string[];
  nightPersonPeriod?: 'day' | 'night';
  perks?: { perkId: string; rank: number; bonusTaggedSkill?: SkillType }[];
  equipment?: PlayerEquipmentEdit;
  portraitFit?: 'cover' | 'contain';
  portraitOffset?: { x: number; y: number };
  portraitAssetId?: string | null;
  boardImageAssetId?: string | null;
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
  'id', 'characterId', 'skills', 'taggedSkills', 'traits', 'nightPersonPeriod', 'perks', 'equipment',
  'portraitFit', 'portraitOffset', 'portraitAssetId', 'boardImageAssetId', 'fo3Appearance',
];
const EQUIPMENT_KEYS = [
  'equippedWeaponId', 'leftHandWeaponId', 'rightHandWeaponId', 'equippedBodyArmorId', 'equippedHelmetId', 'wearingGasMask',
];
const shortId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128;

export function validatePlayerCharacterEdit(value: unknown): value is PlayerCharacterEditIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const intent = value as Record<string, unknown>;
  if (Object.keys(intent).some(key => !EDIT_KEYS.includes(key))) return false;
  if (!shortId(intent.id) || !shortId(intent.characterId)) return false;
  if (intent.skills !== undefined) {
    const skills = intent.skills as Record<string, unknown>;
    if (!skills || typeof skills !== 'object' || Array.isArray(skills)) return false;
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
  if (intent.equipment !== undefined) {
    const equipment = intent.equipment as Record<string, unknown>;
    if (!equipment || typeof equipment !== 'object' || Array.isArray(equipment)) return false;
    if (!Object.entries(equipment).every(([key, v]) => EQUIPMENT_KEYS.includes(key)
      && (key === 'wearingGasMask' ? typeof v === 'boolean' : v === null || shortId(v)))) return false;
  }
  if (intent.portraitFit !== undefined && !['cover', 'contain'].includes(intent.portraitFit as string)) return false;
  if (intent.portraitOffset !== undefined) {
    const offset = intent.portraitOffset as { x?: unknown; y?: unknown };
    if (!offset || typeof offset.x !== 'number' || typeof offset.y !== 'number'
      || !(offset.x >= 0 && offset.x <= 1 && offset.y >= 0 && offset.y <= 1)) return false;
  }
  const validAsset = (id: unknown) => id === undefined || id === null
    || (typeof id === 'string' && assetLengthFromId(id) !== null);
  if (!validAsset(intent.portraitAssetId) || !validAsset(intent.boardImageAssetId)) return false;
  if (intent.fo3Appearance !== undefined && intent.fo3Appearance !== null) {
    if (!intent.fo3Appearance || typeof intent.fo3Appearance !== 'object' || Array.isArray(intent.fo3Appearance)) return false;
    if (JSON.stringify(intent.fo3Appearance).length > 12_000) return false;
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
  fields: Omit<PlayerCharacterEditIntent, 'id' | 'characterId' | 'portraitAssetId' | 'boardImageAssetId' | 'fo3Appearance'>;
  ignored: string[];
} {
  const fields: ReturnType<typeof diffPlayerCharacterEdit>['fields'] = {};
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
  const equipment: PlayerEquipmentEdit = {};
  for (const key of ['equippedWeaponId', 'leftHandWeaponId', 'rightHandWeaponId', 'equippedBodyArmorId', 'equippedHelmetId'] as const) {
    if (original[key] !== edited[key]) equipment[key] = edited[key] ?? null;
  }
  if (!!original.wearingGasMask !== !!edited.wearingGasMask) equipment.wearingGasMask = !!edited.wearingGasMask;
  if (Object.keys(equipment).length) fields.equipment = equipment;
  if ((original.portraitFit ?? 'cover') !== (edited.portraitFit ?? 'cover')) fields.portraitFit = edited.portraitFit ?? 'cover';
  if (!sameJson(original.portraitOffset, edited.portraitOffset) && edited.portraitOffset) fields.portraitOffset = edited.portraitOffset;

  const ignored: string[] = [];
  const watched: [string, keyof Character][] = [
    ['name', 'name'], ['race', 'race'], ['level', 'level'], ['XP', 'xp'], ['SPECIAL', 'special'],
    ['hit points', 'currentHp'], ['inventory', 'inventoryItems'], ['carried weapons', 'inventoryWeaponIds'],
    ['conditions', 'conditions'], ['injuries', 'injuries'], ['effects', 'effects'], ['radiation', 'accumulatedRadiation'],
  ];
  for (const [label, key] of watched) if (!sameJson(original[key], edited[key])) ignored.push(label);
  return { fields, ignored };
}

export interface PlayerEditEnvironment {
  allWeapons: Pick<Weapon, 'id'>[];
  allArmor: Pick<Armor, 'id' | 'slot'>[];
  customPerks?: CustomPerkDefinition[];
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

/** Validate an assigned player's edit against the authoritative character and merge only allowed fields. */
export function applyPlayerCharacterEdit(
  current: Character,
  intent: PlayerCharacterEditIntent,
  env: PlayerEditEnvironment,
): PlayerEditResult {
  let next: Character = { ...current };
  const changes: string[] = [];
  const pool = (c: Character) => calculateTotalSkillPointPool(permanentIntelligence(c), c.traits, c.level);
  const startPool = pool(current);
  let advancementChanged = false;

  if (intent.traits) {
    const ids = [...new Set(intent.traits)];
    if (ids.length > MAX_TRAITS) return reject(`A character can have at most ${MAX_TRAITS} traits.`);
    const owned = current.traits ?? [];
    for (const id of ids) {
      const trait = getTraitById(id);
      if (!trait) return reject('That trait is not available.');
      if (!owned.includes(id)) {
        const { allowed, reasons } = canTakeTrait(current, trait);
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
  if (advancementChanged) {
    next.unspentSkillPoints = reconcileUnspentSkillPoints(current.unspentSkillPoints, startPool, pool(next));
  }

  if (intent.skills || intent.taggedSkills) {
    const base = calcBaseSkills(current.special);
    const rules = calculateTagSkillRules(next.traits, undefined, next.perks);
    const tagged = intent.taggedSkills ? [...new Set(intent.taggedSkills)] : [...current.taggedSkills];
    if (intent.taggedSkills) {
      const selectable = tagged.filter(skill => !rules.freeTagSkills.includes(skill));
      if (selectable.length > rules.selectableCapacity) return reject('Too many tagged skills for this character.');
      const flipped = ALL_SKILLS.filter(skill => tagged.includes(skill) !== current.taggedSkills.includes(skill));
      if (flipped.some(skill => !canChangeSkillTag(current.skills[skill], base[skill]))) {
        return reject('A skill with purchased points cannot be tagged or untagged.');
      }
      if (flipped.length) { next.taggedSkills = tagged; changes.push('tagged skills'); }
    }
    const skills = { ...current.skills };
    for (const [key, value] of Object.entries(intent.skills ?? {}) as [SkillType, number][]) {
      if (value < Math.min(base[key], current.skills[key])) return reject('A skill cannot go below its base value.');
      skills[key] = value;
    }
    const isTagged = (skill: SkillType, list: SkillType[]) => list.includes(skill) || rules.freeTagSkills.includes(skill);
    let delta = 0;
    for (const skill of ALL_SKILLS) {
      delta += skillPoints(skills[skill], base[skill], isTagged(skill, next.taggedSkills))
        - skillPoints(current.skills[skill], base[skill], isTagged(skill, current.taggedSkills));
    }
    const unspent = next.unspentSkillPoints - delta;
    if (unspent < 0) return reject('You do not have enough skill points.');
    if (delta !== 0 || !sameJson(skills, current.skills)) {
      next = { ...next, skills, unspentSkillPoints: unspent };
      changes.push('skills');
    }
  }

  if (intent.equipment && Object.keys(intent.equipment).length) {
    if (env.equipmentLocked) return reject('The GM has locked equipment changes to your active turn.');
    const weaponIds = new Set([
      ...(current.inventoryWeaponIds ?? []), ...(current.raceNaturalWeaponIds ?? []),
      ...[current.equippedWeaponId, current.leftHandWeaponId, current.rightHandWeaponId].filter((id): id is string => !!id),
    ]);
    const armorIds = new Set([
      ...(current.inventoryItems ?? []).filter(item => item.category === 'armor').map(item => item.itemId),
      ...[current.equippedBodyArmorId, current.equippedHelmetId].filter((id): id is string => !!id),
    ]);
    const pickWeapon = (id: string | null | undefined) => {
      if (id === null || id === undefined) return undefined;
      return weaponIds.has(id) && env.allWeapons.some(weapon => weapon.id === id) ? id : false as const;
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

  if (intent.portraitFit) { next.portraitFit = intent.portraitFit; changes.push('portrait framing'); }
  if (intent.portraitOffset) next.portraitOffset = { ...intent.portraitOffset };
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
  if (intent.fo3Appearance !== undefined) {
    next.fo3Appearance = env.normalizeFo3(intent.fo3Appearance, current.race);
    changes.push('3D appearance');
  }

  if (!changes.length) return { ok: true, character: current, summary: 'No changes', changed: false };
  return {
    ok: true,
    character: recomputeCharacterDerived(next),
    summary: [...new Set(changes)].join(', '),
    changed: true,
  };
}
