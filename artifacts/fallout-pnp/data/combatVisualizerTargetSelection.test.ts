import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const modalSource = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');
const dockSource = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');
const tapHandler = modalSource.slice(
  modalSource.indexOf('const onTap ='),
  modalSource.indexOf('const cancelMovement ='),
);

test('ordinary board-token taps focus the HUD without changing calculator roles', () => {
  const ordinarySelection = tapHandler.slice(
    tapHandler.indexOf("recordHudLog(tr('Selected: {0}', nameOf(hit.id)), false);\n      setSelectedId(hit.id);"),
  );
  assert.ok(ordinarySelection, 'the board should retain its normal focused-token selection branch');
  assert.doesNotMatch(ordinarySelection, /p\.onAttackerChange|p\.onDefenderChange/);
});

test('target selection assigns the attacker and defender together only after choosing a defender', () => {
  const defenderStart = tapHandler.indexOf("if (targetingStep === 'defender')");
  const selectedLog = "recordHudLog(tr('Selected: {0}', nameOf(hit.id)), false);";
  const defenderSelection = tapHandler.slice(
    defenderStart,
    tapHandler.indexOf(selectedLog, defenderStart),
  );
  assert.match(defenderSelection, /p\.onAttackerChange\(attackerId\);\s*p\.onDefenderChange\(hit\.id\)/);
  assert.match(defenderSelection, /setSelectedId\(attackerId\)/);

  const initiativeSelection = modalSource.slice(
    modalSource.indexOf('const selectInitiativeCombatant ='),
    modalSource.indexOf('const beginGmTokenMove ='),
  );
  assert.match(
    initiativeSelection,
    /else \{\s*recordHudLog\(tr\('Selected: \{0\}', nameOf\(characterId\)\), false\);\s*\}/,
  );
});

test('out-of-turn target selection warns without changing initiative or remaining AP', () => {
  const targetRequest = modalSource.slice(
    modalSource.indexOf('const requestTargetSelection ='),
    modalSource.indexOf('const profile ='),
  );
  assert.match(targetRequest, /activeId && activeId !== characterId/);
  assert.match(targetRequest, /Initiative will not change, and \{1\} will keep their remaining AP/);
  assert.match(targetRequest, /window\.confirm/);
  assert.match(targetRequest, /LocalizedAlert\.alert/);
});

test('the lower HUD follows focused combatants while keeping attacker-only controls disabled', () => {
  assert.match(modalSource, /const hudCharacter = .*selectedId.*calculatorAttacker/);
  assert.match(modalSource, /attacker=\{hudCharacter\}/);
  assert.match(modalSource, /hasSelectedCharacter=\{!!selectedId\}/);
  assert.match(dockSource, /const isCalculatorAttacker = attacker\?\.id === calculatorAttackerId/);
  assert.match(dockSource, /disabled=\{!canMove \|\| !isCalculatorAttacker\}/);
  assert.match(dockSource, /disabled=\{!isCalculatorAttacker\}/);
  assert.match(dockSource, /HP \{0\}\/\{1\}/);
});

test('clearing board focus hides character controls while keeping the combat log available', () => {
  assert.match(tapHandler, /else \{ setSelectedId\(null\); setObstacleId\(null\); \}/);
  assert.match(tapHandler, /setSelectedId\(null\);\s*setObstacleId\(hit\.id\);/);
  const logStart = dockSource.indexOf('testID="combat-hud-log"');
  const characterControlsStart = dockSource.indexOf('{hasSelectedCharacter ? (');
  assert.ok(logStart >= 0 && characterControlsStart > logStart);
  assert.match(dockSource.slice(characterControlsStart), /testID="combat-hud-token-settings"/);
  assert.match(dockSource.slice(characterControlsStart), /testID="combat-hud-action-controls"/);
});
