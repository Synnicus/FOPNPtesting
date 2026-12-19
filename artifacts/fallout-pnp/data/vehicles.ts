import type {
  Character, DamageType, NaturalProtection, VehicleCategory, VehicleProfile, VehicleRepairRecord, VehicleSystem, VehicleWeaponSlot, Weapon,
} from '../context/types';

export interface VehicleTreadCrashEvent {
  id: string;
  vehicleCharacterId: string;
  vehicleName: string;
  category: VehicleCategory;
  speedKph: number | null;
  wasMoving: boolean;
  cause?: 'tread-failure' | 'pilot-failure' | 'nudge';
  dismissed?: boolean;
  resolution?: VehicleTreadCrashResolution;
}

export type VehicleCrashLimbLocation = 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';

export interface VehicleCrashOccupantRoll {
  damageDice: number[];
  limbCheck: number;
  headWound: boolean;
  brokenLimb: boolean;
  brokenLimbRoll: number;
  brokenLimbChance: number;
}

export interface VehicleTreadCrashResolution {
  /** The GM-entered speed is separate from speedKph, which captures board speed. */
  speedText: string;
  occupantIds: string[];
  restrainedIds: string[];
  crashRolls: Record<string, VehicleCrashOccupantRoll> | null;
  frameRolls: number[] | null;
  limbLocations: Record<string, VehicleCrashLimbLocation>;
  sinkingGearIds: string[];
  /** Name snapshots let an interrupted capsize be completed without applying it twice. */
  capsizeSummary?: {
    crewNames: string[];
    sunkGearLabels: string[];
  };
}

const VALID_VEHICLE_CATEGORIES: VehicleCategory[] = [
  'car', 'truck', 'motorcycle', 'boat', 'aircraft', 'apc', 'tank', 'trailer', 'artillery',
];
const VEHICLE_CRASH_LIMBS: VehicleCrashLimbLocation[] = ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function uniqueStringArray(value: unknown, allowedIds?: ReadonlySet<string>): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string =>
    typeof item === 'string' && item.length > 0 && item.length <= 300
    && (!allowedIds || allowedIds.has(item)),
  ))];
}

function validDieArray(value: unknown, sides: number, expectedLength: number): number[] | null {
  if (!Array.isArray(value) || value.length !== expectedLength
    || !value.every(face => Number.isInteger(face) && face >= 1 && face <= sides)) return null;
  return [...value] as number[];
}

function normalizeCrashRolls(
  value: unknown,
  occupantIds: ReadonlySet<string>,
  diceCount: number,
): Record<string, VehicleCrashOccupantRoll> | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) return null;
  const rolls: Record<string, VehicleCrashOccupantRoll> = {};
  for (const [characterId, candidate] of Object.entries(value)) {
    if (!occupantIds.has(characterId) || !isRecord(candidate)) continue;
    const damageDice = validDieArray(candidate.damageDice, 10, diceCount);
    const limbCheck = candidate.limbCheck;
    const brokenLimbRoll = candidate.brokenLimbRoll;
    const brokenLimbChance = candidate.brokenLimbChance;
    if (!damageDice || typeof limbCheck !== 'number' || !Number.isInteger(limbCheck) || limbCheck < 1 || limbCheck > 100
      || typeof brokenLimbRoll !== 'number' || !Number.isInteger(brokenLimbRoll) || brokenLimbRoll < 1 || brokenLimbRoll > 100
      || typeof brokenLimbChance !== 'number' || !Number.isInteger(brokenLimbChance) || brokenLimbChance < 0 || brokenLimbChance > 100
      || typeof candidate.headWound !== 'boolean' || candidate.headWound !== (limbCheck <= 5)
      || typeof candidate.brokenLimb !== 'boolean'
      || candidate.brokenLimb !== (brokenLimbRoll <= brokenLimbChance)) continue;
    rolls[characterId] = {
      damageDice,
      limbCheck,
      headWound: candidate.headWound,
      brokenLimb: candidate.brokenLimb,
      brokenLimbRoll,
      brokenLimbChance,
    };
  }
  return Object.keys(rolls).length ? rolls : null;
}

export function normalizeVehicleTreadCrashResolution(
  value: unknown,
  eventSpeedKph: number | null,
  validCharacterIds?: ReadonlySet<string>,
): VehicleTreadCrashResolution {
  const source = isRecord(value) ? value : {};
  const occupantIds = uniqueStringArray(source.occupantIds, validCharacterIds);
  const occupantIdSet = new Set(occupantIds);
  const restrainedIds = uniqueStringArray(source.restrainedIds, occupantIdSet);
  const rawSpeedText = typeof source.speedText === 'string' ? source.speedText : '';
  const speedText = eventSpeedKph !== null
    ? String(eventSpeedKph)
    : /^\d{0,4}$/.test(rawSpeedText) && (rawSpeedText === '' || Number(rawSpeedText) <= 2000)
      ? rawSpeedText
      : '';
  const speed = eventSpeedKph ?? (/^\d+$/.test(speedText) ? Number(speedText) : null);
  const diceCount = speed === null ? -1 : vehicleCrashDamageDice(speed);
  const rawFrameRolls = source.frameRolls;
  const frameRolls = diceCount >= 0 && rawFrameRolls !== null && rawFrameRolls !== undefined
    ? validDieArray(rawFrameRolls, 10, diceCount)
    : null;
  const crashRolls = diceCount >= 0
    ? normalizeCrashRolls(source.crashRolls, occupantIdSet, diceCount)
    : null;
  const limbLocations: Record<string, VehicleCrashLimbLocation> = {};
  if (isRecord(source.limbLocations) && crashRolls) {
    for (const [characterId, location] of Object.entries(source.limbLocations)) {
      if (crashRolls[characterId]?.brokenLimb
        && VEHICLE_CRASH_LIMBS.includes(location as VehicleCrashLimbLocation)) {
        limbLocations[characterId] = location as VehicleCrashLimbLocation;
      }
    }
  }
  return {
    speedText,
    occupantIds,
    restrainedIds,
    crashRolls,
    frameRolls,
    limbLocations,
    sinkingGearIds: uniqueStringArray(source.sinkingGearIds),
    ...(isRecord(source.capsizeSummary) ? {
      capsizeSummary: {
        crewNames: uniqueStringArray(source.capsizeSummary.crewNames),
        sunkGearLabels: uniqueStringArray(source.capsizeSummary.sunkGearLabels),
      },
    } : {}),
  };
}

