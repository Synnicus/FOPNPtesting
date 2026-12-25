import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, PanResponder, PixelRatio, Platform, View, type LayoutChangeEvent } from 'react-native';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { Renderer, TextureLoader } from 'expo-three';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import {
  advanceAnimatedGifFrame,
  cachedAnimatedGifDataUri,
  createAnimatedGifState,
  type AnimatedGifData,
  type AnimatedGifState,
} from '@/data/animatedGif';
import { buildFo3Object } from './fo3Object';
import {
  buildFo3Figure, finishFo3Movement, startFo3Movement, isFo3RenderingActive, releaseFo3Controllers, tickFo3Controllers,
} from './fo3Standee';
import { shouldUseFo3CharacterModel } from '../../data/fo3/appearance';
import { buildNifModel } from '../../data/fo3/model';
import { hasFo3Asset, readFo3AssetSource } from '../../data/fo3/library';
import { isBoardModel } from '@/data/tacticalBoard';
import { buildingMaterialUri } from '@/data/buildingMaterials';
import { isCameraOnStandeeFront, standeeArtworkFrontHeading } from './cameraMath';
import { defaultRacePortrait, defaultRaceStandee3D, defaultRaceStandeeOffsetY, defaultRaceStandeeScaleMultiplier } from '@/data/raceStandees';
import { defaultTrapIconId, trapIconSvgDataUri } from '@/data/trapArtwork';
import { getCharacterRaceTagIds } from '@/data/races';
import { useOptionalMultiplayer } from '@/context/MultiplayerContext';
import {
  CHEM_BADGE_FIGURE_DATA_URI,
  CROUCHING_BADGE_FIGURE_DATA_URI,
  GAS_MASK_BADGE_FIGURE_DATA_URI,
  INJURY_BADGE_FIGURE_DATA_URI,
  PRONE_BADGE_FIGURE_DATA_URI,
  WITHDRAWAL_BADGE_FIGURE_DATA_URI,
  SPEAKING_BADGE_FIGURE_DATA_URI,
  SPEAKING_STATUS_BADGE,
  combatStatusBadgeDataUri,
  combatStatusBadgeHorizontalOffset,
  combatStatusBadgeStackOffset,
  combatStatusBadgesFor,
  type CombatStatusBadge,
  type CombatStatusBadgePalette,
} from '@/data/combatStatusBadges';
import { firstFrameArtworkUri } from '@/data/firstFrameArtwork';
import {
  buildingWallSegmentPlacement,
  gabledRoofPanelPlacements,
  pyramidRoofTriangles,
  sampleBuildingCornerBeamColor,
  sampleBuildingCornerBeamColorAsync,
} from '@/data/buildingGeometry';
import {
  buildVehicleExtrusionBuffers,
  createDefaultVehicleArtwork,
  decodeVehicleArtworkDataUri,
  decodeVehicleArtworkDataUriAsync,
  dominantVisibleArtworkColor,
  DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MAX_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MIN_VEHICLE_EXTRUSION_HEIGHT_METERS,
  sampleVehicleArtworkMask,
} from '@/data/vehicleArtworkExtrusion';
import { buildSmoothVehicleBody, VEHICLE_LAYER_OVERRIDES, type SmoothBodyView } from './vehicleSmoothBody';
import { builtInVehicleArtId, loadBuiltInVehicleArt, type BuiltInVehicleArt } from './builtInVehicleArt';
import { vehicleArtworkSource } from '@/data/vehicleArtSource';
import { LocalizedText as Text } from '@/components/LocalizedText';
import type { Character } from '@/context/types';
import {
  DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS, DEFAULT_OBSTACLE_THICKNESS_METERS,
  DEFAULT_TACTICAL_GRID_LINE_WIDTH, MAX_OBSTACLE_EXTRUSION_HEIGHT_METERS,
  MAX_OBSTACLE_THICKNESS_METERS, MIN_OBSTACLE_EXTRUSION_HEIGHT_METERS,
  MIN_OBSTACLE_THICKNESS_METERS, boardPlaneDimensions, boardPositionFromWorld, cellPoint, footprint, obstacleLibraryItemFor,
  movementSupportElevationAt, obstacleOccupiedCells, obstacleWallEdgeSegment, pointCell, resolveBoardPickCell, tokenObstacleSupportElevation,
  type BoardBurstCone, type BoardCell, type BoardObstacle, type BoardToken, type BuildingDefinition,
  type BuildingWallSide, type ObstacleLibrary, type TacticalBoard,
} from '@/data/tacticalBoard';
import {
  allTacticalBoardCells, computeBoardFogState,
  fogBrushFootprint, fogCellKey, fogCellState, rasterizeFogBrushPolyline,
  type FogBrushMode, type FogBrushSize, type FogBrushWorldPoint,
} from '@/data/fogOfWar';
import { useColors } from '@/hooks/useColors';
import {
  applyBuiltInTerrainToSkirt,
  buildSkyboxWeather,
  updateWeatherParticles,
  type WeatherParticleState,
} from './skyboxWeather';
import {
  DEFAULT_TACTICAL_LIGHTING_CONDITION,
  DEFAULT_TACTICAL_MOON_PHASE,
  DEFAULT_TACTICAL_NORTH_DIRECTION,
  tacticalTimeOfDayForConditions,
  tacticalTimeOfDayForWeatherPreset,
} from '@/data/combatLighting';
import type { BoardCanvasHandle, BoardCellHighlight, BoardHit, BoardRing } from './BoardCanvas';
import { createMovementAnimation, sampleMovementAnimation, type MovementAnimation } from './movementAnimation';
import { sampleCombatFloatingText, type CombatFloatingText } from '@/data/combatFx';
import { localTextureUri } from './modelAssetPicker';
import { captureModelPreviewSnapshot } from './modelPreviewSnapshot';
import { tacticalTerrainAsset } from './terrainAsset';
import { decodeModelDataUri, sanitizedGlbArrayBufferAsync, validateModelBytes } from './modelFormat';
import { tr } from './i18n';
import { ATMOSPHERIC_LIGHTNING_EVENT } from './weatherAudio';
import { vehicleCrewBadgeOffset, vehicleCrewIds } from './crew';
import { visualAimEdgePoints, visualAimHeight, type VisualAimPart } from '@/data/visualAim';
import {
  CINEMATIC_ATTACKER_HOLD_MS, createCinematicShotAnimations, sampleMeleeAnimation,
  sampleShotAnimation, sampleShotImpactShake, sampleShotRecoil,
  shotAnimationDurationMs, SHOT_MISS_OVERSHOOT_CELLS, SHOT_TRACER_TAIL_CELLS,
  type BoardCombatMotionFrame, type BoardMeleeAnimation, type BoardRangedMotionAnimation,
  type BoardShotAnimation, type BoardShotRenderFrame,
} from '@/data/combatShotVisuals';
import {
  clampCameraPhi, fitCameraDistanceForArea, floorTextureLayout, initialCameraFocus, panCameraFocus, pinchCameraDistance, RESET_CAMERA_PHI,
} from './cameraMath';

const CELL = 1;
const MINIATURE_BASE_TOP = 0.094;

interface Props {
  board: TacticalBoard;
  characters: readonly Character[];
  obstacleLibrary: ObstacleLibrary;
  selectedId: string | null;
  attackerId: string | null;
  defenderId: string | null;
  /** Characters with a live Discord player; each gets a hidden speaking badge slot at the bottom of the stack. */
  speakerCharacterIds?: ReadonlySet<string>;
  /** Subset of speakerCharacterIds currently talking; toggles badge visibility without a scene rebuild. */
  speakingCharacterIds?: ReadonlySet<string>;
  targetingHighlights?: readonly {
    characterId: string;
    band: 'inRange' | 'longRange' | 'unavailable';
  }[];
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
  /** Overrides the attacker/defender the sightline is drawn between (another player's aim). */
  sightAttackerId?: string | null;
  sightDefenderId?: string | null;
  sightlineColor?: string;
  aimedBodyPart?: VisualAimPart;
  impact?: BoardCell | null;
  blastZoneCells?: BoardCellHighlight[];
  blastTargetIds?: readonly string[];
  shotAnimations?: readonly BoardShotAnimation[];
  meleeAnimations?: readonly BoardMeleeAnimation[];
  rangedMotionAnimations?: readonly BoardRangedMotionAnimation[];
  floatingCombatTexts?: readonly CombatFloatingText[];
  shotNow?: number;
  reduceMotion?: boolean;
  onShotFrame?: (frames: readonly BoardShotRenderFrame[]) => void;
  onCombatMotionFrame?: (frames: readonly BoardCombatMotionFrame[]) => void;
  cinematicCameraEnabled?: boolean;
  cinematicCameraActive?: boolean;
  onCinematicCameraActive?: (active: boolean) => void;
  onVehicleMovementActive?: (active: boolean) => void;
  /** Show each board token's facing direction. */
  showFacingIndicator?: boolean;
  /** Transient dial rotation; updates the existing token group without rebuilding the scene. */
  facingPreview?: { characterId: string; facing: number } | null;
  /** Transient standee yaw correction; updates the image plane without rebuilding the scene. */
  standeeDirectionPreview?: { characterId: string; rotation: number } | null;
  /** Show the model's expected front direction in an isolated model preview only. */
  previewOnlyFacingIndicator?: boolean;
  rings?: BoardRing[];
  burstCone?: BoardBurstCone | null;
  burstTargetIds?: string[];
  selectedObstacleId?: string | null;
  /** GM debug view: outline the collision volume of imported game objects. */
  showCollisionMeshes?: boolean;
  editingObstacleFootprint?: boolean;
  centerRef: React.MutableRefObject<BoardCell>;
  panMode: boolean;
  cameraControlsEnabled: boolean;
  initialCameraDistance?: number;
  initialFocusCell?: BoardCell;
  dragEnabled: boolean;
  dragTokenId?: string | null;
  onCameraPoseChange?: (pose: CameraPose) => void;
  onPreviewSnapshot?: (dataUri: string) => void;
  onPreviewSnapshotError?: (message: string) => void;
  onVisualBaseContact?: (contact: {
    characterId: string;
    kind: 'fallback' | 'portrait' | 'glb' | 'stl';
    visibleBottom: number;
    baseTop: number;
    visibleBounds?: {
      min: [number, number, number];
      max: [number, number, number];
    };
    modelScale?: number;
    modelOffsetX?: number;
    modelOffsetY?: number;
    modelOffsetZ?: number;
    modelRotationX?: number;
    modelRotationY?: number;
    modelRotationZ?: number;
    modelColor?: string;
    materialColors?: string[];
    mappedMaterialCount?: number;
    loadedTextureMapCount?: number;
    visibleAlphaTopInset?: number;
    visibleAlphaBottomInset?: number;
    imageScale?: number;
  }) => void;
  onVisualTexturePixelSample?: (sample: {
    characterId: string;
    red: number;
    green: number;
    blue: number;
    matchesExpectedTexture: boolean;
  }) => void;
  onCrewBadgeTextureLoaded?: (characterId: string) => void;
  onTap: (cell: BoardCell, hit: BoardHit | null, point?: { x: number; y: number }, position?: BoardCell) => void;
  onDrop: (characterId: string, cell: BoardCell, position?: BoardCell) => void;
  onHover?: (cell: BoardCell | null, hit: BoardHit | null, position?: BoardCell) => void;
  onFreeMoveStart?: (characterId: string) => void;
  onFallback: (reason: string) => void;
}

interface CameraPose { theta: number; phi: number; distance: number; x: number; z: number }
interface CinematicCameraSequence {
  startedAt: number;
  shots: BoardShotAnimation[];
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
  initialPose: CameraPose;
  initialLookAtY: number;
  theta: number;
  phi: number;
  distance: number;
  travelMs: number;
  endAt: number;
}
interface TurnFocusTransition {
  from: { x: number; z: number };
  to: { x: number; z: number };
  startedAt: number;
  durationMs: number;
}

function createCinematicCameraSequence(
  props: Props,
  initialPose: CameraPose,
  initialLookAtY: number,
): CinematicCameraSequence | null {
  const shots = props.shotAnimations ?? [];
  const firstShot = shots[0];
  if (!firstShot) return null;
  const fromToken = props.board.tokens.find(token => token.characterId === firstShot.attackerId);
  const toToken = props.board.tokens.find(token => token.characterId === firstShot.defenderId);
  if (!fromToken || !toToken) return null;
  const anchor = (token: BoardToken, isTarget: boolean) => {
    const character = props.characters.find(item => item.id === token.characterId);
    const cell = cellPoint(token, props.board.grid, CELL);
    const support = tokenObstacleSupportElevation(token, props.board.obstacles, props.board.grid, props.board.metersPerCell);
    const groundY = support / Math.max(0.01, props.board.metersPerCell) * CELL;
    const scale = Math.max(token.width, token.length);
    const yOffset = character?.vehicle
      ? Math.max(0.36, Math.min(1.15, scale * 0.32))
      : Math.max(0.52, Math.min(2.2, scale * (isTarget ? 0.68 : 0.62)));
    return { x: cell.x, y: groundY + yOffset, z: cell.y };
  };
  const from = anchor(fromToken, false);
  const to = anchor(toToken, true);
  const cinematicShots = createCinematicShotAnimations(shots, firstShot.startedAt);
  const travelMs = cinematicShots[0]?.travelMs ?? 1_500;
  return {
    startedAt: firstShot.startedAt,
    shots: cinematicShots,
    from,
    to,
    initialPose: { ...initialPose },
    initialLookAtY,
    theta: Math.atan2(from.x - to.x, from.z - to.z),
    phi: 0.78,
    distance: 6.5,
    travelMs,
    endAt: firstShot.startedAt + shotAnimationDurationMs(cinematicShots),
  };
}

function updateCinematicCameraPose(pose: CameraPose, sequence: CinematicCameraSequence, now: number): number {
  const elapsed = Math.max(0, now - sequence.startedAt);
  const approach = Math.min(1, elapsed / 420);
  const easedApproach = approach * approach * (3 - 2 * approach);
  const angleDelta = Math.atan2(
    Math.sin(sequence.theta - sequence.initialPose.theta),
    Math.cos(sequence.theta - sequence.initialPose.theta),
  );
  pose.theta = sequence.initialPose.theta + angleDelta * easedApproach;
  pose.phi = sequence.initialPose.phi + (sequence.phi - sequence.initialPose.phi) * easedApproach;
  pose.distance = sequence.initialPose.distance + (sequence.distance - sequence.initialPose.distance) * easedApproach;

  if (elapsed <= CINEMATIC_ATTACKER_HOLD_MS) {
    pose.x = sequence.initialPose.x + (sequence.from.x - sequence.initialPose.x) * easedApproach;
    pose.z = sequence.initialPose.z + (sequence.from.z - sequence.initialPose.z) * easedApproach;
    return sequence.initialLookAtY + (sequence.from.y - sequence.initialLookAtY) * easedApproach;
  }

  pose.theta = sequence.theta;
  pose.phi = sequence.phi;
  pose.distance = sequence.distance;
  const progress = Math.max(0, Math.min(1, (elapsed - CINEMATIC_ATTACKER_HOLD_MS) / sequence.travelMs));
  pose.x = sequence.from.x + (sequence.to.x - sequence.from.x) * progress;
  pose.z = sequence.from.z + (sequence.to.z - sequence.from.z) * progress;
  return sequence.from.y + (sequence.to.y - sequence.from.y) * progress;
}
interface Runtime {
  gl: ExpoWebGLRenderingContext;
  renderer: Renderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  content: THREE.Group;
  environment: THREE.Group;
  aimOverlayGroup: THREE.Group;
  fogBrushOverlayGroup: THREE.Group;
  fogStrokeRibbon: FogStrokeRibbon;
  visibleArtBounds: Map<string, { bottom: number; top: number }>;
  floor: THREE.Mesh;
  background: THREE.Mesh;
  ambientLight: THREE.AmbientLight;
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  environmentSkirt: THREE.Mesh | null;
  weatherParticles: WeatherParticleState | null;
  skyMaterial: THREE.MeshBasicMaterial | null;
  baseAmbientIntensity: number;
  baseKeyIntensity: number;
  lightningAt: number;
  size: { width: number; height: number };
  drawingBufferSize: { width: number; height: number };
  canvas: HTMLCanvasElement | null;
  resizeObserver: ResizeObserver | null;
  removeContextListeners: (() => void) | null;
  contextLost: boolean;
  raf: number | null;
  running: boolean;
  generation: number;
  interactive: THREE.Object3D[];
  billboards: THREE.Group[];
  facingGroups: Map<string, THREE.Group>;
  standeeDirectionGroups: Map<string, {
    group: THREE.Group;
    facing: number;
    rotation: number;
    cameraFacing: boolean;
  }>;
  tokenGroups: Map<string, THREE.Group>;
  combatMotionGroups: Map<string, THREE.Group>;
  tokenStatusGroups: Map<string, THREE.Group>;
  speakingBadges: Map<string, THREE.Object3D>;
  tokenVitals: Map<string, { health: THREE.Mesh; apDots: THREE.Mesh; width: number; apCount: number }>;
  tokenPaths: Map<string, BoardToken['path']>;
  tokenSpeeds: Map<string, number>;
  movementAnimations: Map<string, MovementAnimation>;
  standeeDirectionPreview: Props['standeeDirectionPreview'];
  animatedGifTextures: Map<string, AnimatedGifTexturePlayer>;
  animatedGifDataCache: Map<string, AnimatedGifData>;
  animatedGifDecodeCount: number;
  textureSampleTargets: Map<string, THREE.Vector3>;
  modelCache: Map<string, Promise<ModelTemplate>>;
  modelInstances: Map<string, {
    appearanceKey: string;
    modelDataUri: string;
    model: THREE.Object3D;
    bounds: THREE.Box3;
  }>;
  selectionHighlights: Map<string, {
    footprint: THREE.Mesh;
    outline: THREE.LineSegments;
  }>;
  selectionCrewBorders: Map<string, THREE.MeshBasicMaterial>;
  selectedId: string | null;
  activeId: string | null;
  shotEffects: ShotEffectRuntime[];
}

interface FogStrokeRibbon {
  group: THREE.Group;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshBasicMaterial;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  head: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  positions: Float32Array;
  positionAttribute: THREE.BufferAttribute;
  segmentCount: number;
  segmentCapacity: number;
  lastPoint: FogBrushWorldPoint | null;
  halfWidth: number;
}

function createFogStrokeRibbon(): FogStrokeRibbon {
  const segmentCapacity = 128;
  const positions = new Float32Array(segmentCapacity * 18);
  const positionAttribute = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positionAttribute);
  geometry.setDrawRange(0, 0);
  const material = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const group = new THREE.Group();
  group.name = 'tactical-fog-stroke-ribbon';
  group.visible = false;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'tactical-fog-stroke-ribbon-mesh';
  mesh.renderOrder = 7;
  mesh.frustumCulled = false;
  group.add(mesh);
  const head = new THREE.Mesh(new THREE.CircleGeometry(1, 20), material);
  head.name = 'tactical-fog-stroke-brush-head';
  head.rotation.x = -Math.PI / 2;
  head.position.y = 0.066;
  head.renderOrder = 8;
  head.frustumCulled = false;
  group.add(head);
  return {
    group,
    geometry,
    material,
    mesh,
    head,
    positions,
    positionAttribute,
    segmentCount: 0,
    segmentCapacity,
    lastPoint: null,
    halfWidth: CELL * 0.46,
  };
}

function beginFogStrokeRibbon(
  ribbon: FogStrokeRibbon,
  size: FogBrushSize,
  color: string,
): void {
  ribbon.segmentCount = 0;
  ribbon.lastPoint = null;
  ribbon.halfWidth = size * CELL * 0.46;
  ribbon.geometry.setDrawRange(0, 0);
  ribbon.material.color.set(color);
  ribbon.head.scale.set(ribbon.halfWidth, ribbon.halfWidth, ribbon.halfWidth);
  ribbon.group.visible = true;
}

function appendFogStrokeRibbonPoint(ribbon: FogStrokeRibbon, point: FogBrushWorldPoint): void {
  const previous = ribbon.lastPoint;
  ribbon.lastPoint = point;
  ribbon.head.position.set(point.x, 0.066, point.y);
  if (!previous) return;
  const dx = point.x - previous.x;
  const dz = point.y - previous.y;
  const length = Math.hypot(dx, dz);
  if (length < 0.015 * CELL) return;

  if (ribbon.segmentCount >= ribbon.segmentCapacity) {
    const capacity = ribbon.segmentCapacity * 2;
    const positions = new Float32Array(capacity * 18);
    positions.set(ribbon.positions.subarray(0, ribbon.segmentCount * 18));
    ribbon.positions = positions;
    ribbon.positionAttribute = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
    ribbon.geometry.setAttribute('position', ribbon.positionAttribute);
    ribbon.segmentCapacity = capacity;
  }

  const normalX = -dz / length * ribbon.halfWidth;
  const normalZ = dx / length * ribbon.halfWidth;
  const y = 0.061;
  const ax = previous.x;
  const az = previous.y;
  const bx = point.x;
  const bz = point.y;
  const offset = ribbon.segmentCount * 18;
  ribbon.positions.set([
    ax + normalX, y, az + normalZ,
    ax - normalX, y, az - normalZ,
    bx + normalX, y, bz + normalZ,
    bx + normalX, y, bz + normalZ,
    ax - normalX, y, az - normalZ,
    bx - normalX, y, bz - normalZ,
  ], offset);
  ribbon.segmentCount++;
  ribbon.positionAttribute.needsUpdate = true;
  ribbon.geometry.setDrawRange(0, ribbon.segmentCount * 6);
}

interface AnimatedGifTexturePlayer {
  animation: AnimatedGifData;
  state: AnimatedGifState;
  texture: THREE.DataTexture;
  nextFrameAt: number;
}

function syncRendererDrawingBuffer(runtime: Runtime) {
  const canvas = runtime.canvas;
  if (Platform.OS === 'web' && canvas && runtime.size.width > 0 && runtime.size.height > 0) {
    const pixelRatio = PixelRatio.get();
    const cssWidth = `${runtime.size.width}px`;
    const cssHeight = `${runtime.size.height}px`;
    const backingWidth = Math.max(1, Math.floor(runtime.size.width * pixelRatio));
    const backingHeight = Math.max(1, Math.floor(runtime.size.height * pixelRatio));

    // Expo GL updates its web canvas in an effect after layout. Resize it here as well
    // so camera/layout changes cannot leave the backing buffer at the previous size.
    if (canvas.style.width !== cssWidth) canvas.style.width = cssWidth;
    if (canvas.style.height !== cssHeight) canvas.style.height = cssHeight;
    if (canvas.width !== backingWidth) canvas.width = backingWidth;
    if (canvas.height !== backingHeight) canvas.height = backingHeight;
  }

  const width = Math.max(1, runtime.gl.drawingBufferWidth || runtime.size.width);
  const height = Math.max(1, runtime.gl.drawingBufferHeight || runtime.size.height);
  if (width === runtime.drawingBufferSize.width && height === runtime.drawingBufferSize.height) return;

  // Expo GL's web canvas updates its drawing buffer after the parent layout event.
  // Re-syncing here catches that later resize before rendering into a stale viewport.
  runtime.renderer.setSize(width, height, false);
  runtime.drawingBufferSize = { width, height };
}

function isGlContextLost(runtime: Runtime) {
  const gl = runtime.gl as unknown as { isContextLost?: () => boolean };
  return typeof gl.isContextLost === 'function' && gl.isContextLost();
}

interface ShotEffectRuntime {
  animation: BoardShotAnimation;
  start: THREE.Vector3;
  target: THREE.Vector3;
  end: THREE.Vector3;
  projectile: THREE.Mesh | null;
  tracer: THREE.Mesh | null;
  beam: THREE.Mesh | null;
  beamCore: THREE.Mesh | null;
  flash: THREE.Mesh | null;
  missFeedback: THREE.Mesh | null;
  expiresAt: number;
}

interface ModelTemplate {
  object: THREE.Object3D;
  bounds: THREE.Box3;
}

function battlefieldFitArea(props: Props) {
  const { board } = props;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  const halfCellX = 0.5;
  const halfCellZ = board.grid === 'hex' ? 1 / Math.sqrt(3) : 0.5;
  const includeBounds = (x: number, z: number, halfX: number, halfZ: number) => {
    minX = Math.min(minX, x - halfX);
    maxX = Math.max(maxX, x + halfX);
    minZ = Math.min(minZ, z - halfZ);
    maxZ = Math.max(maxZ, z + halfZ);
  };
  const visibleCharacterIds = new Set(props.characters
    .filter(character => !character.inStorage)
    .map(character => character.id));
  for (const token of board.tokens) {
    if (!visibleCharacterIds.has(token.characterId)) continue;
    const point = cellPoint(token, board.grid, CELL);
    includeBounds(point.x, point.y, Math.max(halfCellX, token.width / 2), Math.max(halfCellZ, token.length / 2));
  }
  for (const obstacle of board.obstacles) {
    const point = cellPoint(obstacle, board.grid, CELL);
    const angle = obstacle.facing * Math.PI / 180;
    const halfWidth = (Math.abs(Math.cos(angle)) * obstacle.width
      + Math.abs(Math.sin(angle)) * obstacle.length) / 2;
    const halfLength = (Math.abs(Math.sin(angle)) * obstacle.width
      + Math.abs(Math.cos(angle)) * obstacle.length) / 2;
    includeBounds(point.x, point.y, halfWidth, halfLength);
    for (const cell of obstacleOccupiedCells(obstacle, board.grid)) {
      const affectedPoint = cellPoint(cell, board.grid, CELL);
      includeBounds(affectedPoint.x, affectedPoint.y, halfCellX, halfCellZ);
    }
  }
  const mapCenter = cellPoint(
    { q: (board.columns - 1) / 2, r: (board.rows - 1) / 2 },
    board.grid,
    CELL,
  );
  const hasBattlefield = Number.isFinite(minX);
  const centerX = hasBattlefield ? (minX + maxX) / 2 : mapCenter.x;
  const centerZ = hasBattlefield ? (minZ + maxZ) / 2 : mapCenter.y;
  const padding = hasBattlefield ? 3.5 : 0;
  return {
    centerX,
    centerZ,
    areaWidth: hasBattlefield ? Math.max(8, maxX - minX + padding * 2) : 12,
    areaHeight: hasBattlefield ? Math.max(8, maxZ - minZ + padding * 2) : 12,
  };
}

const colorHex = (color: string) => new THREE.Color(color);
function disposeModelInstance(root: THREE.Object3D) {
  root.traverse(object => {
    const mesh = object as THREE.Mesh;
    const disposeMaterial = (material: THREE.Material) => material.dispose();
    if (Array.isArray(mesh.material)) mesh.material.forEach(disposeMaterial);
    else if (mesh.material) disposeMaterial(mesh.material);
  });
}

function disposeObject(root: THREE.Object3D) {
  const dispose = (object: THREE.Object3D) => {
    const disposeFo3Model = object.userData.fo3ModelDispose;
    if (typeof disposeFo3Model === 'function') {
      disposeFo3Model();
      return;
    }
    if (object.userData.sharedModelResources) {
      disposeModelInstance(object);
      return;
    }
    object.children.forEach(dispose);
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose?.();
    const disposeMaterial = (material: THREE.Material) => {
      const map = (material as THREE.Material & { map?: THREE.Texture }).map;
      map?.dispose();
      material.dispose();
    };
    if (Array.isArray(mesh.material)) mesh.material.forEach(disposeMaterial);
    else if (mesh.material) disposeMaterial(mesh.material);
  };
  dispose(root);
}

function addTexture(
  runtime: Runtime,
  uri: string | number,
  generation: number,
  onLoaded: (texture: THREE.Texture) => void,
  staticFirstFrame = false,
  animateGif = false,
) {
  const retryDelays = [500, 1500] as const;
  const loadAttempt = (attempt: number) => {
    if (!runtime.running || runtime.generation !== generation) return;
    const retry = () => {
      if (attempt >= retryDelays.length || !runtime.running || runtime.generation !== generation) return;
      setTimeout(() => loadAttempt(attempt + 1), retryDelays[attempt]);
    };
    void (async () => {
      try {
          if ((animateGif || staticFirstFrame) && typeof uri === 'string') {
            const wasCached = runtime.animatedGifDataCache.has(uri);
            const animation = cachedAnimatedGifDataUri(uri, runtime.animatedGifDataCache);
            if (animation) {
              if (!wasCached) runtime.animatedGifDecodeCount += 1;
              recordAnimatedGifStats(runtime);
              if (animateGif) {
                const existing = runtime.animatedGifTextures.get(uri);
                if (existing) {
                  onLoaded(existing.texture);
                  return;
                }
              }
              const state = createAnimatedGifState(animation);
              const texture = createArtworkTexture({
                width: animation.width,
                height: animation.height,
                pixels: state.pixels,
              });
              if (animateGif) {
                runtime.animatedGifTextures.set(uri, {
                  animation,
                  state,
                  texture,
                  nextFrameAt: Date.now() + animation.frames[0].delayMs,
                });
                recordAnimatedGifStats(runtime);
              }
              onLoaded(texture);
              return;
            }
          }
        const artworkUri = staticFirstFrame ? await firstFrameArtworkUri(uri) : uri;
        if (artworkUri === null) { retry(); return; }
        const source = await localTextureUri(artworkUri);
        if (!runtime.running || runtime.generation !== generation) return;
        new TextureLoader().load(
          source as string,
          texture => {
            if (!runtime.running || runtime.generation !== generation) { texture.dispose(); return; }
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.needsUpdate = true;
            onLoaded(texture);
          },
          undefined,
          retry,
        );
      } catch {
        retry();
      }
    })();
  };
  loadAttempt(0);
}

const STANDEE_WHITE_BACKGROUND_GLSL = `
float standeeWhitePixel(vec4 pixel) {
  return step(0.92, min(min(pixel.r, pixel.g), pixel.b)) * step(0.95, pixel.a);
}
float standeeHasWhiteBackground() {
  float whiteCorners = 0.0;
  whiteCorners += standeeWhitePixel(texture2D(map, vec2(0.002, 0.002)));
  whiteCorners += standeeWhitePixel(texture2D(map, vec2(0.998, 0.002)));
  whiteCorners += standeeWhitePixel(texture2D(map, vec2(0.002, 0.998)));
  whiteCorners += standeeWhitePixel(texture2D(map, vec2(0.998, 0.998)));
  return step(1.5, whiteCorners);
}
`;

