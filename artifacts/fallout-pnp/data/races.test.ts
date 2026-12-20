import assert from 'node:assert/strict';
import test from 'node:test';
import type { Character, CustomRaceDefinition, SPECIALStats } from '../context/types.ts';
import {
  BUILT_IN_BESTIARY, EXPECTED_MANUAL_BESTIARY_IDS, getBestiaryTemplateRaceTagIds, spawnBestiaryTemplate,
} from './bestiary.ts';
import {
  BUILT_IN_RACE_TAGS,
  getBuiltInRaceTagId,
  getCharacterRaceDefinition,
  getCharacterRaceTagIds,
  getCustomRaceProfileTagId,
  getRaceTagsForSelection,
  getSelectableRaceTags,
  preserveRemovedCustomRaceProfiles,
  validateCustomRace,
} from './races.ts';
import { PREMADE_CHARACTERS, createCharacterFromPremade } from './premades.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';

const special: SPECIALStats = {
  strength: 5, perception: 5, endurance: 5, charisma: 5,
  intelligence: 5, agility: 5, luck: 5,
};

const synthProfile: CustomRaceDefinition = {
  id: 'race-synth',
  name: 'Synth',
  description: 'Synthetic humanoid.',
  specialMin: { ...special },
  specialMax: { strength: 10, perception: 10, endurance: 10, charisma: 10, intelligence: 10, agility: 10, luck: 10 },
  specialDefault: { ...special },
  naturalDR: 10,
  naturalGasDR: 100,
  naturalElecDR: 25,
  naturalWeaponIds: [],
  benefits: ['Immune to gas'],
  penalties: [],
  playable: true,
  perksPerLevels: 3,
  naturalACBonus: 1,
  bonusHPPerLevel: 1,
  bonusMeleeDamage: 0,
};

test('race tags have stable IDs for every built-in race', () => {
  assert.equal(BUILT_IN_RACE_TAGS.length, 33);
  assert.equal(new Set(BUILT_IN_RACE_TAGS.map(tag => tag.id)).size, BUILT_IN_RACE_TAGS.length);
  assert.equal(getBuiltInRaceTagId('halfMutant'), 'race-half-mutant');
  assert.equal(getBuiltInRaceTagId('superMutant'), 'race-super-mutant');
  assert.notEqual(getBuiltInRaceTagId('halfMutant'), getBuiltInRaceTagId('superMutant'));
  assert.ok(BUILT_IN_RACE_TAGS.some(tag => tag.id === 'race-feral-ghoul' && tag.label === 'Feral Ghoul'));
});

test('custom race profiles drive character calculations and contribute canonical plus selected tags', () => {
  const character = {
    race: 'customRace',
    customRaceId: synthProfile.id,
    customRaceProfile: synthProfile,
    raceTags: ['race-custom-synth', 'race-cybernetic'],
  } as unknown as Character;

  assert.equal(getCharacterRaceDefinition(character)?.naturalDR, 10);
  assert.deepEqual(getCharacterRaceTagIds(character), [
    'race-custom',
    getCustomRaceProfileTagId(synthProfile.id),
    'race-custom-synth',
    'race-cybernetic',
  ]);
  const reassignedTags = getRaceTagsForSelection('human', 'customRace', character.raceTags);
  assert.deepEqual(getCharacterRaceTagIds({ ...character, race: 'human', raceTags: reassignedTags }), ['race-human']);
});

test('race selection applies the canonical tag and does not carry stale custom tags across races', () => {
  assert.deepEqual(getRaceTagsForSelection('ghoul', 'human', ['race-human', 'race-cybernetic']), ['race-ghoul']);
  assert.deepEqual(getRaceTagsForSelection('customRace', 'ghoul', ['race-ghoul']), []);
  assert.deepEqual(
    getRaceTagsForSelection('customRace', 'customRace', ['race-custom-synth', 'race-custom-synth']),
    ['race-custom-synth'],
  );
  assert.deepEqual(getRaceTagsForSelection('human', 'human', ['race-human']), ['race-human']);
});

test('all premade characters receive their canonical race tag', () => {
  for (const premade of PREMADE_CHARACTERS) {
    const character = createCharacterFromPremade(premade, `premade-${premade.premadeId}`);
    const canonicalTag = getBuiltInRaceTagId(premade.race);
    assert.ok(canonicalTag, `${premade.name} has a built-in race tag`);
    assert.ok(character.raceTags?.includes(canonicalTag), `${premade.name} stores its race tag`);
  }
});