/** Keep only pending crashes whose vehicle and captured movement data still make sense. */
export function normalizePendingVehicleTreadCrashes(
  value: unknown,
  characters: readonly Character[],
): VehicleTreadCrashEvent[] {
  if (!Array.isArray(value)) return [];
  const vehicles = new Map(characters.filter(character => !!character.vehicle).map(character => [character.id, character]));
  const eventIds = new Set<string>();
  return value.flatMap(candidate => {
    if (!isRecord(candidate) || typeof candidate.id !== 'string' || !candidate.id
      || eventIds.has(candidate.id) || typeof candidate.vehicleCharacterId !== 'string') return [];
    const vehicle = vehicles.get(candidate.vehicleCharacterId);
    if (!vehicle) return [];
    const rawSpeedKph = candidate.speedKph;
    if (!(rawSpeedKph === null || (typeof rawSpeedKph === 'number'
      && Number.isInteger(rawSpeedKph) && rawSpeedKph >= 0 && rawSpeedKph <= 2000))
      || typeof candidate.wasMoving !== 'boolean') return [];
    const speedKph = rawSpeedKph as number | null;
    const category = VALID_VEHICLE_CATEGORIES.includes(candidate.category as VehicleCategory)
      ? candidate.category as VehicleCategory
      : vehicle.vehicle!.category;
    const cause = candidate.cause === 'pilot-failure' || candidate.cause === 'nudge'
      ? candidate.cause
      : 'tread-failure';
    eventIds.add(candidate.id);
    return [{
      id: candidate.id,
      vehicleCharacterId: vehicle.id,
      vehicleName: typeof candidate.vehicleName === 'string' && candidate.vehicleName.trim()
        ? candidate.vehicleName.trim().slice(0, 120)
        : vehicle.name,
      category,
      speedKph,
      wasMoving: candidate.wasMoving,
      cause,
      ...(candidate.dismissed === true ? { dismissed: true } : {}),
      ...(isRecord(candidate.resolution) ? {
        resolution: normalizeVehicleTreadCrashResolution(
          candidate.resolution,
          speedKph,
          new Set(characters.map(character => character.id)),
        ),
      } : {}),
    }];
  });
}

/** Number of d10 crash-damage dice per occupant: one for each full 10 KPH. */
export function vehicleCrashDamageDice(speedKph: number): number {
  return Number.isFinite(speedKph) ? Math.max(0, Math.floor(Math.max(0, speedKph) / 10)) : 0;
}

/** True only when every configured tread is still operational. */
export function vehicleTreadsOperational(vehicle: VehicleProfile): boolean {
  const treads = resolveVehiclePerformance(vehicle).systems.filter(system => system.kind === 'tread');
  return treads.length > 0 && treads.every(system => vehicleSystemStatus(system) === 'operational');
}

const DR = (normal: number, laser: number, fire: number, plasma: number, explosion: number) => ({
  normal, laser, fire, plasma, explosion,
});

export const DEFAULT_VEHICLE_BOARD_FOOTPRINTS: Record<VehicleCategory, { width: number; length: number }> = {
  // One board hex is one meter by default, so these approximate real vehicle sizes next to 1-hex standees.
  car: { width: 2, length: 5 },
  truck: { width: 3, length: 6 },
  motorcycle: { width: 1, length: 2 },
  boat: { width: 2, length: 5 },
  aircraft: { width: 6, length: 6 },
  apc: { width: 3, length: 6 },
  tank: { width: 4, length: 7 },
  trailer: { width: 3, length: 12 },
  artillery: { width: 3, length: 7 },
};

export const MIN_VEHICLE_BOARD_FOOTPRINT_SIZE = 1;
export const MAX_VEHICLE_BOARD_FOOTPRINT_SIZE = 12;

export function vehicleBoardFootprint(
  vehicle: Pick<VehicleProfile, 'category' | 'boardHexWidth' | 'boardHexLength'>,
) {
  const fallback = DEFAULT_VEHICLE_BOARD_FOOTPRINTS[vehicle.category];
  return {
    width: Math.max(MIN_VEHICLE_BOARD_FOOTPRINT_SIZE, Math.min(MAX_VEHICLE_BOARD_FOOTPRINT_SIZE, Math.round(vehicle.boardHexWidth ?? fallback.width))),
    length: Math.max(MIN_VEHICLE_BOARD_FOOTPRINT_SIZE, Math.min(MAX_VEHICLE_BOARD_FOOTPRINT_SIZE, Math.round(vehicle.boardHexLength ?? fallback.length))),
  };
}

const MOUNT_WEAPON_IDS: Record<string, string> = {
  'ags-17 grenade launcher': 'ags_17_grenade_launcher',
  'm2hb': 'm2hb',
  'mg3': 'mg3',
  'tow-ii': 'tow_ii_missile_defense_system',
  'tow-ii missile launcher': 'tow_ii_missile_defense_system',
  'tow-ii missile defense system': 'tow_ii_missile_defense_system',
  '20mm cannon': 'vehicle_20mm_cannon',
  '25mm cannon': 'vehicle_25mm_cannon',
  'm68 105mm cannon': 'vehicle_m68_105mm_cannon',
  'rheinmetall 120mm gun': 'rheinmetall_120mm_gun',
  '152mm shillelagh missile system': 'vehicle_152mm_shillelagh',
};

export function vehicleWeaponSlotsFromNames(names: string[]): VehicleWeaponSlot[] {
  return names.map((name, index) => {
    const quantityMatch = name.match(/^(.*?)\s*[×x]\s*(\d+)$/i);
    const baseName = (quantityMatch?.[1] ?? name).trim();
    const quantity = Math.max(1, Number(quantityMatch?.[2] ?? 1) || 1);
    const normalized = baseName.toLowerCase();
    const weaponId = MOUNT_WEAPON_IDS[normalized]
      ?? (normalized.startsWith('ags-17 grenade launcher or mg3') ? 'ags_17_grenade_launcher' : undefined);
    return {
      id: `mount-${index + 1}`,
      name: baseName,
      ...(weaponId ? { weaponId } : {}),
      quantity,
    };
  });
}

export function resolveMountedVehicleWeaponChoices(
  vehicle: Pick<VehicleProfile, 'weaponSlots' | 'mountedWeapons'> & Partial<Pick<VehicleProfile, 'systems'>>,
  weapons: readonly Weapon[],
  assignedMountIds?: readonly string[],
): { mount: VehicleWeaponSlot; weapon: Weapon }[] {
  if ((vehicle.systems ?? []).some(system => system.kind === 'weapon' && vehicleSystemStatus(system) !== 'operational')) {
    return [];
  }
  const mounts = vehicle.weaponSlots ?? vehicleWeaponSlotsFromNames(vehicle.mountedWeapons);
  const assignedIds = new Set(assignedMountIds ?? mounts.map(mount => mount.id));
  const weaponsById = new Map(weapons.map(weapon => [weapon.id, weapon]));
  return mounts
    .filter(mount => assignedIds.has(mount.id))
    .flatMap(mount => {
      const weapon = mount.weaponId ? weaponsById.get(mount.weaponId) : undefined;
      return weapon ? [{ mount, weapon }] : [];
    });
}

export function getUnavailableVehicleWeaponSlots(
  vehicle: Pick<VehicleProfile, 'weaponSlots' | 'mountedWeapons'>,
  weapons: readonly Weapon[],
): VehicleWeaponSlot[] {
  const availableWeaponIds = new Set(weapons.map(weapon => weapon.id));
  const mounts = vehicle.weaponSlots ?? vehicleWeaponSlotsFromNames(vehicle.mountedWeapons);
  return mounts.filter(mount => !!mount.weaponId && !availableWeaponIds.has(mount.weaponId));
}

