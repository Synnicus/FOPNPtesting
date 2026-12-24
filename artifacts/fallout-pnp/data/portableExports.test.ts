import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import { DEFAULT_SKILLS } from '../context/types.ts';
import type {
  Armor,
  BestiaryTemplate,
  CampaignChemTag,
  CampaignMap,
  CampaignRaceTag,
  CampaignRuleTag,
  CampaignTable,
  Character,
  Injury,
  CustomPerkDefinition,
  CustomConsumable,
  CustomCombatWeaponSoundProfile,
  CustomRaceDefinition,
  CustomToolProfile,
  CustomWeaponMod,
  VehicleProfile,
  Weapon,
} from '../context/types.ts';
import {
  applyVehicleSystemDamage,
  BUILT_IN_VEHICLES,
  resolveVehicleRepairAttempt,
  resolveVehicleCrewAssignments,
  spawnVehicleCharacter,
  vehicleNozTankStatus,
  vehicleBoardFootprint,
} from './vehicles.ts';
import {
  computeAttackCustomPerkEffects,
  computeCustomPerkEffects,
  computeCustomWeaponModEffects,
  customRuleConditionMatches,
  reverseCustomPerkOneTimeGrants,
  reverseCustomPerkOneTimeGrantsAboveRank,
} from './customRules.ts';
import { refundPerk } from './perkRefund.ts';
import { getCampaignChemConditionTagId } from './chems.ts';
import { applyBestiaryCatalogPortraits, BUILT_IN_BESTIARY, spawnBestiaryTemplate } from './bestiary.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';
import { BUILT_IN_VEHICLE_WEAPONS } from './vehicleWeapons.ts';
import { AMMO_TYPES, resolveEquippedAmmoTypeId, type AmmoType } from './ammo.ts';
import { computeInjurySkillPenalty, getInjuryCauseText, updateInjuryCause } from './injuries.ts';
import { calculateSkillCheckTarget, resolveSkillCheck } from './skillChecks.ts';
import {
  areaProfileRange,
  buildAreaDamageZones,
  createCustomAmmoAreaDamageProfiles,
  createCustomWeaponAreaDamageProfiles,
  EXPLOSIVE_AMMO_AREA_PROFILES,
  normalizeAreaProfileRangeOverrides,
} from './areaEffects.ts';
import {
  createCampaignBundle,
  createCharacterBundle,
  createEquipmentBundle,
  createVehicleBundle,
  findBuiltInWeaponConflictsForVehicleImport,
  missingCustomWeaponMountsForVehicleExport,
  missingCustomWeaponMountsForCampaignExport,
  findOtherVehicleWeaponReferences,
  resolveVehicleImportChoices,
  portableFileNeedsSizeWarning,
  PORTABLE_FILE_SIZE_WARNING_THRESHOLD_BYTES,
  parseCampaignFile,
  parseCampaignFileAsync,
  parseIndividualFile,
  portraitAsset,
  restoreAndCommitCampaign,
  restoreCampaignPortraits,
  restoreCharacterPortrait,
  restoreVehiclePortrait,
  withParsedCampaignFile,
  withParsedIndividualFile,
  type CampaignStateSnapshot,
  type PortablePortraitAsset,
  vehiclePortraitAsset,
} from './portableExports.ts';
import {
  applyPortableCharacterBundle,
} from './characterImportTransaction.ts';
import {
  MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES,
  MAX_CUSTOM_COMBAT_WEAPON_SOUND_PROFILES,
  isCustomCombatWeaponSoundProfileCollection,
} from './combatWeaponSoundProfiles.ts';
import { loadCampaignSnapshot, saveCampaignSnapshot } from './campaignPersistence.ts';
import { createTacticalBoard } from './tacticalBoard.ts';
import { base64ToBytes, bytesToBase64 } from '../components/tactical/modelFormat.ts';
import { getAvailableCombatAttackSoundPlayer } from './combatAttackSounds.ts';
import {
  COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS,
  getCombatWeaponSoundPlaybackIntervalMs,
  getCombatWeaponSoundProfile,
} from './combatSoundProfiles.ts';
import {
  karmaGroupFor,
  karmaTitleFor,
  normalizeKarmaFields,
  removeKarmaLogEntry,
} from './karma.ts';

const portraitOwnerId = (asset: PortablePortraitAsset) =>
  asset.kind === 'character-portrait' ? asset.characterId : asset.vehicleId;
const combatScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const campaignScreen = readFileSync(new URL('../app/(tabs)/campaign.tsx', import.meta.url), 'utf8');
const equipmentScreen = readFileSync(new URL('../app/(tabs)/equipment.tsx', import.meta.url), 'utf8');
const appContextSource = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');

function sourceBetween(source: string, start: string, end: string): string {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `source contains ${start}`);
  assert.notEqual(endIndex, -1, `source contains ${end} after ${start}`);
  return source.slice(startIndex, endIndex);
}

const character: Character = {
  id: 'character-1',
  name: 'Courier',
  type: 'pc',
  race: 'human',
  level: 1,
  xp: 0,
  portrait: 'file:///old-device/courier.jpg',
  portraitFit: 'cover',
  portraitOffset: { x: 0.25, y: 0.75 },
  special: { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 },
  maxHp: 30,
  currentHp: 30,
  armorClass: 5,
  tempAC: 0,
  maxAP: 7,
  currentAP: 7,
  position: 'standing',
  sequence: 10,
  skills: { ...DEFAULT_SKILLS },
  taggedSkills: [],
  unspentSkillPoints: 0,
  perks: [],
  radiationResistance: 0,
  gasResistance: 0,
  electricityResistance: 0,
  equippedWeaponId: 'custom-rifle',
  inventoryWeaponIds: ['custom-rifle', 'built-in-pistol'],
  equippedBodyArmorId: 'custom-coat',
  weaponAmmoStates: [],
  injuries: [],
  isKnockedOut: false,
  knockOutRoundsLeft: 0,
  conditions: [],
};

const weaponTemplate: Weapon = {
  id: 'template',
  name: 'Template',
  category: 'smallGuns',
  damageType: 'normal',
  damageDieCount: 1,
  damageDie: 6,
  damageBonus: 0,
  skill: 'smallGuns',
  burstLimit: 1,
  isDoubleShot: false,
  magazineSize: 6,
  weight: 3,
  minStr: 2,
  rangeNormal: 10,
  knockdownChance: 0,
  mods: [],
  isCustom: true,
};
const customWeapon = { ...weaponTemplate, id: 'custom-rifle', name: 'Courier Rifle' };
const unrelatedWeapon = { ...weaponTemplate, id: 'other-custom', name: 'Other' };
const customArmor: Armor = {
  id: 'custom-coat',
  name: 'Courier Coat',
  slot: 'body',
  dtNormal: 0,
  dtLaser: 0,
  dtFire: 0,
  dtPlasma: 0,
  dtExplosion: 0,
  drNormal: 10,
  drLaser: 0,
  drFire: 0,
  drPlasma: 0,
  drExplosion: 0,
  acBonus: 2,
  weight: 4,
  isCustom: true,
};

test('condition survives character/campaign bundles including unequipped custom armor', () => {
  const wornCharacter = { ...character, equippedBodyArmorId: undefined,
    armorConditionStates: [{ armorId: customArmor.id, hitSegments: 24 }],
    weaponAmmoStates: [{ weaponId: customWeapon.id, currentAmmo: 4, conditionBoxes: 8 }],
  };
  const bundle = createCharacterBundle(wornCharacter, [customWeapon], [customArmor]);
  assert.equal(bundle.customArmor[0].id, customArmor.id);
  const parsed = parseIndividualFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.kind === 'character') {
    assert.deepEqual(parsed.bundle.character.armorConditionStates, wornCharacter.armorConditionStates);
    assert.deepEqual(parsed.bundle.character.weaponAmmoStates, wornCharacter.weaponAmmoStates);
  }
  const campaign = createCampaignBundle({ ...state, characters: [wornCharacter] }, []);
  const loaded = parseCampaignFile(JSON.stringify(campaign));
  assert.equal(loaded.ok, true);
  if (loaded.ok && loaded.source === 'portable') assert.deepEqual(loaded.bundle.state.characters[0].armorConditionStates, wornCharacter.armorConditionStates);
});

test('Caps balances survive character and campaign exports, while malformed balances are rejected', () => {
  const withCaps = { ...character, caps: 245 };
  const individual = createCharacterBundle(withCaps, [], []);
  const parsedIndividual = parseIndividualFile(JSON.stringify(individual));
  assert.equal(parsedIndividual.ok, true);
  if (parsedIndividual.ok && parsedIndividual.kind === 'character') {
    assert.equal(parsedIndividual.bundle.character.caps, 245);
  }

  const campaign = createCampaignBundle({ ...state, characters: [withCaps] }, []);
  const parsedCampaign = parseCampaignFile(JSON.stringify(campaign));
  assert.equal(parsedCampaign.ok, true);
  if (parsedCampaign.ok && parsedCampaign.source === 'portable') {
    assert.equal(parsedCampaign.bundle.state.characters[0].caps, 245);
  }

  const malformed = { ...individual, character: { ...withCaps, caps: -1 } };
  assert.equal(parseIndividualFile(JSON.stringify(malformed)).ok, false);
});

test('individual character exports retain equipped custom body armor, helmet, and separate wear', () => {
  const bodyArmor: Armor = {
    ...customArmor,
    id: 'portable-worn-body-armor',
    slot: 'body',
    dtNormal: 3.1,
    drNormal: 31.2,
  };
  const helmet: Armor = {
    ...customArmor,
    id: 'portable-worn-helmet',
    name: 'Courier Helmet',
    slot: 'helmet',
    compatibleBodyArmorIds: [bodyArmor.id],
    dtNormal: 8.1,
    drNormal: 21.2,
  };
  const wornCharacter: Character = {
    ...character,
    equippedBodyArmorId: bodyArmor.id,
    equippedHelmetId: helmet.id,
    armorConditionStates: [
      { armorId: bodyArmor.id, hitSegments: 34 },
      { armorId: helmet.id, hitSegments: 29 },
    ],
  };

  const exported = createCharacterBundle(wornCharacter, [], [bodyArmor, helmet]);
  assert.deepEqual(
    exported.customArmor.map(armor => armor.id),
    [bodyArmor.id, helmet.id],
    'the individual file includes both equipped custom armor dependencies',
  );
  assert.deepEqual(exported.character.armorConditionStates, wornCharacter.armorConditionStates,
    'body and helmet wear are independently recorded in the export');

  const parsed = parseIndividualFile(JSON.stringify(exported));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.kind !== 'character') return;
  assert.equal(parsed.bundle.character.equippedBodyArmorId, bodyArmor.id);
  assert.equal(parsed.bundle.character.equippedHelmetId, helmet.id);
  assert.deepEqual(parsed.bundle.character.armorConditionStates, wornCharacter.armorConditionStates,
    'parsing keeps each worn armor value attached to its armor ID');
  assert.deepEqual(parsed.bundle.customArmor, [bodyArmor, helmet],
    'parsing restores both custom armor definitions');
});

test('portable campaign export and import preserve last-known addiction chem names', () => {
  const characterWithAddiction: Character = {
    ...character,
    addictions: [{
      chemId: 'deleted-custom-chem',
      stage: 'minorWithdrawal',
      lastKnownChemName: 'Ashen Tonic',
    }],
  };
  const portable = createCampaignBundle({ ...state, characters: [characterWithAddiction] }, []);
  const imported = parseCampaignFile(JSON.stringify(portable));
  assert.equal(imported.ok, true);
  if (imported.ok && imported.source === 'portable') {
    assert.deepEqual(imported.bundle.state.characters[0].addictions, characterWithAddiction.addictions);
  }
});

test('campaign portrait restoration failure prevents commit and removes newly restored assets', async () => {
  const characters = [character, { ...character, id: 'character-2', name: 'Second Courier' }];
  const assets = characters
    .map((candidate, index) => portraitAsset(candidate.id, 'image/png', index === 0 ? 'AQID' : 'BAUG'))
    .filter((asset): asset is NonNullable<typeof asset> => asset !== null);
  assert.equal(assets.length, characters.length);
  const bundle = createCampaignBundle({ ...state, characters }, assets);
  let materializedCount = 0;
  let commitCalled = false;
  let cleanupCalled = false;

  const outcome = await restoreAndCommitCampaign(
    bundle,
    async () => {
      materializedCount += 1;
      if (materializedCount === 2) throw new Error('simulated portrait restoration failure');
      return 'restored://first-portrait';
    },
    async (): Promise<{ ok: boolean; message?: string }> => {
      commitCalled = true;
      return { ok: true };
    },
    () => { cleanupCalled = true; },
    failures => ({ ok: false, message: `${failures.length} portrait restoration failed.` }),
  );

  assert.equal(outcome.restoration.restored, 1, 'one portrait was restored before the later failure');
  assert.equal(outcome.restoration.failed, 1, 'the second portrait restoration failure is reported');
  assert.deepEqual(outcome.result, { ok: false, message: '1 portrait restoration failed.' });
  assert.equal(commitCalled, false, 'a partially restored campaign is never committed');
  assert.equal(cleanupCalled, true, 'all assets created by the failed import are cleaned up');
});

test('portable campaign round-trips a selected custom ammo id on its weapon', () => {
  const customRound: AmmoType = {
    id: 'campaign-custom-round',
    name: 'Campaign Custom Round',
    value: 0,
    acMod: 0,
    drMod: 0,
    dmgDieCount: 1,
    dmgDie: 6,
    dmgBonus: 0,
    volume: 0,
    components: [{
      id: 'damage',
      label: 'Damage',
      type: 'normal',
      dmgDieCount: 1,
      dmgDie: 6,
      dmgBonus: 0,
    }],
    isCustom: true,
  };
  const ammoWeapon: Weapon = {
    ...customWeapon,
    compatibleAmmo: [customRound.id, 'arrow'],
  };
  const equippedCharacter: Character = {
    ...character,
    equippedWeaponId: ammoWeapon.id,
    inventoryWeaponIds: [ammoWeapon.id],
    weaponAmmoStates: [{
      weaponId: ammoWeapon.id,
      currentAmmo: 3,
      conditionBoxes: 1,
      ammoTypeId: customRound.id,
    }],
  };
  const bundle = createCampaignBundle({
    ...state,
    characters: [equippedCharacter],
    customWeapons: [ammoWeapon],
    customAmmo: [customRound],
  }, []);

  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') {
    assert.fail('Expected the campaign file to round-trip as a portable bundle.');
  }
  assert.deepEqual(parsed.bundle.state.customAmmo, [customRound]);
  assert.deepEqual(
    parsed.bundle.state.characters[0].weaponAmmoStates,
    equippedCharacter.weaponAmmoStates,
    'the chosen compatible custom ammo id stays in the weapon state',
  );
});

test('portable campaign keeps deleted custom ammo out of reserves and preserves other ammo', () => {
  const deletedAmmoId = 'deleted-campaign-custom-round';
  const remainingWeapon: Weapon = {
    ...customWeapon,
    compatibleAmmo: ['arrow'],
  };
  const characterAfterDeletion: Character = {
    ...character,
    equippedWeaponId: remainingWeapon.id,
    inventoryWeaponIds: [remainingWeapon.id],
    inventoryItems: [
      { category: 'ammo', itemId: 'arrow', quantity: 12 },
      { category: 'ammo', itemId: '10mm', quantity: 7 },
    ],
    weaponAmmoStates: [{
      weaponId: remainingWeapon.id,
      currentAmmo: 0,
      conditionBoxes: 1,
      ammoTypeId: 'arrow',
    }],
  };
  const bundle = createCampaignBundle({
    ...state,
    characters: [characterAfterDeletion],
    customWeapons: [remainingWeapon],
    customAmmo: [],
  }, []);

  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(parsed.ok && parsed.source === 'portable');
  if (!parsed.ok || parsed.source !== 'portable') {
    assert.fail('Expected the post-deletion campaign to round-trip as a portable bundle.');
  }
  assert.equal(
    parsed.bundle.state.customAmmo?.some(ammo => ammo.id === deletedAmmoId),
    false,
    'the deleted custom round does not return to the catalog',
  );
  const importedCharacter = parsed.bundle.state.characters[0];
  assert.equal(
    importedCharacter.inventoryItems?.some(item => item.category === 'ammo' && item.itemId === deletedAmmoId),
    false,
    'the deleted round does not return as a raw inventory reserve',
  );
  assert.deepEqual(
    importedCharacter.inventoryItems?.filter(item => item.category === 'ammo'),
    characterAfterDeletion.inventoryItems,
    'all unrelated reserve stacks remain unchanged',
  );
  assert.equal(
    importedCharacter.weaponAmmoStates.some(ammoState => ammoState.ammoTypeId === deletedAmmoId),
    false,
    'no combat reserve points at the deleted round',
  );
});

test('individual character exports carry selected and reserve custom ammo with safe fallback behavior', () => {
  const customRound: AmmoType = {
    id: 'character-custom-round',
    name: 'Character Custom Round',
    value: 0,
    acMod: 0,
    drMod: 0,
    dmgDieCount: 1,
    dmgDie: 6,
    dmgBonus: 0,
    volume: 0,
    components: [{
      id: 'damage',
      label: 'Damage',
      type: 'normal',
      dmgDieCount: 1,
      dmgDie: 6,
      dmgBonus: 0,
    }],
    isCustom: true,
  };
  const carriedRound: AmmoType = {
    ...customRound,
    id: 'character-carried-round',
    name: 'Character Carried Round',
  };
  const selectedWeapon: Weapon = {
    ...customWeapon,
    compatibleAmmo: [customRound.id, carriedRound.id, 'arrow'],
  };
  const selectedCharacter: Character = {
    ...character,
    equippedWeaponId: selectedWeapon.id,
    inventoryWeaponIds: [selectedWeapon.id],
    inventoryItems: [{ category: 'ammo', itemId: carriedRound.id, quantity: 17 }],
    weaponAmmoStates: [{
      weaponId: selectedWeapon.id,
      currentAmmo: 3,
      conditionBoxes: 0,
      ammoTypeId: customRound.id,
    }],
  };
  const exported = createCharacterBundle(
    selectedCharacter,
    [selectedWeapon],
    [],
    null,
    [],
    [customRound, carriedRound, { ...customRound, id: 'unreferenced-round' }],
  );

  assert.deepEqual(
    exported.customAmmo,
    [customRound, carriedRound],
    'selected and carried custom rounds are included, but unrelated rounds are not',
  );
  const parsed = parseIndividualFile(JSON.stringify(exported));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.kind !== 'character') return;
  assert.deepEqual(parsed.bundle.customAmmo, [customRound, carriedRound]);
  assert.deepEqual(
    parsed.bundle.character.inventoryItems?.filter(item => item.category === 'ammo'),
    [{ category: 'ammo', itemId: carriedRound.id, quantity: 17 }],
    'the carried reserve quantity survives the character export',
  );

  const campaignRoundWithSameId: AmmoType = {
    ...customRound,
    name: 'Destination Campaign Round',
  };
  const imported = applyPortableCharacterBundle(
    {
      characters: [] as Character[],
      customWeapons: [] as Weapon[],
      customArmor: [] as Armor[],
      customAmmo: [campaignRoundWithSameId],
      campaignRaceTags: [] as CampaignRaceTag[],
    },
    parsed.bundle,
    'keep',
    true,
    (candidate, importedCharacter) => ({
      ...candidate,
      characters: [...candidate.characters, importedCharacter],
    }),
  );
  assert.deepEqual(
    imported.customAmmo,
    [campaignRoundWithSameId, carriedRound],
    'import adds the missing carried round without replacing the destination round',
  );
  assert.equal(
    imported.characters[0].inventoryItems?.find(item =>
      item.category === 'ammo' && item.itemId === carriedRound.id)?.quantity,
    17,
    'the imported character retains its reserve stack quantity',
  );
  assert.equal(
    imported.customAmmo.find(ammo => ammo.id === carriedRound.id)?.name,
    carriedRound.name,
    'the imported reserve ID resolves to its newly imported catalog entry',
  );
  assert.equal(
    imported.customAmmo.find(ammo => ammo.id === customRound.id)?.name,
    campaignRoundWithSameId.name,
    'an existing selected-round definition remains unchanged',
  );
  assert.equal(
    resolveEquippedAmmoTypeId(
      selectedWeapon,
      parsed.bundle.character.weaponAmmoStates[0].ammoTypeId,
      [...AMMO_TYPES, ...parsed.bundle.customAmmo],
    ),
    customRound.id,
    'a compatible selected custom round resolves after import',
  );

  const incompatibleWeapon = { ...selectedWeapon, compatibleAmmo: ['arrow'] };
  assert.equal(
    resolveEquippedAmmoTypeId(
      incompatibleWeapon,
      parsed.bundle.character.weaponAmmoStates[0].ammoTypeId,
      [...AMMO_TYPES, ...parsed.bundle.customAmmo],
    ),
    'arrow',
    'an incompatible selected round retains the normal compatible-ammo fallback',
  );
  assert.equal(
    resolveEquippedAmmoTypeId(
      selectedWeapon,
      parsed.bundle.character.weaponAmmoStates[0].ammoTypeId,
      AMMO_TYPES,
    ),
    'arrow',
    'a missing custom definition retains the normal compatible-ammo fallback',
  );

  const legacyBundle = { ...exported } as typeof exported & { customAmmo?: AmmoType[] };
  delete legacyBundle.customAmmo;
  const legacyParsed = parseIndividualFile(JSON.stringify(legacyBundle));
  assert.equal(legacyParsed.ok, true, 'older character exports remain importable without custom ammo');
  if (legacyParsed.ok && legacyParsed.kind === 'character') assert.deepEqual(legacyParsed.bundle.customAmmo, []);
});

test('custom race profiles and racial tags survive individual and campaign portable exports', () => {
  const five = { strength: 5, perception: 5, endurance: 5, charisma: 5, intelligence: 5, agility: 5, luck: 5 };
  const profile: CustomRaceDefinition = {
    id: 'synth-profile',
    name: 'Synth',
    description: 'Synthetic humanoid.',
    specialMin: { ...five },
    specialMax: { strength: 10, perception: 10, endurance: 10, charisma: 10, intelligence: 10, agility: 10, luck: 10 },
    specialDefault: { ...five },
    naturalDR: 10,
    naturalGasDR: 100,
    naturalElecDR: 25,
    naturalWeaponIds: [],
    benefits: ['Gas immunity'],
    penalties: [],
    playable: true,
    perksPerLevels: 3,
    naturalACBonus: 1,
    aimedTargetArchetype: 'robot',
  };
  const tag: CampaignRaceTag = { id: 'race-cybernetic', label: 'Cybernetic' };
  const customRaceCharacter: Character = {
    ...character,
    race: 'customRace',
    customRaceId: profile.id,
    customRaceProfile: profile,
    raceTags: [tag.id],
  };

  const individual = createCharacterBundle(customRaceCharacter, [], [], null, [tag]);
  const individualParsed = parseIndividualFile(JSON.stringify(individual));
  assert.equal(individualParsed.ok, true);
  if (individualParsed.ok && individualParsed.kind === 'character') {
    assert.equal(individualParsed.bundle.character.customRaceProfile?.id, profile.id);
    assert.equal(individualParsed.bundle.character.customRaceProfile?.aimedTargetArchetype, 'robot');
    assert.deepEqual(individualParsed.bundle.campaignRaceTags, [tag]);
    assert.deepEqual(individualParsed.bundle.character.raceTags, [tag.id]);
  }

  const campaign = createCampaignBundle({
    ...state,
    characters: [customRaceCharacter],
    customRaces: [profile],
    campaignRaceTags: [tag],
  }, []);
  const campaignParsed = parseCampaignFile(JSON.stringify(campaign));
  assert.equal(campaignParsed.ok, true);
  if (campaignParsed.ok && campaignParsed.source === 'portable') {
    assert.deepEqual(campaignParsed.bundle.state.customRaces, [profile]);
    assert.equal(campaignParsed.bundle.state.characters[0].customRaceProfile?.aimedTargetArchetype, 'robot');
    assert.deepEqual(campaignParsed.bundle.state.campaignRaceTags, [tag]);
    assert.deepEqual(campaignParsed.bundle.state.characters[0].raceTags, [tag.id]);
  }
});

test('portable imports reject invalid armor wear before mutation, while accepting older saves', () => {
  const legacy = createCharacterBundle(character, [customWeapon], [customArmor]);
  assert.equal(parseIndividualFile(JSON.stringify(legacy)).ok, true);
  for (const hitSegments of [-1, 51, 1.5, '20']) {
    const invalid = { ...legacy, character: { ...legacy.character,
      armorConditionStates: [{ armorId: customArmor.id, hitSegments }] } };
    assert.equal(parseIndividualFile(JSON.stringify(invalid)).ok, false);
  }
  const duplicate = { ...legacy, character: { ...legacy.character,
    armorConditionStates: [{ armorId: customArmor.id, hitSegments: 20 }, { armorId: customArmor.id, hitSegments: 21 }] } };
  assert.equal(parseIndividualFile(JSON.stringify(duplicate)).ok, false);
});

const state = {
  characters: [character, { ...character, id: 'character-2', name: 'Companion', portrait: undefined }],
  customWeapons: [customWeapon, unrelatedWeapon],
  customArmor: [customArmor],
  customBestiaryTemplates: [],
  initiativeEntries: [],
  currentRound: 1,
  combatActive: false,
  activeEntryId: null,
};

