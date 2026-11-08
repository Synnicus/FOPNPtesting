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
