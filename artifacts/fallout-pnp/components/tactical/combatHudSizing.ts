export interface CombatHudSizingInput {
  availableWidth: number;
  weaponCount: number;
  modeCount: number;
  hasReload: boolean;
  compact: boolean;
  horizontalLayout: boolean;
}

export interface CombatHudSizing {
  availableWidth: number;
  weaponGap: number;
  modeGap: number;
  weaponButtonWidth: number;
  selectedWeaponButtonWidth: number;
  reloadButtonWidth: number;
  modeButtonWidth: number;
  stackSelectedControls: boolean;
}

export function calculateCombatHudSizing({
  availableWidth,
  weaponCount,
  modeCount,
  hasReload,
  compact,
  horizontalLayout,
}: CombatHudSizingInput): CombatHudSizing {
  const width = Number.isFinite(availableWidth) ? Math.max(0, availableWidth) : 0;
  const slots = Number.isFinite(weaponCount) ? Math.max(0, Math.floor(weaponCount)) : 0;
  const modes = Number.isFinite(modeCount) ? Math.max(0, Math.floor(modeCount)) : 0;
  const canReload = hasReload && slots > 0;
  const weaponGap = compact ? 4 : 6;
  const modeGap = compact ? 4 : 5;

  const maxWeaponWidth = horizontalLayout
    ? slots > 3
      ? compact ? 72 : 88
      : slots > 2
        ? compact ? 84 : 100
        : compact ? 104 : 124
    : compact ? 110 : 168;
  const minWeaponWidth = horizontalLayout
    ? compact ? 42 : 54
    : compact ? 60 : 94;
  const minReloadWidth = horizontalLayout
    ? compact ? 30 : 38
    : compact ? 58 : 88;
  const maxReloadWidth = horizontalLayout
    ? compact ? 64 : 76
    : compact ? 82 : 112;
  const stackSelectedControls = canReload
    && width < minWeaponWidth + minReloadWidth + weaponGap;

  let weaponButtonWidth = 0;
  let selectedWeaponButtonWidth = 0;
  let reloadButtonWidth = 0;

  if (slots > 0 && stackSelectedControls) {
    weaponButtonWidth = Math.min(maxWeaponWidth, width);
    selectedWeaponButtonWidth = width;
    reloadButtonWidth = width;
  } else if (slots > 0) {
    reloadButtonWidth = canReload
      ? Math.min(
        maxReloadWidth,
        width,
        Math.max(minReloadWidth, Math.round(width * 0.3)),
        Math.max(0, width - minWeaponWidth - weaponGap),
      )
      : 0;
    const selectedWidth = Math.max(0, width - reloadButtonWidth - (canReload ? weaponGap : 0));
    weaponButtonWidth = Math.min(maxWeaponWidth, selectedWidth);
    selectedWeaponButtonWidth = weaponButtonWidth;
  }

  const maxModeWidth = horizontalLayout
    ? compact ? 82 : 104
    : compact ? 110 : 140;
  const minModeWidth = horizontalLayout
    ? compact ? 38 : 50
    : compact ? 47 : 68;
  const fitModeWidth = modes > 0
    ? (width - modeGap * Math.max(0, modes - 1)) / modes
    : 0;
  const modeButtonWidth = modes > 0
    ? Math.min(width, maxModeWidth, Math.max(minModeWidth, fitModeWidth))
    : 0;

  return {
    availableWidth: width,
    weaponGap,
    modeGap,
    weaponButtonWidth,
    selectedWeaponButtonWidth,
    reloadButtonWidth,
    modeButtonWidth,
    stackSelectedControls,
  };
}