function configureStandeeMaterial(
  material: THREE.Material,
  outlineTint?: THREE.Color,
  removeWhiteBackground = true,
): void {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_pars_fragment>',
      `#include <map_pars_fragment>\n${STANDEE_WHITE_BACKGROUND_GLSL}\nuniform float standeeRemoveWhiteBackground;`,
    );
    shader.uniforms.standeeRemoveWhiteBackground = { value: removeWhiteBackground ? 1 : 0 };
    if (outlineTint) {
      shader.uniforms.standeeOutlineTint = { value: outlineTint.clone() };
      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        'uniform vec3 standeeOutlineTint;\nvoid main() {',
      );
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
vec4 standeeSourcePixel = texture2D(map, vMapUv);
float standeeWhiteKey = standeeRemoveWhiteBackground * standeeHasWhiteBackground() * standeeWhitePixel(standeeSourcePixel);
diffuseColor.a *= 1.0 - standeeWhiteKey;
${outlineTint ? 'diffuseColor.rgb = standeeOutlineTint;' : ''}`,
    );
  };
  material.customProgramCacheKey = () => outlineTint
    ? 'fallout-standee-outline-mask-v2'
    : 'fallout-standee-white-background-cutout-v2';
}

function createStandeeOutlineMaterial(
  texture: THREE.Texture,
  tint: THREE.Color,
  removeWhiteBackground: boolean,
): THREE.SpriteMaterial {
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    alphaTest: 0.02,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
  configureStandeeMaterial(material, tint, removeWhiteBackground);
  return material;
}

function createStandeePlaneMaterial(
  texture: THREE.Texture,
  tint: THREE.Color | undefined,
  removeWhiteBackground: boolean,
  depthWrite: boolean,
  alphaTest: number,
): THREE.MeshBasicMaterial {
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    alphaTest,
    depthTest: true,
    depthWrite,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  configureStandeeMaterial(material, tint, removeWhiteBackground);
  return material;
}

function visibleAlphaVerticalInsets(texture: THREE.Texture): { top: number; bottom: number } | undefined {
  const image = texture.image as { width?: number; height?: number } | null;
  const width = image?.width;
  const height = image?.height;
  if (!width || !height || typeof document === 'undefined') return undefined;

  try {
    const maxScanDimension = 512;
    const scanScale = Math.min(1, maxScanDimension / Math.max(width, height));
    const scanWidth = Math.max(1, Math.round(width * scanScale));
    const scanHeight = Math.max(1, Math.round(height * scanScale));
    const canvas = document.createElement('canvas');
    canvas.width = scanWidth;
    canvas.height = scanHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return undefined;
    context.drawImage(image as CanvasImageSource, 0, 0, scanWidth, scanHeight);
    const pixels = context.getImageData(0, 0, scanWidth, scanHeight).data;
    canvas.width = 0;
    canvas.height = 0;
    let top = 0;
    let bottom = 0;
    let foundVisiblePixel = false;
    for (let y = 0; y < scanHeight; y += 1) {
      let rowHasVisiblePixel = false;
      for (let x = 0; x < scanWidth; x += 1) {
        if (pixels[(y * scanWidth + x) * 4 + 3] > 5) {
          rowHasVisiblePixel = true;
          foundVisiblePixel = true;
          break;
        }
      }
      if (!foundVisiblePixel) top += 1;
      else if (!rowHasVisiblePixel) break;
    }
    let foundVisibleBottom = false;
    for (let y = scanHeight - 1; y >= 0; y -= 1) {
      let rowHasVisiblePixel = false;
      for (let x = 0; x < scanWidth; x += 1) {
        if (pixels[(y * scanWidth + x) * 4 + 3] > 5) {
          rowHasVisiblePixel = true;
          foundVisibleBottom = true;
          break;
        }
      }
      if (!foundVisibleBottom) bottom += 1;
      else if (!rowHasVisiblePixel) break;
    }
    if (foundVisiblePixel && foundVisibleBottom) {
      return {
        top: Math.round(top * height / scanHeight),
        bottom: Math.round(bottom * height / scanHeight),
      };
    }
  } catch {
    // Cross-origin images may not expose their alpha channel; leave their plane unchanged.
  }
  return undefined;
}

function createArtworkTexture(artwork: { width: number; height: number; pixels: Uint8Array }): THREE.DataTexture {
  // WebGL typed textures start at the bottom row; image pixels and SVG paths start at the top.
  const bottomUp = new Uint8Array(artwork.pixels.length);
  const rowLength = artwork.width * 4;
  for (let row = 0; row < artwork.height; row++) {
    const sourceStart = row * rowLength;
    bottomUp.set(artwork.pixels.subarray(sourceStart, sourceStart + rowLength), (artwork.height - row - 1) * rowLength);
  }
  const texture = new THREE.DataTexture(bottomUp, artwork.width, artwork.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function updateTokenMovementAnimations(runtime: Runtime, now: number): void {
  for (const [characterId, animation] of runtime.movementAnimations) {
    const tokenGroup = runtime.tokenGroups.get(characterId);
    if (!tokenGroup) {
      runtime.movementAnimations.delete(characterId);
      continue;
    }
    const { point, complete } = sampleMovementAnimation(animation, now);
    tokenGroup.position.x = point.x;
    tokenGroup.position.z = point.y;
    const statusGroup = runtime.tokenStatusGroups.get(characterId);
    if (statusGroup) {
      statusGroup.position.x = point.x;
      statusGroup.position.z = point.y;
    }
    if (complete) {
      runtime.movementAnimations.delete(characterId);
      finishFo3Movement(characterId);
    }
  }
}

function createApDotGeometry(apCount: number): THREE.BufferGeometry {
  const safeCount = Math.max(0, Math.min(20, Math.floor(apCount)));
  const spacing = safeCount > 0 ? Math.min(0.105, 0.78 / safeCount) : 0.105;
  const radius = Math.min(0.038, spacing * 0.36);
  const dotPositions: number[] = [];
  const segments = 8;
  for (let index = 0; index < safeCount; index += 1) {
    const centerX = (index - (safeCount - 1) / 2) * spacing;
    for (let segment = 0; segment < segments; segment += 1) {
      const firstAngle = segment / segments * Math.PI * 2;
      const secondAngle = (segment + 1) / segments * Math.PI * 2;
      dotPositions.push(
        centerX, -0.11, 0,
        centerX + Math.cos(firstAngle) * radius, -0.11 + Math.sin(firstAngle) * radius, 0,
        centerX + Math.cos(secondAngle) * radius, -0.11 + Math.sin(secondAngle) * radius, 0,
      );
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(dotPositions, 3));
  geometry.setDrawRange(0, dotPositions.length / 3);
  if (dotPositions.length) geometry.computeVertexNormals();
  return geometry;
}

function syncCharacterVitals(runtime: Runtime, characters: readonly Character[]): void {
  const byId = new Map(characters.map(character => [character.id, character]));
  for (const [id, vitals] of runtime.tokenVitals) {
    const character = byId.get(id);
    if (!character) continue;
    const hp = Math.max(0, Math.min(1, character.currentHp / Math.max(1, character.maxHp)));
    vitals.health.scale.x = hp;
    vitals.health.position.x = -vitals.width / 2 + vitals.width * hp / 2;
    vitals.health.visible = hp > 0.005;
    const apCount = character.vehicle ? 0 : Math.max(0, Math.min(20, Math.floor(character.currentAP)));
    if (apCount !== vitals.apCount) {
      const previous = vitals.apDots.geometry;
      vitals.apDots.geometry = createApDotGeometry(apCount);
      previous.dispose();
      vitals.apCount = apCount;
    }
  }
}

function updateCombatMotionAnimations(runtime: Runtime, props: Props, now: number): void {
  for (const group of runtime.combatMotionGroups.values()) group.position.set(0, 0, 0);
  if (props.reduceMotion) return;
  const motionNow = props.shotNow ?? now;
  const tokenFor = (characterId: string) => props.board.tokens.find(token => token.characterId === characterId);
  const addOffset = (characterId: string, x: number, z: number) => {
    const group = runtime.combatMotionGroups.get(characterId);
    if (!group) return;
    group.position.x += x;
    group.position.z += z;
  };
  const lateralOffset = (characterId: string, amount: number) => {
    const token = tokenFor(characterId);
    if (!token) return;
    const facing = (token.facing ?? 0) * Math.PI / 180;
    addOffset(characterId, Math.cos(facing) * amount, Math.sin(facing) * amount);
  };

  for (const shot of props.rangedMotionAnimations ?? []) {
    const attacker = tokenFor(shot.attackerId);
    const defender = tokenFor(shot.defenderId);
    if (!attacker || !defender) continue;
    const from = cellPoint(attacker, props.board.grid, CELL);
    const to = cellPoint(defender, props.board.grid, CELL);
    const dx = to.x - from.x;
    const dz = to.y - from.y;
    const distance = Math.hypot(dx, dz) || 1;
    const recoil = sampleShotRecoil(shot, motionNow);
    if (recoil) addOffset(shot.attackerId, -(dx / distance) * recoil, -(dz / distance) * recoil);
    const shake = sampleShotImpactShake(shot, motionNow);
    if (shake) lateralOffset(shot.defenderId, shake);
  }

  // One attacker can have only one current melee action. A newer miss must
  // replace an older hit instead of inheriting its still-active defender shake.
  const latestMeleeByAttacker = new Map<string, BoardMeleeAnimation>();
  for (const animation of props.meleeAnimations ?? []) {
    const previous = latestMeleeByAttacker.get(animation.attackerId);
    if (!previous || animation.startedAt >= previous.startedAt) {
      latestMeleeByAttacker.set(animation.attackerId, animation);
    }
  }
  for (const animation of latestMeleeByAttacker.values()) {
    const sample = sampleMeleeAnimation(animation, motionNow);
    if (!sample.active) continue;
    const attacker = tokenFor(animation.attackerId);
    const defender = tokenFor(animation.defenderId);
    if (!attacker || !defender) continue;
    const from = cellPoint(attacker, props.board.grid, CELL);
    const to = cellPoint(defender, props.board.grid, CELL);
    const dx = to.x - from.x;
    const dz = to.y - from.y;
    const distance = Math.hypot(dx, dz) || 1;
    const lunge = sample.lungeCells;
    if (lunge) addOffset(animation.attackerId, (dx / distance) * lunge, (dz / distance) * lunge);
    if (sample.defenderShakeCells) lateralOffset(animation.defenderId, sample.defenderShakeCells);
  }
}

function updateAnimatedGifTextures(runtime: Runtime, now: number): void {
  for (const player of runtime.animatedGifTextures.values()) {
    if (now < player.nextFrameAt) continue;
    if (now - player.nextFrameAt > 1000) player.nextFrameAt = now;
    let advancedFrames = 0;
    while (now >= player.nextFrameAt && advancedFrames < 4) {
      const previousDelay = player.animation.frames[player.state.frameIndex]?.delayMs ?? 100;
      const nextIndex = (player.state.frameIndex + 1) % player.animation.frames.length;
      advanceAnimatedGifFrame(player.animation, player.state, nextIndex);
      player.nextFrameAt += previousDelay;
      advancedFrames += 1;
    }
    if (!advancedFrames) continue;

    const imageData = player.texture.image.data as Uint8Array;
    const rowLength = player.animation.width * 4;
    for (let row = 0; row < player.animation.height; row += 1) {
      const sourceStart = row * rowLength;
      imageData.set(
        player.state.pixels.subarray(sourceStart, sourceStart + rowLength),
        (player.animation.height - row - 1) * rowLength,
      );
    }
    player.texture.needsUpdate = true;
  }
}

function recordAnimatedGifStats(runtime: Runtime): void {
  const runtimeGlobals = globalThis as typeof globalThis & {
    __DEV__?: boolean;
    __falloutPnpAnimatedGifStats?: {
      activeAnimations: number;
      cachedArtworks: number;
      decodedArtworks: number;
    };
  };
  if (Platform.OS !== 'web' || !runtimeGlobals.__DEV__) return;
  runtimeGlobals.__falloutPnpAnimatedGifStats = {
    activeAnimations: runtime.animatedGifTextures.size,
    cachedArtworks: runtime.animatedGifDataCache.size,
    decodedArtworks: runtime.animatedGifDecodeCount,
  };
}

const standeeWorldPosition = new THREE.Vector3();

function updateCameraFacingStandeeSides(runtime: Runtime): void {
  for (const standee of runtime.standeeDirectionGroups.values()) {
    if (!standee.cameraFacing) continue;
    standee.group.getWorldPosition(standeeWorldPosition);
    standee.group.scale.x = isCameraOnStandeeFront(
      runtime.camera.position,
      standeeWorldPosition,
      standeeArtworkFrontHeading(standee.facing + standee.rotation),
    ) ? 1 : -1;
  }
}

function vehicleArtworkDimensions(
  token: Pick<BoardToken, 'width' | 'length'>,
  artworkWidth: number,
  artworkHeight: number,
  grid: TacticalBoard['grid'],
  preserveAspect = true,
) {
  const maxWidth = preserveAspect ? token.width : Math.max(16, token.width * 32 - 6) / 32;
  const maxLength = preserveAspect
    ? token.length
    : Math.max(16, token.length * (grid === 'hex' ? Math.sqrt(3) / 2 : 1) * 32 - 6) / 32;
  if (!preserveAspect) return { width: maxWidth, length: maxLength };
  const artworkAspect = artworkWidth / artworkHeight;
  const boxAspect = maxWidth / maxLength;
  return artworkAspect >= boxAspect
    ? { width: maxWidth, length: maxWidth / artworkAspect }
    : { width: maxLength * artworkAspect, length: maxLength };
}

function addVehicleArtworkFallback(
  parent: THREE.Group,
  runtime: Runtime,
  board: TacticalBoard,
  token: BoardToken,
  character: Character | undefined,
  tint: THREE.Color,
  sourceUri: string | undefined,
  generation: number,
  targetingOverlay?: { color: THREE.Color; opacity: number; cacheKey: string },
) {
  if (!runtime.running || runtime.generation !== generation) return;
  makeVehicleSideSilhouette(parent, character, tint, token);
  if (targetingOverlay) {
    applyCharacterOverlayTint(parent, targetingOverlay.color, targetingOverlay.opacity, targetingOverlay.cacheKey, 'targetCharacterTint');
  }
  if (!sourceUri) return;
  addTexture(runtime, sourceUri, generation, texture => {
    const image = texture.image as { width?: number; height?: number } | null;
    const aspect = image?.width && image?.height ? image.width / image.height : 1;
    const size = vehicleArtworkDimensions(token, aspect, 1, board.grid, true);
    const surface = new THREE.Mesh(
      new THREE.PlaneGeometry(size.width, size.length),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide, depthWrite: false }),
    );
    surface.rotation.x = -Math.PI / 2;
    surface.position.y = 0.12;
    if (targetingOverlay) {
      applyCharacterOverlayTint(surface, targetingOverlay.color, targetingOverlay.opacity, targetingOverlay.cacheKey, 'targetCharacterTint');
    }
    parent.add(surface);
  });
}

function addVehicleArtworkExtrusion(
  parent: THREE.Group,
  runtime: Runtime,
  board: TacticalBoard,
  token: BoardToken,
  character: Character | undefined,
  primaryColor: string,
  detailColor: string,
  sourceUri: string | undefined,
  generation: number,
  targetingOverlay?: { color: THREE.Color; opacity: number; cacheKey: string },
) {
  const artworkTransform = new THREE.Group();
  artworkTransform.position.set(token.modelOffsetX ?? 0, token.modelOffsetY ?? 0, token.modelOffsetZ ?? 0);
  artworkTransform.rotation.y = -THREE.MathUtils.degToRad(token.artworkRotationY ?? 0);
  parent.add(artworkTransform);
  const fallbackTint = token.artworkModelColor ? colorHex(token.artworkModelColor) : colorHex(primaryColor);
  const fallback = (uri = sourceUri) => addVehicleArtworkFallback(
    artworkTransform, runtime, board, token, character, fallbackTint, uri, generation, targetingOverlay,
  );
  const attach = (
    artwork: { width: number; height: number; pixels: Uint8Array },
    preserveAspect: boolean,
    builtIn?: BuiltInVehicleArt,
  ) => {
    if (!runtime.running || runtime.generation !== generation) return;
    const sampledColor = dominantVisibleArtworkColor(artwork);
    const sideTint = token.artworkModelColor
      ? colorHex(token.artworkModelColor)
      : new THREE.Color(sampledColor ?? fallbackTint.getHex());
    const mask = sampleVehicleArtworkMask(artwork);
    const dimensions = vehicleArtworkDimensions(token, artwork.width, artwork.height, board.grid, preserveAspect);
    const heightMeters = Math.min(
      MAX_VEHICLE_EXTRUSION_HEIGHT_METERS,
      Math.max(MIN_VEHICLE_EXTRUSION_HEIGHT_METERS, token.extrusionHeight ?? DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS),
    );
    // Built-in vehicles take their height from the side-view proportions so tanks stand taller than cars.
    const sideAspect = builtIn ? builtIn.views.side.height / builtIn.views.side.width : 0;
    const height = builtIn
      ? Math.max(0.05, dimensions.length * sideAspect)
      : heightMeters / board.metersPerCell * CELL;
    const smooth = buildSmoothVehicleBody(
      mask, dimensions.width, dimensions.length, height, 0.05,
      builtIn ? { side: builtIn.views.side, front: builtIn.views.front, back: builtIn.views.back } : undefined,
      VEHICLE_LAYER_OVERRIDES[builtInVehicleArtId(character?.vehicle) ?? ''],
    );
    if (smooth) {
      // Rounded body: top art plus side/front/back art projected onto the matching faces, fading at curved corners.
      const group = new THREE.Group();
      const bodyMesh = new THREE.Mesh(smooth.body, new THREE.MeshStandardMaterial({
        color: sideTint, roughness: 0.82, metalness: 0.1, side: THREE.DoubleSide,
      }));
      group.add(bodyMesh);
      const artFor = (view: SmoothBodyView) => {
        if (view === 'top') return artwork;
        if (!builtIn) return null;
        return builtIn.views[view === 'left' || view === 'right' ? 'side' : view];
      };
      (Object.keys(smooth.views) as SmoothBodyView[]).forEach(view => {
        const geometry = smooth.views[view];
        const source = artFor(view);
        if (!geometry || !source) return;
        group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
          map: createArtworkTexture(source), vertexColors: true, transparent: true, alphaTest: 0.05,
          side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        })));
      });
      if (targetingOverlay) {
        applyCharacterOverlayTint(group, targetingOverlay.color, targetingOverlay.opacity, targetingOverlay.cacheKey, 'targetCharacterTint');
      }
      artworkTransform.add(group);
      return;
    }
    const buffers = buildVehicleExtrusionBuffers(mask, dimensions.width, dimensions.length, height);
    if (!buffers) {
      addVehicleArtworkFallback(artworkTransform, runtime, board, token, character, sideTint, sourceUri, generation, targetingOverlay);
      return;
    }
    const texture = createArtworkTexture(artwork);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(buffers.uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
    geometry.addGroup(0, buffers.sideIndexCount, 0);
    geometry.addGroup(buffers.sideIndexCount, buffers.fillIndexCount, 1);
    geometry.addGroup(buffers.sideIndexCount + buffers.fillIndexCount, buffers.topIndexCount, 2);
    geometry.computeVertexNormals();
    const fillMaterial = new THREE.MeshStandardMaterial({
      color: sideTint,
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const sideMaterial = new THREE.MeshStandardMaterial({
      color: sideTint.clone().multiplyScalar(0.72), roughness: 0.78, metalness: 0.12, side: THREE.DoubleSide,
    });
    const topMaterial = new THREE.MeshBasicMaterial({
      map: texture, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide, depthWrite: true,
    });
    const model = new THREE.Mesh(geometry, [sideMaterial, fillMaterial, topMaterial]);
    model.castShadow = false;
    model.receiveShadow = false;
    if (builtIn) {
      // Flat art planes replace the generic colored walls and line up with the roof art.
      sideMaterial.visible = false;
      const planeMaterial = (view: 'front' | 'back' | 'side') => new THREE.MeshBasicMaterial({
        map: createArtworkTexture(builtIn.views[view]), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide,
      });
      const baseY = 0.05, inset = 0.004;
      const addPlane = (view: 'front' | 'back' | 'side', planeWidth: number, x: number, z: number, rotationY: number) => {
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(planeWidth, height), planeMaterial(view));
        plane.position.set(x, baseY + height / 2, z);
        plane.rotation.y = rotationY;
        model.add(plane);
      };
      addPlane('side', dimensions.length, dimensions.width / 2 + inset, 0, Math.PI / 2);
      addPlane('side', dimensions.length, -dimensions.width / 2 - inset, 0, Math.PI / 2);
      addPlane('front', dimensions.width, 0, -dimensions.length / 2 - inset, Math.PI);
      addPlane('back', dimensions.width, 0, dimensions.length / 2 + inset, 0);
    }
    if (targetingOverlay) {
      applyCharacterOverlayTint(model, targetingOverlay.color, targetingOverlay.opacity, targetingOverlay.cacheKey, 'targetCharacterTint');
    }
    artworkTransform.add(model);
  };

  const explicitVehicleArtwork = vehicleArtworkSource(
    token,
    character?.vehicle,
    character?.portrait,
    undefined,
  );
  const artworkUri = explicitVehicleArtwork ?? sourceUri;
  if (artworkUri) {
    void decodeVehicleArtworkDataUriAsync(artworkUri).then(artwork => {
      if (!runtime.running || runtime.generation !== generation) return;
      if (!artwork) { fallback(artworkUri); return; }
      attach(artwork, true);
    }).catch(() => fallback(artworkUri));
  } else {
    const applyDefaultArtwork = () => {
      const primary = colorHex(primaryColor), detail = colorHex(detailColor);
      attach(createDefaultVehicleArtwork(character?.vehicle?.category, primary, detail), false);
    };
    const builtInId = builtInVehicleArtId(character?.vehicle);
    if (!builtInId) { applyDefaultArtwork(); return; }
    void loadBuiltInVehicleArt(builtInId).then(builtIn => {
      if (!runtime.running || runtime.generation !== generation) return;
      if (builtIn) attach(builtIn.views.top, true, builtIn);
      else applyDefaultArtwork();
    });
  }
}

function cellVertices(cell: BoardCell, grid: TacticalBoard['grid']): THREE.Vector3[] {
  const center = cellPoint(cell, grid, CELL);
  if (grid === 'square') {
    return [
      new THREE.Vector3(center.x - 0.5, 0, center.y - 0.5), new THREE.Vector3(center.x + 0.5, 0, center.y - 0.5),
      new THREE.Vector3(center.x + 0.5, 0, center.y + 0.5), new THREE.Vector3(center.x - 0.5, 0, center.y + 0.5),
    ];
  }
  const radius = 1 / Math.sqrt(3);
  return Array.from({ length: 6 }, (_, index) => {
    const angle = (60 * index - 30) * Math.PI / 180;
    return new THREE.Vector3(center.x + radius * Math.cos(angle), 0, center.y + radius * Math.sin(angle));
  });
}

function addCells(
  parent: THREE.Group,
  cells: readonly BoardCell[],
  grid: TacticalBoard['grid'],
  color: string,
  opacity: number,
): THREE.Mesh | null {
  if (!cells.length) return null;
  const positions: number[] = [];
  for (const cell of cells) {
    const corners = cellVertices(cell, grid);
    const center = cellPoint(cell, grid, CELL);
    for (let i = 0; i < corners.length; i++) {
      positions.push(center.x, 0, center.y, corners[i].x, 0, corners[i].z,
        corners[(i + 1) % corners.length].x, 0, corners[(i + 1) % corners.length].z);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: false,
  }));
  mesh.position.y = 0.035;
  parent.add(mesh);
  return mesh;
}

function syncFogBrushOverlay(
  group: THREE.Group,
  cells: readonly BoardCell[],
  grid: TacticalBoard['grid'],
  mode: FogBrushMode | null,
  colors: ReturnType<typeof useColors>,
  fillOpacity = 0.23,
): void {
  for (const child of [...group.children]) {
    child.removeFromParent();
    disposeObject(child);
  }
  if (!mode || !cells.length) return;
  const tint = mode === 'hide' ? colors.destructive : colors.primary;
  addCells(group, cells, grid, tint, fillOpacity);
  const positions: number[] = [];
  for (const cell of cells) {
    const corners = cellVertices(cell, grid);
    for (let index = 0; index < corners.length; index++) {
      const start = corners[index];
      const end = corners[(index + 1) % corners.length];
      positions.push(start.x, start.y, start.z, end.x, end.y, end.z);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const outline = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    color: tint,
    transparent: true,
    opacity: 1,
    depthTest: false,
  }));
  outline.position.y = 0.06;
  outline.renderOrder = 5;
  group.add(outline);
}

function addFilledCells(
  parent: THREE.Group,
  cells: readonly BoardCell[],
  grid: TacticalBoard['grid'],
  color: string,
  opacity: number,
): THREE.Mesh | null {
  if (!cells.length) return null;
  const positions: number[] = [];
  for (const cell of cells) {
    const center = cellPoint(cell, grid, CELL);
    const corners = cellVertices(cell, grid);
    for (let index = 0; index < corners.length; index++) {
      positions.push(center.x, 0, center.y, corners[index].x, 0, corners[index].z,
        corners[(index + 1) % corners.length].x, 0, corners[(index + 1) % corners.length].z);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: false,
  }));
  mesh.position.y = 0.048;
  mesh.renderOrder = 2;
  parent.add(mesh);
  return mesh;
}

function addFogOverlay(
  parent: THREE.Group,
  board: TacticalBoard,
  characters: readonly Character[],
  color: string,
  playerView: boolean,
): void {
  if (board.fogOfWarEnabled !== true) return;
  const state = computeBoardFogState(board, characters);
  const unexplored: BoardCell[] = [];
  const explored: BoardCell[] = [];
  for (const cell of allTacticalBoardCells(board)) {
    const kind = fogCellState(state, cell);
    if (kind === 'unexplored') unexplored.push(cell);
    else if (kind === 'explored') explored.push(cell);
  }
  addFilledCells(parent, unexplored, board.grid, color, playerView ? 1 : 0.34);
  addFilledCells(parent, explored, board.grid, color, playerView ? 0.74 : 0.34);
}

function syncSelectionVisuals(runtime: Runtime, props: Props, color: ReturnType<typeof useColors>) {
  runtime.selectedId = props.selectedId;
  runtime.activeId = props.activeId;
  const selectedColor = colorHex(color.primary);
  const idleColor = colorHex(color.border);
  for (const [characterId, highlight] of runtime.selectionHighlights) {
    const isHighlighted = props.selectedId === characterId || props.activeId === characterId;
    (highlight.footprint.material as THREE.MeshBasicMaterial).color.copy(isHighlighted ? selectedColor : idleColor);
    const outlineMaterial = highlight.outline.material as THREE.LineBasicMaterial;
    outlineMaterial.color.copy(isHighlighted ? selectedColor : idleColor);
    outlineMaterial.transparent = !isHighlighted;
    outlineMaterial.opacity = 0.75;
    outlineMaterial.needsUpdate = true;
  }
  for (const [characterId, material] of runtime.selectionCrewBorders) {
    material.color.copy(props.selectedId === characterId ? selectedColor : idleColor);
  }
}

function syncAimOverlay(runtime: Runtime, props: Props, color: ReturnType<typeof useColors>) {
  const group = runtime.aimOverlayGroup;
  for (const child of [...group.children]) {
    child.removeFromParent();
    disposeObject(child);
  }
  const { board, characters } = props;
  const tokenFor = (id: string | null | undefined) => id
    ? board.tokens.find(token => token.characterId === id)
    : undefined;
  const blastCellsByColor = new Map<string, BoardCell[]>();
  for (const highlight of props.blastZoneCells ?? []) {
    const cells = blastCellsByColor.get(highlight.color) ?? [];
    cells.push(highlight.cell);
    blastCellsByColor.set(highlight.color, cells);
  }
  for (const [tint, cells] of blastCellsByColor) addCells(group, cells, board.grid, tint, 0.24);
  addCells(group, props.movementRangeCells ?? [], board.grid, '#39c96a', 0.16);
  addCells(group, props.pathCells ?? [], board.grid, props.pathColor ?? color.primary, 0.38);
  if (props.movementPoints && props.movementPoints.length > 1) {
    const points = props.movementPoints.map(position => {
      const point = cellPoint(position, board.grid, CELL);
      const elevation = movementSupportElevationAt(position, board.obstacles, board.grid, board.metersPerCell);
      return new THREE.Vector3(point.x, elevation / Math.max(0.01, board.metersPerCell) * CELL + 0.14, point.y);
    });
    const ribbon = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineDashedMaterial({
        color: colorHex(props.pathColor ?? color.primary),
        dashSize: 0.25,
        gapSize: 0.16,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      }),
    );
    ribbon.computeLineDistances();
    ribbon.renderOrder = 30;
    group.add(ribbon);
    const endpoint = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 12, 8),
      new THREE.MeshBasicMaterial({ color: colorHex(props.pathColor ?? color.primary), depthWrite: false }),
    );
    endpoint.position.copy(points[points.length - 1]);
    group.add(endpoint);
  }
  if (props.impact) {
    const impact = cellPoint(props.impact, board.grid, CELL);
    for (const ring of props.rings ?? []) {
      const mesh = new THREE.Mesh(
        new THREE.TorusGeometry(Math.max(0.1, ring.radius), 0.035, 6, 80),
        new THREE.MeshBasicMaterial({ color: ring.color, transparent: true, opacity: 0.7, depthWrite: false }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(impact.x, 0.12, impact.y);
      group.add(mesh);
    }
    const marker = new THREE.Group();
    marker.add(
      new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.6), new THREE.MeshBasicMaterial({ color: color.destructive })),
      new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.03, 0.04), new THREE.MeshBasicMaterial({ color: color.destructive })),
    );
    marker.position.set(impact.x, 0.14, impact.y);
    group.add(marker);
  }
  for (const highlight of props.targetingHighlights ?? []) {
    const token = tokenFor(highlight.characterId);
    if (!token) continue;
    const point = cellPoint(token, board.grid, CELL);
    const tint = highlight.band === 'inRange' ? color.targetInRange
      : highlight.band === 'longRange' ? color.targetLongRange : color.targetUnavailable;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.045, 6, 40),
      new THREE.MeshBasicMaterial({ color: colorHex(tint), transparent: true, opacity: 0.9 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(point.x, 0.13, point.y);
    group.add(ring);
  }
  const characterFor = (id: string | null | undefined) => characters.find(character => character.id === id);
  const addLine = (start: THREE.Vector3, end: THREE.Vector3, lineColor: string, renderOrder: number) => {
    if (start.distanceToSquared(end) < 0.001) return;
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([start, end]),
      new THREE.LineDashedMaterial({
        color: lineColor,
        dashSize: 0.25,
        gapSize: 0.18,
        transparent: true,
        opacity: 0.9,
      }),
    );
    line.computeLineDistances();
    line.renderOrder = renderOrder;
    group.add(line);
  };
  const sightSourceId = props.sightAttackerId ?? props.attackerId;
  const sightTargetId = props.sightDefenderId ?? props.defenderId;
  const sightSource = tokenFor(sightSourceId);
  const sightTarget = tokenFor(sightTargetId);
  if (props.sightlineCells && props.sightlineCells.length > 1 && sightSource && sightTarget) {
    const sourceBounds = runtime.visibleArtBounds.get(sightSource.characterId);
    const targetBounds = runtime.visibleArtBounds.get(sightTarget.characterId);
    if (sourceBounds && targetBounds) {
      const sourcePoint = cellPoint(sightSource, board.grid, CELL);
      const targetPoint = cellPoint(sightTarget, board.grid, CELL);
      const sourceCharacter = characterFor(sightSourceId);
      const targetCharacter = characterFor(sightTargetId);
      const edges = visualAimEdgePoints(
        { x: sourcePoint.x, z: sourcePoint.y },
        { x: targetPoint.x, z: targetPoint.y },
        sourceCharacter?.vehicle ? 0.5 : 0.445,
        targetCharacter?.vehicle ? 0.5 : 0.445,
      );
      addLine(
        new THREE.Vector3(edges.start.x, visualAimHeight(sourceBounds, null), edges.start.z),
        new THREE.Vector3(edges.end.x, visualAimHeight(targetBounds, props.aimedBodyPart), edges.end.z),
        props.sightlineColor ?? color.primary,
        9000,
      );
    }
  }
  const actor = tokenFor(props.attackerId);
  const target = tokenFor(props.defenderId);
  for (const [token, id, tint] of [
    [actor, props.attackerId, color.destructive],
    [target, props.defenderId, color.text],
  ] as const) {
    if (!token || !id) continue;
    const point = cellPoint(token, board.grid, CELL);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.035, 6, 40),
      new THREE.MeshBasicMaterial({ color: colorHex(tint), transparent: true, opacity: 0.95 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(point.x, 0.1, point.y);
    group.add(ring);
  }
  if (actor && target && !props.cinematicCameraActive) {
    const from = cellPoint(actor, board.grid, CELL);
    const to = cellPoint(target, board.grid, CELL);
    addLine(
      new THREE.Vector3(from.x, 0.09, from.y),
      new THREE.Vector3(to.x, 0.09, to.y),
      color.primary,
      9001,
    );
  }
  addBurstCone(group, props.burstCone, color.destructive);
  for (const characterId of props.burstTargetIds ?? []) {
    const token = tokenFor(characterId);
    if (!token) continue;
    const point = cellPoint(token, board.grid, CELL);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.025, 6, 40),
      new THREE.MeshBasicMaterial({ color: colorHex(color.destructive), transparent: true, opacity: 0.85 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(point.x, 0.11, point.y);
    group.add(ring);
  }
  for (const characterId of props.blastTargetIds ?? []) {
    const token = tokenFor(characterId);
    if (!token) continue;
    const point = cellPoint(token, board.grid, CELL);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.82, 0.035, 6, 40),
      new THREE.MeshBasicMaterial({ color: colorHex(color.destructive), transparent: true, opacity: 0.95 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(point.x, 0.13, point.y);
    group.add(ring);
  }
}

function addObstacleHitArea(
  parent: THREE.Group,
  cells: readonly BoardCell[],
  grid: TacticalBoard['grid'],
  obstacleId: string,
) {
  const positions: number[] = [];
  for (const cell of cells) {
    const corners = cellVertices(cell, grid);
    const center = cellPoint(cell, grid, CELL);
    for (let index = 0; index < corners.length; index++) {
      positions.push(
        center.x, 0, center.y,
        corners[index].x, 0, corners[index].z,
        corners[(index + 1) % corners.length].x, 0, corners[(index + 1) % corners.length].z,
      );
    }
  }
  if (!positions.length) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  const hitArea = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false,
  }));
  hitArea.position.y = 0.075;
  hitArea.userData.boardHit = { kind: 'obstacle', id: obstacleId } satisfies BoardHit;
  hitArea.userData.boardHitRole = 'obstacle-footprint';
  parent.add(hitArea);
}

function addBurstCone(parent: THREE.Group, cone: BoardBurstCone | null | undefined, color: string) {
  if (!cone) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    cone.apex.x, 0, cone.apex.y,
    cone.baseLeft.x, 0, cone.baseLeft.y,
    cone.baseRight.x, 0, cone.baseRight.y,
  ], 3));
  geometry.setIndex([0, 1, 2]);
  geometry.computeVertexNormals();
  const fill = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false,
  }));
  fill.position.y = 0.04;
  parent.add(fill);

  const outlineGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(cone.apex.x, 0, cone.apex.y),
    new THREE.Vector3(cone.baseLeft.x, 0, cone.baseLeft.y),
    new THREE.Vector3(cone.baseRight.x, 0, cone.baseRight.y),
  ]);
  const outline = new THREE.LineLoop(outlineGeometry, new THREE.LineBasicMaterial({
    color, transparent: true, opacity: 0.9,
  }));
  outline.position.y = 0.045;
  parent.add(outline);
}

function addBoardGrid(parent: THREE.Group, board: TacticalBoard, fallbackColor: string) {
  const isHex = board.grid === 'hex';
  const segmentCount = isHex ? board.columns * board.rows * 3 : board.columns + board.rows + 2;
  const vertices = new Float32Array(segmentCount * 18);
  const halfThickness = ((board.gridLineWidth ?? DEFAULT_TACTICAL_GRID_LINE_WIDTH) * 0.02) / 2;
  let offset = 0;
  const addSegment = (x1: number, z1: number, x2: number, z2: number) => {
    const length = Math.hypot(x2 - x1, z2 - z1) || 1;
    const px = (z2 - z1) / length * halfThickness;
    const pz = -(x2 - x1) / length * halfThickness;
    const y = 0.015;
    vertices.set([
      x1 + px, y, z1 + pz,
      x1 - px, y, z1 - pz,
      x2 + px, y, z2 + pz,
      x2 + px, y, z2 + pz,
      x1 - px, y, z1 - pz,
      x2 - px, y, z2 - pz,
    ], offset);
    offset += 18;
  };
  if (!isHex) {
    for (let column = 0; column <= board.columns; column++) {
      addSegment(column - 0.5, -0.5, column - 0.5, board.rows - 0.5);
    }
    for (let row = 0; row <= board.rows; row++) {
      addSegment(-0.5, row - 0.5, board.columns - 0.5, row - 0.5);
    }
  } else {
    const radius = 1 / Math.sqrt(3);
    for (let row = 0; row < board.rows; row++) for (let column = 0; column < board.columns; column++) {
      const center = cellPoint({ q: column - Math.floor(row / 2), r: row }, 'hex', CELL);
      const cx = center.x, cz = center.y;
      for (let edge = 0; edge < 3; edge++) {
        const a = (60 * edge - 30) * Math.PI / 180;
        const b = (60 * (edge + 1) - 30) * Math.PI / 180;
        addSegment(cx + radius * Math.cos(a), cz + radius * Math.sin(a), cx + radius * Math.cos(b), cz + radius * Math.sin(b));
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  const gridLines = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color: board.gridLineColor ?? fallbackColor,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    side: THREE.DoubleSide,
  }));
  // Render the translucent floor grid before transparent standee sprites.
  gridLines.renderOrder = -1;
  parent.add(gridLines);
}

function addBoardBoundary(parent: THREE.Group, board: TacticalBoard, fallbackColor: string) {
  const edges = new Map<string, { start: THREE.Vector3; end: THREE.Vector3; count: number }>();
  const pointKey = (point: THREE.Vector3) => `${point.x.toFixed(4)},${point.z.toFixed(4)}`;
  for (let row = 0; row < board.rows; row++) {
    const rowOffset = board.grid === 'hex' ? Math.floor(row / 2) : 0;
    for (let column = 0; column < board.columns; column++) {
      const cell = { q: column - rowOffset, r: row };
      const corners = cellVertices(cell, board.grid);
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

  const boundaryEdges = [...edges.values()].filter(edge => edge.count === 1);
  if (!boundaryEdges.length) return;
  const halfThickness = Math.max(
    0.0125,
    ((board.gridLineWidth ?? DEFAULT_TACTICAL_GRID_LINE_WIDTH) * 0.02) / 2,
  );
  const positions: number[] = [];
  for (const { start, end } of boundaryEdges) {
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const length = Math.hypot(dx, dz) || 1;
    const px = dz / length * halfThickness;
    const pz = -dx / length * halfThickness;
    const y = 0.02;
    positions.push(
      start.x + px, y, start.z + pz,
      start.x - px, y, start.z - pz,
      end.x + px, y, end.z + pz,
      end.x + px, y, end.z + pz,
      start.x - px, y, start.z - pz,
      end.x - px, y, end.z - pz,
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const boundary = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color: board.gridLineColor ?? fallbackColor,
    transparent: true,
    opacity: 0.78,
    depthTest: false,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  }));
  boundary.renderOrder = 1000;
  parent.add(boundary);
}

function makeVehicleSideSilhouette(parent: THREE.Group, character: Character | undefined, tint: THREE.Color, token: BoardToken) {
  const category = character?.vehicle?.category ?? 'car';
  const body = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.9, metalness: 0.05 });
  const detail = new THREE.MeshStandardMaterial({ color: tint.clone().multiplyScalar(0.68), roughness: 1 });
  const wheels = new THREE.MeshStandardMaterial({ color: tint.clone().multiplyScalar(0.38), roughness: 1 });
  const silhouette = new THREE.Group();
  const box = (width: number, height: number, length: number, y: number, z: number, material = body) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, length), material);
    mesh.position.set(0, y, z);
    silhouette.add(mesh);
  };
  const wheel = (x: number, z: number, radius = 0.16) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.16, 10), wheels);
    mesh.rotation.z = Math.PI / 2;
    mesh.position.set(x, radius, z);
    silhouette.add(mesh);
  };
  const roadWheels = (count = 2, radius = 0.16) => {
    for (const x of [-0.42, 0.42]) {
      for (let i = 0; i < count; i++) {
        const z = count === 1 ? 0 : -0.5 + (i / (count - 1));
        wheel(x, z, radius);
      }
    }
  };

  if (category === 'motorcycle') {
    wheel(0, -0.52, 0.24); wheel(0, 0.52, 0.24);
    box(0.12, 0.12, 0.7, 0.36, 0);
    box(0.36, 0.12, 0.25, 0.62, -0.08, detail);
    box(0.42, 0.08, 0.08, 0.68, 0.42, detail);
  } else if (category === 'aircraft') {
    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.65, 8), body);
    fuselage.rotation.x = Math.PI / 2;
    fuselage.position.y = 0.42;
    silhouette.add(fuselage);
    box(1.8, 0.09, 0.42, 0.36, 0.08);
    box(0.72, 0.08, 0.26, 0.38, -0.6, detail);
    box(0.72, 0.08, 0.2, 0.38, 0.66, detail);
    box(0.12, 0.36, 0.1, 0.62, 0.03, detail);
  } else if (category === 'boat') {
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.5, 1.6, 6), body);
    hull.rotation.x = Math.PI / 2;
    hull.position.y = 0.22;
    silhouette.add(hull);
    box(0.68, 0.22, 0.58, 0.46, -0.08, detail);
    box(0.42, 0.38, 0.4, 0.72, -0.05);
  } else if (category === 'tank' || category === 'apc' || category === 'artillery') {
    box(0.92, 0.3, 1.52, 0.35, 0);
    box(0.18, 0.25, 1.42, 0.25, 0, wheels);
    // Tracks sit just outside the chassis to keep the vehicle silhouette visible at small sizes.
    for (const x of [-0.52, 0.52]) {
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 1.55), wheels);
      track.position.set(x, 0.22, 0);
      silhouette.add(track);
    }
    if (category === 'tank') {
      box(0.58, 0.3, 0.66, 0.62, -0.02, detail);
      box(0.09, 0.1, 0.72, 0.68, 0.57, body);
    } else if (category === 'artillery') {
      box(0.6, 0.18, 0.6, 0.57, -0.1, detail);
      box(0.1, 0.12, 1.05, 0.75, 0.42, body);
    } else {
      box(0.72, 0.42, 0.98, 0.68, 0, detail);
    }
  } else if (category === 'trailer') {
    box(0.86, 0.68, 1.35, 0.63, -0.02);
    box(0.22, 0.08, 0.3, 0.26, 0.78, detail);
    roadWheels(2, 0.18);
  } else {
    const truck = category === 'truck';
    box(truck ? 0.94 : 0.84, 0.28, truck ? 1.7 : 1.35, 0.34, 0);
    box(truck ? 0.76 : 0.62, 0.42, truck ? 0.62 : 0.68, 0.64, truck ? 0.45 : 0.05, detail);
    if (truck) box(0.8, 0.42, 0.82, 0.63, -0.45);
    roadWheels(truck ? 3 : 2);
  }

  // Saved vehicle dimensions control only the displayed silhouette, not occupancy.
  silhouette.scale.set(Math.max(0.6, token.width * 0.82), 1, Math.max(0.6, token.length * 0.72));
  parent.add(silhouette);
}

function makeFallbackStandee(parent: THREE.Group, character: Character | undefined, tint: THREE.Color, token: BoardToken) {
  const material = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.82, metalness: character?.vehicle ? 0.2 : 0 });
  if (character?.vehicle) {
    makeVehicleSideSilhouette(parent, character, tint, token);
    return;
  }
  const standee = new THREE.Group();
  const race = (character?.race ?? '').toLowerCase();
  if (/dog|wolf|beast|animal|brahmin|rat|radscorpion|deathclaw/.test(race)) {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.3, 0.34), material);
    body.position.y = 0.28; standee.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 6), material);
    head.position.set(0, 0.36, 0.28); standee.add(head);
    for (const x of [-0.21, 0.21]) for (const z of [-0.1, 0.1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.28, 5), material);
      leg.position.set(x, 0.14, z); standee.add(leg);
    }
  } else {
    const height = /super.?mutant|behemoth/.test(race) ? 1.35 : 1;
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.25, 0.58 * height, 8), material);
    torso.position.y = 0.39 * height; standee.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2 * height, 8, 6), material);
    head.position.y = 0.82 * height; standee.add(head);
    for (const x of [-0.15, 0.15]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.08, 0.34 * height, 6), material);
      leg.position.set(x, 0.17 * height, 0); standee.add(leg);
    }
  }
  standee.scale.set(Math.max(0.6, token.width * 0.82), 1, Math.max(0.6, token.length * 0.72));
  parent.add(standee);
}

function makePreviewFacingArrow(
  parent: THREE.Group,
  baseTint: string,
  position: { y: number; z: number },
  scale = 1,
) {
  const baseColor = new THREE.Color(baseTint);
  const luminance = baseColor.r * 0.2126 + baseColor.g * 0.7152 + baseColor.b * 0.0722;
  const arrowMaterial = new THREE.MeshBasicMaterial({
    color: luminance > 0.42 ? 0x2b2009 : 0xffd36a,
    depthTest: false,
  });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022 * scale, 0.022 * scale, 0.28 * scale, 8), arrowMaterial);
  shaft.rotation.x = -Math.PI / 2;
  shaft.position.set(0, position.y, position.z - 0.15 * scale);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.078 * scale, 0.14 * scale, 7), arrowMaterial);
  head.rotation.x = -Math.PI / 2;
  head.position.set(0, position.y, position.z - 0.32 * scale);
  for (const part of [shaft, head]) {
    part.renderOrder = 2;
    part.castShadow = false;
    part.receiveShadow = false;
  }
  parent.add(shaft, head);
}

function makeBaseFacingTriangle(parent: THREE.Group, indicatorColor: string, topY: number, scale = 1) {
  const material = new THREE.MeshBasicMaterial({
    color: indicatorColor,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const tipZ = -0.445 * scale;
  const rearZ = -0.2 * scale;
  const halfWidth = 0.1 * scale;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -halfWidth, 0, rearZ,
    halfWidth, 0, rearZ,
    0, 0, tipZ,
  ], 3));
  geometry.computeVertexNormals();
  const triangle = new THREE.Mesh(geometry, material);
  triangle.position.y = topY + 0.002;
  triangle.renderOrder = 2;
  triangle.castShadow = false;
  triangle.receiveShadow = false;
  parent.add(triangle);
}

function transformedModel(model: THREE.Object3D, token: BoardToken, bounds: THREE.Box3) {
  const size = bounds.getSize(new THREE.Vector3());
  const maxSide = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(maxSide) || maxSide <= 0) throw new Error('The model has invalid dimensions.');
  const desired = Math.min(8, Math.max(0.4, Math.max(token.width, token.length) * 0.9));
  const scale = desired / maxSide * (token.modelScale ?? 1);
  model.scale.setScalar(scale);
  const center = bounds.getCenter(new THREE.Vector3());
  model.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
  const transform = new THREE.Group();
  transform.position.set(
    token.modelOffsetX ?? 0,
    size.y * scale / 2 + (token.modelOffsetY ?? 0),
    token.modelOffsetZ ?? 0,
  );
  transform.rotation.set(
    THREE.MathUtils.degToRad(token.modelRotationX ?? 0),
    THREE.MathUtils.degToRad(token.modelRotationY ?? 0),
    THREE.MathUtils.degToRad(token.modelRotationZ ?? 0),
  );
  transform.add(model);
  return transform;
}

const modelCacheKey = (format: 'glb' | 'stl', uri: string) => `${format}:${uri}`;

class EmbeddedGlbTextureLoader extends THREE.Loader {
  load(
    uri: string,
    onLoad?: (texture: THREE.Texture) => void,
    onProgress?: (event: ProgressEvent) => void,
    onError?: (error: unknown) => void,
  ): THREE.Texture {
    const texture = new THREE.Texture();
    void localTextureUri(uri).then(localUri => {
      new TextureLoader(this.manager).load(localUri, loaded => {
        texture.image = loaded.image;
        if ((loaded as THREE.Texture & { isDataTexture?: boolean }).isDataTexture) {
          (texture as THREE.Texture & { isDataTexture?: boolean }).isDataTexture = true;
        }
        texture.needsUpdate = true;
        onLoad?.(texture);
      }, onProgress, onError);
    }).catch(error => onError?.(error));
    return texture;
  }
}

function getModelTemplate(
  runtime: Runtime,
  modelDataUri: string,
  modelFormat: 'glb' | 'stl',
): Promise<ModelTemplate> {
  const key = modelCacheKey(modelFormat, modelDataUri);
  const cached = runtime.modelCache.get(key);
  if (cached) return cached;

  const templatePromise = new Promise<ModelTemplate>((resolve, reject) => {
    try {
      if (!isBoardModel(modelDataUri, modelFormat)) throw new Error('Invalid saved model.');
      const bytes = decodeModelDataUri(modelDataUri);
      validateModelBytes(bytes, modelFormat);
      if (modelFormat === 'stl') {
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        const geometry = new STLLoader().parse(buffer);
        geometry.computeVertexNormals();
        geometry.computeBoundingBox();
        if (!geometry.boundingBox || geometry.boundingBox.isEmpty()) {
          geometry.dispose();
          throw new Error('The model has no visible geometry.');
        }
        resolve({
          object: new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
            color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide,
          })),
          bounds: geometry.boundingBox.clone(),
        });
        return;
      }

      const manager = new THREE.LoadingManager();
      if (Platform.OS !== 'web') {
        manager.addHandler(/^data:image\/(?:png|jpeg|webp);base64,/i, new EmbeddedGlbTextureLoader(manager));
      }
      const loader = new GLTFLoader(manager);
      loader.register(parser => ({
        name: 'EXT_texture_webp',
        loadTexture: (textureIndex: number) => {
          const texture = parser.json.textures[textureIndex];
          const sourceIndex = texture?.extensions?.EXT_texture_webp?.source;
          if (!Number.isInteger(sourceIndex)) return null;
          const source = parser.json.images[sourceIndex];
          const handler = source?.uri ? manager.getHandler(source.uri) : null;
          return parser.loadTextureImage(textureIndex, sourceIndex, handler ?? parser.textureLoader);
        },
      }));
      void sanitizedGlbArrayBufferAsync(bytes).then(arrayBuffer => {
        loader.parse(arrayBuffer, '', gltf => {
          const object = gltf.scene;
          object.traverse(node => {
            const mesh = node as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            materials.forEach(material => { material.needsUpdate = true; });
          });
          object.updateMatrixWorld(true);
          const bounds = new THREE.Box3().setFromObject(object);
          if (bounds.isEmpty()) {
            disposeObject(object);
            reject(new Error('The model has no visible geometry.'));
            return;
          }
          resolve({ object, bounds });
        }, error => reject(error ?? new Error('Could not parse the model.')));
      }).catch(reject);
    } catch (error) {
      reject(error);
    }
  });

  const entry: { promise?: Promise<ModelTemplate> } = {};
  const cachedPromise = templatePromise.catch(error => {
    if (runtime.modelCache.get(key) === entry.promise) runtime.modelCache.delete(key);
    throw error;
  });
  entry.promise = cachedPromise;
  runtime.modelCache.set(key, cachedPromise);
  return cachedPromise;
}

function pruneModelCache(runtime: Runtime, board: TacticalBoard, obstacleLibrary: ObstacleLibrary) {
  const neededKeys = new Set([
    ...board.tokens
    .filter(token => token.modelDataUri && token.modelFormat)
    .map(token => modelCacheKey(token.modelFormat!, token.modelDataUri!)),
    ...board.obstacles.flatMap(obstacle => {
      const item = obstacleLibraryItemFor(obstacle, obstacleLibrary);
      const models: string[] = [];
      if (item?.modelDataUri && item.modelFormat) models.push(modelCacheKey(item.modelFormat, item.modelDataUri));
      const roof = item?.building;
      if (roof?.roofModelDataUri && roof.roofModelFormat) {
        models.push(modelCacheKey(roof.roofModelFormat, roof.roofModelDataUri));
      }
      return models;
    }),
  ]);
  for (const [key, templatePromise] of runtime.modelCache) {
    if (neededKeys.has(key)) continue;
    runtime.modelCache.delete(key);
    void templatePromise.then(template => disposeObject(template.object)).catch(() => undefined);
  }
}

function disposeCachedModels(runtime: Runtime) {
  for (const templatePromise of runtime.modelCache.values()) {
    void templatePromise.then(template => disposeObject(template.object)).catch(() => undefined);
  }
  runtime.modelCache.clear();
}

function cloneModelTemplate(template: ModelTemplate, modelFormat: 'glb' | 'stl', token: BoardToken, tint: THREE.Color) {
  const model = template.object.clone(true);
  model.traverse(node => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const cloneMaterial = (material: THREE.Material) => {
      const cloned = material.clone();
      // Translucent model surfaces must not leave opaque depth behind them;
      // otherwise status bars for other tokens disappear through GLB alpha.
      if (cloned.transparent) cloned.depthWrite = false;
      if (modelFormat === 'stl' && cloned instanceof THREE.MeshStandardMaterial) {
        cloned.color.copy(token.modelColor ? colorHex(token.modelColor) : tint);
      }
      return cloned;
    };
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(cloneMaterial)
      : cloneMaterial(mesh.material);
  });
  return model;
}

function modelAppearanceKey(
  modelFormat: 'glb' | 'stl',
  token: BoardToken,
  tint: THREE.Color,
  overlay?: { color: THREE.Color; opacity: number; cacheKey: string },
  deadTint?: THREE.Color,
) {
  return JSON.stringify({
    modelFormat,
    modelColor: modelFormat === 'stl' ? token.modelColor ?? tint.getHexString() : undefined,
    overlay: overlay
      ? { color: overlay.color.getHexString(), opacity: overlay.opacity, cacheKey: overlay.cacheKey }
      : deadTint
        ? { color: deadTint.getHexString(), opacity: 0.3, cacheKey: 'dead-red-overlay-30' }
        : null,
  });
}

function recordModelClone() {
  const runtimeGlobals = globalThis as typeof globalThis & { __DEV__?: boolean; __falloutPnp3dModelCloneCount?: number };
  if (Platform.OS !== 'web' || !runtimeGlobals.__DEV__) return;
  runtimeGlobals.__falloutPnp3dModelCloneCount = (runtimeGlobals.__falloutPnp3dModelCloneCount ?? 0) + 1;
}

function recordSceneBuild() {
  const runtimeGlobals = globalThis as typeof globalThis & { __DEV__?: boolean; __falloutPnp3dSceneBuildCount?: number };
  if (Platform.OS !== 'web' || !runtimeGlobals.__DEV__) return;
  runtimeGlobals.__falloutPnp3dSceneBuildCount = (runtimeGlobals.__falloutPnp3dSceneBuildCount ?? 0) + 1;
}

function installModel(
  parent: THREE.Group,
  token: BoardToken,
  characterId: string,
  appearanceKey: string,
  reusableInstances: Map<string, {
    appearanceKey: string;
    modelDataUri: string;
    model: THREE.Object3D;
    bounds: THREE.Box3;
  }>,
  generation: number,
  runtime: Runtime,
  tint: THREE.Color,
  fallback: () => void,
  onInstalled?: (model: THREE.Object3D) => void,
) {
  if (!token.modelDataUri || !token.modelFormat) return fallback();
  const modelDataUri = token.modelDataUri;
  const modelFormat = token.modelFormat;
  const reusable = reusableInstances.get(characterId);
  reusableInstances.delete(characterId);
  const canReuse = reusable?.appearanceKey === appearanceKey && reusable.modelDataUri === modelDataUri;
  if (reusable && !canReuse) disposeModelInstance(reusable.model);
  void getModelTemplate(runtime, modelDataUri, modelFormat).then(template => {
    if (!runtime.running || runtime.generation !== generation) {
      if (canReuse) disposeModelInstance(reusable.model);
      return;
    }
    const isReusable = canReuse;
    const model = isReusable ? reusable.model : cloneModelTemplate(template, modelFormat, token, tint);
    if (!isReusable) recordModelClone();
    const bounds = isReusable ? reusable.bounds : template.bounds;
    const transformed = transformedModel(model, token, bounds);
    transformed.userData.sharedModelResources = true;
    if (!runtime.running || runtime.generation !== generation) {
      disposeObject(transformed);
      return;
    }
    runtime.modelInstances.set(characterId, { appearanceKey, modelDataUri, model, bounds });
    parent.add(transformed);
    onInstalled?.(transformed);
  }).catch(() => {
    if (runtime.running && runtime.generation === generation) fallback();
  });
}

function applyCharacterOverlayTint(
  root: THREE.Object3D,
  tint: THREE.Color,
  opacity: number,
  cacheKey: string,
  userDataKey = 'characterOverlayTint',
) {
  const rgb = `${tint.r.toFixed(5)}, ${tint.g.toFixed(5)}, ${tint.b.toFixed(5)}`;
  root.traverse(object => {
    const mesh = object as THREE.Mesh;
    const sprite = object as THREE.Sprite;
    if (!mesh.isMesh && !sprite.isSprite) return;
    const materials = mesh.isMesh
      ? Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      : [sprite.material];
    for (const material of materials) {
      if (material.userData[userDataKey]) continue;
      material.userData[userDataKey] = true;
      const originalCompile = material.onBeforeCompile.bind(material);
      material.onBeforeCompile = (shader, renderer) => {
        originalCompile(shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(${rgb}), ${opacity});`,
        );
      };
      const originalCacheKey = material.customProgramCacheKey.bind(material);
      material.customProgramCacheKey = () => `${originalCacheKey()}|${cacheKey}`;
      material.needsUpdate = true;
    }
  });
}

