import type {
  Armor,
  CampaignChemTag,
  CampaignRaceTag,
  CampaignRuleTag,
  CampaignStatusDefinition,
  Character,
  CombatLogEntry,
  CustomCombatVoiceProfile,
  CustomCombatWeaponSoundProfile,
  CustomConsumable,
  CustomPerkDefinition,
  CustomRaceDefinition,
  CustomToolProfile,
  CustomWeaponMod,
  InitiativeEntry,
  VehicleProfile,
  Weapon,
} from '../context/types.ts';
import type { AmmoType } from './ammo.ts';
import {
  isObstacleLibrary,
  isTacticalBoard,
  isTacticalMapCollection,
  obstacleLibraryReferencesValidInCampaign,
  type ObstacleLibrary,
  type TacticalMap,
} from './tacticalBoard.ts';

export const ENCOUNTER_PRESET_FORMAT = 'fallout-pnp-encounter';
export const ENCOUNTER_PRESET_VERSION = 1;
export const MAX_ENCOUNTER_PRESET_JSON_LENGTH = 180_000_000;

export interface EncounterPresetCatalogs {
  customWeapons: Weapon[];
  customArmor: Armor[];
  customAmmo: AmmoType[];
  customWeaponMods: CustomWeaponMod[];
  customPerks: CustomPerkDefinition[];
  customRaces: CustomRaceDefinition[];
  customVehicles: VehicleProfile[];
  customConsumables: CustomConsumable[];
  customTools: CustomToolProfile[];
  campaignStatuses: CampaignStatusDefinition[];
  campaignRuleTags: CampaignRuleTag[];
  campaignChemTags: CampaignChemTag[];
  campaignRaceTags: CampaignRaceTag[];
  customCombatVoiceProfiles: CustomCombatVoiceProfile[];
  customCombatWeaponSoundProfiles: CustomCombatWeaponSoundProfile[];
}

export interface EncounterPreset {
  id: string;
  name: string;
  savedAt: number;
  map: TacticalMap;
  obstacleLibrary: ObstacleLibrary;
  characters: Character[];
  initiativeEntries: InitiativeEntry[];
  currentRound: number;
  combatActive: boolean;
  activeEntryId: string | null;
  combatLogEntries: CombatLogEntry[];
  catalogs: EncounterPresetCatalogs;
}

export type EncounterPresetImportResult =
  | { ok: true; preset: EncounterPreset }
  | { ok: false; reason: 'file-too-large' | 'invalid-json' | 'unsupported-format' | 'unsupported-version' | 'invalid-preset' };

export interface EncounterPresetSource {
  id: string;
  name: string;
  savedAt: number;
  activeMap: TacticalMap;
  obstacleLibrary: ObstacleLibrary;
  characters: Character[];
  initiativeEntries: InitiativeEntry[];
  currentRound: number;
  combatActive: boolean;
  activeEntryId: string | null;
  combatLogEntries: CombatLogEntry[];
  catalogs: EncounterPresetCatalogs;
}

export type EncounterPresetLoadMode = 'replace' | 'merge';

