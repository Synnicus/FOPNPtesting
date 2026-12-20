import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const modalSource = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');
const dockSource = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');
const contextSource = readFileSync(resolve(testDirectory, '../context/AppContext.tsx'), 'utf8');
const board2DSource = readFileSync(resolve(testDirectory, '../components/tactical/BoardCanvas.tsx'), 'utf8');
const board3DSource = readFileSync(resolve(testDirectory, '../components/tactical/Board3DCanvas.tsx'), 'utf8');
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

test('targeting mode ignores empty map taps and has an explicit cancel control', () => {
  assert.match(tapHandler, /if \(targetingStep && hit\?\.kind !== 'token' && hit\?\.kind !== 'crew'\) return;/);
  assert.match(modalSource, /testID="combat-visualizer-cancel-targeting"/);
  assert.match(modalSource, /accessibilityLabel=\{tr\('Cancel target selection'\)\}/);
  assert.match(modalSource, /pointerEvents=\{targetingStep \? 'box-none' : 'none'\}/);
  assert.match(modalSource, /targetingHighlights=\{targetingHighlights\}/);
  assert.match(board2DSource, /targetingHighlights\?: readonly CombatTargetingHighlight\[\]/);
  assert.match(board3DSource, /targetingHighlights\?: readonly \{/);
  assert.match(modalSource, /const cameraControlsEnabled = !gmTokenMoveId && !movementMode;/);
  assert.doesNotMatch(modalSource, /const cameraControlsEnabled =[^;]*targetingStep/);
});

test('2D and 3D tokens receive the same range bands with the requested opacity', () => {
  assert.match(modalSource, /classifyTargetingRange\(tokenDistance\(source, token, board\), targetingRangeProfile\)/);
  assert.match(modalSource, /const clearShot = boardSightline\(source, token, board\)\.clear/);
  assert.match(board2DSource, /targetingOpacity = targetingBand === 'unavailable' \? 0\.15 : 0\.3/);
  assert.match(board2DSource, /fillOpacity=\{targetingOpacity\}/);
  assert.match(board3DSource, /targetingOpacity = targetingBand === 'unavailable' \? 0\.15 : 0\.3/);
  assert.match(board3DSource, /applyCharacterOverlayTint\([\s\S]*?targetingOverlay\.opacity/);
  assert.match(modalSource, /vehicleCrewIds\(vehicle\)/);
  assert.match(board2DSource, /crewTargetBand = props\.targetingHighlights\?\.find/);
  assert.match(board3DSource, /crewTargetBand = props\.targetingHighlights\?\.find/);
});

test('out-of-turn target selection warns without changing initiative or remaining AP', () => {
  const turnOrderGuard = modalSource.slice(
    modalSource.indexOf('const withTurnOrderWarning ='),
    modalSource.indexOf('const requestTargetSelection ='),
  );
  assert.match(turnOrderGuard, /initiativeOrderActive \|\| activeId === characterId \|\| outOfTurnApprovedId === characterId/);
  assert.match(turnOrderGuard, /Acting with \{0\} while \{1\} has the active turn/);
  assert.match(turnOrderGuard, /Initiative will not change, and \{1\} will keep their remaining AP/);
  assert.match(turnOrderGuard, /pipBoyDialog\.confirm/);
  assert.match(turnOrderGuard, /LocalizedAlert\.alert/);
  assert.match(modalSource, /const requestTargetSelection =[\s\S]*?withTurnOrderWarning\(characterId, \(\) => beginDefenderSelection\(characterId\)\)/);
});

test('the lower HUD opens actions and movement for the selected character', () => {
  assert.match(modalSource, /const hudCharacter = activeWreckageCharacter[\s\S]*?\?\? \(selectedId/);
  assert.match(modalSource, /attacker=\{hudCharacter\}/);
  assert.match(modalSource, /hasSelectedCharacter=\{!!selectedId \|\| !!activeWreckageCharacter\}/);
  assert.match(modalSource, /const movementActorId = movementCharacterId \?\? selectedId \?\? p\.attackerId/);
  assert.match(modalSource, /p\.onAttackerChange\(characterId\);[\s\S]*?setPopup\('actions'\)/);
  assert.match(dockSource, /disabled=\{!canMove \|\| isWreckageEscaping\}/);
  assert.match(dockSource, /disabled=\{!attacker \|\| isVehicle \|\| !!attacker\.combatDevice \|\| isWreckageEscaping\}/);
  assert.match(dockSource, /HP \{0\}\/\{1\}/);
});

test('the active combatant turns toward calculator aims from local and remote players', () => {
  assert.match(modalSource, /const visualAim = multiplayerCtx\?\.role === 'host'\s*\?\s*remoteAim \?\? localActiveAim/);
  assert.match(modalSource, /: localActiveAim \?\? remoteAim/);
  assert.match(modalSource, /facingToward\(visualAimATok, visualAimDTok, board\.grid\)/);
  assert.match(modalSource, /const displayedFacingPreview = facingPreview \?\?/);
  assert.match(modalSource, /facingPreview=\{displayedFacingPreview\}/);
  assert.match(modalSource, /sightAttackerId=\{visualAim\?\.attackerId\} sightDefenderId=\{visualAim\?\.defenderId\}/);
});

test('wreckage escape keeps the active character endable and disables the rest of the HUD', () => {
  assert.match(modalSource, /const activeWreckageCharacter = activeId\s*\?\s*chars\.find\(character => character\.id === activeId && !!character\.wreckageEscape\)/);
  assert.match(modalSource, /const activeTurnEntry = app\.initiativeEntries\.find\(e => e\.id === app\.activeEntryId\)\s*\?\?\s*app\.initiativeEntries\.find\(e => e\.isActive\)/);
  assert.match(modalSource, /canEndTurn=\{app\.initiativeEntries\.length > 0 && hudCharacter\?\.id === activeId\}/);
  assert.match(modalSource, /testID="combat-visualizer-wreckage-escape-prompt"/);
  assert.match(modalSource, /marginBottom: showTargetPrompt \? targetPromptHeight \+ 14 : 8/);
  assert.doesNotMatch(dockSource, /combat-hud-wreckage-escape/);
  assert.match(dockSource, /disabled=\{!canReload\}/);
  assert.doesNotMatch(dockSource, /combat-hud-change-ammo|canChangeAmmo/);
  assert.match(dockSource, /disabled=\{isWreckageEscaping\}/);
  assert.match(dockSource, /disabled=\{!canMove \|\| isWreckageEscaping\}/);
  assert.match(dockSource, /disabled=\{!canAttack \|\| isWreckageEscaping\}/);
  assert.match(dockSource, /disabled=\{!attacker \|\| isVehicle \|\| !!attacker\.combatDevice \|\| isWreckageEscaping\}/);
});

test('changing the active initiative entry keeps the stored active marker in sync', () => {
  const setterStart = contextSource.indexOf('const setActiveEntry =');
  const setterEnd = contextSource.indexOf('const nextTurn =', setterStart);
  const setter = contextSource.slice(setterStart, setterEnd);
  assert.match(setter, /activeEntryId: id,[\s\S]*?initiativeEntries: s\.initiativeEntries\.map\(entry => \(\{ \.\.\.entry, isActive: entry\.id === id \}\)\)/);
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
