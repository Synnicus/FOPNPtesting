import React, { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useApp } from '@/context/AppContext';
import type { Character, CustomPerkDefinition } from '@/context/types';
import { createCharacterFromPremade, PREMADE_CHARACTERS } from '@/data/premades';
import CharactersScreen from './(tabs)/characters';

const CHARACTER_ID = 'browser-character-critical-summary';
const SET_HP_EVENT = 'character-critical-summary-set-hp';

const PERKS: CustomPerkDefinition[] = [
  {
    id: 'browser-critical-edge',
    name: 'Critical Edge',
    description: 'Always-active critical improvements.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 3,
    programmatic: true,
    effects: [
      { id: 'chance', kind: 'criticalChance', value: 3 },
      { id: 'damage', kind: 'criticalDamageMultiplier', value: 1.5 },
      { id: 'luck', kind: 'criticalOnLuckRoll', value: 1, perRank: false },
    ],
  },
  {
    id: 'browser-ranged-burst-specialist',
    name: 'Ranged Burst Specialist',
    description: 'Critical improvements for matching attacks.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 2,
    programmatic: true,
    conditions: {
      weaponTags: ['ranged'],
      weaponTagLabels: { ranged: 'Ranged' },
      attackModes: ['burst'],
    },
    effects: [
      { id: 'chance', kind: 'criticalChance', value: 5 },
      { id: 'automatic', kind: 'automaticCritical', value: 1, perRank: false },
    ],
  },
  {
    id: 'browser-last-stand',
    name: 'Last Stand',
    description: 'A critical bonus while badly hurt.',
    category: 'combat',
    minLevel: 1,
    maxRanks: 1,
    programmatic: true,
    conditions: { hpBelowPercent: 50 },
    effects: [{ id: 'chance', kind: 'criticalChance', value: 10 }],
  },
];

function createFixtureCharacter(): Character {
  const sample = PREMADE_CHARACTERS.find(character => character.premadeId === 'maverick');
  if (!sample) throw new Error('Character critical summary regression requires the Maverick premade character.');

  return {
    ...createCharacterFromPremade(sample, CHARACTER_ID),
    name: 'Critical Summary Test',
    race: 'human',
    traits: [],
    level: 15,
    maxHp: 100,
    currentHp: 75,
    special: { ...sample.special, luck: 8 },
    taggedSkills: [],
    perks: [
      { perkId: 'browser-critical-edge', rank: 2 },
      { perkId: 'browser-ranged-burst-specialist', rank: 1 },
      { perkId: 'browser-last-stand', rank: 1 },
    ],
    equippedBodyArmorId: undefined,
    equippedHelmetId: undefined,
  };
}

export default function CharacterCriticalTestScreen() {
  const app = useApp();
  const seeded = useRef(false);

  useEffect(() => {
    if (Platform.OS !== 'web' || !__DEV__ || !app.loaded || seeded.current) return;
    seeded.current = true;
    const character = createFixtureCharacter();
    app.saveCustomRules({
      customWeaponMods: [],
      customPerks: PERKS,
      campaignRuleTags: [],
    });
    app.addCharacter(character);
  }, [app.loaded, app.addCharacter, app.saveCustomRules]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !__DEV__ || typeof window === 'undefined') return;
    const setHp = (event: Event) => {
      const currentHp = (event as CustomEvent<{ currentHp: number }>).detail?.currentHp;
      if (!Number.isFinite(currentHp)) return;
      const character = app.characters.find(item => item.id === CHARACTER_ID);
      if (character) app.updateCharacter({ ...character, currentHp });
    };
    window.addEventListener(SET_HP_EVENT, setHp);
    return () => window.removeEventListener(SET_HP_EVENT, setHp);
  }, [app.characters, app.updateCharacter]);

  if (Platform.OS !== 'web' || !__DEV__) return null;

  const character = app.characters.find(item => item.id === CHARACTER_ID);
  return (
    <View style={{ flex: 1 }}>
      <Text testID="character-critical-fixture-state" style={{ display: 'none' }}>
        {JSON.stringify({
          ready: !!character && app.customPerks.some(perk => perk.id === 'browser-critical-edge'),
          currentHp: character?.currentHp ?? null,
        })}
      </Text>
      <CharactersScreen />
    </View>
  );
}