export interface EncounterPresetCampaignState extends EncounterPresetCatalogs {
  tacticalBoard: TacticalMap['board'];
  tacticalMaps: TacticalMap[];
  activeTacticalMapId: string;
  obstacleLibrary: ObstacleLibrary;
  characters: Character[];
  initiativeEntries: InitiativeEntry[];
  currentRound: number;
  combatActive: boolean;
  activeEntryId: string | null;
  combatLogEntries: CombatLogEntry[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function isCharacterRecord(value: unknown): value is Character {
  return isRecord(value)
    && typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 128
    && typeof value.name === 'string' && (value.type === 'pc' || value.type === 'npc')
    && typeof value.race === 'string'
    && typeof value.level === 'number' && Number.isFinite(value.level)
    && typeof value.currentHp === 'number' && Number.isFinite(value.currentHp)
    && typeof value.maxHp === 'number' && Number.isFinite(value.maxHp)
    && isRecord(value.special) && Object.values(value.special).every(item => typeof item === 'number' && Number.isFinite(item))
    && isRecord(value.skills) && Object.values(value.skills).every(item => typeof item === 'number' && Number.isFinite(item))
    && Array.isArray(value.perks) && value.perks.every(perk =>
      isRecord(perk) && typeof perk.perkId === 'string' && typeof perk.rank === 'number' && Number.isFinite(perk.rank))
    && Array.isArray(value.weaponAmmoStates) && Array.isArray(value.injuries)
    && typeof value.isKnockedOut === 'boolean'
    && (value.conditions === undefined || Array.isArray(value.conditions))
    && (value.effects === undefined || Array.isArray(value.effects))
    && (value.addictions === undefined || Array.isArray(value.addictions));
}

function isInitiativeRecord(value: unknown): value is InitiativeEntry {
  return isRecord(value)
    && typeof value.id === 'string' && value.id.length > 0
    && typeof value.name === 'string'
    && ['initiative', 'sequence', 'currentAP', 'maxAP', 'currentHp', 'maxHp', 'armorClass', 'tempAC']
      .every(key => Number.isFinite(value[key]))
    && (value.position === 'standing' || value.position === 'crouching' || value.position === 'prone')
    && typeof value.hasActed === 'boolean' && typeof value.isActive === 'boolean';
}

function validCatalogs(value: unknown): value is EncounterPresetCatalogs {
  if (!isRecord(value)) return false;
  const keys = [
    'customWeapons', 'customArmor', 'customAmmo', 'customWeaponMods', 'customPerks', 'customRaces',
    'customVehicles', 'customConsumables', 'customTools', 'campaignStatuses', 'campaignRuleTags',
    'campaignChemTags', 'campaignRaceTags', 'customCombatVoiceProfiles', 'customCombatWeaponSoundProfiles',
  ];
  return keys.every(key => {
    const items = value[key];
    return Array.isArray(items)
      && items.every(item => isRecord(item) && typeof item.id === 'string' && item.id.length > 0)
      && new Set(items.map(item => (item as Record<string, unknown>).id)).size === items.length;
  });
}

function withoutDevicePortrait<T extends { portrait?: string }>(value: T): T {
  if (value.portrait && !/^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(value.portrait)) {
    const { portrait: _portrait, ...portable } = value;
    return portable as T;
  }
  return value;
}

function portableCharacter(character: Character): Character {
  const copy = JSON.parse(JSON.stringify(character)) as Character;
  const portable = withoutDevicePortrait(copy);
  if (portable.vehicle) portable.vehicle = withoutDevicePortrait(portable.vehicle);
  return portable;
}

export function isEncounterPreset(value: unknown): value is EncounterPreset {
  if (!isRecord(value)
    || typeof value.id !== 'string' || !value.id || value.id.length > 128
    || typeof value.name !== 'string' || !value.name.trim() || value.name.length > 80
    || !Number.isFinite(value.savedAt)
    || !Number.isSafeInteger(value.currentRound) || (value.currentRound as number) < 1
    || typeof value.combatActive !== 'boolean'
    || !(value.activeEntryId === null || typeof value.activeEntryId === 'string')
    || !Array.isArray(value.characters) || !value.characters.every(isCharacterRecord)
    || !Array.isArray(value.initiativeEntries) || !value.initiativeEntries.every(isInitiativeRecord)
    || !Array.isArray(value.combatLogEntries)
    || !value.combatLogEntries.every(entry => isRecord(entry)
      && typeof entry.id === 'string'
      && typeof entry.text === 'string'
      && typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt))
    || !validCatalogs(value.catalogs)
    || !isObstacleLibrary(value.obstacleLibrary)
    || !isTacticalMapCollection([value.map])) return false;

  const map = value.map as TacticalMap;
  const characterIds = new Set(value.characters.map(character => character.id));
  if (characterIds.size !== value.characters.length) return false;
  const initiativeIds = new Set(value.initiativeEntries.map(entry => entry.id));
  if (initiativeIds.size !== value.initiativeEntries.length) return false;
  if (value.activeEntryId !== null && !initiativeIds.has(value.activeEntryId)) return false;
  if (map.board.tokens.some(token => !characterIds.has(token.characterId))) return false;
  if (value.initiativeEntries.some(entry => entry.characterId && !characterIds.has(entry.characterId))) return false;
  return obstacleLibraryReferencesValidInCampaign(map.board, [map], value.obstacleLibrary);
}

export function createEncounterPreset(source: EncounterPresetSource): EncounterPreset {
  const referencedCharacterIds = new Set<string>();
  source.activeMap.board.tokens.forEach(token => referencedCharacterIds.add(token.characterId));
  source.initiativeEntries.forEach(entry => { if (entry.characterId) referencedCharacterIds.add(entry.characterId); });
  for (const [vehicleId, crew] of Object.entries(source.activeMap.crewLinks)) {
    referencedCharacterIds.add(vehicleId);
    if (crew.pilotCharacterId) referencedCharacterIds.add(crew.pilotCharacterId);
    if (crew.gunnerCharacterId) referencedCharacterIds.add(crew.gunnerCharacterId);
    Object.values(crew.passengerCharacterIds ?? {}).forEach(id => { if (id) referencedCharacterIds.add(id); });
  }
  const characters = source.characters
    .filter(character => referencedCharacterIds.has(character.id))
    .map(portableCharacter);
  const libraryIds = new Set(source.activeMap.board.obstacles.flatMap(obstacle =>
    obstacle.libraryItemId ? [obstacle.libraryItemId] : []));
  const obstacleLibrary: ObstacleLibrary = {
    items: source.obstacleLibrary.items.filter(item => libraryIds.has(item.id)),
    removedPresetIds: [...source.obstacleLibrary.removedPresetIds],
    ...(source.obstacleLibrary.removedItemIds
      ? { removedItemIds: [...source.obstacleLibrary.removedItemIds] }
      : {}),
  };
  const preset: EncounterPreset = {
    id: source.id,
    name: source.name.trim().slice(0, 80),
    savedAt: source.savedAt,
    map: JSON.parse(JSON.stringify(source.activeMap)) as TacticalMap,
    obstacleLibrary,
    characters: JSON.parse(JSON.stringify(characters)) as Character[],
    initiativeEntries: JSON.parse(JSON.stringify(source.initiativeEntries)) as InitiativeEntry[],
    currentRound: source.currentRound,
    combatActive: source.combatActive,
    activeEntryId: source.activeEntryId,
    combatLogEntries: JSON.parse(JSON.stringify(source.combatLogEntries)) as CombatLogEntry[],
    catalogs: {
      ...(JSON.parse(JSON.stringify(source.catalogs)) as EncounterPresetCatalogs),
      customVehicles: source.catalogs.customVehicles.map(vehicle =>
        withoutDevicePortrait(JSON.parse(JSON.stringify(vehicle)) as VehicleProfile)),
    },
  };
  if (!isEncounterPreset(preset)) throw new Error('The current encounter contains incomplete or invalid data.');
  return preset;
}

export function createEncounterPresetExport(preset: EncounterPreset): { filename: string; json: string } {
  if (!isEncounterPreset(preset)) throw new Error('This encounter preset is invalid and cannot be exported.');
  const slug = preset.name.trim().replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '') || 'encounter';
  return {
    filename: `${slug}.encounter.json`,
    json: JSON.stringify({ format: ENCOUNTER_PRESET_FORMAT, version: ENCOUNTER_PRESET_VERSION, preset }, null, 2),
  };
}

