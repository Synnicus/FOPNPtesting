import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const characterSource = readFileSync(new URL('../app/(tabs)/characters.tsx', import.meta.url), 'utf8');
const customRulesSource = readFileSync(new URL('../components/CustomRulesPanel.tsx', import.meta.url), 'utf8');
const nativeFlowSource = readFileSync(new URL('../e2e/custom-perk-grants-native.yaml', import.meta.url), 'utf8');
const fixtureSource = readFileSync(new URL('../e2e/create-custom-perk-grant-fixture.mjs', import.meta.url), 'utf8');
const packageSource = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  scripts: Record<string, string>;
};

test('native custom perk grant fixture includes skill and SPECIAL source records', () => {
  assert.match(fixtureSource, /level: 6/);
  assert.match(fixtureSource, /perks: \[\]/);
  assert.match(fixtureSource, /maxRanks: 2/);
  assert.match(fixtureSource, /kind: 'skillBonus', skill: 'smallGuns', value: 10, perRank: true/);
  assert.match(fixtureSource, /kind: 'specialBonus', special: 'strength', value: 1, perRank: false/);
  assert.match(fixtureSource, /application: 'oneTime'/);
  assert.match(fixtureSource, /unspentSkillPoints: 5/);
});

test('native custom perk grant flow refunds one persisted rank and keeps rank-one grants after a second restart', () => {
  assert.match(nativeFlowSource, /character-perk-option-\$\{PERK_ID\}[\s\S]*?character-increase-perk-rank-\$\{PERK_ID\}/);
  assert.match(nativeFlowSource, /character-perk-points-remaining[\s\S]*?text: "2"[\s\S]*?character-active-perk-rank-\$\{PERK_ID\}[\s\S]*?Rank 2\/2[\s\S]*?character-perk-points-remaining[\s\S]*?text: "0"/);
  assert.match(nativeFlowSource, /# The cold restart[\s\S]*?- stopApp\s*- launchApp[\s\S]*?Rank 2\/2[\s\S]*?character-perk-points-remaining[\s\S]*?text: "0"[\s\S]*?character-refund-perk-rank-\$\{PERK_ID\}/);
  assert.match(nativeFlowSource, /character-refund-perk-rank-\$\{PERK_ID\}[\s\S]*?REFUND 1 RANK[\s\S]*?Rank 1\/2[\s\S]*?character-perk-points-remaining[\s\S]*?text: "1"/);
  assert.match(nativeFlowSource, /Rank 1\/2[\s\S]*?character-special-strength-effective[\s\S]*?text: "7"/);
  assert.match(nativeFlowSource, /character-skill-smallGuns-effective[\s\S]*?text: "46%"[\s\S]*?text: "36%"/);
  assert.match(nativeFlowSource, /# Confirm the refund[\s\S]*?- stopApp\s*- launchApp[\s\S]*?Rank 1\/2[\s\S]*?character-perk-points-remaining[\s\S]*?text: "1"/);
  assert.match(packageSource.scripts['test:native:custom-perk-grants'] ?? '', /e2e\/custom-perk-grants-native\.yaml/);
});

test('character editor exposes stable native-test controls for grant reversal checks', () => {
  assert.match(characterSource, /valueTestID="character-perk-points-remaining"/);
  assert.match(characterSource, /testID=\{`character-special-\$\{k\}-increase`\}/);
  assert.match(characterSource, /testID=\{`character-skill-\$\{sk\}-increase`\}/);
  assert.match(characterSource, /testID=\{`character-skill-\$\{sk\}-effective`\}/);
  assert.match(characterSource, /testID=\{`character-active-perk-\$\{cp\.perkId\}`\}/);
  assert.match(characterSource, /reverseCustomPerkOneTimeGrants\(prev, perkRefundId\)/);
});

test('deleted custom perks remain visible and refundable, including partial grant reversal', () => {
  assert.match(characterSource, /customPerkNameSnapshot/);
  assert.match(characterSource, /definition deleted/);
  assert.match(characterSource, /reverseCustomPerkOneTimeGrantsAboveRank\(updated, perkRefundId, targetRank\)/);
  assert.match(characterSource, /onCustomPerkDeleted=\{\(perkId, perkName\)/);
});

test('campaign custom perk manager offers restoration for removed definitions', () => {
  assert.match(customRulesSource, /REMOVED CUSTOM PERKS/);
  assert.match(customRulesSource, /custom-perk-restore-\$\{perk\.id\}/);
  assert.match(customRulesSource, /restoreCustomPerkDefinition\(customPerks, deletedCustomPerks, perk\.id\)/);
});
