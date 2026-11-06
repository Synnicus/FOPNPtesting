import type { AreaDamageZone } from './areaEffects.ts';
import { cellDistance, type BoardCell, type TacticalBoard } from './tacticalBoard.ts';

export interface BlastZoneCellHighlight {
  cell: BoardCell;
  color: string;
  zoneId: string;
}

/** Color each on-board cell using the same inclusive boundaries as blast assignment. */
export function buildBlastZoneCellHighlights(
  board: Pick<TacticalBoard, 'grid' | 'columns' | 'rows' | 'metersPerCell'>,
  impact: BoardCell | null,
  zones: readonly Pick<AreaDamageZone, 'id' | 'minDistance' | 'maxDistance'>[],
  colors: readonly string[],
): BlastZoneCellHighlight[] {
  if (!impact || !zones.length || !colors.length) return [];

  const highlights: BlastZoneCellHighlight[] = [];
  for (let row = 0; row < board.rows; row++) {
    for (let column = 0; column < board.columns; column++) {
      const cell = {
        q: board.grid === 'hex' ? column - Math.floor(row / 2) : column,
        r: row,
      };
      const distance = cellDistance(impact, cell, board.grid) * board.metersPerCell;
      const zoneIndex = zones.findIndex(zone =>
        Math.ceil(distance) >= zone.minDistance && distance <= zone.maxDistance,
      );
      if (zoneIndex < 0) continue;

      highlights.push({
        cell,
        color: colors[zoneIndex % colors.length],
        zoneId: zones[zoneIndex].id,
      });
    }
  }
  return highlights;
}
