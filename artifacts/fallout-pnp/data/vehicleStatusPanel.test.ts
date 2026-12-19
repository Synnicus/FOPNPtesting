import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const dock = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');
const visualizer = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');
const panel = readFileSync(resolve(testDirectory, '../components/tactical/VehicleStatusPanel.tsx'), 'utf8');
const characterPanel = readFileSync(resolve(testDirectory, '../components/tactical/CharacterStatusPanel.tsx'), 'utf8');
const crewPanel = readFileSync(resolve(testDirectory, '../components/tactical/CrewPanel.tsx'), 'utf8');

test('vehicle Status button sits beneath its portrait and opens a status popup for the selected vehicle', () => {
  const crewButton = dock.indexOf('testID="combat-hud-vehicle-crew"');
  const statusButton = dock.indexOf('testID="combat-hud-vehicle-status"');
  const portraitPanel = dock.indexOf('testID="combat-hud-selected-character-panel"');
  const vehicleControls = dock.indexOf('testID="combat-hud-vehicle-controls"');
  const vehicleStats = dock.indexOf('testID="combat-hud-vehicle-stats"');
  const centerControls = dock.indexOf('testID="combat-hud-center-controls"');
  assert.ok(portraitPanel >= 0 && portraitPanel < statusButton && statusButton < centerControls);
  assert.ok(vehicleControls < crewButton && crewButton < vehicleStats && vehicleStats < centerControls);
  assert.match(dock.slice(statusButton, centerControls), /width: portraitWidth/);
  assert.match(dock.slice(statusButton, centerControls), /minHeight: desktop \? 30 : 21/);
  assert.match(dock.slice(statusButton), /\{tr\('STATUS'\)\}/);
  assert.match(dock, /width: hasSelectedCharacter \? '100%'/);
  assert.match(visualizer, /'vehicleStatus'/);
  assert.match(visualizer, /tab === 'vehicleStatus'[\s\S]*?<VehicleStatusPanel vehicle=\{hudCharacter\}/);
  assert.match(visualizer, /vehicleStatusPanelOpen=\{tab === 'vehicleStatus'\}/);
  assert.match(visualizer, /onOpenVehicleStatus=\{\(\) => openTab\('vehicleStatus'\)\}/);
  assert.match(panel, /testID="combat-visualizer-close-vehicle-status"/);
  assert.match(panel, /accessibilityLabel=\{tr\('Close vehicle status'\)\}/);
  assert.match(characterPanel, /testID="combat-visualizer-close-character-status"/);
  assert.match(characterPanel, /accessibilityLabel=\{tr\('Close character status'\)\}/);
  assert.match(visualizer, /onClose=\{closeStatusPanel\}/);
  assert.match(visualizer, /const closeStatusPanel = \(\) => \{[\s\S]*?clearTargetSelection\(\);[\s\S]*?setNotice\(''\);[\s\S]*?setTab\(null\);/);
  assert.doesNotMatch(visualizer, /Select a vehicle combatant to view its status/);
  assert.match(visualizer, /tab === 'vehicleStatus' && \(!selectedId \|\| !hudCharacter\?\.vehicle\)/);
  assert.match(visualizer, /tab === 'vehicleStatus' \|\| tab === 'characterStatus'\) closeStatusPanel\(\)/);
});

test('status popups are compact bottom panels with scrollable content', () => {
  assert.match(visualizer, /const statusPanelHeight = Math\.min\(300, Math\.max\(150, Math\.round\(winH \* 0\.24\)\)\)/);
  assert.match(visualizer, /height: isStatusPanel \? statusPanelHeight : undefined/);
  assert.match(visualizer, /justifyContent: 'flex-end'/);
});

test('vehicle crew popup has a top-right close button that closes the panel', () => {
  assert.match(visualizer, /<CrewPanel[\s\S]*?onClose=\{closeStatusPanel\}/);
  assert.match(crewPanel, /<Section[\s\S]*?title=\{tr\('VEHICLE CREW — \{0\}', vehicle\.name\.toUpperCase\(\)\)\}[\s\S]*?action=\{\([\s\S]*?testID="combat-visualizer-close-vehicle-crew"/);
  assert.match(crewPanel, /accessibilityLabel=\{tr\('Close vehicle crew'\)\}/);
  assert.match(crewPanel, /onPress=\{props\.onClose\}/);
  assert.match(crewPanel, /<Feather name="x"/);
});

test('vehicle status shows overall Structure HP and every non-Structure system with its current state', () => {
  assert.match(panel, /resolveVehiclePerformance\(profile\)\.systems/);
  assert.match(panel, /system\.kind === 'structure'/);
  assert.match(panel, /system\.kind !== 'structure'/);
  assert.match(panel, /vehicleSystemStatus\(system\)/);
  assert.match(panel, /currentHp=\{currentHp\}[\s\S]*?maxHp=\{maxHp\}/);
  assert.match(panel, /system\.currentHp[\s\S]*?system\.maxHp/);
  assert.match(panel, /vehicleSystemEffectDescription\(system\)/);
  assert.match(panel, /testID="combat-visualizer-vehicle-overall-health"/);
});
