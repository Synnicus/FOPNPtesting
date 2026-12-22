import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SKILLS, type Character, type CustomPerkDefinition } from '../context/types.ts';
import {
  applyPlayerCharacterEdit, buildPlayerEditableCharacter, createDefaultPlayerCharacter, diffPlayerCharacterEdit, validatePlayerCharacterEdit,
  type PlayerEditEnvironment,
} from './playerCharacterEdit.ts';
import { calcBaseSkills, xpForLevel } from './derived.ts';

const special = { strength: 6, perception: 6, endurance: 6, charisma: 5, intelligence: 7, agility: 6, luck: 5 };
const hero = {
  id: 'c1', name: 'Rex', type: 'pc', race: 'human', level: 3, xp: 0, special,
  maxHp: 40, currentHp: 31, armorClass: 12, tempAC: 0, maxAP: 9, currentAP: 7, position: 'standing', sequence: 12,
  skills: calcBaseSkills(special), taggedSkills: [], unspentSkillPoints: 10, perks: [],
  radiationResistance: 0, gasResistance: 0, electricityResistance: 0, weaponAmmoStates: [], injuries: [],
  isKnockedOut: false, knockOutRoundsLeft: 0, conditions: [], biography: 'GM-only secret', portrait: 'data:image/png;base64,AAAA',
  traits: [], inventoryWeaponIds: ['w1', 'w2'], equippedWeaponId: 'w1',
  inventoryItems: [{ category: 'armor', itemId: 'a1', quantity: 1 }],
} as unknown as Character;
void DEFAULT_SKILLS;

const env: PlayerEditEnvironment = {
  allWeapons: [{ id: 'w1' }, { id: 'w2' }, { id: 'w3' }],
  allArmor: [{ id: 'a1', slot: 'body' }, { id: 'a2', slot: 'body' }],
  equipmentLocked: false,
  uploadedAsset: id => (id === 'asset:ok' ? 'data:image/png;base64,BBBB' : undefined),
  normalizeFo3: appearance => appearance ?? undefined,
};
const intent = (extra: object) => ({ id: 'i1', characterId: 'c1', ...extra });

test('assigned player edits skills within the skill point budget; the host recomputes points', () => {
  const smallGuns = hero.skills.smallGuns;
  const ok = applyPlayerCharacterEdit(hero, intent({ skills: { smallGuns: smallGuns + 4 } }) as never, env);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.character.skills.smallGuns, smallGuns + 4);
    assert.equal(ok.character.unspentSkillPoints, 6);
  }
  const over = applyPlayerCharacterEdit(hero, intent({ skills: { smallGuns: smallGuns + 11 } }) as never, env);
  assert.equal(over.ok, false);
  const bonusPointsCannotBypassNaturalPool = applyPlayerCharacterEdit(
    { ...hero, unspentSkillPoints: 999 },
    intent({ skills: { smallGuns: smallGuns + 120 } }) as never,
    env,
  );
  assert.equal(bonusPointsCannotBypassNaturalPool.ok, false);
});

test('equipment is limited to carried items and respects the active-turn lock', () => {
  const swap = applyPlayerCharacterEdit(hero, intent({ equipment: { equippedWeaponId: 'w2', equippedBodyArmorId: 'a1' } }) as never, env);
  assert.equal(swap.ok && swap.character.equippedWeaponId, 'w2');
  assert.equal(applyPlayerCharacterEdit(hero, intent({ equipment: { equippedWeaponId: 'w3' } }) as never, env).ok, false);
  assert.equal(applyPlayerCharacterEdit(hero, intent({ equipment: { equippedBodyArmorId: 'a2' } }) as never, env).ok, false);
  assert.equal(applyPlayerCharacterEdit(hero, intent({ equipment: { equippedWeaponId: 'w2' } }) as never, { ...env, equipmentLocked: true }).ok, false);
});

test('traits and perks are validated; protected fields never change', () => {
  assert.equal(applyPlayerCharacterEdit(hero, intent({ traits: ['nope'] }) as never, env).ok, false);
  assert.equal(applyPlayerCharacterEdit(hero, intent({ perks: [{ perkId: 'here_and_now', rank: 1 }] }) as never, env).ok, false);
  assert.equal(applyPlayerCharacterEdit(hero, intent({ perks: [{ perkId: 'custom-x', rank: 1 }] }) as never, env).ok, false);
  const result = applyPlayerCharacterEdit(hero, intent({ portraitFit: 'contain' }) as never, env);
  assert.equal(result.ok && result.character.special, special);
  assert.equal(result.ok && result.character.currentHp, 31);
  assert.equal(result.ok && result.character.biography, 'GM-only secret');
});

test('campaign custom perks can be selected when available to the host', () => {
  const customPerks: CustomPerkDefinition[] = [{
    id: 'campaign-quick-study', name: 'Quick Study', description: 'A campaign perk', category: 'utility',
    minLevel: 1, maxRanks: 1, programmatic: false, effects: [],
  }];
  const result = applyPlayerCharacterEdit(
    hero,
    intent({ perks: [{ perkId: 'campaign-quick-study', rank: 1 }] }) as never,
    { ...env, customPerks: [...customPerks] },
  );
  assert.equal(result.ok, true);
  assert.equal(result.ok && result.character.perks.some(perk => perk.perkId === 'campaign-quick-study'), true);
});

