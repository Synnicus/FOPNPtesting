import type { PoisonSpec } from './mods.ts';
import type { AreaRangeUnit, Character, CustomAreaEffect, DamageType, Weapon } from '../context/types.ts';
import { validateCustomAreaEffects } from './customAreaEffects.ts';

export type AmmoComponentType = DamageType | 'concussion' | 'radiation';

export interface AmmoDamageComponent {
  id: string;
  label: string;
  type: AmmoComponentType;
  dmgDieCount: number;
  dmgDie: number;
  dmgBonus: number;
}

// ─── Ammunition — Fallout PnP 2.0 manual "Ammunition for Guns" chapter ────────
// Every entry is transcribed from the manual's ammo table (values, AC/DR
// target modifiers, Ignores DT flag, Volume, and the ammo's own Dmg dice).
// Guns list their damage in the manual as "(gun dice + Ammo)", so the base
// dice below are the AMMO's contribution; combine with the weapon's own bonus
// for a full damage breakdown.

export interface AmmoType {
  id: string;
  name: string;
  /** Caps value per the manual's "Value:" line. */
  value: number;
  /** Modifier applied to the TARGET's Armor Class (manual "AC:"). */
  acMod: number;
  /** Modifier applied to the TARGET's Damage Resistance % (manual "DR:"). */
  drMod: number;
  /** Whether the round bypasses the target's Damage Threshold (manual "Ignores DT"). */
  ignoresDT?: boolean;
  /** The ammo's own damage dice count (manual "Dmg: XdY"). 0 = special/none. */
  dmgDieCount: number;
  /** The ammo's own damage die size (manual "Dmg: XdY"). 0 = special/none. */
  dmgDie: number;
  /** Flat bonus added to the ammo's own dice (manual "Dmg: XdY+Z"). */
  dmgBonus: number;
  /** Manual "Vol:" (rounds per unit of inventory volume). */
  volume: number;
  notes?: string;
  /** Poison delivered on a successful hit after a poison-resistance roll. */
  poison?: PoisonSpec;
  /** Custom rounds resolve each component independently; built-ins retain legacy fields. */
  components?: AmmoDamageComponent[];
  /** Optional multi-zone payload for explosive/custom area ammunition. */
  areaEffects?: CustomAreaEffect[];
  areaRangeUnit?: AreaRangeUnit;
  /** Explicitly enables the configured blast zones for custom ammunition. */
  hasBlastRadius?: boolean;
  /** EMP payload damages electronic vehicle systems, not structure, tires, or treads. */
  emp?: boolean;
  isCustom?: boolean;
}

export interface AmmoWeightProfile {
  mode: 'round' | 'box';
  weightPerRound?: number;
  weightPerBox?: number;
  roundsPerBox?: number;
}

export interface AmmoBoxWeightFields {
  weightPerBox?: number;
  roundsPerBox: number;
  weightPerRound?: number;
}

/** Rounded estimated package weights in pounds; the manual lists Vol, not weight. */
export const DEFAULT_AMMO_BOX_WEIGHTS_LB: Readonly<Record<string, number>> = {
  bb: 0.25,
  arrow: 0.5,
  dart: 0.25,
  bolt: 0.5,
  speargun_bolt: 1.5,
  '22': 0.25,
  '223_fmj': 0.5,
  '223_ap': 0.5,
  '2mm_ec': 0.5,
  '47mm_caseless': 0.5,
  '5mm': 1,
  '308': 2.5,
  '556mm': 1.5,
  '357_magnum': 1.5,
  '762mm': 2.5,
  '38': 0.5,
  '44_magnum_jhp': 1,
  '765mm': 1.5,
  '44_magnum_ap': 1,
  '9mm_jhp': 0.5,
  '45': 1.5,
  '9mm_ap': 0.5,
  '50': 18,
  '9mm_ball': 0.5,
  '50_uc': 20,
  '10mm_jhp': 0.75,
  '50_bmg': 25,
  '10mm_ap': 0.75,
  '14mm_jhp': 1.5,
  '14mm_ap': 1.5,
  '12ga_buckshot': 1.5,
  '12ga_slugs': 1.5,
  '12ga_emp': 1.5,
  '12ga_rubber': 1.5,
  hn_needler: 0.5,
  hn_needler_ap: 0.5,
  hn_needler_poison: 0.5,
  hn_needler_biotoxin: 0.5,
  rocket_explosive: 30,
  rocket_ap: 30,
  rocket_emp: 30,
  tow_ii_rocket: 250,
  '40mm_frag': 2.5,
  '40mm_plasma': 2.5,
  '40mm_pulse': 2.5,
  '51mm_explosive_mortar': 20,
  '51mm_gas_mortar': 20,
  '60mm_explosive_mortar': 30,
  '60mm_plasma_mortar': 30,
  '60mm_pulse_mortar': 30,
  flamer_fire_pack: 50,
  flamer_plasma_pack: 50,
  flamer_poison_gas_pack: 25,
  small_energy_cell: 1,
  micro_fusion_cell: 2,
};

