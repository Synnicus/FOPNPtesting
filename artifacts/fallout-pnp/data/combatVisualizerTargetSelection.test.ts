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
  const turnOrderGuard = modalSource.slice(
    modalSource.indexOf('const withTurnOrderWarning ='),
    modalSource.indexOf('const requestTargetSelection ='),
  );
  assert.match(turnOrderGuard, /initiativeOrderActive \|\| activeId === characterId \|\| outOfTurnApprovedId === characterId/);
  assert.match(turnOrderGuard, /Acting with \{0\} while \{1\} has the active turn/);
  assert.match(turnOrderGuard, /Initiative will not change, and \{1\} will keep their remaining AP/);
  assert.match(turnOrderGuard, /window\.confirm/);
  assert.match(turnOrderGuard, /LocalizedAlert\.alert/);
  assert.match(modalSource, /const requestTargetSelection =[\s\S]*?withTurnOrderWarning\(characterId, \(\) => beginDefenderSelection\(characterId\)\)/);
});

test('the lower HUD opens actions and movement for the selected character', () => {
  assert.match(modalSource, /const hudCharacter = .*selectedId.*calculatorAttacker/);
  assert.match(modalSource, /attacker=\{hudCharacter\}/);
  assert.match(modalSource, /hasSelectedCharacter=\{!!selectedId\}/);
  assert.match(modalSource, /const movementActorId = movementCharacterId \?\? selectedId \?\? p\.attackerId/);
  assert.match(modalSource, /p\.onAttackerChange\(characterId\);[\s\S]*?setPopup\('actions'\)/);
  assert.match(dockSource, /disabled=\{!canMove\}/);
  assert.match(dockSource, /disabled=\{!attacker \|\| isVehicle \|\| !!attacker\.combatDevice\}/);
  assert.match(dockSource, /HP \{0\}\/\{1\}/);
});

test('the visualizer does not require tracked initiative for immediate character actions', () => {
  const skillHandler = readFileSync(resolve(testDirectory, '../app/(tabs)/index.tsx'), 'utf8');
  const resolutionHandler = skillHandler.slice(
    skillHandler.indexOf('const handleCombatSkillResolution ='),
    skillHandler.indexOf('const handleCancelCombatSkillAction ='),
  );
  assert.doesNotMatch(resolutionHandler, /else if \(!combatActive\)/);
  assert.match(resolutionHandler, /Timed skill AP and round duration require tracked combat/);
  assert.match(skillHandler, /const canResolveOutcome = isCompletion \|\| canStart \|\| \(!delayedHealStart && isUnconscious && !!actor && !!target\)/);
});

test('clearing board focus hides character controls while keeping the combat log available', () => {
  assert.match(tapHandler, /else \{\s*setSelectedId\(null\);\s*setTargetDistanceDismissed\(true\);\s*clearTargetSelection\(\);\s*setObstacleId\(null\);\s*setNotice\(''\);[\s\S]*?if \(tab === 'vehicleStatus' \|\| tab === 'characterStatus'\) closeStatusPanel\(\);\s*else if \(tab === 'token'\) setTab\(null\);\s*\}/);
  assert.match(tapHandler, /setSelectedId\(null\);\s*setTargetDistanceDismissed\(true\);\s*clearTargetSelection\(\);\s*setObstacleId\(hit\.id\);/);
  const logStart = dockSource.indexOf('testID="combat-hud-log"');
  const characterControlsStart = dockSource.indexOf('{hasSelectedCharacter ? (');
  assert.ok(logStart >= 0 && characterControlsStart > logStart);
  assert.match(dockSource.slice(characterControlsStart), /testID="combat-hud-token-settings"/);
  assert.match(dockSource.slice(characterControlsStart), /testID="combat-hud-action-controls"/);
});
