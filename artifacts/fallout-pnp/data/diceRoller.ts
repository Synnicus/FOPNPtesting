export const DICE_PRESETS = [
  { label: 'd100', formula: '1d100' },
  { label: 'd20', formula: '1d20' },
  { label: 'd10', formula: '1d10' },
  { label: 'd6', formula: '1d6' },
] as const;

export const MAX_CUSTOM_DICE_COUNT = 20;
export const MAX_CUSTOM_DIE_SIDES = 1000;
export const MAX_CUSTOM_DICE_MODIFIER = 10_000;

export interface ParsedDiceFormula {
  diceCount: number;
  sides: number;
  modifier: number;
  notation: string;
}

export interface DiceRollOutcome extends ParsedDiceFormula {
  rolls: number[];
  total: number;
}

export type DiceRollVisibility = 'public' | 'secret';

const FORMULA_PATTERN = /^(\d{1,2})\s*d\s*(\d{1,4})(?:\s*([+-])\s*(\d{1,5}))?$/i;

export function parseDiceFormula(formula: string): ParsedDiceFormula | null {
  if (typeof formula !== 'string' || formula.length > 32) return null;
  const match = FORMULA_PATTERN.exec(formula.trim());
  if (!match) return null;
  const diceCount = Number(match[1]);
  const sides = Number(match[2]);
  const magnitude = Number(match[4] ?? 0);
  if (diceCount < 1 || diceCount > MAX_CUSTOM_DICE_COUNT
    || sides < 2 || sides > MAX_CUSTOM_DIE_SIDES
    || magnitude > MAX_CUSTOM_DICE_MODIFIER) return null;
  const modifier = match[3] === '-' ? -magnitude : magnitude;
  return {
    diceCount,
    sides,
    modifier,
    notation: `${diceCount}d${sides}${modifier > 0 ? `+${modifier}` : modifier < 0 ? modifier : ''}`,
  };
}

export function rollDiceFormula(formula: string, random: () => number = Math.random): DiceRollOutcome {
  const parsed = parseDiceFormula(formula);
  if (!parsed) throw new Error('Enter a valid formula, such as 2d6+3 (maximum 20 dice).');
  const rolls = Array.from({ length: parsed.diceCount }, () => {
    const sample = random();
    const safeSample = Number.isFinite(sample)
      ? Math.min(Math.max(sample, 0), 1 - Number.EPSILON)
      : 0;
    return Math.floor(safeSample * parsed.sides) + 1;
  });
  return { ...parsed, rolls, total: rolls.reduce((sum, value) => sum + value, parsed.modifier) };
}

export function formatDiceRollResult(result: DiceRollOutcome): string {
  const modifier = result.modifier > 0 ? ` + ${result.modifier}` : result.modifier < 0 ? ` − ${Math.abs(result.modifier)}` : '';
  return `${result.notation} [${result.rolls.join(', ')}]${modifier} = ${result.total}`;
}

export function formatDiceRollLogEntry(rollerName: string, result: DiceRollOutcome): string {
  const name = rollerName.trim().replace(/\s+/g, ' ').slice(0, 36) || 'Player';
  return `${name} rolled ${formatDiceRollResult(result)}`;
}

export interface PublicDiceRollRequest {
  id: string;
  formula: string;
}

export function isPublicDiceRollRequest(value: unknown): value is PublicDiceRollRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const request = value as Partial<PublicDiceRollRequest>;
  return Object.keys(value).every(key => key === 'id' || key === 'formula')
    && typeof request.id === 'string' && request.id.length > 0 && request.id.length <= 128
    && typeof request.formula === 'string' && !!parseDiceFormula(request.formula);
}

export async function deliverDiceRoll(
  formula: string,
  visibility: DiceRollVisibility,
  handlers: {
    publishPublic: (normalizedFormula: string) => Promise<string>;
    storeSecret: (outcome: DiceRollOutcome) => string;
  },
): Promise<string> {
  const parsed = parseDiceFormula(formula);
  if (!parsed) throw new Error('Enter a valid formula, such as 2d6+3 (maximum 20 dice).');
  if (visibility === 'secret') {
    return handlers.storeSecret(rollDiceFormula(parsed.notation));
  }
  return handlers.publishPublic(parsed.notation);
}
