import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const visualizer = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');
const tacticalUI = readFileSync(resolve(testDirectory, '../components/tactical/ui.tsx'), 'utf8');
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
  assert.match(visualizer, /<ObstaclePanel\b/);
  assert.match(visualizer, /onPress=\{\(\) => openTab\('obstacles'\)\}/);
  assert.doesNotMatch(settings, /OBSTACLE|UPLOAD IMAGE/);
});

test('initiative tracker is a clock icon in the visualizer header and highlights its open state', () => {
  const start = visualizer.indexOf('testID="combat-initiative-tracker-open"');
  const end = visualizer.indexOf('</Touch>', start);
  assert.ok(start >= 0 && end > start);
  const button = visualizer.slice(start, end);
  const headerTitle = visualizer.indexOf("tr('COMBAT VISUALIZER')");
  const returnButton = visualizer.indexOf('testID="combat-visualizer-return-to-calculator"');
  const initiativeStrip = visualizer.indexOf('minHeight: mobileLandscape ? 50 : 88, borderBottomWidth: 1');
  assert.ok(headerTitle < start && start < returnButton);
  assert.ok(start < initiativeStrip);
  assert.match(button, /Feather name="clock" size=\{20\}/);
  assert.match(button, /borderWidth:\s*1/);
  assert.match(button, /borderRadius:\s*8/);
  assert.match(button, /initiativePopupOpen \? c\.primary : c\.border/);
});

test('combatant placement controls use the player-facing character label', () => {
  assert.match(visualizer, /label: 'PLACE CHARACTER'/);
  assert.match(visualizer, /tr\('PLACE CHARACTER'\)/);
  assert.doesNotMatch(visualizer, /PLACE COMBATANT/);
});

test('existing-character placement directs users to the Characters menu', () => {
  assert.match(visualizer, /tr\('Place an existing character from the characters menu\.'\)/);
  assert.doesNotMatch(visualizer, /Choose an existing combatant\./);
});

test('map configuration panel uses the concise settings heading', () => {
  assert.match(visualizer, /tr\('MAP SETTINGS'\)/);
  assert.doesNotMatch(visualizer, /MAP & GRID CONTROLS/);
});

test('calculator header uses compact title and icon controls matching the visualizer header', () => {
  assert.match(mainScreen, /fontSize: mobileWebLandscape \? 10 : 11, fontWeight: '900'.*letterSpacing: mobileWebLandscape \? 0\.7 : 1\.4/);
  const trackerStart = mainScreen.indexOf('testID="initiative-round-tracker-toggle"');
  const trackerEnd = mainScreen.indexOf('</TouchableOpacity>', trackerStart);
  assert.ok(trackerStart >= 0 && trackerEnd > trackerStart);
  const trackerButton = mainScreen.slice(trackerStart, trackerEnd);
  assert.match(trackerButton, /width: mobileWebLandscape \? 30 : 36, height: mobileWebLandscape \? 30 : 36/);
  assert.match(trackerButton, /borderColor: colors\.primary/);
  assert.match(trackerButton, /Feather name="clock" size=\{mobileWebLandscape \? 18 : 20\} color=\{colors\.primary\}/);
  assert.doesNotMatch(trackerButton, /<Text/);
  const visualizerButtonStart = mainScreen.indexOf('testID="open-combat-visualizer"');
  const visualizerButtonEnd = mainScreen.indexOf('</TouchableOpacity>', visualizerButtonStart);
  const visualizerButton = mainScreen.slice(visualizerButtonStart, visualizerButtonEnd);
  assert.ok(trackerStart < visualizerButtonStart, 'round tracker should appear before the visualizer button');
  assert.match(visualizerButton, /width: mobileWebLandscape \? 30 : 36, height: mobileWebLandscape \? 30 : 36/);
  assert.match(visualizerButton, /Feather name="image" size=\{mobileWebLandscape \? 18 : 20\}/);
});