/** Estimate a rounded package weight for custom ammunition without an explicit profile. */
export function estimateAmmoBoxWeight(ammo: AmmoType): number {
  const known = DEFAULT_AMMO_BOX_WEIGHTS_LB[ammo.id];
  if (known !== undefined) return known;
  const volume = Number.isInteger(ammo.volume) && ammo.volume > 0 ? ammo.volume : 0;
  if (volume === 0) return 0;
  const name = ammo.name.toLowerCase();
  const perRound = /tow|rocket|missile/.test(name) ? 3
    : /mortar|shell/.test(name) ? 3
      : /grenade|40mm/.test(name) ? 0.5
        : /flamer|fuel|gas pack/.test(name) ? 2
          : /arrow|bolt|spear/.test(name) ? 0.1
            : /cell|energy/.test(name) ? 0.1
              : /50 bmg|\.50|50mm/.test(name) ? 0.2
                : /shotgun|12 gauge/.test(name) ? 0.075
                  : /needler|dart/.test(name) ? 0.05
                    : 0.05;
  const raw = perRound * volume;
  return Math.ceil(raw * 4) / 4;
}

/** Resolve an ammo package editor from a campaign profile and the manual's Vol default. */
export function getAmmoBoxWeightFields(ammo: AmmoType, profile?: AmmoWeightProfile): AmmoBoxWeightFields {
  const roundsPerBox = profile?.roundsPerBox
    ?? (Number.isInteger(ammo.volume) && ammo.volume > 0 ? ammo.volume : 1);
  const weightPerBox = profile?.mode === 'round'
    ? profile.weightPerRound === undefined ? estimateAmmoBoxWeight(ammo) : profile.weightPerRound * roundsPerBox
    : profile?.weightPerBox ?? estimateAmmoBoxWeight(ammo);
  return {
    ...(weightPerBox !== undefined ? { weightPerBox } : {}),
    roundsPerBox,
    ...(weightPerBox !== undefined && roundsPerBox > 0 ? { weightPerRound: weightPerBox / roundsPerBox } : {}),
  };
}

export function sanitizeAmmoWeightProfiles(value: unknown): Record<string, AmmoWeightProfile> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const profiles: Record<string, AmmoWeightProfile> = {};
  for (const [ammoId, raw] of Object.entries(value)) {
    if (!ammoId || !raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const profile = raw as Partial<AmmoWeightProfile>;
    if (profile.mode !== 'round' && profile.mode !== 'box') continue;
    if (profile.weightPerRound !== undefined
      && (typeof profile.weightPerRound !== 'number' || !Number.isFinite(profile.weightPerRound) || profile.weightPerRound < 0)) continue;
    if (profile.weightPerBox !== undefined
      && (typeof profile.weightPerBox !== 'number' || !Number.isFinite(profile.weightPerBox) || profile.weightPerBox < 0)) continue;
    if (profile.roundsPerBox !== undefined
      && (typeof profile.roundsPerBox !== 'number' || !Number.isInteger(profile.roundsPerBox) || profile.roundsPerBox < 1 || profile.roundsPerBox > 1_000_000)) continue;
    profiles[ammoId] = {
      mode: profile.mode,
      ...(profile.weightPerRound !== undefined ? { weightPerRound: profile.weightPerRound } : {}),
      ...(profile.weightPerBox !== undefined ? { weightPerBox: profile.weightPerBox } : {}),
      ...(profile.roundsPerBox !== undefined ? { roundsPerBox: profile.roundsPerBox } : {}),
    };
  }
  return profiles;
}

export interface WeaponAmmoDamageProfile {
  weaponDiceCount: number;
  weaponDie: number;
  weaponBonus: number;
  ammoDiceCount: number;
  ammoDie: number;
  ammoBonus: number;
}

/** Return how many loaded rounds an attack mode consumes. */
export function getAttackAmmoCost(
  isBurst: boolean,
  isDoubleShot: boolean,
  burstShots: number,
): number {
  return isBurst ? burstShots : isDoubleShot ? 2 : 1;
}

/** Return the remaining loaded rounds, or null when the magazine is short. */
export function spendLoadedAmmo(currentRounds: number, roundsToSpend: number): number | null {
  if (!Number.isInteger(currentRounds) || currentRounds < 0
    || !Number.isInteger(roundsToSpend) || roundsToSpend < 0
    || currentRounds < roundsToSpend) return null;
  return currentRounds - roundsToSpend;
}

