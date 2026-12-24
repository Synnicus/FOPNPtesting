import type {
  Armor,
  Character,
  CharacterInventoryCategory,
  CharacterInventoryItem,
  CustomConsumable,
  CustomToolProfile,
  Weapon,
} from '../context/types.ts';
import { getAmmoBoxWeightFields, sanitizeAmmoWeightProfiles, type AmmoType, type AmmoWeightProfile } from './ammo.ts';
import { resolveEquippedAmmoTypeId } from './ammo.ts';
import { getWeaponAttackModes } from './weapons.ts';
import type { ToolProfile } from './tools.ts';

export function setInventoryItemQuantity(
  items: readonly CharacterInventoryItem[] | undefined,
  category: CharacterInventoryCategory,
  itemId: string,
  quantity: number,
  patch: Partial<CharacterInventoryItem> = {},
): CharacterInventoryItem[] {
  const current = items ?? [];
  const existing = current.find(item => item.category === category && item.itemId === itemId);
  const rest = current.filter(item => item.category !== category || item.itemId !== itemId);
  if (!Number.isFinite(quantity) || quantity <= 0) return rest;
  const normalizedQuantity = Math.min(1_000_000, Math.floor(quantity));
  return [...rest, {
    ...existing,
    ...patch,
    category,
    itemId,
    quantity: normalizedQuantity,
  }];
}

export function getInventoryItemQuantity(
  items: readonly CharacterInventoryItem[] | undefined,
  category: CharacterInventoryCategory,
  itemId: string,
): number {
  return items?.find(item => item.category === category && item.itemId === itemId)?.quantity ?? 0;
}

/** Remove a deleted custom round's carried reserve stack without affecting loaded magazines. */
export function removeAmmoReserveStack(
  items: readonly CharacterInventoryItem[] | undefined,
  ammoId: string,
): CharacterInventoryItem[] {
  return (items ?? []).filter(item => item.category !== 'ammo' || item.itemId !== ammoId);
}

/** Returns the remaining stack after consuming items, or null when the stack is insufficient. */
export function consumeInventoryItem(
  items: readonly CharacterInventoryItem[] | undefined,
  category: CharacterInventoryCategory,
  itemId: string,
  quantity = 1,
): CharacterInventoryItem[] | null {
  if (!Number.isInteger(quantity) || quantity <= 0) return null;
  const available = getInventoryItemQuantity(items, category, itemId);
  if (available < quantity) return null;
  return setInventoryItemQuantity(items, category, itemId, available - quantity);
}

/** Using reusable equipment requires carrying it, but does not expend it. */
export function useCarriedInventoryItem(
  items: readonly CharacterInventoryItem[] | undefined,
  category: CharacterInventoryCategory,
  itemId: string,
): CharacterInventoryItem[] | null {
  if (getInventoryItemQuantity(items, category, itemId) < 1) return null;
  if (category === 'tool' && itemId === 'doctors_bag') return [...(items ?? [])];
  return consumeInventoryItem(items, category, itemId);
}

/**
 * Resolve a custom automatic-success tool use. Finite-use charges are stored
 * across the stack, and quantity follows the number of tools with charges left.
 * Infinite-use tools still require the character to carry one.
 */
