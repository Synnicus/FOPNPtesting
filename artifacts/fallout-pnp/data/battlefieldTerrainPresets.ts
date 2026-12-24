import type { TacticalTerrainPresetId } from './tacticalBoard.ts';

export const BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS = [
  {
    id: 'cracked-desert',
    name: 'Cracked Desert',
    description: 'An open wasteland of dry earth and cracked desert ground.',
    icon: 'sun',
  },
  {
    id: 'blasted-city',
    name: 'Blasted-Out City',
    description: 'Broken city blocks with damaged asphalt roads crossing the ruins.',
    icon: 'navigation',
  },
  {
    id: 'irradiated-swamp',
    name: 'Irradiated Swamp',
    description: 'Toxic pools and radioactive barrels scattered through marshland.',
    icon: 'droplet',
  },
] as const satisfies ReadonlyArray<{
  id: TacticalTerrainPresetId;
  name: string;
  description: string;
  icon: 'sun' | 'navigation' | 'droplet';
}>;