function applyDeadCharacterTint(root: THREE.Object3D, red: THREE.Color) {
  applyCharacterOverlayTint(root, red, 0.3, 'dead-red-overlay-30', 'deadCharacterTint');
}

function createNativeCombatStatusBadge(
  badge: CombatStatusBadge,
  palette: CombatStatusBadgePalette,
  size: number,
): THREE.Group {
  const group = new THREE.Group();
  const green = '#54a960';
  const white = '#ffffff';
  const black = '#151515';
  const red = palette.destructive;
  const background = badge.kind === 'broken-limb' || badge.kind === 'withdrawal'
    ? red
    : badge.kind === 'chem' || badge.kind === 'drunk' || badge.kind === 'gas-mask'
      ? green
      : badge.kind === 'unconscious'
        ? palette.warning
        : white;
  const material = (value: string) => new THREE.MeshBasicMaterial({
    color: colorHex(value),
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
  });
  const mapPoint = (x: number, y: number) => new THREE.Vector2((x - 16) * size / 32, (16 - y) * size / 32);
  const polygon = (points: number[][], fill: string, z = 0.01) => {
    const shape = new THREE.Shape();
    points.forEach(([x, y], index) => {
      const point = mapPoint(x, y);
      if (index === 0) shape.moveTo(point.x, point.y);
      else shape.lineTo(point.x, point.y);
    });
    shape.closePath();
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), material(fill));
    mesh.position.z = z;
    mesh.renderOrder = 10003;
    group.add(mesh);
  };
  const circle = (x: number, y: number, radius: number, fill: string, z = 0.012) => {
    const center = mapPoint(x, y);
    const mesh = new THREE.Mesh(
      new THREE.CircleGeometry(radius * size / 32, 16),
      material(fill),
    );
    mesh.position.set(center.x, center.y, z);
    mesh.renderOrder = 10003;
    group.add(mesh);
  };
  const line = (points: number[][], stroke: string, z = 0.014) => {
    const geometry = new THREE.BufferGeometry().setFromPoints(
      points.map(([x, y]) => {
        const point = mapPoint(x, y);
        return new THREE.Vector3(point.x, point.y, z);
      }),
    );
    const strokeLine = new THREE.Line(geometry, new THREE.LineBasicMaterial({
      color: colorHex(stroke),
      depthTest: false,
      depthWrite: false,
    }));
    strokeLine.renderOrder = 10004;
    group.add(strokeLine);
  };
  const backgroundMesh = new THREE.Mesh(new THREE.CircleGeometry(size / 2, 28), material(background));
  backgroundMesh.renderOrder = 10001;
  group.add(backgroundMesh);
  const ringPoints = Array.from({ length: 33 }, (_, index) => {
    const angle = index / 32 * Math.PI * 2;
    return new THREE.Vector3(Math.cos(angle) * size * 0.48, Math.sin(angle) * size * 0.48, 0.004);
  });
  const ring = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(ringPoints),
    new THREE.LineBasicMaterial({ color: colorHex(palette.border), depthTest: false, depthWrite: false }),
  );
  ring.renderOrder = 10002;
  group.add(ring);

  switch (badge.kind) {
    case 'crouching':
      break;
    case 'prone':
      break;
    case 'broken-limb':
      break;
    case 'chem':
      break;
    case 'withdrawal':
      break;
    case 'gas-mask':
      break;
    case 'drunk':
      polygon([[13, 5], [19, 5], [19, 10], [21, 12], [21, 24], [19, 27], [13, 27], [11, 24], [11, 12], [13, 10]], white);
      polygon([[13, 15], [19, 15], [19, 17], [13, 17]], green);
      line([[14, 5], [18, 5]], white);
      break;
    case 'unconscious': {
      const segments: Record<string, string[]> = {
        '0': ['a', 'b', 'c', 'd', 'e', 'f'],
        '1': ['b', 'c'],
        '2': ['a', 'b', 'g', 'e', 'd'],
        '3': ['a', 'b', 'g', 'c', 'd'],
        '4': ['f', 'g', 'b', 'c'],
        '5': ['a', 'f', 'g', 'c', 'd'],
        '6': ['a', 'f', 'g', 'e', 'c', 'd'],
        '7': ['a', 'b', 'c'],
        '8': ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
        '9': ['a', 'b', 'c', 'd', 'f', 'g'],
      };
      const polygons: Record<string, number[][]> = {
        a: [[1, 0], [6, 0], [5, 1], [2, 1]],
        g: [[2, 6], [5, 6], [6, 7], [5, 8], [2, 8], [1, 7]],
        d: [[2, 12], [5, 12], [6, 13], [1, 13]],
        f: [[0, 1], [1, 2], [1, 5], [0, 6], [-1, 5], [-1, 2]],
        b: [[6, 1], [7, 2], [7, 5], [6, 6], [5, 5], [5, 2]],
        e: [[0, 7], [1, 8], [1, 11], [0, 12], [-1, 11], [-1, 8]],
        c: [[6, 7], [7, 8], [7, 11], [6, 12], [5, 11], [5, 8]],
      };
      const digits = String(Math.max(0, Math.min(99, Math.floor(badge.count ?? 0))));
      const digitWidth = digits.length === 1 ? 10 : 7;
      const startX = digits.length === 1 ? 11 : 9;
      [...digits].forEach((digit, digitIndex) => {
        const offsetX = startX + digitIndex * digitWidth;
        for (const segment of segments[digit] ?? []) {
          polygon(polygons[segment].map(([x, y]) => [x + offsetX, y + 9]), palette.warningForeground);
        }
      });
      break;
    }
  }
  return group;
}

