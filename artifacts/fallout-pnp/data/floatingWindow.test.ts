import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  FLOATING_MIN_HEIGHT,
  FLOATING_MIN_WIDTH,
  clampRect,
  defaultFloatingRect,
  dragFloatingRect,
  isFloatingCalculatorEligible,
  maximizedFloatingRect,
  minimizedFloatingRect,
  resizeFloatingRect,
} from './floatingWindow.ts';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const floatingWindowSource = readFileSync(
  resolve(testDirectory, '../components/tactical/FloatingCalculatorWindow.tsx'),
  'utf8',
);
const bounds = { width: 1400, height: 900, top: 60, bottom: 0 };

test('floating calculator is gated to wide, fine-pointer desktop web only', () => {
  const ok = { platform: 'web', width: 1280, finePointer: true, mobileWebLandscape: false };
  assert.equal(isFloatingCalculatorEligible(ok), true);
  assert.equal(isFloatingCalculatorEligible({ ...ok, platform: 'ios' }), false);
  assert.equal(isFloatingCalculatorEligible({ ...ok, platform: 'android' }), false);
  assert.equal(isFloatingCalculatorEligible({ ...ok, width: 899 }), false);
  assert.equal(isFloatingCalculatorEligible({ ...ok, width: 900 }), true);
  assert.equal(isFloatingCalculatorEligible({ ...ok, finePointer: false }), false);
  assert.equal(isFloatingCalculatorEligible({ ...ok, mobileWebLandscape: true }), false);
});

test('drag and resize gestures end on release, lost buttons, or window interruption', () => {
  assert.match(floatingWindowSource, /window\.addEventListener\('pointermove', onMove, \{ capture: true, passive: false \}\)/);
  assert.match(floatingWindowSource, /window\.addEventListener\('pointerup', onPointerEnd, true\)/);
  assert.match(floatingWindowSource, /window\.addEventListener\('pointercancel', onPointerEnd, true\)/);
  assert.match(floatingWindowSource, /window\.addEventListener\('mouseup', onMouseUp, true\)/);
  assert.match(floatingWindowSource, /event\.pointerType === 'mouse' && event\.buttons === 0/);
  assert.match(floatingWindowSource, /window\.addEventListener\('blur', onWindowBlur\)/);
  assert.match(floatingWindowSource, /document\.addEventListener\('visibilitychange', onVisibilityChange\)/);
  assert.match(floatingWindowSource, /window\.removeEventListener\('pointermove', onMove, true\)/);
});

test('dragging stays inside the viewport', () => {
  const start = defaultFloatingRect(bounds);
  const far = dragFloatingRect(start, 5000, 5000, bounds);
  assert.equal(far.x + far.width, bounds.width);
  assert.equal(far.y + far.height, bounds.height);
  const near = dragFloatingRect(start, -5000, -5000, bounds);
  assert.equal(near.x, 0);
  assert.equal(near.y, bounds.top);
});

test('resizing respects min/max and anchors the opposite edge', () => {
  const start = { x: 400, y: 200, width: 500, height: 500 };
  const small = resizeFloatingRect(start, 'se', -2000, -2000, bounds);
  assert.equal(small.width, FLOATING_MIN_WIDTH);
  assert.equal(small.height, FLOATING_MIN_HEIGHT);
  const west = resizeFloatingRect(start, 'w', -100, 0, bounds);
  assert.equal(west.width, 600);
  assert.equal(west.x + west.width, start.x + start.width);
  const huge = resizeFloatingRect(start, 'se', 9000, 9000, bounds);
  assert.ok(huge.x + huge.width <= bounds.width);
  assert.ok(huge.y + huge.height <= bounds.height);
});

test('maximize leaves the HUD strip clear and minimize collapses to a header', () => {
  const max = maximizedFloatingRect(bounds);
  assert.ok(max.y + max.height < bounds.height - 100);
  assert.ok(max.width <= bounds.width);
  const min = minimizedFloatingRect({ x: 5000, y: 5000 }, bounds);
  assert.ok(min.height < 60);
  assert.ok(min.x + min.width <= bounds.width);
  assert.ok(min.y + min.height <= bounds.height);
  const tiny = clampRect({ x: -10, y: -10, width: 10, height: 10 }, bounds);
  assert.equal(tiny.width, FLOATING_MIN_WIDTH);
  assert.equal(tiny.x, 0);
});
