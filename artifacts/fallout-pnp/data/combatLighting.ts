export const DEFAULT_TACTICAL_LIGHTING_CONDITION = 'clear_sunny' as const;
export const DEFAULT_TACTICAL_MOON_PHASE = 'none' as const;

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
