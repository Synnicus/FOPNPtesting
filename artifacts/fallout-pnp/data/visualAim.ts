export interface VisualVerticalBounds {
  bottom: number;
  top: number;
}

export type VisualAimPart =
  | 'head' | 'eyes' | 'torso' | 'groin'
  | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg' | 'legs'
  | null | undefined;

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

/** Trims both ends of an aim line to the attacker and defender footprint edges. */
export function visualAimEdgePoints(
  source: VisualAimGroundPoint,
  target: VisualAimGroundPoint,
  sourceRadius: number,
  targetRadius: number,
): { start: VisualAimGroundPoint; end: VisualAimGroundPoint } {
  const dx = target.x - source.x;
  const dz = target.z - source.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.001) return { start: source, end: target };

  const sourceInset = Math.max(0, sourceRadius);
  const targetInset = Math.max(0, targetRadius);
  const availableInset = Math.max(0, distance - 0.02);
  const requestedInset = sourceInset + targetInset;
  const insetScale = requestedInset > availableInset && requestedInset > 0
    ? availableInset / requestedInset
    : 1;
  const ux = dx / distance;
  const uz = dz / distance;

  return {
    start: {
      x: source.x + ux * sourceInset * insetScale,
      z: source.z + uz * sourceInset * insetScale,
    },
    end: {
      x: target.x - ux * targetInset * insetScale,
      z: target.z - uz * targetInset * insetScale,
    },
  };
}

/** Returns the vertical center of the artwork or the requested aimed region. */
export function visualAimHeight(bounds: VisualVerticalBounds, part: VisualAimPart): number {
  const height = Math.max(0, bounds.top - bounds.bottom);
  if (!Number.isFinite(bounds.bottom) || !Number.isFinite(bounds.top)) return 0;
  if (part === 'head' || part === 'eyes') return bounds.top - height / 16;
  if (part === 'legs' || part === 'leftLeg' || part === 'rightLeg') return bounds.bottom + height / 4;
  if (part === 'leftArm' || part === 'rightArm') return bounds.bottom + height * 0.58;
  if (part === 'groin') return bounds.bottom + height * 0.4;
  if (part === 'torso') return bounds.bottom + height * 0.62;
  return bounds.bottom + height / 2;
}
