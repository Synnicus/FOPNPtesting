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

test('withdrawal and recovery are managed through one addiction-status picker', () => {
  const pickerStart = characters.indexOf('visible={showAddictionStatusPick}');
  const pickerEnd = characters.indexOf('visible={showBodyPick}', pickerStart);
  const addictionPicker = characters.slice(pickerStart, pickerEnd);

  assert.match(characters, /testID="character-open-addiction-status-picker"/);
  assert.match(characters, /conditionDefinitions\.filter\(condition => condition\.id !== CONDITION_IDS\.drunk && !isAddictionStatusId\(condition\.id\)\)/);
  assert.match(addictionPicker, /title="ADDICTION STATUS"/);
  assert.match(addictionPicker, /items=\{addictionStatusOptions\}/);
  assert.match(addictionPicker, /if \(!status\) \{[\s\S]*setAddictionStatus\(current\.conditions \?\? \[\]\)/);
  assert.match(addictionPicker, /const nextStatus = status\.id;[\s\S]*setAddictionStatus\(current\.conditions \?\? \[\], nextStatus\)/);
});

test('Add Chem appears above the addiction-status control', () => {
  const addChemButton = characters.indexOf('testID="character-add-chem-effect"');
  const addictionStatusButton = characters.indexOf('testID="character-open-addiction-status-picker"');
  assert.ok(addChemButton >= 0 && addictionStatusButton > addChemButton);
});
