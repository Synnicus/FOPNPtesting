import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const dock = readFileSync(resolve(testDirectory, '../components/tactical/CombatHudDock.tsx'), 'utf8');

test('selected combat controls use the viewport width and keep horizontal rows clipped to their center column', () => {
  assert.match(dock, /width: hasSelectedCharacter \? '100%' : undefined/);
  assert.equal((dock.match(/style=\{\{ width: '100%', maxWidth: '100%', flexShrink: 1, overflow: 'hidden' \}\}/g) ?? []).length, 2);
  assert.match(dock, /testID="combat-hud-center-controls"[\s\S]*?minWidth: 0[\s\S]*?alignItems: 'stretch'/);
  assert.match(dock, /justifyContent: horizontalLayout \? 'center' : 'flex-start'/);
});
