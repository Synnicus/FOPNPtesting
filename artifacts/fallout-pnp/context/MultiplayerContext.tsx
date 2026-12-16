import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import { useApp } from '@/context/AppContext';
import { useVaultRadioStatus } from '@/context/VaultRadioContext';
import {
  buildAssignedCharacterSheet,
  buildSessionSnapshot,
  isSessionSnapshot,
  validatePlayerRequest,
  type AssignedCharacterSheet,
  type PlayerActionRequest,
  type SessionParticipantProfile,
  type SessionSnapshot,
} from '@/data/multiplayer';
import {
  createRoomCode,
  derivePassphraseRoom,
  detectDiscordActivityContext,
  isSignedPassphraseRoomId,
  isValidPassphrase,
  looksLikeLegacyInvite,
  makeDiscordRoomId,
  makeRoomShareUrl,
  normalizePassphrase,
  parseSessionInvite,
  type PassphraseRoom,
} from '@/data/discordSession';
import { selectRelayUrls } from '@/data/multiplayerRelays';
import { attachBoardSync, type BoardSyncController } from '@/context/boardSyncTransport';
import { hydrateBoardView, type SyncBoardView, type SyncEvent, type SyncObservation } from '@/data/multiplayerSync';
import {
  UNRESTRICTED,
  setPlayerPermissionDeniedHandler,
  setPlayerPermissions,
} from '@/data/playerPermissions';

const MULTIPLAYER_APP_ID = `fallout-pnp-2.0-${process.env.EXPO_PUBLIC_REPL_ID ?? 'local'}`;
const DISCORD_CLIENT_ID = process.env.EXPO_PUBLIC_DISCORD_CLIENT_ID?.trim() ?? '';

const LAST_SESSION_KEY = 'fallout-pnp-multiplayer-last-session';
const LOBBY_DISCOVERY_TIMEOUT_MS = 30_000;

export interface LastSession {
  role: 'host' | 'player';
  passphrase: string;
  displayName: string;
}

export interface PlayerNameplate {
  userId: string;
  displayName: string;
  discordUserId?: string;
  avatarUrl?: string;
  speaking: boolean;
}

type SessionRole = 'host' | 'player' | null;
type SessionStatus = 'offline' | 'joining' | 'hosting' | 'connected' | 'error';

export interface MultiplayerPeer {
  peerId: string;
  userId: string;
  displayName: string;
  discordUserId?: string;
  avatarUrl?: string;
  roles: string[];
}

export interface DiscordSessionParticipant {
  id: string;
  username: string;
  nickname?: string;
  avatarUrl?: string;
}

interface MultiplayerContextValue {
  available: boolean;
  status: SessionStatus;
  role: SessionRole;
  error: string | null;
  roomCode: string;
  shareUrl: string;
  peers: MultiplayerPeer[];
  discordActivity: boolean;
  discordReady: boolean;
  discordChannelId: string | null;
  discordConfigMissing: boolean;
  discordParticipants: DiscordSessionParticipant[];
  snapshot: SessionSnapshot | null;
  /** Players: the GM's live board with downloaded images filled in; null until the first full sync. */
  syncedBoard: SyncBoardView | null;
  /** Players: images received over peer-to-peer streaming versus images the board references. */
  syncProgress: { have: number; total: number };
  /** Players: animation events (moves, attacks, damage, healing, stance changes) from the GM. */
  subscribeSyncEvents: (listener: (events: SyncEvent[]) => void) => () => void;
  assignedCharacter: AssignedCharacterSheet | null;
  requests: PlayerActionRequest[];
  assignments: Record<string, string>;
  selfUserId: string | null;
  passphrase: string;
  lastSession: LastSession | null;
  restrictPlayers: boolean;
  setRestrictPlayers: (enabled: boolean) => void;
  /** Live player (name, Discord avatar, speaking) assigned to a character or NPC, if any. */
  playerForCharacter: (characterId: string | null | undefined) => PlayerNameplate | null;
  voiceUnavailable: boolean;
  lobbyOpen: boolean;
  openLobby: () => void;
  closeLobby: () => void;
  hostSession: (displayName?: string, passphrase?: string) => Promise<void>;
  joinSession: (roomCodeOrPassphrase: string, displayName?: string) => Promise<void>;
  leaveSession: () => Promise<void>;
  setDisplayName: (displayName: string) => void;
  setDiscordIdentity: (discordUserId: string | null) => void;
  assignCharacter: (userId: string, characterId: string | null) => void;
  submitRequest: (request: Omit<PlayerActionRequest, 'id' | 'createdAt' | 'status' | 'fromPeerId'>) => Promise<void>;
  resolveRequest: (requestId: string, accepted: boolean) => void;
}

const MultiplayerContext = createContext<MultiplayerContextValue | null>(null);