export function mountedVehicleWeaponNames(
  slots: readonly VehicleWeaponSlot[],
  weapons: readonly Weapon[],
  explicitlyClearedMountIds: ReadonlySet<string> = new Set(),
): string[] {
  const weaponsById = new Map(weapons.map(weapon => [weapon.id, weapon]));
  return slots.flatMap(slot => {
    const weapon = slot.weaponId ? weaponsById.get(slot.weaponId) : undefined;
    if ((slot.weaponId && !weapon) || explicitlyClearedMountIds.has(slot.id)) return [];
    const name = weapon?.name ?? slot.name.trim();
    if (!name) return [];
    const quantity = Math.max(1, Math.min(99, Math.floor(slot.quantity) || 1));
    return [`${name}${quantity > 1 ? ` ×${quantity}` : ''}`];
  });
}

export function createUniqueVehicleWeaponSlotId(existingIds: Iterable<string>, candidateId = `mount-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`): string {
  const usedIds = new Set(existingIds);
  let id = candidateId;
  let suffix = 2;
  while (usedIds.has(id)) {
    id = `${candidateId}-${suffix++}`;
  }
  return id;
}

export function ensureUniqueVehicleWeaponSlotIds(slots: VehicleWeaponSlot[]): VehicleWeaponSlot[] {
  const usedIds = new Set<string>();
  return slots.map(slot => {
    if (!usedIds.has(slot.id)) {
      usedIds.add(slot.id);
      return slot;
    }
    const id = createUniqueVehicleWeaponSlotId(usedIds);
    usedIds.add(id);
    return { ...slot, id };
  });
}

function systems(
  structure: number,
  engine: number,
  controls: number,
  drive: number,
  tires: number,
  tireCount: number,
  tread = false,
): VehicleSystem[] {
  const result: VehicleSystem[] = [
    { id: 'structure', name: 'Structure', kind: 'structure', currentHp: structure, maxHp: structure },
    { id: 'engine', name: 'Engine', kind: 'engine', currentHp: engine, maxHp: engine },
    { id: 'controls', name: 'Controls', kind: 'controls', currentHp: controls, maxHp: controls },
    { id: 'drive', name: 'Drive system', kind: 'drive', currentHp: drive, maxHp: drive },
  ];
  for (let i = 0; i < tireCount; i++) {
    const name = `${tread ? 'Tread' : 'Tire'} ${i + 1}`;
    result.push({
      id: `${tread ? 'tread' : 'tire'}-${i + 1}`,
      name,
      kind: tread ? 'tread' : 'tire',
      currentHp: tires,
      maxHp: tires,
    });
  }
  return result;
}

function singleStructure(hp: number): VehicleSystem[] {
  return [{ id: 'structure', name: 'Structure', kind: 'structure', currentHp: hp, maxHp: hp }];
}

function vehicle(
  id: string,
  name: string,
  category: VehicleCategory,
  values: {
    speed: number | null; accel: number | null; brake: number | null; turn: number | null;
    range: number | null; passengers: string; cargo: string; fuel: number | null;
    armor: [number, number, number, number, number]; systems: VehicleSystem[];
    description?: string; weapons?: string[]; notes?: string[]; pilot?: number;
    /** Board hexes [width, length]; defaults to the category footprint. */
    footprint?: [number, number];
  },
): VehicleProfile {
  return {
    id, name, category, description: values.description ?? '', isCustom: false,
    topSpeedKph: values.speed, accelerationKphPerRound: values.accel,
    brakingKphPerRound: values.brake, turningRadiusMeters: values.turn,
    rangeKm: values.range, passengers: values.passengers,
    carryingWeightLb: values.cargo, fuelCharges: values.fuel, armorClass: 0,
    ...(values.footprint
      ? { boardHexWidth: values.footprint[0], boardHexLength: values.footprint[1] }
      : vehicleBoardFootprint({ category })),
    damageResistance: DR(...values.armor),
    systems: values.systems, mountedWeapons: values.weapons ?? [],
    weaponSlots: vehicleWeaponSlotsFromNames(values.weapons ?? []),
    enhancements: [], notes: values.notes ?? [], terrainPilotModifier: values.pilot ?? 0,
    inMotion: true,
  };
}

const vehicleWithSystems = (
  structure: number, engine: number, controls: number, drive: number, tireHp: number, tireCount: number, tread = false,
) => systems(structure, engine, controls, drive, tireHp, tireCount, tread);

