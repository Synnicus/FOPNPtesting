import type {
  AddictionStatusId as CharacterAddictionStatusId,
  CampaignStatusDefinition,
  Character,
  CharacterAddiction,
  SPECIALStats,
} from '../context/types.ts';

export type AddictionStatusId = CharacterAddictionStatusId;

export const CONDITION_IDS = {
  dependent: 'dependent',
  minorWithdrawal: 'minorWithdrawal',
  majorWithdrawal: 'majorWithdrawal',
  addictionRecovery: 'addictionRecovery',
  drunk: 'drunk',
} as const;

export const ADDICTION_STATUS_IDS = [
  CONDITION_IDS.dependent,
  CONDITION_IDS.minorWithdrawal,
  CONDITION_IDS.majorWithdrawal,
  CONDITION_IDS.addictionRecovery,
] as const;

export type ConditionId = typeof CONDITION_IDS[keyof typeof CONDITION_IDS];

export function isAddictionStatusId(id: string): id is AddictionStatusId {
  return ADDICTION_STATUS_IDS.some(statusId => statusId === id);
}

const SPECIAL_MOD_KEYS = ['strength', 'perception', 'endurance', 'charisma', 'intelligence', 'agility', 'luck'];
function isSpecialMods(value: unknown): boolean {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(value).every(([key, amount]) =>
      SPECIAL_MOD_KEYS.includes(key) && typeof amount === 'number' && Number.isFinite(amount) && Math.abs(amount) <= 20);
}

export function isCharacterAddiction(value: unknown): value is CharacterAddiction {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.chemId === 'string'
    && record.chemId.trim().length > 0
    && record.chemId.length <= 128
    && (record.lastKnownChemName === undefined
      || typeof record.lastKnownChemName === 'string'
      && record.lastKnownChemName.trim().length > 0
      && record.lastKnownChemName.length <= 200)
    && typeof record.stage === 'string'
    && isAddictionStatusId(record.stage)
    && (record.withdrawalMods === undefined || isSpecialMods(record.withdrawalMods))
    && ['withdrawalStartedAtCampaignMinute', 'nextRecoveryCheckAtCampaignMinute'].every(key =>
      record[key] === undefined || (typeof record[key] === 'number' && Number.isFinite(record[key]) && record[key] >= 0))
    && ['recoverySuccesses', 'recoveryFailures'].every(key =>
      record[key] === undefined || (Number.isInteger(record[key]) && (record[key] as number) >= 0 && (record[key] as number) <= 5));
}

export function isCharacterAddictionList(value: unknown): value is CharacterAddiction[] {
  return Array.isArray(value)
    && value.length <= 200
    && value.every(isCharacterAddiction)
    && new Set(value.map(addiction => addiction.chemId)).size === value.length;
}

export function normalizeCharacterAddictions(value: unknown): CharacterAddiction[] {
  if (!Array.isArray(value)) return [];
  const byChemId = new Map<string, CharacterAddiction>();
  for (const entry of value) {
    if (isCharacterAddiction(entry)) {
      byChemId.set(entry.chemId, {
        chemId: entry.chemId,
        stage: entry.stage,
        ...(entry.withdrawalMods ? { withdrawalMods: { ...entry.withdrawalMods } } : {}),
        ...(entry.lastKnownChemName ? { lastKnownChemName: entry.lastKnownChemName } : {}),
        ...(entry.withdrawalStartedAtCampaignMinute !== undefined
          ? { withdrawalStartedAtCampaignMinute: entry.withdrawalStartedAtCampaignMinute } : {}),
        ...(entry.recoverySuccesses !== undefined ? { recoverySuccesses: entry.recoverySuccesses } : {}),
        ...(entry.recoveryFailures !== undefined ? { recoveryFailures: entry.recoveryFailures } : {}),
        ...(entry.nextRecoveryCheckAtCampaignMinute !== undefined
          ? { nextRecoveryCheckAtCampaignMinute: entry.nextRecoveryCheckAtCampaignMinute } : {}),
      });
    }
  }
  return [...byChemId.values()];
}

