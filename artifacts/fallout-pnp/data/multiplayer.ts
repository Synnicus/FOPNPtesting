import type { Character, CombatLogEntry, InitiativeEntry } from '../context/types';

export interface SessionParticipantProfile {
  displayName: string;
  discordUserId?: string;
  avatarUrl?: string;
}

export interface SessionPublicCharacter {
  id: string;
  name: string;
  type: Character['type'];
  race: Character['race'];
  currentHp: number;
  maxHp: number;
  currentAP: number;
  maxAP: number;
  accumulatedRadiation: number;
  isKnockedOut: boolean;
  injuries: { location: string; severity: string; isActive: boolean }[];
}

export interface SessionSnapshot {
  version: 1;
  sentAt: number;
  campaignName: string;
  round: number;
  combatActive: boolean;
  activeEntryId: string | null;
  activeMapName: string;
  initiative: Pick<InitiativeEntry,
    'id' | 'characterId' | 'turnKind' | 'name' | 'initiative' | 'sequence'
    | 'currentAP' | 'maxAP' | 'currentHp' | 'maxHp' | 'isActive' | 'hasActed'>[];
  characters: SessionPublicCharacter[];
  tokens: { characterId: string; q: number; r: number; facing: number }[];
  combatLog: Pick<CombatLogEntry, 'id' | 'createdAt' | 'kind' | 'text' | 'attackerId' | 'defenderId'>[];
  activeRadioTrack: { title: string; artist: string | null; file: string } | null;
}

export interface AssignedCharacterSheet {
  id: string;
  name: string;
  race: string;
  level: number;
  special: Character['special'];
  skills: Character['skills'];
  taggedSkills: Character['taggedSkills'];
  traits: string[];
  perks: Character['perks'];
  injuries: Character['injuries'];
  effects: NonNullable<Character['effects']>;
  currentHp: number;
  maxHp: number;
  currentAP: number;
  maxAP: number;
  accumulatedRadiation: number;
  isKnockedOut: boolean;
  equippedWeapon: string | null;
  equippedArmor: string[];
}

export type PlayerRequestKind = 'roll' | 'action' | 'token-move';
export interface PlayerActionRequest {
  id: string;
  kind: PlayerRequestKind;
  characterId: string | null;
  summary: string;
  details?: string;
  requestedTokenCell?: { q: number; r: number };
  createdAt: number;
  status: 'pending' | 'approved' | 'declined';
  fromPeerId: string;
}

export interface MultiplayerSource {
  campaignName: string;
  currentRound: number;
  combatActive: boolean;
  activeEntryId: string | null;
  initiativeEntries: InitiativeEntry[];
  characters: Character[];
  tacticalMaps: { id: string; name: string; board: { tokens: { characterId: string; q: number; r: number; facing: number }[] } }[];
  activeTacticalMapId: string;
  combatLogEntries: CombatLogEntry[];
  allWeapons: { id: string; name: string }[];
  allArmor: { id: string; name: string }[];
}

export function buildSessionSnapshot(
  source: MultiplayerSource,
  activeRadioTrack: SessionSnapshot['activeRadioTrack'],
  sentAt = Date.now(),
): SessionSnapshot {
  const activeMap = source.tacticalMaps.find(map => map.id === source.activeTacticalMapId);
  return {
    version: 1,
    sentAt,
    campaignName: source.campaignName,
    round: source.currentRound,
    combatActive: source.combatActive,
    activeEntryId: source.activeEntryId,
    activeMapName: activeMap?.name ?? 'Battlefield',
    initiative: source.initiativeEntries.map(entry => ({
      id: entry.id,
      ...(entry.characterId ? { characterId: entry.characterId } : {}),
      ...(entry.turnKind ? { turnKind: entry.turnKind } : {}),
      name: entry.name,
      initiative: entry.initiative,
      sequence: entry.sequence,
      currentAP: entry.currentAP,
      maxAP: entry.maxAP,
      currentHp: entry.currentHp,
      maxHp: entry.maxHp,
      isActive: entry.isActive,
      hasActed: entry.hasActed,
    })),
    characters: source.characters.map(character => ({
      id: character.id,
      name: character.name,
      type: character.type,
      race: character.race,
      currentHp: character.currentHp,
      maxHp: character.maxHp,
      currentAP: character.currentAP,
      maxAP: character.maxAP,
      accumulatedRadiation: character.accumulatedRadiation ?? 0,
      isKnockedOut: character.isKnockedOut,
      injuries: (character.injuries ?? []).map(injury => ({
        location: injury.location,
        severity: injury.severity,
        isActive: injury.isActive,
      })),
    })),
    tokens: (activeMap?.board.tokens ?? []).map(token => ({
      characterId: token.characterId, q: token.q, r: token.r, facing: token.facing,
    })),
    combatLog: source.combatLogEntries.slice(-80).map(entry => ({
      id: entry.id,
      createdAt: entry.createdAt,
      kind: entry.kind,
      text: entry.text.slice(0, 1200),
      ...(entry.attackerId ? { attackerId: entry.attackerId } : {}),
      ...(entry.defenderId ? { defenderId: entry.defenderId } : {}),
    })),
    activeRadioTrack,
  };
}

