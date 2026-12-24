import type {
  CampaignCurrency,
  CampaignLootDrop,
  CampaignLootItemType,
  CampaignTable,
  CampaignTableEntry,
  Character,
  Armor,
  BestiaryTemplate,
  CustomConsumable,
  Weapon,
} from '@/context/types';
import type { AmmoType } from './ammo.ts';
import type { AlcoholConsumable, Chem } from './chems.ts';
import type { ToolProfile } from './tools.ts';
import { resolveEquippedAmmoTypeId } from './ammo.ts';
import { rollLootTable } from './campaignTools.ts';
import { defaultEnemyLootTableId, linkBuiltInTemplatesToLootTables } from './enemyLootTableLinks.ts';

export interface CampaignLootCatalog {
  weapons: readonly Weapon[];
  armor: readonly Armor[];
  ammo: readonly AmmoType[];
  consumables: readonly (Chem | AlcoholConsumable | CustomConsumable)[];
  tools: readonly ToolProfile[];
  currencies: readonly CampaignCurrency[];
}

export const BUILT_IN_ENEMY_LOOT_TABLE_IDS = {
  raiders: 'loot-raiders',
  superMutants: 'loot-super-mutants',
  ghouls: 'loot-ghouls',
} as const;

export { defaultEnemyLootTableId };

function catalogEntry(
  type: CampaignLootItemType,
  itemId: string,
  name: string,
  weight: number,
  quantityMin = 1,
  quantityMax = 1,
): CampaignTableEntry {
  return {
    id: `${type}-${itemId}`,
    name,
    description: '',
    weight,
    quantityMin,
    quantityMax,
    itemType: type,
    itemId,
  };
}

function addCatalogEntry(
  entries: CampaignTableEntry[],
  catalog: CampaignLootCatalog,
  type: Exclude<CampaignLootItemType, 'caps'>,
  itemId: string,
  weight: number,
  quantityMin = 1,
  quantityMax = 1,
): void {
  const item = findCatalogItem(catalog, type, itemId);
  if (!item) return;
  entries.push(catalogEntry(type, itemId, item.name, weight, quantityMin, quantityMax));
}

