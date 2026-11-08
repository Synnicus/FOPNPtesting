import { DEFAULT_SKILLS } from '../context/types.ts';
import { createVehicleInitiativeEntry } from '../data/initiativeSync.ts';
import { createTacticalBoard, makeBoardToken } from '../data/tacticalBoard.ts';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '../data/vehicles.ts';

const [runId, testName] = process.argv.slice(2);
if (!runId || !testName) throw new Error('Pass a unique run ID and test name.');

const corvega = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
if (!corvega) throw new Error('The Corvega test vehicle is missing.');

function character(id, name, { shooter = false } = {}) {
  return {
    id,
    name,
    type: 'pc',
    race: 'human',
    level: 1,
    xp: 0,
    special: { strength: 5, perception: 10, endurance: 10, charisma: 5, intelligence: 5, agility: 10, luck: 1 },
    maxHp: 40,
    currentHp: 40,
    armorClass: 5,
    tempAC: 0,
    maxAP: 10,
    currentAP: 10,
    position: 'standing',
    sequence: 10,
    skills: { ...DEFAULT_SKILLS, smallGuns: shooter ? 100 : 50 },
    taggedSkills: [],
    unspentSkillPoints: 0,
    perks: [],
    radiationResistance: 0,
    gasResistance: 0,
    electricityResistance: 0,
    ...(shooter ? {
      equippedWeaponId: 'hunting_rifle',
      rightHandWeaponId: 'hunting_rifle',
      inventoryWeaponIds: ['hunting_rifle'],
      weaponAmmoStates: [{
        weaponId: 'hunting_rifle',
        currentAmmo: 10,
        conditionBoxes: 0,
        ammoTypeId: '223_fmj',
      }],
    } : { weaponAmmoStates: [] }),
    injuries: [],
    isKnockedOut: false,
    knockOutRoundsLeft: 0,
    conditions: [],
  };
}

function crashVehicle(id, name, pilotId, passengerId) {
  const vehicleCharacter = spawnVehicleCharacter(corvega, id);
  vehicleCharacter.name = name;
  vehicleCharacter.vehicle = {
    ...vehicleCharacter.vehicle,
    inMotion: true,
    damageResistance: {
      normal: 0,
      laser: 0,
      fire: 0,
      plasma: 0,
      explosion: 0,
    },
    systems: vehicleCharacter.vehicle.systems.map((system, index) => index === 0
      ? { ...system, id: 'tread-1', name: 'Left tread', kind: 'tread', currentHp: 1, maxHp: 1 }
      : system),
  };
  vehicleCharacter.vehicleCrew = {
    pilotCharacterId: pilotId,
    passengerCharacterIds: { 1: passengerId },
  };
  return vehicleCharacter;
}

function initiativeEntry(characterRecord, initiative, active = false) {
  return {
    id: `init-${characterRecord.id}`,
    characterId: characterRecord.id,
    name: characterRecord.name,
    initiative,
    sequence: characterRecord.sequence,
    currentAP: characterRecord.maxAP,
    maxAP: characterRecord.maxAP,
    currentHp: characterRecord.currentHp,
    maxHp: characterRecord.maxHp,
    armorClass: characterRecord.armorClass,
    tempAC: 0,
    position: characterRecord.position,
    hasActed: false,
    isActive: active,
  };
}

const shooterOne = character(`${runId}-shooter-one`, `${testName} Shooter One`, { shooter: true });
const pilotOne = character(`${runId}-pilot-one`, `${testName} Pilot One`);
const passengerOne = character(`${runId}-passenger-one`, `${testName} Passenger One`);
const shooterTwo = character(`${runId}-shooter-two`, `${testName} Shooter Two`, { shooter: true });
const pilotTwo = character(`${runId}-pilot-two`, `${testName} Pilot Two`);
const passengerTwo = character(`${runId}-passenger-two`, `${testName} Passenger Two`);
const capturedVehicle = crashVehicle(
  `${runId}-captured-vehicle`,
  `${testName} Captured Speed`,
  pilotOne.id,
  passengerOne.id,
);
const manualVehicle = crashVehicle(
  `${runId}-manual-vehicle`,
  `${testName} Manual Speed`,
  pilotTwo.id,
  passengerTwo.id,
);
const characters = [
  shooterOne,
  pilotOne,
  passengerOne,
  shooterTwo,
  pilotTwo,
  passengerTwo,
  capturedVehicle,
  manualVehicle,
];
const initiativeEntries = [
  initiativeEntry(shooterOne, 30, true),
  initiativeEntry(shooterTwo, 20),
  createVehicleInitiativeEntry(capturedVehicle, initiativeEntry(pilotOne, 10)),
  createVehicleInitiativeEntry(manualVehicle, initiativeEntry(pilotTwo, 5)),
];
const board = createTacticalBoard();
board.tokens = [
  makeBoardToken(shooterOne.id, { q: 0, r: 0 }),
  makeBoardToken(shooterTwo.id, { q: 0, r: 2 }),
  { ...makeBoardToken(capturedVehicle.id, { q: 10, r: 0 }, true), speedKph: 37 },
  { ...makeBoardToken(manualVehicle.id, { q: 10, r: 2 }, true), speedKph: 0 },
];

process.stdout.write(JSON.stringify({
  campaignName: testName,
  characters,
  customWeapons: [],
  customArmor: [],
  customAmmo: [],
  customBestiaryTemplates: [],
  initiativeEntries,
  activeEntryId: `init-${shooterOne.id}`,
  currentRound: 1,
  combatActive: true,
  tacticalBoard: board,
  pendingVehicleTreadCrashes: [],
}));
