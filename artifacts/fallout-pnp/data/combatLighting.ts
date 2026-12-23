export const DEFAULT_TACTICAL_LIGHTING_CONDITION = 'clear_sunny' as const;
export const DEFAULT_TACTICAL_MOON_PHASE = 'none' as const;
export const DEFAULT_TACTICAL_TIME_OF_DAY = 'day' as const;
export const DEFAULT_TACTICAL_NORTH_DIRECTION = 0;

export const TACTICAL_LIGHTING_CONDITIONS = [
  { id: 'clear_sunny', label: 'Clear / sunny', penalty: 0 },
  { id: 'light_clouds', label: 'Light clouds', penalty: 5 },
  { id: 'medium_clouds', label: 'Medium clouds', penalty: 10 },
  { id: 'heavy_clouds', label: 'Heavy clouds', penalty: 15 },
  { id: 'medium_lit_building', label: 'Medium-lit building', penalty: 20 },
  { id: 'light_rain_dust', label: 'Light rain or dust', penalty: 30 },
  { id: 'medium_rain_dust', label: 'Medium rain or dust', penalty: 40 },
  { id: 'bad_indoor_light', label: 'Bad indoor light', penalty: 50 },
  { id: 'heavy_rain_dust', label: 'Heavy rain or dust', penalty: 60 },
  { id: 'downpour_dust_storm_flare', label: 'Downpour / dust storm / cave with flare', penalty: 80 },
  { id: 'blizzard_hurricane_tornado', label: 'Blizzard / hurricane / tornado', penalty: 150 },
  { id: 'total_cave_darkness', label: 'Total cave darkness', penalty: 200 },
] as const;

export type TacticalLightingCondition = typeof TACTICAL_LIGHTING_CONDITIONS[number]['id'];

export const TACTICAL_MOON_PHASES = [
  { id: 'none', label: 'None', penalty: 0 },
  { id: 'full', label: 'Full moon', penalty: 10 },
  { id: 'crescent', label: 'Crescent moon', penalty: 20 },
  { id: 'new', label: 'New moon', penalty: 40 },
] as const;

export type TacticalMoonPhase = typeof TACTICAL_MOON_PHASES[number]['id'];

export const TACTICAL_TIMES_OF_DAY = [
  { id: 'dawn', label: 'Dawn' },
  { id: 'day', label: 'Day' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'dusk', label: 'Dusk' },
  { id: 'night', label: 'Night' },
] as const;

export type TacticalTimeOfDay = typeof TACTICAL_TIMES_OF_DAY[number]['id'];

export const TACTICAL_NORTH_DIRECTIONS = [
  { id: 0, label: 'Top' },
  { id: 90, label: 'Right' },
  { id: 180, label: 'Bottom' },
  { id: 270, label: 'Left' },
] as const;

export interface TacticalAtmospherePreset {
  id: string;
  label: string;
  timeOfDay: TacticalTimeOfDay;
  lightingCondition: TacticalLightingCondition;
  moonPhase: TacticalMoonPhase;
}

export const TACTICAL_ATMOSPHERE_PRESETS: readonly TacticalAtmospherePreset[] = [
  { id: 'clear_noon', label: 'Clear Noon', timeOfDay: 'day', lightingCondition: 'clear_sunny', moonPhase: 'none' },
  { id: 'golden_sunset', label: 'Golden Sunset', timeOfDay: 'sunset', lightingCondition: 'clear_sunny', moonPhase: 'none' },
  { id: 'twilight_dusk', label: 'Twilight Dusk', timeOfDay: 'dusk', lightingCondition: 'medium_clouds', moonPhase: 'crescent' },
  { id: 'moonlit_night', label: 'Moonlit Night', timeOfDay: 'night', lightingCondition: 'clear_sunny', moonPhase: 'full' },
  { id: 'total_darkness', label: 'Total Darkness', timeOfDay: 'night', lightingCondition: 'total_cave_darkness', moonPhase: 'new' },
  { id: 'light_rain_dust', label: 'Light Rain / Dust', timeOfDay: 'day', lightingCondition: 'light_rain_dust', moonPhase: 'none' },
  { id: 'heavy_storm_dust_storm', label: 'Heavy Storm / Dust Storm', timeOfDay: 'dusk', lightingCondition: 'downpour_dust_storm_flare', moonPhase: 'none' },
  { id: 'blizzard_radstorm', label: 'Blizzard / Radstorm', timeOfDay: 'night', lightingCondition: 'blizzard_hurricane_tornado', moonPhase: 'new' },
  { id: 'dim_interior', label: 'Dim Interior', timeOfDay: 'dusk', lightingCondition: 'bad_indoor_light', moonPhase: 'none' },
];

