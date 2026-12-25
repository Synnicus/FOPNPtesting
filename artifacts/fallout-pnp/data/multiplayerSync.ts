import {
  applyCharacterBoardAppearance, isBoardImage, isBoardModel, isCharacterBoardAppearance,
  type ObstacleLibraryItem, type TacticalBoard,
} from './tacticalBoard.ts';
import { isBackgroundSceneryId } from './backgroundScenery.ts';
import { isTacticalNorthDirection, isTacticalTimeOfDay } from './combatLighting.ts';
import { computeBoardFogState } from './fogOfWar.ts';
import { DEFAULT_SKILLS, type Character, type CharacterBoardAppearance } from '../context/types.ts';
import type { SessionPublicCharacter } from './multiplayer.ts';
import {
  MAX_MULTIPLAYER_PACKET_BYTES, jsonUtf8ByteLength, splitJsonStringToPackets,
} from './utf8Chunks.ts';

/**
 * Wire protocol for live tactical-board sync. Pure and transport-free:
 *  - the host builds a public board view with character images and custom GLB/STL models replaced by content-addressed refs,
 *  - joining peers get the whole view, then small deltas keyed by token/obstacle/library id,
 *  - images stream separately in fixed-size chunks and are verified before use,
 *  - animation events are derived from state changes on the host.
 * Only user-authored character GLB/STL models are shared; obstacle models and Fallout 3 / New Vegas
 * game files never leave the host. Unsupported `data:` strings are dropped from the view.
 */

export const SYNC_CHUNK_CHARS = 11_000;
export const MAX_SYNC_ASSET_CHARS = 6_000_000;
const MAX_VIEW_JSON_BYTES = 2_000_000;
const MAX_ASSET_CHUNKS = 10_000;
const MAX_TOKENS = 500;
const MAX_OBSTACLES = 2000;
const MAX_LIBRARY = 500;
const MAX_ASSET_REFS = 2000;

export type SyncBoard = TacticalBoard;
export interface SyncBoardView {
  version: 1;
  mapId: string;
  mapName: string;
  board: SyncBoard;
  library: ObstacleLibraryItem[];
  /** Minimal public character data required to render the host's tactical board. */
  characters: SyncCharacterView[];
}

export type SyncCharacterView = Pick<Character,
  'id' | 'name' | 'type' | 'race' | 'currentHp' | 'maxHp' | 'currentAP' | 'maxAP'
  | 'isKnockedOut' | 'position' | 'inStorage' | 'raceTags' | 'vehicle' | 'portrait'
  | 'portraitFit' | 'portraitOffset' | 'boardAppearance' | 'fo3Appearance'>;

/** Character art shared for every campaign character, including characters not on the active map. */
export interface CharacterArtworkSnapshotEntry {
  id: string;
  portrait: string | null;
  portraitFit: Character['portraitFit'] | null;
  portraitOffset: Character['portraitOffset'] | null;
  boardAppearance: CharacterBoardAppearance | null;
}

export type CharacterArtworkSnapshot = CharacterArtworkSnapshotEntry[];

export function buildCharacterArtworkSnapshot(characters: readonly Character[]): CharacterArtworkSnapshot {
  return characters.map(character => ({
    id: character.id,
    portrait: character.portrait ?? null,
    portraitFit: character.portraitFit ?? null,
    portraitOffset: character.portraitOffset ?? null,
    boardAppearance: character.boardAppearance ?? null,
  }));
}

export function isCharacterArtworkSnapshot(value: unknown): value is CharacterArtworkSnapshot {
  if (!Array.isArray(value) || value.length > 2000) return false;
  const ids = new Set<string>();
  return value.every(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
    const item = entry as Partial<CharacterArtworkSnapshotEntry>;
    if (typeof item.id !== 'string' || item.id.length < 1 || item.id.length > 128 || ids.has(item.id)) return false;
    ids.add(item.id);
    const validPortrait = item.portrait === null || (typeof item.portrait === 'string'
      && item.portrait.length <= MAX_SYNC_ASSET_CHARS
      && (!item.portrait.startsWith('data:') || isBoardImage(item.portrait)));
    const validFit = item.portraitFit === null || item.portraitFit === 'cover' || item.portraitFit === 'contain';
    const validOffset = item.portraitOffset === null || (!!item.portraitOffset
      && Number.isFinite(item.portraitOffset.x) && item.portraitOffset.x >= 0 && item.portraitOffset.x <= 1
      && Number.isFinite(item.portraitOffset.y) && item.portraitOffset.y >= 0 && item.portraitOffset.y <= 1);
    const appearance = item.boardAppearance;
    const validAppearance = appearance === null || (!!appearance && isCharacterBoardAppearance(appearance)
      && (!appearance.modelDataUri || appearance.modelDataUri.length <= MAX_SYNC_ASSET_CHARS));
    return validPortrait && validFit && validOffset && validAppearance;
  });
}

