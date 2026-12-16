import assert from 'node:assert/strict';
import test from 'node:test';
import type { Armor, Character, Weapon } from '../context/types.ts';
import { AMMO_TYPES } from './ammo.ts';
import type { AmmoType, AmmoWeightProfile } from './ammo.ts';
import {
  calculateInventoryWeight,
  consumeInventoryItem,
  useCarriedInventoryItem,
  getAmmoRoundWeight,
  getInventoryItemQuantity,
  migrateAmmoWeightProfiles,
  normalizeCharacterInventory,
  provisionNpcAmmo,
  removeAmmoReserveStack,
} from './inventory.ts';
import { BUILT_IN_TOOLS } from './tools.ts';

const ammo = { id: 'test-round', name: 'Test Round' } as AmmoType;

test('removing a deleted custom round discards only its reserve stack', () => {
  const items = [
    { category: 'ammo', itemId: 'custom-round', quantity: 7 },
    { category: 'ammo', itemId: 'built-in-round', quantity: 4 },
    { category: 'tool', itemId: 'custom-round', quantity: 1 },
  ] as const;

  assert.deepEqual(removeAmmoReserveStack(items, 'custom-round'), [items[1], items[2]]);
  assert.deepEqual(items[0], { category: 'ammo', itemId: 'custom-round', quantity: 7 });
  assert.deepEqual(removeAmmoReserveStack(undefined, 'custom-round'), []);
});

test("Doctor's Bags remain carried after repeated use, but medical kits are consumed", () => {
  const items = [
    { category: 'tool', itemId: 'doctors_bag', quantity: 1 },
    { category: 'tool', itemId: 'medical_kit', quantity: 2 },
  ] as const;
  const first = useCarriedInventoryItem(items, 'tool', 'doctors_bag');
  const second = useCarriedInventoryItem(first ?? undefined, 'tool', 'doctors_bag');
  assert.equal(getInventoryItemQuantity(second ?? undefined, 'tool', 'doctors_bag'), 1);
  assert.equal(useCarriedInventoryItem([], 'tool', 'doctors_bag'), null);
  const usedKit = useCarriedInventoryItem(second ?? undefined, 'tool', 'medical_kit');
  assert.equal(getInventoryItemQuantity(usedKit ?? undefined, 'tool', 'medical_kit'), 1);
  assert.equal(getInventoryItemQuantity(items, 'tool', 'medical_kit'), 2);
});
const rifle = {
  id: 'test-rifle',
  name: 'Test Rifle',
  weight: 4,
  magazineSize: 30,
  compatibleAmmo: [ammo.id],
  attackModes: { single: true, targeted: true, burst: true },
  apSingle: 5,
  apTargeted: 6,
  apBurst: 5,
  burstLimit: 6,
  isDoubleShot: false,
} as unknown as Weapon;

test('normalizes equipped armor, gas masks, and repeated weapon copies into inventory', () => {
  const normalized = normalizeCharacterInventory({
    inventoryWeaponIds: ['test-rifle'],
    inventoryWeaponCounts: { 'test-rifle': 10 },
    equippedBodyArmorId: 'body-armor',
    wearingGasMask: true,
  } as unknown as Character);

  assert.equal(normalized.inventoryWeaponIds?.length, 1);
  assert.equal(normalized.inventoryWeaponCounts?.['test-rifle'], 10);
  assert.equal(getInventoryItemQuantity(normalized.inventoryItems, 'armor', 'body-armor'), 1);
  assert.equal(getInventoryItemQuantity(normalized.inventoryItems, 'tool', 'gas_mask'), 1);
});

test('calculates weapon copies and ammunition in individual rounds using box weight', () => {
  const character = {
    inventoryWeaponIds: [rifle.id],
    inventoryWeaponCounts: { [rifle.id]: 10 },
    inventoryItems: [
      { category: 'ammo', itemId: ammo.id, quantity: 30, ammoWeightMode: 'box', weightPerBox: 6, unitsPerBox: 20 },
      { category: 'tool', itemId: 'gas_mask', quantity: 1 },
      { category: 'armor', itemId: 'body-armor', quantity: 1 },
    ],
  } as Character;
  const armor = [{ id: 'body-armor', weight: 10 }] as Armor[];
  const summary = calculateInventoryWeight(character, {
    weapons: [rifle],
    armor,
    ammo: [ammo],
    ammoWeightEnabled: true,
    tools: BUILT_IN_TOOLS,
  });

  assert.equal(summary.totalWeight, 62);
  assert.equal(summary.unknownWeightCount, 0);
});