export function setCharacterAddiction(
  addictions: readonly CharacterAddiction[] | undefined,
  chemId: string,
  stage: AddictionStatusId,
  lastKnownChemName?: string,
  withdrawalMods?: Partial<SPECIALStats>,
): CharacterAddiction[] {
  const normalizedId = chemId.trim();
  if (!normalizedId) return [...(addictions ?? [])];
  const existing = addictions?.find(addiction => addiction.chemId === normalizedId);
  const savedName = lastKnownChemName?.trim() || existing?.lastKnownChemName;
  return [
    ...(addictions ?? []).filter(addiction => addiction.chemId !== normalizedId),
    {
      ...(existing && stage !== 'dependent' && existing.withdrawalStartedAtCampaignMinute !== undefined
        ? { withdrawalStartedAtCampaignMinute: existing.withdrawalStartedAtCampaignMinute }
        : {}),
      ...(existing && stage !== 'dependent' && existing.recoverySuccesses !== undefined
        ? { recoverySuccesses: existing.recoverySuccesses }
        : {}),
      ...(existing && stage !== 'dependent' && existing.recoveryFailures !== undefined
        ? { recoveryFailures: existing.recoveryFailures }
        : {}),
      ...(existing && stage !== 'dependent' && existing.nextRecoveryCheckAtCampaignMinute !== undefined
        ? { nextRecoveryCheckAtCampaignMinute: existing.nextRecoveryCheckAtCampaignMinute }
        : {}),
      chemId: normalizedId,
      stage,
      ...((withdrawalMods ?? existing?.withdrawalMods) ? { withdrawalMods: { ...(withdrawalMods ?? existing?.withdrawalMods) } } : {}),
      ...(savedName ? { lastKnownChemName: savedName } : {}) },
  ];
}

export function rememberDeletedChemName(
  addictions: readonly CharacterAddiction[] | undefined,
  chemId: string,
  chemName: string,
): CharacterAddiction[] | undefined {
  const name = chemName.trim();
  if (!name || !addictions?.some(addiction => addiction.chemId === chemId)) {
    return addictions ? [...addictions] : undefined;
  }
  return addictions.map(addiction => addiction.chemId === chemId
    ? { ...addiction, lastKnownChemName: name }
    : addiction);
}

export interface ConditionDefinition {
  id: string;
  name: string;
  description: string;
  statMods: Partial<SPECIALStats>;
  blocksHealing: boolean;
  /** Present for conditions whose activation and removal are not automated. */
  control?: 'user-or-gm';
  /** Identifies the chem for computed per-addiction status rows. */
  sourceChemId?: string;
}

export const CONDITION_DEFINITIONS: readonly ConditionDefinition[] = [
  {
    id: CONDITION_IDS.dependent,
    name: 'Chem Dependency',
    description: 'Dependent on this chem. Withdrawal begins when the supply runs out.',
    statMods: {},
    blocksHealing: false,
  },
  {
    id: CONDITION_IDS.minorWithdrawal,
    name: 'Minor Withdrawal',
    description: '−1 Agility, −1 Perception. Cannot heal while active.',
    statMods: { agility: -1, perception: -1 },
    blocksHealing: true,
  },
  {
    id: CONDITION_IDS.majorWithdrawal,
    name: 'Major Withdrawal',
    description: '−3 Agility, −3 Perception, −1 Endurance, −1 Strength. Cannot heal while active.',
    statMods: { agility: -3, perception: -3, endurance: -1, strength: -1 },
    blocksHealing: true,
  },
  {
    id: CONDITION_IDS.addictionRecovery,
    name: 'Addiction Recovery',
    description: '−1 Endurance.',
    statMods: { endurance: -1 },
    blocksHealing: false,
  },
  {
    id: CONDITION_IDS.drunk,
    name: 'Drunk',
    description:
      'Under the influence of alcohol. The manual gives no universal stat modifiers or duration; this condition is controlled explicitly by the player or GM.',
    statMods: {},
    blocksHealing: false,
    control: 'user-or-gm',
  },
] as const;

export function findBuiltInConditionNameConflict(name: string): string | undefined {
  const normalizedName = name.trim().toLowerCase();
  if (!normalizedName) return undefined;
  return CONDITION_DEFINITIONS.find(condition =>
    condition.name.trim().toLowerCase() === normalizedName)?.name;
}

export function isCampaignStatusDefinition(value: unknown): value is CampaignStatusDefinition {
  if (!value || typeof value !== 'object') return false;
  const status = value as Partial<CampaignStatusDefinition>;
  const reservedIds = new Set([
    ...Object.values(CONDITION_IDS),
    'standing', 'crouching', 'prone', 'unconscious', 'on-fire', 'in-acid', 'poisoned',
  ]);
  return typeof status.id === 'string' && status.id.startsWith('custom-status-') && !reservedIds.has(status.id)
    && typeof status.name === 'string' && !!status.name.trim()
    && typeof status.description === 'string'
    && (status.retired === undefined || typeof status.retired === 'boolean');
}

