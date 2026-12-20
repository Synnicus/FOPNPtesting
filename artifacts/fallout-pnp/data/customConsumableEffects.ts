import {
  SKILL_LABELS,
  type ActiveEffect,
  type ConsumableAddictionConfig,
  type ConsumableDuration,
  type ConsumableMechanics,
  type ConsumableModTarget,
  type ConsumableStage,
  type ConsumableStatModifier,
  type CustomConsumable,
  type SPECIALStats,
} from '../context/types.ts';
import { resolveChemAddictionCheck } from './chems.ts';

// Programmatic effects for campaign consumables. They resolve into the same ActiveEffect,
// addiction and condition records that built-in chems use (see data/chems.ts and data/effects.ts).

export const SPECIAL_TARGETS = ['strength', 'perception', 'endurance', 'charisma', 'intelligence', 'agility', 'luck'] as const;
export const DERIVED_TARGETS = ['ac', 'ap', 'sequence', 'dr', 'dt', 'radResist', 'poisonResist', 'healingRate', 'carryWeight'] as const;
const SPECIAL_SET = new Set<string>(SPECIAL_TARGETS);
const DERIVED_SET = new Set<string>(DERIVED_TARGETS);
const DERIVED_LABELS: Record<string, string> = {
  ac: 'Armor Class', ap: 'Action Points', sequence: 'Sequence', dr: 'Damage Resistance %', dt: 'Damage Threshold',
  radResist: 'Radiation Resistance %', poisonResist: 'Poison Resistance %', healingRate: 'Healing Rate', carryWeight: 'Carry Weight',
};
export const DURATION_UNITS = ['rounds', 'minutes', 'hours'] as const;

export function isConsumableModTarget(value: unknown): value is ConsumableModTarget {
  if (typeof value !== 'string') return false;
  if (SPECIAL_SET.has(value) || DERIVED_SET.has(value)) return true;
  return value.startsWith('skill:') && value.slice(6) in SKILL_LABELS;
}

export function consumableTargetLabel(target: ConsumableModTarget): string {
  if (SPECIAL_SET.has(target)) return target.charAt(0).toUpperCase() + target.slice(1);
  if (target.startsWith('skill:')) return SKILL_LABELS[target.slice(6) as keyof typeof SKILL_LABELS] ?? target.slice(6);
  return DERIVED_LABELS[target] ?? target;
}

export function allConsumableTargets(): ConsumableModTarget[] {
  return [
    ...SPECIAL_TARGETS,
    ...DERIVED_TARGETS,
    ...Object.keys(SKILL_LABELS).map(skill => `skill:${skill}` as ConsumableModTarget),
  ];
}

// ── validation ──────────────────────────────────────────────────────────────

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

function isModifier(value: unknown): value is ConsumableStatModifier {
  return isRecord(value) && isConsumableModTarget(value.target) && finite(value.value, -999, 999);
}
function isDuration(value: unknown): value is ConsumableDuration {
  return isRecord(value) && finite(value.amount, 0, 100_000) && Number.isInteger(value.amount)
    && typeof value.unit === 'string' && (DURATION_UNITS as readonly string[]).includes(value.unit);
}
function isStage(value: unknown): value is ConsumableStage {
  return isRecord(value) && isDuration(value.duration)
    && (value.label === undefined || (typeof value.label === 'string' && value.label.length <= 60))
    && Array.isArray(value.modifiers) && value.modifiers.length <= 24 && value.modifiers.every(isModifier);
}
function isAddiction(value: unknown): value is ConsumableAddictionConfig {
  return isRecord(value) && typeof value.addictive === 'boolean' && finite(value.chance, 0, 100)
    && isDuration(value.recovery)
    && Array.isArray(value.withdrawal) && value.withdrawal.length <= 24 && value.withdrawal.every(isModifier);
}

