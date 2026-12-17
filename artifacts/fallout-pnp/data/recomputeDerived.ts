import type { Character, SPECIALStats } from '../context/types.ts';
import { applyImmediateTraitSpecial } from './effectiveRules.ts';
import { computePerkStatBonuses } from './effects.ts';
import {
  brutishHulkExtraHP, calcBaseAC, calcMaxAP, calcMaxHP, calcNpcMaxHP, calcSequence, computePerkDerivedBonuses,
} from './derived.ts';
import { RACES, getCharacterRaceDefinition } from './races.ts';

const SPECIAL_KEYS: (keyof SPECIALStats)[] = ['strength', 'perception', 'endurance', 'charisma', 'intelligence', 'agility', 'luck'];

/** Permanent advancement INT: immediate traits and Gain-X only, never chems, conditions, or Night Person. */
export function permanentIntelligence(char: Pick<Character, 'special' | 'traits' | 'perks'>): number {
  const special = applyImmediateTraitSpecial(char.special, char.traits);
  return special.intelligence + (computePerkStatBonuses(char as Character).intelligence ?? 0);
}

/** Recompute stored derived stats from SPECIAL, race, level, and perks. Shared by the editor and the GM host. */
export function recomputeCharacterDerived(updatedChar: Character): Character {
  const raceRef = getCharacterRaceDefinition(updatedChar) ?? RACES[0];
  const perkStat = computePerkStatBonuses(updatedChar);
  const perkSpecial = { ...updatedChar.special };
  for (const k of SPECIAL_KEYS) perkSpecial[k] += perkStat[k] ?? 0;
  const hpSpecial = applyImmediateTraitSpecial(perkSpecial, updatedChar.traits);
  const pdb = computePerkDerivedBonuses(updatedChar.perks, updatedChar.level);

  if (updatedChar.manualDerivedStats) {
    const baseMaxHp = updatedChar.manualDerivedStats.baseMaxHp ?? updatedChar.maxHp;
    const maxHp = calcNpcMaxHP(baseMaxHp, hpSpecial, updatedChar.level, raceRef.bonusHPPerLevel ?? 0) + pdb.maxHP
      + (pdb.doubleHPPerLevel
        ? brutishHulkExtraHP(hpSpecial, pdb.doubleHPLevels, raceRef.bonusHPPerLevel ?? 0)
        : 0);
    return {
      ...updatedChar,
      manualDerivedStats: { ...updatedChar.manualDerivedStats, baseMaxHp },
      maxHp,
      currentHp: Math.min(updatedChar.currentHp, maxHp),
      armorClass: updatedChar.usesDerivedArmorClass
        ? calcBaseAC(perkSpecial) + raceRef.naturalACBonus + (updatedChar.naturalProtection?.armorClass ?? 0)
        : updatedChar.manualDerivedStats.armorClass,
      maxAP: updatedChar.manualDerivedStats.maxAP,
      sequence: updatedChar.manualDerivedStats.sequence,
      currentAP: Math.min(updatedChar.currentAP, updatedChar.manualDerivedStats.maxAP),
    };
  }
  const maxHp = calcMaxHP(hpSpecial, updatedChar.level, raceRef.bonusHPPerLevel ?? 0)
    + pdb.maxHP
    + (pdb.doubleHPPerLevel ? brutishHulkExtraHP(hpSpecial, pdb.doubleHPLevels, raceRef.bonusHPPerLevel ?? 0) : 0);
  const maxAP = calcMaxAP(perkSpecial);
  const armorClass = calcBaseAC(perkSpecial) + raceRef.naturalACBonus + (updatedChar.naturalProtection?.armorClass ?? 0);
  const sequence = calcSequence(perkSpecial) + pdb.sequence;
  const radRes = Math.max(updatedChar.radiationResistance, raceRef.naturalDR);
  const gasRes = Math.max(updatedChar.gasResistance, raceRef.naturalGasDR);
  const elecRes = Math.min(100, Math.max(updatedChar.electricityResistance, raceRef.naturalElecDR));
  return {
    ...updatedChar,
    maxHp, currentHp: Math.min(updatedChar.currentHp, maxHp),
    maxAP, currentAP: updatedChar.currentAP,
    armorClass, sequence, radiationResistance: radRes, gasResistance: gasRes, electricityResistance: elecRes,
  };
}
