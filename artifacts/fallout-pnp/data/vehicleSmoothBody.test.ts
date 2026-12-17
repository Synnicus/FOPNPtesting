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

test('silhouette views carve a narrow base and a tall turret into the body', () => {
  const art = (w: number, h: number, solid: (x: number, y: number) => boolean) => {
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (solid(x, y)) pixels.set([0, 0, 0, 255], (y * w + x) * 4);
    return { width: w, height: h, pixels };
  };
  // Side: low hull everywhere, tall block in the middle. Front/back: wide only in the upper half.
  const side = art(40, 20, (x, y) => y >= 14 || (x >= 15 && x < 25));
  const wide = art(20, 20, (x, y) => (y < 10 ? x >= 2 && x < 18 : x >= 8 && x < 12));
  const carved = buildSmoothVehicleBody(mask(24, 24), 2, 2, 1, 0.05, { side, front: wide, back: wide })!;
  const plain = buildSmoothVehicleBody(mask(24, 24), 2, 2, 1)!;
  const pos = carved.body.getAttribute('position');
  let lowMaxX = 0, highMaxX = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < 0.05 + 0.2) lowMaxX = Math.max(lowMaxX, Math.abs(pos.getX(i)));
    if (y > 0.05 + 0.8) highMaxX = Math.max(highMaxX, Math.abs(pos.getX(i)));
  }
  assert.ok(lowMaxX < highMaxX, `base ${lowMaxX} should be narrower than top ${highMaxX}`);
  assert.ok(carved.body.getAttribute('position').count > plain.body.getAttribute('position').count);
});
