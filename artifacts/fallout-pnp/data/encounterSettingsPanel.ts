export const ENCOUNTER_SETTINGS_MIN_HEIGHT = 56;
export const ENCOUNTER_SETTINGS_DEFAULT_HEIGHT_FRACTION = 0.33;
export const ENCOUNTER_SETTINGS_MAX_HEIGHT_FRACTION = 0.85;

export function clampEncounterSettingsHeight(height: number, viewportHeight: number): number {
  const viewport = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0;
  const maxHeight = Math.max(
    ENCOUNTER_SETTINGS_MIN_HEIGHT,
    Math.round(viewport * ENCOUNTER_SETTINGS_MAX_HEIGHT_FRACTION),
  );
  const value = Number.isFinite(height) ? height : ENCOUNTER_SETTINGS_MIN_HEIGHT;
  return Math.min(maxHeight, Math.max(ENCOUNTER_SETTINGS_MIN_HEIGHT, value));
}

export function defaultEncounterSettingsHeight(viewportHeight: number): number {
  return clampEncounterSettingsHeight(
    Math.round(viewportHeight * ENCOUNTER_SETTINGS_DEFAULT_HEIGHT_FRACTION),
    viewportHeight,
  );
}
