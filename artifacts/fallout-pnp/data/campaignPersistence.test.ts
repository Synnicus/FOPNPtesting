import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CAMPAIGN_AUTO_BACKUP_EDIT_INTERVAL_MS,
  CAMPAIGN_AUTO_BACKUP_LIMIT,
  compactCampaignSnapshotState,
  createCampaignAutoBackup,
  createCampaignSaveAttemptTracker,
  listCampaignAutoBackups,
  loadCampaignSnapshot,
  restoreCampaignBoardAppearances,
  saveCampaignSnapshot,
} from './campaignPersistence.ts';
import type { Character } from '../context/types.ts';
import type { TacticalBoard } from './tacticalBoard.ts';
import type { VehicleTreadCrashEvent } from './vehicles.ts';

async function withFailedIndexedDbWrite<T>(operation: () => Promise<T>): Promise<T> {
  const previousDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const transaction = {
    error: new Error('IndexedDB write failed.'),
    objectStore: () => ({
      put: () => queueMicrotask(() => transaction.onerror?.({} as Event)),
    }),
    onabort: null,
    oncomplete: null,
    onerror: null,
  } as unknown as IDBTransaction;
  const database = {
    close: () => {},
    transaction: () => transaction,
  } as unknown as IDBDatabase;
  const request = {
    error: null,
    result: database,
    onblocked: null,
    onerror: null,
    onupgradeneeded: null,
    onsuccess: null,
  } as unknown as IDBOpenDBRequest;
  const factory = {
    open: () => {
      queueMicrotask(() => request.onsuccess?.({} as Event));
      return request;
    },
  } as unknown as IDBFactory;

  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: factory,
  });
  try {
    return await operation();
  } finally {
    if (previousDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', previousDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
  }
}

async function withIndexedDbUnavailable<T>(operation: () => Promise<T>): Promise<T> {
  const previousDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });
  try {
    return await operation();
  } finally {
    if (previousDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', previousDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
  }
}

