import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const source = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const appContextSource = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');
const visualizerSource = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
const combatHudSource = readFileSync(new URL('../components/tactical/CombatHudDock.tsx', import.meta.url), 'utf8');
const mainMenuSource = readFileSync(new URL('../app/index.tsx', import.meta.url), 'utf8');

test('combat picker modals are hoisted outside the visualizer modal and rendered above it', () => {
  const panelStart = source.indexOf('const renderCombatPanel = (');
  const panelEnd = source.indexOf('const combatPanel = renderCombatPanel();', panelStart);
  const modalsStart = source.indexOf('const combatModals = (', panelEnd);
  const hudStart = source.indexOf('const combatHudWeapons:', modalsStart);
  assert.ok(panelStart >= 0 && panelEnd > panelStart && modalsStart > panelEnd && hudStart > modalsStart);

  const panel = source.slice(panelStart, panelEnd);
  const modalGroup = source.slice(modalsStart, hudStart);
  assert.doesNotMatch(panel, /<Modal\b|<OptionPickerModal\b|<LightPickerModal\b/);
  assert.match(modalGroup, /<OptionPickerModal/);
  assert.match(modalGroup, /<LightPickerModal/);

  const renderStart = source.indexOf('return <>', hudStart);
  const visualizer = source.indexOf('{showBoard && <CombatVisualizerModal', renderStart);
  const hoistedPickers = source.indexOf('{combatModals}', visualizer);
  assert.ok(renderStart > hudStart && visualizer > renderStart && hoistedPickers > visualizer);
});

