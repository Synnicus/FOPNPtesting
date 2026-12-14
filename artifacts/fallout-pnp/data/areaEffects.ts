import type {
  AreaAttackKind,
  AreaEffectKind,
  AreaRangeUnit,
  CustomAreaDamageType,
  CustomAreaEffect,
  DamageType,
  TimedAreaEffect,
  Weapon,
} from '../context/types.ts';
import { AMMO_TYPES, type AmmoDamageComponent, type AmmoType } from './ammo.ts';
import { resolveAmmoDamageComponents } from './attackResolution.ts';
import { sanitizeCustomAreaEffects } from './customAreaEffects.ts';

export type { AreaAttackKind } from '../context/types.ts';

export type AreaAttackStatus =
  | 'alarm' | 'silentAlarm' | 'gasExposure' | 'poison'
  | 'spikes' | 'explosive';

/**
 * A component of a non-conventional attack.  The existing resolver accepts a
 * rolled `rawDamage`; these dice fields preserve the manual's source profile
 * so a weapon attack and its area outcome can use the same roll.
 */
export interface AreaAttackComponent {
  id?: string;
  kind: AreaAttackKind;
  damageDieCount: number;
  damageDie: number;
  damageBonus: number;
  damageType: CustomAreaDamageType;
  ammoIgnoresDT?: boolean;
  ammoDRModifier?: number;
  rangeUnit?: 'hex' | 'm';
  radius?: number;
  minDistance?: number;
  diameter?: number;
  label?: string;
  damageSourceEffectId?: string;
  damageMultiplier?: number;
  notes?: readonly string[];
}

export interface AreaDamageProfile {
  id: string;
  name: string;
  rangeUnit: 'hex' | 'm';
  effects: readonly AreaAttackComponent[];
  notes?: readonly string[];
  nonBiologicalOnly?: boolean;
  emp?: boolean;
}

/** Combat profiles must have every zone distance authored before resolution. */
export function hasConfiguredAreaRanges(profile: AreaDamageProfile): boolean {
  return profile.effects.length > 0 && profile.effects.every(effect =>
    typeof effect.radius === 'number' && Number.isInteger(effect.radius) && effect.radius >= 0);
}

export interface AreaZoneEffect extends AreaAttackComponent {
  id: string;
  rawDamage: number;
}

export interface AreaDamageZone {
  id: string;
  label: string;
  minDistance: number;
  maxDistance: number;
  rangeUnit: 'hex' | 'm';
  effects: AreaZoneEffect[];
}

export type AreaProfileRangeOverrides = Record<string, Record<string, number>>;

/** Keep a direct-hit target at the impact point: the nearest available blast zone. */
export function assignDirectHitToNearestZone(
  targetZones: Record<string, string>,
  directHitTargetId: string | undefined,
  zones: readonly AreaDamageZone[],
): Record<string, string> {
  if (!directHitTargetId) return targetZones;
  const nearestZone = zones.find(zone => zone.effects.length > 0);
  const next = { ...targetZones };
  if (nearestZone) next[directHitTargetId] = nearestZone.id;
  else delete next[directHitTargetId];
  return next;
}

/** A direct hit can only resolve when it is assigned to a zone with an effect. */
export function directHitHasValidZone(
  targetZones: Record<string, string>,
  directHitTargetId: string | undefined,
  zones: readonly AreaDamageZone[],
): boolean {
  if (!directHitTargetId) return true;
  const zoneId = targetZones[directHitTargetId];
  return !!zoneId && zones.some(zone => zone.id === zoneId && zone.effects.length > 0);
}

export interface AreaTarget {
  id: string;
  name: string;
  endurance: number;
  gasInhaledResistance: number;
  gasContactResistance: number;
  electricityResistance: number;
  dt: number;
  dr: number;
  radiationResistance?: number;
  protectionByType?: Partial<Record<DamageType, { dt: number; dr: number }>>;
  damageResistanceCap?: number;
}

export interface AreaAttack {
  /** Unspecified gas canisters require the GM to select exposure before resolution. */
  requiresGasChoice?: boolean;
  kind: AreaAttackKind;
  rawDamage: number;
  /** Source dice for attacks whose damage is rolled by the caller. */
  damageDieCount?: number;
  damageDie?: number;
  damageBonus?: number;
  /** Source-damage multiplier for a perk affecting a matching set explosive. */
  damageMultiplier?: number;
  /** Explicit manual outcome for a set explosive whose timing is guaranteed. */
  detonationTimingGuaranteed?: boolean;
  damageType?: DamageType;
  /** Radius/diameter metadata is retained for callers that select hexes. */
  radius?: number;
  diameter?: number;
  fragmentation?: AreaAttackComponent;
  concussion?: AreaAttackComponent;
  /** Non-damage outcomes remain explicit and are left for GM adjudication. */
  statuses?: readonly AreaAttackStatus[];
  notes?: readonly string[];
  /** Legacy input ignored: manual fire and acid persist until explicitly removed. */
  ongoingRounds?: number;
  /** Required for a missed flamethrower shot after the GM chooses its landing hex. */
  gmAdjudicatedLanding?: boolean;
  /** Optional custom-ammunition riders, independently rolled for every target. */
  components?: readonly AmmoDamageComponent[];
  ammoIgnoresDT?: boolean;
  ammoDRModifier?: number;
  /** Per-target zone assignment for a single atomic multi-zone application. */
  profileId?: string;
  /** The successful direct-hit target is the impact point of a weapon area profile. */
  directHitTargetId?: string;
  targetZones?: Record<string, string>;
  zones?: AreaDamageZone[];
  sourceDeviceId?: string;
  nonBiologicalOnly?: boolean;
  /** EMP payload: affects electronic vehicle systems only. */
  emp?: boolean;
  /** Per-vehicle subsystems receiving blast damage; old saves may store one id. */
  vehicleSystemTargets?: Record<string, string | string[]>;
}

/** Ignore stale or automatically included systems when validating blast targets. */
export function areaVehicleSystemSelectionMissing(
  selectedSystemIds: readonly string[],
  eligibleSystemIds: readonly string[],
  emp: boolean,
): boolean {
  const eligible = new Set(eligibleSystemIds);
  const selected = [...new Set(selectedSystemIds.filter(id => eligible.has(id)))];
  return selected.length === 0 || (emp && selected.length !== 1);
}

