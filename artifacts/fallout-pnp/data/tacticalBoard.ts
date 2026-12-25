import type { Character, CharacterBoardAppearance, VehicleProfile } from '../context/types.ts';
import type { TrapArtworkOverride } from './trapArtwork.ts';
import {
  DEFAULT_BACKGROUND_SCENERY_ID,
  isBackgroundSceneryId,
  type BackgroundSceneryId,
} from './backgroundScenery.ts';
import {
  DEFAULT_PILOT_TERRAIN_ID, PILOT_TERRAINS, resolveVehiclePerformance, vehicleSystemStatus,
  type PilotTerrainId,
} from './vehicles.ts';
import {
  DEFAULT_TACTICAL_LIGHTING_CONDITION, DEFAULT_TACTICAL_MOON_PHASE,
  DEFAULT_TACTICAL_NORTH_DIRECTION, DEFAULT_TACTICAL_TIME_OF_DAY, DEFAULT_TACTICAL_WEATHER_PRESET_ID,
  isTacticalLightingCondition, isTacticalMoonPhase, isTacticalNorthDirection, isTacticalTimeOfDay,
  isTacticalWeatherPresetId,
  type TacticalLightingCondition, type TacticalMoonPhase, type TacticalTimeOfDay, type TacticalWeatherPresetId,
} from './combatLighting.ts';
import { computeInjuryEffects } from './injuries.ts';
import {
  DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MAX_VEHICLE_EXTRUSION_HEIGHT_METERS,
  MIN_VEHICLE_EXTRUSION_HEIGHT_METERS,
} from './vehicleArtworkConstants.ts';

export interface BoardCell { q: number; r: number }
export type BoardGrid = 'hex' | 'square';
export type BoardMovementMode = 'grid-snap' | 'free';
export type TacticalTerrainPresetId = 'cracked-desert' | 'blasted-city' | 'irradiated-swamp';
export interface BoardPath {
  round: number;
  speedKph: number;
  /** Player's desired speed; speedKph is the legal speed for this vehicle turn. */
  desiredSpeedKph?: number;
  maneuver: 'straight' | 'left' | 'right';
  cells: BoardCell[];
  facing: number;
  check: 'pending' | 'success' | 'failure';
  roll?: number;
  target: number;
  weatherModifier?: number;
  gmPilotBonus?: number;
  night?: boolean;
  /** A failed Pilot roll cannot finish its vehicle turn until crash results are applied. */
  crashResolved?: boolean;
  driverAttackPenalty?: boolean;
  /** Tokens already resolved as collisions on this queued route. */
  collisionExemptions?: string[];
}
export interface VehicleCollisionEvent {
  id: string;
  vehicleCharacterId: string;
  targetCharacterId: string;
  impactCell: BoardCell;
  speedKph: number;
  targetSpeedKph: number;
  round: number;
  sourcePilotFailed: boolean;
  dismissed?: boolean;
}

/** Clear a collision prompt only when its moving vehicle is newly stored. */
export function clearPendingVehicleCollisionForStoredVehicle(
  collision: VehicleCollisionEvent | null,
  previousCharacter: Pick<Character, 'id' | 'inStorage' | 'vehicle'> | undefined,
  nextCharacter: Pick<Character, 'id' | 'inStorage' | 'vehicle'>,
): VehicleCollisionEvent | null {
  if (!collision
    || !previousCharacter?.vehicle
    || previousCharacter.inStorage
    || !nextCharacter.vehicle
    || !nextCharacter.inStorage
    || previousCharacter.id !== nextCharacter.id
    || collision.vehicleCharacterId !== nextCharacter.id) {
    return collision;
  }
  return null;
}

export interface BoardToken extends BoardCell {
  characterId: string;
  width: number;
  length: number;
  facing: number;
  /** Height of the token's ground plane above the board, in meters. */
  elevation?: number;
  imageDataUri?: string;
  /** Selects the 2D icon source only; a 3D character standee continues to use this board artwork. */
  boardArtworkSource?: 'boardArtwork' | 'characterPortrait';
  /** Vehicle-only top-down map artwork; independent of any GLB/STL model override. */
  mapIconDataUri?: string;
  /** Visual thickness of the 3D top-down vehicle artwork; does not change elevation or occupancy. */
  extrusionHeight?: number;
  /** Optional tint for generated vehicle-artwork side faces; undefined samples the artwork. */
  artworkModelColor?: string;
  /** Local yaw correction for vehicle artwork, independent of board-facing direction. */
  artworkRotationY?: number;
  /** Uniform size of the 3D image standee. */
  imageScale?: number;
  /** Independent zoom for the round 2D board icon. */
  iconZoom?: number;
  /** Legacy-named crop offsets used only by the 2D board icon; ignored by the 3D standee. */
  imageOffsetX?: number;
  imageOffsetY?: number;
  /** Independent 3D image-standee bounds; these do not affect the round 2D icon. */
  standeeScaleX?: number;
  standeeScaleY?: number;
  /** Enable an independent front-direction dial for 3D standee art. */
  standeeDirectional?: boolean;
  /** Face the camera and flip a directed standee when viewed from behind; defaults on. */
  standeeBillboard?: boolean;
  /** Local yaw correction relative to the character's facing arrow. */
  standeeRotationY?: number;
  /** Board-only 3D replacement; embedded in campaign JSON for portability. */
  modelDataUri?: string;
  modelFormat?: 'glb' | 'stl';
  modelName?: string;
  modelScale?: number;
  /** Model transforms use board-world units for translation and degrees for rotation. */
  modelOffsetX?: number;
  modelOffsetY?: number;
  modelOffsetZ?: number;
  modelRotationX?: number;
  modelRotationY?: number;
  modelRotationZ?: number;
  /** Optional STL tint and miniature base color, both #RRGGBB. */
  modelColor?: string;
  baseColor?: string;
  speedKph: number;
  path?: BoardPath;
  lastMovedRound?: number;
  movementTurn?: string;
  movedMeters?: number;
  /** Fractional AP movement burden accumulated this turn before threshold rounding. */
  movementApProgress?: number;
  /** Whole AP already charged for movement this turn. */
  movementApCharged?: number;
  driverAttackedRound?: number;
}

const CHARACTER_BOARD_APPEARANCE_KEYS = [
  'imageDataUri', 'styleOverride', 'boardArtworkSource', 'extrusionHeight', 'artworkModelColor', 'imageScale', 'iconZoom', 'imageOffsetX', 'imageOffsetY',
  'standeeScaleX', 'standeeScaleY', 'standeeDirectional', 'standeeBillboard', 'standeeRotationY',
  'artworkRotationY',
  'modelDataUri', 'modelFormat', 'modelName', 'modelScale',
  'modelOffsetX', 'modelOffsetY', 'modelOffsetZ',
  'modelRotationX', 'modelRotationY', 'modelRotationZ',
  'modelColor', 'baseColor',
] as const satisfies readonly (keyof CharacterBoardAppearance)[];

/** Extract board-only visual settings from a legacy token or a partial token patch. */
export function boardAppearanceFromToken(
  token: Partial<BoardToken> | undefined,
): CharacterBoardAppearance | undefined {
  if (!token) return undefined;
  const appearance: CharacterBoardAppearance = {};
  const target = appearance as unknown as Record<string, unknown>;
  const source = token as unknown as Record<string, unknown>;
  for (const key of CHARACTER_BOARD_APPEARANCE_KEYS) {
    if (source[key] !== undefined) target[key] = source[key];
  }
  return Object.keys(appearance).length ? appearance : undefined;
}

/** Preserve explicit undefined values so a user can clear saved artwork or a model. */
export function boardAppearancePatchFromTokenPatch(
  patch: Partial<BoardToken>,
): Partial<CharacterBoardAppearance> {
  const appearance: Partial<CharacterBoardAppearance> = {};
  const target = appearance as unknown as Record<string, unknown>;
  const source = patch as unknown as Record<string, unknown>;
  for (const key of CHARACTER_BOARD_APPEARANCE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(source, key)) target[key] = source[key];
  }
  return appearance;
}

export function mergeCharacterBoardAppearance(
  current: CharacterBoardAppearance | undefined,
  patch: Partial<CharacterBoardAppearance>,
  legacyToken?: Partial<BoardToken>,
): CharacterBoardAppearance {
  const merged: CharacterBoardAppearance = {
    ...(current ?? boardAppearanceFromToken(legacyToken) ?? {}),
  };
  const target = merged as unknown as Record<string, unknown>;
  const changes = patch as unknown as Record<string, unknown>;
  for (const key of CHARACTER_BOARD_APPEARANCE_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(changes, key)) continue;
    if (changes[key] === undefined) delete target[key];
    else target[key] = changes[key];
  }
  return merged;
}

/**
 * Character-owned appearance settings override older map-local token artwork.
 * An empty appearance object is intentional: it also records that legacy art
 * was cleared and should not reappear from a stale map token.
 */
export function applyCharacterBoardAppearance(token: BoardToken, character: Character): BoardToken {
  const appearance = character.boardAppearance;
  if (!appearance) return token;
  let updated: BoardToken | undefined;
  const current = token as unknown as Record<string, unknown>;
  const source = appearance as unknown as Record<string, unknown>;
  for (const key of CHARACTER_BOARD_APPEARANCE_KEYS) {
    if (key === 'styleOverride') continue;
    if (source[key] === undefined) {
      if (Object.prototype.hasOwnProperty.call(current, key)) {
        updated ??= { ...token };
        delete (updated as unknown as Record<string, unknown>)[key];
      }
    } else if (current[key] !== source[key]) {
      updated ??= { ...token };
      (updated as unknown as Record<string, unknown>)[key] = source[key];
    }
  }
  return updated ?? token;
}

/** Merge token edits while treating explicitly undefined optional values as removals. */
export function mergeBoardTokenPatch(token: BoardToken, patch: Partial<BoardToken>): BoardToken {
  const merged = { ...token, ...patch } as BoardToken & Record<string, unknown>;
  for (const key of Object.keys(patch) as (keyof BoardToken)[]) {
    if (patch[key] === undefined) delete merged[key];
  }
  return merged;
}

export type BuildingWallSide = 'north' | 'east' | 'south' | 'west';
export type BuildingRoofStyle = 'none' | 'flat' | 'gable' | 'pyramid' | 'corrugated' | 'ruined';
export type BuildingMaterialId = 'wasteland-wood' | 'wasteland-metal';
export type BuildingWallKind = 'wall' | 'door' | 'window' | 'railing';
export type BuildingPartKind = 'stairs' | 'railing' | 'overhang' | 'bridge';
export interface BuildingGridWall {
  x: number;
  z: number;
  level: number;
  side: BuildingWallSide;
  kind: BuildingWallKind;
  materialId?: string;
}
export interface BuildingGridFloor {
  x: number;
  z: number;
  level: number;
  materialId?: string;
}
export interface BuildingGridPart {
  id: string;
  kind: BuildingPartKind;
  x: number;
  z: number;
  level: number;
  rotation: 0 | 90 | 180 | 270;
  materialId?: string;
}
export interface BuildingGridMaterial {
  id: string;
  name: string;
  builtinId?: BuildingMaterialId;
  textureDataUri?: string;
}
export interface BuildingGridProp {
  id: string;
  libraryItemId: string;
  /** Prop coordinates may use the one-cell perimeter around the floor plan. */
  x: number;
  z: number;
  level: number;
  rotation: number;
  scale: number;
}
export interface BuildingGridLayout {
  width: number;
  depth: number;
  levels: number;
  levelHeight: number;
  walls: BuildingGridWall[];
  floors: BuildingGridFloor[];
  parts: BuildingGridPart[];
  materials: BuildingGridMaterial[];
  /** Decorative library models placed relative to this structure. */
  props?: BuildingGridProp[];
}
export interface BuildingWallTexture {
  textureDataUri?: string;
  materialId?: string;
  repeatX: number;
  repeatY: number;
  /** When false, keep one stretched image instead of repeating it across the face. */
  repeatAtEnds: boolean;
}
export interface BuildingRoofTransform {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  rotationX: number;
  rotationY: number;
  rotationZ: number;
  scale: number;
}
export interface BuildingDefinition {
  walls: Record<BuildingWallSide, BuildingWallTexture>;
  /** Optional square-grid architecture; absent on older saved buildings. */
  gridLayout?: BuildingGridLayout;
  roofMaterialId?: string;
  roofStyle: BuildingRoofStyle;
  /** Vertical corner beams cover wall seams. Missing values default to enabled. */
  cornerBeams?: boolean;
  /** Optional custom color; when omitted, sample the dominant wall-texture color. */
  cornerBeamColor?: string;
  roofTextureDataUri?: string;
  roofRepeatX: number;
  roofRepeatY: number;
  roofModelDataUri?: string;
  roofModelFormat?: 'glb' | 'stl';
  roofModelName?: string;
  roofTransform?: BuildingRoofTransform;
  /** Explicit doorway geometry. Texture transparency remains visual only. */
  doorwaySide?: BuildingWallSide;
  doorwayWidth?: number;
  doorwayHeight?: number;
  doorwayOffset?: number;
  /** A configured doorway can still block movement or sight independently. */
  doorwayBlocksMovement?: boolean;
  doorwayBlocksSight?: boolean;
}

export function createBuildingDefinition(): BuildingDefinition {
  const wall = (): BuildingWallTexture => ({ repeatX: 1, repeatY: 1, repeatAtEnds: false });
  return {
    walls: { north: wall(), east: wall(), south: wall(), west: wall() },
    roofStyle: 'none',
    cornerBeams: true,
    roofRepeatX: 1,
    roofRepeatY: 1,
  };
}

