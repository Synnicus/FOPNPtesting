import { DEFAULT_SKILLS } from '../context/types.ts';
import { BUILT_IN_VEHICLES, spawnVehicleCharacter } from '../data/vehicles.ts';
import { createTacticalBoard, makeBoardToken } from '../data/tacticalBoard.ts';

const [runId, testName, mode = 'target', aimedCritical = ''] = process.argv.slice(2);
if (!runId || !testName) throw new Error('Pass a unique run ID and test name.');

const aimedCriticalPerk = {
  id: 'native-guaranteed-aimed-critical',
  name: 'Native Aimed Critical Test',
  description: 'Ensures the native regression can exercise aimed critical effects.',
  category: 'combat',
  minLevel: 1,
  maxRanks: 1,
  programmatic: true,
  effects: [{ id: 'guaranteed-critical', kind: 'automaticCritical', value: 1, perRank: false }],
};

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
    perks: shooter && aimedCritical === 'aimed' ? [{ perkId: aimedCriticalPerk.id, rank: 1 }] : [],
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

const tacticalBoard = createTacticalBoard();
const activeEntry = mode !== 'alternate'
  ? (() => {
      const pilot = characters.find(candidate => !candidate.vehicle);
      if (!pilot) throw new Error('The critical fixture pilot is missing.');
      return {
        id: `init-${pilot.id}`,
        characterId: pilot.id,
        name: pilot.name,
        initiative: 30,
        sequence: pilot.sequence,
        currentAP: pilot.currentAP,
        maxAP: pilot.maxAP,
        currentHp: pilot.currentHp,
        maxHp: pilot.maxHp,
        armorClass: pilot.armorClass,
        tempAC: 0,
        position: pilot.position,
        hasActed: false,
        isActive: true,
      };
    })()
  : null;
if (mode !== 'alternate') {
  const vehicle = characters.find(candidate => candidate.vehicle);
  if (!vehicle) throw new Error('The critical fixture vehicle is missing.');
  tacticalBoard.tokens = [
    { ...makeBoardToken(vehicle.id, { q: 10, r: 0 }, true), speedKph: 35 },
  ];
}

process.stdout.write(JSON.stringify({
  campaignName: testName,
  characters,
  customPerks: mode !== 'alternate' && aimedCritical === 'aimed' ? [aimedCriticalPerk] : [],
  customWeapons: [],
  customArmor: [],
  customAmmo: [],
  customBestiaryTemplates: [],
  initiativeEntries: activeEntry ? [activeEntry] : [],
  activeEntryId: activeEntry?.id ?? null,
  currentRound: 1,
  combatActive: !!activeEntry,
  tacticalBoard,
}));
