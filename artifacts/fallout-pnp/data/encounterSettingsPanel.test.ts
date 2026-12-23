import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampEncounterSettingsHeight,
  defaultEncounterSettingsHeight,
  ENCOUNTER_SETTINGS_DEFAULT_HEIGHT_FRACTION,
  ENCOUNTER_SETTINGS_MAX_HEIGHT_FRACTION,
  ENCOUNTER_SETTINGS_MIN_HEIGHT,
} from './encounterSettingsPanel.ts';

test('encounter settings opens near one third and clamps to the 56–85% range', () => {
  assert.equal(defaultEncounterSettingsHeight(900), Math.round(900 * ENCOUNTER_SETTINGS_DEFAULT_HEIGHT_FRACTION));
  assert.equal(clampEncounterSettingsHeight(10, 900), ENCOUNTER_SETTINGS_MIN_HEIGHT);
  assert.equal(
    clampEncounterSettingsHeight(900, 900),
    Math.round(900 * ENCOUNTER_SETTINGS_MAX_HEIGHT_FRACTION),
  );
});

test('encounter settings height clamps safely when viewport dimensions change', () => {
  assert.equal(clampEncounterSettingsHeight(600, 500), Math.round(500 * ENCOUNTER_SETTINGS_MAX_HEIGHT_FRACTION));
  assert.equal(clampEncounterSettingsHeight(Number.NaN, 500), ENCOUNTER_SETTINGS_MIN_HEIGHT);
});
