import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS } from './battlefieldTerrainPresets.ts';
import { BUILT_IN_ENCOUNTER_PRESETS } from './builtInEncounterPresets.ts';
import { isEncounterPreset } from './encounterPresets.ts';
import { createTacticalBoard, isTacticalBoard } from './tacticalBoard.ts';

const controls = readFileSync(new URL('../components/EncounterPresetControls.tsx', import.meta.url).pathname, 'utf8');
const settingsPanel = readFileSync(new URL('../components/tactical/SettingsPanel.tsx', import.meta.url).pathname, 'utf8');
const combatVisualizer = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url).pathname, 'utf8');
const terrainAsset = readFileSync(new URL('../components/tactical/terrainAsset.ts', import.meta.url).pathname, 'utf8');
const board2d = readFileSync(new URL('../components/tactical/BoardCanvas.tsx', import.meta.url).pathname, 'utf8');
const board3d = readFileSync(new URL('../components/tactical/Board3DCanvas.tsx', import.meta.url).pathname, 'utf8');

test('all three built-in battlefield templates have valid portable board terrain IDs', () => {
  assert.deepEqual(BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS.map(preset => preset.id), [
    'cracked-desert',
    'blasted-city',
    'irradiated-swamp',
  ]);
  assert.match(BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS[1].description, /roads/i);
  assert.match(BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS[2].description, /radioactive barrels/i);

  for (const preset of BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS) {
    assert.equal(isTacticalBoard({ ...createTacticalBoard(), terrainPresetId: preset.id }), true);
  }
  assert.equal(isTacticalBoard({ ...createTacticalBoard(), terrainPresetId: 'unknown' }), false);
});

test('the GM Encounters panel receives exportable, complete presets for every built-in play-space', () => {
  assert.deepEqual(BUILT_IN_ENCOUNTER_PRESETS.map(preset => preset.name), [
    'Cracked Desert',
    'Blasted-Out City',
    'Irradiated Swamp',
  ]);
  assert.equal(BUILT_IN_ENCOUNTER_PRESETS.every(isEncounterPreset), true);
  assert.deepEqual(
    BUILT_IN_ENCOUNTER_PRESETS.map(preset => preset.map.board.terrainPresetId),
    ['cracked-desert', 'blasted-city', 'irradiated-swamp'],
  );
  assert.deepEqual(
    BUILT_IN_ENCOUNTER_PRESETS.map(preset => preset.map.board.backgroundSceneryId),
    ['layered-rolling-hills', 'blasted-out-city', 'irradiated-swamp-dead-woods'],
  );
});

test('battlefield templates create campaign maps and render the bundled ground in both board views', () => {
  assert.match(controls, /testID=\{`battlefield-template-\$\{preset\.id\}`\}/);
  assert.match(controls, /app\.createTacticalMap\(mapName\)/);
  assert.match(controls, /terrainPresetId: preset\.id/);
  assert.match(controls, /backgroundSceneryId: defaultBackgroundSceneryForTerrain\(preset\.id\)/);
  assert.match(terrainAsset, /combat-city-ruins\.jpg/);
  assert.match(terrainAsset, /combat-irradiated-swamp\.jpg/);
  assert.match(terrainAsset, /cracked-desert/);
  assert.match(board2d, /tacticalTerrainAsset\(board\.terrainPresetId\)/);
  assert.match(board3d, /tacticalTerrainAsset\(board\.terrainPresetId\)/);
});

test('background scenery selection persists through Encounter Settings into the shared 3D board', () => {
  assert.match(settingsPanel, /testID="combat-background-scenery-open"/);
  assert.match(settingsPanel, /SELECT BACKGROUND SCENERY/);
  assert.match(settingsPanel, /combat-background-scenery-option-\$\{preset\.id\}/);
  assert.ok(
    settingsPanel.indexOf('testID="combat-background-scenery-open"')
      > settingsPanel.indexOf('testID="combat-map-skybox-toggle"'),
    'the scenery selector sits directly after the skybox switch',
  );
  assert.match(settingsPanel, /disabled={!skyboxEnabled \|\| props\.isGM === false}/);
  assert.match(settingsPanel, /backgroundSceneryId: preset\.id/);
  assert.match(combatVisualizer, /<SettingsPanel[\s\S]*?board=\{board\}[\s\S]*?update=\{/);
  assert.match(board3d, /backgroundSceneryId: board\.backgroundSceneryId/);
  assert.match(board3d, /terrainPresetId: board\.terrainPresetId/);
});

test('the Encounters panel offers confirmed load, copy, and standalone export for each built-in', () => {
  assert.match(controls, /testID="built-in-encounter-presets"/);
  assert.match(controls, /testID=\{`built-in-encounter-load-\$\{preset\.id\}`\}/);
  assert.match(controls, /dialog\.confirm\(\s*'Load built-in encounter\?'/);
  assert.match(controls, /app\.loadEncounterPreset\(preset, 'replace'\)/);
  assert.match(controls, /testID=\{`built-in-encounter-copy-\$\{preset\.id\}`\}/);
  assert.match(controls, /app\.storeEncounterPreset\(\{/);
  assert.match(controls, /testID=\{`built-in-encounter-export-\$\{preset\.id\}`\}/);
  assert.match(controls, /onPress=\{\(\) => void exportPreset\(preset\)\}/);
  assert.match(controls, /BUILT-IN/);
});
