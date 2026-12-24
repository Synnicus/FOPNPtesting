export const DEFAULT_TACTICAL_LIGHTING_CONDITION = 'clear_sunny' as const;
export const DEFAULT_TACTICAL_MOON_PHASE = 'none' as const;
export const DEFAULT_TACTICAL_TIME_OF_DAY = 'day' as const;
export const DEFAULT_TACTICAL_NORTH_DIRECTION = 0;
export const DEFAULT_TACTICAL_WEATHER_PRESET_ID = 'clear_sunny' as const;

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

export const TACTICAL_WEATHER_GROUPS = [
  { id: 'lighting', label: 'LIGHTING' },
  { id: 'rain', label: 'RAIN (PARTICLES ONLY)' },
  { id: 'dust', label: 'DUST / RAD STORM (PARTICLES ONLY)' },
  { id: 'snow', label: 'SNOW (PARTICLES ONLY)' },
] as const;

export type TacticalWeatherPresetGroup = typeof TACTICAL_WEATHER_GROUPS[number]['id'];
export type TacticalWeatherParticleType = 'none' | 'rain' | 'dust' | 'snow' | 'radstorm' | 'legacy-mixed';

export interface TacticalWeatherPreset {
  id: string;
  label: string;
  group: TacticalWeatherPresetGroup | 'legacy';
  /** Existing combat-rule condition retained so its printed penalty stays authoritative. */
  lightingCondition: TacticalLightingCondition;
  /** Scene-only light profile; never changes the combat penalty. */
  sceneLightingCondition: TacticalLightingCondition;
  timeOfDay: TacticalTimeOfDay;
  particleType: TacticalWeatherParticleType;
  intensity: number;
  windAngleDegrees: number;
  windTiltDegrees: number;
  windSpeed: number;
  fallSpeed: number;
  particleColor: string;
  skyTint?: string;
  skyTintStrength?: number;
  fogTint?: string;
  fogDensity?: number;
  radioactive?: boolean;
  penalty: number;
}

