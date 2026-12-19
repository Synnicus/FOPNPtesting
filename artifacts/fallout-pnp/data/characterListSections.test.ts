import assert from 'node:assert/strict';
import test from 'node:test';
import type { Character } from '../context/types.ts';
import {
  createCharacterListSections,
  getCharacterListSectionMembers,
} from './characterListSections.ts';

const character = (
  id: string,
  type: 'pc' | 'npc',
  isVehicle = false,
) => ({
  id,
  type,
  ...(isVehicle ? { vehicle: {} as Character['vehicle'] } : {}),
}) as Character;

test('character cards group as players, NPCs, then vehicles while retaining order within each group', () => {
  const source = [
    character('npc-1', 'npc'),
    character('vehicle-1', 'npc', true),
    character('pc-1', 'pc'),
    character('npc-2', 'npc'),
    character('pc-2', 'pc'),
    character('vehicle-2', 'pc', true),
  ];

  assert.deepEqual(
    createCharacterListSections(source).map(section => ({
      key: section.key,
      title: section.title,
      ids: section.data.map(item => item.id),
    })),
    [
      { key: 'players', title: 'Player Characters', ids: ['pc-1', 'pc-2'] },
      { key: 'npcs', title: 'NPCs / Enemies', ids: ['npc-1', 'npc-2'] },
      { key: 'vehicles', title: 'Vehicles', ids: ['vehicle-1', 'vehicle-2'] },
    ],
  );
});

test('empty character groups are omitted and move controls can stay within their group', () => {
  const pc1 = character('pc-1', 'pc');
  const pc2 = character('pc-2', 'pc');
  const npc = character('npc-1', 'npc');
  const vehicle = character('vehicle-1', 'npc', true);

  assert.deepEqual(
    createCharacterListSections([pc1, pc2]).map(section => section.key),
    ['players'],
  );
  assert.deepEqual(
    getCharacterListSectionMembers([pc1, npc, pc2, vehicle], pc2).map(item => item.id),
    ['pc-1', 'pc-2'],
  );
  assert.deepEqual(
    getCharacterListSectionMembers([pc1, npc, pc2, vehicle], vehicle).map(item => item.id),
    ['vehicle-1'],
  );
});