export function createDefaultEnemyLootTables(
  catalog: CampaignLootCatalog,
  bestiaryTemplates: readonly BestiaryTemplate[] = [],
): CampaignTable[] {
  const raiders: CampaignTableEntry[] = [];
  addCatalogEntry(raiders, catalog, 'weapon', '10mm_pistol', 4);
  addCatalogEntry(raiders, catalog, 'weapon', 'pipe_pistol', 3);
  addCatalogEntry(raiders, catalog, 'armor', 'leather_armor', 4);
  addCatalogEntry(raiders, catalog, 'armor', 'leather_jacket', 3);
  for (const [id, weight] of [['stimpak', 4], ['jet', 3], ['buffout', 2], ['psycho', 2]] as const) {
    addCatalogEntry(raiders, catalog, 'consumable', id, weight);
  }
  addCatalogEntry(raiders, catalog, 'tool', 'lockpick', 2);
  addCatalogEntry(raiders, catalog, 'tool', 'doctors_bag', 1);
  addCatalogEntry(raiders, catalog, 'currency', 'ncr-dollar', 1, 1, 5);
  addCatalogEntry(raiders, catalog, 'currency', 'pre-war-money', 1, 1, 3);

  const mutants: CampaignTableEntry[] = [];
  const bigGuns = catalog.weapons.filter(weapon => weapon.category === 'bigGuns').slice(0, 3);
  bigGuns.forEach((weapon, index) => addCatalogEntry(mutants, catalog, 'weapon', weapon.id, 3 - index));
  const heavyArmor = catalog.armor.filter(item => item.slot === 'body').slice(-2);
  heavyArmor.forEach((item, index) => addCatalogEntry(mutants, catalog, 'armor', item.id, 3 - index));
  for (const [id, weight] of [['stimpak', 3], ['superStimpak', 1], ['psycho', 1]] as const) {
    addCatalogEntry(mutants, catalog, 'consumable', id, weight);
  }
  addCatalogEntry(mutants, catalog, 'tool', 'medical_kit', 1);
  addCatalogEntry(mutants, catalog, 'currency', 'ncr-dollar', 1, 1, 4);

  const ghouls: CampaignTableEntry[] = [];
  for (const [id, weight] of [['healingPowder', 4], ['mentats', 2], ['stimpak', 2]] as const) {
    addCatalogEntry(ghouls, catalog, 'consumable', id, weight);
  }
  addCatalogEntry(ghouls, catalog, 'tool', 'flashlight', 2);
  addCatalogEntry(ghouls, catalog, 'tool', 'geiger_counter', 1);
  addCatalogEntry(ghouls, catalog, 'currency', 'pre-war-money', 2, 1, 5);

  const makeTable = (
    id: string,
    name: string,
    description: string,
    entries: CampaignTableEntry[],
    capsMin: number,
    capsMax: number,
    includeMatchingAmmo: boolean,
    linkedBestiaryTemplateIds: string[],
  ): CampaignTable => ({
    id,
    name,
    description,
    rollCountMin: 1,
    rollCountMax: 3,
    lootSettings: {
      includeWornGear: true,
      conditionMinPercent: 25,
      conditionMaxPercent: 85,
      includeMatchingAmmo,
      matchingAmmoQuantityMin: 6,
      matchingAmmoQuantityMax: 24,
      capsMin,
      capsMax,
      linkedBestiaryTemplateIds,
    },
    entries,
  });

  return [
    makeTable(
      BUILT_IN_ENEMY_LOOT_TABLE_IDS.raiders,
      'Raiders',
      'Worn small arms and armor, compatible ammunition, chems, tools, and occasional NCR currency.',
      raiders,
      5,
      80,
      true,
      linkBuiltInTemplatesToLootTables(bestiaryTemplates, BUILT_IN_ENEMY_LOOT_TABLE_IDS.raiders),
    ),
    makeTable(
      BUILT_IN_ENEMY_LOOT_TABLE_IDS.superMutants,
      'Super Mutants',
      'Worn heavy weapons and armor, compatible ammunition, medical supplies, and occasional NCR currency.',
      mutants,
      15,
      120,
      true,
      linkBuiltInTemplatesToLootTables(bestiaryTemplates, BUILT_IN_ENEMY_LOOT_TABLE_IDS.superMutants),
    ),
    makeTable(
      BUILT_IN_ENEMY_LOOT_TABLE_IDS.ghouls,
      'Ghouls',
      'Worn gear, first-aid supplies, tools, pre-war money, and a small Caps cache.',
      ghouls,
      0,
      45,
      true,
      linkBuiltInTemplatesToLootTables(bestiaryTemplates, BUILT_IN_ENEMY_LOOT_TABLE_IDS.ghouls),
    ),
  ];
}

export function resolveEnemyLootTable(
  name: string,
  tables: readonly CampaignTable[],
  bestiaryTemplateId?: string,
  defaultLootTableId?: string,
): CampaignTable | undefined {
  if (bestiaryTemplateId) {
    const explicit = tables.find(table => table.lootSettings?.linkedBestiaryTemplateIds?.includes(bestiaryTemplateId));
    if (explicit) return explicit;
  }
  const explicitProfile = defaultLootTableId
    ? tables.find(table => table.id === defaultLootTableId)
    : undefined;
  if (explicitProfile) return explicitProfile;
  const targetId = defaultEnemyLootTableId(name);
  return targetId ? tables.find(table => table.id === targetId) : undefined;
}

