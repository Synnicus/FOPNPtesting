import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const panelSource = readFileSync(
  new URL('../components/CustomRulesPanel.tsx', import.meta.url),
  'utf8',
);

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
