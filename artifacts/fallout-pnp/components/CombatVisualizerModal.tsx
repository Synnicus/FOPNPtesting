import { pipBoyDialog } from '@/data/pipBoyDialogService';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, PanResponder, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import {
  LocalizedAlert,
  LocalizedText as Text,
  LocalizedTextInput as TextInput,
  LocalizedTouchableOpacity as Touch,
  localizedConfirm,
} from '@/components/LocalizedText';
import { useColors } from '@/hooks/useColors';
import { AppTourTarget } from '@/components/AppTourTarget';
import { AppTourGuideLayer } from '@/components/AppTourOverlay';
import { useAppTour } from '@/context/AppTourContext';
import { useApp } from '@/context/AppContext';
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import MultiplayerCombatVisualizer from '@/components/MultiplayerCombatVisualizer';
import type { Character, CharacterBoardAppearance } from '@/context/types';
import { mergeLiveBoardCharacterState, type SyncCharacterView } from '@/data/multiplayerSync';
import type { AimedTargetArchetype, AimedTargetKey } from '@/data/aimedTargeting';
import AimedTargetDiagram, { type AimedTargetOption } from '@/components/AimedTargetDiagram';
import { getCharacterRaceTagIds } from '@/data/races';
import { defaultRaceStandee3D } from '@/data/raceStandees';
import type { AreaDamageProfile } from '@/data/areaEffects';
import { buildBlastZoneCellHighlights } from '@/data/blastZoneOverlay';
import { appendApSpentToCombatLog } from '@/data/combatLog';
import { classifyTargetingRange, type CombatTargetingHighlight, type TargetingRangeProfile } from '@/data/combatTargeting';
import {
  applyCharacterBoardAppearance, boardAppearanceFromToken, boardAppearancePatchFromTokenPatch,
  boardPlacementBlocker, boardSightline, boardTokenFor, burstCone, burstConeContainsCell, cellDistance,
  DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS, DEFAULT_OBSTACLE_THICKNESS_METERS,
  DEFAULT_OBSTACLE_HEIGHT_METERS, facingToward, footprint, makeBoardToken, migratePremadeObstacleHeights,
  mergeBoardTokenPatch, mergeCharacterBoardAppearance, movementObstacleOnPath,
   nearestObstacleWallEdge, obstacleLibraryItemFor, obstacleLocalOffsetAtCell, obstacleOccupiedCells, previewFreeWalking, previewWalking,
  reachableWalkingCells, tokenDistance, walkingPathCells,
  type BoardCell, type BoardToken, type ObstacleLibraryItem, type TacticalBoard,
} from '@/data/tacticalBoard';
import { resolveVehiclePerformance, vehicleBoardFootprint } from '@/data/vehicles';
import BoardCanvas, { type BoardCanvasHandle, type BoardCellHighlight, type BoardHit } from './tactical/BoardCanvas';
import Board3DCanvas from './tactical/Board3DCanvas';
import BlastPanel, { autoAssign as assignBlastTargets, ZONE_COLORS, blastZones } from './tactical/BlastPanel';
import DrivingPanel, { PilotCheckPanel } from './tactical/DrivingPanel';
import CrewPanel from './tactical/CrewPanel';
import TokenPanel from './tactical/TokenPanel';
import Fo3CharacterCreatorModal from './tactical/Fo3CharacterCreatorModal';
import { useFo3Assets } from '@/hooks/useFo3Assets';
import { useFo3CombatEvents } from './tactical/useFo3CombatEvents';
import SpawnPanel from './tactical/SpawnPanel';
import SettingsPanel from './tactical/SettingsPanel';
import ObstaclePanel from './tactical/ObstaclePanel';
import ObstacleEditorPopup from './tactical/ObstacleEditorPopup';
import { Btn, Note, TacticalHeaderContainer, TacticalHeaderIconButton, type FeatherName } from './tactical/ui';
import { effectivePilotSkill } from './tactical/pilotSheet';
import { tr } from './tactical/i18n';
import { translateText } from '@/data/localization';
import CombatantPortrait from './tactical/CombatantPortrait';
import CombatHudDock, { CombatHudLogButton, type CombatHudWeaponSlot } from './tactical/CombatHudDock';
import { assignVehicleSeatExclusive, findVehicleCrewAssignment, vehicleCrewIds, visibleTokens } from './tactical/crew';
import VehicleStatusPanel from './tactical/VehicleStatusPanel';
import CharacterStatusPanel from './tactical/CharacterStatusPanel';
import VehicleCrashResolutionModal from './tactical/VehicleCrashResolutionModal';
import { getInitiativeAutoScrollOffset, getInitiativeRoleStates } from '@/data/initiativePresentation';
import { useMobileWebLandscape } from '@/hooks/useMobileWebLandscape';
import { useFloatingCalculatorEligible } from '@/hooks/useFloatingCalculatorEligible';
import FloatingCalculatorWindow from './tactical/FloatingCalculatorWindow';
import CombatVisualizerRadioWidget from './CombatVisualizerRadioWidget';
import CampaignLootModal from './CampaignLootModal';
import { MultiplayerStatusPill } from '@/components/MultiplayerLobby';
import EncounterPresetControls from './EncounterPresetControls';
import { createBoardRangedMotionAnimationsFromEvents } from '@/data/combatShotVisuals';
import {
  paintFogCells, resetBoardFog, revealAllBoardFog,
  type FogBrushMode, type FogBrushSize,
} from '@/data/fogOfWar';
import type {
  BoardCombatMotionFrame,
  BoardMeleeAnimation,
  BoardRangedMotionAnimation,
  BoardShotAnimation,
  BoardShotRenderFrame,
} from '@/data/combatShotVisuals';
import { createCombatFloatingText, type CombatFloatingText, type CombatFxEvent } from '@/data/combatFx';
import {
  clampEncounterSettingsHeight,
  defaultEncounterSettingsHeight,
  ENCOUNTER_SETTINGS_MIN_HEIGHT,
} from '@/data/encounterSettingsPanel';
import { DEFAULT_TACTICAL_NORTH_DIRECTION } from '@/data/combatLighting';
import {
  atmosphericSoundProfileForPreset,
  startAtmosphericLightning,
  startAtmosphericWeatherAudio,
} from './tactical/weatherAudio';

type Tab = 'token' | 'crew' | 'vehicleStatus' | 'characterStatus' | 'blast' | 'spawn' | 'place' | 'obstacles' | null;
const EMPTY_AREA_RINGS: { radius: number; color: string }[] = [];
const EMPTY_BLAST_ZONE_CELLS: BoardCellHighlight[] = [];
const EMPTY_LIVE_BOARD_CHARACTERS: readonly SyncCharacterView[] = [];
export interface CombatVisualizerModalProps {
  visible: boolean; onClose: () => void;
  onRegisterBackHandler?: (handler: (() => boolean) | null) => void;
  attackerId: string | null; defenderId: string | null;
  chanceToHit?: number | null;
  aimedBodyPart?: AimedTargetKey | null;
  targetingArchetype?: AimedTargetArchetype;
  onAttackerChange: (id: string) => void; onDefenderChange: (id: string) => void;
  /** Resets the pending attack after the selected combatants change. */
  onTargetAimed?: () => void;
  /** Explicit AP confirmation from the aimed-shot selector. */
  onConfirmAimedAttack?: (apCost?: number) => Promise<boolean>;
  aimedAttackApCost?: number;
  /** Resets the completed attack and primes the popup for another one. */
  onConfirmResults?: () => void;
  aimingSpendsAP?: boolean;
  apSpent?: boolean;
  combatPanel: React.ReactNode; aimPopupCombatPanel?: React.ReactNode; aimPopupOverlay?: React.ReactNode; onCloseAimPopupOverlay?: () => void; isBurst: boolean; burstRangeCells: number;
  shotAnimations?: readonly BoardShotAnimation[];
  meleeAnimations?: readonly BoardMeleeAnimation[];
  rangedMotionAnimations?: readonly BoardRangedMotionAnimation[];
  combatFxEvents?: readonly CombatFxEvent[];
  floatingCombatTexts?: readonly CombatFloatingText[];
  /** Optional deterministic clock for browser projectile regressions. */
  shotNow?: number;
  combatHudWeapons: CombatHudWeaponSlot[];
  getCombatHudControlsForCharacter?: (characterId: string) => {
    weaponSlots: CombatHudWeaponSlot[];
    selectedWeaponId: string | null;
  };
  selectedAttackWeaponId: string | null;
  targetingRangeProfile?: TargetingRangeProfile;
  targetingBlastProfileId?: string | null;
  /** Area template associated with the currently selected weapon, if any. */
  activeBlastProfileId?: string | null;
  /** Area-profile lookup for placed devices, keyed by their character ID. */
  deviceBlastProfileIds?: Readonly<Record<string, string>>;
  attackResolved?: boolean;
  resultsReady?: boolean;
  damageApplied?: boolean;
  /** Incremented only when an attack roll is initiated from the visualizer popup. */
  attackRollPopupRequest?: number;
  selectedFireMode: CombatHudWeaponSlot['modes'][number]['key'];
  targetedAttackOptions: readonly AimedTargetOption[];
  onTargetedAttackSelect: (key: string) => void;
  onAttackWeaponSelect: (weaponId: string, characterId?: string) => void;
  onToggleWeapon: (characterId?: string) => void;
  onReloadSelectedWeapon: (weaponId?: string, characterId?: string) => void;
  onFireModeSelect: (mode: CombatHudWeaponSlot['modes'][number]['key']) => void;
  actionsPopup: React.ReactNode;
  attackPopup: React.ReactNode;
  areaAttackPopup?: React.ReactNode;
  vehicleCrashPopup?: React.ReactNode;
  vehicleCollisionPopup?: React.ReactNode;
  criticalPopup?: React.ReactNode;
  damagePopup?: React.ReactNode;
  damageReady?: boolean;
  onAreaAttack: (profileId: string, assignments: Record<string, string>) => void;
  onDetonateDevice?: (deviceId: string) => void;
  onToggleDeviceArmed?: (deviceId: string) => void;
  areaProfiles: readonly AreaDamageProfile[];
  /** Parent-provided follow-up for rounds that missed during a burst; the board never starts attacks itself. */
  onResolveStray?: (targetId: string) => void;
  /** Aim point of a same-attack burst follow-up; the spill cone is computed from it when given. */
  burstAim?: BoardCell;
  /** Original intended target for the active burst follow-up. */
  burstAimTargetId?: string;
  /** True while a follow-up reroll of missed rounds is in progress. */
  burstFollowupActive?: boolean;
  /** Reports the live 3D camera pose for browser regression checks. */
  onCameraPoseChange?: (pose: { theta: number; phi: number; distance: number; x: number; z: number }) => void;
  /** Reports the rendered projectile state for browser regression checks. */
  onShotFrame?: (frames: readonly BoardShotRenderFrame[]) => void;
  /** Reports the 3D token-art motion groups for browser regression checks. */
  onCombatMotionFrame?: (frames: readonly BoardCombatMotionFrame[]) => void;
  /** Optional initial board selection, used by browser regression fixtures. */
  initialSelectedId?: string | null;
  /** A successful mine/trap check starts a movable board placement preview. */
  pendingTrapPlacement?: {
    character: Character;
    initialCell: BoardCell | null;
    gmPlacement: boolean;
    actorId: string | null;
    actorName: string | null;
  } | null;
  actionMenuDismissRequest?: number;
  onConfirmTrapPlacement?: (character: Character, token: BoardToken) => void;
  onCancelTrapPlacement?: () => void;
  /** Starts a character-independent GM Traps-check flow for a mine/trap selected from the board menu. */
  onTrapPlacementRequest?: (weaponId: string, cell: BoardCell) => boolean;
  initiativeTrackerContent: React.ReactNode;
  /** Pickers opened from the tracker; mounted inside the visualizer so they appear above it. */
  overlayContent?: React.ReactNode;
  onOpenInitiativeTracker: () => void;
  onCloseInitiativeTracker: () => void;
}

export default function CombatVisualizerModal(p: CombatVisualizerModalProps) {
  const multiplayer = useOptionalMultiplayer();
  if (multiplayer?.role === 'player' && !multiplayer.replicaReady) {
    return <MultiplayerCombatVisualizer
      key={multiplayer.assignedCharacter?.id ?? 'unassigned'}
      visible={p.visible}
      onClose={p.onClose}
    />;
  }
  return <LocalCombatVisualizerModal {...p} />;
}

