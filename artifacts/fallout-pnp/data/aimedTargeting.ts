import type { AimedTargetArchetype, Character, Injury, VehicleSystem } from '../context/types.ts';
import type { BodyPart } from './criticals.ts';

export type { AimedTargetArchetype } from '../context/types.ts';

export const AIMED_TARGET_ARCHETYPE_OPTIONS: readonly {
  value: AimedTargetArchetype;
  label: string;
}[] = [
  { value: 'humanoid', label: 'Humanoid' },
  { value: 'dog', label: 'Dog / Wolf' },
  { value: 'robot', label: 'Robot' },
  { value: 'deathclaw', label: 'Deathclaw' },
  { value: 'radscorpion', label: 'Radscorpion' },
  { value: 'brahmin', label: 'Brahmin' },
  { value: 'car', label: 'Car' },
  { value: 'militaryCar', label: 'Military Car' },
  { value: 'tank', label: 'Tank' },
];

export type AimedTargetKey = BodyPart | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';

export interface AimedBodyTarget {
  key: AimedTargetKey;
  label: string;
  region: string;
  bodyPart: BodyPart;
  injuryLocation: Injury['location'];
  rangedPenalty: number;
  meleePenalty: number;
}

export interface AimedTargetPoint {
  x: number;
  y: number;
}

export interface AimedTargetHandWeaponIds {
  left: string | undefined;
  right: string | undefined;
}

/** Aimed shots use the weapon's printed targeted AP only when one is specified. */
export function targetedShotApCost(
  singleCost: number,
  weaponTargetedCost: number | null | undefined,
  hasSpecificBodyTarget: boolean,
): number {
  if (!hasSpecificBodyTarget) return singleCost;
  if (weaponTargetedCost === null || weaponTargetedCost === undefined) return singleCost;
  return Math.max(singleCost, weaponTargetedCost);
}

/** Resolve weapon occupancy as shown on the target's left and right arms. */
export function aimedTargetHandWeaponIds(
  target: Pick<Character, 'leftHandWeaponId' | 'rightHandWeaponId' | 'equippedWeaponId'> | null | undefined,
): AimedTargetHandWeaponIds {
  const left = target?.leftHandWeaponId;
  return {
    left,
    right: target?.rightHandWeaponId ?? (left ? undefined : target?.equippedWeaponId),
  };
}

const HUMANOID_TARGET_POINTS: Record<string, AimedTargetPoint> = {
  torso: { x: 60, y: 106 },
  head: { x: 60, y: 25 },
  eyes: { x: 60, y: 31 },
  groin: { x: 60, y: 130 },
  // The diagrams show the target from the front, so anatomical left is on
  // the viewer's right.
  leftArm: { x: 87, y: 88 },
  rightArm: { x: 33, y: 88 },
  leftLeg: { x: 75, y: 174 },
  rightLeg: { x: 45, y: 174 },
};

const ROBOT_TARGET_POINTS: Record<string, AimedTargetPoint> = {
  ...HUMANOID_TARGET_POINTS,
  torso: { x: 60, y: 108 },
  head: { x: 60, y: 28 },
  eyes: { x: 60, y: 35 },
  leftArm: { x: 91, y: 89 },
  rightArm: { x: 29, y: 89 },
  leftLeg: { x: 76, y: 176 },
  rightLeg: { x: 44, y: 176 },
};

const DEATHCLAW_TARGET_POINTS: Record<string, AimedTargetPoint> = {
  ...HUMANOID_TARGET_POINTS,
  head: { x: 60, y: 20 },
  eyes: { x: 60, y: 27 },
  leftArm: { x: 91, y: 91 },
  rightArm: { x: 29, y: 91 },
  leftLeg: { x: 77, y: 179 },
  rightLeg: { x: 43, y: 179 },
};

const DOG_TARGET_POINTS: Record<string, AimedTargetPoint> = {
  torso: { x: 58, y: 111 },
  head: { x: 83, y: 70 },
  eyes: { x: 87, y: 67 },
  groin: { x: 59, y: 132 },
  leftArm: { x: 77, y: 111 },
  rightArm: { x: 43, y: 111 },
  leftLeg: { x: 78, y: 157 },
  rightLeg: { x: 41, y: 157 },
};

const BRAHMIN_TARGET_POINTS: Record<string, AimedTargetPoint> = {
  torso: { x: 59, y: 111 },
  head: { x: 83, y: 69 },
  eyes: { x: 88, y: 65 },
  groin: { x: 60, y: 134 },
  leftArm: { x: 78, y: 109 },
  rightArm: { x: 40, y: 109 },
  leftLeg: { x: 77, y: 159 },
  rightLeg: { x: 41, y: 159 },
};

const RADSCORPION_TARGET_POINTS: Record<string, AimedTargetPoint> = {
  torso: { x: 59, y: 116 },
  head: { x: 82, y: 74 },
  eyes: { x: 87, y: 71 },
  groin: { x: 56, y: 135 },
  leftArm: { x: 74, y: 100 },
  rightArm: { x: 39, y: 100 },
  leftLeg: { x: 78, y: 151 },
  rightLeg: { x: 41, y: 151 },
};