test('item prices and character inventory price overrides survive portable campaign round-trips', () => {
  const pricedCharacter: Character = {
    ...character,
    inventoryWeaponPriceOverrides: { 'custom-rifle': 420 },
    inventoryItems: [{
      category: 'ammo',
      itemId: '10mm_jhp',
      quantity: 12,
      priceCapsOverride: 0.5,
    }],
  };
  const pricedWeapon = { ...customWeapon, value: 950 };
  const pricedArmor = { ...customArmor, value: 375 };
  const bundle = createCampaignBundle({
    ...state,
    characters: [pricedCharacter],
    customWeapons: [pricedWeapon, unrelatedWeapon],
    customArmor: [pricedArmor],
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') {
    assert.fail('Expected item prices to round-trip through a portable campaign.');
  }
  const restored = parsed.bundle.state;
  assert.equal(restored.customWeapons.find(item => item.id === pricedWeapon.id)?.value, 950);
  assert.equal(restored.customArmor.find(item => item.id === pricedArmor.id)?.value, 375);
  assert.deepEqual(restored.characters[0].inventoryWeaponPriceOverrides, { 'custom-rifle': 420 });
  assert.equal(restored.characters[0].inventoryItems?.[0]?.priceCapsOverride, 0.5);
});

test('built-in currency name and conversion overrides survive portable campaign round-trips', () => {
  const currencyOverrides = [
    { id: 'caps', name: 'Trade Tokens', capsPerUnit: 1 },
    { id: 'ncr-dollar', name: 'Republic Credit', capsPerUnit: 0.75 },
  ];
  const bundle = createCampaignBundle({ ...state, customCurrencies: currencyOverrides }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') {
    assert.fail('Expected currency settings to round-trip through a portable campaign.');
  }
  assert.deepEqual(parsed.bundle.state.customCurrencies, currencyOverrides);
});

test('portable campaign transfers preserve custom trap setter references', () => {
  const expertSetter: Character = {
    ...character,
    id: 'trap-setter-expert',
    name: 'Expert Trap Setter',
    perks: [{ perkId: 'demolition_expert', rank: 1 }],
  };
  const ordinarySetter: Character = {
    ...character,
    id: 'trap-setter-ordinary',
    name: 'Ordinary Trap Setter',
    perks: [],
  };
  const expertTrap: Character = {
    ...character,
    id: 'custom-trap-set-by-expert',
    name: 'Expert Setter Trap',
    type: 'npc',
    perks: [],
    equippedWeaponId: 'custom-trap',
    inventoryWeaponIds: ['custom-trap'],
    combatDevice: {
      kind: 'trap',
      weaponId: 'custom-trap',
      ownerCharacterId: expertSetter.id,
      status: 'armed',
    },
  };
  const ordinaryTrap: Character = {
    ...expertTrap,
    id: 'custom-trap-set-by-ordinary',
    name: 'Ordinary Setter Trap',
    combatDevice: {
      ...expertTrap.combatDevice!,
      ownerCharacterId: ordinarySetter.id,
    },
  };
  const customTrap: Weapon = {
    ...weaponTemplate,
    id: 'custom-trap',
    name: 'Campaign Trap',
    category: 'minesTraps',
    hasBlastRadius: true,
    areaRangeUnit: 'hex',
    customAreaEffects: [{
      id: 'blast',
      label: 'Blast',
      kind: 'explosion',
      damageType: 'explosion',
      damageDieCount: 0,
      damageDie: 0,
      damageBonus: 0,
      radius: 3,
    }],
  };

  const portable = createCampaignBundle({
    ...state,
    characters: [expertSetter, ordinarySetter, expertTrap, ordinaryTrap],
    customWeapons: [customTrap],
  }, []);
  const imported = parseCampaignFile(JSON.stringify(portable));
  assert.equal(imported.ok, true);
  if (!imported.ok || imported.source !== 'portable') {
    assert.fail('Expected the campaign file to import as a portable bundle.');
  }

  const importedExpertTrap = imported.bundle.state.characters.find(item => item.id === expertTrap.id)!;
  const importedOrdinaryTrap = imported.bundle.state.characters.find(item => item.id === ordinaryTrap.id)!;
  assert.equal(importedExpertTrap.combatDevice?.ownerCharacterId, expertSetter.id,
    'import retains the custom trap setter who has Demolition Expert');
  assert.equal(importedOrdinaryTrap.combatDevice?.ownerCharacterId, ordinarySetter.id,
    'import retains the custom trap setter without Demolition Expert');

  const reloaded = parseCampaignFile(JSON.stringify(createCampaignBundle(imported.bundle.state, [])));
  assert.equal(reloaded.ok, true);
  if (!reloaded.ok || reloaded.source !== 'portable') {
    assert.fail('Expected the reloaded campaign to remain a portable bundle.');
  }
  assert.equal(
    reloaded.bundle.state.characters.find(item => item.id === expertTrap.id)?.combatDevice?.ownerCharacterId,
    expertSetter.id,
    're-export and reload keep the expert trap linked to its setter',
  );
  assert.equal(
    reloaded.bundle.state.characters.find(item => item.id === ordinaryTrap.id)?.combatDevice?.ownerCharacterId,
    ordinarySetter.id,
    're-export and reload keep the ordinary trap linked to its setter',
  );
});

test('portable campaign transfers preserve deleted custom perk refunds', () => {
  const deletedPerkId = 'deleted-perk-transfer';
  const deletedOwner: Character = {
    ...character,
    id: 'deleted-perk-owner',
    name: 'Trained Specialist',
    special: { ...character.special, strength: 8 },
    skills: {
      ...character.skills,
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
  const exported = createCampaignBundle({
    ...state,
    characters: [deletedOwner],
    customPerks: [],
  }, []);
  const imported = parseCampaignFile(JSON.stringify(exported));

  assert.equal(imported.ok, true);
  if (!imported.ok || imported.source !== 'portable') return;
  assert.deepEqual(imported.bundle.state.customPerks, [], 'the deleted definition stays absent');

  const reloaded = parseCampaignFile(JSON.stringify(createCampaignBundle(imported.bundle.state, [])));
  assert.equal(reloaded.ok, true);
  if (!reloaded.ok || reloaded.source !== 'portable') return;
  const transferredOwner = reloaded.bundle.state.characters[0];
  const transferredPerk = transferredOwner.perks[0];
  assert.equal(transferredPerk.customPerkNameSnapshot, 'Trained Specialist',
    'the deleted perk label remains available after transfer and reload');
  assert.equal(transferredPerk.rank, 2, 'the owned rank remains available after transfer and reload');
  assert.deepEqual(transferredPerk.appliedCustomPerkGrants, deletedOwner.perks[0].appliedCustomPerkGrants,
    'each original grant target, rank, and amount survives transfer and reload');

  const partialRefund = reverseCustomPerkOneTimeGrantsAboveRank({
    ...transferredOwner,
    perks: transferredOwner.perks.map(perk => perk.perkId === deletedPerkId
      ? { ...perk, rank: 1 }
      : perk),
  }, deletedPerkId, 1);
  assert.equal(partialRefund.perks[0].rank, 1);
  assert.deepEqual(partialRefund.special, { ...transferredOwner.special, strength: 7 },
    'refunding rank two reverses only its recorded Strength point');
  assert.deepEqual(partialRefund.skills, {
    ...deletedOwner.skills,
    meleeWeapons: deletedOwner.skills.meleeWeapons - 2,
    unarmed: deletedOwner.skills.unarmed - 2,
  }, 'only skills derived from the removed Strength point are rebased');
  assert.deepEqual(computeCustomPerkEffects(partialRefund, []).skillBonuses, { smallGuns: 4 },
    'the remaining rank keeps its recorded Small Guns bonus without a definition');
  assert.deepEqual(partialRefund.perks[0].appliedCustomPerkGrants?.map(grant => grant.rank), [1, 1],
    'only rank-one grant records remain after a partial refund');

  const allGrantsReversed = reverseCustomPerkOneTimeGrants(transferredOwner, deletedPerkId);
  const fullRefund = {
    ...allGrantsReversed,
    perks: refundPerk(allGrantsReversed.perks, deletedPerkId).perks,
  };
  assert.deepEqual(fullRefund.special, { ...transferredOwner.special, strength: 6 },
    'refunding all ranks reverses only the recorded Strength points');
  assert.deepEqual(fullRefund.skills, {
    ...deletedOwner.skills,
    meleeWeapons: deletedOwner.skills.meleeWeapons - 4,
    unarmed: deletedOwner.skills.unarmed - 4,
  }, 'full refund changes only skills derived from the reversed Strength points');
  assert.equal(fullRefund.perks.length, 0, 'full refund removes the deleted perk entry');
  assert.deepEqual(computeCustomPerkEffects(fullRefund, []).skillBonuses, {},
    'full refund removes every recorded skill bonus without the deleted definition');
});

test('custom NPC race tags survive portable campaign export and import', () => {
  const campaignRaceTags: CampaignRaceTag[] = [
    { id: 'campaign-large-target', label: 'Large Target' },
  ];
  const customTemplate: BestiaryTemplate = {
    ...BUILT_IN_BESTIARY[0],
    id: 'custom-tagged-creature',
    name: 'Tagged Creature',
    isCustom: true,
    raceTags: ['race-feral-ghoul', 'campaign-large-target'],
  };
  const bundle = createCampaignBundle({
    ...state,
    customBestiaryTemplates: [customTemplate],
    campaignRaceTags,
  }, []);
  const imported = parseCampaignFile(JSON.stringify(bundle));

  assert.equal(imported.ok, true);
  if (imported.ok && imported.source === 'portable') {
    assert.deepEqual(imported.bundle.state.customBestiaryTemplates[0].raceTags, customTemplate.raceTags);
    assert.deepEqual(imported.bundle.state.campaignRaceTags, campaignRaceTags);
  }
});

test('named tactical maps round-trip backgrounds, map icons, obstacles, tokens, and crew links', () => {
  const background = 'data:image/png;base64,iVBORw0KGgo=';
  const downtown = createTacticalBoard();
  downtown.backgroundDataUri = background;
  downtown.tokens.push({
    characterId: character.id,
    q: 4,
    r: 6,
    width: 1,
    length: 1,
    facing: 0,
    speedKph: 0,
    mapIconDataUri: background,
  });
  downtown.obstacles.push({
    id: 'downtown-wall',
    name: 'Concrete barrier',
    q: 8,
    r: 7,
    width: 2,
    length: 1,
    facing: 0,
    imageDataUri: background,
    occupiedCells: [{ q: 0, r: 0 }, { q: 1, r: 0 }],
    blocksMovement: true,
    blocksSight: true,
    providesCover: true,
  });
  const sewer = createTacticalBoard();
  sewer.grid = 'square';
  sewer.tokens.push({
    characterId: 'character-2',
    q: 10,
    r: 12,
    width: 1,
    length: 1,
    facing: 0,
    speedKph: 0,
  });
  const tacticalMaps = [
    {
      id: 'downtown',
      name: 'Downtown',
      board: downtown,
      crewLinks: { 'vehicle-1': { pilotCharacterId: 'character-1', gunnerCharacterId: 'character-2' } },
    },
    {
      id: 'sewer',
      name: 'Sewer',
      board: sewer,
      crewLinks: { 'vehicle-1': { pilotCharacterId: 'character-2' } },
    },
  ];
  const bundle = createCampaignBundle({
    ...state,
    tacticalBoard: sewer,
    tacticalMaps,
    activeTacticalMapId: 'sewer',
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(parsed.ok);
  if (!parsed.ok || parsed.source !== 'portable') assert.fail('Expected named tactical maps to import.');
  assert.equal(parsed.bundle.state.activeTacticalMapId, 'sewer');
  assert.deepEqual(parsed.bundle.state.tacticalMaps, tacticalMaps);
});

test('portable campaign export and import preserve textured board model bytes', () => {
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  png.set([0x49, 0x48, 0x44, 0x52], 12);
  new DataView(png.buffer).setUint32(16, 1, false);
  new DataView(png.buffer).setUint32(20, 1, false);
  const glbJson = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: 36 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 12 },
      { buffer: 0, byteOffset: 12, byteLength: png.length },
    ],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    images: [{ bufferView: 1, mimeType: 'image/png' }],
    textures: [{ source: 0 }],
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(glbJson));
  const jsonLength = Math.ceil(jsonBytes.length / 4) * 4;
  const binary = new Uint8Array(36);
  binary.set(png, 12);
  const glbLength = 12 + 8 + jsonLength + 8 + binary.length;
  const glb = new Uint8Array(glbLength);
  const view = new DataView(glb.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, glbLength, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  glb.fill(0x20, 20, 20 + jsonLength);
  glb.set(jsonBytes, 20);
  const binaryOffset = 20 + jsonLength;
  view.setUint32(binaryOffset, binary.length, true);
  view.setUint32(binaryOffset + 4, 0x004e4942, true);
  glb.set(binary, binaryOffset + 8);

  const board = createTacticalBoard();
  const modelDataUri = `data:model/gltf-binary;base64,${bytesToBase64(glb)}`;
  board.tokens.push({
    characterId: 'textured-mini', q: 2, r: 3, width: 1, length: 1, facing: 0, speedKph: 0,
    modelDataUri, modelFormat: 'glb', modelName: 'painted mini',
  });
  const bundle = createCampaignBundle({ ...state, tacticalBoard: board }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(parsed.ok);
  if (parsed.source !== 'portable') assert.fail('Expected a portable campaign');
  assert.equal(parsed.bundle.state.tacticalBoard?.tokens[0].modelDataUri, modelDataUri);
  assert.equal(parsed.bundle.state.tacticalBoard?.tokens[0].modelFormat, 'glb');
});

test('portable campaigns preserve obstacle-library WebP models and 2D fallback artwork', () => {
  const webp = base64ToBytes('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==');
  const binary = new Uint8Array(84);
  binary.set(webp, 36);
  const glbJson = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: 82 }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: webp.length },
    ],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    images: [{ bufferView: 1, mimeType: 'image/webp' }],
    textures: [{ extensions: { EXT_texture_webp: { source: 0 } } }],
    extensionsUsed: ['EXT_texture_webp'],
    extensionsRequired: ['EXT_texture_webp'],
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(glbJson));
  const jsonLength = Math.ceil(jsonBytes.length / 4) * 4;
  const glbLength = 12 + 8 + jsonLength + 8 + binary.length;
  const glb = new Uint8Array(glbLength);
  const view = new DataView(glb.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, glbLength, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  glb.fill(0x20, 20, 20 + jsonLength);
  glb.set(jsonBytes, 20);
  const binaryOffset = 20 + jsonLength;
  view.setUint32(binaryOffset, binary.length, true);
  view.setUint32(binaryOffset + 4, 0x004e4942, true);
  glb.set(binary, binaryOffset + 8);

  const modelDataUri = `data:model/gltf-binary;base64,${bytesToBase64(glb)}`;
  const board = createTacticalBoard();
  board.tokens.push({
    characterId: 'webp-textured-mini', q: 2, r: 3, width: 1, length: 1, facing: 0, speedKph: 0,
    modelDataUri, modelFormat: 'glb', modelName: 'WebP-painted mini',
  });
  const fallbackImage = 'data:image/png;base64,iVBORw0KGgo=';
  const obstacleLibraryItem = {
    id: 'webp-painted-obstacle',
    name: 'WebP-painted obstacle',
    imageDataUri: fallbackImage,
    modelPreviewDataUri: fallbackImage,
    width: 2,
    length: 1,
    modelDataUri,
    modelFormat: 'glb' as const,
    modelName: 'WebP-painted obstacle model',
  };
  board.obstacles.push({
    id: 'webp-obstacle-placement',
    name: obstacleLibraryItem.name,
    libraryItemId: obstacleLibraryItem.id,
    q: 5,
    r: 7,
    width: obstacleLibraryItem.width,
    length: obstacleLibraryItem.length,
    facing: 0,
  });
  const bundle = createCampaignBundle({
    ...state,
    tacticalBoard: board,
    obstacleLibrary: { items: [obstacleLibraryItem], removedPresetIds: [] },
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(parsed.ok);
  if (!parsed.ok || parsed.source !== 'portable') assert.fail('Expected a portable campaign');
  assert.equal(parsed.bundle.state.tacticalBoard?.tokens[0].modelDataUri, modelDataUri);
  const importedLibraryItem = parsed.bundle.state.obstacleLibrary?.items[0];
  assert.ok(importedLibraryItem, 'The portable campaign should restore the obstacle library item.');
  assert.equal(importedLibraryItem.modelDataUri, modelDataUri);
  assert.equal(importedLibraryItem.modelFormat, 'glb');
  assert.equal(importedLibraryItem.modelName, obstacleLibraryItem.modelName);
  assert.equal(importedLibraryItem.imageDataUri, fallbackImage, 'The original 2D artwork remains available as fallback.');
  assert.equal(importedLibraryItem.modelPreviewDataUri, fallbackImage, 'The saved library preview image remains available.');
  assert.equal(parsed.bundle.state.tacticalBoard?.obstacles[0].libraryItemId, obstacleLibraryItem.id);
  assert.deepEqual(
    base64ToBytes(importedLibraryItem.modelDataUri!.split(',')[1]),
    glb,
  );
});

test('portable campaigns retain per-trap silhouette, custom image, and scale settings', () => {
  const icon = readFileSync(new URL('../assets/trap-icons/generic_trap.png', import.meta.url));
  const customTrapImage = `data:image/png;base64,${icon.toString('base64')}`;
  const board = createTacticalBoard();
  board.trapArtworkOverrides = {
    gas_trap: {
      iconId: 'gas_trap',
      imageDataUri: customTrapImage,
      scale: 1.4,
    },
  };

  const bundle = createCampaignBundle({ ...state, tacticalBoard: board }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(parsed.ok);
  if (parsed.source !== 'portable') assert.fail('Expected a portable campaign');
  assert.deepEqual(parsed.bundle.state.tacticalBoard?.trapArtworkOverrides?.gas_trap, {
    iconId: 'gas_trap',
    imageDataUri: customTrapImage,
    scale: 1.4,
  });
});

test('portable campaign round-trips custom vehicle footprints and vehicle map icons', () => {
  const source: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'custom-footprint-car',
    isCustom: true,
    boardHexWidth: 7,
    boardHexLength: 9,
  };
  const board = createTacticalBoard();
  board.tokens.push({
    characterId: source.id,
    q: 2,
    r: 3,
    width: 7,
    length: 9,
    facing: 0,
    speedKph: 0,
    mapIconDataUri: 'data:image/png;base64,iVBORw0KGgo=',
  });
  const bundle = createCampaignBundle({
    ...state,
    customVehicles: [source],
    tacticalBoard: board,
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(parsed.ok);
  if (!parsed.ok || parsed.source !== 'portable') assert.fail('Expected the custom vehicle campaign to round-trip.');
  assert.equal(parsed.bundle.state.customVehicles?.[0].boardHexWidth, 7);
  assert.equal(parsed.bundle.state.customVehicles?.[0].boardHexLength, 9);
  assert.equal(parsed.bundle.state.tacticalBoard?.tokens[0].mapIconDataUri, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(parsed.bundle.state.tacticalBoard?.tokens[0].width, 7);
  assert.equal(parsed.bundle.state.tacticalBoard?.tokens[0].length, 9);
});

test('older campaigns without custom vehicle footprints or map icons use category defaults', () => {
  const oldVehicle = { ...BUILT_IN_VEHICLES[0], id: 'legacy-custom-car', isCustom: true };
  delete (oldVehicle as Partial<VehicleProfile>).boardHexWidth;
  delete (oldVehicle as Partial<VehicleProfile>).boardHexLength;
  const board = createTacticalBoard();
  board.tokens.push({
    characterId: oldVehicle.id,
    q: 0,
    r: 0,
    width: 2,
    length: 3,
    facing: 0,
    speedKph: 0,
  });
  const bundle = createCampaignBundle({ ...state, customVehicles: [oldVehicle], tacticalBoard: board }, []);
  const oldPortable = JSON.parse(JSON.stringify(bundle)) as typeof bundle;
  delete oldPortable.state.customVehicles?.[0].boardHexWidth;
  delete oldPortable.state.customVehicles?.[0].boardHexLength;
  delete oldPortable.state.tacticalBoard?.tokens[0].mapIconDataUri;

  const parsed = parseCampaignFile(JSON.stringify(oldPortable));
  assert.ok(parsed.ok);
  if (!parsed.ok || parsed.source !== 'portable') assert.fail('Expected the older campaign to remain importable.');
  const importedVehicle = parsed.bundle.state.customVehicles?.[0];
  assert.ok(importedVehicle);
  assert.deepEqual(vehicleBoardFootprint(importedVehicle), { width: 2, length: 5 });
  assert.equal(parsed.bundle.state.tacticalBoard?.tokens[0].mapIconDataUri, undefined);
});

test('invalid vehicle map icons are discarded without losing unrelated campaign assets', async () => {
  const vehicle = { ...BUILT_IN_VEHICLES[0], id: 'vehicle-with-bad-map-icon', isCustom: true };
  const board = createTacticalBoard();
  board.backgroundDataUri = 'data:image/png;base64,iVBORw0KGgo=';
  board.backgroundTextureColumns = board.columns;
  board.backgroundTextureRows = board.rows;
  board.tokens.push({
    characterId: vehicle.id,
    q: 1,
    r: 2,
    width: 2,
    length: 3,
    facing: 0,
    speedKph: 0,
    imageDataUri: 'data:image/png;base64,iVBORw0KGgo=',
    mapIconDataUri: 'data:image/png;base64,not-a-valid-image',
  });
  const portrait = vehiclePortraitAsset(vehicle.id, 'image/png', 'AQID');
  assert.ok(portrait);
  const bundle = createCampaignBundle({
    ...state,
    customVehicles: [vehicle],
    tacticalBoard: board,
  }, [portrait]);

  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(parsed.ok);
  if (!parsed.ok || parsed.source !== 'portable') assert.fail('Expected the campaign with a bad optional icon to import.');
  assert.equal(parsed.bundle.state.tacticalBoard?.tokens[0].mapIconDataUri, undefined);
  assert.equal(parsed.bundle.state.tacticalBoard?.tokens[0].imageDataUri, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(parsed.bundle.state.tacticalBoard?.backgroundDataUri, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(parsed.bundle.state.tacticalBoard?.backgroundTextureColumns, board.columns);
  assert.equal(parsed.bundle.state.tacticalBoard?.backgroundTextureRows, board.rows);
  assert.equal(parsed.bundle.assets.length, 1);
  assert.equal(parsed.bundle.assets[0].kind, 'vehicle-portrait');

  const restored = await restoreCampaignPortraits(parsed.bundle, async asset => `restored://${portraitOwnerId(asset)}`);
  assert.equal(restored.restored, 1);
  assert.equal(restored.state.customVehicles?.[0].portrait, `restored://${vehicle.id}`);
});

test('large campaign files trigger a warning threshold but are not rejected by JSON parsing', () => {
  const threshold = PORTABLE_FILE_SIZE_WARNING_THRESHOLD_BYTES;
  assert.equal(portableFileNeedsSizeWarning(threshold - 1), false);
  assert.equal(portableFileNeedsSizeWarning(threshold), false);
  assert.equal(portableFileNeedsSizeWarning(threshold + 1), true);

  const largeCampaignJson = {
    length: threshold + 1,
    toString: () => JSON.stringify(createCampaignBundle(state, [])),
  } as unknown as string;
  const largeIndividualJson = {
    length: threshold + 1,
    toString: () => JSON.stringify(createCharacterBundle(character, [], [])),
  } as unknown as string;
  assert.equal(parseCampaignFile(largeCampaignJson).ok, true);
  assert.equal(parseIndividualFile(largeIndividualJson).ok, true);
});

test('combat voice and custom weapon sound selections survive portable exports', () => {
  const voicedCharacter = { ...character, combatSoundProfileId: 'humanFemale' as const };
  const selectedWeapon = { ...customWeapon, combatSoundProfileId: 'akRifle' as const };
  const customVoiceProfile = {
    id: 'voice-raider',
    label: 'Raider',
    description: 'Custom campaign voice',
    hitAudioDataUri: 'data:audio/mpeg;base64,AQID',
    downAudioDataUri: 'data:audio/mpeg;base64,BAUG',
  };

  const individual = createCharacterBundle(voicedCharacter, [selectedWeapon], [customArmor]);
  const parsedIndividual = parseIndividualFile(JSON.stringify(individual));
  assert.equal(parsedIndividual.ok, true);
  if (parsedIndividual.ok && parsedIndividual.kind === 'character') {
    assert.equal(parsedIndividual.bundle.character.combatSoundProfileId, 'humanFemale');
    assert.equal(parsedIndividual.bundle.customWeapons[0].combatSoundProfileId, 'akRifle');
  }

  const campaign = createCampaignBundle({
    ...state,
    characters: [voicedCharacter],
    customWeapons: [selectedWeapon],
    customCombatVoiceProfiles: [customVoiceProfile],
  }, []);
  const parsedCampaign = parseCampaignFile(JSON.stringify(campaign));
  assert.equal(parsedCampaign.ok, true);
  if (parsedCampaign.ok && parsedCampaign.source === 'portable') {
    assert.equal(parsedCampaign.bundle.state.characters[0].combatSoundProfileId, 'humanFemale');
    assert.equal(parsedCampaign.bundle.state.customWeapons[0].combatSoundProfileId, 'akRifle');
    assert.deepEqual(parsedCampaign.bundle.state.customCombatVoiceProfiles, [customVoiceProfile]);
  }
});

test('edited campaign weapon sound profiles and their validated audio survive portable export and import', () => {
  const customProfile: CustomCombatWeaponSoundProfile = {
    id: 'weapon_sound_custom_pulse',
    label: 'Renamed pulse carbine',
    audioDataUri: 'data:audio/wav;base64,BAUGBwg=',
  };
  const selectedWeapon = { ...customWeapon, combatSoundProfileId: customProfile.id };
  const bundle = createCampaignBundle({
    ...state,
    customWeapons: [selectedWeapon],
    customCombatWeaponSoundProfiles: [customProfile],
  }, []);
  const imported = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(imported.ok, true);
  if (imported.ok && imported.source === 'portable') {
    assert.equal(imported.bundle.state.customWeapons[0].combatSoundProfileId, customProfile.id);
    assert.deepEqual(imported.bundle.state.customCombatWeaponSoundProfiles, [customProfile]);
  }

  const unsafe = structuredClone(bundle);
  unsafe.state.customCombatWeaponSoundProfiles![0].audioDataUri = 'https://example.invalid/sound.mp3';
  assert.equal(parseCampaignFile(JSON.stringify(unsafe)).ok, false);
});

test('portable campaign transfers and reloads preserve custom clip durations and burst timing', async () => {
  const customProfiles: CustomCombatWeaponSoundProfile[] = [
    {
      id: 'weapon_sound_short_transfer',
      label: 'Short transfer clip',
      audioDataUri: 'data:audio/mpeg;base64,AQID',
      durationMs: 1200,
    },
    {
      id: 'weapon_sound_long_transfer',
      label: 'Long transfer clip',
      audioDataUri: 'data:audio/wav;base64,BAUGBwg=',
      durationMs: 2400,
    },
  ];
  const bundle = createCampaignBundle({
    ...state,
    customCombatWeaponSoundProfiles: customProfiles,
    customWeapons: [
      { ...customWeapon, combatSoundProfileId: customProfiles[0].id },
      { ...unrelatedWeapon, combatSoundProfileId: customProfiles[1].id },
    ],
  }, []);
  const imported = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(imported.ok && imported.source === 'portable');
  if (!imported.ok || imported.source !== 'portable') return;
  assert.deepEqual(imported.bundle.state.customCombatWeaponSoundProfiles, customProfiles);

  const snapshots = new Map<string, string>();
  const storage = {
    setItem: async (key: string, value: string) => { snapshots.set(key, value); },
    getItem: async (key: string) => snapshots.get(key) ?? null,
  };
  assert.equal(
    await saveCampaignSnapshot(storage, 'campaign', JSON.stringify(imported.bundle.state)),
    true,
  );
  const savedCampaign = await loadCampaignSnapshot(storage, 'campaign');
  assert.ok(savedCampaign, 'the imported campaign snapshot is available after saving');
  const reloaded = JSON.parse(savedCampaign) as CampaignStateSnapshot;
  const reloadedProfiles = reloaded.customCombatWeaponSoundProfiles ?? [];

  for (const expected of customProfiles) {
    const profileData = reloadedProfiles.find(profile => profile.id === expected.id);
    assert.ok(profileData, `${expected.id} remains attached to its embedded audio`);
    assert.equal(profileData.audioDataUri, expected.audioDataUri);
    assert.equal(profileData.durationMs, expected.durationMs);

    const soundProfile = getCombatWeaponSoundProfile(expected.id, reloadedProfiles);
    assert.ok(soundProfile, `${expected.id} resolves after reload`);
    assert.equal(soundProfile.tailMs, expected.durationMs);
    const intervalMs = getCombatWeaponSoundPlaybackIntervalMs(soundProfile, 6);
    assert.equal(intervalMs, Math.max(soundProfile.intervalMs, Math.ceil(expected.durationMs! / 3)));
    assert.ok(
      intervalMs * COMBAT_WEAPON_SOUND_MAX_OVERLAPPING_TAILS >= expected.durationMs!,
      `${expected.id} burst spacing reserves playback through its measured duration`,
    );
    assert.deepEqual(
      getAvailableCombatAttackSoundPlayer(
        [expected.durationMs!, expected.durationMs!, expected.durationMs!],
        expected.durationMs! - 1,
      ),
      { playerIndex: null, delayMs: 1 },
      `${expected.id} players remain reserved until its measured tail ends`,
    );
  }

  const olderBundle = structuredClone(bundle);
  for (const profile of olderBundle.state.customCombatWeaponSoundProfiles ?? []) {
    delete (profile as CustomCombatWeaponSoundProfile & { durationMs?: number }).durationMs;
  }
  const olderImport = parseCampaignFile(JSON.stringify(olderBundle));
  assert.ok(olderImport.ok && olderImport.source === 'portable',
    'campaigns created before clip durations were recorded remain importable');
  if (olderImport.ok && olderImport.source === 'portable') {
    assert.equal(olderImport.bundle.state.customCombatWeaponSoundProfiles?.[0].durationMs, undefined);
  }
});

test('character exports carry only linked custom weapon sounds and resolve them on import', () => {
  const linkedProfile: CustomCombatWeaponSoundProfile = {
    id: 'weapon_sound_character_rifle',
    label: 'Courier rifle',
    audioDataUri: 'data:audio/wav;base64,BAUGBwg=',
  };
  const unrelatedProfile: CustomCombatWeaponSoundProfile = {
    id: 'weapon_sound_unrelated',
    label: 'Unrelated weapon',
    audioDataUri: 'data:audio/mpeg;base64,AQID',
  };
  const linkedWeapon: Weapon = {
    ...customWeapon,
    combatSoundProfileId: linkedProfile.id,
  };
  const unrelatedLinkedWeapon: Weapon = {
    ...unrelatedWeapon,
    combatSoundProfileId: unrelatedProfile.id,
  };
  const voicedCharacter: Character = {
    ...character,
    combatSoundProfileId: 'humanFemale',
  };
  const exported = createCharacterBundle(
    voicedCharacter,
    [linkedWeapon, unrelatedLinkedWeapon],
    [],
    null,
    [],
    [],
    [linkedProfile, unrelatedProfile],
  );
  assert.deepEqual(exported.customCombatWeaponSoundProfiles, [linkedProfile]);

  const parsed = parseIndividualFile(JSON.stringify(exported));
  assert.ok(parsed.ok && parsed.kind === 'character');
  if (!parsed.ok || parsed.kind !== 'character') return;
  assert.equal(parsed.bundle.character.combatSoundProfileId, 'humanFemale');
  assert.equal(parsed.bundle.customWeapons[0].combatSoundProfileId, linkedProfile.id);
  assert.deepEqual(parsed.bundle.customCombatWeaponSoundProfiles, [linkedProfile]);

  const invalidProfile = structuredClone(exported);
  invalidProfile.customCombatWeaponSoundProfiles![0].audioDataUri = 'https://example.invalid/audio.wav';
  assert.equal(parseIndividualFile(JSON.stringify(invalidProfile)).ok, false);
  const unreferencedProfile = structuredClone(exported);
  unreferencedProfile.customCombatWeaponSoundProfiles![0].id = unrelatedProfile.id;
  assert.equal(parseIndividualFile(JSON.stringify(unreferencedProfile)).ok, false);

  const previousProfile: CustomCombatWeaponSoundProfile = {
    ...linkedProfile,
    label: 'Destination rifle',
  };
  const current = {
    ...state,
    customWeapons: [customWeapon],
    customArmor: [customArmor],
    customAmmo: [],
    campaignRaceTags: [],
    customCombatWeaponSoundProfiles: [previousProfile],
  };
  const keepExisting = applyPortableCharacterBundle(
    current,
    parsed.bundle,
    'replace',
    true,
    candidate => candidate,
    { [linkedProfile.id]: 'keep' },
  );
  assert.deepEqual(keepExisting.customCombatWeaponSoundProfiles, [previousProfile]);
  const replaceExisting = applyPortableCharacterBundle(
    current,
    parsed.bundle,
    'replace',
    true,
    candidate => candidate,
    { [linkedProfile.id]: 'replace' },
  );
  assert.deepEqual(replaceExisting.customCombatWeaponSoundProfiles, [linkedProfile]);
});

test('portable campaign round-trips loot and encounter ranges, weights, and map markers', () => {
  const lootTable: CampaignTable = {
    id: 'loot-supplies',
    name: 'Supply Cache',
    description: 'A weighted loot table',
    rollCountMin: 2,
    rollCountMax: 5,
    entries: [
      { id: 'water', name: 'Purified Water', description: 'Capped bottles', weight: 7, quantityMin: 1, quantityMax: 3 },
      { id: 'stimpak', name: 'Stimpak', description: 'Medical supplies', weight: 2, quantityMin: 2, quantityMax: 6 },
    ],
  };
  const encounterTable: CampaignTable = {
    id: 'encounters-road',
    name: 'Road Encounters',
    description: 'A campaign encounter table',
    rollCountMin: 1,
    rollCountMax: 4,
    entries: [
      { id: 'raiders', name: 'Raiders', description: 'A small patrol', weight: 3, quantityMin: 1, quantityMax: 2 },
      { id: 'geckos', name: 'Geckos', description: 'A hungry pack', weight: 9, quantityMin: 2, quantityMax: 5 },
    ],
  };
  const campaignMap: CampaignMap = {
    id: 'map-junction',
    name: 'Junction',
    description: 'The party approach',
    imageDataUri: 'data:image/png;base64,aGVsbG8=',
    imageWidth: 2400,
    imageHeight: 1600,
    markerIcons: [{
      id: 'marker-custom-city',
      name: 'Settlement',
      imageDataUri: 'data:image/png;base64,aWNvbg==',
    }],
    locations: [{ id: 'north-gate', name: 'North Gate', description: 'Road entrance', iconId: 'marker-custom-city', x: 0.15, y: 0.3 }],
    party: [
      { characterId: 'character-1', x: 0.4, y: 0.6 },
      { characterId: 'character-2', x: 0.45, y: 0.65 },
    ],
  };
  const bundle = createCampaignBundle({
    ...state,
    lootTables: [lootTable],
    encounterTables: [encounterTable],
    campaignMaps: [campaignMap],
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));

  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') {
    assert.fail('Expected the campaign file to round-trip as a portable bundle.');
  }
  assert.deepEqual(parsed.bundle.state.lootTables, [lootTable]);
  assert.deepEqual(parsed.bundle.state.encounterTables, [encounterTable]);
  assert.deepEqual(parsed.bundle.state.campaignMaps, [campaignMap]);
});

test('portable campaign round-trips custom trap blast settings and zone ranges', () => {
  const customTrap: Weapon = {
    ...weaponTemplate,
    id: 'custom-trap',
    name: 'Custom Trap',
    category: 'minesTraps',
    hasBlastRadius: true,
    areaRangeUnit: 'hex',
    customAreaEffects: [{
      id: 'blast',
      label: 'Blast',
      kind: 'explosion',
      damageType: 'explosion',
      damageDieCount: 1,
      damageDie: 8,
      damageBonus: 2,
      radius: 4,
    }],
  };
  const bundle = createCampaignBundle({
    ...state,
    customWeapons: [customTrap],
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));

  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') {
    assert.fail('Expected the exported campaign to import as a portable bundle.');
  }
  assert.deepEqual(parsed.bundle.state.customWeapons, [customTrap]);
  assert.equal(createCustomWeaponAreaDamageProfiles(parsed.bundle.state.customWeapons)[0].effects[0].radius, 4);
});

test('portable campaigns keep custom ammunition blast settings and recreate matching combat zones', () => {
  const customAmmo: AmmoType = {
    id: 'custom-pulse-round',
    name: 'Custom Pulse Round',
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
  const disabledBlastAmmo: AmmoType = {
    ...customAmmo,
    id: 'custom-disabled-blast-round',
    name: 'Custom Disabled Blast Round',
    hasBlastRadius: false,
  };
  const customMine: Weapon = {
    ...customWeapon,
    id: 'custom-pulse-mine',
    name: 'Pulse Mine',
    category: 'minesTraps',
    hasBlastRadius: true,
    emp: true,
    customAreaEffects: [{
      id: 'blast', label: 'Blast', kind: 'explosion', damageType: 'explosion',
      damageDieCount: 1, damageDie: 6, damageBonus: 0,
    }],
  };
  const bundle = createCampaignBundle({
    ...state,
    customAmmo: [customAmmo, disabledBlastAmmo],
    customWeapons: [customMine],
  }, []);
  assert.deepEqual(bundle.state.customAmmo, [customAmmo, disabledBlastAmmo]);
  const parsed = parseCampaignFile(JSON.stringify(bundle));

  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') {
    assert.fail('Expected the exported EMP campaign to import as a portable bundle.');
  }
  assert.equal(parsed.bundle.state.customAmmo?.[0].emp, true);
  assert.equal(parsed.bundle.state.customAmmo?.[0].hasBlastRadius, true);
  assert.equal(parsed.bundle.state.customAmmo?.[1].hasBlastRadius, false);
  assert.deepEqual(parsed.bundle.state.customAmmo?.[0].areaEffects, customAmmo.areaEffects);
  assert.equal(parsed.bundle.state.customAmmo?.[0].areaRangeUnit, 'm');
  assert.equal(parsed.bundle.state.customWeapons[0].emp, true);
  assert.equal(parsed.bundle.state.customWeapons[0].hasBlastRadius, true);
  assert.equal(parsed.bundle.state.customWeapons[0].customAreaEffects?.[0].id, 'blast');
  const originalProfile = createCustomAmmoAreaDamageProfiles([customAmmo])[0];
  const importedProfile = createCustomAmmoAreaDamageProfiles(parsed.bundle.state.customAmmo ?? [])[0];
  assert.deepEqual(importedProfile, originalProfile);
  assert.deepEqual(
    buildAreaDamageZones(importedProfile, {}, { blast: 8, concussion: 0 }),
    buildAreaDamageZones(originalProfile, {}, { blast: 8, concussion: 0 }),
  );
  assert.deepEqual(createCustomAmmoAreaDamageProfiles([disabledBlastAmmo]), []);

  const invalid = JSON.parse(JSON.stringify(bundle)) as typeof bundle;
  (invalid.state.customAmmo![0] as unknown as { emp: unknown }).emp = 'yes';
  assert.equal(parseCampaignFile(JSON.stringify(invalid)).ok, false);
});

test('older campaign files without custom ammunition still import', () => {
  const bundle = createCampaignBundle(state, []);
  const olderPortable = { ...bundle, state: { ...bundle.state } };
  delete olderPortable.state.customAmmo;
  const portableResult = parseCampaignFile(JSON.stringify(olderPortable));
  assert.equal(portableResult.ok, true);
  if (portableResult.ok && portableResult.source === 'portable') {
    assert.equal(portableResult.bundle.state.customAmmo, undefined);
  }

  const olderLegacyState = { ...state } as typeof state & { customAmmo?: AmmoType[] };
  delete olderLegacyState.customAmmo;
  const legacyResult = parseCampaignFile(JSON.stringify(olderLegacyState));
  assert.equal(legacyResult.ok, true);
  if (legacyResult.ok && legacyResult.source === 'legacy') {
    assert.equal(legacyResult.state.customAmmo, undefined);
  }
});

test('campaign exports preserve ordered combat log entries and reject malformed entries', () => {
  const combatLogEntries = [
    {
      id: 'log-1',
      createdAt: 1000,
      kind: 'attack' as const,
      attackerId: 'character-1',
      defenderId: 'character-2',
      text: 'Courier attacks Raider with Rifle...',
    },
    {
      id: 'log-2',
      createdAt: 1001,
      kind: 'damage' as const,
      attackerId: 'character-1',
      defenderId: 'character-2',
      text: 'Courier hits! Raider takes 8 normal damage!',
    },
  ];
  const bundle = createCampaignBundle({ ...state, combatLogEntries }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.source === 'portable') {
    assert.deepEqual(parsed.bundle.state.combatLogEntries, combatLogEntries);
  }

  const malformed = JSON.parse(JSON.stringify(bundle)) as typeof bundle;
  (malformed.state.combatLogEntries![0] as unknown as { kind: string }).kind = 'unknown';
  assert.equal(parseCampaignFile(JSON.stringify(malformed)).ok, false);
});

test('campaign imports normalize invalid or missing blast ranges without changing printed ranges', () => {
  const bundle = createCampaignBundle({
    ...state,
    areaProfileRangeOverrides: { 'ammo:rocket_explosive': { main: 45 } },
  }, []);
  const malformed = JSON.parse(JSON.stringify(bundle)) as typeof bundle;
  (malformed as unknown as { state: Record<string, unknown> }).state.areaProfileRangeOverrides = {
    'ammo:rocket_explosive': { main: 45, concussion: -2, fragmentation: 'far' },
    'ammo:51mm_explosive_mortar': { main: 999 },
    invalid: ['not', 'a', 'profile'],
  };

  const parsed = parseCampaignFile(JSON.stringify(malformed));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') {
    assert.fail('Expected malformed optional blast ranges to be normalized during import.');
  }
  assert.deepEqual(parsed.bundle.state.areaProfileRangeOverrides, {
    'ammo:rocket_explosive': { main: 45 },
    'ammo:51mm_explosive_mortar': { main: 999 },
  });

  const mortar = EXPLOSIVE_AMMO_AREA_PROFILES.find(profile => profile.id === 'ammo:51mm_explosive_mortar')!;
  assert.equal(areaProfileRange(mortar, mortar.effects[0], parsed.bundle.state.areaProfileRangeOverrides!), 20);

  const missing = { ...bundle, state: { ...bundle.state } };
  delete missing.state.areaProfileRangeOverrides;
  const importedMissing = parseCampaignFile(JSON.stringify(missing));
  assert.equal(importedMissing.ok, true);
  if (importedMissing.ok && importedMissing.source === 'portable') {
    assert.deepEqual(importedMissing.bundle.state.areaProfileRangeOverrides, {});
  }
  assert.deepEqual(normalizeAreaProfileRangeOverrides(undefined), {});
  assert.deepEqual(normalizeAreaProfileRangeOverrides({ rocket_explosive: { main: Infinity, concussion: 12.5 } }), {});
});

test('campaign portrait assets restore only to their matching character id', async () => {
  const asset = portraitAsset(character.id, 'image/jpeg', 'AQID');
  assert.ok(asset);
  const bundle = createCampaignBundle(state, [asset]);
  assert.equal(bundle.state.characters[0].portrait, undefined);
  assert.deepEqual(bundle.state.characters[0].portraitOffset, { x: 0.25, y: 0.75 });

  const restored = await restoreCampaignPortraits(bundle, async image =>
    `restored://${portraitOwnerId(image)}/${image.mimeType}`);
  assert.equal(restored.restored, 1);
  assert.equal(restored.failed, 0);
  assert.equal(restored.state.characters[0].portrait, 'restored://character-1/image/jpeg');
  assert.equal(restored.state.characters[1].portrait, undefined);
});

test('campaign portrait restoration reports progress before committing the imported state', async () => {
  const first = portraitAsset(character.id, 'image/jpeg', 'AQID');
  const second = portraitAsset('character-2', 'image/jpeg', 'BAUG');
  assert.ok(first && second);
  const bundle = createCampaignBundle({
    ...state,
    characters: [character, { ...character, id: 'character-2', name: 'Second Courier' }],
  }, [first, second]);
  const progress: string[] = [];
  let committed = false;

  await restoreAndCommitCampaign(
    bundle,
    async asset => `restored://${portraitOwnerId(asset)}`,
    async (importedState): Promise<{ ok: boolean }> => {
      committed = true;
      assert.equal(importedState.characters[0].portrait, 'restored://character-1');
      assert.equal(importedState.characters[1].portrait, 'restored://character-2');
      return { ok: true };
    },
    () => {},
    (): { ok: boolean } => ({ ok: false }),
    update => progress.push(`${update.stage}:${update.completed}/${update.total}`),
  );

  assert.equal(committed, true);
  assert.deepEqual(progress, [
    'portraits:0/2',
    'portraits:1/2',
    'portraits:1/2',
    'portraits:2/2',
    'commit:2/2',
  ]);
});

test('an unreadable portrait does not block the rest of a campaign import', async () => {
  const asset = portraitAsset(character.id, 'image/png', 'AQID');
  assert.ok(asset);
  const restored = await restoreCampaignPortraits(
    createCampaignBundle(state, [asset]),
    async () => { throw new Error('unreadable'); },
  );
  assert.equal(restored.restored, 0);
  assert.equal(restored.failed, 1);
  assert.equal(restored.state.characters.length, 2);
});

test('a failed vehicle portrait does not block other campaign portraits', async () => {
  const characterAsset = portraitAsset(character.id, 'image/png', 'AQID');
  const brokenVehicle = { ...BUILT_IN_VEHICLES[0], id: 'broken-photo-vehicle', name: 'Broken Photo Vehicle', isCustom: true };
  const validVehicle = { ...BUILT_IN_VEHICLES[0], id: 'valid-photo-vehicle', name: 'Valid Photo Vehicle', isCustom: true };
  const brokenVehicleAsset = vehiclePortraitAsset(brokenVehicle.id, 'image/png', 'BAUG');
  const validVehicleAsset = vehiclePortraitAsset(validVehicle.id, 'image/png', 'BwgJ');
  assert.ok(characterAsset && brokenVehicleAsset && validVehicleAsset);

  const source = createCampaignBundle(
    { ...state, customVehicles: [brokenVehicle, validVehicle] },
    [characterAsset, brokenVehicleAsset, validVehicleAsset],
  );
  const parsed = parseCampaignFile(JSON.stringify(source));
  assert.ok(parsed.ok && parsed.source === 'portable');
  if (!parsed.ok || parsed.source !== 'portable') return;

  let committedState: CampaignStateSnapshot | undefined;
  const outcome = await restoreAndCommitCampaign<{ ok: boolean; message?: string }>(
    parsed.bundle,
    async asset => {
      if (asset.kind === 'vehicle-portrait' && asset.vehicleId === brokenVehicle.id) {
        throw new Error('simulated vehicle portrait restoration failure');
      }
      return `restored://${portraitOwnerId(asset)}`;
    },
    async importedState => {
      committedState = importedState;
      return { ok: true };
    },
    () => {},
    (failures): { ok: boolean; message?: string } => ({
      ok: false,
      message: `${failures.length} portrait restoration failed.`,
    }),
    undefined,
    { allowPartialRestore: true },
  );

  assert.equal(outcome.result.ok, true, 'the campaign commits when partial portrait restoration is allowed');
  assert.equal(outcome.restoration.restored, 2);
  assert.equal(outcome.restoration.failed, 1);
  assert.deepEqual(outcome.restoration.failures, [{ kind: 'vehicle', name: brokenVehicle.name }]);
  assert.equal(committedState?.characters[0]?.portrait, `restored://${character.id}`);
  assert.equal(
    committedState?.customVehicles?.find(vehicle => vehicle.id === validVehicle.id)?.portrait,
    `restored://${validVehicle.id}`,
  );
  assert.equal(
    committedState?.customVehicles?.find(vehicle => vehicle.id === brokenVehicle.id)?.portrait,
    undefined,
  );
});

test('failed character preparation leaves the active campaign and saved snapshot unchanged', () => {
  const importedTag: CampaignRaceTag = { id: 'new-race-tag', label: 'New Race Tag' };
  const importedCharacter = {
    ...character,
    name: 'Imported Courier',
    raceTags: [importedTag.id],
  };
  const importedWeapon = { ...customWeapon, name: 'Imported Courier Rifle' };
  const importedArmor = { ...customArmor, name: 'Imported Courier Coat' };
  const bundle = createCharacterBundle(
    importedCharacter,
    [importedWeapon],
    [importedArmor],
    undefined,
    [importedTag],
  );
  const before = {
    campaignName: 'Current campaign',
    characters: [character],
    customWeapons: [customWeapon],
    customArmor: [customArmor],
    customAmmo: [] as AmmoType[],
    campaignRaceTags: [] as CampaignRaceTag[],
  };
  let activeCampaign = before;
  let savedCampaign = JSON.stringify(before);

  assert.throws(() => {
    const nextCampaign = applyPortableCharacterBundle(
      activeCampaign,
      bundle,
      'replace',
      true,
      candidate => {
        assert.equal(candidate.customWeapons[0].name, importedWeapon.name);
        assert.equal(candidate.customArmor[0].name, importedArmor.name);
        assert.deepEqual(candidate.campaignRaceTags, [importedTag]);
        throw new Error('Injected failure while preparing the imported character.');
      },
    );
    activeCampaign = nextCampaign;
    savedCampaign = JSON.stringify(nextCampaign);
  }, /Injected failure/);

  assert.equal(activeCampaign, before, 'the failed transaction is never committed as active state');
  assert.deepEqual(activeCampaign.characters, [character], 'the active character remains unchanged');
  assert.deepEqual(activeCampaign.customWeapons, [customWeapon], 'linked weapons remain unchanged');
  assert.deepEqual(activeCampaign.customArmor, [customArmor], 'linked armor remains unchanged');
  assert.equal(JSON.stringify(activeCampaign), savedCampaign, 'the saved campaign snapshot remains unchanged');
});

test('legacy campaign JSON remains accepted', () => {
  const parsed = parseCampaignFile(JSON.stringify(state));
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.source, 'legacy');
});

test('legacy campaigns reject duplicate custom vehicle IDs before commit', async () => {
  const firstVehicle = {
    ...BUILT_IN_VEHICLES[0],
    id: 'legacy-custom-vehicle',
    isCustom: true,
  };
  const duplicateVehicle = { ...firstVehicle, name: `${firstVehicle.name} Copy` };
  const duplicateCampaign = {
    ...state,
    customVehicles: [firstVehicle, duplicateVehicle],
  };
  let duplicateCommitCalled = false;

  const rejected = await withParsedCampaignFile(
    JSON.stringify(duplicateCampaign),
    () => {
      duplicateCommitCalled = true;
    },
  );

  assert.equal(rejected.ok, false);
  assert.equal(duplicateCommitCalled, false, 'invalid legacy campaigns are rejected before commit');

  const validCampaign = {
    ...state,
    customVehicles: [
      firstVehicle,
      { ...firstVehicle, id: 'legacy-custom-vehicle-2', name: `${firstVehicle.name} Two` },
    ],
  };
  let validCommitCalled = false;

  const imported = await withParsedCampaignFile(
    JSON.stringify(validCampaign),
    parsed => {
      validCommitCalled = true;
      assert.equal(parsed.source, 'legacy');
      return parsed.source;
    },
  );

  assert.deepEqual(imported, { ok: true, result: 'legacy' });
  assert.equal(validCommitCalled, true, 'legacy campaigns with unique vehicle IDs remain importable');
});

test('portable campaigns preserve custom consumable catalog entries and reject malformed ones', () => {
  const consumable = {
    id: 'custom-tonic',
    name: 'Sunset Tonic',
    category: 'drink',
    value: 25,
    description: 'A bitter homemade drink.',
    effectText: 'The GM determines its effects.',
    isCustom: true,
  } as const;
  const bundle = createCampaignBundle({ ...state, customConsumables: [consumable] }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));

  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.source === 'portable') {
    assert.deepEqual(parsed.bundle.state.customConsumables, [consumable]);
  }

  const malformed = {
    ...bundle,
    state: { ...bundle.state, customConsumables: [{ ...consumable, category: 'weapon' }] },
  };
  assert.equal(parseCampaignFile(JSON.stringify(malformed)).ok, false);
});

test('portable campaigns preserve custom tool effects and reject invalid skill rules', () => {
  const tool: CustomToolProfile = {
    id: 'custom-tool-field-kit',
    name: 'Field Dressing Kit',
    weight: 2,
    description: 'A portable kit for treating injuries.',
    behavior: { kind: 'automaticSuccess', skill: 'firstAid', usesPerItem: 3 },
    isCustom: true,
  };
  const bundle = createCampaignBundle({
    ...state,
    customTools: [tool],
    characters: [{
      ...character,
      inventoryItems: [{ category: 'tool', itemId: tool.id, quantity: 1, toolUsesRemaining: 2 }],
    }],
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));

  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.source === 'portable') {
    assert.deepEqual(parsed.bundle.state.customTools, [tool]);
    assert.equal(parsed.bundle.state.characters[0].inventoryItems?.[0].toolUsesRemaining, 2);
  }

  const malformed = {
    ...bundle,
    state: {
      ...bundle.state,
      customTools: [{ ...tool, behavior: { kind: 'automaticSuccess', skill: 'unknown', usesPerItem: 3 } }],
    },
  };
  assert.equal(parseCampaignFile(JSON.stringify(malformed)).ok, false);
  const invalidCharges = {
    ...bundle,
    state: {
      ...bundle.state,
      characters: [{
        ...character,
        inventoryItems: [{ category: 'tool', itemId: tool.id, quantity: 1, toolUsesRemaining: -1 }],
      }],
    },
  };
  assert.equal(parseCampaignFile(JSON.stringify(invalidCharges)).ok, false);
});

test('portable campaign round-trips injury attribution, descriptions, and effects', () => {
  const injury = {
    id: 'injury-1',
    location: 'leftArm' as const,
    severity: 'crippled' as const,
    description: 'The left arm is crippled.',
    toHitPenalty: -2,
    skillPenalty: { smallGuns: -2 },
    movementPenalty: 0,
    isActive: true,
    source: 'Raider with Hunting Rifle',
  };
  const campaign = createCampaignBundle({
    ...state,
    characters: [{ ...character, injuries: [injury] }],
  }, []);

  assert.equal(campaign.state.characters[0].injuries[0].source, injury.source);
  const parsed = parseCampaignFile(JSON.stringify(campaign));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.source === 'portable') {
    const importedInjury = parsed.bundle.state.characters[0].injuries[0];
    assert.deepEqual(importedInjury, injury);
    assert.equal(getInjuryCauseText(importedInjury.source), 'Caused by: Raider with Hunting Rifle');
  }
});

