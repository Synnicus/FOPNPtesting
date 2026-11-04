import type { Character } from '../context/types.ts';
import {
  applyCharacterBoardAppearance,
  boardAppearanceFromToken,
  type BoardToken,
  type TacticalBoard,
} from './tacticalBoard.ts';

export interface CampaignSnapshotStorage {
  setItem(key: string, value: string): Promise<void>;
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
  try {
    await storage.setItem(key, serializedState);
    return true;
  } catch {
    return false;
  }
}
