import assert from 'node:assert/strict';
import test from 'node:test';
import type { CampaignMap } from '../context/types.ts';
import { BUILT_IN_BESTIARY, spawnBestiaryTemplate } from './bestiary.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';
import {
  createCampaignBundle,
  parseCampaignFile,
  portraitAsset,
  restoreCampaignPortraits,
} from './portableExports.ts';
import {
  deleteNativeCampaign,
  recoverNativeCampaigns,
  saveNativeCampaign,
  type CampaignArchiveFiles,
  type SavedCampaignRecord,
} from './nativeCampaignLibrary.ts';

const name = 'campaign-1.json';
const pending = `${name}.pending`;
const backup = `${name}.backup`;
const character = spawnBestiaryTemplate(BUILT_IN_BESTIARY[0], BUILT_IN_WEAPONS, 'Original NPC', 'npc-1');
const map: CampaignMap = {
  id: 'map-1', name: 'Original map', description: 'Embedded map',
  imageDataUri: 'data:image/png;base64,aGVsbG8=',
  markerIcons: [{ id: 'icon-1', name: 'Town', imageDataUri: 'data:image/png;base64,aWNvbg==' }],
  locations: [{ id: 'town', name: 'Town', description: 'Town marker', x: 0.5, y: 0.5, iconId: 'icon-1' }], party: [],
};
const portrait = portraitAsset(character.id, 'image/png', 'aGVsbG8=');
assert.ok(portrait);
const bundle = createCampaignBundle({
  characters: [character], customWeapons: [], customArmor: [],
  customBestiaryTemplates: [], initiativeEntries: [], currentRound: 1,
  combatActive: false, activeEntryId: null, campaignMaps: [map],
}, [portrait]);
const oldRecord: SavedCampaignRecord = {
  id: 'campaign-1', name: 'Original campaign', description: 'Keep me', updatedAt: 1,
  campaignJson: JSON.stringify(bundle),
};
const replacement: SavedCampaignRecord = {
  ...oldRecord, name: 'Replacement', description: 'New description', updatedAt: 2,
  campaignJson: JSON.stringify(createCampaignBundle({
    ...bundle.state, characters: [{ ...character, name: 'New NPC' }],
  }, bundle.assets)),
};

class MemoryFiles implements CampaignArchiveFiles {
  data = new Map<string, string>();
  before: (operation: string) => void = () => {};
  after: (operation: string) => void = () => {};
  constructor(initial: [string, string][] = [[name, JSON.stringify(oldRecord)]]) {
    this.data = new Map(initial);
  }
  names() { return [...this.data.keys()]; }
  read(key: string) { this.before(`read:${key}`); return this.data.get(key) ?? null; }
  write(key: string, text: string) {
    this.before(`write:${key}`);
    this.data.set(key, text);
    this.after(`write:${key}`);
  }
  move(from: string, to: string) {
    const operation = `move:${from}:${to}`;
    this.before(operation);
    assert.ok(this.data.has(from), 'source must exist');
    assert.ok(!this.data.has(to), 'never overwrite a rename destination');
    this.data.set(to, this.data.get(from)!);
    this.data.delete(from);
    this.after(operation);
  }
  remove(key: string) {
    this.before(`remove:${key}`);
    this.data.delete(key);
    this.after(`remove:${key}`);
  }
}

async function assertLoadableAndExportable(record: SavedCampaignRecord) {
  assert.deepEqual(record, oldRecord);
  const parsed = parseCampaignFile(record.campaignJson);
  assert.ok(parsed.ok && parsed.source === 'portable');
  const restored = await restoreCampaignPortraits(parsed.bundle, async () => 'file:///restored/npc.png');
  assert.equal(restored.restored, 1);
  assert.equal(restored.failed, 0);
  assert.equal(restored.state.characters[0].name, 'Original NPC');
  assert.equal(restored.state.characters[0].portrait, 'file:///restored/npc.png');
  assert.deepEqual(restored.state.campaignMaps, [map]);
  // Same parser/bundler path as the Library Export action.
  const exported = createCampaignBundle(parsed.bundle.state, parsed.bundle.assets);
  assert.deepEqual(exported.assets, bundle.assets);
  assert.deepEqual(exported.state.campaignMaps, [map]);
  assert.ok(parseCampaignFile(JSON.stringify(exported)).ok);
}

