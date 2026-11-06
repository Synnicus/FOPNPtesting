export type TargetingRangeBand = 'inRange' | 'longRange' | 'unavailable';

export interface CombatTargetingHighlight {
  characterId: string;
  band: TargetingRangeBand;
}

export interface TargetingRangeProfile {
  /** Weapon range after mods and perks, in meters. */
  effectiveWeaponRange: number;
  /** PER-derived (or throwing STR-derived) range, in meters. */
  statRange: number;
  meleeOrUnarmed: boolean;
  doubleShot: boolean;
  canAttack: boolean;
}

/** Uses the same hard melee limit and ranged range penalty as the combat calculator. */
export function classifyTargetingRange(
  distanceMeters: number,
  profile: TargetingRangeProfile,
): TargetingRangeBand {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0 || !profile.canAttack) return 'unavailable';

  if (profile.meleeOrUnarmed) {
    return distanceMeters <= Math.max(1, profile.effectiveWeaponRange) ? 'inRange' : 'unavailable';
  }

  const doubleShotRange = profile.doubleShot ? 3 : 0;
  const inRangeMeters = Math.max(0, profile.effectiveWeaponRange - doubleShotRange) + Math.max(0, profile.statRange);
  return distanceMeters <= inRangeMeters ? 'inRange' : 'longRange';
}
