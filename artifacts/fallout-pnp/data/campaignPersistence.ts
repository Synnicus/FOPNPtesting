import type { Character } from '../context/types.ts';
import {
  applyCharacterBoardAppearance,
  boardAppearanceFromToken,
  type TacticalBoard,
} from './tacticalBoard.ts';

export interface CampaignSnapshotStorage {
  setItem(key: string, value: string): Promise<void>;
  getItem?(key: string): Promise<string | null>;
  removeItem?(key: string): Promise<void>;
}

export function createCampaignSaveAttemptTracker(onLatestResult: (saved: boolean) => void) {
  let latestAttempt = 0;
  return {
    begin() {
      return ++latestAttempt;
    },
    complete(attempt: number, saved: boolean) {
      if (attempt !== latestAttempt) return false;
      onLatestResult(saved);
      return true;
    },
  };
}

const CAMPAIGN_DATABASE_NAME = 'fallout-pnp-campaigns';
const CAMPAIGN_STORE_NAME = 'snapshots';
const CAMPAIGN_DATABASE_VERSION = 1;
const CAMPAIGN_AUTO_BACKUP_DATABASE_NAME = 'fallout-pnp-auto-backups';
const CAMPAIGN_AUTO_BACKUP_STORE_NAME = 'campaigns';
const CAMPAIGN_AUTO_BACKUP_DATABASE_VERSION = 1;

export const CAMPAIGN_AUTO_BACKUP_LIMIT = 5;
export const CAMPAIGN_AUTO_BACKUP_EDIT_INTERVAL_MS = 10 * 60 * 1000;

export type CampaignAutoBackupReason = 'edit' | 'before-time' | 'before-encounter' | 'before-restore';

export interface CampaignAutoBackup {
  id: string;
  campaignKey: string;
  campaignName: string;
  createdAt: number;
  reason: CampaignAutoBackupReason;
  serializedState: string;
}

export interface CampaignAutoBackupInput {
  campaignName: string;
  campaignId?: string;
  serializedState: string;
  reason: CampaignAutoBackupReason;
  timestamp?: number;
}

/** Prefer a persisted local identity so renames and duplicate campaign names stay separate. */
export function campaignAutoBackupKey(campaignName: string, campaignId?: string): string {
  const id = campaignId?.trim();
  return id ? `campaign:${id}` : campaignName.trim().normalize('NFKC').toLocaleLowerCase() || 'my campaign';
}

function browserIndexedDb(): IDBFactory | null {
  return typeof indexedDB === 'undefined' ? null : indexedDB;
}

function openCampaignDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(CAMPAIGN_DATABASE_NAME, CAMPAIGN_DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(CAMPAIGN_STORE_NAME)) {
        database.createObjectStore(CAMPAIGN_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Campaign database could not be opened.'));
    request.onblocked = () => reject(new Error('Campaign database upgrade is blocked.'));
  });
}

function openCampaignAutoBackupDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(CAMPAIGN_AUTO_BACKUP_DATABASE_NAME, CAMPAIGN_AUTO_BACKUP_DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(CAMPAIGN_AUTO_BACKUP_STORE_NAME)) {
        database.createObjectStore(CAMPAIGN_AUTO_BACKUP_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Campaign recovery database could not be opened.'));
    request.onblocked = () => reject(new Error('Campaign recovery database upgrade is blocked.'));
  });
}

async function readIndexedSnapshot(factory: IDBFactory, key: string): Promise<string | null> {
  const database = await openCampaignDatabase(factory);
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(CAMPAIGN_STORE_NAME, 'readonly');
      const request = transaction.objectStore(CAMPAIGN_STORE_NAME).get(key);
      request.onsuccess = () => resolve(typeof request.result === 'string' ? request.result : null);
      request.onerror = () => reject(request.error ?? new Error('Campaign snapshot could not be read.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Campaign snapshot read was interrupted.'));
    });
  } finally {
    database.close();
  }
}

async function writeIndexedSnapshot(factory: IDBFactory, key: string, value: string): Promise<void> {
  const database = await openCampaignDatabase(factory);
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(CAMPAIGN_STORE_NAME, 'readwrite');
      transaction.objectStore(CAMPAIGN_STORE_NAME).put(value, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Campaign snapshot could not be saved.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Campaign snapshot save was interrupted.'));
    });
  } finally {
    database.close();
  }
}

/** Read IndexedDB on web, migrating an older AsyncStorage/localStorage save once. */
export async function loadCampaignSnapshot(
  storage: CampaignSnapshotStorage,
  key: string,
): Promise<string | null> {
  const factory = browserIndexedDb();
  if (!factory || !storage.getItem) return storage.getItem ? storage.getItem(key) : null;

  try {
    const existing = await readIndexedSnapshot(factory, key);
    if (existing !== null) return existing;
  } catch {
    return storage.getItem(key);
  }

  const legacy = await storage.getItem(key);
  if (legacy !== null) {
    try {
      await writeIndexedSnapshot(factory, key, legacy);
      await storage.removeItem?.(key);
    } catch {
      // Keep the legacy copy if migration cannot complete; it remains readable.
    }
  }
  return legacy;
}