function addObstacleArtworkFallback(
  parent: THREE.Group,
  runtime: Runtime,
  board: TacticalBoard,
  obstacle: BoardObstacle,
  sourceUri: string | undefined,
  generation: number,
) {
  if (!runtime.running || runtime.generation !== generation) return;
  if (!sourceUri) return;
  addTexture(runtime, sourceUri, generation, texture => {
    const image = texture.image as { width?: number; height?: number } | null;
    const aspect = image?.width && image?.height ? image.width / image.height : 1;
    if (obstacle.displayMode === 'vertical') {
      const edge = obstacleWallEdgeSegment(obstacle, board.grid, CELL);
      const wallHeight = edge.length / Math.max(0.01, aspect);
      const surface = new THREE.Mesh(
        new THREE.PlaneGeometry(edge.length, wallHeight),
        new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide }),
      );
      surface.position.y = wallHeight / 2;
      parent.add(surface);
      return;
    }
    const size = vehicleArtworkDimensions(obstacle, aspect, 1, board.grid, true);
    const surface = new THREE.Mesh(
      new THREE.PlaneGeometry(size.width, size.length),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide, depthWrite: false }),
    );
    surface.rotation.x = -Math.PI / 2;
    surface.position.y = 0.06;
    parent.add(surface);
  });
}

function addObstacleArtworkExtrusion(
  parent: THREE.Group,
  runtime: Runtime,
  board: TacticalBoard,
  obstacle: BoardObstacle,
  sourceUri: string | undefined,
  generation: number,
  tint: string,
) {
  const fallback = () => addObstacleArtworkFallback(parent, runtime, board, obstacle, sourceUri, generation);
  if (!sourceUri) return fallback();
  void Promise.resolve().then(() => decodeVehicleArtworkDataUri(sourceUri)).then(artwork => {
    if (!runtime.running || runtime.generation !== generation) return;
    if (!artwork) return fallback();
    const mask = sampleVehicleArtworkMask(artwork);
    const hasSolid = mask.pixels.some(pixel => pixel > 0);
    const hasTransparent = mask.pixels.some(pixel => pixel === 0);
    if (!hasSolid || !hasTransparent) return fallback();
    if (obstacle.displayMode === 'vertical') {
      const edge = obstacleWallEdgeSegment(obstacle, board.grid, CELL);
      const wallHeight = edge.length * artwork.height / artwork.width;
      const meters = Math.min(
        MAX_OBSTACLE_THICKNESS_METERS,
        Math.max(MIN_OBSTACLE_THICKNESS_METERS, obstacle.thickness ?? DEFAULT_OBSTACLE_THICKNESS_METERS),
      );
      const thickness = meters / board.metersPerCell * CELL;
      const buffers = buildVehicleExtrusionBuffers(
        mask, edge.length, wallHeight, thickness, -thickness / 2, true,
      );
      if (!buffers) return fallback();
      const texture = createArtworkTexture(artwork);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(buffers.uvs, 2));
      geometry.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
      geometry.addGroup(0, buffers.sideIndexCount, 0);
      geometry.addGroup(buffers.sideIndexCount, buffers.fillIndexCount, 1);
      geometry.addGroup(buffers.sideIndexCount + buffers.fillIndexCount, buffers.topIndexCount, 2);
      geometry.computeVertexNormals();
      const fillColor = dominantVisibleArtworkColor(artwork) ?? tint;
      const model = new THREE.Mesh(geometry, [
        new THREE.MeshStandardMaterial({ color: fillColor, roughness: 0.9, side: THREE.DoubleSide }),
        new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide }),
        new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide }),
      ]);
      model.rotation.x = -Math.PI / 2;
      model.position.y = wallHeight / 2;
      model.castShadow = false;
      model.receiveShadow = false;
      parent.add(model);
      return;
    }
    const dimensions = vehicleArtworkDimensions(obstacle, artwork.width, artwork.height, board.grid, true);
    const meters = Math.min(
      MAX_OBSTACLE_EXTRUSION_HEIGHT_METERS,
      Math.max(MIN_OBSTACLE_EXTRUSION_HEIGHT_METERS, obstacle.extrusionHeight ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS),
    );
    const height = meters / board.metersPerCell * CELL;
    const buffers = buildVehicleExtrusionBuffers(mask, dimensions.width, dimensions.length, height, 0);
    if (!buffers) return fallback();
    const texture = createArtworkTexture(artwork);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(buffers.uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(buffers.indices, 1));
    geometry.addGroup(0, buffers.sideIndexCount, 0);
    geometry.addGroup(buffers.sideIndexCount, buffers.fillIndexCount, 1);
    geometry.addGroup(buffers.sideIndexCount + buffers.fillIndexCount, buffers.topIndexCount, 2);
    geometry.computeVertexNormals();
    const fillColor = dominantVisibleArtworkColor(artwork) ?? tint;
    const model = new THREE.Mesh(geometry, [
      new THREE.MeshStandardMaterial({
        color: fillColor,
        roughness: 0.9,
        side: THREE.DoubleSide,
      }),
      new THREE.MeshStandardMaterial({
        color: fillColor,
        roughness: 0.9,
        side: THREE.DoubleSide,
      }),
      new THREE.MeshBasicMaterial({ map: texture, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide, depthWrite: true }),
    ]);
    model.castShadow = false;
    model.receiveShadow = false;
    parent.add(model);
  }).catch(fallback);
}

function installObstacleStl(
  parent: THREE.Group,
  runtime: Runtime,
  board: TacticalBoard,
  obstacle: BoardObstacle,
  modelUri: string,
  generation: number,
  tint: string,
): boolean {
  try {
    if (!isBoardModel(modelUri, 'stl')) return false;
    const bytes = decodeModelDataUri(modelUri);
    validateModelBytes(bytes, 'stl');
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const geometry = new STLLoader().parse(buffer);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    if (!bounds) { geometry.dispose(); return false; }
    const size = bounds.getSize(new THREE.Vector3());
    if ([size.x, size.y, size.z].some(value => !Number.isFinite(value) || value <= 0)) {
      geometry.dispose();
      return false;
    }
    const targetHeight = (obstacle.extrusionHeight ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS)
      / board.metersPerCell * CELL;
    const scale = Math.min(obstacle.width / size.x, targetHeight / size.y, obstacle.length / size.z);
    if (!Number.isFinite(scale) || scale <= 0) { geometry.dispose(); return false; }
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
      color: tint, roughness: 0.88, metalness: 0.04, side: THREE.DoubleSide,
    }));
    mesh.scale.setScalar(scale);
    mesh.position.set(
      -(bounds.min.x + bounds.max.x) * 0.5 * scale,
      -bounds.min.y * scale,
      -(bounds.min.z + bounds.max.z) * 0.5 * scale,
    );
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    if (!runtime.running || runtime.generation !== generation) { disposeObject(mesh); return true; }
    parent.add(mesh);
    return true;
  } catch {
    return false;
  }
}

function buildingFaceMaterial(
  runtime: Runtime,
  textureUri: string | undefined,
  generation: number,
  tint: string,
  repeatX: number,
  repeatY: number,
  repeatAtEnds: boolean,
) {
  const material = new THREE.MeshStandardMaterial({
    color: textureUri ? 0xffffff : tint,
    roughness: 0.9,
    transparent: !!textureUri,
    alphaTest: textureUri ? 0.02 : 0,
    side: THREE.DoubleSide,
  });
  if (textureUri) {
    addTexture(runtime, textureUri, generation, texture => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = repeatAtEnds ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      texture.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      texture.repeat.set(repeatAtEnds ? repeatX : 1, repeatY);
      texture.needsUpdate = true;
      material.map = texture;
      material.needsUpdate = true;
    });
  }
  return material;
}

function addBuildingPanel(
  parent: THREE.Group,
  runtime: Runtime,
  textureUri: string | undefined,
  generation: number,
  tint: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  rotationY: number,
  repeatX: number,
  repeatY: number,
  repeatAtEnds = true,
) {
  if (width <= 0.005 || height <= 0.005) return;
  const surface = new THREE.Group();
  surface.position.set(x, y + height / 2, z);
  surface.rotation.y = rotationY;
  const front = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    buildingFaceMaterial(runtime, textureUri, generation, tint, repeatX, repeatY, repeatAtEnds),
  );
  front.position.z = 0.012;
  front.castShadow = true;
  front.receiveShadow = true;
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    buildingFaceMaterial(runtime, textureUri, generation, tint, repeatX, repeatY, repeatAtEnds),
  );
  back.position.z = -0.012;
  back.rotation.y = Math.PI;
  back.scale.x = -1;
  back.castShadow = true;
  back.receiveShadow = true;
  surface.add(front, back);
  parent.add(surface);
}

function buildingGridMaterialUri(building: BuildingDefinition, materialId: string | undefined) {
  if (!materialId) return undefined;
  const material = building.gridLayout?.materials.find(item => item.id === materialId);
  return material?.textureDataUri ?? buildingMaterialUri(material?.builtinId);
}

function addGridBuildingWalls(
  parent: THREE.Group,
  runtime: Runtime,
  board: TacticalBoard,
  obstacle: BoardObstacle,
  building: BuildingDefinition,
  obstacleLibrary: ObstacleLibrary,
  generation: number,
  tint: string,
) {
  const layout = building.gridLayout;
  if (!layout) return;
  const width = obstacle.width * CELL;
  const depth = obstacle.length * CELL;
  const cellWidth = width / layout.width;
  const cellDepth = depth / layout.depth;
  const levelHeight = layout.levelHeight / board.metersPerCell * CELL;
  const panelThickness = Math.max(0.025, DEFAULT_OBSTACLE_THICKNESS_METERS / board.metersPerCell * CELL * 0.45);
  for (const floor of layout.floors) {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(cellWidth, cellDepth),
      buildingFaceMaterial(runtime, buildingGridMaterialUri(building, floor.materialId), generation, tint, 1, 1, false),
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(
      -width / 2 + (floor.x + 0.5) * cellWidth,
      floor.level * levelHeight + 0.018,
      -depth / 2 + (floor.z + 0.5) * cellDepth,
    );
    plane.receiveShadow = true;
    parent.add(plane);
  }
  for (const wall of layout.walls) {
    const centerX = -width / 2 + (wall.x + 0.5) * cellWidth;
    const centerZ = -depth / 2 + (wall.z + 0.5) * cellDepth;
    const horizontal = wall.side === 'north' || wall.side === 'south';
    const run = horizontal ? cellWidth : cellDepth;
    const x = wall.side === 'west' ? -width / 2 + wall.x * cellWidth
      : wall.side === 'east' ? -width / 2 + (wall.x + 1) * cellWidth : centerX;
    const z = wall.side === 'north' ? -depth / 2 + wall.z * cellDepth
      : wall.side === 'south' ? -depth / 2 + (wall.z + 1) * cellDepth : centerZ;
    const rotation = wall.side === 'south' ? Math.PI
      : wall.side === 'east' ? Math.PI / 2
        : wall.side === 'west' ? -Math.PI / 2 : 0;
    const y = wall.level * levelHeight;
    if (wall.kind === 'window') {
      const window = new THREE.Mesh(
        new THREE.PlaneGeometry(run * 0.58, levelHeight * 0.42),
        new THREE.MeshStandardMaterial({
          color: 0x7baea7, transparent: true, opacity: 0.6, side: THREE.DoubleSide,
          roughness: 0.25, metalness: 0.1,
        }),
      );
      window.position.set(x, y + levelHeight * 0.55, z);
      window.rotation.y = rotation;
      parent.add(window);
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(run * 0.68, Math.max(0.035, panelThickness * 0.8), Math.max(0.035, panelThickness * 0.8)),
        new THREE.MeshStandardMaterial({ color: 0x4a3923, roughness: 0.9 }),
      );
      frame.position.set(x, y + levelHeight * 0.55, z);
      frame.rotation.y = rotation;
      parent.add(frame);
      continue;
    }
    if (wall.kind === 'railing') {
      const railMaterial = new THREE.MeshStandardMaterial({ color: 0x786544, roughness: 0.88 });
      for (const ratio of [0.42, 0.88]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(run, panelThickness, panelThickness), railMaterial);
        rail.position.set(x, y + levelHeight * ratio, z);
        rail.rotation.y = rotation;
        rail.castShadow = true;
        parent.add(rail);
      }
      for (const ratio of [0.08, 0.5, 0.92]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(panelThickness, levelHeight * 0.9, panelThickness), railMaterial);
        post.position.set(x + (horizontal ? (ratio - 0.5) * run : 0), y + levelHeight * 0.45,
          z + (!horizontal ? (ratio - 0.5) * run : 0));
        parent.add(post);
      }
      continue;
    }
    const panelHeight = wall.kind === 'door' ? levelHeight * 0.86 : levelHeight;
    addBuildingPanel(
      parent, runtime, buildingGridMaterialUri(building, wall.materialId), generation, tint,
      x, y, z, run, panelHeight, rotation, 1, 1, false,
    );
  }
  for (const part of layout.parts) {
    const centerX = -width / 2 + (part.x + 0.5) * cellWidth;
    const centerZ = -depth / 2 + (part.z + 0.5) * cellDepth;
    const baseY = part.level * levelHeight;
    const material = buildingFaceMaterial(
      runtime, buildingGridMaterialUri(building, part.materialId), generation, tint, 1, 1, false,
    );
    if (part.kind === 'stairs') {
      const group = new THREE.Group();
      group.position.set(centerX, baseY, centerZ);
      group.rotation.y = part.rotation * Math.PI / 180;
      for (let index = 0; index < 6; index += 1) {
        const step = new THREE.Mesh(
          new THREE.BoxGeometry(cellWidth * 0.78, levelHeight * (index + 1) / 6, cellDepth * 0.14),
          material,
        );
        step.position.set(-cellWidth * 0.34 + cellWidth * 0.68 * (index + 0.5) / 6,
          levelHeight * (index + 1) / 12, 0);
        step.castShadow = true;
        step.receiveShadow = true;
        group.add(step);
      }
      parent.add(group);
    } else if (part.kind === 'overhang' || part.kind === 'bridge') {
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(cellWidth * 0.98, Math.max(panelThickness, 0.09), cellDepth * 0.98),
        material,
      );
      slab.position.set(centerX, baseY + levelHeight * 0.94, centerZ);
      slab.rotation.y = part.rotation * Math.PI / 180;
      slab.castShadow = true;
      slab.receiveShadow = true;
      parent.add(slab);
    } else {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(cellWidth * 0.82, panelThickness, panelThickness),
        new THREE.MeshStandardMaterial({ color: 0x786544, roughness: 0.88 }));
      rail.position.set(centerX, baseY + levelHeight * 0.7, centerZ);
      rail.rotation.y = part.rotation * Math.PI / 180;
      parent.add(rail);
    }
  }
  for (const placement of layout.props ?? []) {
    const item = obstacleLibrary.items.find(candidate => candidate.id === placement.libraryItemId);
    if (!item || item.displayMode === 'building') continue;
    const child = new THREE.Group();
    child.position.set(
      -width / 2 + (placement.x + 0.5) * cellWidth,
      placement.level * levelHeight,
      -depth / 2 + (placement.z + 0.5) * cellDepth,
    );
    child.rotation.y = -placement.rotation * Math.PI / 180;
    child.scale.setScalar(placement.scale);
    const childWidth = item.width * cellWidth;
    const childDepth = item.length * cellDepth;
    const childHeight = (item.defaultExtrusionHeight ?? 1.25) / board.metersPerCell * CELL;
    if (item.modelDataUri && item.modelFormat) {
      addBuildingModel(
        child, runtime, board, item.modelDataUri, item.modelFormat, generation, tint,
        childWidth, childHeight, childDepth, undefined, 0,
        () => addObstacleArtworkExtrusion(
          child, runtime, board, {
            id: `building-prop-${placement.id}`,
            name: item.name,
            q: 0,
            r: 0,
            width: childWidth,
            length: childDepth,
            facing: 0,
          } as BoardObstacle, item.imageDataUri, generation, tint,
        ),
      );
    } else if (item.fo3ModelPath && isFo3RenderingActive()) {
      void buildFo3Object(item.fo3ModelPath, CELL / board.metersPerCell).then(object => {
        if (!runtime.running || runtime.generation !== generation || !object) return;
        child.add(object.root);
      }).catch(() => undefined);
    } else if (item.imageDataUri) {
      addObstacleArtworkExtrusion(
        child, runtime, board, {
          id: `building-prop-${placement.id}`,
          name: item.name,
          q: 0,
          r: 0,
          width: childWidth,
          length: childDepth,
          facing: 0,
          extrusionHeight: item.defaultExtrusionHeight,
        } as BoardObstacle, item.imageDataUri, generation, tint,
      );
    }
    parent.add(child);
  }
}

function addBuildingWalls(
  parent: THREE.Group,
  runtime: Runtime,
  board: TacticalBoard,
  obstacle: BoardObstacle,
  building: BuildingDefinition,
  obstacleLibrary: ObstacleLibrary,
  generation: number,
  tint: string,
) {
  const width = obstacle.width * CELL;
  const depth = obstacle.length * CELL;
  const height = (obstacle.height ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS)
    / board.metersPerCell * CELL;
  if (building.gridLayout) {
    addGridBuildingWalls(parent, runtime, board, obstacle, building, obstacleLibrary, generation, tint);
    return;
  }
  const thickness = Math.max(0.025, DEFAULT_OBSTACLE_THICKNESS_METERS / board.metersPerCell * CELL * 0.5);
  const sides: { side: BuildingWallSide; run: number; x: number; z: number; rotation: number }[] = [
    { side: 'north', run: width, x: 0, z: -depth / 2, rotation: 0 },
    { side: 'south', run: width, x: 0, z: depth / 2, rotation: Math.PI },
    { side: 'east', run: depth, x: width / 2, z: 0, rotation: Math.PI / 2 },
    { side: 'west', run: depth, x: -width / 2, z: 0, rotation: -Math.PI / 2 },
  ];
  for (const { side, run, x, z, rotation } of sides) {
    const wall = building.walls[side];
    const textureUri = wall.textureDataUri;
    const placedDoorway = obstacle.buildingRulesVersion === 1 ? obstacle : building;
    const doorSide = placedDoorway.doorwaySide === side;
    const doorWidth = doorSide
      ? Math.min(run, (placedDoorway.doorwayWidth ?? 1) / board.metersPerCell * CELL)
      : 0;
    const doorHeight = doorSide
      ? Math.min(height, (placedDoorway.doorwayHeight ?? 2) / board.metersPerCell * CELL)
      : 0;
    const defaultDoorStart = Math.max(0, (run - doorWidth) / 2);
    const configuredDoorStart = doorSide && placedDoorway.doorwayOffset !== undefined
      ? placedDoorway.doorwayOffset / board.metersPerCell * CELL
      : defaultDoorStart;
    const doorStart = Math.max(0, Math.min(run - doorWidth, configuredDoorStart));
    const sections = doorSide && doorWidth > 0.005
      ? [
        { start: 0, end: doorStart, bottom: 0, top: height },
        { start: doorStart + doorWidth, end: run, bottom: 0, top: height },
        { start: doorStart, end: doorStart + doorWidth, bottom: doorHeight, top: height },
      ]
      : [{ start: 0, end: run, bottom: 0, top: height }];
    for (const section of sections) {
      const sectionWidth = section.end - section.start;
      const sectionHeight = section.top - section.bottom;
      const segment = buildingWallSegmentPlacement(run, section.start, section.end, thickness);
      if (side === 'north' || side === 'south') {
        addBuildingPanel(
          parent, runtime, textureUri, generation, tint,
          segment.centerOffset,
          section.bottom,
          z + (side === 'north' ? -thickness : thickness),
          segment.length, sectionHeight, rotation,
          wall.repeatAtEnds ? wall.repeatX * sectionWidth / run : 1,
          wall.repeatY * sectionHeight / height,
          wall.repeatAtEnds,
        );
      } else {
        addBuildingPanel(
          parent, runtime, textureUri, generation, tint,
          x + (side === 'west' ? -thickness : thickness),
          section.bottom,
          segment.centerOffset,
          segment.length, sectionHeight, rotation,
          wall.repeatAtEnds ? wall.repeatX * sectionWidth / run : 1,
          wall.repeatY * sectionHeight / height,
          wall.repeatAtEnds,
        );
      }
    }
  }
  if (building.cornerBeams !== false) {
    const beamWidth = Math.max(0.045, thickness * 1.25);
    const beamMaterial = new THREE.MeshStandardMaterial({
      color: building.cornerBeamColor ?? sampleBuildingCornerBeamColor(building) ?? tint,
      roughness: 0.84,
      metalness: 0.02,
    });
    if (!building.cornerBeamColor) {
      void sampleBuildingCornerBeamColorAsync(building).then(sampledColor => {
        if (sampledColor && runtime.running && runtime.generation === generation) {
          beamMaterial.color.set(sampledColor);
        }
      });
    }
    for (const xSign of [-1, 1]) {
      for (const zSign of [-1, 1]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(beamWidth, height, beamWidth), beamMaterial);
        beam.position.set(
          xSign * (width / 2 + thickness),
          height / 2,
          zSign * (depth / 2 + thickness),
        );
        beam.castShadow = true;
        beam.receiveShadow = true;
        parent.add(beam);
      }
    }
  }
}

function addBuildingRoof(
  parent: THREE.Group,
  runtime: Runtime,
  board: TacticalBoard,
  obstacle: BoardObstacle,
  building: BuildingDefinition,
  generation: number,
  tint: string,
) {
  if (building.roofStyle === 'none') return;
  const width = obstacle.width * CELL;
  const depth = obstacle.length * CELL;
  const wallHeight = (obstacle.height ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS)
    / board.metersPerCell * CELL;
  const roofTexture = building.roofTextureDataUri ?? buildingGridMaterialUri(building, building.roofMaterialId);
  if (building.roofModelDataUri && building.roofModelFormat) {
    addBuildingModel(
      parent, runtime, board, building.roofModelDataUri, building.roofModelFormat,
      generation, tint, width, Math.max(0.25, wallHeight * 0.55), depth,
      building.roofTransform, wallHeight,
      () => addBuildingRoof(parent, runtime, board, obstacle, {
        ...building, roofModelDataUri: undefined, roofModelFormat: undefined, roofModelName: undefined,
      }, generation, tint),
    );
    return;
  }
  if (building.roofStyle === 'corrugated') {
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), buildingFaceMaterial(
      runtime, roofTexture, generation, tint, building.roofRepeatX, building.roofRepeatY, true,
    ));
    roof.rotation.x = -Math.PI / 2;
    roof.position.y = wallHeight + 0.025;
    roof.receiveShadow = true;
    parent.add(roof);
    const ridges = Math.max(5, Math.round(width / 0.45));
    const ridgeMaterial = new THREE.MeshStandardMaterial({
      color: roofTexture ? 0xffffff : 0x77715e, metalness: 0.58, roughness: 0.62,
    });
    for (let index = 0; index < ridges; index += 1) {
      const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, depth), ridgeMaterial);
      ridge.position.set(-width / 2 + (index + 0.5) * width / ridges, wallHeight + 0.045, 0);
      ridge.receiveShadow = true;
      parent.add(ridge);
    }
    return;
  }
  if (building.roofStyle === 'ruined') {
    const patches = [
      { x: -width * 0.24, z: -depth * 0.22, w: width * 0.48, d: depth * 0.48 },
      { x: width * 0.2, z: depth * 0.22, w: width * 0.44, d: depth * 0.42 },
      { x: width * 0.27, z: -depth * 0.25, w: width * 0.3, d: depth * 0.32 },
    ];
    const material = buildingFaceMaterial(
      runtime, roofTexture, generation, tint, building.roofRepeatX, building.roofRepeatY, true,
    );
    for (const [index, patch] of patches.entries()) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(patch.w, 0.08, patch.d), material);
      slab.position.set(patch.x, wallHeight + 0.04, patch.z);
      slab.rotation.y = index % 2 ? 0.07 : -0.09;
      slab.castShadow = true;
      slab.receiveShadow = true;
      parent.add(slab);
    }
    return;
  }
  if (building.roofStyle === 'flat') {
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), buildingFaceMaterial(
      runtime, roofTexture, generation, tint,
      building.roofRepeatX, building.roofRepeatY, true,
    ));
    roof.rotation.x = -Math.PI / 2;
    roof.position.y = wallHeight + 0.025;
    roof.castShadow = true;
    roof.receiveShadow = true;
    parent.add(roof);
    return;
  }
  if (building.roofStyle === 'gable') {
    for (const placement of gabledRoofPanelPlacements(width, depth, wallHeight)) {
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(placement.panelWidth, placement.slopeLength),
        buildingFaceMaterial(
          runtime, roofTexture, generation, tint,
          building.roofRepeatX, building.roofRepeatY, true,
        ),
      );
      panel.rotation.x = placement.rotationX;
      panel.position.set(0, placement.centerY, placement.centerZ);
      panel.castShadow = true;
      panel.receiveShadow = true;
      parent.add(panel);
    }
    return;
  }
  if (building.roofStyle === 'pyramid') {
    const geometry = new THREE.BufferGeometry();
    const positions: number[] = [];
    const uvs: number[] = [];
    for (const triangle of pyramidRoofTriangles(width, depth, wallHeight)) {
      for (const [index, vertex] of triangle.entries()) {
        positions.push(...vertex);
        const uv = [[0, 0], [1, 0], [0.5, 1]][index];
        uvs.push(uv[0], uv[1]);
      }
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.computeVertexNormals();
    const roof = new THREE.Mesh(geometry, buildingFaceMaterial(
      runtime, roofTexture, generation, tint,
      building.roofRepeatX, building.roofRepeatY, true,
    ));
    roof.castShadow = true;
    roof.receiveShadow = true;
    parent.add(roof);
  }
}

