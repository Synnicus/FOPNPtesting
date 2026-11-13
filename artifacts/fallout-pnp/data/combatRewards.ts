export interface CombatRewardCharacter {
  id: string;
  currentHp: number;
  currentAP: number;
  traits?: readonly string[];
}

export interface CombatRewardInitiativeEntry {
  characterId?: string;
  currentAP: number;
}

/**
 * Award Rabid's AP only when an attack takes a living target to zero HP.
 * Returns null when this damage event does not qualify.
 */
export function applyRabidKillAPReward<
  TCharacter extends CombatRewardCharacter,
  TEntry extends CombatRewardInitiativeEntry,
>(
  characters: readonly TCharacter[],
  initiativeEntries: readonly TEntry[],
  targetCharacterId: string,
  targetHpBeforeDamage: number,
  attackerCharacterId: string | undefined,
  getMaximumAP: (attacker: TCharacter) => number,
): { characters: TCharacter[]; initiativeEntries: TEntry[] } | null {
  if (targetHpBeforeDamage <= 0) return null;
  const target = characters.find(character => character.id === targetCharacterId);
  const attacker = attackerCharacterId
    ? characters.find(character => character.id === attackerCharacterId)
    : undefined;
  if (target?.currentHp !== 0 || !attacker?.traits?.includes('rabid')) return null;

  const nextAP = Math.min(getMaximumAP(attacker), attacker.currentAP + 5);
  return {
    characters: characters.map(character => character.id === attacker.id
      ? { ...character, currentAP: nextAP }
      : character),
    initiativeEntries: initiativeEntries.map(entry => entry.characterId === attacker.id
      ? { ...entry, currentAP: nextAP }
      : entry),
  };
}
