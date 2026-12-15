import type {
  Armor,
  CampaignChemTag,
  CampaignRuleTag,
  CampaignRuleTagUsageCounts,
  CampaignStatusDefinition,
  CampaignStatusUsageCounts,
  Character,
  CustomConsumable,
  CustomPerkDefinition,
  CustomPerkGrant,
  CustomRuleCondition,
  CustomRuleEffect,
  CustomRuleEffectKind,
  CustomWeaponMod,
  DamageType,
  RuleAttackMode,
  SkillType,
  Weapon,
} from '../context/types';
import type { Perk as BuiltInPerk } from './perks';
import { calcBaseSkills } from './derived.ts';
import { rebaseSkillValue } from './skillAdvancement.ts';
import { getCharacterRaceTagIds } from './races.ts';
import { CONDITION_DEFINITIONS } from './conditions.ts';
import { getChemProfileChoices, CHEMS, getCampaignChemConditionTagId } from './chems.ts';

export type CustomPerkConditionGroup =
  | 'all'
  | 'eligibility'
  | 'weapon'
  | 'armor'
  | 'attacker-race'
  | 'attacker-trait'
  | 'attacker-status'
  | 'hp'
  | 'attack-mode'
  | 'defender-race'
  | 'defender-trait'
  | 'defender-weapon'
  | 'defender-armor'
  | 'defender-status'
  | 'defender-chem';

/** Whether a saved perk uses a selected condition group. */
export function customPerkHasConditionGroup(
  perk: CustomPerkDefinition,
  group: CustomPerkConditionGroup,
): boolean {
  if (group === 'all') return true;
  const conditions = perk.conditions;
  switch (group) {
    case 'eligibility':
      return !!(perk.requiresRaceTags?.length || perk.excludedRaceTags?.length
        || perk.requiresRace?.length || perk.excludedRaces?.length);
    case 'weapon':
      return !!conditions?.weaponTags?.length;
    case 'armor':
      return !!conditions?.armorTags?.length;
    case 'attacker-race':
      return !!(conditions?.attackerRaceTags?.length || conditions?.attackerRaces?.length);
    case 'attacker-trait':
      return !!conditions?.attackerTraits?.length;
    case 'attacker-status':
      return !!conditions?.statuses?.length;
    case 'hp':
      return conditions?.hpBelowPercent !== undefined;
    case 'attack-mode':
      return !!conditions?.attackModes?.length;
    case 'defender-race':
      return !!(conditions?.defenderRaceTags?.length || conditions?.defenderRaces?.length);
    case 'defender-trait':
      return !!conditions?.defenderTraits?.length;
    case 'defender-weapon':
      return !!conditions?.defenderWeaponTags?.length;
    case 'defender-armor':
      return !!conditions?.defenderArmorTags?.length;
    case 'defender-status':
      return !!conditions?.defenderStatuses?.length;
    case 'defender-chem':
      return !!conditions?.defenderChemTags?.length;
  }
}

/** Counts saved campaign content that references each campaign-defined equipment tag. */
export function countCampaignRuleTagUsage(
  tags: CampaignRuleTag[],
  weapons: Weapon[],
  armor: Armor[],
  weaponMods: CustomWeaponMod[],
  perks: CustomPerkDefinition[],
): Record<string, CampaignRuleTagUsageCounts> {
  const counts = Object.fromEntries(tags.map(tag => [tag.id, {
    weapons: 0,
    armor: 0,
    weaponMods: 0,
    perkConditions: 0,
  }])) as Record<string, CampaignRuleTagUsageCounts>;

  const countItems = (
    items: Array<{ tags?: string[] }>,
    category: 'weapons' | 'armor',
  ) => {
    for (const item of items) {
      for (const tagId of new Set(item.tags ?? [])) {
        if (counts[tagId]) counts[tagId][category] += 1;
      }
    }
  };
  countItems(weapons, 'weapons');
  countItems(armor, 'armor');

  for (const mod of weaponMods) {
    for (const tagId of new Set(mod.appliesToTags ?? [])) {
      if (counts[tagId]) counts[tagId].weaponMods += 1;
    }
  }
  for (const perk of perks) {
    const conditions = perk.conditions;
    const referencedTagIds = [
      ...(conditions?.weaponTags ?? []),
      ...(conditions?.armorTags ?? []),
      ...(conditions?.defenderWeaponTags ?? []),
      ...(conditions?.defenderArmorTags ?? []),
    ];
    for (const tagId of referencedTagIds) {
      if (counts[tagId]) counts[tagId].perkConditions += 1;
    }
  }
  return counts;
}

export interface CampaignRuleTagUsageItems {
  weapons: Pick<Weapon, 'id' | 'name'>[];
  armor: Pick<Armor, 'id' | 'name'>[];
  weaponMods: Pick<CustomWeaponMod, 'id' | 'name'>[];
  perkConditions: Pick<CustomPerkDefinition, 'id' | 'name'>[];
}

/** Lists campaign content that currently references one equipment tag. */
export function getCampaignRuleTagUsageItems(
  tagId: string,
  weapons: readonly Weapon[],
  armor: readonly Armor[],
  weaponMods: readonly CustomWeaponMod[],
  perks: readonly CustomPerkDefinition[],
): CampaignRuleTagUsageItems {
  return {
    weapons: weapons.filter(item => item.tags?.includes(tagId)).map(({ id, name }) => ({ id, name })),
    armor: armor.filter(item => item.tags?.includes(tagId)).map(({ id, name }) => ({ id, name })),
    weaponMods: weaponMods
      .filter(mod => mod.appliesToTags?.includes(tagId))
      .map(({ id, name }) => ({ id, name })),
    perkConditions: perks.filter(perk => [
      ...(perk.conditions?.weaponTags ?? []),
      ...(perk.conditions?.armorTags ?? []),
      ...(perk.conditions?.defenderWeaponTags ?? []),
      ...(perk.conditions?.defenderArmorTags ?? []),
    ].includes(tagId)).map(({ id, name }) => ({ id, name })),
  };
}

/** Counts saved characters and perk definitions that still refer to each campaign status ID. */
export function countCampaignStatusUsage(
  statuses: readonly CampaignStatusDefinition[],
  characters: readonly Character[],
  perks: readonly CustomPerkDefinition[],
): Record<string, CampaignStatusUsageCounts> {
  const counts = Object.fromEntries(statuses.map(status => [status.id, {
    characters: 0,
    perkConditions: 0,
  }])) as Record<string, CampaignStatusUsageCounts>;

  for (const character of characters) {
    for (const statusId of new Set(character.conditions ?? [])) {
      if (counts[statusId]) counts[statusId].characters += 1;
    }
  }
  for (const perk of perks) {
    const referencedStatusIds = new Set([
      ...(perk.conditions?.statuses ?? []),
      ...(perk.conditions?.defenderStatuses ?? []),
    ]);
    for (const statusId of referencedStatusIds) {
      if (counts[statusId]) counts[statusId].perkConditions += 1;
    }
  }
  return counts;
}

/** Returns active saved perk definitions that still reference a campaign status. */
export function getCampaignStatusReferencingPerks(
  statusId: string,
  perks: readonly CustomPerkDefinition[],
): CustomPerkDefinition[] {
  return perks.filter(perk =>
    perk.conditions?.statuses?.includes(statusId)
    || perk.conditions?.defenderStatuses?.includes(statusId));
}

/** Keeps definitions that a requested save would remove while saved references remain. */
export function retainReferencedCampaignStatuses(
  previous: readonly CampaignStatusDefinition[],
  requested: readonly CampaignStatusDefinition[],
  characters: readonly Character[],
  perks: readonly CustomPerkDefinition[],
): CampaignStatusDefinition[] {
  const requestedIds = new Set(requested.map(status => status.id));
  const usage = countCampaignStatusUsage(previous, characters, perks);
  return [
    ...requested,
    ...previous.filter(status =>
      !requestedIds.has(status.id)
      && (usage[status.id]?.characters ?? 0) + (usage[status.id]?.perkConditions ?? 0) > 0),
  ];
}

const BUILT_IN_PERK_EFFECT_LABELS: Partial<Record<keyof NonNullable<BuiltInPerk['combatEffect']>, string>> = {
  toHitBonus: 'to-hit bonus',
  rangedToHitBonus: 'ranged to-hit bonus',
  meleeToHitBonus: 'melee to-hit bonus',
  smallGunsToHitBonus: 'Small Guns to-hit bonus',
  damageBonus: 'damage bonus',
  rangedDamageBonus: 'ranged damage bonus',
  meleeDamageBonus: 'melee damage bonus',
  fireWeaponDamageBonus: 'Fire Weapon damage bonus',
  explosionDamageBonus: 'explosive damage bonus',
  critChanceBonus: 'critical chance bonus',
  critDamageMultiplier: 'critical damage multiplier',
  allHitsAreCrits: 'critical trigger rule',
  ignoreDT: 'DT bypass',
  damageResistBonus: 'damage resistance bonus',
  radiationResistBonus: 'radiation resistance bonus',
  attackAPDiscount: 'attack AP discount',
  maxAPBonus: 'maximum AP bonus',
  bracingTripodRange: 'tripod-range bracing',
  throwingRangeStrengthBonus: 'thrown-weapon range Strength bonus',
  setExplosiveDamageMultiplier: 'set-explosive damage multiplier',
  explosiveDetonationTimingGuaranteed: 'guaranteed explosive timing',
  poisonType: 'carried poison',
  armorClassBonus: 'armor class bonus',
  sequenceBonus: 'Sequence bonus',
  extraMaxHP: 'maximum HP bonus',
  adrenalineRushActive: 'low-HP trigger',
  adrenalineStrBonus: 'low-HP Strength bonus',
  weaponStrReqReduction: 'weapon Strength requirement reduction',
};

