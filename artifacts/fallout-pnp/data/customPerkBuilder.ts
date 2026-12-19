import type {
  CustomPerkCategory,
  CustomPerkDefinition,
  CustomRuleCondition,
  CustomRuleEffect,
  CustomRuleEffectKind,
  RuleAttackMode,
  CharacterSkills,
} from '../context/types';
import { customCriticalConditionLabels } from './customRules.ts';

/**
 * Pure helpers behind the custom perk builder UI: trigger grouping, plain-English
 * summaries, effect formatting and quick-start templates. Nothing here changes how
 * saved perks are evaluated; it only describes and shapes them.
 */

export type PerkTrigger = 'always' | 'attacking' | 'defending' | 'threshold' | 'manual' | 'advanced';

/** A zero minimum removes the selected skill's requirement; invalid text makes no change. */
export function updatePerkSkillMinimum(
  current: Partial<Record<keyof CharacterSkills, number>>,
  skill: keyof CharacterSkills,
  rawValue: string,
): Partial<Record<keyof CharacterSkills, number>> | null {
  if (!rawValue.trim()) return null;
  const parsed = Math.floor(Number(rawValue));
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  const next = { ...current };
  if (parsed === 0) delete next[skill];
  else next[skill] = Math.min(300, parsed);
  return next;
}

export const PERK_TRIGGER_OPTIONS: { id: PerkTrigger; label: string; hint: string }[] = [
  { id: 'always', label: 'ALWAYS ACTIVE', hint: 'Passive: the effects are always on while the perk is owned.' },
  { id: 'attacking', label: 'WHEN ATTACKING', hint: 'Applies only to attacks that match the weapon, attack style, or attacker state you pick.' },
  { id: 'defending', label: 'WHEN DEFENDING', hint: 'Applies only against targets that match the race, gear, status, or chem state you pick.' },
  { id: 'threshold', label: 'BELOW HP', hint: 'Applies while the perk owner is below a percentage of maximum HP.' },
  { id: 'manual', label: 'GM / NARRATIVE', hint: 'Roleplay only: no automatic math. The GM decides when it applies.' },
  { id: 'advanced', label: 'ADVANCED MIX', hint: 'Show every trigger group and combine them yourself.' },
];

const ATTACK_KEYS = [
  'weaponTags', 'armorTags', 'attackModes', 'statuses',
  'attackerRaces', 'attackerRaceTags', 'attackerTraits',
] as const;
const DEFENDER_KEYS = [
  'defenderRaces', 'defenderRaceTags', 'defenderTraits', 'defenderWeaponTags',
  'defenderArmorTags', 'defenderStatuses', 'defenderChemTags',
] as const;

const hasValues = (condition: CustomRuleCondition | undefined, keys: readonly (keyof CustomRuleCondition)[]) =>
  keys.some(key => {
    const value = condition?.[key];
    return Array.isArray(value) && value.length > 0;
  });

/** Number of independent condition groups that are currently selected. */
export function countConditionGroups(condition: CustomRuleCondition | undefined): number {
  if (!condition) return 0;
  const listKeys = [...ATTACK_KEYS, ...DEFENDER_KEYS];
  return listKeys.filter(key => hasValues(condition, [key])).length
    + (condition.hpBelowPercent !== undefined ? 1 : 0);
}

/** Pick the trigger card that best describes a saved perk, falling back to advanced. */
export function detectPerkTrigger(
  condition: CustomRuleCondition | undefined,
  programmatic: boolean,
): PerkTrigger {
  const attack = hasValues(condition, ATTACK_KEYS);
  const defend = hasValues(condition, DEFENDER_KEYS);
  const hp = condition?.hpBelowPercent !== undefined;
  const groups = Number(attack) + Number(defend) + Number(hp);
  if (groups === 0) return programmatic ? 'always' : 'manual';
  if (groups > 1) return 'advanced';
  if (attack) return 'attacking';
  if (defend) return 'defending';
  return 'threshold';
}

/**
 * Drop condition groups that the selected trigger card does not show, so hidden
 * values can never keep gating a perk without the GM seeing them.
 */
export function scopeConditionsToTrigger(
  condition: CustomRuleCondition,
  trigger: PerkTrigger,
): CustomRuleCondition {
  if (trigger === 'advanced') return condition;
  const next: CustomRuleCondition = { ...condition };
  const clear = (keys: readonly (keyof CustomRuleCondition)[]) => {
    for (const key of keys) {
      if (Array.isArray(next[key])) (next as Record<string, unknown>)[key] = [];
    }
  };
  if (trigger !== 'attacking') clear(ATTACK_KEYS);
  if (trigger !== 'defending') clear(DEFENDER_KEYS);
  if (trigger !== 'threshold') delete next.hpBelowPercent;
  return next;
}