export interface BoardObstacle extends BoardCell {
  id: string;
  name: string;
  /** New placements point at the campaign-wide library; older placements may keep inline art. */
  libraryItemId?: string;
  imageDataUri?: string;
  /** Flat obstacles sit on the ground; vertical obstacles occupy a boundary between cells. */
  displayMode?: 'flat' | 'vertical' | 'building';
  /** Thickness between the two mirrored vertical artwork faces, in meters. */
  thickness?: number;
  /** Neighbor direction for a vertical obstacle: 0–5 on hex grids, 0–3 on square grids. */
  wallEdge?: number;
  width: number;
  length: number;
  facing: number;
  /** Height above the board, in meters. */
  elevation?: number;
  /** Vertical size in meters. Missing height preserves legacy full-height sight blockers. */
  height?: number;
  /** Artwork/model display thickness in meters; visual only and independent of sight rules. */
  extrusionHeight?: number;
  /** Optional local cell offsets from the obstacle anchor; omitted means the anchor hex only. */
  occupiedCells?: BoardCell[];
  /** All obstacle rules are opt-in so legacy sticker records remain visual only. */
  blocksMovement?: boolean;
  blocksSight?: boolean;
  /** Lets a token scale the structure and stand on its upper surface. */
  climbable?: boolean;
  /** Game-asset objects: when on, the model's collision footprint blocks movement and sight. */
  collisionEnabled?: boolean;
  /** Explicit doorway geometry copied from a building definition at placement. */
  buildingRulesVersion?: 1;
  doorwaySide?: BuildingWallSide;
  doorwayWidth?: number;
  doorwayHeight?: number;
  doorwayOffset?: number;
  doorwayBlocksMovement?: boolean;
  doorwayBlocksSight?: boolean;
  providesCover?: boolean;
  difficultTerrain?: boolean;
}
export interface ObstacleLibraryItem {
  id: string;
  name: string;
  imageDataUri?: string;
  /** Captured 3D preview used as the library thumbnail when no authored image is available. */
  modelPreviewDataUri?: string;
  width: number;
  length: number;
  /** Default ground-plane or boundary-wall rendering mode. */
  displayMode?: 'flat' | 'vertical' | 'building';
  /** Default distance between the two faces of a vertical obstacle, in meters. */
  defaultThickness?: number;
  /** Defaults copied to each new map placement made from this library item. */
  defaultHeight?: number;
  defaultExtrusionHeight?: number;
  customSupportHeight?: boolean;
  occupiedCells?: BoardCell[];
  /** Rule defaults copied to each new map placement from this item. */
  blocksMovement?: boolean;
  blocksSight?: boolean;
  climbable?: boolean;
  providesCover?: boolean;
  difficultTerrain?: boolean;
  /** Archive path of a building/object mesh imported from the GM's own game files (never stored). */
  fo3ModelPath?: string;
  collisionEnabled?: boolean;
  modelDataUri?: string;
  modelFormat?: 'glb' | 'stl';
  modelName?: string;
  building?: BuildingDefinition;
}
export function obstacleLibraryItemAssetBytes(item: Pick<ObstacleLibraryItem, 'imageDataUri' | 'modelPreviewDataUri' | 'building'>): number {
  const buildingBytes = item.building
    ? Object.values(item.building.walls).reduce((total, wall) => total + (wall.textureDataUri?.length ?? 0), 0)
      + (item.building.roofTextureDataUri?.length ?? 0)
      + (item.building.gridLayout?.materials.reduce((total, material) => total + (material.textureDataUri?.length ?? 0), 0) ?? 0)
    : 0;
  return (item.imageDataUri?.length ?? 0) + (item.modelPreviewDataUri?.length ?? 0) + buildingBytes;
}
export function effectiveObstacleSupportHeight(
  visualHeight: number,
  customSupportHeight: boolean,
  supportHeight: number,
): number {
  return customSupportHeight ? supportHeight : visualHeight;
}
export interface ObstacleLibrary {
  items: ObstacleLibraryItem[];
  removedPresetIds: string[];
  /** Hidden custom entries stay available to existing map placements until no longer referenced. */
  removedItemIds?: string[];
}
export interface BoardSightline {
  cells: BoardCell[];
  clear: boolean;
  blockingObstacleIds: string[];
  coverObstacleIds: string[];
}
/** Sight checks assume combatants look from a point 1.5 m above their ground plane. */
export const BOARD_SIGHT_EYE_HEIGHT_METERS = 1.5;
export interface TacticalBoard {
  version: 1;
  grid: BoardGrid;
  /** Omitted legacy saves use grid-snap. */
  movementMode?: BoardMovementMode;
  /** Visual outline width; older campaigns omit it and use the default. */
  gridLineWidth?: number;
  /** Optional campaign/map-specific grid color; omitted follows the active theme. */
  gridLineColor?: string;
  metersPerCell: number;
  columns: number;
  rows: number;
  /** Player line-of-sight shroud; omitted legacy saves remain fully revealed. */
  fogOfWarEnabled?: boolean;
  /** Base vision range in grid cells before a character's Perception bonus. */
  baseVisionRange?: number;
  /** Explored cells are retained so unseen terrain can render as a dim memory. */
  exploredCells?: BoardCell[];
  /** GM-painted visibility overrides, retained with the encounter. */
  fogRevealedCells?: BoardCell[];
  fogHiddenCells?: BoardCell[];
  backgroundDataUri?: string;
  /** Bundled built-in ground artwork; an uploaded background takes precedence. */
  terrainPresetId?: TacticalTerrainPresetId;
  /** Map bounds the terrain image originally covered, retained as the map expands. */
  backgroundTextureColumns?: number;
  backgroundTextureRows?: number;
  backgroundScale: number;
  tokens: BoardToken[];
  obstacles: BoardObstacle[];
  /** Campaign-local default trap/mines artwork, retained with this encounter board. */
  trapArtworkOverrides?: Record<string, TrapArtworkOverride>;
  movementTerrain: 1 | 2 | 3;
  /** One map-wide terrain choice used by every vehicle's Pilot check. */
  pilotTerrainId?: PilotTerrainId;
  lightingCondition?: TacticalLightingCondition;
  /** Separate visual weather preset; old maps omit this and retain their legacy mixed-weather rendering. */
  weatherPresetId?: TacticalWeatherPresetId;
  moonPhase?: TacticalMoonPhase;
  /** Local 3D environment toggles; false avoids sky/horizon or weather/solar costs. */
  skyboxEnabled?: boolean;
  /** Procedural 3D horizon scenery. Older boards infer a sensible scenery from terrainPresetId. */
  backgroundSceneryId?: BackgroundSceneryId;
  weatherLightingEnabled?: boolean;
  /** Campaign-synced procedural weather audio; local sound mutes still take precedence. */
  atmosphericSoundEnabled?: boolean;
  timeOfDay?: TacticalTimeOfDay;
  /** Clockwise compass bearing of map north, in degrees. */
  northDirection?: number;
  /** Hides character miniature bases in the 3D renderer while retaining facing arrows. */
  removeBases?: boolean;
  /** Plays animated GIFs used by 3D character standees; false preserves first-frame rendering. */
  animateStandeeGifs?: boolean;
  /** Enables the 3D-only attack camera sequence; ignored by 2D rendering. */
  cinematicCameraEnabled?: boolean;
  /** Allows the combat visualizer to hide roof surfaces while keeping their walls. */
  roofsHidden?: boolean;
}

function gridCellKey(cell: BoardCell): string {
  return `${cell.q}:${cell.r}`;
}

function gridCellWithinBoard(cell: BoardCell, board: TacticalBoard): boolean {
  if (!Number.isInteger(cell.q) || !Number.isInteger(cell.r) || cell.r < 0 || cell.r >= board.rows) return false;
  const column = board.grid === 'hex' ? cell.q + Math.floor(cell.r / 2) : cell.q;
  return column >= 0 && column < board.columns;
}

function nearestGridCell(position: BoardCell, board: TacticalBoard): BoardCell {
  const world = cellPoint(position, board.grid);
  return pointCell(world.x, world.y, board.grid);
}

function nearestUnoccupiedGridCell(
  position: BoardCell,
  board: TacticalBoard,
  occupied: ReadonlySet<string>,
): BoardCell | undefined {
  const target = cellPoint(position, board.grid);
  let nearest: BoardCell | undefined;
  let nearestDistance = Infinity;
  for (let r = 0; r < board.rows; r++) {
    const rowOffset = board.grid === 'hex' ? Math.floor(r / 2) : 0;
    for (let column = 0; column < board.columns; column++) {
      const cell = { q: column - rowOffset, r };
      if (occupied.has(gridCellKey(cell))) continue;
      const center = cellPoint(cell, board.grid);
      const distance = Math.hypot(center.x - target.x, center.y - target.y);
      if (distance < nearestDistance) {
        nearest = cell;
        nearestDistance = distance;
      }
    }
  }
  return nearest;
}

export function withTacticalBoardMovementMode(
  board: TacticalBoard,
  movementMode: BoardMovementMode,
): TacticalBoard {
  if ((board.movementMode ?? 'grid-snap') === movementMode) return board;
  let tokens = board.tokens;
  if (movementMode === 'grid-snap') {
    const blockedCells = new Set(board.obstacles
      .filter(obstacle => obstacle.blocksMovement === true
        && obstacle.climbable !== true
        && obstacle.displayMode !== 'vertical'
        && obstacle.displayMode !== 'building')
      .flatMap(obstacle => obstacleOccupiedCells(obstacle, board.grid).map(gridCellKey)));
    const occupied = new Set(blockedCells);
    const snapped = new Map<number, BoardCell>();

    // Keep tokens already on distinct, usable grid cells in place before assigning
    // destinations to off-grid tokens, so they cannot be displaced by array order.
    board.tokens.forEach((token, index) => {
      if (gridCellWithinBoard(token, board) && !occupied.has(gridCellKey(token))) {
        occupied.add(gridCellKey(token));
        snapped.set(index, { q: token.q, r: token.r });
      }
    });
    board.tokens.forEach((token, index) => {
      if (snapped.has(index)) return;
      const nearest = nearestGridCell(token, board);
      const target = gridCellWithinBoard(nearest, board) && !occupied.has(gridCellKey(nearest))
        ? nearest
        : nearestUnoccupiedGridCell(token, board, occupied);
      if (target) {
        snapped.set(index, target);
        occupied.add(gridCellKey(target));
        return;
      }

      // A board can contain more tokens than available cells. Keep the mode change
      // valid and grid-aligned in that impossible-to-separate overflow case.
      const r = Math.max(0, Math.min(board.rows - 1, nearest.r));
      const rowOffset = board.grid === 'hex' ? Math.floor(r / 2) : 0;
      const column = Math.max(0, Math.min(board.columns - 1, nearest.q + rowOffset));
      snapped.set(index, { q: column - rowOffset, r });
    });
    tokens = board.tokens.map((token, index) => ({ ...token, ...snapped.get(index)! }));
  }
  return {
    ...board,
    movementMode,
    tokens,
  };
}
export interface TacticalMap {
  id: string;
  name: string;
  board: TacticalBoard;
  /** Vehicle crew assignments are map-specific while each map is active. */
  crewLinks: Record<string, {
    pilotCharacterId?: string;
    gunnerCharacterId?: string;
    gunnerWeaponSlotIds?: string[];
    passengerCharacterIds?: Record<string, string>;
  }>;
}
export const MAX_TACTICAL_MAPS = 50;
export const MAX_OBSTACLE_LIBRARY_ITEMS = 50;
export const MAX_OBSTACLE_IMAGE_LENGTH = 16_000_000;
export const MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS = 48_000_000;
export const DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS = 0.625;
/** New obstacle rule/support boxes start at the same height as their default 3D artwork. */
export const DEFAULT_OBSTACLE_HEIGHT_METERS = DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS;
export const DEFAULT_OBSTACLE_THICKNESS_METERS = 0.15;
export const MIN_OBSTACLE_THICKNESS_METERS = 0.025;
export const MAX_OBSTACLE_THICKNESS_METERS = 1;
export const MIN_OBSTACLE_EXTRUSION_HEIGHT_METERS = 0.1;
export const MAX_OBSTACLE_EXTRUSION_HEIGHT_METERS = 10;

const PREMADE_OBSTACLE_PRESET_IDS = new Set([
  'preset-cracked-boulder',
  'preset-rock-formation',
  'preset-junk-pile',
  'preset-junk-fence',
]);

/** Migrates the old 2 m default on built-in obstacle placements to their default visible height. */
export function migratePremadeObstacleHeights(board: TacticalBoard): TacticalBoard {
  let changed = false;
  const obstacles = board.obstacles.map(obstacle => {
    if (!PREMADE_OBSTACLE_PRESET_IDS.has(obstacle.libraryItemId ?? '')
      || obstacle.height !== 2 || obstacle.extrusionHeight !== undefined) return obstacle;
    changed = true;
    return {
      ...obstacle,
      height: DEFAULT_OBSTACLE_HEIGHT_METERS,
      extrusionHeight: DEFAULT_OBSTACLE_EXTRUSION_HEIGHT_METERS,
    };
  });
  return changed ? { ...board, obstacles } : board;
}
export function migratePremadeObstacleHeightsInCampaign(
  tacticalBoard: TacticalBoard,
  tacticalMaps: TacticalMap[] | null,
): { tacticalBoard: TacticalBoard; tacticalMaps: TacticalMap[] | null } {
  return {
    tacticalBoard: migratePremadeObstacleHeights(tacticalBoard),
    tacticalMaps: tacticalMaps?.map(map => ({
      ...map,
      board: migratePremadeObstacleHeights(map.board),
    })) ?? null,
  };
}
export function isTacticalMap(value: unknown): value is TacticalMap {
  if (!value || typeof value !== 'object') return false;
  const map = value as TacticalMap;
  if (typeof map.id !== 'string' || !map.id.trim() || map.id.length > 128
    || typeof map.name !== 'string' || !map.name.trim() || map.name.length > 80
    || !isTacticalBoard(map.board)
    || !map.crewLinks || typeof map.crewLinks !== 'object' || Array.isArray(map.crewLinks)
    || Object.keys(map.crewLinks).length > 500) return false;
  return Object.entries(map.crewLinks).every(([vehicleId, crew]) =>
    !!vehicleId && vehicleId.length <= 128 && !!crew && typeof crew === 'object'
    && !Array.isArray(crew)
    && (crew.pilotCharacterId === undefined || typeof crew.pilotCharacterId === 'string' && crew.pilotCharacterId.length <= 128)
    && (crew.gunnerCharacterId === undefined || typeof crew.gunnerCharacterId === 'string' && crew.gunnerCharacterId.length <= 128)
    && (crew.gunnerWeaponSlotIds === undefined || Array.isArray(crew.gunnerWeaponSlotIds)
      && crew.gunnerWeaponSlotIds.length <= 100
      && crew.gunnerWeaponSlotIds.every(id => typeof id === 'string' && id.length > 0 && id.length <= 128))
    && (crew.passengerCharacterIds === undefined || !!crew.passengerCharacterIds
      && typeof crew.passengerCharacterIds === 'object' && !Array.isArray(crew.passengerCharacterIds)
      && Object.entries(crew.passengerCharacterIds).length <= 100
      && Object.entries(crew.passengerCharacterIds).every(([seat, id]) =>
        /^\d{1,3}$/.test(seat) && Number(seat) > 0 && typeof id === 'string' && id.length <= 128)));
}
export function isTacticalMapCollection(value: unknown): value is TacticalMap[] {
  return Array.isArray(value) && value.length > 0 && value.length <= MAX_TACTICAL_MAPS
    && value.every(isTacticalMap)
    && new Set(value.map(map => map.id)).size === value.length
    && new Set(value.map(map => map.name.trim().toLocaleLowerCase())).size === value.length;
}
export function crewLinksForCharacters(
  characters: readonly Character[],
): TacticalMap['crewLinks'] {
  return Object.fromEntries(characters
    .filter(character => character.vehicle && character.vehicleCrew
      && (character.vehicleCrew.pilotCharacterId || character.vehicleCrew.gunnerCharacterId
        || Object.keys(character.vehicleCrew.passengerCharacterIds ?? {}).length))
    .map(character => [character.id, {
      ...(character.vehicleCrew?.pilotCharacterId ? { pilotCharacterId: character.vehicleCrew.pilotCharacterId } : {}),
      ...(character.vehicleCrew?.gunnerCharacterId ? { gunnerCharacterId: character.vehicleCrew.gunnerCharacterId } : {}),
      ...(character.vehicleCrew?.gunnerWeaponSlotIds?.length
        ? { gunnerWeaponSlotIds: [...character.vehicleCrew.gunnerWeaponSlotIds] } : {}),
      ...(Object.keys(character.vehicleCrew?.passengerCharacterIds ?? {}).length
        ? { passengerCharacterIds: { ...character.vehicleCrew!.passengerCharacterIds } } : {}),
    }]));
}
export type BoardPlacementBlocker =
  | { kind: 'obstacle'; name: string; id: string };