export function useCustomToolForAutomaticSuccess(
  items: readonly CharacterInventoryItem[] | undefined,
  tool: CustomToolProfile,
): CharacterInventoryItem[] | null {
  if (tool.behavior.kind !== 'automaticSuccess') return null;
  const current = items ?? [];
  const carried = current.find(item => item.category === 'tool' && item.itemId === tool.id);
  if (!carried || carried.quantity < 1) return null;
  if (tool.behavior.usesPerItem === null) return [...current];

  const usesPerItem = tool.behavior.usesPerItem;
  const maxUses = carried.quantity * usesPerItem;
  const remainingUses = Math.min(
    maxUses,
    Number.isInteger(carried.toolUsesRemaining) && (carried.toolUsesRemaining ?? 0) >= 0
      ? carried.toolUsesRemaining!
      : maxUses,
  );
  if (remainingUses < 1) return null;
  const nextUses = remainingUses - 1;
  if (nextUses === 0) {
    return current.filter(item => item !== carried);
  }
  const nextQuantity = Math.ceil(nextUses / usesPerItem);
  return current.map(item => item === carried
    ? { ...item, quantity: nextQuantity, toolUsesRemaining: nextUses }
    : item);
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function normalizeInventoryItems(
  value: unknown,
  equipment: Pick<Character, 'equippedBodyArmorId' | 'equippedHelmetId' | 'wearingGasMask'> = {},
): CharacterInventoryItem[] {
  const byKey = new Map<string, CharacterInventoryItem>();
  if (Array.isArray(value)) {
    for (const raw of value) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Partial<CharacterInventoryItem>;
      if (!['armor', 'ammo', 'tool', 'consumable', 'currency'].includes(item.category ?? '')
        || typeof item.itemId !== 'string' || !item.itemId.trim()
        || !Number.isFinite(item.quantity) || !Number.isInteger(item.quantity)
        || (item.quantity ?? 0) <= 0) continue;
      const normalized: CharacterInventoryItem = {
        category: item.category!,
        itemId: item.itemId.trim(),
        quantity: Math.min(1_000_000, item.quantity!),
        ...(isFiniteNonNegative(item.priceCapsOverride) && item.priceCapsOverride <= 1_000_000_000
          ? { priceCapsOverride: item.priceCapsOverride }
          : {}),
        ...(Number.isInteger(item.toolUsesRemaining) && (item.toolUsesRemaining ?? -1) >= 0
          ? { toolUsesRemaining: Math.min(1_000_000_000, item.toolUsesRemaining!) }
          : {}),
        ...(isFiniteNonNegative(item.weightPerUnit) ? { weightPerUnit: item.weightPerUnit } : {}),
        ...(item.ammoWeightMode === 'round' || item.ammoWeightMode === 'box'
          ? { ammoWeightMode: item.ammoWeightMode }
          : {}),
        ...(isFiniteNonNegative(item.weightPerBox) ? { weightPerBox: item.weightPerBox } : {}),
        ...(Number.isInteger(item.unitsPerBox) && (item.unitsPerBox ?? 0) > 0
          ? { unitsPerBox: Math.min(1_000_000, item.unitsPerBox!) }
          : {}),
      };
      const key = `${normalized.category}:${normalized.itemId}`;
      const previous = byKey.get(key);
      if (!previous) {
        byKey.set(key, normalized);
      } else {
        const merged: CharacterInventoryItem = {
          ...previous,
          quantity: Math.min(1_000_000, previous.quantity + normalized.quantity),
          ...(normalized.priceCapsOverride !== undefined || previous.priceCapsOverride !== undefined
            ? { priceCapsOverride: normalized.priceCapsOverride ?? previous.priceCapsOverride }
            : {}),
        };
        if (previous.toolUsesRemaining !== undefined && normalized.toolUsesRemaining !== undefined) {
          merged.toolUsesRemaining = Math.min(
            1_000_000_000,
            previous.toolUsesRemaining + normalized.toolUsesRemaining,
          );
        } else {
          delete merged.toolUsesRemaining;
        }
        byKey.set(key, merged);
      }
    }
  }

  for (const armorId of [equipment.equippedBodyArmorId, equipment.equippedHelmetId]) {
    if (armorId) byKey.set(`armor:${armorId}`, {
      ...byKey.get(`armor:${armorId}`),
      category: 'armor',
      itemId: armorId,
      quantity: Math.max(1, byKey.get(`armor:${armorId}`)?.quantity ?? 0),
    });
  }
  // Older characters could toggle the gas-mask bonus without an inventory item.
  // Migrate that worn mask into inventory rather than silently removing its effect.
  if (equipment.wearingGasMask) {
    byKey.set('tool:gas_mask', {
      ...byKey.get('tool:gas_mask'),
      category: 'tool',
      itemId: 'gas_mask',
      quantity: Math.max(1, byKey.get('tool:gas_mask')?.quantity ?? 0),
    });
  }
  return [...byKey.values()];
}

export function normalizeCharacterInventory(character: Character): Character {
  const weaponIds = [...new Set([
    ...(character.inventoryWeaponIds ?? []),
    character.leftHandWeaponId,
    character.rightHandWeaponId,
    character.equippedWeaponId,
  ].filter((id): id is string => typeof id === 'string' && !!id))];
  const rawCounts = character.inventoryWeaponCounts ?? {};
  const weaponCounts = Object.fromEntries(weaponIds.map(id => {
    const count = rawCounts[id];
    return [id, Number.isInteger(count) && count > 0 ? Math.min(1_000_000, count) : 1];
  }));
  return {
    ...character,
    inventoryWeaponPriceOverrides: Object.fromEntries(
      Object.entries(character.inventoryWeaponPriceOverrides ?? {}).filter(([id, price]) =>
        weaponIds.includes(id) && Number.isSafeInteger(price) && price >= 0 && price <= 1_000_000_000),
    ),
    inventoryWeaponIds: weaponIds,
    inventoryWeaponCounts: weaponCounts,
    inventoryItems: normalizeInventoryItems(character.inventoryItems, character),
    npcAmmoProvisionedWeaponIds: [...new Set(
      (character.npcAmmoProvisionedWeaponIds ?? []).filter(id => typeof id === 'string' && !!id),
    )],
  };
}

