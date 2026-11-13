import { DEFAULT_SKILLS } from '../context/types.ts';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '../data/vehicles.ts';
import { createTacticalBoard } from '../data/tacticalBoard.ts';

const [runId, testName, mode = 'target'] = process.argv.slice(2);
if (!runId || !testName) throw new Error('Pass a unique run ID and test name.');

function character(id, name, shooter = false) {
  return {
    id,
    name,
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
    skills: { ...DEFAULT_SKILLS, smallGuns: shooter ? 100 : 50 },
    taggedSkills: [],
    unspentSkillPoints: 0,
    perks: [],
    radiationResistance: 0,
    gasResistance: 0,
    electricityResistance: 0,
    weaponAmmoStates: shooter
      ? [{ weaponId: 'hunting_rifle', currentAmmo: 10, conditionBoxes: 0, ammoTypeId: '223_fmj' }]
      : [],
    ...(shooter ? {
      equippedWeaponId: 'hunting_rifle',
      rightHandWeaponId: 'hunting_rifle',
      inventoryWeaponIds: ['hunting_rifle'],
    } : {}),
    injuries: [],
    isKnockedOut: false,
    knockOutRoundsLeft: 0,
    conditions: [],
  };
}

const characters = mode === 'alternate'
  ? [character(`${runId}-alternate`, `${testName} Character`)]
  : (() => {
      const attacker = character(`${runId}-attacker`, `${testName} Attacker`, true);
      const profile = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
      if (!profile) throw new Error('The Corvega test vehicle is missing.');
      const vehicle = spawnVehicleCharacter(profile, `${runId}-vehicle`);
      vehicle.name = `${testName} Vehicle`;
      vehicle.vehicle.enhancements = ['NOz Booster'];
      vehicle.vehicle.nitrousTanksAvailable = true;
      vehicle.vehicleCrew = { pilotCharacterId: attacker.id };
      return [attacker, vehicle];
    })();

process.stdout.write(JSON.stringify({
  campaignName: testName,
  characters,
  customWeapons: [],
  customArmor: [],
  customAmmo: [],
  customBestiaryTemplates: [],
  initiativeEntries: [],
  tacticalBoard: createTacticalBoard(),
}));
