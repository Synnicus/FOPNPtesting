import React, { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import type { Character } from '@/context/types';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import { makeBoardToken } from '@/data/tacticalBoard';
import CombatScreen from './(tabs)/index';

const ATTACKER_ID = 'browser-aimed-critical-attacker';
const DEFENDER_ID = 'browser-aimed-critical-defender';
const PISTOL_ID = '10mm_pistol';
const OFFHAND_ID = 'combat_knife';

function createFixtureCharacters() {
  const sample = PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick');
  if (!sample) throw new Error('Aimed-critical browser test requires the Maverick premade character.');

  const attacker: Character = {
    ...createCharacterFromPremade(sample, ATTACKER_ID),
    name: 'Aimed Critical Attacker',
    special: { ...sample.special, luck: 10 },
    skills: { ...sample.skills, smallGuns: 100 },
    maxAP: 7,
    currentAP: 7,
    armorClass: 0,
    equippedWeaponId: PISTOL_ID,
    rightHandWeaponId: PISTOL_ID,
    leftHandWeaponId: undefined,
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
    injuries: [],
    weaponAmmoStates: [{ weaponId: PISTOL_ID, currentAmmo: 12, conditionBoxes: 0 }],
  };
  const defender: Character = {
    ...createCharacterFromPremade(sample, DEFENDER_ID),
    name: 'Aimed Critical Defender',
    armorClass: 0,
    equippedWeaponId: PISTOL_ID,
    rightHandWeaponId: PISTOL_ID,
    leftHandWeaponId: OFFHAND_ID,
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
    injuries: [],
    weaponAmmoStates: [],
  };
  return { attacker, defender };
}

export default function AimedCriticalTestScreen() {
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
    const resetCase = () => {
      const attacker = app.characters.find(character => character.id === ATTACKER_ID);
      const defender = app.characters.find(character => character.id === DEFENDER_ID);
      if (attacker) {
        app.updateCharacter({
          ...attacker,
          currentAP: attacker.maxAP,
          weaponAmmoStates: [{ weaponId: PISTOL_ID, currentAmmo: 12, conditionBoxes: 0 }],
        });
      }
      if (defender) app.updateCharacter({
        ...defender,
        currentHp: defender.maxHp,
        injuries: [],
      });
    };
    window.addEventListener('aimed-critical-reset-case', resetCase);
    return () => window.removeEventListener('aimed-critical-reset-case', resetCase);
  }, [app.characters, app.updateCharacter]);

  if (Platform.OS !== 'web' || !__DEV__) return null;

  const attacker = app.characters.find(character => character.id === ATTACKER_ID);
  const defender = app.characters.find(character => character.id === DEFENDER_ID);
  return (
    <View style={{ flex: 1 }}>
      <Text testID="aimed-critical-fixture-state" style={{ display: 'none' }}>
        {JSON.stringify({
          ready: !!attacker && !!defender,
          attacker: attacker && {
            currentAP: attacker.currentAP,
            maxAP: attacker.maxAP,
            ammo: attacker.weaponAmmoStates?.find(state => state.weaponId === PISTOL_ID)?.currentAmmo ?? 12,
          },
          defender: defender && {
            injuries: (defender.injuries ?? [])
              .filter(injury => injury.isActive)
              .map(injury => ({ location: injury.location, description: injury.description })),
            equippedWeaponId: defender.equippedWeaponId,
            leftHandWeaponId: defender.leftHandWeaponId,
            rightHandWeaponId: defender.rightHandWeaponId,
          },
        })}
      </Text>
      <CombatScreen />
    </View>
  );
}