function addBuildingModel(
  parent: THREE.Group,
  runtime: Runtime,
  board: TacticalBoard,
  uri: string,
  format: 'glb' | 'stl',
  generation: number,
  tint: string,
  targetWidth: number,
  targetHeight: number,
  targetDepth: number,
  transform?: BuildingDefinition['roofTransform'],
  baseY = 0,
  onError?: () => void,
) {
  const failed = () => onError?.();
  void getModelTemplate(runtime, uri, format).then(template => {
    if (!runtime.running || runtime.generation !== generation) return;
    const model = cloneModelTemplate(template, format, { modelColor: tint } as BoardToken, new THREE.Color(tint));
    const size = template.bounds.getSize(new THREE.Vector3());
    const center = template.bounds.getCenter(new THREE.Vector3());
    const fitScale = Math.min(targetWidth / size.x, targetHeight / size.y, targetDepth / size.z);
    if (!Number.isFinite(fitScale) || fitScale <= 0) {
      disposeObject(model);
      failed();
      return;
    }
    const appliedScale = fitScale * (transform?.scale ?? 1);
    model.scale.setScalar(appliedScale);
    model.position.set(-center.x * appliedScale, -template.bounds.min.y * appliedScale, -center.z * appliedScale);
    const wrapper = new THREE.Group();
    wrapper.position.set(
      (transform?.offsetX ?? 0) / board.metersPerCell * CELL,
      baseY + (transform?.offsetY ?? 0) / board.metersPerCell * CELL,
      (transform?.offsetZ ?? 0) / board.metersPerCell * CELL,
    );
    wrapper.rotation.set(
      THREE.MathUtils.degToRad(transform?.rotationX ?? 0),
      THREE.MathUtils.degToRad(transform?.rotationY ?? 0),
      THREE.MathUtils.degToRad(transform?.rotationZ ?? 0),
    );
    wrapper.add(model);
    if (!runtime.running || runtime.generation !== generation) {
      disposeObject(wrapper);
      return;
    }
    parent.add(wrapper);
  }).catch(failed);
}

function orientShotCylinder(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3) {
  const direction = end.clone().sub(start);
  const length = direction.length();
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.scale.set(1, Math.max(0.001, length), 1);
  if (length > 0.001) mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
}

function appendShotAnimations(runtime: Runtime, props: Props) {
  const { board, characters } = props;
  const existingIds = new Set(runtime.shotEffects.map(effect => effect.animation.id));
  for (const animation of props.shotAnimations ?? []) {
    if (existingIds.has(animation.id)) continue;
    const fromToken = board.tokens.find(token => token.characterId === animation.attackerId);
    const toToken = board.tokens.find(token => token.characterId === animation.defenderId);
    if (!fromToken || !toToken) continue;
    const anchor = (token: BoardToken, isTarget: boolean) => {
      const ch = characters.find(character => character.id === token.characterId);
      const cell = cellPoint(token, board.grid, CELL);
      const support = tokenObstacleSupportElevation(token, board.obstacles, board.grid, board.metersPerCell);
      const groundY = support / Math.max(0.01, board.metersPerCell) * CELL;
      const scale = Math.max(token.width, token.length);
      const yOffset = ch?.vehicle
        ? Math.max(0.36, Math.min(1.15, scale * 0.32))
        : Math.max(0.52, Math.min(2.2, scale * (isTarget ? 0.68 : 0.62)));
      return new THREE.Vector3(cell.x, groundY + yOffset, cell.y);
    };
    const start = anchor(fromToken, false);
    const target = anchor(toToken, true);
    const direction = target.clone().sub(start);
    if (direction.lengthSq() < 0.001) direction.set(0, 0, 1);
    direction.normalize();
    const end = animation.hit
      ? target.clone()
      : target.clone().addScaledVector(direction, SHOT_MISS_OVERSHOOT_CELLS);
    const material = (color: string, opacity = 1) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
    });
    const shot: ShotEffectRuntime = {
      animation, start, target, end,
      projectile: null, tracer: null, beam: null, beamCore: null, flash: null, missFeedback: null,
      expiresAt: animation.startedAt + animation.delayMs + (props.reduceMotion
        ? animation.hit ? 200 : 130
        : shotAnimationDurationMs([animation]) - animation.delayMs),
    };
    if (props.reduceMotion) {
      if (!animation.hit) {
        shot.missFeedback = new THREE.Mesh(
          new THREE.TorusGeometry(0.2, 0.035, 6, 24),
          material('#f4d23c', 0),
        );
        shot.missFeedback.rotation.x = -Math.PI / 2;
        shot.missFeedback.position.set(end.x, 0.045, end.z);
        shot.missFeedback.renderOrder = 10_001;
        runtime.content.add(shot.missFeedback);
      }
    } else if (animation.kind === 'laser') {
      shot.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 8), material(animation.color));
      shot.beamCore = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1, 6), material('#ffe4e4'));
      shot.beam.renderOrder = 10_002;
      shot.beamCore.renderOrder = 10_003;
      runtime.content.add(shot.beam, shot.beamCore);
    } else {
      const radius = animation.kind === 'plasma' ? 0.055 : 0.04;
      shot.projectile = new THREE.Mesh(new THREE.SphereGeometry(radius, 10, 8), material(animation.color));
      shot.tracer = new THREE.Mesh(new THREE.CylinderGeometry(animation.kind === 'plasma' ? 0.016 : 0.011, animation.kind === 'plasma' ? 0.016 : 0.011, 1, 6), material(animation.color, 0.9));
      shot.projectile.renderOrder = 10_003;
      shot.tracer.renderOrder = 10_002;
      runtime.content.add(shot.tracer, shot.projectile);
    }
    if (animation.hit) {
      const size = Math.max(toToken.width, toToken.length);
      shot.flash = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), material('#ff3038', 0));
      shot.flash.position.copy(target);
      shot.flash.scale.set(Math.max(0.28, size * 0.6), Math.max(0.45, size * 0.75), Math.max(0.28, size * 0.6));
      shot.flash.renderOrder = 10_001;
      runtime.content.add(shot.flash);
    }
    runtime.shotEffects.push(shot);
    existingIds.add(animation.id);
  }
}

function replaceShotAnimations(runtime: Runtime, props: Props) {
  for (const effect of runtime.shotEffects) {
    for (const object of [effect.projectile, effect.tracer, effect.beam, effect.beamCore, effect.flash, effect.missFeedback]) {
      if (!object) continue;
      object.removeFromParent();
      disposeObject(object);
    }
  }
  runtime.shotEffects.length = 0;
  appendShotAnimations(runtime, props);
}

function updateShotAnimations(runtime: Runtime, now: number, reportFrames = false) {
  const frames: BoardShotRenderFrame[] = [];
  for (let index = 0; index < runtime.shotEffects.length;) {
    const shot = runtime.shotEffects[index];
    const reducedAge = now - shot.animation.startedAt - shot.animation.delayMs;
    const missFeedbackOpacity = shot.missFeedback && reducedAge >= 0 && reducedAge < 130
      ? 1 - reducedAge / 130
      : 0;
    const reducedHitFlashOpacity = shot.animation.hit && !shot.projectile && !shot.beam
      && reducedAge >= 0 && reducedAge < 200
      ? 1 - reducedAge / 200
      : 0;
    const sample = shot.missFeedback
      ? {
          visible: missFeedbackOpacity > 0,
          projectileVisible: false,
          beamVisible: false,
          progress: 1,
          opacity: missFeedbackOpacity,
          flashOpacity: 0,
        }
      : shot.animation.hit && !shot.projectile && !shot.beam && shot.flash
        ? {
            visible: reducedHitFlashOpacity > 0,
            projectileVisible: false,
            beamVisible: false,
            progress: 1,
            opacity: reducedHitFlashOpacity,
            flashOpacity: reducedHitFlashOpacity,
          }
        : sampleShotAnimation(shot.animation, now);
    const current = shot.start.clone().lerp(shot.end, sample.progress);
    if (shot.projectile) {
      shot.projectile.visible = sample.projectileVisible;
      shot.projectile.position.copy(current);
      (shot.projectile.material as THREE.MeshBasicMaterial).opacity = sample.opacity;
    }
    if (shot.tracer) {
      shot.tracer.visible = sample.projectileVisible;
      (shot.tracer.material as THREE.MeshBasicMaterial).opacity = sample.opacity * 0.9;
      const direction = shot.end.clone().sub(shot.start).normalize();
      const tail = current.clone().addScaledVector(direction, -SHOT_TRACER_TAIL_CELLS);
      orientShotCylinder(shot.tracer, tail, current);
    }
    if (shot.beam && shot.beamCore) {
      const beamEnd = shot.start.clone().lerp(shot.end, sample.progress);
      shot.beam.visible = sample.beamVisible;
      shot.beamCore.visible = sample.beamVisible;
      (shot.beam.material as THREE.MeshBasicMaterial).opacity = sample.opacity;
      (shot.beamCore.material as THREE.MeshBasicMaterial).opacity = sample.opacity;
      orientShotCylinder(shot.beam, shot.start, beamEnd);
      orientShotCylinder(shot.beamCore, shot.start, beamEnd);
    }
    if (shot.flash) {
      shot.flash.visible = sample.flashOpacity > 0;
      (shot.flash.material as THREE.MeshBasicMaterial).opacity = sample.flashOpacity * 0.42;
    }
    if (shot.missFeedback) {
      shot.missFeedback.visible = missFeedbackOpacity > 0;
      (shot.missFeedback.material as THREE.MeshBasicMaterial).opacity = missFeedbackOpacity;
    }
    if (reportFrames) {
      const positionNdc = current.clone().project(runtime.camera);
      const targetNdc = shot.target.clone().project(runtime.camera);
      const flashNdc = shot.flash
        ? shot.flash.getWorldPosition(new THREE.Vector3()).project(runtime.camera)
        : null;
      frames.push({
        id: shot.animation.id,
        kind: shot.animation.kind,
        hit: shot.animation.hit,
        projectileVisible: shot.projectile?.visible ?? false,
        beamVisible: shot.beam?.visible ?? false,
        progress: sample.progress,
        opacity: sample.opacity,
        flashOpacity: sample.flashOpacity,
        position: { x: current.x, y: current.y, z: current.z },
        target: { x: shot.target.x, y: shot.target.y, z: shot.target.z },
        end: { x: shot.end.x, y: shot.end.y, z: shot.end.z },
        flashVisible: shot.flash?.visible ?? false,
        flashMeshOpacity: shot.flash
          ? (shot.flash.material as THREE.MeshBasicMaterial).opacity
          : 0,
        missFeedbackOpacity,
        reducedMotion: !!shot.missFeedback || (!!shot.flash && !shot.projectile && !shot.beam),
        positionScreen: {
          x: (positionNdc.x + 1) * runtime.size.width / 2,
          y: (1 - positionNdc.y) * runtime.size.height / 2,
        },
        targetScreen: {
          x: (targetNdc.x + 1) * runtime.size.width / 2,
          y: (1 - targetNdc.y) * runtime.size.height / 2,
        },
        ...(flashNdc ? {
          flashScreen: {
            x: (flashNdc.x + 1) * runtime.size.width / 2,
            y: (1 - flashNdc.y) * runtime.size.height / 2,
          },
        } : {}),
      });
    }
    if (now >= shot.expiresAt
      && !sample.visible && sample.flashOpacity <= 0 && missFeedbackOpacity <= 0) {
      for (const effect of [shot.projectile, shot.tracer, shot.beam, shot.beamCore, shot.flash, shot.missFeedback]) {
        if (!effect) continue;
        effect.removeFromParent();
        effect.geometry.dispose();
        const materials = Array.isArray(effect.material) ? effect.material : [effect.material];
        for (const effectMaterial of materials) effectMaterial.dispose();
      }
      runtime.shotEffects.splice(index, 1);
    } else {
      index += 1;
    }
  }
  return frames;
}

