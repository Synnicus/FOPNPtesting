import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import BoardCanvas from '@/components/tactical/BoardCanvas';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import { useApp } from '@/context/AppContext';
import {
  getSuppressedCombatFxEchoRetryCountForTest,
  setCombatFxEchoSuppressedForTest,
  useOptionalMultiplayer,
} from '@/context/MultiplayerContext';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { createTacticalBoard, makeBoardToken } from '@/data/tacticalBoard';
import { hydrateSyncCharacter } from '@/data/multiplayerSync';
import {
  createBoardRangedMotionAnimationsFromEvents,
  type BoardCombatMotionFrame,
  type BoardShotRenderFrame,
  type BoardShotAnimation,
} from '@/data/combatShotVisuals';
import type { CombatFxEvent } from '@/data/combatFx';

const GM_CHARACTER_ID = 'combat-sync-gm';
const PLAYER_CHARACTER_ID = 'combat-sync-player';

type BoardMode = '2D' | '3D';
type TestWindow = Window & {
  __combatMultiplayerSyncTest?: {
    startHost: (passphrase: string) => Promise<void>;
    startPlayer: (passphrase: string) => Promise<void>;
    disconnect: () => Promise<void>;
    suppressHostEcho: (eventId: string, suppressed: boolean) => void;
    hostEchoRetryCount: (eventId: string) => number;
    assignPlayer: () => boolean;
    setMode: (mode: BoardMode) => void;
    emitAttack: (input: { id: string; attacker: 'gm' | 'player'; hits: boolean[]; startedAt: number }) => void;
    state: () => {
      role: string | null;
      status: string;
      error: string | null;
      peers: { userId: string; roles: string[] }[];
      assignedCharacterId: string | null;
      eventIds: { id: string; outcome?: string; hit?: boolean; hits?: boolean[] }[];
      hasBoard: boolean;
      mode: BoardMode;
    };
  };
  __combatMultiplayerSyncShotFrames?: readonly BoardShotRenderFrame[];
  __combatMultiplayerSyncShotHistory?: { at: number; frames: readonly BoardShotRenderFrame[] }[];
  __combatMultiplayerSyncMotionFrames?: readonly BoardCombatMotionFrame[];
  __combatMultiplayerSyncMotionHistory?: { at: number; frames: readonly BoardCombatMotionFrame[] }[];
  __combatMultiplayerSyncMotionInputs?: {
    id: string; attackerId: string; defenderId: string; hit: boolean; startedAt: number; delayMs: number; travelMs: number;
  }[];
};

function makeTestCharacter(id: string, name: string) {
  const premade = PREMADE_CHARACTERS[0];
  if (!premade) throw new Error('The multiplayer sync test needs a premade character.');
  return { ...createCharacterFromPremade(premade, id), name };
}

