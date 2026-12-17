import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SKILLS, type Character, type CustomPerkDefinition } from '../context/types.ts';
import {
  applyPlayerCharacterEdit, buildPlayerEditableCharacter, diffPlayerCharacterEdit, validatePlayerCharacterEdit,
  type PlayerEditEnvironment,
} from './playerCharacterEdit.ts';
import { calcBaseSkills } from './derived.ts';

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
});

test('player copies omit GM notes and artwork, and diffs name unsupported edits', () => {
  const copy = buildPlayerEditableCharacter(hero);
  assert.equal(copy.biography, undefined);
  assert.equal(copy.portrait, undefined);
  const edited = { ...copy, name: 'Changed', level: 9, skills: { ...copy.skills, smallGuns: copy.skills.smallGuns + 2 } };
  const { fields, ignored } = diffPlayerCharacterEdit(copy, edited);
  assert.deepEqual(fields.skills, { smallGuns: copy.skills.smallGuns + 2 });
  assert.deepEqual(ignored, ['name', 'level']);
});
