import { DEFAULT_SKILLS } from '../context/types.ts';
import { BUILT_IN_VEHICLES } from '../data/vehicles.ts';
import { createCampaignBundle, vehiclePortraitAsset } from '../data/portableExports.ts';

const [runId, campaignName, mode] = process.argv.slice(2);
if (!runId || !campaignName) throw new Error('Pass a unique run ID and campaign name.');
if (mode !== undefined && mode !== 'partial-audio' && mode !== 'radio-without-volume') {
  throw new Error(`Unknown fixture mode: ${mode}`);
}

const characterId = `native-portrait-options-${runId}`;
const vehicleId = `native-vehicle-portrait-options-${runId}`;
const portraitBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1iAAAAAASUVORK5CYII=';
const vehicle = {
  ...BUILT_IN_VEHICLES[0],
  id: vehicleId,
  isCustom: true,
};
const asset = vehiclePortraitAsset(vehicleId, 'image/png', portraitBase64);
if (!asset) throw new Error('Could not create the portable portrait fixture.');

const character = {
  id: characterId,
  name: 'Manual Override Regression Character',
  type: 'npc',
  race: 'human',
  level: 1,
  xp: 0,
  special: {
    strength: 5,
    perception: 5,
    endurance: 5,
    charisma: 5,
    intelligence: 5,
    agility: 5,
    luck: 5,
  },
  maxHp: 37,
  currentHp: 37,
  armorClass: 27,
  tempAC: 0,
  maxAP: 8,
  currentAP: 7,
  position: 'standing',
  sequence: 29,
  manualDerivedStats: {
    armorClass: 27,
    maxAP: 8,
    sequence: 29,
    criticalChance: 13,
    baseMaxHp: 37,
  },
  skills: { ...DEFAULT_SKILLS },
  taggedSkills: [],
  unspentSkillPoints: 0,
  perks: [],
  radiationResistance: 0,
  gasResistance: 0,
  electricityResistance: 0,
  weaponAmmoStates: [],
  injuries: [],
  isKnockedOut: false,
  knockOutRoundsLeft: 0,
  conditions: [],
  portrait: `data:image/png;base64,${portraitBase64}`,
};

const audioPreferences = mode === 'partial-audio'
  ? { systemSoundsEnabled: false, combatSoundsVolume: 0.35 }
  : mode === 'radio-without-volume'
    ? {
        systemSoundsEnabled: false,
        combatSoundsEnabled: true,
        musicEnabled: true,
      }
    : {
        systemSoundsEnabled: false,
        combatSoundsEnabled: false,
        combatSoundsVolume: 0.35,
        musicEnabled: false,
        musicVolume: 0.5,
      };
const bundle = createCampaignBundle({
  campaignName,
  characters: [character],
  customWeapons: [],
  customArmor: [],
  customAmmo: [],
  customBestiaryTemplates: [],
  customVehicles: [vehicle],
  initiativeEntries: [],
  currentRound: 1,
  combatActive: false,
  activeEntryId: null,
  visualTheme: 'eastern',
  ...audioPreferences,
}, [asset]);

process.stdout.write(JSON.stringify(bundle));
