import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSmoothVehicleBody } from '../components/tactical/vehicleSmoothBody.ts';
import { smoothedVehicleOutline } from './vehicleArtworkExtrusion.ts';

const mask = (w: number, h: number) => ({ width: w, height: h, pixels: new Uint8Array(w * h).fill(1) });

test('smoothed outline rounds stepped corners and stays within the mask', () => {
  const m = mask(20, 10);
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3 - y; x++) m.pixels[y * 20 + x] = 0;
  const outline = smoothedVehicleOutline(m)!;
  assert.ok(outline.length > 8);
  assert.ok(outline.every(p => p.x >= 0 && p.x <= 20 && p.y >= 0 && p.y <= 10));
});

test('smooth body builds a bevelled mesh with top, side, front and back overlays', () => {
  const body = buildSmoothVehicleBody(mask(24, 12), 2, 1, 0.5)!;
  assert.ok(body);
  for (const view of ['top', 'left', 'right', 'front', 'back'] as const) assert.ok(body.views[view], view);
  body.body.computeBoundingBox();
  const box = body.body.boundingBox!;
  assert.ok(Math.abs(box.max.y - box.min.y - 0.5) < 0.02);
  assert.ok(box.max.x - box.min.x <= 2.001 && box.max.x - box.min.x > 1.8);
});

test('smooth body rejects empty masks', () => {
  assert.equal(buildSmoothVehicleBody({ width: 4, height: 4, pixels: new Uint8Array(16) }, 1, 1, 1), null);
});
