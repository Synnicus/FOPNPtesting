import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isConsumableBlockedByRabid,
  isCustomConsumableRecord,
  sanitizeCustomConsumables,
  validateCustomConsumable,
} from './consumables.ts';
import type { CustomConsumable } from '../context/types.ts';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const example: CustomConsumable = {
  id: 'custom-tonic',
  name: 'Sunset Tonic',
  category: 'drink',
  value: 25,
  description: 'A bitter homemade drink.',
  effectText: 'The GM decides whether it has any mechanical effect.',
  isCustom: true,
};

const combatScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

test('Rabid blocks chem and alcohol use only while the current trait is present', () => {
  const traits = ['rabid'];
  assert.equal(isConsumableBlockedByRabid(traits), true);

  traits.splice(traits.indexOf('rabid'), 1);
  assert.equal(isConsumableBlockedByRabid(traits), false);
  assert.equal(isConsumableBlockedByRabid(undefined), false);
  assert.equal(isConsumableBlockedByRabid(['night_person']), false);
});

test('chem and alcohol handlers block before inventory or AP can be spent', () => {
  for (const handlerName of ['handleTakeChem', 'handleTakeAlcohol']) {
    const start = combatScreen.indexOf(`const ${handlerName} = useCallback(`);
    assert.ok(start >= 0, `${handlerName} remains available in combat`);
    const end = combatScreen.indexOf('\n  }, [attacker', start);
    assert.ok(end > start, `${handlerName} remains bounded by its current-attacker callback`);
    const handler = combatScreen.slice(start, end);
    const rabidGuardIndex = handler.indexOf('isConsumableBlockedByRabid(attacker.traits)');
    const inventoryUseIndex = handler.indexOf('useInventoryItem(');
    assert.ok(rabidGuardIndex >= 0, `${handlerName} checks the current attacker's traits`);
    assert.ok(inventoryUseIndex > rabidGuardIndex, `${handlerName} blocks before inventory/AP use`);
  }
});

test('custom consumables accept valid catalog entries and reject duplicate names', () => {
  assert.equal(isCustomConsumableRecord(example), true);
  assert.deepEqual(validateCustomConsumable(example), []);
  assert.ok(validateCustomConsumable({ ...example, id: 'another-tonic' }, [example]).length > 0);
});

test('custom consumables validate category, caps value, and text limits', () => {
  assert.equal(isCustomConsumableRecord({ ...example, category: 'weapon' }), false);
  assert.equal(isCustomConsumableRecord({ ...example, value: -1 }), false);
  assert.equal(isCustomConsumableRecord({ ...example, value: 1.5 }), false);
  assert.equal(isCustomConsumableRecord({ ...example, effectText: 'x'.repeat(4001) }), false);
});

test('custom consumable sanitization keeps unique valid entries and marks them custom', () => {
  const restored = sanitizeCustomConsumables([
    { ...example, isCustom: undefined },
    { ...example, id: 'duplicate-name' },
    { ...example, id: 'bad-category', category: 'ammo' },
  ]);

  assert.equal(restored.length, 1);
  assert.equal(restored[0].isCustom, true);
  assert.equal(restored[0].id, example.id);
});
