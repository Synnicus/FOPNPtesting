export interface SkillCheckResult {
  roll: number;
  target: number;
  success: boolean;
  margin: number;
}

export function clampSkillChance(value: number): number {
  return Math.max(0, Math.min(100, Math.floor(Number.isFinite(value) ? value : 0)));
}

export function calculateSkillCheckTarget(
  effectiveSkill: number,
  injuryPenalty = 0,
  carriedToolBonus = 0,
  customPerkBonus = 0,
): number {
  return clampSkillChance(effectiveSkill + injuryPenalty + carriedToolBonus + customPerkBonus);
}

/** Fallout PnP skill checks use a percentile roll under the effective skill. */
export function resolveSkillCheck(roll: number, skillChance: number): SkillCheckResult {
  const normalizedRoll = Math.max(1, Math.min(100, Math.floor(Number.isFinite(roll) ? roll : 100)));
  const target = clampSkillChance(skillChance);
  return {
    roll: normalizedRoll,
    target,
    success: normalizedRoll <= target,
    margin: target - normalizedRoll,
  };
}

export function rollSkillCheck(skillChance: number, random: () => number = Math.random): SkillCheckResult {
  return resolveSkillCheck(Math.floor(random() * 100) + 1, skillChance);
}