export const AIMED_BODY_TARGETS: readonly AimedBodyTarget[] = [
  { key: 'torso', label: 'Torso', region: 'torso', bodyPart: 'torso', injuryLocation: 'torso', rangedPenalty: 0, meleePenalty: 0 },
  { key: 'head', label: 'Head', region: 'head', bodyPart: 'head', injuryLocation: 'head', rangedPenalty: 40, meleePenalty: 20 },
  { key: 'eyes', label: 'Eyes', region: 'eyes', bodyPart: 'eyes', injuryLocation: 'eyes', rangedPenalty: 60, meleePenalty: 30 },
  { key: 'groin', label: 'Groin', region: 'groin', bodyPart: 'groin', injuryLocation: 'groin', rangedPenalty: 30, meleePenalty: 15 },
  { key: 'leftArm', label: 'Left Arm', region: 'leftArm', bodyPart: 'arms', injuryLocation: 'leftArm', rangedPenalty: 30, meleePenalty: 15 },
  { key: 'rightArm', label: 'Right Arm', region: 'rightArm', bodyPart: 'arms', injuryLocation: 'rightArm', rangedPenalty: 30, meleePenalty: 15 },
  { key: 'leftLeg', label: 'Left Leg', region: 'leftLeg', bodyPart: 'legs', injuryLocation: 'leftLeg', rangedPenalty: 20, meleePenalty: 10 },
  { key: 'rightLeg', label: 'Right Leg', region: 'rightLeg', bodyPart: 'legs', injuryLocation: 'rightLeg', rangedPenalty: 20, meleePenalty: 10 },
];

export function aimedBodyTarget(key: string | null | undefined): AimedBodyTarget | null {
  return AIMED_BODY_TARGETS.find(target => target.key === key) ?? null;
}

/**
 * Coordinates use the diagram's 120×220 figure viewBox. Body targets have
 * archetype-specific anchor points; vehicle-system descriptions select the
 * appropriate feature on the vehicle silhouettes.
 */
export function aimedTargetRegionPoint(
  archetype: AimedTargetArchetype,
  region: string,
): AimedTargetPoint {
  if (archetype === 'car' || archetype === 'militaryCar' || archetype === 'tank') {
    const value = region.toLowerCase();
    if (/turret|weapon/.test(value)) return { x: 73, y: 56 };
    if (/driver|controls|windshield|cabin/.test(value)) return { x: 61, y: 78 };
    if (/engine/.test(value)) return { x: 96, y: 115 };
    if (/wheel|tire/.test(value)) {
      const index = Number(value.match(/\d+/)?.[0] ?? 1) - 1;
      return { x: index % 2 === 0 ? 35 : 94, y: 117 };
    }
    if (/track/.test(value)) {
      const index = Number(value.match(/\d+/)?.[0] ?? 1) - 1;
      return { x: index % 2 === 0 ? 31 : 99, y: 119 };
    }
    if (/drive/.test(value)) return { x: 79, y: 127 };
    if (/rear/.test(value)) return { x: 96, y: 115 };
    if (/hull|structure|body/.test(value)) return { x: 61, y: 108 };
    return { x: 61, y: 108 };
  }

  const points = archetype === 'robot' ? ROBOT_TARGET_POINTS
    : archetype === 'deathclaw' ? DEATHCLAW_TARGET_POINTS
      : archetype === 'dog' ? DOG_TARGET_POINTS
        : archetype === 'brahmin' ? BRAHMIN_TARGET_POINTS
          : archetype === 'radscorpion' ? RADSCORPION_TARGET_POINTS
            : HUMANOID_TARGET_POINTS;
  return points[region] ?? HUMANOID_TARGET_POINTS.torso;
}

export function aimedTargetArchetype(
  target: Pick<Character, 'race' | 'raceTags' | 'vehicle' | 'customRaceId' | 'customRaceProfile'>,
): AimedTargetArchetype {
  if (target.vehicle) {
    const vehicle = target.vehicle;
    const vehicleName = `${vehicle.id} ${vehicle.name}`.toLowerCase();
    if (vehicle.category === 'tank') return 'tank';
    if (vehicle.category === 'apc' || vehicleName.includes('humvee') || vehicleName.includes('military')) {
      return 'militaryCar';
    }
    return 'car';
  }

  if (target.race === 'customRace' && target.customRaceProfile
    && (!target.customRaceId || target.customRaceProfile.id === target.customRaceId)
    && target.customRaceProfile.aimedTargetArchetype) {
    return target.customRaceProfile.aimedTargetArchetype;
  }

  const tags = (target.raceTags ?? []).map(tag => tag.toLowerCase());
  const hasTag = (...fragments: string[]) => tags.some(tag => fragments.some(fragment => tag.includes(fragment)));
  if (target.race === 'dog' || hasTag('race-dog', 'race-coyote', 'race-wolf', 'coyote', 'wolf')) return 'dog';
  if (target.race === 'radscorpion' || hasTag('radscorpion')) return 'radscorpion';
  if (target.race === 'brahmin' || hasTag('brahmin')) return 'brahmin';
  if (target.race === 'robot' || hasTag('robot')) return 'robot';
  if (target.race === 'deathclaw' || hasTag('deathclaw')) return 'deathclaw';
  return 'humanoid';
}

export function vehicleSystemAimRegion(system: VehicleSystem, index: number): string {
  switch (system.kind) {
    case 'structure': return 'hull body';
    case 'engine': return 'engine rear';
    case 'controls': return 'driver controls cabin';
    case 'drive': return 'drive rear';
    case 'tire': return `wheel tire ${index + 1}`;
    case 'tread': return `track ${index + 1}`;
    default: return 'turret weapon';
  }
}
