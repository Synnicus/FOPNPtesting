import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';
import {
  createCharacterBundle,
  campaignImportReviewMessage,
  parseIndividualFile,
  withParsedIndividualFile,
  type CampaignStateSnapshot,
} from './portableExports.ts';
import {
  applyPortableCharacterBundle,
  type CharacterImportSnapshot,
} from './characterImportTransaction.ts';
import { DEFAULT_SKILLS, type Armor, type Character } from '../context/types.ts';

const campaignTabSource = readFileSync(new URL('../app/(tabs)/campaign.tsx', import.meta.url), 'utf8');
const campaignLibrarySource = readFileSync(new URL('../components/CampaignLibraryModal.tsx', import.meta.url), 'utf8');
const localizedTextSource = readFileSync(new URL('../components/LocalizedText.tsx', import.meta.url), 'utf8');
const appContextSource = readFileSync(new URL('../context/AppContext.tsx', import.meta.url), 'utf8');
const characterImportTransactionSource = readFileSync(
  new URL('./characterImportTransaction.ts', import.meta.url),
  'utf8',
);

function sourceBetween(source: string, start: string, end: string): string {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `source contains ${start}`);
  assert.notEqual(endIndex, -1, `source contains ${end} after ${start}`);
  return source.slice(startIndex, endIndex);
}

