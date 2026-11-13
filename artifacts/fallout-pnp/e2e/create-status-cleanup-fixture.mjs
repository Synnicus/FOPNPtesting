import { DEFAULT_SKILLS } from "../context/types.ts";
import { createCampaignBundle } from "../data/portableExports.ts";

const [runId, campaignName, kind] = process.argv.slice(2);
if (!runId || !campaignName || !["alternate", "target"].includes(kind)) {
  throw new Error(
    "Pass a run ID, campaign name, and either alternate or target.",
  );
}

const target = kind === "target";
const characterId = `native-status-cleanup-${kind}-${runId}`;
const characterName = target
  ? `${campaignName} Survivor`
  : `${campaignName} Character`;
const character = {
  id: characterId,
  name: characterName,
  type: "pc",
  race: "human",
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
  currentHp: target ? 17 : 30,
  accumulatedRadiation: target ? 42 : 0,
  armorClass: 5,
  tempAC: 0,
  maxAP: 7,
  currentAP: 7,
  position: "standing",
  sequence: 10,
  skills: { ...DEFAULT_SKILLS },
  taggedSkills: [],
  unspentSkillPoints: 0,
  perks: [],
  radiationResistance: 0,
  gasResistance: 0,
  electricityResistance: 0,
  weaponAmmoStates: [],
  injuries: target
    ? [
        {
          id: `native-status-cleanup-injury-${runId}`,
          location: "leftArm",
          severity: "crippled",
          description: "Campaign cleanup regression injury",
          toHitPenalty: 20,
          skillPenalty: {},
          movementPenalty: 0,
          isActive: true,
          source: "Raider with Hunting Rifle",
        },
        {
          id: `native-status-cleanup-cleared-injury-${runId}`,
          location: "rightArm",
          severity: "crippled",
          description: "Campaign cleanup cleared-cause injury",
          toHitPenalty: 20,
          skillPenalty: {},
          movementPenalty: 0,
          isActive: true,
          source: "Feral Ghoul with Claws",
        },
      ]
    : [],
  effects: target
    ? [
        {
          id: `native-status-cleanup-effect-${runId}`,
          kind: "other",
          name: "Campaign cleanup temporary effect",
          isActive: true,
        },
      ]
    : [],
  isKnockedOut: target,
  knockOutRoundsLeft: target ? 2 : 0,
  conditions: target ? ["minorWithdrawal"] : [],
};

const storedCharacter = target
  ? {
      ...character,
      id: `native-status-cleanup-stored-${runId}`,
      name: `${campaignName} Stored`,
      inStorage: true,
      injuries: [
        {
          ...character.injuries[0],
          id: `native-status-cleanup-stored-injury-${runId}`,
          location: "rightArm",
          description: "Stored campaign regression injury",
        },
      ],
      effects: [
        {
          ...character.effects[0],
          id: `native-status-cleanup-stored-effect-${runId}`,
          name: "Stored campaign temporary effect",
        },
      ],
    }
  : null;

const bundle = createCampaignBundle(
  {
    campaignName,
    characters: [character, ...(storedCharacter ? [storedCharacter] : [])],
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
