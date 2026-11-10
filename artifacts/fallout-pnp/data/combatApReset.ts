export interface APResetInitiativeReference {
  characterId?: string | null;
}

export interface APResetTokenReference {
  characterId?: string | null;
}

export interface APResetCharacterReference {
  id: string;
  inStorage?: boolean;
  vehicle?: unknown;
  combatDevice?: unknown;
}

/**
 * Select active characters participating in the current visualizer scene.
 * Initiative-only occupants are included, while vehicle tokens, devices, and
 * characters stored away from the scene are not treated as character targets.
 */
export function getVisualizerAPResetCharacterIds(
  initiativeEntries: readonly APResetInitiativeReference[],
  tokens: readonly APResetTokenReference[],
  characters: readonly APResetCharacterReference[],
): string[] {
  const participantIds = new Set<string>();
  for (const entry of initiativeEntries) {
    if (entry.characterId) participantIds.add(entry.characterId);
  }
  for (const token of tokens) {
    if (token.characterId) participantIds.add(token.characterId);
  }

  return characters
    .filter(character =>
      participantIds.has(character.id)
      && !character.inStorage
      && !character.vehicle
      && !character.combatDevice)
    .map(character => character.id);
}
