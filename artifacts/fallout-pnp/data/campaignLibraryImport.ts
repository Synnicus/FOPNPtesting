import {
  createCampaignBundle,
  parseCampaignFileAsync,
  type CampaignStateSnapshot,
  type PortablePortraitAsset,
} from './portableExports.ts';
import type { SavedCampaignRecord } from './nativeCampaignLibrary.ts';

type SaveRecord = (record: SavedCampaignRecord) => Promise<void>;

export function campaignLibraryImportErrorMessage(error: string): string {
  if (error === 'The selected file is not valid JSON.') return 'This file is not valid JSON.';
  if (error === 'The selected file does not contain campaign data.') {
    return 'This file is missing required campaign data.';
  }
  if (error === 'The selected file is not a campaign export.') return 'This campaign file contains invalid data.';
  if (error === 'The campaign export is incomplete or damaged.') return 'This campaign export is incomplete or damaged.';
  if (error === 'The campaign contains too much portrait data to import safely.') {
    return 'This campaign contains too much portrait data to import safely.';
  }
  if (/^Campaign export version .+ is not supported\.$/.test(error)) {
    return 'This campaign file uses an unsupported format version.';
  }
  if (error === 'Choose a campaign export rather than an individual asset file.') {
    return 'Choose a campaign export, not an individual asset file.';
  }
  return 'This campaign file contains invalid data.';
}

function campaignLibrarySaveError(error: unknown): Error {
  const detail = error instanceof Error ? `${error.name} ${error.message}` : String(error ?? '');
  if (detail === 'Error Browser campaign storage is unavailable.') {
    return new Error('Browser campaign storage is unavailable.');
  }
  if (/quota/i.test(detail)) {
    return new Error('Campaign library storage is full. Free up storage space and try again.');
  }
  return new Error('Campaign could not be added to the library. Your saved campaigns were kept.');
}

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export async function importCampaignFileToLibrary(
  json: string,
  fileName: string | undefined,
  collectLegacyAssets: (
    state: CampaignStateSnapshot,
    onProgress?: (completed: number, total: number) => void,
  ) => Promise<PortablePortraitAsset[]>,
  saveRecord: SaveRecord,
  onProgress?: (message: string) => void,
): Promise<SavedCampaignRecord> {
  onProgress?.('Checking campaign file…');
  const parsed = await parseCampaignFileAsync(json.trim(), onProgress);
  if (!parsed.ok) throw new Error(campaignLibraryImportErrorMessage(parsed.error));

  const state = parsed.source === 'portable' ? parsed.bundle.state : parsed.state;
  onProgress?.('Collecting campaign portraits…');
  const assets = parsed.source === 'portable'
    ? parsed.bundle.assets
    : await collectLegacyAssets(state, (completed, total) => {
      onProgress?.(`Collecting campaign portraits (${completed}/${total})…`);
    });
  onProgress?.('Building campaign archive…');

  const campaignJson = JSON.stringify(createCampaignBundle(state, assets));
  const validated = await parseCampaignFileAsync(campaignJson, onProgress);
  if (!validated.ok || validated.source !== 'portable') {
    throw new Error('This campaign file contains invalid data.');
  }

  const filenameName = fileName?.replace(/\.json$/i, '').trim();
  const record: SavedCampaignRecord = {
    id: newId(),
    name: (filenameName && filenameName.length > 0 ? filenameName : 'Imported campaign').slice(0, 80),
    description: '',
    updatedAt: Date.now(),
    campaignJson,
  };
  onProgress?.('Saving campaign to library…');
  try {
    await saveRecord(record);
  } catch (error) {
    throw campaignLibrarySaveError(error);
  }
  return record;
}
