import { parseCampaignFile } from './portableExports.ts';

export interface SavedCampaignRecord {
  id: string;
  name: string;
  description: string;
  updatedAt: number;
  campaignJson: string;
}

export function isSavedCampaignRecord(value: unknown): value is SavedCampaignRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<SavedCampaignRecord>;
  return typeof record.id === 'string'
    && typeof record.name === 'string'
    && typeof record.description === 'string'
    && typeof record.updatedAt === 'number'
    && Number.isFinite(record.updatedAt)
    && typeof record.campaignJson === 'string';
}

// Synchronous native operations keep recovery, replacement and deletion from
// interleaving on the JS thread. File moves stay within the document directory.
export interface CampaignArchiveFiles {
  names(): string[];
  read(name: string): string | null;
  write(name: string, text: string): void;
  move(from: string, to: string): void;
  remove(name: string): void;
}

function archiveName(id: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error('Campaign ID is invalid.');
  return `${id}.json`;
}

function readArchive(files: CampaignArchiveFiles, name: string, id: string): SavedCampaignRecord | null {
  // I/O failures must propagate: they do not mean an archive is corrupt.
  const text = files.read(name);
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (!isSavedCampaignRecord(value) || value.id !== id) return null;
    return parseCampaignFile(value.campaignJson).ok ? value : null;
  } catch {
    return null;
  }
}

function cleanup(files: CampaignArchiveFiles, name: string) {
  try {
    files.remove(name);
  } catch {
    // Discarding uncommitted staging files is retryable on the next read.
  }
}

export function recoverNativeCampaigns(files: CampaignArchiveFiles): SavedCampaignRecord[] {
  const ids = new Set<string>();
  for (const name of files.names()) {
    const match = /^([a-zA-Z0-9_-]+)\.json(?:\.(?:pending|backup))?$/.exec(name);
    if (match) ids.add(match[1]);
  }
  const records: SavedCampaignRecord[] = [];
  for (const id of ids) {
    const name = archiveName(id);
    const pending = `${name}.pending`;
    const backup = `${name}.backup`;
    let record = readArchive(files, name, id);
    const previous = readArchive(files, backup, id);
    if (previous || !record) {
      // A backup means the replacement never reached its commit point, even
      // if the new destination is complete. Roll back interrupted replacements.
      const staged = previous ? null : readArchive(files, pending, id);
      record = previous ?? staged;
      if (record) {
        files.remove(name);
        files.move(previous ? backup : pending, name);
      }
    }
    if (record) {
      records.push(record);
      cleanup(files, backup);
      cleanup(files, pending);
    } else {
      // Preserve damaged committed archives for manual recovery, but a partial
      // staging file is not a saved campaign.
      cleanup(files, pending);
    }
  }
  return records.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function saveNativeCampaign(files: CampaignArchiveFiles, record: SavedCampaignRecord): void {
  if (!isSavedCampaignRecord(record)) throw new Error('Campaign details are invalid.');
  const name = archiveName(record.id);
  const parsed = parseCampaignFile(record.campaignJson);
  if (!parsed.ok || parsed.source !== 'portable') {
    throw new Error('Could not save campaign: a valid portable bundle is required.');
  }
  recoverNativeCampaigns(files);
  const pending = `${name}.pending`;
  const backup = `${name}.backup`;
  const previous = readArchive(files, name, record.id);
  const text = JSON.stringify(record);
  let backedUp = false;
  try {
    // This is the ONLY file created/truncated during staging.
    files.write(pending, text);
    if (files.read(pending) !== text || !readArchive(files, pending, record.id)) {
      throw new Error('The temporary campaign archive could not be verified.');
    }
    if (previous) {
      // A leftover backup could not be cleaned up. Stop before touching the
      // committed archive if it cannot be removed now either.
      files.remove(backup);
      files.move(name, backup);
      backedUp = true;
    } else {
      if (files.read(name) !== null || files.read(backup) !== null) {
        throw new Error('An unreadable campaign archive already exists. It has been kept for recovery.');
      }
    }
    files.move(pending, name);
    if (files.read(name) !== text || !readArchive(files, name, record.id)) {
      throw new Error('The replacement campaign archive could not be verified.');
    }
    // Removing the backup is the commit point. A crash before it rolls back
    // on launch; a crash after it leaves the validated replacement.
    try {
      files.remove(backup);
    } catch (error) {
      // Some filesystem operations can finish before reporting an error. Once
      // the backup is gone, the verified destination is already committed.
      if (files.read(backup) !== null) throw error;
    }
  } catch (error) {
    // Roll back ordinary failures immediately. If rollback itself fails, leave
    // the backup intact for the next library read / app launch.
    try {
      if (previous && readArchive(files, backup, record.id)) {
        files.remove(name);
        files.move(backup, name);
      } else if (backedUp) {
        // Never delete the only remaining archive, even if an I/O error made
        // it impossible to determine whether commit finished.
        throw new Error('Backup is unavailable.');
      }
    } catch {
      throw new Error('Campaign save failed. The previous archive is kept for recovery; reopen the library to retry.');
    }
    cleanup(files, pending);
    throw error;
  }
}

export function deleteNativeCampaign(files: CampaignArchiveFiles, id: string): void {
  const name = archiveName(id);
  recoverNativeCampaigns(files);
  // Remove recovery artifacts before the committed archive so deletion cannot
  // resurrect a backup on the next launch.
  files.remove(`${name}.pending`);
  files.remove(`${name}.backup`);
  files.remove(name);
}
