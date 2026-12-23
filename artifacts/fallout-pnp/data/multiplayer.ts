import type { Armor, BarterOfferItem, CampaignBarterSession, Character, CombatLogEntry, InitiativeEntry, NaturalProtection } from '../context/types';
import type { CustomPerkDefinition, Fo3Appearance } from '../context/types';
import { assetLengthFromId } from './multiplayerSync.ts';
import { isCombatFxEvent, type CombatFxEvent } from './combatFx.ts';
import { jsonUtf8ByteLength, MAX_MULTIPLAYER_PACKET_BYTES } from './utf8Chunks.ts';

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
  /** Public combat summary; GM-only notes, biography, and inventory are never included. */
  level?: number;
  armorClass?: number;
  tempAC?: number;
  position?: Character['position'];
  conditions?: string[];
  effects?: string[];
  equippedWeapon?: string | null;
  equippedArmor?: string[];
  /** Combined armor and natural protection ordered Normal, Laser, Fire, Plasma, Explosion. */
  dt?: number[];
  dr?: number[];
}

/** Live combat selections, rolls, and damage streamed through the GM host to the table. */
export interface LiveCombatState {
  seq: number;
  sentAt: number;
  attackerId: string | null;
  defenderId: string | null;
  weaponName: string | null;
  ammoName: string | null;
  fireMode: 'single' | 'burst' | 'targeted' | 'melee' | null;
  burstShots: number | null;
  targetedPart: string | null;
  aimed: boolean;
  doubleShot: boolean;
  modifiers: { label: string; value: number }[];
  chanceToHit: number | null;
  roll: number | null;
  outcome: string | null;
  damage: { shot: number; dmg: number; dt: number; dr: number; final: number; crit: number }[];
  damageApplied: boolean;
}

export const EMPTY_LIVE_COMBAT: LiveCombatState = {
  seq: 0, sentAt: 0, attackerId: null, defenderId: null, weaponName: null, ammoName: null,
  fireMode: null, burstShots: null, targetedPart: null, aimed: false, doubleShot: false,
  modifiers: [], chanceToHit: null, roll: null, outcome: null, damage: [], damageApplied: false,
};

const nullableString = (value: unknown, max = 160) =>
  value === null || (typeof value === 'string' && value.length <= max);
const nullableNumber = (value: unknown) =>
  value === null || (typeof value === 'number' && Number.isFinite(value));

export function isLiveCombatState(value: unknown): value is LiveCombatState {
  if (!value || typeof value !== 'object') return false;
  const live = value as Partial<LiveCombatState>;
  return typeof live.seq === 'number' && Number.isFinite(live.seq)
    && typeof live.sentAt === 'number' && Number.isFinite(live.sentAt)
    && nullableString(live.attackerId, 128) && nullableString(live.defenderId, 128)
    && nullableString(live.weaponName) && nullableString(live.ammoName)
    && (live.fireMode === null || ['single', 'burst', 'targeted', 'melee'].includes(live.fireMode as string))
    && nullableNumber(live.burstShots) && nullableString(live.targetedPart)
    && typeof live.aimed === 'boolean' && typeof live.doubleShot === 'boolean'
    && Array.isArray(live.modifiers) && live.modifiers.length <= 24
    && live.modifiers.every(item => !!item && typeof item.label === 'string' && item.label.length <= 80
      && typeof item.value === 'number' && Number.isFinite(item.value))
    && nullableNumber(live.chanceToHit) && nullableNumber(live.roll) && nullableString(live.outcome, 400)
    && Array.isArray(live.damage) && live.damage.length <= 40
    && live.damage.every(item => !!item && [item.shot, item.dmg, item.dt, item.dr, item.final, item.crit]
      .every(n => typeof n === 'number' && Number.isFinite(n)))
    && typeof live.damageApplied === 'boolean';
}

export interface SessionSnapshot {
  version: 1;
  sentAt: number;
  campaignName: string;
  round: number;
  combatActive: boolean;
  vehicleMovesOnDriverTurn?: boolean;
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
  hasPortrait: boolean;
  hasBoardImage: boolean;
  customPerks: CustomPerkDefinition[];
  /** Full editing model sent only to the peer assigned this character, without GM biography or image bytes. */
  editableCharacter: Omit<Character, 'biography'>;
}

