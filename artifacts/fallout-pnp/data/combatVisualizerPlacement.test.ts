import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const combat = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
const board2D = readFileSync(new URL('../components/tactical/BoardCanvas.tsx', import.meta.url), 'utf8');
const board3D = readFileSync(new URL('../components/tactical/Board3DCanvas.tsx', import.meta.url), 'utf8');
const boardArtworkManager = readFileSync(new URL('../components/tactical/BoardArtworkManagerModal.tsx', import.meta.url), 'utf8');
const mapSettingsPanel = readFileSync(new URL('../components/tactical/SettingsPanel.tsx', import.meta.url), 'utf8');
const obstaclePanel = readFileSync(new URL('../components/tactical/ObstaclePanel.tsx', import.meta.url), 'utf8');
const obstacleLibrary = readFileSync(new URL('../components/tactical/ObstacleLibraryManager.tsx', import.meta.url), 'utf8');
const buildingEditor = readFileSync(new URL('../components/tactical/BuildingLibraryItemEditor.tsx', import.meta.url), 'utf8');

test('staged placement checks blocking obstacles before moving the combatant to a selected grid cell', () => {
  const onTapStart = combat.indexOf('const onTap =');
  const pendingBranchStart = combat.indexOf('if (pendingPlacement)', onTapStart);
  const pendingBranchEnd = combat.indexOf('if (gmTokenMoveId)', pendingBranchStart);
  const tokenSelectionStart = combat.indexOf("if (gm && !targetingStep && hit?.kind === 'token')", onTapStart);
  const pendingBranch = combat.slice(pendingBranchStart, pendingBranchEnd);

  assert.ok(onTapStart >= 0 && pendingBranchStart > onTapStart && pendingBranchEnd > pendingBranchStart);
  assert.ok(tokenSelectionStart > pendingBranchStart, 'placement taps must be handled before map token selection');
  assert.match(pendingBranch, /boardPlacementBlocker\(destination, board/);
  assert.match(pendingBranch, /setPendingPlacement\(destination\)/);
  assert.doesNotMatch(pendingBranch, /setPendingPlacement\(null\)|setTab\(null\)/);
  assert.match(combat, /const destinationBlocker = token && boardPlacementBlocker/);
  assert.match(combat, /boardPlacementBlocker\(pendingPlacement, board/);
});

test('vehicle placement is staged for confirmation and token settings contain no movement actions', () => {
  const spawn = readFileSync(new URL('../components/tactical/SpawnPanel.tsx', import.meta.url), 'utf8');
  const tokenPanel = readFileSync(new URL('../components/tactical/TokenPanel.tsx', import.meta.url), 'utf8');
  assert.match(spawn, /onPlaceVehicle: \(vehicle: Character\) => void/);
  assert.match(spawn, /props\.onPlaceVehicle\(ch\)/);
  assert.match(spawn, /onPress=\{\(\) => props\.onPlaceVehicle\(vehicle\)\}/);
  assert.doesNotMatch(spawn, /makeBoardToken|props\.update\(b => \(\{ \.\.\.b, tokens:/);
  assert.match(spawn, /availableVehicleCharacters/);
  assert.doesNotMatch(tokenPanel, /every combatant occupies one cell/);
  assert.doesNotMatch(tokenPanel, /props\.move|REMOVE FROM BOARD|VEHICLE 2D MAP ICON|CREW/);
  assert.match(combat, /const stagePlacement = \(character: Character, keepSpawnPanel = false, initialCell\?: BoardCell\)/);
  assert.match(combat, /setTab\(keepSpawnPanel \? 'spawn' : null\)/);
  assert.match(combat, /if \(blocker\) \{ setNotice\(explainBlocker\(blocker, 'Placement'\)\); return; \}/);
  assert.match(combat, /const cameraControlsEnabled = !gmTokenMoveId && !movementMode;/);
  assert.match(combat, /'PLACE DEVICE'[\s\S]*?'PLACE VEHICLE' : 'PLACE CHARACTER'/);
});

test('trap devices reuse staged placement preview, toolbar confirmation, and cancellation', () => {
  assert.match(combat, /pendingTrapPlacement\?: \{/);
  assert.match(combat, /stagePlacement\(pending\.character, false, pending\.initialCell \?\? undefined\)/);
  assert.match(combat, /p\.onConfirmTrapPlacement\(pendingDevice, pendingPlacement\)/);
  assert.match(combat, /p\.onCancelTrapPlacement\?\.\(\)/);
  assert.match(combat, /Move the device preview, then confirm/);
  assert.match(combat, /if \(!p\.actionMenuDismissRequest\) return;[\s\S]*?setPopup\(current => current === 'actions' \? null : current\)/);
  assert.match(combat, /testID="combat-visualizer-confirm-placement"/);
  assert.match(combat, /testID="combat-visualizer-cancel-placement"/);
});

test('placing any vehicle from the search collapses the spawn panel', () => {
  assert.match(combat, /onPlaceVehicle=\{vehicle => \{\s*const isNewVehicle = !chars\.some\(character => character\.id === vehicle\.id\);[\s\S]*?if \(isNewVehicle\) app\.addCharacter\(vehicle\);[\s\S]*?stagePlacement\(vehicle\);/);
  assert.match(combat, /setTab\(keepSpawnPanel \? 'spawn' : null\)/);
});

test('token settings place size and elevation controls beside the direction dial', () => {
  const tokenPanel = readFileSync(new URL('../components/tactical/TokenPanel.tsx', import.meta.url), 'utf8');
  const tacticalUi = readFileSync(new URL('../components/tactical/ui.tsx', import.meta.url), 'utf8');
  const closeButtonIndex = tokenPanel.indexOf('testID="token-settings-close"');
  const settingsStart = tokenPanel.lastIndexOf('<Section', closeButtonIndex);
  const settingsEnd = tokenPanel.indexOf('</Section>', closeButtonIndex);
  const settings = tokenPanel.slice(settingsStart, settingsEnd);
  assert.match(settings, /flexDirection: 'row', alignItems: 'center', gap: 8[\s\S]*?<FacingDial[\s\S]*?flex: 1, gap: 6, minWidth: 0[\s\S]*?label=\{tr\('DISPLAY SIZE'\)\}[\s\S]*?label=\{tr\('ELEVATION \(M\)'\)\}/);
  assert.match(tokenPanel, /width: Math\.max\(1, Math\.min\(20, token\.width \+ delta\)\)/);
  assert.match(tokenPanel, /length: Math\.max\(1, Math\.min\(20, token\.length \+ delta\)\)/);
  assert.match(settings, /<Btn compact square icon="minus"[\s\S]*?token-facing-step-minus[\s\S]*?token-facing-compass-value[\s\S]*?\{compassHeading\.direction\}[\s\S]*?<Btn compact square icon="plus"[\s\S]*?token-facing-step-plus/);
  assert.doesNotMatch(settings, /compassHeading\.text|°/);
  assert.match(tacticalUi, /<Btn compact square icon="minus"[\s\S]*?<Btn compact square icon="plus"/);
  assert.match(tacticalUi, /width: compact \? 32 : 38, height: compact \? 32 : 38/);
  assert.doesNotMatch(tokenPanel, /DISPLAY WIDTH|DISPLAY LENGTH/);
  assert.doesNotMatch(tokenPanel, /Board framing never changes the character-sheet portrait/);
});

test('spawn panel lists only unplaced vehicles and localizes the Place Vehicles section', () => {
  const spawn = readFileSync(new URL('../components/tactical/SpawnPanel.tsx', import.meta.url), 'utf8');
  assert.match(spawn, /title=\{tr\('PLACE VEHICLES'\)\}/);
  assert.match(spawn, /const availableVehicleCharacters = props\.characters\.filter/);
  assert.match(spawn, /!!character\.vehicle && !character\.inStorage && !onBoard\.has\(character\.id\)/);
  assert.match(spawn, /availableVehicleCharacters\.map\(vehicle/);
  assert.match(spawn, /props\.onPlaceVehicle\(vehicle\)/);
  assert.doesNotMatch(spawn, /people\.map|ADD EXISTING TO BOARD/);
  assert.doesNotMatch(spawn, /Drag empty map space to pan/);

  const localizedKeys = [
    'PLACE VEHICLES',
    'PLACE VEHICLE',
    'Choose a vehicle, tap a hex to set its starting position, then confirm or cancel.',
    'No existing vehicles are available to place.',
    'Character in Vehicle',
    '{0} is currently assigned as {1} in {2}. If you continue, confirming placement will remove them from that vehicle. Continue?',
    'pilot',
    'gunner',
    'passenger (seat {0})',
  ];
  const translations = JSON.parse(readFileSync(new URL('./locales/vehicle-placement.json', import.meta.url), 'utf8')) as Record<string, Record<string, string>>;
  for (const locale of ['fr', 'it', 'de', 'es-ES', 'es-MX', 'ja', 'pl', 'pt-BR', 'ru', 'zh-Hans', 'zh-Hant']) {
    for (const key of localizedKeys) {
      assert.ok(translations[locale]?.[key], `${locale} should translate "${key}"`);
      assert.notEqual(translations[locale][key], key, `${locale} should translate "${key}"`);
    }
  }
});

test('assigned vehicle crew receive a role-specific warning and are released only when placement is confirmed', () => {
  const requestStart = combat.indexOf('const requestCharacterPlacement =');
  const confirmStart = combat.indexOf('const confirmPlacement =', requestStart);
  const request = combat.slice(requestStart, confirmStart);
  const confirmEnd = combat.indexOf('const cancelPlacement =', confirmStart);
  const confirm = combat.slice(confirmStart, confirmEnd);
  const placeButtonStart = combat.indexOf('testID={`combat-visualizer-place-character-${character.id}`}');
  const placeButtonEnd = combat.indexOf('/>', placeButtonStart);
  const placeButton = combat.slice(placeButtonStart, placeButtonEnd);

  assert.ok(requestStart >= 0 && confirmStart > requestStart && confirmEnd > confirmStart);
  assert.match(request, /findVehicleCrewAssignment\(chars, characterId\)/);
  assert.match(request, /assignment\.vehicle\.name/);
  assert.match(request, /assignment\.seat\.kind === 'pilot'/);
  assert.match(request, /assignment\.seat\.kind === 'gunner'/);
  assert.match(request, /localizedConfirm\(title, message\)/);
  assert.match(request, /LocalizedAlert\.alert\(title, message/);
  assert.match(request, /stagePlacement\(character\)/);
  assert.match(placeButton, /requestCharacterPlacement\(character\.id\)/);
  assert.match(confirm, /findVehicleCrewAssignment\(chars, pendingPlacement\.characterId\)/);
  assert.match(confirm, /assignVehicleSeatExclusive/);
  assert.match(confirm, /updateCharacter: app\.updateCharacter/);
  assert.match(confirm, /savePlacementToken\(updateBoard\(current\)\)/);
});

test('vehicle model-front alignment stays separate from its board-facing direction', () => {
  const tokenPanel = readFileSync(new URL('../components/tactical/TokenPanel.tsx', import.meta.url), 'utf8');
  const modelManager = readFileSync(new URL('../components/tactical/ModelManagerModal.tsx', import.meta.url), 'utf8');
  assert.match(tokenPanel, /onChange=\{facing => props\.patch\(token\.characterId, \{ facing \}\)\}/);
  assert.doesNotMatch(tokenPanel, /modelRotationY|artworkRotationY/);
  assert.match(modelManager, /modelRotationY: hasModel \? draft\.modelRotationY : undefined/);
  assert.match(modelManager, /facing: 0,[\s\S]*?elevation: 0/);
  assert.match(boardArtworkManager, /const \[artworkRotationY, setArtworkRotationY\] = useState\(token\.artworkRotationY \?\? 0\)/);
  assert.match(boardArtworkManager, /testID="board-artwork-preview-controls"[\s\S]*?flexDirection: 'row'/);
  assert.match(boardArtworkManager, /FacingDial[\s\S]*?value=\{artworkRotationY\}[\s\S]*?label=\{\`\$\{tr\('BOARD ARTWORK'\)\} \$\{tr\('FACING'\)\}\`\}[\s\S]*?testID="board-artwork-facing-dial"/);
  assert.match(boardArtworkManager, /previewToken[\s\S]*?facing: token\.facing,\s*artworkRotationY,/);
  assert.match(boardArtworkManager, /patch\.artworkRotationY = artworkRotationY/);
  assert.doesNotMatch(boardArtworkManager, /patch\.facing\s*=/);
  assert.match(boardArtworkManager, /rotate: `\$\{artworkRotationY\}deg`/);
  const previewStart = boardArtworkManager.indexOf('testID="board-artwork-preview"');
  const previewEnd = boardArtworkManager.indexOf('testID="board-artwork-facing-dial"', previewStart);
  const preview = boardArtworkManager.slice(previewStart, previewEnd);
  const markerStart = preview.indexOf('<View pointerEvents="none" style={{');
  const markerEnd = preview.indexOf('</View>', markerStart);
  assert.ok(markerStart >= 0 && markerEnd > markerStart);
  assert.doesNotMatch(preview.slice(markerStart, markerEnd), /transform:/);
  assert.match(board3D, /facingGroup\.rotation\.y = -facing \* Math\.PI \/ 180/);
  assert.match(board3D, /artworkTransform\.rotation\.y = -THREE\.MathUtils\.degToRad\(token\.artworkRotationY \?\? 0\)/);
  assert.match(board3D, /if \(props\.previewOnlyFacingIndicator && isVehicle\) \{\s*makePreviewFacingArrow\(\s*combatMotionGroup,/);
  assert.doesNotMatch(board3D, /makePreviewFacingArrow\(\s*facingGroup/);
  assert.match(board2D, /const vehicleArtworkFacing = facing \+ \(t\.artworkRotationY \?\? 0\)/);
  assert.match(board2D, /<RecoverableSvgImage reloadKey=\{assetReloadKey\} href=\{uri\} x=\{-t\.width \* CELL \/ 2\} y=\{-t\.length \* CELL \/ 2\}/,
    'vehicle artwork bounds are centered on the hex anchor before facing rotation');
});

test('generated vehicle model offers persistent XYZ position sliders applied to the 3D preview', () => {
  assert.match(boardArtworkManager, /Label>\{tr\('POSITION \(HEX UNITS\)'\)\}/);
  assert.match(boardArtworkManager, /testID=\{`board-artwork-model-offset-\$\{axis\.toLowerCase\(\)\}`\}/);
  assert.match(boardArtworkManager, /const key = `modelOffset\$\{axis\}` as const/);
  assert.match(boardArtworkManager, /modelOffsetX: modelDraft\.modelOffsetX/);
  assert.match(boardArtworkManager, /modelOffsetY: modelDraft\.modelOffsetY/);
  assert.match(boardArtworkManager, /modelOffsetZ: modelDraft\.modelOffsetZ/);
  assert.match(board3D, /const artworkTransform = new THREE\.Group\(\);[\s\S]*?artworkTransform\.position\.set\(token\.modelOffsetX \?\? 0, token\.modelOffsetY \?\? 0, token\.modelOffsetZ \?\? 0\)/);
  assert.match(board3D, /artworkTransform\.add\(model\)/);
  assert.match(board3D, /groundY \+ \(isVehicle \|\| token\.modelDataUri \? token\.modelOffsetY \?\? 0 : 0\) \+ artHeight/);
});

test('model transform sliders track mouse drags without hijacking vertical menu scrolling', () => {
  const modelManager = readFileSync(new URL('../components/tactical/ModelManagerModal.tsx', import.meta.url), 'utf8');
  assert.match(modelManager, /onPointerDown=\{handlePointerDown as never\}/);
  assert.match(modelManager, /onPointerMove=\{handlePointerMove as never\}/);
  assert.match(modelManager, /onPointerUp=\{handlePointerFinish as never\}/);
  assert.match(modelManager, /event\.pointerType !== 'mouse'/);
  assert.match(modelManager, /if \(Math\.abs\(dy\) > Math\.abs\(dx\) \* 1\.15\) \{\s*gesture\.axis = 'vertical';/);
  assert.match(modelManager, /if \(gesture\.axis === 'horizontal'\) updateFromPosition\(gesture\.startLocalX \+ dx\)/);
  assert.match(modelManager, /touchAction: 'pan-y'/);
  assert.doesNotMatch(modelManager, /onMoveShouldSetResponder=\{\(\) => false\}/);
});

test('cinematic camera is map-configured and starts only for new 3D shot sequences', () => {
  assert.match(mapSettingsPanel, /<Section title=\{tr\('VISUAL OPTIONS'\)\}>[\s\S]*?testID="combat-map-cinematic-camera-toggle"/);
  assert.match(mapSettingsPanel, /testID="combat-map-cinematic-camera-toggle"/);
  assert.match(mapSettingsPanel, /cinematicCameraEnabled: !board\.cinematicCameraEnabled/);
  assert.match(mapSettingsPanel, /camera is inactive in 2D/i);
  const threeDBranchStart = combat.indexOf('{threeD ? (');
  const twoDBranchStart = combat.indexOf('<BoardCanvas', threeDBranchStart);
  const threeDBranch = combat.slice(threeDBranchStart, twoDBranchStart);
  const twoDBranch = combat.slice(twoDBranchStart, combat.indexOf(')}', twoDBranchStart));
  assert.match(threeDBranch, /cinematicCameraEnabled=\{!!board\.cinematicCameraEnabled\}/);
  assert.doesNotMatch(twoDBranch, /cinematicCameraEnabled/);
  assert.match(board3D, /const lastShotBatchKeyRef = useRef\(shotBatchKey\)/);
  assert.match(board3D, /shotBatchKey && shotBatchKey !== previousShotBatchKey/);
  assert.match(board3D, /if \(!props\.cinematicCameraActive && props\.sightlineCells/);
  assert.match(board3D, /if \(!props\.cinematicCameraActive && actor && target\)/);
});

test('map settings group terrain, grid, shared lighting, driving terrain, and visuals in order', () => {
  const terrainIndex = mapSettingsPanel.indexOf('<Section title="TERRAIN IMAGE">');
  const gridIndex = mapSettingsPanel.indexOf('<Section title="GRID">');
  const lightingIndex = mapSettingsPanel.indexOf("<Section title={tr('LIGHTING & ATMOSPHERE')}>");
  const visualIndex = mapSettingsPanel.indexOf("<Section title={tr('VISUAL OPTIONS')}>");
  assert.ok(terrainIndex >= 0 && terrainIndex < gridIndex);
  assert.ok(gridIndex < lightingIndex && lightingIndex < visualIndex);

  const lightingSection = mapSettingsPanel.slice(lightingIndex, visualIndex);
  assert.match(lightingSection, /combat-map-weather-solar-toggle/);
  assert.match(lightingSection, /TACTICAL_WEATHER_GROUPS\.map/);
  assert.match(lightingSection, /TACTICAL_WEATHER_PRESETS\.filter\(preset => preset\.group === group\.id\)/);
  assert.match(lightingSection, /TACTICAL_MOON_PHASES\.map/);
  assert.match(lightingSection, /PilotTerrainPicker/);
  assert.match(lightingSection, /tacticalTimeOfDayForWeatherPreset\(preset\.id, moonPhase\)/);
  assert.match(lightingSection, /tacticalTimeOfDayForConditions\(lightingCondition, phase\.id\)/);
  assert.match(lightingSection, /timeOfDay: automaticTimeOfDay/);
  assert.match(board3D, /timeOfDay: board\.weatherPresetId\s*\?/);
  assert.match(board3D, /weatherPresetId: board\.weatherPresetId/);
  assert.doesNotMatch(mapSettingsPanel, /TACTICAL_TIMES_OF_DAY\.map|TACTICAL_ATMOSPHERE_PRESETS\.map/);

  const visualSection = mapSettingsPanel.slice(visualIndex);
  assert.match(visualSection, /combat-map-remove-bases-toggle/);
  assert.match(visualSection, /combat-map-animate-standee-gifs-toggle/);
  assert.match(visualSection, /combat-map-cinematic-camera-toggle/);
});

test('place-character menu separates available combatants from removable board characters', () => {
  assert.match(combat, /const placedCharacterIds = new Set\(board\.tokens\.map\(token => token\.characterId\)\)/);
  assert.match(combat, /const offBoardCharacters = chars\.filter\(character =>\s*!character\.vehicle && !character\.inStorage && !placedCharacterIds\.has\(character\.id\)/);

  const placeMenuStart = combat.indexOf("{tab === 'place' ? (");
  const placeMenuEnd = combat.indexOf("{tab === 'token' ?", placeMenuStart);
  const placeMenu = combat.slice(placeMenuStart, placeMenuEnd);
  assert.ok(placeMenuStart >= 0 && placeMenuEnd > placeMenuStart);
  assert.match(placeMenu, /offBoardCharacters\.map\(character/);
  assert.match(placeMenu, /!offBoardCharacters\.length/);
  const placementList = placeMenu.slice(0, placeMenu.indexOf('combat-visualizer-remove-character-section'));
  assert.doesNotMatch(placementList, /character\.vehicle|board\.tokens\.some/);
  assert.match(placeMenu, /boardCharactersToRemove\.map\(character/);
  assert.match(placeMenu, /icon=\{character\.vehicle \? 'car' : 'trash-2'\}/);
});

test('the bottom portrait is the only token-settings opener', () => {
  const dock = readFileSync(new URL('../components/tactical/CombatHudDock.tsx', import.meta.url), 'utf8');
  assert.match(combat, /const openTokenSettings = \(\) =>/);
  assert.match(combat, /onOpenTokenControls=\{openTokenSettings\}/);
  assert.match(combat, /if \(tab === 'token'\) setTab\(null\)/);
  assert.doesNotMatch(combat, /\{ t: 'token', icon:/);
  assert.match(dock, /testID="combat-hud-token-settings"/);
  assert.match(dock, /variant="portrait"/);
});

test('2D tokens, the lower HUD, and vehicle crew badges use tag-aware cropped portraits', () => {
  const hudPortrait = readFileSync(new URL('../components/tactical/CombatantPortrait.tsx', import.meta.url), 'utf8');
  assert.match(board2D, /defaultRaceTokenPortrait\(ch\.race, getCharacterRaceTagIds\(ch\)\)/);
  assert.match(board2D, /const customArtwork = t\.imageDataUri \|\| ch\?\.portrait/);
  assert.match(board2D, /customArtwork \|\| \(ch \? defaultRaceTokenPortrait/);
  assert.match(board2D, /fallbackCharacterArtwork \? 'xMidYMid meet' : 'xMidYMid slice'/);
  assert.match(board2D, /defaultRacePortrait\(member\.race, getCharacterRaceTagIds\(member\)\)/);
  assert.match(hudPortrait, /showFallbackCharacterArtwork && character && !isVehicle/);
  assert.match(hudPortrait, /defaultRacePortrait\(character\.race, getCharacterRaceTagIds\(character\)\)/);
  assert.match(hudPortrait, /contentFit="cover"[\s\S]*?contentPosition=\{\{ left: '50%', top:/);
  assert.match(hudPortrait, /showFallbackCharacterArtwork/);
  assert.match(board3D, /defaultRacePortrait\(crewMember\.race, getCharacterRaceTagIds\(crewMember\)\)/);
});

test('3D fallback standees keep cutouts while custom artwork preserves its supplied background and alpha', () => {
  assert.match(board3D, /defaultRaceStandee3D\(character\.race, characterRaceTagIds\)/);
  assert.match(
    board3D,
    /defaultRaceStandeeScaleMultiplier\(\s*character\.race,\s*characterRaceTagIds,\s*hasCustomCharacterArtwork,\s*character\.bestiaryTemplateId,\s*\)/,
  );
  assert.match(board3D, /const removeWhiteBackground = !hasCustomCharacterArtwork/);
  assert.match(board3D, /uniform float standeeRemoveWhiteBackground/);
  assert.match(board3D, /standeeRemoveWhiteBackground \* standeeHasWhiteBackground\(\) \* standeeWhitePixel/);
  assert.match(
    board3D,
    /Math\.min\(1\.55, 0\.85 \* \(token\.imageScale \?\? trapScale\)\)\s*\*\s*visualSize \* characterImageScaleMultiplier \* \(token\.standeeScaleY \?\? 1\)/,
  );
  assert.match(board3D, /imageAspect\)\s*\* visualSize \* characterImageScaleMultiplier \* \(token\.standeeScaleX \?\? 1\)/);
  assert.match(board3D, /characterImageScaleMultiplier \* \(token\.standeeScaleY \?\? 1\)/);
  assert.match(board3D, /standeeArtGroup\.position\.set\([\s\S]*token\.modelOffsetX \?\? 0,[\s\S]*token\.modelOffsetY \?\? 0,[\s\S]*token\.modelOffsetZ \?\? 0/);
  assert.match(board3D, /function createStandeeOutlineMaterial\(\s*texture: THREE\.Texture,\s*tint: THREE\.Color,\s*removeWhiteBackground: boolean,/);
  assert.match(board3D, /float standeeHasWhiteBackground\(\)/);
  assert.match(board3D, /diffuseColor\.a \*= 1\.0 - standeeWhiteKey/);
  assert.match(board3D, /diffuseColor\.rgb = standeeOutlineTint/);
  assert.match(board3D, /const themeOutline = colorHex\(color\.primary\)/);
  assert.match(board3D, /outerOutline\.scale\.copy\(image\.scale\)\.multiplyScalar\(1\.06\)/);
  assert.match(board3D, /innerOutline\.scale\.copy\(image\.scale\)\.multiplyScalar\(1\.03\)/);
});

test('trap tokens use dedicated themed artwork and equipment exposes their artwork editor', () => {
  assert.match(board2D, /ch\?\.combatDevice[\s\S]*trapIconSvgDataUri/);
  assert.match(board3D, /character\.combatDevice[\s\S]*trapIconSvgDataUri/);
  assert.match(boardArtworkManager, /trapIconAsset/);
  const equipment = readFileSync(new URL('../app/(tabs)/equipment.tsx', import.meta.url), 'utf8');
  const editor = readFileSync(new URL('../components/tactical/TrapTokenArtworkModal.tsx', import.meta.url), 'utf8');
  assert.match(equipment, /testID=\{`trap-art-preview-\$\{weapon\.id\}`\}/);
  assert.match(equipment, /onEditTrapArtwork=\{\(\) => setEditingTrapArtwork\(item\)\}/);
  assert.match(editor, /TRAP_ICON_IDS\.map/);
  assert.match(editor, /pickBoardImage\(board/);
  assert.match(editor, /trap-art-scale-up/);
  assert.match(editor, /trap-art-save/);
});

test('directed standees default to a centered 2.5D camera-facing sprite that mirrors by rendered plane side', () => {
  assert.match(board3D, /const cameraFacingStandee = directionalStandee && token\.standeeBillboard !== false/);
  assert.match(board3D, /const image: THREE\.Sprite \| THREE\.Mesh = directionalStandee\s*\?\s*new THREE\.Mesh/);
  assert.match(board3D, /if \(cameraFacingStandee\) runtime\.billboards\.push\(standeeArtGroup\)/);
  assert.match(board3D, /side: THREE\.DoubleSide/);
  assert.match(board3D, /cameraFacingStandee \? 0 : -\(facing \+ preview\) \* Math\.PI \/ 180/);
  assert.match(board3D, /cameraFacing: cameraFacingStandee/);
  assert.match(board3D, /standee\.group\.scale\.x = isCameraOnStandeeFront\([\s\S]*?standeeArtworkFrontHeading\(standee\.facing \+ standee\.rotation\)/);
  assert.match(board3D, /isCameraOnStandeeFront\(/);
  assert.match(board3D, /updateCameraFacingStandeeSides\(runtime\)/);
  assert.match(board3D, /if \(!standee\.cameraFacing\) standee\.group\.rotation\.y = -\(facing \+ rotation\) \* Math\.PI \/ 180/);
  assert.doesNotMatch(board3D, /standeeMirrored/);
});

test('remove bases is a saved map option that keeps character facing arrows at ground level', () => {
  assert.match(mapSettingsPanel, /<Section title=\{tr\('VISUAL OPTIONS'\)\}>[\s\S]*?testID="combat-map-remove-bases-toggle"/);
  assert.match(mapSettingsPanel, /set\(\{ removeBases: !board\.removeBases \}\)/);
  assert.match(board3D, /const miniatureBaseTopY = board\.removeBases \? 0 : MINIATURE_BASE_TOP/);
  assert.match(board3D, /if \(!board\.removeBases\) \{\s*const baseTint = token\.baseColor/);
  assert.match(board3D, /figureGroup\.position\.y = miniatureBaseTopY/);
  assert.match(board3D, /makeBaseFacingTriangle\([\s\S]*?miniatureBaseTopY/);
  assert.match(board3D, /triangle\.position\.y = topY \+ 0\.002/);
});

test('display size scales character bases and their facing indicator together', () => {
  const tokenPanel = readFileSync(new URL('../components/tactical/TokenPanel.tsx', import.meta.url), 'utf8');
  assert.match(tokenPanel, /const resizeArtwork = \(size: number\) => \{[\s\S]*?width: Math\.max[\s\S]*?length: Math\.max/);
  assert.match(board3D, /const baseScale = Math\.max\(token\.width, token\.length\)/);
  assert.match(board3D, /new THREE\.CylinderGeometry\(0\.44 \* baseScale, 0\.44 \* baseScale, 0\.08, 24\)/);
  assert.match(board3D, /new THREE\.CylinderGeometry\(0\.445 \* baseScale, 0\.445 \* baseScale, 0\.018, 24\)/);
  assert.match(board3D, /board\.removeBases \? 1 : baseScale/);
});

test('the map animation option animates only enabled 3D standee GIFs and keeps first-frame fallback', () => {
  const artworkModal = readFileSync(new URL('../components/tactical/BoardArtworkManagerModal.tsx', import.meta.url), 'utf8');
  const modelModal = readFileSync(new URL('../components/tactical/ModelManagerModal.tsx', import.meta.url), 'utf8');
  assert.match(mapSettingsPanel, /testID="combat-map-animate-standee-gifs-toggle"/);
  assert.match(mapSettingsPanel, /set\(\{ animateStandeeGifs: !board\.animateStandeeGifs \}\)/);
  assert.match(board3D, /addTexture\(runtime, characterImage[\s\S]*?true, board\.animateStandeeGifs === true\)/);
  assert.match(board3D, /cachedAnimatedGifDataUri\(uri, runtime\.animatedGifDataCache\)/);
  assert.match(board3D, /runtime\.animatedGifTextures\.get\(uri\)/);
  assert.match(board3D, /runtime\.animatedGifTextures\.set\(uri,/);
  assert.match(board3D, /updateAnimatedGifTextures\(runtime, now\)/);
  assert.match(board3D, /firstFrameArtworkUri\(uri\)/);
  assert.match(artworkModal, /animateStandeeGifs: board\.animateStandeeGifs/);
  assert.match(modelModal, /animateStandeeGifs: board\.animateStandeeGifs/);
});

test('uploaded map backgrounds mirror-repeat from their saved 2D and 3D bounds', () => {
  assert.match(board2D, /backgroundTextureColumns \?\? board\.columns/);
  assert.match(board2D, /<Pattern[\s\S]*?patternUnits="userSpaceOnUse"[\s\S]*?scale\(-1 1\)[\s\S]*?scale\(1 -1\)[\s\S]*?scale\(-1 -1\)/);
  assert.match(board3D, /THREE\.MirroredRepeatWrapping/);
  assert.match(board3D, /textureBounds\.width,[\s\S]*?textureBounds\.height/);
  assert.match(mapSettingsPanel, /backgroundTextureColumns: board\.columns,[\s\S]*?backgroundTextureRows: board\.rows/);
  assert.match(mapSettingsPanel, /backgroundDataUri: undefined,[\s\S]*?backgroundTextureColumns: board\.columns,[\s\S]*?backgroundTextureRows: board\.rows/);
});

test('building editor, shotgun-shack preset, 2D/3D roofs, and roof toggle are connected', () => {
  assert.match(obstaclePanel, /BUILDINGS \/ PROPS \/ OBSTACLES/);
  assert.match(obstaclePanel, /BUILDING & OBSTACLE LIBRARY/);
  assert.match(obstacleLibrary, /preset-shotgun-shack/);
  assert.match(obstacleLibrary, /shotgun-shack-wood\.png/);
  assert.match(obstacleLibrary, /shotgun-shack-tin\.jpg/);
  assert.match(obstacleLibrary, /roofStyle: 'gable'/);
  assert.match(buildingEditor, /building-workshop-3d-preview/);
  assert.match(buildingEditor, /building-wall-texture-/);
  assert.match(buildingEditor, /testID=\{`building-roof-\$\{style\}`\}/);
  assert.match(buildingEditor, /const ROOFS: BuildingRoofStyle\[\] = \['none', 'flat', 'gable', 'pyramid', 'corrugated', 'ruined'\]/);
  assert.match(buildingEditor, /testID="building-grid-editor"/);
  assert.match(buildingEditor, /building-grid-tool-\$\{tool\}/);
  assert.match(buildingEditor, /\['stairs', 'STAIRS'\][\s\S]*?\['bridge', 'BRIDGE'\]/);
  assert.match(buildingEditor, /building-floor-add/);
  assert.match(buildingEditor, /fullScreen \? 'fullScreen'/);
  assert.match(buildingEditor, /testID="building-corner-beams-toggle"/);
  assert.match(buildingEditor, /testID="building-walls-block-movement"/);
  assert.match(buildingEditor, /testID="building-walls-block-sight"/);
  assert.match(buildingEditor, /testID="building-doorway-blocks-movement"/);
  assert.match(buildingEditor, /testID="building-doorway-blocks-sight"/);
  assert.match(buildingEditor, /<ColorControl[\s\S]*?testID="building-corner-beam-color"/);
  assert.match(board3D, /gabledRoofPanelPlacements/);
  assert.match(board3D, /pyramidRoofTriangles/);
  assert.match(board3D, /buildingWallSegmentPlacement/);
  assert.match(board3D, /addGridBuildingWalls/);
  assert.match(board3D, /building\.roofStyle === 'corrugated'/);
  assert.match(board3D, /building\.roofStyle === 'ruined'/);
  assert.match(board3D, /building\.cornerBeams !== false/);
  assert.match(board2D, /o\.buildingRulesVersion === 1 \? o : building/);
  assert.match(board3D, /obstacle\.buildingRulesVersion === 1 \? obstacle : building/);
  assert.match(combat, /doorwayBlocksMovement: pendingObstaclePlacement\.building\.doorwayBlocksMovement/);
  assert.match(combat, /doorwayBlocksSight: pendingObstaclePlacement\.building\.doorwayBlocksSight/);
  assert.match(buildingEditor, /pickBoardModel\(\['glb', 'stl'\]\)/);
  assert.match(board2D, /o\.displayMode === 'building'[\s\S]*?board\.roofsHidden/);
  assert.match(board3D, /addBuildingWalls[\s\S]*?addBuildingRoof[\s\S]*?!board\.roofsHidden/);
  assert.match(combat, /hasRoofedBuildings/);
  assert.match(combat, /combat-visualizer-roof-toggle/);
});

test('Campaign Tool Chest exposes the full-screen reusable props and buildings library', () => {
  const campaignTools = readFileSync(new URL('../components/CampaignToolsPanel.tsx', import.meta.url), 'utf8');
  const campaign = readFileSync(new URL('../app/(tabs)/campaign.tsx', import.meta.url), 'utf8');
  assert.match(campaignTools, /testID="campaign-tools-open-props-buildings"/);
  assert.match(campaignTools, /PROPS \/ BUILDINGS LIBRARY/);
  assert.match(campaignTools, /<ObstacleLibraryManager[\s\S]*?fullScreen/);
  assert.match(campaign, /label: 'Custom Props \/ Buildings'/);
  assert.match(campaign, /fallout-pnp-campaign-prop/);
});


test('Advanced token settings combine board artwork and 3D model editing without losing the fallback art', () => {
  const tokenPanel = readFileSync(new URL('../components/tactical/TokenPanel.tsx', import.meta.url), 'utf8');
  const artworkManager = readFileSync(new URL('../components/tactical/BoardArtworkManagerModal.tsx', import.meta.url), 'utf8');
  const modelManager = readFileSync(new URL('../components/tactical/ModelManagerModal.tsx', import.meta.url), 'utf8');
  const combatVisualizer = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
  assert.match(tokenPanel, /testID="token-settings-close"/);
  assert.match(tokenPanel, /accessibilityLabel=\{tr\('Close token settings'\)\}/);
  assert.match(tokenPanel, /onPress=\{props\.onClose\}/);
  assert.match(combatVisualizer, /<TokenPanel[\s\S]*?onClose=\{\(\) => setTab\(null\)\}/);
  assert.match(tokenPanel, /label=\{tr\('Advanced Visual Settings'\)\}/);
  assert.doesNotMatch(tokenPanel, /icon="sliders"/);
  assert.match(tokenPanel, /testID="board-advanced-manager-open"/);
  assert.doesNotMatch(tokenPanel, /<ModelManagerModal/);
  assert.match(artworkManager, /testID="board-model-upload"/);
  assert.match(artworkManager, /testID="board-model-remove"/);
  assert.match(modelManager, /modelDataUri: undefined,[\s\S]*modelFormat: undefined,[\s\S]*modelName: undefined/);
  assert.match(artworkManager, /testID="board-artwork-save"/);
  assert.match(artworkManager, /testID="board-model-reset"/);
  assert.match(artworkManager, /POSITION \(HEX UNITS\)/);
  assert.match(artworkManager, /STANDEE VISUAL SETTINGS/);
  assert.match(artworkManager, /board-standee-offset-\$\{axis\.toLowerCase\(\)\}/);
  assert.match(artworkManager, /ROTATION \(DEGREES\)/);
  const transformStart = artworkManager.indexOf('<Section title="MODEL TRANSFORM">');
  const transformEnd = artworkManager.indexOf('</Section>', transformStart);
  assert.ok(transformStart >= 0 && transformEnd > transformStart);
  const transform = artworkManager.slice(transformStart, transformEnd);
  assert.match(transform, /testID="board-model-scale"/);
  assert.match(transform, /testID=\{`board-model-offset-\$\{axis\.toLowerCase\(\)\}`\}/);
  assert.match(transform, /testID=\{`board-model-rotation-\$\{axis\.toLowerCase\(\)\}`\}/);
  assert.doesNotMatch(transform, /<Stepper/);
  assert.match(transform, /ModelTransformSlider/);
  assert.match(artworkManager, /modelDataUri: modelDraft\.modelDataUri/);
  assert.match(modelManager, /accessibilityRole="adjustable"/);
  assert.match(modelManager, /onPointerMove=\{handlePointerMove as never\}/);
  assert.match(modelManager, /gesture\.axis = 'vertical';/);
  assert.match(modelManager, /gesture\.axis === 'horizontal'\) updateFromPosition\(gesture\.startLocalX \+ dx\)/);
  assert.match(modelManager, /gesture\?\.axis === 'pending'/);
  assert.match(modelManager, /getBoundingClientRect\?\.\(\)\.left/);
  assert.match(modelManager, /locationX: locationX !== undefined && Number\.isFinite\(locationX\) \? locationX : undefined/);
  assert.match(modelManager, /&& gesture\.hasLocalStart/);
  assert.match(modelManager, /touchAction: 'pan-y'/);
  assert.match(combat, /boardAppearance: mergeCharacterBoardAppearance/);
  assert.match(combat, /applyCharacterBoardAppearance\(previewToken, character\)/);
  assert.match(combat, /boardAppearanceFromToken\(token\)/);
  assert.match(combat, /token=\{selectedToken\}/);
  assert.match(combat, /mergeBoardTokenPatch\(t, tokenPatch\)/);
  assert.match(board3D, /modelOffsetX/);
  assert.match(board3D, /modelRotationX/);
  assert.match(board3D, /token\.modelColor \? colorHex\(token\.modelColor\) : tint/);
  assert.match(board3D, /token\.baseColor \?\? '#111111'/);
  assert.match(board3D, /const addCharacterStandee = \(\) =>/);
  assert.match(board3D, /addTexture\(runtime, characterImage, generation,[\s\S]*?\}, true, board\.animateStandeeGifs === true\)/);
  assert.match(board3D, /: addCharacterStandee\(\)/);
  assert.match(board3D, /else \{\s*addCharacterStandee\(\);\s*\}/);
});

test('model and generated-artwork colors use one full RGB wheel instead of preset swatches', () => {
  const modelManager = readFileSync(new URL('../components/tactical/ModelManagerModal.tsx', import.meta.url), 'utf8');
  const artworkManager = readFileSync(new URL('../components/tactical/BoardArtworkManagerModal.tsx', import.meta.url), 'utf8');
  const colorPicker = readFileSync(new URL('../components/tactical/ModelColorPicker.tsx', import.meta.url), 'utf8');
  assert.match(modelManager, /testID="board-model-color"/);
  assert.match(modelManager, /testID="board-model-base-color"/);
  assert.match(artworkManager, /testID="board-artwork-model-color"/);
  assert.match(modelManager, /from '\.\/ModelColorPicker'/);
  assert.match(artworkManager, /from '\.\/ModelColorPicker'/);
  assert.doesNotMatch(modelManager, /palette=\{(MODEL|BASE)_COLOR_SWATCHES\}/);
  assert.doesNotMatch(artworkManager, /MODEL_COLOR_SWATCHES/);
  assert.match(colorPicker, /Array\.from\(\{ length: 180 \}/);
  assert.match(colorPicker, /id=\{`\$\{id\}-sv`\}/);
  assert.match(colorPicker, /id=\{`\$\{id\}-shade`\}/);
  assert.match(colorPicker, /onPointerDown=\{handlePointerDown as never\}/);
  assert.match(colorPicker, /onTouchMove=\{handleTouchMove\}/);
  assert.match(colorPicker, /onChange\(hsvToHex\(next\)\)/);
  assert.match(colorPicker, /testID=\{`\$\{testID\}-apply`\}/);
  assert.match(colorPicker, /onChange\(normalizeHex\(selected\)\)/);
});

test('facing indicators appear in both board views while standee artwork stays upright', () => {
  const board3D = readFileSync(new URL('../components/tactical/Board3DCanvas.tsx', import.meta.url), 'utf8');
  const board2D = readFileSync(new URL('../components/tactical/BoardCanvas.tsx', import.meta.url), 'utf8');
  const combat = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
  const modelManager = readFileSync(new URL('../components/tactical/ModelManagerModal.tsx', import.meta.url), 'utf8');
  assert.match(board3D, /function makePreviewFacingArrow/);
  assert.match(board3D, /function makeBaseFacingTriangle/);
  assert.match(board3D, /const facing = props\.facingPreview\?\.characterId === character\.id[\s\S]*?facingGroup\.rotation\.y = -facing/);
  assert.match(board3D, /facingGroup\.add\(base\)/);
  assert.match(board3D, /if \(props\.previewOnlyFacingIndicator && isVehicle\) \{\s*makePreviewFacingArrow\(\s*combatMotionGroup,[\s\S]*else if \(props\.previewOnlyFacingIndicator \|\| \(props\.showFacingIndicator && !isVehicle\)\) \{[\s\S]*makeBaseFacingTriangle\(/);
  assert.equal(board3D.includes('material.rotation = -token.facing * Math.PI / 180;'), false);
  assert.match(board2D, /props\.showFacingIndicator[\s\S]*rotate\(\$\{facing\}\)/);
  assert.match(board2D, /props\.showFacingIndicator && !veh/);
  const facingIndicatorStart = board2D.indexOf('{props.showFacingIndicator && !veh ?');
  const tokenArtworkStart = board2D.indexOf('{veh && uri ?');
  assert.ok(facingIndicatorStart >= 0 && facingIndicatorStart < tokenArtworkStart,
    'the 2D direction triangle should be drawn underneath token artwork');
  const facingIndicator = board2D.slice(facingIndicatorStart, tokenArtworkStart);
  assert.match(facingIndicator, /L -7 .*L 7 .* Z/);
  assert.match(facingIndicator, /\$\{-facingExtent - 16\}/);
  assert.match(facingIndicator, /\$\{-facingExtent \+ 2\}/);
  assert.equal(facingIndicator.includes('strokeLinecap'), false, 'the indicator should not have an arrow tail');
  assert.match(combat, /<Board3DCanvas[\s\S]*?showFacingIndicator[\s\S]*?<BoardCanvas[\s\S]*?showFacingIndicator/);
  assert.match(board3D, /if \(props\.previewOnlyFacingIndicator && isVehicle\) \{\s*makePreviewFacingArrow\(\s*combatMotionGroup,[\s\S]*?\{ y: 1\.45, z: -\(Math\.max\(token\.width, token\.length\) \* 0\.45\) \}/);
  assert.match(modelManager, /previewOnlyFacingIndicator/);
  const baseTriangle = board3D.slice(
    board3D.indexOf('function makeBaseFacingTriangle'),
    board3D.indexOf('function transformedModel'),
  );
  assert.match(baseTriangle, /function makeBaseFacingTriangle\(parent: THREE\.Group, indicatorColor: string,[\s\S]*?color: indicatorColor/);
  assert.match(baseTriangle, /const tipZ = -0\.445 \* scale/);
  assert.match(baseTriangle, /triangle\.position\.y = topY \+ 0\.002/);
  assert.doesNotMatch(baseTriangle, /shaft|ConeGeometry/);
  assert.match(board3D, /makeBaseFacingTriangle\(\s*facingGroup,\s*color\.primary,\s*miniatureBaseTopY/);
  assert.match(modelManager, /facing: 0,[\s\S]*elevation: 0/);
  assert.match(modelManager, /tokens: \[previewToken\]/);
  assert.match(modelManager, /previewOnlyFacingIndicator/);
});

test('3D aim line uses half-thickness dashes, starts at the base edge, and respects depth', () => {
  assert.match(board3D, /const dashLength = 0\.25/);
  assert.match(board3D, /const dashGap = 0\.18/);
  assert.match(board3D, /new THREE\.CylinderGeometry\(0\.0275, 0\.0275, 1, 8\)/);
  assert.match(board3D, /toneMapped: false/);
  assert.match(board3D, /polygonOffsetFactor: -1/);
  assert.match(board3D, /depthTest: true/);
  assert.match(board3D, /visualAimEdgePoints\(\s*\{\s*x: sourcePoint\.x, z: sourcePoint\.y\s*\},\s*\{\s*x: targetPoint\.x, z: targetPoint\.y\s*\},\s*sourceCharacter\?\.vehicle \? 0\.5 : 0\.445,\s*targetCharacter\?\.vehicle \? 0\.5 : 0\.445,/);
  assert.match(board3D, /visualAimHeight\(sourceBounds, null\)/);
  assert.match(board3D, /visualAimHeight\(targetBounds, props\.aimedBodyPart\)/);
  assert.match(board3D, /sightline\.setMatrixAt\(index, dashMatrix\)/);
  assert.doesNotMatch(board3D, /sightlineOutline/);
});

test('3D model lighting keeps clear directional contrast with a restrained fill', () => {
  const ambient = board3D.match(/new THREE\.AmbientLight\(0xffffff,\s*([\d.]+)\)/);
  const key = board3D.match(/new THREE\.DirectionalLight\(0xffffff,\s*([\d.]+)\)/);
  const fill = board3D.match(/const fill = new THREE\.DirectionalLight\(0xffffff,\s*([\d.]+)\)/);
  assert.ok(ambient && key && fill, 'the preview and board share the configured light rig');
  assert.ok(Number(ambient[1]) < Number(key[1]) * 0.4, 'ambient light stays low enough to preserve model shading');
  assert.ok(Number(fill[1]) < Number(key[1]) * 0.3, 'the fill light does not wash out sculpted details');
});

test('3D picking favors the nearest actual model while initiative can select overlapping combatants', () => {
  assert.match(board2D, /const selected = overlapping\.find\(item => item\.characterId === propsRef\.current\.selectedId\)/);
  assert.match(board3D, /const nearestHit = resolvedHits\[0\] \?\? null/);
  assert.doesNotMatch(board3D, /const selectedHit = resolvedHits\.find/);
  assert.match(combat, /onPress=\{\(\) => \{[\s\S]*?initiativeSuppressClickUntilRef\.current[\s\S]*?selectInitiativeCombatant\(characterId\)/);
});

test('3D combatants select from visible art, model, base, or exactly their occupied ground hex', () => {
  assert.match(board3D, /const tokenBoardHit = \{ kind: 'token', id: character\.id \}/);
  assert.match(board3D, /base\.userData\.boardHit = tokenBoardHit/);
  assert.match(board3D, /baseLip\.userData\.boardHit = tokenBoardHit/);
  assert.match(board3D, /figureGroup\.userData\.boardHit = tokenBoardHit/);
  assert.match(board3D, /modelGroup\.userData\.boardHit = tokenBoardHit/);
  assert.match(board3D, /const groundCell = pointCell\(groundPoint\.x, groundPoint\.z, board\.grid, CELL\)/);
  assert.match(board3D, /footprint\(token, board\.grid\)\.some\(cell => cell\.q === groundCell\.q && cell\.r === groundCell\.r\)/);
  assert.match(board3D, /groundTokens\.find\(token => token\.characterId === selectedId\) \?\? groundTokens\[0\]/);
  assert.doesNotMatch(board3D, /new THREE\.PlaneGeometry\(Math\.max\(0\.9, token\.width\), Math\.max\(0\.9, token\.length\)\)/);
});

test('3D obstacle picking uses the raised surface hit and aligned hex volumes', () => {
  assert.match(board3D, /point: intersection\.point/);
  assert.match(board3D, /resolveBoardPickCell\(/);
  assert.match(board3D, /function addObstacleHitArea\(/);
  assert.match(board3D, /addObstacleHitArea\(runtime\.content, obstacleOccupiedCells\(obstacle, board\.grid\), board\.grid, obstacle\.id\)/);
  assert.match(board3D, /obstacleHitCoversGroundCell/);
  assert.match(board3D, /nearestHit\?\.hit\.kind === 'obstacle' && !obstacleHitCoversGroundCell/);
  assert.doesNotMatch(board3D, /new THREE\.PlaneGeometry\(obstacle\.width, obstacle\.length\)/);
  assert.doesNotMatch(board3D, /volume\.rotation\.y\s*=/);
  assert.match(combat, /testID="combat-visualizer-confirm-placement"/);
  assert.match(combat, /testID="gm-token-move-start"/);
});

test('placement toolbar keeps Cancel directly to the right of Confirm', () => {
  const toolbarStart = combat.indexOf('testID="combat-visualizer-placement-toolbar"');
  const confirmStart = combat.indexOf('testID="combat-visualizer-confirm-placement"', toolbarStart);
  const cancelStart = combat.indexOf('testID="combat-visualizer-cancel-placement"', toolbarStart);
  const buttonGroupStart = combat.lastIndexOf("<View style={{ flexDirection: 'row', gap: 8 }}>", confirmStart);
  const buttonGroupEnd = combat.indexOf('</View>', cancelStart);
  const buttonGroup = combat.slice(buttonGroupStart, buttonGroupEnd);

  assert.ok(toolbarStart >= 0 && confirmStart > toolbarStart && cancelStart > confirmStart);
  assert.ok(buttonGroupStart > toolbarStart && buttonGroupEnd > cancelStart);
  assert.match(buttonGroup, /Confirm placement[\s\S]*Cancel placement/);
});

test('2D and 3D boards still route drags to placement while taps select grid cells', () => {
  assert.match(board2D, /p\.onTap\(toCell\(g\.sx, g\.sy\), g\.hit, \{/);
  assert.match(board2D, /p\.onDrop\(g\.hit\.id, toCell\(g\.sx \+ gs\.dx, g\.sy \+ gs\.dy\)\)/);
  assert.match(board3D, /propsRef\.current\.onTap\(cell, hit, point\)/);
  assert.match(board3D, /propsRef\.current\.onDrop\(state\.hit\.id, cell\)/);
});

test('GM token controls hug their buttons above the lower combat HUD', () => {
  assert.match(combat, /!!selectedId && !gm && !gmTokenMoveId && !movementMode/);
  assert.match(combat, /if \(gmTokenMoveId\) \{\s*moveSelectedGmToken\(cell\);\s*return;/);
  assert.match(combat, /const gmActionToken = gm && !pendingPlacement/);
  assert.match(combat, /testID="gm-token-actions"/);
  const tokenActionsStart = combat.indexOf('testID="gm-token-actions"');
  const tokenActionsEnd = combat.indexOf('{showTargetPrompt ?', tokenActionsStart);
  const tokenActions = combat.slice(tokenActionsStart, tokenActionsEnd);
  assert.ok(tokenActionsStart >= 0 && tokenActionsEnd > tokenActionsStart);
  assert.match(tokenActions, /position: 'absolute'/);
  assert.match(tokenActions, /bottom: '100%'/);
  assert.match(tokenActions, /alignSelf: 'center'/);
  assert.match(tokenActions, /maxWidth: winW - sideL - sideR - 16/);
  assert.match(tokenActions, /zIndex: 45/);
  assert.doesNotMatch(tokenActions, /Removing a token only clears|nameOf\(gmActionToken\.characterId\)|width: mobileLandscape/);
  const hudWrapperStart = combat.lastIndexOf('pointerEvents="box-none"', tokenActionsStart);
  const dockStart = combat.indexOf('<CombatHudDock', tokenActionsEnd);
  assert.ok(hudWrapperStart >= 0 && dockStart > tokenActionsEnd);
  assert.match(combat.slice(hudWrapperStart, tokenActionsStart), /: \{ position: 'relative' \}/);
  assert.match(combat, /onPress=\{beginGmTokenMove\}/);
  assert.match(combat, /onPress=\{removeGmTokenFromBoard\}/);
  assert.match(combat, /testID="gm-token-move-panel"/);
  assert.match(combat, /const cameraControlsEnabled = !gmTokenMoveId && !movementMode;/);
  assert.doesNotMatch(combat, /const cameraControlsEnabled =[^;]*targetingStep/);
  assert.doesNotMatch(combat, /cameraControlsEnabled =[^;]*tab !== 'place'|cameraControlsEnabled =[^;]*tab !== 'spawn'/);
  assert.match(combat, /tokens: current\.tokens\.filter\(token => token\.characterId !== characterId\)/);
  assert.match(combat, /Click a grid cell to move \{0\}, or cancel\./);
});

test('camera gestures remain available during placement', () => {
  assert.match(combat, /Tap\/click a hex or drag the token\. Drag the map to pan\/orbit; pinch\/wheel to zoom\./);
  assert.match(combat, /const cameraControlsEnabled = !gmTokenMoveId && !movementMode;/);
  assert.match(combat, /cameraControlsEnabled=\{cameraControlsEnabled\} dragEnabled=\{tokenDragEnabled\}/);
  assert.match(board2D, /propsRef\.current\.dragTokenId == null \|\| propsRef\.current\.dragTokenId === g\.hit\.id/);
  assert.match(board3D, /propsRef\.current\.dragTokenId == null \|\| propsRef\.current\.dragTokenId === state\.hit\.id/);
});

test('tool panels anchor over the lower HUD and stay below the right-side toolbar', () => {
  const viewportStart = combat.indexOf('testID="combat-visualizer-map-viewport"');
  const overlayStart = combat.indexOf('testID="combat-visualizer-tool-overlay"');
  const panelStart = combat.indexOf('testID="combat-visualizer-tool-panel"');
  const nextMapSibling = combat.indexOf('{!calc && pendingPlacement ?', panelStart);

  assert.ok(viewportStart >= 0 && overlayStart > viewportStart && panelStart > overlayStart);
  assert.ok(nextMapSibling > panelStart);
  assert.match(combat, /const toolPanelTop = landscapeHeaderControlsAtRight[\s\S]*?mapViewportTop \+ 16 \+ rightToolbarHeight/);
  assert.match(combat, /onLayout=\{event => setRightToolbarHeight\(Math\.ceil\(event\.nativeEvent\.layout\.height\)\)\}/);
  assert.match(combat.slice(overlayStart - 100, overlayStart + 500), /pointerEvents="box-none"/);
  assert.match(combat.slice(overlayStart - 100, overlayStart + 500), /position: 'absolute'/);
  assert.match(combat.slice(panelStart - 100, panelStart + 600), /maxHeight: isLargeCatalogToolPanel \? largeCatalogToolPanelMaxHeight : '100%'/);
  assert.match(combat, /const isLargeCatalogToolPanel = tab === 'spawn' \|\| tab === 'blast'/);
  assert.match(combat, /const largeCatalogToolPanelMaxHeight = Math\.min\([\s\S]*?Math\.round\(toolPanelAvailableHeight \* 0\.5\)/);
  assert.match(combat.slice(overlayStart, panelStart), /top: toolPanelTop/);
  assert.match(combat.slice(overlayStart, panelStart), /bottom: toolPanelBottom/);
  assert.match(combat.slice(overlayStart, panelStart), /alignItems: 'center'/);
  assert.match(combat.slice(overlayStart, panelStart), /justifyContent: 'flex-end'/);
  assert.match(combat, /rightOffset=\{toolPanelRight\}/);
  assert.match(combat, /bottomOffset=\{toolPanelBottom\}/);
  assert.match(combat, /style=\{\{ flex: 1, position: 'relative' \}\}/);
  assert.doesNotMatch(combat, /Drag to pan or orbit using the selected mode\. Pinch or use the zoom buttons to zoom\./);
  assert.match(board3D, /accessibilityHint=\{tr\('Drag to pan or orbit using the selected mode/);
});