/**
 * Wearing armor changes only the equipped slot. Inventory stacks and saved
 * condition marks stay attached to the armor record while it is worn.
 */
export function equipCarriedArmor(character: Character, armor: Armor): Character {
  if (armor.slot !== 'body' && armor.slot !== 'helmet') return character;
  const normalized = normalizeCharacterInventory(character);
  if (getInventoryItemQuantity(normalized.inventoryItems, 'armor', armor.id) < 1) return character;

  return armor.slot === 'body'
    ? { ...normalized, equippedBodyArmorId: armor.id }
    : { ...normalized, equippedHelmetId: armor.id };
}

/** Clear one worn slot while retaining the armor and its condition in inventory. */
export function unequipCarriedArmor(character: Character, slot: 'body' | 'helmet'): Character {
  const normalized = normalizeCharacterInventory(character);
  return slot === 'body'
    ? { ...normalized, equippedBodyArmorId: undefined }
    : { ...normalized, equippedHelmetId: undefined };
}

/** Add one catalog armor copy without changing any saved wear marks. */
export function addArmorToCharacterInventory(character: Character, armorId: string): Character {
  const normalized = normalizeCharacterInventory(character);
  const quantity = getInventoryItemQuantity(normalized.inventoryItems, 'armor', armorId);
  return {
    ...normalized,
    inventoryItems: setInventoryItemQuantity(normalized.inventoryItems, 'armor', armorId, quantity + 1),
  };
}

/**
 * Promote legacy per-character ammo settings to campaign profiles. An existing
 * profile wins; otherwise the first configured stack in campaign character
 * order wins. Ammo weight fields are removed from stacks after migration.
 */
export function migrateAmmoWeightProfiles(
  characters: readonly Character[],
  existingProfiles: unknown,
): { characters: Character[]; profiles: Record<string, AmmoWeightProfile> } {
  const profiles = sanitizeAmmoWeightProfiles(existingProfiles);
  const migratedCharacters = characters.map(character => ({
    ...character,
    inventoryItems: (character.inventoryItems ?? []).map(item => {
      if (item.category !== 'ammo') return item;
      if (!profiles[item.itemId]) {
        const hasRoundWeight = isFiniteNonNegative(item.weightPerUnit);
        const hasBoxWeight = isFiniteNonNegative(item.weightPerBox)
          && Number.isInteger(item.unitsPerBox)
          && (item.unitsPerBox ?? 0) > 0;
        if (hasRoundWeight || hasBoxWeight) {
          const mode = item.ammoWeightMode
            ?? (hasRoundWeight && !hasBoxWeight ? 'round' : 'box');
          profiles[item.itemId] = {
            mode,
            ...(hasRoundWeight ? { weightPerRound: item.weightPerUnit } : {}),
            ...(isFiniteNonNegative(item.weightPerBox) ? { weightPerBox: item.weightPerBox } : {}),
            ...(Number.isInteger(item.unitsPerBox) && (item.unitsPerBox ?? 0) > 0
              ? { roundsPerBox: item.unitsPerBox }
              : {}),
          };
        }
      }
      const { weightPerUnit: _weightPerUnit, ammoWeightMode: _ammoWeightMode,
        weightPerBox: _weightPerBox, unitsPerBox: _unitsPerBox, ...roundStack } = item;
      return roundStack;
    }),
  }));
  return { characters: migratedCharacters, profiles };
}

export interface InventoryCatalog {
  weapons: readonly Weapon[];
  armor: readonly Armor[];
  ammo: readonly AmmoType[];
  ammoWeightProfiles?: Readonly<Record<string, AmmoWeightProfile>>;
  ammoWeightEnabled: boolean;
  tools: readonly ToolProfile[];
  consumables?: readonly { id: string; weight?: number }[];
}

export interface InventoryWeightSummary {
  totalWeight: number;
  unknownWeightCount: number;
}

