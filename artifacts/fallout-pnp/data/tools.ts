import type { Character, CustomToolBehavior, CustomToolDefensiveBuffs, CustomToolProfile, DamageType, SkillType } from '../context/types.ts';
import { SKILL_LABELS } from '../context/types.ts';

export type { CustomToolBehavior, CustomToolProfile } from '../context/types.ts';

export interface ToolProfile {
  id: string;
  name: string;
  weight?: number;
  value?: number;
  description?: string;
  behavior?: CustomToolBehavior;
  defensiveBuffs?: CustomToolDefensiveBuffs;
  isCustom?: boolean;
}

const skillIds = Object.keys(SKILL_LABELS) as SkillType[];
const damageTypes: DamageType[] = ['normal', 'laser', 'fire', 'plasma', 'explosion'];
const isSkillType = (value: unknown): value is SkillType =>
  typeof value === 'string' && skillIds.includes(value as SkillType);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function validDamageBonusMap(value: unknown, maximum: number): boolean {
  return value === undefined || (
    isRecord(value)
    && Object.entries(value).every(([key, bonus]) =>
      damageTypes.includes(key as DamageType)
      && typeof bonus === 'number'
      && Number.isInteger(bonus)
      && bonus >= 0
      && bonus <= maximum)
  );
}

function isDefensiveBuffs(value: unknown): value is CustomToolDefensiveBuffs {
  if (value === undefined) return true;
  if (!isRecord(value)
    || !validDamageBonusMap(value.damageThreshold, 1000)
    || !validDamageBonusMap(value.damageResistance, 100)) return false;
  return ['radiationResistance', 'gasResistance', 'electricityResistance', 'poisonResistance']
    .every(key => value[key] === undefined || (
      typeof value[key] === 'number'
      && Number.isInteger(value[key])
      && value[key] >= 0
      && value[key] <= 100
    ));
}

export function isCustomToolProfile(value: unknown): value is CustomToolProfile {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string' || !record.id.trim() || record.id.length > 128
    || typeof record.name !== 'string' || !record.name.trim() || record.name.trim().length > 120
    || typeof record.weight !== 'number' || !Number.isFinite(record.weight) || record.weight < 0 || record.weight > 1_000_000
    || typeof record.description !== 'string' || record.description.length > 4000
    || (record.value !== undefined
      && (typeof record.value !== 'number' || !Number.isSafeInteger(record.value) || record.value < 0 || record.value > 1_000_000_000))
    || record.isCustom !== true || !record.behavior || typeof record.behavior !== 'object'
    || Array.isArray(record.behavior)
    || !isDefensiveBuffs(record.defensiveBuffs)) return false;

  const behavior = record.behavior as Record<string, unknown>;
  if (!isSkillType(behavior.skill)) return false;
  if (behavior.kind === 'skillBonus') {
    return typeof behavior.bonus === 'number'
      && Number.isInteger(behavior.bonus)
      && behavior.bonus >= 1
      && behavior.bonus <= 100;
  }
  return behavior.kind === 'automaticSuccess'
    && (behavior.usesPerItem === null
      || (typeof behavior.usesPerItem === 'number'
        && Number.isInteger(behavior.usesPerItem)
        && behavior.usesPerItem >= 1
        && behavior.usesPerItem <= 100_000));
}

export function validateCustomTool(
  value: unknown,
  catalog: readonly CustomToolProfile[] = [],
): string[] {
  if (!isCustomToolProfile(value)) {
    return ['Enter a valid tool name, weight, skill, and effect configuration.'];
  }
  const errors: string[] = [];
  const normalizedName = value.name.trim().toLocaleLowerCase();
  if (BUILT_IN_TOOLS.some(item => item.name.trim().toLocaleLowerCase() === normalizedName)) {
    errors.push('A built-in tool already uses this name.');
  }
  if (catalog.some(item => item.id !== value.id && item.name.trim().toLocaleLowerCase() === normalizedName)) {
    errors.push('A custom tool with this name already exists.');
  }
  if (catalog.some(item => item.id === value.id)) {
    errors.push('A custom tool with this id already exists.');
  }
  return errors;
}

export function sanitizeCustomTools(value: unknown): CustomToolProfile[] {
  if (!Array.isArray(value)) return [];
  const valid: CustomToolProfile[] = [];
  for (const item of value) {
    if (!isCustomToolProfile(item)) continue;
    const candidate: CustomToolProfile = {
      ...item,
      id: item.id.trim(),
      name: item.name.trim(),
      description: item.description.trim(),
      isCustom: true,
      behavior: { ...item.behavior },
      ...(item.defensiveBuffs ? {
        defensiveBuffs: {
          ...item.defensiveBuffs,
          damageThreshold: item.defensiveBuffs.damageThreshold
            ? { ...item.defensiveBuffs.damageThreshold } : undefined,
          damageResistance: item.defensiveBuffs.damageResistance
            ? { ...item.defensiveBuffs.damageResistance } : undefined,
        },
      } : {}),
    };
    if (validateCustomTool(candidate, valid).length === 0) valid.push(candidate);
  }
  return valid;
}

/** Sum configured skill bonuses only from custom tools currently carried. */
export function getCarriedToolSkillBonuses(
  character: Pick<Character, 'inventoryItems'>,
  tools: readonly ToolProfile[],
): Partial<Record<SkillType, number>> {
  const carried = new Set((character.inventoryItems ?? [])
    .filter(item => item.category === 'tool' && item.quantity > 0)
    .map(item => item.itemId));
  const bonuses: Partial<Record<SkillType, number>> = {};
  for (const tool of tools) {
    if (!carried.has(tool.id) || tool.behavior?.kind !== 'skillBonus') continue;
    bonuses[tool.behavior.skill] = (bonuses[tool.behavior.skill] ?? 0) + tool.behavior.bonus;
  }
  return bonuses;
}

