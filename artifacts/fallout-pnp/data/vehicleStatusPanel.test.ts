import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const dock = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');
const visualizer = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');
const panel = readFileSync(resolve(testDirectory, '../components/tactical/VehicleStatusPanel.tsx'), 'utf8');

test('vehicle Status button sits beside Crew and opens a status popup for the selected vehicle', () => {
  const crewButton = dock.indexOf('testID="combat-hud-vehicle-crew"');
  const statusButton = dock.indexOf('testID="combat-hud-vehicle-status"');
  assert.ok(crewButton >= 0 && statusButton > crewButton);
  assert.match(dock.slice(statusButton), /\{tr\('STATUS'\)\}/);
  assert.match(dock, /width: hasSelectedCharacter \? '100%'/);
  assert.match(visualizer, /'vehicleStatus'/);
  assert.match(visualizer, /tab === 'vehicleStatus'[\s\S]*?<VehicleStatusPanel vehicle=\{hudCharacter\}/);
  assert.match(visualizer, /vehicleStatusPanelOpen=\{tab === 'vehicleStatus'\}/);
  assert.match(visualizer, /onOpenVehicleStatus=\{\(\) => openTab\('vehicleStatus'\)\}/);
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
