import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSmoothVehicleBody, planVehicleLayers } from '../components/tactical/vehicleSmoothBody.ts';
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

test('silhouette views split a tall narrow turret from a low wide hull with flat roofs', () => {
  const art = (w: number, h: number, solid: (x: number, y: number) => boolean) => {
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (solid(x, y)) pixels.set([0, 0, 0, 255], (y * w + x) * 4);
    return { width: w, height: h, pixels };
  };
  // Side: full-length hull in the lower 40%, short turret on top. Front/back: wide hull, narrow turret.
  const side = art(40, 20, (x, y) => y >= 12 || (x >= 15 && x < 25));
  const front = art(20, 20, (x, y) => (y >= 12 ? true : x >= 6 && x < 14));
  const layers = planVehicleLayers({ side, front, back: front });
  assert.equal(layers.length, 2);
  assert.ok(layers[1].width < layers[0].width && layers[1].zEnd - layers[1].zStart < layers[0].zEnd - layers[0].zStart);
  const body = buildSmoothVehicleBody(mask(24, 24), 2, 2, 1, 0.05, { side, front, back: front })!;
  const pos = body.body.getAttribute('position');
  let hullMax = 0, turretMax = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > 0.05 + 0.5) turretMax = Math.max(turretMax, Math.abs(pos.getX(i)));
    if (y < 0.05 + 0.3) hullMax = Math.max(hullMax, Math.abs(pos.getX(i)));
  }
  assert.ok(turretMax < hullMax, `turret ${turretMax} narrower than hull ${hullMax}`);
});

test('hand-tuned layer plans cover every referenced built-in vehicle and keep slabs stacked', async () => {
  const { VEHICLE_LAYER_OVERRIDES } = await import('../components/tactical/vehicleSmoothBody.ts');
  for (const [id, plan] of Object.entries(VEHICLE_LAYER_OVERRIDES)) {
    if (plan === 'single') continue;
    plan.forEach((layer, i) => {
      assert.ok(layer.y1 > layer.y0 && layer.zEnd > layer.zStart && layer.width > 0, `${id} layer ${i} is valid`);
      if (i) assert.equal(layer.y0, plan[i - 1].y1, `${id} layer ${i} sits on the previous layer`);
    });
  }
  assert.equal(VEHICLE_LAYER_OVERRIDES.dune_buggy, 'single');
  const body = buildSmoothVehicleBody(mask(24, 24), 2, 2, 1, 0.05, undefined, VEHICLE_LAYER_OVERRIDES.hot_air_balloon)!;
  assert.ok(body);
});
