import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const visualizer = readFileSync(resolve(testDirectory, '../components/CombatVisualizerModal.tsx'), 'utf8');
const context = readFileSync(resolve(testDirectory, '../context/AppContext.tsx'), 'utf8');

test('combat log header can clear saved entries after confirmation', () => {
  assert.match(context, /clearCombatLogEntries: \(\) => void/);
  assert.match(context, /const clearCombatLogEntries = useCallback\(\(\) => \{\s*setState\(s => s\.combatLogEntries\.length \? \{ \.\.\.s, combatLogEntries: \[\] \} : s\);/);
  assert.match(context, /addCombatLogEntry,\s*updateCombatLogEntry,\s*clearCombatLogEntries/);
  assert.match(visualizer, /const clear = \(\) => \{\s*app\.clearCombatLogEntries\(\);\s*setHudLogEntries\(\[\]\);/);
  assert.match(visualizer, /testID="combat-visualizer-clear-log"/);
  assert.match(visualizer, /accessibilityLabel=\{tr\('Clear combat log'\)\}/);
  assert.match(visualizer, /accessibilityState=\{\{ disabled: app\.combatLogEntries\.length === 0 \}\}/);
  assert.match(visualizer, /localizedConfirm\(title, message\)/);
  assert.match(visualizer, /LocalizedAlert\.alert\(title, message, \[/);
  assert.match(visualizer, /testID="combat-visualizer-close-log"/);
  assert.match(visualizer, /app\.combatLogEntries\.length === 0 \? \(\s*<Note>/);
});
