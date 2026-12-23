import type { Character, InitiativeEntry, CombatLogEntry } from '../context/types.ts';
import type { BoardToken } from './tacticalBoard.ts';

/**
 * Player replica protocol. The host broadcasts its full campaign (minus embedded images) and a
 * player's app runs the real GM screens against that copy. Each local change is uploaded as a
 * small patch which the host validates and merges; the host then rebroadcasts the result.
 */

/** AppState fields copied from the host to every player. */
export const REPLICA_KEYS = [
  'campaignName', 'characters', 'initiativeEntries', 'combatLogEntries', 'currentRound', 'combatActive',
  'campaignElapsedMinutes',
  'activeEntryId', 'pendingCombatSkillActions', 'radioStations', 'activeRadioStationId',
  'customWeapons', 'customArmor', 'customAmmo', 'ammoWeightProfiles',
  'customConsumables', 'customTools', 'customVehicles', 'customBestiaryTemplates', 'builtInBestiaryOverrides',
  'removedBuiltInBestiaryTemplateIds', 'bestiaryPortraits', 'vehicleCatalogPortraits',
  'bestiaryPortraitSettings', 'vehicleCatalogPortraitSettings', 'customWeaponMods', 'customPerks',
  'deletedCustomPerks', 'customCombatVoiceProfiles', 'customCombatWeaponSoundProfiles',
  'customRaces', 'campaignRaceTags', 'campaignRuleTags', 'campaignChemTags', 'campaignStatuses',
   'lootTables', 'lootTablesInitialized', 'customCurrencies', 'merchantShops', 'pendingLoot', 'lootedEnemyIds',
   'encounterTables', 'encounterPresets', 'campaignMaps', 'areaProfileRangeOverrides', 'hardcoreRadiationRules',
  'aimingSpendsAP', 'floatingCombatTextEnabled', 'visualTheme', 'missingExplosiveBlastZoneHouseRule',
  'automaticInventoryTrackingEnabled', 'ammoWeightEnabled', 'mutantGhoulRadiationRules',
  'ghoulRadiationHealingOption', 'vehicleCrashExitMode', 'vehicleMovesOnDriverTurn', 'fo3LocalAssetsEnabled', 'musicEnabled',
] as const;

const MAX_LOG_ENTRIES = 200;

/** Deep copy that drops every embedded `data:` string; images reach players through board sync instead. */
export function stripDataUris<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, item) =>
    typeof item === 'string' && item.startsWith('data:') ? undefined : item)) as T;
}

export function buildReplica(state: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of REPLICA_KEYS) {
    if (state[key] === undefined) continue;
    if (key === 'combatLogEntries') {
      out[key] = (state[key] as unknown[]).slice(-MAX_LOG_ENTRIES);
    } else if (key === 'radioStations' && Array.isArray(state[key])) {
      // Track payloads travel on demand through the session's content-addressed audio channel.
      out[key] = (state[key] as Array<Record<string, unknown>>).map(station => ({
        ...station,
        songs: Array.isArray(station.songs)
          ? (station.songs as Array<Record<string, unknown>>).map(({ audioSource: _audioSource, ...song }) => song)
          : station.songs,
      }));
    } else {
      out[key] = state[key];
    }
  }
  return stripDataUris(out);
}

export function isReplicaData(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  return Array.isArray(data.characters) && Array.isArray(data.initiativeEntries)
    && typeof data.currentRound === 'number' && typeof data.combatActive === 'boolean'
    && (data.vehicleMovesOnDriverTurn === undefined || typeof data.vehicleMovesOnDriverTurn === 'boolean')
    && (data.floatingCombatTextEnabled === undefined || typeof data.floatingCombatTextEnabled === 'boolean');
}

export interface PlayerStatePatch {
  id: string;
  characters?: Character[];
  removedCharacterIds?: string[];
  initiative?: InitiativeEntry[];
  logEntries?: CombatLogEntry[];
  tokens?: BoardToken[];
  removedTokenIds?: string[];
}

