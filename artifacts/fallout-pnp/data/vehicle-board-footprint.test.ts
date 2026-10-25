import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { DEFAULT_VEHICLE_BOARD_FOOTPRINTS, vehicleBoardFootprint } from './vehicles.ts';
import { boardPlacementBlocker, createTacticalBoard, footprint, makeBoardToken, type BoardObstacle } from './tacticalBoard.ts';
import type { VehicleCategory } from '../context/types';

test('vehicle board footprints provide a default for every vehicle category', () => {
  for (const category of Object.keys(DEFAULT_VEHICLE_BOARD_FOOTPRINTS) as VehicleCategory[]) {
    const defaults = DEFAULT_VEHICLE_BOARD_FOOTPRINTS[category];
    assert.deepEqual(vehicleBoardFootprint({ category }), defaults);
    assert.ok(defaults.width >= 1 && defaults.length >= 1);
  }
});

test('custom vehicle footprints are rounded and limited to the supported map range', () => {
  assert.deepEqual(vehicleBoardFootprint({ category: 'car', boardHexWidth: 2.8, boardHexLength: 4.2 }), {
    width: 3,
    length: 4,
  });
  assert.deepEqual(vehicleBoardFootprint({ category: 'car', boardHexWidth: -2, boardHexLength: 24 }), {
    width: 1,
    length: 12,
  });
});

test('placement checks use every cell in the full rotated vehicle footprint', () => {
  const board = createTacticalBoard();
  const vehicle = makeBoardToken('truck', { q: 20, r: 20 }, true, { width: 3, length: 5 });
  vehicle.facing = 60;
  const occupiedCell = footprint(vehicle, board.grid)[footprint(vehicle, board.grid).length - 1];
  board.tokens.push(makeBoardToken('guard', occupiedCell));

  assert.deepEqual(boardPlacementBlocker(vehicle, board), { kind: 'combatant', characterId: 'guard' });
  assert.equal(boardPlacementBlocker(vehicle, board, { excludeCharacterId: 'truck' })?.kind, 'combatant');
  assert.equal(boardPlacementBlocker(vehicle, board, { ignoreCombatants: true }), undefined);
});

test('placement checks respect movement-blocking obstacle cells but ignore visual-only obstacles', () => {
  const board = createTacticalBoard();
  const vehicle = makeBoardToken('truck', { q: 20, r: 20 }, true, { width: 3, length: 5 });
  const occupiedCell = footprint(vehicle, board.grid)[0];
  const obstacle: BoardObstacle = {
    id: 'barrier', name: 'Concrete barrier', imageDataUri: 'data:image/png;base64,AA==',
    q: occupiedCell.q, r: occupiedCell.r, width: 1, length: 1, facing: 0,
  };
  board.obstacles.push(obstacle);
  assert.equal(boardPlacementBlocker(vehicle, board), undefined);

  board.obstacles[0] = { ...obstacle, blocksMovement: true };
  assert.deepEqual(boardPlacementBlocker(vehicle, board, { ignoreCombatants: true }), {
    kind: 'obstacle', id: 'barrier', name: 'Concrete barrier',
  });
});
