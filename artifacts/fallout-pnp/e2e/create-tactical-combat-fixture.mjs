import { DEFAULT_SKILLS } from '../context/types.ts';
import { createTacticalBoard, makeBoardToken } from '../data/tacticalBoard.ts';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '../data/vehicles.ts';

const [runId, testName] = process.argv.slice(2);
if (!runId || !testName) throw new Error('Pass a unique run ID and test name.');

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z1iAAAAAASUVORK5CYII=';
const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function character(id, name, { pilot = 0, weapon = false } = {}) {
  return {
    id,
    name,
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
    skills: { ...DEFAULT_SKILLS, pilot, bigGuns: 75 },
    taggedSkills: [],
    unspentSkillPoints: 0,
    perks: [],
    radiationResistance: 0,
    gasResistance: 0,
    electricityResistance: 0,
    weaponAmmoStates: weapon
      ? [{ weaponId: 'minigun', currentAmmo: 120, conditionBoxes: 0, ammoTypeId: '5mm' }]
      : [],
    ...(weapon ? { equippedWeaponId: 'minigun', rightHandWeaponId: 'minigun', inventoryWeaponIds: ['minigun'] } : {}),
    injuries: [],
    isKnockedOut: false,
    knockOutRoundsLeft: 0,
    conditions: [],
    portrait: png,
  };
}

const pilot = character(`${runId}-pilot`, `${testName} Pilot`, { pilot: 75 });
const gunner = character(`${runId}-gunner`, `${testName} Gunner`);
const target = character(`${runId}-target`, `${testName} Target`, { weapon: true });
const corvegaProfile = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
if (!corvegaProfile) throw new Error('The Corvega test vehicle is missing.');
const vehicle = {
  ...spawnVehicleCharacter(corvegaProfile, `${runId}-vehicle`),
  name: `${testName} Vehicle`,
  vehicleCrew: { pilotCharacterId: pilot.id, gunnerCharacterId: gunner.id },
};
const tacticalBoard = {
  ...createTacticalBoard(),
  backgroundDataUri: png,
  tokens: [
    makeBoardToken(target.id, { q: 4, r: 0 }),
    { ...makeBoardToken(vehicle.id, { q: 12, r: 0 }, true), imageDataUri: gif },
  ],
};

process.stdout.write(JSON.stringify({
  campaignName: testName,
  characters: [pilot, gunner, target, vehicle],
  customWeapons: [],
  customArmor: [],
  customAmmo: [],
  customBestiaryTemplates: [],
  initiativeEntries: [],
  tacticalBoard,
}));