test('ammo weight toggle excludes ammunition by default and applies rounded built-in estimates when enabled', () => {
  const fiveMm = AMMO_TYPES.find(item => item.id === '5mm')!;
  const character = {
    inventoryItems: [{ category: 'ammo', itemId: fiveMm.id, quantity: 200 }],
  } as Character;
  const catalog = {
    weapons: [],
    armor: [],
    ammo: [fiveMm],
    ammoWeightProfiles: {},
    tools: [],
  };
  assert.deepEqual(calculateInventoryWeight(character, { ...catalog, ammoWeightEnabled: false }), {
    totalWeight: 0,
    unknownWeightCount: 0,
  });
  assert.deepEqual(calculateInventoryWeight(character, { ...catalog, ammoWeightEnabled: true }), {
    totalWeight: 4,
    unknownWeightCount: 0,
  });
});

test('uses round weights directly and reports unknown weights without inventing them', () => {
  const character = {
    inventoryItems: [
      { category: 'ammo', itemId: ammo.id, quantity: 12, ammoWeightMode: 'round', weightPerUnit: 0.1 },
      { category: 'tool', itemId: 'dynamite', quantity: 1 },
    ],
  } as Character;
  const summary = calculateInventoryWeight(character, {
    weapons: [],
    armor: [],
    ammo: [ammo],
    ammoWeightEnabled: true,
    tools: BUILT_IN_TOOLS,
  });

  assert.ok(Math.abs(summary.totalWeight - 1.2) < 1e-9);
  assert.equal(summary.unknownWeightCount, 1);
});

test('campaign ammo profiles apply consistently and override legacy stack values', () => {
  const characters = [
    {
      inventoryItems: [{ category: 'ammo', itemId: ammo.id, quantity: 30, ammoWeightMode: 'box', weightPerBox: 6, unitsPerBox: 20 }],
    },
    {
      inventoryItems: [{ category: 'ammo', itemId: ammo.id, quantity: 10, ammoWeightMode: 'round', weightPerUnit: 2 }],
    },
  ] as Character[];
  const migrated = migrateAmmoWeightProfiles(characters, {
    [ammo.id]: { mode: 'round', weightPerRound: 0.25 },
  });

  assert.deepEqual(migrated.profiles[ammo.id], { mode: 'round', weightPerRound: 0.25 });
  assert.equal('weightPerBox' in migrated.characters[0].inventoryItems![0], false);
  for (const character of migrated.characters) {
    const summary = calculateInventoryWeight(character, {
      weapons: [],
      armor: [],
      ammo: [ammo],
      ammoWeightEnabled: true,
      ammoWeightProfiles: migrated.profiles,
      tools: BUILT_IN_TOOLS,
    });
    assert.equal(summary.totalWeight, character.inventoryItems![0].quantity * 0.25);
  }
});

test('campaign ammo profiles keep each round type weight independent', () => {
  const secondAmmo = { id: 'second-test-round', name: 'Second Test Round' } as AmmoType;
  const character = {
    inventoryItems: [
      { category: 'ammo', itemId: ammo.id, quantity: 10 },
      { category: 'ammo', itemId: secondAmmo.id, quantity: 5 },
    ],
  } as Character;
  let profiles: Record<string, AmmoWeightProfile> = {
    [ammo.id]: { mode: 'round', weightPerRound: 0.1 },
    [secondAmmo.id]: { mode: 'box', weightPerBox: 8, roundsPerBox: 20 },
  } as const;
  const calculate = () => calculateInventoryWeight(character, {
    weapons: [],
    armor: [],
    ammo: [ammo, secondAmmo],
    ammoWeightEnabled: true,
    ammoWeightProfiles: profiles,
    tools: BUILT_IN_TOOLS,
  });

  assert.equal(calculate().totalWeight, 3);
  profiles = {
    ...profiles,
    [ammo.id]: { mode: 'round', weightPerRound: 0.2 },
  };
  assert.equal(calculate().totalWeight, 4);
  assert.equal(getAmmoRoundWeight(character.inventoryItems![1], profiles[secondAmmo.id]), 0.4,
    'editing one round type leaves the other profile unchanged');

  profiles = {
    ...profiles,
    [secondAmmo.id]: { mode: 'box', weightPerBox: 12, roundsPerBox: 20 },
  };
  assert.equal(calculate().totalWeight, 5);
  assert.equal(getAmmoRoundWeight(character.inventoryItems![0], profiles[ammo.id]), 0.2,
    'editing the other round type leaves the first profile unchanged');
});