export function getAmmoRoundWeight(
  item: CharacterInventoryItem,
  profile?: AmmoWeightProfile,
  ammo?: AmmoType,
): number | undefined {
  if (item.category !== 'ammo') return undefined;
  if (profile?.mode === 'round') {
    return isFiniteNonNegative(profile.weightPerRound) ? profile.weightPerRound : undefined;
  }
  if (profile?.mode === 'box') {
    if (ammo) return getAmmoBoxWeightFields(ammo, profile).weightPerRound;
    return isFiniteNonNegative(profile.weightPerBox)
      && Number.isInteger(profile.roundsPerBox)
      && (profile.roundsPerBox ?? 0) > 0
      ? profile.weightPerBox! / profile.roundsPerBox!
      : undefined;
  }
  if (item.ammoWeightMode === 'round') {
    return isFiniteNonNegative(item.weightPerUnit) ? item.weightPerUnit : undefined;
  }
  if (item.ammoWeightMode === 'box') {
    return isFiniteNonNegative(item.weightPerBox)
      && Number.isInteger(item.unitsPerBox)
      && (item.unitsPerBox ?? 0) > 0
      ? item.weightPerBox! / item.unitsPerBox!
      : undefined;
  }
  if (isFiniteNonNegative(item.weightPerUnit)) return item.weightPerUnit;
  if (isFiniteNonNegative(item.weightPerBox)
    && Number.isInteger(item.unitsPerBox)
    && (item.unitsPerBox ?? 0) > 0) {
    return item.weightPerBox! / item.unitsPerBox!;
  }
  if (ammo) return getAmmoBoxWeightFields(ammo).weightPerRound;
  return undefined;
}

export function calculateInventoryWeight(
  character: Character,
  catalog: InventoryCatalog,
): InventoryWeightSummary {
  const weaponCounts = character.inventoryWeaponCounts ?? {};
  const weaponIds = new Set(character.inventoryWeaponIds ?? []);
  let totalWeight = 0;
  let unknownWeightCount = 0;

  for (const weaponId of weaponIds) {
    const weapon = catalog.weapons.find(item => item.id === weaponId);
    const count = Math.max(1, weaponCounts[weaponId] ?? 1);
    if (!weapon || !Number.isFinite(weapon.weight) || weapon.weight < 0) {
      unknownWeightCount += count;
      continue;
    }
    totalWeight += weapon.weight * count;
  }

  for (const item of character.inventoryItems ?? []) {
    if (item.category === 'ammo' && !catalog.ammoWeightEnabled) continue;
    let unitWeight: number | undefined = item.weightPerUnit;
    if (item.category === 'ammo') {
      unitWeight = getAmmoRoundWeight(
        item,
        catalog.ammoWeightProfiles?.[item.itemId],
        catalog.ammo.find(entry => entry.id === item.itemId),
      );
    } else if (item.category === 'currency') {
      unitWeight = item.weightPerUnit ?? 0;
    } else if (!Number.isFinite(unitWeight)) {
      if (item.category === 'armor') unitWeight = catalog.armor.find(entry => entry.id === item.itemId)?.weight;
      if (item.category === 'tool') unitWeight = catalog.tools.find(entry => entry.id === item.itemId)?.weight;
      if (item.category === 'consumable') unitWeight = catalog.consumables?.find(entry => entry.id === item.itemId)?.weight;
    }
    if (!Number.isFinite(unitWeight) || (unitWeight ?? -1) < 0) {
      unknownWeightCount += 1;
      continue;
    }
    totalWeight += (unitWeight ?? 0) * item.quantity;
  }

  return { totalWeight, unknownWeightCount };
}

export function provisionNpcAmmo(
  character: Character,
  weapons: readonly Weapon[],
  ammo: readonly AmmoType[],
): Character {
  if (character.type !== 'npc' || character.vehicle) return character;
  const provisioned = new Set(character.npcAmmoProvisionedWeaponIds ?? []);
  const weaponIds = [...new Set([
    ...(character.inventoryWeaponIds ?? []),
    character.leftHandWeaponId,
    character.rightHandWeaponId,
    character.equippedWeaponId,
  ].filter((id): id is string => !!id))];
  let inventoryItems = character.inventoryItems ?? [];
  let didChange = false;

  for (const weaponId of weaponIds) {
    if (provisioned.has(weaponId)) continue;
    const weapon = weapons.find(item => item.id === weaponId);
    if (!weapon || weapon.magazineSize <= 0) continue;
    const currentState = character.weaponAmmoStates?.find(state => state.weaponId === weaponId);
    const ammoId = resolveEquippedAmmoTypeId(weapon, currentState?.ammoTypeId, ammo);
    if (!ammoId) continue;
    const modes = getWeaponAttackModes(weapon);
    const shotsPerTurn = modes.burst
      ? Math.max(1, weapon.burstLimit)
      : modes.single && weapon.isDoubleShot ? 2 : 1;
    const targetRounds = shotsPerTurn * 10;
    const currentRounds = getInventoryItemQuantity(inventoryItems, 'ammo', ammoId);
    inventoryItems = setInventoryItemQuantity(
      inventoryItems,
      'ammo',
      ammoId,
      currentRounds + targetRounds,
    );
    provisioned.add(weaponId);
    didChange = true;
  }

  return didChange
    ? { ...character, inventoryItems, npcAmmoProvisionedWeaponIds: [...provisioned] }
    : character;
}