test('a verified replacement commits metadata, portraits and maps without leftovers', () => {
  const files = new MemoryFiles();
  saveNativeCampaign(files, replacement);
  assert.deepEqual(recoverNativeCampaigns(files), [replacement]);
  assert.deepEqual(files.names(), [name]);
});

for (const operation of [
  `write:${pending}`, `move:${name}:${backup}`, `move:${pending}:${name}`,
]) {
  for (const timing of ['before', 'after'] as const) {
    test(`failed replacement ${timing} ${operation} keeps the original loadable and exportable`, async () => {
      const files = new MemoryFiles();
      files[timing] = value => {
        if (value === operation) {
          files[timing] = () => {};
          throw new Error('Injected disk failure');
        }
      };
      assert.throws(() => saveNativeCampaign(files, replacement), /Injected disk failure/);
      await assertLoadableAndExportable(recoverNativeCampaigns(files)[0]);
      assert.deepEqual(files.names(), [name]);
    });
  }
}

test('partial staging write and silent corruption cannot replace the old campaign', async () => {
  for (const fail of [true, false]) {
    const files = new MemoryFiles();
    files.after = operation => {
      if (operation === `write:${pending}`) {
        files.data.set(pending, '{"id":"campaign-1"');
        if (fail) throw new Error('Disk full');
      }
    };
    assert.throws(() => saveNativeCampaign(files, replacement));
    await assertLoadableAndExportable(recoverNativeCampaigns(files)[0]);
  }
});

test('failed destination verification rolls back the archive', async () => {
  const files = new MemoryFiles();
  files.after = operation => {
    if (operation === `move:${pending}:${name}`) files.data.set(name, '{}');
  };
  assert.throws(() => saveNativeCampaign(files, replacement), /could not be verified/);
  await assertLoadableAndExportable(recoverNativeCampaigns(files)[0]);
});

test('commit failure and failed rollback keep the backup recoverable on relaunch', async () => {
  const files = new MemoryFiles();
  let promoted = false;
  files.after = operation => { if (operation === `move:${pending}:${name}`) promoted = true; };
  files.before = operation => {
    if (promoted && (operation === `remove:${backup}` || operation === `remove:${name}`)) {
      throw new Error('Injected locked file');
    }
  };
  assert.throws(() => saveNativeCampaign(files, replacement), /kept for recovery/);
  assert.ok(files.data.has(backup));
  const relaunched = new MemoryFiles([...files.data]);
  await assertLoadableAndExportable(recoverNativeCampaigns(relaunched)[0]);
  assert.deepEqual(relaunched.names(), [name]);
});

test('a failed commit rolls back immediately instead of reporting an unsaved replacement', async () => {
  const files = new MemoryFiles();
  let promoted = false;
  files.after = operation => { if (operation === `move:${pending}:${name}`) promoted = true; };
  files.before = operation => {
    if (promoted && operation === `remove:${backup}`) throw new Error('Commit failed');
  };
  assert.throws(() => saveNativeCampaign(files, replacement), /Commit failed/);
  files.before = () => {};
  await assertLoadableAndExportable(recoverNativeCampaigns(files)[0]);
});

test('an error reported after backup deletion never deletes the committed destination', () => {
  const files = new MemoryFiles();
  let promoted = false;
  files.after = operation => {
    if (operation === `move:${pending}:${name}`) promoted = true;
    if (promoted && operation === `remove:${backup}`) throw new Error('Late delete error');
  };
  saveNativeCampaign(files, replacement);
  assert.deepEqual(recoverNativeCampaigns(files), [replacement]);
  assert.deepEqual(files.names(), [name]);
});

test('temporary read failure during destination verification restores the old archive', async () => {
  const files = new MemoryFiles();
  let promoted = false;
  files.after = operation => { if (operation === `move:${pending}:${name}`) promoted = true; };
  files.before = operation => {
    if (promoted && operation === `read:${name}`) {
      files.before = () => {};
      throw new Error('Read failed');
    }
  };
  assert.throws(() => saveNativeCampaign(files, replacement), /Read failed/);
  await assertLoadableAndExportable(recoverNativeCampaigns(files)[0]);
});