const WEATHER_PRESET_DEFINITIONS = [
  { id: 'clear_sunny', label: 'Clear / sunny', group: 'lighting', lightingCondition: 'clear_sunny', sceneLightingCondition: 'clear_sunny', timeOfDay: 'day', particleType: 'none', intensity: 0, windAngleDegrees: 0, windTiltDegrees: 0, windSpeed: 0, fallSpeed: 0, particleColor: '#c2d8d4' },
  { id: 'light_clouds', label: 'Light clouds', group: 'lighting', lightingCondition: 'light_clouds', sceneLightingCondition: 'light_clouds', timeOfDay: 'day', particleType: 'none', intensity: 0, windAngleDegrees: 0, windTiltDegrees: 0, windSpeed: 0, fallSpeed: 0, particleColor: '#c2d8d4' },
  { id: 'medium_clouds', label: 'Medium clouds', group: 'lighting', lightingCondition: 'medium_clouds', sceneLightingCondition: 'medium_clouds', timeOfDay: 'dusk', particleType: 'none', intensity: 0, windAngleDegrees: 0, windTiltDegrees: 0, windSpeed: 0, fallSpeed: 0, particleColor: '#c2d8d4' },
  { id: 'heavy_clouds', label: 'Heavy clouds', group: 'lighting', lightingCondition: 'heavy_clouds', sceneLightingCondition: 'heavy_clouds', timeOfDay: 'dusk', particleType: 'none', intensity: 0, windAngleDegrees: 0, windTiltDegrees: 0, windSpeed: 0, fallSpeed: 0, particleColor: '#c2d8d4' },
  { id: 'medium_lit_building', label: 'Medium-lit building', group: 'lighting', lightingCondition: 'medium_lit_building', sceneLightingCondition: 'medium_lit_building', timeOfDay: 'dusk', particleType: 'none', intensity: 0, windAngleDegrees: 0, windTiltDegrees: 0, windSpeed: 0, fallSpeed: 0, particleColor: '#c2d8d4' },
  { id: 'bad_indoor_light', label: 'Bad indoor light', group: 'lighting', lightingCondition: 'bad_indoor_light', sceneLightingCondition: 'bad_indoor_light', timeOfDay: 'dusk', particleType: 'none', intensity: 0, windAngleDegrees: 0, windTiltDegrees: 0, windSpeed: 0, fallSpeed: 0, particleColor: '#c2d8d4' },
  { id: 'cave_with_flare', label: 'Cave with flare', group: 'lighting', lightingCondition: 'downpour_dust_storm_flare', sceneLightingCondition: 'bad_indoor_light', timeOfDay: 'dusk', particleType: 'none', intensity: 0, windAngleDegrees: 0, windTiltDegrees: 0, windSpeed: 0, fallSpeed: 0, particleColor: '#c2d8d4' },
  { id: 'total_cave_darkness', label: 'Total cave darkness', group: 'lighting', lightingCondition: 'total_cave_darkness', sceneLightingCondition: 'total_cave_darkness', timeOfDay: 'night', particleType: 'none', intensity: 0, windAngleDegrees: 0, windTiltDegrees: 0, windSpeed: 0, fallSpeed: 0, particleColor: '#c2d8d4' },

  { id: 'light_rain', label: 'Light rain', group: 'rain', lightingCondition: 'light_rain_dust', sceneLightingCondition: 'light_clouds', timeOfDay: 'day', particleType: 'rain', intensity: 0.3, windAngleDegrees: 0, windTiltDegrees: 0, windSpeed: 0, fallSpeed: 12, particleColor: '#c2d8d4', fogTint: '#aebcba', fogDensity: 0.004 },
  { id: 'medium_rain', label: 'Medium rain', group: 'rain', lightingCondition: 'medium_rain_dust', sceneLightingCondition: 'medium_clouds', timeOfDay: 'day', particleType: 'rain', intensity: 0.52, windAngleDegrees: 0, windTiltDegrees: 0, windSpeed: 0, fallSpeed: 15, particleColor: '#b9c9cf', fogTint: '#9da9ad', fogDensity: 0.008 },
  { id: 'heavy_rain', label: 'Heavy rain', group: 'rain', lightingCondition: 'heavy_rain_dust', sceneLightingCondition: 'heavy_clouds', timeOfDay: 'dusk', particleType: 'rain', intensity: 0.78, windAngleDegrees: 10, windTiltDegrees: 8, windSpeed: 0, fallSpeed: 20, particleColor: '#aabac4', fogTint: '#778389', fogDensity: 0.016 },
  { id: 'downpour', label: 'Downpour', group: 'rain', lightingCondition: 'downpour_dust_storm_flare', sceneLightingCondition: 'heavy_clouds', timeOfDay: 'dusk', particleType: 'rain', intensity: 1, windAngleDegrees: 12, windTiltDegrees: 12, windSpeed: 0, fallSpeed: 26, particleColor: '#9eb0bc', fogTint: '#59666d', fogDensity: 0.024 },
  { id: 'hurricane_tornado', label: 'Hurricane / Tornado', group: 'rain', lightingCondition: 'blizzard_hurricane_tornado', sceneLightingCondition: 'heavy_clouds', timeOfDay: 'dusk', particleType: 'rain', intensity: 1, windAngleDegrees: 38, windTiltDegrees: 62, windSpeed: 0, fallSpeed: 22, particleColor: '#9babb7', fogTint: '#404d56', fogDensity: 0.03 },

  { id: 'light_dust', label: 'Light dust', group: 'dust', lightingCondition: 'light_rain_dust', sceneLightingCondition: 'light_clouds', timeOfDay: 'day', particleType: 'dust', intensity: 0.3, windAngleDegrees: 18, windTiltDegrees: 0, windSpeed: 1.4, fallSpeed: 1.2, particleColor: '#c6a16a', fogTint: '#bc9c6d', fogDensity: 0.005 },
  { id: 'medium_dust', label: 'Medium dust', group: 'dust', lightingCondition: 'medium_rain_dust', sceneLightingCondition: 'medium_clouds', timeOfDay: 'day', particleType: 'dust', intensity: 0.52, windAngleDegrees: 28, windTiltDegrees: 0, windSpeed: 2.6, fallSpeed: 1.4, particleColor: '#b68c52', fogTint: '#a78a60', fogDensity: 0.011 },
  { id: 'heavy_dust', label: 'Heavy dust', group: 'dust', lightingCondition: 'heavy_rain_dust', sceneLightingCondition: 'heavy_clouds', timeOfDay: 'dusk', particleType: 'dust', intensity: 0.78, windAngleDegrees: 42, windTiltDegrees: 0, windSpeed: 4.2, fallSpeed: 1.8, particleColor: '#a47b43', fogTint: '#8f754e', fogDensity: 0.019 },
  { id: 'dust_storm', label: 'Dust storm', group: 'dust', lightingCondition: 'downpour_dust_storm_flare', sceneLightingCondition: 'heavy_clouds', timeOfDay: 'dusk', particleType: 'dust', intensity: 1, windAngleDegrees: 62, windTiltDegrees: 0, windSpeed: 7.2, fallSpeed: 2.2, particleColor: '#87623b', fogTint: '#705438', fogDensity: 0.034 },
  { id: 'rad_storm', label: 'Rad Storm', group: 'dust', lightingCondition: 'downpour_dust_storm_flare', sceneLightingCondition: 'heavy_clouds', timeOfDay: 'dusk', particleType: 'radstorm', intensity: 1, windAngleDegrees: 62, windTiltDegrees: 0, windSpeed: 7.2, fallSpeed: 2.2, particleColor: '#8edb48', fogTint: '#71b947', fogDensity: 0.028, skyTint: '#4caf35', skyTintStrength: 0.72, radioactive: true },

  { id: 'snowing', label: 'Snowing', group: 'snow', lightingCondition: 'light_rain_dust', sceneLightingCondition: 'light_clouds', timeOfDay: 'day', particleType: 'snow', intensity: 0.35, windAngleDegrees: 0, windTiltDegrees: 0, windSpeed: 0.45, fallSpeed: 1.8, particleColor: '#dce8ed', fogTint: '#d0dce1', fogDensity: 0.005 },
  { id: 'blizzard', label: 'Blizzard', group: 'snow', lightingCondition: 'blizzard_hurricane_tornado', sceneLightingCondition: 'medium_clouds', timeOfDay: 'dusk', particleType: 'snow', intensity: 1, windAngleDegrees: 48, windTiltDegrees: 58, windSpeed: 5.8, fallSpeed: 3.4, particleColor: '#e7eef0', fogTint: '#d1dce0', fogDensity: 0.038 },
] as const satisfies readonly Omit<TacticalWeatherPreset, 'penalty'>[];