/** Hydrate all shared character visuals onto the player's full campaign replica. */
export function mergeCharacterArtworkSnapshot(
  characters: readonly Character[],
  artwork: CharacterArtworkSnapshot,
): Character[] {
  const byId = new Map(artwork.map(entry => [entry.id, entry]));
  return characters.map(character => {
    const synced = byId.get(character.id);
    if (!synced) return character;
    const next = { ...character };
    if (synced.portrait === null) delete next.portrait;
    else next.portrait = synced.portrait;
    if (synced.portraitFit === null) delete next.portraitFit;
    else next.portraitFit = synced.portraitFit;
    if (synced.portraitOffset === null) delete next.portraitOffset;
    else next.portraitOffset = synced.portraitOffset;
    if (synced.boardAppearance === null) delete next.boardAppearance;
    else next.boardAppearance = synced.boardAppearance;
    return next;
  });
}

export function sameCharacterArtworkSnapshot(
  left: CharacterArtworkSnapshot,
  right: CharacterArtworkSnapshot,
): boolean {
  if (left.length !== right.length) return false;
  return left.every((entry, index) => {
    const other = right[index];
    if (!other || entry.id !== other.id || entry.portrait !== other.portrait
      || entry.portraitFit !== other.portraitFit
      || entry.portraitOffset?.x !== other.portraitOffset?.x
      || entry.portraitOffset?.y !== other.portraitOffset?.y) return false;
    const a = entry.boardAppearance;
    const b = other.boardAppearance;
    if (a === b) return true;
    if (!a || !b) return false;
    const keys = Object.keys(a) as (keyof CharacterBoardAppearance)[];
    const otherKeys = Object.keys(b);
    return keys.length === otherKeys.length && keys.every(key => a[key] === b[key]);
  });
}

/** Keep private campaign data local while refreshing tactical vitals from the host's live board view. */
export function mergeLiveBoardCharacterState(
  characters: readonly Character[],
  liveCharacters: readonly SyncCharacterView[],
): Character[] {
  const liveById = new Map(liveCharacters.map(character => [character.id, character]));
  return characters.map(character => {
    const live = liveById.get(character.id);
    if (!live) return character;
    const changed = character.currentHp !== live.currentHp
      || character.maxHp !== live.maxHp
      || character.currentAP !== live.currentAP
      || character.maxAP !== live.maxAP
      || character.isKnockedOut !== live.isKnockedOut
      || character.position !== live.position
      || character.inStorage !== live.inStorage
      || (live.vehicle !== undefined && character.vehicle !== live.vehicle);
    if (!changed) return character;
    return {
      ...character,
      currentHp: live.currentHp,
      maxHp: live.maxHp,
      currentAP: live.currentAP,
      maxAP: live.maxAP,
      isKnockedOut: live.isKnockedOut,
      position: live.position,
      inStorage: live.inStorage,
      ...(live.vehicle !== undefined ? { vehicle: live.vehicle } : {}),
    };
  });
}

const finiteOr = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * Expands a partial public character (board view and/or session snapshot) into a complete
 * Character so renderers never meet undefined fields. Private data is never present: SPECIAL,
 * skills, perks and inventory are neutral placeholders.
 */
