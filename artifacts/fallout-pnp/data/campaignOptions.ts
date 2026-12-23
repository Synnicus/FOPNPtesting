import {
  normalizeGhoulRadiationHealingOption,
  type GhoulRadiationHealingOption,
} from './radiation.ts';

export type CampaignVisualTheme = 'western' | 'eastern';
export type VehicleCrashExitMode = 'automatic' | 'prompt' | 'never';

export interface CampaignOptions {
  visualTheme: CampaignVisualTheme;
  systemSoundsEnabled: boolean;
  combatSoundsEnabled: boolean;
  combatVoiceVolume: number;
  combatEffectsVolume: number;
  musicEnabled: boolean;
  musicVolume: number;
  /** Show local playback controls in the Combat Visualizer while Vault Radio is enabled. */
  combatVisualizerRadioControlsEnabled: boolean;
  /** Give built-in explosive ammo without manual blast zones a temporary 5m radius. */
  missingExplosiveBlastZoneHouseRule: boolean;
  /** Track reserve rounds and consume carried items when they are used. */
  automaticInventoryTrackingEnabled: boolean;
  /** Include ammunition package weight in carried inventory. */
  ammoWeightEnabled: boolean;
  /** Manual rule: aiming at a creature costs the AP the attack itself would cost, spent when the target is chosen. */
  aimingSpendsAP: boolean;
  /** Show animated combat outcomes above tokens in both tactical board views. */
  floatingCombatTextEnabled: boolean;
  /** Experimental: replace 2D standees with models read from the user's own Fallout 3 / New Vegas files. */
  fo3LocalAssetsEnabled: boolean;
  mutantGhoulRadiationRules: boolean;
  ghoulRadiationHealingOption: GhoulRadiationHealingOption;
  /** Whether occupants are forced out of vehicles after a ground crash. */
  vehicleCrashExitMode: VehicleCrashExitMode;
  /** Resolve piloted vehicle movement during the assigned driver's initiative turn. */
  vehicleMovesOnDriverTurn: boolean;
}

export const DEFAULT_CAMPAIGN_OPTIONS: CampaignOptions = {
  visualTheme: 'western',
  systemSoundsEnabled: true,
  combatSoundsEnabled: true,
  combatVoiceVolume: 1,
  combatEffectsVolume: 1,
  musicEnabled: false,
  musicVolume: 0.5,
  combatVisualizerRadioControlsEnabled: true,
  missingExplosiveBlastZoneHouseRule: false,
  automaticInventoryTrackingEnabled: false,
  ammoWeightEnabled: false,
  aimingSpendsAP: true,
  floatingCombatTextEnabled: true,
  fo3LocalAssetsEnabled: false,
  mutantGhoulRadiationRules: false,
  ghoulRadiationHealingOption: 1,
  vehicleCrashExitMode: 'automatic',
  vehicleMovesOnDriverTurn: false,
};