/**
 * Manual mines and traps share the same area attack shape used by the AoE
 * resolver.  `rawDamage` is intentionally zero until the caller rolls the
 * source dice; this avoids replacing a printed 1d20/3d20 profile with an
 * approximation.  The source dice remain on the profile for weapon/AoE
 * parity and for callers that roll attacks centrally.
 *
 * The T45 manual entry specifies that targets within four hexes suffer
 * concussion, but does not print a concussion die; that component therefore
 * carries zero damage and an explicit note rather than inventing a value.
 */
export const MINE_TRAP_PROFILES: Readonly<Record<string, AreaAttack>> = {
  t13_antipersonnel_mine: {
    kind: 'explosion',
    rawDamage: 0,
    damageDieCount: 1,
    damageDie: 20,
    damageBonus: 20,
    damageType: 'explosion',
    radius: 0,
    fragmentation: {
      kind: 'fragmentation',
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 0,
      damageType: 'normal',
      radius: 1,
    },
    concussion: {
      kind: 'concussion',
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 0,
      damageType: 'explosion',
      radius: 3,
    },
    statuses: ['explosive'],
    notes: ['Adjacent hexes take 1d6 fragmentation damage', 'Within 3 hexes take 1d6 concussion damage'],
  },
  t45_se_antivehicle_mine: {
    kind: 'explosion',
    rawDamage: 0,
    damageDieCount: 3,
    damageDie: 20,
    damageBonus: 20,
    damageType: 'explosion',
    radius: 0,
    fragmentation: {
      kind: 'fragmentation',
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 0,
      damageType: 'normal',
      radius: 2,
    },
    concussion: {
      kind: 'concussion',
      damageDieCount: 0,
      damageDie: 0,
      damageBonus: 0,
      damageType: 'explosion',
      radius: 4,
      notes: ['Manual specifies concussion within 4 hexes but does not print its damage die'],
    },
    statuses: ['explosive'],
    notes: ['Within 2 hexes take 1d6 fragmentation damage', 'Within 4 hexes take concussion damage'],
  },
  bullhorn_trap: {
    kind: 'explosion',
    rawDamage: 0,
    damageDieCount: 0,
    damageDie: 0,
    damageBonus: 0,
    damageType: 'normal',
    radius: 0,
    statuses: ['alarm'],
    notes: ['Alarm sounds when the trigger is sprung; hearing range is GM-adjudicated'],
  },
  silent_alarm: {
    kind: 'explosion',
    rawDamage: 0,
    damageDieCount: 0,
    damageDie: 0,
    damageBonus: 0,
    damageType: 'normal',
    radius: 0,
    statuses: ['silentAlarm'],
    notes: ['Alerts another room or area when triggered; recipient and awareness are GM-adjudicated'],
  },
  gas_trap: {
    requiresGasChoice: true,
    kind: 'gasInhaled',
    rawDamage: 0,
    damageDieCount: 0,
    damageDie: 0,
    damageBonus: 0,
    damageType: 'normal',
    diameter: 5,
    statuses: ['gasExposure'],
    notes: ['Gas contents and resulting harm are determined by the GM'],
  },
  poison_needle: {
    kind: 'explosion',
    rawDamage: 0,
    damageDieCount: 0,
    damageDie: 0,
    damageBonus: 0,
    damageType: 'normal',
    radius: 0,
    statuses: ['poison'],
    notes: ['Needle delivers poison; poison type, resistance, and duration are GM-adjudicated'],
  },
  pit_of_spikes: {
    kind: 'explosion',
    rawDamage: 0,
    damageDieCount: 3,
    damageDie: 10,
    damageBonus: 0,
    damageType: 'normal',
    radius: 0,
    statuses: ['spikes'],
    notes: ['Victim takes 3d10 damage; the manual does not specify an area beyond the pit'],
  },
  explosive_trap: {
    kind: 'explosion',
    rawDamage: 0,
    damageDieCount: 0,
    damageDie: 0,
    damageBonus: 0,
    damageType: 'explosion',
    radius: 0,
    statuses: ['explosive'],
    notes: ['Bomb and any chained traps are GM-adjudicated; the manual specifies no damage profile'],
  },
  claymore_trap: {
    kind: 'explosion',
    rawDamage: 0,
    damageDieCount: 0,
    damageDie: 0,
    damageBonus: 0,
    damageType: 'explosion',
    radius: 0,
    statuses: ['alarm', 'explosive'],
    notes: ['Combines an explosive trap with a bullhorn alarm; alerts everyone within 200 meters. Blast damage is GM-adjudicated.'],
  },
} as const;

