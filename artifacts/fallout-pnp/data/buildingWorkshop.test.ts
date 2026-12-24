import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const source = (relativePath: string) => readFileSync(resolve(testDirectory, relativePath), 'utf8');

test('building workshop opens above its parent modal and returns through the library callback', () => {
  const layout = source('../app/_layout.tsx');
  const manager = source('../components/tactical/ObstacleLibraryManager.tsx');
  const editor = source('../components/tactical/BuildingLibraryItemEditor.tsx');

  assert.match(layout, /<BuildingWorkshopProvider>\s*<RootLayoutNav\s*\/>\s*<\/BuildingWorkshopProvider>/);
  assert.match(manager, /resolved\.displayMode === 'building'\)\s*\{\s*openBuildingWorkshop/);
  assert.match(manager, /onOpenBuildingEditor=\{draft => \{\s*setEditingItem\(null\);\s*openBuildingWorkshop/);
  assert.match(manager, /availableProps: props\.library\.items/);
  assert.match(editor, /<Modal[^>]*presentationStyle=\{fullScreen \? 'fullScreen' : 'overFullScreen'\}/);
  assert.match(editor, /SAVE & RETURN/);
  assert.match(editor, /building-workshop-close/);
});

test('building workshop keeps responsive grid editing and reusable props available', () => {
  const editor = source('../components/tactical/BuildingLibraryItemEditor.tsx');

  assert.match(editor, /const isPortrait = screenWidth < 700/);
  assert.match(editor, /onStartShouldSetResponder/);
  assert.match(editor, /onResponderMove/);
  assert.match(editor, /building-prop-search/);
  assert.match(editor, /building-props-clear-floor/);
  assert.match(editor, /panMode=\{cameraPan\}/);
});
