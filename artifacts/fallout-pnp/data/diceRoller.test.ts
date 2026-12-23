import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DICE_PRESETS,
  deliverDiceRoll,
  formatDiceRollLogEntry,
  formatDiceRollResult,
  isPublicDiceRollRequest,
  parseDiceFormula,
  rollDiceFormula,
} from './diceRoller.ts';

test('dice presets and custom NdX modifiers parse to bounded canonical formulas', () => {
  assert.deepEqual(DICE_PRESETS.map(preset => parseDiceFormula(preset.formula)?.notation), [
    '1d100', '1d20', '1d10', '1d6',
  ]);
  assert.deepEqual(parseDiceFormula(' 3D8 + 12 '), {
    diceCount: 3, sides: 8, modifier: 12, notation: '3d8+12',
  });
  assert.equal(parseDiceFormula('2d6-4')?.notation, '2d6-4');
  assert.equal(parseDiceFormula('0d6'), null);
  assert.equal(parseDiceFormula('21d6'), null);
  assert.equal(parseDiceFormula('2d1'), null);
  assert.equal(parseDiceFormula('2d1001'), null);
  assert.equal(parseDiceFormula('2d6+10001'), null);
  assert.equal(parseDiceFormula('2d6+3; delete'), null);
});

test('dice rolls stay in their face ranges and apply signed modifiers exactly once', () => {
  const faces = [0, 0.49, 0.999];
  const result = rollDiceFormula('3d6+2', () => faces.shift() ?? 0);
  assert.deepEqual(result.rolls, [1, 3, 6]);
  assert.equal(result.total, 12);
  assert.equal(formatDiceRollResult(result), '3d6+2 [1, 3, 6] + 2 = 12');
  assert.equal(formatDiceRollLogEntry('  Wasteland  GM ', result), 'Wasteland GM rolled 3d6+2 [1, 3, 6] + 2 = 12');

  const negative = rollDiceFormula('1d4-2', () => 0.75);
  assert.equal(negative.rolls[0], 4);
  assert.equal(negative.total, 2);
  assert.equal(rollDiceFormula('1d20', () => 1).rolls[0], 20);
});

test('public roll requests contain only a valid formula and request ID', () => {
  assert.equal(isPublicDiceRollRequest({ id: 'roll-1', formula: '2d6+1' }), true);
  assert.equal(isPublicDiceRollRequest({ id: 'roll-1', formula: '2d6+1', secret: true }), false);
  assert.equal(isPublicDiceRollRequest({ id: 'roll-1', formula: '1000d1000' }), false);
  assert.equal(isPublicDiceRollRequest({ id: '', formula: '1d6' }), false);
});

test('secret rolls go only to local storage while public rolls go only to the shared publisher', async () => {
  const calls: string[] = [];
  const handlers = {
    publishPublic: async (formula: string) => {
      calls.push(`public:${formula}`);
      return `shared ${formula}`;
    },
    storeSecret: (outcome: ReturnType<typeof rollDiceFormula>) => {
      calls.push(`secret:${outcome.notation}`);
      return `GM SECRET · ${formatDiceRollResult(outcome)}`;
    },
  };

  const secret = await deliverDiceRoll('1d6', 'secret', handlers);
  assert.match(secret, /^GM SECRET · 1d6/);
  assert.deepEqual(calls, ['secret:1d6']);

  const shared = await deliverDiceRoll('2d6+3', 'public', handlers);
  assert.equal(shared, 'shared 2d6+3');
  assert.deepEqual(calls, ['secret:1d6', 'public:2d6+3']);
  await assert.rejects(deliverDiceRoll('invalid', 'secret', handlers), /valid formula/);
});
