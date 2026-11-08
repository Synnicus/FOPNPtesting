import { DEFAULT_SKILLS } from '../context/types.ts';
import { createTacticalBoard } from '../data/tacticalBoard.ts';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '../data/vehicles.ts';

const [runId, testName] = process.argv.slice(2);
if (!runId || !testName) throw new Error('Pass a unique run ID and test name.');

const pilotId = `${runId}-pilot`;
const pilot = {
  id: pilotId,
  name: `${testName} Pilot`,
  type: 'pc',
  race: 'human',
  level: 1,
  xp: 0,
  special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
  maxHp: 30,
  currentHp: 30,
  armorClass: 5,
  tempAC: 0,
  maxAP: 7,
  currentAP: 7,
  position: 'standing',
  sequence: 10,
  skills: { ...DEFAULT_SKILLS, pilot: 50 },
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
};

const corvega = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
if (!corvega) throw new Error('The Corvega test vehicle is missing.');

function vehicleWithTerrainSetup(id, name, antigrav) {
  const character = spawnVehicleCharacter(corvega, id);
  character.name = name;
  character.vehicle = {
    ...character.vehicle,
    terrainPilotModifier: 7,
    enhancements: antigrav ? ['Antigrav Plates'] : [],
  };
  character.vehicleCrew = { pilotCharacterId: pilotId };
  return character;
}

const antigravVehicle = vehicleWithTerrainSetup(
  `${runId}-antigrav`,
  `${testName} Antigrav`,
  true,
);
const standardVehicle = vehicleWithTerrainSetup(
  `${runId}-standard`,
  `${testName} Standard`,
  false,
);

process.stdout.write(JSON.stringify({
  campaignName: testName,
  characters: [pilot, antigravVehicle, standardVehicle],
  customWeapons: [],
  customArmor: [],
  customAmmo: [],
  customBestiaryTemplates: [],
  initiativeEntries: [],
  tacticalBoard: createTacticalBoard(),
}));