export const MAX_BOARD_ASSET_LENGTH = 6_000_000;
/** Image-only budget; 3D model payloads are not constrained by this image budget. */
export const MAX_BOARD_TOTAL_ASSETS = 18_000_000;
export const DEFAULT_TACTICAL_GRID_LINE_WIDTH = 0.7;
export const MIN_TACTICAL_GRID_LINE_WIDTH = 0.25;
export const MAX_TACTICAL_GRID_LINE_WIDTH = 3;
export const createTacticalBoard = (): TacticalBoard => ({
  version: 1, grid: 'hex', movementMode: 'grid-snap', metersPerCell: 1, columns: 80, rows: 60,
  fogOfWarEnabled: false, baseVisionRange: 8, exploredCells: [], fogRevealedCells: [], fogHiddenCells: [],
  gridLineWidth: DEFAULT_TACTICAL_GRID_LINE_WIDTH,
  backgroundScale: 1, tokens: [], obstacles: [], movementTerrain: 1,
  trapArtworkOverrides: {},
  pilotTerrainId: DEFAULT_PILOT_TERRAIN_ID,
  lightingCondition: DEFAULT_TACTICAL_LIGHTING_CONDITION,
  weatherPresetId: DEFAULT_TACTICAL_WEATHER_PRESET_ID,
  moonPhase: DEFAULT_TACTICAL_MOON_PHASE,
  skyboxEnabled: true,
  backgroundSceneryId: DEFAULT_BACKGROUND_SCENERY_ID,
  weatherLightingEnabled: true,
  atmosphericSoundEnabled: true,
  timeOfDay: DEFAULT_TACTICAL_TIME_OF_DAY,
  northDirection: DEFAULT_TACTICAL_NORTH_DIRECTION,
  removeBases: false,
  animateStandeeGifs: false,
  cinematicCameraEnabled: false,
  roofsHidden: false,
});
/** Shared 2D/3D board bounds, including the hex row spacing used by cellPoint. */
export function boardPlaneDimensions(
  columns: number,
  rows: number,
  grid: BoardGrid,
  cellSize = 1,
): { width: number; height: number } {
  const rowStep = grid === 'hex' ? Math.sqrt(3) / 2 : 1;
  return {
    width: columns * cellSize,
    height: ((rows - 1) * rowStep + 1) * cellSize,
  };
}
function isBoardImageWithLimit(value: unknown, maxLength: number): value is string {
  if (typeof value !== 'string' || value.length > maxLength) return false;
  const match = value.match(/^data:image\/(png|jpeg|webp|gif);base64,([a-z0-9+/]+={0,2})$/i);
  if (!match || match[2].length % 4 !== 0) return false;
  // Verify the file header too; a MIME label alone is not validation.
  const header = match[2].slice(0, 16);
  return match[1].toLowerCase() === 'png' ? header.startsWith('iVBORw0KGgo')
    : match[1].toLowerCase() === 'jpeg' ? header.startsWith('/9j/')
      : match[1].toLowerCase() === 'gif' ? /^R0lGOD[dl]h/.test(header)
        : header.startsWith('UklGR');
}
export function isBoardImage(value: unknown): value is string {
  return isBoardImageWithLimit(value, MAX_BOARD_ASSET_LENGTH);
}
export function isObstacleImage(value: unknown): value is string {
  return isBoardImageWithLimit(value, MAX_OBSTACLE_IMAGE_LENGTH);
}
export function isBoardModel(value: unknown, format: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (format !== 'glb' && format !== 'stl') return false;
  const mime = format === 'glb' ? 'model/gltf-binary' : 'model/stl';
  const match = value.match(new RegExp(`^data:${mime};base64,([a-z0-9+/]+={0,2})$`, 'i'));
  return !!match && match[1].length % 4 === 0;
}
export function isCharacterBoardAppearance(value: unknown): value is CharacterBoardAppearance {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const appearance = value as Record<string, unknown>;
  const finite = (field: string, min: number, max: number) => appearance[field] === undefined
    || (typeof appearance[field] === 'number'
      && Number.isFinite(appearance[field])
      && (appearance[field] as number) >= min
      && (appearance[field] as number) <= max);
  const color = (field: string) => appearance[field] === undefined
    || (typeof appearance[field] === 'string' && /^#[0-9a-f]{6}$/i.test(appearance[field] as string));
  return (appearance.imageDataUri === undefined || isBoardImage(appearance.imageDataUri))
    && (appearance.styleOverride === undefined || typeof appearance.styleOverride === 'boolean')
    && (appearance.boardArtworkSource === undefined
      || appearance.boardArtworkSource === 'boardArtwork'
      || appearance.boardArtworkSource === 'characterPortrait')
    && finite('extrusionHeight', MIN_VEHICLE_EXTRUSION_HEIGHT_METERS, MAX_VEHICLE_EXTRUSION_HEIGHT_METERS)
    && color('artworkModelColor')
    && (appearance.modelDataUri === undefined || isBoardModel(appearance.modelDataUri, appearance.modelFormat))
    && (appearance.modelFormat === undefined || appearance.modelFormat === 'glb' || appearance.modelFormat === 'stl')
    && (appearance.modelName === undefined
      || (typeof appearance.modelName === 'string' && appearance.modelName.length <= 60))
    && finite('imageScale', 0.25, 4)
    && finite('iconZoom', 0.25, 4)
    && finite('imageOffsetX', -1, 1)
    && finite('imageOffsetY', -1, 1)
    && finite('standeeScaleX', 0.25, 4)
    && finite('standeeScaleY', 0.25, 4)
    && (appearance.standeeDirectional === undefined || typeof appearance.standeeDirectional === 'boolean')
    && (appearance.standeeBillboard === undefined || typeof appearance.standeeBillboard === 'boolean')
    && finite('standeeRotationY', -3600, 3600)
    && finite('artworkRotationY', -3600, 3600)
    && finite('modelScale', 0.2, 3)
    && finite('modelOffsetX', -10, 10)
    && finite('modelOffsetY', -10, 10)
    && finite('modelOffsetZ', -10, 10)
    && finite('modelRotationX', -3600, 3600)
    && finite('modelRotationY', -3600, 3600)
    && finite('modelRotationZ', -3600, 3600)
    && color('modelColor')
    && color('baseColor');
}
const finite = (n: unknown, min: number, max: number) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
const cellValid = (v: BoardCell) => v && Number.isInteger(v.q) && Number.isInteger(v.r) && finite(v.q, -4096, 4096) && finite(v.r, -4096, 4096);
const positionValid = (v: BoardCell) => v && finite(v.q, -4096, 4096) && finite(v.r, -4096, 4096);
export function isTacticalBoard(value: unknown): value is TacticalBoard {
  if (!value || typeof value !== 'object') return false;
  const b = value as TacticalBoard;
  if (b.version !== 1 || !['hex', 'square'].includes(b.grid)
    || (b.movementMode !== undefined && !['grid-snap', 'free'].includes(b.movementMode))
    || !finite(b.metersPerCell, 0.25, 100) || !finite(b.columns, 10, 200) || !finite(b.rows, 10, 200)
    || !Number.isInteger(b.columns) || !Number.isInteger(b.rows)
    || (b.fogOfWarEnabled !== undefined && typeof b.fogOfWarEnabled !== 'boolean')
    || (b.baseVisionRange !== undefined && !finite(b.baseVisionRange, 1, 200))
    || (b.exploredCells !== undefined && (!Array.isArray(b.exploredCells) || b.exploredCells.length > b.columns * b.rows || !b.exploredCells.every(cellValid)))
    || (b.fogRevealedCells !== undefined && (!Array.isArray(b.fogRevealedCells) || b.fogRevealedCells.length > b.columns * b.rows || !b.fogRevealedCells.every(cellValid)))
    || (b.fogHiddenCells !== undefined && (!Array.isArray(b.fogHiddenCells) || b.fogHiddenCells.length > b.columns * b.rows || !b.fogHiddenCells.every(cellValid)))
    || (b.removeBases !== undefined && typeof b.removeBases !== 'boolean')
    || (b.animateStandeeGifs !== undefined && typeof b.animateStandeeGifs !== 'boolean')
    || (b.cinematicCameraEnabled !== undefined && typeof b.cinematicCameraEnabled !== 'boolean')
    || (b.roofsHidden !== undefined && typeof b.roofsHidden !== 'boolean')
    || (b.lightingCondition !== undefined && !isTacticalLightingCondition(b.lightingCondition))
    || (b.weatherPresetId !== undefined && !isTacticalWeatherPresetId(b.weatherPresetId))
    || (b.moonPhase !== undefined && !isTacticalMoonPhase(b.moonPhase))
    || (b.skyboxEnabled !== undefined && typeof b.skyboxEnabled !== 'boolean')
    || (b.backgroundSceneryId !== undefined && !isBackgroundSceneryId(b.backgroundSceneryId))
    || (b.weatherLightingEnabled !== undefined && typeof b.weatherLightingEnabled !== 'boolean')
    || (b.atmosphericSoundEnabled !== undefined && typeof b.atmosphericSoundEnabled !== 'boolean')
    || (b.timeOfDay !== undefined && !isTacticalTimeOfDay(b.timeOfDay))
    || (b.northDirection !== undefined && !isTacticalNorthDirection(b.northDirection))
    || (b.pilotTerrainId !== undefined && !PILOT_TERRAINS.some(terrain => terrain.id === b.pilotTerrainId))
    || (b.gridLineWidth !== undefined && !finite(b.gridLineWidth, MIN_TACTICAL_GRID_LINE_WIDTH, MAX_TACTICAL_GRID_LINE_WIDTH))
    || (b.gridLineColor !== undefined && (typeof b.gridLineColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(b.gridLineColor)))
    || ((b.backgroundTextureColumns === undefined) !== (b.backgroundTextureRows === undefined))
    || (b.backgroundTextureColumns !== undefined
      && (!finite(b.backgroundTextureColumns, 10, 200) || !Number.isInteger(b.backgroundTextureColumns)))
    || (b.backgroundTextureRows !== undefined
      && (!finite(b.backgroundTextureRows, 10, 200) || !Number.isInteger(b.backgroundTextureRows)))
    || !finite(b.backgroundScale, 0.1, 10) || ![1, 2, 3].includes(b.movementTerrain)
    || (b.backgroundDataUri !== undefined && !isBoardImage(b.backgroundDataUri))
    || (b.trapArtworkOverrides !== undefined && (
      !b.trapArtworkOverrides
      || typeof b.trapArtworkOverrides !== 'object'
      || Array.isArray(b.trapArtworkOverrides)
      || Object.keys(b.trapArtworkOverrides).length > 256
      || !Object.entries(b.trapArtworkOverrides).every(([weaponId, artwork]) =>
        !!weaponId && weaponId.length <= 128
        && !!artwork && typeof artwork === 'object' && !Array.isArray(artwork)
        && typeof artwork.iconId === 'string'
        && /^[a-z0-9_-]{1,64}$/i.test(artwork.iconId)
        && (artwork.imageDataUri === undefined || isBoardImage(artwork.imageDataUri))
        && (artwork.scale === undefined || finite(artwork.scale, 0.5, 2.5))
      )
    ))
    || (b.terrainPresetId !== undefined
      && b.terrainPresetId !== 'cracked-desert'
      && b.terrainPresetId !== 'blasted-city'
      && b.terrainPresetId !== 'irradiated-swamp')
    || !Array.isArray(b.tokens) || b.tokens.length > 200
    || !Array.isArray(b.obstacles) || b.obstacles.length > 100) return false;
  const shape = (
    t: BoardToken | BoardObstacle,
    imageValidator = isBoardImage,
    allowFreePosition = false,
  ) => (allowFreePosition ? positionValid(t) : cellValid(t))
    && finite(t.width, 1, 20) && finite(t.length, 1, 20)
    && Number.isInteger(t.width) && Number.isInteger(t.length) && finite(t.facing, -3600, 3600)
    && (t.imageDataUri === undefined || imageValidator(t.imageDataUri));
  if (!b.tokens.every(t => t && shape(t, isBoardImage, b.movementMode === 'free') && typeof t.characterId === 'string' && t.characterId.length > 0
    && (t.boardArtworkSource === undefined
      || t.boardArtworkSource === 'boardArtwork'
      || t.boardArtworkSource === 'characterPortrait')
    && (t.mapIconDataUri === undefined || isBoardImage(t.mapIconDataUri))
    && (t.modelDataUri === undefined || isBoardModel(t.modelDataUri, t.modelFormat))
    && (t.modelFormat === undefined || t.modelFormat === 'glb' || t.modelFormat === 'stl')
    && (t.modelName === undefined || (typeof t.modelName === 'string' && t.modelName.length <= 60))
    && (t.modelScale === undefined || finite(t.modelScale, 0.2, 3))
    && (t.modelOffsetX === undefined || finite(t.modelOffsetX, -10, 10))
    && (t.modelOffsetY === undefined || finite(t.modelOffsetY, -10, 10))
    && (t.modelOffsetZ === undefined || finite(t.modelOffsetZ, -10, 10))
    && (t.modelRotationX === undefined || finite(t.modelRotationX, -3600, 3600))
    && (t.modelRotationY === undefined || finite(t.modelRotationY, -3600, 3600))
    && (t.modelRotationZ === undefined || finite(t.modelRotationZ, -3600, 3600))
    && (t.modelColor === undefined || (typeof t.modelColor === 'string' && /^#[0-9a-f]{6}$/i.test(t.modelColor)))
    && (t.artworkModelColor === undefined || (typeof t.artworkModelColor === 'string' && /^#[0-9a-f]{6}$/i.test(t.artworkModelColor)))
    && (t.baseColor === undefined || (typeof t.baseColor === 'string' && /^#[0-9a-f]{6}$/i.test(t.baseColor)))
    && finite(t.speedKph, 0, 2000) && (t.lastMovedRound === undefined || (Number.isInteger(t.lastMovedRound) && t.lastMovedRound >= 0))
    && (t.movementTurn === undefined || typeof t.movementTurn === 'string')
    && (t.movedMeters === undefined || finite(t.movedMeters, 0, 100000))
    && (t.movementApProgress === undefined || finite(t.movementApProgress, 0, 100000))
    && (t.movementApCharged === undefined
      || (Number.isInteger(t.movementApCharged) && finite(t.movementApCharged, 0, 100000)))
    && (t.driverAttackedRound === undefined || (Number.isInteger(t.driverAttackedRound) && t.driverAttackedRound >= 0))
    && (t.imageScale === undefined || finite(t.imageScale, 0.25, 4))
    && (t.iconZoom === undefined || finite(t.iconZoom, 0.25, 4))
    && (t.imageOffsetX === undefined || finite(t.imageOffsetX, -1, 1))
    && (t.imageOffsetY === undefined || finite(t.imageOffsetY, -1, 1))
    && (t.standeeScaleX === undefined || finite(t.standeeScaleX, 0.25, 4))
    && (t.standeeScaleY === undefined || finite(t.standeeScaleY, 0.25, 4))
    && (t.standeeDirectional === undefined || typeof t.standeeDirectional === 'boolean')
    && (t.standeeBillboard === undefined || typeof t.standeeBillboard === 'boolean')
    && (t.standeeRotationY === undefined || finite(t.standeeRotationY, -3600, 3600))
    && (t.artworkRotationY === undefined || finite(t.artworkRotationY, -3600, 3600))
    && (t.elevation === undefined || finite(t.elevation, -100, 100))
    && (t.extrusionHeight === undefined || finite(
      t.extrusionHeight, MIN_VEHICLE_EXTRUSION_HEIGHT_METERS, MAX_VEHICLE_EXTRUSION_HEIGHT_METERS,
    ))
    && (t.path === undefined || (Number.isInteger(t.path.round) && t.path.round >= 1
      && finite(t.path.speedKph, 0, 2000) && ['straight', 'left', 'right'].includes(t.path.maneuver)
      && (t.path.desiredSpeedKph === undefined || finite(t.path.desiredSpeedKph, 0, 2000))
      && finite(t.path.facing, -3600, 3600) && finite(t.path.target, 0, 200)
      && (t.path.weatherModifier === undefined || finite(t.path.weatherModifier, -200, 200))
      && (t.path.gmPilotBonus === undefined || finite(t.path.gmPilotBonus, -200, 200))
      && (t.path.night === undefined || typeof t.path.night === 'boolean')
      && (t.path.crashResolved === undefined || typeof t.path.crashResolved === 'boolean')
      && ['pending', 'success', 'failure'].includes(t.path.check)
      && (t.path.driverAttackPenalty === undefined || typeof t.path.driverAttackPenalty === 'boolean')
      && (t.path.collisionExemptions === undefined || (Array.isArray(t.path.collisionExemptions)
        && t.path.collisionExemptions.length <= 100
        && t.path.collisionExemptions.every(id => typeof id === 'string' && id.length > 0 && id.length <= 128)))
      && (t.path.roll === undefined || (Number.isInteger(t.path.roll) && finite(t.path.roll, 1, 100)))
      && Array.isArray(t.path.cells) && t.path.cells.length > 0 && t.path.cells.length <= 1024 && t.path.cells.every(cellValid))))) return false;
  if (!b.obstacles.every(o => o && shape(o, isObstacleImage)
    && ((typeof o.libraryItemId === 'string' && !!o.libraryItemId && o.libraryItemId.length <= 128)
      || isObstacleImage(o.imageDataUri))
    && typeof o.id === 'string' && !!o.id && o.id.length <= 128
    && typeof o.name === 'string' && o.name.length <= 60
    && (o.occupiedCells === undefined || (Array.isArray(o.occupiedCells) && o.occupiedCells.length > 0
      && o.occupiedCells.length <= 100 && o.occupiedCells.every(cellValid)
      && new Set(o.occupiedCells.map(c => `${c.q}:${c.r}`)).size === o.occupiedCells.length))
    && (o.blocksMovement === undefined || typeof o.blocksMovement === 'boolean')
    && (o.blocksSight === undefined || typeof o.blocksSight === 'boolean')
    && (o.climbable === undefined || typeof o.climbable === 'boolean')
    && (o.collisionEnabled === undefined || typeof o.collisionEnabled === 'boolean')
    && (o.buildingRulesVersion === undefined || o.buildingRulesVersion === 1)
    && (o.doorwaySide === undefined || BUILDING_WALL_SIDES.includes(o.doorwaySide))
    && (o.doorwayWidth === undefined || finite(o.doorwayWidth, 0.2, 20))
    && (o.doorwayHeight === undefined || finite(o.doorwayHeight, 0.2, 20))
    && (o.doorwayOffset === undefined || finite(o.doorwayOffset, 0, 20))
    && (o.doorwayBlocksMovement === undefined || typeof o.doorwayBlocksMovement === 'boolean')
    && (o.doorwayBlocksSight === undefined || typeof o.doorwayBlocksSight === 'boolean')
    && (o.providesCover === undefined || typeof o.providesCover === 'boolean')
     && (o.difficultTerrain === undefined || typeof o.difficultTerrain === 'boolean')
     && (o.displayMode === undefined || o.displayMode === 'flat' || o.displayMode === 'vertical' || o.displayMode === 'building')
    && (o.thickness === undefined || finite(
      o.thickness, MIN_OBSTACLE_THICKNESS_METERS, MAX_OBSTACLE_THICKNESS_METERS,
    ))
    && (o.wallEdge === undefined || (Number.isInteger(o.wallEdge) && finite(o.wallEdge, 0, 5)))
    && (o.elevation === undefined || finite(o.elevation, -100, 100))
    && (o.height === undefined || finite(o.height, 0, 100))
    && (o.extrusionHeight === undefined || finite(
      o.extrusionHeight, MIN_OBSTACLE_EXTRUSION_HEIGHT_METERS, MAX_OBSTACLE_EXTRUSION_HEIGHT_METERS,
    )))) return false;
  if (new Set(b.tokens.map(t => t.characterId)).size !== b.tokens.length || new Set(b.obstacles.map(o => o.id)).size !== b.obstacles.length) return false;
  return (b.backgroundDataUri?.length ?? 0)
    + Object.values(b.trapArtworkOverrides ?? {}).reduce((total, artwork) => total + (artwork.imageDataUri?.length ?? 0), 0)
    + [...b.tokens, ...b.obstacles].reduce((n, t) =>
      n + (t.imageDataUri?.length ?? 0) + ('mapIconDataUri' in t ? t.mapIconDataUri?.length ?? 0 : 0), 0)
    <= MAX_BOARD_TOTAL_ASSETS;
}

const BUILDING_WALL_SIDES: readonly BuildingWallSide[] = ['north', 'east', 'south', 'west'];
export function isBuildingDefinition(value: unknown): value is BuildingDefinition {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const building = value as BuildingDefinition;
  const validRepeat = (count: unknown) => typeof count === 'number'
    && Number.isInteger(count) && count >= 1 && count <= 32;
  const validTransform = building.roofTransform === undefined || (!!building.roofTransform
    && finite(building.roofTransform.offsetX, -10, 10)
    && finite(building.roofTransform.offsetY, -10, 10)
    && finite(building.roofTransform.offsetZ, -10, 10)
    && finite(building.roofTransform.rotationX, -3600, 3600)
    && finite(building.roofTransform.rotationY, -3600, 3600)
    && finite(building.roofTransform.rotationZ, -3600, 3600)
    && finite(building.roofTransform.scale, 0.1, 10));
  const layout = building.gridLayout;
  const validLayout = layout === undefined || (!!layout
    && Number.isInteger(layout.width) && finite(layout.width, 1, 20)
    && Number.isInteger(layout.depth) && finite(layout.depth, 1, 20)
    && Number.isInteger(layout.levels) && finite(layout.levels, 1, 8)
    && finite(layout.levelHeight, 0.5, 10)
    && Array.isArray(layout.walls) && layout.walls.length <= 3200
    && Array.isArray(layout.floors) && layout.floors.length <= 3200
    && Array.isArray(layout.parts) && layout.parts.length <= 1600
    && Array.isArray(layout.materials) && layout.materials.length <= 32
    && (layout.props === undefined || (Array.isArray(layout.props) && layout.props.length <= 256
      && layout.props.every(prop => prop && typeof prop.id === 'string' && prop.id.length > 0 && prop.id.length <= 80
        && typeof prop.libraryItemId === 'string' && prop.libraryItemId.length > 0 && prop.libraryItemId.length <= 128
        && Number.isInteger(prop.x) && finite(prop.x, -1, layout.width)
        && Number.isInteger(prop.z) && finite(prop.z, -1, layout.depth)
        && Number.isInteger(prop.level) && finite(prop.level, 0, layout.levels - 1)
        && finite(prop.rotation, -3600, 3600)
        && finite(prop.scale, 0.1, 10))
      && new Set(layout.props.map(prop => prop.id)).size === layout.props.length))
    && layout.materials.every(material => material && typeof material.id === 'string'
      && material.id.length > 0 && material.id.length <= 80
      && typeof material.name === 'string' && material.name.length > 0 && material.name.length <= 60
      && (material.builtinId === undefined || material.builtinId === 'wasteland-wood' || material.builtinId === 'wasteland-metal')
      && (material.textureDataUri === undefined || isObstacleImage(material.textureDataUri))
      && (material.builtinId !== undefined || material.textureDataUri !== undefined))
    && new Set(layout.materials.map(material => material.id)).size === layout.materials.length
    && layout.walls.every(wall => wall && Number.isInteger(wall.x) && finite(wall.x, 0, 19)
      && Number.isInteger(wall.z) && finite(wall.z, 0, layout.depth - 1)
      && finite(wall.x, 0, layout.width - 1)
      && Number.isInteger(wall.level) && finite(wall.level, 0, layout.levels - 1)
      && BUILDING_WALL_SIDES.includes(wall.side)
      && ['wall', 'door', 'window', 'railing'].includes(wall.kind)
      && (wall.materialId === undefined || layout.materials.some(material => material.id === wall.materialId)))
    && new Set(layout.walls.map(wall => `${wall.level}:${wall.x}:${wall.z}:${wall.side}`)).size === layout.walls.length
    && layout.floors.every(floor => floor && Number.isInteger(floor.x) && finite(floor.x, 0, 19)
      && Number.isInteger(floor.z) && finite(floor.z, 0, layout.depth - 1)
      && finite(floor.x, 0, layout.width - 1)
      && Number.isInteger(floor.level) && finite(floor.level, 0, layout.levels - 1)
      && (floor.materialId === undefined || layout.materials.some(material => material.id === floor.materialId)))
    && new Set(layout.floors.map(floor => `${floor.level}:${floor.x}:${floor.z}`)).size === layout.floors.length
    && layout.parts.every(part => part && typeof part.id === 'string' && part.id.length > 0 && part.id.length <= 80
      && ['stairs', 'railing', 'overhang', 'bridge'].includes(part.kind)
      && Number.isInteger(part.x) && finite(part.x, 0, 19)
      && Number.isInteger(part.z) && finite(part.z, 0, layout.depth - 1)
      && finite(part.x, 0, layout.width - 1)
      && Number.isInteger(part.level) && finite(part.level, 0, layout.levels - 1)
      && [0, 90, 180, 270].includes(part.rotation)
      && (part.materialId === undefined || layout.materials.some(material => material.id === part.materialId)))
    && new Set(layout.parts.map(part => part.id)).size === layout.parts.length);
  return !!building.walls && typeof building.walls === 'object'
    && BUILDING_WALL_SIDES.every(side => {
      const wall = building.walls[side];
      return !!wall && (wall.textureDataUri === undefined || isObstacleImage(wall.textureDataUri))
        && (wall.materialId === undefined || typeof wall.materialId === 'string' && wall.materialId.length <= 80)
        && validRepeat(wall.repeatX) && validRepeat(wall.repeatY)
        && typeof wall.repeatAtEnds === 'boolean';
    })
    && ['none', 'flat', 'gable', 'pyramid', 'corrugated', 'ruined'].includes(building.roofStyle)
    && validLayout
    && (building.roofMaterialId === undefined || typeof building.roofMaterialId === 'string' && building.roofMaterialId.length <= 80)
    && (building.cornerBeams === undefined || typeof building.cornerBeams === 'boolean')
    && (building.cornerBeamColor === undefined
      || (typeof building.cornerBeamColor === 'string' && /^#[0-9a-f]{6}$/i.test(building.cornerBeamColor)))
    && (building.roofTextureDataUri === undefined || isObstacleImage(building.roofTextureDataUri))
    && validRepeat(building.roofRepeatX) && validRepeat(building.roofRepeatY)
    && (building.roofModelDataUri === undefined
      ? building.roofModelFormat === undefined && building.roofModelName === undefined
      : (building.roofModelFormat === 'glb' || building.roofModelFormat === 'stl')
        && isBoardModel(building.roofModelDataUri, building.roofModelFormat))
    && (building.roofModelName === undefined
      || (typeof building.roofModelName === 'string' && building.roofModelName.length <= 60))
    && validTransform
    && (building.doorwaySide === undefined || BUILDING_WALL_SIDES.includes(building.doorwaySide))
    && (building.doorwayWidth === undefined || finite(building.doorwayWidth, 0.2, 20))
    && (building.doorwayHeight === undefined || finite(building.doorwayHeight, 0.2, 20))
    && (building.doorwayOffset === undefined || finite(building.doorwayOffset, 0, 20))
    && (building.doorwayBlocksMovement === undefined || typeof building.doorwayBlocksMovement === 'boolean')
    && (building.doorwayBlocksSight === undefined || typeof building.doorwayBlocksSight === 'boolean');
}

export function isObstacleLibrary(value: unknown): value is ObstacleLibrary {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const library = value as ObstacleLibrary;
  if (!Array.isArray(library.items) || library.items.length > MAX_OBSTACLE_LIBRARY_ITEMS
    || !Array.isArray(library.removedPresetIds) || library.removedPresetIds.length > 100
    || !library.removedPresetIds.every(id => typeof id === 'string' && id.length > 0 && id.length <= 128)
    || new Set(library.removedPresetIds).size !== library.removedPresetIds.length
    || (library.removedItemIds !== undefined
      && (!Array.isArray(library.removedItemIds) || library.removedItemIds.length > MAX_OBSTACLE_LIBRARY_ITEMS
        || !library.removedItemIds.every(id => typeof id === 'string' && id.length > 0 && id.length <= 128)
        || new Set(library.removedItemIds).size !== library.removedItemIds.length))) return false;
  if (!library.items.every(item => {
    if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 128
      || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 60
      || (item.imageDataUri !== undefined && !isObstacleImage(item.imageDataUri))
      || (item.modelPreviewDataUri !== undefined && !isObstacleImage(item.modelPreviewDataUri))
      || (item.modelPreviewDataUri !== undefined && item.modelDataUri === undefined)
       || (item.imageDataUri === undefined && item.modelDataUri === undefined && item.building === undefined
        && item.fo3ModelPath === undefined)
      || (item.fo3ModelPath !== undefined && (typeof item.fo3ModelPath !== 'string' || item.fo3ModelPath.length > 260))
      || (item.collisionEnabled !== undefined && typeof item.collisionEnabled !== 'boolean')
      || !finite(item.width, 1, 20) || !Number.isInteger(item.width)
      || !finite(item.length, 1, 20) || !Number.isInteger(item.length)) return false;
    return (item.defaultHeight === undefined || finite(item.defaultHeight, 0, 100))
     && (item.displayMode === undefined || item.displayMode === 'flat'
       || item.displayMode === 'vertical' || item.displayMode === 'building')
    && (item.defaultThickness === undefined || finite(
      item.defaultThickness, MIN_OBSTACLE_THICKNESS_METERS, MAX_OBSTACLE_THICKNESS_METERS,
    ))
    && (item.defaultExtrusionHeight === undefined || finite(
      item.defaultExtrusionHeight, MIN_OBSTACLE_EXTRUSION_HEIGHT_METERS, MAX_OBSTACLE_EXTRUSION_HEIGHT_METERS,
    ))
    && (item.customSupportHeight === undefined || typeof item.customSupportHeight === 'boolean')
    && (item.blocksMovement === undefined || typeof item.blocksMovement === 'boolean')
    && (item.blocksSight === undefined || typeof item.blocksSight === 'boolean')
    && (item.climbable === undefined || typeof item.climbable === 'boolean')
    && (item.providesCover === undefined || typeof item.providesCover === 'boolean')
    && (item.difficultTerrain === undefined || typeof item.difficultTerrain === 'boolean')
    && (item.occupiedCells === undefined || (Array.isArray(item.occupiedCells) && item.occupiedCells.length > 0
      && item.occupiedCells.length <= 100 && item.occupiedCells.every(cellValid)
      && new Set(item.occupiedCells.map(cell => `${cell.q}:${cell.r}`)).size === item.occupiedCells.length))
     && (item.building === undefined || (isBuildingDefinition(item.building)
       && (!item.building.gridLayout
         || (item.building.gridLayout.width === item.width && item.building.gridLayout.depth === item.length))))
     && (item.displayMode !== 'building' || item.building !== undefined)
     && (item.modelDataUri === undefined
       ? item.modelFormat === undefined && item.modelName === undefined
       : (item.modelFormat === 'glb' || item.modelFormat === 'stl')
         && isBoardModel(item.modelDataUri, item.modelFormat))
     && (item.modelName === undefined || typeof item.modelName === 'string' && item.modelName.length <= 60);
  })) return false;
  const itemIds = new Set(library.items.map(item => item.id));
  if (library.items.some(item => (item.building?.gridLayout?.props ?? [])
    .some(prop => !itemIds.has(prop.libraryItemId)
      || library.items.some(candidate => candidate.id === prop.libraryItemId && candidate.displayMode === 'building')))) return false;
  return itemIds.size === library.items.length
    && (library.removedItemIds ?? []).every(id => library.items.some(item => item.id === id))
    && library.items.reduce((total, item) => total + obstacleLibraryItemAssetBytes(item), 0) <= MAX_OBSTACLE_LIBRARY_TOTAL_ASSETS;
}

export function obstacleLibraryItemFor(
  obstacle: BoardObstacle,
  library: ObstacleLibrary,
): ObstacleLibraryItem | undefined {
  return obstacle.libraryItemId
    ? library.items.find(item => item.id === obstacle.libraryItemId)
    : undefined;
}

export function obstacleImageDataUri(
  obstacle: BoardObstacle,
  library: ObstacleLibrary,
): string | undefined {
  return obstacleLibraryItemFor(obstacle, library)?.imageDataUri ?? obstacle.imageDataUri;
}

export function obstacleLibraryReferencesValid(board: TacticalBoard, library: ObstacleLibrary): boolean {
  const itemIds = new Set(library.items.map(item => item.id));
  return board.obstacles.every(obstacle => !obstacle.libraryItemId || itemIds.has(obstacle.libraryItemId));
}

export function obstacleLibraryReferencesValidInCampaign(
  boardValue: unknown,
  mapsValue: unknown,
  libraryValue: unknown,
): boolean {
  const library = libraryValue === undefined ? { items: [], removedPresetIds: [] } : libraryValue;
  if (!isObstacleLibrary(library)) return false;
  if (boardValue !== undefined
    && (!isTacticalBoard(boardValue) || !obstacleLibraryReferencesValid(boardValue, library))) return false;
  if (mapsValue !== undefined
    && (!isTacticalMapCollection(mapsValue)
      || !mapsValue.every(map => obstacleLibraryReferencesValid(map.board, library)))) return false;
  return true;
}
export function makeBoardToken(
  characterId: string,
  cell: BoardCell,
  vehicle = false,
  vehicleFootprint?: { width: number; length: number },
): BoardToken {
  return {
    characterId, q: cell.q, r: cell.r,
    width: vehicle ? Math.max(1, Math.floor(vehicleFootprint?.width ?? 2)) : 1,
    length: vehicle ? Math.max(1, Math.floor(vehicleFootprint?.length ?? 3)) : 1,
    facing: 0, speedKph: 0,
    ...(vehicle ? { extrusionHeight: DEFAULT_VEHICLE_EXTRUSION_HEIGHT_METERS } : {}),
  };
}
/** Hex size is center-to-center spacing across a hex; default one meter. */
export function cellPoint(c: BoardCell, grid: BoardGrid, size = 1): { x: number; y: number } {
  return grid === 'hex' ? { x: size * (c.q + c.r / 2), y: size * Math.sqrt(3) / 2 * c.r } : { x: size * c.q, y: size * c.r };
}
/** Return a compass bearing where 0° is north and positive angles turn clockwise. */
export function facingToward(from: BoardCell, to: BoardCell, grid: BoardGrid): number | null {
  const start = cellPoint(from, grid);
  const end = cellPoint(to, grid);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.hypot(dx, dy) < 1e-9) return null;
  const angle = Math.atan2(dx, -dy) * 180 / Math.PI;
  return ((Math.round(angle) % 360) + 360) % 360;
}
export function pointCell(x: number, y: number, grid: BoardGrid, size = 1): BoardCell {
  if (grid === 'square') return { q: Math.round(x / size) || 0, r: Math.round(y / size) || 0 };
  const r = y / size * 2 / Math.sqrt(3), q = x / size - r / 2;
  let rq = Math.round(q), rr = Math.round(r), rs = Math.round(-q - r);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs + q + r);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return { q: rq || 0, r: rr || 0 };
}
/** Convert board-world meters to continuous grid coordinates without snapping. */
export function boardPositionFromWorld(x: number, y: number, grid: BoardGrid, size = 1): BoardCell {
  if (grid === 'square') return { q: x / size, r: y / size };
  const r = y / size * 2 / Math.sqrt(3);
  return { q: x / size - r / 2, r };
}
/** Square-grid movement uses adjacent diagonals (Chebyshev); UI states this explicitly. */
export function cellDistance(a: BoardCell, b: BoardCell, grid: BoardGrid): number {
  const dq = a.q - b.q, dr = a.r - b.r;
  return grid === 'hex' ? Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr)) : Math.max(Math.abs(dq), Math.abs(dr));
}
/**
 * A combatant's gameplay position is always its anchor cell. Width and length
 * are retained as visual dimensions for old campaign compatibility.
 */
export function footprint(token: BoardToken, _grid: BoardGrid): BoardCell[] {
  return [{ q: token.q, r: token.r }];
}
/** Assign unique, unobstructed cells around a crashed vehicle to its escaping crew. */
export function vehicleCrashExitPlacements(
  board: TacticalBoard,
  vehicleCharacterId: string,
  occupantIds: readonly string[],
  driverCharacterId?: string,
): Record<string, BoardCell> {
  const vehicleToken = board.tokens.find(token => token.characterId === vehicleCharacterId);
  if (!vehicleToken || occupantIds.length === 0) return {};

  const crew = new Set(occupantIds);
  const occupied = new Set(board.tokens
    .filter(token => token.characterId !== vehicleCharacterId && !crew.has(token.characterId))
    .flatMap(token => footprint(token, board.grid))
    .map(cell => `${cell.q}:${cell.r}`));
  for (const obstacle of board.obstacles) {
    for (const cell of obstacleAffectedCells(obstacle, board.grid)) occupied.add(`${cell.q}:${cell.r}`);
  }

  const maxRadius = Math.min(12, Math.max(3, occupantIds.length + 1));
  const candidates: Array<{ cell: BoardCell; radius: number; bearing: number; side: 'left' | 'right' }> = [];
  for (let q = vehicleToken.q - maxRadius; q <= vehicleToken.q + maxRadius; q++) {
    for (let r = vehicleToken.r - maxRadius; r <= vehicleToken.r + maxRadius; r++) {
      const cell = { q, r };
      const radius = cellDistance(vehicleToken, cell, board.grid);
      if (radius < 1 || radius > maxRadius || occupied.has(`${q}:${r}`)) continue;
      const bearing = facingToward(vehicleToken, cell, board.grid) ?? vehicleToken.facing;
      const relative = ((bearing - vehicleToken.facing + 360) % 360);
      candidates.push({ cell, radius, bearing, side: relative > 0 && relative < 180 ? 'right' : 'left' });
    }
  }
  const angleGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
  const byDistance = (side: 'left' | 'right') => [...candidates].sort((a, b) =>
    a.radius - b.radius
    || angleGap(a.bearing, (vehicleToken.facing + (side === 'left' ? 270 : 90)) % 360)
      - angleGap(b.bearing, (vehicleToken.facing + (side === 'left' ? 270 : 90)) % 360),
  );
  const placements: Record<string, BoardCell> = {};
  const reserved = new Set<string>();
  const assign = (id: string, preferredSide: 'left' | 'right') => {
    const available = (side: 'left' | 'right') =>
      byDistance(side).find(candidate => candidate.side === side && !reserved.has(`${candidate.cell.q}:${candidate.cell.r}`));
    const selected = available(preferredSide)
      ?? available(preferredSide === 'left' ? 'right' : 'left')
      ?? candidates.find(candidate => !reserved.has(`${candidate.cell.q}:${candidate.cell.r}`));
    if (!selected) return;
    const key = `${selected.cell.q}:${selected.cell.r}`;
    reserved.add(key);
    placements[id] = selected.cell;
  };

  const driverId = driverCharacterId && crew.has(driverCharacterId) ? driverCharacterId : occupantIds[0];
  assign(driverId, 'left');
  let passengerSide: 'left' | 'right' = 'right';
  for (const id of occupantIds) {
    if (id === driverId) continue;
    assign(id, passengerSide);
    passengerSide = passengerSide === 'left' ? 'right' : 'left';
  }
  return placements;
}
export function nextVehiclePathCollision(
  board: TacticalBoard,
  vehicleCharacterId: string,
  characters: readonly Character[],
): Omit<VehicleCollisionEvent, 'id' | 'dismissed'> | null {
  const token = board.tokens.find(candidate => candidate.characterId === vehicleCharacterId);
  const path = token?.path;
  if (!token || !path || path.check === 'pending') return null;
  if (movementObstacleOnPath(token, path.cells, board, path.facing)) return null;
  const exempt = new Set(path.collisionExemptions ?? []);
  for (const cell of path.cells) {
    const target = board.tokens.find(candidate =>
      candidate.characterId !== vehicleCharacterId
      && !exempt.has(candidate.characterId)
      && candidate.q === cell.q && candidate.r === cell.r,
    );
    if (!target) continue;
    const character = characters.find(candidate =>
      candidate.id === target.characterId && !candidate.inStorage && !candidate.combatDevice,
    );
    if (!character) continue;
    const targetPath = target.path?.round === path.round ? target.path : undefined;
    return {
      vehicleCharacterId,
      targetCharacterId: target.characterId,
      impactCell: cell,
      speedKph: path.speedKph,
      targetSpeedKph: character.vehicle ? targetPath?.speedKph ?? target.speedKph : 0,
      round: path.round,
      sourcePilotFailed: path.check === 'failure',
    };
  }
  return null;
}
/** Legacy rectangular geometry remains in use for obstacles without authored cells. */
function rectangularCells(token: BoardToken, grid: BoardGrid): BoardCell[] {
  const center = cellPoint(token, grid);
  const angle = token.facing * Math.PI / 180;
  const result: BoardCell[] = [];
  for (let x = 0; x < token.width; x++) for (let y = 0; y < token.length; y++) {
    const p = cellPoint({ q: x - Math.floor(token.width / 2), r: y - Math.floor(token.length / 2) }, grid);
    const cell = pointCell(center.x + p.x * Math.cos(angle) - p.y * Math.sin(angle), center.y + p.x * Math.sin(angle) + p.y * Math.cos(angle), grid);
    if (!result.some(existing => existing.q === cell.q && existing.r === cell.r)) result.push(cell);
  }
  return result;
}
/** Only movement-blocking obstacles can prevent placement; combatants may share cells. */
export function boardPlacementBlocker(
  token: BoardToken,
  board: TacticalBoard,
): BoardPlacementBlocker | undefined {
  const destination = `${token.q}:${token.r}`;
  const obstacle = board.obstacles.find(item => item.blocksMovement === true
    && item.displayMode !== 'vertical' && item.displayMode !== 'building'
    && obstacleOccupiedCells(item, board.grid).some(cell => destination === `${cell.q}:${cell.r}`));
  if (obstacle) return { kind: 'obstacle', id: obstacle.id, name: obstacle.name };
  return undefined;
}
function rotateOffset(offset: BoardCell, facing: number, grid: BoardGrid): BoardCell {
  const p = cellPoint(offset, grid);
  const angle = facing * Math.PI / 180;
  return pointCell(p.x * Math.cos(angle) - p.y * Math.sin(angle), p.x * Math.sin(angle) + p.y * Math.cos(angle), grid);
}
/** Convert a board cell back into obstacle-local coordinates using the same grid rounding as geometry. */
export function obstacleLocalOffsetAtCell(obstacle: BoardObstacle, cell: BoardCell, grid: BoardGrid): BoardCell {
  const world = cellPoint({ q: cell.q - obstacle.q, r: cell.r - obstacle.r }, grid);
  const angle = -obstacle.facing * Math.PI / 180;
  return pointCell(world.x * Math.cos(angle) - world.y * Math.sin(angle), world.x * Math.sin(angle) + world.y * Math.cos(angle), grid);
}
/** Resolve authored local cells, defaulting to the single anchor hex regardless of artwork dimensions. */
export function obstacleOccupiedCells(obstacle: BoardObstacle, grid: BoardGrid): BoardCell[] {
  if (!obstacle.occupiedCells) return [{ q: obstacle.q, r: obstacle.r }];
  const result: BoardCell[] = [];
  for (const local of obstacle.occupiedCells) {
    const offset = rotateOffset(local, obstacle.facing, grid);
    const cell = { q: obstacle.q + offset.q, r: obstacle.r + offset.r };
    if (!result.some(other => other.q === cell.q && other.r === cell.r)) result.push(cell);
  }
  return result;
}
/** Artwork bounds are centered on the anchor hex for both odd and even display sizes. */
export function obstacleArtworkBounds(obstacle: Pick<BoardObstacle, 'width' | 'length'>, cellSize: number) {
  return {
    x: -obstacle.width * cellSize / 2,
    y: -obstacle.length * cellSize / 2,
    width: obstacle.width * cellSize,
    height: obstacle.length * cellSize,
  };
}
/** Resize only obstacle artwork; authored affected cells and tactical rules are preserved. */
export function resizeObstacleArtwork(
  obstacle: BoardObstacle,
  dimensions: Pick<BoardObstacle, 'width' | 'length'>,
): BoardObstacle {
  return {
    ...obstacle,
    ...dimensions,
    ...(obstacle.occupiedCells
      ? { occupiedCells: obstacle.occupiedCells.map(cell => ({ ...cell })) }
      : {}),
  };
}
const HEX_WALL_NEIGHBORS: readonly BoardCell[] = [
  { q: 1, r: 0 }, { q: 0, r: 1 }, { q: -1, r: 1 },
  { q: -1, r: 0 }, { q: 0, r: -1 }, { q: 1, r: -1 },
];
const SQUARE_WALL_NEIGHBORS: readonly BoardCell[] = [
  { q: 0, r: -1 }, { q: 1, r: 0 }, { q: 0, r: 1 }, { q: -1, r: 0 },
];
export function obstacleWallEdgeCount(grid: BoardGrid): number {
  return grid === 'hex' ? HEX_WALL_NEIGHBORS.length : SQUARE_WALL_NEIGHBORS.length;
}
function wallNeighborOffset(edge: number, grid: BoardGrid): BoardCell {
  const neighbors = grid === 'hex' ? HEX_WALL_NEIGHBORS : SQUARE_WALL_NEIGHBORS;
  const index = ((Math.trunc(edge) % neighbors.length) + neighbors.length) % neighbors.length;
  return neighbors[index];
}
/** A vertical wall lies on the boundary between these cells; neither cell is occupied. */
export function obstacleWallEdgeCells(
  obstacle: Pick<BoardObstacle, 'q' | 'r' | 'wallEdge'>,
  grid: BoardGrid,
): BoardCell[] {
  const offset = wallNeighborOffset(obstacle.wallEdge ?? 0, grid);
  return [{ q: obstacle.q, r: obstacle.r }, { q: obstacle.q + offset.q, r: obstacle.r + offset.r }];
}
/** Geometry for one wall segment centered between its anchor cell and the selected neighbor. */
export function obstacleWallEdgeSegment(
  obstacle: Pick<BoardObstacle, 'q' | 'r' | 'wallEdge'>,
  grid: BoardGrid,
  size = 1,
) {
  const cells = obstacleWallEdgeCells(obstacle, grid);
  const anchor = cellPoint(cells[0], grid, size);
  const neighbor = cellPoint(cells[1], grid, size);
  const dx = neighbor.x - anchor.x, dy = neighbor.y - anchor.y;
  const distance = Math.hypot(dx, dy) || size;
  const tangent = { x: -dy / distance, y: dx / distance };
  const center = { x: (anchor.x + neighbor.x) / 2, y: (anchor.y + neighbor.y) / 2 };
  const length = grid === 'hex' ? distance / Math.sqrt(3) : distance;
  return { cells, center, tangent, length, angleRadians: Math.atan2(tangent.y, tangent.x) };
}
/** Pick the closest boundary edge to a tap point. */
export function nearestObstacleWallEdge(
  cell: BoardCell,
  point: { x: number; y: number },
  grid: BoardGrid,
  size = 1,
): number {
  const center = cellPoint(cell, grid, size);
  let nearest = 0;
  let nearestDistance = Infinity;
  for (let edge = 0; edge < obstacleWallEdgeCount(grid); edge++) {
    const offset = wallNeighborOffset(edge, grid);
    const neighbor = cellPoint({ q: cell.q + offset.q, r: cell.r + offset.r }, grid, size);
    const distance = Math.hypot(point.x - (center.x + neighbor.x) / 2, point.y - (center.y + neighbor.y) / 2);
    if (distance < nearestDistance) {
      nearest = edge;
      nearestDistance = distance;
    }
  }
  return nearest;
}
export function obstacleWallBetweenCells(
  obstacle: Pick<BoardObstacle, 'q' | 'r' | 'wallEdge'>,
  from: BoardCell,
  to: BoardCell,
  grid: BoardGrid,
): boolean {
  const edgeCells = obstacleWallEdgeCells(obstacle, grid);
  return (sameCell(edgeCells[0], from) && sameCell(edgeCells[1], to))
    || (sameCell(edgeCells[0], to) && sameCell(edgeCells[1], from));
}
function obstacleAffectedCells(obstacle: BoardObstacle, grid: BoardGrid): BoardCell[] {
  return obstacle.displayMode === 'vertical'
    ? obstacleWallEdgeCells(obstacle, grid)
    : obstacleOccupiedCells(obstacle, grid);
}
/** Snap a click on an obstacle's raised artwork to the nearest hex it actually occupies. */
export function nearestObstacleOccupiedCell(
  obstacle: BoardObstacle,
  point: { x: number; y: number },
  grid: BoardGrid,
  size = 1,
): BoardCell {
  const cells = obstacleOccupiedCells(obstacle, grid);
  return cells.reduce((closest, cell) => {
    const center = cellPoint(cell, grid, size);
    const nextDistance = Math.hypot(center.x - point.x, center.y - point.y);
    const closestCenter = cellPoint(closest, grid, size);
    const closestDistance = Math.hypot(closestCenter.x - point.x, closestCenter.y - point.y);
    return nextDistance < closestDistance ? cell : closest;
  }, cells[0] ?? { q: obstacle.q, r: obstacle.r });
}
interface BuildingWallCrossing {
  side: BuildingWallSide;
  /** Distance from the wall's north/west end, matching doorwayOffset. */
  offset: number;
  /** Position along the ray or movement segment, from 0 to 1. */
  t: number;
}
function buildingWallCrossings(
  obstacle: BoardObstacle,
  from: BoardCell,
  to: BoardCell,
  grid: BoardGrid,
  metersPerCell: number,
  clearance = 0,
): BuildingWallCrossing[] {
  const center = cellPoint(obstacle, grid, metersPerCell);
  const aWorld = cellPoint(from, grid, metersPerCell);
  const bWorld = cellPoint(to, grid, metersPerCell);
  const angle = obstacle.facing * Math.PI / 180;
  const local = (point: { x: number; y: number }) => {
    const dx = point.x - center.x;
    const dy = point.y - center.y;
    return {
      x: dx * Math.cos(angle) + dy * Math.sin(angle),
      y: -dx * Math.sin(angle) + dy * Math.cos(angle),
    };
  };
  const a = local(aWorld);
  const b = local(bWorld);
  const halfWidth = obstacle.width * metersPerCell / 2;
  const halfDepth = obstacle.length * metersPerCell / 2;
  const epsilon = 1e-7;
  const crossings: BuildingWallCrossing[] = [];
  const add = (side: BuildingWallSide, boundary: number, start: number, end: number, extent: number) => {
    const delta = end - start;
    if (Math.abs(delta) < epsilon
      || !((start <= boundary && end > boundary) || (start >= boundary && end < boundary))) return;
    const t = (boundary - start) / delta;
    const along = a.x + (b.x - a.x) * t;
    if (along < -extent - clearance - epsilon || along > extent + clearance + epsilon) return;
    const offset = side === 'north' || side === 'south'
      ? along + halfWidth
      : a.y + (b.y - a.y) * t + halfDepth;
    crossings.push({ side, offset, t });
  };
  add('west', -halfWidth, a.x, b.x, halfDepth);
  add('east', halfWidth, a.x, b.x, halfDepth);
  add('north', -halfDepth, a.y, b.y, halfWidth);
  add('south', halfDepth, a.y, b.y, halfWidth);
  return crossings;
}
function buildingDoorwayContains(
  obstacle: BoardObstacle,
  crossing: BuildingWallCrossing,
  metersPerCell: number,
  rayHeight?: number,
  clearance = 0,
): boolean {
  if (obstacle.doorwaySide !== crossing.side) return false;
  const run = crossing.side === 'north' || crossing.side === 'south'
    ? obstacle.width * metersPerCell
    : obstacle.length * metersPerCell;
  const width = Math.max(0, Math.min(run, (obstacle.doorwayWidth ?? 1) - clearance * 2));
  const start = Math.max(0, Math.min(run - width, (obstacle.doorwayOffset ?? (run - width) / 2) + clearance));
  if (crossing.offset < start - 1e-7 || crossing.offset > start + width + 1e-7) return false;
  if (rayHeight === undefined) return true;
  return rayHeight <= (obstacle.elevation ?? 0) + (obstacle.doorwayHeight ?? 2);
}
function buildingCrossingBlocksMovement(
  obstacle: BoardObstacle,
  crossing: BuildingWallCrossing,
  metersPerCell: number,
  clearance = 0,
): boolean {
  if (obstacle.climbable === true) return false;
  if (buildingDoorwayContains(obstacle, crossing, metersPerCell, undefined, clearance)) return obstacle.doorwayBlocksMovement === true;
  return obstacle.blocksMovement === true;
}
/** Use the clicked object's world-space hit for picking; the ground projection shifts under raised art. */
export function resolveBoardPickCell(
  board: Pick<TacticalBoard, 'grid' | 'tokens' | 'obstacles'>,
  hit: { kind: string; id: string } | null,
  surfacePoint: { x: number; y: number },
  groundPoint: { x: number; y: number },
  size = 1,
  snapObstacleArtworkToFootprint = false,
): BoardCell {
  if (hit?.kind === 'token') {
    const token = board.tokens.find(candidate => candidate.characterId === hit.id);
    if (token) return { q: token.q, r: token.r };
  }
  if (hit?.kind === 'obstacle') {
    const obstacle = board.obstacles.find(candidate => candidate.id === hit.id);
    if (obstacle) {
      const groundCell = pointCell(groundPoint.x, groundPoint.y, board.grid, size);
      const occupiesGroundCell = obstacleOccupiedCells(obstacle, board.grid)
        .some(cell => sameCell(cell, groundCell));
      // An invisible footprint hit over open ground passes through. A direct
      // artwork hit may opt into snapping to the obstacle's occupied footprint.
      if (!occupiesGroundCell && !snapObstacleArtworkToFootprint) return groundCell;
      return nearestObstacleOccupiedCell(obstacle, surfacePoint, board.grid, size);
    }
  }
  const point = hit ? surfacePoint : groundPoint;
  return pointCell(point.x, point.y, board.grid, size);
}
function obstacleContainsPosition(
  position: BoardCell,
  obstacle: BoardObstacle,
  grid: BoardGrid,
  metersPerCell: number,
): boolean {
  const world = cellPoint(position, grid, metersPerCell);
  const center = cellPoint(obstacle, grid, metersPerCell);
  if (obstacle.displayMode === 'building') {
    const angle = obstacle.facing * Math.PI / 180;
    const dx = world.x - center.x;
    const dy = world.y - center.y;
    const localX = dx * Math.cos(angle) + dy * Math.sin(angle);
    const localY = -dx * Math.sin(angle) + dy * Math.cos(angle);
    return Math.abs(localX) <= obstacle.width * metersPerCell / 2
      && Math.abs(localY) <= obstacle.length * metersPerCell / 2;
  }
  const cell = pointCell(world.x, world.y, grid, metersPerCell);
  return obstacleOccupiedCells(obstacle, grid).some(occupied => sameCell(occupied, cell));
}

/** Ground elevation contributed only by explicit climbable surfaces. */
export function movementSupportElevationAt(
  position: BoardCell,
  obstacles: readonly BoardObstacle[],
  grid: BoardGrid,
  metersPerCell = 1,
  baseElevation = 0,
): number {
  return obstacles.reduce((highest, obstacle) => {
    if (obstacle.climbable === false || obstacle.displayMode === 'vertical'
      || obstacle.height === undefined || obstacle.height <= 0) return highest;
    return obstacleContainsPosition(position, obstacle, grid, metersPerCell)
      ? Math.max(highest, (obstacle.elevation ?? 0) + obstacle.height)
      : highest;
  }, baseElevation);
}

/** Visual ground elevation for a token, raised to the highest climbable surface. */
export function tokenObstacleSupportElevation(
  token: BoardToken,
  obstacles: readonly BoardObstacle[],
  grid: BoardGrid,
  metersPerCell = 1,
): number {
  return movementSupportElevationAt(
    token,
    obstacles,
    grid,
    metersPerCell,
    token.elevation ?? 0,
  );
}
function sameCell(a: BoardCell, b: BoardCell) { return a.q === b.q && a.r === b.r; }
function cellKey(cell: BoardCell) { return `${cell.q}:${cell.r}`; }
/** Return the first movement-blocking obstacle crossed by the token's rotated footprint. */
export function movementObstacleOnPath(
  token: BoardToken,
  cells: readonly BoardCell[],
  board: TacticalBoard,
  finalFacing = token.facing,
): BoardObstacle | undefined {
  const obstacles = board.obstacles.filter(obstacle => (obstacle.blocksMovement === true && obstacle.climbable !== true)
    || (obstacle.displayMode === 'building' && obstacle.doorwayBlocksMovement === true));
  if (!obstacles.length) return undefined;
  const occupied = new Map<string, BoardObstacle>();
  for (const obstacle of obstacles.filter(item => item.displayMode !== 'vertical' && item.displayMode !== 'building')) for (const cell of obstacleOccupiedCells(obstacle, board.grid)) {
    occupied.set(cellKey(cell), obstacle);
  }
  const facingDelta = ((finalFacing - token.facing + 540) % 360) - 180;
  let previous = { q: token.q, r: token.r };
  for (let index = 0; index < cells.length; index++) {
    const ratio = (index + 1) / cells.length;
    const position = cells[index];
    const wall = obstacles.find(obstacle => obstacle.displayMode === 'vertical'
      && obstacleWallBetweenCells(obstacle, previous, position, board.grid));
    if (wall) return wall;
    const buildingWall = obstacles.find(obstacle => obstacle.displayMode === 'building'
      && buildingWallCrossings(obstacle, previous, position, board.grid, board.metersPerCell)
        .some(crossing => buildingCrossingBlocksMovement(obstacle, crossing, board.metersPerCell)));
    if (buildingWall) return buildingWall;
    const candidate = {
      ...token,
      ...position,
      facing: token.facing + facingDelta * ratio,
    };
    for (const cell of footprint(candidate, board.grid)) {
      const obstacle = occupied.get(cellKey(cell));
      if (obstacle) return obstacle;
    }
    previous = position;
  }
  return undefined;
}
/** Trace a center-to-center ray at quarter-cell intervals, then quantize using the board grid. */
export function sightlineCells(from: BoardCell, to: BoardCell, board: TacticalBoard): BoardCell[] {
  const a = cellPoint(from, board.grid, board.metersPerCell);
  const b = cellPoint(to, board.grid, board.metersPerCell);
  const span = Math.hypot(b.x - a.x, b.y - a.y);
  const samples = Math.min(4096, Math.max(1, Math.ceil(span / board.metersPerCell * 4)));
  const cells: BoardCell[] = [];
  for (let index = 0; index <= samples; index++) {
    const t = index / samples;
    const cell = pointCell(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, board.grid, board.metersPerCell);
    if (!cells.some(other => sameCell(other, cell))) cells.push(cell);
  }
  if (!cells.length || !sameCell(cells[0], from)) cells.unshift(from);
  if (!sameCell(cells[cells.length - 1], to)) cells.push(to);
  return cells;
}
/** Choose the shortest clear footprint-to-footprint ray; if none is clear, return a blocked preview. */
export function boardSightline(
  source: BoardToken,
  target: BoardToken,
  board: TacticalBoard,
  options: { fogVision?: boolean } = {},
): BoardSightline {
  const sourceCells = footprint(source, board.grid);
  const targetCells = footprint(target, board.grid);
  const candidates = sourceCells.flatMap(from => targetCells.map(to => ({
    from, to, distance: cellDistance(from, to, board.grid),
  }))).sort((a, b) => a.distance - b.distance);
  const solidMovementBlocker = (obstacle: BoardObstacle) => {
    const climbableLowCover = obstacle.climbable === true
      && obstacle.height !== undefined && obstacle.height <= 1.25;
    return options.fogVision === true && obstacle.blocksMovement === true && !climbableLowCover;
  };
  const doorwayBlocksVision = (obstacle: BoardObstacle) => obstacle.doorwayBlocksSight === true
    || (options.fogVision === true && obstacle.doorwayBlocksMovement === true);
  const obstacleBlocksVision = (obstacle: BoardObstacle) => obstacle.blocksSight === true
    || solidMovementBlocker(obstacle);
  const blockers = board.obstacles.filter(obstacle => obstacleBlocksVision(obstacle)
    || (obstacle.displayMode === 'building' && doorwayBlocksVision(obstacle)));
  const cover = board.obstacles.filter(obstacle => obstacle.providesCover === true);
  const blockerCells = new Map<string, BoardObstacle[]>();
  for (const obstacle of blockers.filter(item => item.displayMode !== 'vertical' && item.displayMode !== 'building')) for (const cell of obstacleOccupiedCells(obstacle, board.grid)) {
    const key = cellKey(cell);
    blockerCells.set(key, [...(blockerCells.get(key) ?? []), obstacle]);
  }
  const coverCells = new Map<string, BoardObstacle[]>();
  for (const obstacle of cover.filter(item => item.displayMode !== 'vertical')) for (const cell of obstacleOccupiedCells(obstacle, board.grid)) {
    const key = cellKey(cell);
    coverCells.set(key, [...(coverCells.get(key) ?? []), obstacle]);
  }
  const startEye = (source.elevation ?? 0) + BOARD_SIGHT_EYE_HEIGHT_METERS;
  const endEye = (target.elevation ?? 0) + BOARD_SIGHT_EYE_HEIGHT_METERS;
  const rayHeightAt = (cell: BoardCell, from: BoardCell, to: BoardCell) => {
    const start = cellPoint(from, board.grid);
    const end = cellPoint(to, board.grid);
    const point = cellPoint(cell, board.grid);
    const dx = end.x - start.x, dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
    return startEye + (endEye - startEye) * t;
  };
  const obstacleIntersectsRay = (obstacle: BoardObstacle, height: number) => {
    // Old records did not have authored vertical dimensions. Preserve their original
    // full-cell sight blocking until the GM chooses a height.
    if (obstacle.height === undefined) return true;
    if (obstacle.height <= 0) return false;
    const bottom = obstacle.elevation ?? 0;
    return height >= bottom && height <= bottom + obstacle.height;
  };
  let blockedBest: { cells: BoardCell[]; hits: Set<string> } | undefined;
  for (const candidate of candidates) {
    const cells = sightlineCells(candidate.from, candidate.to, board);
    const interior = cells.slice(1, -1);
    const hits = new Set(interior.flatMap(cell =>
      (blockerCells.get(cellKey(cell)) ?? [])
        .filter(obstacle => obstacleIntersectsRay(obstacle, rayHeightAt(cell, candidate.from, candidate.to)))
        .map(obstacle => obstacle.id)));
    for (let index = 1; index < cells.length; index++) {
      const from = cells[index - 1], to = cells[index];
      for (const obstacle of blockers) {
        if (obstacle.displayMode === 'vertical' && obstacleWallBetweenCells(obstacle, from, to, board.grid)) {
          hits.add(obstacle.id);
        }
      }
    }
    for (const obstacle of blockers.filter(item => item.displayMode === 'building')) {
      for (const crossing of buildingWallCrossings(
        obstacle, candidate.from, candidate.to, board.grid, board.metersPerCell,
      )) {
        const rayHeight = startEye + (endEye - startEye) * crossing.t;
        const wallBottom = obstacle.elevation ?? 0;
        const wallTop = obstacle.height === undefined ? Infinity : wallBottom + obstacle.height;
        if (rayHeight < wallBottom || rayHeight > wallTop) continue;
        const doorway = buildingDoorwayContains(obstacle, crossing, board.metersPerCell, rayHeight);
        if (doorway
          ? doorwayBlocksVision(obstacle)
          : obstacleBlocksVision(obstacle)) hits.add(obstacle.id);
      }
    }
    if (!hits.size) {
      const coverIds = new Set(interior.flatMap(cell =>
        (coverCells.get(cellKey(cell)) ?? [])
          .filter(obstacle => obstacleIntersectsRay(obstacle, rayHeightAt(cell, candidate.from, candidate.to)))
          .map(obstacle => obstacle.id)));
      for (const cell of targetCells) {
        for (const obstacle of coverCells.get(cellKey(cell)) ?? []) {
          if (obstacleIntersectsRay(obstacle, rayHeightAt(cell, candidate.from, candidate.to))) coverIds.add(obstacle.id);
        }
      }
      for (const obstacle of cover.filter(item => item.displayMode === 'vertical')) {
        const wallCells = obstacleWallEdgeCells(obstacle, board.grid);
        const touchesTarget = targetCells.some(cell => wallCells.some(wallCell => sameCell(cell, wallCell)));
        const crossesWall = cells.slice(1).some((cell, index) =>
          obstacleWallBetweenCells(obstacle, cells[index], cell, board.grid));
        if (touchesTarget || crossesWall) coverIds.add(obstacle.id);
      }
      return { cells, clear: true, blockingObstacleIds: [], coverObstacleIds: [...coverIds] };
    }
    if (!blockedBest || hits.size < blockedBest.hits.size) blockedBest = { cells, hits };
  }
  return {
    cells: blockedBest?.cells ?? [],
    clear: !blockedBest,
    blockingObstacleIds: [...(blockedBest?.hits ?? [])],
    coverObstacleIds: [],
  };
}
export function tokenDistance(a: BoardToken, b: BoardToken, board: TacticalBoard): number {
  const distances = footprint(a, board.grid).flatMap(from => footprint(b, board.grid).map(to => {
    if (board.grid !== 'hex') return cellDistance(from, to, board.grid) * board.metersPerCell;
    const aPoint = cellPoint(from, board.grid, board.metersPerCell);
    const bPoint = cellPoint(to, board.grid, board.metersPerCell);
    return Math.hypot(bPoint.x - aPoint.x, bPoint.y - aPoint.y);
  }));
  const nearest = Math.min(...distances);
  return board.grid === 'hex' ? Math.round(nearest * 10) / 10 : nearest;
}
/** Crew remain real characters; their tactical position is inherited, not copied. */
export function boardTokenFor(id: string, board: TacticalBoard, characters: readonly Character[]): BoardToken | undefined {
  if (characters.find(character => character.id === id)?.wreckageEscape) {
    return board.tokens.find(token => token.characterId === id);
  }
  const vehicle = characters.find(c => !c.inStorage && c.vehicle && (
    c.vehicleCrew?.pilotCharacterId === id
    || c.vehicleCrew?.gunnerCharacterId === id
    || Object.values(c.vehicleCrew?.passengerCharacterIds ?? {}).includes(id)
  ));
  return board.tokens.find(t => t.characterId === (vehicle?.id ?? id));
}
export function movementAP(character: Character, from: BoardCell, to: BoardCell, board: TacticalBoard): number {
  const posture = character.position === 'prone' ? 4 : character.position === 'crouching' ? 2 : 1;
  const cells = walkingPathCells(from, to, board.grid);
  const difficultCells = cells.filter(cell => board.obstacles.some(obstacle => obstacle.difficultTerrain
    && obstacleAffectedCells(obstacle, board.grid).some(occupied => sameCell(cell, occupied)))).length;
  return Math.ceil((cells.length + difficultCells) * board.metersPerCell * posture * board.movementTerrain * (character.isSwimming ? 3 : 1));
}
export function walkingPathCells(from: BoardCell, to: BoardCell, grid: BoardGrid): BoardCell[] {
  const steps = cellDistance(from, to, grid);
  if (steps === 0) return [];
  const result: BoardCell[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const q = from.q + (to.q - from.q) * t;
    const r = from.r + (to.r - from.r) * t;
    const next = grid === 'square'
      ? { q: Math.round(q), r: Math.round(r) }
      : pointCell(cellPoint({ q, r }, grid).x, cellPoint({ q, r }, grid).y, grid);
    if (!result.length || result[result.length - 1].q !== next.q || result[result.length - 1].r !== next.r) result.push(next);
  }
  if (result.length && (result[result.length - 1].q !== to.q || result[result.length - 1].r !== to.r)) result.push(to);
  return result;
}
export function previewWalking(character: Character, token: BoardToken, cell: BoardCell, board: TacticalBoard, turn: string) {
  const cells = walkingPathCells(token, cell, board.grid);
  const destination = { ...token, ...cell };
  if (character.vehicle || character.combatDevice || character.currentHp <= 0 || character.isKnockedOut) {
    return { cost: 0, token: destination, cells, error: 'This combatant cannot walk.' as string | null };
  }
  const meters = cells.length * board.metersPerCell;
  const difficultCells = cells.filter(pathCell => board.obstacles.some(obstacle => obstacle.difficultTerrain
    && obstacleAffectedCells(obstacle, board.grid).some(occupied => sameCell(pathCell, occupied)))).length;
  const terrainMeters = meters + difficultCells * board.metersPerCell;
  const sameTurn = token.movementTurn === turn;
  const alreadyMoved = sameTurn ? token.movedMeters ?? 0 : 0;
  const injury = computeInjuryEffects(character);
  const free = (character.perks?.find(p => p.perkId === 'bonus_move')?.rank ?? 0) * 2;
  const freeRemaining = Math.max(0, free - alreadyMoved);
  const posture = character.position === 'prone' ? 4 : character.position === 'crouching' ? 2 : 1;
  const multiplier = posture * board.movementTerrain * injury.movementApMultiplier * (character.isSwimming ? 3 : 1);
  const previousProgress = sameTurn
    ? token.movementApProgress ?? Math.max(0, alreadyMoved - free) * multiplier
    : 0;
  const previousCharged = sameTurn
    ? token.movementApCharged ?? Math.floor(previousProgress + 1e-9)
    : 0;
  const movementApProgress = previousProgress + Math.max(0, terrainMeters - freeRemaining) * multiplier;
  const movementApCharged = Math.floor(movementApProgress + 1e-9);
  const cost = Math.max(0, movementApCharged - previousCharged);
  const blockingObstacle = movementObstacleOnPath(token, cells, board);
  const error = blockingObstacle
    ? `Movement is blocked by ${blockingObstacle.name}.`
    : injury.oneHexPerRound && alreadyMoved + meters > 1
    ? 'Both legs are crippled: maximum movement is one meter per turn.'
    : character.currentAP <= 0 && freeRemaining <= 1e-9 && meters > 0
      ? 'No AP remain for movement this turn.'
    : cost > character.currentAP ? `Movement requires ${cost} AP; only ${character.currentAP} remain.` : null;
  return {
    cost,
    token: {
      ...token,
      ...cell,
      movementTurn: turn,
      movedMeters: alreadyMoved + meters,
      movementApProgress,
      movementApCharged,
    },
    cells,
    error,
  };
}
export interface FreeMovementPreview {
  cost: number;
  cumulativeCost: number;
  token: BoardToken;
  points: BoardCell[];
  cells: BoardCell[];
  distanceMeters: number;
  horizontalMeters: number;
  verticalMeters: number;
  warning: string | null;
  error: string | null;
  cappedByAp: boolean;
}

type FreeMovementBlocker =
  | { kind: 'obstacle'; id: string; name: string }
  | { kind: 'vehicle'; characterId: string };

interface FreeMovementCollisionField {
  walls: BoardObstacle[];
  buildings: BoardObstacle[];
  occupied: { obstacle: BoardObstacle; center: { x: number; y: number } }[];
  vehicles: BoardToken[];
}

function clampFreeBoardPosition(position: BoardCell, board: TacticalBoard): BoardCell {
  const r = Math.max(0, Math.min(board.rows - 1, position.r));
  if (board.grid === 'square') {
    return { q: Math.max(0, Math.min(board.columns - 1, position.q)), r };
  }
  const rowOffset = Math.floor(r / 2);
  const column = Math.max(0, Math.min(board.columns - 1, position.q + rowOffset));
  return { q: column - rowOffset, r };
}

function makeFreeMovementCollisionField(token: BoardToken, board: TacticalBoard): FreeMovementCollisionField {
  const obstacles = board.obstacles.filter(obstacle => obstacle.climbable !== true);
  const walls = obstacles.filter(obstacle => obstacle.displayMode === 'vertical' && obstacle.blocksMovement === true);
  const buildings = obstacles.filter(obstacle => obstacle.displayMode === 'building'
    && (obstacle.blocksMovement === true || obstacle.doorwayBlocksMovement === true));
  const occupied = obstacles
    .filter(obstacle => obstacle.displayMode !== 'vertical' && obstacle.displayMode !== 'building'
      && obstacle.blocksMovement === true)
    .flatMap(obstacle => obstacleOccupiedCells(obstacle, board.grid).map(cell => ({
      obstacle,
      center: cellPoint(cell, board.grid, board.metersPerCell),
    })));
  const vehicles = board.tokens.filter(other => other.characterId !== token.characterId
    && (other.width > 1 || other.length > 1));
  return { walls, buildings, occupied, vehicles };
}

function pointSegmentDistance(
  point: { x: number; y: number },
  start: { x: number; y: number },
  end: { x: number; y: number },
): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared <= 1e-12 ? 0 : Math.max(0, Math.min(1,
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared,
  ));
  return Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t));
}

function freeMovementBlockerOnSegment(
  from: BoardCell,
  to: BoardCell,
  token: BoardToken,
  board: TacticalBoard,
  field: FreeMovementCollisionField,
): FreeMovementBlocker | undefined {
  const size = board.metersPerCell;
  const clearance = size * (token.width > 1 || token.length > 1 ? 0.35 : 0.22);
  const fromWorld = cellPoint(from, board.grid, size);
  const toWorld = cellPoint(to, board.grid, size);
  const fromCell = pointCell(fromWorld.x, fromWorld.y, board.grid, size);
  const toCell = pointCell(toWorld.x, toWorld.y, board.grid, size);

  for (const wall of field.walls) {
    const segment = obstacleWallEdgeSegment(wall, board.grid, size);
    const start = {
      x: segment.center.x - segment.tangent.x * segment.length / 2,
      y: segment.center.y - segment.tangent.y * segment.length / 2,
    };
    const end = {
      x: segment.center.x + segment.tangent.x * segment.length / 2,
      y: segment.center.y + segment.tangent.y * segment.length / 2,
    };
    if (obstacleWallBetweenCells(wall, fromCell, toCell, board.grid)
      || pointSegmentDistance(toWorld, start, end) <= clearance + (wall.thickness ?? 0.15) / 2) {
      return { kind: 'obstacle', id: wall.id, name: wall.name };
    }
  }

  for (const building of field.buildings) {
    const crossing = buildingWallCrossings(building, from, to, board.grid, size, clearance)
      .find(item => buildingCrossingBlocksMovement(building, item, size, clearance));
    if (crossing) return { kind: 'obstacle', id: building.id, name: building.name };
  }

  for (const item of field.occupied) {
    const dx = toWorld.x - item.center.x;
    const dy = toWorld.y - item.center.y;
    const collision = board.grid === 'square'
      ? Math.abs(dx) <= size / 2 + clearance && Math.abs(dy) <= size / 2 + clearance
      : Math.hypot(dx, dy) <= size / Math.sqrt(3) + clearance;
    if (collision) return { kind: 'obstacle', id: item.obstacle.id, name: item.obstacle.name };
  }

  for (const vehicle of field.vehicles) {
    const center = cellPoint(vehicle, board.grid, size);
    const dx = toWorld.x - center.x;
    const dy = toWorld.y - center.y;
    const angle = vehicle.facing * Math.PI / 180;
    const localX = dx * Math.cos(angle) + dy * Math.sin(angle);
    const localY = -dx * Math.sin(angle) + dy * Math.cos(angle);
    if (Math.abs(localX) <= vehicle.width * size / 2 + clearance
      && Math.abs(localY) <= vehicle.length * size / 2 + clearance) {
      return { kind: 'vehicle', characterId: vehicle.characterId };
    }
  }
  return undefined;
}

function traceFreeMovementRoute(
  token: BoardToken,
  points: readonly BoardCell[],
  board: TacticalBoard,
  field: FreeMovementCollisionField,
): { points: BoardCell[]; blocker?: FreeMovementBlocker } {
  const path: BoardCell[] = [{ q: token.q, r: token.r }];
  const maxStep = Math.max(0.05, board.metersPerCell / 8);
  for (let segmentIndex = 1; segmentIndex < points.length; segmentIndex++) {
    const start = path[path.length - 1];
    const target = clampFreeBoardPosition(points[segmentIndex], board);
    const startWorld = cellPoint(start, board.grid, board.metersPerCell);
    const endWorld = cellPoint(target, board.grid, board.metersPerCell);
    const length = Math.hypot(endWorld.x - startWorld.x, endWorld.y - startWorld.y);
    if (length < 1e-7) continue;
    const steps = Math.min(2048, Math.max(1, Math.ceil(length / maxStep)));
    let safe = start;
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const next = boardPositionFromWorld(
        startWorld.x + (endWorld.x - startWorld.x) * t,
        startWorld.y + (endWorld.y - startWorld.y) * t,
        board.grid,
        board.metersPerCell,
      );
      const blocker = freeMovementBlockerOnSegment(safe, next, token, board, field);
      if (blocker) {
        if (Math.hypot(safe.q - path[path.length - 1].q, safe.r - path[path.length - 1].r) > 1e-7) path.push(safe);
        return { points: path, blocker };
      }
      safe = next;
    }
    path.push(target);
  }
  return { points: path };
}

