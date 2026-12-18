import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCombatFloatingText, isCombatFxEvent, type CombatFxEvent } from './combatFx.ts';

const event: CombatFxEvent = {
  id: 'combat-log:17',
  createdAt: 1_700_000_000_000,
  kind: 'attack',
  attackerTokenId: 'attacker-1',
  targetTokenId: 'target-2',
  weaponSoundProfileId: 'akRifle',
  outcome: 'hit',
  damageType: 'normal',
  projectileColor: '#f4d23c',
  damage: 12,
  statusText: 'Knocked prone!',
  motion: {
    kind: 'ranged', from: { q: 1, r: 2 }, to: { q: 4, r: 3 },
    projectileKind: 'ballistic', color: '#f4d23c', hits: [true],
    startedAt: 1_700_000_000_000, delayMs: 0, travelMs: 190,
  },
};

test('combat FX payload round-trips through multiplayer JSON and rejects malformed fields', () => {
  const serialized = JSON.stringify(event);
  const parsed: unknown = JSON.parse(serialized);
  assert.equal(isCombatFxEvent(parsed), true);
  assert.deepEqual(parsed, event);
  assert.equal(isCombatFxEvent({ ...event, damage: Infinity }), false);
  assert.equal(isCombatFxEvent({ ...event, motion: { ...event.motion!, kind: 'ranged', color: 'red' } }), false);
  assert.equal(isCombatFxEvent({ ...event, attackerTokenId: 'x'.repeat(129) }), false);
});

test('floating hit text sequences damage before its status line', () => {
  assert.deepEqual(formatCombatFloatingText(event), [
    { text: 'HIT! · 12 DAMAGE', delayMs: 0 },
    { text: 'KNOCKED PRONE!', delayMs: 240 },
  ]);
});

test('floating miss, healing, and consumable messages use compact labels', () => {
  assert.deepEqual(formatCombatFloatingText({ ...event, kind: 'miss', outcome: 'miss', statusText: undefined }), [
    { text: 'MISS!', delayMs: 0 },
  ]);
  assert.equal(formatCombatFloatingText({
    ...event, kind: 'healing', itemName: 'Stimpak', damage: 18, outcome: undefined, statusText: undefined,
  })[0].text, 'Stimpak + 18 HP');
  assert.equal(formatCombatFloatingText({
    ...event, kind: 'consumable', itemName: 'Jet', effectSummary: '+2 AP', outcome: undefined, statusText: undefined,
  })[0].text, 'Jet (+2 AP)');
});

test('attack animation events do not duplicate the outcome before the combat log result arrives', () => {
  assert.deepEqual(formatCombatFloatingText({
    ...event,
    kind: 'attack',
    damage: undefined,
    statusText: undefined,
  }), []);
  assert.deepEqual(formatCombatFloatingText({
    ...event,
    kind: 'status',
    damage: undefined,
    statusText: 'Staggered!',
  }), [{ text: 'STAGGERED!', delayMs: 0 }]);
});