/** Scale custom ammunition damage per shell without mutating the saved profile. */
export function scaleAmmoDamageComponents(
  components: readonly AmmoDamageComponent[],
  shellMultiplier = 1,
): AmmoDamageComponent[] {
  return components.map(component => ({
    ...component,
    dmgDieCount: component.dmgDieCount * shellMultiplier,
    dmgBonus: component.dmgBonus * shellMultiplier,
  }));
}

/** Resolve the damage contributions used by direct combat rolls.
 * Component-based custom ammo replaces the weapon and ammo dice; weapon flat
 * bonuses remain part of the attack and component bonuses are resolved apart. */
export function getWeaponAmmoDamageProfile(
  weapon: Pick<Weapon, 'damageDieCount' | 'damageDie' | 'damageBonus'>,
  ammo?: Pick<AmmoType, 'dmgDieCount' | 'dmgDie' | 'dmgBonus' | 'components'> | null,
  shotCountMultiplier = 1,
): WeaponAmmoDamageProfile {
  const hasComponents = !!ammo?.components?.length;
  const hasLegacyAmmoDamage = !!ammo && !hasComponents;
  const ammoDiceCount = hasLegacyAmmoDamage && ammo.dmgDieCount > 0 && ammo.dmgDie > 0
    ? ammo.dmgDieCount * shotCountMultiplier
    : 0;

  return {
    weaponDiceCount: hasComponents ? 0 : weapon.damageDieCount * shotCountMultiplier,
    weaponDie: weapon.damageDie,
    // Double-shot weapons make two damage rolls (manual pp. 30–32), so each
    // barrel includes the weapon's printed flat damage bonus.
    weaponBonus: weapon.damageBonus * shotCountMultiplier,
    ammoDiceCount,
    ammoDie: ammoDiceCount > 0 ? ammo!.dmgDie : 0,
    // A double-shot is two damage rolls (manual pp. 30–31), so each legacy
    // ammunition damage roll includes its own printed flat bonus.
    ammoBonus: hasLegacyAmmoDamage ? ammo!.dmgBonus * shotCountMultiplier : 0,
  };
}

export interface WeaponAmmoDamageRoll {
  profile: WeaponAmmoDamageProfile;
  weaponRolls: number[];
  ammoRolls: number[];
  /** Dice result only; attack modifiers are applied by the combat caller. */
  diceDamage: number;
  /** Weapon and selected-ammunition damage, before protection and attack modifiers. */
  totalDamage: number;
}

/** Roll exactly the weapon and selected legacy-ammo dice in the shared damage profile. */
export function rollWeaponAmmoDamage(
  weapon: Pick<Weapon, 'damageDieCount' | 'damageDie' | 'damageBonus'>,
  ammo: Pick<AmmoType, 'dmgDieCount' | 'dmgDie' | 'dmgBonus' | 'components'> | null | undefined,
  rollDie: (sides: number) => number,
  options: { shotCountMultiplier?: number; rollDice?: boolean } = {},
): WeaponAmmoDamageRoll {
  const profile = getWeaponAmmoDamageProfile(weapon, ammo, options.shotCountMultiplier ?? 1);
  const shouldRoll = options.rollDice !== false;
  const weaponRolls = shouldRoll
    ? Array.from({ length: profile.weaponDiceCount }, () => rollDie(profile.weaponDie))
    : [];
  const ammoRolls = shouldRoll
    ? Array.from({ length: profile.ammoDiceCount }, () => rollDie(profile.ammoDie))
    : [];
  const diceDamage = weaponRolls.reduce((total, roll) => total + roll, 0)
    + ammoRolls.reduce((total, roll) => total + roll, 0);

  return {
    profile,
    weaponRolls,
    ammoRolls,
    diceDamage,
    totalDamage: diceDamage + profile.weaponBonus + profile.ammoBonus,
  };
}

export interface AmmoReferenceEffects {
  damage: string;
  acModifier: number;
  drModifier: number;
  ignoresDT: boolean;
  notes?: string;
  poisonType?: PoisonSpec['type'];
  poisonEffect?: string;
}

export interface AmmoAccuracyModifier {
  category: 'AP Ammo' | 'Ammo';
  chanceToHitAdjustment: number;
  targetACModifier: number;
  adjustmentText: string;
}

export function getCustomAmmoReferenceUsage(
  ammoId: string,
  weapons: readonly Pick<Weapon, 'compatibleAmmo'>[],
  characters: readonly Pick<Character, 'weaponAmmoStates' | 'inventoryItems'>[],
): {
  weaponCount: number;
  savedSelectionCount: number;
  loadedRounds: number;
  reserveRounds: number;
  reserveCharacterCount: number;
} {
  const reserveCounts = characters.map(character =>
    (character.inventoryItems ?? [])
      .filter(item => item.category === 'ammo' && item.itemId === ammoId)
      .reduce((total, item) => total + item.quantity, 0));
  return {
    weaponCount: weapons.filter(weapon => weapon.compatibleAmmo?.includes(ammoId)).length,
    savedSelectionCount: characters.reduce(
      (count, character) => count + (character.weaponAmmoStates ?? []).filter(state => state.ammoTypeId === ammoId).length,
      0,
    ),
    loadedRounds: characters.reduce(
      (total, character) => total + (character.weaponAmmoStates ?? [])
        .filter(state => state.ammoTypeId === ammoId)
        .reduce((rounds, state) => rounds + Math.max(0, state.currentAmmo), 0),
      0,
    ),
    reserveRounds: reserveCounts.reduce((total, quantity) => total + quantity, 0),
    reserveCharacterCount: reserveCounts.filter(quantity => quantity > 0).length,
  };
}