function appendScene(runtime: Runtime, props: Props, color: ReturnType<typeof useColors>) {
  recordSceneBuild();
  const generation = ++runtime.generation;
  releaseFo3Controllers(generation);
  const now = Date.now();
  const previousTokenPositions = new Map<string, { x: number; y: number; z: number }>(
    [...runtime.tokenGroups].map(([id, group]) => [id, { x: group.position.x, y: group.position.y, z: group.position.z }]),
  );
  const previousTokenPaths = new Map(runtime.tokenPaths);
  const previousTokenSpeeds = new Map(runtime.tokenSpeeds);
  const previousMovementAnimations = new Map(runtime.movementAnimations);
  const reusableModelInstances = runtime.modelInstances;
  for (const instance of reusableModelInstances.values()) instance.model.removeFromParent();
  runtime.modelInstances = new Map();
  runtime.tokenGroups.clear();
  runtime.combatMotionGroups.clear();
  runtime.tokenStatusGroups.clear();
  runtime.speakingBadges.clear();
  runtime.tokenVitals.clear();
  runtime.tokenPaths.clear();
  runtime.tokenSpeeds.clear();
  runtime.movementAnimations.clear();
  pruneModelCache(runtime, props.board, props.obstacleLibrary);
  for (const child of runtime.content.children) disposeObject(child);
  runtime.content.clear();
  runtime.textureSampleTargets.clear();
  runtime.interactive.length = 0;
  runtime.billboards.length = 0;
  runtime.facingGroups.clear();
  runtime.standeeDirectionGroups.clear();
  runtime.selectionHighlights.clear();
  runtime.selectionCrewBorders.clear();
  runtime.animatedGifTextures.clear();
  runtime.shotEffects.length = 0;
  const { board, characters } = props;
  for (const child of runtime.environment.children) disposeObject(child);
  runtime.environment.clear();
  runtime.environmentSkirt = null;
  runtime.weatherParticles = null;
  runtime.skyMaterial = null;
  const visibleArtBounds = runtime.visibleArtBounds;
  visibleArtBounds.clear();
  let refreshSightline = () => {};
  const { width, height } = boardPlaneDimensions(board.columns, board.rows, board.grid, CELL);
  const centerX = -0.5 + width / 2;
  const centerZ = -0.5 + height / 2;
  const moonPhase = board.moonPhase ?? DEFAULT_TACTICAL_MOON_PHASE;
  const atmosphere = buildSkyboxWeather({
    width,
    depth: height,
    centerX,
    centerZ,
    timeOfDay: board.weatherPresetId
      ? tacticalTimeOfDayForWeatherPreset(board.weatherPresetId, moonPhase)
      : tacticalTimeOfDayForConditions(
        board.lightingCondition ?? DEFAULT_TACTICAL_LIGHTING_CONDITION,
        moonPhase,
      ),
    lightingCondition: board.lightingCondition ?? DEFAULT_TACTICAL_LIGHTING_CONDITION,
    weatherPresetId: board.weatherPresetId,
    backgroundSceneryId: board.backgroundSceneryId,
    terrainPresetId: board.terrainPresetId,
    moonPhase,
    northDirection: board.northDirection ?? DEFAULT_TACTICAL_NORTH_DIRECTION,
    skyboxEnabled: board.skyboxEnabled !== false,
    weatherLightingEnabled: board.weatherLightingEnabled !== false,
    themeBackground: color.background,
    themeCard: color.card,
    themeAccent: color.primary,
  });
  runtime.environment.add(...atmosphere.group.children);
  atmosphere.group.clear();
  runtime.environmentSkirt = atmosphere.skirt;
  runtime.weatherParticles = atmosphere.particles;
  runtime.skyMaterial = atmosphere.skyMaterial;
  runtime.scene.background = atmosphere.lighting.skyBackground;
  runtime.scene.fog = atmosphere.lighting.fog;
  if (board.weatherLightingEnabled === false) {
    runtime.ambientLight.color.set(0xffffff);
    runtime.ambientLight.intensity = 0.55;
    runtime.keyLight.color.set(0xffffff);
    runtime.keyLight.intensity = 1.9;
    runtime.keyLight.position.set(-12, 24, 16);
    runtime.keyLight.target.position.set(0, 0, 0);
    runtime.fillLight.color.set(0xffffff);
    runtime.fillLight.intensity = 0.35;
    runtime.fillLight.position.set(12, 12, -10);
  } else {
    runtime.ambientLight.color.copy(atmosphere.lighting.ambientColor);
    runtime.ambientLight.intensity = atmosphere.lighting.ambientIntensity;
    runtime.keyLight.color.copy(atmosphere.lighting.keyColor);
    runtime.keyLight.intensity = atmosphere.lighting.keyIntensity;
    runtime.keyLight.position.copy(atmosphere.lighting.keyPosition);
    runtime.keyLight.target.position.set(centerX, 0, centerZ);
    runtime.fillLight.color.copy(atmosphere.lighting.fillColor);
    runtime.fillLight.intensity = atmosphere.lighting.fillIntensity;
    runtime.fillLight.position.copy(atmosphere.lighting.fillPosition);
  }
  runtime.baseAmbientIntensity = runtime.ambientLight.intensity;
  runtime.baseKeyIntensity = runtime.keyLight.intensity;
  runtime.keyLight.target.updateMatrixWorld();
  runtime.renderer.shadowMap.enabled = atmosphere.lighting.shadowsEnabled;
  runtime.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  runtime.keyLight.castShadow = atmosphere.lighting.shadowsEnabled;
  runtime.keyLight.shadow.mapSize.set(512, 512);
  runtime.keyLight.shadow.camera.left = -Math.max(width, height);
  runtime.keyLight.shadow.camera.right = Math.max(width, height);
  runtime.keyLight.shadow.camera.top = Math.max(width, height);
  runtime.keyLight.shadow.camera.bottom = -Math.max(width, height);
  runtime.keyLight.shadow.camera.far = Math.max(200, Math.max(width, height) * 3);
  runtime.keyLight.shadow.camera.updateProjectionMatrix();

  runtime.floor.geometry.dispose();
  runtime.floor.geometry = new THREE.PlaneGeometry(width, height);
  runtime.floor.position.set(centerX, -0.02, centerZ);
  const imageScale = Math.max(0.1, board.backgroundScale);
  const backgroundUri = board.backgroundDataUri ?? tacticalTerrainAsset(board.terrainPresetId);
  runtime.floor.visible = !backgroundUri;
  const textureBounds = boardPlaneDimensions(
    board.backgroundTextureColumns ?? board.columns,
    board.backgroundTextureRows ?? board.rows,
    board.grid,
    CELL,
  );
  runtime.background.geometry.dispose();
  runtime.background.geometry = new THREE.PlaneGeometry(width, height);
  runtime.background.position.set(centerX, 0, centerZ);
  runtime.background.receiveShadow = atmosphere.lighting.shadowsEnabled;
  runtime.floor.receiveShadow = atmosphere.lighting.shadowsEnabled;
  if (runtime.environmentSkirt) runtime.environmentSkirt.receiveShadow = atmosphere.lighting.shadowsEnabled;
  const floorMaterial = runtime.floor.material as THREE.MeshStandardMaterial;
  floorMaterial.color.set(color.background);
  floorMaterial.map?.dispose();
  floorMaterial.map = null;
  const backgroundMaterial = runtime.background.material as THREE.MeshStandardMaterial;
  backgroundMaterial.color.set(backgroundUri ? color.background : 0xffffff);
  backgroundMaterial.map?.dispose();
  backgroundMaterial.map = null;
  addTexture(runtime, backgroundUri, generation, texture => {
    // Keep uploaded artwork at its original map scale as board bounds grow;
    // mirrored wrapping extends only the additional texture area.
    const layout = floorTextureLayout(
      width,
      height,
      board.backgroundScale,
      !!board.backgroundDataUri,
      textureBounds.width,
      textureBounds.height,
    );
    const wrap = layout.mirrored
      ? THREE.MirroredRepeatWrapping
      : layout.repeats
        ? THREE.RepeatWrapping
        : THREE.ClampToEdgeWrapping;
    texture.wrapS = wrap;
    texture.wrapT = wrap;
    texture.repeat.set(layout.repeatX, layout.repeatY);
    texture.offset.set(layout.offsetX, layout.offsetY);
    texture.needsUpdate = true;
    if (runtime.background.material instanceof THREE.MeshStandardMaterial) {
      runtime.background.material.map?.dispose();
      // Preserve source-map color while letting scene lights and fog tint it.
      runtime.background.material.color.set(0xffffff);
      runtime.background.material.map = texture;
      runtime.background.material.needsUpdate = true;
    }
    if (!board.backgroundDataUri) {
      applyBuiltInTerrainToSkirt(runtime.environmentSkirt, texture, imageScale);
    }
  });

  if (board.movementMode === 'free') addBoardBoundary(runtime.content, board, color.text);
  else addBoardGrid(runtime.content, board, color.text);
  for (const obstacle of board.obstacles) {
    const cells = obstacleOccupiedCells(obstacle, board.grid);
    if (obstacle.blocksMovement) addCells(runtime.content, cells, board.grid, color.destructive, 0.2);
    else if (obstacle.blocksSight) addCells(runtime.content, cells, board.grid, color.primary, 0.2);
    else if (obstacle.providesCover) addCells(runtime.content, cells, board.grid, color.text, 0.16);
    else if (obstacle.difficultTerrain) addCells(runtime.content, cells, board.grid, color.secondary, 0.2);
  }
  addFogOverlay(runtime.content, board, characters, color.background, props.fogPlayerView === true);
  if (!props.cinematicCameraActive && props.sightlineCells && props.sightlineCells.length > 1) {
    const sightSource = board.tokens.find(token => token.characterId === (props.sightAttackerId ?? props.attackerId));
    const sightTarget = board.tokens.find(token => token.characterId === (props.sightDefenderId ?? props.defenderId));
    if (sightSource && sightTarget) {
      const sourcePoint = cellPoint(sightSource, board.grid, CELL);
      const targetPoint = cellPoint(sightTarget, board.grid, CELL);
      const dashLength = 0.25;
      const dashGap = 0.18;
      const dashPeriod = dashLength + dashGap;
      const maxDashes = 512;
      const sightline = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.0275, 0.0275, 1, 8),
        new THREE.MeshBasicMaterial({
          color: props.sightlineColor ?? color.primary,
          depthTest: true,
          depthWrite: false,
          depthFunc: THREE.LessEqualDepth,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -2,
          toneMapped: false,
        }),
        maxDashes,
      );
      sightline.count = 0;
      sightline.renderOrder = 9000;
      sightline.frustumCulled = false;
      sightline.visible = false;
      runtime.content.add(sightline);
      const dashMatrix = new THREE.Matrix4();
      const dashPosition = new THREE.Vector3();
      const dashScale = new THREE.Vector3(1, 1, 1);
      const dashOrientation = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      refreshSightline = () => {
        const sourceBounds = visibleArtBounds.get(sightSource.characterId);
        const targetBounds = visibleArtBounds.get(sightTarget.characterId);
        if (!sourceBounds || !targetBounds) {
          sightline.visible = false;
          return;
        }
        const sourceCharacter = characters.find(item => item.id === sightSource.characterId);
        const targetCharacter = characters.find(item => item.id === sightTarget.characterId);
        const edges = visualAimEdgePoints(
          { x: sourcePoint.x, z: sourcePoint.y },
          { x: targetPoint.x, z: targetPoint.y },
          sourceCharacter?.vehicle ? 0.5 : 0.445,
          targetCharacter?.vehicle ? 0.5 : 0.445,
        );
        const start = new THREE.Vector3(
          edges.start.x,
          visualAimHeight(sourceBounds, null),
          edges.start.z,
        );
        const end = new THREE.Vector3(
          edges.end.x,
          visualAimHeight(targetBounds, props.aimedBodyPart),
          edges.end.z,
        );
        const direction = end.sub(start);
        const length = direction.length();
        if (length < 0.001) {
          sightline.visible = false;
          return;
        }
        sightline.visible = true;
        const dashCount = Math.min(maxDashes, Math.ceil(length / dashPeriod));
        sightline.count = dashCount;
        const directionUnit = direction.multiplyScalar(1 / length);
        for (let index = 0; index < dashCount; index += 1) {
          const dashStart = index * dashPeriod;
          const dashEnd = Math.min(length, dashStart + dashLength);
          const segmentLength = dashEnd - dashStart;
          if (segmentLength <= 0) continue;
          dashPosition.copy(start).addScaledVector(directionUnit, dashStart + segmentLength / 2);
          dashOrientation.setFromUnitVectors(up, directionUnit);
          dashScale.set(1, segmentLength, 1);
          dashMatrix.compose(dashPosition, dashOrientation, dashScale);
          sightline.setMatrixAt(index, dashMatrix);
        }
        sightline.instanceMatrix.needsUpdate = true;
      };
    }
  }
  for (const boardToken of board.tokens) {
    const character = characters.find(item => item.id === boardToken.characterId);
    if (!character || character.inStorage) continue;
    const isVehicle = !!character.vehicle;
    const token = !isVehicle && boardToken.modelOffsetY === undefined
      ? { ...boardToken, modelOffsetY: defaultRaceStandeeOffsetY(character.race, getCharacterRaceTagIds(character), !!(boardToken.imageDataUri || character.portrait || boardToken.modelDataUri)) || undefined }
      : boardToken;
    const isDeadCharacter = !isVehicle && character.currentHp <= 0;
    const deadTint = isDeadCharacter ? colorHex(color.destructive) : null;
    const targetingBand = props.targetingHighlights?.find(highlight => highlight.characterId === character.id)?.band;
    const targetingColor = targetingBand === 'inRange'
      ? color.targetInRange
      : targetingBand === 'longRange'
        ? color.targetLongRange
        : targetingBand === 'unavailable'
          ? color.targetUnavailable
          : null;
    const targetingOpacity = targetingBand === 'unavailable' ? 0.15 : 0.3;
    const targetingOverlay = targetingBand && targetingColor
      ? {
          color: colorHex(targetingColor),
          opacity: targetingOpacity,
          cacheKey: `target-range-${targetingBand}-${Math.round(targetingOpacity * 100)}`,
        }
      : undefined;
    const applyCombatantTint = (root: THREE.Object3D) => {
      if (targetingOverlay) {
        applyCharacterOverlayTint(
          root,
          targetingOverlay.color,
          targetingOverlay.opacity,
          targetingOverlay.cacheKey,
          'targetCharacterTint',
        );
      } else if (deadTint) {
        applyDeadCharacterTint(root, deadTint);
      }
    };
    const position = cellPoint(token, board.grid, CELL);
    const selected = props.selectedId === character.id;
    const active = props.activeId === character.id;
    const attacker = props.attackerId === character.id;
    const defender = props.defenderId === character.id;
    const roleColor = attacker ? color.destructive : defender ? color.text : color.primary;
    const tokenGroup = new THREE.Group();
    const combatMotionGroup = new THREE.Group();
    tokenGroup.add(combatMotionGroup);
    runtime.combatMotionGroups.set(character.id, combatMotionGroup);
    const visualElevation = isVehicle
      ? token.elevation ?? 0
      : tokenObstacleSupportElevation(token, board.obstacles, board.grid, board.metersPerCell);
    const groundY = visualElevation / board.metersPerCell * CELL;
    const miniatureBaseTopY = board.removeBases ? 0 : MINIATURE_BASE_TOP;
    const baseScale = Math.max(token.width, token.length);
    tokenGroup.position.set(position.x, groundY, position.y);
    runtime.tokenGroups.set(character.id, tokenGroup);
    runtime.tokenPaths.set(character.id, token.path);
    runtime.tokenSpeeds.set(character.id, token.speedKph ?? 0);
    const previousPosition = previousTokenPositions.get(character.id);
    const previousAnimation = previousMovementAnimations.get(character.id);
    const previousSample = previousAnimation ? sampleMovementAnimation(previousAnimation, now) : null;
    const destinationMatchesPreviousAnimation = previousAnimation
      ? Math.hypot(
        previousAnimation.points[previousAnimation.points.length - 1].x - position.x,
        previousAnimation.points[previousAnimation.points.length - 1].y - position.y,
      ) < 0.05
      : false;
    if (previousAnimation && previousSample && !previousSample.complete && destinationMatchesPreviousAnimation) {
      runtime.movementAnimations.set(character.id, previousAnimation);
      tokenGroup.position.x = previousSample.point.x;
      tokenGroup.position.z = previousSample.point.y;
    } else if (previousPosition && Math.hypot(previousPosition.x - position.x, previousPosition.z - position.y) > 0.5) {
      const previousPath = previousTokenPaths.get(character.id);
      const routeResolved = previousPath?.check === 'success'
        || (previousPath?.check === 'failure' && previousPath.crashResolved);
      const route = routeResolved
        ? previousPath.cells.map(cell => {
          const point = cellPoint(cell, board.grid, CELL);
          return { x: point.x, y: point.y };
        })
        : [];
      const movement = createMovementAnimation(
        { x: previousPosition.x, y: previousPosition.z },
        { x: position.x, y: position.y },
        route,
        now,
        300,
        isVehicle ? {
          startSpeedKph: previousTokenSpeeds.get(character.id) ?? 0,
          targetSpeedKph: previousPath?.speedKph ?? token.speedKph ?? 0,
        } : undefined,
      );
      if (movement) {
        runtime.movementAnimations.set(character.id, movement);
        startFo3Movement(
          character.id,
          character.position === 'crouching' || character.position === 'prone' ? 'sneak'
            : movement.totalDistance > CELL * 4 ? 'run' : 'walk',
        );
        tokenGroup.position.x = previousPosition.x;
        tokenGroup.position.y = previousPosition.y;
        tokenGroup.position.z = previousPosition.z;
      }
    }
    const tokenBoardHit = { kind: 'token', id: character.id } satisfies BoardHit;
    tokenGroup.userData.boardHit = tokenBoardHit;
    runtime.content.add(tokenGroup);
    runtime.interactive.push(tokenGroup);

    const facingGroup = new THREE.Group();
    const facing = props.facingPreview?.characterId === character.id
      ? props.facingPreview.facing
      : token.facing;
    facingGroup.rotation.y = -facing * Math.PI / 180;
    combatMotionGroup.add(facingGroup);
    runtime.facingGroups.set(character.id, facingGroup);
    const figureGroup = new THREE.Group();
    const modelGroup = new THREE.Group();
    if (!isVehicle) {
      if (!board.removeBases) {
      const baseTint = token.baseColor ?? '#111111';
      const baseMaterial = new THREE.MeshStandardMaterial({ color: baseTint, roughness: 0.86, metalness: 0.04 });
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.44 * baseScale, 0.44 * baseScale, 0.08, 24),
        baseMaterial,
      );
      base.position.y = 0.04;
      base.userData.boardHit = tokenBoardHit;
      facingGroup.add(base);
      const baseLip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.445 * baseScale, 0.445 * baseScale, 0.018, 24),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(baseTint).multiplyScalar(0.72),
          roughness: 0.72,
          metalness: 0.08,
        }),
      );
      baseLip.position.y = 0.085;
      baseLip.userData.boardHit = tokenBoardHit;
      facingGroup.add(baseLip);
      }
      figureGroup.position.y = miniatureBaseTopY;
      modelGroup.position.y = miniatureBaseTopY;
    }
    if (props.previewOnlyFacingIndicator && isVehicle) {
      makePreviewFacingArrow(
        combatMotionGroup,
        '#111111',
        { y: 1.45, z: -(Math.max(token.width, token.length) * 0.45) },
        1.2,
      );
    } else if (props.previewOnlyFacingIndicator || (props.showFacingIndicator && !isVehicle)) {
      makeBaseFacingTriangle(
        facingGroup,
        color.primary,
        miniatureBaseTopY,
        board.removeBases ? 1 : baseScale,
      );
    }
    figureGroup.userData.boardHit = tokenBoardHit;
    modelGroup.userData.boardHit = tokenBoardHit;
    combatMotionGroup.add(figureGroup);
    facingGroup.add(modelGroup);
    const reportVisualBaseContact = (
      kind: 'fallback' | 'portrait' | 'glb' | 'stl',
      visualGroup: THREE.Group = figureGroup,
    ) => {
      runtime.content.updateMatrixWorld(true);
      visualGroup.updateMatrixWorld(true);
      const bounds = new THREE.Box3();
      let mappedMaterialCount = 0;
      let loadedTextureMapCount = 0;
      const materialColors = new Set<string>();
      visualGroup.traverse(object => {
        const sprite = object as THREE.Sprite;
        if (sprite.isSprite) {
          // Enlarged outline layers are visual effects, not the artwork's contact bounds.
          if (sprite.userData.standeeOutline) return;
          const center = sprite.getWorldPosition(new THREE.Vector3());
          const scale = sprite.getWorldScale(new THREE.Vector3());
          const visibleBottomOffset = sprite.userData.visibleBottomOffset as number | undefined;
          bounds.expandByPoint(new THREE.Vector3(
            center.x,
            center.y + (visibleBottomOffset ?? -Math.abs(scale.y) / 2),
            center.z,
          ));
          const visibleTopOffset = sprite.userData.visibleTopOffset as number | undefined;
          bounds.expandByPoint(new THREE.Vector3(
            center.x,
            center.y + (visibleTopOffset ?? Math.abs(scale.y) / 2),
            center.z,
          ));
          return;
        }
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
          const mappedMaterial = material as THREE.Material & { map?: THREE.Texture | null };
          if (!mappedMaterial.map) continue;
          mappedMaterialCount += 1;
          if (mappedMaterial.map.image) loadedTextureMapCount += 1;
        }
        for (const material of materials) {
          const coloredMaterial = material as THREE.Material & { color?: THREE.Color };
          if (coloredMaterial.color?.isColor) materialColors.add(`#${coloredMaterial.color.getHexString()}`);
        }
        bounds.union(new THREE.Box3().setFromObject(mesh));
      });
      if (bounds.isEmpty()) return;
      visibleArtBounds.set(character.id, { bottom: bounds.min.y, top: bounds.max.y });
      refreshSightline();
      if (!props.onVisualBaseContact || isVehicle) return;
      const baseTop = tokenGroup.localToWorld(new THREE.Vector3(0, miniatureBaseTopY, 0)).y;
      props.onVisualBaseContact({
        characterId: character.id,
        kind,
        visibleBottom: bounds.min.y,
        baseTop,
        visibleBounds: {
          min: [bounds.min.x, bounds.min.y, bounds.min.z],
          max: [bounds.max.x, bounds.max.y, bounds.max.z],
        },
        modelScale: token.modelScale ?? 1,
        modelOffsetX: token.modelOffsetX ?? 0,
        modelOffsetY: token.modelOffsetY ?? 0,
        modelOffsetZ: token.modelOffsetZ ?? 0,
        modelRotationX: token.modelRotationX ?? 0,
        modelRotationY: token.modelRotationY ?? 0,
        modelRotationZ: token.modelRotationZ ?? 0,
        modelColor: token.modelColor,
        materialColors: [...materialColors],
        mappedMaterialCount,
        loadedTextureMapCount,
        ...(typeof visualGroup.userData.visibleAlphaBottomInset === 'number'
          ? {
            visibleAlphaTopInset: visualGroup.userData.visibleAlphaTopInset as number,
            visibleAlphaBottomInset: visualGroup.userData.visibleAlphaBottomInset,
          }
          : {}),
        imageScale: token.imageScale ?? 1,
      });
    };

    const cells = footprint(token, board.grid);
    const footprintColor = selected || active ? color.primary : color.border;
    const footprintHighlight = addCells(
      runtime.content, cells, board.grid, footprintColor, isVehicle ? 0.16 : 0.09,
    );
    const outlinePts: number[] = [];
    for (const cell of cells) {
      const points = cellVertices(cell, board.grid);
      for (let i = 0; i < points.length; i++) {
        outlinePts.push(points[i].x, 0.048, points[i].z, points[(i + 1) % points.length].x, 0.048, points[(i + 1) % points.length].z);
      }
    }
    const outlineGeometry = new THREE.BufferGeometry();
    outlineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(outlinePts, 3));
    const outline = new THREE.LineSegments(outlineGeometry, new THREE.LineBasicMaterial({
      color: selected || active ? color.primary : color.border, transparent: !selected && !active, opacity: 0.75,
    }));
    runtime.content.add(outline);
    if (footprintHighlight) {
      runtime.selectionHighlights.set(character.id, { footprint: footprintHighlight, outline });
    }

    const hp = Math.max(0, Math.min(1, character.currentHp / Math.max(1, character.maxHp)));
    const apCount = isVehicle ? 0 : Math.max(0, Math.min(20, Math.floor(character.currentAP)));
    const visualSize = Math.max(token.width, token.length);
    const statusBadges = !isVehicle ? combatStatusBadgesFor(character) : [];
    const statusBadgePalette = {
      border: color.border,
      destructive: color.destructive,
      warning: color.warning,
      warningForeground: color.warningForeground,
    };
    const characterRaceTagIds = !isVehicle ? getCharacterRaceTagIds(character) : [];
    const deviceArtwork = character.combatDevice
      ? board.trapArtworkOverrides?.[character.combatDevice.weaponId]
      : undefined;
    const boardSprite = character.boardAppearance?.boardArtworkSource === 'characterPortrait'
      ? character.portrait ?? character.boardAppearance.imageDataUri
      : character.boardAppearance?.imageDataUri ?? character.portrait;
    const hasCustomCharacterArtwork = !!(token.imageDataUri || boardSprite || character.combatDevice);
    const removeWhiteBackground = !hasCustomCharacterArtwork;
    const characterImage = !isVehicle
      ? token.imageDataUri ?? (character.combatDevice
        ? deviceArtwork?.imageDataUri ?? trapIconSvgDataUri(
          deviceArtwork?.iconId ?? defaultTrapIconId(character.combatDevice.weaponId),
          color.primary,
          color.background,
        )
        : boardSprite ?? defaultRaceStandee3D(character.race, characterRaceTagIds))
      : undefined;
    const trapScale = character.combatDevice ? deviceArtwork?.scale ?? 1 : 1;
    const characterImageScaleMultiplier = !isVehicle
      ? defaultRaceStandeeScaleMultiplier(
        character.race,
        characterRaceTagIds,
        hasCustomCharacterArtwork,
        character.bestiaryTemplateId,
      )
      : 1;
    const characterImageHeight = characterImage
      ? Math.min(1.55, 0.85 * (token.imageScale ?? trapScale))
        * visualSize * characterImageScaleMultiplier * (token.standeeScaleY ?? 1)
      : 0;
    const modelHeight = token.modelDataUri
      ? Math.min(8, Math.max(0.4, visualSize * 0.9)) * (token.modelScale ?? 1)
      : undefined;
    const artHeight = isVehicle
      ? token.modelDataUri
        ? modelHeight!
        : token.extrusionHeight !== undefined
          ? Math.max(0.9, token.extrusionHeight / board.metersPerCell * CELL)
          : 0.95
      : modelHeight !== undefined
        ? figureGroup.position.y + modelHeight
        : characterImage
          ? figureGroup.position.y + (token.modelOffsetY ?? 0) + characterImageHeight
          : figureGroup.position.y + (token.modelOffsetY ?? 0)
            + (/super.?mutant|behemoth/i.test(character.race) ? 1.35 : 1.05);
    const estimatedArtBottom = groundY
      + (isVehicle ? 0 : miniatureBaseTopY)
      + (token.modelOffsetY ?? 0);
    const estimatedArtHeight = isVehicle
      ? artHeight
      : modelHeight !== undefined
        ? modelHeight
        : characterImage
        ? characterImageHeight
        : Math.max(0.1, artHeight - figureGroup.position.y - (token.modelOffsetY ?? 0));
    if (!visibleArtBounds.has(character.id)) {
      visibleArtBounds.set(character.id, {
        bottom: estimatedArtBottom,
        top: estimatedArtBottom + estimatedArtHeight,
      });
      refreshSightline();
    }
    const statusWidth = isVehicle ? Math.max(0.8, visualSize * 0.75) : 0.84;
    const vehicleCrew = isVehicle
      ? vehicleCrewIds(character)
        .map(id => props.characters.find(member => member.id === id))
        .filter((member): member is Character => !!member && !member.inStorage)
      : [];
    const statusGroup = new THREE.Group();
    statusGroup.position.set(
      position.x,
      groundY + (isVehicle || token.modelDataUri ? token.modelOffsetY ?? 0 : 0) + artHeight + 0.32,
      position.y,
    );
    statusGroup.position.x = tokenGroup.position.x;
    statusGroup.position.z = tokenGroup.position.z;
    runtime.tokenStatusGroups.set(character.id, statusGroup);
    statusGroup.quaternion.copy(runtime.camera.quaternion);
    statusGroup.renderOrder = 10000;
    runtime.billboards.push(statusGroup);
    runtime.content.add(statusGroup);
    const statusMaterial = (hex: number) => new THREE.MeshBasicMaterial({
      color: hex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
      // Rear status indicators must respect opaque standee pixels while the
      // standee's alpha-tested transparent pixels leave the depth buffer clear.
      depthTest: true,
      depthWrite: false,
    });
    const missingHealth = new THREE.Mesh(
      new THREE.PlaneGeometry(statusWidth, 0.065),
      statusMaterial(0xb84237),
    );
    missingHealth.renderOrder = 10001;
    statusGroup.add(missingHealth);
    const currentHealth = new THREE.Mesh(
      new THREE.PlaneGeometry(statusWidth, 0.065),
      statusMaterial(0x54a960),
    );
    currentHealth.scale.x = hp;
    currentHealth.position.x = -statusWidth / 2 + statusWidth * hp / 2;
    currentHealth.visible = hp > 0.005;
    currentHealth.renderOrder = 10002;
    statusGroup.add(currentHealth);
    const dots = new THREE.Mesh(createApDotGeometry(apCount), statusMaterial(0x54a960));
    dots.renderOrder = 10002;
    statusGroup.add(dots);
    runtime.tokenVitals.set(character.id, { health: currentHealth, apDots: dots, width: statusWidth, apCount });
    if (vehicleCrew.length > 0) {
      const badgeSize = 0.2;
      const badgeRadius = badgeSize / 2;
      const badgeStep = badgeSize + 0.04;
      const badgeY = -0.16;
      vehicleCrew.forEach((crewMember, index) => {
        const badgeX = vehicleCrewBadgeOffset(index, vehicleCrew.length, badgeStep);
        const portrait = crewMember.portrait ?? defaultRacePortrait(crewMember.race, getCharacterRaceTagIds(crewMember));
        const crewTargetBand = props.targetingHighlights?.find(highlight => highlight.characterId === crewMember.id)?.band;
        const crewTargetColor = crewTargetBand === 'inRange'
          ? color.targetInRange
          : crewTargetBand === 'longRange'
            ? color.targetLongRange
            : crewTargetBand === 'unavailable'
              ? color.targetUnavailable
              : null;
        const crewTargetOpacity = crewTargetBand === 'unavailable' ? 0.15 : 0.3;
        addTexture(runtime, portrait, generation, texture => {
          const base = new THREE.Mesh(
            new THREE.CircleGeometry(badgeRadius, 24),
            new THREE.MeshBasicMaterial({
              color: color.card,
              side: THREE.DoubleSide,
              depthTest: false,
              depthWrite: false,
            }),
          );
          base.position.set(badgeX, badgeY, 0.02);
          base.renderOrder = 10003;
          statusGroup.add(base);

          const badge = new THREE.Mesh(
            new THREE.CircleGeometry(badgeRadius, 24),
            new THREE.MeshBasicMaterial({
              map: texture,
              transparent: true,
              alphaTest: 0.01,
              side: THREE.DoubleSide,
              depthTest: false,
              depthWrite: false,
            }),
          );
        props.onCrewBadgeTextureLoaded?.(crewMember.id);
          badge.position.set(badgeX, badgeY, 0.025);
          badge.renderOrder = 10004;
          badge.userData.boardHit = { kind: 'crew', id: crewMember.id } satisfies BoardHit;
          statusGroup.add(badge);
          runtime.interactive.push(badge);

          if (crewTargetColor) {
            const targetOverlay = new THREE.Mesh(
              new THREE.CircleGeometry(badgeRadius, 24),
              new THREE.MeshBasicMaterial({
                color: crewTargetColor,
                transparent: true,
                opacity: crewTargetOpacity,
                side: THREE.DoubleSide,
                depthTest: false,
                depthWrite: false,
              }),
            );
            targetOverlay.position.set(badgeX, badgeY, 0.03);
            targetOverlay.renderOrder = 10005;
            statusGroup.add(targetOverlay);
          }

          if (crewMember.currentHp <= 0) {
            const deadOverlay = new THREE.Mesh(
              new THREE.CircleGeometry(badgeRadius, 24),
              new THREE.MeshBasicMaterial({
                color: color.destructive,
                transparent: true,
                opacity: 0.3,
                side: THREE.DoubleSide,
                depthTest: false,
                depthWrite: false,
              }),
            );
            deadOverlay.position.set(badgeX, badgeY, 0.03);
            deadOverlay.renderOrder = 10005;
            statusGroup.add(deadOverlay);
          }

          const border = new THREE.Mesh(
            new THREE.RingGeometry(badgeRadius - 0.012, badgeRadius, 24),
            new THREE.MeshBasicMaterial({
              color: runtime.selectedId === crewMember.id ? color.primary : color.border,
              side: THREE.DoubleSide,
              depthTest: false,
              depthWrite: false,
            }),
          );
          border.position.set(badgeX, badgeY, 0.035);
          border.renderOrder = 10006;
          runtime.selectionCrewBorders.set(
            crewMember.id,
            border.material as THREE.MeshBasicMaterial,
          );
          statusGroup.add(border);
          border.material.color.copy(
            runtime.selectedId === crewMember.id ? colorHex(color.primary) : colorHex(color.border),
          );
        }, true);
      });
    }
    const statusBadgeSize = 0.2;
    const statusBadgeX = combatStatusBadgeHorizontalOffset(
      visualSize,
      token.modelScale ?? 1,
      statusBadgeSize,
      CELL,
    );
    statusBadges.forEach((badge, index) => {
      const iconY = -0.32 - statusBadgeSize / 2 - combatStatusBadgeStackOffset(index, statusBadgeSize);
      if (Platform.OS === 'web') {
        addTexture(runtime, combatStatusBadgeDataUri(badge, statusBadgePalette), generation, texture => {
          const icon = new THREE.Mesh(
            new THREE.PlaneGeometry(statusBadgeSize, statusBadgeSize),
            new THREE.MeshBasicMaterial({
              map: texture,
              transparent: true,
              alphaTest: 0.01,
              side: THREE.DoubleSide,
              depthTest: false,
              depthWrite: false,
            }),
          );
          icon.position.set(statusBadgeX, iconY, 0.015);
          icon.renderOrder = 10003;
          statusGroup.add(icon);
        });
      } else {
        const icon = createNativeCombatStatusBadge(badge, statusBadgePalette, statusBadgeSize);
        icon.position.set(statusBadgeX, iconY, 0.015);
        statusGroup.add(icon);
        const figureSpec = badge.kind === 'crouching'
          ? { dataUri: CROUCHING_BADGE_FIGURE_DATA_URI, width: 15, height: 22.5 }
          : badge.kind === 'prone'
            ? { dataUri: PRONE_BADGE_FIGURE_DATA_URI, width: 25, height: 8.3 }
            : badge.kind === 'gas-mask'
              ? { dataUri: GAS_MASK_BADGE_FIGURE_DATA_URI, width: 20, height: 20 }
            : badge.kind === 'chem'
              ? { dataUri: CHEM_BADGE_FIGURE_DATA_URI, width: 20, height: 20 }
            : badge.kind === 'withdrawal'
              ? { dataUri: WITHDRAWAL_BADGE_FIGURE_DATA_URI, width: 20, height: 20 }
              : badge.kind === 'broken-limb'
                ? { dataUri: INJURY_BADGE_FIGURE_DATA_URI, width: 25, height: 10.7 }
                : null;
        if (figureSpec) {
          addTexture(runtime, figureSpec.dataUri, generation, texture => {
            const figureMesh = new THREE.Mesh(
              new THREE.PlaneGeometry(
                statusBadgeSize * figureSpec.width / 32,
                statusBadgeSize * figureSpec.height / 32,
              ),
              new THREE.MeshBasicMaterial({
                map: texture,
                transparent: true,
                alphaTest: 0.01,
                side: THREE.DoubleSide,
                depthTest: false,
                depthWrite: false,
              }),
            );
            figureMesh.position.z = 0.022;
            figureMesh.renderOrder = 10005;
            icon.add(figureMesh);
          });
        }
      }
    });

    if (!isVehicle && props.speakerCharacterIds?.has(character.id)) {
      const speakingIndex = statusBadges.length;
      const speakingY = -0.32 - statusBadgeSize / 2 - combatStatusBadgeStackOffset(speakingIndex, statusBadgeSize);
      const speakingVisible = props.speakingCharacterIds?.has(character.id) === true;
      const registerSpeakingBadge = (icon: THREE.Object3D) => {
        icon.position.set(statusBadgeX, speakingY, 0.015);
        icon.visible = speakingVisible;
        statusGroup.add(icon);
        runtime.speakingBadges.set(character.id, icon);
      };
      if (Platform.OS === 'web') {
        addTexture(runtime, combatStatusBadgeDataUri(SPEAKING_STATUS_BADGE, statusBadgePalette), generation, texture => {
          const icon = new THREE.Mesh(
            new THREE.PlaneGeometry(statusBadgeSize, statusBadgeSize),
            new THREE.MeshBasicMaterial({
              map: texture, transparent: true, alphaTest: 0.01, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
            }),
          );
          icon.renderOrder = 10003;
          registerSpeakingBadge(icon);
        });
      } else {
        const icon = createNativeCombatStatusBadge(SPEAKING_STATUS_BADGE, statusBadgePalette, statusBadgeSize);
        registerSpeakingBadge(icon);
        addTexture(runtime, SPEAKING_BADGE_FIGURE_DATA_URI, generation, texture => {
          const figureMesh = new THREE.Mesh(
            new THREE.PlaneGeometry(statusBadgeSize * 22 / 32, statusBadgeSize * 22 / 32),
            new THREE.MeshBasicMaterial({
              map: texture, transparent: true, alphaTest: 0.01, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
            }),
          );
          figureMesh.position.z = 0.022;
          figureMesh.renderOrder = 10005;
          icon.add(figureMesh);
        });
      }
    }

    const addCharacterStandee = () => {
      if (!isVehicle && shouldUseFo3CharacterModel(character, isFo3RenderingActive())) {
        const figureHeight = Math.min(2.6, 1.0 * Math.max(0.6, visualSize) * characterImageScaleMultiplier);
        void buildFo3Figure(character, characterRaceTagIds, figureHeight, generation, character.id).then(figure => {
          if (!runtime.running || runtime.generation !== generation) { figure?.controller.dispose(); return; }
          if (!figure) { addStandee2D(); return; }
          figure.root.traverse(object => {
            if ((object as THREE.Mesh).isMesh) object.userData.boardHit = { kind: 'token', id: character.id } satisfies BoardHit;
          });
          modelGroup.add(figure.root);
          reportVisualBaseContact('glb', modelGroup);
        }).catch(() => { if (runtime.running && runtime.generation === generation) addStandee2D(); });
        return;
      }
      addStandee2D();
    };

    const addStandee2D = () => {
      if (!characterImage) {
        makeFallbackStandee(modelGroup, character, colorHex(color.primary), token);
        applyCombatantTint(modelGroup);
        reportVisualBaseContact('fallback', modelGroup);
        return;
      }
      addTexture(runtime, characterImage, generation, texture => {
        const directionalStandee = token.standeeDirectional === true;
        const cameraFacingStandee = directionalStandee && token.standeeBillboard !== false;
        const image: THREE.Sprite | THREE.Mesh = directionalStandee
          ? new THREE.Mesh(
            new THREE.PlaneGeometry(1, 1),
            createStandeePlaneMaterial(texture, undefined, removeWhiteBackground, true, 0.08),
          )
          : (() => {
            const material = new THREE.SpriteMaterial({
              map: texture,
              transparent: true,
              alphaTest: 0.08,
              depthTest: true,
              depthWrite: true,
            });
            configureStandeeMaterial(material, undefined, removeWhiteBackground);
            return new THREE.Sprite(material);
          })();
        applyCombatantTint(image);
        const standeeArtGroup = new THREE.Group();
        standeeArtGroup.position.set(
          token.modelOffsetX ?? 0,
          token.modelOffsetY ?? 0,
          token.modelOffsetZ ?? 0,
        );
        if (directionalStandee) {
          const preview = runtime.standeeDirectionPreview?.characterId === character.id
            ? runtime.standeeDirectionPreview.rotation
            : token.standeeRotationY ?? 0;
          standeeArtGroup.rotation.y = cameraFacingStandee ? 0 : -(facing + preview) * Math.PI / 180;
          if (cameraFacingStandee) runtime.billboards.push(standeeArtGroup);
          runtime.standeeDirectionGroups.set(character.id, {
            group: standeeArtGroup,
            facing,
            rotation: preview,
            cameraFacing: cameraFacingStandee,
          });
        }
        figureGroup.add(standeeArtGroup);
        const textureImage = texture.image as { width?: number; height?: number } | null;
        const imageAspect = textureImage?.width && textureImage?.height ? textureImage.width / textureImage.height : 1;
        const scale = token.imageScale ?? trapScale;
        const visualSize = Math.max(token.width, token.length);
        const alphaInsets = visibleAlphaVerticalInsets(texture);
        const alphaBottomInset = alphaInsets?.bottom;
        const alphaTopInset = alphaInsets?.top;
        const imageHeight = textureImage?.height ?? 0;
        const bottomGap = alphaBottomInset !== undefined && imageHeight > 0
          ? Math.max(0, alphaBottomInset / imageHeight) * characterImageHeight
          : 0;
        const topGap = alphaTopInset !== undefined && imageHeight > 0
          ? Math.max(0, alphaTopInset / imageHeight) * characterImageHeight
          : 0;
        image.scale.set(
          Math.min(1.15, 0.85 * scale * imageAspect)
            * visualSize * characterImageScaleMultiplier * (token.standeeScaleX ?? 1),
          characterImageHeight,
          1,
        );
        image.position.set(
          0,
          characterImageHeight / 2 - bottomGap,
          0,
        );
        const themeOutline = colorHex(color.primary);
        const outerTint = themeOutline.clone().multiplyScalar(0.48);
        const outerOutline: THREE.Sprite | THREE.Mesh = directionalStandee
          ? new THREE.Mesh(
            new THREE.PlaneGeometry(1, 1),
            createStandeePlaneMaterial(texture, outerTint, removeWhiteBackground, false, 0.02),
          )
          : new THREE.Sprite(
            createStandeeOutlineMaterial(texture, outerTint, removeWhiteBackground),
          );
        outerOutline.scale.copy(image.scale).multiplyScalar(1.06);
        outerOutline.position.copy(image.position);
        outerOutline.userData.standeeOutline = true;
        outerOutline.renderOrder = 1;
        standeeArtGroup.add(outerOutline);
        const innerTint = themeOutline.clone().lerp(new THREE.Color(0xffffff), 0.3);
        const innerOutline: THREE.Sprite | THREE.Mesh = directionalStandee
          ? new THREE.Mesh(
            new THREE.PlaneGeometry(1, 1),
            createStandeePlaneMaterial(texture, innerTint, removeWhiteBackground, false, 0.02),
          )
          : new THREE.Sprite(
            createStandeeOutlineMaterial(texture, innerTint, removeWhiteBackground),
          );
        innerOutline.scale.copy(image.scale).multiplyScalar(1.03);
        innerOutline.position.copy(image.position);
        innerOutline.userData.standeeOutline = true;
        innerOutline.renderOrder = 2;
        standeeArtGroup.add(innerOutline);
        image.renderOrder = 3;
        if (alphaInsets) {
          image.userData.visibleBottomOffset = -characterImageHeight / 2 + bottomGap;
          image.userData.visibleTopOffset = characterImageHeight / 2 - topGap;
          figureGroup.userData.visibleAlphaTopInset = alphaInsets!.top;
          figureGroup.userData.visibleAlphaBottomInset = alphaInsets.bottom;
        }
        image.userData.boardHit = { kind: 'token', id: character.id } satisfies BoardHit;
        standeeArtGroup.add(image);
        reportVisualBaseContact(token.imageDataUri || (!character.combatDevice && boardSprite) ? 'portrait' : 'fallback');
      }, true, board.animateStandeeGifs === true);
    };

    if (!isVehicle && character.boardAppearance?.styleOverride === true) {
      addCharacterStandee();
    } else if (isVehicle && character.vehicle?.fo3VehicleModel && isFo3RenderingActive()) {
      const recipe = character.vehicle.fo3VehicleModel;
      const fallback = () => addVehicleArtworkExtrusion(
        modelGroup, runtime, board, token, character, color.primary, color.background,
        token.mapIconDataUri ?? token.imageDataUri, generation, targetingOverlay,
      );
      void (async () => {
        let built: Awaited<ReturnType<typeof buildNifModel>> | undefined;
        try {
          if (!hasFo3Asset(recipe.meshPath)) throw new Error(`Local mesh is unavailable: ${recipe.meshPath}`);
          const source = await readFo3AssetSource(recipe.meshPath);
          built = await buildNifModel(source.bytes, { assetSource: source });
          built.root.userData.fo3ModelDispose = built.dispose;
          if (!runtime.running || runtime.generation !== generation) {
            built.dispose();
            return;
          }

          const bounds = new THREE.Box3().setFromObject(built.root);
          const size = bounds.getSize(new THREE.Vector3());
          if (bounds.isEmpty() || size.x < 0.001 || size.z < 0.001) throw new Error('Vehicle mesh has no usable ground footprint.');

          const targetWidth = Math.max(0.35, token.width * CELL * 0.92);
          const targetLength = Math.max(0.35, token.length * CELL * 0.92);
          const fitScale = Math.min(targetWidth / size.x, targetLength / size.z);
          const finalScale = fitScale * Math.max(0.05, Math.min(20, recipe.scale));
          const center = bounds.getCenter(new THREE.Vector3());
          const modelPlacement = new THREE.Group();
          modelPlacement.scale.setScalar(finalScale);
          modelPlacement.rotation.y = -recipe.rotationOffset * Math.PI / 180;
          built.root.position.set(-center.x, -bounds.min.y, -center.z);
          built.root.traverse(object => {
            if (object instanceof THREE.Mesh) object.userData.boardHit = tokenBoardHit;
          });
          modelPlacement.add(built.root);
          modelPlacement.userData.boardHit = tokenBoardHit;
          modelGroup.add(modelPlacement);
          modelGroup.updateMatrixWorld(true);
          const fittedBounds = new THREE.Box3().setFromObject(modelGroup);
          visibleArtBounds.set(character.id, { bottom: fittedBounds.min.y, top: fittedBounds.max.y });
          statusGroup.position.y = fittedBounds.max.y + 0.32;
          refreshSightline();
        } catch {
          built?.dispose();
          if (runtime.running && runtime.generation === generation) fallback();
        }
      })();
    } else if (token.modelDataUri && token.modelFormat) {
      const fallback = () => isVehicle
        ? addVehicleArtworkExtrusion(
          modelGroup, runtime, board, token, character, color.primary, color.background,
          token.mapIconDataUri ?? token.imageDataUri, generation, targetingOverlay,
        )
        : addCharacterStandee();
      installModel(
        modelGroup,
        token,
        character.id,
        modelAppearanceKey(token.modelFormat, token, colorHex(color.primary), targetingOverlay, deadTint ?? undefined),
        reusableModelInstances,
        generation,
        runtime,
        colorHex(color.primary),
        fallback,
        model => {
          applyCombatantTint(model);
          reportVisualBaseContact(token.modelFormat ?? 'stl', modelGroup);
          if (!props.onVisualTexturePixelSample) return;
          let hasLoadedTextureMap = false;
          model.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            if (materials.some(material => {
              const map = (material as THREE.Material & { map?: THREE.Texture | null }).map;
              return !!map?.image;
            })) hasLoadedTextureMap = true;
          });
          if (!hasLoadedTextureMap) return;
          model.updateMatrixWorld(true);
          runtime.textureSampleTargets.set(
            character.id,
            new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3()),
          );
        },
      );
    } else if (isVehicle) {
      addVehicleArtworkExtrusion(
        modelGroup, runtime, board, token, character, color.primary, color.background,
        token.mapIconDataUri ?? token.imageDataUri, generation, targetingOverlay,
      );
    } else {
      addCharacterStandee();
    }
    if (isVehicle && character.vehicle?.capsized) {
      const rollsAlongLength = token.length >= token.width;
      modelGroup.rotation.set(
        rollsAlongLength ? 0 : Math.PI,
        0,
        rollsAlongLength ? Math.PI : 0,
      );
      modelGroup.position.y = artHeight;
    }
    if (attacker || defender) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.035, 6, 40),
        new THREE.MeshBasicMaterial({ color: roleColor, transparent: true, opacity: 0.95 }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(position.x, 0.1, position.y); runtime.content.add(ring);
    }
  }

  for (const instance of reusableModelInstances.values()) disposeModelInstance(instance.model);
  reusableModelInstances.clear();

  for (const obstacle of board.obstacles) {
    const height = obstacle.height;
    if (props.editingObstacleFootprint && props.selectedObstacleId === obstacle.id && height !== undefined && height > 0) {
      const bottom = (obstacle.elevation ?? 0) / board.metersPerCell * CELL;
      const worldHeight = height / board.metersPerCell * CELL;
      const material = new THREE.MeshStandardMaterial({
        color: color.muted, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide,
      });
      for (const cell of obstacleOccupiedCells(obstacle, board.grid)) {
        const center = cellPoint(cell, board.grid, CELL);
        const geometry = board.grid === 'hex'
          ? new THREE.CylinderGeometry(1 / Math.sqrt(3), 1 / Math.sqrt(3), worldHeight, 6)
          : new THREE.BoxGeometry(CELL, worldHeight, CELL);
        const volume = new THREE.Mesh(geometry, material);
        volume.position.set(center.x, bottom + worldHeight / 2, center.y);
        runtime.content.add(volume);
      }
    }
    const vertical = obstacle.displayMode === 'vertical';
    const wallEdge = vertical ? obstacleWallEdgeSegment(obstacle, board.grid, CELL) : null;
    const position = wallEdge?.center ?? cellPoint(obstacle, board.grid, CELL);
    const libraryItem = obstacleLibraryItemFor(obstacle, props.obstacleLibrary);
    const imageUri = libraryItem?.imageDataUri ?? obstacle.imageDataUri;
    const obstacleGroup = new THREE.Group();
    obstacleGroup.position.set(
      position.x,
      (obstacle.elevation ?? 0) / board.metersPerCell * CELL,
      position.y,
    );
    obstacleGroup.rotation.y = wallEdge ? -wallEdge.angleRadians : -obstacle.facing * Math.PI / 180;
    obstacleGroup.userData.boardHit = { kind: 'obstacle', id: obstacle.id } satisfies BoardHit;
    const building = obstacle.displayMode === 'building' ? libraryItem?.building : undefined;
    if (building) {
      const wallHeight = (obstacle.height ?? libraryItem?.defaultHeight ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS)
        / board.metersPerCell * CELL;
      if (libraryItem?.modelDataUri && libraryItem.modelFormat) {
        addBuildingModel(
          obstacleGroup, runtime, board, libraryItem.modelDataUri, libraryItem.modelFormat,
          generation, color.muted, obstacle.width * CELL, wallHeight, obstacle.length * CELL,
          undefined, 0,
          () => addBuildingWalls(obstacleGroup, runtime, board, obstacle, building,
            props.obstacleLibrary, generation, color.muted),
        );
      } else {
        addBuildingWalls(obstacleGroup, runtime, board, obstacle, building,
          props.obstacleLibrary, generation, color.muted);
      }
      if (!board.roofsHidden && building.roofStyle !== 'none') {
        addBuildingRoof(obstacleGroup, runtime, board, obstacle, building, generation, color.muted);
      }
    } else {
      let hasModel = false;
      if (!vertical && libraryItem?.modelDataUri && libraryItem.modelFormat === 'stl') {
        hasModel = installObstacleStl(
          obstacleGroup, runtime, board, obstacle, libraryItem.modelDataUri, generation, color.muted,
        );
      } else if (!vertical && libraryItem?.modelDataUri && libraryItem.modelFormat === 'glb') {
        const height = (obstacle.extrusionHeight ?? libraryItem.defaultExtrusionHeight
          ?? DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS) / board.metersPerCell * CELL;
        addBuildingModel(
          obstacleGroup, runtime, board, libraryItem.modelDataUri, libraryItem.modelFormat,
          generation, color.muted, obstacle.width * CELL, height, obstacle.length * CELL,
          undefined, 0,
          () => addObstacleArtworkExtrusion(obstacleGroup, runtime, board, obstacle, imageUri, generation, color.muted),
        );
        hasModel = true;
      }
      if (!hasModel && !vertical && libraryItem?.fo3ModelPath && isFo3RenderingActive()) {
        const modelPath = libraryItem.fo3ModelPath;
        const showCollision = props.showCollisionMeshes === true && obstacle.collisionEnabled !== false;
        hasModel = true;
        void buildFo3Object(modelPath, CELL / board.metersPerCell).then(object => {
          if (!runtime.running || runtime.generation !== generation) return;
          if (!object) {
            addObstacleArtworkExtrusion(obstacleGroup, runtime, board, obstacle, imageUri, generation, color.muted);
            return;
          }
          if (object.collision) object.collision.visible = showCollision;
          obstacleGroup.add(object.root);
        }).catch(() => {
          if (runtime.running && runtime.generation === generation) {
            addObstacleArtworkExtrusion(obstacleGroup, runtime, board, obstacle, imageUri, generation, color.muted);
          }
        });
      }
      if (!hasModel) {
        addObstacleArtworkExtrusion(obstacleGroup, runtime, board, obstacle, imageUri, generation, color.muted);
      }
    }
    addObstacleHitArea(runtime.content, obstacleOccupiedCells(obstacle, board.grid), board.grid, obstacle.id);
    runtime.content.add(obstacleGroup); runtime.interactive.push(obstacleGroup);
    if (props.selectedObstacleId === obstacle.id && obstacle.displayMode !== 'vertical') {
      addCells(runtime.content, obstacleOccupiedCells(obstacle, board.grid), board.grid, color.primary, 0.3);
    }
  }

  const actor = board.tokens.find(token => token.characterId === props.attackerId);
  const target = board.tokens.find(token => token.characterId === props.defenderId);
  if (!props.cinematicCameraActive && actor && target) {
    const a = cellPoint(actor, board.grid, CELL), b = cellPoint(target, board.grid, CELL);
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(a.x, 0.09, a.y),
      new THREE.Vector3(b.x, 0.09, b.y),
    ]);
    const line = new THREE.Line(
      geometry,
      new THREE.LineDashedMaterial({ color: color.primary, dashSize: 0.25, gapSize: 0.18, transparent: true, opacity: 0.9 }),
    );
    line.computeLineDistances();
    runtime.content.add(line);
  }
  runtime.content.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const opaque = materials.some(material => !material.transparent && !(material instanceof THREE.MeshBasicMaterial));
    mesh.castShadow = atmosphere.lighting.shadowsEnabled && opaque;
    mesh.receiveShadow = atmosphere.lighting.shadowsEnabled && opaque;
  });
  appendShotAnimations(runtime, props);
}