export function hydrateSyncCharacter(
  view: Partial<SyncCharacterView> & { id: string },
  summary?: Partial<SessionPublicCharacter>,
): Character {
  const maxHp = Math.max(1, finiteOr(view.maxHp ?? summary?.maxHp, 1));
  const maxAP = Math.max(0, finiteOr(view.maxAP ?? summary?.maxAP, 0));
  return {
    id: view.id,
    name: typeof (view.name ?? summary?.name) === 'string' ? (view.name ?? summary?.name) as string : 'Unknown',
    type: view.type ?? summary?.type ?? 'npc',
    race: view.race ?? summary?.race ?? 'human',
    level: Math.max(1, finiteOr(summary?.level, 1)),
    xp: 0,
    special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
    maxHp,
    currentHp: finiteOr(view.currentHp ?? summary?.currentHp, maxHp),
    accumulatedRadiation: finiteOr(summary?.accumulatedRadiation, 0),
    armorClass: finiteOr(summary?.armorClass, 0),
    tempAC: finiteOr(summary?.tempAC, 0),
    maxAP,
    currentAP: finiteOr(view.currentAP ?? summary?.currentAP, maxAP),
    position: view.position ?? summary?.position ?? 'standing',
    sequence: 0,
    skills: { ...DEFAULT_SKILLS },
    taggedSkills: [],
    unspentSkillPoints: 0,
    perks: [],
    radiationResistance: 0,
    gasResistance: 0,
    electricityResistance: 0,
    weaponAmmoStates: [],
    injuries: [],
    isKnockedOut: view.isKnockedOut ?? summary?.isKnockedOut ?? false,
    knockOutRoundsLeft: 0,
    conditions: Array.isArray(summary?.conditions) ? [...summary.conditions] : [],
    inStorage: view.inStorage ?? false,
    ...(view.raceTags ? { raceTags: view.raceTags } : {}),
    ...(view.vehicle ? { vehicle: view.vehicle } : {}),
    ...(view.portrait ? { portrait: view.portrait } : {}),
    ...(view.portraitFit ? { portraitFit: view.portraitFit } : {}),
    ...(view.portraitOffset ? { portraitOffset: view.portraitOffset } : {}),
    ...(view.boardAppearance ? { boardAppearance: view.boardAppearance } : {}),
    ...(view.fo3Appearance ? { fo3Appearance: view.fo3Appearance } : {}),
  };
}

type SyncCharacterSource = Pick<Character, 'id' | 'inStorage'>
  & Partial<Omit<SyncCharacterView, 'id' | 'inStorage'>>;

// ── content-addressed asset ids ────────────────────────────────────────────

function cyrb53(text: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** `a1:<hash>-<length>`; the length lets receivers size-check chunks before accepting them. */
export function assetIdFor(data: string): string {
  return `a1:${cyrb53(data).toString(16)}-${data.length.toString(36)}`;
}

const ASSET_ID = /^a1:[0-9a-f]{1,14}-([0-9a-z]{1,8})$/;
const ASSET_REF = /^asset:(a1:[0-9a-f]{1,14}-[0-9a-z]{1,8})$/;

export function assetLengthFromId(id: string): number | null {
  const match = ASSET_ID.exec(id);
  if (!match) return null;
  const length = parseInt(match[1], 36);
  return Number.isSafeInteger(length) && length > 0 && length <= MAX_SYNC_ASSET_CHARS ? length : null;
}

const idCache = new Map<string, string>();
function cachedAssetId(data: string): string {
  const known = idCache.get(data);
  if (known) return known;
  const id = assetIdFor(data);
  if (idCache.size >= 256) idCache.delete(idCache.keys().next().value as string);
  idCache.set(data, id);
  return id;
}

// ── public board view ──────────────────────────────────────────────────────

const REMOVE = Symbol('remove');

function transform(value: unknown, onString: (text: string) => string | typeof REMOVE): unknown {
  if (typeof value === 'string') {
    const next = onString(value);
    return next === REMOVE ? REMOVE : next;
  }
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      const next = transform(item, onString);
      if (next !== REMOVE) out.push(next);
    }
    return out;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const next = transform(item, onString);
      if (next !== REMOVE) out[key] = next;
    }
    return out;
  }
  return value;
}

export interface BuiltBoardView { view: SyncBoardView; assets: Map<string, string> }