/** Discard rounds whose custom ammo definition is being removed. */
export function discardLoadedAmmoForDeletedType<T extends { ammoTypeId?: string; currentAmmo: number }>(
  states: readonly T[],
  ammoId: string,
): T[] {
  return states.map(state => state.ammoTypeId === ammoId && state.currentAmmo > 0
    ? { ...state, currentAmmo: 0 }
    : state);
}

/** Convert the manual's target-AC modifier into its separately explained CtH effect. */
export function describeAmmoAccuracyModifier(
  ammo: Pick<AmmoType, 'name' | 'acMod' | 'ignoresDT'> | null | undefined,
): AmmoAccuracyModifier | null {
  if (!ammo || ammo.acMod === 0) return null;
  const chanceToHitAdjustment = -ammo.acMod;
  return {
    category: ammo.ignoresDT || /\bAP\b/i.test(ammo.name) ? 'AP Ammo' : 'Ammo',
    chanceToHitAdjustment,
    targetACModifier: ammo.acMod,
    adjustmentText: `${chanceToHitAdjustment > 0 ? '+' : ''}${chanceToHitAdjustment}% chance to hit · target AC ${ammo.acMod > 0 ? '+' : ''}${ammo.acMod}`,
  };
}

export const AMMO_TYPES: AmmoType[] = [
  // ─── Basic / primitive ────────────────────────────────────────────
  { id: 'bb', name: 'BBs', value: 100, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 4, dmgBonus: 0, volume: 100 },
  { id: 'arrow', name: 'Arrow', value: 5, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 4, dmgBonus: 0, volume: 5 },
  { id: 'dart', name: 'Dart', value: 5, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 3, dmgBonus: 0, volume: 5 },
  { id: 'bolt', name: 'Bolt', value: 5, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, volume: 5 },
  { id: 'speargun_bolt', name: 'Speargun Bolt', value: 5, acMod: -10, drMod: 0, dmgDieCount: 3, dmgDie: 4, dmgBonus: 0, volume: 1 },

  // ─── Pistol / rifle calibers ──────────────────────────────────────
  { id: '22', name: '.22', value: 150, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, volume: 50 },
  { id: '223_fmj', name: '.223 FMJ', value: 400, acMod: 0, drMod: -10, dmgDieCount: 1, dmgDie: 10, dmgBonus: 0, volume: 20 },
  { id: '223_ap', name: '.223 AP', value: 400, acMod: -15, drMod: 0, ignoresDT: true, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, volume: 20 },
  { id: '2mm_ec', name: '2mm EC', value: 2000, acMod: -20, drMod: -20, dmgDieCount: 1, dmgDie: 10, dmgBonus: 0, volume: 20 },
  { id: '47mm_caseless', name: '4.7mm Caseless', value: 1000, acMod: -10, drMod: -10, dmgDieCount: 1, dmgDie: 10, dmgBonus: 0, volume: 20 },
  { id: '5mm', name: '5mm', value: 500, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 8, dmgBonus: 0, volume: 50 },
  { id: '308', name: '.308', value: 400, acMod: -15, drMod: -20, dmgDieCount: 1, dmgDie: 10, dmgBonus: 0, volume: 50 },
  { id: '556mm', name: '5.56mm', value: 600, acMod: 0, drMod: -20, dmgDieCount: 1, dmgDie: 8, dmgBonus: 0, volume: 50 },
  { id: '357_magnum', name: '.357 Magnum', value: 150, acMod: -10, drMod: -10, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, volume: 50 },
  { id: '762mm', name: '7.62mm', value: 300, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 10, dmgBonus: 0, volume: 50 },
  { id: '38', name: '.38 Caliber', value: 100, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, volume: 10 },
  { id: '44_magnum_jhp', name: '.44 Magnum JHP', value: 200, acMod: 0, drMod: -10, dmgDieCount: 1, dmgDie: 8, dmgBonus: 0, volume: 20 },
  { id: '765mm', name: '7.65mm', value: 300, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 8, dmgBonus: 0, volume: 50 },
  { id: '44_magnum_ap', name: '.44 Magnum AP', value: 250, acMod: -10, drMod: 0, ignoresDT: true, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, volume: 20 },
  { id: '9mm_jhp', name: '9mm JHP', value: 200, acMod: 0, drMod: -10, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, volume: 20 },
  { id: '45', name: '.45 Caliber', value: 150, acMod: 0, drMod: -5, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, volume: 50 },
  { id: '9mm_ap', name: '9mm AP', value: 250, acMod: -10, drMod: 0, ignoresDT: true, dmgDieCount: 1, dmgDie: 4, dmgBonus: 0, volume: 20 },
  { id: '50', name: '.50', value: 800, acMod: -10, drMod: -10, dmgDieCount: 1, dmgDie: 8, dmgBonus: 0, volume: 100 },
  { id: '9mm_ball', name: '9mm Ball', value: 300, acMod: 0, drMod: -10, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, volume: 20 },
  { id: '50_uc', name: '.50 UC (Uranium Coated)', value: 1600, acMod: -30, drMod: -50, dmgDieCount: 1, dmgDie: 8, dmgBonus: 0, volume: 100 },
  { id: '10mm_jhp', name: '10mm JHP', value: 300, acMod: 0, drMod: -10, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, volume: 20 },
  { id: '50_bmg', name: '.50 BMG', value: 1000, acMod: -10, drMod: -20, dmgDieCount: 1, dmgDie: 6, dmgBonus: 0, volume: 100 },
  { id: '10mm_ap', name: '10mm AP', value: 350, acMod: -10, drMod: 0, ignoresDT: true, dmgDieCount: 1, dmgDie: 4, dmgBonus: 0, volume: 20 },
  { id: '14mm_jhp', name: '14mm JHP', value: 1000, acMod: 0, drMod: -20, dmgDieCount: 1, dmgDie: 10, dmgBonus: 0, volume: 20 },
  { id: '14mm_ap', name: '14mm AP', value: 1200, acMod: -20, drMod: 0, ignoresDT: true, dmgDieCount: 1, dmgDie: 8, dmgBonus: 0, volume: 20 },

  // ─── Shotgun shells (12 gauge) ────────────────────────────────────
  { id: '12ga_buckshot', name: '12 Gauge Shotgun Shells (Buckshot)', value: 150, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 10, dmgBonus: 0, volume: 20 },
  { id: '12ga_slugs', name: '12 Gauge Shotgun Shells (Slugs)', value: 150, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 8, dmgBonus: 0, volume: 20 },
  { id: '12ga_emp', name: '12 Gauge Shotgun Shells (EMP)', value: 500, acMod: 0, drMod: 0, dmgDieCount: 2, dmgDie: 20, dmgBonus: 0, volume: 20, notes: 'Non-biological targets only.', emp: true },
  { id: '12ga_rubber', name: '12 Gauge Shotgun Shells (Rubber)', value: 100, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 4, dmgBonus: 0, volume: 20 },

  // ─── HN Needler ───────────────────────────────────────────────────
  { id: 'hn_needler', name: 'HN Needler (Normal)', value: 1500, acMod: 0, drMod: 0, dmgDieCount: 3, dmgDie: 10, dmgBonus: 0, volume: 10 },
  { id: 'hn_needler_ap', name: 'HN Needler AP (Normal)', value: 2000, acMod: 0, drMod: 0, ignoresDT: true, dmgDieCount: 2, dmgDie: 8, dmgBonus: 0, volume: 10 },
  { id: 'hn_needler_poison', name: 'HN Needler Poison', value: 2300, acMod: 0, drMod: 0, dmgDieCount: 0, dmgDie: 0, dmgBonus: 0, volume: 10, notes: 'Poison Type G.', poison: { type: 'G', effectText: 'Type G — the worst poison. Death 5 minutes after exposure unless Antidote is administered.' } },
  { id: 'hn_needler_biotoxin', name: 'HN Needler Biotoxin', value: 4000, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 10, dmgBonus: 0, volume: 10, notes: '1d10 per round for 10 rounds.' },

  // ─── Rockets ──────────────────────────────────────────────────────
  { id: 'rocket_explosive', name: 'Rocket (Explosive)', value: 2000, acMod: 0, drMod: 0, dmgDieCount: 6, dmgDie: 8, dmgBonus: 0, volume: 10 },
  { id: 'rocket_ap', name: 'Rocket (AP)', value: 2500, acMod: -10, drMod: 0, ignoresDT: true, dmgDieCount: 6, dmgDie: 6, dmgBonus: 0, volume: 10 },
  { id: 'rocket_emp', name: 'Rocket (EMP)', value: 3000, acMod: 0, drMod: 0, dmgDieCount: 3, dmgDie: 20, dmgBonus: 0, volume: 10, notes: 'Non-biological targets only.', emp: true },
  { id: 'tow_ii_rocket', name: 'TOW-II Rocket', value: 5000, acMod: -20, drMod: -20, ignoresDT: true, dmgDieCount: 0, dmgDie: 0, dmgBonus: 0, volume: 5, notes: 'Damage is listed on the TOW-II Missile Defense System, not the rocket.' },

  // ─── Ordinance: grenades for launchers & mortars ──────────────────
  { id: '40mm_frag', name: '40mm Fragmentation Grenade', value: 1000, acMod: 0, drMod: 0, dmgDieCount: 1, dmgDie: 12, dmgBonus: 22, volume: 5, notes: '1d6 Conc., 1d6 Frag.' },
  { id: '40mm_plasma', name: '40mm Plasma Grenade', value: 2000, acMod: 0, drMod: 0, dmgDieCount: 5, dmgDie: 10, dmgBonus: 40, volume: 5, notes: '1d6 Conc.' },
  { id: '40mm_pulse', name: '40mm Pulse Grenade', value: 2000, acMod: 0, drMod: 0, dmgDieCount: 5, dmgDie: 10, dmgBonus: 100, volume: 5, notes: 'Non-biological targets only.', emp: true },
  { id: '51mm_explosive_mortar', name: '51mm Explosive Mortar Shell', value: 4000, acMod: 0, drMod: 0, dmgDieCount: 10, dmgDie: 10, dmgBonus: 0, volume: 5, notes: '10d10 within 20m; 1d6 concussion within 50m.' },
  { id: '51mm_gas_mortar', name: '51mm Gas Mortar Shell', value: 6000, acMod: 0, drMod: 0, dmgDieCount: 7, dmgDie: 10, dmgBonus: 0, volume: 5, notes: '7d10 + unconsciousness to all within 100m.' },
  { id: '60mm_explosive_mortar', name: '60mm Explosive Mortar Shell', value: 3000, acMod: 0, drMod: 0, dmgDieCount: 10, dmgDie: 10, dmgBonus: 0, volume: 5, notes: '10d10 within 20m; 1d6 concussion within 50m.' },
  { id: '60mm_plasma_mortar', name: '60mm Plasma Mortar Shell', value: 5000, acMod: 0, drMod: 0, dmgDieCount: 10, dmgDie: 20, dmgBonus: 0, volume: 5, notes: '10d20 to everything within 20m.' },
  { id: '60mm_pulse_mortar', name: '60mm Pulse Mortar Shell', value: 7000, acMod: 0, drMod: 0, dmgDieCount: 20, dmgDie: 20, dmgBonus: 0, volume: 5, notes: '20d20 to non-biological things within 20m.', emp: true },

  // ─── Flamer fuel packs ────────────────────────────────────────────
  { id: 'flamer_fire_pack', name: 'Flamer Fire Pack (10 shots)', value: 2000, acMod: 0, drMod: -10, dmgDieCount: 3, dmgDie: 8, dmgBonus: 0, volume: 10, notes: 'Plus fire.' },
  { id: 'flamer_plasma_pack', name: 'Flamer Plasma Pack (10 Shots)', value: 3000, acMod: -10, drMod: -10, dmgDieCount: 5, dmgDie: 10, dmgBonus: 40, volume: 10 },
  { id: 'flamer_poison_gas_pack', name: 'Flamer Poison Gas Pack', value: 5000, acMod: 0, drMod: 0, dmgDieCount: 0, dmgDie: 0, dmgBonus: 0, volume: 5, notes: 'Poison Type F to all non-protected critters in 4 hexes of stream.', poison: { type: 'F', effectText: 'Type F — victim goes into shock ~1 hour after contact, coma 1d10 days; roll EN each day untreated or die.' } },

  // ─── Energy weapon cells ──────────────────────────────────────────
  { id: 'small_energy_cell', name: 'Small Energy Cell', value: 2000, acMod: 0, drMod: 0, dmgDieCount: 0, dmgDie: 0, dmgBonus: 0, volume: 20, notes: 'Recharges the weapon; no inherent damage dice.' },
  { id: 'micro_fusion_cell', name: 'Micro Fusion Cell', value: 2000, acMod: 0, drMod: 0, dmgDieCount: 0, dmgDie: 0, dmgBonus: 0, volume: 20, notes: 'Recharges the weapon; no inherent damage dice.' },
];

