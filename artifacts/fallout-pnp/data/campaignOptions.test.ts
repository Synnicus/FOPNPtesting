import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CAMPAIGN_OPTIONS,
  normalizeCampaignOptions,
} from './campaignOptions.ts';

test('campaign options provide stable Western and disabled-radio defaults', () => {
  assert.deepEqual(normalizeCampaignOptions({}), DEFAULT_CAMPAIGN_OPTIONS);
  assert.deepEqual(normalizeCampaignOptions(null), DEFAULT_CAMPAIGN_OPTIONS);
});

test('campaign options preserve explicit preferences and normalize invalid values', () => {
  assert.deepEqual(normalizeCampaignOptions({
    visualTheme: 'eastern',
    systemSoundsEnabled: false,
    combatSoundsEnabled: false,
    combatSoundsVolume: 0.35,
    musicEnabled: false,
    musicVolume: 0.35,
  }), {
    visualTheme: 'eastern',
    systemSoundsEnabled: false,
    combatSoundsEnabled: false,
    combatSoundsVolume: 0.35,
    musicEnabled: false,
    musicVolume: 0.35,
    missingExplosiveBlastZoneHouseRule: false,
    automaticInventoryTrackingEnabled: false,
    ammoWeightEnabled: false,
    aimingSpendsAP: true,
    floatingCombatTextEnabled: true,
    fo3LocalAssetsEnabled: false,
    mutantGhoulRadiationRules: false,
    ghoulRadiationHealingOption: 1,
    vehicleCrashExitMode: 'automatic',
  });
  assert.deepEqual(normalizeCampaignOptions({
    visualTheme: 'unknown',
    systemSoundsEnabled: 'off',
    combatSoundsEnabled: 'off',
    combatSoundsVolume: 2,
    musicEnabled: null,
  }), DEFAULT_CAMPAIGN_OPTIONS);
});

test('combat sound volume defaults safely and accepts only values from zero through one', () => {
  assert.equal(normalizeCampaignOptions({}).combatSoundsVolume, 1);
  assert.equal(normalizeCampaignOptions({ combatSoundsVolume: 0 }).combatSoundsVolume, 0);
  assert.equal(normalizeCampaignOptions({ combatSoundsVolume: 1 }).combatSoundsVolume, 1);
  assert.equal(normalizeCampaignOptions({ combatSoundsVolume: -0.1 }).combatSoundsVolume, 1);
  assert.equal(normalizeCampaignOptions({ combatSoundsVolume: Number.NaN }).combatSoundsVolume, 1);
});

test('legacy music placeholder is migrated to disabled Vault Radio with a safe volume', () => {
  assert.deepEqual(normalizeCampaignOptions({
    musicEnabled: true,
  }), DEFAULT_CAMPAIGN_OPTIONS);
  assert.deepEqual(normalizeCampaignOptions({
    musicEnabled: true,
    musicVolume: 0.72,
  }), {
    ...DEFAULT_CAMPAIGN_OPTIONS,
    musicEnabled: true,
    musicVolume: 0.72,
  });
  assert.deepEqual(normalizeCampaignOptions({
    musicEnabled: true,
    musicVolume: 1.5,
  }), DEFAULT_CAMPAIGN_OPTIONS);
});

test('campaign options persist the mutant radiation toggle and selected Ghoul rule', () => {
  assert.deepEqual(normalizeCampaignOptions({
    mutantGhoulRadiationRules: true,
    ghoulRadiationHealingOption: 3,
  }), {
    ...DEFAULT_CAMPAIGN_OPTIONS,
    mutantGhoulRadiationRules: true,
    ghoulRadiationHealingOption: 3,
  });
  assert.deepEqual(normalizeCampaignOptions({
    mutantGhoulRadiationRules: 'on',
    ghoulRadiationHealingOption: 9,
  }), DEFAULT_CAMPAIGN_OPTIONS);
});

test('the missing explosive blast-zone house rule defaults off and only accepts booleans', () => {
  assert.equal(normalizeCampaignOptions({}).missingExplosiveBlastZoneHouseRule, false);
  assert.equal(normalizeCampaignOptions({ missingExplosiveBlastZoneHouseRule: true }).missingExplosiveBlastZoneHouseRule, true);
  assert.equal(normalizeCampaignOptions({ missingExplosiveBlastZoneHouseRule: false }).missingExplosiveBlastZoneHouseRule, false);
  assert.equal(normalizeCampaignOptions({ missingExplosiveBlastZoneHouseRule: 'enabled' }).missingExplosiveBlastZoneHouseRule, false);
});

test('automatic inventory tracking defaults off and migrates the legacy ammo-only setting', () => {
  assert.equal(normalizeCampaignOptions({}).automaticInventoryTrackingEnabled, false);
  assert.equal(
    normalizeCampaignOptions({ bulletTrackingEnabled: true }).automaticInventoryTrackingEnabled,
    true,
  );
  assert.equal(
    normalizeCampaignOptions({
      bulletTrackingEnabled: true,
      automaticInventoryTrackingEnabled: false,
    }).automaticInventoryTrackingEnabled,
    false,
  );
  assert.equal(
    normalizeCampaignOptions({ automaticInventoryTrackingEnabled: true }).automaticInventoryTrackingEnabled,
    true,
  );
});

test('ammunition weight rules default off and accept only explicit boolean values', () => {
  assert.equal(normalizeCampaignOptions({}).ammoWeightEnabled, false);
  assert.equal(normalizeCampaignOptions({ ammoWeightEnabled: true }).ammoWeightEnabled, true);
  assert.equal(normalizeCampaignOptions({ ammoWeightEnabled: false }).ammoWeightEnabled, false);
  assert.equal(normalizeCampaignOptions({ ammoWeightEnabled: 'on' }).ammoWeightEnabled, false);
});

test('aiming costs attack AP is on by default and respects saved choices', () => {
  assert.equal(normalizeCampaignOptions(undefined).aimingSpendsAP, true);
  assert.equal(normalizeCampaignOptions({ aimingSpendsAP: false }).aimingSpendsAP, false);
  assert.equal(normalizeCampaignOptions({ aimingSpendsAP: 'no' }).aimingSpendsAP, true);
});

test('floating combat text defaults on and restores explicit campaign choices', () => {
  assert.equal(normalizeCampaignOptions(undefined).floatingCombatTextEnabled, true);
  assert.equal(normalizeCampaignOptions({ floatingCombatTextEnabled: false }).floatingCombatTextEnabled, false);
  assert.equal(normalizeCampaignOptions({ floatingCombatTextEnabled: 'yes' }).floatingCombatTextEnabled, true);
});
