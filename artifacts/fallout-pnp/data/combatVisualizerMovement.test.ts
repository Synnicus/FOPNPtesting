import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createMovementAnimation, sampleMovementAnimation } from '../components/tactical/movementAnimation.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const visualizer = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');
const multiplayerVisualizer = readFileSync(resolve(testDirectory, '../components/MultiplayerCombatVisualizer.tsx'), 'utf8');
const board3d = readFileSync(resolve(testDirectory, '../components/tactical/Board3DCanvas.tsx'), 'utf8');
const board2d = readFileSync(resolve(testDirectory, '../components/tactical/BoardCanvas.tsx'), 'utf8');
const fo3Creator = readFileSync(resolve(testDirectory, '../components/tactical/Fo3CharacterCreatorModal.tsx'), 'utf8');
const styleOverrideSwitch = readFileSync(resolve(testDirectory, '../components/tactical/StyleOverrideSwitch.tsx'), 'utf8');
const tokenPanel = readFileSync(resolve(testDirectory, '../components/tactical/TokenPanel.tsx'), 'utf8');
const facingDial = readFileSync(resolve(testDirectory, '../components/tactical/FacingDial.tsx'), 'utf8');
const tacticalUI = readFileSync(resolve(testDirectory, '../components/tactical/ui.tsx'), 'utf8');
const dock = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');
const drivingPanel = readFileSync(resolve(testDirectory, '../components/tactical/DrivingPanel.tsx'), 'utf8');
const terrainPicker = readFileSync(resolve(testDirectory, '../components/tactical/PilotTerrainPicker.tsx'), 'utf8');
const settings = readFileSync(resolve(testDirectory, '../components/tactical/SettingsPanel.tsx'), 'utf8');
const tacticalBoard = readFileSync(resolve(testDirectory, './tacticalBoard.ts'), 'utf8');
const mainScreen = readFileSync(resolve(testDirectory, '../app/(tabs)/index.tsx'), 'utf8');
const appContext = readFileSync(resolve(testDirectory, '../context/AppContext.tsx'), 'utf8');
const encounterPresetControls = readFileSync(resolve(testDirectory, '../components/EncounterPresetControls.tsx'), 'utf8');