export const BUILT_IN_VEHICLES: VehicleProfile[] = [
  vehicle('corvega_highwayman', 'Corvega “Highwayman”', 'car', {
    speed: 160, accel: 60, brake: 50, turn: 5, range: 480, passengers: '5', cargo: '2,500', fuel: 30,
    armor: [10, 0, 0, 0, 10], systems: vehicleWithSystems(175, 50, 40, 40, 10, 4),
    description: 'Roomy family/sports car. Basic model is not armed.',
    footprint: [2, 5],
  }),
  vehicle('canyonero_suv', 'Canyonero SUV', 'car', {
    speed: 140, accel: 40, brake: 50, turn: 7, range: 300, passengers: '5', cargo: '4,000', fuel: 50,
    armor: [10, 5, 0, 5, 10], systems: vehicleWithSystems(250, 70, 40, 40, 15, 4),
    description: 'Rugged SUV; sluggish but many survived.',
    footprint: [2, 5],
  }),
  vehicle('roadrunner_muscle_car', 'Roadrunner Muscle Car', 'car', {
    speed: 200, accel: 40, brake: 50, turn: 8, range: 300, passengers: '4', cargo: '2,500', fuel: 30,
    armor: [17, 5, 5, 5, 10], systems: vehicleWithSystems(200, 100, 40, 40, 10, 4),
    description: 'Often a custom build; no standard weapons.',
    footprint: [2, 5],
  }),
  vehicle('dune_buggy', 'Dune Buggy', 'car', {
    speed: 130, accel: 80, brake: 60, turn: 4, range: 100, passengers: '1', cargo: '500', fuel: 20,
    armor: [5, 0, 0, 0, 0], systems: vehicleWithSystems(50, 50, 30, 20, 10, 4),
    description: 'Light improvised vehicle with no standard weapons.',
    notes: ['Reduces terrain penalties to Pilot rolls by 10%.'], pilot: 10,
    footprint: [2, 3],
  }),
  vehicle('half_ton_truck', '½ Ton Truck', 'truck', {
    speed: 160, accel: 50, brake: 40, turn: 6, range: 400, passengers: '2 cab, 5 bed', cargo: '3,000', fuel: 30,
    armor: [10, 5, 0, 5, 10], systems: vehicleWithSystems(190, 60, 40, 40, 15, 4),
    notes: ['Manual scan lists top speed as “16”; the surrounding vehicle statistics use KPH. Interpreted as 160 KPH.'],
    footprint: [2, 5],
  }),
  vehicle('two_half_ton_truck', '2½ Ton Truck', 'truck', {
    speed: 130, accel: 30, brake: 30, turn: 15, range: 320, passengers: '2 cab, 15 back', cargo: '10,000', fuel: 50,
    armor: [30, 10, 7, 10, 28], systems: vehicleWithSystems(300, 100, 40, 40, 25, 6),
    description: 'Large freight/troop truck; generally road or flat-terrain use.',
    footprint: [3, 7],
  }),
  vehicle('truck_cab', 'Truck Cab', 'truck', {
    speed: 120, accel: 40, brake: 40, turn: 15, range: 320, passengers: '2–3', cargo: '50,000', fuel: 100,
    armor: [45, 15, 30, 15, 30], systems: vehicleWithSystems(300, 130, 50, 50, 30, 10),
    description: 'Truck cab profile; a trailer may be attached.',
    footprint: [3, 7],
  }),
  vehicle('truck_cab_trailer', 'Truck Cab + Trailer', 'trailer', {
    speed: 100, accel: 30, brake: 20, turn: 20, range: 200, passengers: '40–45', cargo: '50,000', fuel: null,
    armor: [45, 15, 30, 15, 30], systems: vehicleWithSystems(600, 130, 50, 50, 30, 18),
    description: 'Manual trailer statistics are for a truck cab and trailer together.',
    footprint: [3, 12],
  }),
  vehicle('humvee', 'Humvee', 'truck', {
    speed: 95, accel: 60, brake: 40, turn: 8, range: 600, passengers: '5', cargo: '2,500', fuel: 30,
    armor: [50, 30, 27, 30, 45], systems: vehicleWithSystems(300, 100, 50, 50, 40, 4),
    notes: ['Reduces terrain penalties to Pilot rolls by 20%.'], pilot: 20,
    footprint: [2, 5],
  }),
  vehicle('bus', 'Bus', 'truck', {
    speed: 100, accel: 30, brake: 30, turn: 20, range: 300, passengers: '60–70', cargo: '50,000', fuel: 100,
    armor: [25, 10, 0, 10, 20], systems: vehicleWithSystems(550, 175, 50, 50, 25, 6),
    description: 'No standard weapons; passenger seats may be removed for cargo.',
    footprint: [3, 12],
  }),
  vehicle('sport_hawg', 'Sport Hawg', 'motorcycle', {
    speed: 200, accel: 80, brake: 40, turn: 6, range: 300, passengers: '1', cargo: '400', fuel: 20,
    armor: [10, 0, 0, 0, 0], systems: vehicleWithSystems(50, 30, 10, 10, 5, 2),
    notes: ['Motorcycles take a −10% Pilot penalty.'],
    footprint: [1, 2],
  }),
  vehicle('crotchrocket', 'Crotchrocket', 'motorcycle', {
    speed: 300, accel: 120, brake: 60, turn: 4, range: 100, passengers: '1', cargo: '300', fuel: 20,
    armor: [0, 0, 0, 0, 0], systems: vehicleWithSystems(40, 35, 10, 10, 8, 2),
    notes: ['Motorcycles take a −10% Pilot penalty; this model adds another −10% terrain penalty.'],
    pilot: -10,
    footprint: [1, 2],
  }),
  vehicle('chopper', 'Chopper', 'motorcycle', {
    speed: 220, accel: 80, brake: 40, turn: 5, range: 280, passengers: '1', cargo: '400', fuel: 20,
    armor: [10, 0, 0, 0, 0], systems: vehicleWithSystems(60, 40, 15, 15, 9, 2),
    notes: ['Motorcycles take a −10% Pilot penalty.'],
    footprint: [1, 3],
  }),
  vehicle('indian_chief', 'Indian Chief', 'motorcycle', {
    speed: 230, accel: 100, brake: 40, turn: 6, range: 200, passengers: '1', cargo: '500', fuel: 20,
    armor: [15, 0, 0, 0, 15], systems: vehicleWithSystems(55, 40, 15, 15, 14, 2),
    notes: ['Motorcycles take a −10% Pilot penalty.'],
    footprint: [1, 2],
  }),
  vehicle('canoe', 'Canoe', 'boat', {
    speed: 10, accel: 10, brake: 10, turn: 1, range: null, passengers: '3', cargo: '1,200', fuel: null,
    armor: [0, 0, 0, 0, 0], systems: singleStructure(40),
    description: 'Paddle-powered; restricted to smaller water and may capsize in high waves.',
    footprint: [1, 4],
  }),
  vehicle('catamaran', 'Catamaran', 'boat', {
    speed: 70, accel: 30, brake: 30, turn: 20, range: null, passengers: '4–20', cargo: '4,000–50,000', fuel: null,
    armor: [0, 0, 0, 0, 0], systems: singleStructure(290),
    description: 'Sail-powered; statistics assume average winds.',
    footprint: [3, 6],
  }),
  vehicle('hot_air_balloon', 'Hot Air Balloon', 'aircraft', {
    speed: 40, accel: null, brake: null, turn: null, range: 60, passengers: '4', cargo: '2,000', fuel: 20,
    armor: [0, 0, 0, 0, 0], systems: singleStructure(20),
    description: 'Burner-powered and not steerable; heat controls altitude.',
    footprint: [10, 10],
  }),
  vehicle('ultralight', 'Ultralight', 'aircraft', {
    speed: 180, accel: 40, brake: 40, turn: 30, range: 150, passengers: '1', cargo: '600', fuel: 30,
    armor: [0, 0, 0, 0, 0], systems: singleStructure(90),
    description: 'Pilot rolls take a −50% penalty.',
    footprint: [9, 6],
  }),
  vehicle('bradley_m2_ifv', 'Bradley M2 IFV', 'apc', {
    speed: 66, accel: 40, brake: 30, turn: 8, range: 70, passengers: '10', cargo: '10,000', fuel: 30,
    armor: [75, 45, 90, 45, 60], systems: vehicleWithSystems(350, 75, 30, 30, 60, 2, true),
    weapons: ['TOW-II missile launcher', 'MG3', '25mm Cannon', 'Infantry firing slots'],
    notes: ['The manual prints the braking and range labels as “DR”; interpreted as BR 30 and range 70.'],
    footprint: [3, 6],
  }),
  vehicle('dragoon_apc', 'Dragoon APC', 'apc', {
    speed: 116, accel: 60, brake: 30, turn: 9, range: 885, passengers: '8', cargo: '8,000', fuel: 40,
    armor: [75, 45, 60, 45, 60], systems: vehicleWithSystems(300, 75, 30, 30, 50, 4),
    weapons: ['AGS-17 grenade launcher or MG3 turret'],
    description: 'Fully amphibious; designed for flatter ground or water operations.',
    footprint: [3, 6],
  }),
  vehicle('lav_150_st', 'Cadillac-Gage LAV-150 ST', 'apc', {
    speed: 112, accel: 60, brake: 50, turn: 7, range: 800, passengers: '9', cargo: '10,000', fuel: 40,
    armor: [75, 45, 70, 45, 60], systems: vehicleWithSystems(400, 75, 30, 30, 60, 4),
    weapons: ['20mm Cannon', 'MG3'],
    footprint: [2, 5],
  }),
  vehicle('m60a2', 'M60A2 Main Battle Tank', 'tank', {
    speed: 60, accel: 30, brake: 60, turn: 2, range: 100, passengers: '5', cargo: '4,000', fuel: 60,
    armor: [95, 60, 98, 60, 85], systems: vehicleWithSystems(500, 75, 30, 30, 60, 2, true),
    weapons: ['M68 105mm Cannon', 'MG3 ×2'],
    footprint: [4, 7],
  }),
  vehicle('m551_sheridan', 'M551 Sheridan', 'tank', {
    speed: 60, accel: 30, brake: 60, turn: 2, range: 120, passengers: '5', cargo: '2,000', fuel: 60,
    armor: [90, 45, 95, 45, 75], systems: vehicleWithSystems(375, 70, 30, 30, 85, 2, true),
    weapons: ['152mm Shillelagh Missile System', 'MG3 ×2'],
    footprint: [3, 6],
  }),
  vehicle('m1a1_abrams', 'M1A1 Abrams', 'tank', {
    speed: 50, accel: 20, brake: 50, turn: 2, range: 100, passengers: '4', cargo: '3,000', fuel: 70,
    armor: [85, 45, 95, 45, 70], systems: vehicleWithSystems(400, 75, 30, 30, 90, 2, true),
    weapons: ['Rheinmetall 120mm Gun', 'M2HB ×2', 'TOW-II'],
    footprint: [4, 8],
  }),
];