export interface ReplicaSlice {
  characters: Character[];
  initiativeEntries: InitiativeEntry[];
  combatLogEntries: CombatLogEntry[];
  tokens: BoardToken[];
}

/** Local changes relative to the last copy received from the host, or null when nothing changed. */
export function computePlayerPatch(baseline: ReplicaSlice, next: ReplicaSlice, id: string): PlayerStatePatch | null {
  const patch: PlayerStatePatch = { id };
  const baseChars = new Map(baseline.characters.map(item => [item.id, item]));
  const nextChars = new Set(next.characters.map(item => item.id));
  const changed = next.characters.filter(item => baseChars.get(item.id) !== item);
  if (changed.length) patch.characters = stripDataUris(changed);
  const removed = baseline.characters.filter(item => !nextChars.has(item.id)).map(item => item.id);
  if (removed.length) patch.removedCharacterIds = removed;
  const baseEntries = new Map(baseline.initiativeEntries.map(item => [item.id, item]));
  const entries = next.initiativeEntries.filter(item => baseEntries.get(item.id) !== item);
  if (entries.length) patch.initiative = entries;
  const knownLog = new Set(baseline.combatLogEntries.map(item => item.id));
  const logs = next.combatLogEntries.filter(item => !knownLog.has(item.id));
  if (logs.length) patch.logEntries = logs.slice(-20);
  const baseTokens = new Map(baseline.tokens.map(item => [item.characterId, item]));
  const nextTokens = new Set(next.tokens.map(item => item.characterId));
  const tokens = next.tokens.filter(item => baseTokens.get(item.characterId) !== item);
  if (tokens.length) patch.tokens = stripDataUris(tokens);
  const removedTokens = baseline.tokens.filter(item => !nextTokens.has(item.characterId)).map(item => item.characterId);
  if (removedTokens.length) patch.removedTokenIds = removedTokens;
  return Object.keys(patch).length > 1 ? patch : null;
}

const PROTECTED_KEYS = new Set([
  'id', 'type', 'portrait', 'portraitFit', 'portraitOffset', 'boardAppearance', 'biography', 'customRaceProfile',
  'campaignTimeEvents', 'campaignTimeKnockedOutUntilMinute',
]);
/** Fields a restricted player may change on creatures they do not own (damage, status, spent resources). */
const OTHER_CREATURE_KEYS = new Set([
  'currentHp', 'accumulatedRadiation', 'ghoulRadiationHealingRemainder', 'tempAC', 'currentAP', 'position',
  'injuries', 'effects', 'areaEffects', 'isKnockedOut', 'knockOutRoundsLeft', 'conditions', 'armorConditionStates',
  'combatDefenseSuppressed', 'revivedNoAPUntilRound', 'wreckageEscape', 'vehicleCrew', 'vehicleTurnSpentRound',
  'isSwimming', 'addictions', 'weaponAmmoStates', 'inventoryItems', 'inventoryWeaponCounts',
]);
const INITIATIVE_KEYS = ['currentAP', 'currentHp', 'armorClass', 'tempAC', 'position', 'hasActed'] as const;
const PROTECTED_TOKEN_KEYS = new Set(['characterId', 'imageDataUri', 'mapIconDataUri']);

export interface HostSlice extends ReplicaSlice {}

export type PatchResult =
  | { ok: true; slice: HostSlice }
  | { ok: false; error: string };

/**
 * Validates and merges one player's patch into the host's state. When restrictions are on, players
 * may change their own character freely (AP, damage dice, ammo, effects), apply combat results to
 * other creatures, move only their own token and add or detonate character-placed devices.
 */
