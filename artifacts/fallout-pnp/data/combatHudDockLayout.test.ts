import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const dock = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');
const modal = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');

test('combat log stays in its old position with no selection and moves under the selected portrait', () => {
  const unselectedLog = dock.indexOf('showLogButton && !hasSelectedCharacter');
  const portraitPanel = dock.indexOf('testID="combat-hud-selected-character-panel"');
  const characterStatus = dock.indexOf('testID="combat-hud-character-status"');
  const vehicleStatus = dock.indexOf('testID="combat-hud-vehicle-status"');
  const selectedLog = dock.indexOf('showLogButton && hasSelectedCharacter');
  const centerControls = dock.indexOf('testID="combat-hud-center-controls"');

  assert.ok(unselectedLog >= 0 && unselectedLog < portraitPanel);
  assert.ok(portraitPanel < characterStatus && characterStatus < vehicleStatus);
  assert.ok(vehicleStatus < selectedLog && selectedLog < centerControls);
  assert.match(dock.slice(selectedLog, centerControls), /compactLabel/);
  assert.match(dock.slice(selectedLog, centerControls), /buttonWidth=\{portraitWidth\}/);
  assert.match(dock, /minHeight: compactLabel \? 21/);
  assert.match(dock, /\{tr\('LOG'\)\}/);
  assert.match(dock, /Feather name="book-open" size=\{compact \? 10 : 12\}/);
  assert.match(dock, /testID="combat-hud-character-utility-buttons"[\s\S]*?justifyContent: 'flex-end'/);
  assert.match(dock, /testID="combat-hud-selected-character-panel"[\s\S]*?justifyContent: 'space-between'/);
  assert.match(dock, /size=\{portraitDisplayHeight\}/);
  assert.match(dock, /portraitSlotHeight,[\s\S]*?portraitWidth \* 1\.25/);
  assert.match(modal, /showLogButton=\{!floatingHud \|\| !!selectedId\}/);
  assert.match(modal, /!calc && floatingHud && !selectedId/);
  assert.match(modal, /floatingHudLogLeft = floatingHudLeft \+ 1 \+ 6 \+ \(floatingHudPortraitWidth - 40\) \/ 2/);
  assert.match(modal, /floatingHudLogBottom = floatingHudBottom \+ 5/);
  assert.match(modal, /left: floatingHudLogLeft/);
  assert.match(modal, /bottom: floatingHudLogBottom/);
});

test('floating lower controls fit within the viewport and reserve more width for AP and weapons', () => {
  assert.match(modal, /Math\.max\(0, landscapeContentWidth - 16\)/);
  assert.match(modal, /Math\.min\([\s\S]*?mobileLandscape \? landscapeDockWidth : 440,[\s\S]*?Math\.max\(0, landscapeContentWidth - 16\)/);
  assert.match(dock, /Math\.min\(136, Math\.max\(72, Math\.round\(viewportWidth \* 0\.21\)\)\)/);
});