export function parseEncounterPresetImport(json: string): EncounterPresetImportResult {
  if (json.length > MAX_ENCOUNTER_PRESET_JSON_LENGTH) return { ok: false, reason: 'file-too-large' };
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }
  if (!isRecord(value)) return { ok: false, reason: 'unsupported-format' };
  if (value.format !== ENCOUNTER_PRESET_FORMAT) return { ok: false, reason: 'unsupported-format' };
  if (value.version !== ENCOUNTER_PRESET_VERSION) return { ok: false, reason: 'unsupported-version' };
  if (!isEncounterPreset(value.preset)) return { ok: false, reason: 'invalid-preset' };
  return {
    ok: true,
    preset: {
      ...value.preset,
      characters: value.preset.characters.map(portableCharacter),
      catalogs: {
        ...value.preset.catalogs,
        customVehicles: value.preset.catalogs.customVehicles.map(withoutDevicePortrait),
      },
    },
  };
}

function remapCrewLinks(
  links: TacticalMap['crewLinks'],
  characterIds: ReadonlyMap<string, string>,
): TacticalMap['crewLinks'] {
  const mapId = (id: string | undefined) => id ? characterIds.get(id) ?? id : undefined;
  return Object.fromEntries(Object.entries(links).map(([vehicleId, crew]) => [
    mapId(vehicleId)!,
    {
      ...crew,
      ...(crew.pilotCharacterId ? { pilotCharacterId: mapId(crew.pilotCharacterId) } : {}),
      ...(crew.gunnerCharacterId ? { gunnerCharacterId: mapId(crew.gunnerCharacterId) } : {}),
      ...(crew.passengerCharacterIds ? {
        passengerCharacterIds: Object.fromEntries(Object.entries(crew.passengerCharacterIds)
          .flatMap(([seat, characterId]) => characterId
            ? [[seat, mapId(characterId)!]]
            : [])),
      } : {}),
    },
  ]));
}