export function rollEnemyLoot(
  enemy: Character,
  table: CampaignTable,
  catalog: CampaignLootCatalog,
  random: () => number = Math.random,
  makeId: () => string = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
): CampaignLootDrop[] {
  const drops: CampaignLootDrop[] = [];
  const settings = table.lootSettings ?? {};
  const append = (
    itemType: CampaignLootItemType,
    name: string,
    quantity: number,
    options: { itemId?: string; currencyId?: string; conditionPercent?: number } = {},
  ) => {
    if (!Number.isInteger(quantity) || quantity < 1) return;
    drops.push({
      id: makeId(),
      sourceCharacterId: enemy.id,
      sourceName: enemy.name,
      itemType,
      name,
      quantity,
      ...options,
    });
  };

  for (const result of rollLootTable(table, random)) {
    const entry = table.entries.find(candidate => candidate.id === result.entryId);
    if (!entry?.itemType) continue;
    if (entry.itemType === 'caps') {
      append('caps', 'Bottle Caps', result.quantity);
      continue;
    }
    if (!entry.itemId) continue;
    const item = findCatalogItem(catalog, entry.itemType, entry.itemId);
    if (!item) continue;
    append(
      entry.itemType,
      item.name,
      result.quantity,
      entry.itemType === 'currency'
        ? { itemId: entry.itemId, currencyId: entry.itemId }
        : { itemId: entry.itemId },
    );
  }

  const capsMin = clampInteger(settings.capsMin, 0, 1_000_000);
  const capsMax = Math.max(capsMin, clampInteger(settings.capsMax, capsMin, 1_000_000));
  const caps = rollInclusive(capsMin, capsMax, random);
  if (caps > 0) append('caps', 'Bottle Caps', caps);

  if (settings.includeWornGear) {
    const conditionMin = clampInteger(settings.conditionMinPercent, 25, 100);
    const conditionMax = Math.max(conditionMin, clampInteger(settings.conditionMaxPercent, 85, 100));
    const weaponIds = [...new Set([
      enemy.equippedWeaponId,
      enemy.leftHandWeaponId,
      enemy.rightHandWeaponId,
    ].filter((id): id is string => !!id))];
    for (const weaponId of weaponIds) {
      const weapon = findCatalogItem(catalog, 'weapon', weaponId);
      if (!weapon) continue;
      append('weapon', weapon.name, 1, { itemId: weapon.id, conditionPercent: rollConditionPercent(conditionMin, conditionMax, random) });
    }
    const armorIds = [...new Set([enemy.equippedBodyArmorId, enemy.equippedHelmetId]
      .filter((id): id is string => !!id))];
    for (const armorId of armorIds) {
      const armor = findCatalogItem(catalog, 'armor', armorId);
      if (!armor) continue;
      append('armor', armor.name, 1, { itemId: armor.id, conditionPercent: rollConditionPercent(conditionMin, conditionMax, random) });
    }
  }

  if (settings.includeMatchingAmmo) {
    const weaponIds = [...new Set([
      enemy.equippedWeaponId,
      enemy.leftHandWeaponId,
      enemy.rightHandWeaponId,
    ].filter((id): id is string => !!id))];
    const ammoById = new Map<string, number>();
    for (const weaponId of weaponIds) {
      const weapon = findCatalogItem(catalog, 'weapon', weaponId);
      if (!weapon?.compatibleAmmo?.length) continue;
      const selectedAmmoId = resolveEquippedAmmoTypeId(
        weapon,
        enemy.weaponAmmoStates.find(state => state.weaponId === weaponId)?.ammoTypeId,
        [...catalog.ammo],
      );
      if (!selectedAmmoId || !catalog.ammo.some(ammo => ammo.id === selectedAmmoId)) continue;
      const min = clampInteger(settings.matchingAmmoQuantityMin, 6, 200);
      const max = Math.max(min, clampInteger(settings.matchingAmmoQuantityMax, 24, 200));
      ammoById.set(selectedAmmoId, (ammoById.get(selectedAmmoId) ?? 0) + rollInclusive(min, max, random));
    }
    for (const [ammoId, quantity] of ammoById) {
      const ammo = findCatalogItem(catalog, 'ammo', ammoId);
      if (ammo) append('ammo', ammo.name, quantity, { itemId: ammo.id });
    }
  }

  return drops;
}

export function rollConditionPercent(
  minimum: number,
  maximum: number,
  random: () => number = Math.random,
): number {
  const min = Math.max(0, Math.min(100, Math.floor(minimum)));
  const max = Math.max(min, Math.min(100, Math.floor(maximum)));
  return min + Math.floor(((randomFraction(random) + randomFraction(random)) / 2) * (max - min + 1));
}

type CatalogItemByType = {
  weapon: Weapon;
  armor: Armor;
  ammo: AmmoType;
  consumable: Chem | AlcoholConsumable | CustomConsumable;
  tool: ToolProfile;
  currency: CampaignCurrency;
};

function findCatalogItem<K extends keyof CatalogItemByType>(
  catalog: CampaignLootCatalog,
  type: K,
  id: string,
): CatalogItemByType[K] | undefined {
  const items = type === 'weapon' ? catalog.weapons
    : type === 'armor' ? catalog.armor
      : type === 'ammo' ? catalog.ammo
        : type === 'consumable' ? catalog.consumables
          : type === 'tool' ? catalog.tools
            : catalog.currencies;
  return items.find(item => item.id === id) as CatalogItemByType[K] | undefined;
}

function clampInteger(value: number | undefined, fallback: number, maximum: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(maximum, Math.max(0, Math.floor(value)))
    : fallback;
}

function randomFraction(random: () => number): number {
  const value = random();
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(0.999999999999, value))
    : 0;
}

function rollInclusive(min: number, max: number, random: () => number): number {
  return min + Math.floor(randomFraction(random) * (max - min + 1));
}
