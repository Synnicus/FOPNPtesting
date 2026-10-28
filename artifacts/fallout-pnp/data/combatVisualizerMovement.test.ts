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
  const start = visualizer.lastIndexOf('<TacticalHeaderIconButton', visualizer.indexOf('testID="combat-initiative-tracker-open"'));
  const end = visualizer.indexOf('/>', start);
  assert.ok(start >= 0 && end > start);
  const button = visualizer.slice(start, end);
  const headerTitle = visualizer.indexOf("tr('COMBAT VISUALIZER')");
  const returnButton = visualizer.indexOf('testID="combat-visualizer-return-to-calculator"');
  const initiativeStrip = visualizer.indexOf('minHeight: mobileLandscape ? 50 : 88, borderBottomWidth: 1');
  assert.ok(headerTitle < start && start < returnButton);
  assert.ok(start < initiativeStrip);
  assert.match(button, /TacticalHeaderIconButton/);
  assert.match(button, /icon="clock"/);
  assert.match(button, /compact=\{mobileLandscape\}/);
  assert.match(button, /active=\{initiativePopupOpen\}/);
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

test('calculator has a fixed header with controls aligned to the visualizer header', () => {
  const headerStart = mainScreen.indexOf('testID="combat-calculator-header"');
  const scrollStart = mainScreen.indexOf('<ScrollView', headerStart);
  assert.ok(headerStart >= 0 && scrollStart > headerStart, 'calculator header should sit outside the scrolling content');
  const header = mainScreen.slice(headerStart, scrollStart);
  assert.match(header, /paddingHorizontal: mobileWebLandscape \? 7 : 10/);
  assert.match(header, /paddingBottom: mobileWebLandscape \? 4 : 6/);
  assert.match(header, /borderBottomColor: colors\.border/);
  assert.match(header, /COMBAT CALCULATOR/);
  assert.match(header, /letterSpacing: 1\.4/);
  const trackerTestId = mainScreen.indexOf('testID="initiative-round-tracker-toggle"');
  const trackerStart = mainScreen.lastIndexOf('<TacticalHeaderIconButton', trackerTestId);
  const trackerEnd = mainScreen.indexOf('/>', trackerStart);
  const visualizerTestId = mainScreen.indexOf('testID="open-combat-visualizer"');
  const visualizerButtonStart = mainScreen.lastIndexOf('<TacticalHeaderIconButton', visualizerTestId);
  const visualizerButtonEnd = mainScreen.indexOf('/>', visualizerButtonStart);
  assert.ok(trackerStart >= 0 && visualizerButtonStart > trackerStart);
  const trackerButton = mainScreen.slice(trackerStart, trackerEnd);
  const visualizerButton = mainScreen.slice(visualizerButtonStart, visualizerButtonEnd);
  assert.ok(trackerStart < visualizerButtonStart, 'round tracker should appear before the visualizer button');
  assert.match(trackerButton, /TacticalHeaderIconButton/);
  assert.match(trackerButton, /icon="clock"/);
  assert.match(trackerButton, /compact=\{mobileWebLandscape\}/);
  assert.match(visualizerButton, /TacticalHeaderIconButton/);
  assert.match(visualizerButton, /icon="image"/);
  assert.match(visualizerButton, /compact=\{mobileWebLandscape\}/);
  assert.match(tacticalUI, /width: size,\s*height: size/);
  assert.match(tacticalUI, /const size = compact \? 30 : 36/);
  assert.match(tacticalUI, /<Feather name=\{icon\} size=\{20\} color=\{tint\}/);
  assert.match(visualizer, /icon="calculator"[\s\S]*?testID="combat-visualizer-return-to-calculator"/);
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
  const start = visualizer.lastIndexOf('<TacticalHeaderIconButton', visualizer.indexOf('testID="combat-visualizer-return-to-calculator"'));
  const end = visualizer.indexOf('/>', start);
  assert.ok(start >= 0 && end > start);
  const returnButton = visualizer.slice(start, end);
  assert.match(returnButton, /onPress=\{closeBoard\}/);
  assert.match(returnButton, /icon="calculator"/);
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
