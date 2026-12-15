import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const characters = readFileSync(resolve(testDirectory, '../app/(tabs)/characters.tsx'), 'utf8');

test('Alcohol is selected through Add Chem and activates the existing Drunk condition', () => {
  assert.match(characters, /ALCOHOL_CONSUMABLES\.map\(\(\{ id, name, description \}\)/);
  assert.match(characters, /if \(getAlcoholConsumable\(c\.id\)\) addAlcoholEffect\(\)/);
  assert.match(characters, /conditions\.includes\(CONDITION_IDS\.drunk\)/);
});

test('Drunk is no longer a Conditions toggle and can be removed from Active Effects', () => {
  assert.match(characters, /conditionDefinitions\.filter\(condition => condition\.id !== CONDITION_IDS\.drunk && !isAddictionStatusId\(condition\.id\)\)/);
  assert.match(characters, /testID="character-active-alcohol"/);
  assert.match(characters, /testID="character-remove-alcohol-effect"/);
  assert.match(characters, /filter\(id => id !== CONDITION_IDS\.drunk\)/);
});

test('withdrawal stage is selected before causes and causes are added from active-effect cards', () => {
  const chemPickerStart = characters.indexOf('visible={showAddictionChemPick}');
  const stagePickerStart = characters.indexOf('visible={showAddictionStagePick}', chemPickerStart);
  const bodyPickerStart = characters.indexOf('visible={showBodyPick}', stagePickerStart);
  const chemPicker = characters.slice(chemPickerStart, stagePickerStart);
  const stagePicker = characters.slice(stagePickerStart, bodyPickerStart);

  assert.match(characters, /testID="character-open-addiction-status-picker"/);
  assert.match(characters, /conditionDefinitions\.filter\(condition => condition\.id !== CONDITION_IDS\.drunk && !isAddictionStatusId\(condition\.id\)\)/);
  assert.match(characters, /setPendingAddictionStageId\(null\);[\s\S]*setShowAddictionStagePick\(true\)/);
  assert.doesNotMatch(chemPicker, /setShowAddictionStagePick\(true\)/);
  assert.match(chemPicker, /title=\{pendingAddictionStageId/);
  assert.match(chemPicker, /items=\{addictionChemChoices\}/);
  assert.match(chemPicker, /setCharacterAddiction\(current\.addictions, chem\.id, stage, chem\.name\)/);
  assert.match(chemPicker, /conditions: legacyStatusId[\s\S]*filter\(id => id !== legacyStatusId\)/);
  assert.match(stagePicker, /title="ADDICTION STAGE"/);
  assert.match(stagePicker, /items=\{addictionStatusOptions\}/);
  assert.match(stagePicker, /conditions\.includes\(stage\)[\s\S]*conditions: \[\.\.\.conditions, stage\]/);
  assert.match(characters, /testID=\{`character-active-addiction-\$\{addiction\.chemId\}`\}/);
  assert.match(characters, /testID=\{`character-remove-addiction-\$\{addiction\.chemId\}`\}/);
  assert.match(characters, /addictions: \(current\.addictions \?\? \[\]\)\.filter\(item => item\.chemId !== addiction\.chemId\)/);
  assert.match(characters, /testID=\{`character-add-addiction-cause-\$\{addiction\.chemId\}`\}/);
  assert.match(characters, /testID=\{`character-add-addiction-cause-legacy-\$\{statusId\}`\}/);
});

test('Add Chem appears above the addiction-status control', () => {
  const addChemButton = characters.indexOf('testID="character-add-chem-effect"');
  const addictionStatusButton = characters.indexOf('testID="character-open-addiction-status-picker"');
  assert.ok(addChemButton >= 0 && addictionStatusButton > addChemButton);
});
