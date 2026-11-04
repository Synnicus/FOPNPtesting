export interface VisualVerticalBounds {
  bottom: number;
  top: number;
}

export type VisualAimPart = 'head' | 'legs' | null | undefined;

/** Returns the vertical center of the artwork or the requested aimed region. */
export function visualAimHeight(bounds: VisualVerticalBounds, part: VisualAimPart): number {
  const height = Math.max(0, bounds.top - bounds.bottom);
  if (!Number.isFinite(bounds.bottom) || !Number.isFinite(bounds.top)) return 0;
  if (part === 'head') return bounds.top - height / 16;
  if (part === 'legs') return bounds.bottom + height / 4;
  return bounds.bottom + height / 2;
}