export type TacticalWeatherPresetId = typeof WEATHER_PRESET_DEFINITIONS[number]['id'];

export const TACTICAL_WEATHER_PRESETS: readonly TacticalWeatherPreset[] = WEATHER_PRESET_DEFINITIONS.map(preset => ({
  ...preset,
  penalty: TACTICAL_LIGHTING_CONDITIONS.find(condition => condition.id === preset.lightingCondition)?.penalty ?? 0,
}));

export function isTacticalWeatherPresetId(value: unknown): value is TacticalWeatherPresetId {
  return TACTICAL_WEATHER_PRESETS.some(preset => preset.id === value);
}

export function getTacticalWeatherPreset(value: unknown): TacticalWeatherPreset | undefined {
  return TACTICAL_WEATHER_PRESETS.find(preset => preset.id === value);
}

/** Older combined weather/light values intentionally have no single matching button. */
export function tacticalWeatherPresetSelection(
  weatherPresetId: unknown,
  lightingCondition: TacticalLightingCondition,
): TacticalWeatherPresetId | null {
  if (isTacticalWeatherPresetId(weatherPresetId)) return weatherPresetId;
  if ([
    'light_rain_dust',
    'medium_rain_dust',
    'heavy_rain_dust',
    'downpour_dust_storm_flare',
    'blizzard_hurricane_tornado',
  ].includes(lightingCondition)) return null;
  const lightingPreset = TACTICAL_WEATHER_PRESETS.find(preset =>
    preset.group === 'lighting' && preset.lightingCondition === lightingCondition,
  );
  return (lightingPreset?.id as TacticalWeatherPresetId | undefined) ?? null;
}

export function tacticalTimeOfDayForWeatherPreset(
  weatherPresetId: unknown,
  moonPhase: TacticalMoonPhase = DEFAULT_TACTICAL_MOON_PHASE,
): TacticalTimeOfDay {
  const preset = getTacticalWeatherPreset(weatherPresetId);
  if (!preset) return DEFAULT_TACTICAL_TIME_OF_DAY;
  if (moonPhase === 'crescent') return 'dusk';
  if (moonPhase === 'full' || moonPhase === 'new') return 'night';
  return preset.timeOfDay;
}

/** Resolve older saved condition IDs to their original mixed particle behavior. */
export function resolveTacticalWeatherPreset(
  weatherPresetId: unknown,
  lightingCondition: TacticalLightingCondition,
  timeOfDay: TacticalTimeOfDay,
  moonPhase: TacticalMoonPhase,
): TacticalWeatherPreset {
  const selected = getTacticalWeatherPreset(weatherPresetId);
  if (selected) return selected;

  const oldPenalty = TACTICAL_LIGHTING_CONDITIONS.find(condition => condition.id === lightingCondition)?.penalty ?? 0;
  const legacyIntensity: Partial<Record<TacticalLightingCondition, number>> = {
    light_rain_dust: 0.35,
    medium_rain_dust: 0.55,
    heavy_rain_dust: 0.78,
    downpour_dust_storm_flare: 1,
    blizzard_hurricane_tornado: 0.9,
  };
  const legacyWeatherIntensity = legacyIntensity[lightingCondition];
  if (legacyWeatherIntensity !== undefined) {
    const legacyRadstorm = lightingCondition === 'blizzard_hurricane_tornado'
      && timeOfDay === 'night' && moonPhase === 'new';
    const particleType: TacticalWeatherParticleType = lightingCondition === 'blizzard_hurricane_tornado'
      ? legacyRadstorm ? 'radstorm' : 'snow'
      : 'legacy-mixed';
    return {
      id: `legacy-${lightingCondition}`,
      label: 'Legacy mixed weather',
      group: 'legacy',
      lightingCondition,
      sceneLightingCondition: lightingCondition,
      timeOfDay,
      particleType,
      intensity: legacyWeatherIntensity,
      windAngleDegrees: 0,
      windTiltDegrees: 0,
      windSpeed: 1.2,
      fallSpeed: particleType === 'snow' ? 1.8 : 13,
      particleColor: legacyRadstorm ? '#8edb48' : '#c6a16a',
      ...(legacyRadstorm ? {
        skyTint: '#4caf35',
        skyTintStrength: 0.72,
        fogTint: '#71b947',
        fogDensity: 0.028,
        radioactive: true,
      } : {}),
      penalty: oldPenalty,
    };
  }

  return TACTICAL_WEATHER_PRESETS.find(preset =>
    preset.group === 'lighting' && preset.lightingCondition === lightingCondition,
  ) ?? TACTICAL_WEATHER_PRESETS[0];
}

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