test('every on-disk interruption point recovers the previous archive until commit', async () => {
  const files = new MemoryFiles();
  const snapshots: Map<string, string>[] = [];
  files.after = () => snapshots.push(new Map(files.data));
  saveNativeCampaign(files, replacement);
  for (const snapshot of snapshots) {
    const relaunched = new MemoryFiles([...snapshot]);
    const records = recoverNativeCampaigns(relaunched);
    const committed = snapshot.get(name) === JSON.stringify(replacement) && !snapshot.has(backup);
    if (committed) assert.deepEqual(records, [replacement]);
    else await assertLoadableAndExportable(records[0]);
    assert.deepEqual(recoverNativeCampaigns(relaunched), records, 'recovery is idempotent');
    assert.deepEqual(relaunched.names(), [name]);
  }
});

test('interrupted first save recovers a valid staged bundle and removes incomplete staging', () => {
  const staged = new MemoryFiles([[pending, JSON.stringify(replacement)]]);
  assert.deepEqual(recoverNativeCampaigns(staged), [replacement]);
  assert.deepEqual(staged.names(), [name]);
  const partial = new MemoryFiles([[pending, '{"id":']]);
  assert.deepEqual(recoverNativeCampaigns(partial), []);
  assert.deepEqual(partial.names(), []);
});

test('invalid portable contents and mismatched record IDs are not promoted', () => {
  for (const invalid of [
    { ...replacement, campaignJson: '{"format":"fallout-pnp-portable","version":1,"kind":"campaign"}' },
    { ...replacement, id: 'someone-else' },
  ]) {
    const files = new MemoryFiles([[pending, JSON.stringify(invalid)]]);
    assert.deepEqual(recoverNativeCampaigns(files), []);
    assert.deepEqual(files.names(), []);
  }
  const files = new MemoryFiles();
  assert.throws(() => saveNativeCampaign(files, { ...replacement, campaignJson: '{}' }), /portable bundle/);
  assert.equal(files.data.get(name), JSON.stringify(oldRecord));
  assert.throws(() => saveNativeCampaign(files, { ...replacement, id: '../outside' }), /ID is invalid/);
});

test('damaged committed archives stay on disk while a valid backup recovers a broken destination', async () => {
  const damaged = new MemoryFiles([[name, 'broken'], [pending, 'partial']]);
  assert.deepEqual(recoverNativeCampaigns(damaged), []);
  assert.equal(damaged.data.get(name), 'broken');
  assert.throws(() => saveNativeCampaign(damaged, replacement), /kept for recovery/);
  const recoverable = new MemoryFiles([[name, 'broken'], [backup, JSON.stringify(oldRecord)]]);
  await assertLoadableAndExportable(recoverNativeCampaigns(recoverable)[0]);
});

test('transient read failures do not trigger destructive recovery', () => {
  const files = new MemoryFiles([[backup, JSON.stringify(oldRecord)], [pending, 'partial']]);
  const before = new Map(files.data);
  files.before = operation => { if (operation === `read:${backup}`) throw new Error('Unavailable'); };
  assert.throws(() => recoverNativeCampaigns(files), /Unavailable/);
  assert.deepEqual(files.data, before);
});

test('deleting an interrupted replacement cannot resurrect it on relaunch', () => {
  const files = new MemoryFiles([[backup, JSON.stringify(oldRecord)], [pending, JSON.stringify(replacement)]]);
  deleteNativeCampaign(files, oldRecord.id);
  assert.deepEqual(files.names(), []);
  assert.deepEqual(recoverNativeCampaigns(files), []);
});

test('legacy saved archives remain readable and can be safely replaced', async () => {
  const legacy = { ...oldRecord, campaignJson: JSON.stringify(bundle.state) };
  const files = new MemoryFiles([[name, JSON.stringify(legacy)]]);
  assert.deepEqual(recoverNativeCampaigns(files), [legacy]);
  saveNativeCampaign(files, replacement);
  assert.deepEqual(recoverNativeCampaigns(files), [replacement]);
});
