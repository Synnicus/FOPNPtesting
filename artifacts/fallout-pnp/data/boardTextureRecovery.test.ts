import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const board2d = readFileSync(resolve(testDirectory, '../components/tactical/BoardCanvas.tsx'), 'utf8');
const board3d = readFileSync(resolve(testDirectory, '../components/tactical/Board3DCanvas.tsx'), 'utf8');

test('2D board images remount and retry when loading stalls, and refresh when the app resumes', () => {
  assert.match(board2d, /function RecoverableSvgImage/);
  assert.match(board2d, /attempts >= 2/);
  assert.match(board2d, /setTimeout\(\(\) =>/);
  assert.match(board2d, /onLoad=\{event =>/);
  assert.match(board2d, /AppState\.addEventListener\('change'/);
  assert.match(board2d, /state === 'active'\) setAssetReloadKey/);
  assert.equal((board2d.match(/<SvgImage\b/g) ?? []).length, 1, 'all board imagery should use the recovery wrapper');
});

test('3D textures retry load failures and rebuild after context restoration or app resume', () => {
  assert.match(board3d, /const retryDelays = \[500, 1500\]/);
  assert.match(board3d, /undefined,\s*retry/);
  assert.match(board3d, /isGlContextLost/);
  assert.match(board3d, /webglcontextlost/);
  assert.match(board3d, /webglcontextrestored/);
  assert.match(board3d, /AppState\.addEventListener\('change'/);
  assert.match(board3d, /buildRef\.current\(runtime\)/);
});
