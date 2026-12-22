import assert from 'node:assert/strict';
import test from 'node:test';
import UPNG from 'upng-js';
import {
  boardPlaneDimensions, boardPlacementBlocker, boardSightline, boardTokenFor, burstCone, burstConeContainsCell, burstCorridor, cellDistance, cellPoint, createTacticalBoard, createBuildingDefinition,
  type BoardObstacle,
  DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS, DEFAULT_OBSTACLE_HEIGHT_METERS, footprint,
  applyCharacterBoardAppearance, boardAppearanceFromToken, boardAppearancePatchFromTokenPatch,
  effectiveObstacleSupportHeight,
  isBoardImage, isCharacterBoardAppearance, isObstacleImage, isObstacleLibrary, isTacticalBoard, makeBoardToken, movementObstacleOnPath,
  mergeBoardTokenPatch, migratePremadeObstacleHeights, migratePremadeObstacleHeightsInCampaign, nearestObstacleOccupiedCell, pointInBurstCone,
  mergeCharacterBoardAppearance,
  obstacleLibraryItemFor, obstacleLibraryReferencesValidInCampaign, obstacleOccupiedCells,
  obstacleImageDataUri, obstacleLibraryItemAssetBytes,
  nearestObstacleWallEdge, obstacleWallBetweenCells, obstacleArtworkBounds, planDriving, planWalking, pointCell, previewWalking, reachableWalkingCells, facingToward, resolveBoardPickCell,
  resizeObstacleArtwork,
  calculateDrivingSpeedStep, drivingPilotCheck, movementAP,
  tokenObstacleSupportElevation, walkingPathCells,
  MAX_BOARD_ASSET_LENGTH, MAX_OBSTACLE_IMAGE_LENGTH, MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS,
  resolveDrivingVehicleTurn, tokenDistance, vehicleCrashExitPlacements, nextVehiclePathCollision,
} from './tacticalBoard.ts';
import { BUILT_IN_VEHICLES, DEFAULT_PILOT_TERRAIN_ID, spawnVehicleCharacter } from './vehicles.ts';
import { rollVehicleCrashOccupant } from './vehicleCrashRules.ts';
import { createCampaignBundle, parseCampaignFile, restoreCampaignPortraits } from './portableExports.ts';
import {
  buildVehicleExtrusionBuffers,
  createDefaultVehicleArtwork,
  decodeVehicleArtworkDataUri,
  decodeVehicleArtworkDataUriAsync,
  dominantVisibleArtworkColor,
  firstFramePngDataUri,
  inspectDecodedVehicleArtworkTransparency,
  inspectVehicleArtworkTransparency,
  sampleVehicleArtworkMask,
} from './vehicleArtworkExtrusion.ts';
import { sampleBuildingCornerBeamColorAsync } from './buildingGeometry.ts';
import { VEHICLE_TOPDOWN_SILHOUETTES } from './vehicleSilhouettes.ts';
import type { Character, Injury } from '../context/types.ts';

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1iAAAAAASUVORK5CYII=';
const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const twoFrameGif = `data:image/gif;base64,${Buffer.from([
  71, 73, 70, 56, 57, 97, 1, 0, 1, 0, 0x80, 0, 0,
  255, 0, 0, 0, 255, 0,
  0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x44, 0x01, 0,
  0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0x02, 0x02, 0x4c, 0x01, 0,
  0x3b,
]).toString('base64')}`;
const vehicle = BUILT_IN_VEHICLES.find(v => v.topSpeedKph !== null && (v.accelerationKphPerRound ?? 0) >= 10
  && (v.brakingKphPerRound ?? 0) >= 10 && (v.turningRadiusMeters ?? 0) > 0)!;
const driver: Character = { ...spawnVehicleCharacter(vehicle, 'driver'), vehicle: undefined, race: 'human',
  currentAP: 20, type: 'pc', position: 'standing', injuries: [], perks: [] };
const token = makeBoardToken(driver.id, { q: 0, r: 0 });
const board = createTacticalBoard();
const input = { speedKph: 10, maneuver: 'straight' as const, pilotSkill: 75, terrainModifier: 0,
  weatherModifier: 0, night: false, driverAttacked: false, round: 1 };

test('character-owned board appearance restores art and models after a token is recreated', () => {
  const modelDataUri = 'data:model/stl;base64,AAAA';
  const legacyToken = {
    ...makeBoardToken('board-appearance-character', { q: 2, r: 3 }),
    imageDataUri: gif,
    boardArtworkSource: 'characterPortrait' as const,
    extrusionHeight: 1.8,
    artworkModelColor: '#af7832',
    imageScale: 1.5,
    iconZoom: 1.75,
    imageOffsetX: 0.2,
    standeeScaleX: 1.35,
    standeeScaleY: 0.8,
    standeeDirectional: true,
    standeeBillboard: true,
    standeeRotationY: 30,
    modelDataUri,
    modelFormat: 'stl' as const,
    modelName: 'tracked miniature',
    modelScale: 1.2,
    modelOffsetX: -0.15,
    modelOffsetY: 0.2,
    modelOffsetZ: 0.3,
    modelRotationY: 90,
    artworkRotationY: 45,
    modelColor: '#996633',
    baseColor: '#111111',
  };
  const appearance = boardAppearanceFromToken(legacyToken);
  assert.ok(appearance);
  assert.equal(isCharacterBoardAppearance(appearance), true);
  assert.deepEqual(
    boardAppearancePatchFromTokenPatch({ imageDataUri: undefined, modelDataUri: undefined }),
    { imageDataUri: undefined, modelDataUri: undefined },
  );
  assert.deepEqual(
    boardAppearancePatchFromTokenPatch({ extrusionHeight: 1.8, artworkModelColor: '#af7832' }),
    { extrusionHeight: 1.8, artworkModelColor: '#af7832' },
  );
  assert.equal(appearance.iconZoom, 1.75);

  const character = { ...driver, id: legacyToken.characterId, boardAppearance: appearance };
  const recreated = applyCharacterBoardAppearance(
    makeBoardToken(character.id, { q: 8, r: 9 }),
    character,
  );
  assert.equal(isTacticalBoard({ ...board, tokens: [recreated] }), true);
  assert.equal(isTacticalBoard({
    ...board,
    tokens: [{ ...recreated, standeeDirectional: 'yes' as unknown as boolean }],
  }), false);
  assert.equal(recreated.imageDataUri, gif);
  assert.equal(recreated.iconZoom, 1.75);
  assert.equal(recreated.boardArtworkSource, 'characterPortrait');
  assert.equal(recreated.extrusionHeight, 1.8);
  assert.equal(recreated.artworkModelColor, '#af7832');
  assert.equal(recreated.standeeScaleX, 1.35);
  assert.equal(recreated.standeeScaleY, 0.8);
  assert.equal(recreated.standeeDirectional, true);
  assert.equal(recreated.standeeBillboard, true);
  assert.equal(recreated.standeeRotationY, 30);
  assert.equal(recreated.modelDataUri, modelDataUri);
  assert.equal(recreated.modelFormat, 'stl');
  assert.equal(recreated.modelScale, 1.2);
  assert.equal(recreated.modelOffsetX, -0.15);
  assert.equal(recreated.modelOffsetY, 0.2);
  assert.equal(recreated.modelOffsetZ, 0.3);
  assert.equal(recreated.modelRotationY, 90);
  assert.equal(recreated.artworkRotationY, 45);

  const clearedAppearance = mergeCharacterBoardAppearance(appearance, {
    imageDataUri: undefined,
    boardArtworkSource: undefined,
    extrusionHeight: undefined,
    artworkModelColor: undefined,
    modelDataUri: undefined,
    modelFormat: undefined,
    modelName: undefined,
    modelScale: undefined,
    modelOffsetZ: undefined,
    modelRotationY: undefined,
  });
  const clearedToken = applyCharacterBoardAppearance(legacyToken, {
    ...character,
    boardAppearance: clearedAppearance,
  });
  assert.equal(clearedToken.imageDataUri, undefined);
  assert.equal(clearedToken.boardArtworkSource, undefined);
  assert.equal(clearedToken.extrusionHeight, undefined);
  assert.equal(clearedToken.artworkModelColor, undefined);
  assert.equal(clearedToken.modelDataUri, undefined);
  assert.equal(clearedToken.modelFormat, undefined);
  assert.equal(isCharacterBoardAppearance({ ...appearance, modelOffsetX: Infinity }), false);
  assert.equal(isCharacterBoardAppearance({ ...appearance, standeeScaleY: 4.1 }), false);
  assert.equal(isCharacterBoardAppearance({ ...appearance, standeeDirectional: 0 }), false);
  assert.equal(isCharacterBoardAppearance({ ...appearance, standeeBillboard: 'yes' }), false);
  assert.equal(isCharacterBoardAppearance({ ...appearance, standeeRotationY: 3601 }), false);
  assert.equal(isCharacterBoardAppearance({ ...appearance, artworkModelColor: 'red' }), false);
  assert.equal(isCharacterBoardAppearance({ ...appearance, boardArtworkSource: 'other' }), false);
});

test('removing a board model clears only model fields and preserves the character artwork', () => {
  const artwork = twoFrameGif;
  const withArtwork = {
    ...makeBoardToken('character-with-board-art', { q: 3, r: 4 }),
    imageDataUri: artwork,
    imageScale: 1.4,
  };
  const withModel = mergeBoardTokenPatch(withArtwork, {
    modelDataUri: 'data:model/stl;base64,AAAA',
    modelFormat: 'stl',
    modelName: 'custom standee',
    modelScale: 1.2,
  });
  assert.equal(withModel.imageDataUri, artwork, 'adding a model must not replace board artwork');

  const withoutModel = mergeBoardTokenPatch(withModel, {
    modelDataUri: undefined,
    modelFormat: undefined,
    modelName: undefined,
    modelScale: 1,
  });

  assert.equal(withoutModel.imageDataUri, artwork);
  assert.equal(withoutModel.imageScale, 1.4);
  assert.equal(withoutModel.modelDataUri, undefined);
  assert.equal(withoutModel.modelFormat, undefined);
  assert.equal(withoutModel.modelName, undefined);
  assert.equal(withoutModel.modelScale, 1);
  assert.equal(Object.hasOwn(withoutModel, 'modelDataUri'), false);
  assert.equal(Object.hasOwn(withoutModel, 'modelFormat'), false);
  assert.equal(Object.hasOwn(withoutModel, 'modelName'), false);
});

test('dominant visible artwork color ignores transparent pixels and uses the most common color family', () => {
  const color = dominantVisibleArtworkColor({
    width: 4,
    height: 1,
    pixels: new Uint8Array([
      255, 0, 0, 255,
      248, 0, 0, 255,
      0, 0, 255, 255,
      0, 255, 0, 0,
    ]),
  });
  assert.ok(color !== null);
  assert.ok((color >> 16) >= 248);
  assert.equal(color & 0xffff, 0);
  assert.equal(dominantVisibleArtworkColor({
    width: 1,
    height: 1,
    pixels: new Uint8Array([12, 34, 56, 0]),
  }), null);
});

test('character display elevation follows the highest overlapping obstacle surface', () => {
  const characterToken = { ...makeBoardToken('character', { q: 4, r: 4 }), elevation: 0.5 };
  const obstacle = (id: string, q: number, r: number, elevation: number, height: number | undefined) => ({
    id, name: id, q, r, libraryItemId: id, width: 1, length: 1, facing: 0, elevation, height,
  });
  const obstacles = [
    obstacle('low', 4, 4, 1, 1),
    obstacle('high', 4, 4, 2, 2),
    obstacle('elsewhere', 5, 4, 0, 20),
    obstacle('legacy', 4, 4, 50, undefined),
  ];
  assert.equal(tokenObstacleSupportElevation(characterToken, obstacles, 'hex'), 4);
  assert.equal(characterToken.elevation, 0.5, 'display elevation must not mutate the saved token');
});

