import type { Character } from '@/context/types';

export const MAX_CHARACTER_CAPS = Number.MAX_SAFE_INTEGER;

export type CapsWalletMode = 'character' | 'party' | 'split';

export interface CapsWalletChange {
  characterId: string;
  previousBalance: number;
  requestedChange: number;
  appliedChange: number;
  balance: number;
}

export interface CapsWalletAdjustment {
  characters: Character[];
  changes: CapsWalletChange[];
}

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

export function normalizeCapsAmountInput(value: string): string {
  const allowed = value.replace(/[^\d+-]/g, '');
  const sign = allowed.startsWith('-') || allowed.startsWith('+') ? allowed[0] : '';
  const digits = allowed.slice(sign ? 1 : 0).replace(/[+-]/g, '').slice(0, 16);
  return `${sign}${digits}`;
}

export function parseSignedCapsAmount(value: string): number | null {
  if (!/^[+-]?\d+$/.test(value)) return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) ? amount : null;
}

/** Applies a signed Caps wallet amount; negative changes clamp each balance at zero. */
export function applyCapsWalletAdjustment(
  characters: Character[],
  mode: CapsWalletMode,
  amount: number,
  selectedCharacterId?: string,
): CapsWalletAdjustment | null {
  if (!Number.isSafeInteger(amount) || amount === 0) return null;

  const party = characters.filter(character =>
    character.type === 'pc' && !character.inStorage && !character.vehicle);
  let recipients: Character[];
  let requestedChanges: number[];

  if (mode === 'character') {
    const selected = party.find(character => character.id === selectedCharacterId);
    if (!selected) return null;
    recipients = [selected];
    requestedChanges = [amount];
  } else {
    if (!party.length) return null;
    recipients = party;
    if (mode === 'party') {
      requestedChanges = party.map(() => amount);
    } else {
      const shares = splitCapsEvenly(Math.abs(amount), party.length);
      if (!shares) return null;
      const sign = amount < 0 ? -1 : 1;
      requestedChanges = shares.map(share => share * sign);
    }
  }

  const changes: CapsWalletChange[] = [];
  const updatedById = new Map<string, Character>();
  let invalidResult = false;
  recipients.forEach((character, index) => {
    const previousBalance = character.caps ?? 0;
    if (!isValidCharacterCaps(previousBalance)) {
      invalidResult = true;
      return;
    }
    const requestedChange = requestedChanges[index];
    const balance = requestedChange < 0
      ? Math.max(0, previousBalance + requestedChange)
      : previousBalance + requestedChange;
    if (!isValidCharacterCaps(balance)) {
      invalidResult = true;
      return;
    }
    const appliedChange = balance - previousBalance;
    if (appliedChange === 0) return;
    updatedById.set(character.id, { ...character, caps: balance });
    changes.push({
      characterId: character.id,
      previousBalance,
      requestedChange,
      appliedChange,
      balance,
    });
  });

  if (invalidResult) return null;

  return {
    characters: characters.map(character => updatedById.get(character.id) ?? character),
    changes,
  };
}
