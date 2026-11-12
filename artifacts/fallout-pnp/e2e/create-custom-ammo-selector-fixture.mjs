import { DEFAULT_SKILLS } from '../context/types.ts';
import { BUILT_IN_WEAPONS } from '../data/weapons.ts';
import { createCampaignBundle } from '../data/portableExports.ts';

const [runId, campaignName] = process.argv.slice(2);
if (!runId || !campaignName) throw new Error('Pass a unique run ID and campaign name.');

const ammoId = `native-pulse-arrow-${runId}`;
const weaponId = `native-pulse-bow-${runId}`;
const characterId = `native-pulse-archer-${runId}`;
const ammo = {
  id: ammoId,
  name: `${campaignName} Round`,
  value: 0,
  acMod: 0,
  drMod: 0,
  dmgDieCount: 1,
  dmgDie: 6,
  dmgBonus: 0,
  volume: 0,
  components: [{
    id: 'pulse-damage',
    label: 'Pulse damage',
    type: 'normal',
    dmgDieCount: 1,
    dmgDie: 6,
    dmgBonus: 0,
  }],
  isCustom: true,
};
const baseBow = BUILT_IN_WEAPONS.find(weapon => weapon.id === 'wooden_bow');
if (!baseBow) throw new Error('The Wooden Bow fixture is missing.');
const weapon = {
  ...baseBow,
  id: weaponId,
  name: `${campaignName} Bow`,
  compatibleAmmo: [ammoId, 'arrow'],
  isCustom: true,
};
const character = {
  id: characterId,
  name: `${campaignName} Archer`,
  type: 'pc',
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
  skills: { ...DEFAULT_SKILLS, smallGuns: 50 },
  taggedSkills: [],
  unspentSkillPoints: 0,
  perks: [],
  radiationResistance: 0,
  gasResistance: 0,
  electricityResistance: 0,
  equippedWeaponId: weaponId,
  rightHandWeaponId: weaponId,
  inventoryWeaponIds: [weaponId],
  inventoryItems: [{ category: 'ammo', itemId: ammoId, quantity: 4 }],
  weaponAmmoStates: [{
    weaponId,
    currentAmmo: 1,
    conditionBoxes: 0,
    ammoTypeId: ammoId,
  }],
  injuries: [],
  isKnockedOut: false,
  knockOutRoundsLeft: 0,
  conditions: [],
};

const bundle = createCampaignBundle({
  campaignName,
  characters: [character],
  customWeapons: [weapon],
  customArmor: [],
  customAmmo: [ammo],
  customBestiaryTemplates: [],
  initiativeEntries: [],
  currentRound: 1,
  combatActive: false,
  activeEntryId: null,
}, []);

process.stdout.write(JSON.stringify(bundle));