test('default board is valid, hex-based, and uses manual one-meter hexes', () => {
  assert.equal(board.grid, 'hex'); assert.equal(board.metersPerCell, 1);
  assert.equal(board.removeBases, false);
  assert.equal(board.animateStandeeGifs, false);
  assert.equal(board.cinematicCameraEnabled, false);
  assert.equal(board.pilotTerrainId, DEFAULT_PILOT_TERRAIN_ID);
  assert.ok(isTacticalBoard(board));
  assert.equal(isTacticalBoard({ ...board, pilotTerrainId: 'unknown-terrain' as never }), false);
  assert.equal(isTacticalBoard({ ...board, pilotTerrainId: undefined }), true, 'older saved boards without a Pilot terrain remain valid');
  assert.equal(isTacticalBoard({ ...board, removeBases: 'yes' }), false);
  assert.equal(isTacticalBoard({ ...board, animateStandeeGifs: 'yes' }), false);
  assert.equal(isTacticalBoard({ ...board, cinematicCameraEnabled: 'on' }), false);
  assert.equal(isTacticalBoard({ ...board, tokens: [{ ...token, iconZoom: 4.1 }] }), false);
  assert.equal(isTacticalBoard({
    ...board, backgroundTextureColumns: 40, backgroundTextureRows: 30,
  }), true, 'uploaded map texture bounds remain portable as map dimensions change');
  assert.equal(isTacticalBoard({ ...board, backgroundTextureColumns: 40 }), false,
    'texture bounds must include both dimensions');
  assert.equal(isTacticalBoard({
    ...board, backgroundTextureColumns: 40.5, backgroundTextureRows: 30,
  }), false, 'texture bounds must be whole map cells');
});
test('2D and 3D share the same board bounds for square and staggered hex layouts', () => {
  assert.deepEqual(boardPlaneDimensions(80, 60, 'hex'), {
    width: 80, height: 59 * Math.sqrt(3) / 2 + 1,
  });
  assert.deepEqual(boardPlaneDimensions(80, 60, 'square'), { width: 80, height: 60 });
});

test('pixel/grid transforms round-trip in every quadrant for both grids', () => {
  for (const grid of ['hex', 'square'] as const) for (let q = -7; q <= 7; q++) for (let r = -7; r <= 7; r++) {
    const p = cellPoint({ q, r }, grid, 37);
    assert.deepEqual(pointCell(p.x, p.y, grid, 37), { q, r });
  }
});
test('hex uses axial distance; square supports adjacent diagonal movement', () => {
  assert.equal(cellDistance({ q: 0, r: 0 }, { q: 2, r: 2 }, 'hex'), 4);
  assert.equal(cellDistance({ q: 0, r: 0 }, { q: 2, r: 2 }, 'square'), 2);
});
test('facing bearings use north as zero and clockwise turns on both grids', () => {
  assert.equal(facingToward({ q: 1, r: 1 }, { q: 1, r: 0 }, 'square'), 0);
  assert.equal(facingToward({ q: 1, r: 1 }, { q: 2, r: 1 }, 'square'), 90);
  assert.equal(facingToward({ q: 1, r: 1 }, { q: 1, r: 2 }, 'square'), 180);
  assert.equal(facingToward({ q: 1, r: 1 }, { q: 0, r: 1 }, 'square'), 270);
  assert.equal(facingToward({ q: 0, r: 0 }, { q: 0, r: 0 }, 'hex'), null);
});
test('reachable movement cells account for AP, board bounds, and movement blockers', () => {
  const smallBoard = {
    ...board, grid: 'square' as const, columns: 6, rows: 6,
    obstacles: [{
      id: 'wall', name: 'Wall', q: 2, r: 1, width: 1, length: 1, facing: 0,
      blocksMovement: true, imageDataUri: png,
    }],
  };
  const start = makeBoardToken(driver.id, { q: 1, r: 1 });
  const reachable = reachableWalkingCells({ ...driver, currentAP: 1 }, start, smallBoard, '1:driver');
  assert.ok(reachable.some(cell => cell.q === 1 && cell.r === 2));
  assert.ok(!reachable.some(cell => cell.q === 2 && cell.r === 1), 'a blocking obstacle cell is never reachable');
  assert.ok(!reachable.some(cell => cell.q === 3 && cell.r === 1), 'movement cannot pass through a blocking obstacle');
  assert.ok(!reachable.some(cell => cell.q === 4 && cell.r === 1), 'cells beyond the AP range are excluded');
});
test('movement preview paths stay adjacent and end at the hovered grid cell', () => {
  for (const grid of ['hex', 'square'] as const) {
    const start = { q: -2, r: 1 }, end = { q: 5, r: -3 };
    const cells = walkingPathCells(start, end, grid);
    assert.equal(cells.length, cellDistance(start, end, grid));
    assert.deepEqual(cells.at(-1), end);
    let prior = start;
    for (const cell of cells) {
      assert.equal(cellDistance(prior, cell, grid), 1);
      prior = cell;
    }
  }
  assert.deepEqual(walkingPathCells(token, token, 'hex'), []);
});
test('legacy vehicle dimensions size its art without changing its one-cell position or range', () => {
  const big = { ...makeBoardToken('v', { q: 4, r: 0 }, true), width: 3, length: 1 };
  assert.deepEqual(footprint(big, 'hex'), [{ q: 4, r: 0 }]);
  assert.equal(tokenDistance(token, big, { ...board, metersPerCell: 5 }), 20);
  assert.equal(isTacticalBoard({ ...board, tokens: [big] }), true,
    'older campaign records with multi-cell dimensions remain valid');
});
test('hex shot distance uses the straight line length in hex-width meters', () => {
  const source = makeBoardToken('source', { q: 0, r: 0 });
  const target = makeBoardToken('target', { q: 4, r: -2 });
  assert.equal(tokenDistance(source, target, { ...board, grid: 'hex', metersPerCell: 1 }), 3.5);
  assert.equal(tokenDistance(source, target, { ...board, grid: 'hex', metersPerCell: 2 }), 6.9);
  assert.equal(tokenDistance(source, target, { ...board, grid: 'square', metersPerCell: 1 }), 4,
    'square-grid distance retains its existing Chebyshev cell measurement');
});
test('passenger location is inherited from the assigned vehicle', () => {
  const v = { ...spawnVehicleCharacter(vehicle, 'vehicle'), vehicleCrew: { pilotCharacterId: 'driver' } };
  const vt = makeBoardToken(v.id, { q: 9, r: 8 }, true);
  const b = { ...board, tokens: [token, vt] };
  assert.equal(boardTokenFor('driver', b, [driver, v]), vt);
  assert.equal(boardTokenFor('driver', b, [driver, { ...v, vehicleCrew: {} }]), token);
});
test('walking charges AP for posture, terrain and meters, not displayed cells', () => {
  assert.equal(planWalking(driver, token, { q: 3, r: 0 }, board, '1:driver').cost, 3);
  assert.equal(planWalking({ ...driver, position: 'crouching' }, token, { q: 3, r: 0 }, board, '1:driver').cost, 6);
  assert.equal(planWalking({ ...driver, position: 'prone' }, token, { q: 2, r: 0 }, board, '1:driver').cost, 8);
  assert.equal(planWalking(driver, token, { q: 1, r: 0 }, { ...board, metersPerCell: 5, movementTerrain: 2 }, '1:driver').cost, 10);
  const difficultTerrainBoard = {
    ...board,
    obstacles: [{
      id: 'difficult', name: 'Broken ground', q: 1, r: 0, width: 1, length: 1, facing: 0,
      imageDataUri: png, difficultTerrain: true,
    }],
  };
  assert.equal(planWalking(driver, token, { q: 2, r: 0 }, difficultTerrainBoard, '1:driver').cost, 3);
  assert.equal(previewWalking(driver, token, { q: 2, r: 0 }, difficultTerrainBoard, '1:driver').cost, 3);
  assert.throws(() => planWalking({ ...driver, currentAP: 1 }, token, { q: 2, r: 0 }, board, '1:driver'), /AP/);
});
test('movement preview exposes AP cost and an unaffordable destination without mutating the token', () => {
  const preview = previewWalking({ ...driver, currentAP: 2 }, token, { q: 4, r: 0 }, board, '1:driver');
  assert.equal(preview.cost, 4);
  assert.match(preview.error ?? '', /requires 4 AP/);
  assert.deepEqual(token, makeBoardToken(driver.id, { q: 0, r: 0 }));
  assert.deepEqual(preview.cells.at(-1), { q: 4, r: 0 });
});
test('obstacles stay visual-only by default and movement blocking uses the selected grid geometry', () => {
  const wall = { id: 'wall', name: 'Wall', q: 2, r: 0, width: 1, length: 1, facing: 0, imageDataUri: png };
  for (const grid of ['hex', 'square'] as const) {
    const b = { ...board, grid, obstacles: [{ ...wall, blocksMovement: true }] };
    const path = walkingPathCells({ q: 0, r: 0 }, { q: 4, r: 0 }, grid);
    assert.equal(movementObstacleOnPath(token, path, b)?.id, 'wall');
    const preview = previewWalking(driver, token, { q: 4, r: 0 }, b, '1:driver');
    assert.match(preview.error ?? '', /blocked by Wall/);
    assert.equal(movementObstacleOnPath(token, path, { ...b, obstacles: [wall] }), undefined,
      'missing legacy rule flags remain visual-only');
  }
});
test('vertical obstacles block crossing their edge while leaving both neighboring cells occupiable', () => {
  const wall = {
    id: 'vertical-wall', name: 'Junk wall', q: 0, r: 0, width: 1, length: 1, facing: 0,
    imageDataUri: png, displayMode: 'vertical' as const, wallEdge: 0, thickness: 0.15,
    blocksMovement: true, blocksSight: true,
  };
  const source = makeBoardToken('wall-source', { q: 0, r: 0 });
  const target = makeBoardToken('wall-target', { q: 1, r: 0 });
  const b = { ...createTacticalBoard(), grid: 'hex' as const, tokens: [source, target], obstacles: [wall] };

  assert.equal(boardPlacementBlocker(source, b), undefined);
  assert.equal(boardPlacementBlocker(target, b), undefined);
  assert.equal(movementObstacleOnPath(source, [{ q: 1, r: 0 }], b)?.id, wall.id);
  assert.equal(boardSightline(source, target, b).clear, false);
  assert.equal(obstacleWallBetweenCells(wall, source, target, 'hex'), true);
  assert.equal(nearestObstacleWallEdge({ q: 0, r: 0 }, { x: 0.5, y: 0 }, 'hex'), 0);
  assert.equal(nearestObstacleWallEdge({ q: 0, r: 0 }, { x: 0, y: -0.5 }, 'square'), 0);
});
test('obstacle geometry supports explicit rotated occupied cells and rejects invalid definitions', () => {
  const custom = {
    id: 'custom', name: 'L wall', q: 8, r: 9, width: 3, length: 3, facing: 90, imageDataUri: png,
    occupiedCells: [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 1, r: 1 }],
  };
  assert.deepEqual(obstacleOccupiedCells(custom, 'square'), [{ q: 8, r: 9 }, { q: 8, r: 10 }, { q: 7, r: 10 }]);
  assert.equal(isTacticalBoard({ ...board, obstacles: [custom] }), true);
  assert.equal(isTacticalBoard({ ...board, obstacles: [{ ...custom, occupiedCells: [] }] }), false);
  assert.equal(isTacticalBoard({ ...board, obstacles: [{ ...custom, blocksSight: 'yes' }] }), false);
  assert.equal(isTacticalBoard({ ...board, obstacles: [{ ...custom, height: 101 }] }), false);
  assert.equal(isTacticalBoard({ ...board, obstacles: [{ ...custom, elevation: -101 }] }), false);
  assert.equal(isTacticalBoard({ ...board, tokens: [{ ...token, elevation: 101 }] }), false);
});
test('obstacle width and length size artwork but default affected geometry stays on its anchor hex', () => {
  const wide = { id: 'wide', name: 'Wide barrier', q: 8, r: 9, width: 4, length: 2, facing: 45, imageDataUri: png };
  assert.deepEqual(obstacleOccupiedCells(wide, 'square'), [{ q: 8, r: 9 }]);
  assert.deepEqual(obstacleOccupiedCells({ ...wide, width: 1, length: 1 }, 'square'), [{ q: 8, r: 9 }]);
  assert.deepEqual(obstacleOccupiedCells({
    ...wide,
    occupiedCells: [{ q: 0, r: 0 }, { q: 1, r: 0 }],
  }, 'square'), [{ q: 8, r: 9 }, { q: 9, r: 10 }]);
});