/** The board a player may see: no stored characters, and custom character media replaced by refs. */
export function buildSyncBoardView(source: {
  map: { id: string; name: string; board: TacticalBoard };
  library: readonly ObstacleLibraryItem[];
  characters: readonly SyncCharacterSource[];
}): BuiltBoardView {
  const fog = source.map.board.fogOfWarEnabled === true
    ? computeBoardFogState(source.map.board, source.characters as readonly Character[])
    : null;
  const visibleTokens = source.map.board.tokens.filter(token =>
    source.characters.some(character => character.id === token.characterId && !character.inStorage)
      && (!fog || fog.visibleTokenIds.has(token.characterId)),
  );
  const onBoard = new Set(visibleTokens.map(token => token.characterId));
  const characterById = new Map(source.characters.map(character => [character.id, character]));
  const usedLibrary = new Set(source.map.board.obstacles.map(obstacle => obstacle.libraryItemId).filter((id): id is string => !!id));
  const assets = new Map<string, string>();
  const externalizeModel = (text: string | undefined, format: unknown): string | undefined => {
    if (text === undefined || !isBoardModel(text, format) || text.length > MAX_SYNC_ASSET_CHARS) return undefined;
    const id = cachedAssetId(text);
    assets.set(id, text);
    return `asset:${id}`;
  };
  const externalize = (text: string): string | typeof REMOVE => {
    if (!text.startsWith('data:')) return text;
    if (!isBoardImage(text) || text.length > MAX_SYNC_ASSET_CHARS) return REMOVE;
    const id = cachedAssetId(text);
    assets.set(id, text);
    return `asset:${id}`;
  };
  const view = transform({
    version: 1,
    mapId: source.map.id,
    mapName: source.map.name,
    board: {
      ...source.map.board,
      tokens: visibleTokens
        .map(token => {
          const character = characterById.get(token.characterId);
          const applied = character ? applyCharacterBoardAppearance(token, character as Character) : token;
          return {
            ...applied,
            ...(applied.modelDataUri
              ? { modelDataUri: externalizeModel(applied.modelDataUri, applied.modelFormat) }
              : {}),
          };
        }),
    },
    library: source.library.filter(item => usedLibrary.has(item.id)),
    characters: source.characters.filter(character => onBoard.has(character.id)).filter((character): character is SyncCharacterSource & SyncCharacterView =>
      typeof character.name === 'string' && typeof character.type === 'string'
      && typeof character.race === 'string' && typeof character.currentHp === 'number'
      && typeof character.maxHp === 'number' && typeof character.currentAP === 'number'
      && typeof character.maxAP === 'number' && typeof character.isKnockedOut === 'boolean'
      && typeof character.position === 'string',
    ).map((character): SyncCharacterView => ({
      id: character.id, name: character.name, type: character.type, race: character.race,
      currentHp: character.currentHp, maxHp: character.maxHp, currentAP: character.currentAP,
      maxAP: character.maxAP, isKnockedOut: character.isKnockedOut, position: character.position,
      inStorage: character.inStorage, raceTags: character.raceTags, vehicle: character.vehicle,
      portrait: character.portrait, portraitFit: character.portraitFit,
      portraitOffset: character.portraitOffset,
      boardAppearance: character.boardAppearance
        ? {
          ...character.boardAppearance,
          ...(character.boardAppearance.modelDataUri
            ? { modelDataUri: externalizeModel(character.boardAppearance.modelDataUri, character.boardAppearance.modelFormat) }
            : {}),
        }
        : undefined,
      fo3Appearance: character.fo3Appearance,
    })),
  }, externalize) as SyncBoardView;
  return { view, assets };
}

export function collectAssetRefs(view: unknown): string[] {
  const ids = new Set<string>();
  transform(view, text => {
    const match = ASSET_REF.exec(text);
    if (match) ids.add(match[1]);
    return text;
  });
  return [...ids];
}