test('custom ammo carry totals use the campaign profile after transfer', () => {
  const customAmmo = { id: 'custom-transfer-round', name: 'Custom Transfer Round', isCustom: true } as AmmoType;
  const character = {
    inventoryItems: [{ category: 'ammo', itemId: customAmmo.id, quantity: 24 }],
  } as Character;
  const profile: AmmoWeightProfile = {
    mode: 'box',
    weightPerBox: 6,
    roundsPerBox: 12,
  };

  const summary = calculateInventoryWeight(character, {
    weapons: [],
    armor: [],
    ammo: [customAmmo],
    ammoWeightEnabled: true,
    ammoWeightProfiles: { [customAmmo.id]: profile },
    tools: [],
  });

  assert.equal(summary.totalWeight, 12,
    '24 custom rounds weigh two configured boxes after campaign transfer');
  assert.equal(summary.unknownWeightCount, 0);
});

test('legacy ammo weights migrate once using campaign character order', () => {
  const characters = [
    { inventoryItems: [{ category: 'ammo', itemId: ammo.id, quantity: 4 }] },
    { inventoryItems: [{ category: 'ammo', itemId: ammo.id, quantity: 30, ammoWeightMode: 'box', weightPerBox: 6, unitsPerBox: 20 }] },
    { inventoryItems: [{ category: 'ammo', itemId: ammo.id, quantity: 10, ammoWeightMode: 'round', weightPerUnit: 2 }] },
  ] as Character[];
  const migrated = migrateAmmoWeightProfiles(characters, undefined);

  assert.deepEqual(migrated.profiles[ammo.id], {
    mode: 'box',
    weightPerBox: 6,
    roundsPerBox: 20,
  });
  assert.ok(migrated.characters.every(character =>
    !('ammoWeightMode' in character.inventoryItems![0])
      && !('weightPerBox' in character.inventoryItems![0])
      && !('weightPerUnit' in character.inventoryItems![0])));
  assert.equal(getAmmoRoundWeight(migrated.characters[2].inventoryItems![0], migrated.profiles[ammo.id]), 0.3);
});

test('provisions NPCs for ten turns at their strongest legal fire mode only once', () => {
  const npc = {
    type: 'npc',
    inventoryWeaponIds: [rifle.id],
    inventoryWeaponCounts: { [rifle.id]: 1 },
    weaponAmmoStates: [{ weaponId: rifle.id, currentAmmo: 7, conditionBoxes: 0, ammoTypeId: ammo.id }],
  } as unknown as Character;

  const first = provisionNpcAmmo(npc, [rifle], [ammo]);
  const second = provisionNpcAmmo(first, [rifle], [ammo]);

  assert.equal(getInventoryItemQuantity(first.inventoryItems, 'ammo', ammo.id), 60);
  assert.equal(getInventoryItemQuantity(second.inventoryItems, 'ammo', ammo.id), 60);
  assert.equal(first.weaponAmmoStates?.[0]?.currentAmmo, 7);
  assert.deepEqual(first.npcAmmoProvisionedWeaponIds, [rifle.id]);
});

test('does not grant reserve ammunition to player characters', () => {
  const player = {
    type: 'pc',
    inventoryWeaponIds: [rifle.id],
  } as Character;
  const result = provisionNpcAmmo(player, [rifle], [ammo]);
  assert.equal(result, player);
});

test('consumes exactly the requested carried quantity without allowing negative stacks', () => {
  const items = [
    { category: 'consumable', itemId: 'healing-powder', quantity: 2 },
    { category: 'tool', itemId: 'medical_kit', quantity: 1 },
  ] as const;
  const once = consumeInventoryItem(items, 'consumable', 'healing-powder');
  assert.equal(getInventoryItemQuantity(once ?? undefined, 'consumable', 'healing-powder'), 1);
  const twice = consumeInventoryItem(once ?? undefined, 'consumable', 'healing-powder');
  assert.equal(getInventoryItemQuantity(twice ?? undefined, 'consumable', 'healing-powder'), 0);
  assert.equal(consumeInventoryItem(twice ?? undefined, 'consumable', 'healing-powder'), null);
  assert.equal(consumeInventoryItem(items, 'consumable', 'healing-powder', 0), null);
  assert.equal(getInventoryItemQuantity(items, 'tool', 'medical_kit'), 1);
});