export function getAmmoById(id: string, catalog: readonly AmmoType[] = AMMO_TYPES): AmmoType | undefined {
  return catalog.find(a => a.id === id);
}

/** Resolve a persisted selection, falling back to the weapon's first valid
 * compatible ammo type. Saved magazines retain only this ID, so an edit to a
 * custom definition immediately changes the effects of rounds already loaded.
 * This also makes legacy/empty ammo states use the same default round shown in
 * the UI. */
export function resolveEquippedAmmoType(
  weapon: Pick<Weapon, 'compatibleAmmo'> | null | undefined,
  ammoTypeId?: string,
  catalog: readonly AmmoType[] = AMMO_TYPES,
): AmmoType | undefined {
  const compatibleIds = weapon?.compatibleAmmo ?? [];
  if (ammoTypeId && compatibleIds.includes(ammoTypeId)) {
    const selected = getAmmoById(ammoTypeId, catalog);
    if (selected) return selected;
  }
  for (const compatibleId of compatibleIds) {
    const fallback = getAmmoById(compatibleId, catalog);
    if (fallback) return fallback;
  }
  return undefined;
}

export function resolveEquippedAmmoTypeId(
  weapon: Pick<Weapon, 'compatibleAmmo'> | null | undefined,
  ammoTypeId?: string,
  catalog: readonly AmmoType[] = AMMO_TYPES,
): string | undefined {
  return resolveEquippedAmmoType(weapon, ammoTypeId, catalog)?.id;
}

