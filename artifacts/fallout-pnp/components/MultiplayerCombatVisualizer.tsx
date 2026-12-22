import { pipBoyDialog } from '@/data/pipBoyDialogService';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as Touch } from '@/components/LocalizedText';
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import { useApp } from '@/context/AppContext';
import type { Character } from '@/context/types';
import { previewFreeWalking, type BoardCell } from '@/data/tacticalBoard';
import { useFo3Assets } from '@/hooks/useFo3Assets';
import BoardCanvas, { type BoardCanvasHandle, type BoardHit } from '@/components/tactical/BoardCanvas';
import Board3DCanvas from '@/components/tactical/Board3DCanvas';
import Fo3CharacterCreatorModal from '@/components/tactical/Fo3CharacterCreatorModal';
import { pickBoardImage } from '@/components/tactical/boardAssets';
import type { Fo3Appearance } from '@/context/types';
import { hydrateSyncCharacter } from '@/data/multiplayerSync';
import type { Fo3Record, Fo3RecordType } from '@/data/fo3/esm';
import { createCombatFloatingText } from '@/data/combatFx';
import {
  createBoardRangedMotionAnimationsFromEvents,
  type BoardMeleeAnimation,
  type BoardShotAnimation,
} from '@/data/combatShotVisuals';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function MultiplayerCombatVisualizer({ visible, onClose }: Props) {
  const c = useColors();
  const m = useOptionalMultiplayer();
  const app = useApp();
  const fo3AssetsActive = useFo3Assets();
  const initialCenter = useRef<BoardCell>({ q: 0, r: 0 });
  const canvas = useRef<BoardCanvasHandle | null>(null);
  const previousActiveIdRef = useRef<string | null>(null);
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const [selectedId, setSelectedId] = useState<string | null>(m?.assignedCharacter?.id ?? null);
  const [actionKind, setActionKind] = useState<'attack' | 'reload' | 'use-item' | 'interact'>('attack');
  const [actionSummary, setActionSummary] = useState('Attack');
  const [apCost, setApCost] = useState('1');
  const [sending, setSending] = useState(false);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [movementTarget, setMovementTarget] = useState<BoardCell | null>(null);

  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const desktopLabels = Platform.OS === 'web' && windowWidth > windowHeight && windowWidth >= 900;

  const view = m?.syncedBoard;
  const summaries = m?.snapshot?.characters;
  const characters = useMemo<Character[]>(() => {
    const byId = new Map((summaries ?? []).map(item => [item.id, item]));
    const board = (view?.characters ?? []).filter(item => !!item && typeof item.id === 'string');
    const seen = new Set(board.map(item => item.id));
    // Board characters carry artwork; snapshot-only characters keep tokens renderable with safe defaults.
    return [
      ...board.map(item => hydrateSyncCharacter(item, byId.get(item.id))),
      ...(summaries ?? []).filter(item => !seen.has(item.id)).map(item => hydrateSyncCharacter({ id: item.id }, item)),
    ];
  }, [view?.characters, summaries]);
  const obstacleLibrary = useMemo(
    () => ({ items: view?.library ?? [], removedPresetIds: [] }),
    [view?.library],
  );
  const ownCharacterId = m?.assignedCharacter?.id ?? null;
  const token = ownCharacterId ? view?.board?.tokens?.find(item => item.characterId === ownCharacterId) : undefined;
  const ownCharacter = ownCharacterId ? characters.find(character => character.id === ownCharacterId) : undefined;
  const movementPreview = useMemo(() => {
    if (view?.board.movementMode !== 'free' || !token || !ownCharacter || !movementTarget) return null;
    const activeEntry = m?.snapshot?.initiative?.find(entry => entry.isActive);
    return previewFreeWalking(
      ownCharacter,
      token,
      movementTarget,
      view.board,
      `${m?.snapshot?.round ?? 0}:${activeEntry?.id ?? ''}`,
    );
  }, [view?.board, token, ownCharacter, movementTarget, m?.snapshot?.round, m?.snapshot?.initiative]);
  const activeId = m?.snapshot?.initiative?.find(entry => entry.isActive)?.characterId ?? null;
  useEffect(() => {
    const previousActiveId = previousActiveIdRef.current;
    if (activeId === previousActiveId) return;
    if (activeId === ownCharacterId) {
      const ownToken = view?.board?.tokens?.find(item => item.characterId === ownCharacterId);
      if (!ownToken) return;
      setSelectedId(ownCharacterId);
      canvas.current?.focusOn(ownToken, true);
    }
    previousActiveIdRef.current = activeId;
  }, [activeId, ownCharacterId, view?.board]);
  const live = m?.liveCombat ?? null;
  const knownIds = new Set(characters.map(character => character.id));
  const liveAttackerId = live?.attackerId && knownIds.has(live.attackerId) ? live.attackerId : null;
  const liveDefenderId = live?.defenderId && knownIds.has(live.defenderId) ? live.defenderId : null;
  const liveName = (id: string | null) => characters.find(character => character.id === id)?.name ?? 'Unknown';
  const combatFxEvents = m?.combatFxEvents ?? [];
  const floatingCombatTexts = useMemo(() => app.floatingCombatTextEnabled
    ? combatFxEvents.flatMap(event => createCombatFloatingText(event, c.primary))
    : [], [combatFxEvents, app.floatingCombatTextEnabled, c.primary]);
  const shotAnimations = useMemo(() => combatFxEvents.flatMap(event => {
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
    } satisfies BoardShotAnimation));
  }), [combatFxEvents]);
  const meleeAnimations = useMemo(() => combatFxEvents.flatMap(event => {
    const motion = event.motion;
    if (motion?.kind !== 'melee' || !event.attackerTokenId || !event.targetTokenId) return [];
    return [{
      id: `${event.id}-melee`,
      attackerId: event.attackerTokenId,
      defenderId: event.targetTokenId,
      hit: motion.hit,
      startedAt: motion.startedAt,
    } satisfies BoardMeleeAnimation];
  }), [combatFxEvents]);
  const rangedMotionAnimations = useMemo(
    () => createBoardRangedMotionAnimationsFromEvents(combatFxEvents),
    [combatFxEvents],
  );

  const onTap = (_cell: BoardCell, hit: BoardHit | null) => {
    if (hit?.kind === 'token') setSelectedId(hit.id);
  };
  const submitMove = async (characterId: string, cell: BoardCell) => {
    if (!ownCharacterId || characterId !== ownCharacterId || sending) return;
    setMovementTarget(null);
    setSending(true);
    try {
      await m?.submitTokenMove(characterId, { q: cell.q, r: cell.r });
    } catch (error) {
      if (typeof window !== 'undefined') void pipBoyDialog.alert('', error instanceof Error ? error.message : 'Could not send movement.');
    } finally {
      setSending(false);
    }
  };
  const submitAction = async () => {
    if (!ownCharacterId || sending) return;
    const parsedCost = Number(apCost);
    setSending(true);
    try {
      await m?.submitCombatAction({
        characterId: ownCharacterId,
        kind: actionKind,
        summary: actionSummary.trim(),
        apCost: parsedCost,
        ...(selectedId && selectedId !== ownCharacterId ? { targetCharacterId: selectedId } : {}),
      });
      setActionSummary('');
    } catch (error) {
      if (typeof window !== 'undefined') void pipBoyDialog.alert('', error instanceof Error ? error.message : 'Could not send combat action.');
    } finally {
      setSending(false);
    }
  };
  const chooseAppearanceImage = async (target: 'portrait' | 'board') => {
    if (!ownCharacterId || !view || sending) return;
    const picked = await pickBoardImage(view.board, 0, 0.8, {
      maxLength: 2_500_000,
      totalLimit: null,
    });
    if (!picked || 'error' in picked) {
      if (picked && typeof window !== 'undefined') void pipBoyDialog.alert('', picked.error);
      return;
    }
    setSending(true);
    try {
      const assetId = await m?.uploadAppearanceImage(ownCharacterId, picked.uri);
      if (!assetId) throw new Error('Could not upload that image.');
      await m?.submitAppearanceUpdate({
        characterId: ownCharacterId,
        ...(target === 'portrait' ? { portraitAssetId: assetId } : { boardImageAssetId: assetId }),
      });
    } catch (error) {
      if (typeof window !== 'undefined') void pipBoyDialog.alert('', error instanceof Error ? error.message : 'Could not update appearance.');
    } finally {
      setSending(false);
    }
  };
  const clearAppearanceImage = async (target: 'portrait' | 'board') => {
    if (!ownCharacterId || sending) return;
    setSending(true);
    try {
      await m?.submitAppearanceUpdate({
        characterId: ownCharacterId,
        ...(target === 'portrait' ? { portraitAssetId: null } : { boardImageAssetId: null }),
      });
    } catch (error) {
      if (typeof window !== 'undefined') void pipBoyDialog.alert('', error instanceof Error ? error.message : 'Could not clear appearance.');
    } finally {
      setSending(false);
    }
  };
  const searchHostCatalog = (type: Fo3RecordType, query: string): Promise<Fo3Record[]> => {
    if (!ownCharacterId || !m) return Promise.resolve([]);
    return m.searchFo3Catalog(ownCharacterId, type, query);
  };
  const saveFo3Appearance = async (fo3Appearance: Fo3Appearance | undefined) => {
    if (!ownCharacterId) return;
    try {
      await m?.submitAppearanceUpdate({ characterId: ownCharacterId, fo3Appearance: fo3Appearance ?? null });
    } catch (error) {
      if (typeof window !== 'undefined') void pipBoyDialog.alert('', error instanceof Error ? error.message : 'Could not update the 3D appearance.');
    }
  };

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={{
        flex: 1, backgroundColor: c.background,
        paddingTop: Platform.OS === 'web' ? 67 : insets.top,
        paddingBottom: Platform.OS === 'web' ? 34 : insets.bottom,
      }}>
        <View style={{
          minHeight: 52, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row',
          alignItems: 'center', gap: 8, borderBottomWidth: 1, borderColor: c.border,
        }}>
          <Text style={{ color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 13, flex: 1 }}>
            {view?.mapName ?? 'Multiplayer Combat Visualizer'}
          </Text>
          <Text style={{ color: c.mutedForeground, fontSize: 9 }}>
            {mode.toUpperCase()} · {view?.board.movementMode === 'free' ? 'FREE MOVEMENT' : 'GRID SNAP'} · {m?.role === 'player' ? 'PLAYER VIEW' : 'HOST'}
          </Text>
          <Touch onPress={() => setMode(mode === '2d' ? '3d' : '2d')} accessibilityLabel={`Switch to ${mode === '2d' ? '3D' : '2D'} view`}
            style={{ padding: 8, borderRadius: 7, borderWidth: 1, borderColor: c.border }}>
            <Feather name={mode === '2d' ? 'box' : 'map'} size={16} color={c.foreground} />
          </Touch>
          <Touch onPress={onClose} accessibilityLabel="Close combat visualizer"
            style={{ padding: 8, borderRadius: 7, borderWidth: 1, borderColor: c.border }}>
            <Feather name="x" size={17} color={c.foreground} />
          </Touch>
        </View>

        <View style={{ flex: 1, minHeight: 0, position: 'relative' }}>
          {view ? mode === '2d' ? (
            <BoardCanvas
              ref={canvas}
              board={view.board}
              characters={characters}
              obstacleLibrary={obstacleLibrary}
              selectedId={selectedId}
              attackerId={liveAttackerId}
              defenderId={liveDefenderId}
              activeId={activeId}
              dragEnabled={!!ownCharacterId}
              dragTokenId={ownCharacterId}
              freeMovementEnabled={view.board.movementMode === 'free'}
              freeMovementActive={view.board.movementMode === 'free'}
              movementPoints={movementPreview?.points}
              pathColor={movementPreview?.error ? c.destructive : c.primary}
              shotAnimations={shotAnimations}
              meleeAnimations={meleeAnimations}
              rangedMotionAnimations={rangedMotionAnimations}
              floatingCombatTexts={floatingCombatTexts}
              desktopLabels={desktopLabels}
              cameraControlsEnabled
              centerRef={initialCenter}
              onTap={onTap}
              onHover={(_cell, _hit, position) => setMovementTarget(position ?? null)}
              onDrop={submitMove}
            />
          ) : (
            <Board3DCanvas
              ref={canvas}
              board={view.board}
              characters={characters}
              obstacleLibrary={obstacleLibrary}
              selectedId={selectedId}
              attackerId={liveAttackerId}
              defenderId={liveDefenderId}
              activeId={activeId}
              freeMovementEnabled={view.board.movementMode === 'free'}
              freeMovementActive={view.board.movementMode === 'free'}
              movementPoints={movementPreview?.points}
              pathColor={movementPreview?.error ? c.destructive : c.primary}
              centerRef={initialCenter}
              panMode={false}
              cameraControlsEnabled
              dragEnabled={!!ownCharacterId}
              dragTokenId={ownCharacterId}
              shotAnimations={shotAnimations}
              meleeAnimations={meleeAnimations}
              rangedMotionAnimations={rangedMotionAnimations}
              floatingCombatTexts={floatingCombatTexts}
              initialFocusCell={token ? { q: token.q, r: token.r } : undefined}
              onTap={onTap}
              onHover={(_cell, _hit, position) => setMovementTarget(position ?? null)}
              onDrop={submitMove}
              onFallback={() => setMode('2d')}
            />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
              <Text style={{ color: c.foreground, fontSize: 13, textAlign: 'center' }}>
                {m?.role === 'player'
                  ? 'Waiting for the GM to share a tactical board.'
                  : 'Join a multiplayer session to view the shared board.'}
              </Text>
            </View>
          )}

          {live && liveAttackerId ? (
            <View testID="live-combat-banner" pointerEvents="none" style={{
              position: 'absolute', left: 10, right: 10, top: 8, padding: 8, gap: 2, alignSelf: 'center', maxWidth: 520,
              borderRadius: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.background,
            }}>
              <Text style={{ color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                {liveName(liveAttackerId)}{liveDefenderId ? ` → ${liveName(liveDefenderId)}` : ''}
                {live.weaponName ? ` · ${live.weaponName}` : ''}
              </Text>
              <Text style={{ color: c.mutedForeground, fontSize: 9 }}>
                {live.chanceToHit !== null ? `${Math.round(live.chanceToHit)}% to hit` : 'Selecting target'}
                {live.roll !== null ? ` · rolled ${live.roll}` : ''}
                {live.outcome ? ` · ${live.outcome}` : ''}
                {live.damage.length ? ` · ${live.damage.reduce((sum, item) => sum + item.final, 0)} damage` : ''}
              </Text>
            </View>
          ) : null}

          {ownCharacterId ? (
            <View style={{
              position: 'absolute', left: 10, right: 10, bottom: 10, padding: 10, gap: 7,
              borderRadius: 10, borderWidth: 1, borderColor: c.border,
              backgroundColor: c.background, maxWidth: 520, alignSelf: 'center',
            }}>
              <Text style={{ color: c.foreground, fontFamily: 'Inter_700Bold', fontSize: 10 }}>
                {m?.assignedCharacter?.name ?? 'Assigned character'}{activeId === ownCharacterId ? ' · YOUR TURN' : ''}
              </Text>
              <Text style={{ color: c.mutedForeground, fontSize: 9 }}>
                {view?.board.movementMode === 'free'
                  ? 'Drag your token for smooth movement. The host checks AP, collision, and elevation before applying it.'
                  : 'Drag your selected token to move. Host turn and movement rules are checked before changes apply.'}
                {fo3AssetsActive ? ' Local FO3/FNV assets are available for 3D appearance.' : ''}
              </Text>
              {movementPreview ? (
                <Text testID="multiplayer-free-movement-preview" style={{ color: movementPreview.error ? c.destructive : c.primary, fontSize: 9 }}>
                  {view?.board.grid === 'hex'
                    ? `${movementPreview.distanceMeters.toFixed(2)} M · ${(movementPreview.horizontalMeters / view.board.metersPerCell).toFixed(2)} HEX · `
                    : `${movementPreview.distanceMeters.toFixed(2)} M · `}
                  {movementPreview.cost} AP · {Math.max(0, (ownCharacter?.currentAP ?? 0) - movementPreview.cost)} AP AFTER
                  {movementPreview.warning ? ` · ${movementPreview.warning}` : ''}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 5, alignItems: 'center' }}>
                {(['attack', 'reload', 'use-item', 'interact'] as const).map(kind => (
                  <Touch key={kind} onPress={() => {
                    setActionKind(kind);
                    setActionSummary(kind === 'use-item' ? 'Use item' : kind === 'interact' ? 'Interact' : kind[0].toUpperCase() + kind.slice(1));
                  }} style={{
                    paddingHorizontal: 7, paddingVertical: 6, borderRadius: 6, borderWidth: 1,
                    borderColor: actionKind === kind ? c.primary : c.border,
                  }}>
                    <Text style={{ color: actionKind === kind ? c.primary : c.foreground, fontSize: 8 }}>{kind.toUpperCase()}</Text>
                  </Touch>
                ))}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <TextInput value={actionSummary} onChangeText={setActionSummary} placeholder="Describe the action"
                  placeholderTextColor={c.mutedForeground} style={{
                    flex: 1, minWidth: 0, color: c.foreground, borderWidth: 1, borderColor: c.border,
                    borderRadius: 6, paddingHorizontal: 8, paddingVertical: 6, fontSize: 10,
                  }} />
                <TextInput value={apCost} onChangeText={setApCost} keyboardType="number-pad"
                  accessibilityLabel="Action AP cost" style={{
                    width: 46, color: c.foreground, borderWidth: 1, borderColor: c.border,
                    borderRadius: 6, paddingHorizontal: 6, paddingVertical: 6, fontSize: 10, textAlign: 'center',
                  }} />
                <Touch onPress={submitAction} disabled={sending || !actionSummary.trim()} style={{
                  paddingHorizontal: 9, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: c.primary,
                  opacity: sending || !actionSummary.trim() ? 0.5 : 1,
                }}>
                  <Text style={{ color: c.primary, fontFamily: 'Inter_700Bold', fontSize: 8 }}>
                    {sending ? 'SENDING' : 'SEND ACTION'}
                  </Text>
                </Touch>
              </View>
              {ownCharacter && token && view ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                  <Touch onPress={() => chooseAppearanceImage('portrait')} disabled={sending} style={{
                    paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: c.border,
                    opacity: sending ? 0.5 : 1,
                  }}>
                    <Text style={{ color: c.foreground, fontSize: 8 }}>EDIT PORTRAIT</Text>
                  </Touch>
                  <Touch onPress={() => chooseAppearanceImage('board')} disabled={sending} style={{
                    paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: c.border,
                    opacity: sending ? 0.5 : 1,
                  }}>
                    <Text style={{ color: c.foreground, fontSize: 8 }}>EDIT STANDEE SPRITE</Text>
                  </Touch>
                  <Touch onPress={() => setCreatorOpen(true)} style={{
                    paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: c.border,
                  }}>
                    <Text style={{ color: c.foreground, fontSize: 8 }}>EDIT FO3/FNV LOOK</Text>
                  </Touch>
                  {ownCharacter.portrait ? (
                    <Touch onPress={() => clearAppearanceImage('portrait')} disabled={sending} style={{
                      paddingHorizontal: 7, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: c.border,
                    }}>
                      <Text style={{ color: c.mutedForeground, fontSize: 8 }}>CLEAR PORTRAIT</Text>
                    </Touch>
                  ) : null}
                  {ownCharacter.boardAppearance?.imageDataUri ? (
                    <Touch onPress={() => clearAppearanceImage('board')} disabled={sending} style={{
                      paddingHorizontal: 7, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: c.border,
                    }}>
                      <Text style={{ color: c.mutedForeground, fontSize: 8 }}>CLEAR SPRITE</Text>
                    </Touch>
                  ) : null}
                </View>
              ) : null}
              {m?.intentResult && (
                <Text style={{ color: m.intentResult.ok ? c.primary : c.destructive, fontSize: 9 }}>
                  {m.intentResult.message}
                </Text>
              )}
            </View>
          ) : null}
        </View>
      </View>
      {creatorOpen && ownCharacter && token && view ? (
        <Fo3CharacterCreatorModal
          board={view.board}
          character={ownCharacter}
          token={token}
          remoteSearch={searchHostCatalog}
          onClose={() => setCreatorOpen(false)}
          onSave={saveFo3Appearance}
          onStyleOverrideChange={styleOverride => {
            if (!ownCharacterId) return;
            void m?.submitAppearanceUpdate({ characterId: ownCharacterId, styleOverride }).catch(error => {
              if (typeof window !== 'undefined') void pipBoyDialog.alert('', error instanceof Error ? error.message : 'Could not update the sprite style.');
            });
          }}
        />
      ) : null}
    </Modal>
  );
}
