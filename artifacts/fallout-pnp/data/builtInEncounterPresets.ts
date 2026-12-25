import {
  createEncounterPreset,
  type EncounterPreset,
  type EncounterPresetCatalogs,
} from './encounterPresets.ts';
import {
  createTacticalBoard,
  type ObstacleLibrary,
  type TacticalMap,
} from './tacticalBoard.ts';
import { defaultBackgroundSceneryForTerrain } from './backgroundScenery.ts';
import { BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS } from './battlefieldTerrainPresets.ts';

const EMPTY_CATALOGS: EncounterPresetCatalogs = {
  customWeapons: [],
  customArmor: [],
  customAmmo: [],
  customWeaponMods: [],
  customPerks: [],
  customRaces: [],
  customVehicles: [],
  customConsumables: [],
  customTools: [],
  campaignStatuses: [],
  campaignRuleTags: [],
  campaignChemTags: [],
  campaignRaceTags: [],
  customCombatVoiceProfiles: [],
  customCombatWeaponSoundProfiles: [],
};

const EMPTY_OBSTACLE_LIBRARY: ObstacleLibrary = {
  items: [],
  removedPresetIds: [],
};

export const BUILT_IN_ENCOUNTER_PRESETS: EncounterPreset[] = BUILT_IN_BATTLEFIELD_TERRAIN_PRESETS.map(terrain => {
  const activeMap: TacticalMap = {
    id: `builtin-map-${terrain.id}`,
    name: terrain.name,
    board: {
      ...createTacticalBoard(),
      terrainPresetId: terrain.id,
      backgroundSceneryId: defaultBackgroundSceneryForTerrain(terrain.id),
    },
    crewLinks: {},
  };

  return createEncounterPreset({
    id: `builtin-${terrain.id}`,
    name: terrain.name,
    savedAt: 0,
    activeMap,
    obstacleLibrary: EMPTY_OBSTACLE_LIBRARY,
    characters: [],
    initiativeEntries: [],
    currentRound: 1,
    combatActive: false,
    activeEntryId: null,
    combatLogEntries: [],
    catalogs: EMPTY_CATALOGS,
  });
});
