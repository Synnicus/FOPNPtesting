import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const panelSource = readFileSync(
  new URL('../components/CustomRulesPanel.tsx', import.meta.url),
  'utf8',
);
const builderSource = readFileSync(
  new URL('../components/CustomPerkBuilder.tsx', import.meta.url),
  'utf8',
);

test('entering zero removes the selected skill minimum from the perk editor', () => {
  assert.match(
    builderSource,
    /updatePerkSkillMinimum\(skillMins, skill, skillValue\)/,
    'the add button applies zero/removal behavior to the currently selected skill',
  );
  assert.match(
    builderSource,
    /if \(!next\) return;\s*commit\(stats, next\)/,
    'invalid or blank values do not alter the saved requirements',
  );
  assert.match(
    builderSource,
    /Number\.isFinite\(value\) && value > 0/,
    'zero-valued requirements are removed during commit rather than retained',
  );
});

test('editing and reopening a custom perk keeps its HP trigger alongside other conditions', () => {
  assert.match(
    panelSource,
    /setPerkHpBelowPercent\(perk\.conditions\?\.hpBelowPercent === undefined\s*\?\s*''\s*:\s*String\(perk\.conditions\.hpBelowPercent\)\)/,
    'editing a perk reloads the saved HP threshold into the form',
  );
  assert.match(
    panelSource,
    /testID="custom-perk-hp-threshold"[\s\S]*?value=\{perkHpBelowPercent\}[\s\S]*?onChangeText=\{setPerkHpBelowPercent\}/,
    'the HP threshold remains a controlled, independently editable field',
  );
  assert.match(
    panelSource,
    /const hpBelowPercent = perkHpBelowPercent\.trim\(\) === ''[\s\S]*?Number\(perkHpBelowPercent\)/,
    'saving reads the current HP value from the form',
  );
  assert.match(
    panelSource,
    /\.\.\.\(hpBelowPercent !== undefined \? \{ hpBelowPercent \} : \{\}\)/,
    'saving includes the HP threshold with the other selected conditions',
  );
  assert.match(
    panelSource,
    /customPerks\.map\(perk => perk\.id === editingPerkId \? next : perk\)/,
    'saving an edit replaces the matching perk definition',
  );
});

test('retired campaign statuses link saved perks into the editor and back', () => {
  assert.match(
    panelSource,
    /getCampaignStatusReferencingPerks\(status\.id, customPerks\)/,
    'the status manager derives listed perks from the current active custom-perk definitions',
  );
  assert.match(
    panelSource,
    /testID=\{`campaign-status-perk-reference-\$\{status\.id\}-\$\{perk\.id\}`\}[\s\S]*?editPerk\(perk\)/,
    'selecting a listed perk loads it into the editor',
  );
  assert.match(
    panelSource,
    /if \(section === 'statuses'\) setStatusManagerPanelOverride\('perks'\)/,
    'the status manager switches to the custom-perk editor for the selected perk',
  );
  assert.match(
    panelSource,
    /testID="campaign-status-perks-back"[\s\S]*?setStatusManagerPanelOverride\(null\)/,
    'the editor provides navigation back to the live status reference list',
  );
});

test('saved custom perks can be searched and filtered without saving campaign changes', () => {
  assert.match(
    panelSource,
    /testID="custom-perk-search"[\s\S]*?value=\{savedPerkSearch\}[\s\S]*?onChangeText=\{setSavedPerkSearch\}/,
    'the saved-perk name search is controlled by local panel state',
  );
  assert.match(
    panelSource,
    /const filteredSavedPerks = customPerks\.filter\(perk =>[\s\S]*?perk\.name\.toLocaleLowerCase\(\)\.includes\(savedPerkSearch\.trim\(\)\.toLocaleLowerCase\(\)\)[\s\S]*?customPerkHasConditionGroup\(perk, savedPerkConditionFilter\)/,
    'the visible list matches both the perk name and the selected condition group',
  );
  assert.match(
    panelSource,
    /\{ id: 'defender-chem', label: 'Defender chem tags' \}/,
    'the condition filter includes saved chem-tag conditions',
  );
  assert.match(
    panelSource,
    /testID="custom-perk-clear-filters"[\s\S]*?setSavedPerkSearch\(''\)[\s\S]*?setSavedPerkConditionFilter\('all'\)/,
    'clearing filters restores the full list using display-only state',
  );
  assert.match(
    panelSource,
    /\{filteredSavedPerks\.map\(perk => \(/,
    'the saved-perk list renders the filtered results',
  );
});
