import assert from 'node:assert/strict';
import test from 'node:test';
import { saveCampaignSnapshot } from './campaignPersistence.ts';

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