/** Resolve built-in identity for spawned profiles and legacy saves that predate the stable ID. */
export function builtInVehicleCatalogId(
  vehicle: Pick<VehicleProfile, 'id' | 'name' | 'category' | 'isCustom' | 'builtInCatalogId'> | undefined,
): string | undefined {
  if (!vehicle || vehicle.isCustom) return undefined;
  const stableId = vehicle.builtInCatalogId ?? vehicle.id;
  const stableProfile = BUILT_IN_VEHICLES.find(profile => profile.id === stableId);
  if (stableProfile) return stableProfile.id;
  return BUILT_IN_VEHICLES.find(profile =>
    profile.category === vehicle.category && profile.name === vehicle.name)?.id;
}

export const VEHICLE_CATEGORIES: Record<VehicleCategory, string> = {
  car: 'Cars',
  truck: 'Trucks & buses',
  motorcycle: 'Motorcycles',
  boat: 'Boats',
  aircraft: 'Aircraft',
  apc: 'APCs',
  tank: 'Tanks',
  trailer: 'Trailers',
  artillery: 'Mobile artillery',
};

export type PilotTerrainId =
  | 'unbroken-road'
  | 'broken-road'
  | 'bad-road-open-field'
  | 'scrub-debris'
  | 'obstacles-wet-streets'
  | 'light-forest-wet-fields'
  | 'muddy-ground'
  | 'drenched-ground-wet-sand'
  | 'rockiest-ground'
  | 'calm-seas'
  | 'gentle-waves'
  | 'rolling-waves'
  | 'big-waves'
  | 'stormy-waves'
  | 'hurricane-waves'
  | 'calm-air'
  | 'gentle-breeze'
  | 'gusty-winds'
  | 'strong-winds'
  | 'stormy-winds';

export interface PilotTerrain {
  id: PilotTerrainId;
  label: string;
  modifier: number;
  domain: 'ground' | 'water' | 'air';
  rockiestGround?: boolean;
  gmRuling?: boolean;
}

export const PILOT_TERRAINS: readonly PilotTerrain[] = [
  { id: 'unbroken-road', label: 'Unbroken road', modifier: 30, domain: 'ground' },
  { id: 'broken-road', label: 'Broken road', modifier: 15, domain: 'ground' },
  { id: 'bad-road-open-field', label: 'Bad road / open field', modifier: 0, domain: 'ground' },
  { id: 'scrub-debris', label: 'Scrub / debris', modifier: -5, domain: 'ground' },
  { id: 'obstacles-wet-streets', label: 'Obstacles / wet streets', modifier: -10, domain: 'ground' },
  { id: 'light-forest-wet-fields', label: 'Light forest / wet fields', modifier: -20, domain: 'ground' },
  { id: 'muddy-ground', label: 'Muddy ground', modifier: -25, domain: 'ground' },
  { id: 'drenched-ground-wet-sand', label: 'Drenched ground / wet sand', modifier: -30, domain: 'ground' },
  { id: 'rockiest-ground', label: 'Rockiest ground', modifier: -30, domain: 'ground', rockiestGround: true, gmRuling: true },
  { id: 'calm-seas', label: 'Calm seas', modifier: 20, domain: 'water' },
  { id: 'gentle-waves', label: 'Gentle waves', modifier: 0, domain: 'water' },
  { id: 'rolling-waves', label: 'Rolling waves', modifier: -5, domain: 'water' },
  { id: 'big-waves', label: 'Big waves', modifier: -15, domain: 'water' },
  { id: 'stormy-waves', label: 'Stormy waves', modifier: -25, domain: 'water' },
  { id: 'hurricane-waves', label: 'Hurricane waves', modifier: -50, domain: 'water' },
  { id: 'calm-air', label: 'Calm air', modifier: 0, domain: 'air' },
  { id: 'gentle-breeze', label: 'Gentle breeze', modifier: -5, domain: 'air' },
  { id: 'gusty-winds', label: 'Gusty winds', modifier: -10, domain: 'air' },
  { id: 'strong-winds', label: 'Strong winds', modifier: -20, domain: 'air' },
  { id: 'stormy-winds', label: 'Stormy winds', modifier: -40, domain: 'air' },
];
export const DEFAULT_PILOT_TERRAIN_ID: PilotTerrainId = 'bad-road-open-field';

export const VEHICLE_ENHANCEMENTS = [
  { id: 'slicks', name: 'Slicks', cost: 2000, description: 'Cars and motorcycles only: acceleration +10 KPH/round; top speed +20%; braking −10 KPH/round; turn radius +5 m; Pilot rolls −10%; tires have 5 HP each.' },
  { id: 'noz_booster', name: 'NOz Booster', cost: 5000, description: 'Requires Nitrous tanks. When used, reaches top speed in 1 round and deals 5 HP damage to the engine.' },
  { id: 'reinforced_struts', name: 'Reinforced Struts', cost: 9000, description: 'Carrying capacity +50%.' },
  { id: 'fuel_cell_converter', name: 'Fuel Cell Converter', cost: 10000, description: 'Driving range +50%.' },
  { id: 'antigrav_plates', name: 'Antigrav Plates', cost: 25000, description: 'Adds 50 mph (80.5 km/h) top speed and removes most terrain restrictions, except the rockiest ground; ineffective over water.' },
] as const;

export interface VehicleUpgradeEffects {
  slicks: boolean;
  nozBooster: boolean;
  reinforcedStruts: boolean;
  fuelCellConverter: boolean;
  antigravPlates: boolean;
}

function hasVehicleEnhancement(vehicle: VehicleProfile, id: typeof VEHICLE_ENHANCEMENTS[number]['id']): boolean {
  const enhancement = VEHICLE_ENHANCEMENTS.find(candidate => candidate.id === id);
  return !!enhancement && vehicle.enhancements.some(value => {
    const normalized = value.trim().toLowerCase();
    return normalized === enhancement.id || normalized === enhancement.name.toLowerCase();
  });
}

