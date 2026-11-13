export type TargetingRangeBand = 'inRange' | 'longRange' | 'unavailable';

export interface CombatTargetingHighlight {
  characterId: string;
  band: TargetingRangeBand;
}

export interface AttackApCostInput {
  baseCost: number;
  traitDelta?: number;
  perkDiscount?: number;
  weaponModDiscount?: number;
  burstDiscount?: number;
  isBurst?: boolean;
  burstFollowup?: boolean;
}

/** Resolve the displayed and charged AP cost from the same attack modifiers. */
export function calculateAttackApCost(input: AttackApCostInput): number {
  if (input.burstFollowup) return 0;
  return Math.max(
    1,
    input.baseCost
      + (input.traitDelta ?? 0)
      - (input.perkDiscount ?? 0)
      - (input.weaponModDiscount ?? 0)
      - (input.isBurst ? input.burstDiscount ?? 0 : 0),
  );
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