test('combat visualizer spawn button uses a car icon and opens the vehicle spawn panel', () => {
  assert.match(visualizer, /t: 'spawn', icon: 'car', label: 'SPAWN'/);
  assert.match(tacticalUI, /icon === 'car'\s*\? <MaterialCommunityIcons name="car"/);
  assert.match(visualizer, /tab === 'spawn' \? <SpawnPanel/);
});

test('initiative tracker popup starts directly below the tracker bar', () => {
  const start = visualizer.indexOf('testID="combat-initiative-tracker-popup"');
  const end = visualizer.indexOf('</View>', start);
  assert.ok(start >= 0 && end > start);
  const popup = visualizer.slice(start, end);
  assert.match(popup, /top: mobileLandscape \? topPad \+ 92 : topPad \+ 135/);
  assert.match(popup, /justifyContent: 'flex-start'/);
  assert.match(popup, /paddingTop: 0/);
});

test('visualizer calculator icon closes the board and returns to the existing calculator', () => {
  const start = visualizer.indexOf('testID="combat-visualizer-return-to-calculator"');
  const end = visualizer.indexOf('</Touch>', start);
  assert.ok(start >= 0 && end > start);
  const returnButton = visualizer.slice(start, end);
  assert.match(returnButton, /onPress=\{closeBoard\}/);
  assert.match(returnButton, /MaterialCommunityIcons name="calculator"/);
  const mapMenuStart = visualizer.indexOf("{mapMenuOpen ?");
  const mapMenuEnd = visualizer.indexOf('testID="combat-visualizer-return-to-calculator"', mapMenuStart);
  assert.doesNotMatch(visualizer.slice(mapMenuStart, mapMenuEnd), /icon="calculator"/);
  assert.match(mainScreen, /onClose=\{\(\) => \{ setShowBoard\(false\); setUseBoardRange\(false\); \}\}/);
});

test('obstacle rules default off, expose independent movement, sight, cover, and custom-cell controls', () => {
  const obstaclePanel = readFileSync(resolve(testDirectory, '../components/tactical/ObstaclePanel.tsx'), 'utf8');
  const obstacleEditor = readFileSync(resolve(testDirectory, '../components/tactical/ObstacleEditorPopup.tsx'), 'utf8');
  const obstacleLibrary = readFileSync(resolve(testDirectory, '../components/tactical/ObstacleLibraryManager.tsx'), 'utf8');
  const tacticalBoard = readFileSync(resolve(testDirectory, './tacticalBoard.ts'), 'utf8');
  assert.match(obstaclePanel, /OBSTACLE LIBRARY/);
  assert.doesNotMatch(obstaclePanel, /OBSTACLE EDITOR/);
  assert.match(obstacleEditor, /BLOCK MOVEMENT/);
  assert.match(obstacleEditor, /BLOCK LINE OF SIGHT/);
  assert.match(obstacleEditor, /COUNTS AS COVER/);
  assert.match(obstacleEditor, /DIFFICULT TERRAIN/);
  assert.match(obstacleEditor, /EDIT AFFECTED HEXES/);
  assert.match(obstacleEditor, /MOVE ON MAP/);
  assert.match(obstacleEditor, /obstacle-editor-popup/);
  assert.match(obstacleLibrary, /PREMADE OBSTACLES/);
  assert.match(obstacleLibrary, /RESTORE PREMADE/);
  assert.match(visualizer, /app\.obstacleLibrary/);
  assert.match(visualizer, /hit\?\.kind === 'obstacle'/);
  assert.match(visualizer, /<ObstacleEditorPopup/);
  assert.doesNotMatch(visualizer, /obstacleDragEnabled|onObstacleDrop/);
  assert.match(visualizer, /const cameraControlsEnabled = !gmTokenMoveId && !movementMode && !targetingStep/);
  assert.match(tacticalBoard, /export function isObstacleLibrary/);
  assert.match(tacticalBoard, /obstacle\.difficultTerrain/);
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