export function MultiplayerProvider({ children }: { children: React.ReactNode }) {
  const app = useApp();
  const radio = useVaultRadioStatus();
  const [status, setStatus] = useState<SessionStatus>('offline');
  const [role, setRole] = useState<SessionRole>(null);
  const [error, setError] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [peers, setPeers] = useState<MultiplayerPeer[]>([]);
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);
  const [syncedView, setSyncedView] = useState<SyncBoardView | null>(null);
  const [assetVersion, setAssetVersion] = useState(0);
  const boardSyncRef = useRef<BoardSyncController | null>(null);
  const syncListenersRef = useRef(new Set<(events: SyncEvent[]) => void>());
  const [assignedCharacter, setAssignedCharacter] = useState<AssignedCharacterSheet | null>(null);
  const [requests, setRequests] = useState<PlayerActionRequest[]>([]);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [displayName, setDisplayNameState] = useState('Wasteland Player');
  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [selfUserId, setSelfUserId] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [restrictPlayers, setRestrictPlayersState] = useState(false);
  const [peerSpeaking, setPeerSpeaking] = useState<Record<string, boolean>>({});
  const [speakingDiscordIds, setSpeakingDiscordIds] = useState<ReadonlySet<string>>(() => new Set());
  const [voiceUnavailable, setVoiceUnavailable] = useState(false);
  const [lastSession, setLastSession] = useState<LastSession | null>(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
    try {
      const parsed = JSON.parse(window.localStorage.getItem(LAST_SESSION_KEY) ?? 'null') as Partial<LastSession> | null;
      return parsed && (parsed.role === 'host' || parsed.role === 'player')
        && typeof parsed.passphrase === 'string' && isValidPassphrase(parsed.passphrase)
        ? { role: parsed.role, passphrase: parsed.passphrase, displayName: String(parsed.displayName ?? '').slice(0, 36) }
        : null;
    } catch { return null; }
  });
  const [discordActivity, setDiscordActivity] = useState(false);
  const [discordReady, setDiscordReady] = useState(false);
  const [discordChannelId, setDiscordChannelId] = useState<string | null>(null);
  const [selectedDiscordUserId, setSelectedDiscordUserId] = useState<string | null>(null);
  const [discordConfigMissing, setDiscordConfigMissing] = useState(false);
  const [discordParticipants, setDiscordParticipants] = useState<DiscordSessionParticipant[]>([]);
  const activityInstanceIdRef = useRef<string | null>(null);
  const roomRef = useRef<import('trystero').Room | null>(null);
  const snapshotStateRef = useRef<import('trystero').SharedState<SessionSnapshot | null> | null>(null);
  const sheetActionRef = useRef<import('trystero').MessageAction<{ character: AssignedCharacterSheet | null }> | null>(null);
  const requestActionRef = useRef<import('trystero').MessageAction<Omit<PlayerActionRequest, 'fromPeerId' | 'status'>> | null>(null);
  const responseActionRef = useRef<import('trystero').MessageAction<{ requestId: string; accepted: boolean }> | null>(null);
  const profileRef = useRef<import('trystero').UserState<SessionParticipantProfile> | null>(null);
  const voiceRef = useRef<import('trystero').UserState<{ speaking: boolean }> | null>(null);
  const assignmentsStateRef = useRef<import('trystero').SharedState<Record<string, string>> | null>(null);
  const settingsStateRef = useRef<import('trystero').SharedState<{ restrictPlayers: boolean }> | null>(null);
  const lobbyRef = useRef<import('trystero').Room | null>(null);
  const selfUserIdRef = useRef<string | null>(null);
  const isHostRef = useRef(false);
  const unsubsRef = useRef<(() => void)[]>([]);
  const requestRateRef = useRef(new Map<string, number[]>());

  const available = Platform.OS === 'web';

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const context = detectDiscordActivityContext({
      platform: Platform.OS,
      search: window.location.search,
      isIframe: window.parent !== window,
    });
    setDiscordActivity(context.isActivityFrame);
    activityInstanceIdRef.current = context.instanceId;
    setDiscordConfigMissing(context.isActivityFrame && !DISCORD_CLIENT_ID);
    if (!context.isActivityFrame || !DISCORD_CLIENT_ID) return undefined;

    let disposed = false;
    let cleanupSubscription: (() => void) | undefined;
    const connectDiscord = async () => {
      try {
        const { DiscordSDK, Events } = await import('@discord/embedded-app-sdk');
        const sdk = new DiscordSDK(DISCORD_CLIENT_ID);
        await sdk.ready();
        if (disposed) return;
        setDiscordReady(true);
        setDiscordChannelId(sdk.channelId);
        const updateParticipants = (items: { participants: { id: string; username: string; nickname?: string; avatar?: string | null }[] }) => {
          if (disposed) return;
          setDiscordParticipants(items.participants.map(participant => ({
            id: participant.id,
            username: participant.username,
            ...(participant.nickname ? { nickname: participant.nickname } : {}),
            ...(participant.avatar ? {
              avatarUrl: `https://cdn.discordapp.com/avatars/${participant.id}/${participant.avatar}.png?size=64`,
            } : {}),
          })));
        };
        const initial = await sdk.commands.getActivityInstanceConnectedParticipants();
        updateParticipants(initial);
        sdk.subscribe(Events.ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE, updateParticipants);
        const unsubscribers: (() => void)[] = [
          () => sdk.unsubscribe(Events.ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE, updateParticipants),
        ];
        // Speaking events need the voice-read scope; without it Discord rejects the
        // subscription and speaking indicators simply stay off.
        if (sdk.channelId) {
          const setSpeaking = (userId: string, speaking: boolean) => setSpeakingDiscordIds(current => {
            if (current.has(userId) === speaking) return current;
            const next = new Set(current);
            if (speaking) next.add(userId); else next.delete(userId);
            return next;
          });
          const onStart = (event: { user_id?: string }) => { if (!disposed && event?.user_id) setSpeaking(event.user_id, true); };
          const onStop = (event: { user_id?: string }) => { if (!disposed && event?.user_id) setSpeaking(event.user_id, false); };
          try {
            const args = { channel_id: sdk.channelId } as never;
            await sdk.subscribe(Events.SPEAKING_START, onStart as never, args);
            await sdk.subscribe(Events.SPEAKING_STOP, onStop as never, args);
            unsubscribers.push(
              () => { void sdk.unsubscribe(Events.SPEAKING_START, onStart as never, args); },
              () => { void sdk.unsubscribe(Events.SPEAKING_STOP, onStop as never, args); },
            );
          } catch {
            if (!disposed) setVoiceUnavailable(true);
          }
        } else {
          setVoiceUnavailable(true);
        }
        cleanupSubscription = () => unsubscribers.forEach(unsubscribe => { try { unsubscribe(); } catch { /* already closed */ } });
      } catch (cause) {
        if (!disposed) setError(cause instanceof Error ? `Discord Activity: ${cause.message}` : 'Discord Activity could not initialize.');
      }
    };
    void connectDiscord();
    return () => {
      disposed = true;
      cleanupSubscription?.();
    };
  }, []);

  const refreshPeerView = useCallback((room: NonNullable<typeof roomRef.current>) => {
    const currentProfiles = profileRef.current?.getAll() ?? {};
    const nextPeers = Object.entries(room.getPeers()).map(([peerId, info]) => ({
      peerId,
      userId: info.userId,
      displayName: currentProfiles[info.userId]?.displayName?.trim() || `Player ${info.userId.slice(0, 5)}`,
      ...(currentProfiles[info.userId]?.discordUserId ? { discordUserId: currentProfiles[info.userId].discordUserId } : {}),
      ...(currentProfiles[info.userId]?.avatarUrl ? { avatarUrl: currentProfiles[info.userId].avatarUrl } : {}),
      roles: [...info.roles],
    }));
    setPeers(nextPeers);
    const voices = voiceRef.current?.getAll() ?? {};
    setPeerSpeaking(Object.fromEntries(Object.entries(voices).map(([userId, voice]) => [userId, voice?.speaking === true])));
    if (!isHostRef.current) {
      const hostOnline = nextPeers.some(peer => peer.roles.includes('admin'));
      setStatus(hostOnline ? 'connected' : 'joining');
    }
  }, []);

  const leaveSession = useCallback(async () => {
    const currentRoom = roomRef.current;
    const currentLobby = lobbyRef.current;
    unsubsRef.current.splice(0).forEach(unsubscribe => unsubscribe());
    roomRef.current = null;
    lobbyRef.current = null;
    voiceRef.current = null;
    assignmentsStateRef.current = null;
    settingsStateRef.current = null;
    snapshotStateRef.current = null;
    sheetActionRef.current = null;
    requestActionRef.current = null;
    responseActionRef.current = null;
    profileRef.current = null;
    selfUserIdRef.current = null;
    isHostRef.current = false;
    boardSyncRef.current = null;
    setSyncedView(null);
    requestRateRef.current.clear();
    if (currentLobby) await currentLobby.leave().catch(() => {});
    if (currentRoom) await currentRoom.leave().catch(() => {});
    setSelfUserId(null);
    setPassphrase('');
    setRestrictPlayersState(false);
    setPeerSpeaking({});
    setStatus('offline');
    setRole(null);
    setRoomCode('');
    setShareUrl('');
    setPeers([]);
    setSnapshot(null);
    setAssignedCharacter(null);
    setRequests([]);
    setAssignments({});
    setError(null);
  }, []);

  const connectRoom = useCallback(async (
    roomName: string,
    password: string,
    asHost: boolean,
    publicCode: string,
    preferredName?: string,
    passphraseSession?: { passphrase: string; derived: PassphraseRoom },
  ) => {
    if (!available || !roomName.trim()) throw new Error('Peer-to-peer sessions are available in web browsers only.');
    await leaveSession();
    setStatus('joining');
    setError(null);
    const roomDisplayName = preferredName?.trim().slice(0, 36) || displayName.trim() || 'Wasteland Player';
    setDisplayNameState(roomDisplayName);
    try {
      const { joinRoom, roles: rolesPlugin, defaultRelayUrls } = await import('trystero');
      const room = joinRoom({
        appId: MULTIPLAYER_APP_ID,
        password,
        use: [rolesPlugin({ selfAsAdmin: asHost })],
        maxUsers: 16,
        relayConfig: { urls: selectRelayUrls(defaultRelayUrls) },
      }, roomName) as NonNullable<typeof roomRef.current>;
      roomRef.current = room;
      isHostRef.current = asHost;
      await room.ready;
      const self = await room.getSelf();
      selfUserIdRef.current = self.userId;
      setSelfUserId(self.userId);
      const snapshotState = room.makeState<SessionSnapshot | null>('campaign-state', null, {
        roles: 'admin',
        validate: next => next === null || isSessionSnapshot(next),
      });
      const assignmentsState = room.makeState<Record<string, string>>('assignments', {}, {
        roles: 'admin',
        validate: next => !!next && typeof next === 'object' && !Array.isArray(next)
          && Object.keys(next).length <= 64
          && Object.entries(next).every(([userId, characterId]) => userId.length <= 40
            && typeof characterId === 'string' && characterId.length <= 128),
      });
      const settingsState = room.makeState<{ restrictPlayers: boolean }>('settings', { restrictPlayers: false }, {
        roles: 'admin',
        validate: next => !!next && typeof next.restrictPlayers === 'boolean' && Object.keys(next).length === 1,
      });
      const voice = room.makeUserState<{ speaking: boolean }>('voice', { speaking: false }, {
        validate: next => !!next && typeof next.speaking === 'boolean' && Object.keys(next).length === 1,
      });
      const sheetAction = room.makeAction<{ character: AssignedCharacterSheet | null }>('assigned-sheet', { roles: 'admin' });
      const requestAction = room.makeAction<Omit<PlayerActionRequest, 'fromPeerId' | 'status'>>('player-request');
      const responseAction = room.makeAction<{ requestId: string; accepted: boolean }>('player-request-response', { roles: 'admin' });
      const selectedDiscordUser = discordParticipants.find(item => item.id === selectedDiscordUserId);
      const initialProfile: SessionParticipantProfile = {
        displayName: roomDisplayName,
        ...(selectedDiscordUser ? {
          discordUserId: selectedDiscordUser.id,
          ...(selectedDiscordUser.avatarUrl ? { avatarUrl: selectedDiscordUser.avatarUrl } : {}),
        } : {}),
      };
      const profile = room.makeUserState<SessionParticipantProfile>('profile', initialProfile, {
        validate: next => typeof next.displayName === 'string' && next.displayName.length <= 36
          && Object.keys(next).every(key => ['displayName', 'discordUserId', 'avatarUrl'].includes(key))
          && (next.discordUserId === undefined || /^\d{1,24}$/.test(next.discordUserId))
          && (next.avatarUrl === undefined || /^https:\/\/cdn\.discordapp\.com\/avatars\/\d{1,24}\/[A-Za-z0-9_]+\.png\?size=64$/.test(next.avatarUrl)),
      });
      snapshotStateRef.current = snapshotState;
      sheetActionRef.current = sheetAction;
      requestActionRef.current = requestAction;
      responseActionRef.current = responseAction;
      profileRef.current = profile;
      voiceRef.current = voice;
      assignmentsStateRef.current = assignmentsState;
      settingsStateRef.current = settingsState;

      const boardSync = attachBoardSync(room, asHost, {
        onView: setSyncedView,
        onEvents: events => { syncListenersRef.current.forEach(listener => listener(events)); },
        onAssetsChanged: () => setAssetVersion(version => version + 1),
      });
      boardSyncRef.current = boardSync;
      unsubsRef.current.push(() => boardSync.dispose());

      unsubsRef.current.push(snapshotState.onChange((next, ctx) => {
        if (next && isSessionSnapshot(next) && ctx.roles.includes('admin')) setSnapshot(next);
      }, { replay: true }));
      unsubsRef.current.push(sheetAction.onMessage((packet, ctx) => {
        if (!ctx.roles.includes('admin')) return;
        setAssignedCharacter(packet.character);
      }));
      unsubsRef.current.push(requestAction.onMessage((request, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !validatePlayerRequest(request)) return;
        const now = Date.now();
        const recent = (requestRateRef.current.get(ctx.peerId) ?? []).filter(timestamp => now - timestamp < 10_000);
        if (recent.length >= 5) return;
        recent.push(now);
        requestRateRef.current.set(ctx.peerId, recent);
        setRequests(current => {
          if (current.some(item => item.id === request.id)) return current;
          return [...current, { ...request, fromPeerId: ctx.peerId, status: 'pending' as const }].slice(-50);
        });
      }));
      unsubsRef.current.push(responseAction.onMessage((packet, ctx) => {
        if (ctx.roles.includes('admin')) return;
        setRequests(current => current.map(item => item.id === packet.requestId
          ? { ...item, status: packet.accepted ? 'approved' : 'declined' }
          : item));
      }));
      unsubsRef.current.push(assignmentsState.onChange((next, ctx) => {
        if (ctx.roles.includes('admin') && next) setAssignments({ ...next });
      }, { replay: true }));
      unsubsRef.current.push(settingsState.onChange((next, ctx) => {
        if (ctx.roles.includes('admin') && next) setRestrictPlayersState(next.restrictPlayers);
      }, { replay: true }));
      unsubsRef.current.push(voice.onChange(() => refreshPeerView(room)));
      unsubsRef.current.push(profile.onChange(() => refreshPeerView(room), { replay: true }));
      unsubsRef.current.push(room.onPeerJoin(() => refreshPeerView(room), { replay: true }));
      unsubsRef.current.push(room.onPeerLeave(() => refreshPeerView(room)));
      unsubsRef.current.push(room.onError(roomError => {
        setError(`Peer-to-peer ${roomError.code}: ${roomError.message}`);
      }));

      const profileUpdate: SessionParticipantProfile = initialProfile;
      profile.set(profileUpdate).catch(() => {});
      refreshPeerView(room);
      const code = passphraseSession ? passphraseSession.passphrase : asHost ? self.roomId : publicCode;
      setRoomCode(code);
      setPassphrase(passphraseSession?.passphrase ?? '');
      setShareUrl(!passphraseSession && available && typeof window !== 'undefined' ? makeRoomShareUrl(window.location.href, code) : '');
      if (passphraseSession) {
        const remembered: LastSession = { role: asHost ? 'host' : 'player', passphrase: passphraseSession.passphrase, displayName: roomDisplayName };
        setLastSession(remembered);
        try { window.localStorage.setItem(LAST_SESSION_KEY, JSON.stringify(remembered)); } catch { /* storage unavailable */ }
      }
      if (asHost && passphraseSession) {
        // Players only know the passphrase, so the GM announces its host-signed room ID in a
        // small discovery room derived from the same passphrase.
        const lobby = joinRoom({
          appId: MULTIPLAYER_APP_ID,
          password: passphraseSession.derived.password,
          maxUsers: 16,
          relayConfig: { urls: selectRelayUrls(defaultRelayUrls) },
        }, passphraseSession.derived.lobbyName) as NonNullable<typeof roomRef.current>;
        lobbyRef.current = lobby;
        await lobby.ready;
        const announce = lobby.makeAction<{ roomId: string }>('host-room');
        const find = lobby.makeAction<{ ask: true }>('find-host');
        unsubsRef.current.push(lobby.onPeerJoin(peer => { announce.send({ roomId: self.roomId }, { target: peer.peerId }).catch(() => {}); }, { replay: true }));
        unsubsRef.current.push(find.onMessage((_message, ctx) => { announce.send({ roomId: self.roomId }, { target: ctx.peerId }).catch(() => {}); }));
      }
      setRole(asHost ? 'host' : 'player');
      setStatus(asHost ? 'hosting' : Object.values(room.getPeers()).some(peer => peer.roles.includes('admin')) ? 'connected' : 'joining');
      if (!asHost && snapshotState.get() && isSessionSnapshot(snapshotState.get())) setSnapshot(snapshotState.get()!);
    } catch (cause) {
      await leaveSession();
      setStatus('error');
      const message = cause instanceof Error ? cause.message : 'Peer-to-peer session could not start.';
      setError(message);
      throw new Error(message);
    }
  }, [available, displayName, discordParticipants, leaveSession, refreshPeerView, selectedDiscordUserId]);

  const hostSession = useCallback(async (name = displayName, hostPassphrase?: string) => {
    if (!available) throw new Error('Multiplayer is currently available in web browsers only.');
    if (hostPassphrase?.trim()) {
      if (!isValidPassphrase(hostPassphrase)) throw new Error('Use a session passphrase of at least 4 characters.');
      const derived = await derivePassphraseRoom(hostPassphrase);
      await connectRoom(derived.roomName, derived.password, true, normalizePassphrase(hostPassphrase), name, {
        passphrase: normalizePassphrase(hostPassphrase), derived,
      });
      return;
    }
    if (discordActivity && !discordReady) {
      throw new Error('Discord Activity initialization is not ready. Confirm the Discord Client ID and allowed Activity URL before hosting.');
    }
    const instanceId = discordReady ? activityInstanceIdRef.current : null;
    if (instanceId) {
      const publicCode = `activity-${instanceId}`;
      await connectRoom(makeDiscordRoomId(instanceId), instanceId, true, publicCode, name);
      return;
    }
    const code = createRoomCode(window.crypto);
    await connectRoom(`manual-${code}`, code, true, code, name);
  }, [available, connectRoom, discordActivity, discordReady, displayName]);

  const joinWithPassphrase = useCallback(async (rawPassphrase: string, name: string) => {
    if (!isValidPassphrase(rawPassphrase)) throw new Error('Enter the GM’s session passphrase (at least 4 characters).');
    const derived = await derivePassphraseRoom(rawPassphrase);
    await leaveSession();
    setStatus('joining');
    setError(null);
    let lobby: NonNullable<typeof roomRef.current> | null = null;
    try {
      const { joinRoom, defaultRelayUrls } = await import('trystero');
      lobby = joinRoom({
        appId: MULTIPLAYER_APP_ID,
        password: derived.password,
        maxUsers: 16,
        relayConfig: { urls: selectRelayUrls(defaultRelayUrls) },
      }, derived.lobbyName) as NonNullable<typeof roomRef.current>;
      lobbyRef.current = lobby;
      await lobby.ready;
      const announce = lobby.makeAction<{ roomId: string }>('host-room');
      const find = lobby.makeAction<{ ask: true }>('find-host');
      const activeLobby = lobby;
      const hostRoomId = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error('No GM is hosting that passphrase yet. Check the spelling, or ask the GM to host first.'));
        }, LOBBY_DISCOVERY_TIMEOUT_MS);
        const ask = () => { find.send({ ask: true }).catch(() => {}); };
        const interval = setInterval(ask, 2500);
        const offJoin = activeLobby.onPeerJoin(peer => { find.send({ ask: true }, { target: peer.peerId }).catch(() => {}); }, { replay: true });
        const offMessage = announce.onMessage(message => {
          if (!isSignedPassphraseRoomId(message?.roomId, derived.roomName)) return;
          cleanup();
          resolve(message.roomId);
        });
        function cleanup() { clearTimeout(timer); clearInterval(interval); offJoin(); offMessage(); }
        ask();
      });
      lobbyRef.current = null;
      await lobby.leave().catch(() => {});
      lobby = null;
      await connectRoom(hostRoomId, derived.password, false, hostRoomId, name, {
        passphrase: normalizePassphrase(rawPassphrase), derived,
      });
    } catch (cause) {
      lobbyRef.current = null;
      if (lobby) await lobby.leave().catch(() => {});
      await leaveSession();
      const message = cause instanceof Error ? cause.message : 'Could not join that session.';
      setStatus('error');
      setError(message);
      throw new Error(message);
    }
  }, [connectRoom, leaveSession]);

  const joinSession = useCallback(async (rawCode: string, name = displayName) => {
    if (!looksLikeLegacyInvite(rawCode)) {
      await joinWithPassphrase(rawCode, name);
      return;
    }
    let entered = rawCode.trim();
    if (/^https?:\/\//i.test(entered)) {
      try { entered = new URL(entered).searchParams.get('room') ?? ''; } catch { entered = ''; }
    }
    const invite = parseSessionInvite(entered);
    if (!invite) {
      throw new Error(discordActivity
        ? 'Ask the GM to share the signed Discord session code or invite link.'
        : 'Enter the GM’s signed room code or invite link.');
    }
    await connectRoom(invite.roomId, invite.password, false, invite.roomId, name);
  }, [connectRoom, discordActivity, displayName, joinWithPassphrase]);

  const setDisplayName = useCallback((name: string) => {
    const clean = name.trim().slice(0, 36);
    setDisplayNameState(clean || 'Wasteland Player');
    const profile = profileRef.current?.get();
    profileRef.current?.set({ ...profile, displayName: clean || 'Wasteland Player' }).catch(() => {});
  }, []);

  const setDiscordIdentity = useCallback((discordUserId: string | null) => {
    setSelectedDiscordUserId(discordUserId);
    const participant = discordUserId
      ? discordParticipants.find(item => item.id === discordUserId)
      : undefined;
    const nextName = participant ? participant.nickname || participant.username : displayName;
    if (participant) setDisplayNameState(nextName);
    const profile = profileRef.current?.get();
    profileRef.current?.set({
      displayName: nextName,
      ...(participant ? {
        discordUserId: participant.id,
        ...(participant.avatarUrl ? { avatarUrl: participant.avatarUrl } : {}),
      } : {}),
    }).catch(() => {});
  }, [discordParticipants, displayName]);

  const assignCharacter = useCallback((userId: string, characterId: string | null) => {
    if (!isHostRef.current) return;
    setAssignments(current => {
      const next = { ...current };
      if (characterId) {
        // A character has one player at a time; reassigning moves it.
        for (const [otherId, held] of Object.entries(next)) if (held === characterId) delete next[otherId];
        next[userId] = characterId;
      }
      else delete next[userId];
      assignmentsStateRef.current?.set(next).catch(() => {});
      return next;
    });
  }, []);

  const setRestrictPlayers = useCallback((enabled: boolean) => {
    if (!isHostRef.current) return;
    setRestrictPlayersState(enabled);
    settingsStateRef.current?.set({ restrictPlayers: enabled }).catch(() => {});
  }, []);

  const speakingByUserId = useMemo(() => {
    const result: Record<string, boolean> = {};
    for (const peer of peers) {
      result[peer.userId] = peerSpeaking[peer.userId] === true
        || (!!peer.discordUserId && speakingDiscordIds.has(peer.discordUserId));
    }
    return result;
  }, [peers, peerSpeaking, speakingDiscordIds]);

  const selfDiscordUserId = selectedDiscordUserId;
  const selfSpeaking = !!selfDiscordUserId && speakingDiscordIds.has(selfDiscordUserId);
  useEffect(() => {
    const voice = voiceRef.current;
    if (!voice || role !== 'player') return;
    if (voice.get()?.speaking === selfSpeaking) return;
    voice.set({ speaking: selfSpeaking }).catch(() => {});
  }, [role, selfSpeaking, status]);

  const nameplates = useMemo(() => {
    const result: Record<string, PlayerNameplate> = {};
    for (const [userId, characterId] of Object.entries(assignments)) {
      if (userId === selfUserId) {
        const selfParticipant = discordParticipants.find(item => item.id === selfDiscordUserId);
        result[characterId] = {
          userId, displayName, speaking: selfSpeaking,
          ...(selfParticipant ? { discordUserId: selfParticipant.id } : {}),
          ...(selfParticipant?.avatarUrl ? { avatarUrl: selfParticipant.avatarUrl } : {}),
        };
        continue;
      }
      const peer = peers.find(item => item.userId === userId);
      if (!peer) continue;
      result[characterId] = {
        userId, displayName: peer.displayName, speaking: speakingByUserId[userId] === true,
        ...(peer.discordUserId ? { discordUserId: peer.discordUserId } : {}),
        ...(peer.avatarUrl ? { avatarUrl: peer.avatarUrl } : {}),
      };
    }
    return result;
  }, [assignments, peers, selfUserId, displayName, selfSpeaking, selfDiscordUserId, discordParticipants, speakingByUserId]);

  const playerForCharacter = useCallback(
    (characterId: string | null | undefined) => (characterId ? nameplates[characterId] ?? null : null),
    [nameplates],
  );

  useEffect(() => {
    if (role !== 'player' || !restrictPlayers) {
      setPlayerPermissions(UNRESTRICTED);
      return;
    }
    const activeEntry = snapshot?.initiative.find(entry => entry.id === snapshot.activeEntryId);
    setPlayerPermissions({
      restricted: true,
      selfCharacterId: (selfUserId ? assignments[selfUserId] : undefined) ?? null,
      activeCharacterId: activeEntry?.characterId ?? null,
      combatActive: snapshot?.combatActive ?? false,
    });
  }, [role, restrictPlayers, selfUserId, assignments, snapshot]);

  useEffect(() => {
    let lastAlert = 0;
    setPlayerPermissionDeniedHandler(message => {
      const now = Date.now();
      if (now - lastAlert < 1500) return;
      lastAlert = now;
      if (typeof window !== 'undefined' && typeof window.alert === 'function') window.alert(message);
    });
    return () => {
      setPlayerPermissionDeniedHandler(null);
      setPlayerPermissions(UNRESTRICTED);
    };
  }, []);

  const submitRequest = useCallback(async (
    request: Omit<PlayerActionRequest, 'id' | 'createdAt' | 'status' | 'fromPeerId'>,
  ) => {
    if (role !== 'player') throw new Error('Only a player client can send a request.');
    const action = requestActionRef.current;
    const room = roomRef.current;
    if (!action || !room) throw new Error('Join a multiplayer session first.');
    const host = Object.entries(room.getPeers()).find(([, peer]) => peer.roles.includes('admin'));
    if (!host) throw new Error('The GM host is not connected yet.');
    await action.send({ ...request, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, createdAt: Date.now() }, { target: host[0] });
  }, [role]);

  const resolveRequest = useCallback((requestId: string, accepted: boolean) => {
    if (role !== 'host') return;
    const request = requests.find(item => item.id === requestId);
    if (!request) return;
    setRequests(current => current.map(item => item.id === requestId
      ? { ...item, status: accepted ? 'approved' : 'declined' }
      : item));
    responseActionRef.current?.send({ requestId, accepted }, { target: request.fromPeerId }).catch(() => {});
  }, [requests, role]);

  const publicRadioTrack = useMemo(() => radio.currentTrack
    ? { title: radio.currentTrack.title, artist: radio.currentTrack.artist, file: radio.currentTrack.file }
    : null, [radio.currentTrack]);

  useEffect(() => {
    if (role !== 'host' || status !== 'hosting' || !app.loaded) return;
    const state = snapshotStateRef.current;
    if (!state) return;
    const next = buildSessionSnapshot(app, publicRadioTrack);
    setSnapshot(next);
    state.set(next).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not sync campaign state.'));
  }, [
    role, status, app.loaded, app.campaignName, app.currentRound, app.combatActive, app.activeEntryId,
    app.initiativeEntries, app.characters, app.tacticalMaps, app.activeTacticalMapId, app.combatLogEntries,
    app.allWeapons, app.allArmor, publicRadioTrack,
  ]);

  useEffect(() => {
    if (role !== 'host' || status !== 'hosting' || !app.loaded) return undefined;
    const timer = setTimeout(() => {
      const sync = boardSyncRef.current;
      if (!sync) return;
      const map = app.tacticalMaps.find(item => item.id === app.activeTacticalMapId);
      const observation: SyncObservation = {
        characters: app.characters.map(character => ({
          id: character.id, type: character.type, hp: character.currentHp, maxHp: character.maxHp, position: character.position,
        })),
        tokens: (map?.board.tokens ?? []).map(token => ({ characterId: token.characterId, q: token.q, r: token.r })),
        log: app.combatLogEntries.slice(-80).map(entry => ({
          id: entry.id, kind: entry.kind, attackerId: entry.attackerId, defenderId: entry.defenderId,
        })),
      };
      sync.push(map ? { map, library: app.obstacleLibrary.items, characters: app.characters } : null, observation);
    }, 80);
    return () => clearTimeout(timer);
  }, [
    role, status, app.loaded, app.tacticalMaps, app.activeTacticalMapId, app.obstacleLibrary,
    app.characters, app.combatLogEntries,
  ]);

  const syncedBoard = useMemo(() => {
    const sync = boardSyncRef.current;
    return syncedView && sync ? hydrateBoardView(syncedView, id => sync.asset(id)) : null;
    // assetVersion changes whenever another image finishes downloading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncedView, assetVersion]);
  const syncProgress = useMemo(
    () => boardSyncRef.current?.progress() ?? { have: 0, total: 0 },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [syncedView, assetVersion],
  );
  const subscribeSyncEvents = useCallback((listener: (events: SyncEvent[]) => void) => {
    syncListenersRef.current.add(listener);
    return () => { syncListenersRef.current.delete(listener); };
  }, []);

  useEffect(() => {
    if (role !== 'host' || !snapshot) return;
    const room = roomRef.current;
    const action = sheetActionRef.current;
    if (!room || !action) return;
    const allPeers = room.getPeers();
    for (const [peerId, peer] of Object.entries(allPeers)) {
      if (peer.roles.includes('admin')) continue;
      const characterId = assignments[peer.userId];
      const character = characterId ? app.characters.find(item => item.id === characterId) : undefined;
      const sheet = character ? buildAssignedCharacterSheet(character, app) : null;
      action.send({ character: sheet }, { target: peerId }).catch(() => {});
    }
  }, [role, snapshot, assignments, peers, app.characters, app.allWeapons, app.allArmor]);

  const openLobby = useCallback(() => { router.navigate('/(tabs)/multiplayer'); }, []);
  const closeLobby = useCallback(() => { setLobbyOpen(false); }, []);
  const value: MultiplayerContextValue = {
    available, status, role, error, roomCode, shareUrl, peers, discordActivity, discordReady, discordChannelId, discordConfigMissing,
    discordParticipants, snapshot, syncedBoard, syncProgress, subscribeSyncEvents, assignedCharacter, requests, assignments, selfUserId, passphrase, lastSession,
    restrictPlayers, setRestrictPlayers, playerForCharacter, voiceUnavailable, lobbyOpen, openLobby, closeLobby,
    hostSession, joinSession, leaveSession, setDisplayName, setDiscordIdentity, assignCharacter, submitRequest, resolveRequest,
  };

  return <MultiplayerContext.Provider value={value}>{children}</MultiplayerContext.Provider>;
}

/** Safe outside the provider (test screens): nameplates and permissions simply stay off. */
export function useOptionalMultiplayer() {
  return useContext(MultiplayerContext);
}

export function useMultiplayer() {
  const context = useContext(MultiplayerContext);
  if (!context) throw new Error('useMultiplayer must be used within MultiplayerProvider');
  return context;
}
