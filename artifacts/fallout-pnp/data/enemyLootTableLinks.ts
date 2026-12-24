import type { BestiaryTemplate } from '../context/types.ts';

export const DEFAULT_ENEMY_LOOT_TABLE_IDS = {
  raiders: 'loot-raiders',
  superMutants: 'loot-super-mutants',
  ghouls: 'loot-ghouls',
} as const;

/** Match manual variants to the campaign's three standard enemy loot profiles. */
export function defaultEnemyLootTableId(name: string): string | undefined {
  const normalized = name.toLocaleLowerCase().replace(/[‐‑‒–—]/g, '-');
  if (/\b(raider|bandit|fiend|viper|jackal)\b/.test(normalized)) return DEFAULT_ENEMY_LOOT_TABLE_IDS.raiders;
  if (/\b(super[\s-]*mutant|nightkin|brute|master|overlord|behemoth)\b/.test(normalized)) {
    return DEFAULT_ENEMY_LOOT_TABLE_IDS.superMutants;
  }
  if (/\b(ghoul|glowing one|reaver)\b/.test(normalized)) return DEFAULT_ENEMY_LOOT_TABLE_IDS.ghouls;
  return undefined;
}

export function linkBuiltInTemplatesToLootTables<T extends Pick<BestiaryTemplate, 'id' | 'name'>>(
  templates: readonly T[],
  lootTableId: string,
): string[] {
  return templates
    .filter(template => defaultEnemyLootTableId(template.name) === lootTableId)
    .map(template => template.id);
}
