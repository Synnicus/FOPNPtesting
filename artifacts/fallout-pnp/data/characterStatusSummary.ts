import type { ActiveEffect, Armor, Injury, SPECIALStats } from '../context/types.ts';
import type { ConditionDefinition } from './conditions.ts';

const SPECIAL_LABELS: Record<keyof SPECIALStats, string> = {
  strength: 'STR',
  perception: 'PER',
  endurance: 'END',
  charisma: 'CHA',
  intelligence: 'INT',
  agility: 'AGI',
  luck: 'LCK',
};

const DAMAGE_TYPES = [
  ['N', 'Normal'],
  ['L', 'Laser'],
  ['F', 'Fire'],
  ['P', 'Plasma'],
  ['E', 'Explosion'],
] as const;

function signed(value: number): string {
  return value > 0 ? `+${value}` : `${value}`;
}

function numericModifier(label: string, value: unknown, suffix = ''): string | null {
  return typeof value === 'number' && Number.isFinite(value) && value !== 0
    ? `${label} ${signed(value)}${suffix}`
    : null;
}

export function formatActiveEffectModifiers(effect: ActiveEffect): string[] {
  const modifiers: string[] = [];
  for (const [key, value] of Object.entries(effect.statMods ?? {})) {
    const label = SPECIAL_LABELS[key as keyof SPECIALStats] ?? key.toUpperCase();
    const formatted = numericModifier(label, value);
    if (formatted) modifiers.push(formatted);
  }

  const fields: [string, unknown, string?][] = [
    ['HP', effect.hpMod],
    ['AC', effect.acMod],
    ['AP', effect.apMod],
    ['DR', effect.drMod, '%'],
    ['SEQ', effect.sequenceMod],
    ['HEAL RATE', effect.healingRateMod],
    ['RAD RESIST', effect.radResistMod, '%'],
    ['POISON RESIST', effect.poisonResistMod, '%'],
  ];
  for (const [label, value, suffix] of fields) {
    const formatted = numericModifier(label, value, suffix);
    if (formatted) modifiers.push(formatted);
  }
  return modifiers;
}

export function formatConditionModifiers(condition: ConditionDefinition): string[] {
  const modifiers = Object.entries(condition.statMods).flatMap(([key, value]) => {
    const formatted = numericModifier(SPECIAL_LABELS[key as keyof SPECIALStats] ?? key.toUpperCase(), value);
    return formatted ? [formatted] : [];
  });
  if (condition.blocksHealing) modifiers.push('Healing blocked');
  return modifiers;
}

export function formatInjuryModifiers(injury: Injury): string[] {
  const modifiers: string[] = [];
  const toHit = numericModifier('TO HIT', injury.toHitPenalty, '%');
  const movement = numericModifier('MOVEMENT', injury.movementPenalty, ' AP/hex');
  if (toHit) modifiers.push(toHit);
  if (movement) modifiers.push(movement);
  for (const [skill, value] of Object.entries(injury.skillPenalty)) {
    const formatted = numericModifier(skill.replace(/([A-Z])/g, ' $1').toUpperCase(), value, '%');
    if (formatted) modifiers.push(formatted);
  }
  return modifiers;
}

export function formatArmorProtection(armor: Armor): string[] {
  const dt = DAMAGE_TYPES.map(([short, key]) => `${short} ${armor[`dt${key}` as keyof Armor]}`).join(' · ');
  const dr = DAMAGE_TYPES.map(([short, key]) => `${short} ${armor[`dr${key}` as keyof Armor]}%`).join(' · ');
  const lines = [
    `AC ${signed(armor.acBonus)}`,
    `DT ${dt}`,
    `DR ${dr}`,
  ];
  const effects = armor.effects;
  const special = Object.entries(effects?.special ?? {}).flatMap(([key, value]) => {
    const formatted = numericModifier(SPECIAL_LABELS[key as keyof SPECIALStats] ?? key.toUpperCase(), value);
    return formatted ? [formatted] : [];
  });
  const skills = Object.entries(effects?.skills ?? {}).flatMap(([key, value]) => {
    const formatted = numericModifier(key.replace(/([A-Z])/g, ' $1').toUpperCase(), value, '%');
    return formatted ? [formatted] : [];
  });
  const resistanceFields: [string, unknown][] = [
    ['RAD RESIST', effects?.radiationResistance],
    ['GAS RESIST', effects?.gasResistance],
    ['POISON RESIST', effects?.poisonResistance],
    ['ELECTRICITY RESIST', effects?.electricityResistance],
  ];
  const resistances = resistanceFields.flatMap(([label, value]) => {
    const formatted = numericModifier(label, value, '%');
    return formatted ? [formatted] : [];
  });
  const gasProtection = [
    numericModifier('INHALED GAS', armor.gasResistanceInhaled, '%'),
    numericModifier('CONTACT GAS', armor.gasResistanceContact, '%'),
  ].filter((value): value is string => value !== null);
  lines.push(...special, ...skills, ...resistances, ...gasProtection);
  if (armor.ignoresLightPenalties) lines.push('Ignores light penalties');
  if (armor.integratedHelmet) lines.push('Includes an integrated helmet');
  return lines;
}
