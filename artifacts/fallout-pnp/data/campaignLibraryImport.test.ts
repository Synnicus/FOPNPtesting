import assert from 'node:assert/strict';
import test from 'node:test';
import type { CampaignStateSnapshot } from './portableExports.ts';
import { createCampaignBundle, parseCampaignFile } from './portableExports.ts';
import {
  importCampaignFileToLibrary,
  campaignLibraryImportErrorMessage,
} from './campaignLibraryImport.ts';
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

  for (const [label, json, expectedMessage] of [
    ['invalid JSON', '{', 'This file is not valid JSON.'],
    ['missing campaign data', 'null', 'This file is missing required campaign data.'],
    ['invalid legacy campaign record', JSON.stringify({
      characters: [{ id: 'incomplete', name: 'Incomplete' }],
      customWeapons: [],
      customArmor: [],
      customBestiaryTemplates: [],
      initiativeEntries: [],
    }), 'This campaign file contains invalid data.'],
    ['unsupported campaign format version', JSON.stringify({
      format: 'fallout-pnp-portable',
      version: 2,
      kind: 'campaign',
    }), 'This campaign file uses an unsupported format version.'],
    ['individual asset export', JSON.stringify({
      format: 'fallout-pnp-portable',
      version: 1,
      kind: 'character',
    }), 'Choose a campaign export, not an individual asset file.'],
    ['incomplete campaign export', JSON.stringify({
      format: 'fallout-pnp-portable',
      version: 1,
      kind: 'campaign',
      state: {},
      assets: [],
    }), 'This campaign export is incomplete or damaged.'],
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
      error => {
        assert.equal((error as Error).message, expectedMessage, `${label} displays its specific explanation`);
        return true;
      },
    );
    assert.equal(saveCalls, 0, `${label} never reaches storage`);
    assert.deepEqual(library, [], `${label} creates no saved-library entry`);
    assert.equal(JSON.stringify(activeCampaign), activeBefore, `${label} leaves active campaign unchanged`);
  }
});

test('Campaign Library upload maps every parser failure to its displayed explanation', () => {
  for (const [source, displayed] of [
    ['The selected file is not valid JSON.', 'This file is not valid JSON.'],
    ['The selected file does not contain campaign data.', 'This file is missing required campaign data.'],
    ['The selected file is not a campaign export.', 'This campaign file contains invalid data.'],
    ['Campaign export version 17 is not supported.', 'This campaign file uses an unsupported format version.'],
    [
      'Choose a campaign export rather than an individual asset file.',
      'Choose a campaign export, not an individual asset file.',
    ],
    ['The campaign export is incomplete or damaged.', 'This campaign export is incomplete or damaged.'],
    [
      'The campaign contains too much portrait data to import safely.',
      'This campaign contains too much portrait data to import safely.',
    ],
  ] as const) {
    assert.equal(
      campaignLibraryImportErrorMessage(source),
      displayed,
      `${source} is converted to its user-facing message`,
    );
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
    /Campaign could not be added to the library\. Your saved campaigns were kept\./,
  );

  assert.equal(saveCalls, 1, 'the valid upload reaches the storage write');
  assert.deepEqual(library, [], 'a failed storage write adds no library record');
  assert.equal(JSON.stringify(activeCampaign), activeBefore, 'a failed storage write leaves active campaign unchanged');
});

test('Campaign Library upload explains unavailable and full storage separately', async () => {
  for (const [name, error, expected] of [
    [
      'unavailable browser storage',
      new Error('Browser campaign storage is unavailable.'),
      'Browser campaign storage is unavailable.',
    ],
    [
      'full storage',
      Object.assign(new Error('The operation failed.'), { name: 'QuotaExceededError' }),
      'Campaign library storage is full. Free up storage space and try again.',
    ],
  ] as const) {
    await assert.rejects(
      importCampaignFileToLibrary(
        validLegacyCampaign,
        'new-campaign.json',
        async () => [],
        async () => { throw error; },
      ),
      caught => {
        assert.equal((caught as Error).message, expected, `${name} shows an actionable explanation`);
        return true;
      },
    );
  }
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
