import { pipBoyDialog } from '@/data/pipBoyDialogService';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { buildReplica, isReplicaData, type PlayerStatePatch } from '@/data/replicaState';
import { chunkReplicaData, isReplicaTransferChunk, MAX_REPLICA_TRANSFER_BYTES, ReplicaTransferAssembler, replicaJsonUtf8Size } from '@/data/replicaTransfer';
import { jsonUtf8ByteLength, MAX_MULTIPLAYER_PACKET_BYTES } from '@/data/utf8Chunks';
import {
  applyReplicaDelta,
  computeReplicaDelta,
  isReplicaEnvelope,
  type ReplicaDelta,
  type ReplicaEnvelope,
} from '@/data/replicaProtocol';
import { publishReplica, setReplicaEndTurn, setReplicaUploader } from '@/data/replicaBridge';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import { useApp } from '@/context/AppContext';
import type { CampaignBarterSession } from '@/context/types';
import { useVaultRadioStatus } from '@/context/VaultRadioContext';
import { computeBoardFogState } from '@/data/fogOfWar';
import { isVaultRadioBroadcastState, type VaultRadioBroadcastState } from '@/data/vaultRadio';
import {
  buildAssignedCharacterSheet,
  buildSessionSnapshot,
  isLiveCombatState,
  EMPTY_LIVE_COMBAT,
  type LiveCombatState,
  isSessionSnapshot,
  validatePlayerCampaignCopyStatusIntent,
  validatePlayerCharacterAssignmentIntent,
  validatePlayerCombatAction,
  combatFxAttackerBelongsToCharacter,
  validatePlayerAppearanceUpdate,
  validatePlayerIntentResult,
  isHostSender,
  validatePlayerDMMessage,
  validatePlayerDMResponse,
  visibleDMHistory,
  validatePlayerTokenMove,
  type AssignedCharacterSheet,
  type PlayerCombatActionIntent,
  type PlayerCampaignCopyStatus,
  type PlayerCampaignCopyStatusIntent,
  type PlayerCharacterAssignmentIntent,
  type PlayerAppearanceUpdateIntent,
  type PlayerDMMessage,
  type PlayerDMMessageIntent,
  type PlayerDMResponseIntent,
  type PlayerIntentResult,
  type PlayerTokenMoveIntent,
  isValidBarterSession,
  type SessionParticipantProfile,
  type SessionSnapshot,
} from '@/data/multiplayer';
import {
  formatDiceRollLogEntry,
  isPublicDiceRollRequest,
  parseDiceFormula,
  rollDiceFormula,
  type PublicDiceRollRequest,
} from '@/data/diceRoller';
import {
  createRoomCode,
  derivePassphraseRoom,
  detectDiscordActivityContext,
  isSignedPassphraseRoomId,
  isValidPassphrase,
  looksLikeLegacyInvite,
  buildDiscordUrlMappings,
  canUseDiscordActivityCommands,
  clearDiscordActivityPresence,
  makeDiscordRoomId,
  makeRoomShareUrl,
  normalizePassphrase,
  openDiscordActivityInviteDialog,
  parseSessionInvite,
  publishDiscordActivityPresence,
  type DiscordActivityCommands,
  type PassphraseRoom,
} from '@/data/discordSession';
import { selectRelayUrls } from '@/data/multiplayerRelays';
import { makeChunkedState, type ChunkedRoom } from '@/context/chunkedState';
import { WireChunkAssembler, isWireChunk, splitIntoWireChunks, type WireChunk } from '@/data/wireChunks';
import { attachBoardSync, type BoardSyncController } from '@/context/boardSyncTransport';
import {
  buildCharacterArtworkSnapshot, hydrateBoardView, isCharacterArtworkSnapshot, mergeCharacterArtworkSnapshot,
  sameCharacterArtworkSnapshot, type CharacterArtworkSnapshot, type SyncBoardView, type SyncEvent, type SyncObservation,
} from '@/data/multiplayerSync';
import {
  UNRESTRICTED,
  playerControlsRestricted,
  setPlayerPermissionDeniedHandler,
  setPlayerPermissions,
} from '@/data/playerPermissions';
import { getFo3Library } from '@/data/fo3/library';
import { optionalApiDomain } from '@/data/optionalApi';
import { searchRecords, type Fo3Record, type Fo3RecordType } from '@/data/fo3/esm';
import { FO3_RACE_KEYS, listIdleAnimations, resolveFo3Subject } from '@/data/fo3/mapping';
import { makePoisonedEffect } from '@/data/poisonEffects';
import type { Fo3Appearance } from '@/context/types';
import type { Character } from '@/context/types';
import {
  applyPlayerCharacterEdit,
  createDefaultPlayerCharacter,
  validatePlayerCharacterEdit,
  type PlayerCharacterEditIntent,
} from '@/data/playerCharacterEdit';
import { BUILT_IN_TOOLS } from '@/data/tools';
import { ALCOHOL_CONSUMABLES, CHEMS } from '@/data/chems';
import type { Fo3CombatEvent } from '@/components/tactical/fo3AnimationController';
import { receiveFo3CombatEvent, subscribeFo3CombatEvents } from '@/components/tactical/fo3Standee';
import { isCombatFxEvent, normalizeCombatFxEventTimestamps, type CombatFxEvent } from '@/data/combatFx';

/** Rooms this tab has joined, so a reconnect can always release the stale one first (Trystero throws "already joined"). */
const joinedRooms = new Map<string, { leave: () => Promise<void> }>();
type TrysteroJoin = typeof import('trystero').joinRoom;
async function joinRoomReplacing(
  joinRoom: TrysteroJoin,
  config: Parameters<TrysteroJoin>[0],
  roomName: string,
): Promise<ReturnType<TrysteroJoin>> {
  const key = `${config.appId}:${roomName}`;
  const stale = joinedRooms.get(key);
  if (stale) {
    joinedRooms.delete(key);
    try { await stale.leave(); } catch { /* already left */ }
  }
  let room: ReturnType<TrysteroJoin>;
  try {
    room = joinRoom(config, roomName);
  } catch (cause) {
    // A room from an earlier failed attempt can still be registered; wait for it to release, then retry once.
    if (!(cause instanceof Error) || !/already joined/i.test(cause.message)) throw cause;
    await new Promise(resolve => setTimeout(resolve, 600));
    room = joinRoom(config, roomName);
  }
  // Forget the room as soon as anything leaves it, so a released room is never left a second time.
  const originalLeave = room.leave.bind(room);
  room.leave = (async () => {
    if (joinedRooms.get(key) === room as unknown) joinedRooms.delete(key);
    return originalLeave();
  }) as typeof room.leave;
  joinedRooms.set(key, room as unknown as { leave: () => Promise<void> });
  return room;
}

const MULTIPLAYER_APP_ID = `fallout-pnp-2.0-${process.env.EXPO_PUBLIC_REPL_ID ?? 'local'}`;
const DISCORD_CLIENT_ID = process.env.EXPO_PUBLIC_DISCORD_CLIENT_ID?.trim() ?? '';

const LAST_SESSION_KEY = 'fallout-pnp-multiplayer-last-session';
const LOBBY_DISCOVERY_TIMEOUT_MS = 30_000;
const FO3_CATALOG_TYPES: readonly Fo3RecordType[] = ['NPC_', 'CREA', 'RACE', 'HAIR', 'HDPT', 'ARMO', 'WEAP', 'EYES'];
const suppressedCombatFxEchoIdsForTests = new Map<string, number>();

/** Lets the browser regression hold one host echo while the player's retry window is open. */
export function setCombatFxEchoSuppressedForTest(eventId: string, suppressed: boolean) {
  if (suppressed) suppressedCombatFxEchoIdsForTests.set(eventId, 0);
  else suppressedCombatFxEchoIdsForTests.delete(eventId);
}

export function getSuppressedCombatFxEchoRetryCountForTest(eventId: string) {
  return suppressedCombatFxEchoIdsForTests.get(eventId) ?? 0;
}

interface Fo3CatalogSearchRequest {
  id: string;
  characterId: string;
  type: Fo3RecordType;
  query: string;
}
interface Fo3CatalogSearchResponse { id: string; records: Fo3Record[] }
interface Fo3CombatEventMessage { characterId: string; event: Fo3CombatEvent }

function isFo3CombatEventMessage(value: unknown): value is Fo3CombatEventMessage {
  if (!value || typeof value !== 'object') return false;
  const message = value as Partial<Fo3CombatEventMessage>;
  if (typeof message.characterId !== 'string' || message.characterId.length > 128 || !message.event) return false;
  const event = message.event;
  if (event.type === 'move') return ['walk', 'run', 'sneak'].includes(event.gait);
  if (event.type === 'stance') return ['standing', 'crouch', 'prone', 'unconscious', 'dead'].includes(event.stance);
  return ['stop', 'equip', 'ready', 'aim', 'fire', 'melee', 'reload', 'hit', 'stimpak'].includes(event.type);
}

function isFo3CatalogSearchRequest(value: unknown): value is Fo3CatalogSearchRequest {
  if (!value || typeof value !== 'object') return false;
  const request = value as Partial<Fo3CatalogSearchRequest>;
  return typeof request.id === 'string' && request.id.length <= 128
    && typeof request.characterId === 'string' && request.characterId.length <= 128
    && FO3_CATALOG_TYPES.includes(request.type as Fo3RecordType)
    && typeof request.query === 'string' && request.query.length <= 80;
}

function isFo3CatalogSearchResponse(value: unknown): value is Fo3CatalogSearchResponse {
  if (!value || typeof value !== 'object') return false;
  const response = value as Partial<Fo3CatalogSearchResponse>;
  return jsonUtf8ByteLength(value) <= MAX_MULTIPLAYER_PACKET_BYTES
    && typeof response.id === 'string' && response.id.length <= 128
    && Array.isArray(response.records) && response.records.length <= 40
    && response.records.every(record => !!record && typeof record === 'object'
      && FO3_CATALOG_TYPES.includes(record.type)
      && Number.isInteger(record.formId) && record.formId >= 0 && record.formId <= 0xffffffff
      && typeof record.plugin === 'string' && record.plugin.length <= 120
      && typeof record.editorId === 'string' && record.editorId.length <= 240
      && typeof record.name === 'string' && record.name.length <= 240
      && (record.model === undefined || (typeof record.model === 'string' && record.model.length <= 320))
      && (record.model3 === undefined || (typeof record.model3 === 'string' && record.model3.length <= 320))
      && (record.items === undefined || (Array.isArray(record.items) && record.items.length <= 64
        && record.items.every(id => Number.isInteger(id) && id >= 0 && id <= 0xffffffff))));
}

function normalizePlayerFo3Appearance(value: Fo3Appearance | null, race: string): Fo3Appearance | undefined {
  if (value === null) return undefined;
  const next: Fo3Appearance = { ...value };
  if (next.raceKey && !FO3_RACE_KEYS.includes(next.raceKey as typeof FO3_RACE_KEYS[number])) delete next.raceKey;
  // Model paths are always derived locally from the selected form IDs. Never accept paths from a peer.
  delete next.extraModels;
  if (next.modelGender !== 'male' && next.modelGender !== 'female') delete next.modelGender;
  if (next.hairColor !== undefined && next.hairColor > 0xffffff) delete next.hairColor;
  const index = getFo3Library().index;
  const expected: [keyof Fo3Appearance, Fo3RecordType][] = [
    ['presetFormId', 'NPC_'], ['raceFormId', 'RACE'], ['hairFormId', 'HAIR'], ['armorFormId', 'ARMO'],
    ['headgearFormId', 'ARMO'], ['weaponFormId', 'WEAP'],
  ];
  for (const [field, type] of expected) {
    const id = next[field];
    if (typeof id === 'number' && index) {
      const record = index.byFormId.get(id);
      if (!record || (field === 'presetFormId' ? !['NPC_', 'CREA'].includes(record.type) : record.type !== type)) {
        delete next[field];
      }
    }
  }
  if (next.headPartFormIds && index) {
    next.headPartFormIds = next.headPartFormIds.filter(id => index.byFormId.get(id)?.type === 'HDPT');
    if (!next.headPartFormIds.length) delete next.headPartFormIds;
  }
  if (next.idle) {
    const subject = resolveFo3Subject(next.raceKey ?? race);
    if (getFo3Library().status === 'ready' && (!subject || !listIdleAnimations(subject).includes(next.idle))) {
      delete next.idle;
    }
  }
  return next;
}

/** A character's current aim; shared so every player can see the active character's sightline. */
export interface AimLine { attackerId: string; defenderId: string | null }

