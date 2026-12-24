import type { TacticalTerrainPresetId } from '@/data/tacticalBoard';

const DEFAULT_DESERT_TERRAIN = require('../../assets/images/combat-desert.jpg');
const BLASTED_CITY_TERRAIN = require('../../assets/images/combat-city-ruins.jpg');
const IRRADIATED_SWAMP_TERRAIN = require('../../assets/images/combat-irradiated-swamp.jpg');

export function tacticalTerrainAsset(presetId?: TacticalTerrainPresetId): string | number {
  if (presetId === 'cracked-desert') return DEFAULT_DESERT_TERRAIN;
  if (presetId === 'blasted-city') return BLASTED_CITY_TERRAIN;
  if (presetId === 'irradiated-swamp') return IRRADIATED_SWAMP_TERRAIN;
  return DEFAULT_DESERT_TERRAIN;
}
