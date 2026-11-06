import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const characters = readFileSync(resolve(testDirectory, '../app/(tabs)/characters.tsx'), 'utf8');

test('posture is shown in its own card with the matching rules description', () => {
  assert.doesNotMatch(characters, /ACTIVE COMBAT STATES/);
  assert.doesNotMatch(characters, /Tracked from combat position and ongoing effects/);
  assert.match(characters, /char\.position === 'prone'[\s\S]*positionQuickRule\?\.details\[1\]/);
  assert.match(characters, /char\.position === 'crouching'[\s\S]*positionQuickRule\?\.details\[0\]/);
  assert.match(characters, /testID="character-posture-effects"/);
});
