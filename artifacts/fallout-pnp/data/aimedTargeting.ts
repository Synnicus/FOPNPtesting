import type { Character, Injury, VehicleSystem } from '../context/types.ts';
import type { BodyPart } from './criticals.ts';

export type AimedTargetArchetype =
  | 'humanoid'
  | 'dog'
  | 'robot'
  | 'deathclaw'
  | 'radscorpion'
  | 'brahmin'
  | 'car'
  | 'militaryCar'
  | 'tank';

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

export function aimedTargetArchetype(
  target: Pick<Character, 'race' | 'raceTags' | 'vehicle'>,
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
