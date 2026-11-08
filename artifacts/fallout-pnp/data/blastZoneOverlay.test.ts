import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import { buildBlastZoneCellHighlights } from './blastZoneOverlay.ts';

const visualizerSource = readFileSync(new URL('../components/CombatVisualizerModal.tsx', import.meta.url), 'utf8');
const board2dSource = readFileSync(new URL('../components/tactical/BoardCanvas.tsx', import.meta.url), 'utf8');
const board3dSource = readFileSync(new URL('../components/tactical/Board3DCanvas.tsx', import.meta.url), 'utf8');
const combatScreenSource = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

test('51mm mortar hexes use red through 20m and orange from 21–50m', () => {
  const highlights = buildBlastZoneCellHighlights(
    { grid: 'hex', columns: 52, rows: 3, metersPerCell: 1 },
    { q: 0, r: 0 },
    [
      { id: 'inner', minDistance: 0, maxDistance: 20 },
      { id: 'outer', minDistance: 21, maxDistance: 50 },
    ],
    ['red', 'orange'],
  );
  const colorAt = (q: number, r: number) =>
    highlights.find(highlight => highlight.cell.q === q && highlight.cell.r === r);

  assert.equal(colorAt(0, 0)?.color, 'red');
  assert.equal(colorAt(20, 0)?.color, 'red');
  assert.equal(colorAt(21, 0)?.color, 'orange');
  assert.equal(colorAt(50, 0)?.color, 'orange');
  assert.equal(colorAt(51, 0), undefined);
});

test('blast zone cells are shared by the 2D and 3D board renderers', () => {
  assert.match(visualizerSource, /buildBlastZoneCellHighlights\(board, impact, zones, ZONE_COLORS\)/);
  assert.equal(visualizerSource.match(/blastZoneCells=\{displayedBlastZoneCellHighlights\}/g)?.length, 2);
  assert.match(board2dSource, /props\.blastZoneCells/);
  assert.match(board3dSource, /props\.blastZoneCells/);
});

test('selecting a placed mine or trap previews its profile around the selected board token', () => {
  assert.match(combatScreenSource, /deviceBlastProfileIds = useMemo/);
  assert.match(combatScreenSource, /deviceBlastProfileIds=\{deviceBlastProfileIds\}/);
  assert.match(visualizerSource, /p\.deviceBlastProfileIds\?\.\[selectedTokenCharacter\.id\]/);
  assert.match(visualizerSource, /buildBlastZoneCellHighlights\(\s*board,\s*\{\s*q:\s*sel\.q,\s*r:\s*sel\.r\s*\},\s*selectedDeviceBlastZones/);
  assert.match(visualizerSource, /selectedDeviceBlastZoneCellHighlights\.length/);
});

test('no impact or zones produces no board highlight cells', () => {
  const board = { grid: 'hex' as const, columns: 4, rows: 3, metersPerCell: 1 };
  const zones = [{ id: 'inner', minDistance: 0, maxDistance: 2 }];
  assert.deepEqual(buildBlastZoneCellHighlights(board, null, zones, ['red']), []);
  assert.deepEqual(buildBlastZoneCellHighlights(board, { q: 0, r: 0 }, [], ['red']), []);
});