function LocalCombatVisualizerModal(p: CombatVisualizerModalProps) {
  const c = useColors();
  /** Restricted players cannot place vehicles, props, characters or traps; they act through their character. */
  const multiplayerCtx = useOptionalMultiplayer();
  const playerLimited = !!multiplayerCtx?.playerControlsRestricted;
  const { completeAction } = useAppTour();
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  const horizontalLayout = winW > winH;
  const mobileLandscapeViewport = useMobileWebLandscape();
  const desktopWeb = Platform.OS === 'web' && horizontalLayout && winW >= 900;
  const mobileLandscape = mobileLandscapeViewport && !desktopWeb;
  const mobileHeaderLayout = winW < 900 || winH > winW;
  const narrow = winW < 560;
  const floatingHud = mobileLandscape || (Platform.OS === 'web' && narrow);
  const app = useApp();
  const combatFxEvents = p.combatFxEvents ?? multiplayerCtx?.combatFxEvents ?? [];
  const floatingCombatTexts = useMemo(() => [
    ...(app.floatingCombatTextEnabled
      ? combatFxEvents.flatMap(event => createCombatFloatingText(
      event,
      c.primary,
      ))
      : []),
    ...(p.floatingCombatTexts ?? []),
  ], [combatFxEvents, app.floatingCombatTextEnabled, c.primary, p.floatingCombatTexts]);
  const remoteShotAnimations = useMemo(() => combatFxEvents.flatMap(event => {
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
  const remoteMeleeAnimations = useMemo(() => combatFxEvents.flatMap(event => {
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
  const remoteRangedMotionAnimations = useMemo(
    () => createBoardRangedMotionAnimationsFromEvents(combatFxEvents),
    [combatFxEvents],
  );
  const displayShotAnimations = useMemo(() => {
    const byId = new Map<string, BoardShotAnimation>();
    for (const animation of [...(p.shotAnimations ?? []), ...remoteShotAnimations]) byId.set(animation.id, animation);
    return [...byId.values()];
  }, [p.shotAnimations, remoteShotAnimations]);
  const displayMeleeAnimations = useMemo(() => {
    const byId = new Map<string, BoardMeleeAnimation>();
    for (const animation of [...(p.meleeAnimations ?? []), ...remoteMeleeAnimations]) byId.set(animation.id, animation);
    return [...byId.values()];
  }, [p.meleeAnimations, remoteMeleeAnimations]);
  const displayRangedMotionAnimations = useMemo(() => {
    const byId = new Map<string, BoardRangedMotionAnimation>();
    for (const animation of [...(p.rangedMotionAnimations ?? []), ...remoteRangedMotionAnimations]) {
      byId.set(animation.id, animation);
    }
    return [...byId.values()];
  }, [p.rangedMotionAnimations, remoteRangedMotionAnimations]);
  const fo3Active = useFo3Assets();
  const [showCollisionMeshes, setShowCollisionMeshes] = useState(false);
  const [lootWindowOpen, setLootWindowOpen] = useState(false);
  const [fo3CreatorId, setFo3CreatorId] = useState<string | null>(null);
  const fo3IsMelee = useCallback((weaponId: string | undefined) => {
    const weapon = weaponId ? app.allWeapons.find(item => item.id === weaponId) : undefined;
    return weapon?.category === 'meleeWeapons' || weapon?.category === 'unarmed' || weapon?.category === 'natural';
  }, [app.allWeapons]);
  useFo3CombatEvents(fo3Active, app.characters, p.attackerId, p.defenderId, fo3IsMelee);
  const board: TacticalBoard = app.tacticalBoard;
  useEffect(() => {
    if (!p.visible || board.weatherLightingEnabled === false) return;
    const profile = atmosphericSoundProfileForPreset(
      board.weatherPresetId,
      board.lightingCondition,
      board.timeOfDay,
      board.moonPhase,
    );
    const stopLightning = startAtmosphericLightning(profile);
    const soundAllowed = board.atmosphericSoundEnabled !== false
      && app.systemSoundsEnabled
      && app.combatSoundsEnabled
      && app.combatEffectsVolume > 0;
    const stopAudio = soundAllowed
      ? startAtmosphericWeatherAudio(profile, app.combatEffectsVolume)
      : () => undefined;
    return () => {
      stopAudio();
      stopLightning();
    };
  }, [
    p.visible,
    board.weatherLightingEnabled,
    board.atmosphericSoundEnabled,
    board.weatherPresetId,
    board.lightingCondition,
    board.timeOfDay,
    board.moonPhase,
    app.systemSoundsEnabled,
    app.combatSoundsEnabled,
    app.combatEffectsVolume,
  ]);
  const liveBoardCharacters = multiplayerCtx?.role === 'player'
    ? multiplayerCtx.syncedBoard?.characters ?? EMPTY_LIVE_BOARD_CHARACTERS
    : EMPTY_LIVE_BOARD_CHARACTERS;
  const chars = useMemo(
    () => mergeLiveBoardCharacterState(app.characters, liveBoardCharacters),
    [app.characters, liveBoardCharacters],
  );
  const boardCharacters = useMemo(() => {
    const previewCharacter = p.pendingTrapPlacement?.character;
    return previewCharacter && !chars.some(character => character.id === previewCharacter.id)
      ? [...chars, previewCharacter]
      : chars;
  }, [chars, p.pendingTrapPlacement?.character]);
  const targetingCharacter = chars.find(character => character.id === p.defenderId);
  const targetingBoardToken = targetingCharacter && !targetingCharacter.vehicle
    ? boardTokenFor(targetingCharacter.id, board, chars)
    : undefined;
  const targetingAppearanceToken = targetingBoardToken && targetingCharacter
    ? applyCharacterBoardAppearance(targetingBoardToken, targetingCharacter)
    : targetingBoardToken;
  const targetingCustomStandee = targetingCharacter && !targetingCharacter.vehicle
    ? targetingAppearanceToken?.boardArtworkSource === 'characterPortrait'
      ? targetingCharacter.portrait ?? targetingAppearanceToken.imageDataUri
      : targetingAppearanceToken?.imageDataUri ?? targetingCharacter.portrait
    : undefined;
  const targetingStandee = targetingCharacter
    ? targetingCustomStandee
      ? { uri: targetingCustomStandee }
      : defaultRaceStandee3D(targetingCharacter.race, getCharacterRaceTagIds(targetingCharacter))
    : defaultRaceStandee3D('human');
  const canvas = useRef<BoardCanvasHandle>(null);
  const centerRef = useRef<BoardCell>({ q: 5, r: 5 });
  const initiativeScrollRef = useRef<ScrollView | null>(null);
  const initiativeLayoutsRef = useRef(new Map<string, { x: number; width: number }>());
  const initiativeViewportWidthRef = useRef(0);
  const initiativeScrollOffsetRef = useRef(0);
  const initiativeManualScrollRef = useRef(false);
  const initiativeProgrammaticScrollUntilRef = useRef(0);
  const initiativeMouseDragRef = useRef<{
    pointerId: number;
    startX: number;
    startOffset: number;
    moved: boolean;
    move: (event: PointerEvent) => void;
    end: (event: PointerEvent) => void;
  } | null>(null);
  const initiativeSuppressClickUntilRef = useRef(0);
  const previousActiveIdRef = useRef<string | null>(null);
  const autoOpenedDriverTurnRef = useRef<string | null>(null);
  const [tab, setTab] = useState<Tab>(null);
  const [fogBrushMode, setFogBrushMode] = useState<FogBrushMode | null>(null);
  const [fogBrushSize, setFogBrushSize] = useState<FogBrushSize>(1);
  const [drivePanelOpen, setDrivePanelOpen] = useState(false);
  const [cinematicCameraActive, setCinematicCameraActive] = useState(false);
  const [vehicleMovementActive, setVehicleMovementActive] = useState(false);
  const [helpCrewOpen, setHelpCrewOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(p.initialSelectedId ?? null);
  /** Desktop landscape gets a roomier dock without changing phone-sized web layouts. */
  const desktopHud = desktopWeb;
  const DESKTOP_HUD_WIDTH = Math.min(720, Math.max(560, Math.round(winW * 0.34)));
  const [targetDistanceDismissed, setTargetDistanceDismissed] = useState(false);
  const [targetPromptHeight, setTargetPromptHeight] = useState(0);
  const [outOfTurnApprovedId, setOutOfTurnApprovedId] = useState<string | null>(null);
  const [facingPreview, setFacingPreview] = useState<{ characterId: string; facing: number } | null>(null);
  const [pendingPlacement, setPendingPlacement] = useState<BoardToken | null>(null);
  const [gmTokenMoveId, setGmTokenMoveId] = useState<string | null>(null);
  const [movementMode, setMovementMode] = useState(false);
  const [movementCharacterId, setMovementCharacterId] = useState<string | null>(null);
  const [movementDestination, setMovementDestination] = useState<BoardCell | null>(null);
  const [movementHoverCell, setMovementHoverCell] = useState<BoardCell | null>(null);
  const [obstacleId, setObstacleId] = useState<string | null>(null);
  const [mapViewportTop, setMapViewportTop] = useState(0);
  const [rightToolbarHeight, setRightToolbarHeight] = useState(0);
  const [movingObstacleId, setMovingObstacleId] = useState<string | null>(null);
  const [editingObstacleFootprint, setEditingObstacleFootprint] = useState(false);
  const [pendingObstaclePlacement, setPendingObstaclePlacement] = useState<ObstacleLibraryItem | null>(null);
  const [targetingStep, setTargetingStep] = useState<'attacker' | 'defender' | null>(null);
  const [targetingAttackerId, setTargetingAttackerId] = useState<string | null>(null);
  const [popup, setPopup] = useState<'actions' | 'attack' | 'damage' | null>(null);
  const criticalPopupWasVisibleRef = useRef(false);
  const attackRollPopupRequestRef = useRef(p.attackRollPopupRequest ?? 0);
  useEffect(() => {
    const request = p.attackRollPopupRequest ?? 0;
    if (request === attackRollPopupRequestRef.current) return;
    attackRollPopupRequestRef.current = request;
    if (p.visible) setPopup('attack');
  }, [p.attackRollPopupRequest, p.visible]);
  useEffect(() => {
    const criticalPopupVisible = !!p.criticalPopup;
    if (criticalPopupWasVisibleRef.current && !criticalPopupVisible && p.damageReady) {
      setPopup('damage');
    }
    criticalPopupWasVisibleRef.current = criticalPopupVisible;
  }, [p.criticalPopup, p.damageReady]);
  const [targetedAttackMenuOpen, setTargetedAttackMenuOpen] = useState(false);
  const [pendingTargetedAttackKey, setPendingTargetedAttackKey] = useState<string | null>(null);
  const [initiativePopupOpen, setInitiativePopupOpen] = useState(false);
  useEffect(() => {
    if (initiativePopupOpen && !p.initiativeTrackerContent) {
      setInitiativePopupOpen(false);
      p.onCloseInitiativeTracker();
    }
  }, [initiativePopupOpen, p.initiativeTrackerContent, p.onCloseInitiativeTracker]);
  const [gm, setGm] = useState(false);
  const [calc, setCalc] = useState(false);
  // Desktop web only: the Combat Calculator floats over the battlefield.
  const floatingEligible = useFloatingCalculatorEligible();
  const [floatCalc, setFloatCalc] = useState(false);
  const floatingOpen = floatingEligible && floatCalc;
  useEffect(() => {
    if (!floatingEligible && floatCalc) setFloatCalc(false);
  }, [floatingEligible, floatCalc]);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    const migratedBoard = migratePremadeObstacleHeights(board);
    if (migratedBoard === board) return;
    try {
      app.updateTacticalBoard(current => migratePremadeObstacleHeights(current));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : tr('Obstacle defaults could not be updated.'));
    }
  }, [app.updateTacticalBoard, board]);
  const [pathCells, setPathCells] = useState<BoardCell[] | null>(null);
  const [pathBlocked, setPathBlocked] = useState(false);
  const [blastId, setBlastId] = useState<string | null>(null);
  const [impact, setImpact] = useState<BoardCell | null>(null);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [pendingTrapPlacementId, setPendingTrapPlacementId] = useState<string | null>(null);
  const [threeD, setThreeD] = useState(false);
  const [cameraPan, setCameraPan] = useState(false);
  const [hudLogEntries, setHudLogEntries] = useState<string[]>(() => [tr('Select a combatant to view controls.')]);
  const [showCombatLog, setShowCombatLog] = useState(false);
  const [mapEditor, setMapEditor] = useState<'create' | 'rename' | 'delete' | null>(null);
  const [mapNameDraft, setMapNameDraft] = useState('');
  const [mapMenuOpen, setMapMenuOpen] = useState(false);
  const [mapMenuHeight, setMapMenuHeight] = useState(() => defaultEncounterSettingsHeight(winH));
  const [encounterPickerOpen, setEncounterPickerOpen] = useState(false);
  const [mapSaveNotice, setMapSaveNotice] = useState('');
  const mapMenuHeightRef = useRef(mapMenuHeight);
  const resizePointerRef = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null);
  const resizeGestureStartRef = useRef<{ height: number } | null>(null);
  const pointerResizeMoveRef = useRef<(event: PointerEvent) => void>(() => {});
  const pointerResizeEndRef = useRef<(event: PointerEvent) => void>(() => {});
  mapMenuHeightRef.current = mapMenuHeight;
  const updateMapMenuHeight = useCallback((height: number) => {
    setMapMenuHeight(clampEncounterSettingsHeight(height, winH));
  }, [winH]);
  const stopPointerResize = useCallback((event?: PointerEvent) => {
    const gesture = resizePointerRef.current;
    if (!gesture || (event && event.pointerId !== gesture.pointerId)) return;
    resizePointerRef.current = null;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', pointerResizeMoveRef.current, true);
      window.removeEventListener('pointerup', pointerResizeEndRef.current, true);
      window.removeEventListener('pointercancel', pointerResizeEndRef.current, true);
      window.removeEventListener('lostpointercapture', pointerResizeEndRef.current, true);
    }
  }, []);
  const movePointerResize = useCallback((event: PointerEvent) => {
    const gesture = resizePointerRef.current;
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      stopPointerResize();
      return;
    }
    event.preventDefault();
    updateMapMenuHeight(gesture.startHeight + event.clientY - gesture.startY);
  }, [stopPointerResize, updateMapMenuHeight]);
  pointerResizeMoveRef.current = movePointerResize;
  pointerResizeEndRef.current = stopPointerResize;
  const beginPointerResize = (event: any) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.stopPropagation?.();
    event.preventDefault?.();
    stopPointerResize();
    resizePointerRef.current = {
      pointerId: event.pointerId ?? 1,
      startY: event.clientY,
      startHeight: mapMenuHeightRef.current,
    };
    window.addEventListener('pointermove', movePointerResize, { capture: true, passive: false });
    window.addEventListener('pointerup', stopPointerResize, true);
    window.addEventListener('pointercancel', stopPointerResize, true);
    window.addEventListener('lostpointercapture', stopPointerResize, true);
  };
  const resizePanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      resizeGestureStartRef.current = { height: mapMenuHeightRef.current };
    },
    onPanResponderMove: (_event, gesture) => {
      const start = resizeGestureStartRef.current;
      if (start) updateMapMenuHeight(start.height + gesture.dy);
    },
    onPanResponderRelease: () => { resizeGestureStartRef.current = null; },
    onPanResponderTerminate: () => { resizeGestureStartRef.current = null; },
  }), [updateMapMenuHeight]);
  useEffect(() => {
    setMapMenuHeight(current => clampEncounterSettingsHeight(current, winH));
  }, [winH]);
  useEffect(() => () => stopPointerResize(), [stopPointerResize]);

  const topPad = mobileHeaderLayout
    ? Platform.OS === 'web'
      ? horizontalLayout ? 8 : Math.max(insets.top + 16, 82)
      : Math.max(insets.top + 14, 56)
    : mobileLandscape
      ? 0
      : Platform.OS === 'web'
        ? narrow ? insets.top : Math.max(insets.top, 12)
        : narrow ? Math.max(insets.top + 8, 48) : Math.max(insets.top, 8);
  const sideL = insets.left, sideR = insets.right;
  const landscapeContentWidth = Math.max(320, winW - sideL - sideR);
  const landscapeInitiativeWidth = Math.round(Math.max(0, winW - sideL - sideR) * 0.5);
  const landscapeHeaderControlsAtRight = mobileLandscape && !mobileHeaderLayout && !initiativePopupOpen;
  const landscapeRightToolbarTop = landscapeHeaderControlsAtRight ? topPad + 38 : 8;
  const landscapeDockWidth = Math.min(520, Math.max(360, Math.round(landscapeContentWidth * 0.54)));
  const floatingHudWidth = Math.min(
    mobileLandscape ? landscapeDockWidth : desktopHud ? DESKTOP_HUD_WIDTH : 440,
    Math.max(0, landscapeContentWidth - 16),
  );
  const floatingHudLeft = sideL + Math.max(0, (landscapeContentWidth - floatingHudWidth) / 2);
  const floatingHudPortraitWidth = Math.min(76, Math.max(58, Math.round(winW * 0.08)));
  const floatingHudBottom = Math.max(insets.bottom, 4) + 4;
  const floatingHudLogSize = Math.min(130, Math.max(80, Math.round(floatingHudWidth * 0.28)));
  const floatingHudLogLeft = mobileLandscape
    ? floatingHudLeft + 6
    : floatingHudLeft + 1 + 6 + (floatingHudPortraitWidth - 40) / 2;
  const floatingHudLogBottom = floatingHudBottom + 5;
  const toolPanelTop = landscapeHeaderControlsAtRight
    ? Math.max(mapViewportTop + 16 + rightToolbarHeight, landscapeRightToolbarTop + rightToolbarHeight + 16)
    : mapViewportTop + 16 + rightToolbarHeight;
  const toolPanelBottom = Math.max(insets.bottom, 8) + 8;
  const toolPanelRight = mobileLandscape ? 96 : 56;
  const toolPanelAvailableHeight = Math.max(0, winH - toolPanelTop - toolPanelBottom);
  const isLargeCatalogToolPanel = tab === 'spawn' || tab === 'blast';
  const largeCatalogToolPanelMaxHeight = Math.min(
    toolPanelAvailableHeight,
    Math.max(220, Math.min(420, Math.round(toolPanelAvailableHeight * 0.5))),
  );
  const toolPanelWidth = mobileLandscape
    ? Math.min(340, Math.max(256, Math.round(landscapeContentWidth * 0.4)))
    : narrow ? '100%' as const : 440;
  const drivePanelWidth = Math.max(0, Math.min(mobileLandscape ? 560 : 480, winW - 16));
  const drivePanelAvailableHeight = Math.max(
    0,
    winH - Math.max(mapViewportTop, topPad + 43) - Math.max(insets.bottom, 4) - 4,
  );
  const drivePanelMaxHeight = Math.max(96, Math.min(680, Math.floor(drivePanelAvailableHeight / 3)));
  const isStatusPanel = tab === 'vehicleStatus' || tab === 'characterStatus';
  const statusPanelHeight = Math.min(300, Math.max(150, Math.round(winH * 0.24)));
  const update = (fn: (b: TacticalBoard) => TacticalBoard) => { try { app.updateTacticalBoard(fn); setNotice(''); } catch (e) { setNotice(e instanceof Error ? e.message : 'Board update rejected.'); } };
  const isFogGM = multiplayerCtx?.role !== 'player';
  const paintFogBoardCells = (cells: readonly BoardCell[], mode: FogBrushMode) => {
    if (!cells.length) return;
    const nextBoard = paintFogCells(board, cells, mode);
    if (nextBoard !== board) update(() => nextBoard);
  };
  const resetFogBoard = () => {
    setFogBrushMode(null);
    update(resetBoardFog);
  };
  const revealAllFog = () => {
    setFogBrushMode(null);
    update(revealAllBoardFog);
  };
  const patch = (id: string, pt: Partial<BoardToken>) => {
    const appearancePatch = boardAppearancePatchFromTokenPatch(pt);
    const character = chars.find(item => item.id === id);
    if (character && Object.keys(appearancePatch).length) {
      const legacyToken = pendingPlacement?.characterId === id
        ? pendingPlacement
        : board.tokens.find(token => token.characterId === id);
      app.updateCharacter({
        ...character,
        boardAppearance: mergeCharacterBoardAppearance(character.boardAppearance, appearancePatch, legacyToken),
      });
    }
    const tokenPatch = { ...pt };
    for (const key of Object.keys(appearancePatch) as (keyof CharacterBoardAppearance)[]) {
      if (key !== 'styleOverride') delete tokenPatch[key];
    }
    if (!Object.keys(tokenPatch).length && character) return;
    if (pendingPlacement?.characterId === id) {
      setPendingPlacement(current => current ? mergeBoardTokenPatch(current, tokenPatch) : current);
      return;
    }
    update(b => ({ ...b, tokens: b.tokens.map(t => t.characterId === id ? mergeBoardTokenPatch(t, tokenPatch) : t) }));
  };
  const isVehicle = (id: string) => !!chars.find(x => x.id === id)?.vehicle;
  const faceTokenToward = (attackerId: string, defenderId: string) => {
    const attacker = boardTokenFor(attackerId, board, chars);
    const defender = boardTokenFor(defenderId, board, chars);
    if (!attacker || !defender) return;
    const facing = facingToward(attacker, defender, board.grid);
    if (facing !== null && facing !== attacker.facing) patch(attacker.characterId, { facing });
  };
  const explainBlocker = (blocker: NonNullable<ReturnType<typeof boardPlacementBlocker>>, action: 'Placement' | 'Movement') =>
    `${action} is blocked by ${blocker.name}.`;
  const move = (id: string, cell: BoardCell, allowOutOfTurn = false) => {
    if (pendingPlacement && pendingPlacement.characterId !== id) return false;
    if (pendingPlacement?.characterId === id) {
      const destination = { ...pendingPlacement, q: cell.q, r: cell.r };
      const blocker = boardPlacementBlocker(destination, board);
      if (blocker) { setNotice(explainBlocker(blocker, 'Placement')); return false; }
      setPendingPlacement(destination);
      return true;
    }
    try {
      const token = board.tokens.find(item => item.characterId === id);
      if (board.movementMode !== 'free') {
        const blocker = token && movementObstacleOnPath(token, walkingPathCells(token, cell, board.grid), board);
        if (blocker) { setNotice(`Movement is blocked by ${blocker.name}.`); return false; }
        const destinationBlocker = token && boardPlacementBlocker({ ...token, ...cell }, board);
        if (destinationBlocker) { setNotice(explainBlocker(destinationBlocker, 'Movement')); return false; }
      }
      if (isVehicle(id)) {
        if (!gm) { setNotice('Vehicles move by queued driving paths. Turn on GM placement to reposition freely.'); return false; }
        patch(id, cell);
      } else app.moveTacticalToken(id, cell, gm, allowOutOfTurn);
      setNotice('');
      return true;
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Move rejected.'); return false; }
  };
  const moveObstacle = (id: string, cell: BoardCell, point?: { x: number; y: number }) => {
    update(current => ({
      ...current,
      obstacles: current.obstacles.map(obstacle => obstacle.id === id ? {
        ...obstacle,
        q: cell.q,
        r: cell.r,
        ...(obstacle.displayMode === 'vertical' && point
          ? { wallEdge: nearestObstacleWallEdge(cell, point, current.grid, 1) }
          : {}),
      } : obstacle),
    }));
    setObstacleId(id);
  };
  const toggleObstacleFootprintCell = (cell: BoardCell) => {
    const obstacle = board.obstacles.find(item => item.id === obstacleId);
    if (!obstacle) return;
    const local = obstacleLocalOffsetAtCell(obstacle, cell, board.grid);
    const current = obstacle.occupiedCells ?? obstacleOccupiedCells(obstacle, board.grid)
      .map(occupied => obstacleLocalOffsetAtCell(obstacle, occupied, board.grid));
    const exists = current.some(item => item.q === local.q && item.r === local.r);
    if (exists && current.length <= 1) {
      setNotice(tr('An obstacle must affect at least one hex.'));
      return;
    }
    if (!exists && current.length >= 100) {
      setNotice(tr('An obstacle can affect at most 100 hexes.'));
      return;
    }
    update(currentBoard => ({
      ...currentBoard,
      obstacles: currentBoard.obstacles.map(item => item.id !== obstacle.id ? item : {
        ...item,
        occupiedCells: exists
          ? current.filter(offset => offset.q !== local.q || offset.r !== local.r)
          : [...current, local],
      }),
    }));
  };
  const placedCharacterIds = new Set(board.tokens.map(token => token.characterId));
  const offBoardCharacters = chars.filter(character =>
    !character.vehicle && !character.inStorage && !placedCharacterIds.has(character.id),
  );
  const boardCharactersToRemove = board.tokens.flatMap(token => {
    const character = chars.find(item => item.id === token.characterId);
    return character && !character.combatDevice ? [character] : [];
  });
  const sel = selectedId ? boardTokenFor(selectedId, board, chars) : undefined;
  const selectedTokenCharacter = sel ? chars.find(character => character.id === sel.characterId) : undefined;
  const selectedToken = sel && selectedTokenCharacter
    ? applyCharacterBoardAppearance(sel, selectedTokenCharacter)
    : sel;
  const selectedTokenId = selectedToken?.characterId ?? null;
  useEffect(() => {
    if (tab === 'token' && !selectedTokenId) setTab(null);
  }, [tab, selectedTokenId]);
  const gmActionToken = gm && !pendingPlacement
    ? board.tokens.find(token => token.characterId === selectedId)
    : undefined;
  const aTok = p.attackerId ? boardTokenFor(p.attackerId, board, chars) : undefined;
  const dTok = p.defenderId ? boardTokenFor(p.defenderId, board, chars) : undefined;
  const nameOf = (id: string | null) => chars.find(x => x.id === id)?.name
    ?? (p.pendingTrapPlacement?.character.id === id ? p.pendingTrapPlacement.character.name : translateText('None'));
  const moveSelectedGmToken = (cell: BoardCell) => {
    if (!gmTokenMoveId) return;
    const characterId = gmTokenMoveId;
    if (!board.tokens.some(token => token.characterId === characterId)) {
      setGmTokenMoveId(null);
      setNotice('');
      return;
    }
    if (!move(characterId, cell)) return;
    recordHudLog(tr('Moved {0} to {1}, {2}.', nameOf(characterId), cell.q, cell.r));
    setGmTokenMoveId(null);
    setNotice('');
  };
  const activeTurnEntry = app.initiativeEntries.find(e => e.id === app.activeEntryId)
    ?? app.initiativeEntries.find(e => e.isActive);
  const activeId = activeTurnEntry?.characterId ?? null;
  const activeWreckageCharacter = activeId
    ? chars.find(character => character.id === activeId && !!character.wreckageEscape)
    : undefined;
  const calculatorAttacker = chars.find(x => x.id === p.attackerId) ?? null;
  const hudCharacter = activeWreckageCharacter
    ?? (selectedId ? chars.find(x => x.id === selectedId) : null)
    ?? calculatorAttacker;
  const portraitCompactHud = mobileHeaderLayout && !mobileLandscape && !floatingHud && !desktopHud;
  const horizontalHudLayout = horizontalLayout || (floatingHud && !!selectedId) || portraitCompactHud;
  const hudCombatControls = hudCharacter && hudCharacter.id !== p.attackerId
    ? p.getCombatHudControlsForCharacter?.(hudCharacter.id)
    : undefined;
  const hudVehicleCharacter = hudCharacter?.vehicle
    ? hudCharacter
    : chars.find(character => character.vehicleCrew?.pilotCharacterId === hudCharacter?.id);
  const activeDriverVehicle = activeId
    ? chars.find(character => character.vehicleCrew?.pilotCharacterId === activeId
      && !!character.vehicle && !character.inStorage)
    : undefined;
  const activeDriverVehicleToken = activeDriverVehicle
    ? boardTokenFor(activeDriverVehicle.id, board, chars)
    : undefined;
  const driverMovementTurn = app.vehicleMovesOnDriverTurn && !!activeDriverVehicleToken;
  const hudVehicleToken = hudVehicleCharacter?.vehicle
    ? boardTokenFor(hudVehicleCharacter.id, board, chars)
    : undefined;
  const hudVehiclePerformance = hudVehicleCharacter?.vehicle
    ? resolveVehiclePerformance(hudVehicleCharacter.vehicle)
    : undefined;
  const hudVehicleStats = hudVehiclePerformance ? {
    currentSpeedKph: hudVehicleToken?.speedKph ?? 0,
    topSpeedKph: hudVehiclePerformance.topSpeedKph,
    accelerationKphPerRound: hudVehiclePerformance.accelerationKphPerRound,
    brakingKphPerRound: hudVehiclePerformance.brakingKphPerRound,
    turningRadiusMeters: hudVehiclePerformance.turningRadiusMeters,
  } : undefined;
  const queuedHudVehiclePath = hudVehicleToken?.path?.round === app.currentRound
    ? hudVehicleToken.path
    : undefined;
  const visibleDrivePathCells = drivePanelOpen ? pathCells : queuedHudVehiclePath?.cells ?? null;
  const visibleDrivePathBlocked = drivePanelOpen
    ? pathBlocked
    : queuedHudVehiclePath?.check === 'failure';
  const immediateDriverTurn = driverMovementTurn
    && hudCharacter?.id === activeId
    && hudVehicleCharacter?.id === activeDriverVehicle?.id;
  const drivePanelMode = hudVehicleCharacter?.id === hudCharacter?.id
    || (immediateDriverTurn && !!queuedHudVehiclePath) ? 'check' : 'plan';
  useEffect(() => {
    if (tab === 'vehicleStatus' && (!selectedId || !hudCharacter?.vehicle)) {
      setTab(null);
      return;
    }
    if (tab === 'characterStatus' && (!selectedId || !hudCharacter || hudCharacter.vehicle || hudCharacter.combatDevice)) {
      setTab(null);
    }
  }, [tab, selectedId, hudCharacter?.id, Boolean(hudCharacter?.vehicle), Boolean(hudCharacter?.combatDevice)]);
  useEffect(() => {
    if (drivePanelOpen && !hudVehicleCharacter?.vehicle) setDrivePanelOpen(false);
  }, [drivePanelOpen, hudVehicleCharacter?.id, !!hudVehicleCharacter?.vehicle]);
  useEffect(() => {
    const key = driverMovementTurn && activeDriverVehicle && activeId
      ? `${app.currentRound}:${activeId}:${activeDriverVehicle.id}`
      : null;
    if (!key) {
      autoOpenedDriverTurnRef.current = null;
      return;
    }
    if (autoOpenedDriverTurnRef.current === key) return;
    autoOpenedDriverTurnRef.current = key;
    setSelectedId(activeId);
    setTab(null);
    setPopup(null);
    setDrivePanelOpen(true);
  }, [driverMovementTurn, activeDriverVehicle?.id, activeId, app.currentRound]);
  const referencedObstacleItemIds = new Set([
    ...board.obstacles.map(obstacle => obstacle.libraryItemId).filter((id): id is string => !!id),
    ...app.tacticalMaps.flatMap(map => map.board.obstacles
      .map(obstacle => obstacle.libraryItemId).filter((id): id is string => !!id)),
    ...app.obstacleLibrary.items.flatMap(item => (item.building?.gridLayout?.props ?? [])
      .map(prop => prop.libraryItemId)),
  ]);
  const hasRoofedBuildings = board.obstacles.some(obstacle => {
    if (obstacle.displayMode !== 'building') return false;
    const roofStyle = obstacleLibraryItemFor(obstacle, app.obstacleLibrary)?.building?.roofStyle;
    return roofStyle !== undefined && roofStyle !== 'none';
  });
  const initiativeOrderActive = app.combatActive && app.initiativeEntries.length > 0;
  const helperVehicle = hudCharacter ? chars.find(character => character.vehicle && (
    character.vehicleCrew?.pilotCharacterId === hudCharacter.id
    || character.vehicleCrew?.gunnerCharacterId === hudCharacter.id
    || Object.values(character.vehicleCrew?.passengerCharacterIds ?? {}).includes(hudCharacter.id)
  )) : undefined;
  const helpCrewTargets = helperVehicle
    ? chars.filter(character => character.wreckageEscape?.brokenLimb
      && character.wreckageEscape.vehicleCharacterId === helperVehicle.id)
    : [];
  const canHelpWreckageCrew = !!hudCharacter && !!helperVehicle && helpCrewTargets.length > 0
    && activeId === hudCharacter.id && hudCharacter.currentAP > 0 && !hudCharacter.isKnockedOut
    && !hudCharacter.wreckageEscape?.brokenLimb && !(hudCharacter.injuries ?? []).some(injury => injury.isActive);
  useEffect(() => {
    setOutOfTurnApprovedId(null);
  }, [activeId, app.combatActive, app.initiativeEntries.length]);
  useEffect(() => {
    if (!popup && !movementMode && !targetingStep) setOutOfTurnApprovedId(null);
  }, [popup, movementMode, targetingStep]);
  const followActiveInitiativeEntry = () => {
    if (!activeId || initiativeManualScrollRef.current) return;
    const offset = getInitiativeAutoScrollOffset(
      initiativeLayoutsRef.current.get(activeId),
      initiativeScrollOffsetRef.current,
      initiativeViewportWidthRef.current,
    );
    if (offset !== null) {
      initiativeProgrammaticScrollUntilRef.current = Date.now() + 900;
      initiativeScrollRef.current?.scrollTo({ x: offset, animated: true });
    }
  };
  const endInitiativeMouseDrag = useCallback((event?: PointerEvent) => {
    const drag = initiativeMouseDragRef.current;
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    initiativeMouseDragRef.current = null;
    if (drag.moved) initiativeSuppressClickUntilRef.current = Date.now() + 250;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', drag.move, true);
      window.removeEventListener('pointerup', drag.end, true);
      window.removeEventListener('pointercancel', drag.end, true);
      window.removeEventListener('lostpointercapture', drag.end, true);
    }
  }, []);
  const beginInitiativeMouseDrag = useCallback((event: any) => {
    if (Platform.OS !== 'web') return;
    event.stopPropagation?.();
    if (event.pointerType !== 'mouse' || (event.button !== undefined && event.button !== 0)) return;
    event.preventDefault?.();
    endInitiativeMouseDrag();
    const drag = {
      pointerId: event.pointerId ?? 1,
      startX: event.clientX,
      startOffset: initiativeScrollOffsetRef.current,
      moved: false,
      move: (_moveEvent: PointerEvent) => {},
      end: (_endEvent: PointerEvent) => {},
    };
    drag.move = moveEvent => {
      if (moveEvent.pointerId !== drag.pointerId) return;
      if (moveEvent.buttons === 0) {
        endInitiativeMouseDrag(moveEvent);
        return;
      }
      const deltaX = moveEvent.clientX - drag.startX;
      if (Math.abs(deltaX) > 4) drag.moved = true;
      if (!drag.moved) return;
      moveEvent.preventDefault();
      moveEvent.stopPropagation();
      const nextOffset = Math.max(0, drag.startOffset - deltaX);
      initiativeScrollOffsetRef.current = nextOffset;
      initiativeScrollRef.current?.scrollTo({ x: nextOffset, animated: false });
    };
    drag.end = endEvent => endInitiativeMouseDrag(endEvent);
    initiativeMouseDragRef.current = drag;
    window.addEventListener('pointermove', drag.move, { capture: true, passive: false });
    window.addEventListener('pointerup', drag.end, true);
    window.addEventListener('pointercancel', drag.end, true);
    window.addEventListener('lostpointercapture', drag.end, true);
  }, [endInitiativeMouseDrag]);
  useEffect(() => () => endInitiativeMouseDrag(), [endInitiativeMouseDrag]);
  useEffect(() => {
    const previousActiveId = previousActiveIdRef.current;
    previousActiveIdRef.current = activeId;
    if (!activeId || activeId === previousActiveId) return;
    followActiveInitiativeEntry();
    const onlinePlayer = multiplayerCtx?.role === 'player';
    const assignedCharacterId = multiplayerCtx?.assignedCharacter?.id;
    if (onlinePlayer && assignedCharacterId !== activeId) return;
    setSelectedId(activeId);
    const activeToken = boardTokenFor(activeId, board, chars);
    if (activeToken) canvas.current?.focusOn(activeToken, true);
  }, [activeId, multiplayerCtx?.role, multiplayerCtx?.assignedCharacter?.id, board, chars]);
  const hudInitiativeEntry = app.initiativeEntries.find(e => e.characterId === hudCharacter?.id);
  const hudCurrentAP = hudInitiativeEntry?.currentAP ?? hudCharacter?.currentAP ?? 0;
  const hudMaxAP = hudInitiativeEntry?.maxAP ?? hudCharacter?.maxAP ?? 0;
  const movementActorId = movementCharacterId ?? selectedId ?? p.attackerId;
  const movementActor = movementActorId ? chars.find(character => character.id === movementActorId) : undefined;
  const movementToken = movementActorId ? board.tokens.find(token => token.characterId === movementActorId) : undefined;
  const canMove = !!movementActor && hudCharacter?.id === movementActor.id && !!movementToken && !movementActor.vehicle && !movementActor.combatDevice
    && movementActor.currentHp > 0 && !movementActor.isKnockedOut && !pendingPlacement;
  const movementTarget = movementMode ? movementDestination ?? movementHoverCell : null;
  const movementPreview = useMemo(() => {
    if (!movementMode || !movementActor || !movementToken || !movementTarget) return null;
    if (board.movementMode === 'free') {
      const preview = previewFreeWalking(
        { ...movementActor, currentAP: hudCurrentAP },
        movementToken,
        movementTarget,
        board,
        `${app.currentRound}:${activeTurnEntry?.id ?? ''}`,
        gm,
      );
      let error = preview.error;
      if (initiativeOrderActive && activeId !== movementActor.id && outOfTurnApprovedId !== movementActor.id) {
        error = 'Rules-based movement requires this character’s active turn.';
      }
      return { ...preview, error, cumulativeCost: preview.cumulativeCost };
    }
    const destinationToken = { ...movementToken, ...movementTarget };
    const destinationBlocker = boardPlacementBlocker(destinationToken, board);
    const cells = walkingPathCells(movementToken, movementTarget, board.grid);
    const blockingObstacle = movementObstacleOnPath(movementToken, cells, board);
    if (gm) {
      const blocker = blockingObstacle
        ? { kind: 'obstacle' as const, id: blockingObstacle.id, name: blockingObstacle.name }
        : destinationBlocker;
      return {
        cost: 0,
        cumulativeCost: movementToken.movementApCharged ?? 0,
        token: { ...movementToken, ...movementTarget },
        cells,
        distanceMeters: cells.length * board.metersPerCell,
        horizontalMeters: cells.length * board.metersPerCell,
        verticalMeters: 0,
        warning: null,
        points: [movementToken, movementTarget],
        error: blocker ? explainBlocker(blocker, 'Movement') : null as string | null,
      };
    }
    const preview = previewWalking(
      { ...movementActor, currentAP: hudCurrentAP },
      movementToken,
      movementTarget,
      board,
      `${app.currentRound}:${activeTurnEntry?.id ?? ''}`,
    );
    let error = preview.error;
    if (initiativeOrderActive && activeId !== movementActor.id && outOfTurnApprovedId !== movementActor.id) {
      error = 'Rules-based movement requires this character’s active turn.';
    }
    if (destinationBlocker) error = explainBlocker(destinationBlocker, 'Movement');
    return {
      cost: preview.cost,
      cumulativeCost: (movementToken.movementApCharged ?? 0) + preview.cost,
      token: preview.token,
      cells: preview.cells,
      distanceMeters: preview.cells.length * board.metersPerCell,
      horizontalMeters: preview.cells.length * board.metersPerCell,
      verticalMeters: 0,
      warning: null,
      points: [movementToken, movementTarget],
      error,
    };
  }, [movementMode, movementActor, movementToken, movementTarget, gm, board, chars, hudCurrentAP, app.currentRound, initiativeOrderActive, activeId, outOfTurnApprovedId]);
  const movementGridPathCells = movementMode
    ? board.movementMode === 'free' ? null : movementPreview?.cells ?? null
    : visibleDrivePathCells;
  const movementRangeId = selectedId ?? activeId;
  const movementRangeCharacter = movementRangeId ? chars.find(character => character.id === movementRangeId) : undefined;
  const movementRangeToken = movementRangeId
    ? board.tokens.find(token => token.characterId === movementRangeId)
    : undefined;
  const movementRangeEntry = movementRangeId
    ? app.initiativeEntries.find(entry => entry.characterId === movementRangeId)
    : undefined;
  const movementRangeCells = useMemo(() => {
    if (board.movementMode === 'free' || !movementRangeCharacter || !movementRangeToken || movementRangeCharacter.vehicle || movementRangeCharacter.combatDevice) return [];
    return reachableWalkingCells(
      { ...movementRangeCharacter, currentAP: movementRangeEntry?.currentAP ?? movementRangeCharacter.currentAP },
      movementRangeToken,
      board,
      `${app.currentRound}:${movementRangeEntry?.id ?? ''}`,
    );
  }, [movementRangeCharacter, movementRangeToken, movementRangeEntry, board, app.currentRound]);
  // Everyone sees the active character's aim, even when their own calculator targets someone else.
  const remoteAim = activeId
    ? multiplayerCtx?.remoteAims.find(aim => aim.attackerId === activeId && !!aim.defenderId) ?? null
    : null;
  const localActiveAim = activeId && p.attackerId === activeId && p.defenderId
    ? { attackerId: p.attackerId, defenderId: p.defenderId }
    : null;
  const visualAim = multiplayerCtx?.role === 'host'
    ? remoteAim ?? localActiveAim
    : localActiveAim ?? remoteAim;
  const visualAimATok = visualAim ? boardTokenFor(visualAim.attackerId, board, chars) : undefined;
  const visualAimDTok = visualAim?.defenderId ? boardTokenFor(visualAim.defenderId, board, chars) : undefined;
  const visualAimFacing = visualAimATok && visualAimDTok
    ? facingToward(visualAimATok, visualAimDTok, board.grid)
    : null;
  const displayedFacingPreview = facingPreview ?? (
    visualAim && visualAimFacing !== null
      ? { characterId: visualAim.attackerId, facing: visualAimFacing }
      : null
  );
  const sightline = useMemo(
    () => visualAimATok && visualAimDTok
      ? boardSightline(visualAimATok, visualAimDTok, board)
      : aTok && dTok ? boardSightline(aTok, dTok, board) : null,
    [aTok, dTok, visualAimATok, visualAimDTok, board],
  );
  const renderedBoard = useMemo<TacticalBoard>(() => {
    const charactersById = new Map(boardCharacters.map(character => [character.id, character]));
    const tokens = board.tokens.map(token => {
      const character = charactersById.get(token.characterId);
      const movementFacing = movementMode && movementTarget && token.characterId === movementActor?.id
        ? facingToward(token, movementTarget, board.grid)
        : null;
      const drivingFacing = character?.vehicle && token.path?.check === 'success' ? token.path.facing : null;
      const previewFacing = movementFacing ?? drivingFacing;
      const movementPosition = board.movementMode === 'free' && movementMode
        && token.characterId === movementActor?.id && movementPreview?.distanceMeters
        ? { q: movementPreview.token.q, r: movementPreview.token.r }
        : null;
      const previewToken = {
        ...token,
        ...(movementPosition ?? {}),
        ...(previewFacing === null ? {} : { facing: previewFacing }),
      };
      return character ? applyCharacterBoardAppearance(previewToken, character) : previewToken;
    });
    if (pendingPlacement) {
      const character = charactersById.get(pendingPlacement.characterId);
      const previewToken = character ? applyCharacterBoardAppearance(pendingPlacement, character) : pendingPlacement;
      return {
        ...board,
        tokens: [...tokens.filter(token => token.characterId !== pendingPlacement.characterId), previewToken],
      };
    }
    return tokens.some((token, index) => token !== board.tokens[index]) ? { ...board, tokens } : board;
  }, [board, boardCharacters, pendingPlacement, movementMode, movementTarget, movementActor, movementPreview]);
  const cameraControlsEnabled = !gmTokenMoveId && !movementMode;
  const tokenDragEnabled = pendingPlacement
    ? true
    : ((!!selectedId && !gm && !gmTokenMoveId && !movementMode && !targetingStep
      && tab !== 'blast' && tab !== 'place' && tab !== 'spawn' && tab !== 'obstacles')
      || (board.movementMode === 'free' && movementMode && !!movementActor));
  const recordHudLog = useCallback((entry: string, persist = true, apSpent?: number) => {
    const loggedEntry = appendApSpentToCombatLog(entry, apSpent);
    setHudLogEntries(current => [...current, loggedEntry].slice(-4));
    if (persist) app.addCombatLogEntry(loggedEntry, 'action');
  }, [app.addCombatLogEntry]);
  const requestCombatLogReset = () => {
    if (!app.combatLogEntries.length) return;
    const clear = () => {
      app.clearCombatLogEntries();
      setHudLogEntries([]);
    };
    const title = 'Clear combat log?';
    const message = 'This removes all recorded combat log entries from the current campaign.';
    if (Platform.OS === 'web') {
      void localizedConfirm(title, message).then(confirmed => { if (confirmed) clear(); });
      return;
    }
    LocalizedAlert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: clear },
    ]);
  };
  const clearTargetSelection = () => {
    setTargetingStep(null);
    setTargetingAttackerId(null);
  };
  const closeStatusPanel = () => {
    clearTargetSelection();
    setNotice('');
    setTab(null);
  };
  const beginDefenderSelection = (characterId: string) => {
    setObstacleId(null);
    setMovingObstacleId(null);
    setEditingObstacleFootprint(false);
    setTargetingAttackerId(characterId);
    setTargetingStep('defender');
    setNotice(tr('Tap a token to set the target.'));
  };
  const withTurnOrderWarning = (characterId: string, proceed: () => void) => {
    if (!initiativeOrderActive || activeId === characterId || outOfTurnApprovedId === characterId) {
      proceed();
      return;
    }
    const message = activeId
      ? tr(
        'Acting with {0} while {1} has the active turn will interrupt the turn order. Initiative will not change, and {1} will keep their remaining AP. To resume, reselect {1} in the initiative tracker and end their turn, or adjust the initiative order manually.',
        nameOf(characterId),
        nameOf(activeId),
      )
      : tr('There is no active turn in the initiative order. Acting with {0} will be outside turn order. Continue?', nameOf(characterId));
    const accept = () => {
      setOutOfTurnApprovedId(characterId);
      proceed();
    };
    if (Platform.OS === 'web') {
      void pipBoyDialog.confirm(tr('Interrupt turn order?'), message).then(confirmed => { if (confirmed) accept(); });
    } else {
      LocalizedAlert.alert(tr('Interrupt turn order?'), message, [
        { text: tr('CANCEL'), style: 'cancel' },
        { text: tr('PROCEED'), onPress: accept },
      ]);
    }
  };
  const requestTargetSelection = (characterId: string) => {
    const character = chars.find(item => item.id === characterId);
    if (!character || character.inStorage) return;
    withTurnOrderWarning(characterId, () => beginDefenderSelection(characterId));
  };

  const profile = p.areaProfiles.find(x => x.id === blastId);
  const zones = useMemo(() => blastZones(profile, app.areaProfileRangeOverrides), [profile, app.areaProfileRangeOverrides]);
  const blastZoneCellHighlights = useMemo(() => tab === 'blast'
    ? buildBlastZoneCellHighlights(board, impact, zones, ZONE_COLORS)
    : EMPTY_BLAST_ZONE_CELLS,
  [tab, board.grid, board.columns, board.rows, board.metersPerCell, impact?.q, impact?.r, zones]);
  const blastTargetIds = useMemo(() => {
    if (tab !== 'blast' || !impact) return [];
    const assignments = assignBlastTargets(board, zones, impact, visibleTokens(board, chars));
    return Object.entries(assignments)
      .filter(([, zoneId]) => !!zoneId)
      .map(([characterId]) => characterId);
  }, [tab, board, chars, zones, impact?.q, impact?.r]);
  const targetingBlastProfile = useMemo(
    () => p.targetingBlastProfileId
      ? p.areaProfiles.find(candidate => candidate.id === p.targetingBlastProfileId)
      : undefined,
    [p.targetingBlastProfileId, p.areaProfiles],
  );
  const selectedDeviceBlastProfileId = selectedTokenCharacter?.combatDevice
    ? p.deviceBlastProfileIds?.[selectedTokenCharacter.id]
    : undefined;
  const selectedDeviceBlastProfile = useMemo(
    () => selectedDeviceBlastProfileId
      ? p.areaProfiles.find(candidate => candidate.id === selectedDeviceBlastProfileId)
      : undefined,
    [selectedDeviceBlastProfileId, p.areaProfiles],
  );
  const selectedDeviceBlastZones = useMemo(
    () => blastZones(selectedDeviceBlastProfile, app.areaProfileRangeOverrides),
    [selectedDeviceBlastProfile, app.areaProfileRangeOverrides],
  );
  const selectedDeviceBlastZoneCellHighlights = useMemo(() => {
    if (tab === 'blast' || !selectedDeviceBlastProfile || !sel) return EMPTY_BLAST_ZONE_CELLS;
    return buildBlastZoneCellHighlights(
      board,
      { q: sel.q, r: sel.r },
      selectedDeviceBlastZones,
      ZONE_COLORS,
    );
  }, [
    tab,
    selectedDeviceBlastProfile,
    sel?.q,
    sel?.r,
    board.grid,
    board.columns,
    board.rows,
    board.metersPerCell,
    selectedDeviceBlastZones,
  ]);
  const targetingBlastZones = useMemo(
    () => blastZones(targetingBlastProfile, app.areaProfileRangeOverrides),
    [targetingBlastProfile, app.areaProfileRangeOverrides],
  );
  const targetingBlastZoneCellHighlights = useMemo(() => {
    if (tab === 'blast' || p.attackResolved || !p.defenderId || !targetingBlastProfile || !dTok) {
      return EMPTY_BLAST_ZONE_CELLS;
    }
    return buildBlastZoneCellHighlights(
      board,
      { q: dTok.q, r: dTok.r },
      targetingBlastZones,
      ZONE_COLORS,
    );
  }, [
    tab,
    p.attackResolved,
    p.defenderId,
    targetingBlastProfile,
    dTok?.q,
    dTok?.r,
    board.grid,
    board.columns,
    board.rows,
    board.metersPerCell,
    targetingBlastZones,
  ]);
  const displayedBlastZoneCellHighlights = tab === 'blast'
    ? blastZoneCellHighlights
    : selectedDeviceBlastZoneCellHighlights.length
      ? selectedDeviceBlastZoneCellHighlights
      : targetingBlastZoneCellHighlights;
  const rings = useMemo(() => zones.map((z, i) => ({
    radius: z.maxDistance / board.metersPerCell + 0.5,
    color: ZONE_COLORS[i % ZONE_COLORS.length],
  })), [zones, board.metersPerCell]);

  const burst = useMemo(() => {
    const aim = p.burstAim ?? dTok;
    const aimCharacterId = p.burstAimTargetId ?? p.defenderId;
    if (!p.isBurst || !aTok || !aim || !aimCharacterId) return null;
    const cone = burstCone(aTok, aim, board.grid, p.burstRangeCells);
    const inside = board.tokens.filter(t => t.characterId !== aTok.characterId
      && t.characterId !== aimCharacterId
      && chars.some(character => character.id === t.characterId && !character.inStorage
        && character.currentHp > 0 && !character.combatDevice)
      && burstConeContainsCell(aTok, aim, t, board.grid, p.burstRangeCells))
      .sort((a, b) => tokenDistance(aTok, a, board) - tokenDistance(aTok, b, board));
    return { aim, aimCharacterId, cone, inside };
  }, [p.isBurst, p.burstRangeCells, p.burstAim, p.burstAimTargetId, p.defenderId, aTok, dTok, board, chars]);
  const burstTargetIds = useMemo(
    () => burst?.inside.map(target => target.characterId),
    [burst],
  );
  const followupTargetIndex = p.burstFollowupActive
    ? burst?.inside.findIndex(token => token.characterId === dTok?.characterId) ?? -1
    : -1;
  const nextStrayTarget = burst?.inside[p.burstFollowupActive ? followupTargetIndex + 1 : 0];

  const onTap = (cell: BoardCell, hit: BoardHit | null, point?: { x: number; y: number }, position: BoardCell = cell) => {
    if (targetingStep && hit?.kind !== 'token' && hit?.kind !== 'crew') return;
    if (pendingPlacement) {
      const destination = { ...pendingPlacement, q: cell.q, r: cell.r };
      const blocker = boardPlacementBlocker(destination, board);
      if (blocker) { setNotice(explainBlocker(blocker, 'Placement')); return; }
      setPendingPlacement(destination);
      setNotice('');
      return;
    }
    if (gmTokenMoveId && board.movementMode === 'free') {
      moveSelectedGmToken(position);
      return;
    }
    if (gmTokenMoveId) {
      moveSelectedGmToken(cell);
      return;
    }
    if (movementMode) {
      setMovementDestination(board.movementMode === 'free' ? position : cell);
      setMovementHoverCell(null);
      setNotice('');
      return;
    }
    if (tab === 'obstacles' && pendingObstaclePlacement) {
      if (hit) {
        setNotice('That cell is occupied. Choose an open hex or cancel placement.');
        return;
      }
      if (board.obstacles.length >= 100) {
        setNotice(tr('The board holds at most 100 obstacles.'));
        return;
      }
      const id = `obs-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      try {
        app.updateTacticalBoard(current => ({
          ...current,
          obstacles: [...current.obstacles, {
            id,
            name: pendingObstaclePlacement.name,
            libraryItemId: pendingObstaclePlacement.id,
            q: cell.q,
            r: cell.r,
            width: pendingObstaclePlacement.width,
            length: pendingObstaclePlacement.length,
            displayMode: pendingObstaclePlacement.displayMode ?? 'flat',
            ...(pendingObstaclePlacement.displayMode === 'vertical' ? {
              thickness: pendingObstaclePlacement.defaultThickness ?? DEFAULT_OBSTACLE_THICKNESS_METERS,
              wallEdge: point ? nearestObstacleWallEdge(cell, point, board.grid, 1) : 0,
            } : {}),
            facing: 0,
            height: pendingObstaclePlacement.defaultHeight ?? DEFAULT_OBSTACLE_HEIGHT_METERS,
            extrusionHeight: pendingObstaclePlacement.defaultExtrusionHeight ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
            ...(pendingObstaclePlacement.occupiedCells
              ? { occupiedCells: pendingObstaclePlacement.occupiedCells.map(cell => ({ ...cell })) }
              : {}),
            elevation: 0,
            blocksMovement: pendingObstaclePlacement.blocksMovement ?? false,
            blocksSight: pendingObstaclePlacement.blocksSight ?? false,
            climbable: pendingObstaclePlacement.climbable ?? false,
            ...(pendingObstaclePlacement.fo3ModelPath ? { collisionEnabled: pendingObstaclePlacement.collisionEnabled !== false } : {}),
            ...(pendingObstaclePlacement.displayMode === 'building' ? { buildingRulesVersion: 1 as const } : {}),
            ...(pendingObstaclePlacement.displayMode === 'building' && pendingObstaclePlacement.building?.doorwaySide
              ? {
                doorwaySide: pendingObstaclePlacement.building.doorwaySide,
                doorwayWidth: pendingObstaclePlacement.building.doorwayWidth ?? 1,
                doorwayHeight: pendingObstaclePlacement.building.doorwayHeight ?? 2,
                doorwayOffset: pendingObstaclePlacement.building.doorwayOffset,
                doorwayBlocksMovement: pendingObstaclePlacement.building.doorwayBlocksMovement ?? false,
                doorwayBlocksSight: pendingObstaclePlacement.building.doorwayBlocksSight ?? false,
              }
              : {}),
            providesCover: pendingObstaclePlacement.providesCover ?? false,
            difficultTerrain: pendingObstaclePlacement.difficultTerrain ?? false,
          }],
        }));
      } catch (error) {
        setNotice(error instanceof Error ? error.message : tr('Obstacle placement could not be saved.'));
        return;
      }
      setMovingObstacleId(null);
      setEditingObstacleFootprint(false);
      setNotice('');
      return;
    }
    if (editingObstacleFootprint && obstacleId) {
      toggleObstacleFootprintCell(cell);
      return;
    }
    if (movingObstacleId) {
      moveObstacle(movingObstacleId, cell, point);
      setMovingObstacleId(null);
      setNotice('');
      return;
    }
    if ((tab === null || tab === 'obstacles') && !targetingStep && hit?.kind === 'obstacle') {
      setSelectedId(null);
      setTargetDistanceDismissed(true);
      clearTargetSelection();
      setObstacleId(hit.id);
      setTab(null);
      setMovingObstacleId(null);
      setEditingObstacleFootprint(false);
      setNotice('');
      return;
    }
    if ((tab === null || tab === 'obstacles') && !targetingStep && obstacleId) {
      setObstacleId(null);
      setMovingObstacleId(null);
      setEditingObstacleFootprint(false);
    }
    if (tab === 'blast' && pendingTrapPlacementId) {
      const placementToken = makeBoardToken(`pending-${pendingTrapPlacementId}`, cell);
      const blocker = boardPlacementBlocker(placementToken, board);
      if (blocker) { setNotice(explainBlocker(blocker, 'Placement')); return; }
      if (!p.onTrapPlacementRequest) {
        setNotice(tr('Trap placement is unavailable right now.'));
        return;
      }
      if (p.onTrapPlacementRequest(pendingTrapPlacementId, cell)) {
        setPendingTrapPlacementId(null);
        setNotice('');
      }
      return;
    }
    if (tab === 'blast') { setImpact(cell); return; }
    if (gm && !targetingStep && hit?.kind === 'token') {
      clearTargetSelection();
      setPopup(null);
      setObstacleId(null);
      setSelectedId(hit.id);
      setTargetDistanceDismissed(false);
      setTab(null);
      setNotice('');
      recordHudLog(tr('Selected: {0}', nameOf(hit.id)), false);
      return;
    }
    if (gm && !targetingStep && hit?.kind === 'crew') {
      setSelectedId(null);
      setTargetDistanceDismissed(true);
      clearTargetSelection();
      setGmTokenMoveId(null);
      setNotice('');
      if (tab === 'vehicleStatus' || tab === 'characterStatus') closeStatusPanel();
      return;
    }
    if (hit?.kind === 'token' || hit?.kind === 'crew') {
      if (targetingStep === 'attacker') {
        setSelectedId(hit.id);
        setTargetDistanceDismissed(false);
        requestTargetSelection(hit.id);
        return;
      }
      if (targetingStep === 'defender') {
        const attackerId = targetingAttackerId ?? p.attackerId;
        if (hit.id === attackerId) {
          setNotice(tr('Choose someone other than the attacker as the defender.'));
          return;
        }
        if (!attackerId) return;
        faceTokenToward(attackerId, hit.id);
        p.onAttackerChange(attackerId);
        p.onDefenderChange(hit.id);
        p.onTargetAimed?.();
        if (p.aimingSpendsAP) setPopup('attack');
        clearTargetSelection();
        setNotice('');
        setSelectedId(attackerId);
        setTargetDistanceDismissed(false);
        recordHudLog(tr('Attacker: {0}', nameOf(attackerId)), false);
        recordHudLog(tr('Target: {0}', nameOf(hit.id)), false);
        return;
      }
      recordHudLog(tr('Selected: {0}', nameOf(hit.id)), false);
      setSelectedId(hit.id); setObstacleId(null);
      setTargetDistanceDismissed(false);
      if (tab === 'token') setTab(null);
    } else if (!targetingStep && hit?.kind === 'obstacle') {
      setSelectedId(null);
      setTargetDistanceDismissed(true);
      clearTargetSelection();
      setObstacleId(hit.id);
      setTab('obstacles');
    }
    else {
      setSelectedId(null);
      setTargetDistanceDismissed(true);
      clearTargetSelection();
      setObstacleId(null);
      setNotice('');
      if (tab === 'vehicleStatus' || tab === 'characterStatus') closeStatusPanel();
      else if (tab === 'token') setTab(null);
    }
  };
  const cancelMovement = () => {
    setMovementMode(false);
    setMovementCharacterId(null);
    setMovementDestination(null);
    setMovementHoverCell(null);
    setNotice('');
  };
  const selectInitiativeCombatant = (characterId: string) => {
    if (pendingPlacement) return;
    if (movementMode) cancelMovement();
    if (gmTokenMoveId) setGmTokenMoveId(null);
    initiativeManualScrollRef.current = false;
    setSelectedId(characterId);
    setObstacleId(null);

    if (targetingStep === 'attacker') {
      requestTargetSelection(characterId);
    } else if (targetingStep === 'defender') {
      const attackerId = targetingAttackerId ?? p.attackerId;
      if (characterId === attackerId) {
        setNotice(tr('Choose someone other than the attacker as the defender.'));
        return;
      }
      if (!attackerId) return;
      faceTokenToward(attackerId, characterId);
      p.onAttackerChange(attackerId);
      p.onDefenderChange(characterId);
      p.onTargetAimed?.();
      if (p.aimingSpendsAP) setPopup('attack');
      clearTargetSelection();
      setNotice('');
      setSelectedId(attackerId);
      recordHudLog(tr('Attacker: {0}', nameOf(attackerId)), false);
      recordHudLog(tr('Target: {0}', nameOf(characterId)), false);
    } else {
      recordHudLog(tr('Selected: {0}', nameOf(characterId)), false);
    }
    if (tab === 'token') setTab(null);
  };
  const beginGmTokenMove = () => {
    if (!gmActionToken) return;
    cancelMovement();
    setGmTokenMoveId(gmActionToken.characterId);
    clearTargetSelection();
    setPopup(null);
    setTab(null);
    setNotice('');
  };
  const cancelGmTokenMove = () => {
    setGmTokenMoveId(null);
    setNotice('');
  };
  const removeTokenFromBoard = (characterId: string) => {
    const token = board.tokens.find(candidate => candidate.characterId === characterId);
    if (!token) return;
    try {
      const character = chars.find(candidate => candidate.id === characterId);
      if (character && !character.boardAppearance) {
        const legacyAppearance = boardAppearanceFromToken(token);
        if (legacyAppearance) app.updateCharacter({ ...character, boardAppearance: legacyAppearance });
      }
      app.updateTacticalBoard(current => ({
        ...current,
        tokens: current.tokens.filter(token => token.characterId !== characterId),
      }));
      setSelectedId(current => current === characterId ? null : current);
      setGmTokenMoveId(current => current === characterId ? null : current);
      setNotice('');
      recordHudLog(tr('Removed {0} from the board.', nameOf(characterId)));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : tr('Board update rejected.'));
    }
  };
  const removeGmTokenFromBoard = () => {
    if (gmActionToken) removeTokenFromBoard(gmActionToken.characterId);
  };
  const toggleGmPlacement = () => {
    setDrivePanelOpen(false);
    setGm(enabled => !enabled);
    setGmTokenMoveId(null);
    cancelMovement();
    clearTargetSelection();
    setPopup(null);
    setTab(null);
    setNotice('');
  };
  const beginMovement = () => {
    if (!canMove) return;
    const startMovement = () => {
      setDrivePanelOpen(false);
      setObstacleId(null);
      setMovingObstacleId(null);
      setEditingObstacleFootprint(false);
      setGmTokenMoveId(null);
      setMovementCharacterId(movementActor?.id ?? null);
      setMovementDestination(null);
      setMovementHoverCell(null);
      setMovementMode(true);
      clearTargetSelection();
      setPopup(null);
      setTab(null);
      setNotice('');
    };
    if (movementActor) withTurnOrderWarning(movementActor.id, startMovement);
  };
  const beginFreeDragMovement = (characterId: string) => {
    if (board.movementMode !== 'free' || pendingPlacement || gmTokenMoveId) return;
    const character = chars.find(item => item.id === characterId);
    if (!character || character.vehicle || character.combatDevice) return;
    setMovementCharacterId(characterId);
    setMovementDestination(null);
    setMovementHoverCell(null);
    setMovementMode(true);
    clearTargetSelection();
    setPopup(null);
    setTab(null);
  };
  const confirmMovement = () => {
    const destination = movementDestination ?? movementHoverCell;
    const characterId = movementCharacterId ?? movementActor?.id;
    if (!movementMode || !characterId || !destination || !movementPreview || movementPreview.error || movementPreview.distanceMeters < 0.001) return;
    if (move(characterId, destination, outOfTurnApprovedId === characterId)) {
      const movedMeters = Math.round(movementPreview.cells.length * board.metersPerCell * 100) / 100;
      const loggedMeters = board.movementMode === 'free'
        ? Math.round(movementPreview.distanceMeters * 100) / 100
        : movedMeters;
      recordHudLog(tr('{0} moves {1} meters.', nameOf(characterId), loggedMeters), true, movementPreview.cost);
      cancelMovement();
    }
  };
  const handleTokenDrop = (characterId: string, cell: BoardCell, position: BoardCell = cell) => {
    setSelectedId(characterId);
    if (pendingPlacement?.characterId === characterId) {
      move(characterId, cell);
      return;
    }
    if (pendingPlacement) return;
    const token = board.tokens.find(item => item.characterId === characterId);
    const destination = board.movementMode === 'free' ? position : cell;
    if (!token || (token.q === destination.q && token.r === destination.r)) return;
    if (isVehicle(characterId)) {
      setNotice(tr('Vehicles move by queued driving paths. Turn on GM placement to reposition freely.'));
      return;
    }
    withTurnOrderWarning(characterId, () => {
      setObstacleId(null);
      setMovingObstacleId(null);
      setEditingObstacleFootprint(false);
      if (board.movementMode === 'free') {
        setMovementCharacterId(characterId);
        setMovementDestination(destination);
        setMovementHoverCell(null);
        setMovementMode(true);
      } else {
        setMovementCharacterId(characterId);
        setMovementDestination(cell);
        setMovementHoverCell(null);
        setMovementMode(true);
      }
      clearTargetSelection();
      setPopup(null);
      setTab(null);
      setNotice('');
    });
  };
  const openTab = (t: Tab) => {
    setDrivePanelOpen(false);
    cancelMovement();
    clearTargetSelection();
    setGmTokenMoveId(null);
    setMapMenuOpen(false);
    const nextTab = tab === t ? null : t;
    if (nextTab !== 'blast') setPendingTrapPlacementId(null);
    if (nextTab !== 'obstacles') {
      setPendingObstaclePlacement(null);
      setEditingObstacleFootprint(false);
      setMovingObstacleId(null);
    }
    if (nextTab !== null) setObstacleId(null);
    setTab(nextTab);
    setPathCells(null);
    if (t === 'place') completeAction('visualizer-place-opened');
  };
  const activateBlastPlacement = (profileId?: string) => {
    if (tab === 'blast') {
      openTab('blast');
      return;
    }
    openTab('blast');
    const activeProfile = profileId ?? p.activeBlastProfileId ?? undefined;
    if (activeProfile) setBlastId(activeProfile);
    const defenderToken = board.tokens.find(token => token.characterId === p.defenderId);
    if (defenderToken) setImpact({ q: defenderToken.q, r: defenderToken.r });
  };
  const toggleDrivingPanel = () => {
    if (drivePanelOpen) {
      setDrivePanelOpen(false);
      return;
    }
    const openDrivingPanel = () => {
      cancelMovement();
      clearTargetSelection();
      setGmTokenMoveId(null);
      setPopup(null);
      setTab(null);
      setMapMenuOpen(false);
      setMapEditor(null);
      setObstacleId(null);
      setMovingObstacleId(null);
      setEditingObstacleFootprint(false);
      setPathCells(null);
      setPathBlocked(false);
      setNotice('');
      setDrivePanelOpen(true);
    };
    const turnOwnerId = immediateDriverTurn
      ? hudCharacter?.id
      : drivePanelMode === 'check' ? hudVehicleCharacter?.id : hudCharacter?.id;
    if (turnOwnerId) withTurnOrderWarning(turnOwnerId, openDrivingPanel);
  };
  const openTokenSettings = () => {
    const characterId = hudCharacter?.id;
    if (!characterId) return;
    const token = boardTokenFor(characterId, board, chars);
    if (!token) return;
    setDrivePanelOpen(false);
    cancelMovement();
    setGmTokenMoveId(null);
    setPopup(null);
    clearTargetSelection();
    setObstacleId(null);
    setMovingObstacleId(null);
    setEditingObstacleFootprint(false);
    setSelectedId(token.characterId);
    setTab('token');
    setNotice('');
  };
  const beginTargetSelection = () => {
    if (pendingPlacement) return;
    setDrivePanelOpen(false);
    cancelMovement();
    setGmTokenMoveId(null);
    setPopup(null);
    setTab(null);
    if (targetingStep) {
      clearTargetSelection();
      setNotice('');
      return;
    }
    const candidateId = selectedId ?? p.attackerId;
    if (candidateId && chars.some(character => character.id === candidateId && !character.inStorage)) {
      requestTargetSelection(candidateId);
      return;
    }
    setTargetingAttackerId(null);
    setTargetingStep('attacker');
    setNotice(tr('Tap a token to set the attacker.'));
  };
  const openTargetedAttackMenu = () => {
    const selectedOption = p.targetedAttackOptions.find(option => option.selected)
      ?? p.targetedAttackOptions[0];
    setPendingTargetedAttackKey(selectedOption?.key ?? null);
    setTargetedAttackMenuOpen(true);
  };
  const cancelTargeting = () => {
    clearTargetSelection();
    setNotice('');
  };
  const stagePlacement = (character: Character, keepSpawnPanel = false, initialCell?: BoardCell) => {
    if (character.inStorage) return;
    cancelMovement();
    setGmTokenMoveId(null);
    const center = initialCell ? { ...initialCell } : { ...centerRef.current };
    const existing = board.tokens.find(token => token.characterId === character.id);
    const draft = existing
      ? { ...existing, q: center.q, r: center.r }
      : makeBoardToken(character.id, center, !!character.vehicle, character.vehicle ? vehicleBoardFootprint(character.vehicle) : undefined);
    setPendingPlacement(draft);
    setSelectedId(character.id);
    setTab(keepSpawnPanel ? 'spawn' : null);
    if (character.combatDevice) setPopup(null);
    recordHudLog(tr('Selected: {0}', character.name), false);
  };
  useEffect(() => {
    if (!p.actionMenuDismissRequest) return;
    setPopup(current => current === 'actions' ? null : current);
  }, [p.actionMenuDismissRequest]);
  useEffect(() => {
    const pending = p.pendingTrapPlacement;
    if (!pending) return;
    stagePlacement(pending.character, false, pending.initialCell ?? undefined);
  }, [p.pendingTrapPlacement?.character.id]);
  const beginPlacement = (characterId: string) => {
    const character = chars.find(item => item.id === characterId);
    if (character) stagePlacement(character);
  };
  const requestCharacterPlacement = (characterId: string) => {
    const character = chars.find(item => item.id === characterId);
    if (!character) return;
    const assignment = findVehicleCrewAssignment(chars, characterId);
    if (!assignment) {
      stagePlacement(character);
      return;
    }
    const role = assignment.seat.kind === 'pilot'
      ? tr('pilot')
      : assignment.seat.kind === 'gunner'
        ? tr('gunner')
        : tr('passenger (seat {0})', assignment.seat.seatNumber);
    const title = tr('Character in Vehicle');
    const message = tr(
      '{0} is currently assigned as {1} in {2}. If you continue, confirming placement will remove them from that vehicle. Continue?',
      character.name,
      role,
      assignment.vehicle.name,
    );
    const proceed = () => stagePlacement(character);
    if (Platform.OS === 'web') {
      void localizedConfirm(title, message).then(confirmed => { if (confirmed) proceed(); });
      return;
    }
    LocalizedAlert.alert(title, message, [
      { text: tr('CANCEL'), style: 'cancel' },
      { text: tr('PROCEED'), onPress: proceed },
    ]);
  };
  const confirmPlacement = () => {
    if (!pendingPlacement) return;
    const blocker = boardPlacementBlocker(pendingPlacement, board);
    if (blocker) { setNotice(explainBlocker(blocker, 'Placement')); return; }
    const pendingDevice = p.pendingTrapPlacement?.character;
    if (pendingDevice?.id === pendingPlacement.characterId) {
      if (!p.onConfirmTrapPlacement) {
        setNotice(tr('Trap placement is unavailable right now.'));
        return;
      }
      p.onConfirmTrapPlacement(pendingDevice, pendingPlacement);
      setPendingPlacement(null);
      setPopup(null);
      setNotice('');
      return;
    }
    try {
      const savePlacementToken = (current: TacticalBoard) => {
        const exists = current.tokens.some(token => token.characterId === pendingPlacement.characterId);
        return {
          ...current,
          tokens: exists
            ? current.tokens.map(token => token.characterId === pendingPlacement.characterId ? pendingPlacement : token)
            : [...current.tokens, pendingPlacement],
        };
      };
      const assignment = findVehicleCrewAssignment(chars, pendingPlacement.characterId);
      if (assignment) {
        assignVehicleSeatExclusive({
          characters: chars,
          vehicleId: assignment.vehicle.id,
          seat: assignment.seat,
          crewId: undefined,
          updateCharacter: app.updateCharacter,
          updateBoard: updateBoard => app.updateTacticalBoard(current => savePlacementToken(updateBoard(current))),
        });
      } else {
        app.updateTacticalBoard(savePlacementToken);
      }
      recordHudLog(tr('Moved {0} to {1}, {2}.', nameOf(pendingPlacement.characterId), pendingPlacement.q, pendingPlacement.r));
      setPendingPlacement(null);
      setNotice('');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Placement could not be saved.');
    }
  };
  const cancelPlacement = () => {
    if (p.pendingTrapPlacement?.character.id === pendingPlacement?.characterId) {
      p.onCancelTrapPlacement?.();
      setPendingPlacement(null);
      setSelectedId(null);
      setPopup(null);
      setNotice('');
      return;
    }
    if (pendingPlacement) recordHudLog(tr('Selected: {0}', nameOf(pendingPlacement.characterId)), false);
    setPendingPlacement(null);
  };
  const tools: { t: Exclude<Tab, null>; icon: FeatherName | 'car'; label: string }[] = [
    { t: 'place', icon: 'user-plus', label: 'PLACE CHARACTER' },
    { t: 'spawn', icon: 'car', label: 'SPAWN' },
    { t: 'blast', icon: 'target', label: 'TRAPS / AOE DAMAGE' },
  ];

  const closeTopmostVisualizerLayerRef = useRef<() => boolean>(() => false);
  const closeTopmostVisualizerLayer = () => {
    if (encounterPickerOpen) {
      setEncounterPickerOpen(false);
      return true;
    }
    if (showCombatLog) {
      setShowCombatLog(false);
      return true;
    }
    if (calc) {
      setCalc(false);
      return true;
    }
    if (floatingOpen) {
      setFloatCalc(false);
      return true;
    }
    if (targetedAttackMenuOpen) {
      setTargetedAttackMenuOpen(false);
      setPendingTargetedAttackKey(null);
      return true;
    }
    if (p.aimPopupOverlay) {
      p.onCloseAimPopupOverlay?.();
      return true;
    }
    if (popup) {
      setPopup(null);
      return true;
    }
    if (initiativePopupOpen) {
      setInitiativePopupOpen(false);
      p.onCloseInitiativeTracker();
      return true;
    }
    if (drivePanelOpen) {
      setDrivePanelOpen(false);
      return true;
    }
    if (mapEditor) {
      setMapEditor(null);
      return true;
    }
    if (mapMenuOpen) {
      setMapMenuOpen(false);
      return true;
    }
    if (p.pendingTrapPlacement) {
      p.onCancelTrapPlacement?.();
      return true;
    }
    if (pendingPlacement) {
      cancelPlacement();
      return true;
    }
    if (pendingObstaclePlacement) {
      setPendingObstaclePlacement(null);
      return true;
    }
    if (gmTokenMoveId) {
      setGmTokenMoveId(null);
      setNotice('');
      return true;
    }
    if (movementMode) {
      cancelMovement();
      return true;
    }
    if (targetingStep) {
      clearTargetSelection();
      setNotice('');
      return true;
    }
    if (helpCrewOpen) {
      setHelpCrewOpen(false);
      return true;
    }
    if (tab) {
      closeStatusPanel();
      return true;
    }
    if (obstacleId || facingPreview) {
      setObstacleId(null);
      setFacingPreview(null);
      return true;
    }
    return false;
  };
  closeTopmostVisualizerLayerRef.current = closeTopmostVisualizerLayer;
  useEffect(() => {
    const handler = () => closeTopmostVisualizerLayerRef.current();
    p.onRegisterBackHandler?.(handler);
    return () => p.onRegisterBackHandler?.(null);
  }, [p.onRegisterBackHandler]);

  const dist = aTok && dTok ? tokenDistance(aTok, dTok, board) : null;
  const displayedDistance = !targetDistanceDismissed && selectedId === p.attackerId ? dist : null;
  const shotReadoutDistance = p.aimingSpendsAP && !p.apSpent ? null : displayedDistance;
  const wreckageEscapePrompt = !movementMode && !gmTokenMoveId
    ? hudCharacter?.wreckageEscape
    : undefined;
  const showTargetPrompt = !movementMode && !gmTokenMoveId
    && (targetingStep !== null || shotReadoutDistance !== null || !!wreckageEscapePrompt);
  const targetingRangeProfile = useMemo<TargetingRangeProfile | undefined>(() => {
    const profile = p.targetingRangeProfile;
    return profile ? { ...profile } : undefined;
  }, [
    p.targetingRangeProfile?.effectiveWeaponRange,
    p.targetingRangeProfile?.statRange,
    p.targetingRangeProfile?.meleeOrUnarmed,
    p.targetingRangeProfile?.doubleShot,
    p.targetingRangeProfile?.canAttack,
  ]);
  const targetingHighlights = useMemo<CombatTargetingHighlight[]>(() => {
    if (targetingStep !== 'defender') return [];
    const attackerId = targetingAttackerId ?? p.attackerId;
    const targetTokens = new Map<string, BoardToken>();
    for (const token of board.tokens) targetTokens.set(token.characterId, token);
    for (const token of board.tokens) {
      const vehicle = chars.find(character => character.id === token.characterId);
      if (!vehicle?.vehicle) continue;
      for (const crewId of vehicleCrewIds(vehicle)) {
        targetTokens.set(crewId, { ...token, characterId: crewId });
      }
    }
    const source = attackerId ? targetTokens.get(attackerId) : undefined;
    if (!source) return [];
    return [...targetTokens.entries()].flatMap(([characterId, token]) => {
      if (characterId === attackerId) return [];
      const target = chars.find(character => character.id === characterId);
      if (!target || target.inStorage || (!target.vehicle && target.currentHp <= 0)) return [];
      const clearShot = boardSightline(source, token, board).clear;
      return [{
        characterId,
        band: !clearShot
          ? 'unavailable'
          : targetingRangeProfile
          ? classifyTargetingRange(tokenDistance(source, token, board), targetingRangeProfile)
          : 'unavailable',
      }];
    });
  }, [targetingStep, targetingAttackerId, p.attackerId, targetingRangeProfile, board, chars]);
  const err = notice || app.tacticalError;
  const closeBoard = () => {
    setPopup(null);
    setDrivePanelOpen(false);
    if (initiativePopupOpen) p.onCloseInitiativeTracker();
    setInitiativePopupOpen(false);
    clearTargetSelection();
    cancelMovement();
    setGmTokenMoveId(null);
    setMapMenuOpen(false);
    setEncounterPickerOpen(false);
    setMapEditor(null);
    setShowCombatLog(false);
    setPendingTrapPlacementId(null);
    setPendingObstaclePlacement(null);
    setObstacleId(null);
    setMovingObstacleId(null);
    setEditingObstacleFootprint(false);
    setCalc(false);
    setFloatCalc(false);
    p.onClose();
  };
  const toggleMapMenu = () => {
    if (!mapMenuOpen) {
      setDrivePanelOpen(false);
      cancelMovement();
      setGmTokenMoveId(null);
      setPopup(null);
      setTab(null);
      if (initiativePopupOpen) {
        setInitiativePopupOpen(false);
        p.onCloseInitiativeTracker();
      }
      setMapSaveNotice('');
      setMapMenuHeight(defaultEncounterSettingsHeight(winH));
    } else {
      setMapEditor(null);
    }
    setMapMenuOpen(open => !open);
  };
  const toggleInitiativeTracker = () => {
    cancelMovement();
    setDrivePanelOpen(false);
    if (initiativePopupOpen) {
      setInitiativePopupOpen(false);
      p.onCloseInitiativeTracker();
    } else {
      setMapMenuOpen(false);
      setMapEditor(null);
      setPopup(null);
      setTab(null);
      p.onOpenInitiativeTracker();
      setInitiativePopupOpen(true);
    }
  };
  const saveCurrentMap = () => {
    try {
      app.updateTacticalBoard(current => ({ ...current }));
      setNotice('');
      setMapSaveNotice(tr('Map saved to this campaign.'));
    } catch (error) {
      setMapSaveNotice('');
      setNotice(error instanceof Error ? error.message : tr('Map could not be saved.'));
    }
  };
  const activeEncounterName = app.tacticalMaps.find(map => map.id === app.activeTacticalMapId)?.name ?? 'Battlefield';
  const saveMapName = () => {
    try {
      if (mapEditor === 'create') app.createTacticalMap(mapNameDraft);
      else if (mapEditor === 'rename') app.renameTacticalMap(app.activeTacticalMapId, mapNameDraft);
      setMapEditor(null);
      setMapNameDraft('');
      setNotice('');
      setMapSaveNotice('');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Map could not be saved.');
    }
  };
  const selectMap = (mapId: string) => {
    try {
      app.selectTacticalMap(mapId);
      setMapEditor(null);
      setSelectedId(null);
      setObstacleId(null);
      setPendingPlacement(null);
      cancelMovement();
      setNotice('');
      setMapSaveNotice('');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Map could not be switched.');
    }
  };
  const duplicateMap = () => {
    try {
      app.duplicateTacticalMap(app.activeTacticalMapId);
      setSelectedId(null);
      setNotice('');
      setMapSaveNotice('');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Map could not be duplicated.');
    }
  };
  const deleteMap = () => {
    try {
      app.deleteTacticalMap(app.activeTacticalMapId);
      setMapEditor(null);
      setSelectedId(null);
      setObstacleId(null);
      setNotice('');
      setMapSaveNotice('');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Map could not be deleted.');
    }
  };

  const openMultiplayerLobby = () => {
    p.onClose();
    multiplayerCtx?.openLobby();
  };
  const openLootWindow = () => {
    if (multiplayerCtx?.role !== 'player') {
      const defeatedOnBoard = board.tokens
        .filter(token => {
          const character = app.characters.find(item => item.id === token.characterId);
          return character?.type === 'npc' && !character.vehicle && !character.combatDevice
            && !character.inStorage && (character.isKnockedOut || character.currentHp <= 0);
        })
        .map(token => token.characterId);
      app.generateDefeatedEnemyLoot(defeatedOnBoard);
    }
    setLootWindowOpen(true);
  };
  const hasUnclaimedLoot = app.pendingLoot.some(batch => batch.drops.some(drop => !drop.claimedByCharacterId));
  const multiplayerStatusButton = (
    <MultiplayerStatusPill compact onPress={openMultiplayerLobby} />
  );
  const headerIconCompact = !mobileHeaderLayout && mobileLandscape;
  const headerActionButtons = (
    <View style={{ pointerEvents: 'box-none', flexDirection: 'row', alignItems: 'center', gap: mobileHeaderLayout ? 5 : mobileLandscape ? 4 : 8 }}>
      <View
        testID="combat-visualizer-north-compass"
        accessibilityRole="text"
        accessibilityLabel={tr('Map north points {0} degrees clockwise from the top', board.northDirection ?? DEFAULT_TACTICAL_NORTH_DIRECTION)}
        style={{
          minHeight: headerIconCompact ? 26 : 30,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 3,
          paddingHorizontal: headerIconCompact ? 4 : 6,
          borderWidth: 1,
          borderColor: c.primary + '55',
          borderRadius: 7,
          backgroundColor: c.background + 'dd',
        }}
      >
        <Feather
          name="navigation"
          size={headerIconCompact ? 11 : 13}
          color={c.primary}
          style={{ transform: [{ rotate: `${board.northDirection ?? DEFAULT_TACTICAL_NORTH_DIRECTION}deg` }] }}
        />
        <Text style={{ color: c.primary, fontSize: 8, fontWeight: '900' }}>N</Text>
      </View>
      {app.musicEnabled && app.combatVisualizerRadioControlsEnabled && !app.combatVisualizerRadioExpanded ? (
        <Touch
          testID="combat-visualizer-radio-expand"
          accessibilityRole="button"
          accessibilityLabel={tr('Expand Vault Radio controls')}
          accessibilityState={{ expanded: false }}
          onPress={() => app.setCombatVisualizerRadioExpanded(true)}
          style={{
            width: headerIconCompact ? 30 : 36,
            height: headerIconCompact ? 30 : 36,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1,
            borderRadius: c.radius,
            borderColor: c.primary,
            backgroundColor: c.secondary,
          }}
        >
          <Feather name="radio" size={18} color={c.primary} />
        </Touch>
      ) : null}
      {multiplayerCtx?.role !== 'player' || hasUnclaimedLoot ? (
        <TacticalHeaderIconButton
          icon="package"
          a11y={tr('Loot defeated enemies')}
          active={lootWindowOpen}
          compact={headerIconCompact}
          testID="combat-visualizer-loot-open"
          onPress={openLootWindow}
        />
      ) : null}
      <TacticalHeaderIconButton
        icon="settings"
        a11y={tr('Map and grid controls')}
        active={mapMenuOpen}
        compact={headerIconCompact}
        testID="combat-visualizer-map-menu"
        onPress={toggleMapMenu}
      />
      {fo3Active ? (
        <TacticalHeaderIconButton
          icon="box"
          a11y={tr(showCollisionMeshes ? 'Hide collision meshes' : 'Show collision meshes')}
          active={showCollisionMeshes}
          compact={headerIconCompact}
          testID="combat-visualizer-collision-meshes"
          onPress={() => setShowCollisionMeshes(value => !value)}
        />
      ) : null}
      <TacticalHeaderIconButton
        icon="clock"
        a11y={tr(initiativePopupOpen ? 'Close initiative tracker' : 'Open initiative tracker')}
        active={initiativePopupOpen}
        expanded={initiativePopupOpen}
        compact={headerIconCompact}
        testID="combat-initiative-tracker-open"
        onPress={toggleInitiativeTracker}
      />
      {floatingEligible ? (
        <TacticalHeaderIconButton
          icon="external-link"
          a11y={tr(floatingOpen ? 'Dock floating calculator' : 'Pop out floating calculator')}
          active={floatingOpen}
          compact={headerIconCompact}
          testID="combat-visualizer-float-calculator"
          onPress={() => setFloatCalc(open => !open)}
        />
      ) : null}
      <TacticalHeaderIconButton
        icon="calculator"
        a11y={tr('Return to calculator')}
        compact={headerIconCompact}
        testID="combat-visualizer-return-to-calculator"
        onPress={closeBoard}
      />
    </View>
  );
  const headerButtons = (
    <View style={{ pointerEvents: 'box-none', flexDirection: 'row', alignItems: 'center', gap: mobileHeaderLayout ? 6 : mobileLandscape ? 4 : 8 }}>
      {multiplayerStatusButton}
      {headerActionButtons}
    </View>
  );

  return (
    <Modal
      visible={p.visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (!closeTopmostVisualizerLayer()) closeBoard();
      }}
    >
      <View style={{ flex: 1, backgroundColor: c.background, paddingTop: topPad, paddingLeft: sideL, paddingRight: sideR }}>
        {p.overlayContent}
        <CombatVisualizerRadioWidget topOffset={topPad + (mobileHeaderLayout ? 116 : mobileLandscape ? 42 : 48)} />
        <Text testID="combat-visualizer-targeting-step" style={{ display: 'none' }}>
          {targetingStep ?? ''}
        </Text>
        {mobileHeaderLayout ? (
          <TacticalHeaderContainer stacked testID="combat-visualizer-header">
            {multiplayerCtx?.available ? (
              <View style={{ minHeight: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}>
                {multiplayerStatusButton}
              </View>
            ) : null}
            <Text style={{ color: c.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1.4 }}>
              {tr('COMBAT VISUALIZER')}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
              {headerActionButtons}
            </View>
          </TacticalHeaderContainer>
        ) : (
          <TacticalHeaderContainer testID="combat-visualizer-header">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: c.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1.4 }}>{tr('COMBAT VISUALIZER')}</Text>
              </View>
              {headerButtons}
            </View>
          </TacticalHeaderContainer>
        )}
        {mapMenuOpen ? (
          <View
            testID="combat-visualizer-map-panel"
            onPointerDown={(event: any) => event.stopPropagation?.()}
            onPointerMove={(event: any) => event.stopPropagation?.()}
            onPointerUp={(event: any) => event.stopPropagation?.()}
            onTouchStart={(event: any) => event.stopPropagation?.()}
            onTouchMove={(event: any) => event.stopPropagation?.()}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: mapMenuHeight,
              maxHeight: Math.max(ENCOUNTER_SETTINGS_MIN_HEIGHT, Math.round(winH * 0.85)),
              borderBottomWidth: 1,
              borderBottomColor: c.border,
              backgroundColor: c.background,
              zIndex: 60,
              elevation: 40,
              flexDirection: 'column',
            }}
          >
            <View style={{ minHeight: 32, paddingHorizontal: 8, paddingTop: 2, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ flex: 1, color: c.primary, fontSize: 10, fontWeight: '900', letterSpacing: 1 }}>
                {tr('ENCOUNTER SETTINGS')}
              </Text>
              <Touch accessibilityLabel={tr('Close encounter settings')} onPress={() => { setMapMenuOpen(false); setMapEditor(null); }} style={{ padding: 4 }}>
                <Feather name="x" size={17} color={c.primary} />
              </Touch>
            </View>
            <ScrollView
              style={{ flex: 1, minHeight: 0 }}
              contentContainerStyle={{ padding: 8, paddingTop: 2, gap: 8 }}
              keyboardShouldPersistTaps="handled"
            >
              <View style={{
                padding: 9,
                gap: 8,
                borderWidth: 1,
                borderColor: c.border,
                borderRadius: 9,
                backgroundColor: c.card,
              }}>
                <Text style={{ color: c.primary, fontSize: 9, fontWeight: '900', letterSpacing: 0.8 }}>{tr('LOAD ENCOUNTER')}</Text>
                <Touch
                  testID="combat-visualizer-current-encounter"
                  accessibilityRole="button"
                  accessibilityLabel={tr('Select encounter. Current: {0}', activeEncounterName)}
                  accessibilityState={{ expanded: encounterPickerOpen }}
                  onPress={() => setEncounterPickerOpen(true)}
                  style={{
                    minHeight: 44,
                    width: '100%',
                    paddingHorizontal: 11,
                    borderWidth: 1,
                    borderColor: c.primary + '99',
                    borderRadius: 8,
                    backgroundColor: c.secondary,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Feather name="map" size={15} color={c.primary} />
                  <Text numberOfLines={1} style={{ flex: 1, color: c.primary, fontSize: 10, fontWeight: '900' }}>
                    {tr('CURRENT')}: {activeEncounterName}
                  </Text>
                  <Feather name="chevron-down" size={17} color={c.primary} />
                </Touch>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                  <Btn compact icon="save" label={tr('UPDATE ENCOUNTER')} a11y={tr('Update current encounter')} onPress={saveCurrentMap} />
                  <Btn compact icon="plus" label={tr('NEW')} a11y={tr('Create an encounter')}
                    onPress={() => { setMapNameDraft(''); setMapEditor('create'); setMapSaveNotice(''); }} />
                  <Btn compact icon="edit-2" label={tr('RENAME')} a11y={tr('Rename current encounter')}
                    onPress={() => { setMapNameDraft(app.tacticalMaps.find(map => map.id === app.activeTacticalMapId)?.name ?? ''); setMapEditor('rename'); }} />
                  <Btn compact icon="copy" label={tr('DUPLICATE')} a11y={tr('Duplicate current encounter')}
                    testID="combat-visualizer-map-duplicate" onPress={duplicateMap} />
                  <Btn compact icon="trash-2" label={tr('DELETE')} a11y={tr('Delete current encounter')}
                    danger onPress={() => setMapEditor('delete')} disabled={app.tacticalMaps.length <= 1} />
                </View>
                {mapEditor === 'create' || mapEditor === 'rename' ? (
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                    <TextInput
                      value={mapNameDraft}
                      onChangeText={setMapNameDraft}
                      onSubmitEditing={saveMapName}
                      autoFocus
                      maxLength={80}
                      returnKeyType="done"
                      accessibilityLabel={tr('Encounter name')}
                      placeholder={tr('Enter encounter name')}
                      style={{ flex: 1, minWidth: 80, color: c.text, borderWidth: 1, borderColor: c.border, borderRadius: 7, paddingHorizontal: 8, paddingVertical: 6, backgroundColor: c.card }}
                    />
                    <Btn compact icon="check" label={tr('SAVE')} active onPress={saveMapName} />
                    <Btn compact icon="x" label={tr('CANCEL')} onPress={() => setMapEditor(null)} />
                  </View>
                ) : null}
                {mapEditor === 'delete' ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    <Text style={{ flex: 1, minWidth: 150, color: c.text, fontSize: 10 }}>
                      {tr('Delete encounter {0} and its board setup?', app.tacticalMaps.find(map => map.id === app.activeTacticalMapId)?.name ?? '')}
                    </Text>
                    <Btn compact icon="trash-2" label={tr('DELETE')} danger onPress={deleteMap} />
                    <Btn compact icon="x" label={tr('CANCEL')} onPress={() => setMapEditor(null)} />
                  </View>
                ) : null}
                {mapSaveNotice ? <Note>{mapSaveNotice}</Note> : null}
                <Note>{tr('Encounter changes also save automatically with this campaign.')}</Note>
              </View>
              <SettingsPanel
                board={board}
                isGM={isFogGM}
                fogBrushMode={fogBrushMode}
                fogBrushSize={fogBrushSize}
                onFogBrushModeChange={setFogBrushMode}
                onFogBrushSizeChange={setFogBrushSize}
                onResetFog={resetFogBoard}
                onRevealAllFog={revealAllFog}
                update={fn => {
                  setMapSaveNotice('');
                  update(fn);
                }}
              />
            </ScrollView>
            <View
              testID="combat-visualizer-encounter-settings-resize-handle"
              accessibilityRole="adjustable"
              accessibilityLabel={tr('Resize encounter settings panel')}
              accessibilityHint={tr('Drag up or down to resize the panel.')}
              accessibilityValue={{ min: ENCOUNTER_SETTINGS_MIN_HEIGHT, max: Math.round(winH * 0.85), now: mapMenuHeight }}
              onAccessibilityAction={event => {
                const delta = event.nativeEvent.actionName === 'increment' ? 48 : -48;
                updateMapMenuHeight(mapMenuHeight + delta);
              }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onPointerDown={Platform.OS === 'web' ? beginPointerResize as never : undefined}
              {...(Platform.OS === 'web' ? {} : resizePanResponder.panHandlers)}
              onTouchStart={(event: any) => event.stopPropagation?.()}
              onTouchMove={(event: any) => event.stopPropagation?.()}
              style={{
                height: 22,
                flexShrink: 0,
                alignItems: 'center',
                justifyContent: 'center',
                borderTopWidth: 1,
                borderTopColor: c.border,
                backgroundColor: c.card,
                cursor: Platform.OS === 'web' ? 'ns-resize' : undefined,
                touchAction: Platform.OS === 'web' ? 'none' : undefined,
                userSelect: 'none',
              } as never}
            >
              <View pointerEvents="none" style={{
                width: 44,
                height: 4,
                borderRadius: 2,
                backgroundColor: c.primary,
                opacity: 0.82,
              }} />
            </View>
          </View>
        ) : null}
        <Modal
          visible={encounterPickerOpen}
          transparent
          animationType="fade"
          statusBarTranslucent
          onRequestClose={() => setEncounterPickerOpen(false)}
        >
          <View
            testID="combat-visualizer-select-encounter-modal"
            accessibilityViewIsModal
            style={{
              flex: 1,
              justifyContent: 'center',
              alignItems: 'center',
              paddingTop: Math.max(10, insets.top),
              paddingBottom: Math.max(10, insets.bottom),
              paddingHorizontal: 12,
              backgroundColor: 'rgba(0, 0, 0, 0.78)',
            }}
          >
            <View style={{
              width: '100%',
              maxWidth: 620,
              maxHeight: '100%',
              borderWidth: 1,
              borderColor: c.border,
              borderRadius: 12,
              backgroundColor: c.background,
              overflow: 'hidden',
            }}>
              <View style={{
                minHeight: 48,
                paddingHorizontal: 14,
                borderBottomWidth: 1,
                borderBottomColor: c.border,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
              }}>
                <Text style={{ flex: 1, color: c.primary, fontSize: 12, fontWeight: '900', letterSpacing: 1 }}>
                  {tr('SELECT ENCOUNTER')}
                </Text>
                <Touch
                  testID="combat-visualizer-close-encounter-picker"
                  accessibilityRole="button"
                  accessibilityLabel={tr('Close encounter picker')}
                  onPress={() => setEncounterPickerOpen(false)}
                  style={{ padding: 7 }}
                >
                  <Feather name="x" size={18} color={c.primary} />
                </Touch>
              </View>
              <ScrollView
                style={{ flexShrink: 1 }}
                contentContainerStyle={{ padding: 12, gap: 8 }}
                keyboardShouldPersistTaps="handled"
              >
                <Text style={{ color: c.primary, fontSize: 9, fontWeight: '900', letterSpacing: 0.8 }}>
                  {tr('CAMPAIGN BATTLEFIELDS')}
                </Text>
                {app.tacticalMaps.map(map => (
                  <Touch
                    key={map.id}
                    testID={`combat-visualizer-load-map-${map.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={map.id === app.activeTacticalMapId
                      ? tr('Current encounter: {0}', map.name)
                      : tr('Load encounter {0}', map.name)}
                    accessibilityState={{ selected: map.id === app.activeTacticalMapId }}
                    onPress={() => {
                      selectMap(map.id);
                      setEncounterPickerOpen(false);
                    }}
                    style={{
                      minHeight: 46,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderWidth: 1,
                      borderColor: map.id === app.activeTacticalMapId ? c.primary : c.border,
                      borderRadius: 8,
                      backgroundColor: map.id === app.activeTacticalMapId ? c.secondary : c.card,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 9,
                    }}
                  >
                    <Feather name={map.id === app.activeTacticalMapId ? 'check-circle' : 'map'} size={15} color={c.primary} />
                    <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: 10, fontWeight: '800' }}>
                      {map.name}
                    </Text>
                    {map.id === app.activeTacticalMapId ? (
                      <Text style={{ color: c.primary, fontSize: 8, fontWeight: '900' }}>{tr('CURRENT')}</Text>
                    ) : null}
                  </Touch>
                ))}
                <EncounterPresetControls
                  compact
                  embedded
                  pickerMode
                  onLoaded={() => setEncounterPickerOpen(false)}
                />
              </ScrollView>
            </View>
          </View>
        </Modal>
        {app.initiativeEntries.length > 0 ? (
        <View testID="combat-visualizer-initiative-strip" style={mobileLandscape && !mobileHeaderLayout ? {
          position: 'absolute',
          top: topPad,
          left: 0,
          width: landscapeInitiativeWidth,
          height: 40,
          zIndex: 31,
          elevation: 16,
          backgroundColor: c.background,
        } : mobileLandscape ? {
          flexDirection: 'row',
          alignItems: 'stretch',
          minHeight: 40,
          borderBottomWidth: 1,
          borderBottomColor: c.border,
        } : desktopWeb ? {
          flexDirection: 'row',
          alignItems: 'stretch',
          minHeight: 110,
          borderBottomWidth: 1,
          borderBottomColor: c.border,
        } : {
          flexDirection: 'row',
          alignItems: 'stretch',
          minHeight: 88,
          borderBottomWidth: 1,
          borderBottomColor: c.border,
        }}>
          <ScrollView
            ref={initiativeScrollRef}
            horizontal
            nestedScrollEnabled
            directionalLockEnabled
            showsHorizontalScrollIndicator={false}
            onPointerDown={beginInitiativeMouseDrag}
            onTouchStart={event => event.stopPropagation()}
            onTouchMove={event => event.stopPropagation()}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: mobileLandscape ? 40 : desktopWeb ? 110 : 88,
              height: mobileLandscape ? 40 : undefined,
              touchAction: 'pan-x',
              overscrollBehaviorX: 'contain',
              cursor: Platform.OS === 'web' ? 'grab' : undefined,
            } as never}
            contentContainerStyle={{
              gap: mobileLandscape ? 3 : desktopWeb ? 8 : 5,
              paddingHorizontal: mobileLandscape ? 2 : desktopWeb ? 10 : 6,
              paddingVertical: mobileLandscape ? 0 : desktopWeb ? 8 : 6,
              alignItems: 'center',
              height: mobileLandscape ? 40 : desktopWeb ? 110 : undefined,
            }}
            onLayout={event => {
              initiativeViewportWidthRef.current = event.nativeEvent.layout.width;
              followActiveInitiativeEntry();
            }}
            onScroll={event => {
              const nextOffset = event.nativeEvent.contentOffset.x;
              if (Math.abs(nextOffset - initiativeScrollOffsetRef.current) > 1
                && Date.now() > initiativeProgrammaticScrollUntilRef.current) {
                initiativeManualScrollRef.current = true;
              }
              initiativeScrollOffsetRef.current = nextOffset;
            }}
            onScrollBeginDrag={() => { initiativeManualScrollRef.current = true; }}
            scrollEventThrottle={16}
          >
          {app.initiativeEntries.map(e => {
            const characterId = e.characterId;
            const t = characterId ? boardTokenFor(characterId, board, chars) : undefined;
            const actor = characterId ? chars.find(ch => ch.id === characterId) : undefined;
            const driver = actor?.vehicleCrew?.pilotCharacterId
              ? chars.find(ch => ch.id === actor.vehicleCrew?.pilotCharacterId)
              : null;
            const role = getInitiativeRoleStates(characterId ?? '', {
              activeId,
              attackerId: p.attackerId,
              defenderId: p.defenderId,
              focusedId: selectedId,
            });
            const badges: { label: string; icon: FeatherName; color: string }[] = [];
            if (role.isActive) {
              badges.push({
                label: tr(e.turnKind === 'vehicle' ? 'VEHICLE TURN' : 'ACTIVE TURN'),
                icon: 'play',
                color: c.primary,
              });
            } else if (e.turnKind === 'vehicle') {
              badges.push({ label: tr('VEHICLE'), icon: 'truck', color: c.mutedForeground });
            }
            if (role.isAttacker) badges.push({ label: tr('ATTACKER'), icon: 'crosshair', color: c.destructive });
            if (role.isTarget) badges.push({ label: tr('TARGET'), icon: 'target', color: c.text });
            const statusLabels = [
              ...(role.isActive ? [tr(e.turnKind === 'vehicle' ? 'VEHICLE TURN' : 'ACTIVE TURN')] : []),
              ...(role.isAttacker ? [tr('ATTACKER')] : []),
              ...(role.isTarget ? [tr('TARGET')] : []),
              ...(role.isFocused ? [tr('Selected: {0}', actor?.name ?? e.name)] : []),
              ...(!t ? [tr('off board')] : []),
            ];
            const statusSuffix = statusLabels.length ? `, ${statusLabels.join(', ')}` : '';
            const baseLabel = e.turnKind === 'vehicle'
              ? tr('Vehicle turn {0}: {1}, driver {2}, HP {3} of {4}{5}',
                e.driverInitiative ?? -1, e.name, driver?.name ?? tr('unassigned'), e.currentHp, e.maxHp,
                role.isActive ? statusSuffix : `, ${tr('VEHICLE TURN')}${statusSuffix}`)
              : tr('Initiative {0}: {1}, HP {2} of {3}, AP {4} of {5}{6}',
                e.initiative, e.name, e.currentHp, e.maxHp, e.currentAP, e.maxAP, statusSuffix);
            return (
              <Touch
                key={e.id}
                testID={characterId ? `combat-initiative-entry-${characterId}` : undefined}
                accessibilityRole="button"
                accessibilityLabel={baseLabel}
                accessibilityState={{ selected: role.isFocused, disabled: !!pendingPlacement }}
                disabled={!characterId || !!pendingPlacement}
                onLayout={event => {
                  if (characterId) {
                    initiativeLayoutsRef.current.set(characterId, {
                      x: event.nativeEvent.layout.x,
                      width: event.nativeEvent.layout.width,
                    });
                    if (characterId === activeId) followActiveInitiativeEntry();
                  }
                }}
                onPress={() => {
                  if (Date.now() < initiativeSuppressClickUntilRef.current) return;
                  if (characterId) selectInitiativeCombatant(characterId);
                }}
                style={{
                  width: mobileLandscape ? Math.round(78 * 0.8) : desktopWeb ? 136 : narrow ? 82 : 94,
                  minHeight: mobileLandscape ? Math.round(42 * 0.8) : desktopWeb ? 96 : 82,
                  paddingHorizontal: mobileLandscape ? 2 : desktopWeb ? 8 : 4,
                  paddingVertical: mobileLandscape ? 0 : desktopWeb ? 7 : 4,
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: mobileLandscape ? 0 : 2,
                  borderRadius: 8,
                  borderWidth: role.isFocused || role.isActive ? 2 : 1,
                  borderColor: role.isFocused
                    ? c.text
                    : role.isActive
                      ? c.primary
                      : role.isAttacker
                        ? c.destructive
                        : role.isTarget
                          ? c.mutedForeground
                          : c.border,
                  backgroundColor: role.isActive || role.isFocused ? c.secondary : c.card,
                  opacity: !characterId || pendingPlacement ? 0.45 : e.hasActed && !role.isActive ? 0.72 : 1,
                }}
              >
                <View style={{ width: '100%', minHeight: mobileLandscape ? 6 : desktopWeb ? 20 : 11, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: desktopWeb ? 4 : 2 }}>
                  {badges.map((badge, index) => (
                    <View key={`${badge.label}-${index}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 1 }}>
                      <Feather name={badge.icon} size={mobileLandscape ? 6 : desktopWeb ? 10 : 8} color={badge.color} />
                      <Text numberOfLines={1} style={{ color: badge.color, fontSize: mobileLandscape ? 5 : desktopWeb ? 9 : 7, fontWeight: '900', letterSpacing: 0.15 }}>
                        {badge.label}
                      </Text>
                    </View>
                  ))}
                </View>
                <View style={{ position: 'relative' }}>
                  {fo3Active && actor && !actor.vehicle ? (
                    <Touch
                      testID={`fo3-portrait-${actor.id}`}
                      accessibilityRole="button"
                      accessibilityLabel="Open 3D character creator"
                      onPress={() => setFo3CreatorId(actor.id)}
                    >
                      <CombatantPortrait character={actor} size={mobileLandscape ? 20 : desktopWeb ? 42 : 34} active={role.isActive} />
                    </Touch>
                  ) : (
                    <CombatantPortrait character={actor} size={mobileLandscape ? 20 : desktopWeb ? 42 : 34} active={role.isActive} />
                  )}
                  {fo3Active && actor && fo3CreatorId === actor.id && renderedBoard.tokens.find(t => t.characterId === actor.id) ? (
                    <Fo3CharacterCreatorModal
                      board={renderedBoard}
                      character={actor}
                      token={renderedBoard.tokens.find(t => t.characterId === actor.id)!}
                      onClose={() => setFo3CreatorId(null)}
                      onSave={appearance => app.updateCharacter({ ...actor, fo3Appearance: appearance })}
                      onStyleOverrideChange={styleOverride => app.updateCharacter({
                        ...actor,
                        boardAppearance: { ...actor.boardAppearance, styleOverride },
                      })}
                    />
                  ) : null}
                  {role.isFocused ? (
                    <View style={{ position: 'absolute', top: -3, right: -4, padding: 2, borderRadius: 8, borderWidth: 1, borderColor: c.text, backgroundColor: c.card }}>
                      <Feather name="eye" size={8} color={c.text} />
                    </View>
                  ) : null}
                </View>
                  <Text numberOfLines={1} style={{ width: '100%', color: c.text, textAlign: 'center', fontSize: mobileLandscape ? 6 : desktopWeb ? 13 : 8, fontWeight: '800' }}>
                  {actor?.name ?? e.name}
                </Text>
                <Text numberOfLines={1} style={{ width: '100%', color: c.mutedForeground, textAlign: 'center', fontSize: mobileLandscape ? 5 : desktopWeb ? 10 : 7 }}>
                  {tr(t ? 'HP {0}/{1} AP {2}/{3}' : 'HP {0}/{1} AP {2}/{3} off board', e.currentHp, e.maxHp, e.currentAP, e.maxAP)}
                </Text>
              </Touch>
            );
          })}
          </ScrollView>
        </View>
        ) : null}

        <View
          testID="combat-visualizer-map-viewport"
          onLayout={event => {
            const top = Math.round(event.nativeEvent.layout.y);
            setMapViewportTop(current => current === top ? current : top);
          }}
          style={{ flex: 1, position: 'relative' }}
        >
          {threeD ? (
            <Board3DCanvas ref={canvas} showCollisionMeshes={fo3Active && showCollisionMeshes} board={renderedBoard} characters={boardCharacters} obstacleLibrary={app.obstacleLibrary}
              selectedId={selectedId} attackerId={p.attackerId} defenderId={p.defenderId}
              targetingHighlights={targetingHighlights}
              facingPreview={displayedFacingPreview}
              aimedBodyPart={
                p.aimedBodyPart === 'head'
                || p.aimedBodyPart === 'eyes'
                || p.aimedBodyPart === 'groin'
                || p.aimedBodyPart === 'legs'
                || p.aimedBodyPart === 'torso'
                || p.aimedBodyPart === 'leftArm'
                || p.aimedBodyPart === 'rightArm'
                || p.aimedBodyPart === 'leftLeg'
                || p.aimedBodyPart === 'rightLeg'
                  ? p.aimedBodyPart
                  : null
              }
              shotAnimations={displayShotAnimations}
              meleeAnimations={displayMeleeAnimations}
              rangedMotionAnimations={displayRangedMotionAnimations}
               floatingCombatTexts={floatingCombatTexts}
              shotNow={p.shotNow}
              onShotFrame={p.onShotFrame}
              onCombatMotionFrame={p.onCombatMotionFrame}
              cinematicCameraEnabled={!!board.cinematicCameraEnabled}
              onCinematicCameraActive={setCinematicCameraActive}
              onVehicleMovementActive={setVehicleMovementActive}
              showFacingIndicator
              activeId={activeId} movementRangeCells={movementRangeCells}
              pathCells={movementGridPathCells}
              movementPoints={board.movementMode === 'free' && movementMode ? movementPreview?.points ?? null : null}
              pathColor={movementMode ? (movementPreview?.error ? c.destructive : '#39c96a') : visibleDrivePathBlocked ? c.destructive : undefined}
              sightlineCells={sightline?.cells} sightlineColor={sightline?.clear ? c.primary : c.destructive}
              sightAttackerId={visualAim?.attackerId} sightDefenderId={visualAim?.defenderId}
              impact={tab === 'blast' ? impact : null} blastZoneCells={displayedBlastZoneCellHighlights}
              blastTargetIds={blastTargetIds}
              rings={tab === 'blast' ? rings : EMPTY_AREA_RINGS}
              burstCone={burst?.cone} burstTargetIds={burstTargetIds} selectedObstacleId={obstacleId}
              editingObstacleFootprint={editingObstacleFootprint}
              centerRef={centerRef} panMode={cameraPan} cameraControlsEnabled={cameraControlsEnabled} dragEnabled={tokenDragEnabled}
              freeMovementEnabled={board.movementMode === 'free' && !pendingPlacement}
              freeMovementActive={board.movementMode === 'free' && movementMode}
              blastPlacementActive={tab === 'blast' && !pendingTrapPlacementId}
              fogPlayerView={multiplayerCtx?.role === 'player'}
              fogBrushMode={isFogGM ? fogBrushMode : null}
              fogBrushSize={fogBrushSize}
              onFogBrushStroke={paintFogBoardCells}
              dragTokenId={pendingPlacement?.characterId ?? (movementMode ? movementCharacterId ?? movementActor?.id : selectedId)} onTap={onTap}
              onFreeMoveStart={beginFreeDragMovement}
              onHover={movementMode ? (cell, _hit, position) => {
                const next = board.movementMode === 'free' ? position ?? cell : cell;
                setMovementHoverCell(current => current?.q === next?.q && current?.r === next?.r ? current : next);
              } : tab === 'blast' && !pendingTrapPlacementId ? cell => {
                if (cell) setImpact(current => current?.q === cell.q && current?.r === cell.r ? current : cell);
              } : undefined}
              onDrop={handleTokenDrop}
              onFallback={message => { setNotice(message); setThreeD(false); setCameraPan(false); }}
              onCameraPoseChange={p.onCameraPoseChange} />
          ) : (
            <BoardCanvas ref={canvas} board={renderedBoard} characters={boardCharacters} obstacleLibrary={app.obstacleLibrary}
              selectedId={selectedId} attackerId={p.attackerId} defenderId={p.defenderId}
              targetingHighlights={targetingHighlights}
              facingPreview={displayedFacingPreview}
              shotAnimations={displayShotAnimations}
              meleeAnimations={displayMeleeAnimations}
              rangedMotionAnimations={displayRangedMotionAnimations}
              floatingCombatTexts={floatingCombatTexts}
              desktopLabels={desktopWeb}
              shotNow={p.shotNow}
              onShotFrame={p.onShotFrame}
              onVehicleMovementActive={setVehicleMovementActive}
              showFacingIndicator
              activeId={activeId} movementRangeCells={movementRangeCells}
              pathCells={movementGridPathCells}
              movementPoints={board.movementMode === 'free' && movementMode ? movementPreview?.points ?? null : null}
              pathColor={movementMode ? (movementPreview?.error ? c.destructive : '#39c96a') : visibleDrivePathBlocked ? c.destructive : undefined}
              sightlineCells={sightline?.cells} sightlineColor={sightline?.clear ? c.primary : c.destructive}
              impact={tab === 'blast' ? impact : null} blastZoneCells={displayedBlastZoneCellHighlights}
              blastTargetIds={blastTargetIds}
              rings={tab === 'blast' ? rings : EMPTY_AREA_RINGS}
              burstCone={burst?.cone} burstTargetIds={burstTargetIds} selectedObstacleId={obstacleId}
              dragEnabled={tokenDragEnabled} dragTokenId={pendingPlacement?.characterId ?? (movementMode ? movementCharacterId ?? movementActor?.id : selectedId)}
              freeMovementEnabled={board.movementMode === 'free' && !pendingPlacement}
              freeMovementActive={board.movementMode === 'free' && movementMode}
              blastPlacementActive={tab === 'blast' && !pendingTrapPlacementId}
              fogPlayerView={multiplayerCtx?.role === 'player'}
              fogBrushMode={isFogGM ? fogBrushMode : null}
              fogBrushSize={fogBrushSize}
              onFogBrushStroke={paintFogBoardCells}
              onFreeMoveStart={beginFreeDragMovement}
              cameraControlsEnabled={cameraControlsEnabled} centerRef={centerRef} onTap={onTap}
              onHover={movementMode ? (cell, _hit, position) => {
                const next = board.movementMode === 'free' ? position ?? cell : cell;
                setMovementHoverCell(current => current?.q === next?.q && current?.r === next?.r ? current : next);
              } : tab === 'blast' && !pendingTrapPlacementId ? cell => {
                if (cell) setImpact(current => current?.q === cell.q && current?.r === cell.r ? current : cell);
              } : undefined}
              onDrop={handleTokenDrop}
              />
          )}
          <View
            testID="combat-visualizer-tool-toolbar"
            onLayout={event => setRightToolbarHeight(Math.ceil(event.nativeEvent.layout.height))}
            style={{
            position: 'absolute',
            right: 8,
            top: landscapeRightToolbarTop,
            flexDirection: mobileLandscape ? 'row' : 'column',
            flexWrap: mobileLandscape ? 'wrap' : 'nowrap',
            justifyContent: mobileLandscape ? 'flex-end' : 'flex-start',
            width: mobileLandscape ? 88 : undefined,
            maxWidth: mobileLandscape ? 88 : undefined,
            gap: mobileLandscape ? 4 : 6,
            zIndex: 20,
            elevation: 10,
          }}
          >
            <Btn compact icon={threeD ? 'map' : 'box'} active={threeD}
              a11y={tr(threeD ? 'Switch to 2D board' : 'Switch to 3D board')}
              label={mobileLandscape || narrow ? '' : tr(threeD ? '2D' : '3D')}
              testID="combat-visualizer-toggle-3d"
              onPress={() => { setThreeD(!threeD); setCameraPan(false); }} />
            {(playerLimited ? [] : tools).map(x => {
              const button = <Btn key={x.t} compact icon={x.icon}
                a11y={x.t === 'place' ? tr('PLACE CHARACTER') : tr(x.label)}
                active={tab === x.t} onPress={() => x.t === 'blast' ? activateBlastPlacement() : openTab(x.t)} label=""
                testID={`combat-visualizer-tool-${x.t}`} />;
              return x.t === 'place' ? (
                <AppTourTarget
                  key={`tour-${x.t}`}
                  id="combat-visualizer.place-combatant"
                >
                  {button}
                </AppTourTarget>
              ) : button;
            })}
            {playerLimited ? null : <Btn compact icon="shield" a11y={tr('OBSTACLES')} active={tab === 'obstacles'} label=""
              testID="combat-visualizer-tool-obstacles"
              onPress={() => openTab('obstacles')} />}
            <Btn compact icon="plus" onPress={() => canvas.current?.zoomBy(1.25)} label="" />
            <Btn compact icon="minus" onPress={() => canvas.current?.zoomBy(0.8)} label="" />
            <Btn compact icon="maximize" a11y={tr('Fit battlefield view')} testID="combat-visualizer-fit-board"
              onPress={() => canvas.current?.fit()} label="" />
            {playerLimited ? null : <Touch
              testID="gm-placement-toggle"
              accessibilityRole="button"
              accessibilityLabel={tr(gm ? 'Disable GM placement' : 'Enable GM placement')}
              accessibilityState={{ selected: gm }}
              onPress={toggleGmPlacement}
              style={{
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: 32,
                minHeight: 32,
                paddingHorizontal: 7,
                paddingVertical: 6,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: gm ? c.primary : c.border,
                backgroundColor: gm ? c.primary : c.card,
              }}
            >
              <MaterialCommunityIcons name="hand-back-left" size={17} color={gm ? c.primaryForeground : c.primary} />
            </Touch>}
            {hasRoofedBuildings ? (
              <Btn compact
                icon={board.roofsHidden ? 'eye' : 'eye-off'}
                active={board.roofsHidden}
                a11y={tr(board.roofsHidden ? 'Show building roofs' : 'Hide building roofs')}
                label=""
                testID="combat-visualizer-roof-toggle"
                onPress={() => app.updateTacticalBoard(current => ({
                  ...current,
                  roofsHidden: !current.roofsHidden,
                }))}
              />
            ) : null}
          </View>
          {threeD ? (
            <View style={{ position: 'absolute', left: 8, top: 8, flexDirection: mobileLandscape ? 'row' : 'column', gap: 6, zIndex: 20, elevation: 10 }}>
              <Btn compact icon="move" active={cameraPan} a11y={tr('Pan camera')} testID="combat-visualizer-camera-pan"
                label={tr('PAN')} onPress={() => setCameraPan(true)} />
              <Btn compact icon="rotate-cw" active={!cameraPan} a11y={tr('Orbit camera')} testID="combat-visualizer-camera-orbit"
                label={tr('ORBIT')} onPress={() => setCameraPan(false)} />
            </View>
          ) : null}
          <View pointerEvents="none" style={{ position: 'absolute', left: 8, top: threeD ? 100 : 8, gap: 4, maxWidth: '70%', zIndex: 15 }}>
            {gm ? <Note tone="warn">{tr('GM placement is on. Click a token for Move and Remove controls.')}</Note> : null}
            {burst ? <Note tone={burst.inside.length ? 'info' : 'warn'}>
              {tr('Spray cone behind {0}: {1} potential target(s).', nameOf(burst.aimCharacterId), burst.inside.length)}
            </Note> : null}
            {sightline && !sightline.clear ? <Note tone="error">{tr('Line of sight is blocked by {0}.', sightline.blockingObstacleIds.map(id => board.obstacles.find(obstacle => obstacle.id === id)?.name ?? id).join(', '))}</Note> : null}
            {sightline?.coverObstacleIds.length ? <Note tone="warn">{tr('Line crosses marked cover. Adjust cover manually in the calculator if appropriate.')}</Note> : null}
            {err ? <Note tone="error">{err}</Note> : null}
          </View>
        </View>
        <ObstacleEditorPopup
          visible={!!obstacleId}
          narrow={narrow}
          landscape={mobileLandscape}
          topOffset={toolPanelTop}
          rightOffset={toolPanelRight}
          bottomOffset={toolPanelBottom}
          board={board}
          obstacle={board.obstacles.find(item => item.id === obstacleId) ?? null}
          update={update}
          onClose={() => {
            setObstacleId(null);
            setMovingObstacleId(null);
            setEditingObstacleFootprint(false);
          }}
          moving={!!obstacleId && movingObstacleId === obstacleId}
          onMoveStart={() => {
            if (!obstacleId) return;
            setMovingObstacleId(obstacleId);
            setEditingObstacleFootprint(false);
          }}
          onMoveCancel={() => setMovingObstacleId(null)}
          editingFootprint={editingObstacleFootprint}
          onFootprintEditChange={setEditingObstacleFootprint}
        />
          {tab ? (
            <View
              pointerEvents="box-none"
              testID="combat-visualizer-tool-overlay"
              style={{
                position: 'absolute',
                top: toolPanelTop,
                left: 8,
                right: toolPanelRight,
                bottom: toolPanelBottom,
                justifyContent: 'flex-end',
                alignItems: 'center',
                zIndex: 50,
                elevation: 30,
              }}
            >
              <View
                pointerEvents="auto"
                testID="combat-visualizer-tool-panel"
                style={{
                  width: toolPanelWidth,
                  maxWidth: '100%',
                  maxHeight: isLargeCatalogToolPanel ? largeCatalogToolPanelMaxHeight : '100%',
                  height: isStatusPanel ? statusPanelHeight : undefined,
                  borderWidth: 1,
                  borderColor: c.border,
                  borderRadius: 8,
                  backgroundColor: c.background,
                  overflow: 'hidden',
                  paddingBottom: 4,
                  elevation: 8,
                }}
              >
                <ScrollView testID="combat-visualizer-tool-scroll" style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 8, gap: 8 }} keyboardShouldPersistTaps="handled">
              {tab === 'place' ? (
                <>
                  <Text style={{ color: c.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1 }}>{tr('PLACE CHARACTER')}</Text>
                  <Note>{tr('Place an existing character from the characters menu.')}</Note>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {offBoardCharacters.map(character => (
                      <Btn
                        key={character.id}
                        compact
                        icon="user"
                        label={character.name}
                        testID={`combat-visualizer-place-character-${character.id}`}
                        onPress={() => requestCharacterPlacement(character.id)}
                      />
                    ))}
                    {!offBoardCharacters.length ? <Note>{tr('No combatants are available to place.')}</Note> : null}
                  </View>
                  <View
                    testID="combat-visualizer-remove-character-section"
                    style={{ borderTopWidth: 1, borderTopColor: c.border, paddingTop: 8, gap: 6 }}
                  >
                    <Text style={{ color: c.primary, fontSize: 10, fontWeight: '900', letterSpacing: 0.7 }}>
                      {tr('REMOVE CHARACTERS FROM THE COMBAT VISUALIZER')}
                    </Text>
                    <Note>{tr('Select a name to remove it from the board. It will remain in the character or vehicle list.')}</Note>
                    {boardCharactersToRemove.length ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {boardCharactersToRemove.map(character => (
                          <Btn
                            key={character.id}
                            compact
                            danger
                            icon={character.vehicle ? 'car' : 'trash-2'}
                            label={character.name}
                            testID={`combat-visualizer-remove-character-${character.id}`}
                            onPress={() => removeTokenFromBoard(character.id)}
                          />
                        ))}
                      </View>
                    ) : <Note>{tr('No characters or vehicles are on the board.')}</Note>}
                  </View>
                </>
              ) : null}
              {tab === 'token' ? (
                <TokenPanel
                  board={board}
                  characters={chars}
                  token={selectedToken}
                  patch={patch}
                  onClose={() => setTab(null)}
                  onFacingPreview={(characterId, facing) => setFacingPreview(
                    facing === null ? null : { characterId, facing },
                  )}
                />
              ) : null}
              {tab === 'crew' ? (
                hudCharacter?.vehicle
                  ? <CrewPanel vehicle={hudCharacter} characters={chars} updateCharacter={app.updateCharacter} updateBoard={update} onClose={closeStatusPanel} />
                  : <Note>{tr('Select a vehicle combatant to manage its crew and seats.')}</Note>
              ) : null}
              {tab === 'vehicleStatus' ? (
                hudCharacter?.vehicle
                  ? <VehicleStatusPanel vehicle={hudCharacter} onClose={closeStatusPanel} />
                  : null
              ) : null}
              {tab === 'characterStatus' ? (
                hudCharacter && !hudCharacter.vehicle && !hudCharacter.combatDevice
                  ? <CharacterStatusPanel
                    character={hudCharacter}
                    allArmor={app.allArmor}
                    customConsumables={app.customConsumables}
                    campaignStatuses={app.campaignStatuses}
                    hardcoreRadiationRules={app.hardcoreRadiationRules}
                    mutantGhoulRadiationRules={app.mutantGhoulRadiationRules}
                    ghoulRadiationHealingOption={app.ghoulRadiationHealingOption}
                    onClose={closeStatusPanel}
                  />
                  : null
              ) : null}
              {tab === 'blast' ? (
                <>
                  <BlastPanel board={board} characters={chars} profiles={p.areaProfiles}
                    traps={app.allWeapons.filter(weapon => weapon.category === 'minesTraps')}
                    pendingTrapId={pendingTrapPlacementId}
                    onSelectTrap={setPendingTrapPlacementId}
                    onCancelTrapPlacement={() => setPendingTrapPlacementId(null)}
                    profileId={blastId} onProfile={id => { setBlastId(id); setOverrides({}); }}
                    rangeOverrides={app.areaProfileRangeOverrides}
                    impact={impact} overrides={overrides} onOverride={(id, z) => setOverrides(o => ({ ...o, [id]: z }))} onClear={() => { setImpact(null); setOverrides({}); }}
                    onConfirm={(pid, a) => { p.onAreaAttack(pid, a); }} />
                  {burst ? (
                    <View style={{ gap: 6 }}>
                      {p.burstFollowupActive
                        ? <Note tone="warn">Follow-up in progress: the same attack rerolls the remaining missed rounds, with no extra AP or ammunition.</Note>
                        : <Note tone="info">{tr('Stray-fire cone begins behind {0} and widens to three cell widths at range.', nameOf(burst.aimCharacterId))}</Note>}
                      {burst.inside.length
                        ? burst.inside.map((t, i) => <Note key={t.characterId}>{tr('{0}. {1} at {2} m', i + 1, nameOf(t.characterId), tokenDistance(aTok!, t, board))}</Note>)
                        : <Note tone="warn">{tr('No active characters are caught behind {0}.', nameOf(burst.aimCharacterId))}</Note>}
                      <Note>{tr('Only missed bullets carry forward, one target at a time; a hit stops that bullet.')}</Note>
                      {p.onResolveStray && nextStrayTarget
                        ? <Btn compact label={tr('RESOLVE MISSED ROUNDS AT {0}', nameOf(nextStrayTarget.characterId).toUpperCase())}
                          onPress={() => { p.onResolveStray!(nextStrayTarget.characterId); setPopup('attack'); }} />
                        : null}
                    </View>
                  ) : null}
                </>
              ) : null}
               {tab === 'spawn' ? <SpawnPanel board={board} characters={chars} vehicles={app.allVehicles.map(v => ({
                 ...v, portrait: app.vehicleCatalogPortraits[v.id] ?? v.portrait,
                 ...(app.vehicleCatalogPortraitSettings[v.id] ?? {}),
                 }))}
                 addCharacter={app.addCharacter} updateCharacter={app.updateCharacter} update={update}
                 onPlaceVehicle={vehicle => {
                    const isNewVehicle = !chars.some(character => character.id === vehicle.id);
                    if (isNewVehicle) app.addCharacter(vehicle);
                    stagePlacement(vehicle);
                 }} /> : null}
                {tab === 'obstacles' ? <>
                  <Note>Board changes save automatically with this campaign.</Note>
                  <ObstaclePanel
                    board={board}
                    update={update}
                    library={app.obstacleLibrary}
                    referencedItemIds={referencedObstacleItemIds}
                    updateLibrary={app.updateObstacleLibrary}
                    pendingPlacement={pendingObstaclePlacement}
                    onBeginPlacement={item => {
                      setPendingObstaclePlacement(item);
                      setObstacleId(null);
                      setMovingObstacleId(null);
                      setEditingObstacleFootprint(false);
                    }}
                    onCancelPlacement={() => setPendingObstaclePlacement(null)}
                    menuVisible
                  />
                </> : null}
                </ScrollView>
              </View>
            </View>
          ) : null}

        {!calc && (
          floatingHud
            ? (!!selectedId || !!targetingStep || shotReadoutDistance !== null || !!gmActionToken || !!gmTokenMoveId || !!pendingPlacement || movementMode)
            : true
        ) && !(cinematicCameraActive || vehicleMovementActive) ? (
          <View
            testID={desktopHud
              ? 'combat-visualizer-desktop-hud-overlay'
              : floatingHud ? 'combat-visualizer-floating-hud' : undefined}
            pointerEvents="box-none"
            style={floatingHud ? {
              position: 'absolute',
              left: floatingHudLeft,
              bottom: floatingHudBottom,
              width: floatingHudWidth,
              zIndex: 40,
              elevation: 18,
            } : desktopHud
              ? {
                position: 'absolute',
                bottom: floatingHudBottom,
                width: floatingHudWidth,
                left: floatingHudLeft,
                alignSelf: 'center',
                zIndex: 40,
                elevation: 18,
              }
              : { position: 'relative' }}
          >
            {!calc && pendingPlacement ? (
              <View testID="combat-visualizer-placement-toolbar" style={{
                position: 'absolute',
                bottom: '100%',
                left: 0,
                right: 0,
                alignSelf: 'center',
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 8,
                marginBottom: showTargetPrompt ? targetPromptHeight + 14 : 8,
                paddingHorizontal: 10,
                paddingVertical: 7,
                borderWidth: 1,
                borderColor: c.border,
                borderRadius: 8,
                backgroundColor: c.secondary,
                zIndex: 55,
                elevation: 32,
              }}>
                <Text testID="combat-visualizer-placement-cell" style={{ display: 'none' }}>
                  {`${pendingPlacement.q},${pendingPlacement.r}`}
                </Text>
                <View style={{ flex: 1, minWidth: 100 }}>
                  <Text numberOfLines={1} style={{ color: c.primary, fontSize: 10, fontWeight: '900', letterSpacing: 0.8 }}>
                    {tr(p.pendingTrapPlacement?.character.id === pendingPlacement.characterId
                      ? 'PLACE DEVICE'
                      : isVehicle(pendingPlacement.characterId) ? 'PLACE VEHICLE' : 'PLACE CHARACTER')}
                    : {nameOf(pendingPlacement.characterId)}
                  </Text>
                  <Text numberOfLines={2} style={{ color: c.mutedForeground, fontSize: 9 }}>
                    {p.pendingTrapPlacement?.character.id === pendingPlacement.characterId
                      ? tr(p.pendingTrapPlacement.gmPlacement
                        ? 'Move the device preview, then confirm or cancel. It is not placed until confirmed.'
                        : 'Move the device preview, then confirm. The Traps AP cost is already spent and is not refunded if canceled.')
                      : tr('Tap/click a hex or drag the token. Drag the map to pan/orbit; pinch/wheel to zoom.')}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Btn compact icon="check" label={tr('Confirm placement')} testID="combat-visualizer-confirm-placement"
                    onPress={confirmPlacement} active />
                  <Btn compact icon="x" label={tr('Cancel placement')} testID="combat-visualizer-cancel-placement" onPress={cancelPlacement} />
                </View>
              </View>
            ) : null}
            {!calc && movementMode ? (
              <View testID="movement-confirmation-panel" style={{
                position: 'absolute',
                bottom: '100%',
                left: 0,
                right: 0,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                marginBottom: 8,
                paddingHorizontal: 10,
                paddingVertical: 8,
                borderWidth: 1,
                borderColor: c.primary,
                borderRadius: 8,
                backgroundColor: c.card,
                zIndex: 55,
                elevation: 32,
              }}>
                <View style={{ width: '100%', alignItems: 'center', gap: 2 }}>
                  <Text numberOfLines={1} style={{ width: '100%', color: c.primary, fontSize: 9, fontWeight: '900', letterSpacing: 0.8, textAlign: 'center' }}>
                    {tr('MOVEMENT PREVIEW')}
                  </Text>
                  {movementPreview ? (
                    <>
                      <Text numberOfLines={1} style={{ width: '100%', color: c.text, fontSize: 9, textAlign: 'center' }}>
                        {board.grid === 'hex'
                          ? tr('MOVE {0} M · {1} HEX · CUMULATIVE {2} AP · THIS MOVE {3} AP · AP AFTER {4}',
                            movementPreview.distanceMeters.toFixed(2),
                            (movementPreview.horizontalMeters / board.metersPerCell).toFixed(2),
                            movementPreview.cumulativeCost,
                            movementPreview.cost,
                            Math.max(0, hudCurrentAP - movementPreview.cost))
                          : tr('MOVE {0} M · CUMULATIVE {1} AP · THIS MOVE {2} AP · AP AFTER {3}',
                            movementPreview.distanceMeters.toFixed(2),
                            movementPreview.cumulativeCost,
                            movementPreview.cost,
                            Math.max(0, hudCurrentAP - movementPreview.cost))}
                      </Text>
                      {board.movementMode === 'free' ? (
                        <Text numberOfLines={1} style={{ width: '100%', color: c.mutedForeground, fontSize: 8, textAlign: 'center' }}>
                          {tr('HORIZONTAL {0} M · CLIMB {1} M', movementPreview.horizontalMeters.toFixed(2), movementPreview.verticalMeters.toFixed(2))}
                        </Text>
                      ) : null}
                      {movementPreview.error ? <Text numberOfLines={2} style={{ width: '100%', color: c.destructive, fontSize: 9, textAlign: 'center' }}>{tr(movementPreview.error)}</Text> : null}
                      {movementPreview.warning ? <Text numberOfLines={2} style={{ width: '100%', color: c.mutedForeground, fontSize: 9, textAlign: 'center' }}>{tr(movementPreview.warning)}</Text> : null}
                    </>
                  ) : (
                    <Text numberOfLines={2} style={{ width: '100%', color: c.mutedForeground, fontSize: 9, textAlign: 'center' }}>
                      {tr('Hover over or tap a hex to preview the route.')}
                    </Text>
                  )}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                  <Btn compact icon="check" label={tr('CONFIRM')} active
                    disabled={!movementPreview || !!movementPreview.error || movementPreview.distanceMeters < 0.001}
                    onPress={confirmMovement} />
                  <Btn compact icon="x" label={tr('CANCEL')} onPress={cancelMovement} />
                </View>
              </View>
            ) : null}
            {!calc && gmTokenMoveId ? (
              <View testID="gm-token-move-panel" style={{
                position: 'absolute',
                bottom: '100%',
                left: 0,
                right: 0,
                alignSelf: 'center',
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 8,
                marginBottom: 8,
                padding: 8,
                borderWidth: 1,
                borderColor: c.primary,
                borderRadius: 8,
                backgroundColor: c.card,
                zIndex: 55,
                elevation: 32,
              }}>
                <View style={{ flex: 1, minWidth: 100 }}>
                  <Text numberOfLines={1} style={{ color: c.primary, fontSize: 9, fontWeight: '900', letterSpacing: 0.8 }}>
                    {tr('MOVE TOKEN')}: {nameOf(gmTokenMoveId)}
                  </Text>
                  <Text numberOfLines={2} style={{ color: c.mutedForeground, fontSize: 9 }}>
                    {tr('Click a grid cell to move {0}, or cancel.', nameOf(gmTokenMoveId))}
                  </Text>
                </View>
                <Btn compact icon="x" label={tr('CANCEL')} onPress={cancelGmTokenMove} />
              </View>
            ) : null}
            {!gmTokenMoveId && gmActionToken && !tab && !movementMode && !popup && !mapMenuOpen ? (
              <View testID="gm-token-actions" style={{
                position: 'absolute',
                bottom: '100%',
                alignSelf: 'center',
                maxWidth: winW - sideL - sideR - 16,
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                marginBottom: 6,
                padding: 8,
                borderWidth: 1,
                borderColor: c.border,
                borderRadius: 8,
                backgroundColor: c.card,
                zIndex: 45,
                elevation: 25,
              }}>
                <Btn compact icon="move" label={tr('MOVE TOKEN')} testID="gm-token-move-start" onPress={beginGmTokenMove} />
                <Btn compact icon="trash-2" danger label={tr('REMOVE FROM BOARD')} onPress={removeGmTokenFromBoard} />
              </View>
            ) : null}
            {showTargetPrompt ? (
              <View
                testID="combat-visualizer-hud-prompt"
                pointerEvents={targetingStep ? 'box-none' : 'none'}
                onLayout={event => {
                  const nextHeight = Math.round(event.nativeEvent.layout.height);
                  setTargetPromptHeight(current => current === nextHeight ? current : nextHeight);
                }}
                style={{
                  position: 'absolute',
                  bottom: '100%',
                  left: 0,
                  right: 0,
                  alignSelf: 'stretch',
                  marginBottom: 6,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderWidth: 1,
                  borderColor: targetingStep ? c.primary : c.border,
                  borderRadius: 8,
                  backgroundColor: c.card,
                  zIndex: 45,
                  elevation: 20,
                }}
              >
                {wreckageEscapePrompt ? (
                  <Text
                    testID="combat-visualizer-wreckage-escape-prompt"
                    numberOfLines={2}
                    style={{
                      color: c.destructive,
                      textAlign: 'center',
                      fontSize: mobileLandscape ? 9 : 10,
                      fontWeight: '900',
                      letterSpacing: 0.35,
                    }}
                  >
                    {tr('ESCAPING WRECKAGE · {0} TURNS LEFT', wreckageEscapePrompt.roundsRemaining)}
                  </Text>
                ) : targetingStep ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Text
                      numberOfLines={2}
                      style={{
                        flex: 1,
                        color: c.primary,
                        textAlign: 'center',
                        fontSize: mobileLandscape ? 9 : 10,
                        fontWeight: '700',
                      }}
                    >
                      {notice || tr(targetingStep === 'attacker' ? 'Tap a token to set the attacker.' : 'Tap a token to set the target.')}
                    </Text>
                    <Touch
                      testID="combat-visualizer-cancel-targeting"
                      accessibilityRole="button"
                      accessibilityLabel={tr('Cancel target selection')}
                      onPress={cancelTargeting}
                      style={{ minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, borderWidth: 1, borderColor: c.border, borderRadius: 5 }}
                    >
                      <Feather name="x" size={12} color={c.primary} />
                      <Text style={{ color: c.primary, fontSize: 8, fontWeight: '900' }}>{tr('CANCEL')}</Text>
                    </Touch>
                  </View>
                ) : shotReadoutDistance !== null ? (
                  <View style={{ alignItems: 'center', gap: 3 }}>
                    <Text
                      testID="combat-visualizer-targeting-name"
                      numberOfLines={2}
                      style={{
                        color: c.mutedForeground,
                        textAlign: 'center',
                        fontSize: mobileLandscape ? 8 : 9,
                        fontWeight: '800',
                      }}
                    >
                      {tr('{0} Targeting: {1}', nameOf(p.attackerId), nameOf(p.defenderId))}
                    </Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 9 }}>
                      <Text
                        style={{
                          color: c.text,
                          textAlign: 'center',
                          fontSize: mobileLandscape ? 11 : narrow ? 12 : 13,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {tr('Shot distance: {0} m', shotReadoutDistance)}
                      </Text>
                      {p.chanceToHit !== null && p.chanceToHit !== undefined ? (
                        <Text
                          testID="combat-visualizer-hit-chance"
                          style={{
                            color: p.chanceToHit >= 60 ? '#4a8c3f' : p.chanceToHit >= 35 ? c.primary : c.destructive,
                            textAlign: 'center',
                            fontSize: mobileLandscape ? 11 : narrow ? 12 : 13,
                            fontWeight: '900',
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {tr('CHANCE TO HIT')} {p.chanceToHit}%
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}
            {(!mobileLandscape || selectedId || activeWreckageCharacter) ? <CombatHudDock
              attacker={hudCharacter}
              hasSelectedCharacter={!!selectedId || !!activeWreckageCharacter}
              calculatorAttackerId={p.attackerId}
              active={hudCharacter?.id === activeId}
              currentAP={hudCurrentAP}
              maxAP={hudMaxAP}
              weaponSlots={hudCharacter?.id === p.attackerId ? p.combatHudWeapons : hudCombatControls?.weaponSlots ?? []}
              selectedWeaponId={hudCharacter?.id === p.attackerId ? p.selectedAttackWeaponId : hudCombatControls?.selectedWeaponId ?? null}
              selectedFireMode={p.selectedFireMode}
              logEntries={app.combatLogEntries.length
                ? app.combatLogEntries.slice(-4).map(entry => entry.text)
                : hudLogEntries}
              onOpenCombatLog={() => setShowCombatLog(true)}
              showLogButton={!floatingHud || !!selectedId}
              compact={narrow}
              landscape={floatingHud || desktopHud}
              desktop={desktopHud}
              portraitCompact={portraitCompactHud}
              horizontalLayout={horizontalHudLayout}
              horizontalLayoutWidth={floatingHud ? floatingHudWidth : desktopHud ? Math.min(DESKTOP_HUD_WIDTH, landscapeContentWidth - 16) : landscapeContentWidth}
              bottomInset={floatingHud || desktopHud
                ? 4
                : Math.max(insets.bottom, Platform.OS === 'web' ? 12 : 7)}
              onSelectWeapon={weaponId => p.onAttackWeaponSelect(weaponId, hudCharacter?.id)}
              onToggleWeapon={() => p.onToggleWeapon(hudCharacter?.id)}
              onReloadSelectedWeapon={weaponId => p.onReloadSelectedWeapon(weaponId, hudCharacter?.id)}
              onSelectFireMode={p.onFireModeSelect}
              onOpenTargetedAttack={openTargetedAttackMenu}
              onCloseTargetedAttack={() => {
                setTargetedAttackMenuOpen(false);
                setPendingTargetedAttackKey(null);
              }}
              targeting={!!targetingStep}
              canAttack={!!hudCharacter && !hudCharacter.combatDevice}
              onTarget={beginTargetSelection}
              movementMode={movementMode}
              canMove={canMove}
              movementPreviewAP={movementPreview ? hudCurrentAP - movementPreview.cost : null}
              movementPreviewInvalid={!!movementPreview?.error}
              onToggleMove={() => movementMode ? cancelMovement() : beginMovement()}
              onAttack={() => {
                const characterId = hudCharacter?.id;
                if (!characterId) return;
                withTurnOrderWarning(characterId, () => {
                  p.onAttackerChange(characterId);
                  setDrivePanelOpen(false);
                  setTargetedAttackMenuOpen(false);
                  cancelMovement();
                  setPopup('attack');
                });
              }}
              onOpenBlastPlacement={activateBlastPlacement}
              onOpenActions={() => {
                const characterId = hudCharacter?.id;
                if (!characterId) return;
                withTurnOrderWarning(characterId, () => {
                  p.onAttackerChange(characterId);
                  setDrivePanelOpen(false);
                  cancelMovement();
                  setPopup('actions');
                });
              }}
              onEndTurn={() => {
                cancelMovement();
                initiativeManualScrollRef.current = false;
                app.nextTurn();
                recordHudLog(tr('Turn advanced.'));
              }}
              endTurnLabel={activeTurnEntry?.turnKind === 'vehicle' ? 'END VEHICLE TURN' : 'END TURN'}
              canEndTurn={app.initiativeEntries.length > 0 && hudCharacter?.id === activeId}
              canOpenTokenControls={!!hudCharacter && !!boardTokenFor(hudCharacter.id, board, chars)}
              onOpenTokenControls={openTokenSettings}
              crewPanelOpen={tab === 'crew'}
              vehicleStatusPanelOpen={tab === 'vehicleStatus'}
              characterStatusPanelOpen={tab === 'characterStatus'}
              drivingPanelOpen={drivePanelOpen}
              driveControlAvailable={!!hudVehicleToken
                && (gm || activeId === hudCharacter?.id || hudVehicleCharacter?.id === hudCharacter?.id)}
              vehicleCapsized={!!hudVehicleCharacter?.vehicle?.capsized}
              vehicleStats={hudVehicleStats}
              showHelpCrew={canHelpWreckageCrew}
              onHelpCrew={() => setHelpCrewOpen(true)}
              canEndSwimming={gm && !!hudCharacter?.isSwimming}
              onEndSwimming={() => {
                if (hudCharacter?.isSwimming) app.updateCharacter({ ...hudCharacter, isSwimming: false });
              }}
              onOpenCrew={() => openTab('crew')}
              onOpenVehicleStatus={() => openTab('vehicleStatus')}
              onOpenCharacterStatus={() => openTab('characterStatus')}
              onOpenDriving={toggleDrivingPanel}
              onDetonateDevice={() => {
                if (hudCharacter?.combatDevice) p.onDetonateDevice?.(hudCharacter.id);
              }}
              onToggleDeviceArmed={() => {
                if (hudCharacter?.combatDevice) p.onToggleDeviceArmed?.(hudCharacter.id);
              }}
            /> : null}
          </View>
        ) : null}

        {!calc && drivePanelOpen && hudVehicleCharacter?.vehicle ? (
          <View
            testID="combat-visualizer-drive-overlay"
            pointerEvents="box-none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: Math.max(insets.bottom, Platform.OS === 'web' ? 34 : 4) + 4,
              alignItems: 'center',
              zIndex: 70,
              elevation: 40,
            }}
          >
            <View
              testID="combat-visualizer-drive-popup"
              style={{
                width: drivePanelWidth,
                maxWidth: '100%',
                maxHeight: drivePanelMaxHeight,
                borderWidth: 1,
                borderColor: c.border,
                borderRadius: 10,
                backgroundColor: c.card,
                overflow: 'hidden',
                elevation: 12,
              }}
            >
              <View style={{
                minHeight: 38,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingLeft: 12,
                paddingRight: 7,
                borderBottomWidth: 1,
                borderBottomColor: c.border,
                backgroundColor: c.background,
              }}>
                <Text numberOfLines={1} style={{ flex: 1, color: c.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1 }}>
                  {drivePanelMode === 'plan' ? tr('DRIVE PLAN') : tr('PILOT CHECK')}
                </Text>
                <Touch
                  testID="combat-visualizer-drive-close"
                  accessibilityRole="button"
                  accessibilityLabel={tr('Close driving controls')}
                  onPress={() => setDrivePanelOpen(false)}
                  style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Feather name="x" size={18} color={c.text} />
                </Touch>
              </View>
              <ScrollView
                testID="combat-visualizer-drive-scroll"
                nestedScrollEnabled
                style={{ flexShrink: 1 }}
                contentContainerStyle={{ padding: 8, gap: 8 }}
                keyboardShouldPersistTaps="handled"
              >
                {drivePanelMode === 'plan' ? (
                  <DrivingPanel
                    board={board}
                    characters={chars}
                    token={hudVehicleToken}
                    round={app.currentRound}
                    onPreview={(cells, blocked) => {
                      setPathCells(cells);
                      setPathBlocked(!!blocked);
                    }}
                    update={update}
                    combatActive={app.initiativeEntries.length > 0}
                    activeActorId={activeId}
                    gm={gm}
                    effectivePilot={character => effectivePilotSkill(character, {
                      allArmor: app.allArmor,
                      hardcoreRadiationRules: app.hardcoreRadiationRules,
                      mutantGhoulRadiationRules: app.mutantGhoulRadiationRules,
                      ghoulRadiationHealingOption: app.ghoulRadiationHealingOption,
                    })}
                  />
                ) : (
                  <PilotCheckPanel
                    board={board}
                    characters={chars}
                    token={hudVehicleToken}
                    round={app.currentRound}
                    update={update}
                    combatActive={app.initiativeEntries.length > 0}
                    activeActorId={activeId}
                    gm={gm}
                    immediateMovement={immediateDriverTurn}
                    onPreview={(cells, blocked) => {
                      setPathCells(cells);
                      setPathBlocked(!!blocked);
                    }}
                    onClose={() => setDrivePanelOpen(false)}
                    onCrash={(vehicleCharacterId, speedKph) => app.queueVehiclePilotCrash(vehicleCharacterId, speedKph)}
                    onImmediateMovementResolved={vehicleCharacterId =>
                      app.finishVehicleMovementOnDriverTurn(vehicleCharacterId)}
                    effectivePilot={character => effectivePilotSkill(character, {
                      allArmor: app.allArmor,
                      hardcoreRadiationRules: app.hardcoreRadiationRules,
                      mutantGhoulRadiationRules: app.mutantGhoulRadiationRules,
                      ghoulRadiationHealingOption: app.ghoulRadiationHealingOption,
                    })}
                  />
                )}
              </ScrollView>
            </View>
          </View>
        ) : null}

        <Modal
          visible={helpCrewOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setHelpCrewOpen(false)}
        >
          <View style={{ flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.78)', padding: 16 }}>
            <View style={{
              maxHeight: '80%',
              borderWidth: 1,
              borderColor: c.border,
              borderRadius: 10,
              backgroundColor: c.card,
              overflow: 'hidden',
            }}>
              <View style={{
                minHeight: 42,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingLeft: 12,
                paddingRight: 7,
                borderBottomWidth: 1,
                borderBottomColor: c.border,
                backgroundColor: c.background,
              }}>
                <Text style={{ color: c.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1 }}>
                  {tr('HELP A TRAPPED ALLY')}
                </Text>
                <Touch
                  testID="combat-visualizer-help-crew-close"
                  accessibilityRole="button"
                  accessibilityLabel={tr('Close help crew')}
                  onPress={() => setHelpCrewOpen(false)}
                  style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Feather name="x" size={18} color={c.text} />
                </Touch>
              </View>
              <ScrollView contentContainerStyle={{ padding: 12, gap: 8 }} keyboardShouldPersistTaps="handled">
                <Text style={{ color: c.mutedForeground, fontSize: 11 }}>
                  {tr('An uninjured ally in the same vehicle spends their turn to pull a broken-limb occupant free. This uses all remaining AP.')}
                </Text>
                {helpCrewTargets.map(target => (
                  <Touch
                    key={target.id}
                    testID={`combat-visualizer-help-crew-${target.id}`}
                    accessibilityRole="button"
                    onPress={() => {
                      if (!hudCharacter) return;
                      const helped = app.helpWreckageCrew(hudCharacter.id, target.id);
                      setHelpCrewOpen(false);
                      setNotice(helped
                        ? tr('{0} helps {1} escape the wreck.', hudCharacter.name, target.name)
                        : tr('Help requires an active, uninjured ally in the same vehicle.'));
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: 10,
                      borderWidth: 1,
                      borderColor: c.border,
                      borderRadius: 7,
                      backgroundColor: c.background,
                    }}
                  >
                    <Text style={{ color: c.text, fontSize: 12, fontWeight: '700' }}>{target.name}</Text>
                    <Text style={{ color: c.primary, fontSize: 9, fontWeight: '900' }}>
                      {tr('{0} TURNS', target.wreckageEscape?.roundsRemaining ?? 0)}
                    </Text>
                  </Touch>
                ))}
                {!helpCrewTargets.length ? <Text style={{ color: c.mutedForeground, fontSize: 11 }}>{tr('No trapped allies can be helped right now.')}</Text> : null}
              </ScrollView>
            </View>
          </View>
        </Modal>

        {!calc && floatingHud && !selectedId ? (
          <View
            testID="combat-visualizer-floating-log"
            pointerEvents="box-none"
            style={{
              position: 'absolute',
              left: floatingHudLogLeft,
              bottom: floatingHudLogBottom,
              zIndex: 41,
              elevation: 20,
            }}
          >
            <CombatHudLogButton
              logEntries={app.combatLogEntries.length
                ? app.combatLogEntries.slice(-4).map(entry => entry.text)
                : hudLogEntries}
              onPress={() => setShowCombatLog(true)}
              compact
              landscape={mobileLandscape}
              iconOnly={!mobileLandscape}
              miniature={mobileLandscape}
              buttonWidth={mobileLandscape ? floatingHudLogSize : undefined}
            />
          </View>
        ) : null}

        {initiativePopupOpen ? (
          <View
            testID="combat-initiative-tracker-popup"
            style={{
              position: 'absolute',
              top: mobileHeaderLayout ? topPad + 116 : mobileLandscape ? topPad + 44 : topPad + 135,
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 50,
              alignItems: 'center',
              justifyContent: 'flex-start',
              paddingHorizontal: mobileLandscape ? 8 : 12,
              paddingTop: 0,
              paddingBottom: mobileLandscape ? 6 : 14,
              backgroundColor: 'rgba(0,0,0,0.72)',
            }}
          >
            <View style={{ width: '100%', maxWidth: 720, maxHeight: mobileLandscape ? '94%' : '88%', overflow: 'hidden', borderWidth: 1, borderColor: c.primary, borderRadius: 8, backgroundColor: c.background }}>
              <ScrollView
                style={{ flexShrink: 1 }}
                contentContainerStyle={{ padding: 10, paddingBottom: Math.max(insets.bottom, 12) + 10, gap: 6 }}
                keyboardShouldPersistTaps="handled"
              >
                <View
                  testID="combat-initiative-tracker-title-row"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingHorizontal: mobileLandscape ? 2 : 4,
                    paddingVertical: mobileLandscape ? 2 : 4,
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: c.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1.3, textAlign: 'center' }}>
                      {tr('INITIATIVE TRACKER')}
                    </Text>
                    <Text numberOfLines={1} style={{ color: c.mutedForeground, fontSize: 10 }}>
                      {app.combatActive ? `${tr('ROUND')} ${app.currentRound}` : tr('No active combat')}
                      {activeTurnEntry ? ` · ${tr(activeTurnEntry.turnKind === 'vehicle' ? 'VEHICLE TURN' : 'ACTIVE TURN')}: ${activeTurnEntry.name}` : ''}
                    </Text>
                  </View>
                  <Touch
                    accessibilityRole="button"
                    accessibilityLabel={tr('Close initiative tracker')}
                    onPress={() => {
                      setInitiativePopupOpen(false);
                      p.onCloseInitiativeTracker();
                    }}
                    style={{ padding: 4 }}
                  >
                    <Feather name="x" size={20} color={c.primary} />
                  </Touch>
                </View>
                {p.initiativeTrackerContent}
              </ScrollView>
            </View>
          </View>
        ) : null}

        {!calc && (popup === 'attack' || popup === 'damage') ? (
          <View
            testID="combat-visualizer-roll-popup-layer"
            pointerEvents="box-none"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: Math.max(insets.bottom, 4) + 6,
              height: Math.min(360, Math.max(120, Math.round(winH * 0.34))),
              zIndex: 70,
              elevation: 48,
              alignItems: 'center',
            }}
          >
            <View
              testID={popup === 'attack' ? 'combat-visualizer-attack-popup' : 'combat-visualizer-damage-popup'}
              style={{
                width: Math.min(720, winW - sideL - sideR - 16),
                height: '100%',
                overflow: 'hidden',
                borderWidth: 1,
                borderColor: c.primary,
                borderRadius: 8,
                backgroundColor: c.background,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: mobileLandscape ? 8 : 12, paddingVertical: mobileLandscape ? 6 : 9, borderBottomWidth: 1, borderBottomColor: c.border }}>
                <Text style={{ flex: 1, color: c.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1.3 }}>
                  {tr(popup === 'attack' ? (p.aimingSpendsAP && !p.apSpent && !p.attackResolved ? 'AIM' : 'ATTACK') : 'ROLL FOR DAMAGE')}
                </Text>
                <Touch testID="combat-visualizer-popup-close" accessibilityLabel={tr('Close popup')}
                  onPress={() => {
                    p.onCloseAimPopupOverlay?.();
                    setPopup(null);
                  }} style={{ padding: 4 }}>
                  <Feather name="x" size={20} color={c.primary} />
                </Touch>
              </View>
              <View style={{ flex: 1, minHeight: 0, position: 'relative' }}>
                <ScrollView
                  testID="combat-visualizer-roll-popup-scroll"
                  style={{ flex: 1 }}
                  contentContainerStyle={{ padding: 8, gap: 8 }}
                  keyboardShouldPersistTaps="handled"
                >
                  {popup === 'attack' && p.aimingSpendsAP && !p.apSpent && !p.attackResolved ? (
                    <View testID="combat-visualizer-aim-popup">{p.aimPopupCombatPanel ?? p.combatPanel}</View>
                  ) : popup === 'attack' ? (
                    <>
                      {p.attackPopup}
                      {p.damageReady && (
                        <Touch
                          testID="combat-visualizer-open-damage"
                          accessibilityRole="button"
                          accessibilityLabel={tr('Roll Damage')}
                          onPress={() => setPopup('damage')}
                          style={{ minHeight: 42, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: c.primary, borderRadius: 7, backgroundColor: c.primary, paddingHorizontal: 12, marginTop: 2 }}
                        >
                          <Text style={{ color: c.primaryForeground, fontSize: 12, fontWeight: '900', letterSpacing: 1 }}>
                            {tr('ROLL DAMAGE')}
                          </Text>
                        </Touch>
                      )}
                    </>
                  ) : p.damagePopup}
                </ScrollView>
                {popup === 'attack'
                  && p.aimingSpendsAP
                  && !p.apSpent
                  && !p.attackResolved
                  ? p.aimPopupOverlay
                  : null}
              </View>
              {p.resultsReady
                && (!p.damageReady || p.damageApplied)
                && !p.criticalPopup ? (
                  <View style={{ paddingHorizontal: 8, paddingTop: 7, paddingBottom: Math.max(insets.bottom > 0 ? 0 : 6, 2), borderTopWidth: 1, borderTopColor: c.border }}>
                    <Touch
                      testID="combat-visualizer-confirm-results"
                      accessibilityRole="button"
                      accessibilityLabel={tr('Confirm results')}
                      onPress={() => {
                        p.onConfirmResults?.();
                        setPopup('attack');
                        setTargetedAttackMenuOpen(false);
                        clearTargetSelection();
                        setNotice('');
                      }}
                      style={{ minHeight: 42, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: c.primary, borderRadius: 7, backgroundColor: c.primary, paddingHorizontal: 12 }}
                    >
                      <Text style={{ color: c.primaryForeground, fontSize: 12, fontWeight: '900', letterSpacing: 1 }}>
                        {tr('Confirm results')}
                      </Text>
                    </Touch>
                  </View>
                ) : null}
              {popup === 'attack' && p.criticalPopup ? (
                <View
                  testID="combat-visualizer-critical-table-overlay"
                  pointerEvents="auto"
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    top: 0,
                    bottom: 0,
                    zIndex: 90,
                    elevation: 70,
                    backgroundColor: 'rgba(0,0,0,0.82)',
                  }}
                >
                  {p.criticalPopup}
                </View>
              ) : null}
            </View>
          </View>
        ) : null}

        {!calc && popup === 'actions' ? (
          <View testID="combat-visualizer-actions-popup" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 30, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 14, backgroundColor: 'rgba(0,0,0,0.72)' }}>
            <View style={{ width: '100%', maxWidth: 720, maxHeight: mobileLandscape ? '94%' : '88%', overflow: 'hidden', borderWidth: 1, borderColor: c.primary, borderRadius: 8, backgroundColor: c.background }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: mobileLandscape ? 8 : 12, paddingVertical: mobileLandscape ? 6 : 9, borderBottomWidth: 1, borderBottomColor: c.border }}>
                <Text style={{ flex: 1, color: c.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1.3 }}>{tr('MOVEMENT / ACTIONS')}</Text>
                <Touch testID="combat-visualizer-actions-popup-close" accessibilityLabel={tr('Close popup')} onPress={() => setPopup(null)} style={{ padding: 4 }}>
                  <Feather name="x" size={20} color={c.primary} />
                </Touch>
              </View>
              <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: Math.max(insets.bottom, 12) + 12, gap: 10 }} keyboardShouldPersistTaps="handled">
                {p.actionsPopup}
              </ScrollView>
            </View>
          </View>
        ) : null}

        {!calc && targetedAttackMenuOpen && p.targetedAttackOptions.length ? (
          <View
            testID="combat-visualizer-targeted-attack-menu"
            style={{
              position: 'absolute',
              left: Math.max(8, (winW - Math.min(520, winW - 16)) / 2),
              bottom: Math.max(insets.bottom, 4) + (floatingHud ? (mobileLandscape ? 124 : 172) : 150),
              width: Math.min(520, winW - 16),
              maxHeight: Math.max(260, winH - Math.max(insets.top, 8) - Math.max(insets.bottom, 4) - (floatingHud ? 190 : 164)),
              zIndex: 74,
              elevation: 52,
            }}
          >
            <View style={{ maxHeight: '100%' }}>
              <View style={{ position: 'absolute', top: 8, right: 8, zIndex: 3 }}>
                <Touch
                  testID="combat-visualizer-targeted-attack-close"
                  accessibilityRole="button"
                  accessibilityLabel={tr('Close targeted attack menu')}
                  onPress={() => {
                    setTargetedAttackMenuOpen(false);
                    setPendingTargetedAttackKey(null);
                  }}
                  style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Feather name="x" size={16} color={c.primary} />
                </Touch>
              </View>
              <ScrollView
                style={{ maxHeight: '100%' }}
                contentContainerStyle={{ padding: 4, paddingBottom: Math.max(insets.bottom, 6) }}
                keyboardShouldPersistTaps="handled"
              >
                <AimedTargetDiagram
                  archetype={p.targetingArchetype ?? 'humanoid'}
                  artwork={targetingCharacter?.vehicle ? undefined : targetingStandee}
                  title={chars.find(character => character.id === p.defenderId)?.name ?? tr('TARGET')}
                  options={p.targetedAttackOptions.map(option => ({
                    ...option,
                    selected: option.key === pendingTargetedAttackKey,
                    disabled: Boolean(option.disabled || (p.apSpent && option.key !== p.targetedAttackOptions.find(candidate => candidate.selected)?.key)),
                  }))}
                  onSelect={setPendingTargetedAttackKey}
                />
              </ScrollView>
              <View style={{ paddingHorizontal: 6, paddingTop: 7, paddingBottom: Math.max(insets.bottom, 6), borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.card, gap: 5 }}>
                {!p.defenderId ? (
                  <Text style={{ color: c.mutedForeground, fontSize: 10, textAlign: 'center' }}>
                    {tr('Choose a defender before confirming this aim.')}
                  </Text>
                ) : null}
                <Touch
                  testID="combat-visualizer-confirm-aim"
                  accessibilityRole="button"
                  accessibilityLabel={p.aimingSpendsAP && !p.apSpent
                    ? tr('Confirm aim and spend {0} AP', p.aimedAttackApCost ?? '?')
                    : tr('Confirm aim')}
                  accessibilityState={{ disabled: !pendingTargetedAttackKey || !p.attackerId || !p.defenderId }}
                  disabled={!pendingTargetedAttackKey || !p.attackerId || !p.defenderId}
                  onPress={async () => {
                    const key = pendingTargetedAttackKey;
                    if (!key || !p.attackerId || !p.defenderId) return;
                    p.onTargetedAttackSelect(key);
                    if (p.aimingSpendsAP && !p.apSpent && p.onConfirmAimedAttack) {
                      const confirmed = await p.onConfirmAimedAttack(p.aimedAttackApCost);
                      if (!confirmed) return;
                    }
                    setTargetedAttackMenuOpen(false);
                    setPendingTargetedAttackKey(null);
                  }}
                  style={{
                    minHeight: 42,
                    justifyContent: 'center',
                    alignItems: 'center',
                    borderWidth: 1,
                    borderColor: c.primary,
                    borderRadius: 7,
                    backgroundColor: c.primary,
                    paddingHorizontal: 12,
                    opacity: !pendingTargetedAttackKey || !p.attackerId || !p.defenderId ? 0.45 : 1,
                  }}
                >
                  <Text style={{ color: c.primaryForeground, fontSize: 11, fontWeight: '900', letterSpacing: 0.8 }}>
                    {p.aimingSpendsAP && !p.apSpent
                      ? tr('CONFIRM AIM - SPEND {0} AP', p.aimedAttackApCost ?? '?')
                      : tr('CONFIRM AIM')}
                  </Text>
                </Touch>
              </View>
            </View>
          </View>
        ) : null}

        {calc ? (
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.background, paddingTop: topPad }} testID="tactical-calculator-overlay">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: c.border }}>
              <Touch accessibilityLabel="Close calculator" onPress={() => setCalc(false)} style={{ padding: 8 }}><Feather name="x" size={20} color={c.primary} /></Touch>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.primary, fontSize: 11, fontWeight: '900', letterSpacing: 1.4 }}>COMBAT CALCULATOR</Text>
                <Text numberOfLines={1} style={{ color: c.mutedForeground, fontSize: 10 }}>
                  {dist !== null ? tr('{0} vs {1}: {2} m ({3} grid, {4} m per cell, nearest footprint cells)', nameOf(p.attackerId), nameOf(p.defenderId), dist, translateText(board.grid), board.metersPerCell) : tr('{0} vs {1}', nameOf(p.attackerId), nameOf(p.defenderId))}
                </Text>
              </View>
              <Btn compact icon="map" label="BOARD" onPress={() => setCalc(false)} />
            </View>
            <ScrollView contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 16 }} keyboardShouldPersistTaps="handled">{p.combatPanel}</ScrollView>
          </View>
        ) : null}
        {floatingOpen ? (
          <FloatingCalculatorWindow
            bounds={{ width: winW, height: winH, top: topPad + 48, bottom: 0 }}
            subtitle={dist !== null
              ? `${nameOf(p.attackerId)} vs ${nameOf(p.defenderId)}: ${dist} m`
              : `${nameOf(p.attackerId)} vs ${nameOf(p.defenderId)}`}
            onClose={() => setFloatCalc(false)}
          >
            {p.combatPanel}
          </FloatingCalculatorWindow>
        ) : null}
        {showCombatLog ? (
          <View
            testID="combat-visualizer-full-log"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 100,
              backgroundColor: c.background,
              paddingTop: topPad,
              paddingBottom: Math.max(insets.bottom, 10),
              paddingHorizontal: narrow ? 10 : 20,
            }}
          >
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 4,
              paddingVertical: 10,
              borderBottomWidth: 1,
              borderBottomColor: c.border,
            }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ color: c.primary, fontSize: 14, fontWeight: '900', letterSpacing: 1.2 }}>
                  {tr('COMBAT LOG')}
                </Text>
                <Text style={{ color: c.mutedForeground, fontSize: 10 }}>
                  {tr('{0} entries · oldest to newest', app.combatLogEntries.length)}
                </Text>
              </View>
              <Touch
                testID="combat-visualizer-clear-log"
                accessibilityRole="button"
                accessibilityLabel={tr('Clear combat log')}
                accessibilityHint={tr('Remove all recorded combat log entries from this campaign')}
                accessibilityState={{ disabled: app.combatLogEntries.length === 0 }}
                disabled={app.combatLogEntries.length === 0}
                onPress={requestCombatLogReset}
                style={{ padding: 8, opacity: app.combatLogEntries.length === 0 ? 0.45 : 1 }}
              >
                <Feather name="trash-2" size={18} color={app.combatLogEntries.length === 0 ? c.mutedForeground : c.destructive} />
              </Touch>
              <Touch
                testID="combat-visualizer-close-log"
                accessibilityRole="button"
                accessibilityLabel={tr('Close combat log')}
                onPress={() => setShowCombatLog(false)}
                style={{ padding: 8 }}
              >
                <Feather name="x" size={22} color={c.primary} />
              </Touch>
            </View>
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingTop: 10, paddingBottom: 20, gap: 8 }}
              keyboardShouldPersistTaps="handled"
            >
              {app.combatLogEntries.length === 0 ? (
                <Note>{tr('Combat actions will appear here as they are recorded.')}</Note>
              ) : app.combatLogEntries.map(entry => (
                <View
                  key={entry.id}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: 6,
                    backgroundColor: c.card,
                  }}
                >
                  <Text style={{ color: c.mutedForeground, fontSize: 9, marginBottom: 3 }}>
                    {new Date(entry.createdAt).toLocaleTimeString()}
                  </Text>
                  <Text style={{ color: c.text, fontSize: 12, lineHeight: 17 }}>
                    {entry.text}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}
        {p.areaAttackPopup}
        {p.vehicleCrashPopup}
        {p.vehicleCollisionPopup}
      </View>
      <CampaignLootModal visible={lootWindowOpen} onClose={() => setLootWindowOpen(false)} />
      <AppTourGuideLayer layer="combat-visualizer-modal" visible={p.visible} onTourDismiss={closeBoard} />
    </Modal>
  );
}