/** Only the GM sends this data to the specific player assigned the character. */
export function buildAssignedCharacterSheet(
  character: Character,
  source: Pick<MultiplayerSource, 'allWeapons' | 'allArmor'>,
): AssignedCharacterSheet {
  const equippedWeaponId = character.rightHandWeaponId ?? character.equippedWeaponId;
  const armorIds = [character.equippedBodyArmorId, character.equippedHelmetId].filter((id): id is string => !!id);
  return {
    id: character.id,
    name: character.name,
    race: character.race,
    level: character.level,
    special: { ...character.special },
    skills: { ...character.skills },
    taggedSkills: [...character.taggedSkills],
    traits: [...(character.traits ?? [])],
    perks: (character.perks ?? []).map(perk => ({ ...perk })),
    injuries: (character.injuries ?? []).map(injury => ({ ...injury })),
    effects: (character.effects ?? []).map(effect => ({ ...effect })),
    currentHp: character.currentHp,
    maxHp: character.maxHp,
    currentAP: character.currentAP,
    maxAP: character.maxAP,
    accumulatedRadiation: character.accumulatedRadiation ?? 0,
    isKnockedOut: character.isKnockedOut,
    equippedWeapon: source.allWeapons.find(item => item.id === equippedWeaponId)?.name ?? null,
    equippedArmor: armorIds.map(id => source.allArmor.find(item => item.id === id)?.name).filter((name): name is string => !!name),
  };
}

export function isSessionSnapshot(value: unknown): value is SessionSnapshot {
  if (!value || typeof value !== 'object') return false;
  const snapshot = value as Partial<SessionSnapshot>;
  if (snapshot.version !== 1
    || typeof snapshot.sentAt !== 'number' || !Number.isFinite(snapshot.sentAt)
    || typeof snapshot.campaignName !== 'string' || snapshot.campaignName.length > 160
    || typeof snapshot.round !== 'number' || !Number.isFinite(snapshot.round)
    || typeof snapshot.combatActive !== 'boolean'
    || (snapshot.activeEntryId !== null && typeof snapshot.activeEntryId !== 'string')
    || typeof snapshot.activeMapName !== 'string'
    || !Array.isArray(snapshot.characters) || snapshot.characters.length > 200
    || !snapshot.characters.every(character => character && typeof character.id === 'string'
      && typeof character.name === 'string' && typeof character.currentHp === 'number'
      && typeof character.maxHp === 'number' && typeof character.currentAP === 'number'
      && typeof character.maxAP === 'number' && typeof character.accumulatedRadiation === 'number'
      && typeof character.isKnockedOut === 'boolean'
      && Array.isArray(character.injuries) && character.injuries.length <= 30
      && character.injuries.every(injury => injury && typeof injury.location === 'string'
        && typeof injury.severity === 'string' && typeof injury.isActive === 'boolean'))
    || !Array.isArray(snapshot.initiative) || snapshot.initiative.length > 300
    || !snapshot.initiative.every(entry => entry && typeof entry.id === 'string'
      && typeof entry.name === 'string' && Number.isFinite(entry.initiative)
      && Number.isFinite(entry.sequence) && Number.isFinite(entry.currentAP)
      && Number.isFinite(entry.maxAP) && Number.isFinite(entry.currentHp)
      && Number.isFinite(entry.maxHp) && typeof entry.isActive === 'boolean'
      && typeof entry.hasActed === 'boolean')
    || !Array.isArray(snapshot.tokens) || snapshot.tokens.length > 500
    || !snapshot.tokens.every(token => token && typeof token.characterId === 'string'
      && Number.isFinite(token.q) && Number.isFinite(token.r) && Number.isFinite(token.facing))
    || !Array.isArray(snapshot.combatLog) || snapshot.combatLog.length > 80
    || !snapshot.combatLog.every(entry => entry && typeof entry.id === 'string'
      && typeof entry.text === 'string' && entry.text.length <= 1200
      && typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt))
    || (snapshot.activeRadioTrack !== null && (!snapshot.activeRadioTrack
      || typeof snapshot.activeRadioTrack.title !== 'string'
      || (snapshot.activeRadioTrack.artist !== null && typeof snapshot.activeRadioTrack.artist !== 'string')
      || typeof snapshot.activeRadioTrack.file !== 'string'))) return false;
  try {
    return JSON.stringify(value).length <= 240_000;
  } catch {
    return false;
  }
}

export function validatePlayerRequest(value: unknown): value is Omit<PlayerActionRequest, 'fromPeerId' | 'status'> {
  if (!value || typeof value !== 'object') return false;
  const request = value as Partial<PlayerActionRequest>;
  return typeof request.id === 'string' && request.id.length <= 100
    && ['roll', 'action', 'token-move'].includes(request.kind ?? '')
    && (request.characterId === null || typeof request.characterId === 'string')
    && typeof request.summary === 'string' && request.summary.trim().length > 0 && request.summary.length <= 180
    && (request.details === undefined || (typeof request.details === 'string' && request.details.length <= 600))
    && typeof request.createdAt === 'number'
    && (request.requestedTokenCell === undefined
      || (Number.isInteger(request.requestedTokenCell.q) && Math.abs(request.requestedTokenCell.q) <= 5000
        && Number.isInteger(request.requestedTokenCell.r) && Math.abs(request.requestedTokenCell.r) <= 5000));
}