const explosiveAmmoProfileDefinitions: Record<string, {
  rangeUnit: 'hex' | 'm';
  mainKind?: AreaAttackKind;
  mainDamageType?: DamageType;
  mainRadius?: number;
  mainNotes?: string[];
  extraEffects?: AreaAttackComponent[];
  nonBiologicalOnly?: boolean;
  emp?: boolean;
  notes?: string[];
}> = {
  rocket_explosive: { rangeUnit: 'm', mainKind: 'explosion', mainDamageType: 'explosion', notes: ['Blast radius is not specified in the manual. Set a campaign range before assigning targets.'] },
  rocket_ap: { rangeUnit: 'm', mainKind: 'explosion', mainDamageType: 'explosion', notes: ['Blast radius is not specified in the manual. Set a campaign range before assigning targets.'] },
  rocket_emp: { rangeUnit: 'm', mainKind: 'explosion', mainDamageType: 'explosion', nonBiologicalOnly: true, emp: true, notes: ['Non-biological targets only. Blast radius is not specified in the manual.'] },
  tow_ii_rocket: {
    rangeUnit: 'm',
    mainKind: 'explosion',
    mainDamageType: 'explosion',
    notes: ['Damage is listed on the TOW-II Missile Defense System. Enter its resolved damage manually; set the campaign blast range.'],
  },
  '40mm_frag': {
    rangeUnit: 'm',
    mainKind: 'explosion',
    mainDamageType: 'explosion',
    extraEffects: [
      { id: 'concussion', kind: 'concussion', damageDieCount: 1, damageDie: 6, damageBonus: 0, damageType: 'explosion', notes: ['Concussion component'] },
      { id: 'fragmentation', kind: 'fragmentation', damageDieCount: 1, damageDie: 6, damageBonus: 0, damageType: 'normal', notes: ['Fragmentation component'] },
    ],
    notes: ['Manual lists concussion and fragmentation damage but does not specify their ranges. Set each range for this campaign.'],
  },
  '40mm_plasma': {
    rangeUnit: 'm',
    mainKind: 'explosion',
    mainDamageType: 'plasma',
    extraEffects: [
      { id: 'concussion', kind: 'concussion', damageDieCount: 1, damageDie: 6, damageBonus: 0, damageType: 'explosion', notes: ['Concussion component'] },
    ],
    notes: ['Manual does not specify the blast or concussion ranges. Set each range for this campaign.'],
  },
  '40mm_pulse': { rangeUnit: 'm', mainKind: 'explosion', mainDamageType: 'explosion', nonBiologicalOnly: true, emp: true, notes: ['Non-biological targets only. Blast radius is not specified in the manual.'] },
  '51mm_explosive_mortar': {
    rangeUnit: 'm',
    mainKind: 'explosion',
    mainDamageType: 'explosion',
    mainRadius: 20,
    extraEffects: [
      { id: 'concussion', kind: 'concussion', damageDieCount: 1, damageDie: 6, damageBonus: 0, damageType: 'explosion', radius: 50, rangeUnit: 'm' },
    ],
    notes: ['10d10 within 20m; 1d6 concussion within 50m.'],
  },
  '51mm_gas_mortar': {
    rangeUnit: 'm',
    mainKind: 'gasInhaled',
    mainDamageType: 'normal',
    mainRadius: 100,
    notes: ['7d10 and unconsciousness within 100m; unconsciousness outcome remains GM-adjudicated.'],
  },
  '60mm_explosive_mortar': {
    rangeUnit: 'm',
    mainKind: 'explosion',
    mainDamageType: 'explosion',
    mainRadius: 20,
    extraEffects: [
      { id: 'concussion', kind: 'concussion', damageDieCount: 1, damageDie: 6, damageBonus: 0, damageType: 'explosion', radius: 50, rangeUnit: 'm' },
    ],
    notes: ['10d10 within 20m; 1d6 concussion within 50m.'],
  },
  '60mm_plasma_mortar': {
    rangeUnit: 'm',
    mainKind: 'explosion',
    mainDamageType: 'plasma',
    mainRadius: 20,
    notes: ['10d20 to everything within 20m.'],
  },
  '60mm_pulse_mortar': {
    rangeUnit: 'm',
    mainKind: 'explosion',
    mainDamageType: 'explosion',
    mainRadius: 20,
    nonBiologicalOnly: true,
    emp: true,
    notes: ['20d20 to non-biological targets within 20m.'],
  },
};

function ammoDamageEffect(
  ammo: AmmoType | undefined,
  id: string,
  kind: AreaAttackKind,
  damageType: DamageType,
  radius?: number,
  rangeUnit?: 'hex' | 'm',
): AreaAttackComponent {
  return {
    id,
    kind,
    damageDieCount: ammo?.dmgDieCount ?? 0,
    damageDie: ammo?.dmgDie ?? 0,
    damageBonus: ammo?.dmgBonus ?? 0,
    damageType,
    ...(radius === undefined ? {} : { radius }),
    ...(rangeUnit ? { rangeUnit } : {}),
    ...(ammo?.ignoresDT ? { ammoIgnoresDT: true } : {}),
    ...(ammo?.drMod ? { ammoDRModifier: ammo.drMod } : {}),
  };
}

/**
 * Authoritative built-in launched-ammo profiles. Keep this complete catalog
 * intact, including profiles whose manual ranges are omitted; campaign rules
 * may expose a derived profile without overwriting these source definitions.
 */
export const BUILT_IN_EXPLOSIVE_AMMO_AREA_PROFILE_DEFINITIONS: readonly AreaDamageProfile[] =
  Object.entries(explosiveAmmoProfileDefinitions).map(([ammoId, definition]) => {
    const ammo = AMMO_TYPES.find(candidate => candidate.id === ammoId);
    const main = ammoDamageEffect(
      ammo,
      'main',
      definition.mainKind ?? 'explosion',
      definition.mainDamageType ?? 'explosion',
      definition.mainRadius,
      definition.rangeUnit,
    );
    const effects = [
      main,
      ...(definition.extraEffects ?? []).map(effect => ({
        ...effect,
        rangeUnit: effect.rangeUnit ?? definition.rangeUnit,
      })),
    ];
    return {
      id: `ammo:${ammoId}`,
      name: ammo?.name ?? ammoId,
      rangeUnit: definition.rangeUnit,
      effects,
      notes: [
        ...(definition.notes ?? []),
        ...(ammo?.notes ? [ammo.notes] : []),
      ],
      ...(definition.nonBiologicalOnly ? { nonBiologicalOnly: true } : {}),
      ...(definition.emp ? { emp: true } : {}),
    };
  });

/** Built-in launched ammunition with manual blast ranges configured. */
export const EXPLOSIVE_AMMO_AREA_PROFILES: readonly AreaDamageProfile[] =
  BUILT_IN_EXPLOSIVE_AMMO_AREA_PROFILE_DEFINITIONS.filter(hasConfiguredAreaRanges);

/** House-rule-only range for explosive ammunition whose manual omits a radius. */
export const STANDARD_MINE_HOUSE_RULE_RADIUS_METERS = 5;

function removeMissingRangeGuidance(notes: readonly string[] | undefined): string[] {
  return (notes ?? [])
    .map(note => note
      .replace(/blast radius is not specified in the manual\.?/gi, '')
      .replace(/manual does not specify (?:the blast or concussion ranges|their ranges)\.?/gi, '')
      .replace(/manual lists concussion and fragmentation damage but does not specify their ranges\.?/gi, '')
      .replace(/set (?:a campaign range before assigning targets|each range for this campaign|the campaign blast range)\.?/gi, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s.;,]+|[\s.;,]+$/g, ''))
    .filter(Boolean);
}

/**
 * Separate derived profiles for the optional 5m house rule. The authoritative
 * profile definitions above remain untouched so toggling the rule off restores
 * the exact original manual-range behavior.
 */
