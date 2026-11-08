import { vehicleCrashDamageDice } from './vehicles.ts';

export interface VehicleCrashOccupantRoll {
  damageDice: number[];
  limbCheck: number;
  headWound: boolean;
  brokenLimb: boolean;
  brokenLimbRoll: number;
  brokenLimbChance: number;
}

/** Resolves the printed crash rolls. The injected roller keeps this rule deterministic in tests. */
export function rollVehicleCrashOccupant(
  speedKph: number,
  restrained: boolean,
  rollDie: (sides: number) => number,
): VehicleCrashOccupantRoll {
  const damageDice = Array.from({ length: vehicleCrashDamageDice(speedKph) }, () => rollDie(10));
  const limbCheck = rollDie(100);
  const headWound = limbCheck <= 5;
  const brokenLimbRoll = headWound ? rollDie(100) : limbCheck;
  const brokenLimbChance = Math.min(100, headWound || !restrained
    ? speedKph
    : Math.ceil(speedKph / 2));
  return {
    damageDice,
    limbCheck,
    headWound,
    brokenLimb: brokenLimbRoll <= brokenLimbChance,
    brokenLimbRoll,
    brokenLimbChance,
  };
}