test('obstacle artwork bounds stay centered on the anchor for even and odd dimensions', () => {
  assert.deepEqual(obstacleArtworkBounds({ width: 2, length: 2 }, 40), {
    x: -40, y: -40, width: 80, height: 80,
  });
  assert.deepEqual(obstacleArtworkBounds({ width: 3, length: 1 }, 40), {
    x: -60, y: -20, width: 120, height: 40,
  });
});
test('built-in obstacle support height matches its default 3D artwork, including legacy placements', () => {
  assert.equal(DEFAULT_OBSTACLE_HEIGHT_METERS, DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS);
  assert.equal(DEFAULT_OBSTACLE_HEIGHT_METERS, 0.625, 'new obstacle defaults are half the former 1.25 m spawn height');
  const presetIds = [
    'preset-cracked-boulder',
    'preset-rock-formation',
    'preset-junk-pile',
    'preset-junk-fence',
  ];
  const boardWithLegacyBoulder = {
    ...board,
    obstacles: presetIds.map((libraryItemId, index) => ({
      id: `obstacle-${index}`, libraryItemId, name: 'Obstacle',
      q: 5 + index, r: 3, width: 2, length: 2, facing: 0, height: 2,
    })),
  };
  const migrated = migratePremadeObstacleHeights(boardWithLegacyBoulder);
  for (const obstacle of migrated.obstacles) {
    assert.equal(obstacle.height, DEFAULT_OBSTACLE_HEIGHT_METERS);
    assert.equal(obstacle.extrusionHeight, DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS);
  }
  assert.equal(migratePremadeObstacleHeights(migrated), migrated, 'migration is idempotent');
  const explicitlyCustomized = {
    ...board,
    obstacles: [{ ...boardWithLegacyBoulder.obstacles[0], extrusionHeight: 1.8 }],
  };
  assert.equal(migratePremadeObstacleHeights(explicitlyCustomized), explicitlyCustomized);
});
test('library obstacle support height follows the visual height unless custom support is enabled', () => {
  assert.equal(effectiveObstacleSupportHeight(0.625, false, 1.25), 0.625);
  assert.equal(effectiveObstacleSupportHeight(0.625, true, 1.25), 1.25);
});
test('importing and reloading a campaign migrates all legacy preset heights once and preserves custom display height', () => {
  const presetIds = [
    'preset-cracked-boulder',
    'preset-rock-formation',
    'preset-junk-pile',
    'preset-junk-fence',
  ];
  const legacyBoardForMap = (mapId: string, customDisplayHeight: number) => ({
    ...board,
    tokens: [makeBoardToken(driver.id, { q: 5, r: 3 })],
    obstacles: [
      ...presetIds.map((libraryItemId, index) => ({
        id: `${mapId}-legacy-obstacle-${index}`, libraryItemId, name: `Legacy obstacle ${index}`,
        q: 5 + index, r: 3, width: 2, length: 2, facing: 0, height: 2,
      })),
      {
        id: `${mapId}-custom-height-obstacle`, libraryItemId: presetIds[0], name: 'Custom display height',
        q: 10, r: 3, width: 2, length: 2, facing: 0, height: 2, extrusionHeight: customDisplayHeight,
      },
      {
        id: `${mapId}-remote-high-obstacle`, libraryItemId: presetIds[0], name: 'Remote high obstacle',
        q: 40, r: 30, width: 1, length: 1, facing: 0, height: 5, extrusionHeight: 5,
      },
    ],
  });
  const legacyBoard = legacyBoardForMap('active-map', 1.8);
  const maps = [
    { id: 'active-map', name: 'Battlefield', board: legacyBoard, crewLinks: {} },
    { id: 'inactive-map-one', name: 'Ruins', board: legacyBoardForMap('inactive-one', 2.4), crewLinks: {} },
    { id: 'inactive-map-two', name: 'Outpost', board: legacyBoardForMap('inactive-two', 3.1), crewLinks: {} },
  ];
  const obstacleLibrary = {
    items: presetIds.map(id => ({ id, name: id, imageDataUri: png, width: 2, length: 2 })),
    removedPresetIds: [],
  };
  const bundle = createCampaignBundle({
    campaignName: 'Legacy obstacle campaign',
    tacticalBoard: legacyBoard,
    tacticalMaps: maps,
    activeTacticalMapId: 'active-map',
    obstacleLibrary,
    characters: [{
      ...driver,
      boardAppearance: {
        imageDataUri: gif,
        imageScale: 1.4,
        modelDataUri: 'data:model/stl;base64,AAAA',
        modelFormat: 'stl',
        modelName: 'saved board miniature',
      },
    }],
    customWeapons: [],
    customArmor: [],
    customBestiaryTemplates: [],
    initiativeEntries: [],
    currentRound: 1,
    combatActive: false,
    activeEntryId: null,
  }, []);
  const imported = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(imported.ok);
  if (!imported.ok || imported.source !== 'portable') {
    return assert.fail('Expected the legacy campaign to import as a portable bundle');
  }

  const normalizeCampaignBoards = (state: typeof imported.bundle.state) => {
    const migrated = migratePremadeObstacleHeightsInCampaign(
      state.tacticalBoard!,
      state.tacticalMaps ?? null,
    );
    return {
      ...state,
      tacticalBoard: migrated.tacticalBoard,
      ...(migrated.tacticalMaps ? { tacticalMaps: migrated.tacticalMaps } : {}),
    };
  };
  const importedState = normalizeCampaignBoards(imported.bundle.state);
  const saved = createCampaignBundle(importedState, []);
  const reloaded = parseCampaignFile(JSON.stringify(saved));
  assert.ok(reloaded.ok);
  if (!reloaded.ok || reloaded.source !== 'portable') {
    return assert.fail('Expected the saved campaign to reload as a portable bundle');
  }
  const reloadedState = normalizeCampaignBoards(reloaded.bundle.state);
  assert.deepEqual(reloadedState.characters[0].boardAppearance, {
    imageDataUri: gif,
    imageScale: 1.4,
    modelDataUri: 'data:model/stl;base64,AAAA',
    modelFormat: 'stl',
    modelName: 'saved board miniature',
  });

  const customizedDisplayHeights = new Map([
    ['active-map', 1.8],
    ['inactive-map-one', 2.4],
    ['inactive-map-two', 3.1],
  ]);
  const migratedMapIds = new Set<string>();
  for (const map of reloadedState.tacticalMaps!) {
    migratedMapIds.add(map.id);
    for (const obstacle of map.board.obstacles.slice(0, presetIds.length)) {
      assert.equal(obstacle.height, DEFAULT_OBSTACLE_HEIGHT_METERS, `${map.id}: legacy support height migrated`);
      assert.equal(obstacle.extrusionHeight, DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
        `${map.id}: legacy display height migrated`);
    }
    const customized = map.board.obstacles[presetIds.length];
    assert.equal(customized.height, 2, `${map.id}: customized support height remains unchanged`);
    assert.equal(customized.extrusionHeight, customizedDisplayHeights.get(map.id),
      `${map.id}: customized display height remains unchanged`);
  }
  assert.deepEqual(migratedMapIds, new Set(['active-map', 'inactive-map-one', 'inactive-map-two']),
    'the active map and every inactive map were checked');
  const activeMap = reloadedState.tacticalMaps!.find(map => map.id === 'active-map')!;
  const characterToken = activeMap.board.tokens.find(item => item.characterId === driver.id)!;
  const migratedObstacle = activeMap.board.obstacles[0];
  assert.deepEqual(
    { q: characterToken.q, r: characterToken.r },
    { q: migratedObstacle.q, r: migratedObstacle.r },
    'the imported character remains on the migrated legacy obstacle cell',
  );
  assert.equal(migratedObstacle.height, migratedObstacle.extrusionHeight,
    'the migrated support height matches the visible obstacle height');
  assert.equal(
    tokenObstacleSupportElevation(characterToken, activeMap.board.obstacles, activeMap.board.grid),
    (migratedObstacle.elevation ?? 0) + migratedObstacle.extrusionHeight!,
    'the imported character stands on the migrated visible obstacle surface, ignoring taller obstacles elsewhere',
  );
  for (const targetBoard of [reloadedState.tacticalBoard]) {
    for (const obstacle of targetBoard.obstacles.slice(0, presetIds.length)) {
      assert.equal(obstacle.height, DEFAULT_OBSTACLE_HEIGHT_METERS);
      assert.equal(obstacle.extrusionHeight, DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS);
    }
    const customized = targetBoard.obstacles[presetIds.length];
    assert.equal(customized.height, 2, 'an explicitly authored support height remains unchanged');
    assert.equal(customized.extrusionHeight, 1.8, 'an explicitly authored display height remains unchanged');
  }
  assert.equal(
    migratePremadeObstacleHeightsInCampaign(reloadedState.tacticalBoard!, reloadedState.tacticalMaps!).tacticalBoard,
    reloadedState.tacticalBoard,
    'a second normalization does not rewrite the already-migrated active board',
  );
  const secondNormalization = migratePremadeObstacleHeightsInCampaign(
    reloadedState.tacticalBoard!, reloadedState.tacticalMaps!,
  );
  assert.deepEqual(secondNormalization.tacticalMaps, reloadedState.tacticalMaps,
    'a second normalization leaves every already-migrated map unchanged');
});
test('raised obstacle art does not capture clicks on neighboring open ground cells', () => {
  const obstacle = {
    id: 'wide', name: 'Wide obstacle', q: 4, r: 3, width: 2, length: 1, facing: 0,
    occupiedCells: [{ q: 0, r: 0 }, { q: 1, r: 0 }],
  };
  const target = { q: 5, r: 3 };
  const raisedHitPoint = cellPoint(target, 'hex', 1);
  assert.deepEqual(nearestObstacleOccupiedCell(obstacle, raisedHitPoint, 'hex'), target);
  const boardWithObstacle = { ...board, obstacles: [obstacle] };
  const groundProjection = cellPoint(target, 'hex', 1);
  assert.deepEqual(resolveBoardPickCell(
    boardWithObstacle, { kind: 'obstacle', id: obstacle.id }, raisedHitPoint, groundProjection,
  ), target);
  const openNeighbor = { q: 5, r: 4 };
  assert.deepEqual(resolveBoardPickCell(
    boardWithObstacle,
    { kind: 'obstacle', id: obstacle.id },
    cellPoint(obstacle, 'hex', 1),
    cellPoint(openNeighbor, 'hex', 1),
  ), openNeighbor, 'a raised visual hit must not snap a free ground cell onto the obstacle');
  assert.deepEqual(resolveBoardPickCell(
    boardWithObstacle,
    { kind: 'obstacle', id: obstacle.id },
    cellPoint(target, 'hex', 1),
    cellPoint(openNeighbor, 'hex', 1),
    1,
    true,
  ), target, 'a direct hit on raised artwork should resolve to its occupied hex');
  const singleAnchorArtwork = {
    id: 'rotated-wide-artwork',
    name: 'Rotated wide artwork',
    q: 4,
    r: 3,
    width: 2,
    length: 1,
    facing: 30,
  };
  assert.deepEqual(resolveBoardPickCell(
    { ...board, obstacles: [singleAnchorArtwork] },
    { kind: 'obstacle', id: singleAnchorArtwork.id },
    cellPoint({ q: 5, r: 3 }, 'hex', 1),
    cellPoint({ q: 5, r: 4 }, 'hex', 1),
    1,
    true,
  ), { q: singleAnchorArtwork.q, r: singleAnchorArtwork.r },
  'a visible overhang from rotated artwork should snap back to its single anchor hex');
  const visualOnly = { ...obstacle, q: 8, r: 8, width: 4, length: 3, occupiedCells: undefined };
  const visualOnlyOpenCell = { q: 9, r: 8 };
  assert.deepEqual(resolveBoardPickCell(
    { ...board, obstacles: [visualOnly] },
    { kind: 'obstacle', id: visualOnly.id },
    cellPoint(visualOnly, 'hex', 1),
    cellPoint(visualOnlyOpenCell, 'hex', 1),
  ), visualOnlyOpenCell, 'artwork dimensions do not expand the obstacle picking footprint');
  const token = makeBoardToken('selected-token', { q: 2, r: 2 });
  assert.deepEqual(resolveBoardPickCell(
    { ...board, tokens: [token] }, { kind: 'token', id: token.characterId }, raisedHitPoint, cellPoint({ q: 8, r: 9 }, 'hex', 1),
  ), { q: token.q, r: token.r });
});
test('resizing obstacle artwork preserves authored affected hexes and tactical rules', () => {
  const obstacle = {
    id: 'resizable-authored-footprint',
    name: 'Authored footprint',
    q: 4,
    r: 3,
    width: 1,
    length: 1,
    facing: 0,
    occupiedCells: [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 1, r: 1 }],
    blocksMovement: true,
    blocksSight: true,
    providesCover: true,
  };
  const originalCells = obstacle.occupiedCells.map(cell => ({ ...cell }));
  const originalWorldCells = obstacleOccupiedCells(obstacle, 'square');
  const rules = {
    blocksMovement: obstacle.blocksMovement,
    blocksSight: obstacle.blocksSight,
    providesCover: obstacle.providesCover,
  };
  const wider = resizeObstacleArtwork(obstacle, { width: 5, length: obstacle.length });
  const resized = resizeObstacleArtwork(wider, { width: wider.width, length: 4 });

  assert.deepEqual(resized.occupiedCells, originalCells);
  assert.notEqual(resized.occupiedCells, obstacle.occupiedCells,
    'the resize should retain authored values without sharing a mutable cell array');
  assert.deepEqual(obstacleOccupiedCells(resized, 'square'), originalWorldCells,
    'the cells used for movement, sight, and cover should not follow artwork dimensions');
  assert.deepEqual({
    blocksMovement: resized.blocksMovement,
    blocksSight: resized.blocksSight,
    providesCover: resized.providesCover,
  }, rules);
  assert.equal(resized.width, 5);
  assert.equal(resized.length, 4);

  const placedObstacle = { ...resized, q: 3, r: 2 };
  const rulesBoard = { ...board, grid: 'square' as const, obstacles: [placedObstacle] };
  assert.deepEqual(boardPlacementBlocker(makeBoardToken('footprint-movement-check', { q: 4, r: 2 }), rulesBoard),
    { kind: 'obstacle', id: obstacle.id, name: obstacle.name },
    'movement blocking should still apply to an authored non-anchor cell');
  const source = makeBoardToken('footprint-sight-source', { q: 0, r: 2 });
  const target = makeBoardToken('footprint-sight-target', { q: 6, r: 2 });
  assert.deepEqual(boardSightline(source, target, rulesBoard).blockingObstacleIds, [obstacle.id],
    'line of sight should still use the authored cells after artwork resizing');
  assert.deepEqual(boardSightline(source, target, {
    ...rulesBoard,
    obstacles: [{ ...placedObstacle, blocksSight: false }],
  }).coverObstacleIds, [obstacle.id],
  'cover should still use the authored cells after artwork resizing');
});
test('sight lines honor blocking, cover remains advisory, and unflagged images do not block', () => {
  const source = makeBoardToken('source', { q: 0, r: 2 });
  const target = makeBoardToken('target', { q: 6, r: 2 });
  const wall = { id: 'wall', name: 'Junk fence', q: 3, r: 2, width: 1, length: 1, facing: 0, imageDataUri: png };
  const b = { ...board, grid: 'square' as const, obstacles: [{ ...wall, blocksSight: true }] };
  assert.equal(boardSightline(source, target, b).clear, false);
  assert.deepEqual(boardSightline(source, target, b).blockingObstacleIds, ['wall']);
  const coverOnly = { ...wall, blocksSight: false, providesCover: true };
  const result = boardSightline(source, target, { ...b, obstacles: [coverOnly] });
  assert.equal(result.clear, true);
  assert.deepEqual(result.coverObstacleIds, ['wall']);
  assert.equal(boardSightline(source, target, { ...b, obstacles: [wall] }).cells.length > 2, true);
  assert.equal(boardSightline(source, target, { ...b, obstacles: [wall] }).clear, true,
    'legacy obstacles without rules remain visual-only');
});
test('sight lines use authored obstacle height and elevation with elevated tokens', () => {
  const source = makeBoardToken('source', { q: 0, r: 2 });
  const target = makeBoardToken('target', { q: 6, r: 2 });
  const obstacle = {
    id: 'low-cover', name: 'Low cover', q: 3, r: 2, width: 1, length: 1, facing: 0,
    imageDataUri: png, blocksSight: true,
  };
  const sight = (height: number, elevation = 0, sourceElevation = 0, targetElevation = 0) => boardSightline(
    { ...source, elevation: sourceElevation },
    { ...target, elevation: targetElevation },
    { ...board, grid: 'square', obstacles: [{ ...obstacle, height, elevation }] },
  );

  assert.equal(sight(1).clear, true, 'low cover below eye height can be seen over');
  assert.equal(sight(2).clear, false, 'obstacles crossing eye height block sight');
  assert.equal(sight(4, 0, 3, 3).clear, true, 'elevated source and target see over a lower obstacle');
  assert.equal(sight(2, 3).clear, true, 'a raised obstacle above the sightline does not block');
  assert.equal(boardSightline(source, target, {
    ...board, grid: 'square', obstacles: [obstacle],
  }).clear, false, 'legacy sight blockers without an authored height remain full blockers');
});
test('building perimeters block movement except at explicit passable doorways', () => {
  const transparentTexture = `data:image/png;base64,${Buffer.from(
    UPNG.encode([new Uint8Array([0, 0, 0, 0]).buffer], 1, 1, 0),
  ).toString('base64')}`;
  const building = {
    id: 'building-wall', name: 'Test building', q: 0, r: 0, width: 4, length: 4, facing: 0,
    displayMode: 'building' as const, height: 3, blocksMovement: true,
    imageDataUri: transparentTexture,
    doorwaySide: 'west' as const, doorwayWidth: 1, doorwayHeight: 2,
  };
  const boardWith = (obstacle: BoardObstacle) => ({
    ...board, grid: 'square' as const, metersPerCell: 1, obstacles: [obstacle],
  });

  assert.equal(movementObstacleOnPath(
    makeBoardToken('door-approach', { q: -3, r: 0 }),
    [{ q: -2, r: 0 }, { q: -1, r: 0 }],
    boardWith(building),
  ), undefined, 'an explicit west doorway allows movement through the perimeter');
  assert.equal(movementObstacleOnPath(
    makeBoardToken('wall-approach', { q: 0, r: -3 }),
    [{ q: 0, r: -2 }, { q: 0, r: -1 }],
    boardWith(building),
  )?.id, 'building-wall', 'a doorway on one side does not open another wall');
  const encodedTexture = Buffer.from(transparentTexture.split(',')[1], 'base64');
  const decodedTexture = new Uint8Array(encodedTexture.byteLength);
  decodedTexture.set(encodedTexture);
  assert.equal(new Uint8Array(UPNG.toRGBA8(UPNG.decode(decodedTexture.buffer))[0])[3], 0,
    'the building artwork used in this check contains a fully transparent pixel');
  assert.equal(movementObstacleOnPath(
    makeBoardToken('closed-door-approach', { q: -3, r: 0 }),
    [{ q: -2, r: 0 }, { q: -1, r: 0 }],
    boardWith({ ...building, doorwayBlocksMovement: true }),
  )?.id, 'building-wall', 'the doorway can independently block movement');
});
test('climbable building structures support ascent while preserving solid movement rules otherwise', () => {
  const building: BoardObstacle = {
    id: 'climbable-building', name: 'Climbable shack', q: 0, r: 0, width: 4, length: 4,
    facing: 0, displayMode: 'building', height: 3, blocksMovement: true, climbable: true,
    occupiedCells: [{ q: 0, r: 0 }],
  };
  const boardWith = (obstacle: BoardObstacle) => ({
    ...board, grid: 'square' as const, metersPerCell: 1, obstacles: [obstacle],
  });
  assert.equal(movementObstacleOnPath(
    makeBoardToken('climber', { q: -3, r: 0 }),
    [{ q: -2, r: 0 }, { q: -1, r: 0 }],
    boardWith(building),
  ), undefined);
  const climber = makeBoardToken('on-structure', { q: 0, r: 0 });
  assert.equal(tokenObstacleSupportElevation(climber, [building], 'square'), 3);
  assert.equal(tokenObstacleSupportElevation(climber, [{ ...building, climbable: false }], 'square'), 0);
  assert.equal(movementObstacleOnPath(
    makeBoardToken('blocked', { q: -3, r: 0 }),
    [{ q: -2, r: 0 }, { q: -1, r: 0 }],
    boardWith({ ...building, climbable: false }),
  )?.id, 'climbable-building');
});
test('building walls and doorways block sight according to explicit rules, not image alpha', () => {
  const transparentPixels = new Uint8Array([255, 0, 0, 0]);
  const transparentTexture = `data:image/png;base64,${Buffer.from(
    UPNG.encode([transparentPixels.buffer], 1, 1, 0),
  ).toString('base64')}`;
  const building = {
    id: 'sight-building', name: 'Sight test building', q: 0, r: 0, width: 4, length: 4,
    facing: 0, displayMode: 'building' as const, height: 3, blocksMovement: true,
    blocksSight: true, imageDataUri: transparentTexture,
    doorwaySide: 'west' as const, doorwayWidth: 1, doorwayHeight: 2,
  };
  const source = makeBoardToken('inside', { q: 0, r: 0 });
  const target = makeBoardToken('outside', { q: -3, r: 0 });
  const sight = (obstacle: BoardObstacle) => boardSightline(source, target, {
    ...board, grid: 'square', metersPerCell: 1, obstacles: [obstacle],
  });

  assert.equal(sight(building).clear, true,
    'a transparent wall texture does not close an explicitly defined doorway');
  assert.equal(sight({ ...building, doorwaySide: undefined }).clear, false,
    'transparent texture pixels do not create line-of-sight openings');
  assert.deepEqual(sight({ ...building, doorwayBlocksSight: true }).blockingObstacleIds, ['sight-building'],
    'the doorway can independently block line of sight');
  assert.equal(sight({ ...building, blocksSight: false, doorwayBlocksSight: false }).clear, true,
    'unblocked building walls remain visually independent of texture alpha');
});
test('vehicle visual dimensions and extrusion height do not alter occupied cells or combat rules', () => {
  const vehicleToken = { ...makeBoardToken('vehicle', { q: 2, r: 2 }, true), width: 3, length: 1, facing: 90, extrusionHeight: 5.5 };
  const target = makeBoardToken('target', { q: 8, r: 2 });
  const cells = footprint(vehicleToken, 'square');
  assert.deepEqual(cells, [{ q: 2, r: 2 }]);
  const sight = boardSightline(vehicleToken, target, { ...board, grid: 'square', obstacles: [] });
  assert.equal(sight.clear, true);
  const wall = { id: 'wall', name: 'Wall', q: 6, r: 2, width: 1, length: 1, facing: 0, imageDataUri: png, blocksMovement: true };
  const path = [{ q: 4, r: 2 }, { q: 5, r: 2 }, { q: 6, r: 2 }];
  assert.equal(movementObstacleOnPath(vehicleToken, path, { ...board, grid: 'square', obstacles: [wall] })?.id, 'wall');
});
test('Bonus Move free distance is consumed across moves, then restored on next turn', () => {
  const c = { ...driver, perks: [{ perkId: 'bonus_move', rank: 1 }] };
  const first = planWalking(c, token, { q: 2, r: 0 }, board, '1:driver');
  assert.equal(first.cost, 0);
  assert.equal(planWalking(c, first.token, { q: 3, r: 0 }, board, '1:driver').cost, 1);
  assert.equal(planWalking(c, first.token, { q: 3, r: 0 }, board, '2:driver').cost, 0);
});
test('injured legs affect cost and both crippled legs cap total movement per turn', () => {
  const leg: Injury = { id: 'leg1', location: 'leftLeg', severity: 'crippled', description: '', toHitPenalty: 0, skillPenalty: {}, movementPenalty: 0, isActive: true };
  assert.equal(planWalking({ ...driver, injuries: [leg] }, token, { q: 2, r: 0 }, board, '1:driver').cost, 4);
  const c = { ...driver, injuries: [leg, { ...leg, id: 'leg2', location: 'rightLeg' as const }] };
  const first = planWalking(c, token, { q: 1, r: 0 }, board, '1:driver');
  assert.throws(() => planWalking(c, first.token, { q: 2, r: 0 }, board, '1:driver'), /one meter/);
});
test('burst aiming lane uses a narrow first cell followed by a fixed three-wide corridor', () => {
  const corridor = burstCorridor(token, { q: 12, r: 0 }, 'hex', 12);
  assert.equal(corridor.length, 34);
  assert.ok(corridor.some(c => c.q === 1 && c.r === 0));
  assert.ok(!corridor.some(c => Math.abs(c.r) > 1));
  assert.deepEqual(burstCorridor(token, token, 'hex', 10), []);
});
test('stray-fire cone blooms behind its intended target and checks cell centers continuously', () => {
  const source = { q: 0, r: 0 };
  const target = { q: 4, r: 0 };
  const cone = burstCone(source, target, 'square', 10);
  assert.ok(cone);
  assert.deepEqual(cone.apex, { x: 4.5, y: 0 });
  assert.equal(pointInBurstCone({ x: 6, y: 0.4 }, cone), true);
  assert.equal(pointInBurstCone({ x: 6, y: 0.5 }, cone), false);
  assert.equal(burstConeContainsCell(source, target, { q: 4, r: 0 }, 'square', 10), false);
  assert.equal(burstConeContainsCell(source, target, { q: 6, r: 0 }, 'square', 10), true);
  assert.equal(burstConeContainsCell(source, target, { q: 6, r: 1 }, 'square', 10), false);
  assert.equal(burstCone(source, target, 'square', 4.5), null);
});
test('driving previews use manual KPH-to-meters conversion and acceleration limits', () => {
  const vt = makeBoardToken('v', token, true);
  const path = planDriving(vt, vehicle, input, board);
  assert.equal(path.cells.length, 27);
  const endpoint = path.cells.at(-1)!;
  assert.ok(Math.abs(facingToward(vt, endpoint, board.grid) ?? 999) <= 5,
    'a straight plan starts along the vehicle’s north-facing heading');
  assert.equal(path.target, 65 + vehicle.terrainPilotModifier - (vehicle.category === 'motorcycle' ? 10 : 0) - (vehicle.id === 'ultralight' ? 50 : 0));
  assert.throws(() => planDriving(vt, vehicle, { ...input, speedKph: 2001 }, board), /top speed/);
  assert.throws(() => planDriving({ ...vt, lastMovedRound: 1 }, vehicle, input, board), /already moved/);
});
test('straight vehicle paths follow all four compass-facing vehicle fronts', () => {
  const squareBoard = { ...board, grid: 'square' as const };
  const cases = [
    { facing: 0, endpoint: { q: 0, r: -27 } },
    { facing: 90, endpoint: { q: 27, r: 0 } },
    { facing: 180, endpoint: { q: 0, r: 27 } },
    { facing: 270, endpoint: { q: -27, r: 0 } },
  ];
  for (const { facing, endpoint } of cases) {
    const vehicleToken = { ...makeBoardToken(`facing-${facing}`, token, true), facing };
    const path = planDriving(vehicleToken, vehicle, input, squareBoard);
    assert.deepEqual(path.cells.at(-1), endpoint, `${facing}° should travel from the matching vehicle front`);
    assert.equal(path.facing, facing);
  }
});
test('desired vehicle speeds advance only by acceleration or braking and report turns to target', () => {
  assert.deepEqual(calculateDrivingSpeedStep(20, 40, 12, 8), { speedKph: 32, turnsToTarget: 2 });
  assert.deepEqual(calculateDrivingSpeedStep(40, 20, 12, 8), { speedKph: 32, turnsToTarget: 3 });
  assert.deepEqual(calculateDrivingSpeedStep(20, 25, null, 8), { speedKph: 20, turnsToTarget: null });
  assert.deepEqual(calculateDrivingSpeedStep(20, 20, null, null), { speedKph: 20, turnsToTarget: 0 });
});
test('Pilot check breakdown totals the same cumulative modifiers shown in the driving panel', () => {
  const vt = makeBoardToken('v', token, true);
  const check = drivingPilotCheck(vt, vehicle, {
    ...input,
    pilotSkill: 65,
    terrainModifier: -10,
    weatherModifier: -5,
    gmPilotBonus: 3,
    night: true,
  });
  const total = check.modifiers.reduce((sum, modifier) => sum + modifier.value, 0);
  assert.equal(check.target, Math.max(0, Math.min(200, total)));
  assert.ok(check.modifiers.some(modifier => modifier.key === 'pilot-skill' && modifier.value === 65));
  assert.ok(check.modifiers.some(modifier => modifier.key === 'weather' && modifier.value === -5));
  assert.ok(check.modifiers.some(modifier => modifier.key === 'night' && modifier.value === -10));
});
test('swimming triples tactical walking AP cost', () => {
  const from = { q: 2, r: 2 };
  const to = { q: 3, r: 2 };
  const ordinaryCost = movementAP(driver, from, to, board);
  const swimmingCost = movementAP({ ...driver, isSwimming: true }, from, to, board);
  assert.equal(swimmingCost, ordinaryCost * 3);
});
test('crash rolls apply restrained limb odds and the unrestrained second roll after a head wound', () => {
  const restrainedRolls = [1, 2, 3, 18];
  const restrained = rollVehicleCrashOccupant(35, true, () => restrainedRolls.shift()!);
  assert.equal(restrained.damageDice.reduce((sum, value) => sum + value, 0), 6);
  assert.equal(restrained.brokenLimbChance, 18);
  assert.equal(restrained.brokenLimb, true);
  assert.equal(restrained.limbCheck, 18);
  assert.equal(restrained.brokenLimbRoll, 18);

  const headWoundRolls = [1, 1, 1, 1, 4, 25];
  const headWound = rollVehicleCrashOccupant(40, true, () => headWoundRolls.shift()!);
  assert.equal(headWound.headWound, true);
  assert.equal(headWound.brokenLimbChance, 40);
  assert.equal(headWound.brokenLimbRoll, 25);
  assert.equal(headWound.brokenLimb, true);
});
test('driving modifiers stack and already-recorded driver attacks do not apply twice', () => {
  const vt = makeBoardToken('v', token, true);
  const plain = planDriving(vt, vehicle, input, board);
  const penalized = planDriving({ ...vt, driverAttackedRound: 1 }, vehicle, { ...input, night: true, weatherModifier: -20, driverAttacked: true }, board);
  assert.equal(penalized.target, Math.max(0, plain.target - 50));
  assert.equal(penalized.driverAttackPenalty, true);
});
test('deployed Ultralights keep the manual Pilot penalty after receiving an instance ID', () => {
  const source = BUILT_IN_VEHICLES.find(v => v.id === 'ultralight')!;
  const deployed = spawnVehicleCharacter(source, 'ultralight-instance').vehicle!;
  const vt = makeBoardToken('flight', token, true);
  assert.equal(planDriving(vt, source, input, board).target, planDriving(vt, deployed, input, board).target);
});
test('disabled propulsion permits GM coasting but never acceleration; broken controls cannot steer', () => {
  const vt = { ...makeBoardToken('v', token, true), speedKph: 10 };
  const engineOut = { ...vehicle, systems: vehicle.systems.map(s => s.kind === 'engine' ? { ...s, currentHp: 0 } : s) };
  assert.ok(planDriving(vt, engineOut, { ...input, speedKph: 5 }, board).cells.length > 0);
  assert.throws(() => planDriving(vt, engineOut, { ...input, speedKph: 11 }, board), /no acceleration/);
  const controlsOut = { ...vehicle, systems: vehicle.systems.map(s => s.kind === 'controls' ? { ...s, currentHp: 0 } : s) };
  assert.throws(() => planDriving(vt, controlsOut, { ...input, maneuver: 'left' }, board), /no steering/);
});
test('vehicle initiative turns wait for that vehicle’s check and move vehicles sequentially', () => {
  const vt = makeBoardToken('v', token, true);
  const vt2 = makeBoardToken('v2', { q: 5, r: 2 }, true);
  const path = planDriving(vt, vehicle, input, board);
  const path2 = planDriving(vt2, vehicle, input, board);
  const waiting = { ...board, tokens: [{ ...vt, path }, { ...vt2, path: path2 }] };
  assert.throws(() => resolveDrivingVehicleTurn(waiting, 'v', 1), /Pilot check/);
  const checked = { ...board, tokens: [
    { ...vt, path: { ...path, check: 'success' as const } },
    { ...vt2, path: { ...path2, check: 'failure' as const } },
  ] };
  const firstTurn = resolveDrivingVehicleTurn(checked, 'v', 1);
  assert.deepEqual(
    { q: firstTurn.tokens[0].q, r: firstTurn.tokens[0].r },
    path.cells.at(-1),
  );
  assert.equal(firstTurn.tokens[0].speedKph, 10);
  assert.equal(firstTurn.tokens[1].q, vt2.q);
  assert.ok(firstTurn.tokens[1].path);
  assert.throws(() => resolveDrivingVehicleTurn(firstTurn, 'v2', 1), /crash/);
  const crashResolved = {
    ...firstTurn,
    tokens: firstTurn.tokens.map(item => item.characterId === 'v2' && item.path
      ? { ...item, path: { ...item.path, crashResolved: true } }
      : item),
  };
  const done = resolveDrivingVehicleTurn(crashResolved, 'v2', 1);
  assert.deepEqual(
    { q: done.tokens[0].q, r: done.tokens[0].r },
    path.cells.at(-1),
  );
  assert.equal(done.tokens[0].speedKph, 10);
  assert.deepEqual(
    { q: done.tokens[1].q, r: done.tokens[1].r },
    path2.cells.at(-1),
    'a failed Pilot check still reaches the queued route destination before stopping',
  );
  assert.equal(done.tokens[1].speedKph, 0);
  assert.deepEqual(resolveDrivingVehicleTurn(done, 'v2', 1), done);
  const turningPath = planDriving(vt, vehicle, { ...input, maneuver: 'left' }, board);
  const turned = resolveDrivingVehicleTurn({
    ...board,
    tokens: [{ ...vt, path: { ...turningPath, check: 'success' as const } }],
  }, 'v', 1);
  assert.equal(turned.tokens[0].facing, turningPath.facing,
    'the vehicle keeps the final heading from its resolved driving path');
});
test('vehicle crash egress places the driver on the left and crew in unique clear cells', () => {
  const vehicleToken = { ...makeBoardToken('crashed-vehicle', { q: 5, r: 5 }, true), facing: 0 };
  const boardWithVehicle = {
    ...board,
    tokens: [
      vehicleToken,
      makeBoardToken('blocking-combatant', { q: 4, r: 5 }),
    ],
  };
  const placements = vehicleCrashExitPlacements(
    boardWithVehicle,
    'crashed-vehicle',
    ['driver', 'passenger-1', 'passenger-2'],
    'driver',
  );
  const cells = Object.values(placements);
  assert.equal(cells.length, 3);
  assert.equal(new Set(cells.map(cell => `${cell.q}:${cell.r}`)).size, cells.length);
  assert.ok(!cells.some(cell => cell.q === 4 && cell.r === 5), 'egress does not overlap an occupied cell');
  const driverBearing = facingToward(vehicleToken, placements.driver, board.grid)!;
  assert.ok(driverBearing > 180 && driverBearing < 360, 'driver exits on the vehicle’s left side');
});
test('queued vehicle paths stop at the first character collision until it is resolved', () => {
  const vehicleToken = makeBoardToken('moving-vehicle', token, true);
  const path = { ...planDriving(vehicleToken, vehicle, input, board), check: 'success' as const };
  const collisionCell = path.cells[0];
  assert.ok(collisionCell);
  const targetToken = makeBoardToken('pedestrian', collisionCell);
  const pedestrian = { id: 'pedestrian', inStorage: false } as unknown as import('../context/types.ts').Character;
  const pathBoard = { ...board, tokens: [{ ...vehicleToken, path }, targetToken] };
  const collision = nextVehiclePathCollision(pathBoard, 'moving-vehicle', [pedestrian]);
  assert.deepEqual(collision?.impactCell, collisionCell);
  assert.equal(collision?.targetCharacterId, 'pedestrian');
  assert.equal(collision?.sourcePilotFailed, false);
  const resolved = nextVehiclePathCollision({
    ...pathBoard,
    tokens: pathBoard.tokens.map(item => item.characterId === 'moving-vehicle'
      ? { ...item, path: { ...path, collisionExemptions: ['pedestrian'] } }
      : item),
  }, 'moving-vehicle', [pedestrian]);
  assert.equal(resolved, null, 'a resolved collision does not reopen on the same route');
});
test('a queued vehicle path is rejected if a movement-blocking obstacle is added before resolution', () => {
  const vt = makeBoardToken('v', token, true);
  const path = planDriving(vt, vehicle, input, board);
  const blockedCell = path.cells[Math.floor(path.cells.length / 2)];
  const wall = { id: 'wall', name: 'Junk fence', q: blockedCell.q, r: blockedCell.r, width: 1, length: 1, facing: 0, imageDataUri: png, blocksMovement: true };
  const blocked = { ...board, obstacles: [wall], tokens: [{ ...vt, path: { ...path, check: 'success' as const } }] };
  assert.throws(() => resolveDrivingVehicleTurn(blocked, 'v', 1), /path is blocked by Junk fence/);
});
test('vehicles may end a turn without a path, and damage invalidates unsafe plans', () => {
  const vc = spawnVehicleCharacter(vehicle, 'v');
  const vt = { ...makeBoardToken(vc.id, token, true), speedKph: 10 };
  const noPath = resolveDrivingVehicleTurn({ ...board, tokens: [vt] }, vc.id, 2, [vc]);
  assert.deepEqual(
    { q: noPath.tokens[0].q, r: noPath.tokens[0].r, speedKph: noPath.tokens[0].speedKph,
      lastMovedRound: noPath.tokens[0].lastMovedRound, path: noPath.tokens[0].path },
    { q: vt.q, r: vt.r, speedKph: 10, lastMovedRound: 2, path: undefined },
    'ending without a route keeps the vehicle in place and does not invent a stop or movement',
  );
  const path = planDriving({ ...vt, speedKph: 0 }, vehicle, input, board);
  const damaged = { ...vc, vehicle: { ...vehicle, topSpeedKph: 0 } };
  assert.throws(() => resolveDrivingVehicleTurn({ ...board, tokens: [{ ...vt, path: { ...path, check: 'success' } }] }, vc.id, 1, [damaged]), /condition changed/);
});
test('board assets accept transparent PNG and animated GIF but reject unsafe or oversized content', () => {
  assert.ok(isBoardImage(png)); assert.ok(isBoardImage(gif));
  assert.equal(isBoardImage('https://example.com/tracking.png'), false);
  assert.equal(isBoardImage('data:image/png;base64,SGVsbG8='), false);
  assert.equal(isBoardImage('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isTacticalBoard({ ...board, metersPerCell: NaN }), false);
  assert.equal(isTacticalBoard({ ...board, tokens: [token, token] }), false);
  assert.equal(isTacticalBoard({ ...board, backgroundDataUri: 'file:///device/map.png' }), false);
});
test('vehicle artwork decoder uses PNG alpha and freezes animated GIFs on their first frame', () => {
  const pngPixels = new Uint8Array([255, 0, 0, 255, 0, 0, 0, 0]);
  const pngBytes = UPNG.encode([pngPixels.buffer], 2, 1, 0);
  const validPng = `data:image/png;base64,${Buffer.from(pngBytes).toString('base64')}`;
  const decodedPng = decodeVehicleArtworkDataUri(validPng);
  const decodedGif = decodeVehicleArtworkDataUri(twoFrameGif);
  assert.ok(decodedPng && decodedPng.width === 2 && decodedPng.height === 1);
  assert.deepEqual([...decodedPng.pixels], [...pngPixels], 'transparent PNG pixels remain transparent');
  assert.ok(decodedGif && decodedGif.width === 1 && decodedGif.height === 1);
  assert.deepEqual([...decodedGif.pixels], [255, 0, 0, 255], 'the second green frame is not used');
  const frozenGif = firstFramePngDataUri(twoFrameGif);
  assert.ok(frozenGif?.startsWith('data:image/png;base64,'));
  const frozenPngBytes = Buffer.from(frozenGif!.slice('data:image/png;base64,'.length), 'base64');
  assert.deepEqual([...frozenPngBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10],
    'the static first frame is encoded as a PNG');
  assert.equal(decodeVehicleArtworkDataUri('data:image/jpeg;base64,AAAA'), null);
});
test('vehicle artwork transparency check matches usable extrusion alpha and flags opaque or unsupported images', () => {
  const makePng = (alphas: number[]) => {
    const pixels = new Uint8Array(alphas.flatMap(alpha => alpha ? [255, 0, 0, alpha] : [0, 0, 0, alpha]));
    return `data:image/png;base64,${Buffer.from(UPNG.encode([pixels.buffer], alphas.length, 1, 0)).toString('base64')}`;
  };
  assert.equal(inspectVehicleArtworkTransparency(makePng([255, 0])), 'transparent');
  assert.equal(inspectVehicleArtworkTransparency(makePng([255, 255])), 'opaque');
  assert.equal(inspectVehicleArtworkTransparency(makePng([0, 0])), 'unusable');
  assert.equal(inspectVehicleArtworkTransparency('data:image/jpeg;base64,AAAA'), 'unsupported');
});
test('vehicle WebP artwork uses browser decoding to distinguish transparent and opaque skins', async () => {
  const transparentWebp = 'data:image/webp;base64,UklGRhwAAABXRUJQVlA4TBAAAAAvAQAAEA8Q8x/zH4yM6H8A';
  const opaqueWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAQAAAA+w//Mf8x8VMqL/AQA=';
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  const originalDocument = globalThis.document;
  let pixels = new Uint8Array([230, 20, 10, 255, 0, 0, 0, 0]);
  globalThis.createImageBitmap = async () => ({
    width: 2,
    height: 1,
    close() {},
  }) as ImageBitmap;
  globalThis.document = {
    createElement: () => ({
      width: 2,
      height: 1,
      getContext: () => ({
        drawImage() {},
        getImageData: () => ({ data: pixels }),
      }),
    }),
  } as unknown as Document;
  try {
    const transparent = await decodeVehicleArtworkDataUriAsync(transparentWebp);
    assert.ok(transparent);
    assert.deepEqual([...transparent.pixels], [...pixels]);
    assert.equal(inspectDecodedVehicleArtworkTransparency(transparent), 'transparent');

    pixels = new Uint8Array([230, 20, 10, 255, 20, 230, 10, 255]);
    const opaque = await decodeVehicleArtworkDataUriAsync(opaqueWebp);
    assert.ok(opaque);
    assert.equal(inspectDecodedVehicleArtworkTransparency(opaque), 'opaque');

    globalThis.createImageBitmap = async () => { throw new Error('Browser WebP decoder failed'); };
    const failed = await decodeVehicleArtworkDataUriAsync(transparentWebp);
    assert.equal(failed, null);
    assert.equal(inspectDecodedVehicleArtworkTransparency(failed), 'unsupported',
      'the existing unsupported/decode-failure warning remains available');
  } finally {
    globalThis.createImageBitmap = originalCreateImageBitmap;
    globalThis.document = originalDocument;
  }
});
test('building corner-beam color sampling includes visible WebP wall pixels and ignores unreadable WebP', async () => {
  const webp = 'data:image/webp;base64,UklGRhwAAABXRUJQVlA4TBAAAAAvAQAAEA8Q8x/zH4yM6H8A';
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  const originalDocument = globalThis.document;
  globalThis.createImageBitmap = async () => ({
    width: 2,
    height: 1,
    close() {},
  }) as ImageBitmap;
  globalThis.document = {
    createElement: () => ({
      width: 2,
      height: 1,
      getContext: () => ({
        drawImage() {},
        getImageData: () => ({ data: new Uint8Array([230, 20, 10, 255, 0, 0, 0, 0]) }),
      }),
    }),
  } as unknown as Document;
  try {
    const building = createBuildingDefinition();
    building.walls.north.textureDataUri = webp;
    assert.equal(await sampleBuildingCornerBeamColorAsync(building), '#e6140a');

    building.walls.north.textureDataUri = 'data:image/webp;base64,AAAA';
    assert.equal(await sampleBuildingCornerBeamColorAsync(building), undefined,
      'unsupported or unreadable WebP leaves the existing theme-color fallback available');
  } finally {
    globalThis.createImageBitmap = originalCreateImageBitmap;
    globalThis.document = originalDocument;
  }
});
test('built-in vehicle artwork uses finer transparent silhouettes and color-backed extrusion geometry', () => {
  const foreground = { r: 0.4, g: 0.8, b: 0.3 }, detail = { r: 0.02, g: 0.05, b: 0.02 };
  for (const category of Object.keys(VEHICLE_TOPDOWN_SILHOUETTES) as (keyof typeof VEHICLE_TOPDOWN_SILHOUETTES)[]) {
    const mask = sampleVehicleArtworkMask(createDefaultVehicleArtwork(category, foreground, detail));
    assert.equal(mask.width, 96, `${category} uses a finer wrapping mask`);
    assert.ok(mask.pixels.some(Boolean), `${category} produces a visible extrusion`);
    assert.equal(mask.pixels[0], 0, `${category} stays transparent outside the vector art`);
    assert.ok(buildVehicleExtrusionBuffers(mask, 2, 3, 0.6), `${category} stays within the mesh budget`);
  }

  const truckArtwork = createDefaultVehicleArtwork('truck', foreground, detail);
  const carArtwork = createDefaultVehicleArtwork('car', foreground, detail);
  assert.notDeepEqual(truckArtwork.pixels, carArtwork.pixels, 'the shared Trucks & buses category has its own fallback artwork');
  assert.ok(VEHICLE_TOPDOWN_SILHOUETTES.truck.detail.length >= 8, 'truck/bus fallback includes distinct cargo, window, and cab details');
  const trucksAndBuses = BUILT_IN_VEHICLES.filter(vehicle =>
    /truck|bus/i.test(vehicle.name) && !/trailer/i.test(vehicle.name),
  );
  assert.ok(trucksAndBuses.some(vehicle => /bus/i.test(vehicle.name)), 'the shared category includes a built-in bus');
  assert.ok(
    trucksAndBuses.length > 0 && trucksAndBuses.every(vehicle => vehicle.category === 'truck'),
    'built-in trucks and buses remain in the shared category',
  );

  const ringMask = { width: 3, height: 3, pixels: new Uint8Array([1, 1, 1, 1, 0, 1, 1, 1, 1]) };
  const buffers = buildVehicleExtrusionBuffers(ringMask, 2, 4, 0.5, 0.05);
  const solidMask = { width: 3, height: 3, pixels: new Uint8Array(9).fill(1) };
  const solidBuffers = buildVehicleExtrusionBuffers(solidMask, 2, 4, 0.5, 0.05);
  assert.ok(buffers && solidBuffers);
  assert.ok(buffers.triangleCount < 25_000);
  assert.equal(buffers.sideIndexCount, solidBuffers.sideIndexCount,
    'a transparent interior cell does not create an inner side wall');
  assert.equal(buffers.fillIndexCount, solidBuffers.fillIndexCount,
    'the transparent interior remains backed by the sampled-color fill surface');
  const sideVertexCount = Math.max(...buffers.indices.slice(0, buffers.sideIndexCount)) + 1;
  assert.ok(sideVertexCount < buffers.sideIndexCount,
    'the smoothed side contour shares vertices so adjacent wall normals blend');
  const fillIndices = buffers.indices.slice(buffers.sideIndexCount, buffers.sideIndexCount + buffers.fillIndexCount);
  const fillLastVertex = Math.max(...fillIndices);
  assert.deepEqual(
    buffers.positions.slice(0, (fillLastVertex + 1) * 3),
    solidBuffers.positions.slice(0, (fillLastVertex + 1) * 3),
    'side outline and backing geometry match a fully solid silhouette',
  );
  const stairMask = {
    width: 5,
    height: 5,
    pixels: new Uint8Array([
      0, 0, 1, 1, 1,
      0, 1, 1, 1, 1,
      1, 1, 1, 1, 0,
      1, 1, 1, 0, 0,
      1, 1, 0, 0, 0,
    ]),
  };
  const stairBuffers = buildVehicleExtrusionBuffers(stairMask, 2, 4, 0.5);
  assert.ok(stairBuffers);
  const stairSideVertexCount = Math.max(...stairBuffers.indices.slice(0, stairBuffers.sideIndexCount)) + 1;
  const sidePositions = stairBuffers.positions.slice(0, stairSideVertexCount * 3);
  const hasSubpixelContourPoint = sidePositions.some((_value, index) => {
    if (index % 3 !== 0 && index % 3 !== 2) return false;
    const cellSize = index % 3 === 0 ? 2 / stairMask.width : 4 / stairMask.height;
    const coordinate = index % 3 === 0
      ? (sidePositions[index] + 1) / cellSize
      : (sidePositions[index] + 2) / cellSize;
    return Math.abs(coordinate - Math.round(coordinate)) > 1e-4;
  });
  assert.ok(hasSubpixelContourPoint, 'smoothed sides contain points between the original mask-cell edges');
  assert.equal(buffers.topIndexCount, 48);
  const xs = Array.from(buffers.positions).filter((_value, index) => index % 3 === 0);
  const ys = Array.from(buffers.positions).filter((_value, index) => index % 3 === 1);
  const zs = Array.from(buffers.positions).filter((_value, index) => index % 3 === 2);
  assert.equal(Math.min(...xs), -1); assert.equal(Math.max(...xs), 1);
  assert.equal(Math.min(...zs), -2); assert.equal(Math.max(...zs), 2);
  assert.ok(Math.abs(Math.min(...ys) - 0.05) < 1e-6);
  assert.ok(Math.abs(Math.max(...ys) - 0.55) < 1e-6);
});
test('vehicle extrusion height, width, and length change independently', () => {
  const mask = {
    width: 5,
    height: 5,
    pixels: new Uint8Array([
      0, 0, 1, 1, 1,
      0, 1, 1, 1, 1,
      1, 1, 1, 1, 0,
      1, 1, 1, 0, 0,
      1, 1, 0, 0, 0,
    ]),
  };
  const bounds = (buffers: NonNullable<ReturnType<typeof buildVehicleExtrusionBuffers>>) => {
    const axis = (index: number) => {
      const values = Array.from(buffers.positions).filter((_value, offset) => offset % 3 === index);
      return { min: Math.min(...values), max: Math.max(...values) };
    };
    return { x: axis(0), y: axis(1), z: axis(2) };
  };
  const base = bounds(buildVehicleExtrusionBuffers(mask, 2, 3, 0.5)!);
  const taller = bounds(buildVehicleExtrusionBuffers(mask, 2, 3, 1.5)!);
  const wider = bounds(buildVehicleExtrusionBuffers(mask, 4, 3, 0.5)!);
  const longer = bounds(buildVehicleExtrusionBuffers(mask, 2, 6, 0.5)!);

  assert.deepEqual(taller.x, base.x);
  assert.deepEqual(taller.z, base.z);
  assert.ok(Math.abs((taller.y.max - taller.y.min) - 1.5) < 1e-5);
  assert.notEqual(taller.y.max - taller.y.min, base.y.max - base.y.min);

  assert.equal(wider.x.max - wider.x.min, 4);
  assert.deepEqual(wider.y, base.y);
  assert.deepEqual(wider.z, base.z);

  assert.equal(longer.z.max - longer.z.min, 6);
  assert.deepEqual(longer.x, base.x);
  assert.deepEqual(longer.y, base.y);
});
test('invalid or oversized vehicle artwork masks signal the renderer to use its safe fallback', () => {
  assert.equal(buildVehicleExtrusionBuffers({ width: 0, height: 1, pixels: new Uint8Array() }, 2, 3, 0.6), null);
  assert.equal(
    buildVehicleExtrusionBuffers({ width: 97, height: 96, pixels: new Uint8Array(97 * 96).fill(1) }, 2, 3, 0.6),
    null,
    'an oversized mask is rejected before allocating an extrusion mesh',
  );
});
test('vehicle visual height is optional for legacy boards and range-checked when saved', () => {
  const vehicleToken = makeBoardToken('vehicle', { q: 2, r: 3 }, true);
  assert.equal(vehicleToken.extrusionHeight, 0.6);
  const legacyToken = { ...vehicleToken };
  delete legacyToken.extrusionHeight;
  assert.equal(isTacticalBoard({ ...board, tokens: [legacyToken] }), true);
  assert.equal(isTacticalBoard({ ...board, tokens: [{ ...vehicleToken, extrusionHeight: 6 }] }), true);
  assert.equal(isTacticalBoard({ ...board, tokens: [{ ...vehicleToken, extrusionHeight: 6.1 }] }), false);
});
test('campaign obstacle library validates custom artwork and retired premade IDs', () => {
  const library = {
    items: [{
      id: 'campaign-obstacle-1', name: 'Barricade', imageDataUri: png, width: 4, length: 1,
      defaultHeight: 1.25, defaultExtrusionHeight: 0.625, customSupportHeight: true,
      occupiedCells: [{ q: 0, r: 0 }, { q: 1, r: 0 }],
    }],
    removedPresetIds: ['preset-rock-formation'],
  };
  assert.equal(isObstacleLibrary(library), true);
  assert.equal(isObstacleLibrary({ ...library, items: [{ ...library.items[0], width: 0 }] }), false);
  assert.equal(isObstacleLibrary({ ...library, items: [{ ...library.items[0], defaultExtrusionHeight: 11 }] }), false);
  assert.equal(isObstacleLibrary({ ...library, items: [{ ...library.items[0], customSupportHeight: 'yes' }] }), false);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{ ...library.items[0], occupiedCells: [{ q: 0, r: 0 }, { q: 0, r: 0 }] }],
  }), false);
  assert.equal(isObstacleLibrary({ ...library, removedPresetIds: [42] }), false);
});
test('obstacle library accepts larger artwork and optional STL models within its media contract', () => {
  const prefix = 'data:image/png;base64,';
  const base64Prefix = 'iVBORw0KGgo';
  const payloadLength = Math.ceil((MAX_BOARD_ASSET_LENGTH + 4 - prefix.length) / 4) * 4;
  const largeImage = `${prefix}${base64Prefix}${'A'.repeat(payloadLength - base64Prefix.length)}`;
  const library = {
    items: [{
      id: 'large-barricade', name: 'Large Barricade', imageDataUri: largeImage, width: 2, length: 1,
      modelDataUri: 'data:model/stl;base64,AAAA', modelFormat: 'stl', modelName: 'barricade',
    }],
    removedPresetIds: [],
  };
  assert.ok(largeImage.length > MAX_BOARD_ASSET_LENGTH && largeImage.length <= MAX_OBSTACLE_IMAGE_LENGTH);
  assert.equal(isBoardImage(largeImage), false);
  assert.equal(isObstacleImage(largeImage), true);
  assert.equal(isObstacleLibrary(library), true);
  assert.equal(MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS, 48_000_000);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{
      ...library.items[0],
      modelDataUri: 'data:model/gltf-binary;base64,AAAA',
      modelFormat: 'glb',
    }],
  }), true);
  const modelOnly = {
    items: [{
      id: 'model-only', name: 'Model Only', width: 2, length: 2,
      modelDataUri: 'data:model/stl;base64,AAAA', modelFormat: 'stl', modelName: 'model',
      modelPreviewDataUri: png,
    }],
    removedPresetIds: [],
  };
  assert.equal(isObstacleLibrary(modelOnly), true);
  assert.equal(obstacleLibraryItemAssetBytes(modelOnly.items[0]), png.length);
  assert.equal(isObstacleLibrary({
    ...modelOnly,
    items: [{ ...modelOnly.items[0], modelDataUri: undefined, modelFormat: undefined, modelName: undefined }],
  }), false);
  assert.equal(isObstacleLibrary({
    ...modelOnly,
    items: [{ ...modelOnly.items[0], modelPreviewDataUri: undefined }],
  }), true);
});
test('building library entries validate four wall textures, roofs, doorway geometry, and model transforms', () => {
  const building = createBuildingDefinition();
  building.walls.north = { textureDataUri: png, repeatX: 3, repeatY: 2, repeatAtEnds: true };
  building.walls.east = { textureDataUri: png, repeatX: 1, repeatY: 1, repeatAtEnds: false };
  building.walls.south = { textureDataUri: png, repeatX: 2, repeatY: 1, repeatAtEnds: true };
  building.walls.west = { textureDataUri: png, repeatX: 1, repeatY: 1, repeatAtEnds: false };
  building.roofStyle = 'gable';
  building.cornerBeams = true;
  building.cornerBeamColor = '#855b3c';
  building.roofTextureDataUri = png;
  building.roofRepeatX = 2;
  building.roofRepeatY = 1;
  building.roofModelDataUri = 'data:model/stl;base64,AAAA';
  building.roofModelFormat = 'stl';
  building.roofModelName = 'Tin roof';
  building.roofTransform = {
    offsetX: 0.1, offsetY: 0.2, offsetZ: -0.1,
    rotationX: 0, rotationY: 15, rotationZ: 0, scale: 1.1,
  };
  building.doorwaySide = 'south';
  building.doorwayWidth = 0.95;
  building.doorwayHeight = 2.1;
  building.doorwayOffset = 1.525;
  building.doorwayBlocksMovement = true;
  building.doorwayBlocksSight = false;
  const item = {
    id: 'shotgun-shack',
    name: 'Shotgun shack',
    width: 4,
    length: 3,
    displayMode: 'building' as const,
    building,
  };
  const library = { items: [item], removedPresetIds: [] };
  assert.equal(isObstacleLibrary(library), true);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{ ...item, building: { ...building, roofStyle: 'pyramid' } }],
  }), true);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{ ...item, building: { ...building, roofStyle: 'hip' as never } }],
  }), false);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{ ...item, building: { ...building, cornerBeamColor: 'brown' } }],
  }), false);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{ ...item, building: { ...building, cornerBeams: 'yes' as never } }],
  }), false);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{ ...item, building: { ...building, doorwayBlocksSight: 'yes' as never } }],
  }), false);
  assert.equal(obstacleLibraryItemAssetBytes(item), 5 * png.length);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{ ...item, building: { ...building, walls: { ...building.walls, north: { ...building.walls.north, repeatX: 33 } } } }],
  }), false);
  assert.equal(isObstacleLibrary({ ...library, items: [{ ...item, building: undefined }] }), false);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{
      ...item,
      building: { ...building, roofModelFormat: 'glb' as const },
    }],
  }), false);
  const board = createTacticalBoard();
  assert.equal(isTacticalBoard({ ...board, roofsHidden: true }), true);
  assert.equal(isTacticalBoard({ ...board, roofsHidden: 'yes' }), false);
});
test('grid building layouts validate floors, snapped parts, roofs, and portable custom surface textures', () => {
  const building = {
    ...createBuildingDefinition(),
    roofStyle: 'corrugated' as const,
    roofMaterialId: 'wood',
    gridLayout: {
      width: 2,
      depth: 2,
      levels: 2,
      levelHeight: 2.6,
      walls: [
        { x: 0, z: 0, level: 0, side: 'north' as const, kind: 'door' as const, materialId: 'wood' },
        { x: 1, z: 0, level: 1, side: 'east' as const, kind: 'window' as const, materialId: 'metal' },
      ],
      floors: [
        { x: 0, z: 0, level: 0, materialId: 'wood' },
        { x: 0, z: 0, level: 1, materialId: 'custom' },
      ],
      parts: [
        { id: 'stairs-1', kind: 'stairs' as const, x: 1, z: 1, level: 0, rotation: 90 as const, materialId: 'metal' },
        { id: 'bridge-1', kind: 'bridge' as const, x: 0, z: 1, level: 1, rotation: 0 as const },
      ],
      materials: [
        { id: 'wood', name: 'Wood', builtinId: 'wasteland-wood' as const },
        { id: 'metal', name: 'Metal', builtinId: 'wasteland-metal' as const },
        { id: 'custom', name: 'Uploaded plaster', textureDataUri: png },
      ],
    },
  };
  const item = { id: 'grid-building', name: 'Grid building', width: 2, length: 2, displayMode: 'building' as const, building };
  const library = { items: [item], removedPresetIds: [] };
  assert.equal(isObstacleLibrary(library), true);
  assert.equal(obstacleLibraryItemAssetBytes(item), png.length);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{ ...item, building: { ...building, roofStyle: 'ruined' as const } }],
  }), true);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{
      ...item,
      building: { ...building, gridLayout: { ...building.gridLayout, parts: [{ ...building.gridLayout.parts[0], x: 2 }] } },
    }],
  }), false);
  assert.equal(isObstacleLibrary({
    ...library,
    items: [{
      ...item,
      building: { ...building, gridLayout: { ...building.gridLayout, walls: [building.gridLayout.walls[0], building.gridLayout.walls[0]] } },
    }],
  }), false);
});
test('portable campaign transfer preserves shotgun shack and custom building art and placements', () => {
  const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2w==';
  const webp = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==';
  const shotgunBuilding = createBuildingDefinition();
  shotgunBuilding.walls = {
    north: { textureDataUri: png, repeatX: 2, repeatY: 1, repeatAtEnds: true },
    east: { textureDataUri: png, repeatX: 2, repeatY: 1, repeatAtEnds: true },
    south: { textureDataUri: png, repeatX: 2, repeatY: 1, repeatAtEnds: true },
    west: { textureDataUri: png, repeatX: 2, repeatY: 1, repeatAtEnds: true },
  };
  shotgunBuilding.roofStyle = 'gable';
  shotgunBuilding.roofTextureDataUri = jpeg;
  shotgunBuilding.roofRepeatX = 2;
  shotgunBuilding.roofRepeatY = 1;
  shotgunBuilding.doorwaySide = 'south';
  shotgunBuilding.doorwayWidth = 0.95;
  shotgunBuilding.doorwayHeight = 2.1;
  shotgunBuilding.doorwayOffset = 1.525;
  shotgunBuilding.doorwayBlocksMovement = false;
  shotgunBuilding.doorwayBlocksSight = true;
  const shotgunShack = {
    id: 'preset-shotgun-shack',
    name: 'Shotgun shack',
    imageDataUri: png,
    width: 4,
    length: 3,
    displayMode: 'building' as const,
    building: shotgunBuilding,
  };

  const authoredBuilding = createBuildingDefinition();
  authoredBuilding.walls = {
    north: { textureDataUri: png, repeatX: 3, repeatY: 2, repeatAtEnds: true },
    east: { textureDataUri: gif, repeatX: 1, repeatY: 4, repeatAtEnds: false },
    south: { textureDataUri: jpeg, repeatX: 2, repeatY: 1, repeatAtEnds: true },
    west: { textureDataUri: webp, repeatX: 5, repeatY: 3, repeatAtEnds: false },
  };
  authoredBuilding.roofStyle = 'gable';
  authoredBuilding.roofTextureDataUri = gif;
  authoredBuilding.roofRepeatX = 4;
  authoredBuilding.roofRepeatY = 2;
  authoredBuilding.roofModelDataUri = 'data:model/gltf-binary;base64,AAAA';
  authoredBuilding.roofModelFormat = 'glb';
  authoredBuilding.roofModelName = 'Custom corrugated roof';
  authoredBuilding.roofTransform = {
    offsetX: 0.35, offsetY: -0.2, offsetZ: 0.15,
    rotationX: 12, rotationY: 90, rotationZ: -7, scale: 1.4,
  };
  const userBuilding = {
    id: 'authored-watchtower',
    name: 'Authored watchtower',
    width: 2,
    length: 2,
    displayMode: 'building' as const,
    building: authoredBuilding,
  };
  const obstacleLibrary = {
    items: [shotgunShack, userBuilding],
    removedPresetIds: [],
  };
  const placements = [
    { id: 'placed-shotgun-shack', name: 'Shotgun shack', libraryItemId: shotgunShack.id,
      q: 2, r: 3, width: 4, length: 3, facing: 0 },
    { id: 'placed-watchtower', name: 'Authored watchtower', libraryItemId: userBuilding.id,
      q: 7, r: 4, width: 2, length: 2, facing: 90 },
  ];
  const tacticalBoard = { ...createTacticalBoard(), grid: 'square' as const, obstacles: placements };
  const tacticalMaps = [{
    id: 'building-transfer-map',
    name: 'Building transfer map',
    board: tacticalBoard,
    crewLinks: {},
  }];
  const state = {
    campaignName: 'Building art transfer',
    tacticalBoard,
    tacticalMaps,
    activeTacticalMapId: tacticalMaps[0].id,
    obstacleLibrary,
    characters: [driver],
    customWeapons: [],
    customArmor: [],
    customBestiaryTemplates: [],
    initiativeEntries: [],
    currentRound: 1,
    combatActive: false,
    activeEntryId: null,
  };

  const exported = createCampaignBundle(state, []);
  const imported = parseCampaignFile(JSON.stringify(exported));
  assert.ok(imported.ok && imported.source === 'portable', 'the campaign export can be re-imported');
  if (!imported.ok || imported.source !== 'portable') return;

  const importedLibrary = imported.bundle.state.obstacleLibrary!;
  const importedShack = importedLibrary.items.find(item => item.id === shotgunShack.id);
  const importedAuthoredBuilding = importedLibrary.items.find(item => item.id === userBuilding.id);
  assert.deepEqual(importedShack?.building, shotgunBuilding,
    'the shotgun shack keeps its wall textures, roof texture, repeats, and doorway settings');
  assert.deepEqual(importedAuthoredBuilding?.building, authoredBuilding,
    'all four authored wall textures, roof texture/model, repeat settings, and roof transforms survive');

  for (const importedBoard of [
    imported.bundle.state.tacticalBoard,
    ...((imported.bundle.state.tacticalMaps ?? []).map(map => map.board)),
  ]) {
    assert.ok(importedBoard, 'the campaign keeps its tactical board');
    for (const placement of importedBoard.obstacles) {
      const expectedItem = obstacleLibrary.items.find(item => item.id === placement.libraryItemId);
      assert.ok(expectedItem, `placement ${placement.id} has a source library item`);
      assert.deepEqual(obstacleLibraryItemFor(placement, importedLibrary), expectedItem,
        `placement ${placement.id} still resolves to its imported campaign library item`);
    }
  }
});
test('map obstacles can reference one reusable campaign library image and STL', () => {
  const library = {
    items: [{
      id: 'campaign-obstacle-1', name: 'Barricade', imageDataUri: png, width: 2, length: 1,
      defaultHeight: 1.45, defaultExtrusionHeight: 0.9, customSupportHeight: true,
      occupiedCells: [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 1, r: 1 }],
      modelDataUri: 'data:model/stl;base64,AAAA', modelFormat: 'stl' as const,
    }],
    removedPresetIds: [],
  };
  const linkedObstacle = {
    id: 'placed-barricade', name: 'Barricade', libraryItemId: 'campaign-obstacle-1',
    q: 2, r: 3, width: 2, length: 1, facing: 0,
    height: library.items[0].defaultHeight,
    extrusionHeight: library.items[0].defaultExtrusionHeight,
    occupiedCells: library.items[0].occupiedCells,
  };
  const modelOnlyLibrary = {
    items: [{
      ...library.items[0],
      imageDataUri: undefined,
      modelPreviewDataUri: png,
    }],
    removedPresetIds: [],
  };
  assert.equal(obstacleImageDataUri(linkedObstacle, modelOnlyLibrary), undefined);
  const tacticalBoard = { ...createTacticalBoard(), grid: 'square' as const, obstacles: [linkedObstacle] };
  const otherMap = {
    id: 'map-two', name: 'Second map',
    board: { ...createTacticalBoard(), grid: 'square' as const, obstacles: [linkedObstacle] },
    crewLinks: {},
  };
  const maps = [
    { id: 'map-one', name: 'First map', board: tacticalBoard, crewLinks: {} },
    otherMap,
  ];
  assert.equal(isTacticalBoard(tacticalBoard), true);
  assert.equal(obstacleLibraryReferencesValidInCampaign(tacticalBoard, maps, library), true);
  assert.equal(obstacleLibraryReferencesValidInCampaign(tacticalBoard, maps, { items: [], removedPresetIds: [] }), false);

  const state = {
    campaignName: 'Shared obstacle assets',
    tacticalBoard,
    tacticalMaps: maps,
    activeTacticalMapId: 'map-one',
    obstacleLibrary: library,
    characters: [driver],
    customWeapons: [],
    customArmor: [],
    customBestiaryTemplates: [],
    initiativeEntries: [],
    currentRound: 1,
    combatActive: false,
    activeEntryId: null,
  };
  const bundle = createCampaignBundle(state, []);
  assert.equal(bundle.state.tacticalBoard?.obstacles[0].imageDataUri, undefined);
  assert.equal(bundle.state.obstacleLibrary?.items[0].imageDataUri, png);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(parsed.ok);
  if (parsed.ok && parsed.source === 'portable') {
    const importedLibraryItem = parsed.bundle.state.obstacleLibrary?.items[0];
    assert.equal(importedLibraryItem?.defaultHeight, 1.45, 'custom support height remains a library default');
    assert.equal(importedLibraryItem?.defaultExtrusionHeight, 0.9, 'custom visual height remains a library default');
    assert.equal(importedLibraryItem?.customSupportHeight, true);
    assert.deepEqual(importedLibraryItem?.occupiedCells, [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 1, r: 1 }]);

    const importedMap = parsed.bundle.state.tacticalMaps?.[1];
    assert.equal(importedMap?.board.grid, 'square');
    const importedObstacle = importedMap?.board.obstacles[0];
    assert.equal(importedObstacle?.libraryItemId, 'campaign-obstacle-1');
    assert.equal(importedObstacle?.height, 1.45, 'placed support height is retained');
    assert.equal(importedObstacle?.extrusionHeight, 0.9, 'placed visual height is retained');
    assert.deepEqual(importedObstacle?.occupiedCells, importedLibraryItem?.occupiedCells);
    assert.deepEqual(obstacleOccupiedCells(importedObstacle!, 'square'), [
      { q: 2, r: 3 }, { q: 3, r: 3 }, { q: 3, r: 4 },
    ]);
    assert.equal(tokenObstacleSupportElevation(
      makeBoardToken('supported-character', { q: 3, r: 4 }),
      [importedObstacle!],
      'square',
    ), 1.45, 'a character on the imported custom footprint stands at its custom support height');
    assert.equal(tokenObstacleSupportElevation(
      makeBoardToken('unaffected-character', { q: 4, r: 3 }),
      [importedObstacle!],
      'square',
    ), 0, 'the restored footprint does not expand to the artwork dimensions');
  }
  const broken = structuredClone(bundle);
  broken.state.obstacleLibrary!.items = [];
  assert.equal(parseCampaignFile(JSON.stringify(broken)).ok, false);
});
test('campaign JSON round-trips board skins, terrain, obstacles, queued paths and crew links', async () => {
  const vc = { ...spawnVehicleCharacter(vehicle, 'v'), vehicleCrew: { pilotCharacterId: driver.id } };
  const vt = { ...makeBoardToken(vc.id, { q: 4, r: 2 }, true), imageDataUri: gif, elevation: 2.25, extrusionHeight: 1.35 };
  const modelToken = {
    ...makeBoardToken(driver.id, { q: 3, r: 2 }),
    imageDataUri: png,
    modelDataUri: 'data:model/stl;base64,AAAA',
    modelFormat: 'stl' as const,
    modelName: 'oriented miniature',
    modelScale: 1.4,
    modelOffsetX: 0.15,
    modelOffsetY: -0.2,
    modelOffsetZ: 0.35,
    modelRotationX: 90,
    modelRotationY: 180,
    modelRotationZ: -45,
    modelColor: '#b84237',
    baseColor: '#397a44',
  };
  const verticalWall = {
    id: 'vertical-wall', name: 'Junk wall', q: 0, r: 0, width: 1, length: 1, facing: 0,
    imageDataUri: png, displayMode: 'vertical' as const, wallEdge: 0, thickness: 0.3,
    blocksMovement: true, blocksSight: true,
  };
  const buildingWall = {
    id: 'building-wall', name: 'Building wall', q: 4, r: 4, width: 4, length: 3,
    facing: 0, displayMode: 'building' as const, buildingRulesVersion: 1 as const,
    imageDataUri: png, blocksMovement: true, blocksSight: true,
    doorwaySide: 'south' as const, doorwayWidth: 0.95, doorwayHeight: 2.1, doorwayOffset: 1.525,
    doorwayBlocksMovement: false, doorwayBlocksSight: true,
  };
  const flatObstacle = {
    id: 'flat-obstacle', name: 'Rock', q: 2, r: 3, width: 2, length: 2, facing: 45,
    imageDataUri: png, displayMode: 'flat' as const, elevation: 0.5, height: 1.75,
  };
  const tacticalBoard = {
    ...board, grid: 'hex' as const, backgroundDataUri: png,
    tokens: [{ ...vt, path: planDriving(vt, vehicle, input, board) }, modelToken],
    obstacles: [flatObstacle, verticalWall, buildingWall],
  };
  const state = { campaignName: 'Tactical regression', tacticalBoard, characters: [driver, vc], customWeapons: [], customArmor: [], customAmmo: [],
    customBestiaryTemplates: [], initiativeEntries: [], currentRound: 1, combatActive: false, activeEntryId: null };
  const bundle = createCampaignBundle(state, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(parsed.ok);
  if (!parsed.ok || parsed.source !== 'portable') return assert.fail('Expected portable campaign bundle');
  const restored = await restoreCampaignPortraits(parsed.bundle, async () => { throw new Error('No external assets expected'); });
  assert.deepEqual(restored.state.tacticalBoard, tacticalBoard);
  assert.equal(restored.state.characters[1].vehicleCrew?.pilotCharacterId, driver.id);

  const importedWall = restored.state.tacticalBoard!.obstacles.find(obstacle => obstacle.id === verticalWall.id)!;
  assert.equal(importedWall.displayMode, 'vertical');
  assert.equal(importedWall.wallEdge, verticalWall.wallEdge);
  assert.equal(importedWall.thickness, verticalWall.thickness);
  assert.deepEqual(
    restored.state.tacticalBoard!.obstacles.find(obstacle => obstacle.id === buildingWall.id),
    buildingWall,
    'building doorway geometry and blocking choices survive campaign transfer',
  );
  assert.deepEqual(
    restored.state.tacticalBoard!.obstacles.find(obstacle => obstacle.id === flatObstacle.id),
    flatObstacle,
    'flat obstacle settings remain unchanged through campaign transfer',
  );
  const wallSource = makeBoardToken('wall-source', { q: 0, r: 0 });
  const wallTarget = makeBoardToken('wall-target', { q: 1, r: 0 });
  const importedWallBoard = { ...restored.state.tacticalBoard!, tokens: [wallSource, wallTarget] };
  assert.equal(boardPlacementBlocker(wallSource, importedWallBoard), undefined,
    'the anchor cell remains occupiable after import');
  assert.equal(boardPlacementBlocker(wallTarget, importedWallBoard), undefined,
    'the selected-edge neighbor remains occupiable after import');
  assert.equal(
    movementObstacleOnPath(wallSource, [{ q: 1, r: 0 }], importedWallBoard)?.id,
    verticalWall.id,
    'the imported wall blocks movement across its selected boundary',
  );
  assert.equal(boardSightline(wallSource, wallTarget, importedWallBoard).clear, false,
    'the imported wall blocks sight across its selected boundary');

  const legacyCampaign = {
    ...state,
    tacticalBoard: {
      ...tacticalBoard,
      obstacles: [{
        id: 'legacy-flat', name: 'Legacy rock', q: 2, r: 3, width: 1, length: 1, facing: 0,
        imageDataUri: png,
      }],
    },
  };
  const legacyParsed = parseCampaignFile(JSON.stringify(legacyCampaign));
  assert.ok(legacyParsed.ok && legacyParsed.source === 'legacy',
    'older raw campaigns with flat obstacles and no wall settings remain loadable');
  if (legacyParsed.ok) {
    assert.equal(legacyParsed.state.tacticalBoard?.obstacles[0].displayMode, undefined,
      'an older obstacle without a display mode retains the legacy flat default');
  }

  const invalid = structuredClone(bundle);
  invalid.state.tacticalBoard!.tokens[0].imageDataUri = 'file:///another-device.png';
  assert.equal(parseCampaignFile(JSON.stringify(invalid)).ok, false);
  assert.equal(parseCampaignFile(JSON.stringify({ ...state, tacticalBoard: undefined })).ok, true);
  const legacy = structuredClone(bundle);
  delete legacy.state.tacticalBoard!.obstacles[0].blocksMovement;
  delete legacy.state.tacticalBoard!.obstacles[0].blocksSight;
  delete legacy.state.tacticalBoard!.obstacles[0].providesCover;
  delete legacy.state.tacticalBoard!.obstacles[0].occupiedCells;
  assert.equal(parseCampaignFile(JSON.stringify(legacy)).ok, true, 'old sticker obstacles remain loadable');
});
