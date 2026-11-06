import assert from 'node:assert/strict';
import test from 'node:test';
import type { Character } from '../context/types.ts';
import {
  assignVehicleSeatExclusive,
  boardedIds,
  findVehicleCrewAssignment,
  vehicleCrewBadgeOffset,
  vehicleCrewIds,
} from '../components/tactical/crew.ts';
import { createTacticalBoard, makeBoardToken, type TacticalBoard } from './tacticalBoard.ts';

const actor = (id: string, extras: Partial<Character> = {}) => ({
  id,
  inStorage: false,
  ...extras,
}) as Character;

test('passenger assignments board characters and are exclusive with pilot and gunner seats', () => {
  const vehicle = actor('vehicle', {
    vehicle: { id: 'car', name: 'Car' } as Character['vehicle'],
  });
  const passenger = actor('passenger');
  let currentVehicle = vehicle;
  let board: TacticalBoard = {
    ...createTacticalBoard(),
    tokens: [
      makeBoardToken('vehicle', { q: 4, r: 3 }),
      makeBoardToken('passenger', { q: 1, r: 1 }),
    ],
  };
  const updateCharacter = (character: Character) => {
    if (character.id === 'vehicle') currentVehicle = character;
  };
  const updateBoard = (update: (value: TacticalBoard) => TacticalBoard) => { board = update(board); };

  assignVehicleSeatExclusive({
    characters: [currentVehicle, passenger],
    vehicleId: 'vehicle',
    seat: { kind: 'passenger', seatNumber: 1 },
    crewId: passenger.id,
    updateCharacter,
    updateBoard,
  });
  assert.equal(currentVehicle.vehicleCrew?.passengerCharacterIds?.['1'], passenger.id);
  assert.ok(boardedIds([currentVehicle, passenger]).has(passenger.id));
  assert.equal(board.tokens.some(token => token.characterId === passenger.id), false);

  assignVehicleSeatExclusive({
    characters: [currentVehicle, passenger],
    vehicleId: 'vehicle',
    seat: { kind: 'pilot' },
    crewId: passenger.id,
    updateCharacter,
    updateBoard,
  });
  assert.equal(currentVehicle.vehicleCrew?.passengerCharacterIds?.['1'], undefined);
  assert.equal(currentVehicle.vehicleCrew?.pilotCharacterId, passenger.id);
  assert.deepEqual(vehicleCrewIds(currentVehicle), [passenger.id]);

  assignVehicleSeatExclusive({
    characters: [currentVehicle, passenger],
    vehicleId: 'vehicle',
    seat: { kind: 'pilot' },
    crewId: undefined,
    updateCharacter,
    updateBoard,
  });
  assert.equal(boardedIds([currentVehicle, passenger]).has(passenger.id), false);
  assert.equal(board.tokens.some(token => token.characterId === passenger.id), true);
});

test('vehicle occupants resolve to the correct vehicle and crew position', () => {
  const vehicle = actor('vehicle', {
    name: 'Canyonero SUV',
    vehicle: { id: 'suv', name: 'SUV' } as Character['vehicle'],
    vehicleCrew: {
      pilotCharacterId: 'pilot',
      gunnerCharacterId: 'gunner',
      passengerCharacterIds: { '2': 'passenger' },
    },
  });
  const characters = [vehicle, actor('pilot'), actor('gunner'), actor('passenger')];

  assert.deepEqual(findVehicleCrewAssignment(characters, 'pilot'), { vehicle, seat: { kind: 'pilot' } });
  assert.deepEqual(findVehicleCrewAssignment(characters, 'gunner'), { vehicle, seat: { kind: 'gunner' } });
  assert.deepEqual(findVehicleCrewAssignment(characters, 'passenger'), { vehicle, seat: { kind: 'passenger', seatNumber: 2 } });
  assert.equal(findVehicleCrewAssignment(characters, 'unassigned'), null);
  assert.equal(findVehicleCrewAssignment([{ ...vehicle, inStorage: true }, ...characters.slice(1)], 'pilot'), null);
});

test('replacing an occupied passenger seat restores the released character to the vehicle token', () => {
  const oldPassenger = actor('old-passenger');
  const newPassenger = actor('new-passenger');
  const vehicle = actor('vehicle', {
    vehicle: { id: 'van', name: 'Van' } as Character['vehicle'],
    vehicleCrew: { passengerCharacterIds: { '1': oldPassenger.id } },
  });
  let currentVehicle = vehicle;
  let board: TacticalBoard = {
    ...createTacticalBoard(),
    tokens: [makeBoardToken('vehicle', { q: 2, r: 5 })],
  };

  assignVehicleSeatExclusive({
    characters: [vehicle, oldPassenger, newPassenger],
    vehicleId: vehicle.id,
    seat: { kind: 'passenger', seatNumber: 1 },
    crewId: newPassenger.id,
    updateCharacter: character => { if (character.id === vehicle.id) currentVehicle = character; },
    updateBoard: update => { board = update(board); },
  });

  assert.equal(currentVehicle.vehicleCrew?.passengerCharacterIds?.['1'], newPassenger.id);
  assert.equal(board.tokens.some(token => token.characterId === newPassenger.id), false);
  assert.equal(board.tokens.some(token => token.characterId === oldPassenger.id), true);
});

test('vehicle crew portraits include every occupied seat and stay centered as a row', () => {
  const vehicle = actor('vehicle', {
    vehicleCrew: {
      pilotCharacterId: 'pilot',
      gunnerCharacterId: 'gunner',
      passengerCharacterIds: { '1': 'passenger-1', '2': 'passenger-2' },
    },
  });
  assert.deepEqual(vehicleCrewIds(vehicle), ['pilot', 'gunner', 'passenger-1', 'passenger-2']);

  const offsets = vehicleCrewIds(vehicle).map((_, index, crew) => vehicleCrewBadgeOffset(index, crew.length, 14));
  assert.deepEqual(offsets, [-21, -7, 7, 21]);
  assert.equal(offsets.reduce((sum, offset) => sum + offset, 0), 0);
  assert.equal(vehicleCrewBadgeOffset(0, 1, 14), 0);
});
