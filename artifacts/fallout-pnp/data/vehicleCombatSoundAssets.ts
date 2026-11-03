import type { VehicleCombatSoundProfileId } from '../context/types.ts';
import type { CombatAudioSource } from './combatSoundAssets.ts';

export interface VehicleCombatSoundAssets {
  idle: CombatAudioSource;
  rev: CombatAudioSource;
}

export const VEHICLE_COMBAT_SOUND_ASSETS: Record<VehicleCombatSoundProfileId, VehicleCombatSoundAssets> = {
  car: {
    idle: require('../assets/combat-generated/vehicle-car-idle.mp3'),
    rev: require('../assets/combat-generated/vehicle-car-rev.mp3'),
  },
  truck: {
    idle: require('../assets/combat-generated/vehicle-truck-idle.mp3'),
    rev: require('../assets/combat-generated/vehicle-truck-rev.mp3'),
  },
  motorcycle: {
    idle: require('../assets/combat-generated/vehicle-motorcycle-idle.mp3'),
    rev: require('../assets/combat-generated/vehicle-motorcycle-rev.mp3'),
  },
  boat: {
    idle: require('../assets/combat-generated/vehicle-boat-idle.mp3'),
    rev: require('../assets/combat-generated/vehicle-boat-rev.mp3'),
  },
  aircraft: {
    idle: require('../assets/combat-generated/vehicle-aircraft-idle.mp3'),
    rev: require('../assets/combat-generated/vehicle-aircraft-rev.mp3'),
  },
  apc: {
    idle: require('../assets/combat-generated/vehicle-apc-idle.mp3'),
    rev: require('../assets/combat-generated/vehicle-apc-rev.mp3'),
  },
  tank: {
    idle: require('../assets/combat-generated/vehicle-tank-idle.mp3'),
    rev: require('../assets/combat-generated/vehicle-tank-rev.mp3'),
  },
  trailer: {
    idle: require('../assets/combat-generated/vehicle-trailer-idle.mp3'),
    rev: require('../assets/combat-generated/vehicle-trailer-rev.mp3'),
  },
  artillery: {
    idle: require('../assets/combat-generated/vehicle-artillery-idle.mp3'),
    rev: require('../assets/combat-generated/vehicle-artillery-rev.mp3'),
  },
};

export function getVehicleCombatSoundAssets(
  id: VehicleCombatSoundProfileId,
): VehicleCombatSoundAssets {
  return VEHICLE_COMBAT_SOUND_ASSETS[id];
}