type CampaignSnapshotState = {
  characters: Character[];
  tacticalBoard: TacticalBoard;
  tacticalMaps: Array<{ board: TacticalBoard }>;
};

/**
 * Keep large character model blobs in their character-owned appearance only.
 * Board tokens duplicate those bytes in the active board and every saved map,
 * which can exceed browser storage quotas even when one copy would fit.
 */
export function compactCampaignSnapshotState<T extends CampaignSnapshotState>(state: T): T {
  const boards = [state.tacticalBoard, ...state.tacticalMaps.map(map => map.board)];
  const legacyAppearances = new Map<string, NonNullable<Character['boardAppearance']>>();
  for (const board of boards) {
    for (const token of board.tokens) {
      if (!token.modelDataUri || legacyAppearances.has(token.characterId)) continue;
      const character = state.characters.find(item => item.id === token.characterId);
      if (!character || character.boardAppearance !== undefined) continue;
      const appearance = boardAppearanceFromToken(token);
      if (appearance) legacyAppearances.set(token.characterId, appearance);
    }
  }

  const characters = state.characters.map(character => {
    const legacyAppearance = legacyAppearances.get(character.id);
    return character.boardAppearance === undefined && legacyAppearance
      ? { ...character, boardAppearance: legacyAppearance }
      : character;
  });
  const charactersById = new Map(characters.map(character => [character.id, character]));
  const compactBoard = (board: TacticalBoard): TacticalBoard => ({
    ...board,
    tokens: board.tokens.map(token => {
      const character = charactersById.get(token.characterId);
      if (!token.modelDataUri || !character || character.boardAppearance === undefined) return token;
      const { modelDataUri: _storedOnCharacter, ...withoutDuplicateModel } = token;
      return withoutDuplicateModel;
    }),
  });

  return {
    ...state,
    characters,
    tacticalBoard: compactBoard(state.tacticalBoard),
    tacticalMaps: state.tacticalMaps.map(map => ({ ...map, board: compactBoard(map.board) })),
  } as T;
}

/** Rebuild the render-ready token fields after loading the compact snapshot. */
export function restoreCampaignBoardAppearances<T extends CampaignSnapshotState>(state: T): T {
  const charactersById = new Map(state.characters.map(character => [character.id, character]));
  const restoreBoard = (board: TacticalBoard): TacticalBoard => ({
    ...board,
    tokens: board.tokens.map(token => {
      const character = charactersById.get(token.characterId);
      return character ? applyCharacterBoardAppearance(token, character) : token;
    }),
  });
  return {
    ...state,
    tacticalBoard: restoreBoard(state.tacticalBoard),
    tacticalMaps: state.tacticalMaps.map(map => ({ ...map, board: restoreBoard(map.board) })),
  } as T;
}

export async function saveCampaignSnapshot(
  storage: CampaignSnapshotStorage,
  key: string,
  serializedState: string,
): Promise<boolean> {
  const factory = browserIndexedDb();
  if (factory) {
    try {
      await writeIndexedSnapshot(factory, key, serializedState);
      try {
        await storage.removeItem?.(key);
      } catch {
        // A saved IndexedDB snapshot is authoritative even if old local data cannot be removed.
      }
      return true;
    } catch {
      // Fall back to the platform storage so save errors remain visible if both fail.
    }
  }
  try {
    await storage.setItem(key, serializedState);
    return true;
  } catch {
    return false;
  }
}

function isCampaignAutoBackup(value: unknown): value is CampaignAutoBackup {
  if (!value || typeof value !== 'object') return false;
  const backup = value as Partial<CampaignAutoBackup>;
  return typeof backup.id === 'string'
    && typeof backup.campaignKey === 'string'
    && typeof backup.campaignName === 'string'
    && Number.isFinite(backup.createdAt)
    && ['edit', 'before-time', 'before-encounter', 'before-restore'].includes(String(backup.reason))
    && typeof backup.serializedState === 'string';
}

function normalizeCampaignAutoBackups(value: unknown, campaignKey: string): CampaignAutoBackup[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isCampaignAutoBackup)
    .filter(backup => backup.campaignKey === campaignKey)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, CAMPAIGN_AUTO_BACKUP_LIMIT);
}

function autoBackupStorageKey(campaignKey: string): string {
  return `@fallout_pnp_auto_backups_v1:${encodeURIComponent(campaignKey)}`;
}

