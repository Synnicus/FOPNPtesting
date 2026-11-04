export interface VisualVerticalBounds {
  bottom: number;
  top: number;
}

export type VisualAimPart = 'head' | 'legs' | null | undefined;

export interface VisualAimGroundPoint {
  x: number;
  z: number;
}

/** Moves an aim-line origin from a token's center to its near-facing base edge. */
export function visualAimEdgePoint(
  source: VisualAimGroundPoint,
  target: VisualAimGroundPoint,
  edgeRadius: number,
): VisualAimGroundPoint {
  const dx = target.x - source.x;
  const dz = target.z - source.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.001) return source;
  const inset = Math.min(Math.max(0, edgeRadius), Math.max(0, distance - 0.02));
  return {
    x: source.x + dx / distance * inset,
    z: source.z + dz / distance * inset,
  };
}

/** Returns the vertical center of the artwork or the requested aimed region. */
export function visualAimHeight(bounds: VisualVerticalBounds, part: VisualAimPart): number {
  const height = Math.max(0, bounds.top - bounds.bottom);
  if (!Number.isFinite(bounds.bottom) || !Number.isFinite(bounds.top)) return 0;
  if (part === 'head') return bounds.top - height / 16;
  if (part === 'legs') return bounds.bottom + height / 4;
  return bounds.bottom + height / 2;
}
