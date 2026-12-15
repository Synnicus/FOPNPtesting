import type { Character, RaceType } from '../context/types.ts';
import { calcBaseAC, calcBaseSkills, calcMaxAP, calcMaxHP, calcSequence } from './derived.ts';
import { getRaceById, getRaceTagsForSelection } from './races.ts';

export interface VehiclePilotDraft {
  id: string;
  name: string;
  race: Exclude<RaceType, 'customRace'>;
  drivingSkill: number;
}

/** Vehicle-mounted attacks spend the assigned gunner's AP, never the vehicle's or pilot's. */
export function vehicleCombatActionPointOwner(
  attacker: Character | null | undefined,
  assignedGunner: Character | null | undefined,
): Character | null {
  if (attacker?.vehicle) return assignedGunner ?? null;
  return attacker ?? null;
}

export function createVehiclePilotCharacter(draft: VehiclePilotDraft): Character {
  const name = draft.name.trim();
  if (!name) throw new Error('Enter a pilot name.');
  if (!Number.isInteger(draft.drivingSkill) || draft.drivingSkill < 1 || draft.drivingSkill > 200) {
    throw new Error('Driving skill must be a whole number from 1 to 200.');
  }

  const race = getRaceById(draft.race);
  if (!race?.playable || race.id === 'customRace') {
    throw new Error('Choose a supported playable race.');
  }

  const special = { ...race.specialDefault };
  const maxHp = calcMaxHP(special, 1, race.bonusHPPerLevel ?? 0);
  const maxAP = calcMaxAP(special);
  const naturalWeaponIds = [...race.naturalWeaponIds];
  const inventoryWeaponCounts = Object.fromEntries(naturalWeaponIds.map(id => [id, 1]));

  return {
    id: draft.id,
    name,
    type: 'npc',
    race: draft.race,
    raceTags: getRaceTagsForSelection(draft.race, 'human', []),
    combatSoundProfileId: draft.race === 'human'
      ? 'humanMale'
      : draft.race === 'ghoul'
        ? 'ghoulMale'
        : undefined,
    raceNaturalWeaponIds: naturalWeaponIds.length ? naturalWeaponIds : undefined,
    level: 1,
    xp: 0,
    karma: 0,
    karmaLog: [],
    factionReputations: [],
    special,
    maxHp,
    currentHp: maxHp,
    armorClass: calcBaseAC(special) + (race.naturalACBonus ?? 0),
    tempAC: 0,
    maxAP,
    currentAP: maxAP,
    position: 'standing',
    sequence: calcSequence(special),
    skills: { ...calcBaseSkills(special), pilot: draft.drivingSkill },
    taggedSkills: [],
    unspentSkillPoints: 0,
    perks: [],
    radiationResistance: race.naturalDR,
    gasResistance: race.naturalGasDR,
    electricityResistance: race.naturalElecDR,
    equippedWeaponId: naturalWeaponIds[0],
    rightHandWeaponId: naturalWeaponIds[0],
    leftHandWeaponId: naturalWeaponIds[1],
    inventoryWeaponIds: naturalWeaponIds.length ? naturalWeaponIds : undefined,
    inventoryWeaponCounts: naturalWeaponIds.length ? inventoryWeaponCounts : undefined,
    weaponAmmoStates: [],
    injuries: [],
    isKnockedOut: false,
    knockOutRoundsLeft: 0,
    conditions: [],
    accumulatedRadiation: 0,
    naturalProtection: race.naturalProtection ? { ...race.naturalProtection } : undefined,
    inStorage: false,
  };
}
