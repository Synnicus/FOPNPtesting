export type VaultRadioTrack = {
  id: string;
  /** Bundled filename for built-in tracks; App Storage filename for custom tracks. */
  file: string;
  title: string;
  artist: string | null;
  /** True when the recording is bundled in the app and needs no server. */
  bundled?: true;
};

export type VaultRadioTrackMetadata = {
  title: string;
  artist: string | null;
};

export const VAULT_RADIO_TRACKS: readonly VaultRadioTrack[] = [
  {
    id: 'aint-misbehavin',
    file: '9684-Aint-misbehavin.mp3',
    title: "Ain't Misbehavin'",
    artist: 'Fats Waller',
    bundled: true,
  },
  {
    id: 'it-had-to-be-you',
    file: 'Isham_Jones_-_It_Had_to_Be_You_(1924).mp3',
    title: 'It Had to Be You',
    artist: 'Isham Jones & His Orchestra',
    bundled: true,
  },
  {
    id: 'rhapsody-in-blue',
    file: 'Rhapsody in Blue.mp3',
    title: 'Rhapsody in Blue',
    artist: 'George Gershwin',
    bundled: true,
  },
  {
    id: 'alabamy-bound',
    file: 'The78Prof - 1925 HITS ARCHIVE_ Alabamy Bound - Blossom Seeley.mp3',
    title: 'Alabamy Bound',
    artist: 'Blossom Seeley',
    bundled: true,
  },
  {
    id: 'angry',
    file: 'The78Prof - 1925 HITS ARCHIVE_ Angry - Art Gillham (The Whispering Pianist).mp3',
    title: 'Angry',
    artist: 'Art Gillham',
    bundled: true,
  },
  {
    id: 'the-prisoners-song',
    file: 'The78Prof - 1925 HITS ARCHIVE_ The Prisoner’s Song - Vernon Dalhart (Victor 19427--Acoustic version).mp3',
    title: 'The Prisoner’s Song',
    artist: 'Vernon Dalhart',
    bundled: true,
  },
  {
    id: 'the-titanic',
    file: 'The78Prof - 1925 HITS ARCHIVE_ The Titanic - Ernest V. Stoneman.mp3',
    title: 'The Titanic',
    artist: 'Ernest V. Stoneman',
    bundled: true,
  },
];

const knownTrackByFile = new Map(VAULT_RADIO_TRACKS.map(track => [track.file, track]));

export function normalizeVaultRadioTrackMetadata(value: unknown): Record<string, VaultRadioTrackMetadata> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

  const metadata: Record<string, VaultRadioTrackMetadata> = {};
  for (const [file, entry] of Object.entries(value)) {
    if (knownTrackByFile.has(file) || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const candidate = entry as Record<string, unknown>;
    if (typeof candidate.title !== 'string') continue;
    if (candidate.artist !== null && typeof candidate.artist !== 'string') continue;

    metadata[file] = {
      title: candidate.title.trim(),
      artist: typeof candidate.artist === 'string' ? candidate.artist.trim() || null : null,
    };
  }
  return metadata;
}

export function applyVaultRadioTrackMetadata(
  track: VaultRadioTrack,
  metadata?: VaultRadioTrackMetadata,
): VaultRadioTrack {
  if (knownTrackByFile.has(track.file) || !metadata) return track;
  return {
    ...track,
    title: metadata.title.trim() || track.title,
    artist: metadata.artist?.trim() || null,
  };
}

export function createVaultRadioTrack(file: string): VaultRadioTrack {
  const knownTrack = knownTrackByFile.get(file);
  if (knownTrack) return knownTrack;

  const title = file
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    id: file,
    file,
    title: title || file,
    artist: null,
  };
}

export function getAdjacentVaultRadioIndex(
  currentIndex: number | null,
  direction: -1 | 1,
  trackCount: number,
): number | null {
  if (!Number.isInteger(trackCount) || trackCount <= 0) return null;
  const baseIndex = currentIndex ?? (direction > 0 ? -1 : 0);
  return ((baseIndex + direction) % trackCount + trackCount) % trackCount;
}