/**
 * Converts only effects whose custom-rule equivalent has the same runtime
 * behavior. The remaining effect names are returned for an explicit UI warning.
 */
export function convertBuiltInPerkCombatEffects(perk: BuiltInPerk): {
  effects: CustomRuleEffect[];
  unsupported: string[];
  conditions?: Pick<CustomRuleCondition, 'hpBelowPercent'>;
} {
  const combatEffect = perk.combatEffect;
  const conditions = typeof perk.hpBelowPercent === 'number'
    ? { hpBelowPercent: perk.hpBelowPercent }
    : undefined;
  if (!combatEffect) return {
    effects: [],
    unsupported: [],
    ...(conditions ? { conditions } : {}),
  };

  const effects: CustomRuleEffect[] = [];
  const unsupported: string[] = [];
  const add = (key: keyof typeof combatEffect, kind: CustomRuleEffectKind, value: number) => {
    if (value === 0) return;
    effects.push({
      id: `template-${perk.id}-${String(key)}`,
      kind,
      value,
      perRank: true,
    });
  };

  if (typeof combatEffect.toHitBonus === 'number') add('toHitBonus', 'toHit', combatEffect.toHitBonus);
  if (typeof combatEffect.attackAPDiscount === 'number') {
    add('attackAPDiscount', 'attackApDiscount', combatEffect.attackAPDiscount);
  }
  if (typeof combatEffect.damageResistBonus === 'number') {
    add('damageResistBonus', 'damageResistance', combatEffect.damageResistBonus);
  }
  if (typeof combatEffect.radiationResistBonus === 'number') {
    add('radiationResistBonus', 'radiationResistance', combatEffect.radiationResistBonus);
  }
  if (typeof combatEffect.ignoreDT === 'number') add('ignoreDT', 'ignoreDT', combatEffect.ignoreDT);
  if (typeof combatEffect.armorClassBonus === 'number') {
    add('armorClassBonus', 'armorClass', combatEffect.armorClassBonus);
  }
  if (typeof combatEffect.damageBonus === 'number'
    && perk.id !== 'living_anatomy' && perk.id !== 'glowing_one') {
    add('damageBonus', 'damage', combatEffect.damageBonus);
  }
  if (typeof combatEffect.critChanceBonus === 'number') {
    add('critChanceBonus', 'criticalChance', combatEffect.critChanceBonus);
  }
  if (typeof combatEffect.critDamageMultiplier === 'number') {
    add('critDamageMultiplier', 'criticalDamageMultiplier', combatEffect.critDamageMultiplier);
    if (perk.id === 'better_criticals') unsupported.push('critical limb-damage chance bonus');
  }
  if (combatEffect.allHitsAreCrits) {
    if (perk.id === 'slayer' || perk.id === 'sniper') {
      effects.push({
        id: `template-${perk.id}-criticalOnLuckRoll`,
        kind: 'criticalOnLuckRoll',
        value: 1,
        perRank: false,
      });
    } else if (perk.id === 'gunslinger') {
      effects.push({
        id: `template-${perk.id}-automaticCritical`,
        kind: 'automaticCritical',
        value: 1,
        perRank: false,
      });
    }
  }

  for (const key of Object.keys(combatEffect) as Array<keyof typeof combatEffect>) {
    if (key === 'combatNote' || key === 'toHitBonus' || key === 'attackAPDiscount'
      || key === 'damageResistBonus' || key === 'radiationResistBonus' || key === 'ignoreDT'
      || key === 'armorClassBonus'
      || (key === 'damageBonus' && perk.id !== 'living_anatomy' && perk.id !== 'glowing_one')
      || key === 'critChanceBonus' || key === 'critDamageMultiplier'
      || (key === 'allHitsAreCrits' && ['slayer', 'sniper', 'gunslinger'].includes(perk.id))) continue;
    const value = combatEffect[key];
    if (value === undefined || value === false || value === 0) continue;
    const label = BUILT_IN_PERK_EFFECT_LABELS[key] ?? key;
    if (!unsupported.includes(label)) unsupported.push(label);
  }

  if (!effects.length && !unsupported.length && combatEffect.combatNote?.trim()) {
    unsupported.push(`built-in effect: ${combatEffect.combatNote.trim()}`);
  }

  return { effects, unsupported, ...(conditions ? { conditions } : {}) };
}

export const BUILT_IN_RULE_TAGS: CampaignRuleTag[] = [
  { id: 'unarmed', label: 'Unarmed', appliesTo: 'weapon' },
  { id: 'natural-attack', label: 'Natural Attack', appliesTo: 'weapon' },
  { id: 'melee-weapons', label: 'Melee Weapons', appliesTo: 'weapon' },
  { id: 'small-guns', label: 'Small Guns', appliesTo: 'weapon' },
  { id: 'big-guns', label: 'Big Guns', appliesTo: 'weapon' },
  { id: 'energy-weapons', label: 'Energy Weapons', appliesTo: 'weapon' },
  { id: 'throwing', label: 'Throwing', appliesTo: 'weapon' },
  { id: 'mines-traps', label: 'Mines & Traps', appliesTo: 'weapon' },
  { id: 'pistol', label: 'Pistol', appliesTo: 'weapon' },
  { id: 'revolver', label: 'Revolver', appliesTo: 'weapon' },
  { id: 'shotgun', label: 'Shotgun', appliesTo: 'weapon' },
  { id: 'smg', label: 'Submachine Gun', appliesTo: 'weapon' },
  { id: 'rifle', label: 'Rifle', appliesTo: 'weapon' },
  { id: 'single-shot-rifle', label: 'Single-shot Rifle', appliesTo: 'weapon' },
  { id: 'assault-rifle', label: 'Assault Rifle', appliesTo: 'weapon' },
  { id: 'battle-rifle', label: 'Battle Rifle', appliesTo: 'weapon' },
  { id: 'carbine', label: 'Carbine', appliesTo: 'weapon' },
  { id: 'sniper-rifle', label: 'Sniper Rifle', appliesTo: 'weapon' },
  { id: 'launcher', label: 'Launcher', appliesTo: 'weapon' },
  { id: 'grenade-launcher', label: 'Grenade Launcher', appliesTo: 'weapon' },
  { id: 'missile-rocket-launcher', label: 'Missile/Rocket Launcher', appliesTo: 'weapon' },
  { id: 'mortar', label: 'Mortar', appliesTo: 'weapon' },
  { id: 'cannon', label: 'Cannon', appliesTo: 'weapon' },
  { id: 'flamethrower', label: 'Flamethrower', appliesTo: 'weapon' },
  { id: 'bow', label: 'Bow', appliesTo: 'weapon' },
  { id: 'crossbow', label: 'Crossbow', appliesTo: 'weapon' },
  { id: 'blowgun', label: 'Blowgun', appliesTo: 'weapon' },
  { id: 'sling', label: 'Sling', appliesTo: 'weapon' },
  { id: 'heavy-weapon', label: 'Heavy Weapon', appliesTo: 'weapon' },
  { id: 'energy-pistol', label: 'Energy Pistol', appliesTo: 'weapon' },
  { id: 'energy-rifle', label: 'Energy Rifle', appliesTo: 'weapon' },
  { id: 'ranged', label: 'Ranged', appliesTo: 'weapon' },
  { id: 'one-handed', label: 'One-handed', appliesTo: 'weapon' },
  { id: 'two-handed', label: 'Two-handed', appliesTo: 'weapon' },
  { id: 'one-handed-ranged', label: 'One-handed Ranged', appliesTo: 'weapon' },
  { id: 'fire-weapon', label: 'Fire Weapon', appliesTo: 'weapon' },
  { id: 'claw', label: 'Claw', appliesTo: 'weapon' },
  { id: 'burst-capable', label: 'Burst-capable', appliesTo: 'weapon' },
  { id: 'explosive', label: 'Explosive', appliesTo: 'weapon' },
  { id: 'grenade', label: 'Grenade', appliesTo: 'weapon' },
  { id: 'mine', label: 'Mine', appliesTo: 'weapon' },
  { id: 'trap', label: 'Trap', appliesTo: 'weapon' },
  { id: 'armor', label: 'Armor', appliesTo: 'armor' },
  { id: 'body-armor', label: 'Body Armor', appliesTo: 'armor' },
  { id: 'power-armor', label: 'Power Armor', appliesTo: 'armor' },
  { id: 'combat-armor', label: 'Combat Armor', appliesTo: 'armor' },
  { id: 'leather-armor', label: 'Leather Armor', appliesTo: 'armor' },
  { id: 'metal-armor', label: 'Metal Armor', appliesTo: 'armor' },
  { id: 'chitin-armor', label: 'Chitin Armor', appliesTo: 'armor' },
  { id: 'environmental-armor', label: 'Environmental Armor', appliesTo: 'armor' },
  { id: 'clothing', label: 'Clothing', appliesTo: 'armor' },
  { id: 'helmet', label: 'Helmet', appliesTo: 'armor' },
  { id: 'radiation-suit', label: 'Radiation Suit', appliesTo: 'armor' },
];