export interface PlayerDMMessage {
  id: string;
  message: string;
  createdAt: number;
  status: 'pending' | 'confirmed' | 'denied';
  fromPeerId: string;
  dmComment?: string;
  /** Host-local label; never sent to other players. */
  playerName?: string;
}

export interface PlayerDMMessageIntent {
  id: string;
  message: string;
  createdAt: number;
}

export interface PlayerDMResponseIntent {
  messageId: string;
  status: 'confirmed' | 'denied';
  comment: string;
}

export interface PlayerCharacterAssignmentIntent {
  id: string;
  characterId: string;
}

export type PlayerCampaignCopyStatus = 'waiting' | 'received' | 'error' | 'desynced';
export interface PlayerCampaignCopyStatusIntent {
  status: PlayerCampaignCopyStatus;
  revision?: number;
}

export function validatePlayerCharacterAssignmentIntent(value: unknown): value is PlayerCharacterAssignmentIntent {
  if (!value || typeof value !== 'object' || jsonUtf8ByteLength(value) > MAX_MULTIPLAYER_PACKET_BYTES) return false;
  const intent = value as Partial<PlayerCharacterAssignmentIntent>;
  return safeId(intent.id) && safeId(intent.characterId)
    && Object.keys(value).every(key => key === 'id' || key === 'characterId');
}

export function validatePlayerCampaignCopyStatusIntent(value: unknown): value is PlayerCampaignCopyStatusIntent {
  if (!value || typeof value !== 'object') return false;
  const intent = value as Partial<PlayerCampaignCopyStatusIntent>;
  return ['waiting', 'received', 'error', 'desynced'].includes(intent.status ?? '')
    && (intent.revision === undefined || (Number.isSafeInteger(intent.revision) && intent.revision >= 0))
    && Object.keys(value).every(key => key === 'status' || key === 'revision');
}

/** A player's context only exposes their own messages; the host can see every player's inbox. */
export function visibleDMHistory(
  messages: PlayerDMMessage[],
  role: 'host' | 'player' | null,
  selfUserId: string | null,
): PlayerDMMessage[] {
  if (role === 'host') return messages;
  if (role !== 'player') return [];
  return messages.filter(message => message.fromPeerId === 'self' || message.fromPeerId === selfUserId);
}

export interface PlayerTokenMoveIntent {
  characterId: string;
  cell: { q: number; r: number };
  id: string;
}

