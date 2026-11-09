import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCameraPhi,
  fitCameraDistance,
  fitCameraDistanceForArea,
  floorTextureLayout,
  initialCameraFocus,
  isCameraOnStandeeFront,
  panCameraFocus,
  pinchCameraDistance,
  RESET_CAMERA_PHI,
  standeeArtworkFrontHeading,
} from '../components/tactical/cameraMath.ts';

test('initial combat camera centers on the active initiative combatant when placed', () => {
  const tokens = [{ characterId: 'first' }, { characterId: 'active' }, { characterId: 'last' }];
  assert.equal(initialCameraFocus(tokens, 'active')?.characterId, 'active');
  assert.equal(initialCameraFocus(tokens, 'off-board')?.characterId, 'first');
  assert.equal(initialCameraFocus([], 'active'), undefined);
});

test('2.5D standee front matches the base arrow direction without moving its center', () => {
  const standee = { x: 3, z: 4 };
  assert.equal(isCameraOnStandeeFront({ x: 3, z: 0 }, standee, 0), true);
  assert.equal(isCameraOnStandeeFront({ x: 3, z: 8 }, standee, 0), false);
  assert.equal(isCameraOnStandeeFront({ x: 7, z: 4 }, standee, 90), true);
  assert.equal(isCameraOnStandeeFront({ x: -1, z: 4 }, standee, 90), false);
  assert.equal(isCameraOnStandeeFront({ x: 3, z: 8 }, standee, 180), true);
  assert.equal(isCameraOnStandeeFront({ x: 3, z: 0 }, standee, 180), false);
  assert.equal(isCameraOnStandeeFront({ x: -1, z: 4 }, standee, 270), true);
  assert.equal(isCameraOnStandeeFront({ x: 7, z: 4 }, standee, 270), false);
});

test('2.5D mirroring follows the standee plane front, not the opposite-facing base arrow', () => {
  const standee = { x: 3, z: 4 };
  assert.equal(standeeArtworkFrontHeading(0), 180);
  assert.equal(standeeArtworkFrontHeading(90), 270);
  assert.equal(standeeArtworkFrontHeading(180), 0);
  assert.equal(isCameraOnStandeeFront({ x: 3, z: 8 }, standee, standeeArtworkFrontHeading(0)), true);
  assert.equal(isCameraOnStandeeFront({ x: 3, z: 0 }, standee, standeeArtworkFrontHeading(0)), false);
});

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

test('uploaded map textures mirror beyond their saved bounds while default terrain repeats off the cell pattern', () => {
  assert.deepEqual(floorTextureLayout(40, 30, 1, true), {
    repeatX: 1, repeatY: 1, offsetX: 0, offsetY: 0, repeats: true, mirrored: true,
  });
  assert.deepEqual(floorTextureLayout(40, 30, 2, true), {
    repeatX: 0.5, repeatY: 0.5, offsetX: 0, offsetY: 0, repeats: true, mirrored: true,
  });
  assert.deepEqual(floorTextureLayout(40, 30, 0.5, true), {
    repeatX: 2, repeatY: 2, offsetX: 0, offsetY: 0, repeats: true, mirrored: true,
  });
  const expanded = floorTextureLayout(60, 30, 1, true, 40, 30);
  assert.equal(expanded.repeatX, 1.5);
  assert.equal(expanded.repeatY, 1);
  assert.equal(expanded.mirrored, true);
  const terrain = floorTextureLayout(108, 52, 1, false);
  assert.equal(terrain.repeats, true);
  assert.equal(terrain.mirrored, false);
  assert.notEqual(terrain.offsetX, 0);
  assert.notEqual(terrain.offsetY, 0);
  assert.equal(terrain.repeatX, 6);
  assert.equal(floorTextureLayout(108, 52, 2, false).repeatX, 3);
});

test('3D panning follows the camera-facing board plane at tilted angles', () => {
  const start = { theta: 0, phi: Math.PI / 2, distance: 20, x: 5, z: 7 };
  const scale = (2 * start.distance * Math.tan(21 * Math.PI / 180) * 100) / 400;
  const straight = panCameraFocus(start, 100, 100, 400);
  assert.ok(Math.abs(straight.x - (start.x - scale)) < 1e-10);
  assert.ok(Math.abs(straight.z - (start.z - scale)) < 1e-10);

  const tilted = panCameraFocus({ ...start, theta: Math.PI / 2, phi: Math.PI / 4 }, 100, 100, 400);
  assert.ok(Math.abs(tilted.z - (start.z + scale)) < 1e-10);
  assert.ok(Math.abs(tilted.x - (start.x - scale / Math.sin(Math.PI / 4))) < 1e-10);
});

test('vertical panning follows the drag while horizontal panning keeps its direction and sensitivity', () => {
  const start = { theta: 0, phi: RESET_CAMERA_PHI, distance: 20, x: 5, z: 7 };
  const scale = (2 * start.distance * Math.tan(21 * Math.PI / 180) * 100) / 400;
  const down = panCameraFocus(start, 0, 100, 400);
  const up = panCameraFocus(start, 0, -100, 400);
  assert.ok(Math.abs(down.x - start.x) < 1e-10);
  assert.ok(Math.abs(down.z - (start.z - scale)) < 1e-10);
  assert.ok(Math.abs(up.z - (start.z + scale)) < 1e-10);

  const right = panCameraFocus(start, 100, 0, 400);
  assert.ok(Math.abs(right.x - (start.x - scale)) < 1e-10);
  assert.ok(Math.abs(right.z - start.z) < 1e-10);

  const tilted = { ...start, theta: 0.73, phi: Math.PI / 4 };
  const tiltedWorldPerPixel = (2 * tilted.distance * Math.tan(21 * Math.PI / 180)) / 400;
  const tiltedScale = tiltedWorldPerPixel * 100;
  for (const dy of [100, -100]) {
    const moved = panCameraFocus(tilted, 0, dy, 400);
    const screenVerticalMotion = (moved.x - tilted.x) * Math.sin(tilted.theta)
      + (moved.z - tilted.z) * Math.cos(tilted.theta);
    assert.ok(screenVerticalMotion * dy < 0, `tilted vertical pan should follow a ${dy > 0 ? 'downward' : 'upward'} drag`);
    assert.ok(Math.abs(screenVerticalMotion + dy * tiltedWorldPerPixel / Math.sin(tilted.phi)) < 1e-10);
  }

  const tiltedRight = panCameraFocus(tilted, 100, 0, 400);
  const screenHorizontalMotion = (tiltedRight.x - tilted.x) * Math.cos(tilted.theta)
    - (tiltedRight.z - tilted.z) * Math.sin(tilted.theta);
  assert.ok(Math.abs(screenHorizontalMotion + tiltedScale) < 1e-10);
});

test('pinching in zooms toward the map and pinching out widens the view within camera limits', () => {
  assert.equal(pinchCameraDistance(20, 100, 200), 10);
  assert.equal(pinchCameraDistance(20, 200, 100), 40);
  assert.equal(pinchCameraDistance(20, 100, 0), 1000);
});
