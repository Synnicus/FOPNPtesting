import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { File, Directory, Paths } from 'expo-file-system';
import { useAudioPlayer } from 'expo-audio';
import {
  getListVaultRadioTracksQueryKey,
  useListVaultRadioTracks,
} from '@workspace/api-client-react';
import { useApp } from '@/context/AppContext';
import {
  DEFAULT_RADIO_STATION,
  type RadioStation,
} from '@/data/radioStations';
import {
  applyVaultRadioTrackMetadata,
  createVaultRadioTrack,
  getAdjacentVaultRadioIndex,
  normalizeVaultRadioTrackMetadata,
  VAULT_RADIO_TRACKS,
  type VaultRadioBroadcastState,
  type VaultRadioTrack,
  type VaultRadioTrackMetadata,
} from '@/data/vaultRadio';
import { VAULT_RADIO_AUDIO_ASSETS } from '@/data/vaultRadioAssets';

const RADIO_FOLDER = 'vault-radio';
const CACHE_FOLDER = 'vault-radio-cache';
const METADATA_STORAGE_KEY = 'fallout_pnp_vault_radio_metadata_v1';
const hasConfiguredApi = Boolean(process.env.EXPO_PUBLIC_DOMAIN?.trim());
type VaultRadioStatus = {
  hasPlaybackError: boolean;
  isRadioPlaying: boolean;
  currentTrack: VaultRadioTrack | null;
  availableTracks: VaultRadioTrack[];
  customTracks: VaultRadioTrack[];
  isTrackListLoading: boolean;
  isMetadataLoading: boolean;
  metadataLoadFailed: boolean;
  metadataSaveFailed: boolean;
  playbackOffset: number;
  localMuted: boolean;
  setLocalMuted: (muted: boolean) => void;
  setRemoteBroadcastState: (state: VaultRadioBroadcastState | null) => void;
  getCurrentTrackDataUri: () => Promise<string | undefined>;
  updateTrackMetadata: (file: string, field: keyof VaultRadioTrackMetadata, value: string) => void;
  canSkip: boolean;
  skipPrevious: () => void;
  skipNext: () => void;
};

const VaultRadioStatusContext = createContext<VaultRadioStatus>({
  hasPlaybackError: false,
  isRadioPlaying: false,
  currentTrack: null,
  availableTracks: [],
  customTracks: [],
  isTrackListLoading: true,
  isMetadataLoading: true,
  metadataLoadFailed: false,
  metadataSaveFailed: false,
  playbackOffset: 0,
  localMuted: false,
  setLocalMuted: () => {},
  setRemoteBroadcastState: () => {},
  getCurrentTrackDataUri: async () => undefined,
  updateTrackMetadata: () => {},
  canSkip: false,
  skipPrevious: () => {},
  skipNext: () => {},
});

