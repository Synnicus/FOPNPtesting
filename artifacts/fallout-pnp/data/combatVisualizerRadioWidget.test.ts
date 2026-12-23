import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const widget = readFileSync(resolve(testDirectory, '../components/CombatVisualizerRadioWidget.tsx'), 'utf8');
const campaignOptions = readFileSync(resolve(testDirectory, '../components/CampaignOptionsModal.tsx'), 'utf8');
const visualizer = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');
const appContext = readFileSync(resolve(testDirectory, '../context/AppContext.tsx'), 'utf8');

test('radio widget setting is visible only while radio is enabled and precedes device mute', () => {
  const radioVolume = campaignOptions.indexOf('testID="radio-volume"');
  const toggle = campaignOptions.indexOf('testID="combat-visualizer-radio-controls-toggle"');
  const mute = campaignOptions.indexOf('testID="radio-local-mute"');
  assert.ok(radioVolume >= 0 && toggle > radioVolume && mute > toggle);
  assert.match(campaignOptions, /\{musicEnabled && \([\s\S]*?combat-visualizer-radio-controls-toggle/);
});

test('floating radio uses local volume, theme colors, and GM-synced track locks', () => {
  assert.match(visualizer, /<CombatVisualizerRadioWidget topOffset=/);
  assert.match(widget, /!app\.musicEnabled \|\| !app\.combatVisualizerRadioControlsEnabled/);
  assert.match(widget, /app\.setMusicVolume/);
  assert.match(widget, /radio\.canSkip && !syncedWithGm/);
  assert.match(widget, /multiplayer\?\.role === 'player'/);
  assert.match(widget, /useColors\(\)/);
  assert.match(widget, /SYNCED WITH GM RADIO/);
});

test('minimized radio state persists in app context and expands from the visualizer header', () => {
  const radioToggle = visualizer.indexOf('testID="combat-visualizer-radio-expand"');
  const settingsToggle = visualizer.indexOf('testID="combat-visualizer-map-menu"', radioToggle);
  assert.ok(radioToggle >= 0 && settingsToggle > radioToggle);
  assert.match(appContext, /const \[combatVisualizerRadioExpanded, setCombatVisualizerRadioExpanded\] = useState\(true\)/);
  assert.match(appContext, /combatVisualizerRadioExpanded,\s*setCombatVisualizerRadioExpanded/);
  assert.match(visualizer, /onPress=\{\(\) => app\.setCombatVisualizerRadioExpanded\(true\)\}/);
  assert.match(widget, /const expanded = app\.combatVisualizerRadioExpanded/);
  assert.match(widget, /onPress=\{\(\) => app\.setCombatVisualizerRadioExpanded\(false\)\}/);
  assert.match(widget, /pointerEvents="box-none"/);
  assert.doesNotMatch(widget, /PanResponder|combat-visualizer-radio-minimized/);
});