function isAimLine(value: unknown): value is AimLine {
  if (!value || typeof value !== 'object') return false;
  const aim = value as Partial<AimLine>;
  return typeof aim.attackerId === 'string' && aim.attackerId.length <= 128
    && (aim.defenderId === null || (typeof aim.defenderId === 'string' && aim.defenderId.length <= 128));
}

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
  discordActivityError: string | null;
  discordChannelId: string | null;
  discordConfigMissing: boolean;
  discordParticipants: DiscordSessionParticipant[];
  discordCurrentUserName: string | null;
  snapshot: SessionSnapshot | null;
  /** Live Combat Calculator selections and results from the GM; null before any are shared. */
  liveCombat: LiveCombatState | null;
  /** Latest live calculator state keyed by acting character, so peers do not overwrite each other. */
  liveCombatSessions: LiveCombatState[];
  /** Host only: stream the current calculator state (debounced ~80ms); pass null to clear it. */
  publishLiveCombat: (state: Omit<LiveCombatState, 'seq' | 'sentAt'> | null) => void;
  /** Players: the GM's live board with downloaded images filled in; null until the first full sync. */
  syncedBoard: SyncBoardView | null;
  /** All campaign character art after the GM's content-addressed assets finish downloading. */
  characterArtwork: CharacterArtworkSnapshot;
  /** True once a player device holds the GM's full campaign and can run the real combat screens. */
  replicaReady: boolean;
  replicaStatus: { campaignCopy: boolean; board: boolean; error: string | null };
  playerCampaignCopyStatuses: Record<string, PlayerCampaignCopyStatus>;
  /** Players: images received over peer-to-peer streaming versus images the board references. */
  syncProgress: { have: number; total: number };
  /** Aim lines other people are showing: relayed player aims plus the GM's live calculator target. */
  remoteAims: AimLine[];
  /** Players: share this character's aim with the table (deduplicated). */
  publishAim: (aim: AimLine | null) => void;
  /** Players: animation events (moves, attacks, damage, healing, stance changes) from the GM. */
  subscribeSyncEvents: (listener: (events: SyncEvent[]) => void) => () => void;
  assignedCharacter: AssignedCharacterSheet | null;
  barterSession: CampaignBarterSession | null;
  openMerchantBarter: (shopId: string, characterId: string, pushToPlayer?: boolean) => void;
  openPlayerTrade: (leftCharacterId: string, rightCharacterId: string) => void;
  requestPlayerTrade: (partnerCharacterId: string) => Promise<void>;
  updateBarterSession: (session: CampaignBarterSession) => Promise<void>;
  acceptBarterSession: () => Promise<void>;
  closeBarterSession: () => void;
  dmMessages: PlayerDMMessage[];
  assignments: Record<string, string>;
  selfUserId: string | null;
  displayName: string;
  passphrase: string;
  lastSession: LastSession | null;
  restrictPlayers: boolean;
  autoAcceptPlayerSheetEdits: boolean;
  pendingCharacterEdits: { id: string; characterId: string; characterName: string; fromPeerId: string; playerName: string; summary: string }[];
  /** The same GM switch used by player-permission guards, shared with UI-only GM controls. */
  playerControlsRestricted: boolean;
  setRestrictPlayers: (enabled: boolean) => void;
  setAutoAcceptPlayerSheetEdits: (enabled: boolean) => void;
  resolveCharacterEdit: (editId: string, accepted: boolean) => void;
  submitPlayerCharacterEdit: (edit: Omit<PlayerCharacterEditIntent, 'id'>) => Promise<void>;
  /** Live player (name, Discord avatar, speaking) assigned to a character or NPC, if any. */
  playerForCharacter: (characterId: string | null | undefined) => PlayerNameplate | null;
  voiceUnavailable: boolean;
  lobbyOpen: boolean;
  openLobby: () => void;
  closeLobby: () => void;
  hostSession: (displayName?: string, passphrase?: string) => Promise<void>;
  /** Join the Discord Activity instance's room as a player, with no passphrase. */
  joinDiscordActivity: (displayName?: string) => Promise<void>;
  /** Open Discord's invite dialog without changing the P2P session. */
  openDiscordInvite: () => Promise<void>;
  joinSession: (roomCodeOrPassphrase: string, displayName?: string) => Promise<void>;
  leaveSession: () => Promise<void>;
  setDisplayName: (displayName: string) => void;
  setDiscordIdentity: (discordUserId: string | null) => void;
  assignCharacter: (userId: string, characterId: string | null) => void;
  requestCharacterAssignment: (characterId: string) => Promise<void>;
  pushCampaignCopy: () => Promise<void>;
  sendDMMessage: (message: string) => Promise<void>;
  /** Player-to-host, host-validated tactical token movement. */
  submitTokenMove: (characterId: string, cell: { q: number; r: number }) => Promise<void>;
  /** Player-to-host, host-validated AP-consuming combat declaration. */
  submitCombatAction: (action: Omit<PlayerCombatActionIntent, 'id'>) => Promise<void>;
  /** Players request a public roll; the GM rolls it and publishes it through the shared combat log. */
  submitPublicDiceRoll: (formula: string) => Promise<string>;
  uploadAppearanceImage: (characterId: string, data: string) => Promise<string>;
  uploadAppearanceAsset: (characterId: string, data: string) => Promise<string>;
  submitAppearanceUpdate: (update: Omit<PlayerAppearanceUpdateIntent, 'id'>) => Promise<void>;
  searchFo3Catalog: (characterId: string, type: Fo3RecordType, query: string) => Promise<Fo3Record[]>;
  intentResult: PlayerIntentResult | null;
  combatVisualizerRequested: boolean;
  combatFxEvents: readonly CombatFxEvent[];
  emitCombatFxEvent: (event: CombatFxEvent) => void;
  requestCombatVisualizer: () => void;
  consumeCombatVisualizerRequest: () => void;
  respondToDMMessage: (messageId: string, status: 'confirmed' | 'denied', comment: string) => void;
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
  const [characterArtwork, setCharacterArtwork] = useState<CharacterArtworkSnapshot>([]);
  const boardSyncRef = useRef<BoardSyncController | null>(null);
  const lastFogBoardSyncRef = useRef<{ signature: string; at: number } | null>(null);
  const radioSyncStateRef = useRef<import('@/context/chunkedState').ChunkedState<VaultRadioBroadcastState | null> | null>(null);
  const characterArtworkStateRef = useRef<import('@/context/chunkedState').ChunkedState<CharacterArtworkSnapshot> | null>(null);
  const lastCharacterArtworkRef = useRef<CharacterArtworkSnapshot>([]);
  const syncListenersRef = useRef(new Set<(events: SyncEvent[]) => void>());
  const [assignedCharacter, setAssignedCharacter] = useState<AssignedCharacterSheet | null>(null);
  const [barterSession, setBarterSessionState] = useState<CampaignBarterSession | null>(null);
  const [intentResult, setIntentResult] = useState<PlayerIntentResult | null>(null);
  const [combatVisualizerRequested, setCombatVisualizerRequested] = useState(false);
  const [requests, setRequests] = useState<PlayerDMMessage[]>([]);
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [displayName, setDisplayNameState] = useState('Wasteland Player');
  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [selfUserId, setSelfUserId] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [restrictPlayers, setRestrictPlayersState] = useState(false);
  const [autoAcceptPlayerSheetEdits, setAutoAcceptPlayerSheetEditsState] = useState(true);
  const [pendingCharacterEdits, setPendingCharacterEdits] = useState<{
    id: string; characterId: string; characterName: string; fromPeerId: string; playerName: string; summary: string;
    intent: PlayerCharacterEditIntent;
  }[]>([]);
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
  const [discordPresenceError, setDiscordPresenceError] = useState<string | null>(null);
  const [discordInviteError, setDiscordInviteError] = useState<string | null>(null);
  const [discordChannelId, setDiscordChannelId] = useState<string | null>(null);
  const [selectedDiscordUserId, setSelectedDiscordUserId] = useState<string | null>(null);
  const [discordConfigMissing, setDiscordConfigMissing] = useState(false);
  const [discordParticipants, setDiscordParticipants] = useState<DiscordSessionParticipant[]>([]);
  const [discordCurrentUserName, setDiscordCurrentUserName] = useState<string | null>(null);
  const activityInstanceIdRef = useRef<string | null>(null);
  const discordCommandsRef = useRef<DiscordActivityCommands | null>(null);
  const discordPresenceSequenceRef = useRef(0);
  const discordPresenceQueueRef = useRef<Promise<void>>(Promise.resolve());
  const roomRef = useRef<import('trystero').Room | null>(null);
  const reconnectRoomRef = useRef<{
    roomName: string;
    password: string;
    publicCode: string;
    preferredName?: string;
    passphraseSession?: { passphrase: string; derived: PassphraseRoom };
  } | null>(null);
  const networkInterruptedRef = useRef(false);
  const autoReconnectInProgressRef = useRef(false);
  const [replicaData, setReplicaData] = useState<Record<string, unknown> | null>(null);
  const replicaDataRef = useRef<Record<string, unknown> | null>(null);
  const replicaEnvelopeRef = useRef<ReplicaEnvelope | null>(null);
  const replicaRetrySuspendedRef = useRef(false);
  const hostReplicaBaselineRef = useRef<Record<string, unknown> | null>(null);
  const hostReplicaRevisionRef = useRef(0);
  const replicaDeltaActionRef = useRef<import('trystero').MessageAction<ReplicaDelta> | null>(null);
  const autoReplicaPushAtRef = useRef(new Map<string, number>());
  const autoReplicaPushCountRef = useRef(new Map<string, number>());
  const replicaAckRevisionRef = useRef(new Map<string, number>());
  const pendingReplicaAckRef = useRef(new Map<string, { revision: number; timer: ReturnType<typeof setTimeout> }>());
  const [replicaTransferError, setReplicaTransferError] = useState<string | null>(null);
  const [replicaNonce, setReplicaNonce] = useState(0);
  const [playerCampaignCopyStatuses, setPlayerCampaignCopyStatuses] = useState<Record<string, PlayerCampaignCopyStatus>>({});
  const aimActionRef = useRef<import('trystero').MessageAction<AimLine> | null>(null);
  const aimLastRef = useRef(new Map<string, string>());
  const [relayedAims, setRelayedAims] = useState<Record<string, AimLine>>({});
  const liveCombatActionRef = useRef<import('trystero').MessageAction<LiveCombatState> | null>(null);
  const combatFxActionRef = useRef<import('trystero').MessageAction<CombatFxEvent> | null>(null);
  const seenCombatFxIdsRef = useRef(new Set<string>());
  const pendingCombatFxRetriesRef = useRef(new Map<string, { timer: ReturnType<typeof setTimeout> | null }>());
  const combatFxRateRef = useRef(new Map<string, number[]>());
  const [combatFxEvents, setCombatFxEvents] = useState<CombatFxEvent[]>([]);
  const endTurnActionRef = useRef<import('trystero').MessageAction<{ id: string }> | null>(null);
  const playerPatchActionRef = useRef<import('trystero').MessageAction<PlayerStatePatch> | null>(null);
  const playerPatchChunkActionRef = useRef<import('trystero').MessageAction<WireChunk> | null>(null);
  const playerPatchTransferSequenceRef = useRef(0);
  const playerCharacterEditChunkActionRef = useRef<import('trystero').MessageAction<WireChunk> | null>(null);
  const playerCharacterEditTransferSequenceRef = useRef(0);
  const sheetChunkActionRef = useRef<import('trystero').MessageAction<WireChunk> | null>(null);
  const sheetTransferSequenceRef = useRef(0);
  const snapshotStateRef = useRef<import('@/context/chunkedState').ChunkedState<SessionSnapshot | null> | null>(null);
  const sheetActionRef = useRef<import('trystero').MessageAction<{ character: AssignedCharacterSheet | null }> | null>(null);
  const requestActionRef = useRef<import('trystero').MessageAction<PlayerDMMessageIntent> | null>(null);
  const publicDiceRollActionRef = useRef<import('trystero').MessageAction<PublicDiceRollRequest> | null>(null);
  const playerMoveActionRef = useRef<import('trystero').MessageAction<PlayerTokenMoveIntent> | null>(null);
  const playerCombatActionRef = useRef<import('trystero').MessageAction<PlayerCombatActionIntent> | null>(null);
  const barterSessionActionRef = useRef<import('trystero').MessageAction<CampaignBarterSession | null> | null>(null);
  const barterSessionRef = useRef<CampaignBarterSession | null>(barterSession);
  const barterBroadcastRef = useRef(true);
  barterSessionRef.current = barterSession;
  const playerAssignmentActionRef = useRef<import('trystero').MessageAction<PlayerCharacterAssignmentIntent> | null>(null);
  const replicaPushActionRef = useRef<import('trystero').MessageAction<{ refresh: true }> | null>(null);
  const replicaStatusActionRef = useRef<import('trystero').MessageAction<PlayerCampaignCopyStatusIntent> | null>(null);
  const playerAppearanceActionRef = useRef<import('trystero').MessageAction<PlayerAppearanceUpdateIntent> | null>(null);
  const playerCharacterEditActionRef = useRef<import('trystero').MessageAction<PlayerCharacterEditIntent> | null>(null);
  const pendingCombatActionResultsRef = useRef(new Map<string, {
    resolve: () => void;
    reject: (error: Error) => void;
    timeout: ReturnType<typeof setTimeout>;
  }>());
  const pendingPublicDiceRollsRef = useRef(new Map<string, {
    resolve: (message: string) => void;
    reject: (error: Error) => void;
    timeout: ReturnType<typeof setTimeout>;
  }>());
  const pendingCharacterEditsRef = useRef(new Map<string, { intent: PlayerCharacterEditIntent; peerId: string }>());
  const autoAcceptPlayerSheetEditsRef = useRef(true);
  const resolvePendingCharacterEditRef = useRef<((intent: PlayerCharacterEditIntent, peerId: string) => PlayerIntentResult) | null>(null);
  const intentResultActionRef = useRef<import('trystero').MessageAction<PlayerIntentResult> | null>(null);
  const fo3CatalogSearchActionRef = useRef<import('trystero').MessageAction<Fo3CatalogSearchRequest> | null>(null);
  const fo3CombatActionRef = useRef<import('trystero').MessageAction<Fo3CombatEventMessage> | null>(null);
  const responseActionRef = useRef<import('trystero').MessageAction<PlayerDMResponseIntent> | null>(null);
  const profileRef = useRef<import('trystero').UserState<SessionParticipantProfile> | null>(null);
  const voiceRef = useRef<import('trystero').UserState<{ speaking: boolean }> | null>(null);
  const assignmentsStateRef = useRef<import('trystero').SharedState<Record<string, string>> | null>(null);
  const liveCombatStateRef = useRef<import('@/context/chunkedState').ChunkedState<Record<string, LiveCombatState> | null> | null>(null);
  const liveCombatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveCombatSeqRef = useRef(0);
  const liveCombatLastRef = useRef('');
  const liveCombatRateRef = useRef(new Map<string, number[]>());
  const liveCombatSessionsRef = useRef<Record<string, LiveCombatState>>({});
  const [liveCombatSessions, setLiveCombatSessions] = useState<Record<string, LiveCombatState>>({});
  const hostLiveCombatActorRef = useRef<string | null>(null);
  const [liveCombat, setLiveCombat] = useState<LiveCombatState | null>(null);
  const settingsStateRef = useRef<import('trystero').SharedState<{ restrictPlayers: boolean; autoAcceptPlayerSheetEdits: boolean }> | null>(null);
  const lobbyRef = useRef<import('trystero').Room | null>(null);
  const selfUserIdRef = useRef<string | null>(null);
  const isHostRef = useRef(false);
  const unsubsRef = useRef<(() => void)[]>([]);
  const requestRateRef = useRef(new Map<string, number[]>());
  const publicDiceRollRateRef = useRef(new Map<string, number[]>());
  const seenPublicDiceRollIdsRef = useRef(new Set<string>());
  const seenDMMessageIdsRef = useRef(new Set<string>());
  const intentRateRef = useRef(new Map<string, number[]>());
  const appearanceRateRef = useRef(new Map<string, number[]>());
  const fo3SearchRateRef = useRef(new Map<string, number[]>());
  const handledIntentIdsRef = useRef(new Set<string>());
  const uploadedPlayerAssetsRef = useRef(new Map<string, string>());
  const fo3SearchRequestsRef = useRef(new Map<string, {
    resolve: (records: Fo3Record[]) => void;
    reject: (error: Error) => void;
    timeout: ReturnType<typeof setTimeout>;
  }>());
  const latestAppRef = useRef(app);
  latestAppRef.current = app;
  const assignmentsRef = useRef(assignments);
  assignmentsRef.current = assignments;
  const restrictPlayersRef = useRef(restrictPlayers);
  restrictPlayersRef.current = restrictPlayers;
  const publishBarterSession = useCallback((next: CampaignBarterSession | null, broadcast = true) => {
    const previous = barterSessionRef.current;
    barterSessionRef.current = next;
    barterBroadcastRef.current = broadcast;
    setBarterSessionState(next);
    if (!isHostRef.current || !broadcast) return;
    const room = roomRef.current;
    const action = barterSessionActionRef.current;
    if (!room || !action) return;
    const participantIds = new Set([
      ...(next ? [next.leftCharacterId, ...(next.rightCharacterId ? [next.rightCharacterId] : [])] : []),
      ...(previous ? [previous.leftCharacterId, ...(previous.rightCharacterId ? [previous.rightCharacterId] : [])] : []),
    ]);
    for (const [peerId, peer] of Object.entries(room.getPeers())) {
      if (peer.roles.includes('admin') || !peer.userId || !participantIds.has(assignmentsRef.current[peer.userId])) continue;
      action.send(next, { target: peerId }).catch(() => {});
    }
  }, []);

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
        const { DiscordSDK, Events, patchUrlMappings } = await import('@discord/embedded-app-sdk');
        const sdk = new DiscordSDK(DISCORD_CLIENT_ID);
        await sdk.ready();
        if (disposed) return;
        discordCommandsRef.current = sdk.commands;
        // Discord blocks every unmapped external host. Rewrite relay and API traffic through the
        // Activity proxy; each mapping must also be registered in the Developer Portal.
        try {
          const { defaultRelayUrls } = await import('trystero');
          patchUrlMappings(
            buildDiscordUrlMappings(selectRelayUrls(defaultRelayUrls), process.env.EXPO_PUBLIC_DOMAIN),
            { patchFetch: true, patchWebSocket: true, patchXhr: true, patchSrcAttributes: false },
          );
        } catch (cause) {
          if (!disposed) setError(cause instanceof Error ? `Discord URL mapping failed: ${cause.message}` : 'Discord URL mapping failed.');
        }
        // Speaking events require an authenticated session with the voice-read scope.
        let authenticated = false;
        try {
          const apiDomain = optionalApiDomain();
          if (!apiDomain) throw new Error('no API domain configured');
          const { code } = await sdk.commands.authorize({
            client_id: DISCORD_CLIENT_ID,
            response_type: 'code',
            state: '',
            prompt: 'none',
            scope: ['identify', 'rpc.voice.read'],
          });
          const response = await fetch(`https://${apiDomain}/api/discord/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code }),
          });
          if (!response.ok) throw new Error(`token exchange returned ${response.status}`);
          const { access_token: accessToken } = await response.json() as { access_token?: string };
          if (!accessToken) throw new Error('token exchange returned no token');
          await sdk.commands.authenticate({ access_token: accessToken });
          authenticated = true;
        } catch {
          // Multiplayer still works without voice; speaking indicators stay off.
        }
        if (disposed) return;
        setDiscordReady(true);
        setDiscordChannelId(sdk.channelId);
        const updateCurrentUser = (user: { username?: string; global_name?: string | null }) => {
          if (disposed) return;
          const name = user.global_name?.trim() || user.username?.trim();
          if (name) setDiscordCurrentUserName(name.slice(0, 36));
        };
        sdk.subscribe(Events.CURRENT_USER_UPDATE, updateCurrentUser);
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
          () => { void sdk.unsubscribe(Events.CURRENT_USER_UPDATE, updateCurrentUser); },
          () => sdk.unsubscribe(Events.ACTIVITY_INSTANCE_PARTICIPANTS_UPDATE, updateParticipants),
        ];
        // Speaking events need the voice-read scope; without it Discord rejects the
        // subscription and speaking indicators simply stay off.
        if (sdk.channelId && authenticated) {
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
        if (!disposed) {
          const message = cause instanceof Error ? cause.message : 'Discord Activity could not initialize.';
          setError(`Discord Activity: ${message}`);
          setDiscordPresenceError(`Discord Activity could not initialize: ${message}`);
        }
      }
    };
    void connectDiscord();
    return () => {
      disposed = true;
      cleanupSubscription?.();
      const commands = discordCommandsRef.current;
      discordCommandsRef.current = null;
      setDiscordReady(false);
      if (commands) {
        const clearPresence = discordPresenceQueueRef.current
          .catch(() => undefined)
          .then(() => clearDiscordActivityPresence(commands))
          .catch(() => undefined);
        discordPresenceQueueRef.current = clearPresence.then(() => undefined, () => undefined);
      }
    };
  }, []);

  useEffect(() => {
    const commands = discordCommandsRef.current;
    if (!canUseDiscordActivityCommands(discordActivity, discordReady, !!commands) || !commands) return undefined;
    const sequence = ++discordPresenceSequenceRef.current;
    const queuedUpdate = discordPresenceQueueRef.current.catch(() => undefined).then(async () => {
      if (sequence !== discordPresenceSequenceRef.current || discordCommandsRef.current !== commands) return;
      await publishDiscordActivityPresence(commands, app.campaignName, app.currentRound);
    });
    discordPresenceQueueRef.current = queuedUpdate.then(() => undefined, () => undefined);
    void queuedUpdate.then(() => {
      if (sequence === discordPresenceSequenceRef.current) setDiscordPresenceError(null);
    }).catch(cause => {
      if (sequence !== discordPresenceSequenceRef.current) return;
      const detail = cause instanceof Error ? cause.message : 'Discord rejected the presence update.';
      setDiscordPresenceError(`Discord presence could not update: ${detail}`);
    });
    return () => {
      if (sequence === discordPresenceSequenceRef.current) discordPresenceSequenceRef.current += 1;
    };
  }, [app.campaignName, app.currentRound, discordActivity, discordReady]);

  const openDiscordInvite = useCallback(async () => {
    try {
      await openDiscordActivityInviteDialog(
        discordCommandsRef.current,
        canUseDiscordActivityCommands(discordActivity, discordReady, !!discordCommandsRef.current),
      );
      setDiscordInviteError(null);
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : 'Discord could not open the invite dialog.';
      const message = `Discord invite could not open: ${detail}`;
      setDiscordInviteError(message);
      throw new Error(message);
    }
  }, [discordActivity, discordReady]);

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
    if (isHostRef.current) {
      const connectedPlayerIds = nextPeers
        .filter(peer => !peer.roles.includes('admin'))
        .map(peer => peer.userId)
        .filter((userId): userId is string => !!userId);
      setPlayerCampaignCopyStatuses(current => {
        const next = Object.fromEntries(connectedPlayerIds.map(userId => [userId, current[userId] ?? 'waiting']));
        const unchanged = Object.keys(current).length === Object.keys(next).length
          && Object.entries(next).every(([userId, copyStatus]) => current[userId] === copyStatus);
        return unchanged ? current : next;
      });
    }
    const voices = voiceRef.current?.getAll() ?? {};
    setPeerSpeaking(Object.fromEntries(Object.entries(voices).map(([userId, voice]) => [userId, voice?.speaking === true])));
    if (!isHostRef.current) {
      const hostOnline = nextPeers.some(peer => peer.roles.includes('admin'));
      setStatus(hostOnline ? 'connected' : 'joining');
    }
  }, []);

  const leaveSession = useCallback(async ({
    preserveReconnect = false,
    preserveCombatFx = false,
  }: { preserveReconnect?: boolean; preserveCombatFx?: boolean } = {}) => {
    radio.setRemoteBroadcastState(null);
    setCharacterArtwork([]);
    characterArtworkStateRef.current = null;
    lastCharacterArtworkRef.current = [];
    if (!preserveReconnect) {
      reconnectRoomRef.current = null;
      networkInterruptedRef.current = false;
    }
    const currentRoom = roomRef.current;
    const currentLobby = lobbyRef.current;
    unsubsRef.current.splice(0).forEach(unsubscribe => unsubscribe());
    roomRef.current = null;
    lobbyRef.current = null;
    voiceRef.current = null;
    assignmentsStateRef.current = null;
    settingsStateRef.current = null;
    liveCombatStateRef.current = null;
    liveCombatActionRef.current = null;
    combatFxActionRef.current = null;
    if (!preserveCombatFx) seenCombatFxIdsRef.current.clear();
    pendingCombatFxRetriesRef.current.forEach(pending => {
      if (pending.timer) clearTimeout(pending.timer);
    });
    pendingCombatFxRetriesRef.current.clear();
    combatFxRateRef.current.clear();
    if (!preserveCombatFx) setCombatFxEvents([]);
    if (liveCombatTimerRef.current) clearTimeout(liveCombatTimerRef.current);
    liveCombatTimerRef.current = null;
    liveCombatLastRef.current = '';
    liveCombatRateRef.current.clear();
    liveCombatSessionsRef.current = {};
    setLiveCombatSessions({});
    hostLiveCombatActorRef.current = null;
    setLiveCombat(null);
    snapshotStateRef.current = null;
    radioSyncStateRef.current = null;
    playerPatchActionRef.current = null;
    playerPatchChunkActionRef.current = null;
    playerCharacterEditChunkActionRef.current = null;
    sheetChunkActionRef.current = null;
    aimActionRef.current = null;
    aimLastRef.current.clear();
    setRelayedAims({});
    setReplicaData(null);
    replicaDataRef.current = null;
    replicaEnvelopeRef.current = null;
    replicaRetrySuspendedRef.current = false;
    hostReplicaBaselineRef.current = null;
    hostReplicaRevisionRef.current = 0;
    replicaDeltaActionRef.current = null;
    autoReplicaPushAtRef.current.clear();
    autoReplicaPushCountRef.current.clear();
    replicaAckRevisionRef.current.clear();
    pendingReplicaAckRef.current.forEach(pending => clearTimeout(pending.timer));
    pendingReplicaAckRef.current.clear();
    setReplicaTransferError(null);
    sheetActionRef.current = null;
    requestActionRef.current = null;
    publicDiceRollActionRef.current = null;
    playerMoveActionRef.current = null;
    playerCombatActionRef.current = null;
    barterSessionActionRef.current = null;
    barterSessionRef.current = null;
    barterBroadcastRef.current = true;
    setBarterSessionState(null);
    playerAssignmentActionRef.current = null;
    replicaPushActionRef.current = null;
    replicaStatusActionRef.current = null;
    for (const [id, pending] of pendingCombatActionResultsRef.current) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('The multiplayer session closed before the GM confirmed the action.'));
      pendingCombatActionResultsRef.current.delete(id);
    }
    for (const [id, pending] of pendingPublicDiceRollsRef.current) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('The multiplayer session closed before the GM recorded that roll.'));
      pendingPublicDiceRollsRef.current.delete(id);
    }
    playerAppearanceActionRef.current = null;
    playerCharacterEditActionRef.current = null;
    resolvePendingCharacterEditRef.current = null;
    intentResultActionRef.current = null;
    fo3CatalogSearchActionRef.current = null;
    fo3CombatActionRef.current = null;
    responseActionRef.current = null;
    profileRef.current = null;
    selfUserIdRef.current = null;
    isHostRef.current = false;
    boardSyncRef.current = null;
    setSyncedView(null);
    requestRateRef.current.clear();
    publicDiceRollRateRef.current.clear();
    seenPublicDiceRollIdsRef.current.clear();
    seenDMMessageIdsRef.current.clear();
    intentRateRef.current.clear();
    appearanceRateRef.current.clear();
    fo3SearchRateRef.current.clear();
    handledIntentIdsRef.current.clear();
    uploadedPlayerAssetsRef.current.clear();
    fo3SearchRequestsRef.current.forEach(request => {
      clearTimeout(request.timeout);
      request.reject(new Error('The multiplayer session ended before the search completed.'));
    });
    fo3SearchRequestsRef.current.clear();
    if (currentLobby) await currentLobby.leave().catch(() => {});
    if (currentRoom) await currentRoom.leave().catch(() => {});
    setSelfUserId(null);
    setPassphrase('');
    setRestrictPlayersState(false);
    setAutoAcceptPlayerSheetEditsState(true);
    autoAcceptPlayerSheetEditsRef.current = true;
    pendingCharacterEditsRef.current.clear();
    setPendingCharacterEdits([]);
    setPeerSpeaking({});
    setStatus('offline');
    setRole(null);
    setRoomCode('');
    setShareUrl('');
    setPeers([]);
    setSnapshot(null);
    setAssignedCharacter(null);
    setIntentResult(null);
    setCombatVisualizerRequested(false);
    if (!preserveCombatFx) {
      setCombatFxEvents([]);
      seenCombatFxIdsRef.current.clear();
    }
    combatFxRateRef.current.clear();
    setRequests([]);
    setAssignments({});
    setPlayerCampaignCopyStatuses({});
    setError(null);
  }, [radio.setRemoteBroadcastState]);

  const connectRoom = useCallback(async (
    roomName: string,
    password: string,
    asHost: boolean,
    publicCode: string,
    preferredName?: string,
    passphraseSession?: { passphrase: string; derived: PassphraseRoom },
  ) => {
    if (!available || !roomName.trim()) throw new Error('Peer-to-peer sessions are available in web browsers only.');
    const recoveringTransport = autoReconnectInProgressRef.current;
    await leaveSession({
      preserveReconnect: recoveringTransport,
      preserveCombatFx: recoveringTransport,
    });
    reconnectRoomRef.current = asHost ? null : {
      roomName,
      password,
      publicCode,
      ...(preferredName ? { preferredName } : {}),
      ...(passphraseSession ? { passphraseSession } : {}),
    };
    setStatus('joining');
    setError(null);
    const roomDisplayName = preferredName?.trim().slice(0, 36) || displayName.trim() || 'Wasteland Player';
    setDisplayNameState(roomDisplayName);
    try {
      const { joinRoom, roles: rolesPlugin, defaultRelayUrls } = await import('trystero');
      const room = await joinRoomReplacing(joinRoom, {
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
      // Chunked (<=12 KB) transport: a plain Trystero state is capped at 16,384 bytes.
      const snapshotState = makeChunkedState<SessionSnapshot | null>(
        room as unknown as ChunkedRoom, 'campaign-state', null,
        { isHost: asHost, validate: next => next === null || isSessionSnapshot(next) },
      );
      unsubsRef.current.push(() => snapshotState.dispose());
      const radioSyncState = makeChunkedState<VaultRadioBroadcastState | null>(
        room as unknown as ChunkedRoom, 'vault-radio-state', null,
        { isHost: asHost, validate: next => next === null || isVaultRadioBroadcastState(next) },
      );
      radioSyncStateRef.current = radioSyncState;
      unsubsRef.current.push(() => radioSyncState.dispose());
    const artworkSyncState = makeChunkedState<CharacterArtworkSnapshot>(
      room as unknown as ChunkedRoom, 'character-artwork-state', [],
      { isHost: asHost, validate: isCharacterArtworkSnapshot },
    );
    characterArtworkStateRef.current = artworkSyncState;
    unsubsRef.current.push(() => artworkSyncState.dispose());
    if (!asHost) {
      unsubsRef.current.push(artworkSyncState.onChange((next, ctx) => {
        if (ctx.roles.includes('admin')) setCharacterArtwork(next);
      }, { replay: true }));
    }
      if (!asHost) {
        unsubsRef.current.push(radioSyncState.onChange((next, ctx) => {
          if (ctx.roles.includes('admin')) radio.setRemoteBroadcastState(next);
        }, { replay: true }));
      }
      const assignmentsState = room.makeState<Record<string, string>>('assignments', {}, {
        roles: 'admin',
        validate: next => !!next && typeof next === 'object' && !Array.isArray(next)
          && jsonUtf8ByteLength(next) <= MAX_MULTIPLAYER_PACKET_BYTES
          && Object.keys(next).length <= 64
          && Object.entries(next).every(([userId, characterId]) => userId.length <= 40
            && typeof characterId === 'string' && characterId.length <= 128),
      });
      const settingsState = room.makeState<{ restrictPlayers: boolean; autoAcceptPlayerSheetEdits: boolean }>(
        'settings', { restrictPlayers: false, autoAcceptPlayerSheetEdits: true }, {
        roles: 'admin',
        validate: next => !!next && jsonUtf8ByteLength(next) <= MAX_MULTIPLAYER_PACKET_BYTES
          && typeof next.restrictPlayers === 'boolean'
          && typeof next.autoAcceptPlayerSheetEdits === 'boolean' && Object.keys(next).length === 2,
      });
      const liveCombatState = makeChunkedState<Record<string, LiveCombatState> | null>(
        room as unknown as ChunkedRoom,
        'combat-live',
        null,
        {
          isHost: asHost,
          validate: next => next === null || (!!next && typeof next === 'object' && !Array.isArray(next)
            && Object.entries(next).length <= 16
            && Object.entries(next).every(([actorId, state]) => actorId === state.attackerId && isLiveCombatState(state))),
        },
      );
      unsubsRef.current.push(() => liveCombatState.dispose());
      const makeBoundedAction = <T,>(name: string, options?: { roles: 'admin' | 'player' }) => {
        const createAction = room.makeAction.bind(room) as unknown as <TMessage>(
          actionName: string,
          actionOptions?: { roles: 'admin' | 'player' },
        ) => import('trystero').MessageAction<TMessage>;
        const action = createAction<T>(name, options);
        const send = action.send.bind(action);
        return {
          ...action,
          send: (data: T, sendOptions?: Parameters<typeof action.send>[1]) => {
            if (jsonUtf8ByteLength(data) > MAX_MULTIPLAYER_PACKET_BYTES) {
              return Promise.reject(new Error('This multiplayer message exceeds the 12 KB packet limit.'));
            }
            return send(data, sendOptions);
          },
        };
      };
      const replicaRequestAction = makeBoundedAction<{ request: true }>('replica-request');
      const replicaPushAction = makeBoundedAction<{ refresh: true }>('replica-push', { roles: 'admin' });
      const replicaStatusAction = makeBoundedAction<PlayerCampaignCopyStatusIntent>('replica-status');
      const replicaDeltaAction = makeBoundedAction<ReplicaDelta>('replica-delta', { roles: 'admin' });
      const replicaChunkAction = makeBoundedAction<import('@/data/replicaTransfer').ReplicaTransferChunk>('replica-transfer', { roles: 'admin' });
      const replicaDeltaChunkAction = makeBoundedAction<import('@/data/replicaTransfer').ReplicaTransferChunk>('replica-delta-transfer', { roles: 'admin' });
      const replicaTransferErrorAction = makeBoundedAction<{ message: string }>('replica-transfer-error', { roles: 'admin' });
      const playerPatchAction = makeBoundedAction<PlayerStatePatch>('player-state-patch');
      const playerPatchChunkAction = makeBoundedAction<WireChunk>('player-state-patch-chunk');
      const playerCharacterEditChunkAction = makeBoundedAction<WireChunk>('player-character-edit-chunk');
      const endTurnAction = makeBoundedAction<{ id: string }>('player-end-turn');
      endTurnActionRef.current = endTurnAction;
      const aimAction = makeBoundedAction<AimLine>('aim-line');
      aimActionRef.current = aimAction;
      unsubsRef.current.push(aimAction.onMessage((aim, ctx) => {
        if (!isAimLine(aim)) return;
        if (!isHostRef.current) {
          if (ctx.roles.includes('admin')) {
            aimLastRef.current.set(aim.attackerId, JSON.stringify(aim));
            setRelayedAims(current => ({ ...current, [aim.attackerId]: aim }));
          }
          return;
        }
        if (ctx.roles.includes('admin')) return;
        const peer = room.getPeers()[ctx.peerId];
        const selfId = peer?.userId ? assignmentsRef.current[peer.userId] : undefined;
        if (!selfId || aim.attackerId !== selfId) return;
        aimLastRef.current.set(aim.attackerId, JSON.stringify(aim));
        setRelayedAims(current => ({ ...current, [aim.attackerId]: aim }));
        for (const [otherId, other] of Object.entries(room.getPeers())) {
          if (otherId === ctx.peerId || other.roles.includes('admin')) continue;
          aimAction.send(aim, { target: otherId }).catch(() => {});
        }
      }));
      const liveCombatAction = makeBoundedAction<LiveCombatState>('player-live-combat');
      const combatFxAction = makeBoundedAction<CombatFxEvent>('combat-fx-event');
      const voice = room.makeUserState<{ speaking: boolean }>('voice', { speaking: false }, {
        validate: next => !!next && jsonUtf8ByteLength(next) <= MAX_MULTIPLAYER_PACKET_BYTES
          && typeof next.speaking === 'boolean' && Object.keys(next).length === 1,
      });
      const sheetAction = makeBoundedAction<{ character: AssignedCharacterSheet | null }>('assigned-sheet', { roles: 'admin' });
      const sheetChunkAction = makeBoundedAction<WireChunk>('assigned-sheet-chunk', { roles: 'admin' });
      const requestAction = makeBoundedAction<PlayerDMMessageIntent>('player-dm-message');
      const publicDiceRollAction = makeBoundedAction<PublicDiceRollRequest>('public-dice-roll');
      const responseAction = makeBoundedAction<PlayerDMResponseIntent>('player-dm-response', { roles: 'admin' });
      const playerMoveAction = makeBoundedAction<PlayerTokenMoveIntent>('player-token-move');
      const playerCombatAction = makeBoundedAction<PlayerCombatActionIntent>('player-combat-action');
      const barterSessionAction = makeBoundedAction<CampaignBarterSession | null>('campaign-barter-session', { roles: 'admin' });
      const playerAssignmentAction = makeBoundedAction<PlayerCharacterAssignmentIntent>('player-character-assignment');
      const playerAppearanceAction = makeBoundedAction<PlayerAppearanceUpdateIntent>('player-appearance-update');
      const playerCharacterEditAction = makeBoundedAction<PlayerCharacterEditIntent>('player-update-assigned-character');
      const intentResultAction = makeBoundedAction<PlayerIntentResult>('player-intent-result', { roles: 'admin' });
      const fo3CatalogSearchAction = makeBoundedAction<Fo3CatalogSearchRequest>('fo3-catalog-search');
      const fo3CatalogResultAction = makeBoundedAction<Fo3CatalogSearchResponse>('fo3-catalog-results', { roles: 'admin' });
      const fo3CombatAction = makeBoundedAction<Fo3CombatEventMessage>('fo3-combat-event', { roles: 'admin' });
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
          && jsonUtf8ByteLength(next) <= MAX_MULTIPLAYER_PACKET_BYTES
          && Object.keys(next).every(key => ['displayName', 'discordUserId', 'avatarUrl'].includes(key))
          && (next.discordUserId === undefined || /^\d{1,24}$/.test(next.discordUserId))
          && (next.avatarUrl === undefined || /^https:\/\/cdn\.discordapp\.com\/avatars\/\d{1,24}\/[A-Za-z0-9_]+\.png\?size=64$/.test(next.avatarUrl)),
      });
      snapshotStateRef.current = snapshotState;
      replicaDeltaActionRef.current = replicaDeltaAction;
      playerPatchActionRef.current = playerPatchAction;
      playerPatchChunkActionRef.current = playerPatchChunkAction;
      playerCharacterEditChunkActionRef.current = playerCharacterEditChunkAction;
      sheetActionRef.current = sheetAction;
      sheetChunkActionRef.current = sheetChunkAction;
      requestActionRef.current = requestAction;
      publicDiceRollActionRef.current = publicDiceRollAction;
      responseActionRef.current = responseAction;
      playerMoveActionRef.current = playerMoveAction;
      playerCombatActionRef.current = playerCombatAction;
      barterSessionActionRef.current = barterSessionAction;
      playerAssignmentActionRef.current = playerAssignmentAction;
      replicaPushActionRef.current = replicaPushAction;
      replicaStatusActionRef.current = replicaStatusAction;
      playerAppearanceActionRef.current = playerAppearanceAction;
      playerCharacterEditActionRef.current = playerCharacterEditAction;
      intentResultActionRef.current = intentResultAction;
      fo3CatalogSearchActionRef.current = fo3CatalogSearchAction;
      fo3CombatActionRef.current = fo3CombatAction;
      profileRef.current = profile;
      voiceRef.current = voice;
      assignmentsStateRef.current = assignmentsState;
      settingsStateRef.current = settingsState;
      liveCombatStateRef.current = liveCombatState;
      liveCombatActionRef.current = liveCombatAction;
      unsubsRef.current.push(liveCombatState.onChange((next, ctx) => {
        if (ctx.roles.includes('admin')) {
          if (!isHostRef.current) liveCombatLastRef.current = '';
          const sessions = next && typeof next === 'object' && !Array.isArray(next)
            ? Object.fromEntries(Object.entries(next).filter(([actorId, state]) => actorId === state.attackerId && isLiveCombatState(state)))
            : {};
          liveCombatSessionsRef.current = sessions;
          setLiveCombatSessions(sessions);
          const latest = Object.values(sessions).sort((a, b) => b.sentAt - a.sentAt)[0] ?? null;
          setLiveCombat(latest);
        }
      }, { replay: true }));

      const boardSync = attachBoardSync(room, asHost, {
        onView: setSyncedView,
        onEvents: events => { syncListenersRef.current.forEach(listener => listener(events)); },
        onAssetsChanged: () => setAssetVersion(version => version + 1),
        authorizePlayerAsset: (peerId, characterId) => {
          const peer = room.getPeers()[peerId];
          if (!peer?.userId) return false;
          const assignedId = assignmentsRef.current[peer.userId];
          if (assignedId) return assignedId === characterId;
          // Unassigned players may upload art only for a new, not-yet-used character ID;
          // the host consumes these temporary assets only if the matching create intent validates.
          return !latestAppRef.current.characters.some(character => character.id === characterId);
        },
        onPlayerAsset: (peerId, characterId, id, data) => {
          uploadedPlayerAssetsRef.current.set(`${peerId}|${characterId}|${id}`, data);
          const cachedChars = () => [...uploadedPlayerAssetsRef.current.values()]
            .reduce((total, asset) => total + asset.length, 0);
          while (uploadedPlayerAssetsRef.current.size > 32 || cachedChars() > 64_000_000) {
            const oldest = uploadedPlayerAssetsRef.current.keys().next().value;
            if (oldest) uploadedPlayerAssetsRef.current.delete(oldest);
            else break;
          }
        },
      });
      boardSyncRef.current = boardSync;
      unsubsRef.current.push(() => boardSync.dispose());
      const sheetAssembler = new WireChunkAssembler(4);
      const applyAssignedSheet = (packet: unknown, roles: string[]) => {
        if (isHostRef.current || !roles.includes('admin') || !packet || typeof packet !== 'object' || Array.isArray(packet)
          || !('character' in packet)) return;
        const character = (packet as { character?: unknown }).character;
        if (character !== null && (!character || typeof character !== 'object' || Array.isArray(character)
          || typeof (character as { id?: unknown }).id !== 'string')) return;
        setAssignedCharacter(character as AssignedCharacterSheet | null);
      };
      unsubsRef.current.push(() => sheetAssembler.clear());

      if (asHost) {
        const activeTransfers = new Set<string>();
        const lastTransferByPeer = new Map<string, number>();
        let transferSequence = 0;
        const sendReplicaDelta = async (delta: ReplicaDelta, peerId: string) => {
          if (replicaJsonUtf8Size(delta) <= MAX_MULTIPLAYER_PACKET_BYTES) {
            await replicaDeltaAction.send(delta, { target: peerId }).catch(() => {});
            return;
          }
          const chunks = chunkReplicaData(`delta-${delta.revision}-${++transferSequence}`, JSON.stringify(delta));
          for (const chunk of chunks) {
            await replicaDeltaChunkAction.send(chunk, { target: peerId }).catch(() => {});
          }
        };
        unsubsRef.current.push(replicaRequestAction.onMessage(async (request, ctx) => {
          if (!isHostRef.current || ctx.roles.includes('admin') || request?.request !== true
            || !latestAppRef.current.loaded || activeTransfers.has(ctx.peerId)) return;
          const now = Date.now();
          if (now - (lastTransferByPeer.get(ctx.peerId) ?? 0) < 1500) return;
          lastTransferByPeer.set(ctx.peerId, now);
          activeTransfers.add(ctx.peerId);
          try {
            const replica = buildReplica(latestAppRef.current as unknown as Record<string, unknown>);
            if (!hostReplicaBaselineRef.current) {
              hostReplicaBaselineRef.current = replica;
              hostReplicaRevisionRef.current = 1;
            } else {
              const delta = computeReplicaDelta(hostReplicaBaselineRef.current, replica, hostReplicaRevisionRef.current);
              if (delta) {
                hostReplicaBaselineRef.current = replica;
                hostReplicaRevisionRef.current = delta.revision;
                for (const [peerId, peer] of Object.entries(room.getPeers())) {
                  if (peerId !== ctx.peerId && !peer.roles.includes('admin')) {
                    void sendReplicaDelta(delta, peerId).catch(() => {});
                  }
                }
              }
            }
            const envelope: ReplicaEnvelope = { revision: hostReplicaRevisionRef.current, data: replica };
            if (replicaJsonUtf8Size(envelope) > MAX_REPLICA_TRANSFER_BYTES) {
              replicaTransferErrorAction.send({
                message: 'Campaign copy exceeds the 16 MB transfer limit.',
              }, { target: ctx.peerId }).catch(() => {});
              return;
            }
            const serialized = JSON.stringify(envelope);
            const chunks = chunkReplicaData(`${now}-${++transferSequence}`, serialized);
            for (let index = 0; index < chunks.length; index += 1) {
              await replicaChunkAction.send(chunks[index], { target: ctx.peerId });
              if ((index + 1) % 8 === 0) await new Promise(resolve => setTimeout(resolve, 0));
            }
          } catch {
            // The player retries until it receives a complete validated copy.
          } finally {
            activeTransfers.delete(ctx.peerId);
          }
        }));
      } else {
        const assembler = new ReplicaTransferAssembler();
        const deltaAssembler = new ReplicaTransferAssembler();
        const requestCampaignCopy = (force = false) => {
          if (isHostRef.current || (replicaEnvelopeRef.current && !force) || (replicaRetrySuspendedRef.current && !force)) return;
          replicaRequestAction.send({ request: true }).catch(() => {});
        };
        unsubsRef.current.push(replicaChunkAction.onMessage((chunk, ctx) => {
          if (!ctx.roles.includes('admin') || !isReplicaTransferChunk(chunk)) return;
          setReplicaTransferError(null);
          const result = assembler.accept(chunk);
          if (result.status !== 'complete') return;
          try {
            const parsed: unknown = JSON.parse(result.data);
            if (!isReplicaEnvelope(parsed) || !isReplicaData(parsed.data)) {
              replicaRetrySuspendedRef.current = true;
              setReplicaTransferError('The host sent an invalid campaign copy. Requesting a fresh copy.');
              replicaStatusAction.send({ status: 'error' }).catch(() => {});
              return;
            }
            if (replicaEnvelopeRef.current && parsed.revision < replicaEnvelopeRef.current.revision) {
              replicaStatusAction.send({ status: 'received', revision: replicaEnvelopeRef.current.revision }).catch(() => {});
              return;
            }
            replicaEnvelopeRef.current = parsed;
            replicaRetrySuspendedRef.current = false;
            replicaDataRef.current = parsed.data;
            setReplicaData(parsed.data);
            setReplicaTransferError(null);
            replicaStatusAction.send({ status: 'received', revision: parsed.revision }).catch(() => {});
          } catch {
            assembler.clear();
          }
        }));
        const applyIncomingReplicaDelta = (delta: unknown) => {
          if (!delta || typeof delta !== 'object' || Array.isArray(delta)) return;
          const current = replicaEnvelopeRef.current;
          if (!current) {
            replicaStatusAction.send({ status: 'desynced' }).catch(() => {});
            requestCampaignCopy(true);
            return;
          }
          const applied = applyReplicaDelta(current, delta as ReplicaDelta);
          if (!applied.ok) {
            if (applied.reason === 'stale') return;
            replicaStatusAction.send({ status: 'desynced', revision: current.revision }).catch(() => {});
            requestCampaignCopy(true);
            return;
          }
          replicaEnvelopeRef.current = applied.envelope;
          replicaDataRef.current = applied.envelope.data;
          setReplicaData(applied.envelope.data);
          replicaStatusAction.send({ status: 'received', revision: applied.envelope.revision }).catch(() => {});
        };
        unsubsRef.current.push(replicaDeltaAction.onMessage((delta, ctx) => {
          if (!ctx.roles.includes('admin')) return;
          applyIncomingReplicaDelta(delta);
        }));
        unsubsRef.current.push(replicaDeltaChunkAction.onMessage((chunk, ctx) => {
          if (!ctx.roles.includes('admin') || !isReplicaTransferChunk(chunk)) return;
          const result = deltaAssembler.accept(chunk);
          if (result.status !== 'complete') return;
          try {
            applyIncomingReplicaDelta(JSON.parse(result.data));
          } catch {
            replicaStatusAction.send({ status: 'desynced' }).catch(() => {});
            requestCampaignCopy(true);
          }
        }));
        unsubsRef.current.push(replicaTransferErrorAction.onMessage((message, ctx) => {
          if (ctx.roles.includes('admin') && typeof message?.message === 'string' && message.message.length <= 160) {
            replicaRetrySuspendedRef.current = true;
            setReplicaTransferError(message.message);
            replicaStatusAction.send({ status: 'error' }).catch(() => {});
          }
        }));
        unsubsRef.current.push(replicaPushAction.onMessage((message, ctx) => {
          if (!ctx.roles.includes('admin') || message?.refresh !== true) return;
          replicaRetrySuspendedRef.current = false;
          setReplicaTransferError(null);
          requestCampaignCopy(true);
        }));
        replicaStatusAction.send({ status: 'waiting' }).catch(() => {});
        requestCampaignCopy();
        const retryCampaignCopy = setInterval(() => requestCampaignCopy(), 3000);
        unsubsRef.current.push(() => {
          clearInterval(retryCampaignCopy);
          assembler.clear();
          deltaAssembler.clear();
        });
      }
      unsubsRef.current.push(endTurnAction.onMessage((_message, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin')) return;
        const peer = room.getPeers()[ctx.peerId];
        const selfId = peer?.userId ? assignmentsRef.current[peer.userId] : undefined;
        const current = latestAppRef.current;
        const active = current.initiativeEntries.find(entry => entry.id === current.activeEntryId);
        // A vehicle's turn belongs to its pilot, so the pilot's player may end it.
        const activeVehicle = active?.turnKind === 'vehicle'
          ? current.characters.find(item => item.id === active.characterId)
          : undefined;
        const ownsTurn = active?.characterId === selfId
          || (!!selfId && activeVehicle?.vehicleCrew?.pilotCharacterId === selfId);
        if (!selfId || (current.combatActive && !ownsTurn)) {
          // Resync so the player's tracker never stays on a turn the host did not advance.
          setReplicaNonce(value => value + 1);
          return;
        }
        current.nextTurn();
        setReplicaNonce(value => value + 1);
      }));
      const patchAssemblers = new Map<string, WireChunkAssembler>();
      const receivePlayerPatch = (patch: unknown, peerId: string, roles: string[]) => {
        if (!isHostRef.current || roles.includes('admin') || !patch || typeof patch !== 'object'
          || Array.isArray(patch) || jsonUtf8ByteLength(patch) > MAX_REPLICA_TRANSFER_BYTES
          || typeof (patch as Partial<PlayerStatePatch>).id !== 'string') return;
        const peer = room.getPeers()[peerId];
        const selfId = peer?.userId ? assignmentsRef.current[peer.userId] ?? null : null;
        const error = latestAppRef.current.applyPlayerPatch(patch as PlayerStatePatch, selfId, restrictPlayersRef.current);
        if (error) setError(error);
        // Always resync so a rejected change snaps back on the player's screen.
        setReplicaNonce(value => value + 1);
      };
      unsubsRef.current.push(playerPatchAction.onMessage((patch, ctx) => {
        if (jsonUtf8ByteLength(patch) > MAX_MULTIPLAYER_PACKET_BYTES) return;
        receivePlayerPatch(patch, ctx.peerId, ctx.roles);
      }));
      unsubsRef.current.push(playerPatchChunkAction.onMessage((chunk, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !isWireChunk(chunk)) return;
        let assembler = patchAssemblers.get(ctx.peerId);
        if (!assembler) {
          if (patchAssemblers.size >= 64) {
            const oldestPeer = patchAssemblers.keys().next().value;
            if (oldestPeer) {
              patchAssemblers.get(oldestPeer)?.clear();
              patchAssemblers.delete(oldestPeer);
            }
          }
          assembler = new WireChunkAssembler(8);
          patchAssemblers.set(ctx.peerId, assembler);
        }
        const result = assembler.accept(chunk);
        if (result.status === 'rejected') return;
        if (result.status !== 'complete') return;
        try {
          receivePlayerPatch(JSON.parse(result.data), ctx.peerId, ctx.roles);
        } catch {
          // Invalid or incomplete player patches are ignored and resynced by the next host update.
        }
      }));
      unsubsRef.current.push(() => {
        patchAssemblers.forEach(assembler => assembler.clear());
        patchAssemblers.clear();
      });
      unsubsRef.current.push(snapshotState.onChange((next, ctx) => {
        if (next && isSessionSnapshot(next) && ctx.roles.includes('admin')) setSnapshot(next);
      }, { replay: true }));
        unsubsRef.current.push(sheetAction.onMessage((packet, ctx) => {
          if (jsonUtf8ByteLength(packet) <= MAX_MULTIPLAYER_PACKET_BYTES) applyAssignedSheet(packet, ctx.roles);
        }));
        unsubsRef.current.push(sheetChunkAction.onMessage((chunk, ctx) => {
          if (!isWireChunk(chunk) || !ctx.roles.includes('admin')) return;
          const result = sheetAssembler.accept(chunk);
          if (result.status !== 'complete') return;
          try { applyAssignedSheet(JSON.parse(result.data), ctx.roles); } catch { /* reject malformed sheet payloads */ }
        }));
      unsubsRef.current.push(requestAction.onMessage((request, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !validatePlayerDMMessage(request)) return;
        const peer = room.getPeers()[ctx.peerId];
        if (!peer) return;
        const messageKey = `${ctx.peerId}|${request.id}`;
        if (seenDMMessageIdsRef.current.has(messageKey)) {
          return;
        }
        seenDMMessageIdsRef.current.add(messageKey);
        if (seenDMMessageIdsRef.current.size > 1000) {
          const oldest = seenDMMessageIdsRef.current.values().next().value;
          if (oldest) seenDMMessageIdsRef.current.delete(oldest);
        }
        const now = Date.now();
        const recent = (requestRateRef.current.get(ctx.peerId) ?? []).filter(timestamp => now - timestamp < 10_000);
        if (recent.length >= 5) {
          responseAction.send({
            messageId: request.id, status: 'denied', comment: 'Please wait before sending another message.',
          }, { target: ctx.peerId }).catch(() => {});
          return;
        }
        recent.push(now);
        requestRateRef.current.set(ctx.peerId, recent);
        setRequests(current => {
          if (current.some(item => item.id === request.id && item.fromPeerId === ctx.peerId)) return current;
          const playerName = profileRef.current?.getAll()?.[peer.userId ?? '']?.displayName
            ?? `Player ${peer.userId?.slice(0, 5) ?? ''}`;
          return [...current, { ...request, fromPeerId: ctx.peerId, playerName, status: 'pending' as const }].slice(-100);
        });
      }));
      unsubsRef.current.push(responseAction.onMessage((packet, ctx) => {
        if (!isHostSender(ctx.roles) || !validatePlayerDMResponse(packet)) return;
        setRequests(current => current.map(item => item.id === packet.messageId
          ? { ...item, status: packet.status, dmComment: packet.comment }
          : item));
      }));
      const reportIntent = (peerId: string, result: PlayerIntentResult) => {
        intentResultAction.send(result, { target: peerId }).catch(() => {});
      };
      unsubsRef.current.push(publicDiceRollAction.onMessage((request, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !isPublicDiceRollRequest(request)) return;
        const peer = room.getPeers()[ctx.peerId];
        if (!peer) return;
        const requestKey = `${ctx.peerId}|${request.id}`;
        if (seenPublicDiceRollIdsRef.current.has(requestKey)) return;
        seenPublicDiceRollIdsRef.current.add(requestKey);
        if (seenPublicDiceRollIdsRef.current.size > 1200) {
          const oldest = seenPublicDiceRollIdsRef.current.values().next().value;
          if (oldest) seenPublicDiceRollIdsRef.current.delete(oldest);
        }
        const now = Date.now();
        const recent = (publicDiceRollRateRef.current.get(ctx.peerId) ?? []).filter(timestamp => now - timestamp < 10_000);
        if (recent.length >= 8) {
          return reportIntent(ctx.peerId, {
            id: request.id, ok: false, message: 'Wait a few seconds before rolling again.',
          });
        }
        recent.push(now);
        publicDiceRollRateRef.current.set(ctx.peerId, recent);
        const parsed = parseDiceFormula(request.formula);
        if (!parsed) {
          return reportIntent(ctx.peerId, { id: request.id, ok: false, message: 'The GM rejected that dice formula.' });
        }
        const outcome = rollDiceFormula(parsed.notation);
        const rollerName = profileRef.current?.getAll()?.[peer.userId ?? '']?.displayName
          ?? `Player ${peer.userId?.slice(0, 5) ?? ''}`;
        const logMessage = formatDiceRollLogEntry(rollerName, outcome);
        latestAppRef.current.addCombatLogEntry(logMessage, 'action');
        reportIntent(ctx.peerId, { id: request.id, ok: true, message: logMessage.slice(0, 240) });
      }));
      combatFxActionRef.current = combatFxAction;
      const rememberCombatFx = (event: CombatFxEvent) => {
        if (seenCombatFxIdsRef.current.has(event.id)) return false;
        seenCombatFxIdsRef.current.add(event.id);
        if (seenCombatFxIdsRef.current.size > 1200) {
          const oldest = seenCombatFxIdsRef.current.values().next().value;
          if (oldest) seenCombatFxIdsRef.current.delete(oldest);
        }
        setCombatFxEvents(current => [...current, event].slice(-100));
        return true;
      };
      unsubsRef.current.push(combatFxAction.onMessage((event, ctx) => {
        if (!isCombatFxEvent(event)) return;
        const normalizedEvent = normalizeCombatFxEventTimestamps(event);
        if (!isHostRef.current) {
          if (ctx.roles.includes('admin')) {
            const pending = pendingCombatFxRetriesRef.current.get(event.id);
            if (pending) {
              if (pending.timer) clearTimeout(pending.timer);
              pendingCombatFxRetriesRef.current.delete(event.id);
            }
            rememberCombatFx(normalizedEvent);
          }
          return;
        }
        if (ctx.roles.includes('admin')) return;
        const now = Date.now();
        const recent = (combatFxRateRef.current.get(ctx.peerId) ?? []).filter(timestamp => now - timestamp < 10_000);
        if (recent.length >= 40) return;
        recent.push(now);
        combatFxRateRef.current.set(ctx.peerId, recent);
        const peer = room.getPeers()[ctx.peerId];
        const assignedId = peer?.userId ? assignmentsRef.current[peer.userId] : undefined;
        const attackerOwnedByPlayer = !!assignedId && combatFxAttackerBelongsToCharacter(
          normalizedEvent.attackerTokenId ?? '',
          assignedId,
          latestAppRef.current.characters,
        );
        if (!assignedId || !attackerOwnedByPlayer
          || (restrictPlayersRef.current && latestAppRef.current.combatActive && !playerTurnAllowed(assignedId))
          || !latestAppRef.current.characters.some(character => character.id === assignedId && !character.inStorage)
          || (normalizedEvent.targetTokenId && !latestAppRef.current.characters.some(character =>
            character.id === normalizedEvent.targetTokenId && !character.inStorage))) return;
        if (!rememberCombatFx(normalizedEvent)) {
          // A retry may arrive because the player missed the first room echo;
          // answer just that sender so its bounded retry queue can stop.
          const suppressedRetryCount = suppressedCombatFxEchoIdsForTests.get(event.id);
          if (suppressedRetryCount !== undefined) {
            suppressedCombatFxEchoIdsForTests.set(event.id, suppressedRetryCount + 1);
          } else combatFxAction.send(normalizedEvent, { target: ctx.peerId }).catch(() => {});
          return;
        }
        if (!suppressedCombatFxEchoIdsForTests.has(event.id)) {
          combatFxAction.send(normalizedEvent).catch(() => {});
        }
      }));
      unsubsRef.current.push(replicaStatusAction.onMessage((message, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !validatePlayerCampaignCopyStatusIntent(message)) return;
        const userId = room.getPeers()[ctx.peerId]?.userId;
        if (!userId) return;
        setPlayerCampaignCopyStatuses(current => current[userId] === message.status
          ? current
          : { ...current, [userId]: message.status });
        if (message.status === 'received') {
          if (typeof message.revision === 'number') {
            replicaAckRevisionRef.current.set(ctx.peerId, Math.max(
              replicaAckRevisionRef.current.get(ctx.peerId) ?? 0,
              message.revision,
            ));
            const pending = pendingReplicaAckRef.current.get(ctx.peerId);
            if (pending && message.revision >= pending.revision) {
              clearTimeout(pending.timer);
              pendingReplicaAckRef.current.delete(ctx.peerId);
            }
          }
          autoReplicaPushCountRef.current.delete(ctx.peerId);
          autoReplicaPushAtRef.current.delete(ctx.peerId);
          return;
        }
        const now = Date.now();
        const lastPush = autoReplicaPushAtRef.current.get(ctx.peerId) ?? 0;
        const attempts = autoReplicaPushCountRef.current.get(ctx.peerId) ?? 0;
        const retryDelay = Math.min(30_000, 4_000 * 2 ** Math.min(attempts, 3));
        if (now - lastPush < retryDelay) return;
        autoReplicaPushAtRef.current.set(ctx.peerId, now);
        autoReplicaPushCountRef.current.set(ctx.peerId, attempts + 1);
        replicaPushAction.send({ refresh: true }, { target: ctx.peerId }).catch(() => {});
      }));
      unsubsRef.current.push(playerAssignmentAction.onMessage((intent, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !validatePlayerCharacterAssignmentIntent(intent)) return;
        const peer = room.getPeers()[ctx.peerId];
        if (!peer?.userId) return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'The host could not verify this player account.' });
        const now = Date.now();
        const recent = (intentRateRef.current.get(ctx.peerId) ?? []).filter(timestamp => now - timestamp < 10_000);
        if (recent.length >= 20) {
          return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'Too many requests were sent. Wait a few seconds and try again.' });
        }
        recent.push(now);
        intentRateRef.current.set(ctx.peerId, recent);
        if (handledIntentIdsRef.current.has(intent.id)) {
          return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'This assignment request was already received.' });
        }
        handledIntentIdsRef.current.add(intent.id);
        if (handledIntentIdsRef.current.size > 500) {
          const first = handledIntentIdsRef.current.values().next().value;
          if (first) handledIntentIdsRef.current.delete(first);
        }
        if (assignmentsRef.current[peer.userId]) {
          return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'You already have a character assigned.' });
        }
        if (restrictPlayersRef.current) {
          return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'The GM requires character assignment requests through private messages.' });
        }
        const character = latestAppRef.current.characters.find(item =>
          item.id === intent.characterId && item.type === 'pc' && !item.inStorage && !item.combatDevice);
        if (!character) {
          return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'That player character is no longer available.' });
        }
        if (Object.values(assignmentsRef.current).includes(intent.characterId)) {
          return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'That character has already been assigned.' });
        }
        const next = { ...assignmentsRef.current, [peer.userId]: intent.characterId };
        assignmentsRef.current = next;
        setAssignments(next);
        assignmentsStateRef.current?.set(next).catch(() => {});
        reportIntent(ctx.peerId, { id: intent.id, ok: true, message: `You are now assigned to ${character.name}.` });
      }));
      const acceptCharacterEdit = (intent: PlayerCharacterEditIntent, peerId: string): PlayerIntentResult => {
        const peer = room.getPeers()[peerId];
        if (!peer?.userId) {
          return { id: intent.id, ok: false, message: 'The host could not verify this player account.' };
        }
        const currentApp = latestAppRef.current;
        if (intent.create) {
          const clearCreationAssets = () => {
            const prefix = `${peerId}|${intent.characterId}|`;
            for (const key of uploadedPlayerAssetsRef.current.keys()) {
              if (key.startsWith(prefix)) uploadedPlayerAssetsRef.current.delete(key);
            }
          };
          if (assignmentsRef.current[peer.userId]) {
            clearCreationAssets();
            return { id: intent.id, ok: false, message: 'You already have a character assigned to your account.' };
          }
          if (restrictPlayersRef.current && currentApp.combatActive) {
            clearCreationAssets();
            return { id: intent.id, ok: false, message: 'New characters can only be created after combat ends.' };
          }
          if (currentApp.characters.some(character => character.id === intent.characterId)) {
            clearCreationAssets();
            return { id: intent.id, ok: false, message: 'That character ID is already in use. Reopen the editor and try again.' };
          }
          const draft = createDefaultPlayerCharacter(intent.characterId);
          const result = applyPlayerCharacterEdit(draft, intent, {
            allWeapons: currentApp.allWeapons,
            allArmor: currentApp.allArmor,
            allAmmo: currentApp.allAmmo,
            allTools: [...BUILT_IN_TOOLS, ...currentApp.customTools],
            allConsumables: [...ALCOHOL_CONSUMABLES, ...CHEMS, ...currentApp.customConsumables],
            campaignStatuses: currentApp.campaignStatuses,
            customCombatVoiceProfiles: currentApp.customCombatVoiceProfiles,
            customPerks: currentApp.customPerks,
            customRaces: currentApp.customRaces,
            equipmentLocked: false,
            uploadedAsset: assetId => uploadedPlayerAssetsRef.current.get(`${peerId}|${intent.characterId}|${assetId}`),
            normalizeFo3: normalizePlayerFo3Appearance,
          });
          if (!result.ok) {
            clearCreationAssets();
            return { id: intent.id, ok: false, message: result.message.slice(0, 240) };
          }
          currentApp.addCharacter(result.character);
          const nextAssignments = { ...assignmentsRef.current, [peer.userId]: intent.characterId };
          assignmentsRef.current = nextAssignments;
          setAssignments(nextAssignments);
          assignmentsStateRef.current?.set(nextAssignments).catch(() => {});
          clearCreationAssets();
          return { id: intent.id, ok: true, message: `Created and assigned ${result.character.name}.` };
        }
        if (assignmentsRef.current[peer.userId] !== intent.characterId) {
          return { id: intent.id, ok: false, message: 'The GM has not assigned that character to your account.' };
        }
        if (restrictPlayersRef.current && currentApp.combatActive && !playerTurnAllowed(intent.characterId)) {
          return { id: intent.id, ok: false, message: 'The GM has locked character edits to your active turn.' };
        }
        const character = currentApp.characters.find(item => item.id === intent.characterId && !item.inStorage);
        if (!character) return { id: intent.id, ok: false, message: 'That character is no longer available.' };
        const result = applyPlayerCharacterEdit(character, intent, {
          allWeapons: currentApp.allWeapons,
          allArmor: currentApp.allArmor,
          allAmmo: currentApp.allAmmo,
          allTools: [...BUILT_IN_TOOLS, ...currentApp.customTools],
          allConsumables: [...ALCOHOL_CONSUMABLES, ...CHEMS, ...currentApp.customConsumables],
          campaignStatuses: currentApp.campaignStatuses,
          customCombatVoiceProfiles: currentApp.customCombatVoiceProfiles,
          customPerks: currentApp.customPerks,
          customRaces: currentApp.customRaces,
          equipmentLocked: restrictPlayersRef.current && currentApp.combatActive && !playerTurnAllowed(intent.characterId),
          uploadedAsset: assetId => uploadedPlayerAssetsRef.current.get(`${peerId}|${intent.characterId}|${assetId}`),
          normalizeFo3: normalizePlayerFo3Appearance,
        });
        if (!result.ok) return { id: intent.id, ok: false, message: result.message.slice(0, 240) };
        if (result.changed) {
          currentApp.updateCharacter(result.character);
          for (const assetId of [intent.portraitAssetId, intent.boardImageAssetId, intent.boardModelAssetId]) {
            if (assetId) uploadedPlayerAssetsRef.current.delete(`${peerId}|${intent.characterId}|${assetId}`);
          }
        }
        return { id: intent.id, ok: true, message: result.changed ? `Accepted and synced: ${result.summary}.` : result.summary };
      };
      resolvePendingCharacterEditRef.current = acceptCharacterEdit;
      const playerTurnAllowed = (characterId: string) => {
        const current = latestAppRef.current;
        if (!restrictPlayersRef.current || !current.combatActive) return true;
        const activeEntry = current.initiativeEntries.find(entry => entry.id === current.activeEntryId);
        return activeEntry?.characterId === characterId;
      };
      const allowIntent = (
        intentId: string,
        characterId: string,
        peerId: string,
        requireBoardToken = true,
        requireActiveTurn = true,
      ): string | null => {
        const now = Date.now();
        const recent = (intentRateRef.current.get(peerId) ?? []).filter(timestamp => now - timestamp < 10_000);
        if (recent.length >= 20) return 'Too many actions were sent. Wait a few seconds and try again.';
        recent.push(now);
        intentRateRef.current.set(peerId, recent);
        if (handledIntentIdsRef.current.has(intentId)) return 'This action was already received.';
        handledIntentIdsRef.current.add(intentId);
        if (handledIntentIdsRef.current.size > 500) {
          const first = handledIntentIdsRef.current.values().next().value;
          if (first) handledIntentIdsRef.current.delete(first);
        }
        const peer = room.getPeers()[peerId];
        const assignedId = peer?.userId ? assignmentsRef.current[peer.userId] : undefined;
        if (!assignedId || assignedId !== characterId) return 'The GM has not assigned that character to your account.';
        const actor = latestAppRef.current.characters.find(character => character.id === characterId && !character.inStorage);
        if (!actor || (requireBoardToken
          && !latestAppRef.current.tacticalBoard.tokens.some(token => token.characterId === characterId))) {
          return 'That character is no longer on the tactical board.';
        }
        if (requireActiveTurn && !playerTurnAllowed(characterId)) return 'The GM has locked actions to the active turn.';
        return null;
      };
      unsubsRef.current.push(liveCombatAction.onMessage((incoming, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !isLiveCombatState(incoming)) return;
        const now = Date.now();
        const recent = (liveCombatRateRef.current.get(ctx.peerId) ?? []).filter(timestamp => now - timestamp < 10_000);
        if (recent.length >= 60) return;
        recent.push(now);
        liveCombatRateRef.current.set(ctx.peerId, recent);

        const peer = room.getPeers()[ctx.peerId];
        const assignedId = peer?.userId ? assignmentsRef.current[peer.userId] : undefined;
        const current = latestAppRef.current;
        const actor = assignedId
          ? current.characters.find(character => character.id === assignedId && !character.inStorage)
          : undefined;
        const target = incoming.defenderId
          ? current.characters.find(character => character.id === incoming.defenderId && !character.inStorage)
          : undefined;
        if (!assignedId || !actor || incoming.attackerId !== assignedId || (incoming.defenderId && !target)) return;
        if (restrictPlayersRef.current && current.combatActive) {
          const activeEntry = current.initiativeEntries.find(entry => entry.id === current.activeEntryId);
          if (activeEntry?.characterId !== assignedId) return;
        }

        const { seq: _incomingSeq, sentAt: _incomingSentAt, ...next } = incoming;
        liveCombatLastRef.current = JSON.stringify(next);
       const nextState: LiveCombatState = {
          ...EMPTY_LIVE_COMBAT,
          ...next,
          seq: ++liveCombatSeqRef.current,
          sentAt: now,
        };
        const sessions = { ...liveCombatSessionsRef.current, [assignedId]: nextState };
        liveCombatSessionsRef.current = sessions;
        setLiveCombatSessions(sessions);
        setLiveCombat(Object.values(sessions).sort((a, b) => b.sentAt - a.sentAt)[0] ?? null);
        liveCombatStateRef.current?.set(sessions).catch(() => {});
      }));
      unsubsRef.current.push(playerMoveAction.onMessage((intent, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !validatePlayerTokenMove(intent)) return;
        const rejected = allowIntent(intent.id, intent.characterId, ctx.peerId);
        if (rejected) return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: rejected });
        try {
          latestAppRef.current.moveTacticalToken(
            intent.characterId,
            intent.cell,
            false,
            !restrictPlayersRef.current,
          );
          reportIntent(ctx.peerId, { id: intent.id, ok: true, message: 'Movement applied by the host.' });
        } catch (cause) {
          reportIntent(ctx.peerId, {
            id: intent.id,
            ok: false,
            message: cause instanceof Error ? cause.message.slice(0, 240) : 'The host rejected this move.',
          });
        }
      }));
      unsubsRef.current.push(barterSessionAction.onMessage((incoming, ctx) => {
        if (isHostRef.current || !ctx.roles.includes('admin')) return;
        if (incoming === null) {
          setBarterSessionState(null);
          return;
        }
        if (isValidBarterSession(incoming)) setBarterSessionState(incoming);
      }));
      unsubsRef.current.push(playerCombatAction.onMessage((intent, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !validatePlayerCombatAction(intent)) return;
        const rejected = allowIntent(
          intent.id,
          intent.characterId,
          ctx.peerId,
          intent.stage === undefined || intent.stage === 'action',
          intent.stage !== 'loot-claim' && intent.stage !== 'shop-purchase' && intent.stage !== 'barter',
        );
        if (rejected) return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: rejected });
        const current = latestAppRef.current;
        const target = intent.targetCharacterId
          ? current.characters.find(character => character.id === intent.targetCharacterId && !character.inStorage)
          : undefined;
        if (intent.targetCharacterId && !target) {
          return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'The selected target is no longer available.' });
        }
        if (intent.poisonEffects?.some(effect =>
          !current.characters.some(character => character.id === effect.targetCharacterId && !character.inStorage))) {
          return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'A poison target is no longer available.' });
        }
        if (intent.stage === 'loot-claim') {
          const claimed = current.claimLootDrop(intent.characterId, intent.lootDropId!);
          return reportIntent(ctx.peerId, {
            id: intent.id,
            ok: claimed,
            message: claimed ? 'Loot was added to your character.' : 'That loot was already claimed or is no longer available.',
          });
        }
        if (intent.stage === 'shop-purchase') {
          const purchased = current.purchaseMerchantStock(
            intent.characterId,
            intent.shopId!,
            intent.stockId!,
            intent.quantity!,
          );
          return reportIntent(ctx.peerId, {
            id: intent.id,
            ok: purchased,
            message: purchased ? 'Purchase completed by the host.' : 'The stock, price, or your funds changed. Refresh and try again.',
          });
        }
        if (intent.stage === 'barter') {
          const command = intent.barterAction!;
          if (command.type === 'open-player') {
            const partnerId = command.partnerCharacterId;
            const initiator = current.characters.find(character =>
              character.id === intent.characterId && character.type === 'pc' && !character.inStorage && !character.vehicle);
            const partner = partnerId ? current.characters.find(character =>
              character.id === partnerId && character.type === 'pc' && !character.inStorage && !character.vehicle) : null;
            const partnerUserId = partnerId
              ? Object.entries(assignmentsRef.current).find(([, assignedId]) => assignedId === partnerId)?.[0]
              : undefined;
            const partnerPeerId = partnerUserId
              ? Object.entries(room.getPeers()).find(([peerId, peer]) =>
                peerId !== ctx.peerId && peer.userId === partnerUserId && !peer.roles.includes('admin'))?.[0]
              : undefined;
            if (!initiator || !partner || !partnerPeerId || !partnerId || partnerId === intent.characterId) {
              return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'Both characters must be assigned to connected players before trading.' });
            }
            const session: CampaignBarterSession = {
              id: `barter-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              kind: 'player',
              leftCharacterId: initiator.id,
              rightCharacterId: partner.id,
              leftOffer: [],
              rightOffer: [],
              leftAccepted: false,
              rightAccepted: false,
            };
            publishBarterSession(session);
            return reportIntent(ctx.peerId, { id: intent.id, ok: true, message: 'Trade opened for both players.' });
          }
          const activeSession = barterSessionRef.current;
          if (!activeSession || command.sessionId !== activeSession.id) {
            return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'That trade is no longer open.' });
          }
          const side = intent.characterId === activeSession.leftCharacterId ? 'left'
            : intent.characterId === activeSession.rightCharacterId ? 'right' : null;
          if (!side) return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'Your character is not part of this trade.' });
          if (command.type === 'cancel') {
            publishBarterSession(null);
            return reportIntent(ctx.peerId, { id: intent.id, ok: true, message: 'Trade cancelled.' });
          }
          let updatedSession = activeSession;
          if (command.type === 'update' && command.session) {
            updatedSession = {
              ...activeSession,
              ...(side === 'left'
                ? { leftOffer: command.session.leftOffer, leftAccepted: false, rightAccepted: false }
                : { rightOffer: command.session.rightOffer, leftAccepted: false, rightAccepted: false }),
            };
          } else if (command.type === 'accept') {
            updatedSession = side === 'left'
              ? { ...activeSession, leftAccepted: true }
              : { ...activeSession, rightAccepted: true };
          } else {
            return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'That trade update is invalid.' });
          }
          if (updatedSession.leftAccepted && updatedSession.rightAccepted) {
            if (!current.completeBarterDeal(updatedSession)) {
              return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'The items or funds changed. Refresh the offer and try again.' });
            }
            publishBarterSession(null);
            return reportIntent(ctx.peerId, { id: intent.id, ok: true, message: 'Trade completed.' });
          }
          publishBarterSession(updatedSession);
          return reportIntent(ctx.peerId, { id: intent.id, ok: true, message: 'Trade updated.' });
        }
        const combatFx = intent.combatFx;
        const attackerOwnedByPlayer = !!combatFx && combatFxAttackerBelongsToCharacter(
          combatFx.attackerTokenId ?? '',
          intent.characterId,
          current.characters,
        );
        if (intent.stage === 'result' && combatFx
          && attackerOwnedByPlayer
          && combatFx.targetTokenId === intent.targetCharacterId) {
          const normalizedCombatFx = normalizeCombatFxEventTimestamps(combatFx);
          if (rememberCombatFx(normalizedCombatFx)) {
            combatFxAction.send(normalizedCombatFx).catch(() => {});
          }
        }
        if (intent.stage === 'spend') {
          if (!current.spendAttackResources(
            intent.characterId,
            intent.ammoCharacterId!,
            intent.weaponId ?? null,
            intent.apCost,
            intent.ammoCost!,
          )) {
            return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'The attack resources changed or are no longer available.' });
          }
          return reportIntent(ctx.peerId, { id: intent.id, ok: true, message: 'Attack AP and ammunition were charged by the GM.' });
        }
        if (intent.stage === 'damage') {
          if (intent.damage! > 0 || intent.firePackHit) {
            current.applyCombatDamage(
              intent.id,
              target!.id,
              intent.damage!,
              intent.damagingHits!,
              intent.location,
              intent.vehicleSystemId,
              intent.characterId,
              intent.empAttack,
              intent.explosiveAttack,
              intent.firePackHit,
              intent.armorBypassCritical,
            );
          }
          if (intent.radiation && !target!.vehicle) current.adjustRadiation(target!.id, intent.radiation);
          for (const effect of intent.poisonEffects ?? []) {
            current.addEffect(effect.targetCharacterId, makePoisonedEffect(
              { type: effect.poisonType, effectText: effect.effectText },
              intent.weaponName ?? 'Player attack',
            ));
          }
          current.addCombatLogEntry(intent.summary.trim().slice(0, 160), 'damage', intent.characterId, target!.id);
          return reportIntent(ctx.peerId, { id: intent.id, ok: true, message: 'Damage was applied by the GM.' });
        }
        if (intent.kind === 'attack') current.recordTacticalAttack(intent.characterId);
        const actor = current.characters.find(character => character.id === intent.characterId);
        current.addCombatLogEntry(
          `${actor?.name ?? 'Player'}: ${intent.summary.trim().slice(0, 160)}`,
          'action',
          intent.characterId,
          target?.id,
        );
        reportIntent(ctx.peerId, { id: intent.id, ok: true, message: 'Action recorded and AP charged by the host.' });
      }));
      unsubsRef.current.push(playerAppearanceAction.onMessage((intent, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !validatePlayerAppearanceUpdate(intent)) return;
        const now = Date.now();
        const recent = (appearanceRateRef.current.get(ctx.peerId) ?? []).filter(timestamp => now - timestamp < 10_000);
        if (recent.length >= 8) return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'Wait a few seconds before sending more appearance changes.' });
        recent.push(now);
        appearanceRateRef.current.set(ctx.peerId, recent);
        const peer = room.getPeers()[ctx.peerId];
        if (!peer?.userId || assignmentsRef.current[peer.userId] !== intent.characterId) {
          return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'The GM has not assigned that character to your account.' });
        }
        const current = latestAppRef.current.characters.find(character => character.id === intent.characterId);
        if (!current) return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'That character is no longer available.' });
        const uploaded = (assetId: string | null | undefined) => assetId
          ? uploadedPlayerAssetsRef.current.get(`${ctx.peerId}|${intent.characterId}|${assetId}`)
          : undefined;
        if ((intent.portraitAssetId && !uploaded(intent.portraitAssetId))
          || (intent.boardImageAssetId && !uploaded(intent.boardImageAssetId))) {
          return reportIntent(ctx.peerId, { id: intent.id, ok: false, message: 'The image upload is incomplete. Try uploading it again.' });
        }
        const boardAppearance = { ...current.boardAppearance };
        if (intent.boardImageAssetId !== undefined) {
          if (intent.boardImageAssetId === null) delete boardAppearance.imageDataUri;
          else boardAppearance.imageDataUri = uploaded(intent.boardImageAssetId);
        }
        if (intent.styleOverride !== undefined) boardAppearance.styleOverride = intent.styleOverride;
        const nextCharacter = {
          ...current,
          ...(intent.styleOverride !== undefined
            ? { boardAppearance: { ...current.boardAppearance, styleOverride: intent.styleOverride } }
            : {}),
          ...(intent.portraitAssetId !== undefined
            ? { portrait: intent.portraitAssetId === null ? undefined : uploaded(intent.portraitAssetId) }
            : {}),
          ...(intent.boardImageAssetId !== undefined || intent.styleOverride !== undefined ? { boardAppearance } : {}),
          ...(intent.fo3Appearance !== undefined
            ? { fo3Appearance: normalizePlayerFo3Appearance(intent.fo3Appearance, current.race) }
            : {}),
        };
        latestAppRef.current.updateCharacter(nextCharacter);
        if (intent.portraitAssetId) uploadedPlayerAssetsRef.current.delete(`${ctx.peerId}|${intent.characterId}|${intent.portraitAssetId}`);
        if (intent.boardImageAssetId) uploadedPlayerAssetsRef.current.delete(`${ctx.peerId}|${intent.characterId}|${intent.boardImageAssetId}`);
        reportIntent(ctx.peerId, { id: intent.id, ok: true, message: 'Appearance update accepted and shared by the GM.' });
      }));
      const playerCharacterEditAssemblers = new Map<string, WireChunkAssembler>();
      const receivePlayerCharacterEdit = (value: unknown, peerId: string, roles: string[]) => {
        if (!isHostRef.current || roles.includes('admin') || !validatePlayerCharacterEdit(value)) return;
        const intent = value;
        const peer = room.getPeers()[peerId];
        if (!peer?.userId) {
          return reportIntent(peerId, { id: intent.id, ok: false, message: 'The host could not verify this player account.' });
        }
        if (intent.create ? !!assignmentsRef.current[peer.userId] : assignmentsRef.current[peer.userId] !== intent.characterId) {
          return reportIntent(peerId, { id: intent.id, ok: false, message: 'The GM has not assigned that character to your account.' });
        }
        const now = Date.now();
        const recent = (appearanceRateRef.current.get(peerId) ?? []).filter(timestamp => now - timestamp < 10_000);
        if (recent.length >= 5) return reportIntent(peerId, { id: intent.id, ok: false, message: 'Wait a few seconds before sending more sheet edits.' });
        recent.push(now);
        appearanceRateRef.current.set(peerId, recent);
        if (handledIntentIdsRef.current.has(intent.id)) {
          return reportIntent(peerId, { id: intent.id, ok: false, message: 'This sheet edit was already received.' });
        }
        handledIntentIdsRef.current.add(intent.id);
        if (handledIntentIdsRef.current.size > 500) {
          const oldest = handledIntentIdsRef.current.values().next().value;
          if (oldest) handledIntentIdsRef.current.delete(oldest);
        }
        if (intent.create || autoAcceptPlayerSheetEditsRef.current) {
          return reportIntent(peerId, acceptCharacterEdit(intent, peerId));
        }
        const targetCharacter = latestAppRef.current.characters.find(character => character.id === intent.characterId && !character.inStorage);
        if (!targetCharacter) return reportIntent(peerId, { id: intent.id, ok: false, message: 'That character is no longer available.' });
        const editKey = `${peerId}|${intent.id}`;
        pendingCharacterEditsRef.current.set(editKey, { intent, peerId });
        const playerName = profileRef.current?.getAll()?.[peer.userId]?.displayName ?? `Player ${peer.userId.slice(0, 5)}`;
        const editCategories = [
          intent.name !== undefined || intent.gender !== undefined || intent.race !== undefined
            || intent.customRaceId !== undefined || intent.combatSoundProfileId !== undefined
            || intent.level !== undefined || intent.xp !== undefined || intent.currentHp !== undefined
            || intent.radiationResistance !== undefined || intent.gasResistance !== undefined
            || intent.gasResistanceSecondary !== undefined || intent.gasResistanceInhaled !== undefined
            || intent.gasResistanceContact !== undefined || intent.electricityResistance !== undefined
            || intent.poisonResistance !== undefined || intent.naturalProtection !== undefined ? 'basics' : null,
          intent.special ? 'SPECIAL' : null,
          intent.skills || intent.taggedSkills ? 'skills' : null,
          intent.perks || intent.perkTrackers ? 'perks' : null,
          intent.traits || intent.nightPersonPeriod ? 'traits' : null,
          intent.equipment ? 'equipment' : null,
          intent.inventory ? 'inventory' : null,
          intent.status || intent.accumulatedRadiation !== undefined ? 'effects, conditions, or radiation' : null,
          intent.karma !== undefined || intent.karmaLog || intent.factionReputations ? 'karma and reputation' : null,
          intent.portraitAssetId !== undefined ? 'portrait' : null,
          intent.boardImageAssetId !== undefined ? 'standee sprite' : null,
          intent.fo3Appearance !== undefined ? 'FO3/FNV appearance' : null,
        ].filter((item): item is string => !!item);
        setPendingCharacterEdits(pending => [...pending, {
          id: editKey, characterId: intent.characterId, characterName: targetCharacter.name,
          fromPeerId: peerId, playerName,
          summary: `${editCategories.join(', ') || 'Sheet'} changes awaiting GM approval`,
          intent,
        }].slice(-40));
        reportIntent(peerId, { id: intent.id, ok: true, message: 'Sheet edit sent to the GM for approval.' });
      };
      unsubsRef.current.push(playerCharacterEditAction.onMessage((intent, ctx) => {
        if (jsonUtf8ByteLength(intent) <= MAX_MULTIPLAYER_PACKET_BYTES) {
          receivePlayerCharacterEdit(intent, ctx.peerId, ctx.roles);
        }
      }));
      unsubsRef.current.push(playerCharacterEditChunkAction.onMessage((chunk, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !isWireChunk(chunk)) return;
        let assembler = playerCharacterEditAssemblers.get(ctx.peerId);
        if (!assembler) {
          if (playerCharacterEditAssemblers.size >= 64) {
            const oldestPeer = playerCharacterEditAssemblers.keys().next().value;
            if (oldestPeer) {
              playerCharacterEditAssemblers.get(oldestPeer)?.clear();
              playerCharacterEditAssemblers.delete(oldestPeer);
            }
          }
          assembler = new WireChunkAssembler(8);
          playerCharacterEditAssemblers.set(ctx.peerId, assembler);
        }
        const result = assembler.accept(chunk);
        if (result.status !== 'complete') return;
        try {
          receivePlayerCharacterEdit(JSON.parse(result.data), ctx.peerId, ctx.roles);
        } catch { /* malformed edits are ignored */ }
      }));
      unsubsRef.current.push(() => {
        playerCharacterEditAssemblers.forEach(assembler => assembler.clear());
        playerCharacterEditAssemblers.clear();
      });
      unsubsRef.current.push(intentResultAction.onMessage((result, ctx) => {
        if (!isHostSender(ctx.roles) || !validatePlayerIntentResult(result)) return;
        setIntentResult(result);
        const pendingDiceRoll = pendingPublicDiceRollsRef.current.get(result.id);
        if (pendingDiceRoll) {
          clearTimeout(pendingDiceRoll.timeout);
          pendingPublicDiceRollsRef.current.delete(result.id);
          if (result.ok) pendingDiceRoll.resolve(result.message);
          else pendingDiceRoll.reject(new Error(result.message || 'The GM rejected this roll.'));
        }
        const pending = pendingCombatActionResultsRef.current.get(result.id);
        if (!pending) return;
        clearTimeout(pending.timeout);
        pendingCombatActionResultsRef.current.delete(result.id);
        if (result.ok) pending.resolve();
        else pending.reject(new Error(result.message || 'The GM rejected this combat action.'));
      }));
      unsubsRef.current.push(fo3CatalogSearchAction.onMessage((request, ctx) => {
        if (!isHostRef.current || ctx.roles.includes('admin') || !isFo3CatalogSearchRequest(request)) return;
        const now = Date.now();
        const recent = (fo3SearchRateRef.current.get(ctx.peerId) ?? []).filter(timestamp => now - timestamp < 10_000);
        if (recent.length >= 12) {
          return fo3CatalogResultAction.send({ id: request.id, records: [] }, { target: ctx.peerId }).catch(() => {});
        }
        recent.push(now);
        fo3SearchRateRef.current.set(ctx.peerId, recent);
        const peer = room.getPeers()[ctx.peerId];
        if (!peer?.userId || assignmentsRef.current[peer.userId] !== request.characterId) {
          return fo3CatalogResultAction.send({ id: request.id, records: [] }, { target: ctx.peerId }).catch(() => {});
        }
        const index = getFo3Library().index;
        const matches = index ? searchRecords(index, request.type, request.query, 40) : [];
        const records = matches.map(record => ({
          type: record.type,
          formId: record.formId,
          plugin: record.plugin.slice(0, 120),
          editorId: record.editorId.slice(0, 240),
          name: record.name.slice(0, 240),
          ...(record.model ? { model: record.model.slice(0, 320) } : {}),
          ...(record.race !== undefined ? { race: record.race } : {}),
          ...(record.hair !== undefined ? { hair: record.hair } : {}),
          ...(record.eyes !== undefined ? { eyes: record.eyes } : {}),
          ...(record.hairColor !== undefined ? { hairColor: record.hairColor } : {}),
          ...(record.items ? { items: record.items.slice(0, 64) } : {}),
          ...(record.nifz ? { nifz: record.nifz.slice(0, 16) } : {}),
          ...(record.kffz ? { kffz: record.kffz.slice(0, 16) } : {}),
          ...(record.bipedFlags !== undefined ? { bipedFlags: record.bipedFlags } : {}),
          ...(record.weaponAnimType !== undefined ? { weaponAnimType: record.weaponAnimType } : {}),
        }));
        while (records.length && jsonUtf8ByteLength({ id: request.id, records }) > MAX_MULTIPLAYER_PACKET_BYTES) {
          records.pop();
        }
        fo3CatalogResultAction.send({ id: request.id, records }, { target: ctx.peerId }).catch(() => {});
      }));
      unsubsRef.current.push(fo3CatalogResultAction.onMessage((response, ctx) => {
        if (!isHostSender(ctx.roles) || !isFo3CatalogSearchResponse(response)) return;
        const pending = fo3SearchRequestsRef.current.get(response.id);
        if (!pending) return;
        clearTimeout(pending.timeout);
        fo3SearchRequestsRef.current.delete(response.id);
        pending.resolve(response.records);
      }));
      unsubsRef.current.push(fo3CombatAction.onMessage((message, ctx) => {
        if (ctx.roles.includes('admin') && isFo3CombatEventMessage(message)) {
          receiveFo3CombatEvent(message.characterId, message.event);
        }
      }));
      unsubsRef.current.push(assignmentsState.onChange((next, ctx) => {
        if (ctx.roles.includes('admin') && next) setAssignments({ ...next });
      }, { replay: true }));
      unsubsRef.current.push(settingsState.onChange((next, ctx) => {
        if (ctx.roles.includes('admin') && next) {
          setRestrictPlayersState(next.restrictPlayers);
          setAutoAcceptPlayerSheetEditsState(next.autoAcceptPlayerSheetEdits);
          autoAcceptPlayerSheetEditsRef.current = next.autoAcceptPlayerSheetEdits;
        }
      }, { replay: true }));
      unsubsRef.current.push(voice.onChange(() => refreshPeerView(room)));
      unsubsRef.current.push(profile.onChange(() => refreshPeerView(room), { replay: true }));
      unsubsRef.current.push(room.onPeerJoin(() => refreshPeerView(room), { replay: true }));
      // A joining or re-joining player must receive the campaign copy again, so re-publish it.
      unsubsRef.current.push(room.onPeerJoin(peer => {
        if (!isHostRef.current || peer.roles.includes('admin')) return;
        if (peer.userId) setPlayerCampaignCopyStatuses(current => ({ ...current, [peer.userId]: 'waiting' }));
        autoReplicaPushCountRef.current.delete(peer.peerId);
        autoReplicaPushAtRef.current.delete(peer.peerId);
        replicaAckRevisionRef.current.delete(peer.peerId);
        const pending = pendingReplicaAckRef.current.get(peer.peerId);
        if (pending) clearTimeout(pending.timer);
        pendingReplicaAckRef.current.delete(peer.peerId);
        replicaPushAction.send({ refresh: true }, { target: peer.peerId }).catch(() => {});
        setReplicaNonce(n => n + 1);
      }));
      unsubsRef.current.push(room.onPeerLeave(peer => {
        const pending = pendingReplicaAckRef.current.get(peer.peerId);
        if (pending) clearTimeout(pending.timer);
        pendingReplicaAckRef.current.delete(peer.peerId);
        replicaAckRevisionRef.current.delete(peer.peerId);
        autoReplicaPushAtRef.current.delete(peer.peerId);
        autoReplicaPushCountRef.current.delete(peer.peerId);
        const disconnectedActorId = peer.userId ? assignmentsRef.current[peer.userId] : undefined;
        if (disconnectedActorId) {
          const sessions = { ...liveCombatSessionsRef.current };
          delete sessions[disconnectedActorId];
          liveCombatSessionsRef.current = sessions;
          setLiveCombatSessions(sessions);
          setLiveCombat(Object.values(sessions).sort((a, b) => b.sentAt - a.sentAt)[0] ?? null);
          liveCombatStateRef.current?.set(sessions).catch(() => {});
          aimLastRef.current.delete(disconnectedActorId);
          setRelayedAims(current => {
            const next = { ...current };
            delete next[disconnectedActorId];
            return next;
          });
        }
        refreshPeerView(room);
      }));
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
        const lobby = await joinRoomReplacing(joinRoom, {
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

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handleOffline = () => {
      if (role === 'player' && status === 'connected') networkInterruptedRef.current = true;
    };
    const handleOnline = () => {
      if (!networkInterruptedRef.current || autoReconnectInProgressRef.current) return;
      networkInterruptedRef.current = false;
      const reconnect = reconnectRoomRef.current;
      if (!reconnect) return;
      autoReconnectInProgressRef.current = true;
      void connectRoom(
        reconnect.roomName,
        reconnect.password,
        false,
        reconnect.publicCode,
        reconnect.preferredName,
        reconnect.passphraseSession,
      ).catch(cause => {
        const message = cause instanceof Error ? cause.message : 'The multiplayer session could not reconnect.';
        setError(message);
      }).finally(() => {
        autoReconnectInProgressRef.current = false;
      });
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [connectRoom, role, status]);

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
      lobby = await joinRoomReplacing(joinRoom, {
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

  const joinDiscordActivity = useCallback(async (name = displayName) => {
    const instanceId = discordReady ? activityInstanceIdRef.current : null;
    if (!instanceId) throw new Error('Discord Activity is not ready yet.');
    await connectRoom(makeDiscordRoomId(instanceId), instanceId, false, makeDiscordRoomId(instanceId), name);
  }, [connectRoom, discordReady, displayName]);

  // Players opening the Activity pair with the GM automatically; one attempt per launch so
  // pressing Leave is respected and the lobby's reconnect button restores the connection.
  const discordAutoJoinAttemptedRef = useRef(false);
  useEffect(() => {
    if (!available || !discordActivity || !discordReady || !activityInstanceIdRef.current) return;
    if (discordAutoJoinAttemptedRef.current || role || status !== 'offline') return;
    discordAutoJoinAttemptedRef.current = true;
    joinDiscordActivity().catch(cause => {
      setError(cause instanceof Error ? cause.message : 'Could not join the Discord session.');
    });
  }, [available, discordActivity, discordReady, joinDiscordActivity, role, status]);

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

  const requestCharacterAssignment = useCallback(async (characterId: string) => {
    if (role !== 'player') throw new Error('Only an online player can request a character assignment.');
    if (restrictPlayers) throw new Error('The GM requires character requests through private messages.');
    const action = playerAssignmentActionRef.current;
    const room = roomRef.current;
    if (!action || !room) throw new Error('Join a multiplayer session first.');
    const host = Object.entries(room.getPeers()).find(([, peer]) => peer.roles.includes('admin'));
    if (!host) throw new Error('The GM host is not connected yet.');
    const intent: PlayerCharacterAssignmentIntent = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      characterId,
    };
    if (!validatePlayerCharacterAssignmentIntent(intent)) throw new Error('That character assignment request is not valid.');
    await action.send(intent, { target: host[0] });
  }, [restrictPlayers, role]);

  const pushCampaignCopy = useCallback(async () => {
    if (role !== 'host') throw new Error('Only the GM host can push campaign files.');
    if (!app.loaded) throw new Error('Wait for the campaign to finish loading before pushing its files.');
    const room = roomRef.current;
    const action = replicaPushActionRef.current;
    if (!room || !action) throw new Error('Host a multiplayer session first.');
    const players = Object.entries(room.getPeers()).filter(([, peer]) => !peer.roles.includes('admin'));
    if (!players.length) throw new Error('No players are connected to receive campaign files.');
    const userIds = players.map(([, peer]) => peer.userId).filter((userId): userId is string => !!userId);
    for (const [peerId] of players) {
      autoReplicaPushCountRef.current.delete(peerId);
      autoReplicaPushAtRef.current.delete(peerId);
    }
    setPlayerCampaignCopyStatuses(current => ({
      ...current,
      ...Object.fromEntries(userIds.map(userId => [userId, 'waiting' as const])),
    }));
    setReplicaNonce(value => value + 1);
    try {
      await Promise.all(players.map(([peerId]) => action.send({ refresh: true }, { target: peerId })));
    } catch (cause) {
      setPlayerCampaignCopyStatuses(current => ({
        ...current,
        ...Object.fromEntries(userIds.map(userId => [userId, 'error' as const])),
      }));
      throw cause instanceof Error ? cause : new Error('Could not push campaign files to the connected players.');
    }
  }, [app.loaded, role]);

  const setRestrictPlayers = useCallback((enabled: boolean) => {
    if (!isHostRef.current) return;
    setRestrictPlayersState(enabled);
    settingsStateRef.current?.set({ restrictPlayers: enabled, autoAcceptPlayerSheetEdits: autoAcceptPlayerSheetEditsRef.current }).catch(() => {});
  }, []);

  const setAutoAcceptPlayerSheetEdits = useCallback((enabled: boolean) => {
    if (!isHostRef.current) return;
    autoAcceptPlayerSheetEditsRef.current = enabled;
    setAutoAcceptPlayerSheetEditsState(enabled);
    settingsStateRef.current?.set({ restrictPlayers: restrictPlayersRef.current, autoAcceptPlayerSheetEdits: enabled }).catch(() => {});
  }, []);

  const resolveCharacterEdit = useCallback((editId: string, accepted: boolean) => {
    if (role !== 'host') return;
    const pending = pendingCharacterEditsRef.current.get(editId);
    if (!pending) return;
    pendingCharacterEditsRef.current.delete(editId);
    setPendingCharacterEdits(current => current.filter(item => item.id !== editId));
    const result = accepted
      ? resolvePendingCharacterEditRef.current?.(pending.intent, pending.peerId)
        ?? { id: pending.intent.id, ok: false, message: 'The edit is no longer available.' }
      : { id: pending.intent.id, ok: false, message: 'The GM declined this sheet edit.' };
    intentResultActionRef.current?.send(result, { target: pending.peerId }).catch(() => {});
  }, [role]);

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
      if (typeof window !== 'undefined' && typeof window.alert === 'function') void pipBoyDialog.alert('', message);
    });
    return () => {
      setPlayerPermissionDeniedHandler(null);
      setPlayerPermissions(UNRESTRICTED);
    };
  }, []);

  useEffect(() => subscribeFo3CombatEvents((characterId, event) => {
    if (role !== 'host' || status !== 'hosting') return;
    fo3CombatActionRef.current?.send({ characterId, event }).catch(() => {});
  }), [role, status]);

  const sendDMMessage = useCallback(async (message: string) => {
    if (role !== 'player') throw new Error('Only players can message the DM.');
    const text = message.trim();
    if (!text) throw new Error('Write a message before sending it.');
    if (text.length > 3000) throw new Error('Messages must be 3,000 characters or fewer.');
    const action = requestActionRef.current;
    const room = roomRef.current;
    if (!action || !room) throw new Error('Join a multiplayer session first.');
    const host = Object.entries(room.getPeers()).find(([, peer]) => peer.roles.includes('admin'));
    if (!host) throw new Error('The GM host is not connected yet.');
    const intent: PlayerDMMessageIntent = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      message: text,
      createdAt: Date.now(),
    };
    if (!validatePlayerDMMessage(intent)) throw new Error('That message is not valid.');
    const localMessage: PlayerDMMessage = {
      ...intent, status: 'pending', fromPeerId: selfUserId ?? 'self',
    };
    setRequests(current => [...current, localMessage].slice(-100));
    try {
      await action.send(intent, { target: host[0] });
    } catch (cause) {
      setRequests(current => current.filter(item => item.id !== intent.id));
      throw cause;
    }
  }, [role, selfUserId]);

  const submitTokenMove = useCallback(async (characterId: string, cell: { q: number; r: number }) => {
    if (role !== 'player') throw new Error('Only a player client can move a token.');
    const action = playerMoveActionRef.current;
    const room = roomRef.current;
    if (!action || !room) throw new Error('Join a multiplayer session first.');
    const host = Object.entries(room.getPeers()).find(([, peer]) => peer.roles.includes('admin'));
    if (!host) throw new Error('The GM host is not connected yet.');
    const intent: PlayerTokenMoveIntent = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      characterId,
      cell,
    };
    if (!validatePlayerTokenMove(intent)) throw new Error('That destination is not valid.');
    await action.send(intent, { target: host[0] });
  }, [role]);

  const submitCombatAction = useCallback(async (actionDetails: Omit<PlayerCombatActionIntent, 'id'>) => {
    if (role !== 'player') throw new Error('Only a player client can submit a combat action.');
    const action = playerCombatActionRef.current;
    const room = roomRef.current;
    if (!action || !room) throw new Error('Join a multiplayer session first.');
    const host = Object.entries(room.getPeers()).find(([, peer]) => peer.roles.includes('admin'));
    if (!host) throw new Error('The GM host is not connected yet.');
    const intent: PlayerCombatActionIntent = {
      ...actionDetails,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
    if (!validatePlayerCombatAction(intent)) throw new Error('That combat action is not valid.');
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        pendingCombatActionResultsRef.current.delete(intent.id);
        reject(new Error('The GM did not confirm this combat action. Check the session connection.'));
      }, 12_000);
      pendingCombatActionResultsRef.current.set(intent.id, { resolve, reject, timeout });
      action.send(intent, { target: host[0] }).catch(error => {
        clearTimeout(timeout);
        pendingCombatActionResultsRef.current.delete(intent.id);
        reject(error instanceof Error ? error : new Error('Could not send this combat action.'));
      });
    });
  }, [role]);

  const openMerchantBarter = useCallback((shopId: string, characterId: string, pushToPlayer = false) => {
    if (role !== 'host') return;
    const shop = app.merchantShops.find(item => item.id === shopId);
    const character = app.characters.find(item => item.id === characterId && item.type === 'pc' && !item.inStorage);
    if (!shop || !character) return;
    const session: CampaignBarterSession = {
      id: `barter-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind: 'merchant',
      shopId,
      leftCharacterId: characterId,
      leftOffer: [],
      rightOffer: [],
      leftAccepted: false,
      rightAccepted: false,
    };
    publishBarterSession(session, pushToPlayer);
  }, [app.characters, app.merchantShops, publishBarterSession, role]);

  const openPlayerTrade = useCallback((leftCharacterId: string, rightCharacterId: string) => {
    if (role !== 'host' || !leftCharacterId || !rightCharacterId || leftCharacterId === rightCharacterId) return;
    const bothPc = [leftCharacterId, rightCharacterId].every(id => app.characters.some(character =>
      character.id === id && character.type === 'pc' && !character.inStorage && !character.vehicle));
    if (!bothPc) return;
    publishBarterSession({
      id: `barter-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind: 'player',
      leftCharacterId,
      rightCharacterId,
      leftOffer: [],
      rightOffer: [],
      leftAccepted: false,
      rightAccepted: false,
    });
  }, [app.characters, publishBarterSession, role]);

  const requestPlayerTrade = useCallback(async (partnerCharacterId: string) => {
    if (role !== 'player' || !assignedCharacter) throw new Error('Only an assigned player can request a party trade.');
    await submitCombatAction({
      characterId: assignedCharacter.id,
      kind: 'interact',
      summary: 'Request party trade',
      apCost: 0,
      stage: 'barter',
      barterAction: { type: 'open-player', partnerCharacterId },
    });
  }, [assignedCharacter, role, submitCombatAction]);

  const updateBarterSession = useCallback(async (session: CampaignBarterSession) => {
    if (!isValidBarterSession(session)) throw new Error('That trade offer is invalid.');
    if (role === 'host') {
      publishBarterSession(session, barterBroadcastRef.current);
      return;
    }
    if (role !== 'player' || !assignedCharacter) throw new Error('Join a session and select an assigned character first.');
    await submitCombatAction({
      characterId: assignedCharacter.id,
      kind: 'interact',
      summary: 'Update barter offer',
      apCost: 0,
      stage: 'barter',
      barterAction: { type: 'update', sessionId: session.id, session },
    });
  }, [assignedCharacter, publishBarterSession, role, submitCombatAction]);

  const acceptBarterSession = useCallback(async () => {
    const session = barterSessionRef.current;
    if (!session) return;
    if (role === 'host') {
      if (session.kind !== 'merchant') return;
      const approved = barterBroadcastRef.current
        ? { ...session, rightAccepted: true }
        : { ...session, leftAccepted: true, rightAccepted: true };
      if (approved.leftAccepted && app.completeBarterDeal(approved)) {
        publishBarterSession(null, barterBroadcastRef.current);
      } else {
        publishBarterSession(approved, barterBroadcastRef.current);
      }
      return;
    }
    if (role !== 'player' || !assignedCharacter) return;
    await submitCombatAction({
      characterId: assignedCharacter.id,
      kind: 'interact',
      summary: 'Accept barter offer',
      apCost: 0,
      stage: 'barter',
      barterAction: { type: 'accept', sessionId: session.id },
    });
  }, [app, assignedCharacter, publishBarterSession, role, submitCombatAction]);

  const closeBarterSession = useCallback(() => {
    const session = barterSessionRef.current;
    if (!session) return;
    if (role === 'host') {
      publishBarterSession(null, barterBroadcastRef.current);
      return;
    }
    if (role === 'player' && assignedCharacter) {
      void submitCombatAction({
        characterId: assignedCharacter.id,
        kind: 'interact',
        summary: 'Cancel barter offer',
        apCost: 0,
        stage: 'barter',
        barterAction: { type: 'cancel', sessionId: session.id },
      }).catch(() => setBarterSessionState(null));
    }
  }, [assignedCharacter, publishBarterSession, role, submitCombatAction]);

  const submitPublicDiceRoll = useCallback(async (formula: string) => {
    if (role !== 'player') throw new Error('Only connected players need to request a GM dice roll.');
    const parsed = parseDiceFormula(formula);
    if (!parsed) throw new Error('Enter a valid formula, such as 2d6+3 (maximum 20 dice).');
    const action = publicDiceRollActionRef.current;
    const room = roomRef.current;
    if (!action || !room) throw new Error('Join a multiplayer session before rolling publicly.');
    const host = Object.entries(room.getPeers()).find(([, peer]) => peer.roles.includes('admin'));
    if (!host) throw new Error('The GM host is not connected yet.');
    const request: PublicDiceRollRequest = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      formula: parsed.notation,
    };
    if (!isPublicDiceRollRequest(request)) throw new Error('That public dice roll is not valid.');
    return new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(() => {
        pendingPublicDiceRollsRef.current.delete(request.id);
        reject(new Error('The GM did not confirm the roll. Check the session connection.'));
      }, 12_000);
      pendingPublicDiceRollsRef.current.set(request.id, { resolve, reject, timeout });
      action.send(request, { target: host[0] }).catch(cause => {
        const pending = pendingPublicDiceRollsRef.current.get(request.id);
        if (!pending) return;
        clearTimeout(pending.timeout);
        pendingPublicDiceRollsRef.current.delete(request.id);
        reject(cause instanceof Error ? cause : new Error('Could not send this roll to the GM.'));
      });
    });
  }, [role]);

  const uploadAppearanceAsset = useCallback(async (characterId: string, data: string) => {
    if (role !== 'player') throw new Error('Only a player client can upload character artwork.');
    const sync = boardSyncRef.current;
    if (!sync) throw new Error('Join a multiplayer session first.');
    return sync.uploadAsset(characterId, data);
  }, [role]);
  const uploadAppearanceImage = uploadAppearanceAsset;

  const submitAppearanceUpdate = useCallback(async (update: Omit<PlayerAppearanceUpdateIntent, 'id'>) => {
    if (role !== 'player') throw new Error('Only a player client can submit appearance changes.');
    const action = playerAppearanceActionRef.current;
    const room = roomRef.current;
    if (!action || !room) throw new Error('Join a multiplayer session first.');
    const host = Object.entries(room.getPeers()).find(([, peer]) => peer.roles.includes('admin'));
    if (!host) throw new Error('The GM host is not connected yet.');
    const intent: PlayerAppearanceUpdateIntent = {
      ...update,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
    if (!validatePlayerAppearanceUpdate(intent)) throw new Error('That appearance update is not valid.');
    await action.send(intent, { target: host[0] });
  }, [role]);

  const submitPlayerCharacterEdit = useCallback(async (edit: Omit<PlayerCharacterEditIntent, 'id'>) => {
    if (role !== 'player') throw new Error('Only a connected player can submit a character sheet.');
    if (edit.create ? !!assignedCharacter : !assignedCharacter || assignedCharacter.id !== edit.characterId) {
      throw new Error('The GM has not assigned that character to your account.');
    }
    const action = playerCharacterEditActionRef.current;
    const room = roomRef.current;
    if (!action || !room) throw new Error('Join a multiplayer session first.');
    const host = Object.entries(room.getPeers()).find(([, peer]) => peer.roles.includes('admin'));
    if (!host) throw new Error('The GM host is not connected yet.');
    const intent: PlayerCharacterEditIntent = {
      ...edit,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
    if (!validatePlayerCharacterEdit(intent)) throw new Error('That character sheet edit is not valid.');
    if (jsonUtf8ByteLength(intent) <= MAX_MULTIPLAYER_PACKET_BYTES) {
      await action.send(intent, { target: host[0] });
      return;
    }
    const chunkAction = playerCharacterEditChunkActionRef.current;
    if (!chunkAction) throw new Error('This session cannot transfer a large character edit.');
    const transferId = `character-edit-${(++playerCharacterEditTransferSequenceRef.current).toString(36)}`;
    const chunks = splitIntoWireChunks(transferId, JSON.stringify(intent));
    for (const chunk of chunks) await chunkAction.send(chunk, { target: host[0] });
  }, [role, assignedCharacter]);

  const searchFo3Catalog = useCallback(async (
    characterId: string,
    type: Fo3RecordType,
    query: string,
  ): Promise<Fo3Record[]> => {
    if (role !== 'player') throw new Error('Only a player client can search the GM catalog.');
    const action = fo3CatalogSearchActionRef.current;
    const room = roomRef.current;
    if (!action || !room) throw new Error('Join a multiplayer session first.');
    const host = Object.entries(room.getPeers()).find(([, peer]) => peer.roles.includes('admin'));
    if (!host) throw new Error('The GM host is not connected yet.');
    const request: Fo3CatalogSearchRequest = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      characterId,
      type,
      query: query.slice(0, 80),
    };
    if (!isFo3CatalogSearchRequest(request)) throw new Error('That catalog search is not valid.');
    return new Promise<Fo3Record[]>((resolve, reject) => {
      const timeout = setTimeout(() => {
        fo3SearchRequestsRef.current.delete(request.id);
        reject(new Error('The GM catalog search timed out.'));
      }, 10_000);
      fo3SearchRequestsRef.current.set(request.id, { resolve, reject, timeout });
      action.send(request, { target: host[0] }).catch(cause => {
        clearTimeout(timeout);
        fo3SearchRequestsRef.current.delete(request.id);
        reject(cause instanceof Error ? cause : new Error('The GM catalog search could not be sent.'));
      });
    });
  }, [role]);

  const requestCombatVisualizer = useCallback(() => {
    setCombatVisualizerRequested(true);
    router.navigate('/(tabs)');
  }, []);
  const consumeCombatVisualizerRequest = useCallback(() => setCombatVisualizerRequested(false), []);

  const respondToDMMessage = useCallback((messageId: string, status: 'confirmed' | 'denied', comment: string) => {
    if (role !== 'host') return;
    const message = requests.find(item => item.id === messageId && item.status === 'pending');
    if (!message || comment.length > 1000) return;
    const response: PlayerDMResponseIntent = { messageId, status, comment: comment.trim() };
    if (!validatePlayerDMResponse(response)) return;
    setRequests(current => current.map(item => item.id === messageId
      ? { ...item, status, dmComment: response.comment }
      : item));
    responseActionRef.current?.send(response, { target: message.fromPeerId }).catch(() => {});
  }, [requests, role]);

  const currentReplica = useMemo(
    () => buildReplica(app as unknown as Record<string, unknown>),
    [app],
  );
  useEffect(() => {
    if (role !== 'host' || status !== 'hosting' || !app.loaded) return undefined;
    const timer = setTimeout(() => {
      const state = characterArtworkStateRef.current;
      const next = buildCharacterArtworkSnapshot(app.characters);
      if (!sameCharacterArtworkSnapshot(lastCharacterArtworkRef.current, next)) {
        lastCharacterArtworkRef.current = next;
        if (state) void state.set(next);
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [role, status, app.loaded, app.characters]);

  useEffect(() => {
    if (role !== 'host' || status !== 'hosting' || !app.loaded) return undefined;
    const timer = setTimeout(() => {
      const previous = hostReplicaBaselineRef.current;
      if (!previous) {
        hostReplicaBaselineRef.current = currentReplica;
        hostReplicaRevisionRef.current = Math.max(1, hostReplicaRevisionRef.current);
        return;
      }
      const delta = computeReplicaDelta(previous, currentReplica, hostReplicaRevisionRef.current);
      if (!delta) return;
      hostReplicaBaselineRef.current = currentReplica;
      hostReplicaRevisionRef.current = delta.revision;
      const room = roomRef.current;
      if (!room) return;
      for (const [peerId, peer] of Object.entries(room.getPeers())) {
        if (peer.roles.includes('admin')) continue;
        replicaDeltaActionRef.current?.send(delta, { target: peerId }).catch(() => {});
        const previousPending = pendingReplicaAckRef.current.get(peerId);
        if (previousPending) clearTimeout(previousPending.timer);
        const timer = setTimeout(() => {
          pendingReplicaAckRef.current.delete(peerId);
          const currentPeer = roomRef.current?.getPeers()[peerId];
          const receivedRevision = replicaAckRevisionRef.current.get(peerId) ?? 0;
          if (currentPeer && receivedRevision < delta.revision) {
            replicaPushActionRef.current?.send({ refresh: true }, { target: peerId }).catch(() => {});
          }
        }, 2500);
        pendingReplicaAckRef.current.set(peerId, { revision: delta.revision, timer });
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [role, status, app.loaded, currentReplica, replicaNonce]);

  const publicRadioTrack = useMemo(() => radio.currentTrack
    ? { title: radio.currentTrack.title, artist: radio.currentTrack.artist, file: radio.currentTrack.file }
    : null, [radio.currentTrack]);
  const privateDMHistory = visibleDMHistory(requests, role, selfUserId);

  useEffect(() => {
    if (role !== 'host' || status !== 'hosting' || !app.loaded) return;
    const state = snapshotStateRef.current;
    if (!state) return;
    const next = buildSessionSnapshot(app, publicRadioTrack);
    setSnapshot(next);
    state.set(next).catch(cause => setError(cause instanceof Error ? cause.message : 'Could not sync campaign state.'));
  }, [
    role, status, app.loaded, app.campaignName, app.currentRound, app.combatActive,
    app.vehicleMovesOnDriverTurn, app.activeEntryId,
    app.initiativeEntries, app.characters, app.tacticalMaps, app.activeTacticalMapId, app.combatLogEntries,
    app.allWeapons, app.allArmor, publicRadioTrack,
  ]);

  useEffect(() => {
    if (role !== 'host' || status !== 'hosting' || !app.loaded) return;
    let active = true;
    const publishRadioState = async () => {
      const state = radioSyncStateRef.current;
      const track = radio.currentTrack;
      let audioDataUri: string | undefined;
      if (track && !track.bundled) audioDataUri = await radio.getCurrentTrackDataUri();
      if (!active || radioSyncStateRef.current !== state || !state) return;
      const now = Date.now();
      const broadcast: VaultRadioBroadcastState = {
        sentAt: now,
        isPlaying: radio.isRadioPlaying,
        activeStationId: app.activeRadioStationId,
        activeTrackId: track?.id ?? null,
        track: track ? {
          id: track.id,
          file: track.file,
          title: track.title,
          artist: track.artist,
          ...(track.bundled ? { bundled: true as const } : {}),
          ...(track.audioSource?.startsWith('http') ? { audioSource: track.audioSource } : {}),
        } : null,
        trackStartedAtTimestamp: track && radio.isRadioPlaying
          ? now - Math.max(0, radio.playbackOffset) * 1000
          : null,
        elapsedOffsetSeconds: Math.max(0, radio.playbackOffset),
        ...(audioDataUri ? { audioDataUri } : {}),
      };
      await state.set(broadcast);
    };
    void publishRadioState();
    const timer = setInterval(() => { void publishRadioState(); }, 1500);
    return () => { active = false; clearInterval(timer); };
  }, [
    role, status, app.loaded, app.activeRadioStationId, radio.currentTrack,
    radio.isRadioPlaying, radio.playbackOffset, radio.getCurrentTrackDataUri,
  ]);

  useEffect(() => {
    if (role !== 'host' || status !== 'hosting' || !app.loaded) return undefined;
    const map = app.tacticalMaps.find(item => item.id === app.activeTacticalMapId);
    const fogSyncSignature = map ? JSON.stringify({
      mapId: map.id,
      enabled: map.board.fogOfWarEnabled === true,
      explored: map.board.exploredCells ?? [],
      revealed: map.board.fogRevealedCells ?? [],
      hidden: map.board.fogHiddenCells ?? [],
    }) : 'no-active-map';
    const lastFogSync = lastFogBoardSyncRef.current;
    const fogThrottleDelay = lastFogSync && lastFogSync.signature !== fogSyncSignature
      ? Math.max(0, 250 - (Date.now() - lastFogSync.at))
      : 0;
    const timer = setTimeout(() => {
      const sync = boardSyncRef.current;
      if (!sync) return;
      const visibleTokenIds = map?.board.fogOfWarEnabled === true
        ? computeBoardFogState(map.board, app.characters).visibleTokenIds
        : null;
      const observation: SyncObservation = {
        characters: app.characters
          .filter(character => !visibleTokenIds || visibleTokenIds.has(character.id))
          .map(character => ({
          id: character.id, type: character.type, hp: character.currentHp, maxHp: character.maxHp, position: character.position,
        })),
        tokens: (map?.board.tokens ?? [])
          .filter(token => !visibleTokenIds || visibleTokenIds.has(token.characterId))
          .map(token => ({ characterId: token.characterId, q: token.q, r: token.r })),
        log: app.combatLogEntries.slice(-80)
          .filter(entry => !visibleTokenIds
            || ((!entry.attackerId || visibleTokenIds.has(entry.attackerId))
              && (!entry.defenderId || visibleTokenIds.has(entry.defenderId))))
          .map(entry => ({
          id: entry.id, kind: entry.kind, attackerId: entry.attackerId, defenderId: entry.defenderId,
        })),
      };
      sync.push(map ? { map, library: app.obstacleLibrary.items, characters: app.characters } : null, observation);
      lastFogBoardSyncRef.current = { signature: fogSyncSignature, at: Date.now() };
    }, Math.max(80, fogThrottleDelay));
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
  const playerReplicaActive = role === 'player' && status === 'connected';
  useEffect(() => {
    if (!playerReplicaActive) {
      setReplicaUploader(null);
      publishReplica({ type: 'exit' });
      return undefined;
    }
    setReplicaUploader(patch => {
      const directAction = playerPatchActionRef.current;
      if (!directAction) return;
      if (jsonUtf8ByteLength(patch) <= MAX_MULTIPLAYER_PACKET_BYTES) {
        directAction.send(patch).catch(() => {});
        return;
      }
      const chunkAction = playerPatchChunkActionRef.current;
      if (!chunkAction) return;
      const patchKey = patch.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'state';
      const transferId = `patch-${patchKey}-${(++playerPatchTransferSequenceRef.current).toString(36)}`;
      let chunks: WireChunk[];
      try {
        const serialized = JSON.stringify(patch);
        if (jsonUtf8ByteLength(serialized) > MAX_REPLICA_TRANSFER_BYTES) return;
        chunks = splitIntoWireChunks(transferId, serialized);
      } catch {
        return;
      }
      void (async () => {
        for (const chunk of chunks) await chunkAction.send(chunk).catch(() => {});
      })();
    });
    setReplicaEndTurn(() => {
      // Let any pending state patch reach the host first.
      setTimeout(() => { endTurnActionRef.current?.send({ id: String(Date.now()) }).catch(() => {}); }, 200);
    });
    return () => {
      setReplicaUploader(null);
      setReplicaEndTurn(null);
      publishReplica({ type: 'exit' });
    };
  }, [playerReplicaActive]);
  useEffect(() => {
    if (!playerReplicaActive || !replicaData) return;
    const characters = mergeCharacterArtworkSnapshot(
      replicaData.characters as Character[],
      characterArtwork,
    );
    publishReplica({
      type: 'data',
      data: { ...replicaData, characters },
      board: syncedBoard
        ? { mapId: syncedBoard.mapId, mapName: syncedBoard.mapName, board: syncedBoard.board, library: syncedBoard.library }
        : null,
    });
  }, [playerReplicaActive, replicaData, syncedBoard, characterArtwork]);

  const subscribeSyncEvents = useCallback((listener: (events: SyncEvent[]) => void) => {
    syncListenersRef.current.add(listener);
    return () => { syncListenersRef.current.delete(listener); };
  }, []);

  useEffect(() => {
    if (role !== 'host' || !snapshot) return;
    const room = roomRef.current;
    const action = sheetActionRef.current;
    const chunkAction = sheetChunkActionRef.current;
    if (!room || !action) return;
    const allPeers = room.getPeers();
    for (const [peerId, peer] of Object.entries(allPeers)) {
      if (peer.roles.includes('admin')) continue;
      const characterId = assignments[peer.userId];
      const character = characterId ? app.characters.find(item => item.id === characterId) : undefined;
      const sheet = character ? buildAssignedCharacterSheet(character, app) : null;
      const packet = { character: sheet };
      if (jsonUtf8ByteLength(packet) <= MAX_MULTIPLAYER_PACKET_BYTES) {
        action.send(packet, { target: peerId }).catch(() => {});
      } else if (chunkAction) {
        const transferId = `assigned-sheet-${(++sheetTransferSequenceRef.current).toString(36)}`;
        try {
          const chunks = splitIntoWireChunks(transferId, JSON.stringify(packet));
          void (async () => {
            for (const chunk of chunks) await chunkAction.send(chunk, { target: peerId }).catch(() => {});
          })();
        } catch { /* oversized sheets are not sent as an invalid packet */ }
      }
    }
  }, [role, snapshot, assignments, peers, app.characters, app.allWeapons, app.allArmor, app.customPerks]);

  const publishLiveCombat = useCallback((next: Omit<LiveCombatState, 'seq' | 'sentAt'> | null) => {
    if (!isHostRef.current && !roomRef.current) return;
    if (liveCombatTimerRef.current) clearTimeout(liveCombatTimerRef.current);
    liveCombatTimerRef.current = setTimeout(() => {
      liveCombatTimerRef.current = null;
      const fingerprint = JSON.stringify(next);
      if (fingerprint === liveCombatLastRef.current) return;
      liveCombatLastRef.current = fingerprint;
      const payload = next ? { ...EMPTY_LIVE_COMBAT, ...next, seq: ++liveCombatSeqRef.current, sentAt: Date.now() } : null;
       if (isHostRef.current) {
        if (!payload || !payload.attackerId) {
          const previousActorId = hostLiveCombatActorRef.current;
          if (previousActorId) {
            const sessions = { ...liveCombatSessionsRef.current };
            delete sessions[previousActorId];
            liveCombatSessionsRef.current = sessions;
            setLiveCombatSessions(sessions);
            setLiveCombat(Object.values(sessions).sort((a, b) => b.sentAt - a.sentAt)[0] ?? null);
            liveCombatStateRef.current?.set(sessions).catch(() => {});
            hostLiveCombatActorRef.current = null;
          }
          return;
        }
        const sessions = { ...liveCombatSessionsRef.current };
        if (hostLiveCombatActorRef.current && hostLiveCombatActorRef.current !== payload.attackerId) {
          delete sessions[hostLiveCombatActorRef.current];
        }
        hostLiveCombatActorRef.current = payload.attackerId;
        sessions[payload.attackerId] = payload;
        liveCombatSessionsRef.current = sessions;
        setLiveCombatSessions(sessions);
        setLiveCombat(payload);
        liveCombatStateRef.current?.set(sessions).catch(() => {});
        return;
      }
      const userId = selfUserIdRef.current;
      const assignedId = userId ? assignmentsRef.current[userId] : undefined;
      if (!payload || !assignedId || payload.attackerId !== assignedId) return;
      liveCombatActionRef.current?.send(payload).catch(() => {});
    }, 80);
  }, []);

  const publishAim = useCallback((aim: AimLine | null) => {
    if (!aim) return;
    const fingerprint = JSON.stringify(aim);
    if (fingerprint === aimLastRef.current.get(aim.attackerId)) return;
    aimLastRef.current.set(aim.attackerId, fingerprint);
    setRelayedAims(current => ({ ...current, [aim.attackerId]: aim }));
    if (!isHostRef.current) {
      aimActionRef.current?.send(aim).catch(() => {});
      return;
    }
    const room = roomRef.current;
    if (!room) return;
    for (const [peerId, peer] of Object.entries(room.getPeers())) {
      if (peer.roles.includes('admin')) continue;
      aimActionRef.current?.send(aim, { target: peerId }).catch(() => {});
    }
  }, []);

  const emitCombatFxEvent = useCallback((event: CombatFxEvent) => {
    if (!isCombatFxEvent(event) || seenCombatFxIdsRef.current.has(event.id)) return;
    seenCombatFxIdsRef.current.add(event.id);
    if (seenCombatFxIdsRef.current.size > 1200) {
      const oldest = seenCombatFxIdsRef.current.values().next().value;
      if (oldest) seenCombatFxIdsRef.current.delete(oldest);
    }
    setCombatFxEvents(current => [...current, event].slice(-100));
    const action = combatFxActionRef.current;
    const room = roomRef.current;
    if (!action || !room) return;
    if (isHostRef.current) {
      action.send(event).catch(() => {});
      return;
    }
    if (role !== 'player') return;
    const pending = { timer: null as ReturnType<typeof setTimeout> | null };
    pendingCombatFxRetriesRef.current.set(event.id, pending);
    const sendAttempt = (attempt: number) => {
      if (!pendingCombatFxRetriesRef.current.has(event.id)) return;
      const currentRoom = roomRef.current;
      const currentAction = combatFxActionRef.current;
      const host = currentRoom
        ? Object.entries(currentRoom.getPeers()).find(([, peer]) => peer.roles.includes('admin'))
        : undefined;
      if (host && currentAction) currentAction.send(event, { target: host[0] }).catch(() => {});
      if (attempt < 3) {
        pending.timer = setTimeout(() => sendAttempt(attempt + 1), [300, 600, 1_000][attempt]);
      } else {
        pending.timer = setTimeout(() => pendingCombatFxRetriesRef.current.delete(event.id), 1_200);
      }
    };
    sendAttempt(0);
  }, [role]);
  const remoteAims = useMemo<AimLine[]>(() => {
    const aims = Object.values(relayedAims).filter(aim => !!aim.defenderId);
    const live = role === 'player'
      ? Object.values(liveCombatSessions).flatMap(state => state.attackerId && state.defenderId
        ? [{ attackerId: state.attackerId, defenderId: state.defenderId }]
        : [])
      : [];
    return [...new Map([...aims, ...live].map(aim => [aim.attackerId, aim])).values()];
  }, [role, relayedAims, liveCombatSessions]);
  const openLobby = useCallback(() => { router.navigate('/(tabs)/multiplayer'); }, []);
  const closeLobby = useCallback(() => { setLobbyOpen(false); }, []);
  const value: MultiplayerContextValue = {
    available, status, role, error, roomCode, shareUrl, peers, discordActivity, discordReady,
    discordActivityError: discordInviteError ?? discordPresenceError, discordChannelId, discordConfigMissing,
     discordParticipants, discordCurrentUserName, snapshot, liveCombat,
     liveCombatSessions: Object.values(liveCombatSessions).sort((a, b) => b.sentAt - a.sentAt),
      publishLiveCombat, syncedBoard, characterArtwork, replicaReady: role === 'player' && !!replicaData && !!syncedBoard, replicaStatus: { campaignCopy: !!replicaData, board: !!syncedBoard, error: replicaTransferError }, playerCampaignCopyStatuses, remoteAims, publishAim, syncProgress, subscribeSyncEvents, assignedCharacter, barterSession, openMerchantBarter, openPlayerTrade, requestPlayerTrade, updateBarterSession, acceptBarterSession, closeBarterSession, dmMessages: privateDMHistory, assignments, selfUserId, displayName, passphrase, lastSession,
    restrictPlayers, playerControlsRestricted: playerControlsRestricted(role, restrictPlayers),
    autoAcceptPlayerSheetEdits, pendingCharacterEdits: pendingCharacterEdits.map(({ intent: _intent, ...item }) => item),
    setRestrictPlayers, setAutoAcceptPlayerSheetEdits, resolveCharacterEdit, submitPlayerCharacterEdit,
    playerForCharacter, voiceUnavailable, lobbyOpen, openLobby, closeLobby,
     hostSession, joinDiscordActivity, openDiscordInvite, joinSession, leaveSession, setDisplayName, setDiscordIdentity, assignCharacter, requestCharacterAssignment, pushCampaignCopy, sendDMMessage,
     submitTokenMove, submitCombatAction, submitPublicDiceRoll, uploadAppearanceImage, uploadAppearanceAsset, submitAppearanceUpdate, searchFo3Catalog, intentResult,
    requestCombatVisualizer, consumeCombatVisualizerRequest,
    combatVisualizerRequested, combatFxEvents, emitCombatFxEvent, respondToDMMessage,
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