function freeRouteDistance(points: readonly BoardCell[], board: TacticalBoard): number {
  return points.slice(1).reduce((distance, point, index) => {
    const from = cellPoint(points[index], board.grid, board.metersPerCell);
    const to = cellPoint(point, board.grid, board.metersPerCell);
    return distance + Math.hypot(to.x - from.x, to.y - from.y);
  }, 0);
}

function trimFreeRoute(points: readonly BoardCell[], fraction: number, board: TacticalBoard): BoardCell[] {
  if (points.length < 2 || fraction >= 1) return [...points];
  const total = freeRouteDistance(points, board);
  if (total <= 1e-9 || fraction <= 0) return [points[0]];
  let remaining = total * Math.max(0, fraction);
  const result = [points[0]];
  for (let index = 1; index < points.length; index++) {
    const from = cellPoint(points[index - 1], board.grid, board.metersPerCell);
    const to = cellPoint(points[index], board.grid, board.metersPerCell);
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length <= 1e-9) continue;
    if (remaining >= length - 1e-9) {
      result.push(points[index]);
      remaining -= length;
      continue;
    }
    const ratio = remaining / length;
    result.push(boardPositionFromWorld(
      from.x + (to.x - from.x) * ratio,
      from.y + (to.y - from.y) * ratio,
      board.grid,
      board.metersPerCell,
    ));
    break;
  }
  return result;
}