/** Derive the 3D solar time from the same map lighting and moon choices used by combat. */
export function tacticalTimeOfDayForConditions(
  lightingCondition: TacticalLightingCondition = DEFAULT_TACTICAL_LIGHTING_CONDITION,
  moonPhase: TacticalMoonPhase = DEFAULT_TACTICAL_MOON_PHASE,
): TacticalTimeOfDay {
  const matchingPreset = TACTICAL_ATMOSPHERE_PRESETS.find(preset =>
    preset.lightingCondition === lightingCondition && preset.moonPhase === moonPhase,
  );
  if (matchingPreset) return matchingPreset.timeOfDay;
  if (moonPhase === 'crescent') return 'dusk';
  if (moonPhase === 'full' || moonPhase === 'new') return 'night';
  switch (lightingCondition) {
    case 'medium_clouds':
    case 'heavy_clouds':
    case 'medium_lit_building':
    case 'bad_indoor_light':
    case 'downpour_dust_storm_flare':
      return 'dusk';
    case 'blizzard_hurricane_tornado':
    case 'total_cave_darkness':
      return 'night';
    default:
      return 'day';
  }
}

export function isTacticalTimeOfDay(value: unknown): value is TacticalTimeOfDay {
  return TACTICAL_TIMES_OF_DAY.some(option => option.id === value);
}

/** North is a clockwise compass bearing; 360° is accepted as an alias for 0°. */
export function isTacticalNorthDirection(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 360;
}

export function normalizeTacticalNorthDirection(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_TACTICAL_NORTH_DIRECTION;
  return ((value % 360) + 360) % 360;
}

/** Returns the world-space compass bearing for the sun or moon source. Zero is north, +90° east. */
export function tacticalCelestialAzimuth(
  timeOfDay: TacticalTimeOfDay,
  northDirection = DEFAULT_TACTICAL_NORTH_DIRECTION,
): number {
  const relativeBearing: Record<TacticalTimeOfDay, number> = {
    dawn: 90,
    day: 0,
    sunset: 270,
    dusk: 270,
    night: 180,
  };
  return normalizeTacticalNorthDirection(northDirection + relativeBearing[timeOfDay]);
}

export function isTacticalLightingCondition(value: unknown): value is TacticalLightingCondition {
  return TACTICAL_LIGHTING_CONDITIONS.some(condition => condition.id === value);
}

export function isTacticalMoonPhase(value: unknown): value is TacticalMoonPhase {
  return TACTICAL_MOON_PHASES.some(phase => phase.id === value);
}

/** Manual to-hit penalty for the map's scene condition plus its optional night penalty. */
export function tacticalLightingPenalty(
  condition: TacticalLightingCondition | undefined,
  moonPhase: TacticalMoonPhase | undefined,
): number {
  const conditionPenalty = TACTICAL_LIGHTING_CONDITIONS.find(option =>
    option.id === (condition ?? DEFAULT_TACTICAL_LIGHTING_CONDITION),
  )?.penalty ?? 0;
  const moonPenalty = TACTICAL_MOON_PHASES.find(option =>
    option.id === (moonPhase ?? DEFAULT_TACTICAL_MOON_PHASE),
  )?.penalty ?? 0;
  return conditionPenalty + moonPenalty;
}

export function tacticalAttackLightPenalty(input: {
  mappedAttacker: boolean;
  manualPenalty: number;
  condition?: TacticalLightingCondition;
  moonPhase?: TacticalMoonPhase;
}): number {
  return input.mappedAttacker
    ? tacticalLightingPenalty(input.condition, input.moonPhase)
    : input.manualPenalty;
}