/** Merge or replace the active battlefield while retaining the rest of the campaign roster. */
export function applyEncounterPreset(
  state: EncounterPresetCampaignState,
  preset: EncounterPreset,
  mode: EncounterPresetLoadMode,
  createId: () => string,
): EncounterPresetCampaignState {
  if (!isEncounterPreset(preset)) throw new Error('This encounter preset is invalid.');
  const activeMap = state.tacticalMaps.find(map => map.id === state.activeTacticalMapId);
  if (!activeMap) throw new Error('The active tactical map is unavailable.');

  const currentIds = new Set(state.characters.map(character => character.id));
  const currentBoardTokenIds = new Set(activeMap.board.tokens.map(token => token.characterId));
  const characterIds = new Map<string, string>();
  for (const character of preset.characters) {
    const existing = state.characters.find(item => item.id === character.id);
    const matchingExisting = existing && existing.name === character.name && existing.type === character.type;
    const mustCloneForMerge = mode === 'merge' && currentBoardTokenIds.has(character.id);
    if (existing && (!matchingExisting || mustCloneForMerge)) {
      let replacement = createId();
      while (currentIds.has(replacement) || [...characterIds.values()].includes(replacement)) replacement = createId();
      characterIds.set(character.id, replacement);
    } else {
      characterIds.set(character.id, character.id);
      currentIds.add(character.id);
    }
  }

  const existingLibraryItems = new Map(state.obstacleLibrary.items.map(item => [item.id, item]));
  const libraryIds = new Map<string, string>();
  for (const item of preset.obstacleLibrary.items) {
    const existing = existingLibraryItems.get(item.id);
    if (existing && JSON.stringify(existing) !== JSON.stringify(item)) {
      let replacement = createId();
      while (existingLibraryItems.has(replacement) || [...libraryIds.values()].includes(replacement)) replacement = createId();
      libraryIds.set(item.id, replacement);
    } else {
      libraryIds.set(item.id, item.id);
    }
  }
  const usedObstacleIds = new Set(mode === 'merge' ? activeMap.board.obstacles.map(item => item.id) : []);
  const importedObstacles = preset.map.board.obstacles.map(obstacle => {
    let id = obstacle.id;
    if (usedObstacleIds.has(id)) {
      id = createId();
      while (usedObstacleIds.has(id)) id = createId();
    }
    usedObstacleIds.add(id);
    return {
      ...obstacle,
      id,
      ...(obstacle.libraryItemId ? { libraryItemId: libraryIds.get(obstacle.libraryItemId) ?? obstacle.libraryItemId } : {}),
    };
  });
  const importedTokens = preset.map.board.tokens.map(token => ({
    ...token,
    characterId: characterIds.get(token.characterId) ?? token.characterId,
  }));
  const importedMapLinks = remapCrewLinks(preset.map.crewLinks, characterIds);
  const board = mode === 'replace'
    ? { ...preset.map.board, obstacles: importedObstacles, tokens: importedTokens }
    : {
        ...activeMap.board,
        tokens: [...activeMap.board.tokens, ...importedTokens],
        obstacles: [...activeMap.board.obstacles, ...importedObstacles],
      };
  const crewLinks = mode === 'replace'
    ? importedMapLinks
    : { ...activeMap.crewLinks, ...importedMapLinks };
  const nextMap = { ...activeMap, board, crewLinks };
  const tacticalMaps = state.tacticalMaps.map(map => map.id === activeMap.id ? nextMap : map);
  const includedCharacters = preset.characters.map(character => ({
    ...character,
    id: characterIds.get(character.id) ?? character.id,
    ...(character.vehicle
      ? { vehicleCrew: crewLinks[characterIds.get(character.id) ?? character.id] }
      : {}),
  }));
  const characterById = new Map(state.characters.map(character => [character.id, character]));
  includedCharacters.forEach(character => characterById.set(character.id, character));

  const usedInitiativeIds = new Set(mode === 'merge' ? state.initiativeEntries.map(entry => entry.id) : []);
  const initiativeIds = new Map<string, string>();
  const importedInitiative = preset.initiativeEntries.map(entry => {
    let id = entry.id;
    if (usedInitiativeIds.has(id)) {
      id = createId();
      while (usedInitiativeIds.has(id)) id = createId();
    }
    usedInitiativeIds.add(id);
    initiativeIds.set(entry.id, id);
    return {
      ...entry,
      id,
      ...(entry.characterId ? { characterId: characterIds.get(entry.characterId) ?? entry.characterId } : {}),
    };
  });
  const initiativeEntries = mode === 'replace'
    ? importedInitiative
    : [...state.initiativeEntries, ...importedInitiative];

  const importedLibraryItems = preset.obstacleLibrary.items.map(item => ({
    ...item,
    id: libraryIds.get(item.id) ?? item.id,
  }));
  const obstacleLibraryById = new Map(state.obstacleLibrary.items.map(item => [item.id, item]));
  importedLibraryItems.forEach(item => obstacleLibraryById.set(item.id, item));
  const obstacleLibrary: ObstacleLibrary = {
    ...state.obstacleLibrary,
    items: [...obstacleLibraryById.values()],
  };

  const mergeCatalog = <T extends { id: string }>(kind: string, existing: T[], imported: T[]): T[] => {
    const byId = new Map(existing.map(item => [item.id, item]));
    imported.forEach(item => {
      const current = byId.get(item.id);
      if (current && JSON.stringify(current) !== JSON.stringify(item)) {
        throw new Error(`The imported encounter has a conflicting ${kind} named "${item.id}". Resolve that campaign asset conflict before loading.`);
      }
      if (!current) byId.set(item.id, item);
    });
    return [...byId.values()];
  };
  const importedLogs = preset.combatLogEntries.map(entry => ({
    ...entry,
    id: mode === 'merge' && state.combatLogEntries.some(existing => existing.id === entry.id) ? createId() : entry.id,
  }));
  const combatLogEntries = mode === 'replace'
    ? importedLogs
    : [...state.combatLogEntries, ...importedLogs];

  const nextState: EncounterPresetCampaignState = {
    ...state,
    tacticalBoard: board,
    tacticalMaps,
    obstacleLibrary,
    characters: [...characterById.values()].map(character => character.vehicle
      ? { ...character, vehicleCrew: crewLinks[character.id] }
      : character),
    initiativeEntries,
    currentRound: mode === 'replace' ? preset.currentRound : Math.max(state.currentRound, preset.currentRound),
    combatActive: mode === 'replace' ? preset.combatActive : state.combatActive || preset.combatActive,
    activeEntryId: mode === 'replace'
      ? (preset.activeEntryId ? initiativeIds.get(preset.activeEntryId) ?? preset.activeEntryId : null)
      : state.activeEntryId ?? (preset.activeEntryId ? initiativeIds.get(preset.activeEntryId) ?? preset.activeEntryId : null),
    combatLogEntries,
    customWeapons: mergeCatalog('custom weapon', state.customWeapons, preset.catalogs.customWeapons),
    customArmor: mergeCatalog('custom armor', state.customArmor, preset.catalogs.customArmor),
    customAmmo: mergeCatalog('custom ammo', state.customAmmo, preset.catalogs.customAmmo),
    customWeaponMods: mergeCatalog('custom weapon mod', state.customWeaponMods, preset.catalogs.customWeaponMods),
    customPerks: mergeCatalog('custom perk', state.customPerks, preset.catalogs.customPerks),
    customRaces: mergeCatalog('custom race', state.customRaces, preset.catalogs.customRaces),
    customVehicles: mergeCatalog('custom vehicle', state.customVehicles, preset.catalogs.customVehicles),
    customConsumables: mergeCatalog('custom consumable', state.customConsumables, preset.catalogs.customConsumables),
    customTools: mergeCatalog('custom tool', state.customTools, preset.catalogs.customTools),
    campaignStatuses: mergeCatalog('campaign status', state.campaignStatuses, preset.catalogs.campaignStatuses),
    campaignRuleTags: mergeCatalog('campaign rule tag', state.campaignRuleTags, preset.catalogs.campaignRuleTags),
    campaignChemTags: mergeCatalog('campaign chem tag', state.campaignChemTags, preset.catalogs.campaignChemTags),
    campaignRaceTags: mergeCatalog('campaign race tag', state.campaignRaceTags, preset.catalogs.campaignRaceTags),
    customCombatVoiceProfiles: mergeCatalog('combat voice profile', state.customCombatVoiceProfiles, preset.catalogs.customCombatVoiceProfiles),
    customCombatWeaponSoundProfiles: mergeCatalog(
      'combat weapon sound profile',
      state.customCombatWeaponSoundProfiles,
      preset.catalogs.customCombatWeaponSoundProfiles,
    ),
  };
  if (!isTacticalBoard(board)
    || !obstacleLibraryReferencesValidInCampaign(board, tacticalMaps, obstacleLibrary)) {
    throw new Error('The imported encounter exceeds the map asset limits or has invalid obstacle references.');
  }
  return nextState;
}

