export interface CampaignSnapshotStorage {
  setItem(key: string, value: string): Promise<void>;
}

export async function saveCampaignSnapshot(
  storage: CampaignSnapshotStorage,
  key: string,
  serializedState: string,
): Promise<boolean> {
  try {
    await storage.setItem(key, serializedState);
    return true;
  } catch {
    return false;
  }
}
