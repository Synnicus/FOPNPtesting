import { DEFAULT_SKILLS } from '../context/types.ts';
import { createVehicleInitiativeEntry } from '../data/initiativeSync.ts';
import { createTacticalBoard, makeBoardToken } from '../data/tacticalBoard.ts';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '../data/vehicles.ts';

const [runId, testName] = process.argv.slice(2);
if (!runId || !testName) throw new Error('Pass a unique run ID and test name.');

const profile = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'm60a2');
if (!profile) throw new Error('The M60A2 test vehicle is missing.');

const attacker = {
  id: `${runId}-attacker`,
  name: `${testName} Attacker`,
  type: 'pc',
  race: 'human',
  level: 1,
  xp: 0,
  special: { strength: 5, perception: 10, endurance: 10, charisma: 5, intelligence: 5, agility: 10, luck: 5 },
  maxHp: 40,
  currentHp: 40,
  armorClass: 5,
  tempAC: 0,
  maxAP: 10,
  currentAP: 10,
  position: 'standing',
  sequence: 10,
  skills: { ...DEFAULT_SKILLS, smallGuns: 100 },
  taggedSkills: [],
  unspentSkillPoints: 0,
  perks: [],
  radiationResistance: 0,
  gasResistance: 0,
  electricityResistance: 0,
  equippedWeaponId: 'hunting_rifle',
  rightHandWeaponId: 'hunting_rifle',
  inventoryWeaponIds: ['hunting_rifle'],
  weaponAmmoStates: [{ weaponId: 'hunting_rifle', currentAmmo: 10, conditionBoxes: 0, ammoTypeId: '223_fmj' }],
  injuries: [],
  isKnockedOut: false,
  knockOutRoundsLeft: 0,
  conditions: [],
};
const vehicle = spawnVehicleCharacter(profile, `${runId}-vehicle`);
vehicle.name = `${testName} Tank`;
vehicle.vehicle = { ...vehicle.vehicle, inMotion: true };
vehicle.vehicleCrew = { pilotCharacterId: attacker.id };

const attackerEntry = {
  id: `init-${attacker.id}`,
  characterId: attacker.id,
  name: attacker.name,
  initiative: 30,
  sequence: attacker.sequence,
  currentAP: attacker.maxAP,
  maxAP: attacker.maxAP,
  currentHp: attacker.currentHp,
  maxHp: attacker.maxHp,
  armorClass: attacker.armorClass,
  tempAC: 0,
  position: attacker.position,
  hasActed: false,
  isActive: true,
};
const vehicleEntry = createVehicleInitiativeEntry(vehicle, attackerEntry);
const board = createTacticalBoard();
board.tokens = [
  makeBoardToken(attacker.id, { q: 0, r: 0 }),
  { ...makeBoardToken(vehicle.id, { q: 10, r: 0 }, true), speedKph: 37 },
];

process.stdout.write(JSON.stringify({
  campaignName: testName,
  characters: [attacker, vehicle],
  customWeapons: [],
  customArmor: [],
  customAmmo: [],
  customBestiaryTemplates: [],
  initiativeEntries: [attackerEntry, vehicleEntry],
  activeEntryId: attackerEntry.id,
  currentRound: 1,
  combatActive: true,
  tacticalBoard: board,
  pendingVehicleTreadCrashes: [],
}));