export function getSelectableWeaponTags(
  campaignTags: readonly CampaignRuleTag[],
  selectedTagIds: readonly string[] = [],
  retainedLabels: Readonly<Record<string, string>> = {},
): CampaignRuleTag[] {
  const tags = new Map<string, CampaignRuleTag>();
  const isWeaponTag = (tag: CampaignRuleTag) => tag.appliesTo === 'weapon' || tag.appliesTo === 'both';

  for (const tag of BUILT_IN_RULE_TAGS) {
    if (isWeaponTag(tag)) tags.set(tag.id, tag);
  }
  for (const tag of campaignTags) {
    if (isWeaponTag(tag) && !tag.retired && !tags.has(tag.id)) tags.set(tag.id, tag);
  }
  for (const tagId of selectedTagIds) {
    if (tags.has(tagId)) continue;
    const retired = campaignTags.find(tag => tag.id === tagId && isWeaponTag(tag));
    tags.set(tagId, retired ?? {
      id: tagId, label: retainedLabels[tagId] ?? tagId, appliesTo: 'weapon', retired: true,
    });
  }

  return [...tags.values()];
}

export function getSelectableArmorTags(
  campaignTags: readonly CampaignRuleTag[],
  selectedTagIds: readonly string[] = [],
  retainedLabels: Readonly<Record<string, string>> = {},
): CampaignRuleTag[] {
  const tags = new Map<string, CampaignRuleTag>();
  const isArmorTag = (tag: CampaignRuleTag) => tag.appliesTo === 'armor' || tag.appliesTo === 'both';

  for (const tag of BUILT_IN_RULE_TAGS) {
    if (isArmorTag(tag)) tags.set(tag.id, tag);
  }
  for (const tag of campaignTags) {
    if (isArmorTag(tag) && !tag.retired && !tags.has(tag.id)) tags.set(tag.id, tag);
  }
  for (const tagId of selectedTagIds) {
    if (tags.has(tagId)) continue;
    const retired = campaignTags.find(tag => tag.id === tagId && isArmorTag(tag));
    tags.set(tagId, retired ?? {
      id: tagId, label: retainedLabels[tagId] ?? tagId, appliesTo: 'armor', retired: true,
    });
  }

  return [...tags.values()];
}

export function getCampaignRuleTagDisplayLabel(
  tagId: string,
  campaignTags: readonly CampaignRuleTag[] = [],
  retainedLabels: Readonly<Record<string, string>> = {},
): string {
  const builtIn = BUILT_IN_RULE_TAGS.find(tag => tag.id === tagId);
  if (builtIn) return builtIn.label;

  const campaignTag = campaignTags.find(tag => tag.id === tagId);
  if (!campaignTag) return `${retainedLabels[tagId] ?? tagId} · RETIRED`;
  return campaignTag.retired ? `${campaignTag.label} · RETIRED` : campaignTag.label;
}

export function getCampaignRuleTagDisplayLabels(
  selectedTagIds: readonly string[] = [],
  campaignTags: readonly CampaignRuleTag[] = [],
  retainedLabels: Readonly<Record<string, string>> = {},
): string[] {
  return [...new Set(selectedTagIds)].map(tagId =>
    getCampaignRuleTagDisplayLabel(tagId, campaignTags, retainedLabels));
}

/** Keep labels only for selected references, preferring live definitions over snapshots. */
export function snapshotSelectedRuleTagLabels(
  selectedTagIds: readonly string[] = [],
  retainedLabels: Readonly<Record<string, string>> = {},
  ...tagSets: readonly CampaignRuleTag[][]
): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const tagId of selectedTagIds) {
    const label = tagSets.map(tags => tags.find(tag => tag.id === tagId)?.label)
      .find((value): value is string => !!value?.trim()) ?? retainedLabels[tagId];
    if (label?.trim()) labels[tagId] = label;
  }
  return labels;
}

/** Recover display-only labels for legacy gear from unambiguous saved rule references. */
export function recoverMissingCustomGearTagLabels<TWeapon extends Weapon, TArmor extends Armor>(
  weapons: readonly TWeapon[],
  armor: readonly TArmor[],
  weaponMods: readonly CustomWeaponMod[] = [],
  perks: readonly CustomPerkDefinition[] = [],
  deletedPerks: readonly CustomPerkDefinition[] = [],
  campaignTags: readonly CampaignRuleTag[] = [],
): { weapons: TWeapon[]; armor: TArmor[] } {
  const weaponLabels = new Map<string, Set<string>>();
  const armorLabels = new Map<string, Set<string>>();
  const definedTagIds = new Set([
    ...BUILT_IN_RULE_TAGS.map(tag => tag.id),
    ...campaignTags.map(tag => tag.id),
  ]);
  const collect = (
    candidates: Map<string, Set<string>>,
    selectedIds: readonly string[] | undefined,
    labels: Readonly<Record<string, string>> | undefined,
  ) => {
    for (const tagId of new Set(selectedIds ?? [])) {
      const label = labels?.[tagId];
      if (typeof label !== 'string' || !label.trim()) continue;
      const matches = candidates.get(tagId) ?? new Set<string>();
      matches.add(label);
      candidates.set(tagId, matches);
    }
  };

  for (const mod of weaponMods) {
    collect(weaponLabels, mod.appliesToTags, mod.appliesToTagLabels);
  }
  for (const perk of [...perks, ...deletedPerks]) {
    const conditions = perk.conditions;
    if (!conditions) continue;
    collect(weaponLabels, conditions.weaponTags, conditions.weaponTagLabels);
    collect(weaponLabels, conditions.defenderWeaponTags, conditions.defenderWeaponTagLabels);
    collect(armorLabels, conditions.armorTags, conditions.armorTagLabels);
    collect(armorLabels, conditions.defenderArmorTags, conditions.defenderArmorTagLabels);
  }

  const recover = <T extends Weapon | Armor>(
    gear: readonly T[],
    candidates: ReadonlyMap<string, Set<string>>,
  ): T[] => gear.map(item => {
    const tagIds = new Set(item.tags ?? []);
    if (!tagIds.size) return item;
    const labels = { ...(item.tagLabels ?? {}) };
    let recovered = false;
    for (const tagId of tagIds) {
      if (definedTagIds.has(tagId)) continue;
      if (typeof labels[tagId] === 'string' && labels[tagId].trim()) continue;
      const matches = candidates.get(tagId);
      if (matches?.size !== 1) continue;
      labels[tagId] = [...matches][0];
      recovered = true;
    }
    return recovered ? { ...item, tagLabels: labels } : item;
  });

  return {
    weapons: recover(weapons, weaponLabels) as TWeapon[],
    armor: recover(armor, armorLabels) as TArmor[],
  };
}

/** Avoid assigning a new tag the identity of a missing, still-referenced tag. */
export function getUniqueCampaignRuleTagId(
  baseId: string,
  campaignTags: readonly CampaignRuleTag[],
  referencedTagIds: ReadonlySet<string>,
): string {
  const isInUse = (id: string) => campaignTags.some(tag => tag.id === id) || referencedTagIds.has(id);
  if (!isInUse(baseId)) return baseId;
  let suffix = 2;
  let candidate = `${baseId}-custom-${suffix}`;
  while (isInUse(candidate)) {
    suffix += 1;
    candidate = `${baseId}-custom-${suffix}`;
  }
  return candidate;
}