test('visualizer movement previews hover/tap paths in both board renderers and confirms or cancels at the HUD', () => {
  assert.equal((visualizer.match(/onHover=\{movementMode/g) ?? []).length, 2);
  assert.equal((visualizer.match(/movementRangeCells=\{movementRangeCells\}/g) ?? []).length, 2);
  assert.match(visualizer, /movement-confirmation-panel/);
  assert.match(visualizer, /ConfirmMovement|confirmMovement/);
  assert.match(visualizer, /onDrop=\{handleTokenDrop\}/);
  assert.match(visualizer, /setMovementCharacterId\(characterId\);[\s\S]*?setMovementDestination\(cell\);[\s\S]*?setMovementMode\(true\)/);
  assert.match(visualizer, /const movementTarget = movementMode \? movementDestination \?\? movementHoverCell : null/);
  assert.match(visualizer, /setMovementDestination\(cell\);\s*setMovementHoverCell\(null\)/);
  assert.match(visualizer, /const destination = movementDestination \?\? movementHoverCell/);
  assert.match(visualizer, /const tokenDragEnabled = pendingPlacement[\s\S]*?!!selectedId/);
  assert.match(dock, /testID="combat-hud-move"/);
  assert.match(dock, /AP AFTER MOVE/);
  assert.match(visualizer, /const initiativeOrderActive = app\.combatActive && app\.initiativeEntries\.length > 0/);
  assert.match(visualizer, /initiativeOrderActive && activeId !== movementActor\.id && outOfTurnApprovedId !== movementActor\.id/);
  assert.match(appContext, /const hasActiveInitiative = s\.combatActive && s\.initiativeEntries\.length > 0/);
  assert.match(appContext, /hasActiveInitiative && !isActiveTurn && !allowOutOfTurn/);
  assert.match(visualizer, /const cameraControlsEnabled = !gmTokenMoveId && !movementMode;/);
  assert.doesNotMatch(visualizer, /const cameraControlsEnabled =[^;]*targetingStep/);
  assert.match(visualizer, /reachableWalkingCells\(/);
  assert.match(visualizer, /faceTokenToward\(attackerId, hit\.id\)/);
  assert.match(visualizer, /faceTokenToward\(attackerId, characterId\)/);
});

test('free movement hides grid lines and grid settings while retaining the playable boundary', () => {
  assert.match(board2d, /board\.movementMode === 'free' \? \([\s\S]*?tactical-board-playable-boundary[\s\S]*?\) : \([\s\S]*?tactical-board-grid-lines/);
  assert.match(board3d, /if \(board\.movementMode === 'free'\) addBoardBoundary\(runtime\.content, board, color\.text\);\s*else addBoardGrid\(runtime\.content, board, color\.text\);/);
  assert.match(settings, /board\.movementMode !== 'free' && <Section title="GRID">/);
});

test('movement confirmation keeps route details centered and action buttons side by side', () => {
  const panelStart = visualizer.indexOf('testID="movement-confirmation-panel"');
  const panelEnd = visualizer.indexOf('!calc && gmTokenMoveId', panelStart);
  assert.ok(panelStart >= 0 && panelEnd > panelStart);
  const panel = visualizer.slice(panelStart, panelEnd);
  assert.match(panel, /flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8/);
  assert.match(panel, /MOVEMENT PREVIEW/);
  assert.match(panel, /textAlign: 'center'/);
  assert.match(panel, /CONFIRM[\s\S]*?CANCEL/);
});

test('placement and movement action panels float above the lower character controls', () => {
  assert.match(visualizer, /!!gmTokenMoveId \|\| !!pendingPlacement \|\| movementMode/);
  const dockStart = visualizer.indexOf('<CombatHudDock');
  const hudWrapperStart = visualizer.lastIndexOf('pointerEvents="box-none"', dockStart);
  assert.ok(hudWrapperStart >= 0 && dockStart > hudWrapperStart);
  const hudWrapper = visualizer.slice(hudWrapperStart, dockStart);
  for (const panelId of [
    'combat-visualizer-placement-toolbar',
    'movement-confirmation-panel',
    'gm-token-move-panel',
  ]) {
    const panelStart = hudWrapper.indexOf(`testID="${panelId}"`);
    assert.ok(panelStart >= 0, `${panelId} should be inside the lower HUD wrapper`);
    const panelEnd = hudWrapper.indexOf('}}>', panelStart);
    const panel = hudWrapper.slice(panelStart, panelEnd + 3);
    assert.match(panel, /position: 'absolute'/, `${panelId} should overlay rather than displace the controls`);
    assert.match(panel, /bottom: '100%'/, `${panelId} should sit above the character controls`);
  }
});

test('placement confirmation stacks above the targeting prompt without covering either panel', () => {
  assert.match(visualizer, /const showTargetPrompt = !movementMode && !gmTokenMoveId\s*&& \(targetingStep !== null \|\| shotReadoutDistance !== null \|\| !!wreckageEscapePrompt\)/);
  assert.match(visualizer, /\{showTargetPrompt \? \([\s\S]*?testID="combat-visualizer-hud-prompt"/);
  assert.match(visualizer, /marginBottom: showTargetPrompt \? targetPromptHeight \+ 14 : 8/);
  assert.match(visualizer, /onLayout=\{event => \{\s*const nextHeight = Math\.round\(event\.nativeEvent\.layout\.height\);\s*setTargetPromptHeight/);
  assert.match(visualizer, /!movementMode && !gmTokenMoveId\s*&& \(targetingStep !== null \|\| shotReadoutDistance !== null \|\| !!wreckageEscapePrompt\)/);
});

test('vehicle Drive replaces Move and opens a floating route planner with a pre-confirm Pilot roll', () => {
  assert.match(dock, /const hasDriveControl = isVehicle \|\| driveControlAvailable/);
  assert.match(dock, /\{hasDriveControl \? \([\s\S]*?testID="combat-hud-drive"[\s\S]*?onPress=\{onOpenDriving\}/);
  assert.match(dock, /testID="combat-hud-move"/);
  assert.doesNotMatch(dock, /combat-hud-vehicle-driving/);
  assert.match(visualizer, /onOpenDriving=\{toggleDrivingPanel\}/);
  assert.match(visualizer, /testID="combat-visualizer-drive-overlay"/);
  assert.match(visualizer, /testID="combat-visualizer-drive-popup"[\s\S]*?maxHeight: drivePanelMaxHeight/);
  assert.match(visualizer, /testID="combat-visualizer-drive-scroll"/);
  assert.match(visualizer, /const hudVehicleCharacter = hudCharacter\?\.vehicle[\s\S]*?vehicleCrew\?\.pilotCharacterId/);
  assert.match(visualizer, /drivePanelMode === 'plan'[\s\S]*?<DrivingPanel/);
  assert.match(visualizer, /<PilotCheckPanel[\s\S]*?queueVehiclePilotCrash/);
  assert.match(visualizer, /const movementGridPathCells = movementMode[\s\S]*?board\.movementMode === 'free' \? null : movementPreview\?\.cells \?\? null/);
  assert.equal((visualizer.match(/pathCells=\{movementGridPathCells\}/g) ?? []).length, 2);
  assert.match(visualizer, /drivePanelAvailableHeight[\s\S]*?Math\.floor\(drivePanelAvailableHeight \/ 3\)/);
  assert.match(visualizer, /canEndTurn=\{app\.initiativeEntries\.length > 0 && hudCharacter\?\.id === activeId\}/);
  assert.doesNotMatch(tacticalBoard, /moving vehicle needs a queued path/);
  assert.match(drivingPanel, /testID="driving-performance-readouts"/);
  assert.match(drivingPanel, /testID="driving-speed-minus"/);
  assert.match(drivingPanel, /testID="driving-speed-plus"/);
  assert.match(drivingPanel, /export function PilotCheckPanel/);
  assert.match(drivingPanel, /testID="pilot-check-modifiers"/);
  assert.match(drivingPanel, /testID="pilot-check-auto-roll"/);
  assert.match(drivingPanel, /testID="pilot-check-apply-roll"/);
  assert.match(drivingPanel, /QUEUE PATH/);
  assert.match(drivingPanel, /testID=\{`driving-maneuver-\$\{value\}`\}/);
  assert.doesNotMatch(drivingPanel, /PilotTerrainPicker/);
  assert.match(settings, /testID="combat-map-driving-terrain"/);
  assert.match(settings, /This terrain modifier applies to every vehicle on this map/);
  assert.match(terrainPicker, /PILOT_TERRAINS\.map/);
  assert.match(terrainPicker, /testID=\{`\$\{testID\}-popup`\}/);
  assert.match(tacticalBoard, /pilotTerrainId\?: PilotTerrainId/);
  assert.match(tacticalBoard, /DEFAULT_PILOT_TERRAIN_ID/);
  assert.match(board2d, /createMovementAnimation/);
  assert.match(board3d, /updateTokenMovementAnimations\(runtime, now\)/);
  assert.match(board3d, /previousPath\?\.check === 'success'/);
  assert.match(board2d, /startSpeedKph: lastSpeed\.get\(t\.characterId\) \?\? 0/);
  assert.match(board3d, /startSpeedKph: previousTokenSpeeds\.get\(character\.id\) \?\? 0/);
  assert.match(board2d, /previousPath\?\.check === 'failure' && previousPath\.crashResolved/);
  assert.match(board3d, /previousPath\?\.check === 'failure' && previousPath\.crashResolved/);
  assert.match(multiplayerVisualizer, /<BoardCanvas[\s\S]*?board=\{view\.board\}/);
  assert.match(multiplayerVisualizer, /<Board3DCanvas[\s\S]*?board=\{view\.board\}/);
});

test('failed Pilot crash resolution renders inside the combat visualizer instead of a competing modal', () => {
  const crashModal = readFileSync(resolve(testDirectory, '../components/tactical/VehicleCrashResolutionModal.tsx'), 'utf8');
  const browserFixture = readFileSync(resolve(testDirectory, '../app/combat-tool-panels-test.tsx'), 'utf8');
  const browserTest = readFileSync(resolve(testDirectory, '../e2e/vehicle-pilot-crash-browser.mjs'), 'utf8');
  assert.match(crashModal, /inline\?: boolean/);
  assert.match(crashModal, /testID="combat-visualizer-vehicle-crash-overlay"/);
  assert.match(crashModal, /if \(props\.inline\) \{\s*if \(!event\) return null/);
  assert.match(visualizer, /vehicleCrashPopup\?: React\.ReactNode/);
  assert.match(visualizer, /p\.areaAttackPopup\}\s*\{p\.vehicleCrashPopup\}/);
  assert.match(mainScreen, /vehicleCrashPopup=\{vehicleCrashEvent/);
  assert.match(mainScreen, /<VehicleCrashResolutionModal inline \{\.\.\.vehicleCrashResolutionProps\} \/>/);
  assert.match(mainScreen, /\{!showBoard \? <VehicleCrashResolutionModal \{\.\.\.vehicleCrashResolutionProps\} \/> : null\}/);
  assert.match(browserFixture, /vehicleCrashPopup=\{pilotCrashFixture[\s\S]*?<VehicleCrashResolutionModal\s+inline/);
  assert.match(browserTest, /combat-visualizer-vehicle-crash-overlay/);
  assert.match(browserTest, /tread-crash-roll-damage/);
  assert.match(browserTest, /tread-crash-apply-results/);
  assert.match(browserTest, /combat-hud-end-turn/);
});

test('capsized sea vehicles render overturned in 3D and carry a clear 2D marker', () => {
  assert.match(board3d, /if \(isVehicle && character\.vehicle\?\.capsized\)[\s\S]*?modelGroup\.rotation\.set/);
  assert.match(board2d, /const capsized = veh && ch\?\.vehicle\?\.capsized === true/);
  assert.match(board2d, /rotate\(\$\{vehicleArtworkFacing \+ \(capsized \? 180 : 0\)\}\)/);
  assert.match(board2d, /CAPSIZED/);
});

test('movement interpolation follows queued vehicle route points and reaches the final cell', () => {
  const movement = createMovementAnimation(
    { x: 0, y: 0 },
    { x: 2, y: 2 },
    [{ x: 2, y: 0 }],
    1000,
  );
  assert.ok(movement);
  assert.equal(movement!.durationMs, 1200);
  const shortMove = createMovementAnimation({ x: 0, y: 0 }, { x: 1, y: 0 }, [], 1000);
  assert.equal(shortMove?.durationMs, 750, 'even one-cell moves stay visible long enough to read as motion');
  const veryLongMove = createMovementAnimation({ x: 0, y: 0 }, { x: 20, y: 0 }, [], 1000);
  assert.equal(veryLongMove?.durationMs, 2500, 'long moves should stop at the 2.5 second cap');
  assert.deepEqual(sampleMovementAnimation(movement!, 1000), {
    point: { x: 0, y: 0 },
    complete: false,
  });
  const easedStart = sampleMovementAnimation(movement!, 1000 + movement!.durationMs / 4);
  assert.ok(easedStart.point.x > 0 && easedStart.point.x < 1, 'movement eases in instead of jumping ahead at the start');
  const underway = sampleMovementAnimation(movement!, 1000 + movement!.durationMs * 0.6);
  assert.equal(underway.point.x, 2);
  assert.ok(underway.point.y > 0 && underway.point.y < 2);
  assert.deepEqual(sampleMovementAnimation(movement!, 1000 + movement!.durationMs), {
    point: { x: 2, y: 2 },
    complete: true,
  });
});

test('vehicle movement accelerates from rest and shortens its tween at higher planned speeds', () => {
  const stoppedAcceleration = createMovementAnimation(
    { x: 0, y: 0 }, { x: 4, y: 0 }, [], 1000, 300, { startSpeedKph: 0, targetSpeedKph: 10 },
  );
  const fasterAcceleration = createMovementAnimation(
    { x: 0, y: 0 }, { x: 4, y: 0 }, [], 1000, 300, { startSpeedKph: 0, targetSpeedKph: 80 },
  );
  const ordinaryMove = createMovementAnimation({ x: 0, y: 0 }, { x: 4, y: 0 }, [], 1000, 300);
  assert.ok(stoppedAcceleration && fasterAcceleration && ordinaryMove);
  assert.ok(stoppedAcceleration.durationMs > fasterAcceleration.durationMs,
    'a vehicle planned at a higher speed crosses the same distance sooner');
  assert.ok(
    sampleMovementAnimation(stoppedAcceleration, 1000 + stoppedAcceleration.durationMs / 4).point.x
      < sampleMovementAnimation(ordinaryMove, 1000 + ordinaryMove.durationMs / 4).point.x,
    'a vehicle starting at zero covers less distance early, then accelerates',
  );
  assert.equal(sampleMovementAnimation(stoppedAcceleration, 1000).point.x, 0);
  assert.equal(
    sampleMovementAnimation(stoppedAcceleration, 1000 + stoppedAcceleration.durationMs).point.x,
    4,
  );
});

test('lower combat HUD shows remaining AP dots and a numeric readout above weapon controls', () => {
  const status = dock.indexOf('testID="combat-hud-ap-status"');
  const weapon = dock.indexOf('testID={`combat-hud-weapon-${slot.id}`}');
  const reload = dock.indexOf('testID="combat-hud-reload"');
  assert.ok(status >= 0 && weapon > status && reload > status);
  const apRow = dock.slice(status, weapon);
  assert.match(apRow, /testID="combat-hud-ap-dots"/);
  assert.match(apRow, /testID="combat-hud-ap-readout"/);
  assert.match(apRow, /Math\.floor\(shownAP\)\}\/\{Math\.floor\(maxAP\)/);
  assert.match(apRow, /colors\.targetInRange/);
  assert.match(dock, /AP AFTER MOVE \{0\}\/\{1\}/);
});

test('combat HUD hides during projectile camera and vehicle route animations, then restores', () => {
  assert.match(visualizer, /onCinematicCameraActive=\{setCinematicCameraActive\}/);
  assert.equal((visualizer.match(/onVehicleMovementActive=\{setVehicleMovementActive\}/g) ?? []).length, 2);
  assert.match(visualizer, /!\(cinematicCameraActive \|\| vehicleMovementActive\)/);
  assert.match(board3d, /syncCinematicActive\(!!cinematicSequenceRef\.current\)/);
  assert.match(board3d, /syncCinematicActive\(false\)/);
  assert.match(board3d, /\[\.\.\.runtime\.movementAnimations\.keys\(\)\]\.some\(id =>\s*propsRef\.current\.characters\.some\(character => character\.id === id && !!character\.vehicle\)\)/);
  assert.match(board2d, /\[\.\.\.anim\.keys\(\)\]\.some\(id =>\s*characters\.some\(character => character\.id === id && !!character\.vehicle\)\)/);
  assert.match(board2d, /syncVehicleMovementActive\(false\)/);
});

test('token facing uses a draggable dial with 16-point compass step controls', () => {
  assert.match(tokenPanel, /testID="token-facing-dial"/);
  assert.match(tokenPanel, /precision=\{1\}/);
  assert.match(tokenPanel, /token-facing-step-minus/);
  assert.match(tokenPanel, /token-facing-step-plus/);
  assert.match(tokenPanel, /token-facing-compass-value/);
  assert.match(facingDial, /PanResponder\.create/);
  assert.match(facingDial, /onStartShouldSetPanResponderCapture: \(\) => true/);
  assert.match(facingDial, /onMoveShouldSetPanResponderCapture: \(\) => true/);
  assert.match(facingDial, /touchAction: 'none'/);
  assert.match(facingDial, /accessibilityRole="adjustable"/);
  assert.doesNotMatch(tokenPanel, /label="-90"|label="\+90"|label="NORTH"/);
  assert.doesNotMatch(tokenPanel, /Stepper label=\{tr\('FACING'\)\}/);
});

test('facing dial keeps its layout fixed and touch coordinates stable while dragging', () => {
  assert.match(facingDial, /return Number\(normalized\.toFixed\(precision\)\)/);
  assert.match(facingDial, /alignItems: 'center', gap: 3, width: size/);
  assert.match(facingDial, /numberOfLines=\{1\}[\s\S]*?width: size, textAlign: 'center'/);
  assert.match(facingDial, /onShouldBlockNativeResponder: \(\) => true/);
  assert.match(facingDial, /origin\.x \+ gestureState\.dx/);
  assert.match(facingDial, /origin\.y \+ gestureState\.dy/);
  assert.match(facingDial, /rotate: `\$\{facing - 45\}deg`/);
});

test('facing dial previews character and vehicle rotation while dragging, then saves on release', () => {
  assert.match(facingDial, /setFacing\(next\);\s*onPreviewRef\.current\(next\)/);
  assert.match(facingDial, /onPanResponderRelease:[\s\S]*?onChangeRef\.current\(facingRef\.current\);[\s\S]*?onPreviewRef\.current\(null\)/);
  assert.match(visualizer, /facingPreview=\{displayedFacingPreview\}/);
  assert.match(visualizer, /const displayedFacingPreview = facingPreview \?\?/);
  assert.match(visualizer, /onFacingPreview=\{\(characterId, facing\) => setFacingPreview/);
  assert.match(board2d, /props\.facingPreview\?\.characterId === t\.characterId[\s\S]*?rotate\(\$\{facing\}\)/);
  assert.match(board3d, /facingGroups\.set\(character\.id, facingGroup\)/);
  assert.match(board3d, /props\.facingPreview, props\.board\.tokens/);
});

test('facing previews do not invalidate 3D textures through unstable overlay props', () => {
  assert.match(visualizer, /const rings = useMemo\(\(\) => zones\.map/);
  assert.match(visualizer, /const burstTargetIds = useMemo\([\s\S]*?burst\?\.inside\.map/);
  assert.match(visualizer, /rings=\{tab === 'blast' \? rings : EMPTY_AREA_RINGS\}/);
  assert.equal((visualizer.match(/burstTargetIds=\{burstTargetIds\}/g) ?? []).length, 2);

  const rebuildStart = board3d.indexOf('useEffect(() => {\n    const previousShotBatchKey = lastShotBatchKeyRef.current;');
  const rebuildEnd = board3d.indexOf('\n\n  useEffect(() => {', rebuildStart + 1);
  assert.ok(rebuildStart >= 0 && rebuildEnd > rebuildStart);
  assert.doesNotMatch(board3d.slice(rebuildStart, rebuildEnd), /facingPreview/);
});

test('token settings close when their selected character is cleared', () => {
  assert.match(visualizer, /const selectedTokenId = selectedToken\?\.characterId \?\? null;\s*useEffect\(\(\) => \{\s*if \(tab === 'token' && !selectedTokenId\) setTab\(null\);\s*\}, \[tab, selectedTokenId\]\)/);
  assert.match(visualizer, /else \{\s*setSelectedId\(null\);\s*setTargetDistanceDismissed\(true\);\s*clearTargetSelection\(\);\s*setObstacleId\(null\);\s*setNotice\(''\);[\s\S]*?if \(tab === 'vehicleStatus' \|\| tab === 'characterStatus'\) closeStatusPanel\(\)/);
});

test('obstacle placement has its own toolbar panel directly after combatant placement', () => {
  assert.match(visualizer, /icon="shield" a11y=\{tr\('OBSTACLES'\)\} active=\{tab === 'obstacles'\}/);
  assert.doesNotMatch(visualizer, /t: 'obstacles'.*OBSTACLE STICKERS/);
  assert.match(visualizer, /<ObstaclePanel\b/);
  assert.match(visualizer, /onPress=\{\(\) => openTab\('obstacles'\)\}/);
  assert.doesNotMatch(settings, /OBSTACLE|UPLOAD IMAGE/);
});

test('landscape visualizer tools wrap into two-button rows while portrait stays vertical', () => {
  const toolbarStart = visualizer.indexOf('testID="combat-visualizer-tool-toolbar"');
  const toolbarEnd = visualizer.indexOf('</View>', toolbarStart);
  assert.ok(toolbarStart >= 0 && toolbarEnd > toolbarStart);
  const toolbar = visualizer.slice(toolbarStart, toolbarEnd);
  assert.match(toolbar, /flexDirection: mobileLandscape \? 'row' : 'column'/);
  assert.match(toolbar, /flexWrap: mobileLandscape \? 'wrap' : 'nowrap'/);
  assert.match(toolbar, /width: mobileLandscape \? 88 : undefined/);
  assert.match(toolbar, /maxWidth: mobileLandscape \? 88 : undefined/);
  assert.match(visualizer, /label=\{mobileLandscape \|\| narrow \? '' : tr\(threeD \? '2D' : '3D'\)\}/);
});

test('3D fog painting and middle mouse retain pointer input without replacing camera mode buttons', () => {
  assert.match(board3d, /onStartShouldSetPanResponder: event => \(event\.nativeEvent as \{ button\?: number \}\)\.button !== 1/);
  assert.match(board3d, /onPointerDown: \(event: any\) => \{\s*const pointer = event\.nativeEvent;\s*if \(pointer\.button !== 1\) \{[\s\S]*?beginFogBrushStroke\(runtime, x, y\)[\s\S]*?return;\s*\}\s*event\.preventDefault\?\.\(\);/);
  assert.match(board3d, /panMode: !propsRef\.current\.panMode/);
  assert.match(board3d, /applyCameraDrag\(\s*poseRef\.current,\s*middleDrag\.start,[\s\S]*?middleDrag\.panMode/);
  assert.match(board3d, /onPointerUp: \(event: any\) => \{[\s\S]*?middleMouseRef\.current = null/);
  assert.match(board3d, /onAuxClick: \(event: any\) => \{\s*if \(event\.nativeEvent\.button === 1\) event\.preventDefault\?\.\(\);/);
  assert.match(visualizer, /testID="combat-visualizer-camera-pan"[\s\S]*?onPress=\{\(\) => setCameraPan\(true\)\}/);
  assert.match(visualizer, /testID="combat-visualizer-camera-orbit"[\s\S]*?onPress=\{\(\) => setCameraPan\(false\)\}/);
});

test('initiative tracker remains a clock action in stacked mobile and wide headers', () => {
  const start = visualizer.lastIndexOf('<TacticalHeaderIconButton', visualizer.indexOf('testID="combat-initiative-tracker-open"'));
  const end = visualizer.indexOf('/>', start);
  assert.ok(start >= 0 && end > start);
  const button = visualizer.slice(start, end);
  const headerStart = visualizer.indexOf('<TacticalHeaderContainer stacked testID="combat-visualizer-header">');
  const headerEnd = visualizer.indexOf('</TacticalHeaderContainer>', headerStart);
  const headerTitle = visualizer.indexOf("tr('COMBAT VISUALIZER')", headerStart);
  const returnButton = visualizer.indexOf('testID="combat-visualizer-return-to-calculator"');
  const initiativeStrip = visualizer.indexOf('testID="combat-visualizer-initiative-strip"');
  assert.ok(headerStart >= 0 && headerTitle > headerStart && headerEnd > headerTitle);
  assert.ok(start < returnButton && returnButton < headerStart);
  assert.ok(headerEnd < initiativeStrip);
  const mobileHeader = visualizer.slice(headerStart, headerEnd);
  assert.match(mobileHeader, /multiplayerCtx\?\.available[\s\S]*?multiplayerStatusButton/);
  assert.match(mobileHeader, /headerActionButtons/);
  assert.match(visualizer, /const mobileHeaderLayout = winW < 900 \|\| winH > winW/);
  assert.match(button, /TacticalHeaderIconButton/);
  assert.match(button, /icon="clock"/);
  assert.match(button, /compact=\{headerIconCompact\}/);
  assert.match(visualizer, /const headerIconCompact = !mobileHeaderLayout && mobileLandscape/);
  assert.match(button, /active=\{initiativePopupOpen\}/);
});

test('mobile combat headers reserve space below the phone status bar and Dynamic Island', () => {
  assert.match(visualizer, /Math\.max\(insets\.top \+ 16, 82\)/);
  assert.match(mainScreen, /Math\.max\(insets\.top \+ 16, 82\)/);
  assert.match(visualizer, /Math\.max\(insets\.top \+ 14, 56\)/);
  assert.match(mainScreen, /mobileHeaderLayout \? insets\.top \+ 8 : 0/);
});

test('initiative strip supports horizontal touch and mouse drag without selecting a combatant', () => {
  const scrollStart = visualizer.indexOf('ref={initiativeScrollRef}');
  const scrollEnd = visualizer.indexOf('</ScrollView>', scrollStart);
  const initiativeScroll = visualizer.slice(scrollStart, scrollEnd);
  assert.ok(scrollStart >= 0 && scrollEnd > scrollStart);
  assert.match(initiativeScroll, /horizontal\s+nestedScrollEnabled\s+directionalLockEnabled/);
  assert.match(initiativeScroll, /onPointerDown=\{beginInitiativeMouseDrag\}/);
  assert.match(initiativeScroll, /onTouchStart=\{event => event\.stopPropagation\(\)\}/);
  assert.match(initiativeScroll, /touchAction: 'pan-x'/);
  assert.match(initiativeScroll, /overscrollBehaviorX: 'contain'/);
  assert.match(initiativeScroll, /Date\.now\(\) < initiativeSuppressClickUntilRef\.current/);
  assert.match(visualizer, /initiativeMouseDragRef\.current = drag/);
  assert.match(visualizer, /initiativeScrollRef\.current\?\.scrollTo\(\{ x: nextOffset, animated: false \}\)/);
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

test('encounter configuration panel uses the unified encounter settings heading', () => {
  assert.match(visualizer, /tr\('ENCOUNTER SETTINGS'\)/);
  assert.match(visualizer, /tr\('LOAD ENCOUNTER'\)/);
  assert.match(visualizer, /testID="combat-visualizer-current-encounter"/);
  assert.match(visualizer, /<EncounterPresetControls[\s\S]*?pickerMode/);
  assert.doesNotMatch(visualizer, /tr\('SAVED ENCOUNTERS'\)/);
  assert.doesNotMatch(visualizer, /tr\('LOAD MAP'\)/);
  assert.doesNotMatch(visualizer, /MAP & GRID CONTROLS/);
});

test('encounter picker lists campaign battlefields and exports the active encounter', () => {
  assert.match(visualizer, /testID="combat-visualizer-select-encounter-modal"/);
  assert.match(visualizer, /tr\('SELECT ENCOUNTER'\)/);
  assert.match(visualizer, /app\.tacticalMaps\.map\(map =>/);
  assert.match(visualizer, /testID={`combat-visualizer-load-map-\$\{map\.id\}`}/);
  assert.match(encounterPresetControls, /testID="encounter-import-export-section"/);
  assert.match(encounterPresetControls, /testID="encounter-export-active-json"/);
  assert.match(encounterPresetControls, /createEncounterPreset\(\{/);
  assert.match(encounterPresetControls, /pickerMode/);
});

test('encounter settings floats above the battlefield without changing its viewport height', () => {
  const mapPanelStart = visualizer.indexOf('testID="combat-visualizer-map-panel"');
  const initiativeStart = visualizer.indexOf('testID="combat-visualizer-initiative-strip"');
  const panel = visualizer.slice(mapPanelStart, visualizer.indexOf('>\\n            <ScrollView', mapPanelStart));
  assert.ok(mapPanelStart >= 0 && initiativeStart > mapPanelStart);
  assert.match(panel, /position: 'absolute'/);
  assert.match(panel, /top: 0/);
  assert.match(panel, /height: mapMenuHeight/);
  assert.match(panel, /left: 0/);
  assert.match(panel, /right: 0/);
  assert.match(panel, /zIndex: 60/);
});

test('encounter settings keeps its header pinned and resizes by touch or pointer', () => {
  assert.match(visualizer, /testID="combat-visualizer-encounter-settings-resize-handle"/);
  assert.match(visualizer, /PanResponder\.create/);
  assert.match(visualizer, /onPointerDown=\{Platform\.OS === 'web' \? beginPointerResize/);
  assert.match(visualizer, /height: 22,[\s\S]*?flexShrink: 0/);
  assert.match(visualizer, /onTouchStart=\{\(event: any\) => event\.stopPropagation/);
  assert.match(visualizer, /style=\{\{ flex: 1, minHeight: 0 \}\}/);
});

test('mobile landscape visualizer stacks its header and preserves compact board tools', () => {
  const headerStart = visualizer.indexOf('<TacticalHeaderContainer stacked testID="combat-visualizer-header">');
  const initiativeStart = visualizer.indexOf('testID="combat-visualizer-initiative-strip"');
  assert.ok(headerStart >= 0);
  assert.ok(initiativeStart > headerStart);
  const strip = visualizer.slice(initiativeStart, visualizer.indexOf('<ScrollView', initiativeStart));
  assert.match(strip, /mobileLandscape && !mobileHeaderLayout/);
  assert.match(strip, /minHeight: 40/);
  assert.match(visualizer, /landscapeInitiativeWidth = Math\.round\([\s\S]*? \* 0\.5\)/);
  assert.match(visualizer, /landscapeHeaderControlsAtRight = mobileLandscape && !mobileHeaderLayout && !initiativePopupOpen/);
  assert.match(visualizer, /landscapeRightToolbarTop = landscapeHeaderControlsAtRight \? topPad \+ 38 : 8/);
  assert.match(visualizer, /top: landscapeRightToolbarTop/);
  assert.match(visualizer, /Math\.max\(mapViewportTop \+ 16 \+ rightToolbarHeight, landscapeRightToolbarTop \+ rightToolbarHeight \+ 16\)/);
  assert.match(visualizer, /width: mobileLandscape \? Math\.round\(78 \* 0\.8\)/);
  assert.match(visualizer, /size=\{mobileLandscape \? 20 : desktopWeb \? 42 : 34\}/);
});

test('initiative strip is omitted when no initiative order exists', () => {
  assert.match(
    visualizer,
    /\{app\.initiativeEntries\.length > 0 \? \(\s*<View testID="combat-visualizer-initiative-strip"/,
  );
  assert.doesNotMatch(visualizer, /Open the initiative tracker to set turn order\./);
});

test('initiative changes focus offline and GM views, but online players only follow their own turn', () => {
  const followTurnStart = visualizer.indexOf('const previousActiveId = previousActiveIdRef.current');
  const followTurnEnd = visualizer.indexOf('const hudInitiativeEntry =', followTurnStart);
  const followTurn = visualizer.slice(followTurnStart, followTurnEnd);
  assert.match(followTurn, /if \(!activeId \|\| activeId === previousActiveId\) return/);
  assert.match(followTurn, /const onlinePlayer = multiplayerCtx\?\.role === 'player'/);
  assert.match(followTurn, /const assignedCharacterId = multiplayerCtx\?\.assignedCharacter\?\.id/);
  assert.match(followTurn, /if \(onlinePlayer && assignedCharacterId !== activeId\) return/);
  assert.match(followTurn, /setSelectedId\(activeId\)/);
  assert.match(followTurn, /const activeToken = boardTokenFor\(activeId, board, chars\)/);
  assert.match(followTurn, /canvas\.current\?\.focusOn\(activeToken, true\)/);
  assert.doesNotMatch(visualizer, /pendingEndTurnSelectionRef/);
  const endTurnStart = visualizer.indexOf('onEndTurn={() => {');
  const endTurnEnd = visualizer.indexOf('\n              }}', endTurnStart);
  const handler = visualizer.slice(endTurnStart, endTurnEnd);
  assert.match(handler, /app\.nextTurn\(\)/);
});

test('the online-player fallback camera follows only the assigned character turn', () => {
  const focusStart = multiplayerVisualizer.indexOf('const previousActiveId = previousActiveIdRef.current');
  const focusEnd = multiplayerVisualizer.indexOf('const live =', focusStart);
  const turnFocus = multiplayerVisualizer.slice(focusStart, focusEnd);
  assert.match(turnFocus, /if \(activeId === ownCharacterId\)/);
  assert.match(turnFocus, /const ownToken = view\?\.board\?\.tokens\?\.find\(item => item\.characterId === ownCharacterId\)/);
  assert.match(turnFocus, /setSelectedId\(ownCharacterId\)/);
  assert.match(turnFocus, /canvas\.current\?\.focusOn\(ownToken, true\)/);
  assert.match(multiplayerVisualizer, /<BoardCanvas\s+ref=\{canvas\}/);
  assert.match(multiplayerVisualizer, /<Board3DCanvas\s+ref=\{canvas\}/);
});

test('turn camera focus smoothly pans in 2D and 3D without the cinematic-camera setting', () => {
  assert.match(board2d, /const focusOn = \(cell: BoardCell, smooth = false\)/);
  assert.match(board2d, /if \(!smooth \|\| reduceMotion\)/);
  assert.match(board2d, /durationMs = 760/);
  assert.match(board2d, /focusTransitionRaf\.current = requestAnimationFrame\(animate\)/);
  const focusStart = board3d.indexOf('const focusOn = (cell: BoardCell, smooth = false)');
  const focusEnd = board3d.indexOf('useImperativeHandle(ref', focusStart);
  const focusOn = board3d.slice(focusStart, focusEnd);
  assert.match(focusOn, /if \(!smooth\) \{/);
  assert.doesNotMatch(focusOn, /cinematicCameraEnabled/);
  assert.match(board3d, /turnFocusTransitionRef\.current = \{\s*from: \{ x: poseRef\.current\.x, z: poseRef\.current\.z \},\s*to: target,[\s\S]*?durationMs: 760/);
  assert.match(board3d, /else if \(!sequence && turnFocusTransitionRef\.current\)/);
});

test('targeting and range prompts float above the lower combat controls', () => {
  assert.doesNotMatch(visualizer, /Pick an attacker and a target/);
  const headerStart = visualizer.indexOf('<TacticalHeaderContainer stacked testID="combat-visualizer-header">');
  const headerEnd = visualizer.indexOf('</TacticalHeaderContainer>', headerStart);
  const header = visualizer.slice(headerStart, headerEnd);
  assert.doesNotMatch(header, /Tap a token|Edge to edge/);
  const promptStart = visualizer.indexOf('testID="combat-visualizer-hud-prompt"');
  const dockStart = visualizer.indexOf('<CombatHudDock', promptStart);
  assert.ok(promptStart >= 0 && dockStart > promptStart);
  const prompt = visualizer.slice(promptStart, dockStart);
  assert.match(prompt, /bottom: '100%'/);
  assert.match(prompt, /left: 0,[\s\S]*right: 0,[\s\S]*alignSelf: 'stretch'/);
  assert.match(visualizer, /const displayedDistance = !targetDistanceDismissed && selectedId === p\.attackerId \? dist : null/);
  assert.match(visualizer, /const shotReadoutDistance = p\.aimingSpendsAP && !p\.apSpent \? null : displayedDistance/);
  assert.match(visualizer, /\{showTargetPrompt \?/);
  assert.match(prompt, /Tap a token to set the target\./);
  assert.match(prompt, /testID="combat-visualizer-targeting-name"/);
  assert.match(prompt, /tr\('\{0\} Targeting: \{1\}', nameOf\(p\.attackerId\), nameOf\(p\.defenderId\)\)/);
  assert.match(prompt, /shotReadoutDistance !== null[\s\S]*?Shot distance: \{0\} m', shotReadoutDistance/);
  assert.match(prompt, /fontSize: mobileLandscape \? 11 : narrow \? 12 : 13/);
  assert.match(prompt, /fontVariant: \['tabular-nums'\]/);
  assert.match(prompt, /testID="combat-visualizer-hit-chance"/);
  assert.match(prompt, /tr\('CHANCE TO HIT'\)/);
  assert.match(prompt, /p\.chanceToHit\}%/);
  assert.match(mainScreen, /const firstShotChance = shotChances\[0\] \?\? 1/);
  assert.match(mainScreen, /const hitSuccess = roll <= firstShotChance/);
  assert.match(mainScreen, /chanceToHit=\{attackActor && defender && weapon \? firstShotChance : null\}/);
});

test('mobile web combat log and character controls float independently without a reserved bottom band', () => {
  assert.match(visualizer, /testID="combat-visualizer-floating-log"/);
  assert.match(visualizer, /left: floatingHudLogLeft/);
  assert.match(visualizer, /bottom: floatingHudLogBottom/);
  assert.match(visualizer, /const floatingHud = mobileLandscape \|\| \(Platform\.OS === 'web' && narrow\)/);
  assert.match(visualizer, /showLogButton=\{!floatingHud \|\| !!selectedId\}/);
  assert.match(visualizer, /!calc && floatingHud && !selectedId/);
  assert.match(visualizer, /left: floatingHudLeft/);
  assert.match(visualizer, /width: floatingHudWidth/);
  assert.match(visualizer, /iconOnly=\{!mobileLandscape\}/);
  assert.match(dock, /export function CombatHudLogButton/);
  assert.match(dock, /iconOnly\?: boolean/);
  assert.match(dock, /showLogButton = true/);
  assert.match(visualizer, /const topPad = mobileHeaderLayout[\s\S]*?Platform\.OS === 'web'[\s\S]*?insets\.top/);
  assert.match(mainScreen, /paddingTop: !showBoard && !aimPopup[\s\S]*?mobileHeaderLayout[\s\S]*?insets\.top/);
  assert.doesNotMatch(mainScreen, /mobileWebLandscape \? 0 : 67/);
});

test('combat log entries wrap fully and normal movement logs meters while GM placement keeps coordinates', () => {
  assert.doesNotMatch(dock, /numberOfLines=\{compact \? 2 : 1\}/);
  assert.match(dock, /width: '100%',\s*flexShrink: 1/);
  assert.match(visualizer, /const movedMeters = Math\.round\(movementPreview\.cells\.length \* board\.metersPerCell \* 100\) \/ 100/);
  assert.match(visualizer, /tr\('\{0\} moves \{1\} meters\.'/);
  assert.equal((visualizer.match(/recordHudLog\(tr\('Moved \{0\} to \{1\}, \{2\}\.'/g) ?? []).length, 2);
});

test('calculator has a fixed header with controls aligned to the visualizer header', () => {
  const headerStart = mainScreen.indexOf('testID="combat-calculator-header"');
  const headerComponentStart = mainScreen.lastIndexOf('<TacticalHeaderContainer', headerStart);
  const scrollStart = mainScreen.indexOf('<ScrollView', headerStart);
  assert.ok(headerStart >= 0 && headerComponentStart >= 0 && scrollStart > headerStart, 'calculator header should sit outside the scrolling content');
  const header = mainScreen.slice(headerComponentStart, scrollStart);
  assert.match(header, /TacticalHeaderContainer/);
  assert.match(header, /compact=\{!mobileHeaderLayout && mobileWebLandscape\}/);
  assert.match(header, /stacked=\{mobileHeaderLayout\}/);
  assert.match(header, /mobileHeaderLayout \? 'COMBAT' : 'COMBAT CALCULATOR'/);
  assert.match(header, /letterSpacing: 1\.4/);
  assert.match(visualizer, /TacticalHeaderContainer stacked testID="combat-visualizer-header"/);
  assert.match(visualizer, /<TacticalHeaderContainer testID="combat-visualizer-header">/);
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
  assert.match(trackerButton, /compact=\{!mobileHeaderLayout && mobileWebLandscape\}/);
  assert.match(visualizerButton, /TacticalHeaderIconButton/);
  assert.match(visualizerButton, /icon="image"/);
  assert.match(visualizerButton, /compact=\{!mobileHeaderLayout && mobileWebLandscape\}/);
  assert.match(tacticalUI, /height: stacked \? undefined : compact \? 35 : 43/);
  assert.match(tacticalUI, /paddingHorizontal: compact \? 7 : 10/);
  assert.match(tacticalUI, /paddingBottom: stacked \? 9 : compact \? 4 : 6/);
  assert.match(tacticalUI, /borderBottomColor: c\.border/);
  assert.match(tacticalUI, /const size = compact \? 30 : 36/);
  assert.match(tacticalUI, /<Feather name=\{icon\} size=\{20\} color=\{tint\}/);
  assert.match(visualizer, /icon="calculator"[\s\S]*?testID="combat-visualizer-return-to-calculator"/);
});

test('character basics and combat tokens share full-screen advanced board appearance editing', () => {
  const artworkModal = readFileSync(resolve(testDirectory, '../components/tactical/BoardArtworkManagerModal.tsx'), 'utf8');
  const facingDial = readFileSync(resolve(testDirectory, '../components/tactical/FacingDial.tsx'), 'utf8');
  const characterEditor = readFileSync(resolve(testDirectory, '../app/(tabs)/characters.tsx'), 'utf8');
  assert.match(tokenPanel, /testID="board-advanced-manager-open"/);
  assert.doesNotMatch(tokenPanel, /<ModelManagerModal/);
  assert.match(artworkModal, /testID="board-artwork-manager"/);
  assert.match(artworkModal, /presentationStyle="fullScreen"/);
  assert.match(artworkModal, /<Section title="ICON VISUAL SETTINGS">/);
  assert.match(artworkModal, /<Label centered>2D ICON SOURCE:<\/Label>/);
  assert.match(tacticalUI, /textAlign: centered \? 'center' : undefined/);
  assert.match(artworkModal, /testID="board-artwork-preview"/);
  assert.match(artworkModal, /PanResponder\.create/);
  assert.match(artworkModal, /onPanResponderMove:[\s\S]*?gesture\.dx[\s\S]*?gesture\.dy/);
  assert.match(artworkModal, /testID=\{`board-artwork-source-\$\{source\}`\}/);
  assert.match(artworkModal, /boardArtworkSource === 'characterPortrait'/);
  assert.match(artworkModal, /previewUsesBoardArtwork[\s\S]*?resizeMode=\{vehicle \|\| previewUsesBoardArtwork \? 'contain' : 'cover'\}/);
  assert.match(artworkModal, /imageDataUri: previewStandeeDataUri/);
  assert.match(artworkModal, /imageOffsetX: undefined/);
  assert.match(artworkModal, /imageOffsetY: undefined/);
  assert.match(artworkModal, /const \[iconZoom, setIconZoom\] = useState\(token\.iconZoom \?\? token\.imageScale \?\? 1\)/);
  assert.match(artworkModal, /testID="board-icon-zoom-out"/);
  assert.match(artworkModal, /testID="board-icon-zoom-in"/);
  assert.match(artworkModal, /width: vehicle \? '92%' : `\$\{iconZoom \* 100\}%`/);
  assert.match(artworkModal, /testID="board-standee-direction-dial"[\s\S]*?label=\{tr\('STANDEE ZOOM'\)\}[\s\S]*?label=\{tr\('STANDEE WIDTH'\)\}/);
  assert.doesNotMatch(artworkModal, /board-standee-mirror|label=\{tr\('MIRROR'\)\}/);
  assert.match(artworkModal, /testID="board-standee-direction-toggle"/);
  assert.match(artworkModal, /const \[standeeBillboard, setStandeeBillboard\] = useState\(token\.standeeBillboard \?\? true\)/);
  assert.match(artworkModal, /standeeDirectional \? \([\s\S]*?label=\{tr\('2\.5 D'\)\}[\s\S]*?testID="board-standee-2-5d-toggle"/);
  assert.match(artworkModal, /testID="board-standee-direction-dial"/);
  assert.match(artworkModal, /<View style=\{\{ alignItems: 'center', marginTop: 8 \}\}>[\s\S]*?<FacingDial[\s\S]*?testID="board-standee-direction-dial"/);
  assert.match(artworkModal, /label=\{tr\('STANDEE DIRECTION'\)\}[\s\S]*?showReadout=\{false\}/);
  assert.match(facingDial, /\{showReadout \? \(/);
  assert.match(facingDial, /accessibilityLabel=\{dialLabel\}/);
  assert.doesNotMatch(artworkModal, /Hold and drag inside the round preview to adjust the crop\./);
  assert.match(artworkModal, /standeeDirectionPreview=\{standeeDirectionPreview\}/);
  assert.match(artworkModal, /Character Portrait changes only the 2D icon; uploaded Board Artwork becomes the 3D standee/);
  assert.match(board2d, /const sc = t\.iconZoom \?\? t\.imageScale \?\? \(ch\?\.combatDevice \? deviceArtwork\?\.scale : undefined\) \?\? 1/);
  assert.match(board2d, /t\.boardArtworkSource === 'characterPortrait'/);
  assert.match(board2d, /fullBoardArtworkInIcon[\s\S]*?preserveAspectRatio=\{fullBoardArtworkInIcon \|\| fallbackCharacterArtwork \? 'xMidYMid meet' : 'xMidYMid slice'\}/);
  assert.doesNotMatch(board3d, /token\.boardArtworkSource === 'characterPortrait'/);
  assert.match(board3d, /const boardSprite = character\.boardAppearance/);
  assert.match(board3d, /const characterImage = !isVehicle[\s\S]*?token\.imageDataUri \?\? \(character\.combatDevice[\s\S]*trapIconSvgDataUri[\s\S]*: boardSprite \?\? defaultRaceStandee3D/);
  assert.match(board3d, /shouldUseFo3CharacterModel\(character, isFo3RenderingActive\(\)\)/);
  assert.match(fo3Creator, /<StyleOverrideSwitch/);
  assert.match(artworkModal, /<StyleOverrideSwitch/);
  assert.match(styleOverrideSwitch, /Style Override \(Keep 2D Custom Sprite in 3D FO3\/FNV Mode\)/);
  assert.doesNotMatch(board3d, /imageOffset[XY]/);
  assert.match(artworkModal, /testID="board-artwork-upload"/);
  assert.match(artworkModal, /testID="board-model-upload"/);
  assert.match(artworkModal, /testID="board-artwork-clear"/);
  assert.match(artworkModal, /testID="board-model-remove"/);
  assert.match(artworkModal, /testID=\{`board-model-rotation-\$\{axis\.toLowerCase\(\)\}`\}/);
  assert.match(artworkModal, /label=\{tr\('STANDEE WIDTH'\)\}/);
  assert.match(artworkModal, /label=\{tr\('STANDEE HEIGHT'\)\}/);
  assert.match(artworkModal, /STANDEE VISUAL SETTINGS/);
  assert.match(artworkModal, /<Section title="STANDEE VISUAL SETTINGS">[\s\S]*?<Label>\{tr\('POSITION OFFSET'\)\}<\/Label>/);
  assert.doesNotMatch(artworkModal, /label=\{tr\('(CROP X|CROP Y)'\)\}/);
  assert.match(artworkModal, /testID="board-model-scale"/);
  assert.match(artworkModal, /previewOnlyFacingIndicator=\{vehicle \|\| standeeDirectional\}/);
  assert.match(artworkModal, /label=\{tr\('DISPLAY HEIGHT \(M\)'\)\}/);
  assert.match(artworkModal, /dominantVisibleArtworkColor\(artwork\)/);
  assert.match(artworkModal, /testID="board-artwork-model-color"/);
  assert.match(artworkModal, /artworkModelColor/);
  assert.match(artworkModal, /round 2D icon is unchanged/);
  assert.match(characterEditor, /testID="character-portrait-fit-toggle"/);
  assert.match(characterEditor, /portraitFitMode === 'cover' \? 'CROP' : 'FULL'/);
  assert.match(characterEditor, /testID="character-board-appearance-advanced"/);
  assert.match(characterEditor, /boardAppearance: mergeCharacterBoardAppearance/);
});

test('Set Direction helper text occupies the inactive button slot and yields it to 2.5 D when active', () => {
  const artworkModal = readFileSync(resolve(testDirectory, '../components/tactical/BoardArtworkManagerModal.tsx'), 'utf8');
  const toggleIndex = artworkModal.indexOf('testID="board-standee-direction-toggle"');
  const rowStart = artworkModal.indexOf('{standeeDirectional ? (', toggleIndex);
  const rowEnd = artworkModal.indexOf('testID="board-standee-direction-dial"', rowStart);
  const row = artworkModal.slice(rowStart, rowEnd);
  const inactiveBranchStart = row.indexOf(') : (');

  assert.ok(toggleIndex >= 0 && rowStart > toggleIndex && rowEnd > rowStart && inactiveBranchStart > 0);
  const activeBranch = row.slice(0, inactiveBranchStart);
  const inactiveBranch = row.slice(inactiveBranchStart);
  assert.match(activeBranch, /label=\{tr\('2\.5 D'\)\}/);
  assert.doesNotMatch(activeBranch, /Set Direction makes your sprite/);
  assert.match(inactiveBranch, /flex: 1, minWidth: 140/);
  assert.match(inactiveBranch, /Set Direction makes your sprite stay facing the same direction from different camera angles/);
});

test('board tokens show green remaining health and AP dots, with elevated 3D status displays and miniature bases', () => {
  assert.match(board2d, /fill="#b84237"/);
  assert.match(board2d, /fill="#54a960"/);
  assert.match(board2d, /key=\{\`\$\{t\.characterId\}-ap-\$\{index\}\`\}/);
  assert.match(board3d, /const MINIATURE_BASE_TOP = 0\.094/);
  assert.match(board3d, /const baseScale = Math\.max\(token\.width, token\.length\)/);
  assert.match(board3d, /new THREE\.CylinderGeometry\(0\.44 \* baseScale, 0\.44 \* baseScale, 0\.08, 24\)/);
  assert.match(board3d, /figureGroup\.position\.y = miniatureBaseTopY/);
  assert.match(board3d, /const characterImageHeight = characterImage/);
  assert.match(board3d, /image\.position\.set\(\s*0,\s*characterImageHeight \/ 2 - bottomGap,\s*0,/);
  assert.match(board3d, /Math\.max\(0, alphaBottomInset \/ imageHeight\) \* characterImageHeight/);
  assert.match(board3d, /leg\.position\.set\(x, 0\.14, z\)/);
  assert.match(board3d, /leg\.position\.set\(x, 0\.17 \* height, 0\)/);
  assert.match(board3d, /visibleBottom: bounds\.min\.y/);
  assert.match(board3d, /kind,\s*visibleBottom: bounds\.min\.y,\s*baseTop,/);
  assert.match(board3d, /groundY \+ \(isVehicle \|\| token\.modelDataUri \? token\.modelOffsetY \?\? 0 : 0\) \+ artHeight \+ 0\.32/);
  assert.match(board3d, /statusGroup\.renderOrder = 10000/);
  const statusMaterial = board3d.match(/const statusMaterial = \(hex: number\) => new THREE\.MeshBasicMaterial\(\{([\s\S]*?)\n    \}\);/)?.[1];
  assert.ok(statusMaterial, '3D health and AP indicators should share a dedicated material');
  assert.match(statusMaterial, /depthTest: true/);
  assert.match(statusMaterial, /depthWrite: false/);
  assert.match(board3d, /currentHealth\.renderOrder = 10002/);
  assert.match(board3d, /dots\.renderOrder = 10002/);
  assert.match(board3d, /runtime\.billboards\.push\(statusGroup\)/);
  assert.match(board3d, /statusMaterial\(0xb84237\)/);
  assert.match(board3d, /statusMaterial\(0x54a960\)/);
  assert.match(board3d, /const dotPositions: number\[\] = \[\]/);
  assert.match(board3d, /dotPositions\.push\(/);
  assert.match(board3d, /for \(const billboard of runtime\.billboards\) billboard\.quaternion\.copy\(camera\.quaternion\)/);
});

test('3D renderer resyncs its viewport after the GL canvas drawing buffer resizes', () => {
  assert.match(board3d, /drawingBufferSize: \{ width: number; height: number \}/);
  assert.match(board3d, /canvas\.width !== backingWidth[\s\S]*?canvas\.width = backingWidth[\s\S]*?canvas\.height !== backingHeight[\s\S]*?canvas\.height = backingHeight/);
  assert.match(board3d, /runtime\.resizeObserver = new ResizeObserver[\s\S]*?layoutResizeRef\.current\(bounds\.width, bounds\.height\)[\s\S]*?runtime\.resizeObserver\.observe\(canvas\.parentElement\)/);
  assert.match(board3d, /nativeRef_EXPERIMENTAL=\{canvas =>/);
  assert.match(board3d, /function syncRendererDrawingBuffer\(runtime: Runtime\)[\s\S]*?runtime\.gl\.drawingBufferWidth[\s\S]*?runtime\.gl\.drawingBufferHeight[\s\S]*?runtime\.renderer\.setSize\(width, height, false\)/);
  assert.match(board3d, /syncRendererDrawingBuffer\(runtime\);\s*renderer\.render\(scene, camera\)/);
  assert.match(board3d, /runtime\.camera\.updateProjectionMatrix\(\);\s*syncRendererDrawingBuffer\(runtime\);/);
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
  assert.match(popup, /top: mobileHeaderLayout \? topPad \+ 116 : mobileLandscape \? topPad \+ 44 : topPad \+ 135/);
  assert.match(popup, /justifyContent: 'flex-start'/);
  assert.match(popup, /paddingTop: 0/);
});

test('ending combat from the initiative tracker returns to setup without closing the tracker', () => {
  const start = mainScreen.indexOf('const endCombatAndReturnToInitiativeSetup =');
  const end = mainScreen.indexOf('const rollAllInitiative =', start);
  const handler = mainScreen.slice(start, end);

  assert.ok(start >= 0 && end > start);
  assert.match(handler, /endCombat\(\)/);
  assert.match(handler, /setShowRoundTracker\(true\)/);
  assert.match(handler, /setShowInitSetup\(true\)/);
  assert.match(handler, /setInitRolls\(\{\}\)/);
  assert.match(handler, /setExcludedInitiativeIds\(\[\]\)/);
  assert.match(mainScreen, /onPress=\{endCombatAndReturnToInitiativeSetup\}/);
});

test('initiative tracker title and close control are inside the content above setup rolls', () => {
  const start = visualizer.indexOf('testID="combat-initiative-tracker-popup"');
  const end = visualizer.indexOf('testID="combat-visualizer-roll-popup-layer"', start);
  const popup = visualizer.slice(start, end);
  const scroll = popup.indexOf('<ScrollView');
  const title = popup.indexOf('testID="combat-initiative-tracker-title-row"');
  const close = popup.indexOf("accessibilityLabel={tr('Close initiative tracker')}", title);
  const content = popup.indexOf('{p.initiativeTrackerContent}');

  assert.ok(start >= 0 && scroll >= 0 && title > scroll && close > title && content > close);
  assert.match(popup.slice(title, content), /tr\('INITIATIVE TRACKER'\)/);
  assert.doesNotMatch(popup, /borderBottomWidth: 1, borderBottomColor: c\.border/);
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
  assert.match(mainScreen, /const closeCombatVisualizer = \(\) => \{\s*setShowBoard\(false\);\s*setUseBoardRange\(false\);[\s\S]*setPendingLayDevice\(null\);[\s\S]*\};/);
  assert.match(mainScreen, /onClose=\{closeCombatVisualizer\}/);
});

test('obstacle defaults expose per-item rules and premade presets copy active sight, cover, and terrain rules', () => {
  const obstaclePanel = readFileSync(resolve(testDirectory, '../components/tactical/ObstaclePanel.tsx'), 'utf8');
  const obstacleEditor = readFileSync(resolve(testDirectory, '../components/tactical/ObstacleEditorPopup.tsx'), 'utf8');
  const obstacleLibrary = readFileSync(resolve(testDirectory, '../components/tactical/ObstacleLibraryManager.tsx'), 'utf8');
  const obstacleLibraryEditor = readFileSync(resolve(testDirectory, '../components/tactical/ObstacleLibraryItemEditor.tsx'), 'utf8');
  const obstacleModelEditor = readFileSync(resolve(testDirectory, '../components/tactical/ObstacleLibraryModelEditor.tsx'), 'utf8');
  const obstacleBoard3D = readFileSync(resolve(testDirectory, '../components/tactical/Board3DCanvas.tsx'), 'utf8');
  const modelPreviewSnapshot = readFileSync(resolve(testDirectory, '../components/tactical/modelPreviewSnapshot.ts'), 'utf8');
  const tacticalBoard = readFileSync(resolve(testDirectory, './tacticalBoard.ts'), 'utf8');
  assert.match(obstaclePanel, /OBSTACLE LIBRARY/);
  assert.doesNotMatch(obstaclePanel, /OBSTACLE EDITOR/);
  assert.match(obstacleEditor, /BLOCK MOVEMENT/);
  assert.match(obstacleEditor, /BLOCK LINE OF SIGHT/);
  assert.match(obstacleEditor, /COUNTS AS COVER/);
  assert.match(obstacleEditor, /DIFFICULT TERRAIN/);
  assert.match(obstacleEditor, /EDIT AFFECTED HEXES/);
  assert.match(obstacleEditor, /MOVE ON MAP/);
  assert.match(obstacleEditor, /WALL EDGE/);
  assert.match(obstacleEditor, /3D THICKNESS/);
  assert.match(obstacleEditor, /obstacle-editor-popup/);
  assert.match(obstacleLibrary, /PREMADE OBSTACLES/);
  assert.match(obstacleLibrary, /RESTORE PREMADE/);
  assert.match(obstacleLibrary, /label="NEW OBSTACLE"/);
  assert.match(obstacleLibrary, /UPLOAD 3D FILE \(GLB \/ STL\)/);
  assert.match(obstacleLibrary, /ADD IMAGE/);
  assert.match(obstacleLibrary, /ADD 3D OBJECT/);
  assert.match(obstacleLibrary, /label={isHidden \? 'RESTORE' : 'DELETE'}/);
  assert.match(obstacleLibrary, /icon="settings" label="SETTINGS"/);
  assert.match(obstacleLibrary, /const copyObstacle/);
  const presetStart = obstacleLibrary.indexOf('export const DEFAULT_OBSTACLE_PRESETS');
  const presetEnd = obstacleLibrary.indexOf('] as const', presetStart);
  const premadePresets = obstacleLibrary.slice(presetStart, presetEnd);
  assert.equal((premadePresets.match(/blocksSight: true/g) ?? []).length, 4);
  assert.equal((premadePresets.match(/providesCover: true/g) ?? []).length, 5);
  assert.equal((premadePresets.match(/difficultTerrain: true/g) ?? []).length, 4);
  assert.equal((premadePresets.match(/blocksMovement: false/g) ?? []).length, 4);
  assert.match(premadePresets, /name: 'Junk fence'.*displayMode: 'vertical'.*blocksMovement: true/);
  assert.match(obstacleLibrary, /item\.blocksSight \?\? preset\.blocksSight/);
  assert.match(obstacleLibrary, /item\.providesCover \?\? preset\.providesCover/);
  assert.match(obstacleLibrary, /blocksSight: false/);
  assert.match(obstacleLibrary, /difficultTerrain: false/);
  assert.match(obstaclePanel, /withPremadeObstacleDefaults\(rawItem\)/);
  assert.match(obstacleLibraryEditor, /<Board3DCanvas/);
  assert.match(obstacleLibraryEditor, /initialFocusCell=\{previewObstacle\}/);
  assert.match(obstacleLibraryEditor, /editingObstacleFootprint/);
  assert.match(obstacleLibraryEditor, /obstacle-library-3d-preview/);
  assert.match(obstacleLibraryEditor, /obstacle-default-footprint-preview/);
  assert.match(obstacleLibraryEditor, /DEFAULT WIDTH/);
  assert.match(obstacleLibraryEditor, /DEFAULT LENGTH/);
  assert.match(obstacleLibraryEditor, /3D VISUAL HEIGHT/);
  assert.match(obstacleLibraryEditor, /DEFAULT THICKNESS/);
  assert.match(obstacleLibraryEditor, /[Ww]all height follows the image proportions/);
  assert.match(obstacleLibraryEditor, /CUSTOM SUPPORT HEIGHT/);
  assert.match(obstacleLibraryEditor, /disabled=\{!customSupportHeight\}/);
  assert.match(obstacleLibraryEditor, /supportHeightForPreview/);
  assert.match(obstacleLibraryEditor, /translateText\(/);
  assert.match(obstacleLibraryEditor, /AFFECTED CELLS/);
  assert.match(obstacleLibraryEditor, /ANCHOR CELL ONLY/);
  assert.match(obstacleLibraryEditor, /USE CUSTOM SUPPORT HEIGHT/);
  assert.match(obstacleLibraryEditor, /affected \$\{grid === 'hex'/);
  assert.match(obstacleLibraryEditor, /occupiedCells: occupiedCells\.map/);
  assert.match(obstacleLibraryEditor, /modelPreviewDataUri/);
  assert.match(obstacleLibraryEditor, /testID="obstacle-default-blocks-movement"/);
  assert.match(obstacleLibraryEditor, /testID="obstacle-default-blocks-sight"/);
  assert.match(obstacleLibraryEditor, /testID="obstacle-default-provides-cover"/);
  assert.match(obstacleLibraryEditor, /testID="obstacle-default-difficult-terrain"/);
  assert.match(obstacleLibraryEditor, /existing obstacles keep their current settings/);
  assert.match(obstacleModelEditor, /onPreviewSnapshot=/);
  assert.match(obstacleModelEditor, /modelFormat: modelDataUri \? modelFormat : undefined/);
  assert.match(obstacleModelEditor, /obstacleLibrary=\{previewLibrary\}/);
  assert.match(obstacleModelEditor, /modelFormat\.toUpperCase\(\)/);
  assert.match(obstacleBoard3D, /name: 'EXT_texture_webp'/);
  assert.match(obstacleBoard3D, /libraryItem\?\.modelDataUri && libraryItem\.modelFormat === 'glb'/);
  assert.match(obstacleBoard3D, /const imageUri = libraryItem\?\.imageDataUri \?\? obstacle\.imageDataUri/);
  assert.match(obstacleModelEditor, /SAVE 3D OBJECT/);
  assert.match(modelPreviewSnapshot, /GLView\.takeSnapshotAsync/);
  assert.match(obstacleEditor, /height: extrusionHeight/);
  assert.match(tacticalBoard, /customSupportHeight/);
  assert.match(tacticalBoard, /item\.blocksMovement === undefined \|\| typeof item\.blocksMovement === 'boolean'/);
  assert.match(tacticalBoard, /item\.blocksSight === undefined \|\| typeof item\.blocksSight === 'boolean'/);
  assert.match(tacticalBoard, /item\.providesCover === undefined \|\| typeof item\.providesCover === 'boolean'/);
  assert.match(tacticalBoard, /item\.difficultTerrain === undefined \|\| typeof item\.difficultTerrain === 'boolean'/);
  assert.match(visualizer, /app\.obstacleLibrary/);
  assert.match(visualizer, /pendingObstaclePlacement\.defaultHeight/);
  assert.match(visualizer, /pendingObstaclePlacement\.occupiedCells/);
  assert.match(visualizer, /blocksMovement: pendingObstaclePlacement\.blocksMovement \?\? false/);
  assert.match(visualizer, /blocksSight: pendingObstaclePlacement\.blocksSight \?\? false/);
  assert.match(visualizer, /providesCover: pendingObstaclePlacement\.providesCover \?\? false/);
  assert.match(visualizer, /difficultTerrain: pendingObstaclePlacement\.difficultTerrain \?\? false/);
  assert.match(visualizer, /hit\?\.kind === 'obstacle'/);
  assert.match(visualizer, /<ObstacleEditorPopup/);
  assert.doesNotMatch(visualizer, /obstacleDragEnabled|onObstacleDrop/);
  assert.match(visualizer, /const cameraControlsEnabled = !gmTokenMoveId && !movementMode;/);
  assert.doesNotMatch(visualizer, /const cameraControlsEnabled =[^;]*targetingStep/);
  assert.match(tacticalBoard, /export function isObstacleLibrary/);
  assert.match(tacticalBoard, /obstacle\.difficultTerrain/);
  assert.match(tacticalBoard, /boardSightline/);
  assert.match(tacticalBoard, /movementObstacleOnPath/);
  assert.match(mainScreen, /Line of sight is blocked by/);
  assert.match(mainScreen, /Marked board cover on line · adjust this value manually/);
});

test('3D obstacle volumes show only during affected-hex editing and characters stand on their tops', () => {
  assert.match(visualizer, /selectedObstacleId=\{obstacleId\}\s+editingObstacleFootprint=\{editingObstacleFootprint\}/);
  assert.match(board3d, /props\.editingObstacleFootprint && props\.selectedObstacleId === obstacle\.id && height !== undefined && height > 0/);
  assert.match(board3d, /props\.selectedObstacleId,\s*props\.editingObstacleFootprint/);
  assert.match(board3d, /tokenObstacleSupportElevation\(token, board\.obstacles, board\.grid(?:, board\.metersPerCell)?\)/);
  assert.match(board3d, /const worldHeight = height \/ board\.metersPerCell \* CELL/);
});

test('3D vehicle-artwork sides use sampled color or the saved custom color', () => {
  assert.match(board3d, /const sampledColor = dominantVisibleArtworkColor\(artwork\)/);
  assert.match(board3d, /token\.artworkModelColor[\s\S]*?colorHex\(token\.artworkModelColor\)/);
  assert.match(board3d, /color: sideTint\.clone\(\)\.multiplyScalar\(0\.72\)/);
});

test('obstacle editor shares the bottom-bounded tool-panel layout', () => {
  const obstacleEditor = readFileSync(resolve(testDirectory, '../components/tactical/ObstacleEditorPopup.tsx'), 'utf8');
  assert.match(obstacleEditor, /top: props\.topOffset/);
  assert.match(obstacleEditor, /right: props\.rightOffset/);
  assert.match(obstacleEditor, /bottom: props\.bottomOffset/);
  assert.match(obstacleEditor, /alignItems: 'center'/);
  assert.match(obstacleEditor, /justifyContent: 'flex-end'/);
  assert.match(visualizer, /setObstacleId\(hit\.id\);\s*setTab\(null\)/);
});

test('obstacle placement remains active after placement until explicitly canceled', () => {
  const obstaclePanel = readFileSync(resolve(testDirectory, '../components/tactical/ObstaclePanel.tsx'), 'utf8');
  const placementStart = visualizer.indexOf("if (tab === 'obstacles' && pendingObstaclePlacement)");
  const placementEnd = visualizer.indexOf('if (editingObstacleFootprint && obstacleId)', placementStart);
  assert.ok(placementStart >= 0 && placementEnd > placementStart);
  const placement = visualizer.slice(placementStart, placementEnd);
  assert.match(placement, /if \(hit\) \{[\s\S]*?setNotice\('That cell is occupied\. Choose an open hex or cancel placement\.'\);[\s\S]*?return;/);
  assert.doesNotMatch(placement, /setPendingObstaclePlacement\(null\)/);
  assert.doesNotMatch(placement, /setObstacleId\(/);
  assert.match(visualizer, /onCancelPlacement=\{\(\) => setPendingObstaclePlacement\(null\)\}/);
  assert.match(obstaclePanel, /Placement stays active until canceled/);

  const existingObstacleBranch = visualizer.indexOf(
    "if ((tab === null || tab === 'obstacles') && !targetingStep && hit?.kind === 'obstacle')",
  );
  const existingObstacleBranchEnd = visualizer.indexOf(
    "if ((tab === null || tab === 'obstacles') && !targetingStep && obstacleId)",
    existingObstacleBranch,
  );
  assert.ok(existingObstacleBranch >= 0 && existingObstacleBranchEnd > existingObstacleBranch);
  assert.match(visualizer.slice(existingObstacleBranch, existingObstacleBranchEnd), /setObstacleId\(hit\.id\)/);
});

test('regular movement is no longer in the simplified Actions popup, but remains in the full calculator', () => {
  const start = mainScreen.indexOf('const apActionsPopup');
  const end = mainScreen.indexOf('\n  const ', start + 1);
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(mainScreen.slice(start, end), /MOVE 1 HEX/);
  assert.match(mainScreen, /MOVE 1 HEX/);
});