/** Replace refs with downloaded images; refs still in flight are omitted so renderers skip them. */
export function hydrateBoardView(view: SyncBoardView, getAsset: (id: string) => string | undefined): SyncBoardView {
  return transform(view, text => {
    const match = ASSET_REF.exec(text);
    if (!match) return text;
    return getAsset(match[1]) ?? REMOVE;
  }) as SyncBoardView;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function validSyncCharacter(value: unknown): value is SyncCharacterView {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && value.id.length <= 128
    && (value.name === undefined || (typeof value.name === 'string' && value.name.length <= 160))
    && (value.type === undefined || value.type === 'pc' || value.type === 'npc')
    && (value.race === undefined || typeof value.race === 'string')
    && (value.currentHp === undefined || (typeof value.currentHp === 'number' && Number.isFinite(value.currentHp)))
    && (value.maxHp === undefined || (typeof value.maxHp === 'number' && Number.isFinite(value.maxHp)))
    && (value.currentAP === undefined || (typeof value.currentAP === 'number' && Number.isFinite(value.currentAP)))
    && (value.maxAP === undefined || (typeof value.maxAP === 'number' && Number.isFinite(value.maxAP)))
    && (value.inStorage === undefined || typeof value.inStorage === 'boolean');
}

function hasInlineData(value: unknown): boolean {
  let found = false;
  transform(value, text => { if (text.startsWith('data:')) found = true; return text; });
  return found;
}

function validItems(value: unknown, max: number, key: string): boolean {
  return Array.isArray(value) && value.length <= max
    && value.every(item => isRecord(item) && typeof item[key] === 'string' && (item[key] as string).length <= 128);
}

function validBoardShape(board: unknown): board is SyncBoard {
  if (!isRecord(board)) return false;
  const validFogCells = (cells: unknown) => cells === undefined || (
    Array.isArray(cells)
    && cells.length <= (board.columns as number) * (board.rows as number)
    && cells.every(cell => isRecord(cell) && Number.isInteger(cell.q) && Number.isInteger(cell.r)
      && Math.abs(cell.q as number) <= 500 && Math.abs(cell.r as number) <= 500)
  );
  return (board.grid === 'hex' || board.grid === 'square')
    && typeof board.columns === 'number' && Number.isInteger(board.columns) && board.columns >= 1 && board.columns <= 500
    && typeof board.rows === 'number' && Number.isInteger(board.rows) && board.rows >= 1 && board.rows <= 500
    && typeof board.metersPerCell === 'number' && Number.isFinite(board.metersPerCell) && board.metersPerCell > 0
    && (board.skyboxEnabled === undefined || typeof board.skyboxEnabled === 'boolean')
    && (board.backgroundSceneryId === undefined || isBackgroundSceneryId(board.backgroundSceneryId))
    && (board.weatherLightingEnabled === undefined || typeof board.weatherLightingEnabled === 'boolean')
    && (board.atmosphericSoundEnabled === undefined || typeof board.atmosphericSoundEnabled === 'boolean')
    && (board.timeOfDay === undefined || isTacticalTimeOfDay(board.timeOfDay))
    && (board.northDirection === undefined || isTacticalNorthDirection(board.northDirection))
    && (board.fogOfWarEnabled === undefined || typeof board.fogOfWarEnabled === 'boolean')
    && (board.baseVisionRange === undefined
      || (typeof board.baseVisionRange === 'number' && Number.isFinite(board.baseVisionRange)
        && board.baseVisionRange >= 1 && board.baseVisionRange <= 200))
    && validFogCells(board.exploredCells)
    && validFogCells(board.fogRevealedCells)
    && validFogCells(board.fogHiddenCells)
    && validItems(board.tokens, MAX_TOKENS, 'characterId')
    && validItems(board.obstacles, MAX_OBSTACLES, 'id');
}

export function isSyncBoardView(value: unknown): value is SyncBoardView {
  if (!isRecord(value) || value.version !== 1) return false;
  if (typeof value.mapId !== 'string' || value.mapId.length > 128 || typeof value.mapName !== 'string' || value.mapName.length > 160) return false;
  if (!validBoardShape(value.board) || !validItems(value.library, MAX_LIBRARY, 'id')
    || !Array.isArray(value.characters) || value.characters.length > MAX_TOKENS
    || !value.characters.every(validSyncCharacter)) return false;
  if (hasInlineData(value)) return false;
  if (collectAssetRefs(value).length > MAX_ASSET_REFS) return false;
  try { return jsonUtf8ByteLength(value) <= MAX_VIEW_JSON_BYTES; } catch { return false; }
}

// ── deltas ─────────────────────────────────────────────────────────────────

interface Keyed { set: Record<string, unknown>[]; remove: string[] }
export interface SyncDelta {
  seq: number;
  baseSeq: number;
  mapName?: string;
  board?: Record<string, unknown>;
  boardRemove?: string[];
  tokens?: Keyed;
  obstacles?: Keyed;
  library?: Keyed;
  characters?: Keyed;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function keyedDiff(prev: readonly Record<string, unknown>[], next: readonly Record<string, unknown>[], key: string): Keyed | undefined {
  const before = new Map(prev.map(item => [item[key] as string, item]));
  const after = new Set(next.map(item => item[key] as string));
  const set = next.filter(item => !before.has(item[key] as string) || !same(before.get(item[key] as string), item));
  const remove = [...before.keys()].filter(id => !after.has(id));
  return set.length || remove.length ? { set, remove } : undefined;
}

/** `null` means the change is too large for a delta (a different map) and needs a full view. */
export function diffBoardView(prev: SyncBoardView, next: SyncBoardView, seq: number): SyncDelta | null | undefined {
  if (prev.mapId !== next.mapId) return null;
  const delta: SyncDelta = { seq, baseSeq: seq - 1 };
  if (prev.mapName !== next.mapName) delta.mapName = next.mapName;
  const changed: Record<string, unknown> = {};
  const removed: string[] = [];
  const a = prev.board as unknown as Record<string, unknown>;
  const b = next.board as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key === 'tokens' || key === 'obstacles') continue;
    if (!(key in b)) removed.push(key);
    else if (!same(a[key], b[key])) changed[key] = b[key];
  }
  if (Object.keys(changed).length) delta.board = changed;
  if (removed.length) delta.boardRemove = removed;
  const tokens = keyedDiff(prev.board.tokens as never, next.board.tokens as never, 'characterId');
  const obstacles = keyedDiff(prev.board.obstacles as never, next.board.obstacles as never, 'id');
  const library = keyedDiff(prev.library as never, next.library as never, 'id');
  const characters = keyedDiff(prev.characters as never, next.characters as never, 'id');
  if (tokens) delta.tokens = tokens;
  if (obstacles) delta.obstacles = obstacles;
  if (library) delta.library = library;
  if (characters) delta.characters = characters;
  return Object.keys(delta).length > 2 ? delta : undefined;
}

