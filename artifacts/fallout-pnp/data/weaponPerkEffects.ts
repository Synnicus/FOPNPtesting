import type { Character, Weapon } from '../context/types.ts';
import { weaponMatchesTags } from './customRules.ts';
import type { Perk } from './perks.ts';
import { POISON_TYPES, type PoisonSpec } from './mods.ts';

export type WeaponPerkLookup = (id: string) => Pick<Perk, 'weaponTags' | 'combatEffect'> | undefined;

export interface WeaponPerkEffects {
  /** Printed tripod range when Bracing applies. */
  tripodRange?: number;
  /** Effective Strength added only to the Strength limit for thrown range. */
  throwingRangeStrengthBonus: number;
  /** Applied to the damage from an explosive mine/trap set by this character. */
  setExplosiveDamageMultiplier: number;
  /** Demolition Expert's timing benefit for explosives set by this character. */
  detonationTimingGuaranteed: boolean;
  /** Poison carried by attacks matching the perk's weapon tags. */
  poisonExposures: PoisonSpec[];
  /** Short explanations for the current attack calculation. */
  combatNotes: string[];
  /** Notes that describe effects on the resulting area attack. */
  areaAttackNotes: string[];
}

/**
 * Placed devices carry no perks of their own. Resolve their setter from the
 * campaign record so a later trigger uses the setter's weapon-perk effects.
 */
export function getWeaponPerkOwner(
  attacker: Character | null | undefined,
  characters: readonly Character[],
): Character | null {
  if (!attacker) return null;
  if (!attacker.combatDevice) return attacker;
  if (attacker.combatDevice.ownerCharacterId.startsWith('gm-placement:')) return null;
  return characters.find(character => character.id === attacker.combatDevice?.ownerCharacterId) ?? null;
}

/**
 * Resolve the built-in weapon perks whose effects depend on a weapon profile.
 * Perk tags remain the source of weapon matching; the additional checks below
 * enforce each manual trigger (standing, thrown range, or a set explosive).
 */
export function computeWeaponPerkEffects(
  character: Pick<Character, 'perks' | 'position'> | null | undefined,
  weapon: Weapon | null | undefined,
  getPerk: WeaponPerkLookup,
): WeaponPerkEffects {
  const result: WeaponPerkEffects = {
    throwingRangeStrengthBonus: 0,
    setExplosiveDamageMultiplier: 1,
    detonationTimingGuaranteed: false,
    poisonExposures: [],
    combatNotes: [],
    areaAttackNotes: [],
  };
  if (!character || !weapon) return result;

  const hasExplosiveCustomAreaEffect = weapon.customAreaEffects?.some(effect =>
    ['explosion', 'fragmentation', 'concussion'].includes(effect.kind)
      || effect.damageType === 'explosion',
  ) ?? false;
  const isSetExplosive = weapon.category === 'minesTraps'
    && (weaponMatchesTags(weapon, ['explosive'])
      || weapon.damageType === 'explosion'
      || hasExplosiveCustomAreaEffect);
  const isStanding = (character.position ?? 'standing') === 'standing';

  for (const owned of character.perks ?? []) {
    if (owned.rank <= 0) continue;
    const perk = getPerk(owned.perkId);
    const effect = perk?.combatEffect;
    const isSetExplosivePerk = isSetExplosive && !!effect?.setExplosiveDamageMultiplier;
    if (!perk || !effect || (perk.weaponTags?.length
      && !weaponMatchesTags(weapon, perk.weaponTags)
      && !isSetExplosivePerk)) continue;

    if (effect.bracingTripodRange && isStanding && weapon.tripodRange !== undefined) {
      result.tripodRange = weapon.tripodRange;
      result.combatNotes.push(`Bracing: tripod range ${weapon.tripodRange} while standing`);
    }
    if (effect.throwingRangeStrengthBonus && weaponMatchesTags(weapon, ['throwing'])) {
      const bonus = effect.throwingRangeStrengthBonus * owned.rank;
      result.throwingRangeStrengthBonus += bonus;
      result.combatNotes.push(`Heave Ho!: +${bonus} effective STR for thrown range`);
    }
    if (isSetExplosive && effect.setExplosiveDamageMultiplier) {
      result.setExplosiveDamageMultiplier *= effect.setExplosiveDamageMultiplier ** owned.rank;
      result.detonationTimingGuaranteed ||= effect.explosiveDetonationTimingGuaranteed === true;
      result.areaAttackNotes.push(
        `Demolition Expert: set-explosive damage ×${result.setExplosiveDamageMultiplier}; detonation timing guaranteed.`,
      );
    }
    if (effect.poisonType && weaponMatchesTags(weapon, ['unarmed'])) {
      const type = effect.poisonType;
      if (!result.poisonExposures.some(poison => poison.type === type)) {
        result.poisonExposures.push({ type, effectText: POISON_TYPES[type] });
        result.combatNotes.push(`Talon of Fear: Type ${type} poison on unarmed attacks`);
      }
    }
  }

  return result;
}