function movementCellKey(cell: BoardCell): string {
  return `${cell.q},${cell.r}`;
}

function makeFreeMovementCostField(board: TacticalBoard, baseElevation: number) {
  const surfaces = board.obstacles
    .filter(obstacle => obstacle.climbable !== false && obstacle.displayMode !== 'vertical'
      && obstacle.height !== undefined && obstacle.height > 0)
    .map(obstacle => ({
      obstacle,
      top: (obstacle.elevation ?? 0) + obstacle.height!,
      center: cellPoint(obstacle, board.grid, board.metersPerCell),
      occupied: obstacle.displayMode === 'building'
        ? null
        : new Set(obstacleOccupiedCells(obstacle, board.grid).map(movementCellKey)),
      angle: obstacle.facing * Math.PI / 180,
    }));
  const difficult = new Set(board.obstacles
    .filter(obstacle => obstacle.difficultTerrain)
    .flatMap(obstacle => obstacleAffectedCells(obstacle, board.grid).map(movementCellKey)));
  const supportAt = (position: BoardCell) => {
    const world = cellPoint(position, board.grid, board.metersPerCell);
    let highest = baseElevation;
    for (const surface of surfaces) {
      const { obstacle } = surface;
      let overlaps: boolean;
      if (obstacle.displayMode === 'building') {
        const dx = world.x - surface.center.x;
        const dy = world.y - surface.center.y;
        const localX = dx * Math.cos(surface.angle) + dy * Math.sin(surface.angle);
        const localY = -dx * Math.sin(surface.angle) + dy * Math.cos(surface.angle);
        overlaps = Math.abs(localX) <= obstacle.width * board.metersPerCell / 2
          && Math.abs(localY) <= obstacle.length * board.metersPerCell / 2;
      } else {
        const cell = pointCell(world.x, world.y, board.grid, board.metersPerCell);
        overlaps = surface.occupied?.has(movementCellKey(cell)) ?? false;
      }
      if (overlaps) highest = Math.max(highest, surface.top);
    }
    return highest;
  };
  return { supportAt, difficult };
}