function pickAt(
  runtime: Runtime,
  x: number,
  y: number,
  board: TacticalBoard,
  selectedId?: string | null,
): { cell: BoardCell; hit: BoardHit | null; point: { x: number; y: number }; position: BoardCell } {
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2((x / Math.max(1, runtime.size.width)) * 2 - 1, -(y / Math.max(1, runtime.size.height)) * 2 + 1), runtime.camera);
  const hits = raycaster.intersectObjects(runtime.interactive, true);
  const resolvedHits: Array<{ hit: BoardHit; point: THREE.Vector3; footprint: boolean }> = [];
  for (const intersection of hits) {
    let current: THREE.Object3D | null = intersection.object;
    while (current && !current.userData.boardHit) current = current.parent;
    if (current?.userData.boardHit) {
      resolvedHits.push({
        hit: current.userData.boardHit as BoardHit,
        point: intersection.point,
        footprint: current.userData.boardHitRole === 'obstacle-footprint',
      });
    }
  }
  const floorHit = raycaster.intersectObject(runtime.background, false)[0];
  const groundPoint = floorHit?.point ?? resolvedHits[0]?.point ?? new THREE.Vector3(0, 0, 0);
  const groundCell = pointCell(groundPoint.x, groundPoint.z, board.grid, CELL);
  const nearestHit = resolvedHits[0] ?? null;
  const obstacleHit = nearestHit?.hit.kind === 'obstacle'
    ? board.obstacles.find(item => item.id === nearestHit.hit.id)
    : undefined;
  const obstacleHitCoversGroundCell = !!obstacleHit && (
    obstacleHit.displayMode === 'vertical'
    || obstacleOccupiedCells(obstacleHit, board.grid)
      .some(cell => cell.q === groundCell.q && cell.r === groundCell.r)
  );
  const raisedObstacleArtworkHit = nearestHit?.hit.kind === 'obstacle' && !nearestHit.footprint;
  const pickedHit = nearestHit?.hit.kind === 'obstacle' && !obstacleHitCoversGroundCell && !raisedObstacleArtworkHit
    ? null
    : nearestHit;
  const hit = pickedHit?.hit ?? null;
  const surfacePoint = pickedHit?.point ?? floorHit?.point ?? new THREE.Vector3(0, 0, 0);
  const groundTokens = pickedHit ? [] : board.tokens.filter(token =>
    footprint(token, board.grid).some(cell => cell.q === groundCell.q && cell.r === groundCell.r));
  const groundToken = groundTokens.find(token => token.characterId === selectedId) ?? groundTokens[0];
  const resolvedHit = hit ?? (groundToken ? { kind: 'token' as const, id: groundToken.characterId } : null);
  return {
    cell: resolveBoardPickCell(
      board,
      resolvedHit,
      { x: surfacePoint.x, y: surfacePoint.z },
      { x: groundPoint.x, y: groundPoint.z },
      CELL,
      raisedObstacleArtworkHit,
    ),
    hit: resolvedHit,
    point: { x: groundPoint.x, y: groundPoint.z },
    position: boardPositionFromWorld(groundPoint.x, groundPoint.z, board.grid, CELL),
  };
}

