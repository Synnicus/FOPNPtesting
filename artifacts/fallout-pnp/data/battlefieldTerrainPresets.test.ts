import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS } from './battlefieldTerrainPresets.ts';
import { createTacticalBoard, isTacticalBoard } from './tacticalBoard.ts';

const controls = readFileSync(new URL('../components/EncounterPresetControls.tsx', import.meta.url).pathname, 'utf8');
const terrainAsset = readFileSync(new URL('../components/tactical/terrainAsset.ts', import.meta.url).pathname, 'utf8');
const board2d = readFileSync(new URL('../components/tactical/BoardCanvas.tsx', import.meta.url).pathname, 'utf8');
const board3d = readFileSync(new URL('../components/tactical/Board3DCanvas.tsx', import.meta.url).pathname, 'utf8');

test('the city and irradiated swamp templates have valid portable board terrain IDs', () => {
  assert.deepEqual(BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS.map(preset => preset.id), [
    'blasted-city',
    'irradiated-swamp',
  ]);
  assert.match(BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS[0].description, /roads/i);
  assert.match(BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS[1].description, /radioactive barrels/i);

  for (const preset of BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS) {
    assert.equal(isTacticalBoard({ ...createTacticalBoard(), terrainPresetId: preset.id }), true);
  }
  assert.equal(isTacticalBoard({ ...createTacticalBoard(), terrainPresetId: 'unknown' }), false);
});

test('battlefield templates create campaign maps and render the bundled ground in both board views', () => {
  assert.match(controls, /testID=\{`battlefield-template-\$\{preset\.id\}`\}/);
  assert.match(controls, /app\.createTacticalMap\(mapName\)/);
  assert.match(controls, /terrainPresetId: preset\.id/);
  assert.match(terrainAsset, /combat-city-ruins\.jpg/);
  assert.match(terrainAsset, /combat-irradiated-swamp\.jpg/);
  assert.match(board2d, /tacticalTerrainAsset\(board\.terrainPresetId\)/);
  assert.match(board3d, /tacticalTerrainAsset\(board\.terrainPresetId\)/);
});
