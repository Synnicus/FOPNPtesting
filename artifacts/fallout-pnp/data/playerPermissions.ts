/**
 * Player-restriction policy for multiplayer clients.
 *
 * The GM's "Restrict Players to Assigned Character & Turn" option is synced to every
 * player client. When it is on, a player client may browse everything but can only
 * change its own assigned character, place/move its own token, and act on its own turn.
 * The policy is applied at the AppContext action layer so every screen is covered.
 */
export interface PlayerPermissionState {
  /** True only on a player client while the GM restriction is enabled. */
  restricted: boolean;
  selfCharacterId: string | null;
  /** Character whose initiative entry is currently active (from the GM's live state). */
  activeCharacterId: string | null;
  combatActive: boolean;
}

/** Share the GM's restriction switch with controls that are not AppContext actions. */
export function playerControlsRestricted(
  role: 'host' | 'player' | null,
  restrictionsEnabled: boolean,
): boolean {
  return role === 'player' && restrictionsEnabled;
}

export const UNRESTRICTED: PlayerPermissionState = {
  restricted: false,
  selfCharacterId: null,
  activeCharacterId: null,
  combatActive: false,
};

let current: PlayerPermissionState = UNRESTRICTED;
let denied: (message: string) => void = () => {};
const listeners = new Set<() => void>();

export function getPlayerPermissions(): PlayerPermissionState {
  return current;
}

export function setPlayerPermissions(next: PlayerPermissionState): void {
  if (next.restricted === current.restricted
    && next.selfCharacterId === current.selfCharacterId
    && next.activeCharacterId === current.activeCharacterId
    && next.combatActive === current.combatActive) return;
  current = next;
  listeners.forEach(listener => listener());
}

export function subscribePlayerPermissions(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setPlayerPermissionDeniedHandler(handler: ((message: string) => void) | null): void {
  denied = handler ?? (() => {});
}

/** Catalog, campaign, rules and initiative management that only the GM may change. */
export const GM_ONLY_ACTIONS = [
  'importCampaign', 'saveCampaignTools', 'saveCampaignCurrencies', 'saveCampaignMerchantShops',
  'adjustCharacterCaps', 'awardCapsToParty', 'generateDefeatedEnemyLoot',
  'saveCustomRules', 'saveCustomCombatVoiceProfiles',
  'saveCustomCombatWeaponSoundProfiles', 'saveCustomRaces', 'saveCampaignRaceTags', 'saveCampaignStatuses',
  'saveCampaignChemTags', 'moveCharacter', 'importIndividualCharacterBundle',
  'addCustomWeapon', 'updateCustomWeapon', 'deleteCustomWeapon',
  'addCustomArmor', 'updateCustomArmor', 'deleteCustomArmor',
  'addCustomAmmo', 'updateCustomAmmo', 'deleteCustomAmmo',
  'addCustomConsumable', 'updateCustomConsumable', 'deleteCustomConsumable',
  'addCustomTool', 'updateCustomTool', 'deleteCustomTool',
  'addCustomVehicle', 'updateCustomVehicle', 'deleteCustomVehicle',
  'addCustomBestiaryTemplate', 'removeCustomBestiaryTemplate', 'saveBuiltInBestiaryOverride',
  'removeBuiltInBestiaryTemplate', 'restoreBuiltInBestiaryDefaults', 'setBestiaryPortrait', 'setVehicleCatalogPortrait',
  'startCombat', 'endCombat', 'addInitiativeEntry', 'removeInitiativeEntry', 'updateInitiativeEntry',
  'moveInitiativeEntry', 'nextRound', 'setActiveEntry', 'clearCombatLogEntries',
  'createTacticalMap', 'renameTacticalMap', 'duplicateTacticalMap', 'deleteTacticalMap', 'selectTacticalMap',
  'updateObstacleLibrary', 'setHardcoreRadiationRules', 'setVehicleCrashExitMode',
  'setMissingExplosiveBlastZoneHouseRule', 'setAutomaticInventoryTrackingEnabled', 'setAmmoWeightProfile',
  'setAreaProfileRangeOverride', 'setMutantGhoulRadiationRules', 'setGhoulRadiationHealingOption',
] as const;

/** Actions whose first argument is a character id that must be the player's own character. */
export const OWN_CHARACTER_ACTIONS = [
  'deleteCharacter', 'cloneCharacter', 'claimLootDrop', 'purchaseMerchantStock',
] as const;

/** Actions the player may only perform as their own character, and only on that character's turn. */
export const TURN_GATED_ACTIONS = [
  'spendAP', 'spendAttackResources', 'spendAmmo', 'reloadWeapon', 'recordTacticalAttack', 'moveTacticalToken',
] as const;

const GM_ONLY = new Set<string>(GM_ONLY_ACTIONS);
const OWN_CHARACTER = new Set<string>(OWN_CHARACTER_ACTIONS);
const TURN_GATED = new Set<string>(TURN_GATED_ACTIONS);

export const DENIED_GM_ONLY = 'The GM has restricted this action to the GM.';
export const DENIED_NO_CHARACTER = 'The GM has not assigned you a character yet.';
export const DENIED_NOT_OWN = 'You can only manage your own assigned character.';
export const DENIED_NOT_TURN = 'It is not your character’s turn.';

function turnDenial(state: PlayerPermissionState, characterId: unknown): string | null {
  if (!state.selfCharacterId) return DENIED_NO_CHARACTER;
  if (characterId !== state.selfCharacterId) return DENIED_NOT_OWN;
  if (state.combatActive && state.activeCharacterId !== state.selfCharacterId) return DENIED_NOT_TURN;
  return null;
}

/** Returns a denial message, or null when the action is allowed. */
export function evaluatePlayerAction(
  state: PlayerPermissionState,
  action: string,
  args: readonly unknown[],
): string | null {
  if (!state.restricted) return null;
  if (GM_ONLY.has(action)) return DENIED_GM_ONLY;
  if (OWN_CHARACTER.has(action)) {
    if (!state.selfCharacterId) return DENIED_NO_CHARACTER;
    return args[0] === state.selfCharacterId ? null : DENIED_NOT_OWN;
  }
  if (action === 'updateCharacter') {
    if (!state.selfCharacterId) return DENIED_NO_CHARACTER;
    return (args[0] as { id?: string } | undefined)?.id === state.selfCharacterId ? null : DENIED_NOT_OWN;
  }
  if (action === 'nextTurn') {
    if (!state.selfCharacterId) return DENIED_NO_CHARACTER;
    return !state.combatActive || state.activeCharacterId === state.selfCharacterId ? null : DENIED_NOT_TURN;
  }
  if (action === 'addCharacter') {
    return (args[0] as { type?: string } | undefined)?.type === 'pc' ? null : DENIED_GM_ONLY;
  }
  if (action === 'applyCombatDamage') {
    const attacker = args[6];
    return attacker === undefined ? null : turnDenial(state, attacker);
  }
  if (action === 'applyAreaAttack') {
    const attacker = args[2];
    return attacker === undefined ? null : turnDenial(state, attacker);
  }
  if (TURN_GATED.has(action)) return turnDenial(state, args[0]);
  return null;
}

interface BoardLike { tokens: { characterId: string; q: number; r: number }[]; [key: string]: unknown }

/** A player may only add/move/remove their own token, and may only reposition it on their turn. */
export function evaluateBoardUpdate(
  state: PlayerPermissionState,
  before: BoardLike,
  after: BoardLike,
): string | null {
  if (!state.restricted || before === after) return null;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    if (key !== 'tokens' && before[key] !== after[key]) return DENIED_GM_ONLY;
  }
  const own = state.selfCharacterId;
  const beforeById = new Map(before.tokens.map(token => [token.characterId, token]));
  const afterById = new Map(after.tokens.map(token => [token.characterId, token]));
  for (const id of new Set([...beforeById.keys(), ...afterById.keys()])) {
    const a = beforeById.get(id);
    const b = afterById.get(id);
    if (a === b) continue;
    if (!own) return DENIED_NO_CHARACTER;
    if (id !== own) return DENIED_NOT_OWN;
    if (a && b && (a.q !== b.q || a.r !== b.r) && state.combatActive && state.activeCharacterId !== own) {
      return DENIED_NOT_TURN;
    }
  }
  return null;
}