test('all supported injury locations survive campaign and character imports', () => {
  const locations = [
    'head', 'torso', 'groin', 'eyes',
    'leftArm', 'rightArm', 'leftLeg', 'rightLeg',
  ] as const;
  const injuries = locations.map(location => ({
    id: `injury-${location}`,
    location,
    severity: 'crippled' as const,
    description: `${location} injury`,
    toHitPenalty: 0,
    skillPenalty: {},
    movementPenalty: 0,
    isActive: true,
  }));

  const campaign = createCampaignBundle({
    ...state,
    characters: [{ ...character, injuries }],
  }, []);
  const campaignImport = parseCampaignFile(JSON.stringify(campaign));
  assert.equal(campaignImport.ok, true);
  if (campaignImport.ok && campaignImport.source === 'portable') {
    assert.deepEqual(
      campaignImport.bundle.state.characters[0].injuries.map(injury => injury.location),
      locations,
    );
  }

  const individual = createCharacterBundle({ ...character, injuries }, [], []);
  const characterImport = parseIndividualFile(JSON.stringify(individual));
  assert.equal(characterImport.ok, true);
  if (characterImport.ok && characterImport.kind === 'character') {
    assert.deepEqual(
      characterImport.bundle.character.injuries.map(injury => injury.location),
      locations,
    );
  }

  const invalidCampaign = JSON.parse(JSON.stringify(campaign)) as {
    state: { characters: Array<{ injuries: Array<Record<string, unknown>> }> };
  };
  invalidCampaign.state.characters[0].injuries[0].location = 'tail';
  assert.equal(parseCampaignFile(JSON.stringify(invalidCampaign)).ok, false);
});

test('legacy campaign imports keep attacker and weapon cause text', () => {
  const injury = {
    id: 'injury-legacy-attributed',
    location: 'rightArm' as const,
    severity: 'broken' as const,
    description: 'A raider shot the Courier in the right arm.',
    toHitPenalty: -3,
    skillPenalty: { smallGuns: -2 },
    movementPenalty: 0,
    isActive: true,
    source: 'Raider with Hunting Rifle',
  };
  const parsed = parseCampaignFile(JSON.stringify({
    ...state,
    characters: [{ ...character, injuries: [injury] }],
  }));

  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.source === 'legacy') {
    const importedInjury = parsed.state.characters[0].injuries[0];
    assert.equal(importedInjury.source, injury.source);
    assert.equal(getInjuryCauseText(importedInjury.source), 'Caused by: Raider with Hunting Rifle');
  }
});

test('campaign imports accept older injuries without source attribution', () => {
  const { source: _source, ...olderInjury } = {
    id: 'injury-legacy',
    location: 'leftArm' as const,
    severity: 'crippled' as const,
    description: 'The left arm is crippled.',
    toHitPenalty: -2,
    skillPenalty: { smallGuns: -2 },
    movementPenalty: 0,
    isActive: true,
    source: 'Raider with Hunting Rifle',
  };
  const olderCharacter = { ...character, injuries: [olderInjury] };
  const portable = createCampaignBundle({ ...state, characters: [olderCharacter] }, []);

  for (const file of [
    { ...portable, state: { ...portable.state, characters: [olderCharacter] } },
    { ...state, characters: [olderCharacter] },
  ]) {
    const parsed = parseCampaignFile(JSON.stringify(file));
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      const importedCharacter = parsed.source === 'portable'
        ? parsed.bundle.state.characters[0]
        : parsed.state.characters[0];
      assert.deepEqual(importedCharacter.injuries[0], olderInjury);
      assert.equal('source' in importedCharacter.injuries[0], false);
      assert.equal(getInjuryCauseText(undefined), null);
    }
  }
});

test('injury cause text omits empty, whitespace-only, and manual sources', () => {
  assert.equal(getInjuryCauseText(''), null);
  assert.equal(getInjuryCauseText('   '), null);
  assert.equal(getInjuryCauseText('manual'), null);
});

test('individual character exports preserve injury attribution, descriptions, active state, and penalties', () => {
  const injury = {
    id: 'injury-character-export',
    location: 'rightArm' as const,
    severity: 'broken' as const,
    description: 'A raider shot the Courier in the right arm.',
    toHitPenalty: -3,
    skillPenalty: { smallGuns: -2, energyWeapons: -1 },
    movementPenalty: -1,
    isActive: true,
    source: 'Raider with Hunting Rifle',
  };
  const exported = createCharacterBundle({ ...character, injuries: [injury] }, [], []);

  assert.deepEqual(exported.character.injuries[0], injury);
  const parsed = parseIndividualFile(JSON.stringify(exported));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.kind === 'character') {
    assert.deepEqual(parsed.bundle.character.injuries[0], injury);
    assert.equal(
      getInjuryCauseText(parsed.bundle.character.injuries[0].source),
      'Caused by: Raider with Hunting Rifle',
    );
  }
});

test('imported active injury penalties affect skill checks after campaign reload', async () => {
  const injury: Injury = {
    id: 'injury-transfer-skill-penalty',
    location: 'leftArm',
    severity: 'crippled',
    description: 'A raider injured the Courier’s left arm.',
    toHitPenalty: -2,
    skillPenalty: { smallGuns: -2 },
    movementPenalty: 0,
    isActive: true,
  };
  const incomingCharacter: Character = {
    ...character,
    id: 'injury-transfer-character',
    name: 'Injured Courier',
    skills: { ...DEFAULT_SKILLS, smallGuns: 45 },
    injuries: [injury],
  };
  const exported = createCharacterBundle(incomingCharacter, [], []);
  const initialState = {
    ...state,
    characters: [] as Character[],
    customWeapons: [] as Weapon[],
    customArmor: [] as Armor[],
    customAmmo: [] as AmmoType[],
    campaignRaceTags: [] as CampaignRaceTag[],
  };
  const imported = await withParsedIndividualFile(JSON.stringify(exported), parsed => {
    assert.equal(parsed.kind, 'character');
    if (parsed.kind !== 'character') assert.fail('Expected an individual character file.');
    return applyPortableCharacterBundle(
      initialState,
      parsed.bundle,
      'replace',
      true,
      (candidate, importedCharacter) => ({
        ...candidate,
        characters: [...candidate.characters, importedCharacter],
      }),
    );
  });

  assert.equal(imported.ok, true);
  const importedCharacter = imported.result.characters.find(item => item.id === incomingCharacter.id);
  assert.ok(importedCharacter, 'the imported character is added to the campaign');
  assert.deepEqual(importedCharacter.injuries, [injury]);
  assert.equal(computeInjurySkillPenalty(importedCharacter, 'smallGuns'), -2);
  assert.equal(
    resolveSkillCheck(
      44,
      calculateSkillCheckTarget(
        importedCharacter.skills.smallGuns,
        computeInjurySkillPenalty(importedCharacter, 'smallGuns'),
      ),
    ).success,
    false,
    'a roll that succeeds at 45% fails at the imported injury-adjusted 43% target',
  );

  const snapshots = new Map<string, string>();
  const storage = {
    setItem: async (key: string, value: string) => { snapshots.set(key, value); },
    getItem: async (key: string) => snapshots.get(key) ?? null,
  };
  assert.equal(await saveCampaignSnapshot(storage, 'campaign', JSON.stringify(imported.result)), true);
  const savedCampaign = await loadCampaignSnapshot(storage, 'campaign');
  assert.ok(savedCampaign, 'the campaign snapshot is available after saving');
  const reloaded = JSON.parse(savedCampaign) as typeof imported.result;
  const reloadedCharacter = reloaded.characters.find(item => item.id === incomingCharacter.id);
  assert.ok(reloadedCharacter, 'the imported character remains after campaign reload');
  assert.deepEqual(reloadedCharacter.injuries, [injury]);
  assert.equal(reloadedCharacter.injuries[0].isActive, true);
  const reloadedPenalty = computeInjurySkillPenalty(reloadedCharacter, 'smallGuns');
  const reloadedTarget = calculateSkillCheckTarget(reloadedCharacter.skills.smallGuns, reloadedPenalty);
  assert.equal(reloadedPenalty, -2);
  assert.equal(reloadedTarget, 43);
  assert.equal(resolveSkillCheck(44, reloadedTarget).success, false);
});

test('replacing a matching character preserves attributed and source-less imported injuries', async () => {
  const attributedInjury: Injury = {
    id: 'injury-replaced-attributed',
    location: 'rightArm',
    severity: 'broken',
    description: 'A raider injured the Courier’s right arm.',
    toHitPenalty: -3,
    skillPenalty: { smallGuns: -2 },
    movementPenalty: 0,
    isActive: true,
    source: 'Raider with Hunting Rifle',
  };
  const { source: _source, ...legacyInjury } = {
    ...attributedInjury,
    id: 'injury-replaced-legacy',
  };
  const existingCharacter: Character = {
    ...character,
    id: 'injury-replaced-character',
    name: 'Current Courier',
    injuries: [{
      ...attributedInjury,
      id: 'injury-existing-before-replacement',
      source: 'Old injury cause',
    }],
  };
  const initialState = {
    ...state,
    characters: [existingCharacter],
    customWeapons: [] as Weapon[],
    customArmor: [] as Armor[],
    customAmmo: [] as AmmoType[],
    campaignRaceTags: [] as CampaignRaceTag[],
  };
  const snapshots = new Map<string, string>();
  const storage = {
    setItem: async (key: string, value: string) => { snapshots.set(key, value); },
    getItem: async (key: string) => snapshots.get(key) ?? null,
  };

  for (const incomingInjury of [attributedInjury, legacyInjury]) {
    const incomingCharacter: Character = {
      ...existingCharacter,
      name: 'Imported Courier',
      injuries: [incomingInjury],
    };
    const file = createCharacterBundle(incomingCharacter, [], []);
    const imported = await withParsedIndividualFile(JSON.stringify(file), parsed => {
      assert.equal(parsed.kind, 'character');
      if (parsed.kind !== 'character') assert.fail('Expected an individual character file.');
      return applyPortableCharacterBundle(
        initialState,
        parsed.bundle,
        'replace',
        true,
        (candidate, importedCharacter, replaceExisting) => ({
          ...candidate,
          characters: candidate.characters.map(current =>
            current.id === importedCharacter.id && replaceExisting ? importedCharacter : current),
        }),
      );
    });

    assert.equal(imported.ok, true);
    const importedCharacter = imported.result.characters.find(
      current => current.id === existingCharacter.id,
    );
    assert.ok(importedCharacter, 'the matching character remains in the campaign');
    assert.deepEqual(importedCharacter.injuries, [incomingInjury]);
    if ('source' in incomingInjury) {
      assert.equal(importedCharacter.injuries[0].source, incomingInjury.source);
    } else {
      assert.equal('source' in importedCharacter.injuries[0], false,
        'older source-less injuries remain source-less after replacement');
    }

    assert.equal(await saveCampaignSnapshot(storage, 'campaign', JSON.stringify(imported.result)), true);
    const savedCampaign = await loadCampaignSnapshot(storage, 'campaign');
    assert.ok(savedCampaign, 'the replaced campaign can be reloaded');
    const reloaded = JSON.parse(savedCampaign) as typeof imported.result;
    const reloadedCharacter = reloaded.characters.find(
      current => current.id === existingCharacter.id,
    );
    assert.ok(reloadedCharacter, 'the matching character remains after reload');
    assert.deepEqual(reloadedCharacter.injuries, [incomingInjury]);
    if (!('source' in incomingInjury)) {
      assert.equal('source' in reloadedCharacter.injuries[0], false,
        'campaign persistence does not add attribution to a legacy injury');
    }
  }
});