function applyKeyed<T extends Record<string, unknown>>(items: readonly T[], patch: Keyed | undefined, key: string): T[] {
  if (!patch) return [...items];
  const removed = new Set(patch.remove);
  const updates = new Map(patch.set.map(item => [item[key] as string, item as T]));
  const out: T[] = [];
  for (const item of items) {
    const id = item[key] as string;
    if (removed.has(id)) continue;
    out.push(updates.get(id) ?? item);
    updates.delete(id);
  }
  return [...out, ...updates.values()];
}

export function applyBoardDelta(view: SyncBoardView, delta: SyncDelta): SyncBoardView {
  const board = { ...(view.board as unknown as Record<string, unknown>), ...(delta.board ?? {}) };
  for (const key of delta.boardRemove ?? []) delete board[key];
  board.tokens = applyKeyed(view.board.tokens as never, delta.tokens, 'characterId');
  board.obstacles = applyKeyed(view.board.obstacles as never, delta.obstacles, 'id');
  return {
    ...view,
    mapName: delta.mapName ?? view.mapName,
    board: board as unknown as SyncBoard,
    library: applyKeyed(view.library as never, delta.library, 'id') as unknown as ObstacleLibraryItem[],
    characters: applyKeyed(view.characters as never, delta.characters, 'id') as unknown as SyncCharacterView[],
  };
}

function validKeyed(value: unknown, max: number, key: string): boolean {
  if (value === undefined) return true;
  return isRecord(value) && validItems(value.set, max, key)
    && Array.isArray(value.remove) && value.remove.length <= max
    && value.remove.every(id => typeof id === 'string' && id.length <= 128);
}

