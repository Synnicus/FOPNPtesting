import React, { useEffect, useRef } from 'react';
import { Platform, View, Text } from 'react-native';
import { useApp } from '@/context/AppContext';
import type { Character } from '@/context/types';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { makeBoardToken } from '@/data/tacticalBoard';
import { getWeaponById } from '@/data/weapons';
import { getCombatWeaponSoundProfileId } from '@/data/combatSoundProfiles';
import CombatScreen from './(tabs)/index';

const ATTACKER_ID = 'browser-weapon-sound-attacker';
const DEFENDER_ID = 'browser-weapon-sound-defender';
const WEAPON_ID = '10mm_pistol';

function createFixtureCharacters() {
  const sample = PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick');
  const weapon = getWeaponById(WEAPON_ID);
  if (!sample || !weapon) {
    throw new Error('The combat weapon sound browser fixture requires Maverick and the built-in 10mm pistol.');
  }

  const attacker: Character = {
    ...createCharacterFromPremade(sample, ATTACKER_ID),
    name: 'Weapon Sound Attacker',
    skills: { ...sample.skills, smallGuns: 100 },
    maxAP: 7,
    currentAP: 7,
    armorClass: 0,
    equippedWeaponId: WEAPON_ID,
    rightHandWeaponId: WEAPON_ID,
    leftHandWeaponId: undefined,
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
    injuries: [],
    weaponAmmoStates: [{ weaponId: WEAPON_ID, currentAmmo: weapon.magazineSize, conditionBoxes: 0 }],
  };
  const defender: Character = {
    ...createCharacterFromPremade(sample, DEFENDER_ID),
    name: 'Weapon Sound Defender',
    armorClass: 0,
    equippedWeaponId: WEAPON_ID,
    rightHandWeaponId: WEAPON_ID,
    leftHandWeaponId: undefined,
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
    injuries: [],
    weaponAmmoStates: [],
  };
  return { attacker, defender, weapon };
}

export default function CombatWeaponSoundTestScreen() {
  const app = useApp();
  const seeded = useRef(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || !__DEV__ || !app.loaded || seeded.current) return;
    seeded.current = true;
    const { attacker, defender } = createFixtureCharacters();
    app.addCharacter(attacker);
    app.addCharacter(defender);
    app.updateTacticalBoard(board => ({
      ...board,
      tokens: [
        ...board.tokens.filter(token => token.characterId !== ATTACKER_ID && token.characterId !== DEFENDER_ID),
        makeBoardToken(ATTACKER_ID, { q: 2, r: 2 }),
        makeBoardToken(DEFENDER_ID, { q: 5, r: 2 }),
      ],
    }));
  }, [app.loaded, app.addCharacter, app.updateTacticalBoard]);

  if (Platform.OS !== 'web' || !__DEV__) return null;

  const weapon = getWeaponById(WEAPON_ID);
  if (!weapon) throw new Error('The combat weapon sound browser fixture requires the built-in 10mm pistol.');
  const attacker = app.characters.find(character => character.id === ATTACKER_ID);
  const defender = app.characters.find(character => character.id === DEFENDER_ID);
  return (
    <View style={{ flex: 1 }}>
      <Text testID="combat-weapon-sound-fixture-state" style={{ display: 'none' }}>
        {JSON.stringify({
          ready: !!attacker && !!defender,
          weaponId: weapon.id,
          profileId: getCombatWeaponSoundProfileId(weapon),
        })}
      </Text>
      <CombatScreen />
    </View>
  );
}