/** Resolve manual vehicle upgrades on a copy; the saved profile remains its unmodified base. */
export function vehicleUpgradeEffects(vehicle: VehicleProfile): VehicleUpgradeEffects {
  return {
    slicks: hasVehicleEnhancement(vehicle, 'slicks') && (vehicle.category === 'car' || vehicle.category === 'motorcycle'),
    nozBooster: hasVehicleEnhancement(vehicle, 'noz_booster'),
    reinforcedStruts: hasVehicleEnhancement(vehicle, 'reinforced_struts'),
    fuelCellConverter: hasVehicleEnhancement(vehicle, 'fuel_cell_converter'),
    antigravPlates: hasVehicleEnhancement(vehicle, 'antigrav_plates') && vehicle.category !== 'boat',
  };
}

/** Combine the vehicle's Pilot adjustment with terrain, except Antigrav ignores ordinary ground penalties. */
export function vehiclePilotTerrainModifier(vehicle: VehicleProfile, terrain: PilotTerrain): number {
  const performance = resolveVehiclePerformance(vehicle);
  const antigravPlates = vehicleUpgradeEffects(vehicle).antigravPlates;
  const terrainModifier = antigravPlates
    && terrain.domain === 'ground'
    && !terrain.rockiestGround
    && terrain.modifier < 0
    ? 0
    : terrain.modifier;
  return performance.terrainPilotModifier + terrainModifier;
}

function multiplyCapacity(value: string, multiplier: number): string {
  if (!/^\s*[\d,]+(?:\s*[–-]\s*[\d,]+)?\s*$/.test(value)) return value;
  return value.replace(/[\d,]+/g, token =>
    Math.round(Number(token.replaceAll(',', '')) * multiplier).toLocaleString('en-US'));
}

export function resolveVehiclePerformance(vehicle: VehicleProfile): VehicleProfile {
  const effects = vehicleUpgradeEffects(vehicle);
  const systems = vehicle.systems.map(system => effects.slicks && system.kind === 'tire'
    ? { ...system, currentHp: Math.min(system.currentHp, 5), maxHp: 5 }
    : { ...system });
  const systemOperational = (kind: VehicleSystem['kind']) => {
    const matching = systems.filter(system => system.kind === kind);
    return matching.every(system => vehicleSystemStatus(system) === 'operational');
  };
  const engineOperational = systemOperational('engine');
  const controlsOperational = systemOperational('controls');
  const driveOperational = systemOperational('drive');
  const treadsOperational = systemOperational('tread');
  const tiresOperational = systemOperational('tire');
  const forcedToHalt = !engineOperational || !treadsOperational;
  const topSpeedKph = forcedToHalt
    ? 0
    : vehicle.topSpeedKph === null
    ? null
    : (vehicle.topSpeedKph * (effects.slicks ? 1.2 : 1) + (effects.antigravPlates ? 80.5 : 0))
      * (tiresOperational ? 1 : 0.25);
  const accelerationKphPerRound = !engineOperational || !controlsOperational || !driveOperational || !treadsOperational
    ? 0
    : vehicle.accelerationKphPerRound === null
    ? null
    : vehicle.accelerationKphPerRound + (effects.slicks ? 10 : 0);

  return {
    ...vehicle,
    inMotion: vehicle.inMotion && !forcedToHalt,
    topSpeedKph,
    accelerationKphPerRound,
    brakingKphPerRound: vehicle.brakingKphPerRound === null
      ? null
      : Math.max(0, vehicle.brakingKphPerRound - (effects.slicks ? 10 : 0)),
    turningRadiusMeters: vehicle.turningRadiusMeters === null
      ? null
      : vehicle.turningRadiusMeters + (effects.slicks ? 5 : 0),
    rangeKm: vehicle.rangeKm === null
      ? null
      : vehicle.rangeKm * (effects.fuelCellConverter ? 1.5 : 1),
    carryingWeightLb: effects.reinforcedStruts
      ? multiplyCapacity(vehicle.carryingWeightLb, 1.5)
      : vehicle.carryingWeightLb,
    terrainPilotModifier: vehicle.terrainPilotModifier - (effects.slicks ? 10 : 0),
    systems,
    damageResistance: { ...vehicle.damageResistance },
    mountedWeapons: [...vehicle.mountedWeapons],
    weaponSlots: vehicle.weaponSlots?.map(slot => ({ ...slot })),
    enhancements: [...vehicle.enhancements],
    notes: [...vehicle.notes],
  };
}

export function vehiclePerformanceSummary(vehicle: VehicleProfile): string {
  const performance = resolveVehiclePerformance(vehicle);
  const rows = [
    `Speed ${performance.topSpeedKph === null ? '—' : `${performance.topSpeedKph} km/h`}`,
    `Accel ${performance.accelerationKphPerRound === null ? '—' : `${performance.accelerationKphPerRound} km/h/round`}`,
    `Brake ${performance.brakingKphPerRound === null ? '—' : `${performance.brakingKphPerRound} km/h/round`}`,
    `Turn ${performance.turningRadiusMeters === null ? '—' : `${performance.turningRadiusMeters} m`}`,
    `Range ${performance.rangeKm === null ? '—' : `${performance.rangeKm} km`}`,
    `Pilot ${performance.terrainPilotModifier >= 0 ? '+' : ''}${performance.terrainPilotModifier}%`,
    performance.carryingWeightLb ? `Capacity ${performance.carryingWeightLb} lb` : null,
  ];
  return rows.filter((value): value is string => value !== null).join(' · ');
}

export function vehicleUpgradePlayNotes(vehicle: VehicleProfile): string[] {
  const effects = vehicleUpgradeEffects(vehicle);
  return [
    ...(hasVehicleEnhancement(vehicle, 'slicks') && !effects.slicks
      ? ['Slicks only apply to cars and motorcycles.']
      : []),
    ...(effects.nozBooster
      ? ['NOz Booster: reaches top speed in 1 round; each use damages the engine by 5 HP. Requires Nitrous tanks.']
      : []),
    ...(hasVehicleEnhancement(vehicle, 'antigrav_plates')
      ? [effects.antigravPlates
        ? 'Antigrav Plates: removes most terrain restrictions except the rockiest ground; ineffective over water.'
        : 'Antigrav Plates are ineffective for waterborne vehicles.']
      : []),
  ];
}

const INOPERATIVE_SYSTEM_EFFECTS: Partial<Record<VehicleSystem['kind'], string>> = {
  structure: 'Vehicle begins to fall apart.',
  engine: 'Vehicle coasts to a halt; it cannot be driven.',
  controls: 'Driver cannot steer or control speed.',
  drive: 'Engine still runs, but the vehicle cannot accelerate and begins to coast.',
  tread: 'Vehicle stops immediately; treat this as a crash for everyone inside.',
  tire: 'An immediate Pilot roll is required to avoid a crash; top speed is reduced to 25% of normal.',
  weapon: 'Mounted weapons are inoperative and cannot be fired.',
};

/** Manual consequence for any system that has crossed the inoperative threshold. */
export function vehicleSystemEffectDescription(system: VehicleSystem): string | null {
  const status = vehicleSystemStatus(system);
  if (status === 'operational') return null;
  const effect = INOPERATIVE_SYSTEM_EFFECTS[system.kind];
  if (!effect) return null;
  return `${effect}${status === 'destroyed' ? ' System is destroyed and must be replaced.' : ''}`;
}