const wrapperCache = new WeakMap<(...args: never[]) => unknown, (...args: unknown[]) => unknown>();

/** Wrap restricted AppContext actions; wrappers are cached so callback identity stays stable. */
export function guardAppActions<T extends object>(value: T): T {
  const next = { ...value } as Record<string, unknown>;
  const guarded = new Set<string>([
    ...GM_ONLY_ACTIONS, ...OWN_CHARACTER_ACTIONS, ...TURN_GATED_ACTIONS,
    'updateCharacter', 'addCharacter', 'nextTurn', 'applyCombatDamage', 'applyAreaAttack', 'updateTacticalBoard',
  ]);
  for (const key of guarded) {
    const fn = next[key];
    if (typeof fn !== 'function') continue;
    const original = fn as (...args: unknown[]) => unknown;
    let wrapper = wrapperCache.get(original as (...args: never[]) => unknown);
    if (!wrapper) {
      wrapper = (...args: unknown[]) => {
        const state = getPlayerPermissions();
        if (key === 'updateTacticalBoard') {
          const update = args[0] as (board: BoardLike) => BoardLike;
          return original((board: BoardLike) => {
            const result = update(board);
            const reason = evaluateBoardUpdate(getPlayerPermissions(), board, result);
            if (reason) { denied(reason); return board; }
            return result;
          });
        }
        const reason = evaluatePlayerAction(state, key, args);
        if (reason) {
          if (key === 'moveTacticalToken') throw new Error(reason);
          denied(reason);
          return key.startsWith('spend') || key === 'reloadWeapon' ? false : undefined;
        }
        return original(...args);
      };
      wrapperCache.set(original as (...args: never[]) => unknown, wrapper);
    }
    next[key] = wrapper;
  }
  return next as unknown as T;
}
