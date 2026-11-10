import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const dock = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');

test('selected combat controls measure available width and keep rows inside their center column', () => {
  assert.match(dock, /width: hasSelectedCharacter \? '100%' : undefined/);
  assert.equal((dock.match(/style=\{\{ width: '100%', maxWidth: '100%', flexShrink: 1, overflow: 'hidden' \}\}/g) ?? []).length, 1);
  assert.match(dock, /testID="combat-hud-center-controls"[\s\S]*?minWidth: 0[\s\S]*?alignItems: 'stretch'/);
  assert.match(dock, /onLayout=\{event => \{[\s\S]*?setMeasuredCenterControlsWidth/);
  assert.match(dock, /testID="combat-hud-fire-modes"[\s\S]*?flexWrap: 'wrap'/);
  assert.match(dock, /justifyContent: horizontalLayout \? 'center' : 'flex-start'/);
});