export const STANDARD_MINE_HOUSE_RULE_EXPLOSIVE_AMMO_AREA_PROFILES: readonly AreaDamageProfile[] =
  BUILT_IN_EXPLOSIVE_AMMO_AREA_PROFILE_DEFINITIONS
    .filter(profile => !hasConfiguredAreaRanges(profile))
    .map(profile => ({
      ...profile,
      effects: profile.effects.map(effect => effect.radius === undefined
        ? { ...effect, radius: STANDARD_MINE_HOUSE_RULE_RADIUS_METERS, rangeUnit: 'm' as const }
        : effect),
      notes: [
        ...removeMissingRangeGuidance(profile.notes),
        `House rule: uses one ${STANDARD_MINE_HOUSE_RULE_RADIUS_METERS}m blast zone (standard mine radius); original damage is unchanged.`,
      ],
    }));

function customAreaProfile(
  id: string,
  name: string,
  rangeUnit: AreaRangeUnit,
  rawEffects: readonly CustomAreaEffect[] | undefined,
  sourceNotes: readonly string[] = [],
  emp = false,
): AreaDamageProfile | undefined {
  const effects = sanitizeCustomAreaEffects(rawEffects);
  if (!effects.length) return undefined;
  return {
    id,
    name,
    rangeUnit,
    effects: effects.map(effect => ({
      id: effect.id,
      label: effect.label,
      kind: effect.kind,
      damageType: effect.damageType,
      damageDieCount: effect.damageDieCount,
      damageDie: effect.damageDie,
      damageBonus: effect.damageBonus,
      ...(effect.radius === undefined ? {} : { radius: effect.radius }),
      ...(effect.minDistance === undefined ? {} : { minDistance: effect.minDistance }),
      ...(effect.damageSourceEffectId === undefined ? {} : { damageSourceEffectId: effect.damageSourceEffectId }),
      ...(effect.damageMultiplier === undefined ? {} : { damageMultiplier: effect.damageMultiplier }),
    })),
    ...(sourceNotes.length ? { notes: [...sourceNotes] } : {}),
    ...(emp ? { emp: true } : {}),
  };
}

export function createCustomAmmoAreaDamageProfiles(ammoCatalog: readonly AmmoType[]): AreaDamageProfile[] {
  return ammoCatalog.flatMap(ammo => {
    if (!ammo.isCustom || ammo.hasBlastRadius === false || !ammo.areaEffects?.length) return [];
    const profile = customAreaProfile(
      `custom-ammo:${ammo.id}`,
      ammo.name,
      ammo.areaRangeUnit ?? 'hex',
      ammo.areaEffects,
      ['Custom ammunition blast profile.'],
      ammo.emp,
    );
    return profile && hasConfiguredAreaRanges(profile) ? [profile] : [];
  });
}

export function createCustomWeaponAreaDamageProfile(weapon: Weapon): AreaDamageProfile | undefined {
  if (!weapon.isCustom || weapon.hasBlastRadius === false || weapon.category !== 'minesTraps' || !weapon.customAreaEffects?.length) return undefined;
  const profile = customAreaProfile(
    `custom-weapon:${weapon.id}`,
    weapon.name,
    weapon.areaRangeUnit ?? 'hex',
    weapon.customAreaEffects,
    ['Custom mine or trap blast profile.'],
    weapon.emp,
  );
  return profile && hasConfiguredAreaRanges(profile) ? profile : undefined;
}

export function createCustomWeaponAreaDamageProfiles(weapons: readonly Weapon[]): AreaDamageProfile[] {
  return weapons.flatMap(weapon => {
    const profile = createCustomWeaponAreaDamageProfile(weapon);
    return profile ? [profile] : [];
  });
}

const MINE_TRAP_AOE_PROFILE_IDS = new Set([
  't13_antipersonnel_mine',
  't45_se_antivehicle_mine',
  'explosive_trap',
  'claymore_trap',
]);

const blastComponent = (
  id: string,
  label: string,
  kind: AreaAttackKind,
  damageDieCount: number,
  damageDie: number,
  damageBonus: number,
  damageType: CustomAreaDamageType,
  radius: number | undefined,
  minDistance?: number,
  extras: Partial<AreaAttackComponent> = {},
): AreaAttackComponent => ({
  id,
  label,
  kind,
  damageDieCount,
  damageDie,
  damageBonus,
  damageType,
  ...(radius === undefined ? {} : { radius }),
  ...(minDistance === undefined ? {} : { minDistance }),
  ...extras,
});

/**
 * Thrown explosives with printed area rules. Distances and damage are taken
 * from the manual; statuses without numeric damage remain GM notes.
 */
