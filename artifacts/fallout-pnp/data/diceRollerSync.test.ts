import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const multiplayer = readFileSync(new URL('../context/MultiplayerContext.tsx', import.meta.url), 'utf8');
const launcher = readFileSync(new URL('../components/DiceRollerLauncher.tsx', import.meta.url), 'utf8');
const combat = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const campaign = readFileSync(new URL('../app/(tabs)/campaign.tsx', import.meta.url), 'utf8');

test('player public rolls send only a formula for GM-side rolling and shared-log publication', () => {
  assert.match(multiplayer, /const submitPublicDiceRoll = useCallback\(async \(formula: string\)[\s\S]*?publicDiceRollActionRef\.current[\s\S]*?formula: parsed\.notation/);
  assert.match(multiplayer, /publicDiceRollAction\.onMessage\(\(request, ctx\)[\s\S]*?rollDiceFormula\(parsed\.notation\)[\s\S]*?latestAppRef\.current\.addCombatLogEntry\(logMessage, 'action'\)/);
  assert.match(multiplayer, /reportIntent\(ctx\.peerId, \{ id: request\.id, ok: true, message: logMessage\.slice\(0, 240\) \}\)/);
});

test('GM-only secret mode stays local and is removed if the device becomes a player client', () => {
  assert.match(launcher, /const canSecretRoll = multiplayer\?\.role !== 'player'/);
  assert.match(launcher, /storeSecret: outcome => `GM SECRET · \$\{formatDiceRollResult\(outcome\)\}`/);
  assert.match(launcher, /setRollHistory\(current => current\.filter\(entry => !entry\.secret\)\)/);
  assert.match(launcher, /multiplayer\.submitPublicDiceRoll\(normalizedFormula\)/);
});

test('Combat and Campaign headers both expose the dice drawer', () => {
  assert.match(combat, /<DiceRollerLauncher testID="combat-dice-roller-open" \/>/);
  assert.match(campaign, /<DiceRollerLauncher testID="campaign-dice-roller-open" \/>/);
});