export function isConsumableMechanics(value: unknown): value is ConsumableMechanics {
  if (!isRecord(value)) return false;
  const instant = value.instant;
  if (instant !== undefined) {
    if (!isRecord(instant)) return false;
    if (instant.hpFlat !== undefined && !finite(instant.hpFlat, -9999, 9999)) return false;
    if (instant.radiation !== undefined && !finite(instant.radiation, -9999, 9999)) return false;
    if (instant.poison !== undefined && !finite(instant.poison, -9999, 9999)) return false;
    if (instant.ap !== undefined && !finite(instant.ap, -99, 99)) return false;
    if (instant.hpDice !== undefined) {
      const dice = instant.hpDice;
      if (!isRecord(dice) || !finite(dice.count, 1, 20) || !finite(dice.sides, 2, 100)
        || !Number.isInteger(dice.count) || !Number.isInteger(dice.sides)
        || (dice.bonus !== undefined && !finite(dice.bonus, -999, 999))) return false;
    }
  }
  return (value.peak === undefined || isStage(value.peak))
    && (value.crash === undefined || isStage(value.crash))
    && (value.drunk === undefined || typeof value.drunk === 'boolean')
    && (value.addiction === undefined || isAddiction(value.addiction));
}

// ── describing ──────────────────────────────────────────────────────────────

