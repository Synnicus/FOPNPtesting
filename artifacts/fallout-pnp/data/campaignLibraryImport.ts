import {
  createCampaignBundle,
  parseCampaignFile,
  type CampaignStateSnapshot,
  type PortablePortraitAsset,
} from './portableExports.ts';
import type { SavedCampaignRecord } from './nativeCampaignLibrary.ts';

type SaveRecord = (record: SavedCampaignRecord) => Promise<void>;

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
  const parsed = parseCampaignFile(json.trim());
  if (!parsed.ok) throw new Error(parsed.error);

  const state = parsed.source === 'portable' ? parsed.bundle.state : parsed.state;
  onProgress?.('Collecting campaign portraits…');
  const assets = parsed.source === 'portable'
    ? parsed.bundle.assets
    : await collectLegacyAssets(state, (completed, total) => {
      onProgress?.(`Collecting campaign portraits (${completed}/${total})…`);
    });
  onProgress?.('Building campaign archive…');

  const campaignJson = JSON.stringify(createCampaignBundle(state, assets));
  const validated = parseCampaignFile(campaignJson);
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
  await saveRecord(record);
  return record;
}
