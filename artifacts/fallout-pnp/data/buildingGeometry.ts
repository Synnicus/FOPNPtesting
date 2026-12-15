import type { BuildingDefinition } from './tacticalBoard.ts';
import {
  decodeVehicleArtworkDataUri,
  decodeVehicleArtworkDataUriAsync,
  dominantVisibleArtworkColor,
} from './vehicleArtworkExtrusion.ts';

export type BuildingPoint3 = readonly [number, number, number];
export type BuildingRoofTriangle = readonly [BuildingPoint3, BuildingPoint3, BuildingPoint3];

export interface GabledRoofPanelPlacement {
  panelWidth: number;
  rotationX: number;
  centerY: number;
  centerZ: number;
  slopeLength: number;
}

const WALL_SIDES = ['north', 'east', 'south', 'west'] as const;

export function buildingRoofRise(style: 'gable' | 'pyramid', width: number, depth: number): number {
  if (style === 'gable') return Math.max(0, depth) * 0.24;
  return Math.max(0, Math.min(width, depth)) * 0.42;
}

export function gabledRoofPanelPlacements(
  width: number,
  depth: number,
  wallHeight: number,
): GabledRoofPanelPlacement[] {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(depth) || depth <= 0
    || !Number.isFinite(wallHeight)) return [];
  const rise = buildingRoofRise('gable', 0, depth);
  const halfRun = depth / 2;
  const slopeLength = Math.hypot(halfRun, rise);
  const angle = Math.atan2(rise, halfRun);
  return [
    {
      panelWidth: width,
      rotationX: Math.PI / 2 - angle,
      centerY: wallHeight + rise / 2,
      centerZ: -depth / 4,
      slopeLength,
    },
    {
      panelWidth: width,
      rotationX: angle - Math.PI / 2,
      centerY: wallHeight + rise / 2,
      centerZ: depth / 4,
      slopeLength,
    },
  ];
}

export function pyramidRoofTriangles(width: number, depth: number, wallHeight: number): BuildingRoofTriangle[] {
  if (!Number.isFinite(width) || !Number.isFinite(depth) || !Number.isFinite(wallHeight)
    || width <= 0 || depth <= 0) return [];
  const halfWidth = width / 2;
  const halfDepth = depth / 2;
  const peak: BuildingPoint3 = [0, wallHeight + buildingRoofRise('pyramid', width, depth), 0];
  const nw: BuildingPoint3 = [-halfWidth, wallHeight, -halfDepth];
  const ne: BuildingPoint3 = [halfWidth, wallHeight, -halfDepth];
  const se: BuildingPoint3 = [halfWidth, wallHeight, halfDepth];
  const sw: BuildingPoint3 = [-halfWidth, wallHeight, halfDepth];

  return [
    [nw, peak, ne],
    [ne, peak, se],
    [se, peak, sw],
    [sw, peak, nw],
  ];
}

export function buildingWallSegmentPlacement(
  run: number,
  start: number,
  end: number,
  seamOverlap: number,
): { centerOffset: number; length: number } {
  const safeRun = Math.max(0, run);
  const safeStart = Math.max(0, Math.min(safeRun, start));
  const safeEnd = Math.max(safeStart, Math.min(safeRun, end));
  const overlap = Math.max(0, seamOverlap);
  const startExtension = safeStart <= 0.005 ? overlap : 0;
  const endExtension = safeRun - safeEnd <= 0.005 ? overlap : 0;
  return {
    centerOffset: (safeStart + safeEnd - safeRun) / 2 + (endExtension - startExtension) / 2,
    length: safeEnd - safeStart + startExtension + endExtension,
  };
}

/** Samples each wall texture's dominant visible color and picks the most common result. */
export function sampleBuildingCornerBeamColor(building: BuildingDefinition): string | undefined {
  const counts = new Map<string, number>();
  for (const side of WALL_SIDES) {
    const uri = building.walls[side].textureDataUri;
    if (!uri) continue;
    const artwork = decodeVehicleArtworkDataUri(uri);
    const color = artwork ? dominantVisibleArtworkColor(artwork) : null;
    if (color === null) continue;
    const hex = `#${color.toString(16).padStart(6, '0')}`;
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  let sampled: string | undefined;
  let highestCount = 0;
  for (const [color, count] of counts) {
    if (count > highestCount) {
      sampled = color;
      highestCount = count;
    }
  }
  return sampled;
}

/** Samples wall textures including WebP through the supported browser image decoders. */
export async function sampleBuildingCornerBeamColorAsync(building: BuildingDefinition): Promise<string | undefined> {
  const counts = new Map<string, number>();
  const artworks = await Promise.all(WALL_SIDES.map(side => {
    const uri = building.walls[side].textureDataUri;
    return uri ? decodeVehicleArtworkDataUriAsync(uri) : null;
  }));
  for (const artwork of artworks) {
    const color = artwork ? dominantVisibleArtworkColor(artwork) : null;
    if (color === null) continue;
    const hex = `#${color.toString(16).padStart(6, '0')}`;
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  let sampled: string | undefined;
  let highestCount = 0;
  for (const [color, count] of counts) {
    if (count > highestCount) {
      sampled = color;
      highestCount = count;
    }
  }
  return sampled;
}