test('individual character exports preserve healed injury history and attribution', () => {
  const injury = {
    id: 'injury-character-healed-export',
    location: 'leftArm' as const,
    severity: 'crippled' as const,
    description: 'A raider broke the Courier’s left arm; it has since healed.',
    toHitPenalty: -2,
    skillPenalty: { smallGuns: -2 },
    movementPenalty: 0,
    isActive: false,
    source: 'Raider with Hunting Rifle',
  };
  const exported = createCharacterBundle({ ...character, injuries: [injury] }, [], []);
  const parsed = parseIndividualFile(JSON.stringify(exported));

  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.kind === 'character') {
    const importedInjury = parsed.bundle.character.injuries[0];
    assert.deepEqual(importedInjury, injury);
    assert.equal(importedInjury.isActive, false);
    assert.equal(importedInjury.description, injury.description);
    assert.equal(getInjuryCauseText(importedInjury.source), 'Caused by: Raider with Hunting Rifle');
  }
});

test('individual character imports keep multiple healed injuries distinct and ordered after saving', async () => {
  const injuries = [
    {
      id: 'injury-character-healed-head',
      location: 'head' as const,
      severity: 'crippled' as const,
      description: 'A raider’s pipe struck the Courier’s head; the wound has healed.',
      toHitPenalty: -2,
      skillPenalty: { smallGuns: -1 },
      movementPenalty: 0,
      isActive: false,
      source: 'Raider with Lead Pipe',
    },
    {
      id: 'injury-character-healed-left-leg',
      location: 'leftLeg' as const,
      severity: 'broken' as const,
      description: 'A deathclaw tore the Courier’s left leg; it has since healed.',
      toHitPenalty: -3,
      skillPenalty: { meleeWeapons: -2 },
      movementPenalty: -1,
      isActive: false,
      source: 'Deathclaw claws',
    },
    {
      id: 'injury-character-healed-torso',
      location: 'torso' as const,
      severity: 'minor' as const,
      description: 'A Fiend’s shotgun blast bruised the Courier’s torso; the injury is resolved.',
      toHitPenalty: -1,
      skillPenalty: { smallGuns: -1, energyWeapons: -1 },
      movementPenalty: 0,
      isActive: false,
      source: 'Fiend with Double-Barrel Shotgun',
    },
  ];
  const exported = createCharacterBundle({ ...character, injuries }, [], []);
  const parsed = parseIndividualFile(JSON.stringify(exported));

  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.kind === 'character') {
    const importedInjuries = parsed.bundle.character.injuries;
    assert.equal(importedInjuries.length, injuries.length);
    assert.deepEqual(importedInjuries, injuries);
    assert.deepEqual(importedInjuries.map(injury => injury.id), injuries.map(injury => injury.id));
    assert.deepEqual(importedInjuries.map(injury => injury.isActive), [false, false, false]);
    assert.deepEqual(
      importedInjuries.map(injury => getInjuryCauseText(injury.source)),
      [
        'Caused by: Raider with Lead Pipe',
        'Caused by: Deathclaw claws',
        'Caused by: Fiend with Double-Barrel Shotgun',
      ],
    );

    const initialState = {
      ...state,
      characters: [] as Character[],
      customWeapons: [] as Weapon[],
      customArmor: [] as Armor[],
      customAmmo: [] as AmmoType[],
      campaignRaceTags: [] as CampaignRaceTag[],
    };
    const importedState = applyPortableCharacterBundle(
      initialState,
      parsed.bundle,
      'replace',
      true,
      (candidate, importedCharacter) => ({
        ...candidate,
        characters: [...candidate.characters, importedCharacter],
      }),
    );
    const snapshots = new Map<string, string>();
    const storage = {
      setItem: async (key: string, value: string) => { snapshots.set(key, value); },
      getItem: async (key: string) => snapshots.get(key) ?? null,
    };
    assert.equal(await saveCampaignSnapshot(storage, 'campaign', JSON.stringify(importedState)), true);
    const savedCampaign = await loadCampaignSnapshot(storage, 'campaign');
    assert.ok(savedCampaign, 'the imported character snapshot is saved');
    const reloaded = JSON.parse(savedCampaign) as typeof importedState;
    const reloadedCharacter = reloaded.characters.find(item => item.id === character.id);
    assert.ok(reloadedCharacter, 'the imported character remains in the saved campaign');
    assert.deepEqual(reloadedCharacter.injuries, injuries,
      'saving and reopening keeps every healed injury, cause, and original order');
    assert.deepEqual(reloadedCharacter.injuries.map(injury => injury.isActive), [false, false, false],
      'reopening does not reactivate healed injuries');
  }
});

test('portable campaign exports keep multiple healed injuries distinct and ordered', () => {
  const injuries: Injury[] = [
    {
      id: 'injury-campaign-healed-head',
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
      id: 'injury-campaign-healed-left-leg',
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
      id: 'injury-campaign-healed-torso',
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
  const exported = createCampaignBundle({
    ...state,
    characters: [{ ...character, injuries }],
  }, []);

  assert.deepEqual(exported.state.characters[0].injuries, injuries);
  const parsed = parseCampaignFile(JSON.stringify(exported));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.source === 'portable') {
    const importedInjuries = parsed.bundle.state.characters[0].injuries;
    assert.deepEqual(importedInjuries, injuries);
    assert.deepEqual(importedInjuries.map(injury => injury.id), injuries.map(injury => injury.id));
    assert.deepEqual(importedInjuries.map(injury => injury.isActive), [false, false, false]);
  }
});

test('individual character exports preserve a GM-corrected injury cause and omit a cleared cause', () => {
  const injury = {
    id: 'injury-character-corrected-cause',
    location: 'rightArm' as const,
    severity: 'broken' as const,
    description: 'A raider shot the Courier in the right arm.',
    toHitPenalty: -3,
    skillPenalty: { smallGuns: -2 },
    movementPenalty: -1,
    isActive: true,
    source: 'Corrected Raider with Service Rifle',
  };
  const editedExport = createCharacterBundle({ ...character, injuries: [injury] }, [], []);
  const editedImport = parseIndividualFile(JSON.stringify(editedExport));

  assert.equal(editedImport.ok, true);
  if (editedImport.ok && editedImport.kind === 'character') {
    assert.equal(editedImport.bundle.character.injuries[0].source, injury.source);
    assert.equal(
      getInjuryCauseText(editedImport.bundle.character.injuries[0].source),
      'Caused by: Corrected Raider with Service Rifle',
    );
  }

  const { source: _source, ...sourceLessInjury } = injury;
  const clearedExport = createCharacterBundle({ ...character, injuries: [sourceLessInjury] }, [], []);
  const clearedImport = parseIndividualFile(JSON.stringify(clearedExport));
  assert.equal(clearedImport.ok, true);
  if (clearedImport.ok && clearedImport.kind === 'character') {
    const importedInjury = clearedImport.bundle.character.injuries[0];
    assert.equal('source' in importedInjury, false);
    assert.equal(getInjuryCauseText(importedInjury.source), null);
  }
});

test('editing and clearing one injury cause preserves other injuries through character reload', () => {
  const injuries: Injury[] = [
    {
      id: 'injury-cause-edit-target',
      location: 'rightArm',
      severity: 'broken',
      description: 'A raider shot the Courier in the right arm.',
      toHitPenalty: -3,
      skillPenalty: { smallGuns: -2, energyWeapons: -1 },
      movementPenalty: -1,
      isActive: true,
      source: 'Raider with Hunting Rifle',
    },
    {
      id: 'injury-cause-clear-target',
      location: 'leftLeg',
      severity: 'crippled',
      description: 'The Courier fell and injured the left leg.',
      toHitPenalty: -1,
      skillPenalty: { sneak: -2 },
      movementPenalty: -2,
      isActive: true,
      source: 'Fall from a damaged catwalk',
    },
  ];

  const editedInjuries = updateInjuryCause(
    injuries,
    'injury-cause-edit-target',
    '  Corrected Raider with Service Rifle  ',
  );
  assert.deepEqual(editedInjuries[0], {
    ...injuries[0],
    source: 'Corrected Raider with Service Rifle',
  });
  assert.strictEqual(editedInjuries[1], injuries[1]);

  const editedExport = createCharacterBundle({ ...character, injuries: editedInjuries }, [], []);
  const editedImport = parseIndividualFile(JSON.stringify(editedExport));
  assert.equal(editedImport.ok, true);
  if (!editedImport.ok || editedImport.kind !== 'character') return;
  assert.deepEqual(editedImport.bundle.character.injuries, editedInjuries);

  const clearedInjuries = updateInjuryCause(
    editedImport.bundle.character.injuries,
    'injury-cause-clear-target',
    '   ',
  );
  assert.deepEqual(clearedInjuries[0], editedInjuries[0]);
  assert.deepEqual(clearedInjuries[1], {
    id: 'injury-cause-clear-target',
    location: 'leftLeg',
    severity: 'crippled',
    description: 'The Courier fell and injured the left leg.',
    toHitPenalty: -1,
    skillPenalty: { sneak: -2 },
    movementPenalty: -2,
    isActive: true,
  });

  const clearedExport = createCharacterBundle(
    { ...character, injuries: clearedInjuries },
    [],
    [],
  );
  const clearedImport = parseIndividualFile(JSON.stringify(clearedExport));
  assert.equal(clearedImport.ok, true);
  if (!clearedImport.ok || clearedImport.kind !== 'character') return;
  assert.deepEqual(clearedImport.bundle.character.injuries, clearedInjuries);
  assert.equal(
    getInjuryCauseText(clearedImport.bundle.character.injuries[0].source),
    'Caused by: Corrected Raider with Service Rifle',
  );
  assert.equal(getInjuryCauseText(clearedImport.bundle.character.injuries[1].source), null);
});

test('editing a cause changes only one injury when IDs are duplicated', () => {
  const injuries: Injury[] = [
    {
      id: 'duplicate-injury-id',
      location: 'rightArm',
      severity: 'broken',
      description: 'The right arm was injured.',
      toHitPenalty: -2,
      skillPenalty: { smallGuns: -2 },
      movementPenalty: 0,
      isActive: true,
      source: 'Original cause one',
    },
    {
      id: 'duplicate-injury-id',
      location: 'leftLeg',
      severity: 'crippled',
      description: 'The left leg was injured.',
      toHitPenalty: -1,
      skillPenalty: { sneak: -1 },
      movementPenalty: -1,
      isActive: true,
      source: 'Original cause two',
    },
  ];

  const updated = updateInjuryCause(injuries, 'duplicate-injury-id', 'Corrected cause');
  assert.equal(updated[0].source, 'Corrected cause');
  assert.strictEqual(updated[1], injuries[1]);
  assert.equal(updated[1].source, 'Original cause two');
});

test('individual character imports accept older injuries without source attribution', () => {
  const { source: _source, ...olderInjury } = {
    id: 'injury-character-legacy',
    location: 'leftArm' as const,
    severity: 'crippled' as const,
    description: 'The left arm is crippled.',
    toHitPenalty: -2,
    skillPenalty: { smallGuns: -2 },
    movementPenalty: 0,
    isActive: true,
    source: 'Raider with Hunting Rifle',
  };
  const exported = createCharacterBundle({ ...character, injuries: [olderInjury] }, [], []);
  const parsed = parseIndividualFile(JSON.stringify(exported));

  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.kind === 'character') {
    const importedInjury = parsed.bundle.character.injuries[0];
    assert.deepEqual(importedInjury, olderInjury);
    assert.equal('source' in importedInjury, false);
    assert.equal(
      getInjuryCauseText('source' in importedInjury && typeof importedInjury.source === 'string'
        ? importedInjury.source
        : undefined),
      null,
    );
  }
});

test('portable campaign imports reject malformed injury attribution', () => {
  const bundle = createCampaignBundle({
    ...state,
    characters: [{
      ...character,
      injuries: [{
        id: 'injury-invalid',
        location: 'leftArm',
        severity: 'crippled',
        description: 'The left arm is crippled.',
        toHitPenalty: -2,
        skillPenalty: { smallGuns: -2 },
        movementPenalty: 0,
        isActive: true,
        source: 'Raider with Hunting Rifle',
      }],
    }],
  }, []);
  const malformed = JSON.parse(JSON.stringify(bundle)) as {
    state: { characters: Array<{ injuries: Array<Record<string, unknown>> }> };
  };
  malformed.state.characters[0].injuries[0].source = 42;
  assert.equal(parseCampaignFile(JSON.stringify(malformed)).ok, false);
});

test('individual character imports reject malformed injury attribution', () => {
  const bundle = createCharacterBundle({
    ...character,
    injuries: [{
      id: 'injury-invalid-character-source',
      location: 'leftArm',
      severity: 'crippled',
      description: 'The left arm is crippled.',
      toHitPenalty: -2,
      skillPenalty: { smallGuns: -2 },
      movementPenalty: 0,
      isActive: true,
      source: 'Raider with Hunting Rifle',
    }],
  }, [], []);
  const malformed = JSON.parse(JSON.stringify(bundle)) as {
    character: { injuries: Array<Record<string, unknown>> };
  };
  malformed.character.injuries[0].source = 42;

  assert.equal(parseIndividualFile(JSON.stringify(malformed)).ok, false);
});

test('character and campaign imports reject duplicate injury IDs', () => {
  const duplicateInjuries: Injury[] = [
    {
      id: 'duplicate-portable-injury',
      location: 'leftArm',
      severity: 'crippled',
      description: 'The left arm is crippled.',
      toHitPenalty: -2,
      skillPenalty: { smallGuns: -2 },
      movementPenalty: 0,
      isActive: true,
      source: 'Raider with Hunting Rifle',
    },
    {
      id: 'duplicate-portable-injury',
      location: 'rightLeg',
      severity: 'broken',
      description: 'The right leg is broken.',
      toHitPenalty: -1,
      skillPenalty: { sneak: -1 },
      movementPenalty: -1,
      isActive: true,
      source: 'Fall from a damaged catwalk',
    },
  ];
  const characterBundle = createCharacterBundle(
    { ...character, injuries: duplicateInjuries },
    [],
    [],
  );
  const campaignBundle = createCampaignBundle({
    ...state,
    characters: [{ ...character, injuries: duplicateInjuries }],
  }, []);

  assert.equal(parseIndividualFile(JSON.stringify(characterBundle)).ok, false);
  assert.equal(parseCampaignFile(JSON.stringify(campaignBundle)).ok, false);
});

test('character and campaign imports reject malformed injury skill penalties without mutating active data', async () => {
  const injury = {
    id: 'injury-skill-penalty',
    location: 'leftArm' as const,
    severity: 'crippled' as const,
    description: 'The left arm is crippled.',
    toHitPenalty: -2,
    skillPenalty: { smallGuns: -2 },
    movementPenalty: 0,
    isActive: true,
  };
  const individual = createCharacterBundle({ ...character, injuries: [injury] }, [], []);
  const portableCampaign = createCampaignBundle({
    ...state,
    characters: [{ ...character, injuries: [injury] }],
  }, []);
  const legacyCampaign = {
    ...state,
    characters: [{ ...character, injuries: [injury] }],
  };
  const malformedPenalties: unknown[] = [
    { unknownSkill: -1 },
    { smallGuns: 'bad' },
    { smallGuns: null },
    [],
    null,
  ];

  assert.equal(parseIndividualFile(JSON.stringify(individual)).ok, true);
  assert.equal(parseCampaignFile(JSON.stringify(portableCampaign)).ok, true);
  assert.equal(parseCampaignFile(JSON.stringify(legacyCampaign)).ok, true);

  for (const skillPenalty of malformedPenalties) {
    const malformedIndividual = {
      ...individual,
      character: {
        ...individual.character,
        injuries: [{ ...injury, skillPenalty }],
      },
    };
    const malformedPortableCampaign = {
      ...portableCampaign,
      state: {
        ...portableCampaign.state,
        characters: [{
          ...portableCampaign.state.characters[0],
          injuries: [{ ...injury, skillPenalty }],
        }],
      },
    };
    const malformedLegacyCampaign = {
      ...legacyCampaign,
      characters: [{
        ...legacyCampaign.characters[0],
        injuries: [{ ...injury, skillPenalty }],
      }],
    };

    assert.equal(parseIndividualFile(JSON.stringify(malformedIndividual)).ok, false);
    assert.equal(parseCampaignFile(JSON.stringify(malformedPortableCampaign)).ok, false);
    assert.equal(parseCampaignFile(JSON.stringify(malformedLegacyCampaign)).ok, false);
  }

  const overflowPenalty = (json: string) => json.replace('"smallGuns":-2', '"smallGuns":1e400');
  const overflowIndividual = overflowPenalty(JSON.stringify(individual));
  const overflowPortableCampaign = overflowPenalty(JSON.stringify(portableCampaign));
  const overflowLegacyCampaign = overflowPenalty(JSON.stringify(legacyCampaign));
  assert.notEqual(overflowIndividual, JSON.stringify(individual));
  assert.notEqual(overflowPortableCampaign, JSON.stringify(portableCampaign));
  assert.notEqual(overflowLegacyCampaign, JSON.stringify(legacyCampaign));
  assert.equal(parseIndividualFile(overflowIndividual).ok, false);
  assert.equal(parseCampaignFile(overflowPortableCampaign).ok, false);
  assert.equal(parseCampaignFile(overflowLegacyCampaign).ok, false);

  const invalidInjury = { ...injury, skillPenalty: { unknownSkill: -1 } };
  const invalidIndividual = {
    ...individual,
    character: { ...individual.character, injuries: [invalidInjury] },
    customWeapons: [customWeapon],
    customArmor: [customArmor],
  };
  const invalidCampaign = JSON.parse(JSON.stringify(portableCampaign)) as {
    state: { characters: Array<{ injuries: unknown[] }> };
  };
  invalidCampaign.state.characters[0].injuries = [invalidInjury];

  const activeData = {
    campaignName: 'Current campaign',
    characters: [character],
    customWeapons: [customWeapon],
    customArmor: [customArmor],
  };
  const unchangedSnapshot = structuredClone(activeData);
  let importCallbackCalled = false;

  const campaignResult = await withParsedCampaignFile(
    JSON.stringify(invalidCampaign),
    parsed => {
      importCallbackCalled = true;
      activeData.campaignName = parsed.source === 'portable'
        ? parsed.bundle.state.campaignName ?? 'Imported campaign'
        : parsed.state.campaignName ?? 'Imported campaign';
      activeData.characters = parsed.source === 'portable'
        ? parsed.bundle.state.characters
        : parsed.state.characters;
      activeData.customWeapons = parsed.source === 'portable'
        ? parsed.bundle.state.customWeapons
        : parsed.state.customWeapons;
      activeData.customArmor = parsed.source === 'portable'
        ? parsed.bundle.state.customArmor
        : parsed.state.customArmor;
    },
  );
  assert.equal(campaignResult.ok, false, 'campaign import rejects the invalid injury');
  assert.equal(importCallbackCalled, false, 'campaign state replacement is never reached');
  assert.deepEqual(activeData, unchangedSnapshot, 'campaign, character, and linked gear remain unchanged');

  const individualResult = await withParsedIndividualFile(
    JSON.stringify(invalidIndividual),
    parsed => {
      importCallbackCalled = true;
      if (parsed.kind !== 'character') return;
      activeData.characters = [parsed.bundle.character];
      activeData.customWeapons = parsed.bundle.customWeapons;
      activeData.customArmor = parsed.bundle.customArmor;
    },
  );
  assert.equal(individualResult.ok, false, 'individual character import rejects the invalid injury');
  assert.equal(importCallbackCalled, false, 'character and linked equipment updates are never reached');
  assert.deepEqual(activeData, unchangedSnapshot, 'campaign, character, and linked gear remain unchanged');

  const campaignScreen = readFileSync(
    new URL('../app/(tabs)/campaign.tsx', import.meta.url),
    'utf8',
  );
  const campaignLibrary = readFileSync(
    new URL('../components/CampaignLibraryModal.tsx', import.meta.url),
    'utf8',
  );
  assert.match(campaignScreen, /withParsedCampaignFile\(trimmed/);
  assert.match(campaignScreen, /withParsedIndividualFile\(trimmed/);
  assert.match(campaignLibrary, /withParsedCampaignFile\(\s*record\.campaignJson/);
});

test('large campaign-file checks report their stages and reject invalid data before commit', async () => {
  const progress: string[] = [];
  const valid = await parseCampaignFileAsync(
    JSON.stringify(createCampaignBundle(state, [])),
    message => progress.push(message),
  );
  assert.equal(valid.ok, true);
  assert.ok(progress.includes('Checking campaign file…'));
  assert.ok(progress.includes('Checking campaign structure…'));

  let commitCalled = false;
  const invalid = await withParsedCampaignFile(
    JSON.stringify({ format: 'fallout-pnp-portable', version: 1, kind: 'campaign', state: {}, assets: [] }),
    () => {
      commitCalled = true;
    },
  );
  assert.equal(invalid.ok, false);
  assert.equal(commitCalled, false, 'invalid files never reach campaign replacement');
});

test('portable campaign exports round-trip theme, audio, and mutant radiation preferences', () => {
  const radioStations = [{
    id: 'custom-station',
    name: 'Roadside Radio',
    description: 'Songs from the highway.',
    songs: [
      { id: 'slot-a', file: 'road-song.mp3', title: 'Road Song', artist: 'The Travelers' },
      { id: 'slot-b', file: 'not-uploaded-yet.mp3', title: 'Future Song', artist: null },
      { id: 'slot-c', file: null, title: 'Unassigned', artist: null },
    ],
  }];
  const bundle = createCampaignBundle({
    ...state,
    visualTheme: 'eastern',
    systemSoundsEnabled: false,
    combatSoundsEnabled: false,
    combatVoiceVolume: 0.15,
    combatEffectsVolume: 0.27,
    musicEnabled: true,
    radioStations,
    activeRadioStationId: 'custom-station',
    mutantGhoulRadiationRules: true,
    missingExplosiveBlastZoneHouseRule: true,
    ghoulRadiationHealingOption: 3,
  }, []);
  const json = JSON.stringify(bundle);
  const parsed = parseCampaignFile(json);
  assert.equal(parsed.ok, true);
  assert.match(json, /road-song\.mp3/);
  assert.doesNotMatch(json, /data:audio|base64,/i);
  if (parsed.ok && parsed.source === 'portable') {
    assert.equal(parsed.bundle.state.visualTheme, 'eastern');
    assert.equal(parsed.bundle.state.systemSoundsEnabled, false);
    assert.equal(parsed.bundle.state.combatSoundsEnabled, false);
    assert.equal(parsed.bundle.state.combatVoiceVolume, 0.15);
    assert.equal(parsed.bundle.state.combatEffectsVolume, 0.27);
    assert.equal(parsed.bundle.state.musicEnabled, true);
    assert.deepEqual(parsed.bundle.state.radioStations, radioStations);
    assert.equal(parsed.bundle.state.activeRadioStationId, 'custom-station');
    assert.equal(parsed.bundle.state.mutantGhoulRadiationRules, true);
    assert.equal(parsed.bundle.state.missingExplosiveBlastZoneHouseRule, true);
    assert.equal(parsed.bundle.state.ghoulRadiationHealingOption, 3);
  }
});

test('portable campaigns preserve custom equipment tags and keep imported items eligible for tag conditions', () => {
  const taggedWeapon: Weapon = {
    ...customWeapon,
    tags: ['vault-tech', 'custom-ranged'],
  };
  const taggedArmor: Armor = {
    ...customArmor,
    name: 'T-51 Power Armor',
    tags: ['vault-tech', 'reinforced-weave'],
  };
  const bundle = createCampaignBundle({
    ...state,
    customWeapons: [taggedWeapon],
    customArmor: [taggedArmor],
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));

  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') return;

  const importedWeapon = parsed.bundle.state.customWeapons[0];
  const importedArmor = parsed.bundle.state.customArmor[0];
  assert.deepEqual(importedWeapon.tags, taggedWeapon.tags);
  assert.deepEqual(importedArmor.tags, taggedArmor.tags);

  assert.equal(customRuleConditionMatches(character, importedWeapon, [importedArmor], 'single', {
    weaponTags: ['custom-ranged'],
    armorTags: ['reinforced-weave'],
  }), true, 'campaign-defined equipment tags still satisfy perk conditions');
  assert.equal(customRuleConditionMatches(character, importedWeapon, [importedArmor], 'single', {
    weaponTags: ['small guns'],
    armorTags: ['power armor'],
  }), true, 'inferred weapon and armor tags still satisfy perk conditions');
});

test('standalone character imports activate custom perks from linked gear tags', () => {
  const importedPerkId = 'linked-gear-tag-perk';
  const importedCharacter: Character = {
    ...character,
    perks: [{ perkId: importedPerkId, rank: 1 }],
  };
  const taggedWeapon: Weapon = {
    ...customWeapon,
    tags: ['imported-weapon-condition-tag'],
  };
  const taggedArmor: Armor = {
    ...customArmor,
    tags: ['imported-armor-condition-tag'],
  };
  const perk: CustomPerkDefinition = {
    id: importedPerkId,
    name: 'Linked Gear Specialist',
    description: 'A perk enabled by linked custom gear.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: {
      weaponTags: ['imported-weapon-condition-tag'],
      armorTags: ['imported-armor-condition-tag'],
    },
    effects: [{ id: 'linked-gear-to-hit', kind: 'toHit', value: 5 }],
  };

  const standaloneFile = createCharacterBundle(importedCharacter, [taggedWeapon], [taggedArmor]);
  const parsed = parseIndividualFile(JSON.stringify(standaloneFile));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.kind !== 'character') return;
  assert.deepEqual(parsed.bundle.customWeapons.map(item => item.id), [taggedWeapon.id]);
  assert.deepEqual(parsed.bundle.customArmor.map(item => item.id), [taggedArmor.id]);

  const current: CampaignStateSnapshot & {
    customAmmo: AmmoType[];
    campaignRaceTags: CampaignRaceTag[];
  } = {
    ...state,
    characters: [],
    customWeapons: [],
    customArmor: [],
    customAmmo: [],
    campaignRaceTags: [],
  };
  const imported = applyPortableCharacterBundle(
    current,
    parsed.bundle,
    'replace',
    true,
    (candidate, nextCharacter) => ({
      ...candidate,
      characters: [...candidate.characters, nextCharacter],
    }),
  );
  const importedOwner = imported.characters.find(item => item.id === importedCharacter.id);
  const importedWeapon = imported.customWeapons.find(item => item.id === taggedWeapon.id);
  const importedArmor = imported.customArmor.find(item => item.id === taggedArmor.id);
  assert.ok(importedOwner, 'the standalone character is added by the import transaction');
  assert.ok(importedWeapon, 'the character-linked weapon is merged by the import transaction');
  assert.ok(importedArmor, 'the character-linked armor is merged by the import transaction');
  assert.deepEqual(importedWeapon.tags, taggedWeapon.tags);
  assert.deepEqual(importedArmor.tags, taggedArmor.tags);

  const evaluationContext = {
    selectedWeapon: importedWeapon,
    allArmor: imported.customArmor,
    mode: 'single' as const,
  };
  assert.equal(
    computeAttackCustomPerkEffects(importedOwner, [perk], evaluationContext).toHit,
    5,
    'the imported weapon and armor tags activate the owned custom perk',
  );

  const wrongWeaponTagPerk: CustomPerkDefinition = {
    ...perk,
    id: 'wrong-linked-weapon-tag-perk',
    conditions: { weaponTags: ['imported-armor-condition-tag'] },
  };
  const wrongArmorTagPerk: CustomPerkDefinition = {
    ...perk,
    id: 'wrong-linked-armor-tag-perk',
    conditions: { armorTags: ['imported-weapon-condition-tag'] },
  };
  assert.equal(
    computeAttackCustomPerkEffects(importedOwner, [wrongWeaponTagPerk], evaluationContext).toHit,
    0,
    'an armor-only tag does not satisfy a weapon condition',
  );
  assert.equal(
    computeAttackCustomPerkEffects(importedOwner, [wrongArmorTagPerk], evaluationContext).toHit,
    0,
    'a weapon-only tag does not satisfy an armor condition',
  );
});

test('portable campaigns retain low-HP perk triggers and their below-threshold behavior', () => {
  const customPerk: CustomPerkDefinition = {
    id: 'low-health-aim',
    name: 'Low Health Aim',
    description: 'A bonus while badly hurt.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { hpBelowPercent: 50 },
    effects: [{ id: 'low-health-to-hit', kind: 'toHit', value: 4 }],
  };
  const owner: Character = {
    ...character,
    perks: [{ perkId: customPerk.id, rank: 1 }],
    maxHp: 100,
    currentHp: 50,
  };
  const exported = createCampaignBundle({
    ...state,
    characters: [owner],
    customPerks: [customPerk],
  }, []);
  const imported = parseCampaignFile(JSON.stringify(exported));

  assert.equal(imported.ok, true);
  if (!imported.ok || imported.source !== 'portable') return;
  assert.deepEqual(imported.bundle.state.customPerks?.[0].conditions, { hpBelowPercent: 50 });

  const reloadedBundle = createCampaignBundle(imported.bundle.state, []);
  const reloaded = parseCampaignFile(JSON.stringify(reloadedBundle));
  assert.equal(reloaded.ok, true);
  if (!reloaded.ok || reloaded.source !== 'portable') return;

  const transferredPerk = reloaded.bundle.state.customPerks?.[0];
  const transferredOwner = reloaded.bundle.state.characters[0];
  assert.deepEqual(transferredPerk?.conditions, { hpBelowPercent: 50 });
  assert.equal(computeCustomPerkEffects(transferredOwner, [transferredPerk!]).toHit, 0,
    'the effect is inactive at the configured threshold');
  assert.equal(computeCustomPerkEffects({
    ...transferredOwner,
    currentHp: 49,
  }, [transferredPerk!]).toHit, 4,
  'the effect activates below the configured threshold after transfer and reload');
});

test('portable campaigns retain defender-trait perk conditions and behavior after reload', () => {
  const customPerk: CustomPerkDefinition = {
    id: 'trait-target-bonus',
    name: 'Trait Target Bonus',
    description: 'A bonus against targets with selected traits.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { defenderTraits: ['gifted', 'night_person'] },
    effects: [{ id: 'trait-target-hit', kind: 'toHit', value: 4 }],
  };
  const owner: Character = {
    ...character,
    perks: [{ perkId: customPerk.id, rank: 1 }],
  };
  const exported = createCampaignBundle({
    ...state,
    characters: [owner],
    customPerks: [customPerk],
  }, []);
  const imported = parseCampaignFile(JSON.stringify(exported));

  assert.equal(imported.ok, true);
  if (!imported.ok || imported.source !== 'portable') return;
  assert.deepEqual(imported.bundle.state.customPerks?.[0].conditions, customPerk.conditions);

  const reloadedBundle = createCampaignBundle(imported.bundle.state, []);
  const reloaded = parseCampaignFile(JSON.stringify(reloadedBundle));
  assert.equal(reloaded.ok, true);
  if (!reloaded.ok || reloaded.source !== 'portable') return;

  const transferredPerk = reloaded.bundle.state.customPerks?.[0];
  const transferredOwner = reloaded.bundle.state.characters[0];
  assert.deepEqual(transferredPerk?.conditions, customPerk.conditions);
  assert.equal(computeCustomPerkEffects(transferredOwner, [transferredPerk!], {
    defender: { ...character, traits: ['fast_shot', 'night_person'] },
  }).toHit, 4, 'a transferred condition matches a selected defender trait');
  assert.equal(computeCustomPerkEffects(transferredOwner, [transferredPerk!], {
    defender: { ...character, traits: ['fast_shot'] },
  }).toHit, 0, 'a transferred condition rejects a defender without a selected trait');
});

test('portable campaign imports reject invalid low-HP perk thresholds and accept the full valid range', () => {
  const customPerk: CustomPerkDefinition = {
    id: 'low-health-import-check',
    name: 'Low Health Import Check',
    description: 'A perk used to validate imported HP thresholds.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { hpBelowPercent: 50 },
    effects: [{ id: 'low-health-import-effect', kind: 'toHit', value: 1 }],
  };
  const bundle = createCampaignBundle({
    ...state,
    customPerks: [customPerk],
  }, []);

  for (const hpBelowPercent of [0, 101, 50.5, '50', null]) {
    const malformed = JSON.parse(JSON.stringify(bundle)) as typeof bundle;
    (malformed.state.customPerks![0].conditions as unknown as Record<string, unknown>)
      .hpBelowPercent = hpBelowPercent;
    assert.equal(
      parseCampaignFile(JSON.stringify(malformed)).ok,
      false,
      `campaign import rejects HP threshold ${String(hpBelowPercent)}`,
    );
  }

  for (let hpBelowPercent = 1; hpBelowPercent <= 100; hpBelowPercent += 1) {
    const valid = JSON.parse(JSON.stringify(bundle)) as typeof bundle;
    valid.state.customPerks![0].conditions!.hpBelowPercent = hpBelowPercent;
    assert.equal(
      parseCampaignFile(JSON.stringify(valid)).ok,
      true,
      `campaign import accepts HP threshold ${hpBelowPercent}`,
    );
  }
});

test('portable campaigns preserve custom rule tag definitions and mod/perk references', () => {
  const campaignRuleTags: CampaignRuleTag[] = [
    { id: 'campaign-ranged', label: 'Renamed Campaign Ranged', appliesTo: 'weapon' },
    { id: 'campaign-insulated', label: 'Campaign Insulated', appliesTo: 'armor', retired: true },
  ];
  const customWeaponMod: CustomWeaponMod = {
    id: 'campaign-scope',
    name: 'Campaign Scope',
    description: 'A scope for campaign-specific ranged weapons.',
    programmatic: false,
    appliesToTags: ['campaign-ranged', 'missing-campaign-weapon'],
    appliesToTagLabels: {
      'campaign-ranged': 'Renamed Campaign Ranged',
      'missing-campaign-weapon': 'Pulse Weapon',
    },
    effects: [],
  };
  const customPerk: CustomPerkDefinition = {
    id: 'campaign-marksman',
    name: 'Campaign Marksman',
    description: 'A perk for campaign-specific equipment.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    conditions: {
      weaponTags: ['campaign-ranged'],
      weaponTagLabels: { 'campaign-ranged': 'Renamed Campaign Ranged' },
      armorTags: ['campaign-insulated'],
      armorTagLabels: { 'campaign-insulated': 'Campaign Insulated' },
      defenderRaces: ['superMutant'],
      defenderRaceTags: ['campaign-large-target'],
      defenderWeaponTags: ['missing-campaign-weapon'],
      defenderWeaponTagLabels: { 'missing-campaign-weapon': 'Pulse Weapon' },
      defenderArmorTags: ['campaign-insulated'],
      defenderArmorTagLabels: { 'campaign-insulated': 'Campaign Insulated' },
      defenderStatuses: ['exposed'],
      defenderChemTags: ['chem:jet', getCampaignChemConditionTagId('combat-stimulants')],
      defenderChemTagLabels: {
        [getCampaignChemConditionTagId('combat-stimulants')]: 'Combat Stimulants',
      },
    },
    programmatic: false,
    effects: [],
    templateUnsupportedEffects: ['critical chance bonus'],
  };
  const legacyPerk: CustomPerkDefinition = {
    id: 'legacy-campaign-perk',
    name: 'Legacy Campaign Perk',
    description: 'A perk saved before defender-specific conditions.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    conditions: {
      weaponTags: ['campaign-ranged'],
      statuses: ['poisoned'],
    },
    programmatic: false,
    effects: [],
  };
  const campaignRaceTags: CampaignRaceTag[] = [
    { id: 'campaign-large-target', label: 'Large Target' },
  ];
  const campaignChemTags: CampaignChemTag[] = [
    {
      id: 'combat-stimulants',
      label: 'Combat Stimulants',
      chemIds: ['jet', 'psycho', 'campaign-battle-serum', 'deleted-custom-chem'],
      chemLabels: { 'deleted-custom-chem': 'Old Battle Serum' },
      retired: true,
    },
  ];
  const customChem: CustomConsumable = {
    id: 'campaign-battle-serum',
    name: 'Battle Serum',
    category: 'chem',
    value: 100,
    description: 'A campaign-created combat stimulant.',
    effectText: 'GM-adjudicated effects.',
    isCustom: true,
  };
  const bundle = createCampaignBundle({
    ...state,
    customWeaponMods: [customWeaponMod],
    customPerks: [customPerk, legacyPerk],
    campaignRuleTags,
    campaignRaceTags,
    campaignChemTags,
    customConsumables: [customChem],
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));

  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.source === 'portable') {
    assert.deepEqual(parsed.bundle.state.campaignRuleTags, campaignRuleTags);
    assert.deepEqual(parsed.bundle.state.campaignRaceTags, campaignRaceTags);
    assert.deepEqual(parsed.bundle.state.campaignChemTags, campaignChemTags);
    assert.equal(
      parsed.bundle.state.campaignChemTags?.[0].chemLabels?.['deleted-custom-chem'],
      'Old Battle Serum',
      'a missing custom chem keeps its readable fallback name through campaign transfer',
    );
    assert.deepEqual(parsed.bundle.state.customConsumables, [customChem]);
    assert.deepEqual(parsed.bundle.state.customWeaponMods, [customWeaponMod]);
    assert.deepEqual(parsed.bundle.state.customPerks, [customPerk, legacyPerk]);
    assert.equal(parsed.bundle.state.customWeaponMods?.[0].appliesToTagLabels?.['missing-campaign-weapon'], 'Pulse Weapon');
    assert.deepEqual(parsed.bundle.state.customPerks?.[0].conditions, customPerk.conditions);
    assert.deepEqual(parsed.bundle.state.customPerks?.[1].conditions, legacyPerk.conditions);
    assert.ok(parsed.bundle.state.campaignRuleTags?.some(tag =>
      tag.id === parsed.bundle.state.customWeaponMods?.[0].appliesToTags?.[0]));
    assert.ok(parsed.bundle.state.campaignRuleTags?.some(tag =>
      tag.id === parsed.bundle.state.customPerks?.[0].conditions?.weaponTags?.[0]));
    assert.ok(parsed.bundle.state.campaignRuleTags?.some(tag =>
      tag.id === parsed.bundle.state.customPerks?.[0].conditions?.armorTags?.[0]));
  }
});