export const THROWN_EXPLOSIVE_AREA_PROFILES: readonly AreaDamageProfile[] = [
  {
    id: 'grenade:fragmentation',
    name: 'Fragmentation Grenade',
    rangeUnit: 'hex',
    effects: [
      blastComponent('main', 'Impact', 'explosion', 1, 12, 22, 'explosion', 0),
      blastComponent('fragmentation', 'Fragmentation', 'fragmentation', 1, 6, 0, 'normal', 1, 1),
      blastComponent('concussion', 'Concussion', 'concussion', 1, 6, 0, 'explosion', 2),
    ],
    notes: ['Adjacent hexes take 1d6 fragmentation damage; targets within 2 hexes take 1d6 concussion damage.'],
  },
  {
    id: 'grenade:plasma',
    name: 'Plasma Grenade',
    rangeUnit: 'hex',
    effects: [
      blastComponent('main', 'Impact', 'explosion', 5, 10, 40, 'plasma', 0),
      blastComponent('plasma_splash', 'Adjacent plasma', 'explosion', 5, 10, 40, 'plasma', 1, 1, {
        damageSourceEffectId: 'main',
        damageMultiplier: 1 / 3,
        notes: ['Uses one-third of the impact damage roll.'],
      }),
      blastComponent('concussion', 'Concussion', 'concussion', 1, 6, 0, 'explosion', 2),
    ],
    notes: ['Adjacent hexes take one-third of the plasma damage; targets within 2 hexes take 1d6 concussion damage.'],
  },
  {
    id: 'grenade:acid',
    name: 'Acid Grenade',
    rangeUnit: 'hex',
    effects: [
      blastComponent('acid', 'Acid spray', 'acid', 0, 0, 0, 'fire', 2),
      blastComponent('concussion', 'Concussion', 'concussion', 1, 6, 0, 'explosion', 2),
    ],
    notes: ['Acid spray covers a 2-hex radius; the manual does not specify a numeric acid burst. Acid exposure uses the app’s persistent 1d6-per-round rule.'],
  },
  {
    id: 'grenade:flash',
    name: 'Flash Grenade',
    rangeUnit: 'hex',
    effects: [
      blastComponent('concussion', 'Concussion', 'concussion', 1, 6, 0, 'explosion', 2),
    ],
    notes: ['Targets within 2 hexes take 1d6 concussion damage. Blindness is 1d10 for those looking at the flash; GM adjudicates who was looking.'],
  },
  {
    id: 'grenade:tangle',
    name: 'Tangle Grenade',
    rangeUnit: 'hex',
    effects: [
      blastComponent('concussion', 'Concussion', 'concussion', 1, 6, 0, 'explosion', 2),
    ],
    notes: ['Targets within 2 hexes take 1d6 concussion damage. Entanglement within 3 hexes and the Strength check to break free are GM-adjudicated.'],
  },
  {
    id: 'grenade:incendiary',
    name: 'Incendiary Grenade',
    rangeUnit: 'hex',
    effects: [
      blastComponent('fragmentation', 'Fragmentation', 'fragmentation', 1, 6, 0, 'normal', 1, 1),
      blastComponent('concussion', 'Concussion', 'concussion', 1, 6, 0, 'explosion', 2),
      blastComponent('burning_phosphorus', 'Burning phosphorus', 'flamethrower', 0, 0, 0, 'fire', 3),
    ],
    notes: ['Adjacent hexes take 1d6 fragmentation; targets within 2 hexes take 1d6 concussion. Burning phosphorus covers a 3-hex radius and applies ongoing fire.'],
  },
  {
    id: 'grenade:dynamite',
    name: 'Dynamite',
    rangeUnit: 'hex',
    effects: [
      blastComponent('main', 'Blast', 'explosion', 1, 20, 30, 'explosion', 1),
      blastComponent('concussion', 'Concussion', 'concussion', 1, 6, 0, 'explosion', 4),
    ],
    notes: ['The blast affects its hex and all adjacent hexes; targets within 4 hexes take 1d6 concussion damage.'],
  },
  {
    id: 'grenade:plastique-c14',
    name: 'Plastique (C-14)',
    rangeUnit: 'hex',
    effects: [
      blastComponent('main', 'Detonation', 'explosion', 2, 20, 30, 'explosion', 0),
      blastComponent('adjacent_blast', 'Adjacent blast', 'explosion', 2, 20, 30, 'explosion', 1, 1, {
        damageSourceEffectId: 'main',
        damageMultiplier: 0.5,
        notes: ['Uses half of the detonation damage roll.'],
      }),
      blastComponent('concussion', 'Concussion', 'concussion', 1, 6, 0, 'explosion', 4),
    ],
    notes: ['Targets in the detonation hex take 2d20+30; adjacent hexes take half that same roll. Targets within 4 hexes take 1d6 concussion damage.'],
  },
  {
    id: 'grenade:gas',
    name: 'Gas Grenade',
    rangeUnit: 'hex',
    effects: [
      blastComponent('gas', 'Gas exposure', 'gasInhaled', 0, 0, 0, 'normal', 6),
    ],
    notes: ['Cloud reaches 6 hexes. Damage varies by payload; enter the GM-resolved damage and exposure type before applying.'],
  },
  {
    id: 'grenade:pulse',
    name: 'Pulse Grenade',
    rangeUnit: 'hex',
    effects: [
      blastComponent('main', 'Pulse blast', 'explosion', 5, 10, 100, 'explosion', undefined),
    ],
    nonBiologicalOnly: true,
    notes: ['Affects non-biological targets only. The manual does not specify a blast distance; enter a campaign-specific GM range.'],
  },
];

export function createMineTrapAreaDamageProfiles(): AreaDamageProfile[] {
  return [...MINE_TRAP_AOE_PROFILE_IDS].flatMap(id => {
    const attack = MINE_TRAP_PROFILES[id];
    if (!attack) return [];
    const components: AreaAttackComponent[] = [
      {
        id: 'main',
        kind: attack.kind,
        damageDieCount: attack.damageDieCount ?? 0,
        damageDie: attack.damageDie ?? 0,
        damageBonus: attack.damageBonus ?? 0,
        damageType: attack.damageType ?? 'explosion',
        rangeUnit: 'hex',
        ...(attack.radius === undefined || id === 'explosive_trap' || id === 'claymore_trap'
          ? {}
          : { radius: attack.radius }),
        ...(attack.notes?.length ? { notes: attack.notes } : {}),
      },
      ...(['fragmentation', 'concussion'] as const).flatMap(key => {
        const component = attack[key];
        return component ? [{
          ...component,
          id: key,
          rangeUnit: component.rangeUnit ?? 'hex',
        }] : [];
      }),
    ];
    const profile: AreaDamageProfile = {
      id: `trap:${id}`,
      name: ({
        t13_antipersonnel_mine: 'T13 Antipersonnel Mine',
        t45_se_antivehicle_mine: 'T45-SE Antivehicle Mine',
        explosive_trap: 'Explosive Trap',
        claymore_trap: 'Claymore Trap',
      } as Record<string, string>)[id] ?? catalogAreaProfileLabel(id),
      rangeUnit: 'hex',
      effects: components,
      ...(attack.notes ? { notes: attack.notes } : {}),
    };
    return hasConfiguredAreaRanges(profile) ? [profile] : [];
  });
}

export const MINE_TRAP_AOE_PROFILES = createMineTrapAreaDamageProfiles();

const vehicleCannonProfile = (
  id: string,
  name: string,
  blastDice: number,
  blastDie: number,
  blastBonus: number,
  blastRadius: number,
): AreaDamageProfile => ({
  id: `vehicle-cannon:${id}`,
  name,
  rangeUnit: 'm',
  effects: [
    {
      id: 'blast',
      kind: 'explosion',
      damageDieCount: blastDice,
      damageDie: blastDie,
      damageBonus: blastBonus,
      damageType: 'explosion',
      radius: blastRadius,
    },
    {
      id: 'concussion',
      kind: 'concussion',
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 0,
      damageType: 'explosion',
      radius: 100,
    },
  ],
  notes: [`Blast affects everything within ${blastRadius} m; 1d6 concussion affects everything within 100 m.`],
});