const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value)}`;
export const formatDuration = (duration: ConsumableDuration) =>
  `${duration.amount} ${duration.amount === 1 ? duration.unit.replace(/s$/, '') : duration.unit}`;
export const formatModifier = (mod: ConsumableStatModifier) => `${signed(mod.value)} ${consumableTargetLabel(mod.target)}`;
export function formatDice(dice: { count: number; sides: number; bonus?: number }): string {
  return `${dice.count}d${dice.sides}${dice.bonus ? signed(dice.bonus) : ''}`;
}

/** Plain-English summary of what using the item does. */
export function describeConsumableMechanics(mechanics: ConsumableMechanics | undefined): string[] {
  if (!mechanics) return [];
  const lines: string[] = [];
  const instant = mechanics.instant;
  if (instant) {
    const hp: string[] = [];
    if (instant.hpDice) hp.push(formatDice(instant.hpDice));
    if (instant.hpFlat) hp.push(String(instant.hpFlat));
    if (hp.length) {
      const harmful = !instant.hpDice && (instant.hpFlat ?? 0) < 0;
      lines.push(`${harmful ? 'Deals' : 'Heals'} ${hp.join(' + ').replace('+ -', '− ')} HP.`.replace('Deals -', 'Deals '));
    }
    if (instant.radiation) lines.push(`${instant.radiation < 0 ? 'Removes' : 'Adds'} ${Math.abs(instant.radiation)} RAD.`);
    if (instant.poison) lines.push(`${instant.poison < 0 ? 'Cures' : 'Inflicts'} ${Math.abs(instant.poison)} poison.`);
    if (instant.ap) lines.push(`${signed(instant.ap)} AP immediately.`);
  }
  const stageLine = (name: string, stage: ConsumableStage | undefined) => {
    if (!stage || !stage.modifiers.length) return;
    lines.push(`${stage.label?.trim() || name} (${formatDuration(stage.duration)}): ${stage.modifiers.map(formatModifier).join(', ')}.`);
  };
  stageLine('Stage 1', mechanics.peak);
  stageLine('Stage 2', mechanics.crash);
  if (mechanics.drunk) lines.push('Makes the user Drunk.');
  const addiction = mechanics.addiction;
  if (addiction?.addictive) {
    const withdrawal = addiction.withdrawal.length ? ` Withdrawal: ${addiction.withdrawal.map(formatModifier).join(', ')}.` : '';
    lines.push(`${addiction.chance}% chance of addiction; recovery takes ${formatDuration(addiction.recovery)}.${withdrawal}`);
  }
  return lines;
}

// ── starter templates ───────────────────────────────────────────────────────

export interface ConsumableTemplate {
  id: string;
  label: string;
  category: CustomConsumable['category'];
  mechanics: ConsumableMechanics;
}

const none: ConsumableAddictionConfig = { addictive: false, chance: 0, recovery: { amount: 0, unit: 'hours' }, withdrawal: [] };

export const CONSUMABLE_TEMPLATES: readonly ConsumableTemplate[] = [
  {
    id: 'healing', label: 'Healing Item', category: 'medical',
    mechanics: { instant: { hpDice: { count: 1, sides: 10, bonus: 5 } }, addiction: none },
  },
  {
    id: 'booster', label: 'Combat Booster Chem', category: 'chem',
    mechanics: {
      peak: { label: 'Peak', duration: { amount: 10, unit: 'rounds' }, modifiers: [{ target: 'strength', value: 2 }, { target: 'ap', value: 2 }] },
      crash: { label: 'Crash', duration: { amount: 1, unit: 'hours' }, modifiers: [{ target: 'strength', value: -1 }, { target: 'agility', value: -1 }] },
      addiction: { addictive: true, chance: 20, recovery: { amount: 24, unit: 'hours' }, withdrawal: [{ target: 'strength', value: -1 }] },
    },
  },
  {
    id: 'alcohol', label: 'Alcoholic Drink', category: 'drink',
    mechanics: {
      drunk: true,
      peak: { label: 'Buzzed', duration: { amount: 1, unit: 'hours' }, modifiers: [{ target: 'charisma', value: 1 }, { target: 'perception', value: -1 }, { target: 'agility', value: -1 }] },
      crash: { label: 'Hangover', duration: { amount: 4, unit: 'hours' }, modifiers: [{ target: 'perception', value: -1 }, { target: 'endurance', value: -1 }] },
      addiction: { addictive: true, chance: 5, recovery: { amount: 24, unit: 'hours' }, withdrawal: [{ target: 'perception', value: -1 }] },
    },
  },
  {
    id: 'cure', label: 'Rad / Poison Cure', category: 'medical',
    mechanics: { instant: { radiation: -50, poison: -1 }, addiction: none },
  },
  {
    id: 'narcotic', label: 'Highly Addictive Narcotic', category: 'chem',
    mechanics: {
      instant: { hpFlat: 10 },
      peak: { label: 'High', duration: { amount: 1, unit: 'hours' }, modifiers: [{ target: 'endurance', value: 2 }, { target: 'dr', value: 10 }] },
      crash: { label: 'Comedown', duration: { amount: 2, unit: 'hours' }, modifiers: [{ target: 'endurance', value: -2 }, { target: 'ap', value: -1 }] },
      addiction: { addictive: true, chance: 80, recovery: { amount: 72, unit: 'hours' }, withdrawal: [{ target: 'strength', value: -2 }, { target: 'agility', value: -2 }, { target: 'ap', value: -2 }] },
    },
  },
];

// ── resolving a use ─────────────────────────────────────────────────────────

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function applyModifiers(effect: Partial<ActiveEffect>, modifiers: readonly ConsumableStatModifier[]) {
  const statMods: Partial<SPECIALStats> = { ...(effect.statMods ?? {}) };
  for (const { target, value } of modifiers) {
    if (SPECIAL_SET.has(target)) {
      const key = target as keyof SPECIALStats;
      statMods[key] = (statMods[key] ?? 0) + value;
    } else if (target.startsWith('skill:')) {
      const skill = target.slice(6);
      effect.skillMods = { ...(effect.skillMods ?? {}), [skill]: (effect.skillMods?.[skill] ?? 0) + value };
    } else {
      const field = ({
        ac: 'acMod', ap: 'apMod', sequence: 'sequenceMod', dr: 'drMod', dt: 'dtMod', radResist: 'radResistMod',
        poisonResist: 'poisonResistMod', healingRate: 'healingRateMod', carryWeight: 'carryWeightMod',
      } as const)[target as typeof DERIVED_TARGETS[number]];
      effect[field] = (effect[field] ?? 0) + value;
    }
  }
  if (Object.keys(statMods).length) effect.statMods = statMods;
}

function stageFields(stage: ConsumableStage, fallbackLabel: string): Partial<ActiveEffect> & { stageLabel: string } {
  const fields: Partial<ActiveEffect> & { stageLabel: string } = {
    stageLabel: stage.label?.trim() || fallbackLabel,
    notes: [`Duration: ${formatDuration(stage.duration)}`],
  };
  applyModifiers(fields, stage.modifiers);
  return fields;
}

export interface ConsumableAddictionOutcome {
  alreadyDependent: boolean;
  roll: number | null;
  chance: number;
  addicted: boolean;
  immune: boolean;
  notes: string[];
}

export interface ConsumableUsePlan {
  /** Timed-stage effect to add to the character, or null for purely instant items. */
  effect: ActiveEffect | null;
  hp: number;
  hpRoll: string | null;
  ap: number;
  radiation: number;
  poison: number;
  conditionId?: 'drunk';
  addictionCheck: ConsumableAddictionOutcome | null;
  addiction?: { chemId: string; chemName: string; withdrawalMods?: Partial<SPECIALStats> };
  /** Withdrawal penalties the engine cannot apply automatically (non-SPECIAL targets). */
  manualWithdrawal: string[];
  /** Short pieces for combat log text and floating text. */
  summary: string[];
  logLines: string[];
}

export interface ConsumableUser {
  traits?: readonly string[];
  perks?: readonly { perkId: string }[];
  addictions?: readonly { chemId: string }[];
}

/** Resolve one use of a custom consumable: rolls dice and the d100 addiction check. */
export function resolveCustomConsumableUse(
  item: CustomConsumable,
  user: ConsumableUser = {},
  rng: () => number = Math.random,
  now: number = Date.now(),
): ConsumableUsePlan {
  const mechanics = item.mechanics ?? {};
  const roll = (sides: number) => Math.floor(rng() * sides) + 1;
  const plan: ConsumableUsePlan = {
    effect: null, hp: 0, hpRoll: null, ap: 0, radiation: 0, poison: 0, addictionCheck: null,
    manualWithdrawal: [], summary: [], logLines: [],
  };

  const instant = mechanics.instant;
  if (instant) {
    let hp = instant.hpFlat ?? 0;
    if (instant.hpDice) {
      const dice = Array.from({ length: instant.hpDice.count }, () => roll(instant.hpDice!.sides));
      const total = dice.reduce((sum, value) => sum + value, 0) + (instant.hpDice.bonus ?? 0);
      plan.hpRoll = `${formatDice(instant.hpDice)} → [${dice.join(', ')}]${instant.hpDice.bonus ? signed(instant.hpDice.bonus) : ''} = ${total}`;
      hp += total;
    }
    plan.hp = hp;
    plan.ap = instant.ap ?? 0;
    plan.radiation = instant.radiation ?? 0;
    plan.poison = instant.poison ?? 0;
    if (hp > 0) plan.summary.push(`+${hp} HP`);
    if (hp < 0) plan.summary.push(`${hp} HP`);
    if (plan.ap) plan.summary.push(`${signed(plan.ap)} AP`);
    if (plan.radiation) plan.summary.push(`${signed(plan.radiation)} RAD`);
    if (plan.poison) plan.summary.push(plan.poison < 0 ? `cures ${-plan.poison} poison` : `${plan.poison} poison`);
    if (plan.hpRoll) plan.logLines.push(`${item.name} healing roll: ${plan.hpRoll}.`);
    if (plan.poison) plan.logLines.push(`${item.name} ${plan.poison < 0 ? 'cures' : 'inflicts'} ${Math.abs(plan.poison)} poison.`);
  }

  const first = mechanics.peak ?? mechanics.crash;
  if (first) {
    const second = mechanics.peak ? mechanics.crash : undefined;
    const fields = stageFields(first, mechanics.peak ? 'Stage 1' : 'Stage 2');
    const { stageLabel, ...rest } = fields;
    const next = second ? stageFields(second, 'Stage 2') : undefined;
    plan.effect = {
      id: `${item.id}-${now}-${Math.floor(rng() * 1e6)}`,
      kind: 'chem',
      chemId: item.id,
      name: second || first.label?.trim() ? `${item.name} (${stageLabel})` : item.name,
      stage: 0,
      stageLabel,
      description: item.description || undefined,
      ...rest,
      ...(next ? { nextStage: next } : {}),
      notes: [...(rest.notes ?? []), ...(item.effectText.trim() ? item.effectText.split(/\r?\n/).map(n => n.trim()).filter(Boolean) : [])],
      isActive: true,
    };
    for (const mod of first.modifiers) plan.summary.push(formatModifier(mod));
  } else if (item.effectText.trim() && !instant) {
    plan.logLines.push(`${item.name}: ${item.effectText.trim().slice(0, 200)}`);
  }

  if (mechanics.drunk) { plan.conditionId = 'drunk'; plan.summary.push('Drunk'); }

  const addiction = mechanics.addiction;
  if (addiction?.addictive && addiction.chance > 0) {
    const alreadyDependent = (user.addictions ?? []).some(entry => entry.chemId === item.id);
    if (alreadyDependent) {
      plan.addictionCheck = { alreadyDependent: true, roll: null, chance: addiction.chance, addicted: false, immune: false, notes: [] };
    } else {
      const check = resolveChemAddictionCheck(
        { id: item.id, name: item.name, addictionChance: `${addiction.chance}%` },
        user.traits ?? [], user.perks ?? [], roll(100),
      );
      plan.addictionCheck = {
        alreadyDependent: false, roll: check.roll, chance: check.adjustedChance,
        addicted: check.addicted, immune: check.immune, notes: check.notes,
      };
      if (check.addicted) {
        const withdrawalMods: Partial<SPECIALStats> = {};
        for (const mod of addiction.withdrawal) {
          if (SPECIAL_SET.has(mod.target)) {
            const key = mod.target as keyof SPECIALStats;
            withdrawalMods[key] = (withdrawalMods[key] ?? 0) + mod.value;
          } else plan.manualWithdrawal.push(formatModifier(mod));
        }
        plan.addiction = {
          chemId: item.id, chemName: item.name,
          ...(Object.keys(withdrawalMods).length ? { withdrawalMods } : {}),
        };
      }
      const result = check.roll === null
        ? check.immune ? 'immune to addiction' : 'not addictive'
        : `d100 ${check.roll} vs. ${check.adjustedChance}% — ${check.addicted ? 'dependency developed' : 'no dependency'}`;
      plan.logLines.push(`${item.name} addiction check: ${result}${check.notes.length ? ` (${check.notes.join('; ')})` : ''}.`);
      if (check.addicted) {
        plan.logLines.push(`Recovery takes ${formatDuration(addiction.recovery)} once abstaining.`
          + (plan.manualWithdrawal.length ? ` Track manually in withdrawal: ${plan.manualWithdrawal.join(', ')}.` : ''));
      }
    }
  }
  return plan;
}

/** Advances a custom multi-stage effect (peak → crash). Returns null once finished. */
export function progressCustomEffect(effect: ActiveEffect): ActiveEffect | null {
  const next = effect.nextStage;
  if (!next) return null;
  const { stageLabel, ...fields } = next;
  const base = effect.name.replace(/\s*\([^)]*\)\s*$/, '');
  return {
    id: effect.id,
    kind: 'chem',
    chemId: effect.chemId,
    name: `${base} (${stageLabel})`,
    stage: (effect.stage ?? 0) + 1,
    stageLabel,
    description: effect.description,
    ...fields,
    isActive: true,
  };
}

/** True when any automated effect is configured. */
export function hasConsumableMechanics(mechanics: ConsumableMechanics | undefined): boolean {
  if (!mechanics) return false;
  const instant = mechanics.instant;
  return !!(instant && (instant.hpFlat || instant.hpDice || instant.radiation || instant.poison || instant.ap))
    || !!mechanics.peak?.modifiers.length || !!mechanics.crash?.modifiers.length || !!mechanics.drunk
    || !!mechanics.addiction?.addictive;
}