test('portable campaign imports keep custom chem effects linked and match only active tagged effects', () => {
  const chemId = 'portable-custom-battle-serum';
  const tagId = 'portable-custom-stimulants';
  const chem: CustomConsumable = {
    id: chemId,
    name: 'Portable Battle Serum',
    category: 'chem',
    value: 100,
    description: 'A custom chem used in a portable campaign round trip.',
    effectText: 'Campaign test effect.',
    isCustom: true,
  };
  const campaignChemTag: CampaignChemTag = {
    id: tagId,
    label: 'Portable Stimulants',
    chemIds: [chemId],
    chemLabels: { [chemId]: chem.name },
  };
  const activeCharacter: Character = {
    ...character,
    id: 'portable-active-chem-character',
    name: 'Active Chem Character',
    effects: [{
      id: 'portable-active-chem-effect',
      kind: 'chem',
      chemId,
      name: chem.name,
      isActive: true,
    }],
  };
  const inactiveCharacter: Character = {
    ...character,
    id: 'portable-inactive-chem-character',
    name: 'Inactive Chem Character',
    effects: [{
      id: 'portable-inactive-chem-effect',
      kind: 'chem',
      chemId,
      name: chem.name,
      isActive: false,
    }],
  };
  const bundle = createCampaignBundle({
    ...state,
    characters: [activeCharacter, inactiveCharacter],
    customConsumables: [chem],
    campaignChemTags: [campaignChemTag],
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') return;

  const importedChem = parsed.bundle.state.customConsumables?.find(item => item.id === chemId);
  const importedTag = parsed.bundle.state.campaignChemTags?.find(item => item.id === tagId);
  const importedActiveCharacter = parsed.bundle.state.characters.find(item => item.id === activeCharacter.id);
  const importedInactiveCharacter = parsed.bundle.state.characters.find(item => item.id === inactiveCharacter.id);
  assert.deepEqual(importedChem, chem, 'the custom chem profile survives portable campaign import');
  assert.deepEqual(importedTag, campaignChemTag, 'the campaign tag keeps its chem assignment and fallback label');
  assert.equal(importedActiveCharacter?.effects?.[0]?.chemId, chemId,
    'the active character effect remains linked to the imported chem');
  assert.equal(importedActiveCharacter?.effects?.[0]?.isActive, true,
    'the active character effect keeps its active state');
  assert.equal(importedInactiveCharacter?.effects?.[0]?.chemId, chemId,
    'the inactive character effect remains linked to the imported chem');
  assert.equal(importedInactiveCharacter?.effects?.[0]?.isActive, false,
    'the inactive character effect keeps its inactive state');

  const condition = { defenderChemTags: [getCampaignChemConditionTagId(tagId)] };
  const matchesTag = (defender: Character | undefined) => customRuleConditionMatches(
    character,
    customWeapon,
    [customArmor],
    'single',
    condition,
    { character: defender, campaignChemTags: importedTag ? [importedTag] : [] },
  );
  assert.equal(matchesTag(importedActiveCharacter), true,
    'the imported campaign tag matches an active effect linked to its custom chem');
  assert.equal(matchesTag(importedInactiveCharacter), false,
    'the imported campaign tag rejects an inactive effect linked to its custom chem');
});

test('portable imports ignore malformed custom mod and perk tag labels', () => {
  const selectedTag = 'portable-rule-tag';
  const customWeaponMod: CustomWeaponMod = {
    id: 'portable-tagged-mod',
    name: 'Portable Scope',
    description: 'A mod selected for a campaign tag.',
    programmatic: true,
    appliesToTags: [selectedTag],
    effects: [{ id: 'portable-hit', kind: 'toHit', value: 4 }],
  };
  const customPerk: CustomPerkDefinition = {
    id: 'portable-tagged-perk',
    name: 'Portable Marksman',
    description: 'A perk selected for a campaign tag.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { weaponTags: [selectedTag] },
    effects: [{ id: 'portable-damage', kind: 'damage', value: 3 }],
  };
  const taggedWeapon: Weapon = {
    ...customWeapon,
    tags: [selectedTag],
    mods: [customWeaponMod.id],
  };
  const bundle = createCampaignBundle({
    ...state,
    characters: [{ ...character, perks: [{ perkId: customPerk.id, rank: 1 }] }],
    customWeapons: [taggedWeapon],
    customWeaponMods: [customWeaponMod],
    customPerks: [customPerk],
  }, []);
  const malformed = JSON.parse(JSON.stringify(bundle));
  malformed.state.customWeaponMods[0].appliesToTagLabels = { [selectedTag]: 7 };
  malformed.state.customPerks[0].conditions.weaponTagLabels = 'not a map';
  malformed.state.customPerks[0].conditions.defenderArmorTagLabels = ['also invalid'];

  const imported = parseCampaignFile(JSON.stringify(malformed));
  assert.equal(imported.ok, true);
  if (!imported.ok || imported.source !== 'portable') return;

  const importedMod = imported.bundle.state.customWeaponMods?.[0];
  const importedPerk = imported.bundle.state.customPerks?.[0];
  const importedWeapon = imported.bundle.state.customWeapons[0];
  const importedOwner = imported.bundle.state.characters[0];
  assert.ok(importedMod);
  assert.ok(importedPerk);
  assert.deepEqual(importedMod.appliesToTags, [selectedTag]);
  assert.deepEqual(importedMod.effects, customWeaponMod.effects);
  assert.equal(importedMod.appliesToTagLabels, undefined);
  assert.deepEqual(importedPerk.conditions?.weaponTags, [selectedTag]);
  assert.deepEqual(importedPerk.effects, customPerk.effects);
  assert.equal(importedPerk.conditions?.weaponTagLabels, undefined);
  assert.equal(importedPerk.conditions?.defenderArmorTagLabels, undefined);
  assert.equal(computeCustomWeaponModEffects(
    importedWeapon.mods, [importedMod], importedWeapon,
  ).toHit, 4);
  assert.equal(computeCustomPerkEffects(importedOwner, [importedPerk], {
    weapon: importedWeapon,
  }).damageComponents[0]?.dmgBonus, 3);
});

test('portable campaign imports keep matching weapon mod effects when a campaign tag is retired', () => {
  const taggedWeapon: Weapon = {
    ...customWeapon,
    tags: ['vault-tech'],
    mods: ['vault-tech-mod', 'small-guns-mod'],
  };
  const untaggedWeapon: Weapon = {
    ...unrelatedWeapon,
    mods: ['vault-tech-mod'],
  };
  const campaignRuleTags: CampaignRuleTag[] = [
    { id: 'vault-tech', label: 'Vault Tech', appliesTo: 'weapon', retired: true },
  ];
  const customTagMod: CustomWeaponMod = {
    id: 'vault-tech-mod',
    name: 'Vault-Tec Calibrator',
    description: 'A campaign-specific weapon upgrade.',
    programmatic: true,
    appliesToTags: ['vault-tech'],
    effects: [
      { id: 'custom-hit', kind: 'toHit', value: 4 },
      { id: 'custom-damage', kind: 'damage', value: 2 },
    ],
  };
  const inferredTagMod: CustomWeaponMod = {
    id: 'small-guns-mod',
    name: 'Rifle Tuning',
    description: 'A mod for weapons classified as small guns.',
    programmatic: true,
    appliesToTags: ['small-guns'],
    effects: [{ id: 'inferred-range', kind: 'range', value: 3 }],
  };
  const bundle = createCampaignBundle({
    ...state,
    customWeapons: [taggedWeapon, untaggedWeapon],
    customWeaponMods: [customTagMod, inferredTagMod],
    campaignRuleTags,
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));

  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') return;

  const importedWeapon = parsed.bundle.state.customWeapons.find(weapon => weapon.id === taggedWeapon.id);
  const importedUntaggedWeapon = parsed.bundle.state.customWeapons.find(weapon => weapon.id === untaggedWeapon.id);
  const importedMods = parsed.bundle.state.customWeaponMods ?? [];
  assert.ok(importedWeapon);
  assert.ok(importedUntaggedWeapon);
  assert.deepEqual(importedWeapon.tags, ['vault-tech']);
  assert.deepEqual(importedWeapon.mods, ['vault-tech-mod', 'small-guns-mod']);
  assert.deepEqual(importedUntaggedWeapon.mods, ['vault-tech-mod']);
  assert.deepEqual(parsed.bundle.state.campaignRuleTags, campaignRuleTags);
  assert.deepEqual(parsed.bundle.state.campaignRuleTags?.[0], {
    id: 'vault-tech',
    label: 'Vault Tech',
    appliesTo: 'weapon',
    retired: true,
  }, 'the retired campaign tag keeps its stable ID and definition in the export');
  assert.equal(importedUntaggedWeapon.tags?.includes('vault-tech') ?? false, false);

  assert.equal(computeCustomWeaponModEffects(
    importedWeapon.mods, importedMods, importedWeapon,
  ).toHit, 4, 'the imported custom tag still enables its mod effect');
  assert.equal(computeCustomWeaponModEffects(
    importedWeapon.mods, importedMods, importedWeapon,
  ).damageComponents[0]?.dmgBonus, 2, 'the imported custom tag still enables its damage effect');
  const untaggedTotals = computeCustomWeaponModEffects(
    importedUntaggedWeapon.mods, importedMods, importedUntaggedWeapon,
  );
  assert.equal(untaggedTotals.toHit, 0, 'the imported weapon without the custom tag receives no to-hit bonus');
  assert.deepEqual(untaggedTotals.damageComponents, [],
    'the imported weapon without the custom tag receives no damage component');
  assert.equal(computeCustomWeaponModEffects(
    importedWeapon.mods, importedMods, importedWeapon,
  ).range, 3, 'the inferred built-in weapon tag still enables its mod effect');

  const importedModEffects = computeCustomWeaponModEffects(
    importedWeapon.mods, importedMods, importedWeapon,
  );
  const baseChanceToHit = 45;
  const attackRoll = 48;
  const importedChanceToHit = Math.max(1, Math.min(99, baseChanceToHit + importedModEffects.toHit));
  assert.equal(importedChanceToHit, 49, 'the selected imported mod adds its to-hit bonus to the attack');
  assert.equal(attackRoll <= importedChanceToHit, true,
    'the imported mod changes a borderline attack from a miss to a hit');
  assert.equal(attackRoll <= baseChanceToHit, false,
    'the same attack misses without the imported mod');

  const rangeOnlyEffects = computeCustomWeaponModEffects(
    [inferredTagMod.id], importedMods, importedWeapon,
  );
  const effectiveRange = importedWeapon.rangeNormal + rangeOnlyEffects.range;
  const boardDistance = 24;
  const statRange = 9; // Perception 5: 2 × Perception − 1.
  const distancePenalty = (weaponRange: number) =>
    -3 * Math.max(0, Math.ceil(boardDistance - Math.max(0, weaponRange) - statRange));
  const baseDistancePenalty = distancePenalty(importedWeapon.rangeNormal);
  const importedDistancePenalty = distancePenalty(effectiveRange);
  const attackChance = (weaponRange: number) =>
    Math.max(1, Math.min(99, 45 + distancePenalty(weaponRange)));
  const attackRollAtDistance = 35;
  assert.equal(rangeOnlyEffects.toHit, 0, 'the selected range upgrade has no separate to-hit bonus');
  assert.equal(rangeOnlyEffects.range, 3, 'the imported selected upgrade adds three range');
  assert.equal(effectiveRange, 13, 'the imported weapon uses its base range plus the selected upgrade');
  assert.equal(baseDistancePenalty, -15, 'the unmodified weapon incurs the full distance penalty');
  assert.equal(importedDistancePenalty, -6, 'the imported range upgrade reduces the distance penalty');
  assert.equal(attackChance(importedWeapon.rangeNormal), 30);
  assert.equal(attackChance(effectiveRange), 39);
  assert.equal(attackRollAtDistance <= attackChance(importedWeapon.rangeNormal), false,
    'the attack misses without the imported range upgrade');
  assert.equal(attackRollAtDistance <= attackChance(effectiveRange), true,
    'the imported range upgrade changes the same distant attack into a hit');

  const effectiveRangeCalculation = combatScreen.slice(
    combatScreen.indexOf('// Effective weapon range:'),
    combatScreen.indexOf('const boardSource', combatScreen.indexOf('// Effective weapon range:')),
  );
  assert.match(effectiveRangeCalculation, /modBonuses\.range/,
    'combat effective range includes the computed imported weapon-mod bonus');
  const distanceCalculation = combatScreen.slice(
    combatScreen.indexOf('const rangeMod ='),
    combatScreen.indexOf('const boardCorridor', combatScreen.indexOf('const rangeMod =')),
  );
  assert.match(distanceCalculation, /boardDistance[\s\S]*effectiveRange/,
    'board distance penalties use the effective weapon range');
  const hitChanceCalculation = combatScreen.slice(
    combatScreen.indexOf('const computeCtH ='),
    combatScreen.indexOf('// Double shot:', combatScreen.indexOf('const computeCtH =')),
  );
  assert.match(hitChanceCalculation, /\+ rangeMod/,
    'the range-derived distance penalty is included in resolved hit chance');
  assert.match(combatScreen, /toHit: modEffects\.toHit \+ customModEffects\.toHit/);
  assert.match(hitChanceCalculation, /\+ modBonuses\.toHit/);
  assert.match(combatScreen, /Range modifier · weapon range \$\{weapon \? effectiveRange : '—'\}/,
    'the displayed hit-chance breakdown shows the same effective range');
  assert.match(combatScreen, /<FormulaLine label="Weapon modifications" value=\{`\$\{modBonuses\.toHit >= 0 \? '\+' : ''\}\$\{modBonuses\.toHit\}%`\}/);
});

test('custom weapon mod bonuses update when a required campaign tag is removed and restored', () => {
  const tagId = 'campaign-calibrated';
  const modId = 'campaign-calibrator';
  const mod: CustomWeaponMod = {
    id: modId,
    name: 'Campaign Calibrator',
    description: 'A campaign-specific weapon upgrade.',
    programmatic: true,
    appliesToTags: [tagId],
    effects: [
      { id: 'calibrated-hit', kind: 'toHit', value: 4 },
      { id: 'calibrated-damage', kind: 'damage', value: 2 },
    ],
  };
  const taggedWeapon: Weapon = {
    ...customWeapon,
    tags: [tagId],
    mods: [modId],
  };

  const activeEffects = computeCustomWeaponModEffects(taggedWeapon.mods, [mod], taggedWeapon);
  assert.equal(activeEffects.toHit, 4, 'the matching tag activates the to-hit bonus');
  assert.equal(activeEffects.damageComponents[0]?.dmgBonus, 2,
    'the matching tag activates the damage bonus');
  assert.deepEqual(taggedWeapon.mods, [modId], 'the mod is installed before the tag changes');

  const weaponWithoutTag: Weapon = { ...taggedWeapon, tags: [] };
  const inactiveEffects = computeCustomWeaponModEffects(
    weaponWithoutTag.mods, [mod], weaponWithoutTag,
  );
  assert.deepEqual(weaponWithoutTag.mods, [modId], 'removing the tag leaves the mod installed');
  assert.equal(inactiveEffects.toHit, 0, 'removing the tag immediately removes the to-hit bonus');
  assert.deepEqual(inactiveEffects.damageComponents, [],
    'removing the tag immediately removes the damage bonus');

  const baseChanceToHit = 45;
  const attackRoll = 48;
  const chanceToHit = (toHitBonus: number) =>
    Math.max(1, Math.min(99, baseChanceToHit + toHitBonus));
  assert.equal(attackRoll <= chanceToHit(activeEffects.toHit), true,
    'the active displayed bonus lets the attack hit');
  assert.equal(attackRoll <= chanceToHit(inactiveEffects.toHit), false,
    'the current tag state removes that bonus from attack calculations');

  const weaponWithRestoredTag: Weapon = { ...weaponWithoutTag, tags: [tagId] };
  const restoredEffects = computeCustomWeaponModEffects(
    weaponWithRestoredTag.mods, [mod], weaponWithRestoredTag,
  );
  assert.deepEqual(weaponWithRestoredTag.mods, [modId],
    'restoring the tag leaves the same mod installed');
  assert.equal(restoredEffects.toHit, 4, 'restoring the tag reactivates the to-hit bonus');
  assert.equal(restoredEffects.damageComponents[0]?.dmgBonus, 2,
    'restoring the tag reactivates the damage bonus');
  assert.equal(attackRoll <= chanceToHit(restoredEffects.toHit), true,
    'the restored bonus is reflected in attack calculations');
});

test('malformed equipment tags are discarded without rejecting the rest of an imported campaign', () => {
  const bundle = createCampaignBundle({
    ...state,
    customWeapons: [customWeapon],
    customArmor: [customArmor],
  }, []);
  const malformedPortable = {
    ...bundle,
    state: {
      ...bundle.state,
      customWeapons: [{ ...customWeapon, tags: { invalid: true } }],
      customArmor: [{ ...customArmor, tags: ['kept-tag', 17, null] }],
    },
  };
  const portable = parseCampaignFile(JSON.stringify(malformedPortable));

  assert.equal(portable.ok, true);
  if (portable.ok && portable.source === 'portable') {
    assert.equal(portable.bundle.state.characters.length, state.characters.length);
    assert.equal(portable.bundle.state.customWeapons[0].id, customWeapon.id);
    assert.equal('tags' in portable.bundle.state.customWeapons[0], false);
    assert.deepEqual(portable.bundle.state.customArmor[0].tags, ['kept-tag']);
  }

  const malformedLegacy = {
    ...state,
    customWeapons: [{ ...customWeapon, tags: 'invalid' }],
    customArmor: [{ ...customArmor, tags: ['kept-tag', false] }],
  };
  const legacy = parseCampaignFile(JSON.stringify(malformedLegacy));

  assert.equal(legacy.ok, true);
  if (legacy.ok && legacy.source === 'legacy') {
    assert.equal(legacy.state.characters.length, state.characters.length);
    assert.equal('tags' in legacy.state.customWeapons[0], false);
    assert.deepEqual(legacy.state.customArmor[0].tags, ['kept-tag']);
  }
});

test('legacy and portable campaigns without options remain accepted', () => {
  const bundle = createCampaignBundle(state, []);
  const {
    visualTheme: _theme,
    systemSoundsEnabled: _sounds,
    combatSoundsEnabled: _combatSounds,
    combatVoiceVolume: _combatVoiceVolume,
    combatEffectsVolume: _combatEffectsVolume,
    combatSoundsVolume: _legacyCombatSoundsVolume,
    musicEnabled: _music,
    missingExplosiveBlastZoneHouseRule: _blastHouseRule,
    mutantGhoulRadiationRules: _mutantRadiation,
    ghoulRadiationHealingOption: _ghoulHealing,
    ...olderState
  } = bundle.state;
  const portable = { ...bundle, state: olderState };
  for (const file of [state, portable]) {
    const parsed = parseCampaignFile(JSON.stringify(file));
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      const loadedState = parsed.source === 'portable' ? parsed.bundle.state : parsed.state;
      assert.equal(loadedState.visualTheme, undefined);
      assert.equal(loadedState.systemSoundsEnabled, undefined);
      assert.equal(loadedState.combatSoundsEnabled, undefined);
      assert.equal(loadedState.combatSoundsVolume, undefined);
      assert.equal(loadedState.musicEnabled, undefined);
      assert.equal(loadedState.missingExplosiveBlastZoneHouseRule, undefined);
      assert.equal(loadedState.mutantGhoulRadiationRules, undefined);
      assert.equal(loadedState.ghoulRadiationHealingOption, undefined);
    }
  }
});

test('campaign imports reject invalid theme, audio, and mutant radiation options', () => {
  const bundle = createCampaignBundle(state, []);
  for (const invalidSettings of [
    { visualTheme: 'northern' },
    { systemSoundsEnabled: 'false' },
    { combatSoundsEnabled: 1 },
    { combatVoiceVolume: -0.1 },
    { combatVoiceVolume: 1.1 },
    { combatEffectsVolume: -0.1 },
    { combatEffectsVolume: 1.1 },
    { combatSoundsVolume: -0.1 },
    { combatSoundsVolume: 1.1 },
    { musicEnabled: 0 },
    { missingExplosiveBlastZoneHouseRule: 'yes' },
    { mutantGhoulRadiationRules: 'yes' },
    { ghoulRadiationHealingOption: 5 },
  ]) {
    const parsed = parseCampaignFile(JSON.stringify({
      ...bundle,
      state: { ...bundle.state, ...invalidSettings },
    }));
    assert.equal(parsed.ok, false);
  }
});

for (const { label, settings, expected } of [
  { label: 'enabled Hardcore rules', settings: { hardcoreRadiationRules: true }, expected: true },
  { label: 'disabled Hardcore rules', settings: { hardcoreRadiationRules: false }, expected: false },
  { label: 'missing rules default to disabled', settings: {}, expected: false },
  { label: 'enabled legacy Fallout 3 rules', settings: { fallout3RadiationDebuffs: true }, expected: true },
  { label: 'disabled legacy Fallout 3 rules', settings: { fallout3RadiationDebuffs: false }, expected: false },
  {
    label: 'explicit Hardcore off overrides legacy on',
    settings: { fallout3RadiationDebuffs: true, hardcoreRadiationRules: false },
    expected: false,
  },
  {
    label: 'explicit Hardcore on overrides legacy off',
    settings: { fallout3RadiationDebuffs: false, hardcoreRadiationRules: true },
    expected: true,
  },
]) {
  test(`campaign export/import preserves radiation settings: ${label}`, async () => {
    const asset = portraitAsset(character.id, 'image/jpeg', 'AQID');
    assert.ok(asset);
    const bundle = createCampaignBundle({ ...state, ...settings }, [asset]);
    assert.equal(bundle.state.hardcoreRadiationRules, expected);
    assert.equal('fallout3RadiationDebuffs' in bundle.state, false);

    const parsed = parseCampaignFile(JSON.stringify(bundle));
    assert.ok(parsed.ok);
    assert.equal(parsed.source, 'portable');
    if (parsed.source !== 'portable') assert.fail('Expected a portable campaign');
    assert.equal(parsed.bundle.state.hardcoreRadiationRules, expected);

    const restored = await restoreCampaignPortraits(parsed.bundle, async image =>
      `restored://${portraitOwnerId(image)}`);
    assert.equal(restored.restored, 1);
    assert.equal(restored.state.hardcoreRadiationRules, expected);
    assert.equal(restored.state.characters[0].portrait, 'restored://character-1');
  });
}

test('older raw and portable campaigns without radiation settings remain default-off', () => {
  const { hardcoreRadiationRules: _rules, ...olderState } = createCampaignBundle(state, []).state;
  const olderBundle = { ...createCampaignBundle(state, []), state: olderState };
  for (const [source, file] of [['legacy', olderState], ['portable', olderBundle]] as const) {
    assert.equal('hardcoreRadiationRules' in olderState, false);
    assert.equal('fallout3RadiationDebuffs' in olderState, false);
    const parsed = parseCampaignFile(JSON.stringify(file));
    assert.ok(parsed.ok);
    assert.equal(parsed.source, source);
    const importedState = parsed.source === 'portable' ? parsed.bundle.state : parsed.state;
    assert.equal(importedState.hardcoreRadiationRules ?? false, false);
    assert.equal(createCampaignBundle(importedState, []).state.hardcoreRadiationRules, false);
  }
});

test('campaign ammo weight profiles survive portable export and invalid profiles are rejected', () => {
  const profiles = {
    'shared-ammo': { mode: 'box' as const, weightPerBox: 8, roundsPerBox: 40 },
  };
  const bundle = createCampaignBundle({ ...state, ammoWeightProfiles: profiles }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.ok(parsed.ok);
  if (parsed.source !== 'portable') assert.fail('Expected a portable campaign');
  assert.deepEqual(parsed.bundle.state.ammoWeightProfiles, profiles);

  assert.deepEqual(parseCampaignFile(JSON.stringify({
    ...bundle,
    state: { ...bundle.state, ammoWeightProfiles: { 'shared-ammo': { mode: 'box', weightPerBox: -1 } } },
  })), { ok: false, error: 'The campaign export is incomplete or damaged.' });
});

test('radiation settings do not bypass malformed portable campaign validation', () => {
  for (const hardcoreRadiationRules of [true, false]) {
    const bundle = createCampaignBundle({ ...state, hardcoreRadiationRules }, []);
    for (const characters of [[{ id: 'incomplete-character' }], [character, { ...character }]]) {
      assert.deepEqual(parseCampaignFile(JSON.stringify({
        ...bundle,
        state: { ...bundle.state, characters },
      })), {
        ok: false,
        error: 'The campaign export is incomplete or damaged.',
      });
    }
  }
});

test('portable characters accept legacy missing radiation and validate a present meter', () => {
  const legacy = createCharacterBundle(character, [customWeapon], [customArmor]);
  assert.equal(parseIndividualFile(JSON.stringify(legacy)).ok, true);
  const current = createCharacterBundle({ ...character, accumulatedRadiation: 425 }, [customWeapon], [customArmor]);
  assert.equal(parseIndividualFile(JSON.stringify(current)).ok, true);
  const invalid = { ...current, character: { ...current.character, accumulatedRadiation: 425.5 } };
  assert.equal(parseIndividualFile(JSON.stringify(invalid)).ok, false);
});

test('Karma totals and chronological logs survive individual and campaign portable exports', () => {
  const karmaLog = [
    { id: 'karma-1', change: 300, reason: 'Helped a settlement', createdAt: 1000 },
    { id: 'karma-2', change: -50, reason: 'Stole supplies', createdAt: 2000 },
    { id: 'karma-3', change: 0, reason: 'Spared a traveler without changing Karma', createdAt: 3000 },
  ];
  const karmaCharacter = { ...character, karma: 250, karmaLog };

  const characterExport = createCharacterBundle(karmaCharacter, [customWeapon], [customArmor]);
  const parsedCharacter = parseIndividualFile(JSON.stringify(characterExport));
  assert.equal(parsedCharacter.ok, true);
  if (parsedCharacter.ok && parsedCharacter.kind === 'character') {
    assert.equal(parsedCharacter.bundle.character.karma, 250);
    assert.deepEqual(parsedCharacter.bundle.character.karmaLog, karmaLog);
  }

  const campaignExport = createCampaignBundle({ ...state, characters: [karmaCharacter] }, []);
  const parsedCampaign = parseCampaignFile(JSON.stringify(campaignExport));
  assert.equal(parsedCampaign.ok, true);
  if (parsedCampaign.ok && parsedCampaign.source === 'portable') {
    assert.equal(parsedCampaign.bundle.state.characters[0].karma, 250);
    assert.deepEqual(parsedCampaign.bundle.state.characters[0].karmaLog, karmaLog);
  }
});

test('portable campaign keeps zero Karma neutral for a level-two character', () => {
  const neutralCharacter: Character = {
    ...character,
    level: 2,
    karma: 0,
    karmaLog: [],
  };
  const exported = createCampaignBundle({ ...state, characters: [neutralCharacter] }, []);
  const parsed = parseCampaignFile(JSON.stringify(exported));

  assert.equal(parsed.ok, true, 'the exported campaign imports as a valid portable bundle');
  if (!parsed.ok || parsed.source !== 'portable') return;

  const importedCharacter = parsed.bundle.state.characters[0];
  assert.equal(importedCharacter.level, 2);
  assert.equal(importedCharacter.karma, 0);
  assert.deepEqual(importedCharacter.karmaLog, []);
  assert.equal(karmaGroupFor(importedCharacter.karma), 'Neutral');
  assert.equal(karmaTitleFor(importedCharacter.level, importedCharacter.karma), 'Wasteland Renegade');
});

test('an empty Karma history stays neutral through portable character export and import', async () => {
  const removedFinalEntry = removeKarmaLogEntry([{
    id: 'final-karma-entry',
    change: 25,
    reason: 'Helped a traveler',
    createdAt: 1000,
  }], 'final-karma-entry');
  assert.ok(removedFinalEntry, 'removing the final Karma entry produces a neutral character state');
  const neutralCharacter: Character = { ...character, level: 2, ...removedFinalEntry };
  const exported = createCharacterBundle(neutralCharacter, [customWeapon], [customArmor]);

  assert.equal(exported.character.karma, 0, 'portable conversion exports the zero Karma total');
  assert.deepEqual(exported.character.karmaLog, [], 'portable conversion exports the empty history');

  let importedCharacter: Character | undefined;
  const result = await withParsedIndividualFile(JSON.stringify(exported), parsed => {
    assert.equal(parsed.kind, 'character');
    if (parsed.kind !== 'character') return;
    importedCharacter = {
      ...parsed.bundle.character,
      ...normalizeKarmaFields(parsed.bundle.character),
    };
  });

  assert.equal(result.ok, true, 'the portable character import accepts the empty Karma history');
  assert.ok(importedCharacter, 'the import callback receives the character');
  assert.equal(importedCharacter.karma, 0);
  assert.deepEqual(importedCharacter.karmaLog, []);
  assert.equal(karmaGroupFor(importedCharacter.karma), 'Neutral');
  assert.equal(karmaTitleFor(importedCharacter.level, importedCharacter.karma), 'Wasteland Renegade');

  const importFlow = sourceBetween(
    campaignScreen,
    'const importIndividualJson = async',
    'const importJsonFile = async',
  );
  const characterImportFlow = sourceBetween(importFlow, 'const willImportCharacter =', 'const characterNote =');
  assert.match(campaignScreen, /withParsedIndividualFile\(trimmed/);
  assert.match(characterImportFlow, /importIndividualCharacterBundle\(\s*\{\s*\.\.\.bundle,\s*character:\s*importedCharacter\s*\},\s*choice,\s*willImportCharacter,\s*soundProfileChoices,?\s*\)/);
  assert.doesNotMatch(characterImportFlow, /updateCustomWeapon|addCustomWeapon|updateCustomArmor|addCustomArmor/);
  assert.match(appContextSource, /setState\(current => applyPortableCharacterBundle\(/);
  assert.match(appContextSource, /function normalizeCharacterAmmoStates\([\s\S]*?\.\.\.normalizeKarmaFields\(character\)/);
  assert.match(appContextSource, /const addCharacter = useCallback\([\s\S]*?normalizeCharacterAmmoStates\(migratedCharacter/);
  assert.match(appContextSource, /const updateCharacter = useCallback\([\s\S]{0,5000}?normalizeCharacterAmmoStates\(/);
});

test('portable imports accept legacy characters but reject invalid or inconsistent Karma data', () => {
  const legacy = createCharacterBundle(character, [customWeapon], [customArmor]);
  assert.equal('karma' in legacy.character, false);
  assert.equal('karmaLog' in legacy.character, false);
  assert.equal(parseIndividualFile(JSON.stringify(legacy)).ok, true);

  const withKarma = createCharacterBundle({
    ...character,
    karma: 25,
    karmaLog: [
      { id: 'karma-1', change: 25, reason: 'Saved a traveler', createdAt: 1000 },
      { id: 'karma-2', change: 0, reason: 'Allowed a traveler to pass', createdAt: 2000 },
    ],
  }, [customWeapon], [customArmor]);
  assert.equal(parseIndividualFile(JSON.stringify(withKarma)).ok, true);
  assert.equal(parseIndividualFile(JSON.stringify({
    ...withKarma,
    character: { ...withKarma.character, karma: 26 },
  })).ok, false);
  assert.equal(parseIndividualFile(JSON.stringify({
    ...withKarma,
    character: { ...withKarma.character, karmaLog: [{ id: 'karma-1', change: 0, reason: '', createdAt: 1000 }] },
  })).ok, false);
  assert.equal(parseIndividualFile(JSON.stringify({
    ...withKarma,
    character: { ...withKarma.character, karma: 1001 },
  })).ok, false);
});

test('legacy character import normalizes missing Karma before resolving its level title', () => {
  const legacyCharacter = { ...character, level: 2 };
  const legacy = createCharacterBundle(legacyCharacter, [customWeapon], [customArmor]);
  assert.equal('karma' in legacy.character, false);
  assert.equal('karmaLog' in legacy.character, false);

  const parsed = parseIndividualFile(JSON.stringify(legacy));
  assert.ok(parsed.ok);
  if (!parsed.ok || parsed.kind !== 'character') return;

  const importedCharacter = {
    ...parsed.bundle.character,
    ...normalizeKarmaFields(parsed.bundle.character),
  };
  assert.equal(importedCharacter.karma, 0);
  assert.deepEqual(importedCharacter.karmaLog, []);
  assert.equal(karmaGroupFor(importedCharacter.karma), 'Neutral');
  assert.equal(karmaTitleFor(importedCharacter.level, importedCharacter.karma), 'Wasteland Renegade');
});

test('faction Fame and Infamy totals and explanatory history survive portable exports and reject inconsistent records', () => {
  const factionReputations: NonNullable<Character['factionReputations']> = [{
    id: 'faction-rep-1',
    name: 'Brotherhood of Steel',
    fame: 3,
    infamy: 0,
    customTitle: 'Paladin',
    log: [
      { id: 'fame-1', kind: 'fame', change: 5, reason: 'Recovered a lost holotape', createdAt: 1000 },
      { id: 'fame-2', kind: 'fame', change: -2, reason: 'Lost standing after an argument', createdAt: 2000 },
    ],
  }];
  const bundle = createCharacterBundle({ ...character, factionReputations }, [customWeapon], [customArmor]);
  const parsed = parseIndividualFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.kind === 'character') {
    assert.deepEqual(parsed.bundle.character.factionReputations, factionReputations);
    assert.equal('thresholdProfile' in parsed.bundle.character.factionReputations![0], false);
  }
  const legacyProfileFile = parseIndividualFile(JSON.stringify({
    ...bundle,
    character: {
      ...bundle.character,
      factionReputations: [{ ...factionReputations[0], thresholdProfile: 'brotherhood-of-steel' }],
    },
  }));
  assert.equal(legacyProfileFile.ok, true);

  const campaignBundle = createCampaignBundle({ ...state, characters: [{ ...character, factionReputations }] }, []);
  const parsedCampaign = parseCampaignFile(JSON.stringify(campaignBundle));
  assert.equal(parsedCampaign.ok, true);
  if (parsedCampaign.ok && parsedCampaign.source === 'portable') {
    assert.deepEqual(parsedCampaign.bundle.state.characters[0].factionReputations, factionReputations);
  }

  assert.equal(parseIndividualFile(JSON.stringify({
    ...bundle,
    character: {
      ...bundle.character,
      factionReputations: [{ ...factionReputations[0], fame: 4 }],
    },
  })).ok, false);
  assert.equal(parseIndividualFile(JSON.stringify({
    ...bundle,
    character: {
      ...bundle.character,
      factionReputations: [{ ...factionReputations[0], thresholdProfile: 'made-up-profile' }],
    },
  })).ok, false);
});

test('unembedded portrait URIs are removed rather than exporting device or network dependencies', () => {
  const bundle = createCampaignBundle({
    ...state,
    characters: [{ ...character, portrait: 'https://example.invalid/private-portrait.jpg' }],
  }, []);
  assert.equal(bundle.state.characters[0].portrait, undefined);
  assert.equal(bundle.assets.length, 0);
});

test('standalone character exports include only referenced custom equipment', () => {
  const bundle = createCharacterBundle(
    character,
    [customWeapon, unrelatedWeapon],
    [customArmor],
    portraitAsset(character.id, 'image/jpeg', 'AQID'),
  );
  assert.deepEqual(bundle.customWeapons.map(weapon => weapon.id), ['custom-rifle']);
  assert.deepEqual(bundle.customArmor.map(armor => armor.id), ['custom-coat']);
  assert.equal(bundle.assets[0]?.kind === 'character-portrait' ? bundle.assets[0].characterId : null, character.id);
  assert.equal(bundle.character.portrait, undefined);
});

test('standalone equipment exports identify their item type', () => {
  const bundle = createEquipmentBundle('weapon', customWeapon);
  assert.equal(bundle.kind, 'equipment');
  assert.equal(bundle.equipmentType, 'weapon');
  assert.equal(bundle.item.id, customWeapon.id);
  assert.equal(bundle.customCombatWeaponSoundProfile, undefined);
});

test('standalone custom weapon exports include only their assigned custom sound profile', () => {
  const customProfile: CustomCombatWeaponSoundProfile = {
    id: 'weapon_sound_shared',
    label: 'Shared pulse rifle',
    audioDataUri: 'data:audio/mpeg;base64,AQID',
  };
  const weapon = { ...customWeapon, combatSoundProfileId: customProfile.id };
  const bundle = createEquipmentBundle('weapon', weapon, customProfile);
  const parsed = parseIndividualFile(JSON.stringify(bundle));

  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.kind === 'equipment') {
    assert.deepEqual(parsed.bundle.customCombatWeaponSoundProfile, customProfile);
    assert.equal((parsed.bundle.item as Weapon).combatSoundProfileId, customProfile.id);
  }

  const unrelatedProfile = { ...customProfile, id: 'weapon_sound_unassigned' };
  assert.equal(
    'customCombatWeaponSoundProfile' in createEquipmentBundle('weapon', weapon, unrelatedProfile),
    false,
    'a sound profile not assigned to the exported weapon is omitted',
  );
  assert.equal(
    'customCombatWeaponSoundProfile' in createEquipmentBundle(
      'weapon',
      { ...weapon, combatSoundProfileId: 'akRifle' },
      customProfile,
    ),
    false,
    'built-in sound assignments do not add custom profile data',
  );
});

test('individual weapon sound imports reject invalid embedded audio and profile limits', () => {
  const profile: CustomCombatWeaponSoundProfile = {
    id: 'weapon_sound_shared',
    label: 'Shared pulse rifle',
    audioDataUri: 'data:audio/mpeg;base64,AQID',
  };
  const weapon = { ...customWeapon, combatSoundProfileId: profile.id };
  const bundle = createEquipmentBundle('weapon', weapon, profile);

  assert.equal(parseIndividualFile(JSON.stringify(bundle)).ok, true);
  assert.equal(parseIndividualFile(JSON.stringify({
    ...bundle,
    customCombatWeaponSoundProfile: { ...profile, audioDataUri: 'data:image/png;base64,AQID' },
  })).ok, false, 'only the supported audio MIME types are accepted');
  assert.equal(parseIndividualFile(JSON.stringify({
    ...bundle,
    customCombatWeaponSoundProfile: {
      ...profile,
      audioDataUri: `data:audio/mpeg;base64,${'A'.repeat(Math.ceil((MAX_CUSTOM_COMBAT_WEAPON_SOUND_AUDIO_BYTES + 1) * 4 / 3))}`,
    },
  })).ok, false, 'audio above the per-profile size limit is rejected');

  const profiles = Array.from({ length: MAX_CUSTOM_COMBAT_WEAPON_SOUND_PROFILES }, (_, index) => ({
    ...profile,
    id: `weapon_sound_${index}`,
  }));
  assert.equal(isCustomCombatWeaponSoundProfileCollection(profiles), true);
  assert.equal(isCustomCombatWeaponSoundProfileCollection([...profiles, profile]), false);
});

test('custom gear tag labels survive campaign, character, and standalone equipment transfers', () => {
  const taggedWeapon: Weapon = {
    ...customWeapon,
    tags: ['missing-weapon-tag'],
    tagLabels: { 'missing-weapon-tag': 'Pulse Weapon' },
  };
  const taggedArmor: Armor = {
    ...customArmor,
    tags: ['missing-armor-tag'],
    tagLabels: { 'missing-armor-tag': 'Ceramic Armor' },
  };
  const campaign = parseCampaignFile(JSON.stringify(createCampaignBundle({
    ...state,
    customWeapons: [taggedWeapon],
    customArmor: [taggedArmor],
  }, [])));
  assert.equal(campaign.ok, true);
  if (campaign.ok && campaign.source === 'portable') {
    assert.deepEqual(campaign.bundle.state.customWeapons[0].tagLabels, taggedWeapon.tagLabels);
    assert.deepEqual(campaign.bundle.state.customArmor[0].tagLabels, taggedArmor.tagLabels);
  }

  const characterTransfer = parseIndividualFile(JSON.stringify(
    createCharacterBundle(character, [taggedWeapon], [taggedArmor]),
  ));
  assert.equal(characterTransfer.ok, true);
  if (characterTransfer.ok && characterTransfer.kind === 'character') {
    assert.deepEqual(characterTransfer.bundle.customWeapons[0].tagLabels, taggedWeapon.tagLabels);
    assert.deepEqual(characterTransfer.bundle.customArmor[0].tagLabels, taggedArmor.tagLabels);
  }

  const equipmentTransfer = parseIndividualFile(JSON.stringify(
    createEquipmentBundle('armor', taggedArmor),
  ));
  assert.equal(equipmentTransfer.ok, true);
  if (equipmentTransfer.ok && equipmentTransfer.kind === 'equipment') {
    assert.deepEqual(equipmentTransfer.bundle.item.tagLabels, taggedArmor.tagLabels);
  }
});

test('portable campaign imports recover missing gear labels without changing tag matches', () => {
  const oldWeaponTag = 'removed-pulse-weapon-tag';
  const oldArmorTag = 'removed-ceramic-armor-tag';
  const oldWeapon: Weapon = { ...customWeapon, tags: [oldWeaponTag] };
  const oldArmor: Armor = { ...customArmor, tags: [oldArmorTag] };
  const savedPerk: CustomPerkDefinition = {
    id: 'portable-legacy-tag-perk',
    name: 'Portable Legacy Tag Perk',
    description: 'Retains the old labels for matching tags.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: {
      weaponTags: [oldWeaponTag],
      weaponTagLabels: { [oldWeaponTag]: 'Pulse Weapon' },
      armorTags: [oldArmorTag],
      armorTagLabels: { [oldArmorTag]: 'Ceramic Armor' },
    },
    effects: [],
  };
  const portable = createCampaignBundle({
    ...state,
    customWeapons: [oldWeapon],
    customArmor: [oldArmor],
    customPerks: [savedPerk],
    campaignRuleTags: [],
  }, []);
  const imported = parseCampaignFile(JSON.stringify(portable));

  assert.ok(imported.ok && imported.source === 'portable');
  if (!imported.ok || imported.source !== 'portable') return;
  const importedWeapon = imported.bundle.state.customWeapons[0];
  const importedArmor = imported.bundle.state.customArmor[0];
  assert.deepEqual(importedWeapon.tags, [oldWeaponTag]);
  assert.deepEqual(importedArmor.tags, [oldArmorTag]);
  assert.equal(importedWeapon.tagLabels?.[oldWeaponTag], 'Pulse Weapon');
  assert.equal(importedArmor.tagLabels?.[oldArmorTag], 'Ceramic Armor');
  assert.equal(customRuleConditionMatches(character, importedWeapon, [importedArmor], 'single', {
    weaponTags: [oldWeaponTag],
    armorTags: [oldArmorTag],
  }), true, 'the original IDs continue to satisfy perk conditions');
});

test('individual character files validate dependencies and restore only their matching portrait', async () => {
  const asset = portraitAsset(character.id, 'image/jpeg', 'AQID');
  assert.ok(asset);
  const exported = createCharacterBundle(character, [customWeapon], [customArmor], asset);
  const parsed = parseIndividualFile(JSON.stringify({
    ...exported,
    character: { ...exported.character, portrait: 'file:///attacker-controlled.jpg' },
  }));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.kind === 'character') {
    assert.equal(parsed.bundle.character.portrait, undefined);
    assert.equal(parsed.bundle.customWeapons[0].id, customWeapon.id);
    assert.equal(parsed.bundle.customArmor[0].id, customArmor.id);
    const restored = await restoreCharacterPortrait(
      parsed.bundle,
      async image => `restored://${portraitOwnerId(image)}`,
    );
    assert.equal(restored.character.portrait, `restored://${character.id}`);
    assert.equal(restored.restored, 1);
  }
});

test('individual character files ignore corrupt, duplicate, and mismatched portrait assets', () => {
  const asset = portraitAsset(character.id, 'image/png', 'AQID');
  assert.ok(asset);
  const exported = createCharacterBundle(character, [customWeapon], [customArmor], asset);
  const parsed = parseIndividualFile(JSON.stringify({
    ...exported,
    assets: [
      asset,
      asset,
      { ...asset, characterId: 'someone-else' },
      { ...asset, base64: 'invalid!' },
    ],
  }));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.kind === 'character') {
    assert.equal(parsed.bundle.assets.length, 1);
    assert.equal(parsed.ignoredAssets, 3);
  }
});

test('individual equipment files accept only structurally valid custom equipment', () => {
  const weapon = parseIndividualFile(JSON.stringify(createEquipmentBundle('weapon', customWeapon)));
  assert.equal(weapon.ok, true);
  if (weapon.ok) {
    assert.equal(weapon.kind, 'equipment');
    if (weapon.kind === 'equipment') assert.equal(weapon.bundle.item.id, customWeapon.id);
  }

  const builtIn = parseIndividualFile(JSON.stringify(createEquipmentBundle(
    'weapon',
    { ...customWeapon, isCustom: false },
  )));
  assert.deepEqual(builtIn, {
    ok: false,
    error: 'The equipment export is incomplete, damaged, or not custom equipment.',
  });
});

test('vehicle bundles reject linked custom weapons using built-in weapon IDs', () => {
  const builtInLinkedWeapon = {
    ...customWeapon,
    id: BUILT_IN_VEHICLE_WEAPONS[0].id,
    name: 'Spoofed built-in vehicle weapon',
  };
  const vehicle = {
    ...BUILT_IN_VEHICLES[0],
    id: 'vehicle-with-built-in-weapon-conflict',
    isCustom: true,
    weaponSlots: [{
      id: 'built-in-weapon-mount',
      name: 'Built-in weapon mount',
      weaponId: builtInLinkedWeapon.id,
      quantity: 1,
    }],
  };
  const parsed = parseIndividualFile(JSON.stringify(createVehicleBundle(vehicle, [builtInLinkedWeapon])));
  assert.equal(parsed.ok, true, 'the bundle remains parseable so the import screen can explain the collision');
  if (!parsed.ok || parsed.kind !== 'vehicle') return;

  assert.deepEqual(
    findBuiltInWeaponConflictsForVehicleImport(parsed.bundle.customWeapons, [customWeapon]),
    [builtInLinkedWeapon],
    'IDs from the built-in vehicle-weapon catalog are rejected even when the bundled record claims to be custom',
  );
  assert.deepEqual(
    findBuiltInWeaponConflictsForVehicleImport([customWeapon], [BUILT_IN_WEAPONS[0], ...BUILT_IN_VEHICLE_WEAPONS]),
    [],
    'a valid custom linked weapon remains eligible for import',
  );
});

test('standalone character and equipment imports preserve valid weapon and armor tags', () => {
  const taggedWeapon = { ...customWeapon, tags: ['campaign-weapon', 'two-handed'] };
  const taggedArmor = { ...customArmor, tags: ['campaign-armor', 'reinforced'] };
  const characterBundle = createCharacterBundle(character, [taggedWeapon], [taggedArmor]);
  const parsedCharacter = parseIndividualFile(JSON.stringify(characterBundle));

  assert.equal(parsedCharacter.ok, true);
  if (parsedCharacter.ok && parsedCharacter.kind === 'character') {
    assert.deepEqual(parsedCharacter.bundle.customWeapons[0].tags, taggedWeapon.tags);
    assert.deepEqual(parsedCharacter.bundle.customArmor[0].tags, taggedArmor.tags);
  }

  for (const [equipmentType, item, expectedTags] of [
    ['weapon', taggedWeapon, taggedWeapon.tags],
    ['armor', taggedArmor, taggedArmor.tags],
  ] as const) {
    const parsedEquipment = parseIndividualFile(JSON.stringify(
      createEquipmentBundle(equipmentType, item as unknown as Weapon | Armor),
    ));
    assert.equal(parsedEquipment.ok, true);
    if (parsedEquipment.ok && parsedEquipment.kind === 'equipment') {
      assert.deepEqual(parsedEquipment.bundle.item.tags, expectedTags);
    }
  }
});

test('standalone equipment imports keep tags active for matching custom perk conditions', () => {
  const importFlow = sourceBetween(
    campaignScreen,
    'const importIndividualJson = async',
    'const importJsonFile = async',
  );
  assert.match(
    importFlow,
    /if \(equipmentType === 'weapon'\) \{\s+const weapon = item as Weapon;\s+if \(existing\) updateCustomWeapon\(weapon\);\s+else addCustomWeapon\(weapon\);/,
    'the standalone weapon import handler stores the complete parsed record',
  );
  assert.match(
    importFlow,
    /\} else \{\s+const armor = item as Armor;\s+if \(existing\) updateCustomArmor\(armor\);\s+else addCustomArmor\(armor\);/,
    'the standalone armor import handler stores the complete parsed record',
  );

  const taggedWeapon: Weapon = {
    ...customWeapon,
    tags: ['standalone-perk-weapon'],
  };
  const taggedArmor: Armor = {
    ...customArmor,
    tags: ['standalone-perk-armor'],
  };
  const parsedWeapon = parseIndividualFile(JSON.stringify(createEquipmentBundle('weapon', taggedWeapon)));
  const parsedArmor = parseIndividualFile(JSON.stringify(createEquipmentBundle('armor', taggedArmor)));
  assert.equal(parsedWeapon.ok, true);
  assert.equal(parsedArmor.ok, true);
  if (!parsedWeapon.ok || parsedWeapon.kind !== 'equipment'
    || !parsedArmor.ok || parsedArmor.kind !== 'equipment') return;

  const importedWeapon = parsedWeapon.bundle.item as Weapon;
  const importedArmor = parsedArmor.bundle.item as Armor;
  const weaponPerk: CustomPerkDefinition = {
    id: 'standalone-imported-weapon-tag-perk',
    name: 'Imported Weapon Tag Perk',
    description: 'A bonus for matching imported weapon tags.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { weaponTags: ['standalone-perk-weapon'] },
    effects: [{ id: 'imported-weapon-tag-bonus', kind: 'toHit', value: 3 }],
  };
  const armorPerk: CustomPerkDefinition = {
    id: 'standalone-imported-armor-tag-perk',
    name: 'Imported Armor Tag Perk',
    description: 'A bonus while wearing matching imported armor.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { armorTags: ['standalone-perk-armor'] },
    effects: [{ id: 'imported-armor-tag-bonus', kind: 'toHit', value: 5 }],
  };
  const owner: Character = {
    ...character,
    perks: [
      { perkId: weaponPerk.id, rank: 1 },
      { perkId: armorPerk.id, rank: 1 },
    ],
  };
  const evaluateImportedEquipment = (weapon: Weapon, armor: Armor) =>
    computeCustomPerkEffects(owner, [weaponPerk, armorPerk], {
      weapon,
      armor: [armor],
      mode: 'single',
    }).toHit;

  assert.equal(evaluateImportedEquipment(importedWeapon, importedArmor), 8,
    'both standalone imports activate their corresponding tag conditions');
  assert.equal(evaluateImportedEquipment(
    { ...importedWeapon, tags: ['unrelated-weapon-tag'] },
    importedArmor,
  ), 5, 'an unrelated weapon tag does not activate the weapon condition');
  assert.equal(evaluateImportedEquipment(
    importedWeapon,
    { ...importedArmor, tags: ['unrelated-armor-tag'] },
  ), 3, 'an unrelated armor tag does not activate the armor condition');
});

test('replacing standalone gear updates its custom perk tag matches', () => {
  const importFlow = sourceBetween(
    campaignScreen,
    'const importIndividualJson = async',
    'const importJsonFile = async',
  );
  const equipmentImportFlow = sourceBetween(
    importFlow,
    "if (parsed.kind === 'equipment')",
    'const { bundle, ignoredAssets } = parsed;',
  );
  assert.match(
    equipmentImportFlow,
    /if \(existing\) \{\s*choice = await requestConflictChoice\(\s*'Equipment ID already exists'/,
    'a same-ID standalone equipment import asks whether to replace the existing item',
  );
  assert.match(equipmentImportFlow, /if \(choice === 'keep'\) \{\s*showStatus/,
    'choosing replace continues past the keep-existing branch');
  assert.match(
    equipmentImportFlow,
    /if \(existing\) updateCustomWeapon\(weapon\);\s*else addCustomWeapon\(weapon\);/,
    'replacement updates the existing weapon record with the imported item',
  );

  const existingWeapon: Weapon = {
    ...customWeapon,
    id: 'replace-tagged-import-weapon',
    tags: ['retired-weapon-tag'],
  };
  const importedWeapon: Weapon = {
    ...existingWeapon,
    name: 'Updated Imported Rifle',
    tags: ['replacement-weapon-tag'],
  };
  const parsed = parseIndividualFile(JSON.stringify(createEquipmentBundle('weapon', importedWeapon)));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.kind !== 'equipment') return;
  const incomingWeapon = parsed.bundle.item as Weapon;
  assert.equal(incomingWeapon.id, existingWeapon.id, 'the imported weapon conflicts by ID');

  const replaceChoice: 'replace' = 'replace';
  const campaignWeapons = [existingWeapon].map(current =>
    replaceChoice === 'replace' && current.id === incomingWeapon.id ? incomingWeapon : current);
  assert.deepEqual(campaignWeapons, [incomingWeapon],
    'choosing replace stores the imported record in place of the matching item');

  const newTagPerk: CustomPerkDefinition = {
    id: 'replace-import-new-tag-perk',
    name: 'Replacement Tag Perk',
    description: 'A bonus for the replacement weapon tag.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { weaponTags: ['replacement-weapon-tag'] },
    effects: [{ id: 'replacement-tag-bonus', kind: 'toHit', value: 4 }],
  };
  const oldTagPerk: CustomPerkDefinition = {
    id: 'replace-import-old-tag-perk',
    name: 'Retired Tag Perk',
    description: 'A bonus for the previous weapon tag.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { weaponTags: ['retired-weapon-tag'] },
    effects: [{ id: 'retired-tag-bonus', kind: 'toHit', value: 6 }],
  };
  const owner: Character = {
    ...character,
    perks: [
      { perkId: newTagPerk.id, rank: 1 },
      { perkId: oldTagPerk.id, rank: 1 },
    ],
  };
  const evaluateWeapon = (weapon: Weapon) => computeCustomPerkEffects(
    owner,
    [newTagPerk, oldTagPerk],
    { weapon, armor: [], mode: 'single' },
  );

  assert.equal(evaluateWeapon(existingWeapon).toHit, 6,
    'the existing weapon initially matches only its old-tag condition');
  const replacedTotals = evaluateWeapon(campaignWeapons[0]);
  assert.equal(replacedTotals.toHit, 4,
    'the replacement tag activates its perk and the old-tag perk no longer applies');
  assert.equal(evaluateWeapon({ ...incomingWeapon, tags: ['unrelated-weapon-tag'] }).toHit, 0,
    'an unrelated tag does not activate either perk condition');
});

test('standalone weapon imports resolve sound-profile conflicts before saving', () => {
  const importFlow = sourceBetween(
    campaignScreen,
    "if (parsed.kind === 'equipment')",
    'const { bundle, ignoredAssets } = parsed;',
  );
  assert.match(importFlow, /parsed\.bundle\.customCombatWeaponSoundProfile/,
    'the import reads the embedded weapon sound profile');
  assert.match(importFlow, /requestConflictChoice\(\s*'Weapon sound profile ID already exists'/,
    'a different campaign profile with the same ID requires an explicit choice');
  assert.match(importFlow, /if \(soundProfileChoice === 'cancel'\) return;/,
    'canceling the sound-profile conflict leaves the import unapplied');
  assert.match(importFlow, /mergeImportedCombatWeaponSoundProfile\([\s\S]*?soundProfileChoice/,
    'the selected keep or replace choice determines the imported profile');
  assert.match(importFlow, /isCustomCombatWeaponSoundProfileCollection\(nextSoundProfiles\)/,
    'the merged campaign profile count and total audio size are validated before saving');
  assert.ok(
    importFlow.indexOf('saveCustomCombatWeaponSoundProfiles(nextSoundProfiles)')
      < importFlow.indexOf('addCustomWeapon(weapon)'),
    'the profile is saved before a weapon that references it is added',
  );

  const exportFlow = sourceBetween(
    campaignScreen,
    'const exportEquipment = async',
    'const exportVehicle = async',
  );
  assert.match(exportFlow, /customCombatWeaponSoundProfiles\.find\(profile => profile\.id === \(item as Weapon\)\.combatSoundProfileId\)/,
    'the exporter selects only the profile assigned to the weapon');
  assert.match(exportFlow, /createEquipmentBundle\(equipmentType, item, soundProfile\)/,
    'the selected custom sound profile is passed into the individual equipment bundle');
});

test('imported character gear tags survive keep or replace choices and campaign reload', async () => {
  const importFlow = sourceBetween(
    campaignScreen,
    'const importIndividualJson = async',
    'const importJsonFile = async',
  );
  const characterImportFlow = sourceBetween(importFlow, 'const willImportCharacter =', 'const characterNote =');
  assert.match(characterImportFlow, /importIndividualCharacterBundle\(/,
    'character and linked equipment use one campaign transaction');

  const taggedWeapon: Weapon = { ...customWeapon, tags: ['incoming-weapon', 'two-handed'] };
  const taggedArmor: Armor = { ...customArmor, tags: ['incoming-armor', 'reinforced'] };
  const exported = createCharacterBundle(
    { ...character, name: 'Imported Courier' },
    [taggedWeapon],
    [taggedArmor],
  );
  const parsed = parseIndividualFile(JSON.stringify(exported));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.kind !== 'character') return;

  const existingWeapon: Weapon = { ...customWeapon, tags: ['existing-weapon'] };
  const existingArmor: Armor = { ...customArmor, tags: ['existing-armor'] };
  const existingCharacter = { ...character, name: 'Current Courier' };
  for (const choice of ['keep', 'replace'] as const) {
    const campaignState: CampaignStateSnapshot & {
      customAmmo: AmmoType[];
      campaignRaceTags: CampaignRaceTag[];
    } = applyPortableCharacterBundle({
      ...state,
      characters: [existingCharacter],
      customWeapons: [existingWeapon],
      customArmor: [existingArmor],
      customAmmo: [] as AmmoType[],
      campaignRaceTags: [] as CampaignRaceTag[],
    }, parsed.bundle, choice, true, (candidate, importedCharacter, replaceExisting) => ({
      ...candidate,
      characters: candidate.characters.map(currentCharacter =>
        currentCharacter.id === importedCharacter.id && replaceExisting ? importedCharacter : currentCharacter),
    }));
    const snapshots = new Map<string, string>();
    const storage = {
      setItem: async (key: string, value: string) => { snapshots.set(key, value); },
      getItem: async (key: string) => snapshots.get(key) ?? null,
    };
    assert.equal(await saveCampaignSnapshot(storage, 'campaign', JSON.stringify(campaignState)), true);
    const savedCampaign = await loadCampaignSnapshot(storage, 'campaign');
    assert.ok(savedCampaign, `${choice} choice leaves a saved campaign to reload`);

    const reloaded = JSON.parse(savedCampaign) as CampaignStateSnapshot;
    assert.equal(
      reloaded.characters[0].name,
      choice === 'replace' ? 'Imported Courier' : 'Current Courier',
      `${choice} choice applies to the character as well as its linked equipment`,
    );
    assert.deepEqual(
      reloaded.customWeapons.find(item => item.id === taggedWeapon.id)?.tags,
      choice === 'replace' ? taggedWeapon.tags : existingWeapon.tags,
      `weapon tags remain intact after ${choice} and reload`,
    );
    assert.deepEqual(
      reloaded.customArmor.find(item => item.id === taggedArmor.id)?.tags,
      choice === 'replace' ? taggedArmor.tags : existingArmor.tags,
      `armor tags remain intact after ${choice} and reload`,
    );
  }
});

test('canceling a tagged character gear conflict leaves campaign data and storage unchanged', async () => {
  const importFlow = sourceBetween(
    campaignScreen,
    'const { bundle, ignoredAssets } = parsed;',
    'const characterNote =',
  );
  assert.match(
    importFlow,
    /if \(choice === 'cancel'\) \{\s*return;\s*\}[\s\S]*?setBusyAction\('import'\)[\s\S]*?importIndividualCharacterBundle\(/,
    'cancel exits before portrait restoration or the campaign update',
  );

  const importedWeapon: Weapon = {
    ...customWeapon,
    name: 'Incoming Tagged Rifle',
    tags: ['incoming-weapon-tag'],
  };
  const importedArmor: Armor = {
    ...customArmor,
    name: 'Incoming Tagged Coat',
    tags: ['incoming-armor-tag'],
  };
  const bundle = createCharacterBundle(
    { ...character, id: 'incoming-character', name: 'Incoming Courier' },
    [importedWeapon],
    [importedArmor],
  );
  const parsed = parseIndividualFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.kind !== 'character') return;
  assert.deepEqual(parsed.bundle.customWeapons[0].tags, importedWeapon.tags);
  assert.deepEqual(parsed.bundle.customArmor[0].tags, importedArmor.tags);

  const before: CampaignStateSnapshot & {
    campaignName: string;
    customAmmo: AmmoType[];
    campaignRaceTags: CampaignRaceTag[];
  } = {
    ...state,
    campaignName: 'Current campaign',
    characters: [character],
    customWeapons: [customWeapon],
    customArmor: [customArmor],
    customAmmo: [],
    campaignRaceTags: [],
  };
  let activeCampaign = before;
  const storage = new Map<string, string>([['campaign', JSON.stringify(before)]]);
  const campaignStorage = {
    setItem: async (key: string, value: string) => { storage.set(key, value); },
    getItem: async (key: string) => storage.get(key) ?? null,
  };

  const result = applyPortableCharacterBundle(
    activeCampaign,
    parsed.bundle,
    'cancel',
    true,
    () => assert.fail('a canceled character import must not prepare or replace the character'),
  );
  activeCampaign = result;

  assert.equal(activeCampaign, before, 'cancel keeps the same in-memory campaign snapshot');
  assert.deepEqual(activeCampaign.characters, [character], 'the current character remains unchanged');
  assert.deepEqual(activeCampaign.customWeapons, [customWeapon], 'the conflicting custom weapon remains unchanged');
  assert.deepEqual(activeCampaign.customArmor, [customArmor], 'the conflicting custom armor remains unchanged');
  assert.equal(
    storage.get('campaign'),
    JSON.stringify(before),
    'cancel does not write a new campaign snapshot',
  );

  const savedCampaign = await loadCampaignSnapshot(campaignStorage, 'campaign');
  assert.ok(savedCampaign, 'the original campaign remains reloadable');
  assert.deepEqual(
    JSON.parse(savedCampaign),
    before,
    'reloading the saved campaign returns the unchanged character and equipment',
  );
});

test('keeping an existing character still imports newly linked tagged gear', async () => {
  const importFlow = sourceBetween(
    campaignScreen,
    'const importIndividualJson = async',
    'const importJsonFile = async',
  );
  const characterImportFlow = sourceBetween(importFlow, 'const willImportCharacter =', 'const characterNote =');
  assert.match(
    characterImportFlow,
    /importIndividualCharacterBundle\(\s*\{\s*\.\.\.bundle,\s*character:\s*importedCharacter\s*\},\s*choice,\s*willImportCharacter,\s*soundProfileChoices,?\s*\)/,
    'the keep choice is passed with the decision not to replace the character',
  );

  const existingCharacter = { ...character, name: 'Current Courier' };
  const newWeapon: Weapon = {
    ...customWeapon,
    id: 'new-linked-import-weapon',
    name: 'New Linked Rifle',
    tags: ['new-weapon-tag', 'two-handed'],
  };
  const newArmor: Armor = {
    ...customArmor,
    id: 'new-linked-import-armor',
    name: 'New Linked Coat',
    tags: ['new-armor-tag', 'reinforced'],
  };
  const importedCharacter = {
    ...character,
    name: 'Imported Courier',
    equippedWeaponId: newWeapon.id,
    inventoryWeaponIds: [newWeapon.id, 'built-in-pistol'],
    equippedBodyArmorId: newArmor.id,
  };
  const parsed = parseIndividualFile(JSON.stringify(
    createCharacterBundle(importedCharacter, [newWeapon], [newArmor]),
  ));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.kind !== 'character') return;

  const current: CampaignStateSnapshot & {
    customAmmo: AmmoType[];
    campaignRaceTags: CampaignRaceTag[];
  } = {
    ...state,
    characters: [existingCharacter],
    customWeapons: [],
    customArmor: [],
    customAmmo: [],
    campaignRaceTags: [],
  };
  const imported = applyPortableCharacterBundle(
    current,
    parsed.bundle,
    'keep',
    false,
    () => {
      assert.fail('keeping the existing character must not prepare or replace it');
    },
  );

  const snapshots = new Map<string, string>();
  const storage = {
    setItem: async (key: string, value: string) => { snapshots.set(key, value); },
    getItem: async (key: string) => snapshots.get(key) ?? null,
  };
  assert.equal(await saveCampaignSnapshot(storage, 'campaign', JSON.stringify(imported)), true);
  const savedCampaign = await loadCampaignSnapshot(storage, 'campaign');
  assert.ok(savedCampaign, 'the campaign with newly imported gear can be reloaded');

  const reloaded = JSON.parse(savedCampaign) as typeof imported;
  assert.deepEqual(reloaded.characters, [existingCharacter], 'the existing character remains unchanged');
  assert.deepEqual(
    reloaded.customWeapons.find(item => item.id === newWeapon.id),
    newWeapon,
    'the new linked weapon and its tags persist after reload',
  );
  assert.deepEqual(
    reloaded.customArmor.find(item => item.id === newArmor.id),
    newArmor,
    'the new linked armor and its tags persist after reload',
  );
});

test('malformed standalone equipment tags are filtered or omitted without rejecting the file', () => {
  const exported = createCharacterBundle(character, [customWeapon], [customArmor]);
  const malformedCharacterBundle = {
    ...exported,
    customWeapons: [{ ...customWeapon, tags: ['kept', 42, null] }],
    customArmor: [{ ...customArmor, tags: { invalid: true } }],
  };
  const parsedCharacter = parseIndividualFile(JSON.stringify(malformedCharacterBundle));

  assert.equal(parsedCharacter.ok, true);
  if (parsedCharacter.ok && parsedCharacter.kind === 'character') {
    assert.deepEqual(parsedCharacter.bundle.customWeapons[0].tags, ['kept']);
    assert.equal('tags' in parsedCharacter.bundle.customArmor[0], false);
  }

  for (const [equipmentType, item, expectedTags] of [
    ['weapon', { ...customWeapon, tags: ['kept', false] }, ['kept']],
    ['armor', { ...customArmor, tags: null }, undefined],
  ] as const) {
    const parsedEquipment = parseIndividualFile(JSON.stringify(
      createEquipmentBundle(equipmentType, item as unknown as Weapon | Armor),
    ));
    assert.equal(parsedEquipment.ok, true);
    if (parsedEquipment.ok && parsedEquipment.kind === 'equipment') {
      assert.deepEqual(parsedEquipment.bundle.item.tags, expectedTags);
    }
  }
});

test('malformed custom gear tag labels are removed without losing gear across import paths', () => {
  const taggedWeapon: Weapon = {
    ...customWeapon,
    damageBonus: 11,
    tags: ['selected-weapon-tag', 'unlabeled-weapon-tag'],
    tagLabels: {
      'selected-weapon-tag': 'Pulse Weapon',
      'invalid-label': 42,
      'blank-label': '  ',
    } as unknown as Record<string, string>,
  };
  const taggedArmor: Armor = {
    ...customArmor,
    dtNormal: 4,
    tags: ['selected-armor-tag'],
    tagLabels: 'not a label map' as unknown as Record<string, string>,
  };

  const campaign = parseCampaignFile(JSON.stringify(createCampaignBundle({
    ...state,
    customWeapons: [taggedWeapon],
    customArmor: [taggedArmor],
  }, [])));
  assert.equal(campaign.ok, true, 'malformed optional labels do not reject a campaign');
  if (campaign.ok && campaign.source === 'portable') {
    const [weapon] = campaign.bundle.state.customWeapons;
    const [armor] = campaign.bundle.state.customArmor;
    assert.deepEqual(weapon.tags, taggedWeapon.tags);
    assert.deepEqual(weapon.tagLabels, { 'selected-weapon-tag': 'Pulse Weapon' });
    assert.equal(weapon.damageBonus, 11);
    assert.deepEqual(armor.tags, taggedArmor.tags);
    assert.equal('tagLabels' in armor, false);
    assert.equal(armor.dtNormal, 4);
  }

  const characterTransfer = parseIndividualFile(JSON.stringify(
    createCharacterBundle(character, [taggedWeapon], [taggedArmor]),
  ));
  assert.equal(characterTransfer.ok, true, 'malformed optional labels do not reject a character import');
  if (characterTransfer.ok && characterTransfer.kind === 'character') {
    const [weapon] = characterTransfer.bundle.customWeapons;
    const [armor] = characterTransfer.bundle.customArmor;
    assert.deepEqual(weapon.tags, taggedWeapon.tags);
    assert.deepEqual(weapon.tagLabels, { 'selected-weapon-tag': 'Pulse Weapon' });
    assert.equal(weapon.damageBonus, 11);
    assert.deepEqual(armor.tags, taggedArmor.tags);
    assert.equal('tagLabels' in armor, false);
    assert.equal(armor.dtNormal, 4);
  }

  for (const [equipmentType, item] of [
    ['weapon', taggedWeapon],
    ['armor', taggedArmor],
  ] as const) {
    const equipment = parseIndividualFile(JSON.stringify(createEquipmentBundle(equipmentType, item)));
    assert.equal(equipment.ok, true, `malformed optional labels do not reject standalone ${equipmentType} imports`);
    if (equipment.ok && equipment.kind === 'equipment') {
      assert.deepEqual(equipment.bundle.item.tags, item.tags);
      assert.equal('tagLabels' in equipment.bundle.item, equipmentType === 'weapon');
      if (equipmentType === 'weapon') {
        const weapon = equipment.bundle.item as Weapon;
        assert.deepEqual(weapon.tagLabels, { 'selected-weapon-tag': 'Pulse Weapon' });
        assert.equal(weapon.damageBonus, 11);
      } else {
        assert.equal((equipment.bundle.item as Armor).dtNormal, 4);
      }
    }
  }
});

test('damaged individual character files are rejected before any portrait materialization', () => {
  const exported = createCharacterBundle(character, [customWeapon], [customArmor], null);
  const parsed = parseIndividualFile(JSON.stringify({
    ...exported,
    character: { id: character.id },
  }));
  assert.deepEqual(parsed, {
    ok: false,
    error: 'The character export is incomplete or damaged.',
  });
});

test('individual asset files are rejected by campaign import', () => {
  const parsed = parseCampaignFile(JSON.stringify(createEquipmentBundle('armor', customArmor)));
  assert.deepEqual(parsed, {
    ok: false,
    error: 'Choose a campaign export rather than an individual asset file.',
  });
});

test('portable campaign import ignores corrupt and duplicate portrait assets', () => {
  const asset = portraitAsset(character.id, 'image/jpeg', 'AQID');
  assert.ok(asset);
  const bundle = createCampaignBundle(state, [asset]);
  const parsed = parseCampaignFile(JSON.stringify({
    ...bundle,
    assets: [
      asset,
      asset,
      { ...asset, characterId: 'unknown-character' },
      { ...asset, characterId: 'character-2', base64: 'not-base64!' },
    ],
  }));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.source === 'portable') {
    assert.equal(parsed.bundle.assets.length, 1);
    assert.equal(parsed.ignoredAssets, 3);
  }
});

test('custom vehicle profiles and their portraits survive portable campaign round trips', async () => {
  const source: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'custom-highwayman',
    name: 'Custom Highwayman',
    isCustom: true,
    combatSoundProfileId: 'tank',
    portrait: 'file:///old-device/highwayman.png',
    systems: BUILT_IN_VEHICLES[0].systems.map(system => ({ ...system })),
  };
  const bundle = createCampaignBundle(
    { ...state, customVehicles: [source] },
    [vehiclePortraitAsset(source.id, 'image/png', 'AQID')!],
  );
  assert.equal(bundle.state.customVehicles?.[0].portrait, undefined);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') return;
  const restored = await restoreCampaignPortraits(
    parsed.bundle,
    async asset => `restored://${portraitOwnerId(asset)}`,
  );
  assert.equal(restored.restored, 1);
  assert.equal(restored.state.customVehicles?.[0].portrait, `restored://${source.id}`);
  assert.equal(restored.state.customVehicles?.[0].armorClass, 0);
  assert.equal(restored.state.customVehicles?.[0].combatSoundProfileId, 'tank');
});

test('damaged vehicle systems and repair results survive campaign JSON export and import', () => {
  const spawned = spawnVehicleCharacter(BUILT_IN_VEHICLES[0], 'vehicle-repair-roundtrip');
  const damaged = applyVehicleSystemDamage(spawned.vehicle!, 'engine', 20);
  const repair = resolveVehicleRepairAttempt(damaged, {
    id: 'repair-roundtrip',
    systemId: 'engine',
    mechanicCharacterId: character.id,
    mechanicName: character.name,
    repairSkill: 75,
    checkRoll: 42,
    repairDice: [4, 5, 6],
    createdAt: '2026-10-19T12:00:00.000Z',
  });
  assert.ok(repair);

  const bundle = createCampaignBundle({
    ...state,
    characters: [{ ...spawned, vehicle: repair.vehicle }],
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') return;

  const imported = parsed.bundle.state.characters.find(value => value.id === spawned.id)!;
  assert.equal(imported.vehicle?.systems.find(system => system.id === 'engine')?.currentHp, 45);
  assert.equal(imported.vehicle?.repairHistory?.length, 1);
  assert.deepEqual(imported.vehicle?.repairHistory?.[0], repair.record);
});

test('portable campaign validation preserves automatic repair-tool success records', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'humvee');
  assert.ok(base);
  const engine = base.systems.find(system => system.kind === 'engine');
  assert.ok(engine);
  const damaged = applyVehicleSystemDamage(base, engine.id, 8);
  const repair = resolveVehicleRepairAttempt(damaged, {
    id: 'automatic-repair-roundtrip',
    systemId: engine.id,
    mechanicCharacterId: character.id,
    mechanicName: character.name,
    repairSkill: 0,
    checkRoll: 0,
    automaticSuccess: true,
    automaticSuccessToolName: 'Repair Token',
    repairDice: [3, 4, 5],
    createdAt: '2026-10-22T12:00:00.000Z',
  });
  assert.ok(repair);

  const spawned = spawnVehicleCharacter(base, 'vehicle-auto-repair-roundtrip');
  const bundle = createCampaignBundle({
    ...state,
    characters: [{ ...spawned, vehicle: repair.vehicle }],
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') return;
  const imported = parsed.bundle.state.characters.find(value => value.id === spawned.id)!;
  assert.deepEqual(imported.vehicle?.repairHistory?.[0], repair.record);
});

test('portable campaigns preserve deployed vehicle mounts, duplicate quantities, and crew assignments', () => {
  const activePilot = { ...character, id: 'vehicle-pilot', name: 'Vehicle Pilot' };
  const storedGunner = { ...character, id: 'stored-gunner', name: 'Stored Gunner', inStorage: true };
  const mountedVehicle: VehicleProfile = {
    ...BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'm1a1_abrams')!,
    id: 'custom-abrams',
    name: 'Custom Abrams',
    isCustom: true,
    nitrousTanksAvailable: true,
    weaponSlots: [
      { id: 'main-gun', name: 'Rheinmetall 120mm Gun', weaponId: 'rheinmetall_120mm_gun', quantity: 1 },
      { id: 'coax', name: 'M2HB', weaponId: 'm2hb', quantity: 2 },
      { id: 'tow', name: 'TOW-II Missile Defense System', weaponId: 'tow_ii_missile_defense_system', quantity: 3 },
    ],
    mountedWeapons: ['Rheinmetall 120mm Gun', 'M2HB ×2', 'TOW-II Missile Defense System ×3'],
  };
  const deployedVehicle = {
    ...spawnVehicleCharacter(mountedVehicle, 'deployed-abrams'),
    vehicleCrew: { pilotCharacterId: activePilot.id, gunnerCharacterId: storedGunner.id },
  };
  const bundle = createCampaignBundle({
    ...state,
    characters: [activePilot, storedGunner, deployedVehicle],
    customVehicles: [mountedVehicle],
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));

  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') return;
  const importedVehicle = parsed.bundle.state.characters.find(candidate => candidate.id === deployedVehicle.id)!;
  assert.deepEqual(importedVehicle.vehicle?.weaponSlots, mountedVehicle.weaponSlots);
  assert.deepEqual(importedVehicle.vehicle?.mountedWeapons, mountedVehicle.mountedWeapons);
  assert.equal(importedVehicle.vehicle?.nitrousTanksAvailable, true);
  assert.deepEqual(importedVehicle.vehicleCrew, deployedVehicle.vehicleCrew);
  assert.deepEqual(parsed.bundle.state.customVehicles?.[0].weaponSlots, mountedVehicle.weaponSlots);
  assert.deepEqual(parsed.bundle.state.customVehicles?.[0].mountedWeapons, mountedVehicle.mountedWeapons);
  assert.equal(parsed.bundle.state.customVehicles?.[0].nitrousTanksAvailable, true);
  const resolvedCrew = resolveVehicleCrewAssignments(importedVehicle, parsed.bundle.state.characters);
  assert.equal(resolvedCrew.pilot?.id, activePilot.id);
  assert.equal(resolvedCrew.gunner, null, 'stored gunner reference remains harmless after import');
});

test('portable campaign imports show saved and legacy NOz tank status in vehicle details', () => {
  const base = BUILT_IN_VEHICLES.find(vehicle => vehicle.id === 'corvega_highwayman');
  assert.ok(base);

  for (const [enhancements, tanksAvailable, expectedStatus] of [
    [['NOz Booster'], true, 'Available'],
    [['NOz Booster'], false, 'Unavailable'],
    [['NOz Booster'], undefined, 'Unavailable'],
    [[], undefined, null],
  ] as const) {
    const source: VehicleProfile = {
      ...base,
      id: `imported-noz-${expectedStatus ?? 'without-booster'}`,
      name: 'Imported NOz Test Vehicle',
      isCustom: true,
      enhancements: [...enhancements],
      ...(tanksAvailable === undefined ? {} : { nitrousTanksAvailable: tanksAvailable }),
    };
    const parsed = parseCampaignFile(JSON.stringify(createCampaignBundle({
      ...state,
      customVehicles: [source],
    }, [])));

    assert.equal(parsed.ok, true, `status: ${expectedStatus ?? 'no booster'}`);
    if (!parsed.ok || parsed.source !== 'portable') continue;
    const imported = parsed.bundle.state.customVehicles?.find(vehicle => vehicle.id === source.id);
    assert.ok(imported, 'imported vehicle remains in the campaign catalog');
    assert.equal(imported.nitrousTanksAvailable, tanksAvailable);
    assert.equal(vehicleNozTankStatus(imported), expectedStatus);
  }

  const details = sourceBetween(
    equipmentScreen,
    'function VehicleDetailsModal(',
    '// ─── Equipment Screen',
  );
  assert.match(details, /const nozTankStatus = vehicleNozTankStatus\(vehicle\);/);
  assert.match(details, /nozTankStatus !== null/);
  assert.match(details, />Nitrous tanks</);
  assert.match(details, /testID="vehicle-nitrous-tanks-status"/);
  assert.match(details, /\{nozTankStatus\}/);
});

test('campaign imports reject duplicate mount IDs before replacing campaign state', async () => {
  const vehicle: VehicleProfile = {
    ...BUILT_IN_VEHICLES.find(candidate => candidate.id === 'm1a1_abrams')!,
    id: 'duplicate-mount-test-vehicle',
    name: 'Duplicate Mount Test Vehicle',
    isCustom: true,
    weaponSlots: [
      { id: 'shared-mount', name: 'Main gun', weaponId: 'rheinmetall_120mm_gun', quantity: 1 },
      { id: 'coax-mount', name: 'Coax', weaponId: 'm2hb', quantity: 2 },
    ],
    mountedWeapons: ['Main gun', 'Coax ×2'],
  };
  const deployed = spawnVehicleCharacter(vehicle, 'duplicate-mount-test-deployed');
  const validBundle = createCampaignBundle({
    ...state,
    characters: [deployed],
    customVehicles: [vehicle],
  }, []);
  assert.equal(parseCampaignFile(JSON.stringify(validBundle)).ok, true,
    'campaigns with uniquely identified mounts remain importable');

  const duplicateSlots = [
    ...vehicle.weaponSlots!.map(slot => ({ ...slot })),
    { id: 'shared-mount', name: 'Duplicate mount', weaponId: 'm2hb', quantity: 1 },
  ];
  const malformedCampaigns = [
    {
      label: 'custom vehicle catalog',
      bundle: {
        ...validBundle,
        state: {
          ...validBundle.state,
          customVehicles: [{ ...vehicle, weaponSlots: duplicateSlots }],
        },
      },
    },
    {
      label: 'deployed vehicle',
      bundle: {
        ...validBundle,
        state: {
          ...validBundle.state,
          characters: [{
            ...deployed,
            vehicle: { ...vehicle, weaponSlots: duplicateSlots },
          }],
        },
      },
    },
  ];

  for (const { label, bundle } of malformedCampaigns) {
    let commitCalled = false;
    const result = await withParsedCampaignFile(JSON.stringify(bundle), () => {
      commitCalled = true;
    });

    assert.equal(result.ok, false, `${label} with duplicate mount IDs is rejected`);
    assert.equal(commitCalled, false, `${label} is rejected before campaign state replacement`);
  }
});

test('campaign imports reject deployed vehicle crew links to missing mounts before replacement', async () => {
  const vehicle: VehicleProfile = {
    ...BUILT_IN_VEHICLES.find(candidate => candidate.id === 'm1a1_abrams')!,
    id: 'crew-mount-validation-vehicle',
    name: 'Crew Mount Validation Vehicle',
    isCustom: true,
    weaponSlots: [
      { id: 'main-gun', name: 'Main gun', weaponId: 'rheinmetall_120mm_gun', quantity: 1 },
      { id: 'coax-mount', name: 'Coax', weaponId: 'm2hb', quantity: 2 },
    ],
    mountedWeapons: ['Main gun', 'Coax ×2'],
  };
  const deployed = {
    ...spawnVehicleCharacter(vehicle, 'crew-mount-validation-deployed'),
    vehicleCrew: {
      gunnerCharacterId: 'crew-mount-validation-gunner',
      gunnerWeaponSlotIds: ['main-gun'],
    },
  };
  const portable = createCampaignBundle({
    ...state,
    characters: [deployed],
    customVehicles: [vehicle],
  }, []);
  const legacy = {
    ...state,
    characters: [deployed],
    customVehicles: [vehicle],
  };
  const cases = [
    {
      label: 'portable',
      validJson: JSON.stringify(portable),
      invalidJson: JSON.stringify({
        ...portable,
        state: {
          ...portable.state,
          characters: [{
            ...deployed,
            vehicleCrew: { ...deployed.vehicleCrew, gunnerWeaponSlotIds: ['removed-mount'] },
          }],
        },
      }),
    },
    {
      label: 'legacy',
      validJson: JSON.stringify(legacy),
      invalidJson: JSON.stringify({
        ...legacy,
        characters: [{
          ...deployed,
          vehicleCrew: { ...deployed.vehicleCrew, gunnerWeaponSlotIds: ['removed-mount'] },
        }],
      }),
    },
  ];

  for (const { label, validJson, invalidJson } of cases) {
    let validCommitCalled = false;
    const validResult = await withParsedCampaignFile(validJson, () => {
      validCommitCalled = true;
    });
    assert.equal(validResult.ok, true, `${label} campaigns with existing mount assignments remain importable`);
    assert.equal(validCommitCalled, true, `${label} valid campaign reaches state replacement`);

    const activeState = { campaignName: 'Current campaign' };
    const unchangedState = { ...activeState };
    let invalidCommitCalled = false;
    const invalidResult = await withParsedCampaignFile(invalidJson, () => {
      invalidCommitCalled = true;
      activeState.campaignName = 'Imported campaign';
    });
    assert.equal(invalidResult.ok, false, `${label} campaign with a missing mount assignment is rejected`);
    assert.equal(invalidCommitCalled, false, `${label} invalid campaign is rejected before state replacement`);
    assert.deepEqual(activeState, unchangedState, `${label} active campaign remains unchanged`);
  }
});

test('custom vehicle profiles export as importable individual files with portraits', async () => {
  const source: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'custom-vehicle-file',
    name: 'Custom Vehicle File',
    isCustom: true,
    boardHexWidth: 7,
    boardHexLength: 9,
    portrait: 'file:///old-device/custom-vehicle.png',
    systems: BUILT_IN_VEHICLES[0].systems.map(system => ({ ...system })),
    weaponSlots: [
      { id: 'front-cannon', name: 'Front Cannon', weaponId: 'custom-rifle', quantity: 1 },
      { id: 'left-turret', name: 'Left Turret', weaponId: 'custom-turret', quantity: 2 },
      { id: 'right-turret', name: 'Right Turret', weaponId: 'custom-turret', quantity: 1 },
      { id: 'built-in-mount', name: 'Built-in Mount', weaponId: 'built-in-mounted', quantity: 1 },
    ],
  };
  const customTurret = { ...customWeapon, id: 'custom-turret', name: 'Custom Turret' };
  const builtInMountedWeapon = { ...customWeapon, id: 'built-in-mounted', isCustom: false };
  const bundle = createVehicleBundle(source, [
    customWeapon,
    customTurret,
    unrelatedWeapon,
    builtInMountedWeapon,
  ], vehiclePortraitAsset(source.id, 'image/png', 'AQID'));
  assert.equal(bundle.vehicle.portrait, undefined);
  assert.deepEqual(bundle.customWeapons.map(weapon => weapon.id), ['custom-rifle', 'custom-turret']);

  const parsed = parseIndividualFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.kind !== 'vehicle') return;
  assert.deepEqual(parsed.bundle.customWeapons.map(weapon => weapon.id), ['custom-rifle', 'custom-turret']);
  assert.deepEqual(vehicleBoardFootprint(parsed.bundle.vehicle), { width: 7, length: 9 });
  const restored = await restoreVehiclePortrait(
    parsed.bundle,
    async asset => `restored://${portraitOwnerId(asset)}`,
  );
  assert.equal(restored.restored, 1);
  assert.equal(restored.vehicle.portrait, `restored://${source.id}`);
  assert.equal(restored.vehicle.armorClass, 0);
  assert.deepEqual(restored.vehicle.weaponSlots, source.weaponSlots);
  assert.deepEqual(vehicleBoardFootprint(restored.vehicle), { width: 7, length: 9 });

  assert.equal(parseIndividualFile(JSON.stringify({
    ...bundle,
    vehicle: { ...bundle.vehicle, isCustom: false },
  })).ok, false);

  const duplicateMountIds = {
    ...bundle,
    vehicle: {
      ...bundle.vehicle,
      weaponSlots: [
        { id: 'duplicate-slot', name: 'Front Cannon', weaponId: 'custom-cannon', quantity: 1 },
        { id: 'duplicate-slot', name: 'Left Turret', weaponId: 'custom-turret', quantity: 2 },
      ],
    },
  };
  assert.equal(parseIndividualFile(JSON.stringify(duplicateMountIds)).ok, false);

  for (const quantity of [0, 1.5, 100, '2', null]) {
    const malformedQuantity = {
      ...bundle,
      vehicle: {
        ...bundle.vehicle,
        weaponSlots: [{ id: 'front-cannon', name: 'Front Cannon', quantity }],
      },
    };
    assert.equal(parseIndividualFile(JSON.stringify(malformedQuantity)).ok, false, `quantity ${quantity}`);
  }

  const { weaponSlots: _weaponSlots, ...olderVehicle } = bundle.vehicle;
  const { customWeapons: _customWeapons, ...olderBundle } = bundle;
  const olderFile = parseIndividualFile(JSON.stringify({
    ...olderBundle,
    vehicle: olderVehicle,
  }));
  assert.equal(olderFile.ok, true);
  if (olderFile.ok && olderFile.kind === 'vehicle') {
    assert.equal(olderFile.bundle.vehicle.weaponSlots, undefined);
    assert.deepEqual(olderFile.bundle.customWeapons, []);
  }
});

test('standalone vehicle files reject malformed custom board footprints', () => {
  const source: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'invalid-footprint-vehicle-file',
    name: 'Invalid Footprint Vehicle File',
    isCustom: true,
    boardHexWidth: 2,
    boardHexLength: 3,
  };
  const bundle = createVehicleBundle(source);

  for (const dimension of ['boardHexWidth', 'boardHexLength'] as const) {
    for (const invalidValue of ['wide', 1.5, 0, 13]) {
      const malformedBundle = {
        ...bundle,
        vehicle: { ...bundle.vehicle, [dimension]: invalidValue },
      };
      assert.equal(
        parseIndividualFile(JSON.stringify(malformedBundle)).ok,
        false,
        `${dimension} value ${invalidValue} is rejected`,
      );
    }
  }

  const boundaryBundle = {
    ...bundle,
    vehicle: { ...bundle.vehicle, boardHexWidth: 1, boardHexLength: 12 },
  };
  const parsedBoundaries = parseIndividualFile(JSON.stringify(boundaryBundle));
  assert.equal(parsedBoundaries.ok, true, 'the supported minimum and maximum dimensions remain valid');
});

test('vehicle import conflict choices preserve linked weapons and mount IDs', () => {
  const existingVehicle: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'vehicle-import-choice-test',
    name: 'Existing Vehicle',
    isCustom: true,
    portrait: 'file:///existing-vehicle-portrait.png',
    weaponSlots: [
      { id: 'mount-main', name: 'Main mount', weaponId: 'custom-rifle', quantity: 1 },
    ],
  };
  const importedVehicle: VehicleProfile = {
    ...existingVehicle,
    name: 'Imported Vehicle',
    boardHexWidth: 7,
    boardHexLength: 9,
    portrait: 'file:///incoming-vehicle-portrait.png',
    weaponSlots: [
      { id: 'mount-main', name: 'Main mount', weaponId: 'custom-rifle', quantity: 2 },
      { id: 'mount-side', name: 'Side mount', weaponId: 'custom-turret', quantity: 1 },
    ],
  };
  const importedRifle = { ...customWeapon, name: 'Imported Rifle', damageDie: 10 };
  const importedTurret = { ...customWeapon, id: 'custom-turret', name: 'Imported Turret' };
  const existingRifle = { ...customWeapon, name: 'Campaign Rifle', damageDie: 4 };
  const existingWeapons = [existingRifle];
  const incoming = [importedRifle, importedTurret];
  const parsedVehicle = parseIndividualFile(JSON.stringify(createVehicleBundle(importedVehicle, incoming)));
  assert.ok(parsedVehicle.ok && parsedVehicle.kind === 'vehicle',
    'the replacement scenario starts with a parsed standalone vehicle file');
  if (!parsedVehicle.ok || parsedVehicle.kind !== 'vehicle') return;
  const vehicleToImport = parsedVehicle.bundle.vehicle;

  const cancelledVehicle = resolveVehicleImportChoices({
    vehicle: vehicleToImport,
    customWeapons: incoming,
    existingVehicle,
    existingWeapons,
    vehicleChoice: 'cancel',
    weaponChoice: 'replace',
  });
  assert.deepEqual(cancelledVehicle, { kind: 'cancel' }, 'canceling the vehicle prompt performs no import');

  const keptVehicle = resolveVehicleImportChoices({
    vehicle: vehicleToImport,
    customWeapons: incoming,
    existingVehicle,
    existingWeapons,
    vehicleChoice: 'keep',
    weaponChoice: 'replace',
  });
  assert.deepEqual(keptVehicle, { kind: 'keep' }, 'keeping the vehicle skips linked weapon changes too');
  assert.equal(existingVehicle.name, 'Existing Vehicle');
  assert.equal(existingVehicle.portrait, 'file:///existing-vehicle-portrait.png',
    'keeping the existing vehicle leaves its portrait URI unchanged');

  const cancelledWeapon = resolveVehicleImportChoices({
    vehicle: vehicleToImport,
    customWeapons: incoming,
    existingVehicle,
    existingWeapons,
    vehicleChoice: 'replace',
    weaponChoice: 'cancel',
  });
  assert.deepEqual(cancelledWeapon, { kind: 'cancel' }, 'canceling the weapon prompt prevents all import changes');

  const keptWeaponResolution = resolveVehicleImportChoices({
    vehicle: vehicleToImport,
    customWeapons: incoming,
    existingVehicle,
    existingWeapons,
    vehicleChoice: 'replace',
    weaponChoice: 'keep',
  });
  assert.equal(keptWeaponResolution.kind, 'import');
  if (keptWeaponResolution.kind !== 'import') return;
  assert.notEqual(keptWeaponResolution.vehicle, vehicleToImport,
    'the resolver returns a profile snapshot for the import');
  assert.deepEqual(
    vehicleBoardFootprint(keptWeaponResolution.vehicle),
    { width: 7, length: 9 },
    'the imported footprint remains intact when linked weapons are kept',
  );
  assert.deepEqual(keptWeaponResolution.weaponsToReplace, []);
  assert.deepEqual(keptWeaponResolution.weaponsToAdd, [importedTurret]);
  const keptWeaponState = [...existingWeapons, ...keptWeaponResolution.weaponsToAdd];
  for (const slot of keptWeaponResolution.vehicle.weaponSlots ?? []) {
    assert.ok(keptWeaponState.some(weapon => weapon.id === slot.weaponId),
      `${slot.name} still resolves to an available weapon`);
  }
  assert.equal(keptWeaponState.find(weapon => weapon.id === 'custom-rifle')?.name, 'Campaign Rifle',
    'the imported vehicle can still use the kept campaign weapon definition');

  const replacedWeaponResolution = resolveVehicleImportChoices({
    vehicle: vehicleToImport,
    customWeapons: incoming,
    existingVehicle,
    existingWeapons,
    vehicleChoice: 'replace',
    weaponChoice: 'replace',
  });
  assert.equal(replacedWeaponResolution.kind, 'import');
  if (replacedWeaponResolution.kind !== 'import') return;
  assert.deepEqual(
    vehicleBoardFootprint(replacedWeaponResolution.vehicle),
    { width: 7, length: 9 },
    'replacing a vehicle keeps both custom dimensions from the imported profile',
  );
  assert.deepEqual(replacedWeaponResolution.weaponsToReplace, [importedRifle]);
  assert.deepEqual(replacedWeaponResolution.weaponsToAdd, [importedTurret]);
  const replacedWeaponState = [
    ...existingWeapons.map(existing =>
      replacedWeaponResolution.weaponsToReplace.find(weapon => weapon.id === existing.id) ?? existing),
    ...replacedWeaponResolution.weaponsToAdd,
  ];
  assert.equal(replacedWeaponState.find(weapon => weapon.id === 'custom-rifle')?.name, 'Imported Rifle');
  assert.deepEqual(
    (replacedWeaponResolution.vehicle.weaponSlots ?? []).map(slot => slot.weaponId),
    ['custom-rifle', 'custom-turret'],
  );
  for (const slot of replacedWeaponResolution.vehicle.weaponSlots ?? []) {
    assert.ok(replacedWeaponState.some(weapon => weapon.id === slot.weaponId),
      `${slot.name} remains aligned with its resolved weapon ID`);
  }
});

test('shared linked weapon references identify other campaign vehicles', () => {
  const importedWeapon = { ...customWeapon, id: 'shared-import-weapon', name: 'Imported Cannon' };
  const importedVehicleId = 'vehicle-being-imported';
  const campaignVehicle: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'campaign-truck',
    name: 'Campaign Truck',
    weaponSlots: [{ id: 'truck-cannon', name: 'Cannon', weaponId: importedWeapon.id, quantity: 1 }],
  };
  const characterVehicle: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'character-tank',
    name: 'Character Tank',
    weaponSlots: [{ id: 'tank-cannon', name: 'Cannon', weaponId: importedWeapon.id, quantity: 1 }],
  };
  const importedVehicle: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: importedVehicleId,
    name: 'Imported Vehicle',
    weaponSlots: [{ id: 'imported-cannon', name: 'Cannon', weaponId: importedWeapon.id, quantity: 1 }],
  };

  assert.deepEqual(findOtherVehicleWeaponReferences({
    importedVehicleId,
    importedWeapons: [importedWeapon],
    characters: [{ ...DEFAULT_SKILLS, id: 'driver', name: 'Rae', type: 'pc', vehicle: characterVehicle } as unknown as Character],
    customVehicles: [campaignVehicle, importedVehicle],
  }), [{
    weaponId: importedWeapon.id,
    weaponName: importedWeapon.name,
    vehicleLabels: ['Campaign Truck', 'Rae — Character Tank'],
  }]);
  assert.deepEqual(findOtherVehicleWeaponReferences({
    importedVehicleId,
    importedWeapons: [importedWeapon],
    characters: [],
    customVehicles: [importedVehicle],
  }), [], 'the vehicle being imported is not reported as another vehicle');
});

test('standalone vehicle files preserve Nitrous availability and accept legacy files', () => {
  const source: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'nitrous-vehicle-file',
    name: 'Nitrous Vehicle File',
    isCustom: true,
    systems: BUILT_IN_VEHICLES[0].systems.map(system => ({ ...system })),
  };

  for (const [enhancements, tanksAvailable, expectedStatus] of [
    [['NOz Booster'], true, 'Available'],
    [['NOz Booster'], false, 'Unavailable'],
    [[], true, null],
  ] as const) {
    const vehicle = {
      ...source,
      id: `nitrous-vehicle-file-${expectedStatus ?? 'without-noz'}`,
      enhancements: [...enhancements],
      nitrousTanksAvailable: tanksAvailable,
    };
    const bundle = createVehicleBundle(vehicle);
    const parsed = parseIndividualFile(JSON.stringify(bundle));

    assert.equal(parsed.ok, true, `status: ${expectedStatus ?? 'no NOz'}`);
    if (parsed.ok && parsed.kind === 'vehicle') {
      assert.equal(parsed.bundle.vehicle.nitrousTanksAvailable, tanksAvailable);
      assert.equal(vehicleNozTankStatus(parsed.bundle.vehicle), expectedStatus);
    }
  }

  const bundle = createVehicleBundle(source);
  const { nitrousTanksAvailable: _nitrousTanksAvailable, ...legacyVehicle } = bundle.vehicle;
  const legacyFile = parseIndividualFile(JSON.stringify({ ...bundle, vehicle: legacyVehicle }));

  assert.equal(legacyFile.ok, true, 'legacy files without a tank setting remain importable');
  if (legacyFile.ok && legacyFile.kind === 'vehicle') {
    assert.equal(legacyFile.bundle.vehicle.nitrousTanksAvailable, undefined);
    assert.equal(vehicleNozTankStatus(legacyFile.bundle.vehicle), null);
  }

  const legacyNozBundle = createVehicleBundle({
    ...source,
    enhancements: ['NOz Booster'],
  });
  const { nitrousTanksAvailable: _legacyNozTankSetting, ...legacyNozVehicle } = legacyNozBundle.vehicle;
  const legacyNozFile = parseIndividualFile(JSON.stringify({
    ...legacyNozBundle,
    vehicle: legacyNozVehicle,
  }));

  assert.equal(legacyNozFile.ok, true, 'legacy NOz vehicles without a tank setting remain importable');
  if (legacyNozFile.ok && legacyNozFile.kind === 'vehicle') {
    assert.equal(legacyNozFile.bundle.vehicle.nitrousTanksAvailable, undefined);
    assert.equal(vehicleNozTankStatus(legacyNozFile.bundle.vehicle), 'Unavailable');
  }
});

