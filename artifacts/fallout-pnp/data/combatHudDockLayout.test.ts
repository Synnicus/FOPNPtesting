import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const dock = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');
const modal = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');

test('horizontal HUD splits the compact combat-log readout from the portrait and status controls', () => {
  const unselectedLog = dock.indexOf('showLogButton && !hasSelectedCharacter');
  const portraitPanel = dock.indexOf('testID="combat-hud-selected-character-panel"');
  const characterStatus = dock.indexOf('testID="combat-hud-character-status"');
  const vehicleStatus = dock.indexOf('testID="combat-hud-vehicle-status"');
  const centerControls = dock.indexOf('testID="combat-hud-center-controls"');

  assert.ok(unselectedLog >= 0 && unselectedLog < portraitPanel);
  assert.ok(portraitPanel < characterStatus && characterStatus < vehicleStatus && vehicleStatus < centerControls);
  assert.match(dock, /horizontalLayout \? 'row' : 'column'/);
  assert.match(dock, /horizontalLayout && showLogButton[\s\S]*?miniature[\s\S]*?buttonWidth=\{horizontalLogSize\}/);
  assert.match(dock, /showLogButton && hasSelectedCharacter && !horizontalLayout/);
  assert.match(dock, /visibleEntries = logEntries\.slice\(-3\)/);
  assert.match(dock, /testID="combat-hud-log-readout"/);
  assert.match(dock, /numberOfLines=\{2\}/);
  assert.match(dock, /height: miniature \? resolvedWidth/);
  assert.match(dock, /minHeight: compactLabel \? 21/);
  assert.match(dock, /\{tr\('LOG'\)\}/);
  assert.match(dock, /Feather name="book-open" size=\{compact \? 10 : 12\}/);
  assert.match(dock, /testID="combat-hud-character-utility-buttons"[\s\S]*?justifyContent: 'flex-end'/);
  assert.match(dock, /horizontalCharacterPanelWidth = horizontalLayout[\s\S]*?horizontalLogSize = horizontalLayout/);
  assert.match(dock, /size=\{portraitDisplayHeight\}/);
  assert.match(dock, /portraitSlotHeight,[\s\S]*?portraitWidth \* 1\.25/);
  assert.match(modal, /horizontalLayout=\{horizontalLayout\}/);
  assert.match(modal, /horizontalLayoutWidth=\{floatingHud \? floatingHudWidth : landscapeContentWidth\}/);
  assert.match(modal, /showLogButton=\{!floatingHud \|\| !!selectedId\}/);
  assert.match(modal, /!calc && floatingHud && !selectedId/);
  assert.match(modal, /floatingHudLogLeft = mobileLandscape[\s\S]*?floatingHudLeft \+ 6/);
  assert.match(modal, /floatingHudLogSize = Math\.min\(130, Math\.max\(80, Math\.round\(floatingHudWidth \* 0\.28\)\)\)/);
  assert.match(modal, /floatingHudLogBottom = floatingHudBottom \+ 5/);
  assert.match(modal, /left: floatingHudLogLeft/);
  assert.match(modal, /bottom: floatingHudLogBottom/);
  assert.match(modal, /miniature=\{mobileLandscape\}/);
  assert.match(modal, /buttonWidth=\{mobileLandscape \? floatingHudLogSize : undefined\}/);
});

test('horizontal combat controls remove AP and HP bars, align weapon rows right, and preserve the right action group', () => {
  assert.match(modal, /Math\.max\(0, landscapeContentWidth - 16\)/);
  assert.match(modal, /Math\.min\([\s\S]*?mobileLandscape \? landscapeDockWidth : 440,[\s\S]*?Math\.max\(0, landscapeContentWidth - 16\)/);
  assert.match(dock, /Math\.min\(136, Math\.max\(72, Math\.round\(viewportWidth \* 0\.21\)\)\)/);
  assert.match(dock, /\{!horizontalLayout \? <View style=\{\{ gap: 3 \}\}>/);
  assert.match(dock, /justifyContent: horizontalLayout \? 'flex-start' : 'center'/);
  assert.equal((dock.match(/justifyContent: horizontalLayout \? 'flex-end' : 'flex-start'/g) ?? []).length, 2);
  assert.match(dock, /testID="combat-hud-center-controls"[\s\S]*?testID="combat-hud-action-controls"/);
});
