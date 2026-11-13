import React, { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import type { Character, CustomPerkDefinition } from '@/context/types';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import CombatScreen from './(tabs)/index';

const ATTACKER_ID = 'browser-defender-trait-perk-attacker';
const MATCHING_DEFENDER_ID = 'browser-defender-trait-perk-matching';
const MISMATCHING_DEFENDER_ID = 'browser-defender-trait-perk-mismatching';
const PERK_ID = 'browser-defender-trait-perk';
const WEAPON_ID = '10mm_pistol';

function createCharacters(): Character[] {
  const sample = PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick');
  if (!sample) throw new Error('Defender-trait browser regression requires the Maverick premade character.');

  const attacker: Character = {
    ...createCharacterFromPremade(sample, ATTACKER_ID),
    name: 'Trait Perk Attacker',
    race: 'human',
    traits: [],
    skills: { ...sample.skills, smallGuns: 40 },
    special: { ...sample.special, agility: 1, luck: 5 },
    perks: [{ perkId: PERK_ID, rank: 1 }],
    currentAP: 7,
    maxAP: 7,
    armorClass: 0,
    equippedWeaponId: WEAPON_ID,
    rightHandWeaponId: WEAPON_ID,
    leftHandWeaponId: undefined,
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
    weaponAmmoStates: [{ weaponId: WEAPON_ID, currentAmmo: 12, conditionBoxes: 0 }],
  };
  const createDefender = (id: string, name: string, traits: string[]): Character => ({
    ...createCharacterFromPremade(sample, id),
    name,
    race: 'human',
    traits,
    perks: [],
    special: { ...sample.special, agility: 1 },
    armorClass: 0,
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
    weaponAmmoStates: [],
  });

  return [
    attacker,
    createDefender(MATCHING_DEFENDER_ID, 'Bloody Mess Trait Target', ['bloody_mess']),
    createDefender(MISMATCHING_DEFENDER_ID, 'Chem Reliant Trait Target', ['chem_reliant']),
  ];
}

export default function DefenderTraitPerkTestScreen() {
  const app = useApp();
  const seeded = useRef(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || !__DEV__ || !app.loaded || seeded.current) return;
    seeded.current = true;
    const perk: CustomPerkDefinition = {
      id: PERK_ID,
      name: 'Trait Focus',
      description: 'A bonus against targets with Bloody Mess.',
      category: 'combat',
      minLevel: 1,
      maxRanks: 1,
      programmatic: true,
      conditions: { defenderTraits: ['bloody_mess'] },
      effects: [{ id: 'trait-focus-to-hit', kind: 'toHit', value: 12 }],
    };
    app.saveCustomRules({ customWeaponMods: [], customPerks: [perk], campaignRuleTags: [] });
    for (const character of createCharacters()) app.addCharacter(character);
  }, [app.loaded, app.addCharacter, app.saveCustomRules]);

  if (Platform.OS !== 'web' || !__DEV__) return null;

  const fixtureCharacters = app.characters.filter(character =>
    [ATTACKER_ID, MATCHING_DEFENDER_ID, MISMATCHING_DEFENDER_ID].includes(character.id),
  );
  return (
    <View style={{ flex: 1 }}>
      <Text testID="defender-trait-perk-fixture-state" style={{ display: 'none' }}>
        {JSON.stringify({
          ready: fixtureCharacters.length === 3 && app.customPerks.some(perk => perk.id === PERK_ID),
        })}
      </Text>
      <CombatScreen />
    </View>
  );
}
