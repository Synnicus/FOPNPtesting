import type { VehicleCategory, VehicleCombatSoundProfileId, VehicleProfile } from '../context/types.ts';

export interface VehicleCombatSoundProfile {
  id: VehicleCombatSoundProfileId;
  label: string;
  description: string;
}

export interface VehicleCombatPlaybackContext {
  combatActive: boolean;
  combatSoundsEnabled: boolean;
  screenFocused: boolean;
  appActive: boolean;
}

export const VEHICLE_COMBAT_SOUND_PROFILES: readonly VehicleCombatSoundProfile[] = [
  { id: 'car', label: 'Cars', description: 'Warm gasoline-engine idle and throttle rev.' },
  { id: 'truck', label: 'Trucks & buses', description: 'Deep diesel idle and heavy throttle rev.' },
  { id: 'motorcycle', label: 'Motorcycles', description: 'Uneven single-cylinder putter and sharp rev.' },
  { id: 'boat', label: 'Boats', description: 'Sputtering outboard idle and rising motor rev.' },
  { id: 'aircraft', label: 'Aircraft', description: 'Radial piston idle and swelling propeller RPM.' },
  { id: 'apc', label: 'APCs', description: 'Tracked diesel rumble with metallic vibration.' },
  { id: 'tank', label: 'Tanks', description: 'Heavy low tank-engine pulse and clatter.' },
  { id: 'trailer', label: 'Trailers', description: 'Quiet hitch and suspension rattle; no engine.' },
  { id: 'artillery', label: 'Mobile artillery', description: 'Industrial diesel idle and drivetrain clatter.' },
];

export function getVehicleCombatSoundProfileId(
  vehicle: Pick<VehicleProfile, 'category' | 'combatSoundProfileId'>,
): VehicleCombatSoundProfileId {
  const requested = vehicle.combatSoundProfileId;
  return requested && VEHICLE_COMBAT_SOUND_PROFILES.some(profile => profile.id === requested)
    ? requested
    : vehicle.category;
}

export function getVehicleMovementSoundIds(
  previous: ReadonlyMap<string, { q: number; r: number }> | null,
  current: readonly { characterId: string; q: number; r: number }[],
  vehicleCharacterIds: ReadonlySet<string>,
): string[] {
  if (!previous) return [];
  return current
    .filter(token => {
      if (!vehicleCharacterIds.has(token.characterId)) return false;
      const before = previous.get(token.characterId);
      return !!before && (before.q !== token.q || before.r !== token.r);
    })
    .map(token => token.characterId);
}

export function isVehicleCombatPlaybackAllowed(context: VehicleCombatPlaybackContext): boolean {
  return context.combatActive
    && context.combatSoundsEnabled
    && context.screenFocused
    && context.appActive;
}

export function isVehicleIdlePlaybackAllowed(
  context: VehicleCombatPlaybackContext,
  isActiveInitiativeVehicle: boolean,
): boolean {
  return isActiveInitiativeVehicle && isVehicleCombatPlaybackAllowed(context);
}

export function isVehicleCategory(value: unknown): value is VehicleCategory {
  return typeof value === 'string'
    && VEHICLE_COMBAT_SOUND_PROFILES.some(profile => profile.id === value);
}