function measureFreeRoute(
  points: readonly BoardCell[],
  token: BoardToken,
  board: TacticalBoard,
  costField: ReturnType<typeof makeFreeMovementCostField>,
): { distanceMeters: number; horizontalMeters: number; verticalMeters: number; weightedMeters: number } {
  let distanceMeters = 0;
  let horizontalMeters = 0;
  let verticalMeters = 0;
  let weightedMeters = 0;
  let previousPosition = points[0] ?? token;
  let previousWorld = cellPoint(previousPosition, board.grid, board.metersPerCell);
  let previousElevation = costField.supportAt(previousPosition);
  const maxStep = Math.max(0.05, board.metersPerCell / 8);

  for (const target of points.slice(1)) {
    const end = cellPoint(target, board.grid, board.metersPerCell);
    const span = Math.hypot(end.x - previousWorld.x, end.y - previousWorld.y);
    const steps = Math.min(2048, Math.max(1, Math.ceil(span / maxStep)));
    const startWorld = { ...previousWorld };
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const world = {
        x: startWorld.x + (end.x - startWorld.x) * t,
        y: startWorld.y + (end.y - startWorld.y) * t,
      };
      const position = boardPositionFromWorld(world.x, world.y, board.grid, board.metersPerCell);
      const elevation = costField.supportAt(position);
      const horizontal = Math.hypot(world.x - previousWorld.x, world.y - previousWorld.y);
      const vertical = Math.abs(elevation - previousElevation);
      const segmentDistance = Math.hypot(horizontal, vertical);
      const cell = pointCell(world.x, world.y, board.grid, board.metersPerCell);
      const difficult = costField.difficult.has(movementCellKey(cell));
      distanceMeters += segmentDistance;
      horizontalMeters += horizontal;
      verticalMeters += vertical;
      weightedMeters += segmentDistance * (difficult ? 2 : 1);
      previousWorld = world;
      previousElevation = elevation;
    }
    previousWorld = end;
    previousPosition = target;
  }
  return { distanceMeters, horizontalMeters, verticalMeters, weightedMeters };
}

