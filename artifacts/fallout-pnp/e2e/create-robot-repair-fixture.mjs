import { DEFAULT_SKILLS } from "../context/types.ts";
import { createCampaignBundle } from "../data/portableExports.ts";

const [runId, campaignName] = process.argv.slice(2);
if (!runId || !campaignName) {
  throw new Error("Pass a unique run ID and campaign name.");
}

const mechanic = {
  id: `native-robot-repair-mechanic-${runId}`,
  name: `${campaignName} Mechanic`,
  type: "pc",
  race: "human",
  level: 1,
  xp: 0,
  special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
  maxHp: 30,
  currentHp: 30,
  armorClass: 5,
  tempAC: 0,
  maxAP: 7,
  currentAP: 7,
  position: "standing",
  sequence: 10,
  skills: { ...DEFAULT_SKILLS, repair: 100 },
  taggedSkills: [],
  unspentSkillPoints: 0,
  perks: [{ perkId: "stat", rank: 1 }],
  radiationResistance: 0,
  gasResistance: 0,
  electricityResistance: 0,
  weaponAmmoStates: [],
  injuries: [],
  isKnockedOut: false,
  knockOutRoundsLeft: 0,
  conditions: [],
};

const lowRepairMechanic = {
  ...mechanic,
  id: `native-robot-repair-low-skill-mechanic-${runId}`,
  name: `${campaignName} Low Repair Mechanic`,
  skills: { ...DEFAULT_SKILLS, repair: 0 },
};

function robot(suffix, label, currentHp, maxHp, traits = [], isKnockedOut = false) {
  return {
    ...mechanic,
    id: `native-robot-repair-${suffix}-${runId}`,
    name: `${campaignName} ${label}`,
    race: "robot",
    currentHp,
    maxHp,
    currentAP: 0,
    position: isKnockedOut ? "prone" : mechanic.position,
    traits,
    isKnockedOut,
    knockOutRoundsLeft: isKnockedOut ? 3 : 0,
  };
}

const bundle = createCampaignBundle(
  {
    campaignName,
    characters: [
      mechanic,
      lowRepairMechanic,
      robot("failure", "Failure Robot", 20, 40),
      robot("rolled-failure", "Rolled Failure Robot", 20, 40),
      robot("success", "Success Robot", 20, 40),
      robot("knocked-out", "Knocked-out Robot", 39, 40, [], true),
      robot("tight-nuts", "Tight Nuts Robot", 20, 40, ["tight_nuts"]),
      robot("capped", "Capped Robot", 39, 40),
    ],
    customWeapons: [],
    customArmor: [],
    customAmmo: [],
    customBestiaryTemplates: [],
    initiativeEntries: [],
    currentRound: 1,
    combatActive: false,
    activeEntryId: null,
    visualTheme: "western",
    systemSoundsEnabled: true,
    combatSoundsEnabled: true,
    combatSoundsVolume: 0.35,
    musicEnabled: false,
    musicVolume: 0.5,
  },
  [],
);

process.stdout.write(JSON.stringify(bundle));
