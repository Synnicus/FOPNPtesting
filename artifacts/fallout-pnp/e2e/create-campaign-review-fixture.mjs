import { DEFAULT_SKILLS } from '../context/types.ts';
import { BUILT_IN_ARMOR } from '../data/armor.ts';
import { BUILT_IN_VEHICLES } from '../data/vehicles.ts';
import { BUILT_IN_WEAPONS } from '../data/weapons.ts';
import { createCampaignBundle } from '../data/portableExports.ts';

const campaignName = process.argv[2];
if (!campaignName) throw new Error('Pass a campaign name.');

const character = (id, name, type) => ({
  id,
  name,
  type,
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
  maxHp: 30,
  currentHp: 30,
  armorClass: 5,
  tempAC: 0,
  maxAP: 7,
  currentAP: 7,
  position: 'standing',
  sequence: 10,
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
});

const weapon = BUILT_IN_WEAPONS.find(item => item.id === 'brass_knuckles');
const armor = BUILT_IN_ARMOR.find(item => item.id === 'leather_jacket');
const vehicle = BUILT_IN_VEHICLES.find(item => item.id === 'dune_buggy');
if (!weapon || !armor || !vehicle) throw new Error('Campaign review fixture records are unavailable.');

const bundle = createCampaignBundle({
  campaignName,
  characters: [
    character('review-pc', `${campaignName} Survivor`, 'pc'),
    character('review-npc', `${campaignName} Contact`, 'npc'),
  ],
  customWeapons: [{ ...weapon, id: 'review-custom-weapon', name: `${campaignName} Knuckles`, isCustom: true }],
  customArmor: [{ ...armor, id: 'review-custom-armor', name: `${campaignName} Jacket`, isCustom: true }],
  customVehicles: [{ ...vehicle, id: 'review-custom-vehicle', name: `${campaignName} Buggy`, isCustom: true }],
  customAmmo: [],
  customConsumables: [],
  campaignMaps: [],
  customBestiaryTemplates: [],
  initiativeEntries: [],
  currentRound: 1,
  combatActive: false,
  activeEntryId: null,
}, []);

process.stdout.write(JSON.stringify(bundle));
