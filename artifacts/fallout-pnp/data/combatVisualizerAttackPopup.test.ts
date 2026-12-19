import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const mainScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const visualizer = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
const dock = readFileSync(new URL('../components/tactical/CombatHudDock.tsx', import.meta.url), 'utf8');
const aimedTargetDiagram = readFileSync(new URL('../components/AimedTargetDiagram.tsx', import.meta.url), 'utf8');

test('visualizer attack popup shows the to-hit modifiers and resolved hit or miss', () => {
  assert.match(mainScreen, /testID="combat-visualizer-to-hit-breakdown"/);
  for (const modifier of [
    'Base skill',
    'ammoAccuracyModifier.adjustmentText',
    'rangeMod',
    'effectiveLightPenalty',
    'defenderAC',
    'vehicleMotionPenalty',
    'crewAttackPenalty',
    'coverPenalty',
    'weaponBonus',
    'modBonuses.toHit',
    'conditionPenalty',
    'positionBonus',
    'targetedPenalty',
    'perkBonuses.toHit',
    'traitEffects.toHitBonus',
    'strReqPenalty',
    'burstPenalties',
  ]) {
    assert.ok(mainScreen.includes(modifier), `attack breakdown should include ${modifier}`);
  }
  assert.match(mainScreen, /testID="combat-visualizer-attack-outcome"/);
  assert.match(mainScreen, /shot\.isCritFail \? 'CRITICAL FAILURE' : shot\.hit \?/);
  assert.match(mainScreen, /Roll \$\{String\(shot\.roll\)\.padStart\(2, '0'\)\} vs \$\{shot\.chanceToHit\}%/);
});

