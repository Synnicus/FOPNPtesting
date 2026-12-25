import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, useId } from 'react';
import { AccessibilityInfo, AppState, PanResponder, Platform, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { ClipPath, Defs, G, Circle, Path, Polygon, Pattern, Rect, Text as SvgText, Image as SvgImage } from 'react-native-svg';
import { useColors } from '@/hooks/useColors';
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import { vehicleCrewBadgeOffset, vehicleCrewIds, visibleTokens } from './crew';
import { tacticalTerrainAsset } from './terrainAsset';
import { initialCameraFocus } from './cameraMath';
import { raceIconPath } from './raceIcons';
import { vehicleTopDownSilhouette } from '@/data/vehicleSilhouettes';
import { vehicleArtworkSource } from '@/data/vehicleArtSource';
import { builtInVehicleArtId, builtInVehicleTopUri, useBuiltInVehicleArtLoading } from './builtInVehicleArt';
import { defaultRacePortrait, defaultRaceTokenPortrait } from '@/data/raceStandees';
import { defaultTrapIconId, trapIconSvgDataUri } from '@/data/trapArtwork';
import type { CombatTargetingHighlight } from '@/data/combatTargeting';
import { getCharacterRaceTagIds } from '@/data/races';
import { SPEAKING_STATUS_BADGE, combatStatusBadgeDataUri, combatStatusBadgeStackOffset, combatStatusBadgeStackStartOffset, combatStatusBadgesFor } from '@/data/combatStatusBadges';
import {
  rangedMotionAnimationDurationMs, sampleMeleeAnimation, sampleShotAnimation,
  sampleShotImpactShake, sampleShotRecoil,
  SHOT_MISS_OVERSHOOT_CELLS, SHOT_TRACER_TAIL_CELLS,
  type BoardMeleeAnimation, type BoardRangedMotionAnimation, type BoardShotAnimation, type BoardShotRenderFrame,
} from '@/data/combatShotVisuals';
import { sampleCombatFloatingText, type CombatFloatingText } from '@/data/combatFx';
import { useStaticArtworkUri } from '@/components/useStaticArtworkUri';
import { buildingMaterialUri } from '@/data/buildingMaterials';
import type { Character } from '@/context/types';
import {
  DEFAULT_TACTICAL_GRID_LINE_WIDTH, boardPlaneDimensions, boardPositionFromWorld, cellPoint, footprint, obstacleArtworkBounds,
  obstacleImageDataUri, obstacleLibraryItemFor, obstacleOccupiedCells, obstacleWallEdgeSegment, pointCell,
  type BoardBurstCone, type BoardCell, type BoardPath, type BoardToken, type BuildingWallSide,
  type ObstacleLibrary, type TacticalBoard,
} from '@/data/tacticalBoard';
import { createMovementAnimation, sampleMovementAnimation, type MovementAnimation } from './movementAnimation';
import {
  allTacticalBoardCells, computeBoardFogState,
  fogBrushFootprint, fogCellKey, fogCellState, rasterizeFogBrushPolyline,
  type FogBrushMode, type FogBrushSize, type FogBrushWorldPoint,
} from '@/data/fogOfWar';

export const CELL = 32;
const HEX_R = CELL / Math.sqrt(3);
const VEHICLE_CREW_BADGE_SIZE = 12;
const VEHICLE_CREW_BADGE_STEP = 14;
const VEHICLE_CREW_BADGE_CENTER_BELOW_HEALTH = 13.5;

function buildBoardBoundaryPath(board: Pick<TacticalBoard, 'grid' | 'columns' | 'rows'>): string {
  const edges = new Map<string, { start: { x: number; y: number }; end: { x: number; y: number }; count: number }>();
  const pointKey = (point: { x: number; y: number }) => `${point.x.toFixed(3)},${point.y.toFixed(3)}`;
  for (let r = 0; r < board.rows; r++) {
    for (let column = 0; column < board.columns; column++) {
      const cell = { q: board.grid === 'hex' ? column - Math.floor(r / 2) : column, r };
      const center = cellPoint(cell, board.grid, CELL);
      const corners = board.grid === 'square'
        ? [
          { x: center.x - CELL / 2, y: center.y - CELL / 2 },
          { x: center.x + CELL / 2, y: center.y - CELL / 2 },
          { x: center.x + CELL / 2, y: center.y + CELL / 2 },
          { x: center.x - CELL / 2, y: center.y + CELL / 2 },
        ]
        : Array.from({ length: 6 }, (_, index) => {
          const angle = (60 * index - 30) * Math.PI / 180;
          return { x: center.x + HEX_R * Math.cos(angle), y: center.y + HEX_R * Math.sin(angle) };
        });
      for (let index = 0; index < corners.length; index++) {
        const start = corners[index];
        const end = corners[(index + 1) % corners.length];
        const a = pointKey(start);
        const b = pointKey(end);
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        const existing = edges.get(key);
        if (existing) existing.count++;
        else edges.set(key, { start, end, count: 1 });
      }
    }
  }
  return [...edges.values()]
    .filter(edge => edge.count === 1)
    .map(({ start, end }) => `M${start.x} ${start.y}L${end.x} ${end.y}`)
    .join('');
}

// Preserve Metro's image source: SVG resolves numeric IDs on native and URI
// objects on web, where Image.resolveAssetSource is not available.

export type BoardHit = { kind: 'token' | 'obstacle' | 'crew'; id: string };
export interface BoardCanvasHandle {
  zoomBy: (factor: number) => void;
  fit: () => void;
  focusOn: (cell: BoardCell, smooth?: boolean) => void;
}
export interface BoardRing { radius: number; color: string }
export interface BoardCellHighlight { cell: BoardCell; color: string }

interface Props {
  board: TacticalBoard;
  obstacleLibrary: ObstacleLibrary;
  characters: readonly Character[];
  selectedId: string | null;
  targetingHighlights?: readonly CombatTargetingHighlight[];
  attackerId: string | null;
  defenderId: string | null;
  activeId: string | null;
  movementRangeCells?: BoardCell[];
  pathCells?: BoardCell[] | null;
  movementPoints?: BoardCell[] | null;
  pathColor?: string;
  freeMovementEnabled?: boolean;
  freeMovementActive?: boolean;
  blastPlacementActive?: boolean;
  fogPlayerView?: boolean;
  fogBrushMode?: FogBrushMode | null;
  fogBrushSize?: FogBrushSize;
  onFogBrushStroke?: (cells: readonly BoardCell[], mode: FogBrushMode) => void;
  sightlineCells?: BoardCell[] | null;
  sightlineColor?: string;
  impact?: BoardCell | null;
  blastZoneCells?: BoardCellHighlight[];
  blastTargetIds?: readonly string[];
  shotAnimations?: readonly BoardShotAnimation[];
  meleeAnimations?: readonly BoardMeleeAnimation[];
  rangedMotionAnimations?: readonly BoardRangedMotionAnimation[];
  floatingCombatTexts?: readonly CombatFloatingText[];
  desktopLabels?: boolean;
  shotNow?: number;
  onShotFrame?: (frames: readonly BoardShotRenderFrame[]) => void;
  onVehicleMovementActive?: (active: boolean) => void;
  showFacingIndicator?: boolean;
  facingPreview?: { characterId: string; facing: number } | null;
  rings?: BoardRing[];
  burstCone?: BoardBurstCone | null;
  burstTargetIds?: string[];
  selectedObstacleId?: string | null;
  dragEnabled: boolean;
  dragTokenId?: string | null;
  cameraControlsEnabled: boolean;
  centerRef: React.MutableRefObject<BoardCell>;
  onTap: (cell: BoardCell, hit: BoardHit | null, point?: { x: number; y: number }, position?: BoardCell) => void;
  onDrop: (characterId: string, cell: BoardCell, position?: BoardCell) => void;
  onHover?: (cell: BoardCell | null, hit: BoardHit | null, position?: BoardCell) => void;
  onFreeMoveStart?: (characterId: string) => void;
}

const hexPoints = (cx: number, cy: number, r = HEX_R) =>
  Array.from({ length: 6 }, (_, k) => {
    const a = (60 * k - 30) * Math.PI / 180;
    return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');

function RecoverableSvgImage({
  reloadKey,
  ...imageProps
}: React.ComponentProps<typeof SvgImage> & { reloadKey: number }) {
  const source = imageProps.href ?? imageProps.xlinkHref;
  const [retryState, setRetryState] = useState<{
    source: unknown;
    reloadKey: number;
    attempts: number;
    loaded: boolean;
  }>(() => ({ source, reloadKey, attempts: 0, loaded: false }));
  const isCurrentRequest = retryState.source === source && retryState.reloadKey === reloadKey;
  const attempts = isCurrentRequest ? retryState.attempts : 0;
  const loaded = isCurrentRequest && retryState.loaded;

  useEffect(() => {
    if (source === undefined || source === null || loaded || attempts >= 2) return;
    const timer = setTimeout(() => {
      setRetryState(current => {
        if (current.source === source && current.reloadKey === reloadKey) {
          if (current.loaded || current.attempts !== attempts) return current;
          return { ...current, attempts: current.attempts + 1 };
        }
        return { source, reloadKey, attempts: 1, loaded: false };
      });
    }, attempts === 0 ? 2500 : 5000);
    return () => clearTimeout(timer);
  }, [attempts, loaded, reloadKey, source]);

  return (
    <SvgImage
      key={`${reloadKey}-${attempts}`}
      {...imageProps}
      onLoad={event => {
        setRetryState({ source, reloadKey, attempts, loaded: true });
        imageProps.onLoad?.(event);
      }}
    />
  );
}

function StaticTokenImage({ source, x, y, width, height, preserveAspectRatio, clipPath, reloadKey, testID }: {
  source: string | number;
  x: number;
  y: number;
  width: number;
  height: number;
  preserveAspectRatio: string;
  clipPath?: string;
  reloadKey: number;
  testID?: string;
}) {
  const staticSource = useStaticArtworkUri(source);
  if (staticSource === null) return null;
  return (
    <RecoverableSvgImage
      reloadKey={reloadKey}
      testID={testID}
      href={staticSource}
      x={x}
      y={y}
      width={width}
      height={height}
      preserveAspectRatio={preserveAspectRatio}
      clipPath={clipPath}
    />
  );
}

const BoardCanvas = forwardRef<BoardCanvasHandle, Props>(function BoardCanvas(props, ref) {
  const multiplayer = useOptionalMultiplayer();
  const anyoneSpeaking = !!multiplayer && Object.keys(multiplayer.assignments).some(
    characterId => multiplayer.playerForCharacter(characterId)?.speaking);
  const [voicePhase, setVoicePhase] = useState(0);
  useEffect(() => {
    if (!anyoneSpeaking) return;
    const timer = setInterval(() => setVoicePhase(phase => (phase + 1) % 6), 140);
    return () => clearInterval(timer);
  }, [anyoneSpeaking]);
  const c = useColors();
  const { board } = props;
  const frameNow = props.shotNow ?? Date.now();
  const backgroundClipId = `board-background-${useId().replace(/:/g, '')}`;
  const { width: boardW, height: boardH } = boardPlaneDimensions(board.columns, board.rows, board.grid, CELL);
  const [assetReloadKey, setAssetReloadKey] = useState(0);
  useBuiltInVehicleArtLoading(props.characters.map(character => builtInVehicleArtId(character.vehicle)));
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ x: 0, y: 0, z: 1 });
  const [reduceMotion, setReduceMotion] = useState(false);
  const [drag, setDrag] = useState<{ kind: 'token'; id: string; cell: BoardCell } | null>(null);
  const [fogBrushPreview, setFogBrushPreview] = useState<{
    cells: BoardCell[];
    mode: FogBrushMode | null;
    flash: boolean;
  }>({
    cells: [], mode: null, flash: false,
  });
  const viewRef = useRef(view); viewRef.current = view;
  const propsRef = useRef(props); propsRef.current = props;
  const fogStrokePointsRef = useRef<FogBrushWorldPoint[]>([]);
  const fogStrokePathDataRef = useRef('');
  const fogStrokeSizeRef = useRef<FogBrushSize>(1);
  const fogStrokeContinuousRef = useRef(false);
  const fogStrokePathRef = useRef<{ setNativeProps: (props: Record<string, unknown>) => void } | null>(null);
  const fogFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fogHoverCellsRef = useRef<BoardCell[]>([]);
  const fogHoverPositionRef = useRef<{ x: number; y: number } | null>(null);
  const vehicleMovementActiveRef = useRef(false);
  const syncVehicleMovementActive = (active: boolean) => {
    if (vehicleMovementActiveRef.current === active) return;
    vehicleMovementActiveRef.current = active;
    propsRef.current.onVehicleMovementActive?.(active);
  };
  const sizeRef = useRef(size); sizeRef.current = size;
  const focusTransitionRaf = useRef<number | null>(null);
  const cancelFocusTransition = () => {
    if (focusTransitionRaf.current !== null) cancelAnimationFrame(focusTransitionRaf.current);
    focusTransitionRaf.current = null;
  };
  const g = useRef({
    sx: 0, sy: 0, start: view, moved: false, freeMoveStarted: false,
    hit: null as BoardHit | null, pinch: null as null | { d: number; z: number },
    fogBrushActive: false, fogStrokeMode: null as FogBrushMode | null,
  }).current;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') setAssetReloadKey(current => current + 1);
    });
    return () => subscription.remove();
  }, []);

  const fit = () => {
    cancelFocusTransition();
    const s = sizeRef.current; if (!s.w) return;
    const z = Math.min(s.w / boardW, s.h / boardH);
    setView({ z, x: (s.w - boardW * z) / 2 + CELL / 2 * z, y: (s.h - boardH * z) / 2 + CELL / 2 * z });
  };
  const fitRef = useRef(fit); fitRef.current = fit;
  const focusOn = (cell: BoardCell, smooth = false) => {
    cancelFocusTransition();
    const p = cellPoint(cell, propsRef.current.board.grid, CELL);
    propsRef.current.centerRef.current = cell;
    const s = sizeRef.current;
    if (!s.w || !s.h) return;
    const from = viewRef.current;
    const target = {
      ...from,
      x: s.w / 2 - p.x * from.z,
      y: s.h / 2 - p.y * from.z,
    };
    if (!smooth || reduceMotion) {
      viewRef.current = target;
      setView(target);
      return;
    }
    const startedAt = Date.now();
    const durationMs = 760;
    const animate = () => {
      const progress = Math.min(1, (Date.now() - startedAt) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = {
        ...from,
        x: from.x + (target.x - from.x) * eased,
        y: from.y + (target.y - from.y) * eased,
      };
      viewRef.current = next;
      setView(next);
      if (progress >= 1) {
        focusTransitionRaf.current = null;
        viewRef.current = target;
        setView(target);
      } else {
        focusTransitionRaf.current = requestAnimationFrame(animate);
      }
    };
    focusTransitionRaf.current = requestAnimationFrame(animate);
  };
  useImperativeHandle(ref, () => ({
    fit: () => fitRef.current(),
    focusOn,
    zoomBy: factor => {
      cancelFocusTransition();
      setView(v => {
        const s = sizeRef.current; const z = Math.min(6, Math.max(0.15, v.z * factor));
        const k = z / v.z; return { z, x: s.w / 2 - (s.w / 2 - v.x) * k, y: s.h / 2 - (s.h / 2 - v.y) * k };
      });
    },
  }));
  const fitted = useRef(false);
  useEffect(() => {
    if (!size.w || fitted.current) return;
    fitted.current = true;
    const focus = initialCameraFocus(board.tokens, props.activeId) ?? { q: 5, r: 5 };
    const p = cellPoint(focus, board.grid, CELL);
    // Start at a usable token scale, rather than fitting 80 columns into a phone.
    setView({ z: 0.85, x: size.w / 2 - p.x * 0.85, y: size.h / 2 - p.y * 0.85 });
  }, [size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!size.w) return;
    props.centerRef.current = pointCell((size.w / 2 - view.x) / view.z, (size.h / 2 - view.y) / view.z, board.grid, CELL);
  }, [view, size, board.grid, props.centerRef]);

  const toCell = (px: number, py: number) => {
    const v = viewRef.current;
    return pointCell((px - v.x) / v.z, (py - v.y) / v.z, propsRef.current.board.grid, CELL);
  };
  const toFreePosition = (px: number, py: number) => {
    const v = viewRef.current;
    const b = propsRef.current.board;
    return boardPositionFromWorld(
      (px - v.x) / v.z / CELL * b.metersPerCell,
      (py - v.y) / v.z / CELL * b.metersPerCell,
      b.grid,
      b.metersPerCell,
    );
  };
  const hitAt = (cell: BoardCell, px: number, py: number): BoardHit | null => {
    const b = propsRef.current.board;
    const vis = visibleTokens(b, propsRef.current.characters);
    const v = viewRef.current;
    const wx = (px - v.x) / v.z, wy = (py - v.y) / v.z;
    for (const t of vis) {
      const ch = propsRef.current.characters.find(k => k.id === t.characterId);
      if (!ch?.vehicle) continue;
      const tp = cellPoint(t, b.grid, CELL);
      const ids = vehicleCrewIds(ch).filter(id => {
        const member = propsRef.current.characters.find(character => character.id === id);
        return !!member && !member.inStorage;
      });
      const width = Math.max(16, t.width * CELL - 6);
      const height = Math.max(16, t.length * (b.grid === 'hex' ? CELL * Math.sqrt(3) / 2 : CELL) - 6);
      const tokenRadius = Math.max(width, height) / 2;
      const badgeY = tp.y + tokenRadius + VEHICLE_CREW_BADGE_CENTER_BELOW_HEALTH;
      for (let i = 0; i < ids.length; i++) {
        const badgeX = tp.x + vehicleCrewBadgeOffset(i, ids.length, VEHICLE_CREW_BADGE_STEP);
        if (Math.hypot(wx - badgeX, wy - badgeY) <= VEHICLE_CREW_BADGE_SIZE / 2 + 2) {
          return { kind: 'crew', id: ids[i] };
        }
      }
    }
    const inVisibleArt = (t: BoardToken) => {
      const tokenPoint = cellPoint(t, b.grid, CELL);
      const dx = wx - tokenPoint.x, dy = wy - tokenPoint.y;
      const character = propsRef.current.characters.find(item => item.id === t.characterId);
      if (character?.vehicle) {
        const angle = t.facing * Math.PI / 180;
        const localX = dx * Math.cos(angle) + dy * Math.sin(angle);
        const localY = -dx * Math.sin(angle) + dy * Math.cos(angle);
        return Math.abs(localX) <= Math.max(16, t.width * CELL - 6) / 2
          && Math.abs(localY) <= Math.max(16, t.length * CELL - 6) / 2;
      }
      const radius = CELL * 0.44 * Math.max(t.width, t.length);
      return Math.hypot(dx, dy) <= radius;
    };
    const overlapping = vis.filter(inVisibleArt);
    const selected = overlapping.find(item => item.characterId === propsRef.current.selectedId);
    const t = selected ?? overlapping.at(-1);
    if (t) return { kind: 'token', id: t.characterId };
    const o = [...b.obstacles].reverse().find(ob => {
      if (ob.displayMode === 'vertical') {
        const wall = obstacleWallEdgeSegment(ob, b.grid, CELL);
        const relativeX = wx - wall.center.x, relativeY = wy - wall.center.y;
        const along = Math.max(-wall.length / 2, Math.min(wall.length / 2,
          relativeX * wall.tangent.x + relativeY * wall.tangent.y));
        const distance = Math.hypot(
          relativeX - wall.tangent.x * along,
          relativeY - wall.tangent.y * along,
        );
        return distance <= Math.max(7, (ob.thickness ?? 0.15) / b.metersPerCell * CELL / 2 + 5);
      }
      const point = cellPoint(ob, b.grid, CELL);
      const dx = wx - point.x, dy = wy - point.y;
      const angle = ob.facing * Math.PI / 180;
      const localX = dx * Math.cos(angle) + dy * Math.sin(angle);
      const localY = -dx * Math.sin(angle) + dy * Math.cos(angle);
        const bounds = obstacleArtworkBounds(ob, CELL);
        const artworkHit = localX >= bounds.x && localX <= bounds.x + bounds.width
          && localY >= bounds.y && localY <= bounds.y + bounds.height;
      return artworkHit || obstacleOccupiedCells(ob, b.grid).some(f => f.q === cell.q && f.r === cell.r);
    });
    return o ? { kind: 'obstacle', id: o.id } : null;
  };
  const fogBrushCellsAt = (px: number, py: number) => {
    const current = propsRef.current;
    const free = current.board.movementMode === 'free';
    const center = free ? toFreePosition(px, py) : toCell(px, py);
    return fogBrushFootprint(current.board, center, current.fogBrushSize ?? 1, free);
  };
  const setFogBrushPreviewCells = (cells: BoardCell[], mode: FogBrushMode | null, flash = false) => {
    setFogBrushPreview(previous => {
      if (previous.mode === mode && previous.flash === flash && previous.cells.length === cells.length
        && previous.cells.every((cell, index) => fogCellKey(cell) === fogCellKey(cells[index]))) return previous;
      return { cells, mode, flash };
    });
  };
  const refreshFogBrushPreview = (
    mode: FogBrushMode | null = (g.fogBrushActive ? g.fogStrokeMode : propsRef.current.fogBrushMode) ?? null,
  ) => {
    if (g.fogBrushActive) return;
    setFogBrushPreviewCells(fogHoverCellsRef.current, mode, false);
  };
  const screenPointToFogWorld = (px: number, py: number): FogBrushWorldPoint => {
    const camera = viewRef.current;
    return { x: (px - camera.x) / camera.z, y: (py - camera.y) / camera.z };
  };
  const appendFogStrokePoint = (px: number, py: number) => {
    const mode = g.fogStrokeMode;
    if (!g.fogBrushActive || !mode) return;
    const point = screenPointToFogWorld(px, py);
    const points = fogStrokePointsRef.current;
    const last = points[points.length - 1];
    fogHoverPositionRef.current = { x: px, y: py };
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < CELL * 0.015) return;
    points.push(point);
    fogStrokePathDataRef.current += `${last ? 'L' : 'M'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
    fogStrokePathRef.current?.setNativeProps({
      d: fogStrokePathDataRef.current,
      stroke: mode === 'hide' ? c.destructive : c.primary,
      strokeWidth: fogStrokeSizeRef.current * CELL * 0.92,
      strokeOpacity: 0.82,
    });
  };
  const updateFogBrushHover = (px: number, py: number) => {
    const current = propsRef.current;
    if (g.fogBrushActive) return;
    fogHoverPositionRef.current = { x: px, y: py };
    if (!current.fogBrushMode || current.board.fogOfWarEnabled !== true) {
      fogHoverCellsRef.current = [];
      refreshFogBrushPreview(null);
      return;
    }
    fogHoverCellsRef.current = fogBrushCellsAt(px, py);
    refreshFogBrushPreview(current.fogBrushMode);
  };
  const beginFogBrushStroke = (px: number, py: number) => {
    const current = propsRef.current;
    if (g.fogBrushActive) return true;
    if (!current.fogBrushMode || current.board.fogOfWarEnabled !== true) return false;
    if (fogFlashTimerRef.current !== null) clearTimeout(fogFlashTimerRef.current);
    fogFlashTimerRef.current = null;
    fogStrokePointsRef.current = [];
    fogStrokePathDataRef.current = '';
    fogStrokeSizeRef.current = current.fogBrushSize ?? 1;
    fogStrokeContinuousRef.current = current.board.movementMode === 'free';
    fogHoverCellsRef.current = [];
    g.fogBrushActive = true;
    g.fogStrokeMode = current.fogBrushMode;
    g.moved = true;
    setFogBrushPreviewCells([], null, false);
    appendFogStrokePoint(px, py);
    return true;
  };
  const finishFogBrushStroke = (px?: number, py?: number, showFlash = true) => {
    if (!g.fogBrushActive) return;
    if (px !== undefined && py !== undefined) appendFogStrokePoint(px, py);
    const mode = g.fogStrokeMode;
    const current = propsRef.current;
    const cells = mode
      ? rasterizeFogBrushPolyline(
        current.board,
        fogStrokePointsRef.current,
        fogStrokeSizeRef.current,
        CELL,
        fogStrokeContinuousRef.current,
      )
      : [];
    g.fogBrushActive = false;
    g.fogStrokeMode = null;
    fogStrokePointsRef.current = [];
    fogStrokePathDataRef.current = '';
    fogStrokePathRef.current?.setNativeProps({ d: '', strokeOpacity: 0 });
    if (fogFlashTimerRef.current !== null) clearTimeout(fogFlashTimerRef.current);
    fogFlashTimerRef.current = null;
    if (mode && cells.length) {
      if (showFlash) setFogBrushPreviewCells(cells, mode, true);
      current.onFogBrushStroke?.(cells, mode);
      if (showFlash) {
        fogFlashTimerRef.current = setTimeout(() => {
          fogFlashTimerRef.current = null;
          setFogBrushPreviewCells([], null, false);
        }, 220);
      }
    } else if (showFlash) {
      setFogBrushPreviewCells([], null, false);
    }
  };

  useEffect(() => {
    if (props.fogBrushMode && board.fogOfWarEnabled === true) return;
    if (!g.fogBrushActive) {
      fogHoverCellsRef.current = [];
      refreshFogBrushPreview(null);
    }
  }, [props.fogBrushMode, board.fogOfWarEnabled]);
  useEffect(() => () => {
    if (fogFlashTimerRef.current !== null) clearTimeout(fogFlashTimerRef.current);
    if (g.fogBrushActive) finishFogBrushStroke(undefined, undefined, false);
  }, []);

  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: e => {
      cancelFocusTransition();
      g.sx = e.nativeEvent.locationX; g.sy = e.nativeEvent.locationY; g.start = viewRef.current; g.moved = false; g.freeMoveStarted = false; g.pinch = null;
      g.fogBrushActive = g.fogBrushActive || beginFogBrushStroke(g.sx, g.sy);
      if (g.fogBrushActive) g.moved = true;
      g.hit = g.fogBrushActive ? null : hitAt(toCell(g.sx, g.sy), g.sx, g.sy);
    },
    onPanResponderMove: (e, gs) => {
      if (g.fogBrushActive) {
        g.moved = true;
        appendFogStrokePoint(g.sx + gs.dx, g.sy + gs.dy);
        return;
      }
      if (propsRef.current.blastPlacementActive) {
        if (Math.hypot(gs.dx, gs.dy) > 6) g.moved = true;
        if (g.moved) {
          const cell = toCell(g.sx + gs.dx, g.sy + gs.dy);
          propsRef.current.onHover?.(cell, hitAt(cell, g.sx + gs.dx, g.sy + gs.dy), cell);
        }
        return;
      }
      const touches = e.nativeEvent.touches;
      if (touches && touches.length >= 2) {
        if (!propsRef.current.cameraControlsEnabled) { g.moved = true; return; }
        const d = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
        if (!g.pinch) g.pinch = { d, z: viewRef.current.z };
        g.moved = true;
        const z = Math.min(6, Math.max(0.15, g.pinch.z * d / Math.max(1, g.pinch.d)));
        setView(v => { const s = sizeRef.current; const k = z / v.z; return { z, x: s.w / 2 - (s.w / 2 - v.x) * k, y: s.h / 2 - (s.h / 2 - v.y) * k }; });
        return;
      }
       if (Math.hypot(gs.dx, gs.dy) > 10) g.moved = true;
      if (!g.moved || g.pinch) return;
      if (g.hit?.kind === 'token' && propsRef.current.dragEnabled
        && (propsRef.current.dragTokenId == null || propsRef.current.dragTokenId === g.hit.id)) {
        if (propsRef.current.freeMovementEnabled && !g.freeMoveStarted) {
          g.freeMoveStarted = true;
          propsRef.current.onFreeMoveStart?.(g.hit.id);
        }
        const position = propsRef.current.freeMovementEnabled
          ? toFreePosition(g.sx + gs.dx, g.sy + gs.dy)
          : toCell(g.sx + gs.dx, g.sy + gs.dy);
        setDrag({ kind: 'token', id: g.hit.id, cell: position });
        if (propsRef.current.freeMovementEnabled) {
          const hoverCell = toCell(g.sx + gs.dx, g.sy + gs.dy);
          propsRef.current.onHover?.(hoverCell, hitAt(hoverCell, g.sx + gs.dx, g.sy + gs.dy), position);
        }
      } else if (propsRef.current.cameraControlsEnabled) {
        setView({ ...g.start, x: g.start.x + gs.dx, y: g.start.y + gs.dy });
      }
    },
    onPanResponderRelease: (_e, gs) => {
      const p = propsRef.current;
      if (g.fogBrushActive) {
        finishFogBrushStroke(g.sx + gs.dx, g.sy + gs.dy);
        g.moved = false; g.freeMoveStarted = false; g.pinch = null;
        setDrag(null);
        return;
      }
      if (!g.moved) {
        const view = viewRef.current;
        if (p.freeMovementActive) {
          const position = toFreePosition(g.sx, g.sy);
          p.onTap(position, g.hit, {
            x: (g.sx - view.x) / view.z / CELL,
            y: (g.sy - view.y) / view.z / CELL,
          }, position);
        } else {
          p.onTap(toCell(g.sx, g.sy), g.hit, {
            x: (g.sx - view.x) / view.z / CELL,
            y: (g.sy - view.y) / view.z / CELL,
          });
        }
      }
      else if (g.hit?.kind === 'token' && p.dragEnabled
        && (p.dragTokenId == null || p.dragTokenId === g.hit.id) && !g.pinch) {
        if (p.freeMovementEnabled) {
          const position = toFreePosition(g.sx + gs.dx, g.sy + gs.dy);
          p.onDrop(g.hit.id, position, position);
        } else {
          p.onDrop(g.hit.id, toCell(g.sx + gs.dx, g.sy + gs.dy));
        }
      }
      g.moved = false; g.freeMoveStarted = false; g.pinch = null; g.fogBrushActive = false; g.fogStrokeMode = null; setDrag(null);
    },
    onPanResponderTerminate: () => {
      finishFogBrushStroke();
      g.moved = false; g.freeMoveStarted = false; g.pinch = null; g.fogBrushActive = false; g.fogStrokeMode = null; setDrag(null);
    },
  })).current;

  // Smooth token moves: eased interpolation of a display offset; skipped under reduced motion.
  const [, tick] = useState(0);
  const anim = useRef(new Map<string, MovementAnimation>()).current;
  const lastPos = useRef(new Map<string, { x: number; y: number }>()).current;
  const lastSpeed = useRef(new Map<string, number>()).current;
  const lastPath = useRef(new Map<string, BoardPath | undefined>()).current;
  const raf = useRef<number | null>(null);
  const shotRaf = useRef<number | null>(null);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.().then(setReduceMotion).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduceMotion);
    return () => {
      sub?.remove?.();
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      if (shotRaf.current !== null) cancelAnimationFrame(shotRaf.current);
      if (focusTransitionRaf.current !== null) cancelAnimationFrame(focusTransitionRaf.current);
    };
  }, []);
  useEffect(() => {
    const now = Date.now();
    const ids = new Set<string>();
    if (reduceMotion) anim.clear();
    for (const t of board.tokens) {
      ids.add(t.characterId);
      const p = cellPoint(t, board.grid, CELL);
      const prev = lastPos.get(t.characterId);
      if (prev && !reduceMotion && Math.hypot(prev.x - p.x, prev.y - p.y) > 0.5) {
        const cur = anim.get(t.characterId);
        const from = cur ? sampleMovementAnimation(cur, now).point : prev;
        const previousPath = lastPath.get(t.characterId);
        const routeResolved = previousPath?.check === 'success'
          || (previousPath?.check === 'failure' && previousPath.crashResolved);
        const route = !cur && routeResolved
          ? previousPath.cells.map(cell => cellPoint(cell, board.grid, CELL))
          : [];
        const vehicle = propsRef.current.characters.some(character =>
          character.id === t.characterId && !!character.vehicle);
        const movement = createMovementAnimation(
          from,
          p,
          route,
          now,
          10,
          vehicle ? {
            startSpeedKph: lastSpeed.get(t.characterId) ?? 0,
            targetSpeedKph: previousPath?.speedKph ?? t.speedKph ?? 0,
          } : undefined,
        );
        if (movement) anim.set(t.characterId, movement);
      }
      lastPos.set(t.characterId, p);
      lastSpeed.set(t.characterId, t.speedKph ?? 0);
      lastPath.set(t.characterId, t.path);
    }
    for (const id of [...lastPos.keys()]) if (!ids.has(id)) {
      lastPos.delete(id);
      lastSpeed.delete(id);
      lastPath.delete(id);
      anim.delete(id);
    }
    const syncMovingVehicle = () => {
      const characters = propsRef.current.characters;
      syncVehicleMovementActive([...anim.keys()].some(id =>
        characters.some(character => character.id === id && !!character.vehicle)));
    };
    syncMovingVehicle();
    const step = () => {
      raf.current = null;
      const n = Date.now();
      for (const [id, a] of [...anim]) if (sampleMovementAnimation(a, n).complete) anim.delete(id);
      syncMovingVehicle();
      tick(v => v + 1);
      if (anim.size) raf.current = requestAnimationFrame(step);
    };
    if (anim.size && raf.current === null) raf.current = requestAnimationFrame(step);
  }, [board.tokens, board.grid, reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => syncVehicleMovementActive(false), []);
  useEffect(() => {
    if (!props.shotAnimations?.length
      && !props.meleeAnimations?.length
      && !props.rangedMotionAnimations?.length
      && !props.floatingCombatTexts?.length
    ) return;
    let active = true;
    const frame = () => {
      if (!active) return;
      const now = Date.now();
      const hasVisibleShot = !reduceMotion && props.shotAnimations?.some(shot => {
        const sample = sampleShotAnimation(shot, now);
        return sample.visible || sample.flashOpacity > 0;
      });
      const hasActiveMelee = !reduceMotion && props.meleeAnimations?.some(animation => sampleMeleeAnimation(animation, now).active);
      const hasActiveRangedMotion = !reduceMotion && props.rangedMotionAnimations?.some(animation =>
        now < animation.startedAt + rangedMotionAnimationDurationMs([animation]));
      const hasFloatingText = props.floatingCombatTexts?.some(item => sampleCombatFloatingText(item, now).visible);
      if (!hasVisibleShot && !hasActiveMelee && !hasActiveRangedMotion && !hasFloatingText) {
        tick(value => value + 1);
        shotRaf.current = null;
        return;
      }
      tick(value => value + 1);
      shotRaf.current = requestAnimationFrame(frame);
    };
    shotRaf.current = requestAnimationFrame(frame);
    return () => {
      active = false;
      if (shotRaf.current !== null) cancelAnimationFrame(shotRaf.current);
      shotRaf.current = null;
    };
  }, [props.floatingCombatTexts, props.meleeAnimations, props.rangedMotionAnimations, props.shotAnimations, reduceMotion]);
  useEffect(() => {
    if (!props.onShotFrame) return;
    const frames = (props.shotAnimations ?? []).map(shot => {
      const sample = sampleShotAnimation(shot, frameNow);
      const start = cellPoint(shot.from, board.grid, CELL);
      const target = cellPoint(shot.to, board.grid, CELL);
      const distance = Math.hypot(target.x - start.x, target.y - start.y) || 1;
      const ux = (target.x - start.x) / distance;
      const uy = (target.y - start.y) / distance;
      const end = shot.hit
        ? target
        : {
            x: target.x + ux * SHOT_MISS_OVERSHOOT_CELLS * CELL,
            y: target.y + uy * SHOT_MISS_OVERSHOOT_CELLS * CELL,
          };
      return {
        id: shot.id,
        kind: shot.kind,
        hit: shot.hit,
        projectileVisible: sample.projectileVisible,
        beamVisible: sample.beamVisible,
        progress: sample.progress,
        opacity: sample.opacity,
        flashOpacity: sample.flashOpacity,
        position: {
          x: start.x + (end.x - start.x) * sample.progress,
          y: start.y + (end.y - start.y) * sample.progress,
          z: 0,
        },
        target: { x: target.x, y: target.y, z: 0 },
        end: { x: end.x, y: end.y, z: 0 },
      } satisfies BoardShotRenderFrame;
    });
    props.onShotFrame(frames);
  }, [board.grid, frameNow, props.onShotFrame, props.shotAnimations]);
  const offsetFor = (id: string, p: { x: number; y: number }) => {
    const a = anim.get(id);
    if (!a) return { x: 0, y: 0 };
    const { point } = sampleMovementAnimation(a);
    return { x: point.x - p.x, y: point.y - p.y };
  };

  const gridPath = useMemo(() => {
    const parts: string[] = [];
    if (board.grid === 'square') {
      for (let q = 0; q <= board.columns; q++) parts.push(`M${(q - 0.5) * CELL} ${-CELL / 2}V${(board.rows - 0.5) * CELL}`);
      for (let r = 0; r <= board.rows; r++) parts.push(`M${-CELL / 2} ${(r - 0.5) * CELL}H${(board.columns - 0.5) * CELL}`);
      return parts.join('');
    }
    for (let r = 0; r < board.rows; r++) for (let i = 0; i < board.columns; i++) {
      const q = i - Math.floor(r / 2); const p = cellPoint({ q, r }, 'hex', CELL);
      parts.push(`M${hexPoints(p.x, p.y).replace(/ /g, 'L')}Z`);
    }
    return parts.join('');
  }, [board.grid, board.columns, board.rows]);
  const boardBoundaryPath = useMemo(
    () => buildBoardBoundaryPath(board),
    [board.grid, board.columns, board.rows],
  );

  const shape = (
    cell: BoardCell, fill: string, stroke: string, key: string, opacity = 0.35, strokeWidth = 1,
  ) => {
    const p = cellPoint(cell, board.grid, CELL);
    return board.grid === 'hex'
      ? <Polygon key={key} points={hexPoints(p.x, p.y)} fill={fill} fillOpacity={opacity} stroke={stroke} strokeWidth={strokeWidth} />
      : <Rect key={key} x={p.x - CELL / 2} y={p.y - CELL / 2} width={CELL} height={CELL} fill={fill} fillOpacity={opacity} stroke={stroke} strokeWidth={strokeWidth} />;
  };
  const fogState = useMemo(() => computeBoardFogState(board, props.characters), [board, props.characters]);
  const fogOverlayCells = useMemo(() => board.fogOfWarEnabled === true
    ? allTacticalBoardCells(board)
      .map(cell => ({ cell, state: fogCellState(fogState, cell) }))
      .filter(item => item.state !== 'visible')
    : [], [board, fogState]);

  const charOf = (id: string) => props.characters.find(ch => ch.id === id);
  const bg = board.backgroundDataUri ?? tacticalTerrainAsset(board.terrainPresetId);
  const bgS = board.backgroundScale;
  const backgroundTextureBounds = boardPlaneDimensions(
    board.backgroundTextureColumns ?? board.columns,
    board.backgroundTextureRows ?? board.rows,
    board.grid,
    CELL,
  );
  const backgroundTileWidth = backgroundTextureBounds.width * bgS;
  const backgroundTileHeight = backgroundTextureBounds.height * bgS;

  const renderToken = (t: BoardToken) => {
    const ch = charOf(t.characterId);
    const veh = !!ch?.vehicle;
    const capsized = veh && ch?.vehicle?.capsized === true;
    const deadCharacter = !!ch && !veh && ch.currentHp <= 0;
    const statusBadges = ch && !veh ? combatStatusBadgesFor(ch) : [];
    const targetingBand = props.targetingHighlights?.find(highlight => highlight.characterId === t.characterId)?.band;
    const blastTargeted = props.blastTargetIds?.includes(t.characterId) ?? false;
    const targetingColor = targetingBand === 'inRange'
      ? c.targetInRange
      : targetingBand === 'longRange'
        ? c.targetLongRange
        : targetingBand === 'unavailable'
          ? c.targetUnavailable
          : null;
    const targetingOpacity = targetingBand === 'unavailable' ? 0.15 : 0.3;
    const facing = props.facingPreview?.characterId === t.characterId
      ? props.facingPreview.facing
      : t.facing;
    const vehicleArtworkFacing = facing + (t.artworkRotationY ?? 0);
    const p = cellPoint(t, board.grid, CELL);
    const fp = footprint(t, board.grid);
    const sel = props.selectedId === t.characterId;
    const role = props.attackerId === t.characterId ? c.destructive : props.defenderId === t.characterId ? c.text : null;
    const burst = props.burstTargetIds?.includes(t.characterId);
    const r = CELL * 0.44 * Math.max(t.width, t.length);
    const deviceArtwork = ch?.combatDevice
      ? board.trapArtworkOverrides?.[ch.combatDevice.weaponId]
      : undefined;
    const deviceIconUri = ch?.combatDevice && !deviceArtwork?.imageDataUri
      ? trapIconSvgDataUri(deviceArtwork?.iconId ?? defaultTrapIconId(ch.combatDevice.weaponId), c.primary, c.card)
      : undefined;
    const customArtwork = t.imageDataUri || ch?.portrait || deviceArtwork?.imageDataUri;
    const uri = veh
      ? vehicleArtworkSource(
        t,
        ch?.vehicle,
        ch?.portrait,
        builtInVehicleTopUri(builtInVehicleArtId(ch?.vehicle)),
      )
      : ch?.combatDevice
        ? t.imageDataUri ?? deviceArtwork?.imageDataUri ?? deviceIconUri
        : (t.boardArtworkSource === 'characterPortrait'
        ? (ch?.portrait ?? t.imageDataUri ?? (ch ? defaultRaceTokenPortrait(ch.race, getCharacterRaceTagIds(ch)) : undefined))
        : (customArtwork || (ch ? defaultRaceTokenPortrait(ch.race, getCharacterRaceTagIds(ch)) : undefined)));
    const fallbackCharacterArtwork = !veh && !!ch && !ch.combatDevice && !customArtwork;
    const fullBoardArtworkInIcon = !veh
      && !!t.imageDataUri
      && (t.boardArtworkSource !== 'characterPortrait' || !ch?.portrait)
      || !!ch?.combatDevice && !!deviceArtwork?.imageDataUri;
    const sc = t.iconZoom ?? t.imageScale ?? (ch?.combatDevice ? deviceArtwork?.scale : undefined) ?? 1;
    const iconW = Math.max(16, t.width * CELL - 6);
    const iconH = Math.max(16, t.length * (board.grid === 'hex' ? CELL * Math.sqrt(3) / 2 : CELL) - 6);
    const tokenR = veh ? Math.max(iconW, iconH) / 2 : r;
    const facingExtent = veh ? iconH / 2 : r;
    const vehiclePaths = veh ? vehicleTopDownSilhouette(ch?.vehicle?.category) : null;
    const hpPct = ch ? Math.max(0, Math.min(1, ch.currentHp / Math.max(1, ch.maxHp))) : 1;
    const apCount = ch && !veh ? Math.max(0, Math.min(20, Math.floor(ch.currentAP))) : 0;
    const act = props.activeId === t.characterId;
    const hue = c.secondary;
    const off = offsetFor(t.characterId, p);
    let motionX = 0;
    let motionY = 0;
    if (!reduceMotion) {
      for (const shot of props.rangedMotionAnimations ?? []) {
        if (shot.attackerId === t.characterId) {
          const attackerToken = board.tokens.find(token => token.characterId === shot.attackerId);
          const defenderToken = board.tokens.find(token => token.characterId === shot.defenderId);
          if (attackerToken && defenderToken) {
            const start = cellPoint(attackerToken, board.grid, CELL);
            const target = cellPoint(defenderToken, board.grid, CELL);
            const distance = Math.hypot(target.x - start.x, target.y - start.y) || 1;
            const recoil = sampleShotRecoil(shot, frameNow) * CELL;
            motionX -= ((target.x - start.x) / distance) * recoil;
            motionY -= ((target.y - start.y) / distance) * recoil;
          }
        }
        if (shot.defenderId === t.characterId) {
          const shake = sampleShotImpactShake(shot, frameNow) * CELL;
          const facingRadians = facing * Math.PI / 180;
          motionX += Math.cos(facingRadians) * shake;
          motionY += Math.sin(facingRadians) * shake;
        }
      }
      for (const animation of props.meleeAnimations ?? []) {
        const sample = sampleMeleeAnimation(animation, frameNow);
        if (!sample.active) continue;
        const attackerToken = board.tokens.find(token => token.characterId === animation.attackerId);
        const defenderToken = board.tokens.find(token => token.characterId === animation.defenderId);
        if (!attackerToken || !defenderToken) continue;
        const attackerPoint = cellPoint(attackerToken, board.grid, CELL);
        const defenderPoint = cellPoint(defenderToken, board.grid, CELL);
        const distance = Math.hypot(defenderPoint.x - attackerPoint.x, defenderPoint.y - attackerPoint.y) || 1;
        if (animation.attackerId === t.characterId) {
          const lunge = sample.lungeCells * CELL;
          motionX += ((defenderPoint.x - attackerPoint.x) / distance) * lunge;
          motionY += ((defenderPoint.y - attackerPoint.y) / distance) * lunge;
        }
        if (animation.defenderId === t.characterId) {
          const shake = sample.defenderShakeCells * CELL;
          const facingRadians = facing * Math.PI / 180;
          motionX += Math.cos(facingRadians) * shake;
          motionY += Math.sin(facingRadians) * shake;
        }
      }
    }
    const hitFlashOpacity = (props.shotAnimations ?? []).reduce((max, shot) => shot.defenderId === t.characterId
      ? Math.max(max, sampleShotAnimation(shot, frameNow).flashOpacity) : max, 0);
    const crew = ch?.vehicle
      ? vehicleCrewIds(ch).map(id => charOf(id)).filter((member): member is Character => !!member && !member.inStorage)
      : [];
    const tokenLabel = (ch?.name ?? '?').slice(0, 14);
    const tokenLabelY = p.y + tokenR + (crew.length > 0 ? 28 : apCount > 0 ? 19 : 14);
    const desktopLabelFontSize = 12 / view.z;
    const desktopLabelWidth = Math.min(150, Math.max(34, tokenLabel.length * 7 + 18)) / view.z;
    return (
      <G key={t.characterId} testID={`tactical-board-token-${t.characterId}`}
        opacity={drag?.kind === 'token' && drag.id === t.characterId ? 0.45 : 1}
        transform={`translate(${off.x + motionX} ${off.y + motionY})`}>
        {fp.map((f, i) => shape(f, sel ? c.primary : hue, role ?? (act ? c.primary : c.mutedForeground), `${t.characterId}-${i}`, veh ? 0.18 : 0.12))}
        {blastTargeted ? <Circle cx={p.x} cy={p.y} r={tokenR + 5} fill="none" stroke={c.destructive} strokeWidth={3} strokeDasharray="6 4" /> : null}
        {props.showFacingIndicator && !veh ? (
          <G transform={`translate(${p.x} ${p.y}) rotate(${facing})`}>
            <Path
              d={`M 0 ${-facingExtent - 16} L -7 ${-facingExtent + 2} L 7 ${-facingExtent + 2} Z`}
              fill={c.primary}
              stroke={c.background}
              strokeWidth={1.75}
              strokeLinejoin="round"
            />
          </G>
        ) : null}
        {veh && uri ? (
          <G transform={`translate(${p.x} ${p.y}) rotate(${vehicleArtworkFacing + (capsized ? 180 : 0)})`}>
            <RecoverableSvgImage reloadKey={assetReloadKey} href={uri} x={-t.width * CELL / 2} y={-t.length * CELL / 2}
              testID={`tactical-board-token-art-${t.characterId}`}
              width={t.width * CELL} height={t.length * CELL} preserveAspectRatio="xMidYMid meet" />
          </G>
        ) : veh ? (
          <G transform={`translate(${p.x} ${p.y}) rotate(${facing + (capsized ? 180 : 0)})`}>
            {uri ? (
              <RecoverableSvgImage reloadKey={assetReloadKey} href={uri} x={-iconW / 2} y={-iconH / 2} width={iconW} height={iconH} preserveAspectRatio="xMidYMid meet" />
            ) : vehiclePaths ? (
              <G transform={`translate(${-iconW / 2} ${-iconH / 2}) scale(${iconW / 100} ${iconH / 80})`}>
                <Path d={vehiclePaths.body} fill={c.primary} stroke={c.background} strokeWidth={2.5} strokeLinejoin="round" />
                {vehiclePaths.detail.map((path, index) => (
                  <Path key={index} d={path} fill="none" stroke={c.background} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
                ))}
              </G>
            ) : null}
          </G>
        ) : (
          <G>
            <Defs><ClipPath id={`clip-${t.characterId}`}><Circle cx={p.x} cy={p.y} r={r} /></ClipPath></Defs>
            <Circle cx={p.x} cy={p.y} r={r} fill={c.card} />
            {uri ? (
              <StaticTokenImage source={uri} clipPath={`url(#clip-${t.characterId})`}
                reloadKey={assetReloadKey}
                preserveAspectRatio={fullBoardArtworkInIcon || fallbackCharacterArtwork ? 'xMidYMid meet' : 'xMidYMid slice'}
                x={p.x - r * sc + (t.imageOffsetX ?? 0) * r} y={p.y - r * sc + (t.imageOffsetY ?? 0) * r} width={2 * r * sc} height={2 * r * sc} />
            ) : (
              <G transform={`translate(${p.x - r * 0.75} ${p.y - r * 0.75}) scale(${(r * 1.5) / 24})`}>
                <Path d={raceIconPath(ch?.race)} fill="none" stroke={c.text} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
              </G>
            )}
            {deadCharacter ? <Circle cx={p.x} cy={p.y} r={r} fill={c.destructive} fillOpacity={0.3} /> : null}
            {targetingColor ? <Circle cx={p.x} cy={p.y} r={r} fill={targetingColor} fillOpacity={targetingOpacity} /> : null}
            <Circle cx={p.x} cy={p.y} r={r} fill="none" stroke={sel ? c.primary : c.background} strokeWidth={2} />
          </G>
        )}
        {capsized ? (
          <G pointerEvents="none">
            <Rect
              x={p.x - 27}
              y={p.y - tokenR - 6}
              width={54}
              height={12}
              rx={3}
              fill={c.destructive}
              stroke={c.background}
              strokeWidth={1}
            />
            <SvgText
              x={p.x}
              y={p.y - tokenR + 2}
              textAnchor="middle"
              fontSize={7}
              fontWeight="900"
              fill={c.background}
            >
              CAPSIZED
            </SvgText>
          </G>
        ) : null}
        {veh && targetingColor ? (
          <G transform={`translate(${p.x} ${p.y}) rotate(${vehicleArtworkFacing})`}>
            <Rect
              x={-t.width * CELL / 2}
              y={-t.length * CELL / 2}
              width={t.width * CELL}
              height={t.length * CELL}
              fill={targetingColor}
              fillOpacity={targetingOpacity}
              stroke={targetingColor}
              strokeOpacity={0.85}
              strokeWidth={1.5}
            />
          </G>
        ) : null}
        {hitFlashOpacity > 0 ? (
          veh
            ? <Rect testID={`tactical-hit-flash-${t.characterId}`}
              x={p.x - tokenR} y={p.y - tokenR} width={tokenR * 2} height={tokenR * 2} rx={3}
              fill="#ff3038" fillOpacity={hitFlashOpacity * 0.42} stroke="#ff3038" strokeOpacity={hitFlashOpacity} strokeWidth={2} />
            : <Circle testID={`tactical-hit-flash-${t.characterId}`}
              cx={p.x} cy={p.y} r={r} fill="#ff3038" fillOpacity={hitFlashOpacity * 0.42}
              stroke="#ff3038" strokeOpacity={hitFlashOpacity} strokeWidth={2} />
        ) : null}
        {role || burst ? <Circle cx={p.x} cy={p.y} r={tokenR + 4} fill="none" stroke={role ?? c.primary} strokeWidth={2} strokeDasharray={burst ? '3 3' : undefined} /> : null}
        {(multiplayer?.playerForCharacter(t.characterId)?.speaking && !veh ? [...statusBadges, SPEAKING_STATUS_BADGE] : statusBadges).map((badge, index) => {
          const size = 12;
          const stackStartOffset = combatStatusBadgeStackStartOffset(statusBadges.length, size);
          const palette = {
            border: c.border,
            destructive: c.destructive,
            warning: c.warning,
            warningForeground: c.warningForeground,
          };
          return (
            <RecoverableSvgImage
              reloadKey={assetReloadKey}
              key={`${t.characterId}-status-${badge.kind}`}
              href={combatStatusBadgeDataUri(badge, palette)}
              x={p.x - tokenR - size - 2}
              y={p.y + stackStartOffset + combatStatusBadgeStackOffset(index, size)}
              width={size}
              height={size}
              preserveAspectRatio="xMidYMid meet"
            />
          );
        })}
        <Rect testID={`tactical-board-token-health-${t.characterId}`}
          x={p.x - tokenR} y={p.y + tokenR + 2} width={2 * tokenR} height={3.5} fill="#b84237" rx={1.5} />
        {hpPct > 0 ? <Rect x={p.x - tokenR} y={p.y + tokenR + 2} width={2 * tokenR * hpPct} height={3.5} fill="#54a960" rx={1.5} /> : null}
        {apCount > 0 ? Array.from({ length: apCount }, (_, index) => {
          const spacing = Math.min(3.2, (2 * tokenR) / apCount);
          const radius = Math.min(1.25, Math.max(0.55, spacing * 0.38));
          return (
            <Circle
              key={`${t.characterId}-ap-${index}`}
              cx={p.x + (index - (apCount - 1) / 2) * spacing}
              cy={p.y + tokenR + 9}
              r={radius}
              fill="#54a960"
              stroke={c.background}
              strokeWidth={0.35}
            />
          );
        }) : null}
        {crew.map((member, index) => {
          const size = VEHICLE_CREW_BADGE_SIZE;
          const cx = p.x + vehicleCrewBadgeOffset(index, crew.length, VEHICLE_CREW_BADGE_STEP);
          const cy = p.y + tokenR + VEHICLE_CREW_BADGE_CENTER_BELOW_HEALTH;
          const clipId = `vehicle-crew-${t.characterId}-${index}`.replace(/[^a-zA-Z0-9_-]/g, '-');
          const portrait = member.portrait ?? defaultRacePortrait(member.race, getCharacterRaceTagIds(member));
          const selectedCrew = props.selectedId === member.id;
          const crewTargetBand = props.targetingHighlights?.find(highlight => highlight.characterId === member.id)?.band;
          const crewTargetColor = crewTargetBand === 'inRange'
            ? c.targetInRange
            : crewTargetBand === 'longRange'
              ? c.targetLongRange
              : crewTargetBand === 'unavailable'
                ? c.targetUnavailable
                : null;
          const crewTargetOpacity = crewTargetBand === 'unavailable' ? 0.15 : 0.3;
          return (
            <G key={member.id} testID={`vehicle-crew-badge-${member.id}`}>
              <Defs>
                <ClipPath id={clipId}><Circle cx={cx} cy={cy} r={size / 2} /></ClipPath>
              </Defs>
              <Circle
                testID={`vehicle-crew-badge-outline-${member.id}`}
                cx={cx}
                cy={cy}
                r={size / 2}
                fill={c.card}
                stroke={selectedCrew ? c.primary : c.border}
                strokeWidth={selectedCrew ? 1.75 : 0.8}
              />
              <StaticTokenImage
                testID={`vehicle-crew-badge-portrait-${member.id}`}
                source={portrait}
                x={cx - size / 2}
                y={cy - size / 2}
                width={size}
                height={size}
                preserveAspectRatio="xMidYMid slice"
                clipPath={`url(#${clipId})`}
                reloadKey={assetReloadKey}
              />
              {member.currentHp <= 0 ? (
                <Circle cx={cx} cy={cy} r={size / 2} fill={c.destructive} fillOpacity={0.3} />
              ) : null}
              {crewTargetColor ? <Circle cx={cx} cy={cy} r={size / 2} fill={crewTargetColor} fillOpacity={crewTargetOpacity} /> : null}
              <Circle
                cx={cx}
                cy={cy}
                r={size / 2}
                fill="none"
                stroke={selectedCrew ? c.primary : c.border}
                strokeWidth={selectedCrew ? 1.75 : 0.8}
              />
            </G>
          );
        })}
        {props.desktopLabels ? (
          <Rect
            testID={`tactical-board-token-label-background-${t.characterId}`}
            x={p.x - desktopLabelWidth / 2}
            y={tokenLabelY - 16 / view.z}
            width={desktopLabelWidth}
            height={21 / view.z}
            rx={4 / view.z}
            fill={c.background}
            stroke={c.primary}
            strokeWidth={1 / view.z}
          />
        ) : null}
        <SvgText testID={`tactical-board-token-label-${t.characterId}`}
          x={p.x} y={tokenLabelY}
          fontFamily="Inter_700Bold"
          fontSize={props.desktopLabels ? desktopLabelFontSize : 10 / view.z}
          fontWeight="700"
          fill={c.text}
          stroke={c.background}
          strokeWidth={props.desktopLabels ? 0.5 / view.z : 2 / view.z}
          strokeLinejoin="round"
          textAnchor="middle">
          {tokenLabel}
        </SvgText>
        {(() => {
          const player = multiplayer?.playerForCharacter(t.characterId);
          if (!player) return null;
          const y = tokenLabelY + (props.desktopLabels ? 15 : 10);
          const name = player.displayName.slice(0, 16);
          const barsX = p.x + name.length * 2.3 + 4;
          return (
            <G testID={`tactical-board-token-player-${t.characterId}`}>
              <SvgText x={p.x} y={y} fontFamily="Inter_700Bold" fontSize={(props.desktopLabels ? 10 : 9) / view.z} fontWeight="700"
                fill={c.primary} stroke={c.background} strokeWidth={2 / view.z} strokeLinejoin="round" textAnchor="middle">{name}</SvgText>
              {player.speaking ? [0, 1, 2].map(i => {
                const h = 2 + ((voicePhase + i * 2) % 6 < 3 ? (voicePhase + i * 2) % 6 : 6 - ((voicePhase + i * 2) % 6)) * 2;
                return <Rect key={i} testID={`tactical-board-token-speaking-${t.characterId}`} x={barsX + i * 3} y={y - h} width={2} height={h} fill={c.primary} />;
              }) : null}
            </G>
          );
        })()}
        {t.path ? <Path d={t.path.cells.map((cl, i) => { const q = cellPoint(cl, board.grid, CELL); return `${i ? 'L' : `M${p.x} ${p.y}L`}${q.x} ${q.y}`; }).join('')}
          stroke={t.path.check === 'failure' ? c.destructive : c.primary} strokeWidth={2} strokeDasharray="5 4" fill="none" /> : null}
      </G>
    );
  };

  const floatingCombatTextOverlays = (props.floatingCombatTexts ?? []).flatMap(item => {
    const token = board.tokens.find(candidate => candidate.characterId === item.targetTokenId);
    const character = charOf(item.targetTokenId);
    if (!token || character?.inStorage) return [];
    const sample = sampleCombatFloatingText(item, frameNow);
    if (!sample.visible) return [];
    const point = cellPoint(token, board.grid, CELL);
    const tokenRadius = character?.vehicle
      ? Math.max(token.width * CELL, token.length * CELL) / 2
      : CELL * 0.44 * Math.max(token.width, token.length);
    const movementOffset = offsetFor(token.characterId, point);
    const left = view.x + (point.x + movementOffset.x) * view.z;
    const top = view.y + (point.y + movementOffset.y - tokenRadius - 10 + sample.yOffset) * view.z;
    return [(
      <View
        key={item.id}
        testID={`tactical-floating-combat-text-${item.id}`}
        pointerEvents="none"
        style={{
          position: 'absolute',
          left,
          top,
          width: 176,
          transform: [{ translateX: -88 }, { translateY: -22 }],
          opacity: sample.opacity,
          alignItems: 'center',
          zIndex: 10,
        }}
      >
        <Text
          style={{
            width: '100%',
            color: item.color,
            backgroundColor: c.background,
            borderColor: item.color,
            borderWidth: 1,
            borderRadius: 6,
            paddingHorizontal: 8,
            paddingVertical: 3,
            textAlign: 'center',
            fontSize: 12,
            fontFamily: 'Inter_700Bold',
            letterSpacing: 0.6,
            textShadowColor: c.background,
            textShadowOffset: { width: 1, height: 1 },
            textShadowRadius: 3,
          }}
        >
          {item.text}
        </Text>
      </View>
    )];
  });

  const onLayout = (e: LayoutChangeEvent) => {
    const nextSize = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
    const previousSize = sizeRef.current;
    if (previousSize.w > 0 && previousSize.h > 0
      && (previousSize.w !== nextSize.w || previousSize.h !== nextSize.h)) {
      cancelFocusTransition();
      const current = viewRef.current;
      const centerX = (previousSize.w / 2 - current.x) / current.z;
      const centerY = (previousSize.h / 2 - current.y) / current.z;
      setView({
        ...current,
        x: nextSize.w / 2 - centerX * current.z,
        y: nextSize.h / 2 - centerY * current.z,
      });
    }
    setSize(nextSize);
  };
  const webWheel = Platform.OS === 'web' ? {
    onWheel: (e: { deltaY: number; preventDefault?: () => void }) => {
      if (!propsRef.current.cameraControlsEnabled) return;
      e.preventDefault?.();
      cancelFocusTransition();
      setView(v => {
      const s = sizeRef.current; const z = Math.min(6, Math.max(0.15, v.z * (e.deltaY < 0 ? 1.12 : 0.89))); const k = z / v.z;
      return { z, x: s.w / 2 - (s.w / 2 - v.x) * k, y: s.h / 2 - (s.h / 2 - v.y) * k };
      });
    },
  } : {};
  const webHover = Platform.OS === 'web' ? {
    onPointerDown: (e: {
      nativeEvent: { locationX?: number; locationY?: number; offsetX?: number; offsetY?: number; pointerId?: number };
      currentTarget?: { setPointerCapture?: (pointerId: number) => void };
      preventDefault?: () => void;
    }) => {
      if (!propsRef.current.fogBrushMode || propsRef.current.board.fogOfWarEnabled !== true) return;
      const px = e.nativeEvent.locationX ?? e.nativeEvent.offsetX;
      const py = e.nativeEvent.locationY ?? e.nativeEvent.offsetY;
      if (px === undefined || py === undefined) return;
      if (g.fogBrushActive || beginFogBrushStroke(px, py)) {
        g.moved = true;
        if (e.nativeEvent.pointerId !== undefined) e.currentTarget?.setPointerCapture?.(e.nativeEvent.pointerId);
        e.preventDefault?.();
      }
    },
    onPointerMove: (e: { nativeEvent: { locationX?: number; locationY?: number; offsetX?: number; offsetY?: number; buttons?: number }; preventDefault?: () => void }) => {
      const px = e.nativeEvent.locationX ?? e.nativeEvent.offsetX;
      const py = e.nativeEvent.locationY ?? e.nativeEvent.offsetY;
      if (px === undefined || py === undefined) return;
      if (g.fogBrushActive) {
        g.moved = true;
        appendFogStrokePoint(px, py);
        e.preventDefault?.();
        return;
      }
      updateFogBrushHover(px, py);
      if (propsRef.current.blastPlacementActive && !e.nativeEvent.buttons) return;
      if (!propsRef.current.onHover) return;
      const cell = toCell(px, py);
      const position = propsRef.current.freeMovementActive ? toFreePosition(px, py) : cell;
      propsRef.current.onHover(cell, hitAt(cell, px, py), position);
    },
    onPointerUp: (e: {
      nativeEvent: { locationX?: number; locationY?: number; offsetX?: number; offsetY?: number; pointerId?: number };
      currentTarget?: {
        hasPointerCapture?: (pointerId: number) => boolean;
        releasePointerCapture?: (pointerId: number) => void;
      };
      preventDefault?: () => void;
    }) => {
      if (!g.fogBrushActive) return;
      const px = e.nativeEvent.locationX ?? e.nativeEvent.offsetX;
      const py = e.nativeEvent.locationY ?? e.nativeEvent.offsetY;
      finishFogBrushStroke(px, py);
      if (e.nativeEvent.pointerId !== undefined && e.currentTarget?.hasPointerCapture?.(e.nativeEvent.pointerId)) {
        e.currentTarget?.releasePointerCapture?.(e.nativeEvent.pointerId);
      }
      e.preventDefault?.();
    },
    onPointerCancel: (e: {
      nativeEvent: { pointerId?: number };
      currentTarget?: {
        hasPointerCapture?: (pointerId: number) => boolean;
        releasePointerCapture?: (pointerId: number) => void;
      };
      preventDefault?: () => void;
    }) => {
      if (!g.fogBrushActive) return;
      finishFogBrushStroke();
      if (e.nativeEvent.pointerId !== undefined && e.currentTarget?.hasPointerCapture?.(e.nativeEvent.pointerId)) {
        e.currentTarget?.releasePointerCapture?.(e.nativeEvent.pointerId);
      }
      e.preventDefault?.();
    },
    onPointerLeave: () => {
      if (g.fogBrushActive) return;
      fogHoverCellsRef.current = [];
      refreshFogBrushPreview(null);
    },
  } : {};

  return (
    <View testID="tactical-2d-board-input" onLayout={onLayout}
      style={[{ flex: 1, overflow: 'hidden', backgroundColor: c.background }, Platform.OS === 'web' ? ({ touchAction: 'none' } as object) : null]}
      {...(webWheel as object)}>
      <Svg width={size.w} height={size.h} pointerEvents="none">
        <Defs>
          <ClipPath id={backgroundClipId}>
            <Rect x={-CELL / 2} y={-CELL / 2} width={boardW} height={boardH} />
          </ClipPath>
          <Pattern
            id={`${backgroundClipId}-mirror`}
            x={-CELL / 2}
            y={-CELL / 2}
            width={backgroundTileWidth * 2}
            height={backgroundTileHeight * 2}
            patternUnits="userSpaceOnUse"
            patternContentUnits="userSpaceOnUse"
          >
              <RecoverableSvgImage
                reloadKey={assetReloadKey}
                href={bg}
                x={0}
                y={0}
                width={backgroundTileWidth}
                height={backgroundTileHeight}
                preserveAspectRatio="none"
              />
              <G transform={`translate(${backgroundTileWidth * 2} 0) scale(-1 1)`}>
                <RecoverableSvgImage
                  reloadKey={assetReloadKey}
                  href={bg}
                  x={0}
                  y={0}
                  width={backgroundTileWidth}
                  height={backgroundTileHeight}
                  preserveAspectRatio="none"
                />
              </G>
              <G transform={`translate(0 ${backgroundTileHeight * 2}) scale(1 -1)`}>
                <RecoverableSvgImage
                  reloadKey={assetReloadKey}
                  href={bg}
                  x={0}
                  y={0}
                  width={backgroundTileWidth}
                  height={backgroundTileHeight}
                  preserveAspectRatio="none"
                />
              </G>
              <G transform={`translate(${backgroundTileWidth * 2} ${backgroundTileHeight * 2}) scale(-1 -1)`}>
                <RecoverableSvgImage
                  reloadKey={assetReloadKey}
                  href={bg}
                  x={0}
                  y={0}
                  width={backgroundTileWidth}
                  height={backgroundTileHeight}
                  preserveAspectRatio="none"
                />
              </G>
          </Pattern>
        </Defs>
        <G testID="tactical-board-camera-transform" transform={`translate(${view.x} ${view.y}) scale(${view.z})`}>
          {bg ? (
            <Rect
              x={-CELL / 2}
              y={-CELL / 2}
              width={boardW}
              height={boardH}
              fill={`url(#${backgroundClipId}-mirror)`}
              clipPath={`url(#${backgroundClipId})`}
            />
          ) : null}
          {board.movementMode === 'free' ? (
            <Path
              testID="tactical-board-playable-boundary"
              d={boardBoundaryPath}
              stroke={board.gridLineColor ?? c.text}
              strokeOpacity={0.72}
              strokeWidth={Math.max(1.5, (board.gridLineWidth ?? DEFAULT_TACTICAL_GRID_LINE_WIDTH) * 1.5) / Math.max(0.6, view.z)}
              fill="none"
            />
          ) : (
            <Path
              testID="tactical-board-grid-lines"
              d={gridPath}
              stroke={board.gridLineColor ?? c.text}
              strokeOpacity={0.28}
              strokeWidth={(board.gridLineWidth ?? DEFAULT_TACTICAL_GRID_LINE_WIDTH) / Math.max(0.6, view.z)}
              fill="none"
            />
          )}
          {(props.blastZoneCells ?? []).map(({ cell, color }, index) =>
            shape(cell, color, color, `blast-zone-${cell.q}-${cell.r}-${index}`, 0.24))}
          {(props.movementRangeCells ?? []).map((cell, index) =>
            shape(cell, '#39c96a', '#73e79a', `movement-range-${index}-${cell.q}-${cell.r}`, 0.24))}
          {board.obstacles.map(o => {
            if (o.displayMode === 'vertical') {
              const wall = obstacleWallEdgeSegment(o, board.grid, CELL);
              const half = wall.length / 2;
              const x1 = wall.center.x - wall.tangent.x * half;
              const y1 = wall.center.y - wall.tangent.y * half;
              const x2 = wall.center.x + wall.tangent.x * half;
              const y2 = wall.center.y + wall.tangent.y * half;
              const selected = props.selectedObstacleId === o.id;
              const thickness = Math.max(4, (o.thickness ?? 0.15) / board.metersPerCell * CELL);
              const wallColor = selected ? c.primary : o.blocksMovement ? c.destructive : c.primary;
              const path = `M${x1} ${y1}L${x2} ${y2}`;
              return (
                <G key={o.id} testID={`obstacle-wall-${o.id}`}>
                  <Path d={path} stroke={c.background} strokeWidth={thickness + 3}
                    strokeLinecap="round" fill="none" />
                  <Path d={path} stroke={wallColor} strokeWidth={thickness}
                    strokeLinecap="round" fill="none" />
                </G>
              );
            }
            if (o.displayMode === 'building') {
              const p = cellPoint(o, board.grid, CELL);
              const item = obstacleLibraryItemFor(o, props.obstacleLibrary);
              const building = item?.building;
              const width = o.width * CELL;
              const depth = o.length * CELL;
              const wallThickness = Math.max(3, CELL * 0.12);
              const bounds = { left: -width / 2, top: -depth / 2 };
              const gridMaterialUri = (materialId: string | undefined) => {
                const material = building?.gridLayout?.materials.find(entry => entry.id === materialId);
                return material?.textureDataUri ?? buildingMaterialUri(material?.builtinId);
              };
              const roofUri = building?.roofTextureDataUri
                ?? gridMaterialUri(building?.roofMaterialId) ?? item?.imageDataUri;
              const selected = props.selectedObstacleId === o.id;
              if (building?.gridLayout) {
                const layout = building.gridLayout;
                const cellWidth = width / layout.width;
                const cellDepth = depth / layout.depth;
                const wallPath = (wall: typeof layout.walls[number]) => {
                  const x = bounds.left + wall.x * cellWidth;
                  const y = bounds.top + wall.z * cellDepth;
                  const edge = wall.side === 'north'
                    ? `M${x} ${y}h${cellWidth}`
                    : wall.side === 'south'
                      ? `M${x} ${y + cellDepth}h${cellWidth}`
                      : wall.side === 'west'
                        ? `M${x} ${y}v${cellDepth}`
                        : `M${x + cellWidth} ${y}v${cellDepth}`;
                  return edge;
                };
                return (
                  <G key={o.id} transform={`translate(${p.x} ${p.y}) rotate(${o.facing})`} testID={`obstacle-building-${o.id}`}>
                    {layout.floors.filter(floor => floor.level === 0).map(floor => {
                      const uri = gridMaterialUri(floor.materialId);
                      const x = bounds.left + floor.x * cellWidth;
                      const y = bounds.top + floor.z * cellDepth;
                      return uri
                        ? <RecoverableSvgImage key={`floor-${floor.x}-${floor.z}`} reloadKey={assetReloadKey}
                          href={uri} x={x} y={y} width={cellWidth} height={cellDepth}
                          preserveAspectRatio="xMidYMid slice" />
                        : <Rect key={`floor-${floor.x}-${floor.z}`} x={x} y={y} width={cellWidth}
                          height={cellDepth} fill={c.background} />;
                    })}
                    {!board.roofsHidden && building.roofStyle !== 'none'
                      ? roofUri
                        ? <RecoverableSvgImage reloadKey={assetReloadKey} href={roofUri}
                          x={bounds.left} y={bounds.top} width={width} height={depth}
                          preserveAspectRatio="xMidYMid slice" />
                        : <Rect x={bounds.left} y={bounds.top} width={width} height={depth}
                          fill={c.muted} opacity={0.85} />
                      : null}
                    {layout.walls.map((wall, index) => (
                      <Path key={`layout-wall-${index}`} d={wallPath(wall)}
                        stroke={wall.kind === 'window' ? '#8dc8bc' : wall.kind === 'door' ? c.primary : c.foreground}
                        strokeWidth={wall.kind === 'railing' ? 2 : wall.kind === 'window' ? 3 : 4}
                        strokeDasharray={wall.level > 0 ? '4 3' : undefined}
                        opacity={wall.level > 0 ? 0.65 : 0.95} fill="none" />
                    ))}
                    {layout.parts.map(part => (
                      <SvgText key={part.id}
                        x={bounds.left + (part.x + 0.5) * cellWidth}
                        y={bounds.top + (part.z + 0.5) * cellDepth}
                        fill={c.primary} fontSize={Math.min(cellWidth, cellDepth) * 0.55}
                        fontWeight="bold" textAnchor="middle" alignmentBaseline="central">
                        {part.kind === 'stairs' ? '↗' : part.kind === 'bridge' ? 'B' : part.kind === 'overhang' ? 'O' : 'R'}
                      </SvgText>
                    ))}
                    {(layout.props ?? []).filter(placedProp => placedProp.level === 0).map(placedProp => {
                      const propItem = props.obstacleLibrary.items.find(candidate => candidate.id === placedProp.libraryItemId);
                      const imageUri = propItem?.imageDataUri ?? propItem?.modelPreviewDataUri;
                      const x = bounds.left + (placedProp.x + 0.18) * cellWidth;
                      const y = bounds.top + (placedProp.z + 0.18) * cellDepth;
                      const size = Math.min(cellWidth, cellDepth) * 0.64;
                      return imageUri ? (
                        <RecoverableSvgImage key={placedProp.id} reloadKey={assetReloadKey} href={imageUri}
                          x={x} y={y} width={size} height={size} preserveAspectRatio="xMidYMid meet" />
                      ) : (
                        <SvgText key={placedProp.id}
                          x={bounds.left + (placedProp.x + 0.5) * cellWidth}
                          y={bounds.top + (placedProp.z + 0.5) * cellDepth}
                          fill={c.primary} fontSize={Math.min(cellWidth, cellDepth) * 0.5}
                          fontWeight="bold" textAnchor="middle" alignmentBaseline="central">P</SvgText>
                      );
                    })}
                    <Path d={`M${bounds.left} ${bounds.top}h${width}v${depth}h${-width}z`}
                      stroke={selected ? c.primary : c.border} strokeWidth={selected ? 2 : 1} fill="none" />
                  </G>
                );
              }
              const wallPiece = (side: BuildingWallSide, x: number, y: number, w: number, h: number, key: string) => {
                const uri = building?.walls[side].textureDataUri ?? item?.imageDataUri;
                return uri
                  ? <RecoverableSvgImage key={key} reloadKey={assetReloadKey} href={uri}
                    x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid slice" />
                  : <Rect key={key} x={x} y={y} width={w} height={h} fill={c.primary} />;
              };
              const placedDoorway = o.buildingRulesVersion === 1 ? o : building;
              const doorSide = placedDoorway?.doorwaySide;
              const doorWidth = doorSide
                ? Math.min(doorSide === 'north' || doorSide === 'south' ? width : depth,
                  (placedDoorway?.doorwayWidth ?? 1) / board.metersPerCell * CELL)
                : 0;
              const doorStart = doorSide && placedDoorway?.doorwayOffset !== undefined
                ? Math.max(0, Math.min(
                  (doorSide === 'north' || doorSide === 'south' ? width : depth) - doorWidth,
                  placedDoorway.doorwayOffset / board.metersPerCell * CELL,
                ))
                : ((doorSide === 'north' || doorSide === 'south' ? width : depth) - doorWidth) / 2;
              const horizontalWalls = (side: BuildingWallSide, y: number) => {
                if (doorSide !== side || doorWidth <= 0) {
                  return [wallPiece(side, bounds.left, y, width, wallThickness, `${side}-wall`)];
                }
                return [
                  wallPiece(side, bounds.left, y, doorStart, wallThickness, `${side}-left`),
                  wallPiece(side, bounds.left + doorStart + doorWidth, y,
                    width - doorStart - doorWidth, wallThickness, `${side}-right`),
                ];
              };
              const verticalWalls = (side: BuildingWallSide, x: number) => {
                if (doorSide !== side || doorWidth <= 0) {
                  return [wallPiece(side, x, bounds.top, wallThickness, depth, `${side}-wall`)];
                }
                return [
                  wallPiece(side, x, bounds.top, wallThickness, doorStart, `${side}-north`),
                  wallPiece(side, x, bounds.top + doorStart + doorWidth, wallThickness,
                    depth - doorStart - doorWidth, `${side}-south`),
                ];
              };
              return (
                <G key={o.id} transform={`translate(${p.x} ${p.y}) rotate(${o.facing})`} testID={`obstacle-building-${o.id}`}>
                  {!board.roofsHidden && building?.roofStyle && building.roofStyle !== 'none'
                    ? roofUri
                      ? <RecoverableSvgImage reloadKey={assetReloadKey} href={roofUri}
                        x={bounds.left} y={bounds.top} width={width} height={depth}
                        preserveAspectRatio="xMidYMid slice" />
                      : <Rect x={bounds.left} y={bounds.top} width={width} height={depth}
                        fill={c.muted} opacity={0.85} />
                    : null}
                  {horizontalWalls('north', bounds.top)}
                  {horizontalWalls('south', bounds.top + depth - wallThickness)}
                  {verticalWalls('west', bounds.left)}
                  {verticalWalls('east', bounds.left + width - wallThickness)}
                  <Path d={`M${bounds.left} ${bounds.top}h${width}v${depth}h${-width}z`}
                    stroke={selected ? c.primary : c.border} strokeWidth={selected ? 2 : 1}
                    fill="none" />
                </G>
              );
            }
            const p = cellPoint(o, board.grid, CELL);
            const bounds = obstacleArtworkBounds(o, CELL);
            const imageUri = obstacleImageDataUri(o, props.obstacleLibrary);
            return (
              <G key={o.id} transform={`translate(${p.x} ${p.y}) rotate(${o.facing})`}>
                {imageUri ? <RecoverableSvgImage reloadKey={assetReloadKey} href={imageUri} x={bounds.x} y={bounds.y}
                  width={bounds.width} height={bounds.height} preserveAspectRatio="xMidYMid meet" /> : null}
              </G>
            );
          })}
          {board.obstacles.flatMap(o => {
            if (o.displayMode === 'vertical') return [];
            const fill = o.blocksMovement ? c.destructive : o.blocksSight ? c.primary
              : o.providesCover ? c.text : o.difficultTerrain ? c.secondary : null;
            if (!fill) return [];
            return obstacleOccupiedCells(o, board.grid).map((cell, index) =>
              shape(cell, fill, fill, `obstacle-rule-${o.id}-${index}`, 0.2));
          })}
          {props.selectedObstacleId ? (() => {
            const selected = board.obstacles.find(obstacle => obstacle.id === props.selectedObstacleId);
            return selected && selected.displayMode !== 'vertical' ? obstacleOccupiedCells(selected, board.grid).map((cell, index) =>
              shape(cell, 'none', c.primary, `obstacle-selected-${selected.id}-${index}`, 0)) : null;
          })() : null}
          {props.sightlineCells && props.sightlineCells.length > 1 ? (
            <Path d={(() => {
              const start = cellPoint(props.sightlineCells![0], board.grid, CELL);
              const end = cellPoint(props.sightlineCells![props.sightlineCells!.length - 1], board.grid, CELL);
              return `M${start.x} ${start.y}L${end.x} ${end.y}`;
            })()}
              stroke={props.sightlineColor ?? c.primary} strokeWidth={2.5 / Math.max(0.6, view.z)}
              strokeDasharray="5 4" fill="none" />
          ) : null}
          {props.burstCone ? (
            <Path
              d={`M${props.burstCone.apex.x * CELL} ${props.burstCone.apex.y * CELL}L${props.burstCone.baseLeft.x * CELL} ${props.burstCone.baseLeft.y * CELL}L${props.burstCone.baseRight.x * CELL} ${props.burstCone.baseRight.y * CELL}Z`}
              fill={c.destructive}
              fillOpacity={0.2}
              stroke={c.destructive}
              strokeWidth={2 / Math.max(0.6, view.z)}
            />
          ) : null}
          {(props.pathCells ?? []).map((cl, i) => shape(cl, props.pathColor ?? c.primary, props.pathColor ?? c.primary, `pp${i}`, 0.38))}
          {props.movementPoints && props.movementPoints.length > 1 ? (() => {
            const points = props.movementPoints!.map(point => cellPoint(point, board.grid, CELL));
            return (
              <G testID="tactical-free-movement-ribbon" pointerEvents="none">
                <Path
                  d={points.map((point, index) => `${index ? 'L' : 'M'}${point.x} ${point.y}`).join('')}
                  stroke={props.pathColor ?? c.primary}
                  strokeWidth={4 / Math.max(0.6, view.z)}
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                  fill="none"
                />
                <Circle cx={points[points.length - 1].x} cy={points[points.length - 1].y}
                  r={5 / Math.max(0.6, view.z)} fill={props.pathColor ?? c.primary} />
              </G>
            );
          })() : null}
          {fogOverlayCells.map(({ cell, state }) => shape(
            cell,
            c.background,
            c.background,
            `fog-${cell.q}-${cell.r}`,
            props.fogPlayerView
              ? state === 'unexplored' ? 1 : 0.74
              : 0.34,
          ))}
          {fogBrushPreview.mode ? (
            <G testID="tactical-fog-brush-preview" pointerEvents="none">
              {fogBrushPreview.cells.map(cell => {
                const brushColor = fogBrushPreview.mode === 'hide' ? c.destructive : c.primary;
                return shape(
                  cell,
                  brushColor,
                  brushColor,
                  `fog-brush-${cell.q}-${cell.r}`,
                  fogBrushPreview.flash ? 0.42 : 0.2,
                  (fogBrushPreview.flash ? 3 : 2) / Math.max(0.6, view.z),
                );
              })}
            </G>
          ) : null}
          <G testID="tactical-fog-brush-stroke-ribbon" pointerEvents="none">
            <Path
              ref={node => {
                fogStrokePathRef.current = node as unknown as typeof fogStrokePathRef.current;
              }}
              d={fogStrokePathDataRef.current}
              stroke={g.fogStrokeMode === 'hide' ? c.destructive : c.primary}
              strokeWidth={fogStrokeSizeRef.current * CELL * 0.92}
              strokeOpacity={g.fogBrushActive ? 0.82 : 0}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </G>
          {visibleTokens(board, props.characters).map(renderToken)}
          {(props.shotAnimations ?? []).map(shot => {
            const sample = sampleShotAnimation(shot, frameNow);
            if (!sample.visible) return null;
            const start = cellPoint(shot.from, board.grid, CELL);
            const target = cellPoint(shot.to, board.grid, CELL);
            const distance = Math.hypot(target.x - start.x, target.y - start.y) || 1;
            const ux = (target.x - start.x) / distance, uy = (target.y - start.y) / distance;
            const end = shot.hit
              ? target
              : { x: target.x + ux * SHOT_MISS_OVERSHOOT_CELLS * CELL, y: target.y + uy * SHOT_MISS_OVERSHOOT_CELLS * CELL };
            const x = start.x + (end.x - start.x) * sample.progress;
            const y = start.y + (end.y - start.y) * sample.progress;
            const tailX = x - ux * SHOT_TRACER_TAIL_CELLS * CELL;
            const tailY = y - uy * SHOT_TRACER_TAIL_CELLS * CELL;
            return (
              <G key={shot.id} testID={`tactical-shot-${shot.id}`} opacity={sample.opacity}>
                {sample.beamVisible ? (
                  <>
                    <Path testID={`tactical-shot-beam-${shot.id}`}
                      d={`M${start.x} ${start.y}L${x} ${y}`} stroke={shot.color}
                      strokeWidth={5 / Math.max(0.6, view.z)} strokeLinecap="round" />
                    <Path d={`M${start.x} ${start.y}L${x} ${y}`} stroke="#ffe4e4"
                      strokeWidth={1.4 / Math.max(0.6, view.z)} strokeLinecap="round" />
                  </>
                ) : null}
                {sample.projectileVisible ? (
                  <>
                    <Path testID={`tactical-shot-tracer-${shot.id}`}
                      d={`M${tailX} ${tailY}L${x} ${y}`} stroke={shot.color}
                      strokeWidth={2.7 / Math.max(0.6, view.z)} strokeLinecap="round" />
                    <Circle testID={`tactical-shot-projectile-${shot.id}`}
                      cx={x} cy={y} r={3.5 / Math.max(0.6, view.z)} fill={shot.color} />
                    <Circle cx={x} cy={y} r={1.35 / Math.max(0.6, view.z)} fill="#fff8d8" />
                  </>
                ) : null}
              </G>
            );
          })}
          {props.impact ? (() => {
            const p = cellPoint(props.impact, board.grid, CELL);
            return (
              <G>
                {[...(props.rings ?? [])].sort((a, b) => b.radius - a.radius).map((ring, i) => (
                  <Circle key={i} cx={p.x} cy={p.y} r={ring.radius * CELL} fill="none" stroke={ring.color} strokeWidth={2} />
                ))}
                <Path d={`M${p.x - 8} ${p.y}H${p.x + 8}M${p.x} ${p.y - 8}V${p.y + 8}`} stroke={c.destructive} strokeWidth={2.5} />
              </G>
            );
          })() : null}
          {drag?.kind === 'token' ? shape(drag.cell, c.primary, c.primary, 'drag', 0.5) : null}
        </G>
      </Svg>
      {floatingCombatTextOverlays}
      <View {...responder.panHandlers} {...(webHover as object)} accessibilityLabel="Tactical board" testID="tactical-board-surface" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
    </View>
  );
});

export default BoardCanvas;
