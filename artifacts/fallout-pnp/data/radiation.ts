export const MAX_RADIATION = 1000;

export type GhoulRadiationHealingOption = 1 | 2 | 3 | 4;
export const MAX_GHOUL_RADIATION_HEALING_REMAINDER = 9;

export function isValidGhoulRadiationHealingRemainder(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value >= 0
    && value <= MAX_GHOUL_RADIATION_HEALING_REMAINDER;
}

export interface MutantGhoulRadiationRuleState {
  mutantGhoulRadiationRules: boolean;
  ghoulRadiationHealingOption: GhoulRadiationHealingOption;
}

/** A Ghoul's partial healing progress belongs to the active campaign settings.
 * Clear it when those settings change so an old threshold cannot award HP under
 * the new rules; leave HP and accumulated radiation untouched. */
export function applyGhoulRadiationRuleChange<T extends RadiationGainState>(
  current: T,
  race: string,
  previousRules: MutantGhoulRadiationRuleState,
  nextRules: MutantGhoulRadiationRuleState,
): T {
  const settingsChanged = previousRules.mutantGhoulRadiationRules !== nextRules.mutantGhoulRadiationRules
    || previousRules.ghoulRadiationHealingOption !== nextRules.ghoulRadiationHealingOption;
  if (race !== 'ghoul' || !settingsChanged) return current;
  return { ...current, ghoulRadiationHealingRemainder: undefined };
}

/** A Ghoul's partial healing progress is race-specific. Discard it when the
 * character stops being a Ghoul so it cannot be reused if they change back. */
export function applyGhoulRaceChange<T extends RadiationGainState>(
  current: T,
  previousRace: string,
  nextRace: string,
): T {
  if (previousRace !== 'ghoul' || nextRace === 'ghoul') return current;
  return { ...current, ghoulRadiationHealingRemainder: undefined };
}

export interface RadiationGainState {
  accumulatedRadiation?: number;
  currentHp: number;
  ghoulRadiationHealingRemainder?: number;
}

export interface RadiationGainResult {
  accumulatedRadiation: number;
  currentHp: number;
  ghoulRadiationHealingRemainder?: number;
}

export function normalizeGhoulRadiationHealingOption(value: unknown): GhoulRadiationHealingOption {
  return value === 2 || value === 3 || value === 4 ? value : 1;
}

export function ghoulRadiationHealingDivisor(
  race: string,
  rules: MutantGhoulRadiationRuleState,
): number | null {
  if (!rules.mutantGhoulRadiationRules || race !== 'ghoul') return null;
  switch (normalizeGhoulRadiationHealingOption(rules.ghoulRadiationHealingOption)) {
    case 2: return 10;
    case 3: return 3;
    case 4: return 1;
    default: return null;
  }
}

export function getGhoulRadiationHealingProgress(
  race: string,
  remainder: number | undefined,
  rules: MutantGhoulRadiationRuleState,
): { progress: number; threshold: number } | null {
  const threshold = ghoulRadiationHealingDivisor(race, rules);
  if (threshold === null) return null;
  return {
    progress: Math.max(0, Math.min(threshold - 1, Math.floor(remainder ?? 0))),
    threshold,
  };
}

export function isRadiationSicknessImmune(
  race: string,
  rules: MutantGhoulRadiationRuleState,
): boolean {
  return rules.mutantGhoulRadiationRules
    && (race === 'superMutant' || race === 'deathclaw' || race === 'ghoul');
}

export function isRadiationResistanceLocked(
  race: string,
  rules: MutantGhoulRadiationRuleState,
): boolean {
  if (!rules.mutantGhoulRadiationRules) return false;
  return race === 'superMutant'
    || race === 'deathclaw'
    || (race === 'ghoul' && normalizeGhoulRadiationHealingOption(rules.ghoulRadiationHealingOption) === 1);
}

/** Apply only newly added radiation to the meter and ghoul healing progress.
 * The accepted amount is capped by the meter before healing is awarded. */
export function applyRadiationGain(
  current: RadiationGainState,
  delta: number,
  maxHp: number,
  healingDivisor: number | null,
): RadiationGainResult {
  const previousRadiation = normalizeRadiation(current.accumulatedRadiation);
  const accumulatedRadiation = adjustRadiation(previousRadiation, delta);
  const newlyAccumulated = Math.max(0, accumulatedRadiation - previousRadiation);
  if (!healingDivisor || newlyAccumulated === 0) {
    return {
      ...current,
      accumulatedRadiation,
    };
  }
  const progress = Math.max(0, Math.floor(current.ghoulRadiationHealingRemainder ?? 0)) + newlyAccumulated;
  const healing = Math.floor(progress / healingDivisor);
  return {
    accumulatedRadiation,
    currentHp: Math.min(maxHp, Math.max(0, current.currentHp + healing)),
    ghoulRadiationHealingRemainder: progress % healingDivisor,
  };
}

/** Per-rank perk bonuses explicitly described as applying to all resistances. */
export const RAD_RESIST_PERK_BONUSES: Readonly<Record<string, number>> = Object.freeze({
  hide_of_scars: 15,
  tough_hide: 10,
  rad_resistance: 15,
});

