import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const dock = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');
const portrait = readFileSync(resolve(testDirectory, '../components/tactical/CombatantPortrait.tsx'), 'utf8');
const visualizer = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');
const panel = readFileSync(resolve(testDirectory, '../components/tactical/CharacterStatusPanel.tsx'), 'utf8');

test('selected character portrait is enlarged and framed, with Status beneath the name', () => {
  assert.match(dock, /const portraitHeight = portraitCompact \? 42 : desktop \? 62 : landscape \? 46 : compact \? 50 : 64/);
  assert.match(dock, /frameWidth=\{portraitFrameWidth\}/);
  assert.match(portrait, /const radius = portraitFrame \? Math\.max\(4/);

  const name = dock.indexOf('testID="combat-hud-selected-character-name"');
  const status = dock.indexOf('testID="combat-hud-character-status"');
  assert.ok(name >= 0 && status > name);
  assert.match(dock.slice(status), /\{tr\('STATUS'\)\}/);
});

test('character Status opens a floating panel with all injuries and character effect readouts', () => {
  assert.match(visualizer, /'characterStatus'/);
  assert.match(visualizer, /tab === 'characterStatus'[\s\S]*?<CharacterStatusPanel/);
  assert.match(visualizer, /characterStatusPanelOpen=\{tab === 'characterStatus'\}/);
  assert.match(visualizer, /onOpenCharacterStatus=\{\(\) => openTab\('characterStatus'\)\}/);
  assert.match(panel, /testID="combat-visualizer-close-character-status"/);
  assert.match(panel, /accessibilityLabel=\{tr\('Close character status'\)\}/);
  assert.match(visualizer, /tab === 'characterStatus' && \(!selectedId \|\| !hudCharacter \|\| hudCharacter\.vehicle \|\| hudCharacter\.combatDevice\)/);

  for (const required of [
    'combat-visualizer-character-status-panel',
    'combat-visualizer-limb-',
    'combat-visualizer-injury-location-',
    'INJURY STATUS',
    'INJURY_LOCATION_INFO.map',
    'combat-visualizer-unconscious-status',
    'ADDICTION / WITHDRAWAL',
    'formatActiveEffectModifiers',
    'formatArmorProtection',
    'radiationSicknessLabel',
    'combat-visualizer-worn-armor-',
  ]) {
    assert.ok(panel.includes(required), `expected character status panel to include ${required}`);
  }
  assert.match(panel, /definition \? tr\(definition\.name\) : tr\('UNRECOGNIZED STATUS — \{0\}', id\)/,
    'conditions without destination definitions are labeled as unresolved, not as valid names');
});
