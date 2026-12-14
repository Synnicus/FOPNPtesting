import React, { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import type { Character } from '@/context/types';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { makeBoardToken } from '@/data/tacticalBoard';
import { getWeaponById } from '@/data/weapons';
import CombatScreen from './(tabs)/index';

const ATTACKER_ID = 'browser-double-shot-ammo-attacker';
const DEFENDER_ID = 'browser-double-shot-ammo-defender';
const WEAPON_ID = 'winchester_sawed_off_shotgun';

function createFixtureCharacters(): { attacker: Character; defender: Character } {
  const sample = PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick');
  const weapon = getWeaponById(WEAPON_ID);
  if (!sample || !weapon?.isDoubleShot) {
    throw new Error('The double-shot ammo browser fixture requires Maverick and the built-in double-shot shotgun.');
  }

  const attacker: Character = {
    ...createCharacterFromPremade(sample, ATTACKER_ID),
    name: 'Double-Shot Ammo Attacker',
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
    weaponAmmoStates: [{ weaponId: WEAPON_ID, currentAmmo: 0, conditionBoxes: 0 }],
  };
  const defender: Character = {
    ...createCharacterFromPremade(sample, DEFENDER_ID),
    name: 'Double-Shot Ammo Defender',
    armorClass: 0,
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
    injuries: [],
  };
  return { attacker, defender };
}

export default function CombatDoubleShotAmmoTestScreen() {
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

  useEffect(() => {
    if (Platform.OS !== 'web' || !__DEV__ || typeof window === 'undefined') return;
    const setLoadedRounds = (event: Event) => {
      const rounds = (event as CustomEvent<{ rounds?: number }>).detail?.rounds;
      if (!Number.isInteger(rounds) || rounds! < 0 || rounds! > 2) {
        throw new Error('The double-shot ammo fixture accepts loaded-round counts from 0 to 2.');
      }
      const attacker = app.characters.find(character => character.id === ATTACKER_ID);
      if (!attacker) return;
      app.updateCharacter({
        ...attacker,
        currentAP: attacker.maxAP,
        weaponAmmoStates: [{ weaponId: WEAPON_ID, currentAmmo: rounds!, conditionBoxes: 0 }],
      });
    };
    window.addEventListener('combat-double-shot-ammo-set', setLoadedRounds);
    return () => window.removeEventListener('combat-double-shot-ammo-set', setLoadedRounds);
  }, [app.characters, app.updateCharacter]);

  if (Platform.OS !== 'web' || !__DEV__) return null;

  const attacker = app.characters.find(character => character.id === ATTACKER_ID);
  const defender = app.characters.find(character => character.id === DEFENDER_ID);
  const weapon = getWeaponById(WEAPON_ID);
  if (!weapon?.isDoubleShot) throw new Error('The double-shot ammo browser fixture weapon is missing.');

  return (
    <View style={{ flex: 1 }}>
      <Text testID="combat-double-shot-ammo-fixture-state" style={{ display: 'none' }}>
        {JSON.stringify({
          ready: !!attacker && !!defender,
          weaponId: weapon.id,
          loadedRounds: attacker?.weaponAmmoStates?.find(state => state.weaponId === WEAPON_ID)?.currentAmmo ?? 0,
        })}
      </Text>
      <CombatScreen />
    </View>
  );
}