export function vehicleSystemLimitations(vehicle: VehicleProfile): Array<{ system: VehicleSystem; effect: string }> {
  return resolveVehiclePerformance(vehicle).systems.flatMap(system => {
    const effect = vehicleSystemEffectDescription(system);
    return effect ? [{ system, effect }] : [];
  });
}

function systemKindOperational(vehicle: VehicleProfile, kind: VehicleSystem['kind']): boolean {
  return resolveVehiclePerformance(vehicle).systems
    .filter(system => system.kind === kind)
    .every(system => vehicleSystemStatus(system) === 'operational');
}

/** Engine or tread failure stops the vehicle under the manual's system table. */
export function vehicleIsForcedToHalt(vehicle: VehicleProfile): boolean {
  return !systemKindOperational(vehicle, 'engine') || !systemKindOperational(vehicle, 'tread');
}

/** A stopped vehicle can only begin moving when propulsion, controls, and treads work. */
export function vehicleCanStartMoving(vehicle: VehicleProfile): boolean {
  return !vehicleIsForcedToHalt(vehicle)
    && systemKindOperational(vehicle, 'controls')
    && systemKindOperational(vehicle, 'drive');
}

export function vehicleMovementBlockReason(vehicle: VehicleProfile): string | null {
  if (!systemKindOperational(vehicle, 'engine')) return 'Engine inoperative: vehicle cannot move.';
  if (!systemKindOperational(vehicle, 'controls')) return 'Controls inoperative: driver cannot steer or control speed.';
  if (!systemKindOperational(vehicle, 'drive')) return 'Drive system inoperative: vehicle cannot accelerate from a stop.';
  if (!systemKindOperational(vehicle, 'tread')) return 'Treads inoperative: vehicle is stopped and occupants face a crash.';
  return null;
}

export function vehicleNozBoosterBlockReason(vehicle: VehicleProfile): string | null {
  if (!vehicleUpgradeEffects(vehicle).nozBooster) return 'NOz Booster is not installed.';
  if (vehicle.nitrousTanksAvailable !== true) return 'NOz Booster requires Nitrous tanks to be installed and available.';
  return vehicleMovementBlockReason(vehicle);
}

/** Return the catalog label for a NOz-equipped vehicle, or null when it has no booster. */
export function vehicleNozTankStatus(vehicle: VehicleProfile): 'Available' | 'Unavailable' | null {
  if (!vehicleUpgradeEffects(vehicle).nozBooster) return null;
  return vehicle.nitrousTanksAvailable === true ? 'Available' : 'Unavailable';
}

/** Tires require an immediate Pilot check; other driving checks need working controls. */
export function vehicleCanAttemptPilotCheck(vehicle: VehicleProfile): boolean {
  return vehicleRequiresImmediatePilotCheck(vehicle) || (
    !vehicleIsForcedToHalt(vehicle) && systemKindOperational(vehicle, 'controls')
  );
}

export function vehicleRequiresImmediatePilotCheck(vehicle: VehicleProfile): boolean {
  return resolveVehiclePerformance(vehicle).systems.some(system =>
    system.kind === 'tire' && vehicleSystemStatus(system) !== 'operational');
}

/** Apply one NOz use, including the manual's 5 HP engine cost. */
export function useVehicleNozBooster(vehicle: VehicleProfile): VehicleProfile | null {
  if (vehicleNozBoosterBlockReason(vehicle) || !vehicleCanStartMoving(vehicle)) return null;
  const engine = vehicle.systems.find(system => system.kind === 'engine');
  if (!engine || engine.currentHp <= 0) return null;
  const boosted = applyVehicleSystemDamage(vehicle, engine.id, 5);
  return { ...boosted, inMotion: !vehicleIsForcedToHalt(boosted) };
}

export function vehicleWithDefaults(vehicle: VehicleProfile): VehicleProfile {
  return {
    ...vehicle,
    damageResistance: { ...vehicle.damageResistance },
    systems: vehicle.systems.map(system => ({ ...system })),
    mountedWeapons: [...vehicle.mountedWeapons],
    weaponSlots: vehicle.weaponSlots
      ? vehicle.weaponSlots.map(slot => ({ ...slot }))
      : vehicleWeaponSlotsFromNames(vehicle.mountedWeapons),
    enhancements: [...vehicle.enhancements],
    notes: [...vehicle.notes],
    repairHistory: (vehicle.repairHistory ?? []).map(record => ({ ...record, repairDice: [...record.repairDice] })),
  };
}

export const VEHICLE_REPAIR_HOURS = 8;

export interface VehicleRepairAttemptInput {
  id: string;
  systemId: string;
  mechanicCharacterId: string;
  mechanicName: string;
  repairSkill: number;
  checkRoll: number;
  automaticSuccess?: boolean;
  automaticSuccessToolName?: string;
  repairDice: number[];
  createdAt: string;
}

/**
 * Resolves the manual's 8-hour Repair check. A successful check restores 3d10
 * HP to one damaged (but not destroyed) section; failed attempts are still
 * recorded. Destroyed sections require replacement and cannot be repaired.
 */
export function resolveVehicleRepairAttempt(
  vehicle: VehicleProfile,
  attempt: VehicleRepairAttemptInput,
): { vehicle: VehicleProfile; record: VehicleRepairRecord } | null {
  const resolvedSystem = resolveVehiclePerformance(vehicle).systems.find(system => system.id === attempt.systemId);
  if (!resolvedSystem || resolvedSystem.currentHp <= 0 || resolvedSystem.currentHp >= resolvedSystem.maxHp) return null;

  const repairSkill = Math.max(0, Math.min(100, Math.floor(attempt.repairSkill)));
  const checkRoll = attempt.checkRoll;
  const automaticSuccess = attempt.automaticSuccess === true;
  if (!Number.isFinite(repairSkill) || !Number.isInteger(checkRoll)
    || (automaticSuccess ? checkRoll !== 0 : checkRoll < 1 || checkRoll > 100)) return null;
  const succeeded = automaticSuccess || checkRoll <= repairSkill;
  const repairDice = succeeded ? [...attempt.repairDice] : [];
  if (succeeded && (repairDice.length !== 3 || repairDice.some(die => !Number.isInteger(die) || die < 1 || die > 10))) return null;
  const rolledRepairHp = succeeded ? repairDice.reduce((sum, die) => sum + die, 0) : 0;
  const restoredHp = succeeded
    ? Math.min(rolledRepairHp, resolvedSystem.maxHp - resolvedSystem.currentHp)
    : 0;
  const record: VehicleRepairRecord = {
    id: attempt.id,
    systemId: resolvedSystem.id,
    systemName: resolvedSystem.name,
    mechanicCharacterId: attempt.mechanicCharacterId,
    mechanicName: attempt.mechanicName,
    repairSkill,
    checkRoll,
    ...(automaticSuccess ? {
      automaticSuccess: true,
      ...(attempt.automaticSuccessToolName ? { automaticSuccessToolName: attempt.automaticSuccessToolName } : {}),
    } : {}),
    succeeded,
    repairDice,
    rolledRepairHp,
    restoredHp,
    createdAt: attempt.createdAt,
  };
  const systems = restoredHp > 0
    ? vehicle.systems.map(system => system.id === resolvedSystem.id
      ? {
          ...system,
          currentHp: Math.min(
            system.maxHp,
            resolvedSystem.maxHp,
            Math.max(system.currentHp, resolvedSystem.currentHp + restoredHp),
          ),
        }
      : system)
    : vehicle.systems;
  const repaired = {
    ...vehicle,
    systems,
    repairHistory: [...(vehicle.repairHistory ?? []), record],
  };
  return {
    vehicle: vehicleIsForcedToHalt(repaired) ? { ...repaired, inMotion: false } : repaired,
    record,
  };
}

