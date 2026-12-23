import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { URL } from 'node:url';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import ts from 'typescript';
import type {
  Armor,
  BestiaryTemplate,
  CampaignChemTag,
  CampaignRuleTag,
  CampaignStatusDefinition,
  Character,
  CustomPerkDefinition,
  CustomWeaponMod,
  DamageType,
  Injury,
  InitiativeEntry,
  CustomCombatWeaponSoundProfile,
  Weapon,
  VehicleProfile,
} from '../context/types.ts';
import type { AmmoType } from './ammo.ts';
import { requestCustomAmmoDeletionConfirmation, type AmmoDeletionAlertButton } from './ammoDeletionConfirmation.ts';
import { applyBestiaryCatalogPortraits, BUILT_IN_BESTIARY, MANUAL_BESTIARY, resolveBestiaryTemplates, spawnBestiaryTemplate } from './bestiary.ts';
import { BUILT_IN_ARMOR, computeCombinedProtection } from './armor.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';
import { getCharacterRaceDefinition } from './races.ts';
import { calculateInventoryWeight } from './inventory.ts';
import {
  applyVehicleSystemDamage,
  BUILT_IN_VEHICLES,
  resolveVehiclePerformance,
  resolveVehicleRepairAttempt,
  spawnVehicleCharacter,
  vehicleNozBoosterBlockReason,
} from './vehicles.ts';
import { resolveArmorAwareSheet } from './armorEffects.ts';
import { armorHits, setArmorHits } from './armorCondition.ts';
import {
  areaProfileRange,
  buildAreaDamageZones,
  createCustomAmmoAreaDamageProfiles,
  EXPLOSIVE_AMMO_AREA_PROFILES,
} from './areaEffects.ts';
import { requestCombatImpact, type CombatImpactPlayer } from './combatImpact.ts';
import { requestCombatOutcomeSound, type CombatOutcomeSoundKind, type CombatOutcomeSoundPlayers } from './combatOutcomeSounds.ts';
import {
  createEquipmentBundle,
  createCampaignBundle,
  createCharacterBundle,
  campaignPortraitRestoreFailureMessage,
  parseIndividualFile,
  parseCampaignFile,
  portraitAsset,
  readPortablePortraitAsset,
  restoreAndCommitCampaign,
  vehiclePortraitAsset,
  type CampaignStateSnapshot,
} from './portableExports.ts';
import {
  getCustomCombatWeaponSoundAudio,
  mergeImportedCombatWeaponSoundProfile,
} from './combatWeaponSoundProfiles.ts';
import {
  applyPortableCharacterBundle,
  type CharacterImportSnapshot,
} from './characterImportTransaction.ts';
import { createCampaignSaveAttemptTracker } from './campaignPersistence.ts';
import { createSystemUiClickPlayback, playSystemUiSound } from './systemUiSounds.ts';
import { createTacticalBoard } from './tacticalBoard.ts';
import {
  computeCustomPerkEffects,
  computeAttackCustomPerkEffects,
  getSelectablePerkStatuses,
  reverseCustomPerkOneTimeGrants,
  reverseCustomPerkOneTimeGrantsAboveRank,
  restoreCustomPerkDefinition,
  syncCustomPerkOneTimeGrants,
} from './customRules.ts';
import { refundPerk } from './perkRefund.ts';
import { resolveAmmoDamageComponents, resolveDamagePipeline } from './attackResolution.ts';
import { getCampaignChemConditionTagId } from './chems.ts';
import { computeInjurySkillPenalty } from './injuries.ts';
import { computeConditionModifiers, getAllConditionDefinitions, getConditionDefinition } from './conditions.ts';
import { karmaGroupFor, karmaTitleFor } from './karma.ts';
import {
  recoverNativeCampaigns,
  saveNativeCampaign,
  type CampaignArchiveFiles,
} from './nativeCampaignLibrary.ts';
import { type RadioStation } from './radioStations.ts';

const STORAGE_KEY = '@fallout_pnp_v4';

test('campaign save status follows the newest result when writes finish in reverse order', async () => {
  const storage = new Map([['campaign', 'last known successful campaign']]);
  const pendingWrites: Array<{
    value: string;
    succeed: () => void;
    fail: () => void;
  }> = [];
  let campaignSaveError = false;
  let campaignSaveSucceeded = false;
  const tracker = createCampaignSaveAttemptTracker(saved => {
    campaignSaveError = !saved;
    campaignSaveSucceeded = saved;
  });
  const persist = (value: string) => {
    const attempt = tracker.begin();
    campaignSaveSucceeded = false;
    const write = new Promise<boolean>(resolve => {
      pendingWrites.push({
        value,
        succeed: () => {
          storage.set('campaign', value);
          resolve(true);
        },
        fail: () => resolve(false),
      });
    });
    return write.then(saved => {
      tracker.complete(attempt, saved);
      return saved;
    });
  };

  const olderSave = persist('older successful snapshot');
  const newerSave = persist('newer rejected snapshot');
  assert.deepEqual(pendingWrites.map(write => write.value), [
    'older successful snapshot',
    'newer rejected snapshot',
  ], 'both campaign writes are pending in controlled storage');

  pendingWrites[1].fail();
  assert.equal(await newerSave, false);
  assert.equal(campaignSaveError, true, 'the newest rejected write exposes a warning');
  assert.equal(storage.get('campaign'), 'last known successful campaign',
    'a rejected write leaves the previously stored campaign intact');

  pendingWrites[0].succeed();
  assert.equal(await olderSave, true);
  assert.equal(campaignSaveError, true, 'the older success cannot clear the newer failure warning');
  assert.equal(campaignSaveSucceeded, false, 'the older success cannot confirm the newer failed save');
  assert.equal(storage.get('campaign'), 'older successful snapshot',
    'storage retains the last successful campaign snapshot');
});

test('an older failed campaign save cannot undo a newer successful save', async () => {
  const storage = new Map([['campaign', 'last known successful campaign']]);
  const pendingWrites: Array<{
    value: string;
    succeed: () => void;
    fail: () => void;
  }> = [];
  let campaignSaveError = false;
  let campaignSaveSucceeded = false;
  const tracker = createCampaignSaveAttemptTracker(saved => {
    campaignSaveError = !saved;
    campaignSaveSucceeded = saved;
  });
  const persist = (value: string) => {
    const attempt = tracker.begin();
    campaignSaveSucceeded = false;
    const write = new Promise<boolean>(resolve => {
      pendingWrites.push({
        value,
        succeed: () => {
          storage.set('campaign', value);
          resolve(true);
        },
        fail: () => resolve(false),
      });
    });
    return write.then(saved => {
      tracker.complete(attempt, saved);
      return saved;
    });
  };

  const olderSave = persist('older rejected snapshot');
  const newerSave = persist('newer successful snapshot');
  assert.deepEqual(pendingWrites.map(write => write.value), [
    'older rejected snapshot',
    'newer successful snapshot',
  ], 'both campaign writes overlap in controlled storage');

  pendingWrites[1].succeed();
  assert.equal(await newerSave, true);
  assert.equal(campaignSaveError, false, 'the newest successful write clears the warning');
  assert.equal(campaignSaveSucceeded, true, 'the newest successful write confirms the campaign save');
  assert.equal(storage.get('campaign'), 'newer successful snapshot',
    'storage contains the newer successful campaign');

  pendingWrites[0].fail();
  assert.equal(await olderSave, false);
  assert.equal(campaignSaveError, false, 'the older failure cannot restore a warning');
  assert.equal(campaignSaveSucceeded, true, 'the older failure cannot hide the newer success');
  assert.equal(storage.get('campaign'), 'newer successful snapshot',
    'the older failure cannot replace the newer stored campaign');
});

test('campaign reload refunds original custom perk grants after the perk is edited', () => {
  const originalPerk: CustomPerkDefinition = {
    id: 'reload-edited-grant-perk',
    name: 'Saved Training',
    description: 'One-time skill and SPECIAL grants.',
    category: 'utility',
    minLevel: 1,
    maxRanks: 2,
    programmatic: true,
    effects: [
      { id: 'skill-grant', kind: 'skillBonus', skill: 'smallGuns', value: 4, application: 'oneTime' },
      { id: 'special-grant', kind: 'specialBonus', special: 'strength', value: 1, application: 'oneTime' },
    ],
  };
  const editedPerk: CustomPerkDefinition = {
    ...originalPerk,
    effects: [
      { id: 'skill-grant', kind: 'skillBonus', skill: 'energyWeapons', value: 9, application: 'oneTime' },
      { id: 'special-grant', kind: 'specialBonus', special: 'endurance', value: 3, application: 'oneTime' },
    ],
  };
  const originalCharacter = {
    ...spawnBestiaryTemplate(MANUAL_BESTIARY.find(template => template.id === 'brahmin')!, BUILT_IN_WEAPONS, 'Grant Owner', 'grant-owner'),
    perks: [{ perkId: originalPerk.id, rank: 2 }],
  };
  const rankTwo = syncCustomPerkOneTimeGrants(originalCharacter, originalPerk, 0, 2);
  const editedAfterGrant = {
    ...rankTwo,
    special: {
      ...rankTwo.special,
      strength: rankTwo.special.strength + 2,
      agility: rankTwo.special.agility + 1,
    },
  };
  const storage = JSON.stringify({
    customPerks: [editedPerk],
    characters: [editedAfterGrant],
  });
  const restored = JSON.parse(storage) as {
    customPerks: CustomPerkDefinition[];
    characters: Character[];
  };
  const restoredPerk = restored.customPerks[0];
  const restoredCharacter = restored.characters[0];
  assert.deepEqual(restoredCharacter.perks[0].appliedCustomPerkGrants, [
    { effectId: 'skill-grant', rank: 1, kind: 'skillBonus', amount: 4, skill: 'smallGuns' },
    { effectId: 'special-grant', rank: 1, kind: 'specialBonus', amount: 1, special: 'strength' },
    { effectId: 'skill-grant', rank: 2, kind: 'skillBonus', amount: 4, skill: 'smallGuns' },
    { effectId: 'special-grant', rank: 2, kind: 'specialBonus', amount: 1, special: 'strength' },
  ], 'campaign storage retains each grant’s original rank, target, and amount');

  const partialRefund = syncCustomPerkOneTimeGrants(restoredCharacter, restoredPerk, 2, 1);
  assert.equal(partialRefund.special.strength, originalCharacter.special.strength + 1 + 2,
    'rank-two refund removes its original Strength point while preserving the later edit');
  assert.equal(partialRefund.special.endurance, originalCharacter.special.endurance);
  assert.equal(partialRefund.special.agility, originalCharacter.special.agility + 1);
  assert.deepEqual(computeCustomPerkEffects(partialRefund, [restoredPerk]).skillBonuses, {
    smallGuns: 4,
  }, 'remaining rank still grants the original skill target and amount');

  const fullRefund = reverseCustomPerkOneTimeGrants(partialRefund, restoredPerk.id);
  assert.equal(fullRefund.special.strength, originalCharacter.special.strength + 2,
    'the remaining recorded Strength point is reversed');
  assert.equal(fullRefund.special.endurance, originalCharacter.special.endurance);
  assert.equal(fullRefund.special.agility, originalCharacter.special.agility + 1);
  assert.deepEqual(computeCustomPerkEffects(fullRefund, [restoredPerk]).skillBonuses, {},
    'all recorded skill grants are removed without applying the edited effect');
});

test('AppProvider campaign storage lifecycle', async (t) => {
  const brahmin = MANUAL_BESTIARY.find(template => template.id === 'brahmin')!;
  const campaignChemTag: CampaignChemTag = {
    id: 'campaign-combat-chems',
    label: 'Campaign Combat Chems',
    chemIds: ['jet'],
  };
  const legacyTemplate: BestiaryTemplate = {
    ...brahmin,
    id: 'legacy-custom-armored',
    name: 'Legacy Armored NPC',
    isCustom: true,
    raceTags: ['race-feral-ghoul', 'campaign-large-target'],
    usesDerivedArmorClass: undefined,
    special: { ...brahmin.special, agility: 5 },
    armorClass: 36,
    equippedBodyArmorId: 'greater_banding',
    equippedHelmetId: 'metal_helmet',
  };
  // Spawning now sets the policy, so explicitly remove it to represent an old save.
  const legacyNpc = spawnBestiaryTemplate(legacyTemplate, BUILT_IN_WEAPONS, legacyTemplate.name, 'legacy-npc');
  delete legacyNpc.usesDerivedArmorClass;
  const customPerk: CustomPerkDefinition = {
    id: 'saved-custom-perk',
    name: 'Saved Training',
    description: 'A campaign custom perk.',
    category: 'utility',
    minLevel: 1,
    maxRanks: 2,
    conditions: {
      weaponTags: ['campaign-ranged'],
      armorTags: ['campaign-insulated'],
      defenderRaces: ['superMutant'],
      defenderRaceTags: ['campaign-large-target'],
      defenderWeaponTags: ['campaign-ranged'],
      defenderWeaponTagLabels: { 'campaign-ranged': 'Campaign Ranged' },
      defenderArmorTags: ['campaign-insulated'],
      defenderArmorTagLabels: { 'campaign-insulated': 'Campaign Insulated' },
      defenderStatuses: ['exposed'],
      defenderChemTags: [getCampaignChemConditionTagId(campaignChemTag.id)],
    },
    programmatic: true,
    effects: [
      { id: 'repair-training', kind: 'skillBonus', skill: 'repair', value: 5, application: 'oneTime' },
      { id: 'small-guns-training', kind: 'skillBonus', skill: 'smallGuns', value: 10, perRank: false, application: 'oneTime' },
      { id: 'strength-training', kind: 'specialBonus', special: 'strength', value: 1, application: 'oneTime' },
      { id: 'target-hit-bonus', kind: 'toHit', value: 7, perRank: false },
      { id: 'target-damage-bonus', kind: 'damage', damageType: 'normal', value: 5, perRank: false },
      { id: 'target-ranked-damage-bonus', kind: 'damage', damageType: 'fire', value: 2 },
    ],
  };
  const legacyCustomPerk: CustomPerkDefinition = {
    id: 'saved-legacy-custom-perk',
    name: 'Saved Legacy Perk',
    description: 'A legacy perk without defender conditions.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    conditions: { weaponTags: ['campaign-ranged'] },
    programmatic: false,
    effects: [],
  };
  const campaignRuleTags: CampaignRuleTag[] = [
    { id: 'campaign-ranged', label: 'Campaign Ranged', appliesTo: 'weapon' },
    { id: 'campaign-insulated', label: 'Campaign Insulated', appliesTo: 'armor', retired: true },
  ];
  const campaignRaceTags = [{ id: 'campaign-large-target', label: 'Large Target' }];
  const customWeaponMod: CustomWeaponMod = {
    id: 'saved-custom-mod',
    name: 'Campaign Scope',
    description: 'A campaign-specific scope.',
    programmatic: false,
    appliesToTags: ['campaign-ranged'],
    effects: [],
  };
  legacyNpc.perks = [{
    perkId: customPerk.id,
    rank: 2,
    appliedCustomPerkGrants: [
      { effectId: 'repair-training', rank: 1, kind: 'skillBonus', skill: 'repair', amount: 5 },
      { effectId: 'repair-training', rank: 2, kind: 'skillBonus', skill: 'repair', amount: 5 },
      { effectId: 'small-guns-training', rank: 1, kind: 'skillBonus', skill: 'smallGuns', amount: 10 },
      { effectId: 'strength-training', rank: 1, kind: 'specialBonus', special: 'strength', amount: 1 },
    ],
  }];
  legacyNpc.special = { ...legacyNpc.special, strength: legacyNpc.special.strength + 1 };
  const printedNpc = spawnBestiaryTemplate(brahmin, BUILT_IN_WEAPONS, 'Printed Brahmin', 'printed-npc');
  delete printedNpc.usesDerivedArmorClass;
  const vehicleSpawn = spawnVehicleCharacter(BUILT_IN_VEHICLES[0], 'persistent-vehicle');
  const damagedVehicle = applyVehicleSystemDamage(vehicleSpawn.vehicle!, 'engine', 20);
  const repairAttempt = resolveVehicleRepairAttempt(damagedVehicle, {
    id: 'persistent-repair',
    systemId: 'engine',
    mechanicCharacterId: legacyNpc.id,
    mechanicName: legacyNpc.name,
    repairSkill: 75,
    checkRoll: 42,
    repairDice: [4, 5, 6],
    createdAt: '2026-10-19T12:00:00.000Z',
  });
  assert.ok(repairAttempt);
  const vehicleSlots = [
    { id: 'main-gun', name: 'Main gun', weaponId: 'rheinmetall_120mm_gun', quantity: 1 },
    { id: 'coax', name: 'Coaxial M2HB', weaponId: 'm2hb', quantity: 2 },
  ];
  const persistentVehicle = {
    ...vehicleSpawn,
    vehicleCrew: { pilotCharacterId: legacyNpc.id, gunnerCharacterId: printedNpc.id },
    vehicle: {
      ...repairAttempt.vehicle,
      weaponSlots: vehicleSlots,
      mountedWeapons: ['Rheinmetall 120mm Gun', 'M2HB ×2'],
    },
  };
  const fixture = {
    characters: [legacyNpc, printedNpc, persistentVehicle],
    customBestiaryTemplates: [legacyTemplate],
    bestiaryPortraits: { deathclaw: 'data:image/png;base64,AQID' },
    bestiaryPortraitSettings: {
      deathclaw: { portraitFit: 'contain' as const, portraitOffset: { x: 0.2, y: 0.8 } },
    },
    customPerks: [customPerk, legacyCustomPerk],
    customWeaponMods: [customWeaponMod],
    campaignRuleTags,
    campaignChemTags: [campaignChemTag],
    campaignRaceTags,
    customWeapons: [],
    customArmor: [],
    customAmmo: [],
    initiativeEntries: [],
    areaProfileRangeOverrides: {
      'ammo:rocket_explosive': { main: 38 },
      'ammo:51mm_explosive_mortar': { main: 999 },
    },
  };
  await t.test('removed custom perk definitions survive portable campaign transfer and can be restored', () => {
    const portable = createCampaignBundle({
      ...fixture,
      customPerks: [legacyCustomPerk],
      deletedCustomPerks: [customPerk],
      currentRound: 1,
      combatActive: false,
      activeEntryId: null,
    }, []);
    const parsed = parseCampaignFile(JSON.stringify(portable));
    assert.ok(parsed.ok && parsed.source === 'portable',
      'campaign files accept archived custom perk definitions');
    if (!parsed.ok || parsed.source !== 'portable') return;
    assert.deepEqual(parsed.bundle.state.deletedCustomPerks, [customPerk],
      'the original definition survives portable export and import');
    const restored = restoreCustomPerkDefinition(
      parsed.bundle.state.customPerks ?? [],
      parsed.bundle.state.deletedCustomPerks ?? [],
      customPerk.id,
    );
    assert.deepEqual(restored.definitions, [legacyCustomPerk, customPerk],
      'GMs can restore the definition after transferring the campaign');
    assert.deepEqual(restored.archivedDefinitions, []);
  });
  const customEmpAmmo: AmmoType = {
    id: 'campaign-emp-ammo',
    name: 'Campaign Pulse Charge',
    value: 0,
    acMod: 0,
    drMod: 0,
    dmgDieCount: 1,
    dmgDie: 6,
    dmgBonus: 0,
    volume: 0,
    components: [{ id: 'damage', label: 'Damage', type: 'explosion', dmgDieCount: 1, dmgDie: 6, dmgBonus: 0 }],
    areaEffects: [{
      id: 'blast', label: 'Blast', kind: 'explosion', damageType: 'explosion',
      damageDieCount: 1, damageDie: 6, damageBonus: 0, radius: 5, minDistance: 1,
    }, {
      id: 'concussion', label: 'Concussion', kind: 'concussion', damageType: 'normal',
      damageDieCount: 0, damageDie: 0, damageBonus: 0, radius: 2,
    }],
    areaRangeUnit: 'm',
    hasBlastRadius: true,
    emp: true,
    isCustom: true,
  };
  const campaignEmpMine: Weapon = {
    id: 'campaign-emp-mine',
    name: 'Campaign Pulse Mine',
    category: 'minesTraps',
    damageType: 'explosion',
    damageDieCount: 1,
    damageDie: 6,
    damageBonus: 0,
    skill: 'traps',
    burstLimit: 1,
    isDoubleShot: false,
    magazineSize: 0,
    weight: 0,
    minStr: 0,
    rangeNormal: 0,
    knockdownChance: 0,
    mods: [],
    isCustom: true,
    customAreaEffects: [{
      id: 'blast', label: 'Blast', kind: 'explosion', damageType: 'explosion',
      damageDieCount: 1, damageDie: 6, damageBonus: 0,
    }],
    emp: true,
  };
  const raw = JSON.stringify(fixture);
  const persistedRaw = JSON.stringify({
    ...fixture,
    customWeaponMods: [{
      ...customWeaponMod,
      appliesToTagLabels: { 'campaign-ranged': 12 },
    }],
    customPerks: [
      {
        ...customPerk,
        conditions: {
          ...customPerk.conditions,
          defenderWeaponTagLabels: { 'campaign-ranged': false },
        },
      },
      legacyCustomPerk,
    ],
    areaProfileRangeOverrides: {
      ...fixture.areaProfileRangeOverrides,
      'ammo:rocket_explosive': { main: 38, invalid: -1 },
    },
  });
  assert.equal(raw.includes('usesDerivedArmorClass'), false, 'fixture must predate the AC policy');
  assert.equal(legacyNpc.bestiaryTemplateId, legacyTemplate.id);
  assert.equal(legacyNpc.manualDerivedStats?.armorClass, 36);

  // Only the native boundaries are substituted. React effects, JSON parsing,
  // AppProvider normalization, context consumers and save-back all run normally.
  const storage = new Map([[STORAGE_KEY, persistedRaw]]);
  const reads: string[] = [];
  const writes: string[] = [];
  let rejectNextWrite = false;
  let holdNextWrite = false;
  let releaseHeldWrite: (() => void) | undefined;
  let rejectHeldWrite: (() => void) | undefined;
  const storageUrl = 'test:campaign-storage';
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@react-native-async-storage/async-storage') {
        return { url: storageUrl, shortCircuit: true };
      }
      if (specifier === '@expo/vector-icons') {
        return { url: 'test:expo-vector-icons', shortCircuit: true };
      }
      if (specifier === 'react-native' || specifier === 'expo-file-system') {
        return { url: `test:${specifier}`, shortCircuit: true };
      }
      if (specifier.startsWith('@/')) {
        const tsUrl = new URL(`../${specifier.slice(2)}.ts`, import.meta.url);
        const url = existsSync(tsUrl)
          ? tsUrl.href
          : new URL(`../${specifier.slice(2)}.tsx`, import.meta.url).href;
        return nextResolve(url, context);
      }
      if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === storageUrl) {
        return {
          format: 'module', shortCircuit: true,
          source: 'export default globalThis.__campaignReloadStorage;',
        };
      }
      if (url === 'test:react-native') {
        return {
          format: 'module',
          shortCircuit: true,
          source: "export const Platform = { OS: 'web' }; export const useColorScheme = () => 'light'; export const Text = 'Text'; export const TouchableOpacity = 'TouchableOpacity'; export const View = 'View';",
        };
      }
      if (url === 'test:expo-vector-icons') {
        return { format: 'module', shortCircuit: true, source: "export const Feather = 'Feather';" };
      }
      if (url === 'test:expo-file-system') {
        return { format: 'module', shortCircuit: true, source: 'export class Directory {} export const Paths = {};' };
      }
      // Match Metro's removal of type-only imports in legacy .ts modules too.
      if (url.startsWith(new URL('../', import.meta.url).href) && /\.tsx?$/.test(url)) {
        return {
          format: 'module', shortCircuit: true,
          source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
            compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
          }).outputText,
        };
      }
      return nextLoad(url, context);
    },
  });
  const globals = globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT?: boolean;
    __campaignReloadStorage?: {
      getItem(key: string): Promise<string | null>;
      setItem(key: string, value: string): Promise<void>;
    };
  };
  const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
  globals.IS_REACT_ACT_ENVIRONMENT = true;
  globals.__campaignReloadStorage = {
    async getItem(key) {
      reads.push(key);
      return storage.get(key) ?? null;
    },
    async setItem(key, value) {
      writes.push(key);
      const rejectAfterHold = rejectNextWrite;
      rejectNextWrite = false;
      if (holdNextWrite) {
        holdNextWrite = false;
        await new Promise<void>((resolve, reject) => {
          releaseHeldWrite = resolve;
          rejectHeldWrite = () => reject(new Error('simulated storage write failure'));
        });
      }
      if (rejectAfterHold) throw new Error('simulated storage write failure');
      storage.set(key, value);
    },
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    const { AppProvider, useApp } = await import('../context/AppContext.tsx');
    const { default: CampaignSaveWarning } = await import('../components/CampaignSaveWarning.tsx');
    let campaign: ReturnType<typeof useApp> | undefined;
    const currentCampaign = () => campaign as ReturnType<typeof useApp>;
    function Consumer() {
      campaign = useApp();
      return null;
    }
    const mount = async (showSaveWarning = false) => {
      await act(async () => {
        renderer = create(React.createElement(
          AppProvider,
          null,
          React.createElement(React.Fragment, null,
            React.createElement(Consumer),
            showSaveWarning ? React.createElement(CampaignSaveWarning) : null,
          ),
        ));
      });
      assert.ok(campaign);
      return campaign;
    };
    await t.test('imported weapon sound profile survives keep choice, campaign save, and reload', async () => {
      const readsBeforeImport = reads.length;
      const writesBeforeImport = writes.length;
      const existingProfile: CustomCombatWeaponSoundProfile = {
        id: 'reload-existing-weapon-sound',
        label: 'Campaign rifle sound',
        audioDataUri: 'data:audio/wav;base64,BAUGBwg=',
      };
      const incomingProfile: CustomCombatWeaponSoundProfile = {
        id: 'reload-imported-weapon-sound',
        label: 'Imported rifle sound',
        audioDataUri: 'data:audio/mpeg;base64,AQID',
      };
      const conflictingProfile: CustomCombatWeaponSoundProfile = {
        ...existingProfile,
        label: 'Conflicting imported sound',
        audioDataUri: 'data:audio/wav;base64,AAECAwQ=',
      };
      const incomingWeapon: Weapon = {
        ...BUILT_IN_WEAPONS[0],
        id: 'reload-imported-sound-rifle',
        name: 'Imported Sound Rifle',
        isCustom: true,
        combatSoundProfileId: incomingProfile.id,
      };
      const conflictingWeapon: Weapon = {
        ...incomingWeapon,
        id: 'reload-conflicting-sound-rifle',
        name: 'Conflicting Sound Rifle',
        combatSoundProfileId: conflictingProfile.id,
      };
      const equipmentFile = createEquipmentBundle('weapon', incomingWeapon, incomingProfile);
      const parsed = parseIndividualFile(JSON.stringify(equipmentFile));
      assert.ok(parsed.ok && parsed.kind === 'equipment',
        'the standalone weapon bundle includes a valid embedded sound profile');
      if (!parsed.ok || parsed.kind !== 'equipment') {
        throw new Error('Expected a valid standalone weapon bundle');
      }
      assert.deepEqual(parsed.bundle.customCombatWeaponSoundProfile, incomingProfile);
      const conflictingFile = createEquipmentBundle('weapon', conflictingWeapon, conflictingProfile);
      const parsedConflict = parseIndividualFile(JSON.stringify(conflictingFile));
      assert.ok(parsedConflict.ok && parsedConflict.kind === 'equipment',
        'the conflicting standalone weapon bundle includes its embedded profile');
      if (!parsedConflict.ok || parsedConflict.kind !== 'equipment') {
        throw new Error('Expected a valid conflicting weapon bundle');
      }

      storage.clear();
      storage.set(STORAGE_KEY, JSON.stringify({
        ...fixture,
        customCombatWeaponSoundProfiles: [existingProfile],
      }));
      campaign = undefined;
      try {
        const importedCampaign = await mount();
        const importedProfiles = mergeImportedCombatWeaponSoundProfile(
          importedCampaign.customCombatWeaponSoundProfiles,
          parsed.bundle.customCombatWeaponSoundProfile,
          'replace',
        );
        assert.deepEqual(importedProfiles, [existingProfile, incomingProfile],
          'importing a new profile adds its audio data to the campaign');

        await act(async () => {
          currentCampaign().saveCustomCombatWeaponSoundProfiles(importedProfiles);
          currentCampaign().addCustomWeapon(parsed.bundle.item as Weapon);
        });

        const keptProfiles = mergeImportedCombatWeaponSoundProfile(
          currentCampaign().customCombatWeaponSoundProfiles,
          parsedConflict.bundle.customCombatWeaponSoundProfile,
          'keep',
        );
        assert.strictEqual(keptProfiles, currentCampaign().customCombatWeaponSoundProfiles,
          'choosing keep leaves the existing profile collection untouched');
        await act(async () => {
          if (keptProfiles !== currentCampaign().customCombatWeaponSoundProfiles) {
            currentCampaign().saveCustomCombatWeaponSoundProfiles(keptProfiles);
          }
          currentCampaign().addCustomWeapon(parsedConflict.bundle.item as Weapon);
        });
        await new Promise(resolve => setTimeout(resolve, 0));

        const saved = JSON.parse(storage.get(STORAGE_KEY)!) as {
          customWeapons: Weapon[];
          customCombatWeaponSoundProfiles: CustomCombatWeaponSoundProfile[];
        };
        const savedWeapon = saved.customWeapons.find(weapon => weapon.id === incomingWeapon.id);
        const savedConflictingWeapon = saved.customWeapons.find(
          weapon => weapon.id === conflictingWeapon.id,
        );
        assert.ok(savedWeapon, 'the imported weapon is saved in the campaign');
        assert.ok(savedConflictingWeapon, 'the conflicting weapon is also saved in the campaign');
        assert.equal(savedWeapon.combatSoundProfileId, incomingProfile.id,
          'the imported weapon retains its new profile ID');
        assert.equal(savedConflictingWeapon.combatSoundProfileId, existingProfile.id,
          'the conflicting weapon retains the ID of the existing profile');
        assert.deepEqual(saved.customCombatWeaponSoundProfiles, [existingProfile, incomingProfile],
          'keeping the conflict preserves the destination campaign profile');
        assert.equal(
          getCustomCombatWeaponSoundAudio(
            savedWeapon.combatSoundProfileId!,
            saved.customCombatWeaponSoundProfiles,
          ),
          incomingProfile.audioDataUri,
          'the imported weapon resolves to its imported audio data',
        );
        assert.equal(
          getCustomCombatWeaponSoundAudio(
            savedConflictingWeapon.combatSoundProfileId!,
            saved.customCombatWeaponSoundProfiles,
          ),
          existingProfile.audioDataUri,
          'the conflicting weapon resolves to the preserved campaign audio data',
        );

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloadedCampaign = await mount();
        const reloadedWeapon = reloadedCampaign.customWeapons.find(
          weapon => weapon.id === incomingWeapon.id,
        );
        assert.ok(reloadedWeapon, 'the imported weapon remains after a fresh campaign reload');
        const reloadedConflictingWeapon = reloadedCampaign.customWeapons.find(
          weapon => weapon.id === conflictingWeapon.id,
        );
        assert.ok(reloadedConflictingWeapon,
          'the conflicting weapon also remains after a fresh campaign reload');
        assert.equal(reloadedWeapon.combatSoundProfileId, incomingProfile.id);
        assert.equal(reloadedConflictingWeapon.combatSoundProfileId, existingProfile.id);
        assert.deepEqual(reloadedCampaign.customCombatWeaponSoundProfiles, [existingProfile, incomingProfile]);
        assert.equal(
          getCustomCombatWeaponSoundAudio(
            reloadedWeapon.combatSoundProfileId!,
            reloadedCampaign.customCombatWeaponSoundProfiles,
          ),
          incomingProfile.audioDataUri,
          'the reloaded weapon still resolves to its imported audio data',
        );
        assert.equal(
          getCustomCombatWeaponSoundAudio(
            reloadedConflictingWeapon.combatSoundProfileId!,
            reloadedCampaign.customCombatWeaponSoundProfiles,
          ),
          existingProfile.audioDataUri,
          'the kept conflict still resolves to the original campaign audio data',
        );
      } finally {
        if (renderer) {
          await act(async () => renderer!.unmount());
          renderer = undefined;
        }
        campaign = undefined;
        storage.set(STORAGE_KEY, persistedRaw);
        reads.splice(readsBeforeImport);
        writes.splice(writesBeforeImport);
      }
    });
    const sheet = (character: Character, customArmor: Armor[] = []) => resolveArmorAwareSheet({
      special: character.special,
      skills: character.skills,
      manualDerivedStats: character.manualDerivedStats,
      usesDerivedArmorClass: character.usesDerivedArmorClass,
      naturalArmorClass: character.naturalProtection?.armorClass,
      equippedBodyArmorId: character.equippedBodyArmorId,
      equippedHelmetId: character.equippedHelmetId,
      armorConditionStates: character.armorConditionStates,
      allArmor: [...BUILT_IN_ARMOR, ...customArmor],
    });
    // Prove the fixture would reproduce the reported inflated total without repair.
    assert.equal(sheet(legacyNpc).armorClass, 67);

    await t.test('saving edited rules repairs damaged historical label maps without losing selections or effects', async () => {
      const readsBeforeSave = reads.length;
      const writesBeforeSave = writes.length;
      const editedMod: CustomWeaponMod = {
        ...customWeaponMod,
        name: 'Edited Campaign Scope',
        appliesToTagLabels: { 'campaign-ranged': 12 } as unknown as Record<string, string>,
        effects: [{ id: 'scope-to-hit', kind: 'toHit', value: 4 }],
      };
      const editedPerk: CustomPerkDefinition = {
        ...customPerk,
        name: 'Edited Saved Training',
        conditions: {
          ...customPerk.conditions,
          weaponTagLabels: 'not a map' as unknown as Record<string, string>,
          defenderWeaponTags: ['campaign-ranged'],
          defenderWeaponTagLabels: { 'campaign-ranged': false } as unknown as Record<string, string>,
        },
      };
      const expectedModTagIds = [...(editedMod.appliesToTags ?? [])];
      const expectedModEffects = editedMod.effects.map(effect => ({ ...effect }));
      const expectedPerkWeaponTagIds = [...(editedPerk.conditions?.weaponTags ?? [])];
      const expectedPerkDefenderWeaponTagIds = [...(editedPerk.conditions?.defenderWeaponTags ?? [])];
      const expectedPerkEffects = editedPerk.effects.map(effect => ({ ...effect }));

      storage.set(STORAGE_KEY, JSON.stringify(fixture));
      campaign = undefined;
      try {
        await mount();
        await act(async () => {
          currentCampaign().saveCustomRules({
            customWeaponMods: [editedMod],
            customPerks: [editedPerk, legacyCustomPerk],
            campaignRuleTags,
          });
        });

        const savedMod = currentCampaign().customWeaponMods.find(mod => mod.id === editedMod.id);
        const savedPerk = currentCampaign().customPerks.find(perk => perk.id === editedPerk.id);
        assert.equal(savedMod?.name, editedMod.name, 'the edited mod remains saved');
        assert.deepEqual(savedMod?.appliesToTags, expectedModTagIds,
          'malformed mod labels do not discard selected tag IDs');
        assert.deepEqual(savedMod?.effects, expectedModEffects,
          'malformed mod labels do not discard effects');
        assert.equal(savedPerk?.name, editedPerk.name, 'the edited perk remains saved');
        assert.deepEqual(savedPerk?.conditions?.weaponTags, expectedPerkWeaponTagIds,
          'malformed perk labels do not discard selected weapon tag IDs');
        assert.deepEqual(savedPerk?.conditions?.defenderWeaponTags, expectedPerkDefenderWeaponTagIds,
          'malformed perk labels do not discard selected defender tag IDs');
        assert.deepEqual(savedPerk?.effects, expectedPerkEffects,
          'malformed perk labels do not discard effects');

        await new Promise(resolve => setTimeout(resolve, 0));
        const stored = JSON.parse(storage.get(STORAGE_KEY)!) as {
          customWeaponMods: CustomWeaponMod[];
          customPerks: CustomPerkDefinition[];
        };
        assert.deepEqual(stored.customWeaponMods[0]?.appliesToTags, expectedModTagIds,
          'the persisted mod keeps its selected tag IDs');
        assert.deepEqual(stored.customWeaponMods[0]?.effects, expectedModEffects,
          'the persisted mod keeps its effects');
        assert.deepEqual(stored.customPerks[0]?.conditions?.weaponTags, expectedPerkWeaponTagIds,
          'the persisted perk keeps its selected weapon tag IDs');
        assert.deepEqual(stored.customPerks[0]?.conditions?.defenderWeaponTags, expectedPerkDefenderWeaponTagIds,
          'the persisted perk keeps its selected defender tag IDs');
        assert.deepEqual(stored.customPerks[0]?.effects, expectedPerkEffects,
          'the persisted perk keeps its effects');
        assert.ok(writes.length > writesBeforeSave, 'saving the edited rules writes the campaign');
      } finally {
        if (renderer) {
          await act(async () => renderer!.unmount());
          renderer = undefined;
        }
        campaign = undefined;
        storage.set(STORAGE_KEY, persistedRaw);
        reads.splice(readsBeforeSave);
        writes.splice(writesBeforeSave);
      }
    });

    await t.test('campaign reload recovers missing gear labels from saved perk references', async () => {
      const readsBeforeTransfer = reads.length;
      const writesBeforeTransfer = writes.length;
      const oldWeaponTag = 'reload-old-weapon-tag';
      const oldArmorTag = 'reload-old-armor-tag';
      const legacyWeapon: Weapon = { ...campaignEmpMine, tags: [oldWeaponTag] };
      const legacyArmor: Armor = {
        ...BUILT_IN_ARMOR[0],
        id: 'reload-legacy-armor',
        name: 'Legacy Armor',
        isCustom: true,
        tags: [oldArmorTag],
      };
      const retainedPerk: CustomPerkDefinition = {
        ...customPerk,
        id: 'reload-tag-label-perk',
        conditions: {
          weaponTags: [oldWeaponTag],
          weaponTagLabels: { [oldWeaponTag]: 'Old Pulse Weapon' },
          armorTags: [oldArmorTag],
          armorTagLabels: { [oldArmorTag]: 'Old Ceramic Armor' },
        },
      };
      storage.set(STORAGE_KEY, JSON.stringify({
        ...fixture,
        customWeapons: [legacyWeapon],
        customArmor: [legacyArmor],
        customWeaponMods: [],
        customPerks: [retainedPerk],
        campaignRuleTags: [],
      }));

      try {
        const firstLoad = await mount();
        assert.equal(firstLoad.customWeapons[0]?.tagLabels?.[oldWeaponTag], 'Old Pulse Weapon');
        assert.equal(firstLoad.customArmor[0]?.tagLabels?.[oldArmorTag], 'Old Ceramic Armor');
        await new Promise(resolve => setTimeout(resolve, 0));

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloaded = await mount();
        assert.equal(reloaded.customWeapons[0]?.tagLabels?.[oldWeaponTag], 'Old Pulse Weapon',
          'the recovered label remains readable after the repaired snapshot reloads');
        assert.equal(reloaded.customArmor[0]?.tagLabels?.[oldArmorTag], 'Old Ceramic Armor');
      } finally {
        if (renderer) {
          await act(async () => renderer!.unmount());
          renderer = undefined;
        }
        campaign = undefined;
        storage.set(STORAGE_KEY, persistedRaw);
        reads.splice(readsBeforeTransfer);
        writes.splice(writesBeforeTransfer);
      }
    });

    await t.test('portable campaign import restores edited Endurance and matching maximum HP after reload', async () => {
      const readsBeforeTransfer = reads.length;
      const writesBeforeTransfer = writes.length;
      const enduranceCharacter: Character = {
        ...printedNpc,
        id: 'portable-endurance-hp-character',
        name: 'Portable Endurance HP',
        type: 'pc',
        special: {
          strength: 5, perception: 5, endurance: 6, charisma: 5,
          intelligence: 5, agility: 5, luck: 5,
        },
        maxHp: 32,
        currentHp: 32,
        manualDerivedStats: undefined,
        bestiaryTemplateId: undefined,
        usesDerivedArmorClass: true,
      };
      const portable = createCampaignBundle({
        ...fixture,
        characters: [enduranceCharacter],
        currentRound: 1,
        combatActive: false,
        activeEntryId: null,
      }, []);
      const parsed = parseCampaignFile(JSON.stringify(portable));
      assert.ok(parsed.ok && parsed.source === 'portable',
        'the edited character exports as a portable campaign');
      if (!parsed.ok || parsed.source !== 'portable') {
        throw new Error('Expected a valid portable campaign transfer');
      }
      const savedCharacter = parsed.bundle.state.characters.find(
        character => character.id === enduranceCharacter.id,
      );
      assert.ok(savedCharacter, 'the exported campaign contains the test character');
      assert.equal(savedCharacter.special.endurance, 6);
      assert.equal(savedCharacter.maxHp, 32);

      storage.clear();
      campaign = undefined;
      try {
        const emptyCampaign = await mount();
        await act(async () => {
          assert.deepEqual(
            await emptyCampaign.importCampaign(JSON.stringify(parsed.bundle.state)),
            { ok: true },
            'the portable campaign imports successfully',
          );
        });
        await act(async () => {
          const liveCharacter = currentCampaign().characters.find(
            character => character.id === enduranceCharacter.id,
          )!;
          currentCampaign().updateCharacter({
            ...liveCharacter,
            special: { ...liveCharacter.special, endurance: 7 },
            maxHp: 34,
            currentHp: 34,
          });
          await new Promise(resolve => setTimeout(resolve, 0));
        });
        const changedCharacter = currentCampaign().characters.find(
          character => character.id === enduranceCharacter.id,
        )!;
        assert.equal(changedCharacter.special.endurance, 7,
          'the live Endurance value changes after saving the portable campaign');
        assert.equal(changedCharacter.maxHp, 34,
          'the live maximum HP changes with Endurance');

        await act(async () => {
          assert.deepEqual(
            await currentCampaign().importCampaign(JSON.stringify(parsed.bundle.state)),
            { ok: true },
            'loading the saved campaign restores its snapshot',
          );
        });
        const restoredCharacter = currentCampaign().characters.find(
          character => character.id === enduranceCharacter.id,
        )!;
        assert.equal(restoredCharacter.special.endurance, 6,
          'the portable campaign restores its Endurance value');
        assert.equal(restoredCharacter.maxHp, 32,
          'the portable campaign restores the matching maximum HP');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloadedCampaign = await mount();
        const reloadedCharacter = reloadedCampaign.characters.find(
          character => character.id === enduranceCharacter.id,
        );
        assert.ok(reloadedCharacter, 'the imported character survives a fresh provider reload');
        assert.equal(reloadedCharacter.special.endurance, 6,
          'Endurance remains correct after campaign storage reload');
        assert.equal(reloadedCharacter.maxHp, 32,
          'maximum HP remains aligned after campaign storage reload');
      } finally {
        if (renderer) {
          await act(async () => renderer!.unmount());
          renderer = undefined;
        }
        campaign = undefined;
        storage.set(STORAGE_KEY, persistedRaw);
        reads.splice(readsBeforeTransfer);
        writes.splice(writesBeforeTransfer);
      }
    });

    await t.test('portable campaign import preserves manual derived combat-stat overrides after reload', async () => {
      const readsBeforeTransfer = reads.length;
      const writesBeforeTransfer = writes.length;
      const manualDerivedStats = {
        armorClass: 27,
        maxAP: 8,
        sequence: 29,
        criticalChance: 13,
        baseMaxHp: 37,
      };
      const manualCharacter: Character = {
        ...printedNpc,
        id: 'portable-manual-derived-stats-character',
        name: 'Portable Manual Derived Stats',
        manualDerivedStats,
        usesDerivedArmorClass: false,
        armorClass: manualDerivedStats.armorClass,
        maxHp: manualDerivedStats.baseMaxHp,
        currentHp: manualDerivedStats.baseMaxHp,
        maxAP: manualDerivedStats.maxAP,
        currentAP: manualDerivedStats.maxAP,
        sequence: manualDerivedStats.sequence,
      };
      const portable = createCampaignBundle({
        ...fixture,
        characters: [manualCharacter],
        currentRound: 1,
        combatActive: false,
        activeEntryId: null,
      }, []);
      const parsed = parseCampaignFile(JSON.stringify(portable));
      assert.ok(parsed.ok && parsed.source === 'portable',
        'the manual character exports as a portable campaign');
      if (!parsed.ok || parsed.source !== 'portable') {
        throw new Error('Expected a valid portable campaign transfer');
      }

      storage.clear();
      campaign = undefined;
      try {
        const emptyCampaign = await mount();
        await act(async () => {
          assert.deepEqual(
            await emptyCampaign.importCampaign(JSON.stringify(parsed.bundle.state)),
            { ok: true },
            'the portable campaign with manual combat stats imports successfully',
          );
        });
        const importedCharacter = currentCampaign().characters.find(
          character => character.id === manualCharacter.id,
        );
        assert.ok(importedCharacter, 'the imported character remains in the campaign');
        assert.deepEqual(importedCharacter.manualDerivedStats, manualDerivedStats,
          'campaign normalization retains every manual derived-stat override');

        await act(async () => {
          currentCampaign().updateCharacter({
            ...importedCharacter,
            manualDerivedStats: {
              ...manualDerivedStats,
              armorClass: 41,
              maxAP: 10,
              sequence: 43,
              criticalChance: 19,
              baseMaxHp: 45,
            },
            armorClass: 41,
            maxHp: 45,
            currentHp: 45,
            maxAP: 10,
            currentAP: 10,
            sequence: 43,
          });
          await new Promise(resolve => setTimeout(resolve, 0));
        });
        const changedCharacter = currentCampaign().characters.find(
          character => character.id === manualCharacter.id,
        )!;
        assert.equal(changedCharacter.manualDerivedStats?.armorClass, 41,
          'the live manual AC changes after the portable campaign is saved');

        await act(async () => {
          assert.deepEqual(
            await currentCampaign().importCampaign(JSON.stringify(parsed.bundle.state)),
            { ok: true },
            'loading the saved portable campaign succeeds',
          );
        });
        const restoredCharacter = currentCampaign().characters.find(
          character => character.id === manualCharacter.id,
        )!;
        assert.deepEqual(restoredCharacter.manualDerivedStats, manualDerivedStats,
          'the portable import restores the original complete override');
        assert.equal(restoredCharacter.maxHp, manualDerivedStats.baseMaxHp);

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloadedCampaign = await mount();
        const reloadedCharacter = reloadedCampaign.characters.find(
          character => character.id === manualCharacter.id,
        );
        assert.ok(reloadedCharacter, 'the character remains after a fresh provider reload');
        assert.deepEqual(reloadedCharacter.manualDerivedStats, manualDerivedStats,
          'all manual derived-stat overrides survive campaign storage reload');
      } finally {
        if (renderer) {
          await act(async () => renderer!.unmount());
          renderer = undefined;
        }
        campaign = undefined;
        storage.set(STORAGE_KEY, persistedRaw);
        reads.splice(readsBeforeTransfer);
        writes.splice(writesBeforeTransfer);
      }
    });

    for (const reload of ['legacy load', 'repaired save reload']) {
      const restored = await mount();
      assert.equal(restored.customBestiaryTemplates.length, 1, reload);
      assert.deepEqual(restored.areaProfileRangeOverrides, {
        'ammo:rocket_explosive': { main: 38 },
        'ammo:51mm_explosive_mortar': { main: 999 },
      }, `${reload}: saved blast ranges are restored and malformed entries removed`);
      const mortarProfile = EXPLOSIVE_AMMO_AREA_PROFILES.find(profile => profile.id === 'ammo:51mm_explosive_mortar')!;
      assert.equal(
        areaProfileRange(mortarProfile, mortarProfile.effects[0], restored.areaProfileRangeOverrides),
        20,
        `${reload}: a custom range does not replace the printed mortar radius`,
      );
      assert.deepEqual(restored.campaignRuleTags, campaignRuleTags, `${reload}: custom tag definitions retained`);
      assert.deepEqual(restored.campaignRaceTags, campaignRaceTags, `${reload}: custom race tag definitions retained`);
      assert.deepEqual(restored.customWeaponMods[0]?.appliesToTags, customWeaponMod.appliesToTags, `${reload}: mod tag references retained`);
      assert.equal(restored.customWeaponMods[0]?.appliesToTagLabels, undefined,
        `${reload}: malformed optional mod labels are discarded`);
      assert.deepEqual(restored.customPerks[0]?.conditions?.defenderWeaponTags, customPerk.conditions?.defenderWeaponTags,
        `${reload}: perk tag references remain intact`);
      assert.equal(restored.customPerks[0]?.conditions?.defenderWeaponTagLabels, undefined,
        `${reload}: malformed optional perk labels are discarded`);
      assert.deepEqual(restored.customPerks[0]?.effects, customPerk.effects,
        `${reload}: perk effects remain intact`);
      assert.deepEqual(restored.customPerks[1], legacyCustomPerk,
        `${reload}: legacy perk without label metadata remains accepted`);
      const template = restored.customBestiaryTemplates[0];
      assert.equal(template.usesDerivedArmorClass, true, `${reload}: template repaired`);
      assert.deepEqual(template.raceTags, ['race-feral-ghoul', 'campaign-large-target'],
        `${reload}: custom NPC race and campaign tags retained`);
      assert.equal(restored.bestiaryPortraits.deathclaw, fixture.bestiaryPortraits.deathclaw,
        `${reload}: Bestiary portrait restored`);
      const restoredDeathclaw = applyBestiaryCatalogPortraits(
        resolveBestiaryTemplates(BUILT_IN_BESTIARY, restored.builtInBestiaryOverrides, restored.removedBuiltInBestiaryTemplateIds, restored.customBestiaryTemplates),
        restored.bestiaryPortraits,
        restored.bestiaryPortraitSettings,
      ).find(item => item.id === 'deathclaw')!;
      const spawnedDeathclaw = spawnBestiaryTemplate(restoredDeathclaw, BUILT_IN_WEAPONS, 'After reload', `${reload}-deathclaw`);
      assert.equal(spawnedDeathclaw.portrait, fixture.bestiaryPortraits.deathclaw,
        `${reload}: newly spawned NPC inherits the restored catalog portrait`);
      assert.equal(spawnedDeathclaw.portraitFit, 'contain', `${reload}: portrait fit is restored for the new NPC`);
      assert.deepEqual(spawnedDeathclaw.portraitOffset, { x: 0.2, y: 0.8 },
        `${reload}: portrait framing is restored for the new NPC`);
      const npc = restored.characters.find(character => character.id === legacyNpc.id)!;
      assert.ok(npc, `${reload}: linked NPC restored`);
      assert.deepEqual(
        npc.perks[0].appliedCustomPerkGrants,
        legacyNpc.perks[0].appliedCustomPerkGrants,
        `${reload}: one-time skill and SPECIAL grant sources restored`,
      );
      const laterEdits = {
        ...npc,
        skills: { ...npc.skills, smallGuns: npc.skills.smallGuns + 3 },
        special: { ...npc.special, strength: npc.special.strength + 2 },
      };
      assert.equal(computeCustomPerkEffects(npc, restored.customPerks).skillBonuses.smallGuns, 10);
      assert.equal(computeCustomPerkEffects(npc, restored.customPerks).skillBonuses.repair, 10);
      const partialRefund = syncCustomPerkOneTimeGrants(laterEdits, customPerk, 2, 1);
      assert.equal(partialRefund.perks[0].rank, 1, `${reload}: one-rank refund retains rank one`);
      assert.deepEqual(
        partialRefund.perks[0].appliedCustomPerkGrants?.map(({ effectId, rank }) => ({ effectId, rank })),
        [
          { effectId: 'repair-training', rank: 1 },
          { effectId: 'small-guns-training', rank: 1 },
          { effectId: 'strength-training', rank: 1 },
        ],
        `${reload}: rank-one grant sources survive the partial refund`,
      );
      assert.equal(computeCustomPerkEffects(partialRefund, restored.customPerks).skillBonuses.repair, 5);
      assert.equal(computeCustomPerkEffects(partialRefund, restored.customPerks).skillBonuses.smallGuns, 10);
      const reloadedPartialRefund = JSON.parse(JSON.stringify(partialRefund)) as Character;
      assert.equal(reloadedPartialRefund.perks[0].rank, 1, `${reload}: partial rank survives serialization`);
      assert.deepEqual(
        reloadedPartialRefund.perks[0].appliedCustomPerkGrants,
        partialRefund.perks[0].appliedCustomPerkGrants,
        `${reload}: remaining grant sources survive serialization`,
      );
      assert.equal(computeCustomPerkEffects(reloadedPartialRefund, restored.customPerks).skillBonuses.repair, 5);
      assert.equal(reloadedPartialRefund.skills.smallGuns, npc.skills.smallGuns + 3);
      assert.equal(reloadedPartialRefund.special.strength, npc.special.strength + 2);
      const afterRefund = reverseCustomPerkOneTimeGrants(laterEdits, customPerk.id);
      assert.equal(
        afterRefund.skills.smallGuns,
        npc.skills.smallGuns + 3,
        `${reload}: refund preserves raw skill values and later edits`,
      );
      assert.equal(
        computeCustomPerkEffects(afterRefund, restored.customPerks).skillBonuses.smallGuns,
        undefined,
        `${reload}: refund removes the persisted skill grant source`,
      );
      assert.equal(
        afterRefund.special.strength,
        npc.special.strength - 1 + 2,
        `${reload}: refund removes only the persisted SPECIAL grant`,
      );
      assert.deepEqual(afterRefund.perks[0].appliedCustomPerkGrants, []);
      assert.equal(npc.bestiaryTemplateId, template.id);
      assert.equal(npc.usesDerivedArmorClass, true, `${reload}: NPC repaired`);
      const resolved = sheet(npc);
      assert.equal(resolved.armorClass, 36, reload);
      assert.equal(resolved.armorClassBreakdown.agility, 5);
      assert.equal(resolved.armorClassBreakdown.bodyArmor, 25);
      assert.equal(resolved.armorClassBreakdown.helmet, 6);
      assert.equal(resolved.armorClassBreakdown.manual, 0);
      const freshSpawn = spawnBestiaryTemplate(template, BUILT_IN_WEAPONS, 'After reload', 'fresh-npc');
      assert.equal(sheet(freshSpawn).armorClass, 36, `${reload}: repaired template spawns correctly`);

      const printed = restored.characters.find(character => character.id === printedNpc.id)!;
      assert.ok(printed, `${reload}: printed creature restored`);
      assert.notEqual(printed.usesDerivedArmorClass, true);
      assert.equal(printed.manualDerivedStats?.armorClass, brahmin.armorClass);
      assert.equal(sheet(printed).armorClass, brahmin.armorClass, `${reload}: printed AC unchanged`);
      const savedVehicle = restored.characters.find(character => character.id === persistentVehicle.id)!;
      assert.equal(savedVehicle.vehicle?.systems.find(system => system.id === 'engine')?.currentHp, 45, `${reload}: repaired engine HP restored`);
      assert.deepEqual(savedVehicle.vehicle?.repairHistory, repairAttempt.record ? [repairAttempt.record] : [], `${reload}: repair history restored`);
      assert.deepEqual(savedVehicle.vehicle?.weaponSlots, vehicleSlots, `${reload}: vehicle weapon slots restored`);
      assert.deepEqual(savedVehicle.vehicle?.mountedWeapons, ['Rheinmetall 120mm Gun', 'M2HB ×2'], `${reload}: mounted weapon names restored`);
      assert.deepEqual(savedVehicle.vehicleCrew, { pilotCharacterId: legacyNpc.id, gunnerCharacterId: printedNpc.id }, `${reload}: crew IDs restored`);
      await act(async () => renderer!.unmount());
      renderer = undefined;
    }

    const repairHistoryReadCount = reads.length;
    const repairHistoryWriteCount = writes.length;
    await t.test('vehicle repair history survives character updates, campaign saves, and reloads', async () => {
      campaign = undefined;
      const current = await mount();
      const spawned = spawnVehicleCharacter(BUILT_IN_VEHICLES[0], 'repair-history-lifecycle');
      const damaged = applyVehicleSystemDamage(spawned.vehicle!, 'engine', 20);
      const repairableCharacter = { ...spawned, vehicle: damaged };
      const successfulAttempt = resolveVehicleRepairAttempt(damaged, {
        id: 'repair-history-success',
        systemId: 'engine',
        mechanicCharacterId: legacyNpc.id,
        mechanicName: legacyNpc.name,
        repairSkill: 80,
        checkRoll: 40,
        repairDice: [1, 2, 3],
        createdAt: '2026-10-26T12:00:00.000Z',
      });
      assert.ok(successfulAttempt);
      const hpAfterSuccess = successfulAttempt.vehicle.systems.find(system => system.id === 'engine')!.currentHp;
      const failedAttempt = resolveVehicleRepairAttempt(successfulAttempt.vehicle, {
        id: 'repair-history-failure',
        systemId: 'engine',
        mechanicCharacterId: legacyNpc.id,
        mechanicName: legacyNpc.name,
        repairSkill: 80,
        checkRoll: 100,
        repairDice: [],
        createdAt: '2026-10-26T12:08:00.000Z',
      });
      assert.ok(failedAttempt);
      assert.equal(failedAttempt.record.succeeded, false);
      assert.equal(failedAttempt.record.restoredHp, 0);
      assert.equal(
        failedAttempt.vehicle.systems.find(system => system.id === 'engine')?.currentHp,
        hpAfterSuccess,
        'failed repair leaves the engine HP unchanged',
      );

      await act(async () => {
        current.addCharacter(repairableCharacter);
        current.updateCharacter({ ...repairableCharacter, vehicle: successfulAttempt.vehicle });
        current.updateCharacter({ ...repairableCharacter, vehicle: failedAttempt.vehicle });
        await new Promise(resolve => setTimeout(resolve, 0));
      });
      const persistedCharacter = currentCampaign().characters.find(character => character.id === spawned.id)!;
      assert.deepEqual(persistedCharacter.vehicle?.repairHistory, [
        successfulAttempt.record,
        failedAttempt.record,
      ], 'both attempts remain attached after character updates');
      const savedCharacter = JSON.parse(storage.get(STORAGE_KEY)!).characters.find(
        (character: Character) => character.id === spawned.id,
      );
      assert.deepEqual(savedCharacter.vehicle.repairHistory, [
        successfulAttempt.record,
        failedAttempt.record,
      ], 'campaign autosave persists both attempts once');
      assert.equal(savedCharacter.vehicle.systems.find(
        (system: { id: string }) => system.id === 'engine',
      )?.currentHp, hpAfterSuccess, 'saved failed attempt does not restore HP');

      await act(async () => renderer!.unmount());
      renderer = undefined;
      campaign = undefined;
      const restored = await mount();
      const reloadedCharacter = restored.characters.find(character => character.id === spawned.id)!;
      assert.deepEqual(reloadedCharacter.vehicle?.repairHistory, [
        successfulAttempt.record,
        failedAttempt.record,
      ], 'reload does not lose or duplicate either attempt');
      assert.equal(reloadedCharacter.vehicle?.systems.find(system => system.id === 'engine')?.currentHp, hpAfterSuccess);
      await act(async () => renderer!.unmount());
      renderer = undefined;
      campaign = undefined;
    });
    reads.splice(repairHistoryReadCount);
    writes.splice(repairHistoryWriteCount);

    await t.test('deleted custom perk refunds survive portable import and cold reload', async () => {
      const readsBeforeTransfer = reads.length;
      const writesBeforeTransfer = writes.length;
      const deletedPerkId = 'deleted-perk-campaign-reload';
      const deletedOwner: Character = {
        ...legacyNpc,
        id: 'deleted-perk-campaign-owner',
        name: 'Trained Specialist',
        special: { ...legacyNpc.special, strength: 8 },
        skills: {
          ...legacyNpc.skills,
          smallGuns: 25,
          meleeWeapons: 20,
        },
        perks: [{
          perkId: deletedPerkId,
          rank: 2,
          customPerkNameSnapshot: 'Trained Specialist',
          appliedCustomPerkGrants: [
            { effectId: 'strength-training', rank: 1, kind: 'specialBonus', special: 'strength', amount: 1 },
            { effectId: 'small-guns-training', rank: 1, kind: 'skillBonus', skill: 'smallGuns', amount: 4 },
            { effectId: 'strength-training', rank: 2, kind: 'specialBonus', special: 'strength', amount: 1 },
            { effectId: 'small-guns-training', rank: 2, kind: 'skillBonus', skill: 'smallGuns', amount: 4 },
          ],
        }],
      };
      const portable = createCampaignBundle({
        ...fixture,
        characters: [deletedOwner],
        customPerks: [],
        currentRound: 1,
        combatActive: false,
        activeEntryId: null,
      }, []);
      const parsed = parseCampaignFile(JSON.stringify(portable));
      assert.ok(
        parsed.ok && parsed.source === 'portable',
        `the campaign export parses for transfer: ${JSON.stringify(parsed)}`,
      );
      if (!parsed.ok || parsed.source !== 'portable') {
        throw new Error('Expected a valid portable campaign transfer');
      }

      storage.clear();
      campaign = undefined;
      try {
        const emptyCampaign = await mount();
        await act(async () => {
          assert.deepEqual(
            await emptyCampaign.importCampaign(JSON.stringify(parsed.bundle.state)),
            { ok: true },
            'the portable campaign imports successfully',
          );
        });
        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;

        const transferredCampaign = await mount();
        const transferredOwner = transferredCampaign.characters.find(
          character => character.id === deletedOwner.id,
        );
        assert.ok(transferredOwner, 'the transferred character is restored from campaign storage');
        assert.deepEqual(transferredCampaign.customPerks, [], 'the deleted definition remains absent');
        const transferredPerk = transferredOwner.perks[0];
        assert.equal(transferredPerk.customPerkNameSnapshot, 'Trained Specialist',
          'the deleted perk label survives import and cold reload');
        assert.equal(transferredPerk.rank, 2, 'both owned ranks survive import and cold reload');
        assert.deepEqual(transferredPerk.appliedCustomPerkGrants, deletedOwner.perks[0].appliedCustomPerkGrants,
          'all recorded grant targets and amounts survive import and cold reload');

        const partialRefund = reverseCustomPerkOneTimeGrantsAboveRank({
          ...transferredOwner,
          perks: transferredOwner.perks.map(perk => perk.perkId === deletedPerkId
            ? { ...perk, rank: 1 }
            : perk),
        }, deletedPerkId, 1);
        assert.deepEqual(partialRefund.special, { ...transferredOwner.special, strength: 7 },
          'one-rank refund reverses only rank two');
        assert.deepEqual(partialRefund.skills, {
          ...deletedOwner.skills,
          meleeWeapons: deletedOwner.skills.meleeWeapons - 2,
          unarmed: deletedOwner.skills.unarmed - 2,
        }, 'only skills derived from the removed Strength point are rebased');
        assert.deepEqual(computeCustomPerkEffects(partialRefund, []).skillBonuses, { smallGuns: 4 },
          'the remaining rank keeps its recorded skill bonus without a definition');

        const allGrantsReversed = reverseCustomPerkOneTimeGrants(transferredOwner, deletedPerkId);
        const fullRefund = {
          ...allGrantsReversed,
          perks: refundPerk(allGrantsReversed.perks, deletedPerkId).perks,
        };
        assert.deepEqual(fullRefund.special, { ...transferredOwner.special, strength: 6 },
          'all-ranks refund reverses both recorded SPECIAL grants');
        assert.deepEqual(fullRefund.skills, {
          ...deletedOwner.skills,
          meleeWeapons: deletedOwner.skills.meleeWeapons - 4,
          unarmed: deletedOwner.skills.unarmed - 4,
        }, 'all-ranks refund changes only skills derived from reversed grants');
        assert.equal(fullRefund.perks.length, 0, 'all-ranks refund removes the deleted perk');
        assert.deepEqual(computeCustomPerkEffects(fullRefund, []).skillBonuses, {},
          'all recorded skill bonuses are removed without the definition');
        await act(async () => renderer!.unmount());
        renderer = undefined;
      } finally {
        if (renderer) {
          await act(async () => renderer!.unmount());
          renderer = undefined;
        }
        campaign = undefined;
        storage.set(STORAGE_KEY, persistedRaw);
        reads.splice(readsBeforeTransfer);
        writes.splice(writesBeforeTransfer);
      }
    });

    const lifecycleReadCount = reads.length;
    const lifecycleWriteCount = writes.length;
    await t.test('portable campaign transfer keeps custom NPC race tags active for perk conditions after reload', async () => {
      const builtInSubtypePerk: CustomPerkDefinition = {
        id: 'transferred-builtin-subtype-perk',
        name: 'Mutant Hunter',
        description: 'A bonus against feral ghouls.',
        category: 'combat',
        minLevel: 1,
        maxRanks: 1,
        conditions: { defenderRaceTags: ['race-feral-ghoul'] },
        programmatic: true,
        effects: [{ id: 'subtype-hit', kind: 'toHit', value: 2 }],
      };
      const campaignTagPerk: CustomPerkDefinition = {
        id: 'transferred-campaign-race-perk',
        name: 'Large Target Hunter',
        description: 'A bonus against large targets.',
        category: 'combat',
        minLevel: 1,
        maxRanks: 1,
        conditions: { defenderRaceTags: ['campaign-large-target'] },
        programmatic: true,
        effects: [{ id: 'campaign-tag-hit', kind: 'toHit', value: 3 }],
      };
      const perkOwner: Character = {
        ...legacyNpc,
        perks: [
          { perkId: builtInSubtypePerk.id, rank: 1 },
          { perkId: campaignTagPerk.id, rank: 1 },
        ],
      };
      const bundle = createCampaignBundle({
        ...fixture,
        characters: [perkOwner],
        customPerks: [...fixture.customPerks, builtInSubtypePerk, campaignTagPerk],
        currentRound: 1,
        combatActive: false,
        activeEntryId: null,
      }, []);
      const parsed = parseCampaignFile(JSON.stringify(bundle));
      assert.ok(
        parsed.ok && parsed.source === 'portable',
        `the tagged campaign exports as a valid portable file: ${JSON.stringify(parsed)}`,
      );
      if (!parsed.ok || parsed.source !== 'portable') {
        throw new Error('Expected a valid portable campaign transfer');
      }

      storage.clear();
      campaign = undefined;
      try {
        const emptyCampaign = await mount();
        await act(async () => {
          assert.deepEqual(
            await emptyCampaign.importCampaign(JSON.stringify(parsed.bundle.state)),
            { ok: true },
            'the portable campaign with race-tagged perk conditions imports',
          );
        });
        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;

        const transferredCampaign = await mount();
        const importedTemplate = transferredCampaign.customBestiaryTemplates
          .find(template => template.id === legacyTemplate.id);
        assert.ok(importedTemplate, 'the custom NPC template is restored after transfer and reload');
        assert.deepEqual(importedTemplate.raceTags, ['race-feral-ghoul', 'campaign-large-target'],
          'the built-in subtype and campaign race tags remain on the restored template');
        const importedPerks = transferredCampaign.customPerks;
        const importedBuiltInSubtypePerk = importedPerks.find(perk => perk.id === builtInSubtypePerk.id);
        const importedCampaignTagPerk = importedPerks.find(perk => perk.id === campaignTagPerk.id);
        assert.ok(importedBuiltInSubtypePerk, 'the built-in subtype perk condition is restored');
        assert.ok(importedCampaignTagPerk, 'the campaign-tag perk condition is restored');
        const attacker = transferredCampaign.characters.find(character => character.id === perkOwner.id)!;
        const spawnedNpc = spawnBestiaryTemplate(
          importedTemplate,
          BUILT_IN_WEAPONS,
          'Transferred Tagged NPC',
          'transferred-tagged-npc',
        );
        assert.ok(spawnedNpc.raceTags?.includes('race-feral-ghoul'),
          'the spawned NPC keeps its built-in subtype tag');
        assert.ok(spawnedNpc.raceTags?.includes('campaign-large-target'),
          'the spawned NPC keeps its campaign race tag');

        assert.equal(computeCustomPerkEffects(attacker, [importedBuiltInSubtypePerk], {
          defender: spawnedNpc,
        }).toHit, 2, 'the built-in subtype tag activates its matching perk condition');
        assert.equal(computeCustomPerkEffects(attacker, [importedCampaignTagPerk], {
          defender: spawnedNpc,
        }).toHit, 3, 'the campaign tag activates its matching perk condition');
        assert.equal(computeCustomPerkEffects(attacker, importedPerks, {
          defender: { ...spawnedNpc, raceTags: ['race-other', 'campaign-other'] },
        }).toHit, 0, 'unmatched race tags do not activate either perk');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('portable campaign transfer keeps custom chem-tag perk bonuses after reload', async () => {
      const taggedChem = {
        id: 'transferred-battle-serum',
        name: 'Battle Serum',
        category: 'chem' as const,
        value: 100,
        description: 'A campaign-created combat stimulant.',
        effectText: 'GM-adjudicated effects.',
        isCustom: true,
      };
      const unmatchedChem = {
        id: 'transferred-calm-tonic',
        name: 'Calm Tonic',
        category: 'chem' as const,
        value: 80,
        description: 'A separate campaign-created chem.',
        effectText: 'GM-adjudicated effects.',
        isCustom: true,
      };
      const campaignChemTag: CampaignChemTag = {
        id: 'transferred-combat-serums',
        label: 'Combat serums',
        chemIds: [taggedChem.id],
        retired: true,
      };
      const chemTagPerk: CustomPerkDefinition = {
        id: 'transferred-custom-chem-perk',
        name: 'Serum Hunter',
        description: 'A bonus against targets using a combat serum.',
        category: 'combat',
        minLevel: 1,
        maxRanks: 1,
        programmatic: true,
        conditions: {
          defenderChemTags: [getCampaignChemConditionTagId(campaignChemTag.id)],
        },
        effects: [{ id: 'serum-target-hit', kind: 'toHit', value: 6 }],
      };
      const perkOwner: Character = {
        ...legacyNpc,
        id: 'transferred-custom-chem-perk-owner',
        perks: [{ perkId: chemTagPerk.id, rank: 1 }],
      };
      const bundle = createCampaignBundle({
        ...fixture,
        characters: [perkOwner],
        customPerks: [...fixture.customPerks, chemTagPerk],
        customConsumables: [taggedChem, unmatchedChem],
        campaignChemTags: [campaignChemTag],
        currentRound: 1,
        combatActive: false,
        activeEntryId: null,
      }, []);
      const parsed = parseCampaignFile(JSON.stringify(bundle));
      assert.ok(
        parsed.ok && parsed.source === 'portable',
        `the campaign with custom chems exports as a valid portable file: ${JSON.stringify(parsed)}`,
      );
      if (!parsed.ok || parsed.source !== 'portable') {
        throw new Error('Expected a valid portable campaign with custom chem profiles');
      }

      storage.clear();
      campaign = undefined;
      try {
        const emptyCampaign = await mount();
        await act(async () => {
          assert.deepEqual(
            await emptyCampaign.importCampaign(JSON.stringify(parsed.bundle.state)),
            { ok: true },
            'the portable campaign with custom chem profiles imports successfully',
          );
        });
        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;

        const transferredCampaign = await mount();
        assert.deepEqual(transferredCampaign.customConsumables, [taggedChem, unmatchedChem],
          'reload retains both campaign-created chem profiles');
        assert.deepEqual(transferredCampaign.campaignChemTags, [campaignChemTag],
          'reload retains the retired campaign chem tag assigned to the custom profile');
        const importedPerk = transferredCampaign.customPerks.find(perk => perk.id === chemTagPerk.id);
        assert.ok(importedPerk, 'reload retains the custom perk condition and effect');
        const attacker = transferredCampaign.characters.find(character => character.id === perkOwner.id)!;
        assert.ok(attacker.perks.some(perk => perk.perkId === chemTagPerk.id),
          'reload retains the perk owner’s rank');

        const defenderUsing = (chemId: string): Character => ({
          ...printedNpc,
          effects: [{
            id: `active-${chemId}`,
            kind: 'chem',
            chemId,
            name: chemId === taggedChem.id ? taggedChem.name : unmatchedChem.name,
            isActive: true,
          }],
        } as unknown as Character);
        const targetBonus = (defender: Character) => computeCustomPerkEffects(
          attacker,
          [importedPerk],
          {
            defender,
            campaignChemTags: transferredCampaign.campaignChemTags,
          },
        ).toHit;

        assert.equal(targetBonus(defenderUsing(taggedChem.id)), 6,
          'the transferred campaign chem tag activates the target-specific perk');
        assert.equal(targetBonus(defenderUsing(unmatchedChem.id)), 0,
          'a different imported custom chem does not activate the perk');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('transferred target-specific perk bonuses and damage resolve after import and reload', async () => {
      storage.clear();
      campaign = undefined;
      const emptyCampaign = await mount();
      await act(async () => {
        assert.deepEqual(
          await emptyCampaign.importCampaign(raw),
          { ok: true },
          'campaign containing the target-specific perk imports successfully',
        );
      });
      await act(async () => renderer!.unmount());
      renderer = undefined;
      campaign = undefined;

      const transferredCampaign = await mount();
      assert.deepEqual(transferredCampaign.customPerks, [customPerk, legacyCustomPerk],
        'reload retains the transferred target-specific perk definition');
      assert.deepEqual(transferredCampaign.campaignChemTags, [campaignChemTag],
        'reload retains the campaign chem-tag definition and its assigned chem IDs');
      const attacker = transferredCampaign.characters.find(character => character.id === legacyNpc.id)!;
      assert.ok(attacker.perks.some(perk => perk.perkId === customPerk.id),
        'reload retains the attacker’s custom perk');

      const attackWeapon = {
        ...BUILT_IN_WEAPONS[0],
        tags: ['campaign-ranged'],
      };
      const attackerArmor = {
        ...BUILT_IN_ARMOR[0],
        tags: ['campaign-insulated'],
      };
      const defenderWeapon = {
        ...BUILT_IN_WEAPONS[0],
        tags: ['campaign-ranged'],
      };
      const defenderArmor = {
        ...BUILT_IN_ARMOR[0],
        tags: ['campaign-insulated'],
      };
      const matchingDefender = {
        ...printedNpc,
        race: 'superMutant',
        raceTags: ['campaign-large-target'],
        conditions: ['exposed'],
        effects: [{
          id: 'active-jet',
          kind: 'chem',
          chemId: 'jet',
          name: 'Jet',
          isActive: true,
        }],
      } as unknown as Character;
      const resolveAttackBonus = (
        defender: Character,
        targetWeapon = defenderWeapon,
        targetArmor: Armor[] = [defenderArmor],
      ) => computeCustomPerkEffects(attacker, transferredCampaign.customPerks, {
        weapon: attackWeapon,
        armor: [attackerArmor],
        mode: 'single',
        defender,
        defenderWeapon: targetWeapon,
        defenderArmor: targetArmor,
        campaignChemTags: transferredCampaign.campaignChemTags,
      }).toHit;

      assert.equal(resolveAttackBonus(matchingDefender), 7,
        'combat calculation applies the perk when race, equipment, state, and campaign chem tag all match');
      assert.equal(resolveAttackBonus({
        ...matchingDefender,
        effects: [{
          id: 'active-psycho',
          kind: 'chem',
          chemId: 'psycho',
          name: 'Psycho',
          isActive: true,
        }],
      } as unknown as Character), 0,
      'perk does not apply when the defender uses a chem outside the imported campaign tag');
      assert.equal(resolveAttackBonus({ ...matchingDefender, race: 'human' }), 0,
        'perk does not apply when the defender race does not match');
      assert.equal(resolveAttackBonus(matchingDefender, {
        ...defenderWeapon,
        tags: [],
      }), 0, 'perk does not apply when defender weapon equipment does not match');
      assert.equal(resolveAttackBonus(matchingDefender, defenderWeapon, [{
        ...defenderArmor,
        tags: [],
      }]), 0, 'perk does not apply when defender armor equipment does not match');
      assert.equal(resolveAttackBonus({ ...matchingDefender, conditions: [] }), 0,
        'perk does not apply when the defender combat state does not match');
      assert.equal(resolveAttackBonus({
        ...matchingDefender,
        effects: [{ id: 'inactive-jet', kind: 'chem', chemId: 'jet', name: 'Jet', isActive: false }],
      } as unknown as Character), 0, 'perk does not apply when the required chem is inactive');
      assert.equal(computeCustomPerkEffects(attacker, transferredCampaign.customPerks, {
        weapon: { ...attackWeapon, tags: [] },
        armor: [attackerArmor],
        mode: 'single',
        defender: matchingDefender,
        defenderWeapon,
        defenderArmor: [defenderArmor],
      }).toHit, 0, 'perk does not apply when the attacker weapon condition does not match');
      assert.equal(computeCustomPerkEffects(attacker, transferredCampaign.customPerks, {
        weapon: attackWeapon,
        armor: [{ ...attackerArmor, tags: [] }],
        mode: 'single',
        defender: matchingDefender,
        defenderWeapon,
        defenderArmor: [defenderArmor],
      }).toHit, 0, 'perk does not apply when the attacker armor condition does not match');

      const attackerAtRank = (rank: number): Character => ({
        ...attacker,
        equippedBodyArmorId: attackerArmor.id,
        perks: attacker.perks.map(owned => owned.perkId === customPerk.id ? { ...owned, rank } : owned),
      });
      const damageComponentsAtRank = (rank: number) => computeAttackCustomPerkEffects(
        attackerAtRank(rank),
        transferredCampaign.customPerks,
        {
          selectedWeapon: attackWeapon,
          allArmor: [attackerArmor],
          mode: 'single',
          defender: matchingDefender,
          defenderWeapon,
          defenderArmor: [defenderArmor],
          campaignChemTags: transferredCampaign.campaignChemTags,
        },
      ).damageComponents.map(({ type, dmgBonus }) => [type, dmgBonus]);
      const resolveFinalDamage = (defender: Character, targetArmor: Armor, rank = 2) => {
        const combatAttacker = attackerAtRank(rank);
        const perkEffects = computeAttackCustomPerkEffects(combatAttacker, transferredCampaign.customPerks, {
          selectedWeapon: attackWeapon,
          allArmor: [attackerArmor],
          mode: 'single',
          defender,
          defenderWeapon,
          defenderArmor: [defenderArmor],
          campaignChemTags: transferredCampaign.campaignChemTags,
        });
        const protectionFor = (damageType: DamageType) => computeCombinedProtection(
          targetArmor,
          null,
          damageType,
        );
        const weaponProtection = protectionFor(attackWeapon.damageType);
        const weaponDamage = resolveDamagePipeline({
          initialDiceDamage: 6,
          flatDamageBonus: 0,
          criticalMultiplier: 1,
          damageThreshold: weaponProtection.dt,
          damageResistance: weaponProtection.dr,
        }).finalDamage;
        const perkDamage = perkEffects.damageComponents.length > 0
          ? resolveAmmoDamageComponents({
            components: perkEffects.damageComponents,
            rollDie: () => 1,
            resolveProtection: damageType => {
              const protection = protectionFor(damageType);
              return { damageThreshold: protection.dt, damageResistance: protection.dr };
            },
          }).totalHpDamage
          : 0;
        return { weaponDamage, perkDamage, totalDamage: weaponDamage + perkDamage };
      };
      const armoredMatchingTarget: Armor = {
        ...defenderArmor,
        dtNormal: 2,
        drNormal: 50,
        dtLaser: 9,
        drLaser: 90,
      };
      const lightlyArmoredNonmatchingTarget: Armor = {
        ...defenderArmor,
        dtNormal: 1,
        drNormal: 0,
        dtLaser: 0,
        drLaser: 0,
      };
      assert.deepEqual(damageComponentsAtRank(1), [
        ['normal', 5],
        ['fire', 2],
      ], 'reload retains the fixed damage amount and one rank of scaled damage');
      assert.deepEqual(damageComponentsAtRank(2), [
        ['normal', 5],
        ['fire', 4],
      ], 'rank-scaled damage doubles while the fixed damage amount stays unchanged');
      assert.deepEqual(resolveFinalDamage(matchingDefender, armoredMatchingTarget, 1), {
        weaponDamage: 2,
        perkDamage: 4,
        totalDamage: 6,
      }, 'matching target attack resolves rank-one damage after campaign import and reload');
      assert.deepEqual(resolveFinalDamage(matchingDefender, armoredMatchingTarget), {
        weaponDamage: 2,
        perkDamage: 6,
        totalDamage: 8,
      }, 'matching target attack resolves rank-two damage after campaign import and reload');
      assert.deepEqual(resolveFinalDamage(
        { ...matchingDefender, race: 'human' },
        lightlyArmoredNonmatchingTarget,
      ), {
        weaponDamage: 5,
        perkDamage: 0,
        totalDamage: 5,
      }, 'a non-matching target with different armor receives only its protected base attack damage');

      await act(async () => renderer!.unmount());
      renderer = undefined;
      campaign = undefined;
    });
    reads.splice(lifecycleReadCount);
    writes.splice(lifecycleWriteCount);

    await t.test('maximum Ghoul healing progress survives save reload and portable campaign transfer exactly once', async () => {
      const readsBeforeGhoul = reads.length;
      const writesBeforeGhoul = writes.length;
      storage.clear();
      campaign = undefined;

      try {
        const empty = await mount();
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };
        const ghoul: Character = {
          ...legacyNpc,
          id: 'persistent-ghoul',
          name: 'Persistent Ghoul',
          race: 'ghoul',
          currentHp: 4,
          maxHp: 10,
          accumulatedRadiation: 0,
          ghoulRadiationHealingRemainder: 0,
        };
        const secondGhoul: Character = {
          ...ghoul,
          id: 'persistent-ghoul-two',
          name: 'Second Persistent Ghoul',
          currentHp: 6,
          ghoulRadiationHealingRemainder: 7,
        };
        const initialCampaign = JSON.stringify({
          ...fixture,
          characters: [ghoul, secondGhoul],
          mutantGhoulRadiationRules: true,
          ghoulRadiationHealingOption: 2,
        });
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(initialCampaign), { ok: true });
        });
        const importedCharacters = structuredClone(current().characters);
        for (const invalidRemainder of [-1, 9.5, 10]) {
          const invalidCampaign = JSON.stringify({
            ...fixture,
            characters: [{ ...ghoul, ghoulRadiationHealingRemainder: invalidRemainder }],
            mutantGhoulRadiationRules: true,
            ghoulRadiationHealingOption: 2,
          });
          await act(async () => {
            assert.deepEqual(
              await current().importCampaign(invalidCampaign),
              { ok: false, message: 'This campaign file contains invalid data.' },
              `campaign import rejects invalid Ghoul remainder ${invalidRemainder}`,
            );
          });
          assert.deepEqual(current().characters, importedCharacters, 'rejected import leaves valid campaign state unchanged');
        }

        await act(async () => {
          current().adjustRadiation(ghoul.id, 4);
        });
        assert.equal(current().characters[0].currentHp, 4, 'partial progress does not heal early');
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, 4);
        assert.equal(current().characters[1].ghoulRadiationHealingRemainder, 7,
          'radiation for one Ghoul does not change another Ghoul’s progress');
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters[0].ghoulRadiationHealingRemainder,
          4,
          'autosave includes the partial progress',
        );
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters[1].ghoulRadiationHealingRemainder,
          7,
          'autosave keeps the other Ghoul’s distinct progress',
        );

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloaded = await mount();
        assert.equal(reloaded.characters[0].ghoulRadiationHealingRemainder, 4, 'reload restores the exact remainder');
        assert.equal(reloaded.characters[0].currentHp, 4, 'reload does not apply the partial healing again');
        assert.equal(reloaded.characters[1].ghoulRadiationHealingRemainder, 7,
          'reload restores the second Ghoul’s different remainder');
        assert.equal(reloaded.characters[1].currentHp, 6, 'reload does not replay the second Ghoul’s healing');

        await act(async () => {
          current().adjustRadiation(ghoul.id, 6);
        });
        assert.equal(current().characters[0].currentHp, 5, 'the threshold grants exactly one HP');
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, 0);
        assert.equal(current().characters[1].currentHp, 6, 'healing one Ghoul does not change another Ghoul’s HP');
        assert.equal(current().characters[1].ghoulRadiationHealingRemainder, 7);

        await act(async () => {
          current().adjustRadiation(ghoul.id, 9);
        });
        const portableState = {
          characters: current().characters,
          customWeapons: [],
          customArmor: [],
          customAmmo: [],
          customBestiaryTemplates: [],
          initiativeEntries: [],
          currentRound: 1,
          combatActive: false,
          activeEntryId: null,
          customPerks: current().customPerks,
          customWeaponMods: current().customWeaponMods,
          campaignRuleTags: current().campaignRuleTags,
          campaignRaceTags: current().campaignRaceTags,
          mutantGhoulRadiationRules: true,
          ghoulRadiationHealingOption: 2 as const,
        };
        const portableBundle = createCampaignBundle(
          portableState,
          [],
        );
        const parsedPortable = parseCampaignFile(JSON.stringify(portableBundle));
        assert.equal(parsedPortable.ok, true, `campaign export parses successfully: ${JSON.stringify(parsedPortable)}`);
        if (!parsedPortable.ok || parsedPortable.source !== 'portable') {
          throw new Error('Expected portable campaign export');
        }
        for (const invalidRemainder of [-1, 9.5, 10]) {
          const invalidPortable = structuredClone(portableBundle);
          invalidPortable.state.characters[0].ghoulRadiationHealingRemainder = invalidRemainder;
          assert.equal(
            parseCampaignFile(JSON.stringify(invalidPortable)).ok,
            false,
            `portable campaign import rejects invalid Ghoul remainder ${invalidRemainder}`,
          );
        }
        assert.deepEqual(parsedPortable.bundle.state.customPerks, [customPerk, legacyCustomPerk],
          'portable export validates and retains all defender and legacy perk conditions');
        assert.equal(
          parsedPortable.bundle.state.characters[0].ghoulRadiationHealingRemainder,
          9,
          'portable export preserves the maximum valid progress',
        );
        assert.equal(
          parsedPortable.bundle.state.characters[1].ghoulRadiationHealingRemainder,
          7,
          'portable export preserves the other Ghoul’s distinct progress',
        );
        for (const invalidRemainder of [-1, 9.5, 10]) {
          const invalidPortable = structuredClone(portableBundle);
          invalidPortable.state.characters[1].ghoulRadiationHealingRemainder = invalidRemainder;
          assert.equal(
            parseCampaignFile(JSON.stringify(invalidPortable)).ok,
            false,
            `portable campaign import rejects invalid second-Ghoul remainder ${invalidRemainder}`,
          );
        }
        await act(async () => {
          assert.deepEqual(
            await current().importCampaign(JSON.stringify(parsedPortable.bundle.state)),
            { ok: true },
            'portable campaign import succeeds',
          );
        });
        assert.equal(current().characters[0].currentHp, 5, 'campaign transfer does not replay prior healing');
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, 9);
        assert.equal(current().characters[1].currentHp, 6);
        assert.equal(current().characters[1].ghoulRadiationHealingRemainder, 7);
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters[0].ghoulRadiationHealingRemainder,
          9,
          'portable import autosaves the maximum valid progress',
        );
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters[1].ghoulRadiationHealingRemainder,
          7,
          'portable import autosaves the other Ghoul’s distinct progress',
        );

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const transferReload = await mount();
        assert.equal(transferReload.characters[0].currentHp, 5, 'transferred save reload keeps the existing HP total');
        assert.equal(transferReload.characters[0].ghoulRadiationHealingRemainder, 9);
        assert.equal(transferReload.characters[1].currentHp, 6);
        assert.equal(transferReload.characters[1].ghoulRadiationHealingRemainder, 7,
          'transferred reload keeps the second Ghoul’s progress separate');
        assert.deepEqual(transferReload.customPerks, [customPerk, legacyCustomPerk],
          'transferred save reload retains defender-specific and legacy perk conditions');
        await act(async () => {
          current().adjustRadiation(ghoul.id, 1);
        });
        assert.equal(current().characters[0].currentHp, 6, 'transferred remainder grants exactly one HP when completed');
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, 0);
        assert.equal(current().characters[1].currentHp, 6, 'completing the first remainder does not heal the second Ghoul');
        assert.equal(current().characters[1].ghoulRadiationHealingRemainder, 7);
        await act(async () => {
          current().adjustRadiation(secondGhoul.id, 3);
        });
        assert.equal(current().characters[0].currentHp, 6, 'the second Ghoul’s healing does not change the first Ghoul’s HP');
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, 0);
        assert.equal(current().characters[1].currentHp, 7, 'the second Ghoul completes its own healing threshold');
        assert.equal(current().characters[1].ghoulRadiationHealingRemainder, 0);

        await act(async () => {
          current().adjustRadiation(ghoul.id, 7);
        });
        const partiallyHealedGhoul = current().characters[0];
        assert.equal(partiallyHealedGhoul.ghoulRadiationHealingRemainder, 7);
        await act(async () => {
          current().updateCharacter({ ...partiallyHealedGhoul, race: 'human' });
        });
        const human = current().characters[0];
        assert.equal(human.ghoulRadiationHealingRemainder, undefined,
          'changing away from Ghoul clears partial healing progress');
        assert.equal(human.currentHp, 6, 'changing race does not alter HP');
        assert.equal(human.accumulatedRadiation, 27, 'changing race does not alter accumulated radiation');
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters[0].ghoulRadiationHealingRemainder,
          undefined,
          'autosave does not retain Ghoul progress on another race',
        );

        await act(async () => {
          current().updateCharacter({ ...human, race: 'ghoul' });
          current().adjustRadiation(ghoul.id, 3);
        });
        assert.equal(current().characters[0].currentHp, 6,
          'returning to Ghoul cannot convert discarded progress into HP');
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, 3);
        await act(async () => {
          current().adjustRadiation(ghoul.id, 7);
        });
        assert.equal(current().characters[0].currentHp, 7,
          'only fresh radiation after the race change completes a healing threshold');
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, 0);

        for (const invalidRemainder of [-1, 9.5, 10]) {
          await act(async () => renderer!.unmount());
          renderer = undefined;
          const tamperedSave = JSON.parse(storage.get(STORAGE_KEY)!);
          tamperedSave.characters[0].ghoulRadiationHealingRemainder = invalidRemainder;
          storage.set(STORAGE_KEY, JSON.stringify(tamperedSave));
          campaign = undefined;
          await mount();
          assert.equal(
            current().characters[0].ghoulRadiationHealingRemainder,
            undefined,
            `persisted reload removes invalid Ghoul remainder ${invalidRemainder}`,
          );
          const hpBeforeRadiation = current().characters[0].currentHp;
          await act(async () => {
            current().adjustRadiation(ghoul.id, 1);
          });
          assert.equal(current().characters[0].currentHp, hpBeforeRadiation,
            'invalid saved progress cannot grant unexpected healing');
        }

        const importedHuman: Character = {
          ...ghoul,
          id: 'imported-human-with-ghoul-progress',
          name: 'Imported Human',
          race: 'human',
          currentHp: 6,
          accumulatedRadiation: 321,
          ghoulRadiationHealingRemainder: 7,
        };
        await act(async () => {
          assert.deepEqual(
            await current().importCampaign(JSON.stringify({
              ...fixture,
              characters: [importedHuman],
              mutantGhoulRadiationRules: true,
              ghoulRadiationHealingOption: 2,
            })),
            { ok: true },
            'campaign import accepts a valid legacy remainder on a non-Ghoul',
          );
        });
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, undefined,
          'campaign import removes Ghoul-only progress from a non-Ghoul');
        assert.equal(current().characters[0].currentHp, 6, 'campaign import leaves HP unchanged');
        assert.equal(current().characters[0].accumulatedRadiation, 321,
          'campaign import leaves accumulated radiation unchanged');
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters[0].ghoulRadiationHealingRemainder,
          undefined,
          'campaign autosave does not retain progress on a non-Ghoul',
        );

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const staleNonGhoulSave = JSON.parse(storage.get(STORAGE_KEY)!);
        staleNonGhoulSave.characters[0].ghoulRadiationHealingRemainder = 5;
        storage.set(STORAGE_KEY, JSON.stringify(staleNonGhoulSave));
        const reloadedHuman = await mount();
        assert.equal(reloadedHuman.characters[0].ghoulRadiationHealingRemainder, undefined,
          'saved-campaign reload removes Ghoul-only progress from a non-Ghoul');
        assert.equal(reloadedHuman.characters[0].currentHp, 6, 'saved-campaign reload leaves HP unchanged');
        assert.equal(reloadedHuman.characters[0].accumulatedRadiation, 321,
          'saved-campaign reload leaves accumulated radiation unchanged');

        await act(async () => {
          assert.deepEqual(await current().importCampaign(raw), { ok: true }, 'restore the lifecycle fixture');
        });
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        reads.splice(readsBeforeGhoul);
        writes.splice(writesBeforeGhoul);
      }
    });

    await t.test('campaign Ghoul healing rule changes clear and persist partial progress', async () => {
      const readsBeforeRuleChange = reads.length;
      const writesBeforeRuleChange = writes.length;
      storage.clear();
      campaign = undefined;

      try {
        const empty = await mount();
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };
        const ghoul: Character = {
          ...legacyNpc,
          id: 'rule-change-ghoul',
          name: 'Rule Change Ghoul',
          race: 'ghoul',
          currentHp: 4,
          maxHp: 10,
          accumulatedRadiation: 0,
          ghoulRadiationHealingRemainder: 0,
        };
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(JSON.stringify({
            ...fixture,
            characters: [ghoul],
            mutantGhoulRadiationRules: true,
            ghoulRadiationHealingOption: 2,
          })), { ok: true });
        });

        await act(async () => current().adjustRadiation(ghoul.id, 7));
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, 7);
        await act(async () => current().setGhoulRadiationHealingOption(3));
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, undefined,
          'changing the healing threshold clears the previous remainder');
        assert.equal(current().characters[0].currentHp, 4, 'changing the threshold does not alter HP');
        assert.equal(current().characters[0].accumulatedRadiation, 7,
          'changing the threshold does not alter accumulated radiation');
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters[0].ghoulRadiationHealingRemainder,
          undefined,
          'autosave omits progress cleared by the threshold change',
        );

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloadedAfterOptionChange = await mount();
        assert.equal(reloadedAfterOptionChange.ghoulRadiationHealingOption, 3);
        assert.equal(reloadedAfterOptionChange.characters[0].ghoulRadiationHealingRemainder, undefined,
          'reload retains the cleared remainder after the threshold change');
        await act(async () => current().adjustRadiation(ghoul.id, 2));
        assert.equal(current().characters[0].currentHp, 4,
          'fresh radiation starts below the new three-point healing threshold');
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, 2,
          'fresh radiation starts a new remainder under the changed threshold');
        await act(async () => current().adjustRadiation(ghoul.id, 1));
        assert.equal(current().characters[0].currentHp, 5,
          'only fresh radiation under the new setting grants healing');
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, 0);

        await act(async () => current().adjustRadiation(ghoul.id, 2));
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, 2);
        await act(async () => current().setMutantGhoulRadiationRules(false));
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, undefined,
          'disabling Ghoul radiation rules clears partial progress');
        assert.equal(current().characters[0].currentHp, 5, 'disabling rules does not alter HP');
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters[0].ghoulRadiationHealingRemainder,
          undefined,
          'autosave omits progress cleared when Ghoul radiation rules are disabled',
        );

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloadedAfterDisable = await mount();
        assert.equal(reloadedAfterDisable.mutantGhoulRadiationRules, false);
        assert.equal(reloadedAfterDisable.characters[0].ghoulRadiationHealingRemainder, undefined,
          'reload retains the cleared remainder after disabling Ghoul radiation rules');
        await act(async () => current().adjustRadiation(ghoul.id, 3));
        assert.equal(current().characters[0].currentHp, 5,
          'radiation under disabled Ghoul rules cannot use discarded progress to heal');
        assert.equal(current().characters[0].ghoulRadiationHealingRemainder, undefined,
          'disabled Ghoul rules do not start a healing remainder');
        await act(async () => {
          assert.deepEqual(await current().importCampaign(raw), { ok: true },
            'restore the lifecycle fixture for the remaining campaign tests');
        });
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        reads.splice(readsBeforeRuleChange);
        writes.splice(writesBeforeRuleChange);
      }
    });

    assert.deepEqual(reads, [STORAGE_KEY, STORAGE_KEY]);
    assert.deepEqual(writes, [STORAGE_KEY, STORAGE_KEY]);
    const saved = JSON.parse(storage.get(STORAGE_KEY)!);
    assert.deepEqual(saved.areaProfileRangeOverrides, {
      'ammo:rocket_explosive': { main: 38 },
      'ammo:51mm_explosive_mortar': { main: 999 },
    });
    assert.equal(saved.customBestiaryTemplates[0].usesDerivedArmorClass, true);
    assert.deepEqual(saved.bestiaryPortraits, fixture.bestiaryPortraits);
    assert.deepEqual(saved.bestiaryPortraitSettings, fixture.bestiaryPortraitSettings);
    assert.equal(saved.characters[0].usesDerivedArmorClass, true);
    assert.deepEqual(saved.characters[0].perks[0].appliedCustomPerkGrants, legacyNpc.perks[0].appliedCustomPerkGrants);
    assert.equal(saved.customPerks[0].effects[0].application, 'oneTime');
    assert.deepEqual(saved.campaignRuleTags, campaignRuleTags);
    assert.deepEqual(saved.customWeaponMods[0].appliesToTags, customWeaponMod.appliesToTags);
    assert.deepEqual(saved.customPerks, [customPerk, legacyCustomPerk]);
    assert.equal(saved.characters[2].vehicle.systems.find((system: { id: string }) => system.id === 'engine').currentHp, 45);
    assert.equal(saved.characters[2].vehicle.repairHistory[0].restoredHp, 15);
    assert.deepEqual(saved.characters[2].vehicle.weaponSlots, vehicleSlots);
    assert.deepEqual(saved.characters[2].vehicle.mountedWeapons, ['Rheinmetall 120mm Gun', 'M2HB ×2']);
    assert.deepEqual(saved.characters[2].vehicleCrew, { pilotCharacterId: legacyNpc.id, gunnerCharacterId: printedNpc.id });

    await t.test('ordinary campaign save failures are visible and retry saves the latest state', async () => {
      storage.clear();
      campaign = undefined;
      await mount(true);
      const current = () => {
        assert.ok(campaign);
        return campaign;
      };
      const renderedSaveStatus = (testID: string) =>
        renderer!.root.findAllByProps({ testID }).length > 0;
      const storedBefore = storage.get(STORAGE_KEY);
      assert.ok(storedBefore, 'the initial campaign save completed');
      rejectNextWrite = true;
      await act(async () => {
        current().setHardcoreRadiationRules(true);
        await Promise.resolve();
      });
      assert.equal(current().campaignSaveError, true, 'a rejected autosave is exposed to the app');
      assert.equal(current().campaignSaveSucceeded, false, 'a rejected write never reports a successful save');
      assert.equal(storage.get(STORAGE_KEY), storedBefore, 'a failed autosave does not replace the previous saved campaign');
      assert.equal(renderedSaveStatus('campaign-save-warning'), true,
        'the rendered warning appears when the local write fails');

      rejectNextWrite = true;
      await act(async () => {
        current().setMutantGhoulRadiationRules(true);
        await Promise.resolve();
      });
      assert.equal(current().campaignSaveError, true, 'a newer edit remains unsaved while storage continues to reject writes');
      assert.equal(storage.get(STORAGE_KEY), storedBefore, 'repeated failures keep the last confirmed campaign intact');

      assert.equal(renderedSaveStatus('campaign-save-warning'), true,
        'the failure warning remains visible while the latest campaign is unsaved');

      await act(async () => {
        assert.equal(await current().retryCampaignSave(), true, 'retry reports a successful write');
      });
      assert.equal(current().campaignSaveError, false, 'successful retry clears the warning');
      assert.equal(current().campaignSaveSucceeded, true, 'successful retry confirms the local campaign write');
      assert.equal(renderedSaveStatus('campaign-save-warning'), false,
        'a successful retry clears the rendered failure warning');
      assert.equal(renderedSaveStatus('campaign-save-success'), false,
        'routine successful saves do not show a banner');
      const savedAfterRetry = JSON.parse(storage.get(STORAGE_KEY)!);
      assert.equal(savedAfterRetry.hardcoreRadiationRules, true, 'retry persists the original pending campaign change');
      assert.equal(savedAfterRetry.mutantGhoulRadiationRules, true, 'retry includes newer changes made after the first failed save');

      holdNextWrite = true;
      await act(async () => {
        current().setHardcoreRadiationRules(false);
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      });
      assert.equal(typeof releaseHeldWrite, 'function', 'the next storage write is still pending');
      assert.equal(current().campaignSaveSucceeded, false, 'a pending write does not show a successful-save confirmation');
      await act(async () => {
        releaseHeldWrite?.();
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      });
      releaseHeldWrite = undefined;
      assert.equal(current().campaignSaveSucceeded, true, 'the confirmation appears after storage accepts the pending write');
      assert.equal(renderedSaveStatus('campaign-save-success'), false,
        'a later successful autosave remains silent');

      await act(async () => renderer!.unmount());
      renderer = undefined;
    });

    await t.test('an older successful save cannot clear a newer queued save warning', async () => {
      storage.clear();
      campaign = undefined;

      try {
        await mount();
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };
        assert.ok(storage.get(STORAGE_KEY), 'the initial campaign save completed');

        rejectNextWrite = true;
        await act(async () => {
          current().setHardcoreRadiationRules(true);
          await Promise.resolve();
        });
        assert.equal(current().campaignSaveError, true, 'a failed save establishes the warning');

        holdNextWrite = true;
        await act(async () => {
          current().setHardcoreRadiationRules(false);
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        });
        const releaseOlderWrite = releaseHeldWrite;
        assert.equal(typeof releaseOlderWrite, 'function', 'the older save is held by controlled storage');

        holdNextWrite = true;
        rejectNextWrite = true;
        const writesBeforeNewerSave = writes.length;
        await act(async () => {
          current().setMutantGhoulRadiationRules(true);
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        });
        assert.equal(writes.length, writesBeforeNewerSave,
          'the newer save is queued while the older storage write is pending');

        await act(async () => {
          releaseOlderWrite?.();
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        });
        assert.equal(typeof rejectHeldWrite, 'function', 'the newer failing save has reached controlled storage');
        assert.equal(current().campaignSaveError, true,
          'the older success does not clear the warning while the newer save is pending');
        assert.equal(current().campaignSaveSucceeded, false,
          'the older success does not show confirmation for the newer save');

        await act(async () => {
          rejectHeldWrite?.();
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        });
        releaseHeldWrite = undefined;
        rejectHeldWrite = undefined;

        assert.equal(current().campaignSaveError, true, 'the newer failed save remains visible');
        const storedCampaign = storage.get(STORAGE_KEY);
        assert.ok(storedCampaign, 'the last successful campaign remains stored');
        const lastSuccessfulCampaign = JSON.parse(storedCampaign);
        assert.equal(lastSuccessfulCampaign.hardcoreRadiationRules, false,
          'the older successful snapshot remains stored');
        assert.equal(lastSuccessfulCampaign.mutantGhoulRadiationRules, false,
          'the rejected newer change does not replace the last successful snapshot');
      } finally {
        releaseHeldWrite?.();
        rejectHeldWrite?.();
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('successful campaign import clears a stale autosave warning', async () => {
      storage.clear();
      campaign = undefined;

      try {
        await mount();
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };

        rejectNextWrite = true;
        await act(async () => {
          current().setHardcoreRadiationRules(true);
          await Promise.resolve();
        });
        assert.equal(current().campaignSaveError, true, 'the failed autosave exposes a warning');

        const replacementName = 'Imported campaign after save warning';
        await act(async () => {
          assert.deepEqual(
            await current().importCampaign(JSON.stringify({ ...fixture, campaignName: replacementName })),
            { ok: true },
            'the replacement campaign saves successfully',
          );
        });

        assert.equal(current().campaignName, replacementName, 'the imported campaign becomes active');
        assert.equal(current().campaignSaveError, false, 'the durable import clears the stale warning');
        assert.equal(current().campaignSaveSucceeded, true, 'the import confirms the replacement save');
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).campaignName,
          replacementName,
          'the replacement campaign is durably stored',
        );
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('full campaign transfer keeps zero Karma neutral through import and reload', async () => {
      storage.clear();
      campaign = undefined;
      const neutralCharacter: Character = {
        ...legacyNpc,
        id: 'zero-karma-level-two',
        name: 'Neutral Level Two',
        type: 'pc',
        level: 2,
        karma: 0,
        karmaLog: [],
      };
      const exported = createCampaignBundle({
        ...fixture,
        characters: [neutralCharacter],
        currentRound: 1,
        combatActive: false,
        activeEntryId: null,
      }, []);
      const parsed = parseCampaignFile(JSON.stringify(exported));

      assert.ok(parsed.ok && parsed.source === 'portable',
        `campaign export parses as a portable file: ${JSON.stringify(parsed)}`);
      if (!parsed.ok || parsed.source !== 'portable') {
        throw new Error('Expected a portable campaign bundle');
      }
      assert.equal(parsed.bundle.state.characters[0].level, 2,
        'the exported campaign contains the level-two character');
      assert.equal(parsed.bundle.state.characters[0].karma, 0,
        'the exported campaign contains a zero Karma total');
      assert.deepEqual(parsed.bundle.state.characters[0].karmaLog, [],
        'the exported campaign contains an empty Karma history');

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(
            await empty.importCampaign(JSON.stringify(parsed.bundle.state)),
            { ok: true },
            'the full campaign bundle imports into the app',
          );
        });

        const assertNeutral = (importedCharacter: Character, label: string) => {
          assert.equal(importedCharacter.level, 2, `${label}: character level remains two`);
          assert.equal(importedCharacter.karma, 0, `${label}: Karma total remains zero`);
          assert.deepEqual(importedCharacter.karmaLog, [], `${label}: Karma history remains empty`);
          assert.equal(karmaGroupFor(importedCharacter.karma), 'Neutral',
            `${label}: Karma standing remains neutral`);
          assert.equal(karmaTitleFor(importedCharacter.level, importedCharacter.karma), 'Wasteland Renegade',
            `${label}: level title remains the neutral level-two title`);
        };
        assertNeutral(currentCampaign().characters[0], 'after campaign import');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloaded = await mount();
        assertNeutral(reloaded.characters[0], 'after campaign storage reload');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('custom campaign statuses survive portable export, import, and storage reload', async () => {
      storage.clear();
      campaign = undefined;
      const statuses: CampaignStatusDefinition[] = [
        {
          id: 'custom-status-ash-marked',
          name: 'Marked by the Ash',
          description: 'The Ash Guild is tracking this character.',
        },
        {
          id: 'custom-status-old-debt',
          name: 'Old Debt',
          description: 'A retired status retained by existing characters.',
          retired: true,
        },
      ];
      const characterWithStatus = {
        ...legacyNpc,
        conditions: [...(legacyNpc.conditions ?? []), statuses[0].id, statuses[1].id],
      };
      const perkWithStatusCondition = {
        ...customPerk,
        conditions: {
          ...customPerk.conditions,
          defenderStatuses: [statuses[0].id, statuses[1].id],
        },
      };

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(
            await empty.importCampaign(JSON.stringify({
              ...fixture,
              characters: [characterWithStatus, printedNpc, persistentVehicle],
              customPerks: [perkWithStatusCondition, legacyCustomPerk],
              campaignStatuses: statuses,
            })),
            { ok: true },
            'campaign containing custom statuses imports',
          );
        });

        const exported = JSON.parse(currentCampaign().exportCampaign());
        assert.deepEqual(exported.campaignStatuses, statuses,
          'campaign export preserves each status ID, name, description, and retired flag');
        const portableBundle = createCampaignBundle({
          ...fixture,
          characters: [characterWithStatus],
          customPerks: [perkWithStatusCondition, legacyCustomPerk],
          campaignStatuses: exported.campaignStatuses,
          currentRound: 1,
          combatActive: false,
          activeEntryId: null,
        }, []);
        const parsed = parseCampaignFile(JSON.stringify(portableBundle));
        assert.ok(parsed.ok && parsed.source === 'portable',
          `campaign export remains a valid portable file: ${JSON.stringify(parsed)}`);
        if (!parsed.ok || parsed.source !== 'portable') {
          throw new Error('Expected a valid portable campaign transfer');
        }
        assert.deepEqual(parsed.bundle.state.campaignStatuses, statuses,
          'portable file parsing preserves all status definitions');

        await act(async () => {
          assert.deepEqual(
            await currentCampaign().importCampaign(JSON.stringify(parsed.bundle.state)),
            { ok: true },
            'portable campaign imports into the app',
          );
        });
        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;

        const reloaded = await mount();
        assert.deepEqual(reloaded.campaignStatuses, statuses,
          'storage reload retains every imported campaign status');
        const restoredCharacter = reloaded.characters.find(item => item.id === characterWithStatus.id)!;
        const characterStatusOptions = getAllConditionDefinitions(reloaded.campaignStatuses);
        for (const status of statuses) {
          const definition = characterStatusOptions.find(item => item.id === status.id);
          assert.equal(definition?.name, status.name,
            `status ${status.id} remains available by name in character status controls`);
        }
        const activeCustomStatuses = computeConditionModifiers(
          restoredCharacter,
          reloaded.campaignStatuses,
        ).active.filter(condition => condition.id.startsWith('custom-status-'));
        assert.deepEqual(
          activeCustomStatuses.map(({ id, name, description }) => ({ id, name, description })),
          statuses.map(({ id, name, description }) => ({ id, name, description })),
          'character status selections resolve against the reloaded definitions',
        );
        assert.deepEqual(
          reloaded.customPerks.find(perk => perk.id === perkWithStatusCondition.id)?.conditions?.defenderStatuses,
          statuses.map(status => status.id),
          'perk status conditions retain their IDs after reload',
        );
        assert.deepEqual(
          getSelectablePerkStatuses(
            reloaded.customPerks.find(perk => perk.id === perkWithStatusCondition.id)?.conditions?.defenderStatuses,
            reloaded.campaignStatuses,
          ).filter(option => statuses.some(status => status.id === option.id)),
          statuses.map(status => ({ id: status.id, label: status.name })),
          'perk-condition selectors retain the restored names, including a retired referenced status',
        );
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('older campaign files without custom statuses still import', async () => {
      storage.clear();
      campaign = undefined;
      const { campaignStatuses: _omitted, ...legacyCampaign } = {
        ...fixture,
        campaignStatuses: [] as CampaignStatusDefinition[],
      };

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(
            await empty.importCampaign(JSON.stringify(legacyCampaign)),
            { ok: true },
            'older campaign file without a campaignStatuses field imports',
          );
        });
        assert.deepEqual(currentCampaign().campaignStatuses, [],
          'older imports start with an empty custom status catalog');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('individual character import uses destination status names and keeps unknown IDs explicit after reload', async () => {
      storage.clear();
      campaign = undefined;
      const destinationStatus: CampaignStatusDefinition = {
        id: 'custom-status-destination-name',
        name: 'Destination Campaign Name',
        description: 'Defined by the campaign receiving this character.',
      };
      const importedCharacter: Character = {
        ...legacyNpc,
        id: 'individual-status-transfer',
        name: 'Individual Status Transfer',
        conditions: [destinationStatus.id, 'custom-status-not-in-destination'],
      };
      const bundle = createCharacterBundle(importedCharacter, [], []);
      assert.equal('campaignStatuses' in bundle, false,
        'individual character exports do not carry or replace a campaign status catalog');
      const parsed = parseIndividualFile(JSON.stringify(bundle));
      assert.ok(parsed.ok && parsed.kind === 'character',
        'the individual character file with custom status IDs parses');
      if (!parsed.ok || parsed.kind !== 'character') {
        throw new Error('Expected a valid individual character file');
      }

      try {
        const empty = await mount();
        await act(async () => {
          empty.saveCampaignStatuses([destinationStatus]);
          await new Promise(resolve => setTimeout(resolve, 0));
        });
        await act(async () => {
          currentCampaign().importIndividualCharacterBundle(parsed.bundle, 'keep', true);
          await new Promise(resolve => setTimeout(resolve, 0));
        });
        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;

        const reloaded = await mount();
        assert.deepEqual(reloaded.campaignStatuses, [destinationStatus],
          'the destination catalog remains unchanged across character import and reload');
        const restoredCharacter = reloaded.characters.find(
          item => item.id === importedCharacter.id,
        );
        assert.ok(restoredCharacter, 'the individual character is saved and restored');
        assert.deepEqual(restoredCharacter.conditions, importedCharacter.conditions,
          'known and unknown custom status IDs remain attached to the character');
        assert.equal(
          getConditionDefinition(destinationStatus.id, reloaded.campaignStatuses)?.name,
          destinationStatus.name,
          'the matching ID resolves to the destination campaign name after reload',
        );
        assert.equal(
          getConditionDefinition('custom-status-not-in-destination', reloaded.campaignStatuses),
          undefined,
          'an ID without a destination definition is not assigned a misleading name',
        );
        assert.deepEqual(
          computeConditionModifiers(restoredCharacter, reloaded.campaignStatuses).active
            .filter(condition => condition.id.startsWith('custom-status-'))
            .map(condition => condition.id),
          [destinationStatus.id],
          'only a status defined by the destination catalog resolves as an active named condition',
        );
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('individual character import discards old Ghoul progress on non-Ghouls', async () => {
      storage.clear();
      campaign = undefined;
      const importedCharacter: Character = {
        ...legacyNpc,
        id: 'individual-non-ghoul-with-ghoul-progress',
        name: 'Imported Human',
        race: 'human',
        currentHp: 6,
        accumulatedRadiation: 321,
        ghoulRadiationHealingRemainder: 7,
      };
      const parsed = parseIndividualFile(JSON.stringify(createCharacterBundle(importedCharacter, [], [])));
      assert.ok(parsed.ok && parsed.kind === 'character',
        'the individual character file with stale progress parses');
      if (!parsed.ok || parsed.kind !== 'character') {
        throw new Error('Expected a valid individual character file');
      }

      try {
        const empty = await mount();
        await act(async () => {
          empty.importIndividualCharacterBundle(parsed.bundle, 'keep', true);
          await new Promise(resolve => setTimeout(resolve, 0));
        });
        const imported = currentCampaign().characters.find(item => item.id === importedCharacter.id);
        assert.ok(imported, 'the individual character appears in the active campaign');
        assert.equal(imported.ghoulRadiationHealingRemainder, undefined,
          'individual import removes Ghoul-only progress from a non-Ghoul');
        assert.equal(imported.currentHp, 6, 'individual import leaves HP unchanged');
        assert.equal(imported.accumulatedRadiation, 321,
          'individual import leaves accumulated radiation unchanged');
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters.find(
            (character: Character) => character.id === importedCharacter.id,
          )?.ghoulRadiationHealingRemainder,
          undefined,
          'the saved campaign does not retain the stale remainder',
        );

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloaded = await mount();
        const restored = reloaded.characters.find(item => item.id === importedCharacter.id);
        assert.ok(restored, 'the imported character survives reopening the app');
        assert.equal(restored.ghoulRadiationHealingRemainder, undefined,
          'reloading the imported character does not restore stale progress');
        assert.equal(restored.currentHp, 6, 'reloading leaves HP unchanged');
        assert.equal(restored.accumulatedRadiation, 321,
          'reloading leaves accumulated radiation unchanged');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('individual character transfer keeps each custom weapon paired with its selected round', async () => {
      storage.clear();
      campaign = undefined;
      const otherCustomAmmo: AmmoType = {
        ...customEmpAmmo,
        id: 'individual-transfer-other-ammo',
        name: 'Individual Transfer Other Round',
      };
      const bow: Weapon = {
        ...BUILT_IN_WEAPONS.find(weapon => weapon.id === 'wooden_bow')!,
        id: 'individual-transfer-bow',
        name: 'Individual Transfer Bow',
        compatibleAmmo: [customEmpAmmo.id, otherCustomAmmo.id, 'arrow'],
        isCustom: true,
      };
      const crossbow: Weapon = {
        ...BUILT_IN_WEAPONS.find(weapon => weapon.id === 'wooden_crossbow')!,
        id: 'individual-transfer-crossbow',
        name: 'Individual Transfer Crossbow',
        compatibleAmmo: [customEmpAmmo.id, otherCustomAmmo.id, 'arrow'],
        isCustom: true,
      };
      const importedCharacter: Character = {
        ...legacyNpc,
        id: 'individual-transfer-two-custom-ammo-weapons',
        name: 'Individual Transfer Two Custom Ammo Weapons',
        type: 'pc',
        equippedWeaponId: bow.id,
        inventoryWeaponIds: [bow.id, crossbow.id],
        inventoryItems: legacyNpc.inventoryItems ?? [],
        weaponAmmoStates: [
          { weaponId: bow.id, currentAmmo: 1, conditionBoxes: 0, ammoTypeId: customEmpAmmo.id },
          { weaponId: crossbow.id, currentAmmo: 1, conditionBoxes: 0, ammoTypeId: otherCustomAmmo.id },
        ],
      };
      const exported = createCharacterBundle(
        importedCharacter,
        [bow, crossbow],
        [],
        null,
        [],
        [customEmpAmmo, otherCustomAmmo],
      );
      assert.deepEqual(exported.customAmmo, [customEmpAmmo, otherCustomAmmo],
        'both selected custom rounds are included in the character-only export');
      const parsed = parseIndividualFile(JSON.stringify(exported));
      assert.ok(parsed.ok && parsed.kind === 'character',
        'the two-weapon character export parses as an individual character bundle');
      if (!parsed.ok || parsed.kind !== 'character') {
        throw new Error('Expected a valid individual character transfer');
      }

      const expectedSelections = {
        [bow.id]: customEmpAmmo.id,
        [crossbow.id]: otherCustomAmmo.id,
      };
      const assertWeaponRoundPairings = (characters: readonly Character[], stage: string) => {
        const character = characters.find(item => item.id === importedCharacter.id);
        assert.ok(character, `${stage}: the transferred character remains present`);
        assert.deepEqual(
          Object.fromEntries(
            character.weaponAmmoStates
              .filter(state => state.weaponId in expectedSelections)
              .map(state => [state.weaponId, state.ammoTypeId]),
          ),
          expectedSelections,
          `${stage}: each weapon retains its own selected custom round`,
        );
      };

      try {
        const empty = await mount();
        await act(async () => {
          currentCampaign().importIndividualCharacterBundle(parsed.bundle, 'keep', true);
          await new Promise(resolve => setTimeout(resolve, 0));
        });
        assertWeaponRoundPairings(currentCampaign().characters, 'individual character import');
        assert.deepEqual(
          currentCampaign().customAmmo
            .filter(ammo => ammo.id === customEmpAmmo.id || ammo.id === otherCustomAmmo.id),
          [customEmpAmmo, otherCustomAmmo],
          'the transfer adds both custom round definitions to the destination campaign',
        );

        const saved = JSON.parse(storage.get(STORAGE_KEY)!) as CampaignStateSnapshot;
        assertWeaponRoundPairings(saved.characters, 'saved campaign');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const restored = await mount();
        assertWeaponRoundPairings(restored.characters, 'provider reload');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('individual character import keeps multiple healed injuries after save and reload', async () => {
      storage.clear();
      campaign = undefined;
      const injuries: Injury[] = [
        {
          id: 'reload-healed-head-injury',
          location: 'head',
          severity: 'crippled',
          description: 'A raider’s pipe struck the Courier’s head; the wound has healed.',
          toHitPenalty: -2,
          skillPenalty: { smallGuns: -1 },
          movementPenalty: 0,
          isActive: false,
          source: 'Raider with Lead Pipe',
        },
        {
          id: 'reload-healed-leg-injury',
          location: 'leftLeg',
          severity: 'broken',
          description: 'A deathclaw tore the Courier’s left leg; it has since healed.',
          toHitPenalty: -3,
          skillPenalty: { meleeWeapons: -2 },
          movementPenalty: -1,
          isActive: false,
          source: 'Deathclaw claws',
        },
        {
          id: 'reload-healed-torso-injury',
          location: 'torso',
          severity: 'minor',
          description: 'A Fiend’s shotgun blast bruised the Courier’s torso; the injury is resolved.',
          toHitPenalty: -1,
          skillPenalty: { smallGuns: -1, energyWeapons: -1 },
          movementPenalty: 0,
          isActive: false,
          source: 'Fiend with Double-Barrel Shotgun',
        },
      ];
      const importedCharacter: Character = {
        ...legacyNpc,
        id: 'individual-healed-injuries-transfer',
        name: 'Healed Injuries Transfer',
        injuries,
      };
      const parsed = parseIndividualFile(JSON.stringify(createCharacterBundle(importedCharacter, [], [])));
      assert.ok(parsed.ok && parsed.kind === 'character',
        'the individual character file with multiple healed injuries parses');
      if (!parsed.ok || parsed.kind !== 'character') {
        throw new Error('Expected a valid individual character file');
      }

      try {
        const empty = await mount();
        const writesBeforeImport = writes.length;
        await act(async () => {
          currentCampaign().importIndividualCharacterBundle(parsed.bundle, 'keep', true);
          await new Promise(resolve => setTimeout(resolve, 0));
        });

        const imported = currentCampaign().characters.find(item => item.id === importedCharacter.id);
        assert.ok(imported, 'the imported character appears in the active campaign');
        assert.deepEqual(imported.injuries, injuries,
          'the active character retains all healed records and their order');
        assert.deepEqual(imported.injuries.map(injury => injury.isActive), [false, false, false],
          'all imported healed injuries remain inactive');
        const importWrites = writes.slice(writesBeforeImport);
        assert.deepEqual(importWrites.filter(key => key === STORAGE_KEY), [STORAGE_KEY],
          'the individual character import is saved to app storage');
        assert.ok(importWrites.some(key => key.startsWith('@fallout_pnp_auto_backups_v1:')),
          'the edit also creates a local recovery snapshot');
        const savedCharacter = (JSON.parse(storage.get(STORAGE_KEY)!) as CampaignStateSnapshot)
          .characters.find(item => item.id === importedCharacter.id);
        assert.ok(savedCharacter, 'the app storage snapshot contains the imported character');
        assert.deepEqual(savedCharacter.injuries, injuries,
          'the saved snapshot preserves each injury and cause');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const readsBeforeReload = reads.length;
        const reloaded = await mount();
        assert.deepEqual(reads.slice(readsBeforeReload), [STORAGE_KEY],
          'a fresh provider reads the imported character from app storage');
        const restored = reloaded.characters.find(item => item.id === importedCharacter.id);
        assert.ok(restored, 'the imported character survives reopening the app');
        assert.deepEqual(restored.injuries, injuries,
          'reopening preserves injury records, causes, and order');
        assert.deepEqual(restored.injuries.map(injury => injury.isActive), [false, false, false],
          'reopening does not reactivate any healed injury');
        assert.equal(computeInjurySkillPenalty(restored, 'smallGuns'), 0,
          'healed injuries do not reapply their skill penalties after reopening');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('campaign reload keeps NOz locked when nitrous tanks are unavailable', async () => {
      storage.clear();
      campaign = undefined;
      const baseVehicle = BUILT_IN_VEHICLES[0];
      const customVehicle: VehicleProfile = {
        ...baseVehicle,
        id: 'campaign-unavailable-noz-tanks',
        name: 'Unavailable NOz Tanks Vehicle',
        isCustom: true,
        enhancements: ['NOz Booster'],
        nitrousTanksAvailable: false,
      };
      const assertNozRemainsLocked = (
        state: Pick<ReturnType<typeof useApp>, 'customVehicles'>,
        stage: string,
      ) => {
        const savedVehicle = state.customVehicles.find(vehicle => vehicle.id === customVehicle.id);
        assert.ok(savedVehicle, `${stage}: NOz-equipped vehicle remains in the campaign`);
        assert.equal(savedVehicle.nitrousTanksAvailable, false, `${stage}: unavailable tanks stay unavailable`);
        assert.equal(
          vehicleNozBoosterBlockReason(savedVehicle),
          'NOz Booster requires Nitrous tanks to be installed and available.',
          `${stage}: NOz remains blocked for the tank requirement`,
        );
      };

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(
            await empty.importCampaign(JSON.stringify({ ...fixture, customVehicles: [customVehicle] })),
            { ok: true },
            'campaign with an unavailable-tank NOz vehicle imports',
          );
        });
        assertNozRemainsLocked(currentCampaign(), 'active campaign');
        assertNozRemainsLocked(JSON.parse(storage.get(STORAGE_KEY)!), 'saved campaign storage');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloaded = await mount();
        assertNozRemainsLocked(reloaded, 'reloaded campaign');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('importCampaign preserves custom vehicle profiles through storage and remount', async () => {
      storage.clear();
      campaign = undefined;
      const baseVehicle = BUILT_IN_VEHICLES[0];
      const customVehicle: VehicleProfile = {
        ...baseVehicle,
        id: 'campaign-custom-highwayman',
        name: 'Campaign Highwayman',
        isCustom: true,
        topSpeedKph: 211,
        accelerationKphPerRound: 37,
        brakingKphPerRound: 29,
        turningRadiusMeters: 13,
        rangeKm: 180,
        carryingWeightLb: '1,200',
        terrainPilotModifier: 3,
        enhancements: ['Slicks', 'NOz Booster', 'Reinforced Struts', 'Fuel Cell Converter'],
        nitrousTanksAvailable: true,
        systems: baseVehicle.systems.map(system => system.id === 'engine'
          ? { ...system, currentHp: 17 }
          : { ...system }),
        mountedWeapons: ['Campaign turret', 'M2HB ×2'],
        weaponSlots: [
          { id: 'campaign-turret', name: 'Campaign turret', weaponId: 'campaign-turret', quantity: 1 },
          { id: 'coax', name: 'M2HB', weaponId: 'm2hb', quantity: 2 },
        ],
        notes: ['Keep the reinforced canopy sealed during sandstorms.'],
        repairHistory: [{
          id: 'campaign-highwayman-engine-repair',
          systemId: 'engine',
          systemName: 'Engine',
          mechanicCharacterId: 'campaign-mechanic',
          mechanicName: 'Mara',
          repairSkill: 72,
          checkRoll: 41,
          succeeded: true,
          repairDice: [4, 7, 9],
          rolledRepairHp: 20,
          restoredHp: 20,
          createdAt: '2026-11-08T12:00:00.000Z',
        }, {
          id: 'campaign-highwayman-engine-repair-failed',
          systemId: 'engine',
          systemName: 'Engine',
          mechanicCharacterId: 'campaign-mechanic',
          mechanicName: 'Mara',
          repairSkill: 72,
          checkRoll: 88,
          succeeded: false,
          repairDice: [],
          rolledRepairHp: 0,
          restoredHp: 0,
          createdAt: '2026-11-08T12:30:00.000Z',
        }],
      };
      const assertCustomVehicle = (
        state: Pick<ReturnType<typeof useApp>, 'customVehicles'>,
        stage: string,
        expectedProfile: VehicleProfile = customVehicle,
      ) => {
        const imported = state.customVehicles.find(vehicle => vehicle.id === customVehicle.id);
        assert.ok(imported, `${stage}: custom vehicle remains in catalog`);
        assert.equal(imported.isCustom, true, `${stage}: custom vehicle classification`);
        assert.deepEqual(
          imported.enhancements,
          expectedProfile.enhancements,
          `${stage}: multiple selected enhancements remain available`,
        );
        assert.equal(imported.nitrousTanksAvailable, true, `${stage}: Nitrous availability is retained`);
        assert.deepEqual({
          topSpeedKph: imported.topSpeedKph,
          accelerationKphPerRound: imported.accelerationKphPerRound,
          brakingKphPerRound: imported.brakingKphPerRound,
          turningRadiusMeters: imported.turningRadiusMeters,
          rangeKm: imported.rangeKm,
          carryingWeightLb: imported.carryingWeightLb,
          terrainPilotModifier: imported.terrainPilotModifier,
        }, {
          topSpeedKph: expectedProfile.topSpeedKph,
          accelerationKphPerRound: expectedProfile.accelerationKphPerRound,
          brakingKphPerRound: expectedProfile.brakingKphPerRound,
          turningRadiusMeters: expectedProfile.turningRadiusMeters,
          rangeKm: expectedProfile.rangeKm,
          carryingWeightLb: expectedProfile.carryingWeightLb,
          terrainPilotModifier: expectedProfile.terrainPilotModifier,
        }, `${stage}: custom performance settings are preserved`);
        const resolvedPerformance = resolveVehiclePerformance(imported);
        const expectedPerformance = resolveVehiclePerformance(expectedProfile);
        assert.deepEqual({
          topSpeedKph: resolvedPerformance.topSpeedKph,
          accelerationKphPerRound: resolvedPerformance.accelerationKphPerRound,
          brakingKphPerRound: resolvedPerformance.brakingKphPerRound,
          turningRadiusMeters: resolvedPerformance.turningRadiusMeters,
          rangeKm: resolvedPerformance.rangeKm,
          carryingWeightLb: resolvedPerformance.carryingWeightLb,
          terrainPilotModifier: resolvedPerformance.terrainPilotModifier,
        }, {
          topSpeedKph: expectedPerformance.topSpeedKph,
          accelerationKphPerRound: expectedPerformance.accelerationKphPerRound,
          brakingKphPerRound: expectedPerformance.brakingKphPerRound,
          turningRadiusMeters: expectedPerformance.turningRadiusMeters,
          rangeKm: expectedPerformance.rangeKm,
          carryingWeightLb: expectedPerformance.carryingWeightLb,
          terrainPilotModifier: expectedPerformance.terrainPilotModifier,
        }, `${stage}: enhancement-adjusted performance is preserved`);
        assert.equal(imported.systems.find(system => system.id === 'engine')?.currentHp, 17, `${stage}: engine condition`);
        assert.deepEqual(imported.weaponSlots, expectedProfile.weaponSlots, `${stage}: structured mounted weapons`);
        assert.deepEqual(imported.mountedWeapons, expectedProfile.mountedWeapons, `${stage}: mounted weapon names`);
        assert.deepEqual(imported.notes, expectedProfile.notes, `${stage}: vehicle notes`);
        assert.deepEqual(imported.repairHistory, customVehicle.repairHistory, `${stage}: vehicle repair history`);
        const failedRepair = imported.repairHistory?.find(record =>
          record.id === 'campaign-highwayman-engine-repair-failed');
        assert.ok(failedRepair, `${stage}: failed repair attempt remains visible`);
        assert.equal(failedRepair.succeeded, false, `${stage}: failed result is unchanged`);
        assert.deepEqual(failedRepair.repairDice, [], `${stage}: failed attempt keeps its empty dice`);
      };

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(
            await empty.importCampaign(JSON.stringify({ ...fixture, customVehicles: [customVehicle] })),
            { ok: true },
            'campaign containing a custom vehicle imports',
          );
        });
        assertCustomVehicle(currentCampaign(), 'live imported state');
        assertCustomVehicle(JSON.parse(storage.get(STORAGE_KEY)!), 'saved campaign storage');

        const editedVehicle: VehicleProfile = {
          ...customVehicle,
          name: 'Updated Campaign Highwayman',
          description: 'Updated profile details retained after editing.',
          portrait: 'file:///campaign-highwayman-updated.png',
          topSpeedKph: 247,
          accelerationKphPerRound: 42,
          brakingKphPerRound: 24,
          turningRadiusMeters: 9,
          rangeKm: 260,
          carryingWeightLb: '1,450',
          terrainPilotModifier: -2,
          enhancements: ['Slicks', 'NOz Booster', 'Antigrav Plates'],
          mountedWeapons: ['Updated campaign turret'],
          weaponSlots: [{ id: 'updated-campaign-turret', name: 'Updated campaign turret', quantity: 1 }],
          repairHistory: [],
        };
        await act(async () => currentCampaign().updateCustomVehicle(editedVehicle));
        assertCustomVehicle(currentCampaign(), 'live edited state', editedVehicle);
        assertCustomVehicle(JSON.parse(storage.get(STORAGE_KEY)!), 'saved edited campaign', editedVehicle);
        const editedLiveVehicle = currentCampaign().customVehicles.find(vehicle => vehicle.id === customVehicle.id)!;
        assert.equal(editedLiveVehicle.name, editedVehicle.name, 'edited vehicle name is applied');
        assert.equal(editedLiveVehicle.description, editedVehicle.description, 'edited profile details are applied');
        assert.equal(editedLiveVehicle.portrait, editedVehicle.portrait, 'edited portrait is applied');
        assert.deepEqual(editedLiveVehicle.repairHistory, customVehicle.repairHistory,
          'an edit payload with an empty repair history cannot erase existing entries');
        const savedEditedVehicle = JSON.parse(storage.get(STORAGE_KEY)!)
          .customVehicles.find((vehicle: VehicleProfile) => vehicle.id === customVehicle.id);
        assert.equal(savedEditedVehicle.name, editedVehicle.name, 'updated name is saved');
        assert.deepEqual(savedEditedVehicle.repairHistory, customVehicle.repairHistory,
          'repair history is saved alongside updated profile details');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;

        const reloadedCampaign = await mount();
        assertCustomVehicle(reloadedCampaign, 'remounted provider', editedVehicle);
        const reloadedEditedVehicle = reloadedCampaign.customVehicles.find(vehicle => vehicle.id === customVehicle.id)!;
        assert.equal(reloadedEditedVehicle.name, editedVehicle.name, 'updated name survives campaign reload');
        assert.equal(reloadedEditedVehicle.description, editedVehicle.description,
          'updated profile details survive campaign reload');
        assert.equal(reloadedEditedVehicle.portrait, editedVehicle.portrait,
          'updated portrait survives campaign reload');
        assert.deepEqual(reloadedEditedVehicle.repairHistory, customVehicle.repairHistory,
          'repair entries survive campaign reload after editing');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('automatic inventory use keeps reusable bags and commits item, AP, and chem effects together', async () => {
      storage.clear();
      campaign = undefined;
      try {
        await mount();
        await act(async () => {
          assert.equal((await currentCampaign().importCampaign(JSON.stringify({
            ...fixture,
            automaticInventoryTrackingEnabled: true,
            characters: [{
              ...legacyNpc,
              id: 'inventory-use-test',
              type: 'pc',
              currentAP: 10,
              currentHp: 1,
              inventoryItems: [
                { category: 'tool', itemId: 'doctors_bag', quantity: 1 },
                { category: 'tool', itemId: 'medical_kit', quantity: 1 },
                { category: 'consumable', itemId: 'jet', quantity: 1 },
              ],
            }],
            initiativeEntries: [],
          }))).ok, true);
        });
        const character = () => currentCampaign().characters.find(c => c.id === 'inventory-use-test')!;
        const quantity = (itemId: string) => character().inventoryItems?.find(item => item.itemId === itemId)?.quantity ?? 0;
        assert.equal(quantity('doctors_bag'), 1, 'import retains the carried bag');
        let used = false;
        await act(async () => { used = currentCampaign().useInventoryItem(character().id, 'tool', 'doctors_bag', 1); });
        assert.equal(used, true, 'successful use is reported to the combat UI');
        await act(async () => { currentCampaign().useInventoryItem(character().id, 'tool', 'doctors_bag', 1); });
        assert.equal(quantity('doctors_bag'), 1);
        assert.equal(character().currentAP, 8);
        await act(async () => { used = currentCampaign().useInventoryItem(character().id, 'tool', 'medical_kit', 1); });
        assert.equal(used, true);
        assert.equal(quantity('medical_kit'), 0);
        assert.equal(character().currentAP, 7);
        await act(async () => { used = currentCampaign().useInventoryItem(character().id, 'tool', 'medical_kit', 1); });
        assert.equal(used, false);
        assert.equal(character().currentAP, 7, 'missing items cannot charge AP');
        await act(async () => {
          currentCampaign().useInventoryItem(character().id, 'consumable', 'jet', 1, {
            id: 'inventory-chem-effect', kind: 'chem', chemId: 'jet', name: 'Test chem',
            hpMod: 2, isActive: true,
          }, undefined, { chemId: 'jet', chemName: 'Jet' });
        });
        assert.equal(quantity('jet'), 0);
        assert.equal(character().currentHp, 3);
        assert.equal(character().currentAP, 6);
        assert.equal(character().effects?.filter(effect => effect.id === 'inventory-chem-effect').length, 1);
        assert.equal(character().addictions?.[0]?.stage, 'dependent');
        assert.equal(character().addictions?.[0]?.withdrawalStartedAtCampaignMinute, 0,
          'using the last tracked dose starts the withdrawal clock');
        assert.equal(character().addictions?.[0]?.recoverySuccesses, 0);
        assert.ok((currentCampaign().combatLogEntries ?? []).some(entry => /used the last Jet dose/.test(entry.text)));
        await act(async () => {
          assert.equal(currentCampaign().useInventoryItem(character().id, 'tool', 'doctors_bag', 1), true);
          assert.equal(currentCampaign().useInventoryItem(character().id, 'tool', 'doctors_bag', 1), true);
        });
        assert.equal(character().currentAP, 4, 'batched uses see the latest queued AP');
        assert.equal(quantity('doctors_bag'), 1);
        await act(async () => { currentCampaign().setAutomaticInventoryTrackingEnabled(false); });
        await act(async () => { currentCampaign().useInventoryItem(character().id, 'consumable', 'jet', 1); });
        assert.equal(character().currentAP, 3);
        assert.equal(quantity('jet'), 0, 'tracking off leaves inventory unchanged');
        await act(async () => {
          assert.equal(currentCampaign().useInventoryItem(character().id, 'tool', 'doctors_bag', 4), false);
        });
        assert.equal(character().currentAP, 3, 'insufficient AP rejects use without changing inventory');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('legacy ammo weights migrate to one campaign profile and survive reload', async () => {
      storage.clear();
      campaign = undefined;
      try {
        await mount();
        const ammoId = '5mm';
        const importedCharacters: Character[] = [
          {
            ...legacyNpc,
            id: 'legacy-ammo-first',
            inventoryItems: [{
              category: 'ammo',
              itemId: ammoId,
              quantity: 40,
              ammoWeightMode: 'box',
              weightPerBox: 10,
              unitsPerBox: 20,
            }],
          },
          {
            ...printedNpc,
            id: 'legacy-ammo-second',
            inventoryItems: [{
              category: 'ammo',
              itemId: ammoId,
              quantity: 25,
              ammoWeightMode: 'round',
              weightPerUnit: 0.75,
            }],
          },
        ];
        await act(async () => {
          assert.equal((await currentCampaign().importCampaign(JSON.stringify({
            ...fixture,
            characters: importedCharacters,
            initiativeEntries: [],
          }))).ok, true);
        });
        const expectedProfile = { mode: 'box', weightPerBox: 10, roundsPerBox: 20 };
        assert.deepEqual(currentCampaign().ammoWeightProfiles[ammoId], expectedProfile);
        assert.ok(currentCampaign().characters.every(character =>
          !('ammoWeightMode' in character.inventoryItems![0])
            && !('weightPerBox' in character.inventoryItems![0])
            && !('weightPerUnit' in character.inventoryItems![0])));
        const editedProfile = { mode: 'round' as const, weightPerRound: 0.5 };
        await act(async () => currentCampaign().setAmmoWeightProfile(ammoId, editedProfile));
        assert.deepEqual(currentCampaign().ammoWeightProfiles[ammoId], editedProfile,
          'editing the profile replaces the migrated shared value');
        assert.deepEqual(JSON.parse(currentCampaign().exportCampaign()).ammoWeightProfiles[ammoId], editedProfile,
          'campaign export includes the edited shared value');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        assert.deepEqual((await mount()).ammoWeightProfiles[ammoId], editedProfile,
          'the edited shared value survives campaign reload');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('deleting a legacy custom round removes only its migrated weight profile', async () => {
      storage.clear();
      campaign = undefined;
      const otherCustomAmmo: AmmoType = {
        ...customEmpAmmo,
        id: 'legacy-other-custom-ammo-weight',
        name: 'Legacy Other Custom Ammo Weight',
      };
      const legacyCharacter: Character = {
        ...legacyNpc,
        id: 'legacy-custom-ammo-weight-character',
        inventoryItems: [{
          category: 'ammo',
          itemId: customEmpAmmo.id,
          quantity: 24,
          ammoWeightMode: 'box',
          weightPerBox: 6,
          unitsPerBox: 12,
        }],
      };
      const otherCustomProfile = { mode: 'round' as const, weightPerRound: 0.5 };
      const builtInProfile = { mode: 'round' as const, weightPerRound: 0.25 };
      storage.set(STORAGE_KEY, JSON.stringify({
        ...fixture,
        characters: [legacyCharacter],
        customAmmo: [customEmpAmmo, otherCustomAmmo],
        ammoWeightProfiles: {
          [otherCustomAmmo.id]: otherCustomProfile,
          '5mm': builtInProfile,
        },
      }));

      try {
        await mount();
        assert.deepEqual(currentCampaign().ammoWeightProfiles[customEmpAmmo.id], {
          mode: 'box',
          weightPerBox: 6,
          roundsPerBox: 12,
        }, 'loading the saved campaign migrates the legacy stack weight');
        assert.ok(currentCampaign().characters[0].inventoryItems?.every(item =>
          item.category !== 'ammo'
            || item.itemId !== customEmpAmmo.id
            || (!('ammoWeightMode' in item) && !('weightPerBox' in item) && !('unitsPerBox' in item)),
        ), 'the migrated weight fields are removed from the inventory stack');

        await act(async () => currentCampaign().deleteCustomAmmo(customEmpAmmo.id));
        assert.equal(currentCampaign().ammoWeightProfiles[customEmpAmmo.id], undefined,
          'deleting the custom round removes its migrated profile');
        assert.deepEqual(currentCampaign().ammoWeightProfiles[otherCustomAmmo.id], otherCustomProfile,
          'the other custom ammo profile remains unchanged');
        assert.deepEqual(currentCampaign().ammoWeightProfiles['5mm'], builtInProfile,
          'the built-in ammo profile remains unchanged');
        assert.deepEqual(currentCampaign().customAmmo, [otherCustomAmmo],
          'deleting the round leaves the other custom ammo definition intact');
        const exported = JSON.parse(currentCampaign().exportCampaign()) as CampaignStateSnapshot;
        assert.equal(exported.ammoWeightProfiles?.[customEmpAmmo.id], undefined,
          'the deleted migrated profile is absent from campaign export');
        assert.deepEqual(exported.ammoWeightProfiles?.[otherCustomAmmo.id], otherCustomProfile);
        assert.deepEqual(exported.ammoWeightProfiles?.['5mm'], builtInProfile);
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('portable campaign transfer preserves custom ammo profiles and carry totals', async () => {
      storage.clear();
      campaign = undefined;
      const secondCustomAmmo: AmmoType = {
        ...customEmpAmmo,
        id: 'portable-round-weighted-custom-ammo',
        name: 'Portable Round-Weighted Ammo',
      };
      const customCharacter: Character = {
        ...legacyNpc,
        id: 'portable-custom-ammo-weight-character',
        inventoryItems: [
          { category: 'ammo', itemId: customEmpAmmo.id, quantity: 24 },
          { category: 'ammo', itemId: secondCustomAmmo.id, quantity: 20 },
        ],
      };
      const expectedProfiles = {
        [customEmpAmmo.id]: { mode: 'box' as const, weightPerBox: 6, roundsPerBox: 12 },
        [secondCustomAmmo.id]: { mode: 'round' as const, weightPerRound: 0.25 },
      };
      const carryWeight = (character: Character) => calculateInventoryWeight(character, {
        weapons: [],
        armor: [],
        ammo: currentCampaign().customAmmo,
        ammoWeightProfiles: currentCampaign().ammoWeightProfiles,
        ammoWeightEnabled: true,
        tools: [],
      });

      try {
        await mount();
        await act(async () => {
          assert.equal((await currentCampaign().importCampaign(JSON.stringify({
            ...fixture,
            characters: [customCharacter],
            customAmmo: [customEmpAmmo, secondCustomAmmo],
            ammoWeightProfiles: expectedProfiles,
            initiativeEntries: [],
          }))).ok, true, 'the source campaign imports both custom rounds and profiles');
        });
        const sourceCharacter = currentCampaign().characters[0];
        const sourceWeight = carryWeight(sourceCharacter);
        assert.equal(sourceWeight.totalWeight, 17,
          'the source total combines 24 rounds by box weight and 20 by per-round weight');

        const portableBundle = createCampaignBundle(
          JSON.parse(currentCampaign().exportCampaign()) as CampaignStateSnapshot,
          [],
        );
        const parsedPortable = parseCampaignFile(JSON.stringify(portableBundle));
        assert.ok(parsedPortable.ok && parsedPortable.source === 'portable',
          'the campaign export parses as a portable transfer');
        if (!parsedPortable.ok || parsedPortable.source !== 'portable') return;

        assert.deepEqual(parsedPortable.bundle.state.ammoWeightProfiles, expectedProfiles,
          'portable export and parse retain both custom ammo weight modes');
        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        storage.clear();

        const destination = await mount();
        await act(async () => {
          assert.deepEqual(
            await destination.importCampaign(JSON.stringify(parsedPortable.bundle.state)),
            { ok: true },
            'the portable campaign imports into the destination',
          );
        });
        assert.deepEqual(currentCampaign().ammoWeightProfiles, expectedProfiles,
          'both custom ammo profiles are restored in the destination campaign');
        const importedCharacter = currentCampaign().characters[0];
        assert.deepEqual(carryWeight(importedCharacter), sourceWeight,
          'the destination carry total matches the source campaign');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('campaign import and reload preserve custom EMP ammunition and mine settings', async () => {
      storage.clear();
      campaign = undefined;
      try {
        const empty = await mount();
        let imported = false;
        await act(async () => {
          imported = (await empty.importCampaign(JSON.stringify({
            ...fixture,
            customAmmo: [customEmpAmmo],
            customWeapons: [campaignEmpMine],
          }))).ok;
        });
        assert.equal(imported, true, 'campaign with custom EMP data imports');
        assert.equal(currentCampaign().customAmmo[0]?.emp, true);
        assert.equal(currentCampaign().customAmmo[0]?.hasBlastRadius, true);
        assert.equal(currentCampaign().customWeapons[0]?.emp, true);
        const exported = JSON.parse(currentCampaign().exportCampaign());
        assert.deepEqual(exported.customAmmo, [customEmpAmmo]);
        const expectedZones = buildAreaDamageZones(
          createCustomAmmoAreaDamageProfiles([customEmpAmmo])[0],
          {},
          { blast: 8, concussion: 0 },
        );
        assert.deepEqual(
          buildAreaDamageZones(
            createCustomAmmoAreaDamageProfiles(exported.customAmmo)[0],
            {},
            { blast: 8, concussion: 0 },
          ),
          expectedZones,
        );

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;

        const restored = await mount();
        assert.equal(restored.customAmmo[0]?.emp, true, 'custom ammunition EMP flag survives reload');
        assert.equal(restored.customAmmo[0]?.hasBlastRadius, true, 'custom ammunition Blast Radius toggle survives reload');
        assert.deepEqual(restored.customAmmo[0]?.areaEffects, customEmpAmmo.areaEffects);
        assert.deepEqual(
          buildAreaDamageZones(
            createCustomAmmoAreaDamageProfiles(restored.customAmmo)[0],
            {},
            { blast: 8, concussion: 0 },
          ),
          expectedZones,
          'all authored EMP ammunition zones survive campaign save and provider reload',
        );
        assert.equal(restored.customWeapons[0]?.emp, true, 'custom mine EMP flag survives reload');
        assert.deepEqual(restored.customWeapons[0]?.customAreaEffects?.[0].id, 'blast');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('older campaigns without custom ammunition import with an empty catalog', async () => {
      storage.clear();
      campaign = undefined;
      try {
        const empty = await mount();
        const { customAmmo: _omitted, ...olderCampaign } = fixture;
        let imported = false;
        await act(async () => {
          imported = (await empty.importCampaign(JSON.stringify(olderCampaign))).ok;
        });
        assert.equal(imported, true);
        assert.deepEqual(currentCampaign().customAmmo, []);
        assert.deepEqual(JSON.parse(currentCampaign().exportCampaign()).customAmmo, []);
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('editing custom ammunition removes obsolete blast ranges and preserves remaining campaign ranges', async () => {
      storage.clear();
      campaign = undefined;
      const otherCustomAmmo: AmmoType = {
        ...customEmpAmmo,
        id: 'campaign-other-ammo',
        name: 'Campaign Other Round',
      };
      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(
            await empty.importCampaign(JSON.stringify({
              ...fixture,
              customAmmo: [customEmpAmmo, otherCustomAmmo],
              areaProfileRangeOverrides: {
                ...fixture.areaProfileRangeOverrides,
                [`custom-ammo:${customEmpAmmo.id}`]: { blast: 25, concussion: 8, removed: 44 },
                [`custom-ammo:${otherCustomAmmo.id}`]: { blast: 17 },
              },
            })),
            { ok: true },
          );
        });

        const editedAmmo = {
          ...customEmpAmmo,
          areaEffects: customEmpAmmo.areaEffects!.filter(effect => effect.id !== 'concussion'),
        };
        await act(async () => currentCampaign().updateCustomAmmo(editedAmmo));
        const expectedOverrides = {
          'ammo:rocket_explosive': { main: 38 },
          'ammo:51mm_explosive_mortar': { main: 999 },
          [`custom-ammo:${customEmpAmmo.id}`]: { blast: 25 },
          [`custom-ammo:${otherCustomAmmo.id}`]: { blast: 17 },
        };
        assert.deepEqual(currentCampaign().areaProfileRangeOverrides, expectedOverrides,
          'only obsolete ranges from the edited round are removed');

        const exported = JSON.parse(currentCampaign().exportCampaign()) as CampaignStateSnapshot;
        assert.deepEqual(exported.areaProfileRangeOverrides, expectedOverrides,
          'campaign export contains the cleaned ranges');
        assert.deepEqual(exported.customAmmo?.find(ammo => ammo.id === customEmpAmmo.id)?.areaEffects,
          editedAmmo.areaEffects, 'the edited zone list is exported');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const restored = await mount();
        assert.deepEqual(restored.areaProfileRangeOverrides, expectedOverrides,
          'cleaned overrides survive campaign storage reload');
        assert.deepEqual(restored.customAmmo.find(ammo => ammo.id === customEmpAmmo.id)?.areaEffects,
          editedAmmo.areaEffects, 'the edited zone list survives campaign storage reload');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('portable campaign import and reload preserve compatible custom ammo selections', async () => {
      storage.clear();
      campaign = undefined;
      const otherCustomAmmo: AmmoType = {
        ...customEmpAmmo,
        id: 'campaign-other-ammo',
        name: 'Campaign Other Round',
      };
      const ammoBow: Weapon = {
        ...BUILT_IN_WEAPONS.find(weapon => weapon.id === 'wooden_bow')!,
        id: 'campaign-custom-ammo-bow',
        name: 'Campaign Custom Ammo Bow',
        compatibleAmmo: [customEmpAmmo.id, otherCustomAmmo.id, 'arrow'],
        isCustom: true,
      };
      const builtInAmmoWeapon = BUILT_IN_WEAPONS.find(weapon => weapon.id === '10mm_pistol')!;
      const otherRoundLoadedCharacterId = 'custom-ammo-other-selected';
      const storedCharacterId = 'custom-ammo-stored-character';
      const characterWithAmmo = (id: string, ammoTypeId?: string): Character => ({
        ...legacyNpc,
        id,
        name: id,
        type: 'pc',
        ...(id === storedCharacterId ? {
          inStorage: true,
          equippedWeaponId: 'hunting_rifle',
          inventoryWeaponIds: ['hunting_rifle', ammoBow.id, builtInAmmoWeapon.id],
        } : {
          equippedWeaponId: ammoBow.id,
          inventoryWeaponIds: [ammoBow.id, builtInAmmoWeapon.id],
        }),
        inventoryItems: [
          ...(legacyNpc.inventoryItems ?? []),
          { category: 'ammo', itemId: customEmpAmmo.id, quantity: 6 },
          { category: 'ammo', itemId: otherCustomAmmo.id, quantity: 4 },
          { category: 'ammo', itemId: 'arrow', quantity: 9 },
          { category: 'ammo', itemId: '10mm_ap', quantity: 7 },
        ],
        weaponAmmoStates: [
          {
            weaponId: ammoBow.id,
            currentAmmo: 1,
            conditionBoxes: 0,
            ...(ammoTypeId ? { ammoTypeId } : {}),
          },
          {
            weaponId: builtInAmmoWeapon.id,
            currentAmmo: 5,
            conditionBoxes: 0,
            ammoTypeId: '10mm_ap',
          },
        ],
      });
      const importedCharacters = [
        characterWithAmmo('custom-ammo-selected', customEmpAmmo.id),
        characterWithAmmo(otherRoundLoadedCharacterId, otherCustomAmmo.id),
        characterWithAmmo('custom-ammo-not-selected'),
        characterWithAmmo('custom-ammo-incompatible', '10mm_ap'),
        characterWithAmmo('custom-ammo-definition-missing', 'removed-custom-round'),
        characterWithAmmo(storedCharacterId, customEmpAmmo.id),
      ];
      const portableBundle = createCampaignBundle({
        ...fixture,
        characters: importedCharacters,
        customWeapons: [ammoBow],
        customAmmo: [customEmpAmmo, otherCustomAmmo],
        ammoWeightProfiles: {
          [customEmpAmmo.id]: { mode: 'box', weightPerBox: 2, roundsPerBox: 8 },
          [otherCustomAmmo.id]: { mode: 'round', weightPerRound: 0.5 },
          '5mm': { mode: 'round', weightPerRound: 0.25 },
        },
        areaProfileRangeOverrides: {
          ...fixture.areaProfileRangeOverrides,
          [`custom-ammo:${customEmpAmmo.id}`]: { blast: 25, concussion: 8 },
          [`custom-ammo:${otherCustomAmmo.id}`]: { blast: 17 },
        },
        currentRound: 1,
        combatActive: false,
        activeEntryId: null,
      }, []);
      const parsedPortable = parseCampaignFile(JSON.stringify(portableBundle));
      assert.ok(parsedPortable.ok && parsedPortable.source === 'portable');
      if (!parsedPortable.ok || parsedPortable.source !== 'portable') return;

      try {
        await mount();
        await act(async () => {
          assert.deepEqual(
            await currentCampaign().importCampaign(JSON.stringify(parsedPortable.bundle.state)),
            { ok: true },
            'portable campaign with a custom weapon and round imports',
          );
        });
        const selectionFor = (character: Character) =>
          character.weaponAmmoStates.find(state => state.weaponId === ammoBow.id)?.ammoTypeId;
        const assertImportedSelections = (characters: readonly Character[], stage: string) => {
          assert.equal(
            selectionFor(characters.find(character => character.id === 'custom-ammo-selected')!),
            customEmpAmmo.id,
            `${stage}: compatible custom round remains selected`,
          );
          assert.equal(
            selectionFor(characters.find(character => character.id === otherRoundLoadedCharacterId)!),
            otherCustomAmmo.id,
            `${stage}: the other custom round remains selected`,
          );
          for (const id of [
            'custom-ammo-not-selected',
            'custom-ammo-incompatible',
            'custom-ammo-definition-missing',
          ]) {
            assert.equal(
              selectionFor(characters.find(character => character.id === id)!),
              customEmpAmmo.id,
              `${stage}: absent or incompatible selections fall back to the first compatible imported round`,
            );
          }
        };

        assertImportedSelections(currentCampaign().characters, 'import');
        const exported = JSON.parse(currentCampaign().exportCampaign()) as {
          characters: Character[];
          customAmmo: AmmoType[];
        };
        assert.deepEqual(exported.customAmmo, [customEmpAmmo, otherCustomAmmo],
          'both custom round definitions are saved with the campaign');
        assertImportedSelections(exported.characters, 'saved export');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;

        const restored = await mount();
        assertImportedSelections(restored.characters, 'reload');

        const referencedAmmoCampaignState = () => ({
          customAmmo: currentCampaign().customAmmo,
          customWeapons: currentCampaign().customWeapons,
          ammoWeightProfiles: currentCampaign().ammoWeightProfiles,
          areaProfileRangeOverrides: currentCampaign().areaProfileRangeOverrides,
          characters: currentCampaign().characters.map(character => ({
            id: character.id,
            weaponAmmoStates: character.weaponAmmoStates,
            inventoryItems: character.inventoryItems,
          })),
        });
        const assertDeletedAmmoSettingsStayRemoved = (
          ammoWeightProfiles: Record<string, unknown>,
          areaProfileRangeOverrides: Record<string, Record<string, number>>,
          stage: string,
        ) => {
          assert.equal(ammoWeightProfiles[customEmpAmmo.id], undefined,
            `${stage}: deleted custom ammo has no weight profile`);
          assert.deepEqual(ammoWeightProfiles[otherCustomAmmo.id], { mode: 'round', weightPerRound: 0.5 },
            `${stage}: another custom ammo weight profile remains unchanged`);
          assert.deepEqual(ammoWeightProfiles['5mm'], { mode: 'round', weightPerRound: 0.25 },
            `${stage}: built-in ammo weight profile remains unchanged`);
          assert.equal(areaProfileRangeOverrides[`custom-ammo:${customEmpAmmo.id}`], undefined,
            `${stage}: deleted custom ammo has no blast-range overrides`);
          assert.deepEqual(areaProfileRangeOverrides[`custom-ammo:${otherCustomAmmo.id}`], { blast: 17 },
            `${stage}: another custom ammo blast-range override remains unchanged`);
          assert.deepEqual(areaProfileRangeOverrides['ammo:rocket_explosive'], { main: 38 },
            `${stage}: built-in ammo blast-range override remains unchanged`);
        };
        assert.deepEqual(currentCampaign().ammoWeightProfiles[customEmpAmmo.id], {
          mode: 'box', weightPerBox: 2, roundsPerBox: 8,
        }, 'custom ammo weight profile imports before deletion');
        assert.deepEqual(
          currentCampaign().areaProfileRangeOverrides[`custom-ammo:${customEmpAmmo.id}`],
          { blast: 25, concussion: 8 },
          'custom ammo blast-range overrides import before deletion',
        );
        const beforeCancel = referencedAmmoCampaignState();
        const equipmentBeforeDeletion = currentCampaign().characters.map(
          ({ id, equippedWeaponId, inventoryWeaponIds }) => ({
            id,
            equippedWeaponId,
            inventoryWeaponIds: [...(inventoryWeaponIds ?? [])],
          }),
        );
        let nativeButtons: AmmoDeletionAlertButton[] = [];
        const requestDelete = (platform: 'web' | 'native') => requestCustomAmmoDeletionConfirmation({
          platform,
          title: 'Delete',
          message: 'Deleting this round will update campaign equipment. Continue?',
          cancelLabel: 'Cancel',
          confirmLabel: 'Delete',
          confirmWeb: () => false,
          showNativeAlert: (_title, _message, buttons) => { nativeButtons = buttons; },
          onConfirm: () => currentCampaign().deleteCustomAmmo(customEmpAmmo.id),
        });

        await act(async () => requestDelete('web'));
        assert.deepEqual(referencedAmmoCampaignState(), beforeCancel,
          'canceling the web confirmation preserves the catalog, compatibility, reserves, and saved selections');

        await act(async () => requestDelete('native'));
        assert.equal(nativeButtons[0]?.text, 'Cancel');
        nativeButtons[0]?.onPress?.();
        assert.deepEqual(referencedAmmoCampaignState(), beforeCancel,
          'canceling the native alert preserves the catalog, compatibility, reserves, and saved selections');

        await act(async () => nativeButtons[1]?.onPress?.());
        assert.equal(currentCampaign().customAmmo.some(ammo => ammo.id === customEmpAmmo.id), false,
          'confirming deletion removes the custom ammo definition');
        assert.deepEqual(currentCampaign().customAmmo, [otherCustomAmmo],
          'confirming deletion preserves the other custom ammo definition unchanged');
        assert.deepEqual(currentCampaign().customWeapons[0]?.compatibleAmmo, [otherCustomAmmo.id, 'arrow'],
          'confirming deletion removes only that round from custom weapon compatibility');
        for (const character of currentCampaign().characters) {
          assert.equal(character.weaponAmmoStates.some(state => state.ammoTypeId === customEmpAmmo.id), false,
            `${character.name}: confirming deletion clears the saved ammo selection`);
          assert.equal(
            character.weaponAmmoStates.find(state => state.weaponId === ammoBow.id)?.currentAmmo,
            character.id === otherRoundLoadedCharacterId ? 1 : 0,
            `${character.name}: confirming deletion discards only the deleted round's loaded rounds`,
          );
          const builtInAmmoState = character.weaponAmmoStates.find(
            state => state.weaponId === builtInAmmoWeapon.id,
          );
          assert.equal(
            builtInAmmoState?.ammoTypeId,
            '10mm_ap',
            `${character.name}: confirming deletion preserves the built-in ammo selection`,
          );
          assert.equal(
            builtInAmmoState?.currentAmmo,
            5,
            `${character.name}: confirming deletion preserves the built-in magazine count`,
          );
          assert.equal(character.inventoryItems?.some(item => item.category === 'ammo' && item.itemId === customEmpAmmo.id), false,
            `${character.name}: confirming deletion discards the reserve rounds`);
        }
        assertDeletedAmmoSettingsStayRemoved(
          currentCampaign().ammoWeightProfiles,
          currentCampaign().areaProfileRangeOverrides,
          'campaign after deletion',
        );

        const assertDeletedReservesStayRemoved = (
          characters: readonly Character[],
          customAmmo: readonly AmmoType[],
          stage: string,
        ) => {
          assert.equal(customAmmo.some(ammo => ammo.id === customEmpAmmo.id), false,
            `${stage}: deleted round stays out of the custom catalog`);
          for (const character of characters) {
            assert.equal(
              character.inventoryItems?.some(item => item.category === 'ammo' && item.itemId === customEmpAmmo.id),
              false,
              `${stage}: ${character.name} has no raw reserve entry for the deleted round`,
            );
            assert.deepEqual(
              character.inventoryItems?.filter(item => item.category === 'ammo' && item.itemId === 'arrow'),
              [{ category: 'ammo', itemId: 'arrow', quantity: 9 }],
              `${stage}: ${character.name} keeps the unrelated arrow reserve unchanged`,
            );
            assert.deepEqual(
              character.inventoryItems?.filter(item => item.category === 'ammo' && item.itemId === otherCustomAmmo.id),
              [{ category: 'ammo', itemId: otherCustomAmmo.id, quantity: 4 }],
              `${stage}: ${character.name} keeps the other custom-round reserve unchanged`,
            );
            assert.equal(
              character.weaponAmmoStates.some(state => state.ammoTypeId === customEmpAmmo.id),
              false,
              `${stage}: ${character.name} has no combat reserve selected for the deleted round`,
            );
            const weaponAmmoState = character.weaponAmmoStates.find(state => state.weaponId === ammoBow.id);
            assert.equal(weaponAmmoState?.ammoTypeId, otherCustomAmmo.id,
              `${stage}: ${character.name} retains a compatible custom round selection`);
            assert.equal(
              weaponAmmoState?.currentAmmo,
              character.id === otherRoundLoadedCharacterId ? 1 : 0,
              `${stage}: ${character.name} loses only deleted-round loads and retains other-round loads`,
            );
            const builtInAmmoState = character.weaponAmmoStates.find(
              state => state.weaponId === builtInAmmoWeapon.id,
            );
            assert.equal(builtInAmmoState?.ammoTypeId, '10mm_ap',
              `${stage}: ${character.name} keeps the built-in ammo selection`);
            assert.equal(builtInAmmoState?.currentAmmo, 5,
              `${stage}: ${character.name} keeps the built-in magazine count`);
          }
        };

        const assertDeletedRoundCampaign = (
          campaignState: Pick<CampaignStateSnapshot, 'characters' | 'customAmmo' | 'customWeapons'>,
          expectedEquipment: readonly Pick<Character, 'id' | 'equippedWeaponId' | 'inventoryWeaponIds'>[],
          stage: string,
        ) => {
          assertDeletedReservesStayRemoved(
            campaignState.characters,
            campaignState.customAmmo ?? [],
            stage,
          );
          assert.deepEqual(
            campaignState.customAmmo,
            [otherCustomAmmo],
            `${stage}: unrelated custom ammo definition remains unchanged`,
          );
          assert.equal(
            campaignState.customWeapons?.length,
            1,
            `${stage}: the unrelated custom weapon remains in the campaign`,
          );
          assert.equal(
            campaignState.customWeapons?.[0]?.id,
            ammoBow.id,
            `${stage}: the custom weapon keeps its identity`,
          );
          assert.equal(
            campaignState.customWeapons?.[0]?.name,
            ammoBow.name,
            `${stage}: the custom weapon keeps its name`,
          );
          assert.deepEqual(
            campaignState.customWeapons?.[0]?.compatibleAmmo,
            [otherCustomAmmo.id, 'arrow'],
            `${stage}: the custom weapon keeps its remaining ammo compatibility`,
          );
          for (const character of campaignState.characters) {
            const equipmentBeforeDeletion = expectedEquipment.find(item => item.id === character.id);
            assert.ok(equipmentBeforeDeletion, `${stage}: ${character.name} existed before deletion`);
            assert.equal(
              character.equippedWeaponId,
              equipmentBeforeDeletion.equippedWeaponId,
              `${stage}: ${character.name} keeps the same equipped weapon`,
            );
            assert.deepEqual(
              character.inventoryWeaponIds,
              equipmentBeforeDeletion.inventoryWeaponIds,
              `${stage}: ${character.name} keeps the same weapon inventory`,
            );
            assert.equal(
              character.weaponAmmoStates.find(state => state.weaponId === ammoBow.id)?.ammoTypeId,
              otherCustomAmmo.id,
              `${stage}: ${character.name} uses the remaining compatible round`,
            );
          }
          const storedCharacter = campaignState.characters.find(character => character.id === storedCharacterId);
          assert.ok(storedCharacter, `${stage}: the stored character remains in the campaign`);
          const storedEquipmentBeforeDeletion = expectedEquipment.find(item => item.id === storedCharacterId);
          assert.ok(storedEquipmentBeforeDeletion, `${stage}: the stored character had equipment before deletion`);
          assert.equal(storedCharacter.inStorage, true, `${stage}: the character remains stored`);
          assert.equal(storedCharacter.equippedWeaponId, storedEquipmentBeforeDeletion.equippedWeaponId,
            `${stage}: the stored character keeps its unrelated equipped weapon`);
          assert.deepEqual(storedCharacter.inventoryWeaponIds, storedEquipmentBeforeDeletion.inventoryWeaponIds,
            `${stage}: the stored character keeps its weapon inventory`);
          assert.deepEqual(
            storedCharacter.inventoryItems?.filter(item => item.category === 'ammo' && item.itemId === 'arrow'),
            [{ category: 'ammo', itemId: 'arrow', quantity: 9 }],
            `${stage}: the stored character keeps unrelated ammunition`,
          );
        };

        const savedState = JSON.parse(currentCampaign().exportCampaign()) as CampaignStateSnapshot;
        assertDeletedAmmoSettingsStayRemoved(
          savedState.ammoWeightProfiles ?? {},
          savedState.areaProfileRangeOverrides ?? {},
          'saved campaign',
        );
        assertDeletedReservesStayRemoved(savedState.characters, savedState.customAmmo ?? [], 'saved campaign');
        assertDeletedRoundCampaign(savedState, equipmentBeforeDeletion, 'saved campaign');

        const characterForIndividualExport = savedState.characters.find(
          character => character.id === 'custom-ammo-selected',
        );
        assert.ok(characterForIndividualExport, 'the character that carried the deleted round remains available');
        const individualBundle = createCharacterBundle(
          characterForIndividualExport,
          savedState.customWeapons ?? [],
          [],
          null,
          [],
          savedState.customAmmo ?? [],
        );
        assert.equal(
          individualBundle.customAmmo?.some(ammo => ammo.id === customEmpAmmo.id) ?? false,
          false,
          'the individual character file omits the deleted custom round definition',
        );
        assert.equal(
          individualBundle.character.inventoryItems?.some(
            item => item.category === 'ammo' && item.itemId === customEmpAmmo.id,
          ),
          false,
          'the individual character file omits the deleted reserve stack',
        );
        const parsedIndividual = parseIndividualFile(JSON.stringify(individualBundle));
        assert.ok(parsedIndividual.ok && parsedIndividual.kind === 'character',
          'the individual character file remains importable after round deletion');
        if (!parsedIndividual.ok || parsedIndividual.kind !== 'character') {
          throw new Error('Expected a valid individual character file after custom-ammo deletion');
        }
        const individualImportTarget: CharacterImportSnapshot = {
          characters: [],
          customWeapons: [],
          customArmor: [],
          customAmmo: [otherCustomAmmo],
          campaignRaceTags: [],
        };
        const importedIndividual = applyPortableCharacterBundle(
          individualImportTarget,
          parsedIndividual.bundle,
          'keep',
          true,
          (candidate, importedCharacter) => ({
            ...candidate,
            characters: [...candidate.characters, importedCharacter],
          }),
        );
        const reimportedCharacter = importedIndividual.characters.find(
          character => character.id === characterForIndividualExport.id,
        );
        assert.ok(reimportedCharacter, 'the character imports successfully');
        assert.equal(
          reimportedCharacter.inventoryItems?.some(
            item => item.category === 'ammo' && item.itemId === customEmpAmmo.id,
          ),
          false,
          'the deleted reserve stack does not return on individual import',
        );
        assert.equal(
          reimportedCharacter.inventoryItems?.find(
            item => item.category === 'ammo' && item.itemId === 'arrow',
          )?.quantity,
          9,
          'the character keeps its unrelated arrow reserve after import',
        );
        assert.equal(
          reimportedCharacter.weaponAmmoStates.find(state => state.weaponId === ammoBow.id)?.ammoTypeId,
          otherCustomAmmo.id,
          'the valid remaining custom round stays selected after import',
        );
        assert.deepEqual(
          importedIndividual.customAmmo,
          [otherCustomAmmo],
          'an unrelated custom round in the destination campaign remains unchanged',
        );

        await act(async () => {
          await new Promise(resolve => setTimeout(resolve, 0));
        });
        const persistedAfterDeletion = JSON.parse(storage.get(STORAGE_KEY)!) as CampaignStateSnapshot;
        assertDeletedRoundCampaign(
          persistedAfterDeletion,
          equipmentBeforeDeletion,
          'campaign storage after deletion',
        );
        assertDeletedAmmoSettingsStayRemoved(
          persistedAfterDeletion.ammoWeightProfiles ?? {},
          persistedAfterDeletion.areaProfileRangeOverrides ?? {},
          'campaign storage after deletion',
        );
        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const restoredAfterConfirmedDeletion = await mount();
        assertDeletedRoundCampaign(
          restoredAfterConfirmedDeletion,
          equipmentBeforeDeletion,
          'storage reload after confirmed deletion',
        );
        assertDeletedAmmoSettingsStayRemoved(
          restoredAfterConfirmedDeletion.ammoWeightProfiles,
          restoredAfterConfirmedDeletion.areaProfileRangeOverrides,
          'storage reload after confirmed deletion',
        );

        const portableBundle = createCampaignBundle(savedState, []);
        const portableImport = parseCampaignFile(JSON.stringify(portableBundle));
        assert.ok(portableImport.ok && portableImport.source === 'portable',
          'the deleted-ammo campaign remains a valid portable export');
        if (!portableImport.ok || portableImport.source !== 'portable') {
          throw new Error('Expected a valid portable campaign after deleting custom ammunition');
        }
        assertDeletedReservesStayRemoved(
          portableImport.bundle.state.characters,
          portableImport.bundle.state.customAmmo ?? [],
          'portable export',
        );
        assertDeletedRoundCampaign(
          portableImport.bundle.state,
          equipmentBeforeDeletion,
          'portable export',
        );
        assertDeletedAmmoSettingsStayRemoved(
          portableImport.bundle.state.ammoWeightProfiles ?? {},
          portableImport.bundle.state.areaProfileRangeOverrides ?? {},
          'portable export',
        );
        await act(async () => {
          assert.deepEqual(
            await currentCampaign().importCampaign(JSON.stringify(portableImport.bundle.state)),
            { ok: true },
            'portable campaign transfer succeeds after custom-ammo deletion',
          );
        });
        assertDeletedReservesStayRemoved(
          currentCampaign().characters,
          currentCampaign().customAmmo,
          'portable import',
        );
        assertDeletedRoundCampaign(
          currentCampaign(),
          equipmentBeforeDeletion,
          'portable import',
        );
        assertDeletedAmmoSettingsStayRemoved(
          currentCampaign().ammoWeightProfiles,
          currentCampaign().areaProfileRangeOverrides,
          'portable import',
        );

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const restoredAfterDeletion = await mount();
        assertDeletedRoundCampaign(
          restoredAfterDeletion,
          equipmentBeforeDeletion,
          'storage reload after portable import',
        );
        assertDeletedReservesStayRemoved(
          restoredAfterDeletion.characters,
          restoredAfterDeletion.customAmmo,
          'storage reload after portable import',
        );
        assertDeletedAmmoSettingsStayRemoved(
          restoredAfterDeletion.ammoWeightProfiles,
          restoredAfterDeletion.areaProfileRangeOverrides,
          'storage reload after portable import',
        );
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('portable campaign reload keeps each custom weapon paired with its selected round', async () => {
      storage.clear();
      campaign = undefined;
      const otherCustomAmmo: AmmoType = {
        ...customEmpAmmo,
        id: 'campaign-other-ammo',
        name: 'Campaign Other Round',
      };
      const bow: Weapon = {
        ...BUILT_IN_WEAPONS.find(weapon => weapon.id === 'wooden_bow')!,
        id: 'campaign-round-isolation-bow',
        name: 'Campaign Round Isolation Bow',
        compatibleAmmo: [customEmpAmmo.id, otherCustomAmmo.id, 'arrow'],
        isCustom: true,
      };
      const crossbow: Weapon = {
        ...BUILT_IN_WEAPONS.find(weapon => weapon.id === 'wooden_crossbow')!,
        id: 'campaign-round-isolation-crossbow',
        name: 'Campaign Round Isolation Crossbow',
        compatibleAmmo: [customEmpAmmo.id, otherCustomAmmo.id, 'arrow'],
        isCustom: true,
      };
      const importedCharacter: Character = {
        ...legacyNpc,
        id: 'custom-ammo-two-weapons',
        name: 'Custom Ammo Two Weapons',
        type: 'pc',
        equippedWeaponId: bow.id,
        inventoryWeaponIds: [bow.id, crossbow.id],
        inventoryItems: [
          ...(legacyNpc.inventoryItems ?? []),
          { category: 'ammo', itemId: customEmpAmmo.id, quantity: 6 },
          { category: 'ammo', itemId: otherCustomAmmo.id, quantity: 7 },
          { category: 'ammo', itemId: 'arrow', quantity: 9 },
        ],
        weaponAmmoStates: [
          { weaponId: bow.id, currentAmmo: 1, conditionBoxes: 0, ammoTypeId: customEmpAmmo.id },
          { weaponId: crossbow.id, currentAmmo: 1, conditionBoxes: 0, ammoTypeId: otherCustomAmmo.id },
        ],
      };
      const portableBundle = createCampaignBundle({
        ...fixture,
        characters: [importedCharacter],
        customWeapons: [bow, crossbow],
        customAmmo: [customEmpAmmo, otherCustomAmmo],
        currentRound: 1,
        combatActive: false,
        activeEntryId: null,
      }, []);
      const parsedPortable = parseCampaignFile(JSON.stringify(portableBundle));
      assert.ok(parsedPortable.ok && parsedPortable.source === 'portable');
      if (!parsedPortable.ok || parsedPortable.source !== 'portable') return;

      const expectedSelections = {
        [bow.id]: customEmpAmmo.id,
        [crossbow.id]: otherCustomAmmo.id,
      };
      const assertWeaponRoundPairings = (characters: readonly Character[], stage: string) => {
        const character = characters.find(item => item.id === importedCharacter.id);
        assert.ok(character, `${stage}: the imported character remains present`);
        assert.deepEqual(
          Object.fromEntries(
            character.weaponAmmoStates
              .filter(state => state.weaponId in expectedSelections)
              .map(state => [state.weaponId, state.ammoTypeId]),
          ),
          expectedSelections,
          `${stage}: each weapon retains its own compatible custom round`,
        );
      };

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(
            await empty.importCampaign(JSON.stringify(parsedPortable.bundle.state)),
            { ok: true },
            'portable campaign with two custom-ammo weapons imports',
          );
        });
        assertWeaponRoundPairings(currentCampaign().characters, 'import');

        const exported = JSON.parse(currentCampaign().exportCampaign()) as {
          characters: Character[];
          customAmmo: AmmoType[];
        };
        assert.deepEqual(exported.customAmmo, [customEmpAmmo, otherCustomAmmo],
          'both custom round definitions are included in the saved campaign');
        assertWeaponRoundPairings(exported.characters, 'saved export');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const restored = await mount();
        assertWeaponRoundPairings(restored.characters, 'provider reload');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('Combat Sounds follows the selected saved campaign', async () => {
      storage.clear();
      campaign = undefined;
      try {
        const empty = await mount();
        const silentCampaign = JSON.stringify({
          ...fixture,
          campaignName: 'Silent campaign',
          combatSoundsEnabled: false,
          combatSoundsVolume: 0.2,
        });
        const audibleCampaign = JSON.stringify({
          ...fixture,
          campaignName: 'Audible campaign',
          combatSoundsEnabled: true,
          combatSoundsVolume: 0.8,
        });
        const calls = { seekTo: 0, play: 0, pause: 0 };
        const player: CombatImpactPlayer = {
          volume: 1,
          seekTo: async () => { calls.seekTo += 1; },
          play: () => { calls.play += 1; },
          pause: () => { calls.pause += 1; },
        };
        const outcomeCalls: Record<CombatOutcomeSoundKind, { seekTo: number; play: number }> = {
          miss: { seekTo: 0, play: 0 },
          critical: { seekTo: 0, play: 0 },
        };
        const outcomePlayers: CombatOutcomeSoundPlayers = {
          miss: {
            volume: 1,
            seekTo: async () => { outcomeCalls.miss.seekTo += 1; },
            play: () => { outcomeCalls.miss.play += 1; },
          },
          critical: {
            volume: 1,
            seekTo: async () => { outcomeCalls.critical.seekTo += 1; },
            play: () => { outcomeCalls.critical.play += 1; },
          },
        };
        const assertSelectedCampaignImpact = async (
          campaignJson: string,
          expectedEnabled: boolean,
          expectedPlays: number,
        ) => {
          await act(async () => {
            assert.deepEqual(await currentCampaign().importCampaign(campaignJson), { ok: true });
          });
          assert.equal(currentCampaign().combatSoundsEnabled, expectedEnabled);
          assert.equal(currentCampaign().combatVoiceVolume, expectedEnabled ? 0.8 : 0.2);
          assert.equal(currentCampaign().combatEffectsVolume, expectedEnabled ? 0.8 : 0.2);
          requestCombatImpact(
            player,
            () => currentCampaign().combatSoundsEnabled,
            () => currentCampaign().combatEffectsVolume,
          );
          await Promise.resolve();
          await Promise.resolve();
          assert.equal(calls.play, expectedPlays);
          if (expectedEnabled) assert.equal(player.volume, 0.55 * currentCampaign().combatEffectsVolume);

          for (const kind of ['miss', 'critical'] as const) {
            const previousPlays = outcomeCalls[kind].play;
            const previousSeeks = outcomeCalls[kind].seekTo;
            requestCombatOutcomeSound(
              kind,
              outcomePlayers,
              () => currentCampaign().combatSoundsEnabled,
              () => currentCampaign().combatEffectsVolume,
            );
            await Promise.resolve();
            await Promise.resolve();
            assert.equal(outcomeCalls[kind].play, previousPlays + (expectedEnabled ? 1 : 0));
            assert.equal(outcomeCalls[kind].seekTo, previousSeeks + (expectedEnabled ? 1 : 0));
            if (expectedEnabled) {
              assert.equal(outcomePlayers[kind].volume, 0.6 * currentCampaign().combatEffectsVolume);
            }
          }
        };

        await assertSelectedCampaignImpact(silentCampaign, false, 0);
        await assertSelectedCampaignImpact(audibleCampaign, true, 1);
        await assertSelectedCampaignImpact(silentCampaign, false, 1);
        assert.equal(calls.seekTo, 1, 'silent campaigns skip audio work');
        assert.equal(JSON.parse(storage.get(STORAGE_KEY)!).combatSoundsEnabled, false);
        assert.equal(JSON.parse(storage.get(STORAGE_KEY)!).combatVoiceVolume, 0.2);
        assert.equal(JSON.parse(storage.get(STORAGE_KEY)!).combatEffectsVolume, 0.2);
        assert.equal(empty.loaded, true);
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('System and main-menu sounds follow the selected campaign', async () => {
      storage.clear();
      campaign = undefined;
      try {
        const empty = await mount();
        const silentCampaign = JSON.stringify({
          ...fixture,
          campaignName: 'Silent campaign',
          systemSoundsEnabled: false,
        });
        const audibleCampaign = JSON.stringify({
          ...fixture,
          campaignName: 'Audible campaign',
          systemSoundsEnabled: true,
        });
        const calls = { seekTo: 0, play: 0 };
        const menuSoundCalls = {
          button: { seekTo: 0, play: 0 },
          continue: { seekTo: 0, play: 0 },
          neon: { seekTo: 0, play: 0 },
        };
        const menuSoundPlayers = Object.fromEntries(
          Object.entries(menuSoundCalls).map(([name, soundCalls]) => [
            name,
            {
              volume: 1,
              seekTo: async () => { soundCalls.seekTo += 1; },
              play: () => { soundCalls.play += 1; },
            },
          ]),
        ) as Record<keyof typeof menuSoundCalls, {
          volume: number;
          seekTo: () => Promise<void>;
          play: () => void;
        }>;
        const mainMenuSource = readFileSync(new URL('../app/index.tsx', import.meta.url), 'utf8');
        assert.match(mainMenuSource, /playSystemUiSound\(soundPlayer, \(\) => latestSystemSoundsEnabled\.current, 0\.35\)/,
          'main-menu buttons use the selected campaign setting');
        assert.match(mainMenuSource, /playSystemUiSound\(continueButtonPlayer, \(\) => latestSystemSoundsEnabled\.current, 0\.35\)/,
          'Continue uses the selected campaign setting');
        assert.match(mainMenuSource, /playSystemUiSound\(\s*neonBuzzPlayer,\s*\(\) => !cancelled && systemSoundsEnabled,\s*0\.2,\s*\)/,
          'the ambient neon sound uses the selected campaign setting');
        const requestMainMenuFeedback = async () => {
          await Promise.all([
            playSystemUiSound(menuSoundPlayers.button, () => currentCampaign().systemSoundsEnabled, 0.35),
            playSystemUiSound(menuSoundPlayers.continue, () => currentCampaign().systemSoundsEnabled, 0.35),
            playSystemUiSound(menuSoundPlayers.neon, () => currentCampaign().systemSoundsEnabled, 0.2),
          ]);
        };
        const pendingSeeks: Array<() => void> = [];
        const player = {
          volume: 1,
          seekTo: async () => {
            calls.seekTo += 1;
            await new Promise<void>(resolve => pendingSeeks.push(resolve));
          },
          play: () => { calls.play += 1; },
        };
        let now = 1000;
        const playback = createSystemUiClickPlayback(
          player,
          () => currentCampaign().systemSoundsEnabled,
          () => false,
          () => now,
        );
        const selectCampaign = async (campaignJson: string) => {
          await act(async () => {
            assert.deepEqual(await currentCampaign().importCampaign(campaignJson), { ok: true });
          });
        };

        await selectCampaign(silentCampaign);
        await requestMainMenuFeedback();
        assert.deepEqual(menuSoundCalls, {
          button: { seekTo: 0, play: 0 },
          continue: { seekTo: 0, play: 0 },
          neon: { seekTo: 0, play: 0 },
        }, 'main-menu buttons and ambient sound stay silent for the selected campaign');
        playback.play();
        assert.equal(calls.seekTo, 0, 'a silent campaign skips audio work');
        assert.equal(calls.play, 0);

        await act(async () => {
          currentCampaign().setSystemSoundsEnabled(false);
          assert.equal(await currentCampaign().retryCampaignSave(), true,
            'the disabled System sounds preference is saved');
        });
        assert.equal(JSON.parse(storage.get(STORAGE_KEY)!).systemSoundsEnabled, false,
          'the saved campaign snapshot contains the disabled preference');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reopened = await mount();
        assert.equal(reopened.systemSoundsEnabled, false,
          'the remounted provider restores System sounds as disabled');
        now += 100;
        playback.play();
        assert.equal(calls.seekTo, 0, 'a click request after reopening skips audio work');
        assert.equal(calls.play, 0, 'a click request after reopening remains silent');

        await selectCampaign(audibleCampaign);
        await requestMainMenuFeedback();
        assert.deepEqual(menuSoundCalls, {
          button: { seekTo: 1, play: 1 },
          continue: { seekTo: 1, play: 1 },
          neon: { seekTo: 1, play: 1 },
        }, 'main-menu buttons and ambient sound play for the selected campaign');
        assert.equal(menuSoundPlayers.button.volume, 0.35);
        assert.equal(menuSoundPlayers.continue.volume, 0.35);
        assert.equal(menuSoundPlayers.neon.volume, 0.2);
        now += 100;
        playback.play();
        assert.equal(calls.seekTo, 1, 'an audible campaign seeks to the start of the click');
        pendingSeeks.shift()!();
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(calls.play, 1, 'an audible campaign plays system feedback');
        assert.equal(player.volume, 0.35);

        await selectCampaign(silentCampaign);
        await requestMainMenuFeedback();
        assert.deepEqual(menuSoundCalls, {
          button: { seekTo: 1, play: 1 },
          continue: { seekTo: 1, play: 1 },
          neon: { seekTo: 1, play: 1 },
        }, 'switching back to a silent campaign suppresses later main-menu feedback');
        now += 100;
        playback.play();
        assert.equal(calls.seekTo, 1, 'returning to the silent campaign restores silence');
        assert.equal(calls.play, 1);

        await selectCampaign(audibleCampaign);
        now += 100;
        playback.play();
        assert.equal(calls.seekTo, 2);
        await selectCampaign(silentCampaign);
        pendingSeeks.shift()!();
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(calls.play, 1, 'a pending click cannot play after switching to a silent campaign');
        assert.equal(empty.loaded, true);
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('spawned built-in NPCs remain snapshots after catalog edits and removals', async () => {
      storage.clear();
      campaign = undefined;
      const sourceTemplate = MANUAL_BESTIARY.find(template => template.id === 'deathclaw')!;
      const removedTemplate = MANUAL_BESTIARY.find(template => template.id === 'giant_rat')!;
      const editedTemplate: BestiaryTemplate = {
        ...sourceTemplate,
        name: 'Edited Deathclaw',
        race: 'robot',
        maxHp: sourceTemplate.maxHp + 100,
        portrait: 'data:image/png;base64,AQID',
      };
      const editedNpc = {
        ...spawnBestiaryTemplate(sourceTemplate, BUILT_IN_WEAPONS, 'Wounded Deathclaw', 'edited-source-npc'),
        race: 'human' as const,
        portrait: 'file:///current-npc-portrait.png',
        special: { ...sourceTemplate.special, strength: 3 },
        maxHp: 47,
        currentHp: 13,
        currentAP: 2,
        tempAC: 6,
        position: 'prone' as const,
        conditions: ['poisoned'],
        skills: { ...sourceTemplate.skills, repair: 42 },
      };
      const removedNpc = {
        ...spawnBestiaryTemplate(removedTemplate, BUILT_IN_WEAPONS, 'Surviving Giant Rat', 'removed-source-npc'),
        currentHp: 4,
        currentAP: 1,
      };
      const assertSnapshot = (
        state: Pick<ReturnType<typeof useApp>, 'characters' | 'builtInBestiaryOverrides' | 'removedBuiltInBestiaryTemplateIds'>,
        stage: string,
      ) => {
        const edited = state.characters.find(character => character.id === editedNpc.id);
        assert.ok(edited, `${stage}: NPC remains in Characters`);
        assert.equal(edited.race, editedNpc.race, `${stage}: edited NPC race preserved`);
        assert.equal(edited.portrait, editedNpc.portrait, `${stage}: current portrait preserved`);
        assert.deepEqual(edited.special, editedNpc.special, `${stage}: SPECIAL preserved`);
        assert.equal(edited.maxHp, editedNpc.maxHp, `${stage}: max HP preserved`);
        assert.equal(edited.currentHp, editedNpc.currentHp, `${stage}: current HP preserved`);
        assert.equal(edited.currentAP, editedNpc.currentAP, `${stage}: current AP preserved`);
        assert.equal(edited.tempAC, editedNpc.tempAC, `${stage}: temporary AC preserved`);
        assert.equal(edited.position, editedNpc.position, `${stage}: combat position preserved`);
        assert.deepEqual(edited.conditions, editedNpc.conditions, `${stage}: combat conditions preserved`);
        assert.deepEqual(edited.skills, editedNpc.skills, `${stage}: skills preserved`);

        const removed = state.characters.find(character => character.id === removedNpc.id);
        assert.ok(removed, `${stage}: NPC remains after its source entry is removed`);
        assert.equal(removed.currentHp, removedNpc.currentHp, `${stage}: removed-source NPC HP preserved`);
        assert.equal(removed.currentAP, removedNpc.currentAP, `${stage}: removed-source NPC AP preserved`);
        assert.equal(state.builtInBestiaryOverrides[0]?.name, editedTemplate.name, `${stage}: edited catalog entry retained`);
        assert.deepEqual(state.removedBuiltInBestiaryTemplateIds, [removedTemplate.id], `${stage}: removed catalog entry retained`);

        const catalog = resolveBestiaryTemplates(
          MANUAL_BESTIARY,
          state.builtInBestiaryOverrides,
          state.removedBuiltInBestiaryTemplateIds,
          [],
        );
        assert.equal(catalog.some(template => template.id === removedTemplate.id), false, `${stage}: removed entry hidden`);
        const currentTemplate = catalog.find(template => template.id === sourceTemplate.id)!;
        const futureSpawn = spawnBestiaryTemplate(currentTemplate, BUILT_IN_WEAPONS, 'Future Spawn', `${stage}-future-spawn`);
        assert.equal(futureSpawn.name, 'Future Spawn');
        assert.equal(futureSpawn.race, editedTemplate.race, `${stage}: future spawn uses the edited template`);
        assert.equal(futureSpawn.maxHp, editedTemplate.maxHp, `${stage}: future spawn uses edited stats`);
      };

      try {
        const empty = await mount();
        let imported = false;
        await act(async () => {
          imported = (await empty.importCampaign(JSON.stringify({
            characters: [editedNpc, removedNpc],
            builtInBestiaryOverrides: [editedTemplate],
            removedBuiltInBestiaryTemplateIds: [removedTemplate.id],
          }))).ok;
        });
        assert.equal(imported, true, 'campaign with edited and removed built-in entries imports');
        assert.ok(campaign);
        assertSnapshot(campaign, 'imported state');
        assertSnapshot(JSON.parse(storage.get(STORAGE_KEY)!), 'saved campaign');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        assertSnapshot(await mount(), 'reloaded campaign');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('catalog portrait updates and clearing preserve existing NPC portraits across reloads', async () => {
      storage.clear();
      campaign = undefined;
      const sourceTemplate = MANUAL_BESTIARY.find(template => template.id === 'deathclaw')!;
      const originalPortrait = 'data:image/png;base64,AQID';
      const replacementPortrait = 'data:image/png;base64,BAUG';
      const existingNpc = spawnBestiaryTemplate({
        ...sourceTemplate,
        portrait: originalPortrait,
        portraitFit: 'contain',
        portraitOffset: { x: 0.25, y: 0.75 },
      }, BUILT_IN_WEAPONS, 'Existing Deathclaw', 'catalog-portrait-snapshot');
      const current = () => {
        assert.ok(campaign);
        return campaign;
      };
      const reload = async () => {
        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        return mount();
      };
      const saveCatalogPortrait = async (portrait?: string) => {
        await act(async () => {
          current().setBestiaryPortrait(sourceTemplate.id, {
            ...(portrait ? { portrait } : {}),
            portraitFit: 'cover',
            portraitOffset: { x: 0.5, y: 0.5 },
          });
        });
        assert.equal(await current().retryCampaignSave(), true, 'catalog portrait change is saved');
      };
      const assertPortraits = (
        state: ReturnType<typeof current>,
        expectedCatalogPortrait: string | undefined,
        stage: string,
      ) => {
        const npc = state.characters.find(character => character.id === existingNpc.id);
        assert.ok(npc, `${stage}: existing NPC remains in the campaign`);
        assert.equal(npc.portrait, originalPortrait, `${stage}: existing NPC keeps its original portrait`);
        assert.equal(npc.portraitFit, 'contain', `${stage}: existing NPC keeps its portrait framing`);
        assert.deepEqual(npc.portraitOffset, { x: 0.25, y: 0.75 },
          `${stage}: existing NPC keeps its portrait position`);
        assert.equal(state.bestiaryPortraits[sourceTemplate.id], expectedCatalogPortrait,
          `${stage}: catalog portrait has the expected value`);

        const catalog = applyBestiaryCatalogPortraits(
          resolveBestiaryTemplates(
            MANUAL_BESTIARY,
            state.builtInBestiaryOverrides,
            state.removedBuiltInBestiaryTemplateIds,
            state.customBestiaryTemplates,
          ),
          state.bestiaryPortraits,
          state.bestiaryPortraitSettings,
        );
        const futureSpawn = spawnBestiaryTemplate(
          catalog.find(template => template.id === sourceTemplate.id)!,
          BUILT_IN_WEAPONS,
          'Future Deathclaw',
          `${stage}-future-spawn`,
        );
        assert.equal(
          futureSpawn.portrait,
          expectedCatalogPortrait ?? sourceTemplate.portrait,
          `${stage}: future NPC uses the current catalog portrait`,
        );
      };

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(JSON.stringify({
            characters: [existingNpc],
            bestiaryPortraits: { [sourceTemplate.id]: originalPortrait },
            bestiaryPortraitSettings: {
              [sourceTemplate.id]: {
                portraitFit: 'contain',
                portraitOffset: { x: 0.25, y: 0.75 },
              },
            },
          })), { ok: true });
        });
        assertPortraits(current(), originalPortrait, 'initial campaign');

        await saveCatalogPortrait(replacementPortrait);
        assertPortraits(current(), replacementPortrait, 'updated catalog');
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters.find((character: Character) => character.id === existingNpc.id).portrait,
          originalPortrait,
          'saved NPC snapshot is unchanged after catalog update',
        );

        assertPortraits(await reload(), replacementPortrait, 'reloaded updated catalog');

        await saveCatalogPortrait();
        assertPortraits(current(), undefined, 'cleared catalog');
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters.find((character: Character) => character.id === existingNpc.id).portrait,
          originalPortrait,
          'saved NPC snapshot is unchanged after catalog portrait is cleared',
        );

        assertPortraits(await reload(), undefined, 'reloaded cleared catalog');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('custom template portrait edits affect future spawns without changing saved NPC snapshots', async () => {
      storage.clear();
      campaign = undefined;
      const templateId = 'custom-portrait-snapshot-template';
      const originalPortrait = 'data:image/png;base64,AQID';
      const replacementPortrait = 'data:image/png;base64,BAUG';
      const sourceTemplate: BestiaryTemplate = {
        ...MANUAL_BESTIARY.find(template => template.id === 'deathclaw')!,
        id: templateId,
        name: 'Custom Deathclaw',
        isCustom: true,
      };
      const existingNpc = spawnBestiaryTemplate({
        ...sourceTemplate,
        portrait: originalPortrait,
        portraitFit: 'contain',
        portraitOffset: { x: 0.25, y: 0.75 },
      }, BUILT_IN_WEAPONS, 'Existing Custom Deathclaw', 'custom-portrait-snapshot-npc');
      const current = () => {
        assert.ok(campaign);
        return campaign;
      };
      const reload = async () => {
        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        return mount();
      };
      const currentTemplate = (state: ReturnType<typeof current>) => {
        const templates = applyBestiaryCatalogPortraits(
          resolveBestiaryTemplates(
            MANUAL_BESTIARY,
            state.builtInBestiaryOverrides,
            state.removedBuiltInBestiaryTemplateIds,
            state.customBestiaryTemplates,
          ),
          state.bestiaryPortraits,
          state.bestiaryPortraitSettings,
        );
        return templates.find(template => template.id === templateId)!;
      };
      const saveCatalogPortrait = async (portrait?: string) => {
        await act(async () => {
          current().setBestiaryPortrait(templateId, {
            ...(portrait ? { portrait } : {}),
            portraitFit: 'cover',
            portraitOffset: { x: 0.5, y: 0.5 },
          });
        });
        assert.equal(await current().retryCampaignSave(), true, 'custom portrait change is saved');
      };
      const assertPortraits = (
        state: ReturnType<typeof current>,
        expectedCatalogPortrait: string | undefined,
        stage: string,
      ) => {
        const npc = state.characters.find(character => character.id === existingNpc.id);
        assert.ok(npc, `${stage}: spawned NPC remains in the campaign`);
        assert.equal(npc.portrait, originalPortrait, `${stage}: NPC keeps its original portrait`);
        assert.equal(npc.portraitFit, 'contain', `${stage}: NPC keeps its original portrait framing`);
        assert.deepEqual(npc.portraitOffset, { x: 0.25, y: 0.75 },
          `${stage}: NPC keeps its original portrait position`);
        assert.equal(state.bestiaryPortraits[templateId], expectedCatalogPortrait,
          `${stage}: custom template catalog portrait has the expected value`);

        const template = currentTemplate(state);
        const futureSpawn = spawnBestiaryTemplate(
          template,
          BUILT_IN_WEAPONS,
          'Future Custom Deathclaw',
          `${stage}-future-custom-spawn`,
        );
        assert.equal(
          futureSpawn.portrait,
          expectedCatalogPortrait ?? template.portrait,
          `${stage}: future NPC uses the catalog portrait or template fallback`,
        );
      };

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(JSON.stringify({
            characters: [existingNpc],
            customBestiaryTemplates: [sourceTemplate],
            bestiaryPortraits: { [templateId]: originalPortrait },
            bestiaryPortraitSettings: {
              [templateId]: {
                portraitFit: 'contain',
                portraitOffset: { x: 0.25, y: 0.75 },
              },
            },
          })), { ok: true });
        });
        assertPortraits(current(), originalPortrait, 'initial campaign');

        await saveCatalogPortrait(replacementPortrait);
        assertPortraits(current(), replacementPortrait, 'updated custom template');
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters.find((character: Character) =>
            character.id === existingNpc.id).portrait,
          originalPortrait,
          'saved NPC snapshot is unchanged after the custom portrait update',
        );

        assertPortraits(await reload(), replacementPortrait, 'reloaded updated custom template');

        await saveCatalogPortrait();
        assertPortraits(current(), undefined, 'cleared custom template');
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).characters.find((character: Character) =>
            character.id === existingNpc.id).portrait,
          originalPortrait,
          'saved NPC snapshot is unchanged after the custom portrait is cleared',
        );

        assertPortraits(await reload(), undefined, 'reloaded cleared custom template');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('reload preserves manual NPC armor and combat stats without template provenance', async () => {
      const manualNpc: Character = {
        ...legacyNpc,
        id: 'manually-authored-npc',
        name: 'Manually Authored NPC',
        manualDerivedStats: {
          armorClass: 36,
          maxAP: 9,
          sequence: 17,
          criticalChance: 11,
          baseMaxHp: 83,
        },
      };
      delete manualNpc.bestiaryTemplateId;
      delete manualNpc.usesDerivedArmorClass;
      assert.equal(manualNpc.type, 'npc');
      const originalSheet = sheet(manualNpc);
      assert.equal(originalSheet.armorClass, 67, 'manual AC and equipped armor both contribute');
      assert.equal(originalSheet.maxAP, 9);
      assert.equal(originalSheet.sequence, 17);
      assert.equal(originalSheet.criticalChance, 11);
      const manualRaw = JSON.stringify({
        ...fixture,
        characters: [manualNpc],
        customBestiaryTemplates: [],
      });
      assert.equal(manualRaw.includes('bestiaryTemplateId'), false, 'fixture has no template provenance');
      assert.equal(manualRaw.includes('usesDerivedArmorClass'), false, 'fixture has no AC policy');
      storage.clear();
      storage.set(STORAGE_KEY, manualRaw);
      campaign = undefined;
      const assertManualNpc = (
        state: Pick<ReturnType<typeof useApp>, 'characters' | 'customBestiaryTemplates'>,
        stage: string,
      ) => {
        assert.deepEqual(state.customBestiaryTemplates, [], `${stage}: no source template`);
        assert.equal(state.characters.length, 1, stage);
        const npc = state.characters[0];
        assert.equal(npc.id, manualNpc.id, stage);
        assert.equal(npc.type, 'npc', stage);
        assert.equal(npc.bestiaryTemplateId, undefined, `${stage}: no provenance invented`);
        assert.equal(npc.usesDerivedArmorClass, undefined, `${stage}: not opted into derived AC`);
        assert.deepEqual(npc.manualDerivedStats, manualNpc.manualDerivedStats, `${stage}: all manual stats retained`);
        for (const key of [
          'equippedBodyArmorId', 'equippedHelmetId', 'equippedWeaponId',
          'rightHandWeaponId', 'leftHandWeaponId', 'inventoryWeaponIds',
        ] as const) {
          assert.deepEqual(npc[key], manualNpc[key], `${stage}: ${key} retained`);
        }
        assert.deepEqual(sheet(npc), originalSheet, `${stage}: resolved combat stats unchanged`);
      };
      try {
        for (const stage of ['manual NPC load', 'manual NPC saved-state reload']) {
          const readsBefore = reads.length;
          const writesBefore = writes.length;
          assertManualNpc(await mount(), stage);
          assert.deepEqual(reads.slice(readsBefore), [STORAGE_KEY], `${stage}: provider reads saved campaign`);
          assert.deepEqual(writes.slice(writesBefore), [STORAGE_KEY], `${stage}: provider saves campaign`);
          assertManualNpc(JSON.parse(storage.get(STORAGE_KEY)!), `${stage}: saved state`);
          await act(async () => renderer!.unmount());
          renderer = undefined;
          campaign = undefined;
        }
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('reload repairs legacy NPC armor after its custom template is deleted', async () => {
      const orphanNpc: Character = {
        ...legacyNpc,
        id: 'orphan-custom-npc',
        bestiaryTemplateId: 'deleted-custom-template',
        manualDerivedStats: {
          armorClass: 36,
          maxAP: 9,
          sequence: 17,
          criticalChance: 11,
          baseMaxHp: 83,
        },
      };
      assert.equal(orphanNpc.usesDerivedArmorClass, undefined, 'legacy NPC has no AC policy');
      assert.equal(
        BUILT_IN_BESTIARY.some(template => template.id === orphanNpc.bestiaryTemplateId),
        false,
        'deleted template identity is not a built-in',
      );
      assert.equal(sheet(orphanNpc).armorClass, 67, 'legacy armor is double-counted before reload');
      const orphanRaw = JSON.stringify({
        ...fixture,
        characters: [orphanNpc],
        customBestiaryTemplates: [],
      });
      storage.clear();
      storage.set(STORAGE_KEY, orphanRaw);
      campaign = undefined;
      const assertRepaired = (
        state: Pick<ReturnType<typeof useApp>, 'characters' | 'customBestiaryTemplates'>,
        stage: string,
      ) => {
        assert.deepEqual(state.customBestiaryTemplates, [], `${stage}: deleted template stays absent`);
        assert.equal(state.characters.length, 1, stage);
        const npc = state.characters[0];
        assert.equal(npc.id, orphanNpc.id, stage);
        assert.equal(npc.bestiaryTemplateId, orphanNpc.bestiaryTemplateId, `${stage}: provenance retained`);
        assert.equal(npc.usesDerivedArmorClass, true, `${stage}: orphan NPC policy repaired`);
        assert.equal(npc.equippedBodyArmorId, 'greater_banding', `${stage}: body armor retained`);
        assert.equal(npc.equippedHelmetId, 'metal_helmet', `${stage}: helmet retained`);
        for (const key of ['equippedWeaponId', 'rightHandWeaponId', 'leftHandWeaponId', 'inventoryWeaponIds'] as const) {
          assert.deepEqual(npc[key], orphanNpc[key], `${stage}: ${key} retained`);
        }
        assert.deepEqual(npc.manualDerivedStats, orphanNpc.manualDerivedStats, `${stage}: manual stats retained`);
        const resolved = sheet(npc);
        assert.equal(resolved.armorClass, 36, `${stage}: armor counted only once`);
        assert.equal(resolved.armorClassBreakdown.agility, 5, stage);
        assert.equal(resolved.armorClassBreakdown.bodyArmor, 25, stage);
        assert.equal(resolved.armorClassBreakdown.helmet, 6, stage);
        assert.equal(resolved.armorClassBreakdown.manual, 0, stage);
        assert.equal(resolved.maxAP, 9, `${stage}: manual AP still applied`);
        assert.equal(resolved.sequence, 17, `${stage}: manual Sequence still applied`);
        assert.equal(resolved.criticalChance, 11, `${stage}: manual critical chance still applied`);
      };
      try {
        for (const stage of ['legacy orphan load', 'repaired orphan save reload']) {
          const readsBefore = reads.length;
          const writesBefore = writes.length;
          assertRepaired(await mount(), stage);
          assert.deepEqual(reads.slice(readsBefore), [STORAGE_KEY], `${stage}: provider reads saved campaign`);
          assert.deepEqual(writes.slice(writesBefore), [STORAGE_KEY], `${stage}: provider saves normalized campaign`);
          assertRepaired(JSON.parse(storage.get(STORAGE_KEY)!), `${stage}: saved state`);
          await act(async () => renderer!.unmount());
          renderer = undefined;
          campaign = undefined;
        }
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('reload preserves explicit fixed AC after an NPC custom template is deleted', async () => {
      const fixedOrphanNpc: Character = {
        ...legacyNpc,
        id: 'fixed-orphan-custom-npc',
        bestiaryTemplateId: 'deleted-fixed-custom-template',
        usesDerivedArmorClass: false,
        manualDerivedStats: {
          armorClass: 36,
          maxAP: 9,
          sequence: 17,
          criticalChance: 11,
          baseMaxHp: 83,
        },
      };
      assert.equal(fixedOrphanNpc.type, 'npc');
      assert.equal(fixedOrphanNpc.usesDerivedArmorClass, false, 'explicit policy must not enter legacy migration');
      assert.equal(
        BUILT_IN_BESTIARY.some(template => template.id === fixedOrphanNpc.bestiaryTemplateId),
        false,
        'deleted template identity is not a built-in',
      );
      storage.clear();
      storage.set(STORAGE_KEY, JSON.stringify({
        ...fixture,
        characters: [fixedOrphanNpc],
        customBestiaryTemplates: [],
      }));
      campaign = undefined;
      const assertFixedOrphan = (
        state: Pick<ReturnType<typeof useApp>, 'characters' | 'customBestiaryTemplates'>,
        stage: string,
      ) => {
        assert.deepEqual(state.customBestiaryTemplates, [], `${stage}: deleted template stays absent`);
        assert.equal(state.characters.length, 1, stage);
        const npc = state.characters[0];
        assert.equal(npc.id, fixedOrphanNpc.id, stage);
        assert.equal(npc.bestiaryTemplateId, fixedOrphanNpc.bestiaryTemplateId, `${stage}: provenance retained`);
        assert.equal(npc.usesDerivedArmorClass, false, `${stage}: deliberate fixed-AC policy retained`);
        assert.equal(npc.equippedBodyArmorId, 'greater_banding', `${stage}: body armor retained`);
        assert.equal(npc.equippedHelmetId, 'metal_helmet', `${stage}: helmet retained`);
        for (const key of ['equippedWeaponId', 'rightHandWeaponId', 'leftHandWeaponId', 'inventoryWeaponIds'] as const) {
          assert.deepEqual(npc[key], fixedOrphanNpc[key], `${stage}: ${key} retained`);
        }
        assert.deepEqual(npc.manualDerivedStats, fixedOrphanNpc.manualDerivedStats, `${stage}: all manual stats retained`);
        const resolved = sheet(npc);
        assert.equal(resolved.armorClass, 67, `${stage}: fixed manual AC and equipment both contribute`);
        assert.equal(resolved.armorClassBreakdown.agility, 5, stage);
        assert.equal(resolved.armorClassBreakdown.manual, 31, stage);
        assert.equal(resolved.armorClassBreakdown.bodyArmor, 25, stage);
        assert.equal(resolved.armorClassBreakdown.helmet, 6, stage);
        assert.equal(resolved.maxAP, 9, `${stage}: manual AP still applied`);
        assert.equal(resolved.sequence, 17, `${stage}: manual Sequence still applied`);
        assert.equal(resolved.criticalChance, 11, `${stage}: manual critical chance still applied`);
      };
      try {
        for (const stage of ['fixed orphan load', 'fixed orphan save reload']) {
          const readsBefore = reads.length;
          const writesBefore = writes.length;
          assertFixedOrphan(await mount(), stage);
          assert.deepEqual(reads.slice(readsBefore), [STORAGE_KEY], `${stage}: provider reads saved campaign`);
          assert.deepEqual(writes.slice(writesBefore), [STORAGE_KEY], `${stage}: provider saves campaign`);
          assertFixedOrphan(JSON.parse(storage.get(STORAGE_KEY)!), `${stage}: saved state`);
          await act(async () => renderer!.unmount());
          renderer = undefined;
          campaign = undefined;
        }
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('importCampaign repairs legacy custom armor and saves the imported repair', async () => {
      storage.clear();
      campaign = undefined;
      try {
        const empty = await mount();
        assert.equal(empty.loaded, true);
        assert.deepEqual(empty.characters, []);
        assert.deepEqual(empty.customBestiaryTemplates, []);
        const writesBeforeImport = writes.length;
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(raw), { ok: true }, 'legacy campaign import accepted');
        });
        assert.ok(campaign);
        const assertRepaired = (
          state: Pick<ReturnType<typeof useApp>, 'characters' | 'customBestiaryTemplates'>,
          stage: string,
        ) => {
          assert.equal(state.customBestiaryTemplates.length, 1, stage);
          const template = state.customBestiaryTemplates[0];
          assert.equal(template.id, legacyTemplate.id, stage);
          assert.equal(template.usesDerivedArmorClass, true, `${stage}: custom template repaired`);
           assert.equal(state.characters.length, 3, stage);
          const npc = state.characters.find(character => character.id === legacyNpc.id)!;
          assert.ok(npc, `${stage}: linked NPC present`);
          assert.equal(npc.bestiaryTemplateId, template.id, stage);
          assert.equal(npc.usesDerivedArmorClass, true, `${stage}: linked NPC repaired`);
          assert.equal(npc.equippedBodyArmorId, 'greater_banding', stage);
          assert.equal(npc.equippedHelmetId, 'metal_helmet', stage);
          const resolved = sheet(npc);
          assert.equal(resolved.armorClass, 36, stage);
          assert.equal(resolved.armorClassBreakdown.agility, 5, stage);
          assert.equal(resolved.armorClassBreakdown.bodyArmor, 25, stage);
          assert.equal(resolved.armorClassBreakdown.helmet, 6, stage);
          assert.equal(resolved.armorClassBreakdown.manual, 0, stage);
          const freshSpawn = spawnBestiaryTemplate(template, BUILT_IN_WEAPONS, 'After import', 'import-spawn');
          assert.equal(sheet(freshSpawn).armorClass, 36, `${stage}: repaired template spawns correctly`);
          const printed = state.characters.find(character => character.id === printedNpc.id)!;
          assert.ok(printed, `${stage}: printed creature present`);
          assert.notEqual(printed.usesDerivedArmorClass, true, stage);
          assert.equal(printed.manualDerivedStats?.armorClass, brahmin.armorClass, stage);
          assert.equal(sheet(printed).armorClass, brahmin.armorClass, `${stage}: printed AC unchanged`);
           const savedVehicle = state.characters.find(character => character.id === persistentVehicle.id)!;
           assert.equal(savedVehicle.vehicle?.systems.find(system => system.id === 'engine')?.currentHp, 45, `${stage}: repaired engine HP`);
           assert.deepEqual(savedVehicle.vehicle?.repairHistory, [repairAttempt.record], `${stage}: repair log`);
            assert.deepEqual(savedVehicle.vehicle?.weaponSlots, vehicleSlots, `${stage}: weapon slots`);
            assert.deepEqual(savedVehicle.vehicle?.mountedWeapons, ['Rheinmetall 120mm Gun', 'M2HB ×2'], `${stage}: mounted weapons`);
            assert.deepEqual(savedVehicle.vehicleCrew, { pilotCharacterId: legacyNpc.id, gunnerCharacterId: printedNpc.id }, `${stage}: crew IDs`);
        };
        assertRepaired(campaign, 'imported state');
        assert.deepEqual(writes.slice(writesBeforeImport), [STORAGE_KEY], 'import triggers save-back');
        assertRepaired(JSON.parse(storage.get(STORAGE_KEY)!), 'saved import');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const readsBeforeReload = reads.length;
        assertRepaired(await mount(), 'imported save reload');
        assert.deepEqual(reads.slice(readsBeforeReload), [STORAGE_KEY], 'fresh provider reads imported save');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('importCampaign preserves template AC policy and existing NPC policy independently', async () => {
      storage.clear();
      campaign = undefined;
      const fixedTemplate: BestiaryTemplate = {
        ...legacyTemplate,
        id: 'fixed-custom-armored',
        name: 'Fixed Custom Armored NPC',
        usesDerivedArmorClass: false,
      };
      const fixedNpc = {
        ...spawnBestiaryTemplate(fixedTemplate, BUILT_IN_WEAPONS, fixedTemplate.name, 'fixed-custom-npc'),
        usesDerivedArmorClass: false,
      };
      const existingDerivedNpc = {
        ...spawnBestiaryTemplate(fixedTemplate, BUILT_IN_WEAPONS, 'Existing Derived NPC', 'existing-derived-npc'),
        usesDerivedArmorClass: true,
      };
      const fixedCampaign = {
        characters: [fixedNpc, existingDerivedNpc],
        customBestiaryTemplates: [fixedTemplate],
        customWeapons: [],
        customArmor: [],
        customAmmo: [],
        initiativeEntries: [],
      };
      const fixedRaw = JSON.stringify(fixedCampaign);
      assert.equal(fixedNpc.usesDerivedArmorClass, false);
      assert.equal(fixedNpc.bestiaryTemplateId, fixedTemplate.id);
      assert.equal(fixedNpc.manualDerivedStats?.armorClass, 36);

      try {
        const empty = await mount();
        assert.equal(empty.loaded, true);
        const writesBeforeImport = writes.length;
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(fixedRaw), { ok: true }, 'fixed-AC campaign import accepted');
        });
        assert.ok(campaign);
        const assertFixedArmor = (
          state: Pick<ReturnType<typeof useApp>, 'characters' | 'customBestiaryTemplates'>,
          stage: string,
        ) => {
          assert.equal(state.customBestiaryTemplates.length, 1, stage);
          const template = state.customBestiaryTemplates[0];
          assert.equal(template.id, fixedTemplate.id, stage);
          assert.equal(template.usesDerivedArmorClass, false, `${stage}: fixed-AC template retained`);
          assert.equal(state.characters.length, 2, stage);
          const npc = state.characters.find(character => character.id === fixedNpc.id)!;
          assert.equal(npc.bestiaryTemplateId, template.id, stage);
          assert.equal(npc.usesDerivedArmorClass, false, `${stage}: explicit fixed-AC policy preserved`);
          assert.equal(npc.manualDerivedStats?.armorClass, 36, `${stage}: manual AC preserved`);
          assert.equal(npc.equippedBodyArmorId, 'greater_banding', `${stage}: body armor preserved`);
          assert.equal(npc.equippedHelmetId, 'metal_helmet', `${stage}: helmet preserved`);
          const resolved = sheet(npc);
          assert.equal(resolved.armorClass, 67, `${stage}: manual AC and equipment both contribute`);
          assert.equal(resolved.armorClassBreakdown.agility, 5, stage);
          assert.equal(resolved.armorClassBreakdown.manual, 31, stage);
          assert.equal(resolved.armorClassBreakdown.bodyArmor, 25, stage);
          assert.equal(resolved.armorClassBreakdown.helmet, 6, stage);

          const derivedNpc = state.characters.find(character => character.id === existingDerivedNpc.id)!;
          assert.ok(derivedNpc, `${stage}: existing derived NPC present`);
          assert.equal(derivedNpc.usesDerivedArmorClass, true, `${stage}: existing NPC policy is not replaced by template policy`);
          assert.equal(sheet(derivedNpc).armorClass, 36, `${stage}: existing derived NPC still resolves from Agility and armor`);

          const freshSpawn = spawnBestiaryTemplate(template, BUILT_IN_WEAPONS, 'New fixed NPC', `${stage}-new-fixed-npc`);
          assert.equal(freshSpawn.usesDerivedArmorClass, false, `${stage}: new NPC inherits fixed template policy`);
        };

        assertFixedArmor(campaign, 'imported state');
        assert.deepEqual(writes.slice(writesBeforeImport), [STORAGE_KEY], 'import triggers save-back');
        assertFixedArmor(JSON.parse(storage.get(STORAGE_KEY)!), 'saved import');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const readsBeforeReload = reads.length;
        assertFixedArmor(await mount(), 'imported save reload');
        assert.deepEqual(reads.slice(readsBeforeReload), [STORAGE_KEY], 'fresh provider reads imported save');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('importCampaign retains custom armor AC bonuses on a linked fixed-AC NPC', async () => {
      storage.clear();
      campaign = undefined;
      const customBodyArmor: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'robe')!,
        id: 'campaign-fixed-body-armor',
        name: 'Campaign Reinforced Coat',
        acBonus: 19,
        dtNormal: 3,
        dtLaser: 4,
        dtFire: 5,
        dtPlasma: 6,
        dtExplosion: 7,
        drNormal: 31,
        drLaser: 32,
        drFire: 33,
        drPlasma: 34,
        drExplosion: 35,
        effects: {
          special: { strength: 2 },
          skills: { sneak: -15 },
          gasResistance: 12,
          poisonResistance: 9,
          radiationResistance: 7,
          electricityResistance: 11,
        },
        isCustom: true,
      };
      const customHelmet: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'metal_helmet')!,
        id: 'campaign-fixed-helmet',
        name: 'Campaign Guard Helmet',
        acBonus: 4,
        dtNormal: 8,
        dtLaser: 9,
        dtFire: 10,
        dtPlasma: 11,
        dtExplosion: 12,
        drNormal: 21,
        drLaser: 22,
        drFire: 23,
        drPlasma: 24,
        drExplosion: 25,
        effects: {
          special: { perception: 1 },
          skills: { sneak: -5 },
          gasResistance: 8,
          poisonResistance: 6,
          radiationResistance: 5,
          electricityResistance: 4,
        },
        isCustom: true,
      };
      const fixedTemplate: BestiaryTemplate = {
        ...legacyTemplate,
        id: 'campaign-fixed-custom-armor-template',
        name: 'Fixed Custom-Armor NPC',
        equippedBodyArmorId: customBodyArmor.id,
        equippedHelmetId: customHelmet.id,
        usesDerivedArmorClass: false,
      };
      const fixedNpc: Character = {
        ...spawnBestiaryTemplate(fixedTemplate, BUILT_IN_WEAPONS, fixedTemplate.name, 'campaign-fixed-custom-armor-npc'),
        equippedBodyArmorId: customBodyArmor.id,
        equippedHelmetId: customHelmet.id,
        skills: {
          ...legacyNpc.skills,
          sneak: 50,
        },
        usesDerivedArmorClass: false,
      };
      const fixedCampaign = {
        characters: [fixedNpc],
        customBestiaryTemplates: [fixedTemplate],
        customWeapons: [],
        customArmor: [customBodyArmor, customHelmet],
        customAmmo: [],
        initiativeEntries: [],
      };
      const fixedRaw = JSON.stringify(fixedCampaign);

      const assertCustomArmorAC = (
        state: Pick<ReturnType<typeof useApp>, 'characters' | 'customBestiaryTemplates' | 'customArmor'>,
        stage: string,
      ) => {
        assert.equal(state.customArmor.length, 2, `${stage}: custom armor catalog restored`);
        const restoredBodyArmor = state.customArmor.find(armor => armor.id === customBodyArmor.id);
        const restoredHelmet = state.customArmor.find(armor => armor.id === customHelmet.id);
        assert.ok(restoredBodyArmor, `${stage}: custom body armor retained`);
        assert.ok(restoredHelmet, `${stage}: custom helmet retained`);
        for (const [slot, restored, expected] of [
          ['body', restoredBodyArmor, customBodyArmor],
          ['helmet', restoredHelmet, customHelmet],
        ] as const) {
          assert.equal(restored.acBonus, expected.acBonus, `${stage}: ${slot} armor AC retained`);
          assert.deepEqual(
            [restored.dtNormal, restored.dtLaser, restored.dtFire, restored.dtPlasma, restored.dtExplosion],
            [expected.dtNormal, expected.dtLaser, expected.dtFire, expected.dtPlasma, expected.dtExplosion],
            `${stage}: ${slot} armor DT retained`,
          );
          assert.deepEqual(
            [restored.drNormal, restored.drLaser, restored.drFire, restored.drPlasma, restored.drExplosion],
            [expected.drNormal, expected.drLaser, expected.drFire, expected.drPlasma, expected.drExplosion],
            `${stage}: ${slot} armor DR retained`,
          );
          assert.deepEqual(restored.effects, expected.effects, `${stage}: ${slot} worn effects retained`);
        }
        const template = state.customBestiaryTemplates.find(item => item.id === fixedTemplate.id)!;
        assert.ok(template, `${stage}: linked custom template restored`);
        assert.equal(template.usesDerivedArmorClass, false, `${stage}: template fixed-AC policy retained`);
        const npc = state.characters.find(character => character.id === fixedNpc.id)!;
        assert.ok(npc, `${stage}: linked NPC restored`);
        assert.equal(npc.bestiaryTemplateId, template.id, `${stage}: NPC remains linked to its template`);
        assert.equal(npc.usesDerivedArmorClass, false, `${stage}: NPC fixed-AC policy retained`);
        assert.equal(npc.manualDerivedStats?.armorClass, 36, `${stage}: manual AC retained`);
        assert.equal(npc.equippedBodyArmorId, customBodyArmor.id, `${stage}: custom body armor remains equipped`);
        assert.equal(npc.equippedHelmetId, customHelmet.id, `${stage}: custom helmet remains equipped`);
        const resolved = sheet(npc, state.customArmor);
        assert.equal(resolved.armorClass, 59, `${stage}: manual AC and custom equipment bonuses all contribute`);
        assert.equal(resolved.armorClassBreakdown.agility, 5, stage);
        assert.equal(resolved.armorClassBreakdown.manual, 31, stage);
        assert.equal(resolved.armorClassBreakdown.bodyArmor, 19, stage);
        assert.equal(resolved.armorClassBreakdown.helmet, 4, stage);
        assert.equal(resolved.bodyArmor?.id, customBodyArmor.id, `${stage}: custom body protection resolves`);
        assert.equal(resolved.helmet?.id, customHelmet.id, `${stage}: custom helmet protection resolves`);
        assert.deepEqual(
          [resolved.bodyArmor?.dtNormal, resolved.bodyArmor?.dtLaser, resolved.bodyArmor?.dtFire,
            resolved.bodyArmor?.dtPlasma, resolved.bodyArmor?.dtExplosion],
          [3, 4, 5, 6, 7],
          `${stage}: resolved body DT remains active`,
        );
        assert.deepEqual(
          [resolved.bodyArmor?.drNormal, resolved.bodyArmor?.drLaser, resolved.bodyArmor?.drFire,
            resolved.bodyArmor?.drPlasma, resolved.bodyArmor?.drExplosion],
          [31, 32, 33, 34, 35],
          `${stage}: resolved body DR remains active`,
        );
        assert.deepEqual(
          [resolved.helmet?.dtNormal, resolved.helmet?.dtLaser, resolved.helmet?.dtFire,
            resolved.helmet?.dtPlasma, resolved.helmet?.dtExplosion],
          [8, 9, 10, 11, 12],
          `${stage}: resolved helmet DT remains active`,
        );
        assert.deepEqual(
          [resolved.helmet?.drNormal, resolved.helmet?.drLaser, resolved.helmet?.drFire,
            resolved.helmet?.drPlasma, resolved.helmet?.drExplosion],
          [21, 22, 23, 24, 25],
          `${stage}: resolved helmet DR remains active`,
        );
        assert.deepEqual(resolved.armorEffects.special, { strength: 2, perception: 1 },
          `${stage}: worn SPECIAL effects aggregate`);
        assert.deepEqual(resolved.armorEffects.skills, { sneak: -20 },
          `${stage}: worn skill effects aggregate`);
        assert.equal(resolved.effectiveSpecial.strength, npc.special.strength + 2,
          `${stage}: body SPECIAL effect applies to the sheet`);
        assert.equal(resolved.effectiveSpecial.perception, npc.special.perception + 1,
          `${stage}: helmet SPECIAL effect applies to the sheet`);
        assert.equal(resolved.effectiveSkills.sneak, npc.skills.sneak - 20,
          `${stage}: body and helmet skill effects apply to the sheet`);
        assert.deepEqual(
          [resolved.gasResistance, resolved.poisonResistance, resolved.radiationResistance, resolved.electricityResistance],
          [20, 15, 12, 15],
          `${stage}: worn resistance effects remain active`,
        );
      };

      try {
        const empty = await mount();
        assert.equal(empty.loaded, true);
        const writesBeforeImport = writes.length;
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(fixedRaw), { ok: true }, 'fixed-AC custom armor campaign import accepted');
        });
        assert.ok(campaign);
        assertCustomArmorAC(campaign, 'imported state');
        assert.equal(currentCampaign().campaignSaveSucceeded, true, 'a successfully written import confirms the local save');
        assert.deepEqual(writes.slice(writesBeforeImport), [STORAGE_KEY], 'imported custom armor campaign is saved back');
        assertCustomArmorAC(JSON.parse(storage.get(STORAGE_KEY)!), 'saved import');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const readsBeforeReload = reads.length;
        assertCustomArmorAC(await mount(), 'imported save reload');
        assert.deepEqual(reads.slice(readsBeforeReload), [STORAGE_KEY], 'fresh provider reads the imported custom armor save');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('editing armor AP effects clamps current AP without refilling it when the limit rises', async () => {
      storage.clear();
      campaign = undefined;
      const armorWithAPBonus: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'robe')!,
        id: 'armor-ap-limit-test',
        name: 'AP Limit Test Armor',
        effects: { special: { agility: 4 }, skills: {} },
        isCustom: true,
      };
      const characterWithArmor: Character = {
        ...legacyNpc,
        id: 'armor-ap-limit-character',
        equippedBodyArmorId: armorWithAPBonus.id,
      };
      const initialMaxAP = sheet(characterWithArmor, [armorWithAPBonus]).maxAP;
      characterWithArmor.currentAP = initialMaxAP;
      const initialSheet = sheet(characterWithArmor, [armorWithAPBonus]);
      const initiativeEntry: InitiativeEntry = {
        id: 'armor-ap-limit-entry',
        characterId: characterWithArmor.id,
        name: characterWithArmor.name,
        initiative: initialSheet.sequence + 10,
        sequence: initialSheet.sequence,
        currentAP: initialMaxAP,
        maxAP: initialMaxAP,
        currentHp: characterWithArmor.currentHp,
        maxHp: characterWithArmor.maxHp,
        armorClass: initialSheet.armorClass,
        tempAC: 0,
        position: characterWithArmor.position,
        hasActed: false,
        isActive: true,
      };

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(JSON.stringify({
            ...fixture,
            characters: [characterWithArmor],
            customArmor: [armorWithAPBonus],
            initiativeEntries: [initiativeEntry],
          })), { ok: true }, 'campaign with an armor-derived AP bonus imports');
        });

        const character = () => currentCampaign().characters.find(item => item.id === characterWithArmor.id)!;
        const entry = () => currentCampaign().initiativeEntries.find(item => item.id === initiativeEntry.id)!;
        assert.equal(character().currentAP, initialMaxAP, 'character starts at the higher AP maximum');
        assert.equal(entry().currentAP, initialMaxAP, 'initiative entry starts at the higher AP maximum');

        const armorWithoutAPBonus: Armor = {
          ...armorWithAPBonus,
          effects: { special: {}, skills: {} },
        };
        const reducedMaxAP = sheet(character(), [armorWithoutAPBonus]).maxAP;
        assert.ok(reducedMaxAP < initialMaxAP, 'removing the armor Agility bonus lowers maximum AP');
        await act(async () => currentCampaign().updateCustomArmor(armorWithoutAPBonus));
        assert.equal(character().currentAP, reducedMaxAP, 'character AP is clamped immediately to the lower maximum');
        assert.equal(entry().maxAP, reducedMaxAP, 'initiative maximum AP follows the edited armor');
        assert.equal(entry().currentAP, reducedMaxAP, 'initiative current AP is clamped with the character');

        await act(async () => currentCampaign().updateCustomArmor(armorWithAPBonus));
        assert.equal(sheet(character(), [armorWithAPBonus]).maxAP, initialMaxAP, 'restoring armor raises the maximum AP');
        assert.equal(character().currentAP, reducedMaxAP, 'raising the maximum does not grant AP automatically');
        assert.equal(entry().maxAP, initialMaxAP, 'initiative maximum AP follows the restored armor');
        assert.equal(entry().currentAP, reducedMaxAP, 'initiative current AP is not refilled');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('switching worn armor clamps current AP without refilling it when the limit rises', async () => {
      storage.clear();
      campaign = undefined;
      const armorWithAPBonus: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'robe')!,
        id: 'worn-armor-ap-bonus',
        name: 'Worn Armor AP Bonus',
        effects: { special: { agility: 4 }, skills: {} },
        isCustom: true,
      };
      const armorWithAPPenalty: Armor = {
        ...armorWithAPBonus,
        id: 'worn-armor-ap-penalty',
        name: 'Worn Armor AP Penalty',
        effects: { special: { agility: -4 }, skills: {} },
      };
      const characterWithArmor: Character = {
        ...legacyNpc,
        id: 'worn-armor-ap-character',
        equippedBodyArmorId: armorWithAPBonus.id,
      };
      const allArmor = [armorWithAPBonus, armorWithAPPenalty];
      const initialSheet = sheet(characterWithArmor, allArmor);
      characterWithArmor.currentAP = initialSheet.maxAP;
      const initiativeEntry: InitiativeEntry = {
        id: 'worn-armor-ap-entry',
        characterId: characterWithArmor.id,
        name: characterWithArmor.name,
        initiative: initialSheet.sequence + 10,
        sequence: initialSheet.sequence,
        currentAP: initialSheet.maxAP,
        maxAP: initialSheet.maxAP,
        currentHp: characterWithArmor.currentHp,
        maxHp: characterWithArmor.maxHp,
        armorClass: initialSheet.armorClass,
        tempAC: 0,
        position: characterWithArmor.position,
        hasActed: false,
        isActive: true,
      };

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(JSON.stringify({
            ...fixture,
            characters: [characterWithArmor],
            customArmor: allArmor,
            initiativeEntries: [initiativeEntry],
          })), { ok: true }, 'campaign with AP-changing armor imports');
        });

        const character = () => currentCampaign().characters.find(item => item.id === characterWithArmor.id)!;
        const entry = () => currentCampaign().initiativeEntries.find(item => item.id === initiativeEntry.id)!;
        const reducedMaxAP = sheet({ ...character(), equippedBodyArmorId: armorWithAPPenalty.id }, allArmor).maxAP;
        assert.ok(reducedMaxAP < initialSheet.maxAP, 'switching to the AP-reducing armor lowers maximum AP');

        await act(async () => currentCampaign().updateCharacter({
          ...character(),
          equippedBodyArmorId: armorWithAPPenalty.id,
        }));
        assert.equal(character().currentAP, reducedMaxAP, 'character AP is clamped after switching to lower-AP armor');
        assert.equal(entry().maxAP, reducedMaxAP, 'initiative maximum AP follows the newly worn armor');
        assert.equal(entry().currentAP, reducedMaxAP, 'linked initiative AP is clamped with character AP');

        await act(async () => currentCampaign().updateCharacter({
          ...character(),
          equippedBodyArmorId: armorWithAPBonus.id,
        }));
        assert.equal(entry().maxAP, initialSheet.maxAP, 'initiative maximum AP follows the higher-AP armor');
        assert.equal(character().currentAP, reducedMaxAP, 'switching to higher-AP armor does not refill character AP');
        assert.equal(entry().currentAP, reducedMaxAP, 'switching to higher-AP armor does not refill initiative AP');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('deleting custom armor clamps AP without refilling it when the limit rises', async () => {
      storage.clear();
      campaign = undefined;
      const armorWithAPBonus: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'robe')!,
        id: 'deleted-armor-ap-bonus',
        name: 'Deleted AP Bonus Armor',
        effects: { special: { agility: 4 }, skills: {} },
        isCustom: true,
      };
      const armorWithAPPenalty: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'robe')!,
        id: 'deleted-armor-ap-penalty',
        name: 'Deleted AP Penalty Armor',
        effects: { special: { agility: -4 }, skills: {} },
        isCustom: true,
      };
      const bonusCharacter: Character = {
        ...legacyNpc,
        id: 'deleted-armor-bonus-character',
        equippedBodyArmorId: armorWithAPBonus.id,
      };
      const penaltyCharacter: Character = {
        ...legacyNpc,
        id: 'deleted-armor-penalty-character',
        equippedBodyArmorId: armorWithAPPenalty.id,
      };
      const makeInitiativeEntry = (character: Character, id: string): InitiativeEntry => {
        const resolved = sheet(character, [armorWithAPBonus, armorWithAPPenalty]);
        character.currentAP = resolved.maxAP;
        return {
          id,
          characterId: character.id,
          name: character.name,
          initiative: resolved.sequence + 10,
          sequence: resolved.sequence,
          currentAP: resolved.maxAP,
          maxAP: resolved.maxAP,
          currentHp: character.currentHp,
          maxHp: character.maxHp,
          armorClass: resolved.armorClass,
          tempAC: 0,
          position: character.position,
          hasActed: false,
          isActive: true,
        };
      };
      const bonusEntry = makeInitiativeEntry(bonusCharacter, 'deleted-armor-bonus-entry');
      const penaltyEntry = makeInitiativeEntry(penaltyCharacter, 'deleted-armor-penalty-entry');
      const bonusMaxAP = sheet(bonusCharacter, [armorWithAPBonus]).maxAP;
      const penaltyMaxAP = sheet(penaltyCharacter, [armorWithAPPenalty]).maxAP;

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(JSON.stringify({
            ...fixture,
            characters: [bonusCharacter, penaltyCharacter],
            customArmor: [armorWithAPBonus, armorWithAPPenalty],
            initiativeEntries: [bonusEntry, penaltyEntry],
          })), { ok: true }, 'campaign with AP-changing custom armor imports');
        });

        const character = (id: string) => currentCampaign().characters.find(item => item.id === id)!;
        const entry = (id: string) => currentCampaign().initiativeEntries.find(item => item.id === id)!;
        const reducedBonusMaxAP = sheet(character(bonusCharacter.id)).maxAP;
        assert.ok(reducedBonusMaxAP < bonusMaxAP, 'deleting the bonus armor lowers maximum AP');
        await act(async () => currentCampaign().deleteCustomArmor(armorWithAPBonus.id));
        assert.equal(character(bonusCharacter.id).currentAP, reducedBonusMaxAP,
          'character AP is clamped immediately after its AP-boosting armor is deleted');
        assert.equal(entry(bonusEntry.id).maxAP, reducedBonusMaxAP,
          'initiative maximum AP follows the deleted AP-boosting armor');
        assert.equal(entry(bonusEntry.id).currentAP, reducedBonusMaxAP,
          'initiative AP is clamped with the character after armor deletion');

        const raisedPenaltyMaxAP = sheet(character(penaltyCharacter.id)).maxAP;
        assert.equal(character(penaltyCharacter.id).currentAP, penaltyMaxAP,
          'character AP starts at the lower maximum granted by its AP-reducing armor');
        assert.ok(raisedPenaltyMaxAP > penaltyMaxAP, 'deleting the penalty armor raises maximum AP');
        await act(async () => currentCampaign().deleteCustomArmor(armorWithAPPenalty.id));
        assert.equal(character(penaltyCharacter.id).currentAP, penaltyMaxAP,
          'raising maximum AP by deleting armor does not refill character AP');
        assert.equal(entry(penaltyEntry.id).maxAP, raisedPenaltyMaxAP,
          'initiative maximum AP follows the deleted AP-reducing armor');
        assert.equal(entry(penaltyEntry.id).currentAP, penaltyMaxAP,
          'raising initiative maximum AP does not refill current AP');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('editing worn custom armor immediately resolves linked NPC effects without changing saved base stats', async () => {
      storage.clear();
      campaign = undefined;
      const customBodyArmor: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'robe')!,
        id: 'edited-linked-npc-body',
        name: 'Edited NPC Body Armor',
        effects: {
          special: { strength: 1, agility: 1 },
          skills: { sneak: -10 },
          gasResistance: 5,
          poisonResistance: 2,
          radiationResistance: 3,
          electricityResistance: 4,
        },
        isCustom: true,
      };
      const customHelmet: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'metal_helmet')!,
        id: 'edited-linked-npc-helmet',
        name: 'Edited NPC Helmet',
        effects: {
          special: { perception: 1, agility: 1 },
          skills: { sneak: -5 },
          gasResistance: 7,
          poisonResistance: 3,
          radiationResistance: 4,
          electricityResistance: 2,
        },
        isCustom: true,
      };
      const template: BestiaryTemplate = {
        ...legacyTemplate,
        id: 'edited-linked-npc-template',
        name: 'Edited Linked NPC',
        equippedBodyArmorId: customBodyArmor.id,
        equippedHelmetId: customHelmet.id,
      };
      const npc: Character = {
        ...spawnBestiaryTemplate(template, BUILT_IN_WEAPONS, template.name, 'edited-linked-npc'),
        equippedBodyArmorId: customBodyArmor.id,
        equippedHelmetId: customHelmet.id,
        skills: { ...legacyNpc.skills, sneak: 50 },
        traits: [],
        perks: [],
        effects: [],
        currentAP: 1,
        tempAC: 3,
      };
      const secondNpc: Character = {
        ...npc,
        id: 'edited-linked-npc-second',
        name: 'Edited Linked NPC Second',
        currentAP: 2,
        tempAC: 6,
      };
      const savedBaseSpecial = { ...npc.special };
      const savedBaseSkills = { ...npc.skills };
      const resolvedInitiativeSheet = (character: Character, armor: Armor[]) => {
        const race = getCharacterRaceDefinition(character);
        return resolveArmorAwareSheet({
          special: character.special,
          skills: character.skills,
          taggedSkills: character.taggedSkills,
          traits: character.traits,
          perks: character.perks,
          conditions: character.conditions,
          addictions: character.addictions,
          effects: character.effects,
          raceBounds: race ? { min: race.specialMin, max: race.specialMax } : undefined,
          raceDefinition: race,
          nightPersonPeriod: character.nightPersonPeriod,
          racialNaturalArmorClass: race?.naturalACBonus,
          manualDerivedStats: character.manualDerivedStats,
          usesDerivedArmorClass: character.usesDerivedArmorClass,
          naturalArmorClass: character.naturalProtection?.armorClass,
          radiationResistance: character.radiationResistance,
          gasResistance: character.gasResistance,
          wearingGasMask: character.wearingGasMask,
          poisonResistance: character.poisonResistance,
          electricityResistance: character.electricityResistance,
          accumulatedRadiation: character.accumulatedRadiation,
          raceId: character.race,
          equippedBodyArmorId: character.equippedBodyArmorId,
          equippedHelmetId: character.equippedHelmetId,
          armorConditionStates: character.armorConditionStates,
          allArmor: [...BUILT_IN_ARMOR, ...armor],
        });
      };
      const initialSheet = resolvedInitiativeSheet(npc, [customBodyArmor, customHelmet]);
      const initiativeEntry: InitiativeEntry = {
        id: 'edited-linked-npc-entry',
        characterId: npc.id,
        name: npc.name,
        initiative: initialSheet.sequence + 7,
        sequence: initialSheet.sequence,
        currentAP: npc.currentAP,
        maxAP: initialSheet.maxAP,
        currentHp: npc.currentHp,
        maxHp: npc.maxHp,
        armorClass: initialSheet.armorClass,
        tempAC: npc.tempAC,
        position: npc.position,
        hasActed: true,
        isActive: true,
      };
      const secondInitialSheet = resolvedInitiativeSheet(secondNpc, [customBodyArmor, customHelmet]);
      const secondInitiativeEntry: InitiativeEntry = {
        ...initiativeEntry,
        id: 'edited-linked-npc-second-entry',
        characterId: secondNpc.id,
        name: secondNpc.name,
        initiative: secondInitialSheet.sequence + 3,
        sequence: secondInitialSheet.sequence,
        currentAP: secondNpc.currentAP,
        maxAP: secondInitialSheet.maxAP,
        currentHp: secondNpc.currentHp,
        maxHp: secondNpc.maxHp,
        armorClass: secondInitialSheet.armorClass,
        tempAC: secondNpc.tempAC,
        hasActed: false,
        isActive: false,
      };
      const initiativeEntries = [initiativeEntry, secondInitiativeEntry];
      const initiativeRolls = new Map(initiativeEntries.map(entry => [entry.id, entry.initiative - entry.sequence]));
      storage.set(STORAGE_KEY, JSON.stringify({
        characters: [npc, secondNpc],
        customBestiaryTemplates: [template],
        customWeapons: [],
        customArmor: [customBodyArmor, customHelmet],
        customAmmo: [],
        initiativeEntries,
        combatActive: true,
        currentRound: 4,
        activeEntryId: initiativeEntry.id,
      }));

      const assertResolvedEffects = (
        stage: string,
        expectedSpecialEffects: { strength: number; perception?: number; agility: number },
        expectedSneakEffect: number,
        resistanceBonuses: [number, number, number, number],
      ) => {
        const state = currentCampaign();
        const linkedNpc = state.characters.find(character => character.id === npc.id)!;
        assert.ok(linkedNpc, `${stage}: linked NPC remains loaded`);
        assert.equal(linkedNpc.bestiaryTemplateId, template.id, `${stage}: NPC remains linked`);
        assert.deepEqual(linkedNpc.special, savedBaseSpecial, `${stage}: base SPECIAL remains unchanged`);
        assert.deepEqual(linkedNpc.skills, savedBaseSkills, `${stage}: base skills remain unchanged`);
        const resolved = sheet(linkedNpc, state.customArmor);
        const armorWithoutSkillEffects = state.customArmor.map(armor => ({
          ...armor,
          effects: { ...armor.effects, skills: {} },
        }));
        assert.deepEqual(resolved.armorEffects.special, expectedSpecialEffects, `${stage}: worn SPECIAL effects resolve`);
        assert.deepEqual(resolved.armorEffects.skills, { sneak: expectedSneakEffect }, `${stage}: worn skill effects resolve`);
        assert.equal(resolved.effectiveSpecial.agility, savedBaseSpecial.agility + expectedSpecialEffects.agility,
          `${stage}: body effect applies to resolved Agility`);
        assert.equal(resolved.effectiveSpecial.strength, savedBaseSpecial.strength + expectedSpecialEffects.strength,
          `${stage}: body effect applies to resolved SPECIAL`);
        assert.equal(resolved.effectiveSpecial.perception, savedBaseSpecial.perception + (expectedSpecialEffects.perception ?? 0),
          `${stage}: helmet effect applies to resolved SPECIAL`);
        assert.equal(
          resolved.effectiveSkills.sneak,
          sheet(linkedNpc, armorWithoutSkillEffects).effectiveSkills.sneak + expectedSneakEffect,
          `${stage}: worn effects apply to resolved skills`);
        assert.deepEqual(
          [resolved.gasResistance, resolved.poisonResistance, resolved.radiationResistance, resolved.electricityResistance],
          resistanceBonuses,
          `${stage}: worn resistance effects resolve`,
        );
      };
      const assertInitiativeEntries = (stage: string, expectChangedSheetValues: boolean) => {
        const state = currentCampaign();
        for (const originalEntry of initiativeEntries) {
          const linkedNpc = state.characters.find(character => character.id === originalEntry.characterId)!;
          const entry = state.initiativeEntries.find(candidate => candidate.id === originalEntry.id)!;
          const resolved = resolvedInitiativeSheet(linkedNpc, state.customArmor);
          assert.ok(entry, `${stage}: ${linkedNpc.name} initiative entry remains present`);
          assert.equal(entry.sequence, resolved.sequence, `${stage}: ${linkedNpc.name} Sequence matches the character sheet`);
          assert.equal(entry.maxAP, resolved.maxAP, `${stage}: ${linkedNpc.name} maximum AP matches the character sheet`);
          assert.equal(entry.armorClass, resolved.armorClass, `${stage}: ${linkedNpc.name} Armor Class matches the character sheet`);
          assert.equal(entry.initiative - entry.sequence, initiativeRolls.get(originalEntry.id),
            `${stage}: ${linkedNpc.name} initiative roll is preserved`);
          assert.equal(entry.currentAP, originalEntry.currentAP, `${stage}: ${linkedNpc.name} current turn AP is preserved`);
          assert.equal(entry.tempAC, originalEntry.tempAC, `${stage}: ${linkedNpc.name} temporary AC is preserved`);
          assert.equal(entry.hasActed, originalEntry.hasActed, `${stage}: ${linkedNpc.name} acted state is preserved`);
          assert.equal(entry.isActive, originalEntry.isActive, `${stage}: ${linkedNpc.name} active state is preserved`);
          if (expectChangedSheetValues) {
            assert.notEqual(entry.sequence, originalEntry.sequence,
              `${stage}: ${linkedNpc.name} changed worn Perception updates Sequence`);
            assert.notEqual(entry.armorClass, originalEntry.armorClass,
              `${stage}: ${linkedNpc.name} edited armor refreshes Armor Class`);
            assert.notEqual(entry.maxAP, originalEntry.maxAP,
              `${stage}: ${linkedNpc.name} edited armor refreshes maximum AP`);
          }
        }
        const firstEntry = state.initiativeEntries.find(candidate => candidate.id === initiativeEntry.id)!;
        const secondEntry = state.initiativeEntries.find(candidate => candidate.id === secondInitiativeEntry.id)!;
        assert.equal(firstEntry.isActive, true, `${stage}: first NPC remains the active turn`);
        assert.equal(firstEntry.hasActed, true, `${stage}: first NPC retains its acted state`);
        assert.equal(secondEntry.isActive, false, `${stage}: second NPC remains inactive`);
        assert.equal(secondEntry.hasActed, false, `${stage}: second NPC retains its unacted state`);
        assert.equal(state.activeEntryId, initiativeEntry.id, `${stage}: active initiative entry is preserved`);
        assert.equal(state.currentRound, 4, `${stage}: combat round is preserved`);
        assert.equal(state.combatActive, true, `${stage}: combat remains active`);
      };

      try {
        await mount();
        assertInitiativeEntries('initial state', false);
        const editedBodyArmor: Armor = {
          ...customBodyArmor,
          acBonus: customBodyArmor.acBonus + 2,
          effects: {
            special: { strength: 2, agility: 4, perception: 2 },
            skills: { sneak: -25 },
            gasResistance: 12,
            poisonResistance: 8,
            radiationResistance: 9,
            electricityResistance: 10,
          },
        };
        const editedHelmet: Armor = {
          ...customHelmet,
          effects: {
            special: { perception: 2, agility: 3 },
            skills: { sneak: -7 },
            gasResistance: 6,
            poisonResistance: 5,
            radiationResistance: 4,
            electricityResistance: 3,
          },
        };

        await act(async () => currentCampaign().updateCustomArmor(editedBodyArmor));
        assertResolvedEffects('after body armor edit', { strength: 2, perception: 3, agility: 5 }, -30, [19, 11, 13, 12]);
        assertInitiativeEntries('after body armor edit', true);
        await act(async () => currentCampaign().updateCustomArmor(editedHelmet));
        assertResolvedEffects('after helmet edit', { strength: 2, perception: 4, agility: 7 }, -32, [18, 13, 13, 13]);
        assertInitiativeEntries('after helmet edit', true);

        const savedState = JSON.parse(storage.get(STORAGE_KEY)!);
        assert.deepEqual(savedState.characters[0].special, savedBaseSpecial, 'saved base SPECIAL is not modified');
        assert.deepEqual(savedState.characters[0].skills, savedBaseSkills, 'saved base skills are not modified');
        assert.deepEqual(
          savedState.customArmor.find((armor: Armor) => armor.id === customBodyArmor.id)?.effects,
          editedBodyArmor.effects,
          'edited body armor effects are saved',
        );
        assert.deepEqual(
          savedState.customArmor.find((armor: Armor) => armor.id === customHelmet.id)?.effects,
          editedHelmet.effects,
          'edited helmet effects are saved',
        );

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        await mount();
        assert.deepEqual(currentCampaign().characters[0].special, savedBaseSpecial, 'reloaded base SPECIAL remains unchanged');
        assert.deepEqual(currentCampaign().characters[0].skills, savedBaseSkills, 'reloaded base skills remain unchanged');
        assertResolvedEffects('reloaded sheet', { strength: 2, perception: 4, agility: 7 }, -32, [18, 13, 13, 13]);
        assertInitiativeEntries('reloaded sheet', true);

        const entryBeforeRemoval = currentCampaign().initiativeEntries.find(
          candidate => candidate.id === initiativeEntry.id,
        )!;
        await act(async () => currentCampaign().deleteCustomArmor(customHelmet.id));
        assert.ok(!currentCampaign().customArmor.some(armor => armor.id === customHelmet.id),
          'the custom armor definition is removed');
        assert.equal(
          currentCampaign().characters.find(character => character.id === npc.id)?.equippedHelmetId,
          customHelmet.id,
          'the linked NPC still references the deleted armor',
        );
        assertResolvedEffects('after helmet removal', { strength: 2, perception: 2, agility: 4 }, -25, [12, 8, 9, 10]);
        assertInitiativeEntries('after helmet removal', true);
        const entryAfterRemoval = currentCampaign().initiativeEntries.find(
          candidate => candidate.id === initiativeEntry.id,
        )!;
        assert.notEqual(entryAfterRemoval.sequence, entryBeforeRemoval.sequence,
          'removing worn Perception effects refreshes initiative Sequence');
        assert.notEqual(entryAfterRemoval.armorClass, entryBeforeRemoval.armorClass,
          'removing worn armor refreshes initiative Armor Class');
        assert.notEqual(entryAfterRemoval.maxAP, entryBeforeRemoval.maxAP,
          'removing worn Agility effects refreshes initiative maximum AP');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('individual character transfer preserves worn custom armor through reload and combat', async () => {
      storage.clear();
      campaign = undefined;
      const customBodyArmor: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'robe')!,
        id: 'individual-transfer-worn-body',
        name: 'Transferred Worn Coat',
        dtNormal: 3.1,
        dtLaser: 4.2,
        dtFire: 5.3,
        dtPlasma: 6.4,
        dtExplosion: 7.5,
        drNormal: 31.2,
        drLaser: 32.3,
        drFire: 33.4,
        drPlasma: 34.5,
        drExplosion: 35.6,
        isCustom: true,
      };
      const customHelmet: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'metal_helmet')!,
        id: 'individual-transfer-worn-helmet',
        name: 'Transferred Worn Helmet',
        compatibleBodyArmorIds: [customBodyArmor.id],
        dtNormal: 8.1,
        dtLaser: 9.2,
        dtFire: 10.3,
        dtPlasma: 11.4,
        dtExplosion: 12.5,
        drNormal: 21.2,
        drLaser: 22.3,
        drFire: 23.4,
        drPlasma: 24.5,
        drExplosion: 25.6,
        isCustom: true,
      };
      const transferredCharacter: Character = {
        ...printedNpc,
        id: 'individual-transfer-worn-character',
        name: 'Transferred Armor Courier',
        type: 'pc',
        bestiaryTemplateId: undefined,
        usesDerivedArmorClass: true,
        manualDerivedStats: undefined,
        equippedBodyArmorId: customBodyArmor.id,
        equippedHelmetId: customHelmet.id,
        armorConditionStates: [
          { armorId: customBodyArmor.id, hitSegments: 34 },
          { armorId: customHelmet.id, hitSegments: 34 },
        ],
      };
      const parsed = parseIndividualFile(JSON.stringify(createCharacterBundle(
        transferredCharacter,
        [],
        [customBodyArmor, customHelmet],
      )));
      assert.ok(parsed.ok && parsed.kind === 'character',
        'the individual character export validates with both worn custom armor definitions');
      if (!parsed.ok || parsed.kind !== 'character') {
        throw new Error('Expected a valid individual character export');
      }
      assert.deepEqual(
        parsed.bundle.customArmor.map(armor => armor.id),
        [customBodyArmor.id, customHelmet.id],
        'the character file includes both equipped custom armor dependencies',
      );
      assert.deepEqual(parsed.bundle.character.armorConditionStates, transferredCharacter.armorConditionStates,
        'body and helmet wear remain separate in the character file');

      const readsBeforeImport = reads.length;
      let writesBeforeImport = writes.length;
      try {
        const destination = await mount();
        writesBeforeImport = writes.length;
        await act(async () => {
          destination.importIndividualCharacterBundle(parsed.bundle, 'keep', true);
        });
        await new Promise(resolve => setTimeout(resolve, 0));

        const saved = JSON.parse(storage.get(STORAGE_KEY)!) as {
          characters: Character[];
          customArmor: Armor[];
        };
        const savedCharacter = saved.characters.find(character => character.id === transferredCharacter.id);
        assert.ok(savedCharacter, 'individual import saves the transferred character');
        assert.deepEqual(saved.customArmor, [customBodyArmor, customHelmet],
          'the destination saves both linked custom armor definitions');
        assert.equal(savedCharacter.equippedBodyArmorId, customBodyArmor.id);
        assert.equal(savedCharacter.equippedHelmetId, customHelmet.id);
        assert.deepEqual(savedCharacter.armorConditionStates, transferredCharacter.armorConditionStates,
          'the saved character keeps independent wear on both pieces');
        const importWrites = writes.slice(writesBeforeImport);
        assert.deepEqual(importWrites.filter(key => key === STORAGE_KEY), [STORAGE_KEY],
          'the character transfer commits one saved campaign snapshot');
        assert.ok(importWrites.some(key => key.startsWith('@fallout_pnp_auto_backups_v1:')),
          'the character transfer also creates a local recovery snapshot');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const readsBeforeReload = reads.length;
        const reloaded = await mount();
        assert.deepEqual(reads.slice(readsBeforeReload), [STORAGE_KEY],
          'a fresh provider reload reads the destination campaign from storage');
        const reloadedCharacter = reloaded.characters.find(
          character => character.id === transferredCharacter.id,
        );
        assert.ok(reloadedCharacter, 'the imported character remains after provider reload');
        assert.deepEqual(
          reloaded.customArmor.map(armor => armor.id),
          [customBodyArmor.id, customHelmet.id],
          'both custom armor definitions remain after provider reload',
        );
        assert.equal(reloadedCharacter.equippedBodyArmorId, customBodyArmor.id);
        assert.equal(reloadedCharacter.equippedHelmetId, customHelmet.id);
        assert.equal(armorHits(reloadedCharacter.armorConditionStates, customBodyArmor.id), 34);
        assert.equal(armorHits(reloadedCharacter.armorConditionStates, customHelmet.id), 34);

        const resolved = sheet(reloadedCharacter, reloaded.customArmor);
        assert.deepEqual(
          [resolved.bodyArmor?.dtNormal, resolved.bodyArmor?.drNormal],
          [customBodyArmor.dtNormal * 0.8, customBodyArmor.drNormal * 0.8],
          'reloaded body armor resolves with fractional protection adjusted by its wear',
        );
        assert.deepEqual(
          [resolved.helmet?.dtNormal, resolved.helmet?.drNormal],
          [customHelmet.dtNormal * 0.8, customHelmet.drNormal * 0.8],
          'reloaded helmet resolves with its own fractional wear adjustment',
        );

        const wornProtection = computeCombinedProtection(resolved.bodyArmor, resolved.helmet, 'normal');
        const wornHit = resolveDamagePipeline({
          initialDiceDamage: 20,
          flatDamageBonus: 0,
          criticalMultiplier: 1,
          damageThreshold: wornProtection.dt,
          damageResistance: wornProtection.dr,
        });
        const pristineProtection = computeCombinedProtection(customBodyArmor, customHelmet, 'normal');
        const pristineHit = resolveDamagePipeline({
          initialDiceDamage: 20,
          flatDamageBonus: 0,
          criticalMultiplier: 1,
          damageThreshold: pristineProtection.dt,
          damageResistance: pristineProtection.dr,
        });
        assert.equal(wornHit.finalDamage, 6,
          'the combat hit applies both transferred fractional armor values');
        assert.equal(pristineHit.finalDamage, 4,
          'the same hit would deal less damage if the imported armor wear were lost');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        storage.set(STORAGE_KEY, persistedRaw);
        reads.splice(readsBeforeImport);
        writes.splice(writesBeforeImport);
      }
    });

    await t.test('portable campaign transfer preserves linked NPC custom armor wear, repairs, and fractional protection', async () => {
      storage.clear();
      campaign = undefined;
      const customBodyArmor: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'robe')!,
        id: 'transfer-worn-custom-body',
        name: 'Worn Transfer Coat',
        dtNormal: 3.1,
        dtLaser: 4.2,
        dtFire: 5.3,
        dtPlasma: 6.4,
        dtExplosion: 7.5,
        drNormal: 31.2,
        drLaser: 32.3,
        drFire: 33.4,
        drPlasma: 34.5,
        drExplosion: 35.6,
        isCustom: true,
      };
      const customHelmet: Armor = {
        ...BUILT_IN_ARMOR.find(armor => armor.id === 'metal_helmet')!,
        id: 'transfer-worn-custom-helmet',
        name: 'Worn Transfer Helmet',
        dtNormal: 8.1,
        dtLaser: 9.2,
        dtFire: 10.3,
        dtPlasma: 11.4,
        dtExplosion: 12.5,
        drNormal: 21.2,
        drLaser: 22.3,
        drFire: 23.4,
        drPlasma: 24.5,
        drExplosion: 25.6,
        isCustom: true,
      };
      const template: BestiaryTemplate = {
        ...legacyTemplate,
        id: 'transfer-worn-custom-armor-template',
        name: 'Custom-Armored Transfer NPC',
        equippedBodyArmorId: customBodyArmor.id,
        equippedHelmetId: customHelmet.id,
      };
      const wornNpc: Character = {
        ...spawnBestiaryTemplate(template, BUILT_IN_WEAPONS, template.name, 'transfer-worn-custom-armor-npc'),
        equippedBodyArmorId: customBodyArmor.id,
        equippedHelmetId: customHelmet.id,
        armorConditionStates: [
          { armorId: customBodyArmor.id, hitSegments: 34 },
          { armorId: customHelmet.id, hitSegments: 34 },
        ],
      };

      const assertArmorState = (
        state: Pick<ReturnType<typeof useApp>, 'characters' | 'customBestiaryTemplates' | 'customArmor'>,
        stage: string,
        expectedHits: number,
        protectionMultiplier: number,
      ) => {
        assert.equal(state.customArmor.length, 2, `${stage}: custom body and helmet armor are present`);
        const npc = state.characters.find(character => character.id === wornNpc.id);
        assert.ok(npc, `${stage}: linked NPC is present`);
        assert.equal(npc.bestiaryTemplateId, template.id, `${stage}: NPC remains linked to its custom template`);
        assert.equal(npc.equippedBodyArmorId, customBodyArmor.id, `${stage}: custom body armor remains equipped`);
        assert.equal(npc.equippedHelmetId, customHelmet.id, `${stage}: custom helmet remains equipped`);
        assert.equal(armorHits(npc.armorConditionStates, customBodyArmor.id), expectedHits,
          `${stage}: body armor wear is retained`);
        assert.equal(armorHits(npc.armorConditionStates, customHelmet.id), expectedHits,
          `${stage}: helmet wear is retained independently`);

        const resolved = sheet(npc, state.customArmor);
        const damageTypes = ['Normal', 'Laser', 'Fire', 'Plasma', 'Explosion'] as const;
        for (const [slot, resolvedArmor, original] of [
          ['body', resolved.bodyArmor, customBodyArmor],
          ['helmet', resolved.helmet, customHelmet],
        ] as const) {
          assert.ok(resolvedArmor, `${stage}: ${slot} armor resolves`);
          assert.deepEqual(
            damageTypes.map(type => resolvedArmor[`dt${type}`]),
            damageTypes.map(type => original[`dt${type}`] * protectionMultiplier),
            `${stage}: ${slot} DT reflects wear without rounding fractional protection`,
          );
          assert.deepEqual(
            damageTypes.map(type => resolvedArmor[`dr${type}`]),
            damageTypes.map(type => original[`dr${type}`] * protectionMultiplier),
            `${stage}: ${slot} DR reflects wear without rounding fractional protection`,
          );
        }
      };

      try {
        const empty = await mount();
        const exportedState = JSON.parse(empty.exportCampaign());
        const portableBundle = createCampaignBundle({
          ...exportedState,
          characters: [wornNpc],
          customBestiaryTemplates: [template],
          customArmor: [customBodyArmor, customHelmet],
          customWeapons: [],
          customAmmo: [],
          initiativeEntries: [],
        }, []);
        const portableImport = parseCampaignFile(JSON.stringify(portableBundle));
        assert.equal(portableImport.ok, true, 'worn custom armor campaign exports as a valid portable transfer');
        if (!portableImport.ok || portableImport.source !== 'portable') {
          throw new Error('Expected a valid portable campaign transfer');
        }

        const writesBeforeImport = writes.length;
        await act(async () => {
          assert.deepEqual(
            await empty.importCampaign(JSON.stringify(portableImport.bundle.state)),
            { ok: true },
            'portable campaign import succeeds',
          );
        });
        const importedCampaign = currentCampaign();
        assertArmorState(importedCampaign, 'imported campaign', 34, 0.8);
        assert.deepEqual(writes.slice(writesBeforeImport), [STORAGE_KEY], 'imported wear is saved back');
        assertArmorState(JSON.parse(storage.get(STORAGE_KEY)!), 'saved imported campaign', 34, 0.8);

        const importedNpc = importedCampaign.characters.find(character => character.id === wornNpc.id)!;
        const repairedNpc: Character = {
          ...importedNpc,
          armorConditionStates: setArmorHits(
            setArmorHits(importedNpc.armorConditionStates, customBodyArmor.id,
              armorHits(importedNpc.armorConditionStates, customBodyArmor.id) - 10),
            customHelmet.id,
            armorHits(importedNpc.armorConditionStates, customHelmet.id) - 10,
          ),
        };
        await act(async () => importedCampaign.updateCharacter(repairedNpc));
        const repairedCampaign = currentCampaign();
        assertArmorState(repairedCampaign, 'after successful two-box repairs', 24, 0.95);
        assertArmorState(JSON.parse(storage.get(STORAGE_KEY)!), 'saved repaired campaign', 24, 0.95);

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const readsBeforeReload = reads.length;
        const reloadedCampaign = await mount();
        assertArmorState(reloadedCampaign, 'fresh provider reload', 24, 0.95);
        assert.deepEqual(reads.slice(readsBeforeReload), [STORAGE_KEY],
          'fresh provider reload reads the repaired campaign from storage');
        const reloadedNpc = reloadedCampaign.characters.find(character => character.id === wornNpc.id)!;
        const reloadedSheet = sheet(reloadedNpc, reloadedCampaign.customArmor);
        assert.deepEqual(
          [reloadedSheet.bodyArmor?.dtNormal, reloadedSheet.bodyArmor?.drNormal],
          [customBodyArmor.dtNormal * 0.95, customBodyArmor.drNormal * 0.95],
          'body armor contributes its own fractional worn normal DT and DR after reload',
        );
        assert.deepEqual(
          [reloadedSheet.helmet?.dtNormal, reloadedSheet.helmet?.drNormal],
          [customHelmet.dtNormal * 0.95, customHelmet.drNormal * 0.95],
          'separate helmet contributes its own fractional worn normal DT and DR after reload',
        );
        const combatProtection = computeCombinedProtection(
          reloadedSheet.bodyArmor,
          reloadedSheet.helmet,
          'normal',
        );
        assert.ok(Math.abs(combatProtection.dt - 10.64) < 1e-9
          && Math.abs(combatProtection.dr - 49.78) < 1e-9,
        'combat combines the separately worn body and helmet protection values');
        const wornHit = resolveDamagePipeline({
          initialDiceDamage: 20,
          flatDamageBonus: 0,
          criticalMultiplier: 1,
          damageThreshold: combatProtection.dt,
          damageResistance: combatProtection.dr,
        });
        assert.ok(Math.abs(wornHit.afterDamageThreshold - 9.36) < 1e-9,
          'combat applies the combined fractional DT before resistance');
        assert.equal(wornHit.finalDamage, 5,
          'a combat hit uses the reloaded fractional protection instead of pristine armor values');
        const wornEnergyProtection = computeCombinedProtection(
          reloadedSheet.bodyArmor,
          reloadedSheet.helmet,
          'laser',
        );
        assert.ok(Math.abs(wornEnergyProtection.dt - 12.73) < 1e-9
          && Math.abs(wornEnergyProtection.dr - 51.87) < 1e-9,
        'energy combat combines the reloaded fractional Laser protection from both worn armor pieces');
        const wornEnergyHit = resolveDamagePipeline({
          initialDiceDamage: 100,
          flatDamageBonus: 0,
          criticalMultiplier: 1,
          damageThreshold: wornEnergyProtection.dt,
          damageResistance: wornEnergyProtection.dr,
        });
        assert.ok(Math.abs(wornEnergyHit.afterDamageThreshold - 87.27) < 1e-9,
          'energy combat applies the combined fractional Laser DT before resistance');
        assert.equal(wornEnergyHit.finalDamage, 42,
          'an energy hit uses reloaded worn Laser protection instead of Normal protection or pristine armor');
        const pristineProtection = computeCombinedProtection(customBodyArmor, customHelmet, 'normal');
        assert.equal(
          resolveDamagePipeline({
            initialDiceDamage: 20,
            flatDamageBonus: 0,
            criticalMultiplier: 1,
            damageThreshold: pristineProtection.dt,
            damageResistance: pristineProtection.dr,
          }).finalDamage,
          4,
          'the same hit would deal less damage if combat silently used pristine armor',
        );
        const pristineEnergyProtection = computeCombinedProtection(customBodyArmor, customHelmet, 'laser');
        assert.equal(
          resolveDamagePipeline({
            initialDiceDamage: 100,
            flatDamageBonus: 0,
            criticalMultiplier: 1,
            damageThreshold: pristineEnergyProtection.dt,
            damageResistance: pristineEnergyProtection.dr,
          }).finalDamage,
          39,
          'the same energy hit would deal less damage if combat silently used pristine armor',
        );
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('importCampaign rejects malformed campaign status catalogs without replacing a populated campaign', async () => {
      storage.clear();
      campaign = undefined;

      const validStatus: CampaignStatusDefinition = {
        id: 'custom-status-import-check',
        name: 'Verified Status',
        description: 'A valid campaign status.',
      };
      const duplicateStatus = { ...validStatus };
      const invalidCatalogs: Array<[string, CampaignStatusDefinition[]]> = [
        ['duplicate custom status IDs', [validStatus, duplicateStatus]],
        ['blank status name', [{ ...validStatus, name: '   ' }]],
        ['non-string status name', [{ ...validStatus, name: 7 } as unknown as CampaignStatusDefinition]],
        ['non-string status description', [
          { ...validStatus, description: 7 } as unknown as CampaignStatusDefinition,
        ]],
        ['reserved built-in status ID', [{ ...validStatus, id: 'drunk' }]],
        ['non-boolean retired flag', [
          { ...validStatus, retired: 'yes' } as unknown as CampaignStatusDefinition,
        ]],
      ];

      try {
        const empty = await mount();
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(raw), { ok: true }, 'populated campaign import accepted');
        });
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };
        const liveBefore = current().exportCampaign();
        const storedBefore = storage.get(STORAGE_KEY);
        assert.ok(storedBefore, 'populated campaign saved');
        const writesBefore = writes.length;

        for (const [label, campaignStatuses] of invalidCatalogs) {
          const invalidState = {
            ...fixture,
            campaignStatuses,
            currentRound: 1,
            combatActive: false,
            activeEntryId: null,
          };
          const portableFile = createCampaignBundle(invalidState, []);
          assert.equal(parseCampaignFile(JSON.stringify(portableFile)).ok, false,
            `${label} is rejected by the portable campaign parser`);

          await act(async () => {
            assert.deepEqual(
              await current().importCampaign(JSON.stringify(invalidState)),
              { ok: false, message: 'This campaign file contains invalid data.' },
              `${label} is rejected by campaign import`,
            );
          });
          assert.equal(current().exportCampaign(), liveBefore, `${label} leaves live campaign unchanged`);
          assert.equal(storage.get(STORAGE_KEY), storedBefore, `${label} leaves saved campaign unchanged`);
          assert.equal(writes.length, writesBefore, `${label} does not trigger a replacement save`);
        }

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        assert.equal((await mount()).exportCampaign(), liveBefore,
          'the original campaign remains active after failed status validations and reload');
        assert.equal(storage.get(STORAGE_KEY), storedBefore,
          'the original campaign remains persisted after failed status validations and reload');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('importCampaign rejects malformed records and collection shapes without replacing a populated campaign', async () => {
      storage.clear();
      campaign = undefined;

      try {
        const empty = await mount();
        assert.equal(empty.loaded, true);
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(raw), { ok: true }, 'populated campaign import accepted');
        });
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };
        assert.equal(current().characters.length, 3);
        assert.equal(current().customBestiaryTemplates.length, 1);

        const liveBefore = current().exportCampaign();
        const storedBefore = storage.get(STORAGE_KEY);
        assert.ok(storedBefore, 'populated campaign saved');
        const writesBefore = writes.length;

        const malformedCharacter = { ...legacyNpc, conditions: {} };
        const incompleteCharacter = { id: 'incomplete-character', name: 'Incomplete Character' };
        const validVehicle = { ...BUILT_IN_VEHICLES[0], id: 'malformed-import-test-vehicle', isCustom: true };
        for (const [label, invalidJson, expectedMessage] of [
          ['malformed JSON', '{', 'This file is not valid JSON.'],
          ['missing characters array', JSON.stringify({
            customBestiaryTemplates: [],
            customWeapons: [],
            customArmor: [],
            customAmmo: [],
            initiativeEntries: [],
          }), 'This file is missing required campaign data.'],
          ['null character record', JSON.stringify({ ...fixture, characters: [null] }), 'This campaign file contains invalid data.'],
          ['incomplete character record', JSON.stringify({ ...fixture, characters: [incompleteCharacter] }), 'This campaign file contains invalid data.'],
          ['malformed character collection', JSON.stringify({ ...fixture, characters: [malformedCharacter] }), 'This campaign file contains invalid data.'],
          ['malformed top-level collection', JSON.stringify({ ...fixture, customWeapons: {} }), 'This campaign file contains invalid data.'],
          ['non-record collection entry', JSON.stringify({ ...fixture, customArmor: [null] }), 'This campaign file contains invalid data.'],
          ['malformed vehicle enhancements', JSON.stringify({
            ...fixture,
            customVehicles: [{ ...validVehicle, enhancements: { boost: true } }],
          }), 'This campaign file contains invalid data.'],
          ['malformed vehicle performance', JSON.stringify({
            ...fixture,
            customVehicles: [{ ...validVehicle, accelerationKphPerRound: { value: 20 } }],
          }), 'This campaign file contains invalid data.'],
        ] as const) {
          await act(async () => {
            assert.deepEqual(
              await current().importCampaign(invalidJson),
              { ok: false, message: expectedMessage },
              `${label} rejected with a safe explanation`,
            );
          });
          assert.equal(current().exportCampaign(), liveBefore, `${label} leaves live campaign unchanged`);
          assert.equal(storage.get(STORAGE_KEY), storedBefore, `${label} leaves saved campaign unchanged`);
          assert.equal(writes.length, writesBefore, `${label} does not trigger a replacement save`);
        }

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        assert.equal((await mount()).exportCampaign(), liveBefore,
          'the original recognizable campaign remains active after failed validations and reload');
        assert.equal(storage.get(STORAGE_KEY), storedBefore,
          'the original campaign remains persisted after failed validations and reload');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('importCampaign keeps the current and saved campaign when its write fails', async () => {
      storage.clear();
      campaign = undefined;

      try {
        const empty = await mount();
        assert.equal(empty.loaded, true);
        const previousPortraitUri = 'file:///previous-campaign-portrait.png';
        const previousCharacter = { ...legacyNpc, portrait: previousPortraitUri };
        const usablePortraitFiles = new Set([previousPortraitUri]);
        const existingCampaign = JSON.stringify({ ...fixture, characters: [previousCharacter] });
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(existingCampaign), { ok: true }, 'existing campaign accepted');
        });
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };

        const liveBefore = current().exportCampaign();
        const storedBefore = storage.get(STORAGE_KEY);
        assert.ok(storedBefore, 'existing campaign persisted before replacement');
        const writesBefore = writes.length;
        const importedPortrait = portraitAsset(printedNpc.id, 'image/png', 'AQID');
        assert.ok(importedPortrait, 'the replacement bundle includes a valid portrait asset');
        const replacementBundle = createCampaignBundle(
          {
            ...fixture,
            characters: [printedNpc],
            currentRound: 0,
            combatActive: false,
            activeEntryId: null,
          },
          [importedPortrait],
        );
        const importedPortraitUri = 'file:///campaign-import/portrait.png';
        let failed: Awaited<ReturnType<typeof restoreAndCommitCampaign>> | undefined;
        rejectNextWrite = true;
        await act(async () => {
          failed = await restoreAndCommitCampaign(
            replacementBundle,
            async () => {
              usablePortraitFiles.add(importedPortraitUri);
              return importedPortraitUri;
            },
            state => current().importCampaign(JSON.stringify(state)),
            () => usablePortraitFiles.delete(importedPortraitUri),
            () => ({
              ok: false,
              message: 'Campaign portraits could not be restored. Your current campaign was kept.',
            }),
          );
        });
        assert.ok(failed, 'portrait restoration and replacement save completed');
        assert.equal(failed.restoration.restored, 1, 'the replacement portrait is restored before saving');
        assert.deepEqual(failed.result, {
          ok: false,
          message: 'Campaign could not be saved. Your current campaign was kept.',
        }, 'the simulated replacement write fails');
        assert.equal(current().campaignSaveSucceeded, false, 'a failed import write does not show a successful-save confirmation');
        assert.equal(current().campaignSaveError, true, 'a failed import write exposes the unsaved-campaign warning');
        assert.equal(usablePortraitFiles.has(importedPortraitUri), false, 'the failed import removes its newly restored portrait');
        assert.equal(usablePortraitFiles.has(previousPortraitUri), true, 'the previous campaign portrait remains usable');

        assert.equal(current().exportCampaign(), liveBefore, 'failed import leaves live campaign unchanged');
        assert.equal(JSON.parse(current().exportCampaign()).characters[0].portrait, previousPortraitUri,
          'the previous campaign still references its portrait');
        assert.equal(storage.get(STORAGE_KEY), storedBefore, 'failed import leaves saved campaign unchanged');
        assert.equal(writes.length, writesBefore + 1, 'the import attempts one write and does not schedule another');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloaded = await mount();
        assert.equal(reloaded.exportCampaign(), liveBefore, 'the prior saved campaign still reloads');
        assert.equal(JSON.parse(reloaded.exportCampaign()).characters[0].portrait, previousPortraitUri,
          'the reloaded campaign still references the usable previous portrait');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('successfully imported campaign portraits remain readable after reload', async () => {
      storage.clear();
      campaign = undefined;

      try {
        const empty = await mount();
        assert.equal(empty.loaded, true);
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };
        const importedCharacter = {
          ...printedNpc,
          id: 'portable-portrait-character',
          name: 'Portable Portrait Character',
        };
        const asset = portraitAsset(importedCharacter.id, 'image/png', 'AQID');
        assert.ok(asset, 'the portable campaign contains a valid embedded portrait');
        const bundle = createCampaignBundle({
          ...fixture,
          campaignName: 'Portable portrait campaign',
          currentRound: 0,
          combatActive: false,
          activeEntryId: null,
          characters: [importedCharacter],
        }, [asset]);
        const parsed = parseCampaignFile(JSON.stringify(bundle));
        assert.ok(parsed.ok && parsed.source === 'portable', 'the portable campaign parses successfully');
        if (!parsed.ok || parsed.source !== 'portable') return;

        const restoredPortraitUri = 'file:///campaign-import/portable-portrait-character.png';
        const portraitFiles = new Map<string, string>();
        const writesBeforeImport = writes.length;
        let outcome: Awaited<ReturnType<typeof restoreAndCommitCampaign>> | undefined;
        await act(async () => {
          outcome = await restoreAndCommitCampaign(
            parsed.bundle,
            async restoredAsset => {
              assert.equal(restoredAsset.kind, 'character-portrait');
              portraitFiles.set(restoredPortraitUri, restoredAsset.base64);
              return restoredPortraitUri;
            },
            importedState => current().importCampaign(JSON.stringify(importedState)),
            () => portraitFiles.clear(),
            failures => ({
              ok: false,
              message: campaignPortraitRestoreFailureMessage(failures),
            }),
          );
        });

        assert.ok(outcome, 'portrait restoration and campaign import complete');
        assert.equal(outcome.restoration.restored, 1);
        assert.equal(outcome.restoration.failed, 0);
        assert.deepEqual(outcome.result, { ok: true }, 'the imported campaign saves successfully');
        assert.equal(writes.length, writesBeforeImport + 1, 'the import writes the campaign once');
        assert.equal(
          current().characters.find(character => character.id === importedCharacter.id)?.portrait,
          restoredPortraitUri,
          'the active campaign references the restored portrait',
        );
        assert.equal(portraitFiles.get(restoredPortraitUri), asset.base64,
          'the restored portrait file remains available after a successful commit');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloaded = await mount();
        const reloadedCharacter = reloaded.characters.find(character => character.id === importedCharacter.id);
        assert.equal(reloadedCharacter?.portrait, restoredPortraitUri,
          'a fresh provider reload still references the restored portrait');
        assert.equal(portraitFiles.get(reloadedCharacter!.portrait!), asset.base64,
          'the reloaded portrait URI still resolves to the restored file contents');

        const exportedAsset = await readPortablePortraitAsset(
          reloadedCharacter!.id,
          reloadedCharacter!.portrait,
          portraitAsset,
          async uri => {
            const base64 = portraitFiles.get(uri);
            return base64 ? { mimeType: 'image/png', base64 } : null;
          },
        );
        assert.ok(exportedAsset, 'the remounted campaign can read the restored local portrait for export');
        assert.equal(exportedAsset.base64, asset.base64,
          'the later export reads the portrait bytes originally imported');
        const exportedAgain = createCampaignBundle(
          JSON.parse(reloaded.exportCampaign()) as CampaignStateSnapshot,
          [exportedAsset],
        );
        assert.deepEqual(exportedAgain.assets, [asset],
          'the later portable campaign bundle embeds the restored portrait with its original image data');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('successfully imported custom vehicle portraits remain readable after reload', async () => {
      storage.clear();
      campaign = undefined;

      try {
        const empty = await mount();
        assert.equal(empty.loaded, true);
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };
        const importedVehicle: VehicleProfile = {
          ...vehicleSpawn.vehicle!,
          id: 'portable-portrait-vehicle',
          name: 'Portable Portrait Vehicle',
          isCustom: true,
        };
        const asset = vehiclePortraitAsset(importedVehicle.id, 'image/png', 'AQID');
        assert.ok(asset, 'the portable campaign contains a valid embedded vehicle portrait');
        const bundle = createCampaignBundle({
          ...fixture,
          campaignName: 'Portable vehicle portrait campaign',
          currentRound: 0,
          combatActive: false,
          activeEntryId: null,
          customVehicles: [importedVehicle],
        }, [asset]);
        const parsed = parseCampaignFile(JSON.stringify(bundle));
        assert.ok(parsed.ok && parsed.source === 'portable', 'the portable campaign parses successfully');
        if (!parsed.ok || parsed.source !== 'portable') return;

        const restoredPortraitUri = 'file:///campaign-import/portable-portrait-vehicle.png';
        const portraitFiles = new Map<string, string>();
        const writesBeforeImport = writes.length;
        let outcome: Awaited<ReturnType<typeof restoreAndCommitCampaign>> | undefined;
        await act(async () => {
          outcome = await restoreAndCommitCampaign(
            parsed.bundle,
            async restoredAsset => {
              assert.equal(restoredAsset.kind, 'vehicle-portrait');
              portraitFiles.set(restoredPortraitUri, restoredAsset.base64);
              return restoredPortraitUri;
            },
            importedState => current().importCampaign(JSON.stringify(importedState)),
            () => portraitFiles.clear(),
            failures => ({
              ok: false,
              message: campaignPortraitRestoreFailureMessage(failures),
            }),
          );
        });

        assert.ok(outcome, 'vehicle portrait restoration and campaign import complete');
        assert.equal(outcome.restoration.restored, 1);
        assert.equal(outcome.restoration.failed, 0);
        assert.deepEqual(outcome.result, { ok: true }, 'the imported campaign saves successfully');
        assert.equal(writes.length, writesBeforeImport + 1, 'the import writes the campaign once');
        assert.equal(
          current().customVehicles?.find(vehicle => vehicle.id === importedVehicle.id)?.portrait,
          restoredPortraitUri,
          'the active campaign references the restored vehicle portrait',
        );
        assert.equal(
          JSON.parse(storage.get(STORAGE_KEY)!).customVehicles[0].portrait,
          restoredPortraitUri,
          'the saved campaign contains the restored vehicle portrait reference',
        );
        assert.equal(portraitFiles.get(restoredPortraitUri), asset.base64,
          'the restored portrait file remains available after a successful commit');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const readsBeforeReload = reads.length;
        const reloaded = await mount();
        const reloadedVehicle = reloaded.customVehicles?.find(vehicle => vehicle.id === importedVehicle.id);
        assert.deepEqual(reads.slice(readsBeforeReload), [STORAGE_KEY],
          'a fresh provider reads the imported campaign save');
        assert.equal(reloadedVehicle?.portrait, restoredPortraitUri,
          'a fresh provider reload still references the restored vehicle portrait');
        assert.equal(portraitFiles.get(reloadedVehicle!.portrait!), asset.base64,
          'the reloaded vehicle portrait URI still resolves to the restored file contents');

        const exportedAsset = await readPortablePortraitAsset(
          reloadedVehicle!.id,
          reloadedVehicle!.portrait,
          vehiclePortraitAsset,
          async uri => {
            const base64 = portraitFiles.get(uri);
            return base64 ? { mimeType: 'image/png', base64 } : null;
          },
        );
        assert.ok(exportedAsset, 'the remounted campaign can read the vehicle portrait for export');
        assert.equal(exportedAsset.base64, asset.base64,
          'the later export reads the vehicle portrait bytes originally imported');
        const exportedAgain = createCampaignBundle(
          JSON.parse(reloaded.exportCampaign()) as CampaignStateSnapshot,
          [exportedAsset],
        );
        assert.deepEqual(exportedAgain.assets, [asset],
          'the later portable campaign bundle embeds the original vehicle picture');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('campaign portrait restoration failure keeps the current and saved campaign after reload', async () => {
      storage.clear();
      campaign = undefined;

      try {
        const empty = await mount();
        assert.equal(empty.loaded, true);
        const previousPortraitUri = 'file:///previous-campaign-portrait.png';
        const previousCharacter = { ...legacyNpc, portrait: previousPortraitUri };
        const existingCampaign = JSON.stringify({
          ...fixture,
          campaignName: 'Recognizable campaign',
          characters: [previousCharacter],
          hardcoreRadiationRules: true,
        });
        await act(async () => {
          assert.deepEqual(await empty.importCampaign(existingCampaign), { ok: true },
            'the recognizable campaign is persisted before attempting the replacement');
        });
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };
        const liveBefore = current().exportCampaign();
        const storedBefore = storage.get(STORAGE_KEY);
        assert.ok(storedBefore, 'the recognizable campaign is saved');
        const writesBefore = writes.length;
        const firstAsset = portraitAsset(printedNpc.id, 'image/png', 'AQID')!;
        const secondAsset = portraitAsset('second-imported-character', 'image/png', 'BAUG')!;
        const replacementBundle = createCampaignBundle({
          ...fixture,
          currentRound: 1,
          combatActive: false,
          activeEntryId: null,
          characters: [
            printedNpc,
            { ...printedNpc, id: 'second-imported-character', name: 'Second Imported Character' },
          ],
        }, [firstAsset, secondAsset]);
        const createdPortraits = new Set<string>();

        let failed: Awaited<ReturnType<typeof restoreAndCommitCampaign>> | undefined;
        await act(async () => {
          failed = await restoreAndCommitCampaign(
            replacementBundle,
            async asset => {
              const ownerId = asset.kind === 'character-portrait' ? asset.characterId : asset.vehicleId;
              if (ownerId === 'second-imported-character') {
                throw new Error('simulated portrait restoration failure');
              }
              const uri = `file:///campaign-import/${ownerId}.png`;
              createdPortraits.add(uri);
              return uri;
            },
            importedState => current().importCampaign(JSON.stringify(importedState)),
            () => createdPortraits.clear(),
            failures => ({
              ok: false,
              message: campaignPortraitRestoreFailureMessage(failures),
            }),
          );
        });

        assert.ok(failed, 'the failed asset restoration returns an import failure');
        assert.equal(failed.restoration.restored, 1);
        assert.equal(failed.restoration.failed, 1);
        assert.deepEqual(failed.result, {
          ok: false,
          message: '1 campaign portrait could not be restored:\n• Character: Second Imported Character\nThe current campaign was kept.',
        });
        assert.equal(createdPortraits.size, 0, 'partially restored assets are removed');
        assert.equal(current().exportCampaign(), liveBefore, 'the current campaign remains unchanged');
        assert.equal(storage.get(STORAGE_KEY), storedBefore, 'the failed import does not replace persisted data');
        assert.equal(writes.length, writesBefore, 'no partial campaign save is attempted');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloaded = await mount();
        assert.equal(reloaded.exportCampaign(), liveBefore,
          'the original campaign remains active after reload');
        assert.equal(storage.get(STORAGE_KEY), storedBefore,
          'the original campaign remains persisted after reload');
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    await t.test('saved campaign loads when a vehicle portrait cannot be restored', async () => {
      storage.clear();
      campaign = undefined;

      try {
        const empty = await mount();
        assert.equal(empty.loaded, true);
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };
        const originalCampaign = current().exportCampaign();
        const restoredCharacter = { ...printedNpc, id: 'restored-portrait', name: 'Restored Portrait' };
        const restoredVehicle = {
          ...vehicleSpawn.vehicle!,
          id: 'restored-vehicle-portrait',
          name: 'Restored Vehicle',
          isCustom: true,
        };
        const missingVehicle = {
          ...vehicleSpawn.vehicle!,
          id: 'missing-vehicle-portrait',
          name: 'Missing Vehicle',
          isCustom: true,
        };
        const assets = [
          portraitAsset(restoredCharacter.id, 'image/png', 'AQID')!,
          vehiclePortraitAsset(missingVehicle.id, 'image/png', 'BwgJ')!,
          vehiclePortraitAsset(restoredVehicle.id, 'image/png', 'CgsM')!,
        ];
        const bundle = createCampaignBundle({
          ...fixture,
          campaignName: 'Partially restored campaign',
          currentRound: 0,
          combatActive: false,
          activeEntryId: null,
          characters: [restoredCharacter],
          customVehicles: [restoredVehicle, missingVehicle],
        }, assets);
        const createdPortraits = new Set<string>();

        let outcome: Awaited<ReturnType<typeof restoreAndCommitCampaign>> | undefined;
        await act(async () => {
          outcome = await restoreAndCommitCampaign(
            bundle,
            async asset => {
              const ownerId = asset.kind === 'character-portrait' ? asset.characterId : asset.vehicleId;
              if (ownerId === missingVehicle.id) {
                throw new Error('simulated portrait restoration failure');
              }
              const uri = `file:///campaign-import/${ownerId}.png`;
              createdPortraits.add(uri);
              return uri;
            },
            state => current().importCampaign(JSON.stringify(state)),
            () => createdPortraits.clear(),
            failures => ({
              ok: false,
              message: campaignPortraitRestoreFailureMessage(failures),
            }),
            undefined,
            { allowPartialRestore: true },
          );
        });

        assert.ok(outcome, 'portrait restoration completes the saved-campaign load');
        assert.equal(outcome.restoration.restored, 2);
        assert.equal(outcome.restoration.failed, 1);
        assert.deepEqual(outcome.restoration.failures, [
          { kind: 'vehicle', name: 'Missing Vehicle' },
        ], 'the restore result identifies the failed vehicle portrait');
        assert.deepEqual(outcome.result, { ok: true }, 'a missing vehicle portrait does not block the campaign load');
        assert.equal(current().campaignName, 'Partially restored campaign',
          'the saved campaign replaces the active campaign');
        assert.equal(current().characters[0]?.portrait, 'file:///campaign-import/restored-portrait.png',
          'a successfully restored character portrait remains on the loaded campaign');
        assert.equal(
          current().customVehicles?.find(vehicle => vehicle.id === restoredVehicle.id)?.portrait,
          'file:///campaign-import/restored-vehicle-portrait.png',
          'a successfully restored vehicle portrait remains on the loaded campaign',
        );
        assert.equal(
          current().customVehicles?.find(vehicle => vehicle.id === missingVehicle.id)?.portrait,
          undefined,
          'the vehicle whose portrait failed still loads without a broken local URI',
        );
        assert.equal(createdPortraits.size, 2, 'successfully restored portrait files remain available');
        assert.notEqual(current().exportCampaign(), originalCampaign,
          'the loaded campaign is committed instead of leaving the old campaign active');

        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
        const reloaded = await mount();
        assert.equal(reloaded.campaignName, 'Partially restored campaign',
          'the partially restored saved campaign remains persisted after reload');
        assert.equal(
          reloaded.customVehicles?.find(vehicle => vehicle.id === restoredVehicle.id)?.portrait,
          'file:///campaign-import/restored-vehicle-portrait.png',
          'successfully restored vehicle portraits remain available after reload',
        );
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
      }
    });

    for (const hasStat of [false, true]) {
      for (const outcome of [
        'success', 'failure', 'cancel',
        'healer unconscious', 'target conscious', 'healer removed', 'target removed',
      ] as const) {
        for (const roundAdvance of ['nextTurn', 'nextRound'] as const) {
          const invalidOutcome = !['success', 'failure', 'cancel'].includes(outcome);
          const invalidateBeforeReady = invalidOutcome && roundAdvance === 'nextTurn';
          await t.test(`${hasStat ? 'Stat!' : 'ordinary'} delayed healer: reload, ${roundAdvance}, reload, ${outcome}${invalidOutcome ? (invalidateBeforeReady ? ' before ready' : ' after ready') : ''}`, async () => {
            storage.clear();
            campaign = undefined;
            await mount();
            const current = () => {
              assert.ok(campaign);
              return campaign;
            };
            const healer: Character = {
              ...spawnBestiaryTemplate(legacyTemplate, BUILT_IN_WEAPONS, 'Healer', 'healer'),
              race: 'human',
              bestiaryTemplateId: undefined,
              naturalProtection: undefined,
              manualDerivedStats: undefined,
              special: {
                strength: 5, perception: 5, endurance: 5, charisma: 5,
                intelligence: 5, agility: 5, luck: 5,
              },
              skills: { ...legacyTemplate.skills, firstAid: 50 },
              perks: hasStat ? [{ perkId: 'stat', rank: 1 }] : [],
              currentHp: 20, maxHp: 20, currentAP: 7, maxAP: 7,
              tempAC: 0, isKnockedOut: false, knockOutRoundsLeft: 0,
            };
            const other: Character = { ...healer, id: 'other', name: 'Other', perks: [] };
            const target: Character = {
              ...other, id: 'target', name: 'Fallen', currentHp: 0,
              currentAP: 0, position: 'prone', isKnockedOut: true, knockOutRoundsLeft: 10,
            };
            const characters = [other, healer, target];
            const entries: InitiativeEntry[] = characters.map((character, index) => ({
              id: `entry-${character.id}`, characterId: character.id, name: character.name,
              initiative: 30 - index * 10, sequence: 10,
              currentAP: character.currentAP, maxAP: 7,
              currentHp: character.currentHp, maxHp: character.maxHp,
              armorClass: 36, tempAC: 0, position: character.position,
              hasActed: false, isActive: false,
            }));
            const change = async (operation: () => unknown) => {
              await act(async () => { operation(); });
            };
            const actor = () => current().characters.find(c => c.id === healer.id)!;
            const fallen = () => current().characters.find(c => c.id === target.id)!;
            const actorEntry = () => current().initiativeEntries.find(e => e.characterId === healer.id)!;
            const targetEntry = () => current().initiativeEntries.find(e => e.characterId === target.id)!;
            const stored = () => JSON.parse(storage.get(STORAGE_KEY)!);
            const reload = async () => {
              const before = JSON.parse(current().exportCampaign());
              const readsBefore = reads.length;
              await change(() => renderer!.unmount());
              renderer = undefined;
              campaign = undefined;
              await mount();
              assert.equal(reads.length, readsBefore + 1);
              assert.deepEqual(current().pendingCombatSkillActions, before.pendingCombatSkillActions);
              assert.equal(current().currentRound, before.currentRound);
              assert.equal(current().activeEntryId, before.activeEntryId);
              assert.equal(current().combatActive, true);
            };
            const assertActor = (ap: number, suppressed: boolean) => {
              assert.equal(actor().currentAP, ap, 'character AP');
              assert.equal(actorEntry().currentAP, ap, 'initiative AP');
              assert.equal(!!actor().combatDefenseSuppressed, suppressed);
              assert.equal(actorEntry().armorClass, suppressed ? 31 : 36, 'armor-only vs Agility + armor');
              assert.equal(stored().characters.find((c: Character) => c.id === healer.id).currentAP, ap);
              assert.equal(stored().initiativeEntries.find((e: InitiativeEntry) => e.characterId === healer.id).currentAP, ap);
            };
            const assertUnconscious = () => {
              assert.equal(fallen().isKnockedOut, true);
              assert.equal(fallen().currentHp, 0);
              assert.equal(fallen().currentAP, 0);
              assert.equal(fallen().position, 'prone');
              assert.equal(fallen().revivedNoAPUntilRound, undefined);
              assert.equal(targetEntry().currentHp, 0);
              assert.equal(targetEntry().currentAP, 0);
            };
            const verifyInvalidation = async (actionId: string) => {
              const apBefore = actor().currentAP;
              const removedId = outcome === 'healer removed' ? healer.id
                : outcome === 'target removed' ? target.id : undefined;
              await change(() => {
                if (removedId) current().removeInitiativeEntry(`entry-${removedId}`);
                else if (outcome === 'healer unconscious') current().setKnockedOut(healer.id, 10);
                else {
                  // Independent recovery, not the pending Heal Fallen outcome.
                  current().healCharacter(target.id, 4);
                  current().setKnockedOut(target.id, 0);
                }
              });
              const expectedAP = outcome === 'healer unconscious' ? 0 : apBefore;
              const assertAP = (ap: number) => {
                assert.equal(actor().currentAP, ap, 'invalidation never refunds or charges AP');
                const entry = current().initiativeEntries.find(e => e.characterId === healer.id);
                if (entry) assert.equal(entry.currentAP, ap, 'initiative AP matches');
                assert.equal(stored().characters.find((c: Character) => c.id === healer.id).currentAP, ap);
              };
              const assertTarget = () => {
                assert.equal(fallen().currentHp, outcome === 'target conscious' ? 4 : 0);
                assert.equal(fallen().isKnockedOut, outcome !== 'target conscious');
                assert.equal(fallen().revivedNoAPUntilRound, undefined, 'invalid healing never applies a revival lock');
                assert.equal(fallen().position, 'prone');
                assert.equal(fallen().currentAP, 0);
              };
              assertAP(expectedAP);
              assertTarget();
              if (removedId) {
                assert.ok(current().characters.some(c => c.id === removedId), 'combat removal retains character');
                assert.equal(current().initiativeEntries.some(e => e.characterId === removedId), false);
                assert.deepEqual(current().pendingCombatSkillActions, []);
                assert.equal(actor().combatDefenseSuppressed, false);
              } else {
                assert.equal(current().pendingCombatSkillActions.length, 1);
              }
              // Compare persisted values: JSON intentionally drops undefined optional fields.
              const characterSnapshot = () => JSON.parse(JSON.stringify(current().characters));
              const invalidatedCharacters = characterSnapshot();
              const invalidatedEntries = structuredClone(current().initiativeEntries);
              await reload();
              assert.deepEqual(characterSnapshot(), invalidatedCharacters);
              assert.deepEqual(current().initiativeEntries, invalidatedEntries);
              assertAP(expectedAP);
              assertTarget();

              if (invalidateBeforeReady && !removedId) {
                await change(() => current().completeHealFallen({
                  actionId, resolution: { method: 'automaticSuccess' },
                }));
                assert.equal(current().combatSkillReceipt?.status, 'rejected');
                assert.equal(current().combatSkillReceipt?.spentAP, 0);
                assertAP(expectedAP);
                assertTarget();
                await change(() => current().nextRound());
                assertAP(expectedAP); // Other combatant's turn must not refund AP.
                await change(() => current().nextTurn());
                assert.equal(current().activeEntryId, 'entry-healer');
                assertAP(outcome === 'healer unconscious' ? 0 : 7); // Normal own-turn refill only.
                assert.equal(current().combatSkillReceipt?.success, false);
                assert.match(current().combatSkillReceipt?.reason ?? '', /unconscious healer|already conscious/);
                assert.deepEqual(current().pendingCombatSkillActions, []);
                assertTarget();
              }

              const charactersBeforeCompletion = characterSnapshot();
              const entriesBeforeCompletion = structuredClone(current().initiativeEntries);
              await change(() => current().completeHealFallen({
                actionId, resolution: { method: 'automaticSuccess' },
              }));
              assert.equal(current().combatSkillReceipt?.status,
                !invalidateBeforeReady && !removedId ? 'completed' : 'rejected');
              if (!invalidateBeforeReady && !removedId) {
                assert.equal(current().combatSkillReceipt?.success, false);
                assert.match(current().combatSkillReceipt?.reason ?? '', /unconscious or absent|missing or conscious/);
              }
              assert.equal(current().combatSkillReceipt?.spentAP, 0);
              assert.deepEqual(current().pendingCombatSkillActions, []);
              assert.deepEqual(stored().pendingCombatSkillActions, []);
              assert.deepEqual(characterSnapshot(), charactersBeforeCompletion);
              assert.deepEqual(current().initiativeEntries, entriesBeforeCompletion);
              await reload();
              await change(() => current().completeHealFallen({
                actionId, resolution: { method: 'automaticSuccess' },
              }));
              assert.equal(current().combatSkillReceipt?.status, 'rejected');
              assert.equal(current().combatSkillReceipt?.spentAP, 0);
              assert.deepEqual(current().pendingCombatSkillActions, []);
              assert.deepEqual(characterSnapshot(), charactersBeforeCompletion, 'stale action cannot revive or change AP after reload');
              assert.deepEqual(current().initiativeEntries, entriesBeforeCompletion);
              assert.deepEqual(stored().characters, charactersBeforeCompletion);
              assert.deepEqual(stored().initiativeEntries, entriesBeforeCompletion);
            };
            try {
              await change(() => characters.forEach(c => current().addCharacter(c)));
              await change(() => current().startCombat(entries));
              await change(() => current().nextTurn());
              assert.equal(current().activeEntryId, 'entry-healer');
              await change(() => current().spendAP(healer.id, 4));
              assert.equal(actor().currentAP, 3);
              let actionId = '';
              await change(() => {
                actionId = current().resolveHealFallen({
                  actorId: healer.id, targetId: target.id, skill: 'firstAid',
                  confirmSpendAllRemaining: true,
                });
              });
              const expectedAction = {
                id: actionId, kind: 'healFallen', actorId: healer.id, targetId: target.id,
                skill: 'firstAid', label: 'Heal Fallen', startedRound: 1, completesOnRound: 2,
                apCost: hasStat ? 5 : 10, spentAP: 3, armorOnlyAC: true,
              };
              assert.deepEqual(stored().pendingCombatSkillActions, [expectedAction]);
              assert.equal(current().combatSkillReceipt?.status, 'pending');
              assert.equal(current().combatSkillReceipt?.spentAP, 3);
              assertActor(0, true);
              assertUnconscious();

              // This is a fresh provider reading its predecessor's saved JSON,
              // not an import into an already-running provider.
              await reload();
              assertActor(0, true);
              assertUnconscious();
              if (invalidateBeforeReady) {
                await verifyInvalidation(actionId);
                return;
              }
              await change(() => current().completeHealFallen({
                actionId, resolution: { method: 'automaticSuccess' },
              }));
              assert.equal(current().combatSkillReceipt?.status, 'rejected');
              assert.equal(current().pendingCombatSkillActions.length, 1);
              assertActor(0, true);
              assertUnconscious();

              await change(() => current().nextTurn()); // target, same round
              assertActor(0, true);
              await change(() => current()[roundAdvance]()); // other, new round
              assert.equal(current().currentRound, 2);
              assert.equal(current().activeEntryId, 'entry-other');
              assertActor(0, true);
              assert.equal(current().pendingCombatSkillActions[0].readyToResolve, undefined);
              await reload(); // Round rollover must not count as the healer's turn.
              assertActor(0, true);
              await change(() => current().nextTurn());
              assert.equal(current().activeEntryId, 'entry-healer');
              assertActor(7, false); // Normal own-turn refill, no carried AP debt.
              assert.equal(actor().tempAC, 0);
              assert.equal(actorEntry().tempAC, 0);
              assert.deepEqual(stored().pendingCombatSkillActions, [{ ...expectedAction, readyToResolve: true }]);
              assertUnconscious();
              // Spend some newly refreshed AP to make refunds or resets visible.
              await change(() => current().spendAP(healer.id, 2));
              await reload();
              assertActor(5, false);
              assertUnconscious();
              assert.equal(current().pendingCombatSkillActions[0].readyToResolve, true);

              if (invalidOutcome) {
                await verifyInvalidation(actionId);
                return;
              }

              await change(() => outcome === 'cancel'
                ? current().cancelCombatSkillAction(actionId)
                : current().completeHealFallen({
                  actionId, resolution: { method: 'roll', roll: outcome === 'success' ? 1 : 100 },
                }));
              assert.equal(current().combatSkillReceipt?.status, 'completed');
              assert.equal(current().combatSkillReceipt?.spentAP, 0, 'completion/cancellation never charges again');
              assert.equal(current().combatSkillReceipt?.success, outcome === 'success');
              assert.deepEqual(current().pendingCombatSkillActions, []);
              assert.deepEqual(stored().pendingCombatSkillActions, []);
              assertActor(5, false);
              await reload();
              assertActor(5, false);
              assert.deepEqual(current().pendingCombatSkillActions, []);
              if (outcome === 'success') {
                assert.equal(fallen().isKnockedOut, false);
                assert.equal(fallen().knockOutRoundsLeft, 0);
                assert.equal(fallen().currentHp, 1);
                assert.equal(fallen().revivedNoAPUntilRound, 2);
                assert.equal(fallen().position, 'prone');
                assert.equal(targetEntry().currentHp, 1);
                await change(() => current().nextTurn());
                assert.equal(fallen().currentAP, 0, 'revived target gets no AP in the healing round');
                assert.equal(targetEntry().currentAP, 0);
              } else {
                assertUnconscious();
              }
              const targetBeforeRetry = { ...fallen() };
              const apBeforeRetry = actor().currentAP;
              await change(() => current().completeHealFallen({
                actionId, resolution: { method: 'automaticSuccess' },
              }));
              assert.equal(current().combatSkillReceipt?.status, 'rejected');
              assert.equal(actor().currentAP, apBeforeRetry, 'replaying a finished action does not charge AP');
              assert.deepEqual(fallen(), targetBeforeRetry, 'replaying a finished action cannot revive again');
            } finally {
              if (renderer) await change(() => renderer!.unmount());
              renderer = undefined;
            }
          });
        }
      }
    }

    await t.test('Tight Nuts halves only Repair-based HP recovery in combat', async () => {
      for (const hasTightNuts of [false, true]) {
        storage.clear();
        campaign = undefined;
        await mount();
        const current = () => {
          assert.ok(campaign);
          return campaign;
        };
        const change = async (operation: () => unknown) => {
          await act(async () => { operation(); });
        };
        const healer: Character = {
          ...legacyNpc,
          id: `repair-healer-${hasTightNuts}`,
          name: 'Robot Mechanic',
          race: 'human',
          traits: [],
          skills: { ...legacyNpc.skills, repair: 100 },
          currentHp: 20,
          currentAP: 10,
          isKnockedOut: false,
          knockOutRoundsLeft: 0,
        };
        const target: Character = {
          ...legacyNpc,
          id: `repair-target-${hasTightNuts}`,
          name: 'Robot Target',
          race: 'robot',
          traits: hasTightNuts ? ['tight_nuts'] : [],
          currentHp: 0,
          maxHp: 40,
          currentAP: 0,
          position: 'prone',
          isKnockedOut: true,
          knockOutRoundsLeft: 2,
        };
        const characters = [healer, target];
        const entries: InitiativeEntry[] = characters.map((character, index) => ({
          id: `entry-${character.id}`,
          characterId: character.id,
          name: character.name,
          initiative: 20 - index * 10,
          sequence: 10,
          currentAP: character.currentAP,
          maxAP: 10,
          currentHp: character.currentHp,
          maxHp: character.maxHp,
          armorClass: 10,
          tempAC: 0,
          position: character.position,
          hasActed: false,
          isActive: false,
        }));
        try {
          await change(() => characters.forEach(character => current().addCharacter(character)));
          await change(() => current().startCombat(entries));
          await change(() => current().resolveHealFallen({
            actorId: healer.id,
            targetId: target.id,
            skill: 'repair',
            resolution: { method: 'automaticSuccess' },
          }));
          const revived = current().characters.find(character => character.id === target.id)!;
          assert.equal(revived.currentHp, hasTightNuts ? 0.5 : 1);
          assert.equal(revived.isKnockedOut, false);

          await change(() => current().healCharacter(target.id, 4));
          const healed = current().characters.find(character => character.id === target.id)!;
          assert.equal(healed.currentHp, (hasTightNuts ? 0.5 : 1) + 4,
            'ordinary healing is not reduced by Tight Nuts');

          await change(() => current().resolveRobotRepairHealing({
            actorId: healer.id,
            targetId: target.id,
            resolution: { method: 'automaticSuccess' },
            repairDice: [8, 7],
          }));
          const repaired = current().characters.find(character => character.id === target.id)!;
          const expectedRepairHp = hasTightNuts ? 7.5 : 15;
          assert.equal(repaired.currentHp, healed.currentHp + expectedRepairHp);
          assert.equal(current().combatSkillReceipt?.kind, 'robotRepair');
          assert.equal(current().combatSkillReceipt?.success, true);
          assert.equal(current().combatSkillReceipt?.rolledHp, 15);
          assert.equal(current().combatSkillReceipt?.restoredHp, expectedRepairHp);
          assert.equal(current().initiativeEntries.find(entry => entry.characterId === target.id)?.currentHp, repaired.currentHp);
        } finally {
          if (renderer) await change(() => renderer!.unmount());
          renderer = undefined;
        }
      }
    });

    await t.test('named battle maps switch, duplicate, delete, export, import, and reload with board state', async () => {
      storage.clear();
      storage.set(STORAGE_KEY, raw);
      campaign = undefined;
      const current = () => {
        assert.ok(campaign);
        return campaign;
      };
      const change = async (operation: () => unknown) => {
        await act(async () => { operation(); });
      };
      try {
        await mount();
        const originalMap = current().tacticalMaps.find(map => map.id === current().activeTacticalMapId);
        assert.ok(originalMap);
        assert.equal(originalMap.name, 'Battlefield', 'legacy campaign data creates a default named board');

        await change(() => current().createTacticalMap('Downtown'));
        const downtownId = current().activeTacticalMapId;
        const board = createTacticalBoard();
        board.backgroundDataUri = 'data:image/png;base64,iVBORw0KGgo=';
        board.tokens.push({
          characterId: persistentVehicle.id,
          q: 4,
          r: 6,
          width: 2,
          length: 3,
          facing: 0,
          speedKph: 0,
          mapIconDataUri: 'data:image/png;base64,iVBORw0KGgo=',
        });
        board.obstacles.push({
          id: 'downtown-cover',
          name: 'Concrete cover',
          libraryItemId: 'campaign-concrete-cover',
          q: 8,
          r: 7,
          width: 3,
          length: 2,
          facing: 0,
          occupiedCells: [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 0, r: 1 }],
          height: 1.35,
          extrusionHeight: 0.85,
          blocksMovement: true,
          blocksSight: true,
          providesCover: true,
          difficultTerrain: true,
        });
        const obstacleLibraryItem = {
          id: 'campaign-concrete-cover',
          name: 'Concrete cover',
          imageDataUri: 'data:image/png;base64,iVBORw0KGgo=',
          width: 3,
          length: 2,
          defaultHeight: 1.35,
          defaultExtrusionHeight: 0.85,
          customSupportHeight: true,
          occupiedCells: [{ q: 0, r: 0 }, { q: 1, r: 0 }, { q: 0, r: 1 }],
          blocksMovement: true,
          blocksSight: true,
          providesCover: true,
          difficultTerrain: true,
        };
        await change(() => current().updateObstacleLibrary(library => ({
          ...library,
          items: [obstacleLibraryItem],
        })));
        await change(() => current().updateTacticalBoard(() => board));
        await change(() => current().updateCharacter({
          ...current().characters.find(character => character.id === persistentVehicle.id)!,
          vehicleCrew: { pilotCharacterId: printedNpc.id, gunnerCharacterId: legacyNpc.id },
        }));
        assert.equal(current().tacticalMaps.find(map => map.id === downtownId)?.crewLinks[persistentVehicle.id].pilotCharacterId, printedNpc.id);

        await change(() => current().selectTacticalMap(originalMap.id));
        assert.equal(current().characters.find(character => character.id === persistentVehicle.id)?.vehicleCrew?.pilotCharacterId, legacyNpc.id);
        await change(() => current().selectTacticalMap(downtownId));
        assert.equal(current().tacticalBoard.backgroundDataUri, 'data:image/png;base64,iVBORw0KGgo=');
        assert.equal(current().tacticalBoard.tokens[0].mapIconDataUri, 'data:image/png;base64,iVBORw0KGgo=');
        assert.equal(current().tacticalBoard.obstacles[0].name, 'Concrete cover');
        assert.equal(current().characters.find(character => character.id === persistentVehicle.id)?.vehicleCrew?.pilotCharacterId, printedNpc.id);

        await change(() => current().renameTacticalMap(downtownId, 'Market'));
        await change(() => current().duplicateTacticalMap(downtownId));
        const copyId = current().activeTacticalMapId;
        assert.equal(current().tacticalMaps.find(map => map.id === copyId)?.name, 'Copy of Market');
        assert.deepEqual(current().tacticalBoard, board, 'duplicate starts with the complete board setup');
        await change(() => current().deleteTacticalMap(copyId));
        assert.equal(current().activeTacticalMapId, downtownId, 'deleting the active duplicate returns to its source map');

        const exportedState = JSON.parse(current().exportCampaign());
        assert.equal(exportedState.tacticalMaps.length, 2);
        assert.equal(exportedState.activeTacticalMapId, downtownId);
        const portable = createCampaignBundle(exportedState, []);
        const parsedPortable = parseCampaignFile(JSON.stringify(portable));
        assert.ok(parsedPortable.ok && parsedPortable.source === 'portable',
          'campaign export keeps obstacle defaults in a valid portable bundle');
        if (!parsedPortable.ok || parsedPortable.source !== 'portable') {
          throw new Error('Expected a portable campaign with obstacle defaults');
        }
        const exportedObstacle = parsedPortable.bundle.state.tacticalMaps
          ?.find(map => map.id === downtownId)?.board.obstacles[0];
        assert.equal(exportedObstacle?.width, 3, 'portable export keeps obstacle width');
        assert.equal(exportedObstacle?.length, 2, 'portable export keeps obstacle length');
        assert.deepEqual(exportedObstacle?.occupiedCells, obstacleLibraryItem.occupiedCells,
          'portable export keeps the placed obstacle footprint');
        assert.deepEqual(parsedPortable.bundle.state.obstacleLibrary?.items[0], obstacleLibraryItem,
          'portable export keeps the custom support setting and library defaults');
        await act(async () => {
          assert.deepEqual(
            await current().importCampaign(JSON.stringify(parsedPortable.bundle.state)),
            { ok: true },
          );
        });
        await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;

        await mount();
        assert.equal(current().tacticalMaps.length, 2);
        assert.equal(current().activeTacticalMapId, downtownId);
        const restoredMap = current().tacticalMaps.find(map => map.id === downtownId)!;
        const restoredObstacle = restoredMap.board.obstacles[0];
        const restoredLibraryItem = current().obstacleLibrary.items.find(
          item => item.id === 'campaign-concrete-cover',
        );
        assert.equal(restoredObstacle.name, 'Concrete cover');
        assert.equal(restoredObstacle.width, 3, 'reloaded obstacle keeps its dimensions for the editor');
        assert.equal(restoredObstacle.length, 2, 'reloaded obstacle keeps its dimensions for the editor');
        assert.equal(restoredObstacle.height, 1.35, 'reloaded obstacle keeps its support height');
        assert.equal(restoredObstacle.extrusionHeight, 0.85, 'reloaded obstacle keeps its visual height');
        assert.deepEqual(restoredObstacle.occupiedCells, obstacleLibraryItem.occupiedCells,
          'reloaded obstacle keeps affected cells');
        assert.equal(restoredLibraryItem?.defaultHeight, 1.35,
          'reloaded obstacle editor retains the custom support height');
        assert.equal(restoredLibraryItem?.defaultExtrusionHeight, 0.85,
          'reloaded obstacle editor retains the visual height');
        assert.equal(restoredLibraryItem?.customSupportHeight, true,
          'reloaded obstacle editor retains custom support-height mode');
        assert.deepEqual(restoredLibraryItem?.occupiedCells, obstacleLibraryItem.occupiedCells,
          'reloaded obstacle editor retains its default affected cells');
        assert.deepEqual(
          [restoredObstacle.blocksMovement, restoredObstacle.blocksSight,
            restoredObstacle.providesCover, restoredObstacle.difficultTerrain],
          [true, true, true, true],
          'reloaded obstacle retains its tactical effects',
        );
        assert.equal(current().characters.find(character => character.id === persistentVehicle.id)?.vehicleCrew?.pilotCharacterId, printedNpc.id);
      } finally {
        if (renderer) await act(async () => renderer!.unmount());
        renderer = undefined;
        campaign = undefined;
      }
    });

    await t.test('saved campaigns restore independent radio selections, playlists, and labels', async () => {
      storage.clear();
      if (renderer) await act(async () => renderer!.unmount());
      renderer = undefined;
      campaign = undefined;
      await mount();

      const archives = new Map<string, string>();
      const files: CampaignArchiveFiles = {
        names: () => [...archives.keys()],
        read: name => archives.get(name) ?? null,
        write: (name, text) => { archives.set(name, text); },
        move: (from, to) => {
          const text = archives.get(from);
          if (text === undefined || archives.has(to)) throw new Error('Invalid archive move.');
          archives.set(to, text);
          archives.delete(from);
        },
        remove: name => { archives.delete(name); },
      };
      const alphaStation: RadioStation = {
        id: 'campaign-alpha-station',
        name: 'Dusty Trails',
        description: 'Alpha campaign songs',
        songs: [
          { id: 'alpha-song-2', file: 'alpha-two.mp3', title: 'Second Dusty Song', artist: 'Alpha Artist' },
          { id: 'alpha-song-1', file: 'alpha-one.mp3', title: 'First Dusty Song', artist: 'Alpha Artist' },
        ],
      };
      const betaStation: RadioStation = {
        id: 'campaign-beta-station',
        name: 'Neon Highway',
        description: 'Beta campaign songs',
        songs: [
          { id: 'beta-song-1', file: 'beta-one.mp3', title: 'Neon Opening', artist: 'Beta Artist' },
          { id: 'beta-song-2', file: 'beta-two.mp3', title: 'Neon Finale', artist: 'Beta Artist' },
        ],
      };
      let updatedAt = 1;
      const saveActiveCampaign = (id: string, name: string) => {
        const campaignJson = JSON.stringify(createCampaignBundle(
          JSON.parse(currentCampaign().exportCampaign()),
          [],
        ));
        saveNativeCampaign(files, {
          id,
          name,
          description: '',
          updatedAt: updatedAt++,
          campaignJson,
        });
      };
      const loadSavedCampaign = async (id: string, name: string) => {
        const record = recoverNativeCampaigns(files).find(item => item.id === id);
        assert.ok(record, `${name} exists in the saved campaign library`);
        const parsed = parseCampaignFile(record.campaignJson);
        assert.ok(parsed.ok && parsed.source === 'portable', `${name} has a valid saved campaign bundle`);
        if (!parsed.ok || parsed.source !== 'portable') throw new Error(`Could not parse ${name}.`);
        await act(async () => {
          assert.deepEqual(
            await currentCampaign().importCampaign(JSON.stringify({
              ...parsed.bundle.state,
              campaignName: record.name,
            })),
            { ok: true },
          );
        });
      };

      await act(async () => {
        currentCampaign().saveRadioStations([alphaStation]);
        currentCampaign().selectRadioStation(alphaStation.id);
      });
      saveActiveCampaign('campaign-alpha', 'Alpha campaign');
      await act(async () => {
        currentCampaign().saveRadioStations([betaStation]);
        currentCampaign().selectRadioStation(betaStation.id);
      });
      saveActiveCampaign('campaign-beta', 'Beta campaign');

      await act(async () => {
        const stations = currentCampaign().radioStations.map(station => station.id === betaStation.id
          ? {
            ...station,
            name: 'Neon Highway: After Dark',
            description: 'Beta campaign, revised playlist',
            songs: [...station.songs].reverse(),
          }
          : station);
        currentCampaign().saveRadioStations(stations);
      });
      const betaEdited = currentCampaign().radioStations.find(station => station.id === betaStation.id)!;
      saveActiveCampaign('campaign-beta', 'Beta campaign');

      await loadSavedCampaign('campaign-alpha', 'Alpha campaign');
      assert.equal(currentCampaign().activeRadioStationId, alphaStation.id,
        'loading Alpha restores its selected custom station');
      assert.deepEqual(
        currentCampaign().radioStations.find(station => station.id === alphaStation.id),
        alphaStation,
        'loading Alpha restores its station name, description, song labels, and order',
      );

      const alphaEdited: RadioStation = {
        ...alphaStation,
        name: 'Dusty Trails: Revisited',
        description: 'Alpha campaign, updated songs',
        songs: [
          { ...alphaStation.songs[1], title: 'Revised First Dusty Song' },
          alphaStation.songs[0],
        ],
      };
      await act(async () => {
        currentCampaign().saveRadioStations(currentCampaign().radioStations.map(station =>
          station.id === alphaEdited.id ? alphaEdited : station));
      });
      saveActiveCampaign('campaign-alpha', 'Alpha campaign');

      await loadSavedCampaign('campaign-beta', 'Beta campaign');
      assert.equal(currentCampaign().activeRadioStationId, betaStation.id,
        'loading Beta restores its own selected custom station');
      assert.deepEqual(
        currentCampaign().radioStations.find(station => station.id === betaStation.id),
        betaEdited,
        'loading Beta restores its edited labels and reordered songs',
      );
      assert.notDeepEqual(
        currentCampaign().radioStations.find(station => station.id === alphaStation.id),
        alphaEdited,
        'Alpha edits are not copied into the separate Beta archive',
      );

      await loadSavedCampaign('campaign-alpha', 'Alpha campaign');
      assert.equal(currentCampaign().activeRadioStationId, alphaStation.id);
      assert.deepEqual(
        currentCampaign().radioStations.find(station => station.id === alphaStation.id),
        alphaEdited,
        'saving and reloading Alpha preserves its later edits independently',
      );
    });
  } finally {
    if (renderer) await act(async () => renderer!.unmount());
    hooks.deregister();
    delete globals.__campaignReloadStorage;
    if (previousActEnvironment === undefined) delete globals.IS_REACT_ACT_ENVIRONMENT;
    else globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});
