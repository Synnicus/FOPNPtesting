import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const source = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const appContextSource = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');
const visualizerSource = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
const combatHudSource = readFileSync(new URL('../components/tactical/CombatHudDock.tsx', import.meta.url), 'utf8');

test('combat picker modals are hoisted outside the visualizer modal and rendered above it', () => {
  const panelStart = source.indexOf('const combatPanel = (');
  const modalsStart = source.indexOf('const combatModals = (', panelStart);
  const hudStart = source.indexOf('const combatHudWeapons:', modalsStart);
  assert.ok(panelStart >= 0 && modalsStart > panelStart && hudStart > modalsStart);

  const panel = source.slice(panelStart, modalsStart);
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

  const panelStart = source.indexOf('const combatPanel = (');
  const modalsStart = source.indexOf('const combatModals = (', panelStart);
  const hudStart = source.indexOf('const combatHudWeapons:', modalsStart);
  const modalGroup = source.slice(modalsStart, hudStart);
  assert.match(modalGroup, /\{showCombatSkill \? \([\s\S]*?<CombatSkillModal\s+visible/);
  assert.match(modalGroup, /\{pendingLayDevice \? \([\s\S]*?<MineTrapPlacementModal\s+visible/);

  const visualizer = source.indexOf('{showBoard && <CombatVisualizerModal');
  const closeStart = source.indexOf('onClose={() => {', visualizer);
  const closeEnd = source.indexOf('attackerId=', closeStart);
  const closeHandler = source.slice(closeStart, closeEnd);
  assert.match(closeHandler, /setShowChemPicker\(false\)/);
  assert.match(closeHandler, /setShowWeaponPicker\(false\)/);
  assert.match(closeHandler, /closeAmmoPicker\(\)/);
  assert.match(closeHandler, /setPendingLayDevice\(null\)/);
});

test('chem and equipment pickers remain openable at zero AP without spending AP on open', () => {
  assert.equal((source.match(/const opensPicker = action\.key === 'take_chems'/g) ?? []).length, 2);
  assert.equal((source.match(/: !opensPicker && attacker\.currentAP < action\.cost;/g) ?? []).length, 2);
  assert.match(source, /useInventoryItem\([\s\S]*?CHEM_AP_COST[\s\S]*?\);/);
  assert.match(source, /spendAP\(attacker\.id, AP_COSTS\.EQUIP_WEAPON\)/);
});

test('combat HUD Change Ammo opens the free picker above the visualizer and canceling spends no AP', () => {
  const reloadStart = combatHudSource.indexOf('testID="combat-hud-reload"');
  const changeAmmoStart = combatHudSource.indexOf('testID="combat-hud-change-ammo"', reloadStart);
  assert.ok(reloadStart >= 0 && changeAmmoStart > reloadStart);
  assert.match(combatHudSource, /slot === selectedWeaponSlot && slot\.canChangeAmmo/);
  assert.match(combatHudSource, /onPress=\{onOpenAmmoPicker\}/);
  assert.match(source, /canChangeAmmo: !!slotWeapon\.compatibleAmmo\?\.length/);
  assert.match(visualizerSource, /onOpenAmmoPicker=\{p\.onOpenAmmoPicker\}/);
  assert.match(source, /onOpenAmmoPicker=\{\(\) => openAmmoPicker\(false\)\}/);

  const panelStart = source.indexOf('const combatPanel = (');
  const modalsStart = source.indexOf('const combatModals = (', panelStart);
  const hudStart = source.indexOf('const combatHudWeapons:', modalsStart);
  const modalGroup = source.slice(modalsStart, hudStart);
  const pickerStart = modalGroup.indexOf('visible={showAmmoPicker}');
  const pickerEnd = modalGroup.indexOf('/>', pickerStart);
  const picker = modalGroup.slice(pickerStart, pickerEnd);
  assert.match(picker, /title="CHANGE AMMO"/);
  assert.match(picker, /subtitle=\{ammoPickerCosted/);
  assert.match(picker, /Free — no AP spent/);
  assert.match(picker, /onClose=\{closeAmmoPicker\}/);

  const optionPickerStart = source.indexOf('function OptionPickerModal');
  const optionPickerEnd = source.indexOf('\nfunction ', optionPickerStart + 1);
  const optionPicker = source.slice(optionPickerStart, optionPickerEnd);
  assert.match(optionPicker, /onRequestClose=\{onClose\}/);
  assert.match(optionPicker, /onPress=\{onClose\}/);

  const ammoHandlerStart = source.indexOf('const handleSetAmmo');
  const ammoHandlerEnd = source.indexOf('// Equip into a specific hand', ammoHandlerStart);
  assert.ok(ammoHandlerStart >= 0 && ammoHandlerEnd > ammoHandlerStart);
  assert.match(source.slice(ammoHandlerStart, ammoHandlerEnd), /ammoPickerCosted && !spendAP\(apActor\.id, reloadApCost\)/);
});

test('calculator Change Ammo is reload-costed, balanced with Reload, and absent from visualizer popups', () => {
  const panelStart = source.indexOf('const combatPanel = (');
  const modalsStart = source.indexOf('const combatModals = (', panelStart);
  const calculatorPanel = source.slice(panelStart, modalsStart);
  const ammoRowStart = calculatorPanel.indexOf('(reloadableHeldWeapons.length > 0 || compatibleAmmo.length > 0)');
  const ammoRowEnd = calculatorPanel.indexOf('/* Placed mines and traps', ammoRowStart);
  assert.ok(ammoRowStart >= 0 && ammoRowEnd > ammoRowStart);
  const ammoRow = calculatorPanel.slice(ammoRowStart, ammoRowEnd);
  const reloadButton = ammoRow.indexOf('reloadableHeldWeapons.length > 0 &&');
  const changeAmmoButton = ammoRow.indexOf('testID="combat-calculator-change-ammo"');
  assert.ok(reloadButton >= 0 && changeAmmoButton > reloadButton);
  assert.equal((ammoRow.match(/style=\{\{ flex: 1, minWidth: 0,/g) ?? []).length, 2);
  assert.match(ammoRow, /onPress=\{\(\) => openAmmoPicker\(true\)\}/);
  assert.match(ammoRow, /CHANGE AMMO · \{reloadApCost\} AP/);

  const visualizerActions = source.slice(source.indexOf('const apActionsPopup'), source.indexOf('const attackModifierSummary'));
  assert.doesNotMatch(visualizerActions, /combat-calculator-change-ammo/);
  assert.match(source, /subtitle=\{ammoPickerCosted[\s\S]*?Changing ammo costs \$\{reloadApCost\} AP\. Canceling costs no AP\./);
  assert.match(source, /onOpenAmmoPicker=\{\(\) => openAmmoPicker\(false\)\}/);

  const ammoHandlerStart = source.indexOf('const handleSetAmmo');
  const ammoHandlerEnd = source.indexOf('// Equip into a specific hand', ammoHandlerStart);
  const ammoHandler = source.slice(ammoHandlerStart, ammoHandlerEnd);
  assert.ok(ammoHandler.indexOf('currentAmmoId === newAmmoId') < ammoHandler.indexOf('ammoPickerCosted && !spendAP'));
  assert.ok(ammoHandler.indexOf('ammoPickerCosted && !spendAP') < ammoHandler.indexOf('setAmmoType('));
  assert.match(ammoHandler, /appendApSpentToCombatLog\(actionText, reloadApCost\)/);

  const closeHelperStart = source.indexOf('const closeAmmoPicker = useCallback');
  const closeHelperEnd = source.indexOf('const [showWeaponPicker', closeHelperStart);
  const closeHelper = source.slice(closeHelperStart, closeHelperEnd);
  assert.match(closeHelper, /setShowAmmoPicker\(false\)/);
  assert.match(closeHelper, /setAmmoPickerCosted\(false\)/);
});

test('manual Defend is absent from both action menus while ending a turn still converts unspent AP', () => {
  const visualizerActions = source.slice(source.indexOf('const apActionsPopup'), source.indexOf('const attackModifierSummary'));
  const panelStart = source.indexOf('const combatPanel = (');
  const modalsStart = source.indexOf('const combatModals = (', panelStart);
  const calculatorActions = source.slice(panelStart, modalsStart);

  assert.doesNotMatch(visualizerActions, /\bDEFEND\b|Defend forfeits/);
  assert.doesNotMatch(calculatorActions, /\bDEFEND\b|Defend forfeits/);
  assert.doesNotMatch(source, /handleDefend|defends and gains/);
  assert.match(appContextSource, /tempAC: activeDefenseSuppressed \? 0 : e\.tempAC \+ e\.currentAP/);
  assert.match(appContextSource, /tempAC: c\.combatDefenseSuppressed \? 0 : c\.tempAC \+ c\.currentAP/);
});
