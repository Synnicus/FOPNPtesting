import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import {
  createTacticalBoard,
  DEFAULT_TACTICAL_GRID_LINE_WIDTH,
  isTacticalBoard,
} from './tacticalBoard.ts';

const settings = readFileSync(new URL('../components/tactical/SettingsPanel.tsx', import.meta.url), 'utf8');
const board2d = readFileSync(new URL('../components/tactical/BoardCanvas.tsx', import.meta.url), 'utf8');
const board3d = readFileSync(new URL('../components/tactical/Board3DCanvas.tsx', import.meta.url), 'utf8');

test('board grid style defaults and validates without rejecting older campaigns', () => {
  const board = createTacticalBoard();
  assert.equal(board.gridLineWidth, DEFAULT_TACTICAL_GRID_LINE_WIDTH);
  assert.equal(board.gridLineColor, undefined);
  assert.ok(isTacticalBoard(board));

  const { gridLineWidth: _oldWidth, gridLineColor: _oldColor, ...legacyBoard } = board;
  assert.ok(isTacticalBoard(legacyBoard), 'older saved maps without style fields should remain valid');
  assert.ok(isTacticalBoard({ ...board, gridLineWidth: 2.5, gridLineColor: '#aB12fF' }));
  assert.ok(!isTacticalBoard({ ...board, gridLineWidth: 3.1 }));
  assert.ok(!isTacticalBoard({ ...board, gridLineColor: 'red' }));
});

test('map settings control grid style in both board renderers', () => {
  assert.match(settings, /label=\{tr\('GRID LINE WIDTH'\)\}/);
  assert.match(settings, /onChange=\{n => set\(\{ gridLineWidth: n \}\)\}/);
  assert.match(settings, /import \{ ColorControl \} from '\.\/ModelColorPicker';/);
  assert.match(settings, /testID="combat-map-grid-color-wheel"/);
  assert.match(settings, /onChange=\{color => set\(\{ gridLineColor: color \}\)\}/);
  assert.match(settings, /onPress=\{\(\) => set\(\{ gridLineColor: undefined \}\)\}/);
  assert.doesNotMatch(settings, /GRID_LINE_COLORS/);
  assert.match(board2d, /stroke=\{board\.gridLineColor \?\? c\.text\}/);
  assert.match(board2d, /board\.gridLineWidth \?\? DEFAULT_TACTICAL_GRID_LINE_WIDTH/);
  assert.match(board3d, /board\.gridLineColor \?\? fallbackColor/);
  assert.match(board3d, /halfThickness = \(\(board\.gridLineWidth/);
  assert.match(board3d, /new THREE\.Mesh\(geometry, new THREE\.MeshBasicMaterial/);
});

test('3D floor grid renders behind transparent standee artwork', () => {
  assert.match(board3d, /gridLines\.renderOrder = -1/);
  assert.match(board3d, /new THREE\.SpriteMaterial\(\{[\s\S]*?map: texture,[\s\S]*?alphaTest: 0\.08,[\s\S]*?depthTest: true,[\s\S]*?depthWrite: true/);
});

test('grid style controls have translations for every supported non-English locale', () => {
  const translations = JSON.parse(readFileSync(new URL('./locales/grid-style.json', import.meta.url), 'utf8')) as Record<string, Record<string, string>>;
  for (const locale of ['fr', 'it', 'de', 'es-ES', 'es-MX', 'ja', 'pl', 'pt-BR', 'ru', 'zh-Hans', 'zh-Hant']) {
    for (const key of ['GRID LINE WIDTH', 'GRID LINE COLOR', 'Default', 'Grid line color {0}']) {
      assert.ok(translations[locale]?.[key], `${locale} should translate "${key}"`);
      assert.notEqual(translations[locale][key], key, `${locale} should translate "${key}"`);
    }
  }
});
