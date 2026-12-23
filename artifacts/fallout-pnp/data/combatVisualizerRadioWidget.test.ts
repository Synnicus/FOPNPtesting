import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const widget = readFileSync(resolve(testDirectory, '../components/CombatVisualizerRadioWidget.tsx'), 'utf8');
const campaignOptions = readFileSync(resolve(testDirectory, '../components/CampaignOptionsModal.tsx'), 'utf8');
const visualizer = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');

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

test('expanded controls isolate board gestures and minimized control supports dragging', () => {
  assert.match(widget, /PanResponder\.create/);
  assert.match(widget, /beginPointerDrag/);
  assert.match(widget, /setClampedPosition/);
  assert.match(widget, /pointerEvents="box-none"/);
  assert.match(widget, /combat-visualizer-radio-minimized/);
});