export function normalizeCampaignOptions(value: unknown): CampaignOptions {
  const options = typeof value === 'object' && value !== null
    ? value as Record<string, unknown>
    : {};
  const hasValidMusicVolume = typeof options.musicVolume === 'number'
    && Number.isFinite(options.musicVolume)
    && options.musicVolume >= 0
    && options.musicVolume <= 1;
  const validVolume = (volume: unknown): volume is number =>
    typeof volume === 'number' && Number.isFinite(volume) && volume >= 0 && volume <= 1;
  const legacyCombatVolume = validVolume(options.combatSoundsVolume) ? options.combatSoundsVolume : undefined;
  return {
    visualTheme: options.visualTheme === 'eastern' ? 'eastern' : 'western',
    systemSoundsEnabled: typeof options.systemSoundsEnabled === 'boolean'
      ? options.systemSoundsEnabled
      : DEFAULT_CAMPAIGN_OPTIONS.systemSoundsEnabled,
    // A partial import can save a custom volume without a toggle value; keep
    // the toggle's default independent from the saved volume.
    combatSoundsEnabled: typeof options.combatSoundsEnabled === 'boolean'
      ? options.combatSoundsEnabled
      : DEFAULT_CAMPAIGN_OPTIONS.combatSoundsEnabled,
    // Older campaigns used one combined volume. Apply it to both new channels.
    combatVoiceVolume: validVolume(options.combatVoiceVolume)
      ? options.combatVoiceVolume
      : legacyCombatVolume ?? DEFAULT_CAMPAIGN_OPTIONS.combatVoiceVolume,
    combatEffectsVolume: validVolume(options.combatEffectsVolume)
      ? options.combatEffectsVolume
      : legacyCombatVolume ?? DEFAULT_CAMPAIGN_OPTIONS.combatEffectsVolume,
    // Older versions exposed a placeholder Music toggle but had no playback.
    // Its old default was on, so treat states without a saved volume as legacy
    // and keep Vault Radio off after upgrading.
    musicEnabled: hasValidMusicVolume && typeof options.musicEnabled === 'boolean'
      ? options.musicEnabled
      : DEFAULT_CAMPAIGN_OPTIONS.musicEnabled,
    musicVolume: hasValidMusicVolume
      ? options.musicVolume as number
      : DEFAULT_CAMPAIGN_OPTIONS.musicVolume,
    combatVisualizerRadioControlsEnabled: typeof options.combatVisualizerRadioControlsEnabled === 'boolean'
      ? options.combatVisualizerRadioControlsEnabled
      : DEFAULT_CAMPAIGN_OPTIONS.combatVisualizerRadioControlsEnabled,
    missingExplosiveBlastZoneHouseRule: typeof options.missingExplosiveBlastZoneHouseRule === 'boolean'
      ? options.missingExplosiveBlastZoneHouseRule
      : DEFAULT_CAMPAIGN_OPTIONS.missingExplosiveBlastZoneHouseRule,
    // Migrate the former ammo-only option without changing existing campaign behavior.
    automaticInventoryTrackingEnabled: typeof options.automaticInventoryTrackingEnabled === 'boolean'
      ? options.automaticInventoryTrackingEnabled
      : typeof options.bulletTrackingEnabled === 'boolean'
        ? options.bulletTrackingEnabled
        : DEFAULT_CAMPAIGN_OPTIONS.automaticInventoryTrackingEnabled,
    aimingSpendsAP: typeof options.aimingSpendsAP === 'boolean'
      ? options.aimingSpendsAP
      : DEFAULT_CAMPAIGN_OPTIONS.aimingSpendsAP,
    floatingCombatTextEnabled: typeof options.floatingCombatTextEnabled === 'boolean'
      ? options.floatingCombatTextEnabled
      : DEFAULT_CAMPAIGN_OPTIONS.floatingCombatTextEnabled,
    ammoWeightEnabled: typeof options.ammoWeightEnabled === 'boolean'
      ? options.ammoWeightEnabled
      : DEFAULT_CAMPAIGN_OPTIONS.ammoWeightEnabled,
    fo3LocalAssetsEnabled: options.fo3LocalAssetsEnabled === true,
    mutantGhoulRadiationRules: typeof options.mutantGhoulRadiationRules === 'boolean'
      ? options.mutantGhoulRadiationRules
      : DEFAULT_CAMPAIGN_OPTIONS.mutantGhoulRadiationRules,
    ghoulRadiationHealingOption: normalizeGhoulRadiationHealingOption(options.ghoulRadiationHealingOption),
    vehicleCrashExitMode: options.vehicleCrashExitMode === 'prompt' || options.vehicleCrashExitMode === 'never'
      ? options.vehicleCrashExitMode
      : DEFAULT_CAMPAIGN_OPTIONS.vehicleCrashExitMode,
    vehicleMovesOnDriverTurn: typeof options.vehicleMovesOnDriverTurn === 'boolean'
      ? options.vehicleMovesOnDriverTurn
      : DEFAULT_CAMPAIGN_OPTIONS.vehicleMovesOnDriverTurn,
  };
}