export function isSyncDelta(value: unknown): value is SyncDelta {
  if (!isRecord(value)) return false;
  if (!Number.isSafeInteger(value.seq) || !Number.isSafeInteger(value.baseSeq)) return false;
  if (value.mapName !== undefined && (typeof value.mapName !== 'string' || value.mapName.length > 160)) return false;
  if (value.board !== undefined && (!isRecord(value.board) || 'tokens' in value.board || 'obstacles' in value.board)) return false;
  if (value.boardRemove !== undefined
    && (!Array.isArray(value.boardRemove) || !value.boardRemove.every(key => typeof key === 'string'
      && !['tokens', 'obstacles', 'grid', 'columns', 'rows', 'metersPerCell', 'version'].includes(key)))) return false;
  if (!validKeyed(value.tokens, MAX_TOKENS, 'characterId') || !validKeyed(value.obstacles, MAX_OBSTACLES, 'id')
    || !validKeyed(value.library, MAX_LIBRARY, 'id') || !validKeyed(value.characters, MAX_TOKENS, 'id')) return false;
  if (hasInlineData(value)) return false;
  try { return jsonUtf8ByteLength(value) <= MAX_VIEW_JSON_BYTES; } catch { return false; }
}

/** A patched view must still be a valid view before it replaces what a player sees. */
export function applyValidatedDelta(view: SyncBoardView, delta: SyncDelta): SyncBoardView | null {
  const next = applyBoardDelta(view, delta);
  return isSyncBoardView(next) ? next : null;
}

// ── chunked asset streaming ────────────────────────────────────────────────

export interface AssetChunk { id: string; index: number; count: number; data: string }

export function chunkAsset(id: string, data: string): AssetChunk[] {
  return splitJsonStringToPackets(
    data,
    (index, count, slice) => ({ id, index, count, data: slice }),
    10_500,
  );
}

export type ChunkResult =
  | { status: 'partial'; id: string; received: number; count: number }
  | { status: 'complete'; id: string; data: string }
  | { status: 'rejected'; id: string; reason: string };

/** Reassembles chunked images and refuses anything that does not match its content-addressed id. */
export class AssetAssembler {
  private partial = new Map<string, { chunks: (string | undefined)[]; received: number; count: number }>();

  /** Only ids a player actually asked for are accepted. */
  accept(chunk: AssetChunk, wanted: (id: string) => boolean): ChunkResult {
    const id = typeof chunk?.id === 'string' ? chunk.id : '';
    const reject = (reason: string): ChunkResult => { this.partial.delete(id); return { status: 'rejected', id, reason }; };
    const total = assetLengthFromId(id);
    if (total === null) return reject('bad id');
    if (!wanted(id)) return reject('unrequested');
    if (!isAssetChunk(chunk) || chunk.count > MAX_ASSET_CHUNKS || chunk.data.length > total
      || (chunk.index < chunk.count - 1 && chunk.data.length < Math.max(1, Math.floor(total / chunk.count / 2)))) {
      return reject('bad size');
    }
    let entry = this.partial.get(id);
    if (!entry) {
      entry = { chunks: new Array(chunk.count), received: 0, count: chunk.count };
      this.partial.set(id, entry);
    } else if (entry.count !== chunk.count) return reject('count changed');
    if (entry.chunks[chunk.index] === undefined) { entry.chunks[chunk.index] = chunk.data; entry.received += 1; }
    if (entry.received < entry.count) return { status: 'partial', id, received: entry.received, count: entry.count };
    this.partial.delete(id);
    const data = entry.chunks.join('');
    if (data.length !== total) return reject('bad total size');
    if (assetIdFor(data) !== id) return reject('hash mismatch');
    if (!isBoardImage(data)) return reject('not an image');
    return { status: 'complete', id, data };
  }

  clear() { this.partial.clear(); }
}

export function isAssetWant(value: unknown): value is { ids: string[] } {
  return isRecord(value) && Array.isArray(value.ids) && value.ids.length >= 1 && value.ids.length <= 64
    && value.ids.every(id => typeof id === 'string' && assetLengthFromId(id) !== null);
}

export function isAssetChunk(value: unknown): value is AssetChunk {
  return isRecord(value) && typeof value.id === 'string' && value.id.length <= 128
    && Number.isInteger(value.index) && Number.isInteger(value.count)
    && (value.count as number) >= 1 && (value.count as number) <= MAX_ASSET_CHUNKS
    && (value.index as number) >= 0 && (value.index as number) < (value.count as number)
    && typeof value.data === 'string' && value.data.length <= SYNC_CHUNK_CHARS
    && jsonUtf8ByteLength(value) <= MAX_MULTIPLAYER_PACKET_BYTES;
}

