import assert from 'node:assert/strict';
import test from 'node:test';
import { centerMapOnPoint, pinchZoom, wheelZoom, zoomMapAtPoint } from './mapViewportGestures.ts';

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

test('centering a legend location keeps it at viewport center at the current zoom', () => {
  const mapSize = { width: 1200, height: 700 };
  const point = { x: 830, y: 175 };
  const centered = centerMapOnPoint(view, mapSize, point);
  assert.equal(centered.zoom, view.zoom);
  assert.equal(size.width / 2 + centered.x + (point.x - mapSize.width / 2) * centered.zoom, size.width / 2);
  assert.equal(size.height / 2 + centered.y + (point.y - mapSize.height / 2) * centered.zoom, size.height / 2);
  const zoomed = zoomMapAtPoint(centered, size, 5, { x: size.width / 2, y: size.height / 2 });
  assert.equal(size.width / 2 + zoomed.x + (point.x - mapSize.width / 2) * zoomed.zoom, size.width / 2);
  assert.equal(size.height / 2 + zoomed.y + (point.y - mapSize.height / 2) * zoomed.zoom, size.height / 2);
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
