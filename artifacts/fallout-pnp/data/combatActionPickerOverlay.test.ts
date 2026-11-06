import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const source = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const appContextSource = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');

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
  assert.match(closeHandler, /setShowAmmoPicker\(false\)/);
  assert.match(closeHandler, /setPendingLayDevice\(null\)/);
});

test('chem and equipment pickers remain openable at zero AP without spending AP on open', () => {
  assert.equal((source.match(/const opensPicker = action\.key === 'take_chems'/g) ?? []).length, 2);
  assert.equal((source.match(/: !opensPicker && attacker\.currentAP < action\.cost;/g) ?? []).length, 2);
  assert.match(source, /useInventoryItem\([\s\S]*?CHEM_AP_COST[\s\S]*?\);/);
  assert.match(source, /spendAP\(attacker\.id, AP_COSTS\.EQUIP_WEAPON\)/);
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