export function readableSkillName(skill: string): string {
  const words = skill.replace(/([A-Z])/g, ' $1').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const signed = (value: number) => `${value < 0 ? '−' : '+'}${Math.abs(value)}`;
const trimNumber = (value: number) => String(Math.round(value * 1000) / 1000);

/** Unit shown next to an effect's value field. */
export function effectUnit(kind: CustomRuleEffectKind): string {
  switch (kind) {
    case 'toHit': return '% hit chance';
    case 'damage': return 'damage';
    case 'radiationExposure': return 'radiation damage';
    case 'range': return 'squares';
    case 'attackApDiscount': return 'AP discount per attack';
    case 'reloadAp': return 'AP to reload';
    case 'magazineMultiplier': return '× magazine capacity';
    case 'skillBonus': return '% skill';
    case 'specialBonus': return 'SPECIAL points';
    case 'armorClass': return 'Armor Class';
    case 'damageResistance': return '% damage resistance';
    case 'radiationResistance': return '% radiation resistance';
    case 'poisonResistance': return '% poison resistance';
    case 'maxAP': return 'Action Points';
    case 'maxHP': return 'max HP';
    case 'ignoreDT': return 'DT ignored';
    case 'criticalChance': return '% critical chance';
    case 'criticalDamageMultiplier': return '× critical damage';
    case 'criticalOnLuckRoll': return 'on/off';
    case 'automaticCritical': return 'on/off';
  }
}

/** One effect as a short phrase, e.g. "+15% hit chance" or "+2 Action Points". */
export function describeCustomRuleEffect(effect: CustomRuleEffect, maxRanks = 1): string {
  const v = effect.value;
  const damageType = effect.damageType ?? 'normal';
  const rank = effect.perRank === false || maxRanks <= 1 ? '' : ' per rank';
  let text: string;
  switch (effect.kind) {
    case 'toHit': text = `${signed(v)}% hit chance`; break;
    case 'damage':
    case 'radiationExposure': {
      const dice = effect.diceCount ? ` + ${effect.diceCount}d${effect.dieSides ?? 0}` : '';
      const type = effect.kind === 'radiationExposure' ? 'radiation' : damageType;
      text = `${signed(v)}${dice} ${type} damage`;
      break;
    }
    case 'range': text = `${signed(v)} squares of range`; break;
    case 'attackApDiscount': text = `attacks cost ${trimNumber(Math.abs(v))} ${v < 0 ? 'more' : 'less'} AP`; break;
    case 'reloadAp': text = `${signed(v)} AP reload cost`; break;
    case 'magazineMultiplier': text = `×${trimNumber(v)} magazine capacity`; break;
    case 'skillBonus':
      text = `${signed(v)}% ${effect.skill ? readableSkillName(effect.skill) : 'skill'}`;
      if (effect.application === 'oneTime') return `${text} (one-time grant)`;
      break;
    case 'specialBonus':
      text = `${signed(v)} ${effect.special ? readableSkillName(effect.special) : 'SPECIAL'}`;
      if (effect.application === 'oneTime') return `${text} (one-time grant)`;
      break;
    case 'armorClass': text = `${signed(v)} Armor Class`; break;
    case 'damageResistance':
      text = `${signed(v)}% ${effect.damageType ? damageType : 'all-type'} damage resistance`;
      break;
    case 'radiationResistance': text = `${signed(v)}% radiation resistance`; break;
    case 'poisonResistance': text = `${signed(v)}% poison resistance`; break;
    case 'maxAP': text = `${signed(v)} Action Points`; break;
    case 'maxHP': text = `${signed(v)} max HP`; break;
    case 'ignoreDT': text = `ignores ${trimNumber(Math.abs(v))} DT`; break;
    case 'criticalChance': text = `${signed(v)}% critical chance`; break;
    case 'criticalDamageMultiplier': text = `×${trimNumber(v)} critical damage`; break;
    case 'criticalOnLuckRoll': return v > 0 ? 'crits on a successful Luck roll' : 'no Luck-roll crits';
    case 'automaticCritical': return v > 0 ? 'always crits on a qualifying hit' : 'no automatic crits';
  }
  return `${text}${rank}`;
}

type PerkSummaryInput = Pick<CustomPerkDefinition,
  'minLevel' | 'maxRanks' | 'programmatic' | 'effects'>
  & Partial<Pick<CustomPerkDefinition,
    'requirements' | 'requiresRaceTags' | 'excludedRaceTags' | 'conditions'>>;

const joinList = (items: string[], word: 'and' | 'or' = 'and') => {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`;
};

const readableTag = (value: string) => value.replace(/[-_]+/g, ' ');

/** Plain-English requirement clauses, e.g. ["level 6", "Agility 6+", "Small Guns 60%"]. */
export function describePerkRequirements(perk: PerkSummaryInput): string[] {
  const clauses: string[] = [];
  if (perk.minLevel > 1) clauses.push(`level ${perk.minLevel}`);
  for (const [stat, value] of Object.entries(perk.requirements?.stats ?? {})) {
    if (typeof value === 'number') clauses.push(`${readableSkillName(stat)} ${value}+`);
  }
  for (const [skill, value] of Object.entries(perk.requirements?.skills ?? {})) {
    if (typeof value === 'number') clauses.push(`${readableSkillName(skill)} ${value}%`);
  }
  if (perk.requiresRaceTags?.length) {
    clauses.push(`race ${joinList(perk.requiresRaceTags.map(readableTag), 'or')}`);
  }
  if (perk.excludedRaceTags?.length) {
    clauses.push(`not ${joinList(perk.excludedRaceTags.map(readableTag), 'or')}`);
  }
  return clauses;
}

/** Plain-English condition clauses reusing the saved-label aware critical-effect labels. */
export function describePerkTrigger(condition: CustomRuleCondition | undefined): string {
  const labels = customCriticalConditionLabels(condition);
  if (!labels.length) return '';
  const word = condition?.matchMode === 'any' && labels.length > 1 ? 'or' : 'and';
  return joinList(labels, word);
}

const MODE_WORDS: Record<RuleAttackMode, string> = {
  single: 'single shots',
  targeted: 'aimed (targeted) shots',
  burst: 'burst fire',
};
export const describeAttackMode = (mode: RuleAttackMode) => MODE_WORDS[mode];

/** One readable sentence (or two) describing the whole perk as currently configured. */
export function summarizeCustomPerk(perk: PerkSummaryInput): string {
  const parts: string[] = [];
  const requirements = describePerkRequirements(perk);
  parts.push(requirements.length
    ? `Requires ${joinList(requirements)}.`
    : 'No requirements.');
  if (!perk.programmatic) {
    parts.push('Roleplay only: the GM decides when it applies and no math is automated.');
    return parts.join(' ');
  }
  const effects = perk.effects.map(effect => describeCustomRuleEffect(effect, perk.maxRanks));
  if (!effects.length) {
    parts.push('No effects added yet.');
    return parts.join(' ');
  }
  const trigger = describePerkTrigger(perk.conditions);
  parts.push(`Grants ${joinList(effects)}${trigger ? ` ${trigger}` : ' at all times'}.`);
  if (perk.maxRanks > 1) parts.push(`Up to ${perk.maxRanks} ranks.`);
  return parts.join(' ');
}

export interface PerkTemplate {
  id: string;
  label: string;
  blurb: string;
  category: CustomPerkCategory;
  name: string;
  description: string;
  minLevel: number;
  maxRanks: number;
  programmatic: boolean;
  requirements?: CustomPerkDefinition['requirements'];
  conditions?: CustomRuleCondition;
  effects: Omit<CustomRuleEffect, 'id'>[];
}

export const PERK_TEMPLATES: PerkTemplate[] = [
  {
    id: 'stat-skill-boost',
    label: 'STAT / SKILL BOOST',
    blurb: '+10% to one skill, always on.',
    category: 'utility',
    name: 'Skill Boost',
    description: 'A permanent boost to one skill.',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    effects: [{ kind: 'skillBonus', value: 10, skill: 'smallGuns', perRank: true, application: 'ongoing' }],
  },
  {
    id: 'weapon-specialist',
    label: 'WEAPON SPECIALIST',
    blurb: '+10% hit and +2 damage with one weapon type.',
    category: 'combat',
    name: 'Weapon Specialist',
    description: 'Extra accuracy and damage while wielding a chosen weapon type.',
    minLevel: 3,
    maxRanks: 1,
    programmatic: true,
    requirements: { skills: { smallGuns: 50 } },
    conditions: { weaponTags: ['small-guns'] },
    effects: [
      { kind: 'toHit', value: 10, perRank: true },
      { kind: 'damage', value: 2, damageType: 'normal', diceCount: 0, dieSides: 0, perRank: true },
    ],
  },
  {
    id: 'conditional-combat-bonus',
    label: 'CONDITIONAL COMBAT BONUS',
    blurb: '+15% hit and +10% crit while below half HP.',
    category: 'combat',
    name: 'Cornered',
    description: 'Fights harder while badly wounded.',
    minLevel: 2,
    maxRanks: 1,
    programmatic: true,
    conditions: { hpBelowPercent: 50 },
    effects: [
      { kind: 'toHit', value: 15, perRank: true },
      { kind: 'criticalChance', value: 10, perRank: true },
    ],
  },
  {
    id: 'damage-resistance',
    label: 'DAMAGE RESISTANCE',
    blurb: '+10% resistance to all damage types, +1 AC.',
    category: 'defense',
    name: 'Thick Skin',
    description: 'Tougher against incoming damage.',
    minLevel: 2,
    maxRanks: 1,
    programmatic: true,
    effects: [
      { kind: 'damageResistance', value: 10, perRank: true },
      { kind: 'armorClass', value: 1, perRank: true },
    ],
  },
  {
    id: 'gm-narrative',
    label: 'GM NARRATIVE PERK',
    blurb: 'Roleplay only; the GM adjudicates it.',
    category: 'social',
    name: 'Narrative Perk',
    description: 'Describe what this perk allows and when the GM should apply it.',
    minLevel: 1,
    maxRanks: 1,
    programmatic: false,
    effects: [],
  },
];
