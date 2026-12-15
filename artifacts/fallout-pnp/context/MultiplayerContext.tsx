import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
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
  detectDiscordActivityContext,
  makeDiscordRoomId,
  makeRoomShareUrl,
  parseSessionInvite,
} from '@/data/discordSession';

const MULTIPLAYER_APP_ID = `fallout-pnp-2.0-${process.env.EXPO_PUBLIC_REPL_ID ?? 'local'}`;
const DISCORD_CLIENT_ID = process.env.EXPO_PUBLIC_DISCORD_CLIENT_ID?.trim() ?? '';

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
  assignedCharacter: AssignedCharacterSheet | null;
  requests: PlayerActionRequest[];
  assignments: Record<string, string>;
  lobbyOpen: boolean;
  openLobby: () => void;
  closeLobby: () => void;
  hostSession: (displayName?: string) => Promise<void>;
  joinSession: (roomCode: string, displayName?: string) => Promise<void>;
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
  const [assignedCharacter, setAssignedCharacter] = useState<AssignedCharacterSheet | null>(null);
  const [requests, setRequests] = useState<PlayerActionRequest[]>([]);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [displayName, setDisplayNameState] = useState('Wasteland Player');
  const [lobbyOpen, setLobbyOpen] = useState(false);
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
        cleanupSubscription = () => sdk.unsubscribe(Events.ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE, updateParticipants);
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
    if (!isHostRef.current) {
      const hostOnline = nextPeers.some(peer => peer.roles.includes('admin'));
      setStatus(hostOnline ? 'connected' : 'joining');
    }
  }, []);

  const leaveSession = useCallback(async () => {
    const currentRoom = roomRef.current;
    unsubsRef.current.splice(0).forEach(unsubscribe => unsubscribe());
    roomRef.current = null;
    snapshotStateRef.current = null;
    sheetActionRef.current = null;
    requestActionRef.current = null;
    responseActionRef.current = null;
    profileRef.current = null;
    selfUserIdRef.current = null;
    isHostRef.current = false;
    requestRateRef.current.clear();
    if (currentRoom) await currentRoom.leave().catch(() => {});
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
  ) => {
    if (!available || !roomName.trim()) throw new Error('Peer-to-peer sessions are available in web browsers only.');
    await leaveSession();
    setStatus('joining');
    setError(null);
    const roomDisplayName = preferredName?.trim().slice(0, 36) || displayName.trim() || 'Wasteland Player';
    setDisplayNameState(roomDisplayName);
    try {
      const { joinRoom, roles: rolesPlugin } = await import('trystero');
      const room = joinRoom({
        appId: MULTIPLAYER_APP_ID,
        password,
        use: [rolesPlugin({ selfAsAdmin: asHost })],
        maxUsers: 16,
      }, roomName) as NonNullable<typeof roomRef.current>;
      roomRef.current = room;
      isHostRef.current = asHost;
      await room.ready;
      const self = await room.getSelf();
      selfUserIdRef.current = self.userId;
      const snapshotState = room.makeState<SessionSnapshot | null>('campaign-state', null, {
        roles: 'admin',
        validate: next => next === null || isSessionSnapshot(next),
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
      unsubsRef.current.push(profile.onChange(() => refreshPeerView(room), { replay: true }));
      unsubsRef.current.push(room.onPeerJoin(() => refreshPeerView(room), { replay: true }));
      unsubsRef.current.push(room.onPeerLeave(() => refreshPeerView(room)));
      unsubsRef.current.push(room.onError(roomError => {
        setError(`Peer-to-peer ${roomError.code}: ${roomError.message}`);
      }));

      const profileUpdate: SessionParticipantProfile = initialProfile;
      profile.set(profileUpdate).catch(() => {});
      refreshPeerView(room);
      const code = asHost ? self.roomId : publicCode;
      setRoomCode(code);
      setShareUrl(available && typeof window !== 'undefined' ? makeRoomShareUrl(window.location.href, code) : '');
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

  const hostSession = useCallback(async (name = displayName) => {
    if (!available) throw new Error('Multiplayer is currently available in web browsers only.');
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

  const joinSession = useCallback(async (rawCode: string, name = displayName) => {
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
  }, [connectRoom, discordActivity, displayName]);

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
      if (characterId) next[userId] = characterId;
      else delete next[userId];
      return next;
    });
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

  const openLobby = useCallback(() => setLobbyOpen(true), []);
  const closeLobby = useCallback(() => setLobbyOpen(false), []);
  const value: MultiplayerContextValue = {
    available, status, role, error, roomCode, shareUrl, peers, discordActivity, discordReady, discordChannelId, discordConfigMissing,
    discordParticipants, snapshot, assignedCharacter, requests, assignments, lobbyOpen, openLobby, closeLobby,
    hostSession, joinSession, leaveSession, setDisplayName, setDiscordIdentity, assignCharacter, submitRequest, resolveRequest,
  };

  return <MultiplayerContext.Provider value={value}>{children}</MultiplayerContext.Provider>;
}

export function useMultiplayer() {
  const context = useContext(MultiplayerContext);
  if (!context) throw new Error('useMultiplayer must be used within MultiplayerProvider');
  return context;
}