export function getAllConditionDefinitions(
  campaignStatuses: readonly CampaignStatusDefinition[] = [],
): ConditionDefinition[] {
  return [
    ...CONDITION_DEFINITIONS,
    ...campaignStatuses.map(status => ({
      id: status.id,
      name: status.name,
      description: status.description || 'Campaign-specific status. No automatic effects.',
      statMods: {},
      blocksHealing: false,
      control: 'user-or-gm' as const,
    })),
  ];
}

export interface ConditionModifiers {
  statMods: Partial<SPECIALStats>;
  blocksHealing: boolean;
  active: ConditionDefinition[];
}

export interface TemporaryDerivedDeltas {
  maxAP: number;
  armorClass: number;
  sequence: number;
}

/** Derived-stat change caused by moving from stored to working SPECIAL. */
export function computeTemporaryDerivedDeltas(
  stored: SPECIALStats,
  working: SPECIALStats,
): TemporaryDerivedDeltas {
  return {
    maxAP: Math.floor(working.agility / 2) - Math.floor(stored.agility / 2),
    armorClass: working.agility - stored.agility,
    sequence: (working.perception - stored.perception) * 2,
  };
}

export function applyTemporaryDerivedDeltas(
  stored: { maxAP: number; armorClass: number; sequence: number },
  deltas: TemporaryDerivedDeltas,
  explicit: Partial<TemporaryDerivedDeltas> = {},
): { maxAP: number; armorClass: number; sequence: number } {
  return {
    maxAP: Math.max(1, stored.maxAP + deltas.maxAP + (explicit.maxAP ?? 0)),
    armorClass: Math.max(0, stored.armorClass + deltas.armorClass + (explicit.armorClass ?? 0)),
    sequence: Math.max(0, stored.sequence + deltas.sequence + (explicit.sequence ?? 0)),
  };
}

export function getConditionDefinition(
  id: string,
  campaignStatuses: readonly CampaignStatusDefinition[] = [],
): ConditionDefinition | undefined {
  return getAllConditionDefinitions(campaignStatuses).find(condition => condition.id === id);
}

function mergeStatMods(base: Partial<SPECIALStats>, extra: Partial<SPECIALStats>): Partial<SPECIALStats> {
  const out: Partial<SPECIALStats> = { ...base };
  for (const [key, value] of Object.entries(extra) as [keyof SPECIALStats, number][]) out[key] = (out[key] ?? 0) + value;
  return out;
}

export function computeConditionModifiers(
  char: Pick<Character, 'conditions' | 'addictions'>,
  campaignStatuses: readonly CampaignStatusDefinition[] = [],
): ConditionModifiers {
  const statMods: Partial<SPECIALStats> = {};
  const active: ConditionDefinition[] = [];
  let blocksHealing = false;

  const apply = (condition: ConditionDefinition) => {
    active.push(condition);
    blocksHealing ||= condition.blocksHealing;
    for (const [key, value] of Object.entries(condition.statMods) as [keyof SPECIALStats, number][]) {
      statMods[key] = (statMods[key] ?? 0) + value;
    }
  };

  for (const id of char.conditions ?? []) {
    const condition = getConditionDefinition(id, campaignStatuses);
    if (condition) apply(condition);
  }
  for (const addiction of char.addictions ?? []) {
    const condition = getConditionDefinition(addiction.stage, campaignStatuses);
    if (!condition) continue;
    const withdrawing = addiction.stage === 'minorWithdrawal' || addiction.stage === 'majorWithdrawal';
    apply({
      ...condition,
      id: `addiction:${encodeURIComponent(addiction.chemId)}:${addiction.stage}`,
      sourceChemId: addiction.chemId,
      statMods: withdrawing && addiction.withdrawalMods
        ? mergeStatMods(condition.statMods, addiction.withdrawalMods)
        : condition.statMods,
    });
  }

  return { statMods, blocksHealing, active };
}

export function isHealingBlocked(
  char: Pick<Character, 'conditions' | 'addictions'>,
  campaignStatuses: readonly CampaignStatusDefinition[] = [],
): boolean {
  return computeConditionModifiers(char, campaignStatuses).blocksHealing;
}

export function resolveHpChange(
  char: Pick<Character, 'conditions' | 'addictions' | 'currentHp' | 'maxHp'>,
  amount: number,
  campaignStatuses: readonly CampaignStatusDefinition[] = [],
): number {
  if (amount > 0 && isHealingBlocked(char, campaignStatuses)) return char.currentHp;
  return Math.max(0, Math.min(char.maxHp, char.currentHp + amount));
}