export default function CombatMultiplayerSyncTestScreen() {
  const app = useApp();
  const multiplayer = useOptionalMultiplayer();
  const seeded = useRef(false);
  const [mode, setMode] = useState<BoardMode>('2D');
  const multiplayerRef = useRef(multiplayer);
  multiplayerRef.current = multiplayer;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const centerRef = useRef<{ q: number; r: number }>({ q: 3, r: 3 });
  const onShotFrame = useCallback((frames: readonly BoardShotRenderFrame[]) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const testWindow = window as TestWindow;
      testWindow.__combatMultiplayerSyncShotFrames = frames;
      const history = testWindow.__combatMultiplayerSyncShotHistory ?? [];
      history.push({ at: Date.now(), frames });
      if (history.length > 10_000) history.splice(0, history.length - 10_000);
      testWindow.__combatMultiplayerSyncShotHistory = history;
    }
  }, []);
  const onCombatMotionFrame = useCallback((frames: readonly BoardCombatMotionFrame[]) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const testWindow = window as TestWindow;
      testWindow.__combatMultiplayerSyncMotionFrames = frames;
      const history = testWindow.__combatMultiplayerSyncMotionHistory ?? [];
      history.push({ at: Date.now(), frames });
      if (history.length > 10_000) history.splice(0, history.length - 10_000);
      testWindow.__combatMultiplayerSyncMotionHistory = history;
    }
  }, []);

  useEffect(() => {
    if (!app.loaded || seeded.current) return;
    seeded.current = true;
    const characterIds = new Set(app.characters.map(character => character.id));
    if (!characterIds.has(GM_CHARACTER_ID)) app.addCharacter(makeTestCharacter(GM_CHARACTER_ID, 'Sync Test GM'));
    if (!characterIds.has(PLAYER_CHARACTER_ID)) app.addCharacter(makeTestCharacter(PLAYER_CHARACTER_ID, 'Sync Test Player'));
    app.updateTacticalBoard(() => ({
      ...createTacticalBoard(),
      columns: 10,
      rows: 10,
      tokens: [
        makeBoardToken(GM_CHARACTER_ID, { q: 2, r: 3 }),
        { ...makeBoardToken(PLAYER_CHARACTER_ID, { q: 6, r: 3 }), facing: 90 },
      ],
    }));
  }, [app.loaded]);

  const board = multiplayer?.role === 'player'
    ? multiplayer.syncedBoard?.board ?? null
    : app.tacticalBoard;
  const characters = useMemo(() => {
    if (multiplayer?.role === 'player') {
      return (multiplayer.syncedBoard?.characters ?? []).map(character => hydrateSyncCharacter(character));
    }
    return app.characters;
  }, [app.characters, multiplayer?.role, multiplayer?.syncedBoard?.characters]);
  const events = multiplayer?.combatFxEvents ?? [];
  const shotAnimations = useMemo<BoardShotAnimation[]>(() => events.flatMap(event => {
    const motion = event.motion;
    if (motion?.kind !== 'ranged' || !event.attackerTokenId || !event.targetTokenId) return [];
    return motion.hits.map((hit, index) => ({
      id: `${event.id}-${index}`,
      attackerId: event.attackerTokenId!,
      defenderId: event.targetTokenId!,
      from: motion.from,
      to: motion.to,
      kind: motion.projectileKind,
      color: motion.color,
      hit,
      startedAt: motion.startedAt,
      delayMs: motion.delayMs + index * 70,
      travelMs: motion.travelMs,
      holdMs: hit && motion.projectileKind === 'laser' ? 1_000 : 0,
    }));
  }), [events]);
  const rangedMotionAnimations = useMemo(
    () => createBoardRangedMotionAnimationsFromEvents(events),
    [events],
  );
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    (window as TestWindow).__combatMultiplayerSyncMotionInputs = rangedMotionAnimations.map(animation => ({
      id: animation.id,
      attackerId: animation.attackerId,
      defenderId: animation.defenderId,
      hit: animation.hit,
      startedAt: animation.startedAt,
      delayMs: animation.delayMs,
      travelMs: animation.travelMs,
    }));
  }
  const obstacleLibrary = useMemo(() => ({ items: [], removedPresetIds: [], removedItemIds: [] }), []);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const testWindow = window as TestWindow;
    testWindow.__combatMultiplayerSyncTest = {
      startHost: passphrase => multiplayerRef.current?.hostSession('Sync Test GM', passphrase) ?? Promise.reject(new Error('Multiplayer context is unavailable.')),
      startPlayer: passphrase => multiplayerRef.current?.joinSession(passphrase, 'Sync Test Player') ?? Promise.reject(new Error('Multiplayer context is unavailable.')),
      disconnect: () => multiplayerRef.current?.leaveSession() ?? Promise.reject(new Error('Multiplayer context is unavailable.')),
      suppressHostEcho: (eventId, suppressed) => setCombatFxEchoSuppressedForTest(eventId, suppressed),
      hostEchoRetryCount: eventId => getSuppressedCombatFxEchoRetryCountForTest(eventId),
      assignPlayer: () => {
        const context = multiplayerRef.current;
        const peer = context?.peers.find(candidate => !candidate.roles.includes('admin'));
        if (!peer) return false;
        context?.assignCharacter(peer.userId, PLAYER_CHARACTER_ID);
        return true;
      },
      setMode,
      emitAttack: ({ id, attacker, hits, startedAt }) => {
        const context = multiplayerRef.current;
        if (!context) throw new Error('Multiplayer context is unavailable.');
        const isPlayerAttacking = attacker === 'player';
        const event: CombatFxEvent = {
          id,
          createdAt: startedAt,
          kind: 'attack',
          attackerTokenId: isPlayerAttacking ? PLAYER_CHARACTER_ID : GM_CHARACTER_ID,
          targetTokenId: isPlayerAttacking ? GM_CHARACTER_ID : PLAYER_CHARACTER_ID,
          ...(hits.length === 1 ? { outcome: hits[0] ? 'hit' : 'miss' } : {}),
          motion: {
            kind: 'ranged',
            from: isPlayerAttacking ? { q: 6, r: 3 } : { q: 2, r: 3 },
            to: isPlayerAttacking ? { q: 2, r: 3 } : { q: 6, r: 3 },
            projectileKind: 'ballistic',
            color: '#f4d23c',
            hits,
            startedAt,
            delayMs: 0,
            travelMs: 520,
          },
        };
        context.emitCombatFxEvent(event);
      },
      state: () => ({
        role: multiplayerRef.current?.role ?? null,
        status: multiplayerRef.current?.status ?? 'offline',
        error: multiplayerRef.current?.error ?? null,
        peers: multiplayerRef.current?.peers.map(peer => ({ userId: peer.userId, roles: peer.roles })) ?? [],
        assignedCharacterId: multiplayerRef.current?.assignedCharacter?.id ?? null,
        eventIds: (multiplayerRef.current?.combatFxEvents ?? []).map(event => ({
          id: event.id,
          outcome: event.outcome,
          hit: event.motion?.kind === 'ranged' ? event.motion.hits[0] : undefined,
          hits: event.motion?.kind === 'ranged' ? [...event.motion.hits] : undefined,
        })),
        hasBoard: !!multiplayerRef.current?.syncedBoard,
        mode: modeRef.current,
      }),
    };
    return () => {
      delete testWindow.__combatMultiplayerSyncTest;
      delete testWindow.__combatMultiplayerSyncShotFrames;
      delete testWindow.__combatMultiplayerSyncShotHistory;
      delete testWindow.__combatMultiplayerSyncMotionFrames;
      delete testWindow.__combatMultiplayerSyncMotionHistory;
      delete testWindow.__combatMultiplayerSyncMotionInputs;
    };
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: '#111318' }}>
      <View style={{ padding: 8, gap: 3 }}>
        <Text testID="combat-sync-test-status" style={{ color: '#f4f4f5', fontSize: 12 }}>
          {multiplayer?.role ?? 'offline'} · {multiplayer?.status ?? 'offline'} · {mode}
        </Text>
        <Text testID="combat-sync-test-board" style={{ color: '#a1a1aa', fontSize: 10 }}>
          {board ? `board ready · ${characters.length} characters` : 'waiting for shared board'}
        </Text>
        <Text testID="combat-sync-test-events" style={{ color: '#a1a1aa', fontSize: 9 }}>
          {events.map(event => `${event.id}:${event.outcome ?? 'none'}`).join(' | ')}
        </Text>
      </View>
      <View testID="combat-sync-test-board-viewport" style={{ flex: 1, minHeight: 0 }}>
        {board ? mode === '2D' ? (
          <BoardCanvas
            board={board}
            characters={characters}
            obstacleLibrary={obstacleLibrary}
            selectedId={null}
            attackerId={null}
            defenderId={null}
            activeId={null}
            shotAnimations={shotAnimations}
            rangedMotionAnimations={rangedMotionAnimations}
            onShotFrame={onShotFrame}
            dragEnabled={false}
            cameraControlsEnabled
            centerRef={centerRef}
            onTap={() => {}}
            onDrop={() => {}}
          />
        ) : (
          <Board3DCanvas
            board={board}
            characters={characters}
            obstacleLibrary={obstacleLibrary}
            selectedId={null}
            attackerId={null}
            defenderId={null}
            activeId={null}
            shotAnimations={shotAnimations}
            rangedMotionAnimations={rangedMotionAnimations}
            onShotFrame={onShotFrame}
            onCombatMotionFrame={onCombatMotionFrame}
            dragEnabled={false}
            cameraControlsEnabled
            centerRef={centerRef}
            panMode={false}
            onTap={() => {}}
            onDrop={() => {}}
            onFallback={() => setMode('2D')}
          />
        ) : null}
      </View>
    </View>
  );
}