test('built-in bestiary templates carry broad and specific racial identity tags', () => {
  const template = (id: string) => {
    const found = BUILT_IN_BESTIARY.find(candidate => candidate.id === id);
    assert.ok(found, `expected built-in bestiary template ${id}`);
    return found;
  };

  const feralIds = ['feral_ghoul', 'ghoul_roamer', 'glowing_one'];
  for (const id of feralIds) {
    const tags = getBestiaryTemplateRaceTagIds(template(id));
    assert.ok(tags.includes('race-ghoul'), `${id} keeps the general Ghoul tag`);
    assert.ok(tags.includes('race-feral-ghoul'), `${id} also receives the Feral Ghoul subtype`);
  }
  assert.ok(!getBestiaryTemplateRaceTagIds(template('reaver_ghoul')).includes('race-feral-ghoul'));
  assert.ok(getBestiaryTemplateRaceTagIds(template('raider_scavenger')).includes('race-human'));
  assert.ok(getBestiaryTemplateRaceTagIds(template('super_mutant_grunt')).includes('race-super-mutant'));
  assert.ok(getBestiaryTemplateRaceTagIds(template('deathclaw')).includes('race-beast'));
  assert.ok(getBestiaryTemplateRaceTagIds(template('giant_rat')).includes('race-giant-rat'));
  assert.ok(getBestiaryTemplateRaceTagIds(template('greater_molerat')).includes('race-molerat'));
  assert.ok(getBestiaryTemplateRaceTagIds(template('dire_wolf')).includes('race-wolf'));
  assert.ok(getBestiaryTemplateRaceTagIds(template('fire_gecko')).includes('race-gecko'));
  assert.ok(EXPECTED_MANUAL_BESTIARY_IDS.every(id =>
    getBestiaryTemplateRaceTagIds(template(id)).some(tag => tag !== 'race-beast' && tag !== 'race-mutant'),
  ));
  assert.ok(BUILT_IN_BESTIARY.every(candidate => getBestiaryTemplateRaceTagIds(candidate).length > 0));

  for (const candidate of BUILT_IN_BESTIARY) {
    const spawned = spawnBestiaryTemplate(candidate, BUILT_IN_WEAPONS, candidate.name, `race-tag-${candidate.id}`);
    const spawnedTags = new Set(getCharacterRaceTagIds(spawned));
    for (const expectedTag of getBestiaryTemplateRaceTagIds(candidate)) {
      assert.ok(spawnedTags.has(expectedTag), `${candidate.name} spawn keeps ${expectedTag}`);
    }
  }
});

test('race tag menu combines built-ins, profiles, campaign tags, and selected legacy tags', () => {
  const options = getSelectableRaceTags(
    [synthProfile],
    [{ id: 'race-custom-synth', label: 'Synth' }],
    [],
    ['race-from-old-save'],
  );
  const byId = new Map(options.map(tag => [tag.id, tag.label]));
  assert.equal(byId.get('race-human'), 'Human');
  assert.equal(byId.get(getCustomRaceProfileTagId(synthProfile.id)), 'Synth');
  assert.equal(byId.get('race-custom-synth'), 'Synth');
  assert.equal(byId.get('race-from-old-save'), 'race-from-old-save');
  const importedCharacter = {
    race: 'customRace',
    customRaceId: synthProfile.id,
    customRaceProfile: synthProfile,
    raceTags: [],
  } as unknown as Character;
  const importedProfileTag = getSelectableRaceTags([], [], [importedCharacter])
    .find(tag => tag.id === getCustomRaceProfileTagId(synthProfile.id));
  assert.equal(importedProfileTag?.label, 'Synth');
});

test('retiring a profile keeps its definition and race tag available on existing characters', () => {
  const legacyCharacter = {
    id: 'legacy-character',
    race: 'customRace',
    customRaceId: synthProfile.id,
    raceTags: ['race-cybernetic'],
  } as unknown as Character;
  const existingCharacter = {
    ...legacyCharacter,
    id: 'existing-character',
    customRaceProfile: synthProfile,
  };
  const retired = preserveRemovedCustomRaceProfiles(
    [legacyCharacter, existingCharacter],
    [synthProfile],
    [],
  );

  for (const character of retired) {
    assert.equal(getCharacterRaceDefinition(character)?.name, 'Synth');
    assert.ok(getCharacterRaceTagIds(character).includes(getCustomRaceProfileTagId(synthProfile.id)));
    const profileTag = getSelectableRaceTags([], [], [character])
      .find(tag => tag.id === getCustomRaceProfileTagId(synthProfile.id));
    assert.equal(profileTag?.label, 'Synth');
  }
  assert.equal(retired[0].customRaceProfile?.naturalDR, synthProfile.naturalDR);
  assert.equal(retired[1].customRaceProfile, synthProfile);
});

test('custom race profiles validate their ranges and protection parameters', () => {
  assert.equal(validateCustomRace(synthProfile), true);
  assert.equal(validateCustomRace({
    ...synthProfile,
    aimedTargetArchetype: 'robot',
  }), true);
  assert.equal(validateCustomRace({
    ...synthProfile,
    specialMin: { ...special, strength: 8 },
  }), false);
  assert.equal(validateCustomRace({
    ...synthProfile,
    aimedTargetArchetype: 'dragon',
  }), false);
  assert.equal(validateCustomRace({
    ...synthProfile,
    naturalProtection: {
      dtNormal: 0, dtLaser: 0, dtFire: 0, dtPlasma: 0, dtExplosion: 0,
      drNormal: 0, drLaser: 0, drFire: 0, drPlasma: 0, drExplosion: 101,
    },
  }), false);
});
