import assert from 'node:assert/strict';
import test from 'node:test';
import type { CampaignStateSnapshot } from './portableExports.ts';
import { createCampaignBundle, parseCampaignFile } from './portableExports.ts';
import { importCampaignFileToLibrary } from './campaignLibraryImport.ts';
import type { SavedCampaignRecord } from './nativeCampaignLibrary.ts';

const validLegacyCampaign = JSON.stringify({
  campaignName: 'Imported campaign',
  characters: [],
  customWeapons: [],
  customArmor: [],
  customBestiaryTemplates: [],
  initiativeEntries: [],
  currentRound: 0,
  combatActive: false,
  activeEntryId: null,
});

test('Campaign Library upload rejects invalid campaign files before saving', async () => {
  const library: SavedCampaignRecord[] = [];
  const activeCampaign = { name: 'Current campaign', marker: 'unchanged' };
  const activeBefore = JSON.stringify(activeCampaign);
  let saveCalls = 0;

  for (const [label, json] of [
    ['invalid JSON', '{'],
    ['missing campaign data', '{}'],
    ['invalid legacy campaign record', JSON.stringify({
      characters: [{ id: 'incomplete', name: 'Incomplete' }],
      customWeapons: [],
      customArmor: [],
      customBestiaryTemplates: [],
      initiativeEntries: [],
    })],
  ] as const) {
    await assert.rejects(
      importCampaignFileToLibrary(
        json,
        `${label}.json`,
        async () => [],
        async record => {
          saveCalls += 1;
          library.push(record);
        },
      ),
      /./,
      `${label} is rejected`,
    );
    assert.equal(saveCalls, 0, `${label} never reaches storage`);
    assert.deepEqual(library, [], `${label} creates no saved-library entry`);
    assert.equal(JSON.stringify(activeCampaign), activeBefore, `${label} leaves active campaign unchanged`);
  }
});

test('Campaign Library upload keeps the library and active campaign unchanged when storage fails', async () => {
  const library: SavedCampaignRecord[] = [];
  const activeCampaign = { name: 'Current campaign', marker: 'unchanged' };
  const activeBefore = JSON.stringify(activeCampaign);
  let saveCalls = 0;

  await assert.rejects(
    importCampaignFileToLibrary(
      validLegacyCampaign,
      'new-campaign.json',
      async () => [],
      async () => {
        saveCalls += 1;
        throw new Error('Storage write failed.');
      },
    ),
    /Storage write failed/,
  );

  assert.equal(saveCalls, 1, 'the valid upload reaches the storage write');
  assert.deepEqual(library, [], 'a failed storage write adds no library record');
  assert.equal(JSON.stringify(activeCampaign), activeBefore, 'a failed storage write leaves active campaign unchanged');
});

test('Campaign Library upload stores only a validated portable campaign', async () => {
  const library: SavedCampaignRecord[] = [];
  const state = {
    characters: [],
    customWeapons: [],
    customArmor: [],
    customBestiaryTemplates: [],
    initiativeEntries: [],
    currentRound: 0,
    combatActive: false,
    activeEntryId: null,
  } as unknown as CampaignStateSnapshot;
  const bundle = createCampaignBundle(state, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(parsed.ok && parsed.source === 'portable', 'test fixture is a valid portable campaign');

  const record = await importCampaignFileToLibrary(
    JSON.stringify(bundle),
    'validated-campaign.json',
    async () => assert.fail('portable campaigns already contain their embedded assets'),
    async saved => { library.push(saved); },
  );

  assert.equal(record.name, 'validated-campaign');
  assert.deepEqual(library, [record], 'the validated record is persisted exactly once');
  const saved = parseCampaignFile(record.campaignJson);
  assert.ok(saved.ok && saved.source === 'portable', 'the saved record contains a valid portable campaign');
});