/** Printed area and concussion effects for the five manual-mounted cannons. */
export const VEHICLE_CANNON_AREA_PROFILES: readonly AreaDamageProfile[] = [
  vehicleCannonProfile('vehicle_20mm_cannon', '20mm Cannon', 8, 10, 40, 10),
  vehicleCannonProfile('vehicle_25mm_cannon', '25mm Cannon', 8, 10, 40, 10),
  vehicleCannonProfile('vehicle_m68_105mm_cannon', 'M68 105mm Cannon', 15, 20, 30, 15),
  vehicleCannonProfile('rheinmetall_120mm_gun', 'Rheinmetall 120mm Gun', 20, 20, 50, 20),
  vehicleCannonProfile('vehicle_152mm_shillelagh', '152mm Shillelagh Missile System', 20, 20, 50, 25),
];

/** Make an attack payload that opens the shared profile/zone resolver. */
export function areaDamageProfileToAttack(profile: AreaDamageProfile): AreaAttack {
  const primary = profile.effects[0];
  if (!primary) throw new Error(`Area profile ${profile.id} has no effects.`);
  return {
    kind: primary.kind,
    rawDamage: 0,
    damageDieCount: primary.damageDieCount,
    damageDie: primary.damageDie,
    damageBonus: primary.damageBonus,
    damageType: primary.damageType === 'radiation' ? 'explosion' : primary.damageType,
    profileId: profile.id,
    notes: profile.notes ? [...profile.notes] : undefined,
    ...(profile.nonBiologicalOnly ? { nonBiologicalOnly: true } : {}),
    ...(profile.emp ? { emp: true } : {}),
  };
}

export function catalogAreaProfileLabel(id: string): string {
  return id
    .split('_')
    .map(part => part.length ? part[0].toUpperCase() + part.slice(1) : part)
    .join(' ');
}

export const ALL_BUILT_IN_AREA_DAMAGE_PROFILES: readonly AreaDamageProfile[] = [
  ...EXPLOSIVE_AMMO_AREA_PROFILES,
  ...THROWN_EXPLOSIVE_AREA_PROFILES,
  ...MINE_TRAP_AOE_PROFILES,
  ...VEHICLE_CANNON_AREA_PROFILES,
].filter(hasConfiguredAreaRanges);

/** Built-in area profiles with an optional derived 5m profile for omitted ammo ranges. */
export function getBuiltInAreaDamageProfiles(
  missingExplosiveBlastZoneHouseRule = false,
): readonly AreaDamageProfile[] {
  return missingExplosiveBlastZoneHouseRule
    ? [...ALL_BUILT_IN_AREA_DAMAGE_PROFILES, ...STANDARD_MINE_HOUSE_RULE_EXPLOSIVE_AMMO_AREA_PROFILES]
    : ALL_BUILT_IN_AREA_DAMAGE_PROFILES;
}

export function areaProfileRange(profile: AreaDamageProfile, effect: AreaAttackComponent, overrides: AreaProfileRangeOverrides): number | undefined {
  return effect.radius ?? overrides[profile.id]?.[effect.id ?? 'main'];
}

/** Remove saved distances for zones that no longer exist in one area profile. */
export function pruneAreaProfileRangeOverrides(
  overrides: AreaProfileRangeOverrides,
  profileId: string,
  validEffectIds: readonly string[],
): AreaProfileRangeOverrides {
  const profileOverrides = overrides[profileId];
  if (!profileOverrides) return overrides;

  const validIds = new Set(validEffectIds);
  const retainedOverrides = Object.fromEntries(
    Object.entries(profileOverrides).filter(([effectId]) => validIds.has(effectId)),
  );
  if (Object.keys(retainedOverrides).length === Object.keys(profileOverrides).length) return overrides;

  const nextOverrides = { ...overrides };
  if (Object.keys(retainedOverrides).length) nextOverrides[profileId] = retainedOverrides;
  else delete nextOverrides[profileId];
  return nextOverrides;
}

export function missingAreaProfileRanges(profile: AreaDamageProfile, overrides: AreaProfileRangeOverrides): AreaAttackComponent[] {
  return profile.effects.filter(effect => areaProfileRange(profile, effect, overrides) === undefined);
}

export function buildAreaDamageZones(
  profile: AreaDamageProfile,
  overrides: AreaProfileRangeOverrides,
  rawDamageByEffect: Record<string, number>,
  additionalDamageMultiplier = 1,
): AreaDamageZone[] {
  if (!Number.isFinite(additionalDamageMultiplier) || additionalDamageMultiplier < 0) {
    throw new RangeError('Area damage multiplier must be a finite, non-negative number.');
  }
  const effects = profile.effects.flatMap(effect => {
    const id = effect.id ?? 'main';
    const maxDistance = areaProfileRange(profile, effect, overrides);
    if (maxDistance === undefined) return [];
    const sourceDamage = effect.damageSourceEffectId
      ? rawDamageByEffect[effect.damageSourceEffectId] ?? 0
      : rawDamageByEffect[id] ?? 0;
    const rawDamage = Math.max(0, Math.round(sourceDamage * (effect.damageMultiplier ?? 1) * additionalDamageMultiplier));
    return [{ ...effect, id, maxDistance, rawDamage }];
  });
  const thresholds = [...new Set(effects.flatMap(effect => [
    effect.maxDistance,
    ...(effect.minDistance !== undefined && effect.minDistance > 0 ? [effect.minDistance - 1] : []),
  ]))].sort((a, b) => a - b);
  return thresholds.map((maxDistance, index) => {
    const minDistance = index === 0 ? 0 : thresholds[index - 1] + 1;
    const label = maxDistance === 0
      ? `Center (0 ${profile.rangeUnit})`
      : minDistance === 0
        ? `0–${maxDistance} ${profile.rangeUnit}`
        : minDistance === maxDistance
          ? `${maxDistance} ${profile.rangeUnit}`
          : `${minDistance}–${maxDistance} ${profile.rangeUnit}`;
    return {
      id: `${profile.id}:zone:${maxDistance}`,
      label,
      minDistance,
      maxDistance,
      rangeUnit: profile.rangeUnit,
      effects: effects
        .filter(effect => effect.maxDistance >= maxDistance && (effect.minDistance ?? 0) <= minDistance)
        .map(({ maxDistance: _maxDistance, ...effect }) => effect),
    };
  });
}