test('vehicle export reports unresolved custom mounts but not built-in weapons', () => {
  const source: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'custom-vehicle-unresolved-mounts',
    name: 'Custom Vehicle With Unresolved Mounts',
    isCustom: true,
    weaponSlots: [
      { id: 'built-in-slot', name: 'Built-in', weaponId: BUILT_IN_WEAPONS[0].id, quantity: 1 },
      { id: 'built-in-vehicle-slot', name: 'Built-in Vehicle Mount', weaponId: BUILT_IN_VEHICLE_WEAPONS[0].id, quantity: 1 },
      { id: 'custom-slot', name: 'Available Custom', weaponId: customWeapon.id, quantity: 1 },
      { id: 'unresolved-slot', name: 'Unresolved', weaponId: 'missing-custom-weapon', quantity: 2 },
    ],
  };
  const bundle = createVehicleBundle(source, [customWeapon, unrelatedWeapon]);

  assert.deepEqual(bundle.customWeapons.map(weapon => weapon.id), [customWeapon.id]);
  assert.deepEqual(
    missingCustomWeaponMountsForVehicleExport(source, [customWeapon, unrelatedWeapon])
      .map(slot => slot.id),
    ['unresolved-slot'],
  );
  const parsed = parseIndividualFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.kind === 'vehicle') {
    assert.deepEqual(parsed.bundle.customWeapons.map(weapon => weapon.id), [customWeapon.id]);
    assert.deepEqual(parsed.bundle.vehicle.weaponSlots, source.weaponSlots);
  }
});

