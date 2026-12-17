import assert from 'node:assert/strict';
import test from 'node:test';
import { pinchZoom, wheelZoom, zoomMapAtPoint } from './mapViewportGestures.ts';

const size = { width: 800, height: 600 };
const view = { zoom: 2, x: 70, y: -35 };

function mapPointAt(viewportPoint: { x: number; y: number }, current: typeof view) {
  return {
    x: (viewportPoint.x - size.width / 2 - current.x) / current.zoom,
    y: (viewportPoint.y - size.height / 2 - current.y) / current.zoom,
  };
}

test('cursor-anchored zoom keeps the same map point under the cursor', () => {
  const anchor = { x: 175, y: 420 };
  const before = mapPointAt(anchor, view);
  const after = mapPointAt(anchor, zoomMapAtPoint(view, size, 3.5, anchor));
  assert.ok(Math.abs(before.x - after.x) < 1e-9);
  assert.ok(Math.abs(before.y - after.y) < 1e-9);
});

test('wheel zooms in and out without exceeding viewer limits', () => {
  assert.ok(wheelZoom(view, size, -120, 0.5, 3, { x: 300, y: 200 }).zoom > view.zoom);
  assert.ok(wheelZoom(view, size, 120, 0.5, 3, { x: 300, y: 200 }).zoom < view.zoom);
  assert.equal(wheelZoom(view, size, -100_000, 0.5, 3, { x: 300, y: 200 }).zoom, 3);
  assert.equal(wheelZoom(view, size, 100_000, 0.5, 3, { x: 300, y: 200 }).zoom, 0.5);
});

test('pinch zoom is centered and clamped to the viewer limits', () => {
  const zoomed = pinchZoom(view, size, 100, 180, 0.5, 40);
  assert.equal(zoomed.zoom, 3.6);
  assert.equal(zoomed.x, 126);
  assert.equal(zoomed.y, -63);
  assert.equal(pinchZoom(view, size, 100, 1000, 0.5, 3).zoom, 3);
});
