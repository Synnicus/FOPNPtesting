import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compactCampaignSnapshotState,
  loadCampaignSnapshot,
  restoreCampaignBoardAppearances,
  saveCampaignSnapshot,
} from './campaignPersistence.ts';
import type { Character } from '../context/types.ts';
import type { TacticalBoard } from './tacticalBoard.ts';

function boardWithToken(modelDataUri?: string): TacticalBoard {
  return {
    tokens: [{
      characterId: 'character',
      q: 1,
      r: 1,
      width: 1,
      length: 1,
      facing: 0,
      speedKph: 0,
      ...(modelDataUri ? { modelDataUri, modelFormat: 'glb' as const, modelName: 'large model' } : {}),
    }],
  } as unknown as TacticalBoard;
}

test('campaign snapshots store each character 3D model once and restore it to saved maps', () => {
  const modelDataUri = `data:model/gltf-binary;base64,${'A'.repeat(120_000)}`;
  const state = {
    characters: [{
      id: 'character',
      boardAppearance: { modelDataUri, modelFormat: 'glb' as const, modelName: 'large model' },
    } as Character],
    tacticalBoard: boardWithToken(modelDataUri),
    tacticalMaps: [{ id: 'arena', board: boardWithToken(modelDataUri) }],
  };

  const compact = compactCampaignSnapshotState(state);
  assert.equal(compact.characters[0].boardAppearance?.modelDataUri, modelDataUri);
  assert.equal(compact.tacticalBoard.tokens[0].modelDataUri, undefined);
  assert.equal(compact.tacticalMaps[0].board.tokens[0].modelDataUri, undefined);
  assert.ok(JSON.stringify(compact).length < JSON.stringify(state).length / 2);

  const restored = restoreCampaignBoardAppearances(compact);
  assert.equal(restored.tacticalBoard.tokens[0].modelDataUri, modelDataUri);
  assert.equal(restored.tacticalMaps[0].board.tokens[0].modelDataUri, modelDataUri);
});

test('campaign snapshot compaction migrates legacy token models and respects explicitly cleared appearance', () => {
  const modelDataUri = 'data:model/stl;base64,QUJD';
  const legacy = compactCampaignSnapshotState({
    characters: [{ id: 'character' } as Character],
    tacticalBoard: boardWithToken(modelDataUri),
    tacticalMaps: [{ id: 'arena', board: boardWithToken(modelDataUri) }],
  });
  assert.equal(legacy.characters[0].boardAppearance?.modelDataUri, modelDataUri);
  assert.equal(legacy.tacticalBoard.tokens[0].modelDataUri, undefined);

  const cleared = compactCampaignSnapshotState({
    characters: [{ id: 'character', boardAppearance: {} } as Character],
    tacticalBoard: boardWithToken(modelDataUri),
    tacticalMaps: [{ id: 'arena', board: boardWithToken(modelDataUri) }],
  });
  assert.equal(cleared.tacticalBoard.tokens[0].modelDataUri, undefined);
  assert.equal(restoreCampaignBoardAppearances(cleared).tacticalBoard.tokens[0].modelDataUri, undefined);
});

test('campaign snapshot save reports rejected storage writes', async () => {
  const storage = {
    setItem: async () => {
      throw new Error('storage unavailable');
    },
  };

  assert.equal(await saveCampaignSnapshot(storage, 'campaign', '{"campaignName":"Test"}'), false);
});

test('campaign snapshot save reports successful storage writes', async () => {
  const writes: string[] = [];
  const storage = {
    setItem: async (key: string, value: string) => {
      writes.push(`${key}:${value}`);
    },
  };

  assert.equal(await saveCampaignSnapshot(storage, 'campaign', '{"campaignName":"Test"}'), true);
  assert.deepEqual(writes, ['campaign:{"campaignName":"Test"}']);
});

test('custom gear tag labels survive campaign snapshot save and reload', async () => {
  const campaign = {
    characters: [],
    tacticalBoard: boardWithToken(),
    tacticalMaps: [{ id: 'arena', board: boardWithToken() }],
    customWeapons: [{
      id: 'tagged-weapon',
      tags: ['missing-weapon-tag'],
      tagLabels: { 'missing-weapon-tag': 'Pulse Weapon' },
    }],
    customArmor: [{
      id: 'tagged-armor',
      tags: ['missing-armor-tag'],
      tagLabels: { 'missing-armor-tag': 'Ceramic Armor' },
    }],
  };
  const compact = compactCampaignSnapshotState(campaign);
  let saved: string | null = null;
  const storage = {
    setItem: async (_key: string, value: string) => { saved = value; },
    getItem: async (_key: string) => saved,
  };

  assert.equal(await saveCampaignSnapshot(storage, 'campaign', JSON.stringify(compact)), true);
  const reloaded = await loadCampaignSnapshot(storage, 'campaign');
  assert.ok(reloaded);
  const restored = JSON.parse(reloaded);
  assert.deepEqual(restored.customWeapons[0].tagLabels, campaign.customWeapons[0].tagLabels);
  assert.deepEqual(restored.customArmor[0].tagLabels, campaign.customArmor[0].tagLabels);
});

test('campaign snapshot loading falls back to platform storage when IndexedDB is unavailable', async () => {
  const storedValue = '{"campaignName":"Existing campaign"}';
  const storage = {
    getItem: async (key: string) => key === 'campaign' ? storedValue : null,
    setItem: async () => {},
  };
  assert.equal(await loadCampaignSnapshot(storage, 'campaign'), storedValue);
});