/** Return the current carried-tool bonus and its display breakdown for one skill. */
export function getCarriedToolSkillCheckModifier(
  character: Pick<Character, 'inventoryItems'>,
  skill: SkillType,
  tools: readonly ToolProfile[],
): { bonus: number; details: string[] } {
  const carried = new Set((character.inventoryItems ?? [])
    .filter(item => item.category === 'tool' && item.quantity > 0)
    .map(item => item.itemId));
  const matchingTools = tools.filter(tool =>
    carried.has(tool.id)
    && tool.behavior?.kind === 'skillBonus'
    && tool.behavior.skill === skill);
  return {
    bonus: matchingTools.reduce((sum, tool) =>
      sum + (tool.behavior?.kind === 'skillBonus' ? tool.behavior.bonus : 0), 0),
    details: matchingTools.map(tool =>
      `${tool.name} +${tool.behavior?.kind === 'skillBonus' ? tool.behavior.bonus : 0}%`),
  };
}

/** Sum defensive bonuses from tool profiles carried in a character's inventory. */
export function getCarriedToolDefensiveBuffs(
  character: Pick<Character, 'inventoryItems'>,
  tools: readonly ToolProfile[],
): CustomToolDefensiveBuffs {
  const carried = new Set((character.inventoryItems ?? [])
    .filter(item => item.category === 'tool' && item.quantity > 0)
    .map(item => item.itemId));
  const buffs: CustomToolDefensiveBuffs = {
    damageThreshold: {},
    damageResistance: {},
    radiationResistance: 0,
    gasResistance: 0,
    electricityResistance: 0,
    poisonResistance: 0,
  };
  for (const tool of tools) {
    if (!carried.has(tool.id) || !tool.defensiveBuffs) continue;
    for (const damageType of damageTypes) {
      const dt = tool.defensiveBuffs.damageThreshold?.[damageType] ?? 0;
      const dr = tool.defensiveBuffs.damageResistance?.[damageType] ?? 0;
      if (dt) buffs.damageThreshold![damageType] = (buffs.damageThreshold![damageType] ?? 0) + dt;
      if (dr) buffs.damageResistance![damageType] = (buffs.damageResistance![damageType] ?? 0) + dr;
    }
    for (const key of ['radiationResistance', 'gasResistance', 'electricityResistance', 'poisonResistance'] as const) {
      buffs[key] = (buffs[key] ?? 0) + (tool.defensiveBuffs[key] ?? 0);
    }
  }
  return buffs;
}

export function addCarriedToolProtectionBonuses(
  protection: { dt: number; dr: number },
  damageType: DamageType,
  buffs?: CustomToolDefensiveBuffs,
): { dt: number; dr: number } {
  return {
    dt: protection.dt + (buffs?.damageThreshold?.[damageType] ?? 0),
    dr: protection.dr + (buffs?.damageResistance?.[damageType] ?? 0),
  };
}

export function applyCarriedToolSkillBonuses<T extends Partial<Record<SkillType, number>>>(
  character: Pick<Character, 'inventoryItems'>,
  skillValues: T,
  tools: readonly ToolProfile[],
): T {
  const result = { ...skillValues } as T;
  for (const [skill, bonus] of Object.entries(getCarriedToolSkillBonuses(character, tools))) {
    const key = skill as SkillType;
    (result as Partial<Record<SkillType, number>>)[key] = (result[key] ?? 0) + (bonus ?? 0);
  }
  return result;
}

/** Non-weapon, non-armor equipment listed in Part VI of the manual. */
export const BUILT_IN_TOOLS: ToolProfile[] = [
  { id: 'flare', name: 'Flare', weight: 1 },
  { id: 'lighter', name: 'Lighter', weight: 1 },
  { id: 'flashlight', name: 'Flashlight', weight: 1 },
  { id: 'rope', name: 'Rope', weight: 10 },
  { id: 'shovel', name: 'Shovel', weight: 15 },
  { id: 'claw_hammer', name: 'Claw Hammer', weight: 4 },
  { id: 'lockpick', name: 'Lockpick', weight: 1 },
  { id: 'tool_set', name: 'Tool Set', weight: 15 },
  { id: 'boots', name: 'Boots', weight: 5 },
  { id: 'scalpel', name: 'Scalpel', weight: 1 },
  { id: 'gas_mask', name: 'Gas Mask', weight: 3 },
  { id: 'expanded_lockpick_set', name: 'Expanded Lockpick Set', weight: 1 },
  { id: 'safecracking_kit', name: 'Safecracking Kit', weight: 5 },
  { id: 'electronic_lockpick', name: 'Electronic Lockpick', weight: 3 },
  { id: 'dynamite' , name: 'Dynamite' },
  { id: 'medical_kit', name: 'Medical Kit', weight: 4 },
  { id: 'geiger_counter', name: 'Geiger Counter', weight: 5 },
  { id: 'plastique', name: 'Plastique (C-14 Plastic Explosive)', weight: 2 },
  { id: 'doctors_bag', name: "Doctor's Bag", weight: 10 },
  { id: 'electronic_lockpick_mk_ii', name: 'Electronic Lockpick Mark II', weight: 5 },
  { id: 'vehicle_repair_kit', name: 'Vehicle Repair Kit', weight: 20 },
];
