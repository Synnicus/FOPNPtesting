import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCombatFloatingText,
  isCombatFxEvent,
  normalizeCombatFxEventTimestamps,
  sampleCombatFloatingText,
  type CombatFxEvent,
} from './combatFx.ts';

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

test('combat FX receiver timestamps keep remote animations visible despite clock skew', () => {
  const receivedAt = 1_700_000_123_456;
  const normalized = normalizeCombatFxEventTimestamps(event, receivedAt);
  assert.equal(normalized.createdAt, receivedAt);
  assert.equal(normalized.motion?.startedAt, receivedAt);
  assert.equal(normalized.motion?.kind, 'ranged');
  if (normalized.motion?.kind === 'ranged') {
    assert.deepEqual(normalized.motion.hits, [true]);
    assert.equal(normalized.motion.from.q, event.motion?.kind === 'ranged' ? event.motion.from.q : -1);
  }
  assert.equal(event.createdAt, 1_700_000_000_000, 'normalization does not mutate the sender event');
});

test('ranged body-motion events validate without requiring projectile visuals', () => {
  const motionOnlyEvent: CombatFxEvent = {
    ...event,
    motion: {
      kind: 'rangedMotion',
      hits: [true, false],
      startedAt: event.createdAt,
      delayMs: 0,
      travelMs: 180,
    },
  };
  assert.equal(isCombatFxEvent(motionOnlyEvent), true);
  assert.equal(isCombatFxEvent({
    ...motionOnlyEvent,
    motion: { ...motionOnlyEvent.motion!, hits: [] },
  }), false);
});

test('floating combat text rises more slowly, holds three times longer, then fades', () => {
  const floating = {
    id: 'floating-1',
    targetTokenId: 'target-2',
    text: 'HIT!',
    startedAt: 1_000,
    color: '#f4d23c',
  };
  assert.deepEqual(sampleCombatFloatingText(floating, 2_000), {
    yOffset: -7,
    opacity: 1,
    visible: true,
  });
  assert.equal(sampleCombatFloatingText(floating, 5_080).opacity, 1);
  assert.equal(sampleCombatFloatingText(floating, 5_400).opacity, 0.5);
  assert.equal(sampleCombatFloatingText(floating, 5_720).visible, false);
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