const Board3DCanvas = forwardRef<BoardCanvasHandle, Props>(function Board3DCanvas(props, ref) {
  const colors = useColors();
  const runtimeRef = useRef<Runtime | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onLightning = () => {
      const runtime = runtimeRef.current;
      if (runtime) runtime.lightningAt = performance.now();
    };
    window.addEventListener(ATMOSPHERIC_LIGHTNING_EVENT, onLightning);
    return () => window.removeEventListener(ATMOSPHERIC_LIGHTNING_EVENT, onLightning);
  }, []);
  const previewSnapshotAttemptedRef = useRef(false);
  const propsRef = useRef(props);
  const colorsRef = useRef(colors); colorsRef.current = colors;
  const facingPreviewRef = useRef<Props['facingPreview']>(null);
  const standeeDirectionPreviewRef = useRef<Props['standeeDirectionPreview']>(null);
  const poseRef = useRef<CameraPose>({ theta: 0.65, phi: 0.78, distance: 18, x: 5, z: 5 });
  const cameraLookAtYRef = useRef(0);
  const cinematicSequenceRef = useRef<CinematicCameraSequence | null>(null);
  const cinematicActiveRef = useRef(false);
  const vehicleMovementActiveRef = useRef(false);
  const syncCinematicActive = (active: boolean) => {
    if (cinematicActiveRef.current === active) return;
    cinematicActiveRef.current = active;
    propsRef.current.onCinematicCameraActive?.(active);
  };
  const syncVehicleMovementActive = (active: boolean) => {
    if (vehicleMovementActiveRef.current === active) return;
    vehicleMovementActiveRef.current = active;
    propsRef.current.onVehicleMovementActive?.(active);
  };
  const turnFocusTransitionRef = useRef<TurnFocusTransition | null>(null);
  const queuedTurnFocusRef = useRef<{ x: number; z: number } | null>(null);
  const shotBatchKey = (props.shotAnimations ?? []).map(shot => shot.id).join('|');
  const lastShotBatchKeyRef = useRef(shotBatchKey);
  const layoutRef = useRef({ width: 0, height: 0 });
  const layoutResizeRef = useRef<(width: number, height: number) => void>(() => undefined);
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gestureRef = useRef({
    sx: 0, sy: 0, start: { theta: 0.65, phi: 0.78, distance: 18, x: 5, z: 5 } as CameraPose,
    moved: false, freeMoveStarted: false, startDistance: 0, startMid: null as null | { x: number; y: number }, pinchActive: false, touchCount: 0,
    hit: null as BoardHit | null,
    fogBrushActive: false, fogStrokeMode: null as FogBrushMode | null,
  });
  const fogStrokePointsRef = useRef<FogBrushWorldPoint[]>([]);
  const fogStrokeSizeRef = useRef<FogBrushSize>(1);
  const fogStrokeContinuousRef = useRef(false);
  const fogFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fogFlashCellsRef = useRef<BoardCell[]>([]);
  const fogFlashModeRef = useRef<FogBrushMode | null>(null);
  const fogHoverCellsRef = useRef<BoardCell[]>([]);
  const fogHoverPositionRef = useRef<{ x: number; y: number } | null>(null);
  const fogStrokeRaycasterRef = useRef(new THREE.Raycaster());
  const fogStrokePointerRef = useRef(new THREE.Vector2());
  const fogStrokePlaneRef = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
  const fogStrokeIntersectionRef = useRef(new THREE.Vector3());
  const middleMouseRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    start: CameraPose;
    panMode: boolean;
  } | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [reduceMotion, setReduceMotion] = useState(false);
  const [projectedCombatTexts, setProjectedCombatTexts] = useState<Array<CombatFloatingText & {
    x: number; y: number; opacity: number;
  }>>([]);
  const characterSceneKey = useMemo(() => JSON.stringify(props.characters.map(character => ({
    id: character.id,
    name: character.name,
    type: character.type,
    race: character.race,
    raceTags: getCharacterRaceTagIds(character),
    position: character.position,
    inStorage: character.inStorage,
    vehicle: character.vehicle,
    portrait: character.portrait,
    boardAppearance: character.boardAppearance,
    dead: character.currentHp <= 0,
    badges: combatStatusBadgesFor(character),
  }))), [props.characters]);
  const multiplayer = useOptionalMultiplayer();
  const speakerKey = multiplayer
    ? Object.keys(multiplayer.assignments).map(userId => multiplayer.assignments[userId]).filter(id => !!id && !!multiplayer.playerForCharacter(id)).sort().join('|')
    : '';
  const speakingKey = multiplayer
    ? Object.keys(multiplayer.assignments).map(userId => multiplayer.assignments[userId]).filter(id => !!id && multiplayer.playerForCharacter(id)?.speaking).sort().join('|')
    : '';
  const speakerCharacterIds = useMemo(() => new Set(speakerKey ? speakerKey.split('|') : []), [speakerKey]);
  const speakingCharacterIds = useMemo(() => new Set(speakingKey ? speakingKey.split('|') : []), [speakingKey]);
  propsRef.current = { ...props, reduceMotion, speakerCharacterIds, speakingCharacterIds };
  const buildRef = useRef<(runtime: Runtime) => void>(() => undefined);
  const viewRef = useRef<View | null>(null);

  const focusBoard = (fullBoard: boolean) => {
    const current = propsRef.current;
    const { board } = current;
    const pose = poseRef.current;
    cameraLookAtYRef.current = 0;
    if (fullBoard) {
      const area = battlefieldFitArea(current);
      pose.x = area.centerX;
      pose.z = area.centerZ;
      pose.theta = 0;
      pose.phi = RESET_CAMERA_PHI;
      pose.distance = fitCameraDistanceForArea(
        layoutRef.current.width, layoutRef.current.height, area.areaWidth, area.areaHeight,
      );
    } else {
      const focus = current.initialFocusCell ?? initialCameraFocus(board.tokens, current.activeId)
        ?? { q: (board.columns - 1) / 2, r: (board.rows - 1) / 2 };
      const point = cellPoint(focus, board.grid, CELL);
      pose.x = point.x; pose.z = point.y;
      pose.distance = current.initialCameraDistance ?? (board.tokens.length ? 18 : Math.max(board.columns, board.rows) * 0.62);
    }
  };
  const focusOn = (cell: BoardCell, smooth = false) => {
    const current = propsRef.current;
    const point = cellPoint(cell, current.board.grid, CELL);
    const target = { x: point.x, z: point.y };
    current.centerRef.current = cell;
    if (!smooth) {
      turnFocusTransitionRef.current = null;
      queuedTurnFocusRef.current = null;
      cinematicSequenceRef.current = null;
      poseRef.current.x = target.x;
      poseRef.current.z = target.z;
      cameraLookAtYRef.current = 0;
      current.onCameraPoseChange?.({ ...poseRef.current });
      return;
    }
    if (cinematicSequenceRef.current) {
      queuedTurnFocusRef.current = target;
      return;
    }
    turnFocusTransitionRef.current = {
      from: { x: poseRef.current.x, z: poseRef.current.z },
      to: target,
      startedAt: Date.now(),
      durationMs: 760,
    };
  };
  useImperativeHandle(ref, () => ({
    fit: () => {
      if (cinematicSequenceRef.current) return;
      focusBoard(true);
      if (!cinematicSequenceRef.current) propsRef.current.onCameraPoseChange?.({ ...poseRef.current });
    },
    zoomBy: factor => {
      if (cinematicSequenceRef.current) return;
      poseRef.current.distance = Math.max(2.5, Math.min(1000, poseRef.current.distance / factor));
    },
    focusOn,
  }));

  buildRef.current = runtime => {
    if (!runtime.running || runtime.contextLost || isGlContextLost(runtime)) {
      runtime.contextLost = true;
      return;
    }
    const current = propsRef.current;
    const sequence = cinematicSequenceRef.current;
    const baseSceneProps = {
      ...current,
      attackerId: null,
      defenderId: null,
      sightAttackerId: null,
      sightDefenderId: null,
      sightlineCells: null,
      aimedBodyPart: undefined,
      targetingHighlights: [],
      cinematicCameraActive: !!sequence && !current.reduceMotion,
    };
    const sceneProps = sequence && !current.reduceMotion
      ? { ...baseSceneProps, shotAnimations: sequence.shots }
      : baseSceneProps;
    appendScene(runtime, sceneProps, colorsRef.current);
    // Scene refreshes can coincide with incoming player aim/result updates.
    // Reattach the current transient shots after appendScene clears old meshes.
    appendShotAnimations(runtime, sceneProps);
    syncAimOverlay(runtime, current, colorsRef.current);
    syncFogBrushPreview();
  };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      const runtime = runtimeRef.current;
      if (!runtime?.running) return;
      if (isGlContextLost(runtime)) {
        runtime.contextLost = true;
        return;
      }
      runtime.contextLost = false;
      buildRef.current(runtime);
    });
    return () => subscription.remove();
  }, []);

  const onContextCreate = (gl: ExpoWebGLRenderingContext) => {
    try {
      const renderer = new Renderer({ gl, antialias: true, alpha: false, powerPreference: 'low-power' });
      renderer.setPixelRatio(1);
      const size = layoutRef.current;
      const drawingBufferSize = {
        width: Math.max(1, gl.drawingBufferWidth || size.width),
        height: Math.max(1, gl.drawingBufferHeight || size.height),
      };
      renderer.setSize(drawingBufferSize.width, drawingBufferSize.height, false);
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(42, Math.max(1, size.width) / Math.max(1, size.height), 0.05, 1000);
      camera.up.set(0, 1, 0);
      // Keep diffuse fill below the key light so model facets retain visible depth.
      const ambientLight = new THREE.AmbientLight(0xffffff, 0.55);
      scene.add(ambientLight);
      const sun = new THREE.DirectionalLight(0xffffff, 1.9);
      sun.position.set(-12, 24, 16);
      scene.add(sun, sun.target);
      const fill = new THREE.DirectionalLight(0xffffff, 0.35);
      fill.position.set(12, 12, -10);
      scene.add(fill);
      const environment = new THREE.Group(); scene.add(environment);
      const content = new THREE.Group(); scene.add(content);
      const aimOverlayGroup = new THREE.Group(); scene.add(aimOverlayGroup);
      const fogBrushOverlayGroup = new THREE.Group(); scene.add(fogBrushOverlayGroup);
      const fogStrokeRibbon = createFogStrokeRibbon();
      scene.add(fogStrokeRibbon.group);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
        new THREE.MeshStandardMaterial({ color: colorsRef.current.card, roughness: 1, metalness: 0 }));
      floor.rotation.x = -Math.PI / 2; floor.position.y = -0.02; scene.add(floor);
      const background = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
        new THREE.MeshStandardMaterial({
          color: colorsRef.current.background,
          roughness: 1,
          metalness: 0,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }));
      background.rotation.x = -Math.PI / 2; background.position.y = 0; scene.add(background);
      const runtime: Runtime = {
        gl, renderer, scene, camera, content, environment, aimOverlayGroup, fogBrushOverlayGroup,
        fogStrokeRibbon, visibleArtBounds: new Map(),
        floor, background,
        ambientLight, keyLight: sun, fillLight: fill,
        environmentSkirt: null, weatherParticles: null, skyMaterial: null,
        baseAmbientIntensity: ambientLight.intensity, baseKeyIntensity: sun.intensity,
        lightningAt: Number.NEGATIVE_INFINITY,
        size, raf: null, running: true, generation: 0,
        drawingBufferSize,
        canvas: glCanvasRef.current ?? (gl as ExpoWebGLRenderingContext & { canvas?: HTMLCanvasElement }).canvas ?? null,
        resizeObserver: null,
        removeContextListeners: null,
        contextLost: false,
        interactive: [],
        billboards: [],
        facingGroups: new Map(),
        standeeDirectionGroups: new Map(),
        tokenGroups: new Map(),
        combatMotionGroups: new Map(),
        tokenStatusGroups: new Map(),
        speakingBadges: new Map(),
        tokenVitals: new Map(),
        tokenPaths: new Map(),
        tokenSpeeds: new Map(),
        movementAnimations: new Map(),
        standeeDirectionPreview: propsRef.current.standeeDirectionPreview ?? null,
        animatedGifTextures: new Map(),
        animatedGifDataCache: new Map(),
        animatedGifDecodeCount: 0,
        textureSampleTargets: new Map(),
        modelCache: new Map(),
        modelInstances: new Map(),
        selectionHighlights: new Map(),
        selectionCrewBorders: new Map(),
        selectedId: propsRef.current.selectedId,
        activeId: propsRef.current.activeId,
        shotEffects: [],
      };
      runtimeRef.current = runtime;
      const canvas = runtime.canvas;
      if (Platform.OS === 'web' && canvas) {
        const handleContextLost: EventListener = event => {
          event.preventDefault();
          runtime.contextLost = true;
        };
        const handleContextRestored: EventListener = () => {
          if (!runtime.running) return;
          runtime.contextLost = false;
          buildRef.current(runtime);
          setError('');
        };
        canvas.addEventListener('webglcontextlost', handleContextLost);
        canvas.addEventListener('webglcontextrestored', handleContextRestored);
        runtime.removeContextListeners = () => {
          canvas.removeEventListener('webglcontextlost', handleContextLost);
          canvas.removeEventListener('webglcontextrestored', handleContextRestored);
        };
      }
      if (Platform.OS === 'web' && canvas?.parentElement && typeof ResizeObserver !== 'undefined') {
        runtime.resizeObserver = new ResizeObserver(entries => {
          const bounds = entries[0]?.contentRect;
          if (bounds) layoutResizeRef.current(bounds.width, bounds.height);
        });
        runtime.resizeObserver.observe(canvas.parentElement);
      }
      previewSnapshotAttemptedRef.current = false;
      focusBoard(false);
      buildRef.current(runtime);
       if (!cinematicSequenceRef.current) propsRef.current.onCameraPoseChange?.({ ...poseRef.current });
      setReady(true); setError('');
      let lastFrame = 0;
      const animate = (time: number) => {
        if (!runtime.running) return;
        runtime.raf = requestAnimationFrame(animate);
        if (isGlContextLost(runtime)) {
          runtime.contextLost = true;
          return;
        }
        if (runtime.contextLost) {
          runtime.contextLost = false;
          buildRef.current(runtime);
        }
        const animating = runtime.movementAnimations.size > 0 || runtime.shotEffects.length > 0
          || !!cinematicSequenceRef.current || !!turnFocusTransitionRef.current
          || runtime.animatedGifTextures.size > 0 || runtime.weatherParticles !== null
          || gestureRef.current.fogBrushActive;
        if (time - lastFrame < (animating ? 16 : 32)) return;
        const deltaSeconds = Math.min(0.1, (time - lastFrame) / 1000);
        tickFo3Controllers(runtime.generation, deltaSeconds);
        lastFrame = time;
        const pose = poseRef.current;
        const now = Date.now();
        let cameraLookAtY = cameraLookAtYRef.current;
        const sequence = cinematicSequenceRef.current;
        if (sequence && propsRef.current.cinematicCameraEnabled) {
          if (now >= sequence.endAt) {
            pose.x = sequence.to.x;
            pose.z = sequence.to.z;
            pose.theta = sequence.theta;
            pose.phi = sequence.phi;
            pose.distance = sequence.distance;
            cameraLookAtY = sequence.to.y;
            cinematicSequenceRef.current = null;
            syncCinematicActive(false);
            propsRef.current.onCameraPoseChange?.({ ...pose });
            const queuedFocus = queuedTurnFocusRef.current;
            if (queuedFocus) {
              queuedTurnFocusRef.current = null;
              turnFocusTransitionRef.current = {
                from: { x: pose.x, z: pose.z },
                to: queuedFocus,
                startedAt: now,
                durationMs: 760,
              };
            }
          } else {
            cameraLookAtY = updateCinematicCameraPose(pose, sequence, now);
          }
        } else if (!sequence && turnFocusTransitionRef.current) {
          const transition = turnFocusTransitionRef.current;
          const progress = Math.min(1, Math.max(0, (now - transition.startedAt) / transition.durationMs));
          const eased = progress * progress * (3 - 2 * progress);
          pose.x = transition.from.x + (transition.to.x - transition.from.x) * eased;
          pose.z = transition.from.z + (transition.to.z - transition.from.z) * eased;
          if (progress >= 1) {
            pose.x = transition.to.x;
            pose.z = transition.to.z;
            turnFocusTransitionRef.current = null;
            propsRef.current.onCameraPoseChange?.({ ...pose });
          }
        }
        propsRef.current.centerRef.current = pointCell(pose.x, pose.z, propsRef.current.board.grid, CELL);
        if (Math.abs(pose.phi - RESET_CAMERA_PHI) < 1e-6) camera.up.set(0, 0, -1);
        else camera.up.set(0, 1, 0);
        const horizontal = pose.distance * Math.cos(pose.phi);
        camera.position.set(
          pose.x + horizontal * Math.sin(pose.theta),
          pose.distance * Math.sin(pose.phi),
          pose.z + horizontal * Math.cos(pose.theta),
        );
        cameraLookAtYRef.current = cameraLookAtY;
        camera.lookAt(pose.x, cameraLookAtY, pose.z);
        camera.updateMatrixWorld();
        updateTokenMovementAnimations(runtime, now);
        const movingVehicle = [...runtime.movementAnimations.keys()].some(id =>
          propsRef.current.characters.some(character => character.id === id && !!character.vehicle));
        syncVehicleMovementActive(movingVehicle);
        updateCombatMotionAnimations(runtime, propsRef.current, now);
        propsRef.current.onCombatMotionFrame?.(
          [...runtime.combatMotionGroups].map(([characterId, group]) => ({
            characterId,
            x: group.position.x,
            z: group.position.z,
          })),
        );
        for (const billboard of runtime.billboards) billboard.quaternion.copy(camera.quaternion);
        updateCameraFacingStandeeSides(runtime);
        updateAnimatedGifTextures(runtime, now);
        const floatingTexts = (propsRef.current.floatingCombatTexts ?? []).flatMap(item => {
          const sample = sampleCombatFloatingText(item, now);
          if (!sample.visible) return [];
          const token = propsRef.current.board.tokens.find(candidate => candidate.characterId === item.targetTokenId);
          if (!token) return [];
          const character = propsRef.current.characters.find(candidate => candidate.id === token.characterId);
          const cell = cellPoint(token, propsRef.current.board.grid, CELL);
          const elevation = (token.elevation ?? 0) / Math.max(0.01, propsRef.current.board.metersPerCell) * CELL;
          const headHeight = character?.vehicle ? 1.8 : Math.max(2.2, token.length * 1.25);
          const point = new THREE.Vector3(cell.x, elevation + headHeight, cell.y).project(camera);
          if (point.z < -1 || point.z > 1 || Math.abs(point.x) > 1.2 || Math.abs(point.y) > 1.2) return [];
          return [{
            ...item,
            x: (point.x * 0.5 + 0.5) * runtime.size.width,
            y: (1 - (point.y * 0.5 + 0.5)) * runtime.size.height + sample.yOffset,
            opacity: sample.opacity,
          }];
        });
        setProjectedCombatTexts(current => {
          if (current.length === floatingTexts.length && current.every((item, index) =>
            item.id === floatingTexts[index].id
            && Math.abs(item.x - floatingTexts[index].x) < 0.6
            && Math.abs(item.y - floatingTexts[index].y) < 0.6
            && Math.abs(item.opacity - floatingTexts[index].opacity) < 0.03)) return current;
          return floatingTexts;
        });
        const onShotFrame = propsRef.current.onShotFrame;
        const shotFrames = updateShotAnimations(
          runtime,
          propsRef.current.shotNow ?? now,
          !!onShotFrame,
        );
        updateWeatherParticles(runtime.weatherParticles, deltaSeconds, pose.x, pose.z);
        const flashAge = time - runtime.lightningAt;
        const flashStrength = flashAge >= 0 && flashAge < 340 ? Math.exp(-flashAge / 115) : 0;
        runtime.ambientLight.intensity = runtime.baseAmbientIntensity + flashStrength * 1.3;
        runtime.keyLight.intensity = runtime.baseKeyIntensity + flashStrength * 3.5;
        runtime.skyMaterial?.color.setRGB(
          1 + flashStrength * 1.2,
          1 + flashStrength * 1.15,
          1 + flashStrength * 1.05,
        );
        syncRendererDrawingBuffer(runtime);
        renderer.render(scene, camera);
        for (const [characterId, center] of runtime.textureSampleTargets) {
          const target = center.clone().project(camera);
          if (target.z < -1 || target.z > 1 || Math.abs(target.x) > 1 || Math.abs(target.y) > 1) continue;
          const width = runtime.gl.drawingBufferWidth || size.width;
          const height = runtime.gl.drawingBufferHeight || size.height;
          const x = Math.max(0, Math.min(width - 1, Math.round((target.x * 0.5 + 0.5) * (width - 1))));
          const y = Math.max(0, Math.min(height - 1, Math.round((target.y * 0.5 + 0.5) * (height - 1))));
          const pixel = new Uint8Array(4);
          runtime.gl.readPixels(x, y, 1, 1, runtime.gl.RGBA, runtime.gl.UNSIGNED_BYTE, pixel);
          runtime.textureSampleTargets.delete(characterId);
          propsRef.current.onVisualTexturePixelSample?.({
            characterId,
            red: pixel[0],
            green: pixel[1],
            blue: pixel[2],
            matchesExpectedTexture: pixel[1] > 140 && pixel[2] > 170 && pixel[0] < 140,
          });
        }
        gl.endFrameEXP();
        onShotFrame?.(shotFrames);
        if (!previewSnapshotAttemptedRef.current && propsRef.current.onPreviewSnapshot) {
          previewSnapshotAttemptedRef.current = true;
          void captureModelPreviewSnapshot(gl).then(dataUri => {
            if (runtime.running) propsRef.current.onPreviewSnapshot?.(dataUri);
          }).catch(error => {
            if (runtime.running) {
              propsRef.current.onPreviewSnapshotError?.(
                error instanceof Error ? error.message : tr('Could not capture the 3D obstacle preview.'),
              );
            }
          });
        }
      };
      runtime.raf = requestAnimationFrame(animate);
    } catch (caught) {
      const message = tr('3D rendering could not start. Returning to the 2D board.');
      setError(message); propsRef.current.onFallback(message);
    }
  };

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.().then(setReduceMotion).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduceMotion);
    return () => sub?.remove?.();
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (runtime?.running) appendShotAnimations(runtime, propsRef.current);
  }, [shotBatchKey]);

  useEffect(() => {
    const previousShotBatchKey = lastShotBatchKeyRef.current;
    lastShotBatchKeyRef.current = shotBatchKey;
    if (reduceMotion || !props.cinematicCameraEnabled) {
      cinematicSequenceRef.current = null;
      syncCinematicActive(false);
    } else if (shotBatchKey && shotBatchKey !== previousShotBatchKey) {
      cinematicSequenceRef.current = createCinematicCameraSequence(props, poseRef.current, cameraLookAtYRef.current);
      syncCinematicActive(!!cinematicSequenceRef.current);
      const runtime = runtimeRef.current;
      const sequence = cinematicSequenceRef.current;
      if (runtime?.running && sequence) {
        replaceShotAnimations(runtime, { ...propsRef.current, shotAnimations: sequence.shots });
      }
    }
  }, [reduceMotion, props.cinematicCameraEnabled, shotBatchKey]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (runtime?.running) buildRef.current(runtime);
  }, [props.board, characterSceneKey, reduceMotion, speakerKey,
    props.selectedObstacleId, props.editingObstacleFootprint, props.fogPlayerView, props.showCollisionMeshes, isFo3RenderingActive(),
    colors.background, colors.card, colors.text, colors.primary, colors.destructive, colors.border, colors.muted,
    colors.targetInRange, colors.targetLongRange, colors.targetUnavailable]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (runtime?.running) syncCharacterVitals(runtime, props.characters);
  }, [props.characters]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (runtime?.running) syncAimOverlay(runtime, props, colors);
  }, [
    props.attackerId, props.defenderId, props.sightlineCells, props.sightlineColor, props.burstCone, props.burstTargetIds,
    props.sightAttackerId, props.sightDefenderId, props.aimedBodyPart,
    props.board, props.characters, props.movementRangeCells, props.pathCells, props.pathColor,
    props.impact, props.rings, props.blastZoneCells, props.targetingHighlights,
    colors.primary, colors.destructive, colors.text, colors.warning,
    colors.targetInRange, colors.targetLongRange, colors.targetUnavailable,
  ]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime?.running) return;
    for (const [id, badge] of runtime.speakingBadges) badge.visible = speakingCharacterIds.has(id);
  }, [speakingCharacterIds]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    if (runtime?.running) syncSelectionVisuals(runtime, props, colors);
  }, [props.selectedId, props.activeId, colors.primary, colors.border]);

  useEffect(() => () => {
    syncCinematicActive(false);
    syncVehicleMovementActive(false);
  }, []);

  useEffect(() => {
    const runtime = runtimeRef.current;
    const previous = facingPreviewRef.current;
    const affectedIds = new Set<string>();
    if (previous?.characterId) affectedIds.add(previous.characterId);
    if (props.facingPreview?.characterId) affectedIds.add(props.facingPreview.characterId);
    if (runtime?.running) {
      for (const characterId of affectedIds) {
        const preview = props.facingPreview?.characterId === characterId ? props.facingPreview : null;
        const token = props.board.tokens.find(candidate => candidate.characterId === characterId);
        const boardFacing = token?.facing;
        const facing = preview?.facing ?? boardFacing;
        const group = runtime.facingGroups.get(characterId);
        if (group && facing !== undefined) group.rotation.y = -facing * Math.PI / 180;
        const standee = runtime.standeeDirectionGroups.get(characterId);
        if (standee && facing !== undefined) {
          standee.facing = facing;
          const rotation = props.standeeDirectionPreview?.characterId === characterId
            ? props.standeeDirectionPreview.rotation
            : token?.standeeRotationY ?? 0;
          standee.rotation = rotation;
          if (!standee.cameraFacing) standee.group.rotation.y = -(facing + rotation) * Math.PI / 180;
        }
      }
    }
    facingPreviewRef.current = props.facingPreview ?? null;
  }, [props.facingPreview, props.board.tokens]);

  useEffect(() => {
    const runtime = runtimeRef.current;
    const previous = standeeDirectionPreviewRef.current;
    const affectedIds = new Set<string>();
    if (previous?.characterId) affectedIds.add(previous.characterId);
    if (props.standeeDirectionPreview?.characterId) affectedIds.add(props.standeeDirectionPreview.characterId);
    if (runtime) runtime.standeeDirectionPreview = props.standeeDirectionPreview ?? null;
    if (runtime?.running) {
      for (const characterId of affectedIds) {
        const token = props.board.tokens.find(candidate => candidate.characterId === characterId);
        const standee = runtime.standeeDirectionGroups.get(characterId);
        if (!standee || !token) continue;
        const rotation = props.standeeDirectionPreview?.characterId === characterId
          ? props.standeeDirectionPreview.rotation
          : token.standeeRotationY ?? 0;
        standee.rotation = rotation;
        if (!standee.cameraFacing) standee.group.rotation.y = -(standee.facing + rotation) * Math.PI / 180;
      }
    }
    standeeDirectionPreviewRef.current = props.standeeDirectionPreview ?? null;
  }, [props.standeeDirectionPreview, props.board.tokens]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof WebGLRenderingContext !== 'undefined') return;
    const message = tr('WebGL is unavailable. Returning to the 2D board.');
    setError(message); props.onFallback(message);
  }, [props.onFallback]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!runtimeRef.current?.running) {
        const message = tr('3D rendering could not start. Returning to the 2D board.');
        setError(message); propsRef.current.onFallback(message);
      }
    }, 12_000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => () => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    runtime.running = false;
    if (runtime.raf !== null) cancelAnimationFrame(runtime.raf);
    runtime.resizeObserver?.disconnect();
    runtime.removeContextListeners?.();
    for (const instance of runtime.modelInstances.values()) {
      instance.model.removeFromParent();
      disposeModelInstance(instance.model);
    }
    runtime.modelInstances.clear();
    for (const child of runtime.content.children) disposeObject(child);
    for (const child of runtime.environment.children) disposeObject(child);
    for (const child of runtime.aimOverlayGroup.children) disposeObject(child);
    for (const child of runtime.fogBrushOverlayGroup.children) disposeObject(child);
    disposeObject(runtime.fogStrokeRibbon.group);
    disposeCachedModels(runtime);
    runtime.animatedGifTextures.clear();
    runtime.animatedGifDataCache.clear();
    runtime.animatedGifDecodeCount = 0;
    recordAnimatedGifStats(runtime);
    runtime.floor.geometry.dispose();
    runtime.background.geometry.dispose();
    (runtime.floor.material as THREE.Material).dispose();
    (runtime.background.material as THREE.Material).dispose();
    runtime.renderer.dispose();
    runtimeRef.current = null;
  }, []);

  const updateLayoutSize = (width: number, height: number) => {
    const previousSize = layoutRef.current;
    layoutRef.current = { width, height };
    const runtime = runtimeRef.current;
    if (!runtime) return;
    if (previousSize.width > 0 && previousSize.height > 0
      && (previousSize.width !== width || previousSize.height !== height)) {
      const area = battlefieldFitArea(propsRef.current);
      const previousFit = fitCameraDistanceForArea(
        previousSize.width, previousSize.height, area.areaWidth, area.areaHeight,
      );
      const nextFit = fitCameraDistanceForArea(width, height, area.areaWidth, area.areaHeight);
      poseRef.current.distance = Math.max(2.5, Math.min(1000,
        poseRef.current.distance * nextFit / previousFit));
      if (!cinematicSequenceRef.current) propsRef.current.onCameraPoseChange?.({ ...poseRef.current });
    }
    runtime.size = { width, height };
    runtime.camera.aspect = Math.max(1, width) / Math.max(1, height);
    runtime.camera.updateProjectionMatrix();
    syncRendererDrawingBuffer(runtime);
  };
  layoutResizeRef.current = updateLayoutSize;
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    updateLayoutSize(width, height);
  };
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const handleWindowResize = () => {
      const parent = runtimeRef.current?.canvas?.parentElement;
      const bounds = parent?.getBoundingClientRect();
      if (bounds) layoutResizeRef.current(bounds.width, bounds.height);
    };
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, []);

  const syncFogBrushPreview = () => {
    const runtime = runtimeRef.current;
    if (!runtime?.running) return;
    const state = gestureRef.current;
    const current = propsRef.current;
    if (state.fogBrushActive) return;
    const hasFlash = fogFlashCellsRef.current.length > 0 && fogFlashModeRef.current !== null;
    const mode = hasFlash ? fogFlashModeRef.current : current.fogBrushMode;
    const cells = hasFlash ? fogFlashCellsRef.current : fogHoverCellsRef.current;
    syncFogBrushOverlay(runtime.fogBrushOverlayGroup, cells, current.board.grid, mode ?? null,
      colorsRef.current, hasFlash ? 0.46 : 0.23);
  };
  const screenPointToFogWorld = (runtime: Runtime, x: number, y: number): FogBrushWorldPoint | null => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const pointer = fogStrokePointerRef.current.set(
      (x / Math.max(1, runtime.size.width)) * 2 - 1,
      -(y / Math.max(1, runtime.size.height)) * 2 + 1,
    );
    const raycaster = fogStrokeRaycasterRef.current;
    raycaster.setFromCamera(pointer, runtime.camera);
    const point = raycaster.ray.intersectPlane(fogStrokePlaneRef.current, fogStrokeIntersectionRef.current);
    return point ? { x: point.x, y: point.z } : null;
  };
  const fogBrushCellsAt = (runtime: Runtime, x: number, y: number) => {
    const current = propsRef.current;
    const picked = pickAt(runtime, x, y, current.board, current.selectedId);
    const continuous = current.board.movementMode === 'free';
    return fogBrushFootprint(
      current.board,
      continuous ? picked.position : picked.cell,
      current.fogBrushSize ?? 1,
      continuous,
    );
  };
  const appendFogStrokePoint = (runtime: Runtime, x: number, y: number) => {
    const state = gestureRef.current;
    if (!state.fogBrushActive) return;
    const point = screenPointToFogWorld(runtime, x, y);
    if (!point) return;
    fogHoverPositionRef.current = { x, y };
    const points = fogStrokePointsRef.current;
    const last = points[points.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < CELL * 0.015) return;
    points.push(point);
    appendFogStrokeRibbonPoint(runtime.fogStrokeRibbon, point);
  };
  const updateFogBrushHover = (runtime: Runtime, x: number, y: number) => {
    const current = propsRef.current;
    if (gestureRef.current.fogBrushActive) return;
    fogHoverPositionRef.current = { x, y };
    if (!current.fogBrushMode || current.board.fogOfWarEnabled !== true) {
      fogHoverCellsRef.current = [];
      syncFogBrushPreview();
      return;
    }
    fogHoverCellsRef.current = fogBrushCellsAt(runtime, x, y);
    syncFogBrushPreview();
  };
  const beginFogBrushStroke = (runtime: Runtime, x: number, y: number) => {
    const current = propsRef.current;
    if (gestureRef.current.fogBrushActive) return true;
    if (!current.fogBrushMode || current.board.fogOfWarEnabled !== true) return false;
    if (fogFlashTimerRef.current !== null) clearTimeout(fogFlashTimerRef.current);
    fogFlashTimerRef.current = null;
    fogFlashCellsRef.current = [];
    fogFlashModeRef.current = null;
    fogStrokePointsRef.current = [];
    fogStrokeSizeRef.current = current.fogBrushSize ?? 1;
    fogStrokeContinuousRef.current = current.board.movementMode === 'free';
    gestureRef.current.fogBrushActive = true;
    gestureRef.current.fogStrokeMode = current.fogBrushMode;
    gestureRef.current.moved = true;
    fogHoverCellsRef.current = [];
    beginFogStrokeRibbon(
      runtime.fogStrokeRibbon,
      fogStrokeSizeRef.current,
      current.fogBrushMode === 'hide' ? colorsRef.current.destructive : colorsRef.current.primary,
    );
    syncFogBrushOverlay(runtime.fogBrushOverlayGroup, [], current.board.grid, null, colorsRef.current);
    appendFogStrokePoint(runtime, x, y);
    return true;
  };
  const finishFogBrushStroke = (
    runtime?: Runtime | null,
    x?: number,
    y?: number,
    showFlash = true,
  ) => {
    const state = gestureRef.current;
    if (!state.fogBrushActive) return;
    if (runtime && x !== undefined && y !== undefined) appendFogStrokePoint(runtime, x, y);
    const mode = state.fogStrokeMode;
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
    state.fogBrushActive = false;
    state.fogStrokeMode = null;
    fogStrokePointsRef.current = [];
    if (runtime) runtime.fogStrokeRibbon.group.visible = false;
    if (fogFlashTimerRef.current !== null) clearTimeout(fogFlashTimerRef.current);
    fogFlashTimerRef.current = null;
    if (mode && cells.length) {
      fogFlashCellsRef.current = cells;
      fogFlashModeRef.current = mode;
      if (showFlash) syncFogBrushPreview();
      current.onFogBrushStroke?.(cells, mode);
      if (showFlash) {
        fogFlashTimerRef.current = setTimeout(() => {
          fogFlashTimerRef.current = null;
          fogFlashCellsRef.current = [];
          fogFlashModeRef.current = null;
          syncFogBrushPreview();
        }, 220);
      }
    } else {
      fogFlashCellsRef.current = [];
      fogFlashModeRef.current = null;
    }
    if (showFlash && (!mode || !cells.length)) syncFogBrushPreview();
  };
  useEffect(() => {
    const hover = fogHoverPositionRef.current;
    const runtime = runtimeRef.current;
    if (runtime && hover && !gestureRef.current.fogBrushActive) updateFogBrushHover(runtime, hover.x, hover.y);
    else syncFogBrushPreview();
  }, [
    props.fogBrushMode, props.fogBrushSize, props.board.grid, props.board.movementMode,
    props.board.fogOfWarEnabled, colors.primary, colors.destructive,
  ]);
  useEffect(() => () => {
    if (fogFlashTimerRef.current !== null) clearTimeout(fogFlashTimerRef.current);
    if (gestureRef.current.fogBrushActive) finishFogBrushStroke(runtimeRef.current, undefined, undefined, false);
  }, []);

  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: event => (event.nativeEvent as { button?: number }).button !== 1,
    onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) + Math.abs(gesture.dy) > 2,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: event => {
      const touches = event.nativeEvent.touches ?? [];
      const pose = poseRef.current;
      const state = gestureRef.current;
      state.sx = event.nativeEvent.locationX ?? 0;
      state.sy = event.nativeEvent.locationY ?? 0;
      state.start = { ...pose };
      state.moved = false;
      state.freeMoveStarted = false;
      state.pinchActive = touches.length >= 2;
      state.touchCount = touches.length;
      const runtime = runtimeRef.current;
      state.fogBrushActive = !!(runtime && beginFogBrushStroke(runtime, state.sx, state.sy));
      if (state.fogBrushActive) state.moved = true;
      state.hit = runtime && !state.fogBrushActive
        ? pickAt(runtime, state.sx, state.sy, propsRef.current.board, propsRef.current.selectedId).hit : null;
      state.startDistance = touches.length >= 2 ? Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY) : 0;
      state.startMid = touches.length >= 2 ? {
        x: (touches[0].pageX + touches[1].pageX) / 2,
        y: (touches[0].pageY + touches[1].pageY) / 2,
      } : null;
    },
    onPanResponderMove: (event, gesture) => {
      const state = gestureRef.current, runtime = runtimeRef.current;
      if (!runtime) return;
      if (state.fogBrushActive) {
        state.moved = true;
        appendFogStrokePoint(runtime, state.sx + gesture.dx, state.sy + gesture.dy);
        return;
      }
      if (propsRef.current.blastPlacementActive) {
        if (Math.hypot(gesture.dx, gesture.dy) > 6) state.moved = true;
        if (state.moved) {
          const picked = pickAt(runtime, state.sx + gesture.dx, state.sy + gesture.dy,
            propsRef.current.board, propsRef.current.selectedId);
          propsRef.current.onHover?.(picked.cell, picked.hit, picked.cell);
        }
        return;
      }
      const touches = event.nativeEvent.touches ?? [];
      const start = state.start;
      if (touches.length >= 2) {
        if (!propsRef.current.cameraControlsEnabled || cinematicSequenceRef.current) { state.moved = true; return; }
        const distance = Math.hypot(touches[0].pageX - touches[1].pageX, touches[0].pageY - touches[1].pageY);
        const midpoint = { x: (touches[0].pageX + touches[1].pageX) / 2, y: (touches[0].pageY + touches[1].pageY) / 2 };
        if (state.startDistance <= 0 || state.touchCount < 2) {
          state.start = { ...poseRef.current };
          state.startDistance = distance;
          state.startMid = midpoint;
          state.pinchActive = true;
          state.touchCount = touches.length;
          state.moved = true;
          return;
        }
        poseRef.current.distance = pinchCameraDistance(start.distance, state.startDistance, distance);
        if (propsRef.current.panMode) {
          panPose(poseRef.current, start, midpoint.x - (state.startMid?.x ?? midpoint.x),
            midpoint.y - (state.startMid?.y ?? midpoint.y), runtime.size.height);
        }
        state.pinchActive = true;
        state.touchCount = touches.length;
        state.moved = true;
        return;
      }
      if (state.pinchActive) { state.touchCount = touches.length; state.moved = true; return; }
       if (Math.hypot(gesture.dx, gesture.dy) > 10) state.moved = true;
      if (!state.moved) return;
      if (state.hit?.kind === 'token' && propsRef.current.dragEnabled
        && (propsRef.current.dragTokenId == null || propsRef.current.dragTokenId === state.hit.id)) {
        if (propsRef.current.freeMovementEnabled && !state.freeMoveStarted) {
          state.freeMoveStarted = true;
          propsRef.current.onFreeMoveStart?.(state.hit.id);
        }
        const picked = pickAt(runtime, state.sx + gesture.dx, state.sy + gesture.dy,
          propsRef.current.board, propsRef.current.selectedId);
        propsRef.current.onHover?.(picked.cell, picked.hit, picked.position);
        return;
      }
      if (!propsRef.current.cameraControlsEnabled || cinematicSequenceRef.current) return;
      applyCameraDrag(poseRef.current, start, gesture.dx, gesture.dy, propsRef.current.panMode, runtime.size.height);
    },
    onPanResponderRelease: (event, gesture) => {
      const state = gestureRef.current, runtime = runtimeRef.current;
      if (runtime && state.fogBrushActive) {
        finishFogBrushStroke(runtime, state.sx + gesture.dx, state.sy + gesture.dy);
        state.moved = false; state.freeMoveStarted = false; state.startDistance = 0; state.startMid = null;
        state.pinchActive = false; state.touchCount = 0; state.hit = null;
        return;
      }
      if (!cinematicSequenceRef.current) propsRef.current.onCameraPoseChange?.({ ...poseRef.current });
      if (runtime && !state.moved) {
        const { cell, hit, point, position } = pickAt(runtime, state.sx || event.nativeEvent.locationX || gesture.x0,
          state.sy || event.nativeEvent.locationY || gesture.y0, propsRef.current.board, propsRef.current.selectedId);
        if (propsRef.current.freeMovementActive) propsRef.current.onTap(cell, hit, point, position);
        else propsRef.current.onTap(cell, hit, point);
      } else if (runtime && state.hit?.kind === 'token' && propsRef.current.dragEnabled
        && (propsRef.current.dragTokenId == null || propsRef.current.dragTokenId === state.hit.id) && !state.startMid) {
        const { cell, position } = pickAt(runtime, state.sx + gesture.dx, state.sy + gesture.dy,
          propsRef.current.board, propsRef.current.selectedId);
        if (propsRef.current.freeMovementEnabled) propsRef.current.onDrop(state.hit.id, position, position);
        else propsRef.current.onDrop(state.hit.id, cell);
      }
      state.moved = false; state.freeMoveStarted = false; state.startDistance = 0; state.startMid = null; state.pinchActive = false; state.touchCount = 0; state.hit = null;
        state.fogBrushActive = false; state.fogStrokeMode = null;
    },
    onPanResponderTerminate: () => {
      const state = gestureRef.current;
      if (!cinematicSequenceRef.current) propsRef.current.onCameraPoseChange?.({ ...poseRef.current });
      finishFogBrushStroke(runtimeRef.current);
      state.moved = false;
      state.freeMoveStarted = false;
      state.startDistance = 0;
      state.startMid = null;
      state.pinchActive = false;
      state.touchCount = 0;
      state.hit = null;
      state.fogBrushActive = false;
      state.fogStrokeMode = null;
    },
  })).current;
  const webHover = Platform.OS === 'web' ? {
    onPointerDown: (event: any) => {
      const pointer = event.nativeEvent;
      if (pointer.button !== 1) {
        const runtime = runtimeRef.current;
        const x = pointer.locationX ?? pointer.offsetX;
        const y = pointer.locationY ?? pointer.offsetY;
        if (runtime && x !== undefined && y !== undefined
          && (gestureRef.current.fogBrushActive || beginFogBrushStroke(runtime, x, y))) {
          gestureRef.current.sx = x;
          gestureRef.current.sy = y;
          gestureRef.current.moved = true;
          gestureRef.current.hit = null;
          event.currentTarget?.setPointerCapture?.(pointer.pointerId);
          event.preventDefault?.();
        }
        return;
      }
      event.preventDefault?.();
      const currentTarget = event.currentTarget as { setPointerCapture?: (pointerId: number) => void } | null;
      currentTarget?.setPointerCapture?.(pointer.pointerId);
      if (!propsRef.current.cameraControlsEnabled || cinematicSequenceRef.current) {
        middleMouseRef.current = null;
        return;
      }
      middleMouseRef.current = {
        pointerId: pointer.pointerId,
        x: pointer.clientX,
        y: pointer.clientY,
        start: { ...poseRef.current },
        panMode: !propsRef.current.panMode,
      };
    },
    onPointerMove: (event: any) => {
      const pointer = event.nativeEvent;
      const fogGesture = gestureRef.current;
      if (fogGesture.fogBrushActive) {
        event.preventDefault?.();
        fogGesture.moved = true;
        const runtime = runtimeRef.current;
        const x = pointer.locationX ?? pointer.offsetX;
        const y = pointer.locationY ?? pointer.offsetY;
        if (runtime && x !== undefined && y !== undefined) appendFogStrokePoint(runtime, x, y);
        return;
      }
      const hoverRuntime = runtimeRef.current;
      const hoverX = pointer.locationX ?? pointer.offsetX;
      const hoverY = pointer.locationY ?? pointer.offsetY;
      if (hoverRuntime && hoverX !== undefined && hoverY !== undefined) updateFogBrushHover(hoverRuntime, hoverX, hoverY);
      const middleDrag = middleMouseRef.current;
      if (middleDrag && pointer.pointerId === middleDrag.pointerId) {
        event.preventDefault?.();
        const runtime = runtimeRef.current;
        if (!runtime || !propsRef.current.cameraControlsEnabled || cinematicSequenceRef.current) return;
        applyCameraDrag(
          poseRef.current,
          middleDrag.start,
          pointer.clientX - middleDrag.x,
          pointer.clientY - middleDrag.y,
          middleDrag.panMode,
          runtime.size.height,
        );
        return;
      }
      const current = propsRef.current;
      const runtime = runtimeRef.current;
      if (!current.onHover || !runtime) return;
      if (current.blastPlacementActive && !pointer.buttons) return;
      const x = pointer.locationX ?? pointer.offsetX;
      const y = pointer.locationY ?? pointer.offsetY;
      if (x === undefined || y === undefined) return;
      const picked = pickAt(runtime, x, y, current.board, current.selectedId);
      current.onHover(picked.cell, picked.hit, current.freeMovementActive ? picked.position : picked.cell);
    },
    onPointerUp: (event: any) => {
      const pointer = event.nativeEvent;
      const state = gestureRef.current;
      if (state.fogBrushActive) {
        const runtime = runtimeRef.current;
        event.preventDefault?.();
        const x = pointer.locationX ?? pointer.offsetX;
        const y = pointer.locationY ?? pointer.offsetY;
        finishFogBrushStroke(runtime, x, y);
        if (pointer.pointerId !== undefined && event.currentTarget?.hasPointerCapture?.(pointer.pointerId)) {
          event.currentTarget.releasePointerCapture?.(pointer.pointerId);
        }
        return;
      }
      if (middleMouseRef.current?.pointerId !== pointer.pointerId) return;
      event.preventDefault?.();
      middleMouseRef.current = null;
      if (!cinematicSequenceRef.current) propsRef.current.onCameraPoseChange?.({ ...poseRef.current });
    },
    onPointerCancel: (event: any) => {
      const pointer = event.nativeEvent;
      const state = gestureRef.current;
      if (state.fogBrushActive) {
        finishFogBrushStroke(runtimeRef.current);
        if (pointer.pointerId !== undefined && event.currentTarget?.hasPointerCapture?.(pointer.pointerId)) {
          event.currentTarget.releasePointerCapture?.(pointer.pointerId);
        }
        return;
      }
      if (middleMouseRef.current?.pointerId !== pointer.pointerId) return;
      middleMouseRef.current = null;
      if (!cinematicSequenceRef.current) propsRef.current.onCameraPoseChange?.({ ...poseRef.current });
    },
    onPointerLeave: () => {
      if (gestureRef.current.fogBrushActive) return;
      fogHoverPositionRef.current = null;
      fogHoverCellsRef.current = [];
      syncFogBrushPreview();
    },
    onAuxClick: (event: any) => {
      if (event.nativeEvent.button === 1) event.preventDefault?.();
    },
  } : {};

  return (
    <View ref={viewRef} onLayout={onLayout} style={{ flex: 1, overflow: 'hidden', backgroundColor: colors.background }}>
      <GLView
        nativeRef_EXPERIMENTAL={canvas => {
          glCanvasRef.current = canvas && typeof canvas === 'object' && 'getBoundingClientRect' in canvas
            ? canvas as unknown as HTMLCanvasElement
            : null;
        }}
        onContextCreate={onContextCreate}
        style={{ flex: 1 }}
      />
      <View
        testID="tactical-3d-board-input"
        accessibilityLabel={tr('3D tactical board. Drag to {0}; pinch or use the mouse wheel to zoom.', props.panMode ? tr('Pan camera') : tr('Orbit camera'))}
        accessibilityHint={tr('Drag to pan or orbit using the selected mode. Pinch or use the zoom buttons to zoom.')}
        {...responder.panHandlers}
        {...(webHover as object)}
        {...(Platform.OS === 'web' ? ({
          onWheel: (event: { deltaY: number; preventDefault?: () => void }) => {
            if (!propsRef.current.cameraControlsEnabled || cinematicSequenceRef.current) return;
            event.preventDefault?.();
            poseRef.current.distance = Math.max(2.5, Math.min(1000, poseRef.current.distance * (event.deltaY < 0 ? 0.88 : 1.14)));
            propsRef.current.onCameraPoseChange?.({ ...poseRef.current });
          },
        } as object) : null)}
        style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'transparent', touchAction: 'none' } as object}
      />
      {projectedCombatTexts.map(item => (
        <Text
          key={item.id}
          testID={`tactical-floating-combat-text-${item.id}`}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: item.x,
            top: item.y,
            transform: [{ translateX: -80 }, { translateY: -18 }],
            width: 160,
            color: item.color,
            textAlign: 'center',
            fontSize: 12,
            fontFamily: 'Inter_700Bold',
            letterSpacing: 0.6,
            backgroundColor: colors.background,
            borderColor: item.color,
            borderWidth: 1,
            borderRadius: 6,
            paddingHorizontal: 8,
            paddingVertical: 3,
            textShadowColor: colors.background,
            textShadowOffset: { width: 1, height: 1 },
            textShadowRadius: 3,
            opacity: item.opacity,
          }}
        >
          {item.text}
        </Text>
      ))}
      {!ready && !error ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 12, right: 12, bottom: 12, padding: 8, backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 8 }}>
          <Text style={{ color: colors.text, fontSize: 11 }}>{tr('Preparing the 3D board…')}</Text>
        </View>
      ) : null}
      {error ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 12, right: 12, bottom: 12, padding: 8, backgroundColor: colors.card, borderColor: colors.destructive, borderWidth: 1, borderRadius: 8 }}>
          <Text style={{ color: colors.text, fontSize: 11 }}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
});

function panPose(pose: CameraPose, start: CameraPose, dx: number, dy: number, height: number) {
  const focus = panCameraFocus(start, dx, dy, height);
  pose.x = focus.x;
  pose.z = focus.z;
}

function applyCameraDrag(
  pose: CameraPose,
  start: CameraPose,
  dx: number,
  dy: number,
  panMode: boolean,
  height: number,
) {
  if (panMode) panPose(pose, start, dx, dy, height);
  else {
    pose.theta = start.theta - dx * 0.008;
    pose.phi = clampCameraPhi(start.phi + dy * 0.006);
  }
}

export default Board3DCanvas;
