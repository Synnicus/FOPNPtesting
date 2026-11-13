import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const characters = readFileSync(resolve(testDirectory, '../app/(tabs)/characters.tsx'), 'utf8');
const conditionsStart = characters.indexOf('>CONDITIONS</Text>');
const activeEffectsStart = characters.indexOf('>ACTIVE EFFECTS</Text>', conditionsStart);
const conditionsSection = characters.slice(conditionsStart, activeEffectsStart);
const activeEffectsSection = characters.slice(activeEffectsStart);

test('injury controls live in Conditions and injury cards live in Active Effects', () => {
  assert.ok(conditionsStart >= 0 && activeEffectsStart > conditionsStart);
  const addictionButtonIndex = conditionsSection.indexOf('testID="character-open-addiction-status-picker"');
  const addInjuryButtonIndex = conditionsSection.indexOf('testID="character-add-injury"');

  assert.ok(addictionButtonIndex >= 0 && addInjuryButtonIndex > addictionButtonIndex);
  const addInjuryButton = conditionsSection.slice(addInjuryButtonIndex, conditionsSection.indexOf('</TouchableOpacity>', addInjuryButtonIndex));
  assert.match(addInjuryButton, /alignSelf: 'flex-start'/);
  assert.match(addInjuryButton, /paddingHorizontal: 10, paddingVertical: 7/);
  assert.match(addInjuryButton, /Feather name="plus" size=\{13\} color=\{colors\.primary\}/);
  assert.match(addInjuryButton, /fontSize: 11, fontFamily: 'Inter_700Bold', color: colors\.primary/);
  assert.match(conditionsSection, /testID="character-submit-injury"/);
  assert.match(activeEffectsSection, /char\.injuries\.filter\(inj => inj\.isActive\)\.map\(renderInjuryCard\)/);
  assert.match(activeEffectsSection, /char\.injuries\.filter\(inj => !inj\.isActive\)\.map\(renderInjuryCard\)/);
  assert.match(activeEffectsSection, /testID="character-injury-history"/);
  assert.match(activeEffectsSection, />INJURY HISTORY<\/Text>/);
  assert.match(characters, /testID=\{`character-injury-\$\{inj\.id\}`\}/);
  assert.match(characters, /info\.effectText/);
  assert.match(characters, /!\s*char\.injuries\.some\(inj => inj\.isActive\)\s*&&\s*\(char\.effects \?\? \[\]\)\.length === 0/);
  assert.doesNotMatch(characters, />INJURIES<\/Text>/);
  assert.doesNotMatch(characters, /No injuries/);
});