test('a confirmed hit opens the shared damage calculation in the visualizer popup', () => {
  assert.match(mainScreen, /damageReady=\{attackResolved && shotResults\.some\(shot => shot\.hit\)/);
  assert.match(mainScreen, /damagePopup=\{damageCalculationPanel\}/);
  assert.match(mainScreen, /testID="combat-visualizer-damage-panel"/);
  assert.match(mainScreen, /testID="combat-visualizer-roll-damage"/);
  assert.match(visualizer, /damageReady && \(/);
  assert.match(visualizer, /onPress=\{\(\) => setPopup\('damage'\)\}/);
  assert.match(visualizer, /popup === 'attack' \? \(p\.aimingSpendsAP && !p\.apSpent && !p\.attackResolved \? 'AIM' : 'ATTACK'\) : 'ROLL FOR DAMAGE'/);
  assert.match(visualizer, /\) : p\.damagePopup/);
});

test('visualizer attack rolls keep the attack popup open for both misses and hits', () => {
  assert.match(mainScreen, /const rollDiceFromVisualizer = useCallback\(\(\) => \{\s*rollDice\(\);\s*setVisualizerAttackRollRequest\(request => request \+ 1\);/);
  assert.match(mainScreen, /const rollStreamlinedFromVisualizer = useCallback\(\(\) => \{\s*rollStreamlined\(\);\s*setVisualizerAttackRollRequest\(request => request \+ 1\);/);
  assert.match(mainScreen, /attackRollPopupRequest=\{visualizerAttackRollRequest\}/);
  assert.match(mainScreen, /const visualizerAttackRollPopup = renderAttackRollPopup\(rollDiceFromVisualizer\)/);
  assert.match(mainScreen, /const visualizerStreamlinedBurstPopup = renderStreamlinedBurstPopup\(rollStreamlinedFromVisualizer\)/);
  assert.match(mainScreen, /visualizerStreamlinedBurstPopup : visualizerAttackRollPopup/);
  assert.match(visualizer, /if \(request === attackRollPopupRequestRef\.current\) return;[\s\S]*?if \(p\.visible\) setPopup\('attack'\)/);
  assert.match(visualizer, /p\.aimingSpendsAP && !p\.apSpent && !p\.attackResolved/);
  assert.match(mainScreen, /testID="combat-visualizer-attack-outcome"/);
  assert.match(visualizer, /testID="combat-visualizer-open-damage"/);
});

test('calculator keeps resolved attack and damage steps visible in aiming-cost mode', () => {
  assert.match(
    mainScreen,
    /!\(aimingSpendsAP && !apSpent && !burstFollowup && !attackResolved && !streamlinedRolled\)/,
  );
});

test('campaign-copy players use the full calculator while board sync is pending', () => {
  assert.match(mainScreen, /multiplayer\?\.role === 'player' && !multiplayer\.replicaStatus\.campaignCopy/);
  assert.match(mainScreen, /multiplayer\?\.role !== 'player' \|\| !multiplayer\.replicaStatus\.campaignCopy/);
  assert.match(mainScreen, /testID="player-combat-sync-status"/);
});

test('online calculator spends resources and applies damage through the GM', () => {
  assert.match(mainScreen, /stage: 'spend'[\s\S]*?weaponId: weapon\?\.id \?\? null[\s\S]*?ammoCost: attackAmmoCostAtConfirmation/);
  assert.match(mainScreen, /stage: 'result'/);
  assert.match(mainScreen, /roll \$\{roll\} vs \$\{firstShotChance\}%/);
  assert.match(mainScreen, /stage: 'damage'[\s\S]*?damage: totalDamage[\s\S]*?radiation: totalRadiationExposure/);
});

test('choosing a visualizer target resets the attack but waits for AP confirmation', () => {
  assert.match(
    mainScreen,
    /onTargetAimed=\{\(\) => \{\s*resetAttackState\(\);\s*\}\}/,
  );
  assert.match(visualizer, /p\.onTargetAimed\?\.\(\);\s*if \(p\.aimingSpendsAP\) setPopup\('attack'\)/);
  assert.match(visualizer, /if \(p\.aimingSpendsAP\) setPopup\('attack'\)/);
  assert.match(mainScreen, /onConfirmAimedAttack=\{handleSpendAP\}/);
  assert.match(mainScreen, /testID="combat-visualizer-confirm-aim-spend"/);
  assert.match(mainScreen, /const resetAttackState = useCallback\(\(\) => \{\s*beginAttack\(\);\s*setRolling\(false\);[\s\S]*?setApSpent\(false\)/);
});

test('entering a mounted gunner seat selects the vehicle weapon without equipping carried inventory', () => {
  assert.match(mainScreen, /Entering a vehicle gunner seat selects a vehicle-owned mounted weapon/);
  assert.match(mainScreen, /resolveMountedVehicleWeaponChoices\([\s\S]*?vehicleCrew\?\.gunnerWeaponSlotIds/);
  assert.match(mainScreen, /setPreviewAttackWeaponIds\(current => \(\{ \.\.\.current, \[gunnerId\]: mountedWeaponId \}\)\)/);
  assert.match(mainScreen, /if \(attacker\?\.id === gunnerId\) \{\s*setAttackWeaponId\(mountedWeaponId\)/);
  assert.doesNotMatch(mainScreen.slice(
    mainScreen.indexOf('// Entering a vehicle gunner seat'),
    mainScreen.indexOf('const openWeaponAreaAttack'),
  ), /equipWeapon\(/);
});

test('Confirm Results resets the popup state and primes the next attack', () => {
  assert.match(mainScreen, /onConfirmResults=\{\(\) => \{\s*resetAttackState\(\);\s*setDamageOverride\(''\);\s*setSelectedVehicleSystemSelection\(null\);\s*\}\}/);
  assert.match(mainScreen, /resultsReady=\{attackResolved \|\| streamlinedRolled\}/);
  assert.match(mainScreen, /damageApplied=\{damageApplied\}/);
  assert.match(visualizer, /p\.resultsReady\s*&&\s*\(!p\.damageReady \|\| p\.damageApplied\)\s*&&\s*!p\.criticalPopup/);
  assert.match(visualizer, /testID="combat-visualizer-confirm-results"/);
  assert.match(visualizer, /tr\('Confirm results'\)/);
  assert.match(visualizer, /p\.onConfirmResults\?\.\(\);\s*setPopup\('attack'\)/);
});

test('attack outcome buttons disable together once any result is resolved', () => {
  const attackPopupStart = mainScreen.indexOf('const renderAttackRollPopup');
  const attackPopupEnd = mainScreen.indexOf('const attackRollPopup =', attackPopupStart);
  const attackPopup = mainScreen.slice(attackPopupStart, attackPopupEnd);
  assert.match(mainScreen, /const attackResultActionsLocked = attackResolved \|\| rolling/);
  for (const testId of [
    'combat-roll-for-attack',
    'combat-confirm-physical-hit',
    'combat-confirm-critical-hit',
    'combat-confirm-critical-failure',
  ]) {
    const buttonStart = attackPopup.indexOf(`testID="${testId}"`);
    assert.notEqual(buttonStart, -1, `missing ${testId}`);
    const buttonEnd = attackPopup.indexOf('</TouchableOpacity>', buttonStart);
    const button = attackPopup.slice(buttonStart, buttonEnd);
    assert.match(button, /disabled=\{[^}]*attackResultActionsLocked/);
    assert.match(button, /opacity:[^,]*attackResultActionsLocked/);
  }
});

test('attack confirmation atomically spends AP and ammo before any attack roll', () => {
  const confirmation = mainScreen.slice(
    mainScreen.indexOf('const handleSpendAP = useCallback'),
    mainScreen.indexOf('const openWeaponAreaAttack', mainScreen.indexOf('const handleSpendAP = useCallback')),
  );
  assert.match(confirmation, /spendAttackResources\(/);
  assert.match(confirmation, /attackAmmoCostAtConfirmation/);
  assert.match(mainScreen, /CONFIRM ATTACK - SPEND \{effectiveAPCost\} AP/);
  assert.match(mainScreen, /Confirm targeting and spend \$\{effectiveAPCost\} AP/);
  assert.match(mainScreen, /disabled=\{!canRoll \|\| !!attackBlocked \|\| !attackRollReady\}/);
  const confirmationStart = mainScreen.indexOf('testID="combat-confirm-attack-spend"');
  const confirmationEnd = mainScreen.indexOf('</TouchableOpacity>', confirmationStart);
  const confirmationButton = mainScreen.slice(confirmationStart, confirmationEnd);
  assert.match(confirmationButton, /CONFIRM TARGETING - SPEND \{effectiveAPCost\} AP/);
  assert.ok(confirmationButton.includes("{'\\n'}<Text"), 'The weapon name appears on the line below the AP cost');
  assert.doesNotMatch(confirmationButton, /AP\s*\{['"] — ['"]\}/);

  const attackHandlers = [
    ['const rollDice = useCallback', 'const resolveDivineFavorChoice'],
    ['const confirmPhysicalHit = useCallback', 'const confirmManualCritical'],
    ['const confirmManualCritical = useCallback', 'const rollStreamlined'],
    ['const rollStreamlined = useCallback', 'const calculateDamage'],
  ];
  for (const [start, end] of attackHandlers) {
    const startIndex = mainScreen.indexOf(start);
    const endIndex = mainScreen.indexOf(end, startIndex);
    assert.notEqual(startIndex, -1, `missing attack handler ${start}`);
    assert.notEqual(endIndex, -1, `missing end marker ${end}`);
    assert.doesNotMatch(mainScreen.slice(startIndex, endIndex), /spendAmmo\(/, `${start} must not spend ammo during result resolution`);
  }
});

test('attack and damage roll sheets sit above the controls and leave the battlefield visible', () => {
  assert.match(visualizer, /testID="combat-visualizer-roll-popup-layer"/);
  assert.match(visualizer, /height: Math\.min\(360, Math\.max\(120, Math\.round\(winH \* 0\.34\)\)\)/);
  assert.match(visualizer, /zIndex: 70/);
  assert.match(visualizer, /testID="combat-visualizer-roll-popup-scroll"/);
  assert.match(visualizer, /testID=\{popup === 'attack' \? 'combat-visualizer-attack-popup' : 'combat-visualizer-damage-popup'\}/);
  assert.doesNotMatch(visualizer, /testID="combat-visualizer-roll-popup-layer"[\s\S]{0,500}backgroundColor: 'rgba\(0,0,0,0\.72\)'/);
});

test('critical result overlays stay open until Confirm Results is pressed', () => {
  assert.match(mainScreen, /setShowCritModal\(true\)/);
  assert.match(mainScreen, /setShowCritFailModal\(true\)/);
  assert.match(mainScreen, /criticalPopup=\{showCritFailModal \?/);
  assert.match(mainScreen, /onConfirmResults=\{\(\) => setShowCritFailModal\(false\)\}/);
  assert.match(mainScreen, /onConfirmResults=\{\(\) => setShowCritModal\(false\)\}/);
  assert.match(mainScreen, /onRoll=\{rollCritFailTable\}/);
  assert.match(mainScreen, /onSelect=\{entry => applyCritFailEntry\(entry, true\)\}/);
  assert.match(mainScreen, /onRoll=\{rollCritTable\}/);
  assert.match(mainScreen, /onSelect=\{entry => applyCritEntry\(entry, true\)\}/);
  assert.match(mainScreen, /testID="combat-visualizer-critical-hit-confirm-results"[\s\S]*?CONFIRM RESULTS/);
  assert.match(mainScreen, /testID="combat-visualizer-critical-failure-confirm-results"[\s\S]*?CONFIRM RESULTS/);
  assert.match(mainScreen, /testID=\{`combat-visualizer-critical-hit-entry-\$\{entry\.roll\}`\} accessibilityState=\{\{ selected: active \}\}/);
  assert.match(mainScreen, /testID=\{`combat-visualizer-critical-failure-entry-\$\{entry\.roll\}`\} accessibilityState=\{\{ selected: active \}\}/);
  const criticalHitOverlayStart = mainScreen.indexOf('function CriticalHitOverlay');
  const criticalFailureOverlayStart = mainScreen.indexOf('function CriticalFailureOverlay', criticalHitOverlayStart);
  const criticalFailureOverlayEnd = mainScreen.indexOf('// ─── Main Combat Screen', criticalFailureOverlayStart);
  const criticalOverlays = mainScreen.slice(criticalHitOverlayStart, criticalFailureOverlayEnd);
  assert.doesNotMatch(criticalOverlays, /Close critical (?:hit|failure) table/);
  assert.match(mainScreen, /if \(showBoard && \(showCritFailModal \|\| showCritModal\)\) return/);
  assert.match(visualizer, /popup === 'attack' && p\.criticalPopup/);
  assert.match(visualizer, /testID="combat-visualizer-critical-table-overlay"/);
  assert.match(visualizer, /zIndex: 90/);
  assert.match(mainScreen, /testID="combat-visualizer-critical-hit-table"/);
  assert.match(mainScreen, /testID="combat-visualizer-critical-failure-table"/);
  assert.match(mainScreen, /visible=\{showCritModal && !showBoard\}/);
  assert.match(mainScreen, /visible=\{showCritFailModal && !showBoard\}/);
});

test('confirming a critical hit returns directly to the damage popup', () => {
  assert.match(
    visualizer,
    /criticalPopupWasVisibleRef\.current && !criticalPopupVisible && p\.damageReady\)\s*\{\s*setPopup\('damage'\)/,
  );
  assert.match(visualizer, /testID=\{popup === 'attack' \? 'combat-visualizer-attack-popup' : 'combat-visualizer-damage-popup'\}/);
  assert.match(visualizer, /\) : p\.damagePopup/);
});

test('targeted fire mode opens a body-part picker above the combat log, not in the attack roll', () => {
  assert.match(visualizer, /testID="combat-visualizer-targeted-attack-menu"/);
  assert.match(visualizer, /bottom: Math\.max\(insets\.bottom, 4\) \+ \(floatingHud \? \(mobileLandscape \? 124 : 172\) : 150\)/);
  assert.match(visualizer, /<AimedTargetDiagram/);
  assert.match(visualizer, /archetype=\{p\.targetingArchetype \?\? 'humanoid'\}/);
  assert.match(visualizer, /defaultRaceStandee3D\(targetingCharacter\.race, getCharacterRaceTagIds\(targetingCharacter\)\)/);
  assert.match(visualizer, /targetingBoardToken = targetingCharacter && !targetingCharacter\.vehicle/);
  assert.match(visualizer, /applyCharacterBoardAppearance\(targetingBoardToken, targetingCharacter\)/);
  assert.match(visualizer, /targetingAppearanceToken\?\.boardArtworkSource === 'characterPortrait'/);
  assert.match(visualizer, /targetingAppearanceToken\?\.imageDataUri/);
  assert.match(visualizer, /artwork=\{targetingCharacter\?\.vehicle \? undefined : targetingStandee\}/);
  assert.match(aimedTargetDiagram, /source=\{artwork\}/);
  assert.match(aimedTargetDiagram, /tintColor=\{colors\.primary\}/);
  assert.match(aimedTargetDiagram, /<VehicleFigureArt archetype=\{archetype\} colors=\{colors\} \/>/);
  assert.match(visualizer, /testID="combat-visualizer-targeted-attack-close"/);
  assert.match(visualizer, /onOpenTargetedAttack=\{openTargetedAttackMenu\}/);
  assert.match(visualizer, /testID="combat-visualizer-confirm-aim"/);
  assert.match(visualizer, /CONFIRM AIM - SPEND \{0\} AP/);
  assert.match(dock, /if \(mode\.key === 'A'\) onOpenTargetedAttack\(\)/);
  assert.match(mainScreen, /targetedAttackOptions=\{weaponCanTarget[\s\S]*?TARGETED_OPTIONS\.slice\(1\)\.map/);
  assert.match(mainScreen, /region: option\.region/);
  assert.match(mainScreen, /equipmentLabel: defenderLeftHandWeaponName[\s\S]*?tr\('Holds \{0\}'/);
  assert.match(mainScreen, /targetingArchetype=\{defender \? aimedTargetArchetype\(defender\)/);
  assert.match(mainScreen, /onTargetedAttackSelect=\{key => \{[\s\S]*?setTargetedIdx\(index\)/);
  const targetPopupStart = mainScreen.indexOf('const attackTargetPopup =');
  const targetPopupEnd = mainScreen.indexOf('const applyStreamlinedBurstDamage', targetPopupStart);
  const targetPopup = mainScreen.slice(targetPopupStart, targetPopupEnd);
  assert.doesNotMatch(targetPopup, /TARGETED_OPTIONS\.map/);
  assert.match(targetPopup, /VEHICLE SYSTEM TARGET/);
});

test('calculator uses compact aimed options while the visualizer retains its selectable diagram', () => {
  const calculatorPickerStart = mainScreen.indexOf('testID="combat-calculator-aimed-options"');
  const calculatorPickerEnd = mainScreen.indexOf('testID="combat-calculator-vehicle-target-options"', calculatorPickerStart);
  const calculatorPicker = mainScreen.slice(calculatorPickerStart, calculatorPickerEnd);
  assert.ok(calculatorPickerStart >= 0);
  assert.ok(calculatorPicker.includes('TARGETED_OPTIONS.slice(1)'));
  assert.ok(calculatorPicker.includes('resetAttackState()'));
  assert.match(calculatorPicker, /testID=\{`combat-calculator-aimed-target-\$\{option\.key\}`\}/);
  assert.match(calculatorPicker, /tr\('Holds \{0\}'/);
  assert.match(calculatorPicker, /tr\('Empty hand'\)/);
  assert.doesNotMatch(mainScreen, /<AimedTargetDiagram/);
  assert.match(visualizer, /<AimedTargetDiagram/);

  const visualizerOptions = mainScreen.slice(
    mainScreen.indexOf('targetedAttackOptions={weaponCanTarget'),
    mainScreen.indexOf('onTargetedAttackSelect={key => {', mainScreen.indexOf('targetedAttackOptions={weaponCanTarget')),
  );
  assert.match(visualizerOptions, /option\.aimLocation === 'leftArm'/);
  assert.match(visualizerOptions, /option\.aimLocation === 'rightArm'/);
  assert.match(visualizerOptions, /tr\('Empty hand'\)/);
  assert.match(aimedTargetDiagram, /aimedTargetRegionPoint\(archetype, option\.region\)/);
  assert.match(aimedTargetDiagram, /accessibilityLabel=.*option\.equipmentLabel/);
});

test('calculator shot modes sit above hit chance and retain burst count and resolution choices', () => {
  const modeStart = mainScreen.indexOf('testID="combat-calculator-shot-types"');
  const hitChanceStart = mainScreen.indexOf('CHANCE TO HIT', modeStart);
  const modeControls = mainScreen.slice(modeStart, hitChanceStart);
  assert.ok(modeStart >= 0 && hitChanceStart > modeStart);
  assert.match(modeControls, /testID="combat-calculator-shot-single"/);
  assert.match(modeControls, /testID="combat-calculator-shot-aimed"/);
  assert.match(modeControls, /testID="combat-calculator-shot-burst"/);
  assert.match(modeControls, /testID="combat-calculator-burst-shot-count"/);
  assert.match(modeControls, /STREAMLINED/);
  assert.match(modeControls, /COMPLEX/);
  assert.match(modeControls, /setBurstShots\(n => Math\.max\(3, n - 1\)\)/);
  assert.match(modeControls, /setBurstShots\(n => Math\.min\(weapon\.burstLimit, n \+ 1\)\)/);
});