async function withMemoryIndexedDb<T>(operation: (openedNames: string[]) => Promise<T>): Promise<T> {
  const previousDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const databases = new Map<string, Map<string, Map<IDBValidKey, unknown>>>();
  const openedNames: string[] = [];
  const factory = {
    open(name: string) {
      openedNames.push(name);
      const request = {
        result: null as unknown as IDBDatabase,
        error: null,
        onblocked: null as ((event: Event) => void) | null,
        onerror: null as ((event: Event) => void) | null,
        onupgradeneeded: null as ((event: IDBVersionChangeEvent) => void) | null,
        onsuccess: null as ((event: Event) => void) | null,
      };
      queueMicrotask(() => {
        let stores = databases.get(name);
        const isNew = !stores;
        if (!stores) {
          stores = new Map();
          databases.set(name, stores);
        }
        const namedStores = stores;
        const database = {
          close: () => {},
          objectStoreNames: { contains: (storeName: string) => namedStores.has(storeName) },
          createObjectStore: (storeName: string) => {
            namedStores.set(storeName, new Map());
            return {} as IDBObjectStore;
          },
          transaction: (storeName: string) => {
            const transaction = {
              error: null,
              onabort: null as ((event: Event) => void) | null,
              oncomplete: null as ((event: Event) => void) | null,
              onerror: null as ((event: Event) => void) | null,
              objectStore: () => {
                const store = namedStores.get(storeName)!;
                return {
                  get: (key: IDBValidKey) => {
                    const getRequest = {
                      result: undefined as unknown,
                      error: null,
                      onsuccess: null as ((event: Event) => void) | null,
                      onerror: null as ((event: Event) => void) | null,
                    };
                    queueMicrotask(() => {
                      getRequest.result = store.get(key);
                      getRequest.onsuccess?.({} as Event);
                      queueMicrotask(() => transaction.oncomplete?.({} as Event));
                    });
                    return getRequest;
                  },
                  put: (value: unknown, key: IDBValidKey) => store.set(key, value),
                } as unknown as IDBObjectStore;
              },
            };
            return transaction as unknown as IDBTransaction;
          },
        } as unknown as IDBDatabase;
        request.result = database;
        if (isNew) request.onupgradeneeded?.({} as IDBVersionChangeEvent);
        request.onsuccess?.({} as Event);
      });
      return request as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;

  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
  try {
    return await operation(openedNames);
  } finally {
    if (previousDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', previousDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
  }
}

function autoBackupStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => { values.set(key, value); },
  };
}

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

test('campaign snapshot save falls back to platform storage after an IndexedDB write fails', async () => {
  const writes: string[] = [];
  let reportedSaved: boolean | null = null;
  const tracker = createCampaignSaveAttemptTracker(saved => { reportedSaved = saved; });
  const attempt = tracker.begin();
  const storage = {
    setItem: async (key: string, value: string) => {
      writes.push(`${key}:${value}`);
    },
  };

  const saved = await withFailedIndexedDbWrite(() =>
    saveCampaignSnapshot(storage, 'campaign', '{"campaignName":"Fallback campaign"}'));
  tracker.complete(attempt, saved);

  assert.equal(saved, true, 'a successful platform-storage fallback reports the campaign as saved');
  assert.equal(reportedSaved, true, 'the successful fallback reaches the save-status tracker');
  assert.deepEqual(writes, ['campaign:{"campaignName":"Fallback campaign"}']);
});

test('campaign snapshot save preserves the previous snapshot when both stores reject', async () => {
  const lastSavedSnapshot = '{"campaignName":"Last saved campaign"}';
  let storedSnapshot = lastSavedSnapshot;
  let platformStorageFails = true;
  let reportedSaved: boolean | null = null;
  const tracker = createCampaignSaveAttemptTracker(saved => { reportedSaved = saved; });
  const attempt = tracker.begin();
  const storage = {
    setItem: async (_key: string, value: string) => {
      if (platformStorageFails) throw new Error('Platform storage is unavailable.');
      storedSnapshot = value;
    },
  };

  const saved = await withFailedIndexedDbWrite(() =>
    saveCampaignSnapshot(storage, 'campaign', '{"campaignName":"Unsaved campaign"}'));
  tracker.complete(attempt, saved);

  assert.equal(saved, false);
  assert.equal(reportedSaved, false, 'the failed save reaches the warning-status tracker');
  assert.equal(storedSnapshot, lastSavedSnapshot, 'the previous saved snapshot remains intact');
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

test('manual derived combat stats survive campaign snapshot save and reload', async () => {
  const manualDerivedStats = {
    armorClass: 27,
    maxAP: 8,
    sequence: 29,
    criticalChance: 13,
    baseMaxHp: 37,
  };
  const campaign = {
    characters: [{
      id: 'manual-stats-character',
      manualDerivedStats,
    } as Character],
    tacticalBoard: boardWithToken(),
    tacticalMaps: [{ id: 'arena', board: boardWithToken() }],
  };
  let saved: string | null = null;
  const storage = {
    setItem: async (_key: string, value: string) => { saved = value; },
    getItem: async (_key: string) => saved,
  };

  const compact = compactCampaignSnapshotState(campaign);
  assert.equal(await saveCampaignSnapshot(storage, 'campaign', JSON.stringify(compact)), true);
  const reloaded = await loadCampaignSnapshot(storage, 'campaign');
  assert.ok(reloaded);
  const restored = JSON.parse(reloaded);
  assert.deepEqual(
    restored.characters[0].manualDerivedStats,
    manualDerivedStats,
    'the complete manual combat-stat override remains attached to its character',
  );
});

test('dismissed rolled vehicle crashes survive campaign snapshot save and reload once', async () => {
  const occupantRoll = {
    damageDice: [3, 7, 2],
    limbCheck: 50,
    headWound: false,
    brokenLimb: false,
    brokenLimbRoll: 50,
    brokenLimbChance: 19,
  };
  const crash: VehicleTreadCrashEvent = {
    id: 'portable-crash',
    vehicleCharacterId: 'crash-vehicle',
    vehicleName: 'Captured Speed',
    category: 'car',
    speedKph: 37,
    wasMoving: true,
    cause: 'tread-failure',
    dismissed: true,
    resolution: {
      speedText: '37',
      occupantIds: ['crash-pilot', 'crash-passenger'],
      restrainedIds: ['crash-pilot'],
      crashRolls: { 'crash-pilot': occupantRoll },
      frameRolls: [8, 4, 6],
      limbLocations: {},
      sinkingGearIds: [],
    },
  };
  const campaign = {
    characters: [] as Character[],
    tacticalBoard: boardWithToken(),
    tacticalMaps: [{ id: 'arena', board: boardWithToken() }],
    pendingVehicleTreadCrashes: [crash],
  };
  let saved: string | null = null;
  const storage = {
    setItem: async (_key: string, value: string) => { saved = value; },
    getItem: async (_key: string) => saved,
  };

  const compact = compactCampaignSnapshotState(campaign);
  assert.equal(await saveCampaignSnapshot(storage, 'campaign', JSON.stringify(compact)), true);
  const reloaded = await loadCampaignSnapshot(storage, 'campaign');
  assert.ok(reloaded);
  const restored = JSON.parse(reloaded) as typeof campaign;

  assert.equal(restored.pendingVehicleTreadCrashes.length, 1, 'the pending crash is not duplicated');
  assert.deepEqual(restored.pendingVehicleTreadCrashes[0], crash,
    'dismissal, speed, crew, restraints, and the original rolls all survive reload');
});

test('campaign snapshot loading falls back to platform storage when IndexedDB is unavailable', async () => {
  const storedValue = '{"campaignName":"Existing campaign"}';
  const storage = {
    getItem: async (key: string) => key === 'campaign' ? storedValue : null,
    setItem: async () => {},
  };
  assert.equal(await loadCampaignSnapshot(storage, 'campaign'), storedValue);
});

test('campaign auto-backup history keeps only five newest snapshots per campaign', async () => {
  await withIndexedDbUnavailable(async () => {
    const storage = autoBackupStorage();
    for (let index = 0; index < CAMPAIGN_AUTO_BACKUP_LIMIT + 2; index += 1) {
      await createCampaignAutoBackup(storage, {
        campaignName: 'Wasteland Run',
        serializedState: JSON.stringify({ edit: index }),
        reason: 'before-time',
        timestamp: 1000 + index,
      });
    }
    await createCampaignAutoBackup(storage, {
      campaignName: 'Second Campaign',
      serializedState: '{"separate":true}',
      reason: 'before-encounter',
      timestamp: 2000,
    });

    const backups = await listCampaignAutoBackups(storage, 'Wasteland Run');
    assert.equal(backups.length, CAMPAIGN_AUTO_BACKUP_LIMIT);
    assert.deepEqual(backups.map(backup => backup.createdAt), [1006, 1005, 1004, 1003, 1002]);
    assert.equal(backups[0]?.serializedState, '{"edit":6}');
    assert.equal((await listCampaignAutoBackups(storage, 'Second Campaign')).length, 1);
  });
});

test('campaign recovery identity survives renames and separates same-named campaigns', async () => {
  await withIndexedDbUnavailable(async () => {
    const storage = autoBackupStorage();
    await createCampaignAutoBackup(storage, {
      campaignName: 'Shared Name',
      campaignId: 'device-campaign-one',
      serializedState: '{"campaign":1}',
      reason: 'before-time',
      timestamp: 100,
    });
    await createCampaignAutoBackup(storage, {
      campaignName: 'Shared Name',
      campaignId: 'device-campaign-two',
      serializedState: '{"campaign":2}',
      reason: 'before-time',
      timestamp: 200,
    });

    const renamedHistory = await listCampaignAutoBackups(storage, 'Renamed Campaign', 'device-campaign-one');
    const secondCampaignHistory = await listCampaignAutoBackups(storage, 'Shared Name', 'device-campaign-two');
    assert.deepEqual(renamedHistory.map(backup => backup.serializedState), ['{"campaign":1}']);
    assert.deepEqual(secondCampaignHistory.map(backup => backup.serializedState), ['{"campaign":2}']);
  });
});

test('campaign recovery snapshots use their dedicated IndexedDB database and retain five slots', async () => {
  await withMemoryIndexedDb(async openedNames => {
    const storage = autoBackupStorage();
    for (let index = 0; index < CAMPAIGN_AUTO_BACKUP_LIMIT + 1; index += 1) {
      await createCampaignAutoBackup(storage, {
        campaignName: 'IndexedDB Campaign',
        serializedState: JSON.stringify({ version: index }),
        reason: 'before-encounter',
        timestamp: 5000 + index,
      });
    }
    const backups = await listCampaignAutoBackups(storage, 'IndexedDB Campaign');
    assert.equal(backups.length, CAMPAIGN_AUTO_BACKUP_LIMIT);
    assert.equal(backups[0]?.serializedState, '{"version":5}');
    assert.ok(openedNames.every(name => name === 'fallout-pnp-auto-backups'));
  });
});

test('campaign edit auto-backups are throttled to one per ten minutes', async () => {
  await withIndexedDbUnavailable(async () => {
    const storage = autoBackupStorage();
    const first = await createCampaignAutoBackup(storage, {
      campaignName: 'Throttled Campaign',
      serializedState: '{"edit":1}',
      reason: 'edit',
      timestamp: 50_000,
    });
    const tooSoon = await createCampaignAutoBackup(storage, {
      campaignName: 'Throttled Campaign',
      serializedState: '{"edit":2}',
      reason: 'edit',
      timestamp: 50_000 + CAMPAIGN_AUTO_BACKUP_EDIT_INTERVAL_MS - 1,
    });
    const afterWindow = await createCampaignAutoBackup(storage, {
      campaignName: 'Throttled Campaign',
      serializedState: '{"edit":3}',
      reason: 'edit',
      timestamp: 50_000 + CAMPAIGN_AUTO_BACKUP_EDIT_INTERVAL_MS,
    });

    assert.ok(first);
    assert.equal(tooSoon, null);
    assert.ok(afterWindow);
    assert.deepEqual(
      (await listCampaignAutoBackups(storage, 'Throttled Campaign')).map(backup => backup.serializedState),
      ['{"edit":3}', '{"edit":1}'],
    );
  });
});

test('campaign time and encounter pre-change snapshots bypass edit throttling and preserve prior state', async () => {
  await withIndexedDbUnavailable(async () => {
    const storage = autoBackupStorage();
    await createCampaignAutoBackup(storage, {
      campaignName: 'Pre-change Campaign',
      serializedState: '{"campaignElapsedMinutes":0,"encounter":"old"}',
      reason: 'edit',
      timestamp: 100_000,
    });
    const beforeTime = await createCampaignAutoBackup(storage, {
      campaignName: 'Pre-change Campaign',
      serializedState: '{"campaignElapsedMinutes":0,"encounter":"old"}',
      reason: 'before-time',
      timestamp: 100_001,
    });
    const beforeEncounter = await createCampaignAutoBackup(storage, {
      campaignName: 'Pre-change Campaign',
      serializedState: '{"campaignElapsedMinutes":60,"encounter":"old"}',
      reason: 'before-encounter',
      timestamp: 100_002,
    });

    assert.equal(beforeTime?.reason, 'before-time');
    assert.equal(beforeTime?.serializedState, '{"campaignElapsedMinutes":0,"encounter":"old"}');
    assert.equal(beforeEncounter?.reason, 'before-encounter');
    assert.equal(beforeEncounter?.serializedState, '{"campaignElapsedMinutes":60,"encounter":"old"}');
    assert.equal((await listCampaignAutoBackups(storage, 'Pre-change Campaign')).length, 3);
  });
});
