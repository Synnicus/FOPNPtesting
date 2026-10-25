import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

const combat = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
const board2D = readFileSync(new URL('../components/tactical/BoardCanvas.tsx', import.meta.url), 'utf8');
const board3D = readFileSync(new URL('../components/tactical/Board3DCanvas.tsx', import.meta.url), 'utf8');

test('staged placement checks overlap before moving the combatant to a selected grid cell', () => {
  const onTapStart = combat.indexOf('const onTap =');
  const pendingBranchStart = combat.indexOf('if (pendingPlacement)', onTapStart);
  const pendingBranchEnd = combat.indexOf("if (tab === 'blast'", pendingBranchStart);
  const pendingBranch = combat.slice(pendingBranchStart, pendingBranchEnd);

  assert.ok(onTapStart >= 0 && pendingBranchStart > onTapStart && pendingBranchEnd > pendingBranchStart);
  assert.match(pendingBranch, /boardPlacementBlocker\(destination, board/);
  assert.match(pendingBranch, /setPendingPlacement\(destination\)/);
  assert.match(combat, /const destinationBlocker = token && boardPlacementBlocker/);
  assert.match(combat, /boardPlacementBlocker\(pendingPlacement, board/);
});

test('spawn and token-panel nudges share the centralized full-footprint placement check', () => {
  const spawn = readFileSync(new URL('../components/tactical/SpawnPanel.tsx', import.meta.url), 'utf8');
  const tokenPanel = readFileSync(new URL('../components/tactical/TokenPanel.tsx', import.meta.url), 'utf8');
  assert.match(spawn, /boardPlacementBlocker\(token, props\.board, \{ ignoreCombatants: props\.gm \}\)/);
  assert.match(tokenPanel, /props\.move\(token\.characterId, \{ q: token\.q \+ d\.q, r: token\.r \+ d\.r \}\)/);
  assert.match(combat, /const destinationBlocker = token && boardPlacementBlocker/);
});

test('2D and 3D boards still route drags to placement while taps select grid cells', () => {
  assert.match(board2D, /if \(!g\.moved\) p\.onTap\(toCell\(g\.sx, g\.sy\), g\.hit\)/);
  assert.match(board2D, /p\.onDrop\(g\.hit\.id, toCell\(g\.sx \+ gs\.dx, g\.sy \+ gs\.dy\)\)/);
  assert.match(board3D, /propsRef\.current\.onTap\(cell, hit\)/);
  assert.match(board3D, /propsRef\.current\.onDrop\(state\.hit\.id, cell\)/);
});

test('placement instructions explain clicking and dragging and camera-lock behavior', () => {
  assert.match(combat, /Click a grid cell or drag the preview to position it\. Camera controls are locked until placement is confirmed\./);
});
