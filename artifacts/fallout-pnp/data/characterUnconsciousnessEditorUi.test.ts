import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const characters = readFileSync(resolve(testDirectory, '../app/(tabs)/characters.tsx'), 'utf8');
const conditionsStart = characters.indexOf('testID="character-toggle-unconscious"');
const activeEffectsStart = characters.indexOf('{/* ── ACTIVE EFFECTS ── */}', conditionsStart);
const unconsciousnessTitle = characters.indexOf('>Unconsciousness</Text>', activeEffectsStart);
const durationControlsStart = characters.indexOf('testID="character-unconscious-rounds-decrease"', unconsciousnessTitle);
const unconsciousnessCard = characters.slice(unconsciousnessTitle, characters.indexOf('testID="character-active-alcohol"', durationControlsStart));

test('unconsciousness round controls live inside its Active Effects card', () => {
  assert.ok(conditionsStart >= 0 && activeEffectsStart > conditionsStart);
  assert.ok(unconsciousnessTitle > activeEffectsStart);
  assert.ok(durationControlsStart > unconsciousnessTitle);
  assert.doesNotMatch(characters.slice(conditionsStart, activeEffectsStart), /character-unconscious-rounds-/);
  assert.match(unconsciousnessCard, /character-unconscious-rounds-decrease/);
  assert.match(unconsciousnessCard, /character-unconscious-rounds-value/);
  assert.match(unconsciousnessCard, /character-unconscious-rounds-increase/);
});