export type PlayerCombatActionKind = 'attack' | 'reload' | 'use-item' | 'interact';
export interface PlayerCombatActionIntent {
  id: string;
  characterId: string;
  kind: PlayerCombatActionKind;
  summary: string;
  apCost: number;
  targetCharacterId?: string;
  combatFx?: CombatFxEvent;
  stage?: 'action' | 'spend' | 'result' | 'damage' | 'loot-claim' | 'shop-purchase' | 'barter';
  barterAction?: {
    type: 'open-player' | 'update' | 'accept' | 'cancel';
    partnerCharacterId?: string;
    sessionId?: string;
    session?: CampaignBarterSession;
  };
  lootDropId?: string;
  shopId?: string;
  stockId?: string;
  quantity?: number;
  weaponId?: string | null;
  ammoCharacterId?: string;
  ammoCost?: number;
  damage?: number;
  damagingHits?: number;
  location?: string;
  vehicleSystemId?: string;
  empAttack?: boolean;
  explosiveAttack?: boolean;
  firePackHit?: boolean;
  armorBypassCritical?: boolean;
  radiation?: number;
  weaponName?: string;
  poisonEffects?: { targetCharacterId: string; poisonType: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G'; effectText: string }[];
}

export interface PlayerIntentResult {
  id: string;
  ok: boolean;
  message: string;
}

export interface PlayerAppearanceUpdateIntent {
  id: string;
  characterId: string;
  portraitAssetId?: string | null;
  boardImageAssetId?: string | null;
  styleOverride?: boolean;
  fo3Appearance?: Fo3Appearance | null;
}

const safeId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 128;

function isBarterOffer(value: unknown): value is BarterOfferItem[] {
  return Array.isArray(value) && value.length <= 40 && value.every(item =>
    !!item && typeof item === 'object'
      && Object.keys(item).every(key => ['itemType', 'itemId', 'quantity', 'conditionPercent'].includes(key))
      && ['caps', 'currency', 'weapon', 'armor', 'ammo', 'consumable', 'tool'].includes(item.itemType)
      && safeId(item.itemId)
      && Number.isInteger(item.quantity) && item.quantity > 0 && item.quantity <= 1_000_000
      && (item.conditionPercent === undefined
        || (Number.isInteger(item.conditionPercent) && item.conditionPercent >= 0 && item.conditionPercent <= 100)),
  );
}

export function isValidBarterSession(value: unknown): value is CampaignBarterSession {
  if (!value || typeof value !== 'object') return false;
  const session = value as Partial<CampaignBarterSession>;
  return Object.keys(session).every(key => [
    'id', 'kind', 'shopId', 'leftCharacterId', 'rightCharacterId',
    'leftOffer', 'rightOffer', 'leftAccepted', 'rightAccepted',
  ].includes(key))
    && safeId(session.id)
    && (session.kind === 'merchant' || session.kind === 'player')
    && (session.shopId === undefined || safeId(session.shopId))
    && safeId(session.leftCharacterId)
    && (session.rightCharacterId === undefined || safeId(session.rightCharacterId))
    && (session.kind !== 'player' || !!session.rightCharacterId)
    && (session.kind !== 'merchant' || !!session.shopId)
    && isBarterOffer(session.leftOffer)
    && isBarterOffer(session.rightOffer)
    && typeof session.leftAccepted === 'boolean'
    && typeof session.rightAccepted === 'boolean';
}

export function validatePlayerTokenMove(value: unknown): value is PlayerTokenMoveIntent {
  if (!value || typeof value !== 'object' || jsonUtf8ByteLength(value) > MAX_MULTIPLAYER_PACKET_BYTES) return false;
  const intent = value as Partial<PlayerTokenMoveIntent>;
  return safeId(intent.id) && safeId(intent.characterId)
    && !!intent.cell && typeof intent.cell.q === 'number' && Number.isFinite(intent.cell.q) && Math.abs(intent.cell.q) <= 5000
    && typeof intent.cell.r === 'number' && Number.isFinite(intent.cell.r) && Math.abs(intent.cell.r) <= 5000;
}

/** Mounted-weapon effects are displayed on the vehicle token but spend the gunner's AP. */
export function combatFxAttackerBelongsToCharacter(
  attackerTokenId: string,
  characterId: string,
  characters: readonly Character[],
): boolean {
  if (attackerTokenId === characterId) return true;
  const attacker = characters.find(character => character.id === attackerTokenId && !character.inStorage);
  return !!attacker?.vehicle && attacker.vehicleCrew?.gunnerCharacterId === characterId;
}

export function validatePlayerCombatAction(value: unknown): value is PlayerCombatActionIntent {
  if (!value || typeof value !== 'object' || jsonUtf8ByteLength(value) > MAX_MULTIPLAYER_PACKET_BYTES) return false;
  const intent = value as Partial<PlayerCombatActionIntent>;
  const baseValid = safeId(intent.id) && safeId(intent.characterId)
    && ['attack', 'reload', 'use-item', 'interact'].includes(intent.kind ?? '')
    && typeof intent.summary === 'string' && intent.summary.trim().length > 0 && intent.summary.length <= 160
    && typeof intent.apCost === 'number' && Number.isInteger(intent.apCost) && intent.apCost >= 0 && intent.apCost <= 10
    && (intent.targetCharacterId === undefined || safeId(intent.targetCharacterId));
  if (!baseValid) return false;
  if (intent.combatFx !== undefined && !isCombatFxEvent(intent.combatFx)) return false;
  if (intent.stage !== undefined && !['action', 'spend', 'result', 'damage', 'loot-claim', 'shop-purchase', 'barter'].includes(intent.stage)) return false;
  if (intent.barterAction !== undefined) {
    const barter = intent.barterAction;
    if (!barter || typeof barter !== 'object'
      || !['open-player', 'update', 'accept', 'cancel'].includes(barter.type)
      || (barter.partnerCharacterId !== undefined && !safeId(barter.partnerCharacterId))
      || (barter.sessionId !== undefined && !safeId(barter.sessionId))
      || (barter.session !== undefined && !isValidBarterSession(barter.session))) return false;
  }
  if (intent.lootDropId !== undefined && !safeId(intent.lootDropId)) return false;
  if (intent.shopId !== undefined && !safeId(intent.shopId)) return false;
  if (intent.stockId !== undefined && !safeId(intent.stockId)) return false;
  if (intent.quantity !== undefined && (!Number.isInteger(intent.quantity) || intent.quantity < 1 || intent.quantity > 1_000_000)) return false;
  if (intent.weaponId !== undefined && intent.weaponId !== null && !safeId(intent.weaponId)) return false;
  if (intent.ammoCharacterId !== undefined && !safeId(intent.ammoCharacterId)) return false;
  if (intent.ammoCost !== undefined
    && (!Number.isInteger(intent.ammoCost) || intent.ammoCost < 0 || intent.ammoCost > 100)) return false;
  if (intent.damage !== undefined
    && (!Number.isFinite(intent.damage) || intent.damage < 0 || intent.damage > 1_000_000)) return false;
  if (intent.damagingHits !== undefined
    && (!Number.isInteger(intent.damagingHits) || intent.damagingHits < 0 || intent.damagingHits > 100)) return false;
  if (intent.location !== undefined && (typeof intent.location !== 'string' || intent.location.length > 64)) return false;
  if (intent.vehicleSystemId !== undefined && !safeId(intent.vehicleSystemId)) return false;
  if (intent.radiation !== undefined
    && (!Number.isFinite(intent.radiation) || intent.radiation < 0 || intent.radiation > 1_000_000)) return false;
  if (intent.weaponName !== undefined && (typeof intent.weaponName !== 'string' || intent.weaponName.length > 160)) return false;
  if (intent.poisonEffects !== undefined && (!Array.isArray(intent.poisonEffects) || intent.poisonEffects.length > 40
    || !intent.poisonEffects.every(effect => !!effect && safeId(effect.targetCharacterId)
      && ['A', 'B', 'C', 'D', 'E', 'F', 'G'].includes(effect.poisonType)
      && typeof effect.effectText === 'string' && effect.effectText.length <= 1000))) return false;
  if (['empAttack', 'explosiveAttack', 'firePackHit', 'armorBypassCritical'].some(key =>
    intent[key as 'empAttack' | 'explosiveAttack' | 'firePackHit' | 'armorBypassCritical'] !== undefined
      && typeof intent[key as 'empAttack' | 'explosiveAttack' | 'firePackHit' | 'armorBypassCritical'] !== 'boolean')) return false;
  if (intent.stage === 'spend' && (intent.ammoCharacterId === undefined || intent.ammoCost === undefined
    || intent.weaponId === undefined)) return false;
  if (intent.stage === 'damage' && (!intent.targetCharacterId || intent.damage === undefined
    || intent.damagingHits === undefined)) return false;
  if (intent.stage === 'loot-claim' && (intent.kind !== 'interact' || !intent.lootDropId || intent.apCost !== 0)) return false;
  if (intent.stage === 'shop-purchase' && (intent.kind !== 'interact' || !intent.shopId || !intent.stockId
    || !intent.quantity || intent.apCost !== 0)) return false;
  if (intent.stage === 'barter' && (intent.kind !== 'interact' || intent.apCost !== 0 || !intent.barterAction)) return false;
  return true;
}

export function validatePlayerIntentResult(value: unknown): value is PlayerIntentResult {
  if (!value || typeof value !== 'object' || jsonUtf8ByteLength(value) > MAX_MULTIPLAYER_PACKET_BYTES) return false;
  const result = value as Partial<PlayerIntentResult>;
  return safeId(result.id) && typeof result.ok === 'boolean'
    && typeof result.message === 'string' && result.message.length <= 240;
}

function validFo3Appearance(value: unknown): value is Fo3Appearance | null {
  if (value === null) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const appearance = value as Record<string, unknown>;
  if (Object.keys(appearance).some(key => ![
    'presetFormId', 'raceKey', 'raceFormId', 'modelGender', 'hairFormId', 'headPartFormIds', 'hairColor', 'skinTone',
    'armorFormId', 'headgearFormId', 'weaponFormId', 'idle', 'extraModels',
  ].includes(key))) return false;
  const formIds = ['presetFormId', 'raceFormId', 'hairFormId', 'hairColor', 'armorFormId', 'headgearFormId', 'weaponFormId'];
  if (!formIds.every(key => appearance[key] === undefined
    || (Number.isInteger(appearance[key]) && (appearance[key] as number) >= 0 && (appearance[key] as number) <= 0xffffffff))) return false;
  if (appearance.modelGender !== undefined && appearance.modelGender !== 'male' && appearance.modelGender !== 'female') return false;
  if (appearance.raceKey !== undefined && (typeof appearance.raceKey !== 'string' || appearance.raceKey.length > 40)) return false;
  if (appearance.skinTone !== undefined && (typeof appearance.skinTone !== 'string' || !/^#[\da-fA-F]{6}$/.test(appearance.skinTone))) return false;
  if (appearance.idle !== undefined && (typeof appearance.idle !== 'string' || appearance.idle.length > 240
    || !/^meshes[\\/][^<>:"|?*]+\.kf$/i.test(appearance.idle)
    || /(^|[\\/])\.\.([\\/]|$)/.test(appearance.idle))) return false;
  if (appearance.headPartFormIds !== undefined && (!Array.isArray(appearance.headPartFormIds)
    || appearance.headPartFormIds.length > 24
    || !appearance.headPartFormIds.every(id => Number.isInteger(id) && id >= 0 && id <= 0xffffffff))) return false;
  if (appearance.extraModels !== undefined && (!Array.isArray(appearance.extraModels)
    || appearance.extraModels.length > 64
    || !appearance.extraModels.every(path => typeof path === 'string' && path.length <= 320
      && /^meshes[\\/]/i.test(path) && !/(^|[\\/])\.\.([\\/]|$)/.test(path)))) return false;
  return true;
}

export function validatePlayerAppearanceUpdate(value: unknown): value is PlayerAppearanceUpdateIntent {
  if (!value || typeof value !== 'object' || jsonUtf8ByteLength(value) > MAX_MULTIPLAYER_PACKET_BYTES) return false;
  const intent = value as Partial<PlayerAppearanceUpdateIntent>;
  const validAsset = (id: unknown) => id === undefined || id === null
    || (typeof id === 'string' && assetLengthFromId(id) !== null);
  return safeId(intent.id) && safeId(intent.characterId)
    && validAsset(intent.portraitAssetId) && validAsset(intent.boardImageAssetId)
    && (intent.styleOverride === undefined || typeof intent.styleOverride === 'boolean')
    && (intent.fo3Appearance === undefined || validFo3Appearance(intent.fo3Appearance))
    && Object.keys(value).every(key => [
      'id', 'characterId', 'portraitAssetId', 'boardImageAssetId', 'styleOverride', 'fo3Appearance',
    ].includes(key));
}

export interface MultiplayerSource {
  campaignName: string;
  currentRound: number;
  combatActive: boolean;
  vehicleMovesOnDriverTurn?: boolean;
  activeEntryId: string | null;
  initiativeEntries: InitiativeEntry[];
  characters: Character[];
  tacticalMaps: { id: string; name: string; board: { tokens: { characterId: string; q: number; r: number; facing: number }[] } }[];
  activeTacticalMapId: string;
  combatLogEntries: CombatLogEntry[];
  allWeapons: { id: string; name: string }[];
  allArmor: (Pick<Armor, 'id' | 'name'> & Partial<Armor>)[];
  customPerks?: CustomPerkDefinition[];
}

const PROTECTION_TYPES = ['Normal', 'Laser', 'Fire', 'Plasma', 'Explosion'] as const;

function publicProtection(character: Character, source: Pick<MultiplayerSource, 'allArmor'>) {
  const find = (id?: string) => (id ? source.allArmor.find(item => item.id === id) : undefined) as Armor | undefined;
  const body = find(character.equippedBodyArmorId);
  const helmet = find(character.equippedHelmetId);
  const natural = character.naturalProtection;
  const dt: number[] = [];
  const dr: number[] = [];
  for (const type of PROTECTION_TYPES) {
    dt.push(((body?.[`dt${type}` as keyof Armor] as number | undefined) ?? 0)
      + ((helmet?.[`dt${type}` as keyof Armor] as number | undefined) ?? 0)
      + ((natural?.[`dt${type}` as keyof NaturalProtection] as number | undefined) ?? 0));
    dr.push(Math.min(90, ((body?.[`dr${type}` as keyof Armor] as number | undefined) ?? 0)
      + ((helmet?.[`dr${type}` as keyof Armor] as number | undefined) ?? 0)
      + ((natural?.[`dr${type}` as keyof NaturalProtection] as number | undefined) ?? 0)));
  }
  return { dt, dr };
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
    vehicleMovesOnDriverTurn: source.vehicleMovesOnDriverTurn === true,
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
      level: character.level,
      armorClass: character.armorClass,
      tempAC: character.tempAC,
      position: character.position,
      conditions: (character.conditions ?? []).slice(0, 20).map(item => String(item).slice(0, 60)),
      effects: (character.effects ?? []).slice(0, 20).map(effect => String(effect.name).slice(0, 60)),
      equippedWeapon: source.allWeapons.find(item => item.id === (character.rightHandWeaponId ?? character.equippedWeaponId))?.name ?? null,
      equippedArmor: [character.equippedBodyArmorId, character.equippedHelmetId]
        .map(id => source.allArmor.find(item => item.id === id)?.name)
        .filter((name): name is string => !!name),
      ...publicProtection(character, source),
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
  source: Pick<MultiplayerSource, 'allWeapons' | 'allArmor'> & Partial<Pick<MultiplayerSource, 'customPerks'>>,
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
    hasPortrait: !!character.portrait,
    hasBoardImage: !!character.boardAppearance?.imageDataUri,
    customPerks: (source.customPerks ?? []).map(perk => ({ ...perk, effects: perk.effects.map(effect => ({ ...effect })) })),
    editableCharacter: (() => {
      const { biography: _biography, portrait: _portrait, ...editable } = character;
      const boardAppearance = character.boardAppearance ? { ...character.boardAppearance } : undefined;
      if (boardAppearance) {
        delete boardAppearance.imageDataUri;
        delete boardAppearance.modelDataUri;
      }
      return { ...editable, ...(boardAppearance ? { boardAppearance } : {}) };
    })(),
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
    || (snapshot.vehicleMovesOnDriverTurn !== undefined && typeof snapshot.vehicleMovesOnDriverTurn !== 'boolean')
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
        && typeof injury.severity === 'string' && typeof injury.isActive === 'boolean')
      && (character.level === undefined || Number.isFinite(character.level))
      && (character.armorClass === undefined || Number.isFinite(character.armorClass))
      && (character.conditions === undefined || (Array.isArray(character.conditions) && character.conditions.length <= 20 && character.conditions.every(item => typeof item === 'string')))
      && (character.effects === undefined || (Array.isArray(character.effects) && character.effects.length <= 20 && character.effects.every(item => typeof item === 'string')))
      && (character.equippedArmor === undefined || (Array.isArray(character.equippedArmor) && character.equippedArmor.length <= 4 && character.equippedArmor.every(item => typeof item === 'string')))
      && (character.dt === undefined || (Array.isArray(character.dt) && character.dt.length === 5 && character.dt.every(Number.isFinite)))
      && (character.dr === undefined || (Array.isArray(character.dr) && character.dr.length === 5 && character.dr.every(Number.isFinite))))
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

export function validatePlayerDMMessage(value: unknown): value is PlayerDMMessageIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || jsonUtf8ByteLength(value) > MAX_MULTIPLAYER_PACKET_BYTES) return false;
  const message = value as Partial<PlayerDMMessageIntent>;
  return typeof message.id === 'string' && message.id.length > 0 && message.id.length <= 100
    && typeof message.message === 'string' && message.message.trim().length > 0 && message.message.length <= 3000
    && typeof message.createdAt === 'number' && Number.isFinite(message.createdAt)
    && Object.keys(value).every(key => ['id', 'message', 'createdAt'].includes(key));
}

export function validatePlayerDMResponse(value: unknown): value is PlayerDMResponseIntent {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || jsonUtf8ByteLength(value) > MAX_MULTIPLAYER_PACKET_BYTES) return false;
  const response = value as Partial<PlayerDMResponseIntent>;
  return typeof response.messageId === 'string' && response.messageId.length > 0 && response.messageId.length <= 100
    && ['confirmed', 'denied'].includes(response.status ?? '')
    && typeof response.comment === 'string' && response.comment.length <= 1000
    && Object.keys(value).every(key => ['messageId', 'status', 'comment'].includes(key));
}

/** Host-to-player results are accepted only when the sender holds the admin (host) role. */
export function isHostSender(roles: readonly string[]): boolean {
  return roles.includes('admin');
}