test('campaign export reports each unresolved custom vehicle mount and remains exportable', () => {
  const catalogVehicle: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'campaign-export-catalog-vehicle',
    name: 'Catalog Truck',
    isCustom: true,
    weaponSlots: [
      { id: 'built-in-mount', name: 'Built-in Mount', weaponId: BUILT_IN_WEAPONS[0].id, quantity: 1 },
      { id: 'available-custom-mount', name: 'Available Custom', weaponId: customWeapon.id, quantity: 1 },
      { id: 'missing-roof-mount', name: 'Roof Mount', weaponId: 'missing-roof-gun', quantity: 2 },
      { id: 'missing-side-mount', name: 'Side Mount', weaponId: 'missing-side-gun', quantity: 1 },
    ],
  };
  const deployedVehicle: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'campaign-export-deployed-vehicle',
    name: 'Patrol Car',
    weaponSlots: [
      { id: 'missing-turret-mount', name: 'Turret', weaponId: 'missing-turret-gun', quantity: 1 },
    ],
  };
  const deployedCharacter = {
    ...spawnVehicleCharacter(deployedVehicle, 'campaign-export-patrol'),
    name: 'Patrol One',
  };
  const campaignState: CampaignStateSnapshot = {
    ...state,
    customWeapons: [customWeapon],
    customVehicles: [catalogVehicle],
    characters: [deployedCharacter],
  };

  const missingMounts = missingCustomWeaponMountsForCampaignExport(campaignState);
  assert.deepEqual(
    missingMounts.map(({ vehicleName, characterName, mounts }) => ({
      vehicleName,
      characterName,
      mounts: mounts.map(({ id, weaponId }) => [id, weaponId]),
    })),
    [
      {
        vehicleName: 'Catalog Truck',
        characterName: undefined,
        mounts: [
          ['missing-roof-mount', 'missing-roof-gun'],
          ['missing-side-mount', 'missing-side-gun'],
        ],
      },
      {
        vehicleName: 'Patrol Car',
        characterName: 'Patrol One',
        mounts: [['missing-turret-mount', 'missing-turret-gun']],
      },
    ],
  );

  const bundle = createCampaignBundle(campaignState, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true, 'unresolved mounts do not prevent campaign export or import');
  if (parsed.ok && parsed.source === 'portable') {
    assert.deepEqual(
      parsed.bundle.state.customVehicles?.[0].weaponSlots?.map(mount => mount.weaponId),
      catalogVehicle.weaponSlots?.map(mount => mount.weaponId),
      'the export retains unresolved mount references for review or repair',
    );
  }

  const exportHandler = sourceBetween(campaignScreen, 'const handleExport = async () => {', 'const exportCharacter = async');
  assert.match(exportHandler, /missingCustomWeaponMountsForCampaignExport\(state\)/);
  assert.match(exportHandler, /missingMountNote/);
  assert.match(exportHandler, /showStatus\(\s*missingWeaponMounts\.length > 0 \? 'warning' : 'success'/);
  assert.match(exportHandler, /The campaign file was still exported\./);
});