async function readIndexedAutoBackups(factory: IDBFactory, campaignKey: string): Promise<CampaignAutoBackup[]> {
  const database = await openCampaignAutoBackupDatabase(factory);
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(CAMPAIGN_AUTO_BACKUP_STORE_NAME, 'readonly');
      const request = transaction.objectStore(CAMPAIGN_AUTO_BACKUP_STORE_NAME).get(campaignKey);
      request.onsuccess = () => resolve(normalizeCampaignAutoBackups(request.result, campaignKey));
      request.onerror = () => reject(request.error ?? new Error('Campaign recovery history could not be read.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Campaign recovery history read was interrupted.'));
    });
  } finally {
    database.close();
  }
}

async function updateIndexedAutoBackups(
  factory: IDBFactory,
  campaignKey: string,
  update: (current: CampaignAutoBackup[]) => { next: CampaignAutoBackup[]; result: CampaignAutoBackup | null },
): Promise<CampaignAutoBackup | null> {
  const database = await openCampaignAutoBackupDatabase(factory);
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(CAMPAIGN_AUTO_BACKUP_STORE_NAME, 'readwrite');
      const store = transaction.objectStore(CAMPAIGN_AUTO_BACKUP_STORE_NAME);
      const request = store.get(campaignKey);
      let result: CampaignAutoBackup | null = null;
      let shouldWrite = false;
      request.onsuccess = () => {
        const current = normalizeCampaignAutoBackups(request.result, campaignKey);
        const updated = update(current);
        result = updated.result;
        if (result) {
          store.put(updated.next, campaignKey);
          shouldWrite = true;
        }
      };
      request.onerror = () => reject(request.error ?? new Error('Campaign recovery history could not be updated.'));
      transaction.oncomplete = () => resolve(shouldWrite ? result : null);
      transaction.onerror = () => reject(transaction.error ?? new Error('Campaign recovery history could not be saved.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Campaign recovery history save was interrupted.'));
    });
  } finally {
    database.close();
  }
}

async function readFallbackAutoBackups(
  storage: CampaignSnapshotStorage,
  campaignKey: string,
): Promise<CampaignAutoBackup[]> {
  const raw = await storage.getItem?.(autoBackupStorageKey(campaignKey));
  if (!raw) return [];
  try {
    return normalizeCampaignAutoBackups(JSON.parse(raw), campaignKey);
  } catch {
    return [];
  }
}

const autoBackupWriteQueues = new Map<string, Promise<void>>();

function serializeAutoBackupWrite<T>(campaignKey: string, operation: () => Promise<T>): Promise<T> {
  const previous = autoBackupWriteQueues.get(campaignKey) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(operation);
  autoBackupWriteQueues.set(campaignKey, next.then(() => {}, () => {}));
  return next;
}

export async function listCampaignAutoBackups(
  storage: CampaignSnapshotStorage,
  campaignName: string,
  campaignId?: string,
): Promise<CampaignAutoBackup[]> {
  const campaignKey = campaignAutoBackupKey(campaignName, campaignId);
  const factory = browserIndexedDb();
  if (factory) {
    try {
      return await readIndexedAutoBackups(factory, campaignKey);
    } catch {
      // Use the local platform store if IndexedDB is unavailable or damaged.
    }
  }
  return readFallbackAutoBackups(storage, campaignKey);
}

/**
 * Save the current state to local recovery history. Edit snapshots are throttled;
 * explicit pre-change snapshots always save, even when a recent edit snapshot exists.
 */
export async function createCampaignAutoBackup(
  storage: CampaignSnapshotStorage,
  input: CampaignAutoBackupInput,
): Promise<CampaignAutoBackup | null> {
  const campaignKey = campaignAutoBackupKey(input.campaignName, input.campaignId);
  const createdAt = input.timestamp ?? Date.now();
  const factory = browserIndexedDb();

  return serializeAutoBackupWrite(campaignKey, async () => {
    const backup: CampaignAutoBackup = {
      id: `${createdAt}-${Math.random().toString(36).slice(2, 9)}`,
      campaignKey,
      campaignName: input.campaignName.trim() || 'My Campaign',
      createdAt,
      reason: input.reason,
      serializedState: input.serializedState,
    };
    const update = (current: CampaignAutoBackup[]) => {
      const mostRecent = current[0];
      if (input.reason === 'edit' && mostRecent
        && createdAt - mostRecent.createdAt < CAMPAIGN_AUTO_BACKUP_EDIT_INTERVAL_MS) {
        return { next: current, result: null };
      }
      const next = [backup, ...current.filter(item => item.id !== backup.id)]
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, CAMPAIGN_AUTO_BACKUP_LIMIT);
      return { next, result: backup };
    };

    if (factory) {
      try {
        return await updateIndexedAutoBackups(factory, campaignKey, update);
      } catch {
        // Fall through to the local platform store if IndexedDB fails.
      }
    }

    const current = await readFallbackAutoBackups(storage, campaignKey);
    const updated = update(current);
    if (!updated.result) return null;
    await storage.setItem(autoBackupStorageKey(campaignKey), JSON.stringify(updated.next));
    return updated.result;
  });
}
