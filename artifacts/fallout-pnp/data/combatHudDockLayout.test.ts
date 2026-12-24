import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { calculateCombatHudSizing } from '../components/tactical/combatHudSizing.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const dock = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');
const modal = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');
const settingsPanel = readFileSync(resolve(testDirectory, '../components/tactical/SettingsPanel.tsx'), 'utf8');
const campaignOptions = readFileSync(resolve(testDirectory, '../components/CampaignOptionsModal.tsx'), 'utf8');
const boardCanvas = readFileSync(resolve(testDirectory, '../components/tactical/BoardCanvas.tsx'), 'utf8');
const multiplayerVisualizer = readFileSync(resolve(testDirectory, '../components/MultiplayerCombatVisualizer.tsx'), 'utf8');
const screen = readFileSync(resolve(testDirectory, '../app/(tabs)/index.tsx'), 'utf8');
const floatingCalculator = readFileSync(resolve(testDirectory, '../components/tactical/FloatingCalculatorWindow.tsx'), 'utf8');

test('closing the floating calculator keeps the combat visualizer open', () => {
  const floatingWindowStart = modal.indexOf('<FloatingCalculatorWindow');
  const floatingWindowEnd = modal.indexOf('</FloatingCalculatorWindow>', floatingWindowStart);
  const floatingWindowCall = modal.slice(floatingWindowStart, floatingWindowEnd);

  assert.ok(floatingWindowStart >= 0 && floatingWindowEnd > floatingWindowStart);
  assert.match(floatingWindowCall, /onClose=\{\(\) => setFloatCalc\(false\)\}/);
  assert.doesNotMatch(floatingWindowCall, /closeBoard|p\.onClose/);
  assert.match(floatingCalculator, /barButton\('x', 'Close floating calculator', onClose,/);
  assert.match(modal, /testID="combat-visualizer-return-to-calculator"[\s\S]*?onPress=\{closeBoard\}/);
});

test('only the visualizer aim popup omits the attacker combatant card', () => {
  const combatantCardsStart = screen.indexOf('{/* ─── Combatants ─── */}');
  const combatantCardsEnd = screen.indexOf('{/* Special Unarmed Attack selector', combatantCardsStart);
  const combatantCards = screen.slice(combatantCardsStart, combatantCardsEnd);
  const mainPanel = screen.indexOf('const combatPanel = renderCombatPanel();');
  const aimPanel = screen.indexOf('const aimPopupCombatPanel = renderCombatPanel(true);');

  assert.ok(combatantCardsStart >= 0 && combatantCardsEnd > combatantCardsStart);
  assert.match(combatantCards, /\{!aimPopup && <TouchableOpacity testID="combat-attacker-card"/);
  assert.match(combatantCards, /\{!aimPopup && <Feather name=\{stackCombatantCards/);
  assert.match(combatantCards, /<TouchableOpacity\s+testID="combat-defender-card"/);
  assert.ok(mainPanel >= 0 && aimPanel > mainPanel);
  assert.match(screen, /aimPopupCombatPanel=\{aimPopupCombatPanel\}/);
  assert.match(modal, /popup === 'attack' && p\.aimingSpendsAP && !p\.apSpent[\s\S]*?p\.aimPopupCombatPanel \?\? p\.combatPanel/);
});

test('only the visualizer AIM popup hides the calculator header and round tracker', () => {
  const panelStart = screen.indexOf('const renderCombatPanel = (aimPopup = false)');
  const panelEnd = screen.indexOf('const combatPanel = renderCombatPanel();', panelStart);
  const panel = screen.slice(panelStart, panelEnd);

  assert.ok(panelStart >= 0 && panelEnd > panelStart);
  assert.match(panel, /\{!aimPopup && \([\s\S]*?<TacticalHeaderContainer[\s\S]*?COMBAT CALCULATOR[\s\S]*?testID="initiative-round-tracker-toggle"[\s\S]*?<\/TacticalHeaderContainer>\s*\)\}/);
  assert.match(screen, /const combatPanel = renderCombatPanel\(\);[\s\S]*?const aimPopupCombatPanel = renderCombatPanel\(true\);/);
});

test('the AIM popup omits initiative tracker content without changing the base calculator', () => {
  const panelStart = screen.indexOf('const renderCombatPanel = (aimPopup = false)');
  const panelEnd = screen.indexOf('const combatPanel = renderCombatPanel();', panelStart);
  const panel = screen.slice(panelStart, panelEnd);
  const trackerContent = panel.indexOf('{!aimPopup && showRoundTracker && (');
  const setupContent = panel.indexOf('{!aimPopup && showInitSetup && !combatActive && (');

  assert.ok(panelStart >= 0 && panelEnd > panelStart);
  assert.ok(trackerContent >= 0 && setupContent > trackerContent);
  assert.match(panel.slice(trackerContent, setupContent), /initiativeTrackerContent = \(/);
  assert.match(panel.slice(setupContent), /<InitiativeSetupPanel/);
  assert.match(screen, /const combatPanel = renderCombatPanel\(\);[\s\S]*?const aimPopupCombatPanel = renderCombatPanel\(true\);/);
});

test('the AIM defender card opens its picker inside the visualizer popup', () => {
  assert.match(screen, /aimPopup \? setShowAimPopupDefenderPicker\(true\) : setShowDefenderPicker\(true\)/);
  assert.match(screen, /const aimPopupDefenderPicker = showAimPopupDefenderPicker \? \([\s\S]*?inline[\s\S]*?title="SELECT DEFENDER"/);
  assert.match(screen, /aimPopupOverlay=\{aimPopupDefenderPicker\}/);
  assert.match(screen, /onCloseAimPopupOverlay=\{\(\) => setShowAimPopupDefenderPicker\(false\)\}/);
  assert.match(screen, /testID="combat-visualizer-aim-defender-picker"/);
  assert.match(modal, /popup === 'attack'[\s\S]*?p\.aimPopupOverlay/);
});

test('selected mobile HUD splits the compact combat-log readout from the portrait and status controls', () => {
  const unselectedLog = dock.indexOf('showLogButton && !hasSelectedCharacter');
  const portraitPanel = dock.indexOf('testID="combat-hud-selected-character-panel"');
  const characterStatus = dock.indexOf('testID="combat-hud-character-status"');
  const vehicleStatus = dock.indexOf('testID="combat-hud-vehicle-status"');
  const centerControls = dock.indexOf('testID="combat-hud-center-controls"');
  const miniatureStart = dock.indexOf(') : miniature ? (');
  const miniatureEnd = dock.indexOf(') : (', miniatureStart + 1);
  const miniatureBranch = dock.slice(miniatureStart, miniatureEnd);

  assert.ok(unselectedLog >= 0 && unselectedLog < portraitPanel);
  assert.ok(portraitPanel < characterStatus && characterStatus < vehicleStatus && vehicleStatus < centerControls);
  assert.ok(miniatureStart >= 0 && miniatureEnd > miniatureStart);
  assert.match(dock, /horizontalLayout \? 'row' : 'column'/);
  assert.match(dock, /horizontalLayout && showLogButton[\s\S]*?miniature[\s\S]*?buttonWidth=\{horizontalLogSize\}/);
  assert.match(dock, /showLogButton && hasSelectedCharacter && !horizontalLayout/);
  assert.match(dock, /testID="combat-hud-log-readout"/);
  assert.match(miniatureBranch, /ScrollView/);
  assert.match(miniatureBranch, /logEntries\.map/);
  assert.match(miniatureBranch, /showsVerticalScrollIndicator/);
  assert.match(miniatureBranch, /onContentSizeChange/);
  assert.doesNotMatch(miniatureBranch, /message-square|maximize-2|COMBAT LOG|borderLeft|backgroundColor/);
  assert.doesNotMatch(miniatureBranch, /numberOfLines/);
  assert.match(dock, /height: iconOnly \? 40/);
  assert.match(dock, /alignSelf: miniature \? 'stretch'/);
  assert.match(dock, /alignItems: horizontalLayout \? 'stretch' : 'center'/);
  assert.match(dock, /minHeight: compactLabel \? 21/);
  assert.match(dock, /\{tr\('LOG'\)\}/);
  assert.match(dock, /Feather name="book-open" size=\{desktop \? 14 : compact \? 10 : 12\}/);
  assert.match(dock, /testID="combat-hud-character-utility-buttons"[\s\S]*?justifyContent: 'flex-end'/);
  assert.match(dock, /horizontalCharacterPanelWidth = portraitCompact[\s\S]*?horizontalLogSize = horizontalLayout/);
  assert.match(dock, /size=\{portraitDisplayHeight\}/);
  assert.match(dock, /portraitSlotHeight,[\s\S]*?portraitWidth \* 1\.25/);
  assert.match(dock, /testID="combat-hud-selected-character-name"[\s\S]*?testID="combat-hud-token-settings"/);
  assert.match(dock, /horizontalLayout\s*\?\s*portraitCompact[\s\S]*?Math\.min\(124, Math\.max\(62, Math\.round\(horizontalLayoutWidth \* 0\.16\)\)\)/);
  assert.match(modal, /const portraitCompactHud = mobileHeaderLayout && !mobileLandscape[\s\S]*?const horizontalHudLayout = horizontalLayout \|\| \(floatingHud && !!selectedId\) \|\| portraitCompactHud/);
  assert.match(modal, /portraitCompact=\{portraitCompactHud\}/);
  assert.doesNotMatch(dock, /movementStyle|combat-hud-movement-style|GRID SNAP|FREE MOVEMENT/);
  assert.ok(settingsPanel.indexOf('<MovementModeToggle') < settingsPanel.indexOf('<Section title="TERRAIN IMAGE">'));
  assert.match(settingsPanel, /testID="combat-map-movement-mode"/);
  assert.match(campaignOptions, /testID="campaign-gameplay-movement-mode"[\s\S]*?app\.updateTacticalBoard[\s\S]*?withTacticalBoardMovementMode/);
  assert.match(modal, /compact=\{narrow\}/);
  assert.match(modal, /desktop=\{desktopHud\}/);
  assert.match(modal, /landscape=\{floatingHud \|\| desktopHud\}/);
  assert.match(modal, /horizontalLayout=\{horizontalHudLayout\}/);
  assert.match(modal, /horizontalLayoutWidth=\{floatingHud \? floatingHudWidth : desktopHud \? Math\.min\(DESKTOP_HUD_WIDTH, landscapeContentWidth - 16\) : landscapeContentWidth\}/);
  assert.match(modal, /bottom: floatingHudBottom,[\s\S]*?width: floatingHudWidth,[\s\S]*?left: floatingHudLeft/);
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

test('desktop browser combat UI enlarges the HUD, initiative cards, and 2D token labels', () => {
  assert.match(modal, /const desktopWeb = Platform\.OS === 'web' && horizontalLayout && winW >= 900/);
  assert.match(modal, /minHeight: mobileLandscape \? 40 : desktopWeb \? 110 : 88/);
  assert.match(modal, /desktopWeb \? 136 : narrow \? 82 : 94/);
  assert.match(modal, /desktop=\{desktopHud\}/);
  assert.match(modal, /desktopLabels=\{desktopWeb\}/);
  assert.match(dock, /fontSize: desktop \? 10 : compact \? 6 : 8/);
  assert.match(boardCanvas, /testID=\{`tactical-board-token-label-background-\$\{t\.characterId\}`\}/);
  assert.match(boardCanvas, /fontSize=\{props\.desktopLabels \? desktopLabelFontSize : 10 \/ view\.z\}/);
  assert.match(multiplayerVisualizer, /const desktopLabels = Platform\.OS === 'web' && windowWidth > windowHeight && windowWidth >= 900/);
});

test('weapon, reload, and fire-mode controls use the measured center width', () => {
  assert.match(modal, /Math\.max\(0, landscapeContentWidth - 16\)/);
  assert.match(modal, /Math\.min\([\s\S]*?mobileLandscape \? landscapeDockWidth : desktopHud \? DESKTOP_HUD_WIDTH : 440,[\s\S]*?Math\.max\(0, landscapeContentWidth - 16\)/);
  assert.match(dock, /Math\.min\(136, Math\.max\(72, Math\.round\(Math\.min\(viewportWidth, horizontalLayout \? horizontalLayoutWidth : viewportWidth\) \* 0\.21\)\)\)/);
  assert.match(dock, /\{!horizontalLayout \? <View style=\{\{ gap: 3 \}\}>/);
  assert.match(dock, /justifyContent: horizontalLayout \? 'flex-start' : 'center'/);
  assert.equal((dock.match(/justifyContent: horizontalLayout \? 'center' : 'flex-start'/g) ?? []).length, 2);
  assert.match(dock, /testID="combat-hud-reload-controls"/);
  assert.match(dock, /setMeasuredCenterControlsWidth\(current => Math\.abs\(current - width\) < 1 \? current : width\)/);
  assert.match(dock, /availableWidth: centerControlsWidth/);
  assert.match(dock, /stackSelectedControls/);
  assert.match(dock, /testID="combat-hud-fire-modes"[\s\S]*?flexWrap: 'wrap'/);
  assert.match(dock, /width: controlSizing\.modeButtonWidth/);
  assert.match(dock, /maxWidth: controlSizing\.modeButtonWidth/);
  assert.match(dock, /minHeight: desktop \? 42 : horizontalLayout \? \(compact \? 30 : 34\)/);
  assert.match(dock, /width: weaponButtonWidth/);
  assert.match(dock, /overflow: 'hidden'/);
  assert.match(dock, /paddingVertical: horizontalLayout \? \(compact \? 5 : 6\) : 18/);
  assert.match(dock, /paddingVertical: desktop \? 7 : horizontalLayout \? \(compact \? 3 : 4\) : 7\.5/);
  assert.match(dock, /desktop \? 84 : horizontalLayout \? \(compact \? 68 : 72\) : undefined/);
  assert.match(dock, /testID="combat-hud-center-controls"[\s\S]*?testID="combat-hud-action-controls"/);
  assert.match(dock, /testID="combat-hud-weapon-name"[\s\S]*?numberOfLines=\{2\}[\s\S]*?ellipsizeMode="tail"/);
  assert.match(dock, /testID="combat-hud-weapon-ammo-summary"[\s\S]*?numberOfLines=\{1\}[\s\S]*?ellipsizeMode="tail"/);
  assert.match(dock, /const ammoSummary = magazineSize > 0 \? `\$\{currentAmmo\}\/\$\{magazineSize\}` : '—'/);
  assert.doesNotMatch(dock, /const costSummary = slot\.modes/);
  assert.match(dock, /testID="combat-hud-reload-label"[\s\S]*?numberOfLines=\{1\}[\s\S]*?ellipsizeMode="tail"/);
  assert.match(dock, /testID=\{`combat-hud-fire-mode-label-\$\{mode\.key\.toLowerCase\(\)\}`\}[\s\S]*?numberOfLines=\{1\}[\s\S]*?ellipsizeMode="tail"/);
  assert.match(dock, /testID=\{`combat-hud-fire-mode-ap-\$\{mode\.key\.toLowerCase\(\)\}`\}[\s\S]*?numberOfLines=\{1\}[\s\S]*?ellipsizeMode="tail"/);
});

test('weapon and mode buttons stay within their measured width across all HUD variants', () => {
  const widths = [0, 24, 48, 72, 84, 110, 160, 240, 360];
  const weaponCounts = [0, 1, 2, 3, 4, 8];
  const modeCounts = [0, 1, 2, 3];
  for (const availableWidth of widths) {
    for (const weaponCount of weaponCounts) {
      for (const modeCount of modeCounts) {
        for (const hasReload of [false, true]) {
          for (const compact of [false, true]) {
            for (const horizontalLayout of [false, true]) {
              const sizing = calculateCombatHudSizing({
                availableWidth,
                weaponCount,
                modeCount,
                hasReload,
                compact,
                horizontalLayout,
              });
              assert.ok(sizing.weaponButtonWidth <= availableWidth);
              assert.ok(sizing.selectedWeaponButtonWidth <= availableWidth);
              assert.ok(sizing.reloadButtonWidth <= availableWidth);
              assert.ok(sizing.modeButtonWidth <= availableWidth);
              if (sizing.stackSelectedControls) {
                assert.equal(sizing.selectedWeaponButtonWidth, availableWidth);
                assert.equal(sizing.reloadButtonWidth, availableWidth);
              } else {
                const selectedRowWidth = sizing.selectedWeaponButtonWidth
                  + (hasReload && weaponCount > 0 ? sizing.reloadButtonWidth + sizing.weaponGap : 0);
                assert.ok(selectedRowWidth <= availableWidth + 0.01);
              }
            }
          }
        }
      }
    }
  }
});

test('vehicle HUD stacks only crew, drive, and end-turn beside vertical performance stats', () => {
  const vehicleControlsStart = dock.indexOf('testID="combat-hud-vehicle-controls"');
  const vehicleControlsEnd = dock.indexOf('testID="combat-hud-center-controls"', vehicleControlsStart);
  const vehicleControls = dock.slice(vehicleControlsStart, vehicleControlsEnd);
  assert.ok(vehicleControlsStart >= 0 && vehicleControlsEnd > vehicleControlsStart);
  assert.match(vehicleControls, /testID="combat-hud-vehicle-crew"[\s\S]*?testID="combat-hud-drive"[\s\S]*?testID="combat-hud-end-turn"/);
  assert.doesNotMatch(vehicleControls, /combat-hud-target|combat-hud-attack|combat-hud-open-actions/);
  assert.match(vehicleControls, /testID="combat-hud-vehicle-stats"/);
  assert.match(dock, /vehicleStatRows = \[[\s\S]*?CURRENT SPEED[\s\S]*?TOP SPEED[\s\S]*?ACCELERATION[\s\S]*?BRAKING[\s\S]*?TURN RADIUS/);
  assert.match(modal, /vehicleStats=\{hudVehicleStats\}/);
  assert.match(dock, /\{!isVehicle && !isCombatDevice \? \([\s\S]*?testID="combat-hud-action-controls"/);
});

test('selected characters get capped weapon controls before choosing a defender', () => {
  assert.match(modal, /const hudCombatControls = hudCharacter && hudCharacter\.id !== p\.attackerId[\s\S]*?getCombatHudControlsForCharacter/);
  assert.match(modal, /weaponSlots=\{hudCharacter\?\.id === p\.attackerId \? p\.combatHudWeapons : hudCombatControls\?\.weaponSlots/);
  assert.match(modal, /onSelectWeapon=\{weaponId => p\.onAttackWeaponSelect\(weaponId, hudCharacter\?\.id\)\}/);

  assert.match(dock, /testID="combat-hud-center-controls"[\s\S]*?onLayout=\{event =>[\s\S]*?setMeasuredCenterControlsWidth/);
  assert.match(dock, /width: weaponButtonWidth/);
  const manyWeapons = calculateCombatHudSizing({
    availableWidth: 320,
    weaponCount: 8,
    modeCount: 3,
    hasReload: true,
    compact: true,
    horizontalLayout: true,
  });
  assert.ok(manyWeapons.weaponButtonWidth <= 72);
  assert.match(dock, /const selectedWeaponSlot = weaponSlots\.find\(slot => slot\.id === selectedWeaponId\)/);
  assert.match(dock, /canToggleThisHeldWeapon[\s\S]*?!slot\.isMounted/);
  assert.match(dock, /onPress=\{\(\) => onReloadSelectedWeapon\(slot\.id\)\}/);
  assert.doesNotMatch(dock, /combat-hud-change-ammo|CHANGE AMMO|AMMO ·/);
  assert.match(dock, /testID="combat-hud-weapon-name"[\s\S]*?\{slot\.name\}/);

  const previewSelectStart = screen.indexOf('const selectCombatHudWeapon = useCallback');
  const previewSelectEnd = screen.indexOf('\n  }, [attacker?.id, selectAttackWeapon, resetAttackState]);', previewSelectStart);
  const previewSelect = screen.slice(previewSelectStart, previewSelectEnd);
  assert.ok(previewSelectStart >= 0 && previewSelectEnd > previewSelectStart);
  assert.match(previewSelect, /setPreviewAttackWeaponIds/);
  assert.doesNotMatch(previewSelect, /setAttackerId/);
  assert.match(screen, /onAttackerChange=\{id => \{[\s\S]*?setAttackWeaponId\(previewAttackWeaponIds\[id\] \?\? null\)/);
  assert.match(screen, /const getCombatHudControlsForCharacter = \(characterId: string\)/);
  assert.equal((screen.match(/hand: mount\.name\.trim\(\) \|\| tr\('Mount \{0\}', index \+ 1\)/g) ?? []).length, 2);
  assert.match(screen, /resolveMountedVehicleWeaponChoices\([\s\S]*?gunnerVehicle\.vehicleCrew\?\.gunnerWeaponSlotIds/);
  assert.match(screen, /weaponAmmoOwnerForCharacter\(hudActor, w\)/);
  assert.match(dock, /\{slot\.hand\.toUpperCase\(\)\}[\s\S]*?testID="combat-hud-weapon-name"[\s\S]*?\{slot\.name\}/);
});

test('mounted gunner ammo and AP actions use the correct owners', () => {
  assert.match(screen, /const weaponAmmoOwner = selectedMountedWeapon \? mountedWeaponVehicle : attacker/);
  assert.match(screen, /const weaponAmmoOwnerFor = \(candidate: Weapon\) =>[\s\S]*?vehicleWeapons\.some\(mounted => mounted\.id === candidate\.id\) \? mountedWeaponVehicle : attacker/);
  assert.match(screen, /reserveAmmo: ammo \? getInventoryItemQuantity\(owner\?\.inventoryItems, 'ammo', ammo\.id\) : 0/);

  const reloadStart = screen.indexOf('const handleReloadWeapon = useCallback');
  const reloadEnd = screen.indexOf('// Using a chem costs', reloadStart);
  const reload = screen.slice(reloadStart, reloadEnd);
  assert.ok(reloadStart >= 0 && reloadEnd > reloadStart);
  assert.match(reload, /const actionActor = hudActor \?\? attackActor \?\? attacker/);
  assert.match(reload, /weaponAmmoOwnerForCharacter\(hudActor, w\)/);
  assert.match(reload, /spendAP\(actionActor\.id, cost\)/);
  assert.match(reload, /reloadWeapon\(ammoOwner\.id, w\.id\)/);

  const ammoPickerStart = screen.indexOf('const ammoPickerWeapon = weapon');
  const ammoPickerEnd = screen.indexOf('const ammoPickerCompatibleTypes', ammoPickerStart);
  const ammoPicker = screen.slice(ammoPickerStart, ammoPickerEnd);
  assert.ok(ammoPickerStart >= 0 && ammoPickerEnd > ammoPickerStart);
  assert.match(ammoPicker, /weaponAmmoOwnerFor\(ammoPickerWeapon\)/);
  assert.match(ammoPicker, /ammoPickerOwner\.weaponAmmoStates/);

  const ammoChangeStart = screen.indexOf('const handleSetAmmo = useCallback');
  const ammoChangeEnd = screen.indexOf('// Equip into a specific hand', ammoChangeStart);
  const ammoChange = screen.slice(ammoChangeStart, ammoChangeEnd);
  assert.ok(ammoChangeStart >= 0 && ammoChangeEnd > ammoChangeStart);
  assert.match(ammoChange, /weaponAmmoOwnerFor\(selectedWeapon\)/);
  assert.match(ammoChange, /const apActor = attackActor \?\? attacker/);
  assert.match(ammoChange, /spendAP\(apActor\.id, effectiveAmmoChangeCost\)/);
  assert.match(ammoChange, /setAmmoType\(ammoOwner\.id, selectedWeapon\.id, newAmmoId\)/);
});