export function applyPlayerPatch(
  host: HostSlice,
  patch: PlayerStatePatch,
  selfCharacterId: string | null,
  restricted: boolean,
): PatchResult {
  if (restricted && !selfCharacterId) return { ok: false, error: 'No character is assigned to this player.' };
  let characters = host.characters;
  const deviceIds = new Set(host.characters.filter(item => item.combatDevice).map(item => item.id));
  const byId = new Map(characters.map(item => [item.id, item]));
  const addedDevices = new Set<string>();

  for (const incoming of patch.characters ?? []) {
    if (!incoming || typeof incoming.id !== 'string') return { ok: false, error: 'Malformed character update.' };
    const existing = byId.get(incoming.id);
    if (!existing) {
      if (restricted && !incoming.combatDevice) return { ok: false, error: 'Players cannot add characters.' };
      byId.set(incoming.id, incoming);
      addedDevices.add(incoming.id);
      continue;
    }
    const merged: Record<string, unknown> = { ...existing };
    for (const [key, value] of Object.entries(incoming)) {
      if (PROTECTED_KEYS.has(key)) continue;
      if (restricted && existing.id !== selfCharacterId && !OTHER_CREATURE_KEYS.has(key)) continue;
      merged[key] = value;
    }
    byId.set(incoming.id, merged as unknown as Character);
  }
  for (const id of patch.removedCharacterIds ?? []) {
    if (restricted && !deviceIds.has(id)) return { ok: false, error: 'Players can only remove devices.' };
    byId.delete(id);
  }
  characters = [
    ...host.characters.filter(item => byId.has(item.id)).map(item => byId.get(item.id)!),
    ...[...addedDevices].map(id => byId.get(id)!),
  ];

  let initiativeEntries = host.initiativeEntries;
  if (patch.initiative?.length) {
    const changes = new Map(patch.initiative.map(item => [item.id, item]));
    initiativeEntries = initiativeEntries.map(entry => {
      const incoming = changes.get(entry.id);
      if (!incoming) return entry;
      const merged: InitiativeEntry = { ...entry };
      for (const key of INITIATIVE_KEYS) {
        if (incoming[key] !== undefined) (merged as unknown as Record<string, unknown>)[key] = incoming[key];
      }
      return merged;
    });
  }

  let combatLogEntries = host.combatLogEntries;
  if (patch.logEntries?.length) {
    const known = new Set(combatLogEntries.map(item => item.id));
    const fresh = patch.logEntries.filter(item => typeof item?.id === 'string' && !known.has(item.id)
      && typeof item.text === 'string').map(item => ({ ...item, text: item.text.slice(0, 4000) }));
    combatLogEntries = [...combatLogEntries, ...fresh];
  }

  let tokens = host.tokens;
  const pilotedVehicleIds = new Set(host.characters
    .filter(character => character.vehicle && character.vehicleCrew?.pilotCharacterId === selfCharacterId)
    .map(character => character.id));
  const tokenAllowed = (characterId: string) => !restricted || characterId === selfCharacterId
    || addedDevices.has(characterId) || deviceIds.has(characterId)
    || (pilotedVehicleIds.has(characterId) && host.tokens.some(token => token.characterId === characterId));
  for (const incoming of patch.tokens ?? []) {
    if (!incoming || typeof incoming.characterId !== 'string') return { ok: false, error: 'Malformed token update.' };
    if (!tokenAllowed(incoming.characterId)) continue;
    const existing = tokens.find(item => item.characterId === incoming.characterId);
    if (existing) {
      const merged: Record<string, unknown> = { ...existing };
      for (const [key, value] of Object.entries(incoming)) {
        if (!PROTECTED_TOKEN_KEYS.has(key)) merged[key] = value;
      }
      tokens = tokens.map(item => item === existing ? merged as unknown as BoardToken : item);
    } else {
      tokens = [...tokens, incoming];
    }
  }
  for (const id of patch.removedTokenIds ?? []) {
    if (restricted && !deviceIds.has(id) && id !== selfCharacterId) continue;
    tokens = tokens.filter(item => item.characterId !== id);
  }
  return { ok: true, slice: { characters, initiativeEntries, combatLogEntries, tokens } };
}
