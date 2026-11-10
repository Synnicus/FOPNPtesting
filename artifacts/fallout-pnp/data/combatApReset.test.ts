import assert from 'node:assert/strict';
import test from 'node:test';
import { getVisualizerAPResetCharacterIds } from './combatApReset.ts';

test('visualizer AP reset includes scene and initiative characters, but not vehicles, devices, or stored characters', () => {
  const characterIds = getVisualizerAPResetCharacterIds(
    [
      { characterId: 'initiative-only' },
      { characterId: 'vehicle' },
      { characterId: 'initiative-only' },
    ],
    [
      { characterId: 'board-only' },
      { characterId: 'device' },
      { characterId: null },
    ],
    [
      { id: 'board-only' },
      { id: 'initiative-only' },
      { id: 'vehicle', vehicle: { topSpeed: 140 } },
      { id: 'device', combatDevice: true },
      { id: 'stored', inStorage: true },
      { id: 'off-scene' },
    ],
  );

  assert.deepEqual(characterIds, ['board-only', 'initiative-only']);
});