function getTrackUrl(fileName: string): string | null {
  if (/^https?:\/\//i.test(fileName)) return fileName;
  const configuredDomain = process.env.EXPO_PUBLIC_DOMAIN?.trim();
  if (!configuredDomain) return null;
  const baseUrl = configuredDomain.startsWith('http')
    ? configuredDomain
    : `https://${configuredDomain}`;
  return `${baseUrl}/api/storage/public-objects/${RADIO_FOLDER}/${encodeURIComponent(fileName)}`;
}

async function getPlayableTrackSource(fileName: string, audioSource?: string): Promise<number | string> {
  if (audioSource) return audioSource;
  const bundledAsset = VAULT_RADIO_AUDIO_ASSETS[fileName];
  if (bundledAsset !== undefined) return bundledAsset;

  const trackUrl = getTrackUrl(fileName);
  if (!trackUrl) throw new Error(`No bundled recording or configured radio source exists for ${fileName}.`);
  if (Platform.OS === 'web') return trackUrl;

  const cacheDirectory = new Directory(Paths.document, CACHE_FOLDER);
  if (!cacheDirectory.exists) {
    cacheDirectory.create({ intermediates: true, idempotent: true });
  }

  const cachedFile = new File(cacheDirectory, fileName);
  if (cachedFile.exists && (cachedFile.size ?? 0) > 0) return cachedFile.uri;

  const downloadedFile = await File.downloadFileAsync(trackUrl, cachedFile, { idempotent: true });
  if (!downloadedFile.exists || (downloadedFile.size ?? 0) === 0) {
    throw new Error(`The Vault Radio track ${fileName} downloaded empty.`);
  }
  return downloadedFile.uri;
}

export function VaultRadioProvider({ children }: { children: React.ReactNode }) {
  const { musicEnabled, musicVolume, radioStations, activeRadioStationId } = useApp();
  const player = useAudioPlayer(null, { updateInterval: 500 });
  const [trackMetadata, setTrackMetadata] = useState<Record<string, VaultRadioTrackMetadata>>({});
  const [isMetadataLoading, setIsMetadataLoading] = useState(true);
  const [metadataLoadFailed, setMetadataLoadFailed] = useState(false);
  const [metadataSaveFailed, setMetadataSaveFailed] = useState(false);
  const metadataRef = useRef(trackMetadata);
  const metadataWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const { data: trackList, isLoading: trackListLoading } = useListVaultRadioTracks({
    query: {
      enabled: hasConfiguredApi,
      retry: false,
      queryKey: getListVaultRadioTracksQueryKey(),
    },
  });
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(METADATA_STORAGE_KEY)
      .then(raw => {
        if (!active) return;
        const parsed = raw ? JSON.parse(raw) as unknown : {};
        const normalized = normalizeVaultRadioTrackMetadata(parsed);
        metadataRef.current = normalized;
        setTrackMetadata(normalized);
      })
      .catch(error => {
        if (!active) return;
        console.warn('Vault Radio saved labels could not be loaded.', error);
        setMetadataLoadFailed(true);
      })
      .finally(() => {
        if (active) setIsMetadataLoading(false);
      });
    return () => { active = false; };
  }, []);

  const { radioTracks, availableTracks, customTracks } = useMemo(() => {
    const uploadedFiles = trackList?.tracks ?? [];
    const bundledTracks = VAULT_RADIO_TRACKS.filter(track => track.bundled);
    const knownFiles = new Set<string>(bundledTracks.map(track => track.file));
    const additionalFiles = uploadedFiles
      .filter(file => !knownFiles.has(file))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }));
    const additionalTracks = additionalFiles
      .map(file => applyVaultRadioTrackMetadata(createVaultRadioTrack(file), trackMetadata[file]));
    const availableTracks = [...bundledTracks, ...additionalTracks];
    const station: RadioStation = radioStations.find(item => item.id === activeRadioStationId)
      ?? radioStations.find(item => item.id === DEFAULT_RADIO_STATION.id)
      ?? DEFAULT_RADIO_STATION;
    const availableByFile = new Map(availableTracks.map(track => [track.file, track]));
    const tracksForStation = (selectedStation: RadioStation) => selectedStation.songs.flatMap(song => {
      if (!song.file && !song.audioSource) return [];
      const available = song.file ? availableByFile.get(song.file) : undefined;
      if (song.file && !available && !song.audioSource) return [];
      const track = available ?? createVaultRadioTrack(song.file ?? `radio-source-${song.id}`);
      return [{
        ...track,
        id: song.id,
        title: song.title.trim() || track.title,
        artist: song.artist,
        ...(song.audioSource ? { audioSource: song.audioSource } : {}),
      }];
    });
    const selectedTracks = tracksForStation(station);
    const radioTracks = selectedTracks.length > 0 || station.id === DEFAULT_RADIO_STATION.id
      ? selectedTracks
      : tracksForStation(DEFAULT_RADIO_STATION);
    return {
      radioTracks,
      availableTracks,
      customTracks: additionalFiles.map(file => {
        const track = createVaultRadioTrack(file);
        const metadata = trackMetadata[file];
        return metadata ? { ...track, ...metadata } : track;
      }),
    };
  }, [activeRadioStationId, radioStations, trackList, trackMetadata]);
  const playlistKey = `${activeRadioStationId}:${radioTracks.map(track => track.file).join('|')}`;
  const generation = useRef(0);
  const radioTracksRef = useRef(radioTracks);
  radioTracksRef.current = radioTracks;
  const currentTrackIndex = useRef<number | null>(null);
  const finishedTrack = useRef(false);
  const enabledRef = useRef(musicEnabled);
  const volumeRef = useRef(musicVolume);
  const mutedRef = useRef(false);
  const [hasPlaybackError, setHasPlaybackError] = useState(false);
  const [isRadioPlaying, setIsRadioPlaying] = useState(false);
  const [currentTrack, setCurrentTrack] = useState<VaultRadioTrack | null>(null);
  const [playbackOffset, setPlaybackOffset] = useState(0);
  const [localMuted, setLocalMuted] = useState(false);
  const [remoteBroadcast, setRemoteBroadcast] = useState<VaultRadioBroadcastState | null>(null);
  const currentTrackRef = useRef<VaultRadioTrack | null>(null);
  const remoteFileRef = useRef<string | null>(null);
  const remoteStateRef = useRef<VaultRadioBroadcastState | null>(null);
  const remoteReceivedAtRef = useRef(0);
  const remoteAudioCache = useRef(new Map<string, string>());
  const remoteAudioPending = useRef(new Set<string>());

  enabledRef.current = musicEnabled;
  volumeRef.current = musicVolume;
  mutedRef.current = localMuted;
  currentTrackRef.current = currentTrack;

  const setRemoteBroadcastState = useCallback((state: VaultRadioBroadcastState | null) => {
    remoteStateRef.current = state;
    remoteReceivedAtRef.current = state ? Date.now() : 0;
    setRemoteBroadcast(state);
  }, []);

  const getCurrentTrackDataUri = useCallback(async (): Promise<string | undefined> => {
    const track = currentTrackRef.current;
    if (!track || track.bundled || VAULT_RADIO_AUDIO_ASSETS[track.file] !== undefined) return undefined;
    if (track.audioSource?.startsWith('data:audio/')) return track.audioSource;
    const cacheKey = track.audioSource ?? track.file;
    const cached = remoteAudioCache.current.get(cacheKey);
    if (cached) return cached;
    if (remoteAudioPending.current.has(cacheKey)) return undefined;
    const url = getTrackUrl(track.audioSource ?? track.file);
    if (!url) return undefined;
    remoteAudioPending.current.add(cacheKey);
    try {
      const response = await fetch(url);
      if (!response.ok) return undefined;
      const blob = await response.blob();
      if (!blob.size || blob.size > 35_000_000) return undefined;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      const blockSize = 0x8000;
      for (let offset = 0; offset < bytes.length; offset += blockSize) {
        binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + blockSize, bytes.length)));
      }
      const mediaType = blob.type.startsWith('audio/') ? blob.type : 'audio/mpeg';
      const dataUri = `data:${mediaType};base64,${btoa(binary)}`;
      remoteAudioCache.current.set(cacheKey, dataUri);
      return dataUri;
    } catch (error) {
      console.warn(`Vault Radio could not prepare ${track.file} for multiplayer streaming.`, error);
      return undefined;
    } finally {
      remoteAudioPending.current.delete(cacheKey);
    }
  }, []);

  const updateTrackMetadata = useCallback((
    file: string,
    field: keyof VaultRadioTrackMetadata,
    value: string,
  ) => {
    if (
      isMetadataLoading
      || metadataLoadFailed
      || VAULT_RADIO_TRACKS.some(track => track.file === file)
      || !trackList?.tracks.includes(file)
    ) return;

    const fallback = createVaultRadioTrack(file);
    const existing = metadataRef.current[file] ?? { title: fallback.title, artist: fallback.artist };
    const nextEntry: VaultRadioTrackMetadata = field === 'title'
      ? { ...existing, title: value }
      : { ...existing, artist: value.trim() || null };
    const nextMetadata = { ...metadataRef.current, [file]: nextEntry };
    metadataRef.current = nextMetadata;
    setTrackMetadata(nextMetadata);
    metadataWriteQueue.current = metadataWriteQueue.current
      .catch(() => {})
      .then(() => AsyncStorage.setItem(METADATA_STORAGE_KEY, JSON.stringify(nextMetadata)))
      .then(() => setMetadataSaveFailed(false))
      .catch(error => {
        console.warn('Vault Radio saved labels could not be written.', error);
        setMetadataSaveFailed(true);
      });
  }, [isMetadataLoading, metadataLoadFailed, trackList]);

  const playTrack = useCallback(async (index: number, playbackGeneration: number) => {
    const track = radioTracksRef.current[index];
    if (!track) return;
    try {
      const source = await getPlayableTrackSource(track.file, track.audioSource);
      if (!enabledRef.current || generation.current !== playbackGeneration) return;

      currentTrackIndex.current = index;
      player.replace(source);
      player.loop = false;
      player.volume = mutedRef.current ? 0 : volumeRef.current;
      player.play();
      setIsRadioPlaying(true);
      setCurrentTrack(track);
      setHasPlaybackError(false);
    } catch (error) {
      if (generation.current !== playbackGeneration || !enabledRef.current) return;
      console.warn(`Vault Radio could not load ${track.id}.`, error);
      player.pause();
      setIsRadioPlaying(false);
      setCurrentTrack(null);
      setHasPlaybackError(true);
    }
  }, [player]);

  const skipTrack = useCallback((direction: -1 | 1) => {
    if (!enabledRef.current || remoteStateRef.current || radioTracks.length < 2) return;
    const nextIndex = getAdjacentVaultRadioIndex(currentTrackIndex.current, direction, radioTracks.length);
    if (nextIndex === null) return;
    const playbackGeneration = ++generation.current;
    currentTrackIndex.current = nextIndex;
    finishedTrack.current = true;
    setCurrentTrack(null);
    setHasPlaybackError(false);
    player.pause();
    void playTrack(nextIndex, playbackGeneration);
  }, [player, playTrack, radioTracks.length]);

  const skipPrevious = useCallback(() => skipTrack(-1), [skipTrack]);
  const skipNext = useCallback(() => skipTrack(1), [skipTrack]);

  useEffect(() => {
    player.volume = localMuted ? 0 : musicVolume;
  }, [localMuted, musicVolume, player]);

  useEffect(() => {
    const subscription = player.addListener('playbackStatusUpdate', status => {
      setIsRadioPlaying(status.playing);
      if (Number.isFinite(status.currentTime)) setPlaybackOffset(status.currentTime);
      if (status.didJustFinish && enabledRef.current && !finishedTrack.current) {
        if (radioTracks.length === 0) return;
        finishedTrack.current = true;
        const nextIndex = getAdjacentVaultRadioIndex(currentTrackIndex.current, 1, radioTracks.length);
        if (nextIndex === null) return;
        currentTrackIndex.current = nextIndex;
        void playTrack(nextIndex, generation.current);
      } else if (!status.didJustFinish && status.playing) {
        finishedTrack.current = false;
      }
    });
    return () => subscription.remove();
  }, [playTrack, player, radioTracks.length]);

  useEffect(() => {
    if (remoteBroadcast) {
      const state = remoteBroadcast;
      let cancelled = false;
      const track = state.track;
      if (!state.isPlaying || !track) {
        generation.current += 1;
        player.pause();
        setIsRadioPlaying(false);
        setCurrentTrack(track ?? null);
        setPlaybackOffset(0);
        remoteFileRef.current = track?.file ?? null;
        return () => { cancelled = true; };
      }
      const playbackGeneration = ++generation.current;
      void (async () => {
        try {
          const bundled = VAULT_RADIO_AUDIO_ASSETS[track.file];
          let source: number | string;
          if (bundled !== undefined) source = bundled;
          else if (state.audioDataUri) source = state.audioDataUri;
          else source = await getPlayableTrackSource(track.file, track.audioSource);
          if (cancelled || generation.current !== playbackGeneration || remoteStateRef.current?.activeTrackId !== track.id) return;
          const sourceKey = `${track.file}|${state.audioDataUri ? 'p2p' : track.audioSource ?? 'default'}`;
          const changed = remoteFileRef.current !== sourceKey;
          if (changed) {
            player.replace(source);
            player.loop = false;
            remoteFileRef.current = sourceKey;
          }
          const desired = state.elapsedOffsetSeconds
            + Math.max(0, Date.now() - remoteReceivedAtRef.current) / 1000;
          const current = Number.isFinite(player.currentTime) ? player.currentTime : 0;
          if (changed || Math.abs(current - desired) > 1.25) {
            try { player.seekTo(desired); } catch { /* Some audio backends settle after playback starts. */ }
          }
          player.volume = mutedRef.current ? 0 : volumeRef.current;
          if (!player.playing) player.play();
          setIsRadioPlaying(true);
          setPlaybackOffset(desired);
          setCurrentTrack({ ...track, bundled: track.bundled });
          setHasPlaybackError(false);
        } catch (error) {
          if (cancelled) return;
          console.warn(`Vault Radio could not synchronize ${track.file}.`, error);
          setHasPlaybackError(true);
        }
      })();
      return () => { cancelled = true; };
    }
    const playbackGeneration = ++generation.current;
    if (!musicEnabled) {
      currentTrackIndex.current = null;
      setIsRadioPlaying(false);
      setCurrentTrack(null);
      player.pause();
      setHasPlaybackError(false);
      return () => {
        if (generation.current === playbackGeneration) generation.current += 1;
      };
    }

    if (radioTracks.length === 0) {
      currentTrackIndex.current = null;
      setIsRadioPlaying(false);
      setCurrentTrack(null);
      player.pause();
      setHasPlaybackError(true);
      return () => {
        if (generation.current === playbackGeneration) generation.current += 1;
      };
    }

    setHasPlaybackError(false);
    const firstTrackIndex = Math.floor(Math.random() * radioTracks.length);
    currentTrackIndex.current = firstTrackIndex;
    setCurrentTrack(null);
    void playTrack(firstTrackIndex, playbackGeneration);

    return () => {
      if (generation.current === playbackGeneration) generation.current += 1;
      player.pause();
    };
  }, [activeRadioStationId, musicEnabled, player, playTrack, playlistKey, radioTracks.length, remoteBroadcast, getCurrentTrackDataUri]);

  return (
    <VaultRadioStatusContext.Provider value={{
      hasPlaybackError,
      isRadioPlaying,
      currentTrack: currentTrack
        ? radioTracks.find(track => track.id === currentTrack.id)
          ?? radioTracks.find(track => track.file === currentTrack.file)
          ?? currentTrack
        : null,
      availableTracks,
      customTracks,
      isTrackListLoading: hasConfiguredApi && trackListLoading,
      isMetadataLoading,
      metadataLoadFailed,
      metadataSaveFailed,
      playbackOffset,
      localMuted,
      setLocalMuted,
      setRemoteBroadcastState,
      getCurrentTrackDataUri,
      updateTrackMetadata,
      canSkip: !remoteBroadcast && musicEnabled && radioTracks.length > 1 && (currentTrack !== null || hasPlaybackError),
      skipPrevious,
      skipNext,
    }}>
      {children}
    </VaultRadioStatusContext.Provider>
  );
}

export function useVaultRadioStatus() {
  return useContext(VaultRadioStatusContext);
}