export function normalizeAreaProfileRangeOverrides(value: unknown): AreaProfileRangeOverrides {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const normalized: AreaProfileRangeOverrides = {};
  for (const [profileId, rawValues] of Object.entries(value)) {
    if (!profileId || !rawValues || typeof rawValues !== 'object' || Array.isArray(rawValues)) continue;
    const values: Record<string, number> = {};
    for (const [effectId, rawRange] of Object.entries(rawValues)) {
      if (effectId && typeof rawRange === 'number' && Number.isInteger(rawRange) && rawRange >= 0 && rawRange <= 100000) {
        values[effectId] = rawRange;
      }
    }
    if (Object.keys(values).length) normalized[profileId] = values;
  }
  return normalized;
}

export function isValidAreaProfileRangeOverrides(value: unknown): boolean {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(([profileId, rawValues]) =>
    !!profileId
    && !!rawValues
    && typeof rawValues === 'object'
    && !Array.isArray(rawValues)
    && Object.entries(rawValues).every(([effectId, rawRange]) =>
      !!effectId && typeof rawRange === 'number' && Number.isInteger(rawRange) && rawRange >= 0 && rawRange <= 100000),
  );
}

export interface AreaResolution {
  targetId: string;
  targetName: string;
  damage: number;
  resisted: boolean;
  vehicleSystemId?: string;
  vehicleSystemIds?: string[];
  vehicleSystemNames?: string[];
  resistanceRoll?: number;
  enduranceRoll?: number;
  unconsciousRounds: number;
  ongoing?: {
    kind: AreaEffectKind;
    persistent: true;
    damageDieCount: number;
    damageDie: number;
    damageBonus: number;
    damageType: DamageType;
  };
  /** Structured trap/status outcomes; omitted on legacy manually-created receipts. */
  statuses?: AreaAttackStatus[];
  notes: string[];
  componentBreakdown?: string[];
  radiationExposure?: number;
  zoneId?: string;
  zoneLabel?: string;
  directHit?: boolean;
}

export type PercentRoller = () => number;
export type DieRoller = (sides: number) => number;

function applyProtection(rawDamage: number, dt: number, dr: number): number {
  const afterDT = Math.max(0, rawDamage - dt);
  return Math.max(0, Math.round(afterDT * (1 - dr / 100)));
}

function exposureResistance(kind: AreaAttackKind, target: AreaTarget): number {
  if (kind === 'gasInhaled') return target.gasInhaledResistance;
  if (kind === 'gasContact') return target.gasContactResistance;
  return 0;
}

export function resolveAreaTarget(
  attack: AreaAttack,
  target: AreaTarget,
  rollPercent: PercentRoller = () => Math.floor(Math.random() * 100) + 1,
  rollDie: DieRoller = sides => Math.floor(Math.random() * sides) + 1,
): AreaResolution {
  if (attack.requiresGasChoice) throw new Error('GM must select the gas payload/exposure before applying the trap.');
  const notes: string[] = [...(attack.notes ?? [])];
  if (attack.detonationTimingGuaranteed) notes.push('Demolition Expert: set explosive detonates on time.');
  const damageMultiplier = attack.damageMultiplier ?? 1;
  if (!Number.isFinite(damageMultiplier) || damageMultiplier < 0) {
    throw new RangeError('Area damage multiplier must be a finite, non-negative number.');
  }
  const statuses = [...(attack.statuses ?? [])];
  if (statuses.length) notes.push(`Status requires GM adjudication: ${statuses.join(', ')}`);
  const resistance = Math.max(0, Math.min(100, exposureResistance(attack.kind, target)));
  let resistanceRoll: number | undefined;
  let resisted = false;
  if (resistance > 0) {
    resistanceRoll = rollPercent();
    resisted = resistanceRoll <= resistance;
    notes.push(`${attack.kind === 'electricity' ? 'Electricity' : 'Gas'} resistance ${resistance}%: rolled ${resistanceRoll} — ${resisted ? 'resisted' : 'failed'}`);
  }

  if (attack.kind === 'gasInhaled' || attack.kind === 'gasContact') {
    notes.push(attack.kind === 'gasInhaled' ? 'Inhaled exposure' : 'Contact exposure');
    return {
      targetId: target.id, targetName: target.name,
      damage: resisted ? 0 : Math.max(0, Math.round(attack.rawDamage * damageMultiplier)),
      resisted, resistanceRoll, unconsciousRounds: 0, statuses, notes,
    };
  }

  let protectedDamage = attack.kind === 'electricity'
    ? Math.max(0, Math.round(attack.rawDamage * damageMultiplier * (1 - Math.min(100, target.electricityResistance) / 100)))
    : applyProtection(Math.max(0, Math.round(attack.rawDamage * damageMultiplier)), attack.kind === 'concussion' ? 0 : target.dt, target.dr);
  let componentBreakdown: string[] | undefined;
  let radiationExposure = 0;
  if (attack.components?.length) {
    const componentResult = resolveAmmoDamageComponents({
      components: attack.components,
      rollDie,
      radiationResistance: target.radiationResistance ?? 0,
      rawDamageMultiplier: damageMultiplier,
      resolveProtection: damageType => {
        const typed = target.protectionByType?.[damageType] ?? { dt: target.dt, dr: target.dr };
        return {
          damageThreshold: attack.ammoIgnoresDT ? 0 : typed.dt,
          damageResistance: Math.max(0, Math.min(target.damageResistanceCap ?? 90, typed.dr + (attack.ammoDRModifier ?? 0))),
        };
      },
    });
    protectedDamage += componentResult.totalHpDamage;
    radiationExposure = componentResult.totalRadiation;
    componentBreakdown = componentResult.components.map(component =>
      component.component.type === 'radiation'
        ? `${component.component.label}: ${component.rawDamage} radiation → ${component.finalRadiation ?? 0} unapplied exposure`
        : `${component.component.label} (${component.component.type}): ${component.rawDamage} → ${component.finalHp ?? 0} HP`);
    notes.push(...componentBreakdown);
    if (radiationExposure > 0) notes.push(`Radiation exposure not yet applied: ${radiationExposure}`);
  }
  let enduranceRoll: number | undefined;
  let unconsciousRounds = 0;
  if (attack.kind === 'electricity') {
    enduranceRoll = rollDie(10);
    notes.push(`Electricity resistance ${target.electricityResistance}% reduced ${attack.rawDamage} to ${protectedDamage} damage`);
    if (enduranceRoll > target.endurance) {
      unconsciousRounds = rollDie(10);
      notes.push(`Endurance ${target.endurance}: rolled ${enduranceRoll} — unconscious ${unconsciousRounds} rounds`);
    } else {
      notes.push(`Endurance ${target.endurance}: rolled ${enduranceRoll} — remained conscious`);
    }
  }

  let ongoing: AreaResolution['ongoing'];
  if (attack.kind === 'flamethrower' || attack.kind === 'acid') {
    ongoing = {
      kind: attack.kind === 'acid' ? 'acid' : 'fire',
      persistent: true,
      damageDieCount: 1,
      damageDie: 6,
      damageBonus: 0,
      damageType: 'fire',
    };
    notes.push(ongoing.kind === 'fire'
      ? 'On fire: 1d6/round until a full round is spent rolling to extinguish it'
      : 'Covered in acid: 1d6/round until washed off with an appropriate material');
  }
  if (attack.kind === 'flamethrower' && attack.gmAdjudicatedLanding) {
    notes.push('Miss landing/scatter chosen by GM; target lies in the adjudicated firestream');
  }
  if (attack.kind === 'concussion') notes.push('Concussion ignores DT; DR still applies');

  return {
    targetId: target.id, targetName: target.name, damage: protectedDamage,
    resisted, resistanceRoll, enduranceRoll, unconsciousRounds, ongoing, statuses, notes,
    componentBreakdown, radiationExposure,
  };
}

