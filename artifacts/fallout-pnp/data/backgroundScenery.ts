export const DEFAULT_BACKGROUND_SCENERY_ID = 'layered-rolling-hills';

export const BACKGROUND_SCENERY_PRESETS = [
  {
    id: 'layered-rolling-hills',
    label: 'Layered Rolling Hills',
    description: 'Three rolling hill and ridge ranges frame the battlefield and fade into the sky.',
  },
  {
    id: 'blasted-out-city',
    label: 'Blasted-Out City',
    description: 'A ring of ruined towers, broken overpasses, and jagged concrete silhouettes.',
  },
  {
    id: 'canyon-mesas',
    label: 'Canyon Mesas',
    description: 'Stepped mesas and eroded buttes surround the battlefield.',
  },
  {
    id: 'irradiated-swamp-dead-woods',
    label: 'Irradiated Swamp / Dead Woods',
    description: 'Dead snags, twisted trunks, and low marsh banks ring the map.',
  },
  {
    id: 'mountain-peaks',
    label: 'Mountain Peaks',
    description: 'Jagged mountain ridges encircle the battlefield.',
  },
  {
    id: 'open-desert-flats',
    label: 'Open Desert Flats',
    description: 'Low, wide dunes keep the horizon open and unobstructed.',
  },
] as const;

export type BackgroundSceneryId = typeof BACKGROUND_SCENERY_PRESETS[number]['id'];

const BACKGROUND_SCENERY_IDS = new Set<string>(BACKGROUND_SCENERY_PRESETS.map(preset => preset.id));

export function isBackgroundSceneryId(value: unknown): value is BackgroundSceneryId {
  return typeof value === 'string' && BACKGROUND_SCENERY_IDS.has(value);
}

export function defaultBackgroundSceneryForTerrain(
  terrainPresetId: unknown,
): BackgroundSceneryId {
  switch (terrainPresetId) {
    case 'blasted-city':
      return 'blasted-out-city';
    case 'irradiated-swamp':
      return 'irradiated-swamp-dead-woods';
    case 'cracked-desert':
    default:
      return DEFAULT_BACKGROUND_SCENERY_ID;
  }
}

export function resolveBackgroundSceneryId(
  backgroundSceneryId: unknown,
  terrainPresetId?: unknown,
): BackgroundSceneryId {
  return isBackgroundSceneryId(backgroundSceneryId)
    ? backgroundSceneryId
    : defaultBackgroundSceneryForTerrain(terrainPresetId);
}
