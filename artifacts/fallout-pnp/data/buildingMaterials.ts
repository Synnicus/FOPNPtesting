import { Asset } from 'expo-asset';
import type { BuildingMaterialId } from './tacticalBoard';

const MATERIAL_ASSETS: Record<BuildingMaterialId, number> = {
  'wasteland-wood': require('../assets/images/shotgun-shack-wood.png'),
  'wasteland-metal': require('../assets/images/shotgun-shack-tin.jpg'),
};

export const BUILDING_MATERIAL_CHOICES: { id: BuildingMaterialId; name: string }[] = [
  { id: 'wasteland-wood', name: 'Weathered shack wood' },
  { id: 'wasteland-metal', name: 'Corrugated wasteland metal' },
];

export function buildingMaterialUri(id: BuildingMaterialId | undefined): string | undefined {
  if (!id) return undefined;
  return Asset.fromModule(MATERIAL_ASSETS[id]).uri;
}

export function buildingMaterialSource(id: BuildingMaterialId | undefined): number | undefined {
  return id ? MATERIAL_ASSETS[id] : undefined;
}