test('appearance needs a completed upload and shape validation rejects unknown fields', () => {
  assert.equal(applyPlayerCharacterEdit(hero, intent({ portraitAssetId: 'asset:missing' }) as never, env).ok, false);
  assert.equal(validatePlayerCharacterEdit(intent({ special: {} })), false);
  assert.equal(validatePlayerCharacterEdit(intent({ skills: { smallGuns: 5.5 } })), false);
  assert.equal(validatePlayerCharacterEdit(intent({ skills: { smallGuns: 50 }, equipment: { equippedWeaponId: 'w2' } })), true);
  const oversizedUnicodeAppearance = {
    extraModels: Array.from({ length: 64 }, (_, index) => `meshes/${'漢'.repeat(100)}-${index}.nif`),
  };
  assert.equal(validatePlayerCharacterEdit(intent({ fo3Appearance: oversizedUnicodeAppearance })), false);
});

test('player copies omit GM notes and artwork while diffs include editable basics', () => {
  const copy = buildPlayerEditableCharacter(hero);
  assert.equal(copy.biography, undefined);
  assert.equal(copy.portrait, undefined);
  const edited = {
    ...copy,
    name: 'Changed',
    gender: 'female' as const,
    level: 9,
    skills: { ...copy.skills, smallGuns: copy.skills.smallGuns + 2 },
  };
  const { fields, ignored } = diffPlayerCharacterEdit(copy, edited);
  assert.deepEqual(fields.skills, { smallGuns: copy.skills.smallGuns + 2 });
  assert.equal(fields.name, 'Changed');
  assert.equal(fields.gender, 'female');
  assert.equal(fields.level, 9);
  assert.deepEqual(ignored, []);
});

test('full-sheet updates validate and apply basics, inventory, effects, radiation, and reputation', () => {
  const edited: Character = {
    ...hero,
    name: 'Rex Two',
    gender: 'nonbinary',
    special: { ...hero.special, strength: 5, luck: 6 },
    currentHp: 24,
    accumulatedRadiation: 45,
    inventoryItems: [{ category: 'armor', itemId: 'a1', quantity: 2 }],
    conditions: ['drunk'],
    karma: 10,
    karmaLog: [{ id: 'k1', change: 10, reason: 'Helped a settlement', createdAt: 1 }],
  };
  const { fields } = diffPlayerCharacterEdit(hero, edited);
  const update = intent(fields);
  assert.equal(validatePlayerCharacterEdit(update), true);
  const result = applyPlayerCharacterEdit(hero, update as never, env);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.character.name, 'Rex Two');
    assert.equal(result.character.gender, 'nonbinary');
    assert.deepEqual(result.character.special, edited.special);
    assert.equal(result.character.currentHp, 24);
    assert.equal(result.character.accumulatedRadiation, 45);
    assert.deepEqual(result.character.inventoryItems, edited.inventoryItems);
    assert.deepEqual(result.character.conditions, ['drunk']);
    assert.equal(result.character.karma, 10);
  }
  assert.equal(validatePlayerCharacterEdit(intent({ unspentSkillPoints: 500 })), false);
  const radiationOnly = applyPlayerCharacterEdit(hero, intent({ accumulatedRadiation: 6 }) as never, env);
  assert.equal(radiationOnly.ok && radiationOnly.changed, true);
  const unknownCondition = applyPlayerCharacterEdit(hero, intent({ status: { conditions: ['not-a-campaign-condition'] } }) as never, env);
  assert.equal(unknownCondition.ok, false);
});

test('new player character drafts require a valid name and use the natural skill pool', () => {
  const draft = createDefaultPlayerCharacter('new-character');
  const createIntent = intent({ create: true, name: 'New Player', gender: 'female' });
  const created = applyPlayerCharacterEdit(draft, createIntent as never, env);
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.character.type, 'pc');
    assert.equal(created.character.name, 'New Player');
    assert.equal(created.character.gender, 'female');
    assert.equal(created.character.unspentSkillPoints, 15);
  }
  assert.equal(applyPlayerCharacterEdit(draft, intent({ create: true }) as never, env).ok, false);
  assert.equal(validatePlayerCharacterEdit(intent({ create: true, unspentSkillPoints: 500 })), false);
});

test('XP and level changes reconcile only naturally earned skill points', () => {
  const levelThree = { ...hero, xp: xpForLevel(3) };
  const update = intent({ level: 4, xp: xpForLevel(4) });
  const result = applyPlayerCharacterEdit(levelThree, update as never, env);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.character.level, 4);
    assert.equal(result.character.xp, xpForLevel(4));
    assert.equal(result.character.unspentSkillPoints, levelThree.unspentSkillPoints + 5 + 2 * levelThree.special.intelligence);
  }
});
