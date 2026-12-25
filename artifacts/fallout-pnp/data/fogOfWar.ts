import type { Character } from '../context/types.ts';
import {
  boardSightline,
  boardPositionFromWorld,
  cellDistance,
  cellPoint,
  pointCell,
  type BoardCell,
  type BoardGrid,
  type BoardToken,
  type TacticalBoard,
} from './tacticalBoard.ts';

export type FogBrushMode = 'reveal' | 'hide';
export type FogBrushSize = 1 | 3 | 5;
export type FogCellState = 'visible' | 'explored' | 'unexplored';
export interface FogBrushWorldPoint { x: number; y: number }

export const FOG_BRUSH_POLYLINE_STEP_RATIO = 0.35;

export interface FogBrushStrokeBuffer {
  strokeCells: Map<string, BoardCell>;
  pendingCells: Map<string, BoardCell>;
}

export interface BoardFogState {
  visibleCellKeys: ReadonlySet<string>;
  exploredCellKeys: ReadonlySet<string>;
  visibleTokenIds: ReadonlySet<string>;
  exploredCells: BoardCell[];
}

export function fogCellKey(cell: BoardCell): string {
  return `${cell.q}:${cell.r}`;
}

export function createFogBrushStrokeBuffer(): FogBrushStrokeBuffer {
  return { strokeCells: new Map(), pendingCells: new Map() };
}

export function accumulateFogBrushCells(
  buffer: FogBrushStrokeBuffer,
  cells: readonly BoardCell[],
): BoardCell[] {
  const added: BoardCell[] = [];
  for (const cell of cells) {
    const key = fogCellKey(cell);
    if (buffer.strokeCells.has(key)) continue;
    const copy = { q: cell.q, r: cell.r };
    buffer.strokeCells.set(key, copy);
    buffer.pendingCells.set(key, copy);
    added.push(copy);
  }
  return added;
}

export function takeFogBrushBatch(buffer: FogBrushStrokeBuffer): BoardCell[] {
  const batch = [...buffer.pendingCells.values()];
  buffer.pendingCells.clear();
  return batch;
}

export function clearFogBrushStrokeBuffer(buffer: FogBrushStrokeBuffer): void {
  buffer.strokeCells.clear();
  buffer.pendingCells.clear();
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

export function fogBrushFootprint(
  board: TacticalBoard,
  center: BoardCell,
  size: FogBrushSize = 1,
  continuous = false,
): BoardCell[] {
  const radius = (size - 1) / 2;
  const origin = cellPoint(center, board.grid, 1);
  const nearest = pointCell(origin.x, origin.y, board.grid, 1);
  if (radius === 0) {
    return cellIsOnBoard(board, nearest) ? [nearest] : [];
  }
  if (!continuous) {
    const cells: BoardCell[] = [];
    for (let r = nearest.r - radius; r <= nearest.r + radius; r++) {
      for (let q = nearest.q - radius; q <= nearest.q + radius; q++) {
        const cell = { q, r };
        if (cellIsOnBoard(board, cell) && cellDistance(cell, nearest, board.grid) <= radius) cells.push(cell);
      }
    }
    return cells;
  }

  const radiusMeters = radius * board.metersPerCell;
  const radiusSquared = radiusMeters * radiusMeters + 1e-8;
  const searchRadius = Math.ceil(radius * 2 + 1);
  const cells: BoardCell[] = [];
  for (let r = Math.floor(center.r - searchRadius); r <= Math.ceil(center.r + searchRadius); r++) {
    for (let q = Math.floor(center.q - searchRadius); q <= Math.ceil(center.q + searchRadius); q++) {
      const cell = { q, r };
      if (!cellIsOnBoard(board, cell)) continue;
      const point = cellPoint(cell, board.grid, 1);
      const dx = (point.x - origin.x) * board.metersPerCell;
      const dy = (point.y - origin.y) * board.metersPerCell;
      if (dx * dx + dy * dy <= radiusSquared) cells.push(cell);
    }
  }
  return cells;
}

/**
 * Rasterize a freehand board-world polyline only after the gesture ends.
 * Sampling at 0.35 cells keeps fast straight swipes from jumping over cells.
 */
export function rasterizeFogBrushPolyline(
  board: TacticalBoard,
  points: readonly FogBrushWorldPoint[],
  size: FogBrushSize,
  cellSize: number,
  continuous = false,
): BoardCell[] {
  if (points.length === 0 || !Number.isFinite(cellSize) || cellSize <= 0) return [];
  const cells = new Map<string, BoardCell>();
  const addAt = (x: number, y: number) => {
    const center = continuous
      ? boardPositionFromWorld(x, y, board.grid, cellSize)
      : pointCell(x, y, board.grid, cellSize);
    for (const cell of fogBrushFootprint(board, center, size, continuous)) {
      cells.set(fogCellKey(cell), cell);
    }
  };

  if (Number.isFinite(points[0].x) && Number.isFinite(points[0].y)) {
    addAt(points[0].x, points[0].y);
  }
  if (points.length === 1) {
    return [...cells.values()];
  }

  const maximumStep = cellSize * FOG_BRUSH_POLYLINE_STEP_RATIO;
  for (let index = 1; index < points.length; index++) {
    const start = points[index - 1];
    const end = points[index];
    if (![start.x, start.y, end.x, end.y].every(Number.isFinite)) continue;
    const distance = Math.hypot(end.x - start.x, end.y - start.y);
    const steps = Math.max(1, Math.ceil(distance / maximumStep));
    for (let step = 0; step <= steps; step++) {
      const t = step / steps;
      addAt(start.x + (end.x - start.x) * t, start.y + (end.y - start.y) * t);
    }
  }
  if (points.length > 1 && cells.size === 0) {
    const last = points[points.length - 1];
    if (Number.isFinite(last.x) && Number.isFinite(last.y)) addAt(last.x, last.y);
  }
  return [...cells.values()];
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

export function paintFogCells(
  board: TacticalBoard,
  cells: readonly BoardCell[],
  mode: FogBrushMode,
): TacticalBoard {
  if (board.fogOfWarEnabled !== true || cells.length === 0) return board;
  const revealed = new Map((board.fogRevealedCells ?? []).map(item => [fogCellKey(item), item]));
  const hidden = new Map((board.fogHiddenCells ?? []).map(item => [fogCellKey(item), item]));
  const explored = new Map((board.exploredCells ?? []).map(item => [fogCellKey(item), item]));
  let changed = false;
  const uniqueCells = new Map<string, BoardCell>();
  for (const cell of cells) {
    if (cellIsOnBoard(board, cell)) uniqueCells.set(fogCellKey(cell), cell);
  }
  for (const [key, cell] of uniqueCells) {
    if (mode === 'reveal') {
      if (!revealed.has(key) || hidden.has(key) || !explored.has(key)) changed = true;
      revealed.set(key, { q: cell.q, r: cell.r });
      hidden.delete(key);
      explored.set(key, { q: cell.q, r: cell.r });
    } else {
      if (revealed.has(key) || !hidden.has(key)) changed = true;
      revealed.delete(key);
      hidden.set(key, { q: cell.q, r: cell.r });
    }
  }
  if (!changed) return board;
  return {
    ...board,
    fogRevealedCells: [...revealed.values()],
    fogHiddenCells: [...hidden.values()],
    exploredCells: [...explored.values()],
  };
}

export function paintFogCell(
  board: TacticalBoard,
  cell: BoardCell,
  mode: FogBrushMode,
): TacticalBoard {
  return paintFogCells(board, [cell], mode);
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