export function normalizeRuleTag(value: string): string {
  return value.trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function parseRuleTagList(value: string): string[] {
  return [...new Set(value.split(',').map(normalizeRuleTag).filter(Boolean))];
}

export function getSelectablePerkStatuses(
  selectedStatuses: readonly string[] = [],
  campaignStatuses: readonly CampaignStatusDefinition[] = [],
): { id: string; label: string }[] {
  const statuses = new Map<string, { id: string; label: string }>([
    ...CONDITION_DEFINITIONS.map(condition => [condition.id, { id: condition.id, label: condition.name }] as const),
    ...campaignStatuses.filter(status => !status.retired)
      .map(status => [status.id, { id: status.id, label: status.name }] as const),
    ['standing', { id: 'standing', label: 'Standing' }],
    ['crouching', { id: 'crouching', label: 'Crouching' }],
    ['prone', { id: 'prone', label: 'Prone' }],
    ['unconscious', { id: 'unconscious', label: 'Unconscious' }],
    ['on-fire', { id: 'on-fire', label: 'On fire' }],
    ['in-acid', { id: 'in-acid', label: 'Covered in acid' }],
    ['poisoned', { id: 'poisoned', label: 'Poisoned' }],
  ]);
  for (const status of selectedStatuses) {
    if (!status || statuses.has(status)) continue;
    const retainedStatus = campaignStatuses.find(candidate => candidate.id === status);
    statuses.set(status, { id: status, label: retainedStatus?.name ?? status });
  }
  return [...statuses.values()];
}

export function getSelectableChemTags(
  selectedTags: readonly string[] = [],
  campaignChemTags: readonly CampaignChemTag[] = [],
  customChemProfiles: readonly CustomConsumable[] = [],
  retainedLabels: Readonly<Record<string, string>> = {},
): { id: string; label: string }[] {
  const tags = new Map<string, { id: string; label: string }>([
    ['chem', { id: 'chem', label: 'Any active chem' }],
  ]);
  for (const chem of getChemProfileChoices(customChemProfiles)) {
    const chemTag = normalizeRuleTag(`chem-${chem.id}`);
    tags.set(chemTag, { id: chemTag, label: chem.name });
    const builtInChem = CHEMS.find(profile => profile.id === chem.id);
    for (const tag of builtInChem?.tags ?? []) {
      const id = normalizeRuleTag(tag);
      if (id && !tags.has(id)) tags.set(id, { id, label: tag });
    }
  }
  for (const tag of campaignChemTags) {
    const id = getCampaignChemConditionTagId(tag.id);
    if (tag.retired && !selectedTags.includes(id)) continue;
    if (id) tags.set(id, { id, label: tag.retired ? `${tag.label} · RETIRED` : tag.label });
  }
  for (const tag of selectedTags) {
    if (tag && !tags.has(tag)) tags.set(tag, { id: tag, label: retainedLabels[tag] ?? tag });
  }
  return [...tags.values()];
}

/** Preserve the last-known campaign chem-tag label for each selected condition reference. */
export function snapshotSelectedChemTagLabels(
  selectedTagIds: readonly string[] = [],
  retainedLabels: Readonly<Record<string, string>> = {},
  campaignChemTags: readonly CampaignChemTag[] = [],
): Record<string, string> {
  const labels: Record<string, string> = {};
  for (const tagId of selectedTagIds) {
    const campaignTag = campaignChemTags.find(tag =>
      getCampaignChemConditionTagId(tag.id) === tagId);
    const label = campaignTag?.label ?? retainedLabels[tagId];
    if (label?.trim()) labels[tagId] = label;
  }
  return labels;
}

function characterRuleStatusTags(character: Character): Set<string> {
  const tags = new Set((character.conditions ?? []).map(normalizeRuleTag));
  for (const addiction of character.addictions ?? []) {
    tags.add(normalizeRuleTag(addiction.stage));
  }
  if (character.position) tags.add(normalizeRuleTag(character.position));
  if (character.isKnockedOut) tags.add('unconscious');
  for (const effect of character.effects ?? []) {
    if (!effect.isActive) continue;
    if (effect.poisonType) tags.add('poisoned');
    for (const tag of effect.tags ?? []) tags.add(normalizeRuleTag(tag));
  }
  for (const effect of character.areaEffects ?? []) {
    if (effect.kind === 'fire') tags.add('on-fire');
    if (effect.kind === 'acid') tags.add('in-acid');
  }
  return tags;
}

function characterHasRuleStatus(character: Character, statusId: string): boolean {
  // Campaign status IDs are opaque stable identifiers, not display labels.
  // Match them exactly so a rename (or a case-only ID difference) cannot
  // change which saved perk condition applies.
  if (statusId.startsWith('custom-status-')) {
    return (character.conditions ?? []).includes(statusId);
  }
  return characterRuleStatusTags(character).has(normalizeRuleTag(statusId));
}

function characterChemTags(
  character: Character,
  campaignChemTags: readonly CampaignChemTag[] = [],
): Set<string> {
  const tags = new Set<string>();
  for (const effect of character.effects ?? []) {
    if (!effect.isActive || effect.kind !== 'chem') continue;
    tags.add('chem');
    if (effect.chemId) {
      tags.add(normalizeRuleTag(`chem-${effect.chemId}`));
      const profile = CHEMS.find(chem => chem.id === effect.chemId);
      for (const tag of profile?.tags ?? []) tags.add(normalizeRuleTag(tag));
      for (const tag of campaignChemTags) {
        if (tag.chemIds.includes(effect.chemId)) {
          tags.add(normalizeRuleTag(getCampaignChemConditionTagId(tag.id)));
        }
      }
    }
    for (const tag of effect.tags ?? []) tags.add(normalizeRuleTag(tag));
  }
  return tags;
}

export function inferWeaponHands(weapon: Weapon): 1 | 2 {
  if (weapon.hands === 1 || weapon.hands === 2) return weapon.hands;
  if (weapon.category === 'natural' || weapon.category === 'unarmed') return 1;
  if (weapon.category === 'bigGuns') return 2;
  if (weapon.minStr >= 6) return 2;
  return 1;
}

export function inferWeaponTags(weapon: Weapon): string[] {
  const categoryTag: Record<Weapon['category'], string> = {
    unarmed: 'unarmed',
    natural: 'natural-attack',
    meleeWeapons: 'melee-weapons',
    smallGuns: 'small-guns',
    bigGuns: 'big-guns',
    energyWeapons: 'energy-weapons',
    throwing: 'throwing',
    minesTraps: 'mines-traps',
  };
  const tags = new Set<string>([normalizeRuleTag(weapon.skill), categoryTag[weapon.category]]);
  const name = weapon.name.toLowerCase();
  const id = weapon.id.toLowerCase();
  const category = weapon.category;
  const authoredTags = new Set((weapon.tags ?? []).map(normalizeRuleTag));
  const rangedByCategory = ['smallGuns', 'bigGuns', 'energyWeapons', 'throwing'].includes(category);
  const isRangedWeapon = weapon.attackDelivery
    ? weapon.attackDelivery === 'ranged'
    : rangedByCategory || ['ranged', 'one-handed-ranged', 'small-guns', 'big-guns', 'energy-weapons', 'throwing']
      .some(tag => authoredTags.has(tag));
  const hands = inferWeaponHands(weapon);

  if (category === 'natural') tags.add('unarmed');
  if (category === 'bigGuns') tags.add('heavy-weapon');
  // Retain the old broad condition tag for campaign perks already saved with "traps".
  if (category === 'minesTraps') tags.add('traps');

  if (category === 'unarmed') tags.add('unarmed');
  if (category === 'meleeWeapons') tags.add('melee-weapons');
  if (category === 'throwing') tags.add('throwing');
  if (isRangedWeapon) tags.add('ranged');
  if (hands === 1) tags.add('one-handed');
  if (hands === 2) tags.add('two-handed');
  if (isRangedWeapon && hands === 1) tags.add('one-handed-ranged');
  if (weapon.damageType === 'fire') tags.add('fire-weapon');
  if (category === 'natural' || category === 'unarmed' || category === 'meleeWeapons') {
    if (/claw/.test(name) || /claw/.test(id)) tags.add('claw');
  }
  if (category === 'minesTraps') {
    if (/mine/.test(id) || /\bmine\b/.test(name)) tags.add('mine');
    else tags.add('trap');
  }
  if (weapon.burstLimit > 1) tags.add('burst-capable');

  if (/shotgun|12[- ]?guage|12[- ]?gauge/.test(name)) tags.add('shotgun');
  if (/\bsmg\b|submachine|machine pistol/.test(name)
    || ['sten_gun', 'mp_38', 'handk_mp_5', 'm3a1_grease_gun_smg', 'walther_mpl', 'handk_p90c'].includes(id)) {
    tags.add('smg');
  }
  if (/revolver/.test(name)) {
    tags.add('revolver');
    tags.add('pistol');
  }
  if (/pistol|sidearm/.test(name) || id === 'calico_m_950') {
    tags.add(category === 'energyWeapons' ? 'energy-pistol' : 'pistol');
  }
  const isKnownRifle = /rifle|carbine|battle rifle/.test(name)
    || ['ruger_ac556f', 'ak_74', 'm16a2', 'steyr_aug', 'xl70e3', 'handk_g11_e', 'svd_4000'].includes(id);
  if (isKnownRifle) tags.add('rifle');
  if (/carbine/.test(name)) tags.add('carbine');
  if (/battle rifle/.test(name) || ['m14', 'fn_fal'].includes(id)) tags.add('battle-rifle');
  if (/assault/.test(name) || [
    'ruger_ac556f', 'ak_74', 'm16a2', 'steyr_aug', 'xl70e3', 'handk_g11_e',
  ].includes(id)) tags.add('assault-rifle');
  if (/sniper|marksman/.test(name) || id === 'svd_4000') tags.add('sniper-rifle');
  if (category === 'energyWeapons' && isKnownRifle) tags.add('energy-rifle');
  if (/single[- ]?shot|bolt[- ]?action|lever[- ]?action/.test(name)) {
    tags.add('single-shot-rifle');
  }

  const isGrenadeLauncher = /grenade (launcher|rifle)/.test(name)
    || ['m203', 'mk_19_personal_artillery_device', 'bg_1_grenade_launcher', 'ags_17_grenade_launcher'].includes(id);
  const isMissileRocketLauncher = /missile|rocket/.test(name) || id === 'vehicle_152mm_shillelagh';
  const isMortar = /mortar/.test(name);
  if (isGrenadeLauncher || isMissileRocketLauncher || isMortar || /launcher/.test(name)) tags.add('launcher');
  if (isGrenadeLauncher) tags.add('grenade-launcher');
  if (isMissileRocketLauncher) tags.add('missile-rocket-launcher');
  if (isMortar) tags.add('mortar');
  if (/cannon/.test(name) || /\d+mm gun/.test(name)) {
    tags.add('cannon');
    tags.add('heavy-weapon');
  }
  if (/gatling/.test(name)) tags.add('heavy-weapon');
  if (/flamethrower|flamer/.test(name)) tags.add('flamethrower');
  if (/bow/.test(name)) tags.add('bow');
  if (/crossbow/.test(name)) tags.add('crossbow');
  if (/blowgun/.test(name)) tags.add('blowgun');
  if (/sling/.test(name)) tags.add('sling');
  if (category === 'throwing' && /grenade/.test(name)) tags.add('grenade');
  if (category === 'minesTraps') {
    if (tags.has('mine')) tags.add('explosive');
    if (tags.has('trap') && /explosive|claymore/.test(name)) tags.add('explosive');
  } else if (weapon.damageType === 'explosion' || /explosive/.test(name)) {
    tags.add('explosive');
  }
  return [...new Set([...(weapon.tags ?? []).map(normalizeRuleTag), ...tags])];
}

export function inferArmorTags(armor: Armor): string[] {
  const tags = new Set<string>(['armor']);
  if (armor.slot === 'helmet') tags.add('helmet');
  else if (armor.id !== 'clothing') tags.add('body-armor');
  const name = armor.name.toLowerCase();
  if (/power armor|powered armor|power armour/.test(name)) tags.add('power-armor');
  if (/combat (armor|armour|helmet)/.test(name)) tags.add('combat-armor');
  if (/radiation|hazmat/.test(name)) tags.add('radiation-suit');
  if (/environmental/.test(name)) tags.add('environmental-armor');
  if (/leather/.test(name)) tags.add('leather-armor');
  if (/metal/.test(name)) tags.add('metal-armor');
  if (/chitin/.test(name)) tags.add('chitin-armor');
  if (armor.id === 'clothing') tags.add('clothing');
  return [...new Set([...(armor.tags ?? []).map(normalizeRuleTag), ...tags])];
}

export function weaponMatchesTags(weapon: Weapon | null | undefined, required: string[] = []): boolean {
  if (required.length === 0) return true;
  if (!weapon) return false;
  const available = new Set(inferWeaponTags(weapon));
  return required.some(tag => available.has(normalizeRuleTag(tag)));
}

export function armorMatchesTags(armor: Armor[], required: string[] = []): boolean {
  if (required.length === 0) return true;
  const available = new Set(armor.flatMap(inferArmorTags));
  return required.some(tag => available.has(normalizeRuleTag(tag)));
}

export function customRuleConditionMatches(
  character: Character,
  weapon: Weapon | null | undefined,
  wornArmor: Armor[],
  mode: RuleAttackMode | null,
  condition?: CustomRuleCondition,
  defenderContext?: {
    character: Character | null | undefined;
    weapon?: Weapon | null;
    weapons?: Weapon[];
    armor?: Armor[];
    campaignChemTags?: readonly CampaignChemTag[];
  },
): boolean {
  if (!condition) return true;
  // Each selected group yields one result; matchMode decides how they combine.
  const results: boolean[] = [];
  const group = (selected: boolean, matches: () => boolean) => {
    if (selected) results.push(matches());
  };
  group(condition.hpBelowPercent !== undefined, () =>
    character.maxHp > 0
    && character.currentHp < character.maxHp * (condition.hpBelowPercent ?? 0) / 100);
  group(!!condition.weaponTags?.length, () => weaponMatchesTags(weapon, condition.weaponTags));
  group(!!condition.armorTags?.length, () => armorMatchesTags(wornArmor, condition.armorTags));
  group(!!condition.attackModes?.length, () =>
    !!mode && !!condition.attackModes?.includes(mode));
  group(!!condition.statuses?.length, () =>
    !!condition.statuses?.some(status => characterHasRuleStatus(character, status)));
  group(!!condition.attackerRaces?.length, () =>
    !!condition.attackerRaces?.some(race => race === character.race));
  group(!!condition.attackerRaceTags?.length, () => {
    const raceTags = new Set(getCharacterRaceTagIds(character));
    return !!condition.attackerRaceTags?.some(tag => raceTags.has(tag));
  });
  group(!!condition.attackerTraits?.length, () => {
    const traits = new Set(character.traits ?? []);
    return !!condition.attackerTraits?.some(trait => traits.has(trait));
  });
  const defender = defenderContext?.character;
  group(!!condition.defenderRaces?.length, () =>
    !!defender && !!condition.defenderRaces?.includes(defender.race));
  group(!!condition.defenderRaceTags?.length, () => {
    const raceTags = new Set(defender ? getCharacterRaceTagIds(defender) : []);
    return !!condition.defenderRaceTags?.some(tag => raceTags.has(tag));
  });
  group(!!condition.defenderTraits?.length, () => {
    const traits = new Set(defender?.traits ?? []);
    return !!condition.defenderTraits?.some(trait => traits.has(trait));
  });
  group(!!condition.defenderWeaponTags?.length, () => {
    const defenderWeapons = [
      ...(defenderContext?.weapons ?? []),
      ...(defenderContext?.weapon ? [defenderContext.weapon] : []),
    ];
    return defenderWeapons.some(candidate => weaponMatchesTags(candidate, condition.defenderWeaponTags));
  });
  group(!!condition.defenderArmorTags?.length, () =>
    armorMatchesTags(defenderContext?.armor ?? [], condition.defenderArmorTags));
  group(!!condition.defenderStatuses?.length, () =>
    !!defender && !!condition.defenderStatuses?.some(status => characterHasRuleStatus(defender, status)));
  group(!!condition.defenderChemTags?.length, () => {
    const active = new Set(defender
      ? characterChemTags(defender, defenderContext?.campaignChemTags)
      : []);
    return !!condition.defenderChemTags?.some(tag => active.has(normalizeRuleTag(tag)));
  });
  if (!results.length) return true;
  return condition.matchMode === 'any' ? results.some(Boolean) : results.every(Boolean);
}

export interface CustomDamageComponent {
  id: string;
  label: string;
  type: DamageType | 'radiation';
  dmgDieCount: number;
  dmgDie: number;
  dmgBonus: number;
}

export interface CustomWeaponModTotals {
  toHit: number;
  damage: number;
  range: number;
  apDiscount: number;
  ignoreDT: number;
  reloadApOverride?: number;
  magazineMult: number;
  damageComponents: CustomDamageComponent[];
}

export function computeCustomWeaponModEffects(
  modIds: string[],
  definitions: CustomWeaponMod[],
  weapon?: Weapon | null,
): CustomWeaponModTotals {
  const result: CustomWeaponModTotals = {
    toHit: 0, damage: 0, range: 0, apDiscount: 0, ignoreDT: 0, magazineMult: 1, damageComponents: [],
  };
  for (const mod of definitions) {
    // Tag retirement limits new selections only; existing references keep matching by stable tag ID.
    if (!modIds.includes(mod.id) || !mod.programmatic
      || (mod.appliesToTags?.length && !weaponMatchesTags(weapon, mod.appliesToTags))) continue;
    for (const effect of mod.effects) {
      switch (effect.kind) {
        case 'toHit': result.toHit += effect.value; break;
        case 'range': result.range += effect.value; break;
        case 'damage':
        case 'radiationExposure':
          result.damageComponents.push({
            id: `${mod.id}-${effect.id}`,
            label: `${mod.name}${effect.description ? ` · ${effect.description}` : ''}`,
            type: effect.kind === 'radiationExposure' ? 'radiation' : (effect.damageType ?? 'normal'),
            dmgDieCount: Math.max(0, Math.floor(effect.diceCount ?? 0)),
            dmgDie: Math.max(0, Math.floor(effect.dieSides ?? 0)),
            dmgBonus: effect.value,
          });
          break;
        case 'attackApDiscount': result.apDiscount += effect.value; break;
        case 'ignoreDT': result.ignoreDT += effect.value; break;
        case 'reloadAp': result.reloadApOverride = effect.value; break;
        case 'magazineMultiplier':
          if (effect.value > 0) result.magazineMult *= effect.value;
          break;
        default: break;
      }
    }
  }
  return result;
}

export interface CustomPerkTotals {
  toHit: number;
  damage: number;
  apDiscount: number;
  range: number;
  armorClass: number;
  maxAP: number;
  maxHP: number;
  ignoreDT: number;
  damageComponents: CustomDamageComponent[];
  damageResistance: Partial<Record<DamageType, number>>;
  radiationResistance: number;
  poisonResistance: number;
  criticalChanceBonus: number;
  criticalChanceContributions: Array<{
    perkId: string;
    perkName: string;
    value: number;
  }>;
  criticalDamageMultiplier: number;
  criticalOnLuckRoll: boolean;
  automaticCritical: boolean;
  skillBonuses: Partial<Record<SkillType, number>>;
  skillBonusContributions: Array<{
    perkId: string;
    perkName: string;
    skill: SkillType;
    value: number;
  }>;
  specialBonuses: Partial<Record<string, number>>;
}

export type CustomCriticalEffectKind =
  | 'criticalChance'
  | 'criticalDamageMultiplier'
  | 'criticalOnLuckRoll'
  | 'automaticCritical';

export interface CustomCriticalEffectSummary {
  id: string;
  perkName: string;
  kind: CustomCriticalEffectKind;
  value: number;
  conditional: boolean;
  activeForCharacter: boolean;
  conditions: string[];
}

export interface CustomCriticalSummary {
  alwaysActiveChanceBonus: number;
  effects: CustomCriticalEffectSummary[];
}

function readableRuleConditionValue(value: string): string {
  return value.replace(/[-_]+/g, ' ');
}

export function customCriticalConditionLabels(condition: CustomRuleCondition | undefined): string[] {
  if (!condition) return [];
  const labels: string[] = [];
  const tagLabels = (ids: string[], savedLabels?: Record<string, string>) =>
    ids.map(id => savedLabels?.[id] ?? readableRuleConditionValue(id)).join(' or ');
  const appendTags = (ids: string[] | undefined, savedLabels: Record<string, string> | undefined, label: string) => {
    if (ids?.length) labels.push(`${label} ${tagLabels(ids, savedLabels)}`);
  };
  appendTags(condition.weaponTags, condition.weaponTagLabels, 'with weapons tagged');
  appendTags(condition.armorTags, condition.armorTagLabels, 'while wearing armor tagged');
  if (condition.attackModes?.length) {
    labels.push(`during ${condition.attackModes.map(mode => mode === 'single' ? 'single-shot' : mode).join(' or ')} attacks`);
  }
  if (condition.hpBelowPercent !== undefined) labels.push(`below ${condition.hpBelowPercent}% HP`);
  if (condition.statuses?.length) {
    labels.push(`while affected by ${condition.statuses.map(readableRuleConditionValue).join(' or ')}`);
  }
  if (condition.attackerRaces?.length) {
    labels.push(`as ${condition.attackerRaces.map(readableRuleConditionValue).join(' or ')}`);
  }
  if (condition.attackerRaceTags?.length) {
    labels.push(`with race tags ${condition.attackerRaceTags.map(readableRuleConditionValue).join(' or ')}`);
  }
  if (condition.attackerTraits?.length) {
    labels.push(`with ${condition.attackerTraits.map(readableRuleConditionValue).join(' or ')}`);
  }
  if (condition.defenderRaces?.length) {
    labels.push(`against ${condition.defenderRaces.map(readableRuleConditionValue).join(' or ')}`);
  }
  if (condition.defenderRaceTags?.length) {
    labels.push(`against targets with race tags ${condition.defenderRaceTags.map(readableRuleConditionValue).join(' or ')}`);
  }
  if (condition.defenderTraits?.length) {
    labels.push(`against targets with ${condition.defenderTraits.map(readableRuleConditionValue).join(' or ')}`);
  }
  appendTags(condition.defenderWeaponTags, condition.defenderWeaponTagLabels, 'against targets wielding weapons tagged');
  appendTags(condition.defenderArmorTags, condition.defenderArmorTagLabels, 'against targets wearing armor tagged');
  if (condition.defenderStatuses?.length) {
    labels.push(`against targets affected by ${condition.defenderStatuses.map(readableRuleConditionValue).join(' or ')}`);
  }
  appendTags(condition.defenderChemTags, condition.defenderChemTagLabels, 'against targets affected by chems tagged');
  return labels;
}

/**
 * Summarize owned custom critical effects for the character sheet. Character
 * state conditions are checked against the current character; weapon, mode,
 * and defender conditions remain explicitly conditional because a sheet has
 * no single attack context.
 */
export function summarizeCustomCriticalEffects(
  character: Character | null | undefined,
  definitions: CustomPerkDefinition[],
  wornArmor: Armor[] = [],
): CustomCriticalSummary {
  const result: CustomCriticalSummary = { alwaysActiveChanceBonus: 0, effects: [] };
  if (!character) return result;

  const definitionById = new Map(definitions.map(definition => [definition.id, definition]));
  for (const owned of character.perks ?? []) {
    const perk = definitionById.get(owned.perkId);
    if (!perk?.programmatic) continue;

    const condition = perk.conditions;
    const {
      weaponTags: _weaponTags,
      attackModes: _attackModes,
      defenderRaces: _defenderRaces,
      defenderRaceTags: _defenderRaceTags,
      defenderTraits: _defenderTraits,
      defenderWeaponTags: _defenderWeaponTags,
      defenderArmorTags: _defenderArmorTags,
      defenderStatuses: _defenderStatuses,
      defenderChemTags: _defenderChemTags,
      ...characterConditions
    } = condition ?? {};
    const activeForCharacter = condition?.matchMode !== "any" && customRuleConditionMatches(
      character, undefined, wornArmor, null, characterConditions,
    );
    const conditions = customCriticalConditionLabels(condition);
    const conditional = conditions.length > 0;
    const hasAttackContextCondition = !!(
      condition?.weaponTags?.length
      || condition?.attackModes?.length
      || condition?.defenderRaces?.length
      || condition?.defenderRaceTags?.length
      || condition?.defenderTraits?.length
      || condition?.defenderWeaponTags?.length
      || condition?.defenderArmorTags?.length
      || condition?.defenderStatuses?.length
      || condition?.defenderChemTags?.length
    );

    for (const effect of perk.effects) {
      if (effect.application === 'oneTime'
        || !(['criticalChance', 'criticalDamageMultiplier', 'criticalOnLuckRoll', 'automaticCritical'] as string[]).includes(effect.kind)) continue;
      if (!activeForCharacter && !conditional) continue;

      const multiplier = effect.perRank === false ? 1 : Math.max(1, owned.rank);
      let value = effect.value * multiplier;
      if (effect.kind === 'criticalDamageMultiplier') {
        if (effect.value <= 0) continue;
        value = effect.value ** multiplier;
      }
      if ((effect.kind === 'criticalOnLuckRoll' || effect.kind === 'automaticCritical') && effect.value <= 0) continue;

      const summary: CustomCriticalEffectSummary = {
        id: `${perk.id}-${effect.id}`,
        perkName: perk.name,
        kind: effect.kind as CustomCriticalEffectKind,
        value,
        conditional,
        activeForCharacter,
        conditions,
      };
      result.effects.push(summary);
      if (effect.kind === 'criticalChance' && activeForCharacter && !hasAttackContextCondition && !conditional) {
        result.alwaysActiveChanceBonus += value;
      }
    }
  }
  return result;
}

function applyCustomPerkGrant(character: Character, grant: CustomPerkGrant, direction: 1 | -1): Character {
  const amount = grant.amount * direction;
  // Keep these outside purchased skill values so they never affect refunds or tag locks.
  if (grant.kind === 'skillBonus') return character;
  if (grant.kind === 'specialBonus' && grant.special) {
    const oldBase = calcBaseSkills(character.special);
    const special = { ...character.special, [grant.special]: character.special[grant.special] + amount };
    const newBase = calcBaseSkills(special);
    const skills = { ...character.skills };
    for (const skill of Object.keys(skills) as (keyof typeof skills)[]) {
      skills[skill] = rebaseSkillValue(skills[skill], oldBase[skill], newBase[skill]);
    }
    return { ...character, special, skills };
  }
  return character;
}

/**
 * Apply newly gained custom-perk ranks or reverse ranks removed from an owned
 * perk. Recorded grants make repeated calls idempotent and survive definition edits.
 */
export function syncCustomPerkOneTimeGrants(
  character: Character,
  definition: CustomPerkDefinition,
  previousRank: number,
  targetRank: number,
): Character {
  const owned = character.perks.find(perk => perk.perkId === definition.id);
  if (!owned) return character;

  let nextCharacter = character;
  let grants = [...(owned.appliedCustomPerkGrants ?? [])];
  const rank = Math.max(0, Math.floor(targetRank));

  if (rank < previousRank) {
    const removed = grants.filter(grant => grant.rank > rank);
    for (const grant of removed) nextCharacter = applyCustomPerkGrant(nextCharacter, grant, -1);
    grants = grants.filter(grant => grant.rank <= rank);
  } else if (definition.programmatic) {
    for (let grantRank = Math.max(0, Math.floor(previousRank)) + 1; grantRank <= rank; grantRank++) {
      for (const effect of definition.effects) {
        if (effect.application !== 'oneTime'
          || (effect.kind !== 'skillBonus' && effect.kind !== 'specialBonus')
          || (effect.perRank === false && grantRank > 1)) continue;
        if (grants.some(grant => grant.effectId === effect.id && grant.rank === grantRank)) continue;
        const grant: CustomPerkGrant = {
          effectId: effect.id,
          rank: grantRank,
          kind: effect.kind,
          amount: effect.value,
          ...(effect.kind === 'skillBonus' && effect.skill ? { skill: effect.skill } : {}),
          ...(effect.kind === 'specialBonus' && effect.special ? { special: effect.special } : {}),
        };
        if ((grant.kind === 'skillBonus' && !grant.skill)
          || (grant.kind === 'specialBonus' && !grant.special)) continue;
        nextCharacter = applyCustomPerkGrant(nextCharacter, grant, 1);
        grants.push(grant);
      }
    }
  }

  return {
    ...nextCharacter,
    perks: nextCharacter.perks.map(perk => perk.perkId === definition.id
      ? { ...perk, rank, appliedCustomPerkGrants: grants }
      : perk),
  };
}

/** Reverse all recorded custom gains for a perk, even if its definition was deleted. */
export function reverseCustomPerkOneTimeGrants(character: Character, perkId: string): Character {
  return reverseCustomPerkOneTimeGrantsAboveRank(character, perkId, 0);
}

/** Reverse recorded grants for removed ranks, even if the perk definition was deleted. */
export function reverseCustomPerkOneTimeGrantsAboveRank(
  character: Character,
  perkId: string,
  retainedRank: number,
): Character {
  const owned = character.perks.find(perk => perk.perkId === perkId);
  if (!owned?.appliedCustomPerkGrants?.length) return character;
  let nextCharacter = character;
  const retainedGrants = owned.appliedCustomPerkGrants.filter(grant => grant.rank <= retainedRank);
  const removedGrants = owned.appliedCustomPerkGrants.filter(grant => grant.rank > retainedRank);
  for (const grant of removedGrants) {
    nextCharacter = applyCustomPerkGrant(nextCharacter, grant, -1);
  }
  return {
    ...nextCharacter,
    perks: nextCharacter.perks.map(perk => perk.perkId === perkId
      ? { ...perk, appliedCustomPerkGrants: retainedGrants }
      : perk),
  };
}

export function computeCustomPerkEffects(
  character: Character | null | undefined,
  definitions: CustomPerkDefinition[],
  context: {
    weapon?: Weapon | null;
    armor?: Armor[];
    mode?: RuleAttackMode | null;
    defender?: Character | null;
    defenderWeapon?: Weapon | null;
    defenderWeapons?: Weapon[];
    defenderArmor?: Armor[];
    campaignChemTags?: readonly CampaignChemTag[];
  } = {},
): CustomPerkTotals {
  const result: CustomPerkTotals = {
    toHit: 0, damage: 0, apDiscount: 0, range: 0, armorClass: 0, maxAP: 0, maxHP: 0,
    ignoreDT: 0, damageComponents: [], damageResistance: {}, radiationResistance: 0,
    poisonResistance: 0, criticalChanceBonus: 0, criticalChanceContributions: [], criticalDamageMultiplier: 1,
    criticalOnLuckRoll: false, automaticCritical: false, skillBonuses: {},
    skillBonusContributions: [], specialBonuses: {},
  };
  if (!character) return result;
  const equipped = new Map(definitions.map(definition => [definition.id, definition]));
  const addSkillBonus = (perkId: string, perkName: string, skill: SkillType, value: number) => {
    result.skillBonuses[skill] = (result.skillBonuses[skill] ?? 0) + value;
    const existing = result.skillBonusContributions.find(contribution =>
      contribution.perkId === perkId && contribution.skill === skill);
    if (existing) {
      existing.value += value;
    } else {
      result.skillBonusContributions.push({ perkId, perkName, skill, value });
    }
  };
  for (const owned of character.perks ?? []) {
    const perk = equipped.get(owned.perkId);
    const perkName = perk?.name ?? owned.customPerkNameSnapshot ?? 'Unknown perk';
    for (const grant of owned.appliedCustomPerkGrants ?? []) {
      if (grant.kind === 'skillBonus' && grant.skill) {
        addSkillBonus(owned.perkId, perkName, grant.skill, grant.amount);
      }
    }
    if (!perk?.programmatic
      || !customRuleConditionMatches(
        character, context.weapon, context.armor ?? [],
        context.mode === undefined ? 'single' : context.mode, perk.conditions,
        context.defender
          ? {
            character: context.defender,
            weapon: context.defenderWeapon,
            weapons: context.defenderWeapons,
            armor: context.defenderArmor,
            campaignChemTags: context.campaignChemTags,
          }
          : undefined,
      )) continue;
    for (const effect of perk.effects) {
      if (effect.application === 'oneTime') continue;
      const multiplier = effect.perRank === false ? 1 : Math.max(1, owned.rank);
      const amount = effect.value * multiplier;
      switch (effect.kind) {
        case 'toHit': result.toHit += amount; break;
        case 'damage': result.damageComponents.push({
          id: `${perk.id}-${effect.id}`,
          label: perk.name,
          type: effect.damageType ?? 'normal',
          dmgDieCount: Math.max(0, Math.floor((effect.diceCount ?? 0) * multiplier)),
          dmgDie: Math.max(0, Math.floor(effect.dieSides ?? 0)),
          dmgBonus: amount,
        }); break;
        case 'radiationExposure': result.damageComponents.push({
          id: `${perk.id}-${effect.id}`,
          label: perk.name,
          type: 'radiation',
          dmgDieCount: Math.max(0, Math.floor((effect.diceCount ?? 0) * multiplier)),
          dmgDie: Math.max(0, Math.floor(effect.dieSides ?? 0)),
          dmgBonus: amount,
        }); break;
        case 'range': result.range += amount; break;
        case 'attackApDiscount': result.apDiscount += amount; break;
        case 'armorClass': result.armorClass += amount; break;
        case 'maxAP': result.maxAP += amount; break;
        case 'maxHP': result.maxHP += amount; break;
        case 'ignoreDT': result.ignoreDT += amount; break;
        case 'damageResistance': {
          const keys = effect.damageType ? [effect.damageType] : ['normal', 'laser', 'fire', 'plasma', 'explosion'] as DamageType[];
          for (const key of keys) result.damageResistance[key] = (result.damageResistance[key] ?? 0) + amount;
          break;
        }
        case 'radiationResistance': result.radiationResistance += amount; break;
        case 'poisonResistance': result.poisonResistance += amount; break;
        case 'criticalChance':
          result.criticalChanceBonus += amount;
          result.criticalChanceContributions.push({
            perkId: perk.id,
            perkName: perk.name,
            value: amount,
          });
          break;
        case 'criticalDamageMultiplier':
          if (effect.value > 0) result.criticalDamageMultiplier *= effect.value ** multiplier;
          break;
        case 'criticalOnLuckRoll': result.criticalOnLuckRoll ||= effect.value > 0; break;
        case 'automaticCritical': result.automaticCritical ||= effect.value > 0; break;
        case 'skillBonus':
          if (effect.skill) addSkillBonus(perk.id, perk.name, effect.skill, amount);
          break;
        case 'specialBonus':
          if (effect.special) result.specialBonuses[effect.special] = (result.specialBonuses[effect.special] ?? 0) + amount;
          break;
        default: break;
      }
    }
  }
  return result;
}

/**
 * Resolve attacker gear from the current combat session before evaluating
 * custom perk conditions. `selectedWeapon` is the weapon chosen for this
 * attack, which may differ from the character's normally equipped weapon.
 */
export function computeAttackCustomPerkEffects(
  character: Character | null | undefined,
  definitions: CustomPerkDefinition[],
  context: {
    selectedWeapon?: Weapon | null;
    allArmor: Armor[];
    mode?: RuleAttackMode | null;
    defender?: Character | null;
    defenderWeapon?: Weapon | null;
    defenderWeapons?: Weapon[];
    defenderArmor?: Armor[];
    campaignChemTags?: readonly CampaignChemTag[];
  },
): CustomPerkTotals {
  const wornArmor = character
    ? context.allArmor.filter(armor =>
      armor.id === character.equippedBodyArmorId || armor.id === character.equippedHelmetId)
    : [];
  return computeCustomPerkEffects(character, definitions, {
    weapon: context.selectedWeapon,
    armor: wornArmor,
    mode: context.mode,
    defender: context.defender,
    defenderWeapon: context.defenderWeapon,
    defenderWeapons: context.defenderWeapons,
    defenderArmor: context.defenderArmor,
    campaignChemTags: context.campaignChemTags,
  });
}

export function customPerkAsPerk(perk: CustomPerkDefinition): BuiltInPerk {
  return {
    id: perk.id,
    name: perk.name,
    category: perk.category,
    description: perk.description,
    minLevel: perk.minLevel,
    maxRanks: perk.maxRanks,
    requiresRace: perk.requiresRace,
    excludedRaces: perk.excludedRaces,
    requiresRaceTags: perk.requiresRaceTags,
    excludedRaceTags: perk.excludedRaceTags,
    requirements: perk.requirements,
    combatEffect: null,
  };
}

const DAMAGE_TYPES = new Set<DamageType>(['normal', 'laser', 'fire', 'plasma', 'explosion']);
const WEAPON_MOD_EFFECTS = new Set([
  'toHit', 'damage', 'radiationExposure', 'range', 'attackApDiscount',
  'reloadAp', 'magazineMultiplier', 'ignoreDT',
]);
const CUSTOM_PERK_EFFECTS = new Set([
  ...WEAPON_MOD_EFFECTS, 'skillBonus', 'specialBonus', 'armorClass',
  'damageResistance', 'radiationResistance', 'poisonResistance', 'maxAP', 'maxHP',
  'criticalChance', 'criticalDamageMultiplier', 'criticalOnLuckRoll', 'automaticCritical',
]);
const RULE_MODES = new Set<RuleAttackMode>(['single', 'targeted', 'burst']);
const RULE_CATEGORIES = new Set(['combat', 'defense', 'utility', 'social', 'survival', 'racial']);
const RULE_SKILLS = new Set<SkillType>([
  'smallGuns', 'bigGuns', 'energyWeapons', 'meleeWeapons', 'unarmed', 'throwing',
  'firstAid', 'doctor', 'sneak', 'lockpick', 'steal', 'traps', 'science', 'repair',
  'speech', 'barter', 'gambling', 'outdoorsman', 'pilot',
]);
const RULE_SPECIALS = new Set(['strength', 'perception', 'endurance', 'charisma', 'intelligence', 'agility', 'luck']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isStringList(value: unknown): value is string[] {
  return value === undefined || Array.isArray(value) && value.every(item => typeof item === 'string');
}

function normalizeStringMap(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const entries = Object.entries(value).filter(([key, label]) =>
    !!key && typeof label === 'string' && !!label.trim());
  return entries.length ? Object.fromEntries(entries as [string, string][]) : undefined;
}

/** Drop malformed optional labels without changing the selected tag references. */
export function normalizeCustomWeaponModTagLabels(value: CustomWeaponMod): CustomWeaponMod {
  const { appliesToTagLabels: _labels, ...mod } = value;
  const labels = normalizeStringMap(value.appliesToTagLabels);
  return { ...mod, ...(labels ? { appliesToTagLabels: labels } : {}) };
}

/** Drop malformed optional condition labels without changing conditions or effects. */
export function normalizeCustomPerkTagLabels(value: CustomPerkDefinition): CustomPerkDefinition {
  if (!value.conditions) return value;
  const {
    weaponTagLabels: _weaponLabels,
    armorTagLabels: _armorLabels,
    defenderWeaponTagLabels: _defenderWeaponLabels,
    defenderArmorTagLabels: _defenderArmorLabels,
    defenderChemTagLabels: _defenderChemLabels,
    ...conditions
  } = value.conditions;
  const weaponTagLabels = normalizeStringMap(value.conditions.weaponTagLabels);
  const armorTagLabels = normalizeStringMap(value.conditions.armorTagLabels);
  const defenderWeaponTagLabels = normalizeStringMap(value.conditions.defenderWeaponTagLabels);
  const defenderArmorTagLabels = normalizeStringMap(value.conditions.defenderArmorTagLabels);
  const defenderChemTagLabels = normalizeStringMap(value.conditions.defenderChemTagLabels);
  return {
    ...value,
    conditions: {
      ...conditions,
      ...(weaponTagLabels ? { weaponTagLabels } : {}),
      ...(armorTagLabels ? { armorTagLabels } : {}),
      ...(defenderWeaponTagLabels ? { defenderWeaponTagLabels } : {}),
      ...(defenderArmorTagLabels ? { defenderArmorTagLabels } : {}),
      ...(defenderChemTagLabels ? { defenderChemTagLabels } : {}),
    },
  };
}

function validRuleEffect(value: unknown, kinds: Set<string>): value is CustomRuleEffect {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id
    || typeof value.kind !== 'string' || !kinds.has(value.kind)
    || typeof value.value !== 'number' || !Number.isFinite(value.value)) return false;
  if (value.damageType !== undefined && !DAMAGE_TYPES.has(value.damageType as DamageType)) return false;
  if (value.diceCount !== undefined && (!Number.isInteger(value.diceCount) || (value.diceCount as number) < 0)) return false;
  if (value.dieSides !== undefined && (!Number.isInteger(value.dieSides) || (value.dieSides as number) < 0)) return false;
  if (value.perRank !== undefined && typeof value.perRank !== 'boolean') return false;
  if (value.application !== undefined && value.application !== 'ongoing' && value.application !== 'oneTime') return false;
  return true;
}

function validCondition(value: unknown): value is CustomRuleCondition | undefined {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;
  return (value.matchMode === undefined || value.matchMode === "all" || value.matchMode === "any")
    && isStringList(value.weaponTags)
    && isStringList(value.armorTags)
    && isStringList(value.statuses)
    && isStringList(value.attackerRaces)
    && isStringList(value.attackerRaceTags)
    && isStringList(value.attackerTraits)
    && isStringList(value.defenderRaces)
    && isStringList(value.defenderRaceTags)
    && isStringList(value.defenderTraits)
    && isStringList(value.defenderWeaponTags)
    && isStringList(value.defenderArmorTags)
    && isStringList(value.defenderStatuses)
    && isStringList(value.defenderChemTags)
    && (value.hpBelowPercent === undefined
      || typeof value.hpBelowPercent === 'number'
        && Number.isInteger(value.hpBelowPercent)
        && value.hpBelowPercent >= 1
        && value.hpBelowPercent <= 100)
    && (value.attackModes === undefined
      || Array.isArray(value.attackModes) && value.attackModes.every(mode => RULE_MODES.has(mode as RuleAttackMode)));
}

export function validateCustomWeaponMod(value: unknown): value is CustomWeaponMod {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' && value.id.length > 0
    && typeof value.name === 'string' && value.name.trim().length > 0
    && typeof value.description === 'string' && typeof value.programmatic === 'boolean'
    && isStringList(value.appliesToTags)
    && Array.isArray(value.effects)
    && value.effects.every(effect => validRuleEffect(effect, WEAPON_MOD_EFFECTS)
      && effect.application !== 'oneTime');
}

export function validateCustomPerk(value: unknown): value is CustomPerkDefinition {
  if (!isRecord(value)) return false;
  const effects = Array.isArray(value.effects) ? value.effects : [];
  return typeof value.id === 'string' && value.id.length > 0
    && typeof value.name === 'string' && value.name.trim().length > 0
    && typeof value.description === 'string' && typeof value.programmatic === 'boolean'
    && RULE_CATEGORIES.has(value.category as string)
    && Number.isInteger(value.minLevel) && (value.minLevel as number) >= 1
    && Number.isInteger(value.maxRanks) && (value.maxRanks as number) >= 1
    && isStringList(value.requiresRace)
    && isStringList(value.excludedRaces)
    && isStringList(value.templateUnsupportedEffects)
    && isStringList(value.requiresRaceTags)
    && isStringList(value.excludedRaceTags)
    && validCondition(value.conditions)
    && Array.isArray(value.effects)
    && effects.every(effect => validRuleEffect(effect, CUSTOM_PERK_EFFECTS)
      && (effect.kind !== 'criticalDamageMultiplier' || effect.value > 0)
      && (effect.application !== 'oneTime'
        || (effect.kind === 'skillBonus' && RULE_SKILLS.has(effect.skill as SkillType)
          || effect.kind === 'specialBonus' && RULE_SPECIALS.has(effect.special as string))))
    && new Set(effects.map(effect => isRecord(effect) ? effect.id : null)).size === effects.length;
}

export function archiveCustomPerkDefinition(
  definitions: CustomPerkDefinition[],
  archivedDefinitions: CustomPerkDefinition[],
  perkId: string,
): { definitions: CustomPerkDefinition[]; archivedDefinitions: CustomPerkDefinition[] } {
  const definition = definitions.find(perk => perk.id === perkId);
  if (!definition) return { definitions, archivedDefinitions };
  return {
    definitions: definitions.filter(perk => perk.id !== perkId),
    archivedDefinitions: [
      ...archivedDefinitions.filter(perk => perk.id !== perkId),
      definition,
    ],
  };
}

export function restoreCustomPerkDefinition(
  definitions: CustomPerkDefinition[],
  archivedDefinitions: CustomPerkDefinition[],
  perkId: string,
): { definitions: CustomPerkDefinition[]; archivedDefinitions: CustomPerkDefinition[] } {
  const definition = archivedDefinitions.find(perk => perk.id === perkId);
  if (!definition || definitions.some(perk => perk.id === perkId)) {
    return { definitions, archivedDefinitions };
  }
  return {
    definitions: [...definitions, definition],
    archivedDefinitions: archivedDefinitions.filter(perk => perk.id !== perkId),
  };
}
