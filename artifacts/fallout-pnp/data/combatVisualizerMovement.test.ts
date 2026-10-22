import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const visualizer = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');
const dock = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');
const settings = readFileSync(resolve(testDirectory, '../components/tactical/SettingsPanel.tsx'), 'utf8');
const mainScreen = readFileSync(resolve(testDirectory, '../app/(tabs)/index.tsx'), 'utf8');

test('visualizer movement previews hover/tap paths in both board renderers and confirms or cancels at the HUD', () => {
  assert.equal((visualizer.match(/onHover=\{movementMode/g) ?? []).length, 2);
  assert.match(visualizer, /movement-confirmation-panel/);
  assert.match(visualizer, /ConfirmMovement|confirmMovement/);
  assert.match(dock, /testID="combat-hud-move"/);
  assert.match(dock, /AP AFTER MOVE/);
  assert.match(visualizer, /cameraControlsEnabled = !pendingPlacement && !movementMode/);
});

test('obstacle placement has its own toolbar panel directly after combatant placement', () => {
  const placeIndex = visualizer.indexOf("{ t: 'place', icon: 'user-plus', label: 'PLACE COMBATANT' }");
  const obstacleIndex = visualizer.indexOf("{ t: 'obstacles', icon: 'image', label: 'OBSTACLE STICKERS' }");
  assert.ok(placeIndex >= 0 && obstacleIndex > placeIndex);
  assert.match(visualizer, /<ObstaclePanel board=/);
  assert.doesNotMatch(settings, /OBSTACLE STICKERS|UPLOAD OBSTACLE/);
});

test('regular movement is no longer in the simplified Actions popup, but remains in the full calculator', () => {
  const start = mainScreen.indexOf('const apActionsPopup');
  const end = mainScreen.indexOf('\n  const ', start + 1);
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(mainScreen.slice(start, end), /MOVE 1 HEX/);
  assert.match(mainScreen, /MOVE 1 HEX/);
});
