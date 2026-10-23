import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const characterSource = readFileSync(new URL('../app/(tabs)/characters.tsx', import.meta.url), 'utf8');
const nativeFlowSource = readFileSync(new URL('../e2e/custom-perk-grants-native.yaml', import.meta.url), 'utf8');
const fixtureSource = readFileSync(new URL('../e2e/create-custom-perk-grant-fixture.mjs', import.meta.url), 'utf8');
const packageSource = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  scripts: Record<string, string>;
};

test('native custom perk grant fixture includes skill and SPECIAL source records', () => {
  assert.match(fixtureSource, /kind: 'skillBonus', skill: 'smallGuns', amount: 10/);
  assert.match(fixtureSource, /kind: 'specialBonus', special: 'strength', amount: 1/);
  assert.match(fixtureSource, /application: 'oneTime'/);
  assert.match(fixtureSource, /unspentSkillPoints: 5/);
});

test('native custom perk grant flow checks persisted grants by refunding after a cold restart', () => {
  assert.match(nativeFlowSource, /# The cold restart[\s\S]*?- stopApp\s*- launchApp[\s\S]*?character-refund-all-perk-ranks-\$\{PERK_ID\}/);
  assert.match(nativeFlowSource, /character-active-perk-\$\{PERK_ID\}[\s\S]*?assertVisible: "Rank 1\/1"/);
  assert.match(nativeFlowSource, /character-special-strength-effective[\s\S]*?text: "7"[\s\S]*?text: "6"/);
  assert.match(nativeFlowSource, /character-skill-smallGuns-effective[\s\S]*?text: "36%"[\s\S]*?text: "26%"/);
  assert.match(nativeFlowSource, /# Confirm the refund[\s\S]*?- stopApp\s*- launchApp/);
  assert.match(packageSource.scripts['test:native:custom-perk-grants'] ?? '', /e2e\/custom-perk-grants-native\.yaml/);
});

test('character editor exposes stable native-test controls for grant reversal checks', () => {
  assert.match(characterSource, /testID=\{`character-special-\$\{k\}-increase`\}/);
  assert.match(characterSource, /testID=\{`character-skill-\$\{sk\}-increase`\}/);
  assert.match(characterSource, /testID=\{`character-skill-\$\{sk\}-effective`\}/);
  assert.match(characterSource, /testID=\{`character-active-perk-\$\{cp\.perkId\}`\}/);
  assert.match(characterSource, /reverseCustomPerkOneTimeGrants\(prev, perkRefundId\)/);
});
