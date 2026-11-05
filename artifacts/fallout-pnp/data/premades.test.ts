import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILT_IN_ARMOR } from './armor.ts';
import { normalizeCharacterInventory } from './inventory.ts';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from './premades.ts';
import { BUILT_IN_WEAPONS } from './weapons.ts';

test('character-menu presets spawn with their primary weapon equipped and worn gear preserved', () => {
  for (const preset of PREMADE_CHARACTERS) {
    assert.ok(preset.weaponId, `${preset.name} defines a primary weapon`);
    const weapon = BUILT_IN_WEAPONS.find(candidate => candidate.id === preset.weaponId);
    assert.ok(weapon, `${preset.name}'s primary weapon exists`);

    const character = createCharacterFromPremade(preset, `premade-${preset.premadeId}`);
    assert.equal(character.equippedWeaponId, preset.weaponId, `${preset.name} equips its primary weapon`);
    assert.equal(character.rightHandWeaponId, preset.weaponId, `${preset.name} holds its primary weapon`);
    assert.equal(
      character.leftHandWeaponId,
      weapon.hands === 2 ? preset.weaponId : undefined,
      `${preset.name} has correct two-handed weapon slots`,
    );

    assert.equal(character.equippedBodyArmorId, preset.equippedBodyArmorId);
    assert.equal(character.equippedHelmetId, preset.equippedHelmetId);
    for (const armorId of [preset.equippedBodyArmorId, preset.equippedHelmetId]) {
      if (!armorId) continue;
      assert.ok(BUILT_IN_ARMOR.some(armor => armor.id === armorId), `${preset.name}'s armor exists`);
    }

    const normalized = normalizeCharacterInventory(character);
    assert.ok(
      normalized.inventoryWeaponIds?.includes(preset.weaponId),
      `${preset.name}'s equipped weapon is in inventory`,
    );
    for (const armorId of [preset.equippedBodyArmorId, preset.equippedHelmetId]) {
      if (!armorId) continue;
      assert.ok(
        normalized.inventoryItems?.some(item => item.category === 'armor' && item.itemId === armorId),
        `${preset.name}'s equipped armor is in inventory`,
      );
    }
  }
});