test('legacy vehicle files without custom weapon definitions remain importable', () => {
  const source: VehicleProfile = {
    ...BUILT_IN_VEHICLES[0],
    id: 'legacy-custom-vehicle-file',
    name: 'Legacy Custom Vehicle',
    isCustom: true,
  };
  const { customWeapons: _customWeapons, ...legacyBundle } = createVehicleBundle(source);

  const parsed = parseIndividualFile(JSON.stringify(legacyBundle));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.kind === 'vehicle') {
    assert.deepEqual(parsed.bundle.customWeapons, []);
  }
});

test('portable campaign import rejects duplicate character ids before restoring files', () => {
  const bundle = createCampaignBundle({
    ...state,
    characters: [character, { ...character }],
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.deepEqual(parsed, {
    ok: false,
    error: 'The campaign export is incomplete or damaged.',
  });
});

test('portable imports strip injected portrait URIs unless a validated asset restores them', async () => {
  const bundle = createCampaignBundle(state, []);
  const parsed = parseCampaignFile(JSON.stringify({
    ...bundle,
    state: {
      ...bundle.state,
      characters: bundle.state.characters.map((item, index) => index === 0
        ? { ...item, portrait: 'https://tracking.invalid/portrait.jpg' }
        : item),
    },
  }));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.source === 'portable') {
    assert.equal(parsed.bundle.state.characters[0].portrait, undefined);
    const restored = await restoreCampaignPortraits(parsed.bundle, async () => 'unused');
    assert.equal(restored.state.characters[0].portrait, undefined);
  }
});

test('portable imports reject structurally incomplete character data before state replacement', () => {
  const bundle = createCampaignBundle(state, []);
  const parsed = parseCampaignFile(JSON.stringify({
    ...bundle,
    state: {
      ...bundle.state,
      characters: [{ id: 'incomplete-character' }],
    },
  }));
  assert.deepEqual(parsed, {
    ok: false,
    error: 'The campaign export is incomplete or damaged.',
  });
});

test('portrait restoration runs sequentially to bound memory and filesystem pressure', async () => {
  const first = portraitAsset('character-1', 'image/jpeg', 'AQID');
  const second = portraitAsset('character-2', 'image/jpeg', 'BAUG');
  assert.ok(first);
  assert.ok(second);
  const bundle = createCampaignBundle(state, [first, second]);
  let active = 0;
  let maxActive = 0;
  const restored = await restoreCampaignPortraits(bundle, async asset => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await Promise.resolve();
    active -= 1;
    return `restored://${portraitOwnerId(asset)}`;
  });
  assert.equal(restored.restored, 2);
  assert.equal(maxActive, 1);
});

test('catalog photos stay embedded in portable campaigns and reject external image URLs', () => {
  const portrait = 'data:image/png;base64,AQID';
  const portraitSettings = { portraitFit: 'contain' as const, portraitOffset: { x: 0.2, y: 0.8 } };
  const bundle = createCampaignBundle({
    ...state,
    bestiaryPortraits: { giant_rat: portrait },
    bestiaryPortraitSettings: { giant_rat: portraitSettings },
    vehicleCatalogPortraits: { humvee: portrait },
  }, []);
  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (parsed.ok && parsed.source === 'portable') {
    assert.deepEqual(parsed.bundle.state.bestiaryPortraits, { giant_rat: portrait });
    assert.deepEqual(parsed.bundle.state.bestiaryPortraitSettings, { giant_rat: portraitSettings });
    assert.deepEqual(parsed.bundle.state.vehicleCatalogPortraits, { humvee: portrait });
    const importedTemplate = applyBestiaryCatalogPortraits(
      BUILT_IN_BESTIARY,
      parsed.bundle.state.bestiaryPortraits ?? {},
      parsed.bundle.state.bestiaryPortraitSettings ?? {},
    ).find(template => template.id === 'giant_rat')!;
    const spawned = spawnBestiaryTemplate(importedTemplate, BUILT_IN_WEAPONS, 'Imported Giant Rat', 'imported-giant-rat');
    assert.equal(spawned.portrait, portrait, 'newly spawned NPC uses the imported catalog portrait');
    assert.equal(spawned.portraitFit, 'contain');
    assert.deepEqual(spawned.portraitOffset, portraitSettings.portraitOffset);
  } else {
    assert.fail('Expected the exported campaign to be recognized as a portable bundle.');
  }

  const invalid = parseCampaignFile(JSON.stringify({
    ...bundle,
    state: { ...bundle.state, bestiaryPortraits: { giant_rat: 'https://example.com/image.png' } },
  }));
  assert.equal(invalid.ok, false);
});

test('portable campaigns preserve spawned NPC snapshots alongside edited and removed Bestiary entries', async () => {
  const editedSource = BUILT_IN_BESTIARY.find(template => template.id === 'deathclaw')!;
  const removedSource = BUILT_IN_BESTIARY.find(template => template.id === 'giant_rat')!;
  const edited = {
    ...editedSource,
    name: 'Edited premade NPC',
    race: 'robot' as const,
    maxHp: editedSource.maxHp + 100,
    portrait: 'data:image/png;base64,BAUG',
  };
  const spawned = {
    ...spawnBestiaryTemplate(editedSource, BUILT_IN_WEAPONS, 'Existing NPC', 'existing-bestiary-npc'),
    race: 'human' as const,
    portrait: 'data:image/jpeg;base64,AQID',
    maxHp: 47,
    currentHp: 13,
    currentAP: 2,
    tempAC: 6,
    position: 'prone' as const,
    conditions: ['poisoned'],
  };
  const removedSpawn = {
    ...spawnBestiaryTemplate(removedSource, BUILT_IN_WEAPONS, 'Surviving NPC', 'removed-bestiary-npc'),
    currentHp: 4,
    currentAP: 1,
  };
  const asset = portraitAsset(spawned.id, 'image/jpeg', 'AQID');
  assert.ok(asset);
  const bundle = createCampaignBundle({
    ...state,
    characters: [spawned, removedSpawn],
    builtInBestiaryOverrides: [edited],
    removedBuiltInBestiaryTemplateIds: [removedSource.id],
  }, [asset]);

  const parsed = parseCampaignFile(JSON.stringify(bundle));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.source !== 'portable') {
    assert.fail('Expected the exported campaign to be recognized as a portable bundle.');
  }
  assert.equal(parsed.bundle.state.builtInBestiaryOverrides?.[0]?.name, 'Edited premade NPC');
  assert.deepEqual(parsed.bundle.state.removedBuiltInBestiaryTemplateIds, [removedSource.id]);
  const [importedEdited, importedRemoved] = parsed.bundle.state.characters;
  assert.equal(importedEdited.race, spawned.race);
  assert.equal(importedEdited.maxHp, spawned.maxHp);
  assert.equal(importedEdited.currentHp, spawned.currentHp);
  assert.equal(importedEdited.currentAP, spawned.currentAP);
  assert.equal(importedEdited.tempAC, spawned.tempAC);
  assert.equal(importedEdited.position, spawned.position);
  assert.deepEqual(importedEdited.conditions, spawned.conditions);
  assert.equal(importedRemoved.id, removedSpawn.id, 'NPC remains after its Bestiary source is removed');
  assert.equal(importedRemoved.currentHp, removedSpawn.currentHp);
  assert.equal(importedRemoved.currentAP, removedSpawn.currentAP);

  const restored = await restoreCampaignPortraits(parsed.bundle, async image =>
    `restored://${portraitOwnerId(image)}/${image.mimeType}`);
  assert.equal(restored.state.characters[0].portrait, 'restored://existing-bestiary-npc/image/jpeg');
});

test('portable character imports accept groin injuries and reject unknown injury fields', () => {
  const injuryCharacter: Character = {
    ...character,
    equippedWeaponId: undefined,
    inventoryWeaponIds: [],
    equippedBodyArmorId: undefined,
    injuries: [{
      id: 'groin-injury',
      location: 'groin',
      severity: 'crippled',
      description: 'Targeted groin injury',
      toHitPenalty: 0,
      skillPenalty: {},
      movementPenalty: 0,
      isActive: true,
    }],
  };
  const bundle = createCharacterBundle(injuryCharacter, [], []);
  assert.equal(parseIndividualFile(JSON.stringify(bundle)).ok, true);

  const invalidLocation = JSON.parse(JSON.stringify(bundle)) as {
    character: { injuries: Array<Record<string, unknown>> };
  };
  invalidLocation.character.injuries[0].location = 'tail';
  assert.equal(parseIndividualFile(JSON.stringify(invalidLocation)).ok, false);

  const invalidSeverity = JSON.parse(JSON.stringify(bundle)) as {
    character: { injuries: Array<Record<string, unknown>> };
  };
  invalidSeverity.character.injuries[0].severity = 'unconscious';
  assert.equal(parseIndividualFile(JSON.stringify(invalidSeverity)).ok, false);
});
