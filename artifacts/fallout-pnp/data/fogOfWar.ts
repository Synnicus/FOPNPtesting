import type { Character } from '../context/types.ts';
import {
  boardSightline,
  cellDistance,
  type BoardCell,
  type BoardToken,
  type TacticalBoard,
} from './tacticalBoard.ts';

export type FogBrushMode = 'reveal' | 'hide';
export type FogCellState = 'visible' | 'explored' | 'unexplored';

export interface BoardFogState {
  visibleCellKeys: ReadonlySet<string>;
  exploredCellKeys: ReadonlySet<string>;
  visibleTokenIds: ReadonlySet<string>;
  exploredCells: BoardCell[];
}

export function fogCellKey(cell: BoardCell): string {
  return `${cell.q}:${cell.r}`;
}

export function perceptionVisionBonus(perception: number): number {
  return Math.max(0, Math.floor((perception - 5) / 2));
}

function boardCellsInRange(board: TacticalBoard, origin: BoardCell, range: number): BoardCell[] {
  const cells: BoardCell[] = [];
  const minR = Math.max(0, Math.floor(origin.r - range));
  const maxR = Math.min(board.rows - 1, Math.ceil(origin.r + range));
  for (let r = minR; r <= maxR; r++) {
    const rowOffset = board.grid === 'hex' ? Math.floor(r / 2) : 0;
    const minQ = board.grid === 'hex' ? -rowOffset : 0;
    const maxQ = board.columns - 1 - rowOffset;
    const startQ = Math.max(minQ, Math.floor(origin.q - range));
    const endQ = Math.min(maxQ, Math.ceil(origin.q + range));
    for (let q = startQ; q <= endQ; q++) {
      const cell = { q, r };
      if (cellDistance(origin, cell, board.grid) <= range) cells.push(cell);
    }
  }
  return cells;
}

function cellIsOnBoard(board: TacticalBoard, cell: BoardCell): boolean {
  if (!Number.isInteger(cell.q) || !Number.isInteger(cell.r) || cell.r < 0 || cell.r >= board.rows) return false;
  const rowOffset = board.grid === 'hex' ? Math.floor(cell.r / 2) : 0;
  const column = cell.q + rowOffset;
  return column >= 0 && column < board.columns;
}

export function allTacticalBoardCells(board: TacticalBoard): BoardCell[] {
  const cells: BoardCell[] = [];
  for (let r = 0; r < board.rows; r++) {
    const rowOffset = board.grid === 'hex' ? Math.floor(r / 2) : 0;
    for (let column = 0; column < board.columns; column++) {
      cells.push({ q: column - rowOffset, r });
    }
  }
  return cells;
}

export function computeBoardFogState(
  board: TacticalBoard,
  characters: readonly Character[],
): BoardFogState {
  const visibleCellKeys = new Set<string>();
  const exploredCellKeys = new Set<string>();
  const visibleTokenIds = new Set<string>();
  if (board.fogOfWarEnabled !== true) {
    board.tokens.forEach(token => visibleTokenIds.add(token.characterId));
    return { visibleCellKeys, exploredCellKeys, visibleTokenIds, exploredCells: [] };
  }

  const characterById = new Map(characters.map(character => [character.id, character]));
  for (const source of board.tokens) {
    const character = characterById.get(source.characterId);
    if (!character || character.type !== 'pc' || character.inStorage) continue;
    const perception = character.special?.perception ?? 5;
    const range = Math.max(1, Math.min(200,
      (board.baseVisionRange ?? 8) + perceptionVisionBonus(perception),
    ));
    for (const targetCell of boardCellsInRange(board, source, range)) {
      const target: BoardToken = {
        characterId: `fog-target-${targetCell.q}-${targetCell.r}`,
        ...targetCell,
        width: 1,
        length: 1,
        facing: 0,
        speedKph: 0,
      };
      if (boardSightline(source, target, board, { fogVision: true }).clear) {
        visibleCellKeys.add(fogCellKey(targetCell));
      }
    }
  }

  const manuallyRevealed = new Set(
    (board.fogRevealedCells ?? []).filter(cell => cellIsOnBoard(board, cell)).map(fogCellKey),
  );
  const manuallyHidden = new Set(
    (board.fogHiddenCells ?? []).filter(cell => cellIsOnBoard(board, cell)).map(fogCellKey),
  );
  for (const key of manuallyRevealed) visibleCellKeys.add(key);
  for (const key of manuallyHidden) visibleCellKeys.delete(key);
  for (const cell of board.exploredCells ?? []) {
    if (cellIsOnBoard(board, cell)) exploredCellKeys.add(fogCellKey(cell));
  }
  for (const key of visibleCellKeys) exploredCellKeys.add(key);
  manuallyRevealed.forEach(key => exploredCellKeys.add(key));

  for (const token of board.tokens) {
    const character = characterById.get(token.characterId);
    if (character?.type === 'pc' || visibleCellKeys.has(fogCellKey(token))) {
      visibleTokenIds.add(token.characterId);
    }
  }

  const exploredCells = [...exploredCellKeys].map(key => {
    const [q, r] = key.split(':').map(Number);
    return { q, r };
  });
  return { visibleCellKeys, exploredCellKeys, visibleTokenIds, exploredCells };
}

export function fogCellState(state: BoardFogState, cell: BoardCell): FogCellState {
  const key = fogCellKey(cell);
  if (state.visibleCellKeys.has(key)) return 'visible';
  return state.exploredCellKeys.has(key) ? 'explored' : 'unexplored';
}

export function updateExploredFogCells(
  board: TacticalBoard,
  characters: readonly Character[],
): TacticalBoard {
  if (board.fogOfWarEnabled !== true) return board;
  const next = computeBoardFogState(board, characters).exploredCells;
  const current = board.exploredCells ?? [];
  if (current.length === next.length && current.every((cell, index) => fogCellKey(cell) === fogCellKey(next[index]))) {
    return board;
  }
  return { ...board, exploredCells: next };
}

export function paintFogCell(
  board: TacticalBoard,
  cell: BoardCell,
  mode: FogBrushMode,
): TacticalBoard {
  if (board.fogOfWarEnabled !== true || !cellIsOnBoard(board, cell)) return board;
  const key = fogCellKey(cell);
  const revealed = new Map((board.fogRevealedCells ?? []).map(item => [fogCellKey(item), item]));
  const hidden = new Map((board.fogHiddenCells ?? []).map(item => [fogCellKey(item), item]));
  const explored = new Map((board.exploredCells ?? []).map(item => [fogCellKey(item), item]));
  if (mode === 'reveal') {
    revealed.set(key, { q: cell.q, r: cell.r });
    hidden.delete(key);
    explored.set(key, { q: cell.q, r: cell.r });
  } else {
    revealed.delete(key);
    hidden.set(key, { q: cell.q, r: cell.r });
  }
  return {
    ...board,
    fogRevealedCells: [...revealed.values()],
    fogHiddenCells: [...hidden.values()],
    exploredCells: [...explored.values()],
  };
}

export function resetBoardFog(board: TacticalBoard): TacticalBoard {
  return {
    ...board,
    exploredCells: [],
    fogRevealedCells: [],
    fogHiddenCells: [],
  };
}

export function revealAllBoardFog(board: TacticalBoard): TacticalBoard {
  const cells = allTacticalBoardCells(board);
  return {
    ...board,
    fogOfWarEnabled: true,
    exploredCells: cells,
    fogRevealedCells: cells,
    fogHiddenCells: [],
  };
}
