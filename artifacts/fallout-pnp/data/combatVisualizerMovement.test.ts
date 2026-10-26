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
  assert.match(visualizer, /const cameraControlsEnabled = !gmTokenMoveId && !movementMode && !targetingStep/);
});

test('obstacle placement has its own toolbar panel directly after combatant placement', () => {
  assert.match(visualizer, /icon="shield" a11y=\{tr\('OBSTACLES'\)\} active=\{tab === 'obstacles'\}/);
  assert.doesNotMatch(visualizer, /t: 'obstacles'.*OBSTACLE STICKERS/);
  assert.match(visualizer, /<ObstaclePanel board=/);
  assert.match(visualizer, /onPress=\{\(\) => openTab\('obstacles'\)\}/);
  assert.doesNotMatch(settings, /OBSTACLE|UPLOAD IMAGE/);
});

test('initiative tracker control is visibly button-shaped and highlights its open state', () => {
  const start = visualizer.indexOf('testID="combat-initiative-tracker-open"');
  const end = visualizer.indexOf('</Touch>', start);
  assert.ok(start >= 0 && end > start);
  const button = visualizer.slice(start, end);
  assert.match(button, /borderWidth:\s*1/);
  assert.match(button, /borderRadius:\s*8/);
  assert.match(button, /initiativePopupOpen \? c\.primary : c\.border/);
});

test('obstacle rules default off, expose independent movement, sight, cover, and custom-cell controls', () => {
  const obstaclePanel = readFileSync(resolve(testDirectory, '../components/tactical/ObstaclePanel.tsx'), 'utf8');
  const tacticalBoard = readFileSync(resolve(testDirectory, './tacticalBoard.ts'), 'utf8');
  assert.match(obstaclePanel, /blocksMovement: false, blocksSight: false, providesCover: false/);
  assert.match(obstaclePanel, /BLOCK MOVEMENT/);
  assert.match(obstaclePanel, /BLOCK SIGHT/);
  assert.match(obstaclePanel, /MARK AS COVER/);
  assert.match(obstaclePanel, /EDIT OCCUPIED CELLS/);
  assert.match(tacticalBoard, /boardSightline/);
  assert.match(tacticalBoard, /movementObstacleOnPath/);
  assert.match(mainScreen, /Line of sight is blocked by/);
  assert.match(mainScreen, /Marked board cover on line · adjust this value manually/);
});

test('regular movement is no longer in the simplified Actions popup, but remains in the full calculator', () => {
  const start = mainScreen.indexOf('const apActionsPopup');
  const end = mainScreen.indexOf('\n  const ', start + 1);
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(mainScreen.slice(start, end), /MOVE 1 HEX/);
  assert.match(mainScreen, /MOVE 1 HEX/);
});
