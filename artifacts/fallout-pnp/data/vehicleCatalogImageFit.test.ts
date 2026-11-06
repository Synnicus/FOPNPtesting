import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const equipment = readFileSync(resolve(testDirectory, '../app/(tabs)/equipment.tsx'), 'utf8');
const characters = readFileSync(resolve(testDirectory, '../app/(tabs)/characters.tsx'), 'utf8');

test('vehicle catalog artwork preserves proportions and uses the character-card portrait fit', () => {
  const fallback = equipment.match(/function VehicleCategoryFallbackArtwork[\s\S]*?\n}\n/)?.[0];
  assert.ok(fallback);
  assert.match(fallback, /preserveAspectRatio="xMidYMid meet"/);
  assert.match(fallback, /rotate\(90\)/);
  assert.doesNotMatch(fallback, /preserveAspectRatio="none"|scale\([^)]*\s/);
  assert.match(equipment, /fit=\{vehicle\.portraitFit \?\? 'cover'\}/);
  assert.match(characters, /fit=\{character\.portraitFit \?\? 'cover'\}/);
});
