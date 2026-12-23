import type { Character } from '@/context/types';

export const MAX_CHARACTER_CAPS = Number.MAX_SAFE_INTEGER;

export function isValidCharacterCaps(value: unknown): value is number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value >= 0
    && value <= MAX_CHARACTER_CAPS;
}

/** Applies an integer balance change; negative changes can never overdraw a character. */
export function changeCharacterCaps(character: Character, change: number): Character | null {
  const current = character.caps ?? 0;
  if (!isValidCharacterCaps(current) || !Number.isSafeInteger(change)) return null;
  const next = current + change;
  if (!isValidCharacterCaps(next)) return null;
  return { ...character, caps: next };
}

/** Returns null when the award or resulting balance is invalid. */
export function awardCharacterCaps(character: Character, amount: number): Character | null {
  return Number.isSafeInteger(amount) && amount > 0
    ? changeCharacterCaps(character, amount)
    : null;
}

export function splitCapsEvenly(amount: number, recipientCount: number): number[] | null {
  if (!Number.isSafeInteger(amount) || amount < 0
    || !Number.isInteger(recipientCount) || recipientCount < 1) return null;
  const each = Math.floor(amount / recipientCount);
  const remainder = amount % recipientCount;
  return Array.from({ length: recipientCount }, (_, index) => each + (index < remainder ? 1 : 0));
}