test('combat action popups mount on demand and are cleared when the visualizer closes', () => {
  const optionPickerStart = source.indexOf('function OptionPickerModal');
  const nextFunction = source.indexOf('\nfunction ', optionPickerStart + 1);
  const optionPicker = source.slice(optionPickerStart, nextFunction);
  assert.match(optionPicker, /if \(!visible\) return null;/);
  assert.match(optionPicker, /<Modal visible transparent/);

  const panelStart = source.indexOf('const combatPanel = renderCombatPanel();');
  const modalsStart = source.indexOf('const combatModals = (', panelStart);
  const hudStart = source.indexOf('const combatHudWeapons:', modalsStart);
  const modalGroup = source.slice(modalsStart, hudStart);
  assert.match(modalGroup, /\{showCombatSkill \? \([\s\S]*?<CombatSkillModal\s+visible/);
  assert.match(modalGroup, /\{pendingLayDevice \? \([\s\S]*?<MineTrapPlacementModal\s+visible/);

  const visualizer = source.indexOf('{showBoard && <CombatVisualizerModal');
  const closeStart = source.indexOf('onClose={closeCombatVisualizer}', visualizer);
  const closeEnd = source.indexOf('attackerId=', closeStart);
  assert.ok(closeStart >= 0 && closeEnd > closeStart);
  assert.match(source, /const closeCombatVisualizer = \(\) => \{[\s\S]*?setShowChemPicker\(false\);[\s\S]*?setShowWeaponPicker\(false\);[\s\S]*?setPendingLayDevice\(null\);[\s\S]*?\};/);
  assert.doesNotMatch(source, /showAmmoPicker|closeAmmoPicker/);
  assert.match(source, /onRegisterBackHandler=\{registerVisualizerBackHandler\}/);
});

test('browser Back dismisses the top combat layer before leaving the combat route', () => {
  assert.match(source, /usePreventRemove\(hasBackLayer, dismissTopmostBackLayer\)/);
  assert.match(source, /const hasBackLayer = showBoard[\s\S]*?vehicleCrashEvent !== null;/);
  assert.match(source, /if \(showBoard\) \{\s*if \(visualizerBackHandlerRef\.current\?\.\(\)\) return;[\s\S]*?closeCombatVisualizer\(\);/);
  assert.match(visualizerSource, /onRegisterBackHandler\?\.\(handler\)/);
  assert.match(visualizerSource, /closeTopmostVisualizerLayerRef\.current = closeTopmostVisualizerLayer/);
  assert.match(visualizerSource, /if \(showCombatLog\) \{\s*setShowCombatLog\(false\);[\s\S]*?if \(calc\)/);
  assert.match(mainMenuSource, /usePreventRemove\(hasMenuOverlay,[\s\S]*?if \(showLanguages\) setShowLanguages\(false\);[\s\S]*?setShowNewCampaign\(false\)/);
});

test('chem and equipment pickers remain openable at zero AP without spending AP on open', () => {
  assert.equal((source.match(/const opensPicker = action\.key === 'take_chems'/g) ?? []).length, 2);
  assert.equal((source.match(/: !opensPicker && attacker\.currentAP < action\.cost;/g) ?? []).length, 2);
  assert.equal((source.match(/label: 'TAKE CONSUMABLE'/g) ?? []).length, 2);
  assert.equal((source.match(/label: 'WEAPON\/AMMO'/g) ?? []).length, 2);
  assert.equal((source.match(/GM ACTIONS/g) ?? []).length, 2);
  assert.equal((source.match(/fontStyle: 'italic', textAlign: 'center'/g) ?? []).length, 2);
  assert.match(source, /useInventoryItem\([\s\S]*?CHEM_AP_COST[\s\S]*?\);/);
  assert.match(source, /spendAP\(attacker\.id, AP_COSTS\.EQUIP_WEAPON\)/);
});

test('visualizer and calculator remove duplicate paid ammo controls', () => {
  assert.match(combatHudSource, /testID="combat-hud-reload"/);
  assert.doesNotMatch(combatHudSource, /combat-hud-change-ammo|CHANGE AMMO|AMMO ·/);
  assert.doesNotMatch(visualizerSource, /onOpenAmmoPicker/);
  assert.match(source, /const ammoPickerSelectableTypes = automaticInventoryTrackingEnabled && ammoPickerOwner[\s\S]*?ammoPickerCompatibleTypes\.filter\(ammo => ammo\.id === ammoPickerLoadedId\s*\|\|\s*getInventoryItemQuantity\(ammoPickerOwner\.inventoryItems, 'ammo', ammo\.id\) > 0\)/);
  assert.doesNotMatch(source, /openFreeAmmoPicker|showAmmoPicker/);
  assert.match(source, /tabs=\{\[\s*\{\s*key: 'weapon', label: tr\('WEAPONS'\) \},\s*\{\s*key: 'ammo', label: tr\('AMMO'\) \},\s*\]\}/);
});

test('calculator retains Reload while paid ammo selection uses Equip/Switch', () => {
  const panelStart = source.indexOf('const renderCombatPanel = (');
  const modalsStart = source.indexOf('const combatModals = (', panelStart);
  const calculatorPanel = source.slice(panelStart, modalsStart);
  const ammoRowStart = calculatorPanel.indexOf('reloadableHeldWeapons.length > 0 &&');
  const ammoRowEnd = calculatorPanel.indexOf('/* Placed mines and traps', ammoRowStart);
  assert.ok(ammoRowStart >= 0 && ammoRowEnd > ammoRowStart);
  const ammoRow = calculatorPanel.slice(ammoRowStart, ammoRowEnd);
  assert.match(ammoRow, /RELOAD/);
  assert.doesNotMatch(calculatorPanel, /combat-calculator-change-ammo|CHANGE AMMO ·/);

  const visualizerActions = source.slice(source.indexOf('const apActionsPopup'), source.indexOf('const attackModifierSummary'));
  assert.doesNotMatch(visualizerActions, /combat-calculator-change-ammo/);
  assert.doesNotMatch(source, /ammoPickerCosted|ammoPickerApCost/);

  const ammoHandlerStart = source.indexOf('const handleSetAmmo');
  const ammoHandlerEnd = source.indexOf('// Equip into a specific hand', ammoHandlerStart);
  const ammoHandler = source.slice(ammoHandlerStart, ammoHandlerEnd);
  assert.ok(ammoHandler.indexOf('currentAmmoId === newAmmoId') < ammoHandler.indexOf('shouldCharge && !spendAP'));
  assert.ok(ammoHandler.indexOf('shouldCharge && !spendAP') < ammoHandler.indexOf('setAmmoType('));
  assert.match(ammoHandler, /appendApSpentToCombatLog\(actionText, effectiveAmmoChangeCost\)/);

});

test('Equip/Switch offers one AP-costed weapon or ammo choice in both action menus', () => {
  const weaponPickerStart = source.indexOf('visible={showWeaponPicker}');
  const handChoiceStart = source.indexOf('visible={!!pendingHandChoice}', weaponPickerStart);
  const weaponPicker = source.slice(weaponPickerStart, handChoiceStart);
  assert.ok(weaponPickerStart >= 0 && handChoiceStart > weaponPickerStart);
  assert.match(weaponPicker, /title=\{weaponPickerFree \? 'SET WEAPON \(FREE\)' : 'SWITCH WEAPON \/ AMMO'\}/);
  assert.match(weaponPicker, /Cost \$\{AP_COSTS\.EQUIP_WEAPON\} AP — choose one weapon or ammo change/);
  assert.match(weaponPicker, /centerText/);
  assert.match(weaponPicker, /tabs=\{\[\s*\{\s*key: 'weapon'/);
  assert.match(weaponPicker, /activeTab=\{weaponPickerTab\}/);
  assert.match(weaponPicker, /options=\{weaponPickerTab === 'weapon' \?/);
  assert.match(weaponPicker, /ammoPickerSelectableTypes\.map/);
  assert.match(weaponPicker, /handleSetAmmo\(id, weaponPickerFree \? undefined : AP_COSTS\.EQUIP_WEAPON\)/);
  assert.match(source, /const openWeaponPicker = useCallback\(\(free: boolean\)/);
  assert.equal((source.match(/onPress: \(\) => openWeaponPicker\(false\)/g) ?? []).length, 2,
    'Both visualizer and calculator paid action menus open the combined picker');
  assert.equal((source.match(/onPress=\{\(\) => openWeaponPicker\(true\)\}/g) ?? []).length, 2,
    'Free GM override buttons remain separate');
  const optionPickerStart = source.indexOf('function OptionPickerModal');
  const optionPickerEnd = source.indexOf('\nfunction ', optionPickerStart + 1);
  const optionPicker = source.slice(optionPickerStart, optionPickerEnd);
  assert.equal((optionPicker.match(/textAlign: centerText \? 'center' : undefined/g) ?? []).length, 2,
    'The combined picker title and subtitle can be centered');

  const ammoHandlerStart = source.indexOf('const handleSetAmmo');
  const ammoHandlerEnd = source.indexOf('// Equip into a specific hand', ammoHandlerStart);
  const ammoHandler = source.slice(ammoHandlerStart, ammoHandlerEnd);
  assert.match(ammoHandler, /const shouldCharge = apCostOverride !== undefined/);
  assert.match(ammoHandler, /const effectiveAmmoChangeCost = apCostOverride \?\? AP_COSTS\.EQUIP_WEAPON/);
  assert.match(ammoHandler, /if \(apCostOverride !== undefined\) setShowWeaponPicker\(false\)/);

  const equipHandlerStart = source.indexOf('const handleEquipWeapon');
  const equipHandlerEnd = source.indexOf('// Weapons the attacker can switch to', equipHandlerStart);
  assert.match(source.slice(equipHandlerStart, equipHandlerEnd), /if \(!free && !spendAP\(attacker\.id, AP_COSTS\.EQUIP_WEAPON\)\)/);
});

test('free GM picker supports weapon and ammo changes in one open modal', () => {
  const pickerStart = source.indexOf('visible={showWeaponPicker}');
  const pickerEnd = source.indexOf('visible={!!pendingHandChoice}', pickerStart);
  const weaponPicker = source.slice(pickerStart, pickerEnd);
  assert.match(weaponPicker, /tabs=\{\[\s*\{\s*key: 'weapon'/);
  assert.match(weaponPicker, /if \(weaponPickerTab === 'ammo'\) \{\s*handleSetAmmo\(id, weaponPickerFree \? undefined : AP_COSTS\.EQUIP_WEAPON\)/);
  assert.match(weaponPicker, /if \(!weaponPickerFree\) setShowWeaponPicker\(false\)/);

  const ammoHandlerStart = source.indexOf('const handleSetAmmo');
  const ammoHandlerEnd = source.indexOf('// Equip into a specific hand', ammoHandlerStart);
  const ammoHandler = source.slice(ammoHandlerStart, ammoHandlerEnd);
  assert.match(ammoHandler, /if \(apCostOverride !== undefined\) setShowWeaponPicker\(false\)/);
  assert.doesNotMatch(ammoHandler, /closeAmmoPicker|combinedPicker/);

  const handHandlerStart = source.indexOf('const equipWithHand');
  const handHandlerEnd = source.indexOf('// Equip/switch to a weapon from the inventory', handHandlerStart);
  assert.match(source.slice(handHandlerStart, handHandlerEnd), /if \(!free\) setShowWeaponPicker\(false\)/);
});

test('GM Reset AP / Turn restores the calculator attacker and all current scene characters', () => {
  assert.match(source, /const handleResetCalculatorAP = useCallback\(\(\) => \{\s*if \(attacker\) restoreAP\(attacker\.id\);/);
  assert.match(source, /getVisualizerAPResetCharacterIds\(initiativeEntries, app\.tacticalBoard\.tokens, characters\)\s*\.forEach\(characterId => restoreAP\(characterId\)\)/);
  assert.match(source, /!defender && \(\s*<TouchableOpacity\s+testID="gm-reset-ap-turn-visualizer"/);
  assert.match(source, /testID="gm-reset-ap-turn-calculator"[\s\S]*?onPress=\{handleResetCalculatorAP\}/);
});

test('standing characters are offered Crouch instead of another Stand action', () => {
  assert.doesNotMatch(source, /STAND UP \(4 AP\)/);
  assert.equal((source.match(/onPress=\{\(\) => handleApAction\(AP_COSTS\.CHANGE_POSITION, 'crouching'\)\}/g) ?? []).length, 4);
  assert.equal((source.match(/CROUCH \(\{AP_COSTS\.CHANGE_POSITION\} AP\)/g) ?? []).length, 4);
});

test('manual Defend is absent from both action menus while ending a turn still converts unspent AP', () => {
  const visualizerActions = source.slice(source.indexOf('const apActionsPopup'), source.indexOf('const attackModifierSummary'));
  const panelStart = source.indexOf('const renderCombatPanel = (');
  const modalsStart = source.indexOf('const combatModals = (', panelStart);
  const calculatorActions = source.slice(panelStart, modalsStart);

  assert.doesNotMatch(visualizerActions, /\bDEFEND\b|Defend forfeits/);
  assert.doesNotMatch(calculatorActions, /\bDEFEND\b|Defend forfeits/);
  assert.doesNotMatch(source, /handleDefend|defends and gains/);
  assert.match(appContextSource, /tempAC: activeDefenseSuppressed \? 0 : e\.tempAC \+ e\.currentAP/);
  assert.match(appContextSource, /tempAC: c\.combatDefenseSuppressed \? 0 : c\.tempAC \+ c\.currentAP/);
});