/** Discard a weapon's loaded rounds when its selected ammo is no longer compatible. */
export function reconcileLoadedAmmoForWeaponCompatibility<
  T extends { weaponId: string; ammoTypeId?: string; currentAmmo: number },
>(
  states: readonly T[],
  weapon: Pick<Weapon, 'id' | 'compatibleAmmo'>,
  catalog: readonly AmmoType[] = AMMO_TYPES,
): T[] {
  return states.map(state => {
    if (state.weaponId !== weapon.id) return state;
    const resolvedAmmoTypeId = resolveEquippedAmmoTypeId(weapon, state.ammoTypeId, catalog);
    if (resolvedAmmoTypeId === state.ammoTypeId) return state;
    return {
      ...state,
      currentAmmo: state.currentAmmo > 0 ? 0 : state.currentAmmo,
      ammoTypeId: resolvedAmmoTypeId,
    };
  });
}

export function validateCustomAmmo(ammo: AmmoType, catalog: readonly AmmoType[] = AMMO_TYPES): string[] {
  const errors: string[] = [];
  const id = typeof ammo?.id === 'string' ? ammo.id.trim() : '';
  const name = typeof ammo?.name === 'string' ? ammo.name.trim() : '';
  if (!id) errors.push('Ammunition id is required.');
  if (id && catalog.some(candidate => candidate.id === id)) errors.push('Ammunition id must be unique.');
  if (!name) errors.push('Ammunition name is required.');
  const finiteInteger = (value: unknown, min: number, max: number) =>
    typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= min && value <= max;
  if (!finiteInteger(ammo?.acMod, -1000, 1000)) errors.push('AC modifier must be a whole number between -1000 and 1000.');
  if (!finiteInteger(ammo?.drMod, -1000, 1000)) errors.push('DR modifier must be a whole number between -1000 and 1000.');
  if (!finiteInteger(ammo?.dmgDieCount, 0, 100) || !finiteInteger(ammo?.dmgDie, 0, 1000) || !finiteInteger(ammo?.dmgBonus, -100000, 100000)) {
    errors.push('Legacy damage fields must contain finite whole numbers.');
  }
  if (!finiteInteger(ammo?.value, 0, 100000000) || !finiteInteger(ammo?.volume, 0, 100000000)) {
    errors.push('Value and volume must be non-negative whole numbers.');
  }
  if (ammo?.ignoresDT !== undefined && typeof ammo.ignoresDT !== 'boolean') errors.push('Ignores DT must be a boolean.');
  if (ammo?.emp !== undefined && typeof ammo.emp !== 'boolean') errors.push('EMP must be a boolean.');
  if (ammo?.notes !== undefined && typeof ammo.notes !== 'string') errors.push('Notes must be text.');
  if (ammo?.areaEffects !== undefined) {
    errors.push(...validateCustomAreaEffects(ammo.areaEffects, ammo.areaRangeUnit ?? 'hex'));
  }
  if (ammo?.hasBlastRadius !== undefined && typeof ammo.hasBlastRadius !== 'boolean') {
    errors.push('Blast Radius must be enabled or disabled.');
  }
  if (ammo?.areaRangeUnit !== undefined && ammo.areaRangeUnit !== 'hex' && ammo.areaRangeUnit !== 'm') {
    errors.push('Area range unit must be hexes or meters.');
  }
  if (ammo?.poison !== undefined) {
    const poison = ammo.poison as unknown;
    const validPoison = !!poison
      && typeof poison === 'object'
      && !Array.isArray(poison)
      && typeof (poison as PoisonSpec).type === 'string'
      && /^[A-G]$/.test((poison as PoisonSpec).type)
      && typeof (poison as PoisonSpec).effectText === 'string'
      && (poison as PoisonSpec).effectText.trim().length > 0;
    if (!validPoison) errors.push('Poison must use a type from A through G and include effect text.');
  }
  const components = Array.isArray(ammo?.components) ? ammo.components : [];
  if (components.length < 1 || components.length > 3) errors.push('Custom ammunition requires one to three components.');
  const componentIds = new Set<string>();
  const componentTypes = new Set<AmmoComponentType>(['normal', 'laser', 'fire', 'plasma', 'explosion', 'concussion', 'radiation']);
  for (const component of components) {
    if (!component || typeof component !== 'object') {
      errors.push('Every component must be a valid object.');
      continue;
    }
    const componentId = typeof component.id === 'string' ? component.id.trim() : '';
    if (!componentId || componentIds.has(componentId)) errors.push('Component ids must be present and unique.');
    if (componentId) componentIds.add(componentId);
    if (typeof component.label !== 'string' || !component.label.trim()) errors.push('Every component requires a label.');
    if (!componentTypes.has(component.type)) errors.push('Every component requires a supported damage type.');
    if (!finiteInteger(component.dmgDieCount, 0, 100)) errors.push('Dice count must be between 0 and 100.');
    if (!finiteInteger(component.dmgDie, 0, 1000)) errors.push('Die size must be between 0 and 1000.');
    if (!finiteInteger(component.dmgBonus, -100000, 100000)) errors.push('Flat damage must be a finite whole number.');
    if ((component.dmgDieCount === 0) !== (component.dmgDie === 0)) errors.push('Dice count and die size must either both be zero or both be positive.');
    if (component.dmgDieCount === 0 && component.dmgBonus === 0) errors.push('Every component must roll dice or include a flat amount.');
  }
  return [...new Set(errors)];
}