export function resolveAreaZoneTarget(
  zone: AreaDamageZone,
  target: AreaTarget,
  rollPercent: PercentRoller = () => Math.floor(Math.random() * 100) + 1,
  rollDie: DieRoller = sides => Math.floor(Math.random() * sides) + 1,
  attackContext?: Pick<AreaAttack, 'notes' | 'detonationTimingGuaranteed'>,
): AreaResolution {
  const results = zone.effects.map(effect => resolveAreaTarget({
    kind: effect.kind,
    rawDamage: effect.damageType === 'radiation' ? 0 : effect.rawDamage,
    damageType: effect.damageType === 'radiation' ? 'explosion' : effect.damageType,
    notes: effect.notes,
    ammoIgnoresDT: effect.ammoIgnoresDT,
    ammoDRModifier: effect.ammoDRModifier,
    ...(effect.damageType === 'radiation' ? {
      components: [{
        id: effect.id,
        label: effect.label ?? effect.id,
        type: 'radiation' as const,
        dmgDieCount: 0,
        dmgDie: 0,
        dmgBonus: effect.rawDamage,
      }],
    } : {}),
  }, target, rollPercent, rollDie));
  const first = results[0];
  const notes = [
    ...(attackContext?.notes ?? []),
    ...(attackContext?.detonationTimingGuaranteed ? ['Demolition Expert: set explosive detonates on time.'] : []),
    ...results.flatMap((result, index) =>
      result.notes.map(note => zone.effects[index] ? `${zone.effects[index].id}: ${note}` : note)),
  ];
  if (!results.length) {
    return {
      targetId: target.id,
      targetName: target.name,
      damage: 0,
      resisted: false,
      unconsciousRounds: 0,
      statuses: [],
      notes: ['No damage components are configured for this zone.'],
      zoneId: zone.id,
      zoneLabel: zone.label,
    };
  }
  return {
    targetId: target.id,
    targetName: target.name,
    damage: results.reduce((sum, result) => sum + result.damage, 0),
    resisted: results.every(result => result.resisted),
    resistanceRoll: first?.resistanceRoll,
    enduranceRoll: results.find(result => result.enduranceRoll !== undefined)?.enduranceRoll,
    unconsciousRounds: Math.max(0, ...results.map(result => result.unconsciousRounds)),
    ongoing: results.find(result => result.ongoing)?.ongoing,
    statuses: [...new Set(results.flatMap(result => result.statuses ?? []))],
    notes,
    componentBreakdown: [
      ...zone.effects.map((effect, index) => {
        const label = effect.label ?? (effect.id === 'blast'
          ? 'Blast'
          : effect.id.replace(/[-_]/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase()));
        if (effect.damageType === 'radiation') {
          return `${label}: ${effect.rawDamage} radiation → ${results[index]?.radiationExposure ?? 0} radiation exposure`;
        }
        const protection = effect.kind === 'concussion'
          ? 'DT ignored; explosive DR applies'
          : `${effect.damageType} protection applies`;
        return `${label}: ${effect.rawDamage} raw → ${results[index]?.damage ?? 0} HP (${protection})`;
      }),
      ...results.flatMap(result => result.componentBreakdown ?? []),
    ],
    radiationExposure: results.reduce((sum, result) => sum + (result.radiationExposure ?? 0), 0),
    zoneId: zone.id,
    zoneLabel: zone.label,
  };
}

export function formatAreaResolution(result: AreaResolution): string {
  const parts = [`${result.targetName}: ${result.damage} damage`];
  if (result.directHit) parts.push('direct hit / impact point');
  if (result.zoneLabel) parts.push(result.zoneLabel);
  if (result.vehicleSystemNames?.length) parts.push(`vehicle systems: ${result.vehicleSystemNames.join(', ')}`);
  if (result.resisted) parts.push('resisted');
  if (result.unconsciousRounds > 0) parts.push(`unconscious ${result.unconsciousRounds} rounds`);
  if (result.radiationExposure) parts.push(`${result.radiationExposure} radiation exposure (not yet applied)`);
  if (result.statuses?.length) parts.push(result.statuses.join(', '));
  if (result.ongoing) parts.push(`${result.ongoing.kind} (1d6/round until removed)`);
  if (result.componentBreakdown?.length) parts.push(result.componentBreakdown.join(', '));
  if (result.notes.length) parts.push(result.notes.join('; '));
  return parts.join(' · ');
}

export function countdownStatus(roundsLeft: number, isActive: boolean): { roundsLeft: number; isActive: boolean } {
  if (!isActive) return { roundsLeft: Math.max(0, roundsLeft), isActive: false };
  const next = Math.max(0, roundsLeft - 1);
  return { roundsLeft: next, isActive: next > 0 };
}

export function advanceAreaEffect(effect: TimedAreaEffect): TimedAreaEffect | null {
  if (effect.persistent) return effect.removeAfterTick ? null : effect;
  const roundsLeft = Math.max(0, (effect.roundsLeft ?? 0) - 1);
  return roundsLeft > 0 ? { ...effect, roundsLeft } : null;
}