export function perkRadiationResistanceBonus(
  perks: readonly { perkId: string; rank?: number }[] | undefined,
): number {
  return (perks ?? []).reduce((total, perk) => {
    const bonus = RAD_RESIST_PERK_BONUSES[perk.perkId] ?? 0;
    const rank = typeof perk.rank === 'number' ? Math.max(0, perk.rank) : 1;
    return total + bonus * rank;
  }, 0);
}

/** Per-rank passive Poison Resistance perk bonuses (Snakeater: +25%). */
export const POISON_RESIST_PERK_BONUSES: Readonly<Record<string, number>> = Object.freeze({
  snakeater: 25,
});

export function perkPoisonResistanceBonus(
  perks: readonly { perkId: string; rank?: number }[] | undefined,
): number {
  return (perks ?? []).reduce((total, perk) => {
    const bonus = POISON_RESIST_PERK_BONUSES[perk.perkId] ?? 0;
    const rank = typeof perk.rank === 'number' ? Math.max(0, perk.rank) : 1;
    return total + bonus * rank;
  }, 0);
}

export interface RadiationSicknessEffect {
  id: 'radiation-sickness';
  name: string;
  description: string;
  threshold: number;
}

export interface HardcoreRadiationRule {
  threshold: 0 | 150 | 300 | 500 | 750 | 1000;
  statMods: {
    strength?: number;
    endurance?: number;
    charisma?: number;
    agility?: number;
  };
  fatal: boolean;
}

export const HARDCORE_RADIATION_RULES: readonly HardcoreRadiationRule[] = [
  { threshold: 1000, statMods: { strength: -3, agility: -3, endurance: -3, charisma: -2 }, fatal: true },
  { threshold: 750, statMods: { strength: -3, agility: -3, endurance: -3, charisma: -2 }, fatal: false },
  { threshold: 500, statMods: { strength: -2, agility: -2, endurance: -1 }, fatal: false },
  { threshold: 300, statMods: { strength: -1, agility: -1 }, fatal: false },
  { threshold: 150, statMods: { strength: -1 }, fatal: false },
  { threshold: 0, statMods: {}, fatal: false },
];

export function normalizeRadiation(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(MAX_RADIATION, Math.round(value)))
    : 0;
}

export function radiationSicknessLabel(value: number, immune = false): string {
  if (immune) return 'Radiation-Immune';
  const radiation = normalizeRadiation(value);
  if (radiation >= 1000) return 'Acute Radiation Poisoning';
  if (radiation >= 800) return 'Critical Radiation Sickness';
  if (radiation >= 600) return 'Severe Radiation Sickness';
  if (radiation >= 400) return 'Advanced Radiation Sickness';
  if (radiation >= 100) return 'Radiation Sickness';
  if (radiation >= 50) return 'Early Radiation Sickness';
  return 'No Radiation Sickness';
}

/** Radiation sickness is derived from the meter, never stored or dismissed
 * independently, so imports and saves cannot contain a stale sickness stage. */
export function radiationSicknessEffect(value: number, immune = false): RadiationSicknessEffect | null {
  if (immune) return null;
  const radiation = normalizeRadiation(value);
  const threshold = radiation >= 1000 ? 1000
    : radiation >= 800 ? 800
      : radiation >= 600 ? 600
        : radiation >= 400 ? 400
          : radiation >= 100 ? 100
            : radiation >= 50 ? 50
            : null;
  if (threshold === null) return null;
  return {
    id: 'radiation-sickness',
    name: radiationSicknessLabel(radiation),
    threshold,
    description: `Automatically active at ${radiation} radiation. Lower radiation below ${threshold} to downgrade or clear this effect.`,
  };
}

/** Optional Hardcore house rules, kept separate from PnP 2.0 stages. */
export function hardcoreRadiationRule(value: number): HardcoreRadiationRule {
  const radiation = normalizeRadiation(value);
  return HARDCORE_RADIATION_RULES.find(rule => radiation >= rule.threshold)
    ?? HARDCORE_RADIATION_RULES[HARDCORE_RADIATION_RULES.length - 1];
}

export function formatHardcoreRadiationPenalties(value: number): string {
  const labels: Record<keyof HardcoreRadiationRule['statMods'], string> = {
    strength: 'STR', endurance: 'END', charisma: 'CHA', agility: 'AGI',
  };
  return Object.entries(hardcoreRadiationRule(value).statMods)
    .map(([key, modifier]) => `${labels[key as keyof typeof labels]} ${modifier}`)
    .join(' · ');
}

export function resolveRadiationAddition(amount: number, resistance: number): number {
  const incoming = Math.max(0, Math.round(amount));
  const effectiveResistance = Math.max(0, Math.min(100, resistance));
  return Math.round(incoming * (1 - effectiveResistance / 100));
}

export function adjustRadiation(current: number, delta: number): number {
  return normalizeRadiation(normalizeRadiation(current) + Math.round(delta));
}