/** Non-throwing normalization for saved/imported custom ammunition. */
export function sanitizeCustomAmmoCatalog(value: unknown): AmmoType[] {
  const customAmmo: AmmoType[] = [];
  if (!Array.isArray(value)) return customAmmo;
  for (const ammo of value) {
    if (!ammo || typeof ammo !== 'object' || Array.isArray(ammo)) continue;
    const candidate = { ...ammo, isCustom: true } as AmmoType;
    if (validateCustomAmmo(candidate, [...AMMO_TYPES, ...customAmmo]).length === 0) customAmmo.push(candidate);
  }
  return customAmmo;
}

export function filterCompatibleAmmoIds(
  ids: readonly string[] | undefined,
  catalog: readonly AmmoType[],
): string[] | undefined {
  if (!ids) return undefined;
  const validIds = new Set(catalog.map(ammo => ammo.id));
  return ids.filter(id => typeof id === 'string' && validIds.has(id));
}

export function formatAmmoDamage(ammo: AmmoType): string {
  if (ammo.dmgDieCount > 0 && ammo.dmgDie > 0) {
    const bonus = ammo.dmgBonus === 0 ? '' : ammo.dmgBonus > 0 ? `+${ammo.dmgBonus}` : `${ammo.dmgBonus}`;
    return `${ammo.dmgDieCount}d${ammo.dmgDie}${bonus}`;
  }
  if (ammo.dmgBonus !== 0) return `${ammo.dmgBonus > 0 ? '+' : ''}${ammo.dmgBonus}`;
  return 'No direct damage';
}

