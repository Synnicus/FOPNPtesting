import assert from 'node:assert/strict';
import test from 'node:test';
import UPNG from 'upng-js';
import {
  buildingRoofRise,
  buildingWallSegmentPlacement,
  gabledRoofPanelPlacements,
  pyramidRoofTriangles,
  sampleBuildingCornerBeamColor,
} from './buildingGeometry.ts';
import { createBuildingDefinition, isObstacleLibrary } from './tacticalBoard.ts';

const closeTo = (actual: number, expected: number) => assert.ok(
  Math.abs(actual - expected) < 1e-6,
  `expected ${actual} to be close to ${expected}`,
);

test('gabled roof panels meet at the ridge and span the building width', () => {
  const width = 4;
  const depth = 3;
  const wallHeight = 2;
  const rise = buildingRoofRise('gable', width, depth);
  const panels = gabledRoofPanelPlacements(width, depth, wallHeight);

  assert.equal(panels.length, 2);
  for (const panel of panels) {
    assert.equal(panel.panelWidth, width);
    const ridgeY = panel.centerY + (panel.slopeLength / 2) * Math.cos(panel.rotationX);
    const ridgeZ = panel.centerZ + (panel.slopeLength / 2) * Math.sin(panel.rotationX);
    const eaveY = panel.centerY - (panel.slopeLength / 2) * Math.cos(panel.rotationX);
    const eaveZ = panel.centerZ - (panel.slopeLength / 2) * Math.sin(panel.rotationX);
    closeTo(ridgeY, wallHeight + rise);
    closeTo(ridgeZ, 0);
    closeTo(eaveY, wallHeight);
    closeTo(Math.abs(eaveZ), depth / 2);
  }
});

test('pyramid roof is four triangular panels sharing one centered peak', () => {
  const width = 4;
  const depth = 3;
  const wallHeight = 2;
  const faces = pyramidRoofTriangles(width, depth, wallHeight);
  const expectedPeak = [0, wallHeight + buildingRoofRise('pyramid', width, depth), 0];

  assert.equal(faces.length, 4);
  for (const face of faces) {
    assert.equal(face.filter(vertex => vertex[0] === 0 && vertex[2] === 0).length, 1);
    assert.ok(face.some(vertex => vertex.every((part, index) => part === expectedPeak[index])));
  }
  const corners = new Set(faces.flatMap(face => face
    .filter(vertex => vertex[1] === wallHeight)
    .map(vertex => vertex.join(','))));
  assert.deepEqual([...corners].sort(), [
    '-2,2,-1.5', '-2,2,1.5', '2,2,-1.5', '2,2,1.5',
  ]);
});

test('wall panels overlap at outside corners without extending into doorway openings', () => {
  const run = 4;
  const overlap = 0.08;
  const fullWall = buildingWallSegmentPlacement(run, 0, run, overlap);
  const doorStart = 1.2;
  const doorWidth = 0.9;
  const left = buildingWallSegmentPlacement(run, 0, doorStart, overlap);
  const opening = buildingWallSegmentPlacement(run, doorStart, doorStart + doorWidth, overlap);
  const right = buildingWallSegmentPlacement(run, doorStart + doorWidth, run, overlap);

  closeTo(fullWall.centerOffset, 0);
  closeTo(fullWall.length, run + overlap * 2);
  closeTo(opening.length, doorWidth);
  closeTo(left.length + right.length + opening.length, run + overlap * 2);
});

test('corner beams default to the most common supported wall-texture color', () => {
  const pixels = new Uint8Array([
    160, 100, 60, 255, 160, 100, 60, 255,
    160, 100, 60, 255, 160, 100, 60, 255,
  ]);
  const png = `data:image/png;base64,${Buffer.from(UPNG.encode([pixels.buffer], 2, 2, 0)).toString('base64')}`;
  const building = createBuildingDefinition();
  building.walls.north.textureDataUri = png;
  building.walls.east.textureDataUri = png;
  building.walls.south.textureDataUri = png;

  assert.equal(building.cornerBeams, true);
  assert.match(sampleBuildingCornerBeamColor(building) ?? '', /^#[0-9a-f]{6}$/i);
});

test('building prop placements persist only when their reusable library asset exists', () => {
  const building = createBuildingDefinition();
  building.gridLayout = {
    width: 1,
    depth: 1,
    levels: 1,
    levelHeight: 2.6,
    walls: [],
    floors: [],
    parts: [],
    materials: [],
    props: [{
      id: 'placed-barrel',
      libraryItemId: 'barrel',
      x: 0,
      z: 0,
      level: 0,
      rotation: 45,
      scale: 1,
    }],
  };
  const library = {
    removedPresetIds: [],
    items: [
      {
        id: 'test-building',
        name: 'Test building',
        width: 1,
        length: 1,
        displayMode: 'building' as const,
        building,
      },
      { id: 'barrel', name: 'Barrel', width: 1, length: 1, fo3ModelPath: 'meshes/props/barrel.nif' },
    ],
  };

  assert.equal(isObstacleLibrary(library), true);
  assert.equal(isObstacleLibrary({ ...library, items: [library.items[0]] }), false);
  const perimeterBuilding = {
    ...library.items[0],
    building: {
      ...building,
      gridLayout: {
        ...building.gridLayout!,
        props: [{ ...building.gridLayout!.props![0], x: -1, z: 1 }],
      },
    },
  };
  assert.equal(isObstacleLibrary({ ...library, items: [perimeterBuilding, library.items[1]] }), true);
  const outsideLimitBuilding = {
    ...perimeterBuilding,
    building: {
      ...perimeterBuilding.building,
      gridLayout: {
        ...perimeterBuilding.building.gridLayout!,
        props: [{ ...perimeterBuilding.building.gridLayout!.props![0], x: -2 }],
      },
    },
  };
  assert.equal(isObstacleLibrary({ ...library, items: [outsideLimitBuilding, library.items[1]] }), false);
});
