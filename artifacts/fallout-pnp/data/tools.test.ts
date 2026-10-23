import assert from 'node:assert/strict';
import test from 'node:test';
import type { CharacterInventoryItem, CustomToolProfile } from '../context/types.ts';
import { normalizeInventoryItems, useCustomToolForAutomaticSuccess } from './inventory.ts';
import {
  applyCarriedToolSkillBonuses,
  addCarriedToolProtectionBonuses,
  getCarriedToolDefensiveBuffs,
  getCarriedToolSkillBonuses,
  isCustomToolProfile,
  sanitizeCustomTools,
  validateCustomTool,
} from './tools.ts';

const skillKit: CustomToolProfile = {
  id: 'custom-tool-first-aid-kit',
  name: 'Field Dressing Kit',
  weight: 2,
  description: 'A portable kit for treating injuries.',
  behavior: { kind: 'skillBonus', skill: 'firstAid', bonus: 25 },
  isCustom: true,
};

const chargedRepairTool: CustomToolProfile = {
  id: 'custom-tool-repair-tokens',
  name: 'Repair Tokens',
  weight: 1,
  description: 'A single-use repair authorization.',
  behavior: { kind: 'automaticSuccess', skill: 'repair', usesPerItem: 2 },
  isCustom: true,
};

const fortifiedKit: CustomToolProfile = {
  ...skillKit,
  id: 'custom-tool-fortified-kit',
  name: 'Fortified Field Kit',
  defensiveBuffs: {
    damageThreshold: { normal: 2, fire: 1 },
    damageResistance: { laser: 15 },
    radiationResistance: 20,
    gasResistance: 25,
    electricityResistance: 30,
    poisonResistance: 35,
  },
};

test('custom tools validate, reject duplicate catalog names, and sanitize imported entries', () => {
  assert.equal(isCustomToolProfile(skillKit), true);
  assert.deepEqual(validateCustomTool(skillKit), []);
  assert.ok(validateCustomTool({ ...skillKit, name: 'Medical Kit' }).some(message => message.includes('built-in')));
  assert.ok(validateCustomTool({ ...skillKit, id: 'custom-tool-duplicate-name' }, [skillKit]).some(message => message.includes('name')));
  assert.deepEqual(sanitizeCustomTools([skillKit, { ...skillKit, id: 'broken' }, null]), [skillKit]);
});

test('carried custom tools apply their configured skill bonuses only while in inventory', () => {
  const character = {
    inventoryItems: [{ category: 'tool' as const, itemId: skillKit.id, quantity: 1 }],
  };
  assert.deepEqual(getCarriedToolSkillBonuses(character, [skillKit]), { firstAid: 25 });
  assert.deepEqual(applyCarriedToolSkillBonuses(character, { firstAid: 40, repair: 20 }, [skillKit]), {
    firstAid: 65,
    repair: 20,
  });
  assert.deepEqual(getCarriedToolSkillBonuses({ inventoryItems: [] }, [skillKit]), {});
});

test('custom tool defensive buffs validate, persist through sanitization, and resolve while carried', () => {
  assert.equal(isCustomToolProfile(fortifiedKit), true);
  assert.deepEqual(validateCustomTool(fortifiedKit), []);
  assert.equal(isCustomToolProfile({
    ...fortifiedKit,
    defensiveBuffs: { damageResistance: { explosion: 101 } },
  }), false);
  assert.deepEqual(sanitizeCustomTools([fortifiedKit]), [fortifiedKit]);

  const secondTool: CustomToolProfile = {
    ...fortifiedKit,
    id: 'custom-tool-second-protection',
    name: 'Second Protection Tool',
    defensiveBuffs: { damageThreshold: { normal: 3 }, radiationResistance: 5 },
  };
  assert.deepEqual(getCarriedToolDefensiveBuffs({
    inventoryItems: [
      { category: 'tool', itemId: fortifiedKit.id, quantity: 3 },
      { category: 'tool', itemId: secondTool.id, quantity: 1 },
    ],
  }, [fortifiedKit, secondTool]), {
    damageThreshold: { normal: 5, fire: 1 },
    damageResistance: { laser: 15 },
    radiationResistance: 25,
    gasResistance: 25,
    electricityResistance: 30,
    poisonResistance: 35,
  });
  assert.deepEqual(getCarriedToolDefensiveBuffs({
    inventoryItems: [{ category: 'tool', itemId: fortifiedKit.id, quantity: 0 }],
  }, [fortifiedKit]), {
    damageThreshold: {},
    damageResistance: {},
    radiationResistance: 0,
    gasResistance: 0,
    electricityResistance: 0,
    poisonResistance: 0,
  });
});

test('carried tool DT and DR add to the normal protection calculation', () => {
  assert.deepEqual(
    addCarriedToolProtectionBonuses(
      { dt: 4, dr: 10 },
      'normal',
      fortifiedKit.defensiveBuffs,
    ),
    { dt: 6, dr: 10 },
  );
  assert.deepEqual(
    addCarriedToolProtectionBonuses(
      { dt: 4, dr: 10 },
      'laser',
      fortifiedKit.defensiveBuffs,
    ),
    { dt: 4, dr: 25 },
  );
});

test('finite automatic-success charges decrement across a stack and remove depleted tools', () => {
  const starting: CharacterInventoryItem[] = [{
    category: 'tool',
    itemId: chargedRepairTool.id,
    quantity: 2,
    toolUsesRemaining: 3,
  }];
  const oneUse = useCustomToolForAutomaticSuccess(starting, chargedRepairTool);
  assert.deepEqual(oneUse, [{
    category: 'tool',
    itemId: chargedRepairTool.id,
    quantity: 1,
    toolUsesRemaining: 2,
  }]);
  const secondUse = useCustomToolForAutomaticSuccess(oneUse, chargedRepairTool);
  assert.equal(secondUse?.[0]?.toolUsesRemaining, 1);
  assert.deepEqual(useCustomToolForAutomaticSuccess(secondUse, chargedRepairTool), []);
});

test('normalizing duplicate finite-use tool stacks preserves their remaining charges', () => {
  assert.deepEqual(normalizeInventoryItems([
    { category: 'tool', itemId: chargedRepairTool.id, quantity: 1, toolUsesRemaining: 1 },
    { category: 'tool', itemId: chargedRepairTool.id, quantity: 1, toolUsesRemaining: 2 },
  ]), [{
    category: 'tool',
    itemId: chargedRepairTool.id,
    quantity: 2,
    toolUsesRemaining: 3,
  }]);
});

test('infinite automatic-success tools require carrying an item but do not consume it', () => {
  const infiniteTool: CustomToolProfile = {
    ...chargedRepairTool,
    id: 'custom-tool-infinite-repair',
    name: 'Reusable Repair Interface',
    behavior: { kind: 'automaticSuccess', skill: 'repair', usesPerItem: null },
  };
  const items: CharacterInventoryItem[] = [{ category: 'tool', itemId: infiniteTool.id, quantity: 1 }];
  assert.deepEqual(useCustomToolForAutomaticSuccess(items, infiniteTool), items);
  assert.equal(useCustomToolForAutomaticSuccess([], infiniteTool), null);
});