/** Read-only presentation model used by the Equipment ammo reference. */
export function getAmmoReferenceEffects(ammo: AmmoType): AmmoReferenceEffects {
  return {
    damage: formatAmmoDamage(ammo),
    acModifier: ammo.acMod,
    drModifier: ammo.drMod,
    ignoresDT: !!ammo.ignoresDT,
    notes: ammo.notes,
    poisonType: ammo.poison?.type,
    poisonEffect: ammo.poison?.effectText,
  };
}

/** Human-readable modifier summary for combat breakdowns, e.g. "AC -15, ignores DT, +1d6". */
export function describeAmmoMods(ammo: AmmoType): string {
  const parts: string[] = [];
  if (ammo.acMod !== 0) parts.push(`Target AC ${ammo.acMod > 0 ? '+' : ''}${ammo.acMod}`);
  if (ammo.drMod !== 0) parts.push(`Target DR ${ammo.drMod > 0 ? '+' : ''}${ammo.drMod}%`);
  if (ammo.ignoresDT) parts.push('ignores DT');
  if (ammo.dmgDieCount > 0 && ammo.dmgDie > 0) {
    const bonus = ammo.dmgBonus !== 0 ? `${ammo.dmgBonus > 0 ? '+' : ''}${ammo.dmgBonus}` : '';
    parts.push(`+${ammo.dmgDieCount}d${ammo.dmgDie}${bonus} dmg`);
  } else if (ammo.dmgBonus !== 0) {
    parts.push(`${ammo.dmgBonus > 0 ? '+' : ''}${ammo.dmgBonus} dmg`);
  }
  if (parts.length === 0) return ammo.notes ? ammo.notes : 'No combat modifiers';
  return parts.join(', ');
}
