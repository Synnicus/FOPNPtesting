import { parseNif, type NifFile } from './nif.ts';

/** Havok units are 7 Gamebryo units. */
const HAVOK_TO_GAMEBRYO = 7;
/** Meters per Gamebryo unit (matches FO3_UNIT_SCALE in model.ts). */
const METERS_PER_UNIT = 0.01428;

export interface Fo3CollisionBounds {
  /** Where the bounds came from: the mesh's Havok collision, or its visible geometry. */
  source: 'havok' | 'bounds';
  /** Axis-aligned extents in meters on the ground plane and vertically. */
  width: number;
  length: number;
  height: number;
  /** Centre offset in meters (ground plane x/y, then up). */
  centerX: number;
  centerY: number;
  minZ: number;
}

function collectPoints(file: NifFile): number[][] {
  const seen = new Set<number>();
  const clouds: number[][] = [];
  const walk = (index: number) => {
    if (index < 0 || seen.has(index)) return;
    seen.add(index);
    const data = file.blocks[index]?.data;
    if (data?.kind !== 'havok') return;
    if (data.points) clouds.push(Array.from(data.points));
    for (const ref of data.refs) walk(ref);
  };
  for (const block of file.blocks) if (block.type === 'bhkCollisionObject') walk(block.index);
  return clouds;
}

function boundsOf(points: number[], scale: number): Omit<Fo3CollisionBounds, 'source'> | null {
  if (points.length < 3) return null;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i + 2 < points.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      const value = points[i + axis] * scale;
      if (!Number.isFinite(value)) return null;
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    }
  }
  const m = METERS_PER_UNIT;
  return {
    width: (max[0] - min[0]) * m,
    length: (max[1] - min[1]) * m,
    height: (max[2] - min[2]) * m,
    centerX: ((max[0] + min[0]) / 2) * m,
    centerY: ((max[1] + min[1]) / 2) * m,
    minZ: min[2] * m,
  };
}

/**
 * Collision bounds for a NIF. Uses the bhkCollisionObject geometry when present and decodable;
 * otherwise falls back to the bounding box of the visible vertices. Nodes' own transforms are
 * ignored, which is accurate for the usual single-root building and object meshes.
 */
export function extractCollisionBounds(bytes: Uint8Array): Fo3CollisionBounds | null {
  return extractCollisionBoundsFromNif(parseNif(bytes));
}

export function extractCollisionBoundsFromNif(file: NifFile): Fo3CollisionBounds | null {
  const havok = boundsOf(collectPoints(file).flat(), HAVOK_TO_GAMEBRYO);
  if (havok && havok.width > 0 && havok.length > 0) return { source: 'havok', ...havok };
  const vertices: number[] = [];
  for (const block of file.blocks) {
    const data = block.data;
    if (data?.kind === 'geometry') for (let i = 0; i < data.vertices.length; i++) vertices.push(data.vertices[i]);
  }
  const visible = boundsOf(vertices, 1);
  return visible ? { source: 'bounds', ...visible } : null;
}

/** Whole-cell footprint for a placement of the given bounds on a board. */
export function footprintCells(bounds: Pick<Fo3CollisionBounds, 'width' | 'length'>, metersPerCell: number) {
  const cells = (meters: number) => Math.max(1, Math.min(20, Math.round(meters / metersPerCell)));
  return { width: cells(bounds.width), length: cells(bounds.length) };
}