function freeMovementCells(points: readonly BoardCell[], board: TacticalBoard): BoardCell[] {
  const cells: BoardCell[] = [];
  const maxStep = Math.max(0.05, board.metersPerCell / 3);
  for (let index = 1; index < points.length; index++) {
    const from = cellPoint(points[index - 1], board.grid, board.metersPerCell);
    const to = cellPoint(points[index], board.grid, board.metersPerCell);
    const span = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.min(2048, Math.max(1, Math.ceil(span / maxStep)));
    for (let step = 1; step <= steps; step++) {
      const t = step / steps;
      const cell = pointCell(
        from.x + (to.x - from.x) * t,
        from.y + (to.y - from.y) * t,
        board.grid,
        board.metersPerCell,
      );
      if (!cells.some(existing => sameCell(existing, cell))) cells.push(cell);
    }
  }
  return cells;
}

/** Continuous movement with collision, cumulative AP thresholds, and climbable elevations. */
export function previewFreeWalking(
  character: Character,
  token: BoardToken,
  target: BoardCell,
  board: TacticalBoard,
  turn: string,
  gmOverride = false,
): FreeMovementPreview {
  const start = { q: token.q, r: token.r };
  const zero = (error: string): FreeMovementPreview => ({
    cost: 0, cumulativeCost: 0, token: { ...token }, points: [start], cells: [],
    distanceMeters: 0, horizontalMeters: 0, verticalMeters: 0, warning: null, error, cappedByAp: false,
  });
  if (character.vehicle || character.combatDevice || character.currentHp <= 0 || character.isKnockedOut) {
    return zero('This combatant cannot walk.');
  }

  const targetPosition = clampFreeBoardPosition(target, board);
  const targetWorld = cellPoint(targetPosition, board.grid, board.metersPerCell);
  const startWorld = cellPoint(token, board.grid, board.metersPerCell);
  const candidates = [
    [start, targetPosition],
    [start, boardPositionFromWorld(targetWorld.x, startWorld.y, board.grid, board.metersPerCell), targetPosition],
    [start, boardPositionFromWorld(startWorld.x, targetWorld.y, board.grid, board.metersPerCell), targetPosition],
  ];
  const field = makeFreeMovementCollisionField(token, board);
  const traced = candidates.map(points => traceFreeMovementRoute(token, points, board, field));
  const clearRoutes = traced.filter(route => !route.blocker);
  const chosen = (clearRoutes.length ? clearRoutes : traced).sort((a, b) => {
    const aEnd = cellPoint(a.points[a.points.length - 1] ?? start, board.grid, board.metersPerCell);
    const bEnd = cellPoint(b.points[b.points.length - 1] ?? start, board.grid, board.metersPerCell);
    const aGap = Math.hypot(targetWorld.x - aEnd.x, targetWorld.y - aEnd.y);
    const bGap = Math.hypot(targetWorld.x - bEnd.x, targetWorld.y - bEnd.y);
    return aGap - bGap || freeRouteDistance(a.points, board) - freeRouteDistance(b.points, board);
  })[0] ?? { points: [start] };
  let points = chosen.points;
  const sameTurn = token.movementTurn === turn;
  const alreadyMoved = sameTurn ? token.movedMeters ?? 0 : 0;
  const injury = computeInjuryEffects(character);
  const bonusMove = (character.perks?.find(perk => perk.perkId === 'bonus_move')?.rank ?? 0) * 2;
  const freeRemaining = Math.max(0, bonusMove - alreadyMoved);
  const posture = character.position === 'prone' ? 4 : character.position === 'crouching' ? 2 : 1;
  const multiplier = posture * board.movementTerrain * injury.movementApMultiplier * (character.isSwimming ? 3 : 1);
  const previousProgress = sameTurn
    ? token.movementApProgress ?? Math.max(0, alreadyMoved - bonusMove) * multiplier
    : 0;
  const previousCharged = sameTurn
    ? token.movementApCharged ?? Math.floor(previousProgress + 1e-9)
    : 0;
  const costField = makeFreeMovementCostField(board, token.elevation ?? 0);
  let metrics = measureFreeRoute(points, token, board, costField);
  let cappedByAp = false;
  if (!gmOverride) {
    const availableUnits = character.currentAP > 0
      ? Math.max(0, previousCharged + character.currentAP - previousProgress)
      : 0;
    const maxWeightedMeters = freeRemaining + availableUnits / Math.max(0.01, multiplier);
    if (metrics.weightedMeters > maxWeightedMeters + 1e-7) {
      let low = 0;
      let high = 1;
      let best = [points[0] ?? start];
      for (let iteration = 0; iteration < 24; iteration++) {
        const middle = (low + high) / 2;
        const candidate = trimFreeRoute(points, middle, board);
        if (measureFreeRoute(candidate, token, board, costField).weightedMeters <= maxWeightedMeters + 1e-7) {
          low = middle;
          best = candidate;
        } else {
          high = middle;
        }
      }
      points = best;
      metrics = measureFreeRoute(points, token, board, costField);
      cappedByAp = true;
    }
  }

  const movementProgress = previousProgress
    + Math.max(0, metrics.weightedMeters - freeRemaining) * multiplier;
  const movementCharged = Math.floor(movementProgress + 1e-9);
  const cost = gmOverride ? 0 : Math.max(0, movementCharged - previousCharged);
  const cells = freeMovementCells(points, board);
  const finalPosition = points[points.length - 1] ?? start;
  const movedMeters = alreadyMoved + metrics.distanceMeters;
  const blockingReached = !!chosen.blocker && Math.hypot(
    finalPosition.q - chosen.points[chosen.points.length - 1].q,
    finalPosition.r - chosen.points[chosen.points.length - 1].r,
  ) < 1e-6;
  const blockingName = chosen.blocker?.kind === 'vehicle'
    ? chosen.blocker.characterId
    : chosen.blocker?.name;
  let error: string | null = null;
  if (injury.oneHexPerRound && movedMeters > 1 + 1e-7) {
    error = 'Both legs are crippled: maximum movement is one meter per turn.';
  } else if (metrics.distanceMeters < 0.001) {
    error = blockingReached ? `Movement is blocked by ${blockingName}.` : 'Choose a different destination.';
  }
  const warning = blockingReached && metrics.distanceMeters >= 0.001
    ? `Stopped at ${blockingName} collision.`
    : cappedByAp && metrics.distanceMeters >= 0.001
      ? 'Stopped at the available AP limit.'
      : null;
  return {
    cost,
    cumulativeCost: movementCharged,
    token: {
      ...token,
      ...finalPosition,
      ...(gmOverride ? {} : {
        movementTurn: turn,
        movedMeters,
        movementApProgress: movementProgress,
        movementApCharged: movementCharged,
      }),
    },
    points,
    cells,
    distanceMeters: metrics.distanceMeters,
    horizontalMeters: metrics.horizontalMeters,
    verticalMeters: metrics.verticalMeters,
    warning,
    error,
    cappedByAp,
  };
}

