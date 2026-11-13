import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import {
  deleteNativeCampaign,
  isSavedCampaignRecord,
  recoverNativeCampaigns,
  saveNativeCampaign,
  type CampaignArchiveFiles,
  type SavedCampaignRecord,
} from './nativeCampaignLibrary.ts';
import { parseCampaignFile } from './portableExports.ts';

export type { SavedCampaignRecord } from './nativeCampaignLibrary.ts';

const WEB_DATABASE_NAME = 'fallout-pnp-campaign-library';
const WEB_OBJECT_STORE = 'campaigns';
const LIBRARY_FOLDER = 'fallout-pnp-campaigns';

function campaignDirectory() {
  return new Directory(Paths.document, LIBRARY_FOLDER);
}

function nativeFiles(): CampaignArchiveFiles {
  const directory = campaignDirectory();
  const file = (name: string) => new File(directory, name);
  return {
    names: () => directory.exists
      ? directory.list().filter(entry => entry instanceof File).map(entry => entry.name)
      : [],
    read: name => {
      const entry = file(name);
      return entry.exists ? entry.textSync() : null;
    },
    write: (name, text) => {
      directory.create({ intermediates: true, idempotent: true });
      const entry = file(name);
      entry.create({ overwrite: true });
      entry.write(text);
    },
    move: (from, to) => file(from).move(file(to)),
    remove: name => {
      const entry = file(name);
      if (entry.exists) entry.delete();
    },
  };
}

export async function recoverSavedCampaigns(): Promise<void> {
  if (Platform.OS !== 'web') recoverNativeCampaigns(nativeFiles());
}

function openWebDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('Browser campaign storage is unavailable.'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(WEB_DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(WEB_OBJECT_STORE)) {
        request.result.createObjectStore(WEB_OBJECT_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error('Could not open browser campaign storage.'));
  });
}

function readWebCampaigns(): Promise<SavedCampaignRecord[]> {
  return openWebDatabase().then(database => new Promise((resolve, reject) => {
    const request = database.transaction(WEB_OBJECT_STORE, 'readonly')
      .objectStore(WEB_OBJECT_STORE)
      .getAll();
    request.onsuccess = () => {
      const records: unknown[] = request.result;
      if (!records.every(isSavedCampaignRecord)) {
        database.close();
        reject(new Error('Saved campaign library is damaged.'));
        return;
      }
      database.close();
      resolve((records as SavedCampaignRecord[]).sort((a, b) => b.updatedAt - a.updatedAt));
    };
    request.onerror = () => {
      database.close();
      reject(request.error ?? new Error('Could not read saved campaigns.'));
    };
  }));
}

export async function listSavedCampaigns(): Promise<SavedCampaignRecord[]> {
  if (Platform.OS === 'web') {
    return readWebCampaigns();
  }

  return recoverNativeCampaigns(nativeFiles());
}

export async function saveCampaignRecord(record: SavedCampaignRecord): Promise<void> {
  if (!isSavedCampaignRecord(record)) throw new Error('Campaign details are invalid.');
  const parsed = parseCampaignFile(record.campaignJson);
  if (!parsed.ok || parsed.source !== 'portable') {
    throw new Error('Could not save campaign: a valid portable bundle is required.');
  }

  if (Platform.OS === 'web') {
    const database = await openWebDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(WEB_OBJECT_STORE, 'readwrite');
      transaction.objectStore(WEB_OBJECT_STORE).put(record);
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('Could not save campaign.')); };
      transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('Could not save campaign.')); };
    });
    return;
  }

  saveNativeCampaign(nativeFiles(), record);
}

export async function deleteCampaignRecord(id: string): Promise<void> {
  if (Platform.OS === 'web') {
    const database = await openWebDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(WEB_OBJECT_STORE, 'readwrite');
      transaction.objectStore(WEB_OBJECT_STORE).delete(id);
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); reject(transaction.error ?? new Error('Could not delete campaign.')); };
      transaction.onabort = () => { database.close(); reject(transaction.error ?? new Error('Could not delete campaign.')); };
    });
    return;
  }

  deleteNativeCampaign(nativeFiles(), id);
}