/** Moving vehicle targets impose −10% to hit; non-moving or absent vehicles do not. */
export function vehicleTargetToHitPenalty(vehicle: VehicleProfile | null | undefined): number {
  return vehicle?.inMotion && !vehicleIsForcedToHalt(vehicle) ? -10 : 0;
}

export function spawnVehicleCharacter(vehicle: VehicleProfile, id: string): Character {
  const snapshot = vehicleWithDefaults(vehicle);
  const builtInCatalogId = snapshot.builtInCatalogId ?? (!snapshot.isCustom ? snapshot.id : undefined);
  if (builtInCatalogId) snapshot.builtInCatalogId = builtInCatalogId;
  else delete snapshot.builtInCatalogId;
  const performance = resolveVehiclePerformance(snapshot);
  snapshot.id = `vehicle-${id}`;
  snapshot.systems = snapshot.systems.map(system => ({ ...system, currentHp: system.maxHp }));
  snapshot.repairHistory = [];
  const structure = snapshot.systems.find(system => system.kind === 'structure') ?? snapshot.systems[0];
  const emptyProtection: NaturalProtection = {
    armorClass: 0,
    dtNormal: 0, dtLaser: 0, dtFire: 0, dtPlasma: 0, dtExplosion: 0,
    drNormal: performance.damageResistance.normal,
    drLaser: performance.damageResistance.laser,
    drFire: performance.damageResistance.fire,
    drPlasma: performance.damageResistance.plasma,
    drExplosion: performance.damageResistance.explosion,
  };
  return {
    id,
    name: snapshot.name,
    type: 'npc',
    race: 'customRace',
    level: 1,
    xp: 0,
    special: { strength: 0, perception: 0, endurance: 0, charisma: 0, intelligence: 0, agility: 0, luck: 0 },
    maxHp: structure?.maxHp ?? 1,
    currentHp: structure?.currentHp ?? 1,
    armorClass: snapshot.armorClass,
    tempAC: 0,
    maxAP: 0,
    currentAP: 0,
    position: 'standing',
    sequence: 0,
    manualDerivedStats: { armorClass: snapshot.armorClass, maxAP: 0, sequence: 0 },
    skills: {
      smallGuns: 0, bigGuns: 0, energyWeapons: 0, meleeWeapons: 0, unarmed: 0, throwing: 0,
      firstAid: 0, doctor: 0, sneak: 0, lockpick: 0, steal: 0, traps: 0, science: 0,
      repair: 0, speech: 0, barter: 0, gambling: 0, outdoorsman: 0, pilot: 0,
    },
    taggedSkills: [],
    unspentSkillPoints: 0,
    perks: [],
    weaponAmmoStates: [],
    injuries: [],
    isKnockedOut: false,
    knockOutRoundsLeft: 0,
    conditions: [],
    biography: snapshot.description,
    naturalProtection: emptyProtection,
    radiationResistance: 0,
    gasResistance: 0,
    electricityResistance: 0,
    portrait: snapshot.portrait,
    portraitFit: snapshot.portraitFit,
    portraitOffset: snapshot.portraitOffset,
    vehicle: snapshot,
  };
}

/** Resolve only active, non-vehicle characters as crew; stale references stay harmless. */
export function resolveVehicleCrewAssignments(
  vehicleCharacter: Pick<Character, 'vehicleCrew'> | null | undefined,
  characters: readonly Character[],
): { pilot: Character | null; gunner: Character | null } {
  const resolveCrewMember = (characterId: string | undefined) => characterId
    ? characters.find(character =>
      character.id === characterId
      && !character.inStorage
      && !character.vehicle
      && !character.combatDevice) ?? null
    : null;

  return {
    pilot: resolveCrewMember(vehicleCharacter?.vehicleCrew?.pilotCharacterId),
    gunner: resolveCrewMember(vehicleCharacter?.vehicleCrew?.gunnerCharacterId),
  };
}

export function vehicleProtectionForDamageType(
  vehicle: VehicleProfile,
  damageType: DamageType,
): { dt: 0; dr: number } {
  const performance = resolveVehiclePerformance(vehicle);
  return { dt: 0, dr: Math.max(0, Math.min(100, performance.damageResistance[damageType])) };
}

export function isVehicleSystemElectronic(system: VehicleSystem): boolean {
  return system.kind === 'engine'
    || system.kind === 'controls'
    || system.kind === 'drive'
    || system.kind === 'other';
}

/**
 * Explosive area damage reaches Structure and every selected system. EMP is
 * the exception: it can damage one electronic system only, never Structure,
 * tires, or treads.
 */
export function applyVehicleBlastDamage(
  vehicle: VehicleProfile,
  damage: number,
  selectedSystemId?: string | readonly string[],
  emp = false,
): VehicleProfile {
  const selectedSystemIds = Array.isArray(selectedSystemId)
    ? [...selectedSystemId]
    : selectedSystemId ? [selectedSystemId] : [];
  if (emp) {
    const selectedSystem = vehicle.systems.find(system => system.id === selectedSystemIds[0]);
    return selectedSystem && isVehicleSystemElectronic(selectedSystem)
      ? applyVehicleSystemDamage(vehicle, selectedSystem.id, damage)
      : vehicle;
  }

  const structure = vehicle.systems.find(system => system.kind === 'structure') ?? vehicle.systems[0];
  if (!structure) return vehicle;
  let updated = applyVehicleSystemDamage(vehicle, structure.id, damage);
  for (const systemId of new Set(selectedSystemIds)) {
    if (systemId !== structure.id) updated = applyVehicleSystemDamage(updated, systemId, damage);
  }
  return updated;
}

export function vehicleSystemStatus(system: VehicleSystem): 'destroyed' | 'disabled' | 'operational' {
  if (system.currentHp <= 0) return 'destroyed';
  if ((system.maxHp - system.currentHp) / Math.max(1, system.maxHp) > 0.66) return 'disabled';
  return 'operational';
}

export function applyVehicleSystemDamage(
  vehicle: VehicleProfile,
  systemId: string,
  damage: number,
): VehicleProfile {
  if (!Number.isFinite(damage) || damage <= 0) return vehicle;
  const resolvedSystem = resolveVehiclePerformance(vehicle).systems.find(system => system.id === systemId);
  if (!resolvedSystem) return vehicle;
  const systems = vehicle.systems.map(system => system.id === systemId
    ? { ...system, currentHp: Math.max(0, resolvedSystem.currentHp - Math.floor(damage)) }
    : system);
  const updated = {
    ...vehicle,
    systems,
  };
  return vehicleIsForcedToHalt(updated) ? { ...updated, inMotion: false } : updated;
}