/** List in-bounds cells reachable with the character's current AP and movement rules. */
export function reachableWalkingCells(
  character: Character,
  token: BoardToken,
  board: TacticalBoard,
  turn: string,
): BoardCell[] {
  if (character.vehicle || character.combatDevice || character.currentHp <= 0 || character.isKnockedOut) return [];
  const injury = computeInjuryEffects(character);
  const posture = character.position === 'prone' ? 4 : character.position === 'crouching' ? 2 : 1;
  const multiplier = Math.max(0.01, posture * board.movementTerrain * injury.movementApMultiplier * (character.isSwimming ? 3 : 1));
  const bonusMove = (character.perks?.find(perk => perk.perkId === 'bonus_move')?.rank ?? 0) * 2;
  const alreadyMoved = token.movementTurn === turn ? token.movedMeters ?? 0 : 0;
  const freeRemaining = Math.max(0, bonusMove - alreadyMoved);
  const availableMeters = freeRemaining + Math.max(0, character.currentAP) / multiplier;
  const maxCells = Math.min(
    Math.max(board.columns, board.rows),
    Math.floor(availableMeters / Math.max(0.001, board.metersPerCell) + 1e-9),
  );
  if (!maxCells) return [];

  const result: BoardCell[] = [];
  for (let r = Math.max(0, token.r - maxCells); r < Math.min(board.rows, token.r + maxCells + 1); r++) {
    const firstQ = board.grid === 'hex' ? -Math.floor(r / 2) : 0;
    for (let column = 0; column < board.columns; column++) {
      const cell = { q: firstQ + column, r };
      if (cell.q === token.q && cell.r === token.r) continue;
      if (cellDistance(token, cell, board.grid) > maxCells) continue;
      if (!previewWalking(character, token, cell, board, turn).error) result.push(cell);
    }
  }
  return result;
}
export function planWalking(character: Character, token: BoardToken, cell: BoardCell, board: TacticalBoard, turn: string) {
  const preview = previewWalking(character, token, cell, board, turn);
  if (preview.error) throw new Error(preview.error);
  return { cost: preview.cost, token: preview.token };
}
/** Printed pp.29–30: first hex narrow, then three hexes wide, NOT a widening triangle. */
export function burstCorridor(source: BoardCell, target: BoardCell, grid: BoardGrid, rangeCells: number): BoardCell[] {
  const a = cellPoint(source, grid), b = cellPoint(target, grid);
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  if (!distance) return [];
  const ux = (b.x - a.x) / distance, uy = (b.y - a.y) / distance;
  const result: BoardCell[] = [];
  const count = Math.min(512, Math.max(1, Math.ceil(rangeCells)));
  for (let step = 1; step <= count; step++) {
    for (const lateral of step === 1 ? [0] : [-1, 0, 1]) {
      const forward = grid === 'hex' && lateral ? step - 0.5 : step;
      const side = grid === 'hex' ? lateral * Math.sqrt(3) / 2 : lateral;
      const p = pointCell(a.x + ux * forward - uy * side, a.y + uy * forward + ux * side, grid);
      if (!result.some(c => c.q === p.q && c.r === p.r) && cellDistance(source, p, grid) <= count) result.push(p);
    }
  }
  return result;
}
export interface BoardBurstCone {
  /** The cone starts just beyond the intended target, on the side facing away from the attacker. */
  apex: { x: number; y: number };
  baseLeft: { x: number; y: number };
  baseRight: { x: number; y: number };
}
/**
 * Continuous spray-fire area beyond the intended target. Its base reaches the
 * weapon's maximum range and opens to three cell-widths, matching the manual's
 * burst width while avoiding a hex-by-hex outline.
 */
export function burstCone(
  source: BoardCell,
  target: BoardCell,
  grid: BoardGrid,
  rangeCells: number,
): BoardBurstCone | null {
  const a = cellPoint(source, grid), b = cellPoint(target, grid);
  const dx = b.x - a.x, dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(rangeCells) || rangeCells <= distance + 0.5 || distance <= 1e-9) return null;
  const ux = dx / distance, uy = dy / distance;
  const apex = { x: b.x + ux * 0.5, y: b.y + uy * 0.5 };
  const base = { x: a.x + ux * rangeCells, y: a.y + uy * rangeCells };
  const halfWidth = 1.5;
  const px = -uy * halfWidth, py = ux * halfWidth;
  return {
    apex,
    baseLeft: { x: base.x + px, y: base.y + py },
    baseRight: { x: base.x - px, y: base.y - py },
  };
}
export function pointInBurstCone(point: { x: number; y: number }, cone: BoardBurstCone): boolean {
  const cross = (a: { x: number; y: number }, b: { x: number; y: number }, p: { x: number; y: number }) =>
    (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  const sideA = cross(cone.apex, cone.baseLeft, point);
  const sideB = cross(cone.baseLeft, cone.baseRight, point);
  const sideC = cross(cone.baseRight, cone.apex, point);
  const epsilon = 1e-7;
  const hasNegative = sideA < -epsilon || sideB < -epsilon || sideC < -epsilon;
  const hasPositive = sideA > epsilon || sideB > epsilon || sideC > epsilon;
  return !(hasNegative && hasPositive);
}
export function burstConeContainsCell(
  source: BoardCell,
  target: BoardCell,
  cell: BoardCell,
  grid: BoardGrid,
  rangeCells: number,
): boolean {
  const cone = burstCone(source, target, grid, rangeCells);
  return !!cone && pointInBurstCone(cellPoint(cell, grid), cone);
}
export { PILOT_TERRAINS };
export interface DrivingInput {
  speedKph: number;
  desiredSpeedKph?: number;
  maneuver: BoardPath['maneuver'];
  pilotSkill: number;
  terrainModifier: number;
  weatherModifier: number;
  gmPilotBonus?: number;
  night: boolean;
  driverAttacked: boolean;
  round: number;
}
export interface DrivingPilotModifier {
  key: string;
  value: number;
}
export function drivingPilotCheck(
  token: BoardToken,
  vehicle: VehicleProfile,
  input: DrivingInput,
): { target: number; modifiers: DrivingPilotModifier[] } {
  const performance = resolveVehiclePerformance(vehicle);
  const turning = input.maneuver !== 'straight';
  const driverAttacked = input.driverAttacked || token.driverAttackedRound === input.round;
  const modifiers: DrivingPilotModifier[] = [
    { key: 'pilot-skill', value: input.pilotSkill },
    { key: 'gm-bonus', value: input.gmPilotBonus ?? 0 },
    { key: 'terrain', value: input.terrainModifier },
    { key: 'vehicle-terrain', value: performance.terrainPilotModifier },
    { key: 'weather', value: input.weatherModifier },
  ];
  if (vehicle.category === 'motorcycle') modifiers.push({ key: 'motorcycle', value: -10 });
  if (vehicle.id === 'ultralight' || /^ultralight$/i.test(vehicle.name.trim())) {
    modifiers.push({ key: 'ultralight', value: -50 });
  }
  if (input.night) modifiers.push({ key: 'night', value: -10 });
  const topSpeed = performance.topSpeedKph ?? vehicle.topSpeedKph;
  if (topSpeed !== null && input.speedKph > topSpeed / 2) modifiers.push({ key: 'over-half-top-speed', value: -10 });
  if (input.speedKph > token.speedKph * 2) modifiers.push({ key: 'over-double-current-speed', value: -10 });
  if (input.speedKph < token.speedKph / 2) modifiers.push({ key: 'under-half-current-speed', value: -15 });
  if (turning) modifiers.push({ key: 'turning-speed', value: -Math.floor(input.speedKph / 10) * 10 });
  if (driverAttacked) modifiers.push({ key: 'driver-attacked', value: -20 });
  const total = modifiers.reduce((sum, modifier) => sum + modifier.value, 0);
  return { target: Math.max(0, Math.min(200, total)), modifiers };
}
export function calculateDrivingSpeedStep(
  currentSpeedKph: number,
  desiredSpeedKph: number,
  accelerationKphPerRound: number | null,
  brakingKphPerRound: number | null,
): { speedKph: number; turnsToTarget: number | null } {
  const difference = desiredSpeedKph - currentSpeedKph;
  if (difference === 0) return { speedKph: currentSpeedKph, turnsToTarget: 0 };
  const rate = difference > 0 ? accelerationKphPerRound : brakingKphPerRound;
  if (rate === null || rate <= 0) return { speedKph: currentSpeedKph, turnsToTarget: null };
  return {
    speedKph: currentSpeedKph + Math.sign(difference) * Math.min(Math.abs(difference), rate),
    turnsToTarget: Math.ceil(Math.abs(difference) / rate),
  };
}
export function planDriving(token: BoardToken, vehicle: VehicleProfile, input: DrivingInput, board: TacticalBoard): BoardPath {
  if (vehicle.capsized) throw new Error('A capsized vessel cannot maneuver.');
  if (token.lastMovedRound === input.round) throw new Error('This vehicle has already moved this round.');
  const v = resolveVehiclePerformance(vehicle);
  const disabled = (kind: string) => v.systems.some(s => s.kind === kind && vehicleSystemStatus(s) !== 'operational');
  if (disabled('tread')) throw new Error('Treads are inoperative. Adjudicate a forced stop and occupant crash before continuing.');
  const coasting = disabled('engine') || disabled('drive');
  if (coasting && input.speedKph > token.speedKph) throw new Error('Propulsion is inoperative: no acceleration. Enter the GM-adjudicated coasting speed.');
  if (disabled('controls') && (input.speedKph !== token.speedKph || input.maneuver !== 'straight')) throw new Error('Controls are inoperative: no steering or voluntary speed changes. Use a straight path or GM adjudication.');
  if ([input.speedKph, input.pilotSkill, input.terrainModifier, input.weatherModifier].some(n => !Number.isFinite(n))) throw new Error('Enter valid driving values.');
  if (v.topSpeedKph === null || v.accelerationKphPerRound === null || v.brakingKphPerRound === null) throw new Error('This vehicle requires GM-adjudicated movement. Use GM placement.');
  if (input.speedKph < 0 || input.speedKph > (disabled('engine') ? token.speedKph : v.topSpeedKph)) throw new Error('Requested speed exceeds the vehicle’s current top speed.');
  if (input.speedKph - token.speedKph > (coasting ? 0 : v.accelerationKphPerRound) || token.speedKph - input.speedKph > v.brakingKphPerRound) throw new Error('Requested speed change exceeds the acceleration or braking rate.');
  if (input.maneuver !== 'straight' && (v.turningRadiusMeters === null || v.turningRadiusMeters <= 0)) throw new Error('This vehicle has no defined turning radius. Use GM placement.');
  const turning = input.maneuver !== 'straight';
  const driverAttackPenalty = input.driverAttacked || token.driverAttackedRound === input.round;
  const pilotCheck = drivingPilotCheck(token, vehicle, input);
  const meters = Math.floor(input.speedKph * 2.78);
  const radius = v.turningRadiusMeters ?? 0;
  if (turning && meters < radius * Math.PI / 2) throw new Error('Insufficient movement distance for a full 90° turn at this turning radius.');
  const start = cellPoint(token, board.grid, board.metersPerCell);
  // Compass bearings are clockwise from north; board-point angles are from east with +Y south.
  const angle = (token.facing - 90) * Math.PI / 180, direction = input.maneuver === 'left' ? -1 : 1;
  const samples = Math.min(1024, Math.max(1, Math.ceil(meters / board.metersPerCell)));
  const cells: BoardCell[] = [];
  for (let i = 1; i <= samples; i++) {
    const d = meters * i / samples, arc = Math.min(d / Math.max(radius, 0.001), Math.PI / 2);
    const arcLength = radius * Math.PI / 2;
    const forward = turning ? radius * Math.sin(arc) : d;
    const sideways = turning ? direction * (radius * (1 - Math.cos(arc)) + Math.max(0, d - arcLength)) : 0;
    cells.push(pointCell(start.x + forward * Math.cos(angle) - sideways * Math.sin(angle), start.y + forward * Math.sin(angle) + sideways * Math.cos(angle), board.grid, board.metersPerCell));
  }
  return {
    round: input.round,
    speedKph: input.speedKph,
    ...(input.desiredSpeedKph === undefined ? {} : { desiredSpeedKph: input.desiredSpeedKph }),
    maneuver: input.maneuver,
    cells,
    facing: token.facing + (turning ? direction * 90 : 0),
    check: 'pending',
    target: pilotCheck.target,
    weatherModifier: input.weatherModifier,
    gmPilotBonus: input.gmPilotBonus ?? 0,
    night: input.night,
    driverAttackPenalty,
  };
}
/** Resolve only the active vehicle's queued move on its initiative turn. */
export function resolveDrivingVehicleTurn(
  board: TacticalBoard,
  characterId: string,
  round: number,
  characters?: readonly Character[],
): TacticalBoard {
  const token = board.tokens.find(t => t.characterId === characterId);
  if (!token || token.lastMovedRound === round) return board;
  const character = characters?.find(c => c.id === characterId && !c.inStorage);
  const vehicle = character?.vehicle;
  const path = token.path?.round === round ? token.path : undefined;
  if (characters && !vehicle) {
    return {
      ...board,
      tokens: board.tokens.map(t => t.characterId === characterId
        ? { ...t, path: undefined, speedKph: 0, lastMovedRound: round }
        : t),
    };
  }
  if (!path) {
    return {
      ...board,
      tokens: board.tokens.map(t => t.characterId === characterId
        ? { ...t, path: undefined, lastMovedRound: round }
        : t),
    };
  }
  if (path.check === 'pending') throw new Error('Resolve this vehicle’s Pilot check before ending its turn.');
  if (path.check === 'failure' && !path.crashResolved) {
    throw new Error('Resolve the vehicle crash before ending its turn.');
  }
  if (vehicle) {
    const performance = resolveVehiclePerformance(vehicle);
    const disabled = (kind: string) => performance.systems.some(s => s.kind === kind && vehicleSystemStatus(s) !== 'operational');
    const speedLimit = disabled('engine') ? token.speedKph : performance.topSpeedKph ?? Infinity;
    if (disabled('tread') || speedLimit < path.speedKph || ((disabled('engine') || disabled('drive')) && path.speedKph > token.speedKph)
      || (disabled('controls') && (path.maneuver !== 'straight' || path.speedKph !== token.speedKph))) {
      throw new Error('Vehicle condition changed. Replan its movement using its current speed limit or adjudicate a forced stop.');
    }
  }
  const end = path.cells.at(-1);
  if (!end) throw new Error('This vehicle path has no destination.');
  if (path.check === 'success') {
    const obstacle = movementObstacleOnPath(token, path.cells, board, path.facing);
    if (obstacle) throw new Error(`Vehicle path is blocked by ${obstacle.name}.`);
  }
  return {
    ...board,
    tokens: board.tokens.map(t => t.characterId !== characterId ? t : path.check === 'success'
      ? { ...t, ...end, facing: path.facing, speedKph: path.speedKph, lastMovedRound: round, path: undefined }
      : { ...t, ...end, facing: path.facing, speedKph: 0, lastMovedRound: round, path: undefined }),
  };
}

/** Resolve a successful vehicle route as part of the assigned driver's active turn. */
export function resolveImmediateDriverVehicleMovement(
  board: TacticalBoard,
  vehicleCharacterId: string,
  round: number,
  characters: readonly Character[],
  activeDriverCharacterId: string | null,
  enabled: boolean,
): TacticalBoard {
  if (!enabled) throw new Error('Immediate driver-turn vehicle movement is disabled.');
  const vehicle = characters.find(character => character.id === vehicleCharacterId && !!character.vehicle);
  if (!vehicle || !activeDriverCharacterId
    || vehicle.vehicleCrew?.pilotCharacterId !== activeDriverCharacterId) {
    throw new Error('Only the assigned driver can resolve this vehicle during their initiative turn.');
  }
  const token = board.tokens.find(item => item.characterId === vehicleCharacterId);
  if (token?.path?.round !== round || token.path.check !== 'success') {
    throw new Error('A successful Pilot check is required before immediate vehicle movement.');
  }
  return resolveDrivingVehicleTurn(board, vehicleCharacterId, round, characters);
}