// ── animation events ───────────────────────────────────────────────────────

export type SyncStance = 'standing' | 'crouch' | 'prone' | 'unconscious' | 'dead';
export type SyncEvent =
  | { kind: 'move'; characterId: string; from: { q: number; r: number }; to: { q: number; r: number } }
  | { kind: 'attack'; attackerId: string; defenderId?: string }
  | { kind: 'damage'; characterId: string; amount: number }
  | { kind: 'heal'; characterId: string; amount: number }
  | { kind: 'stance'; characterId: string; stance: SyncStance };

export interface SyncObservation {
  characters: { id: string; type: string; hp: number; maxHp: number; position?: string }[];
  tokens: { characterId: string; q: number; r: number }[];
  log: { id: string; kind: string; attackerId?: string; defenderId?: string }[];
}

function stanceOf(character: SyncObservation['characters'][number]): SyncStance {
  if (character.hp <= -character.maxHp) return 'dead';
  if (character.hp <= 0) return character.type === 'pc' ? 'unconscious' : 'dead';
  return character.position === 'prone' ? 'prone' : character.position === 'crouching' ? 'crouch' : 'standing';
}

const MAX_EVENTS = 24;

export function deriveSyncEvents(prev: SyncObservation | null, next: SyncObservation): SyncEvent[] {
  if (!prev) return [];
  const events: SyncEvent[] = [];
  const knownLog = new Set(prev.log.map(entry => entry.id));
  for (const entry of next.log) {
    if (knownLog.has(entry.id) || entry.kind !== 'attack' || !entry.attackerId) continue;
    events.push({ kind: 'attack', attackerId: entry.attackerId, ...(entry.defenderId ? { defenderId: entry.defenderId } : {}) });
  }
  const before = new Map(prev.characters.map(character => [character.id, character]));
  for (const character of next.characters) {
    const old = before.get(character.id);
    if (!old) continue;
    if (character.hp < old.hp) events.push({ kind: 'damage', characterId: character.id, amount: old.hp - character.hp });
    else if (character.hp > old.hp) events.push({ kind: 'heal', characterId: character.id, amount: character.hp - old.hp });
    const stance = stanceOf(character);
    if (stance !== stanceOf(old)) events.push({ kind: 'stance', characterId: character.id, stance });
  }
  const tokensBefore = new Map(prev.tokens.map(token => [token.characterId, token]));
  for (const token of next.tokens) {
    const old = tokensBefore.get(token.characterId);
    if (old && (old.q !== token.q || old.r !== token.r)) {
      events.push({ kind: 'move', characterId: token.characterId, from: { q: old.q, r: old.r }, to: { q: token.q, r: token.r } });
    }
  }
  return events.slice(0, MAX_EVENTS);
}

const finiteCell = (cell: unknown) => isRecord(cell)
  && typeof cell.q === 'number' && Number.isFinite(cell.q)
  && typeof cell.r === 'number' && Number.isFinite(cell.r)
  && Math.abs(cell.q) <= 5000 && Math.abs(cell.r) <= 5000;
const idOf = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 128;

export function isSyncEvent(value: unknown): value is SyncEvent {
  if (!isRecord(value)) return false;
  switch (value.kind) {
    case 'move': return idOf(value.characterId) && finiteCell(value.from) && finiteCell(value.to);
    case 'attack': return idOf(value.attackerId) && (value.defenderId === undefined || idOf(value.defenderId));
    case 'damage': case 'heal':
      return idOf(value.characterId) && typeof value.amount === 'number' && Number.isFinite(value.amount) && value.amount >= 0 && value.amount <= 100_000;
    case 'stance':
      return idOf(value.characterId) && ['standing', 'crouch', 'prone', 'unconscious', 'dead'].includes(value.stance as string);
    default: return false;
  }
}

export function isSyncEventBatch(value: unknown): value is { events: SyncEvent[] } {
  return isRecord(value) && Array.isArray(value.events) && value.events.length <= MAX_EVENTS && value.events.every(isSyncEvent);
}