test('campaign import explanations reach localized status messages in both screens', () => {
  const tabImport = sourceBetween(
    campaignTabSource,
    'const importCampaignJson = async',
    'const importIndividualJson = async',
  );
  const tabFileImport = sourceBetween(
    campaignTabSource,
    'const importJsonFile = async',
    'const handleImportFile = async',
  );
  const savedCampaignLoad = sourceBetween(
    campaignLibrarySource,
    'const loadCampaign =',
    'const confirmDelete =',
  );

  assert.match(tabImport, /if \(!result\.ok\)\s*\{\s*showStatus\('error', result\.message\)/,
    'the campaign tab preserves the importer’s specific rejection or save-failure explanation');
  assert.match(tabImport, /allowPartialRestore:\s*true/,
    'a campaign import continues when an embedded portrait cannot be restored');
  assert.match(tabImport, /failed > 0[\s\S]*?could not be restored/,
    'a successful campaign import reports portraits that could not be restored');
  assert.match(tabFileImport, /const error = campaign\.error\.includes\('individual asset file'\)\s*\? individual\.error\s*:\s*campaign\.error;\s*showStatus\('error', error\)/,
    'campaign-file parsing errors are not replaced with a generic message');
  assert.match(savedCampaignLoad, /if \(!validated\.ok\)\s*\{\s*setStatus\(validated\.error\)/,
    'saved-campaign parsing errors are preserved');
  assert.match(savedCampaignLoad, /if \(!imported\.ok\)\s*\{\s*setStatus\(imported\.message\)/,
    'saved-campaign load preserves the importer’s specific rejection or save-failure explanation');
  assert.match(savedCampaignLoad, /allowPartialRestore:\s*true/,
    'saved-campaign loads keep working when an embedded portrait cannot be restored');
  assert.match(savedCampaignLoad, /failedPortraits = outcome\.restoration\.failed[\s\S]*?onCampaignLoaded\(failedPortraits > 0[\s\S]*?could not be restored/,
    'a successful saved-campaign load reports only unavailable portraits');
  assert.match(savedCampaignLoad, /onCampaignLoaded\(failedPortraits > 0[\s\S]*?: undefined\)/,
    'a complete portrait restoration sends no warning message');
  assert.match(savedCampaignLoad, /failures => \(\{\s*ok: false,\s*message: campaignPortraitRestoreFailureMessage\(failures\)/,
    'the default restore failure remains explicit for callers that do not allow partial restoration');
  assert.ok(
    savedCampaignLoad.indexOf('if (!imported.ok)')
      < savedCampaignLoad.indexOf('onCampaignLoaded(failedPortraits > 0'),
    'a failed campaign load never closes the library or reports success');
  assert.match(campaignTabSource, /onCampaignLoaded=\{statusMessage =>[\s\S]*if \(statusMessage\) showStatus\('success', statusMessage\)/,
    'the saved-campaign warning remains visible after the library closes');
  assert.ok(
    tabFileImport.indexOf('campaignImportReviewMessage(importedState)')
      < tabFileImport.indexOf('await importCampaignJson(parsed)'),
    'a campaign file is reviewed before the campaign import can persist it',
  );
  assert.match(tabFileImport, /if \(!confirmed\) return;/,
    'canceling a campaign file review stops before import');
  assert.ok(
    savedCampaignLoad.indexOf('campaignImportReviewMessage(importedState, record.name)')
      < savedCampaignLoad.indexOf('restoreAndCommitCampaign('),
    'a saved campaign is reviewed before restoring portraits or committing it',
  );
  assert.match(savedCampaignLoad, /if \(!confirmed\) return;/,
    'canceling a saved campaign review stops before restoration');

  assert.match(campaignTabSource, /<Text[^>]*>\s*\{status\.message\}\s*<\/Text>/,
    'campaign-tab status is rendered through its localized Text component');
  assert.match(campaignLibrarySource, /<Text[^>]*>\s*\{status\}\s*<\/Text>/,
    'campaign-library status is rendered through its localized Text component');
  assert.match(campaignTabSource, /testID="campaign-import-progress"[\s\S]*?\{operationProgress\}/,
    'portrait restoration progress remains visible inside the paste-import modal');
  assert.match(campaignTabSource, /disabled=\{!importJson\.trim\(\) \|\| busyAction !== null\}/,
    'the paste-import action stays disabled until restoration succeeds or fails');
  assert.match(localizedTextSource, /function LocalizedText[\s\S]*?translateChildren\(children, locale\)/,
    'the shared Text component translates dynamic status content');
});

test('Campaign Library upload uses the validated save flow without replacing active campaign data', () => {
  const libraryUpload = sourceBetween(
    campaignLibrarySource,
    'const uploadCampaignJson = async',
    'const handleUpload = async',
  );

  assert.match(libraryUpload, /importCampaignFileToLibrary\(/,
    'file uploads use the shared validation-and-save operation');
  assert.match(libraryUpload, /saveRecord,/,
    'the upload persists through the saved-library record writer');
  assert.match(libraryUpload, /setStatus\(error instanceof Error \? error\.message : 'Could not save campaign\.'\)/,
    'the upload status preserves the specific validation or storage explanation');
  assert.doesNotMatch(libraryUpload, /importCampaign\(/,
    'uploading to the library never replaces the active campaign');
});

test('campaign review shows the imported name and key campaign counts', () => {
  const state = {
    campaignName: 'The right campaign',
    characters: [{ type: 'npc' }, { type: 'pc' }],
    customWeapons: [{}],
    customArmor: [{}],
    customVehicles: [{}],
    customAmmo: [{}],
    customConsumables: [{}],
    campaignMaps: [{}],
  } as unknown as CampaignStateSnapshot;

  assert.equal(
    campaignImportReviewMessage(state),
    [
      'Campaign: The right campaign',
      'Characters: 2',
      'Custom NPCs: 1',
      'Equipment: 5',
      'Maps: 1',
      '',
      'Replacing will discard unsaved changes in the current campaign.',
    ].join('\n'),
  );
  assert.match(
    campaignImportReviewMessage(state, 'Library display name'),
    /Campaign: Library display name/,
    'saved campaign reviews use the name that will become active',
  );
  assert.match(
    campaignImportReviewMessage(state, '  Library display name  '),
    /Campaign: Library display name/,
    'saved campaign names are displayed in the same trimmed form used for activation',
  );
});

test('individual vehicle import applies the tested conflict resolution before mutations', () => {
  const individualVehicleImport = sourceBetween(
    campaignTabSource,
    'const importIndividualJson = async',
    "if (parsed.kind === 'equipment')",
  );
  assert.match(individualVehicleImport, /resolveVehicleImportChoices\(\{/,
    'the UI uses the shared vehicle-import conflict resolver');
  assert.match(
    individualVehicleImport,
    /findBuiltInWeaponConflictsForVehicleImport\(\s*parsed\.bundle\.customWeapons,\s*allWeapons,\s*\)/,
    'linked weapons are checked against built-in weapon catalogs before conflict prompts or import changes',
  );
  assert.match(
    individualVehicleImport,
    /if \(builtInWeaponConflicts\.length > 0\)\s*\{\s*showStatus\('error', `Cannot import because linked weapons use built-in IDs:[\s\S]*?\);\s*return;/,
    'a built-in linked weapon ID is reported as an import error and exits the import flow',
  );
  assert.ok(
    individualVehicleImport.indexOf('findBuiltInWeaponConflictsForVehicleImport(')
      < individualVehicleImport.indexOf('resolveVehicleImportChoices('),
    'built-in ID rejection happens before vehicle or custom weapon import resolution',
  );
  assert.ok(
    individualVehicleImport.indexOf("showStatus('error', `Cannot import because linked weapons use built-in IDs:")
      < individualVehicleImport.indexOf('resolveVehicleImportChoices('),
    'a rejected bundle exits before any vehicle or custom weapon mutation can be approved',
  );
  assert.match(individualVehicleImport, /if \(resolution\.kind === 'cancel'\) return;/,
    'cancel exits before vehicle or weapon changes are applied');
  assert.match(individualVehicleImport, /if \(resolution\.kind === 'keep'\)[\s\S]*?return;/,
    'keeping the existing vehicle exits before vehicle or weapon changes are applied');
  assert.match(individualVehicleImport, /for \(const weapon of resolution\.weaponsToReplace\) updateCustomWeapon\(weapon\)/,
    'the UI replaces only linked weapons approved by the resolver');
  assert.match(individualVehicleImport, /for \(const weapon of resolution\.weaponsToAdd\) addCustomWeapon\(weapon\)/,
    'the UI adds only linked weapons approved by the resolver');
  assert.match(individualVehicleImport, /findOtherVehicleWeaponReferences\(\{[\s\S]*?importedWeapons: weaponConflicts,[\s\S]*?characters,[\s\S]*?customVehicles,/,
    'the weapon prompt checks other campaign vehicles that mount conflicting weapons');
  assert.match(individualVehicleImport, /Replacing changes each matching weapon definition for every vehicle that mounts it:[\s\S]*?Keep Existing leaves those weapon definitions unchanged/,
    'the prompt explains the impact on shared mounts and the keep choice');
});

test('individual character import stages custom ammo before normalizing the character', () => {
  const individualCharacterImport = sourceBetween(
    campaignTabSource,
    'const { bundle, ignoredAssets } = parsed;',
    'const characterNote =',
  );

  assert.match(individualCharacterImport, /for \(const ammo of bundle\.customAmmo \?\? \[\]\)/,
    'the import summary counts custom ammo that is not already present');
  assert.match(individualCharacterImport, /importIndividualCharacterBundle\(\s*\{\s*\.\.\.bundle,\s*character:\s*importedCharacter\s*\},\s*choice,\s*willImportCharacter,\s*soundProfileChoices,?\s*\)/,
    'the character and sound-profile conflict resolution reach the atomic context update');
  assert.match(
    characterImportTransactionSource,
    /for \(const ammo of bundle\.customAmmo \?\? \[\]\)[\s\S]*?return importCharacter\s*\?\s*prepareCharacter\(candidate/,
    'custom ammo is staged before character preparation can fail',
  );
  assert.match(
    appContextSource,
    /const allAmmo = \[\.\.\.AMMO_TYPES, \.\.\.candidate\.customAmmo\]/,
    'character normalization uses the staged campaign ammo definitions',
  );
});

test('individual character import keeps equipped custom armor and recorded wear together', () => {
  const bodyArmor: Armor = {
    id: 'ui-import-worn-body',
    name: 'Imported Body Armor',
    slot: 'body',
    dtNormal: 3.1,
    dtLaser: 0,
    dtFire: 0,
    dtPlasma: 0,
    dtExplosion: 0,
    drNormal: 31.2,
    drLaser: 0,
    drFire: 0,
    drPlasma: 0,
    drExplosion: 0,
    acBonus: 2,
    weight: 4,
    isCustom: true,
  };
  const helmet: Armor = {
    ...bodyArmor,
    id: 'ui-import-worn-helmet',
    name: 'Imported Helmet',
    slot: 'helmet',
    compatibleBodyArmorIds: [bodyArmor.id],
    dtNormal: 8.1,
    drNormal: 21.2,
  };
  const wornCharacter: Character = {
    id: 'ui-import-worn-character',
    name: 'Armor Transfer Courier',
    type: 'pc',
    race: 'human',
    level: 1,
    xp: 0,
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
    weaponAmmoStates: [],
    injuries: [],
    isKnockedOut: false,
    knockOutRoundsLeft: 0,
    conditions: [],
    equippedBodyArmorId: bodyArmor.id,
    equippedHelmetId: helmet.id,
    armorConditionStates: [
      { armorId: bodyArmor.id, hitSegments: 34 },
      { armorId: helmet.id, hitSegments: 29 },
    ],
  } as Character;
  const parsed = parseIndividualFile(JSON.stringify(
    createCharacterBundle(wornCharacter, [], [bodyArmor, helmet]),
  ));
  assert.ok(parsed.ok && parsed.kind === 'character',
    'the equipped custom armor file passes individual import validation');
  if (!parsed.ok || parsed.kind !== 'character') return;

  const flow = sourceBetween(
    campaignTabSource,
    'const { bundle, ignoredAssets } = parsed;',
    'const characterNote =',
  );
  assert.match(
    flow,
    /importIndividualCharacterBundle\(\s*\{\s*\.\.\.bundle,\s*character:\s*importedCharacter\s*\},\s*choice,\s*willImportCharacter/,
    'the UI passes the parsed armor dependencies and imported character to the campaign transaction',
  );
  assert.match(
    characterImportTransactionSource,
    /customArmor:\s*mergeEquipment\(current\.customArmor,\s*bundle\.customArmor\)[\s\S]*?return importCharacter\s*\?\s*prepareCharacter\(candidate/,
    'both custom armor definitions are staged before the imported character is committed',
  );

  const destination: CharacterImportSnapshot = {
    characters: [],
    customWeapons: [],
    customArmor: [],
    customAmmo: [],
    campaignRaceTags: [],
  };
  const imported = applyPortableCharacterBundle(
    destination,
    parsed.bundle,
    'keep',
    true,
    (candidate, importedCharacter) => ({
      ...candidate,
      characters: [...candidate.characters, importedCharacter],
    }),
  );
  assert.deepEqual(imported.customArmor, [bodyArmor, helmet],
    'the destination receives both linked custom armor pieces');
  assert.equal(imported.characters[0]?.equippedBodyArmorId, bodyArmor.id);
  assert.equal(imported.characters[0]?.equippedHelmetId, helmet.id);
  assert.deepEqual(imported.characters[0]?.armorConditionStates, wornCharacter.armorConditionStates,
    'each imported wear record still points to its matching equipped armor');
});

test('individual character import resolves linked weapon sounds before committing dependencies', () => {
  const importFlow = sourceBetween(
    campaignTabSource,
    'const importIndividualJson = async',
    'const importJsonFile = async',
  );
  const characterImportFlow = sourceBetween(
    importFlow,
    'const { bundle, ignoredAssets } = parsed;',
    'const characterNote =',
  );
  assert.match(characterImportFlow, /bundle\.customCombatWeaponSoundProfiles \?\? \[\]/,
    'older character files without sound profiles remain supported');
  assert.match(characterImportFlow, /requestConflictChoice\(\s*'Weapon sound profile ID already exists'/,
    'linked sound profile ID conflicts use the same explicit choices as weapon imports');
  assert.match(characterImportFlow, /if \(soundProfileChoice === 'cancel'\) return;/,
    'canceling a sound conflict leaves the character, weapon, and profile unchanged');
  assert.match(characterImportFlow, /isCustomCombatWeaponSoundProfileCollection\(nextSoundProfiles\)/,
    'the merged campaign sound count and audio size are validated before commit');
  assert.match(characterImportFlow, /soundProfileChoices,?\s*\)/,
    'the selected sound conflicts reach the atomic character import');
});

test('replacing a character from an individual file commits its imported injury history', () => {
  const importFlow = sourceBetween(
    campaignTabSource,
    'const importIndividualJson = async',
    'const importJsonFile = async',
  );
  const characterImportFlow = sourceBetween(
    importFlow,
    'const willImportCharacter =',
    'const characterNote =',
  );
  assert.match(characterImportFlow, /const willImportCharacter = !characterExists \|\| choice === 'replace'/,
    'choosing replace enables the matching character update');
  assert.match(
    characterImportFlow,
    /importIndividualCharacterBundle\(\s*\{\s*\.\.\.bundle,\s*character:\s*importedCharacter\s*\},\s*choice,\s*willImportCharacter,\s*soundProfileChoices,?\s*\)/,
    'the parsed file character, including its injuries, reaches the campaign update',
  );
  assert.match(
    appContextSource,
    /const migratedCharacter = migrateLegacyTraitPerks\(\s*discardNonGhoulRadiationHealingProgress\(importedCharacter\),\s*\);/,
    'the campaign replacement starts with the incoming character after removing stale non-Ghoul progress',
  );
  assert.match(
    appContextSource,
    /const characterAfterRaceChange = applyGhoulRaceChange\(\s*characterWithNpcAmmo,[\s\S]*?const updatedCharacters = candidate\.characters\.map\(character =>\s*character\.id === migratedCharacter\.id \? characterAfterRaceChange : character\)/,
    'the campaign replacement commits the normalized imported character rather than the previous record',
  );
});

test('malformed individual character files cannot replace an active character or its injuries', async () => {
  const individualFileImport = sourceBetween(
    campaignTabSource,
    'const individual = await withParsedIndividualFile',
    'if (individual.ok) return;',
  );
  assert.match(
    individualFileImport,
    /withParsedIndividualFile\(trimmed,\s*async parsed =>[\s\S]*?await importIndividualJson\(parsed\)/,
    'the screen only hands parsed, validated individual files to the import handler',
  );

  const existingInjury: Character['injuries'][number] = {
    id: 'existing-injury',
    location: 'leftArm',
    severity: 'crippled',
    description: 'The left arm is crippled.',
    toHitPenalty: -2,
    skillPenalty: { smallGuns: -2 },
    movementPenalty: 0,
    isActive: true,
    source: 'Earlier raider attack',
  };
  const existingCharacter = {
    id: 'existing-character',
    name: 'Current Courier',
    type: 'pc',
    race: 'human',
    level: 1,
    xp: 0,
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
    weaponAmmoStates: [],
    injuries: [existingInjury],
    isKnockedOut: false,
    knockOutRoundsLeft: 0,
    conditions: [],
  } as unknown as Character;
  const incomingBundle = createCharacterBundle({
    ...existingCharacter,
    name: 'Imported Courier',
    injuries: [{
      ...existingInjury,
      id: 'incoming-injury',
      source: 'Malformed source',
    }],
  }, [], []);
  const malformedBundle = JSON.parse(JSON.stringify(incomingBundle)) as {
    character: { injuries: Array<Record<string, unknown>> };
  };
  malformedBundle.character.injuries[0].source = 42;

  const current = {
    characters: [existingCharacter],
    customWeapons: [],
    customArmor: [],
    customAmmo: [],
    campaignRaceTags: [],
  };
  const before = structuredClone(current);
  let updateCommitted = false;
  const result = await withParsedIndividualFile(JSON.stringify(malformedBundle), parsed => {
    if (parsed.kind !== 'character') return;
    updateCommitted = true;
    return applyPortableCharacterBundle(current, parsed.bundle, 'replace', true, (candidate, importedCharacter) => ({
      ...candidate,
      characters: candidate.characters.map(character =>
        character.id === importedCharacter.id ? importedCharacter : character),
    }));
  });

  assert.equal(result.ok, false, 'malformed injury attribution rejects the individual file');
  assert.equal(updateCommitted, false, 'rejected files never reach the character-update transaction');
  assert.deepEqual(current, before, 'the active character and its complete injury history remain unchanged');
  assert.deepEqual(current.characters[0].injuries, [existingInjury]);
});
