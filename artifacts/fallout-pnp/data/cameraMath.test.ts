import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCameraPhi,
  fitCameraDistance,
  fitCameraDistanceForArea,
  floorTextureLayout,
  pinchCameraDistance,
  RESET_CAMERA_PHI,
} from '../components/tactical/cameraMath.ts';

test('manual 3D orbit stays short of the top-down singularity; reset has an exact 90 degree pose', () => {
  assert.equal(RESET_CAMERA_PHI, Math.PI / 2);
  assert.ok(clampCameraPhi(Math.PI / 2) < RESET_CAMERA_PHI);
  assert.equal(clampCameraPhi(Math.PI), clampCameraPhi(Math.PI / 2));
  assert.ok(clampCameraPhi(-1) > 0);
});

test('3D camera fit respects viewport aspect and can frame a battle instead of an empty full map', () => {
  const phoneFit = fitCameraDistance(400, 800, 80, 60, 'hex');
  const landscapeFit = fitCameraDistance(800, 400, 80, 60, 'hex');
  assert.ok(phoneFit > landscapeFit);
  assert.ok(fitCameraDistance(400, 800, 20, 20, 'square') > 2.5);
  assert.ok(fitCameraDistanceForArea(400, 800, 12, 12) < phoneFit / 5);
});

test('uploaded 3D map textures stay aligned, while default terrain repeats off the cell pattern', () => {
  assert.deepEqual(floorTextureLayout(40, 30, 1, true), {
    repeatX: 1, repeatY: 1, offsetX: 0, offsetY: 0, repeats: false,
  });
  const terrain = floorTextureLayout(108, 52, 1, false);
  assert.equal(terrain.repeats, true);
  assert.notEqual(terrain.offsetX, 0);
  assert.notEqual(terrain.offsetY, 0);
  assert.equal(terrain.repeatX, 6);
});

test('pinching in zooms toward the map and pinching out widens the view within camera limits', () => {
  assert.equal(pinchCameraDistance(20, 100, 200), 10);
  assert.equal(pinchCameraDistance(20, 200, 100), 40);
  assert.equal(pinchCameraDistance(20, 100, 0), 1000);
});
